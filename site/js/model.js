/* The WRITN model in the browser: the graph of train/model.py, run and trained with TensorFlow.js.

   const m = await WritnModel.load('model/');
   const z = await m.read([{field, ch}, ...]);       // a few letters in, one style out (Float32Array 64)
   const out = await m.write([{z, ch}, ...]);        // [{field: Float32Array(4096), adv}], made, not looked up
   const hand = await m.learn(samples, {onStep});    // fine-tune on samples; a Hand writes like them
   A field is a 64x64 signed distance field in units of CLIP em, positive inside the ink. */
(function () {
'use strict';
const tf = window.tf;
const N = 64, SPAN = 1.5, X0 = -0.3, Y0 = -1.0, CLIP = 0.2, Z = 64, LEVELS = 4;
const act = x => tf.leakyRelu(x, 0.2);
/* Shaders are compiled per shape, so batches only come in a few sizes. */
const SIZES = [1, 2, 4, 8, 16, 32, 64], sized = n => SIZES.find(s => s >= n) || 64;
/* Adam ignores the scale of a loss, but graphics cards drop very small gradients, so the loss is trained large. */
const BIG = 4096;
const pnorm = x => tf.div(x, tf.sqrt(tf.add(tf.mean(tf.square(x), -1, true), 1e-6)));

/* A quadratic expansion of the learned character embedding supplies stable
   features, while the decoder's hidden state varies with the current style. */
const FEATURES = 128;
function features(h, e) {
  const folded = tf.sum(tf.reshape(h, [h.shape[0], -1, 32]), 1);
  return tf.div(tf.concat([pnorm(e), pnorm(tf.square(e)), pnorm(folded)], 1), Math.sqrt(FEATURES));
}

/* Factor X Xᵀ + diag(penalty) in double precision. */
function cholesky(x, penalty) {
  const n = penalty.length, width = x.length / n, L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = i === j ? penalty[i] : 0;
      for (let k = 0; k < width; k++) s += x[i * width + k] * x[j * width + k];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = i === j ? Math.sqrt(s) : s / L[j * n + j];
    }
  }
  return L;
}

/* Solve (X Xᵀ + diag(penalty)) A = X. At most 80 equations. */
function ridge(x, penalty) {
  const n = penalty.length, L = cholesky(x, penalty), a = Float64Array.from(x);
  for (let k = 0; k < FEATURES; k++) {
    for (let i = 0; i < n; i++) {
      let s = a[i * FEATURES + k];
      for (let j = 0; j < i; j++) s -= L[i * n + j] * a[j * FEATURES + k];
      a[i * FEATURES + k] = s / L[i * n + i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = a[i * FEATURES + k];
      for (let j = i + 1; j < n; j++) s -= L[j * n + i] * a[j * FEATURES + k];
      a[i * FEATURES + k] = s / L[i * n + i];
    }
  }
  return Float32Array.from(a);
}

/* A style per depth, plus whatever weights moved while learning. */
class Hand {
  constructor(z, opts) { opts = opts || {}; this.zs = Array.isArray(z) ? z : [z, z, z, z]; this.delta = opts.delta || null; this.name = opts.name || 'untitled'; this.rhythm = opts.rhythm || null; this.spread = opts.spread || null; this.own = opts.own || null; }
  get z() { return this.zs[0]; }
  dispose() { tf.dispose([this.delta, this.own && this.own.delta, this.detail && this.detail.weights]); }
}

class Model {
  static async load(base) {
    tf.env().set('WEBGL_USE_SHAPES_UNIFORMS', true);      // one shader per operation, not one per shape
    await tf.ready();
    const info = await fetch(base + 'writn.json', { cache: 'no-cache' }).then(r => r.json()), buf = await fetch(base + 'writn.bin?v=' + info.steps).then(r => r.arrayBuffer());      // weights are cached per training step
    return new Model(info, buf);
  }
  constructor(info, raw) {
    this.info = info; this.chars = info.chars; this.index = new Map(Array.from(info.chars).map((c, i) => [c, i])); this.w = {};
    const bytes = new Int8Array(raw), scales = new Float32Array(info.scales);
    for (const t of info.tensors) {                        // 8 bits a weight, 16 where edges depend on it, one scale per output
      const n = t.shape.reduce((a, b) => a * b, 1), c = t.shape[t.shape.length - 1], d = new Float32Array(n), v = t.bits === 16 ? new Int16Array(raw, t.at, n) : bytes.subarray(t.at, t.at + n); for (let i = 0; i < n; i++) d[i] = v[i] * scales[t.scale + i % c];
      this.w[t.name] = tf.tensor(d, t.shape);
    }
  }
  has(ch) { return this.index.has(ch); }
  dense(w, n, x) { return tf.add(tf.matMul(x, w[n + '.w']), w[n + '.b']); }
  conv(w, n, x, stride) { return tf.add(tf.conv2d(x, w[n + '.w'], stride || 1, 1), w[n + '.b']); }

  /* ---- reading ---- */
  trunk(x) {
    const w = this.w; for (let i = 0; i < 4; i++) x = pnorm(act(this.conv(w, 'E.conv.' + i, x, 2)));
    return act(this.dense(w, 'E.fc', tf.reshape(tf.transpose(x, [0, 3, 1, 2]), [x.shape[0], -1])));
  }
  stack(fields, n) { n = n || fields.length; const d = new Float32Array(n * N * N); fields.forEach((f, i) => d.set(f, i * N * N)); return tf.tensor4d(d, [n, N, N, 1]); }
  ids(chs, n) { const d = new Int32Array(n || chs.length); chs.forEach((c, i) => { d[i] = this.index.get(c) || 0; }); return tf.tensor1d(d, 'int32'); }
  /* log-probability of every character for each field: rows of chars.length */
  async recognise(fields) {
    const out = [], B = 64;
    for (let i = 0; i < fields.length; i += B) {
      const part = fields.slice(i, i + B), t = tf.tidy(() => tf.logSoftmax(this.dense(this.w, 'E.read', this.trunk(this.stack(part, sized(part.length))))));
      const d = await t.data(), k = this.chars.length; t.dispose(); for (let j = 0; j < part.length; j++) out.push(d.subarray(j * k, j * k + k));
    }
    return out;
  }
  /* One vote for the style per letter, and the trust-weighted style of all of them. */
  async votes(samples) {
    const n = samples.length <= 64 ? sized(samples.length) : samples.length, t = tf.tidy(() => {
      const h = this.trunk(this.stack(samples.map(s => s.field), n)), e = tf.gather(this.w['E.emb'], this.ids(samples.map(s => s.ch), n));
      return this.dense(this.w, 'E.out', act(this.dense(this.w, 'E.mix', tf.concat([h, e], 1))));
    });
    const d = await t.data(); t.dispose(); const rows = samples.map((_, i) => d.slice(i * (Z + 1), (i + 1) * (Z + 1)));
    const mx = Math.max(...rows.map(r => r[Z])), tr = rows.map(r => Math.exp(r[Z] - mx)), sum = tr.reduce((a, b) => a + b, 0), z = new Float32Array(Z);
    rows.forEach((r, i) => { for (let k = 0; k < Z; k++) z[k] += r[k] * tr[i] / sum; });
    return { z, each: rows.map(r => r.slice(0, Z)), trust: tr.map(t => t / sum) };
  }
  async read(samples) { return (await this.votes(samples)).z; }

  /* ---- writing ---- */
  decode(w, zs, ids, detail, includeFeatures = false) {
    const e = tf.gather(w['D.emb'], ids); let h = act(this.dense(w, 'D.start', tf.concat([zs[0], e], 1)));
    for (let i = 0; i < LEVELS - 1; i++) h = tf.add(h, act(tf.add(this.dense(w, 'D.mix.' + i, pnorm(h)), this.dense(w, 'D.film.' + i, tf.concat([zs[i + 1], e], 1)))));
    h = pnorm(h);
    let field = this.dense(w, 'D.last', h);
    if (detail) field = tf.add(field, tf.matMul(features(h, e), detail.weights));
    const output = [tf.reshape(field, [-1, N, N, 1]), tf.add(tf.mul(this.dense(w, 'D.adv', h), 0.1), 0.55)];
    if (includeFeatures) output.push(h, e);
    return output;
  }
  weights(part) { return part && part.delta ? Object.assign({}, this.w, part.delta) : this.w; }
  /* items: [{ch, z}] where z is a style or one style per depth. hand: what moved while learning.
     Letters the writer showed come from the part of the hand that studied them closely; the rest from the part that did not. */
  async write(items, hand) {
    const out = new Array(items.length), own = hand && hand.own, detail = hand && hand.detail, close = [], rest = [];
    const known = own || detail;
    items.forEach((it, i) => (known && known.chars.includes(it.ch) ? close : rest).push(i));
    const run = async (idx, part, shift, layer) => {
      const w = this.weights(part);
      for (let i = 0; i < idx.length; i += 64) {
        const ids = idx.slice(i, i + 64), n = sized(ids.length);
        const [f, a] = tf.tidy(() => {
          const zs = []; for (let l = 0; l < LEVELS; l++) { const d = new Float32Array(n * Z); ids.forEach((q, k) => { const z = items[q].z instanceof Float32Array ? items[q].z : items[q].z[l]; for (let v = 0; v < Z; v++) d[k * Z + v] = z[v] + (shift ? own.zs[l][v] - hand.zs[l][v] : 0); }); zs.push(tf.tensor2d(d, [n, Z])); }
          return this.decode(w, zs, this.ids(ids.map(q => items[q].ch), n), layer);
        });
        const [fd, ad] = await Promise.all([f.data(), a.data()]); f.dispose(); a.dispose(); ids.forEach((q, k) => { out[q] = { ch: items[q].ch, field: fd.slice(k * N * N, (k + 1) * N * N), adv: ad[k] }; });
      }
    };
    await run(rest, hand, false); await run(close, own || hand, !!own, detail); return out;
  }

  /* ---- being pulled ---- */
  /* How should the style change so the outline of ch passes through these places? ask: [[x, y, weight]] in em.
     off: what this particular letter adds to the style at each depth. Returns the gradient for the 64 numbers. */
  async pull(ch, z, off, ask) {
    const K = 4 * ask.length, ids = new Int32Array(K), wt = new Float32Array(K); ask.forEach(([x, y], i) => { const u = (x - X0) / SPAN * N - 0.5, v = (y - Y0) / SPAN * N - 0.5, a = Math.max(0, Math.min(N - 2, Math.floor(u))), b = Math.max(0, Math.min(N - 2, Math.floor(v))), p = u - a, q = v - b; ids.set([b * N + a, b * N + a + 1, (b + 1) * N + a, (b + 1) * N + a + 1], i * 4); wt.set([(1 - p) * (1 - q), p * (1 - q), (1 - p) * q, p * q], i * 4); });
    const g = tf.tidy(() => { const id = this.ids([ch]), at = tf.tensor1d(ids, 'int32'), w = tf.tensor2d(wt, [ask.length, 4]), much = tf.tensor1d(ask.map(a => a[2])), add = off.map(o => tf.tensor2d(o, [1, Z])); return tf.grad(s => { const [f] = this.decode(this.w, add.map(o => tf.add(s, o)), id); return tf.sum(tf.mul(much, tf.square(tf.sum(tf.mul(tf.reshape(tf.gather(tf.reshape(f, [-1]), at), [ask.length, 4]), w), 1)))); })(tf.tensor2d(z, [1, Z])); });
    const d = await g.data(); g.dispose(); return d;
  }

  /* ---- learning ---- */
  /* How far the model's version of the samples is from the samples: share of ink they have in common, 0 to 1. */
  async likeness(samples, hand) {
    const out = await this.write(samples.map(s => ({ ch: s.ch, z: hand.zs })), hand); let sum = 0;
    out.forEach((g, i) => { const t = samples[i].field; let n = 0, u = 0; for (let k = 0; k < t.length; k++) { const a = g.field[k] > 0, b = t[k] > 0; if (a && b) n++; if (a || b) u++; } sum += u ? n / u : 1; }); return sum / out.length;
  }
  /* One target per character. Read confidence controls the contribution of uncertain
     cuts without throwing unusual lettering away. Frequencies in prose are incidental. */
  examples(samples, votes) {
    const groups = new Map();
    samples.forEach((s, i) => {
      if (!groups.has(s.ch)) groups.set(s.ch, []);
      groups.get(s.ch).push({ s, i, q: Number.isFinite(s.sure) ? Math.sqrt(Math.max(0.04, Math.min(1, s.sure))) : 1 });
    });
    const trust = [], examples = [];
    for (const [ch, group] of groups) {
      const centre = new Float32Array(N * N), sum = group.reduce((a, v) => a + v.q, 0);
      for (const { s, i, q } of group) {
        trust[i] = votes.trust[i] * q / group.length;
        for (let j = 0; j < centre.length; j++) centre[j] += s.field[j] * q / sum;
      }
      // A mean of offset fine strokes can have no ink left at all. Choose the
      // example nearest the weighted centre and keep its actual topology.
      let field, best = Infinity;
      for (const { s, q } of group) {
        let d = 0;
        for (let j = 0; j < centre.length; j++) d += (s.field[j] - centre[j]) ** 2;
        const score = (d + 1e-6) / q;
        if (score < best) { field = s.field; best = score; }
      }
      examples.push({ ch, field, confidence: sum / group.length });
    }
    const sum = trust.reduce((a, b) => a + b, 0), z = new Float32Array(Z);
    votes.each.forEach((v, i) => { for (let j = 0; j < Z; j++) z[j] += v[j] * trust[i] / sum; });
    votes.z = z; votes.trust = trust.map(v => v / sum);
    return examples;
  }

  /* Learn which coordinates move together when the writer repeats a character.
     Normalising each column gives a factor of the within-character correlation
     matrix. Spread (read.js) sets the magnitude separately. */
  variation(samples, votes) {
    const groups = new Map(), basis = [], norm = new Float64Array(Z);
    samples.forEach(({ ch }, i) => {
      if (!groups.has(ch)) groups.set(ch, []);
      groups.get(ch).push(votes.each[i]);
    });
    if (samples.length - groups.size < 6) return null;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const mean = new Float64Array(Z);
      for (const z of group) for (let k = 0; k < Z; k++) mean[k] += z[k] / group.length;
      for (const z of group) {
        const d = z.map((x, k) => x - mean[k]);
        for (let k = 0; k < Z; k++) norm[k] += d[k] ** 2;
        basis.push(d);
      }
    }
    // Store an aggregate factor, keeping individual votes out of the file.
    const x = new Float64Array(Z * basis.length);
    for (let k = 0; k < Z; k++) {
      const scale = Math.sqrt(norm[k]) || 1;
      basis.forEach((d, j) => { x[k * basis.length + j] = d[k] / scale; });
    }
    const L = cholesky(x, new Float64Array(Z).fill(1e-8));
    return Array.from({ length: Z }, (_, i) => Float32Array.from({ length: Z }, (_, j) => L[j * Z + i]));
  }

  /* Fit a shared linear head on what the base network still misses.
     It only applies to observed characters, preserving transfer to unseen ones. */
  async adapt(hand, examples, target, ids) {
    const n = examples.length;
    const [x, residual] = tf.tidy(() => {
      const z = hand.zs.map(v => tf.tile(tf.tensor2d(v, [1, Z]), [n, 1]));
      const [p, , h, e] = this.decode(this.weights(hand), z, ids, null, true);
      return [features(h, e), tf.reshape(tf.sub(target, p), [n, N * N])];
    });
    try {
      const a = ridge(await x.data(), examples.map(s => 0.003 / s.confidence ** 2));
      const weights = tf.tidy(() => tf.matMul(tf.tensor2d(a, [n, FEATURES]), residual, true));
      return { chars: examples.map(s => s.ch).join(''), weights };
    } finally { tf.dispose([x, residual]); }
  }

  /* Learn a style that transfers, then solve the detail layer in one pass. */
  async learn(samples, o) {
    if (!samples.length || samples.some(s => !this.has(s.ch) || s.field.length !== N * N || !s.field.every(Number.isFinite))) throw Error('Invalid lettering examples');
    o = Object.assign({}, this.info.recipe, o || {});
    const v = await this.votes(samples), examples = this.examples(samples, v), n = examples.length;
    const losses = [], hand = new Hand(Array.from({ length: LEVELS }, () => v.z.slice()), { name: o.name });
    hand.votes = v; hand.basis = this.variation(samples, v); hand.before = await this.likeness(samples, hand);
    const target = this.stack(examples.map(s => s.field)), all = this.ids(examples.map(s => s.ch));
    const z0 = tf.tensor2d(v.z, [1, Z]), zs = Array.from({ length: LEVELS }, () => tf.variable(z0)), moved = {};
    for (const name of Object.keys(this.w)) if (o.layers.some(l => name.startsWith(l))) moved[name] = tf.variable(this.w[name]);
    const w = Object.assign({}, this.w, moved), varsW = Object.values(moved), B = Math.min(n, o.batch || 24);
    const optZ = tf.train.adam(o.lrZ, 0.9, 0.99), optW = tf.train.adam(o.lrW, 0.9, 0.99);
    const order = examples.map((_, i) => i);
    const readStyle = () => Promise.all(zs.map(async z => (await z.data()).slice()));
    try {
      for (let step = 1; step <= o.steps && !o.stop?.(); step++) {
        // Each batch is sampled without replacement.
        for (let i = 0; i < B && B < n; i++) {
          const j = i + Math.floor(Math.random() * (n - i));
          [order[i], order[j]] = [order[j], order[i]];
        }
        const pick = B < n ? tf.tensor1d(order.slice(0, B), 'int32') : null;
        const { value, grads } = tf.variableGrads(() => {
          const t = pick ? tf.gather(target, pick) : target, id = pick ? tf.gather(all, pick) : all, m = id.shape[0], [p] = this.decode(w, zs.map(z => tf.add(tf.tile(z, [m, 1]), tf.randomNormal([m, Z], 0, o.noise))), id);
          const near = tf.add(0.25, tf.exp(tf.neg(tf.square(tf.div(t, 0.3))))), dist = tf.mean(tf.mul(near, tf.abs(tf.sub(tf.clipByValue(p, -1.3, 1.3), t))));
          const lo = tf.mul(p, 14), y = tf.sigmoid(tf.mul(t, 14)), ink = tf.mean(tf.add(tf.sub(tf.relu(lo), tf.mul(lo, y)), tf.log1p(tf.exp(tf.neg(tf.abs(lo))))));
          const slope = a => { const sh = a[1] ? [m, N - 1, N, 1] : [m, N, N - 1, 1], z = [0, 0, 0, 0], d = x => tf.sub(tf.slice(x, a, sh), tf.slice(x, z, sh)); return tf.mean(tf.mul(tf.slice(near, a, sh), tf.abs(tf.sub(d(p), d(t))))); };
          const stay = tf.addN(zs.map(z => tf.mean(tf.square(tf.sub(z, z0))))); return tf.mul(BIG, tf.addN([dist, tf.mul(0.35, ink), tf.mul(1.5, tf.add(slope([0, 1, 0, 0]), slope([0, 0, 1, 0]))), tf.mul(o.stay, stay)]));
        }, zs.concat(varsW));
        const gz = {}, gw = {};
        for (const z of zs) gz[z.name] = grads[z.name];
        for (const x of varsW) gw[x.name] = grads[x.name];
        optZ.applyGradients(gz);
        if (varsW.length) optW.applyGradients(gw);
        losses.push((await value.data())[0] / BIG);
        value.dispose(); tf.dispose(grads); if (pick) pick.dispose();
        if (o.onStep) await o.onStep({ step, steps: o.steps, losses,
          look: async f => f(new Hand(await readStyle(), { delta: moved })) });
        await tf.nextFrame();
      }
      hand.zs = await readStyle(); hand.delta = {};
      for (const k in moved) hand.delta[k] = moved[k].clone();
      if (!o.stop?.() && o.close?.steps !== 0) hand.detail = await this.adapt(hand, examples, target, all);
      hand.after = await this.likeness(samples, hand); hand.losses = losses;
      return hand;
    } catch (error) {
      hand.dispose(); throw error;
    } finally {
      optZ.dispose(); optW.dispose(); tf.dispose([target, all, z0, ...zs, ...varsW]);
    }
  }
}
window.WritnModel = Model; window.WritnHand = Hand;
Object.assign(Model, { N, SPAN, X0, Y0, CLIP, Z, LEVELS, FEATURES });
})();
