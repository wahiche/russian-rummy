/* Russian Rummy — offline service worker.
   Cache the page, styles, scripts, and icons:
   on install we cache the shell; on fetch we serve from cache first and
   refresh in the background when the network answers. */
const CACHE = 'russian-rummy-v10';
const SHELL = [
  './',
  './index.html',
  './style.css',
  './game.js',
  './net.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // only handle our own origin
  if (new URL(req.url).origin !== self.location.origin) return;

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit || caches.match('./index.html'));
      // network first, so a new build shows up on the next load; the cache is
      // only the fallback when there is no signal
      return net.catch(() => hit || caches.match('./index.html'));
    })
  );
});
