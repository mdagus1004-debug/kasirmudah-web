import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession, hashPin, verifyShopOrKatalog } from '../worker/auth.mjs';
import {
  ADDON_DURATION_DAYS,
  ADDON_PRICES_IDR,
  ADDON_PRICES_RM,
  MAX_KIOSK_QUOTA,
  getQuotaForTier,
  parseAddonExpiresMap,
} from '../worker/lisensi.mjs';
import {
  approveAddonOrder,
  expireOverdueAddons,
} from '../worker/pembayaran.mjs';
import {
  allocateNextNoAntrian,
  assignNoAntrianForOrders,
  ensureAntrianTables,
} from '../worker/einvoice.mjs';
import { addDaysYmd, DEFAULT_SHOP_TIMEZONE, formatYmdInTz } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const VALID_TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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
  let assetFetchCount = 0;
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
    ASSETS: {
      async fetch() {
        assetFetchCount += 1;
        return new Response('KIOSK_ASSET_OK', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };
  return { sqlite, env, getAssetFetchCount: () => assetFetchCount };
}

async function reqJson(env, method, urlPath, body, headers = {}) {
  const req = new Request('http://localhost' + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function reqGet(env, urlPath) {
  const req = new Request('http://localhost' + urlPath, { method: 'GET' });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

function seedLicense(sqlite, {
  kode,
  tier = 'RM 99',
  sampai,
  pinHash,
  aktif = 1,
  status = 'aktif',
  maxKiosk = 0,
  addonExpiresJson = '',
  negara = 'MY',
  mataUang = 'MYR',
}) {
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    kode.toLowerCase() + '@test.local',
    pinHash,
    aktif,
    sampai,
    tier,
    'bulanan',
    tier + ' (Bulanan)',
    q.max_kasir,
    q.max_pelayan,
    q.max_dapur,
    q.max_staf_dapur,
    q.max_meja,
    q.max_menu,
    maxKiosk,
    q.katalog ? 1 : 0,
    status,
    '',
    addonExpiresJson,
    negara,
    mataUang,
    now,
    now
  );
}

function seedMenu(sqlite, { id, kode, nama = 'Nasi Goreng', harga = 12, stok = 50 }) {
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, kode, nama, harga, 'Makanan', stok, 'porsi', now, now);
}

function ymdToCronTimeMs(ymd) {
  return Date.parse(ymd + 'T04:00:00Z');
}

async function buyAndApproveKiosk(env, kode, token, today) {
  const rReq = await reqJson(
    env,
    'POST',
    '/api/addon/request',
    { kode_warung: kode, jenis_addon: 'kiosk' },
    { Authorization: 'Bearer ' + token }
  );
  if (rReq.status !== 200) return { ok: false, stage: 'request', ...rReq };
  const rowId = (rReq.data.row && rReq.data.row.id) || rReq.data.reqId || rReq.data.id;
  const rProof = await reqJson(
    env,
    'POST',
    '/api/payment/submit-proof',
    {
      type: 'addon',
      reqId: rowId,
      kode_warung: kode,
      bukti_bayar: VALID_TINY_PNG,
      jumlah_dibayar: ADDON_PRICES_RM.kiosk,
      tanggal_bayar: today,
    },
    { Authorization: 'Bearer ' + token }
  );
  assert.equal(rProof.status, 200, 'submit-proof kiosk gagal: ' + JSON.stringify(rProof.data));
  const ap = await approveAddonOrder(env, { rowId, oleh: 'Admin' });
  return { ok: ap.ok, stage: 'approve', rowId, ap };
}

test('Fondasi Kiosk 1 - Migration 0026 & ensureAntrianTables idempoten', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE licenses (id TEXT PRIMARY KEY, kode_warung TEXT UNIQUE NOT NULL);
    CREATE TABLE orders (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, meja TEXT NOT NULL, status TEXT NOT NULL, items TEXT);
  `);
  const migSql = fs.readFileSync(path.join(ROOT, 'migrations', '0026_kiosk_dan_antrian.sql'), 'utf8');
  sqlite.exec(migSql);

  const licCols = sqlite.prepare('PRAGMA table_info(licenses)').all().map((c) => c.name);
  const ordCols = sqlite.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  const cntCols = sqlite.prepare('PRAGMA table_info(antrian_counter)').all().map((c) => c.name);
  assert.ok(licCols.includes('max_kiosk'));
  assert.ok(ordCols.includes('no_antrian'));
  assert.deepEqual(cntCols, ['kedai', 'tanggal', 'tipe', 'last_no', 'updated_at']);

  // Check CHECK constraint tipe IN ('D', 'T')
  assert.throws(() => {
    sqlite.prepare("INSERT INTO antrian_counter (kedai, tanggal, tipe, last_no, updated_at) VALUES ('K1', '2026-12-25', 'X', 1, 'now')").run();
  });

  // ensureAntrianTables idempoten (dipanggil berulang kali aman)
  const envLegacy = { DB: makeSqliteD1(sqlite) };
  await ensureAntrianTables(envLegacy);
  await ensureAntrianTables(envLegacy);

  // Also test on DB without no_antrian column & without antrian_counter table
  const sqliteOld = new DatabaseSync(':memory:');
  sqliteOld.exec('CREATE TABLE orders (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, meja TEXT NOT NULL, status TEXT NOT NULL, items TEXT);');
  const envOld = { DB: makeSqliteD1(sqliteOld) };
  await ensureAntrianTables(envOld);
  const ordColsAfter = sqliteOld.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  assert.ok(ordColsAfter.includes('no_antrian'));

  sqlite.close();
  sqliteOld.close();
});

test('Fondasi Kiosk 2 - Guard GET /kiosk.html (5 kasus + invalid + XSS escape)', async () => {
  const { sqlite, env, getAssetFetchCount } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 30);
  const past = addDaysYmd(today, -1);

  seedLicense(sqlite, { kode: 'K-START', tier: 'RM 29', sampai: future, pinHash });
  seedLicense(sqlite, { kode: 'K-BIZ', tier: 'RM 59', sampai: future, pinHash });
  seedLicense(sqlite, { kode: 'K-TRIAL', tier: 'TRIAL', sampai: future, pinHash });
  seedLicense(sqlite, { kode: 'K-PRO0', tier: 'RM 99', sampai: future, pinHash, maxKiosk: 0 });
  seedLicense(sqlite, {
    kode: 'K-PROEXP',
    tier: 'RM 99',
    sampai: future,
    pinHash,
    maxKiosk: 3,
    addonExpiresJson: JSON.stringify({ kiosk: past }),
  });
  seedLicense(sqlite, {
    kode: 'K-PRO2',
    tier: 'RM 99',
    sampai: future,
    pinHash,
    maxKiosk: 2,
    addonExpiresJson: JSON.stringify({ kiosk: future }),
  });
  seedLicense(sqlite, {
    kode: 'K-PRO5',
    tier: 'RM 99',
    sampai: future,
    pinHash,
    maxKiosk: 5,
    addonExpiresJson: JSON.stringify({ kiosk: future }),
  });

  // Semua kasus ditolak tidak boleh menyentuh ASSETS.fetch
  const blockedCases = [
    ['/kiosk.html?kode=TIDAK-ADA&meja=Kiosk1', 'Toko tidak ditemukan atau lisensi tidak aktif.'],
    ['/kiosk.html?kode=K-START&meja=Kiosk1', 'Kiosk hanya untuk paket Pro dengan add-on Kiosk aktif.'],
    ['/kiosk.html?kode=K-BIZ&meja=Kiosk1', 'Kiosk hanya untuk paket Pro dengan add-on Kiosk aktif.'],
    ['/kiosk.html?kode=K-PRO0&meja=Kiosk1', 'Add-on Kiosk belum aktif atau sudah berakhir. Beli di Tambah Add-on.'],
    ['/kiosk.html?kode=K-PROEXP&meja=Kiosk1', 'Add-on Kiosk belum aktif atau sudah berakhir. Beli di Tambah Add-on.'],
    ['/kiosk.html?kode=K-PRO2&meja=Kiosk3', 'Kuota Kiosk aktif: 2 (hanya Kiosk1-Kiosk2). Tambah kuota untuk membuka Kiosk3.'],
    ['/kiosk.html?kode=K-PRO2&meja=Kiosk0', 'Kuota Kiosk aktif: 2 (hanya Kiosk1-Kiosk2). Tambah kuota untuk membuka Kiosk0.'],
    ['/kiosk.html?kode=K-PRO2&meja=Kiosk11', 'Kuota Kiosk aktif: 2 (hanya Kiosk1-Kiosk2). Tambah kuota untuk membuka Kiosk11.'],
    ['/kiosk.html?kode=K-PRO2&meja=Meja1', 'Kuota Kiosk aktif: 2 (hanya Kiosk1-Kiosk2). Tambah kuota untuk membuka Meja1.'],
    ['/kiosk.html?kode=K-PRO2', 'Kuota Kiosk aktif: 2 (hanya Kiosk1-Kiosk2). Tambah kuota untuk membuka slot ini.'],
  ];

  for (const [urlPath, expectedMsg] of blockedCases) {
    const r = await reqGet(env, urlPath);
    assert.equal(r.status, 403, urlPath + ' harus 403');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.ok(r.text.includes(expectedMsg), urlPath + ' pesan tidak sesuai: ' + r.text);
  }
  assert.equal(getAssetFetchCount(), 0, 'ASSETS.fetch tidak boleh dipanggil saat diblokir');

  // Escape HTML pada pesan 403
  const rXss = await reqGet(env, '/kiosk.html?kode=K-PRO2&meja=' + encodeURIComponent('<script>alert(1)</script>'));
  assert.equal(rXss.status, 403);
  assert.ok(!rXss.text.includes('<script>alert(1)</script>'));
  assert.ok(rXss.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  // Kasus valid
  const okTrial = await reqGet(env, '/kiosk.html?kode=K-TRIAL&meja=Kiosk1');
  assert.equal(okTrial.status, 200, '/kiosk.html?kode=K-TRIAL&meja=Kiosk1 harus 200');
  assert.equal(okTrial.text, 'KIOSK_ASSET_OK');

  const ok2 = await reqGet(env, '/kiosk.html?kode=K-PRO2&meja=Kiosk2');
  assert.equal(ok2.status, 200);
  assert.equal(ok2.text, 'KIOSK_ASSET_OK');

  const ok5 = await reqGet(env, '/kiosk.html?kode=K-PRO5&meja=Kiosk5');
  assert.equal(ok5.status, 200);
  assert.equal(ok5.text, 'KIOSK_ASSET_OK');
  assert.equal(getAssetFetchCount(), 3);

  sqlite.close();
});

test('Fondasi Kiosk 3 - Guard API (verifyShopOrKatalog, order/create, cek-stok, payment bypass)', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 30);

  seedLicense(sqlite, { kode: 'API-START', tier: 'RM 29', sampai: future, pinHash });
  seedLicense(sqlite, {
    kode: 'API-PRO2',
    tier: 'RM 99',
    sampai: future,
    pinHash,
    maxKiosk: 2,
    addonExpiresJson: JSON.stringify({ kiosk: future }),
  });
  seedMenu(sqlite, { id: 'm1', kode: 'API-PRO2', nama: 'Mie Goreng', harga: 10, stok: 20 });

  // Starter ditolak di verifyShopOrKatalog & /api/order/cek-stok
  const vStart = await verifyShopOrKatalog(
    new Request('http://localhost/api/order/create', { method: 'POST' }),
    env,
    { kode_warung: 'API-START', source: 'kiosk', meja: 'Kiosk1' }
  );
  assert.equal(vStart.ok, false);
  assert.equal(vStart.status, 403);
  assert.equal(vStart.code, 'KIOSK_TIER_FORBIDDEN');

  const rCekBad = await reqJson(env, 'POST', '/api/order/cek-stok', {
    kode_warung: 'API-PRO2',
    source: 'kiosk',
    meja: 'Kiosk3',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rCekBad.status, 403);
  assert.equal(rCekBad.data.code, 'KIOSK_QUOTA_EXCEEDED');

  // Mismatch top-level meja vs data.meja ditolak
  const rMismatch = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: 'API-PRO2',
    source: 'kiosk',
    meja: 'Kiosk1',
    data: { meja: 'Kiosk3', menu_id: 'm1', menu: 'Mie Goreng', qty: 1 },
  });
  assert.equal(rMismatch.status, 400);
  assert.equal(rMismatch.data.code, 'KIOSK_SLOT_MISMATCH');

  // Order valid Kiosk1 -> server otomatis tag src: 'kiosk'
  const rCreate = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: 'API-PRO2',
    source: 'kiosk',
    data: { meja: 'Kiosk1', menu_id: 'm1', menu: 'Mie Goreng', qty: 1, items: JSON.stringify({ tip: 'takeaway', g: 'GK1' }) },
  });
  assert.equal(rCreate.status, 200, JSON.stringify(rCreate.data));
  const createdId = rCreate.data.id || (rCreate.data.row && rCreate.data.row.id);
  const createdOrder = sqlite.prepare('SELECT * FROM orders WHERE id = ?').get(createdId);
  assert.equal(createdOrder.status, 'tunggu');
  const meta = JSON.parse(createdOrder.items);
  assert.equal(meta.src, 'kiosk');
  assert.equal(meta.tip, 'takeaway');
  assert.equal(meta.g, 'GK1');

  // Order yang dibuat dari kiosk tidak boleh dibayar lewat source: 'katalog' setelah add-on kiosk expired
  const past = addDaysYmd(today, -1);
  sqlite.prepare('UPDATE licenses SET addon_expires_json = ? WHERE kode_warung = ?').run(
    JSON.stringify({ kiosk: past }),
    'API-PRO2'
  );
  const mejaToken = rCreate.data.meja_session_token || '';
  assert.ok(mejaToken, 'meja_session_token wajib keluar untuk order kiosk');
  const rBypassPay = await reqJson(env, 'POST', '/api/payment/create-dynamic', {
    kode_warung: 'API-PRO2',
    source: 'katalog',
    meja: 'Kiosk1',
    meja_session_token: mejaToken,
    order_ids: [createdId],
    method: 'qris',
  });
  assert.equal(rBypassPay.status, 403, JSON.stringify(rBypassPay.data));
  assert.equal(rBypassPay.data.code, 'KIOSK_ADDON_REQUIRED');

  // Juga pastikan source: 'kiosk' langsung ditolak di /api/payment/create-dynamic saat expired
  const rKioskPay = await reqJson(env, 'POST', '/api/payment/create-dynamic', {
    kode_warung: 'API-PRO2',
    source: 'kiosk',
    meja: 'Kiosk1',
    meja_session_token: mejaToken,
    order_ids: [createdId],
    method: 'qris',
  });
  assert.equal(rKioskPay.status, 403, JSON.stringify(rKioskPay.data));
  assert.equal(rKioskPay.data.code, 'KIOSK_ADDON_REQUIRED');

  sqlite.close();
});

test('Fondasi Kiosk 4 - Siklus add-on berbayar (Pro only, kuota 1-10, 30 hari, kedaluwarsa)', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const expDay = addDaysYmd(today, ADDON_DURATION_DAYS);
  const future = addDaysYmd(today, 90);

  assert.equal(MAX_KIOSK_QUOTA, 10);
  assert.equal(ADDON_PRICES_RM.kiosk, 25);
  assert.equal(ADDON_PRICES_IDR.kiosk, 75000);

  // Starter, Business, Trial tidak boleh beli
  for (const [kode, tier] of [['B-START', 'RM 29'], ['B-BIZ', 'RM 59'], ['B-TRIAL', 'TRIAL']]) {
    seedLicense(sqlite, { kode, tier, sampai: future, pinHash });
    const tok = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'Bos' });
    const res = await reqJson(
      env,
      'POST',
      '/api/addon/request',
      { kode_warung: kode, jenis_addon: 'kiosk' },
      { Authorization: 'Bearer ' + tok }
    );
    assert.equal(res.status, 403, tier + ' harus ditolak beli kiosk');
  }

  // Pro beli 1..10 berhasil, ke-11 ditolak
  const kode = 'B-PRO';
  seedLicense(sqlite, { kode, tier: 'RM 99', sampai: future, pinHash });
  const tok = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'Bos' });

  for (let i = 1; i <= 10; i++) {
    const out = await buyAndApproveKiosk(env, kode, tok, today);
    assert.equal(out.ok, true, 'pembelian kiosk ke-' + i + ' gagal: ' + JSON.stringify(out));
    const lis = sqlite.prepare('SELECT max_kiosk, addon_expires_json FROM licenses WHERE kode_warung = ?').get(kode);
    assert.equal(lis.max_kiosk, i);
    assert.equal(parseAddonExpiresMap(lis.addon_expires_json).kiosk, expDay);
  }

  const r11 = await reqJson(
    env,
    'POST',
    '/api/addon/request',
    { kode_warung: kode, jenis_addon: 'kiosk' },
    { Authorization: 'Bearer ' + tok }
  );
  assert.equal(r11.status, 403);

  // license/check memaparkan kiosk_aktif, max_kiosk, kiosk_kuota_aktif
  const rChk = await reqJson(env, 'POST', '/api/license/check', { kode_warung: kode });
  assert.equal(rChk.status, 200);
  assert.equal(rChk.data.lisensi.kiosk_aktif, true);
  assert.equal(rChk.data.lisensi.max_kiosk, 10);
  assert.equal(rChk.data.lisensi.kiosk_kuota_aktif, 10);

  // Kedaluwarsa setelah 30 hari: kembali ke 0
  await expireOverdueAddons(env, { now: ymdToCronTimeMs(addDaysYmd(today, 31)) });
  const lisExp = sqlite.prepare('SELECT max_kiosk, addon_expires_json FROM licenses WHERE kode_warung = ?').get(kode);
  assert.equal(lisExp.max_kiosk, 0);
  assert.equal(lisExp.addon_expires_json, '');

  // Jika max_kiosk lama masih > 0 tapi tanggal expired sudah lewat, beli 1 baru -> kuota aktif jadi 1 (bukan 6)
  const kodeRebuy = 'B-REBUY';
  seedLicense(sqlite, {
    kode: kodeRebuy,
    tier: 'RM 99',
    sampai: future,
    pinHash,
    maxKiosk: 5,
    addonExpiresJson: JSON.stringify({ kiosk: addDaysYmd(today, -2) }),
  });
  const tokRebuy = await createShopSession(env, { kode_warung: kodeRebuy, peran: 'bos', nama: 'Bos' });
  const outRebuy = await buyAndApproveKiosk(env, kodeRebuy, tokRebuy, today);
  assert.equal(outRebuy.ok, true);
  const lisRebuy = sqlite.prepare('SELECT max_kiosk FROM licenses WHERE kode_warung = ?').get(kodeRebuy);
  assert.equal(lisRebuy.max_kiosk, 1);

  sqlite.close();
});

test('Fondasi Kiosk 5 - Nomor antrian D/T atomik, reset harian, grupId, tidak kembar, verifikasi & webhook', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const tomorrow = addDaysYmd(today, 1);
  const future = addDaysYmd(today, 30);

  // Counter D dan T terpisah & concurrent tidak boleh kembar
  const batchD = await Promise.all([
    allocateNextNoAntrian(env, 'Q1', 'D', today),
    allocateNextNoAntrian(env, 'Q1', 'D', today),
    allocateNextNoAntrian(env, 'Q1', 'D', today),
    allocateNextNoAntrian(env, 'Q1', 'D', today),
    allocateNextNoAntrian(env, 'Q1', 'D', today),
  ]);
  assert.deepEqual([...batchD].sort(), ['D-01', 'D-02', 'D-03', 'D-04', 'D-05']);

  const batchT = await Promise.all([
    allocateNextNoAntrian(env, 'Q1', 'T', today),
    allocateNextNoAntrian(env, 'Q1', 'T', today),
    allocateNextNoAntrian(env, 'Q1', 'T', today),
  ]);
  assert.deepEqual([...batchT].sort(), ['T-01', 'T-02', 'T-03']);

  // Reset harian jam 00.00 saat tanggal berganti
  assert.equal(await allocateNextNoAntrian(env, 'Q1', 'D', tomorrow), 'D-01');
  assert.equal(await allocateNextNoAntrian(env, 'Q1', 'T', tomorrow), 'T-01');

  // assignNoAntrianForOrders: grupId sama share 1 nomor, existing tidak tertimpa, tipe ambigu -> D
  const assignMap = await assignNoAntrianForOrders(env, 'Q2', [
    { id: 'o1', items: JSON.stringify({ g: 'G1', tip: 'dine' }), no_antrian: '' },
    { id: 'o2', items: JSON.stringify({ g: 'G1', tip: 'dine' }), no_antrian: '' },
    { id: 'o3', items: JSON.stringify({ g: 'G2', tip: 'takeaway' }), no_antrian: '' },
    { id: 'o4', items: JSON.stringify({ g: 'G3', tip: 'aneh' }), no_antrian: '' },
    { id: 'o5', items: JSON.stringify({ g: 'G4', tip: 'dine' }), no_antrian: 'D-99' },
  ], { tanggal: today });

  assert.equal(assignMap.get('o1'), 'D-01');
  assert.equal(assignMap.get('o2'), 'D-01');
  assert.equal(assignMap.get('o3'), 'T-01');
  assert.equal(assignMap.get('o4'), 'D-02');
  assert.equal(assignMap.get('o5'), 'D-99');

  // Integrasi: verifikasi-grup & applyVerifiedGatewayEvent mengisi no_antrian
  seedLicense(sqlite, { kode: 'Q3', tier: 'RM 99', sampai: future, pinHash });
  seedMenu(sqlite, { id: 'qm1', kode: 'Q3', nama: 'Teh Tarik', harga: 5, stok: 100 });
  const tokBos = await createShopSession(env, { kode_warung: 'Q3', peran: 'bos', nama: 'Bos' });
  const now = new Date().toISOString();

  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ord_vg1', 'Q3', 'Kiosk1', 'Teh Tarik', 'qm1', 1, 'tunggu', '5', '5', JSON.stringify({ g: 'VG1', tip: 'takeaway' }), now, now);
  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ord_vg2', 'Q3', 'Kiosk1', 'Teh Tarik', 'qm1', 2, 'tunggu', '5', '10', JSON.stringify({ g: 'VG1', tip: 'takeaway' }), now, now);

  const rVg = await reqJson(
    env,
    'POST',
    '/api/order/verifikasi-grup',
    { kode_warung: 'Q3', order_ids: ['ord_vg1', 'ord_vg2'] },
    { Authorization: 'Bearer ' + tokBos }
  );
  assert.equal(rVg.status, 200, JSON.stringify(rVg.data));
  const vg1 = sqlite.prepare('SELECT status, no_antrian FROM orders WHERE id = ?').get('ord_vg1');
  const vg2 = sqlite.prepare('SELECT status, no_antrian FROM orders WHERE id = ?').get('ord_vg2');
  assert.equal(vg1.status, 'baru');
  assert.equal(vg2.status, 'baru');
  assert.equal(vg1.no_antrian, 'T-01');
  assert.equal(vg2.no_antrian, 'T-01');

  // Integrasi webhook pembayaran (/api/webhook/payment) menetapkan no_antrian & tidak menimpa saat retry
  env.PAYMENT_WEBHOOK_SECRET = 'test-wh-secret';
  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ord_wh1', 'Q3', 'Kiosk2', 'Teh Tarik', 'qm1', 1, 'tunggu', '5', '5', JSON.stringify({ g: 'WH1', tip: 'dine', src: 'kiosk' }), now, now);

  const whRes = await reqJson(
    env,
    'POST',
    '/api/webhook/payment',
    { status: 'paid', orderIds: ['ord_wh1'], payment_ref: 'REF-KIOSK-1' },
    { 'x-webhook-secret': 'test-wh-secret' }
  );
  assert.equal(whRes.status, 200, JSON.stringify(whRes.data));
  const whRow = sqlite.prepare('SELECT status, no_antrian FROM orders WHERE id = ?').get('ord_wh1');
  assert.equal(whRow.status, 'baru');
  assert.equal(whRow.no_antrian, 'D-01');

  // Retry webhook tidak boleh menimpa no_antrian atau menaikkan counter
  const whRetry = await reqJson(
    env,
    'POST',
    '/api/webhook/payment',
    { status: 'paid', orderIds: ['ord_wh1'], payment_ref: 'REF-KIOSK-1' },
    { 'x-webhook-secret': 'test-wh-secret' }
  );
  assert.equal(whRetry.status, 200);
  const whRow2 = sqlite.prepare('SELECT status, no_antrian FROM orders WHERE id = ?').get('ord_wh1');
  assert.equal(whRow2.no_antrian, 'D-01');

  sqlite.close();
});
