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

async function seedShop(sqlite, hashPin, kode, nama) {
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
  ).run('set_tz_' + kode, 'tz_' + kode, JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), now, now);
}

async function main() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const { hashPin } = await import(pathToFileURL(path.join(ROOT, 'worker', 'auth.mjs')).href);
  const worker = workerMod.default;

  const passed = [];
  async function runTest(name, fn) {
    await fn();
    passed.push(name);
    console.log('  PASS:', name);
  }

  console.log('Running Paket 4 Tahap 2 (Biaya & Laporan Keuangan) tests...');

  await runTest('1. Migration 0012 applies cleanly over 0001-0011 and preserves akun_mutasi while allowing jenis=biaya', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const migDir = path.join(ROOT, 'migrations');
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files.filter((x) => x < '0012_')) {
      sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
    }
    // Seed an existing akun_mutasi row before running 0012
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id, keterangan, status)
       VALUES ('m_old', 'KM-MIG', 'ak_1', '2026-12-01', 'masuk', 5000, 'penjualan', 'order', 'ord_1', 'Seed', 'aktif')`
    ).run();

    sqlite.exec(loadSql('migrations/0012_biaya_laporan_keuangan.sql'));

    const oldRow = sqlite.prepare("SELECT id, jumlah_sen, jenis FROM akun_mutasi WHERE id = 'm_old'").get();
    assert.strictEqual(oldRow.id, 'm_old');
    assert.strictEqual(oldRow.jumlah_sen, 5000);
    assert.strictEqual(oldRow.jenis, 'penjualan');

    // Insert a biaya mutation row — must succeed
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id, keterangan, status)
       VALUES ('m_biaya', 'KM-MIG', 'ak_1', '2026-12-02', 'keluar', 1200, 'biaya', 'biaya', 'b_1', 'Listrik', 'aktif')`
    ).run();
    const bRow = sqlite.prepare("SELECT jenis FROM akun_mutasi WHERE id = 'm_biaya'").get();
    assert.strictEqual(bRow.jenis, 'biaya');

    // Also verify schema.sql includes biaya_kategori, biaya, and jenis='biaya'
    const schemaDb = new DatabaseSync(':memory:');
    schemaDb.exec(loadSql('schema.sql'));
    const tblNames = schemaDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    assert(tblNames.includes('biaya_kategori'), 'schema.sql must have biaya_kategori');
    assert(tblNames.includes('biaya'), 'schema.sql must have biaya');
    schemaDb.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis) VALUES ('m_s', 'KM-S', 'ak_s', '2026-12-02', 'keluar', 500, 'biaya')`
    ).run();
  });

  // Shared live DB environment for tests 2-6
  const sqlite = new DatabaseSync(':memory:');
  applyAllMigrations(sqlite);
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
  await seedShop(sqlite, hashPin, 'KM-KEU-A', 'Kedai A');
  await seedShop(sqlite, hashPin, 'KM-KEU-B', 'Kedai B');

  const loginA = await callWorker(worker, env, '/api/auth/login-pin', {
    body: { kode_warung: 'KM-KEU-A', peran: 'bos', pin: '1234' },
  });
  assert.strictEqual(loginA.status, 200);
  const tokA = loginA.json.token;

  const loginKasirA = await callWorker(worker, env, '/api/auth/login-pin', {
    body: { kode_warung: 'KM-KEU-A', peran: 'kasir', nama: 'Kasir KM-KEU-A', pin: '2222' },
  });
  assert.strictEqual(loginKasirA.status, 200);
  const tokKasirA = loginKasirA.json.token;

  const loginB = await callWorker(worker, env, '/api/auth/login-pin', {
    body: { kode_warung: 'KM-KEU-B', peran: 'bos', pin: '1234' },
  });
  assert.strictEqual(loginB.status, 200);
  const tokB = loginB.json.token;

  await runTest('2. Auth & default 7 categories + custom category save', async () => {
    // Non-BOS rejected
    const denyKasir = await callWorker(worker, env, '/api/biaya/kategori-list', {
      body: { kode_warung: 'KM-KEU-A' }, token: tokKasirA,
    });
    assert.strictEqual(denyKasir.status, 403);

    const denyReport = await callWorker(worker, env, '/api/laporan/laba-rugi', {
      body: { kode_warung: 'KM-KEU-A' }, token: tokKasirA,
    });
    assert.strictEqual(denyReport.status, 403);

    // Default 7 categories seeded
    const listRes = await callWorker(worker, env, '/api/biaya/kategori-list', {
      body: { kode_warung: 'KM-KEU-A' }, token: tokA,
    });
    assert.strictEqual(listRes.status, 200);
    const kodes = listRes.json.rows.map((r) => r.kode).sort();
    assert.deepStrictEqual(kodes, ['air', 'gaji', 'gas', 'lain', 'listrik', 'sewa', 'transport']);

    // BOS adds custom category
    const addRes = await callWorker(worker, env, '/api/biaya/kategori-save', {
      body: { kode_warung: 'KM-KEU-A', nama: 'Internet' }, token: tokA,
    });
    assert.strictEqual(addRes.status, 200);
    assert.strictEqual(addRes.json.row.kode, 'internet');
    assert.strictEqual(addRes.json.row.is_bawaan, 0);

    // Duplicate blocked
    const dupRes = await callWorker(worker, env, '/api/biaya/kategori-save', {
      body: { kode_warung: 'KM-KEU-A', nama: 'internet' }, token: tokA,
    });
    assert.strictEqual(dupRes.status, 409);
  });

  // Setup accounts with opening balances & verify expense creation/cancellation
  const akunListRes = await callWorker(worker, env, '/api/akun/list', {
    body: { kode_warung: 'KM-KEU-A' }, token: tokA,
  });
  const kasAkun = akunListRes.json.rows.find((a) => a.jenis === 'kas');
  const bankAkun = akunListRes.json.rows.find((a) => a.jenis === 'bank');
  assert(kasAkun && bankAkun);

  // Set opening balances: Kas = 100.00, Bank = 200.00
  await callWorker(worker, env, '/api/akun/save', {
    body: { kode_warung: 'KM-KEU-A', id: kasAkun.id, nama: kasAkun.nama, jenis: 'kas', saldo_awal: 100 }, token: tokA,
  });
  await callWorker(worker, env, '/api/akun/save', {
    body: { kode_warung: 'KM-KEU-A', id: bankAkun.id, nama: bankAkun.nama, jenis: 'bank', saldo_awal: 200 }, token: tokA,
  });

  let biayaListrikId = '';
  let biayaInternetId = '';

  await runTest('3. Create expense auto-creates outgoing akun_mutasi & updates account balance; cancel with reason cancels mutation', async () => {
    // Reject invalid amount
    const badAmt = await callWorker(worker, env, '/api/biaya/simpan', {
      body: { kode_warung: 'KM-KEU-A', tanggal: '2026-12-10', kategori_kode: 'listrik', akun_id: kasAkun.id, jumlah: 0 },
      token: tokA,
    });
    assert.strictEqual(badAmt.status, 400);

    // Save expense: Listrik 20.00 from Kas
    const save1 = await callWorker(worker, env, '/api/biaya/simpan', {
      body: { kode_warung: 'KM-KEU-A', tanggal: '2026-12-10', kategori_kode: 'listrik', akun_id: kasAkun.id, jumlah: 20, catatan: 'PLN Desember' },
      token: tokA,
    });
    assert.strictEqual(save1.status, 200);
    biayaListrikId = save1.json.row.id;

    // Save custom-category expense: Internet 15.00 from Bank
    const save2 = await callWorker(worker, env, '/api/biaya/simpan', {
      body: { kode_warung: 'KM-KEU-A', tanggal: '2026-12-10', kategori_kode: 'internet', akun_id: bankAkun.id, jumlah: 15, catatan: 'WiFi' },
      token: tokA,
    });
    assert.strictEqual(save2.status, 200);
    biayaInternetId = save2.json.row.id;

    // Verify mutation row created
    const mutRow = sqlite.prepare("SELECT arah, jumlah_sen, jenis, status FROM akun_mutasi WHERE ref_jenis='biaya' AND ref_id=?").get(biayaListrikId);
    assert(mutRow);
    assert.strictEqual(mutRow.arah, 'keluar');
    assert.strictEqual(mutRow.jumlah_sen, 2000);
    assert.strictEqual(mutRow.jenis, 'biaya');
    assert.strictEqual(mutRow.status, 'aktif');

    // Save a temp expense and cancel it
    const saveTmp = await callWorker(worker, env, '/api/biaya/simpan', {
      body: { kode_warung: 'KM-KEU-A', tanggal: '2026-12-10', kategori_kode: 'gas', akun_id: kasAkun.id, jumlah: 25, catatan: 'Salah input' },
      token: tokA,
    });
    assert.strictEqual(saveTmp.status, 200);
    const tmpId = saveTmp.json.row.id;

    // Cancel without reason -> 400
    const noReason = await callWorker(worker, env, '/api/biaya/batal', {
      body: { kode_warung: 'KM-KEU-A', id: tmpId, alasan: '' }, token: tokA,
    });
    assert.strictEqual(noReason.status, 400);

    // Cross-shop cancel -> 403
    const crossShop = await callWorker(worker, env, '/api/biaya/batal', {
      body: { kode_warung: 'KM-KEU-B', id: tmpId, alasan: 'Iseng' }, token: tokB,
    });
    assert.strictEqual(crossShop.status, 403);

    // Valid cancel
    const cancelOk = await callWorker(worker, env, '/api/biaya/batal', {
      body: { kode_warung: 'KM-KEU-A', id: tmpId, alasan: 'Salah catat nominal' }, token: tokA,
    });
    assert.strictEqual(cancelOk.status, 200);
    assert.strictEqual(cancelOk.json.row.status, 'batal');

    // Linked mutation must also be cancelled
    const mutTmp = sqlite.prepare("SELECT status, alasan_batal FROM akun_mutasi WHERE ref_jenis='biaya' AND ref_id=?").get(tmpId);
    assert.strictEqual(mutTmp.status, 'batal');
    assert(mutTmp.alasan_batal.includes('Salah catat nominal'));

    // Double cancel -> 409
    const dbl = await callWorker(worker, env, '/api/biaya/batal', {
      body: { kode_warung: 'KM-KEU-A', id: tmpId, alasan: 'Ulang' }, token: tokA,
    });
    assert.strictEqual(dbl.status, 409);

    // Kas balance should be 100 - 20 = 80 (cancelled gas 25 restored)
    const afterAkun = await callWorker(worker, env, '/api/akun/list', {
      body: { kode_warung: 'KM-KEU-A' }, token: tokA,
    });
    const kasAfter = afterAkun.json.rows.find((a) => a.id === kasAkun.id);
    assert.strictEqual(kasAfter.saldo_sen, 8000);
  });

  await runTest('4. Laba Rugi uses modal_snapshot, groups biaya per category, and EXCLUDES ingredient purchases', async () => {
    // Seed a menu with initial cost 5, then sell 2 portions at 20 each on 2026-12-10
    sqlite.prepare(
      'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
    ).run('mn_lr_1', 'KM-KEU-A', 'Nasi Ayam', 20, 5, 'Utama', 'Makanan', 20, '');
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, bayar, modal_snapshot, created_at, updated_at)
       VALUES ('ord_lr_1', 'KM-KEU-A', 'M1', 'Nasi Ayam', 'mn_lr_1', 2, 'selesai', 20, 40, 20, 0, 'Tunai', 5, '2026-12-10T05:00:00.000Z', '2026-12-10T05:00:00.000Z')`
    ).run();
    // Change menu modal AFTER sale -> P&L must STILL use snapshot 5!
    sqlite.prepare('UPDATE menus SET modal = 12 WHERE id = ?').run('mn_lr_1');

    // Add an outgoing sales mutation for Kas (+40 on 2026-12-10)
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id, status)
       VALUES ('m_sale_1', 'KM-KEU-A', ?, '2026-12-10', 'masuk', 4000, 'penjualan', 'order', 'ord_lr_1', 'aktif')`
    ).run(kasAkun.id);

    // Add a supplier cash purchase (-50 from Bank on 2026-12-10) — MUST NOT appear in P&L expenses!
    sqlite.prepare(
      `INSERT INTO suppliers (id, kedai, nama, aktif) VALUES ('sup_1', 'KM-KEU-A', 'Toko Beras', 1)`
    ).run();
    sqlite.prepare(
      `INSERT INTO pembelian (id, kedai, nomor, supplier_id, supplier_nama, tanggal, total_sen, status, cara_bayar, dibayar_sen, sisa_sen, status_bayar, akun_id)
       VALUES ('pb_1', 'KM-KEU-A', 'PB-001', 'sup_1', 'Toko Beras', '2026-12-10', 5000, 'aktif', 'lunas', 5000, 0, 'lunas', ?)`
    ).run(bankAkun.id);
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id, status)
       VALUES ('m_pb_1', 'KM-KEU-A', ?, '2026-12-10', 'keluar', 5000, 'pembelian_lunas', 'pembelian', 'pb_1', 'aktif')`
    ).run(bankAkun.id);

    const lr = await callWorker(worker, env, '/api/laporan/laba-rugi', {
      body: { kode_warung: 'KM-KEU-A', dari: '2026-12-10', sampai: '2026-12-10' },
      token: tokA,
    });
    assert.strictEqual(lr.status, 200);
    // Penjualan = 40, Modal = 2 * 5 = 10 (snapshot!), Laba kotor = 30
    assert.strictEqual(lr.json.penjualan_sen, 4000);
    assert.strictEqual(lr.json.modal_sen, 1000);
    assert.strictEqual(lr.json.laba_kotor_sen, 3000);
    // Biaya = Listrik 20 + Internet 15 = 35 (cancelled Gas 25 & supplier purchase 50 EXCLUDED!)
    assert.strictEqual(lr.json.total_biaya_sen, 3500);
    assert.strictEqual(lr.json.laba_bersih_sen, -500); // 30 - 35 = -5
    assert.strictEqual(lr.json.pembelian_bahan_dikecualikan, true);
    const byKat = Object.fromEntries(lr.json.biaya_per_kategori.map((k) => [k.kode, k.total_sen]));
    assert.deepStrictEqual(byKat, { listrik: 2000, internet: 1500 });
  });

  await runTest('5. Arus Kas excludes transfers from inflow/outflow, includes supplier payments & expenses, and reconciles balances', async () => {
    // Transfer 30.00 from Kas to Bank on 2026-12-10
    const trfRes = await callWorker(worker, env, '/api/akun/transfer', {
      body: { kode_warung: 'KM-KEU-A', dari_akun_id: kasAkun.id, ke_akun_id: bankAkun.id, tanggal: '2026-12-10', jumlah: 30, catatan: 'Setor bank' },
      token: tokA,
    });
    assert.strictEqual(trfRes.status, 200);

    // Supplier debt payment (-10 from Kas on 2026-12-10)
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id, status)
       VALUES ('m_pbb_1', 'KM-KEU-A', ?, '2026-12-10', 'keluar', 1000, 'pembelian_bayar', 'pembelian_bayar', 'pbb_1', 'aktif')`
    ).run(kasAkun.id);

    const ak = await callWorker(worker, env, '/api/laporan/arus-kas', {
      body: { kode_warung: 'KM-KEU-A', dari: '2026-12-10', sampai: '2026-12-10' },
      token: tokA,
    });
    assert.strictEqual(ak.status, 200);
    assert.strictEqual(ak.json.transfer_dikecualikan, true);

    const kasCF = ak.json.per_akun.find((a) => a.akun_id === kasAkun.id);
    const bankCF = ak.json.per_akun.find((a) => a.akun_id === bankAkun.id);

    // Kas: awal 100, masuk 40 (penjualan), keluar 30 (biaya listrik 20 + bayar hutang 10), transfer_keluar 30, akhir = 100 + 40 - 30 - 30 = 80
    assert.strictEqual(kasCF.saldo_awal_sen, 10000);
    assert.strictEqual(kasCF.uang_masuk_sen, 4000);
    assert.strictEqual(kasCF.uang_keluar_sen, 3000);
    assert.strictEqual(kasCF.keluar_supplier_sen, 1000);
    assert.strictEqual(kasCF.keluar_biaya_sen, 2000);
    assert.strictEqual(kasCF.transfer_keluar_sen, 3000);
    assert.strictEqual(kasCF.saldo_akhir_sen, 8000);

    // Bank: awal 200, masuk 0, keluar 65 (pembelian lunas 50 + biaya internet 15), transfer_masuk 30, akhir = 200 - 65 + 30 = 165
    assert.strictEqual(bankCF.saldo_awal_sen, 20000);
    assert.strictEqual(bankCF.uang_masuk_sen, 0);
    assert.strictEqual(bankCF.uang_keluar_sen, 6500);
    assert.strictEqual(bankCF.keluar_supplier_sen, 5000);
    assert.strictEqual(bankCF.keluar_biaya_sen, 1500);
    assert.strictEqual(bankCF.transfer_masuk_sen, 3000);
    assert.strictEqual(bankCF.saldo_akhir_sen, 16500);

    // Consolidated totals: awal 300, masuk 40, keluar 95 (supplier 60 + biaya 35), akhir 245 (transfers excluded and cancel to 0!)
    assert.strictEqual(ak.json.summary.saldo_awal_sen, 30000);
    assert.strictEqual(ak.json.summary.uang_masuk_sen, 4000);
    assert.strictEqual(ak.json.summary.uang_keluar_sen, 9500);
    assert.strictEqual(ak.json.summary.keluar_supplier_sen, 6000);
    assert.strictEqual(ak.json.summary.keluar_biaya_sen, 3500);
    assert.strictEqual(ak.json.summary.saldo_akhir_sen, 24500);
  });

  await runTest('6. UI, WA/copy teksLaporan(), and complete ms/id/en i18n parity', async () => {
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    // Old 4 fixed inputs replaced
    assert(!bosHtml.includes('id="biayaGaji"'), 'old biayaGaji input must be removed');
    assert(!bosHtml.includes('id="biayaListrik"'), 'old biayaListrik input must be removed');
    assert(!bosHtml.includes('id="biayaSewa"'), 'old biayaSewa input must be removed');
    assert(!bosHtml.includes('id="biayaLain"'), 'old biayaLain input must be removed');
    // New UI elements present
    assert(bosHtml.includes('id="btnTambahBiaya"'));
    assert(bosHtml.includes('id="modalBiayaBos"'));
    assert(bosHtml.includes('id="modalKategoriBiayaBos"'));
    assert(bosHtml.includes('id="modalBatalBiayaBos"'));
    assert(bosHtml.includes('id="laporanKeuanganCard"'));
    assert(bosHtml.includes('id="laporanLabaRugiBody"'));
    assert(bosHtml.includes('id="laporanArusKasBody"'));
    assert(bosHtml.includes('value="biaya"'));

    // Check teksLaporan uses new server laporanLabaRugiBos & laporanArusKasBos
    const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    assert(bosJs.includes('let lr = laporanLabaRugiBos;'));
    assert(bosJs.includes('let ak = laporanArusKasBos;'));
    assert(bosJs.includes('lr.biaya_per_kategori'));
    assert(bosJs.includes('s.keluar_supplier'));
    assert(bosJs.includes('s.keluar_biaya'));

    // Check bahasa-core.js + lang-*.js have all new keys in ms, id, en
    const bahasaCode = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    const sandbox = {
      window: {},
      localStorage: { getItem: () => 'id', setItem: () => {} },
      document: { querySelectorAll: () => [], getElementById: () => null, addEventListener: () => {}, readyState: 'loading' },
    };
    vm.runInNewContext(bahasaCode, sandbox);
    const requiredKeys = [
      'akun_mutasi_jenis_biaya',
      'biaya_tambah_btn',
      'biaya_tambah_kat_btn',
      'biaya_modal_judul',
      'biaya_kat_gaji',
      'biaya_kat_sewa',
      'biaya_kat_listrik',
      'biaya_kat_air',
      'biaya_kat_gas',
      'biaya_kat_transport',
      'biaya_kat_lain',
      'biaya_batal_judul',
      'lap_keu_judul',
      'lap_lr_tab',
      'lap_ak_tab',
      'lap_lr_penjualan',
      'lap_lr_modal',
      'lap_lr_laba_kotor',
      'lap_lr_total_biaya',
      'lap_lr_laba_bersih',
      'lap_lr_nota_bahan',
      'lap_ak_saldo_awal',
      'lap_ak_masuk',
      'lap_ak_keluar',
      'lap_ak_keluar_supplier',
      'lap_ak_keluar_biaya',
      'lap_ak_saldo_akhir',
      'lap_ak_nota_trf',
      'lap_wa_lr',
      'lap_wa_ak',
    ];
    for (const lang of ['ms', 'id', 'en']) {
      sandbox.localStorage.getItem = () => lang;
      for (const k of requiredKeys) {
        const val = sandbox.window.T(k);
        assert(val && val !== k, `Missing i18n key "${k}" for lang "${lang}"`);
      }
    }
  });

  console.log(`PAKET4_BIAYA_LAPORAN_PASSED (${passed.length}/6 tests)`);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
