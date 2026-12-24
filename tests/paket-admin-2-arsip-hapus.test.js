'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const ADMIN_PASS = 'test-admin-password-a2';

function createRealD1(sqlite, opts = {}) {
  const normalizeParam = (v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  };
  const toPlainRow = (row) => (row && typeof row === 'object' ? { ...row } : null);

  return {
    _sqlite: sqlite,
    prepare(sql) {
      const makeBound = (args) => {
        const params = args.map(normalizeParam);
        return {
          _sql: sql,
          _execSync() {
            if (typeof opts.beforeExec === 'function') opts.beforeExec(sql, params);
            const stmt = sqlite.prepare(sql);
            if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
              return { results: stmt.all(...params).map(toPlainRow), success: true, meta: { changes: 0 } };
            }
            const info = stmt.run(...params);
            return {
              results: [],
              success: true,
              meta: { changes: Number(info && info.changes) || 0, last_row_id: Number(info && info.lastInsertRowid) || 0 },
            };
          },
          async all() {
            const stmt = sqlite.prepare(sql);
            return { results: stmt.all(...params).map(toPlainRow), success: true, meta: { changes: 0 } };
          },
          async first() {
            const stmt = sqlite.prepare(sql);
            return toPlainRow(stmt.get(...params));
          },
          async run() {
            const stmt = sqlite.prepare(sql);
            const info = stmt.run(...params);
            return { success: true, meta: { changes: Number(info && info.changes) || 0, last_row_id: Number(info && info.lastInsertRowid) || 0 } };
          },
        };
      };
      return {
        bind: (...args) => makeBound(args),
        all: () => makeBound([]).all(),
        first: () => makeBound([]).first(),
        run: () => makeBound([]).run(),
      };
    },
    async batch(stmts) {
      const list = Array.isArray(stmts) ? stmts : [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out = [];
        for (const s of list) out.push(s._execSync());
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
  };
}

function createKv() {
  const map = new Map();
  return {
    async get(k, t) {
      if (!map.has(k)) return null;
      const v = map.get(k);
      return t === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
  };
}

function makeEnv(sqlite, dbOpts = {}) {
  const kv = createKv();
  return {
    DB: createRealD1(sqlite, dbOpts),
    KV: kv,
    ADMIN_KV: kv,
    ADMIN_PASSWORD: ADMIN_PASS,
    ALLOWED_ORIGINS: '*',
  };
}

async function reqJson(worker, env, method, urlPath, body, headers = {}) {
  const req = new Request('http://localhost:3000' + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data };
}

function seedShopBase(sqlite, { kode, nama, exp = '2099-12-31', aktif = 1, tier = 'RM 29' }) {
  const now = '2026-12-20T08:00:00.000Z';
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, kode.toLowerCase() + '@test.local', 'pin_hash', aktif, exp, tier, 'bulanan', now, now);
  sqlite.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, no_wa, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('pg_' + kode, kode, nama, '08123456789', now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_neg_' + kode, 'negara_' + kode, JSON.stringify({ negara: 'MY' }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_mu_' + kode, 'mata_uang_' + kode, JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_tz_' + kode, 'tz_' + kode, JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_add_' + kode, 'addons_' + kode, JSON.stringify({ grow: true }), now, now);
  sqlite.prepare(
    'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('dap_' + kode, kode, 'Dapur Utama', now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, cara_stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('men_' + kode, kode, 'Nasi Goreng', 10, 5, 'Dapur Utama', 'porsi', now, now);
  sqlite.prepare(
    'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('mej_' + kode, kode, 'Meja 1', now, now);
  sqlite.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('stf_' + kode, kode, 'Kasir Satu', 'Kasir', 'hash_pin', '', now, now);
  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ord_' + kode, kode, 'Meja 1', 'Nasi Goreng', 'men_' + kode, 1, 'lunas', '10', '10', now, now);
  sqlite.prepare(
    'INSERT INTO bahan (id, kedai, nama, satuan, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run('bhn_' + kode, kode, 'Beras', 'kg', 10, now, now);
  sqlite.prepare(
    'INSERT INTO suppliers (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('sup_' + kode, kode, 'Supplier Beras', now, now);
  sqlite.prepare(
    'INSERT INTO akun_uang (id, kedai, nama, jenis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('aku_' + kode, kode, 'Kas Tunai', 'kas', now, now);
  sqlite.prepare(
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('log_init_' + kode, kode, 'ADMIN_TAMBAH_DURASI', JSON.stringify({ admin: 'Admin', alasan: 'Catatan awal', nama_warung: nama, waktu: now }), 'Admin', '2026-01-01', exp, now, now);
}

function addPayment(sqlite, { table, id, kode, status, metaExtra = {}, bulan = '2026-12' }) {
  const now = bulan + '-20T09:00:00.000Z';
  if (table === 'perpanjang_requests') {
    sqlite.prepare(
      'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, kode, kode.toLowerCase() + '@test.local', 'RM 29 Bulanan', 30, status, bulan + '-20', now, now);
    sqlite.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('meta_' + id, 'pay_meta_perpanjang_' + id, JSON.stringify({ status, harga_paket: 29, jumlah_dibayar: 29, mata_uang: 'MYR', diproses_pada: now, ...metaExtra }), now, now);
  } else {
    sqlite.prepare(
      'INSERT INTO addon_requests (id, kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, kode, kode.toLowerCase() + '@test.local', 'kasir', 'Kasir +1 (RM 15)', 1, 2, status, bulan + '-20', now, now);
    sqlite.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('meta_' + id, 'pay_meta_addon_' + id, JSON.stringify({ status, harga_paket: 15, jumlah_dibayar: 15, mata_uang: 'MYR', diproses_pada: now, ...metaExtra }), now, now);
  }
}

async function run() {
  const schemaSql = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  let passed = 0;

  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // 1. Auth guard
  await test('1. Endpoint arsip, pulihkan, dan hapus permanen wajib autentikasi admin', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(schemaSql);
    const env = makeEnv(sqlite);
    for (const p of ['/api/admin/store/archive', '/api/admin/store/restore', '/api/admin/store/delete']) {
      const r = await reqJson(worker, env, 'POST', p, { kode: 'KM-TES-01' });
      assert.equal(r.status, 401, p + ' harus mengembalikan 401 tanpa login admin');
    }
  });

  // 2. Arsip & Pulihkan (lisensi, penjualan, dan riwayat pembayaran tetap utuh)
  await test('2. Arsipkan menyembunyikan toko dari daftar utama & Total Toko Aktif, lisensi & penjualan tetap utuh, Pulihkan mengembalikan', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(schemaSql);
    const env = makeEnv(sqlite);
    seedShopBase(sqlite, { kode: 'KM-ARC-01', nama: 'Warung Arsip', exp: '2099-12-31' });
    addPayment(sqlite, { table: 'perpanjang_requests', id: 'rp_arc1', kode: 'KM-ARC-01', status: 'Aktif' });
    seedShopBase(sqlite, { kode: 'KM-KEEP-01', nama: 'Warung Aktif', exp: '2099-12-31' });

    const login = await reqJson(worker, env, 'POST', '/api/admin/session', { password: ADMIN_PASS });
    assert.equal(login.status, 200);
    const hdr = { Authorization: 'Bearer ' + login.data.token };

    const ovBefore = await reqJson(worker, env, 'GET', '/api/admin/overview?bulan=2026-12', null, hdr);
    assert.equal(ovBefore.data.summary.totalTokoAktif, 2);
    assert.equal(ovBefore.data.summary.totalTokoTerarsip, 0);
    assert.equal(ovBefore.data.summary.pemasukanBulanIniMYR, 29);

    // Arsipkan
    const arch = await reqJson(worker, env, 'POST', '/api/admin/store/archive', { kode: 'KM-ARC-01' }, hdr);
    assert.equal(arch.status, 200);
    assert.equal(arch.data.archived, true);

    const ovAfter = await reqJson(worker, env, 'GET', '/api/admin/overview?bulan=2026-12', null, hdr);
    assert.equal(ovAfter.data.summary.totalTokoAktif, 1);
    assert.equal(ovAfter.data.summary.totalTokoTerarsip, 1);
    assert.equal(ovAfter.data.stores.some((s) => s.kode_warung === 'KM-ARC-01'), false);
    assert.equal(ovAfter.data.archived_stores.some((s) => s.kode_warung === 'KM-ARC-01'), true);
    // Data pemasukan & riwayat pembayaran tetap utuh
    assert.equal(ovAfter.data.summary.pemasukanBulanIniMYR, 29);
    // Lisensi tidak diubah, toko tetap aktif untuk jualan
    const licRow = sqlite.prepare('SELECT aktif, sampai_tanggal FROM licenses WHERE kode_warung = ?').get('KM-ARC-01');
    assert.equal(licRow.aktif, 1);
    assert.equal(licRow.sampai_tanggal, '2099-12-31');
    const licChk = await reqJson(worker, env, 'POST', '/api/license/check', { kode_warung: 'KM-ARC-01' });
    assert.equal(licChk.status, 200);
    assert.equal(Boolean(licChk.data.lisensi && licChk.data.lisensi.aktif), true);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM orders WHERE kedai = ?').get('KM-ARC-01').c, 1);

    // Pulihkan
    const resRestore = await reqJson(worker, env, 'POST', '/api/admin/store/restore', { kode: 'KM-ARC-01' }, hdr);
    assert.equal(resRestore.status, 200);
    assert.equal(resRestore.data.archived, false);

    const ovRestored = await reqJson(worker, env, 'GET', '/api/admin/overview?bulan=2026-12', null, hdr);
    assert.equal(ovRestored.data.summary.totalTokoAktif, 2);
    assert.equal(ovRestored.data.summary.totalTokoTerarsip, 0);
    assert.equal(ovRestored.data.stores.some((s) => s.kode_warung === 'KM-ARC-01'), true);

    const logs = await reqJson(worker, env, 'GET', '/api/admin/payment/logs?kode=KM-ARC-01', null, hdr);
    assert.ok(logs.data.rows.some((r) => r.aksi === 'ADMIN_ARSIP_TOKO'));
    assert.ok(logs.data.rows.some((r) => r.aksi === 'ADMIN_PULIHKAN_TOKO'));
  });

  // 3. Toko pernah bayar (perpanjang / add-on / log BAYAR_SETUJU) TIDAK bisa dihapus permanen
  await test('3. Toko yang pernah punya pembayaran terverifikasi (perpanjang, add-on, atau log BAYAR_SETUJU) ditolak 409', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(schemaSql);
    const env = makeEnv(sqlite);
    seedShopBase(sqlite, { kode: 'KM-PAID-P', nama: 'Warung Bayar Perpanjang' });
    addPayment(sqlite, { table: 'perpanjang_requests', id: 'rp_ok', kode: 'KM-PAID-P', status: 'Aktif' });

    seedShopBase(sqlite, { kode: 'KM-PAID-A', nama: 'Warung Bayar Addon' });
    addPayment(sqlite, { table: 'addon_requests', id: 'ra_ok', kode: 'KM-PAID-A', status: 'Aktif' });

    seedShopBase(sqlite, { kode: 'KM-PAID-L', nama: 'Warung Log Setuju' });
    sqlite.prepare(
      'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('log_setuju_1', 'KM-PAID-L', 'BAYAR_SETUJU', '{}', 'Admin', 'Menunggu Verifikasi', 'Aktif', '2026-12-20T10:00:00.000Z', '2026-12-20T10:00:00.000Z');

    const login = await reqJson(worker, env, 'POST', '/api/admin/session', { password: ADMIN_PASS });
    const hdr = { Authorization: 'Bearer ' + login.data.token };

    const ov = await reqJson(worker, env, 'GET', '/api/admin/overview', null, hdr);
    for (const k of ['KM-PAID-P', 'KM-PAID-A', 'KM-PAID-L']) {
      const s = ov.data.stores.find((x) => x.kode_warung === k);
      assert.equal(s.has_verified_payment, true, k + ' wajib has_verified_payment=true');
      assert.equal(s.can_delete_permanently, false, k + ' wajib can_delete_permanently=false');
      const del = await reqJson(worker, env, 'POST', '/api/admin/store/delete', { kode: k, confirm_nama: s.nama_warung }, hdr);
      assert.equal(del.status, 409, k + ' wajib ditolak 409');
      assert.equal(del.data.code, 'HAS_VERIFIED_PAYMENT');
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM licenses WHERE kode_warung = ?').get(k).c, 1);
    }
  });

  // 4. Toko tes belum pernah bayar terverifikasi bisa dihapus bersih, log tetap ada + entri baru, toko lain tidak tersentuh
  await test('4. Toko tes bisa dihapus permanen bersih setelah konfirmasi nama persis, log tetap ada & tercatat entri hapus baru', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(schemaSql);
    const env = makeEnv(sqlite);
    seedShopBase(sqlite, { kode: 'KM-TES-DEL', nama: 'Kedai Uji Coba' });
    addPayment(sqlite, { table: 'perpanjang_requests', id: 'rp_unverif', kode: 'KM-TES-DEL', status: 'Menunggu Verifikasi' });
    addPayment(sqlite, { table: 'addon_requests', id: 'ra_unverif', kode: 'KM-TES-DEL', status: 'Ditolak' });
    seedShopBase(sqlite, { kode: 'KM-NEIGHBOR', nama: 'Warung Tetangga' });

    const login = await reqJson(worker, env, 'POST', '/api/admin/session', { password: ADMIN_PASS });
    const hdr = { Authorization: 'Bearer ' + login.data.token };

    const ov = await reqJson(worker, env, 'GET', '/api/admin/overview', null, hdr);
    const tes = ov.data.stores.find((s) => s.kode_warung === 'KM-TES-DEL');
    assert.equal(tes.has_verified_payment, false);
    assert.equal(tes.can_delete_permanently, true);

    // Nama salah -> 400 & data tidak terhapus
    const badConfirm = await reqJson(worker, env, 'POST', '/api/admin/store/delete', { kode: 'KM-TES-DEL', confirm_nama: 'Salah Nama' }, hdr);
    assert.equal(badConfirm.status, 400);
    assert.equal(badConfirm.data.code, 'CONFIRM_NAME_MISMATCH');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM licenses WHERE kode_warung = ?').get('KM-TES-DEL').c, 1);

    // Nama persis -> 200 & terhapus bersih
    const okDel = await reqJson(worker, env, 'POST', '/api/admin/store/delete', { kode: 'KM-TES-DEL', confirm_nama: 'Kedai Uji Coba', alasan: 'Toko tes selesai' }, hdr);
    assert.equal(okDel.status, 200);
    assert.equal(okDel.data.ok, true);

    for (const tbl of ['orders', 'menus', 'mejas', 'stafs', 'dapurs', 'pengaturan', 'bahan', 'suppliers', 'akun_uang']) {
      assert.equal(sqlite.prepare(`SELECT COUNT(*) AS c FROM ${tbl} WHERE kedai = ?`).get('KM-TES-DEL').c, 0, tbl + ' wajib kosong');
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM licenses WHERE kode_warung = ?').get('KM-TES-DEL').c, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM perpanjang_requests WHERE kode_warung = ?').get('KM-TES-DEL').c, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM addon_requests WHERE kode_warung = ?').get('KM-TES-DEL').c, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM settings WHERE "key" IN (?, ?, ?, ?, ?, ?)').get(
      'negara_KM-TES-DEL', 'mata_uang_KM-TES-DEL', 'tz_KM-TES-DEL', 'addons_KM-TES-DEL', 'pay_meta_perpanjang_rp_unverif', 'pay_meta_addon_ra_unverif'
    ).c, 0);

    // Toko tetangga 100% aman
    for (const tbl of ['orders', 'menus', 'mejas', 'stafs', 'pengaturan']) {
      assert.equal(sqlite.prepare(`SELECT COUNT(*) AS c FROM ${tbl} WHERE kedai = ?`).get('KM-NEIGHBOR').c, 1, 'Tetangga ' + tbl + ' tidak boleh terhapus');
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM licenses WHERE kode_warung = ?').get('KM-NEIGHBOR').c, 1);

    // Log aktivitas admin tetap ada + entri ADMIN_HAPUS_TOKO baru tercatat dengan nama toko
    const logsAfter = sqlite.prepare('SELECT * FROM logs WHERE kedai = ?').all('KM-TES-DEL');
    assert.equal(logsAfter.length, 2, 'Log lama dan log hapus baru wajib tetap ada');
    assert.ok(logsAfter.some((l) => l.aksi === 'ADMIN_TAMBAH_DURASI'));
    const delLog = logsAfter.find((l) => l.aksi === 'ADMIN_HAPUS_TOKO');
    assert.ok(delLog, 'Log ADMIN_HAPUS_TOKO wajib ada');
    assert.ok(delLog.detail.includes('Kedai Uji Coba'), 'Log hapus wajib menyimpan nama toko');

    const apiLogs = await reqJson(worker, env, 'GET', '/api/admin/payment/logs?kode=KM-TES-DEL', null, hdr);
    const apiDelLog = apiLogs.data.rows.find((r) => r.aksi === 'ADMIN_HAPUS_TOKO');
    assert.ok(apiDelLog);
    assert.equal(apiDelLog.nama_warung, 'Kedai Uji Coba');
  });

  // 5. Atomicity rollback jika salah satu statement di batch gagal
  await test('5. Penghapusan bersifat atomik: gagal di tengah batch me-rollback seluruh data (tidak ada sisa yatim)', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(schemaSql);
    seedShopBase(sqlite, { kode: 'KM-ATOMIC', nama: 'Warung Atomik' });
    const envOk = makeEnv(sqlite);
    const login = await reqJson(worker, envOk, 'POST', '/api/admin/session', { password: ADMIN_PASS });
    const hdr = { Authorization: 'Bearer ' + login.data.token };

    const envFail = {
      ...envOk,
      DB: makeEnv(sqlite, {
        beforeExec(sql) {
          if (/INSERT INTO logs/i.test(sql)) {
            throw new Error('SIMULATED_LOG_INSERT_FAILURE');
          }
        },
      }).DB,
    };
    const resFail = await reqJson(worker, envFail, 'POST', '/api/admin/store/delete', { kode: 'KM-ATOMIC', confirm_nama: 'Warung Atomik' }, hdr);
    assert.equal(resFail.status, 500);
    // Semua tabel tetap utuh karena ROLLBACK
    for (const tbl of ['orders', 'menus', 'mejas', 'stafs', 'pengaturan']) {
      assert.equal(sqlite.prepare(`SELECT COUNT(*) AS c FROM ${tbl} WHERE kedai = ?`).get('KM-ATOMIC').c, 1, tbl + ' wajib utuh sesudah rollback');
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM licenses WHERE kode_warung = ?').get('KM-ATOMIC').c, 1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM logs WHERE kedai = ? AND aksi = ?').get('KM-ATOMIC', 'ADMIN_HAPUS_TOKO').c, 0);
  });

  // 6. Kontrak UI admin_perpanjang.html
  await test('6. UI admin_perpanjang.html: toko pernah bayar tanpa tombol hapus, toko tes ada Arsipkan & Hapus Permanen + konfirmasi nama persis', async () => {
    const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
    const scriptMatch = adminHtml.match(/<script src="license\.js(?:\?v=[\d.]+)?"><\/script>\s*<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
    assert.ok(scriptMatch);
    assert.ok(adminHtml.includes('id="panelTokoTerarsip"'));
    assert.ok(adminHtml.includes('id="modalHapusTokoAdmin"'));
    assert.ok(adminHtml.includes('id="hapusConfirmNamaInput"'));
    assert.ok(adminHtml.includes('id="btnKonfirmasiHapusToko"'));

    const els = {
      listLisensi: { innerHTML: '', addEventListener() {} },
      listTokoTerarsip: { innerHTML: '', addEventListener() {} },
      storeCountChip: { textContent: '' },
      countTokoTerarsip: { textContent: '' },
      storeSearchInput: { value: '' },
      hapusConfirmNamaInput: { value: '' },
      btnKonfirmasiHapusToko: { disabled: true, textContent: 'Hapus Permanen' },
    };
    const ctx = {
      window: {},
      document: {
        getElementById: (id) => els[id] || { textContent: '', innerHTML: '', value: '', style: {}, addEventListener() {} },
        querySelectorAll: () => [],
        body: { classList: { toggle() {} } },
      },
      fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
      Number, String, Math, JSON, Date, Array, Promise, encodeURIComponent, setTimeout: () => {}, clearTimeout: () => {},
    };
    vm.runInNewContext(scriptMatch[1], ctx);

    ctx.lastOverviewStores = [
      { kode_warung: 'KM-PAID', nama_warung: 'Warung Bayar', aktif: true, aktif_efektif: true, tier: 'RM 59', periode: 'bulanan', sampai_tanggal: '2099-12-31', has_verified_payment: true, can_delete_permanently: false },
      { kode_warung: 'KM-TEST', nama_warung: 'Warung Tes', aktif: true, aktif_efektif: true, tier: 'RM 29', periode: 'bulanan', sampai_tanggal: '2099-12-31', has_verified_payment: false, can_delete_permanently: true },
    ];
    ctx.lastArchivedStores = [
      { kode_warung: 'KM-OLD', nama_warung: 'Warung Lama', aktif: true, aktif_efektif: true, tier: 'RM 29', periode: 'bulanan', sampai_tanggal: '2099-12-31', archived: true, archived_at: '2026-12-20T00:00:00.000Z', has_verified_payment: true, can_delete_permanently: false },
    ];
    ctx.renderDaftarToko();
    ctx.renderTokoTerarsip();

    assert.ok(els.listLisensi.innerHTML.includes('Arsipkan'));
    // Toko bayar tidak punya tombol hapus permanen
    assert.ok(!els.listLisensi.innerHTML.includes('data-delete-store="KM-PAID"'));
    // Toko tes punya tombol hapus permanen
    assert.ok(els.listLisensi.innerHTML.includes('data-delete-store="KM-TEST"'));
    // Toko terarsip punya tombol Pulihkan dan tidak punya tombol hapus bila pernah bayar
    assert.ok(els.listTokoTerarsip.innerHTML.includes('Pulihkan'));
    assert.ok(!els.listTokoTerarsip.innerHTML.includes('data-delete-store="KM-OLD"'));

    // Konfirmasi ketik nama persis
    ctx.bukaModalHapusToko('KM-TEST', 'Warung Tes');
    assert.equal(els.btnKonfirmasiHapusToko.disabled, true);
    els.hapusConfirmNamaInput.value = 'warung tes';
    ctx.cekNamaKonfirmasiHapus();
    assert.equal(els.btnKonfirmasiHapusToko.disabled, true, 'Huruf besar/kecil berbeda harus tetap disabled');
    els.hapusConfirmNamaInput.value = 'Warung Tes';
    ctx.cekNamaKonfirmasiHapus();
    assert.equal(els.btnKonfirmasiHapusToko.disabled, false, 'Nama persis harus mengaktifkan tombol');
  });

  console.log(`\nHASIL paket-admin-2-arsip-hapus: ${passed}/6 lulus`);
}

run().catch((err) => {
  console.error('GAGAL paket-admin-2-arsip-hapus:', err);
  process.exit(1);
});
