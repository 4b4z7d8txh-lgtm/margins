// Runs the app in a real browser with a pretend internet: a page can only reach what a test provides.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

function serve(root = ROOT, port = 0) {
  return new Promise(resolve => {
    const s = http.createServer((q, a) => {
      let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
      if (q.url === '/blank') { a.writeHead(200, { 'content-type': 'text/html' }); return a.end('<!doctype html><title>blank</title>'); }
      if (!f.startsWith(root)) { a.writeHead(403); return a.end(); }
      fs.readFile(f, (e, d) => { if (e) { a.writeHead(404); return a.end('not here'); } a.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'text/plain', 'cache-control': 'max-age=600' }); a.end(d); });
    });
    s.listen(port, 'localhost', () => resolve({ url: `http://localhost:${s.address().port}/`, close: () => s.close() }));
  });
}

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// net: { 'host.name': (url, request) => answer }. An answer is a string, an object (JSON), { status, body, headers }, or null (unreachable).
async function pretend(context, base, net, log = []) {
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.url().startsWith(base) || /^(data|blob):/.test(req.url())) return route.fallback();
    log.push({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
    const handler = net[url.hostname] ?? net['*'];
    let a = typeof handler === 'function' ? await handler(url, req) : handler;
    if (a === undefined && req.resourceType() === 'image') a = { body: PIXEL, headers: { 'content-type': 'image/png' } };
    if (a === undefined || a === null) return route.abort('failed');
    if (req.method() === 'OPTIONS') a = { status: 204, body: '' };
    if (typeof a === 'string' || Buffer.isBuffer(a)) a = { body: a };
    else if (!('body' in a) && !('status' in a)) a = { body: JSON.stringify(a), headers: { 'content-type': 'application/json' } };
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
    await route.fulfill({ status: a.status || 200, headers: { 'content-type': 'text/html; charset=utf-8', ...cors, ...(a.headers || {}) }, body: typeof a.body === 'object' && !Buffer.isBuffer(a.body) ? JSON.stringify(a.body) : a.body || '' }).catch(() => {});
  });
  return log;
}

let browser, site;
async function start() { site ??= await serve(); browser ??= await chromium.launch(); return { browser, base: site.url }; }
async function stop() { await browser?.close(); site?.close(); browser = site = null; }

// A page of the app (or a blank page on its address, for testing modules alone)
async function open({ net = {}, path: at = '', device = 'iPhone 15 Pro', sw = false, settings = null, ...options } = {}) {
  const { browser, base } = await start();
  const context = await browser.newContext({ ...(device ? devices[device] : {}), serviceWorkers: sw ? 'allow' : 'block', ...options });
  const log = await pretend(context, base, net);
  if (settings) await context.addInitScript(s => { if (!localStorage.getItem('margins.settings')) localStorage.setItem('margins.settings', s); }, JSON.stringify(settings));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + at);
  return { page, context, base, log, errors, net, close: () => context.close() };
}
const blank = options => open({ ...options, path: 'blank' });

module.exports = { open, blank, start, stop, serve, pretend, devices, ROOT, PIXEL };
