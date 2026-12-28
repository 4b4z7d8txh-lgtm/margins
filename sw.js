// Capture service worker: keeps the app itself available offline.
// Saved articles live in IndexedDB, so they are readable offline too.
const CACHE = 'margins-v20';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './manifest.webmanifest',
  './relay/youtube-relay.js', './vendor/readability.js', './vendor/marked.js', './vendor/purify.js', './vendor/fonts/caveat-700.woff2',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // article fetches go straight to network
  // Network first for the app files (so updates arrive), cache as fallback offline.
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })
        .then(r => r || caches.match('./index.html')))
  );
});
