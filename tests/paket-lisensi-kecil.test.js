// tests/paket-lisensi-kecil.test.js
// Paket LISENSI-KECIL:
// - Masalah 5: computeActiveAddons tidak boleh mengaktifkan fitur/addon bawaan TRIAL saat masa trial habis
//   atau berstatus setup, sambil tetap mempertahankan TRIAL yang masih berlaku dan addon berbayar.
// - Masalah 6: reproduksi dugaan addon TRIAL / addon setup ter-reset saat proses setup berjalan.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { computeActiveAddons, getQuotaForTier } from '../worker/lisensi.mjs';
import { approveAddonOrder, approvePerpanjangOrder, savePaymentMeta } from '../worker/pembayaran.mjs';
import { formatYmdInTz, addDaysYmd, DEFAULT_SHOP_TIMEZONE } from '../worker/helpers.mjs';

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

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
  };
  return { sqlite, env };
}

function seedLicenseRow(sqlite, {
  kode,
  nama = 'Warung Uji',
  email = '',
  tier = 'TRIAL',
  periode = 'bulanan',
  status = 'aktif',
  aktif = 1,
  indukKode = '',
  sampai = '',
  katalog = null,
  maxMeja = null,
  pinHash,
}) {
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  const katVal = katalog === null ? (q.katalog ? 1 : 0) : (katalog ? 1 : 0);
  const mejaVal = maxMeja === null ? q.max_meja : maxMeja;
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, tier, paket, periode,
      sampai_tanggal, status, aktif, induk_kode, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, katalog, pin_bos, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'lic_' + kode, kode, nama, email || ('bos@' + kode.toLowerCase() + '.test'),
    tier, tier + ' ' + periode, periode, sampai, status, aktif ? 1 : 0, indukKode,
    q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur,
    mejaVal, q.max_menu, katVal, pinHash, now, now
  );
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('tz_' + kode, 'tz_' + kode, JSON.stringify({ tz: DEFAULT_SHOP_TIMEZONE }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('neg_' + kode, 'negara_' + kode, JSON.stringify({ negara: 'MY' }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('mu_' + kode, 'mata_uang_' + kode, JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}`);
    console.error(`  -> ${err && err.message ? err.message : String(err)}`);
  }
}

const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
const yesterday = addDaysYmd(today, -1);
const pastWeek = addDaysYmd(today, -7);
const tomorrow = addDaysYmd(today, 1);
const nextWeek = addDaysYmd(today, 7);

// ---------- MASALAH 5: computeActiveAddons ----------

await test('5a. computeActiveAddons: TRIAL kedaluwarsa (aktif boolean & numeric) tidak aktifkan katalog/grow', async () => {
  const resBool = computeActiveAddons({
    kode_warung: 'KM-TR-EXP1',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: pastWeek,
    katalog: 1,
    max_kasir: 5,
    max_pelayan: 10,
    max_dapur: 5,
    max_meja: 999999,
    max_menu: 999999,
  }, {});
  assert.equal(resBool.fitur.katalog, false, 'TRIAL habis (aktif:true) tidak boleh punya fitur.katalog=true');
  assert.equal(resBool.fitur.grow, false, 'TRIAL habis (aktif:true) tidak boleh punya fitur.grow=true');
  assert.ok(!resBool.labels.includes('Katalog Online'), 'labels tidak boleh memuat Katalog Online untuk TRIAL habis');
  assert.ok(!resBool.labels.includes('Grow'), 'labels tidak boleh memuat Grow untuk TRIAL habis');

  const resNum = computeActiveAddons({
    kode_warung: 'KM-TR-EXP2',
    tier: 'TRIAL',
    aktif: 1,
    status: 'aktif',
    sampai_tanggal: yesterday,
    katalog: 1,
  }, {});
  assert.equal(resNum.fitur.katalog, false, 'TRIAL habis (aktif:1) tidak boleh punya fitur.katalog=true');
  assert.equal(resNum.fitur.grow, false, 'TRIAL habis (aktif:1) tidak boleh punya fitur.grow=true');
});

await test('5b. /api/license/check: TRIAL kedaluwarsa -> katalog_aktif=false & grow_aktif=false', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  seedLicenseRow(sqlite, { kode: 'KM-LK-EXP', tier: 'TRIAL', status: 'aktif', aktif: 1, sampai: pastWeek, katalog: 1, pinHash });

  const chk = await reqJson(env, 'POST', '/api/license/check', { kode_warung: 'KM-LK-EXP' });
  assert.equal(chk.status, 200);
  assert.equal(chk.data.lisensi.katalog_aktif, false, '/api/license/check katalog_aktif harus false untuk TRIAL habis');
  assert.equal(chk.data.lisensi.grow_aktif, false, '/api/license/check grow_aktif harus false untuk TRIAL habis');
  sqlite.close();
});

await test('5c. computeActiveAddons & /api/license/check: TRIAL masih berlaku (besok & hari ini) tetap aktif', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  seedLicenseRow(sqlite, { kode: 'KM-LK-ACT', tier: 'TRIAL', status: 'aktif', aktif: 1, sampai: nextWeek, katalog: 1, pinHash });
  seedLicenseRow(sqlite, { kode: 'KM-LK-TDY', tier: 'TRIAL', status: 'aktif', aktif: 1, sampai: today, katalog: 1, pinHash });

  const rBesok = computeActiveAddons({ kode_warung: 'KM-LK-ACT', tier: 'TRIAL', aktif: true, status: 'aktif', sampai_tanggal: tomorrow, katalog: 1 }, {});
  assert.equal(rBesok.fitur.katalog, true, 'TRIAL sampai besok harus tetap aktif katalog');
  assert.equal(rBesok.fitur.grow, true, 'TRIAL sampai besok harus tetap aktif grow');
  assert.ok(rBesok.labels.includes('Katalog Online'));
  assert.ok(rBesok.labels.includes('Grow'));

  const rHariIni = computeActiveAddons({ kode_warung: 'KM-LK-TDY', tier: 'TRIAL', aktif: true, status: 'aktif', sampai_tanggal: today, katalog: 1 }, {});
  assert.equal(rHariIni.fitur.katalog, true, 'TRIAL berakhir hari ini harus masih aktif katalog');
  assert.equal(rHariIni.fitur.grow, true, 'TRIAL berakhir hari ini harus masih aktif grow');

  const rTanpaTgl = computeActiveAddons({ kode_warung: 'KM-LK-NOTGL', tier: 'TRIAL', aktif: true, status: 'aktif', sampai_tanggal: '', katalog: 1 }, {});
  assert.equal(rTanpaTgl.fitur.katalog, true, 'TRIAL aktif tanpa sampai_tanggal harus tetap aktif katalog');
  assert.equal(rTanpaTgl.fitur.grow, true, 'TRIAL aktif tanpa sampai_tanggal harus tetap aktif grow');

  const chkAct = await reqJson(env, 'POST', '/api/license/check', { kode_warung: 'KM-LK-ACT' });
  assert.equal(chkAct.status, 200);
  assert.equal(chkAct.data.lisensi.katalog_aktif, true);
  assert.equal(chkAct.data.lisensi.grow_aktif, true);

  const chkTdy = await reqJson(env, 'POST', '/api/license/check', { kode_warung: 'KM-LK-TDY' });
  assert.equal(chkTdy.status, 200);
  assert.equal(chkTdy.data.lisensi.katalog_aktif, true);
  assert.equal(chkTdy.data.lisensi.grow_aktif, true);
  sqlite.close();
});

await test('5d. computeActiveAddons: TRIAL berstatus setup tidak dianggap katalog/grow aktif', async () => {
  const rSetup = computeActiveAddons({
    kode_warung: 'KM-TR-SET',
    tier: 'TRIAL',
    aktif: false,
    status: 'setup',
    sampai_tanggal: '',
    katalog: 1,
  }, {});
  assert.equal(rSetup.fitur.katalog, false, 'TRIAL setup tidak boleh punya katalog=true');
  assert.equal(rSetup.fitur.grow, false, 'TRIAL setup tidak boleh punya grow=true');
});

await test('5e. computeActiveAddons: kuota FINAL, backup/offline selalu true, isolasi negara MY/ID', async () => {
  const rm99My = computeActiveAddons({ kode_warung: 'KM-99-MY', tier: 'RM 99', negara: 'MY', aktif: true, status: 'aktif', sampai_tanggal: nextWeek, katalog: 1, max_kasir: 1, max_pelayan: 7, max_dapur: 4, max_meja: 60, max_menu: 999999 }, {}, undefined, 'MY');
  assert.equal(rm99My.fitur.katalog, true);
  assert.equal(rm99My.fitur.grow, true);
  assert.equal(rm99My.fitur.laporan, true);
  assert.equal(rm99My.fitur.backup, true);
  assert.equal(rm99My.fitur.offline, true);
  assert.equal(rm99My.fitur.myinvois, true);
  assert.equal(rm99My.fitur.efaktur, false);

  const rm99Id = computeActiveAddons({ kode_warung: 'KM-99-ID', tier: 'RM 99', negara: 'ID', aktif: true, status: 'aktif', sampai_tanggal: nextWeek, katalog: 1, max_kasir: 1, max_pelayan: 7, max_dapur: 4, max_meja: 60, max_menu: 999999 }, {}, undefined, 'ID');
  assert.equal(rm99Id.fitur.myinvois, false);
  assert.equal(rm99Id.fitur.efaktur, true);
  assert.equal(rm99Id.fitur.backup, true);
  assert.equal(rm99Id.fitur.offline, true);

  const rm59 = computeActiveAddons({ kode_warung: 'KM-59', tier: 'RM 59', negara: 'MY', aktif: true, status: 'aktif', sampai_tanggal: nextWeek, katalog: 1, max_kasir: 1, max_pelayan: 3, max_dapur: 3, max_meja: 45, max_menu: 300 }, { grow: true }, undefined, 'MY');
  assert.equal(rm59.fitur.katalog, true);
  assert.equal(rm59.fitur.grow, true);
  assert.equal(rm59.fitur.laporan, true, 'Business dapat laporan gratis tanpa flag settings');
  assert.equal(rm59.fitur.myinvois, true, 'Business MY dapat myinvois gratis');
  assert.equal(rm59.fitur.efaktur, false, 'Business MY tidak dapat efaktur');
  assert.equal(rm59.fitur.backup, true);
  assert.equal(rm59.fitur.offline, true);
  assert.equal(rm59.ekstra.meja, 15);
  assert.ok(rm59.labels.includes('Katalog Online'));
  assert.ok(rm59.labels.includes('Grow'));
  assert.ok(rm59.labels.includes('+15 Meja'));

  const rm29 = computeActiveAddons({ kode_warung: 'KM-29', tier: 'RM 29', aktif: true, status: 'aktif', sampai_tanggal: nextWeek, katalog: 0, max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_meja: 15, max_menu: 100 }, { laporan: true });
  assert.equal(rm29.fitur.katalog, false);
  assert.equal(rm29.fitur.laporan, true);
  assert.equal(rm29.fitur.backup, true);
  assert.equal(rm29.fitur.offline, true);

  const rm29Empty = computeActiveAddons({ kode_warung: 'KM-29-E', tier: 'RM 29', aktif: true, status: 'aktif', sampai_tanggal: nextWeek, katalog: 0 }, {});
  assert.equal(rm29Empty.fitur.katalog, false);
  assert.equal(rm29Empty.fitur.grow, false);
  assert.equal(rm29Empty.fitur.laporan, false);
  assert.equal(rm29Empty.fitur.backup, true);
  assert.equal(rm29Empty.fitur.offline, true);

  const rm99Exp = computeActiveAddons({ kode_warung: 'KM-99-EXP', tier: 'RM 99', aktif: true, status: 'aktif', sampai_tanggal: pastWeek, katalog: 1 }, {});
  assert.equal(rm99Exp.fitur.katalog, true, 'Perilaku RM 99 tidak diubah oleh perbaikan masalah 5');
  assert.equal(rm99Exp.fitur.grow, true, 'Perilaku RM 99 tidak diubah oleh perbaikan masalah 5');
});

// ---------- MASALAH 6: Reproduksi dugaan addon TRIAL / addon setup ter-reset saat proses setup ----------

await test('6a. Proses setup operasional (dapur, meja, menu, staf, pengaturan) tidak me-reset addon TRIAL/masa aktif', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const exp = addDaysYmd(today, 12);
  seedLicenseRow(sqlite, { kode: 'KM-ST-TR', tier: 'TRIAL', status: 'aktif', aktif: 1, sampai: exp, katalog: 1, pinHash });
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('add_st_tr', 'addons_KM-ST-TR', JSON.stringify({ grow: true, laporan: true }), now, now);

  const login = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'KM-ST-TR', peran: 'bos', pin: '1234' });
  assert.equal(login.status, 200);
  const hdr = { Authorization: 'Bearer ' + login.data.token };

  for (const [label, urlPath, body] of [
    ['dapur/create', '/api/dapur/create', { kode_warung: 'KM-ST-TR', nama: 'Dapur Utama' }],
    ['meja/create', '/api/meja/create', { kode_warung: 'KM-ST-TR', nama: 'Meja 1' }],
    ['menu/create', '/api/menu/create', { kode_warung: 'KM-ST-TR', data: { nama: 'Nasi Goreng', harga: 10, dapur: 'Dapur Utama', kategori: 'Makanan', stok: 20, cara_stok: 'porsi' } }],
    ['staf/create', '/api/staf/create', { kode_warung: 'KM-ST-TR', data: { nama: 'Ani', peran: 'Kasir', pin: '2222' } }],
    ['pengaturan/save', '/api/pengaturan/save', { kode_warung: 'KM-ST-TR', data: { kedai: 'KM-ST-TR', nama_warung: 'Warung Baru', katalog_aktif: true } }],
  ]) {
    const r = await reqJson(env, 'POST', urlPath, body, hdr);
    assert.equal(r.status, 200, `${label} gagal: ${JSON.stringify(r.data)}`);
  }

  const afterLic = sqlite.prepare('SELECT tier, status, aktif, sampai_tanggal, katalog, max_meja FROM licenses WHERE kode_warung = ?').get('KM-ST-TR');
  const afterAddonSet = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_KM-ST-TR').value);
  assert.equal(afterLic.tier, 'TRIAL');
  assert.equal(afterLic.status, 'aktif');
  assert.equal(afterLic.aktif, 1);
  assert.equal(afterLic.sampai_tanggal, exp, 'Masa aktif TRIAL tidak boleh berubah setelah setup operasional');
  assert.equal(afterLic.katalog, 1, 'katalog TRIAL tidak boleh hilang setelah setup operasional');
  assert.equal(afterLic.max_meja, 999999, 'max_meja TRIAL tidak boleh berubah setelah setup operasional');
  assert.deepEqual(afterAddonSet, { grow: true, laporan: true }, 'settings addons_ tidak boleh berubah');
  sqlite.close();
});

await test('6b. Pembuatan cabang baru (/api/cabang/buat) tidak mengubah addon atau masa aktif warung induk TRIAL', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const exp = addDaysYmd(today, 10);
  seedLicenseRow(sqlite, { kode: 'KM-INDUK', tier: 'TRIAL', status: 'aktif', aktif: 1, sampai: exp, katalog: 1, pinHash });
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('add_induk', 'addons_KM-INDUK', JSON.stringify({ grow: true }), now, now);

  const login = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'KM-INDUK', peran: 'bos', pin: '1234' });
  const hdr = { Authorization: 'Bearer ' + login.data.token };
  const mk = await reqJson(env, 'POST', '/api/cabang/buat', { kode_warung: 'KM-INDUK', nama_cabang: 'Cabang 2', tier: 'RM 59' }, hdr);
  assert.equal(mk.status, 200);

  const indukAfter = sqlite.prepare('SELECT tier, status, aktif, sampai_tanggal, katalog, max_meja FROM licenses WHERE kode_warung = ?').get('KM-INDUK');
  const indukAddon = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_KM-INDUK').value);
  assert.equal(indukAfter.sampai_tanggal, exp);
  assert.equal(indukAfter.katalog, 1);
  assert.equal(indukAfter.max_meja, 999999);
  assert.deepEqual(indukAddon, { grow: true });
  sqlite.close();
});

await test('6c. Aktivasi cabang berstatus setup (approvePerpanjangOrder): addon meja, katalog, dan grow yang sudah aktif saat setup', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const now = new Date().toISOString();
  seedLicenseRow(sqlite, {
    kode: 'KM-CB-SET',
    tier: 'RM 59',
    status: 'setup',
    aktif: 0,
    indukKode: 'KM-IND',
    sampai: '',
    katalog: 0,
    maxMeja: 30,
    pinHash,
  });

  // Beli & approve addon meja (+15 -> 45), katalog (0 -> 1), dan grow (settings.grow=true) saat masih status setup
  for (const [id, jenis, harga, lama, baru] of [
    ['ad_set_meja', 'meja', 10, 30, 45],
    ['ad_set_kat', 'katalog', 25, 0, 1],
    ['ad_set_grow', 'grow', 15, 0, 1],
  ]) {
    sqlite.prepare(
      'INSERT INTO addon_requests (id, kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, 'KM-CB-SET', 'bos@km-cb-set.test', jenis, jenis, lama, baru, 'Menunggu Verifikasi', today, now, now);
    await savePaymentMeta(env, 'addon', id, {
      reqId: id, type: 'addon', kode_warung: 'KM-CB-SET', jenis_addon: jenis,
      mata_uang: 'MYR', harga_paket: harga, jumlah_dibayar: harga,
      bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
    });
    const ar = await approveAddonOrder(env, { rowId: id, oleh: 'Admin' });
    assert.equal(ar.ok, true, 'Approve addon ' + jenis + ' saat setup harus berhasil: ' + JSON.stringify(ar));
  }

  const beforeAct = sqlite.prepare('SELECT tier, status, aktif, sampai_tanggal, katalog, max_meja FROM licenses WHERE kode_warung = ?').get('KM-CB-SET');
  const beforeAddon = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_KM-CB-SET').value);
  assert.equal(beforeAct.status, 'setup');
  assert.equal(beforeAct.max_meja, 45);
  assert.equal(beforeAct.katalog, 1);
  assert.equal(beforeAddon.grow, true);

  // Sekarang jalankan aktivasi/approve setup cabang (RM 59 bulanan, harga cabang RM 45)
  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pp_set_1', 'KM-CB-SET', 'bos@km-cb-set.test', 'Cabang RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_set_1', {
    reqId: 'pp_set_1', type: 'perpanjang', kode_warung: 'KM-CB-SET',
    paket: 'Cabang RM 59 (Bulanan)', tier: 'RM 59', tier_pilihan: 'RM 59',
    periode: 'bulanan', is_cabang: true,
    mata_uang: 'MYR', harga_paket: 45, jumlah_dibayar: 45,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_set_1', kode: 'KM-CB-SET', oleh: 'Admin' });
  assert.equal(ap.ok, true, 'Approve aktivasi cabang setup gagal: ' + JSON.stringify(ap));

  const afterAct = sqlite.prepare('SELECT tier, status, aktif, sampai_tanggal, katalog, max_meja, addon_expires_json FROM licenses WHERE kode_warung = ?').get('KM-CB-SET');
  const afterAddonRow = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_KM-CB-SET');
  console.log('  [INFO 6c] sebelum:', JSON.stringify(beforeAct), 'addon:', JSON.stringify(beforeAddon));
  console.log('  [INFO 6c] sesudah:', JSON.stringify(afterAct), 'addon:', JSON.stringify(afterAddonRow));

  assert.equal(afterAct.status, 'aktif');
  assert.equal(afterAct.aktif, 1);
  assert.equal(afterAct.sampai_tanggal, addDaysYmd(today, 30));
  const afterExpMap = JSON.parse(afterAct.addon_expires_json || '{}');
  assert.ok(afterExpMap.meja >= today && afterExpMap.katalog >= today && afterExpMap.grow >= today, 'addon_expires_json add-on yang masih berjalan wajib dipertahankan saat perpanjangan/aktivasi paket');
  assert.equal(afterAddonRow && JSON.parse(afterAddonRow.value).grow, true, 'Addon grow yang masih berjalan tetap aktif saat perpanjangan/aktivasi paket');
  assert.equal(afterAct.max_meja, 45, 'Addon meja (30 + 15 = 45) yang masih berjalan wajib dipertahankan saat perpanjangan/aktivasi paket');
  assert.equal(afterAct.katalog, 1, 'Addon katalog (1) yang masih berjalan wajib dipertahankan saat perpanjangan/aktivasi paket');
  sqlite.close();
});

await test('6d. Guard regresi: aktivasi cabang setup dengan turun tier (RM 99 -> RM 59) tetap reset ke bawaan RM 59', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const now = new Date().toISOString();
  seedLicenseRow(sqlite, {
    kode: 'KM-CB-DN',
    tier: 'RM 99',
    status: 'setup',
    aktif: 0,
    indukKode: 'KM-IND',
    sampai: '',
    katalog: 1,
    maxMeja: 999999,
    pinHash,
  });
  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pp_dn_1', 'KM-CB-DN', 'bos@km-cb-dn.test', 'Cabang RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_dn_1', {
    reqId: 'pp_dn_1', type: 'perpanjang', kode_warung: 'KM-CB-DN',
    paket: 'Cabang RM 59 (Bulanan)', tier: 'RM 59', tier_pilihan: 'RM 59',
    periode: 'bulanan', is_cabang: true,
    mata_uang: 'MYR', harga_paket: 45, jumlah_dibayar: 45,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_dn_1', kode: 'KM-CB-DN', oleh: 'Admin' });
  assert.equal(ap.ok, true);
  const after = sqlite.prepare('SELECT tier, status, aktif, katalog, max_meja FROM licenses WHERE kode_warung = ?').get('KM-CB-DN');
  assert.equal(after.tier, 'RM 59');
  assert.equal(after.status, 'aktif');
  assert.equal(after.max_meja, 30, 'Turun tier RM 99 -> RM 59 saat setup tetap reset max_meja ke 30');
  assert.equal(after.katalog, 0, 'Turun tier RM 99 -> RM 59 saat setup tetap reset katalog ke 0');
  sqlite.close();
});

await test('6e. Guard regresi: transisi TRIAL -> RM 59 tetap reset kuota/katalog ke bawaan RM 59', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const now = new Date().toISOString();
  seedLicenseRow(sqlite, {
    kode: 'KM-TR-UP',
    tier: 'TRIAL',
    status: 'aktif',
    aktif: 1,
    sampai: addDaysYmd(today, 5),
    katalog: 1,
    maxMeja: 999999,
    pinHash,
  });
  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pp_tr_1', 'KM-TR-UP', 'bos@km-tr-up.test', 'RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_tr_1', {
    reqId: 'pp_tr_1', type: 'perpanjang', kode_warung: 'KM-TR-UP',
    paket: 'RM 59 (Bulanan)', tier: 'RM 59',
    periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 59, jumlah_dibayar: 59,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_tr_1', kode: 'KM-TR-UP', oleh: 'Admin' });
  assert.equal(ap.ok, true);
  const after = sqlite.prepare('SELECT tier, status, aktif, katalog, max_meja FROM licenses WHERE kode_warung = ?').get('KM-TR-UP');
  assert.equal(after.tier, 'RM 59');
  assert.equal(after.max_meja, 30, 'Transisi TRIAL -> RM 59 tetap reset max_meja ke 30');
  assert.equal(after.katalog, 0, 'Transisi TRIAL -> RM 59 tetap reset katalog ke 0');
  sqlite.close();
});

console.log(`\nRINGKASAN LISENSI-KECIL: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
