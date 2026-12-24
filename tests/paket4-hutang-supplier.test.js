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

function setupEnv({ apply0010 = true } = {}) {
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
    'migrations/0009_supplier_pembelian.sql',
  ];
  if (apply0010) migs.push('migrations/0010_hutang_supplier.sql');
  for (const m of migs) sqlite.exec(loadSql(m));

  const now = new Date().toISOString();
  const insLic = sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
     VALUES (?, ?, ?, ?, '1234', 1, '2099-12-31', 'RM 99', 'bulanan', ?, ?)`
  );
  insLic.run('lic_a', 'HT1', 'Kedai Satu', 'a@test.com', now, now);
  insLic.run('lic_b', 'HT2', 'Kedai Dua', 'b@test.com', now, now);

  const kv = makeMockKv();
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: kv,
    APP_ENV: 'test',
  };

  const sessions = {
    bosA: 'tok_bos_a',
    kasirA: 'tok_kasir_a',
    bosB: 'tok_bos_b',
  };

  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:' + sessions.bosA, JSON.stringify({ kode_warung: 'HT1', peran: 'bos', nama: 'Bos Satu', expiresAt }));
    await kv.put('shop_sess:' + sessions.kasirA, JSON.stringify({ kode_warung: 'HT1', peran: 'kasir', nama: 'Kasir Satu', expiresAt }));
    await kv.put('shop_sess:' + sessions.bosB, JSON.stringify({ kode_warung: 'HT2', peran: 'bos', nama: 'Bos Dua', expiresAt }));
  }

  return { sqlite, env, sessions, seedSessions };
}

function addDays(ymd, delta) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function loadBahasaKamus() {
  const code = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  let captured = null;
  const patched = code.replace(
    'function T(kunci){',
    'window.__CAPTURE_KAMUS = KAMUS;\n  function T(kunci){'
  );
  const sandbox = {
    window: {},
    localStorage: { getItem: () => 'ms', setItem: () => {} },
    document: { querySelectorAll: () => [], addEventListener: () => {}, documentElement: {}, title: '', readyState: 'loading' },
    navigator: { language: 'ms' },
  };
  vm.runInNewContext(patched, sandbox);
  captured = sandbox.window.__CAPTURE_KAMUS;
  assert(captured && captured.ms && captured.id && captured.en, 'KAMUS must have ms, id, en');
  return captured;
}

async function main() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const { addDaysYmd, formatYmdInTz } = await import(pathToFileURL(path.join(ROOT, 'worker/helpers.mjs')).href);
  const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');

  let passed = 0;
  async function runTest(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await runTest('1. Migration 0010 and auto-upgrade from 0009 DB', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0010: false });
    await seedSessions();
    const res = await callWorker(worker, env, '/api/hutang/ringkasan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1' },
    });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.summary.total_hutang_sen, 0);
    assert.deepStrictEqual(res.json.suppliers, []);
  });

  await runTest('2. Create lunas, hutang, and sebagian notes with validations', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0010: true });
    await seedSessions();

    const sup = await callWorker(worker, env, '/api/supplier/save', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', nama: 'Pembekal Beras' },
    });
    assert.strictEqual(sup.status, 200);
    const supId = sup.json.row.id;

    const bahan = await callWorker(worker, env, '/api/bahan/buat', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', nama: 'Beras', satuan: 'kilo', stok_awal: 0, harga_beli: 0 },
    });
    assert.strictEqual(bahan.status, 200, bahan.text);
    const bahanId = bahan.json.row.id;

    // Missing jatuh_tempo for hutang -> 400
    const badHutang = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'HT1', supplier_id: supId, cara_bayar: 'hutang',
        items: [{ bahan_id: bahanId, qty: 10, harga_satuan: 5 }],
      },
    });
    assert.strictEqual(badHutang.status, 400);

    // Invalid bayar_awal for sebagian (<= 0 and >= total) -> 400
    const badDp0 = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'HT1', supplier_id: supId, cara_bayar: 'sebagian', bayar_awal: 0,
        jatuh_tempo: addDays(today, 5),
        items: [{ bahan_id: bahanId, qty: 10, harga_satuan: 5 }],
      },
    });
    assert.strictEqual(badDp0.status, 400);

    const badDpFull = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'HT1', supplier_id: supId, cara_bayar: 'sebagian', bayar_awal: 50,
        jatuh_tempo: addDays(today, 5),
        items: [{ bahan_id: bahanId, qty: 10, harga_satuan: 5 }],
      },
    });
    assert.strictEqual(badDpFull.status, 400);

    // Valid hutang note (total 100)
    const nHutang = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'HT1', supplier_id: supId, cara_bayar: 'hutang',
        jatuh_tempo: addDays(today, 3),
        items: [{ bahan_id: bahanId, qty: 20, harga_satuan: 5 }],
      },
    });
    assert.strictEqual(nHutang.status, 200, nHutang.text);
    assert.strictEqual(nHutang.json.row.status_bayar, 'hutang');
    assert.strictEqual(nHutang.json.row.dibayar_sen, 0);
    assert.strictEqual(nHutang.json.row.sisa_sen, 10000);
    assert.strictEqual(nHutang.json.row.jumlah_bayar_aktif, 0);

    // Valid sebagian note (total 100, DP 40 via transfer)
    const nSebagian = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'HT1', supplier_id: supId, cara_bayar: 'sebagian',
        bayar_awal: 40, metode_bayar: 'transfer',
        jatuh_tempo: addDays(today, 10),
        items: [{ bahan_id: bahanId, qty: 20, harga_satuan: 5 }],
      },
    });
    assert.strictEqual(nSebagian.status, 200, nSebagian.text);
    assert.strictEqual(nSebagian.json.row.status_bayar, 'sebagian');
    assert.strictEqual(nSebagian.json.row.dibayar_sen, 4000);
    assert.strictEqual(nSebagian.json.row.sisa_sen, 6000);
    assert.strictEqual(nSebagian.json.row.jumlah_bayar_aktif, 1);
    assert.strictEqual(nSebagian.json.row.pembayaran[0].metode, 'transfer');

    // Valid lunas cash note (0 pembayaran rows -> directly cancellable)
    const nLunas = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'HT1', supplier_id: supId, cara_bayar: 'lunas',
        items: [{ bahan_id: bahanId, qty: 5, harga_satuan: 4 }],
      },
    });
    assert.strictEqual(nLunas.status, 200, nLunas.text);
    assert.strictEqual(nLunas.json.row.status_bayar, 'lunas');
    assert.strictEqual(nLunas.json.row.sisa_sen, 0);
    assert.strictEqual(nLunas.json.row.jumlah_bayar_aktif, 0);

    const cancelLunas = await callWorker(worker, env, '/api/pembelian/batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: nLunas.json.row.id, alasan: 'Salah nota tunai' },
    });
    assert.strictEqual(cancelLunas.status, 200, cancelLunas.text);
    assert.strictEqual(cancelLunas.json.row.status, 'batal');
  });

  await runTest('3. Summary groups per supplier and marks overdue vs due-this-week', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0010: true });
    await seedSessions();

    const s1 = (await callWorker(worker, env, '/api/supplier/save', { token: sessions.bosA, body: { kode_warung: 'HT1', nama: 'Sup Minggu Ini' } })).json.row.id;
    const s2 = (await callWorker(worker, env, '/api/supplier/save', { token: sessions.bosA, body: { kode_warung: 'HT1', nama: 'Sup Lewat' } })).json.row.id;
    const b = (await callWorker(worker, env, '/api/bahan/buat', { token: sessions.bosA, body: { kode_warung: 'HT1', nama: 'Gula', satuan: 'kilo', stok_awal: 0, harga_beli: 0 } })).json.row.id;

    // Due this week (in 4 days): 50
    await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', supplier_id: s1, cara_bayar: 'hutang', jatuh_tempo: addDaysYmd(today, 4), items: [{ bahan_id: b, qty: 10, harga_satuan: 5 }] },
    });
    // Due later (in 20 days): 80
    await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', supplier_id: s1, cara_bayar: 'hutang', jatuh_tempo: addDaysYmd(today, 20), items: [{ bahan_id: b, qty: 16, harga_satuan: 5 }] },
    });
    // Overdue (3 days ago): 70
    await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', supplier_id: s2, cara_bayar: 'hutang', jatuh_tempo: addDaysYmd(today, -3), items: [{ bahan_id: b, qty: 14, harga_satuan: 5 }] },
    });

    const ring = await callWorker(worker, env, '/api/hutang/ringkasan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1' },
    });
    assert.strictEqual(ring.status, 200, ring.text);
    assert.strictEqual(ring.json.summary.total_hutang_sen, 20000);
    assert.strictEqual(ring.json.summary.jatuh_tempo_minggu_ini_sen, 5000);
    assert.strictEqual(ring.json.summary.lewat_jatuh_tempo_sen, 7000);
    assert.strictEqual(ring.json.summary.jumlah_nota_belum_lunas, 3);
    assert.strictEqual(ring.json.summary.jumlah_nota_minggu_ini, 1);
    assert.strictEqual(ring.json.summary.jumlah_nota_lewat, 1);

    // Overdue supplier must be sorted first
    assert.strictEqual(ring.json.suppliers.length, 2);
    assert.strictEqual(ring.json.suppliers[0].supplier_id, s2);
    assert.strictEqual(ring.json.suppliers[0].lewat_jatuh_tempo, true);
    assert.strictEqual(ring.json.suppliers[0].sisa_sen, 7000);
    assert.strictEqual(ring.json.suppliers[1].supplier_id, s1);
    assert.strictEqual(ring.json.suppliers[1].sisa_sen, 13000);

    // Non-BOS denied (403)
    const nonBos = await callWorker(worker, env, '/api/hutang/ringkasan', {
      token: sessions.kasirA,
      body: { kode_warung: 'HT1' },
    });
    assert.strictEqual(nonBos.status, 403);
  });

  await runTest('4. Record payments, reject overpayment, auto-mark lunas, cancel-guard & payment rollback', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0010: true });
    await seedSessions();

    const s = (await callWorker(worker, env, '/api/supplier/save', { token: sessions.bosA, body: { kode_warung: 'HT1', nama: 'Sup Ayam' } })).json.row.id;
    const b = (await callWorker(worker, env, '/api/bahan/buat', { token: sessions.bosA, body: { kode_warung: 'HT1', nama: 'Ayam', satuan: 'kilo', stok_awal: 0, harga_beli: 0 } })).json.row.id;

    const notaRes = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', supplier_id: s, cara_bayar: 'hutang', jatuh_tempo: addDays(today, 2), items: [{ bahan_id: b, qty: 10, harga_satuan: 10 }] },
    });
    const notaId = notaRes.json.row.id;

    // Cross-shop BOS denied payment
    const crossPay = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosB,
      body: { kode_warung: 'HT2', pembelian_id: notaId, jumlah: 20, metode: 'tunai' },
    });
    assert.strictEqual(crossPay.status, 403);

    // Non-BOS denied payment
    const kasirPay = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.kasirA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, jumlah: 20, metode: 'tunai' },
    });
    assert.strictEqual(kasirPay.status, 403);

    // Invalid metode -> 400
    const badMetode = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, jumlah: 20, metode: 'cek' },
    });
    assert.strictEqual(badMetode.status, 400);

    // Overpayment -> 400
    const overPay = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, jumlah: 101, metode: 'tunai' },
    });
    assert.strictEqual(overPay.status, 400);

    // First partial payment: 40 via qr
    const p1 = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, jumlah: 40, metode: 'qr', catatan: 'Bayar #1' },
    });
    assert.strictEqual(p1.status, 200, p1.text);
    assert.strictEqual(p1.json.row.status_bayar, 'sebagian');
    assert.strictEqual(p1.json.row.dibayar_sen, 4000);
    assert.strictEqual(p1.json.row.sisa_sen, 6000);
    const p1Id = p1.json.bayar.id;

    // Requirement 6: cannot cancel nota while active payment exists -> 409
    const blockedCancel = await callWorker(worker, env, '/api/pembelian/batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, alasan: 'Coba batal paksa' },
    });
    assert.strictEqual(blockedCancel.status, 409);

    // Second payment settles remaining 60 -> auto lunas
    const p2 = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, jumlah: 60, metode: 'transfer', catatan: 'Pelunasan' },
    });
    assert.strictEqual(p2.status, 200, p2.text);
    assert.strictEqual(p2.json.row.status_bayar, 'lunas');
    assert.strictEqual(p2.json.row.dibayar_sen, 10000);
    assert.strictEqual(p2.json.row.sisa_sen, 0);
    const p2Id = p2.json.bayar.id;

    // Payment on already paid note -> 409
    const extraPay = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, jumlah: 1, metode: 'tunai' },
    });
    assert.strictEqual(extraPay.status, 409);

    // Cancel payment without alasan -> 400
    const badCancelPay = await callWorker(worker, env, '/api/pembelian/bayar-batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', bayar_id: p2Id, alasan: '' },
    });
    assert.strictEqual(badCancelPay.status, 400);

    // Cancel p2 -> sisa returns to 60, status sebagian
    const cp2 = await callWorker(worker, env, '/api/pembelian/bayar-batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', bayar_id: p2Id, alasan: 'Transfer gagal' },
    });
    assert.strictEqual(cp2.status, 200, cp2.text);
    assert.strictEqual(cp2.json.row.status_bayar, 'sebagian');
    assert.strictEqual(cp2.json.row.dibayar_sen, 4000);
    assert.strictEqual(cp2.json.row.sisa_sen, 6000);

    // Still cannot cancel nota because p1 is active
    const stillBlocked = await callWorker(worker, env, '/api/pembelian/batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, alasan: 'Masih ada DP' },
    });
    assert.strictEqual(stillBlocked.status, 409);

    // Cancel p1 -> sisa returns to 100, status hutang
    const cp1 = await callWorker(worker, env, '/api/pembelian/bayar-batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', bayar_id: p1Id, alasan: 'QR duplikat' },
    });
    assert.strictEqual(cp1.status, 200, cp1.text);
    assert.strictEqual(cp1.json.row.status_bayar, 'hutang');
    assert.strictEqual(cp1.json.row.dibayar_sen, 0);
    assert.strictEqual(cp1.json.row.sisa_sen, 10000);
    assert.strictEqual(cp1.json.row.jumlah_bayar_aktif, 0);

    // Now cancelling the nota succeeds!
    const okCancel = await callWorker(worker, env, '/api/pembelian/batal', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1', pembelian_id: notaId, alasan: 'Semua bayar sudah batal' },
    });
    assert.strictEqual(okCancel.status, 200, okCancel.text);
    assert.strictEqual(okCancel.json.row.status, 'batal');

    // Summary should now be 0
    const ring = await callWorker(worker, env, '/api/hutang/ringkasan', {
      token: sessions.bosA,
      body: { kode_warung: 'HT1' },
    });
    assert.strictEqual(ring.json.summary.total_hutang_sen, 0);
  });

  await runTest('5. UI elements and ms/id/en dictionary completeness', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, 'bos-supplier.js'), 'utf8');
    for (const id of [
      'dashboardHutangCard', 'dashHtgTotal', 'dashHtgMingguIni',
      'hutangSupplierBosCard', 'listHutangSupplierBos',
      'pmbCaraBayarSelect', 'pmbBayarWrap', 'pmbBayarAwalInput', 'pmbMetodeAwalSelect', 'pmbJatuhTempoWrap', 'pmbJatuhTempoInput',
      'filterPmbStatusBayar',
      'modalBayarHutangBos', 'modalBatalBayarHutangBos',
    ]) {
      assert(html.includes(`id="${id}"`), `Missing id="${id}" in bos.html`);
    }
    for (const fn of [
      'muatHutangRingkasanBos', 'bukaModalBayarHutang', 'simpanBayarHutangBos',
      'bukaModalBatalBayar', 'konfirmBatalBayarBos', 'onUbahCaraBayarPembelian',
    ]) {
      assert(js.includes(`window.${fn} =`), `Missing window.${fn} export in bos-supplier.js`);
    }

    const kamus = loadBahasaKamus();
    const msKeys = Object.keys(kamus.ms);
    const idKeys = Object.keys(kamus.id);
    const enKeys = Object.keys(kamus.en);
    assert.strictEqual(msKeys.length, idKeys.length, 'ms/id key count mismatch');
    assert.strictEqual(msKeys.length, enKeys.length, 'ms/en key count mismatch');
    for (const k of msKeys) {
      if (k.startsWith('htg_') || k.startsWith('pmb_cara_') || k.startsWith('pmb_metode_') || k.startsWith('pmb_status_bayar_')) {
        assert(kamus.id[k] && kamus.id[k].trim(), `Missing id key ${k}`);
        assert(kamus.en[k] && kamus.en[k].trim(), `Missing en key ${k}`);
      }
    }
  });

  console.log(`\nALL ${passed}/5 paket4-hutang-supplier tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
