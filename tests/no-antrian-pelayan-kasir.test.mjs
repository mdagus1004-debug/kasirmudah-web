import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import { getQuotaForTier } from '../worker/lisensi.mjs';
import { addDaysYmd, DEFAULT_SHOP_TIMEZONE, formatYmdInTz } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeSqliteD1(sqlite) {
  const norm = (v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v));
  const plain = (r) => (r && typeof r === 'object' ? { ...r } : null);
  return {
    prepare(sql) {
      const bound = (args) => {
        const params = args.map(norm);
        return {
          _execSync() {
            const stmt = sqlite.prepare(sql);
            if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
              return { results: stmt.all(...params).map(plain), success: true, meta: { changes: 0 } };
            }
            const info = stmt.run(...params);
            return { results: [], success: true, meta: { changes: Number(info?.changes) || 0, last_row_id: Number(info?.lastInsertRowid) || 0 } };
          },
          async all() {
            return { results: sqlite.prepare(sql).all(...params).map(plain), success: true, meta: { changes: 0 } };
          },
          async first() {
            return plain(sqlite.prepare(sql).get(...params));
          },
          async run() {
            const info = sqlite.prepare(sql).run(...params);
            return { success: true, meta: { changes: Number(info?.changes) || 0, last_row_id: Number(info?.lastInsertRowid) || 0 } };
          },
        };
      };
      return {
        bind(...args) { return bound(args); },
        all() { return bound([]).all(); },
        first() { return bound([]).first(); },
        run() { return bound([]).run(); },
      };
    },
    async batch(stmts) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out = [];
        for (const s of stmts) out.push(s._execSync());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw e;
      }
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      const v = map.get(k);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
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

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
    ASSETS: {
      async fetch() {
        return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      },
    },
  };
  return { env, sqlite };
}

async function seedShop(env, kode = 'QWAR') {
  const q = getQuotaForTier('RM 99', kode);
  const now = new Date().toISOString();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const activeUntil = addDaysYmd(today, 30);
  const pinHash = await hashPin('1234');
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    kode.toLowerCase() + '@test.local',
    pinHash,
    1,
    activeUntil,
    'RM 99',
    'bulanan',
    'RM 99 (Bulanan)',
    q.max_kasir,
    q.max_pelayan,
    q.max_dapur,
    q.max_staf_dapur,
    q.max_meja,
    q.max_menu,
    1,
    1,
    'aktif',
    '',
    '',
    'MY',
    'MYR',
    now,
    now,
  ).run();
  await env.DB.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('peng_' + kode, kode, 'Warung ' + kode, 'Buka', 1, now, now).run();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('m1', kode, 'Nasi Goreng', 12, 'Makanan', 50, 'porsi', 0, now, now).run();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('m2', kode, 'Teh Manis', 4, 'Minuman', 50, 'porsi', 0, now, now).run();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('m3', kode, 'Bakso', 15, 'Makanan', 50, 'porsi', 0, now, now).run();

  const pelayanToken = await createShopSession(env, { kode_warung: kode, role: 'pelayan', nama: 'Budi' });
  const kasirToken = await createShopSession(env, { kode_warung: kode, role: 'kasir', nama: 'Sari' });
  return { kode, pelayanToken, kasirToken };
}

async function reqJson(env, method, urlPath, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const req = new Request('http://localhost' + urlPath, {
    method,
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Server: pelayan & kasir /api/order/create assign shared D/T queue numbers per group', async () => {
  const { env, sqlite } = createEnv();
  const { kode, pelayanToken, kasirToken } = await seedShop(env, 'QPK1');

  // Case 1: Pelayan creates 3 items in Meja 1 with the SAME group meta.g
  const grpPelayan = 'N-PEL-001';
  const rP1 = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: kode,
    rowId: 'pl_item_1',
    data: { meja: 'Meja 1', menu: 'Nasi Goreng', menu_id: 'm1', qty: 1, status: 'baru', pelayan: 'Budi', items: JSON.stringify({ g: grpPelayan, tip: 'dine', src: 'pos' }) },
  }, pelayanToken);
  const rP2 = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: kode,
    rowId: 'pl_item_2',
    data: { meja: 'Meja 1', menu: 'Teh Manis', menu_id: 'm2', qty: 1, status: 'baru', pelayan: 'Budi', items: JSON.stringify({ g: grpPelayan, tip: 'dine', src: 'pos' }) },
  }, pelayanToken);
  const rP3 = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: kode,
    rowId: 'pl_item_3',
    data: { meja: 'Meja 1', menu: 'Bakso', menu_id: 'm3', qty: 1, status: 'baru', pelayan: 'Budi', items: JSON.stringify({ g: grpPelayan, tip: 'dine', src: 'pos' }) },
  }, pelayanToken);

  assert.equal(rP1.status, 200);
  assert.equal(rP2.status, 200);
  assert.equal(rP3.status, 200);
  assert.equal(rP1.data.no_antrian, 'D-01');
  assert.equal(rP1.data.row.no_antrian, 'D-01');
  assert.equal(rP2.data.no_antrian, 'D-01');
  assert.equal(rP3.data.no_antrian, 'D-01');

  // Case 2: Kasir creates 2 items in Meja 2 with the SAME group meta.g
  const grpKasir = 'N-KSR-002';
  const rK1 = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: kode,
    rowId: 'ks_item_1',
    data: { meja: 'Meja 2', menu: 'Nasi Goreng', menu_id: 'm1', qty: 1, status: 'baru', kasir: 'Sari', items: JSON.stringify({ g: grpKasir, tip: 'dine', src: 'pos' }) },
  }, kasirToken);
  const rK2 = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: kode,
    rowId: 'ks_item_2',
    data: { meja: 'Meja 2', menu: 'Teh Manis', menu_id: 'm2', qty: 2, status: 'baru', kasir: 'Sari', items: JSON.stringify({ g: grpKasir, tip: 'dine', src: 'pos' }) },
  }, kasirToken);

  assert.equal(rK1.status, 200);
  assert.equal(rK2.status, 200);
  assert.equal(rK1.data.no_antrian, 'D-02');
  assert.equal(rK2.data.no_antrian, 'D-02');

  // Takeaway order gets T-01
  const rT1 = await reqJson(env, 'POST', '/api/order/create', {
    kode_warung: kode,
    rowId: 'ks_take_1',
    data: { meja: 'Takeaway', menu: 'Bakso', menu_id: 'm3', qty: 1, status: 'baru', kasir: 'Sari', items: JSON.stringify({ g: 'N-T-001', tip: 'takeaway', src: 'pos' }) },
  }, kasirToken);
  assert.equal(rT1.status, 200);
  assert.equal(rT1.data.no_antrian, 'T-01');

  const rows = sqlite.prepare('SELECT id, no_antrian FROM orders WHERE kedai = ? ORDER BY id ASC').all(kode);
  const byId = new Map(rows.map((r) => [r.id, r.no_antrian]));
  assert.equal(byId.get('pl_item_1'), 'D-01');
  assert.equal(byId.get('pl_item_2'), 'D-01');
  assert.equal(byId.get('pl_item_3'), 'D-01');
  assert.equal(byId.get('ks_item_1'), 'D-02');
  assert.equal(byId.get('ks_item_2'), 'D-02');
  assert.equal(byId.get('ks_take_1'), 'T-01');
});

test('Server: QR tunggu order gets D/T on single-item /api/order/update and never replaces existing number', async () => {
  const { env, sqlite } = createEnv();
  const { kode, pelayanToken, kasirToken } = await seedShop(env, 'QQR1');

  // Case 3: QR customer creates 2 tunggu items via /api/order/create-batch -> no_antrian stays ''
  const rQ = await reqJson(env, 'POST', '/api/order/create-batch', {
    kode,
    source: 'katalog',
    meja: 'Meja 3',
    tip: 'dine',
    rowId: 'kmbqrmenu0001',
    items: [
      { menu_id: 'm1', qty: 1 },
      { menu_id: 'm2', qty: 1 },
    ],
  });
  assert.equal(rQ.status, 200);
  const [qrId1, qrId2] = rQ.data.orderIds;
  assert.equal(rQ.data.rows[0].status, 'tunggu');
  assert.equal(rQ.data.rows[0].no_antrian || '', '');
  assert.equal(rQ.data.rows[1].no_antrian || '', '');

  // Pelayan clicks Terima on 1 single item via /api/order/update
  const v1 = await reqJson(env, 'POST', '/api/order/update', {
    kode_warung: kode,
    id: qrId1,
    data: { status: 'baru', pelayan: 'Budi' },
  }, pelayanToken);
  assert.equal(v1.status, 200);
  assert.equal(v1.data.no_antrian, 'D-01');
  assert.equal(v1.data.row.no_antrian, 'D-01');

  // Accepting sibling item afterwards reuses D-01 from the same group
  const v2 = await reqJson(env, 'POST', '/api/order/update', {
    kode_warung: kode,
    id: qrId2,
    data: { status: 'baru', pelayan: 'Budi' },
  }, pelayanToken);
  assert.equal(v2.status, 200);
  assert.equal(v2.data.no_antrian, 'D-01');
  assert.equal(v2.data.row.no_antrian, 'D-01');

  // Case 4: Existing tunggu order that already has no_antrian='D-09' keeps D-09 when verified
  const now = new Date().toISOString();
  sqlite.prepare(
    "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, no_antrian, harga, total, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'tunggu', 'D-09', '12', '12', ?, ?, ?)"
  ).run('qr_old_09', kode, 'Meja 9', 'Nasi Goreng', 'm1', 1, JSON.stringify({ g: 'KOLD09', tip: 'dine' }), now, now);

  const vOld = await reqJson(env, 'POST', '/api/order/update', {
    kode_warung: kode,
    id: 'qr_old_09',
    data: { status: 'baru', kasir: 'Sari' },
  }, kasirToken);
  assert.equal(vOld.status, 200);
  assert.equal(vOld.data.no_antrian, 'D-09');
  assert.equal(vOld.data.row.no_antrian, 'D-09');
  assert.equal(sqlite.prepare('SELECT no_antrian FROM orders WHERE id = ?').get('qr_old_09').no_antrian, 'D-09');
});

test('UI & cache: pelayan.js, kasir.js, dapur.js read/render no_antrian and ?v= bumped cleanly', () => {
  const pelayanJs = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');
  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');
  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const pelayanHtml = fs.readFileSync(path.join(ROOT, 'pelayan.html'), 'utf8');
  const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');

  assert.ok(pelayanJs.includes("no_antrian: String(x.no_antrian || '').trim()"));
  assert.ok(pelayanJs.includes("if(d.no_antrian !== undefined) next.no_antrian = String(d.no_antrian || '').trim();"));
  assert.ok(pelayanJs.includes("let antrianText = o.no_antrian ? esc(o.no_antrian) : '-';"));
  assert.ok(pelayanJs.includes("updRes = await updDocAman('orders', id, { status: 'baru', pelayan: stafPelayanDipilih });"));

  assert.ok(kasirJs.includes("no_antrian: String(x.no_antrian || '').trim()"));
  assert.ok(kasirJs.includes("if(d.no_antrian !== undefined) next.no_antrian = String(d.no_antrian || '').trim();"));
  assert.ok(kasirJs.includes("let cardAntrianList = Array.from(new Set(list.map(o => String(o.no_antrian || '').trim()).filter(Boolean)));"));
  assert.ok(kasirJs.includes("let noAnt = String((res && (res.no_antrian || (res.row && res.row.no_antrian))) || '').trim();"));

  // dapur.js already reads, merges, and displays no_antrian
  assert.ok(dapurJs.includes("no_antrian: String(x.no_antrian || '').trim()"));
  assert.ok(dapurJs.includes("if(d.no_antrian !== undefined) next.no_antrian = String(d.no_antrian || '').trim();"));
  assert.ok(dapurJs.includes("${o.no_antrian ? `<span class=\"tag\""));

  // Cache versions bumped only for changed JS files while preserving CACHE = 'kasirmudah-v77'
  assert.ok(swJs.includes("const CACHE = 'kasirmudah-v77';"));
  assert.ok(swJs.includes("'kasir.js?v=13.8'"));
  assert.ok(swJs.includes("'pelayan.js?v=13.6'"));
  assert.ok(swJs.includes("'dapur.js?v=13.5'"));
  assert.ok(kasirHtml.includes("'kasir.js?v=13.8'"));
  assert.ok(pelayanHtml.includes("'pelayan.js?v=13.6'"));
});
