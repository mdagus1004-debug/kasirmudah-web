import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { roundSen } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) {
        return makeStmt(sql, args);
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...params);
        return { success: true, results: rows, meta: { changes: 0 } };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        if (!row) return null;
        if (colName !== undefined) return row[colName];
        return row;
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA')) {
            out.push(await s.all());
          } else {
            out.push(await s.run());
          }
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { success: true };
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') {
        try { return JSON.parse(val); } catch (_) { return null; }
      }
      return val;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

async function reqJson(env, method, pathname, body = null, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  const req = new Request('http://localhost' + pathname, {
    method,
    headers,
    body: body === null ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, data: json, raw: text };
}

const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function setupEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
  };
  return { sqlite, env };
}

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('  PASS: ' + name);
  }

  console.log('=== AUDIT VERIFIKASI 4 POIN ===');
  const { sqlite, env } = await setupEnv();
  const now = new Date().toISOString();
  const pinBosHash = await hashPin('1234');
  const pinKasirHash = await hashPin('2222');

  // Seed 3 shops: expired-only (aktif=1), admin-disabled (aktif=0), and active
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('lic-exp', 'KM-EXPI-0001', 'Warung Expired', 'exp@test.local', pinBosHash, 1, '2024-01-01', 'RM 59', 'bulanan', 'RM 59', 2, 2, 2, 2, 30, 200, 1, 'aktif', '', 'MY', 'MYR', now, now).run();

  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('lic-off', 'KM-DISB-0002', 'Warung Nonaktif', 'off@test.local', pinBosHash, 0, '2024-01-01', 'RM 59', 'bulanan', 'RM 59', 2, 2, 2, 2, 30, 200, 1, 'aktif', '', 'MY', 'MYR', now, now).run();

  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('lic-act', 'KM-ACTV-0003', 'Warung Aktif', 'act@test.local', pinBosHash, 1, '2099-12-31', 'RM 59', 'bulanan', 'RM 59', 2, 2, 2, 2, 30, 200, 1, 'aktif', '', 'MY', 'MYR', now, now).run();

  await env.DB.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('staf-exp-k', 'KM-EXPI-0001', 'Siti', 'kasir', pinKasirHash, '', now, now).run();

  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('menu-sen', 'KM-ACTV-0003', 'Kopi Sen', 12.50, 'Minuman', 20, now, now).run();

  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('menu-010', 'KM-ACTV-0003', 'Permen A', 0.10, 'Snack', 20, now, now).run();

  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('menu-020', 'KM-ACTV-0003', 'Permen B', 0.20, 'Snack', 20, now, now).run();

  // --- POIN 1: Perpanjang saat lisensi kedaluwarsa ---
  let expiredBosToken = '';
  let expiredAddonReqId = '';

  await test('1a. Tanpa sesi bos -> perpanjang/request, payment/status, addon/request, payment/submit-proof wajib 401', async () => {
    const r0 = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'KM-EXPI-0001', paket: 'RM 59 Bulanan', tambah_hari: 30 });
    assert.equal(r0.status, 401);
    const r1 = await reqJson(env, 'POST', '/api/payment/status', { kode_warung: 'KM-EXPI-0001' });
    assert.equal(r1.status, 401);
    const r2 = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'KM-EXPI-0001', jenis_addon: 'kasir' });
    assert.equal(r2.status, 401);
    const r3 = await reqJson(env, 'POST', '/api/payment/submit-proof', {
      kode_warung: 'KM-EXPI-0001', type: 'addon', reqId: 'fake', jumlah_dibayar: 10, bukti_bayar: VALID_TINY_PNG,
    });
    assert.equal(r3.status, 401);
  });

  await test('1b. Lisensi kedaluwarsa (aktif=1): bos bisa login PIN dengan sesi billingOnly', async () => {
    const r = await reqJson(env, 'POST', '/api/auth/login-pin', {
      kode_warung: 'KM-EXPI-0001', peran: 'bos', pin: '1234',
    });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.data.ok, true);
    assert.equal(r.data.billingOnly, true);
    assert.equal(r.data.expired, true);
    expiredBosToken = r.data.token;
  });

  await test('1c. Lisensi kedaluwarsa: kasir tetap diblokir 403; warung nonaktif admin (aktif=0) bos tetap diblokir 403', async () => {
    const rk = await reqJson(env, 'POST', '/api/auth/login-pin', {
      kode_warung: 'KM-EXPI-0001', peran: 'kasir', pin: '2222',
    });
    assert.equal(rk.status, 403);
    const rb = await reqJson(env, 'POST', '/api/auth/login-pin', {
      kode_warung: 'KM-DISB-0002', peran: 'bos', pin: '1234',
    });
    assert.equal(rb.status, 403);
  });

  await test('1d. Lisensi kedaluwarsa + sesi bos sah -> bisa perpanjang/request, status, addon/request, dan submit-proof', async () => {
    const rPerp = await reqJson(env, 'POST', '/api/perpanjang/request', {
      kode_warung: 'KM-EXPI-0001', paket: 'RM 59 Bulanan', tier: 'RM 59', periode: 'bulanan', tambah_hari: 30,
    }, expiredBosToken);
    assert.equal(rPerp.status, 200, rPerp.raw);
    assert.equal(rPerp.data.ok, true);

    const rStatus = await reqJson(env, 'POST', '/api/payment/status', { kode_warung: 'KM-EXPI-0001' }, expiredBosToken);
    assert.equal(rStatus.status, 200, rStatus.raw);
    assert.equal(rStatus.data.ok, true);

    const rAddon = await reqJson(env, 'POST', '/api/addon/request', {
      kode_warung: 'KM-EXPI-0001', jenis_addon: 'kasir',
    }, expiredBosToken);
    assert.equal(rAddon.status, 200, rAddon.raw);
    assert.equal(rAddon.data.ok, true);
    expiredAddonReqId = rAddon.data.row.id;

    const rProof = await reqJson(env, 'POST', '/api/payment/submit-proof', {
      kode_warung: 'KM-EXPI-0001',
      type: 'addon',
      reqId: expiredAddonReqId,
      jumlah_dibayar: rAddon.data.harga_rm,
      bukti_bayar: VALID_TINY_PNG,
    }, expiredBosToken);
    assert.equal(rProof.status, 200, rProof.raw);
    assert.equal(rProof.data.ok, true);
  });

  await test('1e. Lisensi kedaluwarsa + sesi bos billingOnly -> endpoint operasional tetap diblokir 403', async () => {
    const rMenu = await reqJson(env, 'POST', '/api/menu/create', {
      kode_warung: 'KM-EXPI-0001', rowId: 'm-blk', data: { nama: 'Test', harga: '10', stok: 5 },
    }, expiredBosToken);
    assert.equal(rMenu.status, 403, rMenu.raw);
    assert.match(rMenu.data.error, /kedaluwarsa/i);

    const rOrd = await reqJson(env, 'POST', '/api/order/create', {
      kode_warung: 'KM-EXPI-0001', rowId: 'o-blk', data: { meja: '1', menu: 'Test', qty: 1, harga: '10', total: '10' },
    }, expiredBosToken);
    assert.equal(rOrd.status, 403, rOrd.raw);
    assert.match(rOrd.data.error, /kedaluwarsa/i);

    const rUpd = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-EXPI-0001', id: 'o-blk', data: { status: 'batal', sebab: 'Stok habis' },
    }, expiredBosToken);
    assert.equal(rUpd.status, 403, rUpd.raw);
    assert.match(rUpd.data.error, /kedaluwarsa/i);
  });

  // --- POIN 2: harga_asli REAL (12.50 dan 0.10 + 0.20) ---
  const loginAct = await reqJson(env, 'POST', '/api/auth/login-pin', {
    kode_warung: 'KM-ACTV-0003', peran: 'bos', pin: '1234',
  });
  assert.equal(loginAct.status, 200);
  const actToken = loginAct.data.token;

  await test('2a. Schema SQLite menyimpan harga_asli, menus.harga, menus.modal sebagai REAL dan 0.10 + 0.20 = 0.30', async () => {
    const colInfo = sqlite.prepare('PRAGMA table_info(orders)').all();
    const hargaAsliCol = colInfo.find(c => c.name === 'harga_asli');
    assert.equal(String(hargaAsliCol.type).toUpperCase(), 'REAL');

    const menuCols = sqlite.prepare('PRAGMA table_info(menus)').all();
    assert.equal(String(menuCols.find(c => c.name === 'harga').type).toUpperCase(), 'REAL');
    assert.equal(String(menuCols.find(c => c.name === 'modal').type).toUpperCase(), 'REAL');

    assert.equal(roundSen(0.10 + 0.20), 0.3);

    const rCreate = await reqJson(env, 'POST', '/api/order/create', {
      kode_warung: 'KM-ACTV-0003',
      rowId: 'ord-sen-1',
      data: { meja: '1', menu: 'Kopi Sen', menu_id: 'menu-sen', qty: 2, harga: '12.50', harga_asli: 12.50, total: '25.00', status: 'baru' },
    }, actToken);
    assert.equal(rCreate.status, 200, rCreate.raw);
    assert.equal(Number(rCreate.data.row.harga_asli), 12.5);

    const dbRow = sqlite.prepare('SELECT harga_asli FROM orders WHERE id = ?').get('ord-sen-1');
    assert.equal(dbRow.harga_asli, 12.5);
  });

  await test('2b. /api/order/split dan /api/order/pay-mixed menjaga sen harga_asli 12.50', async () => {
    const rSplit = await reqJson(env, 'POST', '/api/order/split', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-sen-1',
      qtyBayar: 1,
      rowId: 'ord-sen-split',
      kasir: 'BOS',
      bayar: 'Tunai',
      total: '12.50',
      sisaTotal: '12.50',
      harga_asli: 12.50,
    }, actToken);
    assert.equal(rSplit.status, 200, rSplit.raw);
    const spRow = sqlite.prepare('SELECT harga_asli FROM orders WHERE id = ?').get('ord-sen-split');
    assert.equal(spRow.harga_asli, 12.5);

    const rMix = await reqJson(env, 'POST', '/api/order/pay-mixed', {
      kode_warung: 'KM-ACTV-0003',
      kasir: 'BOS',
      items: [{ id: 'ord-sen-1' }],
      payment_parts: [
        { metode: 'Tunai', amount_sen: 600 },
        { metode: 'DuitNow', amount_sen: 650 },
      ],
    }, actToken);
    assert.equal(rMix.status, 200, rMix.raw);
    const mxRow = sqlite.prepare('SELECT harga_asli, total FROM orders WHERE id = ?').get('ord-sen-1');
    assert.equal(mxRow.harga_asli, 12.5);
    assert.equal(Number(mxRow.total), 12.5);
  });

  await test('2c. Order 0.10 + 0.20 menghasilkan jumlah tepat 0.30', async () => {
    const rA = await reqJson(env, 'POST', '/api/order/create', {
      kode_warung: 'KM-ACTV-0003',
      rowId: 'ord-010',
      data: { meja: '2', menu: 'Permen A', menu_id: 'menu-010', qty: 1, harga: '0.10', harga_asli: 0.10, total: '0.10', status: 'baru' },
    }, actToken);
    const rB = await reqJson(env, 'POST', '/api/order/create', {
      kode_warung: 'KM-ACTV-0003',
      rowId: 'ord-020',
      data: { meja: '2', menu: 'Permen B', menu_id: 'menu-020', qty: 1, harga: '0.20', harga_asli: 0.20, total: '0.20', status: 'baru' },
    }, actToken);
    assert.equal(rA.status, 200);
    assert.equal(rB.status, 200);
    const rowA = sqlite.prepare('SELECT harga_asli FROM orders WHERE id = ?').get('ord-010');
    const rowB = sqlite.prepare('SELECT harga_asli FROM orders WHERE id = ?').get('ord-020');
    assert.equal(rowA.harga_asli, 0.1);
    assert.equal(rowB.harga_asli, 0.2);
    assert.equal(roundSen(rowA.harga_asli + rowB.harga_asli), 0.3);
  });

  // --- POIN 3 & 4: Transisi status & optimistic lock ---
  await test('3a. offline.js tunggu hanya izinkan [baru, batal] selaras server', async () => {
    const offlineSrc = fs.readFileSync(path.join(ROOT, 'offline.js'), 'utf8');
    assert.match(offlineSrc, /tunggu:\s*\['baru',\s*'batal'\]/);
  });

  await test('3b. Server menolak tunggu -> selesai (409) dan selesai -> batal (409)', async () => {
    const tsQr = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind('ord-tunggu-1', 'KM-ACTV-0003', '3', 'Kopi Sen', 'menu-sen', 1, 'tunggu', '12.50', '12.50', 12.50, 0, tsQr, tsQr).run();

    const rSkip = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-tunggu-1',
      expected_updated_at: tsQr,
      data: { status: 'selesai', kasir: 'BOS', bayar: 'Tunai' },
    }, actToken);
    assert.equal(rSkip.status, 409, rSkip.raw);

    const rLock = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-sen-split',
      data: { status: 'batal', sebab: 'Salah input' },
    }, actToken);
    assert.equal(rLock.status, 409, rLock.raw);
  });

  await test('4a. Optimistic lock menolak expected_updated_at basi (409 ORDER_CONFLICT)', async () => {
    const rCreate = await reqJson(env, 'POST', '/api/order/create', {
      kode_warung: 'KM-ACTV-0003',
      rowId: 'ord-lock-1',
      data: { meja: '4', menu: 'Kopi Sen', menu_id: 'menu-sen', qty: 2, harga: '12.50', harga_asli: 12.50, total: '25.00', status: 'baru' },
    }, actToken);
    assert.equal(rCreate.status, 200, rCreate.raw);
    const tsAwal = rCreate.data.row.updated_at;

    // Advance order to masak
    const rMasak = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-lock-1',
      expected_updated_at: tsAwal,
      data: { status: 'masak' },
    }, actToken);
    assert.equal(rMasak.status, 200, rMasak.raw);

    // Retry with stale timestamp -> 409 ORDER_CONFLICT
    const rStale = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-lock-1',
      expected_updated_at: tsAwal,
      data: { status: 'siap' },
    }, actToken);
    assert.equal(rStale.status, 409, rStale.raw);
    assert.equal(rStale.data.code, 'ORDER_CONFLICT');
  });

  await test('4b. Batal dari baru mengembalikan stok tepat satu kali dan tolak race basi (409 ORDER_CONFLICT)', async () => {
    const stokSebelum = sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-sen').stok;
    const rCreate = await reqJson(env, 'POST', '/api/order/create', {
      kode_warung: 'KM-ACTV-0003',
      rowId: 'ord-ret-1',
      data: { meja: '5', menu: 'Kopi Sen', menu_id: 'menu-sen', qty: 3, harga: '12.50', harga_asli: 12.50, total: '37.50', status: 'baru' },
    }, actToken);
    assert.equal(rCreate.status, 200, rCreate.raw);
    const stokSetelahOrder = sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-sen').stok;
    assert.equal(stokSetelahOrder, stokSebelum - 3);

    const tsBaru = rCreate.data.row.updated_at;
    // Simulasi perangkat lain memperbarui catatan order saat masih berstatus 'baru'
    const rEdit = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-ret-1',
      expected_updated_at: tsBaru,
      data: { kasir: 'Siti' },
    }, actToken);
    assert.equal(rEdit.status, 200, rEdit.raw);
    const tsTerbaru = rEdit.data.row.updated_at;

    // Batal dengan timestamp basi wajib ditolak 409 dan stok tidak boleh berubah
    const rCancelStale = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-ret-1',
      expected_updated_at: tsBaru,
      data: { status: 'batal', sebab: 'Pelanggan batal' },
    }, actToken);
    assert.equal(rCancelStale.status, 409, rCancelStale.raw);
    assert.equal(rCancelStale.data.code, 'ORDER_CONFLICT');
    assert.equal(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-sen').stok, stokSetelahOrder);

    // Batal dengan timestamp terbaru berhasil dan mengembalikan stok sekali
    const rCancel1 = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-ret-1',
      expected_updated_at: tsTerbaru,
      data: { status: 'batal', sebab: 'Pelanggan batal' },
    }, actToken);
    assert.equal(rCancel1.status, 200, rCancel1.raw);
    assert.equal(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-sen').stok, stokSebelum);

    // Ulangi batal pada order yang sudah 'batal' bersifat idempoten dan tidak mengembalikan stok ganda
    const rCancel2 = await reqJson(env, 'POST', '/api/order/update', {
      kode_warung: 'KM-ACTV-0003',
      id: 'ord-ret-1',
      expected_updated_at: tsTerbaru,
      data: { status: 'batal', sebab: 'Pelanggan batal' },
    }, actToken);
    assert.equal(rCancel2.status, 200, rCancel2.raw);
    assert.equal(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('menu-sen').stok, stokSebelum);
  });

  await test('4c. Jalur update frontend kirim expected_updated_at (kasir QR, bos offline sync, updDoc)', async () => {
    const kasirSrc = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
    const bosSrc = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    const offlineSrc = fs.readFileSync(path.join(ROOT, 'offline.js'), 'utf8');
    assert.match(kasirSrc, /terimaQrOrderKasir[\s\S]*expected_updated_at:\s*o\.updatedAt/);
    assert.match(kasirSrc, /paksa:\s*true,\s*expected_updated_at:\s*o\.updatedAt/);
    assert.match(bosSrc, /updateRowFn:\s*async\s*\(c,\s*id,\s*d,\s*opts\)\s*=>[\s\S]*expected_updated_at/);
    assert.match(offlineSrc, /updateRowFn\(col,\s*id,\s*data,\s*\{\s*expected_updated_at:/);
  });

  console.log(`\nHASIL audit-verifikasi-4poin: ${passed}/${passed} lulus`);
}

run().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
