const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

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

async function callWorker(worker, env, pathname, { method = 'POST', body = null, token = '' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
    headers['X-Shop-Token'] = token;
  }
  const req = new Request('https://kasirmudah.app' + pathname, {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const res = await worker.fetch(req, env, { waitUntil(p) { Promise.resolve(p).catch(() => {}); } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, text, json };
}

function applyAllMigrations(sqlite) {
  const migDir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
}

async function seedShop(sqlite, hashPin, kode, nama, { negara = 'MY', tz = 'Asia/Kuala_Lumpur' } = {}) {
  const now = new Date().toISOString();
  const pinBos = await hashPin('1234');
  const pinKasir = await hashPin('2222');
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, kode.toLowerCase() + '@test.local', pinBos, '2099-12-31', 'PRO', 'bulanan', now, now);
  sqlite.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('st_kasir_' + kode, kode, 'Kasir ' + kode, 'Kasir', pinKasir, '', now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_tz_' + kode, 'tz_' + kode, JSON.stringify({ tz }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_neg_' + kode, 'negara_' + kode, JSON.stringify({ negara }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_pjk_' + kode, 'pajak_' + kode, JSON.stringify({ aktif: true, persen: 6, label: negara === 'ID' ? 'PB1' : 'SST' }), now, now);
}

async function loginRole(worker, env, kode, role, pin) {
  const body = { kode_warung: kode, peran: role, pin };
  if (role !== 'bos') body.nama = 'Kasir ' + kode;
  const res = await callWorker(worker, env, '/api/auth/login-pin', { body });
  assert.strictEqual(res.status, 200, `Login ${kode}/${role} gagal: ${res.text}`);
  assert.ok(res.json && res.json.token, 'Token login harus ada');
  return res.json.token;
}

function loadKamus() {
  const src = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const ctx = {
    window: {},
    localStorage: { getItem: () => 'ms', setItem: () => {} },
    document: { querySelectorAll: () => [], getElementById: () => null, addEventListener: () => {}, readyState: 'loading', documentElement: { lang: 'ms' } },
    console,
  };
  ctx.window = ctx;
  vm.runInNewContext(src, ctx);
  return ctx.KAMUS_KASIRMUDAH;
}

async function run() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const authMod = await import(pathToFileURL(path.join(ROOT, 'worker/auth.mjs')).href);
  const einvMod = await import(pathToFileURL(path.join(ROOT, 'worker/einvoice.mjs')).href);
  const worker = workerMod.default;
  const hashPin = authMod.hashPin;

  const sqlite = new DatabaseSync(':memory:');
  applyAllMigrations(sqlite);

  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    CACHE: makeMockKv(),
    JWT_SECRET: 'test-secret-einvoice-123456',
  };

  await seedShop(sqlite, hashPin, 'KDMY', 'Kedai Malaysia Test', { negara: 'MY', tz: 'Asia/Kuala_Lumpur' });
  await seedShop(sqlite, hashPin, 'KDID', 'Kedai Indonesia Test', { negara: 'ID', tz: 'Asia/Jakarta' });

  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_nasi_my', 'KDMY', 'Nasi Lemak', 100, 'Makanan', 999, now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_catering_my', 'KDMY', 'Paket Katering', 6000, 'Paket', 999, now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_catering_45', 'KDMY', 'Paket Tambahan', 4500, 'Paket', 999, now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_catering_10k', 'KDMY', 'Paket 10K', 10000, 'Paket', 999, now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_nasi_id', 'KDID', 'Nasi Goreng', 25000, 'Makanan', 999, now, now);

  const bosMy = await loginRole(worker, env, 'KDMY', 'bos', '1234');
  const kasirMy = await loginRole(worker, env, 'KDMY', 'kasir', '2222');
  const bosId = await loginRole(worker, env, 'KDID', 'bos', '1234');
  const kasirId = await loginRole(worker, env, 'KDID', 'kasir', '2222');

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // Test 1: Shop tax identity MY vs ID + RBAC + cross-shop isolation
  await test('1. Data pajak kedai MY & ID, hanya bos boleh simpan, isolasi lintas kedai', async () => {
    const kasirTry = await callWorker(worker, env, '/api/einvoice/config-save', {
      token: kasirMy,
      body: { my: { tin: 'C999' } },
    });
    assert.strictEqual(kasirTry.status, 403, 'Kasir harus ditolak menyimpan identitas pajak kedai');

    const saveMy = await callWorker(worker, env, '/api/einvoice/config-save', {
      token: bosMy,
      body: { my: { tin: 'C12345678090', ssm_brn: '202401001234', sst_no: 'W10-2401-12345678' } },
    });
    assert.strictEqual(saveMy.status, 200);
    assert.strictEqual(saveMy.json.negara, 'MY');
    assert.strictEqual(saveMy.json.pajak_identitas.my.tin, 'C12345678090');
    assert.strictEqual(saveMy.json.pajak_identitas.my.ssm_brn, '202401001234');
    assert.strictEqual(saveMy.json.pajak_identitas.my.sst_no, 'W10-2401-12345678');

    const saveId = await callWorker(worker, env, '/api/einvoice/config-save', {
      token: bosId,
      body: { id: { npwp: '01.234.567.8-901.000', pkp: true } },
    });
    assert.strictEqual(saveId.status, 200);
    assert.strictEqual(saveId.json.negara, 'ID');
    assert.strictEqual(saveId.json.pajak_identitas.id.npwp, '01.234.567.8-901.000');
    assert.strictEqual(saveId.json.pajak_identitas.id.pkp, true);

    const getMyByKasir = await callWorker(worker, env, '/api/einvoice/config-get', { token: kasirMy });
    assert.strictEqual(getMyByKasir.status, 200);
    assert.strictEqual(getMyByKasir.json.pajak_identitas.my.tin, 'C12345678090');
    assert.strictEqual(getMyByKasir.json.pajak_identitas.id.npwp, '', 'Data NPWP kedai ID tidak boleh bocor ke MY');

    const getId = await callWorker(worker, env, '/api/einvoice/config-get', { token: bosId });
    assert.strictEqual(getId.status, 200);
    assert.strictEqual(getId.json.pajak_identitas.id.npwp, '01.234.567.8-901.000');
    assert.strictEqual(getId.json.pajak_identitas.my.tin, '', 'Data TIN kedai MY tidak boleh bocor ke ID');
  });

  // Test 2: Sequential immutable no_struk + shared checkout_key + separate counter per shop
  await test('2. Nomor struk urut tetap per kedai, multi-item satu checkout_key, dan tidak berubah saat update', async () => {
    const o1 = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        meja: 'Meja 1',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 1,
        total: 100,
        status: 'selesai',
        bayar: 'Tunai',
        checkout_key: 'CHK_SHARED_1',
      },
    });
    assert.strictEqual(o1.status, 200, o1.text);
    assert.strictEqual(o1.json.no_struk, 'STR-000001');

    const o1b = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        meja: 'Meja 1',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 2,
        total: 200,
        status: 'selesai',
        bayar: 'Tunai',
        checkout_key: 'CHK_SHARED_1',
      },
    });
    assert.strictEqual(o1b.status, 200, o1b.text);
    assert.strictEqual(o1b.json.no_struk, 'STR-000001', 'Item dalam checkout_key sama harus memakai nomor struk sama');

    // Update ulang order yang sudah selesai ditolak (409 ORDER_LOCKED) dan no_struk tidak berubah
    const upd1 = await callWorker(worker, env, '/api/order/update', {
      token: bosMy,
      body: { kode_warung: 'KDMY', id: o1.json.row.id, data: { status: 'selesai', bayar: 'QR' } },
    });
    assert.strictEqual(upd1.status, 409, upd1.text);
    assert.strictEqual(upd1.json.code, 'ORDER_LOCKED');
    assert.strictEqual(upd1.json.row.no_struk, 'STR-000001', 'no_struk tidak boleh berubah');

    const rowDb = sqlite.prepare('SELECT no_struk FROM orders WHERE id = ?').get(o1.json.row.id);
    assert.strictEqual(rowDb.no_struk, 'STR-000001');

    // Order kedua kedai MY dapat STR-000002
    const o2 = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', meja: 'Meja 2', menu_id: 'm_nasi_my', menu: 'Nasi Lemak', qty: 1, total: 100, status: 'baru' },
    });
    assert.strictEqual(o2.status, 200, o2.text);
    const o2Done = await callWorker(worker, env, '/api/order/update', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', id: o2.json.row.id, data: { status: 'selesai', bayar: 'Tunai' } },
    });
    assert.strictEqual(o2Done.status, 200, o2Done.text);
    assert.strictEqual(o2Done.json.no_struk, 'STR-000002');

    // Counter kedai ID terpisah mulai dari STR-000001
    const oId = await callWorker(worker, env, '/api/order/create', {
      token: kasirId,
      body: { kode_warung: 'KDID', meja: 'Meja 1', menu_id: 'm_nasi_id', menu: 'Nasi Goreng', qty: 2, total: 50000, status: 'selesai', bayar: 'Tunai' },
    });
    assert.strictEqual(oId.status, 200, oId.text);
    assert.strictEqual(oId.json.no_struk, 'STR-000001');
    assert.strictEqual(Number(oId.json.row.einvoice_wajib || 0), 0, 'Penjualan Indonesia > 10.000 tidak ditandai wajib MY');
  });

  // Test 3: Customer e-Invoice request via checkout & via /api/einvoice/tandai + validation
  await test('3. Tandai permintaan e-Invoice + validasi nama pembeli + formula injection test data', async () => {
    const oReq = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        meja: 'Meja 3',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 5,
        total: 500,
        status: 'selesai',
        bayar: 'Transfer',
        einvoice_minta: true,
        einvoice_pembeli: {
          nama: '=SUM(1,2) PT Contoh',
          tax_id: 'C55555555000',
          alamat: 'Jl. Merdeka 10, KL',
          hp: '+60123456789',
        },
      },
    });
    assert.strictEqual(oReq.status, 200, oReq.text);
    assert.strictEqual(oReq.json.no_struk, 'STR-000003');
    assert.strictEqual(Number(oReq.json.row.einvoice_wajib || 0), 0);

    // Validasi wajib nama pembeli saat menandai
    const badMark = await callWorker(worker, env, '/api/einvoice/tandai', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', no_struk: 'STR-000002', minta: true, pembeli: { nama: '' } },
    });
    assert.strictEqual(badMark.status, 400);

    // Tandai lintas kedai ditolak (404)
    const crossMark = await callWorker(worker, env, '/api/einvoice/tandai', {
      token: kasirId,
      body: { kode_warung: 'KDID', no_struk: 'STR-000002', minta: true, pembeli: { nama: 'Pencuri' } },
    });
    assert.strictEqual(crossMark.status, 404);
  });

  // Test 4: Malaysia > RM 10.000 threshold (exact boundary, single item, and multi-item combined)
  await test('4. Ambang Malaysia wajib e-Invoice > RM 10.000 (tepat 10.000 tidak, > 10.000 wajib)', async () => {
    const exact10k = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', meja: 'VIP 1', menu_id: 'm_catering_10k', menu: 'Paket 10K', qty: 1, total: 10000, status: 'selesai', bayar: 'Transfer' },
    });
    assert.strictEqual(exact10k.status, 200, exact10k.text);
    assert.strictEqual(exact10k.json.no_struk, 'STR-000004');
    assert.strictEqual(Number(exact10k.json.row.einvoice_wajib || 0), 0, 'Tepat RM 10.000 belum di atas RM 10.000');

    const overSingle = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', meja: 'VIP 2', menu_id: 'm_catering_my', menu: 'Paket Katering', qty: 2, total: 12000, status: 'selesai', bayar: 'Transfer' },
    });
    assert.strictEqual(overSingle.status, 200, overSingle.text);
    assert.strictEqual(overSingle.json.no_struk, 'STR-000005');
    assert.strictEqual(overSingle.json.einvoice_wajib, 1, 'RM 12.000 wajib e-Invoice sendiri');

    // Multi-item dalam satu checkout_key: 6000 + 4500 = 10500 (> 10000) -> seluruh struk STR-000006 wajib
    const partA = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', meja: 'VIP 3', menu_id: 'm_catering_my', menu: 'Paket Katering', qty: 1, total: 6000, status: 'selesai', bayar: 'Transfer', checkout_key: 'CHK_VIP3' },
    });
    assert.strictEqual(partA.status, 200, partA.text);
    assert.strictEqual(partA.json.no_struk, 'STR-000006');
    assert.strictEqual(Number(partA.json.row.einvoice_wajib || 0), 0);

    const partB = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', meja: 'VIP 3', menu_id: 'm_catering_45', menu: 'Paket Tambahan', qty: 1, total: 4500, status: 'selesai', bayar: 'Transfer', checkout_key: 'CHK_VIP3' },
    });
    assert.strictEqual(partB.status, 200, partB.text);
    assert.strictEqual(partB.json.no_struk, 'STR-000006');
    assert.strictEqual(partB.json.einvoice_wajib, 1, 'Gabungan satu struk > RM 10.000 harus menandai seluruh baris wajib');

    const rows6 = sqlite.prepare('SELECT einvoice_wajib FROM orders WHERE kedai = ? AND no_struk = ?').all('KDMY', 'STR-000006');
    assert.strictEqual(rows6.length, 2);
    assert.ok(rows6.every((r) => Number(r.einvoice_wajib) === 1), 'Kedua baris STR-000006 harus einvoice_wajib=1');
  });

  // Test 5: Monthly recap totals, separation & safe CSV export
  await test('5. Rekap bulanan & unduh CSV (terpisah vs gabungan + netralisasi formula CSV + RBAC bos)', async () => {
    const kasirRekap = await callWorker(worker, env, '/api/einvoice/rekap', { token: kasirMy, body: { kode_warung: 'KDMY' } });
    assert.strictEqual(kasirRekap.status, 403, 'Kasir tidak boleh membuka rekap bulanan bos');

    const rekap = await callWorker(worker, env, '/api/einvoice/rekap', { token: bosMy, body: { kode_warung: 'KDMY' } });
    assert.strictEqual(rekap.status, 200, rekap.text);
    assert.strictEqual(rekap.json.jumlah_struk, 6, 'Total 6 struk (STR-000001..STR-000006)');
    assert.strictEqual(rekap.json.consolidated.jumlah_struk, 3, 'Gabungan: STR-000001, STR-000002, STR-000004');
    assert.strictEqual(rekap.json.individual.jumlah_struk, 3, 'Terpisah: STR-000003 (minta), STR-000005 (wajib), STR-000006 (wajib)');

    const indNos = rekap.json.individual.items.map((x) => x.no_struk).sort();
    const conNos = rekap.json.consolidated.items.map((x) => x.no_struk).sort();
    assert.deepStrictEqual(indNos, ['STR-000003', 'STR-000005', 'STR-000006']);
    assert.deepStrictEqual(conNos, ['STR-000001', 'STR-000002', 'STR-000004']);

    // CSV download & formula injection protection
    assert.strictEqual(einvMod.csvCell('=SUM(A1)'), "'=SUM(A1)");
    assert.strictEqual(einvMod.csvCell('+60123'), "'+60123");
    assert.strictEqual(einvMod.csvCell('@cmd'), "'@cmd");

    const csvRes = await callWorker(worker, env, '/api/einvoice/rekap-csv', { token: bosMy, body: { kode_warung: 'KDMY' } });
    assert.strictEqual(csvRes.status, 200, csvRes.text);
    assert.ok(csvRes.json.csv.startsWith('\uFEFF'), 'CSV harus punya UTF-8 BOM');
    assert.ok(csvRes.json.filename.endsWith('.csv'));
    assert.ok(csvRes.json.csv.includes('TERPISAH_EINVOICE'));
    assert.ok(csvRes.json.csv.includes('GABUNGAN'));
    assert.ok(csvRes.json.csv.includes("'=SUM(1,2) PT Contoh"), 'Formula CSV pada nama pembeli harus dinetralkan');
    assert.ok(csvRes.json.csv.includes("'+60123456789"), 'Awalan + pada nomor HP harus dinetralkan di CSV');
    assert.ok(csvRes.json.csv.includes('C12345678090'), 'TIN kedai MY harus ikut di CSV');
    assert.strictEqual(csvRes.json.jumlah_terpisah, 3);
    assert.strictEqual(csvRes.json.jumlah_gabungan, 3);

    // Log download tersimpan
    const rekapAfter = await callWorker(worker, env, '/api/einvoice/rekap', { token: bosMy, body: { kode_warung: 'KDMY' } });
    assert.ok(rekapAfter.json.downloaded_at, 'downloaded_at harus tercatat setelah unduh CSV');
  });

  // Test 6: Reminder rule (MY day 1-7 when last month CSV not downloaded)
  await test('6. Pengingat rekap e-Invoice bulan lalu (MY tanggal 1-7 saja, hilang setelah unduh)', async () => {
    const myDay1 = einvMod.computeEinvoiceReminderState({ negara: 'MY', todayYmd: '2026-05-01', lastMonthDownloaded: '' });
    assert.strictEqual(myDay1.show, true);
    assert.strictEqual(myDay1.bulan_lalu, '2026-04');

    const myDay7 = einvMod.computeEinvoiceReminderState({ negara: 'MY', todayYmd: '2026-01-07', lastMonthDownloaded: '' });
    assert.strictEqual(myDay7.show, true);
    assert.strictEqual(myDay7.bulan_lalu, '2025-12', 'Transisi tahun Jan -> Des tahun sebelumnya');

    const myDay8 = einvMod.computeEinvoiceReminderState({ negara: 'MY', todayYmd: '2026-05-08', lastMonthDownloaded: '' });
    assert.strictEqual(myDay8.show, false, 'Tanggal 8 tidak boleh menampilkan pengingat');

    const myDownloaded = einvMod.computeEinvoiceReminderState({ negara: 'MY', todayYmd: '2026-05-03', lastMonthDownloaded: '2026-05-02T03:00:00.000Z' });
    assert.strictEqual(myDownloaded.show, false, 'Tidak muncul lagi setelah CSV bulan lalu diunduh');

    const idDay3 = einvMod.computeEinvoiceReminderState({ negara: 'ID', todayYmd: '2026-05-03', lastMonthDownloaded: '' });
    assert.strictEqual(idDay3.show, false, 'Kedai Indonesia tidak menampilkan pengingat MY');

    // End-to-end /api/einvoice/reminder + clearing via /api/einvoice/rekap-csv
    const rBefore = await callWorker(worker, env, '/api/einvoice/reminder', { token: bosMy, body: { kode_warung: 'KDMY' } });
    assert.strictEqual(rBefore.status, 200);
    assert.strictEqual(rBefore.json.downloaded, false);
    const prevMonth = rBefore.json.bulan_lalu;
    const dlPrev = await callWorker(worker, env, '/api/einvoice/rekap-csv', { token: bosMy, body: { kode_warung: 'KDMY', bulan: prevMonth } });
    assert.strictEqual(dlPrev.status, 200);
    const rAfter = await callWorker(worker, env, '/api/einvoice/reminder', { token: bosMy, body: { kode_warung: 'KDMY' } });
    assert.strictEqual(rAfter.status, 200);
    assert.strictEqual(rAfter.json.downloaded, true);
    assert.strictEqual(rAfter.json.show, false);
  });

  // Test 7: Dictionary ms/id/en & HTML DOM hooks
  await test('7. Kamus bahasa ms/id/en lengkap & elemen UI Bos/Kasir tersedia', async () => {
    const kamus = loadKamus();
    const einvKeys = Object.keys(kamus.id).filter((k) => k.startsWith('einv_'));
    assert.ok(einvKeys.length >= 40, `Harap minimal 40 kunci einv_*, dapat ${einvKeys.length}`);
    for (const k of einvKeys) {
      for (const lang of ['ms', 'id', 'en']) {
        assert.ok(kamus[lang][k] && String(kamus[lang][k]).trim().length > 0, `Kunci ${k} kosong di bahasa ${lang}`);
      }
    }

    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    for (const id of ['bannerEinvoiceReminder', 'einvoiceRekapCard', 'cardEinvoicePajakBos', 'einvoiceFieldsMY', 'einvoiceFieldsID']) {
      assert.ok(bosHtml.includes(`id="${id}"`), `bos.html harus punya #${id}`);
    }
    for (const id of ['kasirEinvoiceBox', 'kasirEinvoiceMinta', 'kasirEinvoiceFields', 'kasirEinvoiceNama', 'kasirEinvoiceTaxId', 'kasirEinvoiceAlamat', 'kasirEinvoiceHp']) {
      assert.ok(kasirHtml.includes(`id="${id}"`), `kasir.html harus punya #${id}`);
    }
  });

  console.log(`\nSemua tes nomor2-einvoice selesai: ${passed}/7 lulus.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
