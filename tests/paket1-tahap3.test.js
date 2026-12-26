const assert = require('assert');
const crypto = require('crypto');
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

function hmacSha256Hex(secret, msg) {
  return crypto.createHmac('sha256', secret).update(msg).digest('hex');
}

function sha512Hex(msg) {
  return crypto.createHash('sha512').update(msg).digest('hex');
}

function makeSqliteD1(sqlite, hooks = {}) {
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
          if (typeof hooks.beforeBatchStmt === 'function') {
            hooks.beforeBatchStmt(s._sql, s._params);
          }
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
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') {
        try { return JSON.parse(val); } catch (_) { return null; }
      }
      return val;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys };
    },
  };
}

function makeBroadcastCapture() {
  const events = [];
  return {
    events,
    ns: {
      idFromName(name) { return name; },
      get(id) {
        return {
          async fetch(url, init) {
            try {
              const payload = JSON.parse(init.body || '{}');
              events.push({ hub: String(id), ...payload });
            } catch (_) {}
            return new Response('ok', { status: 200 });
          },
        };
      },
    },
  };
}

function makeEnv(sqlite, hooks = {}, capture = null) {
  const env = {
    DB: makeSqliteD1(sqlite, hooks),
    ADMIN_KV: makeMockKv(),
    GATEWAY_ENC_KEY: ENC_KEY,
    PAYMENT_WEBHOOK_SECRET: LEGACY_WH_SECRET,
  };
  if (capture) env.KEDAI_ROOM = capture.ns;
  return env;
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

function seedFixtures(sqlite) {
  const futureDate = '2099-12-31';
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, katalog, status)
    VALUES (?, ?, ?, ?, ?, 1, ?, 'RM 99', 'bulanan', 'pro', 1, 'aktif')
  `).run('lic-my', 'KM-MY-01', 'Warung MY', 'my@test.local', 'hash-my', futureDate);
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, katalog, status)
    VALUES (?, ?, ?, ?, ?, 1, ?, 'RM 99', 'bulanan', 'pro', 1, 'aktif')
  `).run('lic-id', 'KM-ID-01', 'Warung ID', 'id@test.local', 'hash-id', futureDate);
  sqlite.prepare(`
    INSERT INTO pengaturan (id, kedai, nama_warung, qr_bayar_url, katalog_aktif)
    VALUES ('peng-my', 'KM-MY-01', 'Warung MY', '', 1)
  `).run();
  sqlite.prepare(`
    INSERT INTO pengaturan (id, kedai, nama_warung, qr_bayar_url, katalog_aktif)
    VALUES ('peng-id', 'KM-ID-01', 'Warung ID', '', 1)
  `).run();
  sqlite.prepare(`INSERT INTO settings (id, "key", value) VALUES ('set-cur-my', 'currency_KM-MY-01', 'MYR')`).run();
  sqlite.prepare(`INSERT INTO settings (id, "key", value) VALUES ('set-cur-id', 'currency_KM-ID-01', 'IDR')`).run();
  sqlite.prepare(`INSERT INTO settings (id, "key", value) VALUES ('set-neg-my', 'negara_KM-MY-01', ?)`).run(JSON.stringify({ negara: 'MY' }));
  sqlite.prepare(`INSERT INTO settings (id, "key", value) VALUES ('set-neg-id', 'negara_KM-ID-01', ?)`).run(JSON.stringify({ negara: 'ID' }));
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama) VALUES ('mj-my-1', 'KM-MY-01', 'Meja 1')`).run();
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama) VALUES ('mj-id-1', 'KM-ID-01', 'Meja 1')`).run();
  sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, cara_stok)
    VALUES ('menu-my-1', 'KM-MY-01', 'Nasi Lemak', 12, 5, 10, 'porsi')
  `).run();
  sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, cara_stok)
    VALUES ('menu-id-1', 'KM-ID-01', 'Nasi Goreng', 25000, 10000, 10, 'porsi')
  `).run();
}

async function createOrderAndTx(worker, env, { kode, meja, menuId, menu, harga, provider, providerTxId }) {
  const origFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes('billplz-sandbox.com/api/v3/bills')) {
      return new Response(JSON.stringify({
        id: providerTxId,
        url: 'https://www.billplz-sandbox.com/bills/' + providerTxId,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).includes('api.sandbox.midtrans.com/v2/charge')) {
      return new Response(JSON.stringify({
        status_code: '201',
        transaction_id: providerTxId,
        qr_string: '000201010212TESTQR',
        actions: [{ name: 'generate-qr-code', url: 'https://api.sandbox.midtrans.com/v2/qris/' + providerTxId + '/qr-code' }],
      }), { status: 201, headers: { 'content-type': 'application/json' } });
    }
    return origFetch(url);
  };
  try {
    const ord = await callWorker(worker, env, '/api/order/create', {
      body: { kode_warung: kode, source: 'katalog', meja, menu_id: menuId, menu, qty: 1, harga },
    });
    assert.strictEqual(ord.status, 200);
    const orderId = ord.json.row.id;
    const mejaToken = ord.json.meja_session_token;
    const dyn = await callWorker(worker, env, '/api/payment/create-dynamic', {
      headers: { 'x-meja-token': mejaToken },
      body: { kode_warung: kode, source: 'katalog', meja, orderIds: [orderId] },
    });
    assert.strictEqual(dyn.status, 200);
    assert.strictEqual(dyn.json.provider, provider);
    return { orderId, paymentRef: dyn.json.payment_ref, amountSen: dyn.json.amount_sen, mejaToken };
  } finally {
    global.fetch = origFetch;
  }
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const billplzMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway-billplz.mjs')).href);
  const midtransMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway-midtrans.mjs')).href);
  const worker = workerMod.default;

  const BILLPLZ_API_KEY = 'bpz-api-key-t3';
  const BILLPLZ_X_SIG = 'bpz-xsig-key-t3';
  const MIDTRANS_SERVER_KEY = 'SB-Mid-server-t3';

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log('  PASS:', name);
  }

  console.log('Running Paket 1 Tahap 3a tests...');

  await test('Migrasi aditif 0003 aman di atas 0001 + 0002', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(loadSql('migrations/0001_baseline.sql'));
    db.exec(loadSql('migrations/0002_paket1_meja_order_bayar.sql'));
    db.prepare(`
      INSERT INTO payment_transactions (id, payment_ref, kedai, meja, order_ids_json, provider, amount_sen, expires_at)
      VALUES ('tx-old', 'KMP-KM_MY_01-ABC-12345678', 'KM-MY-01', 'Meja 1', '["o1"]', 'billplz', 1200, '2099-01-01T00:00:00.000Z')
    `).run();
    db.exec(loadSql('migrations/0003_webhook_audit_fields.sql'));
    const row = db.prepare('SELECT amount_sen, issue_status, issue_note, received_amount_sen FROM payment_transactions WHERE id = ?').get('tx-old');
    assert.strictEqual(Number(row.amount_sen), 1200);
    assert.strictEqual(row.issue_status, '');
    assert.strictEqual(row.issue_note, '');
    assert.strictEqual(row.received_amount_sen, null);
    db.close();
  });

  await test('Parser nominal presisi tanpa bug floating-point (Billplz & Midtrans)', async () => {
    assert.strictEqual(billplzMod.parseBillplzAmountToSen({ amount: '1200' }), 1200);
    assert.strictEqual(billplzMod.parseBillplzAmountToSen({ amount: 1250 }), 1250);
    assert.strictEqual(billplzMod.parseBillplzAmountToSen({ amount: '12.50' }), null);
    assert.strictEqual(billplzMod.parseBillplzAmountToSen({ amount: '' }), null);
    assert.strictEqual(billplzMod.parseBillplzAmountToSen({ amount: '-100' }), null);

    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '25000.00' }), 2500000);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '25000' }), 2500000);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '25000.5' }), 2500050);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '25000.000' }), 2500000);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '19.99' }), 1999);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '10000.14' }), 1000014);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '25000.01' }), 2500001);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '25000.005' }), null);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '-25000.00' }), null);
    assert.strictEqual(midtransMod.parseMidtransAmountToSen({ gross_amount: '' }), null);
  });

  // Shared DB for API & webhook tests
  const db = new DatabaseSync(':memory:');
  db.exec(loadSql('schema.sql'));
  seedFixtures(db);
  const capture = makeBroadcastCapture();
  const hooks = { beforeBatchStmt: null };
  const env = makeEnv(db, hooks, capture);
  await seedShopSession(env, { token: 'tok-bos-my', kode: 'KM-MY-01', peran: 'bos', nama: 'Bos MY' });
  await seedShopSession(env, { token: 'tok-bos-id', kode: 'KM-ID-01', peran: 'bos', nama: 'Bos ID' });

  await test('Poin 6: saveGatewayConfig Billplz aktif wajib collection_id di backend', async () => {
    const noColl = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: {
        kode_warung: 'KM-MY-01',
        provider: 'billplz',
        mode: 'sandbox',
        aktif: true,
        api_key: BILLPLZ_API_KEY,
        webhook_secret: BILLPLZ_X_SIG,
      },
    });
    assert.strictEqual(noColl.status, 400);
    assert.ok(String(noColl.json.error || '').toLowerCase().includes('collection_id'));

    const emptyColl = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: {
        kode_warung: 'KM-MY-01',
        provider: 'billplz',
        mode: 'sandbox',
        aktif: true,
        api_key: BILLPLZ_API_KEY,
        webhook_secret: BILLPLZ_X_SIG,
        extra: { collection_id: '   ' },
      },
    });
    assert.strictEqual(emptyColl.status, 400);

    // Simpan lengkap -> sukses
    const okMy = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: {
        kode_warung: 'KM-MY-01',
        provider: 'billplz',
        mode: 'sandbox',
        aktif: true,
        api_key: BILLPLZ_API_KEY,
        webhook_secret: BILLPLZ_X_SIG,
        extra: { collection_id: 'coll_t3_my' },
      },
    });
    assert.strictEqual(okMy.status, 200);

    // Update tanpa mengirim extra lagi -> collection_id lama dipertahankan -> tetap sukses
    const keepColl = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: {
        kode_warung: 'KM-MY-01',
        provider: 'billplz',
        mode: 'sandbox',
        aktif: true,
      },
    });
    assert.strictEqual(keepColl.status, 200);

    // Midtrans aktif wajib webhook_secret (tidak butuh collection_id)
    const okId = await callWorker(worker, env, '/api/gateway/config/save', {
      headers: { Authorization: 'Bearer tok-bos-id' },
      body: {
        kode_warung: 'KM-ID-01',
        provider: 'midtrans',
        mode: 'sandbox',
        aktif: true,
        api_key: MIDTRANS_SERVER_KEY,
        webhook_secret: MIDTRANS_SERVER_KEY,
      },
    });
    assert.strictEqual(okId.status, 200);
  });

  await test('Poin 1: Nominal kurang/tidak cocok ditahan (amount_mismatch), order tidak naik, stok utuh, broadcast bos', async () => {
    // Billplz nominal kurang (1100 vs 1200) -> ditahan amount_mismatch
    const bpz = await createOrderAndTx(worker, env, {
      kode: 'KM-MY-01', meja: 'Meja 1', menuId: 'menu-my-1', menu: 'Nasi Lemak', harga: 12,
      provider: 'billplz', providerTxId: 'bill_diff_1',
    });
    capture.events.length = 0;
    const bpzBase = { id: 'bill_diff_1', collection_id: 'coll_t3_my', paid: 'true', state: 'paid', amount: '1100', reference_1: bpz.paymentRef };
    const bpzSig = hmacSha256Hex(BILLPLZ_X_SIG, billplzMod.buildBillplzSignatureSource(bpzBase));
    const bpzRes = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      rawBody: new URLSearchParams({ ...bpzBase, x_signature: bpzSig }).toString(),
    });
    assert.strictEqual(bpzRes.status, 200);
    assert.strictEqual(bpzRes.json.tx_status, 'pending');
    assert.strictEqual(bpzRes.json.issue_status, 'amount_mismatch');
    assert.strictEqual(bpzRes.json.promotedCount, 0);
    const bpzTx = db.prepare('SELECT status, issue_status, received_amount_sen FROM payment_transactions WHERE payment_ref = ?').get(bpz.paymentRef);
    assert.strictEqual(bpzTx.status, 'pending');
    assert.strictEqual(bpzTx.issue_status, 'amount_mismatch');
    assert.strictEqual(Number(bpzTx.received_amount_sen), 1100);
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(bpz.orderId).status, 'tunggu');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-my-1').stok), 10);
    assert.ok(capture.events.some((e) => e.type === 'payment_issue' && e.data && e.data.type === 'amount_mismatch'), 'Wajib ada broadcast amount_mismatch');

    // Midtrans nominal kurang (selisih 1 sen: 24999.99 vs 25000.00) -> ditahan amount_mismatch
    const mid = await createOrderAndTx(worker, env, {
      kode: 'KM-ID-01', meja: 'Meja 1', menuId: 'menu-id-1', menu: 'Nasi Goreng', harga: 25000,
      provider: 'midtrans', providerTxId: 'mid_diff_1',
    });
    capture.events.length = 0;
    const midSig = sha512Hex(mid.paymentRef + '200' + '24999.99' + MIDTRANS_SERVER_KEY);
    const midRes = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: mid.paymentRef,
        status_code: '200',
        gross_amount: '24999.99',
        transaction_id: 'mid_diff_1',
        transaction_status: 'settlement',
        signature_key: midSig,
      },
    });
    assert.strictEqual(midRes.status, 200);
    assert.strictEqual(midRes.json.tx_status, 'pending');
    assert.strictEqual(midRes.json.issue_status, 'amount_mismatch');
    assert.strictEqual(midRes.json.promotedCount, 0);
    const midTx = db.prepare('SELECT status, issue_status, received_amount_sen FROM payment_transactions WHERE payment_ref = ?').get(mid.paymentRef);
    assert.strictEqual(midTx.status, 'pending');
    assert.strictEqual(midTx.issue_status, 'amount_mismatch');
    assert.strictEqual(Number(midTx.received_amount_sen), 2499999);
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(mid.orderId).status, 'tunggu');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 10);
    assert.ok(capture.events.some((e) => e.type === 'payment_issue' && e.data && e.data.type === 'amount_mismatch'), 'Wajib ada broadcast amount_mismatch Midtrans');

    // Kembalikan stok awal untuk tes berikutnya agar ekspektasi stok bersih
    db.prepare("UPDATE menus SET stok = 10 WHERE id IN ('menu-my-1', 'menu-id-1')").run();
  });

  await test('Poin 2: Bayar telat (expired + paid valid) -> paid_late, paid_at terisi, order batal, stok utuh, broadcast bos+kasir', async () => {
    const bpz = await createOrderAndTx(worker, env, {
      kode: 'KM-MY-01', meja: 'Meja 1', menuId: 'menu-my-1', menu: 'Nasi Lemak', harga: 12,
      provider: 'billplz', providerTxId: 'bill_late_1',
    });
    const pastIso = new Date(Date.now() - 120 * 1000).toISOString();
    db.prepare('UPDATE payment_transactions SET expires_at = ? WHERE payment_ref = ?').run(pastIso, bpz.paymentRef);
    capture.events.length = 0;

    const lateBase = { id: 'bill_late_1', collection_id: 'coll_t3_my', paid: 'true', state: 'paid', amount: '1200', reference_1: bpz.paymentRef };
    const lateSig = hmacSha256Hex(BILLPLZ_X_SIG, billplzMod.buildBillplzSignatureSource(lateBase));
    const lateRes = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      rawBody: new URLSearchParams({ ...lateBase, x_signature: lateSig }).toString(),
    });
    assert.strictEqual(lateRes.status, 200);
    assert.strictEqual(lateRes.json.expired, true);
    assert.strictEqual(lateRes.json.paid_late, true);
    assert.strictEqual(lateRes.json.promotedCount, 0);

    const txRow = db.prepare('SELECT status, issue_status, paid_at, received_amount_sen FROM payment_transactions WHERE payment_ref = ?').get(bpz.paymentRef);
    assert.strictEqual(txRow.status, 'expired');
    assert.strictEqual(txRow.issue_status, 'paid_late');
    assert.ok(txRow.paid_at, 'paid_at harus terisi pada paid_late');
    assert.strictEqual(Number(txRow.received_amount_sen), 1200);
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(bpz.orderId).status, 'batal');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-my-1').stok), 10);

    const lateBroadcast = capture.events.find((e) => e.type === 'payment_issue' && e.data && e.data.type === 'paid_late');
    assert.ok(lateBroadcast, 'Harus broadcast payment_issue paid_late');
    assert.deepStrictEqual(lateBroadcast.roles, ['bos', 'kasir']);
  });

  await test("Poin 3: Billplz state 'due' diabaikan (pending), 'deleted' tetap failed & batal order", async () => {
    const txDue = await createOrderAndTx(worker, env, {
      kode: 'KM-MY-01', meja: 'Meja 1', menuId: 'menu-my-1', menu: 'Nasi Lemak', harga: 12,
      provider: 'billplz', providerTxId: 'bill_due_1',
    });
    const dueBase = { id: 'bill_due_1', collection_id: 'coll_t3_my', paid: 'false', state: 'due', amount: '1200', reference_1: txDue.paymentRef };
    const dueSig = hmacSha256Hex(BILLPLZ_X_SIG, billplzMod.buildBillplzSignatureSource(dueBase));
    const dueRes = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      rawBody: new URLSearchParams({ ...dueBase, x_signature: dueSig }).toString(),
    });
    assert.strictEqual(dueRes.status, 200);
    assert.strictEqual(dueRes.json.ignored, true);
    assert.strictEqual(db.prepare('SELECT status FROM payment_transactions WHERE payment_ref = ?').get(txDue.paymentRef).status, 'pending');
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(txDue.orderId).status, 'tunggu');

    // deleted -> failed & order batal
    const delBase = { id: 'bill_due_1', collection_id: 'coll_t3_my', paid: 'false', state: 'deleted', amount: '1200', reference_1: txDue.paymentRef };
    const delSig = hmacSha256Hex(BILLPLZ_X_SIG, billplzMod.buildBillplzSignatureSource(delBase));
    const delRes = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      rawBody: new URLSearchParams({ ...delBase, x_signature: delSig }).toString(),
    });
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.json.tx_status, 'failed');
    assert.strictEqual(db.prepare('SELECT status FROM payment_transactions WHERE payment_ref = ?').get(txDue.paymentRef).status, 'failed');
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(txDue.orderId).status, 'batal');
  });

  await test('Poin 4: Atomik - jika batch gagal saat potong stok, rollback penuh termasuk webhook_events sehingga retry berhasil', async () => {
    const mid = await createOrderAndTx(worker, env, {
      kode: 'KM-ID-01', meja: 'Meja 1', menuId: 'menu-id-1', menu: 'Nasi Goreng', harga: 25000,
      provider: 'midtrans', providerTxId: 'mid_atomic_1',
    });
    const sig = sha512Hex(mid.paymentRef + '200' + '25000.00' + MIDTRANS_SERVER_KEY);
    const payload = {
      order_id: mid.paymentRef,
      status_code: '200',
      gross_amount: '25000.00',
      transaction_id: 'mid_atomic_1',
      transaction_status: 'settlement',
      signature_key: sig,
    };

    // Suntik kegagalan tepat saat statement UPDATE menus (potong stok)
    let injected = false;
    hooks.beforeBatchStmt = (sql) => {
      if (!injected && String(sql || '').includes('UPDATE menus')) {
        injected = true;
        throw new Error('SIMULATED_STOCK_FAILURE');
      }
    };
    const failRes = await callWorker(worker, env, '/api/webhook/payment', { body: payload });
    hooks.beforeBatchStmt = null;
    assert.strictEqual(failRes.status, 500);
    assert.strictEqual(injected, true);

    // Pastikan rollback penuh: tx masih pending, order masih tunggu, stok masih 10, webhook_events belum terkunci
    assert.strictEqual(db.prepare('SELECT status FROM payment_transactions WHERE payment_ref = ?').get(mid.paymentRef).status, 'pending');
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(mid.orderId).status, 'tunggu');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 10);
    const evtAfterFail = db.prepare('SELECT COUNT(*) AS c FROM webhook_events WHERE payment_ref = ?').get(mid.paymentRef);
    assert.strictEqual(Number(evtAfterFail.c), 0, 'webhook_events tidak boleh terkunci saat batch gagal');

    // Retry webhook yang sama -> sekarang berhasil atomik!
    const retryRes = await callWorker(worker, env, '/api/webhook/payment', { body: payload });
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.json.promotedCount, 1);
    assert.strictEqual(db.prepare('SELECT status FROM payment_transactions WHERE payment_ref = ?').get(mid.paymentRef).status, 'paid');
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(mid.orderId).status, 'baru');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 9);

    // Webhook ke-3 -> duplicateIgnored
    const dupRes = await callWorker(worker, env, '/api/webhook/payment', { body: payload });
    assert.strictEqual(dupRes.status, 200);
    assert.strictEqual(dupRes.json.duplicateIgnored, true);
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), 9);
  });

  await test('Poin 5: Referensi KMP-... tidak dikenal balas 200 & catat webhook_events; signature invalid tetap 401', async () => {
    const unknownShopRef = 'KMP-KM_GHOST_99-M1ABC-1234ABCD';
    const resGhost = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: unknownShopRef,
        status_code: '200',
        gross_amount: '10000.00',
        transaction_id: 'ghost-tx-1',
        transaction_status: 'settlement',
        signature_key: 'any-sig',
      },
    });
    assert.strictEqual(resGhost.status, 200);
    assert.strictEqual(resGhost.json.unknownRef, true);
    const ghostEvt = db.prepare('SELECT kedai, payment_ref FROM webhook_events WHERE payment_ref = ?').get(unknownShopRef);
    assert.ok(ghostEvt && ghostEvt.kedai === 'KM-GHOST-99');

    // Kedai dikenal (KM-ID-01) tapi ref tidak ada & signature valid -> 200 + recorded
    const unknownKnownShopRef = 'KMP-KM_ID_01-M1DEF-5678EF01';
    const validUnknownSig = sha512Hex(unknownKnownShopRef + '200' + '15000.00' + MIDTRANS_SERVER_KEY);
    const resKnownValid = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: unknownKnownShopRef,
        status_code: '200',
        gross_amount: '15000.00',
        transaction_id: 'unk-tx-2',
        transaction_status: 'settlement',
        signature_key: validUnknownSig,
      },
    });
    assert.strictEqual(resKnownValid.status, 200);
    assert.strictEqual(resKnownValid.json.unknownRef, true);
    assert.strictEqual(resKnownValid.json.recorded, true);

    // Kedai dikenal (KM-ID-01), ref tidak ada & signature INVALID -> tetap 401
    const resKnownBad = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: 'KMP-KM_ID_01-M1GHI-9012ABCD',
        status_code: '200',
        gross_amount: '15000.00',
        transaction_id: 'unk-tx-3',
        transaction_status: 'settlement',
        signature_key: 'bad-signature',
      },
    });
    assert.strictEqual(resKnownBad.status, 401);
  });

  await test('Poin 7: Refund & chargeback dicatat + broadcast ke BOS saja, order dan stok tidak diubah', async () => {
    const mid = await createOrderAndTx(worker, env, {
      kode: 'KM-ID-01', meja: 'Meja 1', menuId: 'menu-id-1', menu: 'Nasi Goreng', harga: 25000,
      provider: 'midtrans', providerTxId: 'mid_ref_1',
    });
    const stokBefore = Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok);

    // Lunaskan dulu
    const paidSig = sha512Hex(mid.paymentRef + '200' + '25000.00' + MIDTRANS_SERVER_KEY);
    const paidRes = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: mid.paymentRef,
        status_code: '200',
        gross_amount: '25000.00',
        transaction_id: 'mid_ref_1',
        transaction_status: 'settlement',
        signature_key: paidSig,
      },
    });
    assert.strictEqual(paidRes.status, 200);
    const stokAfterPaid = Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok);
    assert.strictEqual(stokAfterPaid, stokBefore - 1);
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(mid.orderId).status, 'baru');

    // Refund datang -> catat & broadcast ke BOS saja, status/order/stok tetap
    capture.events.length = 0;
    const refSig = sha512Hex(mid.paymentRef + '200' + '25000.00' + MIDTRANS_SERVER_KEY);
    const refRes = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: mid.paymentRef,
        status_code: '200',
        gross_amount: '25000.00',
        transaction_id: 'mid_ref_1',
        transaction_status: 'refund',
        signature_key: refSig,
      },
    });
    assert.strictEqual(refRes.status, 200);
    assert.strictEqual(refRes.json.issue_status, 'refund');
    assert.strictEqual(refRes.json.promotedCount, 0);
    const txAfterRef = db.prepare('SELECT status, issue_status FROM payment_transactions WHERE payment_ref = ?').get(mid.paymentRef);
    assert.strictEqual(txAfterRef.status, 'paid');
    assert.strictEqual(txAfterRef.issue_status, 'refund');
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(mid.orderId).status, 'baru');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), stokAfterPaid);
    const refBroadcast = capture.events.find((e) => e.type === 'payment_issue' && e.data && e.data.type === 'refund');
    assert.ok(refBroadcast, 'Harus broadcast refund ke BOS');
    assert.deepStrictEqual(refBroadcast.roles, ['bos']);

    // Chargeback datang -> catat & broadcast ke BOS saja, status/order/stok tetap
    capture.events.length = 0;
    const cbRes = await callWorker(worker, env, '/api/webhook/payment', {
      body: {
        order_id: mid.paymentRef,
        status_code: '200',
        gross_amount: '25000.00',
        transaction_id: 'mid_ref_1',
        transaction_status: 'chargeback',
        signature_key: refSig,
      },
    });
    assert.strictEqual(cbRes.status, 200);
    assert.strictEqual(cbRes.json.issue_status, 'chargeback');
    const txAfterCb = db.prepare('SELECT status, issue_status FROM payment_transactions WHERE payment_ref = ?').get(mid.paymentRef);
    assert.strictEqual(txAfterCb.status, 'paid');
    assert.strictEqual(txAfterCb.issue_status, 'chargeback');
    assert.strictEqual(db.prepare('SELECT status FROM orders WHERE id = ?').get(mid.orderId).status, 'baru');
    assert.strictEqual(Number(db.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-id-1').stok), stokAfterPaid);
    const cbBroadcast = capture.events.find((e) => e.type === 'payment_issue' && e.data && e.data.type === 'chargeback');
    assert.ok(cbBroadcast, 'Harus broadcast chargeback ke BOS');
    assert.deepStrictEqual(cbBroadcast.roles, ['bos']);
  });

  await test('Tahap 3b: Migrasi aditif 0004 aman di atas 0001 + 0002 + 0003', async () => {
    const mdb = new DatabaseSync(':memory:');
    mdb.exec(loadSql('migrations/0001_baseline.sql'));
    mdb.exec(loadSql('migrations/0002_paket1_meja_order_bayar.sql'));
    mdb.exec(loadSql('migrations/0003_webhook_audit_fields.sql'));
    mdb.prepare(`
      INSERT INTO payment_transactions (id, payment_ref, kedai, meja, order_ids_json, provider, amount_sen, issue_status, expires_at)
      VALUES ('tx-3b-old', 'KMP-KM_MY_01-OLD-11223344', 'KM-MY-01', 'Meja 1', '["o1"]', 'billplz', 1200, 'paid_late', '2099-01-01T00:00:00.000Z')
    `).run();
    mdb.exec(loadSql('migrations/0004_payment_issue_resolve.sql'));
    const row = mdb.prepare('SELECT issue_status, issue_resolved_at, issue_resolved_by FROM payment_transactions WHERE id = ?').get('tx-3b-old');
    assert.strictEqual(row.issue_status, 'paid_late');
    assert.strictEqual(row.issue_resolved_at, null);
    assert.strictEqual(row.issue_resolved_by, '');
    mdb.close();
  });

  await test('Tahap 3b: issues/list & issues/resolve khusus BOS, hanya kedai sendiri, urut terbaru, selesai hilang dari daftar', async () => {
    await seedShopSession(env, { token: 'tok-kasir-my', kode: 'KM-MY-01', peran: 'kasir', nama: 'Kasir MY' });
    await seedShopSession(env, { token: 'tok-pelayan-id', kode: 'KM-ID-01', peran: 'pelayan', nama: 'Pelayan ID' });

    // Non-bos ditolak 403
    const denyListKasir = await callWorker(worker, env, '/api/gateway/issues/list', {
      headers: { Authorization: 'Bearer tok-kasir-my' },
      body: { kode_warung: 'KM-MY-01' },
    });
    assert.strictEqual(denyListKasir.status, 403);

    const denyResolvePelayan = await callWorker(worker, env, '/api/gateway/issues/resolve', {
      headers: { Authorization: 'Bearer tok-pelayan-id' },
      body: { kode_warung: 'KM-ID-01', payment_ref: 'ANY' },
    });
    assert.strictEqual(denyResolvePelayan.status, 403);

    // Tambah satu issue lagi di KM-ID-01 dengan timestamp lebih baru agar urutan bisa diverifikasi
    db.prepare(`
      INSERT INTO payment_transactions (id, payment_ref, kedai, meja, order_ids_json, provider, amount_sen, received_amount_sen, currency, status, issue_status, issue_note, expires_at, paid_at, created_at, updated_at)
      VALUES ('tx-id-late-new', 'KMP-KM_ID_01-NEW-AABBCCDD', 'KM-ID-01', 'Meja 9', '["ord-z"]', 'midtrans', 3000000, 3000000, 'IDR', 'expired', 'paid_late', 'Bayar telat baru', '2099-01-01T00:00:00.000Z', '2099-01-01T00:01:00.000Z', '2099-01-01T00:00:00.000Z', '2099-01-01T00:01:00.000Z')
    `).run();

    // Daftar KM-MY-01 hanya berisi issue milik KM-MY-01 (tidak termasuk KM-ID-01 dan tidak termasuk transaksi normal)
    const listMy = await callWorker(worker, env, '/api/gateway/issues/list', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: { kode_warung: 'KM-MY-01' },
    });
    assert.strictEqual(listMy.status, 200);
    assert.strictEqual(listMy.json.ok, true);
    assert.ok(listMy.json.rows.length >= 1, 'KM-MY-01 minimal punya 1 paid_late dari tes Poin 2');
    assert.ok(listMy.json.rows.every((r) => r.kedai === 'KM-MY-01' && r.issue_status !== ''), 'Hanya kedai sendiri & issue_status tidak kosong');

    // Daftar KM-ID-01 urut terbaru (tx-id-late-new di indeks 0) dan hanya milik KM-ID-01
    const listId = await callWorker(worker, env, '/api/gateway/issues/list', {
      headers: { Authorization: 'Bearer tok-bos-id' },
      body: { kode_warung: 'KM-ID-01' },
    });
    assert.strictEqual(listId.status, 200);
    assert.ok(listId.json.rows.length >= 2, 'KM-ID-01 punya minimal 2 issue (chargeback + paid_late baru)');
    assert.strictEqual(listId.json.rows[0].payment_ref, 'KMP-KM_ID_01-NEW-AABBCCDD', 'Harus urut terbaru');
    assert.ok(listId.json.rows.every((r) => r.kedai === 'KM-ID-01' && r.issue_status !== ''));

    // Bos KM-MY-01 tidak bisa resolve masalah milik KM-ID-01
    const crossResolve = await callWorker(worker, env, '/api/gateway/issues/resolve', {
      headers: { Authorization: 'Bearer tok-bos-my' },
      body: { kode_warung: 'KM-MY-01', payment_ref: 'KMP-KM_ID_01-NEW-AABBCCDD' },
    });
    assert.strictEqual(crossResolve.status, 404);

    // Bos KM-ID-01 resolve masalah miliknya -> sukses, kolom terisi, hilang dari list
    capture.events.length = 0;
    const okResolve = await callWorker(worker, env, '/api/gateway/issues/resolve', {
      headers: { Authorization: 'Bearer tok-bos-id' },
      body: { kode_warung: 'KM-ID-01', payment_ref: 'KMP-KM_ID_01-NEW-AABBCCDD' },
    });
    assert.strictEqual(okResolve.status, 200);
    assert.strictEqual(okResolve.json.ok, true);
    assert.ok(okResolve.json.issue_resolved_at);
    assert.strictEqual(okResolve.json.issue_resolved_by, 'Bos ID');

    const dbResolved = db.prepare('SELECT issue_resolved_at, issue_resolved_by FROM payment_transactions WHERE payment_ref = ?').get('KMP-KM_ID_01-NEW-AABBCCDD');
    assert.ok(dbResolved.issue_resolved_at);
    assert.strictEqual(dbResolved.issue_resolved_by, 'Bos ID');

    const resolveBroadcast = capture.events.find((e) => e.type === 'payment_issue' && e.data && e.data.type === 'resolved');
    assert.ok(resolveBroadcast, 'Harus broadcast payment_issue resolved ke BOS');
    assert.deepStrictEqual(resolveBroadcast.roles, ['bos']);

    const listIdAfter = await callWorker(worker, env, '/api/gateway/issues/list', {
      headers: { Authorization: 'Bearer tok-bos-id' },
      body: { kode_warung: 'KM-ID-01' },
    });
    assert.ok(!listIdAfter.json.rows.some((r) => r.payment_ref === 'KMP-KM_ID_01-NEW-AABBCCDD'), 'Issue yang selesai harus hilang dari daftar');
  });

  db.close();
  console.log('PAKET1_TAHAP3_PASSED (' + passed + '/' + passed + ' tests)');
}

runTests().catch((err) => {
  console.error('PAKET1_TAHAP3_FAILED:', err);
  process.exit(1);
});
