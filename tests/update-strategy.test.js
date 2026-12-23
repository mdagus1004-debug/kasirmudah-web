import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function makeMockCaches() {
  const store = new Map();
  const keyOf = (req) => {
    const raw = typeof req === 'string' ? req : (req && req.url ? req.url : String(req));
    try {
      const u = new URL(raw, 'https://kasirmudah.app/');
      return u.href;
    } catch (_) {
      return raw;
    }
  };
  const pathOf = (req) => {
    const raw = typeof req === 'string' ? req : (req && req.url ? req.url : String(req));
    try {
      return new URL(raw, 'https://kasirmudah.app/').pathname;
    } catch (_) {
      return raw;
    }
  };

  function makeBucket(name) {
    if (!store.has(name)) store.set(name, new Map());
    const map = store.get(name);
    return {
      async put(req, res) {
        map.set(keyOf(req), res);
      },
      async add(req) {
        map.set(keyOf(req), makeResponse('cached:' + pathOf(req), 200));
      },
      async match(req, opts = {}) {
        const k = keyOf(req);
        if (map.has(k)) return map.get(k);
        if (opts && opts.ignoreSearch) {
          const p = pathOf(req);
          for (const [ek, ev] of map.entries()) {
            if (pathOf(ek) === p) return ev;
          }
        }
        return undefined;
      },
    };
  }

  return {
    _store: store,
    async open(name) { return makeBucket(name); },
    async keys() { return Array.from(store.keys()); },
    async delete(name) { return store.delete(name); },
    async match(req, opts = {}) {
      for (const name of store.keys()) {
        const b = makeBucket(name);
        const hit = await b.match(req, opts);
        if (hit) return hit;
      }
      return undefined;
    },
  };
}

function makeResponse(body, status = 200, headers = {}) {
  const ok = status >= 200 && status < 300;
  return {
    status,
    ok,
    statusText: ok ? 'OK' : 'Error',
    headers,
    body,
    clone() { return makeResponse(body, status, { ...headers }); },
    async text() { return String(body); },
    async json() { return JSON.parse(String(body)); },
  };
}

function loadSwSandbox({ fetchImpl, hasActiveReg = false, cachesImpl = makeMockCaches() }) {
  const listeners = new Map();
  let skipWaitingCount = 0;
  let claimCount = 0;

  const sandbox = {
    URL,
    Promise,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Date,
    Math,
    JSON,
    Error,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    Response: class MockResponse {
      constructor(body, init = {}) {
        this.body = body;
        this.status = init.status || 200;
        this.statusText = init.statusText || '';
        this.ok = this.status >= 200 && this.status < 300;
        this.headers = init.headers || {};
      }
      clone() { return new sandbox.Response(this.body, { status: this.status, statusText: this.statusText, headers: this.headers }); }
      async text() { return String(this.body); }
    },
    caches: cachesImpl,
    fetch: fetchImpl,
    self: null,
  };

  const selfObj = {
    location: { origin: 'https://kasirmudah.app', href: 'https://kasirmudah.app/sw.js' },
    registration: { active: hasActiveReg ? {} : null },
    clients: {
      claim() { claimCount += 1; return Promise.resolve(); },
    },
    skipWaiting() { skipWaitingCount += 1; return Promise.resolve(); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };
  sandbox.self = selfObj;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('sw.js'), ctx, { filename: 'sw.js' });

  const emit = async (type, eventObj) => {
    const fns = listeners.get(type) || [];
    for (const fn of fns) await fn(eventObj);
  };

  return {
    sandbox,
    caches: cachesImpl,
    getSkipWaitingCount: () => skipWaitingCount,
    getClaimCount: () => claimCount,
    async runInstall() {
      const waits = [];
      await emit('install', { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    },
    async runActivate() {
      const waits = [];
      await emit('activate', { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    },
    async runMessage(data) {
      const waits = [];
      await emit('message', { data, waitUntil: (p) => waits.push(p), ports: [] });
      await Promise.all(waits);
    },
    async runFetch(url, { method = 'GET', mode = 'cors', destination = '' } = {}) {
      let responded = null;
      await emit('fetch', {
        request: { url, method, mode, destination },
        respondWith(p) { responded = p; },
      });
      if (!responded) return undefined;
      return await responded;
    },
  };
}

function makeMemoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    _map: m,
    get length() { return m.size; },
    key(i) { return Array.from(m.keys())[i] || null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); },
  };
}

function createFakeEl(tag = 'div', props = {}) {
  const attrs = new Map(Object.entries(props.attrs || {}));
  const listeners = new Map();
  const classes = new Set(props.classes || []);
  const el = {
    tagName: String(tag).toUpperCase(),
    id: props.id || '',
    type: props.type || '',
    value: props.value !== undefined ? props.value : '',
    defaultValue: props.defaultValue !== undefined ? props.defaultValue : '',
    checked: Boolean(props.checked),
    defaultChecked: Boolean(props.defaultChecked),
    readOnly: Boolean(props.readOnly),
    disabled: Boolean(props.disabled),
    hidden: Boolean(props.hidden),
    files: props.files || [],
    options: props.options || [],
    style: { ...(props.style || {}) },
    children: [],
    parentNode: null,
    textContent: '',
    isConnected: true,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx !== -1) el.children.splice(idx, 1);
      child.parentNode = null;
    },
    addEventListener(t, fn) {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    dispatchEvent(t, ev = {}) {
      const fns = listeners.get(t) || [];
      for (const fn of fns) fn(ev);
    },
    click() {
      el.dispatchEvent('click', { target: el, preventDefault() {} });
    },
    closest() { return null; },
  };
  return el;
}

function loadUpdateSandbox({ pathname = '/kasir.html', ls = makeMemoryStorage(), ss = makeMemoryStorage(), controller = {} } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const swListeners = new Map();
  const elementsById = new Map();
  const modals = [];
  const fileInputs = [];
  let reloadCalls = 0;
  let updateCalls = 0;
  const postedMessages = [];
  const head = createFakeEl('head');
  const body = createFakeEl('body');

  const findElById = (rootEl, id) => {
    if (rootEl.id === id) return rootEl;
    for (const c of rootEl.children || []) {
      const hit = findElById(c, id);
      if (hit) return hit;
    }
    return null;
  };

  const doc = {
    readyState: 'complete',
    visibilityState: 'visible',
    head,
    body,
    documentElement: createFakeEl('html'),
    activeElement: body,
    createElement: (tag) => createFakeEl(tag),
    getElementById: (id) => {
      if (elementsById.has(id)) return elementsById.get(id);
      return findElById(head, id) || findElById(body, id) || null;
    },
    querySelectorAll: (sel) => {
      if (sel.includes('.modal.open')) return modals.filter((m) => m.classList.contains('open') || m.style.display === 'flex' || m.style.display === 'block');
      if (sel.includes('.modal, .store-modal')) return modals;
      if (sel.includes('input[type="file"]')) return fileInputs;
      return [];
    },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
  };

  const reg = {
    waiting: null,
    installing: null,
    async update() { updateCalls += 1; },
    addEventListener() {},
  };

  const fakeWorker = {
    state: 'installed',
    postMessage(msg) { postedMessages.push(msg); },
    addEventListener() {},
  };

  const win = {
    KM_UPDATE_MANUAL_INIT: true,
    URL,
    Date,
    Set,
    Map,
    Promise,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    document: doc,
    localStorage: ls,
    sessionStorage: ss,
    location: {
      origin: 'https://kasirmudah.app',
      href: 'https://kasirmudah.app' + pathname,
      pathname,
      reload() { reloadCalls += 1; },
    },
    navigator: {
      onLine: true,
      serviceWorker: {
        controller,
        register: async () => reg,
        addEventListener(t, fn) {
          if (!swListeners.has(t)) swListeners.set(t, []);
          swListeners.get(t).push(fn);
        },
      },
    },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    getKodeWarung: () => 'KM-DEMO-2026',
  };
  win.window = win;

  const ctx = vm.createContext(win);
  vm.runInContext(read('update.js'), ctx, { filename: 'update.js' });

  return {
    win,
    doc,
    reg,
    fakeWorker,
    elementsById,
    modals,
    fileInputs,
    postedMessages,
    getReloadCalls: () => reloadCalls,
    getUpdateCalls: () => updateCalls,
    emitDoc: (t, ev = {}) => (docListeners.get(t) || []).forEach((fn) => fn(ev)),
    emitWin: (t, ev = {}) => (winListeners.get(t) || []).forEach((fn) => fn(ev)),
    emitSw: (t, ev = {}) => (swListeners.get(t) || []).forEach((fn) => fn(ev)),
  };
}

await test('1. Semua halaman utama memuat update.js?v=1, semua aset CORE ada di disk, ?v= konsisten', async () => {
  const swSrc = read('sw.js');
  assert.ok(swSrc.includes("const CACHE = 'kasirmudah-v27'"), 'CACHE harus kasirmudah-v27');
  const coreMatch = swSrc.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  const assets = Array.from(coreMatch[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
  assert.ok(assets.includes('update.js?v=1'), 'CORE wajib memuat update.js?v=1');

  const coreVersionMap = new Map();
  for (const asset of assets) {
    if (asset === './') continue;
    const [file, q] = asset.split('?');
    assert.ok(fs.existsSync(path.join(ROOT, file)), `Aset CORE tidak ditemukan di disk: ${file}`);
    if (q) coreVersionMap.set(file, asset);
  }

  const appPages = ['bos.html', 'kasir.html', 'pelayan.html', 'dapur.html', 'menu.html', 'masuk.html', 'perpanjang.html', 'tambahan.html'];
  for (const p of appPages) {
    const html = read(p);
    if (p === 'menu.html') {
      assert.ok(!/<script[^>]+src=["']update\.js\?v=1["']/i.test(html), 'menu.html tidak boleh memuat update.js?v=1 secara statis di boot');
      assert.ok(html.includes("s.src = 'update.js?v=1'"), 'menu.html wajib memuat update.js?v=1 secara lazy');
      assert.ok(html.includes('requestIdleCallback') && html.includes('setTimeout'), 'menu.html wajib memuat update.js?v=1 saat idle dengan fallback setTimeout');
      assert.ok(html.includes('window.__kmPageBusy'), 'menu.html wajib tetap mendefinisikan window.__kmPageBusy');
    } else {
      assert.ok(html.includes('src="update.js?v=1"'), `${p} wajib memuat update.js?v=1`);
    }
    assert.ok(!html.includes("serviceWorker.register('sw.js')"), `${p} tidak boleh duplikat register sw.js inline`);
    for (const m of html.matchAll(/(?:src|href)="([^"?]+\.(?:js|css)\?v=[^"]+)"/g)) {
      const ref = m[1];
      const [file] = ref.split('?');
      assert.ok(fs.existsSync(path.join(ROOT, file)), `Aset di ${p} tidak ada: ${file}`);
      if (coreVersionMap.has(file)) {
        assert.equal(ref, coreVersionMap.get(file), `Versi query tidak sama di ${p} untuk ${file}: ${ref} vs ${coreVersionMap.get(file)}`);
      }
    }
  }
});

await test('2. sw.js: /api/ tidak pernah di-cache (network-only)', async () => {
  const caches = makeMockCaches();
  let fetchCalls = 0;
  const sw = loadSwSandbox({
    cachesImpl: caches,
    fetchImpl: async (req) => {
      fetchCalls += 1;
      return makeResponse(JSON.stringify({ ok: true, n: fetchCalls }), 200);
    },
  });
  await sw.runInstall();
  const r = await sw.runFetch('https://kasirmudah.app/api/order/list');
  assert.equal(r.ok, true);
  const cachedApi = await caches.match('https://kasirmudah.app/api/order/list');
  assert.equal(cachedApi, undefined, '/api/ tidak boleh masuk cache');
});

await test('3. sw.js: HTML/JS/CSS network-first dengan cache:no-store dan batas waktu ~3 dtk', async () => {
  const caches = makeMockCaches();
  let lastFetchOpts = null;
  const bucket = await caches.open('kasirmudah-v27');
  await bucket.put('https://kasirmudah.app/kasir.js?v=13.2', makeResponse('versi-lama', 200));

  // A. Jaringan cepat -> dapat versi baru dan cache diperbarui
  const swFast = loadSwSandbox({
    cachesImpl: caches,
    fetchImpl: async (req, opts) => {
      lastFetchOpts = opts;
      return makeResponse('versi-baru', 200);
    },
  });
  const resFast = await swFast.runFetch('https://kasirmudah.app/kasir.js?v=13.2', { destination: 'script' });
  assert.equal(await resFast.text(), 'versi-baru');
  assert.equal(lastFetchOpts && lastFetchOpts.cache, 'no-store', 'HTML/JS/CSS wajib bypass HTTP cache browser');
  await new Promise((r) => setTimeout(r, 20));
  const updatedCached = await caches.match('https://kasirmudah.app/kasir.js?v=13.2');
  assert.equal(await updatedCached.text(), 'versi-baru');

  // B. Jaringan lemot (>3 dtk) -> segera jatuh ke cache sekitar 3 dtk, tidak menunggu 10 dtk
  const swSlow = loadSwSandbox({
    cachesImpl: caches,
    fetchImpl: () => new Promise((resolve) => setTimeout(() => resolve(makeResponse('sangat-lambat', 200)), 10000)),
  });
  const t0 = Date.now();
  const resSlow = await swSlow.runFetch('https://kasirmudah.app/kasir.js?v=13.2', { destination: 'script' });
  const elapsed = Date.now() - t0;
  assert.equal(await resSlow.text(), 'versi-baru', 'Harus pakai cache saat jaringan lewat batas waktu');
  assert.ok(elapsed >= 2800 && elapsed < 4500, `Batas waktu harus sekitar 3 dtk, aktual ${elapsed}ms`);

  // C. Offline pada file JS yang tidak ada di cache -> jangan kembalikan index.html
  const swOffline = loadSwSandbox({
    cachesImpl: makeMockCaches(),
    fetchImpl: async () => { throw new Error('offline'); },
  });
  const resMissJs = await swOffline.runFetch('https://kasirmudah.app/tidak-ada.js', { destination: 'script' });
  assert.equal(resMissJs.status, 504);
  assert.equal(await resMissJs.text(), '');
});

await test('4. sw.js: Gambar dan ikon stale-while-revalidate', async () => {
  const caches = makeMockCaches();
  const bucket = await caches.open('kasirmudah-v27');
  await bucket.put('https://kasirmudah.app/icon-192.png', makeResponse('ikon-lama', 200));

  let resolveNet;
  const sw = loadSwSandbox({
    cachesImpl: caches,
    fetchImpl: () => new Promise((resolve) => { resolveNet = resolve; }),
  });

  const t0 = Date.now();
  const res = await sw.runFetch('https://kasirmudah.app/icon-192.png', { destination: 'image' });
  const elapsed = Date.now() - t0;
  assert.equal(await res.text(), 'ikon-lama', 'Harus segera mengembalikan ikon dari cache');
  assert.ok(elapsed < 300, `Stale-while-revalidate harus instan, aktual ${elapsed}ms`);

  // Setelah jaringan selesai, cache diperbarui di latar belakang
  resolveNet(makeResponse('ikon-baru', 200));
  await new Promise((r) => setTimeout(r, 30));
  const after = await caches.match('https://kasirmudah.app/icon-192.png');
  assert.equal(await after.text(), 'ikon-baru');
});

await test('5. sw.js: Aktivasi terkendali & pembersihan cache lama', async () => {
  const caches = makeMockCaches();
  const oldBucket = await caches.open('kasirmudah-v23');
  await oldBucket.put('https://kasirmudah.app/index.html', makeResponse('old', 200));

  // Upgrade saat sudah ada SW aktif: tidak skipWaiting sendiri
  const sw = loadSwSandbox({
    cachesImpl: caches,
    hasActiveReg: true,
    fetchImpl: async () => makeResponse('ok', 200),
  });
  await sw.runInstall();
  assert.equal(sw.getSkipWaitingCount(), 0, 'Upgrade saat SW lama aktif tidak boleh langsung skipWaiting');

  // Saat terima SKIP_WAITING dari update.js -> panggil skipWaiting
  await sw.runMessage({ type: 'SKIP_WAITING' });
  assert.equal(sw.getSkipWaitingCount(), 1);

  // Saat activate -> hapus cache lama, sisakan kasirmudah-v27, panggil clients.claim
  await sw.runActivate();
  assert.deepEqual(await caches.keys(), ['kasirmudah-v27']);
  assert.equal(sw.getClaimCount(), 1);
});

await test('6. update.js: Deteksi sibuk/aman jujur di semua halaman + default sibuk bila tidak yakin', async () => {
  // Halaman tidak dikenal -> WAJIB sibuk
  const uUnknown = loadUpdateSandbox({ pathname: '/halaman-asing.html' });
  assert.equal(uUnknown.win.KMUpdate.getBusyStatus().busy, true);

  // Kasir tanpa hook -> WAJIB sibuk
  const uKasirNoHook = loadUpdateSandbox({ pathname: '/kasir.html' });
  assert.equal(uKasirNoHook.win.KMUpdate.getBusyStatus().busy, true);

  // Kasir aman saat hook bilang false, keranjang kosong, tidak ada modal/fokus
  const uKasir = loadUpdateSandbox({ pathname: '/kasir.html' });
  uKasir.win.__kmPageBusy = () => ({ busy: false });
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, false);

  // Kasir sibuk saat split bill / keranjang isi / input fokus / modal terbuka
  uKasir.win.__kmPageBusy = () => ({ busy: true, reason: 'split_bill_aktif' });
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, true);

  uKasir.win.__kmPageBusy = () => ({ busy: false });
  uKasir.win.localStorage.setItem('km_keranjang_kasir_KM-DEMO-2026', JSON.stringify([{ nama: 'Nasi Goreng', qty: 1 }]));
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, true);
  uKasir.win.localStorage.removeItem('km_keranjang_kasir_KM-DEMO-2026');
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, false);

  const modalSplit = createFakeEl('div', { id: 'modalSplit', classes: ['modal', 'open'] });
  uKasir.modals.push(modalSplit);
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, true);
  modalSplit.classList.remove('open');
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, false);

  uKasir.doc.activeElement = createFakeEl('input', { type: 'number' });
  assert.equal(uKasir.win.KMUpdate.getBusyStatus().busy, true);

  // Pelayan & menu tanpa hook -> sibuk; dengan hook aman -> aman
  const uPelayan = loadUpdateSandbox({ pathname: '/pelayan.html' });
  assert.equal(uPelayan.win.KMUpdate.getBusyStatus().busy, true);
  uPelayan.win.__kmPageBusy = () => ({ busy: false });
  assert.equal(uPelayan.win.KMUpdate.getBusyStatus().busy, false);

  const uMenu = loadUpdateSandbox({ pathname: '/menu.html' });
  assert.equal(uMenu.win.KMUpdate.getBusyStatus().busy, true);
  uMenu.win.__kmPageBusy = () => ({ busy: false });
  assert.equal(uMenu.win.KMUpdate.getBusyStatus().busy, false);

  // Perpanjang sibuk jika bukti siap dikirim / file dipilih
  const uPrp = loadUpdateSandbox({ pathname: '/perpanjang.html' });
  const inpFile = createFakeEl('input', { type: 'file', files: [{ name: 'bukti.jpg' }] });
  uPrp.fileInputs.push(inpFile);
  assert.equal(uPrp.win.KMUpdate.getBusyStatus().busy, true);

  // Masuk sibuk jika form terisi
  const uMasuk = loadUpdateSandbox({ pathname: '/masuk.html' });
  uMasuk.elementsById.set('emailMasuk', createFakeEl('input', { id: 'emailMasuk', value: 'bos@warung.id' }));
  assert.equal(uMasuk.win.KMUpdate.getBusyStatus().busy, true);

  // Bos & Dapur aman saat tidak ada modal/form kotor/input fokus
  assert.equal(loadUpdateSandbox({ pathname: '/bos.html' }).win.KMUpdate.getBusyStatus().busy, false);
  assert.equal(loadUpdateSandbox({ pathname: '/dapur.html' }).win.KMUpdate.getBusyStatus().busy, false);
  assert.equal(loadUpdateSandbox({ pathname: '/index.html' }).win.KMUpdate.getBusyStatus().busy, false);
});

await test('7. update.js: Auto-apply saat aman, bar tanya saat sibuk, tutup lalu auto-apply saat kosong, reload sekali', async () => {
  // A. Momen aman: langsung SKIP_WAITING dan reload sekali tanpa menampilkan bar
  const sSafe = loadUpdateSandbox({ pathname: '/kasir.html' });
  sSafe.win.__kmPageBusy = () => ({ busy: false });
  sSafe.reg.waiting = sSafe.fakeWorker;
  sSafe.win.KMUpdate.init();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sSafe.postedMessages.length, 1);
  assert.equal(sSafe.postedMessages[0].type, 'SKIP_WAITING');
  assert.equal(sSafe.doc.getElementById('kmUpdateBar'), null, 'Tidak boleh menampilkan bar saat aman');
  sSafe.emitSw('controllerchange');
  sSafe.emitSw('controllerchange');
  assert.equal(sSafe.getReloadCalls(), 1, 'Reload wajib hanya sekali');

  // B. Sedang sibuk (split bill): jangan reload, tampilkan bar, tutup -> tetap tersembunyi -> saat kosong auto-apply
  let busy = true;
  const sBusy = loadUpdateSandbox({ pathname: '/kasir.html' });
  sBusy.win.__kmPageBusy = () => ({ busy, reason: busy ? 'split_bill_aktif' : '' });
  sBusy.reg.waiting = sBusy.fakeWorker;
  sBusy.win.KMUpdate.init();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sBusy.postedMessages.length, 0, 'Tidak boleh SKIP_WAITING saat sibuk');
  assert.equal(sBusy.getReloadCalls(), 0, 'Tidak boleh reload saat sibuk');
  const bar = sBusy.doc.getElementById('kmUpdateBar');
  assert.ok(bar, 'Bar versi baru harus muncul saat sibuk');

  // Cek tombol tutup
  const card = bar.children[0];
  assert.equal(card.children[0].textContent, 'Versi baru tersedia');
  assert.equal(card.children[1].textContent, 'Muat Ulang');
  card.children[2].click();
  assert.equal(sBusy.doc.getElementById('kmUpdateBar'), null, 'Bar harus hilang setelah ditutup');

  // Evaluasi lagi saat masih sibuk: bar jangan muncul lagi
  sBusy.win.KMUpdate.evaluateWaitingWorker();
  assert.equal(sBusy.doc.getElementById('kmUpdateBar'), null, 'Bar yang ditutup tidak boleh muncul lagi saat masih sibuk');
  assert.equal(sBusy.postedMessages.length, 0);

  // Begitu transaksi selesai / keranjang kosong -> auto-apply!
  busy = false;
  sBusy.emitWin('km-offline-updated');
  assert.equal(sBusy.postedMessages.length, 1);
  assert.equal(sBusy.postedMessages[0].type, 'SKIP_WAITING');
  sBusy.emitSw('controllerchange');
  assert.equal(sBusy.getReloadCalls(), 1);

  // C. Cek berkala saat fokus kembali
  sBusy.emitWin('focus');
  assert.ok(sBusy.getUpdateCalls() >= 1, 'Fokus kembali harus memeriksa update');
});

await test('8. Antrean order offline & data lokal selamat sesudah update SW + reload halaman', async () => {
  const sharedLS = makeMemoryStorage();
  const sharedSS = makeMemoryStorage();
  sharedLS.setItem('kode_warung', 'KM-DEMO-2026');
  sharedLS.setItem('km_sesi_kasir_KM-DEMO-2026', '1');
  sharedLS.setItem('km_keranjang_kasir_KM-DEMO-2026', JSON.stringify([{ nama: 'Kopi Susu', qty: 2, harga: 7 }]));

  const bootOffline = () => {
    const win = {
      Date, Math, JSON, String, Number, Boolean, Array, Object, RegExp, Promise, Set, Map,
      setTimeout, clearTimeout,
      localStorage: sharedLS,
      sessionStorage: sharedSS,
      navigator: { onLine: false },
      addEventListener() {},
      dispatchEvent() {},
      getKodeWarung: () => 'KM-DEMO-2026',
    };
    win.window = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('offline.js'), ctx, { filename: 'offline.js' });
    return win;
  };

  // Sebelum update: simpan order offline + snapshot menu
  const beforeWin = bootOffline();
  const qLen = beforeWin.simpanOrderOffline({
    _type: 'create',
    _col: 'orders',
    kedai: 'KM-DEMO-2026',
    meja: 'Meja 2',
    menu: 'Nasi Goreng Spesial',
    qty: 2,
    harga: 15,
    total: 30,
  });
  assert.equal(qLen, 1);
  beforeWin.simpanCacheMenu([{ id: 'm1', nama: 'Nasi Goreng Spesial', harga: 15 }], [{ id: 'mj1', nama: 'Meja 2' }], { kode: 'KM-DEMO-2026', versi_menu: 3 });

  const queuedBefore = JSON.parse(sharedLS.getItem('km_offline_q'));
  const savedRowId = queuedBefore[0].rowId;
  assert.ok(savedRowId && savedRowId.startsWith('OFFLINE-'));

  // Simulasi deploy baru -> sw.js install & activate (hapus cache lama v23) + update.js trigger reload
  const caches = makeMockCaches();
  const oldC = await caches.open('kasirmudah-v23');
  await oldC.put('https://kasirmudah.app/kasir.html', makeResponse('old-html', 200));
  const sw = loadSwSandbox({ cachesImpl: caches, hasActiveReg: true, fetchImpl: async () => makeResponse('new', 200) });
  await sw.runInstall();
  await sw.runMessage({ type: 'SKIP_WAITING' });
  await sw.runActivate();
  assert.deepEqual(await caches.keys(), ['kasirmudah-v27']);

  const u = loadUpdateSandbox({ pathname: '/dapur.html', ls: sharedLS, ss: sharedSS });
  u.reg.waiting = u.fakeWorker;
  u.win.KMUpdate.init();
  await new Promise((r) => setTimeout(r, 20));
  u.emitSw('controllerchange');
  assert.equal(u.getReloadCalls(), 1);

  // Sesudah reload: muat ulang offline.js dari localStorage yang sama
  const afterWin = bootOffline();
  assert.equal(afterWin.jumlahOffline(), 1, 'Antrean order offline TIDAK boleh hilang sesudah update & reload');
  const qAfter = afterWin.getOfflineQueue('KM-DEMO-2026');
  assert.equal(qAfter[0].rowId, savedRowId);
  assert.equal(qAfter[0].order.menu, 'Nasi Goreng Spesial');
  assert.equal(qAfter[0].order.qty, 2);
  assert.equal(qAfter[0].order.total, 30);
  assert.equal(qAfter[0].order.meja, 'Meja 2');
  assert.equal(afterWin.ambilCacheMenu('KM-DEMO-2026').menus[0].nama, 'Nasi Goreng Spesial', 'Snapshot menu wajib utuh');
  assert.equal(JSON.parse(sharedLS.getItem('km_keranjang_kasir_KM-DEMO-2026')).length, 1, 'Keranjang tersimpan wajib utuh');
  assert.equal(sharedLS.getItem('km_sesi_kasir_KM-DEMO-2026'), '1', 'Sesi login wajib utuh');

  // Saat online kembali: order tetap bisa disinkronkan persis satu kali
  afterWin.navigator.onLine = true;
  const sent = [];
  const synced = await afterWin.syncOffline(async (payload) => { sent.push(payload); return true; });
  assert.equal(synced, 1);
  assert.equal(sent[0]._rowId, savedRowId);
  assert.equal(sent[0].total, 30);
  assert.equal(afterWin.jumlahOffline(), 0);
});

await test('9. _headers tidak cache lama untuk HTML/JS/CSS/sw.js & ubah kasir.js tanpa naik ?v= tetap dapat versi baru', async () => {
  const hdr = read('_headers');
  assert.ok(/\/sw\.js\r?\n\s*Cache-Control:\s*no-cache,\s*max-age=0,\s*must-revalidate/i.test(hdr), 'sw.js wajib no-cache, max-age=0, must-revalidate');
  assert.ok(/(?:^|\n)\/\r?\n\s*Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(hdr), '/ wajib max-age=0, must-revalidate');
  assert.ok(/\/\*\.html\r?\n\s*Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(hdr), '/*.html wajib max-age=0, must-revalidate');
  assert.ok(/\/\*\.js\r?\n\s*Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(hdr), '/*.js wajib max-age=0, must-revalidate');
  assert.ok(/\/\*\.css\r?\n\s*Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(hdr), '/*.css wajib max-age=0, must-revalidate');
  assert.ok(/\/\*\.png\r?\n\s*Cache-Control:\s*public,\s*max-age=259200/i.test(hdr), 'gambar png tetap boleh cache lama');
  assert.ok(/\/\*\.jpg\r?\n\s*Cache-Control:\s*public,\s*max-age=259200/i.test(hdr), 'gambar jpg tetap boleh cache lama');

  // Simulasi deploy ubah isi kasir.js TANPA mengubah ?v=13.2 dan TANPA menaikkan versi cache sw.js
  const caches = makeMockCaches();
  const bucket = await caches.open('kasirmudah-v27');
  await bucket.put('https://kasirmudah.app/kasir.js?v=13.2', makeResponse('console.log("LAMA");', 200));

  let serverBody = 'console.log("BARU-TANPA-NAIK-V");';
  const fetchSeen = [];
  const sw = loadSwSandbox({
    cachesImpl: caches,
    fetchImpl: async (req, opts) => {
      fetchSeen.push({ url: typeof req === 'string' ? req : req.url, cache: opts && opts.cache });
      return makeResponse(serverBody, 200);
    },
  });

  const res = await sw.runFetch('https://kasirmudah.app/kasir.js?v=13.2', { destination: 'script' });
  assert.equal(await res.text(), serverBody, 'Harus langsung menerima isi kasir.js baru walau ?v= sama');
  assert.equal(fetchSeen[0].cache, 'no-store', 'Harus melewati HTTP cache browser');
  await new Promise((r) => setTimeout(r, 20));
  const cachedAfter = await caches.match('https://kasirmudah.app/kasir.js?v=13.2');
  assert.equal(await cachedAfter.text(), serverBody, 'Cache lokal harus tertimpa versi baru untuk pemakaian offline berikutnya');
});

console.log(`HASIL update-strategy: ${passed}/9 lulus`);
