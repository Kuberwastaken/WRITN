/* A taught hand as a file (.writn), and as something the Matter pages can pick up.
   .writn is JSON: { writn: 1, name, model: <training step it belongs to>, zs: 4 styles, rhythm, spread,
                     delta: { layer: { f16: base64 } },
                     detail: { chars, f16 } or legacy own: { chars, zs, delta } }
   A v1 hand may now include optional local traces and a fitted outline prior. */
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
H.pack = async function (model, hand) {
  const j = Object.assign({ writn: 1, name: hand.name, model: model.info.steps, rhythm: hand.rhythm,
    spread: hand.spread ? Array.from(hand.spread, v => +v.toFixed(5)) : null }, await packPart(model, hand));
  if (hand.own) j.own = Object.assign({ chars: hand.own.chars }, await packPart(model, hand.own));
  if (hand.basis) j.basis = hand.basis.map(row => Array.from(row, v => +v.toFixed(5)));
  if (hand.detail) {
    const a = await hand.detail.weights.data();
    j.detail = { chars: hand.detail.chars, f16: b64(new Uint8Array(Uint16Array.from(a, to16).buffer)) };
  }
  if (hand.structure) j.structure = hand.structure;
  if (hand.traces) j.traces = hand.traces;
  if (hand.behavior) j.behavior = hand.behavior;
  for(const prop of ['baseline','observed','gap'])if(hand[prop]!=null)j[prop]=hand[prop];
  return JSON.stringify(j);
};
function unpack(s, size) {
  if (typeof s !== 'string' || s.length !== 4 * Math.ceil(2 * size / 3)) throw Error('Invalid weight count.');
  const data = new Uint16Array(un64(s).buffer);
  if (data.length !== size || data.some(h => (h & 0x7c00) === 0x7c00)) throw Error('Invalid weights.');
  return Float32Array.from(data, from16);
}
const openPart = (model, j) => {
  const Z = window.WritnModel.Z;
  if (!Array.isArray(j.zs) || j.zs.length !== 4 || j.zs.some(z => !Array.isArray(z) || z.length !== Z || z.some(v => !Number.isFinite(v) || Math.abs(v) > 1e4))) throw Error('That isn’t a WRITN style.');
  const delta = {};
  for (const k in j.delta || {}) {
    if (!model.w[k] || !k.startsWith('D.')) throw Error('Unknown decoder layer.');
    const a = unpack(j.delta[k].f16, model.w[k].size);
    delta[k] = tf.add(model.w[k], tf.tensor(a, model.w[k].shape));
  }
  return { zs: j.zs.map(z => Float32Array.from(z)), delta: Object.keys(delta).length ? delta : null };
};
H.open = function (model, text) {
  const j = JSON.parse(text), { Z, FEATURES, N } = window.WritnModel, num = (v, d) => Number.isFinite(v) ? v : d;
  if (!j || j.writn !== 1) throw Error('That isn’t a WRITN style.');
  if (j.model !== model.info.steps) throw Error('That style was taught to a different version of the model.');
  const r = j.rhythm;
  return tf.tidy(() => {
    const main = openPart(model, j), own = j.own ? Object.assign(openPart(model, j.own), { chars: String(j.own.chars || '') }) : null;
    const hand = new window.WritnHand(main.zs, {
      name: String(j.name || 'A hand').slice(0, 40), delta: main.delta, own,
      spread: Array.isArray(j.spread) && j.spread.length === Z && j.spread.every(v => Number.isFinite(v) && v >= 0) ? Float32Array.from(j.spread) : null,
      rhythm: r ? { gap: num(r.gap, 0.07), space: num(r.space, 0.34), drift: num(r.drift, 0.012), lean: num(r.lean, 0.012), scale: num(r.scale, 0.014) } : null
    });
    if (j.detail) {
      const chars = j.detail.chars;
      if (own || typeof chars !== 'string' || !chars || chars.length > model.chars.length || [...chars].some(ch => !model.has(ch))) throw Error('Invalid detail layer.');
      hand.detail = { chars, weights: tf.tensor2d(unpack(j.detail.f16, FEATURES * N * N), [FEATURES, N * N]) };
    }
    if (j.basis) {
      if (!Array.isArray(j.basis) || j.basis.length > 160 || j.basis.some(row => !Array.isArray(row) || row.length !== Z || row.some(v => !Number.isFinite(v) || Math.abs(v) > 1))) throw Error('Invalid variation.');
      hand.basis = j.basis.map(row => Float32Array.from(row));
    }
    if (j.structure) {
      const { id, width, height, slant, weight, score } = j.structure;
      if (typeof id !== 'string' || !/^[a-z0-9]{1,60}$/.test(id) ||
          ![width,height,slant,weight].every(Number.isFinite) ||
          width < .5 || width > 1.7 || height < .65 || height > 1.5 ||
          Math.abs(slant) > .65 || Math.abs(weight) > .04) throw Error('Invalid structural fit.');
      hand.structure = { id, width, height, slant, weight, score:num(score,0) };
    }
    if (j.traces) {
      hand.traces=Object.create(null);
      for(const [ch,d] of Object.entries(j.traces)){
        if(!model.has(ch)||typeof d!=='string'||d.length>20000||!/^M[MLCQZ0-9 .-]+Z$/.test(d))throw Error('Invalid trace.');
        window.WritnStructure?.commands(d);
        hand.traces[ch]=d;
      }
    }
    if(Array.isArray(j.baseline)&&j.baseline.length===65&&j.baseline.every(x=>Number.isFinite(x)&&Math.abs(x)<=1))hand.baseline=j.baseline.slice();
    if(typeof j.observed==='string')hand.observed=j.observed.slice(0,80);
    if(Number.isFinite(j.gap))hand.gap=Math.max(-.02,Math.min(.14,j.gap));
    if (j.behavior?.version === 1) {
      const opt=j.behavior, limit=(x,a,b,f)=>Math.max(a,Math.min(b,num(x,f)));
      hand.behavior={ version:1, context:limit(opt.context,0,2,1), spacing:limit(opt.spacing,-.1,.25,0),
        bend:limit(opt.bend,-.5,.5,0), pace:limit(opt.pace,-1,1,0), rules:window.WritnFlow?.rules(opt.rules)??[] };
    }
    return hand;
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
