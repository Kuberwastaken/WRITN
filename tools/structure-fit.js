// Exercise the selector against an independent browser-rasterised bank on Windows.
const { serve, open } = require('./browser');
(async () => {
  const s = await serve(), { b, page, errors } = await open();
  try {
    await page.goto(s.url + 'llms.txt');
    for (const name of ['model', 'read', 'structure-fit']) {
      await page.addScriptTag({ url: s.url + 'js/' + name + '.js' });
    }
    page.on('console', m => console.log(m.text()));
    await page.evaluate(() => {
      const names = ['Georgia', 'Times New Roman', 'Impact', 'Arial', 'Segoe Script', 'Segoe Print',
        'Courier New', 'Consolas', 'Verdana', 'Tahoma', 'Arial Black', 'Comic Sans MS', 'Cambria',
        'Constantia', 'Palatino Linotype', 'Lucida Console', 'Garamond', 'Calibri', 'Calibri Light',
        'Century Gothic', 'Trebuchet MS', 'Segoe UI'];
      const chars = 'aegnorstdhybkmRHEAGM25';
      const bank = names.map(id => ({
        id, fields: Object.fromEntries(WritnRead.font({ has: () => true }, id, chars).map(s => [s.ch, s.field]))
      }));
      const fit = WritnFit.train;
      const check = (value, note) => { if (!value) throw Error(note); };
      function samples(index, text, width = 1, height = 1, slant = 0, weight = 0) {
        return Array.from(text, (ch, j) => {
          const source = bank[index].fields[ch], field = new Float32Array(4096);
          for (let i = 0; i < field.length; i++) {
            const x = (i % 64 + 0.5) * 1.5 / 64 - 0.3, y = ((i >> 6) + 0.5) * 1.5 / 64 - 1;
            const u = ((x + slant * y + 0.073 * Math.cos(j)) / width + 0.3) * 64 / 1.5 - 0.5;
            const v = ((y < 0 ? y / height : y) + 1) * 64 / 1.5 - 0.5;
            if (u < 0 || v < 0 || u >= 63 || v >= 63) { field[i] = -1; continue; }
            const k = Math.floor(u) + 64 * Math.floor(v), a = u % 1, b = v % 1;
            const f = z => source[z] * (1 - a) + source[z + 1] * a;
            field[i] = Math.min(1, Math.max(-1, (f(k) * (1 - b) + f(k + 64) * b) * Math.sqrt(width * height) + weight / 0.2));
          }
          return { ch, field };
        });
      }
      const test = samples(0, chars, 1.14, 0.94, 0.13, 0.007);
      const run = () => {
        const start = performance.now(), result = fit(test, bank);
        console.log('Time ms', (performance.now() - start).toFixed(2), JSON.stringify(result));
        return result;
      };
      const result = run();
      run(); run();
      check(result.id === names[0] && Math.abs(result.width - 1.14) < 0.06 && Math.abs(result.height - 0.94) < 0.03 &&
        Math.abs(result.slant - 0.13) < 0.05 && Math.abs(result.weight - 0.007) < 0.005, 'Regression drift');
      const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 20, 21];
      for (const word of ['mango', 'hand', 'g']) {
        const misses = [];
        for (const i of ids) {
          const out = fit(samples(i, word, 0.92, 1.05, 0.11, 0.005), bank);
          if (out.id !== names[i]) misses.push(names[i] + ' -> ' + out.id);
          check(out.score >= 0 && out.score <= 1 && Number.isFinite(out.weight), 'Invalid estimate');
        }
        console.log(word, ids.length - misses.length, 'of', ids.length, misses.join(', '));
        check(misses.length < (word.length === 1 ? 12 : 5), 'Retrieval regression');
      }
      check(fit([], bank) === null && fit([{ ch: 'e', field: new Float32Array(4096) }], bank) === null, 'Blank samples');
    });
    if (errors.length) throw Error(errors.join('\n'));
  } finally { await b.close(); s.close(); }
})().catch(e => { console.error(e); process.exit(1); });
