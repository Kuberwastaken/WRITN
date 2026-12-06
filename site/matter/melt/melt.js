/* WRITN 01 · MELT — a letter is a field.

   Nothing here is an outline. Every letter on the page is a signed distance field, poured into one
   shared field where neighbours fuse, and the page is lit as a single body of matter.

   Two GPU passes per frame:

   1. FIELD. Each letter is an instanced quad drawn into two float targets with additive blending.
      With e = its distance in px and w = exp(-k e):
        T0 = sum of ( w, w*w, w * swell, w * fresh )    T1 = sum of w * ( cold, melt, relief, warmth )
      -log(sum w)/k is a smooth union of every letter (k = how eagerly strokes reach for each other).
      sum w*w over (sum w)^2 tells how evenly the two nearest letters share a point, which gives the
      distance to the seam between them: that is where the hairline gaps of the swollen state run.
      The other sums are per-letter properties blended by the same weights, so each letter keeps its
      own material and its own ink (a frozen blue word next to a molten red one) with no hard edge anywhere.

   2. MATTER. A full-screen pass turns the field into stuff: weight is an iso-level (swell), relief
      comes from the depth below the surface, normals from its gradient, and the material (wet ink,
      swollen stone, crystal facets, liquid metal) is a continuous mix chosen per letter by context.

   The glyph atlas stores, beside the distance d, a second value q ("may this point swell?"): 0 along
   the creases of the letter's own exterior field (the middle of a counter, the axis of a notch), so
   a letter can grow until it fills its cell of the page and still keep the cuts that make it legible.
   A third value T, the local stroke thickness, lets the same field thin to a hairline (see tileData). */
(function () {
'use strict';
const W = window.WRITN, clamp = W.clamp, lerp = W.lerp;
const N = W.CELL, EM = W.EM, OY = W.OY;
const TILE = 128, COLS = 10, CAP = COLS * COLS, LAYERS = 5;      // atlas: one layer per lettering
const ROWS = 32, ROW_Y0 = -1.15, ROW_DY = 0.05;                   // side profiles used to pack letters
const STR = 36, MAXI = 1400;                                      // floats per instance (nine vec4 attributes), instance cap
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const $ = id => document.getElementById(id);

const canvas = $('page');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
const okFloat = gl && gl.getExtension('EXT_color_buffer_float');
if (!okFloat) { $('fail').style.display = 'flex'; return; }
// 32-bit targets let a letter be felt far across the page; half floats still work, with a shorter reach.
const FULL = !!(gl.getExtension('EXT_float_blend') && gl.getExtension('OES_texture_float_linear'));
const LIM = FULL ? 38 : 5.2;

/* ---------- shaders ---------- */
/* The fragment stage is kept to few inputs on purpose: on Intel Iris Xe (D3D11) a version of this shader
   that read 34 varying components wrote garbage into the last channel of the second target. */
const FIELD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iPos;     // x, y (canvas px, baseline origin), px per em, rotation
layout(location=2) in vec4 iBox;     // ink box, em
layout(location=3) in vec4 iTile;    // tile A, layer A, tile B, layer B
layout(location=4) in vec4 iMorph;   // A->B mix, blob mix, weight offset (em), swell (em)
layout(location=5) in vec4 iMisc;    // reach (em), fresh, shear, seed
layout(location=6) in vec4 iMat;     // cold, melt, relief, warmth 0..1
layout(location=7) in vec4 iFx;      // warp (em), drip, blob radius (em), thinning
layout(location=8) in vec4 iExt;     // drip start y, drip length (em), blob centre
layout(location=9) in vec4 iWarp;    // stretch x, y of the space the letter lives in
uniform vec2 uRes;
out vec2 vP;                         // position in the letter's own em space
out vec4 vEdge;                      // distance to the four sides of the quad, 1 = fully inside the letter's reach
flat out vec4 fTile, fMorph, fMat, fA, fB;
flat out vec2 fC;
void main() {
  vec2 lo = iBox.xy - iMisc.x, hi = iBox.zw + iMisc.x; hi.y += iExt.y;
  vec2 p = mix(lo, hi, aCorner);
  vec2 q = vec2((p.x - iMisc.z * p.y) * iWarp.x, p.y * iWarp.y) * iPos.z;
  float c = cos(iPos.w), s = sin(iPos.w);
  vec2 w = iPos.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  vP = p; vEdge = vec4(p - lo, hi - p) / (0.3 * iMisc.x);
  fTile = iTile; fMorph = iMorph; fMat = iMat;
  fA = vec4(iMisc.y, iMisc.w, iFx.x, iFx.y);            // fresh, seed, warp, drip
  fB = vec4(iFx.z, iExt.x, iExt.zw);                    // blob radius, drip start, blob centre
  fC = vec2(iFx.w, iPos.z * sqrt(iWarp.x * iWarp.y));   // thinning, px per em
  gl_Position = vec4(w.x / uRes.x * 2.0 - 1.0, 1.0 - w.y / uRes.y * 2.0, 0.0, 1.0);
}`;

const FIELD_FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray uAtlas;
uniform float uK, uTime, uWMax, uPtrR, uHair;
uniform vec2 uView;                  // field height in texels, canvas px per field texel
uniform vec4 uPtr[4];                // x, y, heat, press
in vec2 vP;
in vec4 vEdge;
flat in vec4 fTile, fMorph, fMat, fA, fB;
flat in vec2 fC;
layout(location=0) out vec4 o0;
layout(location=1) out vec4 o1;
const float COLS = ${COLS}.0, HALF = ${(0.5 / TILE).toFixed(6)};
const vec2 CELL0 = vec2(-0.5, ${(-OY / EM).toFixed(5)});
// (distance in em, swellability, stroke thickness). Past the edge of its cell a letter's distance simply keeps growing.
vec3 glyph(float tile, float layer, vec2 p) {
  vec2 c = (p - CELL0) * 0.5, cc = clamp(c, HALF, 1.0 - HALF);
  float t = tile + 0.5;
  vec3 v = texture(uAtlas, vec3((vec2(floor(mod(t, COLS)), floor(t / COLS)) + cc) / COLS, layer)).rgb;
  return vec3(v.x + length(c - cc) * 2.0, v.yz);
}
void main() {
  vec2 p = vP; float seed = fA.y;
  // every letter carries its own slow distortion, so no two are ever the same drawing
  p += fA.z * vec2(sin(p.y * 4.1 + seed * 31.0 + uTime * 0.55) + 0.5 * sin(p.y * 9.7 - seed * 17.0 - uTime * 0.38),
                   sin(p.x * 4.9 + seed * 23.0 + uTime * 0.47) + 0.5 * sin(p.x * 11.3 + seed * 11.0 + uTime * 0.31));
  // drips: narrow bands of the letter's foot are stretched downward
  if (fA.w > 0.002 && p.y > fB.y) {
    float u = p.x * 8.0 + seed * 40.0;
    float D = fA.w * (3.4 * smoothstep(0.62, 0.93, 0.5 + 0.5 * sin(u)) + 1.6 * smoothstep(0.78, 0.96, 0.5 + 0.5 * sin(u * 2.3 + 1.7)));
    p.y = fB.y + (p.y - fB.y) / (1.0 + D);
  }
  vec3 a = glyph(fTile.x, fTile.y, p);
  if (fMorph.x > 0.001) a = mix(a, glyph(fTile.z, fTile.w, p), fMorph.x);
  // a letter is born from, and is pulled back into, a drop
  if (fMorph.y > 0.001) a = mix(a, vec3(length(vP - fB.zw) - fB.x, 1.0, fB.x), fMorph.y);
  vec2 world = vec2(gl_FragCoord.x, uView.x - gl_FragCoord.y) * uView.y;
  float heat = 0.0, dent = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 v = world - uPtr[i].xy; float g = exp(-dot(v, v) / (uPtrR * uPtrR));
    heat += uPtr[i].z * g; dent += uPtr[i].w * (g * g * g * 1.3 - g * 0.3);     // a finger: a dent with a raised rim
  }
  // thinning takes a share of the local stroke thickness, and always leaves a hairline
  float d = a.x + fC.x * max(0.0, 0.95 * a.z - uHair / fC.y) - fMorph.z + dent * 0.12;
  float win = smoothstep(0.0, 1.0, min(min(vEdge.x, vEdge.y), min(vEdge.z, vEdge.w)));
  float w = min(exp(-uK * d * fC.y), uWMax) * win;
  o0 = vec4(w, w * w, w * (fMorph.w + heat * 0.08) * smoothstep(0.2, 0.7, a.y) * fC.y, w * fA.x);
  o1 = w * fMat;
}`;

const FULL_VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`;

const MATTER_FS = `#version 300 es
precision highp float;
uniform sampler2D uT0, uT1, uPaper;
uniform vec2 uRes, uTap;
uniform float uK, uEm, uLim, uDpr, uBleed, uGapHalf, uStroke, uPtrR, uBody, uFacet, uDark;
uniform vec3 uPaperCol;
uniform vec4 uPage;
uniform vec4 uPtr[4];
out vec4 outCol;
const vec3 LIGHT = vec3(-0.5179, -0.6374, 0.5707);     // from the top left, y down

float tri(float x) { return abs(fract(x) - 0.5) * 2.0 - 0.5; }
// Three families of straight creases: a function made only of flat facets. Added to the field it
// chips an outline into a polygon; added to the height it breaks a surface into crystal planes.
float lattice(vec2 p) {
  p /= uEm * uFacet;
  return tri(dot(p, vec2(2.1, 0.9)) + 0.13) * 0.5 + tri(dot(p, vec2(-1.2, 2.6)) + 0.41) * 0.33 + tri(dot(p, vec2(3.3, -2.2)) + 0.77) * 0.22;
}
vec2 uvOf(vec2 px) { return vec2(px.x, uRes.y - px.y) / uRes; }
float seg(float a, float b, float x) { return clamp((x - a) / (b - a), 0.0, 1.0); }
// One ink, whose colour is its temperature: cerulean when cold, ultramarine at rest, through violet to vermilion when warm.
vec3 inkOf(float w) {
  vec3 c = mix(vec3(0.02, 0.40, 0.66), vec3(0.04, 0.22, 0.76), seg(-1.0, -0.45, w));
  c = mix(c, vec3(0.11, 0.12, 0.80), seg(-0.45, 0.0, w));
  c = mix(c, vec3(0.60, 0.06, 0.50), seg(0.0, 0.4, w));
  c = mix(c, vec3(0.88, 0.10, 0.15), seg(0.4, 0.75, w));
  c = mix(c, vec3(0.95, 0.29, 0.04), seg(0.75, 1.0, w));
  return mix(c, c * 0.25 + vec3(0.03, 0.025, 0.05), uDark);
}
// x: signed distance to the surface of the matter (px, negative inside)
// y: how far this point is from the nearest seam between two letters (large when no seam is drawn)
vec2 fieldAt(vec2 px, out float P1) {
  vec4 a = texture(uT0, uvOf(px));
  P1 = max(a.r, 1e-37);
  float kE = -log(P1);
  float F = kE / uK - a.b / P1;
  float rho = clamp(a.g / max(P1 * P1, 1e-37), 0.5, 1.0);
  float r = (1.0 - rho) / (rho + sqrt(max(2.0 * rho - 1.0, 0.0)));      // weight ratio of the two nearest letters
  float seam = -0.5 * log(max(r, 1e-9)) / uK;
  float ga = smoothstep(0.05, 0.14, a.b / P1 / uEm) * (1.0 - smoothstep(uLim * 0.8, uLim, kE));     // seams open as letters swell
  vec2 edge = max(uPage.xy - px, px - uPage.zw);
  return vec2(max(F, max(edge.x, edge.y)), seam - uGapHalf * (ga * 1.5 - 0.5) + (1.0 - ga) * uEm);
}
// x: depth below the surface, y: height of the relief there
vec2 relief(vec2 px, float cold, float R) {
  float P; vec2 f = fieldAt(px, P);
  float depth = min(-f.x, f.y) - cold * uEm * uFacet * 0.12 * lattice(px * 0.45);
  float t = clamp(depth / R, 0.0, 1.0);
  float h = R * mix(sqrt(t * (2.0 - t)), t * 0.9, cold);
  return vec2(depth, h);
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 a0 = texture(uT0, uv);
  float P1 = max(a0.r, 1e-37);
  vec4 mat = clamp(texture(uT1, uv) / P1, 0.0, 1.0);
  float ga = smoothstep(0.05, 0.14, a0.b / P1 / uEm);

  float heat = 0.0;
  for (int i = 0; i < 4; i++) { vec2 v = px - uPtr[i].xy; heat += uPtr[i].z * exp(-dot(v, v) / (uPtrR * uPtrR)); }
  heat = min(heat, 1.0);

  float cold = mat.x * (1.0 - 0.8 * heat), melt = max(mat.y, heat), fresh = clamp(a0.a / P1, 0.0, 1.0);
  float warm = clamp(mat.w * 2.0 - 1.0, 0.0, 1.0);
  float gloss = clamp(max(melt, fresh * 0.9), 0.0, 1.0) * (1.0 - cold);
  float rel = clamp(max(mat.z, max(fresh * 0.92, heat)), uBody, 1.0);
  vec3 ink = mix(inkOf(mat.w * 2.0 - 1.0), vec3(1.0, 0.30, 0.03), heat * 0.85);

  // the bevel: narrow on dry or stony letters, as wide as the stroke on liquid ones, wide on swollen blocks
  float R = uEm * mix(mix(clamp(uStroke * 0.7, 0.026, 0.055), clamp(uStroke, 0.035, 0.11), gloss), 0.085, max(ga, cold * 0.7));
  vec2 c = relief(px, cold, R);
  float hl = relief(px - vec2(uTap.x, 0.0), cold, R).y, hr = relief(px + vec2(uTap.x, 0.0), cold, R).y;
  float hu = relief(px - vec2(0.0, uTap.y), cold, R).y, hd = relief(px + vec2(0.0, uTap.y), cold, R).y;
  vec2 slope = vec2(hr - hl, hd - hu) / (2.0 * uTap);
  vec3 n = normalize(vec3(-slope, 1.0));
  if (cold > 0.01) {
    // crystal: the surface breaks into flat planes. Directions snap to a few angles, and every cell of a
    // coarse lattice turns that set of angles a little, so no two patches catch the light alike
    vec2 cp = px / (uEm * uFacet * 1.3);
    vec2 cell = floor(vec2(dot(cp, vec2(0.9, 0.44)), dot(cp, vec2(-0.5, 0.87))));
    vec2 rnd = fract(sin(vec2(dot(cell, vec2(12.9898, 78.233)), dot(cell, vec2(39.3468, 11.135)))) * 43758.5453);
    float st = 0.6283, ang = (floor(atan(slope.y, slope.x) / st + rnd.x) + 0.5 - rnd.x) * st, sl = smoothstep(0.12, 0.3, length(slope));
    vec3 nf = normalize(vec3(-cos(ang) * sl - (rnd.x - 0.5) * 0.35, -sin(ang) * sl - (rnd.y - 0.5) * 0.35, 1.0));
    n = normalize(mix(n, nf, cold));
  }
  vec4 grain = texture(uPaper, px / (300.0 * uDpr) + 0.31);
  n = normalize(n + vec3((grain.gb - 0.5) * 1.5 * (1.0 - gloss) * (1.0 - gloss) * (1.0 - 0.5 * cold), 0.0));

  float nl = dot(n, LIGHT), diff = max(nl, 0.0), wrap = nl * 0.5 + 0.5;
  float nh = max(dot(n, normalize(LIGHT + vec3(0.0, 0.0, 1.0))), 0.0);
  vec3 pale = mix(ink, vec3(1.0), 0.72);

  // swollen stone: matte pigment with grain
  vec3 stone = ink * (0.20 + 1.12 * wrap * wrap) * (0.9 + 0.4 * (grain.r - 0.5)) + pale * (pow(diff, 3.0) * 0.30 + pow(nh, 18.0) * 0.12);
  // liquid: a studio reflected in it. Cool it is mercury, warm it glows from inside
  vec3 r = vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0);
  float sky = smoothstep(-0.6, 0.7, dot(r.xy, LIGHT.xy) * 1.35 + 0.12);
  float lamp = smoothstep(0.76, 0.9, dot(r, LIGHT));
  vec3 liq = ink * (0.26 + 1.25 * sky) + pale * (lamp * 0.95 + pow(nh, 90.0) * 0.5);
  vec3 merc = mix(vec3(0.80, 0.83, 0.88), ink, 0.42) * (0.10 + 1.15 * sky * sky) + lamp;
  liq = mix(liq, merc, melt * 0.6 * (1.0 - warm) * (1.0 - heat));
  liq += ink * (warm * melt + heat) * 0.55 * smoothstep(0.0, R, c.x) + vec3(1.0, 0.75, 0.3) * heat * 0.25 * smoothstep(0.0, R, c.x);
  // crystal: pale, hard, every facet its own brightness
  vec3 ice = mix(ink, vec3(0.80, 0.91, 1.0), 0.6);
  vec3 cry = mix(mix(ink, vec3(0.05, 0.10, 0.22), 0.35) * 0.5, ice, pow(wrap, 1.5)) * 1.2 + vec3(1.0) * (pow(nh, 40.0) * 0.8 + pow(1.0 - n.z, 2.0) * 0.2);
  vec3 solid = mix(mix(stone, liq, gloss), cry, cold);

  // paper, lit by the same lamp, with the shadow the matter throws on it
  vec4 pt = texture(uPaper, px / (512.0 * uDpr));
  vec3 paper = uPaperCol * (1.0 - dot(pt.gb - 0.5, LIGHT.xy) * 0.3) * (0.99 + 0.035 * (pt.a - 0.5));
  float sl = uEm * 0.055, Ps;
  vec2 ps = px + normalize(LIGHT.xy) * sl;
  vec2 fs = fieldAt(ps, Ps);
  vec4 ms = texture(uT1, uvOf(ps)) / Ps;
  float shadow = smoothstep(sl * 0.15, -sl * 0.6, max(fs.x, -fs.y)) * clamp(max(ms.z, ms.w * 0.92), uBody, 1.0);
  float G = -c.x;
  paper *= 1.0 - 0.34 * shadow;
  paper *= 1.0 - 0.25 * rel * exp(-max(G, 0.0) / (uEm * 0.018));

  // wet ink: a dye in the paper. Fibres pull its edge about, pigment pools at the rim and settles in the grain
  float wet = (1.0 - rel) * min(uBleed, 1.0), reach = uDpr * clamp(uEm / uDpr * 0.03, 2.0, 5.0);          // how far the fibres carry it, px
  float fib = texture(uPaper, px / (512.0 * uDpr) * vec2(0.43, 0.39) + 0.5).r - 0.5 + (pt.r - 0.5) * 0.7;
  float Gw = G + fib * reach * 1.6 * wet;
  float soft = 0.75 + 0.13 * reach * wet;
  float dens = smoothstep(soft, -soft, Gw);
  float rim = exp(-abs(Gw) / (reach * 1.2));
  float halo = (1.0 - dens) * exp(-max(Gw, 0.0) / (reach * 0.8 * max(wet, 0.05))) * 0.2 * wet * clamp(0.4 + 3.5 * fib, 0.0, 1.5);
  float sd = dens * (0.96 + 0.22 * rim + 0.5 * (0.5 - pt.r)) + halo;
  vec3 stain = paper * pow(max(ink, vec3(0.03)), vec3(sd * 1.08));

  vec3 col = mix(stain, solid, smoothstep(0.75, -0.75, G) * rel);
  vec2 vc = uv - 0.5;
  col *= 1.0 - 0.16 * dot(vc, vc);
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  outCol = vec4(col, 1.0);
}`;

function compile(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('MELT shader: ' + gl.getShaderInfoLog(s));
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('MELT link: ' + gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const fieldProg = program(FIELD_VS, FIELD_FS), matterProg = program(FULL_VS, MATTER_FS);

/* ---------- GPU objects ---------- */
const inst = new Float32Array(MAXI * STR);
const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
const instBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
for (let i = 0; i < STR / 4; i++) { gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STR * 4, i * 16); gl.vertexAttribDivisor(1 + i, 1); }
gl.bindVertexArray(null);
const emptyVao = gl.createVertexArray(), ZERO = new Float32Array(4);

const atlasTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlasTex);
gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, COLS * TILE, COLS * TILE, LAYERS);
for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);

const fieldTex = [gl.createTexture(), gl.createTexture()], fbo = gl.createFramebuffer();
let Wc = 1, Hc = 1, dpr = 1, fs = 0.6, fw = 1, fh = 1;            // canvas px, device ratio, field scale and size
function allocField() {
  fw = Math.max(8, Math.round(Wc * fs)); fh = Math.max(8, Math.round(Hc * fs));
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  fieldTex.forEach((t, i) => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, FULL ? gl.RGBA32F : gl.RGBA16F, fw, fh, 0, gl.RGBA, FULL ? gl.FLOAT : gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
  });
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

/* Paper: fibres and specks drawn once into a tiling texture. R height, GB its slope, A slow mottling. */
const paperTex = (function () {
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d', { willReadFrequently: true }), r = W.rng(20261129);
  x.fillStyle = '#808080'; x.fillRect(0, 0, n, n); x.lineCap = 'round';
  const wrapped = (px, py, pad, draw) => { for (const ox of px < pad ? [0, n] : px > n - pad ? [0, -n] : [0]) for (const oy of py < pad ? [0, n] : py > n - pad ? [0, -n] : [0]) draw(px + ox, py + oy); };
  for (let i = 0; i < 6000; i++) {
    const len = 3 + r() * r() * 26, ang = r() * 6.2832, curl = r.range(-4, 4), w = 0.5 + r() * 1.2;
    x.strokeStyle = r.chance(0.5) ? `rgba(255,255,255,${0.05 + r() * 0.14})` : `rgba(0,0,0,${0.04 + r() * 0.12})`; x.lineWidth = w;
    wrapped(r() * n, r() * n, 60, (px, py) => { x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(ang) * len / 2 + curl, py + Math.sin(ang) * len / 2 - curl, px + Math.cos(ang) * len, py + Math.sin(ang) * len); x.stroke(); });
  }
  for (let i = 0; i < 3200; i++) {
    x.fillStyle = r.chance(0.4) ? `rgba(255,255,255,${0.1 + r() * 0.2})` : `rgba(0,0,0,${0.06 + r() * 0.2})`; const rad = 0.3 + r() * r() * 1.5;
    wrapped(r() * n, r() * n, 4, (px, py) => { x.beginPath(); x.arc(px, py, rad, 0, 7); x.fill(); });
  }
  const src = x.getImageData(0, 0, n, n).data, h = new Float32Array(n * n), out = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) h[i] = src[i * 4] / 255;
  // periodic value noise for the mottling, so the tile has no seam
  const cell = 8, lat = new Float32Array(cell * cell * 2); for (let i = 0; i < lat.length; i++) lat[i] = r();
  const mott = (u, v, o) => { const X = Math.floor(u), Y = Math.floor(v), fx = u - X, fy = v - Y, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), g = (a, b) => lat[o + ((b % cell + cell) % cell) * cell + ((a % cell + cell) % cell)]; return lerp(lerp(g(X, Y), g(X + 1, Y), sx), lerp(g(X, Y + 1), g(X + 1, Y + 1), sx), sy); };
  const at = (i, j) => h[((j + n) % n) * n + ((i + n) % n)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const o = (j * n + i) * 4, gx = (at(i + 1, j) - at(i - 1, j)) * 0.5, gy = (at(i, j + 1) - at(i, j - 1)) * 0.5;
    out[o] = clamp(at(i, j) * 255, 0, 255); out[o + 1] = clamp(127.5 + gx * 420, 0, 255); out[o + 2] = clamp(127.5 + gy * 420, 0, 255);
    out[o + 3] = 255 * (0.6 * mott(i / n * cell, j / n * cell, 0) + 0.4 * mott(i / n * cell * 2 + 3, j / n * cell * 2 + 5, cell * cell));
  }
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, out); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
})();

/* ---------- letterings: a WRITN source poured into one atlas layer ---------- */
const layerOwner = new Array(LAYERS).fill(null);
let current = null, previous = null;
const insts = [], dying = [];                     // letters on the page, letters being pulled back out

/* One glyph cell -> TILE x TILE texels of (d, q, T).
   q is 0 where the letter's own exterior field creases (the gradient taken over a step proportional
   to d collapses there) and 1 where it may swell freely.
   T is the thickness of the stroke a point belongs to: the depth of the ridge found by walking uphill
   from it. Thinning by a share of T takes every stroke to a hairline at once, thick or thin. */
function tileData(sdf) {
  const out = new Float32Array(TILE * TILE * 4), k = N / TILE, top = N - 1.001;      // RGBA: a three-channel float texture is slow to update on D3D
  const at = (x, y) => {
    const cx = x < 0 ? 0 : x > top ? top : x, cy = y < 0 ? 0 : y > top ? top : y, i = cx | 0, j = cy | 0, fx = cx - i, fy = cy - j, o = j * N + i;
    const v = (sdf[o] * (1 - fx) + sdf[o + 1] * fx) * (1 - fy) + (sdf[o + N] * (1 - fx) + sdf[o + N + 1] * fx) * fy;
    return x === cx && y === cy ? v : v + Math.hypot(x - cx, y - cy) / EM;
  };
  const ridge = new Float32Array(N * N).fill(-1), path = [], NB = [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1];
  const climb = p => {
    path.length = 0; let cur = p;
    while (ridge[cur] < 0) {
      path.push(cur); let best = cur, bv = sdf[cur]; const x = cur % N, y = (cur / N) | 0, inner = x > 0 && y > 0 && x < N - 1 && y < N - 1;
      // on the crest the two sides pull against each other and the gradient collapses
      const crest = inner && sdf[cur] < 0 && Math.hypot(sdf[cur + 1] - sdf[cur - 1], sdf[cur + N] - sdf[cur - N]) * EM * 0.5 < 0.55;
      if (inner && !crest) for (const d of NB) if (sdf[cur + d] < bv) { bv = sdf[cur + d]; best = cur + d; }
      if (best === cur) { ridge[cur] = Math.max(0, -sdf[cur]); break; }
      cur = best;
    }
    const t = ridge[cur]; for (const q of path) ridge[q] = t; return t;
  };
  for (let j = 0, o = 0; j < TILE; j++) for (let i = 0; i < TILE; i++, o += 4) {
    const x = (i + 0.5) * k - 0.5, y = (j + 0.5) * k - 0.5, d = at(x, y);
    let q = 1;
    if (d > 0 && d < 0.5) {
      const h = clamp(d * EM, 3, 46), s = EM / (2 * h), g = h * 0.7071;       // never wider than d, or the probe would cross the letter itself
      const m1 = Math.hypot(at(x + h, y) - at(x - h, y), at(x, y + h) - at(x, y - h)) * s;
      const m2 = Math.hypot(at(x + g, y + g) - at(x - g, y - g), at(x - g, y + g) - at(x + g, y - g)) * s;
      q = lerp(smooth(0.83, 0.96, Math.min(m1, m2)), 1, smooth(0.3, 0.5, d));      // cuts stay near the letter; far from it the cell just fills
    }
    out[o] = d; out[o + 1] = q; out[o + 2] = d < 0.06 ? climb(Math.round(y) * N + Math.round(x)) : 0.04;
  }
  // q and T are masks: soften them a little, hard steps would show as ragged cuts
  const tmp = new Float32Array(TILE * TILE);
  for (let c = 1; c < 3; c++) for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) tmp[j * TILE + i] = (out[(j * TILE + Math.max(0, i - 1)) * 4 + c] + 2 * out[(j * TILE + i) * 4 + c] + out[(j * TILE + Math.min(TILE - 1, i + 1)) * 4 + c]) / 4;
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) out[(j * TILE + i) * 4 + c] = (tmp[Math.max(0, j - 1) * TILE + i] + 2 * tmp[j * TILE + i] + tmp[Math.min(TILE - 1, j + 1) * TILE + i]) / 4;
  }
  return out;
}
class Lettering {
  constructor(src) { this.src = src; this.name = src.name; this.layer = -1; this.tiles = new Map(); this.used = 0; this.wSum = 0; this.wN = 0; }
  /* Half stroke width in em, measured from the fields seen so far (mean depth of a stroke is half its half-width). */
  get weight() { return this.wN ? this.wSum / this.wN : 0.05; }
  /* Thin letterings get a little body so they can hold a shape as matter. */
  get body() { return Math.max(0, 0.03 - this.weight) * 0.8; }
  claim() {
    if (this.layer >= 0) return true;
    let free = layerOwner.indexOf(null);
    if (free < 0) {                               // evict the least recently used lettering nothing on the page refers to
      const busy = new Set([current, previous]); for (const it of insts.concat(dying)) { busy.add(it.la); busy.add(it.lb); busy.add(it.pending); }
      let old = null; for (const o of layerOwner) if (!busy.has(o) && (!old || o.used < old.used)) old = o;
      if (!old) return false;
      free = old.layer; old.layer = -1; old.tiles.clear();
    }
    layerOwner[free] = this; this.layer = free; return true;
  }
  key(ch, vseed) { const n = this.src.variants ? this.src.variants(ch) : 1; return n > 1 ? ch + '\u0001' + (vseed % n) : ch; }
  /* Metrics of one letter, rasterising and uploading its field on first use. */
  tile(ch, vseed) {
    const key = this.key(ch, vseed); let m = this.tiles.get(key);
    if (m) return m;
    if (!this.claim()) return null;
    if (this.tiles.size >= CAP) return this.tiles.values().next().value;
    const g = this.src.glyph(ch, key.length > ch.length ? +key.slice(ch.length + 1) : 0), sdf = g.sdf, i = this.tiles.size;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlasTex);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, (i % COLS) * TILE, ((i / COLS) | 0) * TILE, this.layer, TILE, TILE, 1, gl.RGBA, gl.FLOAT, tileData(sdf));
    // side profiles: leftmost and rightmost ink per band of height, so neighbours can be packed against each other
    const L = new Float32Array(ROWS).fill(Infinity), R = new Float32Array(ROWS).fill(-Infinity);
    let x0 = N, x1 = -1, y0 = N, y1 = -1, depth = 0, area = 0;
    for (let j = 0; j < N; j++) {
      const row = Math.floor(((j + 0.5 - OY) / EM - ROW_Y0) / ROW_DY);
      for (let x = 0, o = j * N; x < N; x++, o++) {
        if (sdf[o] >= 0) continue;
        depth -= sdf[o]; area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (j < y0) y0 = j; if (j > y1) y1 = j;
        if (row >= 0 && row < ROWS) { const xe = (x - W.OX) / EM; if (xe < L[row]) L[row] = xe; if (xe + 1 / EM > R[row]) R[row] = xe + 1 / EM; }
      }
    }
    const Ld = L.slice(), Rd = R.slice();          // widen by one band so diagonal near-misses count
    for (let r = 0; r < ROWS; r++) for (const q of [r - 1, r + 1]) if (q >= 0 && q < ROWS) { if (L[q] < Ld[r]) Ld[r] = L[q]; if (R[q] > Rd[r]) Rd[r] = R[q]; }
    const empty = x1 < 0;
    m = { i, adv: g.adv, empty, L: Ld, R: Rd, box: empty ? { x0: 0, y0: -0.1, x1: g.adv, y1: 0 } : { x0: (x0 - W.OX) / EM, y0: (y0 - OY) / EM, x1: (x1 + 1 - W.OX) / EM, y1: (y1 + 1 - OY) / EM } };
    if (!empty && /[a-z]/i.test(ch)) { this.wSum += 2 * depth / area; this.wN++; }
    this.tiles.set(key, m); return m;
  }
}
const letterings = W.sources().map(s => new Lettering(s));
function addLettering(src) { const L = new Lettering(src); letterings.splice(letterings.indexOf(current) + 1, 0, L); return L; }

/* ---------- the page ---------- */
const cx = W.context();
const ents = [];                                   // one entry per typed character: { ch, it }
const page = { x0: 0, y0: 0, x1: 1, y1: 1 }, lay = { x: 0, y: 0, w: 1, h: 1 };
const caret = { x: 0, y: 0, tx: 0, ty: 0, s: 60 };
const G = { scroll: false, P: 0, Pt: 0, S: 120, St: 120, kEm: 26, warmth: 0, dark: 0, bleed: 0.7, energy: 0, tension: 0, stroke: 0.06, ink: [0.1, 0.12, 0.8] };
const ptr = { x: -9999, y: -9999, inside: false, heat: 0, press: 0, down: false, trail: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], lastDrop: 0 };
let needLayout = true, serial = 0, pageSeed = (Math.random() * 1e9) | 0, now = 0, frameStart = 0;

/* Words that do what they say. The core lexicon gives the material; this one bends the space a word sits in. */
const ACT = { tall: 'tall rise rising high up tower stretch pull long climb giant', flat: 'flat push crush squash low wide press sink sunk down flatten',
  big: 'big huge giant enormous massive', small: 'small tiny little thin', lean: 'lean wind fall falling slide', apart: 'break broken shatter crack split apart scatter' };
const ACTS = new Map(); for (const [k, ws] of Object.entries(ACT)) for (const w of ws.split(' ')) { if (!ACTS.has(w)) ACTS.set(w, []); ACTS.get(w).push(k); }
function lookOf(raw) {
  const info = W.wordInfo(raw), t = k => info.tags.includes(k) ? 1 : 0;
  const w = raw.replace(/[^A-Za-z]/g, '').toLowerCase(), acts = ACTS.get(w) || ACTS.get(w.replace(/(s|ed|ing|ly)$/, '')) || [], a = k => acts.includes(k) ? 1 : 0;
  const heavy = t('heavy'), quiet = t('quiet');
  return {
    cold: Math.max(t('cold'), t('sharp')), melt: Math.max(t('liquid'), t('warm') * 0.8),
    loud: clamp(info.shout * 0.9 + t('loud') * 0.9 + heavy * 0.8 + t('dark') * 0.3, 0, 1), quiet,
    f: clamp(1 + 0.85 * info.shout + 0.3 * t('loud') + 0.25 * heavy - 0.38 * quiet + 0.2 * t('grow') + 0.45 * a('big') - 0.4 * a('small'), 0.5, 2.2),
    ax: 1 + 0.3 * a('flat') + 0.12 * heavy - 0.14 * a('tall') + 0.18 * t('fast'), ay: 1 - 0.4 * a('flat') - 0.16 * heavy + 0.6 * a('tall') + 0.25 * t('grow'),
    sh: 0.28 * t('fast') + 0.3 * a('lean'), apart: a('apart') || t('sharp'), warm: info.valence * 0.9
  };
}
/* Dress every letter of the trailing word in what the word now means. */
function dressWord() {
  let i = ents.length; while (i > 0 && ents[i - 1].it) i--;
  const word = ents.slice(i), k = lookOf(word.map(e => e.ch).join(''));
  for (const { it } of word) {
    it.f = k.f; it.tax = k.ax; it.tay = k.ay; it.tsh = it.sh0 + k.sh; it.apart = k.apart;
    it.tCold = Math.max(it.amb.cold, k.cold); it.tMelt = Math.max(it.amb.melt, k.melt) * (1 - 0.7 * k.cold);
    it.tLoud = Math.max(it.amb.loud, k.loud); it.tQuiet = Math.max(it.amb.quiet, k.quiet) * (1 - k.loud);
    it.tWarm = k.warm ? clamp(it.amb.warm * 0.3 + k.warm * 1.2, -1, 1) : it.amb.warm * 0.9;       // a word's own temperature outweighs the mood it was written in
  }
  needLayout = true;
}
function makeLetter(ch) {
  const L = current, r = W.rng(pageSeed + (++serial) * 7919), vseed = r.int(0, 9999), m = L.tile(ch, vseed);
  if (!m) return null;
  const st = cx.state, tg = st.tags;
  const it = {
    ch, vseed, la: L, lb: L, ma: m, m, mt: 1, pending: null, waveAt: 0,
    x: caret.x, y: caret.y + caret.s * 0.22, s: G.S * 0.6, rot: 0, vx: 0, vy: 0, vs: 0, tx: 0, ty: 0, ts: G.S, tr: 0,
    f: 1, ax: 1, ay: 1, tax: 1, tay: 1, sh: 0, tsh: 0, apart: 0, warm: G.warmth, tWarm: G.warmth,
    rs: 1 + r.gauss() * 0.045, rl: r.gauss() * 0.032, ry: r.gauss() * 0.022, rw: r.gauss() * 0.007, seed: r(), warp: 0.009 + r() * 0.011 + st.tension * 0.012,
    // tight when warm or wet, a little apart when cold; fast typing packs letters harder
    tg: 0.022 - 0.03 * Math.max(tg.liquid, tg.warm * 0.6) + 0.03 * Math.max(tg.cold, tg.sharp) - 0.012 * st.tempo,
    sh0: 0.1 * st.tempo * st.tempo + r.gauss() * 0.02,
    amb: { warm: G.warmth, cold: 0.45 * Math.max(tg.cold, tg.sharp), melt: 0.45 * Math.max(tg.liquid, tg.warm * 0.6), loud: clamp(0.3 * st.energy + 0.35 * Math.max(tg.loud, tg.heavy), 0, 0.7), quiet: 0.45 * tg.quiet },
    cold: 0, melt: 0, loud: 0, quiet: 0, tCold: 0, tMelt: 0, tLoud: 0, tQuiet: 0,
    fresh: 1, drip: 0, dripRate: 0.6 + r() * 0.9, birth: 0, dying: -1, die: 0, fade: 0
  };
  // one letter in six is allowed one extreme, so the stream is neither broken nor boring
  if (r.chance(0.17)) { const k = r.int(0, 3); if (k === 0) it.rs *= r.chance(0.5) ? 1.24 : 0.8; else if (k === 1) it.rl += r.pick([-1, 1]) * 0.12; else if (k === 2) it.ry += r.pick([-1, 1]) * 0.08; else it.rw += 0.018; }
  insts.push(it); return it;
}
function pullOut(it, toCaret, delay) { const i = insts.indexOf(it); if (i >= 0) insts.splice(i, 1); it.dying = now + (delay || 0); it.toCaret = toCaret; dying.push(it); }

/* ---------- layout: no grid. Letters are packed against their neighbours' actual shapes, lines sag and wander,
   and the whole passage is sized so that it fills the sheet. ---------- */
function pairAdvance(a, b, sa, sb) {
  const ma = a.m, mb = b.m, nominal = ma.adv * sa * a.tax;
  let best = -1e9;
  for (let r = 0; r < ROWS; r++) {
    const ra = ma.R[r]; if (ra === -Infinity) continue;
    const rb = Math.floor(((ROW_Y0 + (r + 0.5) * ROW_DY) * sa * a.tay / (sb * b.tay) - ROW_Y0) / ROW_DY); if (rb < 0 || rb >= ROWS) continue;
    const lb = mb.L[rb]; if (lb === Infinity) continue;
    const v = ra * sa * a.tax - lb * sb * b.tax; if (v > best) best = v;
  }
  if (best === -1e9) best = ma.box.x1 * sa * a.tax - mb.box.x0 * sb * b.tax;
  return clamp(best + (a.tg + b.tg) * 0.25 * (sa + sb), nominal * 0.42, nominal * 1.3 + 0.1 * sa);
}
function place(S) {
  const lines = []; let cur = { items: [], asc: 0, desc: 0, w: 0, pen: 0 }, x = 0, over = false, lastF = 1;
  const endLine = () => { cur.pen = x; lines.push(cur); cur = { items: [], asc: 0, desc: 0, w: 0, pen: 0 }; x = 0; };
  const room = it => Math.min(0.11, swellOf(clamp(G.Pt + it.tLoud * 0.36, 0, 1)));       // a swollen letter needs air around it
  const put = (it, ox, s) => { const sw = room(it) * s; cur.items.push({ it, x: ox, s }); cur.asc = Math.max(cur.asc, -it.m.box.y0 * s * it.tay + sw); cur.desc = Math.max(cur.desc, it.m.box.y1 * s * it.tay + sw * 0.5); cur.w = Math.max(cur.w, ox + it.m.box.x1 * s * it.tax + sw); };
  for (let i = 0, n = ents.length; i < n;) {
    const e = ents[i];
    if (e.ch === '\n') { endLine(); i++; continue; }
    if (!e.it) { x += S * 0.27 * Math.min(lastF, 1.5); i++; continue; }
    let j = i; while (j < n && ents[j].it) j++;
    // measure the word as one body
    const xs = []; let wx = 0, p = null, psz = 0;
    for (let q = i; q < j; q++) { const it = ents[q].it, s = S * it.f * it.rs; if (p) wx += pairAdvance(p, it, psz, s); xs.push(wx); p = it; psz = s; }
    const first = ents[i].it, lead = (room(first) - first.m.box.x0 * first.tax) * S * first.f * first.rs, inkEnd = wx + (p.m.box.x1 * p.tax + room(p)) * psz;
    if (cur.items.length && x + inkEnd > lay.w) endLine();
    const x0 = cur.items.length ? x : lead;
    if (x0 + inkEnd > lay.w) {                     // a word wider than the sheet: ask for a smaller size, or break it
      over = true; let ox = x0, base = 0;
      for (let q = i; q < j; q++) { const it = ents[q].it, s = S * it.f * it.rs; if (ox + xs[q - i] - base + it.m.box.x1 * s > lay.w && cur.items.length) { endLine(); ox = -it.m.box.x0 * s; base = xs[q - i]; } put(it, ox + xs[q - i] - base, s); x = ox + xs[q - i] - base + it.m.adv * s * it.tax; }
    } else {
      for (let q = i; q < j; q++) put(ents[q].it, x0 + xs[q - i], S * ents[q].it.f * ents[q].it.rs);
      x = x0 + wx + p.m.adv * psz * p.tax;
    }
    lastF = p.f; i = j;
  }
  endLine();
  let prev = null;
  for (const l of lines) {
    if (!l.items.length) { l.asc = S * 0.32; l.desc = S * 0.08; }
    l.base = prev ? prev.base + Math.max(prev.desc * 0.7 + l.asc, S * 0.5) + S * 0.08 : l.asc; prev = l;
  }
  return { lines, S, over, height: prev.base + prev.desc, width: lines.reduce((m, l) => Math.max(m, l.w), 0) };
}
function layout() {
  needLayout = false;
  const sMin = Math.min(30 * dpr, lay.h * 0.2), sMax = lay.h * (ents.length ? 0.8 : 0.3);
  let lo = sMin, hi = sMax, res = place(lo);
  if (res.height <= lay.h && !res.over) for (let k = 0; k < 13; k++) { const mid = (lo + hi) / 2, t = place(mid); if (t.height <= lay.h && !t.over) { lo = mid; res = t; } else hi = mid; }
  const S = G.St = res.S, fits = res.height <= lay.h; G.scroll = !fits;
  const offX = lay.x + (lay.w - res.width) / 2, offY = lay.y + (fits ? (lay.h - res.height) / 2 : lay.h - res.height);   // once it outgrows the sheet, old lines leave by the top
  res.lines.forEach((l, li) => {
    const r = W.rng(pageSeed + li * 977), a = r() * 6.2832, b = r() * 6.2832, slope = r.range(-1, 1) * Math.min(0.028, 0.3 * S / lay.w);      // a line may tilt, by a fraction of its own height at most
    const x0 = clamp(offX + r.range(-0.1, 0.1) * S, lay.x, Math.max(lay.x, lay.x + lay.w - l.w));
    const wander = x => { const u = x / S; return [S * (0.05 * Math.sin(u * 0.7 + a) + 0.02 * Math.sin(u * 1.9 + b)) + slope * x, 0.035 * Math.cos(u * 0.7 + a) + 0.038 * Math.cos(u * 1.9 + b) + slope]; };
    for (const { it, x, s } of l.items) {
      const [wy, dy] = wander(x), ap = it.apart;   // a broken word flies apart
      it.tx = x0 + x; it.ty = offY + l.base + wy + (it.ry * (1 + 1.6 * ap) + (it.tay < 1 ? 0.04 : 0)) * s; it.ts = s; it.tr = Math.atan(dy) * 0.8 + it.rl * (1 + 3 * ap);
    }
    if (li === res.lines.length - 1) { const [wy] = wander(l.pen); caret.tx = Math.min(x0 + l.pen + S * 0.14, page.x1 - S * 0.12); caret.ty = offY + l.base + wy - S * 0.2; }
  });
}

/* ---------- switching lettering: a wave of melting that crosses the page ---------- */
function setLettering(L) {
  if (!L || L === current) return;
  previous = current; current = L; L.used = performance.now();
  const span = (page.x1 - page.x0) + 0.5 * (page.y1 - page.y0);
  for (const it of insts) { it.pending = L; it.waveAt = now + 0.06 + 1.05 * ((it.x - page.x0) + 0.5 * (it.y - page.y0)) / span; }
  drawPanel();
}
const step = d => setLettering(letterings[(letterings.indexOf(current) + d + letterings.length) % letterings.length]);
const COMMON = ' etaoinshrdlucmfwypvbgkETAOINSHRDL.,!?\'’-';
let warmAt = 0;

/* ---------- one frame ---------- */
const INKS = [[-1, 0.02, 0.40, 0.66], [-0.45, 0.04, 0.22, 0.76], [0, 0.11, 0.12, 0.80], [0.4, 0.60, 0.06, 0.50], [0.75, 0.88, 0.10, 0.15], [1, 0.95, 0.29, 0.04]];
function inkOf(w, dark) {
  let i = 1; while (i < INKS.length - 1 && INKS[i][0] < w) i++;
  const a = INKS[i - 1], b = INKS[i], t = clamp((w - a[0]) / (b[0] - a[0]), 0, 1), k = 1 - 0.75 * dark;
  return [lerp(a[1], b[1], t) * k + 0.03 * dark, lerp(a[2], b[2], t) * k + 0.025 * dark, lerp(a[3], b[3], t) * k + 0.05 * dark];
}
function update(dt) {
  const st = cx.update(dt), tg = st.tags, e1 = 1 - Math.exp(-dt * 1.6), e3 = 1 - Math.exp(-dt * 5);
  G.warmth += (clamp(st.warmth * 1.35, -1, 1) - G.warmth) * e1; G.dark += (tg.dark - G.dark) * e1;
  G.energy += (st.energy - G.energy) * e3; G.tension += (st.tension - G.tension) * e3;
  G.bleed += (clamp(0.3 + 0.6 * st.calm + Math.min(0.5, st.pause * 0.04), 0, 1.3) - G.bleed) * e1;      // a pause lets the ink soak
  G.P += (G.Pt - G.P) * e3; G.S += (G.St - G.S) * e3;
  // how eagerly strokes fuse: warm and wet reach far, cold keeps to itself; a swollen page needs sharp ownership to find its seams
  let k = lerp(26, 15, Math.max(tg.liquid, tg.warm * 0.6, st.calm * 0.35)); k = lerp(k, 46, Math.max(tg.cold, tg.sharp)); k = lerp(k, 30, smooth(0.2, 0.7, G.P + 0.3 * G.energy));
  G.kEm += (k - G.kEm) * e1;
  G.ink = inkOf(G.warmth, G.dark);
  if (current) G.stroke += (current.weight + current.body - G.stroke) * e3;

  // pointer: warmth where it rests, a few cooling drops where it has been
  ptr.heat += ((ptr.inside ? 0.8 : 0) - ptr.heat) * e3; ptr.press += ((ptr.down ? 1 : 0) - ptr.press) * (1 - Math.exp(-dt * (ptr.down ? 14 : 3)));
  for (const t of ptr.trail) t[2] *= Math.exp(-dt / 0.9);

  // the wave: each letter waits its turn, and for its new field to exist
  for (const it of insts) {
    if (!it.pending || it.mt < 1 || now < it.waveAt) continue;
    if (it.pending === it.lb) { it.pending = null; continue; }
    const have = it.pending.tiles.has(it.pending.key(it.ch, it.vseed));
    if (!have && performance.now() - frameStart > 7) continue;        // rasterise a few new letters per frame, not all at once
    const m = it.pending.tile(it.ch, it.vseed); if (!m) continue;
    it.la = it.lb; it.ma = it.m; it.lb = it.pending; it.m = m; it.mt = 0; it.pending = null; needLayout = true;
  }
  if (current && now > warmAt && performance.now() - frameStart < 4) { warmAt = now + 0.03; for (const ch of COMMON) if (!current.tiles.has(current.key(ch, 0))) { current.tile(ch, 0); break; } }

  if (needLayout) layout();

  const eM = 1 - Math.exp(-dt * 2.4), kS = 240, cS = 28;
  const stepOne = it => {
    it.vx += ((it.tx - it.x) * kS - it.vx * cS) * dt; it.x += it.vx * dt;
    it.vy += ((it.ty - it.y) * kS - it.vy * cS) * dt; it.y += it.vy * dt;
    it.vs += ((it.ts - it.s) * kS - it.vs * cS) * dt; it.s += it.vs * dt;
    it.rot += (it.tr - it.rot) * e3; it.ax += (it.tax - it.ax) * eM; it.ay += (it.tay - it.ay) * eM; it.sh += (it.tsh - it.sh) * eM;
    it.cold += (it.tCold - it.cold) * eM; it.melt += (it.tMelt - it.melt) * eM; it.loud += (it.tLoud - it.loud) * eM; it.quiet += (it.tQuiet - it.quiet) * eM; it.warm += (it.tWarm - it.warm) * eM;
    it.fresh *= Math.exp(-dt / 2.6);
    it.drip = clamp(it.drip + dt * (it.melt > 0.6 ? 0.09 * it.dripRate : -0.25), 0, 1);
    if (it.birth < 1) it.birth = Math.min(1, it.birth + dt / 0.5);
    if (it.mt < 1) { it.mt = Math.min(1, it.mt + dt / 0.85); if (it.mt >= 1) { it.la = it.lb; it.ma = it.m; } }
    it.fade = G.scroll ? smooth(0, 1, (page.y0 + 0.95 * it.s - it.y) / (0.8 * it.s)) : 0;    // lines that leave by the top thin away
  };
  insts.forEach(stepOne);
  for (let i = dying.length - 1; i >= 0; i--) {
    const it = dying[i];
    if (now >= it.dying) { it.die = Math.min(1, it.die + dt / 0.42); if (it.toCaret) { it.tx = caret.x; it.ty = caret.y + it.s * 0.25; it.ts = G.S * 0.5; } }
    stepOne(it); if (it.die >= 1) dying.splice(i, 1);
  }
  const eC = 1 - Math.exp(-dt * 16); caret.x += (caret.tx - caret.x) * eC; caret.y += (caret.ty - caret.y) * eC; caret.s = G.S;
}

const swellOf = P => P > 0 ? 0.95 * Math.pow(P, 2.3) : 0;
function emit(it, o) {
  const t = it.mt < 1 ? smooth(0, 1, it.mt) : 1, m = it.m, a = it.ma, A = a.box, B = m.box, bump = it.mt < 1 ? Math.sin(Math.PI * it.mt) : 0;
  const x0 = Math.min(A.x0, B.x0), y0 = Math.min(A.y0, B.y0), x1 = Math.max(A.x1, B.x1), y1 = Math.max(A.y1, B.y1);
  const P = clamp(G.P + it.loud * 0.36 + G.energy * 0.1, -1, 1.15), swell = (swellOf(P) + bump * 0.035) * (1 - it.die), thin = P < 0 ? -P : 0;
  const wOff = lerp(it.la.body, it.lb.body, t) + it.rw * Math.min(1, lerp(it.la.weight, it.lb.weight, t) / 0.06) + it.fresh * 0.012 + 0.004 * Math.sin(now * 0.7 + it.seed * 6.2832) - it.fade * 0.3;      // each letter breathes
  const blob = Math.max(Math.pow(1 - it.birth, 2.2), smooth(0, 0.7, it.die)), dripY = lerp(y0, y1, 0.8), drip = it.drip * it.melt;
  inst[o] = it.x; inst[o + 1] = it.y; inst[o + 2] = it.s; inst[o + 3] = it.rot;
  inst[o + 4] = x0; inst[o + 5] = y0; inst[o + 6] = x1; inst[o + 7] = y1;
  inst[o + 8] = a.i; inst[o + 9] = it.la.layer; inst[o + 10] = m.i; inst[o + 11] = it.lb.layer;
  inst[o + 12] = t; inst[o + 13] = blob; inst[o + 14] = wOff; inst[o + 15] = swell;
  inst[o + 16] = Math.min(1.3, 0.28 + swell * 1.1); inst[o + 17] = it.fresh; inst[o + 18] = it.sh; inst[o + 19] = it.seed;
  inst[o + 20] = it.cold; inst[o + 21] = clamp(it.melt + bump * 0.8, 0, 1); inst[o + 22] = clamp(Math.max(it.loud, it.cold, it.melt, smooth(0.02, 0.1, swell)), 0, 1); inst[o + 23] = it.warm * 0.5 + 0.5;
  inst[o + 24] = it.warp * (1 + G.tension * 1.6 + it.melt * 1.3) * (1 - 0.75 * it.cold); inst[o + 25] = drip; inst[o + 26] = 0.13 * (1 - smooth(0.15, 0.9, it.die)) * Math.min(1, G.S / it.s); inst[o + 27] = Math.max(thin, it.quiet * 0.6, it.fade);
  inst[o + 28] = dripY; inst[o + 29] = (y1 - dripY) * 5 * drip; inst[o + 30] = (B.x0 + B.x1) / 2; inst[o + 31] = (B.y0 + B.y1) / 2;
  inst[o + 32] = it.ax; inst[o + 33] = it.ay; inst[o + 34] = 0; inst[o + 35] = 0;
}
function render() {
  let n = 0;
  const vis = it => it.la.layer >= 0 && it.lb.layer >= 0 && it.fade < 0.999 && it.y - it.s * 1.6 < Hc && it.y + it.s > 0;
  for (let i = Math.max(0, insts.length - (MAXI - 60)); i < insts.length; i++) if (vis(insts[i])) emit(insts[i], n++ * STR);
  for (const it of dying) if (n < MAXI - 1 && vis(it)) emit(it, n++ * STR);
  if (current && current.layer >= 0) {              // the caret is matter too: a bead waiting to become the next letter
    const o = n++ * STR, r = 0.062 * (1 + 0.14 * Math.sin(now * 3.1)), sw = swellOf(clamp(G.P, 0, 1)) * 0.4;
    inst.fill(0, o, o + STR);
    inst[o] = caret.x; inst[o + 1] = caret.y; inst[o + 2] = caret.s; inst[o + 4] = -r; inst[o + 5] = -r; inst[o + 6] = r; inst[o + 7] = r;
    inst[o + 9] = inst[o + 11] = current.layer; inst[o + 13] = 1; inst[o + 14] = G.P < 0 ? G.P * 0.035 : 0; inst[o + 15] = sw; inst[o + 16] = 0.28 + sw;
    inst[o + 21] = 1; inst[o + 22] = 1; inst[o + 23] = G.warmth * 0.5 + 0.5; inst[o + 26] = r; inst[o + 32] = inst[o + 33] = 1;
  }
  // keep the bilinear error of exp(-k e) across one field texel well under a pixel
  const k = Math.min(G.kEm / G.S, 1.6 * fs * fs), ptrR = clamp(G.S * 0.55, 70 * dpr, 190 * dpr);
  const P = [ptr.x, ptr.y, ptr.heat, ptr.press]; for (const t of ptr.trail) P.push(t[0], t[1], t[2], 0);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, fw, fh);
  gl.clearBufferfv(gl.COLOR, 0, ZERO); gl.clearBufferfv(gl.COLOR, 1, ZERO);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  let u = fieldProg.u; gl.useProgram(fieldProg.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlasTex); gl.uniform1i(u.uAtlas, 0);
  gl.uniform2f(u.uRes, Wc, Hc); gl.uniform1f(u.uK, k); gl.uniform1f(u.uTime, now); gl.uniform1f(u.uWMax, FULL ? 1e15 : 150); gl.uniform1f(u.uPtrR, ptrR); gl.uniform4fv(u.uPtr, P);
  gl.uniform1f(u.uHair, 1.25 * dpr); gl.uniform2f(u.uView, fh, Wc / fw);
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, n * STR);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, Wc, Hc); gl.disable(gl.BLEND);
  u = matterProg.u; gl.useProgram(matterProg.p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fieldTex[0]); gl.uniform1i(u.uT0, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fieldTex[1]); gl.uniform1i(u.uT1, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, paperTex); gl.uniform1i(u.uPaper, 2);
  gl.uniform2f(u.uRes, Wc, Hc); gl.uniform2f(u.uTap, 0.5 / fs, 0.5 / fs);
  gl.uniform1f(u.uK, k); gl.uniform1f(u.uEm, G.S); gl.uniform1f(u.uLim, LIM); gl.uniform1f(u.uDpr, dpr); gl.uniform1f(u.uBleed, G.bleed);
  gl.uniform1f(u.uGapHalf, 1.1 * dpr + 0.0045 * G.S); gl.uniform1f(u.uStroke, G.stroke); gl.uniform1f(u.uDark, G.dark); gl.uniform1f(u.uPtrR, ptrR); gl.uniform1f(u.uBody, 0.2); gl.uniform1f(u.uFacet, clamp(G.stroke * 4.5, 0.14, 0.42));
  gl.uniform3f(u.uPaperCol, 0.925, 0.898, 0.84); gl.uniform4f(u.uPage, page.x0, page.y0, page.x1, page.y1); gl.uniform4fv(u.uPtr, P);
  gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
}

let last = 0, slow = 0, uiAt = 0;
function frame(ms) {
  frameStart = performance.now();
  const dt = Math.min(0.05, (ms - last) / 1000 || 0.016); last = ms; now = ms / 1000;
  // if the GPU cannot keep up, give the field fewer texels rather than drop frames
  slow = dt > 0.021 ? slow + 1 : Math.max(0, slow - 2);
  if (slow > 45 && fs > 0.36) { fs = Math.max(0.36, fs * 0.85); allocField(); slow = 0; }
  update(dt); render();
  if (ms > uiAt) { uiAt = ms + 120; drawSlug(); }
  requestAnimationFrame(frame);
}

function resize() {
  const cw = innerWidth, ch = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2);
  if (cw * ch * dpr * dpr > 2.6e6) dpr = Math.sqrt(2.6e6 / (cw * ch));
  Wc = canvas.width = Math.max(2, Math.round(cw * dpr)); Hc = canvas.height = Math.max(2, Math.round(ch * dpr));
  fs = clamp(Math.sqrt(520e3 / (Wc * Hc)), 0.42, 1); allocField();
  const m = Math.max(18, Math.min(cw, ch) * 0.03) * dpr, pad = Math.min(cw, ch) * 0.045 * dpr;
  page.x0 = m; page.y0 = m; page.x1 = Wc - m; page.y1 = Hc - 40 * dpr;
  lay.x = page.x0 + pad; lay.y = page.y0 + pad; lay.w = page.x1 - page.x0 - 2 * pad; lay.h = page.y1 - page.y0 - 2 * pad;
  needLayout = true;
}

/* ---------- typing ---------- */
const DEMO = ["Every font you've ever used is a box.", 'No two of your e’s match.', 'LOUD! loud quiet... whisper', 'cold glass, frozen sharp', 'warm honey melts, ink pours like a river', 'heavy stone, tall trees, a letter is a field'];
// The lettering each demo line melts into once it is written. "A×B" is bred: the skeletons of A written with the pen measured from B.
const DEMO_SRC = ['Kuber cursive', 'Impact', 'Georgia', 'Kuber cursive×Cooper Black', 'Arial Black', 'Cooper Black'];
const named = n => letterings.find(l => l.name === n);
function demoLettering(spec) {
  const [a, b] = spec.split('×').map(named);
  if (a && b) return letterings.find(l => l.src.kind === 'bred' && l.src.skel === a.src && l.src.sty === b.src) || addLettering(W.breed(a.src, b.src));
  return a || letterings[(letterings.indexOf(current) + 3) % letterings.length];
}
let demoLine = 0, demoCount = 0;
const kb = W.input({
  onInsert(ch) {
    cx.key(ch);
    const it = ch === ' ' || ch === '\n' ? null : makeLetter(ch);
    ents.push({ ch, it });
    if (it) dressWord(); else needLayout = true;
    if (kb.playing && !kb.user && ++demoCount === Array.from(DEMO[demoLine]).length) {       // the demo also shows a change of lettering
      const line = demoLine; setTimeout(() => { if (!kb.user && demoLine === line && ents.length) setLettering(demoLettering(DEMO_SRC[line % DEMO_SRC.length])); }, 650);
    }
  },
  onDelete() { cx.erase(); const e = ents.pop(); if (e && e.it) pullOut(e.it, true); if (ents.length && ents[ents.length - 1].it) dressWord(); needLayout = true; },
  onClear() {
    if (kb.playing && !kb.user) {
      demoLine = (demoLine + 1) % DEMO.length; demoCount = 0;
      const next = demoLettering(DEMO_SRC[demoLine]); if (next.src.kind === 'bred') void next.src.sty.style;      // measuring a style takes a moment: do it while the page is empty
    }
    insts.slice().forEach((it, i, all) => pullOut(it, false, (all.length - 1 - i) * Math.min(0.012, 0.4 / all.length)));
    ents.length = 0; pageSeed = (Math.random() * 1e9) | 0; cx.reset(); needLayout = true;
  },
  onKey(e) {
    if ($('ask').classList.contains('open')) return false;
    const k = e.key;
    if (k === 'Tab') $('panel').classList.toggle('open');
    else if (k === 'ArrowRight') step(1);
    else if (k === 'ArrowLeft') step(-1);
    else if (k === 'ArrowUp' || k === 'ArrowDown') { G.Pt = clamp(Math.round((G.Pt + (k === 'ArrowUp' ? 0.1 : -0.1)) * 10) / 10, -1, 1); needLayout = true; }
    else if (k === 'Escape') kb.clear();
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 's') savePng();
    else return;
    e.preventDefault(); return false;
  }
});
function savePng() {
  render();                                          // the drawing buffer is only readable in the frame that drew it
  canvas.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'writn-melt.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
}

/* ---------- pointer: a warm hand over the matter, a finger when pressed ---------- */
const toCanvas = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * Wc / r.width, (e.clientY - r.top) * Hc / r.height]; };
canvas.addEventListener('pointermove', e => {
  const [x, y] = toCanvas(e); ptr.inside = true;
  if (now - ptr.lastDrop > 0.09 && Math.hypot(x - ptr.x, y - ptr.y) > 4) { ptr.trail.unshift(ptr.trail.pop()); ptr.trail[0][0] = ptr.x; ptr.trail[0][1] = ptr.y; ptr.trail[0][2] = ptr.heat * 0.7; ptr.lastDrop = now; }
  ptr.x = x; ptr.y = y;
});
canvas.addEventListener('pointerdown', e => { [ptr.x, ptr.y] = toCanvas(e); ptr.inside = true; ptr.down = true; canvas.setPointerCapture(e.pointerId); });
addEventListener('pointerup', () => { ptr.down = false; });
canvas.addEventListener('pointerleave', () => { ptr.inside = false; });

/* ---------- the little interface there is ---------- */
function drawSlug() {
  $('src').textContent = current ? current.name : '';
  $('gauge').firstElementChild.style.left = (50 + 50 * G.P) + '%';
  const c = G.ink.map(v => Math.round(clamp(v * 0.9, 0, 1) * 255));
  document.documentElement.style.setProperty('--ink', `rgb(${c[0]},${c[1]},${c[2]})`);
  if ($('panel').classList.contains('open')) { const st = cx.state, vals = [st.tempo, st.energy, st.warmth * 0.5 + 0.5, st.calm, st.tension]; $('meters').querySelectorAll('u i').forEach((el, i) => { el.style.width = (clamp(vals[i], 0, 1) * 100).toFixed(0) + '%'; }); }
}
function drawPanel() {
  const list = $('list'); list.textContent = '';
  for (const L of letterings) { const d = document.createElement('div'); d.textContent = L.name; if (L === current) d.className = 'on'; d.onclick = () => setLettering(L); list.appendChild(d); }
  const on = list.querySelector('.on'); if (on && $('panel').classList.contains('open')) on.scrollIntoView({ block: 'nearest' });
}
$('meters').innerHTML = ['tempo', 'energy', 'warmth', 'calm', 'tension'].map(n => `<span>${n}</span><u><i></i></u>`).join('');
const arrive = src => { if (src) setLettering(addLettering(src)); };
const drop = W.dropTarget(arrive, img => new Promise(done => {
  const ask = $('ask'), input = ask.querySelector('input'); ask.querySelector('img').src = img.src; input.value = ''; ask.classList.add('open'); input.focus();
  input.onkeydown = e => { if (e.key !== 'Enter' && e.key !== 'Escape') return; ask.classList.remove('open'); input.blur(); done(e.key === 'Enter' ? input.value : null); };
}));
$('acts').onclick = e => {
  const act = e.target.dataset.act, other = previous || letterings.find(l => l !== current);
  if (act === 'breed') arrive(W.breed(current.src, other.src));        // this skeleton, written in the last lettering's measured style
  else if (act === 'blend') arrive(W.mix(current.src, other.src, 0.5));
  else if (act === 'draw') W.drawPad(arrive);
  else if (act === 'open') drop.pick();
};

/* ---------- start ---------- */
const want = (W.params.get('src') || '').toLowerCase();
current = (want && (letterings.find(l => l.name.toLowerCase() === want) || letterings.find(l => l.name.toLowerCase().includes(want)))) || letterings.find(l => l.name === 'Cooper Black') || letterings.find(l => l.name === 'Georgia') || letterings[0];
current.used = performance.now();
addEventListener('resize', resize); resize();
caret.x = caret.tx = Wc / 2; caret.y = caret.ty = Hc / 2;
drawPanel(); drawSlug();
requestAnimationFrame(frame);
kb.demo(DEMO, { cps: 10, hold: 3200 });
})();
