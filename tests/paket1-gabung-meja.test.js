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

function makeBroadcastCapture() {
  const events = [];
  return {
    events,
    ns: {
      idFromName(name) { return name; },
      get(id) {
        return {
          async fetch(url, init) {
            try { events.push({ hub: String(id), ...JSON.parse(init.body || '{}') }); } catch (_) {}
            return new Response('ok', { status: 200 });
          },
        };
      },
    },
  };
}

function makeEnv(sqlite, capture = null) {
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
  if (capture) env.KEDAI_ROOM = capture.ns;
  return env;
}

async function seedShopSession(env, { token, kode, peran, nama = 'Tester' }) {
  await env.ADMIN_KV.put(
    'shop_sess:' + token,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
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
  const res = await worker.fetch(req, env, { waitUntil(p) { return p; } });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function setupDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(
    "INSERT INTO licenses (id, kode_warung, status, paket, tier, sampai_tanggal, created_at, updated_at) VALUES (?, ?, 'aktif', 'basic', 'basic', '2099-12-31', ?, ?)"
  ).run('lic_tg', 'TG1', now, now);
  sqlite.prepare(
    "INSERT INTO settings (\"key\", value, updated_at) VALUES ('negara_TG1', '{\"negara\":\"ID\"}', ?)"
  ).run(now);
  return sqlite;
}

function insertOrder(sqlite, { id, meja, menu = 'Nasi Goreng', qty = 1, harga = 20, status = 'baru' }) {
  const now = new Date().toISOString();
  const total = qty * harga;
  sqlite.prepare(
    "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, 'TG1', ?, ?, 'm1', ?, ?, ?, ?, ?, 0, 'P1', '', '', '', ?, ?)"
  ).run(id, meja, menu, qty, status, String(harga), String(total), harga, now, now);
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  let passed = 0;
  let failed = 0;
  async function test(name, fn) {
    try { await fn(); passed++; console.log('PASS:', name); }
    catch (err) { failed++; console.error('FAIL:', name, '-', err.stack || err.message); }
  }

  await test('gabung meja menolak <2 meja dan meja tanpa order aktif, dan mengizinkan pelayan (P2)', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite, makeBroadcastCapture());
    await seedShopSession(env, { token: 'tok_k', kode: 'TG1', peran: 'kasir', nama: 'Ani' });
    await seedShopSession(env, { token: 'tok_p', kode: 'TG1', peran: 'pelayan', nama: 'Budi' });
    insertOrder(sqlite, { id: 'o1', meja: 'Meja 1' });

    const rMin = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 1'] },
    });
    assert.strictEqual(rMin.status, 400);
    assert.strictEqual(rMin.json.code, 'TABLE_GROUP_MIN_2');

    const rEmpty = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 1', 'Meja 9'] },
    });
    assert.strictEqual(rEmpty.status, 400);
    assert.strictEqual(rEmpty.json.code, 'TABLE_NO_ACTIVE_ORDER');

    insertOrder(sqlite, { id: 'o2', meja: 'Meja 2' });
    const rRole = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_p' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 1', 'Meja 2'] },
    });
    assert.strictEqual(rRole.status, 200);
    assert.strictEqual(rRole.json.ok, true);
  });

  await test('gabung 2 meja membuat table_groups aktif tanpa mengubah orders.meja dan cegah gabung ganda', async () => {
    const sqlite = setupDb();
    const capture = makeBroadcastCapture();
    const env = makeEnv(sqlite, capture);
    await seedShopSession(env, { token: 'tok_k', kode: 'TG1', peran: 'kasir', nama: 'Ani' });
    insertOrder(sqlite, { id: 'o1', meja: 'Meja 1', harga: 25 });
    insertOrder(sqlite, { id: 'o2', meja: 'Meja 2', harga: 15 });
    insertOrder(sqlite, { id: 'o3', meja: 'Meja 3', harga: 10 });

    const res = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 1', 'Meja 2'] },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.row.aktif, 1);
    assert.strictEqual(res.json.row.meja_utama, 'Meja 1');
    assert.deepStrictEqual(res.json.row.meja_list, ['Meja 1', 'Meja 2']);

    // orders.meja asli tidak berubah
    assert.strictEqual(sqlite.prepare('SELECT meja FROM orders WHERE id = ?').get('o1').meja, 'Meja 1');
    assert.strictEqual(sqlite.prepare('SELECT meja FROM orders WHERE id = ?').get('o2').meja, 'Meja 2');

    // gabung ulang meja yang sudah di grup ditolak 409
    const dup = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 2', 'Meja 3'] },
    });
    assert.strictEqual(dup.status, 409);
    assert.strictEqual(dup.json.code, 'TABLE_ALREADY_GROUPED');
  });

  await test('pisah meja sebelum lunas menonaktifkan grup dan order tetap di meja asal', async () => {
    const sqlite = setupDb();
    const capture = makeBroadcastCapture();
    const env = makeEnv(sqlite, capture);
    await seedShopSession(env, { token: 'tok_k', kode: 'TG1', peran: 'kasir', nama: 'Ani' });
    insertOrder(sqlite, { id: 'o1', meja: 'Meja 1' });
    insertOrder(sqlite, { id: 'o2', meja: 'Meja 2' });

    const cr = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 1', 'Meja 2'], nama_grup: 'Keluarga Budi' },
    });
    const gid = cr.json.row.id;

    const dis = await callWorker(worker, env, '/api/table-group/dissolve', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', id: gid },
    });
    assert.strictEqual(dis.status, 200);
    assert.strictEqual(dis.json.row.aktif, 0);

    const list = await callWorker(worker, env, '/api/table-group/list', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1' },
    });
    assert.strictEqual(list.json.rows.length, 0);
    assert.strictEqual(sqlite.prepare('SELECT meja, status FROM orders WHERE id = ?').get('o1').meja, 'Meja 1');
    assert.strictEqual(sqlite.prepare('SELECT meja, status FROM orders WHERE id = ?').get('o2').meja, 'Meja 2');
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('o1').status, 'baru');
  });

  await test('lunas gabungan via order/update otomatis membubarkan grup hanya setelah order terakhir lunas', async () => {
    const sqlite = setupDb();
    const capture = makeBroadcastCapture();
    const env = makeEnv(sqlite, capture);
    await seedShopSession(env, { token: 'tok_k', kode: 'TG1', peran: 'kasir', nama: 'Ani' });
    insertOrder(sqlite, { id: 'o1', meja: 'Meja 1', harga: 30 });
    insertOrder(sqlite, { id: 'o2', meja: 'Meja 2', harga: 20 });

    const cr = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 1', 'Meja 2'] },
    });
    const gid = cr.json.row.id;

    // Lunaskan order pertama -> grup masih aktif karena Meja 2 belum lunas
    await callWorker(worker, env, '/api/order/update', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', id: 'o1', data: { status: 'selesai', bayar: 'Tunai', kasir: 'Ani' } },
    });
    assert.strictEqual(sqlite.prepare('SELECT aktif FROM table_groups WHERE id = ?').get(gid).aktif, 1);

    // Lunaskan order kedua -> grup otomatis bubar!
    await callWorker(worker, env, '/api/order/update', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', id: 'o2', data: { status: 'selesai', bayar: 'Tunai', kasir: 'Ani' } },
    });
    assert.strictEqual(sqlite.prepare('SELECT aktif FROM table_groups WHERE id = ?').get(gid).aktif, 0);
    assert.strictEqual(sqlite.prepare('SELECT meja FROM orders WHERE id = ?').get('o1').meja, 'Meja 1');
    assert.strictEqual(sqlite.prepare('SELECT meja FROM orders WHERE id = ?').get('o2').meja, 'Meja 2');
  });

  await test('lunas gabungan via pay-mixed menyimpan payment_parts dan otomatis membubarkan grup', async () => {
    const sqlite = setupDb();
    const capture = makeBroadcastCapture();
    const env = makeEnv(sqlite, capture);
    await seedShopSession(env, { token: 'tok_k', kode: 'TG1', peran: 'kasir', nama: 'Ani' });
    insertOrder(sqlite, { id: 'o1', meja: 'Meja 4', harga: 30 });
    insertOrder(sqlite, { id: 'o2', meja: 'Meja 5', harga: 20 });

    const cr = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 4', 'Meja 5'] },
    });
    const gid = cr.json.row.id;

    const pay = await callWorker(worker, env, '/api/order/pay-mixed', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: {
        kode_warung: 'TG1',
        kasir: 'Ani',
        items: [{ id: 'o1' }, { id: 'o2' }],
        payment_parts: [
          { metode: 'Tunai', amount: 25 },
          { metode: 'QRIS', amount: 25 },
        ],
      },
    });
    assert.strictEqual(pay.status, 200);
    assert.strictEqual(pay.json.total, 50);
    assert.strictEqual(sqlite.prepare('SELECT aktif FROM table_groups WHERE id = ?').get(gid).aktif, 0);
    assert.strictEqual(sqlite.prepare('SELECT meja, bayar FROM orders WHERE id = ?').get('o1').meja, 'Meja 4');
    assert.strictEqual(sqlite.prepare('SELECT meja, bayar FROM orders WHERE id = ?').get('o2').meja, 'Meja 5');
    assert.strictEqual(sqlite.prepare('SELECT bayar FROM orders WHERE id = ?').get('o1').bayar, 'Campur');
  });

  await test('split bill sebagian di gabungan menjaga grup tetap aktif dan orders.meja tetap asal', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite, makeBroadcastCapture());
    await seedShopSession(env, { token: 'tok_k', kode: 'TG1', peran: 'kasir', nama: 'Ani' });
    insertOrder(sqlite, { id: 'o1', meja: 'Meja 6', qty: 3, harga: 10 });
    insertOrder(sqlite, { id: 'o2', meja: 'Meja 7', qty: 1, harga: 20 });

    const cr = await callWorker(worker, env, '/api/table-group/create', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: { kode_warung: 'TG1', meja_list: ['Meja 6', 'Meja 7'] },
    });
    const gid = cr.json.row.id;

    const sp = await callWorker(worker, env, '/api/order/split', {
      headers: { 'X-Shop-Token': 'tok_k' },
      body: {
        kode_warung: 'TG1',
        id: 'o1',
        qtyBayar: 1,
        rowId: 'o1_split_1',
        kasir: 'Ani',
        bayar: 'QRIS',
        total: '10',
        sisaTotal: '20',
      },
    });
    assert.strictEqual(sp.status, 200);
    assert.strictEqual(sp.json.row.meja, 'Meja 6');
    assert.strictEqual(sqlite.prepare('SELECT aktif FROM table_groups WHERE id = ?').get(gid).aktif, 1);
  });

  console.log(`\nHASIL paket1-gabung-meja: ${passed} lulus, ${failed} gagal`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => { console.error(err); process.exit(1); });
