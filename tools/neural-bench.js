// Run 'node neural-bench.js' in tools/. To compare with the old trainer, append --baseline.
// No DOM from the home or teaching page participates. Both runs use the same current checkpoint.
const { serve, open } = require('./browser');
const { execFileSync } = require('child_process');

(async () => {
  const server = await serve(), { b, page, errors } = await open();
  try {
    await page.goto(server.url + 'llms.txt');
    for (const file of ['vendor/tf.min.js', 'js/model.js', 'js/read.js', 'js/hand.js']) {
      if (file === 'js/model.js' && process.argv.includes('--baseline')) {
        const content = execFileSync('git', ['show', 'ead16c4:site/js/model.js'], { cwd: __dirname, encoding: 'utf8' });
        await page.addScriptTag({ content });
      } else await page.addScriptTag({ url: server.url + file });
    }
    page.on('console', msg => console.log(msg.text()));
    await page.evaluate(async () => {
      const m = await WritnModel.load('/model/');
      console.log('backend', tf.getBackend(), 'checkpoint', m.info.steps);
      const seen = 'aegnorstdhybkSRHEAGM25';
      const tests = ['Georgia', 'Segoe Script', 'Impact'];
      const updated = !!WritnModel.FEATURES;
      console.log('Face | shown before, after | held out before, after | shown reopening | seconds | bytes');
      for (const name of tests) {
        let seed = 701;
        Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
        const samples = WritnRead.font(m, name, m.chars.slice(0, 62));
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = '64px monospace'; const fallback = ctx.measureText(seen).width;
        ctx.font = '64px "' + name + '", monospace';
        if (ctx.measureText(seen).width === fallback) throw Error('Benchmark requires ' + name);
        const train = samples.filter(s => seen.includes(s.ch)), held = samples.filter(s => !seen.includes(s.ch));
        const t0 = performance.now(), count = tf.memory().numTensors, h = await m.learn(train);
        const seconds = (performance.now() - t0) / 1000;
        const initial = new WritnHand(h.votes.z);
        const before = await m.likeness(held, initial), after = await m.likeness(held, h);
        const file = await WritnFile.pack(m, h), second = WritnFile.open(m, file);
        const reload = await m.likeness(train, second);
        console.log([name, h.before, h.after, before, after, reload, seconds, file.length].map(x => typeof x === 'number' ? x.toFixed(4) : x).join(' '));
        if (!Number.isFinite(after) || !Number.isFinite(h.after) || Math.abs(reload - h.after) > 0.01) throw Error('Invalid training or save');
        if (updated && h.after < 0.88) throw Error('Unexpectedly poor fit to examples');
        for (const hand of [h, second]) {
          if (updated) hand.dispose();
          else tf.dispose([hand.delta, hand.own && hand.own.delta]);
        }
        const retained = tf.memory().numTensors - count;
        console.log('retained tensors', retained);
        if (updated && retained) throw Error('Tensor leak');
      }
      if (!updated) return;
      const count = tf.memory().numTensors;
      const letters = WritnRead.font(m, tests[0], 'abc');
      const repeated = letters.concat(WritnRead.font(m, 'Impact', 'abc'), letters);
      const hand = await m.learn(repeated, { steps: 2 });
      const file = JSON.parse(await WritnFile.pack(m, hand));
      const reopened = WritnFile.open(m, JSON.stringify(file));
      if (reopened.basis.length !== WritnModel.Z || reopened.detail.chars !== 'abc') throw Error('Correlations missing');
      hand.dispose(); reopened.dispose();
      file.detail.f16 = 'AAAA';
      let rejected = false;
      try { WritnFile.open(m, JSON.stringify(file)); } catch { rejected = true; }
      if (!rejected) throw Error('Accepted a truncated detail layer');
      delete file.detail;
      file.own = { chars: 'a', zs: file.zs, delta: file.delta };
      const legacy = WritnFile.open(m, JSON.stringify(file));
      const one = await m.write([{ ch: 'a', z: legacy.zs }], legacy);
      if (!one[0].field.every(Number.isFinite)) throw Error('Legacy import failed');
      legacy.dispose();
      const early = await m.learn(letters, { stop: () => true });
      if (early.detail || early.losses.length) throw Error('Did not stop');
      early.dispose();
      if (tf.memory().numTensors !== count) throw Error('Import or cancellation leaked tensors');
      console.log('Repeat variation, truncated file, legacy import and early finish passed');
    });
    if (errors.length) throw Error(errors.join('\n'));
  } finally { await b.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
