const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function read(rel) {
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
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text };
}

function makeFakeEl(id) {
  const classes = new Set();
  const attrs = new Map();
  return {
    id,
    innerHTML: '',
    textContent: '',
    innerText: '',
    value: '',
    hidden: false,
    className: '',
    classList: {
      add(...xs) { xs.forEach((x) => classes.add(x)); },
      remove(...xs) { xs.forEach((x) => classes.delete(x)); },
      toggle(x, force) {
        if (force === undefined) {
          if (classes.has(x)) { classes.delete(x); return false; }
          classes.add(x); return true;
        }
        if (force) classes.add(x); else classes.delete(x);
        return Boolean(force);
      },
      contains(x) { return classes.has(x); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) || null; },
  };
}

function loadBosStokSandbox(menuRows, bahanRows) {
  const els = new Map();
  for (const id of [
    'badgeStokTabPorsi', 'badgeStokTabBahan', 'stokPerluTindakanList',
    'listStokMenu', 'stokCountHabis', 'stokCountMenipis', 'stokCountAman',
    'listStokTidakHitung', 'stokTidakHitungSection', 'inCariStok',
    'listBahanStok', 'listBahanResepTanpaBahan', 'inCariBahan',
    'movReportRingkasan', 'filterMovTipe', 'filterMovBahan', 'filterMovMenu',
    'filterMovJenis', 'filterMovDari', 'filterMovSampai',
  ]) {
    els.set(id, makeFakeEl(id));
  }
  const sandbox = {
    console,
    Math, Number, String, Array, Object, Map, Set, BigInt, Boolean,
    document: { getElementById: (id) => els.get(id) || null },
    window: null,
    KODE: 'PKG',
    db: { menus: menuRows },
    stokRuangRows: menuRows,
    stokBahanRows: bahanRows,
    TT: (_k, fb) => fb || _k,
    FM: (n) => 'Rp' + Number(n).toFixed(2),
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    formatAngkaStok: (v) => String(v),
    labelSatuanLayar: (s) => s,
    normalisasiSatuanLayar: (s) => String(s || '').trim().toLowerCase(),
    SATUAN_BAHAN_LIST: ['gram', 'kilo', 'ml', 'liter', 'pcs', 'potong', 'biji'],
    SATUAN_BAHAN_INFO: {
      gram: { keluarga: 'berat', faktor: 1n },
      kilo: { keluarga: 'berat', faktor: 1000n },
      ml: { keluarga: 'volume', faktor: 1n },
      liter: { keluarga: 'volume', faktor: 1000n },
      pcs: { keluarga: 'pcs', faktor: 1n },
      potong: { keluarga: 'potong', faktor: 1n },
      biji: { keluarga: 'biji', faktor: 1n },
    },
    BASIS_SCALE_DIGITS_LAYAR: 6,
    localeTanggalBos: () => 'id-ID',
    tzWarung: () => 'Asia/Jakarta',
    tampilFeedbackBos: () => {},
    KMRiwayatLipat: {
      hitung: () => ({ barHidden: true, aksiHidden: true, meta: '', toggleText: '', closeText: '', showToggle: false, showClose: false, limit: 5, expanded: false, cariKosong: false }),
      terapkanKontrol: () => {},
    },
    apiPost: async () => ({ ok: true, rows: [] }),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('bos-stok.js'), sandbox, { filename: 'bos-stok.js' });
  return { sandbox, els };
}

function setupWorkerEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(read('schema.sql'));
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 86400 * 1000).toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, katalog, created_at, updated_at)
     VALUES ('lic_g', 'PKG', 'Warung Paket G', 'g@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, ?, ?)`
  ).run(now, now);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('set_tz_g', 'tz_PKG', 'Asia/Jakarta', ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_g1', 'PKG', 'Dapur Utama', ?, ?)`).run(now, now);

  // Bahan: terhitung & null (modal saja)
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_tepung', 'PKG', 'Tepung', 'gram', 1000, 10, 200, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_gula', 'PKG', 'Gula', 'gram', 500, 20, 100, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_beras', 'PKG', 'Beras', 'kilo', 10, 15, 2, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_kopi', 'PKG', 'Kopi', 'gram', 300, 50, 50, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_garam', 'PKG', 'Garam Modal', 'gram', NULL, 5, 50, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_susu', 'PKG', 'Susu', 'ml', 800, 30, 100, ?, ?)`).run(now, now);

  // Menus: porsi (sisa kemarin untuk Semak Pagi), resep, tidak
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_nasi', 'PKG', 'Nasi Uduk', 15000, 6000, 'dp_g1', 'Makanan', 20, 'porsi', 0, ?, ?)`).run(yesterday, yesterday);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_ayam', 'PKG', 'Ayam Goreng', 25000, 10000, 'dp_g1', 'Makanan', 10, 'porsi', 0, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_resep', 'PKG', 'Mie Resep', 18000, 7000, 'dp_g1', 'Makanan', 0, 'resep', 0, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_tidak', 'PKG', 'Air Putih', 2000, 200, 'dp_g1', 'Minuman', 0, 'tidak', 0, ?, ?)`).run(now, now);

  const kv = makeMockKv();
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: kv, APP_ENV: 'test' };
  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos_g', JSON.stringify({ kode_warung: 'PKG', peran: 'bos', nama: 'Bos G', expiresAt }));
    await kv.put('shop_sess:tok_kasir_g', JSON.stringify({ kode_warung: 'PKG', peran: 'kasir', nama: 'Kasir G', expiresAt }));
  }
  return { sqlite, env, seedSessions, bos: 'tok_bos_g', kasir: 'tok_kasir_g' };
}

function loadDict(file) {
  const code = read(file);
  const ctx = { window: { KAMUS_KASIRMUDAH: {}, registerBahasa(l, d) { this.KAMUS_KASIRMUDAH[l] = d; } } };
  vm.runInNewContext(code, ctx);
  const lang = Object.keys(ctx.window.KAMUS_KASIRMUDAH)[0];
  return ctx.window.KAMUS_KASIRMUDAH[lang];
}

function todayJakarta() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

const FIXED_TEST_NOW_MS = Date.parse('2026-12-15T06:00:00.000Z');
const RealDate = globalThis.Date;
class FixedDate extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [FIXED_TEST_NOW_MS]));
  }
  static now() { return FIXED_TEST_NOW_MS; }
  static parse(s) { return RealDate.parse(s); }
  static UTC(...args) { return RealDate.UTC(...args); }
}

(async () => {
  globalThis.Date = FixedDate;
  try {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  let passed = 0;
  let failed = 0;

  async function runTest(name, fn) {
    try {
      await fn();
      console.log('  PASS:', name);
      passed++;
    } catch (err) {
      console.error('  FAIL:', name, '-', err && err.stack ? err.stack : err);
      failed++;
    }
  }

  await runTest('1. Kandidat opname: bahan NULL & menu resep/tidak dikecualikan, tanda sudah_semak_pagi muncul', async () => {
    const { env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();

    // Proses Semak Pagi hari ini untuk m_nasi dengan pilihan 'jual' (tidak ubah stok)
    const sp = await callWorker(worker, env, '/api/semak-pagi/simpan', {
      token: bos,
      body: { kode_warung: 'PKG', aksi: 'selesai', keputusan_habis: [], keputusan_sisa: [{ menu_id: 'm_nasi', pilih: 'jual' }] },
    });
    assert.strictEqual(sp.status, 200, sp.text);

    const k = await callWorker(worker, env, '/api/opname/list-kandidat', {
      token: bos,
      body: { kode_warung: 'PKG' },
    });
    assert.strictEqual(k.status, 200, k.text);
    const bahanIds = k.json.bahan.map((b) => b.id);
    const menuIds = k.json.menus.map((m) => m.id);
    assert.ok(bahanIds.includes('b_tepung'), 'bahan terhitung harus ikut');
    assert.ok(!bahanIds.includes('b_garam'), 'bahan NULL modal saja tidak boleh ikut opname angka');
    assert.ok(menuIds.includes('m_nasi') && menuIds.includes('m_ayam'), 'menu porsi harus ikut');
    assert.ok(!menuIds.includes('m_resep') && !menuIds.includes('m_tidak'), 'menu resep/tidak tidak boleh tampil sebagai angka');
    const nasiRow = k.json.menus.find((m) => m.id === 'm_nasi');
    const ayamRow = k.json.menus.find((m) => m.id === 'm_ayam');
    assert.strictEqual(nasiRow.sudah_semak_pagi, true, 'nasi yang sudah semak pagi hari ini harus bertanda true');
    assert.strictEqual(ayamRow.sudah_semak_pagi, false, 'ayam belum semak pagi harus false');
  });

  await runTest('2. Simpan opname: wajib alasan saat kurang, cocok & kosong tidak buat pergerakan, stok & snapshot potret tersimpan', async () => {
    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();

    // Tanpa alasan untuk selisih kurang -> 400
    const bad = await callWorker(worker, env, '/api/opname/simpan', {
      token: bos,
      body: {
        kode_warung: 'PKG',
        items: [{ tipe: 'bahan', id: 'b_tepung', hitung_fisik: 900, alasan: '' }],
      },
    });
    assert.strictEqual(bad.status, 400, 'selisih kurang wajib alasan');

    // Bahan NULL ditolak bila dipaksa
    const badNull = await callWorker(worker, env, '/api/opname/simpan', {
      token: bos,
      body: {
        kode_warung: 'PKG',
        items: [{ tipe: 'bahan', id: 'b_garam', hitung_fisik: 100 }],
      },
    });
    assert.strictEqual(badNull.status, 400, 'bahan NULL tidak boleh di-opname');

    // Simpan lengkap:
    // - b_tepung: 1000 -> 1000 (cocok -> 0 pergerakan)
    // - b_gula: 500 -> 400 (-100 * 20 = 2000 -> Rp2000, basi -> kerugian_buang)
    // - b_beras: 10 -> 13 (+3 * 15 = 45 -> Rp45, lebih -> koreksi saja, TIDAK tambah laba)
    // - b_kopi: 300 -> 250 (-50 * 50 = 2500 -> Rp2500, hilang tidak tahu -> kerugian_opname)
    // - b_susu: '' (tidak diisi -> tidak dihitung, tidak diubah)
    // - m_nasi: 20 -> 18 (-2 * 6000 = 12000 -> Rp12000, salah catat -> TIDAK masuk kerugian)
    // - m_ayam: 10 -> 9 (-1 * 10000 = 10000 -> Rp10000, makan staf -> kerugian_makan_staf)
    const ok = await callWorker(worker, env, '/api/opname/simpan', {
      token: bos,
      body: {
        kode_warung: 'PKG',
        items: [
          { tipe: 'bahan', id: 'b_tepung', hitung_fisik: 1000 },
          { tipe: 'bahan', id: 'b_gula', hitung_fisik: 400, alasan: 'basi' },
          { tipe: 'bahan', id: 'b_beras', hitung_fisik: 13 },
          { tipe: 'bahan', id: 'b_kopi', hitung_fisik: 250, alasan: 'hilang tidak tahu' },
          { tipe: 'bahan', id: 'b_susu', hitung_fisik: '' },
          { tipe: 'menu', id: 'm_nasi', hitung_fisik: 18, alasan: 'salah catat' },
          { tipe: 'menu', id: 'm_ayam', hitung_fisik: 9, alasan: 'makan staf' },
        ],
      },
    });
    assert.strictEqual(ok.status, 200, ok.text);
    assert.strictEqual(ok.json.jumlah_item, 6, 'b_susu kosong harus dilewati');
    assert.strictEqual(ok.json.jumlah_cocok, 1);
    assert.strictEqual(ok.json.jumlah_lebih, 1);
    assert.strictEqual(ok.json.jumlah_kurang, 4);

    // Pastikan stok berubah sesuai hitung fisik & b_susu tidak berubah
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_tepung').stok, 1000);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_gula').stok, 400);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_beras').stok, 13);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_kopi').stok, 250);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_susu').stok, 800);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('m_nasi').stok, 18);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('m_ayam').stok, 9);

    // Item cocok tidak membuat pergerakan_stok
    const movs = sqlite.prepare("SELECT * FROM pergerakan_stok WHERE kedai = 'PKG' AND jenis = 'opname'").all();
    assert.strictEqual(movs.length, 5, 'hanya 5 item berselisih yang boleh membuat pergerakan');
    assert.ok(!movs.some((x) => x.bahan_id === 'b_tepung'), 'item cocok tidak boleh membuat pergerakan');

    // Ubah harga bahan sesudah opname -> nilai potret tidak berubah!
    sqlite.prepare('UPDATE bahan SET harga_beli = 999 WHERE id = ?').run('b_gula');
    const gulaMov = sqlite.prepare("SELECT nilai_uang_sen FROM pergerakan_stok WHERE bahan_id = 'b_gula' AND jenis = 'opname'").get();
    assert.strictEqual(gulaMov.nilai_uang_sen, 200000, 'nilai potret gula 100*20*100 sen = 200000 tidak boleh berubah');

    // Riwayat opname dapat dibuka lengkap
    const rw = await callWorker(worker, env, '/api/opname/riwayat', {
      token: bos,
      body: { kode_warung: 'PKG' },
    });
    assert.strictEqual(rw.status, 200, rw.text);
    assert.strictEqual(rw.json.rows.length, 1);
    assert.strictEqual(rw.json.rows[0].oleh_nama, 'Bos G');
    assert.strictEqual(rw.json.rows[0].rincian.length, 6);

    // Cek Laba Rugi: basi -> kerugian_buang, makan staf -> kerugian_makan_staf,
    // hilang tidak tahu -> kerugian_opname, salah catat -> tidak masuk kerugian, lebih -> tidak menambah laba!
    const tgl = todayJakarta();
    const lr = await callWorker(worker, env, '/api/laporan/laba-rugi', {
      token: bos,
      body: { kode_warung: 'PKG', dari: tgl, sampai: tgl },
    });
    assert.strictEqual(lr.status, 200, lr.text);
    assert.strictEqual(lr.json.kerugian_buang_sen, 200000, 'basi 100*20 = 2000 (200000 sen)');
    assert.strictEqual(lr.json.kerugian_opname_sen, 250000, 'hilang tidak tahu 50*50 = 2500 (250000 sen)');
    assert.strictEqual(lr.json.kerugian_makan_staf_sen, 1000000, 'makan staf 1*10000 = 10000 (1000000 sen)');
    assert.strictEqual(lr.json.kerugian_tumpah_sen, 0);
    // Total rugi = 200000 + 250000 + 1000000 = 1450000 sen (salah catat 12000 & lebih 45 tidak ikut)
    assert.strictEqual(lr.json.laba_bersih_sen, -1450000, 'selisih lebih tidak menambah laba & salah catat tidak masuk kerugian');

    // Arus kas tidak berubah
    const ak = await callWorker(worker, env, '/api/laporan/arus-kas', {
      token: bos,
      body: { kode_warung: 'PKG', dari: tgl, sampai: tgl },
    });
    assert.strictEqual(ak.status, 200, ak.text);
    assert.strictEqual(ak.json.total_masuk_sen || 0, 0);
    assert.strictEqual(ak.json.total_keluar_sen || 0, 0);
  });

  await runTest('3. Laporan pergerakan tersaring: per bahan, per menu, per jenis, rentang tanggal, dan ringkasan masuk/keluar/nilai', async () => {
    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();
    const tgl = todayJakarta();
    const now = new Date().toISOString();

    await callWorker(worker, env, '/api/opname/simpan', {
      token: bos,
      body: {
        kode_warung: 'PKG',
        items: [
          { tipe: 'bahan', id: 'b_beras', hitung_fisik: 14 }, // +4 * 15 = 6000 sen
          { tipe: 'bahan', id: 'b_gula', hitung_fisik: 450, alasan: 'rusak' }, // -50 * 20 = 100000 sen
        ],
      },
    });
    // Tambah 1 kejadian jual menu
    sqlite.prepare(
      `INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at)
       VALUES ('mv_j1', 'PKG', 'm_nasi', NULL, 'jual', -2, 20, 18, 'pesanan', 'order', 'ord_1', 'kasir', 'Kasir', NULL, ?)`
    ).run(now);

    // Filter jenis = opname
    const rOp = await callWorker(worker, env, '/api/stok/riwayat', {
      token: bos,
      body: { kode_warung: 'PKG', jenis: 'opname', dari: tgl, sampai: tgl },
    });
    assert.strictEqual(rOp.status, 200, rOp.text);
    assert.strictEqual(rOp.json.rows.length, 2);
    assert.strictEqual(rOp.json.ringkasan.total_masuk_qty, 4);
    assert.strictEqual(rOp.json.ringkasan.total_keluar_qty, 50);
    assert.strictEqual(rOp.json.ringkasan.ada_nilai, true);
    assert.strictEqual(rOp.json.ringkasan.total_masuk_nilai_sen, 6000);
    assert.strictEqual(rOp.json.ringkasan.total_keluar_nilai_sen, 100000);

    // Filter per bahan
    const rB = await callWorker(worker, env, '/api/stok/riwayat', {
      token: bos,
      body: { kode_warung: 'PKG', bahan_id: 'b_gula' },
    });
    assert.strictEqual(rB.json.rows.length, 1);
    assert.strictEqual(rB.json.rows[0].bahan_id, 'b_gula');

    // Filter jenis penjualan
    const rJ = await callWorker(worker, env, '/api/stok/riwayat', {
      token: bos,
      body: { kode_warung: 'PKG', jenis: 'penjualan' },
    });
    assert.strictEqual(rJ.json.rows.length, 1);
    assert.strictEqual(rJ.json.rows[0].menu_id, 'm_nasi');
  });

  await runTest('4. Ambang menipis hidangan per menu: simpan di API, sembunyi dari kasir, & hitungMasalahStokBos tidak dobel', async () => {
    const { env, seedSessions, bos, kasir } = setupWorkerEnv();
    await seedSessions();

    const upd = await callWorker(worker, env, '/api/menu/update', {
      token: bos,
      body: { kode_warung: 'PKG', id: 'm_nasi', data: { ambang_menipis: 12 } },
    });
    assert.strictEqual(upd.status, 200, upd.text);
    assert.strictEqual(upd.json.row.ambang_menipis, 12);

    // Kasir tidak melihat ambang_menipis
    const lsKasir = await callWorker(worker, env, '/api/menu/list', {
      token: kasir,
      body: { kode_warung: 'PKG' },
    });
    const mKasir = lsKasir.json.rows.find((r) => r.id === 'm_nasi');
    assert.ok(!('ambang_menipis' in mKasir), 'ambang_menipis tidak boleh bocor ke kasir');

    // Cek UI logic di bos-stok.js
    const menus = [
      { id: 'm_custom_warn', nama: 'Custom Warn', cara_stok: 'porsi', stok: 10, ambang_menipis: 12 }, // menipis (10 <= 12)
      { id: 'm_custom_safe', nama: 'Custom Safe', cara_stok: 'porsi', stok: 13, ambang_menipis: 12 }, // aman
      { id: 'm_custom_zero', nama: 'Custom Zero', cara_stok: 'porsi', stok: 0, ambang_menipis: 12 },  // habis saja (tidak dobel)
      { id: 'm_amb_zero', nama: 'Amb Zero', cara_stok: 'porsi', stok: 2, ambang_menipis: 0 },        // aman (0 hanya warning saat <= 0)
      { id: 'm_default_warn', nama: 'Default Warn', cara_stok: 'porsi', stok: 5, ambang_menipis: null }, // default 5 -> menipis
    ];
    const { sandbox, els } = loadBosStokSandbox(menus, []);
    const res = sandbox.hitungMasalahStokBos();
    const byId = (id) => res.items.filter((x) => x.id === id);
    assert.strictEqual(byId('m_custom_warn').length, 1);
    assert.strictEqual(byId('m_custom_warn')[0].tipe, 'porsi_menipis');
    assert.strictEqual(byId('m_custom_safe').length, 0);
    assert.strictEqual(byId('m_custom_zero').length, 1, 'habis nol tidak boleh dobel');
    assert.strictEqual(byId('m_custom_zero')[0].tipe, 'porsi_habis');
    assert.strictEqual(byId('m_amb_zero').length, 0, 'ambang 0 tidak memperingatkan stok > 0');
    assert.strictEqual(byId('m_default_warn').length, 1);
    assert.strictEqual(byId('m_default_warn')[0].tipe, 'porsi_menipis');
    assert.strictEqual(res.porsiCount, 3);

    sandbox.renderPerluTindakanStok();
    assert.strictEqual(els.get('badgeStokTabPorsi').textContent, '3');
  });

  await runTest('5. Tiga bahasa paritas penuh, tanpa porsi MY / portion EN, dan cache sw.js kasirmudah-v78', async () => {
    const ms = loadDict('lang-ms.js');
    const id = loadDict('lang-id.js');
    const en = loadDict('lang-en.js');
    const msKeys = Object.keys(ms).sort();
    const idKeys = Object.keys(id).sort();
    const enKeys = Object.keys(en).sort();
    assert.deepStrictEqual(msKeys, idKeys, 'kunci MS dan ID wajib sama');
    assert.deepStrictEqual(enKeys, idKeys, 'kunci EN dan ID wajib sama');
    for (const k of msKeys) {
      assert.ok(!/\bporsi\b/i.test(String(ms[k])), `lang-ms.js tidak boleh mengandung porsi di ${k}`);
    }
    for (const k of enKeys) {
      assert.ok(!/\bportion(s)?\b/i.test(String(en[k])), `lang-en.js tidak boleh mengandung portion di ${k}`);
    }
    const bosStok = read('bos-stok.js');
    assert.ok(!bosStok.includes('Tambah Stok'), 'bos-stok.js tidak boleh memuat Tambah Stok');
    const sw = read('sw.js');
    assert.ok(sw.includes("const CACHE = 'kasirmudah-v78';"), 'sw.js wajib kasirmudah-v78');
  });

  console.log(`\nPAKET-G: ${passed} PASS, ${failed} FAIL`);
  if (failed > 0) process.exit(1);
  } finally {
    globalThis.Date = RealDate;
  }
})();
