/* Points you can pull.
   In a font editor a point belongs to one outline: move it and that corner of that letter moves. Here nothing owns
   an outline, so pulling a point asks the model a question: what style would put the edge there? The answer is a new
   set of 64 numbers, and every letter on the page is rewritten in it.

   const p = new WritnPoints(el, writer, model, { get: () => z, set: z => {...} }); p.show(true); */
(function () {
'use strict';
const M = window.WritnModel, N = M.N, K = M.SPAN / N;
const MS = { 1: [[3, 2]], 2: [[2, 1]], 3: [[3, 1]], 4: [[1, 0]], 5: [[1, 0], [3, 2]], 6: [[2, 0]], 7: [[3, 0]], 8: [[0, 3]], 9: [[0, 2]], 10: [[0, 3], [2, 1]], 11: [[0, 1]], 12: [[1, 3]], 13: [[1, 2]], 14: [[2, 3]] };

/* Field -> closed outlines in em. */
function outlines(f) {
  const next = new Map(), at = new Map(), P = (i, j, d) => { const id = (j * N + i) * 2 + d; if (!at.has(id)) { const a = f[j * N + i], b = d ? f[(j + 1) * N + i] : f[j * N + i + 1], t = a / (a - b); at.set(id, d ? [i, j + t] : [i + t, j]); } return id; };
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const c = (f[j * N + i] > 0 ? 8 : 0) | (f[j * N + i + 1] > 0 ? 4 : 0) | (f[(j + 1) * N + i + 1] > 0 ? 2 : 0) | (f[(j + 1) * N + i] > 0 ? 1 : 0); if (!MS[c]) continue;
    const e = k => k === 0 ? P(i, j, 0) : k === 1 ? P(i + 1, j, 1) : k === 2 ? P(i, j + 1, 0) : P(i, j, 1); for (const [a, b] of MS[c]) next.set(e(a), e(b));
  }
  const out = [], done = new Set();
  for (const s of next.keys()) { const loop = []; let id = s; while (id !== undefined && !done.has(id)) { done.add(id); const p = at.get(id); loop.push([M.X0 + (p[0] + 0.5) * K, M.Y0 + (p[1] + 0.5) * K]); id = next.get(id); } if (loop.length > 9) out.push(loop); }
  return out;
}
/* The few points that carry the shape (Douglas and Peucker, on a loop). */
function carry(loop, tol) {
  const far = (a, b) => { let m = 0, k = -1; const [x0, y0] = loop[a % loop.length], [x1, y1] = loop[b % loop.length], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy); for (let i = a + 1; i < b; i++) { const [x, y] = loop[i % loop.length], d = l < 1e-6 ? Math.hypot(x - x0, y - y0) : Math.abs(dx * (y - y0) - dy * (x - x0)) / l; if (d > m) { m = d; k = i; } } return [m, k]; };
  const keep = []; const go = (a, b) => { const [m, k] = far(a, b); if (m > tol) { go(a, k); keep.push(k); go(k, b); } }; let s = 0; loop.forEach((p, i) => { if (p[1] < loop[s][1]) s = i; }); const n = loop.length, [, o] = far(s, s + n); if (o < 0) return []; keep.push(s); go(s, o); keep.push(o); go(o, s + n);
  return keep.map(i => loop[i % n]);
}

class Points {
  constructor(el, writer, model, o) {
    this.el = el; this.w = writer; this.m = model; this.o = o; this.on = false; this.cv = document.createElement('canvas'); this.cv.style.pointerEvents = 'none'; el.appendChild(this.cv); this.cx = this.cv.getContext('2d'); this.hot = null; this.held = null; this.cache = new WeakMap();
    const was = writer.o.onFrame; writer.o.onFrame = x => { if (was) was(x); this.draw(); };
    el.addEventListener('pointermove', e => { if (!this.on) return; const p = this.local(e); if (this.held) { this.held.to = p; return; } const h = this.near(p, e.pointerType === 'touch' ? 20 : 11); if ((h && h.id) !== (this.hot && this.hot.id)) { this.hot = h; el.classList.toggle('grab', !!h); this.draw(); } });
    el.addEventListener('pointerdown', e => { if (!this.on) return; const p = this.local(e), h = this.near(p, e.pointerType === 'touch' ? 22 : 12); if (!h) return; e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); this.grab(h, p); }, true);
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, e => { if (this.held) { e.preventDefault(); this.held = null; el.classList.remove('pull'); if (o.end) o.end(); this.draw(); this.skip = true; setTimeout(() => { this.skip = false; }, 60); } });
    el.addEventListener('click', e => { if (this.skip) e.preventDefault(); }, true);
    el.addEventListener('touchstart', e => { if (this.on && e.touches.length === 1 && this.near(this.local(e.touches[0]), 22)) e.preventDefault(); }, { passive: false });
  }
  local(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  show(on) { this.on = on; this.hot = this.held = null; this.draw(); }
  of(l) { let c = this.cache.get(l.field); if (!c) { c = outlines(l.field).flatMap(q => carry(q, 0.014)); this.cache.set(l.field, c); } return c; }
  toPage(l, p) { const s = Math.sin(l.rot || 0), c = Math.cos(l.rot || 0); return this.w.seen2(l.x + l.size * (c * p[0] - s * p[1]), l.y + l.size * (s * p[0] + c * p[1])); }
  toLetter(l, p) { const x = (p[0] - l.x) / l.size, y = (p[1] - l.y) / l.size, s = Math.sin(l.rot || 0), c = Math.cos(l.rot || 0); return [c * x + s * y, -s * x + c * y]; }
  letters() { const L = this.w.live().filter(l => l.field && l.slot >= 0 && l.size); return L.length > 18 || this.covered ? [] : L; }
  /* Knobs that move the edge itself leave nothing to hold. Slice and wave only move the page, so points ride along. */
  get covered() { const f = this.w.fx; return !!f && [0, 1, 2, 3, 6, 7].some(i => f[i]); }
  visible(l) {
    const all = this.of(l);
    if (l.size >= 200) return all;
    const keep = [];
    for (const q of all) if (!keep.some(p => Math.hypot(p[0]-q[0],p[1]-q[1])*l.size < 15)) keep.push(q);
    return keep;
  }
  near(p, r) { let best = null, d = r; for (const l of this.letters()) this.visible(l).forEach((q, i) => { const a = this.toPage(l, q), k = Math.hypot(a[0] - p[0], a[1] - p[1]); if (k < d) { d = k; best = { l, q, i, id: l.born + ':' + i }; } }); return best; }
  async grab(h, p) {
    const held = this.held = { l: h.l, from: h.q, to: p, rest: this.of(h.l).filter(q => Math.hypot(q[0] - h.q[0], q[1] - h.q[1]) > 0.14) }; this.hot = null; this.el.classList.add('pull'); if (this.o.start) this.o.start();
    const z = Float32Array.from(this.o.get()), z0 = z.slice(), sd = this.m.info.sd, mean = this.m.info.mean, m1 = new Float32Array(z.length), m2 = new Float32Array(z.length), base = this.w.styleFor(held.l, [z, z, z, z]).map(s => s.map((v, i) => v - z[i])); let t = 0;
    while (this.held === held && this.w.letters.includes(held.l)) {
      const to = this.toLetter(held.l, held.to); to[0] = Math.max(M.X0 + 0.06, Math.min(M.X0 + M.SPAN - 0.06, to[0])); to[1] = Math.max(M.Y0 + 0.06, Math.min(M.Y0 + M.SPAN - 0.06, to[1]));
      const ask = [[...to, 1]].concat(held.rest.map(q => [...q, 0.5 / held.rest.length]));
      for (let k = 0; k < 2; k++) { const g = await this.m.pull(held.l.ch, z, base, ask); t++; for (let i = 0; i < z.length; i++) { const d = g[i] * sd[i] + 0.012 * (z[i] - z0[i]); m1[i] = 0.8 * m1[i] + 0.2 * d; m2[i] = 0.98 * m2[i] + 0.02 * d * d; const s = 0.11 * (m1[i] / (1 - 0.8 ** t)) / (Math.sqrt(m2[i] / (1 - 0.98 ** t)) + 1e-6); z[i] = Math.max(mean[i] - 3 * sd[i], Math.min(mean[i] + 3 * sd[i], z[i] - s * sd[i])); } }
      this.o.set(Float32Array.from(z)); while (this.w.busy) await new Promise(r => setTimeout(r, 4)); await new Promise(requestAnimationFrame);
    }
  }
  draw() {
    const d = Math.min(2, devicePixelRatio || 1), w = this.el.clientWidth, h = this.el.clientHeight, c = this.cx; if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(h * d)) { this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d); }
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); if (!this.on) return; const css = getComputedStyle(this.el), paper = css.getPropertyValue('--paper').trim(), text = css.getPropertyValue('--text').trim(), sig = css.getPropertyValue('--sig').trim(); let n = 0;
    c.lineWidth = 1.1; for (const l of this.letters()) this.visible(l).forEach((q, i) => { const [x, y] = this.toPage(l, q), hot = this.hot && this.hot.id === l.born + ':' + i, s = hot ? 5 : l.size < 200 ? 2 : 3; c.fillStyle = hot ? sig : paper; c.strokeStyle = hot ? sig : text; c.fillRect(x - s, y - s, s * 2, s * 2); c.strokeRect(x - s, y - s, s * 2, s * 2); n++; });
    if (this.held) { const l = this.held.l, t = this.toLetter(l, this.held.to); let b = null, m = 9; for (const o of outlines(l.field)) for (const q of o) { const k = Math.hypot(q[0] - t[0], q[1] - t[1]); if (k < m) { m = k; b = q; } } c.strokeStyle = c.fillStyle = sig; c.lineWidth = 1.5; if (b) { const [x, y] = this.toPage(l, b); c.beginPath(); c.moveTo(x, y); c.lineTo(this.held.to[0], this.held.to[1]); c.stroke(); c.fillRect(x - 3, y - 3, 6, 6); } c.beginPath(); c.arc(this.held.to[0], this.held.to[1], 6, 0, 7); c.stroke(); }
    this.count = n;
  }
}
window.WritnPoints = Points;
})();
