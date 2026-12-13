/* Reading lettering off a picture: a page of handwriting, a photo of a sign, a drawing, a font file.

   The words are known (you say what it says), so this is alignment, not transcription. Ink is cut at every
   place a letter could end, the model says how much each run of pieces looks like each letter, and the best
   reading of the whole line wins. That is how joined writing comes apart without anyone boxing letters.

   const r = await WritnRead.image(model, canvasOrImage, 'the words\nline by line');
   r.samples  [{ch, field, box:{x,y,w,h}, sure}]   r.rhythm  how the writer spaces and wanders   r.canvas  what was read */
(function () {
'use strict';
const M = window.WritnModel, N = M.N, G = N * 2, PX = G / M.SPAN, INF = 1e12;
const med = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const sdv = a => { if (a.length < 2) return 0; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

/* ---- mask (G x G, 1 = ink) -> field ---- */
const _f = new Float64Array(G), _v = new Int16Array(G), _z = new Float64Array(G + 1);
function pass(g, off, st, G) {
  let k = 0; _v[0] = 0; _z[0] = -INF; _z[1] = INF; for (let q = 0; q < G; q++) _f[q] = g[off + q * st];
  for (let q = 1; q < G; q++) { let s; do { const r = _v[k]; s = (_f[q] - _f[r] + q * q - r * r) / (2 * (q - r)); } while (s <= _z[k] && --k >= 0); k++; _v[k] = q; _z[k] = s; _z[k + 1] = INF; }
  k = 0; for (let q = 0; q < G; q++) { while (_z[k + 1] < q) k++; const r = _v[k]; g[off + q * st] = (q - r) * (q - r) + _f[r]; }
}
function edt(m, want, G) { const g = new Float64Array(G * G); for (let i = 0; i < g.length; i++) g[i] = (m[i] > 0.5) === want ? 0 : 1e9; for (let i = 0; i < G; i++) pass(g, i, G, G); for (let i = 0; i < G; i++) pass(g, i * G, 1, G); return g; }
function fieldOf(mask) {
  const f = new Float32Array(N * N);
  if (mask.length === N * N) { const a = edt(mask, true, N), b = edt(mask, false, N), k = N / M.SPAN * M.CLIP; for (let q = 0; q < f.length; q++) f[q] = Math.max(-1, Math.min(1, (mask[q] > 0.5 ? Math.sqrt(b[q]) - 0.5 : 0.5 - Math.sqrt(a[q])) / k)); return f; }   // quick, for trying cuts
  const a = edt(mask, true, G), b = edt(mask, false, G);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const q = (y * 2 + j) * G + x * 2 + i; s += mask[q] > 0.5 ? Math.sqrt(b[q]) - 0.5 : 0.5 - Math.sqrt(a[q]); } f[y * N + x] = Math.max(-1, Math.min(1, s / 4 / PX / M.CLIP)); }
  return f;
}

/* ---- picture -> ink ---- */
function inkOf(image, maxDim) {
  const iw = image.naturalWidth || image.videoWidth || image.width, ih = image.naturalHeight || image.videoHeight || image.height, k = Math.min(1, (maxDim || 1800) / Math.max(iw, ih)), w = Math.max(8, Math.round(iw * k)), h = Math.max(8, Math.round(ih * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(image, 0, 0, w, h);
  const d = cx.getImageData(0, 0, w, h).data, L = new Float32Array(w * h), hist = new Float64Array(256); for (let i = 0; i < L.length; i++) { L[i] = d[i * 4] * 0.35 + d[i * 4 + 1] * 0.5 + d[i * 4 + 2] * 0.15; hist[L[i] | 0]++; }
  let sum = 0, sb = 0, wb = 0, best = -1, thr = 128; for (let i = 0; i < 256; i++) sum += i * hist[i]; for (let t = 0; t < 256; t++) { wb += hist[t]; const wf = L.length - wb; if (!wb || !wf) continue; sb += t * hist[t]; const v = wb * wf * (sb / wb - (sum - sb) / wf) ** 2; if (v > best) { best = v; thr = t; } }
  let dark = 0, m0 = 0, m1 = 0; for (const v of L) if (v <= thr) { dark++; m0 += v; } else m1 += v; m0 /= dark || 1; m1 /= (L.length - dark) || 1; const inkDark = dark < L.length * 0.55, contrast = m1 - m0;
  const I = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += L[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + r; } }
  const R = Math.round(Math.max(w, h) / 22), ink = new Uint8Array(w * h), uneven = dark / L.length < 0.3 || dark / L.length > 0.7;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = L[y * w + x]; if (!uneven) { ink[y * w + x] = (v <= thr) === inkDark ? 1 : 0; continue; }
    const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R), m = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)); ink[y * w + x] = (inkDark ? m - v : v - m) > Math.max(14, contrast * 0.3) ? 1 : 0;
  }
  // ruled lines: long flat runs that are thin from top to bottom
  for (let y = 1; y < h - 1; y++) { let n = 0; for (let x = 0; x < w; x++) n += ink[y * w + x] || ink[(y - 1) * w + x] || ink[(y + 1) * w + x]; if (n < w * 0.6) continue; for (let x = 0; x < w; x++) { let a = y, b = y; while (a > 0 && ink[(a - 1) * w + x] && y - a < 7) a--; while (b < h - 1 && ink[(b + 1) * w + x] && b - y < 7) b++; if (b - a < 5) for (let j = a; j <= b; j++) ink[j * w + x] = 0; } }
  // Optional subpixel coverage for contours. The original binary mask
  // remains authoritative for assigning pixels to a letter.
  let alpha;
  if (window.WritnTraces && contrast > 0) {
    alpha = new Uint8ClampedArray(w * h);
    for (let i = 0; i < alpha.length; i++) {
      alpha[i] = 255 * (inkDark ? m1 - L[i] : L[i] - m0) / contrast;
    }
  }
  return { w, h, ink, alpha, canvas: cv, k };
}
function blobs(p) {
  const { w, h, ink } = p, lab = new Int32Array(w * h).fill(-1), out = [], st = [];
  for (let i = 0; i < ink.length; i++) { if (!ink[i] || lab[i] >= 0) continue; const c = { id: out.length, x0: w, y0: h, x1: 0, y1: 0, n: 0, sy: 0 }; lab[i] = c.id; st.push(i);
    while (st.length) { const q = st.pop(), x = q % w, y = (q / w) | 0; c.n++; c.sy += y; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= w || b >= h) continue; const r = b * w + a; if (ink[r] && lab[r] < 0) { lab[r] = c.id; st.push(r); } } } out.push(c); }
  p.lab = lab; return out;
}
/* Split the blobs into as many lines as there are lines of words. */
function linesOf(p, all, k) {
  const tall = med(all.map(c => c.y1 - c.y0).sort((a, b) => b - a).slice(0, Math.max(4, all.length >> 1))), big = all.filter(c => c.y1 - c.y0 > tall * 0.45); let cen = [];
  const ys = big.map(c => [c.sy / c.n, c.n]).sort((a, b) => a[0] - b[0]); if (!ys.length) return [];
  for (let i = 0; i < k; i++) cen.push(ys[0][0] + (ys[ys.length - 1][0] - ys[0][0]) * (k === 1 ? 0.5 : i / (k - 1)));
  for (let r = 0; r < 30; r++) { const s = cen.map(() => [0, 0]); for (const [y, n] of ys) { let b = 0; cen.forEach((c, i) => { if (Math.abs(c - y) < Math.abs(cen[b] - y)) b = i; }); s[b][0] += y * n; s[b][1] += n; } cen = cen.map((c, i) => s[i][1] ? s[i][0] / s[i][1] : c); }
  const lines = cen.map(y => ({ y, items: [] })); for (const c of all) { const y = c.sy / c.n; lines.reduce((a, b) => Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a).items.push(c); } return lines.filter(l => l.items.length);
}
/* The band most ink sits in: from the top of an x to the baseline (or cap height, for capitals). */
function bandOf(p, items) {
  const ids = new Set(items.map(c => c.id)), y0 = Math.min(...items.map(c => c.y0)), y1 = Math.max(...items.map(c => c.y1)), x0 = Math.min(...items.map(c => c.x0)), x1 = Math.max(...items.map(c => c.x1)), row = new Float64Array(y1 - y0 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (ids.has(p.lab[y * p.w + x]) && !(x > x0 && p.ink[y * p.w + x - 1])) row[y - y0]++;
  const s = row.map((_, i) => { let a = 0, n = 0; for (let j = -2; j <= 2; j++) if (row[i + j] !== undefined) { a += row[i + j]; n++; } return a / n; }), top = med(Array.from(s).sort((a, b) => b - a).slice(0, Math.max(3, s.length >> 2))) * 0.52;
  let best = [0, 0], i = 0; while (i < s.length) { if (s[i] < top) { i++; continue; } let j = i, miss = 0; while (j < s.length && miss < 4) { miss = s[j] < top ? miss + 1 : 0; j++; } j -= miss; if (j - i > best[1] - best[0]) best = [i, j]; i = j + 1; } return { top: y0 + best[0], base: y0 + best[1] };
}
/* Slices that a letter is made of one or more of. */
function piecesOf(p, items, em) {
  const units = []; for (const c of items.slice().sort((a, b) => a.x0 - b.x0)) { const u = units.find(u => Math.min(u.x1, c.x1) - Math.max(u.x0, c.x0) > 0.45 * Math.min(u.x1 - u.x0 + 1, c.x1 - c.x0 + 1)); if (u) { u.ids.add(c.id); u.x0 = Math.min(u.x0, c.x0); u.x1 = Math.max(u.x1, c.x1); u.y0 = Math.min(u.y0, c.y0); u.y1 = Math.max(u.y1, c.y1); } else units.push({ ids: new Set([c.id]), x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 }); }
  const out = []; units.sort((a, b) => a.x0 + a.x1 - b.x0 - b.x1);
  for (const u of units) {
    const cuts = []; if (u.x1 - u.x0 > 0.42 * em) {
      const col = []; for (let x = u.x0; x <= u.x1; x++) { let n = 0, runs = 0, on = false; for (let y = u.y0; y <= u.y1; y++) { const v = u.ids.has(p.lab[y * p.w + x]); if (v) { n++; if (!on) runs++; } on = v; } col.push(n + (runs - 1) * 0.06 * em); }
      const r = Math.max(2, Math.round(0.05 * em)), lim = med(col) * 1.25; for (let i = r; i < col.length - r; i++) { if (col[i] > lim || col[i - 1] === col[i]) continue; let e = i; while (col[e + 1] === col[i]) e++; let low = true; for (let j = 1; j <= r && low; j++) low = col[i - j] >= col[i] && (col[e + j] === undefined || col[e + j] >= col[i]); const x = u.x0 + ((i + e) >> 1); if (low && (!cuts.length || x - cuts[cuts.length - 1] > 0.09 * em)) cuts.push(x); }
      for (let a = u.x0, i = 0; i <= cuts.length; i++) { const b = i < cuts.length ? cuts[i] : u.x1; if (b - a > 0.5 * em) { cuts.splice(i, 0, Math.round((a + b) / 2)); i--; if (cuts.length > 60) break; continue; } a = b; }
    }
    let a = u.x0; for (const c of cuts.concat([u.x1 + 1])) { out.push({ ids: u.ids, x0: a, x1: c - 1, y0: u.y0, y1: u.y1, joined: a !== u.x0 }); a = c; }
  }
  return out;
}
function crop(p, ps, em, base, left, G, PX) {
  const x0 = Math.min(...ps.map(q => q.x0)), x1 = Math.max(...ps.map(q => q.x1)), m = new Float32Array(G * G), s = em / PX; let any = 0, ya = p.h, yb = 0;
  for (let y = 0; y < G; y++) { const v = base + (M.Y0 + (y + 0.5) / PX) * em, iy = Math.floor(v); if (iy < 0 || iy >= p.h) continue; for (let x = 0; x < G; x++) { const ix = Math.floor(x0 + ((x + 0.5) / PX + M.X0 - left) * em); if (ix < x0 || ix > x1) continue; const id = p.lab[iy * p.w + ix]; if (id < 0) continue; for (const q of ps) if (ix >= q.x0 && ix <= q.x1 && q.ids.has(id)) { m[y * G + x] = 1; any++; if (iy < ya) ya = iy; if (iy > yb) yb = iy; break; } } }
  return { mask: m, any, x0, x1, y0: ya, y1: yb, s };
}

/* Best reading of one line. Returns null when the line cannot hold these letters. */
async function align(model, p, line, text, em, base) {
  const info = model.info.shape, want = []; let sp = false; for (const ch of text) { if (/\s/.test(ch)) { sp = want.length > 0; continue; } if (model.has(ch)) want.push({ ch, sp }); sp = false; }
  const ps = piecesOf(p, line.items, em), P = ps.length, C = want.length, MAX = 7; if (!P || !C) return null;
  // Cutting through a thick stroke often assigns a detached fragment of
  // the next letter to its neighbour. Prefer the narrowest plausible seam.
  for (const s of ps) {
    s.cross = 0;
    if (!s.joined) continue;
    for (let y = 0; y < p.h; y++) {
      const i = y * p.w + s.x0;
      if (s.ids.has(p.lab[i]) && s.ids.has(p.lab[i - 1])) s.cross++;
    }
  }
  const spans = [], fields = []; for (let i = 0; i < P; i++) for (let j = i + 1; j <= Math.min(P, i + MAX); j++) { const part = ps.slice(i, j), w = Math.max(...part.map(q => q.x1)) - Math.min(...part.map(q => q.x0)) + 1; if (w > 1.3 * em && j > i + 1) break; const c = crop(p, part, em, base, 0.05, N, N / M.SPAN); if (!c.any) continue; spans[i * (P + 1) + j] = { i, j, w: w / em, c, at: fields.length }; fields.push(fieldOf(c.mask)); }
  if (!fields.length) return null; const logp = await model.recognise(fields);
  const cost = new Float64Array((C + 1) * (P + 1)).fill(INF), back = new Int32Array((C + 1) * (P + 1)); cost[0] = 0; const at = (c, i) => c * (P + 1) + i, SKIP = 5;
  for (let c = 0; c <= C; c++) for (let i = 0; i <= P; i++) {
    const v = cost[at(c, i)]; if (v >= INF) continue;
    if (i < P && v + SKIP < cost[at(c, i + 1)]) { cost[at(c, i + 1)] = v + SKIP; back[at(c, i + 1)] = -1; }
    if (c < C) for (let j = i + 1; j <= Math.min(P, i + MAX); j++) {
      const s = spans[i * (P + 1) + j]; if (!s) continue; const ch = want[c].ch, k = model.index.get(ch), alt = ch.toLowerCase() === ch ? ch.toUpperCase() : ch.toLowerCase(), ka = model.index.get(alt);
      let lp = logp[s.at][k]; if (ka !== undefined) lp = Math.max(lp, logp[s.at][ka] - 0.8);       // case is a matter of size, which is uncertain here
      let q = v + Math.min(9, -lp) + 0.35 * Math.min(12, ((s.w - info.w[k]) / 0.16) ** 2); q += Math.min(2.5, ps[i].cross / em * 22);
      if (i > 0) { const g = (ps[i].x0 - ps[i - 1].x1) / em; q += want[c].sp ? (g < 0.14 ? 3.5 : 0) : Math.max(0, g - 0.12) * 9; }
      if (q < cost[at(c + 1, j)]) { cost[at(c + 1, j)] = q; back[at(c + 1, j)] = i; }
    }
  }
  if (cost[at(C, P)] >= INF) return null; const found = []; let c = C, j = P; while (j > 0 || c > 0) { const b = back[at(c, j)]; if (b === -1) { j--; continue; } const s = spans[b * (P + 1) + j], w = want[c - 1]; found.unshift({ ch: w.ch, sp: w.sp, part: ps.slice(b, j), sure: Math.exp(logp[s.at][model.index.get(w.ch)]) }); c--; j = b; }
  return { found, cost: cost[at(C, P)] / C, em, base };
}

async function image(model, img, text, o) {
  o = o || {}; const p = inkOf(img, o.max), all = blobs(p), rows = text.split('\n').map(s => s.trim()).filter(Boolean), info = model.info.shape, tell = o.onStep || (() => {});
  const bigs = all.map(c => c.n).sort((a, b) => b - a), min = Math.max(6, (bigs[Math.min(bigs.length - 1, 8)] || 0) * 0.012), keep = all.filter(c => c.n >= min && !(c.x1 - c.x0 > p.w * 0.95 && c.y1 - c.y0 > p.h * 0.95));
  const lines = linesOf(p, keep, Math.max(1, rows.length)), got = []; let scale = 0;      // the first line settles how large the writing is
  for (let i = 0; i < lines.length; i++) {
    const row = rows[i]; if (!row) continue; const band = bandOf(p, lines[i].items), caps = !/[a-z]/.test(row), H = Math.max(6, band.base - band.top), est = o.em ? [o.em * p.k] : scale ? [H / (caps ? 0.7 : info.xh) * scale] : [0.85, 1, 1.2].map(s => H / (caps ? 0.7 : info.xh) * s); let best = null;
    for (const em of est) { const r = await align(model, p, lines[i], row, em, o.base && o.base[i] !== undefined ? o.base[i] * p.k : band.base); if (r && (!best || r.cost < best.cost)) best = r; }
    if (best) { got.push(best); if (!scale) scale = best.em / (H / (caps ? 0.7 : info.xh)); } await tell({ line: i + 1, lines: lines.length, got });
  }
  // one scale for the whole page, so big and small lines stay big and small
  const samples = [], em = med(got.map(g => g.em)), gaps = [], spaces = [], drift = [];
  for (const g of got) { const same = Math.abs(Math.log(g.em / em)) < 0.45 ? em : g.em; let prev = null;
    for (const f of g.found) {
      const k = model.index.get(f.ch), c = crop(p, f.part, same, g.base, info.l[k], G, PX); if (!c.any) continue; const field = fieldOf(c.mask), reach = window.WritnSet.reachOf(field), o = c.x0 / same - info.l[k];
      const s = { ch: f.ch, field, sure: f.sure, reach, box: { x: c.x0 / p.k, y: c.y0 / p.k, w: (c.x1 - c.x0 + 1) / p.k, h: (c.y1 - c.y0 + 1) / p.k } };
      if (window.WritnTraces) s.capture = window.WritnTraces.crop(p, f.part, c, same, g.base);
      samples.push(s);
      if (!/[gjpqyQ,;'"\-.:*=+]/.test(f.ch)) drift.push((c.y1 + 1 - g.base) / same); if (prev) (f.sp ? spaces : gaps).push(f.sp ? (c.x0 - prev.x1) / same : o - prev.o - window.WritnSet.fit(prev.reach, reach, 0)); prev = { reach, o, x1: c.x1 };
    } }
  const rhythm = gaps.length > 3 ? { gap: Math.max(-0.12, Math.min(0.3, med(gaps))), space: spaces.length ? Math.max(0.16, Math.min(0.9, med(spaces))) : 0.34, drift: Math.max(0.006, Math.min(0.05, sdv(drift))), lean: 0.014, scale: 0.02 } : null;
  return { samples, rhythm, canvas: p.canvas, em: em / p.k, cost: got.length ? got.reduce((a, g) => a + g.cost, 0) / got.length : INF, lines: got.length, want: rows.join('').replace(/\s/g, '').length };
}

/* Letters of an installed or dropped font, as samples. */
function font(model, family, chars) {
  const cv = document.createElement('canvas'); cv.width = cv.height = G; const cx = cv.getContext('2d', { willReadFrequently: true }), face = /^[a-z-]+$/.test(family) ? family : JSON.stringify(family); cx.font = `200px ${face}`; const cap = cx.measureText('H').actualBoundingBoxAscent || 140, px = 200 * 0.7 * PX / cap, out = [];
  for (const ch of chars || 'aegnorstdhybkSRHEAGM25') { if (!model.has(ch)) continue;
    // Ask two different fallback families. A character supplied by the
    // imported face has the same metrics with either fallback.
    if (/^given\d+$/.test(family)) {
      const metrics = fallback => {
        cx.font = px + 'px ' + face + ', ' + fallback;
        const m = cx.measureText(ch);
        return [m.width, m.actualBoundingBoxLeft, m.actualBoundingBoxRight, m.actualBoundingBoxAscent].join(',');
      };
      if (metrics('serif') !== metrics('monospace')) continue;
    }
    cx.clearRect(0, 0, G, G); cx.font = `${px}px ${face}`; cx.fillText(ch, -M.X0 * PX, -M.Y0 * PX); const d = cx.getImageData(0, 0, G, G).data, m = new Float32Array(G * G); let n = 0; for (let i = 0; i < m.length; i++) { m[i] = d[i * 4 + 3] / 255; n += m[i]; } if (n > 12) {
      const s = { ch, field: fieldOf(m), sure: 1 };
      if (window.WritnTraces) s.capture = window.WritnTraces.font(face, cap, ch);
      out.push(s);
    }
  }
  return out;
}
/* How much this writer varies: the difference between votes for the same letter written twice. */
function spread(samples, votes) {
  const by = {}; samples.forEach((s, i) => (by[s.ch] = by[s.ch] || []).push(votes.each[i])); const Z = M.Z, v = new Float32Array(Z); let n = 0;
  for (const k in by) { const g = by[k]; if (g.length < 2) continue; const m = new Float32Array(Z); for (const z of g) for (let i = 0; i < Z; i++) m[i] += z[i] / g.length; for (const z of g) for (let i = 0; i < Z; i++) v[i] += (z[i] - m[i]) ** 2; n += g.length - 1; }
  return n >= 6 ? v.map(x => Math.sqrt(x / n)) : null;
}
window.WritnRead = { image, font, spread, fieldOf };
})();
