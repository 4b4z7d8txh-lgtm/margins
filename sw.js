// Keeps the app itself on the device: it starts at once, works offline, and updates itself in the
// background. Your articles are not here; they live in the app's database (js/store.js).

// Everything the app needs. tests/app.test.js checks that no file is missing from this list.
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/boot.js', 'js/export.js', 'js/highlights.js', 'js/libs.js', 'js/main.js', 'js/net.js', 'js/pictures.js',
  'js/problems.js', 'js/queue.js', 'js/settings.js', 'js/store.js', 'js/util.js',
  'js/extract/clean.js', 'js/extract/edges.js', 'js/extract/images.js', 'js/extract/index.js', 'js/extract/markdown.js', 'js/extract/page.js', 'js/extract/paste.js',
  'js/extract/podcast.js', 'js/extract/substack.js', 'js/extract/transcript.js', 'js/extract/url.js', 'js/extract/youtube.js',
  'js/ui/act.js', 'js/ui/add.js', 'js/ui/gestures.js', 'js/ui/highlights.js', 'js/ui/library.js', 'js/ui/notes.js',
  'js/ui/reader.js', 'js/ui/settings.js', 'js/ui/shell.js',
  'vendor/defuddle.js', 'vendor/marked.js', 'vendor/purify.js', 'vendor/readability.js', 'vendor/fonts/caveat-700.woff2',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'relay/worker.js'
];
const APP = 'capture-app-', READY = 'complete', PICTURES = 'capture-images';

/* ---------- one version = one cache, used only when it is complete ---------- */
let using = null;
const current = () => (using ??= newest().then(c => { if (!c) using = null; return c; }));
async function newest() {
  for (const name of (await caches.keys()).filter(n => n.startsWith(APP)).sort().reverse()) {
    const c = await caches.open(name); if (await c.match(READY)) return c;
  }
  return null;
}

async function collect(cache) {
  const all = await Promise.all(SHELL.map(async path => [path, await fetch(new Request(path, { cache }))]));
  const bad = all.find(([, r]) => !r.ok); if (bad) throw new Error(`${bad[0]}: HTTP ${bad[1].status}`);
  // GitHub Pages dates all files of one publication within seconds of each other. When they are further
  // apart, an update is only half published: wait, or old and new files would be mixed.
  const dates = all.filter(([, r]) => r.headers.get('server') === 'GitHub.com').map(([, r]) => Date.parse(r.headers.get('last-modified'))).filter(Boolean);
  if (dates.length && Math.max(...dates) - Math.min(...dates) > 60e3) throw new Error('an update is being published');
  return all;
}
async function keep(all) {
  const name = APP + Date.now(), c = await caches.open(name);
  try { await Promise.all(all.map(([path, r]) => c.put(path, r))); await c.put(READY, new Response('')); }
  catch (e) { await caches.delete(name); throw e; }
  using = Promise.resolve(c);
  return name;
}
// → whether there was an earlier version
async function dropOlder() {
  const names = await caches.keys(), apps = names.filter(n => n.startsWith(APP)).sort(), old = apps.slice(0, -1);
  await Promise.all([...old, ...names.filter(n => n.startsWith('margins-'))].map(n => caches.delete(n)));
  return old.length > 0;
}
async function tellPages() { for (const page of await clients.matchAll({ type: 'window' })) page.postMessage({ type: 'updated' }); }

self.addEventListener('install', e => e.waitUntil(collect('reload').then(keep).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const replaced = await dropOlder(); await clients.claim(); if (replaced) await tellPages();
})()));

/* ---------- looking for a new version, each time the app is opened ---------- */
let checked = 0;
async function refresh() {
  await new Promise(r => setTimeout(r, 3000)); // the app's own work goes first
  const c = await current(); if (!c || Date.now() - checked < 60e3) return;
  checked = Date.now();
  await registration.update().catch(() => {}); if (registration.installing || registration.waiting) return; // this file changed too: its successor does the work
  const page = await fetch(new Request('index.html', { cache: 'no-cache' })); if (!page.ok) return;
  const date = r => r?.headers.get('last-modified');
  if (page.headers.get('server') === 'GitHub.com' && date(page) === date(await c.match('index.html'))) return; // nothing published since
  const all = await collect('no-cache');
  const same = await Promise.all(all.map(async ([path, r]) => equal(await r.clone().arrayBuffer(), await (await c.match(path))?.arrayBuffer())));
  if (same.every(Boolean)) return c.put('index.html', page);
  await keep(all); await dropOlder(); await tellPages();
}
function equal(a, b) {
  if (!b || a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a), y = new Uint8Array(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/* ---------- answering ---------- */
self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url); if (request.method !== 'GET') return;
  if (url.origin !== location.origin) { if (request.destination === 'image') e.respondWith(picture(request)); return; }
  e.respondWith(file(request));
  if (request.mode === 'navigate') e.waitUntil(refresh().catch(x => console.info('No update:', x.message)));
});
async function file(request) {
  const c = await current(), hit = c && await c.match(request, { ignoreSearch: true, ignoreVary: true });
  if (hit) return hit;
  try { return await fetch(request); }
  catch (x) { const page = request.mode === 'navigate' && c && await c.match('index.html'); if (page) return page; throw x; }
}
async function picture(request) {
  const hit = await caches.open(PICTURES).then(c => c.match(request.url, { ignoreVary: true })).catch(() => null);
  return hit || fetch(request);
}
