/* DUCTUS · ink.js
   Instruments, and how a recorded pen trace becomes ink on paper.

   Nothing here knows about letters. A trace is the list of points where a simulated pen touched the
   sheet, each with the half width it pressed out and how dry the tool was. An instrument is a vector
   of physical parameters; context blends the five of them continuously, so "60% wet ink, 40% fountain
   pen" is a real tool. Drawing a trace is deterministic and resolution-free (it is re-run at the
   device's pixel ratio), which is what lets finished ink be drawn once on a persistent canvas and
   repainted exactly when a neighbour is un-written or the window changes. */
(function () {
'use strict';
const W = window.WRITN, D = window.DUCTUS = {};
const clamp = W.clamp, lerp = W.lerp, TAU = Math.PI * 2;
const fibre = W.noise(7919);      // the paper's fibre field: bleed and graphite grain follow it
const streak = W.noise(104729);   // where each bristle runs out of ink

/* body   0..1  how far the stroke width follows the lettering's own stroke radius (0 = a hairline point)
   hair   half width in em of the bare point        min    least half width of the body, em
   gain   multiplier on the lettering's radius      nib    0..1 thick-thin from the nib angle (style.axis)
   press  width response to pressure                thin   thinning with speed
   wet    pooling at slow points, bleed, blots      dry    bristles that split and streak
   grain  graphite broken by paper tooth            skip   the point hops off the paper
   split  two tines opening under pressure          spat   droplets thrown on impact
   size   how large the hand writes with it         force  resting pressure */
D.TOOLS = {
  pencil:  { body: 0,    hair: 0.0075, min: 0,     gain: 1,    nib: 0,    press: 0.3,  thin: 0,    wet: 0,    dry: 0, grain: 1, skip: 0, split: 0, spat: 0,    size: 0.8,  force: 0.42, alpha: 0.86, rgb: [66, 62, 62] },
  pen:     { body: 1,    hair: 0.0075, min: 0.007, gain: 1,    nib: 1,    press: 0.34, thin: 0.2,  wet: 0.3,  dry: 0, grain: 0, skip: 0, split: 0, spat: 0.12, size: 1,    force: 0.6,  alpha: 0.94, rgb: [24, 21, 34] },
  brush:   { body: 1,    hair: 0.03,   min: 0.044, gain: 1.28, nib: 0.12, press: 0.55, thin: 0.28, wet: 0.1,  dry: 1, grain: 0, skip: 0, split: 0, spat: 1,    size: 1.42, force: 0.95, alpha: 0.97, rgb: [15, 12, 12] },
  wet:     { body: 1,    hair: 0.01,   min: 0.012, gain: 1.1,  nib: 0.4,  press: 0.4,  thin: 0.08, wet: 1,    dry: 0, grain: 0, skip: 0, split: 0, spat: 0.3,  size: 1.06, force: 0.66, alpha: 0.86, rgb: [20, 30, 56] },
  scratch: { body: 0.28, hair: 0.008,  min: 0.006, gain: 0.9,  nib: 0.2,  press: 0.75, thin: 0.3,  wet: 0.05, dry: 0, grain: 0, skip: 1, split: 1, spat: 0.5,  size: 0.98, force: 0.78, alpha: 0.93, rgb: [46, 24, 15] }
};
D.TOOL_NAMES = ['pencil', 'pen', 'brush', 'wet', 'scratch'];
const NUM = ['body', 'hair', 'min', 'gain', 'nib', 'press', 'thin', 'wet', 'dry', 'grain', 'skip', 'split', 'spat', 'size', 'force', 'alpha'];
D.blendTool = function (w) {
  const t = { rgb: [0, 0, 0] }; let sum = 0;
  for (const k of NUM) t[k] = 0;
  for (const n of D.TOOL_NAMES) sum += w[n] || 0;
  for (const n of D.TOOL_NAMES) {
    const a = (w[n] || 0) / (sum || 1), s = D.TOOLS[n]; if (!a) continue;
    for (const k of NUM) t[k] += s[k] * a;
    for (let c = 0; c < 3; c++) t.rgb[c] += s.rgb[c] * a;
  }
  return t;
};

/* Half width (em) the tool presses out. st: the lettering's measured style plus st.nib, the fitted nib
   axis (see D.nibAxis). r: the lettering's stroke radius under the target; theta: the
   direction the pen is really moving; p: pressure; q: p relative to the letter's resting pressure
   (the touch-down and lift-off taper); sp: speed 0..1. A join has no body of its own to follow. */
D.penWidth = function (tool, st, r, theta, p, q, sp, join) {
  const C = clamp(st.contrast * 1.1 + 0.25, 0.35, 0.75);
  const nibW = Math.max(st.weight, 0.024) * 1.06 * (1 + C * Math.cos(2 * (theta - st.nib)));      // a real broad nib held at the measured angle
  // heavy letterings keep more of their own widths, or their thin arms would vanish under the nib
  let w = lerp(r, lerp(r, nibW, 0.7 - 0.45 * clamp((st.weight - 0.045) / 0.035, 0, 1)), tool.nib);
  w = Math.min(w * tool.gain, w + 0.024);
  if (!join) w = Math.max(tool.min, w);
  w = lerp(tool.hair, w, tool.body);
  w *= lerp(1, 0.42 + 0.98 * p, tool.press) * (1 - tool.thin * sp);
  const c = clamp(q * 1.5 - 0.1, 0, 1);
  return w * c * c * (3 - 2 * c);
};

/* The core measures the nib axis in 15 degree bins, too coarse to tell the thick diagonal of an A from
   the thin one. Fit r(theta) = a + b cos(2 (theta - nib)) to every skeleton point of a few letters
   by least squares and take the phase. Returns radians, 0..pi. */
D.nibAxis = function (src) {
  let n = 0, sc = 0, ss = 0, scc = 0, sss = 0, scs = 0, sr = 0, src_ = 0, srs = 0;
  for (const ch of 'nHoesagvRtdlbxk') {
    if (src.has && !src.has(ch)) continue;
    for (const s of src.glyph(ch).strokes) for (let i = 1; i < s.pts.length - 1; i++) {
      const p = s.pts, t = 2 * Math.atan2(p[i + 1][1] - p[i - 1][1], p[i + 1][0] - p[i - 1][0]), c = Math.cos(t), z = Math.sin(t), r = p[i][2];
      n++; sc += c; ss += z; scc += c * c; sss += z * z; scs += c * z; sr += r; src_ += r * c; srs += r * z;
    }
  }
  if (n < 40) return src.style.axis;
  // centre, then solve the 2x2 system for the cos and sin coefficients
  const mc = sc / n, ms = ss / n, a11 = scc - n * mc * mc, a22 = sss - n * ms * ms, a12 = scs - n * mc * ms, b1 = src_ - sr * mc, b2 = srs - sr * ms, det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-9) return src.style.axis;
  const A = (b1 * a22 - b2 * a12) / det, B = (a11 * b2 - a12 * b1) / det;
  if (Math.hypot(A, B) < 0.0015) return src.style.axis;
  return ((Math.atan2(B, A) / 2) % Math.PI + Math.PI) % Math.PI;
};

/* ---------- trace ---------- */
const K = 5;   // x, y, half width, dryness, 1 if the pen touched down here
function Trace() { this.d = new Float32Array(K * 192); this.n = 0; this.x0 = 1e9; this.y0 = 1e9; this.x1 = -1e9; this.y1 = -1e9; this.maxW = 0; this.g = null; }
Trace.prototype.add = function (x, y, w, dry, start) {
  if ((this.n + 1) * K > this.d.length) { const b = new Float32Array(this.d.length * 2); b.set(this.d); this.d = b; }
  const o = this.n++ * K, d = this.d; d[o] = x; d[o + 1] = y; d[o + 2] = w; d[o + 3] = dry; d[o + 4] = start ? 1 : 0;
  this.fit(x, y, w);
};
Trace.prototype.fit = function (x, y, w) {
  if (x - w < this.x0) this.x0 = x - w; if (x + w > this.x1) this.x1 = x + w;
  if (y - w < this.y0) this.y0 = y - w; if (y + w > this.y1) this.y1 = y + w;
  if (w > this.maxW) this.maxW = w;
};
/* The pen has not moved on: pressing harder widens the mark it is standing on (to w), and wet ink
   keeps arriving while it dwells (dw more, up to cap). */
Trace.prototype.swell = function (w, dw, cap) {
  if (!this.n) return; const o = (this.n - 1) * K, d = this.d, v = Math.max(d[o + 2], w, Math.min(cap, d[o + 2] + dw));
  if (v > d[o + 2]) { d[o + 2] = v; this.fit(d[o], d[o + 1], v); }
};
D.Trace = Trace; D.K = K;

/* The silhouette of a trace as one path. Each unbroken run of the pen is a single polygon (left side
   out, right side back) plus a disc at both ends and wherever the path turns; the discs fill the
   outside of a turn and cover the fold the polygon makes on the inside of a tight one. Everything
   winds the same way, so one non-zero fill gives a clean shape even where the stroke crosses itself
   and translucent ink does not bead. (A run is one polygon rather than a quad per step because
   abutting sub-paths show hairline seams.) grow widens it (bleed); feather makes that growth follow
   the paper fibres; points drier than dryMax are left to the bristles. */
let BUF = new Float32Array(3 * 1024);
const room = n => { if (BUF.length < n) { const b = new Float32Array(n * 2); b.set(BUF); BUF = b; } };
function ribbon(ctx, d, n, scale, grow, feather, dryMax) {
  ctx.beginPath();
  const disc = (x, y, w) => { ctx.moveTo(x + w, y); ctx.arc(x, y, w, 0, TAU, true); };
  for (let a = 0; a < n;) {
    if (d[a * K + 3] > dryMax) { a++; continue; }
    let b = a + 1; while (b < n && d[b * K + 4] === 0 && d[b * K + 3] <= dryMax) b++;
    const m = b - a; room(m * 3);
    for (let j = 0; j < m; j++) {
      const o = (a + j) * K; let w = d[o + 2] * scale;
      if (grow) w += grow * (feather ? 0.5 + 0.55 * fibre(d[o] * 0.21, d[o + 1] * 0.21) + 0.3 * fibre(d[o] * 0.83, d[o + 1] * 0.83, 5) : 1);
      BUF[j * 3 + 2] = w < 0.05 ? 0.05 : w;
    }
    if (m > 1) {
      for (let j = 0; j < m; j++) {
        const o = (a + j) * K, p = j ? o - K : o, q = j < m - 1 ? o + K : o, w = BUF[j * 3 + 2];
        let tx = d[q] - d[p], ty = d[q + 1] - d[p + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        BUF[j * 3] = d[o] + ty * w; BUF[j * 3 + 1] = d[o + 1] - tx * w;
        j ? ctx.lineTo(d[o] - ty * w, d[o + 1] + tx * w) : ctx.moveTo(d[o] - ty * w, d[o + 1] + tx * w);
      }
      for (let j = m - 1; j >= 0; j--) ctx.lineTo(BUF[j * 3], BUF[j * 3 + 1]);
      ctx.closePath();
    }
    for (let j = 0; j < m; j++) {
      const o = (a + j) * K, w = BUF[j * 3 + 2];
      if (j === 0 || j === m - 1) { disc(d[o], d[o + 1], w); continue; }
      const ax = d[o] - d[o - K], ay = d[o + 1] - d[o - K + 1], bx = d[o + K] - d[o], by = d[o + K + 1] - d[o + 1], ll = Math.hypot(ax, ay) * Math.hypot(bx, by);
      const turn = ll < 1e-9 ? 2 : 1 - (ax * bx + ay * by) / ll;       // 1 - cos of the turn at this point
      if (turn * w * w > 0.15 || turn * w > 0.5) disc(d[o], d[o + 1], w);     // tighter than the stroke is wide, or a visible corner
    }
    a = b;
  }
}

/* Per-point normals and running length, for filaments that ride beside the centre line. */
function geom(tr, n) {
  if (tr.g && tr.g.n === n) return tr.g;
  const d = tr.d, nx = new Float32Array(n), ny = new Float32Array(n), s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * K, st = d[o + 4] > 0, en = i === n - 1 || d[o + K + 4] > 0, a = st ? o : o - K, b = en ? o : o + K;
    const dx = d[b] - d[a], dy = d[b + 1] - d[a + 1], l = Math.hypot(dx, dy) || 1;
    nx[i] = -dy / l; ny[i] = dx / l;
    s[i] = i ? s[i - 1] + (st ? 4 : Math.hypot(d[o] - d[o - K], d[o + 1] - d[o - K + 1])) : 0;
  }
  return (tr.g = { n, nx, ny, s });
}
/* One filament: a thin band at offset off(i) from the centre line, drawn only where alive(i). */
function filament(ctx, d, G, n, off, half, alive) {
  ctx.beginPath(); let m = 0;
  const flush = () => { if (m > 1) { for (let j = m - 1; j >= 0; j--) ctx.lineTo(BUF[j * 2], BUF[j * 2 + 1]); ctx.closePath(); } m = 0; };
  for (let i = 0; i < n; i++) {
    const o = i * K;
    if (!alive(i, o)) { flush(); continue; }
    if (d[o + 4] > 0) flush();
    const f = off(i, o), h = half(i, o), x = d[o], y = d[o + 1]; room((m + 1) * 2);
    BUF[m * 2] = x + G.nx[i] * (f + h); BUF[m * 2 + 1] = y + G.ny[i] * (f + h);
    m ? ctx.lineTo(x + G.nx[i] * (f - h), y + G.ny[i] * (f - h)) : ctx.moveTo(x + G.nx[i] * (f - h), y + G.ny[i] * (f - h));
    m++;
  }
  flush(); ctx.fill();
}

function blotPath(ctx, b, R) {
  ctx.beginPath();
  for (let i = 0; i < 20; i++) { const a = i / 20 * TAU, rr = R * (1 + 0.17 * fibre(Math.cos(a) * 1.4 + b.seed, Math.sin(a) * 1.4, 3)); i ? ctx.lineTo(b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr) : ctx.moveTo(b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr); }
  ctx.closePath();
}
D.drawBlot = function (ctx, b, tool, rgb, a) {
  if (b.r < 0.15) return;
  const col = al => `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${al.toFixed(3)})`;
  if (tool.wet > 0.15) { ctx.fillStyle = col(a * 0.2); blotPath(ctx, b, b.r * (1 + 0.55 * tool.wet) + 0.5); ctx.fill(); }
  ctx.fillStyle = col(a); blotPath(ctx, b, b.r); ctx.fill();
};

/* ink = { tr, tool, drops:[{x,y,r,a,e}], blot, seed, k }  (k: letter scale / 72, sizes every absolute constant)
   o   = { count: draw only the first count points (un-writing), age: seconds since the stroke landed
           (bleed keeps spreading for about a second), alpha, rgb,
           part: 'body' or 'bleed' to draw only that (wet ink's bleed is animated on its own canvas) } */
D.drawInk = function (ctx, ink, o) {
  o = o || {};
  const tr = ink.tr, tool = ink.tool, d = tr.d, k = ink.k, whole = o.count === undefined || o.count >= tr.n, n = whole ? tr.n : Math.max(0, o.count | 0);
  const rgb = o.rgb || tool.rgb, a = tool.alpha * (o.alpha === undefined ? 1 : o.alpha);
  const col = al => `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${Math.min(1, al).toFixed(3)})`;
  if (n > 0 && o.part !== 'body' && tool.wet > 0.15) {                         // capillary bleed, under the stroke
    const g = D.bleed(tool, k) * (1 - Math.exp(-(o.age === undefined ? 9 : o.age) / 0.42)), dm = tool.dry > 0.05 ? 0.1 : 9;
    if (g > 0.12) { ctx.fillStyle = col(a * 0.15); ribbon(ctx, d, n, 1, g, true, dm); ctx.fill(); ctx.fillStyle = col(a * 0.27); ribbon(ctx, d, n, 1, g * 0.45, true, dm); ctx.fill(); }
  }
  if (o.part === 'bleed') return;
  if (n > 0) {
    const broken = Math.max(tool.grain, tool.split);
    ctx.fillStyle = col(a * (1 - Math.max(0.42 * tool.grain, 0.6 * tool.split)));
    ribbon(ctx, d, n, 1 - 0.3 * tool.split, 0, false, tool.dry > 0.05 ? 0.1 : 9); ctx.fill();
    if (tool.dry > 0.05 || broken > 0.05) {
      const G = geom(tr, n);
      if (tool.dry > 0.05) {                    // bristles: together they are solid, apart they are dry-brush streaks
        const NF = clamp(Math.round(tr.maxW / (0.95 * Math.max(0.5, k))), 5, 14), f = 0.019 / Math.max(0.4, k);
        ctx.fillStyle = col(a);
        for (let j = 0; j < NF; j++) {
          // each bristle wanders a little, carries its own share of ink, and runs dry in its own places
          const tj = -1 + (2 * j + 1) / NF, row = j * 9.17 + (ink.seed % 89), lean = 0.22 * streak(row * 3.1, 7.7);
          filament(ctx, d, G, n, (i, p) => (tj + 0.5 / NF * streak(row + 31, G.s[i] * f * 2.3)) * d[p + 2] * (1 - 0.9 / NF), (i, p) => d[p + 2] / NF * 1.22 + 0.1,
            (i, p) => { const dr = d[p + 3]; return (dr > 0.1 || (i > 0 && d[p - K + 3] > 0.1) || (i < n - 1 && d[p + K + 3] > 0.1)) && streak(row, G.s[i] * f * 1.7) + 0.45 * streak(row + 57, G.s[i] * f * 6.3) + lean > dr * 1.6 - 1.1; });
        }
      }
      if (tool.grain > 0.05) {                  // graphite catches only the high points of the paper
        ctx.fillStyle = col(a * 0.5 * tool.grain * (1 - Math.min(1, tool.dry * 2.5)));
        for (let j = -1; j <= 1; j++) filament(ctx, d, G, n, (i, p) => j * 0.5 * d[p + 2], (i, p) => 0.5 * d[p + 2] + 0.07, (i, p) => fibre(d[p] * 1.9 + j * 5, d[p + 1] * 1.9, 2) + 0.6 * fibre(d[p] * 0.45, d[p + 1] * 0.45, 7) > -0.3);
      }
      if (tool.split > 0.05) {                  // a split nib leaves its two tines
        ctx.fillStyle = col(a * tool.split);
        for (let j = -1; j <= 1; j += 2) filament(ctx, d, G, n, (i, p) => j * 0.7 * d[p + 2], (i, p) => Math.max(0.26, 0.3 * d[p + 2]), () => true);
      }
    }
  }
  if (whole) {
    if (ink.drops.length) { ctx.fillStyle = col(a); ctx.beginPath(); for (const q of ink.drops) { ctx.moveTo(q.x + q.r * q.e * Math.cos(q.a), q.y + q.r * q.e * Math.sin(q.a)); ctx.ellipse(q.x, q.y, q.r * q.e, q.r, q.a, 0, TAU); } ctx.fill(); }
    if (ink.blot) D.drawBlot(ctx, ink.blot, tool, rgb, a);
  }
};
D.bleed = (tool, k) => tool.wet * (0.8 + 2.2 * k);
/* Everything a piece of ink can touch, for repainting what lies under it. */
D.inkBox = function (ink) {
  const t = ink.tr, pad = 2.5 + D.bleed(ink.tool, ink.k) * 1.5, b = { x0: t.x0 - pad, y0: t.y0 - pad, x1: t.x1 + pad, y1: t.y1 + pad };
  const fit = (x, y, r) => { if (x - r < b.x0) b.x0 = x - r; if (x + r > b.x1) b.x1 = x + r; if (y - r < b.y0) b.y0 = y - r; if (y + r > b.y1) b.y1 = y + r; };
  for (const q of ink.drops) fit(q.x, q.y, q.r * q.e + 1);
  if (ink.blot) fit(ink.blot.x, ink.blot.y, ink.blot.R * 1.8 + 2);
  return b;
};

/* ---------- paper ---------- */
D.PAPER = [236, 227, 208];
D.paper = function (g, geo) {
  const w = geo.W, h = geo.H, r = W.rng(99), nz = W.noise(4242);
  g.fillStyle = `rgb(${D.PAPER})`; g.fillRect(0, 0, w, h);
  // cloudy tone: a small noise image stretched over the sheet
  const m = document.createElement('canvas'); m.width = 96; m.height = 60;
  const mg = m.getContext('2d'), im = mg.createImageData(96, 60);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 96; x++) { const v = nz.fbm(x * 0.07, y * 0.07, 0, 4), o = (y * 96 + x) * 4; im.data[o] = 150; im.data[o + 1] = 112; im.data[o + 2] = 62; im.data[o + 3] = clamp(v * 0.6 + 0.45, 0, 1) * 40; }
  mg.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, w, h);
  // tooth: a fine speckle at device resolution
  const t = document.createElement('canvas'); t.width = t.height = 256;
  const tg = t.getContext('2d'), ti = tg.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) { const v = r(), o = i * 4, dark = v < 0.5; ti.data[o] = dark ? 96 : 255; ti.data[o + 1] = dark ? 72 : 250; ti.data[o + 2] = dark ? 40 : 236; ti.data[o + 3] = Math.pow(Math.abs(v - 0.5) * 2, 3) * (dark ? 38 : 56); }
  tg.putImageData(ti, 0, 0);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.restore();
  // fibres
  g.lineCap = 'round';
  for (let i = 0, n = w * h / 2400; i < n; i++) {
    const x = r() * w, y = r() * h, a = r() * TAU, l = 4 + r() * 16, b = (r() - 0.5) * 8;
    g.strokeStyle = r() < 0.55 ? `rgba(122,92,54,${(0.04 + r() * 0.09).toFixed(3)})` : `rgba(255,251,240,${(0.12 + r() * 0.2).toFixed(3)})`;
    g.lineWidth = 0.35 + r() * 0.5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l / 2 - Math.sin(a) * b, y + Math.sin(a) * l / 2 + Math.cos(a) * b, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  // the sheet darkens toward its edges
  const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  v.addColorStop(0, 'rgba(120,88,46,0)'); v.addColorStop(1, 'rgba(120,88,46,0.2)'); g.fillStyle = v; g.fillRect(0, 0, w, h);
  // the margin rule: readouts to its left, writing to its right
  if (geo.rule > 40) { g.strokeStyle = 'rgba(207,47,28,0.5)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(geo.rule + 0.5, 0); g.lineTo(geo.rule + 0.5, h); g.stroke(); }
};
})();
