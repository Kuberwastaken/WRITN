/* MYCEL: a letter is a living thing.

   A keypress plants a letter. Growth starts at the first point of the letter's pen skeleton and travels
   along it as a living tip; veins colonise the body of the letter, steered by its distance field (a tip
   that would leave the body does not grow there); sprigs, roots and tendrils leave the body and graft on
   to whatever they meet. Nothing is ever redrawn from a stored picture of a letter.

   How it is held together:
   - Everything that has grown is a MARK: 8 numbers in the letter's own list, in em relative to where the
     letter is rooted. Settled marks are painted once into a persistent layer (the bake). Each frame only
     the living tips are simulated, and their new marks are added to the bake.
   - Because marks are relative, a letter can be transplanted (word wrap, resize) or replayed (scrolling,
     a neighbour withering) without growing again.
   - The lettering source is the species: its measured style sets the habit (habitOf).
   - The climate comes from WRITN.context(): it shapes new letters as they grow and older letters answer it. */
(function () {
'use strict';
const W = WRITN, clamp = W.clamp, lerp = W.lerp, PI = Math.PI, TAU = PI * 2, hyp = Math.hypot, PRM = W.params;
const wrap = a => { while (a > PI) a -= TAU; while (a < -PI) a += TAU; return a; };
const frac = x => x - Math.floor(x);

/* ---------- pigments and marks ---------- */
const GROUND = '#050d0a', LEAFFILL = '#0b1f17', FACE = '"Palatino Linotype", "Book Antiqua", Georgia, serif';
const TISSUE = 0, SHOOT = 1, BONE = 2, VEIN = 3, TWIG = 4, ROOT = 5, CUT = 6, BLOOM = 7, ROSE = 8, GOLD = 9, FRUIT = 10, FROST = 11, ICE = 12,
  MOSS = 13, SAP = 14, FUNGUS = 15, OCHRE = 16, DRIP = 17, BLOOD = 18, DEAD = 19, HAIR = 20, PALE = 21, T_COLD = 22, T_WARM = 23, T_DARK = 24, ASH = 25, WARMBONE = 26;
const INK = ['#143b29', '#9be8ba', '#f0e9d6', '#5cbf95', '#bcd9c0', '#6f6046', '#06120d', '#ff5a36', '#f0407e', '#ffc531', '#ff9122', '#e2f4ff', '#86c8ff',
  '#4fae64', '#a6d850', '#b58ae8', '#c99c4c', '#76b6ff', '#ff4534', '#6d5d48', '#3c8a6b', '#e9e0c4', '#173a4e', '#40351a', '#2e2249', '#b9ae9a', '#fbe7bb'];
const UNDER = INK.map((_, i) => i === TISSUE || (i >= T_COLD && i <= T_DARK));       // tissue is laid beneath what is already there
/* mark = [type, pigment, x, y, p1, p2, p3, alpha]
   SEG x0 y0 x1 y1 width | DOT r | RING r width | LEAF, PETAL angle length width-ratio | THORN angle length base | CRYS r angle width | DROP r | ARC r angle */
const SEG = 0, DOT = 1, RING = 2, LEAF = 3, PETAL = 4, THORN = 5, CRYS = 6, DROP = 7, ARC = 8;

/* Words that act out what they say (beyond the core's climate lexicon). */
const ENACT = { climb: 'climb climbs rise rises rising up high tall tower sky lift soar ascend', fall: 'fall falls falling fell drop drops down sink droop weep hang collapse',
  coil: 'round spin coil curl circle loop spiral twist turn wind', snap: 'break breaks broken snap crack shatter cut split', spread: 'spread spreads reach creep crawl wide sprawl stretch open' };
const ENACTS = new Map(); for (const k in ENACT) for (const w of ENACT[k].split(' ')) ENACTS.set(w, k);
const WEATHER = { warm: 'bloom', cold: 'frost', loud: 'storm', quiet: 'hush', dark: 'rot', fast: 'wind', heavy: 'weight', liquid: 'rain', grow: 'surge', sharp: 'splinter' };

/* ---------- state ---------- */
const cv = document.getElementById('plate'), ctx = cv.getContext('2d');
const mkCv = () => document.createElement('canvas');
const bk = mkCv(), bx = bk.getContext('2d'), glow = mkCv(), gx = glow.getContext('2d'), gnd = mkCv(), fallCv = mkCv();
let VW = 0, VH = 0, DPR = 1, S = 84, ML = 100, LIM = 0, MT = 140, PITCH = 126, BH = 0;
const TOP = 56, BOT = 78;                       // the plate's header and footer rules
let bakeY = 0, sy = 0, day = 0, last = 0, uid = 0, plantIdx = 0, wave = null, fall = null, baseLine = 0;
const entries = [];                             // one per character typed: letters, spaces, line breaks
const growing = new Set(), dirty = new Set(), revealing = new Set(), runners = [], dying = [], ghosts = [], links = [];
let rebake = [], rebakeI = 0;
const grid = new Map();                         // who has grown where (5 px cells, world space): letters compete and graft through it
const C = { warm: 0, cold: 0, loud: 0, quiet: 0, dark: 0, fast: 0, heavy: 0, liquid: 0, grow: 0, sharp: 0 };   // the climate
const cxn = W.context(), nz = W.noise(4242), ptr = { x: 0, y: 0, on: false };
const LAPSE = [0.25, 0.5, 1, 2, 4, 8, 16, 32]; let lapse = LAPSE.indexOf(+PRM.get('lapse')); if (lapse < 0) lapse = 2;
let species = null, habit = null, hybrids = null, hover = null, panelOn = false, flash = 0; const made = [];

/* ---------- species: the lettering source sets the habit ---------- */
function habitOf(src) {
  if (src._habit) return src._habit;
  const st = src.style, h = { weight: st.weight, contrast: st.contrast, style: st };
  h.fat = st.weight > 0.055; h.wiry = st.weight < 0.028; h.twiggy = st.contrast > 0.3;
  h.vine = src.kind === 'hand' || /script|hand|brush|vivaldi|mistral|gigi|harlow|magneto|freestyle|kunstler|viner|ink free|segoe print|french/i.test(src.name) || (st.slant > 0.09 && st.curve > 4.2 && st.serif < 0.5);
  h.thorn = (st.serif > 0.45 && st.contrast > 0.5) || /old english|blackadder|chiller|algerian|playbill/i.test(src.name);
  h.bud = !h.thorn && st.serif > 0.3;
  h.knot = st.rough > 0.1;
  h.gap = h.vine ? 0.012 : h.fat ? 0.03 : 0.05;                            // how close neighbours settle
  h.sp = clamp(st.weight * 0.42, 0.019, 0.03);                             // spacing of the attractors the veins colonise
  h.words = [h.vine ? 'climbing vine' : h.fat ? 'fat-stemmed' : h.wiry ? 'wiry' : 'upright', h.twiggy ? 'thick trunk, hairline twigs' : h.fat ? 'densely veined' : 'even-stemmed',
    h.thorn ? 'thorned' : h.bud ? 'budded' : h.vine ? 'tendrilled' : 'bare-ended'].concat(h.knot ? ['knotted'] : []).join(', ');
  return src._habit = h;
}
function allSpecies() {
  const base = W.sources();
  if (!hybrids) {
    hybrids = [];
    const by = n => base.find(s => s.name === n), hand = by('Kuber cursive'), geo = by('Georgia'), imp = by('Impact'), coop = by('Cooper Black'), scr = by('Segoe Script'), oe = by('Old English Text MT');
    if (hand && coop) hybrids.push(W.breed(hand, coop));
    if (geo && imp) hybrids.push(W.breed(geo, imp));
    if (geo && scr) hybrids.push(W.mix(geo, scr, 0.5));
    if (oe && hand) hybrids.push(W.breed(oe, hand));
  }
  return base.concat(hybrids, made);
}
/* A new species does not replace the garden: a wave replants the passage letter by letter, and each old
   letter is left standing as dead wood for the new growth to come up through. */
let coming = null;
function setSpecies(src) {
  if (!src || src === species) return;
  if (!src._habit) { coming = { src, i: 0 }; return; }
  coming = null; species = src; habit = habitOf(src); flash = 1;
  if (entries.length) { plantIdx = 0; wave = { next: 0 }; grid.clear(); links.length = 0; }
  fillPanel();
}
function stepSpecies(d) { const l = allSpecies(), i = l.indexOf(coming ? coming.src : species); setSpecies(l[(i + d + l.length) % l.length]); }
function warmSpecies() {                            // one or two of the letters the style is measured from, per frame
  const t0 = performance.now(), ch = 'nHoesagvRtdlbxk';
  while (coming && performance.now() - t0 < 6) {
    if (coming.i < ch.length) { const g = coming.src.glyph(ch[coming.i++]); if (!g.empty) { g.strokes; g.contours; } }
    else { habitOf(coming.src); setSpecies(coming.src); }
  }
}

/* ---------- marks ---------- */
let QUEUE = false;     // while true, marks go to the letter's queue and are revealed over the next moments (ageing passes)
function bound(e, x, y) { if (x < e.bx0) e.bx0 = x; if (x > e.bx1) e.bx1 = x; if (y < e.by0) e.by0 = y; if (y > e.by1) e.by1 = y; }
function mk(e, t, st, x, y, p1, p2, p3, al) {
  if (QUEUE) { e.q.push(t, st, x, y, p1, p2, p3, al === undefined ? 1 : al); revealing.add(e); return; }
  e.m.push(t, st, x, y, p1, p2, p3, al === undefined ? 1 : al); bound(e, x, y); if (t === SEG) bound(e, p1, p2); dirty.add(e);
}
function reveal(dt) {
  for (const e of revealing) {
    const q = e.q; if (!q || !q.length || e.dead || !e.m) { revealing.delete(e); continue; }
    const n = Math.min(q.length, Math.max(2, Math.ceil(dt * 260)) * 8), m = e.m;
    for (let i = 0; i < n; i += 8) {
      for (let j = 0; j < 8; j++) m.push(q[i + j]);
      bound(e, q[i + 2], q[i + 3]);
      if (q[i] === SEG) bound(e, q[i + 4], q[i + 5]);
    }
    q.splice(0, n); dirty.add(e);
  }
}
/* Paint marks [from, to) of a list. Segments sharing pigment and width go down as one path. */
function paintMarks(c, m, from, to, X, Y) {
  let key = -1, lx = NaN, ly = NaN;
  for (let i = from * 8, end = to * 8; i < end; i += 8) {
    const t = m[i], st = m[i + 1];
    if (t === SEG) {
      let w = m[i + 6] * S; if (w < 0.6) w = 0.6;
      const wq = Math.round(w * 4), aq = Math.round(m[i + 7] * 10), k = (st * 512 + wq) * 16 + aq;
      if (k !== key) {
        if (key >= 0) c.stroke();
        key = k;
        c.globalCompositeOperation = UNDER[st] ? 'destination-over' : 'source-over';
        c.strokeStyle = INK[st];
        c.globalAlpha = aq / 10;
        c.lineWidth = wq / 4;
        c.beginPath();
        lx = NaN;
      }
      const x0 = X + m[i + 2] * S, y0 = Y + m[i + 3] * S, x1 = X + m[i + 4] * S, y1 = Y + m[i + 5] * S;
      if (x0 !== lx || y0 !== ly) c.moveTo(x0, y0);
      c.lineTo(x1, y1); lx = x1; ly = y1;
    } else {
      if (key >= 0) { c.stroke(); key = -1; }
      ornament(c, t, INK[st], X + m[i + 2] * S, Y + m[i + 3] * S, m[i + 4], m[i + 5], m[i + 6], m[i + 7]);
    }
  }
  if (key >= 0) c.stroke();
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
}
function ornament(c, t, col, x, y, a, b, f, al) {
  c.globalAlpha = al; c.globalCompositeOperation = 'source-over';
  switch (t) {
    case DOT: c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0.55, a * S), 0, TAU); c.fill(); break;
    case RING:
      c.fillStyle = GROUND;
      c.strokeStyle = col;
      c.lineWidth = Math.max(0.7, b * S);
      c.beginPath();
      c.arc(x, y, Math.max(1.2, a * S), 0, TAU);
      c.fill();
      c.stroke();
      break;
    case LEAF: case PETAL: {
      const L = b * S, wd = L * f, ca = Math.cos(a), sa = Math.sin(a), tx = x + ca * L, ty = y + sa * L, mx = x + ca * L * 0.45, my = y + sa * L * 0.45;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(mx - sa * wd, my + ca * wd, tx, ty); c.quadraticCurveTo(mx + sa * wd, my - ca * wd, x, y);
      if (t === PETAL) { c.fillStyle = col; c.fill(); }
      else {
        c.globalCompositeOperation = 'destination-over';
        c.fillStyle = LEAFFILL;
        c.fill();
        c.globalCompositeOperation = 'source-over';
        c.strokeStyle = col;
        c.lineWidth = 0.8;
        c.stroke();
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + ca * L * 0.78, y + sa * L * 0.78);
        c.stroke();
      }
      break; }
    case THORN: {
      const L = b * S, h = f * S * 0.5, ca = Math.cos(a), sa = Math.sin(a);
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(x - sa * h, y + ca * h);
      c.lineTo(x + ca * L, y + sa * L);
      c.lineTo(x + sa * h, y - ca * h);
      c.closePath();
      c.fill();
      break;
    }
    case CRYS: {                                   // a six-armed frost crystal with barbs
      const R = a * S; c.strokeStyle = col; c.lineWidth = Math.max(0.6, f * S); c.beginPath();
      for (let k = 0; k < 6; k++) { const an = b + k * PI / 3, ca = Math.cos(an), sa = Math.sin(an), hx = x + ca * R * 0.55, hy = y + sa * R * 0.55; c.moveTo(x, y); c.lineTo(x + ca * R, y + sa * R);
        for (const d of [-1, 1]) {
          c.moveTo(hx, hy);
          c.lineTo(hx + Math.cos(an + d * PI / 3) * R * 0.32, hy + Math.sin(an + d * PI / 3) * R * 0.32);
        } }
      c.stroke(); break; }
    case DROP: {
      const R = Math.max(1, a * S);
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(x, y - R * 2.6);
      c.bezierCurveTo(x + R * 0.4, y - R * 1.3, x + R, y - R * 0.6, x + R, y);
      c.arc(x, y, R, 0, PI);
      c.bezierCurveTo(x - R, y - R * 0.6, x - R * 0.4, y - R * 1.3, x, y - R * 2.6);
      c.fill();
      break;
    }
    case ARC: {                                    // a bracket fungus: a shelf with growth rings, flat side on the stem
      const R = a * S;
      c.fillStyle = LEAFFILL;
      c.strokeStyle = col;
      c.lineWidth = 0.8;
      c.beginPath();
      c.arc(x, y, R, b - PI / 2, b + PI / 2);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(x, y, R * 0.66, b - PI / 2, b + PI / 2);
      c.moveTo(x + Math.cos(b - PI / 2) * R * 0.33, y + Math.sin(b - PI / 2) * R * 0.33);
      c.arc(x, y, R * 0.33, b - PI / 2, b + PI / 2);
      c.stroke();
      break;
      }
  }
}

/* ---------- the bake: settled growth, painted once ---------- */
const boundsOf = o => { const p = 0.22 * S; return [o.ox + o.bx0 * S - p, o.oy + o.by0 * S - p, o.ox + o.bx1 * S + p, o.oy + o.by1 * S + p]; };
function rebuildRect(x0, y0, x1, y1) {            // clear a world rectangle and replay everything that reaches into it
  const cy0 = y0 - bakeY, cy1 = y1 - bakeY; if (cy1 < 0 || cy0 > BH || x1 <= x0) return;
  bx.save(); bx.beginPath(); bx.rect(x0, cy0, x1 - x0, cy1 - cy0); bx.clip(); bx.clearRect(x0, cy0, x1 - x0, cy1 - cy0);
  const hit = o => { const b = boundsOf(o); return b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0; };
  for (const g of ghosts) if (hit(g)) paintMarks(bx, g.m, 0, g.m.length / 8, g.ox, g.oy - bakeY);
  for (const e of entries) if (e.m && e.baked && !e.rebakeP && hit(e)) paintMarks(bx, e.m, 0, e.baked, e.ox, e.oy - bakeY);
  bx.restore();
}
function rebuildAll() {                           // replay the whole garden, a few letters a frame
  bx.clearRect(0, 0, VW, BH); rebake = ghosts.slice(); rebakeI = 0;
  for (const e of entries) if (e.m && e.planted) { e.baked = 0; e.rebakeP = true; rebake.push(e); }
}
function bakeStep() {
  const t0 = performance.now(), inWin = o => { const y = o.oy - bakeY; return y > -2 * S && y < BH + 2 * S; };
  while (rebakeI < rebake.length) {
    const o = rebake[rebakeI++];
    if (o.ghost) { if (inWin(o) && ghosts.includes(o)) paintMarks(bx, o.m, 0, o.m.length / 8, o.ox, o.oy - bakeY); }
    else if (o.m && o.rebakeP) {
      o.rebakeP = false;
      const n = o.m.length / 8;
      if (inWin(o)) paintMarks(bx, o.m, 0, n, o.ox, o.oy - bakeY);
      o.baked = n;
    }
    if (performance.now() - t0 > 5) break;
  }
  if (rebakeI >= rebake.length) { rebake.length = 0; rebakeI = 0; }
  for (const e of dirty) {
    if (e.dead || e.rebakeP || !e.m) continue;
    const n = e.m.length / 8; if (n > e.baked) { if (inWin(e)) paintMarks(bx, e.m, e.baked, n, e.ox, e.oy - bakeY); e.baked = n; }
  }
  dirty.clear();
}
/* The bake is a window on a taller world. When the view scrolls out of it, slide it and replay the strip that came into view. */
function anchor() {
  if (sy >= bakeY && sy + VH <= bakeY + BH) return;
  const ny = Math.round((sy - PITCH) * DPR) / DPR, d = bakeY - ny;
  if (Math.abs(d) >= BH) { bakeY = ny; rebuildAll(); return; }
  bx.save(); bx.setTransform(1, 0, 0, 1, 0, 0); bx.globalCompositeOperation = 'copy'; bx.drawImage(bk, 0, Math.round(d * DPR)); bx.restore();
  const old = bakeY; bakeY = ny;
  if (d < 0) rebuildRect(0, old + BH - 2, VW, ny + BH + 2); else rebuildRect(0, ny - 2, VW, old + 2);
}

/* ---------- layout: a trellis, not a baseline ---------- */
const baseY = line => MT + line * PITCH;
function cursorBefore(k) {
  if (k <= 0) return { line: baseLine, x: ML, off: 0 };
  const p = entries[k - 1]; return { line: p.endLine, x: p.endX, off: p.kind === 2 ? 0 : p.off };
}
/* Root entry k where the cursor stands. soft: let it overhang the margin for now (the caller decides whether the word moves). */
function placeEntry(k, soft) {
  const e = entries[k], c = cursorBefore(k); let line = c.line, x = c.x;
  if (e.kind === 2) { e.line = line; e.ox = x; e.oy = baseY(line); e.endLine = line + 1; e.endX = ML; return; }
  const a = e.adv * S;
  if (e.kind === 1) { e.line = line; e.ox = x; e.oy = baseY(line) + e.off * S; e.endLine = line; e.endX = x + a; return; }
  if (k === 0 || entries[k - 1].kind !== 0) {       // first letter of a word: if the word as it stands will not fit, it starts the next line
    let w = 0;
    for (let j = k; j < entries.length && entries[j].kind === 0 && entries[j].planted; j++) w += (entries[j].adv + (j > k ? entries[j].kern : 0)) * S;
    if (x > ML + 1 && x + w > LIM && w <= LIM - ML) { line++; x = ML; }
  } else x += e.kern * S;
  if (!soft && x + a > LIM && x > ML + 1) { line++; x = ML; }
  e.line = line; e.ox = x; e.oy = baseY(line) + e.off * S; e.endLine = line; e.endX = x + a;
}
/* Transplant: the letter keeps everything it has grown and is replayed where it now stands. */
function moveEntry(k, movedIds) {
  const e = entries[k], ox = e.ox, oy = e.oy, had = e.m && e.baked > 0, b = had ? boundsOf(e) : null;
  placeEntry(k);
  if (e.ox === ox && e.oy === oy) return;
  for (const r of runners) if (r.e === e) { r.x += e.ox - ox; r.y += e.oy - oy; if (r.tx === r.tx) { r.tx += e.ox - ox; r.ty += e.oy - oy; } }
  if (had) { rebuildRect(b[0], b[1], b[2], b[3]); const n = boundsOf(e); rebuildRect(n[0], n[1], n[2], n[3]); }
  if (e.m) movedIds.add(e.id);
}
const cellKey = (x, y) => (Math.floor(y / 5) + 8192) * 32768 + Math.floor(x / 5) + 1024;
function claim(e, rx, ry) {
  const key = cellKey(e.ox + rx * S, e.oy + ry * S), o = grid.get(key);
  if (!o) grid.set(key, e.id);
  return o && o !== e.id ? o : 0;
}
function regrid(ids) {                            // forget where these letters stood, claim where they stand now
  if (ids) { for (const [k, v] of grid) if (ids.has(v)) grid.delete(k); } else grid.clear();
  for (const e of entries) if (e.tk && e.planted && (!ids || ids.has(e.id))) for (const n of e.tk) claim(e, n.x, n.y);
}
function reflowAll() {
  for (let k = 0; k < entries.length; k++) if (entries[k].planted) placeEntry(k);
  regrid(null); bakeY = Math.round(sy - PITCH); rebuildAll();
}

/* ---------- planting ---------- */
function newEntry(ch) {
  return { ch, id: ++uid, kind: ch === '\n' ? 2 : ch === ' ' ? 1 : 0, planted: false, m: null, tk: null, off: 0, adv: 0, kern: 0, wish: null, tint: '', c: snapshot() };
}
let TX = 0, TY = 0;
/* Glyph space -> the letter's own grown space: every instance is warped, leaned and scaled differently. */
function T(e, x, y) {
  const f = e.wf, a = e.wa, wy = y + a * e.wn(x * f, y * f + 47.1) + e.sag * clamp(y + 0.55, 0, 0.8), wx = (x + a * e.wn(x * f + 11.3, y * f)) * e.kx - wy * e.shr;
  TX = e.sc * (wx * e.cr - wy * e.sr); TY = e.sc * (wx * e.sr + wy * e.cr);
}
function snapshot() { const c = Object.assign({}, C); c.loud = Math.max(c.loud, (cxn.state.word.shout || 0) * 0.9); return c; }
/* How far the new letter's outline would sit from the previous letter's body, read from the previous letter's field. */
function gapTo(p, e, g) {
  const cs = e.cr * e.sc * e.kx, sn = e.sr * e.sc * e.kx, pc = p.cr / p.sc, ps = -p.sr / p.sc, dy = e.off - p.off; let dmin = 9;
  for (const ct of g.contours) for (let i = 0; i < ct.length; i += 3) {
    const x = ct[i][0], y = ct[i][1], rx = p.adv + x * cs - y * sn, ry = dy + x * sn + y * cs, lx = rx * pc - ry * ps, ly = rx * ps + ry * pc;
    if (lx > 1.45 || lx < -0.45 || ly < -1.35 || ly > 0.55) continue;
    const d = p.g.sample(lx, ly) * p.sc; if (d < dmin) dmin = d;
  }
  return dmin;
}
const PIGMENTED = ['cold', 'dark', 'warm'];
function pigment(e, top) {
  e.tis = top === 'cold' ? T_COLD : top === 'dark' ? T_DARK : top === 'warm' ? T_WARM : TISSUE;
  e.bone = top === 'cold' ? FROST : top === 'dark' ? ASH : top === 'warm' ? WARMBONE : BONE;
  e.shoot = top === 'cold' ? ICE : SHOOT;
}
/* A word that turns out to be cold, dark or warm takes its letters with it: what they have grown so far changes pigment. */
function repigment(e, top) {
  e.tint = top; if (!e.m) return;
  const was = [e.tis, e.bone, e.shoot]; pigment(e, top); const now = [e.tis, e.bone, e.shoot];
  if (was[0] === now[0]) return;
  for (const list of [e.m, e.q]) for (let i = 0; i < list.length; i += 8) { const j = was.indexOf(list[i + 1]); if (j >= 0) list[i + 1] = now[j]; }
  if (e.baked) { const b = boundsOf(e); rebuildRect(b[0], b[1], b[2], b[3]); }
}
function prepLetter(e, k) {
  const src = species, H = habit, rnd = W.rng(((e.id * 2654435761) ^ src.seed) >>> 0);
  const nv = src.variants ? src.variants(e.ch) : 1, g = src.glyph(e.ch, nv > 1 ? rnd.int(0, nv - 1) : 0);
  const p = k > 0 ? entries[k - 1] : null, prevOff = p && p.kind !== 2 && p.planted ? p.off : 0, inWord = p && p.kind === 0 && p.planted && p.g;
  e.kind = 0; e.kern = 0; e.dead = false;
  if (g.empty || !g.strokes.length) { e.kind = 1; e.adv = clamp(g.adv || 0.3, 0.15, 0.6); e.off = prevOff * 0.5; e.m = null; e.tk = null; return; }
  const c = e.c;                                  // the climate its key was pressed in stays with it through replanting
  e.src = src; e.H = H; e.g = g; e.rnd = rnd;
  e.sc = (0.93 + rnd() * 0.15) * (1 + 0.24 * c.loud) * (1 - 0.14 * c.quiet) * (1 + 0.05 * c.heavy);
  // The trellis bends: each letter pulls the wire down by its weight, words hang between their spaces.
  e.off = clamp((inWord ? prevOff * 0.8 : prevOff * 0.45) + rnd.gauss() * 0.028 * (1 + 2.2 * c.loud - 0.6 * c.quiet) + 0.05 * c.liquid + 0.03 * c.heavy + H.weight * 0.3, -0.16, 0.26);
  e.wa = 0.024 + rnd() * 0.03 + 0.03 * c.liquid + 0.02 * c.loud;
  e.kx = 0.92 + rnd() * 0.18;
  e.shr = rnd.gauss() * 0.05 + 0.1 * c.fast;
  e.wf = 1.5 + rnd() + 2 * c.loud;
  e.wn = W.noise(e.id * 31 + 7);
  e.sag = 0.09 * c.liquid;
  let sportRot = 0;                               // about one letter in six is a sport: one trait pushed well past the others
  if (rnd() < 0.17) {
    const k = rnd.int(0, 3);
    if (k === 0) e.sc *= 1.17;
    else if (k === 1) sportRot = (rnd() < 0.5 ? -1 : 1) * 0.12;
    else if (k === 2) e.wa *= 2.1;
    else e.off = clamp(e.off + 0.08, -0.16, 0.28);
  }
  const lean = ptr.on ? clamp((ptr.x - cursorBefore(k).x) / S * 0.012, -0.07, 0.07) : 0;      // it leans toward the light
  const rot = clamp(Math.atan((e.off - prevOff) / 0.5) * 0.6 + rnd.gauss() * (0.035 + 0.05 * c.loud + 0.04 * cxn.state.tension) + lean + sportRot, -0.24, 0.24);
  e.cr = Math.cos(rot); e.sr = Math.sin(rot);
  e.adv = g.adv * e.sc * e.kx;
  if (inWord) { const d = gapTo(p, e, g); if (d < 5) e.kern = clamp((H.gap * (1 + 1.5 * c.cold) - 0.03 * c.loud - d) * 0.85, -0.22, 0.12); }
  // pigments this letter grows in: its own word's, if the word has one, or else the climate at the keypress
  let top = e.tint || '', tv = Math.max(0.6, c.loud); if (!top) for (const t of PIGMENTED) if (c[t] > tv) { tv = c[t]; top = t; }
  pigment(e, top);
  e.vig = (1 + 1.6 * c.grow + 1.2 * c.loud + c.fast) * (1 - 0.45 * c.quiet);
  e.leafGap = H.vine ? 0.22 + rnd() * 0.14 : c.grow > 0.45 ? 0.3 + rnd() * 0.2 : 0;
  e.axis = rnd() * PI / 3;
  // growth state
  e.m = []; e.q = []; e.baked = 0; e.rebakeP = false; e.bx0 = e.by0 = 1e9; e.bx1 = e.by1 = -1e9; e.tk = []; e.graft = new Set(); e.resp = {};
  e.stage = 0;
  e.later = null;
  e.born = day;
  e.trunkDone = false;
  e.settled = false;
  e.stale = 0;
  e.vacc = 0;
  e.lit = 0;
  e.link = null;
  e.rootJ = null;
  e.lab = !inWord && W.hash('l' + e.id) % 7 === 0;
  const stp = c.cold > 0.35 || c.sharp > 0.5 ? 5 : 2;      // cold makes the stem angular
  e.str = [];
  for (const s of g.strokes) {
    const pts = s.pts, q = []; for (let i = 0; i < pts.length; i += stp) q.push(pts[i]);
    if ((pts.length - 1) % stp) q.push(pts[pts.length - 1]); if (s.closed) q.push(q[0]);
    e.str.push({ p: q, i: 0, acc: 0, on: false, done: false, minor: s.minor, closed: s.closed, dot: s.len < 0.07, vig: 0.85 + rnd() * 0.3, last: null, first: null, leaf: rnd() * 0.1, side: rnd() < 0.5 ? 1 : -1 });
  }
  e.str.sort((a, b) => (a.minor - b.minor)); e.str.forEach((s, i) => { s.k = i; });
  // attractors inside the body: what the veins will colonise
  const sp = H.sp * (1 + rnd() * 0.25), bb = g.bbox; e.di2 = (sp * 3.4) ** 2; e.dk2 = (sp * 0.8) ** 2; e.D = sp * 0.62;
  e.ax = []; e.ay = []; e.an = []; e.ad = []; e.attl = [];
  for (let y = bb.y0 + sp * 0.5; y < bb.y1; y += sp) for (let x = bb.x0 + sp * 0.5; x < bb.x1; x += sp) {
    const px = x + (rnd() - 0.5) * sp * 0.8, py = y + (rnd() - 0.5) * sp * 0.8;
    if (g.sample(px, py) < -0.009) { e.ax.push(px); e.ay.push(py); e.an.push(-1); e.ad.push(Infinity); e.attl.push(10); }
  }
  e.alive = e.ax.length; e.nx = []; e.ny = []; e.nrx = []; e.nry = []; e.nd = []; e.nk = []; e.ntx = []; e.nty = []; e.sx = []; e.sy = []; e.cn = [];
}
function plantEntry(k) {
  const e = entries[k]; e.planted = true;
  const p = k > 0 ? entries[k - 1] : null, prevOff = p && p.kind !== 2 && p.planted ? p.off : 0;
  if (e.ch === '\n') { e.kind = 2; e.off = 0; e.adv = 0; e.m = null; e.tk = null; }
  else if (e.ch === ' ') { e.kind = 1; e.adv = clamp(species.glyph(' ').adv, 0.2, 0.4); e.off = prevOff * 0.5; e.m = null; e.tk = null; }
  else prepLetter(e, k);
  placeEntry(k, true);
  if (e.kind !== 0) return;
  if (e.endX > LIM) {                              // the word has outgrown its line: transplant it whole, or break it if it can go nowhere
    let ws = k; while (ws > 0 && entries[ws - 1].kind === 0 && entries[ws - 1].planted) ws--;
    if (entries[ws].ox > ML + 1 && e.endX - entries[ws].ox <= LIM - ML) {
      const ids = new Set();
      for (let j = ws; j <= k; j++) moveEntry(j, ids);
      if (ids.size) regrid(ids);
    }
    else placeEntry(k);
  }
  growing.add(e);
  if (p && p.kind === 0 && p.tk && p.line === e.line) links.push({ e, p });
}
/* The old growth of a letter about to be replanted: it stays where it stood, as dead wood. */
function traceOf(e, alpha, widen) {
  const m = e.m, out = [], g = { m: out, ox: e.ox, oy: e.oy, ghost: true, bx0: e.bx0, by0: e.by0, bx1: e.bx1, by1: e.by1, born: day, life: 0 };
  for (let i = 0; i < m.length; i += 8) if (m[i] === SEG && m[i + 1] === e.shoot) out.push(SEG, DEAD, m[i + 2], m[i + 3], m[i + 4], m[i + 5], m[i + 6] * widen, alpha);
  return g;
}
function addGhost(g) { if (!g.m.length) return; ghosts.push(g); if (ghosts.length > 420) ghosts.shift(); }
function uproot(e) {
  if (e.kind !== 0 || !e.m || !e.m.length) { e.m = null; return; }
  const b = boundsOf(e);
  if (e.stage >= 1) { const g = traceOf(e, 0.75, 1.5); g.life = 26 + Math.random() * 30; addGhost(g); }      // a mere shoot leaves nothing behind
  for (let i = runners.length - 1; i >= 0; i--) if (runners[i].e === e) runners.splice(i, 1);
  growing.delete(e); revealing.delete(e); e.m = null; e.tk = null;
  rebuildRect(b[0], b[1], b[2], b[3]);
}
function planter(now) {
  const t0 = performance.now();
  while (plantIdx < entries.length) {
    if (wave && now < wave.next) break;
    const e = entries[plantIdx];
    if (e.planted) uproot(e);
    plantEntry(plantIdx++);
    // the whole passage is taken over in about five seconds
    if (wave) wave.next = Math.max(wave.next, now - 50) + clamp(4500 / entries.length, 5, 34);
    if (performance.now() - t0 > 6) break;
  }
  if (wave && plantIdx >= entries.length) wave = null;
  if (entries.length > 1500) {                     // the top of a very long passage composts
    let n = 400; while (n < 700 && !(entries[n].planted && entries[n].ox <= ML + 1)) n++;
    baseLine = cursorBefore(n).line; entries.splice(0, n); plantIdx = Math.max(0, plantIdx - n); regrid(null);
  }
}

/* ---------- growth ---------- */
function wFull(e, r) {                             // line weight of a mature stem where the pen stroke has half-width r:
  const tw = e.H.twiggy ? (r > e.H.weight * e.sc ? 1.3 : 0.75) : 1;                                  // high contrast: thick trunks, hairline twigs
  // nearly the whole stroke where it is thin, a midrib where it is fat
  return clamp(Math.min(2 * r * 0.85, 0.026 + 0.1 * r) * tw * (1 + 0.3 * e.c.heavy), 0.0095, 0.05);
}
const TIS0 = 0.66;                                 // a fresh shoot carries two thirds of its eventual body
function addNode(e, gx_, gy_, rx, ry, depth, tx, ty) {
  const k = e.nx.length;
  e.nx.push(gx_);
  e.ny.push(gy_);
  e.nrx.push(rx);
  e.nry.push(ry);
  e.nd.push(depth);
  e.nk.push(0);
  e.ntx.push(tx);
  e.nty.push(ty);
  const ax = e.ax, ay = e.ay, ad = e.ad, an = e.an, dk2 = e.dk2;
  for (let a = 0; a < ax.length; a++) {
    if (an[a] === -2) continue;
    const dx = ax[a] - gx_, dy = ay[a] - gy_, d = dx * dx + dy * dy;
    if (d < dk2) { an[a] = -2; e.alive--; } else if (d < ad[a]) { ad[a] = d; an[a] = k; }
  }
  return k;
}
function trunkNode(e, s, i) {
  const p = s.p[i], q = s.last; T(e, p[0], p[1]);
  const n = { x: TX, y: TY, gx: p[0], gy: p[1], r0: p[2], r: p[2] * e.sc * s.vig, tx: 0, ty: 0, s: s.k, end: 0, minor: s.minor, dot: s.dot, i };
  let ltx = 0, lty = 0;
  if (q) {
    const dx = n.x - q.x, dy = n.y - q.y, d = hyp(dx, dy) || 1e-6; n.tx = dx / d; n.ty = dy / d; if (!q.tx && !q.ty) { q.tx = n.tx; q.ty = n.ty; }
    const lx = p[0] - q.gx, ly = p[1] - q.gy, ll = hyp(lx, ly) || 1e-6; ltx = lx / ll; lty = ly / ll;
    const ra = (q.r + n.r) / 2;
    mk(e, SEG, e.tis, q.x, q.y, n.x + (d < 1e-4 ? 1e-4 : 0), n.y, 2 * ra * (s.dot ? 1 : TIS0));
    if (s.dot) { if (i === 1) mk(e, RING, e.shoot, n.x, n.y, ra * 0.7, 0.007); }
    // decay leaves gaps
    else if (!(e.c.dark > 0.3 && e.rnd() < 0.05 * e.c.dark)) mk(e, SEG, e.shoot, q.x, q.y, n.x, n.y, Math.max(0.011, wFull(e, ra) * 0.42) * (s.minor ? 0.8 : 1));
    if (e.leafGap && !s.minor && !s.dot) { s.leaf += d; if (s.leaf > e.leafGap) { s.leaf = 0; s.side = -s.side; sprig(e, n, 'leaf', s.side); } }
  } else s.first = n;
  e.tk.push(n); s.last = n;
  addNode(e, p[0], p[1], n.x, n.y, 0, ltx, lty);
  const o = claim(e, n.x, n.y);
  // grown into a neighbour: a graft knot
  if (o && !e.graft.has(o) && e.graft.size < 3) {
    e.graft.add(o);
    mk(e, RING, e.shoot, n.x, n.y, Math.max(0.012, n.r * 0.6), 0.006);
  }
}
/* One step of space colonisation: every node pulled by attractors puts out a short vein toward them. */
function colonise(e) {
  const ax = e.ax, ay = e.ay, an = e.an, ad = e.ad, tl = e.attl, nx = e.nx, ny = e.ny, nn = nx.length, sx = e.sx, sy_ = e.sy, cn = e.cn, di2 = e.di2, D = e.D, g = e.g;
  for (let k = 0; k < nn; k++) { sx[k] = 0; sy_[k] = 0; cn[k] = 0; }
  for (let a = 0; a < ax.length; a++) {
    const k = an[a]; if (k < 0 || ad[a] > di2) continue;
    const d = Math.sqrt(ad[a]) || 1e-6; sx[k] += (ax[a] - nx[k]) / d; sy_[k] += (ay[a] - ny[k]) / d; cn[k]++;
    if (--tl[a] <= 0) { an[a] = -2; e.alive--; }     // an attractor nobody can reach gives up
  }
  let grew = 0; const cold = e.c.cold > 0.35 || e.c.sharp > 0.5;
  for (let k = 0; k < nn; k++) {
    if (!cn[k] || e.nk[k] >= 3) continue;
    let dx = sx[k], dy = sy_[k], l = hyp(dx, dy);
    // pulled both ways: follow one
    if (l < cn[k] * 0.3) { for (let a = 0; a < ax.length; a++) if (an[a] === k) { dx = ax[a] - nx[k]; dy = ay[a] - ny[k]; l = hyp(dx, dy); break; } }
    if (l < 1e-6) continue; dx /= l; dy /= l;
    if (e.ntx[k] || e.nty[k]) { dx += e.ntx[k] * 0.55; dy += e.nty[k] * 0.55; }      // veins leave the midrib at an acute angle, as in a leaf
    let ang = Math.atan2(dy, dx) + (e.rnd() - 0.5) * 0.3;
    if (cold) ang = Math.round((ang - e.axis) / (PI / 3)) * (PI / 3) + e.axis;      // crystalline: six directions only
    const cx_ = nx[k] + Math.cos(ang) * D, cy_ = ny[k] + Math.sin(ang) * D;
    e.nk[k]++;
    if (g.sample(cx_, cy_) > 0.003) continue;        // the field says this tip has left the body of the letter: it does not grow there
    T(e, cx_, cy_); const rx = TX, ry = TY;
    if (claim(e, rx, ry)) continue;                  // a neighbour got there first
    const d = e.nd[k] + 1; addNode(e, cx_, cy_, rx, ry, d, 0, 0);
    mk(e, SEG, d < 3 ? VEIN : HAIR, e.nrx[k], e.nry[k], rx, ry, Math.max(0.0062, 0.0105 - d * 0.0009));
    grew++;
  }
  return grew > 0;
}
function growStep(e, dt) {
  const str = e.str; let busy = false;
  for (let j = 0; j < str.length; j++) {
    const s = str[j]; if (s.done) continue; busy = true;
    if (!s.on) { const q = j ? str[j - 1] : null; if (q && !q.done && q.i < q.p.length * 0.45) break; s.on = true; trunkNode(e, s, 0); }
    s.acc += dt * 1.5 * (s.minor ? 0.6 : 1);
    while (s.i < s.p.length - 1) {
      const a = s.p[s.i], b = s.p[s.i + 1], d = hyp(b[0] - a[0], b[1] - a[1]);
      if (s.acc < d) break;
      s.acc -= d;
      s.i++;
      trunkNode(e, s, s.i);
    }
    if (s.i >= s.p.length - 1) { s.done = true; terminal(e, s); }
  }
  if (!busy && !e.trunkDone) { e.trunkDone = true; trunkDone(e); }
  e.vacc += dt * 16; let n = 0;
  while (e.vacc >= 1 && n++ < 3) { e.vacc -= 1; if (e.alive > 0 && colonise(e)) e.stale = 0; else e.stale++; }
  if (e.trunkDone && (e.alive <= 0 || e.stale > 5)) {
    growing.delete(e);
    e.settled = true;
    e.str = e.ax = e.ay = e.an = e.ad = e.attl = e.nx = e.ny = e.nrx = e.nry = e.nd = e.nk = e.ntx = e.nty = e.sx = e.sy = e.cn = null;
  }
}
/* Where a stroke ends, the habit shows: thorn, bud, curling tendril or a bare leader. */
function terminal(e, s) {
  const H = e.H, r = e.rnd, n = s.last, f = s.first; if (!n || s.dot) return;
  if (s.closed) { mk(e, RING, e.shoot, n.x, n.y, Math.max(0.009, n.r * 0.5), 0.005); return; }      // the loop grafts on to itself
  n.end = 2; f.end = 1;
  const ends = [[n, Math.atan2(n.ty, n.tx)], [f, Math.atan2(-f.ty, -f.tx)]];
  for (let k = 0; k < 2; k++) {
    const m_ = ends[k][0], ang = ends[k][1], x = m_.x + Math.cos(ang) * m_.r * 0.6, y = m_.y + Math.sin(ang) * m_.r * 0.6;
    if (H.thorn) mk(e, THORN, e.bone, x, y, ang + (r() - 0.5) * 0.5, 0.035 + Math.min(0.05, m_.r * 1.2) + r() * 0.03, clamp(m_.r * 1.1, 0.014, 0.034));
    else if (H.bud) mk(e, PETAL, e.shoot, x, y, ang + (r() - 0.5) * 0.6, 0.03 + r() * 0.025, 0.5);
    else if (k === 0 && !s.minor) sprig(e, m_, H.vine && r() < 0.6 ? 'tendril' : 'leader');
  }
}
function trunkDone(e) {
  root(e);
  if (e.wish) for (const w of e.wish) respond(e, w, 1);              // what its own word means
  for (const t in C) if (e.c[t] > 0.4 && e.rnd() < e.c[t]) respond(e, t, e.c[t] * 0.7);   // and, as likely as not, the climate it was written in
}

/* ---------- runners: every tip that grows free of a letter's body ---------- */
const STEP = 2.2;
function run(e, x, y, a, o) {
  const r = Object.assign({ e, x, y, a, left: 20, w: 0.006, st: TWIG, speed: S * 0.9, curl: 0, dcurl: 0, wander: 0.12, grav: 0, light: 0, tx: NaN, ty: 0, steer: 0, next: null,
    sense: true, taper: true, graftEnd: false, hair: null, hairEvery: 6, end: null, rec: null, acc: 0, n: 0, seed: Math.random() * 99 }, o);
  r.len0 = r.left; runners.push(r); return r;
}
function stepRunner(r, dt) {
  const e = r.e; if (e.dead || !e.m) return false;
  r.acc += r.speed * dt;
  while (r.acc >= STEP && r.left > 0) {
    r.acc -= STEP; r.n++;
    if (r.tx === r.tx) {                             // reaching for something
      const dx = r.tx - r.x, dy = r.ty - r.y, d = hyp(dx, dy);
      if (d < STEP * 1.7) {
        mk(e, SEG, r.st, (r.x - e.ox) / S, (r.y - e.oy) / S, (r.tx - e.ox) / S, (r.ty - e.oy) / S, r.w); r.x = r.tx; r.y = r.ty;
        if (r.rec) r.rec.push((r.x - e.ox) / S, (r.y - e.oy) / S);
        if (r.next) { r.tx = r.next.tx; r.ty = r.next.ty; r.steer = r.next.steer || r.steer; r.next = null; continue; }
        r.left = 0; r.hit = true; break;
      }
      r.a += clamp(wrap(Math.atan2(dy, dx) - r.a), -r.steer, r.steer);
    }
    if (r.light && ptr.on) r.a += clamp(wrap(Math.atan2(ptr.y + sy - r.y, ptr.x - r.x) - r.a), -r.light, r.light);      // toward the light
    if (r.grav) r.a += clamp(wrap((r.grav > 0 ? PI / 2 : -PI / 2) - r.a), -Math.abs(r.grav), Math.abs(r.grav));
    r.curl = clamp(r.curl + r.dcurl, -0.6, 0.6); r.a += r.curl + r.wander * nz(r.n * 0.3 + r.seed);
    const nx = r.x + Math.cos(r.a) * STEP, ny = r.y + Math.sin(r.a) * STEP, rx = (nx - e.ox) / S, ry = (ny - e.oy) / S;
    mk(e, SEG, r.st, (r.x - e.ox) / S, (r.y - e.oy) / S, rx, ry, r.w * (r.taper ? 0.4 + 0.6 * r.left / r.len0 : 1));
    if (r.rec) r.rec.push(rx, ry);
    if (r.hair && r.n % r.hairEvery === 0) {
      const sd = (r.n / r.hairEvery) & 1 ? 1 : -1, a2 = r.a + sd * (0.8 + 0.5 * Math.abs(nz(r.n + r.seed)));
      if (r.hair === 'root') mk(e, SEG, ROOT, rx, ry, rx + Math.cos(a2) * 0.03, ry + Math.sin(a2) * 0.03, 0.004);
      else if (r.hair === 'barb') mk(e, THORN, r.st, rx, ry, a2, 0.035, 0.012);
      else mk(e, LEAF, SHOOT, rx, ry, a2, 0.06, 0.34);
    }
    r.x = nx; r.y = ny; r.left -= STEP;
    const key = cellKey(nx, ny), o = grid.get(key);
    // met another plant: graft, and stop
    if (r.sense && r.n > 3 && o && o !== e.id) {
      mk(e, RING, r.st, rx, ry, 0.011, 0.005);
      r.left = 0;
      r.grafted = true;
      break;
    }
    if (!o) grid.set(key, e.id);
  }
  if (r.left > 0) return true;
  if (r.hit && r.graftEnd) mk(e, RING, r.st, (r.x - e.ox) / S, (r.y - e.oy) / S, 0.01, 0.005);
  else if (!r.grafted && r.end) r.end(r);
  return false;
}
/* Sites on a grown letter. */
function site(e, mode) {
  const tk = e.tk, r = e.rnd; if (!tk || !tk.length) return null;
  if (mode === 'end') { const c = tk.filter(n => n.end); if (c.length) return c[(r() * c.length) | 0]; }
  let best = tk[(r() * tk.length) | 0];
  if (mode !== 'any' && mode !== 'end') for (let i = 0; i < 5; i++) {
    const n = tk[(r() * tk.length) | 0];
    if (mode === 'low' ? n.y > best.y : mode === 'up' ? n.y < best.y : mode === 'right' ? n.x > best.x : n.x < best.x) best = n;
  }
  return best;
}
function openSide(e, n) {                          // which side of the stem faces open air, by the letter's field
  const ux = -n.ty, uy = n.tx, lx = ux * e.cr + uy * e.sr, ly = -ux * e.sr + uy * e.cr, d = n.r / e.sc + 0.07;
  const a = e.g.sample(n.gx + lx * d, n.gy + ly * d), b = e.g.sample(n.gx - lx * d, n.gy - ly * d);
  return Math.abs(a - b) < 0.01 ? (e.rnd() < 0.5 ? 1 : -1) : a > b ? 1 : -1;
}
const relx = (e, q) => (q.x - e.ox) / S, rely = (e, q) => (q.y - e.oy) / S;
function leafAt(e, q, len, st) { mk(e, LEAF, st, relx(e, q), rely(e, q), q.a + (e.rnd() - 0.5) * 0.5, len, 0.3 + e.rnd() * 0.14); }
function flowerAt(e, x, y, size, st) {
  const a0 = e.rnd() * TAU, n = st === PALE ? 5 : e.rnd() < 0.5 ? 5 : 6;
  for (let k = 0; k < n; k++) mk(e, PETAL, st, x, y, a0 + k * TAU / n, size, 0.52);
  mk(e, DOT, st === GOLD ? BLOOM : GOLD, x, y, size * 0.24);
}
function sprig(e, n, kind, side) {
  if (!n || e.dead || !e.m) return;
  const r = e.rnd; let ang, px, py;
  if (n.end && kind !== 'drip' && kind !== 'fruit' && kind !== 'spread') {
    ang = n.end === 2 ? Math.atan2(n.ty, n.tx) : Math.atan2(-n.ty, -n.tx);
    px = n.x + Math.cos(ang) * n.r * 0.6;
    py = n.y + Math.sin(ang) * n.r * 0.6;
    ang += (r() - 0.5) * 0.8;
  }
  else {
    side = side || openSide(e, n);
    const ux = -n.ty * side, uy = n.tx * side;
    px = n.x + ux * n.r * 0.85;
    py = n.y + uy * n.r * 0.85;
    ang = Math.atan2(uy, ux) + (r() - 0.5) * 0.7;
  }
  const X = e.ox + px * S, Y = e.oy + py * S, sg = r() < 0.5 ? -1 : 1;
  switch (kind) {
    case 'leader': run(e, X, Y, ang, { left: (0.03 + r() * 0.06) * S, w: 0.0065, st: e.shoot, light: 0.06 }); break;
    case 'leaf':
      run(e, X, Y, ang, { left: (0.025 + r() * 0.05) * S, w: 0.006, grav: -0.03, light: 0.05, end: q => leafAt(e, q, 0.08 + r() * 0.08, e.shoot) });
      break;
    case 'pale': case 'bloom': {
      const st = kind === 'pale' ? PALE : r.pick([BLOOM, BLOOM, ROSE, GOLD]), size = kind === 'pale' ? 0.032 + r() * 0.016 : 0.05 + r() * 0.03;
      run(e, X, Y, ang, { left: (0.05 + r() * 0.08) * S, w: 0.006, grav: -0.06, light: 0.06, end: q => flowerAt(e, relx(e, q), rely(e, q), size, st) });
      break;
    }
    case 'fruit':
      run(e, X, Y, PI / 2 + (r() - 0.5), { left: (0.04 + r() * 0.07) * S, w: 0.006, grav: 0.2, end: q => {
        const R = 0.017 + r() * 0.012, x = relx(e, q), y = rely(e, q);
        mk(e, DOT, FRUIT, x, y + R, R); mk(e, DOT, GOLD, x - R * 0.3, y + R * 0.7, R * 0.28);
      } });
      break;
    case 'tendril': run(e, X, Y, ang, { left: (0.2 + r() * 0.3) * S, w: 0.007, curl: sg * 0.04, dcurl: sg * 0.035, wander: 0.05 }); break;
    case 'coil':
      run(e, X, Y, ang, { left: (0.5 + r() * 0.4) * S, w: 0.008, st: e.shoot, curl: sg * 0.1, dcurl: sg * 0.012, wander: 0.02, sense: false, speed: S * 1.6 });
      break;
    case 'drip':
      run(e, e.ox + n.x * S, e.oy + (n.y + n.r * 0.8) * S, PI / 2, { left: (0.1 + r() * r() * 0.45) * S, w: 0.0065, st: DRIP, grav: 0.5, wander: 0.04,
        taper: false, sense: false, speed: S * 0.5, end: q => mk(e, DROP, DRIP, relx(e, q), rely(e, q) + 0.014, 0.011 + r() * 0.008) });
      break;
    case 'runner':
      run(e, X, Y, ang, { left: (0.22 + r() * 0.3) * S, w: 0.008, st: e.bone, speed: S * 3.2, wander: 0.03, hair: 'barb', hairEvery: 5 });
      break;
    case 'needle':
      run(e, X, Y, Math.round(ang / (PI / 3)) * PI / 3 + e.axis, { left: (0.08 + r() * 0.14) * S, w: 0.006, st: FROST, wander: 0, taper: false,
        end: q => mk(e, CRYS, FROST, relx(e, q), rely(e, q), 0.016 + r() * 0.014, r(), 0.0055) });
      break;
    case 'streak': run(e, X, Y, (r() - 0.5) * 0.25, { left: (0.18 + r() * 0.25) * S, w: 0.005, st: HAIR, speed: S * 4, wander: 0.02 }); break;
    case 'climb':
      run(e, X, Y, -PI / 2 + (r() - 0.5) * 0.5, { left: (0.3 + r() * 0.45) * S, w: 0.0075, st: e.shoot, grav: -0.12, hair: 'leaf', hairEvery: 7, speed: S * 1.4,
        end: q => leafAt(e, q, 0.09, e.shoot) });
      break;
    case 'weep':
      run(e, X, Y, ang, { left: (0.3 + r() * 0.4) * S, w: 0.007, grav: 0.1, wander: 0.06, hair: 'leaf', hairEvery: 8, end: q => leafAt(e, q, 0.08, e.shoot) });
      break;
    case 'spread':
      run(e, X, Y, (sg > 0 ? 0 : PI) + (r() - 0.5) * 0.3, { left: (0.5 + r() * 0.6) * S, w: 0.007, wander: 0.1, hair: 'leaf', hairEvery: 6, speed: S * 2, sense: false });
      break;
    case 'light': {
      const d = hyp(ptr.x - X, ptr.y + sy - Y);
      run(e, X, Y, Math.atan2(ptr.y + sy - Y, ptr.x - X) + (r() - 0.5), { left: clamp(d * 0.75, 0.08 * S, 0.5 * S), w: 0.0065, light: 0.25, wander: 0.08,
        end: q => leafAt(e, q, 0.08 + r() * 0.04, SHOOT) });
      break;
    }
  }
}
/* Each letter roots below the trellis; within a word the roots run together into one rhizome. */
function root(e) {
  const k = entries.indexOf(e), p = k > 0 ? entries[k - 1] : null; let lo = e.tk[0];
  for (const n of e.tk) if (n.y + n.r > lo.y + lo.r) lo = n;
  const x = e.ox + lo.x * S, y = e.oy + (lo.y + lo.r * 0.6) * S, depth = Math.max(baseY(e.line) + (0.24 + e.rnd() * 0.1) * S, y + 0.06 * S);
  e.rootJ = [(x - e.ox) / S, (depth - e.oy) / S];
  const joins = p && p.kind === 0 && p.rootJ && p.line === e.line;      // toward the previous letter's root, or out into open ground
  const tx = joins ? p.ox + p.rootJ[0] * S : x - (0.12 + e.rnd() * 0.22) * S, ty = joins ? p.oy + p.rootJ[1] * S : depth + 0.03 * S;
  run(e, x, y, PI / 2 + e.rnd.gauss() * 0.5, { left: hyp(tx - x, ty - y) * 1.25 + 0.08 * S, w: 0.005, st: ROOT, wander: 0.3, tx, ty, steer: 0.11,
    sense: false, hair: 'root', hairEvery: 5, speed: S * 0.6, graftEnd: !!joins });
}
/* A tendril leaves the exit of the previous letter and reaches for this one; where it arrives it grafts. */
function linkUp() {
  for (let i = links.length - 1; i >= 0; i--) {
    const { e, p } = links[i];
    if (e.dead || p.dead || !e.m || !p.tk || !e.tk) { links.splice(i, 1); continue; }
    if (!e.trunkDone || !p.trunkDone) continue;
    links.splice(i, 1);
    let ex = null; for (const n of p.tk) if (n.end === 2 && (!ex || n.x > ex.x)) ex = n;
    const right = p.tk.reduce((a, n) => n.x > a.x ? n : a, p.tk[0]); if (!ex || ex.x < right.x - 0.25) ex = right;
    const x = p.ox + ex.x * S, y = p.oy + ex.y * S; let tn = null, td = 1e9;
    for (const n of e.tk) { const d = hyp(e.ox + n.x * S - x, e.oy + n.y * S - y); if (d < td) { td = d; tn = n; } }
    if (!tn || td < 3 || td > 1.2 * S) continue;
    const tx = e.ox + tn.x * S, ty = e.oy + tn.y * S;
    e.link = [(x - e.ox) / S, (y - e.oy) / S];        // its path is kept: when the two have stood long enough it thickens into a fused joint
    run(e, x, y, Math.atan2(ty - y, tx - x) + (e.rnd() - 0.5) * 2.2, { left: td * 2.2 + 0.1 * S, w: 0.0075, speed: S * 1.2, tx, ty, steer: 0.24, wander: 0.1,
      rec: e.link, graftEnd: true, sense: false, taper: false });
  }
}

/* ---------- time: a letter keeps growing for as long as it stands ---------- */
function thicken(e) {                              // day 3: the shoot becomes a stem, the body fills out and its skin shows
  QUEUE = true; let q = null; const rim = [null, null];
  for (const n of e.tk) {
    if (n.dot) { if (n.i === 0) mk(e, DOT, e.bone, n.x, n.y, n.r * 0.5); q = null; continue; }
    const same = q && q.s === n.s;
    if (same) {
      const ra = (q.r + n.r) / 2;
      mk(e, SEG, e.tis, q.x, q.y, n.x, n.y, 2 * ra);
      mk(e, SEG, e.bone, q.x, q.y, n.x, n.y, wFull(e, ra) * (n.minor ? 0.75 : 1));
    }
    if (n.r * S >= 2.7) {                            // a fine line along each side, kept only where the field says that is the letter's own edge
      const ux = -n.ty, uy = n.tx, lx = ux * e.cr + uy * e.sr, ly = -ux * e.sr + uy * e.cr, rl = n.r0;
      for (let sd = -1; sd <= 1; sd += 2) {
        const ok = Math.abs(e.g.sample(n.gx + lx * sd * rl, n.gy + ly * sd * rl)) < 0.022, x = n.x + ux * sd * n.r, y = n.y + uy * sd * n.r, i = sd < 0 ? 0 : 1;
        if (ok && same && rim[i]) mk(e, SEG, e.bone, rim[i][0], rim[i][1], x, y, 0.0085);
        rim[i] = ok ? [x, y] : null;
      }
    } else rim[0] = rim[1] = null;
    q = n;
  }
}
function bark(e) {                                 // day 9: fissures across the stem, cork under the skin, growth nodes
  QUEUE = true; const r = e.rnd; let k = 0;
  for (const n of e.tk) {
    if (n.dot) continue; k++;
    const w = wFull(e, n.r), ux = -n.ty, uy = n.tx;
    if (w * S >= 2.2 && r() < 0.4) {
      const sd = r() < 0.5 ? 1 : -1, a = w * 0.5, j = (r() - 0.5) * 0.03;
      mk(e, SEG, CUT, n.x + ux * sd * a * (0.1 + r() * 0.5), n.y + uy * sd * a * 0.3, n.x + ux * sd * a + n.tx * j, n.y + uy * sd * a + n.ty * j, 0.0052);
    }
    // cork: hatching under the skin
    if (n.r * S >= 2.7 && r() < 0.5) {
      const sd = r() < 0.5 ? 1 : -1, a0 = n.r * (0.62 + r() * 0.12), j = 0.012 + r() * 0.014;
      mk(e, SEG, HAIR, n.x + ux * sd * a0 - n.tx * j, n.y + uy * sd * a0 - n.ty * j, n.x + ux * sd * n.r * 0.97, n.y + uy * sd * n.r * 0.97, 0.006);
    }
    if (k % (e.H.knot ? 5 : 9) === 0 && !n.end) mk(e, SEG, e.bone, n.x - ux * w * 0.85, n.y - uy * w * 0.85, n.x + ux * w * 0.85, n.y + uy * w * 0.85, 0.007);
  }
}
function flower(e) {                               // day 16: buds open; pigment only where the climate has been warm
  const r = e.rnd, warm = Math.max(C.warm, e.c.warm);
  if (e.H.bud || e.H.thorn) {
    const n = site(e, 'end');
    if (n && n.end) {
      const a = n.end === 2 ? Math.atan2(n.ty, n.tx) : Math.atan2(-n.ty, -n.tx);
      flowerAt(e, n.x + Math.cos(a) * (n.r + 0.02), n.y + Math.sin(a) * (n.r + 0.02), 0.03 + r() * 0.015, warm > 0.4 ? r.pick([BLOOM, ROSE, GOLD]) : PALE);
    }
  }
  else if (r() < 0.38) sprig(e, site(e, 'up'), warm > 0.4 ? 'bloom' : 'pale');
  if (e.H.vine && r() < 0.5) sprig(e, site(e, 'end'), 'tendril');
}
function fuse(e, k) {                              // day 28: long-standing neighbours grow together
  const p = entries[k - 1], r = e.rnd; if (!p || p.line !== e.line) return;
  if (p.kind === 0 && p.tk && !p.dead) {
    if (e.link && e.link.length >= 4) {
      QUEUE = true;
      for (let i = 2; i < e.link.length; i += 2) mk(e, SEG, e.bone, e.link[i - 2], e.link[i - 1], e.link[i], e.link[i + 1], 0.015);
      QUEUE = false;
    }
    for (let b = 0; b < 2; b++) {
      const a = site(p, 'right'), x = p.ox + a.x * S, y = p.oy + a.y * S; let tn = null, td = 0.7 * S;
      for (const n of e.tk) { const d = hyp(e.ox + n.x * S - x, e.oy + n.y * S - y); if (d < td) { td = d; tn = n; } }
      if (!tn || td <= 4) continue;
      const tx = e.ox + tn.x * S, ty = e.oy + tn.y * S;
      run(e, x, y, Math.atan2(ty - y, tx - x) + (r() - 0.5) * 1.6, { left: td * 2 + 8, w: 0.007, st: VEIN, tx, ty, steer: 0.25, graftEnd: true, sense: false, taper: false });
    }
  } else if (p.kind === 1 && k > 1 && entries[k - 2].kind === 0 && entries[k - 2].tk && entries[k - 2].line === e.line) {      // and words reach across their spaces
    const pp = entries[k - 2], a = site(pp, 'low'), t = site(e, 'low'), x = pp.ox + a.x * S, y = pp.oy + (a.y + a.r) * S, tx = e.ox + t.x * S, ty = e.oy + (t.y + t.r) * S;
    run(e, x, y, 0.5, { left: hyp(tx - x, ty - y) * 1.5 + 10, w: 0.0065, tx, ty, steer: 0.16, wander: 0.2, graftEnd: true, sense: false, taper: false, hair: 'leaf', hairEvery: 9 });
  }
}
const STAGE = [null, thicken, bark, flower, fuse], STAGE_DAY = [0, 3, 9, 16, 28], STAGE_NAME = ['shoot', 'stem', 'barked', 'in flower', 'fused'];
let stageI = 0;
function stages() {
  for (let n = 0; n < 24 && plantIdx > 0; n++) {
    stageI = (stageI + 1) % plantIdx; const e = entries[stageI];
    if (e.kind !== 0 || !e.settled || e.dead || !e.m || e.stage >= 4) continue;
    if (day - e.born >= STAGE_DAY[e.stage + 1]) {
      e.stage++;
      STAGE[e.stage](e, stageI);
      QUEUE = false;
      if (e.later) { const l = e.later; e.later = null; for (let i = 0; i < l.length; i += 2) respond(e, l[i], l[i + 1]); }
    }
  }
  // dead wood rots away
  for (let i = ghosts.length - 1; i >= 0; i--) {
    const g = ghosts[i];
    if (g.life && day - g.born > g.life) { ghosts.splice(i, 1); const b = boundsOf(g); rebuildRect(b[0], b[1], b[2], b[3]); break; }
  }
}

/* ---------- climate: what a letter does when the weather, or its own word, tells it to ---------- */
function respond(e, tag, k) {
  if (!e.tk || !e.tk.length || e.dead || !e.m) return;
  if (e.stage < 1) { (e.later || (e.later = [])).push(tag, k); return; }      // a shoot is only a shoot: it answers once it has a stem
  if (e.resp[tag]) return; e.resp[tag] = 1;      // once per letter: restraint
  const r = e.rnd, edge = (n, sd, f) => [n.x - n.ty * sd * n.r * f, n.y + n.tx * sd * n.r * f], out = (n, sd) => Math.atan2(n.tx * sd, -n.ty * sd);
  switch (tag) {
    case 'warm':                                   // bloom and fruit at the stroke ends
      sprig(e, site(e, r() < 0.6 ? 'end' : 'up'), r() < 0.25 ? 'fruit' : 'bloom');
      if (k > 0.9 && r() < 0.4) sprig(e, site(e, 'up'), 'bloom');
      break;
    case 'cold':                                   // frost crystals on the skin, a needle or two
      for (let i = 0, n = 2 + k * 3; i < n; i++) {
        const s = site(e, 'any'), p = edge(s, openSide(e, s), 1 + r() * 0.4);
        mk(e, CRYS, r() < 0.3 ? ICE : FROST, p[0], p[1], 0.018 + r() * 0.026, r() * 1.05, 0.0058);
      }
      sprig(e, site(e, 'any'), 'needle');
      break;
    case 'loud':                                   // thorns, some of them blooded, and a fast runner
      for (let i = 0, n = 2 + k * 4; i < n; i++) {
        const s = site(e, 'any'), sd = openSide(e, s), p = edge(s, sd, 0.8);
        mk(e, THORN, r() < 0.3 ? BLOOD : e.bone, p[0], p[1], out(s, sd) + (r() - 0.5), 0.05 + r() * 0.07, 0.02 + r() * 0.014);
      }
      if (k > 0.6) sprig(e, site(e, 'end'), 'runner');
      break;
    case 'sharp': {                                // splinters and a crack through the stem
      for (let i = 0; i < 2; i++) {
        const s = site(e, 'any'), sd = r() < 0.5 ? 1 : -1, p = edge(s, sd, 0.8);
        mk(e, THORN, e.bone, p[0], p[1], out(s, sd) + (r() - 0.5) * 0.6, 0.04 + r() * 0.05, 0.016);
      }
      const s = site(e, 'any'), a = edge(s, 1, 1.3), b = edge(s, -1, 1.3);
      mk(e, SEG, CUT, a[0], a[1], b[0] + s.tx * 0.02, b[1] + s.ty * 0.02, 0.011);
      break;
    }
    case 'quiet':                                  // moss: soft stipple low on the stems
      for (let i = 0, n = 18 + k * 30; i < n; i++) {
        const s = site(e, 'low'), p = edge(s, r() < 0.5 ? 1 : -1, 0.5 + r() * 0.9);
        mk(e, DOT, r() < 0.75 ? MOSS : SAP, p[0] + r.gauss() * 0.012, p[1] + r.gauss() * 0.012, 0.004 + r() * 0.005);
      }
      break;
    case 'liquid':                                 // it drips
      sprig(e, site(e, 'low'), 'drip');
      if (k > 0.9 && r() < 0.5) sprig(e, site(e, 'low'), 'drip');
      break;
    case 'dark': {                                 // a bracket fungus shedding spores, and a bite out of the stem
      const s = site(e, 'any'), sd = openSide(e, s), p = edge(s, sd, 0.9);
      mk(e, ARC, r() < 0.5 ? FUNGUS : OCHRE, p[0], p[1], 0.03 + r() * 0.035, out(s, sd));
      for (let j = 0; j < 7; j++) mk(e, DOT, FUNGUS, p[0] + r.gauss() * 0.04, p[1] + r() * 0.2, 0.003 + r() * 0.003, 0.7);
      if (k > 0.8) { const t = site(e, 'any'), a = edge(t, 1, 1.2), b = edge(t, -1, 1.2); mk(e, SEG, CUT, a[0], a[1], b[0], b[1], 0.012); }
      break;
    }
    case 'grow':                                   // a surge of leaf
      for (let i = 0, n = 1 + k * 2; i < n; i++) sprig(e, site(e, 'any'), 'leaf');
      if (k > 0.8) sprig(e, site(e, 'end'), 'tendril');
      break;
    case 'fast': sprig(e, site(e, 'right'), 'streak'); break;
    case 'heavy': {                                // a thick root to hold it
      const s = site(e, 'low');
      run(e, e.ox + s.x * S, e.oy + (s.y + s.r * 0.7) * S, PI / 2 + r.gauss() * 0.4,
        { left: (0.1 + r() * 0.14) * S, w: 0.009, st: ROOT, grav: 0.2, hair: 'root', hairEvery: 3, sense: false });
      break;
    }
    // words that enact themselves
    case 'climb': sprig(e, site(e, 'up'), 'climb', 0); if (r() < 0.4) sprig(e, site(e, 'up'), 'climb', 0); break;
    case 'fall': sprig(e, site(e, r() < 0.5 ? 'end' : 'low'), 'weep'); break;
    case 'coil': sprig(e, site(e, 'end'), 'coil'); if (r() < 0.5) sprig(e, site(e, 'up'), 'coil'); break;
    case 'spread': sprig(e, site(e, 'low'), 'spread'); break;
    case 'snap': {
      const s = site(e, 'any'), w = wFull(e, s.r), a = edge(s, 1, 1.4), b = edge(s, -1, 1.4);
      const an = Math.atan2(s.ty, s.tx) + (r() < 0.5 ? 1 : -1) * (0.7 + r() * 0.5), len = 0.08 + r() * 0.08;
      mk(e, SEG, CUT, a[0], a[1], b[0], b[1], Math.max(0.022, w));                                                      // the stem is snapped through
      mk(e, SEG, e.bone, s.x, s.y, s.x + Math.cos(an) * len, s.y + Math.sin(an) * len + 0.02, Math.max(0.012, w * 0.8));  // and the broken end hangs
      for (let i = 0; i < 3; i++) {
        const a2 = an + (r() - 0.5) * 2.4, l2 = 0.03 + r() * 0.04;
        mk(e, SEG, e.bone, s.x, s.y, s.x + Math.cos(a2) * l2, s.y + Math.sin(a2) * l2, 0.005);
      }
      break;
    }
  }
}
function climate(st, dt) {
  const t = st.tags, sh = st.word.shout || 0;
  const tg = { warm: Math.max(t.warm, Math.max(0, st.warmth) * 0.45), cold: Math.max(t.cold, t.sharp * 0.4), loud: Math.max(t.loud, st.tension * 0.8, sh), quiet: t.quiet * (1 - sh), dark: t.dark, fast: t.fast, heavy: t.heavy, liquid: t.liquid, grow: t.grow, sharp: t.sharp };
  const k = 1 - Math.exp(-dt * 3); for (const n in tg) C[n] += (tg[n] - C[n]) * k;
}
let wacc = 0;
function weather(dt) {                             // the climate spreads through the standing garden, a few letters a second
  wacc += dt * 2.2;
  while (wacc >= 1) {
    wacc -= 1; const hot = []; for (const t in C) if (C[t] > 0.45) hot.push(t);
    if (!hot.length || !plantIdx) return;
    const tag = hot[(Math.random() * hot.length) | 0], e = entries[(Math.random() * plantIdx) | 0], y = e.oy - sy;
    if (e.kind === 0 && e.settled && !e.dead && !e.resp[tag] && y > 0 && y < VH) respond(e, tag, C[tag] * 0.7);
  }
}
let lacc = 0;
function phototropism(dt) {                        // the pointer is light: the nearest letter sends a shoot toward it
  hover = null; if (!ptr.on) return;
  const wx = ptr.x, wy = ptr.y + sy; let best = null, bd = 1.7 * S;
  for (let i = 0; i < plantIdx; i++) {
    const e = entries[i];
    if (e.kind !== 0 || !e.tk || e.dead || e.bx1 < e.bx0) continue;
    const d = hyp(e.ox + (e.bx0 + e.bx1) * 0.5 * S - wx, e.oy - 0.3 * S - wy);
    if (d < bd) { bd = d; best = e; }
  }
  if (!best) return; if (bd < 0.7 * S) hover = best;
  lacc += dt; if (lacc < 0.25 || !best.trunkDone || best.lit >= 5) return; lacc = 0;
  let tn = null, td = 1e9; for (const n of best.tk) { const d = hyp(best.ox + n.x * S - wx, best.oy + n.y * S - wy); if (d < td) { td = d; tn = n; } }
  if (td < 0.14 * S) return;
  best.lit++;
  const side = ((wx - best.ox) / S - tn.x) * -tn.ty + ((wy - best.oy) / S - tn.y) * tn.tx > 0 ? 1 : -1;
  sprig(best, Object.assign({}, tn, { end: 0 }), 'light', side);
}
/* A finished word tells its own letters what it means. */
function wordDone() {
  const info = cxn.state.last, ws = []; let k = entries.length - 2;
  while (k >= 0 && /[A-Za-z'’]/.test(entries[k].ch)) ws.unshift(entries[k--]);
  if (!ws.length) return;
  const word = ws.map(e => e.ch).join('').toLowerCase(), tags = info && info.word.toLowerCase().replace(/[^a-z']/g, '') === word.replace(/’/g, "'") ? info.tags.slice() : [];
  const en = ENACTS.get(word) || ENACTS.get(word.replace(/(s|ed|ing)$/, '')); if (en) tags.push(en);
  if (word.length > 1 && ws.every(e => e.ch === e.ch.toUpperCase()) && !tags.includes('loud')) tags.push('loud');
  const own = PIGMENTED.find(t => tags.includes(t)); if (own) for (const e of ws) repigment(e, own);
  for (const e of ws) for (const t of tags) {
    (e.wish || (e.wish = [])).push(t);
    if (e.trunkDone) { if (e.later) e.later.unshift(t, 1); else respond(e, t, 1); }
  }
}

/* ---------- withering and compost ---------- */
function wither(e) {
  e.dead = true; growing.delete(e); revealing.delete(e);
  for (let i = runners.length - 1; i >= 0; i--) if (runners[i].e === e) runners.splice(i, 1);
  const b = boundsOf(e); rebuildRect(b[0], b[1], b[2], b[3]); regrid(new Set([e.id]));
  dying.push({ e, t: 0 });
}
function withering(c, dt) {
  for (let k = dying.length - 1; k >= 0; k--) {
    const d = dying[k], e = d.e, m = e.m; d.t += dt * (dying.length > 8 ? 2.2 : 1);
    const t = d.t, dry = clamp(t / 0.7, 0, 1), X = e.ox, Y = e.oy - sy, stride = m.length > 9000 || dying.length > 10 ? 16 : 8;
    const live = [new Path2D(), new Path2D(), new Path2D()], crumb = [new Path2D(), new Path2D(), new Path2D()]; let any = false;
    for (let i = 0; i < m.length; i += stride) {
      if (m[i] !== SEG || UNDER[m[i + 1]] || m[i + 1] === CUT) continue;
      const h = frac(Math.sin(i * 0.731 + e.id) * 43758.5453), tr = 0.35 + h * 1.1;      // each piece lets go at its own moment
      let x0 = X + m[i + 2] * S, y0 = Y + m[i + 3] * S, x1 = X + m[i + 4] * S, y1 = Y + m[i + 5] * S;
      if (t < tr) {
        const dr = dry * dry * S * 0.05 * (h - 0.15), w = m[i + 6] * S, b = w < 1.2 ? 0 : w < 2.4 ? 1 : 2;
        live[b].moveTo(x0, y0 + dr);
        live[b].lineTo(x1, y1 + dr);
        any = true;
      }
      else {
        const u = t - tr;
        if (u > 0.75) continue;
        const mx = (x0 + x1) / 2 + (frac(h * 57.3) - 0.5) * 50 * u, my = (y0 + y1) / 2 + 300 * u * u * (0.5 + h), hx = (x1 - x0) / 4, hy = (y1 - y0) / 4, b = u < 0.25 ? 0 : u < 0.5 ? 1 : 2;
        crumb[b].moveTo(mx - hx, my - hy);
        crumb[b].lineTo(mx + hx, my + hy);
        any = true;
      }
    }
    c.lineCap = 'round'; c.strokeStyle = `rgb(${lerp(240, 150, dry) | 0},${lerp(233, 112, dry) | 0},${lerp(214, 62, dry) | 0})`;
    [0.9, 1.7, 3.2].forEach((w, b) => { c.lineWidth = w; c.stroke(live[b]); });
    c.strokeStyle = '#8a6c44'; c.lineWidth = 1.1; [0.9, 0.55, 0.25].forEach((a, b) => { c.globalAlpha = a; c.stroke(crumb[b]); }); c.globalAlpha = 1;
    if (t > 2.4 || !any) {                           // what is left is a trace on the plate
      dying.splice(k, 1); const g = traceOf(e, 0.3, 0.8); g.life = 70 + Math.random() * 50; addGhost(g);
      if (g.m.length) paintMarks(bx, g.m, 0, g.m.length / 8, g.ox, g.oy - bakeY);
    }
  }
}
function compost() {                                // Esc: the whole plate sinks away and the ground is clear again
  const f = fallCv.getContext('2d');
  f.setTransform(1, 0, 0, 1, 0, 0);
  f.clearRect(0, 0, fallCv.width, fallCv.height);
  f.drawImage(bk, 0, Math.round((bakeY - sy) * DPR));
  fall = { t: 0 };
  entries.length = 0;
  plantIdx = 0;
  wave = null;
  baseLine = 0;
  growing.clear();
  dirty.clear();
  revealing.clear();
  runners.length = 0;
  dying.length = 0;
  ghosts.length = 0;
  links.length = 0;
  rebake.length = 0;
  rebakeI = 0;
  grid.clear();
  sy = 0; bakeY = -PITCH; bx.clearRect(0, 0, VW, BH);
}

/* ---------- the plate ---------- */
function paintGround() {
  const c = gnd.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = c.createRadialGradient(VW * 0.5, VH * 0.45, 0, VW * 0.5, VH * 0.5, Math.max(VW, VH) * 0.75);
  g.addColorStop(0, '#08170f'); g.addColorStop(0.6, '#050e0a'); g.addColorStop(1, '#020604'); c.fillStyle = g; c.fillRect(0, 0, VW, VH);
  const r = W.rng(77); c.lineWidth = 0.6;          // paper fibres
  for (let i = 0; i < 900; i++) {
    const x = r() * VW, y = r() * VH, a = r() * TAU, l = 6 + r() * 26;
    c.strokeStyle = `rgba(190,230,205,${0.012 + r() * 0.03})`;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + Math.cos(a) * l / 2 + (r() - 0.5) * 8, y + Math.sin(a) * l / 2 + (r() - 0.5) * 8, x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  c.lineWidth = 1;
  c.strokeStyle = 'rgba(240,233,214,.24)';
  c.strokeRect(18.5, 18.5, VW - 37, VH - 37);
  c.strokeStyle = 'rgba(240,233,214,.09)';
  c.strokeRect(23.5, 23.5, VW - 47, VH - 47);
  c.strokeStyle = 'rgba(240,233,214,.16)';
  c.beginPath();
  c.moveTo(ML - 30, TOP + 0.5);
  c.lineTo(VW - ML + 30, TOP + 0.5);
  c.moveTo(ML - 30, VH - BOT + 0.5);
  c.lineTo(VW - ML + 30, VH - BOT + 0.5);
  c.stroke();
}
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1); VW = innerWidth; VH = innerHeight;
  S = clamp(VW / 17, 46, 100);
  ML = Math.max(64, VW * 0.07);
  LIM = VW - ML + S * 0.12;
  MT = TOP + S * 1.05;
  PITCH = Math.round(S * 1.46);
  BH = VH + 2 * PITCH;
  for (const [c, w, h] of [[cv, VW, VH], [bk, VW, BH], [gnd, VW, VH], [fallCv, VW, VH]]) {
    c.width = Math.round(w * DPR);
    c.height = Math.round(h * DPR);
  }
  glow.width = Math.ceil(VW * DPR / 4); glow.height = Math.ceil(BH * DPR / 4);
  bx.setTransform(DPR, 0, 0, DPR, 0, 0); bx.lineCap = 'round'; bx.lineJoin = 'round';
  paintGround(); runners.length = 0; fall = null; reflowAll();
}
const ROMAN = n => {
  let s = '';
  [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].forEach(([v, t]) => { while (n >= v) { s += t; n -= v; } });
  return s;
};
function lastPlanted() { let k = entries.length; while (k > 0 && !entries[k - 1].planted) k--; return k; }
function trellis(c, cur) {                         // one wire per line, pinned at the margins, bent by what grows on it
  const lines = new Map();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]; if (!e.planted || e.kind === 2) continue;
    const y = baseY(e.line) - sy; if (y < -PITCH || y > VH + PITCH) continue;
    let a = lines.get(e.line); if (!a) lines.set(e.line, a = []); a.push(e.ox + e.adv * S * 0.5, baseY(e.line) + e.off * S - sy);
  }
  if (!lines.has(cur.line)) lines.set(cur.line, []);
  c.lineWidth = 0.8; c.font = 'italic 10px ' + FACE; c.textAlign = 'right';
  for (const [ln, a] of lines) {
    const y = baseY(ln) - sy, x0 = ML - 30, x1 = VW - ML + 30;
    c.strokeStyle = 'rgba(240,233,214,.2)'; c.beginPath(); c.moveTo(x0, y); let px = x0, py = y;
    for (let i = 0; i < a.length; i += 2) {
      const mx = (px + a[i]) / 2, my = (py + a[i + 1]) / 2;
      c.quadraticCurveTo(px, py, mx, my);
      px = a[i];
      py = a[i + 1];
    }
    const ex = Math.min(x1, px + S * 0.9);
    c.quadraticCurveTo(px, py, (px + ex) / 2, (py + y) / 2);
    c.quadraticCurveTo(ex, y, Math.max(ex, x1), y);
    c.stroke();
    c.beginPath(); c.moveTo(x0, y - 5); c.lineTo(x0, y + 5); c.moveTo(x1, y - 5); c.lineTo(x1, y + 5); c.stroke();
    c.fillStyle = 'rgba(240,233,214,.38)'; c.fillText(ROMAN(ln + 1) + '.', x0 - 7, y + 3);
  }
  c.textAlign = 'left';
}
function label(c, e, strong) {                     // a specimen label: the letter, its species, its age
  const x = e.ox + 3, y = baseY(e.line) + 0.6 * S - sy;
  c.globalAlpha = strong ? 0.9 : 0.34; c.fillStyle = c.strokeStyle = '#e9e2cf'; c.font = 'italic 10.5px ' + FACE; c.lineWidth = 0.7;
  c.fillText(`${e.ch} · ${e.src.name} · ${Math.floor(day - e.born)} d, ${e.settled ? STAGE_NAME[e.stage] : 'growing'}`, x + 7, y);
  c.beginPath();
  c.moveTo(x, y - 3);
  c.lineTo(x, y - 0.2 * S);
  c.stroke();
  c.beginPath();
  c.arc(x, y - 0.2 * S, 1.3, 0, TAU);
  c.fill();
  c.globalAlpha = 1;
}
function chrome(c) {                               // the little that is written on the plate itself
  const bone = '#e9e2cf', R = VW - ML + 30, L = ML - 30;
  c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillStyle = bone;
  c.globalAlpha = 0.92; c.font = '600 11px ' + FACE; c.letterSpacing = '5px'; c.fillText('MYCEL', L, 43); c.letterSpacing = '0px';
  c.globalAlpha = 0.55; c.font = 'italic 12.5px ' + FACE; c.fillText('a letter is a living thing: a key plants it, and it keeps growing', L + 84, 43);
  c.textAlign = 'right';
  c.font = '9.5px ' + FACE;
  c.letterSpacing = '2.5px';
  c.globalAlpha = 0.5;
  c.fillText('WRITN · TAB. III', R, 43);
  c.letterSpacing = '0px';
  // species, habit, climate
  const y = VH - BOT + 24; c.textAlign = 'left';
  c.globalAlpha = 0.5; c.font = '9.5px ' + FACE; c.letterSpacing = '2.5px'; c.fillText('SPECIES', L, y); c.letterSpacing = '0px';
  c.globalAlpha = 0.95;
  c.font = 'italic 16px ' + FACE;
  const nm = coming ? coming.src.name + ' …' : species.name;
  c.fillStyle = flash > 0.02 || coming ? '#9be8ba' : bone;
  c.fillText(nm, L + 70, y + 1);
  const sw = c.measureText(nm).width;
  c.fillStyle = bone;
  c.globalAlpha = 0.5; c.font = 'italic 11.5px ' + FACE; if (VW >= 1240) c.fillText(habit.words, L + 70 + sw + 14, y);
  const hot = Object.keys(C).filter(t => C[t] > 0.25).sort((a, b) => C[b] - C[a]).slice(0, 3).map(t => WEATHER[t]);
  c.fillText(`climate: ${hot.length ? hot.join(', ') : 'temperate'}   ·   time-lapse ×${LAPSE[lapse]}   ·   day ${Math.floor(day)}`, L, y + 20);
  c.textAlign = 'right'; c.globalAlpha = 0.4; c.font = 'italic 11px ' + FACE;
  c.fillText(VW >= 1000 ? 'type to plant · backspace withers · ← → species · ↑ ↓ time-lapse · tab index · esc compost · ctrl+s print' : '← → species · ↑ ↓ time-lapse · tab index · esc compost', R, y);
  if (VW >= 1240) c.fillText('the pointer is light · drop a font, or a photograph of a sign, to sow a species nobody has typed with', R, y + 20);
  else if (VW >= 760) c.fillText('the pointer is light · drop a font or a sign', R, y + 20);
  c.globalAlpha = 1; c.textAlign = 'left';
}
function draw(t, dt) {
  const c = ctx; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  c.drawImage(gnd, 0, 0, VW, VH);
  // the climate colours the air
  const tint = (rgb, a) => { if (a > 0.004) { c.fillStyle = `rgba(${rgb},${a.toFixed(3)})`; c.fillRect(0, 0, VW, VH); } };
  tint('255,150,40', 0.016 * C.warm);
  tint('60,150,255', 0.012 * C.cold);
  tint('110,40,160', 0.014 * C.dark);
  tint('255,40,20', 0.014 * C.loud);
  tint('40,120,255', 0.008 * C.liquid);
  if (ptr.on) {
    const R = S * 2.6, g = c.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, R);
    g.addColorStop(0, 'rgba(200,255,220,.11)');
    g.addColorStop(1, 'rgba(200,255,220,0)');
    c.fillStyle = g;
    c.fillRect(ptr.x - R, ptr.y - R, R * 2, R * 2);
  }
  c.save(); c.beginPath(); c.rect(0, TOP + 1, VW, VH - TOP - BOT - 1); c.clip();
  const cur = cursorBefore(lastPlanted()); trellis(c, cur);
  if (fall) {
    fall.t += dt;
    const a = 1 - fall.t / 1.1;
    if (a <= 0) fall = null;
    else { c.globalAlpha = a * a; c.drawImage(fallCv, 0, 70 * fall.t * fall.t, VW, VH); c.globalAlpha = 1; }
  }
  const oy = Math.round((bakeY - sy) * DPR) / DPR;
  gx.globalCompositeOperation = 'copy'; gx.drawImage(bk, 0, 0, glow.width, glow.height);      // a soft bloom under the drawn line
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = 0.32;
  c.drawImage(glow, 0, oy, VW, BH);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.drawImage(bk, 0, oy, VW, BH);
  withering(c, dt);
  // living tips
  c.fillStyle = '#eafff2';
  for (const e of growing) if (e.str) for (const s of e.str) if (s.on && !s.done && s.last) {
    const x = e.ox + s.last.x * S, y = e.oy + s.last.y * S - sy;
    c.globalAlpha = 0.22;
    c.beginPath();
    c.arc(x, y, 5, 0, TAU);
    c.fill();
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(x, y, 1.7, 0, TAU);
    c.fill();
  }
  for (const r of runners) { c.beginPath(); c.arc(r.x, r.y - sy, 1.2, 0, TAU); c.fill(); }
  // where the next seed will fall
  const cx = cur.x, cy = baseY(cur.line) + cur.off * S - sy, pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
  c.strokeStyle = '#9be8ba';
  c.lineWidth = 1;
  c.globalAlpha = 0.35 + 0.5 * pulse;
  c.beginPath();
  c.arc(cx + 4, cy, 2.4 + pulse * 1.4, 0, TAU);
  c.stroke();
  c.globalAlpha = 1;
  // specimen labels
  let newest = null; for (let i = plantIdx - 1; i >= 0 && !newest; i--) if (entries[i].kind === 0 && entries[i].m) newest = entries[i];
  let lastX = -1e9, lastL = -1;
  for (let i = 0; i < plantIdx; i++) {
    const e = entries[i];
    if (e.kind !== 0 || !e.m || e === newest || e === hover || !(e.lab || panelOn)) continue;
    if (e.line === lastL && e.ox - lastX < 320) continue;
    if ([newest, hover].some(o => o && o.line === e.line && Math.abs(o.ox - e.ox) < 260)) continue;
    const y = baseY(e.line) - sy;
    if (y < 0 || y > VH) continue;
    lastX = e.ox;
    lastL = e.line;
    label(c, e, false);
  }
  if (newest && newest !== hover) label(c, newest, !hover); if (hover && hover.m) label(c, hover, true);
  c.restore();
  if (sy > 1) {
    const g = c.createLinearGradient(0, TOP, 0, TOP + 46);
    g.addColorStop(0, GROUND);
    g.addColorStop(1, 'rgba(5,13,10,0)');
    c.fillStyle = g;
    c.fillRect(26, TOP + 1, VW - 52, 46);
  }
  chrome(c);
}

/* ---------- the loop ---------- */
function frame(now) {
  const t = now / 1000, dt = Math.min(0.05, last ? t - last : 0.016); last = t;
  const st = cxn.update(dt); climate(st, dt);
  const lk = LAPSE[lapse], rate = lk * (0.75 + 1.7 * st.tempo) * (1 + 1.2 * C.grow);      // typing speed is the growth rate
  day += dt * lk; flash *= Math.pow(0.3, dt);
  if (coming) warmSpecies();
  planter(now);
  for (const e of growing) growStep(e, dt * rate * e.vig);
  linkUp();
  for (let i = runners.length - 1; i >= 0; i--) if (!stepRunner(runners[i], dt * rate)) runners.splice(i, 1);
  reveal(dt * rate); stages(); weather(dt); phototropism(dt);
  // the passage outgrows the plate: it scrolls, and the top composts
  const c = cursorBefore(lastPlanted()), tgt = Math.ceil(Math.max(0, baseY(c.line) + 0.62 * S - (VH - BOT)) / PITCH) * PITCH;      // a whole line at a time
  sy += (tgt - sy) * (1 - Math.exp(-dt * 4)); if (Math.abs(tgt - sy) < 0.4) sy = tgt;
  anchor(); bakeStep(); draw(t, dt);
  requestAnimationFrame(frame);
}

/* ---------- hands ---------- */
let demoBreaks = 0, lastKey = -1e9, simT = 0;
const SHOW = ['Cooper Black', 'Kuber cursive', 'Old English Text MT', 'Georgia', 'Impact', 'Segoe Script'];
const kb = W.input({
  onInsert(ch) {
    const now = performance.now();
    // pasted or preset text: time passes as if it were typed
    if (now - lastKey < 4) {
      simT += 0.11;
      cxn.key(ch, simT);
      climate(cxn.update(0.11), 0.11);
    }
    else { simT = Math.max(simT + 0.02, now / 1000); cxn.key(ch, simT); }
    lastKey = now; entries.push(newEntry(ch));
    if (/[\s.,;:!?]/.test(ch)) wordDone();
    // the demo changes species as it goes
    if (kb.playing && ch === '\n' && ++demoBreaks % 2 === 0) {
      const l = allSpecies(), s = l.find(x => x.name === SHOW[(demoBreaks / 2 - 1) % SHOW.length]);
      if (s) setSpecies(s);
    }
  },
  onDelete() {
    cxn.erase();
    const e = entries.pop();
    if (!e) return;
    if (plantIdx > entries.length) plantIdx = entries.length;
    if (e.kind === 0 && e.m && e.planted) wither(e);
  },
  onClear() { compost(); cxn.reset(); },
  onKey(ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      cv.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'mycel-plate-' + Date.now() + '.png'; a.click(); });
      return false;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    switch (ev.key) {
      case 'Tab': ev.preventDefault(); panelOn = !panelOn; document.getElementById('index').hidden = !panelOn; return false;
      case 'ArrowLeft': stepSpecies(-1); ev.preventDefault(); return false;
      case 'ArrowRight': stepSpecies(1); ev.preventDefault(); return false;
      case 'ArrowUp': lapse = Math.min(LAPSE.length - 1, lapse + 1); ev.preventDefault(); return false;
      case 'ArrowDown': lapse = Math.max(0, lapse - 1); ev.preventDefault(); return false;
      case 'Escape': kb.clear(); return false;
    }
  }
});
addEventListener('pointermove', e => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; });
addEventListener('pointerout', e => { if (!e.relatedTarget) ptr.on = false; });      // the light has left the plate
addEventListener('resize', resize);

/* ---------- the index (Tab): choose, cross, graft, sow or draw a species ---------- */
function fillPanel() {
  const box = document.getElementById('species'); box.textContent = '';
  for (const s of allSpecies()) {
    const d = document.createElement('div');
    d.textContent = s.name;
    if (s === species) d.className = 'on';
    d.onclick = () => setSpecies(s);
    box.appendChild(d);
  }
  const on = box.querySelector('.on'); if (on && panelOn) on.scrollIntoView({ block: 'nearest' });
  const st = habit.style, f = v => v.toFixed(3).replace(/^0/, '');
  document.getElementById('measure').textContent = `weight ${f(st.weight)} · contrast ${f(st.contrast)} · serif ${f(st.serif)} · slant ${f(st.slant)} · curve ${st.curve.toFixed(1)}`;
}
const other = () => { const l = W.sources().filter(s => s !== species); return l[(Math.random() * l.length) | 0]; };
document.getElementById('cross').onclick = () => { const s = W.breed(species, other()); made.push(s); setSpecies(s); };
document.getElementById('chimera').onclick = () => { const s = W.mix(species, other(), 0.5); made.push(s); setSpecies(s); };
const drop = W.dropTarget(src => { if (src) setSpecies(src); }, () => new Promise(res => {
  const box = document.getElementById('ask'), inp = document.getElementById('askIn'); box.hidden = false; inp.value = ''; inp.focus();
  inp.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { box.hidden = true; inp.blur(); res(e.key === 'Enter' ? inp.value : null); } };
}));
document.getElementById('sow').onclick = () => drop.pick();
document.getElementById('pad').onclick = () => W.drawPad(src => setSpecies(src));

/* ---------- begin ---------- */
{
  const l = allSpecies(), want = (PRM.get('src') || '').toLowerCase();
  species = (want && (l.find(s => s.name.toLowerCase() === want) || l.find(s => s.name.toLowerCase().includes(want)))) || l.find(s => s.name === 'Georgia') || l[0];
  habit = habitOf(species);
}
resize(); bakeY = -PITCH; fillPanel();
requestAnimationFrame(frame);
kb.demo(['Every font you’ve ever used is a box.\n', 'Here a letter is planted, and it grows.\n', 'warm sun, honey, bloom... ', 'cold frost, frozen glass.\n', 'THUNDER! RAGE! ', 'hush, moss and mist, the slow moon.\n',
  'rain melts, tears drip. ash, grave, shadow.\n', 'roots climb, vines spread: a wild garden!\n'], { cps: 9, hold: 700, keep: true });
})();
