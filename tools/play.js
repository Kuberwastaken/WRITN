// Use the first screen like a person: pull a point, then roll some numbers. Saves shots/play-*.png
const { serve, open, wait } = require('./browser'), path = require('path');
(async () => { const s = await serve(), { b, page, errors } = await open(), shot = n => page.screenshot({ path: path.join(__dirname, 'shots', `play-${n}.png`) }); await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]); await page.goto(s.url); await page.waitForFunction(() => window.__hero && __hero.live().length && !__hero.busy, { timeout: 60000 }); await wait(6000); await shot('0');
  const before = await page.evaluate(() => Array.from(__hero.hand.z)); const pt = await page.evaluate(() => { const l = __hero.live()[2], p = __points.of(l).map(q => __points.toPage(l, q)).sort((a, b) => a[1] - b[1])[0], r = __hero.cv.getBoundingClientRect(); return [p[0] + r.left, p[1] + r.top]; });
  await page.mouse.move(...pt); await wait(200); await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(pt[0] + i * 4, pt[1] + i * 9); await wait(120); } await wait(1500); await shot('1-pull'); await page.mouse.up(); await wait(300);
  console.log('style moved', await page.evaluate(b => Math.hypot(...b.map((v, i) => v - __hero.hand.z[i])).toFixed(2), before), 'focus', await page.evaluate(() => document.activeElement.tagName));
  for (const n of [7, 1450, 2026, 31337, 404, 88]) { await page.evaluate(n => { location.hash = ''; return __wild(n); }, n); await wait(1500); await shot('w' + n); }
  console.log(errors.join('\n') || 'no errors'); await b.close(); s.close(); })();
