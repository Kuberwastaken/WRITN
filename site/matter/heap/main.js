/* HEAP · main.js
   Typing, context, printing and the control surface.
   The page is printed like a risograph: every ink has its own plate (an offscreen canvas), bodies
   are drawn flat on the plate of their word's ink, and the plates are multiplied onto paper slightly
   out of register, so inks overprint wherever bodies overlap. */
(function () {
'use strict';
const W = WRITN, H = HEAP, world = H.world, SUB = H.SUB;
const INK = [{ name: 'yellow', css: '#ffcd1c' }, { name: 'red', css: '#f1432c' }, { name: 'blue', css: '#0c62d6' }, { name: 'black', css: '#1a181d' }];
const Y = 0, RED = 1, BLUE = 2, KEY = 3, PAPER = '#f2e9d7';
const MAXB = 96;                                   // bodies alive at once
const VPS = 1 / (60 * SUB);                         // px per second -> px per substep
const $ = id => document.getElementById(id);
const cv = $('page'), ctx = cv.getContext('2d');
// each plate has a second canvas holding the bodies that are asleep, redrawn only when that set changes
const plates = INK.map(() => { const c = document.createElement('canvas'), s = document.createElement('canvas'); return { c, x: c.getContext('2d'), s, sx: s.getContext('2d'), used: false, still: false }; });
const view = { dpr: 1, S0: 160, shake: 0, idle: 0, stillV: -1, paper: document.createElement('canvas'), grain: null, reg: [], t: 0 };
const session = W.params.get('seed') || 'heap';
const rnd = W.rng(session);

/* ---------- lettering ---------- */
const lettering = { list: [], i: 0, cur: null, pending: [] };
(function () {
  const list = W.sources().slice(), by = n => list.find(s => s.name === n);
  // a few letterings nobody drew, reachable with the arrow keys
  const pairs = [['breed', 'Cooper Black', 'Old English Text MT'], ['mix', 'Impact', 'Segoe Script'], ['breed', 'Kuber cursive', 'Impact'], ['mix', 'Cooper Black', 'Stencil']];
  for (const [op, a, b] of pairs) if (by(a) && by(b)) list.push(W[op](by(a), by(b)));
  lettering.list = list;
  const want = (W.params.get('src') || '').toLowerCase();
  let i = want ? list.findIndex(s => s.name.toLowerCase() === want) : -1;
  if (i < 0 && want) i = list.findIndex(s => s.name.toLowerCase().includes(want));
  for (const n of ['Cooper Black', 'Impact', 'Arial Black', 'Rockwell Extra Bold', 'Georgia']) if (i < 0) i = list.findIndex(s => s.name === n);
  lettering.i = Math.max(0, i); lettering.cur = list[lettering.i];
})();

/* ---------- words and their moods ---------- */
/* Words that enact themselves, on top of the core's ten tags. */
const VERB = {};
for (const [k, ws] of Object.entries({ push: 'push shove press', pull: 'pull drag tug', up: 'up float rise balloon lift air', roll: 'round roll spin turn wheel', jump: 'jump bounce hop', drop: 'drop fall down sink', big: 'big huge giant', small: 'tiny small little', flat: 'flat squash crush', tall: 'tall long stretch high', wide: 'wide fat broad', lean: 'lean tilt slant', shake: 'shake tremble nervous shiver' })) for (const w of ws.split(' ')) VERB[w] = k;
const verbOf = raw => { const w = raw.replace(/[^A-Za-z]/g, '').toLowerCase(); return VERB[w] || VERB[w.replace(/(s|ed|ing)$/, '')] || null; };

const type = { queue: [], seq: [], words: [], word: null, cursor: 0, n: 0, lastInk: KEY };
const cx = W.context();
const left = () => world.pad + 6, right = () => world.W - world.pad - 6;

function newWord() {
  const w = { letters: [], info: W.wordInfo(''), tags0: Object.assign({}, cx.state.tags), grown: 1, verb: null, done: null, born: world.time, x0: type.cursor, burst: false };
  w.ink0 = type.lastInk === RED ? BLUE : type.lastInk === BLUE ? KEY : RED; type.lastInk = w.ink0;
  type.words.push(w); return w;
}
function moodOf(word) {
  const info = word.info, own = info.tags, t = {}, mix = (a, b, k) => a + (b - a) * k;
  for (const k in word.tags0) t[k] = Math.min(1, word.tags0[k] * 0.5 + (own.includes(k) ? 1 : 0));
  // A capital that opens a word is taken for the start of a shout until the next letter says otherwise:
  // shrinking a letter that has landed is gentle, growing one shoves the whole row.
  const first = info.length === 1 && word.done === null && /^[A-Z]/.test(info.word);
  const shout = info.shout >= 0.7 || first ? 1 : info.shout > 0 ? 0.3 : 0, v = word.verb = verbOf(info.word);
  const m = { size: 1, density: 1, alpha: 0.7, beta: 0.5, stretch: 1.22, snap: 0.3, drag: 0.0006, kd: 0.08, right: 1, fric: 0.5, float: 0, flut: 0, brittle: false, ink: word.ink0, sx: 1, sy: 1, lean: 0, shout, quiet: t.quiet };
  m.size = (1 + 0.8 * shout) * (1 + 0.45 * t.loud) * (1 + 0.22 * t.heavy) * (1 - 0.5 * t.quiet) * (1 - 0.1 * t.cold);
  m.density = (1 + 1.5 * shout) * (1 + t.loud) * (1 + 4 * t.heavy) * (1 + 0.6 * t.dark) * (1 - 0.82 * t.quiet);
  // warm is rubber, cold is glass, liquid has no spine
  m.alpha = mix(mix(mix(m.alpha, 0.26, t.warm), 0.97, t.cold), 0.07, t.liquid);
  m.beta = mix(mix(mix(m.beta, 0.9, t.warm), 0.05, t.cold), 0.985, t.liquid);
  m.stretch = mix(mix(m.stretch, 1.6, t.warm), 2.3, t.liquid);
  m.snap = mix(mix(mix(m.snap, 0.2, t.warm), 0.7, t.cold), 0.03, t.liquid);
  m.kd = mix(mix(m.kd, 0.018, t.warm), 0.3, t.cold);
  m.right = 1 - t.liquid; m.fric = mix(0.5, 0.12, t.liquid);
  m.drag = mix(m.drag, 0.03, t.quiet); m.flut = 0.011 * t.quiet;
  m.brittle = t.cold > 0.6;
  if (own.includes('warm')) m.ink = RED; if (own.includes('cold') || own.includes('liquid')) m.ink = BLUE; if (own.includes('dark') || own.includes('heavy')) m.ink = KEY;
  if (v === 'up') { m.float = 1; m.density *= 0.4; m.drag = 0.012; }
  if (v === 'roll') m.right = 0.2;
  if (v === 'jump') { m.alpha = 0.3; m.beta = 0.9; m.kd = 0.012; m.snap = 0.3; }
  if (v === 'drop') m.density *= 4;
  if (v === 'big') m.size *= 1.7; if (v === 'small') m.size *= 0.5;
  if (v === 'flat') { m.sy = 0.5; m.sx = 1.35; } if (v === 'tall') { m.sy = 1.8; m.sx = 0.72; } if (v === 'wide') { m.sx = 1.9; m.sy = 0.85; }
  if (v === 'push') { m.sy = 0.62; m.sx = 1.25; m.density *= 3; } if (v === 'pull') { m.sy = 1.5; m.sx = 0.8; }
  if (v === 'lean') m.lean = 0.42;
  if (v === 'shake') m.flut = 0.05;
  m.size = W.clamp(m.size, 0.4, 2.05);
  return m;
}
function dress(b, word) {
  const m = word.mood, it = b.inst;
  b.sT = view.S0 * m.size * it.size * word.grown;
  b.density = m.density * it.dens; b.alpha = W.clamp(m.alpha / it.soft, 0.04, 0.97); b.beta = m.beta; b.stretch = m.stretch; b.snap = m.snap; b.drag = m.drag; b.kd = m.kd;
  b.right = m.right; b.lean = m.lean; b.fric = m.fric; b.float = m.float; b.flut = m.flut; b.brittle = m.brittle && !b.shard; b.ink = m.ink;
  if (b.ch === '!') b.density *= 5;
  // proportions a word asks for (flat, tall, wide) are a change of rest shape: morph into it
  if ((it.mx !== m.sx || it.my !== m.sy) && !b.shard && b.mt < 0 && b.glyph) {
    b.inst = Object.assign({}, it, { sx: it.sx0 * m.sx, sy: it.sy0 * m.sy, mx: m.sx, my: m.sy });
    if (b.x[0] !== 0 || b.y[0] !== 0) H.morphTo(b, H.outline(b.glyph), b.glyph); else { const r = H.restOf(H.outline(b.glyph), b.inst); b.qx = r.qx; b.qy = r.qy; H.measureRest(b); }
  }
}
function dressWord(word) { word.mood = moodOf(word); for (const L of word.letters) for (const b of L.parts) if (!b.dead && !b.dying) { dress(b, word); H.wake(b); } }

/* ---------- typing ---------- */
const kb = W.input({
  onInsert(ch) {
    const info = cx.key(ch), st = cx.state, stop = /[\s.,;:!?]/.test(ch);
    type.queue.push({ ch, tempo: st.tempo, tension: st.tension, info: stop ? null : Object.assign({}, info), last: stop ? Object.assign({}, st.last) : null });
  },
  onDelete() {
    cx.erase();
    if (type.queue.length) { type.queue.pop(); return; }
    const it = type.seq.pop(); if (!it) return;
    type.cursor = it.cursor; type.word = it.word;
    if (it.letter) {
      const L = it.letter, w = L.word, k = w.letters.indexOf(L); if (k >= 0) w.letters.splice(k, 1);
      for (const b of L.parts) pop(b);
      if (!w.letters.length) { const j = type.words.indexOf(w); if (j >= 0) type.words.splice(j, 1); type.lastInk = w.ink0 === RED ? KEY : w.ink0 === BLUE ? RED : BLUE; }
    }
  },
  onClear() { clearPage(); },
  onKey(e) {
    if (e.key === 'Tab') { $('ticket').classList.toggle('open'); e.preventDefault(); return false; }
    if (e.key === 'Escape') { kb.clear(); return false; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); savePNG(); return false; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { setLettering(lettering.i + (e.key === 'ArrowRight' ? 1 : -1)); e.preventDefault(); return false; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { demo.press = false; setPress(press.target + (e.key === 'ArrowUp' ? 0.25 : -0.25)); e.preventDefault(); return false; }
    if (demo.on && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace')) { demo.on = false; if (demo.press) setPress(0); }   // the first real key takes the page over
  }
});

/* Backspace: the body bursts and what leaned on it falls into the space. */
function pop(b) {
  if (b.dead || b.dying) return;
  b.dying = true; b.hang = null; H.wakeOver(b.minx, b.maxx, b.maxy, 30);
  const n = 7 + (b.s / 24 | 0);
  for (let i = 0; i < n; i++) { const a = rnd() * 6.283, v = (2 + rnd() * 7) * (0.5 + b.s / 200); specks.push({ x: b.cx + Math.cos(a) * b.s * 0.15, y: b.cy + Math.sin(a) * b.s * 0.15, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, r: (2 + rnd() * 6) * (0.4 + b.s / 220), ink: b.ink, life: 1 }); }
}
/* Esc: the floor lets go and the whole heap drops out of the sheet. */
function clearPage() {
  for (const b of world.bodies) { b.falling = true; b.hang = null; b.float = 0; b.fly = null; H.kick(b, (rnd() - 0.5) * 1.2, -rnd() * 1.5, (rnd() - 0.5) * 0.01); }
  world.links.length = 0; type.queue.length = 0; type.seq.length = 0; type.words.length = 0; type.word = null; type.cursor = left(); cx.reset();
}

function makeInst(ch, tension) {
  const seed = W.hash(session + ':' + ch + ':' + (type.n++)), r = W.rng(seed);
  const it = { seed, size: r.range(0.9, 1.12), sx: r.range(0.9, 1.12), sy: r.range(0.92, 1.1), shear: r.range(-0.07, 0.07), warp: 0.016 + 0.03 * tension + r() * 0.012, dens: r.range(0.8, 1.25), soft: r.range(0.8, 1.3), mx: 1, my: 1 };
  if (r.chance(0.22)) {       // about one letter in five is allowed one extreme
    const k = r.int(0, 4);
    if (k === 0) it.size *= r.chance(0.5) ? 0.66 : 1.42; else if (k === 1) it.sx *= r.chance(0.5) ? 0.72 : 1.4; else if (k === 2) it.sy *= r.chance(0.5) ? 0.76 : 1.36; else if (k === 3) it.shear = r.chance(0.5) ? -0.26 : 0.26; else it.soft *= 2.2;
  }
  if (/[.,;:'"`]/.test(ch)) it.size = Math.max(it.size, 1);
  it.sx0 = it.sx; it.sy0 = it.sy; return it;
}

function spawn(item) {
  const ch = item.ch, src = lettering.cur, st = cx.state;
  let word = type.word, fresh = false;
  if (!word) {                // a new word with little room left in the row starts the next row rather than hopping later
    if (right() - type.cursor < view.S0 * 1.9 && type.cursor > left() + 2) type.cursor = left();
    word = type.word = newWord(); fresh = true;
  }
  if (item.info) word.info = item.info; else if (!fresh && item.last && item.last.word) word.info = item.last;
  const inst = makeInst(ch, item.tension), variant = src.variants(ch) > 1 ? inst.seed % src.variants(ch) : 0, g = src.glyph(ch, variant), o = H.outline(g);
  if (!o) return false;
  const b = H.makeBody(o, inst, g); b.ch = ch; b.variant = variant; b.born = world.time;
  const L = { ch, word, parts: [b] }; b.letter = L;
  const prev = word.letters.length ? word.letters[word.letters.length - 1] : null;
  word.letters.push(L); word.mood = moodOf(word); dress(b, word); b.s = b.sT;
  const m = word.mood, s = b.s, pen = H.PEN * s, hw = b.hw * s + pen, hh = b.hh * s + pen;
  const before = { cursor: type.cursor, word: fresh ? null : word };
  let linked = !!prev;
  if (type.cursor + 2 * hw > right() && type.cursor > left() + 2) linked = wrap(word, L) && linked;
  const x = Math.min(type.cursor + hw, right() - hw), tempo = item.tempo, r = W.rng(inst.seed ^ 77);
  type.cursor += 2 * hw - pen * 0.15;
  // fast typing throws, whispers are let go of, shouts are slammed
  let vy = (240 + 800 * tempo) * (1 + 1.6 * m.shout) * (1 - 0.9 * m.quiet), vx = (r() - 0.5) * 50 * tempo + 260 * cx.state.tags.fast;
  if (m.float) vy = 300;
  const ang = (r() - 0.5) * (0.1 + 0.25 * tempo + 0.5 * item.tension) + m.lean, spin = (r() - 0.5) * (0.4 + 2 * tempo + 5 * item.tension) / 60 / SUB;
  let top = -hh - 12 - r() * 24;
  for (const o of world.bodies) if (o.fresh && !o.fly && o.maxx > x - hw - 6 && o.minx < x + hw + 6 && o.miny - hh - 8 < top) top = o.miny - hh - 8;
  H.place(b, x - b.ox * s, top, ang, vx * VPS, vy * VPS, spin);
  world.bodies.push(b);
  if (linked && ch !== '?') world.links.push({ a: main(prev), b, on: false });
  if (ch === '?') {           // a question hooks on a thread and hangs beside what it asks about
    const p = prev && main(prev), ty = W.clamp(p && !p.fresh ? p.cy - p.hh * p.s * 0.4 : world.H * 0.55, world.H * 0.25, world.H * 0.72);
    b.hang = { ax: x + (r() - 0.5) * 30, ay: -40, len: Math.max(120, ty - b.hh * s + 40) }; b.right = 0;
  }
  type.seq.push({ letter: L, cursor: before.cursor, word: before.word }); if (type.seq.length > 900) type.seq.shift();
  if (item.info && (word.mood.shout || item.info.tags.length || word.verb || word.letters.length === 2)) {      // the word has just become something: all its letters change
    const was = word.mood.size; dressWord(word);
    if (word.mood.size !== was || prev && Math.abs(main(prev).sT - main(prev).s) > 2) {      // ...and the caret moves to where the word now ends
      let x = word.x0; for (const o of word.letters) { const p = main(o); x += 2 * (p.hw + H.PEN) * p.sT - H.PEN * p.sT * 0.15; }
      type.cursor = Math.min(x, right() - 4);
    }
  }
  return true;
}
const main = L => { let best = L.parts[0]; for (const p of L.parts) if (!p.dead && (best.dead || p.area0 > best.area0)) best = p; return best; };

/* The word does not fit: it is picked up and carried to the start of the next row. */
function wrap(word, L) {
  const others = word.letters.filter(x => x !== L), bodies = []; for (const o of others) for (const p of o.parts) if (!p.dead && !p.dying) bodies.push(p);
  let x0 = 1e9; for (const p of bodies) x0 = Math.min(x0, p.cx - p.hw * p.s - p.r);
  const width = type.cursor - x0;
  if (!bodies.length || width > (right() - left()) * 0.62 || x0 > 1e8) { type.cursor = left(); word.x0 = left(); return false; }
  const dx = left() - x0;
  for (const p of bodies) { H.wakeOver(p.minx, p.maxx, p.maxy, 30); p.fly = { x: p.cx + dx, y: -p.hh * p.s - p.r - 16 }; H.wake(p); p.fresh = true; p.hang = null; }
  type.cursor = left() + width; word.x0 = left(); return true;
}

/* Bodies enter above the sheet, each above whatever is still falling there, so nothing is ever born
   inside something else and fast typing queues up in the air, not in a buffer. */
function pump() {
  let made = 0;
  while (type.queue.length && made < 2) {
    const it = type.queue[0], ch = it.ch;
    if (ch === '\n' || ch === ' ' || !ch.trim()) {
      endWord(it); type.seq.push({ cursor: type.cursor, word: type.word });
      if (ch === '\n') type.cursor = left(); else type.cursor += view.S0 * 0.2;
      type.word = null; type.queue.shift(); continue;
    }
    if (world.bodies.some(b => b.fly)) break;
    let air = 0; for (const b of world.bodies) if (b.fresh) air++;
    if (air >= 7) break;        // enough in the air already
    type.queue.shift(); if (spawn(it)) made++; else { type.cursor += view.S0 * 0.3; }
    if (/[.,;:!?]/.test(ch) && type.word) endWord(it, true);
  }
}
function endWord(it, keep) {
  const w = type.word; if (!w) return;
  if (it.last && it.last.word && it.last.word.replace(/[^A-Za-z]/g, '').toLowerCase() === w.info.word.replace(/[^A-Za-z]/g, '').toLowerCase()) { w.info = it.last; dressWord(w); }
  if (w.done === null) { w.done = world.time; if (w.info.length === 1) dressWord(w); }
}

/* ---------- things words do ---------- */
function centreOf(word) { let x = 0, y = 0, n = 0; for (const L of word.letters) for (const b of L.parts) if (!b.dead) { x += b.cx; y += b.cy; n++; } return n ? [x / n, y / n] : null; }
function enact(word) {
  const c = centreOf(word); if (!c) return;
  const mine = new Set(); for (const L of word.letters) for (const b of L.parts) mine.add(b);
  const v = word.verb, S = view.S0;
  if (v === 'push' || v === 'pull') {
    const sg = v === 'push' ? 1 : -1;
    for (const b of world.bodies) { if (mine.has(b) || b.falling) continue; const dx = b.cx - c[0], dy = b.cy - c[1], d = Math.hypot(dx, dy) || 1, k = sg * 7.5 / (1 + d / (S * 2.2)); H.kick(b, dx / d * k, dy / d * k * 0.5 - (sg > 0 ? 1.5 : 0), 0); }
    rings.push({ x: c[0], y: c[1], t0: world.time, R: S * 3.2, rev: sg < 0 }); view.shake += 5;
  }
  if (v === 'roll') for (const b of mine) H.kick(b, 3.5, -1.5, 0.045);
  if (v === 'jump') for (const b of mine) H.kick(b, (rnd() - 0.5) * 2, -8.5 - rnd() * 2, (rnd() - 0.5) * 0.02);
  if (v === 'drop') { for (const b of mine) H.kick(b, 0, 7, 0); view.shake += 6; }
  if (word.info.tags.includes('sharp')) for (const b of Array.from(mine)) crack(b, rnd() < 0.35 ? 2 : 1);
}
function relink(a, b) { for (const l of world.links) { if (l.a === a) l.a = b; if (l.b === a) l.b = b; } }
/* Break a body along a random line; cold bodies do this when hit, sharp words do it to themselves. */
function crack(b, times) {
  if (b.dead || b.dying || b.mt >= 0 || b.fly || b.n < 8) return;
  const a = rnd() * Math.PI, nx = Math.cos(a), ny = Math.sin(a), parts = H.split(b, nx, ny, (rnd() - 0.5) * 0.12 * Math.min(b.hw, b.hh) * 2);
  if (!parts) return;
  const k = world.bodies.indexOf(b), L = b.letter; b.dead = true;
  world.bodies.splice(k, 1, parts[0], parts[1]); world.sleepV++;
  if (L) L.parts.splice(L.parts.indexOf(b), 1, parts[0], parts[1]);
  const big = parts[0].area0 >= parts[1].area0 ? parts[0] : parts[1]; relink(b, big);
  if (b.hang) big.hang = b.hang;
  if (world.grab && world.grab.b === b) world.grab = null;
  const wx = b.ta * nx + b.tb * ny, wy = b.tc * nx + b.td * ny, wl = Math.hypot(wx, wy) || 1;
  parts.forEach((p, i) => { p.letter = L; const sg = i ? -1 : 1; H.kick(p, sg * wx / wl * 0.22, sg * wy / wl * 0.22 - 0.15, sg * 0.002); p.right = 0.5; });
  for (let i = 0; i < 6; i++) specks.push({ x: b.cx + (rnd() - 0.5) * b.s * 0.5, y: b.cy + (rnd() - 0.5) * b.s * 0.5, vx: (rnd() - 0.5) * 7, vy: -rnd() * 6, r: 1.5 + rnd() * 3.5, ink: b.ink, life: 1 });
  if (times > 1) crack(big, times - 1);
}

const bursts = [], rings = [], specks = [];
function landed(e) {
  const b = e.b, ref = 0.25 * view.S0 * view.S0, hit = Math.sqrt(b.mass / ref) * e.speed;
  if (hit > 4) view.shake = Math.min(26, view.shake + hit * 0.8);
  if (b.ch === '!') {         // an exclamation mark is an impulse: everything on the sheet is kicked
    for (const o of world.bodies) { if (o === b || o.falling) continue; const dx = o.cx - b.cx, dy = o.cy - b.cy, d = Math.hypot(dx, dy) || 1, k = 9 / (1 + d / (view.S0 * 2.5)); H.kick(o, dx / d * k * 0.6, -Math.abs(dy / d) * k - k * 0.5, (rnd() - 0.5) * 0.02); }
    rings.push({ x: b.cx, y: b.cy, t0: world.time, R: view.S0 * 4.5 }); view.shake = Math.min(30, view.shake + 14);
    bursts.push({ x: b.cx, y: b.maxy, R: view.S0 * 1.1, seed: b.inst.seed, t0: world.time });
  } else if (hit > 9 && b.mass > ref * 2.2) {       // a shouted or heavy letter lands: its neighbours jump
    for (const o of world.bodies) { if (o === b || o.falling) continue; const dx = o.cx - b.cx, dy = o.cy - b.cy, d = Math.hypot(dx, dy); if (d > b.s * 3) continue; const k = Math.min(2.4, hit * 0.12) / (1 + d / b.s); H.kick(o, Math.sign(dx) * k * 0.25, -k, (rnd() - 0.5) * 0.006); }
    const w = b.letter && b.letter.word; if (w && !w.burst) { w.burst = true; bursts.push({ x: b.cx, y: b.maxy - b.r, R: b.s * (0.62 + Math.min(0.4, hit * 0.015)), seed: b.inst.seed, t0: world.time }); }
  }
}

/* ---------- pressure ---------- */
const press = { target: 0 };
function setPress(t) { press.target = W.clamp(Math.round(t * 4) / 4, 0, 1); H.wakeAll(); hud(); }

/* ---------- lettering switch: bodies morph where they lie ---------- */
function setLettering(i) {
  const n = lettering.list.length; lettering.i = ((i % n) + n) % n; lettering.cur = lettering.list[lettering.i];
  const all = []; for (const w of type.words) for (const L of w.letters) all.push(L);
  all.sort((a, b) => main(a).cx - main(b).cx);       // the change sweeps across the heap from the left
  lettering.pending = all; hud();
}
function pumpLettering() {
  const t0 = performance.now(), src = lettering.cur; let done = 0;
  while (lettering.pending.length && done < 5 && performance.now() - t0 < 6) {
    const L = lettering.pending.shift(), parts = L.parts.filter(p => !p.dead && !p.dying); if (!parts.length) continue;
    const b0 = parts[0], variant = src.variants(L.ch) > 1 ? b0.inst.seed % src.variants(L.ch) : 0, g = src.glyph(L.ch, variant), o = H.outline(g);
    done++; if (!o) continue;
    if (parts.length === 1 && !b0.shard) { if (!b0.fly) { H.morphTo(b0, o, g); H.wake(b0); if (world.grab && world.grab.b === b0) world.grab = null; } continue; }
    // a cracked letter heals into the new lettering
    let x = 0, y = 0; for (const p of parts) { x += p.cx; y += p.cy; } x /= parts.length; y /= parts.length;
    const nb = H.makeBody(o, b0.inst, g); nb.ch = L.ch; nb.letter = L; nb.born = world.time; nb.fresh = false; nb.inst.mx = nb.inst.my = 1;
    dress(nb, L.word); nb.s = nb.sT * 0.45; H.place(nb, x, y, 0, 0, 0, 0);
    relink(main(L), nb); for (const p of parts) { p.dead = true; if (p.hang) nb.hang = p.hang; }
    L.parts = [nb]; world.bodies.push(nb);
  }
}

/* ---------- housekeeping ---------- */
/* When the sheet is about half ink, the floor gives way under the oldest word: it drops out of the
   frame and the heap above falls into the space. Letters stay poster-sized; the passage scrolls by
   falling. */
let lastCompact = 0;
function housekeep() {
  const now = world.time;
  for (const w of type.words) {
    if (w.enacted !== (w.verb || 'said') && w.done !== null && now - w.done > 0.25 && w.letters.every(L => L.parts.every(p => !p.fresh))) { w.enacted = w.verb || 'said'; enact(w); }
    if (w.info.tags.includes('grow') && w.grown < 1.55) { w.grown += 0.0016; for (const L of w.letters) for (const b of L.parts) b.sT = view.S0 * w.mood.size * b.inst.size * w.grown; }
  }
  for (const b of world.bodies) if (b.brittle && b.hit > 3.2 && now - b.born > 0.25) { crack(b, 1); break; }
  if (now - lastCompact < 0.5 || world.press > 0.05) return;
  // How full is the sheet? Footprints of every body against the area of the page.
  const page = (world.W - 2 * world.pad) * (world.H - 2 * world.pad), foot = b => 4 * (b.hw + H.PEN) * (b.hh + H.PEN) * b.sT * b.sT;
  let load = 0, alive = 0;
  for (const b of world.bodies) { if (b.falling || b.dying) continue; alive++; load += foot(b); }
  while ((load > page * 0.5 || alive > MAXB) && type.words.length > 2) {
    const w = type.words.shift(); lastCompact = now;
    for (const L of w.letters) for (const b of L.parts) {
      if (b.dead || b.dying) continue;
      load -= foot(b); alive--; b.falling = true; b.hang = null; b.float = 0; b.fly = null;
      H.wakeOver(b.minx, b.maxx, b.maxy, 30); H.kick(b, 0, 1.5, (rnd() - 0.5) * 0.004);
    }
    for (let k = world.links.length - 1; k >= 0; k--) if (world.links[k].a.falling || world.links[k].b.falling) world.links.splice(k, 1);
  }
}

/* ---------- pointer: grab and throw a letter, or drag the paper to tilt gravity ---------- */
const ptr = { down: false, x0: 0, tilt: 0 };
function inside(b, x, y) {
  let c = false; const X = b.x, Yy = b.y;
  for (let i = 0; i < b.n; i++) { const j = b.next[i]; if ((Yy[i] > y) !== (Yy[j] > y) && x < (X[j] - X[i]) * (y - Yy[i]) / (Yy[j] - Yy[i]) + X[i]) c = !c; }
  return c;
}
function bodyAt(x, y) {
  const bs = world.bodies;
  for (let k = bs.length - 1; k >= 0; k--) { const b = bs[k]; if (x < b.minx || x > b.maxx || y < b.miny || y > b.maxy || b.falling) continue; if (inside(b, x, y)) return b; }
  let best = null, bd = 1e9;
  for (const b of bs) { if (b.falling) continue; for (let i = 0; i < b.n; i++) { const d = Math.hypot(b.x[i] - x, b.y[i] - y) - b.r; if (d < bd) { bd = d; best = b; } } }
  return bd < 14 ? best : null;
}
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId); ptr.down = true; ptr.x0 = e.clientX; cv.classList.add('held');
  const b = bodyAt(e.clientX, e.clientY);
  if (b) { const w = new Float32Array(b.n), sg = Math.max(18, b.s * 0.4); for (let i = 0; i < b.n; i++) { const d = Math.hypot(b.x[i] - e.clientX, b.y[i] - e.clientY); w[i] = 0.2 + Math.exp(-d * d / (2 * sg * sg)); } world.grab = { b, w, tx: e.clientX, ty: e.clientY }; H.wake(b); }
});
cv.addEventListener('pointermove', e => {
  if (!ptr.down) return;
  if (world.grab) { world.grab.tx = e.clientX; world.grab.ty = e.clientY; }
  else ptr.tilt = W.clamp((e.clientX - ptr.x0) / 280, -1.15, 1.15);
});
const release = () => { ptr.down = false; ptr.tilt = 0; world.grab = null; cv.classList.remove('held'); };
cv.addEventListener('pointerup', release); cv.addEventListener('pointercancel', release);

/* ---------- printing ---------- */
function grainTile(seed, size, paper) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), im = x.createImageData(size, size), r = W.rng(seed), G = 12, lo = new Float32Array(G * G).map(() => r());
  const blot = (u, v) => { const fx = u * G, fy = v * G, i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, s = t => t * t * (3 - 2 * t), at = (p, q) => lo[((q % G + G) % G) * G + ((p % G + G) % G)]; return W.lerp(W.lerp(at(i, j), at(i + 1, j), s(a)), W.lerp(at(i, j + 1), at(i + 1, j + 1), s(a)), s(b)); };
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4, m = blot(i / size, j / size), q = r();
    let a;
    if (paper) { a = q < 0.02 ? 0.1 + r() * 0.16 : r() * 0.05 + m * 0.035; im.data[k] = 70; im.data[k + 1] = 50; im.data[k + 2] = 30; }
    else { a = q < 0.055 ? 0.3 + r() * 0.6 : q < 0.2 ? 0.1 + r() * 0.15 : m * m * 0.16 + r() * 0.05; im.data[k] = 242; im.data[k + 1] = 233; im.data[k + 2] = 215; }      // tooth: specks of bare paper in the ink
    im.data[k + 3] = a * 255;
  }
  x.putImageData(im, 0, 0);
  if (paper) { x.strokeStyle = 'rgba(90,70,40,.13)'; x.lineWidth = 0.7; for (let n = 0; n < 46; n++) { const px = r() * size, py = r() * size, a = r() * 6.28, l = 5 + r() * 16; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + (r() - 0.5) * 6, py + Math.sin(a) * l * 0.5 + (r() - 0.5) * 6, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); } }
  return c;
}
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = innerWidth, h = innerHeight, old = view.S0;
  view.dpr = dpr; world.W = w; world.H = h;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  for (const p of plates) { p.c.width = p.s.width = cv.width; p.c.height = p.s.height = cv.height; }
  view.stillV = -1;
  view.S0 = W.clamp(Math.sqrt(w * h) * 0.142, 64, 240);
  if (!view.fibre) { view.grain = grainTile(11, 256, false); view.fibre = grainTile(7, 256, true); view.tooth = document.createElement('canvas'); view.reg = plates.map((p, k) => ({ x: (rnd() - 0.5) * 3.4, y: (rnd() - 0.5) * 3.4, a: (rnd() - 0.5) * 0.0026, jx: 0, jy: 0 })); view.reg[KEY].x *= 0.3; view.reg[KEY].y *= 0.3; }
  const pc = view.paper; pc.width = cv.width; pc.height = cv.height; const px = pc.getContext('2d');
  px.fillStyle = PAPER; px.fillRect(0, 0, pc.width, pc.height); px.fillStyle = px.createPattern(view.fibre, 'repeat'); px.fillRect(0, 0, pc.width, pc.height);
  const tc = view.tooth; tc.width = cv.width; tc.height = cv.height; const tx = tc.getContext('2d'); tx.fillStyle = tx.createPattern(view.grain, 'repeat'); tx.fillRect(0, 0, tc.width, tc.height);
  view.idle = 0;
  if (old !== view.S0) for (const wd of type.words) if (wd.mood) for (const L of wd.letters) for (const b of L.parts) b.sT = view.S0 * wd.mood.size * b.inst.size * wd.grown;
  if (type.cursor < left()) type.cursor = left(); if (type.cursor > right()) type.cursor = left();
  H.wakeAll();
}

/* A body's printed outline: every particle moved out of its ink by the pen radius (plus `more`),
   rings joined with curves through the midpoints, corners kept where the lettering had them.
   Counters are rings wound the other way, so one nonzero fill prints the letter with its holes, and a
   counter the pen has closed simply fills in. (Stroking the outline with a round pen draws the same
   thing and costs about ten times as much.) */
let TX = new Float32Array(256), TY = new Float32Array(256);
function trace(c, b, more) {
  const x = b.x, y = b.y, n = b.n, pv = b.prev, nx = b.next, cr = b.mt > 0.5 && b.corner1 ? b.corner1 : b.corner, d = (b.r + more) * b.sgn;
  if (TX.length < n) { TX = new Float32Array(n * 2); TY = new Float32Array(n * 2); }
  for (let i = 0; i < n; i++) { const tx = x[nx[i]] - x[pv[i]], ty = y[nx[i]] - y[pv[i]], l = Math.sqrt(tx * tx + ty * ty) || 1; TX[i] = x[i] + ty / l * d; TY[i] = y[i] - tx / l * d; }
  for (let k = 0; k < b.start.length - 1; k++) {
    const a = b.start[k], e = b.start[k + 1]; if (e - a < 3) continue;
    c.moveTo((TX[e - 1] + TX[a]) / 2, (TY[e - 1] + TY[a]) / 2);
    for (let i = a; i < e; i++) {
      const j = i + 1 < e ? i + 1 : a, mx = (TX[i] + TX[j]) / 2, my = (TY[i] + TY[j]) / 2;
      if (cr[i]) { c.lineTo(TX[i], TY[i]); c.lineTo(mx, my); } else c.quadraticCurveTo(TX[i], TY[i], mx, my);
    }
    c.closePath();
  }
}
function star(c, x, y, R, seed, spin) {
  const r = W.rng(seed), n = 11 + r.int(0, 6); c.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = i / (n * 2) * 6.283 + spin, rad = R * (i % 2 ? 0.52 + r() * 0.12 : 0.82 + r() * 0.4); if (i) c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad * 0.8); else c.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad * 0.8); }
  c.closePath(); c.fill();
}

/* Print one body on its plate. Where it touches another body in the same ink, a hairline is knocked
   out around it first, so two letters of one colour never merge into a blot. */
function printBody(c, b) {
  let path = b.path; if (!path) { path = new Path2D(); trace(path, b, -0.5); if (b.asleep) b.path = path; }
  for (const o of world.bodies) {
    if (o === b || o.ink !== b.ink || o.maxx < b.minx || o.minx > b.maxx || o.maxy < b.miny || o.miny > b.maxy) continue;
    const k = new Path2D(); trace(k, b, 1.2);
    c.globalCompositeOperation = 'destination-out'; c.fill(k); c.globalCompositeOperation = 'source-over';
    break;
  }
  c.fill(path);
}
function render() {
  const dpr = view.dpr, w = world.W, h = world.H, t = world.time, pad = world.pad, bodies = world.bodies;
  if (view.stillV !== world.sleepV) {       // the sleeping heap changed: reprint it once
    view.stillV = world.sleepV;
    for (let k = 0; k < plates.length; k++) { const p = plates[k], c = p.sx; p.still = false; c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, cv.width, cv.height); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = c.strokeStyle = INK[k].css; c.lineJoin = c.lineCap = 'round'; }
    for (const b of bodies) if (b.asleep && b.n >= 3) { plates[b.ink].still = true; printBody(plates[b.ink].sx, b); }
  }
  for (let k = 0; k < plates.length; k++) {
    const p = plates[k], c = p.x; p.used = p.still;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, cv.width, cv.height);
    if (p.still) c.drawImage(p.s, 0, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = c.strokeStyle = INK[k].css; c.lineJoin = c.lineCap = 'round';
  }
  // yellow plate: the flood that rises with pressure, impact bursts, shock rings
  const yc = plates[Y].x, pr = world.press;
  if (pr > 0.004) {
    plates[Y].used = true; const e = pr * pr * (3 - 2 * pr), lvl = h - pad - e * (h - 2 * pad), amp = 26 * Math.sin(pr * Math.PI);
    yc.beginPath(); yc.moveTo(pad, h - pad);
    for (let x = pad; x <= w - pad + 1; x += 24) yc.lineTo(Math.min(x, w - pad), Math.max(pad, lvl + Math.sin(x * 0.011 + t * 2.1) * amp + Math.sin(x * 0.027 - t * 1.3) * amp * 0.4));
    yc.lineTo(w - pad, h - pad); yc.closePath(); yc.fill();
  }
  for (let k = bursts.length - 1; k >= 0; k--) {
    const b = bursts[k], a = t - b.t0; if (a > 3.2) { bursts.splice(k, 1); continue; }
    const s = a < 0.09 ? a / 0.09 * 1.18 : a < 0.2 ? 1.18 - (a - 0.09) / 0.11 * 0.18 : a < 2.4 ? 1 : Math.max(0, 1 - (a - 2.4) / 0.8);
    plates[Y].used = true; star(yc, b.x, b.y, b.R * s, b.seed, 0.2 + a * 0.05);
  }
  for (let k = rings.length - 1; k >= 0; k--) {
    const r = rings[k], a = (t - r.t0) / 0.7; if (a > 1) { rings.splice(k, 1); continue; }
    const e = 1 - (1 - a) * (1 - a), q = r.rev ? 1 - e : e;
    plates[Y].used = true; yc.lineWidth = Math.max(1, (1 - a) * view.S0 * 0.5); yc.beginPath(); yc.arc(r.x, r.y, r.R * q + 4, 0, 6.283); yc.stroke();
  }
  // threads: the ropes inside a word and the one a question hangs from, printed in the word's ink
  for (const p of plates) { p.x.lineWidth = 1.4; p.x.beginPath(); }
  for (const l of world.links) { if (!l.on || l.a.fly || l.b.fly) continue; const c = plates[l.a.ink].x; c.moveTo(l.a.cx, l.a.cy); c.lineTo(l.b.cx, l.b.cy); }
  for (const b of bodies) if (b.hang) { const c = plates[b.ink].x; c.moveTo(b.hang.ax, -4); c.lineTo(b.x[b.top], b.y[b.top]); }
  for (const p of plates) p.x.stroke();
  for (const b of bodies) if (!b.asleep && b.n >= 3) { plates[b.ink].used = true; printBody(plates[b.ink].x, b); }
  for (let k = specks.length - 1; k >= 0; k--) {
    const s = specks[k]; s.x += s.vx; s.y += s.vy; s.vy += 0.5; s.vx *= 0.98; s.life -= 0.035; if (s.life <= 0) { specks.splice(k, 1); continue; }
    const c = plates[s.ink].x; plates[s.ink].used = true; c.beginPath(); c.arc(s.x, s.y, s.r * s.life, 0, 6.283); c.fill();
  }
  // paper, then each plate multiplied on, out of register; a hard landing knocks the plates apart
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(view.paper, 0, 0);
  const sh = view.shake, sx = Math.sin(t * 71) * sh, sy = Math.cos(t * 57) * sh, loose = 1 + cx.state.tension * 1.6 + sh * 0.12;
  for (let k = 0; k < plates.length; k++) {
    const p = plates[k]; if (!p.used) continue;
    const g = view.reg[k];
    const a = g.a * loose, co = Math.cos(a), si = Math.sin(a), mx = cv.width / 2, my = cv.height / 2, ox = (g.x * loose + g.jx + sx) * dpr, oy = (g.y * loose + g.jy + sy) * dpr;
    ctx.setTransform(co, si, -si, co, mx - co * mx + si * my + ox, my - si * mx - co * my + oy);
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(p.c, 0, 0);
    g.jx *= 0.9; g.jy *= 0.9; if (sh > 3) { g.jx += (rnd() - 0.5) * sh * 0.25; g.jy += (rnd() - 0.5) * sh * 0.25; }
  }
  // tooth: specks where the ink did not take, one sheet of them over all the plates
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(view.tooth, 0, 0);
  view.shake *= 0.86; if (view.shake < 0.05) view.shake = 0;
  marks();
}
/* Printer's marks: crop marks, a registration target, the ink bar, and the caret as a drop mark. */
function marks() {
  const dpr = view.dpr, w = world.W, h = world.H, p = world.pad;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = 'multiply'; ctx.strokeStyle = ctx.fillStyle = INK[KEY].css; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [x, y, dx, dy] of [[p, p, -1, -1], [w - p, p, 1, -1], [p, h - p, -1, 1], [w - p, h - p, 1, 1]]) { ctx.moveTo(x + dx * 5, y); ctx.lineTo(x + dx * 17, y); ctx.moveTo(x, y + dy * 5); ctx.lineTo(x, y + dy * 17); }
  ctx.stroke();
  const tx = w / 2, ty = p / 2;
  INK.forEach((ink, k) => { ctx.fillStyle = ink.css; ctx.fillRect(tx - 28 + k * 14, ty - 4, 12, 8); });
  ctx.fillStyle = INK[KEY].css;
  if (world.press < 0.3) { const x = W.clamp(type.cursor + view.S0 * 0.2, p + 8, w - p - 8), y = p - 6, b = 5; ctx.beginPath(); ctx.moveTo(x - b, y - 9); ctx.lineTo(x + b, y - 9); ctx.lineTo(x, y); ctx.closePath(); ctx.fill(); }
}

function savePNG() {
  cv.toBlob(blob => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'writn-heap-' + Date.now() + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
}

/* ---------- slug and ticket ---------- */
function hud() {
  const s = lettering.cur, lvl = Math.round(press.target * 4);
  $('s-src').innerHTML = '<span class="dot" style="background:var(--red)"></span><span class="dot" style="background:var(--blue)"></span><span class="dot" style="background:var(--key)"></span> &nbsp;lettering <b>' + s.name.replace(/</g, '&lt;') + '</b> &nbsp;<i>' + (lettering.i + 1) + '/' + lettering.list.length + ' · ' + s.kind + '</i>';
  $('s-press').innerHTML = 'pressure <b>' + '●'.repeat(lvl) + '<i>' + '○'.repeat(4 - lvl) + '</i></b>';
  const box = $('srcs');
  if (box.childElementCount !== lettering.list.length) { box.innerHTML = ''; lettering.list.forEach((src, i) => { const a = document.createElement('a'); a.textContent = src.name; a.onclick = () => setLettering(i); box.appendChild(a); }); }
  Array.from(box.children).forEach((a, i) => a.classList.toggle('on', i === lettering.i));
  $('t-count').textContent = lettering.list.length + ' found';
}
function adopt(src) { if (!src) return; lettering.list = W.sources().concat(lettering.list.filter(s => !W.sources().includes(s))); setLettering(lettering.list.indexOf(src)); }
const dropper = W.dropTarget(adopt);
$('acts').addEventListener('click', e => {
  const act = e.target.dataset.act, cur = lettering.cur, base = W.sources().filter(s => s !== cur && s.kind === 'font'), other = base[Math.floor(Math.random() * base.length)];
  if (act === 'draw') W.drawPad(adopt);
  else if (act === 'open') dropper.pick();
  else if (other) { const made = act === 'breed' ? W.breed(cur, other) : W.mix(cur, other, 0.5); lettering.list.push(made); setLettering(lettering.list.length - 1); }
});

/* ---------- self-playing demo ---------- */
const demo = { on: false, press: false };
const LINES = [
  ['Every font you\'ve ever used is a box.', 1],
  ['No two of your e\'s match.', 0],
  ['LOUD loud quiet... whisper', 0],
  ['a sign painter\'s letters lean on each other', 1],
  ['HEAVY stone on warm honey', 0],
  ['cold glass can break. push! pull', 0],
  ['does graffiti care where the baseline is?', 1]
];
async function runDemo() {
  if (W.params.get('demo') === '0' || W.params.has('text')) return;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  demo.on = true;
  for (let i = 0; demo.on && !kb.user; i = (i + 1) % LINES.length) {
    if (!(await kb.type(LINES[i][0], { cps: 10 }))) return;
    kb.playing = true;
    await sleep(1500); if (!demo.on || kb.user) return;
    if (LINES[i][1]) {         // the showpiece: the heap swells to fill the sheet, then drops back
      demo.press = true; setPress(1); await sleep(5200); if (!demo.on || kb.user) return;
      setPress(0); demo.press = false; await sleep(2300); if (!demo.on || kb.user) return;
    } else await sleep(1300);
    if (!demo.on || kb.user) return;
    kb.clear(); await sleep(500);
  }
}

/* ---------- frame ---------- */
/* HEAP.stat() in the console: body counts and the cost of a frame in ms. */
const stat = { sim: 0, draw: 0 };
let acc = 0, lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016); lastT = now; acc = Math.min(acc + dt, (stat.sim > 9 ? 1.2 : 2.5) / 60);      // when the simulation is expensive, slow down rather than spiral
  cx.update(dt);
  const t0 = performance.now();
  while (acc >= 1 / 60 - 0.0005) {
    acc -= 1 / 60;
    const d = press.target - world.press; world.pressMoving = Math.abs(d) > 0.004;
    world.press = world.pressMoving ? world.press + W.clamp(d * 0.035, -0.012, 0.012) + Math.sign(d) * 0.0012 : press.target;
    world.press = W.clamp(world.press, 0, 1);
    const tl = ptr.down && !world.grab ? ptr.tilt : 0; if (Math.abs(tl - world.tilt) > 0.002) { world.tilt += (tl - world.tilt) * 0.12; H.wakeAll(); } else world.tilt = tl;
    pump(); pumpLettering(); H.step();
    for (const e of world.events) if (e.type === 'land') landed(e);
    world.events.length = 0;
    housekeep();
  }
  const t1 = performance.now();
  // Nothing moving, nothing to print: the sheet stays as it is.
  const busy = world.sleepV !== view.stillV || world.pressMoving || view.shake > 0 || bursts.length || rings.length || specks.length || type.queue.length || world.grab || world.bodies.some(b => !b.asleep);
  view.idle = busy ? 0 : view.idle + 1;
  if (view.idle > 3) return;
  render();
  stat.sim += (t1 - t0 - stat.sim) * 0.05; stat.draw += (performance.now() - t1 - stat.draw) * 0.05;
}
H.stat = () => ({ fill: +world.fill.toFixed(2), crush: +world.crush.toFixed(2), puff: +world.puff.toFixed(2), bodies: world.bodies.length, asleep: world.bodies.filter(b => b.asleep).length, particles: world.bodies.reduce((a, b) => a + b.n, 0), sim: +stat.sim.toFixed(2), draw: +stat.draw.toFixed(2), press: +world.press.toFixed(2), words: type.words.length });

addEventListener('resize', resize);
resize(); type.cursor = left(); hud();
requestAnimationFrame(frame);
runDemo();
})();
