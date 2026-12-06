/* WRITN core.
   A letter here is not a box holding a fixed drawing. Any lettering (an installed font, a dropped
   font file, a photo of a sign, a drawing, the bundled handwriting) is read into three live forms:

     glyph.sdf       Float32Array(CELL*CELL): signed distance in em, negative inside the letter
     glyph.contours  closed outlines, [[x,y],...] in em
     glyph.strokes   pen skeleton, [{pts:[[x,y,r],...], closed, len, minor}], r = half stroke width in em
                     (minor: a short arm such as a serif or a crossbar stub)

   Coordinates everywhere: em units, origin at the baseline start of the letter, x right, y DOWN
   (so the x-height sits near y = -0.5). One glyph cell spans x -0.5..1.5 and y -1.4..0.6.

   Quick use:
     const src = WRITN.fontSource('Georgia');          // or WRITN.handSource(), or await WRITN.fontFileSource(file)
     const g = src.glyph('a');                         // cached
     ctx.fill(g.path);                                 // Path2D in em units; scale the context first
     for (const s of g.strokes) for (const [x, y, r] of s.pts) ...
     const st = src.style;                             // measured: weight, contrast, axis, slant, xHeight...
     const child = WRITN.breed(srcA, srcB);            // skeletons of A drawn in the measured style of B
     const mid = WRITN.mix(srcA, srcB, 0.5);           // field blend of two letterings
   See the section comments below for the context engine, keyboard input, and the source picker. */
(function (root) {
'use strict';
const W = {};
const EM = 96, CELL = 192, OX = 48, OY = 134, INF = 1e20;
W.EM = EM; W.CELL = CELL; W.OX = OX; W.OY = OY;
W.params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');

/* ---------- randomness ---------- */
W.hash = function (str) { let h = 2166136261; str = String(str); for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
W.rng = function (seed) {
  let s = (typeof seed === 'string' ? W.hash(seed) : seed >>> 0) || 1;
  const f = () => { let t = s += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(f.range(a, b + 1));
  f.pick = a => a[Math.floor(f() * a.length)];
  f.chance = p => f() < p;
  f.gauss = () => { let u = 0; while (!u) u = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * f()); };
  return f;
};
/* Smooth value noise in -1..1. n(x), n(x,y), n(x,y,z); n.fbm(x,y,z,octaves). */
W.noise = function (seed) {
  seed = (seed | 0) || 1;
  const h = (x, y, z) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 144665); n = Math.imul(n ^ n >>> 13, 1103515245); return ((n ^ n >>> 16) >>> 0) / 2147483647.5 - 1; };
  const s = t => t * t * (3 - 2 * t), l = (a, b, t) => a + (b - a) * t;
  function n(x, y, z) {
    y = y || 0; z = z || 0;
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = s(x - X), fy = s(y - Y), fz = s(z - Z);
    return l(l(l(h(X, Y, Z), h(X + 1, Y, Z), fx), l(h(X, Y + 1, Z), h(X + 1, Y + 1, Z), fx), fy),
             l(l(h(X, Y, Z + 1), h(X + 1, Y, Z + 1), fx), l(h(X, Y + 1, Z + 1), h(X + 1, Y + 1, Z + 1), fx), fy), fz);
  }
  n.fbm = (x, y, z, oct) => { let a = 1, f = 1, sum = 0, norm = 0; for (let i = 0; i < (oct || 3); i++) { sum += a * n(x * f, (y || 0) * f, (z || 0) * f); norm += a; a *= 0.5; f *= 2; } return sum / norm; };
  return n;
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
W.clamp = clamp; W.lerp = lerp;

/* ---------- raster -> field ---------- */
let _cv = null, _cx = null;
function scratch() {
  if (!_cv) { _cv = document.createElement('canvas'); _cv.width = _cv.height = CELL; _cx = _cv.getContext('2d', { willReadFrequently: true }); }
  _cx.setTransform(1, 0, 0, 1, 0, 0); _cx.globalAlpha = 1; _cx.globalCompositeOperation = 'source-over';
  _cx.clearRect(0, 0, CELL, CELL); _cx.fillStyle = '#000'; _cx.strokeStyle = '#000';
  return _cx;
}
function alphaOf(ctx) { const d = ctx.getImageData(0, 0, CELL, CELL).data, a = new Float32Array(CELL * CELL); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255; return a; }
function edt1d(grid, off, stride, n, f, v, z) {
  v[0] = 0; z[0] = -INF; z[1] = INF; f[0] = grid[off];
  for (let q = 1, k = 0, s = 0; q < n; q++) {
    f[q] = grid[off + q * stride]; const q2 = q * q;
    do { const r = v[k]; s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k], d = q - r; grid[off + q * stride] = f[r] + d * d; }
}
const _f = new Float64Array(CELL), _z = new Float64Array(CELL + 1), _v = new Uint16Array(CELL);
function edt(grid) { for (let x = 0; x < CELL; x++) edt1d(grid, x, CELL, CELL, _f, _v, _z); for (let y = 0; y < CELL; y++) edt1d(grid, y * CELL, 1, CELL, _f, _v, _z); }
/* Antialiased coverage (0..1) -> signed distance field in em (negative inside). */
function sdfFromAlpha(alpha) {
  const n = CELL * CELL, outer = new Float64Array(n), inner = new Float64Array(n), sdf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = alpha[i];
    if (a <= 0.004) { outer[i] = INF; inner[i] = 0; }
    else if (a >= 0.996) { outer[i] = 0; inner[i] = INF; }
    else { const d = 0.5 - a; outer[i] = d > 0 ? d * d : 0; inner[i] = d < 0 ? d * d : 0; }
  }
  edt(outer); edt(inner);
  for (let i = 0; i < n; i++) sdf[i] = (Math.sqrt(outer[i]) - Math.sqrt(inner[i])) / EM;
  return sdf;
}
W.sdfFromAlpha = sdfFromAlpha;

/* ---------- field -> outlines (marching squares, inside on the right of travel) ---------- */
const MS = { 1: [[3, 2]], 2: [[2, 1]], 3: [[3, 1]], 4: [[1, 0]], 5: [[1, 0], [3, 2]], 6: [[2, 0]], 7: [[3, 0]], 8: [[0, 3]], 9: [[0, 2]], 10: [[0, 3], [2, 1]], 11: [[0, 1]], 12: [[1, 3]], 13: [[1, 2]], 14: [[2, 3]] };
function contoursOf(sdf, iso) {
  iso = iso || 0;
  const N = CELL, next = new Map(), pts = new Map();
  const P = (i, j, dir) => {            // dir 0: edge to the right of (i,j); dir 1: edge below (i,j)
    const id = (j * N + i) * 2 + dir;
    if (!pts.has(id)) { const a = sdf[j * N + i] - iso, b = (dir ? sdf[(j + 1) * N + i] : sdf[j * N + i + 1]) - iso, t = a / (a - b); pts.set(id, dir ? [i, j + t] : [i + t, j]); }
    return id;
  };
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const c = (sdf[j * N + i] < iso ? 8 : 0) | (sdf[j * N + i + 1] < iso ? 4 : 0) | (sdf[(j + 1) * N + i + 1] < iso ? 2 : 0) | (sdf[(j + 1) * N + i] < iso ? 1 : 0);
    if (c === 0 || c === 15) continue;
    for (const [a, b] of MS[c]) {       // edges: 0 top, 1 right, 2 bottom, 3 left
      const e = k => k === 0 ? P(i, j, 0) : k === 1 ? P(i + 1, j, 1) : k === 2 ? P(i, j + 1, 0) : P(i, j, 1);
      next.set(e(a), e(b));
    }
  }
  const loops = [], done = new Set();
  for (const start of next.keys()) {
    if (done.has(start)) continue;
    const loop = []; let id = start, guard = 0;
    while (id !== undefined && !done.has(id) && guard++ < 100000) { done.add(id); const p = pts.get(id); loop.push([(p[0] + 0.5 - OX) / EM, (p[1] + 0.5 - OY) / EM]); id = next.get(id); }
    if (loop.length > 3) loops.push(loop);
  }
  return loops;
}
W.contoursOf = contoursOf;

/* ---------- field -> pen skeleton ---------- */
function thin(b) {
  const w = CELL, h = CELL, rm = []; let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      rm.length = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x; if (!b[i]) continue;
        const p2 = b[i - w], p3 = b[i - w + 1], p4 = b[i + 1], p5 = b[i + w + 1], p6 = b[i + w], p7 = b[i + w - 1], p8 = b[i - 1], p9 = b[i - w - 1];
        const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9; if (B < 2 || B > 6) continue;
        const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2); if (A !== 1) continue;
        if (pass === 0 ? (p2 && p4 && p6) || (p4 && p6 && p8) : (p2 && p4 && p8) || (p2 && p6 && p8)) continue;
        rm.push(i);
      }
      if (rm.length) { changed = true; for (const i of rm) b[i] = 0; }
    }
  }
  // Remove staircase corners so every non-junction pixel has exactly two neighbours.
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!b[i]) continue;
    const p2 = b[i - w], p3 = b[i - w + 1], p4 = b[i + 1], p5 = b[i + w + 1], p6 = b[i + w], p7 = b[i + w - 1], p8 = b[i - 1], p9 = b[i - w - 1];
    if ((p2 && p4 && !p7) || (p4 && p6 && !p9) || (p6 && p8 && !p3) || (p8 && p2 && !p5)) b[i] = 0;
  }
}
function sampleSdf(sdf, x, y) {           // em coords -> bilinear field value
  const px = clamp(x * EM + OX - 0.5, 0, CELL - 1.001), py = clamp(y * EM + OY - 0.5, 0, CELL - 1.001);
  const i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * CELL + i;
  return (sdf[k] * (1 - fx) + sdf[k + 1] * fx) * (1 - fy) + (sdf[k + CELL] * (1 - fx) + sdf[k + CELL + 1] * fx) * fy;
}
function skeletonOf(sdf) {
  const N = CELL, b = new Uint8Array(N * N);
  let any = false; for (let i = 0; i < b.length; i++) if (sdf[i] < 0) { b[i] = 1; any = true; }
  if (!any) return { strokes: [], spurs: 0 };
  thin(b);
  const OFF = [-N, 1, N, -1, -N + 1, N + 1, N - 1, -N - 1];   // 4-neighbours first
  const nbs = i => { const o = []; for (const d of OFF) if (b[i + d]) o.push(i + d); return o; };
  const deg = new Uint8Array(N * N);
  for (let i = N + 1; i < N * N - N - 1; i++) if (b[i]) deg[i] = nbs(i).length;
  // Junction pixels cluster into nodes.
  const nodeOf = new Int32Array(N * N).fill(-1), nodes = [];
  for (let i = 0; i < N * N; i++) {
    if (!b[i] || deg[i] < 3 || nodeOf[i] >= 0) continue;
    const id = nodes.length, stack = [i]; let sx = 0, sy = 0, c = 0; nodeOf[i] = id;
    while (stack.length) { const p = stack.pop(); sx += p % N; sy += (p / N) | 0; c++; for (const q of nbs(p)) if (deg[q] >= 3 && nodeOf[q] < 0) { nodeOf[q] = id; stack.push(q); } }
    nodes.push({ x: sx / c + 0.5, y: sy / c + 0.5, junction: true, edges: [] });
  }
  const visited = new Uint8Array(N * N), edges = [];
  const xy = p => [(p % N) + 0.5, ((p / N) | 0) + 0.5];
  function walk(start, prev, fromNode) {
    const px = []; let cur = start, last = prev, endNode = -1;
    for (let guard = 0; guard < 20000; guard++) {
      visited[cur] = 1; px.push(cur);
      if (deg[cur] === 1 && px.length > 1) { endNode = nodes.length; nodes.push({ x: xy(cur)[0], y: xy(cur)[1], junction: false, edges: [] }); break; }
      let nxt = -1, hit = -1;
      for (const q of nbs(cur)) {
        if (q === last) continue;
        if (nodeOf[q] >= 0) { if (nodeOf[q] !== fromNode || px.length > 2) hit = nodeOf[q]; continue; }
        if (!visited[q] && nxt < 0) nxt = q;
      }
      if (nxt < 0 && hit < 0 && px.length > 2 && start !== cur && nbs(cur).includes(start) && fromNode < 0) { endNode = -2; break; }   // closed loop
      if (nxt < 0) { endNode = hit; break; }
      last = cur; cur = nxt;
    }
    return { px, endNode };
  }
  // Open ends first, then junction to junction, then free loops, then lone dots.
  for (let i = 0; i < N * N; i++) if (b[i] && deg[i] === 1 && !visited[i]) {
    const a = nodes.length; nodes.push({ x: xy(i)[0], y: xy(i)[1], junction: false, edges: [] });
    const r = walk(i, -1, -1); edges.push({ a, b: r.endNode, px: r.px });
  }
  for (let i = 0; i < N * N; i++) if (nodeOf[i] >= 0) for (const q of nbs(i)) if (nodeOf[q] < 0 && !visited[q]) {
    const r = walk(q, i, nodeOf[i]); edges.push({ a: nodeOf[i], b: r.endNode, px: r.px });
  }
  for (let i = 0; i < N * N; i++) if (b[i] && deg[i] === 2 && !visited[i]) { const r = walk(i, -1, -1); edges.push({ a: -2, b: -2, px: r.px }); }
  for (let i = 0; i < N * N; i++) if (b[i] && deg[i] === 0) edges.push({ a: -1, b: -1, px: [i, i] });
  // Each edge becomes a list of pixel-space points, including its end nodes.
  for (const e of edges) {
    e.pts = e.px.map(xy);
    if (e.a >= 0 && nodes[e.a].junction) e.pts.unshift([nodes[e.a].x, nodes[e.a].y]);
    if (e.b >= 0 && nodes[e.b].junction) e.pts.push([nodes[e.b].x, nodes[e.b].y]);
    e.len = 0; for (let k = 1; k < e.pts.length; k++) e.len += Math.hypot(e.pts[k][0] - e.pts[k - 1][0], e.pts[k][1] - e.pts[k - 1][1]);
    e.dead = false;
  }
  // Prune spurs: short twigs from a junction to an open end are thinning noise (or serifs).
  let spurs = 0;
  const radiusAt = (x, y) => -sdf[clamp(y | 0, 0, N - 1) * N + clamp(x | 0, 0, N - 1)] * EM;
  for (const e of edges) {
    const aj = e.a >= 0 && nodes[e.a].junction, bj = e.b >= 0 && nodes[e.b].junction;
    if (aj === bj) continue;
    const j = aj ? nodes[e.a] : nodes[e.b], tip = aj ? e.pts[e.pts.length - 1] : e.pts[0], R = radiusAt(j.x, j.y);
    if (e.len >= R * 1.45 + 2.5) continue;
    // A twig whose tip stays inside the junction's own disc is thinning noise from a corner. One that
    // pokes out of it is a real short arm: a crossbar stub, a serif, a flick. Those stay, marked minor.
    if (Math.hypot(tip[0] - j.x, tip[1] - j.y) + Math.max(0, radiusAt(tip[0], tip[1])) < R * 1.22 + 1.2) e.dead = true; else { e.minor = true; spurs++; }
  }
  const live = edges.filter(e => !e.dead);
  for (const nd of nodes) nd.edges = [];
  live.forEach((e, k) => { if (e.a >= 0) nodes[e.a].edges.push([k, 0]); if (e.b >= 0) nodes[e.b].edges.push([k, 1]); });
  // At each junction, pair the branches that continue each other most directly.
  const partner = live.map(() => [null, null]);
  const dirOf = (e, end) => {
    const p = e.pts, n = p.length, k = Math.min(n - 1, 7), a = end === 0 ? p[0] : p[n - 1], c = end === 0 ? p[k] : p[n - 1 - k];
    const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l];
  };
  for (const nd of nodes) {
    if (!nd.junction || nd.edges.length < 2) continue;
    const ends = nd.edges.map(([k, end]) => ({ k, end, d: dirOf(live[k], end), used: false }));
    for (;;) {
      let best = null, bd = ends.length === 2 ? 2 : -0.55;
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
        if (ends[i].used || ends[j].used || (ends[i].k === ends[j].k)) continue;
        const dot = ends[i].d[0] * ends[j].d[0] + ends[i].d[1] * ends[j].d[1];
        if (dot < bd) { bd = dot; best = [i, j]; }
      }
      if (!best) break;
      const [i, j] = best; ends[i].used = ends[j].used = true;
      partner[ends[i].k][ends[i].end] = [ends[j].k, ends[j].end];
      partner[ends[j].k][ends[j].end] = [ends[i].k, ends[i].end];
    }
  }
  // Follow partners to chain edges into strokes.
  const used = new Uint8Array(live.length), raw = [];
  const follow = (k0, endIn) => {       // enter edge k0 at endIn, leave by the other end
    const pts = []; let k = k0, e0 = endIn, closed = false, minor = true;
    for (let guard = 0; guard < 500; guard++) {
      used[k] = 1; if (!live[k].minor) minor = false; const p = live[k].pts, seg = e0 === 0 ? p : p.slice().reverse();
      for (let i = pts.length ? 1 : 0; i < seg.length; i++) pts.push(seg[i]);
      const nx = partner[k][1 - e0]; if (!nx) break;
      if (nx[0] === k0 && nx[1] === endIn) { closed = true; break; }
      if (used[nx[0]]) break;
      k = nx[0]; e0 = nx[1];
    }
    return { pts, closed, minor };
  };
  for (let k = 0; k < live.length; k++) { if (used[k]) continue; if (!partner[k][0]) raw.push(follow(k, 0)); else if (!partner[k][1]) raw.push(follow(k, 1)); }
  for (let k = 0; k < live.length; k++) if (!used[k]) { const r = follow(k, 0); r.closed = true; raw.push(r); }
  for (const e of live) if (e.a === -2) { const r = raw.find(s => s.pts === e.pts || s.pts[0] === e.pts[0]); if (r) r.closed = true; }
  // Smooth, resample, attach stroke radius, orient like a writer would.
  const strokes = [];
  for (const r of raw) {
    let p = r.pts; if (!p.length) continue;
    if (r.closed && p.length > 2) { const a = p[0], z = p[p.length - 1]; if (Math.hypot(a[0] - z[0], a[1] - z[1]) < 0.01) p = p.slice(0, -1); }
    p = resample(p, 1.6, r.closed);
    for (let it = 0; it < 4; it++) p = relax(p, r.closed);
    let pts = p.map(([x, y]) => { const ex = (x - OX) / EM, ey = (y - OY) / EM; return [ex, ey, Math.max(0.006, -sampleSdf(sdf, ex, ey))]; });
    if (pts.length === 1) pts.push(pts[0].slice());
    let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (r.closed) {                     // start a loop at its top, travel anticlockwise as when writing an o
      let top = 0; for (let k = 1; k < pts.length; k++) if (pts[k][1] - pts[k][0] * 0.3 < pts[top][1] - pts[top][0] * 0.3) top = k;
      pts = pts.slice(top).concat(pts.slice(0, top));
      let area = 0; for (let k = 0; k < pts.length; k++) { const a = pts[k], c = pts[(k + 1) % pts.length]; area += a[0] * c[1] - c[0] * a[1]; }
      if (area > 0) pts = [pts[0]].concat(pts.slice(1).reverse());
    } else {
      const a = pts[0], z = pts[pts.length - 1], dx = z[0] - a[0], dy = z[1] - a[1];
      if (Math.abs(dy) > Math.abs(dx) * 0.8 ? dy < 0 : dx < 0) pts.reverse();
    }
    strokes.push({ pts, closed: !!r.closed, len, minor: !!r.minor });
  }
  const cx = s => { let m = 0; for (const p of s.pts) m += p[0]; return m / s.pts.length; };
  const isDot = s => s.len < 0.06;
  strokes.sort((a, b) => (isDot(a) - isDot(b)) || (cx(a) - cx(b)));
  return { strokes, spurs };
}
function resample(p, step, closed) {
  const src = closed ? p.concat([p[0]]) : p, out = [src[0].slice()]; let carry = 0;
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!d) continue;
    let t = step - carry;
    while (t <= d) { out.push([a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d]); t += step; }
    carry = d - (t - step);
  }
  if (!closed) { const z = src[src.length - 1], l = out[out.length - 1]; if (Math.hypot(z[0] - l[0], z[1] - l[1]) > step * 0.4) out.push(z.slice()); else out[out.length - 1] = z.slice(); }
  return out;
}
function relax(p, closed) {
  const n = p.length, out = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) { out[i] = p[i]; continue; }
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
    out[i] = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
  }
  return out;
}
W.resample = resample;

/* ---------- Glyph ---------- */
class Glyph {
  constructor(ch, sdf, adv, meta) { this.ch = ch; this.sdf = sdf; this.adv = adv; this.meta = meta || {}; }
  /* Field value at an em coordinate (negative inside). */
  sample(x, y) { return sampleSdf(this.sdf, x, y); }
  get bbox() {
    if (!this._bb) {
      let x0 = CELL, y0 = CELL, x1 = -1, y1 = -1; const s = this.sdf;
      for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) if (s[j * CELL + i] < 0) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
      this._bb = x1 < 0 ? { x0: 0, y0: 0, x1: 0, y1: 0, empty: true } : { x0: (x0 - OX) / EM, y0: (y0 - OY) / EM, x1: (x1 + 1 - OX) / EM, y1: (y1 + 1 - OY) / EM, empty: false };
    }
    return this._bb;
  }
  get empty() { return this.bbox.empty; }
  get contours() { return this._ct || (this._ct = contoursOf(this.sdf, 0)); }
  /* Outlines at another distance: positive grows the letter, negative thins it. */
  contoursAt(offsetEm) { return contoursOf(this.sdf, offsetEm); }
  get skeleton() { return this._sk || (this._sk = skeletonOf(this.sdf)); }
  get strokes() { return this.skeleton.strokes; }
  get path() {
    if (!this._path) { const p = new Path2D(); for (const c of this.contours) { p.moveTo(c[0][0], c[0][1]); for (let i = 1; i < c.length; i++) p.lineTo(c[i][0], c[i][1]); p.closePath(); } this._path = p; }
    return this._path;
  }
}
W.Glyph = Glyph;
W.glyphFromAlpha = (ch, alpha, adv, meta) => new Glyph(ch, sdfFromAlpha(alpha), adv, meta);
/* Draw into the shared 192px cell with a 2D context (em 96px, baseline origin at OX,OY), get a Glyph back. */
W.glyphFromDrawing = function (ch, adv, draw, meta) { const ctx = scratch(); ctx.save(); draw(ctx); ctx.restore(); return new Glyph(ch, sdfFromAlpha(alphaOf(ctx)), adv, meta); };

/* Re-ink a skeleton. opts.radius(pt, angle, u, strokeIndex) -> half width in em; opts.warp(x,y) -> [x,y]. */
W.strokeGlyph = function (ch, strokes, adv, opts) {
  opts = opts || {};
  const rad = opts.radius || (p => p[2]), warp = opts.warp || null;
  return W.glyphFromDrawing(ch, adv, ctx => {
    ctx.translate(OX, OY); ctx.scale(EM, EM);
    strokes.forEach((s, si) => {
      const pts = s.closed ? s.pts.concat([s.pts[0]]) : s.pts, n = pts.length; let run = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], p = pts[i];
        if (i) run += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), u = s.len ? run / s.len : 0.5, r = Math.max(0.004, rad(p, ang, s.closed ? 0.5 : u, si));
        const q = i < n - 1 ? pts[i + 1] : null, steps = q ? Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * EM / 0.8)) : 1;
        for (let k = 0; k < steps; k++) {
          const t = k / steps; let x = q ? p[0] + (q[0] - p[0]) * t : p[0], y = q ? p[1] + (q[1] - p[1]) * t : p[1];
          if (warp) [x, y] = warp(x, y);
          ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
        }
      }
    });
  }, opts.meta);
};

/* ---------- sources ---------- */
const STYLE_CHARS = 'nHoesagvRtdlbxk';
class Source {
  constructor(name, kind) { this.name = name; this.kind = kind; this.cache = new Map(); this._style = null; this.seed = W.hash(name); }
  /* glyph(ch, variant?) -> Glyph. Never throws: unknown characters fall back, and space is an empty glyph. */
  glyph(ch, variant) {
    const key = variant ? ch + '\u0000' + variant : ch;
    let g = this.cache.get(key);
    if (!g) { g = this.make(ch, variant || 0) || W.fallback().glyph(ch); this.cache.set(key, g); }
    return g;
  }
  has() { return true; }
  variants() { return 1; }
  /* Measured style: what makes this lettering look like itself. All lengths in em.
     weight     median half stroke width          contrast  0 (monoline) .. ~0.6 (thick and thin)
     axis       stroke direction (rad, 0..pi) where the pen is thickest
     slant      lean of the upright strokes in rad, positive leans right
     xHeight, capHeight, width (mean advance of n o e), taper (stroke end width / middle width)
     serif      thinning spurs per letter, a proxy for serifs and flourishes
     curve      mean turning (rad per em) along the skeleton, rough  contour roughness 0.. */
  get style() { return this._style || (this._style = measureStyle(this, this.styleChars ? this.styleChars() : STYLE_CHARS)); }
}
W.Source = Source;

class FontSource extends Source {
  constructor(family, opts) {
    opts = opts || {};
    super(opts.name || family, 'font');
    this.family = family; this.weight = opts.weight || 400; this.italic = !!opts.italic;
    this.css = `${this.italic ? 'italic ' : ''}${this.weight} ${EM}px ${/^[a-z-]+$/.test(family) ? family : JSON.stringify(family)}`;
  }
  make(ch) {
    const ctx = scratch(); ctx.font = this.css; ctx.textBaseline = 'alphabetic';
    const adv = ctx.measureText(ch).width / EM;
    if (ch === ' ' || !ch.trim()) return new Glyph(ch, new Float32Array(CELL * CELL).fill(1), adv || 0.3);
    ctx.fillText(ch, OX, OY);
    return new Glyph(ch, sdfFromAlpha(alphaOf(ctx)), adv, { source: this.name });
  }
}
W.fontSource = (family, opts) => new FontSource(family, opts);
/* A font file the page was handed (drop or file input): ttf, otf, woff, woff2. */
W.fontFileSource = async function (file) {
  const family = 'writn-' + W.hash(file.name + file.size).toString(36);
  const face = new FontFace(family, await file.arrayBuffer());
  await face.load(); document.fonts.add(face);
  return new FontSource(family, { name: file.name.replace(/\.[^.]+$/, '') });
};
let _fallback = null;
W.fallback = () => _fallback || (_fallback = new FontSource('sans-serif', { name: 'fallback' }));

/* The bundled cursive (shared/hand-data.js must be loaded first). Several letters have variants. */
class HandSource extends Source {
  constructor() { super('Kuber cursive', 'hand'); this.data = root.WRITN_HAND; this.k = 0.9; }
  has(ch) { return ch === ' ' || !!(this.data && this.data.chars[ch]); }
  variants(ch) { return this.data && this.data.chars[ch] ? this.data.chars[ch].length : 1; }
  make(ch, variant) {
    if (ch === ' ') return new Glyph(ch, new Float32Array(CELL * CELL).fill(1), 0.32);
    const list = this.data && this.data.chars[ch]; if (!list) return null;
    const v = list[variant % list.length], s = this.k / this.data.unitsPerEm;
    return W.glyphFromDrawing(ch, v.a * s, ctx => {
      ctx.translate(OX, OY); ctx.scale(EM * s, EM * s); ctx.beginPath();
      for (const poly of v.p) { ctx.moveTo(poly[0][0], poly[0][1]); for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]); ctx.closePath(); }
      ctx.fill('evenodd');
    }, { source: this.name });
  }
}
W.handSource = () => root.WRITN_HAND ? new HandSource() : null;

/* Lettering captured from pixels: a photo of a sign, a scan, a drawing. Letters it was never shown
   are written from a plain skeleton in its measured style. */
class CustomSource extends Source {
  constructor(name) { super(name || 'custom', 'custom'); this.given = new Map(); }
  has(ch) { return this.given.has(ch) || ch === ' '; }
  styleChars() { return Array.from(this.given.keys()).join('') || STYLE_CHARS; }
  set(ch, glyph) { this.given.set(ch, glyph); this.cache.clear(); this._style = null; return this; }
  /* A canvas holding one letter: dark or opaque ink, with the baseline at y = baselinePx and emPx pixels per em. */
  setFromCanvas(ch, canvas, baselinePx, emPx, leftPx, advPx) {
    const g = W.glyphFromDrawing(ch, (advPx || canvas.width) / emPx, ctx => {
      const k = EM / emPx; ctx.drawImage(canvas, OX - (leftPx || 0) * k, OY - baselinePx * k, canvas.width * k, canvas.height * k);
    }, { source: this.name, given: true });
    return this.set(ch, g);
  }
  make(ch) {
    if (this.given.has(ch)) return this.given.get(ch);
    if (ch === ' ') return new Glyph(ch, new Float32Array(CELL * CELL).fill(1), Math.max(0.2, (this.style.width || 0.5) * 0.6));
    return synth(W.fallback().glyph(ch), this.style, W.fallback().style, this.seed ^ W.hash(ch), { source: this.name, invented: true });
  }
}
W.customSource = name => new CustomSource(name);

/* Read letters out of an image. labels: the characters in reading order (spaces ignored).
   Returns { source, boxes:[{ch,x,y,w,h}] } so a page can show what it found. */
W.imageSource = function (image, labels, name) {
  const maxDim = 1400, iw = image.naturalWidth || image.videoWidth || image.width, ih = image.naturalHeight || image.videoHeight || image.height, k = Math.min(1, maxDim / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(image, 0, 0, w, h);
  const d = cx.getImageData(0, 0, w, h).data, lum = new Uint8Array(w * h), hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) { const v = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0; lum[i] = v; hist[v]++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sb = 0, wb = 0, best = 0, thr = 128; for (let t = 0; t < 256; t++) { wb += hist[t]; if (!wb) continue; const wf = w * h - wb; if (!wf) break; sb += t * hist[t]; const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) * (mb - mf); if (v > best) { best = v; thr = t; } }
  let dark = 0; for (let i = 0; i < w * h; i++) if (lum[i] <= thr) dark++;
  const inkDark = dark < w * h / 2, ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = (lum[i] <= thr) === inkDark ? 1 : 0;
  // connected components
  const lab = new Int32Array(w * h).fill(-1), comps = [], stack = [];
  for (let i = 0; i < w * h; i++) {
    if (!ink[i] || lab[i] >= 0) continue;
    const id = comps.length, c = { id, x0: w, y0: h, x1: 0, y1: 0, n: 0 }; lab[i] = id; stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0; c.n++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (ink[q] && lab[q] < 0) { lab[q] = id; stack.push(q); } }
    }
    comps.push(c);
  }
  const big = comps.filter(c => c.n > w * h * 0.00012 && !(c.x0 === 0 && c.y0 === 0 && c.x1 === w - 1 && c.y1 === h - 1));
  // lines, then letters (pieces stacked over each other, like the dot of an i, merge)
  const lines = [];
  for (const c of big.slice().sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0))) {
    const line = lines.find(L => Math.min(L.y1, c.y1) - Math.max(L.y0, c.y0) > 0.35 * Math.min(L.y1 - L.y0, c.y1 - c.y0 + 1) || (c.y1 < L.y1 && c.y0 > L.y0 - (L.y1 - L.y0) * 0.7 && c.y1 > L.y0 - (L.y1 - L.y0) * 0.7));
    if (line) { line.items.push(c); } else lines.push({ y0: c.y0, y1: c.y1, items: [c] });
  }
  lines.sort((a, b) => a.y0 - b.y0);
  const groups = [];
  for (const L of lines) {
    const row = [];
    for (const c of L.items.sort((a, b) => a.x0 - b.x0)) {
      const g = row.find(g => Math.min(g.x1, c.x1) - Math.max(g.x0, c.x0) > 0.5 * Math.min(g.x1 - g.x0, c.x1 - c.x0));
      if (g) { g.ids.push(c.id); g.x0 = Math.min(g.x0, c.x0); g.x1 = Math.max(g.x1, c.x1); g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1); }
      else row.push({ ids: [c.id], x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, line: L });
    }
    row.sort((a, b) => a.x0 - b.x0); groups.push(...row);
  }
  const chars = Array.from(String(labels || '').replace(/\s+/g, '')), src = new CustomSource(name || 'image'), fb = W.fallback(), boxes = [];
  const used = groups.slice(0, chars.length);
  // scale and baseline: compare each found letter with the same letter in a plain font
  const ratios = [], per = used.map((g, i) => { const b = fb.glyph(chars[i]).bbox; if (!b.empty && b.y1 - b.y0 > 0.2) ratios.push((g.y1 - g.y0 + 1) / (b.y1 - b.y0)); return b; });
  ratios.sort((a, b) => a - b); const emPx = ratios.length ? ratios[ratios.length >> 1] : (used[0] ? (used[0].y1 - used[0].y0) / 0.7 : 100);
  const baseOf = new Map();
  for (const L of lines) { const bs = []; used.forEach((g, i) => { if (g.line === L && !per[i].empty) bs.push(g.y1 + 1 - per[i].y1 * emPx); }); bs.sort((a, b) => a - b); baseOf.set(L, bs.length ? bs[bs.length >> 1] : L.y1); }
  used.forEach((g, i) => {
    const gw = g.x1 - g.x0 + 1, gh = g.y1 - g.y0 + 1, m = document.createElement('canvas'); m.width = gw; m.height = gh;
    const mc = m.getContext('2d'), im = mc.createImageData(gw, gh), ids = new Set(g.ids);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (ids.has(lab[(g.y0 + y) * w + g.x0 + x])) im.data[(y * gw + x) * 4 + 3] = 255;
    mc.putImageData(im, 0, 0);
    const pad = 0.05 * emPx;
    src.setFromCanvas(chars[i], m, baseOf.get(g.line) - g.y0, emPx, -pad, gw + pad * 2);
    boxes.push({ ch: chars[i], x: g.x0 / k, y: g.y0 / k, w: gw / k, h: gh / k });
  });
  return { source: src, boxes, found: groups.length, canvas: cv };
};

/* Measure a lettering's style from its skeletons and fields. */
function measureStyle(src, chars) {
  const rs = [], bins = Array.from({ length: 12 }, () => []), slants = [], tapers = [], advs = []; let spurs = 0, glyphs = 0, turn = 0, len = 0, rough = 0, roughN = 0;
  let aR = 0, aC = 0, aS = 0, aRC = 0, aRS = 0, aN = 0;   // for the pen axis: how stroke width co-varies with stroke direction
  let xH = 0.5, capH = 0.7;
  for (const ch of chars) {
    if (src.has && !src.has(ch)) continue;
    const g = src.given ? src.given.get(ch) : src.glyph(ch); if (!g || g.empty) continue;
    glyphs++; spurs += g.skeleton.spurs; if ('noe'.includes(ch)) advs.push(g.adv);
    if (ch === 'x') xH = -g.bbox.y0; if (ch === 'H') capH = -g.bbox.y0;
    for (const s of g.strokes) {
      const p = s.pts, n = p.length; if (n < 3) { rs.push(p[0][2]); continue; }
      let mid = 0, mc = 0;
      for (let i = 1; i < n - 1; i++) {
        const dx = p[i + 1][0] - p[i - 1][0], dy = p[i + 1][1] - p[i - 1][1], a = (Math.atan2(dy, dx) + Math.PI) % Math.PI;
        rs.push(p[i][2]); bins[Math.min(11, (a / Math.PI * 12) | 0)].push(p[i][2]);
        { const c2 = Math.cos(2 * a), s2 = Math.sin(2 * a), r = p[i][2]; aR += r; aC += c2; aS += s2; aRC += r * c2; aRS += r * s2; aN++; }
        if (i > n * 0.3 && i < n * 0.7) { mid += p[i][2]; mc++; }
        const seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); len += seg;
        if (i > 1) { let t = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]) - Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]); while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; turn += Math.abs(t); }
        if (Math.abs(dy) > Math.abs(dx) * 1.7 && s.len > 0.3) slants.push(Math.atan2(-dx * Math.sign(dy), Math.abs(dy)));
      }
      if (!s.closed && mc && s.len > 0.25) tapers.push(((p[0][2] + p[n - 1][2]) / 2) / (mid / mc));
    }
    for (const c of g.contours) { if (c.length < 12) continue; let a = 0, b = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length], r = c[(i + 4) % c.length]; a += Math.hypot(q[0] - p[0], q[1] - p[1]); if (i % 4 === 0) b += Math.hypot(r[0] - p[0], r[1] - p[1]); } rough += a / (b || 1) - 1; roughN++; }
  }
  const med = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
  const bm = bins.map(b => b.length > 5 ? med(b) : NaN), valid = bm.filter(v => !isNaN(v));
  const mx = valid.length ? Math.max(...valid) : 0, mn = valid.length ? Math.min(...valid) : 0;
  return {
    weight: med(rs) || 0.04, contrast: mx + mn ? (mx - mn) / (mx + mn) : 0, axis: aN > 20 && (mx - mn) > 1e-4 ? ((0.5 * Math.atan2(aRS - aR * aS / aN, aRC - aR * aC / aN)) + Math.PI) % Math.PI : Math.PI / 2,
    slant: med(slants), xHeight: xH, capHeight: capH, width: advs.length ? advs.reduce((a, b) => a + b, 0) / advs.length : 0.55,
    taper: tapers.length ? med(tapers) : 1, serif: glyphs ? spurs / glyphs : 0, curve: len ? turn / len : 0, rough: roughN ? Math.max(0, rough / roughN - 0.01) * 10 : 0, glyphs
  };
}
W.measureStyle = measureStyle;

/* Write a letter that does not exist yet: a skeleton re-inked in a measured style.
   baseStyle is the style of the lettering the skeleton came from, used to carry proportions across. */
function synth(skelGlyph, style, baseStyle, seed, meta) {
  const n = W.noise(seed || 1), bs = baseStyle || { xHeight: 0.5, slant: 0, width: 0.55 };
  const ky = clamp((style.xHeight || 0.5) / (bs.xHeight || 0.5), 0.6, 1.6), kx = clamp((style.width || 0.55) / (bs.width || 0.55), 0.6, 1.7);
  const wt = Math.min(style.weight, 0.078), kw = 1 + Math.max(0, wt - (bs.weight || 0.04)) * 2.6;
  const shear = Math.tan(clamp((style.slant || 0) - (bs.slant || 0), -0.6, 0.6)), wob = Math.min(0.03, (style.rough || 0) * 0.02);
  return W.strokeGlyph(skelGlyph.ch, skelGlyph.strokes, skelGlyph.adv * kx * kw, {
    meta,
    radius: (p, ang, u) => {
      const a = (ang + Math.PI) % Math.PI, ends = Math.min(1, Math.min(u, 1 - u) * 6), tp = lerp(clamp(style.taper || 1, 0.25, 1.6), 1, ends);
      return wt * (1 + style.contrast * Math.cos(2 * (a - style.axis))) * tp * (1 + wob * 8 * n(p[0] * 9, p[1] * 9));
    },
    warp: (x, y) => { const yy = y * ky; return [x * kx * kw - yy * shear + wob * n(x * 6, y * 6, 3), yy + wob * n(x * 6, y * 6, 7)]; }
  });
}
W.synth = synth;

/* A hand the model learned on the Teach page. The page keeps a few versions of every letter in this browser
   (localStorage 'writn.hands'); each is a 64x64 field over x -0.3..1.2 em, y -1..0.5 em, 255 = deep inside. */
class LearnedSource extends Source {
  constructor(d) { super(d.name, 'learned'); this.d = d; const b = atob(d.fields); this.b = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) this.b[i] = b.charCodeAt(i); }
  has(ch) { return ch === ' ' || this.d.chars.includes(ch); }
  variants(ch) { return ch === ' ' ? 1 : this.d.variants; }
  make(ch, variant) {
    if (ch === ' ') return new Glyph(ch, new Float32Array(CELL * CELL).fill(1), 0.32);
    const k = this.d.chars.indexOf(ch); if (k < 0) return null;
    const N = 64, b = this.b, v = variant % this.d.variants, at = (v * this.d.chars.length + k) * N * N, a = new Float32Array(CELL * CELL), px = (x, y) => b[at + clamp(y, 0, N - 1) * N + clamp(x, 0, N - 1)];
    const w = t => [(1 - t) ** 3 / 6, (4 - 6 * t * t + 3 * t ** 3) / 6, (1 + 3 * t + 3 * t * t - 3 * t ** 3) / 6, t ** 3 / 6];
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
      const x = ((i + 0.5 - OX) / EM + 0.3) / 1.5 * N - 0.5, y = ((j + 0.5 - OY) / EM + 1) / 1.5 * N - 0.5; if (x < 0 || y < 0 || x > N - 1 || y > N - 1) continue;
      const X = Math.floor(x), Y = Math.floor(y), wx = w(x - X), wy = w(y - Y); let s = 0; for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) s += wx[p] * wy[q] * px(X + p - 1, Y + q - 1);
      a[j * CELL + i] = clamp((s - 127.5) / 127.5 * 0.2 * EM + 0.5, 0, 1);
    }
    return new Glyph(ch, sdfFromAlpha(a), this.d.adv[v * this.d.chars.length + k], { source: this.name, learned: true });
  }
}
W.learnedSources = function () { try { return JSON.parse(localStorage.getItem('writn.hands') || '[]').map(d => new LearnedSource(d)); } catch (e) { return []; } };

/* Skeletons of one lettering written in the measured style of another: a typeface nobody drew. */
class BredSource extends Source {
  constructor(skel, sty) { super(skel.name + ' × ' + sty.name, 'bred'); this.skel = skel; this.sty = sty; }
  make(ch) { const g = this.skel.glyph(ch); if (g.empty) return g; return synth(g, this.sty.style, this.skel.style, this.seed ^ W.hash(ch), { source: this.name, invented: true }); }
}
W.breed = (skeletonSource, styleSource) => new BredSource(skeletonSource, styleSource);
/* Field blend between two letterings; t may change, call .set(t) and glyphs are rebuilt on demand. */
class MixSource extends Source {
  constructor(a, b, t) { super(a.name + ' ↔ ' + b.name, 'mix'); this.a = a; this.b = b; this.t = t; }
  set(t) { if (t !== this.t) { this.t = t; this.cache.clear(); this._style = null; } return this; }
  make(ch, v) { return W.mixGlyph(this.a.glyph(ch, v), this.b.glyph(ch, v), this.t); }
}
W.mix = (a, b, t) => new MixSource(a, b, t === undefined ? 0.5 : t);
W.mixGlyph = function (ga, gb, t) {
  if (t <= 0) return ga; if (t >= 1) return gb;
  const n = CELL * CELL, s = new Float32Array(n), a = ga.sdf, b = gb.sdf;
  for (let i = 0; i < n; i++) s[i] = a[i] + (b[i] - a[i]) * t;
  return new Glyph(ga.ch, s, lerp(ga.adv, gb.adv, t), { mix: t });
};

/* Which lettering is on this machine. Returns sources: the hand, generic families, and installed fonts found. */
const CANDIDATES = ['Georgia', 'Times New Roman', 'Arial Black', 'Impact', 'Courier New', 'Comic Sans MS', 'Segoe Script', 'Segoe Print', 'Ink Free', 'Gabriola', 'Bahnschrift', 'Consolas', 'Palatino Linotype', 'Trebuchet MS',
  'Cooper Black', 'Broadway', 'Stencil', 'Old English Text MT', 'Jokerman', 'Chiller', 'Magneto', 'Showcard Gothic', 'Snap ITC', 'Blackadder ITC', 'Brush Script MT', 'Playbill', 'Bauhaus 93', 'Algerian', 'Harlow Solid Italic', 'Ravie',
  'Niagara Solid', 'Rockwell', 'Vivaldi', 'Kunstler Script', 'Edwardian Script ITC', 'Curlz MT', 'Matura MT Script Capitals', 'Onyx', 'Wide Latin', 'Elephant', 'Gigi', 'Freestyle Script', 'French Script MT', 'Mistral', 'Papyrus', 'Viner Hand ITC',
  'Didot', 'Futura', 'Helvetica Neue', 'Menlo', 'Zapfino', 'Snell Roundhand', 'American Typewriter', 'Marker Felt', 'Chalkduster', 'Baskerville', 'Optima', 'Gill Sans', 'Copperplate', 'Noteworthy', 'Bradley Hand', 'Savoye LET', 'Phosphate', 'Rockwell Extra Bold'];
W.fontInstalled = function (family) {
  const ctx = scratch(), probe = 'mmmWWWlliiQQ@#0189';
  return ['monospace', 'serif'].some(base => { ctx.font = `72px ${base}`; const w0 = ctx.measureText(probe).width; ctx.font = `72px ${JSON.stringify(family)}, ${base}`; return Math.abs(ctx.measureText(probe).width - w0) > 0.5; });
};
let _list = null;
W.sources = function () {
  if (_list) return _list;
  _list = [];
  _list.push(...W.learnedSources()); const hand = W.handSource(); if (hand) _list.push(hand);
  for (const f of CANDIDATES) if (W.fontInstalled(f)) _list.push(new FontSource(f));
  _list.push(new FontSource('serif'), new FontSource('sans-serif'), new FontSource('monospace'));
  return _list;
};
W.addSource = src => { W.sources().unshift(src); return src; };

/* ---------- GPU helper: pack glyph fields into one texture ---------- */
/* W.atlas(source, chars, {cell: 64, spread: 0.35, float: false}) ->
   { data, width, height, cell, cols, spread, index: Map(ch -> i), uv(ch) -> [u0,v0,u1,v1], adv(ch) }
   Each tile is the full glyph cell (x -0.5..1.5 em, y -1.4..0.6 em). Byte value v maps to distance
   (0.5 - v/255) * 2 * spread em, so 127.5 is the outline and brighter is deeper inside. */
W.atlas = function (source, chars, opts) {
  opts = opts || {};
  const cell = opts.cell || 64, spread = opts.spread || 0.35, list = Array.from(new Set(Array.from(chars))), cols = Math.ceil(Math.sqrt(list.length)), rows = Math.ceil(list.length / cols);
  const width = cols * cell, height = rows * cell, data = opts.float ? new Float32Array(width * height) : new Uint8Array(width * height), index = new Map(), advs = new Map(), k = CELL / cell;
  list.forEach((ch, n) => {
    const g = source.glyph(ch), ox = (n % cols) * cell, oy = ((n / cols) | 0) * cell; index.set(ch, n); advs.set(ch, g.adv);
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      let s = 0, c = 0; const x0 = Math.floor(x * k), y0 = Math.floor(y * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k)), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k));
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += g.sdf[yy * CELL + xx]; c++; }
      s /= c; data[(oy + y) * width + ox + x] = opts.float ? s : clamp(Math.round((0.5 - s / (2 * spread)) * 255), 0, 255);
    }
  });
  return { data, width, height, cell, cols, rows, spread, index, has: ch => index.has(ch), adv: ch => advs.get(ch) || 0.3,
    uv: ch => { const n = index.get(ch) || 0, x = n % cols, y = (n / cols) | 0; return [x / cols, y / rows, (x + 1) / cols, (y + 1) / rows]; } };
};

/* ---------- context: what the passage and the typing are doing ---------- */
const LEX = {
  warm: 'love loved warm sun sunny gold golden honey home light bloom spring summer kiss soft gentle sweet joy happy smile laugh friend hope dream yes glow heart mother dear tender peach amber dawn morning yours alive',
  cold: 'cold ice icy frost frozen winter snow alone lonely empty grey gray steel numb silence silent distant hollow pale glass never nothing gone lost',
  loud: 'scream shout loud bang crash thunder roar explode fire burn rage fury riot war fight wild chaos storm noise yell smash now boom hell crazy',
  quiet: 'whisper hush quiet still calm sleep slow breath breathe moon night mist fog drift rest soft slowly gently dusk hum',
  dark: 'dark death dead black shadow fear grave blood void night ash ghost bury buried kill pain cry hate boring box',
  fast: 'run rush fast quick race fly sprint hurry speed dash chase jump go',
  heavy: 'stone rock iron heavy mountain metal weight block concrete lead anchor wall brick solid',
  liquid: 'water rain river sea ocean wave melt flow drip tears ink pour flood swim drown wet spill',
  grow: 'tree flower root leaf garden seed grow vine forest petal moss bloom branch green rose wild',
  sharp: 'break broken shatter crack cut tear rip split knife edge sharp glass thorn snap'
};
const TAGS = new Map(); for (const [tag, words] of Object.entries(LEX)) for (const w of words.split(' ')) { if (!TAGS.has(w)) TAGS.set(w, []); TAGS.get(w).push(tag); }
const VAL = { warm: 0.8, grow: 0.5, quiet: 0.2, liquid: 0, fast: 0.1, heavy: -0.2, loud: -0.2, sharp: -0.6, cold: -0.7, dark: -0.9 };
const ARO = { loud: 1, fast: 0.8, sharp: 0.7, warm: 0.2, grow: 0.1, heavy: 0.1, liquid: 0, dark: 0.1, cold: -0.4, quiet: -0.8 };
/* wordInfo('SCREAM!') -> { word, tags:['loud'], valence -1..1, arousal -1..1, shout 0..1, length } */
W.wordInfo = function (raw) {
  const letters = raw.replace(/[^A-Za-z']/g, ''), w = letters.toLowerCase(), stem = TAGS.has(w) ? w : TAGS.has(w.replace(/(s|ed|ing|ly)$/, '')) ? w.replace(/(s|ed|ing|ly)$/, '') : w;
  const tags = TAGS.get(stem) || [], caps = letters.length > 1 && letters === letters.toUpperCase() ? 1 : 0, bang = (raw.match(/!/g) || []).length;
  let v = 0, a = 0; for (const t of tags) { v += VAL[t]; a += ARO[t]; } if (tags.length) { v /= tags.length; a /= tags.length; }
  return { word: raw, tags, valence: v, arousal: clamp(a + caps * 0.6 + bang * 0.3, -1, 1), shout: clamp(caps * 0.7 + bang * 0.3, 0, 1), question: /\?/.test(raw) ? 1 : 0, length: letters.length };
};
/* const cx = WRITN.context(); cx.key(ch) on every inserted character, cx.erase() on delete,
   cx.update(dtSeconds) each frame. Read cx.state:
     tempo 0..1 typing speed      energy 0..1 arousal of words + speed     warmth -1..1 valence of recent words
     tension 0..1 corrections, shouting, sharp words                          calm 0..1 pauses and quiet words
     pause seconds since the last key   word: info for the word being typed   last: info for the last finished word
     tags: {warm, cold, loud, quiet, dark, fast, heavy, liquid, grow, sharp} each 0..1, decaying */
W.context = function () {
  const st = { tempo: 0, energy: 0, warmth: 0, tension: 0, calm: 0.5, pause: 0, word: W.wordInfo(''), last: W.wordInfo(''), tags: {}, keys: 0 };
  for (const t in LEX) st.tags[t] = 0;
  const tg = { tempo: 0, energy: 0, warmth: 0, tension: 0 }; let buf = '', lastT = 0;
  const now = () => performance.now() / 1000;
  const absorb = info => { for (const t of info.tags) st.tags[t] = Math.min(1, st.tags[t] + 0.6); tg.warmth = clamp(tg.warmth * 0.6 + info.valence, -1, 1); tg.energy = clamp(tg.energy + Math.max(0, info.arousal) * 0.6, 0, 1); tg.tension = clamp(tg.tension + info.shout * 0.5 + (info.tags.includes('sharp') ? 0.4 : 0), 0, 1); };
  return {
    state: st,
    key(ch, t) {
      t = t === undefined ? now() : t; const gap = lastT ? t - lastT : 0.3; lastT = t; st.keys++; st.pause = 0;
      tg.tempo = clamp(tg.tempo * 0.7 + clamp(0.22 / Math.max(0.04, gap), 0, 1.6) * 0.3, 0, 1);
      if (/[\s.,;:!?\n]/.test(ch)) { if (buf) { const info = W.wordInfo(buf + (/[!?]/.test(ch) ? ch : '')); st.last = info; absorb(info); buf = ''; } if (ch === '!') tg.tension = clamp(tg.tension + 0.35, 0, 1), tg.energy = clamp(tg.energy + 0.4, 0, 1); if (ch === '.' || ch === '\n') tg.energy *= 0.6; }
      else buf += ch;
      st.word = W.wordInfo(buf);
      return st.word;
    },
    erase() { buf = buf.slice(0, -1); st.word = W.wordInfo(buf); tg.tension = clamp(tg.tension + 0.12, 0, 1); lastT = now(); st.pause = 0; },
    update(dt) {
      st.pause += dt; const idle = st.pause > 0.6;
      tg.tempo *= Math.pow(idle ? 0.2 : 0.75, dt); tg.energy *= Math.pow(0.82, dt); tg.tension *= Math.pow(0.7, dt); tg.warmth *= Math.pow(0.93, dt);
      const k = 1 - Math.pow(0.02, dt);
      st.tempo += (tg.tempo - st.tempo) * k; st.energy += (clamp(tg.energy + tg.tempo * 0.35, 0, 1) - st.energy) * k; st.tension += (tg.tension - st.tension) * k; st.warmth += (tg.warmth - st.warmth) * k * 0.6;
      st.calm += (clamp(1 - st.energy - st.tension * 0.5 + Math.min(0.4, st.pause * 0.08), 0, 1) - st.calm) * k;
      for (const t in st.tags) st.tags[t] *= Math.pow(0.86, dt);
      return st;
    },
    reset() { buf = ''; lastT = 0; for (const k in tg) tg[k] = 0; }
  };
};

/* ---------- keyboard ---------- */
/* const kb = WRITN.input({ onInsert(ch, index), onDelete(index), onClear(), onKey(event) });
   kb.text is the passage so far. kb.type('...', {cps: 9}) plays text in with a human rhythm (returns a promise).
   kb.demo([...lines]) loops lines until a real key is pressed, then clears and hands over; pages get
   ?demo=0 to disable, ?text=... to start from a given passage typed instantly. */
W.input = function (h) {
  h = h || {};
  const kb = { text: '', playing: false, user: false };
  const ta = document.createElement('textarea');
  ta.setAttribute('aria-label', 'Type here'); ta.autocapitalize = 'off'; ta.autocomplete = 'off'; ta.spellcheck = false;
  ta.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;resize:none;font-size:16px;z-index:-1';
  const mount = () => { document.body.appendChild(ta); if (!W.params.has('nofocus')) ta.focus({ preventScroll: true }); };
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
  const editable = el => el && el !== ta && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  kb.insert = ch => { kb.text += ch; h.onInsert && h.onInsert(ch, kb.text.length - 1); };
  kb.delete = () => { if (!kb.text.length) return; const a = Array.from(kb.text); a.pop(); kb.text = a.join(''); h.onDelete && h.onDelete(kb.text.length); };
  kb.clear = () => { kb.text = ''; h.onClear && h.onClear(); };
  let token = 0;
  const takeOver = () => { if (kb.playing) { token++; kb.playing = false; kb.clear(); } kb.user = true; };
  addEventListener('keydown', e => {
    if (editable(document.activeElement)) return;
    if (h.onKey && h.onKey(e) === false) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') { takeOver(); kb.delete(); e.preventDefault(); }
    else if (e.key === 'Enter') { takeOver(); kb.insert('\n'); e.preventDefault(); }
    else if (e.key.length === 1) { takeOver(); kb.insert(e.key); e.preventDefault(); }
  });
  addEventListener('paste', e => { if (editable(document.activeElement)) return; takeOver(); for (const ch of (e.clipboardData.getData('text') || '').slice(0, 2000)) kb.insert(ch === '\r' ? '' : ch); e.preventDefault(); });
  ta.addEventListener('input', () => { const v = ta.value; ta.value = ''; if (!v) return; takeOver(); for (const ch of v) kb.insert(ch); });   // phones and IMEs
  addEventListener('pointerup', e => { if (!editable(e.target) && !editable(document.activeElement) && e.pointerType !== 'mouse') ta.focus({ preventScroll: true }); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  kb.type = async function (str, o) {
    o = o || {}; const cps = o.cps || 11, my = ++token, r = W.rng(W.hash(str)); kb.playing = true;
    for (const ch of str) {
      if (my !== token) return false;
      if (ch === '\b') kb.delete(); else kb.insert(ch);
      let ms = 1000 / cps * (0.55 + r() * 0.9); if (/[.,!?\n]/.test(ch)) ms += 260 + r() * 240; else if (ch === ' ') ms += r() * 90;
      await sleep(ms);
    }
    if (my === token) kb.playing = false; return my === token;
  };
  kb.demo = async function (lines, o) {
    o = o || {}; if (W.params.get('demo') === '0' || W.params.has('text')) return;
    for (let i = 0; !kb.user; i = (i + 1) % lines.length) {
      if (!(await kb.type(lines[i], o))) return;
      kb.playing = true; const my = token; await sleep(o.hold || 2600); if (my !== token || kb.user) return;
      if (o.keep !== true) kb.clear();
    }
  };
  const preset = W.params.get('text'); if (preset !== null) setTimeout(() => { for (const ch of preset) kb.insert(ch); }, 0);
  return kb;
};
W.DEMO = ["Every font you've ever used is a box.", 'No two of your e’s match.', 'graffiti doesn’t care where the baseline is', 'LOUD loud quiet... whisper', 'give your keyboard an identity!'];

/* ---------- pointing it at lettering it has never met ---------- */
/* WRITN.dropTarget(onSource, askLabels): fonts dropped on the window become sources at once; images
   need to know which letters they show, so askLabels(image) must resolve to that string (or null).
   Without askLabels a prompt() is used. Also returns pick() which opens a file chooser. */
W.dropTarget = function (onSource, askLabels) {
  const handle = async file => {
    try {
      if (/\.(ttf|otf|woff2?)$/i.test(file.name)) { const s = await W.fontFileSource(file); W.addSource(s); onSource(s, { file }); }
      else if (/^image\//.test(file.type)) {
        const img = new Image(); img.src = URL.createObjectURL(file); await img.decode();
        const labels = askLabels ? await askLabels(img, file) : prompt('Which letters are in this image, in reading order?');
        if (!labels) return;
        const r = W.imageSource(img, labels, file.name.replace(/\.[^.]+$/, '')); W.addSource(r.source); onSource(r.source, { file, image: img, boxes: r.boxes, found: r.found });
      }
    } catch (err) { console.warn('WRITN: could not read ' + file.name, err); onSource(null, { file, error: err }); }
  };
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); for (const f of e.dataTransfer.files) handle(f); });
  return { handle, pick() { const i = document.createElement('input'); i.type = 'file'; i.accept = '.ttf,.otf,.woff,.woff2,image/*'; i.onchange = () => { for (const f of i.files) handle(f); }; i.click(); } };
};
/* WRITN.drawPad(onSource): a full-screen pad to draw letters by hand. Draw, type the letter it is, repeat.
   The result is a custom source: drawn letters as given, every other letter invented in the same style. */
W.drawPad = function (onSource) {
  const wrap = document.createElement('div');
  wrap.className = 'writn-pad';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(12,12,12,.94);color:#eee;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font:14px/1.4 ui-sans-serif,system-ui,sans-serif';
  wrap.innerHTML = '<div class="writn-pad-msg">Draw one letter, then press the key for the letter it is. Enter when done, Esc to cancel.</div><canvas width="520" height="520" style="background:#f4f1ea;border-radius:6px;touch-action:none;cursor:crosshair"></canvas><div class="writn-pad-got" style="min-height:1.4em;letter-spacing:.2em"></div>';
  const cv = wrap.querySelector('canvas'), cx = cv.getContext('2d'), got = wrap.querySelector('.writn-pad-got'), src = new CustomSource('drawn ' + new Date().toLocaleTimeString()), EMPX = 300, BASE = 380;
  const guides = () => { cx.clearRect(0, 0, 520, 520); cx.strokeStyle = 'rgba(0,0,0,.14)'; cx.lineWidth = 1; for (const y of [BASE, BASE - EMPX * 0.5, BASE - EMPX * 0.72]) { cx.beginPath(); cx.moveTo(30, y); cx.lineTo(490, y); cx.stroke(); } };
  const ink = document.createElement('canvas'); ink.width = ink.height = 520; const ix = ink.getContext('2d'); ix.lineCap = ix.lineJoin = 'round'; ix.lineWidth = 16;
  let down = false, last = null, dirty = false;
  const redraw = () => { guides(); cx.drawImage(ink, 0, 0); };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * 520 / r.width, (e.clientY - r.top) * 520 / r.height]; };
  cv.addEventListener('pointerdown', e => { down = true; last = pos(e); cv.setPointerCapture(e.pointerId); ix.beginPath(); ix.arc(last[0], last[1], 8, 0, 7); ix.fill(); dirty = true; redraw(); });
  cv.addEventListener('pointermove', e => { if (!down) return; const p = pos(e); ix.beginPath(); ix.moveTo(last[0], last[1]); ix.lineTo(p[0], p[1]); ix.stroke(); last = p; redraw(); });
  cv.addEventListener('pointerup', () => { down = false; });
  const close = ok => { removeEventListener('keydown', onKey, true); wrap.remove(); if (ok && src.given.size) { W.addSource(src); onSource(src); } };
  const onKey = e => {
    e.stopPropagation(); e.preventDefault();
    if (e.key === 'Escape') return close(false);
    if (e.key === 'Enter') return close(true);
    if (e.key === 'Backspace') { ix.clearRect(0, 0, 520, 520); dirty = false; return redraw(); }
    if (e.key.length !== 1 || e.key === ' ' || !dirty) return;
    const d = ix.getImageData(0, 0, 520, 520).data; let x0 = 520, x1 = 0; for (let y = 0; y < 520; y++) for (let x = 0; x < 520; x++) if (d[(y * 520 + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    src.setFromCanvas(e.key, ink, BASE, EMPX, x0 - EMPX * 0.06, x1 - x0 + EMPX * 0.12);
    got.textContent = Array.from(src.given.keys()).join(' '); ix.clearRect(0, 0, 520, 520); dirty = false; redraw();
  };
  addEventListener('keydown', onKey, true); guides(); document.body.appendChild(wrap);
  return wrap;
};

root.WRITN = W;
})(typeof window !== 'undefined' ? window : globalThis);
