import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import {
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
import { attachOrderToMejaSession, checkDynamicPayment } from '../worker/gateway.mjs';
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
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
    ASSETS: {
      async fetch() {
        return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      },
    },
  };
  return { env, sqlite };
}

async function seedShop(env, opts = {}) {
  const kode = opts.kode || 'KIO';
  const tier = opts.tier || 'RM 99';
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const activeUntil = addDaysYmd(today, 30);
  const kioskExp = opts.kioskExp !== undefined ? opts.kioskExp : addDaysYmd(today, 30);
  const addonExpiresJson = opts.addonExpiresJson !== undefined
    ? opts.addonExpiresJson
    : ((opts.maxKiosk || 0) > 0 && kioskExp ? JSON.stringify({ kiosk: kioskExp }) : '');
  const pinBos = opts.pinBos || '123456';
  const pinBosHash = await hashPin(pinBos);

  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    'lic_' + kode,
    kode,
    opts.namaWarung || ('Warung ' + kode),
    opts.email || (kode.toLowerCase() + '@test.local'),
    pinBosHash,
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
    opts.maxKiosk || 0,
    q.katalog ? 1 : 0,
    opts.status || 'aktif',
    '',
    addonExpiresJson,
    now,
    now,
  ).run();

  if (opts.currency) {
    const val = opts.currency === 'IDR'
      ? JSON.stringify({ code: 'IDR', simbol: 'Rp', sen: 0 })
      : JSON.stringify({ code: 'MYR', simbol: 'RM', sen: 2 });
    await env.DB.prepare(
      'INSERT INTO settings ("key", value, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).bind('mata_uang_' + kode, val, now, now).run();
  }

  return { kode, pinBos, today, activeUntil };
}

async function seedMenu(env, kode, id, nama, harga, extra = {}) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    id,
    kode,
    nama,
    harga,
    extra.kategori || 'Makanan',
    extra.stok !== undefined && extra.stok !== null ? extra.stok : 0,
    extra.cara_stok || 'tidak',
    extra.ditandai_habis ? 1 : 0,
    now,
    now,
  ).run();
}

async function reqJson(env, urlPath, { method = 'GET', body, headers = {} } = {}) {
  const req = new Request('https://example.test' + urlPath, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

test('POST /api/order/create-batch atomic, server price, same grupId, single meja token, and rollback on stock error', async () => {
  const { env } = createEnv();
  const { kode } = await seedShop(env, { kode: 'KBAT', tier: 'RM 99', maxKiosk: 2, currency: 'MYR' });
  await seedMenu(env, kode, 'm_nasgor', 'Nasi Goreng', 12, { stok: 3, cara_stok: 'porsi' });
  await seedMenu(env, kode, 'm_esteh', 'Es Teh', 4, { stok: 0, cara_stok: 'tidak' });

  // Sukses multi-item + harga dari client diabaikan (server pakai harga DB)
  const okRes = await reqJson(env, '/api/order/create-batch', {
    method: 'POST',
    body: {
      kode,
      meja: 'Kiosk1',
      source: 'kiosk',
      tip: 'takeaway',
      items: [
        { menu_id: 'm_nasgor', qty: 2, harga: 0.01, varian: 'Pedas', catatan: 'Tanpa bawang' },
        { menu_id: 'm_esteh', qty: 1, harga: 0.01, catatan: 'Kurang es' },
      ],
    },
  });
  assert.equal(okRes.status, 200, JSON.stringify(okRes.data));
  assert.equal(okRes.data.ok, true);
  assert.equal(okRes.data.orderIds.length, 2);
  assert.equal(okRes.data.subtotal_server, 28); // 2*12 + 1*4
  assert.equal(okRes.data.tip, 'takeaway');
  assert.equal(okRes.data.meja, 'Kiosk1');
  assert.ok(okRes.data.grup);
  assert.ok(okRes.data.meja_session_token);

  const dbOrders = (await env.DB.prepare('SELECT * FROM orders WHERE kedai = ? ORDER BY id ASC').bind(kode).all()).results;
  assert.equal(dbOrders.length, 2);
  for (const row of dbOrders) {
    const meta = JSON.parse(row.items);
    assert.equal(meta.g, okRes.data.grup);
    assert.equal(meta.tip, 'takeaway');
    assert.equal(meta.src, 'kiosk');
  }

  // Stok gabungan di keranjang melebihi sisa (2 baris menu sama: 2+2 = 4 > stok 3) -> rollback penuh (0 baris baru)
  const failStock = await reqJson(env, '/api/order/create-batch', {
    method: 'POST',
    body: {
      kode,
      meja: 'Kiosk1',
      source: 'kiosk',
      tip: 'dine',
      items: [
        { menu_id: 'm_nasgor', qty: 2 },
        { menu_id: 'm_esteh', qty: 1 },
        { menu_id: 'm_nasgor', qty: 2 },
      ],
    },
  });
  assert.equal(failStock.status, 400);
  const countAfterFail = (await env.DB.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').bind(kode).first()).cnt;
  assert.equal(countAfterFail, 2, 'Semua item batch gagal harus rollback atomik');

  // Kiosk wajib kirim tip dine / takeaway
  const badTip = await reqJson(env, '/api/order/create-batch', {
    method: 'POST',
    body: {
      kode,
      meja: 'Kiosk1',
      source: 'kiosk',
      items: [{ menu_id: 'm_esteh', qty: 1 }],
    },
  });
  assert.equal(badTip.status, 400);

  // Over-quota Kiosk3 -> 403
  const overQuota = await reqJson(env, '/api/order/create-batch', {
    method: 'POST',
    body: {
      kode,
      meja: 'Kiosk3',
      source: 'kiosk',
      tip: 'dine',
      items: [{ menu_id: 'm_esteh', qty: 1 }],
    },
  });
  assert.equal(overQuota.status, 403);
  assert.equal(overQuota.data.code, 'KIOSK_QUOTA_EXCEEDED');

  // status-pelanggan memakai 1 meja_session_token mengembalikan semua item + no_antrian
  await env.DB.prepare('UPDATE orders SET status = ?, no_antrian = ? WHERE id = ?')
    .bind('baru', 'T-07', okRes.data.orderIds[0]).run();
  await env.DB.prepare('UPDATE orders SET status = ?, no_antrian = ? WHERE id = ?')
    .bind('baru', 'T-07', okRes.data.orderIds[1]).run();

  const statusRes = await reqJson(env, '/api/order/status-pelanggan', {
    method: 'POST',
    headers: { 'x-meja-token': okRes.data.meja_session_token },
    body: { kode, meja: 'Kiosk1', source: 'kiosk', order_ids: okRes.data.orderIds },
  });
  assert.equal(statusRes.status, 200, JSON.stringify(statusRes.data));
  assert.equal(statusRes.data.rows.length, 2);
  assert.equal(statusRes.data.rows[0].no_antrian, 'T-07');
  assert.equal(statusRes.data.rows[1].no_antrian, 'T-07');
});

test('POST /api/order/create-batch blocked for Starter, Business, and expired Pro kiosk addon', async () => {
  const { env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const yesterday = addDaysYmd(today, -1);

  await seedShop(env, { kode: 'KSTR', tier: 'RM 29', maxKiosk: 1 });
  await seedShop(env, { kode: 'KBIZ', tier: 'RM 59', maxKiosk: 1 });
  await seedShop(env, { kode: 'KEXP', tier: 'RM 99', maxKiosk: 2, kioskExp: yesterday });
  for (const k of ['KSTR', 'KBIZ', 'KEXP']) {
    await seedMenu(env, k, 'm_' + k, 'Teh', 5);
    const res = await reqJson(env, '/api/order/create-batch', {
      method: 'POST',
      body: { kode: k, meja: 'Kiosk1', source: 'kiosk', tip: 'dine', items: [{ menu_id: 'm_' + k, qty: 1 }] },
    });
    assert.equal(res.status, 403, `${k} wajib ditolak 403`);
  }
});

test('checkDynamicPayment returns no_antrian when payment is paid', async () => {
  const { env } = createEnv();
  const { kode } = await seedShop(env, { kode: 'KPAY', tier: 'RM 99', maxKiosk: 1, currency: 'MYR' });
  const now = new Date().toISOString();
  const exp = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, qty, harga, total, status, no_antrian, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('ord_1', kode, 'Kiosk1', 'Mie Ayam', 1, '10', '10', 'baru', 'D-12', JSON.stringify({ g: 'g1', tip: 'dine', src: 'kiosk' }), now, now).run();
  await env.DB.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, qty, harga, total, status, no_antrian, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('ord_2', kode, 'Kiosk1', 'Teh O', 1, '3', '3', 'baru', 'D-12', JSON.stringify({ g: 'g1', tip: 'dine', src: 'kiosk' }), now, now).run();

  const mejaTok = await attachOrderToMejaSession(env, {
    kedai: kode,
    meja: 'Kiosk1',
    orderIds: ['ord_1', 'ord_2'],
  });
  const tokenHash = await sha256Hex(mejaTok);
  const ref = 'DYN_KIOSK_TEST_1';
  await env.DB.prepare(
    `INSERT INTO payment_transactions (
      id, payment_ref, kedai, meja, order_ids_json, provider, provider_tx_id,
      amount_sen, currency, meja_session_hash, status, expires_at, paid_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'billplz', 'bp_1', 1300, 'MYR', ?, 'paid', ?, ?, ?, ?)`
  ).bind('tx_1', ref, kode, 'Kiosk1', JSON.stringify(['ord_1', 'ord_2']), tokenHash, exp, now, now, now).run();

  const resAuth = await checkDynamicPayment(env, { paymentRef: ref, mejaToken: mejaTok });
  assert.equal(resAuth.ok, true, JSON.stringify(resAuth));
  assert.equal(resAuth.status, 'paid');
  assert.equal(resAuth.no_antrian, 'D-12');
  assert.deepEqual(resAuth.no_antrian_list, ['D-12']);
});

test('Multi-quantity Kiosk add-on: request qty=3 (IDR), over-quota rejected, approve increments by 3, expiry decrements by 3', async () => {
  assert.equal(ADDON_PRICES_RM.kiosk, 25);
  assert.equal(ADDON_PRICES_IDR.kiosk, 75000);
  assert.equal(MAX_KIOSK_QUOTA, 10);

  const { env } = createEnv();
  const { kode, today } = await seedShop(env, { kode: 'KMQ', tier: 'RM 99', maxKiosk: 0, currency: 'IDR' });
  const bosTok = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'Bos' });

  const buy3 = await reqJson(env, '/api/addon/request', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bosTok },
    body: { kode_warung: kode, jenis_addon: 'kiosk', qty: 3 },
  });
  assert.equal(buy3.status, 200, JSON.stringify(buy3.data));
  assert.equal(buy3.data.ok, true);
  const reqRow = await env.DB.prepare('SELECT * FROM addon_requests WHERE kode_warung = ? ORDER BY created_at DESC LIMIT 1').bind(kode).first();
  assert.equal(reqRow.jumlah_lama, 0);
  assert.equal(reqRow.jumlah_baru, 3);

  const proof = await reqJson(env, '/api/payment/submit-proof', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bosTok },
    body: {
      type: 'addon',
      reqId: reqRow.id,
      kode_warung: kode,
      bukti_bayar: VALID_TINY_PNG,
      jumlah_dibayar: 225000,
      tanggal_bayar: today,
    },
  });
  assert.equal(proof.status, 200, JSON.stringify(proof.data));

  const approveRes = await approveAddonOrder(env, { rowId: reqRow.id, oleh: 'Admin' });
  assert.equal(approveRes.ok, true, JSON.stringify(approveRes));
  const licAfter = await env.DB.prepare('SELECT * FROM licenses WHERE kode_warung = ?').bind(kode).first();
  assert.equal(licAfter.max_kiosk, 3);
  const expMap = parseAddonExpiresMap(licAfter.addon_expires_json);
  assert.ok(expMap.kiosk);

  // Sisa slot = 7; minta 8 wajib ditolak 400
  const over = await reqJson(env, '/api/addon/request', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bosTok },
    body: { kode_warung: kode, jenis_addon: 'kiosk', qty: 8 },
  });
  assert.equal(over.status, 400);

  // Kadaluarsa mengurangi penuh 3 slot
  const expiredDay = addDaysYmd(today, -1);
  await env.DB.prepare('UPDATE addon_requests SET sampai_tanggal = ? WHERE id = ?').bind(expiredDay, reqRow.id).run();
  await env.DB.prepare('UPDATE licenses SET addon_expires_json = ? WHERE kode_warung = ?')
    .bind(JSON.stringify({ kiosk: expiredDay }), kode).run();

  await expireOverdueAddons(env, Date.parse(addDaysYmd(today, 1) + 'T04:00:00Z'));
  const licExpired = await env.DB.prepare('SELECT * FROM licenses WHERE kode_warung = ?').bind(kode).first();
  assert.equal(licExpired.max_kiosk, 0);
});

test('Static checks: kiosk.html, tambahan.html, dapur.js, dapur.html, sw.js meet all constraints', () => {
  const kioskHtml = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');
  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');
  const dapurHtml = fs.readFileSync(path.join(ROOT, 'dapur.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  // kiosk.html zero cross-customer persistence & locked screen rules
  for (const forbidden of [
    'km_qr_nama_',
    'km_qr_hp_',
    'km_qr_active_orders_',
    'km_qrcart_',
    'km_dyn_pay_ref_',
    'km_meja_sess_tok_',
    'target="_blank"',
    "target='_blank'",
    'window.open(',
    'masuk.html',
    'rawbt',
    'window.print(',
    'localStorage.',
    'sessionStorage.',
  ]) {
    assert.ok(!kioskHtml.includes(forbidden), `kiosk.html dilarang mengandung: ${forbidden}`);
  }
  assert.ok(kioskHtml.includes('style.css?v=13.3'));
  assert.ok(kioskHtml.includes('/api/order/create-batch'));
  assert.ok(kioskHtml.includes('/api/order/status-pelanggan'));
  assert.ok(kioskHtml.includes("source: 'kiosk'") || kioskHtml.includes('source:"kiosk"') || kioskHtml.includes("source:'kiosk'"));
  assert.ok(kioskHtml.includes('DINE IN'));
  assert.ok(kioskHtml.includes('TAKE AWAY'));
  assert.ok(kioskHtml.includes('Mulai Pesanan Baru'));
  assert.ok(kioskHtml.includes('Tunjukkan nomor ini ke Kasir untuk bayar'));
  assert.ok(kioskHtml.includes('Pembayaran diterima, pesanan masuk dapur'));
  assert.ok(kioskHtml.includes('Silakan Tunggu'));
  assert.ok(kioskHtml.includes('60'));

  // tambahan.html Kiosk add-on copy & rules
  assert.ok(tambahanHtml.includes('kioskAddonCard'));
  assert.ok(tambahanHtml.includes('Kiosk hanya untuk paket Pro. Upgrade ke Pro untuk beli Kiosk.'));
  assert.ok(tambahanHtml.includes('Beli Add-on Kiosk'));
  assert.ok(tambahanHtml.includes('Kuota Kiosk kamu:'));
  assert.ok(tambahanHtml.includes('Sudah maksimal.'));
  assert.ok(tambahanHtml.includes("jenis_addon: 'kiosk'") || tambahanHtml.includes("ajukanAddon('kiosk'") || tambahanHtml.includes("'kiosk'"));
  assert.ok(tambahanHtml.includes('payload.qty'));
  assert.ok(tambahanHtml.includes('RM 25') || tambahanHtml.includes('25'));
  assert.ok(tambahanHtml.includes('75000') || tambahanHtml.includes('75.000'));

  // dapur.js displays no_antrian & cache bumped
  assert.ok(dapurJs.includes('no_antrian: String(x.no_antrian || \'\').trim()'));
  assert.ok(dapurJs.includes('if(d.no_antrian !== undefined)'));
  assert.ok(dapurJs.includes('o.no_antrian ?'));
  assert.ok(dapurHtml.includes('dapur.js?v=13.4'));

  // sw.js bumped & kiosk.html NOT in CORE
  assert.ok(swJs.includes("const CACHE = 'kasirmudah-v71';"));
  assert.ok(swJs.includes("'dapur.js?v=13.4'"));
  const coreBlock = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreBlock && !coreBlock[1].includes('kiosk.html'), 'kiosk.html tidak boleh masuk CORE precache sw.js');
});
