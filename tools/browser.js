// A static server for site/ and a Chrome with a real GPU, for the other tools.
const http = require('http'), fs = require('fs'), path = require('path'), puppeteer = require('puppeteer-core');
const ROOT = path.join(__dirname, '..', 'site'), TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', txt: 'text/plain' };
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
exports.serve = port => new Promise(done => { const s = http.createServer((q, r) => { if (q.url === '/favicon.ico') { r.writeHead(204); return r.end(); }
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); } if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f).slice(1)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r); }).listen(port || 0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })); });
exports.open = async (o = {}) => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] }), page = await b.newPage(); await page.setViewport({ width: o.w || 1440, height: o.h || 900, deviceScaleFactor: o.dpr || 1, isMobile: !!o.mobile, hasTouch: !!o.mobile });
  if (o.dark) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  const errors = []; page.on('pageerror', e => errors.push('pageerror: ' + (e.stack || e.message))); page.on('console', m => { if (['error', 'warn', 'warning'].includes(m.type())) errors.push(m.type() + ': ' + m.text()); }); page.on('requestfailed', r => errors.push('failed: ' + r.url())); page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); }); return { b, page, errors };
};
exports.wait = ms => new Promise(r => setTimeout(r, ms));
