// cd tools && node coarticulation.js
const { serve, open } = require('./browser');

(async () => {
  const server = await serve(), { b, page, errors } = await open();
  try {
    await page.goto(server.url + 'llms.txt');
    for (const f of ['vendor/tf.min', 'matter/shared/writn-core', 'js/model', 'js/read', 'js/coarticulation']) {
      await page.addScriptTag({ url: server.url + f + '.js' });
    }
    page.on('console', m => console.log(m.text()));
    await page.evaluate(async () => {
      const m = await WritnModel.load('/model/');
      const bytes = new Int8Array(await fetch('/model/places.bin').then(r => r.arrayBuffer()));
      const hand = name => {
        const id = m.info.places.findIndex(p => p.n === name);
        if (id < 0) throw Error('Missing test style ' + name);
        return new WritnHand(Float32Array.from(bytes.slice(id * 64, id * 64 + 64), x => x * m.info.placeScale));
      };
      const diff = (a, b) => {
        let both = 0, any = 0;
        a.field.forEach((x, i) => {
          const y = b.field[i];
          if (x > 0 || y > 0) any++;
          if (x > 0 && y > 0) both++;
        });
        return 1 - both / (any || 1);
      };
      const check = (ok, message) => { if (!ok) throw Error(message); };
      const decode = (h, text, opts) => WritnPhrase.decode(m, h, text, { seed: 42, ...opts });
      const t0 = performance.now(), count = tf.memory().numTensors;
      const h = hand('Spectral');
      const text = 'Little letters';
      const first = await decode(h, text);
      const t1 = performance.now();
      for (let i = 0; i < 10; i++) await decode(h, text);
      console.log('Cold ms', (t1 - t0).toFixed(1), 'warm mean ms', ((performance.now() - t1) / 10).toFixed(1));
      const [again, other] = await Promise.all([decode(h, text), decode(h, text, { seed: 43 })]);
      check(first.every((g, i) => !g || g.field.every((v, k) => v === again[i].field[k])), 'Seed drift');
      check(diff(first[0], other[0]) > 0, 'Seed ignored');
      const neutral = await decode(h, 'e e😃', { context: 0, pace: [1, 0, -1] });
      const [reference] = await m.write([{ ch: 'e', z: h.zs }], h);
      check(neutral.length === 5 && !neutral[1] && !neutral[3] && !neutral[4], 'Unsupported alignment');
      check(neutral[0].scale === 1 && neutral[2].dy === 0 && neutral[0].slant === 0, 'Neutral transforms');
      check(!diff(neutral[0], reference) && !diff(neutral[2], reference), 'Neutral mismatch');
      for (const name of ['Spectral', 'Pacifico', 'Abril Fatface', 'Anonymous Pro']) {
        const style = hand(name);
        const middle = async (text, o) => (await decode(style, text, o))[1];
        const narrow = await middle('iei'), wide = await middle('wew');
        const slow = await middle('wew', { pace: [-1, -1, -1] });
        const fast = await middle('wew', { pace: [1, 1, 1] });
        const off = await middle('wew', { context: 0 });
        const observed = await middle('wew', { observed: 'e' });
        const scores = [diff(narrow, wide), diff(slow, fast), diff(wide, off), diff(observed, off)];
        check(scores[0] > 0.02 && scores[1] > 0.02, 'Missing conditioning');
        console.log(name, 'neighbours, pace, neutral vs contextual, neutral vs observed',
          scores.map(v => (v * 100).toFixed(2)).join('% '));
        const all = m.chars;
        const full = await decode(style, all, { context: 2, pace: [...all].map(() => 1) });
        const ref = await decode(style, all, { context: 0 });
        const area = g => g.field.reduce((n, x) => n + (x > 0), 0);
        const kept = full.map((g, i) => area(g) / (area(ref[i]) || 1));
        check(kept.every((v, i) => !area(ref[i]) || (v >= 0.62 && v <= 1.62)), 'Ink area guard');
        console.log(name, 'smallest, largest relative area', Math.min(...kept).toFixed(2), Math.max(...kept).toFixed(2));
      }
      const trained = await m.learn(WritnRead.font(m, 'Georgia', 'aegnr'), { steps: 2 });
      const output = await decode(trained, 'anger! wow? a e g', { context: 2 });
      check(output.every(g => !g || (g.field.every(Number.isFinite) && Number.isFinite(g.adv))), 'Taught style failed');
      trained.dispose();
      check(tf.memory().numTensors === count, 'Retained tensors');
      console.log('Determinism, alignment, neutral mode, personal adaptation and disposal passed.');
    });
    if (errors.length) throw Error(errors.join('\n'));
  } finally { await b.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
