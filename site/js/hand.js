/* A taught hand as a file (.writn), and as something the Matter pages can pick up.
   .writn is JSON: { writn: 1, name, model: <training step it belongs to>, zs: 4 styles, rhythm, spread,
                     delta: { layer: { f16: base64 } },
                     own: { chars, zs, delta } for the letters the writer showed }
   It holds no letters. The model writes those. */
(function () {
'use strict';
const tf = window.tf;
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const f = new Float32Array(1), u = new Uint32Array(f.buffer);
const to16 = v => { f[0] = v; const x = u[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112, m = x & 0x7fffff; if (e <= 0) return e < -10 ? s : s | ((m | 0x800000) >> (14 - e)); return e > 30 ? s | 0x7bff : s | (e << 10) | (m >> 13); };
const from16 = h => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e ? s * (1 + m / 1024) * 2 ** (e - 15) : s * m * 2 ** -24; };
const H = window.WritnFile = {};

/* Layers that moved are stored as the difference from the model they started from. */
const packPart = async (model, part) => {
  const d = {}; for (const k in part.delta || {}) { const t = tf.sub(part.delta[k], model.w[k]), a = await t.data(); t.dispose(); d[k] = { f16: b64(new Uint8Array(Uint16Array.from(a, to16).buffer)) }; }
  return { zs: part.zs.map(z => Array.from(z, v => +v.toFixed(5))), delta: d };
};
H.pack = async (model, hand) => JSON.stringify(Object.assign({ writn: 1, name: hand.name, model: model.info.steps, rhythm: hand.rhythm, spread: hand.spread ? Array.from(hand.spread, v => +v.toFixed(5)) : null }, await packPart(model, hand), hand.own ? { own: Object.assign({ chars: hand.own.chars }, await packPart(model, hand.own)) } : {}));
const openPart = (model, j) => {
  const Z = window.WritnModel.Z; if (!Array.isArray(j.zs) || j.zs.length !== 4 || j.zs.some(z => !Array.isArray(z) || z.length !== Z || z.some(v => !Number.isFinite(v)))) throw new Error('That isn’t a WRITN style.'); const delta = {};
  for (const k in j.delta || {}) { if (!model.w[k] || !k.startsWith('D.')) continue; const a = Float32Array.from(new Uint16Array(un64(j.delta[k].f16).buffer), from16); delta[k] = tf.tidy(() => tf.keep(tf.add(model.w[k], tf.tensor(a, model.w[k].shape)))); }
  return { zs: j.zs.map(z => Float32Array.from(z)), delta: Object.keys(delta).length ? delta : null };
};
H.open = function (model, text) {
  const j = JSON.parse(text), Z = window.WritnModel.Z, num = (v, d) => Number.isFinite(v) ? v : d;
  if (!j || j.writn !== 1) throw new Error('That isn’t a WRITN style.');
  if (j.model !== model.info.steps) throw new Error('That style was taught to a different version of the model.');
  const main = openPart(model, j), own = j.own ? Object.assign(openPart(model, j.own), { chars: String(j.own.chars || '') }) : null;
  const r = j.rhythm;
  return new window.WritnHand(main.zs, {
    name: String(j.name || 'A hand').slice(0, 40), delta: main.delta, own,
    spread: Array.isArray(j.spread) && j.spread.length === Z ? Float32Array.from(j.spread) : null,
    rhythm: r ? { gap: num(r.gap, 0.07), space: num(r.space, 0.34), drift: num(r.drift, 0.012), lean: num(r.lean, 0.012), scale: num(r.scale, 0.014) } : null
  });
};
/* Two versions of every letter, kept in this browser for the Matter pages (LearnedSource in writn-core.js). */
H.share = async function (model, writer, name) {
  const V = 2, chars = model.chars, N2 = 4096, out = new Uint8Array(V * chars.length * N2), adv = [], items = [];
  for (let v = 0; v < V; v++) for (const ch of chars) items.push({ ch, z: writer.styleFor(Object.assign(writer.make(ch), { mood: null }), writer.hand.zs) });
  (await model.write(items, writer.hand)).forEach((g, i) => { adv.push(+g.adv.toFixed(3)); for (let k = 0; k < N2; k++) out[i * N2 + k] = Math.max(0, Math.min(255, g.field[k] * 127.5 + 127.5)); });
  let list = []; try { list = JSON.parse(localStorage.getItem('writn.hands') || '[]'); } catch (e) { /* unreadable: start again */ }
  list = [{ name, chars, variants: V, adv, fields: b64(out) }].concat(list.filter(h => h.name !== name)).slice(0, 4);
  while (list.length) { try { localStorage.setItem('writn.hands', JSON.stringify(list)); return true; } catch (e) { list.pop(); } }
  return false;
};
})();
