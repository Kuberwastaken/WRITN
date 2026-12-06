/* DUCTUS · page.js
   The sheet. Layout with no baseline grid, the queue of letters the pen still owes, context turned
   into an instrument and a manner, un-writing, the palimpsest, the study of a new lettering, the
   diagram layer and the margins.

   Canvases, bottom to top:  paper (static) · ghost (what has sunk into the paper) · ink (finished,
   persistent) · wet (bleed still spreading under letters that have just landed) · live (the letter
   being written, ink being retracted) · dia (the whole page's ductus, levels 2 and 3) · fx (pen,
   targets, seismograph, the study; redrawn every frame). Only the letter in hand is simulated and
   redrawn each frame; everything finished is drawn once. */
(function () {
'use strict';
const W = window.WRITN, D = window.DUCTUS, clamp = W.clamp, lerp = W.lerp;
const $ = id => document.getElementById(id);
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const RED = '#cf2f1c', INK = '23,20,26', PAPER = D.PAPER.join(','), GHOST_RGB = [128, 98, 62], GHOST_A = 0.15, STUDY_T = 1.8;
const UI = '"Cascadia Mono", Consolas, "Courier New", monospace';
const wander = W.noise(31);
const cvs = {}, c = {};
for (const id of ['paper', 'ghost', 'ink', 'wet', 'live', 'dia', 'fx']) { cvs[id] = $(id); c[id] = cvs[id].getContext('2d'); }

/* ---------- the sheet's measurements ---------- */
const geo = {};
function measure() {
  const w = innerWidth, h = innerHeight, dpr = window.devicePixelRatio || 1;
  geo.W = w; geo.H = h; geo.dpr = dpr;
  geo.margin = w < 640 ? 0 : clamp(w * 0.108, 108, 160);
  geo.base = clamp(Math.min((w - geo.margin) / 15.5, h / 7.8), 14, 150);      // px per em: a sentence spans the window
  geo.k = geo.base / 72;
  geo.rule = geo.margin; geo.left = geo.margin + Math.max(14, geo.base * 0.4); geo.right = w - Math.max(22, w * 0.04);
  geo.top = Math.max(40, h * 0.085) + geo.base * 0.85; geo.bottom = h - 72;
  for (const id in cvs) { cvs[id].width = Math.round(w * dpr); cvs[id].height = Math.round(h * dpr); c[id].setTransform(dpr, 0, 0, dpr, 0, 0); }
  D.paper(c.paper, geo);
  const rs = document.documentElement.style; rs.setProperty('--mw', Math.max(60, geo.margin - 30) + 'px'); rs.setProperty('--left', geo.left + 'px');
  document.body.classList.toggle('narrow', w < 640);
}

/* ---------- state ---------- */
let src = null, style = null, srcNorm = 1, cursive = 0;
const letters = [];        // one per character of the passage, in order
let queue = [];            // letters the pen still owes, by index
let run = null;            // the letter being performed
const pen = D.Pen();
let live = [];             // inks being written
let drying = [];           // finished inks whose bleed is still spreading
let fading = [];           // inks being un-written
const dirty = [], sinks = [], ghostQueue = [], fades = [];
let cursor = null, level = 1, forced = null, instant = false, diaDirty = true, liveDirty = false, wetDirty = false, wetTick = 0;
let now = 0, cps = 0, lastKeyT = 0, fixes = 0, blot = null, lastInk = null, folio = 1, shownW = { pen: 1 }, study = null, pickMode = 'write';
const lastVar = new Map();
const cxt = W.context(), st = cxt.state;

function resetCursor() {
  cursor = { x: geo.left, x0: geo.left, y0: geo.top, slope: -0.008, seed: Math.random() * 99, size: 1, lineMax: 1, lineNo: 0, lineStart: 0 };
  pen.x = pen.tx = geo.left; pen.y = pen.ty = geo.top - geo.base * 0.3; pen.vx = pen.vy = pen.p = 0; pen.load = 1;
}
/* No ruled baseline: each line has its own drift, climb and wander. */
const baseline = x => cursor.y0 + cursor.slope * (x - cursor.x0) + geo.base * 0.07 * wander((x - cursor.x0) / (geo.base * 4.2), cursor.seed);

/* ---------- context -> instrument and manner ---------- */
const isWordCh = j => j >= 0 && j < letters.length && /[A-Za-z'’]/.test(letters[j].ch);
/* The word a letter belongs to (punctuation takes the manner of the word it follows). */
function wordOf(i) {
  const own = isWordCh(i);
  if (!own) { i--; while (i >= 0 && /[!?.,;:]/.test(letters[i].ch)) i--; if (!isWordCh(i)) return null; }
  let a = i, b = i; while (isWordCh(a - 1)) a--; while (isWordCh(b + 1)) b++;
  let text = '', tail = ''; for (let j = a; j <= b; j++) text += letters[j].ch === '’' ? "'" : letters[j].ch;
  for (let e = b + 1; e < letters.length && /[!?]/.test(letters[e].ch); e++) tail += letters[e].ch;
  return { a, b, own, text, info: W.wordInfo(text + tail) };
}
function toolWeights(L, w) {
  if (forced) return { [forced]: 1 };
  const t = L.ctx.tags, info = w ? w.info : null, has = tag => info && info.tags.includes(tag) ? 1 : 0, sh = info ? info.shout : 0;
  const own = { brush: Math.max(sh >= 0.7 ? 1 : sh * 0.9, has('loud'), has('heavy') * 0.7), pencil: Math.max(has('quiet'), has('cold') * 0.5), wet: has('liquid'), scratch: Math.max(has('sharp'), has('dark') * 0.6) };
  const past = { brush: Math.max(t.loud * 0.6, t.heavy * 0.4), pencil: Math.max(t.quiet * 0.6, t.cold * 0.3), wet: t.liquid * 0.6, scratch: Math.max(t.sharp * 0.55, t.dark * 0.35, L.ctx.fixes * 0.6) };   // what earlier words leave behind
  const strong = Math.max(own.brush, own.pencil, own.wet, own.scratch) > 0.65 ? 0.15 : 1;      // a word's own meaning outranks what lingers
  const out = {}; let sum = 0;
  for (const k in own) { out[k] = Math.max(own[k], past[k] * strong); sum += out[k]; }
  if (sum > 1) for (const k in out) out[k] /= sum;
  out.pen = Math.max(0, 1 - sum);
  return out;
}
/* Words the pen acts out. */
const ENACT = { rise: 'up rise rises rising climb climbs climbing lift higher above', fall: 'down fall falls falling sink sinks sinking drop below under', shake: 'shake shakes shaking tremble trembling shiver nervous quake afraid', round: 'round around loop circle spin roll' };
const ENACT_OF = new Map(); for (const k in ENACT) for (const w of ENACT[k].split(' ')) ENACT_OF.set(w, k);
function mannerOf(L) {
  const w = wordOf(L.i), enact = w && w.own ? ENACT_OF.get(w.text.toLowerCase()) || (w.info.tags.includes('fast') ? 'fast' : null) : null;
  return { wt: toolWeights(L, w), enact, a: w ? w.a : L.i, b: w ? w.b : L.i };
}
function mannerDiffers(m, n) {
  if (m.enact !== n.enact || (m.enact && (m.a !== n.a || m.b !== n.b))) return true;
  let d = 0; for (const k of D.TOOL_NAMES) d += Math.abs((m.wt[k] || 0) - (n.wt[k] || 0));
  return d > 0.6;
}
function snapshot() {
  return { hurry: clamp(smooth(3.5, 18, cps) * 0.85 + st.tags.fast * 0.4 - st.tags.quiet * 0.3, 0, 1), tags: Object.assign({}, st.tags), warmth: st.warmth, energy: st.energy, fixes };
}

/* ---------- layout ---------- */
function layout(L, canWrap) {
  L.pre = Object.assign({}, cursor); L.plan = null;
  if (L.ch === '\n') { L.kind = 'nl'; L.lineNo = cursor.lineNo; newLine(L.i + 1); return; }
  const r = W.rng(L.seed), h = L.ctx.hurry;
  L.style = style;
  const nv = src.variants(L.ch); L.g = src.glyph(L.ch, nv > 1 ? L.variant % nv : 0);
  L.kind = L.g.empty ? 'space' : 'ink';
  // size follows emphasis, eased along the line so that neighbours agree
  const tw = toolWeights(L, wordOf(L.i)); let want = 0; for (const n of D.TOOL_NAMES) want += (tw[n] || 0) * D.TOOLS[n].size;
  L.want = want; cursor.size += (want * (1 + 0.1 * L.ctx.energy) - cursor.size) * (want > 1.2 ? 0.8 : 0.5);
  L.S = geo.base * srcNorm * cursor.size * (1 + 0.07 * (r() - 0.5));
  L.sx = 1 + 0.14 * h + 0.08 * (r() - 0.5); L.sy = 1 - 0.07 * h + 0.08 * (r() - 0.5);
  L.shear = Math.tan(0.25 * h + 0.07 * (r() - 0.5));                         // the hurried hand leans
  L.rot = 0.05 * (r() - 0.5); L.warp = 0.01 + 0.014 * h + 0.01 * r();
  const adv = L.kind === 'space' ? Math.max(L.g.adv, 0.26) * (1 + 0.3 * h + 0.3 * (r() - 0.5)) * L.S : L.g.adv * (0.95 + 0.08 * h + 0.05 * (r() - 0.5)) * L.S * L.sx;
  if (canWrap && L.kind === 'ink' && cursor.x + adv > geo.right) { wrap(L); return layout(L, false); }
  L.x = cursor.x; L.y = baseline(cursor.x) + L.S * 0.05 * (r() - 0.5); L.lineNo = cursor.lineNo; L.adv = adv;
  cursor.x += adv; cursor.lineMax = Math.max(cursor.lineMax, cursor.size);
}
/* The margin is reached mid-word: the word is taken back and written again on a new line. */
function wrap(L) {
  cursor = Object.assign({}, L.pre);
  let ws = L.i; while (ws > cursor.lineStart && letters[ws - 1].kind === 'ink') ws--;
  if (ws <= cursor.lineStart || L.i - ws > 16) { newLine(L.i); return; }
  cursor = Object.assign({}, letters[ws].pre); newLine(ws);
  for (let j = ws; j < L.i; j++) { layout(letters[j], false); requeue(letters[j]); }
  diaDirty = true;
}
function newLine(startIdx) {
  const gap = geo.base * srcNorm * 1.22 * (cursor.lineMax + cursor.size) / 2, R = Math.random;
  let y = cursor.y0 + gap, full = false;
  if (y + geo.base * 0.3 > geo.bottom) { y = geo.top + geo.base * 0.12 * (R() - 0.5); folio++; full = true; }
  const x0 = geo.left + geo.base * 0.45 * R();
  cursor = { x: x0, x0, y0: y, slope: (R() - 0.5) * 0.026 - st.warmth * 0.018 - 0.004, seed: R() * 99, size: cursor.size, lineMax: cursor.size, lineNo: cursor.lineNo + 1, lineStart: startIdx };
  // the sheet is full: everything on it sinks into the paper, and writing begins again over it
  if (full) for (let j = 0; j < startIdx; j++) if (!letters[j].sunk) sink(letters[j]);
}
function relayout(fromTop) {
  const f = letters.findIndex(L => !L.sunk);
  if (fromTop) resetCursor();
  if (f < 0) return;
  if (fromTop) cursor.lineStart = f; else cursor = Object.assign({}, letters[f].pre);
  for (let j = f; j < letters.length; j++) { const L = letters[j]; if (L.sunk) continue; layout(L, true); requeue(L); }
  diaDirty = true;
}

/* ---------- ink bookkeeping ---------- */
function bake(ink) { if (ink.baked || ink.gone) return; D.drawInk(c.ink, ink, { age: 9 }); ink.baked = true; }
function unbake(ink) { if (!ink.baked) return; ink.baked = false; dirty.push(D.inkBox(ink)); const i = drying.indexOf(ink); if (i >= 0) { drying.splice(i, 1); wetDirty = true; } }
const unlive = ink => { const i = live.indexOf(ink); if (i >= 0) live.splice(i, 1); liveDirty = true; };
/* Repaint the dry ink under a region whose owner has just been lifted off the canvas. */
function repair() {
  if (!dirty.length) return;
  let rects = dirty.splice(0);
  if (rects.length > 3) rects = [rects.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }))];
  const g = c.ink, q = geo.dpr;
  for (const b of rects) {
    if (b.x1 <= b.x0) continue;
    const x = Math.floor(b.x0 * q) / q, y = Math.floor(b.y0 * q) / q, w = Math.ceil(b.x1 * q) / q - x, h = Math.ceil(b.y1 * q) / q - y;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.clearRect(x, y, w, h);
    for (const L of letters) for (const ink of [L.ink, L.old]) {
      if (!ink || !ink.baked) continue; const t = ink.tr;
      if (t.x1 + 8 > b.x0 && t.x0 - 8 < b.x1 && t.y1 + 8 > b.y0 && t.y0 - 8 < b.y1) D.drawInk(g, ink, drying.includes(ink) ? { part: 'body' } : { age: 9 });
    }
    g.restore();
  }
}
/* Un-write: the ink goes back the way it came. */
function retract(ink, dur, follow) { unbake(ink); unlive(ink); ink.gone = true; fading.push({ ink, t0: now, dur, n0: ink.tr.n, follow }); }
/* Sink into the paper: a letter stops being text and becomes part of the sheet. */
function sink(M) {
  M.sunk = true; M.state = 'sunk';
  const qi = queue.indexOf(M); if (qi >= 0) queue.splice(qi, 1);
  if (run && run.L === M) abortRun();
  for (const ink of [M.ink, M.old]) if (ink && ink.tr.n) sinks.push(ink);
  M.ink = M.old = null; M.plan = null; diaDirty = true;
}
function processSinks() {
  if (ghostQueue.length) for (const ink of ghostQueue.splice(0, 24)) D.drawInk(c.ghost, ink, { alpha: GHOST_A, rgb: GHOST_RGB, age: 9 });
  if (!sinks.length) return;
  const list = sinks.splice(0), q = geo.dpr; let b = null;
  for (const ink of list) { unlive(ink); ink.gone = false; bake(ink); const k = D.inkBox(ink); b = b ? { x0: Math.min(b.x0, k.x0), y0: Math.min(b.y0, k.y0), x1: Math.max(b.x1, k.x1), y1: Math.max(b.y1, k.y1) } : k; }
  const x = Math.max(0, Math.floor(b.x0 * q)), y = Math.max(0, Math.floor(b.y0 * q)), w = Math.min(cvs.ink.width, Math.ceil(b.x1 * q)) - x, h = Math.min(cvs.ink.height, Math.ceil(b.y1 * q)) - y;
  if (w > 0 && h > 0 && !instant) {            // the dry ink there is lifted as a picture and left to fade
    const s = document.createElement('canvas'); s.width = w; s.height = h; s.getContext('2d').drawImage(cvs.ink, x, y, w, h, 0, 0, w, h);
    fades.push({ cv: s, x: x / q, y: y / q, w: w / q, h: h / q, t0: now });
  }
  // what was already in the paper there recedes further, so the palimpsest never grows without bound
  const g = c.ghost; g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,0.62)'; g.fillRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8); g.restore();
  for (const ink of list) { unbake(ink); ink.gone = true; ghostQueue.push(ink); }
}

/* ---------- the queue ---------- */
function abortRun() { if (!run) return; run.dead = true; const L = run.L; L.state = 'done'; L.ink.t1 = now; L.exit = null; run = null; pen.p = 0; }
/* A letter must be written again (new lettering, new place, new manner). Its present ink stays on
   the page until the pen comes back to it, then retracts as the new one is written. */
function requeue(M) {
  if (M.sunk || M.kind !== 'ink') return;
  if (run && run.L === M) abortRun();
  if (M.state === 'queued') return;
  if (M.old) retract(M.old, 0.12, false);
  M.old = M.ink; M.ink = null;
  if (M.old) { unlive(M.old); bake(M.old); }
  M.state = 'queued'; queue.push(M); queue.sort((a, b) => a.i - b.i);
}
function begin(L) {
  if (L.kind !== 'ink') { L.state = 'done'; pen.load = 1; return false; }      // a space: the brush goes back to the well
  if (pen.load < 0.3) pen.load = 1;
  const m = L.manner = mannerOf(L), tool = D.blendTool(m.wt), r = W.rng(L.seed ^ 0x9e37);
  const h = m.enact === 'fast' ? 0.8 : clamp(L.ctx.hurry + (instant ? 0 : Math.min(0.1, queue.length * 0.02)), 0, 1), lag = L.S * lerp(0.017, 0.043, h) * (0.85 + 0.35 * r());
  L.force = tool.force * (0.92 + 0.16 * r());
  L.dyn = { h, lag, zeta: lerp(0.92, 0.5, h) * (0.9 + 0.2 * r()), cslow: lerp(0.8, 0.3, h), tol: lag * 1.3, taper: L.S * lerp(0.035, 0.07, h),
    hold: 1 - smooth(0.3, 0.8, h), drag: h > 0.55 ? (h - 0.55) * 0.9 : 0, hot: h * 0.7, trem: L.S * (0.0035 + 0.004 * r()), emit: clamp(0.85 * geo.k, 0.45, 1.5), minW: 0.1, dt: Math.min(0.9, 0.28 * lag) };
  const o = { outline: (m.wt.pencil || 0) > 0.55 && L.style.weight > 0.045, skipMinor: r() < h * 1.2 - 0.25, relax: Math.round(h * 3) };
  // enactment: the word's meaning bends the performance itself
  if (m.enact === 'shake') { L.dyn.trem *= 9; L.dyn.zeta *= 0.6; }
  if (m.enact === 'fast') o.bend = (x, y) => [x - y * 0.26, y];               // run, rush, quick: flung forward
  if (m.enact === 'rise' || m.enact === 'fall') { const dir = m.enact === 'rise' ? -1 : 1, step = Math.min(0.15, 0.6 / (m.b - m.a + 1)), dy = dir * step * (L.i - m.a + 0.4); o.bend = (x, y) => [x, y + dy + dir * step * 1.4 * x]; }
  L.plan = D.buildPlan(L, o);
  if (m.enact === 'round' && L.i === m.b && m.b > m.a && letters[m.a].lineNo === L.lineNo) L.plan.segs.push(ring(letters[m.a], L));
  L.ink = { tr: new D.Trace(), tool, drops: [], blot: null, seed: L.seed & 0xffff, k: L.S / 72, baked: false, gone: false, t1: 0 };
  L.joinR = L.style.weight * 0.42 * L.S; L.state = 'writing'; live.push(L.ink); shownW = m.wt; diaDirty = true;
  // does the pen stay on the paper on its way in? script-like letterings, and hurry, say yes
  let join = 0; const P = letters[L.i - 1];
  if (P && P.kind === 'ink' && P.exit && P.lineNo === L.lineNo && /[A-Za-z]/.test(P.ch) && /[a-z]/.test(L.ch) && !o.outline && tool.dry < 0.6 && Math.hypot(pen.x - P.exit[0], pen.y - P.exit[1]) < L.S * 0.5) {
    const j = cursive * 0.95 + h * 0.5 - 0.2 + 0.15 * r(); if (j > 0.35) join = lerp(0.3, 0.52, clamp(j, 0, 1));
  }
  run = D.startLetter(pen, L, join);
  if (L.old) { unbake(L.old); L.old.gone = true; fading.push({ ink: L.old, sync: run, n0: L.old.tr.n }); L.old = null; }
  return true;
}
/* "round": once the word is down, the pen circles it. */
function ring(A, L) {
  const S = L.S, x0 = A.x - 0.1 * S, x1 = L.x + L.adv + 0.1 * S, cx = (x0 + x1) / 2, cy = (A.y + L.y) / 2 - 0.27 * S, rx = (x1 - x0) / 2 + 0.12 * S, ry = 0.62 * S, n = Math.ceil((rx + ry) * 3.6 / 1.5), pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n * 1.13, a = 0.45 - t * Math.PI * 2, g = 1 + 0.07 * t; pts.push([cx + rx * g * Math.cos(a), cy + ry * g * Math.sin(a), L.style.weight * 0.6 * S]); }
  return D.seg(pts, false, false, S);
}
function finish(L) {
  L.state = 'done'; L.ink.t1 = now; L.exit = [pen.x, pen.y]; lastInk = L; run = null;
  const t = L.ink.tool;
  if (L.ch === '!' && t.spat > 0.05) {          // the full stop of a shout is a blow: ink flies
    const r = W.rng(L.seed ^ 77), n = Math.round(t.spat * (5 + 17 * r()));
    for (let i = 0; i < n; i++) { const a = 0.55 + r.gauss() * 1.15, d = L.S * (0.1 + 0.95 * r() * r()) * (0.5 + 0.6 * t.spat); L.ink.drops.push({ x: pen.x + Math.cos(a) * d, y: pen.y + Math.sin(a) * d, r: L.S * (0.006 + 0.03 * Math.pow(r(), 3)) * (0.6 + 0.6 * t.spat), a, e: 1 + 1.5 * d / L.S }); }
  }
}
/* How much writing time (pixels of target travel) passes per second: quicker the more letters are owed. */
function tempoPx() { const L = run ? run.L : queue[0], n = queue.length; return L ? (L.S || geo.base) * (8.5 + 5 * L.ctx.hurry) * Math.min(16, 1 + 0.65 * n + (n > 12 ? n * 0.1 : 0)) : 0; }
function simulate(dt) {
  let budget = instant ? 1e12 : tempoPx() * dt, guard = 0;
  while (budget > 0 && guard++ < 2e6) {
    if (!run) { if (study && !study.applied) break; const L = queue.shift(); if (!L) break; if (!begin(L)) continue; }
    const h = Math.min(budget, run.L.dyn.dt); D.step(pen, run, h); budget -= h;
    if (run.done) finish(run.L);
  }
  if (!run) { const k = Math.pow(0.002, dt); pen.vx *= k; pen.vy *= k; pen.x += pen.vx * dt * 60; pen.y += pen.vy * dt * 60; if (!blot) pen.p *= k; }
}
/* Perform everything owed at once (a resize, or text given in the URL). */
function instantRun() {
  instant = true; simulate(0); instant = false;
  for (const ink of live) bake(ink); live = []; liveDirty = true; diaDirty = true;   // no bleed to wait for: drawn dry
}

/* ---------- typing ---------- */
function onInsert(ch) {
  const t = performance.now() / 1000, gap = t - lastKeyT;
  if (lastKeyT && gap < 0.004) cxt.update(0.11);                             // pasted or preset text: pretend an even 9 keys a second
  else if (lastKeyT) cps = lerp(cps, 1 / clamp(gap, 0.04, 2), gap > 1.2 ? 1 : 0.4);
  lastKeyT = t; cxt.key(ch); endBlot();
  const L = { i: letters.length, ch, seed: (Math.random() * 0x7fffffff) | 0, state: 'queued', ink: null, old: null, sunk: false, variant: (lastVar.get(ch) || 0) + 1, ctx: snapshot() };
  lastVar.set(ch, L.variant); letters.push(L);
  layout(L, true); queue.push(L); seis.mark = ch === ' ' ? '·' : ch === '\n' ? '¶' : ch;
  restyle(L.i, /[\s.,;:!?]/.test(ch));
  if (study && !study.applied) study.cut = true;
}
/* What a word means is only known as it is typed (a second capital makes a shout) or once it is
   finished. If that changes the size the word should have, it is laid out again from its first
   letter; letters already written in another manner are owed again. */
function restyle(i, ended) {
  const w = wordOf(i); if (!w) return;
  const A = letters[w.a]; let want = 0; const tw = toolWeights(A, w); for (const n of D.TOOL_NAMES) want += (tw[n] || 0) * D.TOOLS[n].size;
  if (!A.sunk && A.want !== undefined && Math.abs(want - A.want) > 0.14 && A.lineNo === letters[letters.length - 1].lineNo) {
    cursor = Object.assign({}, A.pre);
    for (let j = w.a; j < letters.length; j++) { layout(letters[j], true); requeue(letters[j]); }
    diaDirty = true;
  } else if (ended) for (let j = w.a; j <= w.b; j++) { const L = letters[j]; if (!L.sunk && L.kind === 'ink' && L.state !== 'queued' && L.manner && mannerDiffers(L.manner, mannerOf(L))) requeue(L); }
}
function onDelete() {
  cxt.erase(); fixes = Math.min(1, fixes + 0.22); endBlot(); lastKeyT = performance.now() / 1000;
  const L = letters.pop(); if (!L) return;
  cursor = L.pre; seis.mark = '←';
  const qi = queue.indexOf(L); if (qi >= 0) queue.splice(qi, 1);
  if (run && run.L === L) abortRun();
  if (L.old) retract(L.old, 0.1, false);
  if (L.ink) retract(L.ink, clamp(L.ink.tr.n / 900, 0.09, 0.22), true);
  if (lastInk === L) lastInk = null;
  diaDirty = true;
}
function onClear() {
  const any = letters.some(L => L.ink || L.old) || ghostQueue.length;
  endBlot(); if (run) abortRun();
  for (const L of letters) if (!L.sunk) sink(L);
  if (!any) { c.ghost.clearRect(0, 0, geo.W, geo.H); folio = 1; }           // clearing an empty page wipes the palimpsest too
  letters.length = 0; queue = []; lastInk = null; cxt.reset(); resetCursor(); diaDirty = true;
}

/* ---------- a pause leaves a resting blot ---------- */
function restBlot() {
  if (blot) { blot.b.r = blot.b.R * (1 - Math.exp(-(now - blot.t0) / 0.8)); pen.p = 0.5; if (now - blot.t0 > 3) endBlot(); return; }
  const L = lastInk; if (run || queue.length || study || !L || !L.ink || L.blotted || !L.exit || st.pause < 0.85) return;
  if (Math.hypot(pen.x - L.exit[0], pen.y - L.exit[1]) > L.S * 0.3) return;
  const t = L.ink.tool, r = W.rng(L.seed ^ 5);
  L.blotted = true; L.ink.blot = { x: pen.x, y: pen.y, r: 0, R: L.S * (0.014 + 0.05 * t.wet + 0.018 * t.dry) * (0.75 + 0.6 * r()), seed: r() * 100 };
  blot = { ink: L.ink, b: L.ink.blot, t0: now };
}
function endBlot() { if (!blot) return; if (blot.ink.baked) D.drawBlot(c.ink, blot.b, blot.ink.tool, blot.ink.tool.rgb, blot.ink.tool.alpha); blot = null; liveDirty = true; }

/* ---------- pointing it at other lettering ---------- */
function setSource(s) {
  now = performance.now() / 1000;
  const text = Array.from(new Set(letters.filter(L => L.kind === 'ink' && !L.sunk).map(L => L.ch)));
  const spec = []; for (const ch of text) if (/[A-Za-z]/.test(ch) && spec.length < 3) spec.push(ch);
  for (const ch of 'Ragekns') if (spec.length < 7 && !spec.includes(ch) && s.has(ch)) spec.push(ch);
  study = { src: s, t0: now, chars: spec, warm: Array.from(new Set(Array.from('nHoesagvRtdlbxk' + s.name).concat(spec, text))).filter(ch => ch.trim()), plans: null, applied: false, t1: 0, cut: false };
}
function adopt(s) {
  src = s; style = Object.assign({}, s.style); style.nib = D.nibAxis(s);
  srcNorm = clamp(Math.pow(0.5 / (style.xHeight || 0.5), 0.7), 0.72, 1.3);
  cursive = s.kind === 'hand' ? 1 : smooth(0.07, 0.16, Math.abs(style.slant)) * (style.serif < 0.9 ? 1 : 0.4);
  const all = W.sources(), i = all.indexOf(s), deg = v => Math.round(v * 180 / Math.PI) + '°', f = v => v.toFixed(3).replace(/^0/, '');
  $('m-src').textContent = s.name; $('m-idx').textContent = i >= 0 ? String(i + 1).padStart(2, '0') + '/' + all.length : s.kind;
  $('m-weight').textContent = f(style.weight); $('m-contrast').textContent = f(style.contrast); $('m-axis').textContent = deg(style.nib); $('m-slant').textContent = deg(style.slant); $('m-taper').textContent = style.taper.toFixed(2);
  $('nib-axis').setAttribute('transform', `rotate(${style.nib * 180 / Math.PI})`); $('nib-edge').setAttribute('transform', `rotate(${style.nib * 180 / Math.PI + 90})`);
  for (const a of $('srcs').children) a.classList.toggle('on', a._src === s);
}
function tickStudy() {
  if (!study) return;
  const t0 = performance.now(), s = study.src;
  while (study.warm.length && performance.now() - t0 < 7) { const g = s.glyph(study.warm.pop()); if (!g.empty) { g.strokes; g.contours; } }   // read the letters a few per frame
  const t = now - study.t0;
  if (!study.applied && !study.warm.length && (t > STUDY_T || (study.cut && t > 0.55))) { adopt(s); study.applied = true; study.t1 = now; relayout(false); }
  if (study.applied && now - study.t1 > 0.5) study = null;
}
function stepSource(d) { const all = W.sources(), cur = study ? study.src : src; setSource(all[(Math.max(0, all.indexOf(cur)) + d + all.length) % all.length]); }
function pick(s) {
  if (pickMode === 'breed') s = W.addSource(W.breed(src, s));                // this lettering's skeletons, that lettering's measured style
  else if (pickMode === 'mix') s = W.addSource(W.mix(src, s, 0.5));
  if (pickMode !== 'write') buildSurface();
  setSource(s);
}

/* ---------- drawing: live ink ---------- */
function renderLive() {
  const g = c.live;
  if (!live.length && !fading.length && !fades.length && !blot && !liveDirty) return;
  g.clearRect(0, 0, geo.W, geo.H); liveDirty = false;
  for (let i = fades.length - 1; i >= 0; i--) { const f = fades[i], a = 1 - (now - f.t0) / 0.9; if (a <= 0) { fades.splice(i, 1); liveDirty = true; continue; } g.globalAlpha = a * a; g.drawImage(f.cv, f.x, f.y, f.w, f.h); }
  g.globalAlpha = 1;
  for (let i = fading.length - 1; i >= 0; i--) {
    const f = fading[i], n = Math.ceil(f.n0 * (f.sync ? (f.sync.done || f.sync.dead ? 0 : 1 - D.progress(f.sync)) : 1 - (now - f.t0) / f.dur));
    if (n <= 0) { fading.splice(i, 1); liveDirty = true; continue; }
    D.drawInk(g, f.ink, { count: n, age: 9 });
    if (f.follow && !run) { const o = (n - 1) * D.K, d = f.ink.tr.d; pen.x = pen.tx = d[o]; pen.y = pen.ty = d[o + 1]; pen.vx = pen.vy = 0; pen.p = 0.4; }
  }
  for (let i = 0; i < live.length; i++) {
    const ink = live[i];
    if (ink.t1) {                               // landed: the stroke itself is permanent at once, its bleed goes on spreading
      live.splice(i--, 1); liveDirty = true;
      if (!ink.gone && !ink.baked) { D.drawInk(c.ink, ink, { part: 'body' }); ink.baked = true; if (ink.tool.wet > 0.15) { drying.push(ink); wetDirty = true; } }
      continue;
    }
    D.drawInk(g, ink, { age: 0 });
  }
  if (blot && blot.ink.baked) D.drawBlot(g, blot.b, blot.ink.tool, blot.ink.tool.rgb, blot.ink.tool.alpha);
}

/* Bleed keeps spreading for a second or so after a stroke lands. It changes slowly, so the wet canvas
   is redrawn only every third frame. */
function renderWet() {
  if (!drying.length && !wetDirty) return;
  if (!wetDirty && ++wetTick % 3) return;
  const g = c.wet; g.clearRect(0, 0, geo.W, geo.H); wetDirty = false;
  for (let i = drying.length - 1; i >= 0; i--) {
    const ink = drying[i], age = now - ink.t1;
    if (age > 1.3) { D.drawInk(c.ink, ink, { part: 'bleed', age: 9 }); drying.splice(i, 1); wetDirty = true; }
    else D.drawInk(g, ink, { part: 'bleed', age });
  }
}

/* ---------- drawing: the diagram layer ---------- */
/* A plan drawn as a ductus diagram: each stroke with a start dot, its number, and an arrowhead. */
function drawDuctus(g, plan, o) {
  o = o || {}; g.lineWidth = o.lw || 0.75; g.strokeStyle = RED; g.fillStyle = RED; g.lineJoin = g.lineCap = 'round';
  let acc = 0, num = 0;
  for (const sg of plan.segs) {
    const lim = o.upto === undefined ? sg.len : o.upto - acc; acc += sg.len; num++;
    if (lim <= 0) break;
    g.beginPath(); g.moveTo(sg.x[0], sg.y[0]); let e = 0;
    for (let i = 1; i < sg.n && sg.cum[i] <= lim; i++) { g.lineTo(sg.x[i], sg.y[i]); e = i; }
    g.stroke();
    if (o.whiskers) {                           // the stroke's width as the lettering has it, measured across the path
      g.save(); g.globalAlpha *= 0.45; g.lineWidth = 0.5; g.beginPath();
      for (let i = 2; i <= e - 1; i += o.whiskers) { const dx = sg.x[i + 1] - sg.x[i - 1], dy = sg.y[i + 1] - sg.y[i - 1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * sg.r[i], ny = dx / l * sg.r[i]; g.moveTo(sg.x[i] - nx, sg.y[i] - ny); g.lineTo(sg.x[i] + nx, sg.y[i] + ny); }
      g.stroke(); g.restore();
    }
    const j = Math.min(sg.n - 1, 4), tx = sg.x[j] - sg.x[0], ty = sg.y[j] - sg.y[0], tl = Math.hypot(tx, ty) || 1, D0 = o.dot || 1.7;
    g.beginPath(); g.arc(sg.x[0], sg.y[0], D0, 0, 7); g.fill();
    if (o.numbers) { g.font = `${o.numbers}px ${UI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, sg.x[0] - tx / tl * o.numbers * 0.9 + ty / tl * o.numbers * 0.75, sg.y[0] - ty / tl * o.numbers * 0.9 - tx / tl * o.numbers * 0.75); }
    if (e > 2 && lim >= sg.len && !sg.dot) {
      const ax = sg.x[e] - sg.x[e - 2], ay = sg.y[e] - sg.y[e - 2], al = Math.hypot(ax, ay) || 1, ux = ax / al, uy = ay / al, A = o.arrow || 4.5;
      g.beginPath(); g.moveTo(sg.x[e] + ux * A * 0.6, sg.y[e] + uy * A * 0.6); g.lineTo(sg.x[e] - ux * A - uy * A * 0.5, sg.y[e] - uy * A + ux * A * 0.5); g.lineTo(sg.x[e] - ux * A + uy * A * 0.5, sg.y[e] - uy * A - ux * A * 0.5); g.closePath(); g.fill();
    }
  }
}
const planOf = L => L.plan || (L.plan = D.buildPlan(L, {}));
function renderDia() {
  const g = c.dia; g.clearRect(0, 0, geo.W, geo.H); diaDirty = false;
  for (const L of letters) if (!L.sunk && L.kind === 'ink' && L.state !== 'queued') drawDuctus(g, planOf(L), { numbers: clamp(7 * geo.k, 6, 9), arrow: 3.6, dot: 1.3, lw: 0.7 });
}

/* The seismograph: the pen's vertical velocity against time, pressure under it, every key marked. */
const seis = { n: 560, v: new Float32Array(560), p: new Float32Array(560), k: new Array(560).fill(''), i: 0, mark: '', sv: 0 };
function drawSeis(g) {
  const L = run ? run.L : null, vy = L ? pen.vy * tempoPx() / L.S : 0;
  seis.sv = lerp(seis.sv, vy, 0.6); seis.i = (seis.i + 1) % seis.n; seis.v[seis.i] = seis.sv; seis.p[seis.i] = pen.p; seis.k[seis.i] = seis.mark; seis.mark = '';
  const x1 = geo.right, x0 = geo.left, y = geo.H - 40, step = (x1 - x0) / (seis.n - 1), amp = 16;
  g.lineWidth = 0.6; g.strokeStyle = `rgba(${INK},.3)`; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  g.strokeStyle = `rgba(${INK},.85)`; g.lineWidth = 0.8; g.lineJoin = 'round'; g.beginPath();
  for (let j = 0; j < seis.n; j++) { const q = (seis.i - j + seis.n) % seis.n, v = seis.v[q], yy = y - Math.sign(v) * Math.min(amp, Math.sqrt(Math.abs(v)) * 2.2), xx = x1 - j * step; j ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
  g.stroke();
  g.fillStyle = `rgba(${INK},.16)`; g.beginPath(); g.moveTo(x1, y + 3);
  for (let j = 0; j < seis.n; j++) g.lineTo(x1 - j * step, y + 3 + seis.p[(seis.i - j + seis.n) % seis.n] * 9);
  g.lineTo(x0, y + 3); g.closePath(); g.fill();
  g.fillStyle = RED; g.strokeStyle = RED; g.lineWidth = 0.7; g.font = `8px ${UI}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.beginPath();
  for (let j = 0; j < seis.n; j++) { const ch = seis.k[(seis.i - j + seis.n) % seis.n]; if (!ch) continue; const xx = x1 - j * step; g.moveTo(xx, y - amp - 2); g.lineTo(xx, y - amp - 7); g.fillText(ch, xx, y - amp - 10); }
  g.stroke();
}
function drawPen(g) {
  const x = pen.x, y = pen.y, down = pen.p > 0.08;
  g.strokeStyle = RED; g.fillStyle = RED; g.lineWidth = 0.9; g.setLineDash([]);
  if (run) {                                    // the target the pen is chasing, the spring between them, the pen's velocity
    g.save(); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, y); g.lineTo(pen.tx, pen.ty); g.stroke(); g.restore();
    g.fillRect(pen.tx - 2, pen.ty - 2, 4, 4);
    const vx = pen.vx * 16, vy = pen.vy * 16; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + vx, y + vy); g.stroke(); g.lineWidth = 0.9;
  }
  g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.stroke();
  g.beginPath(); for (let a = 0; a < 4; a++) { const cx = Math.cos(a * Math.PI / 2), sy = Math.sin(a * Math.PI / 2); g.moveTo(x + cx * 5.5, y + sy * 5.5); g.lineTo(x + cx * 10, y + sy * 10); } g.stroke();
  if (down) { g.beginPath(); g.arc(x, y, 1.2 + 2.2 * clamp(pen.p, 0, 1), 0, 7); g.fill(); }
}
function drawStudy(g) {
  const s = study, t = now - s.t0, a = s.applied ? 1 - clamp((now - s.t1) / 0.5, 0, 1) : clamp(t / 0.2, 0, 1);
  g.save(); g.globalAlpha = a;
  g.fillStyle = `rgba(${PAPER},.87)`; g.fillRect(geo.rule + 1, 0, geo.W, geo.H);
  const x0 = geo.left, wAvail = geo.right - geo.left, yHead = Math.max(46, geo.H * 0.13);
  g.font = `8px ${UI}`; g.fillStyle = RED; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText('T H E   H A N D   S T U D I E S', x0, yHead);
  if (!s.warm.length) {
    const sr = s.src, stl = sr.style, ns = clamp(geo.base * 0.56, 20, 46);
    // the lettering's name, set in its own letters
    let nx = x0; g.fillStyle = `rgba(${INK},.92)`;
    for (const ch of sr.name) { const gl = sr.glyph(ch); if (nx + gl.adv * ns > geo.right) break; if (!gl.empty) { g.save(); g.translate(nx, yHead + ns * 1.15); g.scale(ns, ns); g.fill(gl.path); g.restore(); } nx += gl.adv * ns; }
    if (!s.plans) {
      let chars = s.chars.slice(), gl, S2;
      for (;;) { gl = chars.map(ch => sr.glyph(ch)); const em = gl.reduce((m, q) => m + q.adv + 0.16, 0); S2 = Math.min(wAvail * 0.94 / em, geo.H * 0.36); if (S2 > geo.H * 0.2 || chars.length <= 3) break; chars.pop(); }
      const em = gl.reduce((m, q) => m + q.adv + 0.16, 0), by = geo.H * 0.5 + S2 * (stl.capHeight || 0.7) * 0.55 + 10; let x = x0 + (wAvail - em * S2) / 2 + 0.08 * S2;
      s.S2 = S2; s.by = by; s.plans = gl.map(q => { const L = { g: q, x, y: by, S: S2, sx: 1, sy: 1, shear: 0, rot: 0, warp: 0, seed: 1 }; x += (q.adv + 0.16) * S2; return { L, plan: D.buildPlan(L, {}) }; });
    }
    const S2 = s.S2, by = s.by;
    // the teaching sheet's guide lines belong to the diagram, not to the page
    g.strokeStyle = `rgba(${INK},.3)`; g.lineWidth = 0.6; g.setLineDash([1.5, 4]); g.font = `8px ${UI}`; g.fillStyle = RED; g.textAlign = 'right';
    for (const [lab, v] of [['base', 0], ['x', stl.xHeight], ['cap', stl.capHeight]]) { const yy = by - v * S2; g.beginPath(); g.moveTo(x0, yy); g.lineTo(geo.right, yy); g.stroke(); g.fillText(lab, geo.right, yy - 4); }
    g.setLineDash([]);
    s.plans.forEach((q, j) => {
      const L = q.L, pj = clamp((t - 0.25 - j * 0.12) / 0.6, 0, 1), total = q.plan.segs.reduce((m, sg) => m + sg.len, 0);
      g.save(); g.translate(L.x, L.y); g.scale(S2, S2); g.fillStyle = `rgba(${INK},.085)`; g.fill(L.g.path); g.strokeStyle = `rgba(${INK},.3)`; g.lineWidth = 0.7 / S2; g.stroke(L.g.path); g.restore();
      if (pj > 0) drawDuctus(g, q.plan, { upto: total * pj, numbers: 10, whiskers: 3, lw: 1.3, arrow: 7, dot: 2.6 });
    });
    if (t > 0.5) {
      g.globalAlpha = a * clamp((t - 0.5) / 0.3, 0, 1); g.textAlign = 'left'; g.font = `9px ${UI}`;
      const rows = [['WEIGHT', stl.weight.toFixed(3)], ['CONTRAST', stl.contrast.toFixed(2)], ['NIB AXIS', Math.round((s.nib === undefined ? (s.nib = D.nibAxis(sr)) : s.nib) * 180 / Math.PI) + '°'], ['SLANT', Math.round(stl.slant * 180 / Math.PI) + '°'], ['TAPER', stl.taper.toFixed(2)], ['X-HEIGHT', stl.xHeight.toFixed(2)], ['TURNING', stl.curve.toFixed(1)], ['SERIF', stl.serif.toFixed(2)]];
      let x = x0; const yy = Math.min(geo.H - 100, by + S2 * 0.62 + 30);
      for (const [k, v] of rows) { if (x + 84 > geo.right) break; g.fillStyle = `rgba(${INK},.6)`; g.fillText(k, x, yy); g.fillStyle = RED; g.fillText(v, x, yy + 13); x += Math.max(84, wAvail / rows.length); }
    }
  }
  g.restore();
}
function renderFx() {
  const g = c.fx; g.clearRect(0, 0, geo.W, geo.H);
  if (level >= 1) drawSeis(g);
  if (level >= 1 && !study) {                   // what the pen is about to do, as the calligrapher's diagram
    g.save();
    if (run) { g.globalAlpha = 0.9; drawDuctus(g, run.L.plan, { numbers: clamp(8 * geo.k, 7, 10), whiskers: level >= 2 ? 0 : 4 }); if (run.air && run.phase === D.PHASE.AIR) { g.setLineDash([1, 3]); g.beginPath(); g.moveTo(run.air.x[0], run.air.y[0]); for (let i = 1; i < run.air.n; i++) g.lineTo(run.air.x[i], run.air.y[i]); g.stroke(); g.setLineDash([]); } }
    for (let i = 0; i < Math.min(queue.length, 8); i++) { const L = queue[i]; if (L.kind !== 'ink') continue; g.globalAlpha = 0.55 - i * 0.05; drawDuctus(g, planOf(L), { numbers: 0 }); }
    g.restore();
  }
  if (level >= 1 && !(study && !study.applied)) drawPen(g);
  if (study) drawStudy(g);
}

/* ---------- margins ---------- */
let roT = 0;
function readouts() {
  if (now - roT < 0.12) return; roT = now;
  for (const n of D.TOOL_NAMES) $('t-' + n).style.width = Math.round((shownW[n] || 0) * 100) + '%';
  $('m-tempo').textContent = cps.toFixed(1) + '/s'; $('m-hurry').textContent = (run ? run.L.dyn.h : snapshot().hurry).toFixed(2);
  $('m-press').textContent = pen.p.toFixed(2); $('m-owed').textContent = queue.length + (run ? 1 : 0); $('m-level').textContent = level + '/3';
  const n = letters.reduce((m, L) => m + (L.kind === 'ink' && !L.sunk ? 1 : 0), 0);
  $('folio').innerHTML = `fol. <b>${folio}</b> · <b>${n}</b> letters, no two alike`;
}
function setLevel(v) { level = clamp(v, 0, 3); document.body.className = document.body.className.replace(/lv\d/, 'lv' + level); diaDirty = true; }

/* ---------- the drawer (Tab) ---------- */
function buildSurface() {
  const mk = (tag, text, fn, on) => { const e = document.createElement(tag); e.textContent = text; e.onclick = ev => { fn(); ev.target.blur(); }; if (on) e.className = 'on'; return e; };
  const modes = $('modes'); modes.textContent = '';
  for (const [id, label] of [['write', 'write in it'], ['breed', 'breed: these skeletons × its style'], ['mix', 'mix halfway']]) modes.appendChild(mk('button', label, () => { pickMode = id; buildSurface(); }, pickMode === id));
  const tools = $('tools'); tools.textContent = '';
  tools.appendChild(mk('button', 'by context', () => { forced = null; buildSurface(); }, !forced));
  for (const n of D.TOOL_NAMES) tools.appendChild(mk('button', n, () => { forced = n; buildSurface(); }, forced === n));
  const list = $('srcs'); list.textContent = '';
  for (const s of W.sources()) { const a = mk('a', s.name, () => pick(s), s === (study ? study.src : src)); a._src = s; list.appendChild(a); }
}
function askLabels(img) {
  return new Promise(res => {
    const box = $('ask'), inp = box.querySelector('input'); box.querySelector('img').src = img.src; box.hidden = false; inp.value = ''; inp.focus();
    inp.onkeydown = e => { if (e.key !== 'Enter' && e.key !== 'Escape') return; e.preventDefault(); const v = e.key === 'Enter' ? inp.value : null; setTimeout(() => { box.hidden = true; inp.blur(); res(v); }, 0); };   // let the key finish before the page listens again
  });
}
function savePNG() {
  const out = document.createElement('canvas'); out.width = cvs.paper.width; out.height = cvs.paper.height; const g = out.getContext('2d');
  g.drawImage(cvs.paper, 0, 0); g.globalCompositeOperation = 'multiply'; for (const id of ['ghost', 'ink', 'wet', 'live']) g.drawImage(cvs[id], 0, 0);
  g.globalCompositeOperation = 'source-over'; if (level >= 2) g.drawImage(cvs.dia, 0, 0); if (level >= 1) g.drawImage(cvs.fx, 0, 0);
  out.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'writn-ductus.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); });
}

/* ---------- frame ---------- */
let lastT = 0;
function frame(ms) {
  now = ms / 1000; const dt = clamp(now - lastT, 0.001, 0.05); lastT = now;
  cxt.update(dt); fixes *= Math.pow(0.75, dt); if (st.pause > 0.7) cps *= Math.pow(0.3, dt);
  tickStudy(); simulate(dt); restBlot(); processSinks(); repair(); renderLive(); renderWet(); renderFx();
  if (level >= 2 && diaDirty) renderDia();
  readouts();
  requestAnimationFrame(frame);
}

/* ---------- start ---------- */
measure(); resetCursor();
const want = (W.params.get('src') || '').toLowerCase(), all = W.sources();
adopt(all.find(s => s.name.toLowerCase() === want) || all.find(s => want && s.name.toLowerCase().includes(want)) || all[0]);
buildSurface();
const kb = W.input({
  onInsert, onDelete, onClear,
  onKey(e) {
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 's') { savePNG(); e.preventDefault(); return false; }
    if (k === 'Tab') { $('surface').classList.toggle('open'); e.preventDefault(); return false; }
    if (k === 'ArrowLeft' || k === 'ArrowRight') { stepSource(k === 'ArrowRight' ? 1 : -1); e.preventDefault(); return false; }
    if (k === 'ArrowUp' || k === 'ArrowDown') { setLevel(level + (k === 'ArrowUp' ? 1 : -1)); e.preventDefault(); return false; }
    if (k === 'Escape') { kb.clear(); return false; }
  }
});
const drop = W.dropTarget(s => { if (s) { buildSurface(); setSource(s); } }, askLabels);
$('b-open').onclick = () => drop.pick();
$('b-draw').onclick = () => W.drawPad(s => { buildSurface(); setSource(s); });
if (W.params.has('level')) setLevel(+W.params.get('level'));
if (W.params.has('text')) setTimeout(instantRun, 0);                          // the core inserts ?text= on a zero timeout; perform it at once
let resizeT = 0;
addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {               // a new sheet: everything is laid out for it and performed again, at once
    endBlot(); if (run) abortRun(); measure();
    live = []; fading = []; drying = []; wetDirty = true; fades.length = sinks.length = ghostQueue.length = dirty.length = 0; queue = [];
    for (const L of letters) { L.ink = L.old = null; if (!L.sunk) L.state = 'done'; }
    relayout(true);
    for (const L of letters) if (!L.sunk && L.kind === 'ink' && L.state !== 'queued') { L.state = 'queued'; queue.push(L); }
    queue.sort((a, b) => a.i - b.i); instantRun();
  }, 140);
});
requestAnimationFrame(frame);

/* The page plays by itself until a real key is pressed: five letterings, each given a passage that
   shows what the hand does with it. The first real key clears the page and hands over (the core does that). */
(async function demo() {
  if (W.params.get('demo') === '0' || W.params.has('text')) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms)), find = n => all.find(s => s.name === n);
  const acts = [
    { src: null, parts: [['Every font you’ve ever used is a bocks', 8], ['\b\b\b', 6], ['x. ', 5], ['No two of your e’s match: eee eee.', 6.5]] },
    { src: 'Georgia', parts: [['whisper it, quiet and slow... ', 4.6], ['then SHOUT IT LOUD!', 11]] },
    { src: 'Old English Text MT', parts: [['A letter is a movement. ', 7], ['Rain runs like spilled ink, ', 7.5], ['then a sharp crack.', 9]] },
    { src: 'Impact', parts: [['graffiti doesn’t care where the baseline is, it goes up and round', 15]] },
    { src: 'Segoe Script', parts: [['give your keyboard an identity!', 8]] }
  ];
  setSource(src); await sleep(STUDY_T * 1000 + 300);
  for (let a = 0; !kb.user; a = (a + 1) % acts.length) {
    const act = acts[a], s = act.src ? find(act.src) : all[0];
    if (act.src && !s) continue;
    if (s !== src) { setSource(s); await sleep(STUDY_T * 1000 + 400); if (kb.user) return; }
    for (const [text, cps] of act.parts) if (!(await kb.type(text, { cps }))) return;
    kb.playing = true; await sleep(2800); if (kb.user) return;
    kb.clear();
  }
})();
})();
