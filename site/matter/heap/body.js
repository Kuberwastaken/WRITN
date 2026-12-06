/* HEAP · body.js
   A letter as a body. The lettering's outline (glyph.contours) is resampled into rings of particles:
   one ring per contour, counters and dots included. The particles carry the body through the
   simulation; the rest shape (qx, qy) is what shape matching pulls them back to.

   The outline is thinned by up to PEN before sampling and drawn back with a round pen of the same
   radius, so a particle's collision circle and the printed edge of the letter are the same thing. */
(function () {
'use strict';
const W = WRITN, H = window.HEAP = {};
H.SPACING = 0.058;          // target distance between particles along the outline, em
H.PEN = 0.05;               // particle radius, em
const NMIN = 14, NMAX = 60;

/* ---------- glyph -> sampled outline (cached per glyph) ---------- */
function measure(contours) {
  const rings = [];
  for (const pts of contours) {
    let per = 0, area = 0; const n = pts.length;
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); area += a[0] * b[1] - b[0] * a[1]; }
    if (per > 0.07) rings.push({ pts, per, area: area / 2 });
  }
  rings.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  for (const r of rings) r.hole = r.area * rings[0].area < 0;
  return rings;
}
const sameTopology = (a, b) => a.length === b.length && a.filter(r => r.hole).length === b.filter(r => r.hole).length;

function sample(rings) {
  let total = 0; for (const r of rings) total += r.per;
  const N = W.clamp(Math.round(total / H.SPACING), NMIN, NMAX);
  const counts = rings.map(r => Math.max(5, Math.round(N * r.per / total)));
  const n = counts.reduce((a, b) => a + b, 0);
  const o = { n, start: [0], hole: [], gx: new Float32Array(n), gy: new Float32Array(n), corner: new Uint8Array(n) };
  let at = 0;
  rings.forEach((r, k) => {
    const m = counts[k], P = r.pts, L = P.length, step = r.per / m, cum = new Float32Array(L + 1);
    for (let i = 0; i < L; i++) { const a = P[i], b = P[(i + 1) % L]; cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]); }
    for (let i = 0, j = 0; i < m; i++) {
      const u = i * step; while (j < L - 1 && cum[j + 1] < u) j++;
      const a = P[j], b = P[(j + 1) % L], t = (u - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
      o.gx[at + i] = a[0] + (b[0] - a[0]) * t; o.gy[at + i] = a[1] + (b[1] - a[1]) * t;
    }
    // Sharp corners keep a particle of their own, so wood-type corners stay corners when drawn.
    const K = 3;
    if (L > 8 * K && r.per > 0.5) {
      const tv = new Float32Array(L);
      for (let i = 0; i < L; i++) {
        const a = P[(i - K + L) % L], b = P[i], c = P[(i + K) % L];
        let t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
        while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; tv[i] = Math.abs(t);
      }
      for (let i = 0; i < L; i++) {
        if (tv[i] < 0.85) continue;
        let peak = true; for (let d = 1; d <= 4 && peak; d++) if (tv[(i - d + L) % L] > tv[i] || tv[(i + d) % L] >= tv[i]) peak = false;
        if (!peak) continue;
        const s = Math.round(cum[i] / step) % m;
        if (!o.corner[at + s]) { o.gx[at + s] = P[i][0]; o.gy[at + s] = P[i][1]; o.corner[at + s] = 1; }
      }
    }
    at += m; o.start.push(at); o.hole.push(r.hole);
  });
  let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += o.gx[i]; cy += o.gy[i]; }
  o.cx = cx / n; o.cy = cy / n;
  return o;
}

const outlines = new WeakMap();
H.outline = function (glyph) {
  if (outlines.has(glyph)) return outlines.get(glyph);
  let o = null;
  if (!glyph.empty) {
    let deep = 0; const f = glyph.sdf;
    for (let i = 0; i < f.length; i++) if (-f[i] > deep) deep = -f[i];
    const plain = measure(glyph.contours);
    let rings = plain;
    // Thin the letter as far as it survives in one piece: hairline scripts keep their strokes and
    // simply come out bolder, fat faces keep their weight exactly.
    for (let e = Math.min(H.PEN, deep * 0.6); e > 0.006; e *= 0.5) {
      const thin = measure(glyph.contoursAt(-e));
      if (thin.length && sameTopology(thin, plain)) { rings = thin; break; }
    }
    if (rings.length) o = sample(rings);
  }
  outlines.set(glyph, o); return o;
};

/* ---------- outline -> rest shape of one instance ---------- */
/* inst: {seed, sx, sy, shear, warp}. No two bodies share a rest shape. */
H.restOf = function (o, inst) {
  const n = o.n, qx = new Float32Array(n), qy = new Float32Array(n), nz = W.noise(inst.seed);
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    const gx = o.gx[i] - o.cx, gy = o.gy[i] - o.cy;
    qx[i] = inst.sx * gx - inst.shear * gy + inst.warp * nz(gx * 2.6 + 7, gy * 2.6, 1);
    qy[i] = inst.sy * gy + inst.warp * nz(gx * 2.6, gy * 2.6 + 3, 5);
    mx += qx[i]; my += qy[i];
  }
  mx /= n; my /= n; for (let i = 0; i < n; i++) { qx[i] -= mx; qy[i] -= my; }
  return { qx, qy };
};

/* Per-particle ring lookup, used by pressure and self-collision. */
H.index = function (b) {
  const n = b.n; b.ring = new Uint8Array(n); b.prev = new Int16Array(n); b.next = new Int16Array(n);
  for (let k = 0; k < b.start.length - 1; k++) {
    const a = b.start[k], e = b.start[k + 1];
    for (let i = a; i < e; i++) { b.ring[i] = k; b.prev[i] = i > a ? i - 1 : e - 1; b.next[i] = i + 1 < e ? i + 1 : a; }
  }
  // Every other particle carries a collision circle; the ones between follow their neighbours.
  const cl = []; b.isCol = new Uint8Array(n);
  for (let k = 0; k < b.start.length - 1; k++) { const a = b.start[k], e = b.start[k + 1], step = e - a < 9 ? 1 : 2; for (let i = a; i < e; i++) if (step === 1 || (i - a) % 2 === 0 || (b.corner && b.corner[i])) { cl.push(i); b.isCol[i] = 1; } }
  let out = 0; for (let i = 0; i < n; i++) if (!b.hole[b.ring[i]]) out++; b.outer = out / n;      // share of the outline that faces outward
  b.cl = Int16Array.from(cl); b.ca = Int16Array.from({ length: n }, (v, i) => i); b.ddx = new Float32Array(n); b.ddy = new Float32Array(n); b.dvx = new Float32Array(n); b.dvy = new Float32Array(n);
  b.path = null;
};
H.measureRest = function (b) {
  const qx = b.qx, qy = b.qy; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, area = 0, top = 0, sx = 0, sy = 0;
  for (let i = 0; i < b.n; i++) { sx += qx[i]; sy += qy[i]; if (qx[i] < x0) x0 = qx[i]; if (qx[i] > x1) x1 = qx[i]; if (qy[i] < y0) { y0 = qy[i]; top = i; } if (qy[i] > y1) y1 = qy[i]; }
  for (let i = 0; i < b.n; i++) { const j = b.next[i]; area += qx[i] * qy[j] - qx[j] * qy[i]; }
  b.mqx = sx / b.n; b.mqy = sy / b.n;       // mean of the rest shape: zero except while it is morphing
  b.hw = (x1 - x0) / 2; b.hh = (y1 - y0) / 2; b.ox = (x0 + x1) / 2 - b.mqx; b.oy = (y0 + y1) / 2 - b.mqy;
  b.area0 = Math.max(0.004, Math.abs(area) / 2); b.top = top;
  b.sgn = area >= 0 ? 1 : -1;        // which side of the outline is ink (marching squares keeps it on the right)
};

H.makeBody = function (o, inst, glyph) {
  const n = o.n, r = H.restOf(o, inst);
  const b = {
    n, start: o.start.slice(), hole: o.hole.slice(), corner: o.corner.slice(), glyph, inst,
    x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), py: new Float32Array(n), qx: r.qx, qy: r.qy,
    s: 100, sT: 100, gx: 1, gy: 1, asp: 1, pf: 1, tf: 0, tn: 0, dense: false, mt: -1,      // tf: share of the outline in contact (tn counts it); mt: morph progress, -1 when not morphing
    // material (see mood in main.js)
    alpha: 0.35, beta: 0.85, stretch: 1.5, snap: 0.3, density: 1, drag: 0.0006, kd: 0.05, right: 1, fric: 0.5, float: 0, flut: 0, brittle: false,
    // state
    cx: 0, cy: 0, ang: 0, ta: 1, tb: 0, tc: 0, td: 1, fa: 1, fb: 0, fc: 0, fd: 1, r: 5, w: 1, mass: 1, hit: 0, touch: 0, still: 0,
    asleep: false, wake: false, fresh: true, dead: false, dying: false, falling: false, fly: null, hang: null, shard: false, phase: (inst.seed % 628) / 100,
    minx: 0, miny: 0, maxx: 0, maxy: 0, born: 0, ink: 1, zx: 0, zy: 0, za: 0, sup: 0, mv: 9, lx: 0, ly: 0, age: 0, ax0: -9999, ay0: 0,
    // where the body's rest frame sits in its glyph's field (used to tell inside from outside exactly)
    sdf: glyph, gcx: o.cx, gcy: o.cy, qox: 0, qoy: 0, cuts: null, i11: 1, i12: 0, i21: 0, i22: 1, m11: 1, m12: 0, m21: 0, m22: 1, t1: 0, t2: 0
  };
  H.index(b); H.measureRest(b); return b;
};

/* Put a body in the world. Velocities are px per substep, spin is rad per substep. */
H.place = function (b, cx, cy, ang, vx, vy, spin) {
  const c = Math.cos(ang), s = Math.sin(ang), kx = b.s * b.gx, ky = b.s * b.gy;
  for (let i = 0; i < b.n; i++) {
    const rx = b.qx[i] * kx, ry = b.qy[i] * ky, X = c * rx - s * ry, Y = s * rx + c * ry;
    b.x[i] = cx + X; b.y[i] = cy + Y; b.px[i] = cx + X - (vx - spin * Y); b.py[i] = cy + Y - (vy + spin * X);
  }
  b.cx = cx; b.cy = cy; b.ang = ang; b.ta = b.fa = c; b.tb = b.fb = -s; b.tc = b.fc = s; b.td = b.fd = c; b.lx = b.zx = cx; b.ly = b.zy = cy;
  H.frame(b); H.bounds(b);
};
/* Inverse of the fitted pose: world offset from the centre -> rest coordinates. */
H.frame = function (b) {
  const kx = b.s * b.gx, ky = b.s * b.gy, i = 1 / ((b.fa * b.fd - b.fb * b.fc) || 1);
  b.i11 = b.fd * i / kx; b.i12 = -b.fb * i / kx; b.i21 = -b.fc * i / ky; b.i22 = b.fa * i / ky;
  // ...and straight on to a pixel of the glyph's distance field (see guard in sim.js)
  const it = b.inst, E = W.EM;
  const ox = b.qox + b.mqx, oy = b.qoy + b.mqy;
  b.m21 = E * b.i21 / it.sy; b.m22 = E * b.i22 / it.sy; b.t2 = E * (oy / it.sy + b.gcy) + W.OY - 0.5;
  b.m11 = E * (b.i11 + it.shear * b.i21 / it.sy) / it.sx; b.m12 = E * (b.i12 + it.shear * b.i22 / it.sy) / it.sx; b.t1 = E * ((ox + it.shear * oy / it.sy) / it.sx + b.gcx) + W.OX - 0.5;
};
H.bounds = function (b) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const x = b.x, y = b.y;
  for (let i = 0; i < b.n; i++) { if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i]; if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i]; }
  b.minx = x0 - b.r; b.maxx = x1 + b.r; b.miny = y0 - b.r; b.maxy = y1 + b.r;
};

/* ---------- changing lettering: re-topologise a live body ---------- */
/* Resample the ring [a,e) of several channels to m points, by arc length of the first two channels. */
function resampleRing(ch, a, e, m) {
  const L = e - a, out = ch.map(() => new Float32Array(m)), cum = new Float32Array(L + 1), X = ch[0], Y = ch[1];
  for (let i = 0; i < L; i++) { const j = a + (i + 1) % L; cum[i + 1] = cum[i] + Math.hypot(X[j] - X[a + i], Y[j] - Y[a + i]); }
  const total = cum[L];
  for (let i = 0, j = 0; i < m; i++) {
    const u = total * i / m; while (j < L - 1 && cum[j + 1] < u) j++;
    const p = a + j, q = a + (j + 1) % L, t = total > 1e-7 ? (u - cum[j]) / ((cum[j + 1] - cum[j]) || 1) : 0;
    for (let c = 0; c < ch.length; c++) out[c][i] = ch[c][p] + (ch[c][q] - ch[c][p]) * t;
  }
  return out;
}
function ringCentre(X, Y, a, e) { let x = 0, y = 0; for (let i = a; i < e; i++) { x += X[i]; y += Y[i]; } return [x / (e - a), y / (e - a)]; }

/* Start morphing body b toward outline o2 (of glyph g2). Old and new rings are paired by kind and
   position; a ring with no partner grows from, or shrinks to, a point. The body never leaves the
   simulation: its particles are resampled where they are and keep their velocity. */
H.morphTo = function (b, o2, g2) {
  const r2 = H.restOf(o2, b.inst), olds = [], news = [];
  for (let k = 0; k < b.start.length - 1; k++) { const a = b.start[k], e = b.start[k + 1]; olds.push({ a, e, hole: b.hole[k], c: ringCentre(b.qx, b.qy, a, e), used: false }); }
  for (let k = 0; k < o2.start.length - 1; k++) { const a = o2.start[k], e = o2.start[k + 1]; news.push({ a, e, hole: o2.hole[k], c: ringCentre(r2.qx, r2.qy, a, e) }); }
  const parts = [];
  for (const nw of news) {
    let best = null, bd = 0.45;
    for (const od of olds) { if (od.used || od.hole !== nw.hole) continue; const d = Math.hypot(od.c[0] - nw.c[0], od.c[1] - nw.c[1]); if (d < bd) { bd = d; best = od; } }
    if (best) best.used = true;
    parts.push({ od: best, nw });
  }
  for (const od of olds) if (!od.used) parts.push({ od, nw: null });
  let n = 0; for (const p of parts) n += p.nw ? p.nw.e - p.nw.a : p.od.e - p.od.a;
  const N = { x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), py: new Float32Array(n), q0x: new Float32Array(n), q0y: new Float32Array(n), q1x: new Float32Array(n), q1y: new Float32Array(n), c0: new Uint8Array(n), c1: new Uint8Array(n) };
  const start = [0], hole = [], gone = [], kx = b.s * b.gx, ky = b.s * b.gy; let at = 0;
  for (const p of parts) {
    const m = p.nw ? p.nw.e - p.nw.a : p.od.e - p.od.a;
    if (p.od) {
      const R = resampleRing([b.qx, b.qy, b.x, b.y, b.px, b.py], p.od.a, p.od.e, m);
      let shift = 0;
      if (p.nw) {             // rotate the new ring's numbering to sit closest to the old one
        let bestCost = 1e18;
        for (let s = 0; s < m; s++) { let c = 0; for (let i = 0; i < m && c < bestCost; i++) { const j = p.nw.a + (i + s) % m, dx = R[0][i] - r2.qx[j], dy = R[1][i] - r2.qy[j]; c += dx * dx + dy * dy; } if (c < bestCost) { bestCost = c; shift = s; } }
      }
      for (let i = 0; i < m; i++) {
        const k = at + i; N.q0x[k] = R[0][i]; N.q0y[k] = R[1][i]; N.x[k] = R[2][i]; N.y[k] = R[3][i]; N.px[k] = R[4][i]; N.py[k] = R[5][i];
        if (p.nw) { const j = p.nw.a + (i + shift) % m; N.q1x[k] = r2.qx[j]; N.q1y[k] = r2.qy[j]; N.c1[k] = o2.corner[j]; }
        else { N.q1x[k] = p.od.c[0]; N.q1y[k] = p.od.c[1]; }
      }
    } else {                  // a ring the old letter did not have: it opens from a point
      const wx = b.cx + b.ta * p.nw.c[0] * kx + b.tb * p.nw.c[1] * ky, wy = b.cy + b.tc * p.nw.c[0] * kx + b.td * p.nw.c[1] * ky;
      for (let i = 0; i < m; i++) { const k = at + i, j = p.nw.a + i; N.q0x[k] = p.nw.c[0]; N.q0y[k] = p.nw.c[1]; N.q1x[k] = r2.qx[j]; N.q1y[k] = r2.qy[j]; N.c1[k] = o2.corner[j]; N.x[k] = N.px[k] = wx; N.y[k] = N.py[k] = wy; }
    }
    at += m; start.push(at); hole.push(p.nw ? p.nw.hole : p.od.hole); gone.push(!p.nw);
  }
  Object.assign(b, { n, start, hole, gone, x: N.x, y: N.y, px: N.px, py: N.py, q0x: N.q0x, q0y: N.q0y, q1x: N.q1x, q1y: N.q1y, corner: N.c0, corner1: N.c1, qx: N.q0x.slice(), qy: N.q0y.slice(), mt: 0, glyph: g2, next2: { cx: o2.cx, cy: o2.cy } });
  H.index(b); H.measureRest(b);
};
/* Advance a morph; t runs 0..1. */
H.morphStep = function (b, dt) {
  const was = b.mt; b.mt = Math.min(1, b.mt + dt);
  if (was < 0.5 && b.mt >= 0.5) { b.sdf = b.glyph; b.gcx = b.next2.cx; b.gcy = b.next2.cy; b.qox = b.qoy = 0; b.cuts = null; }
  const t = b.mt, e = t * t * (3 - 2 * t);
  for (let i = 0; i < b.n; i++) { b.qx[i] = b.q0x[i] + (b.q1x[i] - b.q0x[i]) * e; b.qy[i] = b.q0y[i] + (b.q1y[i] - b.q0y[i]) * e; }
  if (t >= 1) {               // drop the rings that shrank away
    const keep = []; for (let k = 0; k < b.gone.length; k++) if (!b.gone[k]) keep.push(k);
    let n = 0; for (const k of keep) n += b.start[k + 1] - b.start[k];
    const pick = (src, T) => { const d = new T(n); let at = 0; for (const k of keep) { d.set(src.subarray(b.start[k], b.start[k + 1]), at); at += b.start[k + 1] - b.start[k]; } return d; };
    const x = pick(b.x, Float32Array), y = pick(b.y, Float32Array), px = pick(b.px, Float32Array), py = pick(b.py, Float32Array), qx = pick(b.q1x, Float32Array), qy = pick(b.q1y, Float32Array), corner = pick(b.corner1, Uint8Array);
    const start = [0], hole = []; for (const k of keep) { start.push(start[start.length - 1] + b.start[k + 1] - b.start[k]); hole.push(b.hole[k]); }
    Object.assign(b, { n, start, hole, x, y, px, py, qx, qy, corner, corner1: null, q0x: null, q0y: null, q1x: null, q1y: null, gone: null, mt: -1 });
    // recentre the rest shape on its own particles
    let mx = 0, my = 0; for (let i = 0; i < n; i++) { mx += qx[i]; my += qy[i]; } mx /= n; my /= n; for (let i = 0; i < n; i++) { qx[i] -= mx; qy[i] -= my; }
    H.index(b);
  }
  H.measureRest(b);
};

/* ---------- cracking: split a body along a line in its rest frame ---------- */
/* Returns the two shards (new bodies, same pose and velocity) or null if the line misses. */
H.split = function (b, nx, ny, d) {
  const spacing = H.SPACING * 1.25, sides = [[], []];
  for (let k = 0; k < b.start.length - 1; k++) {
    const a = b.start[k], e = b.start[k + 1];
    for (let side = 0; side < 2; side++) {
      const sg = side ? -1 : 1, pts = [];
      for (let i = a; i < e; i++) {
        const j = b.next[i], si = sg * (nx * b.qx[i] + ny * b.qy[i] - d), sj = sg * (nx * b.qx[j] + ny * b.qy[j] - d);
        if (si >= 0) pts.push([b.qx[i], b.qy[i], b.x[i], b.y[i], b.px[i], b.py[i], b.corner[i]]);
        if (si * sj < 0) { const t = si / (si - sj), L = (u, v) => u + (v - u) * t; pts.push([L(b.qx[i], b.qx[j]), L(b.qy[i], b.qy[j]), L(b.x[i], b.x[j]), L(b.y[i], b.y[j]), L(b.px[i], b.px[j]), L(b.py[i], b.py[j]), 1]); }
      }
      if (pts.length < 3) continue;
      const out = [];           // the cut edge is long and bare: give it particles
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.min(12, Math.floor(len / spacing));
        out.push(p);
        for (let u = 1; u <= m; u++) { const t = u / (m + 1); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t, p[4] + (q[4] - p[4]) * t, p[5] + (q[5] - p[5]) * t, 0]); }
      }
      let area = 0; for (let i = 0; i < out.length; i++) { const p = out[i], q = out[(i + 1) % out.length]; area += p[0] * q[1] - q[0] * p[1]; }
      if (out.length >= 4 && Math.abs(area) > 0.002) sides[side].push({ pts: out, hole: b.hole[k] });
    }
  }
  if (!sides[0].some(r => !r.hole) || !sides[1].some(r => !r.hole)) return null;
  return sides.map(rings => {
    let n = 0; for (const r of rings) n += r.pts.length;
    const s = Object.assign({}, b, { n, start: [0], hole: [], x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), py: new Float32Array(n), qx: new Float32Array(n), qy: new Float32Array(n), corner: new Uint8Array(n), shard: true, hang: null, path: null, still: 0, asleep: false, brittle: false, mt: -1 });
    const sg = rings === sides[0] ? 1 : -1;
    let at = 0, mx = 0, my = 0;
    for (const r of rings) { for (const p of r.pts) { s.qx[at] = p[0]; s.qy[at] = p[1]; s.x[at] = p[2]; s.y[at] = p[3]; s.px[at] = p[4]; s.py[at] = p[5]; s.corner[at] = p[6]; mx += p[0]; my += p[1]; at++; } s.start.push(at); s.hole.push(r.hole); }
    mx /= n; my /= n; for (let i = 0; i < n; i++) { s.qx[i] -= mx; s.qy[i] -= my; }
    s.cuts = (b.cuts || []).concat([{ nx, ny, d: d + nx * b.qox + ny * b.qoy, sg }]); s.qox = b.qox + mx; s.qoy = b.qoy + my;
    H.index(s); H.measureRest(s); return s;
  });
};
})();
