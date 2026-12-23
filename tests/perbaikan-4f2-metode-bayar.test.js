const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function loadFile(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) { return makeStmt(sql, args); },
      async all() {
        const stmt = sqlite.prepare(sql);
        return { success: true, results: stmt.all(...params), meta: { changes: 0 } };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        if (!row) return null;
        return colName !== undefined ? row[colName] : row;
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return {
          success: true,
          results: [],
          meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
        };
      },
    };
  }
  return {
    prepare(sql) { return makeStmt(sql, []); },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA')) out.push(await s.all());
          else out.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) { sqlite.exec(sql); return { success: true }; },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') { try { return JSON.parse(val); } catch (_) { return null; } }
      return val;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) { if (!prefix || k.startsWith(prefix)) keys.push({ name: k }); }
      return { keys };
    },
  };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadFile('schema.sql'));
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password-4f2',
      APP_SECRET: 'test-app-secret-4f2',
      ALLOWED_ORIGINS: 'https://test.local',
    },
  };
}

function setSetting(sqlite, key, value) {
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO settings ("key", value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT("key") DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, typeof value === 'string' ? value : JSON.stringify(value), now);
}

function seedLicense(sqlite, kode, { nama = 'Warung 4F2', pin = '1234' } = {}) {
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, status, created_at, updated_at)
     VALUES (?, ?, ?, 'owner@test.local', ?, 1, '2099-12-31', 'RM 59', 'bulanan', 'aktif', ?, ?)`
  ).run('lic_' + kode, kode, nama, pin, now, now);
}

function seedMenu(sqlite, id, kode, nama, harga) {
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO menus (id, kedai, nama, harga, kategori, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'Makanan', ?, ?)`
  ).run(id, kode, nama, harga, now, now);
}

function seedShopCore(sqlite, kode, negara) {
  seedLicense(sqlite, kode, { nama: 'Warung ' + negara });
  setSetting(sqlite, 'negara_' + kode, { negara });
  if (negara === 'ID') {
    setSetting(sqlite, 'mata_uang_' + kode, { code: 'IDR', symbol: 'Rp', decimals: 0 });
    setSetting(sqlite, 'tz_' + kode, { tz: 'Asia/Jakarta' });
    setSetting(sqlite, 'pajak_' + kode, { aktif: false, persen: 0, label: 'PB1', termasuk: false });
  } else {
    setSetting(sqlite, 'mata_uang_' + kode, { code: 'MYR', symbol: 'RM', decimals: 2 });
    setSetting(sqlite, 'tz_' + kode, { tz: 'Asia/Kuala_Lumpur' });
    setSetting(sqlite, 'pajak_' + kode, { aktif: false, persen: 0, label: 'SST', termasuk: false });
  }
}

let tokSeq = 1;
async function makeSession(env, kode, peran = 'kasir', nama = 'Kasir 4F2') {
  const tok = 'tok_' + kode + '_' + peran + '_' + (tokSeq++);
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
  return tok;
}

async function reqJson(worker, env, method, urlPath, { body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  const res = await worker.fetch(
    new Request('https://test.local' + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} }
  );
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data, text };
}

function makeFakeEl(id = '') {
  return {
    id,
    innerHTML: '',
    innerText: '',
    textContent: '',
    value: '',
    style: {},
    className: '',
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; },
    },
    dataset: {},
    appendChild() {},
    setAttribute() {},
    getAttribute() { return ''; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}

function createKasirSandbox(kode, negara) {
  const store = {
    ['negara_' + kode]: JSON.stringify({ negara }),
    ['mata_uang_' + kode]: JSON.stringify(negara === 'ID' ? { code: 'IDR', symbol: 'Rp', decimals: 0 } : { code: 'MYR', symbol: 'RM', decimals: 2 }),
    ['tz_' + kode]: JSON.stringify({ tz: negara === 'ID' ? 'Asia/Jakarta' : 'Asia/Kuala_Lumpur' }),
    ['pajak_' + kode]: JSON.stringify({ aktif: false, persen: 0, label: negara === 'ID' ? 'PB1' : 'SST', termasuk: false }),
    kode_warung: kode,
  };
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const doc = {
    getElementById: getEl,
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement(tag) { return makeFakeEl(tag); },
    body: makeFakeEl('body'),
    documentElement: makeFakeEl('html'),
  };
  const ctx = {
    window: {
      getKodeWarung: () => kode,
      location: { search: '', pathname: '/kasir.html', href: 'https://test.local/kasir.html' },
      addEventListener() {},
      removeEventListener() {},
      innerWidth: 1280,
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      requestAnimationFrame: (cb) => cb(),
    },
    document: doc,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    navigator: { language: 'ms-MY', onLine: true },
    location: { search: '', pathname: '/kasir.html', href: 'https://test.local/kasir.html' },
    Intl,
    URLSearchParams,
    URL,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Set,
    Map,
    RegExp,
    Error,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' }),
    alert() {},
    confirm: () => true,
    console: { log() {}, warn() {}, error() {} },
  };
  ctx.window.document = doc;
  ctx.window.localStorage = ctx.localStorage;
  ctx.window.navigator = ctx.navigator;
  ctx.window.Intl = Intl;
  ctx.window.T = (k) => k;
  ctx.T = (k) => k;
  vm.createContext(ctx);
  vm.runInContext(loadFile('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  ctx.window.getKodeWarung = () => kode;
  ctx.window.UANG = ctx.window.UANG || ctx.UANG;
  // Stub minimal startup calls in kasir.js
  vm.runInContext(
    loadFile('kasir.js').replace(/\bstartApp\(\);\s*$/, ''),
    ctx,
    { filename: 'kasir.js' }
  );
  // Ensure KODE and minimal db are set cleanly
  vm.runInContext(
    `KODE = ${JSON.stringify(kode)};
     db = { menus: [], mejas: [], stafs: [{ n: 'Budi', p: 'Kasir' }], orders: [] };
     stafKasirDipilih = 'Budi';`,
    ctx
  );
  return { ctx, getEl, els, store };
}

function createMenuTerapkanSandbox(negara) {
  const menuHtml = loadFile('menu.html');
  const m = menuHtml.match(/function terapkanDindingNegaraMenu\(negaraKode\)\{[\s\S]*?\n\}/);
  assert.ok(m, 'Fungsi terapkanDindingNegaraMenu harus ada di menu.html');
  const els = {
    bayarInfoMenu: makeFakeEl('bayarInfoMenu'),
    optKlaimNonTunai: makeFakeEl('optKlaimNonTunai'),
  };
  const ctx = {
    window: {},
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener() {},
      querySelectorAll() { return []; },
    },
    localStorage: {
      _m: {
        kode_warung: 'MENU1',
        negara_MENU1: JSON.stringify({ negara }),
      },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._m, k) ? this._m[k] : null; },
      setItem(k, v) { this._m[k] = String(v); },
      removeItem(k) { delete this._m[k]; },
    },
    navigator: { language: 'ms-MY' },
    location: { search: '', pathname: '/menu.html' },
    TT: (k, fb) => fb || k,
    console,
  };
  ctx.window.document = ctx.document;
  ctx.window.localStorage = ctx.localStorage;
  ctx.window.getKodeWarung = () => 'MENU1';
  vm.createContext(ctx);
  vm.runInContext(loadFile('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  ctx.window.getKodeWarung = () => 'MENU1';
  vm.runInContext(m[0], ctx, { filename: 'menu.html#terapkanDindingNegaraMenu' });
  return { ctx, els };
}

function createBosLaporanSandbox(kode, negara) {
  const bosJs = loadFile('bos.js');
  const fnMatch = bosJs.match(/function teksLaporan\(\)\{[\s\S]*?\nreturn TT\('lap_judul'[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'Fungsi teksLaporan harus ada di bos.js');
  const store = {
    ['negara_' + kode]: JSON.stringify({ negara }),
    ['mata_uang_' + kode]: JSON.stringify(negara === 'ID' ? { code: 'IDR', symbol: 'Rp', decimals: 0 } : { code: 'MYR', symbol: 'RM', decimals: 2 }),
    kode_warung: kode,
  };
  const ctx = {
    window: {
      getKodeWarung: () => kode,
      addEventListener() {},
    },
    document: {
      getElementById() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
    },
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    navigator: { language: 'ms-MY' },
    location: { search: '', pathname: '/bos.html' },
    Intl,
    KODE: kode,
    laporanLabaRugiBos: null,
    laporanArusKasBos: null,
    laporanTerakhir: { omset: 0, order: 0, modal: 0, untung: 0, untungBersih: 0, biaya: 0, tunai: 0, qris: 0, duitnow: 0, transfer: 0, top: '-', tanggal: '2026-12-23', batal: 0, untungMenuText: '' },
    TT: (k, fb) => fb || k,
    FM: (n) => (negara === 'ID' ? 'Rp' + Number(n || 0) : 'RM' + Number(n || 0).toFixed(2)),
    console,
  };
  ctx.window.localStorage = ctx.localStorage;
  ctx.window.document = ctx.document;
  vm.createContext(ctx);
  vm.runInContext(loadFile('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  ctx.window.getKodeWarung = () => kode;
  vm.runInContext(fnMatch[0], ctx, { filename: 'bos.js#teksLaporan' });
  return ctx;
}

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('  PASS:', name);
  }

  console.log('=== Perbaikan 4F2: Dinding Negara Metode Bayar ===');

  // 1. Markup awal HTML netral negara
  await test('Markup awal kasir.html dan menu.html tidak memuat QRIS atau DuitNow', () => {
    const stripToVisibleMarkup = (html) => html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\s(?:id|class|data-[a-z-]+|onclick|onchange|oninput|for|name)="[^"]*"/gi, '');
    const kasirMarkup = stripToVisibleMarkup(loadFile('kasir.html'));
    const menuMarkup = stripToVisibleMarkup(loadFile('menu.html'));
    assert.ok(!/\bQRIS\b/i.test(kasirMarkup), 'kasir.html tidak boleh memuat QRIS statis');
    assert.ok(!/\bDuitNow\b/i.test(kasirMarkup), 'kasir.html tidak boleh memuat DuitNow statis');
    assert.ok(!/\bQRIS\b/i.test(menuMarkup), 'menu.html tidak boleh memuat teks QRIS statis untuk pengguna');
    assert.ok(!/\bDuitNow\b/i.test(menuMarkup), 'menu.html tidak boleh memuat teks DuitNow statis untuk pengguna');
    for (const langFile of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) {
      const src = loadFile(langFile);
      const infoM = src.match(/bayar_info_menu\s*:\s*'([^']*)'/);
      const klaimM = src.match(/klaim_qris\s*:\s*'([^']*)'/);
      assert.ok(infoM && !/QRIS|DuitNow/i.test(infoM[1]), langFile + ' bayar_info_menu harus netral negara');
      assert.ok(klaimM && !/QRIS|DuitNow/i.test(klaimM[1]), langFile + ' klaim_qris harus netral negara');
    }
  });

  // 2. Kasir DOM ID vs MY
  await test('Kasir ID menampilkan QRIS dan TIDAK memiliki DuitNow di DOM (#pilihBayarArea & Campur)', () => {
    const { ctx, getEl } = createKasirSandbox('W_ID', 'ID');
    vm.runInContext(`bayarDipilih = 'DuitNow'; renderKasir();`, ctx);
    const bayarHtml = getEl('pilihBayarArea').innerHTML;
    assert.ok(bayarHtml.includes('QRIS'), 'Kasir ID wajib menampilkan QRIS');
    assert.ok(!/DuitNow/i.test(bayarHtml), 'Kasir ID tidak boleh memiliki DuitNow di DOM');
    const bayarNow = vm.runInContext(`bayarDipilih`, ctx);
    assert.strictEqual(bayarNow, 'Tunai', 'bayarDipilih beda negara harus di-reset ke Tunai');
    const campurHtml = vm.runInContext(`renderCampurBlockHtml('meja', 'Meja 1', 0, [{ metode: 'Tunai', amount: 10000 }], 10000)`, ctx);
    assert.ok(campurHtml.includes('value="QRIS"'), 'Select campur ID wajib memuat QRIS');
    assert.ok(!/DuitNow/i.test(campurHtml), 'Select campur ID tidak boleh memuat DuitNow');
  });

  await test('Kasir MY menampilkan DuitNow dan TIDAK memiliki QRIS di DOM (#pilihBayarArea & Campur)', () => {
    const { ctx, getEl } = createKasirSandbox('W_MY', 'MY');
    vm.runInContext(`bayarDipilih = 'QRIS'; renderKasir();`, ctx);
    const bayarHtml = getEl('pilihBayarArea').innerHTML;
    assert.ok(bayarHtml.includes('DuitNow'), 'Kasir MY wajib menampilkan DuitNow');
    assert.ok(!/QRIS/i.test(bayarHtml), 'Kasir MY tidak boleh memiliki QRIS di DOM');
    const bayarNow = vm.runInContext(`bayarDipilih`, ctx);
    assert.strictEqual(bayarNow, 'Tunai', 'bayarDipilih beda negara harus di-reset ke Tunai');
    const campurHtml = vm.runInContext(`renderCampurBlockHtml('meja', 'Meja 1', 0, [{ metode: 'Tunai', amount: 10 }], 10)`, ctx);
    assert.ok(campurHtml.includes('value="DuitNow"'), 'Select campur MY wajib memuat DuitNow');
    assert.ok(!/QRIS/i.test(campurHtml), 'Select campur MY tidak boleh memuat QRIS');
  });

  // 3. Struk cetak ulang menjaga metode historis
  await test('buatStruk cetak ulang menjaga metode historis lintas negara', () => {
    const idBox = createKasirSandbox('STRUK_ID', 'ID');
    const strukOldMy = vm.runInContext(
      `buatStruk('Meja 1', [{ menu: 'Nasi Goreng', qty: 1, harga: 25000, diskon: 0, total: 25000, bayar: 'DuitNow' }], { subDiskon: 25000, diskonMenu: 0, diskonTambahan: 0, serviceNilai: 0, servicePersen: 0, pajakNilai: 0, pajakPersen: 0, pajakLabel: 'PB1', termasukPajak: false, redeemPotongan: 0, redeemPoin: 0, totalAkhir: 25000, tipeOrder: 'dine_in' }, 25000, 0, 'CETAK ULANG')`,
      idBox.ctx
    );
    assert.ok(strukOldMy.includes('DuitNow'), 'Struk ulang transaksi lama DuitNow di warung ID wajib tetap mencetak DuitNow');

    const myBox = createKasirSandbox('STRUK_MY', 'MY');
    const strukOldId = vm.runInContext(
      `buatStruk('Meja 2', [{ menu: 'Teh Tarik', qty: 1, harga: 5, diskon: 0, total: 5, bayar: 'QRIS' }], { subDiskon: 5, diskonMenu: 0, diskonTambahan: 0, serviceNilai: 0, servicePersen: 0, pajakNilai: 0, pajakPersen: 0, pajakLabel: 'SST', termasukPajak: false, redeemPotongan: 0, redeemPoin: 0, totalAkhir: 5, tipeOrder: 'dine_in' }, 5, 0, 'CETAK ULANG')`,
      myBox.ctx
    );
    assert.ok(strukOldId.includes('QRIS'), 'Struk ulang transaksi lama QRIS di warung MY wajib tetap mencetak QRIS');
  });

  // 4. Menu pelanggan ID vs MY
  await test('Menu pelanggan ID hanya menampilkan QRIS tanpa DuitNow/Billplz/ToyyibPay', () => {
    const { ctx, els } = createMenuTerapkanSandbox('ID');
    ctx.terapkanDindingNegaraMenu('ID');
    assert.ok(els.bayarInfoMenu.textContent.includes('QRIS'), 'Info menu ID wajib memuat QRIS');
    assert.ok(!/DuitNow|Billplz|ToyyibPay/i.test(els.bayarInfoMenu.textContent), 'Info menu ID tidak boleh menyebut DuitNow/provider MY');
    assert.strictEqual(els.optKlaimNonTunai.value, 'Klaim QRIS/Transfer');
    assert.ok(els.optKlaimNonTunai.textContent.includes('QRIS'));
    assert.ok(!/DuitNow|Billplz|ToyyibPay/i.test(els.optKlaimNonTunai.textContent));
  });

  await test('Menu pelanggan MY hanya menampilkan DuitNow tanpa QRIS/Midtrans/Xendit', () => {
    const { ctx, els } = createMenuTerapkanSandbox('MY');
    ctx.terapkanDindingNegaraMenu('MY');
    assert.ok(els.bayarInfoMenu.textContent.includes('DuitNow'), 'Info menu MY wajib memuat DuitNow');
    assert.ok(!/QRIS|Midtrans|Xendit/i.test(els.bayarInfoMenu.textContent), 'Info menu MY tidak boleh menyebut QRIS/provider ID');
    assert.strictEqual(els.optKlaimNonTunai.value, 'Klaim DuitNow/Transfer');
    assert.ok(els.optKlaimNonTunai.textContent.includes('DuitNow'));
    assert.ok(!/QRIS|Midtrans|Xendit/i.test(els.optKlaimNonTunai.textContent));
  });

  // 5. Laporan teks bos.js menjaga metode negara sendiri & menampilkan historis hanya bila > 0
  await test('bos.js teksLaporan memisahkan metode negara dan hanya menampilkan metode historis bila > 0', () => {
    const idCtx = createBosLaporanSandbox('BOS_ID', 'ID');
    idCtx.laporanTerakhir = { ...idCtx.laporanTerakhir, omset: 50000, tunai: 20000, qris: 30000, duitnow: 0, transfer: 0 };
    const tId = idCtx.teksLaporan();
    assert.ok(tId.includes('QRIS:'), 'Laporan ID wajib memuat QRIS');
    assert.ok(!tId.includes('DuitNow:'), 'Laporan ID tidak boleh memuat DuitNow saat 0');
    idCtx.laporanTerakhir.duitnow = 10000;
    assert.ok(idCtx.teksLaporan().includes('DuitNow:'), 'Laporan ID menampilkan DuitNow hanya bila ada data historis > 0');

    const myCtx = createBosLaporanSandbox('BOS_MY', 'MY');
    myCtx.laporanTerakhir = { ...myCtx.laporanTerakhir, omset: 50, tunai: 20, qris: 0, duitnow: 30, transfer: 0 };
    const tMy = myCtx.teksLaporan();
    assert.ok(tMy.includes('DuitNow:'), 'Laporan MY wajib memuat DuitNow');
    assert.ok(!tMy.includes('QRIS:'), 'Laporan MY tidak boleh memuat QRIS saat 0');
    myCtx.laporanTerakhir.qris = 5;
    assert.ok(myCtx.teksLaporan().includes('QRIS:'), 'Laporan MY menampilkan QRIS hanya bila ada data historis > 0');
  });

  // 6. Helper server & breakdown historis
  const pesananMod = await import(pathToFileURL(path.join(ROOT, 'worker/pesanan.mjs')).href);
  const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
  const gatewayMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway.mjs')).href);
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;

  await test('computePaymentBreakdownForOrders menjaga metode historis QRIS & DuitNow apa adanya', () => {
    const bd = pesananMod.computePaymentBreakdownForOrders([
      { status: 'selesai', total: 100, bayar: 'QRIS' },
      { status: 'selesai', total: 50, bayar: 'DuitNow' },
      { status: 'selesai', total: 25, bayar: 'Tunai' },
    ]);
    assert.strictEqual(bd.qris, 100);
    assert.strictEqual(bd.duitnow, 50);
    assert.strictEqual(bd.tunai, 25);
    assert.strictEqual(bd.byMetode.QRIS, 100);
    assert.strictEqual(bd.byMetode.DuitNow, 50);
    assert.strictEqual(tokoMod.getMetodeNonTunaiForNegara('ID'), 'QRIS');
    assert.strictEqual(tokoMod.getMetodeNonTunaiForNegara('MY'), 'DuitNow');
  });

  // 7. Server menolak metode beda negara (400) dan menerima metode negara sendiri
  await test('Server ID menolak DuitNow (400) & menerima QRIS pada create/update/split/pay-mixed', async () => {
    const { sqlite, env } = createEnv();
    seedShopCore(sqlite, 'SRV_ID', 'ID');
    seedMenu(sqlite, 'm_id_1', 'SRV_ID', 'Nasi Uduk', 20000);
    const tok = await makeSession(env, 'SRV_ID', 'kasir', 'Kasir ID');

    // create: reject DuitNow
    const rBadCreate = await reqJson(worker, env, 'POST', '/api/order/create', {
      token: tok,
      body: { kode_warung: 'SRV_ID', meja: 'Meja 1', menu: 'Nasi Uduk', menu_id: 'm_id_1', qty: 2, status: 'baru', bayar: 'DuitNow' },
    });
    assert.strictEqual(rBadCreate.status, 400);
    assert.strictEqual(rBadCreate.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // create: accept QRIS
    const rOkCreate = await reqJson(worker, env, 'POST', '/api/order/create', {
      token: tok,
      body: { kode_warung: 'SRV_ID', meja: 'Meja 1', menu: 'Nasi Uduk', menu_id: 'm_id_1', qty: 2, status: 'baru', bayar: 'QRIS' },
    });
    assert.strictEqual(rOkCreate.status, 200, JSON.stringify(rOkCreate.data));
    const oid = rOkCreate.data.id || (rOkCreate.data.row && rOkCreate.data.row.id);
    assert.ok(oid);

    // update: reject DuitNow
    const rBadUpd = await reqJson(worker, env, 'POST', '/api/order/update', {
      token: tok,
      body: { kode_warung: 'SRV_ID', id: oid, data: { bayar: 'DuitNow' } },
    });
    assert.strictEqual(rBadUpd.status, 400);
    assert.strictEqual(rBadUpd.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // split: reject DuitNow
    const rBadSplit = await reqJson(worker, env, 'POST', '/api/order/split', {
      token: tok,
      body: { kode_warung: 'SRV_ID', id: oid, qtyBayar: 1, bayar: 'DuitNow' },
    });
    assert.strictEqual(rBadSplit.status, 400);
    assert.strictEqual(rBadSplit.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // pay-mixed: reject DuitNow part
    const rBadMix = await reqJson(worker, env, 'POST', '/api/order/pay-mixed', {
      token: tok,
      body: {
        kode_warung: 'SRV_ID',
        items: [{ id: oid }],
        payment_parts: [{ metode: 'Tunai', amount: 20000 }, { metode: 'DuitNow', amount: 20000 }],
      },
    });
    assert.strictEqual(rBadMix.status, 400);
    assert.strictEqual(rBadMix.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // pay-mixed: accept Tunai + QRIS
    const rOkMix = await reqJson(worker, env, 'POST', '/api/order/pay-mixed', {
      token: tok,
      body: {
        kode_warung: 'SRV_ID',
        items: [{ id: oid }],
        payment_parts: [{ metode: 'Tunai', amount: 20000 }, { metode: 'QRIS', amount: 20000 }],
      },
    });
    assert.strictEqual(rOkMix.status, 200, JSON.stringify(rOkMix.data));
  });

  await test('Server MY menolak QRIS (400) & menerima DuitNow pada create/update/split/pay-mixed', async () => {
    const { sqlite, env } = createEnv();
    seedShopCore(sqlite, 'SRV_MY', 'MY');
    seedMenu(sqlite, 'm_my_1', 'SRV_MY', 'Nasi Lemak', 10);
    const tok = await makeSession(env, 'SRV_MY', 'kasir', 'Kasir MY');

    // create: reject QRIS
    const rBadCreate = await reqJson(worker, env, 'POST', '/api/order/create', {
      token: tok,
      body: { kode_warung: 'SRV_MY', meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'm_my_1', qty: 2, status: 'baru', bayar: 'QRIS' },
    });
    assert.strictEqual(rBadCreate.status, 400);
    assert.strictEqual(rBadCreate.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // create: accept DuitNow
    const rOkCreate = await reqJson(worker, env, 'POST', '/api/order/create', {
      token: tok,
      body: { kode_warung: 'SRV_MY', meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'm_my_1', qty: 2, status: 'baru', bayar: 'DuitNow' },
    });
    assert.strictEqual(rOkCreate.status, 200, JSON.stringify(rOkCreate.data));
    const oid = rOkCreate.data.id || (rOkCreate.data.row && rOkCreate.data.row.id);
    assert.ok(oid);

    // update: reject QRIS
    const rBadUpd = await reqJson(worker, env, 'POST', '/api/order/update', {
      token: tok,
      body: { kode_warung: 'SRV_MY', id: oid, data: { bayar: 'QRIS' } },
    });
    assert.strictEqual(rBadUpd.status, 400);
    assert.strictEqual(rBadUpd.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // split: reject QRIS
    const rBadSplit = await reqJson(worker, env, 'POST', '/api/order/split', {
      token: tok,
      body: { kode_warung: 'SRV_MY', id: oid, qtyBayar: 1, bayar: 'QRIS' },
    });
    assert.strictEqual(rBadSplit.status, 400);
    assert.strictEqual(rBadSplit.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // pay-mixed: reject QRIS part
    const rBadMix = await reqJson(worker, env, 'POST', '/api/order/pay-mixed', {
      token: tok,
      body: {
        kode_warung: 'SRV_MY',
        items: [{ id: oid }],
        payment_parts: [{ metode: 'Tunai', amount: 10 }, { metode: 'QRIS', amount: 10 }],
      },
    });
    assert.strictEqual(rBadMix.status, 400);
    assert.strictEqual(rBadMix.data.code, 'METODE_BAYAR_NEGARA_MISMATCH');

    // pay-mixed: accept Tunai + DuitNow
    const rOkMix = await reqJson(worker, env, 'POST', '/api/order/pay-mixed', {
      token: tok,
      body: {
        kode_warung: 'SRV_MY',
        items: [{ id: oid }],
        payment_parts: [{ metode: 'Tunai', amount: 10 }, { metode: 'DuitNow', amount: 10 }],
      },
    });
    assert.strictEqual(rOkMix.status, 200, JSON.stringify(rOkMix.data));
  });

  // 8. Gateway publik & createDynamicPayment menolak provider beda negara
  await test('Gateway menyembunyikan dan menolak provider beda negara (400 GATEWAY_NEGARA_MISMATCH)', async () => {
    const { sqlite, env } = createEnv();
    seedShopCore(sqlite, 'GW_ID', 'ID');
    seedShopCore(sqlite, 'GW_MY', 'MY');
    const now = new Date().toISOString();
    // Stale cross-country active gateway configs
    sqlite.prepare(
      `INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at)
       VALUES ('pgc_id', 'GW_ID', 1, 'billplz', 'sandbox', 'enc_dummy_key', '', '', ?)`
    ).run(now);
    sqlite.prepare(
      `INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at)
       VALUES ('pgc_my', 'GW_MY', 1, 'midtrans', 'sandbox', 'enc_dummy_key', '', '', ?)`
    ).run(now);
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, harga, total, status, created_at)
       VALUES ('o_gw_id', 'GW_ID', 'Meja 1', 'Nasi', 1, 10000, 10000, 'tunggu', ?)`
    ).run(now);
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, harga, total, status, created_at)
       VALUES ('o_gw_my', 'GW_MY', 'Meja 1', 'Laksa', 1, 10, 10, 'tunggu', ?)`
    ).run(now);
    const mtId = await gatewayMod.attachOrderToMejaSession(env, { kedai: 'GW_ID', meja: 'Meja 1', orderId: 'o_gw_id' });
    const mtMy = await gatewayMod.attachOrderToMejaSession(env, { kedai: 'GW_MY', meja: 'Meja 1', orderId: 'o_gw_my' });

    const stId = await gatewayMod.getGatewayStatusPublic(env, 'GW_ID');
    assert.strictEqual(stId.cara_a_aktif, false, 'Provider MY tidak boleh aktif/terbuka di warung ID');
    assert.strictEqual(stId.negara, 'ID');
    assert.ok(!/billplz|toyyibpay/i.test(JSON.stringify(stId)), 'Status publik ID tidak boleh menyebut provider MY');

    const stMy = await gatewayMod.getGatewayStatusPublic(env, 'GW_MY');
    assert.strictEqual(stMy.cara_a_aktif, false, 'Provider ID tidak boleh aktif/terbuka di warung MY');
    assert.strictEqual(stMy.negara, 'MY');
    assert.ok(!/midtrans|xendit/i.test(JSON.stringify(stMy)), 'Status publik MY tidak boleh menyebut provider ID');

    const payId = await gatewayMod.createDynamicPayment(env, {
      kedai: 'GW_ID',
      meja: 'Meja 1',
      orderIds: ['o_gw_id'],
      mejaToken: mtId,
    });
    assert.strictEqual(payId.ok, false);
    assert.strictEqual(payId.status, 400);
    assert.strictEqual(payId.code, 'GATEWAY_NEGARA_MISMATCH');

    const payMy = await gatewayMod.createDynamicPayment(env, {
      kedai: 'GW_MY',
      meja: 'Meja 1',
      orderIds: ['o_gw_my'],
      mejaToken: mtMy,
    });
    assert.strictEqual(payMy.ok, false);
    assert.strictEqual(payMy.status, 400);
    assert.strictEqual(payMy.code, 'GATEWAY_NEGARA_MISMATCH');
  });

  console.log(`\nSemua ${passed} tes perbaikan-4f2-metode-bayar LULUS!`);
}

run().catch((err) => {
  console.error('GAGAL:', err);
  process.exit(1);
});
