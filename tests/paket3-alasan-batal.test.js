const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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

function createDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_btl', 'BTL1', 'Warung Batal', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, cara_stok, created_at, updated_at)
    VALUES ('m_1', 'BTL1', 'Nasi Lemak', 15, 7, 10, 'porsi', ?, ?)
  `).run(now, now);
  return sqlite;
}

function seedOrder(sqlite, { id, meja = 'Meja 1', menu = 'Nasi Lemak', qty = 1, harga = 15, status = 'baru', createdAt = new Date().toISOString() }) {
  const total = harga * qty;
  sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, created_at, updated_at)
    VALUES (?, 'BTL1', ?, ?, 'm_1', ?, ?, ?, ?, ?, ?, ?)
  `).run(id, meja, menu, qty, status, String(harga), String(total), harga, createdAt, createdAt);
}

async function callWorker(worker, env, pathname, { body = {}, headers = {} } = {}) {
  const req = new Request('https://kasirmudah.test' + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  let json = {};
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}

function extractFn(src, fnName) {
  const start = src.indexOf('function ' + fnName + '(');
  assert.ok(start >= 0, 'Fungsi ' + fnName + ' harus ada');
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('Gagal menemukan penutup fungsi ' + fnName);
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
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

  await test('1. Batal tanpa alasan ditolak (400) di /api/order/update dan order tetap aktif', async () => {
    const sqlite = createDb();
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'BTL1', peran: 'kasir', nama: 'Ani' });
    seedOrder(sqlite, { id: 'o_no_sebab', status: 'baru' });

    const r1 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_no_sebab', data: { status: 'batal' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r1.status, 400);
    assert.strictEqual(r1.json.code, 'SEBAB_BATAL_REQUIRED');
    assert.ok(Array.isArray(r1.json.pilihan) && r1.json.pilihan.length === 5);

    const r2 = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_no_sebab', data: { status: 'batal', sebab: '   ' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r2.status, 400);
    assert.strictEqual(r2.json.code, 'SEBAB_BATAL_REQUIRED');

    const row = sqlite.prepare('SELECT status, sebab, dibatalkan_oleh FROM orders WHERE id = ?').get('o_no_sebab');
    assert.strictEqual(row.status, 'baru');
    assert.strictEqual(row.sebab, '');
    assert.strictEqual(row.dibatalkan_oleh, '');
  });

  await test('2. Alasan tidak valid atau Lainnya tanpa keterangan ditolak (400)', async () => {
    const sqlite = createDb();
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'BTL1', peran: 'bos', nama: 'Pak Bos' });
    seedOrder(sqlite, { id: 'o_inv', status: 'baru' });

    const rBad = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_inv', data: { status: 'batal', sebab: 'Alasan Asal' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rBad.status, 400);
    assert.strictEqual(rBad.json.code, 'SEBAB_BATAL_INVALID');

    const rLainEmpty = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_inv', data: { status: 'batal', sebab: 'Lainnya' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rLainEmpty.status, 400);
    assert.strictEqual(rLainEmpty.json.code, 'SEBAB_BATAL_REQUIRED');

    const rLainColonEmpty = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_inv', data: { status: 'batal', sebab: 'Lainnya:   ' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rLainColonEmpty.status, 400);
    assert.strictEqual(rLainColonEmpty.json.code, 'SEBAB_BATAL_REQUIRED');

    const row = sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('o_inv');
    assert.strictEqual(row.status, 'baru');
  });

  await test('3. Semua peran (kasir, dapur, pelayan, bos) menyimpan sebab & dibatalkan_oleh dari sesi', async () => {
    const sqlite = createDb();
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'BTL1', peran: 'kasir', nama: 'Ani' });
    await seedShopSession(env, { token: 'tdap', kode: 'BTL1', peran: 'dapur', nama: 'Chef Budi' });
    await seedShopSession(env, { token: 'tpel', kode: 'BTL1', peran: 'pelayan', nama: 'Cici' });
    await seedShopSession(env, { token: 'tbos', kode: 'BTL1', peran: 'bos', nama: 'Owner' });

    seedOrder(sqlite, { id: 'o_kas', status: 'baru' });
    seedOrder(sqlite, { id: 'o_dap', status: 'masak' });
    seedOrder(sqlite, { id: 'o_pel', status: 'tunggu' });
    seedOrder(sqlite, { id: 'o_bos', status: 'baru' });

    const rKas = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_kas', data: { status: 'batal', sebab: 'Salah pesan' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rKas.status, 200);
    assert.strictEqual(rKas.json.row.sebab, 'Salah pesan');
    assert.strictEqual(rKas.json.row.dibatalkan_oleh, 'Ani (kasir)');

    const rDap = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_dap', data: { status: 'batal', sebab: 'Bahan habis' } },
      headers: { 'X-Shop-Token': 'tdap' },
    });
    assert.strictEqual(rDap.status, 200);
    assert.strictEqual(rDap.json.row.sebab, 'Bahan habis');
    assert.strictEqual(rDap.json.row.dibatalkan_oleh, 'Chef Budi (dapur)');

    const rPel = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_pel', data: { status: 'batal', sebab: 'Pelanggan batal' } },
      headers: { 'X-Shop-Token': 'tpel' },
    });
    assert.strictEqual(rPel.status, 200);
    assert.strictEqual(rPel.json.row.sebab, 'Pelanggan batal');
    assert.strictEqual(rPel.json.row.dibatalkan_oleh, 'Cici (pelayan)');

    const rBos = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_bos', data: { status: 'batal', sebab: 'Lainnya: Listrik padam' } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rBos.status, 200);
    assert.strictEqual(rBos.json.row.sebab, 'Lainnya: Listrik padam');
    assert.strictEqual(rBos.json.row.dibatalkan_oleh, 'Owner (bos)');

    const logQr = sqlite.prepare("SELECT aksi, detail, oleh FROM logs WHERE aksi = 'TOLAK_QR'").get();
    assert.ok(logQr, 'Log TOLAK_QR harus tercatat saat tolak order tunggu');
    assert.ok(logQr.detail.includes('Pelanggan batal'));
    assert.strictEqual(logQr.oleh, 'Cici (pelayan)');
  });

  await test('4. /api/order/tolak-grup wajib alasan, menyimpan sebab & dibatalkan_oleh ke semua order grup', async () => {
    const sqlite = createDb();
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tpel', kode: 'BTL1', peran: 'pelayan', nama: 'Dina' });
    seedOrder(sqlite, { id: 'o_qr_1', meja: 'Meja 3', status: 'tunggu' });
    seedOrder(sqlite, { id: 'o_qr_2', meja: 'Meja 3', status: 'tunggu' });

    const rRejectNoReason = await callWorker(worker, env, '/api/order/tolak-grup', {
      body: { kode_warung: 'BTL1', order_ids: ['o_qr_1', 'o_qr_2'] },
      headers: { 'X-Shop-Token': 'tpel' },
    });
    assert.strictEqual(rRejectNoReason.status, 400);
    assert.strictEqual(rRejectNoReason.json.code, 'SEBAB_BATAL_REQUIRED');
    assert.strictEqual(sqlite.prepare("SELECT status FROM orders WHERE id = 'o_qr_1'").get().status, 'tunggu');

    const rOk = await callWorker(worker, env, '/api/order/tolak-grup', {
      body: { kode_warung: 'BTL1', order_ids: ['o_qr_1', 'o_qr_2'], sebab: 'Salah input' },
      headers: { 'X-Shop-Token': 'tpel' },
    });
    assert.strictEqual(rOk.status, 200);
    assert.strictEqual(rOk.json.rejectedIds.length, 2);
    const rows = sqlite.prepare("SELECT id, status, sebab, dibatalkan_oleh FROM orders WHERE id IN ('o_qr_1', 'o_qr_2') ORDER BY id").all();
    assert.strictEqual(rows.length, 2);
    for (const r of rows) {
      assert.strictEqual(r.status, 'batal');
      assert.strictEqual(r.sebab, 'Salah input');
      assert.strictEqual(r.dibatalkan_oleh, 'Dina (pelayan)');
    }
    const logGrp = sqlite.prepare("SELECT detail FROM logs WHERE aksi = 'TOLAK_QR_GRUP'").get();
    assert.ok(logGrp && logGrp.detail.includes('Salah input'));
  });

  await test('5. Laporan batal bos menghitung jumlah dan nominal per alasan & per staf pembatal', async () => {
    const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    const sandbox = { TT: (_k, fb) => fb };
    vm.createContext(sandbox);
    vm.runInContext(extractFn(bosJs, 'hitungLaporanBatalBos'), sandbox);

    const lap = sandbox.hitungLaporanBatalBos([
      { status: 'batal', total: 15, sebab: 'Salah pesan', dibatalkan_oleh: 'Ani (kasir)' },
      { status: 'batal', total: 30, sebab: 'Salah pesan', dibatalkan_oleh: 'Ani (kasir)' },
      { status: 'batal', total: 20, sebab: 'Bahan habis', dibatalkan_oleh: 'Chef Budi (dapur)' },
      { status: 'batal', total: 10, sebab: 'Lainnya: Listrik mati', dibatalkan_oleh: 'Owner (bos)' },
      { status: 'batal', total: 5, sebab: '', dibatalkan_oleh: '' },
    ]);

    assert.strictEqual(lap.totalJumlah, 5);
    assert.strictEqual(lap.totalNominal, 80);

    assert.strictEqual(lap.perAlasan[0].label, 'Salah pesan');
    assert.strictEqual(lap.perAlasan[0].jumlah, 2);
    assert.strictEqual(lap.perAlasan[0].nominal, 45);
    assert.ok(lap.perAlasan.find((x) => x.label === 'Bahan habis' && x.jumlah === 1 && x.nominal === 20));
    assert.ok(lap.perAlasan.find((x) => x.label === 'Lainnya: Listrik mati' && x.jumlah === 1 && x.nominal === 10));
    assert.ok(lap.perAlasan.find((x) => x.label === 'Tidak tercatat' && x.jumlah === 1 && x.nominal === 5));

    assert.strictEqual(lap.perStaf[0].label, 'Ani (kasir)');
    assert.strictEqual(lap.perStaf[0].jumlah, 2);
    assert.strictEqual(lap.perStaf[0].nominal, 45);
    assert.ok(lap.perStaf.find((x) => x.label === 'Chef Budi (dapur)' && x.jumlah === 1 && x.nominal === 20));
    assert.ok(lap.perStaf.find((x) => x.label === 'Owner (bos)' && x.jumlah === 1 && x.nominal === 10));
    assert.ok(lap.perStaf.find((x) => x.label === 'Tidak tercatat' && x.jumlah === 1 && x.nominal === 5));
  });

  await test('6. Sanity DB lama (tanpa kolom sebab/dibatalkan_oleh) otomatis ditambah dan laporan batal ikut filter rentang', async () => {
    const sqlite = new DatabaseSync(':memory:');
    // Skema lama orders tanpa sebab & dibatalkan_oleh
    sqlite.exec(`
      CREATE TABLE orders (
        id TEXT PRIMARY KEY, kedai TEXT NOT NULL, meja TEXT NOT NULL, menu TEXT NOT NULL,
        menu_id TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'baru',
        harga TEXT NOT NULL DEFAULT '0', total TEXT NOT NULL DEFAULT '0', harga_asli INTEGER NOT NULL DEFAULT 0,
        diskon INTEGER NOT NULL DEFAULT 0, pelayan TEXT NOT NULL DEFAULT '', kasir TEXT NOT NULL DEFAULT '',
        bayar TEXT NOT NULL DEFAULT '', items TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE menus (
        id TEXT PRIMARY KEY, kedai TEXT NOT NULL, nama TEXT NOT NULL, harga INTEGER NOT NULL, modal INTEGER NOT NULL DEFAULT 0,
        dapur TEXT NOT NULL DEFAULT '', kategori TEXT NOT NULL DEFAULT 'Makanan', stok INTEGER NOT NULL DEFAULT 0,
        diskon INTEGER NOT NULL DEFAULT 0, foto_url TEXT NOT NULL DEFAULT '', cara_stok TEXT NOT NULL DEFAULT 'porsi',
        ditandai_habis INTEGER NOT NULL DEFAULT 0, ditandai_habis_oleh TEXT NOT NULL DEFAULT '', ditandai_habis_pada TEXT NOT NULL DEFAULT '',
        tampil_sisa_katalog INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE logs (
        id TEXT PRIMARY KEY, kedai TEXT NOT NULL, aksi TEXT NOT NULL DEFAULT 'INFO', detail TEXT NOT NULL DEFAULT '',
        oleh TEXT NOT NULL DEFAULT '', dari TEXT NOT NULL DEFAULT '', ke TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE pergerakan_stok (
        id TEXT PRIMARY KEY, kedai TEXT NOT NULL, menu_id TEXT, bahan_id TEXT, jenis TEXT NOT NULL,
        qty REAL NOT NULL, stok_sebelum REAL NOT NULL DEFAULT 0, stok_sesudah REAL NOT NULL DEFAULT 0,
        sebab TEXT NOT NULL DEFAULT '', ref_jenis TEXT NOT NULL DEFAULT '', ref_id TEXT NOT NULL DEFAULT '',
        oleh_role TEXT NOT NULL DEFAULT '', oleh_nama TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE rincian_menu (
        id TEXT PRIMARY KEY, kedai TEXT NOT NULL, menu_id TEXT NOT NULL, bahan_id TEXT NOT NULL,
        jumlah REAL NOT NULL, satuan TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE table_groups (
        id TEXT PRIMARY KEY, kedai TEXT NOT NULL, nama_grup TEXT NOT NULL, meja_utama TEXT NOT NULL,
        meja_list_json TEXT NOT NULL, aktif INTEGER NOT NULL DEFAULT 1, dibuat_oleh TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE licenses (
        id TEXT PRIMARY KEY, kode_warung TEXT NOT NULL UNIQUE, nama_warung TEXT NOT NULL DEFAULT '',
        email_pembeli TEXT NOT NULL DEFAULT '', pin_bos TEXT NOT NULL DEFAULT '', aktif INTEGER NOT NULL DEFAULT 1,
        sampai_tanggal TEXT NOT NULL DEFAULT '', tier TEXT NOT NULL DEFAULT 'RM 29', periode TEXT NOT NULL DEFAULT 'bulanan',
        paket TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'aktif', created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
      );
    `);
    const now = new Date().toISOString();
    sqlite.prepare("INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at) VALUES ('l1','BTL1','W',1,'aktif','2099-12-31',?,?)").run(now, now);
    sqlite.prepare("INSERT INTO menus (id, kedai, nama, harga, modal, stok, created_at, updated_at) VALUES ('m_1','BTL1','Teh',5,2,10,?,?)").run(now, now);
    sqlite.prepare("INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, created_at, updated_at) VALUES ('o_old','BTL1','M1','Teh','m_1',2,'tunggu','5','10',?,?)").run(now, now);

    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'BTL1', peran: 'kasir', nama: 'Ani' });

    const r = await callWorker(worker, env, '/api/order/update', {
      body: { kode_warung: 'BTL1', id: 'o_old', data: { status: 'batal', sebab: 'Salah input' } },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.row.sebab, 'Salah input');
    assert.strictEqual(r.json.row.dibatalkan_oleh, 'Ani (kasir)');

    // UI sanity checks
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const bahasaJs = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    assert.ok(bosHtml.includes('id="laporanBatalCard"'));
    assert.ok(bosHtml.includes('id="batalPerAlasanList"'));
    assert.ok(bosHtml.includes('id="batalPerStafList"'));
    assert.ok(bahasaJs.includes('pilihAlasanBatal'));
    assert.ok(bahasaJs.includes('Salah pesan'));
    assert.ok(bahasaJs.includes('Pelanggan batal'));
    assert.ok(bahasaJs.includes('Bahan habis'));
    assert.ok(bahasaJs.includes('Salah input'));
    assert.ok(bahasaJs.includes('Lainnya'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
  if (failed.length) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
