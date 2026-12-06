// The pictures in the README and the link preview, taken from the real page:   node pictures.js [six numbers]
const { serve, open, wait } = require('./browser'), fs = require('fs'), path = require('path'), at = (...p) => path.join(__dirname, '..', ...p), NOS = process.argv.length > 7 ? process.argv.slice(2, 8).map(Number) : [2026, 1450, 404, 7, 31337, 64];
(async () => {
  fs.mkdirSync(at('docs'), { recursive: true }); const s = await serve();
  for (const theme of ['light', 'dark']) {
    const { b, page, errors } = await open({ w: 1200, h: 630 + 57 + 284, dpr: 2 }); await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]); await page.goto(s.url); await page.waitForFunction(() => window.__hero && __hero.live().length && !__hero.busy, { timeout: 90000 }); await wait(5000);
    const box = await page.evaluate(() => { const r = document.querySelector('#hero').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    await page.screenshot({ path: at('docs', `hero-${theme}.png`), clip: box }); if (theme === 'light') await page.screenshot({ path: at('site', 'og.png'), clip: Object.assign({ scale: 0.5 }, box) });
    const shots = []; for (const n of NOS) { await page.evaluate(n => __wild(n), n); await wait(1600); shots.push([n, await page.screenshot({ encoding: 'base64', clip: box })]); }
    const bg = theme === 'light' ? '#fff' : '#131416', fg = theme === 'light' ? '#595d61' : '#a0a5a9', sheet = await b.newPage(); await sheet.setViewport({ width: 1200, height: 480, deviceScaleFactor: 2 });
    await sheet.setContent(`<body style="margin:0;background:${bg};color:${fg};font:13px Arial"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px 18px">${shots.map(([n, d]) => `<div><div style="height:202px;overflow:hidden"><img src="data:image/png;base64,${d}" style="width:100%;display:block"></div><div style="padding-top:6px">No. ${String(n).padStart(5, '0')}</div></div>`).join('')}</div></body>`); await wait(500); await sheet.screenshot({ path: at('docs', `wild-${theme}.png`) }); console.log(theme, errors.join(' ') || 'ok'); await b.close();
  } s.close();
})();
