// node spines.js [contact-sheet.png] [stroke width]
const assert = require('node:assert/strict');
const path = require('node:path');
const { open } = require('./browser');
(async () => {
  const { b, page, errors } = await open({ w: 1536, h: 1240 });
  try {
    await page.addScriptTag({ path: path.join(__dirname, '../site/js/spines.js') });
    const metrics = await page.evaluate(width => {
      const cv = document.createElement('canvas');
      cv.width = 1536;
      cv.height = 1240;
      document.body.style.margin = 0;
      document.body.append(cv);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#f7f6f2';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.strokeStyle = '#191917';
      ctx.lineWidth = width;
      ctx.lineCap = ctx.lineJoin = 'round';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const p = document.createElementNS(svg.namespaceURI, 'path');
      document.body.append(svg);
      svg.append(p);
      const rows = ['ABCDEFGHIJKLM', 'NOPQRSTUVWXYZ', 'abcdefghijklmn', 'opqrstuvwxyz', '0123456789', '!"#$%&\'()*+,-./:;', '<=>?@[\\]^_`{|}~'];
      const result = {};
      rows.forEach((row, i) => {
        let x = 20;
        for (const ch of row) {
          const { d, w } = window.WritnSpines[ch];
          p.setAttribute('d', d);
          const box = p.getBBox();
          result[ch] = { error: Math.max(Math.abs(box.x), Math.abs(box.width - w)), length: p.getTotalLength(), end: x + w };
          ctx.setTransform(1, 0, 0, 1, x, 28 + i * 176);
          ctx.stroke(new Path2D(d));
          x += w + 35;
        }
      });
      return result;
    }, Number(process.argv[3] || 22));
    if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
    assert.deepEqual(errors, []);
    for (let i = 33; i <= 126; ++i) {
      const ch = String.fromCharCode(i), m = metrics[ch];
      assert.ok(m && m.error < 0.01 && m.length > 0 && m.end < 1525, ch + ' ' + JSON.stringify(m));
    }
    console.log('All 94 printable ASCII marks drawn and measured.');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
