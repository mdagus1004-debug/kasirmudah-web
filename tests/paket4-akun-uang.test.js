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

function setupEnv({ apply0011 = true } = {}) {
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
    'migrations/0010_hutang_supplier.sql',
  ];
  if (apply0011) migs.push('migrations/0011_akun_uang_mutasi.sql');
  for (const m of migs) sqlite.exec(loadSql(m));

  const now = new Date().toISOString();
  const insLic = sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
     VALUES (?, ?, ?, ?, '1234', 1, '2099-12-31', 'RM 99', 'bulanan', ?, ?)`
  );
  insLic.run('lic_a', 'AK1', 'Kedai Akun Satu', 'a@test.com', now, now);
  insLic.run('lic_b', 'AK2', 'Kedai Akun Dua', 'b@test.com', now, now);
  const insNeg = sqlite.prepare(
    `INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
  );
  insNeg.run('set_neg_ak1', 'negara_AK1', JSON.stringify({ negara: 'MY' }), now, now);
  insNeg.run('set_neg_ak2', 'negara_AK2', JSON.stringify({ negara: 'MY' }), now, now);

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
    await kv.put('shop_sess:' + sessions.bosA, JSON.stringify({ kode_warung: 'AK1', peran: 'bos', nama: 'Bos Satu', expiresAt }));
    await kv.put('shop_sess:' + sessions.kasirA, JSON.stringify({ kode_warung: 'AK1', peran: 'kasir', nama: 'Kasir Satu', expiresAt }));
    await kv.put('shop_sess:' + sessions.bosB, JSON.stringify({ kode_warung: 'AK2', peran: 'bos', nama: 'Bos Dua', expiresAt }));
  }

  function seedMenu({ id = 'menu_nasigoreng', kedai = 'AK1', nama = 'Nasi Goreng', harga = 15, modal = 5, stok = 50 } = {}) {
    sqlite.prepare(
      `INSERT INTO menus (id, kedai, nama, harga, modal, stok, cara_stok, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'porsi', ?, ?)`
    ).run(id, kedai, nama, harga, modal, stok, now, now);
    return id;
  }

  return { sqlite, env, sessions, seedSessions, seedMenu };
}

function loadBahasaKamus() {
  const code = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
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
  return sandbox.window.__CAPTURE_KAMUS;
}

async function main() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const akunMod = await import(pathToFileURL(path.join(ROOT, 'worker/akun.mjs')).href);
  const { formatYmdInTz } = await import(pathToFileURL(path.join(ROOT, 'worker/helpers.mjs')).href);
  const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');

  let passed = 0;
  async function runTest(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await runTest('1. Migration 0011, auto-upgrade from 0010 DB, and default accounts seeding', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0011: false });
    await seedSessions();

    const res = await callWorker(worker, env, '/api/akun/list', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1' },
    });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.rows.length, 3);
    const jenisSet = new Set(res.json.rows.map((a) => a.jenis));
    assert.deepStrictEqual(jenisSet, new Set(['kas', 'bank', 'ewallet']));
    assert.strictEqual(res.json.summary.total_saldo_sen, 0);
  });

  await runTest('2. Account CRUD, permissions, cross-shop guard, and disable last-active guard', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0011: true });
    await seedSessions();

    // Non-BOS denied
    const nonBos = await callWorker(worker, env, '/api/akun/list', {
      token: sessions.kasirA,
      body: { kode_warung: 'AK1' },
    });
    assert.strictEqual(nonBos.status, 403);

    const list1 = await callWorker(worker, env, '/api/akun/list', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1' },
    });
    const defBank = list1.json.rows.find((a) => a.jenis === 'bank');
    const defKas = list1.json.rows.find((a) => a.jenis === 'kas');

    // Cannot disable the only active kas account
    const blockOff = await callWorker(worker, env, '/api/akun/toggle', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: defKas.id, aktif: false },
    });
    assert.strictEqual(blockOff.status, 400);

    // Cross-shop cannot edit AK1 account
    const crossEdit = await callWorker(worker, env, '/api/akun/save', {
      token: sessions.bosB,
      body: { kode_warung: 'AK2', id: defBank.id, nama: 'Hack', jenis: 'bank' },
    });
    assert.strictEqual(crossEdit.status, 403);

    // Create second bank account with initial balance 500 and set default
    const addBank = await callWorker(worker, env, '/api/akun/save', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', nama: 'Maybank Utama', jenis: 'bank', saldo_awal: 500, is_default: true, catatan: 'Rek toko' },
    });
    assert.strictEqual(addBank.status, 200, addBank.text);
    assert.strictEqual(addBank.json.row.saldo_awal_sen, 50000);
    assert.strictEqual(addBank.json.row.is_default, 1);
    const newBankId = addBank.json.row.id;

    // Now disabling old default bank succeeds because Maybank Utama is active
    const okOff = await callWorker(worker, env, '/api/akun/toggle', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: defBank.id, aktif: false },
    });
    assert.strictEqual(okOff.status, 200, okOff.text);
    assert.strictEqual(okOff.json.row.aktif, 0);

    // Edit Maybank name & saldo awal
    const edited = await callWorker(worker, env, '/api/akun/save', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: newBankId, nama: 'Maybank Kedai', jenis: 'bank', saldo_awal: 750 },
    });
    assert.strictEqual(edited.status, 200, edited.text);
    assert.strictEqual(edited.json.row.nama, 'Maybank Kedai');
    assert.strictEqual(edited.json.row.saldo_awal_sen, 75000);

    // Immutable mutation edit endpoint always 403
    const editMut = await callWorker(worker, env, '/api/akun/mutasi-edit', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: 'anything', jumlah: 1 },
    });
    assert.strictEqual(editMut.status, 403);
  });

  await runTest('3. Automatic sale mutations (Tunai, Transfer, QRIS, Campur, gateway idempotency, cancel)', async () => {
    const { env, sessions, seedSessions, seedMenu } = setupEnv({ apply0011: true });
    await seedSessions();
    const menuId = seedMenu({ id: 'm_kopi', nama: 'Kopi', harga: 10, modal: 3, stok: 100 });

    // Order 1: Tunai 20 via create->update selesai
    const o1 = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 1', menu: 'Kopi', menu_id: menuId, qty: 2 },
    });
    assert.strictEqual(o1.status, 200, o1.text);
    const fin1 = await callWorker(worker, env, '/api/order/update', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: o1.json.row.$id, data: { status: 'selesai', bayar: 'Tunai', kasir: 'Bos Satu' } },
    });
    assert.strictEqual(fin1.status, 200, fin1.text);

    // Order 2: Transfer 30 created directly selesai
    const o2 = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 2', menu: 'Kopi', menu_id: menuId, qty: 3, status: 'selesai', bayar: 'Transfer', kasir: 'Bos Satu' },
    });
    assert.strictEqual(o2.status, 200, o2.text);

    // Order 3: QR gateway paid (simulate webhook mutation then cashier marks selesai) -> no double count
    const o3 = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 3', menu: 'Kopi', menu_id: menuId, qty: 4 },
    });
    assert.strictEqual(o3.status, 200, o3.text);
    const o3Id = o3.json.row.$id;
    const gwStmts = await akunMod.buildOrderSaleMutasiStmts(env, {
      kedai: 'AK1',
      orderId: o3Id,
      totalSen: 4000,
      bayar: 'QR_BILLPLZ',
      keterangan: 'QR Billplz',
      olehNama: 'GATEWAY',
      now: new Date().toISOString(),
    });
    await env.DB.batch(gwStmts);
    const fin3 = await callWorker(worker, env, '/api/order/update', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: o3Id, data: { status: 'selesai', bayar: 'QR_BILLPLZ', kasir: 'Bos Satu' } },
    });
    assert.strictEqual(fin3.status, 200, fin3.text);

    // Order 4: Mixed payment 50 (Tunai 20 + QRIS 15 + Transfer 15)
    const o4 = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 4', menu: 'Kopi', menu_id: menuId, qty: 5 },
    });
    assert.strictEqual(o4.status, 200, o4.text);
    const mix = await callWorker(worker, env, '/api/order/pay-mixed', {
      token: sessions.bosA,
      body: {
        kode_warung: 'AK1',
        items: [{ id: o4.json.row.$id }],
        payment_parts: [
          { metode: 'Tunai', amount: 20 },
          { metode: 'DuitNow', amount: 15 },
          { metode: 'Transfer', amount: 15 },
        ],
        kasir: 'Bos Satu',
      },
    });
    assert.strictEqual(mix.status, 200, mix.text);

    const list1 = await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } });
    const kas1 = list1.json.rows.find((a) => a.jenis === 'kas');
    const bank1 = list1.json.rows.find((a) => a.jenis === 'bank');
    const ew1 = list1.json.rows.find((a) => a.jenis === 'ewallet');
    // kas: 20 + 20 = 40; bank: 30 + 15 = 45; ewallet: 40 (no double!) + 15 = 55
    assert.strictEqual(kas1.saldo_sen, 4000, `kas=${kas1.saldo_sen}`);
    assert.strictEqual(bank1.saldo_sen, 4500, `bank=${bank1.saldo_sen}`);
    assert.strictEqual(ew1.saldo_sen, 5500, `ew=${ew1.saldo_sen}`);
    assert.strictEqual(list1.json.summary.total_pemasukan_sen, 14000);

    // Order 5: Gateway-paid order still in status 'baru' -> cancel reverses linked ewallet mutation
    const o5 = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 5', menu: 'Kopi', menu_id: menuId, qty: 2 },
    });
    assert.strictEqual(o5.status, 200, o5.text);
    const o5Id = o5.json.row.$id;
    const gw5 = await akunMod.buildOrderSaleMutasiStmts(env, {
      kedai: 'AK1',
      orderId: o5Id,
      totalSen: 2000,
      bayar: 'QR_MIDTRANS',
      keterangan: 'QR Midtrans',
      olehNama: 'GATEWAY',
      now: new Date().toISOString(),
    });
    await env.DB.batch(gw5);
    const listPreCancel = await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } });
    assert.strictEqual(listPreCancel.json.rows.find((a) => a.jenis === 'ewallet').saldo_sen, 7500);

    const cancelO5 = await callWorker(worker, env, '/api/order/update', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: o5Id, data: { status: 'batal', sebab: 'Salah pesan' } },
    });
    assert.strictEqual(cancelO5.status, 200, cancelO5.text);

    const list2 = await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } });
    const ew2 = list2.json.rows.find((a) => a.jenis === 'ewallet');
    assert.strictEqual(ew2.saldo_sen, 5500);
    assert.strictEqual(list2.json.summary.total_pemasukan_sen, 14000);
  });

  await runTest('4. Purchases (lunas, sebagian DP) and debt payments deduct chosen account & cancel cleanly', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0011: true });
    await seedSessions();

    const akunList = (await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } })).json.rows;
    const defKas = akunList.find((a) => a.jenis === 'kas');
    const customBank = (await callWorker(worker, env, '/api/akun/save', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', nama: 'BCA Operasional', jenis: 'bank', saldo_awal: 1000 },
    })).json.row;

    const supId = (await callWorker(worker, env, '/api/supplier/save', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', nama: 'Sup Sayur' },
    })).json.row.id;
    const bahanId = (await callWorker(worker, env, '/api/bahan/buat', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', nama: 'Wortel', satuan: 'kilo', stok_awal: 0, harga_beli: 0 },
    })).json.row.id;

    // Lunas purchase 100 paid from customBank
    const nLunas = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'AK1', supplier_id: supId, cara_bayar: 'lunas', akun_id: customBank.id,
        items: [{ bahan_id: bahanId, qty: 10, harga_satuan: 10 }],
      },
    });
    assert.strictEqual(nLunas.status, 200, nLunas.text);

    // Sebagian purchase 200 with DP 50 from defKas
    const nSeb = await callWorker(worker, env, '/api/pembelian/simpan', {
      token: sessions.bosA,
      body: {
        kode_warung: 'AK1', supplier_id: supId, cara_bayar: 'sebagian', bayar_awal: 50,
        metode_bayar: 'tunai', akun_id: defKas.id, jatuh_tempo: today,
        items: [{ bahan_id: bahanId, qty: 20, harga_satuan: 10 }],
      },
    });
    assert.strictEqual(nSeb.status, 200, nSeb.text);

    // Debt payment 80 from customBank
    const payRes = await callWorker(worker, env, '/api/pembelian/bayar', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', pembelian_id: nSeb.json.row.id, jumlah: 80, metode: 'transfer', akun_id: customBank.id },
    });
    assert.strictEqual(payRes.status, 200, payRes.text);

    let after = (await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } })).json;
    // customBank: 1000 - 100 - 80 = 820; defKas: 0 - 50 = -50
    assert.strictEqual(after.rows.find((a) => a.id === customBank.id).saldo_sen, 82000);
    assert.strictEqual(after.rows.find((a) => a.id === defKas.id).saldo_sen, -5000);
    assert.strictEqual(after.summary.total_pengeluaran_sen, 23000);

    // Cancel lunas nota -> +100 restored to customBank
    const bNota = await callWorker(worker, env, '/api/pembelian/batal', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', pembelian_id: nLunas.json.row.id, alasan: 'Retur penuh' },
    });
    assert.strictEqual(bNota.status, 200, bNota.text);

    // Cancel debt payment 80 -> +80 restored to customBank
    const bPay = await callWorker(worker, env, '/api/pembelian/bayar-batal', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', bayar_id: payRes.json.bayar.id, alasan: 'Salah transfer' },
    });
    assert.strictEqual(bPay.status, 200, bPay.text);

    after = (await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } })).json;
    assert.strictEqual(after.rows.find((a) => a.id === customBank.id).saldo_sen, 100000);
    assert.strictEqual(after.summary.total_pengeluaran_sen, 5000);
  });

  await runTest('5. Transfers excluded from income/expense, running balance accurate, cancel both legs', async () => {
    const { env, sessions, seedSessions } = setupEnv({ apply0011: true });
    await seedSessions();

    const akunList = (await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } })).json.rows;
    const kas = akunList.find((a) => a.jenis === 'kas');
    const bank = akunList.find((a) => a.jenis === 'bank');
    await callWorker(worker, env, '/api/akun/save', { token: sessions.bosA, body: { kode_warung: 'AK1', id: kas.id, nama: kas.nama, jenis: 'kas', saldo_awal: 300 } });
    await callWorker(worker, env, '/api/akun/save', { token: sessions.bosA, body: { kode_warung: 'AK1', id: bank.id, nama: bank.nama, jenis: 'bank', saldo_awal: 100 } });

    // Same account transfer rejected
    const badSame = await callWorker(worker, env, '/api/akun/transfer', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', dari_akun_id: kas.id, ke_akun_id: kas.id, jumlah: 50 },
    });
    assert.strictEqual(badSame.status, 400);

    // Valid transfer 120 from kas -> bank
    const trf = await callWorker(worker, env, '/api/akun/transfer', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', dari_akun_id: kas.id, ke_akun_id: bank.id, tanggal: today, jumlah: 120, catatan: 'Setor harian' },
    });
    assert.strictEqual(trf.status, 200, trf.text);
    const grupId = trf.json.transfer_grup_id;

    const list1 = (await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } })).json;
    assert.strictEqual(list1.rows.find((a) => a.id === kas.id).saldo_sen, 18000);
    assert.strictEqual(list1.rows.find((a) => a.id === bank.id).saldo_sen, 22000);
    assert.strictEqual(list1.summary.total_pemasukan_sen, 0);
    assert.strictEqual(list1.summary.total_pengeluaran_sen, 0);
    assert.strictEqual(list1.summary.total_saldo_sen, 40000);

    // Check running balance in mutasi
    const mutBank = (await callWorker(worker, env, '/api/akun/mutasi', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', akun_id: bank.id },
    })).json;
    assert.strictEqual(mutBank.rows.length, 1);
    assert.strictEqual(mutBank.summary.saldo_sebelum_sen, 10000);
    assert.strictEqual(mutBank.rows[0].saldo_berjalan_sen, 22000);
    assert.strictEqual(mutBank.summary.total_masuk_sen, 0);
    assert.strictEqual(mutBank.summary.total_transfer_masuk_sen, 12000);

    // Cancel without reason rejected
    const badCancel = await callWorker(worker, env, '/api/akun/transfer-batal', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', transfer_grup_id: grupId, alasan: '' },
    });
    assert.strictEqual(badCancel.status, 400);

    // Cancel transfer -> both legs reversed
    const okCancel = await callWorker(worker, env, '/api/akun/transfer-batal', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', transfer_grup_id: grupId, alasan: 'Salah nominal' },
    });
    assert.strictEqual(okCancel.status, 200, okCancel.text);

    const list2 = (await callWorker(worker, env, '/api/akun/list', { token: sessions.bosA, body: { kode_warung: 'AK1' } })).json;
    assert.strictEqual(list2.rows.find((a) => a.id === kas.id).saldo_sen, 30000);
    assert.strictEqual(list2.rows.find((a) => a.id === bank.id).saldo_sen, 10000);
  });

  await runTest('6. Cost snapshot (modal_snapshot) preserved across menu cost change and split-bill', async () => {
    const { sqlite, env, sessions, seedSessions, seedMenu } = setupEnv({ apply0011: true });
    await seedSessions();
    const menuId = seedMenu({ id: 'm_ayam', nama: 'Ayam Bakar', harga: 25, modal: 5, stok: 50 });

    // Create order while modal = 5
    const ord = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 9', menu: 'Ayam Bakar', menu_id: menuId, qty: 2 },
    });
    assert.strictEqual(ord.status, 200, ord.text);
    const ordId = ord.json.row.$id;

    // Change menu modal to 12 AFTER order creation
    sqlite.prepare('UPDATE menus SET modal = 12 WHERE id = ?').run(menuId);

    // Finish order -> modal_snapshot must still be 5
    const fin = await callWorker(worker, env, '/api/order/update', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', id: ordId, data: { status: 'selesai', bayar: 'Tunai', kasir: 'Bos Satu' } },
    });
    assert.strictEqual(fin.status, 200, fin.text);
    const dbRow = sqlite.prepare('SELECT modal_snapshot FROM orders WHERE id = ?').get(ordId);
    assert.strictEqual(Number(dbRow.modal_snapshot), 5);

    // Create another order when modal = 12, then change menu modal to 20, then split bill
    const ord2 = await callWorker(worker, env, '/api/order/create', {
      token: sessions.bosA,
      body: { kode_warung: 'AK1', meja: 'Meja 10', menu: 'Ayam Bakar', menu_id: menuId, qty: 2 },
    });
    sqlite.prepare('UPDATE menus SET modal = 20 WHERE id = ?').run(menuId);
    const spl = await callWorker(worker, env, '/api/order/split', {
      token: sessions.bosA,
      body: {
        kode_warung: 'AK1',
        id: ord2.json.row.$id,
        qtyBayar: 1,
        bayar: 'Tunai',
        kasir: 'Bos Satu',
      },
    });
    assert.strictEqual(spl.status, 200, spl.text);
    const paidChild = sqlite.prepare('SELECT modal_snapshot FROM orders WHERE id = ?').get(spl.json.row.$id);
    assert.strictEqual(Number(paidChild.modal_snapshot), 12);

    // Verify bos.js uses o.modal_snapshot in hitungOmset & buildRekapDelta
    const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    assert(bosJs.includes('o.modal_snapshot !== null && o.modal_snapshot !== undefined'), 'bos.js must use o.modal_snapshot');
    assert(bosJs.includes('modal_snapshot: (x.modal_snapshot !== null'), 'mapOrderRowBos must keep modal_snapshot');
  });

  await runTest('7. BOS UI elements, exports, and ms/id/en akun_* dictionary completeness', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    const akunJs = fs.readFileSync(path.join(ROOT, 'bos-akun-uang.js'), 'utf8');
    for (const id of [
      'akunUangBosCard', 'akunTotalSaldo', 'akunTotalMasuk', 'akunTotalKeluar', 'listAkunUangBos',
      'pmbAkunWrap', 'pmbAkunSelect', 'htgBayarAkunSelect',
      'modalAkunUangBos', 'modalTransferAkunBos', 'modalMutasiAkunBos',
    ]) {
      assert(html.includes(`id="${id}"`), `Missing id="${id}" in bos.html`);
    }
    for (const fn of [
      'muatAkunUangBos', 'bukaModalAkunUang', 'simpanAkunUangBos', 'toggleAkunUangBos',
      'bukaModalTransferAkun', 'simpanTransferAkunBos', 'bukaModalMutasiAkun', 'muatMutasiAkunBos',
      'batalTransferAkunBos',
    ]) {
      assert(akunJs.includes(`window.${fn} =`), `Missing window.${fn} export in bos-akun-uang.js`);
      assert(js.includes(`['${fn}',`), `Missing lazy stub for ${fn} in bos.js`);
    }

    const kamus = loadBahasaKamus();
    const msKeys = Object.keys(kamus.ms);
    const idKeys = Object.keys(kamus.id);
    const enKeys = Object.keys(kamus.en);
    assert.strictEqual(msKeys.length, idKeys.length, 'ms/id key count mismatch');
    assert.strictEqual(msKeys.length, enKeys.length, 'ms/en key count mismatch');
    const akunKeys = msKeys.filter((k) => k.startsWith('akun_'));
    assert(akunKeys.length >= 45, `Expected >=45 akun_ keys, got ${akunKeys.length}`);
    for (const k of akunKeys) {
      assert(kamus.id[k] && kamus.id[k].trim(), `Missing id key ${k}`);
      assert(kamus.en[k] && kamus.en[k].trim(), `Missing en key ${k}`);
    }
  });

  console.log(`\nALL ${passed}/7 paket4-akun-uang tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
