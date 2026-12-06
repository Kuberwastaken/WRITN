(async function () {
'use strict';
const A = window.WritnApp, $ = s => document.querySelector(s), Z = window.WritnModel.Z, load = $('#hero .load');
const cells = $('#cells'), which = $('#which'); const fill = c => { cells.innerHTML = ''; for (let i = 0; i < 18; i++) { const s = document.createElement('span'); s.textContent = c; cells.appendChild(s); } }; fill('e');
let model; try { model = await A.model(); } catch (e) { load.textContent = 'This needs WebGL2 and could not start: ' + e.message; return; }
const css = (el, n) => getComputedStyle(el).getPropertyValue(n).trim(), fit2d = cv => { const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * d; cv.height = h * d; const c = cv.getContext('2d'); c.scale(d, d); return [c, w, h]; };

/* ---- the first picture ---- */
const STOPS = ['Shrikhand', 'Abril Fatface', 'Chango', 'Rye', 'UnifrakturCook', 'Bebas Neue', 'Space Mono', 'Pacifico', 'Permanent Marker'].map(n => model.place(n)).filter(Boolean);
const hero = A.writer($('#hero'), model, { breathe: 0.10, calm: true, pad: Math.max(24, innerWidth * 0.05), max: 560, soft: 0.022 });
let off = false, pos = 0, z = STOPS[0].z.slice(), sel = -1; const ruler = $('#ruler'), nums = $('#nums');
const zAt = p => { const i = Math.min(STOPS.length - 2, Math.floor(p)), t = p - i; return STOPS[i].z.map((v, k) => v + (STOPS[i + 1].z[k] - v) * t); };
/* A tuning scale: stations printed on the glass, one needle. */
const drawRuler = () => {
  const [c, w, h] = fit2d(ruler.firstElementChild), n = STOPS.length - 1, pad = 46, X = p => Math.round(pad + p / n * (w - pad * 2)) + 0.5, text = css(ruler, '--text'), dim = css(ruler, '--dim'), y = h - 22; c.lineWidth = 1; c.strokeStyle = text; c.font = '12px Arial, Helvetica, sans-serif'; c.textAlign = 'center';
  c.globalAlpha = 0.9; c.beginPath(); c.moveTo(X(0), y + 0.5); c.lineTo(X(n), y + 0.5); c.stroke();
  for (let i = 0; i <= n * 10; i++) { const big = i % 10 === 0, mid = i % 5 === 0; c.globalAlpha = big ? 1 : 0.45; c.beginPath(); c.moveTo(X(i / 10), y); c.lineTo(X(i / 10), y - (big ? 15 : mid ? 9 : 5)); c.stroke(); } c.globalAlpha = 1;
  STOPS.forEach((s, i) => { const on = Math.abs(pos - i) < 0.5, short = s.n.split(' ')[0].replace('UnifrakturCook', 'Unifraktur'); if (w < 420 && i % 2 && !on) return; c.fillStyle = on ? text : dim; c.fillText(short, X(i), w < 620 && i % 2 ? 42 : 24); });
  c.fillStyle = css(ruler, '--sig'); c.globalAlpha = off ? 0.25 : 1; c.fillRect(X(pos) - 1, 8, 2, h - 16); c.globalAlpha = 1;
  const a = Math.min(n - 1, Math.floor(pos)), t = pos - a; $('#stop').textContent = t < 0.02 ? STOPS[a].n : t > 0.98 ? STOPS[a + 1].n : `${Math.round((1 - t) * 100)}% ${STOPS[a].n}, ${Math.round(t * 100)}% ${STOPS[a + 1].n}`; ruler.setAttribute('aria-valuenow', pos.toFixed(2)); ruler.setAttribute('aria-valuetext', $('#stop').textContent);
};
/* A bank of faders, one per number. */
const sd = model.info.sd, mean = model.info.mean, drawNums = () => {
  const [c, w, h] = fit2d(nums.firstElementChild), px = 12, b = (w - px * 2) / Z, text = css(nums, '--text'), lo = css(nums, '--lo'), T = 12, H = h - 24, cap = Math.max(3, Math.min(6, b * 0.72));
  c.fillStyle = lo; c.globalAlpha = 0.75; for (let i = 0; i < Z; i++) c.fillRect(Math.round(px + (i + 0.5) * b) , T, 1, H); c.globalAlpha = 1; c.fillStyle = css(nums, '--dim'); c.fillRect(px, T + H / 2, w - px * 2, 1);
  for (let i = 0; i < Z; i++) { const v = Math.max(-1, Math.min(1, (z[i] - mean[i]) / sd[i] / 3)), x = Math.round(px + (i + 0.5) * b) + 0.5; c.fillStyle = i === sel ? css(nums, '--sig') : text; c.fillRect(x - cap / 2, T + H / 2 - v * (H / 2 - 5) - 5, cap, 10); }
};
const show = snap => { hero.setHand(new window.WritnHand(z), { snap }); drawNums(); };
const slide = (p, snap) => { off = false; pos = Math.max(0, Math.min(STOPS.length - 1, p)); z = zAt(pos); sel = -1; $('#num').textContent = ''; drawRuler(); show(snap); };
const drag = (el, f) => { let on = false; el.addEventListener('pointerdown', e => { on = true; free(); el.setPointerCapture(e.pointerId); f(e, true); }); el.addEventListener('pointermove', e => on && f(e, false)); for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => on = false); };
drag(ruler, e => { const r = ruler.getBoundingClientRect(); let p = (e.clientX - r.left - 46) / (r.width - 92) * (STOPS.length - 1); if (Math.abs(p - Math.round(p)) < 0.04) p = Math.round(p); slide(p, true); });
ruler.addEventListener('keydown', e => { const d = { ArrowLeft: -0.1, ArrowRight: 0.1, PageDown: -1, PageUp: 1 }[e.key]; if (d) { e.preventDefault(); stopPlay(); slide(pos + d, true); } });
drag(nums, (e, first) => { const r = nums.getBoundingClientRect(); if (first) sel = Math.max(0, Math.min(Z - 1, Math.floor((e.clientX - r.left - 12) / (r.width - 24) * Z))); const v = Math.max(-1.6, Math.min(1.6, -((e.clientY - r.top) / r.height - 0.5) * 2)) * 3; z[sel] = mean[sel] + v * sd[sel]; $('#num').textContent = `No. ${sel + 1}  ${z[sel].toFixed(2)}`; show(true); });
let play = 0; const btn = $('#play'), stopPlay = () => { play = 0; btn.setAttribute('aria-pressed', 'false'); };
btn.onclick = () => { if (play) return stopPlay(); btn.setAttribute('aria-pressed', 'true'); const me = play = Math.random(); let dir = 1, last = performance.now(); (async function go() { while (play === me) { const n = performance.now(), dt = Math.min(0.1, (n - last) / 1000); last = n; let p = pos + dir * dt * 0.42; if (p > STOPS.length - 1 || p < 0) { dir = -dir; p = pos; } if (hero.seen) slide(p, true); while (hero.busy) await new Promise(r => setTimeout(r, 6)); await new Promise(requestAnimationFrame); } })(); };
/* Points, knobs, and a number for every wild one, so it can be found again. */
const free = () => { stopPlay(); if (no) { no = 0; $('#no').textContent = ''; history.replaceState(null, '', location.pathname + location.search); } }; let no = 0;
const knobs = new window.WritnKnobs($('#knobs'), hero, { touch: () => free(), turned: () => { if (window.__points) $('#points').disabled = __points.covered; } });
const points = new window.WritnPoints($('#hero'), hero, model, { get: () => z, set: v => { z = v; hero.setHand(new window.WritnHand(z), { snap: true }); drawNums(); }, start: () => { free(); off = true; drawRuler(); $('#stop').textContent = 'Pulled off the scale'; } }); points.show(true);
$('#points').onclick = e => { points.show(!points.on); e.currentTarget.setAttribute('aria-pressed', String(points.on)); };
/* Cross two letterings, push a few properties, and let the half of the model that reads judge the half that writes:
   of up to ten tries, the first it can read wins. The same number always gives the same lettering. */
const bold = model.places.filter(p => p.c === 'D'), PROOF = Array.from('writnaegsRSB'), cross = r => {
  const a = r.pick(bold), b = r.pick(r.chance(0.6) ? bold : model.places), t = r.range(0.15, 0.6), q = a.z.map((v, i) => v + (b.z[i] - v) * t); for (const k of ['weight', 'width', 'slant', 'contrast', 'xheight']) { const v = r.gauss() * (r.chance(0.2) ? 1.2 : 0.4), x = model.info.axes[k].v; for (let i = 0; i < Z; i++) q[i] += x[i] * v; } return { a, b, z: q, knobs: window.WritnKnobs.roll(r) };
};
const wildly = async n => {
  stopPlay(); no = n; let best = null; for (let k = 0; k < 10; k++) { const c = cross(window.WRITN.rng(n * 7919 + 13 + k * 104729)), p = await model.recognise((await model.write(PROOF.map(ch => ({ ch, z: c.z })))).map(g => c.knobs.swell ? g.field.map(v => Math.max(-1, Math.min(1, v + c.knobs.swell * 0.43))) : g.field)); c.read = PROOF.reduce((s, ch, i) => s + Math.exp(p[i][model.index.get(ch)]), 0) / PROOF.length; if (!best || c.read > best.read) best = c; if (c.read > 0.8) break; } if (no !== n) return;
  z = best.z; sel = -1; off = true; drawRuler(); hero.setHand(new window.WritnHand(z), { ms: 450 }); drawNums(); knobs.set(best.knobs); $('#stop').textContent = best.a === best.b ? best.a.n : `${best.a.n} crossed with ${best.b.n}`; $('#num').textContent = ''; $('#no').textContent = 'No. ' + String(n).padStart(5, '0'); history.replaceState(null, '', '#' + n);
};
$('#wild').onclick = () => { wildly(1 + Math.floor(Math.random() * 99999)); hero.ripple(hero.cv.clientWidth / 2, hero.cv.clientHeight / 2); };
$('#plain').onclick = () => { free(); knobs.set(); slide(0); };
$('#lines').onclick = e => { hero.ink.lines = hero.ink.lines ? 0 : 1; e.currentTarget.setAttribute('aria-pressed', String(!!hero.ink.lines)); hero.wake(); };
const redraw = () => { drawRuler(); drawNums(); }; new ResizeObserver(redraw).observe(ruler); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
const asked = /^#(\d{1,5})$/.exec(location.hash); slide(0, true); if (asked) await wildly(+asked[1]); await hero.start($('#hero textarea').value); load.textContent = ''; Object.assign(window, { __hero: hero, __points: points, __wild: wildly });      // for tools/

/* ---- one letter, many times ---- */
const many = A.writer($('#many'), model, { context: false, pad: 16, max: 190, leading: 0.66, vary: 1.5, reach: 60 }); many.ink.lines = 0.9; let count = 0;
const eighteen = c => { fill(c); if (!model.has(c)) { $('#made').textContent = 'It hasn’t learned that character.'; return; } many.setText(Array.from({ length: 3 }, () => Array(6).fill(c).join(' ')).join('\n')); count += 18; $('#made').textContent = `${count} made so far, none of them stored`; };
many.setHand(new window.WritnHand(model.place('Abril Fatface').z, { rhythm: { gap: 0.07, space: 0.2, drift: 0.02, lean: 0.03, scale: 0.03 } }), { snap: true }); which.addEventListener('input', () => { const c = which.value.trim(); if (c) eighteen(c); which.select(); }); which.addEventListener('focus', () => which.select()); eighteen('e');
let tick = setInterval(() => { if (many.seen && !many.still && !document.hidden) { const L = many.live().filter(l => l.slot >= 0), l = L[Math.random() * L.length | 0]; if (l) { l.eps = l.eps.map(() => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283 * Math.random())); l.stale = true; l.born = performance.now(); many.work(); count++; $('#made').textContent = `${count} made so far, none of them stored`; } } }, 700);

/* ---- show it a letter ---- */
const pad = $('#pad canvas'), pc = pad.getContext('2d'), ASK = 'anegsrtohRSAbdy', EM = 720 / 1.24, BX = 720 * 0.24, BY = 720 * 0.74; let shown = [], k = 0, ink = document.createElement('canvas'); ink.width = ink.height = 720; const ic = ink.getContext('2d', { willReadFrequently: true }); ic.lineCap = ic.lineJoin = 'round'; ic.strokeStyle = ic.fillStyle = '#17181a';
const guess = A.writer($('#guess'), model, { pad: 34, max: 150, context: false, breathe: 0.05, reach: 34 }), ok = $('#ok');
const padDraw = () => { pc.clearRect(0, 0, 720, 720); pc.strokeStyle = '#d5d7d8'; pc.lineWidth = 2; for (const y of [BY, BY - EM * 0.5, BY - EM * 0.7]) { pc.beginPath(); pc.moveTo(0, y); pc.lineTo(720, y); pc.stroke(); } pc.fillStyle = '#17181a'; pc.font = '28px Arial'; pc.fillText(`Write ${/[A-Z]/.test(ASK[k]) ? 'a capital' : 'the letter'} ${ASK[k]}`, 28, 52); pc.drawImage(ink, 0, 0); };
let down = false, last, dirty = false; const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * 720 / r.width, (e.clientY - r.top) * 720 / r.height, e.pointerType === 'pen' ? 10 + e.pressure * 34 : 27]; };
pad.addEventListener('pointerdown', e => { down = true; pad.setPointerCapture(e.pointerId); last = at(e); ic.beginPath(); ic.arc(last[0], last[1], last[2] / 2, 0, 7); ic.fill(); dirty = true; ok.disabled = false; padDraw(); });
pad.addEventListener('pointermove', e => { if (!down) return; for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const p = at(q); ic.lineWidth = p[2]; ic.beginPath(); ic.moveTo(last[0], last[1]); ic.lineTo(p[0], p[1]); ic.stroke(); last = p; } padDraw(); }); for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, () => down = false);
const wipe = () => { ic.clearRect(0, 0, 720, 720); dirty = false; ok.disabled = true; ok.textContent = `That’s my ${ASK[k]}`; padDraw(); }; $('#wipe').onclick = wipe;
const ALPHA = 'abcdefghijklm\nnopqrstuvwxyz\nABCDEFGHIJKLM\nNOPQRSTUVWXYZ';
ok.onclick = async () => {
  const G = 128, PX = G / 1.5, d = ic.getImageData(0, 0, 720, 720).data, m = new Float32Array(G * G); let x0 = 720; for (let y = 0; y < 720; y++) for (let x = 0; x < x0; x++) if (d[(y * 720 + x) * 4 + 3] > 100) { x0 = x; break; }
  const left = model.info.shape.l[model.index.get(ASK[k])]; for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const ix = Math.round(x0 + ((x + 0.5) / PX - 0.3 - left) * EM), iy = Math.round(BY + ((y + 0.5) / PX - 1) * EM); if (ix >= 0 && iy >= 0 && ix < 720 && iy < 720) m[y * G + x] = d[(iy * 720 + ix) * 4 + 3] / 255; }
  shown.push({ ch: ASK[k], field: window.WritnRead.fieldOf(m) }); k = (k + 1) % ASK.length; wipe(); if (!guess.touched && shown.length === 1) guess.type(ALPHA); guess.setHand(new window.WritnHand(await model.read(shown)), { ms: 700 });
};
$('#over').onclick = () => { shown = []; k = 0; wipe(); guess.setHand(model.place('Gochi Hand') ? model.place('Gochi Hand').z : Float32Array.from(mean)); };
guess.setHand(new window.WritnHand(Float32Array.from(mean)), { snap: true }); guess.start(ALPHA); wipe();

/* ---- the map ---- */
const there = A.writer($('#there'), model, { pad: 40, max: 170, context: false, align: 'center', reach: 34 }), atlas = $('#atlas'), ac = atlas.querySelector('canvas'), dot = atlas.querySelector('i'), P = model.places, tiles = new Array(P.length); let aw, ah, cx;
const XY = p => [26 + p.x * (aw - 52), 26 + p.y * (ah - 60)], cell = () => Math.max(15, Math.min(30, Math.sqrt(aw * ah / P.length) * 1.25));
const stamp = i => { if (!tiles[i]) return; const s = cell() * 1.9, [x, y] = XY(P[i]); cx.drawImage(tiles[i], x - s * 0.42, y - s * 0.55, s, s); }, paintMap = () => { [cx, aw, ah] = fit2d(ac); for (let i = 0; i < P.length; i++) stamp(i); };
const tint = { D: [138, 148, 255] };
const tile = (f, c) => { const t = document.createElement('canvas'); t.width = t.height = 64; const x = t.getContext('2d'), im = x.createImageData(64, 64); for (let i = 0; i < 4096; i++) { const a = Math.max(0, Math.min(1, f[i] * 8.5 + 0.5)); im.data.set([...c, a * 255], i * 4); } x.putImageData(im, 0, 0); return t; };
const go = (mx, my) => { const u = (mx - 26) / (aw - 52), v = (my - 26) / (ah - 60), asp = aw / ah, near = P.map((p, i) => [Math.hypot((p.x - u) * asp, p.y - v), i]).sort((a, b) => a[0] - b[0]).slice(0, 4), h = near[0][0] * 0.6 + 0.004, w = near.map(n => Math.exp(-((n[0] / h) ** 2) / 6)), s = w.reduce((a, b) => a + b, 0), q = new Float32Array(Z); near.forEach((n, j) => { const pz = P[n[1]].z; for (let i = 0; i < Z; i++) q[i] += pz[i] * w[j] / s; }); there.setHand(new window.WritnHand(q), { ms: 160 }); dot.hidden = false; dot.style.left = mx + 'px'; dot.style.top = my + 'px'; $('#where').textContent = w[0] / s > 0.8 ? `At ${P[near[0][1]].n}` : 'Between ' + near.slice(0, 3).map(n => P[n[1]].n).join(', ').replace(/, ([^,]*)$/, ' and $1'); };
atlas.addEventListener('pointermove', e => { const r = atlas.getBoundingClientRect(); go(e.clientX - r.left, e.clientY - r.top); }); atlas.addEventListener('pointerdown', e => { const r = atlas.getBoundingClientRect(); go(e.clientX - r.left, e.clientY - r.top); });
new ResizeObserver(paintMap).observe(atlas); paintMap(); there.setHand(model.place('Shrikhand').z, { snap: true }); there.start('Nobody drew this');
new IntersectionObserver(async (e, o) => { if (!e.some(x => x.isIntersecting)) return; o.disconnect(); go(aw * 0.46, ah * 0.4); for (let i = 0; i < P.length; i += 48) { const part = P.slice(i, i + 48), out = await model.write(part.map(p => ({ ch: 'a', z: p.z }))); out.forEach((g, j) => { tiles[i + j] = tile(g.field, tint[part[j].c] || [226, 227, 224]); stamp(i + j); }); await new Promise(requestAnimationFrame); } }, { rootMargin: '300px' }).observe(atlas);

/* ---- the poster ---- */
const poster = new window.WritnPoster($('#poster .write'), model); const tone = () => A.paint({ cv: poster.cv, ink: poster.ink, wake: () => poster.wake() }); tone(); const skins = $('.skins');
['Bebas Neue', 'Abril Fatface', 'Permanent Marker', 'UnifrakturCook', 'Shrikhand', 'Space Mono'].filter(n => model.place(n)).forEach((n, i) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Near ' + n; b.setAttribute('aria-pressed', String(!i)); b.onclick = () => { skins.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); poster.setStyle(model.place(n).z); }; skins.appendChild(b); if (!i) poster.setStyle(model.place(n).z); });

/* ---- how it works, drawn with its own parts ---- */
async function steps() {
  const z = model.place('Shrikhand').z, out = await model.write(Array.from('agn').map(ch => ({ ch, z }))), R = window.WritnSet, reach = out.map(o => R.reachOf(o.field)), get = k => fit2d(document.querySelector(`[data-step=${k}]`)), body = document.body, ink = A.rgb(css(body, '--ink')).map(v => v * 255), paper = A.rgb(css(body, '--paper')).map(v => v * 255), con = A.rgb(css(body, '--contour')).map(v => v * 255), dim = css(body, '--dim'), sig = css(body, '--sig');
  const pic = (f, how) => { const S = 256, t = document.createElement('canvas'); t.width = t.height = S; const x = t.getContext('2d'), im = x.createImageData(S, S), at = (a, b) => f[Math.max(0, Math.min(63, b)) * 64 + Math.max(0, Math.min(63, a))]; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = (i + 0.5) / 4 - 0.5, v = (j + 0.5) / 4 - 0.5, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, d = (at(a, b) * (1 - p) + at(a + 1, b) * p) * (1 - q) + (at(a, b + 1) * (1 - p) + at(a + 1, b + 1) * p) * q; let c = ink, o = Math.max(0, Math.min(1, d * 17 + 0.5)); if (how && d < 0 && d > -0.96) { const g = Math.abs(((-d * 6) % 1) - 0.5); if (g > 0.36) { c = con; o = Math.max(o, 0.95); } } im.data.set([c[0], c[1], c[2], o * 255], (j * S + i) * 4); } x.putImageData(im, 0, 0); return t; };
  const put = (c, o, i, x, y, em, how) => c.drawImage(pic(o.field, how), x - 0.3 * em, y - em, 1.5 * em, 1.5 * em);
  { const [c, w, h] = get('read'), em = h * 0.42; out.forEach((o, i) => put(c, o, i, w * 0.1 + i * w * 0.29, h * 0.46, em)); const b = (w * 0.8) / Z; c.fillStyle = css(body, '--text'); for (let i = 0; i < Z; i++) { const v = Math.max(-1, Math.min(1, (z[i] - mean[i]) / sd[i] / 2.5)) * h * 0.11; c.fillRect(w * 0.1 + i * b, h * 0.8 - Math.max(0, v), Math.max(1, b * 0.6), Math.max(1, Math.abs(v))); } }
  { const [c, w, h] = get('write'), em = h * 1.0; put(c, out[0], 0, w / 2 - (reach[0].x0 + reach[0].x1) / 2 * em, h * 0.74, em, true); }
  const em0 = h => h * 0.62, gaps = [0, 1].map(i => R.fit(reach[i], reach[i + 1], 0.05)), xs = (w, em) => { const tot = gaps[0] + gaps[1] + reach[2].x1, x = (w - tot * em) / 2; return [x, x + gaps[0] * em, x + (gaps[0] + gaps[1]) * em]; };
  { const [c, w, h] = get('set'), em = em0(h), X = xs(w, em), y = h * 0.6; out.forEach((o, i) => put(c, o, i, X[i], y, em)); c.strokeStyle = sig; c.lineWidth = 1.5; for (let i = 0; i < 2; i++) { let best = 9, row = 40; for (let k = 22; k < 43; k++) { const d = gaps[i] + reach[i + 1].L[k] - reach[i].R[k]; if (reach[i].R[k] > -8 && reach[i + 1].L[k] < 8 && d < best) { best = d; row = k; } } const yy = y + (-1 + (row + 0.5) * 1.5 / 64) * em, a = X[i] + reach[i].R[row] * em, b = X[i + 1] + reach[i + 1].L[row] * em, m = (a + b) / 2; c.beginPath(); c.moveTo(m, yy - h * 0.2); c.lineTo(m, yy + h * 0.2); c.stroke(); } }
  { const cv = document.querySelector('[data-step=fuse]'), [c, w, h] = get('fuse'), em = em0(h), X = xs(w, em), y = h * 0.6, S = cv.width, SH = cv.height, d = S / w, im = c.createImageData(S, SH), samp = (f, u, v) => { const x = (u + 0.3) / 1.5 * 64 - 0.5, yy = (v + 1) / 1.5 * 64 - 0.5, a = Math.floor(x), b = Math.floor(yy); if (a < 0 || b < 0 || a > 62 || b > 62) return -1; const p = x - a, q = yy - b; return (f[b * 64 + a] * (1 - p) + f[b * 64 + a + 1] * p) * (1 - q) + (f[b * 64 + 64 + a] * (1 - p) + f[b * 64 + 65 + a] * p) * q; };
    for (let j = 0; j < SH; j++) for (let i = 0; i < S; i++) { let e = 0; for (let k = 0; k < 3; k++) e += Math.exp(samp(out[k].field, (i / d - X[k] + (k - 1) * 0.04 * em) / em, (j / d - y) / em) * 9); const v = Math.log(e + 1e-9) / 9, o = Math.max(0, Math.min(1, v * 0.2 * em * d + 0.5)); let a = 0; if (v < 0 && v > -0.86) a = Math.abs(((-v * 6) % 1) - 0.5) > 0.36 ? 0.95 : 0; const q = o > 0 ? ink : con, t = Math.max(o, a), z4 = (j * S + i) * 4; for (let k = 0; k < 3; k++) im.data[z4 + k] = paper[k] + (q[k] - paper[k]) * t; im.data[z4 + 3] = 255; } c.putImageData(im, 0, 0); }
}
steps(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', steps);

/* ---- the rest ---- */
const I = model.info; $('#facts').innerHTML = [`${(I.params / 1e6).toFixed(1)} million weights, ${(I.bytes / 1048576).toFixed(1)} MB. It runs on your graphics card and nothing you type or draw leaves the page.`, `Trained from scratch on ${I.designs.toLocaleString('en')} designs from ${I.families.toLocaleString('en')} openly licensed families.`].concat(I.facts || []).map(t => `<li>${t}</li>`).join('');
const end = A.writer($('.end'), model, { pad: Math.max(22, innerWidth * 0.05), max: 190, breathe: 0.08 }); end.setHand(model.place('Chango').z, { snap: true }); end.start('Your keyboard has plenty of fonts. Give it an identity!');
A.headings(model);
})();
