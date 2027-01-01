// sw.js - Cache statis Lapis 1 (HTML/JS/CSS: network-first 3 dtk, gambar/ikon: stale-while-revalidate, /api/: network-only)
const CACHE = 'kasirmudah-v90';
const NETWORK_TIMEOUT_MS = 3000;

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
  'style.css?v=14.1',
  'license.js?v=10.2',
  'offline.js?v=3',
  'bahasa-core.js?v=13.20',
  'lang-ms.js?v=13.20',
  'subscribe.js?v=3',
  'update.js?v=1',
  'riwayat-lipat.js?v=1',
  'kasir.js?v=13.8',
  'pelayan.js?v=13.6',
  'dapur.js?v=13.5',
  'bos.js?v=14.5',
  'bos-einvoice.js?v=13.6',
  'bos-grow.js?v=13.4',
  'bos-supplier.js?v=13.6',
  'bos-absensi.js?v=13.4',
  'bos-akun-uang.js?v=13.5',
  'bos-biaya.js?v=13.5',
  'bos-saluran.js?v=13.4',
  'bos-stok.js?v=13.6',
  'bos-katalog.js?v=13.1',
  'otp.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png'
];

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|ico)$/i;
const DOC_ASSET_EXT_RE = /\.(?:html?|js|mjs|css|json)$/i;

function isImageRequest(url, req) {
  if (req && req.destination === 'image') return true;
  return IMAGE_EXT_RE.test(url.pathname);
}

function isNavigationRequest(url, req) {
  if (req && req.mode === 'navigate') return true;
  if (url.pathname === '/' || url.pathname.endsWith('/')) return true;
  return /\.html?$/i.test(url.pathname);
}

function isDocOrCodeRequest(url, req) {
  if (isNavigationRequest(url, req)) return true;
  if (req && (req.destination === 'document' || req.destination === 'script' || req.destination === 'style')) {
    return true;
  }
  return DOC_ASSET_EXT_RE.test(url.pathname);
}

function safeCachePut(cacheName, request, response) {
  if (!response || !response.ok) return Promise.resolve(false);
  try {
    var copy = response.clone();
    return caches.open(cacheName).then(function (c) {
      return c.put(request, copy).then(function () { return true; });
    }).catch(function () { return false; });
  } catch (_) {
    return Promise.resolve(false);
  }
}

function matchPreferExact(request) {
  return caches.match(request).then(function (exact) {
    if (exact) return exact;
    return caches.match(request, { ignoreSearch: true });
  });
}

function matchCached(request, allowIndexFallback, url) {
  return matchPreferExact(request).then(function (cached) {
    if (cached) return cached;
    if (allowIndexFallback && isNavigationRequest(url, request)) {
      return caches.match('index.html', { ignoreSearch: true }).then(function (idx) {
        return idx || new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    }
    return new Response('', { status: 504, statusText: 'Offline' });
  });
}

// Network-first dengan batas waktu ~3 detik.
// Jika jaringan lambat melewati batas waktu DAN cache tersedia, segera pakai cache agar tidak menunggu.
// Fetch jaringan tetap berjalan di latar belakang untuk menyegarkan cache saat selesai.
function handleNetworkFirst(request, url) {
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  var fetchOpts = { cache: 'no-store' };
  if (controller) fetchOpts.signal = controller.signal;

  var networkPromise = fetch(request, fetchOpts).then(function (res) {
    if (res && res.ok) {
      safeCachePut(CACHE, request, res);
      return res;
    }
    // Jika server error (5xx), coba pakai cache bila tersedia
    if (res && res.status >= 500) {
      return matchPreferExact(request).then(function (cached) {
        return cached || res;
      });
    }
    return res;
  }).catch(function () {
    return null;
  });

  var settled = false;
  return new Promise(function (resolve) {
    var timer = setTimeout(function () {
      if (settled) return;
      matchPreferExact(request).then(function (cached) {
        if (settled) return;
        if (cached) {
          settled = true;
          resolve(cached);
        } else if (controller) {
          // Tidak ada cache lokal: batalkan request yang menggantung agar tidak macet selamanya
          try { controller.abort(); } catch (_) {}
          settled = true;
          resolve(matchCached(request, true, url));
        }
      }).catch(function () {});
    }, NETWORK_TIMEOUT_MS);

    networkPromise.then(function (res) {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (res) {
        resolve(res);
      } else {
        resolve(matchCached(request, true, url));
      }
    });
  });
}

// Tampilkan salinan lama sambil memperbarui ulang di latar untuk gambar dan ikon
function handleStaleWhileRevalidate(request) {
  return matchPreferExact(request).then(function (cached) {
    var networkFetch = fetch(request).then(function (res) {
      if (res && res.ok) {
        safeCachePut(CACHE, request, res);
      }
      return res;
    }).catch(function () {
      return null;
    });

    if (cached) {
      // Kembalikan cache segera, segarkan di latar belakang
      return cached;
    }
    return networkFetch.then(function (res) {
      return res || new Response('', { status: 504, statusText: 'Offline' });
    });
  });
}

self.addEventListener('install', function (e) {
  var isFirstInstall = !(self.registration && self.registration.active);
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(
        CORE.map(function (asset) {
          return fetch(asset, { cache: 'no-store' }).then(function (res) {
            if (res && res.ok) {
              return c.put(asset, res);
            }
            return c.add(asset).catch(function () { return null; });
          }).catch(function () {
            return c.add(asset).catch(function () { return null; });
          });
        })
      );
    }).then(function () {
      // Hanya langsung aktif saat instalasi pertama kali (belum ada SW lama aktif).
      // Saat sudah ada SW lama, tunggu pesan SKIP_WAITING dari update.js agar transaksi sibuk tidak terganggu.
      if (isFirstInstall) {
        return self.skipWaiting();
      }
      return null;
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
  // Gambar dan ikon: tampilkan salinan lama sambil perbarui di latar
  if (isImageRequest(url, e.request)) {
    e.respondWith(handleStaleWhileRevalidate(e.request));
    return;
  }
  // HTML, JS, CSS, JSON statis: network-first dengan batas waktu ~3 detik
  if (isDocOrCodeRequest(url, e.request)) {
    e.respondWith(handleNetworkFirst(e.request, url));
    return;
  }
  // Aset statis same-origin lainnya: network-first dengan batas waktu ~3 detik
  e.respondWith(handleNetworkFirst(e.request, url));
});

self.addEventListener('message', function (e) {
  if (!e.data) return;
  if (e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (e.data.type !== 'CLEAR_KM_CACHE') return;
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
