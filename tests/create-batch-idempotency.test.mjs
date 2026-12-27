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
  const pinHash = await hashPin('123456');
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
    tier,
    'bulanan',
    tier + ' (Bulanan)',
    q.max_kasir,
    q.max_pelayan,
    q.max_dapur,
    q.max_staf_dapur,
    q.max_meja,
    q.max_menu,
    maxKiosk,
    1,
    'aktif',
    '',
    maxKiosk > 0 ? JSON.stringify({ kiosk: activeUntil }) : '',
    'MY',
    'MYR',
    now,
    now,
  ).run();
  await env.DB.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('peng_' + kode, kode, 'Warung ' + kode, 'Buka', 1, now, now).run();
}

async function seedMenu(env, kode, id, nama, harga, stok = 50, caraStok = 'porsi') {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kode, nama, harga, 'Makanan', stok, caraStok, 0, now, now).run();
}

async function seedMeja(env, kode, id, nama) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(id, kode, nama, now, now).run();
}

async function postBatch(env, body) {
  const req = new Request('http://localhost/api/order/create-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('create-batch idempotency: sequential top-level rowId deduplicates and returns old grup/row', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'TOKOA');
  await seedMenu(env, 'TOKOA', 'm1', 'Nasi Lemak', 12, 50);
  await seedMenu(env, 'TOKOA', 'm2', 'Teh Tarik', 4, 50);
  await seedMeja(env, 'TOKOA', 'mj_a1', 'Meja 1');
  await seedMeja(env, 'TOKOA', 'mj_a2', 'Meja 2');

  // Default Tahap 2 mode is pelayan: dine-in without meja_antar must be rejected 400
  const rNoMeja = await postBatch(env, {
    kode: 'TOKOA',
    meja: 'Kiosk1',
    source: 'kiosk',
    tip: 'dine',
    rowId: 'kmbtestnomj0001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rNoMeja.status, 400);

  const payload = {
    kode: 'TOKOA',
    meja: 'Kiosk1',
    meja_antar: 'Meja 1',
    source: 'kiosk',
    tip: 'dine',
    rowId: 'kmbtestseq00001',
    items: [
      { menu_id: 'm1', qty: 2 },
      { menu_id: 'm2', qty: 1 },
    ],
  };

  const r1 = await postBatch(env, payload);
  assert.equal(r1.status, 200);
  assert.equal(r1.data.ok, true);
  assert.ok(!r1.data.duplicateIgnored);
  assert.equal(r1.data.orderIds.length, 2);
  assert.equal(r1.data.grupId, r1.data.grup);

  const r2 = await postBatch(env, payload);
  assert.equal(r2.status, 200);
  assert.equal(r2.data.ok, true);
  assert.equal(r2.data.duplicateIgnored, true);
  assert.equal(r2.data.grup, r1.data.grup);
  assert.equal(r2.data.grupId, r1.data.grup);
  assert.equal(r2.data.row.id, r1.data.orderIds[0]);
  assert.deepEqual(r2.data.orderIds.sort(), [...r1.data.orderIds].sort());

  const count = sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('TOKOA').cnt;
  assert.equal(count, 2, 'must still have exactly 2 order rows (1 batch), not 4');

  // New rowId creates a brand-new batch (pakai Meja 2 yang belum terisi di mode pelayan)
  const r3 = await postBatch(env, { ...payload, meja_antar: 'Meja 2', rowId: 'kmbtestseq00002' });
  assert.equal(r3.status, 200);
  assert.equal(r3.data.ok, true);
  assert.ok(!r3.data.duplicateIgnored);
  assert.notEqual(r3.data.grup, r1.data.grup);

  const countAfter = sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('TOKOA').cnt;
  assert.equal(countAfter, 4);
});

test('create-batch idempotency: falls back to items[0].rowId and allows missing rowId', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'TOKOB');
  await seedMenu(env, 'TOKOB', 'm1', 'Mie Goreng', 10, 50);

  const itemPayload = {
    kode: 'TOKOB',
    meja: 'Kiosk1',
    source: 'kiosk',
    tip: 'takeaway',
    items: [{ menu_id: 'm1', qty: 1, rowId: 'kmbitemfirst001' }],
  };
  const r1 = await postBatch(env, itemPayload);
  const r2 = await postBatch(env, itemPayload);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.ok(!r1.data.duplicateIgnored);
  assert.equal(r2.data.duplicateIgnored, true);
  assert.equal(r2.data.grup, r1.data.grup);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('TOKOB').cnt, 1);

  // Unset shop (default pelayan): dine-in without meja_antar -> 400
  const noMejaRes = await postBatch(env, {
    kode: 'TOKOB',
    meja: 'Kiosk1',
    source: 'kiosk',
    tip: 'dine',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(noMejaRes.status, 400);

  // No rowId at all (with valid unoccupied meja_antar) -> creates fresh orders without error
  await seedMeja(env, 'TOKOB', 'mj_b1', 'Meja 1');
  await seedMeja(env, 'TOKOB', 'mj_b2', 'Meja 2');
  const noRowPayload = {
    kode: 'TOKOB',
    meja: 'Kiosk1',
    meja_antar: 'Meja 1',
    source: 'kiosk',
    tip: 'dine',
    items: [{ menu_id: 'm1', qty: 1 }],
  };
  const n1 = await postBatch(env, noRowPayload);
  const n2 = await postBatch(env, { ...noRowPayload, meja_antar: 'Meja 2' });
  assert.equal(n1.status, 200);
  assert.equal(n2.status, 200);
  assert.ok(!n1.data.duplicateIgnored);
  assert.ok(!n2.data.duplicateIgnored);
  assert.notEqual(n1.data.grup, n2.data.grup);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('TOKOB').cnt, 3);
});

test('create-batch idempotency: scoped per kode_warung (no cross-shop collision)', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'SHOPA');
  await seedShop(env, 'SHOPB');
  await seedMenu(env, 'SHOPA', 'ma1', 'Ayam Bakar', 15, 50);
  await seedMenu(env, 'SHOPB', 'mb1', 'Ikan Bakar', 18, 50);
  await seedMeja(env, 'SHOPA', 'mja1', 'Meja 1');
  await seedMeja(env, 'SHOPB', 'mjb1', 'Meja 1');

  const sharedRowId = 'kmbsharedid12345';
  const rNoMejaA = await postBatch(env, {
    kode: 'SHOPA',
    meja: 'Kiosk1',
    source: 'kiosk',
    tip: 'dine',
    rowId: 'kmbnomjshopa001',
    items: [{ menu_id: 'ma1', qty: 1 }],
  });
  assert.equal(rNoMejaA.status, 400);

  const rA = await postBatch(env, {
    kode: 'SHOPA',
    meja: 'Kiosk1',
    meja_antar: 'Meja 1',
    source: 'kiosk',
    tip: 'dine',
    rowId: sharedRowId,
    items: [{ menu_id: 'ma1', qty: 1 }],
  });
  const rB = await postBatch(env, {
    kode: 'SHOPB',
    meja: 'Kiosk1',
    meja_antar: 'Meja 1',
    source: 'kiosk',
    tip: 'dine',
    rowId: sharedRowId,
    items: [{ menu_id: 'mb1', qty: 1 }],
  });

  assert.equal(rA.status, 200);
  assert.equal(rB.status, 200);
  assert.ok(!rA.data.duplicateIgnored);
  assert.ok(!rB.data.duplicateIgnored);
  assert.notEqual(rA.data.orderIds[0], rB.data.orderIds[0]);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('SHOPA').cnt, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('SHOPB').cnt, 1);
});

test('create-batch idempotency: concurrent race accepts only one batch', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'RACEK');
  await seedMenu(env, 'RACEK', 'mr1', 'Satay', 12, 50);
  await seedMenu(env, 'RACEK', 'mr2', 'Air Bandung', 5, 50);

  const payload = {
    kode: 'RACEK',
    meja: 'Kiosk1',
    source: 'kiosk',
    tip: 'takeaway',
    rowId: 'kmbracebatch0001',
    items: [
      { menu_id: 'mr1', qty: 2 },
      { menu_id: 'mr2', qty: 1 },
    ],
  };

  // Delay batch() slightly so both requests pass the pre-check before either commits
  const origBatch = env.DB.batch.bind(env.DB);
  let gateResolve;
  let entered = 0;
  const gate = new Promise((res) => { gateResolve = res; });
  env.DB.batch = async (stmts) => {
    entered += 1;
    if (entered === 2) gateResolve();
    await Promise.race([gate, new Promise((res) => setTimeout(res, 150))]);
    return origBatch(stmts);
  };

  const [r1, r2] = await Promise.all([postBatch(env, payload), postBatch(env, payload)]);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r1.data.ok, true);
  assert.equal(r2.data.ok, true);

  const dupFlags = [Boolean(r1.data.duplicateIgnored), Boolean(r2.data.duplicateIgnored)].sort();
  assert.deepEqual(dupFlags, [false, true], 'exactly one concurrent request should return duplicateIgnored: true');
  assert.equal(r1.data.grup, r2.data.grup);

  const count = sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('RACEK').cnt;
  assert.equal(count, 2, 'concurrent race must still produce exactly 1 batch (2 items)');
});

test('create-batch idempotency: retry returns duplicateIgnored even after stock drops to 0', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'STOK0');
  await seedMenu(env, 'STOK0', 'ms1', 'Roti Canai', 5, 1, 'porsi');
  await seedMeja(env, 'STOK0', 'mj_s1', 'Meja 1');

  const rNoMeja = await postBatch(env, {
    kode: 'STOK0',
    meja: 'Kiosk1',
    source: 'kiosk',
    tip: 'dine',
    rowId: 'kmbstoknomj0001',
    items: [{ menu_id: 'ms1', qty: 1 }],
  });
  assert.equal(rNoMeja.status, 400);

  const payload = {
    kode: 'STOK0',
    meja: 'Kiosk1',
    meja_antar: 'Meja 1',
    source: 'kiosk',
    tip: 'dine',
    rowId: 'kmbstoknol00001',
    items: [{ menu_id: 'ms1', qty: 1 }],
  };

  const r1 = await postBatch(env, payload);
  assert.equal(r1.status, 200);
  assert.ok(!r1.data.duplicateIgnored);

  // Simulate stock hitting 0 after first request committed
  sqlite.prepare('UPDATE menus SET stok = 0 WHERE id = ?').run('ms1');

  const r2 = await postBatch(env, payload);
  assert.equal(r2.status, 200);
  assert.equal(r2.data.ok, true);
  assert.equal(r2.data.duplicateIgnored, true);
  assert.equal(r2.data.grup, r1.data.grup);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ?').get('STOK0').cnt, 1);
});

test('kiosk.html: sends RAM-only rowId, reuses it on retry with Kirim Ulang label, and resets cleanly', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');
  const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const inlineScript = scriptMatches[scriptMatches.length - 1][1];

  const storageHits = [];
  const makeStorage = (name) => ({
    getItem(k) { storageHits.push(`${name}.get:${k}`); return null; },
    setItem(k, v) { storageHits.push(`${name}.set:${k}=${v}`); },
    removeItem(k) { storageHits.push(`${name}.rm:${k}`); },
    clear() {},
  });

  function makeEl(id = '') {
    const classes = new Set();
    return {
      id,
      textContent: '',
      innerHTML: '',
      value: '',
      src: '',
      disabled: false,
      style: { display: '', cssText: '' },
      className: '',
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) { if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c); else if (force) classes.add(c); else classes.delete(c); },
      },
      appendChild() {},
      removeChild() {},
      setAttribute() {},
      getAttribute() { return ''; },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
    };
  }

  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };

  const batchCalls = [];
  let nextBatchImpl = async () => ({ ok: true, orderIds: ['o1'], grup: 'G1', cara_a_aktif: false });

  const createdButtons = [];
  const sandbox = {
    console,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Promise,
    Number,
    String,
    Array,
    Object,
    Boolean,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    location: { search: '?kode=KIO&meja=Kiosk1', origin: 'https://example.test' },
    navigator: { onLine: true },
    localStorage: makeStorage('localStorage'),
    sessionStorage: makeStorage('sessionStorage'),
    document: {
      head: makeEl('head'),
      body: makeEl('body'),
      getElementById: getEl,
      createElement: () => {
        const el = makeEl();
        createdButtons.push(el);
        return el;
      },
      querySelector: () => makeEl(),
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    fetch: async (url, opts = {}) => {
      const u = String(url);
      const body = opts.body ? JSON.parse(opts.body) : {};
      if (u.includes('/api/menu/list')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            versi_menu: 1,
            rows: [{ id: 'm1', n: 'Nasi Goreng', h: 12, d: 'Makanan', stok: 20, cs: 'porsi' }],
          }),
        };
      }
      if (u.includes('/api/pengaturan/get')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, row: { nama_warung: 'Warung Kiosk', status_buka: 'Buka' } }) };
      }
      if (u.includes('/api/gateway/config/status-public')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, cara_a_aktif: false }) };
      }
      if (u.includes('/api/order/create-batch')) {
        batchCalls.push(body);
        const resp = await nextBatchImpl(body);
        return { ok: true, status: 200, json: async () => resp };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(inlineScript, sandbox);
  await new Promise((res) => setTimeout(res, 20));

  // Verify no localStorage/sessionStorage used at all
  assert.equal(storageHits.length, 0, 'kiosk.html must keep batch rowId strictly in RAM');

  // Default mode pelayan: memilih dine-in tanpa pilih meja dulu -> tombol Tambah belum tampil
  const findTambah = () => createdButtons.find((el) => typeof el.onclick === 'function' && String(el.textContent).includes('Tambah'));
  sandbox.pilihTipe('dine');
  assert.equal(findTambah(), undefined, 'mode pelayan tanpa pilih meja belum boleh tampilkan tombol Tambah');

  // Lanjut uji rowId RAM-only dengan mode takeaway (tidak butuh pilih meja)
  sandbox.pilihTipe('takeaway');
  const addItem = () => {
    const btnAdd = findTambah();
    assert.ok(btnAdd, 'should find Tambah button');
    btnAdd.onclick();
  };
  addItem();

  // 1) First submit times out -> error shown, button becomes "Kirim Ulang"
  nextBatchImpl = async () => { throw new Error('Network timeout'); };
  await sandbox.kirimPesananBatch();
  assert.equal(batchCalls.length, 1);
  assert.match(batchCalls[0].rowId, /^kmb[a-z0-9]+$/i);
  assert.equal(getEl('btnKirimOrder').textContent, 'Kirim Ulang');

  // 2) Retry sends EXACT same rowId and succeeds -> button resets
  nextBatchImpl = async () => ({ ok: true, duplicateIgnored: true, orderIds: ['o1'], grup: 'G1', cara_a_aktif: false });
  await sandbox.kirimPesananBatch();
  assert.equal(batchCalls.length, 2);
  assert.equal(batchCalls[1].rowId, batchCalls[0].rowId, 'retry must reuse exact same rowId');
  assert.equal(getEl('btnKirimOrder').textContent, 'Kirim Pesanan');

  // 3) Next order after success generates a BRAND-NEW rowId
  addItem();
  nextBatchImpl = async () => ({ ok: true, orderIds: ['o2'], grup: 'G2', cara_a_aktif: false });
  await sandbox.kirimPesananBatch();
  assert.equal(batchCalls.length, 3);
  assert.notEqual(batchCalls[2].rowId, batchCalls[0].rowId, 'new order after success must use a fresh rowId');

  // 4) Failed submit followed by cart change resets rowId
  addItem();
  nextBatchImpl = async () => { throw new Error('Timeout 2'); };
  await sandbox.kirimPesananBatch();
  const failedRowId = batchCalls[3].rowId;
  addItem(); // cart mutated -> must clear currentBatchRowId
  nextBatchImpl = async () => ({ ok: true, orderIds: ['o3'], grup: 'G3', cara_a_aktif: false });
  await sandbox.kirimPesananBatch();
  assert.notEqual(batchCalls[4].rowId, failedRowId, 'changing cart must reset batch rowId');

  // 5) Failed submit followed by resetUntukPelangganBaru() resets rowId
  addItem();
  nextBatchImpl = async () => { throw new Error('Timeout 3'); };
  await sandbox.kirimPesananBatch();
  const failedBeforeReset = batchCalls[5].rowId;
  sandbox.resetUntukPelangganBaru();
  sandbox.pilihTipe('takeaway');
  addItem();
  nextBatchImpl = async () => ({ ok: true, orderIds: ['o4'], grup: 'G4', cara_a_aktif: false });
  await sandbox.kirimPesananBatch();
  assert.notEqual(batchCalls[6].rowId, failedBeforeReset, 'resetUntukPelangganBaru must clear batch rowId');

  assert.equal(storageHits.length, 0, 'kiosk.html must never write rowId to localStorage/sessionStorage');
});
