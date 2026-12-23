const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function loadSql(rel) {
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

function makeEnv(sqlite) {
  return { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
}

async function seedShopSession(env, { token, kode, peran, nama = 'Tester' }) {
  await env.ADMIN_KV.put(
    'shop_sess:' + token,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
}

async function callWorker(worker, env, urlPath, { method = 'POST', body = null, headers = {} } = {}) {
  const hdrs = new Headers(headers);
  if (!hdrs.has('Content-Type')) hdrs.set('Content-Type', 'application/json');
  const req = new Request('https://kasirmudah.app' + urlPath, {
    method,
    headers: hdrs,
    body: body !== null ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil(p) { return p; } });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function setupDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, status, paket, tier, katalog, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_1', 'LY1', 'Warung Loyalty', 'aktif', 'basic', 'basic', 1, '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO settings ("key", value, updated_at) VALUES ('mata_uang_LY1', '{"kode":"MYR","simbol":"RM","sen":2}', ?)
  `).run(now);
  sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, diskon, created_at, updated_at)
    VALUES ('m1', 'LY1', 'Nasi Goreng', 12, 6, 50, 0, ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, diskon, created_at, updated_at)
    VALUES ('m2', 'LY1', 'Teh Tarik', 6, 2, 50, 0, ?, ?)
  `).run(now, now);
  return sqlite;
}

function seedOrder(sqlite, { id, meja, menuId = 'm1', menu = 'Nasi Goreng', qty = 1, harga = 12, status = 'baru', items = '', pelayan = 'Ali' }) {
  const now = new Date().toISOString();
  const total = Math.round(harga * qty * 100) / 100;
  sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, harga_asli, diskon, total, pelayan, kasir, bayar, items, created_at, updated_at)
    VALUES (?, 'LY1', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '', '', ?, ?, ?)
  `).run(id, meja, menu, menuId, qty, status, String(harga), Math.round(harga), String(total), pelayan, items, now, now);
}

function signBillplzWebhook(payload, secret) {
  const source = Object.keys(payload)
    .filter((k) => k !== 'x_signature')
    .sort()
    .map((k) => `${k}${payload[k] ?? ''}`)
    .join('|');
  return crypto.createHmac('sha256', secret).update(source).digest('hex');
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const loyMod = await import(pathToFileURL(path.join(ROOT, 'worker/loyalty.mjs')).href);

  const results = [];
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log('PASS:', name);
    } catch (err) {
      results.push({ name, ok: false, err });
      console.error('FAIL:', name, err && err.stack ? err.stack : err);
    }
  }

  await test('1. Pengaturan loyalty: BOS simpan/baca, non-BOS ditolak 403, status-public sesuai', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    const pubOff = await callWorker(worker, env, '/api/loyalty/status-public', {
      body: { kode_warung: 'LY1' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(pubOff.status, 200);
    assert.strictEqual(pubOff.data.aktif, false);

    const deny = await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10 },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(deny.status, 403);

    const save = await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(save.status, 200);
    assert.strictEqual(save.data.config.aktif, true);
    assert.strictEqual(save.data.config.nominal_per_unit, 10);

    const getRes = await callWorker(worker, env, '/api/loyalty/config/get', {
      body: { kode_warung: 'LY1' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.data.config.aktif, true);

    const pubOn = await callWorker(worker, env, '/api/loyalty/status-public', {
      body: { kode_warung: 'LY1' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(pubOn.status, 200);
    assert.strictEqual(pubOn.data.aktif, true);
    assert.strictEqual(pubOn.data.nominal_per_unit, 10);
  });

  await test('2. Loyalty nonaktif: bayar biasa, split, dan campur tidak memberi poin', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    seedOrder(sqlite, { id: 'o_off_1', meja: 'Meja 1', harga: 25, qty: 1 });
    seedOrder(sqlite, { id: 'o_off_2', meja: 'Meja 2', harga: 15, qty: 2 });
    seedOrder(sqlite, { id: 'o_off_3', meja: 'Meja 3', harga: 20, qty: 1 });

    const r1 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'LY1', id: 'o_off_1', data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir', customer_phone: '0123456789' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.data.loyalty, undefined);

    const r2 = await callWorker(worker, env, '/api/order/split', {
      body: { kode_warung: 'LY1', id: 'o_off_2', qtyBayar: 1, rowId: 'o_off_2_sp', kasir: 'Kasir', bayar: 'Tunai', customer_phone: '0123456789' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.data.loyalty, undefined);

    const r3 = await callWorker(worker, env, '/api/order/pay-mixed', {
      body: {
        kode_warung: 'LY1',
        kasir: 'Kasir',
        customer_phone: '0123456789',
        items: [{ id: 'o_off_3' }],
        payment_parts: [{ metode: 'Tunai', amount_sen: 1000 }, { metode: 'DuitNow', amount_sen: 1000 }],
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r3.status, 200);
    assert.strictEqual(r3.data.loyalty, undefined);

    const custCount = sqlite.prepare('SELECT COUNT(*) AS n FROM loyalty_customers').get().n;
    const ledgCount = sqlite.prepare('SELECT COUNT(*) AS n FROM loyalty_ledger').get().n;
    assert.strictEqual(custCount, 0);
    assert.strictEqual(ledgCount, 0);
  });

  await test('3. Loyalty aktif: poin masuk di bayar biasa, split, dan bayar campur + cek saldo kasir', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    // Biasa: RM 25 -> 2 poin
    seedOrder(sqlite, { id: 'o_on_1', meja: 'Meja 1', harga: 25, qty: 1 });
    const r1 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'LY1', id: 'o_on_1', data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir', customer_phone: '012-345-6789' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.data.loyalty.earned, 2);
    assert.strictEqual(r1.data.loyalty.saldo, 2);

    // Split: 1x RM 15 -> 1 poin (total saldo 3)
    seedOrder(sqlite, { id: 'o_on_2', meja: 'Meja 2', harga: 15, qty: 2 });
    const r2 = await callWorker(worker, env, '/api/order/split', {
      body: { kode_warung: 'LY1', id: 'o_on_2', qtyBayar: 1, rowId: 'o_on_2_sp', kasir: 'Kasir', bayar: 'Tunai', customer_phone: '0123456789' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.data.loyalty.earned, 1);
    assert.strictEqual(r2.data.loyalty.saldo, 3);

    // Campur: 2 item RM 6 + RM 6 = RM 12 (combined!) -> 1 poin (total saldo 4)
    seedOrder(sqlite, { id: 'o_on_3a', meja: 'Meja 3', menuId: 'm2', menu: 'Teh Tarik', harga: 6, qty: 1 });
    seedOrder(sqlite, { id: 'o_on_3b', meja: 'Meja 3', menuId: 'm2', menu: 'Teh Tarik', harga: 6, qty: 1 });
    const r3 = await callWorker(worker, env, '/api/order/pay-mixed', {
      body: {
        kode_warung: 'LY1',
        kasir: 'Kasir',
        customer_phone: '012 345 6789',
        items: [{ id: 'o_on_3a' }, { id: 'o_on_3b' }],
        payment_parts: [{ metode: 'Tunai', amount_sen: 600 }, { metode: 'DuitNow', amount_sen: 600 }],
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r3.status, 200);
    assert.strictEqual(r3.data.loyalty.earned, 1);
    assert.strictEqual(r3.data.loyalty.saldo, 4);

    // Cek saldo poin dengan nomor HP berformat lain
    const bal = await callWorker(worker, env, '/api/loyalty/balance', {
      body: { kode_warung: 'LY1', phone: '012-345 6789' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(bal.status, 200);
    assert.strictEqual(bal.data.found, true);
    assert.strictEqual(bal.data.phone_norm, '60123456789');
    assert.strictEqual(bal.data.poin_saldo, 4);
  });

  await test('4. Satu order tidak boleh dapat poin dua kali (dobel ditolak/diabaikan)', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    const first = await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0198765432',
      orders: [{ id: 'o_dup_1', totalSen: 3000 }],
      source: 'Tunai',
    });
    assert.strictEqual(first.earned, 3);
    assert.strictEqual(first.saldo, 3);

    const second = await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0198765432',
      orders: [{ id: 'o_dup_1', totalSen: 3000 }],
      source: 'Tunai',
    });
    assert.strictEqual(second.earned, 0);
    assert.strictEqual(second.duplicate, true);
    assert.strictEqual(second.saldo, 3);

    const rows = sqlite.prepare("SELECT * FROM loyalty_ledger WHERE ref_key = 'earn:LY1:o_dup_1'").all();
    assert.strictEqual(rows.length, 1);
  });

  await test('5. Gateway Cara A: webhook lunas memberi poin dari hp menu QR, dan tutup order kasir tidak dobel', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    const gwSecret = 'secret_xsig_loyalty';
    const envWithKey = { ...env, GATEWAY_ENC_KEY: 'test-gateway-enc-key-2026-secret-32chars!' };
    const gwSave = await callWorker(worker, envWithKey, '/api/gateway/config/save', {
      body: {
        kode_warung: 'LY1',
        aktif: true,
        provider: 'billplz',
        mode: 'sandbox',
        api_key: 'key1',
        webhook_secret: gwSecret,
        extra: { collection_id: 'coll1' },
      },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(gwSave.status, 200);
    const now = new Date().toISOString();

    // Order QR Cara A dengan hp di metadata orders.items
    const metaItems = JSON.stringify({ src: 'qr', tip: 'dine', pay: 'Bayar Online', hp: '0172223334' });
    seedOrder(sqlite, { id: 'o_qr_1', meja: 'Meja 5', harga: 22, qty: 1, status: 'tunggu', items: metaItems, pelayan: 'QR: Siti' });

    const exp = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    sqlite.prepare(`
      INSERT INTO payment_transactions (id, kedai, meja, order_ids_json, payment_ref, provider, provider_tx_id, amount_sen, currency, status, expires_at, created_at, updated_at)
      VALUES ('pt_1', 'LY1', 'Meja 5', '["o_qr_1"]', 'KMP-LY1-M5ABC123-9F2A1C4E', 'billplz', 'bp_1', 2200, 'MYR', 'pending', ?, ?, ?)
    `).run(exp, now, now);

    const payload = {
      id: 'bp_1',
      collection_id: 'coll1',
      paid: 'true',
      state: 'paid',
      amount: '2200',
      reference_1: 'KMP-LY1-M5ABC123-9F2A1C4E',
    };
    payload.x_signature = signBillplzWebhook(payload, gwSecret);

    const whRes = await callWorker(worker, envWithKey, '/api/webhook/payment', {
      method: 'POST',
      body: new URLSearchParams(payload).toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.strictEqual(whRes.status, 200);
    assert.strictEqual(whRes.data.loyalty_earned, 2);

    const bal1 = await callWorker(worker, envWithKey, '/api/loyalty/balance', {
      body: { kode_warung: 'LY1', phone: '0172223334' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(bal1.data.poin_saldo, 2);
    assert.strictEqual(bal1.data.nama, 'Siti');

    // Kasir menutup order Cara A menjadi selesai -> TIDAK boleh dobel poin
    const fin = await callWorker(worker, envWithKey, '/api/order/update', {
      body: { kode_warung: 'LY1', id: 'o_qr_1', data: { status: 'selesai', bayar: 'QR_BILLPLZ', kasir: 'Kasir' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(fin.status, 200);
    assert.strictEqual(fin.data.loyalty.earned, 0);
    assert.strictEqual(fin.data.loyalty.duplicate, true);
    assert.strictEqual(fin.data.loyalty.saldo, 2);
  });

  await test('6. Sanity UI: BOS, Kasir, dan Menu QR memuat elemen loyalty yang dibutuhkan', async () => {
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');

    assert.ok(bosHtml.includes('id="cardLoyaltyBos"'));
    assert.ok(bosHtml.includes('id="loyAktif"'));
    assert.ok(bosHtml.includes('id="loyNominalUnit"'));

    assert.ok(kasirHtml.includes('id="kasirLoyaltyPhone"'));
    assert.ok(kasirHtml.includes('cekSaldoLoyaltyKasir()'));
    assert.ok(kasirHtml.includes('id="kasirLoyaltyInfo"'));

    assert.ok(menuHtml.includes('id="qrPhoneWrap"'));
    assert.ok(menuHtml.includes('id="qrNoHp"'));
    assert.ok(menuHtml.includes('/api/loyalty/status-public'));
  });

  await test('7. Langkah 2 — BOS simpan nilai_tukar_sen & min_tukar_poin, tampil di balance & status-public', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    const save = await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10, nilai_tukar_sen: 50, min_tukar_poin: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(save.status, 200);
    assert.strictEqual(save.data.config.nilai_tukar_sen, 50);
    assert.strictEqual(save.data.config.min_tukar_poin, 10);

    const pub = await callWorker(worker, env, '/api/loyalty/status-public', {
      body: { kode_warung: 'LY1' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.data.nilai_tukar_sen, 50);
    assert.strictEqual(pub.data.min_tukar_poin, 10);

    const bal = await callWorker(worker, env, '/api/loyalty/balance', {
      body: { kode_warung: 'LY1', phone: '0123456789' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(bal.status, 200);
    assert.strictEqual(bal.data.nilai_tukar_sen, 50);
    assert.strictEqual(bal.data.min_tukar_poin, 10);
  });

  await test('8. Langkah 2 — Tukar berhasil di lunas biasa: total berkurang, poin belanja dihitung dari nominal dibayar', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10, nilai_tukar_sen: 50, min_tukar_poin: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    // Seed saldo 20 poin
    const seedRes = await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0123456789',
      orders: [{ id: 'seed_1', totalSen: 20000 }],
      source: 'Tunai',
    });
    assert.strictEqual(seedRes.saldo, 20);

    // Order RM 30, tukar 10 poin (potongan RM 5 -> bayar RM 25 -> earn 2 poin, bukan 3!)
    seedOrder(sqlite, { id: 'o_red_1', meja: 'Meja 1', harga: 30, qty: 1 });
    const res = await callWorker(worker, env, '/api/order/update', {
      body: {
        kode_warung: 'LY1',
        id: 'o_red_1',
        data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir', customer_phone: '0123456789', redeem_poin: 10 },
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.loyalty.redeemed, 10);
    assert.strictEqual(res.data.loyalty.potongan, 5);
    assert.strictEqual(res.data.loyalty.earned, 2);
    assert.strictEqual(res.data.loyalty.saldo, 12);

    const row = sqlite.prepare("SELECT total, status FROM orders WHERE id = 'o_red_1'").get();
    assert.strictEqual(row.status, 'selesai');
    assert.strictEqual(Number(row.total), 25);

    const ledger = sqlite.prepare("SELECT jenis, poin FROM loyalty_ledger WHERE ref_key LIKE '%o_red_1%' ORDER BY jenis").all();
    assert.strictEqual(ledger.length, 2);
    const earnRow = ledger.find((r) => r.jenis === 'earn');
    const redRow = ledger.find((r) => r.jenis === 'redeem');
    assert.strictEqual(earnRow.poin, 2);
    assert.strictEqual(redRow.poin, -10);
  });

  await test('9. Langkah 2 — Tukar berhasil di split bill', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10, nilai_tukar_sen: 50, min_tukar_poin: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0123456789',
      orders: [{ id: 'seed_sp', totalSen: 20000 }],
      source: 'Tunai',
    });

    // Order qty 2 @ RM 25 -> split 1 = RM 25, tukar 10 poin (potongan RM 5 -> bayar RM 20 -> earn 2)
    seedOrder(sqlite, { id: 'o_red_sp', meja: 'Meja 2', harga: 25, qty: 2 });
    const res = await callWorker(worker, env, '/api/order/split', {
      body: {
        kode_warung: 'LY1',
        id: 'o_red_sp',
        qtyBayar: 1,
        rowId: 'o_red_sp_1',
        kasir: 'Kasir',
        bayar: 'Tunai',
        customer_phone: '0123456789',
        redeem_poin: 10,
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.loyalty.redeemed, 10);
    assert.strictEqual(res.data.loyalty.potongan, 5);
    assert.strictEqual(res.data.loyalty.earned, 2);
    assert.strictEqual(res.data.loyalty.saldo, 12);

    const spRow = sqlite.prepare("SELECT total, status, qty FROM orders WHERE id = 'o_red_sp_1'").get();
    assert.strictEqual(spRow.status, 'selesai');
    assert.strictEqual(spRow.qty, 1);
    assert.strictEqual(Number(spRow.total), 20);
  });

  await test('10. Langkah 2 — Tukar berhasil di bayar campur & total bagian harus sesuai nominal setelah potongan', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10, nilai_tukar_sen: 50, min_tukar_poin: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0123456789',
      orders: [{ id: 'seed_mx', totalSen: 20000 }],
      source: 'Tunai',
    });

    // 2 order: RM 18 + RM 12 = RM 30. Tukar 10 poin -> potongan RM 5 -> harus bayar RM 25
    seedOrder(sqlite, { id: 'o_red_m1', meja: 'Meja 3', harga: 18, qty: 1 });
    seedOrder(sqlite, { id: 'o_red_m2', meja: 'Meja 3', harga: 12, qty: 1 });

    // Salah: total bagian RM 30 (belum dikurangi potongan) -> ditolak & poin tidak hilang
    const bad = await callWorker(worker, env, '/api/order/pay-mixed', {
      body: {
        kode_warung: 'LY1',
        kasir: 'Kasir',
        customer_phone: '0123456789',
        redeem_poin: 10,
        items: [{ id: 'o_red_m1' }, { id: 'o_red_m2' }],
        payment_parts: [{ metode: 'Tunai', amount_sen: 1500 }, { metode: 'DuitNow', amount_sen: 1500 }],
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.data.code, 'PAYMENT_PARTS_MISMATCH');
    const balAfterBad = await callWorker(worker, env, '/api/loyalty/balance', {
      body: { kode_warung: 'LY1', phone: '0123456789' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(balAfterBad.data.poin_saldo, 20);

    // Benar: total bagian RM 25 (sesudah potongan RM 5) -> sukses, earn 2 poin (dari RM 25)
    const ok = await callWorker(worker, env, '/api/order/pay-mixed', {
      body: {
        kode_warung: 'LY1',
        kasir: 'Kasir',
        customer_phone: '0123456789',
        redeem_poin: 10,
        items: [{ id: 'o_red_m1' }, { id: 'o_red_m2' }],
        payment_parts: [{ metode: 'Tunai', amount_sen: 1000 }, { metode: 'DuitNow', amount_sen: 1500 }],
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.data.loyalty.redeemed, 10);
    assert.strictEqual(ok.data.loyalty.potongan, 5);
    assert.strictEqual(ok.data.loyalty.earned, 2);
    assert.strictEqual(ok.data.loyalty.saldo, 12);

    const rows = sqlite.prepare("SELECT total FROM orders WHERE id IN ('o_red_m1','o_red_m2')").all();
    const sumTotal = rows.reduce((s, r) => s + Math.round(Number(r.total) * 100), 0);
    assert.strictEqual(sumTotal, 2500);

    const parts = sqlite.prepare("SELECT SUM(amount_sen) AS s FROM payment_parts WHERE order_id IN ('o_red_m1','o_red_m2')").get();
    assert.strictEqual(parts.s, 2500);
  });

  await test('11. Langkah 2 — Saldo kurang & di bawah minimal ditolak, saldo tidak pernah minus', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10, nilai_tukar_sen: 50, min_tukar_poin: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0123456789',
      orders: [{ id: 'seed_low', totalSen: 12000 }],
      source: 'Tunai',
    });

    seedOrder(sqlite, { id: 'o_low_1', meja: 'Meja 4', harga: 30, qty: 1 });

    // Di bawah minimal (5 < 10) -> 400
    const rMin = await callWorker(worker, env, '/api/order/update', {
      body: {
        kode_warung: 'LY1',
        id: 'o_low_1',
        data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir', customer_phone: '0123456789', redeem_poin: 5 },
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rMin.status, 400);
    assert.strictEqual(rMin.data.code, 'LOYALTY_MIN_POIN');

    // Saldo kurang (15 > 12) -> 409
    const rIns = await callWorker(worker, env, '/api/order/update', {
      body: {
        kode_warung: 'LY1',
        id: 'o_low_1',
        data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir', customer_phone: '0123456789', redeem_poin: 15 },
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rIns.status, 409);
    assert.strictEqual(rIns.data.code, 'LOYALTY_INSUFFICIENT');

    // Order tetap belum selesai & saldo tetap 12 (tidak minus)
    const oRow = sqlite.prepare("SELECT status FROM orders WHERE id = 'o_low_1'").get();
    assert.strictEqual(oRow.status, 'baru');
    const bal = sqlite.prepare("SELECT poin_saldo FROM loyalty_customers WHERE kedai = 'LY1'").get();
    assert.strictEqual(bal.poin_saldo, 12);
  });

  await test('12. Langkah 2 — Batal / gagal bayar tidak memotong poin', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'LY1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'LY1', peran: 'kasir', nama: 'Kasir' });

    await callWorker(worker, env, '/api/loyalty/config/save', {
      body: { kode_warung: 'LY1', aktif: true, nominal_per_unit: 10, nilai_tukar_sen: 50, min_tukar_poin: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    await loyMod.awardLoyaltyPoints(env, 'LY1', {
      phone: '0123456789',
      orders: [{ id: 'seed_ccl', totalSen: 20000 }],
      source: 'Tunai',
    });

    // Order sudah batal -> coba selesai dengan redeem_poin -> ditolak, poin utuh
    seedOrder(sqlite, { id: 'o_ccl_1', meja: 'Meja 5', harga: 30, qty: 1, status: 'batal' });
    const rBatal = await callWorker(worker, env, '/api/order/update', {
      body: {
        kode_warung: 'LY1',
        id: 'o_ccl_1',
        data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir', customer_phone: '0123456789', redeem_poin: 10 },
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rBatal.status, 409);

    // Split gagal karena total tidak cocok -> poin utuh
    seedOrder(sqlite, { id: 'o_ccl_sp', meja: 'Meja 6', harga: 25, qty: 2 });
    const rSpFail = await callWorker(worker, env, '/api/order/split', {
      body: {
        kode_warung: 'LY1',
        id: 'o_ccl_sp',
        qtyBayar: 1,
        rowId: 'o_ccl_sp_1',
        kasir: 'Kasir',
        bayar: 'Tunai',
        total: 99,
        customer_phone: '0123456789',
        redeem_poin: 10,
      },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rSpFail.status, 400);

    const bal = sqlite.prepare("SELECT poin_saldo FROM loyalty_customers WHERE kedai = 'LY1'").get();
    assert.strictEqual(bal.poin_saldo, 20);
    const redeemRows = sqlite.prepare("SELECT COUNT(*) AS n FROM loyalty_ledger WHERE jenis = 'redeem'").get();
    assert.strictEqual(redeemRows.n, 0);
  });

  await test('13. Langkah 2 — Sanity UI: BOS, Kasir, dan struk memuat pengaturan & tampilan tukar poin', async () => {
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');

    assert.ok(bosHtml.includes('id="loyNilaiTukarUnit"'));
    assert.ok(bosHtml.includes('id="loyMinTukarPoin"'));

    assert.ok(kasirHtml.includes('id="kasirLoyaltyRedeemWrap"'));
    assert.ok(kasirHtml.includes('id="kasirRedeemPoin"'));
    assert.ok(kasirHtml.includes('id="kasirRedeemInfo"'));

    assert.ok(kasirJs.includes('Tukar Poin'));
    assert.ok(kasirJs.includes('redeem_poin'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
  if (failed.length) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
