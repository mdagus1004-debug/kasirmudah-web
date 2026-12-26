const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const ENC_KEY = 'test-gateway-enc-key-2026-secret-32chars!';
const LEGACY_WH_SECRET = 'legacy-webhook-secret-xyz';

function loadSql(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) {
        return makeStmt(sql, args);
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...params);
        return { success: true, results: rows, meta: { changes: 0 } };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        if (!row) return null;
        if (colName !== undefined) return row[colName];
        return row;
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA')) {
            out.push(await s.all());
          } else {
            out.push(await s.run());
          }
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { success: true };
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    _map: map,
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') {
        try { return JSON.parse(val); } catch (_) { return null; }
      }
      return val;
    },
    async put(k, v) {
      map.set(k, String(v));
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys };
    },
  };
}

function makeEnv(sqlite) {
  return {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    GATEWAY_ENC_KEY: ENC_KEY,
    PAYMENT_WEBHOOK_SECRET: LEGACY_WH_SECRET,
  };
}

async function seedShopSession(env, { token, kode, peran, nama = 'Tester' }) {
  await env.ADMIN_KV.put(
    'shop_sess:' + token,
    JSON.stringify({
      kode_warung: kode,
      peran,
      nama,
      expiresAt: Date.now() + 60 * 60 * 1000,
    })
  );
}

async function callWorker(worker, env, urlPath, { method = 'POST', body = null, headers = {}, rawBody = null } = {}) {
  const hdrs = new Headers(headers);
  let payload;
  if (rawBody !== null) {
    payload = rawBody;
  } else if (body !== null && method !== 'GET') {
    if (!hdrs.has('content-type')) hdrs.set('content-type', 'application/json');
    payload = JSON.stringify(body);
  }
  const req = new Request('https://kasirmudah.test' + urlPath, {
    method,
    headers: hdrs,
    body: method === 'GET' ? undefined : payload,
  });
  const waitPromises = [];
  const ctx = { waitUntil(p) { waitPromises.push(Promise.resolve(p).catch(() => {})); } };
  const res = await worker.fetch(req, env, ctx);
  await Promise.all(waitPromises);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, text, json, headers: res.headers };
}

function seedShopFixtures(sqlite) {
  const futureDate = '2099-12-31';
  const insertLic = sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, katalog, status)
    VALUES (?, ?, ?, ?, ?, 1, ?, 'RM 99', 'bulanan', 'pro', 1, 'aktif')
  `);
  insertLic.run('lic-my', 'KM-MY-01', 'Warung MY', 'my@test.local', 'hash-my', futureDate);
  insertLic.run('lic-id', 'KM-ID-01', 'Warung ID', 'id@test.local', 'hash-id', futureDate);

  const insertPeng = sqlite.prepare(`
    INSERT INTO pengaturan (id, kedai, nama_warung, qr_bayar_url, katalog_aktif)
    VALUES (?, ?, ?, ?, 1)
  `);
  insertPeng.run('peng-my', 'KM-MY-01', 'Warung MY', 'https://example.test/qr-my.png');
  insertPeng.run('peng-id', 'KM-ID-01', 'Warung ID', '');

  const insertSetting = sqlite.prepare(`
    INSERT INTO settings (id, "key", value) VALUES (?, ?, ?)
  `);
  insertSetting.run('set-cur-my', 'currency_KM-MY-01', 'MYR');
  insertSetting.run('set-cur-id', 'currency_KM-ID-01', 'IDR');
  insertSetting.run('set-neg-my', 'negara_KM-MY-01', JSON.stringify({ negara: 'MY' }));
  insertSetting.run('set-neg-id', 'negara_KM-ID-01', JSON.stringify({ negara: 'ID' }));

  const insertMeja = sqlite.prepare(`
    INSERT INTO mejas (id, kedai, nama) VALUES (?, ?, ?)
  `);
  insertMeja.run('mj-my-1', 'KM-MY-01', 'Meja 1');
  insertMeja.run('mj-my-2', 'KM-MY-01', 'Meja 2');
  insertMeja.run('mj-id-1', 'KM-ID-01', 'Meja 1');
  insertMeja.run('mj-id-2', 'KM-ID-01', 'Meja 2');

  const insertMenu = sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, cara_stok)
    VALUES (?, ?, ?, ?, ?, ?, 'porsi')
  `);
  insertMenu.run('menu-my-1', 'KM-MY-01', 'Nasi Lemak', 12, 5, 10);
  insertMenu.run('menu-id-1', 'KM-ID-01', 'Nasi Goreng', 25000, 10000, 10);
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const billplzMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway-billplz.mjs')).href);
  const midtransMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway-midtrans.mjs')).href);
  const gatewayMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway.mjs')).href);
  const worker = workerMod.default;

  const crypto = require('crypto');
  function hmacSha256Hex(secret, msg) {
    return crypto.createHmac('sha256', secret).update(msg).digest('hex');
  }
  function sha512Hex(msg) {
    return crypto.createHash('sha512').update(msg).digest('hex');
  }

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log('  PASS:', name);
  }

  console.log('Running Paket 1 Tahap 2 tests...');

  // 1. Additive migration safety
  await test('Migrasi aditif 0002 aman di atas 0001 dan tidak merusak data lama', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(loadSql('migrations/0001_baseline.sql'));
    db.prepare(`
      INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status)
      VALUES ('lic-legacy', 'KM-LEG-01', 'Warung Lama', 1, 'aktif')
    `).run();
    db.prepare(`
      INSERT INTO menus (id, kedai, nama, harga, stok)
      VALUES ('menu-legacy', 'KM-LEG-01', 'Kopi Lama', 5, 20)
    `).run();
    db.prepare(`
      INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total)
      VALUES ('ord-legacy', 'KM-LEG-01', 'Meja 1', 'Kopi Lama', 2, 'selesai', '5', '10')
    `).run();

    db.exec(loadSql('migrations/0002_paket1_meja_order_bayar.sql'));

    const lic = db.prepare('SELECT kode_warung, nama_warung FROM licenses WHERE id = ?').get('lic-legacy');
    const menu = db.prepare('SELECT nama, harga, stok FROM menus WHERE id = ?').get('menu-legacy');
    const ord = db.prepare('SELECT status, total FROM orders WHERE id = ?').get('ord-legacy');
    assert.strictEqual(lic.kode_warung, 'KM-LEG-01');
    assert.strictEqual(menu.nama, 'Kopi Lama');
    assert.strictEqual(Number(menu.stok), 20);
    assert.strictEqual(ord.status, 'selesai');
    assert.strictEqual(ord.total, '10');

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
    for (const t of [
      'payment_gateway_config',
      'payment_transactions',
      'webhook_events',
      'payment_parts',
      'table_groups',
      'loyalty_config',
      'loyalty_customers',
      'loyalty_ledger',
    ]) {
      assert.ok(tables.includes(t), 'Tabel baru tidak ada: ' + t);
    }
    db.close();
  });

  // 2. Shared DB for end-to-end API flows
  const db = new DatabaseSync(':memory:');
  db.exec(loadSql('schema.sql'));
  seedShopFixtures(db);
  const env = makeEnv(db);
  await seedShopSession(env, { token: 'tok-bos-my', kode: 'KM-MY-01', peran: 'bos', nama: 'Bos MY' });
  await seedShopSession(env, { token: 'tok-kasir-my', kode: 'KM-MY-01', peran: 'kasir', nama: 'Kasir MY' });
  await seedShopSession(env, { token: 'tok-bos-id', kode: 'KM-ID-01', peran: 'bos', nama: 'Bos ID' });

  const BILLPLZ_API_KEY = 'bpz-secret-api-key-my-123';
  const BILLPLZ_X_SIG = 'bpz-x-signature-key-my-456';
  const MIDTRANS_SERVER_KEY = 'SB-Mid-server-id-789';

  await test('Public status: cara_a_aktif false sebelum BOS simpan gateway', async () => {
    const res = await callWorker(worker, env, '/api/gateway/config/status-public', {
      body: { kode_warung: 'KM-MY-01', source: 'katalog' },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.ok, true);
    assert.strictEqual(res.json.cara_a_aktif, false);
    assert.strictEqual(res.json.qr_statis_tersedia, true);
    assert.strictEqual(res.json.expiry_minutes, 15);
  });

  await test('BYO gateway: non-BOS ditolak 403, secret terenkripsi v1:, tidak pernah dikembalikan', async () => {
    const denySave = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-kasir-my' },
      body: { kode_warung: 'KM-MY-01', provider: 'billplz', mode: 'sandbox', aktif: true, api_key: BILLPLZ_API_KEY, webhook_secret: BILLPLZ_X_SIG },
    });
    assert.strictEqual(denySave.status, 403);

    const denyGet = await callWorker(worker, env, '/api/gateway/config/get', {
      headers: { Authorization: 'Bearer tok-kasir-my' },
      body: { kode_warung: 'KM-MY-01' },
    });
    assert.strictEqual(denyGet.status, 403);

    const saveMy = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: {
        kode_warung: 'KM-MY-01',
        provider: 'billplz',
        mode: 'sandbox',
        aktif: true,
        api_key: BILLPLZ_API_KEY,
        webhook_secret: BILLPLZ_X_SIG,
        extra: { collection_id: 'coll_my_01' },
      },
    });
    assert.strictEqual(saveMy.status, 200);
    assert.strictEqual(saveMy.json.ok, true);
    assert.strictEqual(saveMy.json.config.has_api_key, true);
    assert.strictEqual(saveMy.json.config.has_webhook_secret, true);
    assert.strictEqual(saveMy.json.config.has_extra, true);
    assert.ok(!saveMy.text.includes(BILLPLZ_API_KEY), 'Response save bocor api_key!');
    assert.ok(!saveMy.text.includes(BILLPLZ_X_SIG), 'Response save bocor webhook_secret!');

    const rawRow = db.prepare('SELECT api_key_enc, webhook_secret_enc, extra_json_enc FROM payment_gateway_config WHERE kedai = ?').get('KM-MY-01');
    assert.ok(rawRow.api_key_enc.startsWith('v1:'));
    assert.ok(rawRow.webhook_secret_enc.startsWith('v1:'));
    assert.ok(rawRow.extra_json_enc.startsWith('v1:'));
    assert.ok(!rawRow.api_key_enc.includes(BILLPLZ_API_KEY));
    assert.ok(!rawRow.webhook_secret_enc.includes(BILLPLZ_X_SIG));

    const getMy = await callWorker(worker, env, '/api/gateway/config/get', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: { kode_warung: 'KM-MY-01' },
    });
    assert.strictEqual(getMy.status, 200);
    assert.strictEqual(getMy.json.config.aktif, true);
    assert.strictEqual(getMy.json.config.provider, 'billplz');
    assert.ok(!getMy.text.includes(BILLPLZ_API_KEY), 'Response get bocor api_key!');
    assert.ok(!getMy.text.includes(BILLPLZ_X_SIG), 'Response get bocor webhook_secret!');

    const pubMy = await callWorker(worker, env, '/api/gateway/config/status-public', {
      body: { kode_warung: 'KM-MY-01', source: 'katalog' },
    });
    assert.strictEqual(pubMy.status, 200);
    assert.strictEqual(pubMy.json.cara_a_aktif, true);
    assert.strictEqual(pubMy.json.provider, 'billplz');
    assert.strictEqual(pubMy.json.flow, 'checkout_url');

    // Configure Midtrans for KM-ID-01
    const saveId = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-id' },
      body: {
        kode_warung: 'KM-ID-01',
        provider: 'midtrans',
        mode: 'sandbox',
        aktif: true,
        api_key: MIDTRANS_SERVER_KEY,
        webhook_secret: MIDTRANS_SERVER_KEY,
        extra: { acquirer: 'gopay' },
      },
    });
    assert.strictEqual(saveId.status, 200);
    assert.strictEqual(saveId.json.config.provider, 'midtrans');
    assert.ok(!saveId.text.includes(MIDTRANS_SERVER_KEY), 'Response save Midtrans bocor server key!');
  });

  // 3. Billplz flow + meja session binding + webhook form-urlencoded + idempotency
  await test('Billplz Cara A: order tunggu -> create-dynamic -> binding sesi meja -> webhook palsu 401 -> webhook valid 200 -> duplikat diabaikan', async () => {
    const origFetch = global.fetch;
    let lastBillplzReq = null;
    global.fetch = async (url, init) => {
      if (String(url).includes('billplz-sandbox.com/api/v3/bills')) {
        lastBillplzReq = { url: String(url), body: JSON.parse(init.body), auth: init.headers.Authorization };
        return new Response(JSON.stringify({
          id: 'bill_my_001',
          url: 'https://www.billplz-sandbox.com/bills/bill_my_001',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return origFetch(url, init);
    };

    try {
      // Order Meja 1
      const ord1 = await callWorker(worker, env, '/api/order/create', {
        body: {
          kode_warung: 'KM-MY-01',
          source: 'katalog',
          meja: 'Meja 1',
          menu_id: 'menu-my-1',
          menu: 'Nasi Lemak',
          qty: 1,
          harga: 12,
        },
      });
      assert.strictEqual(ord1.status, 200);
      assert.strictEqual(ord1.json.row.status, 'tunggu');
      assert.ok(ord1.json.meja_session_token, 'meja_session_token harus dikembalikan');
      const meja1OrderId = ord1.json.row.id;
      const meja1Token = ord1.json.meja_session_token;

      // Stok belum terpotong sebelum webhook lunas
      const menuBefore = db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-my-1');
      assert.strictEqual(Number(menuBefore.stok), 10);

      // Order Meja 2
      const ord2 = await callWorker(worker, env, '/api/order/create', {
        body: {
          kode_warung: 'KM-MY-01',
          source: 'katalog',
          meja: 'Meja 2',
          menu_id: 'menu-my-1',
          menu: 'Nasi Lemak',
          qty: 1,
          harga: 12,
        },
      });
      assert.strictEqual(ord2.status, 200);
      const meja2Token = ord2.json.meja_session_token;

      // Meja 2 mencoba create-dynamic untuk order Meja 1 -> ditolak 403
      const hijackCreate = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': meja2Token },
        body: { kode_warung: 'KM-MY-01', source: 'katalog', meja: 'Meja 2', orderIds: [meja1OrderId] },
      });
      assert.strictEqual(hijackCreate.status, 403);

      // Meja 1 create-dynamic sah
      const dynRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': meja1Token },
        body: { kode_warung: 'KM-MY-01', source: 'katalog', meja: 'Meja 1', orderIds: [meja1OrderId] },
      });
      assert.strictEqual(dynRes.status, 200);
      assert.strictEqual(dynRes.json.ok, true);
      assert.strictEqual(dynRes.json.provider, 'billplz');
      assert.strictEqual(dynRes.json.flow, 'checkout_url');
      assert.ok(dynRes.json.payment_ref.includes('KM_MY_01'), 'payment_ref wajib mengandung identitas kedai');
      assert.strictEqual(dynRes.json.checkout_url, 'https://www.billplz-sandbox.com/bills/bill_my_001');
      assert.ok(lastBillplzReq && lastBillplzReq.body.reference_1 === dynRes.json.payment_ref);
      assert.strictEqual(lastBillplzReq.body.due_at, dynRes.json.expires_at, 'Billplz due_at harus sama dengan expires_at (15 menit)');
      const dueDiffMs = Date.parse(lastBillplzReq.body.due_at) - Date.now();
      assert.ok(dueDiffMs > 13 * 60 * 1000 && dueDiffMs <= 16 * 60 * 1000, 'due_at Billplz harus ~15 menit ke depan');
      const paymentRef = dynRes.json.payment_ref;

      // Meja 2 mencoba check-dynamic milik Meja 1 -> ditolak 403
      const hijackCheck = await callWorker(worker, env, '/api/payment/check-dynamic', {
        headers: { 'x-meja-token': meja2Token },
        body: { payment_ref: paymentRef },
      });
      assert.strictEqual(hijackCheck.status, 403);

      // Meja 1 check-dynamic sah -> pending
      const checkPending = await callWorker(worker, env, '/api/payment/check-dynamic', {
        headers: { 'x-meja-token': meja1Token },
        body: { payment_ref: paymentRef },
      });
      assert.strictEqual(checkPending.status, 200);
      assert.strictEqual(checkPending.json.status, 'pending');

      // Webhook Billplz (form-urlencoded) signature palsu -> 401
      const fakePayload = {
        id: 'bill_my_001',
        collection_id: 'coll_my_01',
        paid: 'true',
        state: 'paid',
        amount: '1200',
        reference_1: paymentRef,
        x_signature: '0000deadbeef',
      };
      const fakeRes = await callWorker(worker, env, '/api/webhook/payment', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        rawBody: new URLSearchParams(fakePayload).toString(),
      });
      assert.strictEqual(fakeRes.status, 401);
      assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(meja1OrderId).status, 'tunggu');

      // Webhook Billplz valid (form-urlencoded) -> promosi tunggu -> baru & potong stok 1
      const validBase = {
        id: 'bill_my_001',
        collection_id: 'coll_my_01',
        paid: 'true',
        state: 'paid',
        amount: '1200',
        reference_1: paymentRef,
      };
      const sigSource = billplzMod.buildBillplzSignatureSource(validBase);
      const validSig = hmacSha256Hex(BILLPLZ_X_SIG, sigSource);
      const validForm = new URLSearchParams({ ...validBase, x_signature: validSig }).toString();

      const whOk = await callWorker(worker, env, '/api/webhook/payment', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        rawBody: validForm,
      });
      assert.strictEqual(whOk.status, 200);
      assert.strictEqual(whOk.json.ok, true);
      assert.strictEqual(whOk.json.promotedCount, 1);
      const promotedRow = db.prepare('SELECT status, bayar FROM orders WHERE id = ?').get(meja1OrderId);
      assert.strictEqual(promotedRow.status, 'baru');
      assert.strictEqual(promotedRow.bayar, 'QR_BILLPLZ');
      assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-my-1').stok), 9);

      // Duplikat webhook Billplz -> duplicateIgnored, stok tidak dipotong 2x
      const whDup = await callWorker(worker, env, '/api/webhook/payment', {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        rawBody: validForm,
      });
      assert.strictEqual(whDup.status, 200);
      assert.strictEqual(whDup.json.duplicateIgnored, true);
      assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-my-1').stok), 9);

      // JSON duplicate juga terblokir
      const whDupJson = await callWorker(worker, env, '/api/webhook/payment', {
        body: { ...validBase, x_signature: validSig },
      });
      assert.strictEqual(whDupJson.status, 200);
      assert.strictEqual(whDupJson.json.duplicateIgnored, true);

      // Check-dynamic setelah lunas -> paid
      const checkPaid = await callWorker(worker, env, '/api/payment/check-dynamic', {
        headers: { 'x-meja-token': meja1Token },
        body: { payment_ref: paymentRef },
      });
      assert.strictEqual(checkPaid.status, 200);
      assert.strictEqual(checkPaid.json.status, 'paid');
    } finally {
      global.fetch = origFetch;
    }
  });

  // 4. Midtrans flow + cross-shop signature rejection + idempotency
  await test('Midtrans QRIS Cara A: qr_string -> signature palsu & lintas kedai 401 -> valid SHA-512 200 -> duplikat diabaikan', async () => {
    const origFetch = global.fetch;
    global.fetch = async (url, init) => {
      if (String(url).includes('api.sandbox.midtrans.com/v2/charge')) {
        const sent = JSON.parse(init.body);
        assert.strictEqual(sent.payment_type, 'qris');
        assert.strictEqual(sent.transaction_details.gross_amount, 25000);
        return new Response(JSON.stringify({
          status_code: '201',
          transaction_id: 'mid-tx-001',
          qr_string: '00020101021226590014ID.TEST.QRIS',
          actions: [{ name: 'generate-qr-code', url: 'https://api.sandbox.midtrans.com/v2/qris/mid-tx-001/qr-code' }],
        }), { status: 201, headers: { 'content-type': 'application/json' } });
      }
      return origFetch(url, init);
    };

    try {
      const ordId = await callWorker(worker, env, '/api/order/create', {
        body: {
          kode_warung: 'KM-ID-01',
          source: 'katalog',
          meja: 'Meja 1',
          menu_id: 'menu-id-1',
          menu: 'Nasi Goreng',
          qty: 1,
          harga: 25000,
        },
      });
      assert.strictEqual(ordId.status, 200);
      assert.strictEqual(ordId.json.row.status, 'tunggu');
      const orderId = ordId.json.row.id;
      const mejaToken = ordId.json.meja_session_token;

      const dynRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': mejaToken },
        body: { kode_warung: 'KM-ID-01', source: 'katalog', meja: 'Meja 1', orderIds: [orderId] },
      });
      assert.strictEqual(dynRes.status, 200);
      assert.strictEqual(dynRes.json.provider, 'midtrans');
      assert.strictEqual(dynRes.json.flow, 'qris');
      assert.ok(dynRes.json.payment_ref.includes('KM_ID_01'));
      assert.ok(dynRes.json.qr_string.startsWith('000201'));
      assert.ok(dynRes.json.qr_url.includes('qr-code'));
      const paymentRef = dynRes.json.payment_ref;

      // Cross-shop mismatch: signed dengan secret Billplz milik KM-MY-01
      const crossSig = sha512Hex(paymentRef + '200' + '25000.00' + BILLPLZ_X_SIG);
      const crossRes = await callWorker(worker, env, '/api/webhook/payment', {
        body: {
          order_id: paymentRef,
          status_code: '200',
          gross_amount: '25000.00',
          transaction_id: 'mid-tx-001',
          transaction_status: 'settlement',
          signature_key: crossSig,
        },
      });
      assert.strictEqual(crossRes.status, 401);
      assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId).status, 'tunggu');

      // Fake signature -> 401
      const fakeRes = await callWorker(worker, env, '/api/webhook/payment', {
        body: {
          order_id: paymentRef,
          status_code: '200',
          gross_amount: '25000.00',
          transaction_id: 'mid-tx-001',
          transaction_status: 'settlement',
          signature_key: 'bad-sig',
        },
      });
      assert.strictEqual(fakeRes.status, 401);

      // Valid SHA-512 signature -> promosi tunggu -> baru & potong stok 1
      const validSig = sha512Hex(paymentRef + '200' + '25000.00' + MIDTRANS_SERVER_KEY);
      const whPayload = {
        order_id: paymentRef,
        status_code: '200',
        gross_amount: '25000.00',
        transaction_id: 'mid-tx-001',
        transaction_status: 'settlement',
        signature_key: validSig,
      };
      const whOk = await callWorker(worker, env, '/api/webhook/payment', { body: whPayload });
      assert.strictEqual(whOk.status, 200);
      assert.strictEqual(whOk.json.promotedCount, 1);
      const promoted = db.prepare('SELECT status, bayar FROM orders WHERE id = ?').get(orderId);
      assert.strictEqual(promoted.status, 'baru');
      assert.strictEqual(promoted.bayar, 'QR_MIDTRANS');
      assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 9);

      // Duplikat webhook Midtrans -> duplicateIgnored, stok tidak terpotong lagi
      const whDup = await callWorker(worker, env, '/api/webhook/payment', { body: whPayload });
      assert.strictEqual(whDup.status, 200);
      assert.strictEqual(whDup.json.duplicateIgnored, true);
      assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 9);
    } finally {
      global.fetch = origFetch;
    }
  });

  // 5. Cara A 15-minute expiry (lazy on-demand, tanpa cron)
  await test('Cara A kedaluwarsa 15 menit (lazy): tx expired, order batal, webhook telat tidak promosi', async () => {
    const origFetch = global.fetch;
    global.fetch = async (url) => {
      if (String(url).includes('api.sandbox.midtrans.com/v2/charge')) {
        return new Response(JSON.stringify({
          status_code: '201',
          transaction_id: 'mid-tx-exp-1',
          qr_string: '000201010212EXPTEST',
          actions: [{ name: 'generate-qr-code', url: 'https://api.sandbox.midtrans.com/v2/qris/mid-tx-exp-1/qr-code' }],
        }), { status: 201, headers: { 'content-type': 'application/json' } });
      }
      return origFetch(url);
    };

    try {
      const ordExp = await callWorker(worker, env, '/api/order/create', {
        body: {
          kode_warung: 'KM-ID-01',
          source: 'katalog',
          meja: 'Meja 2',
          menu_id: 'menu-id-1',
          menu: 'Nasi Goreng',
          qty: 1,
          harga: 25000,
        },
      });
      const orderId = ordExp.json.row.id;
      const mejaToken = ordExp.json.meja_session_token;

      const dynRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': mejaToken },
        body: { kode_warung: 'KM-ID-01', source: 'katalog', meja: 'Meja 2', orderIds: [orderId] },
      });
      const paymentRef = dynRes.json.payment_ref;

      // Mundurkan expires_at melewati 15 menit
      const pastIso = new Date(Date.now() - 60 * 1000).toISOString();
      db.prepare('UPDATE payment_transactions SET expires_at = ? WHERE payment_ref = ?').run(pastIso, paymentRef);

      const checkExp = await callWorker(worker, env, '/api/payment/check-dynamic', {
        headers: { 'x-meja-token': mejaToken },
        body: { payment_ref: paymentRef },
      });
      assert.strictEqual(checkExp.status, 200);
      assert.strictEqual(checkExp.json.status, 'expired');
      assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId).status, 'batal');

      // Webhook telat setelah expired -> tidak boleh naikkan ke baru
      const validSig = sha512Hex(paymentRef + '200' + '25000.00' + MIDTRANS_SERVER_KEY);
      const lateWh = await callWorker(worker, env, '/api/webhook/payment', {
        body: {
          order_id: paymentRef,
          status_code: '200',
          gross_amount: '25000.00',
          transaction_id: 'mid-tx-exp-1',
          transaction_status: 'settlement',
          signature_key: validSig,
        },
      });
      assert.strictEqual(lateWh.status, 200);
      assert.strictEqual(lateWh.json.expired, true);
      assert.strictEqual(lateWh.json.promotedCount, 0);
      assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId).status, 'batal');
      assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 9);
    } finally {
      global.fetch = origFetch;
    }
  });

  // 6. payment_parts schema constraint (amount_sen > 0, terpisah dari orders.items)
  await test('Tabel payment_parts: CHECK amount_sen > 0 dan total bagian sama dengan tagihan', async () => {
    assert.throws(() => {
      db.prepare(`
        INSERT INTO payment_parts (id, kedai, order_id, metode, amount_sen, payment_ref)
        VALUES ('pp-bad', 'KM-MY-01', 'ord-x', 'TUNAI', 0, '')
      `).run();
    });
    assert.throws(() => {
      db.prepare(`
        INSERT INTO payment_parts (id, kedai, order_id, metode, amount_sen, payment_ref)
        VALUES ('pp-neg', 'KM-MY-01', 'ord-x', 'QR', -100, '')
      `).run();
    });
    db.prepare(`
      INSERT INTO payment_parts (id, kedai, order_id, metode, amount_sen, payment_ref)
      VALUES ('pp-1', 'KM-MY-01', 'ord-mix-1', 'TUNAI', 700, '')
    `).run();
    db.prepare(`
      INSERT INTO payment_parts (id, kedai, order_id, metode, amount_sen, payment_ref)
      VALUES ('pp-2', 'KM-MY-01', 'ord-mix-1', 'QR_STATIS', 500, 'REF-MIX-1')
    `).run();
    const sumRow = db.prepare('SELECT SUM(amount_sen) AS total_sen FROM payment_parts WHERE kedai = ? AND order_id = ?').get('KM-MY-01', 'ord-mix-1');
    assert.strictEqual(Number(sumRow.total_sen), 1200);
  });

  // 7. Legacy /api/webhook/payment with PAYMENT_WEBHOOK_SECRET preserved
  await test('Jalur legacy /api/webhook/payment dengan PAYMENT_WEBHOOK_SECRET tetap jalan', async () => {
    const legacyOrdId = 'ord-legacy-wh-1';
    db.prepare(`
      INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total)
      VALUES (?, 'KM-MY-01', 'Meja 2', 'Nasi Lemak', 'menu-my-1', 1, 'tunggu', '12', '12')
    `).run(legacyOrdId);

    const denyLegacy = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-webhook-secret': 'wrong-secret' },
      body: { orderIds: [legacyOrdId], status_pembayaran: 'paid', payment_ref: 'LEGACY-001' },
    });
    assert.strictEqual(denyLegacy.status, 401);

    const okLegacy = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-webhook-secret': LEGACY_WH_SECRET },
      body: { orderIds: [legacyOrdId], status_pembayaran: 'paid', payment_ref: 'LEGACY-001' },
    });
    assert.strictEqual(okLegacy.status, 200);
    assert.strictEqual(okLegacy.json.ok, true);
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(legacyOrdId).status, 'baru');
  });

  // Sanity: adapter registry exposes billplz, midtrans, toyyibpay, and xendit
  await test('Registry adapter berisi billplz, midtrans, toyyibpay, dan xendit', async () => {
    assert.deepStrictEqual(Object.keys(gatewayMod.GATEWAY_ADAPTERS).sort(), ['billplz', 'midtrans', 'toyyibpay', 'xendit']);
    assert.strictEqual(typeof billplzMod.createCharge, 'function');
    assert.strictEqual(typeof midtransMod.createCharge, 'function');
    assert.strictEqual(typeof gatewayMod.GATEWAY_ADAPTERS.toyyibpay.createCharge, 'function');
    assert.strictEqual(typeof gatewayMod.GATEWAY_ADAPTERS.xendit.createCharge, 'function');
  });

  // 8. One active pending payment per table (reuse same order/amount, expire mismatched)
  await test('Satu meja satu pembayaran aktif: duplikat kembalikan ref sama & gateway 1x; beda order/amount expire lama', async () => {
    const origFetch = global.fetch;
    let billplzCalls = 0;
    let lastBillplzBody = null;
    global.fetch = async (url, init) => {
      if (String(url).includes('billplz-sandbox.com/api/v3/bills')) {
        billplzCalls += 1;
        lastBillplzBody = JSON.parse(init.body);
        return new Response(JSON.stringify({
          id: 'bill_dedup_' + billplzCalls,
          url: 'https://www.billplz-sandbox.com/bills/bill_dedup_' + billplzCalls,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return origFetch(url, init);
    };

    try {
      const ordA = await callWorker(worker, env, '/api/order/create', {
        body: {
          kode_warung: 'KM-MY-01',
          source: 'katalog',
          meja: 'Meja 2',
          menu_id: 'menu-my-1',
          menu: 'Nasi Lemak',
          qty: 1,
          harga: 12,
        },
      });
      assert.strictEqual(ordA.status, 200);
      const orderAId = ordA.json.row.id;
      const meja2Tok = ordA.json.meja_session_token;

      // Panggilan pertama -> memanggil gateway
      const dyn1 = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': meja2Tok },
        body: { kode_warung: 'KM-MY-01', source: 'katalog', meja: 'Meja 2', orderIds: [orderAId] },
      });
      assert.strictEqual(dyn1.status, 200);
      assert.strictEqual(billplzCalls, 1);
      assert.ok(lastBillplzBody && lastBillplzBody.due_at === dyn1.json.expires_at);

      // Panggilan kedua berturut-turut dengan order & amount sama -> ref sama, gateway tetap 1x
      const dyn2 = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': meja2Tok },
        body: { kode_warung: 'KM-MY-01', source: 'katalog', meja: 'Meja 2', orderIds: [orderAId] },
      });
      assert.strictEqual(dyn2.status, 200);
      assert.strictEqual(dyn2.json.payment_ref, dyn1.json.payment_ref);
      assert.strictEqual(dyn2.json.reused, true);
      assert.strictEqual(billplzCalls, 1);

      // Tambah order baru di Meja 2 -> beda order/amount -> pending lama expired, buat yang baru
      const ordB = await callWorker(worker, env, '/api/order/create', {
        headers: { 'x-meja-token': meja2Tok },
        body: {
          kode_warung: 'KM-MY-01',
          source: 'katalog',
          meja: 'Meja 2',
          meja_session_token: meja2Tok,
          menu_id: 'menu-my-1',
          menu: 'Nasi Lemak',
          qty: 1,
          harga: 12,
        },
      });
      assert.strictEqual(ordB.status, 200);
      const orderBId = ordB.json.row.id;

      const dyn3 = await callWorker(worker, env, '/api/payment/create-dynamic', {
        headers: { 'x-meja-token': meja2Tok },
        body: { kode_warung: 'KM-MY-01', source: 'katalog', meja: 'Meja 2', orderIds: [orderAId, orderBId] },
      });
      assert.strictEqual(dyn3.status, 200);
      assert.notStrictEqual(dyn3.json.payment_ref, dyn1.json.payment_ref);
      assert.strictEqual(billplzCalls, 2);

      const oldRow = db.prepare('SELECT status FROM payment_transactions WHERE payment_ref = ?').get(dyn1.json.payment_ref);
      const newRow = db.prepare('SELECT status FROM payment_transactions WHERE payment_ref = ?').get(dyn3.json.payment_ref);
      const pendingRows = db.prepare("SELECT payment_ref FROM payment_transactions WHERE kedai = 'KM-MY-01' AND meja = 'Meja 2' AND status = 'pending'").all();
      assert.strictEqual(oldRow.status, 'expired');
      assert.strictEqual(newRow.status, 'pending');
      assert.strictEqual(pendingRows.length, 1);
      assert.strictEqual(pendingRows[0].payment_ref, dyn3.json.payment_ref);
    } finally {
      global.fetch = origFetch;
    }
  });

  db.close();
  console.log('PAKET1_TAHAP2_PASSED (' + passed + '/' + passed + ' tests)');
}

runTests().catch((err) => {
  console.error('PAKET1_TAHAP2_FAILED:', err);
  process.exit(1);
});
