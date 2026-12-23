const assert = require('assert');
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

function makeEnv(sqlite, capture = null) {
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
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

async function callWorker(worker, env, urlPath, { method = 'POST', body = null, headers = {} } = {}) {
  const hdrs = new Headers(headers);
  hdrs.set('Content-Type', 'application/json');
  const req = new Request('https://kasirmudah.app' + urlPath, {
    method,
    headers: hdrs,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const ctx = { waitUntil(p) { return p; } };
  const res = await worker.fetch(req, env, ctx);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function setupDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(
    "INSERT INTO licenses (id, kode_warung, status, paket, tier, sampai_tanggal, created_at, updated_at) VALUES (?, ?, 'aktif', 'basic', 'basic', '2099-12-31', ?, ?)"
  ).run('lic_cmp', 'CMP1', now, now);
  sqlite.prepare(
    "INSERT INTO settings (\"key\", value, updated_at) VALUES ('negara_CMP1', '{\"negara\":\"ID\"}', ?)"
  ).run(now);
  return sqlite;
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const pesananMod = await import(pathToFileURL(path.join(ROOT, 'worker/pesanan.mjs')).href);
  const { computePaymentBreakdownForOrders } = pesananMod;

  let passed = 0;
  let failed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed++;
      console.log('PASS:', name);
    } catch (err) {
      failed++;
      console.error('FAIL:', name, '-', err.stack || err.message);
    }
  }

  // 1. Total tidak pas ditolak (kurang 1 sen & lebih 1 sen), DB tidak berubah
  await test('pay-mixed menolak total kurang/lebih 1 sen dan tidak mengubah order atau payment_parts', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite, makeBroadcastCapture());
    await seedShopSession(env, { token: 'tok_kasir', kode: 'CMP1', peran: 'kasir', nama: 'Ani' });
    const now = new Date().toISOString();
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 1', 'Nasi Goreng', 'm1', 1, 'baru', '30', '30', 30, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_m1', now, now);
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 1', 'Es Teh', 'm2', 1, 'baru', '20', '20', 20, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_m2', now, now);

    // Kurang 1 sen (49.99 vs 50.00)
    const rLow = await callWorker(worker, env, '/api/order/pay-mixed', {
      headers: { 'X-Shop-Token': 'tok_kasir' },
      body: {
        kode_warung: 'CMP1',
        kasir: 'Ani',
        items: [{ id: 'ord_m1' }, { id: 'ord_m2' }],
        payment_parts: [
          { metode: 'Tunai', amount: 30 },
          { metode: 'QRIS', amount: 19.99 },
        ],
      },
    });
    assert.strictEqual(rLow.status, 400);
    assert.strictEqual(rLow.json.code, 'PAYMENT_PARTS_MISMATCH');

    // Lebih 1 sen (50.01 vs 50.00)
    const rHigh = await callWorker(worker, env, '/api/order/pay-mixed', {
      headers: { 'X-Shop-Token': 'tok_kasir' },
      body: {
        kode_warung: 'CMP1',
        kasir: 'Ani',
        items: [{ id: 'ord_m1' }, { id: 'ord_m2' }],
        payment_parts: [
          { metode: 'Tunai', amount: 30 },
          { metode: 'QRIS', amount: 20.01 },
        ],
      },
    });
    assert.strictEqual(rHigh.status, 400);
    assert.strictEqual(rHigh.json.code, 'PAYMENT_PARTS_MISMATCH');

    const o1 = sqlite.prepare('SELECT status, bayar FROM orders WHERE id = ?').get('ord_m1');
    const o2 = sqlite.prepare('SELECT status, bayar FROM orders WHERE id = ?').get('ord_m2');
    const ppCount = sqlite.prepare('SELECT COUNT(*) AS c FROM payment_parts').get().c;
    assert.strictEqual(o1.status, 'baru');
    assert.strictEqual(o2.status, 'baru');
    assert.strictEqual(o1.bayar, '');
    assert.strictEqual(ppCount, 0);
  });

  // 2. Total pas -> lunas dengan bayar Campur, tersimpan di payment_parts per order
  await test('pay-mixed total pas melunaskan order dengan bayar Campur dan menyimpan alokasi tepat di payment_parts', async () => {
    const sqlite = setupDb();
    const capture = makeBroadcastCapture();
    const env = makeEnv(sqlite, capture);
    await seedShopSession(env, { token: 'tok_kasir', kode: 'CMP1', peran: 'kasir', nama: 'Ani' });
    const now = new Date().toISOString();
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 2', 'Mie Ayam', 'm1', 1, 'baru', '25', '25', 25, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_ok1', now, now);
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 2', 'Kopi', 'm2', 1, 'baru', '15', '15', 15, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_ok2', now, now);

    // Total 40 = Tunai 10 + QRIS 20 + Transfer 10
    const res = await callWorker(worker, env, '/api/order/pay-mixed', {
      headers: { 'X-Shop-Token': 'tok_kasir' },
      body: {
        kode_warung: 'CMP1',
        kasir: 'Ani',
        items: [{ id: 'ord_ok1' }, { id: 'ord_ok2' }],
        payment_parts: [
          { metode: 'Tunai', amount: 10 },
          { metode: 'QRIS', amount: 20 },
          { metode: 'Transfer', amount: 10 },
        ],
      },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.ok, true);
    assert.strictEqual(res.json.total, 40);

    const o1 = sqlite.prepare('SELECT status, bayar, total FROM orders WHERE id = ?').get('ord_ok1');
    const o2 = sqlite.prepare('SELECT status, bayar, total FROM orders WHERE id = ?').get('ord_ok2');
    assert.strictEqual(o1.status, 'selesai');
    assert.strictEqual(o2.status, 'selesai');
    assert.strictEqual(o1.bayar, 'Campur');
    assert.strictEqual(o2.bayar, 'Campur');

    const ppAll = sqlite.prepare('SELECT order_id, metode, amount_sen FROM payment_parts WHERE kedai = ?').all('CMP1');
    const sumByOrder = {};
    const sumByMetode = {};
    for (const pp of ppAll) {
      sumByOrder[pp.order_id] = (sumByOrder[pp.order_id] || 0) + pp.amount_sen;
      sumByMetode[pp.metode] = (sumByMetode[pp.metode] || 0) + pp.amount_sen;
    }
    assert.strictEqual(sumByOrder.ord_ok1, 2500);
    assert.strictEqual(sumByOrder.ord_ok2, 1500);
    assert.strictEqual(sumByMetode.Tunai, 1000);
    assert.strictEqual(sumByMetode.QRIS, 2000);
    assert.strictEqual(sumByMetode.Transfer, 1000);
  });

  // 3. /api/order/update menolak selesai langsung dengan bayar Campur
  await test('order/update menolak melunaskan langsung dengan bayar Campur', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tok_kasir', kode: 'CMP1', peran: 'kasir', nama: 'Ani' });
    const now = new Date().toISOString();
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 3', 'Sate', 'm1', 1, 'baru', '30', '30', 30, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_upd', now, now);

    const res = await callWorker(worker, env, '/api/order/update', {
      headers: { 'X-Shop-Token': 'tok_kasir' },
      body: { kode_warung: 'CMP1', id: 'ord_upd', data: { status: 'selesai', bayar: 'Campur' } },
    });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.code, 'USE_PAY_MIXED');
  });

  // 4. Non-kasir/pelayan ditolak pada pay-mixed
  await test('pay-mixed menolak peran pelayan', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tok_pelayan', kode: 'CMP1', peran: 'pelayan', nama: 'Budi' });
    const res = await callWorker(worker, env, '/api/order/pay-mixed', {
      headers: { 'X-Shop-Token': 'tok_pelayan' },
      body: {
        kode_warung: 'CMP1',
        items: [{ id: 'ord_x' }],
        payment_parts: [{ metode: 'Tunai', amount: 10 }],
      },
    });
    assert.strictEqual(res.status, 403);
  });

  // 5. Split bill Campur: total tidak pas ditolak, total pas berhasil & tersimpan
  await test('order/split dengan Campur menolak total tidak pas dan menerima total pas ke payment_parts', async () => {
    const sqlite = setupDb();
    const capture = makeBroadcastCapture();
    const env = makeEnv(sqlite, capture);
    await seedShopSession(env, { token: 'tok_kasir', kode: 'CMP1', peran: 'kasir', nama: 'Ani' });
    const now = new Date().toISOString();
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 4', 'Bakso', 'm1', 3, 'baru', '10', '30', 10, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_sp', now, now);

    // Split qty 2 (= 20.00) tapi payment_parts = 19.50 -> ditolak
    const bad = await callWorker(worker, env, '/api/order/split', {
      headers: { 'X-Shop-Token': 'tok_kasir' },
      body: {
        kode_warung: 'CMP1',
        id: 'ord_sp',
        qtyBayar: 2,
        rowId: 'ord_sp_bad',
        kasir: 'Ani',
        bayar: 'Campur',
        total: '20',
        sisaTotal: '10',
        payment_parts: [
          { metode: 'Tunai', amount: 10 },
          { metode: 'QRIS', amount: 9.5 },
        ],
      },
    });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.json.code, 'PAYMENT_PARTS_MISMATCH');
    const origAfterBad = sqlite.prepare('SELECT qty FROM orders WHERE id = ?').get('ord_sp');
    assert.strictEqual(origAfterBad.qty, 3);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM payment_parts').get().c, 0);

    // Split qty 2 (= 20.00) dengan Tunai 12 + QRIS 8 -> berhasil
    const ok = await callWorker(worker, env, '/api/order/split', {
      headers: { 'X-Shop-Token': 'tok_kasir' },
      body: {
        kode_warung: 'CMP1',
        id: 'ord_sp',
        qtyBayar: 2,
        rowId: 'ord_sp_ok',
        kasir: 'Ani',
        bayar: 'Campur',
        total: '20',
        sisaTotal: '10',
        payment_parts: [
          { metode: 'Tunai', amount: 12 },
          { metode: 'QRIS', amount: 8 },
        ],
      },
    });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.json.row.bayar, 'Campur');
    assert.strictEqual(ok.json.row.status, 'selesai');
    assert.strictEqual(ok.json.originalRow.qty, 1);
    assert.strictEqual(ok.json.payment_parts.length, 2);

    const pp = sqlite.prepare('SELECT metode, amount_sen FROM payment_parts WHERE order_id = ?').all('ord_sp_ok');
    const m = {};
    for (const r of pp) m[r.metode] = r.amount_sen;
    assert.strictEqual(m.Tunai, 1200);
    assert.strictEqual(m.QRIS, 800);
  });

  // 6. Laporan harian & shift memecah transaksi Campur per metode dari payment_parts
  await test('order/list menyertakan payment_parts dan pecahan laporan harian & shift akurat', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tok_bos', kode: 'CMP1', peran: 'bos', nama: 'Bos' });
    const now = new Date().toISOString();
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 5', 'Ayam Bakar', 'm1', 1, 'baru', '50', '50', 50, 0, 'P1', '', '', '', ?, ?)"
    ).run('ord_rpt_mix', now, now);
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 6', 'Teh Tarik', 'm2', 1, 'selesai', '10', '10', 10, 0, 'P1', 'Bos', 'Tunai', '', ?, ?)"
    ).run('ord_rpt_cash', now, now);
    sqlite.prepare(
      "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'CMP1', 'Meja 7', 'Kopi O', 'm3', 1, 'selesai', '15', '15', 15, 0, 'P1', 'Bos', 'QRIS', '', ?, ?)"
    ).run('ord_rpt_qris', now, now);

    // Bayar ord_rpt_mix = 50 -> Tunai 20, QRIS 15, Transfer 15
    const payRes = await callWorker(worker, env, '/api/order/pay-mixed', {
      headers: { 'X-Shop-Token': 'tok_bos' },
      body: {
        kode_warung: 'CMP1',
        items: [{ id: 'ord_rpt_mix' }],
        payment_parts: [
          { metode: 'Tunai', amount: 20 },
          { metode: 'QRIS', amount: 15 },
          { metode: 'Transfer', amount: 15 },
        ],
      },
    });
    assert.strictEqual(payRes.status, 200);

    const listRes = await callWorker(worker, env, '/api/order/list', {
      headers: { 'X-Shop-Token': 'tok_bos' },
      body: { kode_warung: 'CMP1', full: true },
    });
    assert.strictEqual(listRes.status, 200);
    const mixRow = listRes.json.rows.find((r) => r.id === 'ord_rpt_mix');
    assert.ok(mixRow && Array.isArray(mixRow.payment_parts) && mixRow.payment_parts.length === 3);

    // Hitung pecahan laporan menggunakan helper yang sama dengan pola bos.js & kasir.js
    const br = computePaymentBreakdownForOrders(listRes.json.rows);
    assert.strictEqual(br.tunai, 30); // 10 (Tunai) + 20 (Campur)
    assert.strictEqual(br.qris, 30);  // 15 (QRIS) + 15 (Campur)
    assert.strictEqual(br.transfer, 15); // 15 (Campur)
    assert.strictEqual(br.total, 75);
    assert.strictEqual(br.byMetode.Campur, undefined);
  });

  console.log(`\nHASIL paket1-bayar-campur: ${passed} lulus, ${failed} gagal`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
