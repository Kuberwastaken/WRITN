(async function () {
'use strict';
const A = window.WritnApp, R = window.WritnRead, $ = s => document.querySelector(s);
const sheet = $('#sheet'), cv = sheet.firstElementChild, cx = cv.getContext('2d');
const say = (t, bad) => { $('#say').textContent = t; $('#say').classList.toggle('bad', !!bad); };
const library = window.WritnLibrary;
let activeId, knobs, fileLabel, loading = false;
const PASSAGE = 'Hello\nWorld\n123';
const prompts = { pen: PASSAGE, photo: '' };
const TIP = {
  pen: ['Write on the lines', 'Copy one or more lines in your own style, or change the words below before you draw. Joined letters work too.'],
  photo: ['Show a sample', 'Drop or paste a clear, evenly lit picture. Type its exact words below, one line at a time.'],
  font: ['Start with a font', 'Choose a TTF, OTF, WOFF or WOFF2 file. WRITN checks all 80 supported characters and studies the ones it finds.']
};
let tab = 'pen', strokes = [], photo = null, fontName = null, result = null, model = null, hand = null, samples = [];
let W = 0, H = 0, view = { x: 0, y: 0, k: 1 }; const dropped = new Set();
const rows = () => $('#words').value.split('\n').map(s => s.trim()).filter(Boolean);
const guides = () => { const n = Math.max(1, rows().length), p = (H - 30) / n; return Array.from({ length: n }, (_, i) => ({ y: 20 + p * i + p * 0.72, em: Math.min(p * 0.74, W / 4.5) })); };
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
  const d = Math.min(2, devicePixelRatio || 1);
  // Keep the pen page in step with its viewport, even after a tab change.
  if (W && H && (W !== sheet.clientWidth || H !== sheet.clientHeight)) {
    const a = sheet.clientWidth / W, b = sheet.clientHeight / H;
    for (const stroke of strokes) for (const p of stroke) { p[0] *= a; p[1] *= b; }
    if (tab === 'pen' && result) for (const { box } of result.samples) {
      box.x *= a; box.y *= b; box.w *= a; box.h *= b;
    }
  }
  W = sheet.clientWidth; H = sheet.clientHeight; cv.width = W * d; cv.height = H * d;
  cx.setTransform(d, 0, 0, d, 0, 0); cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); view = { x: 0, y: 0, k: 1 };
  const blank = (tab === 'photo' && !photo) || (tab === 'font' && !fontName);
  $('#drop').hidden = !blank;
  if (blank) {
    $('#drop').textContent = tab === 'photo' ? 'Choose a photo or drop one here' : 'Choose a font or drop one here';
    return;
  }
  const rule = (y, c) => { cx.strokeStyle = c; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(0, y); cx.lineTo(W, y); cx.stroke(); };
  if (tab === 'pen') {
    const r = rows();
    guides().forEach((l, i) => {
      const offset = W < 600 ? 16 : 32, ref = r[i] || '';
      const y = l.y + l.em * .3 + 10;
      cx.setLineDash([4, 5]);
      rule(l.y - l.em * .5, '#e8e6e0');
      cx.setLineDash([]);
      rule(l.y + .5, '#d1cfc8');
      if (result) return;
      // Faint guides disappear as soon as the writer starts a line.
      // They are never in the bitmap passed to the recogniser.
      if (!strokes.some(s => s.some(p => Math.abs(p[1] - (l.y - l.em * .3)) < l.em * .55))) {
        cx.fillStyle = '#e7e5e0';
        cx.font = l.em + 'px Georgia';
        cx.fillText(ref, offset, l.y, W - offset * 2);
      } else {
        cx.fillStyle = '#605f59';
        cx.font = '14px Arial';
        cx.fillText(ref, offset, Math.min(y, H - 10), W - offset * 2);
      }
    });
    inkTo(cx, '#191917');
  } else if (tab === 'photo' && photo) {
    const k = Math.min((W - 20) / photo.width, (H - 20) / photo.height); view = { k, x: (W - photo.width * k) / 2, y: (H - photo.height * k) / 2 };
    cx.drawImage(photo, view.x, view.y, photo.width * k, photo.height * k);
  } else if (tab === 'font' && fontName) {
    cx.fillStyle = '#17181a'; cx.font = `${Math.min(96, W / 9)}px "${fontName}"`; ['Aa Bb Cc', 'WRITN', '0123456789'].forEach((t, i) => cx.fillText(t, 24, H * (0.3 + i * 0.25), W - 48));
  }
  if (result && tab !== 'font') result.samples.forEach((s, i) => {
    const b = s.box, x = view.x + b.x * view.k, y = view.y + b.y * view.k, w = b.w * view.k, h = b.h * view.k, off = dropped.has(i);
    cx.strokeStyle = off ? '#bfc2c4' : '#17181a'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(x - 1.5, y + h + 5); cx.lineTo(x - 1.5, y + h + 9.5); cx.lineTo(x + w + 1.5, y + h + 9.5); cx.lineTo(x + w + 1.5, y + h + 5); cx.stroke();     // a bracket under each letter found
    cx.fillStyle = off ? '#9a9ea1' : '#17181a'; cx.font = '12px Arial'; cx.textAlign = 'center'; cx.fillText(s.ch, x + w / 2, y + h + 22); cx.textAlign = 'left';
    if (off) { cx.strokeStyle = '#f2460d'; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + w, y + h); cx.stroke(); }
  });
}
const stale = () => { if (result) { result = null; dropped.clear(); } $('#read').textContent = tab === 'font' ? 'Train typeface' : 'Read lettering'; $('#read').disabled = busy || !model; if (model && !busy) say(''); };
new ResizeObserver(() => {
  if (sheet.clientWidth === W && sheet.clientHeight === H) return;
  draw();
}).observe(sheet);

const at = e => { const r = cv.getBoundingClientRect(), w = +$('#pen').value; return [e.clientX - r.left, e.clientY - r.top, e.pointerType === 'pen' ? w * (0.45 + e.pressure * 1.1) : w]; };
let drawing = null;
cv.addEventListener('pointerdown', e => {
  if (busy || drawing !== null || e.button !== 0) return;
  if (result && tab !== 'font') {
    const [x, y] = at(e), i = result.samples.findIndex(s => { const b = s.box; return x > view.x + b.x * view.k - 4 && x < view.x + (b.x + b.w) * view.k + 4 && y > view.y + b.y * view.k - 4 && y < view.y + (b.y + b.h) * view.k + 26; });
    if (i >= 0) { if (dropped.has(i)) dropped.delete(i); else dropped.add(i); draw(); found(); return; }
  }
  if (tab !== 'pen') return;
  stale(); drawing = e.pointerId; cv.setPointerCapture(e.pointerId); strokes.push([at(e)]); draw(); if (model) say('Select Read lettering when your line is complete.');
});
cv.addEventListener('pointermove', e => {
  if (drawing !== e.pointerId || !strokes.length || tab !== 'pen') return; const s = strokes[strokes.length - 1]; cx.lineCap = 'round'; cx.strokeStyle = '#191917';
  for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const p = at(q), l = s[s.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1) continue; cx.lineWidth = p[2]; cx.beginPath(); cx.moveTo(l[0], l[1]); cx.lineTo(p[0], p[1]); cx.stroke(); s.push(p); }
});
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(t, e => { if (e.pointerId === drawing) drawing = null; });
$('#undo').onclick = () => { strokes.pop(); stale(); draw(); };
$('#wipe').onclick = () => { if (tab === 'pen') strokes = []; else { photo?.close(); photo = null; } stale(); draw(); };
$('#words').addEventListener('input', () => { stale(); draw(); });

function setTab(t) {
  prompts[tab] = $('#words').value;
  $('#words').value = prompts[t] || '';
  tab = t; stale(); document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === t)));
  $('#step').textContent = TIP[t][0]; $('#tip').textContent = TIP[t][1]; $('#wordsl').hidden = t === 'font'; $('#penl').hidden = $('#undo').hidden = t !== 'pen'; $('#wipe').hidden = t === 'font'; $('#pick').hidden = t === 'pen';
  $('#file').accept = t === 'font' ? '.ttf,.otf,.woff,.woff2' : 'image/*'; sheet.classList.toggle('photo', t !== 'pen');
  draw();
}
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
$('#pen').oninput = e => { $('#penWidth').value = e.target.value + ' px'; };
$('#drop').onclick = $('#pick').onclick = () => $('#file').click(); $('#file').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
async function take(f) {
  if (!f || busy || loading) return;
  loading = true;
  try {
    if (/\.(ttf|otf|woff2?)$/i.test(f.name)) { const n = 'given' + Date.now(), face = new FontFace(n, await f.arrayBuffer()); await face.load(); setTab('font'); document.fonts.add(face); fontName = n; fileLabel = f.name.replace(/\.[^.]+$/, '').slice(0, 40); draw(); say('Ready to train.'); }
    else if (/\.(writn|json)$/i.test(f.name)) {
      if (f.size > 32 * 1024 * 1024) throw new Error('This file is too large. Choose a .writn file under 32 MB.');
      if (!model) throw new Error('Wait for the model to load, then open the file.');
      await openHand(await f.text());
    }
    else if (/^image\//.test(f.type)) { const image = await createImageBitmap(f, { imageOrientation: 'from-image' }); setTab('photo'); photo?.close(); photo = image; draw(); if ($('#words').value.trim()) say('Ready to read.'); else { say('Now type what it says.'); $('#words').focus(); } }
    else say('That isn’t a picture, a font or a saved style.', true);
  } catch (e) {
    const message = /\.(writn|json)$/i.test(f.name) ? styleError(e) : 'Couldn’t open ' + f.name + '. Try a JPG, PNG, TTF or OTF.';
    say(message, true);
    $('#say').scrollIntoView({ block: 'center' });
  } finally { loading = false; }
}
addEventListener('dragover', e => { e.preventDefault(); sheet.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) sheet.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); sheet.classList.remove('over'); take(e.dataTransfer.files[0]); });
addEventListener('paste', e => { const f = e.clipboardData.files[0]; if (f) { e.preventDefault(); take(f); } });
let writer = null, stop = false, busy = false;
setTab('pen');

try { model = await A.model(); }
catch {
  say('Couldn’t start the model. Check your connection and WebGL2 support, then reload the page.', true);
  await refresh();
  return;
}
say(''); $('#read').disabled = $('#mine').disabled = $('#open').disabled = false;

/* ---- reading ---- */
const kept = () => result.samples.filter((s, i) => !dropped.has(i));
function lock(value) {
  busy = value;
  for (const el of document.querySelectorAll('#source button, #source textarea, #open, #use button, #matter, #collection button')) el.disabled = value;
  if (!value && result) $('#read').disabled = kept().length === 0;
}
function found() {
  const chosen = kept(), n = chosen.length, total = result.samples.length;
  const count = new Set(chosen.map(s => s.ch)).size;
  const summary = n === total ? `${n} letters found, ${count} different.` : `${n} of ${total} selected.`;
  say(summary + ' Click a letter to exclude or restore it.', !n);
  $('#read').textContent = 'Learn from these';
  $('#read').disabled = n < 1;
}
$('#read').onclick = async () => {
  if (busy || loading || drawing !== null) return; if (result) return learn(kept(), result.rhythm, 'My lettering');
  if (tab === 'font') { if (!fontName) return say('Choose a font file first.', true); const list = R.font(model, fontName, model.chars); if (!list.length) return say('No usable letters found in this font.', true); return learn(list, null, fileLabel); }
  if (tab === 'photo' && !photo) return say('Choose a picture first.', true);
  if (tab === 'pen' && !strokes.length) return say('Write something on the sheet first.', true);
  if (!rows().length) return say('Type what it says first.', true);
  if (rows().some(row => Array.from(row).some(ch => !/\s/.test(ch) && !model.has(ch)))) return say('Use English letters, digits and basic punctuation in your sample.', true);
  lock(true); say('Reading…'); await new Promise(r => setTimeout(r, 30));
  const o = { onStep: async s => { say(`Read line ${s.line} of ${s.lines}`); await new Promise(requestAnimationFrame); } };
  try {
    let src = photo, text = rows();
    if (tab === 'pen') {
      src = document.createElement('canvas'); src.width = W * 2; src.height = H * 2; const c = src.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W * 2, H * 2); c.scale(2, 2); inkTo(c, '#000');
      const g = guides(); text = text.filter((_, i) => strokes.some(s => s.some(p => Math.abs(p[1] - (g[i].y - g[i].em * 0.3)) < g[i].em * 0.45)));   // lines left blank are not read
    }
    if (!text.length) throw new Error('nothing on the lines');
    const r = await R.image(model, src, text.join('\n'), o); if (!r.samples.length) throw new Error('no letters');
    if (tab === 'pen') for (const { box } of r.samples) {
      box.x *= W / src.width; box.w *= W / src.width;
      box.y *= H / src.height; box.h *= H / src.height;
    }
    result = r; dropped.clear(); r.samples.forEach((s, i) => { if (s.sure < 0.004) dropped.add(i); }); draw(); found();
  } catch (e) { result = null; say('Couldn’t match the words to the ink. Check the line breaks, or try a clearer picture.', true); }
  lock(false);
};
/* The cursive this project started from, scanned from Kuber's assignments. */
$('#mine').onclick = () => {
  const G = 128, PX = G / 1.5, c = document.createElement('canvas'); c.width = c.height = G; const x = c.getContext('2d', { willReadFrequently: true });
  const D = window.WRITN_HAND, out = [], k = 0.7 / Math.max(...D.chars.H[0].p.flat().map(p => -p[1])) * PX;
  for (const ch of model.chars) for (const v of D.chars[ch] || []) {
    x.clearRect(0, 0, G, G); x.beginPath(); for (const poly of v.p) { poly.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](0.34 * PX + p[0] * k, PX + p[1] * k)); x.closePath(); } x.fill('evenodd');
    const a = x.getImageData(0, 0, G, G).data, m = new Float32Array(G * G); for (let i = 0; i < m.length; i++) m[i] = a[i * 4 + 3] / 255; out.push({ ch, field: R.fieldOf(m), sure: 1 });
  }
  learn(out, { gap: 0.035, space: 0.34, drift: 0.016, lean: 0.016, scale: 0.022 }, 'Kuber’s cursive');
};

/* ---- learning ---- */
const abc = $('#abc'), SHOW = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&?!';
const tile = document.createElement('canvas'); tile.width = tile.height = 64; const tc = tile.getContext('2d'), im = tc.createImageData(64, 64);
async function sheetOf(h) {
  const out = await model.write(Array.from(SHOW).map(ch => ({ ch, z: h.zs })), h), w = abc.clientWidth, d = Math.min(2, devicePixelRatio || 1), cols = Math.max(7, Math.min(13, Math.floor(w / 74))), s = w / cols, hh = Math.ceil(SHOW.length / cols) * s * 0.98;
  if (abc.width !== Math.round(w * d)) { abc.style.height = hh + 'px'; abc.width = Math.round(w * d); abc.height = Math.round(hh * d); }
  const shownInk = A.rgb(getComputedStyle(abc).getPropertyValue('--text').trim()).map(v => v * 255), newInk = A.rgb(getComputedStyle(abc).getPropertyValue('--sig').trim()).map(v => v * 255);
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
// Preserve scarce characters when capping the training batch.
function examples(list) {
  if (list.length <= 160) return list;
  const seen = new Set(), first = [], more = [];
  for (const s of list.slice().sort((a, b) => b.sure - a.sure)) {
    (seen.has(s.ch) ? more : first).push(s);
    seen.add(s.ch);
  }
  return first.concat(more).slice(0, 160);
}
async function learn(list, rhythm, name = 'My lettering') {
  if (busy || !list.length || loading) return;
  lock(true);
  samples = examples(list);
  stop = false;
  $('#learn').hidden = $('#stop').hidden = $('#stop').disabled = false;
  $('#try').hidden = true;
  $('figure').hidden = false;
  $('#stop').textContent = 'Finish early';
  $('#lt').textContent = 'Learning';
  const given = new Set(samples.map(s => s.ch)).size;
  $('#lp').textContent = `Training on ${samples.length} examples of ${given} different characters.`;
  for (const c of [abc, $('.curve')]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  $('#learn').scrollIntoView({ block: 'start' });
  try {
    const h = await model.learn(samples, { stop: () => stop, onStep: async s => {
      if (s.step % 4 === 0 || s.step === s.steps) curve(s.losses, s.steps);
      if (s.step === 1 || s.step % 10 === 0 || s.step === s.steps) {
        $('#lt').textContent = `Step ${s.step} of ${s.steps}`;
        await s.look(sheetOf);
      }
    } });
    if (h.losses.length > 1) curve(h.losses, h.losses.length);
    else $('figure').hidden = true;
    h.rhythm = rhythm;
    h.spread = R.spread(samples, h.votes);
    h.name = name;
    await sheetOf(h);
    await use(h);
    $('#lt').textContent = stop ? 'Finished early' : 'Learned';
    $('#lp').textContent = `${given} characters shown, ${model.chars.length - given} predicted. Average ink overlap with your examples went from ${Math.round(h.before * 100)}% to ${Math.round(h.after * 100)}%.`;
    $('#try').hidden = false;
  } catch (e) {
    $('#lt').textContent = 'Learning stopped';
    $('#lp').textContent = 'Couldn’t complete training. Try a shorter sample or close other tabs and try again.';
    console.warn('WRITN stopped learning', e);
  } finally {
    $('#stop').hidden = true;
    lock(false);
  }
}
$('#stop').onclick = () => {
  stop = true;
  $('#stop').disabled = true;
  $('#stop').textContent = 'Finishing…';
};

/* ---- typing and adjusting a trained hand ---- */
const DIALS = [
  ['weight', 'Weight'], ['width', 'Width'], ['slant', 'Slant'],
  ['xheight', 'Lowercase height'], ['contrast', 'Contrast'], ['ornament', 'Ornament'],
  ['hand', 'Handwriting'], ['vary', 'Variation', 0, 3, .05, 1], ['soft', 'Fusion', .004, .09, .002, .02]
];
function createWriter() {
  writer = A.writer($('#use .write'), model, { fit: true, max: 150, pad: 24, align: 'center', breathe: 0.06 });
  knobs = new window.WritnKnobs($('#knobs'), writer);
  for (const [k, name, min = -2.5, max = 2.5, step = .05, value = 0] of DIALS) {
    const label = document.createElement('label'), input = document.createElement('input');
    Object.assign(input, { type: 'range', min, max, step, defaultValue: value, value });
    input.dataset.ax = k;
    label.append(name, input);
    $('#dials').append(label);
    input.oninput = () => {
      if (k === 'vary' || k === 'soft') writer.o[k] = +input.value;
      else writer.axes[k] = +input.value;
      if (k === 'soft') writer.wake();
      else writer.rewrite();
    };
    input.ondblclick = () => { input.value = input.defaultValue; input.oninput(); };
  }
}
function controls() {
  const dials = {};
  for (const input of document.querySelectorAll('#dials input')) dials[input.dataset.ax] = +input.value;
  return { dials, knobs: { ...knobs.values }, contours: !!writer.ink.lines };
}
function restore(settings) {
  for (const input of document.querySelectorAll('#dials input')) {
    const k = input.dataset.ax, value = settings?.dials?.[k];
    // Native range inputs also enforce min, max and step for imported values.
    input.value = Number.isFinite(value) ? value : input.defaultValue;
    if (k === 'vary' || k === 'soft') writer.o[k] = +input.value;
    else writer.axes[k] = +input.value;
  }
  for (const k in knobs.el) {
    const v = settings?.knobs?.[k];
    knobs.turn(k, Number.isFinite(v) ? Math.max(+knobs.el[k].getAttribute('aria-valuemin'), Math.min(1, v)) : 0);
  }
  writer.ink.lines = settings?.contours === true ? 1 : 0;
  $('#cont').setAttribute('aria-pressed', String(!!writer.ink.lines));
}
function active(id) {
  activeId = id;
  $('#save').textContent = id ? 'Save changes' : 'Save to library';
  const url = new URL(location.href);
  if (id) url.searchParams.set('id', id);
  else url.searchParams.delete('id');
  url.hash = '';
  history.replaceState(null, '', url);
}
function message(t, error = false) {
  $('#saved').textContent = t;
  $('#saved').classList.toggle('bad', error);
}
async function use(h, id, settings) {
  const previous = hand;
  $('#use').hidden = false;
  if (!writer) createWriter();
  restore(settings);
  await writer.setHand(h, { snap: true });
  if (!previous) await writer.start('Hello, world!');
  while (writer.busy) await new Promise(requestAnimationFrame);
  previous?.dispose?.();
  hand = h;
  $('#name').value = h.name;
  active(id);
  message('Click the lettering to type. Adjust the sliders or drag the knobs to change the ink.');
}
function styleError(e) {
  return e instanceof SyntaxError || !/WRITN|model|file|browser/.test(e.message)
    ? 'Couldn’t open this style. Choose a valid .writn file.' : e.message;
}
async function openHand(text, id) {
  lock(true);
  try {
    const h = window.WritnFile.open(model, text);
    await use(h, id, JSON.parse(text).preview);
    $('#learn').hidden = true;
    $('#use').scrollIntoView();
  } finally { lock(false); }
}
async function pack() {
  hand.name = $('#name').value = $('#name').value.trim() || 'My lettering';
  const preview = controls();
  const data = JSON.parse(await window.WritnFile.pack(model, hand));
  data.preview = preview;
  return JSON.stringify(data);
}
function download(text, name) {
  const file = (name.replace(/[^\w -]/g, '').trim() || 'hand') + '.writn';
  A.save(new Blob([text], { type: 'application/json' }), file);
}
$('#keep').onclick = async () => {
  lock(true);
  try { download(await pack(), hand.name); }
  catch { message('Couldn’t export the typeface. Please try again.', true); }
  finally { lock(false); }
};
$('#open').onclick = () => $('#openf').click();
$('#openf').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
$('#save').onclick = async () => {
  lock(true);
  try {
    const text = await pack();
    active(await library.save(hand.name, text, activeId));
    message(`Saved “${hand.name}” to My typefaces in this browser.`);
    $('#saved').append(' ', playground(activeId));
    await refresh();
  } catch {
    message('Browser storage is full or blocked. Export a .writn file to keep your work.', true);
  } finally { lock(false); }
};
$('#again').onclick = () => writer.reroll();
$('#reset').onclick = () => { restore(); writer.rewrite(); };
$('#edit').onclick = () => {
  const area = $('.write textarea');
  area.focus();
  area.select();
};
$('#cont').onclick = e => {
  writer.ink.lines = writer.ink.lines ? 0 : 1;
  e.currentTarget.setAttribute('aria-pressed', String(!!writer.ink.lines));
  writer.wake();
};
$('#png').onclick = async () => {
  try {
    while (writer.busy) await new Promise(requestAnimationFrame);
    A.save(await writer.picture(), 'writn.png');
  } catch { message('Couldn’t save the picture. Try a shorter line.', true); }
};
$('#matter').onchange = async e => {
  const m = e.target.value, name = $('#name').value || 'My lettering';
  e.target.value = '';
  if (!m) return;
  lock(true);
  try {
    if (!await window.WritnFile.share(model, writer, name)) throw new Error();
    location.href = `../matter/${m}/?src=${encodeURIComponent(name)}`;
  } catch { message('Matter needs browser storage. Make some space and try again.', true); }
  finally { lock(false); }
};

/* ---- saved typefaces ---- */
function playground(id) {
  const link = document.createElement('a');
  link.href = '../?hand=' + encodeURIComponent(id);
  link.textContent = 'Playground ↗';
  return link;
}
function notice(t, bad = false) {
  $('#notice').textContent = t;
  $('#notice').classList.toggle('bad', bad);
}
async function reopen(id) {
  if (loading || busy) return;
  loading = true;
  try {
    const text = await library.read(id);
    if (!text) throw new Error('That typeface is no longer in this browser. Import a backup to restore it.');
    await openHand(text, id);
    notice('');
  } catch (e) {
    notice(styleError(e), true);
    $('#library').scrollIntoView();
  } finally { loading = false; }
}
async function refresh() {
  try {
    const rows = await library.list();
    const collection = $('#collection');
    collection.replaceChildren();
    notice(rows.length ? '' : 'No saved typefaces yet.');
    for (const { id, name, saved } of rows) {
      const item = document.createElement('li'), time = document.createElement('time');
      const button = (title, style, action) => {
        const el = document.createElement('button');
        el.textContent = title;
        el.className = style;
        el.disabled = busy || (!model && style === 'title');
        el.onclick = action;
        el.setAttribute('aria-label', style === 'title' ? 'Open ' + name : title + ' ' + name);
        return el;
      };
      time.dateTime = new Date(saved).toISOString();
      time.textContent = new Date(saved).toLocaleDateString(undefined, { dateStyle: 'medium' });
      const save = button('Export .writn', 'btn', async () => {
        try {
          const text = await library.read(id);
          if (!text) throw new Error();
          download(text, name);
        } catch { notice('The saved file is unavailable. Reload to update your library.', true); }
      });
      const remove = button('Remove', 'remove', async () => {
        if (!confirm(`Remove “${name}” from this browser? Export a backup first if you need it later.`)) return;
        try {
          await library.remove(id);
          if (id === activeId) {
            active();
            message('Removed from the library. Your preview stays available until you leave this page.');
          }
          await refresh();
        } catch { notice('Couldn’t remove this typeface. Please try again.', true); }
      });
      item.append(button(name, 'title', () => reopen(id)), time, playground(id), save, remove);
      collection.append(item);
    }
  } catch { notice('Local storage is unavailable. You can still import and export .writn files.', true); }
}
await refresh();
const id = new URL(location.href).searchParams.get('id');
if (id) await reopen(id);
window.WritnTeach = { learn, take, get result() { return result; }, get hand() { return hand; }, get writer() { return writer; } };   // for tools/
})();
