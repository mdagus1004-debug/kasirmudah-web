import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { getQuotaForTier } from '../worker/lisensi.mjs';
import { buildNewShopSettingsEntries, normalizeTampilkanPelayan, resolveTampilkanPelayan } from '../worker/toko.mjs';
import { addDaysYmd, DEFAULT_SHOP_TIMEZONE, formatYmdInTz } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeSqliteD1(sqlite) {
  const norm = (v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v));
  const plain = (r) => (r && typeof r === 'object' ? { ...r } : null);
  return {
    prepare(sql) {
      const bound = (args) => {
        const params = args.map(norm);
        return {
          _execSync() {
            const stmt = sqlite.prepare(sql);
            if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
              return { results: stmt.all(...params).map(plain), success: true, meta: { changes: 0 } };
            }
            const info = stmt.run(...params);
            return { results: [], success: true, meta: { changes: Number(info?.changes) || 0, last_row_id: Number(info?.lastInsertRowid) || 0 } };
          },
          async all() {
            return { results: sqlite.prepare(sql).all(...params).map(plain), success: true, meta: { changes: 0 } };
          },
          async first() {
            return plain(sqlite.prepare(sql).get(...params));
          },
          async run() {
            const info = sqlite.prepare(sql).run(...params);
            return { success: true, meta: { changes: Number(info?.changes) || 0, last_row_id: Number(info?.lastInsertRowid) || 0 } };
          },
        };
      };
      return {
        bind(...args) { return bound(args); },
        all() { return bound([]).all(); },
        first() { return bound([]).first(); },
        run() { return bound([]).run(); },
      };
    },
    async batch(stmts) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out = [];
        for (const s of stmts) out.push(s._execSync());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw e;
      }
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      const v = map.get(k);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password',
      ASSETS: {
        async fetch() {
          return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        },
      },
    },
  };
}

async function seedShop(env, kode, opts = {}) {
  const tier = opts.tier || 'RM 99';
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const activeUntil = opts.sampai_tanggal || addDaysYmd(today, 30);
  const pinBosHash = await hashPin(opts.pinBos || '1234');
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    kode.toLowerCase() + '@test.local',
    pinBosHash,
    1,
    activeUntil,
    tier,
    'bulanan',
    opts.paket || 'PRO',
    q.max_kasir,
    q.max_pelayan,
    q.max_dapur,
    q.max_staf_dapur,
    q.max_meja,
    q.max_menu,
    opts.max_kiosk || 0,
    1,
    'aktif',
    '',
    '{}',
    opts.negara || 'ID',
    opts.mata_uang || 'Rp',
    now,
    now
  ).run();

  const pinStafHash = await hashPin('2222');
  await env.DB.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('staf_pel_' + kode, kode, 'Budi', 'Pelayan', pinStafHash, '', now, now).run();

  const pinKasirHash = await hashPin('3333');
  await env.DB.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('staf_kas_' + kode, kode, 'Siti', 'Kasir', pinKasirHash, '', now, now).run();

  await env.DB.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, modal_snapshot, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('ord_hist_' + kode, kode, 'Meja 1', 'Nasi Goreng', 'm1', 1, 'selesai', '25000', '25000', 25000, 0, 'Budi', 'Siti', 'Tunai', '', 10000, 'IDR', now, now).run();
}

async function reqJson(env, pathname, body = {}, headers = {}) {
  const req = new Request('https://test.local' + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function loginPin(env, kode, peran, pin) {
  const r = await reqJson(env, '/api/auth/login-pin', { kode_warung: kode, peran, pin });
  assert.equal(r.status, 200, 'login failed for ' + peran + ': ' + JSON.stringify(r.data));
  return r.data.token;
}

function makeFakeEl(id = '', initialClasses = []) {
  const set = new Set(initialClasses);
  return {
    id,
    value: '',
    textContent: '',
    innerText: '',
    innerHTML: '',
    checked: false,
    disabled: false,
    style: {},
    options: [],
    classList: {
      add(...cls) { cls.forEach((c) => set.add(c)); },
      remove(...cls) { cls.forEach((c) => set.delete(c)); },
      contains(c) { return set.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return !!force;
      },
    },
    setAttribute() {},
    getAttribute() { return ''; },
    scrollIntoView() {},
  };
}

function createPelayanVm(opts = {}) {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) {
      const initCls = id === 'cardStatusOrderPelayan'
        ? ['pelayan-m-hidden', 'pelayan-d-hidden']
        : (id === 'pelayanDisembunyikanGate' || id === 'bannerModeLayanDiriPelayan' || id === 'cardPanggilPelayan' || id === 'cardPendingQr' || id === 'pelayanContent' ? ['hidden'] : []);
      elements.set(id, makeFakeEl(id, initCls));
    }
    return elements.get(id);
  };
  const pelayanSrc = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');
  const lang = opts.lang || 'id';
  const ls = new Map([
    ['bahasa_hp', lang],
    ['km_kode_warung', 'KM-TEST-T3'],
    ['km_sesi_pelayan_KM-TEST-T3', '1'],
    ['km_token_pelayan_KM-TEST-T3', 'tok_pel'],
  ]);
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Promise,
    URLSearchParams,
    Intl,
    navigator: { onLine: true },
    location: { search: '', href: '' },
    sessionStorage: { clear() {}, getItem() { return null; }, setItem() {} },
    localStorage: {
      getItem: (k) => ls.has(k) ? ls.get(k) : null,
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    document: {
      getElementById: (id) => getEl(id),
      querySelectorAll: () => [],
      getElementsByName: () => [],
      createElement: () => makeFakeEl(),
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
    addEventListener: () => {},
    T: (k) => k,
    alert: () => {},
    confirm: () => true,
  };
  sandbox.window = sandbox;
  sandbox.window.getKodeWarung = () => 'KM-TEST-T3';
  sandbox.window.getBahasa = () => lang;
  sandbox.window.kmGetShopToken = () => 'tok_pel';
  sandbox.window.isHematWritesAktif = () => false;
  sandbox.window.kmApiPost = async (pathname, body) => {
    if (pathname === '/api/setting/get' && body.keyPrefix === 'tampilkan_pelayan') {
      return { ok: true, tampilkan_pelayan: opts.tampilkan_pelayan !== false, data: { tampilkan_pelayan: opts.tampilkan_pelayan !== false } };
    }
    if (pathname === '/api/setting/get' && body.keyPrefix === 'mode_restoran') {
      return { ok: true, data: { mode_restoran: opts.mode_restoran || 'tidak_layan_diri' } };
    }
    if (pathname === '/api/setting/get' && body.keyPrefix === 'panggil_pelayan') {
      return { ok: true, data: { calls: opts.calls || [] } };
    }
    return { ok: true, rows: [] };
  };
  // Prevent auto-boot from firing real calls during unit DOM checks
  const patchedSrc = pelayanSrc.replace("if(!KODE){ location.href = 'masuk.html'; }", 'if(false){ location.href = "masuk.html"; }');
  vm.runInNewContext(patchedSrc, sandbox, { filename: 'pelayan.js' });
  return { sandbox, getEl, elements };
}

function createBosVm(opts = {}) {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) {
      elements.set(id, makeFakeEl(id, id === 'konfirmModeRestoranPelayanWarnWrap' ? ['hidden'] : []));
    }
    return elements.get(id);
  };
  const bosSrc = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  const lang = opts.lang || 'id';
  const fetchCalls = [];
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Promise,
    URLSearchParams,
    Intl,
    navigator: { onLine: true },
    location: { search: '', origin: 'https://test.local', pathname: '/bos.html', href: '' },
    localStorage: {
      getItem: (k) => (k === 'bahasa_hp' ? lang : (k === 'km_device_id' ? 'dev_test' : null)),
      setItem: () => {},
      removeItem: () => {},
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    document: {
      getElementById: (id) => getEl(id),
      getElementsByName: () => [],
      querySelectorAll: () => [],
      createElement: () => makeFakeEl(),
      head: { appendChild: () => {} },
    },
    fetch: async (url, init = {}) => {
      const body = init && init.body ? JSON.parse(init.body) : {};
      fetchCalls.push({ url, body });
      if (url === '/api/setting/set' && body.keyPrefix === 'mode_restoran') {
        return { ok: true, status: 200, json: async () => ({ ok: true, data: body.data }) };
      }
      if (url === '/api/setting/set' && body.keyPrefix === 'tampilkan_pelayan') {
        const val = Boolean(body.data && body.data.tampilkan_pelayan);
        return { ok: true, status: 200, json: async () => ({ ok: true, tampilkan_pelayan: val, value: val ? 'tampil' : 'sembunyi', data: { tampilkan_pelayan: val } }) };
      }
      if (url === '/api/setting/get' && body.keyPrefix === 'tampilkan_pelayan') {
        const val = opts.tampilkan_pelayan !== false;
        return { ok: true, status: 200, json: async () => ({ ok: true, tampilkan_pelayan: val, value: val ? 'tampil' : 'sembunyi', data: { tampilkan_pelayan: val } }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
    },
    addEventListener: () => {},
    T: (k) => k,
    alert: () => {},
    confirm: () => true,
  };
  sandbox.window = sandbox;
  sandbox.window.getKodeWarung = () => 'KM-TEST-T3';
  sandbox.window.getBahasa = () => lang;
  sandbox.window.kmGetShopToken = () => 'tok_bos';
  sandbox.window.bosAuthHeaders = () => ({ 'Content-Type': 'application/json', 'X-Shop-Token': 'tok_bos' });
  const patchedSrc = bosSrc.replace("if(!KODE){ location.href = 'masuk.html'; }", 'if(false){ location.href = "masuk.html"; }');
  vm.runInNewContext(patchedSrc, sandbox, { filename: 'bos.js' });
  vm.runInNewContext("KODE = 'KM-TEST-T3'; db.dapurs = [{ nama: 'Dapur Utama' }];", sandbox);
  return { sandbox, getEl, fetchCalls };
}

test('Tahap 3.1 - default tampilkan_pelayan warung baru adalah Tampil (true) & auth hanya Pemilik', async () => {
  assert.equal(normalizeTampilkanPelayan(undefined), null);
  assert.equal(normalizeTampilkanPelayan('tampil'), true);
  assert.equal(normalizeTampilkanPelayan('sembunyi'), false);
  assert.equal(resolveTampilkanPelayan(null).tampilkan_pelayan, true);

  const entries = buildNewShopSettingsEntries('KM-NEW-T3', 'ID');
  const tpEntry = entries.find((e) => e.key === 'tampilkan_pelayan_KM-NEW-T3');
  assert.ok(tpEntry, 'harus ada entry tampilkan_pelayan untuk warung baru');
  assert.equal(tpEntry.value.tampilkan_pelayan, true);
  assert.equal(tpEntry.value.value, 'tampil');

  const { env } = createEnv();
  await seedShop(env, 'KM-AUTH-T3');
  const tokBos = await loginPin(env, 'KM-AUTH-T3', 'bos', '1234');
  const tokPel = await loginPin(env, 'KM-AUTH-T3', 'pelayan', '2222');
  const tokKas = await loginPin(env, 'KM-AUTH-T3', 'kasir', '3333');

  // Public/katalog read defaults to true
  const rPub = await reqJson(env, '/api/setting/get', { kode_warung: 'KM-AUTH-T3', source: 'katalog', keyPrefix: 'tampilkan_pelayan' });
  assert.equal(rPub.status, 200);
  assert.equal(rPub.data.tampilkan_pelayan, true);
  assert.equal(rPub.data.value, 'tampil');

  // Kasir & Pelayan cannot change tampilkan_pelayan
  const rKas = await reqJson(env, '/api/setting/set', { kode_warung: 'KM-AUTH-T3', keyPrefix: 'tampilkan_pelayan', data: { tampilkan_pelayan: false } }, { 'X-Shop-Token': tokKas });
  assert.equal(rKas.status, 403);
  const rPel = await reqJson(env, '/api/setting/set', { kode_warung: 'KM-AUTH-T3', keyPrefix: 'tampilkan_pelayan', data: { tampilkan_pelayan: false } }, { 'X-Shop-Token': tokPel });
  assert.equal(rPel.status, 403);

  // Invalid value rejected with 400
  const rInv = await reqJson(env, '/api/setting/set', { kode_warung: 'KM-AUTH-T3', keyPrefix: 'tampilkan_pelayan', data: { tampilkan_pelayan: 'mungkin' } }, { 'X-Shop-Token': tokBos });
  assert.equal(rInv.status, 400);
  assert.equal(rInv.data.code, 'TAMPILKAN_PELAYAN_INVALID');

  // Bos sets to Sembunyi -> does NOT delete stafs or orders
  const rHide = await reqJson(env, '/api/setting/set', { kode_warung: 'KM-AUTH-T3', keyPrefix: 'tampilkan_pelayan', data: { tampilkan_pelayan: false } }, { 'X-Shop-Token': tokBos });
  assert.equal(rHide.status, 200);
  assert.equal(rHide.data.tampilkan_pelayan, false);
  assert.equal(rHide.data.value, 'sembunyi');

  const stafCnt = await env.DB.prepare("SELECT COUNT(1) AS cnt FROM stafs WHERE kedai = ? AND peran = 'Pelayan'").bind('KM-AUTH-T3').first();
  const orderCnt = await env.DB.prepare("SELECT COUNT(1) AS cnt FROM orders WHERE kedai = ? AND pelayan = 'Budi'").bind('KM-AUTH-T3').first();
  assert.equal(Number(stafCnt.cnt), 1, 'akun pelayan tidak boleh terhapus saat Sembunyi');
  assert.equal(Number(orderCnt.cnt), 1, 'riwayat pesanan pelayan tidak boleh terhapus saat Sembunyi');

  // Read back hidden, then show again
  const rPub2 = await reqJson(env, '/api/setting/get', { kode_warung: 'KM-AUTH-T3', source: 'katalog', keyPrefix: 'tampilkan_pelayan' });
  assert.equal(rPub2.data.tampilkan_pelayan, false);

  const rShow = await reqJson(env, '/api/setting/set', { kode_warung: 'KM-AUTH-T3', keyPrefix: 'tampilkan_pelayan', data: { tampilkan_pelayan: true } }, { 'X-Shop-Token': tokBos });
  assert.equal(rShow.status, 200);
  assert.equal(rShow.data.tampilkan_pelayan, true);
});

test('Tahap 3.2 - Poin 9: Mode Layan Diri menyederhanakan layar Pelayan (hanya status pesanan + panggilan pelayan), termasuk saat Trial', async () => {
  const { sandbox, getEl } = createPelayanVm({
    lang: 'id',
    mode_restoran: 'layan_diri',
    tampilkan_pelayan: true,
    calls: [{ id: 'c1', meja: 'Meja 5', catatan: 'Butuh sendok', waktu: new Date().toISOString(), status: 'menunggu' }],
  });
  vm.runInNewContext(`
    LISENSI = { kode_warung: 'KM-TEST-T3', status: 'trial', tier: 'TRIAL', aktif: 1 };
    db.orders = [
      { id: 'o1', meja: 'Meja 5', menu: 'Mie Ayam', qty: 1, status: 'siap', pelayan: 'Kios', no_antrian: 'A01' },
      { id: 'o2', meja: 'Meja 6', menu: 'Teh Es', qty: 1, status: 'tunggu', pelayan: 'QR' }
    ];
    db.mejas = [{ id: 'mj1', nama: 'Meja 5' }];
    db.stafs = [{ id: 's1', n: 'Budi', p: 'Pelayan' }];
    db.menus = [{ id: 'm1', n: 'Mie Ayam', h: 20000, d: 'Dapur', stok: 10, cara_stok: 'porsi' }];
  `, sandbox);

  await sandbox.syncModeDanVisibilitasPelayan();
  await sandbox.muatPanggilPelayan();
  sandbox.bukaGatePelayan();
  sandbox.renderPelayan();

  // Banner Layan Diri tampil jelas sesuai bahasa Indonesia
  assert.equal(getEl('bannerModeLayanDiriPelayan').classList.contains('hidden'), false);
  assert.match(getEl('txtBannerLayanDiriTitle').textContent, /Mode Layan Diri aktif, pelanggan pesan sendiri/i);

  // Panel Panggilan Pelayan & Status Pesanan tampil
  assert.equal(getEl('cardPanggilPelayan').classList.contains('hidden'), false);
  assert.match(getEl('listPanggilPelayan').innerHTML, /Meja 5/);
  assert.match(getEl('listPanggilPelayan').innerHTML, /Sudah Ditangani/);
  assert.equal(getEl('cardStatusOrderPelayan').classList.contains('hidden'), false);
  assert.equal(getEl('cardStatusOrderPelayan').classList.contains('pelayan-m-hidden'), false);
  assert.equal(getEl('cardStatusOrderPelayan').classList.contains('pelayan-d-hidden'), false);

  // Tombol ambil pesanan, meja menunggu, keranjang, dan tombol Antar disembunyikan
  assert.equal(getEl('colPelayanMenu').classList.contains('hidden'), true);
  assert.equal(getEl('cardKeranjangPelayan').classList.contains('hidden'), true);
  assert.equal(getEl('cardPendingQr').classList.contains('hidden'), true);
  assert.equal(getEl('pelayanStickyCta').classList.contains('hidden'), true);
  assert.equal(getEl('pelayanMobileTabs').classList.contains('hidden'), true);
  assert.equal(getEl('pelayanSideTabs').classList.contains('hidden'), true);
  assert.equal(getEl('sideBtnPelayanMenu').classList.contains('hidden'), true);
  assert.equal(getEl('navBotPelayanMenu').classList.contains('hidden'), true);
  assert.equal(getEl('navBotPelayanCart').classList.contains('hidden'), true);
  assert.doesNotMatch(getEl('listOrderPelayan').innerHTML, /ubahStatusPelayan/, 'tombol Antar harus disembunyikan pada mode Layan Diri');

  // Data lama tetap utuh (tidak dihapus)
  const ordCount = vm.runInNewContext('db.orders.length', sandbox);
  assert.equal(ordCount, 2);
});

test('Tahap 3.3 - Poin 9: Mode Tidak Layan Diri dan Campuran tetap menampilkan layar Pelayan penuh normal', async () => {
  for (const mode of ['tidak_layan_diri', 'campuran']) {
    const { sandbox, getEl } = createPelayanVm({ lang: 'ms', mode_restoran: mode, tampilkan_pelayan: true });
    vm.runInNewContext(`
      db.orders = [{ id: 'o1', meja: 'Meja 2', menu: 'Nasi Lemak', qty: 1, status: 'siap', pelayan: 'Budi' }];
      db.mejas = [{ id: 'mj1', nama: 'Meja 2' }];
      db.stafs = [{ id: 's1', n: 'Budi', p: 'Pelayan' }];
      db.menus = [{ id: 'm1', n: 'Nasi Lemak', h: 12, d: 'Dapur', stok: 5, cara_stok: 'porsi' }];
    `, sandbox);

    await sandbox.syncModeDanVisibilitasPelayan();
    sandbox.bukaGatePelayan();
    sandbox.renderPelayan();

    assert.equal(getEl('bannerModeLayanDiriPelayan').classList.contains('hidden'), true, mode);
    assert.equal(getEl('cardPanggilPelayan').classList.contains('hidden'), true, mode);
    assert.equal(getEl('colPelayanMenu').classList.contains('hidden'), false, mode);
    assert.equal(getEl('cardKeranjangPelayan').classList.contains('hidden'), false, mode);
    assert.equal(getEl('pelayanMobileTabs').classList.contains('hidden'), false, mode);
    assert.match(getEl('listOrderPelayan').innerHTML, /ubahStatusPelayan/, mode + ' tetap menampilkan tombol Antar normal');
  }
});

test('Tahap 3.4 - Poin 10: Sembunyi memblokir layar Pelayan & menyembunyikan dari qrItems, lalu kembali normal saat Tampil', async () => {
  // Pelayan screen blocked when hidden
  const pHidden = createPelayanVm({ lang: 'ms', mode_restoran: 'tidak_layan_diri', tampilkan_pelayan: false });
  await pHidden.sandbox.syncModeDanVisibilitasPelayan();
  pHidden.sandbox.bukaGatePelayan();
  assert.equal(pHidden.getEl('pelayanDisembunyikanGate').classList.contains('hidden'), false);
  assert.equal(pHidden.getEl('pinGatePelayan').classList.contains('hidden'), true);
  assert.equal(pHidden.getEl('pelayanContent').classList.contains('hidden'), true);
  assert.match(pHidden.getEl('txtPelayanHiddenBody').textContent, /disembunyikan oleh Pemilik/i);
  assert.match(pHidden.getEl('txtPelayanHiddenBody').textContent, /sejarah pelayan kekal selamat/i);

  // Pelayan screen restored when shown again
  const pShown = createPelayanVm({ lang: 'id', mode_restoran: 'tidak_layan_diri', tampilkan_pelayan: true });
  await pShown.sandbox.syncModeDanVisibilitasPelayan();
  assert.equal(pShown.getEl('pelayanDisembunyikanGate').classList.contains('hidden'), true);
  assert.equal(pShown.getEl('pinGatePelayan').classList.contains('hidden'), false);

  // Owner qrItems hides PELAYAN when Sembunyi and shows it when Tampil
  const bos = createBosVm({ lang: 'id', tampilkan_pelayan: false });
  await bos.sandbox.muatTampilkanPelayanBos();
  let itemsHidden = bos.sandbox.qrItems();
  assert.equal(itemsHidden.some((x) => x.judul === 'PELAYAN'), false, 'PELAYAN harus hilang dari daftar layar saat Sembunyi');
  assert.equal(itemsHidden.some((x) => x.judul === 'KASIR'), true);

  vm.runInNewContext('TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan = true; TAMPILKAN_PELAYAN_STATE.draft_tampil = true;', bos.sandbox);
  let itemsShown = bos.sandbox.qrItems();
  assert.equal(itemsShown.some((x) => x.judul === 'PELAYAN'), true, 'PELAYAN harus tampil lagi di daftar layar saat Tampil');
});

test('Tahap 3.5 - Poin 10: Ganti mode ke Tidak Layan Diri / Campuran saat Pelayan Sembunyi menampilkan peringatan & tidak ubah diam-diam', async () => {
  const bos = createBosVm({ lang: 'id', tampilkan_pelayan: false });
  vm.runInNewContext(`
    MODE_RESTORAN_STATE.mode_restoran = 'layan_diri';
    MODE_RESTORAN_STATE.kiosk_mode = 'self_service';
    MODE_RESTORAN_STATE.menu_qr_mode = 'self_service';
    TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan = false;
    TAMPILKAN_PELAYAN_STATE.draft_tampil = false;
  `, bos.sandbox);

  // Switch to tidak_layan_diri while hidden -> warning shown, checkbox unchecked by default
  bos.sandbox.pilihModeRestoranUi('tidak_layan_diri');
  assert.equal(bos.sandbox.mintaSimpanModeRestoranBos(), true);
  assert.equal(bos.getEl('konfirmModeRestoranPelayanWarnWrap').classList.contains('hidden'), false);
  assert.match(bos.getEl('konfirmModeRestoranPelayanWarnText').textContent, /Mode ini butuh Pelayan/i);
  assert.equal(bos.getEl('chkTampilkanPelayanLagi').checked, false);

  // Confirm WITHOUT checking checkbox -> tampilkan_pelayan MUST NOT be flipped silently
  await bos.sandbox.konfirmSimpanModeRestoranBos();
  const tpCalls1 = bos.fetchCalls.filter((c) => c.url === '/api/setting/set' && c.body.keyPrefix === 'tampilkan_pelayan');
  assert.equal(tpCalls1.length, 0, 'tidak boleh otomatis mengubah tampilkan_pelayan tanpa persetujuan pemilik');

  // Switch to campuran while hidden AND check checkbox -> both mode & tampilkan_pelayan saved
  bos.sandbox.pilihModeRestoranUi('campuran');
  assert.equal(bos.sandbox.mintaSimpanModeRestoranBos(), true);
  assert.equal(bos.getEl('konfirmModeRestoranPelayanWarnWrap').classList.contains('hidden'), false);
  bos.getEl('chkTampilkanPelayanLagi').checked = true;
  await bos.sandbox.konfirmSimpanModeRestoranBos();
  const tpCalls2 = bos.fetchCalls.filter((c) => c.url === '/api/setting/set' && c.body.keyPrefix === 'tampilkan_pelayan');
  assert.equal(tpCalls2.length, 1);
  assert.equal(tpCalls2[0].body.data.tampilkan_pelayan, true);
});

test('Tahap 3.6 - Endpoint panggil-pelayan: pelanggan memanggil, duplikat 30 detik diabaikan, pelayan bisa menandai selesai', async () => {
  const { env } = createEnv();
  await seedShop(env, 'KM-CALL-T3');
  const tokPel = await loginPin(env, 'KM-CALL-T3', 'pelayan', '2222');

  const c1 = await reqJson(env, '/api/panggil-pelayan', { kode_warung: 'KM-CALL-T3', meja: 'Meja 3', catatan: 'Minta tisu' });
  assert.equal(c1.status, 200);
  assert.equal(c1.data.ok, true);
  assert.equal(c1.data.call.meja, 'Meja 3');

  const cDup = await reqJson(env, '/api/panggil-pelayan', { kode_warung: 'KM-CALL-T3', meja: 'Meja 3' });
  assert.equal(cDup.status, 200);
  assert.equal(cDup.data.duplicateIgnored, true);

  // Katalog cannot read all waiter calls
  const rKatRead = await reqJson(env, '/api/setting/get', { kode_warung: 'KM-CALL-T3', source: 'katalog', keyPrefix: 'panggil_pelayan' });
  assert.equal(rKatRead.status, 403);

  // Pelayan reads and acknowledges the call
  const rList = await reqJson(env, '/api/setting/get', { kode_warung: 'KM-CALL-T3', keyPrefix: 'panggil_pelayan' }, { 'X-Shop-Token': tokPel });
  assert.equal(rList.status, 200);
  assert.equal(rList.data.data.calls.length, 1);

  const rAck = await reqJson(env, '/api/setting/set', { kode_warung: 'KM-CALL-T3', keyPrefix: 'panggil_pelayan', data: { action: 'ack', ack_id: c1.data.call.id } }, { 'X-Shop-Token': tokPel });
  assert.equal(rAck.status, 200);
  assert.equal(rAck.data.data.calls[0].status, 'selesai');
});
