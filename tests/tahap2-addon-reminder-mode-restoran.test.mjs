import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { computeAddonExpiryReminders, getQuotaForTier } from '../worker/lisensi.mjs';
import { buildNewShopSettingsEntries, resolveModeRestoran } from '../worker/toko.mjs';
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
  const pinHash = await hashPin('1234');
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    kode.toLowerCase() + '@test.local',
    pinHash,
    1,
    activeUntil,
    tier,
    'bulanan',
    tier + ' (Bulanan)',
    q.max_kasir,
    q.max_pelayan,
    q.max_dapur,
    q.max_staf_dapur,
    q.max_meja,
    q.max_menu,
    opts.max_kiosk !== undefined ? opts.max_kiosk : 0,
    opts.katalog !== undefined ? opts.katalog : q.katalog,
    opts.status || 'aktif',
    '',
    opts.addon_expires_json || '',
    opts.negara || 'ID',
    opts.mata_uang || 'IDR',
    now,
    now
  ).run();
  await env.DB.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('peng_' + kode, kode, 'Warung ' + kode, 'Buka', opts.katalog !== undefined ? opts.katalog : q.katalog, now, now).run();
}

async function callApi(env, pathname, body = {}, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const req = new Request('https://kasirmudah.test' + pathname, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function loginBos(env, kode, pin = '1234') {
  const r = await callApi(env, '/api/auth/login-pin', { kode_warung: kode, role: 'bos', pin });
  assert.equal(r.status, 200, 'login bos harus 200: ' + JSON.stringify(r.json));
  assert.ok(r.json.token, 'token bos wajib ada');
  return r.json.token;
}

function loadLicenseVm({ role = 'bos', lang = 'id', todayYmd = '2026-12-26' } = {}) {
  const storage = new Map([
    ['peran_dipilih', role],
    ['bahasa_hp', lang],
  ]);
  const elements = {
    bannerPaket: { className: '', innerHTML: '', style: { display: 'none' }, querySelector: () => null },
    bannerAddonReminder: { className: 'banner-addon-wrap no-print', innerHTML: '', hidden: true, style: { display: 'none' } },
  };
  const ctx = {
    console,
    Date,
    Math,
    JSON,
    Intl,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
    navigator: { onLine: true },
    location: { search: '', href: 'https://kasirmudah.test/bos.html' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    document: {
      getElementById: (id) => elements[id] || null,
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
  };
  ctx.window = ctx;
  ctx.window.KM_PAGE_ROLE = role;
  ctx.window.getBahasa = () => lang;
  const code = fs.readFileSync(path.join(ROOT, 'license.js'), 'utf8');
  vm.runInNewContext(code, ctx, { filename: 'license.js' });
  ctx.window.tanggalLisensiHariIni = () => todayYmd;
  ctx.window.getBahasa = () => lang;
  return { window: ctx.window, elements };
}

test('computeAddonExpiryReminders: H-7 kuning, H-3 jingga, H-1/H-0 merah, skip expired/TRIAL/Pro-included', () => {
  const today = '2026-12-26';

  const reminders = computeAddonExpiryReminders({
    kode_warung: 'KM-T2-01',
    tier: 'RM 59',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: addDaysYmd(today, 30),
    addon_expires_json: JSON.stringify({
      katalog: addDaysYmd(today, 7),
      grow: addDaysYmd(today, 3),
      layar_status: addDaysYmd(today, 1),
      pelayan: today,
      kasir: addDaysYmd(today, -1), // sudah habis -> jangan tampil
      dapur: addDaysYmd(today, 12), // > 7 hari -> belum diingatkan
      laporan: addDaysYmd(today, 2), // bawaan Business -> skip
      backup: addDaysYmd(today, 1), // termasuk semua paket -> skip
    }),
  }, DEFAULT_SHOP_TIMEZONE, today);

  assert.equal(reminders.length, 4);
  const byAddon = Object.fromEntries(reminders.map((r) => [r.addon, r]));
  assert.equal(byAddon.katalog.level, 'kuning');
  assert.equal(byAddon.katalog.sisa_hari, 7);
  assert.equal(byAddon.grow.level, 'jingga');
  assert.equal(byAddon.grow.sisa_hari, 3);
  assert.equal(byAddon.layar_status.level, 'merah');
  assert.equal(byAddon.layar_status.sisa_hari, 1);
  assert.equal(byAddon.pelayan.level, 'merah');
  assert.equal(byAddon.pelayan.sisa_hari, 0);
  assert.equal(byAddon.kasir, undefined, 'add-on sudah habis tidak boleh tampil');
  assert.equal(byAddon.dapur, undefined, 'add-on > 7 hari tidak boleh tampil');
  assert.equal(byAddon.laporan, undefined, 'fitur bawaan Business tidak boleh diingatkan');
  assert.equal(byAddon.backup, undefined, 'fitur bawaan semua paket tidak boleh diingatkan');

  // TRIAL aktif -> kosong
  const trialRes = computeAddonExpiryReminders({
    kode_warung: 'KM-TRIAL',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: addDaysYmd(today, 10),
    addon_expires_json: JSON.stringify({ layar_status: addDaysYmd(today, 1), kiosk: today }),
  }, DEFAULT_SHOP_TIMEZONE, today);
  assert.deepEqual(trialRes, []);

  // Pro tanpa Tambahan berbayar (cuma fitur bawaan Pro) -> kosong
  const proBuiltIn = computeAddonExpiryReminders({
    kode_warung: 'KM-PRO-0',
    tier: 'RM 99',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: addDaysYmd(today, 25),
    addon_expires_json: JSON.stringify({
      katalog: addDaysYmd(today, 1),
      grow: today,
      laporan: addDaysYmd(today, 3),
    }),
  }, DEFAULT_SHOP_TIMEZONE, today);
  assert.deepEqual(proBuiltIn, []);

  // Pro dengan Tambahan berbayar (kiosk & layar_status) -> tampil
  const proPaid = computeAddonExpiryReminders({
    kode_warung: 'KM-PRO-1',
    tier: 'RM 99',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: addDaysYmd(today, 25),
    addon_expires_json: JSON.stringify({
      kiosk: addDaysYmd(today, 3),
      layar_status: addDaysYmd(today, 1),
      katalog: addDaysYmd(today, 1),
    }),
  }, DEFAULT_SHOP_TIMEZONE, today);
  assert.equal(proPaid.length, 2);
  assert.deepEqual(proPaid.map((x) => x.addon), ['layar_status', 'kiosk']);
});

test('renderBannerAddonReminder: bos-only, warna H-7/H-3/H-1, tombol perpanjang langsung, bahasa id vs ms', () => {
  const today = '2026-12-26';
  const lis = {
    kode_warung: 'KM-WARUNG-1',
    tier: 'RM 59',
    aktif: true,
    status: 'aktif',
    negara: 'ID',
    sampai_tanggal: addDaysYmd(today, 28),
    addon_expires_json: JSON.stringify({
      katalog: addDaysYmd(today, 7),
      grow: addDaysYmd(today, 3),
      layar_status: addDaysYmd(today, 1),
    }),
  };

  // Bos (Indonesia)
  const bosId = loadLicenseVm({ role: 'bos', lang: 'id', todayYmd: today });
  bosId.window.renderBannerPaket(lis); // main package > 7 hari, reminder add-on tetap tampil
  const htmlId = bosId.elements.bannerAddonReminder.innerHTML;
  assert.equal(bosId.elements.bannerAddonReminder.hidden, false);
  assert.match(htmlId, /banner-addon-kuning/);
  assert.match(htmlId, /banner-addon-jingga/);
  assert.match(htmlId, /banner-addon-merah/);
  assert.match(htmlId, /banner-addon-btn-merah/);
  assert.match(htmlId, /Layar Status Pesanan/);
  assert.match(htmlId, /Grow/);
  assert.match(htmlId, /Katalog/);
  assert.match(htmlId, /tambahan\.html\?kode=KM-WARUNG-1&amp;addon=layar_status/);
  assert.match(htmlId, /Perpanjang Layar Status Pesanan/);
  assert.doesNotMatch(htmlId, /Perbaharui|tamat/i, 'bahasa id tidak boleh tercampur ms');

  // Bos (Malaysia)
  const bosMs = loadLicenseVm({ role: 'bos', lang: 'ms', todayYmd: today });
  bosMs.window.renderBannerAddonReminder({ ...lis, negara: 'MY' });
  const htmlMs = bosMs.elements.bannerAddonReminder.innerHTML;
  assert.match(htmlMs, /Perbaharui Layar Status Pesanan/);
  assert.match(htmlMs, /tamat esok/);
  assert.doesNotMatch(htmlMs, /habis besok|Perpanjang/i, 'bahasa ms tidak boleh tercampur id');

  // Kasir, Dapur, Pelayan -> tersembunyi & kosong
  for (const role of ['kasir', 'dapur', 'pelayan']) {
    const staff = loadLicenseVm({ role, lang: 'id', todayYmd: today });
    staff.window.renderBannerPaket(lis);
    assert.equal(staff.elements.bannerAddonReminder.hidden, true, role + ' tidak boleh lihat pengingat tambahan');
    assert.equal(staff.elements.bannerAddonReminder.innerHTML, '', role + ' innerHTML harus kosong');
  }

  // Trial aktif -> tersembunyi
  const trialVm = loadLicenseVm({ role: 'bos', lang: 'id', todayYmd: today });
  trialVm.window.renderBannerAddonReminder({
    ...lis,
    tier: 'TRIAL',
    addon_expires_json: JSON.stringify({ layar_status: today }),
  });
  assert.equal(trialVm.elements.bannerAddonReminder.hidden, true);
  assert.equal(trialVm.elements.bannerAddonReminder.innerHTML, '');
});

test('/api/license/check returns addon_reminders (including on cache hit) and marks expired RM 59 katalog_aktif=false', async () => {
  const { env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  await seedShop(env, 'KM-LIC-T2', {
    tier: 'RM 59',
    katalog: 1,
    addon_expires_json: JSON.stringify({
      katalog: addDaysYmd(today, -2), // sudah habis
      grow: addDaysYmd(today, 3), // H-3 jingga
      layar_status: addDaysYmd(today, 1), // H-1 merah
    }),
  });

  const first = await callApi(env, '/api/license/check', { kode_warung: 'KM-LIC-T2' });
  assert.equal(first.status, 200);
  assert.equal(first.json.lisensi.katalog_aktif, false, 'RM 59 dengan katalog lewat tanggal harus katalog_aktif=false');
  assert.ok(Array.isArray(first.json.lisensi.addon_reminders));
  assert.deepEqual(
    first.json.lisensi.addon_reminders.map((r) => ({ addon: r.addon, level: r.level })),
    [
      { addon: 'layar_status', level: 'merah' },
      { addon: 'grow', level: 'jingga' },
    ]
  );

  // Cache hit juga tetap mengembalikan addon_reminders segar
  const second = await callApi(env, '/api/license/check', { kode_warung: 'KM-LIC-T2' });
  assert.equal(second.status, 200);
  assert.ok(Array.isArray(second.json.lisensi.addon_reminders));
  assert.equal(second.json.lisensi.addon_reminders.length, 2);
});

test('mode_restoran: default warung baru Tidak Layan Diri, Layan Diri & Tidak Layan Diri sinkron, Campuran boleh beda, warung lama beda jadi Campuran', async () => {
  // 1) Default warung baru
  const entries = buildNewShopSettingsEntries('KM-NEW-1', 'ID', {}, '2026-12-26T00:00:00Z');
  const byKey = Object.fromEntries(entries.map((e) => [e.key, typeof e.value === 'string' ? JSON.parse(e.value) : e.value]));
  assert.equal(byKey['mode_restoran_KM-NEW-1'].mode_restoran, 'tidak_layan_diri');
  assert.equal(byKey['kiosk_config_KM-NEW-1'].kiosk_mode, 'pelayan');
  assert.equal(byKey['menu_qr_config_KM-NEW-1'].menu_qr_mode, 'pelayan');

  // 2) Unit test resolveModeRestoran untuk warung lama
  const legacyMixed = resolveModeRestoran({ modeRestoranRow: null, kioskCfgRow: { kiosk_mode: 'self_service' }, menuQrCfgRow: { menu_qr_mode: 'pelayan' } });
  assert.equal(legacyMixed.mode_restoran, 'campuran');
  assert.equal(legacyMixed.kiosk_mode, 'self_service');
  assert.equal(legacyMixed.menu_qr_mode, 'pelayan');
  assert.equal(legacyMixed.source, 'legacy_mixed');

  const legacyUnset = resolveModeRestoran({ modeRestoranRow: null, kioskCfgRow: null, menuQrCfgRow: null });
  assert.equal(legacyUnset.mode_restoran, 'tidak_layan_diri');
  assert.equal(legacyUnset.kiosk_mode, 'pelayan');
  assert.equal(legacyUnset.menu_qr_mode, 'pelayan');

  // 3) Integration API test
  const { env, sqlite } = createEnv();
  await seedShop(env, 'KM-MODE-1', { tier: 'RM 99', max_kiosk: 2 });
  const tok = await loginBos(env, 'KM-MODE-1');

  // Sisipkan 1 order & 1 meja untuk pastikan ganti mode tidak mengubah data lama
  const now = new Date().toISOString();
  sqlite.prepare("INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run('mj_1', 'KM-MODE-1', 'Meja 1', now, now);
  sqlite.prepare("INSERT INTO orders (id, kedai, meja, menu, qty, harga, total, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run('ord_1', 'KM-MODE-1', 'Meja 1', 'Nasi Goreng', 1, '20000', '20000', 'baru', now, now);

  // Ganti ke layan_diri -> keduanya jadi self_service
  const setSelf = await callApi(env, '/api/setting/set', {
    kode_warung: 'KM-MODE-1',
    keyPrefix: 'mode_restoran',
    data: { mode_restoran: 'layan_diri' },
  }, tok);
  assert.equal(setSelf.status, 200);
  assert.equal(setSelf.json.data.mode_restoran, 'layan_diri');
  assert.equal(setSelf.json.data.kiosk_mode, 'self_service');
  assert.equal(setSelf.json.data.menu_qr_mode, 'self_service');

  // Coba ubah kiosk_config sendirian jadi pelayan saat mode layan_diri -> ditolak 409
  const conflict = await callApi(env, '/api/setting/set', {
    kode_warung: 'KM-MODE-1',
    keyPrefix: 'kiosk_config',
    data: { kiosk_mode: 'pelayan' },
  }, tok);
  assert.equal(conflict.status, 409);

  // Ganti ke tidak_layan_diri -> keduanya jadi pelayan
  const setWaiter = await callApi(env, '/api/setting/set', {
    kode_warung: 'KM-MODE-1',
    keyPrefix: 'mode_restoran',
    data: { mode_restoran: 'tidak_layan_diri' },
  }, tok);
  assert.equal(setWaiter.status, 200);
  assert.equal(setWaiter.json.data.mode_restoran, 'tidak_layan_diri');
  assert.equal(setWaiter.json.data.kiosk_mode, 'pelayan');
  assert.equal(setWaiter.json.data.menu_qr_mode, 'pelayan');

  // Ganti ke campuran -> boleh beda
  const setMixed = await callApi(env, '/api/setting/set', {
    kode_warung: 'KM-MODE-1',
    keyPrefix: 'mode_restoran',
    data: { mode_restoran: 'campuran', kiosk_mode: 'self_service', menu_qr_mode: 'pelayan' },
  }, tok);
  assert.equal(setMixed.status, 200);
  assert.equal(setMixed.json.data.mode_restoran, 'campuran');
  assert.equal(setMixed.json.data.kiosk_mode, 'self_service');
  assert.equal(setMixed.json.data.menu_qr_mode, 'pelayan');

  // Cek data lama & kuota tidak berubah
  const mejaCount = sqlite.prepare("SELECT COUNT(*) AS c FROM mejas WHERE kedai = 'KM-MODE-1'").get().c;
  const orderCount = sqlite.prepare("SELECT COUNT(*) AS c FROM orders WHERE kedai = 'KM-MODE-1'").get().c;
  const licAfter = sqlite.prepare("SELECT tier, max_kiosk FROM licenses WHERE kode_warung = 'KM-MODE-1'").get();
  assert.equal(mejaCount, 1);
  assert.equal(orderCount, 1);
  assert.equal(licAfter.tier, 'RM 99');
  assert.equal(licAfter.max_kiosk, 2);

  // 4) Warung lama dengan pengaturan beda-beda (tanpa row mode_restoran) dibaca sebagai Campuran tanpa menimpa DB
  await seedShop(env, 'KM-OLD-MIX', { tier: 'RM 99', max_kiosk: 1 });
  const tokOld = await loginBos(env, 'KM-OLD-MIX');
  sqlite.prepare("INSERT INTO settings (id, key, value, updated_at) VALUES (?, ?, ?, ?)").run('sk1', 'kiosk_config_KM-OLD-MIX', JSON.stringify({ kiosk_mode: 'self_service' }), now);
  sqlite.prepare("INSERT INTO settings (id, key, value, updated_at) VALUES (?, ?, ?, ?)").run('sm1', 'menu_qr_config_KM-OLD-MIX', JSON.stringify({ menu_qr_mode: 'pelayan' }), now);

  const gotOld = await callApi(env, '/api/setting/get', { kode_warung: 'KM-OLD-MIX', keyPrefix: 'mode_restoran' }, tokOld);
  assert.equal(gotOld.status, 200);
  assert.equal(gotOld.json.data.mode_restoran, 'campuran');
  assert.equal(gotOld.json.data.kiosk_mode, 'self_service');
  assert.equal(gotOld.json.data.menu_qr_mode, 'pelayan');
  assert.equal(gotOld.json.data.source, 'legacy_mixed');

  const explicitRow = sqlite.prepare("SELECT value FROM settings WHERE key = 'mode_restoran_KM-OLD-MIX'").get();
  assert.equal(explicitRow, undefined, 'warung lama tidak boleh ditimpa diam-diam saat dibaca');
});

test('UI contract Tahap 2: bos.html, bos.js, tambahan.html, kiosk.html', () => {
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  const kioskHtml = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');

  // Bos: banner tambahan + mode restoran dashboard + settings + modal konfirmasi + tanpa tombol sembunyikan pelayan
  assert.match(bosHtml, /id="bannerAddonReminder"/);
  assert.match(bosHtml, /id="cardModeRestoranDash"/);
  assert.match(bosHtml, /id="cardModeRestoranBos"/);
  assert.match(bosHtml, /value="layan_diri"/);
  assert.match(bosHtml, /value="tidak_layan_diri"/);
  assert.match(bosHtml, /value="campuran"/);
  assert.match(bosHtml, /id="modalKonfirmModeRestoran"/);
  assert.doesNotMatch(bosHtml, /sembunyikan\s+pelayan|hide\s+waiter/i);
  assert.match(bosJs, /renderBannerAddonReminder/);
  assert.match(bosJs, /mintaSimpanModeRestoranBos/);
  assert.match(bosJs, /konfirmSimpanModeRestoranBos/);

  // Tambahan: mode restoran + modal konfirmasi + default KIOSK_MODE_AKTIF pelayan + highlight ?addon=
  assert.match(tambahanHtml, /id="modeRestoranSettingCard"/);
  assert.match(tambahanHtml, /id="modalKonfirmModeRestoranTmb"/);
  assert.match(tambahanHtml, /var KIOSK_MODE_AKTIF = 'pelayan';/);
  assert.match(tambahanHtml, /sorotAddonDariQuery/);

  // Kiosk default pelayan
  assert.match(kioskHtml, /kioskMode = 'pelayan'/);
});
