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

function makeMemoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    _map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => { m.clear(); },
  };
}

function getStaticScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const sm = m[1].match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (sm) out.push(sm[1]);
  }
  return out;
}

function extractLastInlineScript(html) {
  const matches = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const inline = matches.filter((m) => !/\ssrc=/i.test(m[1] || ''));
  assert.ok(inline.length >= 1, 'menu.html wajib punya inline <script>');
  return inline[inline.length - 1][2];
}

function makeFakeEl(id, initialDisplay = '') {
  const classes = new Set();
  const children = [];
  return {
    id,
    tagName: 'DIV',
    value: '',
    innerText: '',
    textContent: '',
    innerHTML: '',
    placeholder: '',
    title: '',
    disabled: false,
    src: '',
    style: { display: initialDisplay },
    children,
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); },
    },
    setAttribute() {},
    getAttribute() { return ''; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild(c) { children.push(c); return c; },
    removeChild(c) {
      const idx = children.indexOf(c);
      if (idx >= 0) children.splice(idx, 1);
    },
    addEventListener() {},
    removeEventListener() {},
    scrollIntoView() {},
  };
}

function loadDeferredBahasaBoot({
  kode = 'KM-TEST-01',
  initialStorage = {},
  negaraFetchImpl,
}) {
  const ls = makeMemoryStorage(initialStorage);
  const loadedScripts = [];
  const fetchCalls = [];
  let sandbox;

  const head = {
    appendChild(el) {
      loadedScripts.push(String(el.src));
      const fname = String(el.src).split('?')[0];
      setTimeout(() => {
        vm.runInContext(read(fname), sandbox, { filename: fname });
        if (el.onload) el.onload();
      }, 0);
    },
  };

  const doc = {
    readyState: 'complete',
    documentElement: { lang: 'ms' },
    head,
    body: { appendChild() {} },
    createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, parentNode: null }),
    getElementById: () => null,
    addEventListener() {},
    querySelectorAll: () => [],
  };

  const ctx = {
    URL, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON, Error,
    Intl, console, setTimeout, clearTimeout,
    localStorage: ls,
    navigator: { onLine: true },
    location: { search: kode ? `?kode=${encodeURIComponent(kode)}` : '', pathname: '/menu.html' },
    document: doc,
    KM_IS_KATALOG_PAGE: true,
    KM_DEFER_BAHASA_BOOT: true,
    getKodeWarung: () => kode,
    fetch: async (url, init) => {
      fetchCalls.push({ url: String(url), body: init && init.body ? JSON.parse(init.body) : {} });
      return negaraFetchImpl(url, init);
    },
  };
  ctx.window = ctx;
  sandbox = vm.createContext(ctx);

  vm.runInContext(read('bahasa-core.js'), sandbox, { filename: 'bahasa-core.js' });
  return { sandbox, ls, loadedScripts, fetchCalls, doc };
}

function makeDeferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function loadFullMenuBoot({
  kode = 'KM-MENU-01',
  meja = 'Meja 1',
  lock = true,
  initialStorage = {},
  fetchHandler,
  useIdleCallback = true,
}) {
  const menuHtml = read('menu.html');
  const scriptSrc = extractLastInlineScript(menuHtml);
  const ls = makeMemoryStorage(initialStorage);
  const els = new Map();
  const getEl = (id) => {
    if (id === 'pilihBahasa' || id === 'pilihMataUang') return null;
    if (!els.has(id)) {
      const initDisp = (id === 'lockGembok' || id === 'isiMenu') ? 'none' : '';
      els.set(id, makeFakeEl(id, initDisp));
    }
    return els.get(id);
  };
  // Pre-seed skeleton visible
  getEl('menuSkeleton').style.display = '';
  const appendedScripts = [];
  const idleCallbacks = [];
  const timeouts = [];
  const timers = [];

  const doc = {
    visibilityState: 'visible',
    readyState: 'complete',
    documentElement: { lang: 'ms' },
    head: { appendChild(el) { appendedScripts.push(el); return el; }, removeChild() {} },
    body: { appendChild(el) { appendedScripts.push(el); return el; }, removeChild() {} },
    getElementById: getEl,
    querySelectorAll: () => [],
    createElement: (tag) => ({ tagName: tag.toUpperCase(), src: '', async: false, style: {}, setAttribute() {}, addEventListener() {}, appendChild() {}, parentNode: null }),
    addEventListener() {},
    removeEventListener() {},
  };

  let sandbox;
  const ctx = {
    URL, URLSearchParams, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON, Error,
    Intl, console, parseInt, parseFloat, isFinite, isNaN, encodeURIComponent,
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    clearTimeout: () => {},
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearInterval: () => {},
    alert: () => {},
    confirm: () => true,
    localStorage: ls,
    sessionStorage: ls,
    navigator: { onLine: true },
    location: {
      search: `?kode=${encodeURIComponent(kode)}${meja ? '&meja=' + encodeURIComponent(meja) : ''}${lock ? '&lock=1' : ''}`,
      href: `https://kasirmudah.app/menu.html?kode=${encodeURIComponent(kode)}`,
      pathname: '/menu.html',
      origin: 'https://kasirmudah.app',
    },
    document: doc,
    KM_IS_KATALOG_PAGE: true,
    KM_DEFER_BAHASA_BOOT: true,
    fetch: async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : {};
      return fetchHandler(String(url), body, init || {});
    },
  };
  if (useIdleCallback) {
    ctx.requestIdleCallback = (fn, opts) => { idleCallbacks.push({ fn, opts }); return idleCallbacks.length; };
  }
  ctx.window = ctx;
  sandbox = vm.createContext(ctx);

  // Load real license.js & bahasa-core.js (with synchronous script injection for lang-*.js in test)
  doc.head.appendChild = (el) => {
    appendedScripts.push(el);
    const src = String(el.src || '');
    if (/^lang-(ms|id|en)\.js(\?|$)/.test(src)) {
      const fname = src.split('?')[0];
      Promise.resolve().then(() => {
        vm.runInContext(read(fname), sandbox, { filename: fname });
        if (el.onload) el.onload();
      });
    }
    return el;
  };

  vm.runInContext(read('license.js'), sandbox, { filename: 'license.js' });
  vm.runInContext(read('bahasa-core.js'), sandbox, { filename: 'bahasa-core.js' });
  vm.runInContext(scriptSrc, sandbox, { filename: 'menu.html.inline.js' });

  const flush = async (n = 12) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
  };

  return { sandbox, ls, els, getEl, appendedScripts, idleCallbacks, timeouts, flush };
}

await test('1. Warung ID/MY baru dan pilihan manual hanya mengunduh SATU kamus yang tepat', async () => {
  // A. Pelanggan baru warung ID (localStorage kosong) -> hanya lang-id.js
  const idBoot = loadDeferredBahasaBoot({
    kode: 'KM-JKT-01',
    initialStorage: {},
    negaraFetchImpl: async () => ({ ok: true, json: async () => ({ ok: true, negara: 'ID' }) }),
  });
  await idBoot.sandbox.kmBahasaReady;
  assert.deepEqual(idBoot.loadedScripts, ['lang-id.js?v=13.6'], 'Warung ID baru hanya boleh unduh lang-id.js sekali');
  assert.equal(idBoot.sandbox.getBahasa(), 'id');
  assert.equal(idBoot.fetchCalls.length, 1);
  assert.equal(idBoot.fetchCalls[0].url, '/api/negara/get');

  // B. Pelanggan baru warung MY (localStorage kosong) -> hanya lang-ms.js
  const myBoot = loadDeferredBahasaBoot({
    kode: 'KM-KL-01',
    initialStorage: {},
    negaraFetchImpl: async () => ({ ok: true, json: async () => ({ ok: true, negara: 'MY' }) }),
  });
  await myBoot.sandbox.kmBahasaReady;
  assert.deepEqual(myBoot.loadedScripts, ['lang-ms.js?v=13.6'], 'Warung MY baru hanya boleh unduh lang-ms.js sekali');
  assert.equal(myBoot.sandbox.getBahasa(), 'ms');

  // C. Pelanggan dengan pilihan manual EN di warung ID -> hanya lang-en.js tanpa menunggu /api/negara/get
  const manBoot = loadDeferredBahasaBoot({
    kode: 'KM-JKT-01',
    initialStorage: { bahasa_manual: '1', bahasa_hp: 'en' },
    negaraFetchImpl: async () => { throw new Error('Tidak boleh memanggil /api/negara/get sebelum muat kamus manual'); },
  });
  await manBoot.sandbox.kmBahasaReady;
  assert.deepEqual(manBoot.loadedScripts, ['lang-en.js?v=13.6'], 'Pilihan manual EN hanya boleh unduh lang-en.js sekali');
  assert.equal(manBoot.sandbox.getBahasa(), 'en');
  assert.equal(manBoot.fetchCalls.length, 0);

  // D. Bila /api/negara/get gagal -> fallback ke cache negara_<KODE> / ms, tidak pernah menggantung kosong
  const failWithCache = loadDeferredBahasaBoot({
    kode: 'KM-JKT-02',
    initialStorage: { negara_KM_DUMMY: 'ID', 'negara_KM-JKT-02': JSON.stringify({ negara: 'ID' }) },
    negaraFetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ ok: false }) }),
  });
  await failWithCache.sandbox.kmBahasaReady;
  assert.deepEqual(failWithCache.loadedScripts, ['lang-id.js?v=13.6'], 'Saat /api/negara/get gagal dengan cache ID, pakai lang-id.js');

  const failNoCache = loadDeferredBahasaBoot({
    kode: 'KM-BARU-99',
    initialStorage: {},
    negaraFetchImpl: async () => { throw new Error('Network down'); },
  });
  await failNoCache.sandbox.kmBahasaReady;
  assert.deepEqual(failNoCache.loadedScripts, ['lang-ms.js?v=13.6'], 'Saat /api/negara/get gagal tanpa cache, fallback aman ke lang-ms.js');
});

await test('2. API boot independen jalan paralel, renderMenu menunggu mata uang/pajak/varian agar harga pertama benar', async () => {
  const gates = {
    mata_uang: makeDeferred(),
    pajak: makeDeferred(),
    menu_opsi: makeDeferred(),
    menus: makeDeferred(),
    mejas: makeDeferred(),
    pengaturan: makeDeferred(),
    katalog_extra: makeDeferred(),
    caraA: makeDeferred(),
    loyalty: makeDeferred(),
  };
  const started = [];
  const callKey = (url, body) => {
    if (url === '/api/setting/get') return body.keyPrefix;
    if (url === '/api/menu/list') return 'menus';
    if (url === '/api/meja/list') return 'mejas';
    if (url === '/api/pengaturan/get') return 'pengaturan';
    if (url === '/api/gateway/config/status-public') return 'caraA';
    if (url === '/api/loyalty/status-public') return 'loyalty';
    return url;
  };

  const env = loadFullMenuBoot({
    kode: 'KM-ID-PAR',
    fetchHandler: async (url, body) => {
      if (url === '/api/license/check') {
        return { ok: true, status: 200, json: async () => ({ ok: true, lisensi: { kode_warung: 'KM-ID-PAR', aktif: true, katalog: 1, tier: 'RM 99', sampai_tanggal: '2099-12-31' } }) };
      }
      if (url === '/api/negara/get') {
        return { ok: true, status: 200, json: async () => ({ ok: true, negara: 'ID' }) };
      }
      const key = callKey(url, body);
      started.push(key);
      if (gates[key]) return gates[key].promise;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });

  await env.flush(10);

  // Semua 9 panggilan independen harus SUDAH dimulai bersamaan (paralel), bukan serial!
  for (const k of ['mata_uang', 'pajak', 'menu_opsi', 'menus', 'mejas', 'pengaturan', 'katalog_extra', 'caraA', 'loyalty']) {
    assert.ok(started.includes(k), `API independen "${k}" harus dipanggil paralel saat boot, bukan menunggu API lain (started=${JSON.stringify(started)})`);
  }

  // Sebelum mata_uang/pajak/menu_opsi selesai, menu belum boleh tampil & skeleton masih terlihat
  assert.equal(env.getEl('isiMenu').style.display, 'none', 'isiMenu tidak boleh tampil sebelum data harga/pajak/varian siap');
  assert.notEqual(env.getEl('menuSkeleton').style.display, 'none', 'menuSkeleton harus tetap tampil saat menunggu Wave 2');

  // Resolusi menus, mejas, pengaturan, katalog_extra, caraA, loyalty duluan; mata_uang/pajak/menu_opsi belum
  const okJson = (obj) => ({ ok: true, status: 200, json: async () => obj });
  gates.menus.resolve(okJson({ ok: true, versi_menu: 2, rows: [{ id: 'm1', nama: 'Nasi Goreng', harga: 25000, dapur: 'Dapur', diskon: 0 }] }));
  gates.mejas.resolve(okJson({ ok: true, rows: [{ id: 'mj1', nama: 'Meja 1' }] }));
  gates.pengaturan.resolve(okJson({ ok: true, row: { nama_warung: 'Warung Maju', status_buka: 'Buka' } }));
  gates.katalog_extra.resolve(okJson({ ok: true, data: { selfOrder: true } }));
  gates.caraA.resolve(okJson({ ok: true, cara_a_aktif: false, negara: 'ID' }));
  gates.loyalty.resolve(okJson({ ok: true, aktif: false }));
  await env.flush(8);

  // Masih menunggu mata_uang/pajak/menu_opsi -> belum boleh render harga salah
  assert.equal(env.getEl('isiMenu').style.display, 'none', 'renderMenu wajib menunggu syncMataUang, syncPajak, dan syncMenuVarian');

  // Sekarang selesaikan mata_uang, pajak, dan menu_opsi
  gates.mata_uang.resolve(okJson({ ok: true, data: { simbol: 'Rp', sen: '0' } }));
  gates.pajak.resolve(okJson({ ok: true, data: { mode: 'id', pajakPersen: 10, servicePersen: 0, termasukPajak: false } }));
  gates.menu_opsi.resolve(okJson({ ok: true, data: { m1: [{ id: 'v_pedas', nama: 'Pedas', tambah: 2000 }] } }));
  await env.flush(15);

  // Sesudah semua selesai: skeleton hilang, isiMenu tampil, harga pertama sudah format Rupiah Rp25.000 & varian terdeteksi
  assert.equal(env.getEl('menuSkeleton').style.display, 'none', 'Skeleton wajib hilang sesudah menu tampil');
  assert.equal(env.getEl('isiMenu').style.display, 'block', 'isiMenu wajib tampil sesudah Wave 2 selesai');
  const gridHtml = env.getEl('gridMenu').innerHTML;
  assert.ok(gridHtml.includes('Rp25.000'), `Harga pertama harus sudah format Rp25.000 tanpa kedip, dapat: ${gridHtml}`);
  assert.ok(gridHtml.includes('1 opt'), `Varian menu harus sudah terbaca pada render pertama, dapat: ${gridHtml}`);
  assert.equal(env.sandbox.KURS_RM_RP, 3000, 'Fondasi KURS_RM_RP = 3000 tidak boleh berubah');
  assert.equal(env.sandbox.getPajakConfig('KM-ID-PAR').pajakPersen, 10);
});

await test('3. Warung terkunci tetap menampilkan #lockGembok, skeleton hilang, menu tidak tampil & tidak fetch menus', async () => {
  const calledUrls = [];
  const env = loadFullMenuBoot({
    kode: 'KM-LOCK-01',
    fetchHandler: async (url) => {
      calledUrls.push(url);
      if (url === '/api/license/check') {
        return { ok: true, status: 200, json: async () => ({ ok: true, lisensi: { kode_warung: 'KM-LOCK-01', aktif: true, katalog: 0, tier: 'RM 29', sampai_tanggal: '2099-12-31' } }) };
      }
      if (url === '/api/negara/get') {
        return { ok: true, status: 200, json: async () => ({ ok: true, negara: 'MY' }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  await env.flush(15);

  assert.equal(env.getEl('menuSkeleton').style.display, 'none', 'Skeleton wajib hilang saat #lockGembok tampil');
  assert.equal(env.getEl('lockGembok').style.display, 'block', '#lockGembok wajib tampil untuk warung terkunci');
  assert.equal(env.getEl('isiMenu').style.display, 'none', '#isiMenu tidak boleh tampil untuk warung terkunci');
  assert.ok(!calledUrls.includes('/api/menu/list'), 'Warung terkunci tidak boleh mengunduh /api/menu/list');
});

await test('4. Skeleton ada di HTML awal tanpa teks negara/bahasa terkunci dan hilang sesudah menu tampil', async () => {
  const html = read('menu.html');
  assert.ok(html.includes('id="menuSkeleton"'), 'menu.html wajib memiliki #menuSkeleton di HTML awal');
  assert.ok(!/id="menuSkeleton"[^>]*display\s*:\s*none/i.test(html), '#menuSkeleton harus terlihat di HTML awal');
  assert.ok(/id="isiMenu"[^>]*display\s*:\s*none/i.test(html), '#isiMenu harus tersembunyi sampai siap');
  const skelBlock = (html.match(/<div id="menuSkeleton"[\s\S]*?<div id="lockGembok"/) || [''])[0];
  assert.ok(!/QRIS|DuitNow/i.test(skelBlock), 'Skeleton tidak boleh memuat teks negara QRIS/DuitNow');
});

await test('5. update.js tidak ada di boot awal menu.html, dimuat saat idle sesudah menu tampil, __kmPageBusy tetap jalan', async () => {
  const html = read('menu.html');
  const staticScripts = getStaticScripts(html);
  assert.ok(!staticScripts.some((s) => /^update\.js(\?|$)/.test(s)), 'update.js tidak boleh dimuat statis saat boot menu.html');

  const env = loadFullMenuBoot({
    kode: 'KM-IDLE-01',
    useIdleCallback: true,
    fetchHandler: async (url) => {
      if (url === '/api/license/check') {
        return { ok: true, status: 200, json: async () => ({ ok: true, lisensi: { kode_warung: 'KM-IDLE-01', aktif: true, katalog: 1, tier: 'RM 99', sampai_tanggal: '2099-12-31' } }) };
      }
      if (url === '/api/negara/get') {
        return { ok: true, status: 200, json: async () => ({ ok: true, negara: 'MY' }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
    },
  });
  await env.flush(15);

  const injectedBeforeIdle = env.appendedScripts.map((s) => s.src);
  assert.ok(!injectedBeforeIdle.some((s) => s.startsWith('update.js')), 'update.js belum boleh disuntik sebelum callback idle');
  assert.equal(env.idleCallbacks.length, 1, 'requestIdleCallback wajib dijadwalkan sesudah menu tampil');

  // Jalankan callback idle -> update.js?v=1 disuntikkan
  env.idleCallbacks[0].fn();
  const injectedAfterIdle = env.appendedScripts.map((s) => s.src);
  assert.ok(injectedAfterIdle.includes('update.js?v=1'), 'update.js?v=1 wajib dimuat saat idle');

  // __kmPageBusy harus mendeteksi keranjang kosong vs berisi
  assert.equal(env.sandbox.__kmPageBusy().busy, false);
  vm.runInContext(`qrCart.push({ menuId: 'm1', nama: 'Teh', qty: 1, harga: 5 });`, env.sandbox);
  assert.equal(env.sandbox.__kmPageBusy().busy, true);
  assert.equal(env.sandbox.__kmPageBusy().reason, 'keranjang_menu_berisi');
});

await test('6. Lima kunci kamus baru tersedia di lang-ms, lang-id, dan lang-en tanpa teks negara', async () => {
  const keys = [
    'qr_gagal_muat',
    'memuat_qr',
    'bayar_info_menu_dyn_pre',
    'klaim_qris_dyn_pre',
    'cek_pelayan_short',
  ];
  for (const lang of ['ms', 'id', 'en']) {
    const obj = {};
    const ctx = { window: obj };
    obj.registerBahasa = (l, dict) => { obj[l] = dict; };
    vm.runInNewContext(read(`lang-${lang}.js`), ctx, { filename: `lang-${lang}.js` });
    const dict = obj[lang];
    assert.ok(dict, `lang-${lang}.js wajib mendaftarkan kamus`);
    for (const k of keys) {
      assert.equal(typeof dict[k], 'string', `lang-${lang}.js wajib memiliki kunci ${k}`);
      assert.ok(dict[k].trim().length > 0, `lang-${lang}.js kunci ${k} tidak boleh kosong`);
      assert.ok(!/\b(QRIS|DuitNow)\b/i.test(dict[k]), `lang-${lang}.js kunci ${k} wajib netral negara`);
    }
  }
});

console.log(`HASIL paket-menu1-muat: ${passed}/6 lulus`);
