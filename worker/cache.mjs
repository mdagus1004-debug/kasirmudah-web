// worker/cache.mjs - In-memory WeakMap cache helpers extracted from worker.mjs

const WORKER_MEM_CACHE = new WeakMap();

function getMemCacheBucket(env) {
  if (!env || !env.DB || typeof env.DB !== 'object') return null;
  let bucket = WORKER_MEM_CACHE.get(env.DB);
  if (!bucket) {
    bucket = { tz: new Map(), katalog: new Map(), lic: new Map() };
    WORKER_MEM_CACHE.set(env.DB, bucket);
  }
  return bucket;
}
function invalidateShopTzCache(env, kode) {
  const b = getMemCacheBucket(env);
  const clean = String(kode || '').trim().toUpperCase();
  if (b && clean) b.tz.delete(clean);
}
function invalidateShopKatalogCache(env, kode) {
  const b = getMemCacheBucket(env);
  const clean = String(kode || '').trim().toUpperCase();
  if (b && clean) {
    b.katalog.delete(clean);
    b.katalog.delete('extra:' + clean);
  }
}
function invalidateShopLicenseCache(env, kode) {
  const b = getMemCacheBucket(env);
  const clean = String(kode || '').trim().toUpperCase();
  if (b && clean) {
    b.lic.delete(clean);
    b.lic.delete('auth:' + clean);
  }
}

export {
  getMemCacheBucket,
  invalidateShopTzCache,
  invalidateShopKatalogCache,
  invalidateShopLicenseCache,
};
