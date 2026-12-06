/* Knobs that bend the ink after it is written. They act on the finished field of the whole passage, so a slice or a
   wave runs straight through every letter, whatever lettering it is.
   const k = new WritnKnobs(el, writer); k.set({ wave: 0.4 }); k.values */
(function () {
'use strict';
/* order matches fx[] in page.js */
const LIST = [['swell', 'Swell', -1], ['flip', 'Flip stress', 0], ['hollow', 'Hollow', 0], ['ribs', 'Ribs', 0], ['slice', 'Slice', 0], ['wave', 'Wave', 0], ['block', 'Block', 0], ['spike', 'Spike', 0]];
class Knobs {
  constructor(el, writer, o) {
    this.w = writer; this.o = o || {}; this.values = {}; this.el = {}; el.classList.add('knobs');
    for (const [k, name, min] of LIST) {
      const d = document.createElement('div'); d.className = 'knob'; d.innerHTML = `<div class="cap" role="slider" tabindex="0" aria-label="${name}" aria-valuemin="${min}" aria-valuemax="1"><i></i></div><span>${name}</span>`; el.appendChild(d); const c = d.firstElementChild; this.el[k] = c; this.values[k] = 0; let from = null;
      const move = v => { v = Math.max(min, Math.min(1, v)); if (Math.abs(v) < 0.025) v = 0; this.turn(k, v); if (this.o.touch) this.o.touch(k); };
      c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); from = { y: e.clientY, x: e.clientX, v: this.values[k] }; }); c.addEventListener('pointermove', e => { if (from) move(from.v + (from.y - e.clientY + e.clientX - from.x) / 130); }); for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, () => { from = null; });
      c.addEventListener('dblclick', () => move(0)); c.addEventListener('keydown', e => { const s = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key]; if (s) { e.preventDefault(); move(this.values[k] + s); } else if (e.key === 'Home' || e.key === 'Delete') move(0); });
      c.addEventListener('wheel', e => { if (document.activeElement !== c) return; e.preventDefault(); move(this.values[k] - Math.sign(e.deltaY) * 0.04); }, { passive: false }); this.turn(k, 0);
    }
  }
  turn(k, v) { this.values[k] = v; const c = this.el[k], min = LIST.find(q => q[0] === k)[2], a = min < 0 ? v * 135 : -135 + v * 270; c.style.setProperty('--a', a + 'deg'); c.classList.toggle('on', v !== 0); c.setAttribute('aria-valuenow', v.toFixed(2)); this.w.fx = LIST.map(q => this.values[q[0]] || 0); this.w.wake(); if (this.o.turned) this.o.turned(); }
  set(vals) { for (const [k] of LIST) this.turn(k, (vals && vals[k]) || 0); }
  /* Mostly modest, now and then one thing pushed to the end: neither broken nor boring (the rule is type-edfc's). */
  static roll(r) {
    const v = {}, pool = LIST.map(q => q[0]), n = r.int(1, 2); for (let i = 0; i < n; i++) { const k = pool.splice(r.int(0, pool.length - 1), 1)[0]; if ((k === 'ribs' && v.hollow) || (k === 'hollow' && v.ribs) || (k === 'block' && v.ribs)) continue; v[k] = r.range(0.12, 0.42); if (k === 'swell') v[k] *= r.chance(0.3) ? -0.5 : 1; }
    if (r.chance(0.2)) { const k = r.pick(Object.keys(v)); v[k] = k === 'swell' ? 0.45 : r.range(0.65, 0.95); } return v;
  }
}
window.WritnKnobs = Knobs;
})();
