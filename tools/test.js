// Does the browser compute what the trainer computed, and does teaching work end to end?   npm test
const { serve, open, wait } = require('./browser'), fs = require('fs'), path = require('path');
(async () => {
  const s = await serve(), { b, page, errors } = await open(); let bad = 0; const check = (name, ok, note) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (note ? '  ' + note : '')); if (!ok) bad++; };
  await page.goto(s.url + 'teach/'); await page.waitForFunction(() => !document.querySelector('#read').disabled, { timeout: 60000 });
  const r = await page.evaluate(async () => {
    const m = await WritnApp.model(), p = await fetch('../model/parity.json').then(r => r.json()), N2 = 4096, S = Array.from(p.chars).map((ch, i) => ({ ch, field: Float32Array.from(p.x.slice(i * N2, i * N2 + N2)) })), z = await m.read(S), w = await m.write(S.map(s => ({ ch: s.ch, z: Float32Array.from(p.z) })));
    const dz = p.z.reduce((s, v, i) => s + Math.abs(v - z[i]) / p.z.length, 0); let df = 0; w.forEach((g, i) => g.field.forEach((v, k) => { df += Math.abs(v - p.field[i * N2 + k]) / N2 / w.length; })); return { dz, df, da: Math.max(...w.map((g, i) => Math.abs(g.adv - p.adv[i]))) };
  });
  check('reading matches the trainer', r.dz < 0.05, 'mean difference ' + r.dz.toFixed(4) + ' of a spread of 1'); check('writing matches the trainer', r.df < 0.01 && r.da < 0.01, `mean field difference ${r.df.toFixed(4)} (most weights are 8-bit here) width ${r.da.toFixed(4)}`);
  // A page set in a face the model never saw in training, with known words: are the letters found where they are?
  const read = await page.evaluate(async () => {
    const m = await WritnApp.model(), out = {};
    for (const [face, size] of [['Segoe Print', 54], ['Georgia', 60], ['Segoe Script', 54], ['Impact', 64]]) {
      const c = document.createElement('canvas'); c.width = 1100; c.height = 330; const x = c.getContext('2d'); x.fillStyle = '#f3f0e8'; x.fillRect(0, 0, 1100, 330); x.fillStyle = '#223'; x.font = `${size}px "${face}"`; const L = ['the quick brown fox jumps', 'over a lazy dog while my', 'HAND keeps Going 12345'], truth = [];
      L.forEach((t, i) => { x.fillText(t, 40, 90 + i * 95); for (let k = 0; k < t.length; k++) if (t[k] !== ' ') { const a = 40 + x.measureText(t.slice(0, k)).width, w = x.measureText(t[k]).width; truth.push(a + w / 2); } });
      const t0 = performance.now(), r = await WritnRead.image(m, c, L.join('\n')); let ok = 0; r.samples.forEach((s, i) => { if (Math.abs(s.box.x + s.box.w / 2 - truth[i]) < size * 0.22) ok++; }); out[face] = [ok / truth.length, r.samples.length, truth.length, Math.round(performance.now() - t0)];
    } return out;
  });
  for (const f in read) check('finds letters in ' + f, read[f][0] > (f === 'Segoe Script' ? 0.6 : 0.85), `${(read[f][0] * 100).toFixed(0)}% placed right, ${read[f][3]} ms`);
  await page.evaluate(() => document.querySelector('#mine').click()); const t0 = Date.now(); await page.waitForFunction(() => /^Learned|stopped/.test(document.querySelector('#lt').textContent), { timeout: 400000 }); const l = await page.evaluate(() => ({ t: document.querySelector('#lt').textContent, p: document.querySelector('#lp').textContent, a: WritnTeach.hand && WritnTeach.hand.before, z: WritnTeach.hand && WritnTeach.hand.after }));
  check('learns a hand', l.t === 'Learned' && l.z > l.a + 0.1, `${l.p} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const pack = await page.evaluate(async () => { const m = await WritnApp.model(), h = WritnTeach.hand, t = await WritnFile.pack(m, h), q = WritnFile.open(m, t), [a] = await m.write([{ ch: 'g', z: h.zs }], h), [c] = await m.write([{ ch: 'g', z: q.zs }], q); return { kb: t.length / 1024, d: Math.max(...a.field.map((v, i) => Math.abs(v - c.field[i]))) }; }); check('a saved hand writes the same letters', pack.d < 0.03, `${pack.kb.toFixed(0)} KB, difference ${pack.d.toFixed(4)}`);
  const same = await page.evaluate(async () => { const w = WritnTeach.writer; w.setText('eeee'); while (w.busy) await new Promise(r => setTimeout(r, 10)); const L = w.live(); let d = 1; for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) { let n = 0, u = 0; for (let k = 0; k < 4096; k++) { const a = L[i].field[k] > 0, b = L[j].field[k] > 0; n += a && b; u += a || b; } d = Math.min(d, 1 - n / u); } return d; }); check('no two e’s alike', same > 0.01, `closest pair differs in ${(same * 100).toFixed(1)}% of their ink`);
  await page.evaluate(() => { WritnTeach.writer.start('Nobody drew these letters. They were made just now.'); }); await wait(800); await page.evaluate(() => WritnFile.share(0 || null, null, '').catch(() => 0)); const shared = await page.evaluate(async () => WritnFile.share(await WritnApp.model(), WritnTeach.writer, 'Test hand')); check('carries a hand to the Matter pages', shared);
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true }); await page.screenshot({ path: path.join(__dirname, 'shots', 'teach.png'), fullPage: true });
  for (const m of ['melt', 'heap', 'ductus', 'mycel', 'murmur']) { const n = errors.length; await page.goto(`${s.url}matter/${m}/?src=Test%20hand&demo=0&text=My%20hand`); await wait(3500); await page.screenshot({ path: path.join(__dirname, 'shots', m + '.png') }); check(m + ' opens with it', errors.length === n, errors.slice(n).join(' | ')); }
  check('no page errors', !errors.length, errors.slice(0, 6).join('\n')); await b.close(); s.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
