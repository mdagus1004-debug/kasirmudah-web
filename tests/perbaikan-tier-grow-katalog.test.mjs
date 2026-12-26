import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  checkAddonEligibility,
  checkKioskAccess,
  checkLayarStatusAccess,
  computeActiveAddons,
  findLicenseByKode,
  getEffectiveKioskQuota,
  isFeatureAddonEnabled,
  isKatalogEnabled,
  parseAddonExpiresMap,
  requireAddonFeature,
} from '../worker/lisensi.mjs';
import { getGrowAccessInfo } from '../worker/grow-nightly.mjs';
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

function seedLicense(sqlite, opts) {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, tier, periode, status, aktif,
      sampai_tanggal, negara, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, max_kiosk, katalog, addon_expires_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'bulanan', 'aktif', 1, ?, 'MY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'lic_' + opts.kode,
    opts.kode,
    'Warung ' + opts.kode,
    opts.kode.toLowerCase() + '@test.local',
    opts.tier,
    opts.sampai || addDaysYmd(today, 20),
    opts.maxKasir ?? 1,
    opts.maxPelayan ?? 3,
    opts.maxDapur ?? 3,
    opts.maxStafDapur ?? 3,
    opts.maxMeja ?? 30,
    opts.maxMenu ?? 300,
    opts.maxKiosk ?? 0,
    opts.katalog ?? 0,
    opts.addonExpiresJson || '',
    now,
    now
  );
}

function seedAddonSettings(sqlite, kode, obj) {
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('set_addon_' + kode, 'addons_' + kode, JSON.stringify(obj), now, now);
}

async function seedPerpanjang(sqlite, env, reqId, kode, targetTier, hargaRm) {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(reqId, kode, kode.toLowerCase() + '@test.local', `${targetTier} (Bulanan)`, 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', reqId, {
    reqId,
    type: 'perpanjang',
    kode_warung: kode,
    paket: `${targetTier} (Bulanan)`,
    tier: targetTier,
    periode: 'bulanan',
    mata_uang: 'MYR',
    harga_paket: hargaRm,
    jumlah_dibayar: hargaRm,
    bukti_bayar: VALID_TINY_PNG,
    status: 'Menunggu Verifikasi',
  });
}

test('Test 1: RM 59 + Grow aktif turun ke RM 29 -> Grow wajib mati walau tanggal belum expired', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const futureExp = addDaysYmd(today, 25);

  // Guard langsung di isFeatureAddonEnabled pada objek RM 29 dengan addon_expires_json.grow >= today.
  const staleRm29 = {
    kode_warung: 'TG-1A',
    tier: 'RM 29',
    aktif: 1,
    status: 'aktif',
    sampai_tanggal: futureExp,
    negara: 'MY',
    addon_expires_json: JSON.stringify({ grow: futureExp }),
  };
  assert.equal(isFeatureAddonEnabled(staleRm29, { grow: true }, 'grow', DEFAULT_SHOP_TIMEZONE, true, 'MY'), false);

  // Skenario downgrade RM 59 -> RM 29 lewat approvePerpanjangOrder.
  seedLicense(sqlite, {
    kode: 'TG-1B',
    tier: 'RM 59',
    addonExpiresJson: JSON.stringify({ grow: futureExp }),
  });
  seedAddonSettings(sqlite, 'TG-1B', { grow: true });
  await seedPerpanjang(sqlite, env, 'pp_tg1', 'TG-1B', 'RM 29', 29);

  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_tg1', kode: 'TG-1B', oleh: 'Admin' });
  assert.equal(ap.ok, true);

  const lisAfter = await findLicenseByKode(env, 'TG-1B');
  assert.equal(lisAfter.tier, 'RM 29');
  const expMapAfter = parseAddonExpiresMap(lisAfter.addon_expires_json);
  assert.equal(expMapAfter.grow, undefined, 'addon_expires_json.grow harus dihapus saat turun ke RM 29');

  const settingAfter = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_TG-1B');
  assert.equal(settingAfter, undefined, 'settings addons_<KODE>.grow harus dihapus saat turun ke RM 29');

  const growAccess = await getGrowAccessInfo(env, 'TG-1B');
  assert.equal(growAccess.open, false, 'Grow tidak boleh terbuka di RM 29');
  assert.equal(growAccess.addons.fitur.grow, false);
  sqlite.close();
});

test('Test 2: RM 59 + Katalog aktif turun ke RM 29 -> katalog_aktif false & licenses.katalog 0', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const futureExp = addDaysYmd(today, 25);

  // Guard langsung di computeActiveAddons pada baris RM 29 yang masih punya lis.katalog = 1.
  const staleRm29 = {
    kode_warung: 'TG-2A',
    tier: 'RM 29',
    aktif: 1,
    status: 'aktif',
    katalog: 1,
    sampai_tanggal: futureExp,
    negara: 'MY',
    addon_expires_json: JSON.stringify({ katalog: futureExp }),
  };
  assert.equal(isKatalogEnabled(staleRm29), false);
  const staleAddons = computeActiveAddons(staleRm29, {}, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(staleAddons.fitur.katalog, false, 'computeActiveAddons tidak boleh bypass isKatalogEnabled lewat lis.katalog === 1');

  // Skenario downgrade RM 59 -> RM 29 lewat approvePerpanjangOrder.
  const now = new Date().toISOString();
  seedLicense(sqlite, {
    kode: 'TG-2B',
    tier: 'RM 59',
    katalog: 1,
    addonExpiresJson: JSON.stringify({ katalog: futureExp }),
  });
  sqlite.prepare(
    'INSERT INTO addon_requests (id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, status, sampai_tanggal, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ar_kat_2b', 'TG-2B', 'katalog', 0, 1, 'Aktif', futureExp, now, now);
  await seedPerpanjang(sqlite, env, 'pp_tg2', 'TG-2B', 'RM 29', 29);

  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_tg2', kode: 'TG-2B', oleh: 'Admin' });
  assert.equal(ap.ok, true);

  const rowAfter = sqlite.prepare('SELECT tier, katalog, addon_expires_json FROM licenses WHERE kode_warung = ?').get('TG-2B');
  assert.equal(rowAfter.tier, 'RM 29');
  assert.equal(rowAfter.katalog, 0, 'licenses.katalog harus 0 saat turun ke RM 29');
  assert.equal(parseAddonExpiresMap(rowAfter.addon_expires_json).katalog, undefined, 'addon_expires_json.katalog harus dihapus saat turun ke RM 29');

  const lisAfter = await findLicenseByKode(env, 'TG-2B');
  const activeAfter = computeActiveAddons(lisAfter, {}, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(activeAfter.fitur.katalog, false);
  assert.equal(isKatalogEnabled(lisAfter), false);
  sqlite.close();
});

test('Test 3: RM 59 + Grow + Katalog + Layar turun ke RM 29 -> Grow & Katalog mati, Layar tetap jalan', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const futureExp = addDaysYmd(today, 22);
  const now = new Date().toISOString();

  seedLicense(sqlite, {
    kode: 'TG-3',
    tier: 'RM 59',
    katalog: 1,
    addonExpiresJson: JSON.stringify({ grow: futureExp, katalog: futureExp, layar_status: futureExp }),
  });
  seedAddonSettings(sqlite, 'TG-3', { grow: true, layar_status: true });
  sqlite.prepare(
    'INSERT INTO addon_requests (id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, status, sampai_tanggal, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ar_kat_3', 'TG-3', 'katalog', 0, 1, 'Aktif', futureExp, now, now);
  await seedPerpanjang(sqlite, env, 'pp_tg3', 'TG-3', 'RM 29', 29);

  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_tg3', kode: 'TG-3', oleh: 'Admin' });
  assert.equal(ap.ok, true);

  const lisAfter = await findLicenseByKode(env, 'TG-3');
  const expMapAfter = parseAddonExpiresMap(lisAfter.addon_expires_json);
  assert.equal(lisAfter.tier, 'RM 29');
  assert.equal(lisAfter.katalog, 0);
  assert.equal(expMapAfter.grow, undefined);
  assert.equal(expMapAfter.katalog, undefined);
  assert.equal(expMapAfter.layar_status, futureExp, 'addon_expires_json.layar_status harus tetap dipertahankan');

  const settingAfter = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_TG-3').value);
  assert.equal(settingAfter.grow, undefined);
  assert.equal(settingAfter.layar_status, true);

  const addonsAfter = computeActiveAddons(lisAfter, settingAfter, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(addonsAfter.fitur.grow, false);
  assert.equal(addonsAfter.fitur.katalog, false);
  assert.equal(addonsAfter.fitur.layar_status, true);

  const layarRes = await checkLayarStatusAccess(env, 'TG-3');
  assert.equal(layarRes.ok, true, 'Layar Status harus tetap aktif di RM 29 bila belum expired');
  sqlite.close();
});

test('Test 4: RM 99 + Grow/Katalog gratis turun ke RM 59 -> tidak gratis lagi, wajib beli sebagai add-on', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const futureExp = addDaysYmd(today, 20);

  // Kasus A: RM 99 dengan fitur gratis (tanpa addon_expires_json berbayar) turun ke RM 59.
  seedLicense(sqlite, {
    kode: 'TG-4A',
    tier: 'RM 99',
    katalog: 1,
    addonExpiresJson: '',
  });
  await seedPerpanjang(sqlite, env, 'pp_tg4a', 'TG-4A', 'RM 59', 59);
  const apA = await approvePerpanjangOrder(env, { reqId: 'pp_tg4a', kode: 'TG-4A', oleh: 'Admin' });
  assert.equal(apA.ok, true);

  const lisA = await findLicenseByKode(env, 'TG-4A');
  assert.equal(lisA.tier, 'RM 59');
  assert.equal(lisA.katalog, 0, 'Katalog gratis dari Pro tidak boleh tetap gratis di RM 59');
  assert.equal(isKatalogEnabled(lisA), false);
  assert.equal(isFeatureAddonEnabled(lisA, {}, 'grow', DEFAULT_SHOP_TIMEZONE, true, 'MY'), false);
  const addonsA = computeActiveAddons(lisA, {}, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(addonsA.fitur.katalog, false);
  assert.equal(addonsA.fitur.grow, false);

  // Di RM 59, pemilik boleh membeli Grow dan Katalog sebagai add-on berbayar.
  assert.equal(checkAddonEligibility(lisA, 'grow', {}, 'MY', DEFAULT_SHOP_TIMEZONE).ok, true);
  assert.equal(checkAddonEligibility(lisA, 'katalog', {}, 'MY', DEFAULT_SHOP_TIMEZONE).ok, true);

  // Kasus B: RM 99 yang membawa masa aktif berbayar Grow & Katalog lalu turun ke RM 59 tetap dipertahankan sampai expired.
  const now = new Date().toISOString();
  seedLicense(sqlite, {
    kode: 'TG-4B',
    tier: 'RM 99',
    katalog: 1,
    addonExpiresJson: JSON.stringify({ grow: futureExp, katalog: futureExp }),
  });
  seedAddonSettings(sqlite, 'TG-4B', { grow: true });
  sqlite.prepare(
    'INSERT INTO addon_requests (id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, status, sampai_tanggal, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ar_kat_4b', 'TG-4B', 'katalog', 0, 1, 'Aktif', futureExp, now, now);
  await seedPerpanjang(sqlite, env, 'pp_tg4b', 'TG-4B', 'RM 59', 59);
  const apB = await approvePerpanjangOrder(env, { reqId: 'pp_tg4b', kode: 'TG-4B', oleh: 'Admin' });
  assert.equal(apB.ok, true);

  const lisB = await findLicenseByKode(env, 'TG-4B');
  const setB = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_TG-4B').value);
  const expB = parseAddonExpiresMap(lisB.addon_expires_json);
  assert.equal(lisB.tier, 'RM 59');
  assert.equal(lisB.katalog, 1, 'Katalog berbayar aktif tetap dipertahankan di RM 59');
  assert.equal(expB.katalog, futureExp);
  assert.equal(expB.grow, futureExp);
  assert.equal(setB.grow, true);
  assert.equal(isFeatureAddonEnabled(lisB, setB, 'grow', DEFAULT_SHOP_TIMEZONE, true, 'MY'), true);
  sqlite.close();
});

test('Test 5: RM 99 + Kiosk + Layar turun ke RM 29 -> Kiosk mati & tanggal Kiosk bersih, Layar tetap jalan', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const futureExp = addDaysYmd(today, 24);
  const now = new Date().toISOString();

  seedLicense(sqlite, {
    kode: 'TG-5',
    tier: 'RM 99',
    maxKiosk: 2,
    katalog: 1,
    addonExpiresJson: JSON.stringify({ kiosk: futureExp, layar_status: futureExp }),
  });
  seedAddonSettings(sqlite, 'TG-5', { layar_status: true });
  sqlite.prepare(
    'INSERT INTO addon_requests (id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, status, sampai_tanggal, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ar_kiosk_5', 'TG-5', 'kiosk', 0, 2, 'Aktif', futureExp, now, now);
  await seedPerpanjang(sqlite, env, 'pp_tg5', 'TG-5', 'RM 29', 29);

  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_tg5', kode: 'TG-5', oleh: 'Admin' });
  assert.equal(ap.ok, true);

  const lisAfter = await findLicenseByKode(env, 'TG-5');
  const expAfter = parseAddonExpiresMap(lisAfter.addon_expires_json);
  assert.equal(lisAfter.tier, 'RM 29');
  assert.equal(lisAfter.max_kiosk, 0);
  assert.equal(expAfter.kiosk, undefined, 'addon_expires_json.kiosk harus dibersihkan saat turun dari RM 99');
  assert.equal(expAfter.layar_status, futureExp, 'addon_expires_json.layar_status harus tetap ada');
  assert.equal(getEffectiveKioskQuota(lisAfter, DEFAULT_SHOP_TIMEZONE), 0);

  const kioskRes = await checkKioskAccess(env, 'TG-5', 'Kiosk1');
  assert.equal(kioskRes.ok, false);
  assert.equal(kioskRes.status, 403);
  assert.equal(kioskRes.code, 'KIOSK_TIER_FORBIDDEN');

  const layarRes = await checkLayarStatusAccess(env, 'TG-5');
  assert.equal(layarRes.ok, true);
  sqlite.close();
});

test('Test 6 (minor): Teks error requireAddonFeature sesuai tier add-on', async () => {
  const { sqlite, env } = createEnv();
  seedLicense(sqlite, { kode: 'TG-6', tier: 'RM 29', katalog: 0 });

  const layarErr = await requireAddonFeature(env, 'TG-6', 'layar_status');
  assert.equal(layarErr.ok, false);
  assert.equal(/Pro/i.test(layarErr.error), false, 'Pesan error layar_status tidak boleh menyebut Pro');
  assert.match(layarErr.error, /add-on Layar Status Pesanan aktif/i);

  const growErr = await requireAddonFeature(env, 'TG-6', 'grow');
  assert.equal(growErr.ok, false);
  assert.match(growErr.error, /Pro/i);
  assert.match(growErr.error, /Business/i);

  const katErr = await requireAddonFeature(env, 'TG-6', 'katalog', 'Katalog');
  assert.equal(katErr.ok, false);
  assert.match(katErr.error, /Pro/i);
  assert.match(katErr.error, /Business/i);

  const noEnvLayarErr = await requireAddonFeature(null, '', 'layar_status');
  assert.equal(/Pro/i.test(noEnvLayarErr.error), false);
  sqlite.close();
});
