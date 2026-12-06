/* MURMUR: a letter is a crowd.

   Nothing here is ever drawn as a letter. A big letter is a set of LANES (paths laid along the pen
   skeleton of the lettering, across it, or in rings) and a crowd of small glyphs, each with a place on
   a lane that it steers towards and travels along. What you type is written twice: as the big shapes,
   and as the running text those shapes are made of.

   The page is designed flat, as seen from one viewpoint, and every glyph is then pushed along its own
   line of sight by a depth of its own (letter, stroke relief, a little noise). Head-on the letters
   read; from anywhere else they come apart into a cloud of type.

   Order of the file: constants, GL, glyph atlas, particles, lane builder, letters and layout,
   weather, simulation, camera, lettering sources and the switch wave, input and interface. */
(function () {
'use strict';
const W = WRITN, clamp = W.clamp, lerp = W.lerp, CELL = W.CELL, EM = W.EM, OX = W.OX, OY = W.OY;
const TAU = Math.PI * 2, P = W.params;

/* ---------- constants ---------- */
const POOL = 72000;                 // small glyphs that exist; they are only ever redistributed
const AIR_KEEP = 520;               // free glyphs kept visible as the loose flock by the caret
let BUDGET = 46000;                 // how many may stand in letters at once (lowered if frames run slow)
const DTAU = 0.5, SF = 5;           // lane sampling step in small-ems; floats per sample: x y z angle size
const FILL = 1.2;                   // small em relative to the lane width
const LEVELS = [0.36, 0.26, 0.19, 0.14, 0.11, 0.085, 0.064, 0.048];   // Up/Down: line pitch of the small type, in world units (90 px each at 900 px tall)
const LANES_MIN = [1.4, 1.7, 2.1, 2.6, 3.2, 4.2, 5.5, 7.5];             // ...but never fewer lines than this across a typical stroke, or a small letter stops reading
const VIEW_H = 10, CAM_D = 15, CAM_Y = -4.3, FOCAL = CAM_D / (VIEW_H / 2);   // world units; y is DOWN
const E_MAX = 3.9, E_MIN = 1.62, LINE_H = 1.08, TRACK = 0.93, SPACE = 0.3;
const SIN = new Float32Array(4096); for (let i = 0; i < 4096; i++) SIN[i] = Math.sin(i / 4096 * TAU);
const fsin = x => SIN[(x * 651.8986) & 4095];             // table sine, good enough for wind
const INK = [246, 238, 222], BONE = [152, 141, 124], RUBRIC = [255, 88, 44], AMBER = [255, 190, 96], ICE = [196, 226, 255];
const HUES = { warm: [255, 176, 42], cold: [120, 190, 255], loud: [255, 50, 44], quiet: [178, 170, 220], dark: [176, 52, 86], fast: [255, 226, 70],
  heavy: [196, 122, 80], liquid: [64, 206, 216], grow: [134, 216, 88], sharp: [248, 86, 178] };
/* Words that act out what they say: the crowd of that word behaves as the word means, for as long as it stands. */
const ACT_WORDS = {
  spin: 'round around spin spins spinning circle circles turn turning wheel orbit dizzy roll rolling loop',
  rain: 'rain rains raining fall falls falling drip drips drop drops pour pours tears weep melt melts',
  burst: 'scatter scatters burst bursts shatter shatters explode explodes crash bang boom',
  rise: 'rise rises rising lift lifts float floats floating fly flies smoke balloon',
  still: 'still freeze freezes frozen stop stops stay statue wait',
  shake: 'shake shakes shaking tremble trembles shiver shivers nervous quake',
  wave: 'wave waves sea ocean swim swims sway sways',
  rush: 'run runs running rush rushes fast quick race races speed sprint'
};
const ACTS = new Map(); for (const k in ACT_WORDS) for (const w of ACT_WORDS[k].split(' ')) ACTS.set(w, k);

/* ---------- GL ---------- */
const canvas = document.getElementById('sky');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
if (!gl) { document.getElementById('nogl').style.display = 'grid'; return; }
const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 iPos;
layout(location=2) in vec2 iAS;     // angle, size (world units per small em)
layout(location=3) in vec3 iTAM;    // atlas tile, advance (em), face mix
layout(location=4) in vec4 iCol;
uniform mat4 uVP;
out vec2 vUV; out vec2 vE; out vec4 vCol; out float vMix;
void main() {
  float adv = iTAM.y;
  // the quad is cropped to the part of the glyph cell that holds ink
  vec2 e = vec2(min(mix(-0.2, adv + 0.2, aCorner.x), 1.48), mix(-1.08, 0.44, aCorner.y));
  vec2 l = (e - vec2(adv * 0.5, -0.33)) * iAS.y;
  float c = cos(iAS.x), s = sin(iAS.x);
  gl_Position = uVP * vec4(iPos + vec3(l.x * c - l.y * s, l.x * s + l.y * c, 0.0), 1.0);
  vUV = (vec2(mod(iTAM.x, 16.0), floor(iTAM.x / 16.0)) + vec2((e.x + 0.5) * 0.5, (e.y + 1.4) * 0.5)) / 16.0;
  vE = e; vCol = iCol; vMix = iTAM.z;
}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D uA, uB; uniform float uSpread;
in vec2 vUV; in vec2 vE; in vec4 vCol; in float vMix; out vec4 o;
void main() {
  // two letterings' distance fields, blended: a small letter changes face by passing through the mix
  float d = mix(texture(uA, vUV).r, texture(uB, vUV).r, vMix);
  float sd = (0.5 - d) * 2.0 * uSpread;                               // em, negative inside
  float emPx = 1.0 / max(length(vec2(dFdx(vE.y), dFdy(vE.y))), 1e-5); // pixels per small em
  sd -= 0.014 + clamp((13.0 - emPx) * 0.005, 0.0, 0.045);             // inked slightly heavy, and tiny type heavier still
  float a = clamp(0.5 - sd * emPx, 0.0, 1.0) * clamp(emPx / 2.5, 0.0, 1.0);
  o = vec4(vCol.rgb * (a * vCol.a), 1.0);
}`;
function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
const prog = gl.createProgram(); gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);
const uVP = gl.getUniformLocation(prog, 'uVP');
gl.uniform1i(gl.getUniformLocation(prog, 'uA'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'uB'), 1);
const STRIDE = 36, instBuf = new ArrayBuffer(POOL * STRIDE), IF = new Float32Array(instBuf), IU = new Uint8Array(instBuf);
const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
const instGL = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instGL); gl.bufferData(gl.ARRAY_BUFFER, instBuf.byteLength, gl.DYNAMIC_DRAW);
[[1, 3, gl.FLOAT, false, 0], [2, 2, gl.FLOAT, false, 12], [3, 3, gl.FLOAT, false, 20], [4, 4, gl.UNSIGNED_BYTE, true, 32]].forEach(([loc, n, type, norm, off]) => {
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, type, norm, STRIDE, off); gl.vertexAttribDivisor(loc, 1);
});
/* Lighter-of-two blending: overlapping type never adds up to glow, and no depth sort is needed. */
gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
gl.clearColor(11 / 255, 10 / 255, 9 / 255, 1);

/* ---------- glyph atlas: the small type, as distance fields ---------- */
/* Two textures with the same tile layout: A is the current face, B the face being changed to. */
const AT = { cols: 16, cell: 96, spread: 0.25, map: new Map(), dirty: false };
gl.uniform1f(gl.getUniformLocation(prog, 'uSpread'), AT.spread);
function makeAtlasTexture() {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, AT.cols * AT.cell, AT.cols * AT.cell, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 3); gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
let texA = makeAtlasTexture(), texB = makeAtlasTexture();
let faceA = null, faceB = null;                    // lettering of the small type (B only during a switch)
function bake(tex, src, ch, tile) {
  const a = W.atlas(src, [ch], { cell: AT.cell, spread: AT.spread });
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, (tile % AT.cols) * AT.cell, ((tile / AT.cols) | 0) * AT.cell, AT.cell, AT.cell, gl.RED, gl.UNSIGNED_BYTE, a.data);
  AT.dirty = true;
}
function tileOf(ch) {
  let t = AT.map.get(ch);
  if (t === undefined) {
    if (AT.map.size >= AT.cols * AT.cols) return 0;
    t = AT.map.size; AT.map.set(ch, t); bake(texA, faceA, ch, t); if (faceB) bake(texB, faceB, ch, t);
  }
  return t;
}
const smallFace = () => faceB || faceA;
const smallAdv = ch => smallFace().glyph(ch).adv;

/* ---------- particles ---------- */
const f32 = () => new Float32Array(POOL);
const px = f32(), py = f32(), pz = f32(), vx = f32(), vy = f32(), vz = f32();
const pTau = f32(), pT = f32(), pSpd = f32();      // place on its lane (small-ems), lane length, lane speed factor
const pAdv = f32(), pSize = f32(), pAng = f32(), pAlpha = f32(), pTTL = f32();
const pRnd = f32(), pRnd2 = f32(), pStun = f32();    // pStun: how recently the hand went through this glyph
const pLane = new Int32Array(POOL), pTile = new Uint8Array(POOL), pRole = new Uint8Array(POOL), pClosed = new Uint8Array(POOL);
const parked = new Int32Array(POOL), air = new Int32Array(POOL), pAirIdx = new Int32Array(POOL).fill(-1);
let nParked = 0, nAir = 0, nPerm = 0, nStanding = 0;
{ const r = W.rng(7); for (let i = 0; i < POOL; i++) { pRnd[i] = r(); pRnd2[i] = r(); pTile[i] = 0; pAdv[i] = 0.5; pSize[i] = 0.1; parked[nParked++] = POOL - 1 - i; } }
const caret = { x: 0, y: 0 };
const rand = W.rng((Date.now() ^ 0x5bd1e995) >>> 0);
function airAdd(i, ttl) { pAirIdx[i] = nAir; air[nAir++] = i; pTTL[i] = ttl; }
function airRemove(i) { const k = pAirIdx[i], last = air[--nAir]; air[k] = last; pAirIdx[last] = k; pAirIdx[i] = -1; }
function unpark(i) {                               // an unseen glyph appears, faint, in the cloud by the caret
  const a = rand() * TAU, r = 0.4 + rand() * 1.6;
  px[i] = caret.x + Math.cos(a) * r * 1.6; py[i] = caret.y + Math.sin(a) * r; pz[i] = (rand() - 0.5) * 2; vx[i] = vy[i] = vz[i] = 0; pAlpha[i] = 0; pSize[i] = 0.08;
}
/* A glyph for a letter: first from the visible flock in the air, then from the reserve. */
function take() {
  if (nAir) { const i = air[nAir - 1]; if (pTTL[i] > 1e8) nPerm--; airRemove(i); nStanding++; return i; }
  if (nParked) { const i = parked[--nParked]; unpark(i); nStanding++; return i; }
  return -1;
}
/* Back into the air. The flock by the caret keeps AIR_KEEP of them; the rest thin out after a few seconds. */
function release(i, kick, brief) {
  nStanding--;
  if (kick) { vx[i] += (rand() - 0.5) * kick; vy[i] += (rand() - 0.6) * kick; vz[i] += (rand() - 0.5) * kick; }
  if (nPerm < AIR_KEEP) { nPerm++; airAdd(i, 1e9); } else airAdd(i, brief ? 0.35 + rand() * 0.6 : 0.9 + rand() * 2.4);
}

/* ---------- from a glyph to lanes ---------- */
/* Per glyph, cached: which stroke of the skeleton owns each part of the shape (nearest skeleton),
   and the stroke radii. Lanes of one stroke stop where another stroke's territory begins, so type
   never piles up at a junction. */
const infoCache = new WeakMap();
function glyphInfo(g) {
  let inf = infoCache.get(g); if (inf) return inf;
  const strokes = g.strokes, H = CELL >> 1, own = new Uint8Array(H * H), sx = [], sy = [], sl = [], sb = [];
  strokes.forEach((s, si) => { const n = s.pts.length, step = n > 60 ? 2 : 1; for (let k = 0; k < n; k += step) { const p = s.pts[k + step >= n ? n - 1 : k]; sx.push(p[0]); sy.push(p[1]); sl.push(si + 1); sb.push(s.minor ? 0.0005 : 0); } });
  const sdf = g.sdf, ns = sx.length;
  for (let j = 0; j < H; j++) for (let i = 0; i < H; i++) {
    if (sdf[(j * 2 + 1) * CELL + i * 2 + 1] > 0.1) continue;
    const x = (i * 2 + 1 - OX) / EM, y = (j * 2 + 1 - OY) / EM; let best = 1e9, lab = 0;
    for (let k = 0; k < ns; k++) { const dx = sx[k] - x, dy = sy[k] - y, d = dx * dx + dy * dy + sb[k]; if (d < best) { best = d; lab = sl[k]; } }
    own[j * H + i] = lab;
  }
  const med = (a, q) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
  const all = [], meta = strokes.map(s => { const rs = s.pts.map(p => p[2]), dot = s.len < 0.06 || s.pts.length < 3; if (!s.minor && !dot) all.push(...rs); return { rmed: med(rs, 0.5), rlo: med(rs, 0.2), dot, rank: 9 }; });
  strokes.map((s, i) => i).filter(i => !strokes[i].minor && !meta[i].dot).sort((a, b) => strokes[b].len - strokes[a].len).forEach((i, k) => { meta[i].rank = k; });
  inf = { own, H, meta, rref: med(all, 0.5) || med(strokes.flatMap(s => s.pts.map(p => p[2])), 0.5) || 0.05 };
  infoCache.set(g, inf); return inf;
}
/* The typical stroke half-width of a lettering, learned from the glyphs met so far. */
const refStat = new Map();
function refRadius(src) { const r = refStat.get(src); return r && r.n ? r.sum / r.n : 0.06; }
function ownAt(inf, x, y) { const i = (x * EM + OX) >> 1, j = (y * EM + OY) >> 1; return i < 0 || j < 0 || i >= inf.H || j >= inf.H ? 0 : inf.own[j * inf.H + i]; }

const SCR = new Float32Array(1 << 19);             // lane samples of the letter being built
let sp = 0; const lanes = [];
const rX = [], rY = [], rS = [], rZ = [], rT = [];  // one run of lane points: position, small-em size, relief
const qx = [], qy = [], qs = [], qz = [], qok = [];
/* A run of points becomes a lane: sampled evenly in TEXT coordinates (so type keeps its spacing as it
   swells and shrinks with the stroke), with the tangent angle unwrapped for interpolation. */
function emitLane(L, n, closed, role, spd, force) {
  if (n < 2) return;
  const wn = L.wn, wa = L.warp;
  for (let i = 0; i < n; i++) { const x = rX[i], y = rY[i]; rX[i] = x + wa * wn(x * 1.8 + 3.1, y * 1.8); rY[i] = y + wa * wn(x * 1.8, y * 1.8 + 9.7, 4.2); }
  if (closed) { rX[n] = rX[0]; rY[n] = rY[0]; rS[n] = rS[0]; rZ[n] = rZ[0]; n++; }
  rT[0] = 0; for (let i = 1; i < n; i++) rT[i] = rT[i - 1] + Math.hypot(rX[i] - rX[i - 1], rY[i] - rY[i - 1]) / ((rS[i] + rS[i - 1]) * 0.5);
  const T = rT[n - 1]; if (T < (force ? 0.3 : 1.0)) return;
  const ns = Math.floor(T / DTAU) + 2; if (sp + ns * SF > SCR.length) return;
  const start = sp; let seg = 1, prevA = 0, prevT = -1;
  for (let j = 0; j < ns; j++) {
    let t = j * DTAU; if (t > T) t = closed ? t - T : T;
    if (t < prevT) seg = 1; prevT = t;
    while (seg < n - 1 && rT[seg] < t) seg++;
    const t0 = rT[seg - 1], t1 = rT[seg], f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    SCR[sp] = lerp(rX[seg - 1], rX[seg], f); SCR[sp + 1] = lerp(rY[seg - 1], rY[seg], f); SCR[sp + 2] = lerp(rZ[seg - 1], rZ[seg], f);
    let a = Math.atan2(rY[seg] - rY[seg - 1], rX[seg] - rX[seg - 1]); if (j) a += TAU * Math.round((prevA - a) / TAU);
    SCR[sp + 3] = prevA = a; SCR[sp + 4] = lerp(rS[seg - 1], rS[seg], f); sp += SF;
  }
  let prev = SCR[start + 3];
  for (let j = 1; j < ns - 1; j++) { const k = start + j * SF + 3, cur = SCR[k]; SCR[k] = (prev + 2 * cur + SCR[k + SF]) / 4; prev = cur; }
  lanes.push({ start, T, closed: closed ? 1 : 0, role, spd });
}
/* The pen's centreline for one stroke, run on past both ends to the edge of the shape (thinning stops
   a stroke radius short of where the ink ends). */
function centreline(g, s, grow, win) {
  const pts = s.pts, n0 = pts.length, x = [], y = [], r = [], step = 1.6 / EM;
  const extend = (p0, p1) => { let dx = p0[0] - p1[0], dy = p0[1] - p1[1]; const l = Math.hypot(dx, dy) || 1, out = []; dx /= l; dy /= l;
    for (let k = 1; k * step < 3.2 * p0[2] + 0.04; k++) { const ex = p0[0] + dx * k * step, ey = p0[1] + dy * k * step; if (g.sample(ex, ey) > grow - 0.004) break; out.push(ex, ey); } return out; };
  let b0 = 0;
  if (!s.closed) { const e = extend(pts[0], pts[Math.min(5, n0 - 1)]); for (let k = e.length - 2; k >= 0; k -= 2) { x.push(e[k]); y.push(e[k + 1]); r.push(pts[0][2]); } b0 = x.length; }
  for (const p of pts) { x.push(p[0]); y.push(p[1]); r.push(p[2]); }
  const b1 = x.length - 1;
  if (!s.closed) { const e = extend(pts[n0 - 1], pts[Math.max(0, n0 - 6)]); for (let k = 0; k < e.length; k += 2) { x.push(e[k]); y.push(e[k + 1]); r.push(pts[n0 - 1][2]); } }
  const n = x.length, tx = new Array(n), ty = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = s.closed ? (i - win + n) % n : Math.max(0, i - win), b = s.closed ? (i + win) % n : Math.min(n - 1, i + win), dx = x[b] - x[a], dy = y[b] - y[a], l = Math.hypot(dx, dy) || 1;
    tx[i] = dx / l; ty[i] = dy / l;
  }
  return { n, x, y, r, tx, ty, b0, b1, closed: s.closed };
}
/* Pattern 1: lanes ALONG the pen. A whole number of lanes side by side, spread in proportion to the
   local stroke width, so lines of type run unbroken from one end of a stroke to the other and swell a
   little with its thick and thin. */
const okA = [];
function runs(L, C, role, spd) {
  const N = C.n; let bad = -1; for (let i = 0; i < N && bad < 0; i++) if (!qok[i]) bad = i;
  const wrap = C.closed && bad < 0, from = C.closed && bad >= 0 ? bad + 1 : 0; let n = 0, gap = 0;
  for (let c = 0; c < N; c++) {
    const i = (from + c) % N; let ok = qok[i];
    if (ok && n && (qx[i] - rX[n - 1]) * C.tx[i] + (qy[i] - rY[n - 1]) * C.ty[i] <= 0) ok = false;   // the offset curve folded back on itself
    if (ok) { rX[n] = qx[i]; rY[n] = qy[i]; rS[n] = qs[i]; rZ[n] = qz[i]; n++; gap = 0; }
    else if (++gap > 3 && n) { emitLane(L, n, false, role, spd); n = 0; }
  }
  if (n) emitLane(L, n, wrap && n === N, role, spd);
}
function along(L, g, inf, si, C, pitch, wK, rmed, role, lr) {
  let m = clamp(Math.round(2 * rmed * wK / pitch), 1, 24);
  if (m === 2) m = 3;                       // two fat lanes leave the pen line itself empty and a tight curve (an s) stops reading; three keep its spine
  const N = C.n, base = 2 * rmed * wK / m, grow = (wK - 1) * rmed;
  for (let i = 0; i < N; i++) okA[i] = false;
  const lane = (f, rescue) => {
    const zf = Math.sqrt(1 - f * f);
    for (let i = 0; i < N; i++) {
      const r = C.r[i] * wK, size = clamp(2 * r / m, base * 0.72, base * 1.4) * FILL, x = C.x[i] - C.ty[i] * f * r, y = C.y[i] + C.tx[i] * f * r;
      let ok = !rescue || !okA[i];
      if (ok && (f !== 0 || i < C.b0 || i > C.b1)) ok = g.sample(x, y) < grow - size * 0.2;
      if (ok) { const o = ownAt(inf, x, y); ok = o === 0 || o === si + 1; }
      qx[i] = x; qy[i] = y; qs[i] = size; qz[i] = zf * r; qok[i] = ok; if (ok) okA[i] = true;
    }
    runs(L, C, role, 0.8 + 0.4 * lr());
  };
  for (let k = 0; k < m; k++) lane(m === 1 ? 0 : ((k + 0.5) / m - 0.5) * 2, false);
  if (!(m & 1)) lane(0, true);              // where a stroke thins to a hairline, the pen line alone carries the type
}
/* Pattern 2: rungs ACROSS the pen, short lines of type from one edge of the stroke to the other. */
function across(L, g, inf, si, C, pitch, wK, rmed, role, lr) {
  const grow = (wK - 1) * rmed, size = pitch * FILL, step = 0.012; let acc = pitch * 0.5;
  for (let i = 1; i < C.n; i++) {
    acc += Math.hypot(C.x[i] - C.x[i - 1], C.y[i] - C.y[i - 1]); if (acc < pitch) continue; acc -= pitch;
    let nx = -C.ty[i], ny = C.tx[i]; if (nx < -0.2 || (Math.abs(nx) <= 0.2 && ny > 0)) { nx = -nx; ny = -ny; }   // read rightwards, or upwards
    const reach = sgn => { let d = 0; for (; d < 1.9 * C.r[i] * wK + 0.03; d += step) { const x = C.x[i] + nx * sgn * (d + step), y = C.y[i] + ny * sgn * (d + step), o = ownAt(inf, x, y); if (g.sample(x, y) > grow - size * 0.12 || (o !== 0 && o !== si + 1)) break; } return d; };
    const d0 = reach(-1), d1 = reach(1), r = C.r[i] * wK;
    for (let k = 0; k < 5; k++) { const d = lerp(-d0, d1, k / 4), u = clamp(d / (r || 1), -1, 1); rX[k] = C.x[i] + nx * d; rY[k] = C.y[i] + ny * d; rS[k] = size; rZ[k] = Math.sqrt(1 - u * u) * r; }
    emitLane(L, 5, false, role, 0.4 * (0.8 + 0.4 * lr()));
  }
}
/* Pattern 3: RINGS, for dots. The dot of an i can be a single letter turning on the spot. */
function rings(L, s, pitch, wK, role, lr) {
  let cx = 0, cy = 0, R = 0; for (const p of s.pts) { cx += p[0]; cy += p[1]; R = Math.max(R, p[2]); } cx /= s.pts.length; cy /= s.pts.length; R *= wK;
  const m = Math.max(1, Math.round(R / pitch));
  for (let k = 0; k < m; k++) {
    const rho = m === 1 ? R * 0.3 : (k + 0.5) * R / m, size = m === 1 ? R * 1.7 : R / m * FILL, N = Math.max(10, Math.ceil(TAU * rho / 0.012));
    for (let i = 0; i < N; i++) { const th = -Math.PI / 2 + i / N * TAU; rX[i] = cx + rho * Math.cos(th); rY[i] = cy + rho * Math.sin(th); rS[i] = size; rZ[i] = R - rho; }
    emitLane(L, N, true, role, 0.8 + 0.4 * lr(), true);
  }
}

/* ---------- letters ---------- */
let LT = [];                 // letter objects by text index (holes for spaces and for text that has receded out of sight)
let live = [];               // the same, in reading order
let base = 0;                // text index where the visible passage starts
let level = clamp(P.has('level') ? +P.get('level') : 5, 0, LEVELS.length - 1), pressure = 1, born = 0, shapeSrc = null;
const sSlot = { lane: new Int32Array(POOL), T: f32(), tau: f32(), spd: f32(), adv: f32(), tile: new Uint8Array(POOL), role: new Uint8Array(POOL), closed: new Uint8Array(POOL) };
const NEUTRAL = moodOf(W.wordInfo(''), '');
function moodOf(info, act) {
  const t = info.tags, has = k => t.includes(k) ? 1 : 0;
  const m = {
    scale: 1 + 0.45 * info.shout + 0.2 * has('loud') - 0.24 * has('quiet') + 0.1 * has('heavy') + 0.08 * has('grow') - 0.06 * has('cold'),
    weight: 1 + 0.2 * info.shout + 0.3 * has('heavy') + 0.12 * has('loud') - 0.14 * has('quiet') - 0.08 * has('sharp'),
    track: 1 + 0.45 * has('quiet') + 0.2 * has('cold'),             // quiet words are set sparse
    dense: 1 + 0.12 * info.shout + 0.12 * has('loud'),              // loud ones dense
    still: has('quiet') || has('cold') ? 0.35 : 1,                  // and stand straighter, whatever the typing was like
    hue: t.length ? HUES[t[0]] : null, act: act || ''
  };
  m.key = [m.scale, m.weight, m.track, m.dense, t[0] || '', m.act].join('|');
  return m;
}
const wordCache = new Map();
function wordMood(word) {
  let m = wordCache.get(word); if (m) return m;
  const info = W.wordInfo(word), w = word.replace(/[^A-Za-z]/g, '').toLowerCase();
  m = moodOf(info, ACTS.get(w) || ACTS.get(w.replace(/(s|ed|ing)$/, '')) || '');
  if (wordCache.size > 4000) wordCache.clear(); wordCache.set(word, m); return m;
}
function setGlyph(L, src) {
  L.src = src; const nv = src.variants ? src.variants(L.ch) : 1;
  const g = L.glyph = src.glyph(L.ch, nv > 1 ? L.pick % nv : 0); L.adv = g.adv;
  const b = g.bbox; L.pvx = g.adv / 2; L.pvy = b.empty ? -0.3 : (b.y0 + b.y1) / 2;
  const inf = glyphInfo(g);
  if (!inf.counted && g.strokes.some(s => !s.minor && s.len > 0.3)) { inf.counted = true; let r = refStat.get(src); if (!r) refStat.set(src, r = { sum: 0, n: 0 }); r.sum += inf.rref; r.n++; }
  L.dirty = true;
}
/* No two alike: every letter is born with its own size, lean, stretch, warp, depth and choice of
   patterns, and the way you were typing at that moment sets how far those wander. One or two values
   in five are allowed to go extreme. */
function makeLetter(i, ch, st) {
  const seed = (W.hash(ch) ^ Math.imul(++born, 2654435761) ^ rand.int(0, 1e9)) >>> 0, r = W.rng(seed);
  const wild = r.chance(0.2) ? 1.9 : 1, nerve = 1 + st.tension * 1.6 + st.tempo * 0.7;
  const L = { i, ch, seed, pick: r.int(0, 99), wn: W.noise(seed | 1), n: 0, need: 0, ids: new Int32Array(256), samples: null, dirty: true, fresh: true, dead: false,
    sVar: 1 + (r() - 0.5) * 0.3 * wild, tilt: (r() - 0.5) * 0.15 * wild * nerve, dy: (r() - 0.5) * 0.15 * nerve, shear: (r() - 0.5) * 0.22, stretch: 1 + (r() - 0.5) * 0.2 * wild,
    warp: (0.022 + r() * 0.03) * (1 + st.tension), depth: r() * 2 - 1, yaw: (r() - 0.5) * 0.6, flip: r.chance(0.14), phase: r() * TAU,
    x: 0, y: 0, z: 0, sc: 1, rot: 0, fade: 1, tx: 0, ty: 0, tz: 0, tsc: 1, trot: 0, tfade: 1, lod: 1, far: 0, word: 0, wordAt: 0,
    mood: NEUTRAL, builtSc: 1e-9, flowed: 0, ver: 0, faceT: 0, faceTT: 0, scat: 0, burstN: -1, pal: new Uint8Array(12) };
  setGlyph(L, shapeSrc);
  if (faceB) L.faceT = L.faceTT = 1;
  return L;
}
function kill(L) { L.dead = true; for (let k = 0; k < L.n; k++) release(L.ids[k], 2.5); L.n = 0; L.need = 0; }

/* Lay the lanes for one letter, run the passage through them, and hand each place to a glyph.
   Glyphs the letter already has keep their order; extra ones are taken from the air, spare ones go back. */
function buildLetter(L) {
  L.dirty = false; L.ver = textVer; const g = L.glyph;
  if (g.empty) { for (let k = 0; k < L.n; k++) release(L.ids[k], 1); L.n = L.need = 0; return; }
  const inf = glyphInfo(g), strokes = g.strokes, lr = W.rng(L.seed + 11), ref = refRadius(L.src);
  const auto = clamp(0.066 / ref, 1, 2.6);                           // hairline lettering is re-inked heavier so a line of type fits in it
  // One size of small type for the whole page, whatever the size of the letter it stands in: a bigger letter simply holds more lines.
  const pitch = Math.min(LEVELS[level] / L.tsc, 2 * ref * auto / LANES_MIN[level]) * pressure * L.lod / L.mood.dense, wK = auto * L.mood.weight;
  L.builtSc = L.tsc;
  sp = 0; lanes.length = 0;
  strokes.forEach((s, si) => {
    const me = inf.meta[si], pat = lr(), ws = Math.min(wK * (0.92 + 0.2 * lr()), 1 + (0.02 + (auto - 1) * ref) / (me.rmed || ref));   // never so much extra ink that a slit counter closes
    let role = s.minor ? 2 : me.dot ? 1 : me.rank > 2 ? 0 : me.rank; if (L.flip && role < 2) role = 1 - role;
    if (me.dot) return rings(L, s, pitch, ws, role, lr);
    const rungs = pat < (me.rank ? 0.42 : 0.3) && 2 * me.rlo * ws >= 2.4 * pitch;
    const C = centreline(g, s, (ws - 1) * me.rmed, rungs ? 7 : 2);    // rungs want a steadier tangent, or they fan at every wobble of the skeleton
    if (rungs) across(L, g, inf, si, C, pitch, ws, me.rmed, role, lr); else along(L, g, inf, si, C, pitch, ws, me.rmed, role, lr);
  });
  // the passage, starting from this letter's own word, runs through the lanes in reading order
  const S = stream, sl = S.length, track = L.mood.track; let k = L.wordAt % sl, N = 0;
  for (const ln of lanes) {
    let cur = ln.closed ? 0 : 0.15, count = 0, guard = 0;
    while (N < POOL && guard++ < 4000) {
      const ch = S[k % sl]; if (!count && ch === ' ') { k++; continue; }
      const a = smallAdv(ch) * track;
      if (count ? cur + a > ln.T - (ln.closed ? 0 : 0.1) : cur + a > ln.T + 0.7) break;
      if (ch !== ' ') { sSlot.lane[N] = ln.start; sSlot.T[N] = ln.T; sSlot.tau[N] = (cur + a / 2 + L.flowed * ln.spd) % ln.T; sSlot.spd[N] = ln.spd; sSlot.adv[N] = a / track; sSlot.tile[N] = tileOf(ch); sSlot.role[N] = ln.role; sSlot.closed[N] = ln.closed; N++; }
      cur += a; k++; count++;
    }
  }
  L.samples = SCR.slice(0, sp); L.need = N;
  if (L.ids.length < N) { const a = new Int32Array(Math.max(N, L.ids.length * 2)); a.set(L.ids.subarray(0, L.n)); L.ids = a; }
  while (L.n < N) { const i = take(); if (i < 0) break; L.ids[L.n++] = i; }
  while (L.n > N) release(L.ids[--L.n], 1.2, true);       // re-laid letters shed their spare glyphs quietly
  for (let q = 0; q < L.n; q++) { const i = L.ids[q]; pLane[i] = sSlot.lane[q]; pT[i] = sSlot.T[q]; pTau[i] = sSlot.tau[q]; pSpd[i] = sSlot.spd[q]; pAdv[i] = sSlot.adv[q]; if (pTile[i] !== sSlot.tile[q]) { pTile[i] = sSlot.tile[q]; if (pAlpha[i] > 0.5) pAlpha[i] = 0.5; } pRole[i] = sSlot.role[q]; pClosed[i] = sSlot.closed[q]; }
}

/* ---------- layout: no baseline grid ---------- */
/* Short passages are set as large as the window allows and shrink as they grow. When the passage
   outgrows the window, the newest lines hold the front and older ones recede into the sky above,
   each made of fewer and fewer glyphs, until they are released. */
let stream = ' ', textVer = 0, viewW = 16, eNow = E_MAX, recede = false, kb = null, cx = null;
const isSpace = ch => ch === ' ' || ch === '\t' || ch === ' ';
const widthOf = L => L.adv * L.sVar * L.mood.scale * TRACK;
function wrap(text, from, cap) {
  const lines = [], n = text.length; let a = from, pen = 0, i = from; lines.broke = false;
  while (i < n) {
    const ch = text[i];
    if (ch === '\n') { lines.push({ a, b: i + 1, w: pen }); a = ++i; pen = 0; continue; }
    if (isSpace(ch)) { pen += SPACE; i++; continue; }
    let j = i, ww = 0; while (j < n && text[j] !== '\n' && !isSpace(text[j])) ww += widthOf(LT[j++]);
    if (pen > 0 && pen + ww > cap) { lines.push({ a, b: i, w: pen }); a = i; pen = 0; }
    if (ww > cap) for (let k = i; k < j; k++) { lines.broke = true; const w = widthOf(LT[k]); if (pen > 0 && pen + w > cap) { lines.push({ a, b: k, w: pen }); a = k; pen = 0; } pen += w; }
    else pen += ww;
    i = j;
  }
  lines.push({ a, b: n, w: pen }); return lines;
}
function relayout() {
  const text = kb.text, n = text.length, st = cx.state, usable = viewW - 2.4;
  const ns = (text.replace(/\s/g, ' ') || ' ') + ' '; if (ns !== stream) { stream = ns; textVer++; }
  if (n <= base) base = 0;
  for (let i = 0; i < LT.length; i++) { const L = LT[i]; if (L && (i >= n || i < base || text[i] !== L.ch)) { kill(L); LT[i] = null; } }
  LT.length = n;
  for (let i = base; i < n; i++) { const ch = text[i]; if (ch !== '\n' && !isSpace(ch) && !LT[i]) LT[i] = makeLetter(i, ch, st); }
  // every word decides the mood of its letters, including ones already standing
  for (let i = base, wi = 0; i < n;) {
    if (text[i] === '\n' || isSpace(text[i])) { i++; continue; }
    let j = i; while (j < n && text[j] !== '\n' && !isSpace(text[j])) j++;
    const mood = wordMood(text.slice(i, j));
    for (let k = i; k < j; k++) { const L = LT[k]; if (L.mood.key !== mood.key) { L.mood = mood; L.dirty = true; } L.word = wi; L.wordAt = i; }
    wi++; i = j;
  }
  let lines = null, E = E_MIN;
  // a line with a shouted word in it is given more room, one of whispers less
  const tall = ls => { let h = 0; for (const ln of ls) { let k = 0.85; for (let i = ln.a; i < ln.b; i++) { const L = LT[i]; if (L && L.mood.scale > k) k = L.mood.scale; } h += (ln.hk = k); } return h; };
  if (base === 0 && n <= 150) for (E = E_MAX; E >= E_MIN - 0.01; E *= 0.92) { const l = wrap(text, 0, usable / E); if (tall(l) * E * LINE_H <= VIEW_H - 2.3 && (!l.broke || E < E_MIN * 1.3)) { lines = l; break; } }
  recede = !lines;
  const F = 3, Y_LOW = VIEW_H / 2 - 1.5, Y_SKY = -2.15, MAXL = F + 7;
  if (recede) {
    E = E_MIN; lines = wrap(text, base, usable / E);
    if (lines.length > MAXL) { base = lines[lines.length - MAXL].a; lines = lines.slice(-MAXL); for (let i = 0; i < base; i++) if (LT[i]) { kill(LT[i]); LT[i] = null; } }
  }
  eNow = E; live = [];
  const nL = lines.length, LH = E * LINE_H, total = tall(lines) * LH;
  let top = 0.15 - total / 2, bottom = Y_LOW + LH / 2;
  for (let j = nL - 1; j >= 0; j--) { const ln = lines[j]; if (nL - 1 - j < F) { ln.y = bottom - ln.hk * LH / 2; bottom -= ln.hk * LH; } }
  for (let j = 0; j < nL; j++) {
    const ln = lines[j], rank = nL - 1 - j, hk = ln.hk; let a = 1, yLine, dep = 0, fade = 1, lod = 1, far = 0;
    if (!recede) { yLine = top + hk * LH / 2; top += hk * LH; }
    else if (rank < F) yLine = ln.y;
    else { const q = rank - F, g = Math.pow(0.72, q); a = 0.62 * g; yLine = CAM_Y + (Y_SKY - CAM_Y) * g; dep = CAM_D * (1 - 1 / a); fade = 0.82 * Math.pow(0.84, q) * (q >= 5 ? 0.45 : 1); lod = Math.pow(a, -0.4); far = q + 1; }
    const lr = W.rng(ln.a * 7919 + 13), slope = (lr() - 0.5) * 0.08, curve = (lr() - 0.5) * 0.12, half = ln.w / 2 || 1;
    let pen = -ln.w / 2;
    for (let i = ln.a; i < ln.b; i++) {
      const ch = text[i]; if (ch === '\n') continue; if (isSpace(ch)) { pen += SPACE; continue; }
      const L = LT[i], w = widthOf(L), u = (pen + w / 2) / half;
      L.tsc = E * a * L.sVar * L.mood.scale; if (Math.abs(L.tsc / L.builtSc - 1) > 0.17) L.dirty = true;
      L.tx = (pen + w / 2) * E * a;
      L.ty = yLine + (0.27 * hk + slope * u + curve * (u * u - 0.33) + L.dy * L.mood.still) * E * a + L.pvy * L.tsc;
      L.trot = L.tilt * L.mood.still + slope * 0.9 + curve * u * 0.9; L.tz = dep; L.tfade = fade; L.far = far;
      if (Math.abs(L.lod - lod) > 0.05) { L.lod = lod; L.dirty = true; }
      if (L.fresh) { L.fresh = false; L.x = L.tx; L.y = L.ty; L.z = L.tz; L.sc = L.tsc; L.rot = L.trot; L.fade = L.tfade; }
      live.push(L); pen += w;
      if (i === n - 1) { caret.x = (pen + 0.25) * E * a; caret.y = yLine; }
    }
    if (j === nL - 1 && (ln.a >= ln.b || isSpace(text[n - 1]) || text[n - 1] === '\n')) { caret.x = (pen + 0.2) * E; caret.y = yLine; }
  }
  if (!n) { caret.x = 0; caret.y = 0; }
}

/* ---------- weather: what the passage and the typing are doing to the flock ---------- */
const wth = { flow: 0.5, stiff: 44, damp: 12, sway: 0.01, rate: 0.5, jit: 0.3, thick: 0.1, spread: 0.5, rain: 0, cold: 0, heavy: 0, quiet: 0, loud: 0, warm: 0, dark: 0, lean: 0, grow: 0 };
/* The core's word tags fade slowly. The flock answers the moment a word lands and then lets go at its
   own pace: a shout or a startle passes in a couple of seconds, cold and warmth linger. */
const HALF = { loud: 1.7, sharp: 1, fast: 2.6, liquid: 5, cold: 6, warm: 6, quiet: 5, dark: 7, heavy: 5, grow: 6 }, env = {}, prevTag = {};
for (const k in HALF) env[k] = prevTag[k] = 0;
function updateWeather(st, dt) {
  for (const k in HALF) {
    const v = st.tags[k], rise = v - prevTag[k]; prevTag[k] = v;
    if (rise > 0.05) { env[k] = Math.min(1, env[k] + rise * 1.7); if (k === 'sharp') scatter(1); }   // a sharp word startles the whole flock
    env[k] *= Math.pow(0.5, dt / HALF[k]);
  }
  const loud = clamp(Math.max(env.loud, st.tension * 0.8), 0, 1), cold = env.cold, quiet = env.quiet, warm = env.warm;
  wth.loud = loud; wth.cold = cold; wth.quiet = quiet; wth.warm = warm; wth.dark = env.dark; wth.heavy = env.heavy; wth.grow = env.grow;
  wth.rain = env.liquid * 0.14; wth.lean = 0.26 * env.fast + 0.08 * st.tempo;
  wth.flow = (0.45 + 2.4 * st.tempo + 3 * loud + 2.6 * env.fast) * (1 - 0.92 * cold) * (1 - 0.45 * quiet) * (1 - 0.4 * env.heavy);   // typing speed sets the flow
  wth.stiff = (34 + 26 * st.calm) * (1 - 0.4 * warm) * (1 - 0.45 * quiet) * (1 + 0.6 * cold);
  wth.damp = 2 * Math.sqrt(wth.stiff) * (0.92 - 0.42 * loud);                // loud is under-damped: the ranks overshoot and surge
  wth.sway = (0.006 + 0.045 * warm + 0.075 * loud + 0.05 * quiet + 0.012 * st.energy) * (1 - cold);
  wth.rate = 0.5 + 2.2 * loud - 0.25 * quiet;
  wth.jit = (0.15 + 1.5 * loud + 0.4 * st.energy + 0.6 * warm) * (1 - cold);
  wth.thick = 0.05 + 0.15 * st.energy + 0.7 * loud + 0.25 * warm + 0.2 * quiet;
  wth.spread = 0.4 + 0.5 * st.energy + 0.8 * loud + 0.3 * quiet;
}
function scatter(s, only, jolt) {            // jolt: a shove the ranks absorb, instead of a release into the air
  const fa = -Math.PI / 2 + (rand() - 0.5) * 2.2, fx = Math.cos(fa), fy = Math.sin(fa);     // the way the whole flock bolts
  for (const L of only || live) {
    if (!jolt) L.scat = Math.max(L.scat, s);
    for (let k = 0; k < L.n; k++) { const i = L.ids[k], dx = px[i] - L.x, dy = py[i] - L.y, d = Math.hypot(dx, dy) + 0.2, a = pRnd2[i] * TAU, v = (3 + 9 * pRnd[i]) * s; vx[i] += (dx / d * 0.5 + Math.cos(a) * 0.4 + fx * 0.7) * v; vy[i] += (dy / d * 0.5 + Math.sin(a) * 0.4 + fy * 0.7) * v; vz[i] += (pRnd[i] - 0.5) * v * 1.6; }
  }
}

/* ---------- camera ---------- */
const cam = { yaw: 0, pitch: 0, zoom: P.has('zoom') ? +P.get('zoom') : 1, zoomT: P.has('zoom') ? +P.get('zoom') : 1, fx: P.has('fx') ? +P.get('fx') : 0, fy: P.has('fy') ? +P.get('fy') : 0, dragYaw: P.has('yaw') ? +P.get('yaw') : 0, dragPitch: P.has('pitch') ? +P.get('pitch') : 0,
  pos: [0, CAM_Y, CAM_D], r: [1, 0, 0], u: [0, -1, 0], f: [0, 0, -1], vp: new Float32Array(16), aspect: 1.6, hold: P.has('yaw') || P.has('pitch') };
const ptr = { nx: 0, ny: 0, on: false, down: false, power: 0, wx: 0, wy: 0, vx: 0, vy: 0, lx: 0, ly: 0, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: -1 };
const SHIFT_Y = -CAM_Y * FOCAL / CAM_D;             // lens shift: the vanishing point sits high in the window
function updateCamera(t, dt) {
  const ease = 1 - Math.exp(-dt * 3.5);
  if (!ptr.down && !cam.hold) { cam.dragYaw *= Math.exp(-dt * 1.4); cam.dragPitch *= Math.exp(-dt * 1.4); }
  const par = ptr.on && !cam.hold ? 1 : 0, drift = cam.hold ? 0 : 1;
  const yawT = drift * (0.035 * Math.sin(t * 0.13) + 0.018 * Math.sin(t * 0.31 + 1)) + par * ptr.nx * 0.13 + cam.dragYaw;
  const pitT = drift * 0.016 * Math.sin(t * 0.17 + 2) - par * ptr.ny * 0.06 + cam.dragPitch;
  cam.yaw += (yawT - cam.yaw) * ease; cam.pitch += (pitT - cam.pitch) * ease; cam.zoom += (cam.zoomT - cam.zoom) * ease;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sn = Math.sin(cam.pitch);
  const rot = (x, y, z) => { const y2 = y * cp - z * sn, z2 = y * sn + z * cp; return [x * cy + z2 * sy, y2, -x * sy + z2 * cy]; };
  const p = rot(0, CAM_Y, CAM_D); cam.r = rot(1, 0, 0); cam.u = rot(0, -1, 0); cam.f = rot(0, 0, -1);
  const k = 1 - 1 / cam.zoom;                        // leaning in: the eye travels towards the point under the pointer
  cam.pos = [p[0] + (cam.fx - p[0]) * k, p[1] + (cam.fy - p[1]) * k, p[2] - p[2] * k];
  const { r, u, f, pos, vp } = cam, A = FOCAL / cam.aspect, near = 0.25, far = 900, za = (far + near) / (far - near), zb = -2 * far * near / (far - near);
  const dot = v => v[0] * pos[0] + v[1] * pos[1] + v[2] * pos[2], rp = dot(r), up = dot(u), fp = dot(f);
  for (let c = 0; c < 3; c++) { vp[c * 4] = r[c] * A; vp[c * 4 + 1] = u[c] * FOCAL + f[c] * SHIFT_Y; vp[c * 4 + 2] = f[c] * za; vp[c * 4 + 3] = f[c]; }
  vp[12] = -rp * A; vp[13] = -up * FOCAL - fp * SHIFT_Y; vp[14] = -fp * za + zb; vp[15] = -fp;
  // the pointer as a ray through the flock, and where it meets the page
  const ax = ptr.nx * cam.aspect / FOCAL, ay = (ptr.ny - SHIFT_Y) / FOCAL; let dx = r[0] * ax + u[0] * ay + f[0], dy = r[1] * ax + u[1] * ay + f[1], dz = r[2] * ax + u[2] * ay + f[2];
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  ptr.ox = pos[0]; ptr.oy = pos[1]; ptr.oz = pos[2]; ptr.dx = dx; ptr.dy = dy; ptr.dz = dz;
  const tt = dz < -1e-4 ? -pos[2] / dz : 0; ptr.wx = pos[0] + dx * tt; ptr.wy = pos[1] + dy * tt;
  ptr.vx = (ptr.wx - ptr.lx) / dt; ptr.vy = (ptr.wy - ptr.ly) / dt; ptr.lx = ptr.wx; ptr.ly = ptr.wy;
  ptr.power *= Math.exp(-dt * 2.6);
}

/* ---------- simulation ---------- */
let count = 0, airMix = 0;
function palette(L) {
  const h = L.mood.hue || RUBRIC, tint = L.mood.hue ? 0.22 : 0, f = L.fade * (1 - 0.3 * wth.dark), p = L.pal, wm = 0.32 * wth.warm, cd = 0.4 * wth.cold;
  for (let c = 0; c < 3; c++) {
    let main = lerp(INK[c], h[c], tint); main = lerp(lerp(main, AMBER[c], wm), ICE[c], cd);
    const acc = lerp(h[c], ICE[c], cd * 0.5), bone = lerp(BONE[c], h[c], L.mood.hue ? 0.35 : 0.08);
    p[c] = main * f; p[3 + c] = acc * f; p[6 + c] = bone * f; p[9 + c] = lerp(bone, main, 0.5) * f;
  }
}
function simulate(dt, t) {
  let o = 0;
  const hand = ptr.power > 0.02, hp = ptr.power, R2 = 1.1, e9 = Math.min(1, dt * 9), e4 = Math.min(1, dt * 4), eL = 1 - Math.exp(-dt * 7);
  const hox = ptr.ox, hoy = ptr.oy, hoz = ptr.oz, hdx = ptr.dx, hdy = ptr.dy, hdz = ptr.dz, hvx = clamp(ptr.vx, -30, 30), hvy = clamp(ptr.vy, -30, 30);
  const floorY = VIEW_H / 2 - 0.55, tr = t * wth.rate, stunK = Math.exp(-dt * 1.3);
  // Depth costs nothing head-on, so the further the eye moves off the resting viewpoint, the deeper the crowd is allowed to spread.
  const turned = Math.min(2.2, 3 * (cam.yaw * cam.yaw + 4 * cam.pitch * cam.pitch));
  for (let li = 0; li < live.length; li++) {
    const L = live[li], n = L.n;
    // the letter itself eases towards where the layout wants it; its glyphs follow by steering
    const ox0 = L.x, oy0 = L.y, osc = L.sc;
    L.x += (L.tx - L.x) * eL; L.y += (L.ty - L.y) * eL; L.z += (L.tz - L.z) * eL; L.sc += (L.tsc - L.sc) * eL; L.rot += (L.trot - L.rot) * eL; L.fade += (L.tfade - L.fade) * eL;
    L.faceT += clamp(L.faceTT - L.faceT, -dt * 1.8, dt * 1.8);
    if (L.scat > 0) L.scat = Math.max(0, L.scat - dt * 0.55);
    if (!n) continue;
    palette(L);
    // words that enact themselves override the weather for their own crowd
    const act = L.mood.act, still = act === 'still' ? 1 : 0, cold = Math.max(wth.cold, still), calmK = 1 - cold;
    const rainAmt = act === 'rain' || act === 'rise' ? 0.34 : wth.rain, grav = act === 'rise' ? -9 : 34;
    let flow = wth.flow * (act === 'rush' ? 5 : act === 'spin' ? 4 : 1) * (1 - still) * dt, jit = wth.jit * calmK + (act === 'shake' ? 5 : 0);
    let lx0 = L.x, ly0 = L.y, rot = L.rot, sc = L.sc * (1 + 0.016 * fsin(t * 0.9 + L.word * 1.7) + 0.1 * wth.grow * (0.6 + 0.4 * fsin(t * 0.5 + L.phase)));   // words breathe
    if (act === 'spin') rot += 0.42 * fsin(t * 2.2 - L.i * 0.9);
    else if (act === 'wave') { ly0 += 0.2 * sc * fsin(t * 2.4 - L.i * 0.8); rot += 0.12 * fsin(t * 2.4 - L.i * 0.8 + 1.57); }
    else if (act === 'shake') { lx0 += 0.03 * sc * fsin(t * 31 + L.phase); ly0 += 0.03 * sc * fsin(t * 37 + L.phase * 2); }
    else if (act === 'rise') ly0 -= 0.1 * sc * (1 + fsin(t * 0.7 + L.phase));
    else if (act === 'burst') { const bn = Math.floor((t + L.wordAt * 0.37) / 3.6); if (bn !== L.burstN) { if (L.burstN >= 0) scatter(0.9, [L]); L.burstN = bn; } }
    const sh = L.shear + wth.lean + (act === 'rush' ? 0.3 : 0), cs = Math.cos(rot), sn = Math.sin(rot), stx = L.stretch;
    const sq = 1 - 0.14 * wth.heavy, ma = sc * cs * stx * (2 - sq), mb = sc * (-sh * cs - sn) * sq, mc = sc * sn * stx * (2 - sq), md = sc * (cs - sh * sn) * sq;   // rotate(shear(stretch))
    const mvx = L.x - ox0, mvy = L.y - oy0, mvs = L.sc / osc - 1;       // the crowd is carried along rigidly when its letter is moved or resized
    const S = L.samples, ids = L.ids, pal = L.pal, pvx = L.pvx, pvy = L.pvy, mixF = L.faceT, yawT = L.yaw * 0.5;
    const dep0 = L.z + (L.far ? L.depth * 2.5 : L.depth * wth.spread), far = L.far, sway = wth.sway + far * 0.035 + (act === 'wave' ? 0.03 : 0);
    const heavy = wth.heavy * sc * 0.3, quietA = 1 - 0.18 * wth.quiet, scat = L.scat, sizeK = (1 - 0.14 * wth.quiet + 0.1 * wth.loud);
    const stiff = wth.stiff * (far ? 0.6 : 1), damp = wth.damp * (far ? 0.75 : 1), thick = wth.thick + far * 0.5 + turned, rate = flow / dt;
    L.flowed += flow;
    for (let k = 0; k < n; k++) {
      const i = ids[k], r1 = pRnd[i], r2 = pRnd2[i], T = pT[i], closed = pClosed[i];
      // traffic: every glyph moves along its lane; at the end of an open lane it fades, and returns unseen to the start
      let tau = pTau[i] + flow * pSpd[i], wrapped = false;
      if (tau >= T) { tau -= T; wrapped = !closed; }
      pTau[i] = tau;
      let f = tau * 2; const j = f | 0, b = pLane[i] + j * SF; f -= j;
      const lx = S[b] + (S[b + 5] - S[b]) * f - pvx, ly = S[b + 1] + (S[b + 6] - S[b + 1]) * f - pvy, lz = S[b + 2] + (S[b + 7] - S[b + 2]) * f;
      let ang = S[b + 3] + (S[b + 8] - S[b + 3]) * f + rot, size = (S[b + 4] + (S[b + 9] - S[b + 4]) * f) * sc;
      let hx = lx0 + ma * lx + mb * ly, hy = ly0 + mc * lx + md * ly;
      const fv = size * rate * pSpd[i], fvx = fsin(ang + 1.5708) * fv, fvy = fsin(ang) * fv;   // the place itself is moving: steer to keep up with it
      // coherent wind: neighbours move together, so the shape undulates but holds
      hx += sway * (fsin(hy * 0.55 + tr * 0.9) + fsin(hx * 0.31 - tr * 0.6 + 1.3));
      hy += sway * (fsin(hx * 0.47 + tr * 0.8 + 2.1) + fsin(hy * 0.29 + tr * 0.5));
      if (heavy > 0) hy += heavy * (0.3 + (r2 > 0.94 ? (r2 - 0.94) * 22 : 0));   // heavy: the whole crowd sinks and squats, a few stragglers hang lower
      if (cold > 0.01) {                                                   // cold: strict rows of upright type
        const row = size * 1.14; hy += (Math.round(hy / row) * row - hy) * cold;
        ang -= TAU * Math.round(ang / TAU); ang *= 1 - cold;
      }
      // depth, pushed along the line of sight from the resting viewpoint
      const dep = dep0 + sc * (lz * 2.4 + lx * yawT) + (r1 - 0.5) * thick, ps = 1 - dep / CAM_D;
      hx *= ps; hy = CAM_Y + (hy - CAM_Y) * ps; size *= ps * sizeK;
      let x = px[i], y = py[i], z = pz[i], ux = vx[i], uy = vy[i], uz = vz[i];
      x += mvx * ps + (x - L.x * ps) * mvs; y += mvy * ps + (y - CAM_Y - (L.y - CAM_Y) * ps) * mvs;
      if (wrapped) { x = hx; y = hy; z = dep; ux = uy = uz = 0; }
      let rel = 0, gy = 0;
      if (r2 < rainAmt) {                                                  // rain: glyphs let go in turn, fall, pool, and are drawn back up
        let c = t * 0.3 + r1 * 7.13; c -= Math.floor(c);
        rel = c < 0.05 ? c / 0.05 : c < 0.42 ? 1 : c < 0.5 ? (0.5 - c) / 0.08 : 0; gy = grav * rel;
      }
      if (scat > 0) { const q = scat * 2.4 - r1 * 1.4; if (q > rel) rel = q > 1 ? 1 : q; }
      let dx = hx - x, dy = hy - y, dz = dep - z; const d2 = dx * dx + dy * dy + dz * dz;
      const stun = pStun[i]; if (stun > 0.002) pStun[i] = stun * stunK;
      let kk = stiff * (0.7 + 0.6 * r1) * (1 - rel) * (1 - 0.9 * stun); if (d2 > 6.25) kk *= 2.5 / Math.sqrt(d2);   // far glyphs approach at a steady pace instead of snapping
      const cc = damp * (1 - 0.8 * rel);
      let ax = dx * kk - (ux - fvx) * cc + jit * fsin(t * (1.3 + r1 * 2.1) + r2 * 40), ay = dy * kk - (uy - fvy) * cc + gy + jit * fsin(t * (1.7 + r2 * 2.3) + r1 * 40), az = dz * kk - uz * cc + jit * fsin(t * (1.1 + r1 * 1.7) + r2 * 23);
      if (hand) {                                                          // a hand through starlings
        const wx = x - hox, wy = y - hoy, wz = z - hoz, tt = wx * hdx + wy * hdy + wz * hdz, qx2 = wx - hdx * tt, qy2 = wy - hdy * tt, qz2 = wz - hdz * tt, q2 = qx2 * qx2 + qy2 * qy2 + qz2 * qz2;
        if (q2 < R2) { const fo = 1 - q2 / R2, s2 = fo * fo * hp, inv = 46 / (Math.sqrt(q2) + 0.05); ax += (qx2 * inv + hvx * 7) * s2; ay += (qy2 * inv + hvy * 7) * s2; az += (qz2 * inv + (r1 - 0.5) * 40) * s2; if (s2 > stun) pStun[i] = s2 > 1 ? 1 : s2; }
      }
      ux += ax * dt; uy += ay * dt; uz += az * dt; x += ux * dt; y += uy * dt; z += uz * dt;
      if (rel > 0 && gy > 0) { const fl = CAM_Y + (floorY - r1 * 0.5 - CAM_Y) * ps; if (y > fl) { y = fl; if (uy > 0) uy *= -0.12; ux += (r2 - 0.5) * dt * 10; ang = 0; } }
      px[i] = x; py[i] = y; pz[i] = z; vx[i] = ux; vy[i] = uy; vz[i] = uz;
      const v2 = (ux - fvx) * (ux - fvx) + (uy - fvy) * (uy - fvy);
      if (v2 > 9 && rel < 0.5) ang = Math.atan2(uy, ux);                   // in flight a glyph banks along its path
      let da = ang - pAng[i]; da -= TAU * Math.round(da / TAU); const a2 = pAng[i] += da * e9;
      const sz = pSize[i] += (size - pSize[i]) * e9;
      let al = pAlpha[i] += (1 - pAlpha[i]) * e9;
      if (!closed) { const e = Math.min(tau, T - tau) * 2; if (e < 1) al *= e < 0 ? 0 : e; }
      al *= quietA; if (al < 0.012) continue;
      const q = o * 9, c = pRole[i] * 3, shade = 0.82 + 0.18 * r2, u8 = o * STRIDE + 32;
      IF[q] = x; IF[q + 1] = y; IF[q + 2] = z; IF[q + 3] = a2; IF[q + 4] = sz; IF[q + 5] = pTile[i]; IF[q + 6] = pAdv[i]; IF[q + 7] = mixF;
      IU[u8] = pal[c] * shade; IU[u8 + 1] = pal[c + 1] * shade; IU[u8 + 2] = pal[c + 2] * shade; IU[u8 + 3] = al * 255; o++;
    }
  }
  /* The air: glyphs that belong to no letter fly as one loose flock by the caret, a ball of offsets
     that is slowly sheared and turned, waiting to be called down. */
  const empty = live.length ? 0 : 1, crowd = Math.min(1, nAir / 4000), RX = 1.5 + 2.2 * empty + 2 * crowd + 0.5 * fsin(t * 0.21), RY = 0.45 + 0.9 * empty + 0.5 * crowd + 0.2 * fsin(t * 0.33 + 1), RZ = 1.8 + 2 * crowd;
  const acx = clamp(caret.x + 1.2 * (1 - empty), -viewW / 2 + 2, viewW / 2 - 2.5) + 0.6 * fsin(t * 0.23), acy = caret.y - (0.2 + 1.2 * Math.min(1, nAir / 4000)) * (1 - empty) + 0.4 * fsin(t * 0.31 + 2), shx = 0.9 * fsin(t * 0.17), shy = 0.6 * fsin(t * 0.13 + 4);
  const dim = (1 - 0.3 * wth.dark) * (nAir > 1200 ? Math.sqrt(1200 / nAir) : 1);
  for (let k = nAir - 1; k >= 0; k--) {
    const i = air[k], r1 = pRnd[i], r2 = pRnd2[i];
    if (pTTL[i] < 1e8 && (pTTL[i] -= dt) <= 0) { airRemove(i); parked[nParked++] = i; continue; }
    const ox = r1 * 2 - 1, oy = r2 * 2 - 1, oz = fsin(i * 0.618), w = t * (0.25 + 0.3 * r2) + r1 * TAU, cw = fsin(w + 1.5708), sw = fsin(w);
    const qx1 = ox * cw - oz * sw, qz1 = ox * sw + oz * cw;
    const hx = acx + (qx1 + oy * shx) * RX, hy = acy + (oy + qx1 * shy) * RY + (0.35 + 0.5 * crowd) * fsin(t * 0.6 + qx1 * 2.4), hz = qz1 * RZ;
    let x = px[i], y = py[i], z = pz[i], ux = vx[i], uy = vy[i], uz = vz[i];
    // the standing flock holds its formation; glyphs just released only drift, lift and thin out where they were let go
    const ks = pTTL[i] > 1e8 ? 5 : 0.7, kd = pTTL[i] > 1e8 ? 2.1 : 1.3, lift = pTTL[i] > 1e8 ? 0 : 1.6;
    let ax = (hx - x) * ks - ux * kd + 1.5 * fsin(t * 0.9 + r2 * 30) + lift * fsin(y * 0.9 + t * 0.8), ay = (hy - y) * ks - uy * kd + 1.5 * fsin(t * 1.1 + r1 * 30) - lift * (0.8 + fsin(x * 0.8 - t)), az = (hz - z) * ks - uz * kd;
    if (hand) {
      const wx = x - hox, wy = y - hoy, wz = z - hoz, tt = wx * hdx + wy * hdy + wz * hdz, qx2 = wx - hdx * tt, qy2 = wy - hdy * tt, qz2 = wz - hdz * tt, q2 = qx2 * qx2 + qy2 * qy2 + qz2 * qz2;
      if (q2 < R2) { const fo = 1 - q2 / R2, s2 = fo * fo * hp, inv = 46 / (Math.sqrt(q2) + 0.05); ax += (qx2 * inv + hvx * 7) * s2; ay += (qy2 * inv + hvy * 7) * s2; az += qz2 * inv * s2; }
    }
    ux += ax * dt; uy += ay * dt; uz += az * dt; x += ux * dt; y += uy * dt; z += uz * dt;
    px[i] = x; py[i] = y; pz[i] = z; vx[i] = ux; vy[i] = uy; vz[i] = uz;
    let da = (ux * ux + uy * uy > 0.05 ? Math.atan2(uy, ux) : 0) - pAng[i]; da -= TAU * Math.round(da / TAU); const a2 = pAng[i] += da * e4;
    const sz = pSize[i] += ((0.07 + 0.07 * r2) - pSize[i]) * e4 * 0.6;
    const ttl = pTTL[i], al = pAlpha[i] += ((ttl < 0.8 ? ttl / 0.8 : 1) * (0.3 + 0.3 * r1) - pAlpha[i]) * e4;
    if (al < 0.012) continue;
    const q = o * 9, u8 = o * STRIDE + 32, c = pRole[i] === 1 ? RUBRIC : BONE, sh = dim * (pRole[i] === 1 ? 0.8 : 1.15);
    IF[q] = x; IF[q + 1] = y; IF[q + 2] = z; IF[q + 3] = a2; IF[q + 4] = sz; IF[q + 5] = pTile[i]; IF[q + 6] = pAdv[i]; IF[q + 7] = airMix;
    IU[u8] = c[0] * sh; IU[u8 + 1] = c[1] * sh; IU[u8 + 2] = c[2] * sh; IU[u8 + 3] = al * 255; o++;
  }
  // keep a small standing flock in the air even when nothing has been released lately
  for (let k = 0; k < 24 && nPerm < AIR_KEEP && nParked; k++) { const i = parked[--nParked]; unpark(i); if (!pTile[i] && AT.map.size) pTile[i] = (i * 7) % AT.map.size; nPerm++; airAdd(i, 1e9); }
  count = o;
}
function draw() {
  if (AT.dirty) { AT.dirty = false; gl.bindTexture(gl.TEXTURE_2D, texA); gl.generateMipmap(gl.TEXTURE_2D); if (faceB) { gl.bindTexture(gl.TEXTURE_2D, texB); gl.generateMipmap(gl.TEXTURE_2D); } }
  gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT);
  if (!count) return;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texA); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, faceB ? texB : texA);
  gl.uniformMatrix4fv(uVP, false, cam.vp);
  gl.bindBuffer(gl.ARRAY_BUFFER, instGL); gl.bufferSubData(gl.ARRAY_BUFFER, 0, IF, 0, count * 9);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
}

/* ---------- lettering sources, and the wave that carries a switch across the page ---------- */
const SRC = W.sources().slice();
const byName = name => { const q = String(name).toLowerCase(); return SRC.find(s => s.name.toLowerCase() === q) || SRC.find(s => s.name.toLowerCase().includes(q)); };
{ // letterings nobody drew: skeletons of one written in the measured style of another, and field blends
  const pair = (a, b, fn) => { const A = byName(a), B = byName(b); if (A && B && A !== B) SRC.splice(Math.min(SRC.length, 3 + SRC.filter(s => s.kind === 'bred' || s.kind === 'mix').length * 4), 0, fn(A, B)); };
  pair('Kuber cursive', 'Cooper Black', W.breed); pair('Georgia', 'Impact', W.breed); pair('Georgia', 'Segoe Script', (a, b) => W.mix(a, b, 0.5)); pair('Old English', 'Arial Black', (a, b) => W.mix(a, b, 0.5));
}
const firstOf = names => { for (const n of names) { const s = byName(n); if (s) return s; } return SRC[0]; };
shapeSrc = (P.get('src') && byName(P.get('src'))) || firstOf(['Cooper Black', 'Georgia × Impact', 'Arial Black', 'Impact', 'Georgia', 'serif']);
// The small type starts as a bold grotesque: at eight or nine pixels it needs the ink.
if (W.fontInstalled('Arial')) SRC.push(W.fontSource('Arial', { weight: 700, name: 'Arial Bold' }));
faceA = (P.get('small') && byName(P.get('small'))) || (P.get('src') && P.get('both') ? shapeSrc : firstOf(['Arial Bold', 'sans-serif']));
let wave = null;
/* Switch the shape lettering, the small face, or both. Letters are rebuilt one after another in
   reading order, so the new shapes travel across the page and the crowd re-forms behind the front;
   the small type crossfades between the two distance fields letter by letter as the front passes. */
function switchTo(shape, face) {
  if (wave) finishWave();
  if (shape) shapeSrc = shape;
  const newFace = face && face !== faceA;
  if (newFace) faceB = face;
  wave = { face: !!newFace, queue: newFace ? Array.from(AT.map.keys()) : [], todo: live.slice(), k: 0, start: 0, shape: !!shape };
  showNames();
}
function stepWave(now, t0) {
  const w = wave;
  while (w.queue.length && performance.now() - t0 < 7) { const ch = w.queue.pop(); bake(texB, faceB, ch, AT.map.get(ch)); }
  if (w.queue.length) return;
  if (!w.start) w.start = now;
  const due = Math.min(w.todo.length, Math.ceil((now - w.start) / 1000 * Math.max(24, w.todo.length / 1.3))); let changed = false;
  while (w.k < due && performance.now() - t0 < 9) {
    const L = w.todo[w.k++]; if (L.dead) continue;
    if (w.shape) setGlyph(L, shapeSrc); if (w.face) L.faceTT = 1;
    L.dirty = false; buildLetter(L); changed = true;
  }
  if (w.face) airMix = Math.min(1, airMix + 0.02);
  if (changed) relayout();
  if (w.k >= w.todo.length && (!w.face || (now - w.start > 900 && live.every(L => L.faceT >= 1) && airMix >= 1))) finishWave();
}
function finishWave() {
  const w = wave; wave = null;
  for (; w.k < w.todo.length; w.k++) { const L = w.todo[w.k]; if (!L.dead) { if (w.shape) setGlyph(L, shapeSrc); L.dirty = true; } }
  if (w.face) {
    for (const ch of w.queue) bake(texB, faceB, ch, AT.map.get(ch));
    const tx = texA; texA = texB; texB = tx; faceA = faceB; faceB = null; airMix = 0; AT.dirty = true;
    for (const L of live) L.faceT = L.faceTT = 0;
  }
  relayout();
}
function step(dir, what) {                          // what: 'both' | 'face' | 'shape'
  const cur = what === 'face' ? smallFace() : shapeSrc, next = SRC[(SRC.indexOf(cur) + dir + SRC.length) % SRC.length];
  switchTo(what === 'face' ? null : next, what === 'shape' ? null : next);
}

/* ---------- the loop ---------- */
let last = performance.now(), slow = 0, T0 = last, demoSwitched = false, demoN = 0, hudAt = 0;
const DEMO_PAIRS = [['Georgia × Impact', 'Georgia'], ['Impact', 'Arial Bold'], ['Old English Text MT ↔ Arial Black', 'Arial Bold'], ['Cooper Black', 'Arial Bold'], ['Georgia', 'Georgia'], ['Arial Black', 'Arial Bold'], ['Cooper Black', 'Arial Bold']];
function housekeeping(now) {
  const t0 = performance.now();
  if (wave) stepWave(now, t0);
  let dirty = 0;
  for (let k = live.length - 1; k >= 0; k--) { const L = live[k]; if (!L.dirty) continue; if (performance.now() - t0 < 6) buildLetter(L); else dirty++; }
  if (!dirty && !wave) {
    // The crowd is finite. If the page asks for more glyphs than there are, every letter is re-laid coarser; if it has room, finer.
    let need = 0, starved = false; for (const L of live) { need += L.need; if (L.n < L.need) starved = true; }
    if (need > BUDGET && pressure < 12) { pressure *= Math.max(1.1, Math.sqrt(need / BUDGET)); for (const L of live) L.dirty = true; }
    else if (need < BUDGET * 0.5 && pressure > 1) { pressure = Math.max(1, pressure / 1.2); for (const L of live) L.dirty = true; }
    else if (starved) { for (const L of live) if (L.n < L.need) L.dirty = true; }
    // the passage settles into letters that were laid before it was written: a few are re-texted each frame
    else if (cx.state.pause > 0.6) for (let k = 0, done = 0; k < live.length && done < 3; k++) if (live[k].ver !== textVer) { buildLetter(live[k]); done++; }
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = clamp(raw, 0.001, 0.034), t = (now - T0) / 1000; last = now;
  slow = lerp(slow, Math.min(raw, 0.034), 0.012); if (slow > 0.0225 && BUDGET > 12000) { BUDGET = Math.round(BUDGET * 0.9); slow = 0.017; }   // sustained slow frames: stand fewer glyphs
  const st = cx.update(dt); updateWeather(st, dt);
  housekeeping(now);
  updateCamera(t, dt);
  simulate(dt, t); draw();
  // the demo also shows a lettering switch: once per line, while the line is held
  if (kb.playing && !kb.user && !demoSwitched && st.pause > 1.2 && live.length > 5) { demoSwitched = true; const p = DEMO_PAIRS[demoN++ % DEMO_PAIRS.length], s = byName(p[0]), f = byName(p[1]); if (s) switchTo(s, f || null); }
  if (now - hudAt > 300) { hudAt = now; document.body.classList.toggle('typing', st.pause < 1.5 && kb.user); document.getElementById('count').textContent = live.length ? `${live.length} letter${live.length > 1 ? 's' : ''} stood in by ${nStanding.toLocaleString('en')} · ${nAir.toLocaleString('en')} in the air` : `${nAir.toLocaleString('en')} letters in the air`; }
}

/* ---------- input ---------- */
cx = W.context();
kb = W.input({
  onInsert(ch) { const info = cx.key(ch); relayout(); if (ch === '!') scatter(0.3 + 0.2 * cx.state.last.shout, live.slice(-12), true); return info; },
  onDelete() { cx.erase(); relayout(); },
  onClear() { cx.reset(); base = 0; demoSwitched = false; relayout(); },
  onKey(e) {
    if (e.key === 'Tab') { document.body.classList.toggle('open'); e.preventDefault(); return false; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { step(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey ? 'face' : e.ctrlKey || e.altKey ? 'shape' : 'both'); e.preventDefault(); return false; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { setLevel(level + (e.key === 'ArrowUp' ? 1 : -1)); e.preventDefault(); return false; }
    if (e.key === 'Escape') { kb.clear(); kb.user = kb.user || !kb.playing; e.preventDefault(); return false; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { savePNG(); e.preventDefault(); return false; }
  }
});
function setLevel(v) { level = clamp(v, 0, LEVELS.length - 1); pressure = 1; for (const L of live) L.dirty = true; showNames(); }
function savePNG() { draw(); canvas.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'murmur-' + Date.now() + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }); }
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); cam.aspect = w / h; viewW = VIEW_H * cam.aspect; relayout();
}
addEventListener('resize', resize);
const setPtr = e => { ptr.nx = e.clientX / innerWidth * 2 - 1; ptr.ny = 1 - e.clientY / innerHeight * 2; ptr.on = true; };
canvas.addEventListener('pointermove', e => {
  const ox = ptr.nx, oy = ptr.ny; setPtr(e);
  if (ptr.down) { cam.dragYaw = clamp(cam.dragYaw - (ptr.nx - ox) * 1.1, -1.25, 1.25); cam.dragPitch = clamp(cam.dragPitch + (ptr.ny - oy) * 0.5, -0.5, 0.5); cam.hold = false; }
  ptr.power = Math.min(1, ptr.power + 0.25 + Math.hypot(ptr.nx - ox, ptr.ny - oy) * 6);
});
canvas.addEventListener('pointerdown', e => { setPtr(e); ptr.down = true; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { ptr.down = false; });
canvas.addEventListener('pointerleave', () => { ptr.on = false; });
canvas.addEventListener('wheel', e => {
  e.preventDefault(); setPtr(e);
  if (cam.zoomT <= 1.02 || e.deltaY < 0) { cam.fx = lerp(cam.fx, ptr.wx, cam.zoomT <= 1.02 ? 1 : 0.35); cam.fy = lerp(cam.fy, ptr.wy, cam.zoomT <= 1.02 ? 1 : 0.35); }
  cam.zoomT = clamp(cam.zoomT * Math.exp(-e.deltaY * 0.0016), 1, 9);
}, { passive: false });

/* ---------- interface ---------- */
const $ = id => document.getElementById(id);
function showNames() {
  const s = shapeSrc.name, f = smallFace().name;
  $('names').innerHTML = s === f ? `<em>${s}</em>` : `<em>${s}</em><span>made of</span><em>${f}</em>`;
  $('grain').textContent = `${level + 1} / ${LEVELS.length}`;
  const list = $('list'); list.textContent = '';
  SRC.forEach(src => {
    const li = document.createElement('li'), isS = src === shapeSrc, isF = src === smallFace();
    li.className = (isS ? 'shape ' : '') + (isF ? 'text' : ''); li.innerHTML = `<u>${isS && isF ? '●' : isS ? '◐' : isF ? '○' : ''}</u>`; li.appendChild(document.createTextNode(src.name));
    li.onclick = e => switchTo(e.shiftKey ? null : src, e.altKey ? null : src);
    list.appendChild(li);
  });
}
const adopt = src => { if (!src) return; if (!SRC.includes(src)) SRC.unshift(src); switchTo(src, src); };
const drop = W.dropTarget(adopt);
$('bDraw').onclick = () => W.drawPad(adopt);
$('bOpen').onclick = () => drop.pick();
$('bBreed').onclick = () => { if (shapeSrc !== smallFace()) adopt(W.breed(shapeSrc, smallFace())); else { const o = SRC[rand.int(0, SRC.length - 1)]; if (o !== shapeSrc) adopt(W.breed(shapeSrc, o)); } };

for (const ch of 'aletterisacrowd') tileOf(ch);      // something for the first flock to be made of
resize(); showNames();
requestAnimationFrame(frame);
kb.demo(['A letter is a crowd.', "Every font you've ever used is a box.", 'LOUD! then quiet... a whisper', 'rain falls into the river', 'round and round and round', 'the glass will SHATTER!', 'cold. frozen. still.', "No two of your e's match.", 'give your keyboard an identity!'], { cps: 8, hold: 5600 });
window.MURMUR = { stats: () => ({ letters: live.length, standing: nStanding, air: nAir, parked: nParked, drawn: count, pressure, budget: BUDGET, E: eNow, recede, base, shape: shapeSrc.name, face: smallFace().name, tiles: AT.map.size }) };
})();
