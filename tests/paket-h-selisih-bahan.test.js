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

function loadBosStokSandbox() {
  const els = new Map();
  for (const id of [
    'selisihBahanBody', 'selSelisihOpnameAwal', 'selSelisihOpnameAkhir',
    'inSelisihAmbangPct', 'filterMovTipe', 'filterMovBahan', 'filterMovMenu',
    'filterMovJenis', 'filterMovDari', 'filterMovSampai', 'inCariRiwayatStokSemua',
    'listRiwayatStokSemua', 'movReportRingkasan',
  ]) {
    els.set(id, makeFakeEl(id));
  }
  const calls = [];
  const sandbox = {
    console,
    Math, Number, String, Array, Object, Map, Set, BigInt, Boolean,
    document: { getElementById: (id) => els.get(id) || null },
    localStorage: { getItem: () => null, setItem: () => {} },
    window: null,
    KODE: 'PKH',
    db: { menus: [] },
    stokRuangRows: [{ id: 'm1', nama: 'Menu 1' }],
    stokBahanRows: [{ id: 'b_kopi', nama: 'Kopi' }],
    TT: (_k, fb) => fb || _k,
    FM: (n) => 'Rp' + Number(n).toFixed(2),
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    formatAngkaStok: (v) => String(v),
    labelSatuanLayar: (s) => s,
    normalisasiSatuanLayar: (s) => String(s || '').trim().toLowerCase(),
    SATUAN_BAHAN_LIST: ['gram', 'kilo', 'ml', 'liter', 'pcs'],
    SATUAN_BAHAN_INFO: {
      gram: { keluarga: 'berat', faktor: 1n },
      kilo: { keluarga: 'berat', faktor: 1000n },
      ml: { keluarga: 'volume', faktor: 1n },
      liter: { keluarga: 'volume', faktor: 1000n },
      pcs: { keluarga: 'pcs', faktor: 1n },
    },
    BASIS_SCALE_DIGITS_LAYAR: 6,
    localeTanggalBos: () => 'id-ID',
    tzWarung: () => 'Asia/Jakarta',
    tampilFeedbackBos: () => {},
    KMRiwayatLipat: {
      hitung: () => ({ barHidden: true, aksiHidden: true, meta: '', toggleText: '', closeText: '', showToggle: false, showClose: false, limit: 5, expanded: false, cariKosong: false }),
      terapkanKontrol: () => {},
      tutup: () => 5,
    },
    apiPost: async (url, payload) => {
      calls.push({ url, payload });
      return { ok: true, rows: [], ringkasan: { jumlah: 0 } };
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('bos-stok.js'), sandbox, { filename: 'bos-stok.js' });
  return { sandbox, els, calls };
}

function setupWorkerEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(read('schema.sql'));
  const t0 = '2026-12-01T01:00:00.000Z';
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, katalog, created_at, updated_at)
     VALUES ('lic_h', 'PKH', 'Warung Paket H', 'h@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, ?, ?)`
  ).run(t0, t0);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('set_tz_h', 'tz_PKH', 'Asia/Jakarta', ?, ?)`).run(t0, t0);
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_h1', 'PKH', 'Dapur Utama', ?, ?)`).run(t0, t0);

  // Bahan:
  // - b_kopi (gram, harga 100/g) — lengkap di awal & akhir, selisih besar
  // - b_susu (ml, harga 20/ml) — lengkap di awal & akhir, selisih kecil/nol
  // - b_gula (gram, harga 10/g) — hanya ada di opname akhir (belum lengkap)
  // - b_garam (gram, stok NULL) — modal saja, harus dikecualikan total
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_kopi', 'PKH', 'Kopi', 'gram', 800, 100, 100, ?, ?)`).run(t0, t0);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_susu', 'PKH', 'Susu', 'ml', 1000, 20, 100, ?, ?)`).run(t0, t0);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_gula', 'PKH', 'Gula', 'gram', 500, 10, 50, ?, ?)`).run(t0, t0);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES ('b_garam', 'PKH', 'Garam Modal', 'gram', NULL, 5, 50, ?, ?)`).run(t0, t0);

  // Menus: resep & porsi
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_latte', 'PKH', 'Latte', 25000, 8000, 'dp_h1', 'Minuman', 0, 'resep', 0, ?, ?)`).run(t0, t0);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_nasi', 'PKH', 'Nasi Porsi', 15000, 6000, 'dp_h1', 'Makanan', 10, 'porsi', 0, ?, ?)`).run(t0, t0);

  const kv = makeMockKv();
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: kv, APP_ENV: 'test' };
  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos_h', JSON.stringify({ kode_warung: 'PKH', peran: 'bos', nama: 'Bos H', expiresAt }));
  }
  return { sqlite, env, seedSessions, bos: 'tok_bos_h' };
}

function loadDict(file) {
  const code = read(file);
  const ctx = { window: { KAMUS_KASIRMUDAH: {}, registerBahasa(l, d) { this.KAMUS_KASIRMUDAH[l] = d; } } };
  vm.runInNewContext(code, ctx);
  const lang = Object.keys(ctx.window.KAMUS_KASIRMUDAH)[0];
  return ctx.window.KAMUS_KASIRMUDAH[lang];
}

(async () => {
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

  await runTest('1. Belum ada opname: status belum_ada_opname & UI arahkan ke Stok Opname', async () => {
    const { env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();
    const res = await callWorker(worker, env, '/api/stok/laporan-selisih', {
      token: bos,
      body: { kode_warung: 'PKH' },
    });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.status_periode, 'belum_ada_opname');
    assert.strictEqual(res.json.rows.length, 0);

    const { sandbox, els } = loadBosStokSandbox();
    sandbox.renderLaporanSelisihBahanBos(res.json);
    assert.ok(els.get('selisihBahanBody').innerHTML.includes('bukaModalOpnameBos()'), 'harus menampilkan tombol ke Stok Opname');
  });

  await runTest('2. Periode pertama (1 opname bahan): hitung dari stok awal tercatat & ditandai periode_pertama', async () => {
    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();

    // Stok awal b_kopi = 1000
    sqlite.prepare(
      `INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at)
       VALUES ('mv_a1', 'PKH', NULL, 'b_kopi', 'awal', 1000, 0, 1000, 'awal', 'bahan', 'b_kopi', 'bos', 'Bos', NULL, '2026-12-02T01:00:00.000Z')`
    ).run();
    // Penjualan resep Latte: -200g kopi
    sqlite.prepare(
      `INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at)
       VALUES ('mv_j1', 'PKH', 'm_latte', 'b_kopi', 'jual', -200, 1000, 800, 'order', 'order', 'o1', 'kasir', 'Kasir', NULL, '2026-12-03T05:00:00.000Z')`
    ).run();
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, created_at, updated_at)
       VALUES ('o1', 'PKH', 'M1', 'Latte', 'm_latte', 10, 'selesai', '25000', '250000', '2026-12-03T05:00:00.000Z', '2026-12-03T05:00:00.000Z')`
    ).run();
    // Opname pertama: hitung fisik kopi 750 (nyata = 1000 - 750 = 250, teori = 200, selisih = +50)
    sqlite.prepare(
      `INSERT INTO stok_opname (id, kedai, tanggal, oleh_role, oleh_nama, jumlah_item, jumlah_cocok, jumlah_lebih, jumlah_kurang, total_nilai_kurang_sen, total_nilai_lebih_sen, rincian_json, created_at)
       VALUES ('op1', 'PKH', '2026-12-04', 'bos', 'Bos H', 1, 0, 0, 1, 500000, 0, ?, '2026-12-04T10:00:00.000Z')`
    ).run(JSON.stringify([
      { tipe: 'bahan', id: 'b_kopi', nama: 'Kopi', satuan: 'gram', stok_sistem: 800, hitung_fisik: 750, selisih: -50, alasan: 'hilang tidak tahu' },
    ]));

    const res = await callWorker(worker, env, '/api/stok/laporan-selisih', {
      token: bos,
      body: { kode_warung: 'PKH' },
    });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.periode.periode_pertama, true);
    const kopi = res.json.rows.find((x) => x.bahan_id === 'b_kopi');
    assert.ok(kopi);
    assert.strictEqual(kopi.stok_awal, 1000);
    assert.strictEqual(kopi.teori_qty, 200);
    assert.strictEqual(kopi.nyata_qty, 250);
    assert.strictEqual(kopi.selisih_qty, 50);
    assert.strictEqual(kopi.selisih_nilai_sen, 500000);
    assert.strictEqual(kopi.selisih_persen, 25);
    assert.strictEqual(kopi.melebihi_ambang, true);
    // b_susu & b_gula tidak ada di op1 -> tidak_lengkap; b_garam (NULL) dikecualikan total
    const incIds = res.json.tidak_lengkap.map((x) => x.bahan_id);
    assert.ok(incIds.includes('b_susu') && incIds.includes('b_gula'));
    assert.ok(!incIds.includes('b_garam'), 'bahan NULL modal saja tidak boleh muncul');
  });

  await runTest('3. Antar dua opname: teori/nyata/selisih akurat, porsi tidak dobel, ambang, persen biaya bahan, & hanya baca', async () => {
    const { sqlite, env, seedSessions, bos } = setupWorkerEnv();
    await seedSessions();

    // Opname awal: b_kopi = 1000, b_susu = 1000 (b_gula tidak diopname di awal!)
    sqlite.prepare(
      `INSERT INTO stok_opname (id, kedai, tanggal, oleh_role, oleh_nama, jumlah_item, jumlah_cocok, jumlah_lebih, jumlah_kurang, total_nilai_kurang_sen, total_nilai_lebih_sen, rincian_json, created_at)
       VALUES ('op_awal', 'PKH', '2026-12-05', 'bos', 'Bos H', 2, 2, 0, 0, 0, 0, ?, '2026-12-05T08:00:00.000Z')`
    ).run(JSON.stringify([
      { tipe: 'bahan', id: 'b_kopi', nama: 'Kopi', satuan: 'gram', stok_sistem: 1000, hitung_fisik: 1000, selisih: 0, alasan: '' },
      { tipe: 'bahan', id: 'b_susu', nama: 'Susu', satuan: 'ml', stok_sistem: 1000, hitung_fisik: 1000, selisih: 0, alasan: '' },
    ]));

    // Aktivitas selama periode (2026-12-06 s.d. 2026-12-09):
    // - Pembelian kopi +500g, batal pembelian -100g -> net masuk +400g
    // - Penjualan Latte (kira bahan): kopi -300g, retur batal order +50g -> jual net 250g
    // - Kurang bahan kopi (rusak): -50g -> teori kopi = 250 + 50 = 300g
    // - Penjualan Latte (kira bahan): susu -1000ml -> teori susu = 1000ml
    // - Menu kira hidangan (porsi) & buang_pagi porsi (bahan_id = NULL) -> TIDAK ikut!
    const mvInsert = sqlite.prepare(
      `INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at)
       VALUES (?, 'PKH', ?, ?, ?, ?, 0, 0, ?, ?, ?, 'bos', 'Bos', ?, ?)`
    );
    mvInsert.run('m1', null, 'b_kopi', 'masuk', 500, 'beli', 'pembelian', 'pb1', null, '2026-12-06T03:00:00.000Z');
    mvInsert.run('m2', null, 'b_kopi', 'penyesuaian', -100, 'batal beli', 'pembelian_batal', 'pb1', null, '2026-12-06T04:00:00.000Z');
    mvInsert.run('m3', 'm_latte', 'b_kopi', 'jual', -300, 'order', 'order', 'o_lat1', null, '2026-12-07T03:00:00.000Z');
    mvInsert.run('m4', 'm_latte', 'b_kopi', 'retur', 50, 'retur', 'order', 'o_lat_ret', null, '2026-12-07T04:00:00.000Z');
    mvInsert.run('m5', null, 'b_kopi', 'penyesuaian', -50, 'rusak', 'kurang_bahan', 'b_kopi', 500000, '2026-12-08T03:00:00.000Z');
    mvInsert.run('m6', 'm_latte', 'b_susu', 'jual', -1000, 'order', 'order', 'o_lat1', null, '2026-12-07T03:00:00.000Z');
    // Porsi sale & buang pagi (bahan_id NULL) -> must be ignored
    mvInsert.run('m7', 'm_nasi', null, 'jual', -5, 'order', 'order', 'o_nasi1', null, '2026-12-07T05:00:00.000Z');
    mvInsert.run('m8', 'm_nasi', null, 'penyesuaian', -2, 'buang', 'buang_pagi', 'm_nasi', 1200000, '2026-12-08T05:00:00.000Z');

    // Total penjualan selesai dalam periode = 500.000 (50.000.000 sen)
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, created_at, updated_at)
       VALUES ('o_lat1', 'PKH', 'M1', 'Latte', 'm_latte', 20, 'selesai', '25000', '500000', '2026-12-07T03:00:00.000Z', '2026-12-07T03:00:00.000Z')`
    ).run();

    // Opname akhir:
    // - b_kopi: hitung fisik = 1040 -> nyata = 1000 + 400 - 1040 = 360g (teori 300g, selisih +60g, +20%, +6000 = +600000 sen)
    // - b_susu: hitung fisik = 20 -> nyata = 1000 - 20 = 980ml (teori 1000ml, selisih -20ml, -2%, -400 = -40000 sen)
    // - b_gula: hitung fisik = 500 (TIDAK ada di op_awal -> masuk tidak_lengkap!)
    sqlite.prepare(
      `INSERT INTO stok_opname (id, kedai, tanggal, oleh_role, oleh_nama, jumlah_item, jumlah_cocok, jumlah_lebih, jumlah_kurang, total_nilai_kurang_sen, total_nilai_lebih_sen, rincian_json, created_at)
       VALUES ('op_akhir', 'PKH', '2026-12-10', 'bos', 'Bos H', 3, 1, 0, 2, 640000, 0, ?, '2026-12-10T08:00:00.000Z')`
    ).run(JSON.stringify([
      { tipe: 'bahan', id: 'b_kopi', nama: 'Kopi', satuan: 'gram', stok_sistem: 1050, hitung_fisik: 1040, selisih: -10, alasan: 'hilang tidak tahu' },
      { tipe: 'bahan', id: 'b_susu', nama: 'Susu', satuan: 'ml', stok_sistem: 0, hitung_fisik: 20, selisih: 20, alasan: 'lebih' },
      { tipe: 'bahan', id: 'b_gula', nama: 'Gula', satuan: 'gram', stok_sistem: 500, hitung_fisik: 500, selisih: 0, alasan: '' },
    ]));

    // Snapshot sebelum memanggil laporan (verifikasi strictly read-only)
    const movCountBefore = sqlite.prepare('SELECT COUNT(*) AS c FROM pergerakan_stok').get().c;
    const kopiStokBefore = sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_kopi').stok;
    const lrBefore = await callWorker(worker, env, '/api/laporan/laba-rugi', {
      token: bos,
      body: { kode_warung: 'PKH', dari: '2026-12-05', sampai: '2026-12-10' },
    });

    const res = await callWorker(worker, env, '/api/stok/laporan-selisih', {
      token: bos,
      body: { kode_warung: 'PKH', ambang_persen: 5 },
    });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.periode.periode_pertama, false);
    assert.strictEqual(res.json.periode.tanggal_mulai, '2026-12-05');
    assert.strictEqual(res.json.periode.tanggal_akhir, '2026-12-10');

    // Urut dari selisih nilai terbesar -> Kopi (600000 sen) dulu, Susu (-40000 sen) kedua
    assert.strictEqual(res.json.rows.length, 2);
    assert.strictEqual(res.json.rows[0].bahan_id, 'b_kopi');
    assert.strictEqual(res.json.rows[0].teori_qty, 300);
    assert.strictEqual(res.json.rows[0].nyata_qty, 360);
    assert.strictEqual(res.json.rows[0].selisih_qty, 60);
    assert.strictEqual(res.json.rows[0].selisih_nilai_sen, 600000);
    assert.strictEqual(res.json.rows[0].selisih_persen, 20);
    assert.strictEqual(res.json.rows[0].melebihi_ambang, true);

    assert.strictEqual(res.json.rows[1].bahan_id, 'b_susu');
    assert.strictEqual(res.json.rows[1].teori_qty, 1000);
    assert.strictEqual(res.json.rows[1].nyata_qty, 980);
    assert.strictEqual(res.json.rows[1].selisih_qty, -20);
    assert.strictEqual(res.json.rows[1].selisih_nilai_sen, -40000);
    assert.strictEqual(res.json.rows[1].selisih_persen, -2);
    assert.strictEqual(res.json.rows[1].melebihi_ambang, false);

    // Gula masuk tidak_lengkap, Garam (NULL) tidak muncul sama sekali
    assert.strictEqual(res.json.tidak_lengkap.length, 1);
    assert.strictEqual(res.json.tidak_lengkap[0].bahan_id, 'b_gula');
    assert.strictEqual(res.json.tidak_lengkap[0].keterangan, 'belum_opname_awal');

    // Ringkasan & persen biaya bahan terhadap penjualan periode (500.000 = 50.000.000 sen)
    // Teori nilai = 300*100*100 + 1000*20*100 = 3.000.000 + 2.000.000 = 5.000.000 sen (10% dari 50.000.000)
    // Nyata nilai = 360*100*100 + 980*20*100 = 3.600.000 + 1.960.000 = 5.560.000 sen (11.12% dari 50.000.000)
    const rg = res.json.ringkasan;
    assert.strictEqual(rg.total_nilai_teori_sen, 5000000);
    assert.strictEqual(rg.total_nilai_nyata_sen, 5560000);
    assert.strictEqual(rg.total_selisih_nilai_sen, 560000);
    assert.strictEqual(rg.total_selisih_persen, 11.2);
    assert.strictEqual(rg.penjualan_periode_sen, 50000000);
    assert.strictEqual(rg.biaya_bahan_teori_persen, 10);
    assert.strictEqual(rg.biaya_bahan_nyata_persen, 11.12);

    // Ambang kustom 25% -> kopi (+20%) tidak ditandai lagi
    const resAmb = await callWorker(worker, env, '/api/stok/laporan-selisih', {
      token: bos,
      body: { kode_warung: 'PKH', ambang_persen: 25 },
    });
    assert.strictEqual(resAmb.json.rows[0].melebihi_ambang, false);

    // Verifikasi strictly read-only: stok, pergerakan_stok, dan Laba Rugi tidak berubah!
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM pergerakan_stok').get().c, movCountBefore);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_kopi').stok, kopiStokBefore);
    const lrAfter = await callWorker(worker, env, '/api/laporan/laba-rugi', {
      token: bos,
      body: { kode_warung: 'PKH', dari: '2026-12-05', sampai: '2026-12-10' },
    });
    assert.strictEqual(lrAfter.json.laba_bersih_sen, lrBefore.json.laba_bersih_sen);
  });

  await runTest('4. Drill-down UI bukaPergerakanItemBos mengirim rentang tanggal periode laporan selisih', async () => {
    const { sandbox, els, calls } = loadBosStokSandbox();
    await sandbox.bukaPergerakanItemBos('bahan', 'b_kopi', '2026-12-05', '2026-12-10');
    assert.strictEqual(els.get('filterMovTipe').value, 'bahan');
    assert.strictEqual(els.get('filterMovBahan').value, 'b_kopi');
    assert.strictEqual(els.get('filterMovDari').value, '2026-12-05');
    assert.strictEqual(els.get('filterMovSampai').value, '2026-12-10');
    const movCall = calls.find((c) => c.url === '/api/stok/riwayat');
    assert.ok(movCall);
    assert.strictEqual(movCall.payload.bahan_id, 'b_kopi');
    assert.strictEqual(movCall.payload.dari, '2026-12-05');
    assert.strictEqual(movCall.payload.sampai, '2026-12-10');
  });

  await runTest('5. Tiga bahasa paritas penuh (2156 kunci), tanpa porsi MY / portion EN, dan cache sw.js kasirmudah-v68', async () => {
    const ms = loadDict('lang-ms.js');
    const id = loadDict('lang-id.js');
    const en = loadDict('lang-en.js');
    const msKeys = Object.keys(ms).sort();
    const idKeys = Object.keys(id).sort();
    const enKeys = Object.keys(en).sort();
    assert.strictEqual(msKeys.length, 2156);
    assert.deepStrictEqual(msKeys, idKeys, 'kunci MS dan ID wajib sama');
    assert.deepStrictEqual(enKeys, idKeys, 'kunci EN dan ID wajib sama');
    for (const k of msKeys) {
      assert.ok(!/\bporsi\b/i.test(String(ms[k])), `lang-ms.js tidak boleh mengandung porsi di ${k}`);
    }
    for (const k of enKeys) {
      assert.ok(!/\bportion(s)?\b/i.test(String(en[k])), `lang-en.js tidak boleh mengandung portion di ${k}`);
    }
    assert.ok(!read('bos-stok.js').includes('Tambah Stok'), 'bos-stok.js tidak boleh memuat Tambah Stok');
    assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v68';"), 'sw.js wajib kasirmudah-v68');
  });

  console.log(`\nPAKET-H: ${passed} PASS, ${failed} FAIL`);
  if (failed > 0) process.exit(1);
})();
