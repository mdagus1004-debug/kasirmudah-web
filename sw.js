// sw.js - biar bisa dibuka walau offline & bisa di-install
const CACHE = 'kasirmudah-v14';
const CORE = ['index.html','style.css','config.js','license.js','offline.js','manifest.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET' || e.request.url.includes('/api/')) return;
  e.respondWith(
    caches.match(e.request).then(hit => {
      return hit || fetch(e.request).then(res => {
        if(e.request.url.startsWith(location.origin)){
          let copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      }).catch(()=> hit)
    })
  );
});
