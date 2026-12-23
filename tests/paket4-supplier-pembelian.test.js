const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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

function setupEnv({ apply0009 = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  const migs = [
    'migrations/0001_baseline.sql',
    'migrations/0002_paket1_meja_order_bayar.sql',
    'migrations/0003_webhook_audit_fields.sql',
    'migrations/0004_payment_issue_resolve.sql',
    'migrations/0005_order_batal_alasan.sql',
    'migrations/0006_absensi_staf.sql',
    'migrations/0007_jadwal_staf.sql',
    'migrations/0008_komisi_staf.sql',
  ];
  if (apply0009) migs.push('migrations/0009_supplier_pembelian.sql');
  for (const m of migs) sqlite.exec(loadSql(m));

  const now = new Date().toISOString();
  const insLic = sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
     VALUES (?, ?, ?, ?, '1234', 1, '2099-12-31', 'RM 99', 'bulanan', ?, ?)`
  );
  insLic.run('lic_a', 'SP1', 'Kedai Satu', 'a@test.com', now, now);
  insLic.run('lic_b', 'SP2', 'Kedai Dua', 'b@test.com', now, now);

  const ADMIN_KV = makeMockKv();
  const expiresAt = Date.now() + 3600 * 1000;
  ADMIN_KV.put('shop_sess:tok_bos_a', JSON.stringify({ kode_warung: 'SP1', peran: 'bos', nama: 'BOS A', expiresAt }));
  ADMIN_KV.put('shop_sess:tok_kasir_a', JSON.stringify({ kode_warung: 'SP1', peran: 'kasir', nama: 'Kasir A', expiresAt }));
  ADMIN_KV.put('shop_sess:tok_bos_b', JSON.stringify({ kode_warung: 'SP2', peran: 'bos', nama: 'BOS B', expiresAt }));

  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV };
  return { sqlite, env };
}

(async () => {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const { hitungHargaRataTertimbang } = await import(pathToFileURL(path.join(ROOT, 'worker/pembelian.mjs')).href);

  // 1. Unit test rumus rata-rata tertimbang
  assert.strictEqual(hitungHargaRataTertimbang(0, null, 10, 12), 12);
  assert.strictEqual(hitungHargaRataTertimbang(5, null, 10, 14), 14);
  assert.strictEqual(hitungHargaRataTertimbang(-2, 10, 5, 16), 16);
  assert.strictEqual(hitungHargaRataTertimbang(10, 12, 10, 16), 14);
  assert.strictEqual(hitungHargaRataTertimbang(5, 10, 15, 14), 13);
  assert.strictEqual(hitungHargaRataTertimbang(10, 12, 10, 0), 6);
  console.log('PASS: 1. Rumus harga rata-rata tertimbang akurat untuk semua edge case');

  // 2. Migrasi 0009 aditif & auto-ensure tabel pada DB lama
  {
    const { env: envOld, sqlite: sqOld } = setupEnv({ apply0009: false });
    const r = await callWorker(worker, envOld, '/api/supplier/list', { token: 'tok_bos_a', body: { kode_warung: 'SP1' } });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.json.rows, []);
    const tbls = sqOld.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('suppliers','pembelian','pembelian_item')").all();
    assert.strictEqual(tbls.length, 3);
  }
  console.log('PASS: 2. Migrasi 0009 valid dan DB lama otomatis membuat tabel suppliers/pembelian/pembelian_item');

  // 3. Supplier CRUD, duplikat, nonaktif/aktif, otorisasi, isolasi kedai
  const { env, sqlite } = setupEnv({ apply0009: true });
  const rNonBos = await callWorker(worker, env, '/api/supplier/list', { token: 'tok_kasir_a', body: { kode_warung: 'SP1' } });
  assert.strictEqual(rNonBos.status, 403);

  const s1 = await callWorker(worker, env, '/api/supplier/save', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', nama: 'Ayam Segar', hp: '0123456789', alamat: 'Pasar Pagi', catatan: 'Hantar pagi' },
  });
  assert.strictEqual(s1.status, 200);
  const supId = s1.json.row.id;
  assert.strictEqual(s1.json.row.nama, 'Ayam Segar');
  assert.strictEqual(s1.json.row.aktif, 1);

  const sDup = await callWorker(worker, env, '/api/supplier/save', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', nama: 'ayam segar' },
  });
  assert.strictEqual(sDup.status, 409);

  const sUpd = await callWorker(worker, env, '/api/supplier/save', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', supplier_id: supId, nama: 'Ayam Segar Jaya', hp: '0199999999', alamat: 'Jalan Baru', catatan: 'COD' },
  });
  assert.strictEqual(sUpd.status, 200);
  assert.strictEqual(sUpd.json.row.nama, 'Ayam Segar Jaya');
  assert.strictEqual(sUpd.json.row.hp, '0199999999');

  // Isolasi kedai B tidak boleh ubah / lihat supplier kedai A
  const sBList = await callWorker(worker, env, '/api/supplier/list', { token: 'tok_bos_b', body: { kode_warung: 'SP2' } });
  assert.strictEqual(sBList.json.rows.length, 0);
  const sBCross = await callWorker(worker, env, '/api/supplier/save', {
    token: 'tok_bos_b',
    body: { kode_warung: 'SP2', supplier_id: supId, nama: 'Hacked' },
  });
  assert.strictEqual(sBCross.status, 403);

  // Nonaktifkan -> tidak bisa dipakai buat pembelian baru -> aktifkan lagi
  const sOff = await callWorker(worker, env, '/api/supplier/toggle', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', supplier_id: supId, aktif: 0 },
  });
  assert.strictEqual(sOff.json.row.aktif, 0);

  const bAyamRes = await callWorker(worker, env, '/api/bahan/buat', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', nama: 'Ayam', satuan: 'kilo', stok_awal: 10, harga_beli: 12 },
  });
  assert.strictEqual(bAyamRes.status, 200);
  const idAyam = bAyamRes.json.row.id;

  const bGulaRes = await callWorker(worker, env, '/api/bahan/buat', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', nama: 'Gula', satuan: 'kilo', stok_awal: 0, harga_beli: null },
  });
  assert.strictEqual(bGulaRes.status, 200);
  const idGula = bGulaRes.json.row.id;

  const pOff = await callWorker(worker, env, '/api/pembelian/simpan', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', supplier_id: supId, items: [{ bahan_id: idAyam, qty: 5, harga_satuan: 15 }] },
  });
  assert.strictEqual(pOff.status, 400);

  await callWorker(worker, env, '/api/supplier/toggle', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', supplier_id: supId, aktif: 1 },
  });
  console.log('PASS: 3. Supplier CRUD, duplikat, nonaktif/aktif, otorisasi BOS, dan isolasi kedai valid');

  // 4. Siapkan menu resep: Nasi Ayam = 0.5 kg Ayam (modal awal = 6.00)
  const nowMenu = new Date().toISOString();
  const idMenu = 'menu_ayam_bakar';
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)'
  ).run(idMenu, 'SP1', 'Ayam Bakar', 15, 0, 'Dapur Utama', 'Makanan', 0, '', 'resep', nowMenu, nowMenu);
  const rSet = await callWorker(worker, env, '/api/rincian/atur', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', menu_id: idMenu, rincian: [{ bahan_id: idAyam, qty: 0.5, satuan: 'kilo' }] },
  });
  assert.strictEqual(rSet.status, 200);
  let menuRow = sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(idMenu);
  assert.strictEqual(Number(menuRow.modal), 6);

  // 5. Validasi pembelian & simpan Nota #1 (Ayam 10kg @ 16 -> weighted avg (10*12+10*16)/20 = 14, modal = 7; Gula 5kg @ 4 -> harga 4)
  const pDupItem = await callWorker(worker, env, '/api/pembelian/simpan', {
    token: 'tok_bos_a',
    body: {
      kode_warung: 'SP1', supplier_id: supId,
      items: [{ bahan_id: idAyam, qty: 1, harga_satuan: 10 }, { bahan_id: idAyam, qty: 2, harga_satuan: 12 }],
    },
  });
  assert.strictEqual(pDupItem.status, 400);

  const pKasir = await callWorker(worker, env, '/api/pembelian/simpan', {
    token: 'tok_kasir_a',
    body: { kode_warung: 'SP1', supplier_id: supId, items: [{ bahan_id: idAyam, qty: 5, harga_satuan: 15 }] },
  });
  assert.strictEqual(pKasir.status, 403);

  const n1 = await callWorker(worker, env, '/api/pembelian/simpan', {
    token: 'tok_bos_a',
    body: {
      kode_warung: 'SP1',
      supplier_id: supId,
      tanggal: '2026-12-20',
      catatan: 'Nota #1',
      items: [
        { bahan_id: idAyam, qty: 10, harga_satuan: 16 },
        { bahan_id: idGula, qty: 5, harga_satuan: 4 },
      ],
    },
  });
  assert.strictEqual(n1.status, 200);
  const nota1Id = n1.json.row.id;
  assert.strictEqual(n1.json.row.total, 180); // 160 + 20
  assert.strictEqual(n1.json.row.items.length, 2);

  let ayamDb = sqlite.prepare('SELECT stok, harga_beli FROM bahan WHERE id = ?').get(idAyam);
  let gulaDb = sqlite.prepare('SELECT stok, harga_beli FROM bahan WHERE id = ?').get(idGula);
  menuRow = sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(idMenu);
  assert.strictEqual(Number(ayamDb.stok), 20);
  assert.strictEqual(Number(ayamDb.harga_beli), 14);
  assert.strictEqual(Number(gulaDb.stok), 5);
  assert.strictEqual(Number(gulaDb.harga_beli), 4);
  assert.strictEqual(Number(menuRow.modal), 7);

  const ps1 = sqlite.prepare("SELECT * FROM pergerakan_stok WHERE kedai = 'SP1' AND ref_jenis = 'pembelian' AND ref_id = ?").all(nota1Id);
  assert.strictEqual(ps1.length, 2);
  console.log('PASS: 4. Nota pembelian menambah stok, hitung rata-rata tertimbang, catat pergerakan_stok, dan update modal resep');

  // 6. Nota #2 (Ayam 20kg @ 18 -> weighted avg (20*14 + 20*18)/40 = 16, modal = 8)
  const n2 = await callWorker(worker, env, '/api/pembelian/simpan', {
    token: 'tok_bos_a',
    body: {
      kode_warung: 'SP1',
      supplier_id: supId,
      tanggal: '2026-12-21',
      catatan: 'Nota #2',
      items: [{ bahan_id: idAyam, qty: 20, harga_satuan: 18 }],
    },
  });
  assert.strictEqual(n2.status, 200);
  const nota2Id = n2.json.row.id;
  ayamDb = sqlite.prepare('SELECT stok, harga_beli FROM bahan WHERE id = ?').get(idAyam);
  menuRow = sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(idMenu);
  assert.strictEqual(Number(ayamDb.stok), 40);
  assert.strictEqual(Number(ayamDb.harga_beli), 16);
  assert.strictEqual(Number(menuRow.modal), 8);

  // 7. Batal Nota #1 (bukan nota terakhir!) -> tanpa alasan 400, dengan alasan:
  // Ayam: stok 40-10=30; harga replay: (10*12 + 20*18)/30 = 480/30 = 16; Gula: stok 0, harga kembali NULL
  const bNoReason = await callWorker(worker, env, '/api/pembelian/batal', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', pembelian_id: nota1Id, alasan: '' },
  });
  assert.strictEqual(bNoReason.status, 400);

  const b1 = await callWorker(worker, env, '/api/pembelian/batal', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', pembelian_id: nota1Id, alasan: 'Salah nota #1' },
  });
  assert.strictEqual(b1.status, 200);
  assert.strictEqual(b1.json.row.status, 'batal');

  // Batal ulang harus ditolak 409
  const b1Again = await callWorker(worker, env, '/api/pembelian/batal', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', pembelian_id: nota1Id, alasan: 'Double' },
  });
  assert.strictEqual(b1Again.status, 409);

  ayamDb = sqlite.prepare('SELECT stok, harga_beli FROM bahan WHERE id = ?').get(idAyam);
  gulaDb = sqlite.prepare('SELECT stok, harga_beli FROM bahan WHERE id = ?').get(idGula);
  menuRow = sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(idMenu);
  assert.strictEqual(Number(ayamDb.stok), 30);
  assert.strictEqual(Number(ayamDb.harga_beli), 16); // (10*12 + 20*18)/30 = 16
  assert.strictEqual(Number(gulaDb.stok), 0);
  assert.strictEqual(gulaDb.harga_beli, null); // kembali ke NULL seperti sebelum Nota #1!
  assert.strictEqual(Number(menuRow.modal), 8);

  // 8. Batal Nota #2 sekarang -> kembali tepat ke awal (Ayam stok 10, harga 12, modal 6)
  const b2 = await callWorker(worker, env, '/api/pembelian/batal', {
    token: 'tok_bos_a',
    body: { kode_warung: 'SP1', pembelian_id: nota2Id, alasan: 'Salah nota #2' },
  });
  assert.strictEqual(b2.status, 200);
  ayamDb = sqlite.prepare('SELECT stok, harga_beli FROM bahan WHERE id = ?').get(idAyam);
  menuRow = sqlite.prepare('SELECT modal FROM menus WHERE id = ?').get(idMenu);
  assert.strictEqual(Number(ayamDb.stok), 10);
  assert.strictEqual(Number(ayamDb.harga_beli), 12);
  assert.strictEqual(Number(menuRow.modal), 6);

  const psBatal = sqlite.prepare("SELECT * FROM pergerakan_stok WHERE kedai = 'SP1' AND ref_jenis = 'pembelian_batal'").all();
  assert.strictEqual(psBatal.length, 3); // 2 dari nota #1 + 1 dari nota #2
  console.log('PASS: 5. Pembatalan nota berurutan maupun tidak berurutan memulihkan stok, harga beli (termasuk NULL), modal resep, dan riwayat stok');

  // 9. Sanity UI bos.html, bos-supplier.js, dan kamus bahasa-core.js + lang-*.js (ms/id/en)
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const bosSupplierJs = fs.readFileSync(path.join(ROOT, 'bos-supplier.js'), 'utf8');
  assert.ok(bosHtml.includes('id="supplierBosCard"') && bosHtml.includes('id="pembelianBosCard"'));
  assert.ok(bosHtml.includes('id="modalSupplierBos"') && bosHtml.includes('id="modalPembelianBos"') && bosHtml.includes('id="modalBatalPembelianBos"'));
  assert.ok(bosSupplierJs.includes('/api/supplier/save') && bosSupplierJs.includes('/api/pembelian/simpan') && bosSupplierJs.includes('/api/pembelian/batal'));

  const win = { localStorage: { getItem: () => null, setItem: () => {} }, location: {}, addEventListener: () => {} };
  const ctx = { window: win, localStorage: win.localStorage, document: { readyState: 'loading', addEventListener: () => {}, querySelectorAll: () => [], getElementById: () => null }, fetch: () => Promise.resolve({ ok: false }), console, setTimeout, clearTimeout };
  vm.createContext(ctx);
  for (const f of ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const K = win.KAMUS_KASIRMUDAH;
  const supPmbKeys = Object.keys(K.id).filter((k) => k.startsWith('sup_') || k.startsWith('pmb_'));
  assert.ok(supPmbKeys.length >= 50, 'Kunci sup_* dan pmb_* lengkap');
  for (const k of supPmbKeys) {
    assert.ok(K.ms[k] && String(K.ms[k]).trim(), `ms missing ${k}`);
    assert.ok(K.id[k] && String(K.id[k]).trim(), `id missing ${k}`);
    assert.ok(K.en[k] && String(K.en[k]).trim(), `en missing ${k}`);
  }
  console.log(`PASS: 6. UI BOS & kamus bahasa-core.js + lang-*.js lengkap (${supPmbKeys.length} kunci sup_*/pmb_* di ms/id/en)`);

  console.log('HASIL paket4-supplier-pembelian: 6/6 lulus');
})().catch((err) => {
  console.error('GAGAL paket4-supplier-pembelian:', err);
  process.exit(1);
});
