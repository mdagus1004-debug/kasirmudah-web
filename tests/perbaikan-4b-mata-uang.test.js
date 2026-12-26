const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function loadFile(rel) {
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

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadFile('schema.sql'));
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password-4b',
      APP_SECRET: 'test-app-secret-4b',
      ALLOWED_ORIGINS: 'https://test.local',
    },
  };
}

async function reqJson(worker, env, method, urlPath, { body, token, adminToken } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  if (adminToken) headers['X-Admin-Token'] = adminToken;
  const res = await worker.fetch(
    new Request('https://test.local' + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} }
  );
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data, text };
}

function seedLicense(sqlite, kode, { nama = 'Warung Uji', pin = '1234', negara = null } = {}) {
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
     VALUES (?, ?, ?, 'owner@test.local', ?, 1, '2099-12-31', 'RM 59', 'bulanan', ?, ?)`
  ).run('lic_' + kode, kode, nama, pin, now, now);
  if (negara) {
    sqlite.prepare(
      `INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
    ).run('set_neg_' + kode, 'negara_' + kode, JSON.stringify({ negara }), now, now);
  }
}

let tokSeq = 1;
async function loginBos(worker, env, kode) {
  const tok = 'tok_' + kode + '_bos_' + (tokSeq++);
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran: 'bos', nama: 'Bos Uji', expiresAt: Date.now() + 3600000 })
  );
  return tok;
}

async function loginAdmin(worker, env) {
  const res = await reqJson(worker, env, 'POST', '/api/admin/login', {
    body: { password: env.ADMIN_PASSWORD },
  });
  assert.strictEqual(res.status, 200, 'Login admin gagal: ' + JSON.stringify(res.data));
  return res.data.token;
}

function getSettingJson(sqlite, key) {
  const row = sqlite.prepare('SELECT value FROM settings WHERE "key" = ? LIMIT 1').get(key);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch (_) { return row.value; }
}

async function main() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const einvoiceMod = await import(pathToFileURL(path.join(ROOT, 'worker/einvoice.mjs')).href);
  const keuanganMod = await import(pathToFileURL(path.join(ROOT, 'worker/keuangan.mjs')).href);

  // TES 1: Warung tanpa data keuangan boleh ganti mata uang bebas
  {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'EMPTY1');
    const tok = await loginBos(worker, env, 'EMPTY1');

    const r1 = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'EMPTY1', keyPrefix: 'mata_uang', data: { simbol: 'RM', sen: '2' } },
    });
    assert.strictEqual(r1.status, 409);
    assert.strictEqual(r1.data.code, 'MATA_UANG_LOCKED');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_EMPTY1'), null);

    const r2 = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'EMPTY1', keyPrefix: 'mata_uang', data: { simbol: 'Rp', sen: '0' } },
    });
    assert.strictEqual(r2.status, 409);
    assert.strictEqual(r2.data.code, 'MATA_UANG_LOCKED');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_EMPTY1'), null);

    const r3 = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'EMPTY1', keyPrefix: 'mata_uang', data: { simbol: 'S$', sen: '2' } },
    });
    assert.strictEqual(r3.status, 409);
    assert.strictEqual(r3.data.code, 'MATA_UANG_LOCKED');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_EMPTY1'), null);

    console.log('PASS TES 1: warung tanpa data keuangan juga ditolak 409 MATA_UANG_LOCKED saat ubah mata uang');
  }

  // TES 2: Warung dengan data keuangan -> 409, settings tidak berubah; simpan ulang mata uang sama persis tetap boleh
  {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'LOCK1');
    const now = new Date().toISOString();
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('mu1', 'mata_uang_LOCK1', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    // Order batal pun dianggap data keuangan agar riwayat nominal historis tidak terlabeli ulang
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, mata_uang, created_at, updated_at)
       VALUES ('ord_batal_1', 'LOCK1', '1', 'Nasi Lemak', 1, 'batal', '10', '10', 'MYR', ?, ?)`
    ).run(now, now);
    const tok = await loginBos(worker, env, 'LOCK1');

    const blocked = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'LOCK1', keyPrefix: 'mata_uang', data: { simbol: 'Rp', sen: '0' } },
    });
    assert.strictEqual(blocked.status, 409);
    assert.strictEqual(blocked.data.code, 'MATA_UANG_LOCKED');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_LOCK1'), { simbol: 'RM', sen: '2' });

    const sameExact = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'LOCK1', keyPrefix: 'mata_uang', data: { simbol: 'RM', sen: '2' } },
    });
    assert.strictEqual(sameExact.status, 409);
    assert.strictEqual(sameExact.data.code, 'MATA_UANG_LOCKED');

    const sameAlias = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'LOCK1', keyPrefix: 'mata_uang', data: { simbol: 'MYR', sen: '2' } },
    });
    assert.strictEqual(sameAlias.status, 409);
    assert.strictEqual(sameAlias.data.code, 'MATA_UANG_LOCKED');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_LOCK1'), { simbol: 'RM', sen: '2' });

    console.log('PASS TES 2: warung berdata keuangan terkunci 409 MATA_UANG_LOCKED');
  }

  // TES 3: Ganti negara beda mata uang ditolak UTUH (negara, mata_uang, tz, pajak, payment_gateway_config tidak berubah)
  {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'NEG1', { negara: 'MY' });
    const now = new Date().toISOString();
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('mu_n1', 'mata_uang_NEG1', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('tz_n1', 'tz_NEG1', JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('pj_n1', 'pajak_NEG1', JSON.stringify({ mode: 'ms', pajakPersen: 6 }), now, now);
    sqlite.prepare(
      `INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at)
       VALUES ('gw_n1', 'NEG1', 1, 'billplz', 'production', 'enc_k', 'enc_w', '', ?)`
    ).run(now);
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, mata_uang, created_at, updated_at)
       VALUES ('ord_n1', 'NEG1', '2', 'Teh Tarik', 2, 'selesai', '4', '8', 'MYR', ?, ?)`
    ).run(now, now);

    const tok = await loginBos(worker, env, 'NEG1');
    const negRes = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tok,
      body: { kode_warung: 'NEG1', negara: 'ID', apply_preset: true },
    });
    assert.strictEqual(negRes.status, 409);
    assert.strictEqual(negRes.data.code, 'NEGARA_LOCKED');

    assert.strictEqual(getSettingJson(sqlite, 'negara_NEG1').negara, 'MY');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_NEG1'), { simbol: 'RM', sen: '2' });
    assert.strictEqual(getSettingJson(sqlite, 'tz_NEG1').tz, 'Asia/Kuala_Lumpur');
    assert.strictEqual(getSettingJson(sqlite, 'pajak_NEG1').mode, 'ms');
    assert.strictEqual(getSettingJson(sqlite, 'pajak_NEG1').pajakPersen, 6);
    const gwAfter = sqlite.prepare('SELECT provider, aktif FROM payment_gateway_config WHERE kedai = ?').get('NEG1');
    assert.strictEqual(gwAfter.provider, 'billplz');
    assert.strictEqual(gwAfter.aktif, 1);

    // 4F1: jalur bos /api/negara/set selalu ditolak 409 NEGARA_LOCKED (bahkan untuk negara sama)
    const sameNeg = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tok,
      body: { kode_warung: 'NEG1', negara: 'MY', apply_preset: true },
    });
    assert.strictEqual(sameNeg.status, 409);
    assert.strictEqual(sameNeg.data.code, 'NEGARA_LOCKED');

    console.log('PASS TES 3: ganti negara lewat jalur bos ditolak utuh 409 NEGARA_LOCKED');
  }

  // TES 4: Ubah hanya simbol atau hanya sen ditolak 409
  {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'PART1');
    const now = new Date().toISOString();
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('mu_p1', 'mata_uang_PART1', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    sqlite.prepare(
      `INSERT INTO biaya (id, kedai, tanggal, kategori_kode, kategori_nama, jumlah_sen, akun_id, status, mata_uang, created_at, updated_at)
       VALUES ('b_p1', 'PART1', '2026-12-01', 'listrik', 'Listrik', 5000, 'ak1', 'aktif', 'MYR', ?, ?)`
    ).run(now, now);

    const tok = await loginBos(worker, env, 'PART1');
    const onlySimbol = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'PART1', keyPrefix: 'mata_uang', data: { simbol: 'S$', sen: '2' } },
    });
    assert.strictEqual(onlySimbol.status, 409);
    assert.strictEqual(onlySimbol.data.code, 'MATA_UANG_LOCKED');

    const onlySen = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'PART1', keyPrefix: 'mata_uang', data: { simbol: 'RM', sen: '0' } },
    });
    assert.strictEqual(onlySen.status, 409);
    assert.strictEqual(onlySen.data.code, 'MATA_UANG_LOCKED');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_PART1'), { simbol: 'RM', sen: '2' });

    console.log('PASS TES 4: ubah hanya simbol atau hanya sen ditolak 409');
  }

  // TES 5: Transaksi baru menyimpan mata uang efektif server & klien tidak bisa memalsukan payload
  {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'STAMP1');
    const now = new Date().toISOString();
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('mu_s1', 'mata_uang_STAMP1', JSON.stringify({ simbol: 'Rp', sen: '0' }), now, now);
    sqlite.prepare('INSERT INTO menus (id, kedai, nama, harga, modal, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('mn_s1', 'STAMP1', 'Kopi Susu', 15000, 5000, 20, now, now);
    sqlite.prepare('INSERT INTO suppliers (id, kedai, nama, aktif, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
      .run('sup_s1', 'STAMP1', 'Supplier Kopi', now, now);
    sqlite.prepare('INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('bh_s1', 'STAMP1', 'Biji Kopi', 'kg', 1, 100000, now, now);

    const tok = await loginBos(worker, env, 'STAMP1');

    // Order create dengan upaya spoof mata_uang='MYR' & currency='USD'
    const ordRes = await reqJson(worker, env, 'POST', '/api/order/create', {
      token: tok,
      body: {
        kode_warung: 'STAMP1',
        meja: '1',
        menu: 'Kopi Susu',
        menu_id: 'mn_s1',
        qty: 2,
        status: 'selesai',
        bayar: 'Tunai',
        mata_uang: 'MYR',
        currency: 'USD',
      },
    });
    assert.strictEqual(ordRes.status, 200, JSON.stringify(ordRes.data));
    const ordRow = sqlite.prepare('SELECT id, mata_uang FROM orders WHERE kedai = ?').get('STAMP1');
    assert.strictEqual(ordRow.mata_uang, 'IDR', 'orders.mata_uang harus dari server (IDR), bukan payload klien');
    const mutOrd = sqlite.prepare("SELECT mata_uang FROM akun_mutasi WHERE kedai = ? AND ref_jenis = 'order'").get('STAMP1');
    assert.strictEqual(mutOrd.mata_uang, 'IDR');

    // Pembelian sebagian -> pembelian + pembelian_bayar + akun_mutasi semuanya IDR walau klien kirim USD
    const pbRes = await reqJson(worker, env, 'POST', '/api/pembelian/simpan', {
      token: tok,
      body: {
        kode_warung: 'STAMP1',
        supplier_id: 'sup_s1',
        cara_bayar: 'sebagian',
        bayar_awal: 50000,
        jatuh_tempo: '2027-01-15',
        metode_bayar: 'tunai',
        mata_uang: 'USD',
        items: [{ bahan_id: 'bh_s1', qty: 1, harga_satuan: 100000 }],
      },
    });
    assert.strictEqual(pbRes.status, 200, JSON.stringify(pbRes.data));
    const pbRow = sqlite.prepare('SELECT mata_uang FROM pembelian WHERE kedai = ?').get('STAMP1');
    const pbbRow = sqlite.prepare('SELECT mata_uang FROM pembelian_bayar WHERE kedai = ?').get('STAMP1');
    assert.strictEqual(pbRow.mata_uang, 'IDR');
    assert.strictEqual(pbbRow.mata_uang, 'IDR');

    // Biaya -> biaya + akun_mutasi semuanya IDR walau klien kirim MYR
    const akList = await reqJson(worker, env, 'POST', '/api/akun/list', { token: tok, body: { kode_warung: 'STAMP1' } });
    const kasAkun = akList.data.rows.find((a) => a.jenis === 'kas');
    const bRes = await reqJson(worker, env, 'POST', '/api/biaya/simpan', {
      token: tok,
      body: {
        kode_warung: 'STAMP1',
        kategori_kode: 'listrik',
        jumlah: 25000,
        akun_id: kasAkun.id,
        mata_uang: 'MYR',
      },
    });
    assert.strictEqual(bRes.status, 200, JSON.stringify(bRes.data));
    const bRow = sqlite.prepare('SELECT mata_uang FROM biaya WHERE kedai = ?').get('STAMP1');
    assert.strictEqual(bRow.mata_uang, 'IDR');
    const mutBiaya = sqlite.prepare("SELECT mata_uang FROM akun_mutasi WHERE kedai = ? AND jenis = 'biaya'").get('STAMP1');
    assert.strictEqual(mutBiaya.mata_uang, 'IDR');

    console.log('PASS TES 5: transaksi baru distempel mata uang server, spoof klien diabaikan');
  }

  // TES 6: Migrasi 0018 backfill data lama & laporan/CSV/struk membaca mata_uang transaksi
  {
    const sqlite = new DatabaseSync(':memory:');
    // Buat tabel pra-0018 tanpa kolom mata_uang
    sqlite.exec(`
      CREATE TABLE settings (id TEXT PRIMARY KEY, "key" TEXT UNIQUE, value TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE licenses (id TEXT PRIMARY KEY, kode_warung TEXT UNIQUE, nama_warung TEXT, email_pembeli TEXT, pin_bos TEXT, aktif INTEGER, sampai_tanggal TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE pengaturan (id TEXT PRIMARY KEY, kedai TEXT, no_wa TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE menus (id TEXT PRIMARY KEY, kedai TEXT, nama TEXT, harga REAL, modal REAL);
      CREATE TABLE biaya_kategori (id TEXT PRIMARY KEY, kedai TEXT, kode TEXT, nama TEXT, is_bawaan INTEGER DEFAULT 0, aktif INTEGER DEFAULT 1, created_at TEXT DEFAULT '', updated_at TEXT DEFAULT '', UNIQUE(kedai, kode));
      CREATE TABLE akun_uang (id TEXT PRIMARY KEY, kedai TEXT, nama TEXT, jenis TEXT, saldo_awal_sen INTEGER, is_default INTEGER, aktif INTEGER, catatan TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE einvoice_rekap_log (id TEXT PRIMARY KEY, kedai TEXT, bulan TEXT, downloaded_at TEXT, oleh_nama TEXT);
      CREATE TABLE einvoice_submissions (id TEXT PRIMARY KEY, kedai TEXT, no_struk TEXT, status TEXT, uuid TEXT, submission_uid TEXT, validation_url TEXT);
      CREATE TABLE orders (id TEXT PRIMARY KEY, kedai TEXT, meja TEXT, menu TEXT, menu_id TEXT DEFAULT '', qty INTEGER, status TEXT, harga TEXT, total TEXT, bayar TEXT DEFAULT 'Tunai', modal_snapshot REAL, no_struk TEXT DEFAULT '', pajak_sen INTEGER DEFAULT 0, pajak_label TEXT DEFAULT '', pajak_persen REAL DEFAULT 0, einvoice_minta INTEGER DEFAULT 0, einvoice_wajib INTEGER DEFAULT 0, einvoice_pembeli_json TEXT DEFAULT '', lunas_at TEXT DEFAULT '', created_at TEXT, updated_at TEXT);
      CREATE TABLE payment_parts (id TEXT PRIMARY KEY, kedai TEXT, order_id TEXT, metode TEXT, amount_sen INTEGER, payment_ref TEXT DEFAULT '', created_at TEXT);
      CREATE TABLE pembelian (id TEXT PRIMARY KEY, kedai TEXT, nomor TEXT DEFAULT '', supplier_id TEXT, supplier_nama TEXT DEFAULT '', tanggal TEXT, total_sen INTEGER DEFAULT 0, status TEXT DEFAULT 'aktif', created_at TEXT, updated_at TEXT);
      CREATE TABLE pembelian_bayar (id TEXT PRIMARY KEY, kedai TEXT, pembelian_id TEXT, tanggal TEXT, jumlah_sen INTEGER, metode TEXT DEFAULT 'tunai', status TEXT DEFAULT 'aktif', created_at TEXT, updated_at TEXT);
      CREATE TABLE akun_mutasi (id TEXT PRIMARY KEY, kedai TEXT, akun_id TEXT, tanggal TEXT, arah TEXT, jumlah_sen INTEGER, jenis TEXT, ref_jenis TEXT DEFAULT '', ref_id TEXT DEFAULT '', transfer_grup_id TEXT DEFAULT '', status TEXT DEFAULT 'aktif', created_at TEXT, updated_at TEXT);
      CREATE TABLE biaya (id TEXT PRIMARY KEY, kedai TEXT, tanggal TEXT, kategori_kode TEXT, kategori_nama TEXT DEFAULT '', jumlah_sen INTEGER, akun_id TEXT, status TEXT DEFAULT 'aktif', created_at TEXT, updated_at TEXT);
    `);
    const now = '2026-12-10T05:00:00.000Z';
    sqlite.prepare('INSERT INTO settings VALUES (?, ?, ?, ?, ?)').run('s_mu', 'mata_uang_OLDMY', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    sqlite.prepare('INSERT INTO settings VALUES (?, ?, ?, ?, ?)').run('s_tz', 'tz_OLDID', JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);
    sqlite.prepare('INSERT INTO licenses VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)').run('l1', 'OLDMY', 'Kedai Lama', 'a@b.c', '1234', '2099-01-01', now, now);
    sqlite.prepare('INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, no_struk, lunas_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('o_old_my', 'OLDMY', '1', 'Mee Goreng', 1, 'selesai', '12.50', '12.50', 'STR-001', now, now, now);
    sqlite.prepare('INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('o_old_id', 'OLDID', '1', 'Bakso', 1, 'selesai', '20000', '20000', now, now);
    sqlite.prepare('INSERT INTO payment_parts VALUES (?, ?, ?, ?, ?, ?, ?)').run('pp1', 'OLDMY', 'o_old_my', 'Tunai', 1250, 'REF1', now);
    sqlite.prepare('INSERT INTO pembelian VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('pb1', 'OLDID', 'PB-1', 'sup1', 'Sup', '2026-12-10', 5000000, 'aktif', now, now);
    sqlite.prepare('INSERT INTO pembelian_bayar VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('pbb1', 'OLDID', 'pb1', '2026-12-10', 5000000, 'tunai', 'aktif', now, now);
    sqlite.prepare('INSERT INTO akun_uang VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?, ?)').run('ak_old', 'OLDMY', 'Kas Tunai', 'kas', '', now, now);
    sqlite.prepare('INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('m1', 'OLDMY', 'ak_old', '2026-12-10', 'masuk', 1250, 'penjualan', 'aktif', now, now);
    sqlite.prepare('INSERT INTO biaya VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('b1', 'OLDMY', '2026-12-10', 'lain', 'Lain', 200, 'ak_old', 'aktif', now, now);

    // Jalankan migrasi 0018
    sqlite.exec(loadFile('migrations/0018_mata_uang_transaksi.sql'));

    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM orders WHERE id = ?').get('o_old_my').mata_uang, 'MYR');
    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM orders WHERE id = ?').get('o_old_id').mata_uang, 'IDR');
    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM payment_parts WHERE id = ?').get('pp1').mata_uang, 'MYR');
    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM pembelian WHERE id = ?').get('pb1').mata_uang, 'IDR');
    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM pembelian_bayar WHERE id = ?').get('pbb1').mata_uang, 'IDR');
    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM akun_mutasi WHERE id = ?').get('m1').mata_uang, 'MYR');
    assert.strictEqual(sqlite.prepare('SELECT mata_uang FROM biaya WHERE id = ?').get('b1').mata_uang, 'MYR');

    // Simulasikan setelah support membuka kunci & mengganti mata uang warung OLDMY ke IDR,
    // laporan & ekspor CSV harus TETAP membaca mata_uang asli transaksi (MYR), bukan IDR!
    sqlite.prepare('UPDATE settings SET value = ? WHERE "key" = ?').run(JSON.stringify({ simbol: 'Rp', sen: '0' }), 'mata_uang_OLDMY');
    const envMig = { DB: makeSqliteD1(sqlite) };
    const authMy = { kode: 'OLDMY', role: 'bos', nama: 'Bos' };
    sqlite.exec("ALTER TABLE licenses ADD COLUMN tier TEXT DEFAULT 'RM 99'; ALTER TABLE licenses ADD COLUMN status TEXT DEFAULT 'aktif'; ALTER TABLE licenses ADD COLUMN addon_expires_json TEXT DEFAULT '';");

    const lr = await keuanganMod.handleLaporanLabaRugi(envMig, authMy, { dari: '2026-12-10', sampai: '2026-12-10' });
    assert.strictEqual(lr.mata_uang, 'MYR');
    assert.deepStrictEqual(lr.mata_uang_list, ['MYR']);

    const ak = await keuanganMod.handleLaporanArusKas(envMig, authMy, { dari: '2026-12-10', sampai: '2026-12-10' });
    assert.strictEqual(ak.mata_uang, 'MYR');

    const einv = await einvoiceMod.handleEinvoiceRekap(envMig, authMy, { bulan: '2026-12' });
    assert.strictEqual(einv.all_receipts[0].mata_uang, 'MYR');

    const csvRes = await einvoiceMod.handleEinvoiceRekapCsv(envMig, authMy, { bulan: '2026-12' });
    assert.ok(csvRes.ok && csvRes.csv.includes(',MYR,'), 'Rekap CSV harus memakai mata_uang transaksi lama (MYR): ' + csvRes.csv);

    const tplCsvRes = await einvoiceMod.handleEinvoiceExportTemplateCsv(envMig, authMy, { tanggal_awal: '2026-12-10', tanggal_akhir: '2026-12-10' });
    assert.ok(tplCsvRes.ok && tplCsvRes.csv.includes(',MYR,'), 'Template CSV harus memakai mata_uang transaksi lama (MYR): ' + tplCsvRes.csv);

    // Uji buatStruk di kasir.js membaca mata_uang transaksi lama (MYR) walau mata uang aktif toko sudah Rp
    const kasirSrc = loadFile('kasir.js');
    const fnStart = kasirSrc.indexOf('function formatUangStruk(');
    const fnEnd = kasirSrc.indexOf('function TT(');
    const strukStart = kasirSrc.indexOf('function buatStruk(');
    const strukEnd = kasirSrc.indexOf('function hitungMeja(');
    const sandbox = {
      KODE: 'OLDMY',
      stafKasirDipilih: 'Ani',
      bayarDipilih: 'Tunai',
      snapshotAtKasir: Date.now(),
      _einvoiceConfigKasir: null,
      FM: (n) => 'Rp ' + Number(n).toLocaleString('id-ID'),
      TT: (k, fb) => fb || k,
      tzWarung: () => 'Asia/Kuala_Lumpur',
      getGroupDisplayName: (m) => m,
      hargaDiskon: (o) => ({ disc: 0, hAsli: o.harga, hAkhir: o.harga, total: o.total }),
      formatWaktuKasir: () => '10:00',
      navigator: { onLine: true },
      window: { getLocaleTanggalBahasa: () => 'ms-MY' },
      console,
      Date,
      Math,
      Number,
      String,
      Array,
      Set,
      Boolean,
    };
    vm.runInNewContext(kasirSrc.slice(fnStart, fnEnd) + '\n' + kasirSrc.slice(strukStart, strukEnd), sandbox);
    const txtOld = sandbox.buatStruk('1', [{ menu: 'Mee Goreng', qty: 1, harga: 12.5, total: 12.5, mata_uang: 'MYR' }], {
      tipeOrder: 'dine', subDiskon: 12.5, diskonMenu: 0, diskonTambahan: 0, serviceNilai: 0, pajakNilai: 0, redeemPotongan: 0, totalAkhir: 12.5,
    }, 20, 7.5);
    assert.ok(txtOld.includes('RM 12.50'), 'Struk transaksi lama harus tampil RM 12.50: ' + txtOld);
    assert.ok(!txtOld.includes('Rp 12'), 'Struk transaksi lama tidak boleh berubah ke Rp: ' + txtOld);

    const txtFallback = sandbox.buatStruk('1', [{ menu: 'Teh', qty: 1, harga: 5000, total: 5000, mata_uang: '' }], {
      tipeOrder: 'dine', subDiskon: 5000, diskonMenu: 0, diskonTambahan: 0, serviceNilai: 0, pajakNilai: 0, redeemPotongan: 0, totalAkhir: 5000,
    }, 5000, 0);
    assert.ok(txtFallback.includes('Rp 5.000'), 'Struk tanpa mata_uang harus fallback ke mata uang warung (FM): ' + txtFallback);

    console.log('PASS TES 6: migrasi 0018 backfill & laporan/CSV/struk baca mata_uang asli transaksi');
  }

  // TES 7: Audit pembukaan kunci support & tidak ada tombol unlock untuk BOS
  {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'AUD1');
    const now = new Date().toISOString();
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('mu_a1', 'mata_uang_AUD1', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    sqlite.prepare('INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('ord_a1', 'AUD1', '1', 'Kopi', 1, 'selesai', '5', '5', 'MYR', now, now);

    // Tanpa token admin -> 401
    const unauth = await reqJson(worker, env, 'POST', '/api/admin/currency/unlock', {
      body: { kode_warung: 'AUD1', simbol: 'Rp', sen: '0', alasan: 'Uji' },
    });
    assert.strictEqual(unauth.status, 401);

    const admTok = await loginAdmin(worker, env);
    // Tanpa alasan -> 400
    const noReason = await reqJson(worker, env, 'POST', '/api/admin/currency/unlock', {
      adminToken: admTok,
      body: { kode_warung: 'AUD1', simbol: 'Rp', sen: '0', alasan: '' },
    });
    assert.strictEqual(noReason.status, 400);

    // Dengan alasan valid -> 200 + log audit lengkap
    const unlockRes = await reqJson(worker, env, 'POST', '/api/admin/currency/unlock', {
      adminToken: admTok,
      body: { kode_warung: 'AUD1', simbol: 'Rp', sen: '0', alasan: 'Salah pilih saat onboarding warung', oleh: 'Support Budi' },
    });
    assert.strictEqual(unlockRes.status, 200, JSON.stringify(unlockRes.data));
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_AUD1'), { simbol: 'Rp', sen: '0' });

    const logRow = sqlite.prepare("SELECT * FROM logs WHERE kedai = 'AUD1' AND aksi = 'ADMIN_BUKA_KUNCI_MATA_UANG'").get();
    assert.ok(logRow, 'Log audit pembukaan kunci wajib tertulis di tabel logs');
    assert.strictEqual(logRow.oleh, 'Support Budi');
    assert.strictEqual(logRow.kedai, 'AUD1');
    assert.ok(logRow.created_at);
    assert.ok(logRow.dari.includes('MYR'));
    assert.ok(logRow.ke.includes('IDR'));
    const detail = JSON.parse(logRow.detail);
    assert.strictEqual(detail.siapa, 'Support Budi');
    assert.strictEqual(detail.warung, 'AUD1');
    assert.strictEqual(detail.mata_uang_lama.code, 'MYR');
    assert.strictEqual(detail.mata_uang_baru.code, 'IDR');
    assert.strictEqual(detail.alasan, 'Salah pilih saat onboarding warung');
    assert.ok(detail.kapan);

    // Pastikan tidak ada tombol atau pemanggilan unlock mata uang untuk BOS
    const bosHtml = loadFile('bos.html');
    const bosJs = loadFile('bos.js');
    assert.ok(!/\/api\/admin\/currency\/unlock/i.test(bosHtml), 'bos.html tidak boleh memanggil endpoint unlock admin');
    assert.ok(!/\/api\/admin\/currency\/unlock/i.test(bosJs), 'bos.js tidak boleh memanggil endpoint unlock admin');

    console.log('PASS TES 7: pembukaan kunci support tercatat lengkap di audit logs & tidak ada tombol BOS');
  }

  console.log('\nSEMUA TES PERBAIKAN 4B LULUS!');
}

main().catch((err) => {
  console.error('TEST GAGAL:', err);
  process.exit(1);
});
