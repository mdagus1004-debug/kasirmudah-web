import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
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

async function seedShop(env, kode, { maxKiosk = 2, tier = 'RM 99' } = {}) {
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const activeUntil = addDaysYmd(today, 30);
  const pinHash = await hashPin('1234');
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    'lic_' + kode, kode, 'Warung ' + kode, kode.toLowerCase() + '@test.local', pinHash,
    1, activeUntil, tier, 'bulanan', tier + ' (Bulanan)',
    q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur, q.max_meja, q.max_menu, maxKiosk,
    1, 'aktif', '', maxKiosk > 0 ? JSON.stringify({ kiosk: activeUntil }) : '', 'MY', 'MYR', now, now
  ).run();
  await env.DB.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('peng_' + kode, kode, 'Warung ' + kode, 'Buka', 1, now, now).run();
}

async function seedMenu(env, kode, id, nama, harga) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kode, nama, harga, 'Makanan', 50, 'tidak', 0, now, now).run();
}

async function seedMeja(env, kode, id, nama) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(id, kode, nama, now, now).run();
}

async function seedOrder(env, { id, kedai, meja, status = 'baru', no_antrian = 'D-12', total = '25' }) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, no_antrian, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, modal_snapshot, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kedai, meja, 'Nasi Goreng', 'm1', 1, status, no_antrian, total, total, Number(total), 0, 'Ani', '', '', JSON.stringify({ g: 'K1', tip: 'dine' }), 0, 'MYR', now, now).run();
}

async function apiPost(env, urlPath, body, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = 'Bearer ' + token;
    headers['X-Shop-Token'] = token;
  }
  const req = new Request('http://localhost' + urlPath, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function loginBos(env, kode) {
  const res = await apiPost(env, '/api/auth/login-pin', { kode_warung: kode, pin: '1234', peran: 'bos' });
  assert.equal(res.status, 200);
  return res.data.token;
}

test('/api/meja/status returns lightweight per-shop status and isolates shops', async () => {
  const { env } = createEnv();
  await seedShop(env, 'TOKOA');
  await seedShop(env, 'TOKOB');
  await seedMeja(env, 'TOKOA', 'a1', 'Meja 1');
  await seedMeja(env, 'TOKOA', 'a2', 'Meja 2');
  await seedMeja(env, 'TOKOB', 'b1', 'Meja 1');

  await seedOrder(env, { id: 'o_a1', kedai: 'TOKOA', meja: 'Meja 1', status: 'masak', no_antrian: 'D-12' });
  await seedOrder(env, { id: 'o_a2_done', kedai: 'TOKOA', meja: 'Meja 2', status: 'selesai', no_antrian: 'D-01' });

  const rA = await apiPost(env, '/api/meja/status', { kode_warung: 'TOKOA', source: 'kiosk', meja: 'Kiosk1' });
  assert.equal(rA.status, 200);
  assert.equal(rA.data.ok, true);
  assert.deepEqual(rA.data.rows, [
    { meja: 'Meja 1', status: 'penuh', orderAktif: ['D-12'] },
    { meja: 'Meja 2', status: 'kosong', orderAktif: [] },
  ]);

  // Shop B Meja 1 must stay kosong (isolated from Shop A)
  const rB = await apiPost(env, '/api/meja/status', { kode_warung: 'TOKOB', source: 'kiosk', meja: 'Kiosk1' });
  assert.equal(rB.status, 200);
  assert.deepEqual(rB.data.rows, [
    { meja: 'Meja 1', status: 'kosong', orderAktif: [] },
  ]);
});

test('/api/meja/kosongkan enforces role, confirms undelivered orders, closes without deleting, and preserves totals/no_antrian', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'TOKOKL');
  await seedMeja(env, 'TOKOKL', 'm1', 'Meja 1');
  await seedOrder(env, { id: 'ord_k1', kedai: 'TOKOKL', meja: 'Meja 1', status: 'baru', no_antrian: 'D-12', total: '45.5' });
  const bosTok = await loginBos(env, 'TOKOKL');

  // Kiosk / unauth cannot clear table
  const rKiosk = await apiPost(env, '/api/meja/kosongkan', { kode_warung: 'TOKOKL', source: 'kiosk', meja: 'Meja 1', konfirmasi: true });
  assert.ok(rKiosk.status === 401 || rKiosk.status === 403);

  // Without konfirmasi -> 409 needsConfirm mentioning D-12
  const rAsk = await apiPost(env, '/api/meja/kosongkan', { kode_warung: 'TOKOKL', meja: 'Meja 1', konfirmasi: false }, bosTok);
  assert.equal(rAsk.status, 409);
  assert.equal(rAsk.data.needsConfirm, true);
  assert.ok(rAsk.data.message.includes('Meja 1'));
  assert.ok(rAsk.data.message.includes('D-12'));
  assert.ok(rAsk.data.message.includes('belum diantar'));

  // Order still active
  assert.equal(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('ord_k1').status, 'baru');

  // With konfirmasi: true -> closes order without deleting or modifying total/no_antrian
  const rOk = await apiPost(env, '/api/meja/kosongkan', { kode_warung: 'TOKOKL', meja: 'Meja 1', konfirmasi: true }, bosTok);
  assert.equal(rOk.status, 200);
  assert.equal(rOk.data.ok, true);
  assert.equal(rOk.data.closedCount, 1);

  const rowAfter = sqlite.prepare('SELECT status, total, no_antrian FROM orders WHERE id = ?').get('ord_k1');
  assert.equal(rowAfter.status, 'selesai');
  assert.equal(rowAfter.total, '45.5');
  assert.equal(rowAfter.no_antrian, 'D-12');

  // Table immediately kosong on /api/meja/status
  const rSt = await apiPost(env, '/api/meja/status', { kode_warung: 'TOKOKL', source: 'kiosk', meja: 'Kiosk1' });
  assert.deepEqual(rSt.data.rows, [{ meja: 'Meja 1', status: 'kosong', orderAktif: [] }]);
});

test('kiosk Ada Pelayan blocks concurrent second customer on same table, while menu.html remains unlocked', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'TOKORC', { maxKiosk: 2 });
  await seedMenu(env, 'TOKORC', 'm1', 'Mie Goreng', 12);
  await seedMeja(env, 'TOKORC', 'mj1', 'Meja 1');
  await seedMeja(env, 'TOKORC', 'mj2', 'Meja 2');
  const bosTok = await loginBos(env, 'TOKORC');

  await apiPost(env, '/api/setting/set', {
    kode_warung: 'TOKORC', keyPrefix: 'kiosk_config', data: { kiosk_mode: 'pelayan' },
  }, bosTok);

  // Two kiosks submit Meja 2 simultaneously
  const [res1, res2] = await Promise.all([
    apiPost(env, '/api/order/create-batch', {
      kode_warung: 'TOKORC', source: 'kiosk', meja: 'Kiosk1', meja_antar: 'Meja 2', tip: 'dine', rowId: 'kmrace001',
      items: [{ menu_id: 'm1', qty: 1 }],
    }),
    apiPost(env, '/api/order/create-batch', {
      kode_warung: 'TOKORC', source: 'kiosk', meja: 'Kiosk2', meja_antar: 'Meja 2', tip: 'dine', rowId: 'kmrace002',
      items: [{ menu_id: 'm1', qty: 1 }],
    }),
  ]);
  const statuses = [res1.status, res2.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  const rejected = res1.status === 409 ? res1 : res2;
  assert.equal(rejected.data.code, 'MEJA_PENUH');
  assert.ok(rejected.data.error.includes('Meja 2'));
  assert.ok(rejected.data.error.includes('baru saja dipakai'));

  // Only 1 order inserted for Meja 2
  const countM2 = sqlite.prepare('SELECT COUNT(*) AS c FROM orders WHERE kedai = ? AND meja = ?').get('TOKORC', 'Meja 2').c;
  assert.equal(countM2, 1);

  // menu.html (source: 'katalog') scanning full Meja 2 MUST still succeed
  const rMenu = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKORC', source: 'katalog', meja: 'Meja 2', tip: 'dine', rowId: 'kmmenu001',
    items: [{ menu_id: 'm1', qty: 2 }],
  });
  assert.equal(rMenu.status, 200);
  assert.equal(rMenu.data.ok, true);
  assert.equal(rMenu.data.meja, 'Meja 2');
});

test('UI contract: zero table status polling in kiosk.html, one-shot /api/meja/status fetch, and Kosongkan buttons in kasir.js/pelayan.js', async () => {
  const kioskHtml = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');
  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const pelayanJs = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');

  // Zero table-status polling timers anywhere in kiosk.html
  assert.ok(!kioskHtml.includes('pollMejaTimer'), 'pollMejaTimer must be removed');
  assert.ok(!kioskHtml.includes('startMejaPollTimer'), 'startMejaPollTimer must be removed');
  assert.ok(!kioskHtml.includes('stopMejaPollTimer'), 'stopMejaPollTimer must be removed');
  assert.ok(!kioskHtml.includes('}, 10000)'), '10s polling interval must be removed');
  assert.ok(kioskHtml.includes('id="btnRefreshMeja"'), 'Muat Ulang button must remain');
  assert.ok(kioskHtml.includes('Cek status meja...'));
  assert.ok(kioskHtml.includes("' - Kosong'"));
  assert.ok(kioskHtml.includes("' - Penuh'"));
  assert.ok(kioskHtml.includes("e.data.code === 'MEJA_PENUH'"));

  assert.ok(kasirJs.includes('async function kosongkanMejaKasir'));
  assert.ok(kasirJs.includes('/api/meja/kosongkan'));
  assert.ok(kasirJs.includes('Kosongkan'));

  assert.ok(pelayanJs.includes('async function kosongkanMejaPelayan'));
  assert.ok(pelayanJs.includes('/api/meja/kosongkan'));
  assert.ok(pelayanJs.includes('Kosongkan'));

  // Confirm kiosk.html script syntax compiles cleanly
  const scriptMatches = [...kioskHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  for (const m of scriptMatches) {
    if (m[1].trim()) new vm.Script(m[1], { filename: 'kiosk.html' });
  }

  // Runtime sandbox test verifying exact /api/meja/status request counts
  const inlineScript = scriptMatches.map((m) => m[1]).filter((s) => s.includes('bootKiosk')).join('\n');
  assert.ok(inlineScript.length > 0, 'kiosk inline script must exist');

  async function createKioskSandbox(mode) {
    let mejaStatusCalls = 0;
    const intervalsCreated = [];
    const els = new Map();
    const makeClassList = () => {
      const set = new Set();
      return {
        add: (...cs) => cs.forEach((c) => set.add(c)),
        remove: (...cs) => cs.forEach((c) => set.delete(c)),
        contains: (c) => set.has(c),
        toggle: (c, f) => { if (f === undefined) { set.has(c) ? set.delete(c) : set.add(c); } else if (f) set.add(c); else set.delete(c); },
      };
    };
    const makeEl = (id) => ({
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      disabled: false,
      style: {},
      children: [],
      className: '',
      classList: makeClassList(),
      appendChild(ch) { this.children.push(ch); return ch; },
      querySelectorAll() { return []; },
      setAttribute() {},
      getAttribute() { return ''; },
      addEventListener() {},
    });
    const getEl = (id) => {
      if (!els.has(id)) els.set(id, makeEl(id));
      return els.get(id);
    };
    ['screenStart', 'screenMeja', 'screenMenu', 'screenError', 'mejaGrid', 'mejaStatusMsg', 'kategoriBar', 'menuGrid', 'cartBar', 'menuSelectionBanner', 'menuSelectionText', 'menuSlotText', 'menuTipeBadge', 'cartTipeBadge', 'btnRefreshMeja'].forEach(getEl);

    const pendingQueue = [];
    let holdMejaStatus = false;
    const doc = {
      getElementById: getEl,
      createElement: (tag) => makeEl(tag),
      querySelectorAll: (sel) => sel === '.kiosk-screen' ? [getEl('screenStart'), getEl('screenMeja'), getEl('screenMenu'), getEl('screenError')] : [],
      addEventListener() {},
      body: makeEl('body'),
    };
    const win = {
      location: { search: '?kode=TOKO&meja=Kiosk1', origin: 'https://kasirmudah.app', href: 'https://kasirmudah.app/kiosk.html?kode=TOKO&meja=Kiosk1' },
      document: doc,
      scrollTo() {},
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      navigator: { onLine: true },
      URL,
      URLSearchParams,
      addEventListener() {},
      setInterval: (fn, ms) => { intervalsCreated.push({ fn, ms }); return intervalsCreated.length; },
      clearInterval: () => {},
      setTimeout: (fn) => { return 1; },
      clearTimeout: () => {},
      fetch: async (url) => {
        if (url === '/api/meja/status') {
          mejaStatusCalls++;
          if (holdMejaStatus) {
            await new Promise((resolve) => pendingQueue.push(resolve));
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              rows: [
                { meja: 'Meja 1', status: 'kosong', orderAktif: 0 },
                { meja: 'Meja 2', status: 'penuh', orderAktif: 1 },
              ],
            }),
          };
        }
        if (url === '/api/setting/get') {
          return { ok: true, status: 200, json: async () => ({ ok: true, data: { kiosk_mode: mode } }) };
        }
        if (url === '/api/menu/list') {
          return { ok: true, status: 200, json: async () => ({ ok: true, rows: [{ id: 'm1', nama: 'Nasi Goreng', harga: 10, dapur: 'Makanan', tersedia: true }], versi_menu: 1 }) };
        }
        if (url === '/api/gateway/config/status-public') {
          return { ok: true, status: 200, json: async () => ({ ok: true, cara_a_aktif: false, negara: 'ID' }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
      },
      console,
    };
    win.window = win;
    const ctx = vm.createContext(win);
    vm.runInContext(inlineScript, ctx, { filename: 'kiosk.html' });
    // Flush initial bootKiosk async promises
    for (let i = 0; i < 8; i++) await Promise.resolve();
    return {
      win,
      getEl,
      getMejaStatusCalls: () => mejaStatusCalls,
      getIntervals: () => intervalsCreated,
      setHoldMejaStatus: (v) => { holdMejaStatus = v; },
      flushMejaStatus: async () => {
        while (pendingQueue.length) pendingQueue.shift()();
        for (let i = 0; i < 8; i++) await Promise.resolve();
      },
    };
  }

  // 1. Self-Service mode: 0 calls on idle, Dine In, and Bungkus
  const ss = await createKioskSandbox('self_service');
  assert.equal(ss.getMejaStatusCalls(), 0, 'Self-Service idle must do 0 meja/status calls');
  ss.win.pilihTipe('dine');
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.equal(ss.getMejaStatusCalls(), 0, 'Self-Service Dine In must do 0 meja/status calls');
  ss.win.pilihTipe('takeaway');
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.equal(ss.getMejaStatusCalls(), 0, 'Self-Service Bungkus must do 0 meja/status calls');

  // 2. Ada Pelayan mode: 0 calls on idle & Bungkus, 1 call on Dine In, +1 on Muat Ulang, no table-status interval
  const pl = await createKioskSandbox('pelayan');
  assert.equal(pl.getMejaStatusCalls(), 0, 'Ada Pelayan idle must do 0 meja/status calls');
  assert.ok(!pl.getIntervals().some((t) => t.ms === 10000), 'No 10s interval timer may be scheduled');

  pl.win.pilihTipe('takeaway');
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.equal(pl.getMejaStatusCalls(), 0, 'Ada Pelayan Bungkus must do 0 meja/status calls');

  pl.setHoldMejaStatus(true);
  pl.win.pilihTipe('dine');
  await Promise.resolve();
  assert.equal(pl.getMejaStatusCalls(), 1, 'Ada Pelayan Dine In must call /api/meja/status exactly once');
  assert.equal(pl.getEl('mejaStatusMsg').textContent, 'Cek status meja...');
  assert.equal(pl.getEl('mejaGrid').innerHTML, '');
  await pl.flushMejaStatus();
  assert.equal(pl.getEl('mejaGrid').children.length, 2, 'Red/green table buttons render after server replies');
  assert.equal(pl.getEl('mejaGrid').children[0].disabled, false);
  assert.equal(pl.getEl('mejaGrid').children[1].disabled, true);

  // Manual Muat Ulang adds exactly +1 request
  pl.setHoldMejaStatus(false);
  pl.win.muatUlangMejaKiosk();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(pl.getMejaStatusCalls(), 2, 'Clicking Muat Ulang must call /api/meja/status exactly +1 time');
  assert.ok(!pl.getIntervals().some((t) => t.ms === 10000), 'Still no 10s polling interval after Muat Ulang');
});
