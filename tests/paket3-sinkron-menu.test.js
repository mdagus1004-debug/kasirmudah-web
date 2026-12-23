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

async function reqJson(worker, env, method, urlPath, { body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  const res = await worker.fetch(
    new Request('https://test.local' + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} }
  );
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const DB = makeSqliteD1(sqlite);
  const ADMIN_KV = makeMockKv();
  return { sqlite, env: { DB, ADMIN_KV } };
}

function seedLicense(sqlite, { kode, nama, email, indukKode = '', maxMenu = 100, tier = 'RM 99', pinBos = '1234' }) {
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, status, induk_kode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 10, 10, 10, 10, 20, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, email, pinBos, '2029-12-31', tier, 'bulanan', maxMenu, 'aktif', indukKode, now, now);
}

let tokSeq = 1;
async function makeSession(env, kode, peran, nama = 'Tester') {
  const tok = 'tok_' + kode + '_' + peran + '_' + (tokSeq++);
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
  return tok;
}

function seedMenu(sqlite, { id, kedai, nama, harga, modal = 0, stok = 0, caraStok = 'porsi', kategori = 'Makanan', dapur = 'Dapur Utama' }) {
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)'
  ).run(id, kedai, nama, harga, modal, dapur, kategori, stok, '', caraStok, now, now);
}

async function runTests() {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const tests = [];
  const t = (name, fn) => tests.push({ name, fn });

  t('1. Preview mencocokkan menu berdasarkan nama (case-insensitive trim) & default centang harga beda = false', async () => {
    const { sqlite, env } = createEnv();
    const bosToken = await (async () => {
      seedLicense(sqlite, { kode: 'SRC-01', nama: 'Pusat', email: 'bos@toko.my' });
      seedLicense(sqlite, { kode: 'DST-01', nama: 'Cabang A', email: 'bos@toko.my', indukKode: 'SRC-01' });
      return await makeSession(env, 'SRC-01', 'bos', 'Bos');
    })();

    // Menu di sumber
    seedMenu(sqlite, { id: 'm_baru_1', kedai: 'SRC-01', nama: 'Ayam Geprek', harga: 15, modal: 7, stok: 20 });
    seedMenu(sqlite, { id: 'm_beda_1', kedai: 'SRC-01', nama: '  Nasi Goreng  ', harga: 14, modal: 6, stok: 15 });
    seedMenu(sqlite, { id: 'm_sama_1', kedai: 'SRC-01', nama: 'Teh Tarik', harga: 5, modal: 2, stok: 30 });

    // Menu di tujuan
    seedMenu(sqlite, { id: 't_beda_1', kedai: 'DST-01', nama: 'nasi goreng', harga: 12, modal: 5, stok: 42 });
    seedMenu(sqlite, { id: 't_sama_1', kedai: 'DST-01', nama: 'Teh Tarik', harga: 5, modal: 2, stok: 10 });
    seedMenu(sqlite, { id: 't_only_1', kedai: 'DST-01', nama: 'Menu Khas Cabang', harga: 20, modal: 9, stok: 8 });

    const r = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/preview', {
      token: bosToken,
      body: { kode_warung: 'SRC-01', kode_tujuan: 'DST-01' },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.ok, true);
    assert.strictEqual(r.data.baru.length, 1);
    assert.strictEqual(r.data.baru[0].nama, 'Ayam Geprek');
    assert.strictEqual(r.data.baru[0].default_checked, true);

    assert.strictEqual(r.data.harga_beda.length, 1);
    assert.strictEqual(r.data.harga_beda[0].source_id, 'm_beda_1');
    assert.strictEqual(r.data.harga_beda[0].harga_tujuan, 12);
    assert.strictEqual(r.data.harga_beda[0].harga_asal, 14);
    assert.strictEqual(r.data.harga_beda[0].modal_tujuan, 5);
    assert.strictEqual(r.data.harga_beda[0].modal_asal, 6);
    assert.strictEqual(r.data.harga_beda[0].stok_tujuan, 42);
    assert.strictEqual(r.data.harga_beda[0].default_checked, false);

    assert.strictEqual(r.data.sama_count, 1);
    assert.strictEqual(r.data.hanya_tujuan_count, 1);
  });

  t('2. Menu baru terpilih ditambah (stok 0, modal ikut); menu baru tidak terpilih tidak ditambah', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, { kode: 'SRC-02', nama: 'Pusat', email: 'bos@toko.my' });
    seedLicense(sqlite, { kode: 'DST-02', nama: 'Cabang B', email: 'bos@toko.my', indukKode: 'SRC-02' });
    const bosToken = await makeSession(env, 'SRC-02', 'bos', 'Bos');

    seedMenu(sqlite, { id: 'm_pilih', kedai: 'SRC-02', nama: 'Sate Ayam', harga: 18, modal: 8.5, stok: 50 });
    seedMenu(sqlite, { id: 'm_skip', kedai: 'SRC-02', nama: 'Soto Banjar', harga: 16, modal: 7, stok: 30 });

    const r = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'SRC-02', kode_tujuan: 'DST-02', selected_source_ids: ['m_pilih'] },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.ditambah, 1);
    assert.strictEqual(r.data.diperbarui, 0);

    const rows = sqlite.prepare('SELECT * FROM menus WHERE kedai = ?').all('DST-02');
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].nama, 'Sate Ayam');
    assert.strictEqual(rows[0].harga, 18);
    assert.strictEqual(rows[0].modal, 8.5);
    assert.strictEqual(rows[0].stok, 0);
    assert.strictEqual(rows[0].cara_stok, 'porsi');
  });

  t('3. Menu harga beda terpilih berubah (harga & modal manual ikut); yang tidak terpilih tetap beda', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, { kode: 'SRC-03', nama: 'Pusat', email: 'bos@toko.my' });
    seedLicense(sqlite, { kode: 'DST-03', nama: 'Cabang C', email: 'bos@toko.my', indukKode: 'SRC-03' });
    const bosToken = await makeSession(env, 'SRC-03', 'bos', 'Bos');

    seedMenu(sqlite, { id: 's_mie', kedai: 'SRC-03', nama: 'Mie Goreng', harga: 15, modal: 6.25 });
    seedMenu(sqlite, { id: 's_kopi', kedai: 'SRC-03', nama: 'Kopi O', harga: 6, modal: 2 });

    seedMenu(sqlite, { id: 't_mie', kedai: 'DST-03', nama: 'mie goreng', harga: 11, modal: 4, stok: 27 });
    seedMenu(sqlite, { id: 't_kopi', kedai: 'DST-03', nama: 'Kopi O', harga: 4, modal: 1.5, stok: 65 });

    const r = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'SRC-03', kode_tujuan: 'DST-03', selected_source_ids: ['s_mie'] },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.diperbarui, 1);

    const mie = sqlite.prepare('SELECT * FROM menus WHERE id = ?').get('t_mie');
    assert.strictEqual(mie.harga, 15);
    assert.strictEqual(mie.modal, 6.25);
    assert.strictEqual(mie.stok, 27);

    const kopi = sqlite.prepare('SELECT * FROM menus WHERE id = ?').get('t_kopi');
    assert.strictEqual(kopi.harga, 4);
    assert.strictEqual(kopi.modal, 1.5);
    assert.strictEqual(kopi.stok, 65);
  });

  t('4. Stok cabang tujuan tidak berubah & menu khusus cabang tujuan tidak dihapus', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, { kode: 'SRC-04', nama: 'Pusat', email: 'bos@toko.my' });
    seedLicense(sqlite, { kode: 'DST-04', nama: 'Cabang D', email: 'bos@toko.my', indukKode: 'SRC-04' });
    const bosToken = await makeSession(env, 'SRC-04', 'bos', 'Bos');

    seedMenu(sqlite, { id: 's_bakso', kedai: 'SRC-04', nama: 'Bakso', harga: 13, modal: 5, stok: 999 });
    seedMenu(sqlite, { id: 't_bakso', kedai: 'DST-04', nama: 'Bakso', harga: 10, modal: 4, stok: 17 });
    seedMenu(sqlite, { id: 't_unik', kedai: 'DST-04', nama: 'Cendol Khusus', harga: 9, modal: 3, stok: 12 });

    const r = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'SRC-04', kode_tujuan: 'DST-04', selected_source_ids: ['s_bakso'] },
    });
    assert.strictEqual(r.status, 200);

    const bakso = sqlite.prepare('SELECT * FROM menus WHERE id = ?').get('t_bakso');
    assert.strictEqual(bakso.harga, 13);
    assert.strictEqual(bakso.stok, 17, 'stok tujuan tidak boleh berubah');

    const unik = sqlite.prepare('SELECT * FROM menus WHERE id = ?').get('t_unik');
    assert.ok(unik, 'menu khusus tujuan tidak boleh dihapus');
    assert.strictEqual(unik.stok, 12);
    assert.strictEqual(unik.harga, 9);
  });

  t('5. Bahan dan resep tidak ikut disalin; sumber resep tidak menimpa modal manual tujuan', async () => {
    const { sqlite, env } = createEnv();
    const now = new Date().toISOString();
    seedLicense(sqlite, { kode: 'SRC-05', nama: 'Pusat', email: 'bos@toko.my' });
    seedLicense(sqlite, { kode: 'DST-05', nama: 'Cabang E', email: 'bos@toko.my', indukKode: 'SRC-05' });
    const bosToken = await makeSession(env, 'SRC-05', 'bos', 'Bos');

    sqlite.prepare(
      'INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('b_ayam', 'SRC-05', 'Ayam Fillet', 'gram', 5000, 0.03, now, now);

    seedMenu(sqlite, { id: 's_resep_baru', kedai: 'SRC-05', nama: 'Ayam Krispi Resep', harga: 22, modal: 0, caraStok: 'resep' });
    seedMenu(sqlite, { id: 's_resep_ada', kedai: 'SRC-05', nama: 'Steak Resep', harga: 35, modal: 0, caraStok: 'resep' });

    sqlite.prepare(
      'INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('r_1', 'SRC-05', 's_resep_baru', 'b_ayam', 150, 'gram', now, now);
    sqlite.prepare(
      'INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('r_2', 'SRC-05', 's_resep_ada', 'b_ayam', 200, 'gram', now, now);

    seedMenu(sqlite, { id: 't_steak', kedai: 'DST-05', nama: 'Steak Resep', harga: 30, modal: 14, stok: 5, caraStok: 'porsi' });

    const r = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'SRC-05', kode_tujuan: 'DST-05', selected_source_ids: ['s_resep_baru', 's_resep_ada'] },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.bahan_disalin, false);
    assert.strictEqual(r.data.resep_disalin, false);

    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM bahan WHERE kedai = ?').get('DST-05').c, 0);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM rincian_menu WHERE kedai = ?').get('DST-05').c, 0);

    const baruTgt = sqlite.prepare('SELECT * FROM menus WHERE kedai = ? AND nama = ?').get('DST-05', 'Ayam Krispi Resep');
    assert.ok(baruTgt);
    assert.strictEqual(baruTgt.cara_stok, 'porsi');
    assert.strictEqual(baruTgt.modal, 0);
    assert.strictEqual(baruTgt.stok, 0);

    const steakTgt = sqlite.prepare('SELECT * FROM menus WHERE id = ?').get('t_steak');
    assert.strictEqual(steakTgt.harga, 35);
    assert.strictEqual(steakTgt.modal, 14, 'modal manual tujuan tidak ditimpa 0 oleh sumber resep');
    assert.strictEqual(steakTgt.stok, 5);
  });

  t('6. Keamanan: cabang pemilik lain ditolak (403), diri sendiri (400), non-bos (403)', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, { kode: 'OWN-A', nama: 'Toko A', email: 'a@toko.my' });
    seedLicense(sqlite, { kode: 'OTHER-B', nama: 'Toko Orang Lain', email: 'b@lain.my' });
    const bosToken = await makeSession(env, 'OWN-A', 'bos', 'Bos A');
    const kasirToken = await makeSession(env, 'OWN-A', 'kasir', 'Kasir A');
    const pelayanToken = await makeSession(env, 'OWN-A', 'pelayan', 'Pelayan A');
    const dapurToken = await makeSession(env, 'OWN-A', 'dapur', 'Dapur A');

    seedMenu(sqlite, { id: 'm_a', kedai: 'OWN-A', nama: 'Milo', harga: 5, modal: 2 });

    const prevOther = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/preview', {
      token: bosToken,
      body: { kode_warung: 'OWN-A', kode_tujuan: 'OTHER-B' },
    });
    assert.strictEqual(prevOther.status, 403);

    const appOther = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'OWN-A', kode_tujuan: 'OTHER-B', selected_source_ids: ['m_a'] },
    });
    assert.strictEqual(appOther.status, 403);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM menus WHERE kedai = ?').get('OTHER-B').c, 0);

    const selfReq = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/preview', {
      token: bosToken,
      body: { kode_warung: 'OWN-A', kode_tujuan: 'OWN-A' },
    });
    assert.strictEqual(selfReq.status, 400);

    for (const tok of [kasirToken, pelayanToken, dapurToken]) {
      const deny = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/preview', {
        token: tok,
        body: { kode_warung: 'OWN-A', kode_tujuan: 'OTHER-B' },
      });
      assert.strictEqual(deny.status, 403);
    }
  });

  t('7. Kuota menu cabang tujuan dihormati & versi_menu tujuan naik serta tercatat di log', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, { kode: 'SRC-07', nama: 'Pusat', email: 'bos@toko.my', tier: 'RM 99', maxMenu: 999999 });
    seedLicense(sqlite, { kode: 'DST-07', nama: 'Cabang Kuota', email: 'bos@toko.my', indukKode: 'SRC-07', tier: 'RM 29', maxMenu: 100 });
    const bosToken = await makeSession(env, 'SRC-07', 'bos', 'Bos');

    seedMenu(sqlite, { id: 's1', kedai: 'SRC-07', nama: 'Menu Baru 1', harga: 10, modal: 4 });
    seedMenu(sqlite, { id: 's2', kedai: 'SRC-07', nama: 'Menu Baru 2', harga: 12, modal: 5 });
    for (let i = 1; i <= 99; i++) {
      seedMenu(sqlite, { id: 't_init_' + i, kedai: 'DST-07', nama: 'Menu Awal ' + i, harga: 8, modal: 3 });
    }

    // Tambah 2 menu ke tujuan yang sudah punya 99 menu (RM 29 max 100) -> harus ditolak 403
    const over = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'SRC-07', kode_tujuan: 'DST-07', selected_source_ids: ['s1', 's2'] },
    });
    assert.strictEqual(over.status, 403);
    assert.strictEqual(over.data.quotaFull, true);

    // Tambah 1 menu saja -> berhasil & versi_menu tujuan naik
    const ok = await reqJson(worker, env, 'POST', '/api/cabang/sinkron-menu/apply', {
      token: bosToken,
      body: { kode_warung: 'SRC-07', kode_tujuan: 'DST-07', selected_source_ids: ['s1'] },
    });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.data.ditambah, 1);
    assert.ok(ok.data.versi_menu_tujuan >= 2);

    const logRow = sqlite.prepare('SELECT * FROM logs WHERE kedai = ? AND aksi = ?').get('DST-07', 'SINKRON_MENU_CABANG');
    assert.ok(logRow, 'log audit SINKRON_MENU_CABANG harus tersimpan');
  });

  t('8. UI bos.html dan bos-absensi.js memuat tombol, modal, dan default checkbox perubahan harga tidak tercentang', async () => {
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const bosAbsensiJs = fs.readFileSync(path.join(ROOT, 'bos-absensi.js'), 'utf8');

    assert.ok(bosHtml.includes('Samakan menu ke cabang lain'), 'tombol di bos.html harus ada');
    assert.ok(bosHtml.includes('id="modalSinkronMenuCabang"'), 'modal sinkron di bos.html harus ada');
    assert.ok(bosAbsensiJs.includes('/api/cabang/sinkron-menu/preview'));
    assert.ok(bosAbsensiJs.includes('/api/cabang/sinkron-menu/apply'));

    const idxHargaBeda = bosAbsensiJs.indexOf('data-sinkron-jenis="harga_beda"');
    assert.ok(idxHargaBeda > 0);
    const snippet = bosAbsensiJs.slice(idxHargaBeda - 20, idxHargaBeda + 90);
    assert.ok(!snippet.includes('checked'), 'checkbox perubahan harga tidak boleh default tercentang');
  });

  let passed = 0;
  for (const tc of tests) {
    await tc.fn();
    passed += 1;
    console.log('PASS:', tc.name);
  }
  console.log(`\nHASIL paket3-sinkron-menu: ${passed}/${tests.length} lulus`);
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
