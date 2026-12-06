(async function () {
'use strict';
const A = window.WritnApp, R = window.WritnRead, $ = s => document.querySelector(s);
const sheet = $('#sheet'), cv = sheet.firstElementChild, cx = cv.getContext('2d');
const say = (t, bad) => { $('#say').textContent = t; $('#say').classList.toggle('bad', !!bad); };
const PASSAGE = 'the quick brown fox jumps\nover a lazy dog while my\nHAND keeps Going 12345';
const TIP = {
  pen: 'Draw the words on the lines: your handwriting, a tag, block capitals, anything. Joined is fine.',
  photo: 'A shop sign, a poster, graffiti, a page of writing. Flat, sharp and evenly lit reads best. Then type what it says, with the same line breaks.',
  font: 'A font file, to see what the model makes of it. It reads 22 letters and writes the rest itself.'
};
let tab = 'pen', strokes = [], photo = null, fontName = null, result = null, model = null, hand = null, samples = [];
let W = 0, H = 0, view = { x: 0, y: 0, k: 1 }; const dropped = new Set();
const rows = () => $('#words').value.split('\n').map(s => s.trim()).filter(Boolean);
const guides = () => { const n = Math.max(1, rows().length), p = (H - 30) / n; return Array.from({ length: n }, (_, i) => ({ y: 20 + p * i + p * 0.72, em: Math.min(p * 0.74, W / 11) })); };
$('#words').value = PASSAGE;

/* ---- the sheet ---- */
function inkTo(c, colour) {
  c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = colour;
  for (const s of strokes) {
    if (s.length === 1) { c.beginPath(); c.arc(s[0][0], s[0][1], s[0][2] / 2, 0, 7); c.fill(); }
    for (let i = 1; i < s.length; i++) { c.lineWidth = s[i][2]; c.beginPath(); c.moveTo(s[i - 1][0], s[i - 1][1]); c.lineTo(s[i][0], s[i][1]); c.stroke(); }
  }
}
function draw() {
  const d = Math.min(2, devicePixelRatio || 1); W = sheet.clientWidth; H = sheet.clientHeight; cv.width = W * d; cv.height = H * d;
  cx.setTransform(d, 0, 0, d, 0, 0); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); view = { x: 0, y: 0, k: 1 };
  const rule = (y, c) => { cx.strokeStyle = c; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(0, y); cx.lineTo(W, y); cx.stroke(); };
  if (tab === 'pen') {
    const r = rows();
    guides().forEach((l, i) => { rule(l.y - l.em * 0.5, '#eceded'); rule(l.y, '#bfc2c4'); if (!result) { cx.fillStyle = '#595d61'; cx.font = '14px Arial'; cx.fillText(r[i] || '', 24, l.y + l.em * 0.3 + 12); } });
    inkTo(cx, '#1b2be0');
  } else if (tab === 'photo' && photo) {
    const k = Math.min((W - 20) / photo.width, (H - 20) / photo.height); view = { k, x: (W - photo.width * k) / 2, y: (H - photo.height * k) / 2 };
    cx.drawImage(photo, view.x, view.y, photo.width * k, photo.height * k);
  } else if (tab === 'font' && fontName) {
    cx.fillStyle = '#17181a'; cx.font = `${Math.min(96, W / 9)}px "${fontName}"`; ['aegnorst', 'dhybk', 'SRHEAGM25'].forEach((t, i) => cx.fillText(t, 40, H * (0.3 + i * 0.25)));
  } else { cx.fillStyle = '#595d61'; cx.font = '18px Arial'; cx.fillText(tab === 'photo' ? 'Drop or paste a picture, or choose a file' : 'Drop a font here, or choose a file', 40, 60); }
  if (result && tab !== 'font') result.samples.forEach((s, i) => {
    const b = s.box, x = view.x + b.x * view.k, y = view.y + b.y * view.k, w = b.w * view.k, h = b.h * view.k, off = dropped.has(i);
    cx.strokeStyle = off ? '#bfc2c4' : '#17181a'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(x - 1.5, y + h + 5); cx.lineTo(x - 1.5, y + h + 9.5); cx.lineTo(x + w + 1.5, y + h + 9.5); cx.lineTo(x + w + 1.5, y + h + 5); cx.stroke();     // a bracket under each letter found
    cx.fillStyle = off ? '#9a9ea1' : '#17181a'; cx.font = '12px Arial'; cx.textAlign = 'center'; cx.fillText(s.ch, x + w / 2, y + h + 22); cx.textAlign = 'left';
    if (off) { cx.strokeStyle = '#f2460d'; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + w, y + h); cx.stroke(); }
  });
}
const stale = () => { if (result) { result = null; dropped.clear(); } $('#read').textContent = 'Read it'; };
new ResizeObserver(() => {
  if (sheet.clientWidth === W && sheet.clientHeight === H) return;
  if (tab === 'pen' && W && strokes.length) { const a = sheet.clientWidth / W, b = sheet.clientHeight / H; strokes = strokes.map(s => s.map(p => [p[0] * a, p[1] * b, p[2]])); stale(); }
  draw();
}).observe(sheet);

const at = e => { const r = cv.getBoundingClientRect(), w = +$('#pen').value; return [e.clientX - r.left, e.clientY - r.top, e.pointerType === 'pen' ? w * (0.45 + e.pressure * 1.1) : w]; };
let on = false;
cv.addEventListener('pointerdown', e => {
  if (busy) return;
  if (result && tab !== 'font') {
    const [x, y] = at(e), i = result.samples.findIndex(s => { const b = s.box; return x > view.x + b.x * view.k - 4 && x < view.x + (b.x + b.w) * view.k + 4 && y > view.y + b.y * view.k - 4 && y < view.y + (b.y + b.h) * view.k + 26; });
    if (i >= 0) { if (dropped.has(i)) dropped.delete(i); else dropped.add(i); draw(); found(); return; }
  }
  if (tab !== 'pen') return;
  stale(); on = true; cv.setPointerCapture(e.pointerId); strokes.push([at(e)]); draw(); if (model) say('Press Read it when the lines are full.');
});
cv.addEventListener('pointermove', e => {
  if (!on) return; const s = strokes[strokes.length - 1]; cx.lineCap = 'round'; cx.strokeStyle = '#1b2be0';
  for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const p = at(q), l = s[s.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1) continue; cx.lineWidth = p[2]; cx.beginPath(); cx.moveTo(l[0], l[1]); cx.lineTo(p[0], p[1]); cx.stroke(); s.push(p); }
});
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, () => { on = false; });
$('#undo').onclick = () => { strokes.pop(); stale(); draw(); };
$('#wipe').onclick = () => { strokes = []; photo = null; stale(); draw(); };
$('#words').addEventListener('input', () => { stale(); draw(); });

function setTab(t) {
  tab = t; stale(); document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === t)));
  $('#tip').textContent = TIP[t]; $('#wordsl').hidden = t === 'font'; $('#penl').hidden = $('#undo').hidden = t !== 'pen'; $('#wipe').hidden = t === 'font'; $('#pick').hidden = t === 'pen';
  $('#file').accept = t === 'font' ? '.ttf,.otf,.woff,.woff2' : 'image/*'; sheet.classList.toggle('photo', t !== 'pen');
  if (t === 'photo' && $('#words').value === PASSAGE) $('#words').value = ''; if (t === 'pen' && !$('#words').value.trim()) $('#words').value = PASSAGE; draw();
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
$('#pick').onclick = () => $('#file').click(); $('#file').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
async function take(f) {
  if (!f) return;
  try {
    if (/\.(ttf|otf|woff2?)$/i.test(f.name)) { setTab('font'); const n = 'given' + Date.now(), face = new FontFace(n, await f.arrayBuffer()); await face.load(); document.fonts.add(face); fontName = n; $('#name').value = f.name.replace(/\.[^.]+$/, '').slice(0, 40); draw(); say('Press Read it.'); }
    else if (/\.(writn|json)$/i.test(f.name)) openHand(await f.text());
    else if (/^image\//.test(f.type)) { setTab('photo'); photo = await createImageBitmap(f, { imageOrientation: 'from-image' }); draw(); if ($('#words').value.trim()) say('Press Read it.'); else { say('Now type what it says.'); $('#words').focus(); } }
    else say('That isn’t a picture, a font or a saved style.', true);
  } catch (e) { say('Couldn’t open ' + f.name + '. Try a JPG, PNG, TTF or OTF.', true); }
}
addEventListener('dragover', e => { e.preventDefault(); sheet.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) sheet.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); sheet.classList.remove('over'); take(e.dataTransfer.files[0]); });
addEventListener('paste', e => { const f = e.clipboardData.files[0]; if (f) { e.preventDefault(); take(f); } });
let writer = null, stop = false, busy = false;
setTab('pen');

try { model = await A.model(); } catch (e) { say('This needs WebGL2 and could not start: ' + e.message, true); return; }
say('Ready when you are.'); $('#read').disabled = $('#mine').disabled = false; A.headings(model);

/* ---- reading ---- */
const kept = () => result.samples.filter((s, i) => !dropped.has(i));
function found() { const n = kept().length, u = new Set(kept().map(s => s.ch)).size; say(`${n} letters found, ${u} different. Click any that are wrong to leave them out.`); $('#read').textContent = 'Learn from these'; $('#read').disabled = n < 1; }
$('#read').onclick = async () => {
  if (busy) return; if (result) return learn(kept(), result.rhythm);
  if (tab === 'font') { if (!fontName) return say('Choose a font file first.', true); return learn(R.font(model, fontName), null); }
  if (tab === 'photo' && !photo) return say('Choose a picture first.', true);
  if (tab === 'pen' && !strokes.length) return say('Write something on the sheet first.', true);
  if (!rows().length) return say('Type what it says first.', true);
  $('#read').disabled = true; say('Reading…'); await new Promise(r => setTimeout(r, 30));
  const o = { onStep: async s => { say(`Read line ${s.line} of ${s.lines}`); await new Promise(requestAnimationFrame); } };
  try {
    let src = photo, text = rows();
    if (tab === 'pen') {
      src = document.createElement('canvas'); src.width = W * 2; src.height = H * 2; const c = src.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W * 2, H * 2); c.scale(2, 2); inkTo(c, '#000');
      const g = guides(); text = text.filter((_, i) => strokes.some(s => s.some(p => Math.abs(p[1] - (g[i].y - g[i].em * 0.3)) < g[i].em * 0.45)));   // lines left blank are not read
    }
    if (!text.length) throw new Error('nothing on the lines');
    const r = await R.image(model, src, text.join('\n'), o); if (!r.samples.length) throw new Error('no letters');
    if (tab === 'pen') for (const s of r.samples) for (const k in s.box) s.box[k] /= 2;
    result = r; dropped.clear(); r.samples.forEach((s, i) => { if (s.sure < 0.004) dropped.add(i); }); draw(); found();
  } catch (e) { console.warn('WRITN could not read the page:', e); result = null; say('Couldn’t match the words to the ink. Check the line breaks, or try a clearer picture.', true); }
  $('#read').disabled = false;
};
/* The cursive this project started from, scanned from Kuber's assignments. */
$('#mine').onclick = () => {
  const G = 128, PX = G / 1.5, c = document.createElement('canvas'); c.width = c.height = G; const x = c.getContext('2d', { willReadFrequently: true });
  const D = window.WRITN_HAND, out = [], k = 0.7 / Math.max(...D.chars.H[0].p.flat().map(p => -p[1])) * PX;
  for (const ch of model.chars) for (const v of D.chars[ch] || []) {
    x.clearRect(0, 0, G, G); x.beginPath(); for (const poly of v.p) { poly.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](0.34 * PX + p[0] * k, PX + p[1] * k)); x.closePath(); } x.fill('evenodd');
    const a = x.getImageData(0, 0, G, G).data, m = new Float32Array(G * G); for (let i = 0; i < m.length; i++) m[i] = a[i * 4 + 3] / 255; out.push({ ch, field: R.fieldOf(m), sure: 1 });
  }
  $('#name').value = 'Kuber’s cursive'; learn(out, { gap: 0.035, space: 0.34, drift: 0.016, lean: 0.016, scale: 0.022 });
};

/* ---- learning ---- */
const abc = $('#abc'), SHOW = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&?!';
const tile = document.createElement('canvas'); tile.width = tile.height = 64; const tc = tile.getContext('2d'), im = tc.createImageData(64, 64);
async function sheetOf(h) {
  const out = await model.write(Array.from(SHOW).map(ch => ({ ch, z: h.zs })), h), w = abc.clientWidth, d = Math.min(2, devicePixelRatio || 1), cols = Math.max(7, Math.min(13, Math.floor(w / 74))), s = w / cols, hh = Math.ceil(SHOW.length / cols) * s * 0.98;
  if (abc.width !== Math.round(w * d)) { abc.style.height = hh + 'px'; abc.width = Math.round(w * d); abc.height = Math.round(hh * d); }
  const shownInk = A.rgb(getComputedStyle(abc).getPropertyValue('--text').trim()).map(v => v * 255), newInk = A.rgb(getComputedStyle(abc).getPropertyValue(matchMedia('(prefers-color-scheme: dark)').matches ? '--contour' : '--ink').trim()).map(v => v * 255);
  const c = abc.getContext('2d'), has = new Set(samples.map(q => q.ch)); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, hh); c.imageSmoothingQuality = 'high';
  out.forEach((g, i) => {
    const col = (has.has(g.ch) ? shownInk : newInk), r = window.WritnSet.reachOf(g.field), q = s * 1.42;
    for (let k = 0; k < 4096; k++) { im.data[k * 4] = col[0]; im.data[k * 4 + 1] = col[1]; im.data[k * 4 + 2] = col[2]; im.data[k * 4 + 3] = Math.max(0, Math.min(1, g.field[k] * 7 + 0.5)) * 255; }
    tc.putImageData(im, 0, 0); c.drawImage(tile, (i % cols + 0.5) * s - ((r.x0 + r.x1) / 2 + 0.3) / 1.5 * q, Math.floor(i / cols) * s * 0.98 - q * 0.16, q, q);
  });
}
function curve(l, total) {
  const c = $('.curve'), d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight, x = c.getContext('2d'); c.width = w * d; c.height = h * d; x.scale(d, d);
  const s = l.map((_, i) => { const a = l.slice(Math.max(0, i - 4), i + 1); return a.reduce((p, q) => p + q, 0) / a.length; }), hi = Math.max(...s), lo = Math.min(...s) * 0.85;
  x.strokeStyle = getComputedStyle(c).getPropertyValue('--sig').trim(); x.lineWidth = 1.5; x.beginPath(); s.forEach((v, i) => x[i ? 'lineTo' : 'moveTo'](12 + i / Math.max(1, total - 1) * (w - 24), h - 12 - (v - lo) / (hi - lo + 1e-9) * (h - 24))); x.stroke();
}
async function learn(list, rhythm) {
  if (busy || !list.length) return; busy = true; samples = list; stop = false;
  $('#learn').hidden = false; $('#stop').hidden = false; $('#read').disabled = $('#mine').disabled = true; $('#lt').textContent = 'Learning'; $('#learn').scrollIntoView({ block: 'start' });
  const given = new Set(list.map(s => s.ch)).size; $('#lp').textContent = `From ${list.length} letters. Black ones it was shown. Blue ones it is working out.`;
  try {
    const best = list.length > 160 ? list.slice().sort((a, b) => b.sure - a.sure).slice(0, 160) : list;
    const h = await model.learn(best, { stop: () => stop, onStep: async s => {
      if (s.step % 4 === 0 || s.step === s.steps) curve(s.losses, s.steps);
      if (s.step === 1 || s.step % 10 === 0 || s.step === s.steps) { $('#lt').textContent = `Learning, step ${s.step} of ${s.steps}`; await s.look(sheetOf); }
    } });
    h.rhythm = rhythm; h.spread = R.spread(best, h.votes); h.name = $('#name').value; hand = h; await sheetOf(h);
    $('#lt').textContent = 'Learned';
    $('#lp').textContent = `${given} characters shown, ${model.chars.length - given} worked out. Its version of your letters shares ${Math.round(h.after * 100)}% of their ink, up from ${Math.round(h.before * 100)}% at first sight.`; use(h);
  } catch (e) { console.warn('WRITN stopped learning:', e); $('#lt').textContent = 'Learning stopped'; $('#lp').textContent = 'The graphics card gave up part way. Close some tabs and try again.'; }
  $('#stop').hidden = true; $('#read').disabled = $('#mine').disabled = false; busy = false;
}
$('#stop').onclick = () => { stop = true; };

/* ---- writing ---- */
const DIALS = [['weight', 'Weight'], ['width', 'Width'], ['slant', 'Slant'], ['xheight', 'Height of small letters'], ['contrast', 'Thick and thin'], ['ornament', 'Ornament'], ['hand', 'Type to handwriting']];
function use(h) {
  $('#use').hidden = false; if (writer) return writer.setHand(h, { ms: 700 });
  writer = A.writer($('#use .write'), model, { fit: true, max: 130, pad: 44, align: 'left', breathe: 0.06 }); writer.ink.lines = 0; new window.WritnKnobs($('#knobs'), writer);
  $('#dials').innerHTML = DIALS.map(([k, n]) => `<label>${n}<input type="range" min="-2.5" max="2.5" step="0.05" value="0" data-ax="${k}"></label>`).join('') + '<label>How much letters differ<input type="range" min="0" max="3" step="0.05" value="1" data-ax="vary"></label><label>How eagerly they fuse<input type="range" min="0.004" max="0.09" step="0.002" value="0.02" data-ax="soft"></label>';
  $('#dials').addEventListener('input', e => { const k = e.target.dataset.ax, v = +e.target.value; if (k === 'vary') { writer.o.vary = v; writer.rewrite(); } else if (k === 'soft') { writer.o.soft = v; writer.wake(); } else writer.setAxis(k, v); });
  $('#dials').addEventListener('dblclick', e => { if (e.target.dataset.ax) { e.target.value = e.target.defaultValue; e.target.dispatchEvent(new Event('input', { bubbles: true })); } });
  writer.setHand(h, { snap: true }); writer.start('Nobody drew these letters. They were made just now, and no two are the same.');
}
function openHand(t) { try { const h = window.WritnFile.open(model, t); hand = h; $('#name').value = h.name; use(h); $('#use').scrollIntoView(); } catch (e) { say(e instanceof SyntaxError ? 'That isn’t a WRITN style.' : e.message, true); sheet.scrollIntoView(); } }
$('#keep').onclick = async () => { hand.name = $('#name').value || 'My lettering'; A.save(new Blob([await window.WritnFile.pack(model, hand)], { type: 'application/json' }), (hand.name.replace(/[^\w -]/g, '') || 'hand') + '.writn'); };
$('#open').onclick = () => $('#openf').click(); $('#openf').onchange = async e => { if (e.target.files[0]) openHand(await e.target.files[0].text()); e.target.value = ''; };
$('#again').onclick = () => writer.reroll();
$('#cont').onclick = e => { writer.ink.lines = writer.ink.lines ? 0 : 1; e.currentTarget.setAttribute('aria-pressed', String(!!writer.ink.lines)); writer.wake(); };
$('#png').onclick = async () => A.save(await writer.picture(), 'writn.png');
$('#matter').onchange = async e => {
  const m = e.target.value, n = $('#name').value || 'My lettering'; e.target.value = ''; if (!m) return;
  if (await window.WritnFile.share(model, writer, n)) location.href = `../matter/${m}/?src=${encodeURIComponent(n)}`; else { $('#lp').textContent = 'This browser won’t store the hand, so it can’t be carried to another page.'; $('#learn').scrollIntoView(); }
};
window.WritnTeach = { learn, take, get result() { return result; }, get hand() { return hand; }, get writer() { return writer; } };   // for tools/
})();
