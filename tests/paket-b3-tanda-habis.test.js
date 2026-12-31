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

async function callWorker(worker, env, pathname, { method = 'POST', body = null, token = '', extraHeaders = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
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

function setupEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));

  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, katalog, negara, mata_uang, created_at, updated_at)
     VALUES ('lic_b3', 'B3', 'Warung Paket B3', 'b3@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, 'MY', 'MYR', ?, ?)`
  ).run(now, now);
  sqlite.prepare(
    `INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_1', 'B3', 'Dapur Utama', ?, ?)`
  ).run(now, now);

  const kv = makeMockKv();
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: kv,
    APP_ENV: 'test',
    PAYMENT_WEBHOOK_SECRET: 'wh_b3_secret',
  };

  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos', JSON.stringify({ kode_warung: 'B3', peran: 'bos', nama: 'Bos B3', expiresAt }));
    await kv.put('shop_sess:tok_kasir', JSON.stringify({ kode_warung: 'B3', peran: 'kasir', nama: 'Kasir Siti', expiresAt }));
    await kv.put('shop_sess:tok_dapur', JSON.stringify({ kode_warung: 'B3', peran: 'dapur', nama: 'Chef Budi', expiresAt }));
    await kv.put('shop_sess:tok_pelayan', JSON.stringify({ kode_warung: 'B3', peran: 'pelayan', nama: 'Pelayan Andi', expiresAt }));
  }

  return { sqlite, env, seedSessions, bos: 'tok_bos', kasir: 'tok_kasir', dapur: 'tok_dapur', pelayan: 'tok_pelayan' };
}

async function runTest(name, fn) {
  await fn();
  console.log('PASS:', name);
}

async function main() {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const stokMod = await import(pathToFileURL(path.join(ROOT, 'worker/stok.mjs')).href);

  await runTest('1. Izin POST /api/menu/habis: kasir boleh tandai & buka (log nama & peran), bos & dapur boleh, pelayan 403, stok utuh', async () => {
    const { sqlite, env, seedSessions, bos, kasir, dapur, pelayan } = setupEnv();
    await seedSessions();

    const bDaging = (await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'B3', nama: 'Ayam', satuan: 'pcs', stok_awal: 7, harga_beli: 10000 },
    })).json.row;

    const mPorsiRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'B3', nama: 'Nasi Goreng', harga: 18000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 12 },
    })).json;
    const mPorsi = mPorsiRes.id || (mPorsiRes.row && mPorsiRes.row.id);

    const mResepRes = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'B3', nama: 'Ayam Bakar', harga: 25000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json;
    const mResep = mResepRes.id || (mResepRes.row && mResepRes.row.id);
    await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'B3', menu_id: mResep, rincian: [{ bahan_id: bDaging.id, qty: 1, satuan: 'pcs' }] },
    });

    // Pelayan ditolak 403
    const pelDeny = await callWorker(worker, env, '/api/menu/habis', {
      token: pelayan, body: { kode_warung: 'B3', menu_id: mPorsi, habis: true },
    });
    assert.strictEqual(pelDeny.status, 403, 'Pelayan wajib ditolak 403 di /api/menu/habis');

    // Kasir menandai habis -> 200, log TANDAI_HABIS catat nama & peran kasir
    const kasMark = await callWorker(worker, env, '/api/menu/habis', {
      token: kasir, body: { kode_warung: 'B3', menu_id: mPorsi, habis: true },
    });
    assert.strictEqual(kasMark.status, 200, kasMark.text);
    assert.strictEqual(kasMark.json.row.ditandai_habis, 1);
    assert.strictEqual(kasMark.json.row.ditandai_habis_oleh, 'Kasir Siti');
    assert.ok(kasMark.json.row.ditandai_habis_pada, 'ditandai_habis_pada wajib terisi');

    const logMark = sqlite.prepare("SELECT * FROM logs WHERE aksi = 'TANDAI_HABIS' ORDER BY created_at DESC LIMIT 1").get();
    assert.ok(logMark, 'Log TANDAI_HABIS wajib tercatat');
    assert.ok(String(logMark.oleh).includes('Kasir Siti') && String(logMark.oleh).includes('kasir'), `oleh wajib memuat nama & peran kasir: ${logMark.oleh}`);
    assert.ok(String(logMark.detail).includes('Kasir Siti') && String(logMark.detail).includes('kasir'), `detail wajib memuat nama & peran kasir: ${logMark.detail}`);

    // /api/stok/list wajib mengembalikan ditandai_habis, oleh, dan pada
    const stokList = await callWorker(worker, env, '/api/stok/list', {
      token: bos, body: { kode_warung: 'B3' },
    });
    assert.strictEqual(stokList.status, 200, stokList.text);
    const stokRow = (stokList.json.rows || []).find((r) => r.id === mPorsi);
    assert.ok(stokRow, 'Menu wajib ada di /api/stok/list');
    assert.strictEqual(stokRow.ditandai_habis, 1);
    assert.strictEqual(stokRow.ditandai_habis_oleh, 'Kasir Siti');
    assert.ok(stokRow.ditandai_habis_pada, 'stok/list wajib memuat ditandai_habis_pada');

    // Kasir membuka lagi -> 200, log BUKA_HABIS catat nama & peran kasir, stok tetap 12
    const kasOpen = await callWorker(worker, env, '/api/menu/habis', {
      token: kasir, body: { kode_warung: 'B3', menu_id: mPorsi, habis: false },
    });
    assert.strictEqual(kasOpen.status, 200, kasOpen.text);
    assert.strictEqual(kasOpen.json.row.ditandai_habis, 0);
    const logOpen = sqlite.prepare("SELECT * FROM logs WHERE aksi = 'BUKA_HABIS' ORDER BY created_at DESC LIMIT 1").get();
    assert.ok(logOpen, 'Log BUKA_HABIS wajib tercatat');
    assert.ok(String(logOpen.oleh).includes('Kasir Siti') && String(logOpen.oleh).includes('kasir'));
    assert.strictEqual(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get(mPorsi).stok, 12, 'Stok porsi wajib utuh setelah tandai & buka');

    // Dapur & Bos tetap diizinkan, stok bahan menu resep tetap 7
    const dapMark = await callWorker(worker, env, '/api/menu/habis', {
      token: dapur, body: { kode_warung: 'B3', menu_id: mResep, habis: true },
    });
    assert.strictEqual(dapMark.status, 200, dapMark.text);
    const bosOpen = await callWorker(worker, env, '/api/menu/habis', {
      token: bos, body: { kode_warung: 'B3', menu_id: mResep, habis: false },
    });
    assert.strictEqual(bosOpen.status, 200, bosOpen.text);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bDaging.id).stok, 7, 'Stok bahan resep wajib utuh setelah tandai & buka');
  });

  await runTest('2. POST /api/order/create menolak ditandai_habis = 1 di SEMUA jalur (katalog, pelayan, kasir, bos) untuk porsi, resep (termasuk bahan minus), dan tidak', async () => {
    const { sqlite, env, seedSessions, bos, kasir, pelayan } = setupEnv();
    await seedSessions();

    const bMinusRes = await callWorker(worker, env, '/api/bahan/buat', {
      token: bos, body: { kode_warung: 'B3', nama: 'Daging', satuan: 'pcs', stok_awal: 0, harga_beli: 10000 },
    });
    assert.strictEqual(bMinusRes.status, 200, bMinusRes.text);
    const bMinus = bMinusRes.json.row;
    sqlite.prepare('UPDATE bahan SET stok = -2 WHERE id = ?').run(bMinus.id);

    const mPorsi = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'B3', nama: 'Bakso', harga: 15000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 10 },
    })).json.row.id;

    const mResep = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'B3', nama: 'Steak', harga: 50000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    })).json.row.id;
    await callWorker(worker, env, '/api/rincian/atur', {
      token: bos, body: { kode_warung: 'B3', menu_id: mResep, rincian: [{ bahan_id: bMinus.id, qty: 1, satuan: 'pcs' }] },
    });

    const mTidak = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'B3', nama: 'Air Putih', harga: 2000, dapur: 'Dapur Utama', cara_stok: 'tidak' },
    })).json.row.id;

    for (const mid of [mPorsi, mResep, mTidak]) {
      const r = await callWorker(worker, env, '/api/menu/habis', {
        token: kasir, body: { kode_warung: 'B3', menu_id: mid, habis: true },
      });
      assert.strictEqual(r.status, 200);
    }

    const actors = [
      { label: 'katalog', token: '', source: 'katalog', status: 'tunggu' },
      { label: 'pelayan', token: pelayan, source: '', status: 'baru' },
      { label: 'kasir', token: kasir, source: '', status: 'baru' },
      { label: 'bos', token: bos, source: '', status: 'baru' },
    ];
    for (const [mid, nama] of [[mPorsi, 'Bakso'], [mResep, 'Steak'], [mTidak, 'Air Putih']]) {
      for (const a of actors) {
        const res = await callWorker(worker, env, '/api/order/create', {
          token: a.token,
          body: {
            kode_warung: 'B3',
            source: a.source || undefined,
            data: { meja: '1', menu: nama, menu_id: mid, qty: 1, harga: 10000, status: a.status },
          },
        });
        assert.strictEqual(res.status, 400, `${a.label} wajib ditolak 400 untuk ${nama}, dapat ${res.status}: ${res.text}`);
        assert.strictEqual(res.json && res.json.markedSoldOut, true, `${a.label} wajib mendapat markedSoldOut: true untuk ${nama}`);
      }
    }

    assert.strictEqual(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get(mPorsi).stok, 10);
    assert.strictEqual(sqlite.prepare('SELECT stok FROM bahan WHERE id = ?').get(bMinus.id).stok, -2);
  });

  await runTest('3. Verifikasi manual (satuan & grup) tidak bisa memaksa ditandai_habis, sementara webhook bayar tetap lolos', async () => {
    const { sqlite, env, seedSessions, bos, kasir, pelayan } = setupEnv();
    await seedSessions();

    const mPorsi = (await callWorker(worker, env, '/api/menu/create', {
      token: bos, body: { kode_warung: 'B3', nama: 'Sate', harga: 20000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 5 },
    })).json.row.id;

    // 2 order katalog dibuat SEBELUM menu ditandai habis
    const o1 = await callWorker(worker, env, '/api/order/create', {
      body: { kode_warung: 'B3', source: 'katalog', rowId: 'ord_b3_manual', data: { meja: 'M1', menu: 'Sate', menu_id: mPorsi, qty: 1, items: '{"g":"G-B3-1"}' } },
    });
    assert.strictEqual(o1.status, 200, o1.text);
    const o2 = await callWorker(worker, env, '/api/order/create', {
      body: { kode_warung: 'B3', source: 'katalog', rowId: 'ord_b3_wh', data: { meja: 'M2', menu: 'Sate', menu_id: mPorsi, qty: 2, items: '{"g":"G-B3-WH"}' } },
    });
    assert.strictEqual(o2.status, 200, o2.text);

    // Kasir menandai menu habis manual
    const mark = await callWorker(worker, env, '/api/menu/habis', {
      token: kasir, body: { kode_warung: 'B3', menu_id: mPorsi, habis: true },
    });
    assert.strictEqual(mark.status, 200);

    // Pelayan, kasir, bos (satuan) bahkan dengan paksa: true tetap ditolak 400
    for (const [label, tok] of [['pelayan', pelayan], ['kasir', kasir], ['bos', bos]]) {
      const r = await callWorker(worker, env, '/api/order/update', {
        token: tok,
        body: { kode_warung: 'B3', id: 'ord_b3_manual', paksa: true, data: { status: 'baru' } },
      });
      assert.strictEqual(r.status, 400, `Verifikasi satuan ${label} tidak boleh lolos paksa ditandai_habis`);
      assert.strictEqual(r.json.markedSoldOut, true);
      assert.strictEqual(r.json.needConfirm, false);
    }

    // Verifikasi grup oleh bos & kasir dengan paksa: true juga ditolak 400
    for (const [label, tok] of [['kasir', kasir], ['bos', bos]]) {
      const rg = await callWorker(worker, env, '/api/order/verifikasi-grup', {
        token: tok,
        body: { kode_warung: 'B3', meja: 'M1', grup: 'G-B3-1', paksa: true },
      });
      assert.strictEqual(rg.status, 400, `Verifikasi grup ${label} tidak boleh lolos paksa ditandai_habis`);
      assert.strictEqual(rg.json.markedSoldOut, true);
      assert.strictEqual(rg.json.needConfirm, false);
    }
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_b3_manual').status, 'tunggu');
    assert.strictEqual(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get(mPorsi).stok, 5);

    // Pengaman langsung di buildVerifikasiOrdersPlan: allowSoldOut tanpa isWebhookBayar tetap ditolak
    const rowManual = sqlite.prepare('SELECT * FROM orders WHERE id = ?').get('ord_b3_manual');
    const directNoFlag = await stokMod.buildVerifikasiOrdersPlan(env, { ok: true, kode: 'B3', role: 'bos', actorNama: 'Bos' }, [rowManual], {
      paksa: true,
      allowNegative: true,
      allowSoldOut: true,
      isWebhookBayar: false,
    });
    assert.strictEqual(directNoFlag.ok, false, 'allowSoldOut tanpa isWebhookBayar wajib ditolak');
    assert.strictEqual(directNoFlag.markedSoldOut, true);

    // Jalur webhook pembayaran: pesanan yang sudah dibayar pelanggan tetap lolos tunggu -> baru
    const whRes = await callWorker(worker, env, '/api/webhook/payment', {
      body: { orderIds: ['ord_b3_wh'], status_pembayaran: 'paid' },
      extraHeaders: { 'X-Webhook-Secret': 'wh_b3_secret' },
    });
    assert.strictEqual(whRes.status, 200, whRes.text);
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_b3_wh').status, 'baru', 'Webhook bayar wajib meloloskan pesanan tunggu->baru meski menu ditandai habis');
    assert.strictEqual(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get(mPorsi).stok, 3, 'Webhook bayar memotong stok 5 -> 3');
  });

  await runTest('4. UI statis & cache: kasir tombol satu ketukan + hapus dialog manual, bos-stok tampil badge/siapa/jam + tombol, cache kasirmudah-v81', async () => {
    const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
    assert.ok(kasirJs.includes('function toggleMenuHabisKasir('), 'kasir.js wajib punya toggleMenuHabisKasir');
    assert.ok(!kasirJs.includes('konfirmasiHabisKasirSekali'), 'kasir.js wajib menghapus konfirmasiHabisKasirSekali');
    assert.ok(!kasirJs.includes('_konfirmasiHabisKasir'), 'kasir.js wajib menghapus _konfirmasiHabisKasir');
    assert.ok(kasirJs.includes('konfirmasiStokKurangKasirSekali'), 'kasir.js wajib mempertahankan konfirmasiStokKurangKasirSekali untuk porsi');
    assert.ok(kasirJs.includes('disabled') && kasirJs.includes('menu_ditandai_habis'), 'kasir.js wajib menonaktifkan tombol pesan saat ditandai habis');

    const bosStokJs = fs.readFileSync(path.join(ROOT, 'bos-stok.js'), 'utf8');
    assert.ok(bosStokJs.includes('ditandai_habis_oleh') && bosStokJs.includes('ditandai_habis_pada'), 'bos-stok.js wajib menampilkan siapa dan jam berapa');
    assert.ok(bosStokJs.includes('toggleMenuHabisBos('), 'bos-stok.js wajib punya tombol satu ketukan toggleMenuHabisBos');

    const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    assert.ok(swJs.includes("const CACHE = 'kasirmudah-v81';"), 'sw.js wajib kasirmudah-v81');
  });

  console.log('\nHASIL paket-b3-tanda-habis: 4/4 lulus');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
