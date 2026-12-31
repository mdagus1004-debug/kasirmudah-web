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

function setupEnv({ useMigrations = false } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  if (useMigrations) {
    const migFiles = fs.readdirSync(path.join(ROOT, 'migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const f of migFiles) sqlite.exec(loadSql(path.join('migrations', f)));
  } else {
    sqlite.exec(loadSql('schema.sql'));
  }

  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, katalog, created_at, updated_at)
     VALUES ('lic_pb', 'PB1', 'Warung Paket B', 'pb@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, ?, ?)`
  ).run(now, now);
  sqlite.prepare(
    `INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('set_neg_pb1', 'negara_PB1', '{"negara":"MY"}', ?, ?)`
  ).run(now, now);
  sqlite.prepare(
    `INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_1', 'PB1', 'Dapur Utama', ?, ?)`
  ).run(now, now);

  const kv = makeMockKv();
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: kv,
    APP_ENV: 'test',
  };

  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos', JSON.stringify({ kode_warung: 'PB1', peran: 'bos', nama: 'Bos PB', expiresAt }));
    await kv.put('shop_sess:tok_kasir', JSON.stringify({ kode_warung: 'PB1', peran: 'kasir', nama: 'Kasir PB', expiresAt }));
    await kv.put('shop_sess:tok_pelayan', JSON.stringify({ kode_warung: 'PB1', peran: 'pelayan', nama: 'Pelayan PB', expiresAt }));
  }

  return { sqlite, env, seedSessions, bos: 'tok_bos', kasir: 'tok_kasir', pelayan: 'tok_pelayan' };
}

async function runTest(name, fn) {
  await fn();
  console.log('PASS:', name);
}

async function main() {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const stokMod = await import(pathToFileURL(path.join(ROOT, 'worker/stok.mjs')).href);

  await runTest('1. Migration 0019 upgrades schema cleanly for cara_stok tidak & nullable bahan.stok', async () => {
    const { sqlite } = setupEnv({ useMigrations: true });
    const colsBahan = sqlite.prepare('PRAGMA table_info(bahan)').all();
    const stokCol = colsBahan.find((c) => c.name === 'stok');
    assert.ok(stokCol, 'Kolom bahan.stok wajib ada');
    assert.strictEqual(stokCol.notnull, 0, 'Kolom bahan.stok wajib nullable (notnull=0)');

    const colsPergerakan = sqlite.prepare('PRAGMA table_info(pergerakan_stok)').all();
    assert.strictEqual(colsPergerakan.find((c) => c.name === 'stok_sebelum').notnull, 0);
    assert.strictEqual(colsPergerakan.find((c) => c.name === 'stok_sesudah').notnull, 0);

    const colsItem = sqlite.prepare('PRAGMA table_info(pembelian_item)').all();
    assert.strictEqual(colsItem.find((c) => c.name === 'stok_sebelum').notnull, 0);

    const now = new Date().toISOString();
    sqlite.prepare(
      `INSERT INTO menus (id, kedai, nama, harga, modal, dapur, stok, cara_stok, created_at, updated_at)
       VALUES ('m_t1', 'PB1', 'Air Mineral', 3, 1, 'Dapur Utama', 0, 'tidak', ?, ?)`
    ).run(now, now);
    const m = sqlite.prepare('SELECT cara_stok, stok FROM menus WHERE id = ?').get('m_t1');
    assert.strictEqual(m.cara_stok, 'tidak');
    assert.strictEqual(m.stok, 0);
  });

  await runTest('2. Mode tidak: server contract, no 9999, no deduction/return, catalog/stok/list behavior', async () => {
    const { sqlite, env, seedSessions, bos, kasir } = setupEnv();
    await seedSessions();

    // Reject tampil_sisa_katalog = 1 for 'tidak'
    const badSisa = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PB1', nama: 'Es Batu', harga: 2, dapur: 'Dapur Utama', cara_stok: 'tidak', tampil_sisa_katalog: 1 },
    });
    assert.strictEqual(badSisa.status, 400, 'tampil_sisa_katalog=1 wajib ditolak untuk cara_stok tidak');

    // Create 'tidak' menu (ignores fake stok 9999 -> stores 0)
    const created = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PB1', nama: 'Teh Tawar', harga: 5, modal: 1, dapur: 'Dapur Utama', cara_stok: 'tidak', stok: 9999 },
    });
    assert.strictEqual(created.status, 200, created.text);
    const menuId = created.json.id || (created.json.row && created.json.row.id);
    const dbMenu = sqlite.prepare('SELECT cara_stok, stok, tampil_sisa_katalog FROM menus WHERE id = ?').get(menuId);
    assert.strictEqual(dbMenu.cara_stok, 'tidak');
    assert.strictEqual(dbMenu.stok, 0, 'Mode tidak tidak boleh menyimpan 9999');
    assert.strictEqual(dbMenu.tampil_sisa_katalog, 0);

    // Reject stok/tambah, stok/atur, rincian/atur
    const rTambah = await callWorker(worker, env, '/api/stok/tambah', {
      token: bos, body: { kode_warung: 'PB1', menu_id: menuId, jumlah: 5, sebab: 'tes' },
    });
    assert.strictEqual(rTambah.status, 400);
    const rAtur = await callWorker(worker, env, '/api/stok/atur', {
      token: bos, body: { kode_warung: 'PB1', menu_id: menuId, stok_baru: 10, sebab: 'tes' },
    });
    assert.strictEqual(rAtur.status, 400);
    const rRincian = await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'PB1', menu_id: menuId, rincian: [] },
    });
    assert.strictEqual(rRincian.status, 400);

    // Create a 'porsi' menu so we can verify stok/list sort order
    await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PB1', nama: 'Nasi Uduk', harga: 15, modal: 5, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 3 },
    });
    const listStok = await callWorker(worker, env, '/api/stok/list', { token: bos, body: { kode_warung: 'PB1' } });
    assert.strictEqual(listStok.status, 200);
    const rows = listStok.json.rows;
    assert.strictEqual(rows[0].nama, 'Nasi Uduk');
    assert.strictEqual(rows[rows.length - 1].nama, 'Teh Tawar');
    assert.strictEqual(rows[rows.length - 1].cara_stok, 'tidak');
    assert.strictEqual(rows[rows.length - 1].stok, null);

    // Create order & verify no stock deduction and no pergerakan_stok row
    const ord = await callWorker(worker, env, '/api/order/create', {
      token: kasir,
      body: {
        kode_warung: 'PB1',
        data: { meja: '1', menu: 'Teh Tawar', menu_id: menuId, qty: 2, harga: 5, modal: 1, dapur: 'Dapur Utama', status: 'baru', kasir: 'Kasir PB' },
      },
    });
    assert.strictEqual(ord.status, 200, ord.text);
    const movCount = sqlite.prepare('SELECT COUNT(*) AS c FROM pergerakan_stok WHERE menu_id = ?').get(menuId).c;
    assert.strictEqual(movCount, 0, 'Order menu tidak tidak boleh mencatat pergerakan stok');

    // Return cancelled order -> still no movement, stok remains 0
    const orderId = ord.json.id || (ord.json.row && ord.json.row.id);
    const cancel = await callWorker(worker, env, '/api/order/update', {
      token: bos,
      body: { kode_warung: 'PB1', id: orderId, data: { status: 'batal', sebab: 'Salah pesan' } },
    });
    assert.strictEqual(cancel.status, 200, cancel.text);
    const dbAfter = sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get(menuId);
    assert.strictEqual(dbAfter.stok, 0);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM pergerakan_stok WHERE menu_id = ?').get(menuId).c, 0);

    // Public catalog hides stok when not ditandai_habis, and locks when ditandai_habis=1
    const katOpen = await callWorker(worker, env, '/api/menu/list', {
      method: 'POST', body: { kode_warung: 'PB1', source: 'katalog' },
    });
    assert.strictEqual(katOpen.status, 200, katOpen.text);
    const katItems = katOpen.json.rows || katOpen.json.menus || [];
    const tehOpen = katItems.find((x) => x.nama === 'Teh Tawar');
    assert.ok(tehOpen, 'Teh Tawar harus ada di katalog');
    assert.strictEqual(tehOpen.habis, false);
    assert.strictEqual(tehOpen.tersedia, true);
    assert.strictEqual(tehOpen.stok, undefined, 'Katalog tidak boleh membocorkan angka stok untuk mode tidak');

    await callWorker(worker, env, '/api/menu/habis', { token: bos, body: { kode_warung: 'PB1', menu_id: menuId, habis: true } });
    const katClosed = await callWorker(worker, env, '/api/menu/list', {
      method: 'POST', body: { kode_warung: 'PB1', source: 'katalog' },
    });
    const tehClosed = (katClosed.json.rows || katClosed.json.menus || []).find((x) => x.nama === 'Teh Tawar');
    assert.strictEqual(tehClosed.habis, true);
    assert.strictEqual(tehClosed.tersedia, false);

    // Tukar cara to 'tidak' via /api/menu/tukar-cara
    const mPorsi = rows[0].id;
    const tukar = await callWorker(worker, env, '/api/menu/tukar-cara', {
      token: bos, body: { kode_warung: 'PB1', menu_id: mPorsi, cara_stok_baru: 'tidak' },
    });
    assert.strictEqual(tukar.status, 200, tukar.text);
    assert.strictEqual(sqlite.prepare('SELECT cara_stok, tampil_sisa_katalog FROM menus WHERE id = ?').get(mPorsi).cara_stok, 'tidak');
    assert.strictEqual(sqlite.prepare('SELECT tampil_sisa_katalog FROM menus WHERE id = ?').get(mPorsi).tampil_sisa_katalog, 0);
  });

  await runTest('3. Nullable bahan.stok: empty -> NULL vs 0 -> habis, order/retur/kurang/pembelian behavior', async () => {
    const { sqlite, env, seedSessions, bos, kasir } = setupEnv();
    await seedSessions();

    // Empty stok_awal -> NULL; 0 -> 0
    const bNull = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Bumbu Rahasia', satuan: 'gram', stok_awal: '', harga_beli: 100 },
    })).json.row;
    const bZero = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Daging Sapi', satuan: 'gram', stok_awal: 0, harga_beli: 150 },
    })).json.row;
    const bPos = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Mie', satuan: 'pcs', stok_awal: 4, harga_beli: 2000 },
    })).json.row;

    assert.strictEqual(bNull.stok, null, 'stok_awal kosong harus tersimpan NULL');
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bNull.id).stok, null);
    assert.strictEqual(bZero.stok, 0, 'stok_awal 0 harus tersimpan 0');
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bZero.id).stok, 0);

    // /api/bahan/kurang rejects NULL stock
    const rKurangNull = await callWorker(worker, env, '/api/bahan/kurang', {
      token: bos, body: { kode_warung: 'PB1', bahan_id: bNull.id, jumlah: 5, alasan: 'rusak' },
    });
    assert.strictEqual(rKurangNull.status, 400, 'Mengurangi bahan berstok NULL harus ditolak 400');

    // Create recipe menu with ONLY NULL ingredient -> cost-only, NOT locked
    const mOnlyNullRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Sup Bumbu', harga: 12000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json;
    const mOnlyNull = mOnlyNullRes.id || (mOnlyNullRes.row && mOnlyNullRes.row.id);
    const rinc1 = await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'PB1', menu_id: mOnlyNull, rincian: [{ bahan_id: bNull.id, qty: 10, satuan: 'gram' }] },
    });
    assert.strictEqual(rinc1.status, 200, rinc1.text);
    const info1 = await callWorker(worker, env, '/api/stok/list', { token: bos, body: { kode_warung: 'PB1' } });
    const rowOnlyNull = info1.json.rows.find((x) => x.id === mOnlyNull);
    assert.strictEqual(rowOnlyNull.cukup_porsi, null, 'Resep semua NULL harus cukup_porsi null');
    assert.deepStrictEqual(rowOnlyNull.pembatas, []);

    const cekOnlyNull = await callWorker(worker, env, '/api/order/cek-stok', {
      token: kasir, body: { kode_warung: 'PB1', items: [{ menu_id: mOnlyNull, nama: 'Sup Bumbu', qty: 99 }] },
    });
    assert.strictEqual(cekOnlyNull.status, 200, cekOnlyNull.text);
    assert.strictEqual((cekOnlyNull.json.peringatan || []).length, 0, 'Resep modal saja tidak boleh memblokir/peringatkan habis');

    // Mixed (NULL + 0) -> locked by 0 ingredient
    const mZeroLockRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Rendang', harga: 25000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json;
    const mZeroLock = mZeroLockRes.id || (mZeroLockRes.row && mZeroLockRes.row.id);
    await callWorker(worker, env, '/api/rincian/atur', {
      token: bos,
      body: { kode_warung: 'PB1', menu_id: mZeroLock, rincian: [{ bahan_id: bNull.id, qty: 10, satuan: 'gram' }, { bahan_id: bZero.id, qty: 100, satuan: 'gram' }] },
    });
    const list2 = (await callWorker(worker, env, '/api/stok/list', { token: bos, body: { kode_warung: 'PB1' } })).json.rows;
    const rowZeroLock = list2.find((x) => x.id === mZeroLock);
    assert.strictEqual(rowZeroLock.cukup_porsi, 0, 'Stok 0 harus mengunci menu');
    assert.deepStrictEqual(rowZeroLock.pembatas, ['Daging Sapi'], 'Hanya bahan 0 yang menjadi pembatas');

    // Mixed (NULL + positive): order & cancel keeps NULL as NULL!
    const mMixRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Mie Bumbu', harga: 15000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json;
    const mMix = mMixRes.id || (mMixRes.row && mMixRes.row.id);
    await callWorker(worker, env, '/api/rincian/atur', {
      token: bos,
      body: { kode_warung: 'PB1', menu_id: mMix, rincian: [{ bahan_id: bNull.id, qty: 5, satuan: 'gram' }, { bahan_id: bPos.id, qty: 1, satuan: 'pcs' }] },
    });
    const ordMix = await callWorker(worker, env, '/api/order/create', {
      token: kasir,
      body: {
        kode_warung: 'PB1',
        data: { meja: '2', menu: 'Mie Bumbu', menu_id: mMix, qty: 2, harga: 15000, dapur: 'Dapur Utama', status: 'baru', kasir: 'Kasir PB' },
      },
    });
    assert.strictEqual(ordMix.status, 200, ordMix.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bPos.id).stok, 2);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bNull.id).stok, null, 'Penjualan tidak boleh mengubah NULL jadi angka');

    const ordMixId = ordMix.json.id || (ordMix.json.row && ordMix.json.row.id);
    const cancelMix = await callWorker(worker, env, '/api/order/update', {
      token: bos, body: { kode_warung: 'PB1', id: ordMixId, data: { status: 'batal', sebab: 'Salah pesan' } },
    });
    assert.strictEqual(cancelMix.status, 200, cancelMix.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bPos.id).stok, 4);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bNull.id).stok, null, 'Retur batal tidak boleh mengubah NULL jadi angka');

    // semak-pagi helper ignores NULL bahan
    const allMenusNow = sqlite.prepare('SELECT * FROM menus WHERE kedai = ?').all('PB1');
    const allBahanNow = sqlite.prepare('SELECT * FROM bahan WHERE kedai = ?').all('PB1');
    const semak = stokMod.getSemakPagiCandidates(allMenusNow, allBahanNow, '2026-12-24', 'Asia/Jakarta', (d) => d.toISOString().slice(0, 10));
    assert.ok(!(semak.bahanMinus || []).some((x) => x.bahan_id === bNull.id || x.nama === 'Bumbu Rahasia'), 'Semak pagi tidak boleh memasukkan bahan NULL');

    // Purchase on NULL ingredient transitions NULL -> qty, and canceling restores NULL
    const supId = (await callWorker(worker, env, '/api/supplier/save', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Supplier Bumbu' },
    })).json.row.id;
    const buy = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: bos,
      body: { kode_warung: 'PB1', supplier_id: supId, cara_bayar: 'lunas', items: [{ bahan_id: bNull.id, qty: 250, harga_satuan: 120 }] },
    });
    assert.strictEqual(buy.status, 200, buy.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bNull.id).stok, 250, 'Pembelian pertama pada NULL -> qty');
    const buyCancel = await callWorker(worker, env, '/api/pembelian/batal', {
      token: bos, body: { kode_warung: 'PB1', pembelian_id: buy.json.row.id, alasan: 'Batal uji' },
    });
    assert.strictEqual(buyCancel.status, 200, buyCancel.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bNull.id).stok, null, 'Batal pembelian pertama wajib memulihkan NULL');
  });

  await runTest('4. Free-form units & synonym normalization work end-to-end', async () => {
    const { sqlite, env, seedSessions, bos, kasir } = setupEnv();
    await seedSessions();

    assert.strictEqual(stokMod.normalisasiSatuan('gr'), 'g');
    assert.strictEqual(stokMod.normalisasiSatuan('KG'), 'kg');
    assert.strictEqual(stokMod.normalisasiSatuan('ltr'), 'l');
    assert.strictEqual(stokMod.normalisasiSatuan('Butir'), 'butir');
    assert.strictEqual(stokMod.normalisasiSatuan('biji'), 'butir');
    assert.strictEqual(stokMod.normalisasiSatuan('ptg'), 'potong');
    assert.strictEqual(stokMod.normalisasiSatuan('slice'), 'slice');
    assert.strictEqual(stokMod.normalisasiSatuan('mg'), 'mg');
    assert.strictEqual(stokMod.normalisasiSatuan('sendok'), 'sendok');
    assert.strictEqual(stokMod.normalisasiSatuan('bungkus'), 'bungkus');
    assert.strictEqual(stokMod.normalisasiSatuan('   '), '');

    const bSendok = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Sambal Spesial', satuan: 'Sendok', stok_awal: 10, harga_beli: 500 },
    })).json.row;
    assert.strictEqual(bSendok.satuan, 'sendok', 'Satuan bebas sendok tidak boleh berubah jadi pcs');

    const bBungkus = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Kerupuk', satuan: 'bungkus', stok_awal: 5, harga_beli: 1000 },
    })).json.row;
    assert.strictEqual(bBungkus.satuan, 'bungkus');

    const mSambalRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Ayam Sambal', harga: 20000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json;
    const mSambal = mSambalRes.id || (mSambalRes.row && mSambalRes.row.id);

    // Mismatched custom unit rejected
    const badRinc = await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'PB1', menu_id: mSambal, rincian: [{ bahan_id: bSendok.id, qty: 2, satuan: 'bungkus' }] },
    });
    assert.strictEqual(badRinc.status, 400, 'Satuan bebas berbeda harus ditolak');

    // Matching custom unit accepted & deducted on sale + returned on cancel
    const okRinc = await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'PB1', menu_id: mSambal, rincian: [{ bahan_id: bSendok.id, qty: 2, satuan: 'sendok' }] },
    });
    assert.strictEqual(okRinc.status, 200, okRinc.text);
    assert.strictEqual(okRinc.json.stok_baru, 5);
    assert.strictEqual(okRinc.json.modal_resep, 1000);

    const ord = await callWorker(worker, env, '/api/order/create', {
      token: kasir,
      body: {
        kode_warung: 'PB1',
        data: { meja: '3', menu: 'Ayam Sambal', menu_id: mSambal, qty: 2, harga: 20000, dapur: 'Dapur Utama', status: 'baru', kasir: 'Kasir PB' },
      },
    });
    assert.strictEqual(ord.status, 200, ord.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bSendok.id).stok, 6);

    const ordId = ord.json.id || (ord.json.row && ord.json.row.id);
    const cancel = await callWorker(worker, env, '/api/order/update', {
      token: bos, body: { kode_warung: 'PB1', id: ordId, data: { status: 'batal', sebab: 'Salah pesan' } },
    });
    assert.strictEqual(cancel.status, 200, cancel.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bSendok.id).stok, 10);
  });

  await runTest('5. Client cleanup: no km_menu_no_track, sw.js kasirmudah-v75, obsolete note removed', async () => {
    for (const f of ['bos.js', 'bos-stok.js', 'bos.html', 'kasir.js', 'pelayan.js']) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.ok(!src.includes('km_menu_no_track'), `${f} tidak boleh lagi menyimpan km_menu_no_track`);
    }
    const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    assert.ok(!bosJs.includes('stok = 9999'), 'bos.js tidak boleh lagi mengirim stok 9999');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    assert.ok(sw.includes("const CACHE = 'kasirmudah-v75';"), 'sw.js wajib kasirmudah-v75');
    for (const lf of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) {
      const src = fs.readFileSync(path.join(ROOT, lf), 'utf8');
      assert.ok(!src.includes('disimpan 0') && !src.includes('tersimpan 0') && !src.includes('stored as 0'), `${lf} masih memuat peringatan lama stok kosong = 0`);
    }
  });

  await runTest('6. Kunci lunak kira resep: order saat 0/minus, stok minus, beli dari minus, retur saat minus, porsi tetap terkunci', async () => {
    const { sqlite, env, seedSessions, bos, kasir, pelayan } = setupEnv();
    await seedSessions();

    const bDaging = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Daging Rendang', satuan: 'pcs', stok_awal: 0, harga_beli: 10000 },
    })).json.row;
    assert.strictEqual(bDaging.stok, 0);

    const mResepRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Nasi Rendang', harga: 30000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json;
    const mResep = mResepRes.id || (mResepRes.row && mResepRes.row.id);
    await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'PB1', menu_id: mResep, rincian: [{ bahan_id: bDaging.id, qty: 1, satuan: 'pcs' }] },
    });

    const mPorsiRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Puding Habis', harga: 8000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 0 },
    })).json;
    const mPorsi = mPorsiRes.id || (mPorsiRes.row && mPorsiRes.row.id);

    // Katalog: menu resep TIDAK ditandai habis meski bahan 0; porsi 0 tetap habis
    const katRes = await callWorker(worker, env, '/api/menu/list', {
      method: 'POST', body: { kode_warung: 'PB1', source: 'katalog' },
    });
    const katRows = katRes.json.rows || [];
    const katResep = katRows.find((x) => x.id === mResep);
    const katPorsi = katRows.find((x) => x.id === mPorsi);
    assert.strictEqual(katResep.habis, false, 'Menu resep tidak boleh ditandai habis karena bahan 0');
    assert.strictEqual(katResep.tersedia, true);
    assert.strictEqual('bahan_kurang' in katResep, false, 'Katalog tidak boleh menerima flag bahan_kurang');
    assert.strictEqual(katPorsi.habis, true, 'Menu porsi 0 tetap habis');
    assert.strictEqual(katPorsi.tersedia, false);

    // Kasir & pelayan menerima penanda bahan_kurang: true
    const pelList = await callWorker(worker, env, '/api/menu/list', { token: pelayan, body: { kode_warung: 'PB1' } });
    assert.strictEqual((pelList.json.rows || []).find((x) => x.id === mResep).bahan_kurang, true);

    // cek-stok: resep lolos (200), porsi tetap ditolak (400)
    const cekResep = await callWorker(worker, env, '/api/order/cek-stok', {
      token: pelayan, body: { kode_warung: 'PB1', items: [{ menu_id: mResep, nama: 'Nasi Rendang', qty: 2 }] },
    });
    assert.strictEqual(cekResep.status, 200, cekResep.text);
    assert.ok((cekResep.json.peringatan_bahan || []).length === 1);

    const cekPorsi = await callWorker(worker, env, '/api/order/cek-stok', {
      token: pelayan, body: { kode_warung: 'PB1', items: [{ menu_id: mPorsi, nama: 'Puding Habis', qty: 1 }] },
    });
    assert.strictEqual(cekPorsi.status, 400, 'Porsi habis wajib tetap ditolak di cek-stok');

    // Order resep oleh pelayan saat bahan 0 -> diterima, bahan jadi -2
    const ordPel = await callWorker(worker, env, '/api/order/create', {
      token: pelayan,
      body: { kode_warung: 'PB1', data: { meja: '1', menu: 'Nasi Rendang', menu_id: mResep, qty: 2, harga: 30000, dapur: 'Dapur Utama', status: 'baru', pelayan: 'Pelayan PB' } },
    });
    assert.strictEqual(ordPel.status, 200, ordPel.text);
    assert.strictEqual(ordPel.json.bahanKurangWarning, true);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, -2);

    // Order resep oleh kasir saat bahan sudah minus (-2) -> diterima, bahan jadi -5
    const ordKas = await callWorker(worker, env, '/api/order/create', {
      token: kasir,
      body: { kode_warung: 'PB1', data: { meja: '2', menu: 'Nasi Rendang', menu_id: mResep, qty: 3, harga: 30000, dapur: 'Dapur Utama', status: 'baru', kasir: 'Kasir PB' } },
    });
    assert.strictEqual(ordKas.status, 200, ordKas.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, -5);

    // Order resep oleh katalog (tunggu) saat bahan minus -> diterima, lalu verifikasi (tunggu->baru) -> bahan jadi -7
    const ordKat = await callWorker(worker, env, '/api/order/create', {
      method: 'POST',
      body: { kode_warung: 'PB1', source: 'katalog', data: { meja: '3', menu: 'Nasi Rendang', menu_id: mResep, qty: 2, harga: 30000, dapur: 'Dapur Utama', status: 'tunggu' } },
    });
    assert.strictEqual(ordKat.status, 200, ordKat.text);
    const ordKatId = ordKat.json.id || (ordKat.json.row && ordKat.json.row.id);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, -5, 'Tunggu belum memotong bahan');
    const verKat = await callWorker(worker, env, '/api/order/update', {
      token: pelayan, body: { kode_warung: 'PB1', id: ordKatId, data: { status: 'baru' } },
    });
    assert.strictEqual(verKat.status, 200, verKat.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, -7, 'Verifikasi resep saat minus tetap diterima & memotong akurat');

    // Retur batal saat minus mengembalikan persis (-7 + 2 = -5)
    const btlKat = await callWorker(worker, env, '/api/order/update', {
      token: bos, body: { kode_warung: 'PB1', id: ordKatId, data: { status: 'batal', sebab: 'Salah pesan' } },
    });
    assert.strictEqual(btlKat.status, 200, btlKat.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, -5, 'Retur batal saat minus harus mengembalikan persis');

    // Semak pagi menampilkan bahan minus apa adanya
    const allMenus = sqlite.prepare('SELECT * FROM menus WHERE kedai = ?').all('PB1');
    const allBahan = sqlite.prepare('SELECT * FROM bahan WHERE kedai = ?').all('PB1');
    const semak = stokMod.getSemakPagiCandidates(allMenus, allBahan, '2026-12-24', 'Asia/Jakarta', (d) => d.toISOString().slice(0, 10));
    const minusItem = (semak.bahanMinus || []).find((x) => x.bahan_id === bDaging.id);
    assert.ok(minusItem, 'Bahan minus wajib masuk semak pagi');
    assert.strictEqual(minusItem.stok, -5);

    // Pembelian saat minus menaikkannya dari angka minus (-5 + 10 = 5)
    const supId = (await callWorker(worker, env, '/api/supplier/save', {
      token: bos, body: { kode_warung: 'PB1', nama: 'Supplier Daging' },
    })).json.row.id;
    const buyMinus = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: bos,
      body: { kode_warung: 'PB1', supplier_id: supId, cara_bayar: 'lunas', items: [{ bahan_id: bDaging.id, qty: 10, harga_satuan: 11000 }] },
    });
    assert.strictEqual(buyMinus.status, 200, buyMinus.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, 5, 'Pembelian dari -5 + 10 wajib jadi 5');

    // Menu porsi tetap terkunci ketat untuk pelayan & katalog
    const porsiPel = await callWorker(worker, env, '/api/order/create', {
      token: pelayan,
      body: { kode_warung: 'PB1', data: { meja: '4', menu: 'Puding Habis', menu_id: mPorsi, qty: 1, harga: 8000, dapur: 'Dapur Utama', status: 'baru', pelayan: 'Pelayan PB' } },
    });
    assert.strictEqual(porsiPel.status, 400, 'Menu porsi habis tetap terkunci untuk pelayan');
  });

  console.log('ALL 6/6 paket-b-cara-stok-bahan-satuan tests passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
