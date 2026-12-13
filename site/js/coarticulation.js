/* Condition WRITN's decoder on the actual edges facing each other in a word.
   The intermediate fields and gradients belong to a single call. */
(() => {
  'use strict';

  const clamp = (x, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
  const { N, Z, SPAN, Y0 } = window.WritnModel;
  const em = SPAN / N;

  // Crossing positions, including the fractional part of a field cell.
  function measure(field) {
    const left = new Float32Array(N).fill(N), right = new Float32Array(N).fill(-1);
    let lo = N, hi = 0, area = 0, rows = 0;
    for (let y = 0; y < N; y++) {
      const start = y * N;
      for (let x = 0; x < N; x++) if (field[start + x] > 0) {
        left[y] = Math.min(left[y], x);
        right[y] = x;
        area++;
      }
      if (right[y] < 0) continue;
      const a = start + left[y], b = start + right[y];
      if (left[y] > 0) left[y] -= field[a] / (field[a] - field[a - 1]);
      if (right[y] < N - 1) right[y] += field[b] / (field[b] - field[b + 1]);
      lo = Math.min(lo, left[y]);
      hi = Math.max(hi, right[y]);
      rows++;
    }
    const width = Math.max(1, hi - lo);
    return { left, right, width: width * em, area, density: area / Math.max(1, rows * width) };
  }

  // Place two neutral letters just short of touching. Crowded rows ask the
  // decoder to pull ink in. Pockets of space ask it to let the edge out.
  function face(a, b) {
    const rows = [];
    for (let y = 1; y < N - 1; y++) {
      if (a.shape.right[y] < 0 || b.shape.left[y] === N) continue;
      rows.push({ y, span: a.shape.right[y] - b.shape.left[y] });
    }
    if (!rows.length) return;
    const sorted = rows.map(r => r.span).sort((x, y) => x - y);
    const contact = sorted[Math.floor(0.9 * sorted.length)];
    let opening = 0, angle = 0;
    for (const { y, span } of rows) {
      const gap = (contact - span) * em;
      const pressure = Math.tanh((gap - 0.047) / 0.075);
      const height = clamp((-Y0 - (y + 0.5) * em - 0.27) / 0.25);
      opening += pressure;
      angle += height * pressure;
      for (const [item, x] of [[a, a.shape.right[y]], [b, b.shape.left[y]]]) {
        const l = y * N + Math.floor(x), t = x % 1;
        item.force[l] += pressure * (1 - t);
        if (t) item.force[l + 1] += pressure * t;
      }
    }
    const trust = Math.min(1, rows.length / 10);
    opening *= trust / rows.length;
    angle *= trust / rows.length;
    a.space += opening; b.space += opening;
    a.tilt += angle; b.tilt -= angle;
  }

  // A vector-Jacobian product turns both neighbours' requests into ONE move
  // through style space. This differentiates the actual, possibly trained,
  // decoder. No weights or optimiser state change during composition.
  async function edgeGradients(model, hand, letters) {
    const tf = window.tf;
    const known = hand.detail || hand.own;
    const free = [], taught = [];
    for (const item of letters) {
      if (item && item.force.some(v => v !== 0)) {
        (known?.chars.includes(item.ch) ? taught : free).push(item);
      }
    }
    async function batch(items, part, detail) {
      const w = model.weights(part);
      for (let i = 0; i < items.length; i += 64) {
        const block = items.slice(i, i + 64), n = 2 ** Math.ceil(Math.log2(block.length));
        const g = tf.tidy(() => {
          const ids = model.ids(block.map(l => l.ch), n);
          const mask = model.stack(block.map(l => l.force), n);
          const z = part.zs.map(v => tf.tensor2d(v, [1, Z]));
          return tf.grad(delta => {
            const [field] = model.decode(w, z.map(v => tf.add(v, delta)), ids, detail);
            return tf.sum(tf.mul(field, mask));
          })(tf.zeros([n, Z]));
        });
        try {
          const values = await g.data();
          block.forEach((item, j) => {
            const row = values.subarray(j * Z, (j + 1) * Z);
            const norm = Math.hypot(...row);
            if (Number.isFinite(norm)) item.direction = row.map(x => x / (norm + 0.08));
          });
        } finally { g.dispose(); }
      }
    }
    await batch(free, hand, null);
    await batch(taught, hand.own || hand, hand.detail);
  }

  // A word is one gesture. A change of pace carries forward and is anticipated
  // more weakly in the preceding letters. Sentence boundaries reset stress.
  function gestures(letters, seed) {
    let carry = 0, energy = 0;
    const phase = (seed * 0.61803398875 % 1) * Math.PI * 2;
    for (let i = 0; i < letters.length;) {
      if (!letters[i]) { energy *= 0.55; carry *= 0.2; i++; continue; }
      let end = i + 1;
      while (letters[end]) end++;
      const word = letters.slice(i, end);
      const text = word.map(l => l.ch).join('');
      const info = window.WRITN?.wordInfo(text) || { tags: [], arousal: 0, question: 0, shout: 0 };
      const has = tag => +info.tags.includes(tag);
      const stress = clamp(info.arousal + 0.35 * energy + 0.3 * has('heavy') - 0.35 * has('quiet'));
      energy = /[.!?]$/.test(text) ? 0 : stress;
      let ahead = 0;
      for (let j = word.length - 1; j >= 0; j--) {
        word[j].anticipate = ahead;
        ahead = 0.6 * word[j].pace + 0.4 * ahead;
      }
      word.forEach((l, j) => {
        const prev = word[j - 1], next = word[j + 1];
        if (next) face(l, next);
        const speed = clamp(0.55 * l.pace + 0.3 * carry + 0.15 * l.anticipate + 0.35 * has('fast'));
        carry = 0.55 * l.pace + 0.45 * carry;
        const progress = (j + 0.5) / word.length;
        const arch = Math.sin(Math.PI * progress);
        const beat = Math.sin(phase + (i + j) * 1.83);
        const rhythm = Math.sin(phase + (i + j) * 0.79);
        const neighbours = [prev, next].filter(Boolean);
        const crowd = neighbours.reduce((sum, q) => sum + clamp((q.shape.width - 0.43) * 2.9), 0) / (neighbours.length || 1);
        const repeat = (prev?.ch === l.ch || next?.ch === l.ch) ? (j % 2 ? -1 : 1) : 0;
        const rise = info.question * progress ** 2;
        const thin = clamp((0.3 - l.shape.density) * 4, 0, 1);
        l.axes = {
          width: 0.36 * l.space - 0.54 * crowd - 0.45 * speed + 0.19 * beat + 0.26 * repeat,
          weight: Math.max(-0.66 + 0.48 * thin, 0.82 * stress - 0.32 * speed + 0.18 * rhythm - 0.14 * repeat),
          slant: 0.86 * speed + 0.86 * l.tilt + 0.23 * rhythm + 0.24 * rise,
          xheight: 0.22 * beat + 0.22 * arch + 0.26 * rise,
          joined: 0.56 * speed + 0.36 * has('liquid') + 0.3 * l.space,
          contrast: 0.38 * has('sharp') - 0.3 * speed + 0.2 * repeat,
          ornament: 0.32 * (1 - arch) - 0.32 * speed + 0.25 * has('grow')
        };
        l.scale = 0.095 * stress + 0.03 * beat + 0.025 * repeat + 0.045 * rise;
        l.dy = -0.017 * rhythm - 0.018 * (arch - 0.5) - 0.045 * rise;
        l.slant = 0.042 * speed + 0.024 * l.tilt + 0.016 * rhythm;
      });
      i = end;
    }
  }

  function condition(l, model, hand, context, observed) {
    const move = new Float32Array(Z);
    for (const [name, amount] of Object.entries(l.axes)) {
      const axis = model.info.axes[name].v;
      for (let j = 0; j < Z; j++) move[j] += axis[j] * amount;
    }
    if (l.direction) for (let j = 0; j < Z; j++) move[j] += 0.74 * l.direction[j];
    // Limit departure from the neutral style, especially on personal examples.
    const limit = observed.includes(l.ch) ? 0.70 : 1;
    const amount = Math.min(context * limit, 2.35 * limit / (Math.hypot(...move) || 1));
    return hand.zs.map((z, level) => Float32Array.from(z, (v, k) =>
      v + amount * (0.86 + 0.09 * level) * move[k]));
  }

  // Some hands are very sensitive to a small change of style. Back off along
  // the signed-field difference when a fine stroke vanishes or a counter fills.
  function preserve(item, candidate, context) {
    const neutral = item.shape.source;
    if (!item.shape.area) return candidate;
    const base = neutral.field, goal = candidate.field;
    let field = goal, amount = 1;
    for (let step = 0; step < 8; step++) {
      let ink = 0, common = 0;
      for (let k = 0; k < field.length; k++) {
        if (step) field[k] = base[k] + amount * (goal[k] - base[k]);
        if (field[k] > 0) { ink++; if (base[k] > 0) common++; }
      }
      const ratio = ink / item.shape.area, overlap = common / (item.shape.area + ink - common);
      if (ratio >= 0.62 && ratio <= 1.62 && overlap >= 0.62 - 0.1 * context) {
        if (step) {
          candidate.field = field;
          candidate.adv = neutral.adv + amount * (candidate.adv - neutral.adv);
        }
        return candidate;
      }
      if (!step) field = new Float32Array(goal.length);
      amount *= 0.72;
    }
    return { ...neutral, field: base.slice() };
  }

  async function decode(model, hand, text, opts = {}) {
    const context = clamp(opts.context ?? 1, 0, 2);
    const observed = opts.observed ?? hand.detail?.chars ?? hand.own?.chars ?? '';
    const seed = opts.seed ?? 42;
    const letters = text.split('').map((ch, i) => model.has(ch) ? {
      ch, pace: clamp(opts.pace?.[i] || 0), space: 0, tilt: 0, force: new Float32Array(N * N)
    } : null);
    const items = letters.filter(Boolean);
    if (!items.length) return letters;
    if (context) {
      const unique = [...new Set(items.map(l => l.ch))];
      const neutral = await model.write(unique.map(ch => ({ ch, z: hand.zs })), hand);
      const shapes = new Map(neutral.map(g => [g.ch, { ...measure(g.field), source: g }]));
      for (const l of items) l.shape = shapes.get(l.ch);
      gestures(letters, seed);
      await edgeGradients(model, hand, items);
    }
    const result = await model.write(items.map(l => ({
      ch: l.ch, z: context ? condition(l, model, hand, context, observed) : hand.zs
    })), hand);
    if (context) items.forEach((l, i) => { result[i] = preserve(l, result[i], context); });
    let j = 0;
    return letters.map(l => !l ? null : {
      ...result[j++], neutralField:l.shape?.source?.field,
      dy: context ? clamp(context * l.dy, -0.1, 0.1) : 0,
      scale: context ? 1 + clamp(context * l.scale, -0.22, 0.28) : 1,
      slant: context ? clamp(context * l.slant, -0.12, 0.12) : 0
    });
  }

  window.WritnPhrase = { decode };
})();
