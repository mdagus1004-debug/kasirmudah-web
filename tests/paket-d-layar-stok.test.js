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
    value: '',
    hidden: false,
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
    getAttribute(k) { return attrs.get(k) ?? null; },
  };
}

function loadBosStokSandbox() {
  const ids = [
    'stokPerluTindakanList',
    'badgeStokTabPorsi',
    'badgeStokTabBahan',
    'btnStokTabPorsi',
    'btnStokTabBahan',
    'stokPanelPorsi',
    'stokPanelBahan',
    'listStokMenu',
    'inCariStok',
    'listStokTidakHitung',
    'stokTidakHitungSection',
    'listBahanStok',
    'inCariBahan',
    'listBahanResepTanpaBahan',
    'stokSheetTitle',
    'stokSheetSub',
    'stokSheetTambahWrap',
    'stokSheetAturWrap',
    'stokSheetHargaBeliWrap',
    'lblTambahHargaBeli',
    'inTambahHargaBeli',
    'inTambahJumlahStok',
    'inTambahSebabPilih',
    'inTambahSebabLain',
    'stokSheetErr',
    'modalStokBos',
    'stokQuick1',
    'stokQuick2',
    'stokQuick3',
  ];
  const els = new Map(ids.map((id) => [id, makeFakeEl(id)]));
  els.get('stokPanelBahan').classList.add('hidden');
  els.get('btnStokTabPorsi').classList.add('active');

  const sandbox = {
    console,
    Math,
    Date,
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
    KODE: 'PKD',
    db: { menus: [] },
    stokRuangRows: [],
    stokBahanRows: [],
    TT: (_k, fb) => fb,
    FM: (n) => 'Rp' + String(n),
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
    KMRiwayatLipat: { hitung: () => ({ barHidden: true, aksiHidden: true, meta: '', toggleText: '', closeText: '', showToggle: false, showClose: false, limit: 5, expanded: false, cariKosong: false }), terapkanKontrol: () => {} },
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
     VALUES ('lic_d', 'PKD', 'Warung Paket D', 'd@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, ?, ?)`
  ).run(now, now);
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_d1', 'PKD', 'Dapur Utama', ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES ('b_santan', 'PKD', 'Santan', 'ml', 500, 10, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES ('b_garam', 'PKD', 'Garam', 'gram', NULL, 5, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_lodeh', 'PKD', 'Sayur Lodeh', 15000, 5000, 'dp_d1', 'Makanan', 0, 'resep', 0, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES ('m_nasgor', 'PKD', 'Nasi Goreng', 18000, 7000, 'dp_d1', 'Makanan', 3, 'porsi', 0, ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES ('r_1', 'PKD', 'm_lodeh', 'b_santan', 100, 'ml', ?, ?)`).run(now, now);
  sqlite.prepare(`INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES ('r_2', 'PKD', 'm_nasgor', 'b_santan', 50, 'ml', ?, ?)`).run(now, now);

  const kv = makeMockKv();
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: kv, APP_ENV: 'test' };
  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos_d', JSON.stringify({ kode_warung: 'PKD', peran: 'bos', nama: 'Bos D', expiresAt }));
    await kv.put('shop_sess:tok_dap_d', JSON.stringify({ kode_warung: 'PKD', peran: 'dapur', nama: 'Dapur D', expiresAt }));
  }
  return { sqlite, env, seedSessions, bos: 'tok_bos_d', dapur: 'tok_dap_d' };
}

async function runTest(name, fn) {
  await fn();
  console.log('PASS:', name);
}

(async () => {
  const stokMod = await import(pathToFileURL(path.join(ROOT, 'worker/stok.mjs')).href);
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;

  await runTest('1. Backend: alasan basi diterima di POST /api/bahan/kurang dan /api/bahan/list menyertakan menu_resep untuk bos saja', async () => {
    assert.ok(stokMod.ALASAN_KURANG_BAHAN_LIST.includes('basi'), 'ALASAN_KURANG_BAHAN_LIST wajib berisi basi');
    const { sqlite, env, seedSessions, bos, dapur } = setupWorkerEnv();
    await seedSessions();

    const kurangRes = await callWorker(worker, env, '/api/bahan/kurang', {
      token: bos,
      body: { kode_warung: 'PKD', bahan_id: 'b_santan', jumlah: 100, alasan: 'basi', catatan: 'berubah bau' },
    });
    assert.strictEqual(kurangRes.status, 200, kurangRes.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get('b_santan').stok, 400);
    const mov = sqlite.prepare("SELECT sebab, jenis FROM pergerakan_stok WHERE bahan_id = 'b_santan' ORDER BY created_at DESC LIMIT 1").get();
    assert.strictEqual(mov.jenis, 'penyesuaian');
    assert.ok(mov.sebab.includes('basi'), 'sebab riwayat wajib mencatat basi');

    const listBos = await callWorker(worker, env, '/api/bahan/list', {
      token: bos,
      body: { kode_warung: 'PKD' },
    });
    assert.strictEqual(listBos.status, 200, listBos.text);
    const santanBos = listBos.json.rows.find((x) => x.id === 'b_santan');
    assert.ok(Array.isArray(santanBos.menu_resep), 'bos /api/bahan/list wajib punya menu_resep');
    assert.deepStrictEqual(santanBos.menu_resep.map((m) => m.nama), ['Sayur Lodeh'], 'hanya menu cara_stok resep yang masuk menu_resep');

    const listDapur = await callWorker(worker, env, '/api/bahan/list', {
      token: dapur,
      body: { kode_warung: 'PKD' },
    });
    assert.strictEqual(listDapur.status, 200, listDapur.text);
    const santanDapur = listDapur.json.rows.find((x) => x.id === 'b_santan');
    assert.strictEqual(santanDapur.menu_resep, undefined, 'dapur /api/bahan/list tetap minimal tanpa menu_resep');
  });

  await runTest('2. Perlu Tindakan: kosong tampil ringkas semua aman, dan badge tab tersembunyi', async () => {
    const { sandbox, els } = loadBosStokSandbox();
    sandbox.stokBahanRows = [
      { id: 'b1', nama: 'Beras', satuan: 'kilo', stok: 10, harga_beli: 14000, menu_resep: [{ id: 'mR1', nama: 'Nasi Uduk' }] },
      { id: 'b2', nama: 'Garam', satuan: 'gram', stok: null, harga_beli: 1000, menu_resep: [] },
      { id: 'b3', nama: 'Minyak', satuan: 'liter', stok: 0, harga_beli: 18000, menu_resep: [] },
    ];
    sandbox.stokRuangRows = [
      { id: 'm1', nama: 'Ayam Bakar', cara_stok: 'porsi', stok: 12, ditandai_habis: 0 },
      { id: 'm2', nama: 'Teh Tawar', cara_stok: 'tidak', stok: null, ditandai_habis: 0 },
    ];
    sandbox.renderPerluTindakanStok();
    assert.ok(els.get('stokPerluTindakanList').innerHTML.includes('stok-all-clear'));
    assert.ok(els.get('badgeStokTabPorsi').classList.contains('hidden'));
    assert.ok(els.get('badgeStokTabBahan').classList.contains('hidden'));
  });

  await runTest('3. Perlu Tindakan: bahan minus, bahan 0 dipakai resep, porsi habis/menipis, ditandai habis manual (siapa+jam), dan badge angka tab', async () => {
    const { sandbox, els } = loadBosStokSandbox();
    sandbox.stokBahanRows = [
      { id: 'bMin', nama: 'Ayam Mentah', satuan: 'kilo', stok: -2, harga_beli: 35000, menu_resep: [{ id: 'mR1', nama: 'Soto Ayam' }] },
      { id: 'bZero', nama: 'Santan', satuan: 'ml', stok: 0, harga_beli: 15, menu_resep: [{ id: 'mR2', nama: 'Sayur Lodeh' }] },
      { id: 'bZeroNoResep', nama: 'Merica', satuan: 'gram', stok: 0, harga_beli: 50, menu_resep: [] },
    ];
    sandbox.stokRuangRows = [
      { id: 'mP0', nama: 'Rendang', cara_stok: 'porsi', stok: 0, ditandai_habis: 0 },
      { id: 'mP3', nama: 'Gudeg', cara_stok: 'porsi', stok: 3, ditandai_habis: 0 },
      { id: 'mMan', nama: 'Es Cendol', cara_stok: 'porsi', stok: 10, ditandai_habis: 1, ditandai_habis_oleh: 'Kasir Andi', ditandai_habis_pada: '2026-12-24T04:30:00Z' },
      { id: 'mR1', nama: 'Soto Ayam', cara_stok: 'resep', cukup_porsi: 0, dari_bahan: true, ditandai_habis: 0 },
      { id: 'mR2', nama: 'Sayur Lodeh', cara_stok: 'resep', cukup_porsi: 0, dari_bahan: true, ditandai_habis: 1, ditandai_habis_oleh: 'Bos D', ditandai_habis_pada: '2026-12-24T05:15:00Z' },
    ];
    sandbox.renderPerluTindakanStok();
    const html = els.get('stokPerluTindakanList').innerHTML;

    assert.ok(html.includes('data-tipe="bahan_minus"') && html.includes('Ayam Mentah') && html.includes('Catat Pembelian'));
    assert.ok(html.includes('data-tipe="bahan_habis_resep"') && html.includes('Santan') && html.includes('Sayur Lodeh') && html.includes('Catat Pembelian'));
    assert.ok(!html.includes('Merica'), 'bahan 0 tanpa menu resep tidak masuk Perlu Tindakan');
    assert.ok(html.includes('data-tipe="porsi_habis"') && html.includes('Rendang') && html.includes('Masak Lagi'));
    assert.ok(html.includes('data-tipe="porsi_menipis"') && html.includes('Gudeg') && html.includes('Masak Lagi'));
    assert.ok(html.includes('data-tipe="ditandai_habis"') && html.includes('Es Cendol') && html.includes('Kasir Andi') && html.includes('11.30') && html.includes('Buka lagi'));
    assert.ok(html.includes('Bos D') && html.includes('12.15'), 'menu resep ditandai habis manual juga tampil dengan siapa & jam');

    // Tab Porsi: Rendang (0) + Gudeg (3) + Es Cendol (manual) = 3
    assert.strictEqual(els.get('badgeStokTabPorsi').textContent, '3');
    assert.strictEqual(els.get('badgeStokTabPorsi').classList.contains('hidden'), false);
    // Tab Bahan: Ayam Mentah (minus) + Santan (0 dipakai resep) + Sayur Lodeh (resep manual) = 3
    assert.strictEqual(els.get('badgeStokTabBahan').textContent, '3');
    assert.strictEqual(els.get('badgeStokTabBahan').classList.contains('hidden'), false);
  });

  await runTest('4. Tab Porsi Siap & Bahan: menu resep tidak tampil sebagai angka stok, modal saja beda tampilan dari nol, tab berpindah benar', async () => {
    const { sandbox, els } = loadBosStokSandbox();
    sandbox.stokBahanRows = [
      { id: 'bMin', nama: 'Cabai', satuan: 'gram', stok: -50, harga_beli: 100, menu_resep: [{ id: 'mR1', nama: 'Sambal Matah', ditandai_habis: 0 }] },
      { id: 'b0', nama: 'Bawang', satuan: 'gram', stok: 0, harga_beli: 50, menu_resep: [] },
      { id: 'bKosong', nama: 'Garam Halus', satuan: 'gram', stok: null, harga_beli: 20, menu_resep: [] },
    ];
    sandbox.stokRuangRows = [
      { id: 'mP', nama: 'Nasi Kuning', cara_stok: 'porsi', stok: 8, ditandai_habis: 0 },
      { id: 'mT', nama: 'Air Putih', cara_stok: 'tidak', stok: null, ditandai_habis: 0 },
      { id: 'mR1', nama: 'Sambal Matah', cara_stok: 'resep', cukup_porsi: 4, dari_bahan: true, ditandai_habis: 0 },
      { id: 'mR0', nama: 'Soto Banjar', cara_stok: 'resep', cukup_porsi: 0, dari_bahan: false, ditandai_habis: 0 },
    ];

    sandbox.renderRuangStok();
    const porsiHtml = els.get('listStokMenu').innerHTML;
    assert.ok(porsiHtml.includes('Nasi Kuning') && porsiHtml.includes('Masak Lagi'));
    assert.ok(!porsiHtml.includes('Sambal Matah'), 'menu resep tidak boleh tampil di daftar angka Porsi Siap');
    assert.ok(!porsiHtml.includes('Soto Banjar'), 'menu resep tanpa bahan tidak boleh tampil di daftar angka Porsi Siap');
    assert.ok(!porsiHtml.includes('Air Putih'), 'menu tidak dihitung tampil terpisah');
    assert.ok(!porsiHtml.includes('Tambah Stok'));

    const tidakHtml = els.get('listStokTidakHitung').innerHTML;
    assert.ok(tidakHtml.includes('Air Putih'));
    assert.ok(!tidakHtml.includes('stok-qty-big'), 'menu tidak dihitung tanpa angka stok');

    sandbox.renderDaftarBahan();
    const bahanHtml = els.get('listBahanStok').innerHTML;
    assert.ok(bahanHtml.includes('PERLU DITINDAKLANJUTI'));
    assert.ok(bahanHtml.includes('HABIS'));
    assert.ok(bahanHtml.includes('stok-bahan-kosong-pill') && bahanHtml.includes('Modal saja'));
    assert.ok(bahanHtml.includes('Catat Pembelian') && bahanHtml.includes('Kurang Bahan'));
    assert.ok(bahanHtml.includes('Sambal Matah') && bahanHtml.includes('Menu resep kurang bahan ini'));
    assert.ok(!bahanHtml.includes('4 porsi'), 'menu resep tidak ditampilkan sebagai angka stok pada bahan');

    const tanpaHtml = els.get('listBahanResepTanpaBahan').innerHTML;
    assert.ok(tanpaHtml.includes('Soto Banjar') && tanpaHtml.includes('Rincian'));

    // Switching tabs
    sandbox.pilihTabStokBos('bahan');
    assert.ok(els.get('stokPanelPorsi').classList.contains('hidden'));
    assert.ok(!els.get('stokPanelBahan').classList.contains('hidden'));
    assert.strictEqual(els.get('btnStokTabBahan').getAttribute('aria-selected'), 'true');
    sandbox.pilihTabStokBos('porsi');
    assert.ok(!els.get('stokPanelPorsi').classList.contains('hidden'));
    assert.ok(els.get('stokPanelBahan').classList.contains('hidden'));

    // Sheet titles use Masak Lagi & Catat Pembelian
    sandbox.bukaSheetTambahStok('mP');
    assert.strictEqual(els.get('stokSheetTitle').textContent, 'Masak Lagi');
    sandbox.bukaSheetTambahBahan('b0');
    assert.strictEqual(els.get('stokSheetTitle').textContent, 'Catat Pembelian');
  });

  await runTest('5. Pemeriksaan statis: HTML alasan basi, tidak ada Tambah Stok di layar Stok, dan cache kasirmudah-v68', async () => {
    const bosHtml = read('bos.html');
    const stokStart = bosHtml.indexOf('<div id="bosStok"');
    const stokEnd = bosHtml.indexOf('<div id="bosGrow"', stokStart);
    const stokSection = bosHtml.slice(stokStart, stokEnd);
    assert.ok(stokSection.includes('id="stokPerluTindakanCard"'));
    assert.ok(stokSection.includes('id="stokSubTabs"'));
    assert.ok(stokSection.includes('id="stokPanelPorsi"'));
    assert.ok(stokSection.includes('id="stokPanelBahan"'));
    assert.ok(stokSection.includes('id="stokTidakHitungSection"'));
    assert.ok(stokSection.includes('id="btnSemakPagiStok"'));
    assert.ok(!stokSection.includes('Tambah Stok'), 'label lama Tambah Stok tidak boleh ada di layar Stok');

    const modalStart = bosHtml.indexOf('<div id="modalStokBos"');
    const modalEnd = bosHtml.indexOf('<div id="modalBahanBaruBos"', modalStart);
    const modalStokSection = bosHtml.slice(modalStart, modalEnd);
    assert.ok(modalStokSection.includes('Masak Lagi'));
    assert.ok(!modalStokSection.includes('Tambah Stok'));

    const kurangStart = bosHtml.indexOf('<select id="inKurangBahanAlasan">');
    const kurangEnd = bosHtml.indexOf('</select>', kurangStart);
    const kurangSelect = bosHtml.slice(kurangStart, kurangEnd);
    assert.ok(kurangSelect.includes('<option value="basi" data-i18n="alasan_basi">Basi</option>'));

    const bosStokJs = read('bos-stok.js');
    assert.ok(!bosStokJs.includes('Tambah Stok'), 'label lama Tambah Stok tidak boleh ada di bos-stok.js');

    const swJs = read('sw.js');
    assert.ok(swJs.includes("const CACHE = 'kasirmudah-v68';"), 'sw.js wajib kasirmudah-v68');
  });

  console.log('\nHASIL paket-d-layar-stok: 5/5 lulus');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
