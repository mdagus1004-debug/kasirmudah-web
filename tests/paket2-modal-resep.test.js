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

function makeEnv(sqlite) {
  return { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
}

async function seedShopSession(env, { token, kode, peran, nama = 'Tester' }) {
  await env.ADMIN_KV.put(
    'shop_sess:' + token,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
}

async function callWorker(worker, env, urlPath, { method = 'POST', body = null, headers = {} } = {}) {
  const hdrs = new Headers(headers);
  if (!hdrs.has('Content-Type')) hdrs.set('Content-Type', 'application/json');
  const req = new Request('https://kasirmudah.app' + urlPath, {
    method,
    headers: hdrs,
    body: body !== null ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil(p) { return p; } });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function setupDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, status, paket, tier, katalog, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_1', 'MR1', 'Warung Resep', 'aktif', 'basic', 'basic', 1, '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO settings ("key", value, updated_at) VALUES ('mata_uang_MR1', '{"kode":"MYR","simbol":"RM","sen":2}', ?)
  `).run(now);
  return sqlite;
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const stokMod = await import(pathToFileURL(path.join(ROOT, 'worker/stok.mjs')).href);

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

  await test('1. Hitung modal otomatis dari resep dengan konversi satuan & desimal', async () => {
    const bahanMap = new Map([
      ['b_ayam', { id: 'b_ayam', nama: 'Ayam', satuan: 'kilo', harga_beli: 15 }],
      ['b_minyak', { id: 'b_minyak', nama: 'Minyak', satuan: 'liter', harga_beli: 10 }],
      ['b_telur', { id: 'b_telur', nama: 'Telur', satuan: 'biji', harga_beli: 0.5 }],
      ['b_air', { id: 'b_air', nama: 'Air', satuan: 'liter', harga_beli: 0 }],
    ]);
    // 250g ayam (0.25*15=3.75) + 50ml minyak (0.05*10=0.50) + 1 telur (0.50) + 200ml air (0) = 4.75
    const r = stokMod.hitungModalDariRincian([
      { bahan_id: 'b_ayam', qty: 250, satuan: 'gram' },
      { bahan_id: 'b_minyak', qty: 50, satuan: 'ml' },
      { bahan_id: 'b_telur', qty: 1, satuan: 'biji' },
      { bahan_id: 'b_air', qty: 200, satuan: 'ml' },
    ], bahanMap);
    assert.strictEqual(r.lengkap, true);
    assert.strictEqual(r.belum_ada_resep, false);
    assert.strictEqual(r.modal, 4.75);
    assert.deepStrictEqual(r.bahan_tanpa_harga, []);
  });

  await test('2. Bahan tanpa harga menghasilkan lengkap=false dan daftar bahan kurang (bukan 0)', async () => {
    const bahanMap = new Map([
      ['b_ayam', { id: 'b_ayam', nama: 'Ayam', satuan: 'kilo', harga_beli: 15 }],
      ['b_bumbu', { id: 'b_bumbu', nama: 'Bumbu', satuan: 'gram', harga_beli: null }],
    ]);
    const r = stokMod.hitungModalDariRincian([
      { bahan_id: 'b_ayam', qty: 200, satuan: 'gram' },
      { bahan_id: 'b_bumbu', qty: 20, satuan: 'gram' },
    ], bahanMap);
    assert.strictEqual(r.lengkap, false);
    assert.strictEqual(r.modal, null);
    assert.strictEqual(r.bahan_tanpa_harga.length, 1);
    assert.strictEqual(r.bahan_tanpa_harga[0].nama, 'Bumbu');

    const empty = stokMod.hitungModalDariRincian([], bahanMap);
    assert.strictEqual(empty.belum_ada_resep, true);
    assert.strictEqual(empty.lengkap, false);
    assert.strictEqual(empty.modal, null);
  });

  await test('3. Menu resep baru, pasang resep, harga bahan berubah & resep berubah memperbarui modal otomatis', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'MR1', peran: 'bos', nama: 'Bos' });
    await seedShopSession(env, { token: 'tkas', kode: 'MR1', peran: 'kasir', nama: 'Kasir' });

    // Buat bahan: Ayam (RM 16/kilo), Minyak (belum ada harga)
    const b1 = await callWorker(worker, env, '/api/bahan/buat', {
      body: { kode_warung: 'MR1', nama: 'Ayam', satuan: 'kilo', stok_awal: 5, harga_beli: 16 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(b1.status, 200);
    const idAyam = b1.data.row.id;

    const b2 = await callWorker(worker, env, '/api/bahan/buat', {
      body: { kode_warung: 'MR1', nama: 'Minyak', satuan: 'liter', stok_awal: 3 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(b2.status, 200);
    const idMinyak = b2.data.row.id;

    // Buat menu resep: input modal manual 99 diabaikan
    const mc = await callWorker(worker, env, '/api/menu/create', {
      body: { kode_warung: 'MR1', nama: 'Ayam Goreng', harga: 15, modal: 99, dapur: 'Utama', cara_stok: 'resep' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(mc.status, 200);
    const menuId = mc.data.row.id;
    assert.strictEqual(mc.data.row.modal, 0);
    assert.strictEqual(mc.data.row.modal_otomatis, true);
    assert.strictEqual(mc.data.row.modal_belum_ada_resep, true);
    assert.strictEqual(mc.data.row.modal_lengkap, false);

    // Pasang resep: 250g Ayam + 100ml Minyak (tanpa harga) -> belum lengkap!
    const rInc = await callWorker(worker, env, '/api/rincian/atur', {
      body: {
        kode_warung: 'MR1',
        menu_id: menuId,
        rincian: [
          { bahan_id: idAyam, qty: 250, satuan: 'gram' },
          { bahan_id: idMinyak, qty: 100, satuan: 'ml' },
        ],
      },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rInc.status, 200);
    assert.strictEqual(rInc.data.modal_lengkap, false);
    assert.strictEqual(rInc.data.modal_resep, null);
    assert.deepStrictEqual(rInc.data.modal_bahan_kurang, ['Minyak']);

    // Daftar menu BOS menampilkan peringatan belum lengkap
    const listInc = await callWorker(worker, env, '/api/menu/list', {
      body: { kode_warung: 'MR1' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    const mInc = listInc.data.rows.find((x) => x.id === menuId);
    assert.strictEqual(mInc.modal_lengkap, false);
    assert.deepStrictEqual(mInc.modal_bahan_kurang, ['Minyak']);

    // Kasir tidak boleh lihat modal
    const listKas = await callWorker(worker, env, '/api/menu/list', {
      body: { kode_warung: 'MR1' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    const mKas = listKas.data.rows.find((x) => x.id === menuId);
    assert.strictEqual('modal' in mKas, false);
    assert.strictEqual('modal_resep' in mKas, false);

    // Non-BOS ditolak pada /api/bahan/harga
    const deny = await callWorker(worker, env, '/api/bahan/harga', {
      body: { kode_warung: 'MR1', bahan_id: idMinyak, harga_beli: 10 },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(deny.status, 403);

    // BOS isi harga Minyak = RM 10/liter via /api/bahan/harga -> modal = 0.25*16 + 0.1*10 = 4 + 1 = 5
    const updH = await callWorker(worker, env, '/api/bahan/harga', {
      body: { kode_warung: 'MR1', bahan_id: idMinyak, harga_beli: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(updH.status, 200);
    assert.strictEqual(updH.data.menu_diperbarui[0].modal_sesudah, 5);
    assert.strictEqual(updH.data.menu_diperbarui[0].modal_lengkap, true);

    const rowDb1 = sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(menuId);
    assert.strictEqual(Number(rowDb1.modal), 5);

    // Harga Ayam naik jadi RM 20/kilo lewat /api/bahan/tambah -> modal = 0.25*20 + 0.1*10 = 6
    const updT = await callWorker(worker, env, '/api/bahan/tambah', {
      body: { kode_warung: 'MR1', bahan_id: idAyam, jumlah: 2, harga_beli: 20, sebab: 'Beli pagi' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(updT.status, 200);
    assert.strictEqual(updT.data.menu_diperbarui[0].modal_sesudah, 6);

    // Resep berubah: 300g Ayam + 50ml Minyak -> modal = 0.3*20 + 0.05*10 = 6.5
    const rChg = await callWorker(worker, env, '/api/rincian/atur', {
      body: {
        kode_warung: 'MR1',
        menu_id: menuId,
        rincian: [
          { bahan_id: idAyam, qty: 300, satuan: 'gram' },
          { bahan_id: idMinyak, qty: 50, satuan: 'ml' },
        ],
      },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rChg.status, 200);
    assert.strictEqual(rChg.data.modal_lengkap, true);
    assert.strictEqual(rChg.data.modal_resep, 6.5);
    assert.strictEqual(Number(sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(menuId).modal), 6.5);

    // Coba ubah modal manual lewat /api/menu/update pada menu resep -> diabaikan, tetap 6.5
    const updMan = await callWorker(worker, env, '/api/menu/update', {
      body: { kode_warung: 'MR1', id: menuId, data: { nama: 'Ayam Goreng Krispi', modal: 999 } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(updMan.status, 200);
    assert.strictEqual(updMan.data.row.modal, 6.5);
    assert.strictEqual(updMan.data.row.nama, 'Ayam Goreng Krispi');

    // Hapus harga Minyak -> kembali jadi belum lengkap (bukan 0!)
    const clrH = await callWorker(worker, env, '/api/bahan/harga', {
      body: { kode_warung: 'MR1', bahan_id: idMinyak, harga_beli: null },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(clrH.status, 200);
    const listClr = await callWorker(worker, env, '/api/menu/list', {
      body: { kode_warung: 'MR1' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    const mClr = listClr.data.rows.find((x) => x.id === menuId);
    assert.strictEqual(mClr.modal_lengkap, false);
    assert.strictEqual(mClr.modal_resep, null);
    assert.deepStrictEqual(mClr.modal_bahan_kurang, ['Minyak']);
  });

  await test('4. Menu porsi tetap pakai modal manual & tukar porsi→resep hitung modal otomatis', async () => {
    const sqlite = setupDb();
    const env = makeEnv(sqlite);
    await seedShopSession(env, { token: 'tbos', kode: 'MR1', peran: 'bos', nama: 'Bos' });

    const bGula = await callWorker(worker, env, '/api/bahan/buat', {
      body: { kode_warung: 'MR1', nama: 'Gula', satuan: 'kilo', stok_awal: 2, harga_beli: 4 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    const idGula = bGula.data.row.id;

    // Menu porsi: modal manual 2.5
    const mp = await callWorker(worker, env, '/api/menu/create', {
      body: { kode_warung: 'MR1', nama: 'Teh Manis', harga: 5, modal: 2.5, dapur: 'Minum', cara_stok: 'porsi', stok: 10 },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(mp.status, 200);
    const pid = mp.data.row.id;
    assert.strictEqual(mp.data.row.modal, 2.5);
    assert.strictEqual(mp.data.row.modal_otomatis, false);

    // Edit modal manual menu porsi -> berubah ke 3.25
    const up = await callWorker(worker, env, '/api/menu/update', {
      body: { kode_warung: 'MR1', id: pid, data: { modal: 3.25 } },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(up.status, 200);
    assert.strictEqual(up.data.row.modal, 3.25);

    // Tukar ke resep: 250g Gula @ RM 4/kilo -> modal otomatis = 1
    const sw = await callWorker(worker, env, '/api/menu/tukar-cara', {
      body: { kode_warung: 'MR1', menu_id: pid, cara_stok_baru: 'resep', rincian: [{ bahan_id: idGula, qty: 250, satuan: 'gram' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(sw.status, 200);
    assert.strictEqual(sw.data.modal_lengkap, true);
    assert.strictEqual(sw.data.modal, 1);
    assert.strictEqual(Number(sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(pid).modal), 1);
  });

  await test('5. Sanity UI: label harga per satuan, catatan modal otomatis, dan peringatan belum lengkap ada', async () => {
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const bosStokJs = fs.readFileSync(path.join(ROOT, 'bos-stok.js'), 'utf8');

    assert.ok(!bosHtml.includes('id="infoModalResepAuto"'), 'infoModalResepAuto lama wajib dihapus sesuai UI-SEMUA-6a');
    assert.ok(bosHtml.includes('id="menuMarginLive"'));
    assert.ok(bosHtml.includes('id="wrapResepBuilder"'));
    assert.ok(bosHtml.includes('id="lblTambahHargaBeli"'));
    assert.ok(bosHtml.includes('id="lblBahanBaruHargaBeli"'));
    assert.ok(bosHtml.includes('per kilo / per liter'));
    assert.ok(bosHtml.includes('id="rincianPreviewModal"'));

    assert.ok(bosStokJs.includes('harga bahan belum lengkap'));
    assert.ok(bosStokJs.includes('/api/bahan/harga'));
    assert.ok(bosStokJs.includes('updateLabelHargaBahanBaru'));
    assert.ok(bosStokJs.includes('hitungModalPreviewLayar'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
  if (failed.length) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
