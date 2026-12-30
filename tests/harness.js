// Runs the app in a real browser with a pretend internet: a page can only reach what a test provides.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

// `github`: answer like GitHub Pages, which dates every file; the service worker looks at that
function serve(root = ROOT, port = 0, { github = false } = {}) {
  return new Promise(resolve => {
    const s = http.createServer((q, a) => {
      let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
      if (q.url === '/blank') { a.writeHead(200, { 'content-type': 'text/html' }); return a.end('<!doctype html><title>blank</title>'); }
      if (!f.startsWith(root)) { a.writeHead(403); return a.end(); }
      fs.readFile(f, (e, d) => { if (e) { a.writeHead(404); return a.end('not here'); } a.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'text/plain', 'cache-control': 'max-age=600', ...(github ? { server: 'GitHub.com', 'last-modified': fs.statSync(f).mtime.toUTCString() } : {}) }); a.end(d); });
    });
    s.listen(port, 'localhost', () => resolve({ url: `http://localhost:${s.address().port}/`, close: () => { s.close(); s.closeAllConnections(); } }));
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

let running = null; // one browser and one server for all tests of a file, also when several start at once
const offline = { proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost' } }; // whatever slips past a test's pretend internet ends here
const start = () => (running ??= Promise.all([chromium.launch(offline), serve()]).then(([browser, site]) => ({ browser, site, base: site.url })));
async function stop() { if (!running) return; const { browser, site } = await running; running = null; await browser.close(); site.close(); }

// A page of the app (or a blank page on its address, for testing modules alone)
async function open({ net = {}, path: at = '', device = 'iPhone 15 Pro', sw = false, settings = null, site = null, ...options } = {}) {
  const { browser, base: own } = await start(), base = site || own;
  const context = await browser.newContext({ ...(device ? devices[device] : {}), serviceWorkers: sw ? 'allow' : 'block', ...options });
  const log = await pretend(context, base, net);
  if (settings) await context.addInitScript(s => { if (!localStorage.getItem('margins.settings')) localStorage.setItem('margins.settings', s); }, JSON.stringify(settings));
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + at);
  return { page, context, base, log, errors, net, close: () => context.close() };
}
const blank = options => open({ ...options, path: 'blank' });

/* ---------- a person's hands ---------- */
const modules = `Promise.all(['store', 'queue', 'settings'].map(n => import('/js/' + n + '.js'))).then(([store, queue, settings]) => ({ store, queue, settings }))`;
// Run a function with the app's own modules: run(page, ({ store }) => store.articles().length)
const run = (page, fn, arg) => page.evaluate(`${modules}.then(m => (${fn})(m, ${JSON.stringify(arg)}))`);
// Until something is true on the page. Asked from outside: the app's security policy rightly stops tests from running code in it.
async function until(page, fn, arg) {
  const end = Date.now() + 5000;
  for (;;) {
    const v = await page.evaluate(fn, arg).catch(e => { if (!/context was destroyed|navigation/i.test(e.message)) throw e; }); if (v) return v;
    if (Date.now() > end) throw new Error('never happened: ' + fn);
    await page.waitForTimeout(25);
  }
}
// Until nothing is being downloaded any more
const settled = page => until(page, `${modules}.then(({ store, queue }) => !queue.downloading.size && store.articles().every(a => a.status !== 'queued' || a.retryAt))`);
async function touch(page, points, { hold = 0 } = {}) {
  const c = await page.context().newCDPSession(page), send = (type, p) => c.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await send('touchStart', points[0]); if (hold) await page.waitForTimeout(hold);
  for (const p of points.slice(1)) { await send('touchMove', p); await page.waitForTimeout(8); }
  await send('touchEnd'); await c.detach();
}
async function swipe(page, selector, left) {
  const b = await page.locator(selector).first().boundingBox(), x = b.x + b.width - 20, y = b.y + 24;
  await touch(page, Array.from({ length: 9 }, (_, i) => ({ x: x - left * i / 8, y })));
}
async function hold(page, selector) { const b = await page.locator(selector).first().boundingBox(); await touch(page, [{ x: b.x + 60, y: b.y + 24 }], { hold: 620 }); }
// Select text in the article, from the first words to the last ones
async function select(page, from, to = from) {
  await page.evaluate(([from, to]) => {
    const w = document.createTreeWalker(document.querySelector('#content'), NodeFilter.SHOW_TEXT), r = document.createRange(); let n, on = false;
    while ((n = w.nextNode())) {
      if (!on && n.data.includes(from)) { r.setStart(n, n.data.indexOf(from)); on = true; }
      if (on && n.data.includes(to)) { r.setEnd(n, n.data.indexOf(to) + to.length); getSelection().removeAllRanges(); getSelection().addRange(r); return; }
    }
    throw new Error('not in the article: ' + from + ' … ' + to);
  }, [from, to]);
}
// Paste for real: the way a browser hands over what was copied
const paste = (page, selector, text, html = '') => page.evaluate(([selector, text, html]) => {
  const el = document.querySelector(selector), d = new DataTransfer(); d.setData('text/plain', text); if (html) d.setData('text/html', html); el.focus();
  if (!el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))) return;
  el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end'); el.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', data: text, bubbles: true }));
}, [selector, text, html]);

module.exports = { open, blank, run, until, settled, swipe, hold, select, paste, start, stop, serve, pretend, devices, ROOT, PIXEL };
