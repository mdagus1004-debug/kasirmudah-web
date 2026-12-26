const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const ENC_KEY = 'test-gateway-master-key-min-16-chars';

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

function makeTestEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const events = [];
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    GATEWAY_ENC_KEY: ENC_KEY,
    KEDAI_ROOM: {
      idFromName(name) { return name; },
      get() {
        return {
          async fetch(reqOrUrl, init) {
            let payload = {};
            try {
              if (init && typeof init.body === 'string') payload = JSON.parse(init.body);
              else if (reqOrUrl && typeof reqOrUrl.json === 'function') payload = await reqOrUrl.json();
            } catch (_) {}
            events.push(payload);
            return new Response('ok', { status: 200 });
          },
        };
      },
    },
  };
  return { sqlite, env, events };
}

function seedShop(sqlite, kode, negara = 'MY', currency = 'MYR') {
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, 'Warung ' + kode, 'bos@toko.test', '1234', '2029-12-31', 'RM 99', 'bulanan', 'aktif', now, now);
  sqlite.prepare(
    'INSERT INTO settings ("key", value) VALUES (?, ?)'
  ).run('negara_' + kode, JSON.stringify({ negara, mata_uang: currency }));
  sqlite.prepare(
    'INSERT INTO settings ("key", value) VALUES (?, ?)'
  ).run('mata_uang_' + kode, JSON.stringify({ simbol: currency === 'IDR' ? 'Rp' : 'RM', kode: currency, sen: currency !== 'IDR' }));
}

function seedTungguOrder(sqlite, { id, kode, meja = 'Meja 1', menu = 'Nasi Lemak', harga = 12.5, qty = 2 }) {
  const now = new Date().toISOString();
  const total = harga * qty;
  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, pelayan, bayar, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, kode, meja, menu, qty, 'tunggu', String(harga), String(total), 'QR: Tamu', '', '{}', now, now);
  return total;
}

async function seedBosToken(env, kode) {
  const tok = 'tok_bos_' + kode;
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran: 'bos', nama: 'Bos', expiresAt: Date.now() + 3600000 })
  );
  return tok;
}

async function callWorker(worker, env, urlPath, { method = 'POST', body, rawBody, headers = {}, token } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders['X-Shop-Token'] = token;
  let finalBody = rawBody;
  if (finalBody === undefined && body !== undefined) {
    finalBody = JSON.stringify(body);
    if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
  }
  const waitPromises = [];
  const ctx = { waitUntil(p) { waitPromises.push(p); } };
  const res = await worker.fetch(new Request('https://kasirmudah.app' + urlPath, {
    method,
    headers: reqHeaders,
    body: finalBody,
  }), env, ctx);
  await Promise.allSettled(waitPromises);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runTests() {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const toyyibMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway-toyyibpay.mjs')).href);
  const gwMod = await import(pathToFileURL(path.join(ROOT, 'worker/gateway.mjs')).href);

  // 1. Migrasi 0016 di atas 0001-0015 menjaga data lama & membuka constraint toyyibpay/xendit
  {
    const sqlite = new DatabaseSync(':memory:');
    const migDir = path.join(ROOT, 'migrations');
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    assert.ok(files.includes('0016_gateway_toyyibpay_xendit.sql'), 'Migrasi 0016 harus ada');
    for (const f of files) {
      if (f === '0016_gateway_toyyibpay_xendit.sql') continue;
      sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
    }
    sqlite.prepare(
      'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc) VALUES (?, ?, 1, ?, ?, ?, ?, ?)'
    ).run('pgc_old', 'OLD-MY', 'billplz', 'sandbox', 'enc1', 'enc2', 'enc3');
    sqlite.prepare(
      'INSERT INTO payment_transactions (id, payment_ref, kedai, meja, order_ids_json, provider, amount_sen, currency, status, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('ptx_old', 'KMP-OLD_MY-AAA-11112222', 'OLD-MY', 'Meja 1', '["o1"]', 'billplz', 1000, 'MYR', 'pending', '2030-01-01T00:00:00Z');
    assert.throws(() => {
      sqlite.prepare(
        'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode) VALUES (?, ?, 1, ?, ?)'
      ).run('pgc_fail', 'NEW-MY', 'toyyibpay', 'sandbox');
    });

    sqlite.exec(loadSql('migrations/0016_gateway_toyyibpay_xendit.sql'));
    const oldCfg = sqlite.prepare('SELECT provider FROM payment_gateway_config WHERE id = ?').get('pgc_old');
    const oldTx = sqlite.prepare('SELECT provider FROM payment_transactions WHERE id = ?').get('ptx_old');
    assert.strictEqual(oldCfg.provider, 'billplz');
    assert.strictEqual(oldTx.provider, 'billplz');

    sqlite.prepare(
      'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode) VALUES (?, ?, 1, ?, ?)'
    ).run('pgc_t', 'TP-MY', 'toyyibpay', 'sandbox');
    sqlite.prepare(
      'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode) VALUES (?, ?, 1, ?, ?)'
    ).run('pgc_x', 'XD-ID', 'xendit', 'production');
    console.log('PASS: Migrasi 0016 menjaga data lama dan mengizinkan toyyibpay & xendit');
  }

  // 2. Pure-JS MD5 sesuai vektor RFC 1321
  {
    assert.strictEqual(toyyibMod.md5Hex(''), crypto.createHash('md5').update('').digest('hex'));
    assert.strictEqual(toyyibMod.md5Hex('abc'), crypto.createHash('md5').update('abc').digest('hex'));
    assert.strictEqual(toyyibMod.md5Hex('message digest'), crypto.createHash('md5').update('message digest').digest('hex'));
    console.log('PASS: md5Hex ToyyibPay sesuai RFC 1321');
  }

  const origFetch = globalThis.fetch;

  // 3. ToyyibPay end-to-end mock (MY, MYR, sen, MD5 hash callback)
  try {
    const { sqlite, env, events } = makeTestEnv();
    seedShop(sqlite, 'TP-MY', 'MY', 'MYR');
    const tokBos = await seedBosToken(env, 'TP-MY');
    const secretKey = 'toyyib-super-secret-key-9988';
    const categoryCode = 'cat_tp_1234';

    // Validasi wajib Category Code
    const missingCat = await callWorker(worker, env, '/api/gateway/config/save', {
      token: tokBos,
      body: { kode_warung: 'TP-MY', provider: 'toyyibpay', mode: 'sandbox', aktif: true, api_key: secretKey },
    });
    assert.strictEqual(missingCat.status, 400);

    // Simpan kredensial ToyyibPay
    const saved = await callWorker(worker, env, '/api/gateway/config/save', {
      token: tokBos,
      body: {
        kode_warung: 'TP-MY',
        provider: 'toyyibpay',
        mode: 'sandbox',
        aktif: true,
        api_key: secretKey,
        webhook_secret: secretKey,
        extra: { category_code: categoryCode },
      },
    });
    assert.strictEqual(saved.status, 200);
    assert.strictEqual(saved.data.config.provider, 'toyyibpay');
    assert.strictEqual(saved.data.config.terkonfigurasi, true);
    assert.ok(!JSON.stringify(saved.data).includes(secretKey), 'Secret key tidak boleh dikembalikan ke UI');

    // Public status
    const pub = await callWorker(worker, env, '/api/gateway/config/status-public', {
      token: tokBos,
      body: { kode_warung: 'TP-MY' },
    });
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.data.cara_a_aktif, true);
    assert.strictEqual(pub.data.provider, 'toyyibpay');
    assert.strictEqual(pub.data.flow, 'checkout_url');

    // Seed order tunggu & sesi meja
    seedTungguOrder(sqlite, { id: 'ord_tp_1', kode: 'TP-MY', meja: 'Meja 3', harga: 15, qty: 1 });
    const mejaTok = await gwMod.attachOrderToMejaSession(env, { kedai: 'TP-MY', meja: 'Meja 3', orderId: 'ord_tp_1' });

    // Buat tagihan gagal -> order tetap tunggu, error tidak bocorkan secret, kasir dapat payment_issue
    globalThis.fetch = async (url, init) => {
      assert.ok(String(url).startsWith('https://dev.toyyibpay.com/index.php/api/createBill'));
      assert.ok(String(init.body).includes('billAmount=1500'));
      return new Response(JSON.stringify({ status: 'error', msg: 'Invalid key ' + secretKey }), { status: 400 });
    };
    const failRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
      token: tokBos,
      headers: { 'x-meja-token': mejaTok },
      body: { kode_warung: 'TP-MY', meja: 'Meja 3', orderIds: ['ord_tp_1'] },
    });
    assert.strictEqual(failRes.status, 502);
    assert.strictEqual(failRes.data.tx_status, 'failed');
    assert.ok(!JSON.stringify(failRes.data).includes(secretKey), 'Error tidak boleh membocorkan Secret Key');
    const orderAfterFail = sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_tp_1');
    assert.strictEqual(orderAfterFail.status, 'tunggu', 'Order tidak boleh hilang/berubah saat buat tagihan gagal');
    assert.ok(events.some((ev) => ev && ev.type === 'payment_issue' && ev.data && ev.data.type === 'create_failed' && Array.isArray(ev.roles) && ev.roles.includes('kasir') && ev.roles.includes('bos')));

    // Buat tagihan sukses (sandbox)
    let seenBillForm = null;
    globalThis.fetch = async (url, init) => {
      seenBillForm = new URLSearchParams(String(init.body || ''));
      assert.ok(String(url) === 'https://dev.toyyibpay.com/index.php/api/createBill');
      return new Response(JSON.stringify([{ BillCode: 'tpbill999' }]), { status: 200 });
    };
    const okRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
      token: tokBos,
      headers: { 'x-meja-token': mejaTok },
      body: { kode_warung: 'TP-MY', meja: 'Meja 3', orderIds: ['ord_tp_1'] },
    });
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.data.flow, 'checkout_url');
    assert.strictEqual(okRes.data.currency, 'MYR');
    assert.strictEqual(okRes.data.amount_sen, 1500);
    assert.strictEqual(okRes.data.checkout_url, 'https://dev.toyyibpay.com/tpbill999');
    assert.strictEqual(seenBillForm.get('billAmount'), '1500');
    assert.strictEqual(seenBillForm.get('categoryCode'), categoryCode);
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_tp_1').status, 'tunggu');

    const ref = okRes.data.payment_ref;

    // Webhook hash salah -> 401
    const badWh = new URLSearchParams({
      refno: 'TPREF001',
      status: '1',
      reason: 'Payment approved',
      billcode: 'tpbill999',
      order_id: ref,
      amount: '15.00',
      hash: 'deadbeefinvalid',
    });
    const whBad = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      rawBody: badWh.toString(),
    });
    assert.strictEqual(whBad.status, 401);
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_tp_1').status, 'tunggu');

    // Webhook status pending ('2') dengan hash valid -> tidak menandai lunas
    const hashPending = toyyibMod.buildToyyibPayCallbackHash(secretKey, { status: '2', order_id: ref, refno: 'TPREF001' });
    const whPending = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      rawBody: new URLSearchParams({
        refno: 'TPREF001',
        status: '2',
        reason: 'Pending',
        billcode: 'tpbill999',
        order_id: ref,
        amount: '15.00',
        hash: hashPending,
      }).toString(),
    });
    assert.strictEqual(whPending.status, 200);
    assert.strictEqual(whPending.data.ignored, true);
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_tp_1').status, 'tunggu');

    // Webhook status berjaya ('1') dengan hash valid -> lunas & masuk dapur ('baru')
    const hashPaid = toyyibMod.buildToyyibPayCallbackHash(secretKey, { status: '1', order_id: ref, refno: 'TPREF001' });
    const paidBody = new URLSearchParams({
      refno: 'TPREF001',
      status: '1',
      reason: 'Payment approved',
      billcode: 'tpbill999',
      order_id: ref,
      amount: '15.00',
      hash: hashPaid,
    }).toString();
    const whPaid = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      rawBody: paidBody,
    });
    assert.strictEqual(whPaid.status, 200);
    assert.strictEqual(whPaid.data.tx_status, 'paid');
    assert.strictEqual(whPaid.data.promotedCount, 1);
    const ordPaid = sqlite.prepare('SELECT status, bayar FROM orders WHERE id = ?').get('ord_tp_1');
    assert.strictEqual(ordPaid.status, 'baru');
    assert.strictEqual(ordPaid.bayar, 'QR_TOYYIBPAY');

    // Webhook ganda -> duplicateIgnored
    const whDup = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      rawBody: paidBody,
    });
    assert.strictEqual(whDup.status, 200);
    assert.strictEqual(whDup.data.duplicateIgnored, true);

    console.log('PASS: ToyyibPay create/fail/webhook/invalid-hash/non-paid/duplicate');
  } finally {
    globalThis.fetch = origFetch;
  }

  // 4. Xendit end-to-end mock (ID, IDR, rupiah utuh, x-callback-token)
  try {
    const { sqlite, env, events } = makeTestEnv();
    seedShop(sqlite, 'XD-ID', 'ID', 'IDR');
    const tokBos = await seedBosToken(env, 'XD-ID');
    const xenditKey = 'xnd_development_secret_mock_123456';
    const cbToken = 'xendit-callback-token-secret-777';

    // Mode production menolak key development
    const badProd = await callWorker(worker, env, '/api/gateway/config/save', {
      token: tokBos,
      body: { kode_warung: 'XD-ID', provider: 'xendit', mode: 'production', aktif: true, api_key: xenditKey, webhook_secret: cbToken },
    });
    assert.strictEqual(badProd.status, 400);

    // Validasi wajib webhook_secret
    const missingToken = await callWorker(worker, env, '/api/gateway/config/save', {
      token: tokBos,
      body: { kode_warung: 'XD-ID', provider: 'xendit', mode: 'sandbox', aktif: true, api_key: xenditKey },
    });
    assert.strictEqual(missingToken.status, 400);

    // Simpan kredensial Xendit
    const saved = await callWorker(worker, env, '/api/gateway/config/save', {
      token: tokBos,
      body: {
        kode_warung: 'XD-ID',
        provider: 'xendit',
        mode: 'sandbox',
        aktif: true,
        api_key: xenditKey,
        webhook_secret: cbToken,
      },
    });
    assert.strictEqual(saved.status, 200);
    assert.strictEqual(saved.data.config.provider, 'xendit');
    assert.strictEqual(saved.data.config.terkonfigurasi, true);
    assert.ok(!JSON.stringify(saved.data).includes(xenditKey));
    assert.ok(!JSON.stringify(saved.data).includes(cbToken));

    const pub = await callWorker(worker, env, '/api/gateway/config/status-public', {
      token: tokBos,
      body: { kode_warung: 'XD-ID' },
    });
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.data.cara_a_aktif, true);
    assert.strictEqual(pub.data.provider, 'xendit');
    assert.strictEqual(pub.data.flow, 'checkout_url');

    // Seed order tunggu (Rp 25.000 x 2 = Rp 50.000)
    seedTungguOrder(sqlite, { id: 'ord_xd_1', kode: 'XD-ID', meja: 'Meja 5', menu: 'Ayam Geprek', harga: 25000, qty: 2 });
    const mejaTok = await gwMod.attachOrderToMejaSession(env, { kedai: 'XD-ID', meja: 'Meja 5', orderId: 'ord_xd_1' });

    // Buat invoice gagal -> order tetap tunggu, secret ter-redact, kasir dapat payment_issue
    globalThis.fetch = async () => new Response(JSON.stringify({ error_code: 'API_VALIDATION_ERROR', message: 'Bad key ' + xenditKey }), { status: 400 });
    const failRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
      token: tokBos,
      headers: { 'x-meja-token': mejaTok },
      body: { kode_warung: 'XD-ID', meja: 'Meja 5', orderIds: ['ord_xd_1'] },
    });
    assert.strictEqual(failRes.status, 502);
    assert.strictEqual(failRes.data.tx_status, 'failed');
    assert.ok(!JSON.stringify(failRes.data).includes(xenditKey), 'Error tidak boleh membocorkan Xendit API key');
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_xd_1').status, 'tunggu');
    assert.ok(events.some((ev) => ev && ev.type === 'payment_issue' && ev.data && ev.data.type === 'create_failed' && Array.isArray(ev.roles) && ev.roles.includes('kasir') && ev.roles.includes('bos')));

    // Buat invoice sukses (nominal rupiah utuh IDR)
    let seenReqBody = null;
    globalThis.fetch = async (url, init) => {
      assert.strictEqual(String(url), 'https://api.xendit.co/v2/invoices');
      assert.strictEqual(init.headers.Authorization, 'Basic ' + btoa(xenditKey + ':'));
      seenReqBody = JSON.parse(String(init.body || '{}'));
      return new Response(JSON.stringify({
        id: 'inv_xd_123',
        external_id: seenReqBody.external_id,
        invoice_url: 'https://checkout-staging.xendit.co/web/inv_xd_123',
        status: 'PENDING',
        amount: 50000,
      }), { status: 200 });
    };
    const okRes = await callWorker(worker, env, '/api/payment/create-dynamic', {
      token: tokBos,
      headers: { 'x-meja-token': mejaTok },
      body: { kode_warung: 'XD-ID', meja: 'Meja 5', orderIds: ['ord_xd_1'] },
    });
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.data.flow, 'checkout_url');
    assert.strictEqual(okRes.data.currency, 'IDR');
    assert.strictEqual(okRes.data.checkout_url, 'https://checkout-staging.xendit.co/web/inv_xd_123');
    assert.strictEqual(seenReqBody.amount, 50000, 'Nominal Xendit harus rupiah utuh');
    assert.strictEqual(seenReqBody.currency, 'IDR');
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_xd_1').status, 'tunggu');

    const ref = okRes.data.payment_ref;

    // Webhook tanpa/salah x-callback-token -> 401
    const whWrong = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-callback-token': 'wrong-token' },
      body: { id: 'inv_xd_123', external_id: ref, status: 'PAID', amount: 50000 },
    });
    assert.strictEqual(whWrong.status, 401);
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_xd_1').status, 'tunggu');

    // Webhook selain PAID/SETTLED (PENDING, UNKNOWN) -> tidak menandai lunas
    for (const nonPaid of ['PENDING', 'UNKNOWN_STATUS']) {
      const whNonPaid = await callWorker(worker, env, '/api/webhook/payment', {
        headers: { 'x-callback-token': cbToken },
        body: { id: 'inv_xd_123', external_id: ref, status: nonPaid, amount: 50000 },
      });
      assert.strictEqual(whNonPaid.status, 200);
      assert.strictEqual(whNonPaid.data.ignored, true);
      assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_xd_1').status, 'tunggu');
    }

    // Webhook PAID sah -> lunas & masuk dapur ('baru')
    const whPaid = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-callback-token': cbToken },
      body: { id: 'inv_xd_123', external_id: ref, status: 'PAID', amount: 50000 },
    });
    assert.strictEqual(whPaid.status, 200);
    assert.strictEqual(whPaid.data.tx_status, 'paid');
    assert.strictEqual(whPaid.data.promotedCount, 1);
    const ordPaid = sqlite.prepare('SELECT status, bayar FROM orders WHERE id = ?').get('ord_xd_1');
    assert.strictEqual(ordPaid.status, 'baru');
    assert.strictEqual(ordPaid.bayar, 'QR_XENDIT');
    const txPaid = sqlite.prepare('SELECT received_amount_sen FROM payment_transactions WHERE payment_ref = ?').get(ref);
    assert.strictEqual(Number(txPaid.received_amount_sen), 5000000);
    const mutCountAfterPaid = sqlite.prepare('SELECT COUNT(*) AS cnt FROM akun_mutasi WHERE kedai = ?').get('XD-ID').cnt;

    // Webhook ganda (PAID ulang) -> duplicateIgnored
    const whDup = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-callback-token': cbToken },
      body: { id: 'inv_xd_123', external_id: ref, status: 'PAID', amount: 50000 },
    });
    assert.strictEqual(whDup.status, 200);
    assert.strictEqual(whDup.data.duplicateIgnored, true);

    // PAID lalu SETTLED untuk invoice sama -> duplicateIgnored (tidak proses dua kali / tidak gandakan mutasi)
    const whSettledAfterPaid = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-callback-token': cbToken },
      body: { id: 'inv_xd_123', external_id: ref, status: 'SETTLED', amount: 50000 },
    });
    assert.strictEqual(whSettledAfterPaid.status, 200);
    assert.strictEqual(whSettledAfterPaid.data.duplicateIgnored, true);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS cnt FROM akun_mutasi WHERE kedai = ?').get('XD-ID').cnt, mutCountAfterPaid);

    // SETTLED saja tanpa PAID sebelumnya -> tetap menandai lunas & masuk dapur
    seedTungguOrder(sqlite, { id: 'ord_xd_2', kode: 'XD-ID', meja: 'Meja 6', menu: 'Bakso', harga: 30000, qty: 1 });
    const mejaTok2 = await gwMod.attachOrderToMejaSession(env, { kedai: 'XD-ID', meja: 'Meja 6', orderId: 'ord_xd_2' });
    globalThis.fetch = async (url, init) => {
      const b = JSON.parse(String(init.body || '{}'));
      return new Response(JSON.stringify({
        id: 'inv_xd_settled_only',
        external_id: b.external_id,
        invoice_url: 'https://checkout-staging.xendit.co/web/inv_xd_settled_only',
        status: 'PENDING',
        amount: 30000,
      }), { status: 200 });
    };
    const okRes2 = await callWorker(worker, env, '/api/payment/create-dynamic', {
      token: tokBos,
      headers: { 'x-meja-token': mejaTok2 },
      body: { kode_warung: 'XD-ID', meja: 'Meja 6', orderIds: ['ord_xd_2'] },
    });
    assert.strictEqual(okRes2.status, 200);
    const ref2 = okRes2.data.payment_ref;
    const whSettledOnly = await callWorker(worker, env, '/api/webhook/payment', {
      headers: { 'x-callback-token': cbToken },
      body: { id: 'inv_xd_settled_only', external_id: ref2, status: 'SETTLED', amount: 30000 },
    });
    assert.strictEqual(whSettledOnly.status, 200);
    assert.strictEqual(whSettledOnly.data.tx_status, 'paid');
    assert.strictEqual(whSettledOnly.data.promotedCount, 1);
    const ordSettledOnly = sqlite.prepare('SELECT status, bayar FROM orders WHERE id = ?').get('ord_xd_2');
    assert.strictEqual(ordSettledOnly.status, 'baru');
    assert.strictEqual(ordSettledOnly.bayar, 'QR_XENDIT');
    const txSettledOnly = sqlite.prepare('SELECT received_amount_sen FROM payment_transactions WHERE payment_ref = ?').get(ref2);
    assert.strictEqual(Number(txSettledOnly.received_amount_sen), 3000000);

    console.log('PASS: Xendit create/fail/webhook/invalid-token/non-paid/duplicate/settled');
  } finally {
    globalThis.fetch = origFetch;
  }

  console.log('\nHASIL paket-b-toyyibpay-xendit: semua lulus');
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
