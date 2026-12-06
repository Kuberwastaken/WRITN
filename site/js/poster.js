/* A page with no lines of type on it. Every word is a row, every letter is as wide and as tall as the room it
   is given, and the room moves: rows and columns swell toward the pointer and squeeze their neighbours.
   After PLANT_UEKI's elastic grids and Zach Reich's space-filling posters. */
(function () {
'use strict';
const M = window.WritnModel, N = M.N, K = M.SPAN / N;
const box = f => { let x0 = N, x1 = -1, y0 = N, y1 = -1; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (f[y * N + x] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 < 0 ? null : { x0: M.X0 + x0 * K, x1: M.X0 + (x1 + 1) * K, y0: M.Y0 + y0 * K, y1: M.Y0 + (y1 + 1) * K }; };
class Poster {
  constructor(el, model, o) {
    this.el = el; this.model = model; this.cv = el.querySelector('canvas'); this.ta = el.querySelector('textarea'); this.ink = new window.WritnInk(this.cv); this.ink.lines = 0; this.rows = []; this.t = 0; this.pt = null; this.at = { x: 0.3, y: 0.35, on: 0 }; this.o = Object.assign({ gap: 7, pull: 2.4 }, o); this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.ta.addEventListener('input', () => this.set(this.ta.value)); el.addEventListener('pointermove', e => { const r = this.cv.getBoundingClientRect(); this.pt = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; this.wake(); }); el.addEventListener('pointerleave', () => { this.pt = null; });
    new IntersectionObserver(e => { this.seen = e[e.length - 1].isIntersecting; this.wake(); }).observe(this.cv); new ResizeObserver(() => this.wake()).observe(this.cv);
  }
  setStyle(z) { this.z = z; return this.set(this.ta.value, true); }
  /* Keep letters that are still there; make the rest. */
  async set(text, all) {
    const old = this.rows.flat(), words = text.split(/\s+/).map(w => Array.from(w).filter(c => this.model.has(c))).filter(w => w.length).slice(0, 7), job = this.job = {}; const sd = this.model.info.sd, fresh = [];
    const rows = words.map((w, i) => w.map((ch, j) => { const was = !all && this.rows[i] && this.rows[i][j]; if (was && was.ch === ch) return was; const g = { ch, w: 0.02, slot: -1, seed: Math.random() * 99, z: this.z.map((v, k) => v + (Math.random() + Math.random() + Math.random() - 1.5) * sd[k] * 0.3) }; fresh.push(g); return g; }));
    const out = await this.model.write(fresh); if (this.job !== job) return; const keep = new Set(rows.flat()); for (const g of old) if (!keep.has(g)) this.ink.give(g.slot);
    out.forEach((f, i) => { const g = fresh[i]; g.box = box(f.field); g.slot = this.ink.take(); if (g.slot >= 0) this.ink.put(g.slot, f.field); if (all) g.w = 1; }); this.rows = rows; this.h = rows.map((_, i) => (this.h && this.h[i]) || 1); this.wake();
  }
  wake() { if (!this.raf) this.raf = requestAnimationFrame(t => this.frame(t)); }
  frame(now) {
    this.raf = 0; if (!this.seen || !this.rows.length) return; const dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now; if (!this.still) this.t += dt;
    const W = this.cv.clientWidth, H = this.cv.clientHeight, g = this.o.gap, e = 1 - Math.exp(-dt * 6), a = this.at, tx = this.pt ? this.pt.x : 0.5 + 0.42 * Math.sin(this.t * 0.43), ty = this.pt ? this.pt.y : 0.5 + 0.42 * Math.sin(this.t * 0.31 + 1); a.x += (tx - a.x) * e; a.y += (ty - a.y) * e;
    const pull = (c, p, s) => 1 + this.o.pull * Math.exp(-((c - p) ** 2) / s), n = this.rows.length, out = []; let sum = 0;
    const hs = this.rows.map((_, i) => { const v = pull((i + 0.5) / n, a.y, 0.035); this.h[i] += (v - this.h[i]) * (this.still ? 1 : e * 1.4); sum += this.h[i]; return this.h[i]; }); let y = g;
    this.rows.forEach((row, i) => {
      const rh = (H - g * (n + 1)) * hs[i] / sum, near = Math.exp(-(((y + rh / 2) / H - a.y) ** 2) / 0.12); let s = 0;
      row.forEach((l, j) => { const wide = l.box ? Math.max(0.16, l.box.x1 - l.box.x0) : 0.3, v = wide * (1 + (pull((j + 0.5) / row.length, a.x, 0.03) - 1) * near); l.w += (v - l.w) * (this.still ? 1 : e * 1.6); s += l.w; }); let x = g; const rw = W - g * (row.length + 1);
      for (const l of row) { const w = rw * l.w / s, b = l.box; if (b && l.slot >= 0) { const sx = w / (b.x1 - b.x0), sy = rh / (b.y1 - b.y0); out.push({ slot: l.slot, x: x - b.x0 * sx, y: y - b.y0 * sy, size: 1, sx, sy }); } x += w + g; } y += rh + g;
    });
    this.ink.draw(out, { soft: 0.7 }); if (!this.still || this.pt) this.raf = requestAnimationFrame(t => this.frame(t));
  }
}
window.WritnPoster = Poster;
})();
