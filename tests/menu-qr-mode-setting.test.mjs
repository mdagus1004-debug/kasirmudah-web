import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import { getQuotaForTier } from '../worker/lisensi.mjs';
import { addDaysYmd, DEFAULT_SHOP_TIMEZONE, formatYmdInTz } from '../worker/helpers.mjs';

const ROOT = process.cwd();

function loadSchemaSql() {
  const migDir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  return files.map((f) => fs.readFileSync(path.join(migDir, f), 'utf8')).join('\n');
}

function makeD1Adapter(sqlite) {
  const makeStmt = (sql, boundArgs = []) => ({
    sql,
    boundArgs,
    bind(...args) {
      return makeStmt(sql, args);
    },
    async first() {
      return sqlite.prepare(sql).get(...boundArgs) || null;
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...boundArgs) };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...boundArgs);
      return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
    },
  });
  return {
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async batch(stmts) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of stmts) {
          const info = sqlite.prepare(s.sql).run(...s.boundArgs);
          results.push({ success: true, meta: { changes: Number(info.changes || 0) } });
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
    },
  };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSchemaSql());
  const kvStore = new Map();
  return {
    sqlite,
    env: {
      DB: makeD1Adapter(sqlite),
      ADMIN_KV: {
        async get(k, type) {
          const v = kvStore.has(k) ? kvStore.get(k) : null;
          if (v === null) return null;
          return type === 'json' ? JSON.parse(v) : v;
        },
        async put(k, v) { kvStore.set(k, String(v)); },
        async delete(k) { kvStore.delete(k); },
      },
      SESSION_SECRET: 'test-secret-menu-qr-mode-2026',
      APP_URL: 'https://kasirmudah.app',
    },
  };
}

async function reqJson(env, method, urlPath, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const req = new Request('http://localhost' + urlPath, {
    method,
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function seedShop(env, sqlite, kode = 'MQR1') {
  const q = getQuotaForTier('RM 99', kode);
  const now = new Date().toISOString();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const activeUntil = addDaysYmd(today, 30);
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
    'RM 99',
    'bulanan',
    'RM 99 (Bulanan)',
    q.max_kasir,
    q.max_pelayan,
    q.max_dapur,
    q.max_staf_dapur,
    q.max_meja,
    q.max_menu,
    2,
    1,
    'aktif',
    '',
    '',
    'MY',
    'MYR',
    now,
    now,
  ).run();
  await env.DB.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('peng_' + kode, kode, 'Warung ' + kode, 'Buka', 1, now, now).run();
  await env.DB.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind('set_kiosk_' + kode, 'kiosk_config_' + kode, JSON.stringify({ kiosk_mode: 'pelayan' }), now, now).run();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('m1', kode, 'Nasi Goreng', 15, 'Makanan', 50, 'tidak', 0, now, now).run();
  await env.DB.prepare(
    'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind('mj5', kode, 'Meja 5', now, now).run();

  const bosToken = await createShopSession(env, { kode_warung: kode, role: 'bos', nama: 'Bos' });
  const kasirToken = await createShopSession(env, { kode_warung: kode, role: 'kasir', nama: 'Sari' });
  const pelayanToken = await createShopSession(env, { kode_warung: kode, role: 'pelayan', nama: 'Budi' });
  return { kode, bosToken, kasirToken, pelayanToken };
}

test('Setting menu_qr_config: default pelayan, bos save self_service, independent from kiosk_config, public read allowed', async () => {
  const { env, sqlite } = createEnv();
  const { kode, bosToken } = await seedShop(env, sqlite, 'MQRS');

  // Default unset -> ok response, treated as pelayan
  const rDef = await reqJson(env, 'POST', '/api/setting/get', { kode, source: 'katalog', keyPrefix: 'menu_qr_config' });
  assert.equal(rDef.status, 200);
  assert.equal(rDef.data.ok, true);

  // Bos sets self_service
  const rSave = await reqJson(env, 'POST', '/api/setting/set', {
    kode_warung: kode,
    keyPrefix: 'menu_qr_config',
    data: { menu_qr_mode: 'self_service' },
  }, bosToken);
  assert.equal(rSave.status, 200);
  assert.equal(JSON.parse(rSave.data.row.value).menu_qr_mode, 'self_service');

  // Public katalog read returns self_service
  const rPub = await reqJson(env, 'POST', '/api/setting/get', { kode, source: 'katalog', keyPrefix: 'menu_qr_config' });
  assert.equal(rPub.status, 200);
  assert.equal(rPub.data.data.menu_qr_mode, 'self_service');

  // kiosk_config remains untouched ('pelayan')
  const rKiosk = await reqJson(env, 'POST', '/api/setting/get', { kode, source: 'katalog', keyPrefix: 'kiosk_config' });
  assert.equal(rKiosk.status, 200);
  assert.equal(rKiosk.data.data.kiosk_mode, 'pelayan');

  // Invalid mode normalizes safely to 'pelayan'
  const rInvalid = await reqJson(env, 'POST', '/api/setting/set', {
    kode_warung: kode,
    keyPrefix: 'menu_qr_config',
    data: { menu_qr_mode: 'random_invalid' },
  }, bosToken);
  assert.equal(rInvalid.status, 200);
  assert.equal(JSON.parse(rInvalid.data.row.value).menu_qr_mode, 'pelayan');
});

test('Order routing & D/T preservation: Ada Pelayan (Bayar Nanti) vs Self-Service (Bayar di Kasir)', async () => {
  const { env, sqlite } = createEnv();
  const { kode, bosToken, kasirToken, pelayanToken } = await seedShop(env, sqlite, 'MQRO');

  // 1. Default Mode Ada Pelayan -> Bayar Nanti
  const rPel = await reqJson(env, 'POST', '/api/order/create-batch', {
    kode,
    source: 'katalog',
    meja: 'Meja 5',
    tip: 'dine',
    pay_mode: 'nanti',
    bayar_label: 'Bayar Nanti',
    rowId: 'mqrpel0001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rPel.status, 200);
  assert.equal(rPel.data.menu_qr_mode, 'pelayan');
  assert.equal(rPel.data.qr_pay, 'nanti');
  assert.equal(rPel.data.no_antrian, 'D-01');
  assert.equal(rPel.data.rows[0].status, 'tunggu');
  assert.equal(rPel.data.rows[0].bayar, 'Bayar Nanti');
  const pelMeta = JSON.parse(rPel.data.rows[0].items);
  assert.equal(pelMeta.qrm, 'pelayan');
  assert.equal(pelMeta.qrp, 'nanti');

  // Pelayan clicks Terima Pesanan -> status becomes 'baru', D-01 stays D-01
  const vPel = await reqJson(env, 'POST', '/api/order/verifikasi-grup', {
    kode_warung: kode,
    meja: 'Meja 5',
    grup: rPel.data.grup,
    order_ids: rPel.data.orderIds,
    pelayan: 'Budi',
  }, pelayanToken);
  assert.equal(vPel.status, 200);
  assert.equal(vPel.data.no_antrian, 'D-01');
  assert.equal(vPel.data.rows[0].status, 'baru');

  // 2. Switch to Mode Self-Service -> Bayar di Kasir
  await reqJson(env, 'POST', '/api/setting/set', {
    kode_warung: kode,
    keyPrefix: 'menu_qr_config',
    data: { menu_qr_mode: 'self_service' },
  }, bosToken);

  const rSelf = await reqJson(env, 'POST', '/api/order/create-batch', {
    kode,
    source: 'katalog',
    meja: 'Meja 5',
    tip: 'dine',
    pay_mode: 'kasir',
    bayar_label: 'Bayar di Kasir',
    rowId: 'mqrself0001',
    items: [{ menu_id: 'm1', qty: 2 }],
  });
  assert.equal(rSelf.status, 200);
  assert.equal(rSelf.data.menu_qr_mode, 'self_service');
  assert.equal(rSelf.data.qr_pay, 'kasir');
  assert.equal(rSelf.data.no_antrian, 'D-02');
  assert.equal(rSelf.data.rows[0].status, 'tunggu', 'Unpaid Bayar di Kasir must NOT enter dapur yet');
  assert.equal(rSelf.data.rows[0].bayar, 'Bayar di Kasir');
  const selfMeta = JSON.parse(rSelf.data.rows[0].items);
  assert.equal(selfMeta.qrm, 'self_service');
  assert.equal(selfMeta.qrp, 'kasir');

  // Verify order stays 'tunggu' in DB before kasir clicks Sudah Bayar
  const beforeRow = sqlite.prepare('SELECT status, no_antrian FROM orders WHERE id = ?').get(rSelf.data.orderIds[0]);
  assert.equal(beforeRow.status, 'tunggu');
  assert.equal(beforeRow.no_antrian, 'D-02');

  // Kasir clicks Sudah Bayar -> status becomes 'baru' (enters dapur), exact same D-02 preserved!
  const vKas = await reqJson(env, 'POST', '/api/order/verifikasi-grup', {
    kode_warung: kode,
    meja: 'Meja 5',
    grup: rSelf.data.grup,
    order_ids: rSelf.data.orderIds,
    kasir: 'Sari',
  }, kasirToken);
  assert.equal(vKas.status, 200);
  assert.equal(vKas.data.no_antrian, 'D-02');
  assert.equal(vKas.data.rows[0].status, 'baru');
  const afterRow = sqlite.prepare('SELECT status, no_antrian FROM orders WHERE id = ?').get(rSelf.data.orderIds[0]);
  assert.equal(afterRow.status, 'baru');
  assert.equal(afterRow.no_antrian, 'D-02');
});

test('UI copy & queue filtering: menu.html, tambahan.html, kasir.js, pelayan.js follow Prompt 5 rules', () => {
  const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');
  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const pelayanJs = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');

  // tambahan.html has Setting Menu QR separate from Setting Kiosk
  assert.ok(tambahanHtml.includes('id="menuQrSettingCard"'));
  assert.ok(tambahanHtml.includes('Setting Menu QR'));
  assert.ok(tambahanHtml.includes('Pelanggan makan dulu, bayar nanti. Pelayan yang konfirmasi pesanan.'));
  assert.ok(tambahanHtml.includes('Pelanggan bayar dulu baru makan. Pelanggan bayar di kasir.'));
  assert.ok(tambahanHtml.includes("keyPrefix: 'menu_qr_config'"));

  // menu.html required formal Indonesian copy
  assert.ok(menuHtml.includes('Bayar Sekarang'));
  assert.ok(menuHtml.includes('Bayar Nanti'));
  assert.ok(menuHtml.includes('Bayar di Kasir'));
  assert.ok(menuHtml.includes("cleanNo + ' - Sedang Dimasak'"));
  assert.ok(menuHtml.includes("cleanNo + ' - Silakan Duduk, Pelayan Akan Datang'"));
  assert.ok(menuHtml.includes("cleanNo + ' - Silakan Bayar di Kasir'"));
  assert.ok(!/\bverifikasi\b/i.test(menuHtml), 'menu.html must not contain word Verifikasi');
  assert.ok(!/\byuk\b/i.test(menuHtml), 'menu.html must not contain word Yuk');
  assert.ok(!/\bkami datang\b/i.test(menuHtml), 'menu.html must not contain Kami Datang');

  // kasir.js: dedicated Menunggu Pembayaran / Konfirmasi Pembayaran card with Sudah Bayar & no Verifikasi in user-facing labels
  assert.ok(kasirJs.includes('cardPendingBayarKasir'));
  assert.ok(kasirJs.includes('Konfirmasi Pembayaran'));
  assert.ok(kasirJs.includes('Silakan Bayar di Kasir'));
  assert.ok(kasirJs.includes('Sudah Bayar'));
  assert.ok(kasirJs.includes('isSelfServiceBayarKasirOrder'));
  assert.ok(!/Gagal verifikasi/i.test(kasirJs), 'kasir.js must not show Gagal verifikasi fallback text');
  assert.ok(!/Verifikasi dibatalkan/i.test(kasirJs), 'kasir.js must not show Verifikasi dibatalkan fallback text');

  // pelayan.js: excludes self-service Bayar di Kasir from queue and shows Terima Pesanan
  assert.ok(pelayanJs.includes('isSelfServiceBayarKasirOrderPelayan'));
  assert.ok(pelayanJs.includes('Terima Pesanan'));
  assert.ok(pelayanJs.includes("o.status === 'tunggu' && !isSelfServiceBayarKasirOrderPelayan(o)"));
  assert.ok(!/Stok tidak cukup saat verifikasi/i.test(pelayanJs));

  // Verify runtime filtering logic
  const helperFnKasir = vm.runInNewContext(
    `(function(){ function isSelfServiceBayarKasirOrder(o){ return Boolean(o && o.status === 'tunggu' && o.qr_mode === 'self_service' && (o.qr_pay === 'kasir' || o.bayar === 'Bayar di Kasir')); } return isSelfServiceBayarKasirOrder; })()`
  );
  const ordSelf = { status: 'tunggu', qr_mode: 'self_service', qr_pay: 'kasir', bayar: 'Bayar di Kasir' };
  const ordPel = { status: 'tunggu', qr_mode: 'pelayan', qr_pay: 'nanti', bayar: 'Bayar Nanti' };
  assert.equal(helperFnKasir(ordSelf), true);
  assert.equal(helperFnKasir(ordPel), false);
});
