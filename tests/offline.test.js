// The app without internet, and how it updates itself. Uses the real service worker and a copy of the app that can change.
const { describe, test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { open, run, until, settled, paste, serve, stop, ROOT, PIXEL } = require('./harness.js');
const fx = require('./fixtures.js');

const sites = [];
after(async () => { await stop(); for (const s of sites) { s.close(); fs.rmSync(s.dir, { recursive: true, force: true }); } });
const POST = 'https://quietgarden.substack.com/p/slow', BLOG = 'https://meander.example/rivers';
const RELAY = fx.relay({ [POST.replace('/p/', '/api/v1/posts/')]: fx.substackPost(), [BLOG]: fx.blogPage() });

// A copy of the app on a pretend GitHub Pages, where new versions can be published
async function published(files = ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'js', 'vendor', 'icons', 'relay']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-test-'));
  const put = list => list.forEach(f => fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true }));
  const all = () => fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, String(f))).filter(f => fs.statSync(f).isFile());
  let clock = Date.now() - 864e5; const date = list => { clock += 3600e3; list.forEach(f => fs.utimesSync(f, clock / 1000, clock / 1000)); };
  put(files); date(all());
  const site = { dir, put, ...(await serve(dir, 0, { github: true })), all, date, change: (file, fn) => { const f = path.join(dir, file); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); } };
  sites.push(site); return site;
}
const version = page => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--version').trim());
const mark = n => css => css.replace(/:root\{--version:\d+\}/, '') + `:root{--version:${n}}`;
// Opened once, and kept on the device from then on
async function installed(site, options = {}) {
  const t = await open({ sw: true, site: site.url, settings: { ytRelay: fx.RELAY }, net: { 'capture-relay.me.workers.dev': RELAY }, ...options });
  await until(t.page, 'window.captureReady'); await until(t.page, 'navigator.serviceWorker.controller && caches.keys().then(k => k.some(n => n.startsWith("capture-app-")))'); return t;
}

describe('offline and updates', { concurrency: 4 }, () => {
  test('Without internet: the app starts, articles open with their pictures, and new links wait their turn', async () => {
    const site = await published(); let connected = true;
    const pictures = () => (connected ? { body: PIXEL, headers: { 'content-type': 'image/png' } } : null);
    const t = await installed(site, { net: { 'capture-relay.me.workers.dev': (...x) => (connected ? RELAY(...x) : null), '*': (u, r) => (r.resourceType() === 'image' || /\.(jpe?g|png|webp|gif)|substackcdn/.test(u.href) ? pictures() : null) } }), p = t.page;
    await run(p, ({ queue }, l) => queue.saveLinks(l), POST); await settled(p);
    await until(p, `caches.open('capture-images').then(c => c.keys()).then(k => k.length > 3)`);
    connected = false; site.close(); await t.context.setOffline(true); await p.close();
    const q = await t.context.newPage(); q.setDefaultTimeout(5000); await q.goto(site.url); await q.waitForSelector('.item >> text=Slow is a kind of fast');
    await q.tap('.item h2'); await q.waitForSelector('#content'); await until(q, () => { const i = document.querySelector('#content img'); return i.complete && i.naturalWidth > 0; });
    await q.tap('[data-act=back]'); await q.tap('#fab'); await paste(q, '#al', BLOG); await q.waitForSelector('.item >> text=Waiting for internet');
    connected = true; await t.context.setOffline(false); await q.waitForSelector('.item >> text=How rivers choose their path', { timeout: 9000 });
    assert.deepEqual(t.errors, []); await t.close();
  });

  test('A new version is fetched while you read, and one tap starts it', async () => {
    const site = await published(), t = await installed(site), p = t.page; assert.equal(await version(p), '');
    site.change('styles.css', mark(2)); site.date(site.all());
    await p.reload(); await until(p, 'window.captureReady'); assert.equal(await version(p), '', 'starts from the device, without waiting');
    await p.waitForSelector('#toast >> text=A new version of Capture is ready', { timeout: 9000 }); await p.tap('#toast >> text=Restart');
    await p.waitForLoadState(); await until(p, 'window.captureReady'); assert.equal(await version(p), '2');
    assert.equal(await p.evaluate(() => caches.keys().then(k => k.filter(n => n.startsWith('capture-app-')).length)), 1, 'the old one is cleaned up');
    site.close(); await p.reload(); await until(p, 'window.captureReady'); assert.equal(await version(p), '2'); await t.close();
  });

  test('The same when the service worker itself is new', async () => {
    const site = await published(), t = await installed(site), p = t.page;
    site.change('styles.css', mark(3)); site.change('sw.js', js => js + '\n// a change\n'); site.date(site.all());
    await p.reload(); await p.waitForSelector('#toast >> text=A new version of Capture is ready', { timeout: 9000 }); await p.reload(); await until(p, 'window.captureReady'); assert.equal(await version(p), '3'); await t.close(); site.close();
  });

  test('Half an update, or a broken one, is never used', async () => {
    const half = await published(), broken = await published(), [a, b] = await Promise.all([installed(half), installed(broken)]);
    half.change('styles.css', mark(4)); half.date([path.join(half.dir, 'styles.css'), path.join(half.dir, 'index.html')]); // the other files are still the old ones
    broken.change('styles.css', mark(4)); fs.rmSync(path.join(broken.dir, 'js/queue.js')); broken.date(broken.all());
    const said = []; for (const t of [a, b]) { t.context.serviceWorkers()[0]?.on('console', m => said.push(m.text())); await t.page.reload(); }
    await a.page.waitForTimeout(4500);
    for (const t of [a, b]) { assert.equal(await t.page.locator('#toast').evaluate(x => x.classList.contains('show')), false); await t.page.reload(); await until(t.page, 'window.captureReady'); assert.equal(await version(t.page), ''); assert.deepEqual(t.errors, []); await t.close(); }
    half.close(); broken.close();
  });

  test('From the first version: the new app takes over at the next start, with everything in it', async () => {
    const site = await published(['icons']);
    fs.writeFileSync(path.join(site.dir, 'index.html'), '<!doctype html><title>Capture</title><p id="old">old</p><script src="app.js"></script>');
    fs.writeFileSync(path.join(site.dir, 'app.js'), "navigator.serviceWorker.register('./sw.js');");
    fs.writeFileSync(path.join(site.dir, 'sw.js'), `const CACHE = 'margins-v21';
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html', './app.js'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { const url = new URL(e.request.url); if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return res; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))); });`);
    const t = await open({ sw: true, site: site.url, net: {} }), p = t.page; await until(p, 'navigator.serviceWorker.controller');
    await p.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('margins', 1); r.onupgradeneeded = () => r.result.createObjectStore('articles', { keyPath: 'id' }); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const x = r.result.transaction('articles', 'readwrite'); x.objectStore('articles').put({ id: 'o1', url: '', title: 'Saved long ago', author: '', site: 'Book', excerpt: '', source: 'manual', savedAt: 1, archived: false, starred: false, progress: 0, note: 'kept', words: 3, html: '<p>Typed by hand.</p>', highlights: [] }); x.oncomplete = () => { r.result.close(); res(); }; }; }));
    fs.rmSync(path.join(site.dir, 'app.js')); site.put(['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest', 'js', 'vendor', 'relay']); site.date(site.all());
    await t.context.clearCookies(); const c = await t.context.newCDPSession(p); await c.send('Network.clearBrowserCache'); // ten minutes later
    await p.goto(site.url); await p.waitForSelector('.item >> text=Saved long ago');
    await until(p, `caches.keys().then(k => k.length === 1 && k[0].startsWith('capture-app-'))`);
    site.close(); await p.reload(); await p.waitForSelector('.item >> text=Saved long ago'); await p.tap('.item h2'); await p.waitForSelector('#content >> text=Typed by hand.'); assert.deepEqual(t.errors, []); await t.close();
  });

  test('If the app ever fails to start, it says so and can repair itself', async () => {
    const site = await published(), good = fs.readFileSync(path.join(site.dir, 'js/main.js'), 'utf8'); site.change('js/main.js', () => 'this is no program');
    const t = await open({ sw: true, site: site.url, net: {} }), p = t.page; await p.clock.install(); await p.reload(); await p.clock.fastForward(9500);
    await p.waitForSelector('text=Capture didn’t start'); site.change('js/main.js', () => good); await p.context().newCDPSession(p).then(c => c.send('Network.clearBrowserCache'));
    await p.tap('button >> text=Repair'); await p.waitForSelector('text=Read later, properly'); await t.close(); site.close();
  });
});
