import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import {
  CABANG_PRICES_RM,
  checkAddonEligibility,
  getCabangPriceRm,
  getQuotaForTier,
} from '../worker/lisensi.mjs';
import { approvePerpanjangOrder, savePaymentMeta } from '../worker/pembayaran.mjs';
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
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password',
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

function seedLicense(sqlite, {
  kode,
  tier = 'RM 29',
  periode = 'bulanan',
  status = 'aktif',
  aktif = 1,
  sampai = '2099-12-31',
  katalog = null,
  maxDapur = null,
  maxStafDapur = null,
  indukKode = '',
  negara = 'MY',
  pinHash,
}) {
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, tier, paket, periode,
      sampai_tanggal, status, aktif, induk_kode, max_kasir, max_pelayan,
      max_dapur, max_staf_dapur, max_meja, max_menu, katalog, pin_bos, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    'bos@' + kode.toLowerCase() + '.test',
    tier,
    tier + ' ' + periode,
    periode,
    sampai,
    status,
    aktif ? 1 : 0,
    indukKode,
    q.max_kasir,
    q.max_pelayan,
    maxDapur === null ? q.max_dapur : maxDapur,
    maxStafDapur === null ? q.max_staf_dapur : maxStafDapur,
    q.max_meja,
    q.max_menu,
    katalog === null ? (q.katalog ? 1 : 0) : (katalog ? 1 : 0),
    pinHash,
    now,
    now
  );
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('tz_' + kode, 'tz_' + kode, JSON.stringify({ tz: DEFAULT_SHOP_TIMEZONE }), now, now);
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('neg_' + kode, 'negara_' + kode, JSON.stringify({ negara }), now, now);
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('mu_' + kode, 'mata_uang_' + kode, JSON.stringify(negara === 'ID' ? { simbol: 'Rp', sen: '0' } : { simbol: 'RM', sen: '2' }), now, now);
}

test('A1: /api/pengaturan/save menolak katalog_aktif = 1 bila isKatalogEnabled(lis) salah', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  seedLicense(sqlite, { kode: 'A1-29', tier: 'RM 29', katalog: 1, pinHash });
  seedLicense(sqlite, { kode: 'A1-59-NO', tier: 'RM 59', katalog: 0, pinHash });
  seedLicense(sqlite, { kode: 'A1-59-OK', tier: 'RM 59', katalog: 1, pinHash });

  const hdrs = {};
  for (const k of ['A1-29', 'A1-59-NO', 'A1-59-OK']) {
    const r = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: k, peran: 'bos', pin: '1234' });
    assert.equal(r.status, 200);
    hdrs[k] = { Authorization: 'Bearer ' + r.data.token };
  }

  const r29 = await reqJson(env, 'POST', '/api/pengaturan/save', { kode_warung: 'A1-29', data: { nama_warung: 'W29', katalog_aktif: true } }, hdrs['A1-29']);
  assert.equal(r29.status, 403);

  const r59No = await reqJson(env, 'POST', '/api/pengaturan/save', { kode_warung: 'A1-59-NO', data: { nama_warung: 'W59', katalog_aktif: 1 } }, hdrs['A1-59-NO']);
  assert.equal(r59No.status, 403);

  const r59NoFalse = await reqJson(env, 'POST', '/api/pengaturan/save', { kode_warung: 'A1-59-NO', data: { nama_warung: 'W59', katalog_aktif: false } }, hdrs['A1-59-NO']);
  assert.equal(r59NoFalse.status, 200);
  assert.equal(Boolean(r59NoFalse.data.row.katalog_aktif), false);

  const r59Ok = await reqJson(env, 'POST', '/api/pengaturan/save', { kode_warung: 'A1-59-OK', data: { nama_warung: 'W59 OK', katalog_aktif: true } }, hdrs['A1-59-OK']);
  assert.equal(r59Ok.status, 200);
  assert.equal(Boolean(r59Ok.data.row.katalog_aktif), true);

  sqlite.close();
});

test('A2: checkAddonEligibility menolak add-on meja dan menu apabila tier adalah RM 99', () => {
  const lis99 = { kode_warung: 'A2-99', tier: 'RM 99' };
  assert.equal(checkAddonEligibility(lis99, 'meja').ok, false);
  assert.equal(checkAddonEligibility(lis99, 'meja').status, 403);
  assert.equal(checkAddonEligibility(lis99, 'menu').ok, false);
  assert.equal(checkAddonEligibility(lis99, 'menu').status, 403);
  assert.equal(checkAddonEligibility(lis99, 'kasir').ok, true);
  assert.equal(checkAddonEligibility(lis99, 'pelayan').ok, true);
  assert.equal(checkAddonEligibility(lis99, 'dapur').ok, true);

  const lis59 = { kode_warung: 'A2-59', tier: 'RM 59' };
  assert.equal(checkAddonEligibility(lis59, 'meja').ok, true);
  assert.equal(checkAddonEligibility(lis59, 'menu').ok, true);
});

test('A3: /api/auth/login-pin pakai max_staf_dapur untuk staf dapur dan /api/dapur/create pakai max_dapur', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  // max_dapur = 5 (ruangan), max_staf_dapur = 2 (staf) -> sengaja dibedakan!
  seedLicense(sqlite, { kode: 'A3-KED', tier: 'RM 29', maxDapur: 5, maxStafDapur: 2, pinHash });
  const now = new Date().toISOString();
  const s1Pin = await hashPin('1111');
  const s2Pin = await hashPin('2222');
  const s3Pin = await hashPin('3333');
  sqlite.prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('st1', 'A3-KED', 'Koki 1', 'Dapur', s1Pin, 'Dapur 1', now, now);
  sqlite.prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('st2', 'A3-KED', 'Koki 2', 'Dapur', s2Pin, 'Dapur 1', now, now);
  sqlite.prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('st3', 'A3-KED', 'Koki 3', 'Dapur', s3Pin, 'Dapur 1', now, now);

  const l1 = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'A3-KED', peran: 'dapur', pin: '1111' }, { 'cf-connecting-ip': '10.1.0.1' });
  const l2 = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'A3-KED', peran: 'dapur', pin: '2222' }, { 'cf-connecting-ip': '10.1.0.2' });
  const l3 = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'A3-KED', peran: 'dapur', pin: '3333' }, { 'cf-connecting-ip': '10.1.0.3' });
  assert.equal(l1.status, 200);
  assert.equal(l2.status, 200);
  assert.equal(l3.status, 403, 'Login staf dapur ke-3 wajib ditolak berdasarkan max_staf_dapur=2 meski max_dapur=5');
  assert.equal(l3.data.maxAllowed, 2);

  const lBos = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'A3-KED', peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.1.0.4' });
  const hdrBos = { Authorization: 'Bearer ' + lBos.data.token };
  for (let i = 1; i <= 5; i++) {
    const r = await reqJson(env, 'POST', '/api/dapur/create', { kode_warung: 'A3-KED', data: { nama: 'Ruang Dapur ' + i } }, hdrBos);
    assert.equal(r.status, 200, 'Ruangan dapur ke-' + i + ' boleh dibuat karena max_dapur=5');
  }
  const r6 = await reqJson(env, 'POST', '/api/dapur/create', { kode_warung: 'A3-KED', data: { nama: 'Ruang Dapur 6' } }, hdrBos);
  assert.equal(r6.status, 403);
  assert.equal(r6.data.batas, 5);

  sqlite.close();
});

test('B1: approvePerpanjangOrder menghapus kunci grow pada settings addons_<KODE> saat isDowngrade ke paket tanpa Grow', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const now = new Date().toISOString();

  // 1) Downgrade RM 99 -> RM 59 dengan addons_{grow:true} saja -> row terhapus / grow hilang
  seedLicense(sqlite, { kode: 'B1-DN59', tier: 'RM 99', sampai: addDaysYmd(today, 10), pinHash });
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('s_b1_59', 'addons_B1-DN59', JSON.stringify({ grow: true }), now, now);
  sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('pp_b1_1', 'B1-DN59', 'b@b1.test', 'RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_b1_1', {
    reqId: 'pp_b1_1', type: 'perpanjang', kode_warung: 'B1-DN59',
    paket: 'RM 59 (Bulanan)', tier: 'RM 59', periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 59, jumlah_dibayar: 59,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const ap1 = await approvePerpanjangOrder(env, { reqId: 'pp_b1_1', kode: 'B1-DN59', oleh: 'Admin' });
  assert.equal(ap1.ok, true);
  const row1 = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_B1-DN59');
  assert.equal(row1, undefined);

  // 2) Downgrade RM 59 -> RM 29 dengan flag laporan + grow: keduanya di-reset (laporan kini add-on berulang Nomor 3), key lain non-fitur tetap aman
  seedLicense(sqlite, { kode: 'B1-DN29', tier: 'RM 59', sampai: addDaysYmd(today, 10), pinHash });
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('s_b1_29', 'addons_B1-DN29', JSON.stringify({ backup: true, laporan: true, grow: true }), now, now);
  sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('pp_b1_2', 'B1-DN29', 'b@b2.test', 'RM 29 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_b1_2', {
    reqId: 'pp_b1_2', type: 'perpanjang', kode_warung: 'B1-DN29',
    paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 29, jumlah_dibayar: 29,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const ap2 = await approvePerpanjangOrder(env, { reqId: 'pp_b1_2', kode: 'B1-DN29', oleh: 'Admin' });
  assert.equal(ap2.ok, true);
  const obj2 = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_B1-DN29').value);
  assert.equal(Object.prototype.hasOwnProperty.call(obj2, 'grow'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(obj2, 'laporan'), false);
  assert.equal(obj2.backup, true);

  // 3) Perpanjang tier sama (RM 59 -> RM 59): add-on grow ikut di-reset (tidak dibawa tanpa tagihan ulang)
  seedLicense(sqlite, { kode: 'B1-SAME', tier: 'RM 59', sampai: addDaysYmd(today, 10), pinHash });
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('s_b1_same', 'addons_B1-SAME', JSON.stringify({ grow: true }), now, now);
  sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('pp_b1_3', 'B1-SAME', 'b@b3.test', 'RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_b1_3', {
    reqId: 'pp_b1_3', type: 'perpanjang', kode_warung: 'B1-SAME',
    paket: 'RM 59 (Bulanan)', tier: 'RM 59', periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 59, jumlah_dibayar: 59,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const ap3 = await approvePerpanjangOrder(env, { reqId: 'pp_b1_3', kode: 'B1-SAME', oleh: 'Admin' });
  assert.equal(ap3.ok, true);
  const row3 = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_B1-SAME');
  assert.equal(row3, undefined);

  sqlite.close();
});

test('C1: Harga cabang disamakan dengan harga paket induk (MYR & IDR kurs 3000) dan tanpa batas jumlah cabang', async () => {
  assert.deepEqual(CABANG_PRICES_RM, {
    'RM 29|bulanan': 29,
    'RM 59|bulanan': 59,
    'RM 99|bulanan': 99,
    'RM 29|tahunan': 290,
    'RM 59|tahunan': 590,
    'RM 99|tahunan': 990,
  });
  assert.equal(getCabangPriceRm('RM 29', 'bulanan'), 29);
  assert.equal(getCabangPriceRm('RM 59', 'bulanan'), 59);
  assert.equal(getCabangPriceRm('RM 99', 'bulanan'), 99);
  assert.equal(getCabangPriceRm('RM 29', 'tahunan'), 290);
  assert.equal(getCabangPriceRm('RM 59', 'tahunan'), 590);
  assert.equal(getCabangPriceRm('RM 99', 'tahunan'), 990);

  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  seedLicense(sqlite, { kode: 'C1-IND-ID', tier: 'RM 29', negara: 'ID', pinHash });
  const lBos = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: 'C1-IND-ID', peran: 'bos', pin: '1234' });
  const hdrBos = { Authorization: 'Bearer ' + lBos.data.token };

  // Buat banyak cabang tanpa batasan jumlah, harga cabang sama dengan induk & IDR ikut kurs 3000
  const expectedTiers = [
    ['RM 29', 29, 290, 87000, 870000],
    ['RM 59', 59, 590, 177000, 1770000],
    ['RM 99', 99, 990, 297000, 2970000],
    ['RM 29', 29, 290, 87000, 870000],
  ];
  for (let i = 0; i < expectedTiers.length; i++) {
    const [tier, rmBln, rmThn, idrBln, idrThn] = expectedTiers[i];
    const mk = await reqJson(env, 'POST', '/api/cabang/buat', {
      kode_warung: 'C1-IND-ID',
      nama_cabang: 'Cabang ' + (i + 1),
      tier,
    }, hdrBos);
    assert.equal(mk.status, 200);
    assert.equal(mk.data.harga_bulanan, rmBln);
    assert.equal(mk.data.harga_tahunan, rmThn);

    const kodeCb = mk.data.cabang.kode_warung;
    const cbTok = await createShopSession(env, { kode_warung: kodeCb, peran: 'bos', nama: 'BOS' });
    const cbHdr = { 'X-Shop-Token': cbTok };

    const reqBln = await reqJson(env, 'POST', '/api/perpanjang/request', {
      kode_warung: kodeCb, paket: 'Cabang ' + tier + ' (Bulanan)', tier, periode: 'bulanan',
    }, cbHdr);
    assert.equal(reqBln.status, 200);
    assert.equal(reqBln.data.harga_paket, rmBln);
    assert.equal(reqBln.data.harga_paket_tampilan, idrBln);

    const reqThn = await reqJson(env, 'POST', '/api/perpanjang/request', {
      kode_warung: kodeCb, paket: 'Cabang ' + tier + ' (Tahunan)', tier, periode: 'tahunan',
    }, cbHdr);
    assert.equal(reqThn.status, 200);
    assert.equal(reqThn.data.harga_paket, rmThn);
    assert.equal(reqThn.data.harga_paket_tampilan, idrThn);
  }

  // Cek formatPaketLabelAdmin pada bahasa-core.js untuk MY dan ID
  const ctx = {
    window: null,
    document: { documentElement: { lang: 'ms' }, addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; }, getElementById() { return null; } },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    console, Intl, Math, Number, String, Object, Array, RegExp, JSON,
    location: { reload() {}, search: '', pathname: '/' },
  };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), ctx, { filename: 'bahasa-core.js' });
  assert.equal(ctx.formatPaketLabelAdmin('Cabang RM 29 (Bulanan)', 'MY', true), 'Cabang RM 29 (Bulanan)');
  assert.equal(ctx.formatPaketLabelAdmin('Cabang RM 59 (Bulanan)', 'MY', true), 'Cabang RM 59 (Bulanan)');
  assert.equal(ctx.formatPaketLabelAdmin('Cabang RM 99 (Bulanan)', 'MY', true), 'Cabang RM 99 (Bulanan)');
  assert.ok(ctx.formatPaketLabelAdmin('Cabang RM 29 (Bulanan)', 'ID', true).includes('Rp87.000'));
  assert.ok(ctx.formatPaketLabelAdmin('Cabang RM 59 (Bulanan)', 'ID', true).includes('Rp177.000'));
  assert.ok(ctx.formatPaketLabelAdmin('Cabang RM 99 (Bulanan)', 'ID', true).includes('Rp297.000'));
  assert.ok(ctx.formatPaketLabelAdmin('Cabang RM 290 (Tahunan)', 'ID', true).includes('Rp870.000'));
  assert.ok(ctx.formatPaketLabelAdmin('Cabang RM 590 (Tahunan)', 'ID', true).includes('Rp1.770.000'));
  assert.ok(ctx.formatPaketLabelAdmin('Cabang RM 990 (Tahunan)', 'ID', true).includes('Rp2.970.000'));

  sqlite.close();
});
