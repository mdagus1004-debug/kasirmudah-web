import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import {
  ADDON_DURATION_DAYS,
  ADDON_PRICES_RM,
  getQuotaForTier,
  parseAddonExpiresMap,
} from '../worker/lisensi.mjs';
import {
  approveAddonOrder,
  approvePerpanjangOrder,
  expireOverdueAddons,
  savePaymentMeta,
} from '../worker/pembayaran.mjs';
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

function seedLicense(sqlite, { kode, tier = 'RM 59', sampai, pinHash, negara = 'MY', mataUang = 'MYR' }) {
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    kode.toLowerCase() + '@test.local',
    pinHash,
    1,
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
    q.katalog ? 1 : 0,
    'aktif',
    '',
    '',
    negara,
    mataUang,
    now,
    now
  );
}

function ymdToCronTimeMs(ymd) {
  return Date.parse(ymd + 'T04:00:00Z');
}

async function buyAndApproveAddon(env, kode, token, jenis, today) {
  const harga = ADDON_PRICES_RM[jenis];
  const rReq = await reqJson(
    env,
    'POST',
    '/api/addon/request',
    { kode_warung: kode, jenis_addon: jenis },
    { Authorization: 'Bearer ' + token }
  );
  assert.equal(rReq.status, 200, 'request addon ' + jenis + ' gagal: ' + JSON.stringify(rReq.data));
  const rowId = (rReq.data.row && rReq.data.row.id) || rReq.data.reqId || rReq.data.id;
  assert.ok(rowId, 'reqId wajib ada untuk addon ' + jenis + ': ' + JSON.stringify(rReq.data));

  const rProof = await reqJson(
    env,
    'POST',
    '/api/payment/submit-proof',
    {
      type: 'addon',
      reqId: rowId,
      kode_warung: kode,
      bukti_bayar: VALID_TINY_PNG,
      jumlah_dibayar: harga,
      tanggal_bayar: today,
    },
    { Authorization: 'Bearer ' + token }
  );
  assert.equal(rProof.status, 200, 'submit proof addon ' + jenis + ' gagal: ' + JSON.stringify(rProof.data));

  const ap = await approveAddonOrder(env, { rowId, oleh: 'Admin' });
  assert.equal(ap.ok, true, 'approve addon ' + jenis + ' gagal: ' + JSON.stringify(ap));
  return { rowId, ap };
}

test('Nomor 1 - Beli 7 add-on & cek masa berlaku 30 hari (harga tidak berubah)', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const expectedExp = addDaysYmd(today, 30);

  assert.equal(ADDON_DURATION_DAYS, 30);
  assert.deepEqual(
    {
      pelayan: ADDON_PRICES_RM.pelayan,
      kasir: ADDON_PRICES_RM.kasir,
      dapur: ADDON_PRICES_RM.dapur,
      meja: ADDON_PRICES_RM.meja,
      menu: ADDON_PRICES_RM.menu,
      katalog: ADDON_PRICES_RM.katalog,
      grow: ADDON_PRICES_RM.grow,
    },
    { pelayan: 10, kasir: 15, dapur: 15, meja: 10, menu: 5, katalog: 25, grow: 15 }
  );

  const kode = 'N1-ALL7';
  seedLicense(sqlite, { kode, tier: 'RM 59', sampai: addDaysYmd(today, 60), pinHash });
  const token = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'Bos' });
  const allAddons = ['pelayan', 'kasir', 'dapur', 'meja', 'menu', 'katalog', 'grow'];

  for (const jenis of allAddons) {
    const { rowId, ap } = await buyAndApproveAddon(env, kode, token, jenis, today);
    assert.equal(ap.data.durasi_hari, 30);
    assert.equal(ap.data.sampai_tanggal, expectedExp);
    const reqRow = sqlite.prepare('SELECT status, sampai_tanggal FROM addon_requests WHERE id = ?').get(rowId);
    assert.equal(reqRow.status, 'Aktif');
    assert.equal(reqRow.sampai_tanggal, expectedExp, 'addon_requests.sampai_tanggal wajib 30 hari untuk ' + jenis);
  }

  const lis = sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kode);
  const base = getQuotaForTier('RM 59', kode);
  assert.equal(lis.max_pelayan, base.max_pelayan + 1);
  assert.equal(lis.max_kasir, base.max_kasir + 1);
  assert.equal(lis.max_dapur, base.max_dapur + 1);
  assert.equal(lis.max_staf_dapur, base.max_staf_dapur + 1);
  assert.equal(lis.max_meja, base.max_meja + 15);
  assert.equal(lis.max_menu, base.max_menu + 100);
  assert.equal(lis.katalog, 1);

  const expMap = parseAddonExpiresMap(lis.addon_expires_json);
  for (const jenis of allAddons) {
    assert.equal(expMap[jenis], expectedExp, 'licenses.addon_expires_json[' + jenis + '] wajib 30 hari');
  }

  const addonSet = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_' + kode).value);
  assert.equal(addonSet.grow, true);

  sqlite.close();
});

test('Nomor 1 - Perpanjangan paket tanpa add-on tidak membawa add-on & tidak dibangkitkan cron', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const now = new Date().toISOString();

  // Kasus A: RM 59 -> RM 59 (tier sama)
  const kodeSame = 'N1-REN59';
  seedLicense(sqlite, { kode: kodeSame, tier: 'RM 59', sampai: addDaysYmd(today, 5), pinHash });
  const tokSame = await createShopSession(env, { kode_warung: kodeSame, peran: 'bos', nama: 'Bos' });
  for (const jenis of ['pelayan', 'kasir', 'dapur', 'meja', 'menu', 'katalog', 'grow']) {
    await buyAndApproveAddon(env, kodeSame, tokSame, jenis, today);
  }
  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pp_n1_same', kodeSame, 'bos@n1.test', 'RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_n1_same', {
    reqId: 'pp_n1_same', type: 'perpanjang', kode_warung: kodeSame,
    paket: 'RM 59 (Bulanan)', tier: 'RM 59', periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 59, jumlah_dibayar: 59,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const apSame = await approvePerpanjangOrder(env, { reqId: 'pp_n1_same', kode: kodeSame, oleh: 'Admin' });
  assert.equal(apSame.ok, true);

  const lisSame = sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kodeSame);
  const base59 = getQuotaForTier('RM 59', kodeSame);
  assert.equal(lisSame.max_pelayan, base59.max_pelayan + 1);
  assert.equal(lisSame.max_kasir, base59.max_kasir + 1);
  assert.equal(lisSame.max_dapur, base59.max_dapur + 1);
  assert.equal(lisSame.max_staf_dapur, base59.max_staf_dapur + 1);
  assert.equal(lisSame.max_meja, base59.max_meja + 15);
  assert.equal(lisSame.max_menu, base59.max_menu + 100);
  assert.equal(lisSame.katalog, 1);
  const expSame = parseAddonExpiresMap(lisSame.addon_expires_json);
  assert.ok(expSame.meja >= today && expSame.katalog >= today && expSame.grow >= today);
  assert.equal(JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_' + kodeSame).value).grow, true);

  // Kasus B: RM 29 -> RM 59 (upgrade)
  const kodeUp = 'N1-UP59';
  seedLicense(sqlite, { kode: kodeUp, tier: 'RM 29', sampai: addDaysYmd(today, 5), pinHash });
  const tokUp = await createShopSession(env, { kode_warung: kodeUp, peran: 'bos', nama: 'Bos' });
  await buyAndApproveAddon(env, kodeUp, tokUp, 'meja', today);
  await buyAndApproveAddon(env, kodeUp, tokUp, 'kasir', today);
  await buyAndApproveAddon(env, kodeUp, tokUp, 'dapur', today);
  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pp_n1_up', kodeUp, 'bos@n1up.test', 'RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_n1_up', {
    reqId: 'pp_n1_up', type: 'perpanjang', kode_warung: kodeUp,
    paket: 'RM 59 (Bulanan)', tier: 'RM 59', periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 59, jumlah_dibayar: 59,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });
  const apUp = await approvePerpanjangOrder(env, { reqId: 'pp_n1_up', kode: kodeUp, oleh: 'Admin' });
  assert.equal(apUp.ok, true);

  const lisUp = sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kodeUp);
  assert.equal(lisUp.max_meja, base59.max_meja + 15);
  assert.equal(lisUp.max_kasir, base59.max_kasir + 1);
  assert.equal(lisUp.max_dapur, base59.max_dapur + 1);
  assert.equal(lisUp.max_staf_dapur, base59.max_staf_dapur + 1);
  assert.equal(lisUp.katalog, 0);
  const expUp = parseAddonExpiresMap(lisUp.addon_expires_json);
  assert.ok(expUp.meja >= today && expUp.kasir >= today && expUp.dapur >= today);

  // Pastikan cron setelah masa berlaku 30 hari tetap mereset add-on ke bawaan tier
  await expireOverdueAddons(env, { now: ymdToCronTimeMs(addDaysYmd(today, 35)) });
  const lisAfterCron = sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kodeSame);
  assert.equal(lisAfterCron.max_meja, base59.max_meja);
  assert.equal(lisAfterCron.katalog, 0);
  assert.equal(lisAfterCron.addon_expires_json, '');

  sqlite.close();
});

test('Nomor 1 - Kedaluwarsa add-on lewat cron setelah 30 hari & pembelian bertumpuk', async () => {
  const { sqlite, env } = createEnv();
  const pinHash = await hashPin('1234');
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const expDay = addDaysYmd(today, 30);
  const kode = 'N1-EXP';
  seedLicense(sqlite, { kode, tier: 'RM 59', sampai: addDaysYmd(today, 90), pinHash });
  const token = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'Bos' });

  for (const jenis of ['pelayan', 'kasir', 'dapur', 'meja', 'menu', 'katalog', 'grow']) {
    await buyAndApproveAddon(env, kode, token, jenis, today);
  }
  const base59 = getQuotaForTier('RM 59', kode);

  // Hari ke-29 dan hari ke-30: add-on masih aktif, tidak boleh di-reset
  for (const offset of [29, 30]) {
    const waits = [];
    await worker.scheduled(
      { cron: '0 * * * *', scheduledTime: ymdToCronTimeMs(addDaysYmd(today, offset)) },
      env,
      { waitUntil(p) { waits.push(Promise.resolve(p)); } }
    );
    await Promise.all(waits);
    const lisMid = sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kode);
    assert.equal(lisMid.max_meja, base59.max_meja + 15, 'hari +' + offset + ' meja harus tetap aktif');
    assert.equal(lisMid.katalog, 1, 'hari +' + offset + ' katalog harus tetap aktif');
    assert.ok(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_' + kode));
  }

  // Hari ke-31: seluruh 7 add-on kedaluwarsa & kembali ke kuota dasar RM 59
  const waits31 = [];
  await worker.scheduled(
    { cron: '0 * * * *', scheduledTime: ymdToCronTimeMs(addDaysYmd(today, 31)) },
    env,
    { waitUntil(p) { waits31.push(Promise.resolve(p)); } }
  );
  await Promise.all(waits31);

  const lisAfter = sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kode);
  assert.equal(lisAfter.max_pelayan, base59.max_pelayan);
  assert.equal(lisAfter.max_kasir, base59.max_kasir);
  assert.equal(lisAfter.max_dapur, base59.max_dapur);
  assert.equal(lisAfter.max_staf_dapur, base59.max_staf_dapur);
  assert.equal(lisAfter.max_meja, base59.max_meja);
  assert.equal(lisAfter.max_menu, base59.max_menu);
  assert.equal(lisAfter.katalog, 0);
  assert.equal(lisAfter.addon_expires_json, '');
  assert.equal(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_' + kode), undefined);
  const logRow = sqlite.prepare('SELECT aksi, dari, ke FROM logs WHERE kedai = ? AND aksi = ?').get(kode, 'ADDON_KEDALUWARSA');
  assert.ok(logRow, 'log ADDON_KEDALUWARSA wajib tercatat');
  assert.ok(logRow.dari.includes(expDay));

  // Pembelian bertumpuk: paket #1 berakhir di hari +20 (disimulasikan lewat UPDATE), paket #2 berakhir di hari +30
  const kodeStack = 'N1-STACK';
  seedLicense(sqlite, { kode: kodeStack, tier: 'RM 59', sampai: addDaysYmd(today, 90), pinHash });
  const tokStack = await createShopSession(env, { kode_warung: kodeStack, peran: 'bos', nama: 'Bos' });
  const p1 = await buyAndApproveAddon(env, kodeStack, tokStack, 'meja', today);
  const p2 = await buyAndApproveAddon(env, kodeStack, tokStack, 'meja', today);
  const earlyExp = addDaysYmd(today, 20);
  sqlite.prepare('UPDATE addon_requests SET sampai_tanggal = ? WHERE id = ?').run(earlyExp, p1.rowId);

  // Hari +21: paket #1 gugur (60 -> 45), paket #2 tetap aktif hingga hari +30
  await expireOverdueAddons(env, { now: ymdToCronTimeMs(addDaysYmd(today, 21)) });
  const lisStackMid = sqlite.prepare('SELECT max_meja, addon_expires_json FROM licenses WHERE kode_warung = ?').get(kodeStack);
  assert.equal(lisStackMid.max_meja, base59.max_meja + 15);
  assert.equal(parseAddonExpiresMap(lisStackMid.addon_expires_json).meja, expDay);

  // Hari +31: paket #2 gugur (45 -> 30)
  await expireOverdueAddons(env, { now: ymdToCronTimeMs(addDaysYmd(today, 31)) });
  const lisStackEnd = sqlite.prepare('SELECT max_meja, addon_expires_json FROM licenses WHERE kode_warung = ?').get(kodeStack);
  assert.equal(lisStackEnd.max_meja, base59.max_meja);
  assert.equal(lisStackEnd.addon_expires_json, '');
  const p2Row = sqlite.prepare('SELECT sampai_tanggal FROM addon_requests WHERE id = ?').get(p2.rowId);
  assert.equal(p2Row.sampai_tanggal, expDay);

  sqlite.close();
});
