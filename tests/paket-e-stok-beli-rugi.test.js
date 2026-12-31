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
    removeAttribute(k) { attrs.delete(k); },
    style: {},
  };
}

function makeStokSandbox(bahanRows = [], menuRows = []) {
  const ids = [
    'badgeStokTabPorsi', 'badgeStokTabBahan',
    'stokPerluTindakanList', 'listBahanStok', 'listBahanResepTanpaBahan',
    'inCariBahan', 'stokBannerSemak',
    'stokSheetAmbangWrap', 'inTambahAmbang', 'inBahanBaruAmbang',
  ];
  const els = new Map(ids.map((id) => [id, makeFakeEl(id)]));
  const sandbox = {
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    BigInt,
    Boolean,
    document: {
      getElementById: (id) => els.get(id) || null,
    },
    window: null,
    KODE: 'PKE',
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
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, katalog, created_at, updated_at)
     VALUES ('lic_e', 'PKE', 'Warung Paket E', 'e@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, ?, ?)`
  ).run(now, now);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('set_tz', 'tz_PKE', 'Asia/Jakarta', ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_e1', 'PKE', 'Dapur Utama', ?, ?)`).run(now, now);
  // Existing bahan: tracked positive (menipis), minus, null (modal saja), aman
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_gula', 'PKE', 'Gula', 'gram', 100, 20, 150, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_kopi', 'PKE', 'Kopi', 'gram', -50, 100, 100, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_garam', 'PKE', 'Garam', 'gram', NULL, 5, 50, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_minyak', 'PKE', 'Minyak', 'ml', 500, 25, 100, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_telur', 'PKE', 'Telur', 'biji', 0, 2000, 10, ?, ?)`).run(now, now);
  const yesterday = new Date(Date.now() - 86400 * 1000).toISOString();
  // Menus: porsi sisa kemarin (buang & jual)
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_soto', 'PKE', 'Soto Ayam', 20000, 8000, 'dp_e1', 'Makanan', 3, 'porsi', 0, ?, ?)`).run(yesterday, yesterday);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_teh', 'PKE', 'Es Teh', 5000, 1500, 'dp_e1', 'Minuman', 4, 'porsi', 0, ?, ?)`).run(yesterday, yesterday);

  const kv = makeMockKv();
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: kv, APP_ENV: 'test' };
  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos_e', JSON.stringify({ kode_warung: 'PKE', peran: 'bos', nama: 'Bos E', expiresAt }));
  }
  return { sqlite, env, seedSessions, bos: 'tok_bos_e' };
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

  await runTest('1. Ambang menipis: 0 < stok <= ambang tampil di Perlu Tindakan & badge tanpa dobel untuk minus/nol/NULL', async () => {
    const rows = [
      { id: 'b_menipis', nama: 'Gula', satuan: 'gram', stok: 100, ambang_menipis: 150, harga_beli: 20 },
      { id: 'b_tepat', nama: 'Merica', satuan: 'gram', stok: 50, ambang_menipis: 50, harga_beli: 30 },
      { id: 'b_minus', nama: 'Kopi', satuan: 'gram', stok: -50, ambang_menipis: 100, harga_beli: 100 },
      { id: 'b_nol', nama: 'Telur', satuan: 'biji', stok: 0, ambang_menipis: 10, harga_beli: 2000, menu_resep: [{ id: 'm_resep', nama: 'Telur Dadar' }] },
      { id: 'b_null', nama: 'Garam', satuan: 'gram', stok: null, ambang_menipis: 50, harga_beli: 5 },
      { id: 'b_aman', nama: 'Minyak', satuan: 'ml', stok: 500, ambang_menipis: 100, harga_beli: 25 },
      { id: 'b_tanpa', nama: 'Kecap', satuan: 'ml', stok: 5, ambang_menipis: null, harga_beli: 15 },
    ];
    const { sandbox, els } = makeStokSandbox(rows, []);
    const masalah = sandbox.hitungMasalahStokBos();
    const menipisIds = masalah.items.filter((x) => x.tipe === 'bahan_menipis').map((x) => x.id).sort();
    const habisIds = masalah.items.filter((x) => x.tipe === 'bahan_habis_resep').map((x) => x.id).sort();
    const minusIds = masalah.items.filter((x) => x.tipe === 'bahan_minus').map((x) => x.id).sort();

    assert.strictEqual(JSON.stringify(menipisIds), JSON.stringify(['b_menipis', 'b_tepat']), 'hanya bahan 0 < stok <= ambang masuk menipis');
    assert.strictEqual(JSON.stringify(minusIds), JSON.stringify(['b_minus']), 'minus tidak dobel ke menipis');
    assert.strictEqual(JSON.stringify(habisIds), JSON.stringify(['b_nol']), 'nol tidak dobel ke menipis');
    assert.strictEqual(masalah.bahanCount, 4, 'badgeStokTabBahan menghitung minus (1) + habis (1) + menipis (2) = 4');

    sandbox.renderPerluTindakanStok();
    const ptHtml = els.get('stokPerluTindakanList').innerHTML;
    assert.ok(ptHtml.includes('Gula') && ptHtml.includes('Merica'), 'Perlu Tindakan memuat bahan menipis');
    assert.ok(ptHtml.includes('MENIPIS') || ptHtml.includes('HAMPIR HABIS') || ptHtml.includes('Catat Pembelian'), 'ada badge & tombol Catat Pembelian');
    assert.strictEqual(els.get('badgeStokTabBahan').textContent, '4', 'badge tab Bahan tampil 4');

    sandbox.renderDaftarBahan();
    const dbHtml = els.get('listBahanStok').innerHTML;
    assert.ok(dbHtml.includes('is-menipis'), 'tab Bahan punya kelas is-menipis');
    assert.ok(dbHtml.includes('b_menipis') || dbHtml.includes('Gula'), 'tab Bahan merender Gula');
  });

  await runTest('2. Catat pembelian tanpa blokir: inline supplier baru & bahan baru, stok naik dari minus dan NULL', async () => {
    const supJs = read('bos-supplier.js');
    const fnStart = supJs.indexOf('function bukaModalPembelian(');
    const fnEnd = supJs.indexOf('\nfunction ', fnStart + 10);
    const bukaFn = supJs.slice(fnStart, fnEnd > fnStart ? fnEnd : fnStart + 2500);
    assert.ok(!/\balert\s*\(/.test(bukaFn), 'bukaModalPembelian tidak boleh memanggil alert() pemblokir');

    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();

    const today = todayJakarta();
    const res = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: bos,
      body: {
        kode_warung: 'PKE',
        supplier_id: '__new__',
        supplier_baru: { nama: 'Toko Segar Inline', hp: '08123456789' },
        tanggal: today,
        items: [
          {
            bahan_id: '__new__',
            bahan_baru: { nama: 'Bawang Putih', satuan: 'gram', ambang_menipis: 200 },
            qty: 500,
            harga_satuan: 40,
          },
          {
            bahan_id: 'b_kopi', // stok awal -50
            qty: 120,
            harga_satuan: 110,
            ambang_menipis: 80,
          },
          {
            bahan_id: 'b_garam', // stok awal NULL (modal saja)
            qty: 250,
            harga_satuan: 6,
            ambang_menipis: 40,
          },
        ],
      },
    });

    assert.strictEqual(res.status, 200, 'simpan pembelian inline harus 200: ' + res.text);
    assert.ok(res.json && res.json.ok && res.json.supplier_baru_id, 'mengembalikan supplier_baru_id');

    const supRow = sqlite.prepare('SELECT * FROM suppliers WHERE id = ?').get(res.json.supplier_baru_id);
    assert.strictEqual(supRow.nama, 'Toko Segar Inline');

    const bBaru = sqlite.prepare("SELECT * FROM bahan WHERE kedai = 'PKE' AND nama = 'Bawang Putih'").get();
    assert.ok(bBaru, 'bahan baru tersimpan');
    assert.strictEqual(Number(bBaru.stok), 500);
    assert.strictEqual(Number(bBaru.ambang_menipis), 200);
    assert.strictEqual(Number(bBaru.harga_beli), 40);

    const kopi = sqlite.prepare("SELECT * FROM bahan WHERE id = 'b_kopi'").get();
    assert.strictEqual(Number(kopi.stok), 70, 'stok naik dari -50 + 120 = 70');
    assert.strictEqual(Number(kopi.ambang_menipis), 80);

    const garam = sqlite.prepare("SELECT * FROM bahan WHERE id = 'b_garam'").get();
    assert.strictEqual(Number(garam.stok), 250, 'stok naik dari NULL menjadi terhitung 250');
    assert.strictEqual(Number(garam.ambang_menipis), 40);

    const mvBaru = sqlite.prepare("SELECT * FROM pergerakan_stok WHERE bahan_id = ? AND jenis = 'masuk'").get(bBaru.id);
    assert.ok(mvBaru, 'pergerakan_stok masuk tercatat untuk bahan baru');
    assert.strictEqual(mvBaru.stok_sebelum, null);
    assert.strictEqual(Number(mvBaru.stok_sesudah), 500);
  });

  await runTest('3. Nilai potret saat buang (Semak Pagi & kurang bahan), sisa jual tidak berubah, kejadian lama tetap NULL', async () => {
    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();

    // Old row with NULL nilai_uang_sen — must never be backfilled
    const oldTs = new Date(Date.now() - 86400 * 1000).toISOString();
    sqlite.prepare(
      `INSERT INTO pergerakan_stok (id, kedai, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at)
       VALUES ('mv_old_null', 'PKE', 'b_minyak', 'penyesuaian', -10, 510, 500, 'basi', 'kurang_bahan', 'b_minyak', 'bos', 'Bos E', NULL, ?)`
    ).run(oldTs);

    // Semak pagi preview shows nilai_rugi_sen before clicking buang
    const cek = await callWorker(worker, env, '/api/semak-pagi/cek', {
      token: bos,
      body: { kode_warung: 'PKE' },
    });
    assert.strictEqual(cek.status, 200, 'semak-pagi/cek 200: ' + cek.text);
    const sotoPrev = (cek.json.sisa_porsi || []).find((m) => m.menu_id === 'm_soto');
    assert.ok(sotoPrev, 'soto ada di sisa_porsi: ' + JSON.stringify(cek.json));
    assert.strictEqual(sotoPrev.nilai_rugi_sen, 3 * 8000 * 100, 'preview kerugian = 3 porsi * modal 8000 * 100');

    // Submit semak pagi: soto=buang, teh=jual
    const sp = await callWorker(worker, env, '/api/semak-pagi/simpan', {
      token: bos,
      body: {
        kode_warung: 'PKE',
        aksi: 'selesai',
        keputusan_sisa: [
          { menu_id: 'm_soto', pilih: 'buang' },
          { menu_id: 'm_teh', pilih: 'jual' },
        ],
      },
    });
    assert.strictEqual(sp.status, 200, 'semak-pagi/simpan 200: ' + sp.text);
    assert.strictEqual(Number(sqlite.prepare("SELECT stok FROM menus WHERE id = 'm_soto'").get().stok), 0);
    assert.strictEqual(Number(sqlite.prepare("SELECT stok FROM menus WHERE id = 'm_teh'").get().stok), 4, 'pilih jual tidak mengubah stok');
    const mvTeh = sqlite.prepare("SELECT COUNT(*) AS c FROM pergerakan_stok WHERE menu_id = 'm_teh'").get().c;
    assert.strictEqual(Number(mvTeh), 0, 'pilih jual tidak membuat pergerakan_stok');

    const mvSoto = sqlite.prepare("SELECT * FROM pergerakan_stok WHERE menu_id = 'm_soto' AND ref_jenis = 'buang_pagi'").get();
    assert.ok(mvSoto, 'pergerakan buang_pagi tercatat');
    assert.strictEqual(Number(mvSoto.nilai_uang_sen), 3 * 8000 * 100);

    // Kurang bahan: basi, rusak, tumpah, makan staf
    for (const [qty, alasan] of [[10, 'basi'], [20, 'rusak'], [30, 'tumpah'], [40, 'makan staf']]) {
      const kr = await callWorker(worker, env, '/api/bahan/kurang', {
        token: bos,
        body: { kode_warung: 'PKE', bahan_id: 'b_minyak', jumlah: qty, alasan, sebab: alasan },
      });
      assert.strictEqual(kr.status, 200, `kurang ${alasan} 200: ${kr.text}`);
    }

    // Mutate prices afterwards — snapshots must NOT change
    sqlite.prepare("UPDATE menus SET modal = 99999 WHERE id = 'm_soto'").run();
    sqlite.prepare("UPDATE bahan SET harga_beli = 9999 WHERE id = 'b_minyak'").run();

    const mvSotoAfter = sqlite.prepare("SELECT nilai_uang_sen FROM pergerakan_stok WHERE id = ?").get(mvSoto.id);
    assert.strictEqual(Number(mvSotoAfter.nilai_uang_sen), 3 * 8000 * 100, 'potret buang_pagi tidak berubah saat modal berubah');

    const mvOldAfter = sqlite.prepare("SELECT nilai_uang_sen FROM pergerakan_stok WHERE id = 'mv_old_null'").get();
    assert.strictEqual(mvOldAfter.nilai_uang_sen, null, 'kejadian lama tetap NULL');

    const riw = await callWorker(worker, env, '/api/stok/riwayat', {
      token: bos,
      body: { kode_warung: 'PKE', bahan_id: 'b_minyak' },
    });
    assert.strictEqual(riw.status, 200);
    const oldRowApi = riw.json.rows.find((r) => r.id === 'mv_old_null');
    assert.strictEqual(oldRowApi.nilai_uang_sen, null, 'API riwayat mengembalikan null untuk kejadian lama');
    const basiRowApi = riw.json.rows.find((r) => r.id !== 'mv_old_null' && Math.abs(Number(r.qty)) === 10);
    assert.strictEqual(basiRowApi.nilai_uang_sen, 10 * 25 * 100, 'potret basi tetap 10 * 25 * 100');
  });

  await runTest('4. Kerugian masuk Laba Rugi (buang terpisah dari tumpah & makan staf), Arus Kas tidak berubah & tidak dobel hitung', async () => {
    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();
    const today = todayJakarta();
    const now = new Date().toISOString();

    // Seed revenue order, active expense, and akun_uang + purchase cash outflow
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, modal_snapshot, bayar, created_at, updated_at)
       VALUES ('ord_1', 'PKE', '1', 'Soto Ayam', 'm_soto', 5, 'selesai', '20000', '100000', 8000, 'tunai', ?, ?)`
    ).run(now, now);
    sqlite.prepare(
      `INSERT INTO biaya (id, kedai, tanggal, kategori_kode, kategori_nama, jumlah_sen, akun_id, catatan, status, created_at, updated_at)
       VALUES ('bia_1', 'PKE', ?, 'listrik', 'Listrik', 500000, 'ak_kas', 'Listrik toko', 'aktif', ?, ?)`
    ).run(today, now, now);
    sqlite.prepare(
      `INSERT INTO akun_uang (id, kedai, nama, jenis, saldo_awal_sen, is_default, aktif, created_at, updated_at)
       VALUES ('ak_kas', 'PKE', 'Kas Tunai', 'kas', 10000000, 1, 1, ?, ?)`
    ).run(now, now);
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, status, keterangan, created_at, updated_at)
       VALUES ('mut_pmb', 'PKE', 'ak_kas', ?, 'keluar', 2000000, 'pembelian_lunas', 'aktif', 'Bayar supplier', ?, ?)`
    ).run(today, now, now);

    // Baseline Arus Kas BEFORE any waste
    const akBefore = await callWorker(worker, env, '/api/laporan/arus-kas', {
      token: bos,
      body: { kode_warung: 'PKE', dari: today, sampai: today },
    });
    assert.strictEqual(akBefore.status, 200, 'arus-kas sebelum 200: ' + akBefore.text);

    // Record waste: buang_pagi (3 * 8000 = 24000), basi (10 * 25 = 250), rusak (20 * 25 = 500), tumpah (30 * 25 = 750), makan staf (40 * 25 = 1000)
    await callWorker(worker, env, '/api/semak-pagi/simpan', {
      token: bos,
      body: { kode_warung: 'PKE', aksi: 'selesai', keputusan_sisa: [{ menu_id: 'm_soto', pilih: 'buang' }] },
    });
    for (const [qty, alasan] of [[10, 'basi'], [20, 'rusak'], [30, 'tumpah'], [40, 'makan staf']]) {
      const kr = await callWorker(worker, env, '/api/bahan/kurang', {
        token: bos,
        body: { kode_warung: 'PKE', bahan_id: 'b_minyak', jumlah: qty, alasan },
      });
      assert.strictEqual(kr.status, 200, `kurang ${alasan} 200: ${kr.text}`);
    }

    // Laba Rugi AFTER waste
    const lr = await callWorker(worker, env, '/api/laporan/laba-rugi', {
      token: bos,
      body: { kode_warung: 'PKE', dari: today, sampai: today },
    });
    assert.strictEqual(lr.status, 200, 'laba-rugi 200: ' + lr.text);
    const d = lr.json;
    assert.strictEqual(d.pembelian_bahan_dikecualikan, true, 'pembelian tetap dikecualikan agar tidak dobel hitung');
    assert.strictEqual(d.total_biaya_sen, 500000, 'total_biaya_sen murni dari tabel biaya');
    assert.strictEqual(d.kerugian_buang_sen, (24000 + 250 + 500) * 100, 'kerugian buang = buang_pagi + basi + rusak');
    assert.strictEqual(d.kerugian_tumpah_sen, 750 * 100, 'tumpah terpisah');
    assert.strictEqual(d.kerugian_makan_staf_sen, 1000 * 100, 'makan staf terpisah');
    assert.strictEqual(d.total_kerugian_stok_sen, (24000 + 250 + 500 + 750 + 1000) * 100);
    assert.strictEqual(
      d.laba_bersih_sen,
      d.laba_kotor_sen - d.total_biaya_sen - d.total_kerugian_stok_sen,
      'laba bersih berkurang sebesar biaya + seluruh kerugian stok'
    );
    assert.strictEqual(d.rincian_kerugian.length, 5, '5 baris rincian kerugian');
    for (const r of d.rincian_kerugian) {
      assert.ok(r.tanggal && r.nama && r.jumlah > 0 && r.nilai_sen > 0 && r.alasan, 'rincian lengkap: ' + JSON.stringify(r));
    }

    // Arus Kas AFTER waste MUST be strictly unchanged
    const akAfter = await callWorker(worker, env, '/api/laporan/arus-kas', {
      token: bos,
      body: { kode_warung: 'PKE', dari: today, sampai: today },
    });
    assert.strictEqual(akAfter.status, 200);
    assert.deepStrictEqual(akAfter.json, akBefore.json, 'Arus Kas sama persis sebelum dan sesudah pencatatan buang');
  });

  await runTest('5. Tiga bahasa paritas penuh, cache sw.js kasirmudah-v81, dan batasan UI terjaga', async () => {
    const ms = loadDict('lang-ms.js');
    const id = loadDict('lang-id.js');
    const en = loadDict('lang-en.js');
    const kMs = Object.keys(ms).sort();
    const kId = Object.keys(id).sort();
    const kEn = Object.keys(en).sort();
    assert.strictEqual(kMs.length, kId.length, 'jumlah kunci ms === id');
    assert.strictEqual(kMs.length, kEn.length, 'jumlah kunci ms === en');
    assert.deepStrictEqual(kMs, kId, 'kunci ms dan id identik');
    assert.deepStrictEqual(kMs, kEn, 'kunci ms dan en identik');

    const newKeys = [
      'ambang_menipis_lbl', 'ambang_menipis_ph', 'ambang_menipis_info', 'ambang_menipis_tidak_valid',
      'nilai_rugi_lbl', 'semak_nilai_rugi_buang', 'semak_angka_fizikal_err', 'semak_pagi_selesai',
      'harga_bahan_diperbarui', 'gagal_ubah_harga_bahan', 'stok_porsi_awal_bulat_err', 'tukar_cara_berhasil',
      'pmb_sup_baru_opt', 'pmb_sup_baru_nama_lbl', 'pmb_bahan_baru_opt',
      'lap_lr_kerugian_judul', 'lap_lr_kerugian_buang', 'lap_lr_kerugian_tumpah',
      'lap_lr_kerugian_makan_staf', 'lap_lr_buka_rincian_rugi', 'lap_lr_tutup_rincian_rugi',
      'lap_lr_nota_kerugian', 'alasan_buang_pagi',
    ];
    for (const k of newKeys) {
      assert.ok(ms[k] && id[k] && en[k], `kunci baru ${k} wajib ada di 3 kamus`);
    }

    const sw = read('sw.js');
    assert.ok(sw.includes("const CACHE = 'kasirmudah-v81';"), 'sw.js wajib kasirmudah-v81');
    const stokJs = read('bos-stok.js');
    assert.ok(!stokJs.includes('Tambah Stok'), 'bos-stok.js tidak boleh mengandung Tambah Stok');
    const biayaJs = read('bos-biaya.js');
    assert.ok(biayaJs.includes('lrRincianKerugianBody') && biayaJs.includes('toggleRincianKerugianLR'), 'rincian kerugian bisa dibuka di Laba Rugi');
  });

  console.log(`\nHASIL paket-e-stok-beli-rugi: ${passed}/${passed + failed} lulus`);
  if (failed > 0) process.exit(1);
  } finally {
    globalThis.Date = RealDate;
  }
})();
