// sw.js - Cache statis Lapis 1 (HTML/JS/CSS/ikon saja; /api/ tidak pernah di-cache)
const CACHE = 'kasirmudah-v21';
const CORE = [
  './',
  'index.html',
  'masuk.html',
  'kasir.html',
  'pelayan.html',
  'dapur.html',
  'bos.html',
  'menu.html',
  'perpanjang.html',
  'tambahan.html',
  'style.css?v=13.2',
  'config.js?v=10.0',
  'license.js?v=10.0',
  'offline.js?v=3',
  'bahasa.js?v=12.2',
  'subscribe.js?v=3',
  'kasir.js?v=13.2',
  'pelayan.js?v=13.2',
  'dapur.js?v=13.2',
  'bos.js?v=13.4',
  'bos-katalog.js?v=13.0',
  'otp.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(
        CORE.map(function (asset) {
          return c.add(asset).catch(function () { return null; });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(
          keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  if (!e.request.url.startsWith(self.location.origin)) return;
  var url;
  try {
    url = new URL(e.request.url);
  } catch (_) {
    return;
  }
  // Aturan Emas: JANGAN PERNAH cache /api/ (network-only)
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    e.respondWith(fetch(e.request));
    return;
  }
  // File statis: network-first, fallback cache lokal saat offline
  e.respondWith(
    fetch(e.request).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { return c.put(e.request, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(e.request, { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        return caches.match('index.html');
      });
    })
  );
});

self.addEventListener('message', function (e) {
  if (!e.data || e.data.type !== 'CLEAR_KM_CACHE') return;
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return caches.delete(k); }));
    }).then(function () {
      if (e.ports && e.ports[0]) {
        e.ports[0].postMessage({ ok: true });
      }
    }).catch(function () {})
  );
});
