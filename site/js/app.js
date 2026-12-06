/* Shared by every page: loading the model once, colours from CSS, typing on a canvas, written headings. */
(function () {
'use strict';
const A = window.WritnApp = {};
const root = document.currentScript.dataset.root || '';
A.root = root;
const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
A.rgb = css => { ctx.fillStyle = '#000'; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0] / 255, d[1] / 255, d[2] / 255]; };
/* Paper, ink and contour colour come from the element, so a section sets them in CSS. */
A.paint = writer => { const s = getComputedStyle(writer.cv), v = (n, d) => A.rgb((s.getPropertyValue(n) || d).trim()); Object.assign(writer.ink.colours, { paper: v('--paper', '#fff'), body: v('--ink', '#1b2be0'), live: v('--mark', '#e4ff3c'), line: v('--contour', '#7f89ee') }); writer.wake(); };
A.painted = []; matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { A.painted.forEach(A.paint); A.heads && A.heads(); });

let loading = null;
A.model = () => loading || (loading = window.WritnModel.load(root + 'model/').then(async m => {
  const b = new Int8Array(await fetch(root + 'model/places.bin?v=' + m.info.steps).then(r => r.arrayBuffer())), k = m.info.placeScale, Z = window.WritnModel.Z;
  m.places = m.info.places.map((p, i) => Object.assign(p, { z: Float32Array.from(b.subarray(i * Z, i * Z + Z), v => v * k) })); m.place = n => m.places.find(p => p.n === n); return m;
}));

/* <label class="write"><canvas></canvas><textarea></textarea></label> -> Writer */
A.writer = function (el, model, o) {
  const cv = el.querySelector('canvas'), ta = el.querySelector('textarea'); const w = new window.WritnWriter(cv, model, o); A.paint(w); A.painted.push(w); if (!ta) return w;
  const car = document.createElement('i'); car.className = 'caret'; el.appendChild(car);
  const place = () => { const c = w.caretAt(ta.selectionStart); if (!c) return; car.style.height = c.size * 0.95 + 'px'; car.style.transform = `translate(${c.x}px, ${c.y - c.size * 0.76}px)`; };
  w.o.onFrame = (f => x => { if (document.activeElement === ta) place(); f && f(x); })(w.o.onFrame);
  const sync = () => { const a = Array.from(w.text), b = Array.from(ta.value.replace(/\r/g, '')); let i = 0, j = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++; for (let k = a.length - j - 1; k >= i; k--) w.erase(k); let at = i; for (const ch of b.slice(i, b.length - j)) if (w.insert(ch, at)) at++; if (w.text !== ta.value) { const p = ta.selectionStart; ta.value = w.text; ta.setSelectionRange(p, p); } if (w.caret && at > i) w.ripple(w.caret.x, w.caret.y); };
  ta.addEventListener('input', () => { w.touched = true; sync(); }); ta.addEventListener('focus', () => w.wake()); for (const e of ['keyup', 'pointerup']) ta.addEventListener(e, () => w.wake());
  el.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || w.o.calm) return; const r = cv.getBoundingClientRect(); w.push = { x: e.clientX - r.left, y: e.clientY - r.top }; w.wake(); }); el.addEventListener('pointerleave', () => { w.push = null; w.wake(); });
  w.type = t => { ta.value = t; sync(); }; w.start = t => { ta.value = t; return w.setText(t); }; return w;
};

/* Headings are written too. One hidden canvas makes them in turn; <canvas class="head" data-say="..." data-in="Family"> receives them. */
A.headings = async function (model) {
  const host = document.createElement('div'); host.className = 'write'; host.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;z-index:-1'; host.innerHTML = '<canvas></canvas>'; document.body.appendChild(host);
  const w = new window.WritnWriter(host.firstChild, model, { align: 'left', pad: 4, context: false, soft: 0.016, max: 400 }); w.ink.lines = 0; w.still = true;
  let token = 0; const one = async (c, again) => {
    if (!c.clientWidth || !c.dataset.say) return; host.style.width = c.clientWidth + 'px'; host.style.height = c.clientHeight + 'px'; const s = getComputedStyle(c), v = n => A.rgb(s.getPropertyValue(n).trim()); w.ink.colours = { paper: v('--paper'), body: v('--ink'), live: v('--ink'), line: v('--ink') };
    w.o.align = c.dataset.align || 'left'; w.o.max = +c.dataset.max || 400; const p = model.place(c.dataset.in) || model.places[0]; w.setHand(p.z, { snap: true }); await w.setText(c.dataset.say); while (w.busy) await new Promise(r => setTimeout(r, 8)); w.place(); w.seen = true; for (const l of w.letters) { l.born = -1e9; } await w.picture(); w.ink.draw(w.letters.filter(l => l.slot >= 0), { soft: Math.max(0.5, w.size * w.o.soft) });
    c.width = w.cv.width; c.height = w.cv.height; c.getContext('2d').drawImage(w.cv, 0, 0);
  };
  A.heads = async () => { const my = ++token; for (const c of document.querySelectorAll('canvas.head')) { if (my !== token) return; await one(c); } };
  let queue = A.heads(), t = 0; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { queue = queue.then(A.heads); }, 250); });
  document.querySelectorAll('canvas.head').forEach(c => c.addEventListener('pointerenter', () => { queue = queue.then(() => one(c)); })); await queue;
};
A.save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
})();
