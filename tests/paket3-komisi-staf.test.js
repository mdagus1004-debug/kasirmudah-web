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

async function seedShopSession(env, { token, kode, peran, nama }) {
  await env.ADMIN_KV.put(
    'shop_sess:' + token,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
}

async function createDb(hashPin) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_km1', 'KM1', 'Warung Komisi', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_km2', 'KM2', 'Warung Lain', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES ('set_tz_km1', 'tz_KM1', ?, ?, ?)
  `).run(JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES ('set_pjk_km1', 'pajak_KM1', ?, ?, ?)
  `).run(JSON.stringify({ pajak: 0, service: 0 }), now, now);

  sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, created_at, updated_at)
    VALUES ('mn_nasgor', 'KM1', 'Nasi Goreng', 50000, 20000, 'Dapur 1', 'Makanan', 100, 0, ?, ?)
  `).run(now, now);

  const pinAni = await hashPin('1111');
  const pinBudi = await hashPin('2222');
  const pinCici = await hashPin('3333');
  const pinSiti = await hashPin('4444');

  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, komisi_persen, created_at, updated_at)
    VALUES ('st_ani', 'KM1', 'Ani', 'Pelayan', ?, '', 0, ?, ?)
  `).run(pinAni, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, komisi_persen, created_at, updated_at)
    VALUES ('st_budi', 'KM1', 'Budi', 'Kasir', ?, '', 0, ?, ?)
  `).run(pinBudi, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, komisi_persen, created_at, updated_at)
    VALUES ('st_cici', 'KM1', 'Cici', 'Pelayan', ?, '', 0, ?, ?)
  `).run(pinCici, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, komisi_persen, created_at, updated_at)
    VALUES ('st_siti', 'KM2', 'Siti', 'Kasir', ?, '', 10, ?, ?)
  `).run(pinSiti, now, now);

  return sqlite;
}

function insertOrder(sqlite, { id, kedai = 'KM1', meja = 'Meja 1', menu = 'Nasi Goreng', menu_id = 'mn_nasgor', qty = 1, status = 'baru', harga = '50000', total = '50000', harga_asli = 50000, pelayan = '', kasir = '', bayar = '', created_at = null }) {
  const ts = created_at || new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, '', ?, ?)
  `).run(id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, pelayan, kasir, bayar, ts, ts);
}

async function callWorker(worker, env, pathname, { body = {}, headers = {} } = {}) {
  const req = new Request('https://kasirmudah.test' + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.0.0.12', ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  let json = {};
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const { hashPin } = await import(pathToFileURL(path.join(ROOT, 'worker', 'auth.mjs')).href);
  const worker = workerMod.default;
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

  await test('1. BOS dapat mengatur persen komisi per staf (0 = tanpa komisi, desimal, validasi 0-100)', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });

    const s1 = await callWorker(worker, env, '/api/komisi/save', {
      body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 5 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(s1.status, 200);
    assert.strictEqual(s1.json.staf.komisi_persen, 5);

    const s2 = await callWorker(worker, env, '/api/komisi/save', {
      body: { kode_warung: 'KM1', staf_id: 'st_budi', komisi_persen: 2.5 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(s2.status, 200);
    assert.strictEqual(s2.json.staf.komisi_persen, 2.5);

    const s3 = await callWorker(worker, env, '/api/komisi/save', {
      body: { kode_warung: 'KM1', staf_id: 'st_cici', komisi_persen: 0 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(s3.status, 200);
    assert.strictEqual(s3.json.staf.komisi_persen, 0);

    const neg = await callWorker(worker, env, '/api/komisi/save', {
      body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: -1 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(neg.status, 400);

    const over = await callWorker(worker, env, '/api/komisi/save', {
      body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 101 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(over.status, 400);

    const cross = await callWorker(worker, env, '/api/komisi/save', {
      body: { kode_warung: 'KM1', staf_id: 'st_siti', komisi_persen: 5 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(cross.status, 404);
  });

  await test('2. Hitungan komisi: pelayan diprioritaskan; tanpa pelayan masuk ke kasir; 0% tidak ada komisi', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });
    await seedShopSession(env, { token: 'tkas', kode: 'KM1', peran: 'kasir', nama: 'Budi' });

    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 5 }, headers: { 'X-Shop-Token': 'tbos' } });
    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_budi', komisi_persen: 3 }, headers: { 'X-Shop-Token': 'tbos' } });
    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_cici', komisi_persen: 0 }, headers: { 'X-Shop-Token': 'tbos' } });

    // Order 1: pelayan Ani, kasir Budi -> komisi 5% masuk ke Ani (100000 * 5% = 5000)
    insertOrder(sqlite, { id: 'o1', qty: 2, harga: '50000', total: '100000', harga_asli: 50000, pelayan: 'Ani', kasir: '' });
    const u1 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'o1', data: { status: 'selesai', kasir: 'Budi', bayar: 'Tunai' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(u1.status, 200);
    // Pastikan respons untuk kasir tidak membocorkan info komisi
    assert.strictEqual('komisi_persen' in u1.json.row, false);
    assert.strictEqual('komisi_nominal' in u1.json.row, false);

    // Order 2: tanpa pelayan, kasir Budi -> komisi 3% masuk ke Budi (50000 * 3% = 1500)
    insertOrder(sqlite, { id: 'o2', qty: 1, harga: '50000', total: '50000', harga_asli: 50000, pelayan: '', kasir: '' });
    const u2 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'o2', data: { status: 'selesai', kasir: 'Budi', bayar: 'QRIS' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(u2.status, 200);

    // Order 3: pelayan Cici (0%) -> nominal komisi 0
    insertOrder(sqlite, { id: 'o3', qty: 1, harga: '50000', total: '50000', harga_asli: 50000, pelayan: 'Cici', kasir: '' });
    const u3 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'o3', data: { status: 'selesai', kasir: 'Budi', bayar: 'Tunai' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(u3.status, 200);

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const rekap = await callWorker(worker, env, '/api/komisi/rekap', {
      body: { kode_warung: 'KM1', dari: today, sampai: today },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rekap.status, 200);
    assert.strictEqual(rekap.json.total_order, 3);
    assert.strictEqual(rekap.json.total_omzet, 200000);
    assert.strictEqual(rekap.json.total_komisi, 6500);

    const byName = Object.fromEntries(rekap.json.rekap.map((x) => [x.nama_staf, x]));
    assert.strictEqual(byName.Ani.omzet, 100000);
    assert.strictEqual(byName.Ani.persen, 5);
    assert.strictEqual(byName.Ani.komisi_nominal, 5000);
    assert.strictEqual(byName.Budi.omzet, 50000);
    assert.strictEqual(byName.Budi.persen, 3);
    assert.strictEqual(byName.Budi.komisi_nominal, 1500);
    assert.strictEqual(byName.Cici.omzet, 50000);
    assert.strictEqual(byName.Cici.persen, 0);
    assert.strictEqual(byName.Cici.komisi_nominal, 0);
  });

  await test('3. Order batal dan belum lunas tidak dihitung dalam komisi', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });

    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 10 }, headers: { 'X-Shop-Token': 'tbos' } });

    insertOrder(sqlite, { id: 'ok1', qty: 1, harga: '50000', total: '50000', harga_asli: 50000, pelayan: 'Ani' });
    insertOrder(sqlite, { id: 'btl1', qty: 2, harga: '50000', total: '100000', harga_asli: 50000, pelayan: 'Ani' });
    insertOrder(sqlite, { id: 'opn1', qty: 1, harga: '50000', total: '50000', harga_asli: 50000, pelayan: 'Ani', status: 'baru' });

    await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'ok1', data: { status: 'selesai', kasir: 'Budi', bayar: 'Tunai' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    const bRes = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'btl1', data: { status: 'batal', sebab: 'Pelanggan batal' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(bRes.status, 200);

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const rekap = await callWorker(worker, env, '/api/komisi/rekap', {
      body: { kode_warung: 'KM1', dari: today, sampai: today },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rekap.status, 200);
    assert.strictEqual(rekap.json.total_order, 1);
    assert.strictEqual(rekap.json.total_omzet, 50000);
    assert.strictEqual(rekap.json.total_komisi, 5000);
  });

  await test('4. Ubah persen tidak mengubah komisi lama yang sudah lunas', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });

    // Awal: Ani 5%
    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 5 }, headers: { 'X-Shop-Token': 'tbos' } });
    insertOrder(sqlite, { id: 'old1', qty: 2, harga: '50000', total: '100000', harga_asli: 50000, pelayan: 'Ani' });
    await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'old1', data: { status: 'selesai', kasir: 'Budi', bayar: 'Tunai' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    // Ubah persen Ani menjadi 12%
    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 12 }, headers: { 'X-Shop-Token': 'tbos' } });

    // Order baru memakai 12%
    insertOrder(sqlite, { id: 'new1', qty: 2, harga: '50000', total: '100000', harga_asli: 50000, pelayan: 'Ani' });
    await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'new1', data: { status: 'selesai', kasir: 'Budi', bayar: 'Tunai' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    const oldRow = sqlite.prepare('SELECT komisi_persen, komisi_nominal FROM orders WHERE id = ?').get('old1');
    const newRow = sqlite.prepare('SELECT komisi_persen, komisi_nominal FROM orders WHERE id = ?').get('new1');
    assert.strictEqual(oldRow.komisi_persen, 5);
    assert.strictEqual(oldRow.komisi_nominal, 5000);
    assert.strictEqual(newRow.komisi_persen, 12);
    assert.strictEqual(newRow.komisi_nominal, 12000);

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const rekap = await callWorker(worker, env, '/api/komisi/rekap', {
      body: { kode_warung: 'KM1', dari: today, sampai: today },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rekap.status, 200);
    assert.strictEqual(rekap.json.total_omzet, 200000);
    assert.strictEqual(rekap.json.total_komisi, 17000);
    const ani = rekap.json.rekap.find((x) => x.nama_staf === 'Ani');
    assert.strictEqual(ani.persen_beragam, true);
    assert.deepStrictEqual(ani.persen_list, [5, 12]);
  });

  await test('5. Split bill & bayar campur menyimpan snapshot komisi ke order lunas', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });

    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 4 }, headers: { 'X-Shop-Token': 'tbos' } });
    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_budi', komisi_persen: 2 }, headers: { 'X-Shop-Token': 'tbos' } });

    // Split 1 dari 2 porsi -> pelayan Ani 4% (50000 * 4% = 2000)
    insertOrder(sqlite, { id: 'sp1', qty: 2, harga: '50000', total: '100000', harga_asli: 50000, pelayan: 'Ani' });
    const spRes = await callWorker(worker, env, '/api/order/split', {
      body: { kode_warung: 'KM1', id: 'sp1', qtyBayar: 1, kasir: 'Budi', bayar: 'Tunai' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(spRes.status, 200);
    assert.strictEqual(spRes.json.row.komisi_staf, 'Ani');
    assert.strictEqual(spRes.json.row.komisi_persen, 4);
    assert.strictEqual(spRes.json.row.komisi_nominal, 2000);

    // Bayar campur tanpa pelayan -> kasir Budi 2% (50000 * 2% = 1000)
    insertOrder(sqlite, { id: 'mx1', qty: 1, harga: '50000', total: '50000', harga_asli: 50000, pelayan: '' });
    const mxRes = await callWorker(worker, env, '/api/order/pay-mixed', {
      body: {
        kode_warung: 'KM1',
        items: [{ id: 'mx1' }],
        kasir: 'Budi',
        payment_parts: [
          { metode: 'Tunai', amount: 20000 },
          { metode: 'QRIS', amount: 30000 },
        ],
      },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(mxRes.status, 200);
    const mxRow = sqlite.prepare('SELECT komisi_staf, komisi_persen, komisi_nominal FROM orders WHERE id = ?').get('mx1');
    assert.strictEqual(mxRow.komisi_staf, 'Budi');
    assert.strictEqual(mxRow.komisi_persen, 2);
    assert.strictEqual(mxRow.komisi_nominal, 1000);
  });

  await test('6. Rekap komisi ikut rentang tanggal (filter tanggal akurat)', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });

    // 2026-12-10 WIB: 100000 @ 5% = 5000
    sqlite.prepare(`
      INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, komisi_staf_id, komisi_staf, komisi_persen, komisi_nominal, lunas_at, created_at, updated_at)
      VALUES ('d1', 'KM1', 'M1', 'Nasi Goreng', 'mn_nasgor', 2, 'selesai', '50000', '100000', 50000, 0, 'Ani', 'Budi', 'Tunai', '', 'st_ani', 'Ani', 5, 5000, '2026-12-10T05:00:00.000Z', '2026-12-10T04:50:00.000Z', '2026-12-10T05:00:00.000Z')
    `).run();
    // 2026-12-20 WIB: 200000 @ 5% = 10000
    sqlite.prepare(`
      INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, komisi_staf_id, komisi_staf, komisi_persen, komisi_nominal, lunas_at, created_at, updated_at)
      VALUES ('d2', 'KM1', 'M1', 'Nasi Goreng', 'mn_nasgor', 4, 'selesai', '50000', '200000', 50000, 0, 'Ani', 'Budi', 'Tunai', '', 'st_ani', 'Ani', 5, 10000, '2026-12-20T05:00:00.000Z', '2026-12-20T04:50:00.000Z', '2026-12-20T05:00:00.000Z')
    `).run();

    const r1 = await callWorker(worker, env, '/api/komisi/rekap', {
      body: { kode_warung: 'KM1', dari: '2026-12-10', sampai: '2026-12-15' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.json.total_omzet, 100000);
    assert.strictEqual(r1.json.total_komisi, 5000);

    const r2 = await callWorker(worker, env, '/api/komisi/rekap', {
      body: { kode_warung: 'KM1', dari: '2026-12-10', sampai: '2026-12-20' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.json.total_omzet, 300000);
    assert.strictEqual(r2.json.total_komisi, 15000);
  });

  await test('7. Privasi & otorisasi: staf tidak bisa lihat komisi staf lain (hanya BOS)', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'KM1', peran: 'bos', nama: 'Owner' });
    await seedShopSession(env, { token: 'tkas', kode: 'KM1', peran: 'kasir', nama: 'Budi' });
    await seedShopSession(env, { token: 'tpel', kode: 'KM1', peran: 'pelayan', nama: 'Ani' });
    await seedShopSession(env, { token: 'tdap', kode: 'KM1', peran: 'dapur', nama: 'Dapur' });

    await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 7 }, headers: { 'X-Shop-Token': 'tbos' } });
    insertOrder(sqlite, { id: 'pv1', qty: 1, harga: '50000', total: '50000', harga_asli: 50000, pelayan: 'Ani' });
    await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'KM1', id: 'pv1', data: { status: 'selesai', kasir: 'Budi', bayar: 'Tunai' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    for (const tok of ['tkas', 'tpel', 'tdap']) {
      assert.strictEqual((await callWorker(worker, env, '/api/komisi/list', { body: { kode_warung: 'KM1' }, headers: { 'X-Shop-Token': tok } })).status, 403);
      assert.strictEqual((await callWorker(worker, env, '/api/komisi/save', { body: { kode_warung: 'KM1', staf_id: 'st_ani', komisi_persen: 50 }, headers: { 'X-Shop-Token': tok } })).status, 403);
      assert.strictEqual((await callWorker(worker, env, '/api/komisi/rekap', { body: { kode_warung: 'KM1' }, headers: { 'X-Shop-Token': tok } })).status, 403);

      const stafList = await callWorker(worker, env, '/api/staf/list', { body: { kode_warung: 'KM1' }, headers: { 'X-Shop-Token': tok } });
      assert.strictEqual(stafList.status, 200);
      assert.ok(stafList.json.rows.every((s) => !('komisi_persen' in s)), 'komisi_persen tidak boleh bocor ke staf');

      const orderList = await callWorker(worker, env, '/api/order/list', { body: { kode_warung: 'KM1' }, headers: { 'X-Shop-Token': tok } });
      assert.strictEqual(orderList.status, 200);
      assert.ok(orderList.json.rows.every((o) => !('komisi_persen' in o) && !('komisi_nominal' in o) && !('komisi_staf' in o)), 'data komisi order tidak boleh bocor ke staf');
    }

    // BOS tetap dapat melihat komisi di /api/staf/list
    const bosStaf = await callWorker(worker, env, '/api/staf/list', { body: { kode_warung: 'KM1' }, headers: { 'X-Shop-Token': 'tbos' } });
    assert.strictEqual(bosStaf.status, 200);
    const aniBos = bosStaf.json.rows.find((s) => s.nama === 'Ani');
    assert.strictEqual(aniBos.komisi_persen, 7);
  });

  await test('8. Migrasi 0008 valid & UI komisi hanya ada di BOS', async () => {
    const legacy = new DatabaseSync(':memory:');
    legacy.exec(loadSql('migrations/0001_baseline.sql'));
    legacy.exec(loadSql('migrations/0002_paket1_meja_order_bayar.sql'));
    legacy.exec(loadSql('migrations/0003_webhook_audit_fields.sql'));
    legacy.exec(loadSql('migrations/0004_payment_issue_resolve.sql'));
    legacy.exec(loadSql('migrations/0005_order_batal_alasan.sql'));
    legacy.exec(loadSql('migrations/0006_absensi_staf.sql'));
    legacy.exec(loadSql('migrations/0007_jadwal_staf.sql'));
    legacy.exec(loadSql('migrations/0008_komisi_staf.sql'));

    const stafCols = legacy.prepare('PRAGMA table_info(stafs)').all().map((c) => c.name);
    assert.ok(stafCols.includes('komisi_persen'));
    const ordCols = legacy.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
    assert.ok(ordCols.includes('komisi_staf_id'));
    assert.ok(ordCols.includes('komisi_staf'));
    assert.ok(ordCols.includes('komisi_persen'));
    assert.ok(ordCols.includes('komisi_nominal'));
    assert.ok(ordCols.includes('lunas_at'));

    const bosHtml = loadSql('bos.html');
    const bosAbsensiJs = loadSql('bos-absensi.js');
    const kasirHtml = loadSql('kasir.html');
    const pelayanHtml = loadSql('pelayan.html');
    const dapurHtml = loadSql('dapur.html');

    assert.ok(bosHtml.includes('id="komisiBosCard"'));
    assert.ok(bosHtml.includes('id="modalKomisiStaf"'));
    assert.ok(bosAbsensiJs.includes('/api/komisi/list'));
    assert.ok(bosAbsensiJs.includes('/api/komisi/save'));
    assert.ok(bosAbsensiJs.includes('/api/komisi/rekap'));
    assert.ok(!kasirHtml.toLowerCase().includes('komisi'));
    assert.ok(!pelayanHtml.toLowerCase().includes('komisi'));
    assert.ok(!dapurHtml.toLowerCase().includes('komisi'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
  if (failed.length) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
