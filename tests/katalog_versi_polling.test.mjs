import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';

function makeD1WithStats(sqlite, stats) {
  function trackSql(sql, rowCount) {
    const trimmed = String(sql || '').trim();
    const isRead = /^\s*(SELECT|PRAGMA|WITH)/i.test(trimmed);
    if (!isRead) {
      stats.writes += 1;
      return;
    }
    stats.reads += 1;
    stats.rowsRead += rowCount;
    const m = trimmed.match(/\bFROM\s+["`]?([a-zA-Z0-9_]+)["`]?/i);
    const tbl = m ? m[1].toLowerCase() : 'other';
    stats.byTable[tbl] = (stats.byTable[tbl] || 0) + rowCount;
    stats.queries.push({ sql: trimmed.replace(/\s+/g, ' ').slice(0, 140), tbl, rows: rowCount });
  }
  function prepare(sql) {
    let bound = [];
    const stmt = {
      bind(...params) {
        bound = params.map((p) => (p === undefined ? null : p));
        return stmt;
      },
      async all() {
        const s = sqlite.prepare(sql);
        const results = s.all(...bound);
        trackSql(sql, results.length);
        return { success: true, results };
      },
      async first(col) {
        const s = sqlite.prepare(sql);
        const row = s.get(...bound) || null;
        trackSql(sql, row ? 1 : 0);
        if (col && row) return row[col];
        return row;
      },
      async run() {
        const s = sqlite.prepare(sql);
        const info = s.run(...bound);
        trackSql(sql, 0);
        return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
      },
      _sql: sql,
      _getBound: () => bound,
    };
    return stmt;
  }
  return {
    prepare,
    async batch(stmts) {
      const out = [];
      for (const st of stmts) {
        if (/^\s*(SELECT|PRAGMA|WITH)/i.test(st._sql)) out.push(await st.all());
        else out.push(await st.run());
      }
      return out;
    },
  };
}

function resetStats(stats) {
  stats.reads = 0;
  stats.writes = 0;
  stats.rowsRead = 0;
  stats.byTable = {};
  stats.queries = [];
}

async function callWorker(env, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  const req = new Request('https://kasirmudah.test' + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const text = await res.text();
  return {
    status: res.status,
    bytes: Buffer.byteLength(text, 'utf8'),
    text,
    json: JSON.parse(text),
  };
}

function extractInlineScript(html) {
  const matches = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const inline = matches.filter((m) => !/\ssrc=/i.test(m[1] || ''));
  assert.ok(inline.length >= 1, 'menu.html must contain an inline <script>');
  return inline[inline.length - 1][2];
}

function makeFakeEl(id) {
  const classes = new Set();
  return {
    id,
    value: '',
    innerText: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    src: '',
    style: {},
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); },
    },
    setAttribute() {},
    getAttribute() { return ''; },
    appendChild() {},
    removeChild() {},
    addEventListener() {},
    click() {},
    focus() {},
  };
}

function createMenuTab(menuScript, { kode, meja, lock, fetchHook, clock }) {
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const ls = new Map();
  const localStorage = {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => { ls.set(k, String(v)); },
    removeItem: (k) => { ls.delete(k); },
  };
  const ss = new Map();
  const sessionStorage = {
    getItem: (k) => (ss.has(k) ? ss.get(k) : null),
    setItem: (k, v) => { ss.set(k, String(v)); },
    removeItem: (k) => { ss.delete(k); },
  };
  const listeners = new Map();
  let nextTimerId = 1;
  const intervals = new Map();
  const alerts = [];

  const doc = {
    visibilityState: 'visible',
    getElementById: getEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeFakeEl('dyn'),
    body: { appendChild() {}, removeChild() {}, classList: makeFakeEl('body').classList },
    documentElement: { setAttribute() {}, style: {} },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      listeners.set(type, arr.filter((f) => f !== fn));
    },
  };

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() { return clock.now; }
  }

  const ctx = {
    console,
    Math,
    Date: FakeDate,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Error,
    Promise,
    Intl,
    URLSearchParams,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {},
    setInterval: (fn, ms) => {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms, nextAt: clock.now + ms });
      return id;
    },
    clearInterval: (id) => { intervals.delete(id); },
    alert: (m) => { alerts.push(String(m)); },
    confirm: () => true,
    localStorage,
    sessionStorage,
    navigator: { onLine: true },
    location: {
      search: `?kode=${encodeURIComponent(kode)}${meja ? '&meja=' + encodeURIComponent(meja) : ''}${lock ? '&lock=1' : ''}`,
      href: `https://kasirmudah.test/menu.html?kode=${encodeURIComponent(kode)}`,
      hostname: 'kasirmudah.test',
      pathname: '/menu.html',
      origin: 'https://kasirmudah.test',
    },
    document: doc,
    fetch: async (path, init) => fetchHook(path, init),
    window: null,
  };
  ctx.window = ctx;
  ctx.window.getKodeWarung = () => kode;
  ctx.window.cekLisensi = async () => ({ aktif: 1, katalog: 1, sampai_tanggal: '2099-12-31' });
  ctx.window.isLisensiAktif = () => true;
  ctx.window.bacaSettingServer = async () => ({ selfOrder: true });
  ctx.window.syncMataUangDariServer = async () => {};
  ctx.window.syncPajakDariServer = async () => {};
  ctx.window.syncMenuVarianDariServer = async () => {};
  ctx.window.terapkanTerjemahanOtomatis = () => {};
  ctx.window.kmSaatBahasaSiap = (fn) => fn();
  ctx.window.getMenuVarianList = () => [];
  ctx.window.getQuickNotes = () => ['Pedas', 'Tanpa Es'];
  ctx.window.hitungPajakDanService = (sub) => ({ servicePersen: 0, serviceNilai: 0, pajakPersen: 0, pajakLabel: 'Pajak Restoran', pajakNilai: 0, termasukPajak: false, totalAkhir: sub });
  ctx.window.parseOrderMeta = (s) => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
  ctx.window.buildOrderMeta = (o) => JSON.stringify(o || {});
  ctx.window.buatNotaGrupId = () => 'N-TEST-001';

  vm.createContext(ctx);
  vm.runInContext(menuScript, ctx, { filename: 'menu.html.inline.js' });

  const flush = () => new Promise((r) => setImmediate(r));
  return {
    ctx,
    doc,
    els,
    getEl,
    localStorage,
    sessionStorage,
    alerts,
    intervals,
    async waitBoot() {
      for (let i = 0; i < 6; i++) await flush();
    },
    async fireVisibility(state) {
      doc.visibilityState = state;
      const arr = listeners.get('visibilitychange') || [];
      for (const fn of arr) fn();
      for (let i = 0; i < 6; i++) await flush();
    },
    async fireDueTimers() {
      const due = [];
      for (const [id, info] of intervals.entries()) {
        if (clock.now >= info.nextAt) {
          info.nextAt += info.ms;
          due.push(info.fn);
        }
      }
      for (const fn of due) fn();
      for (let i = 0; i < 4; i++) await flush();
    },
    activeTimerCount() {
      return intervals.size;
    },
    getState() {
      return vm.runInContext('({ menus, orders, qrCart, _versiMenuKatalog, _pesananAktifIds, _pollTimerMenu: !!_pollTimerMenu, _pollTimerStatus: !!_pollTimerStatus })', ctx);
    },
  };
}

function makeResponse(res) {
  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    json: async () => res.json,
    text: async () => res.text,
  };
}

async function run() {
  const menuHtml = fs.readFileSync(new URL('../menu.html', import.meta.url), 'utf8');
  const menuScript = extractInlineScript(menuHtml);

  const sqlite = new DatabaseSync(':memory:');
  const schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  sqlite.exec(schema);

  const nowIso = new Date().toISOString();
  const kedai = 'KEDAIQR';
  const kedaiLain = 'KEDAILAIN';

  sqlite.prepare(`INSERT INTO licenses (id, kode_warung, email_pembeli, nama_warung, paket, tier, periode, status, aktif, katalog, pin_bos, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_qr', ?, 'bos@qr.local', 'Warung QR', 'Pro', 'RM 99', 'bulanan', 'Aktif', 1, 1, 'plain:1234', '2099-12-31', ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO licenses (id, kode_warung, email_pembeli, nama_warung, paket, tier, periode, status, aktif, katalog, pin_bos, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_lain', ?, 'lain@qr.local', 'Warung Lain', 'Pro', 'RM 99', 'bulanan', 'Aktif', 1, 1, 'plain:1234', '2099-12-31', ?, ?)`).run(kedaiLain, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('s_tz1', 'tz_KEDAIQR', '{"tz":"Asia/Jakarta"}', ?, ?)`).run(nowIso, nowIso);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('s_tz2', 'tz_KEDAILAIN', '{"tz":"Asia/Jakarta"}', ?, ?)`).run(nowIso, nowIso);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('s_vm1', 'versi_menu_KEDAIQR', '1', ?, ?)`).run(nowIso, nowIso);
  sqlite.prepare(`INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES ('p_qr', ?, 'Warung QR', 'Buka', 1, ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('d_qr', ?, 'Dapur Utama', ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES ('mj_1', ?, 'Meja 1', ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES ('mj_2', ?, 'Meja 2', ?, ?)`).run(kedai, nowIso, nowIso);

  const insMenu = sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, ditandai_habis, tampil_sisa_katalog, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'Dapur Utama', 'Makanan', ?, 0, '', 'porsi', 0, ?, ?, ?)`);
  for (let i = 1; i <= 16; i++) {
    insMenu.run(`m${i}`, kedai, `Menu Andalan ${i}`, 10000 + i * 1000, 5000, i === 1 ? 10 : (i === 2 ? 1 : 25), i <= 2 ? 1 : 0, nowIso, nowIso);
  }

  // Also add one menu with tampil_sisa_katalog = 0 and stok = 1 to verify bumping when stock hits 0
  insMenu.run('m_last1', kedai, 'Ayam Bakar Terakhir', 25000, 12000, 1, 0, nowIso, nowIso);

  const kvStore = new Map();
  const expMs = Date.now() + 7 * 86400000;
  kvStore.set('shop_sess:tok_bos', JSON.stringify({ kode_warung: kedai, peran: 'bos', nama: 'BOS', dapur: '', createdAt: Date.now(), expiresAt: expMs }));
  kvStore.set('shop_sess:tok_kasir', JSON.stringify({ kode_warung: kedai, peran: 'kasir', nama: 'Kasir 1', dapur: '', createdAt: Date.now(), expiresAt: expMs }));
  const mockKv = {
    async get(k, type) {
      if (!kvStore.has(k)) return null;
      const v = kvStore.get(k);
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { kvStore.set(k, String(v)); },
    async delete(k) { kvStore.delete(k); },
    async list() { return { keys: [], list_complete: true }; },
  };

  const stats = { reads: 0, writes: 0, rowsRead: 0, byTable: {}, queries: [] };
  const env = { DB: makeD1WithStats(sqlite, stats), ADMIN_KV: mockKv };

  // =========================================================================
  // PART 1: Steady-state D1 read check on POST /api/menu/versi
  // =========================================================================
  // Cold call warms license & tz caches
  resetStats(stats);
  const coldVersi = await callWorker(env, '/api/menu/versi', { kode_warung: kedai, source: 'katalog', versi_menu: 1 });
  assert.equal(coldVersi.status, 200);
  assert.equal(coldVersi.json.berubah, false);
  const coldStats = { reads: stats.reads, rowsRead: stats.rowsRead, byTable: { ...stats.byTable }, bytes: coldVersi.bytes };

  // Warm steady-state call
  resetStats(stats);
  const warmVersi = await callWorker(env, '/api/menu/versi', { kode_warung: kedai, source: 'katalog', versi_menu: 1 });
  assert.equal(warmVersi.status, 200);
  assert.equal(warmVersi.json.ok, true);
  assert.equal(warmVersi.json.versi_menu, 1);
  assert.equal(warmVersi.json.berubah, false);
  assert.ok(stats.rowsRead <= 1, `Expected steady-state /api/menu/versi rowsRead <= 1, got ${stats.rowsRead}: ${JSON.stringify(stats.queries)}`);
  assert.equal(stats.byTable.menus || 0, 0, 'versi check must NOT read menus');
  assert.equal(stats.byTable.bahan || 0, 0, 'versi check must NOT read bahan');
  assert.equal(stats.byTable.rincian_menu || 0, 0, 'versi check must NOT read rincian_menu');
  assert.equal(stats.byTable.orders || 0, 0, 'versi check must NOT read orders');
  const warmVersiStats = { reads: stats.reads, rowsRead: stats.rowsRead, byTable: { ...stats.byTable }, bytes: warmVersi.bytes };

  // Measure single full /api/menu/list payload for comparison
  resetStats(stats);
  const fullMenuSample = await callWorker(env, '/api/menu/list', { kode_warung: kedai, source: 'katalog' });
  assert.equal(fullMenuSample.status, 200);
  assert.equal(fullMenuSample.json.rows.length, 17);
  assert.equal(fullMenuSample.json.versi_menu, 1);
  // Confirm sensitive fields remain stripped for katalog
  assert.equal(fullMenuSample.json.rows[0].modal, undefined);
  assert.equal(fullMenuSample.json.rows[0].ditandai_habis_oleh, undefined);
  const fullMenuSampleStats = { reads: stats.reads, rowsRead: stats.rowsRead, byTable: { ...stats.byTable }, bytes: fullMenuSample.bytes };

  // =========================================================================
  // PART 2: Simulate 10 katalog tabs for 1 hour (3600s, tick every 15s = 240 ticks)
  // =========================================================================
  const clock = { now: Date.now() };
  const log = [];
  const makeFetchHook = (tabIdx) => async (path, init) => {
    const body = init && init.body ? JSON.parse(init.body) : {};
    const res = await callWorker(env, path, body);
    log.push({ tabIdx, path, bytes: res.bytes, status: res.status, berubah: res.json.berubah });
    return makeResponse(res);
  };

  const tabs = [];
  for (let i = 0; i < 10; i++) {
    const tab = createMenuTab(menuScript, { kode: kedai, meja: `Meja ${(i % 2) + 1}`, lock: true, fetchHook: makeFetchHook(i), clock });
    await tab.waitBoot();
    tabs.push(tab);
  }

  // Advance 1 full hour: 240 ticks of 15s
  for (let tick = 0; tick < 240; tick++) {
    clock.now += 15000;
    for (const tab of tabs) {
      await tab.fireDueTimers();
    }
  }

  const menuListCalls = log.filter((x) => x.path === '/api/menu/list');
  const menuVersiCalls = log.filter((x) => x.path === '/api/menu/versi');
  const statusCalls = log.filter((x) => x.path === '/api/order/status-pelanggan');
  const orderListCalls = log.filter((x) => x.path === '/api/order/list');

  assert.equal(menuListCalls.length, 10, `Expected 10 initial /api/menu/list calls across 10 tabs, got ${menuListCalls.length}`);
  assert.equal(menuVersiCalls.length, 2400, `Expected 2400 /api/menu/versi calls (10 tabs x 240 ticks), got ${menuVersiCalls.length}`);
  assert.equal(statusCalls.length, 0, 'Customer without active order must do 0 status-pelanggan polls');
  assert.equal(orderListCalls.length, 0, 'Katalog must do 0 /api/order/list polls');

  const afterBytes10Tabs =
    menuListCalls.reduce((s, x) => s + x.bytes, 0) +
    menuVersiCalls.reduce((s, x) => s + x.bytes, 0);
  const afterBytes1Tab = Math.round(afterBytes10Tabs / 10);
  // Before: 1 initial + 240 polled full /api/menu/list per tab
  const beforeCalls1Tab = 241;
  const beforeCalls10Tabs = 2410;
  const beforeBytes1Tab = beforeCalls1Tab * fullMenuSample.bytes;
  const beforeBytes10Tabs = beforeCalls10Tabs * fullMenuSample.bytes;

  // =========================================================================
  // PART 3: Tab visibility pause/resume (0 requests while hidden, 1 check on return)
  // =========================================================================
  const visTab = tabs[0];
  log.length = 0;
  await visTab.fireVisibility('hidden');
  assert.equal(visTab.activeTimerCount(), 0, 'All timers must stop when tab is hidden');
  for (let i = 0; i < 10; i++) {
    clock.now += 15000;
    await visTab.fireDueTimers();
  }
  assert.equal(log.length, 0, 'Hidden tab must send 0 requests');
  await visTab.fireVisibility('visible');
  assert.equal(log.length, 1, 'Returning to visible must trigger exactly 1 immediate version check');
  assert.equal(log[0].path, '/api/menu/versi');
  assert.equal(visTab.activeTimerCount(), 1, 'Menu polling timer must restart when tab becomes visible');

  // =========================================================================
  // PART 4: All version-bump paths (update, habis, order porsi -> 0, retur porsi, menu_opsi, non-menu setting)
  // =========================================================================
  const getV = async () => (await callWorker(env, '/api/menu/versi', { kode_warung: kedai, source: 'katalog', versi_menu: 0 })).json.versi_menu;
  const v0 = await getV();

  // 4a. Bos updates menu price
  const updRes = await callWorker(env, '/api/menu/update', { kode_warung: kedai, id: 'm1', data: { harga: 15500 } }, 'tok_bos');
  assert.equal(updRes.status, 200);
  const v1 = await getV();
  assert.ok(v1 > v0, `menu/update must bump versi_menu (${v0} -> ${v1})`);

  // Next version check on tab 0 detects change, fetches full menu ONCE, sees new price, then next check is unchanged
  log.length = 0;
  clock.now += 15000;
  await visTab.fireDueTimers();
  assert.deepEqual(log.map((x) => x.path), ['/api/menu/versi', '/api/menu/list']);
  assert.equal(log[0].berubah, true);
  assert.equal(visTab.getState().menus.find((m) => m.id === 'm1').h, 15500);
  assert.equal(visTab.getState()._versiMenuKatalog, v1);

  log.length = 0;
  clock.now += 15000;
  await visTab.fireDueTimers();
  assert.deepEqual(log.map((x) => x.path), ['/api/menu/versi']);
  assert.equal(log[0].berubah, false);

  // 4b. Direct porsi order (kasir) reduces stok from 1 -> 0 (tampil_sisa_katalog = 0) -> MUST bump versi_menu
  const ordLastRes = await callWorker(env, '/api/order/create', {
    kode_warung: kedai,
    rowId: 'ord_last1_test',
    data: { meja: 'Meja 1', menu: 'Ayam Bakar Terakhir', menu_id: 'm_last1', qty: 1, status: 'baru', harga: 25000, total: 25000 },
  }, 'tok_kasir');
  assert.equal(ordLastRes.status, 200, JSON.stringify(ordLastRes.json));
  const v2 = await getV();
  assert.ok(v2 > v1, `order/create porsi hitting 0 must bump versi_menu (${v1} -> ${v2})`);

  // 4c. Cancel/retur that order (stok 0 -> 1) -> MUST bump versi_menu
  const returRes = await callWorker(env, '/api/order/update', {
    kode_warung: kedai,
    id: 'ord_last1_test',
    data: { status: 'batal', sebab: 'Pelanggan batal' },
  }, 'tok_kasir');
  assert.equal(returRes.status, 200, JSON.stringify(returRes.json));
  const v3 = await getV();
  assert.ok(v3 > v2, `order/update batal retur porsi 0->1 must bump versi_menu (${v2} -> ${v3})`);

  // 4d. Setting menu_opsi -> MUST bump versi_menu
  const opsiRes = await callWorker(env, '/api/setting/set', {
    kode_warung: kedai,
    keyPrefix: 'menu_opsi',
    data: { 'Menu Andalan 1': [{ nama: 'Extra Pedas', tambah: 2000 }] },
  }, 'tok_bos');
  assert.equal(opsiRes.status, 200, JSON.stringify(opsiRes.json));
  const v4 = await getV();
  assert.ok(v4 > v3, `setting/set menu_opsi must bump versi_menu (${v3} -> ${v4})`);

  // 4e. Non-menu setting katalog_extra -> MUST NOT bump versi_menu
  const extraRes = await callWorker(env, '/api/setting/set', {
    kode_warung: kedai,
    keyPrefix: 'katalog_extra',
    data: { selfOrder: true },
  }, 'tok_bos');
  assert.equal(extraRes.status, 200);
  const v5 = await getV();
  assert.equal(v5, v4, `non-menu setting katalog_extra must NOT bump versi_menu (${v4} vs ${v5})`);

  // =========================================================================
  // PART 5: Sold-out rejection in menu.html (names menu, keeps cart, refreshes screen)
  // =========================================================================
  const buyerTab = createMenuTab(menuScript, { kode: kedai, meja: 'Meja 1', lock: true, fetchHook: makeFetchHook(99), clock });
  await buyerTab.waitBoot();

  // Add Menu Andalan 3 to cart (choose Dine In first)
  vm.runInContext(`
    pilihTipeOrder('dine');
    let idx3 = menus.findIndex(x => x.id === 'm3');
    tambahQrCart(idx3);
    document.getElementById('qrNamaPemesan').value = 'Budi';
  `, buyerTab.ctx);
  assert.equal(buyerTab.getState().qrCart.length, 1);
  assert.equal(buyerTab.getState().qrCart[0].nama, 'Menu Andalan 3');

  // Bos marks Menu Andalan 3 habis
  const vBeforeHabis = await getV();
  const habisRes = await callWorker(env, '/api/menu/habis', { kode_warung: kedai, id: 'm3', habis: true }, 'tok_bos');
  assert.equal(habisRes.status, 200);
  const vAfterHabis = await getV();
  assert.ok(vAfterHabis > vBeforeHabis, `menu/habis must bump versi_menu (${vBeforeHabis} -> ${vAfterHabis})`);

  // Customer presses kirimQrOrder -> rejected clearly, cart intact, screen refreshes menu
  log.length = 0;
  await buyerTab.ctx.kirimQrOrder();
  const msgSoldOut = buyerTab.getEl('qrOrderMsg').innerText;
  assert.ok(msgSoldOut.includes('Menu Andalan 3'), `Expected sold-out message to name menu, got: ${msgSoldOut}`);
  assert.ok(/habis/i.test(msgSoldOut), `Expected sold-out message to mention habis, got: ${msgSoldOut}`);
  assert.equal(buyerTab.getState().qrCart.length, 1, 'Cart must remain intact after sold-out rejection');
  assert.equal(buyerTab.getState().qrCart[0].nama, 'Menu Andalan 3');
  assert.ok(log.some((x) => x.path === '/api/menu/list'), 'menu.html must immediately refresh menu after sold-out rejection');
  assert.equal(buyerTab.getState().menus.find((m) => m.id === 'm3').habis, true, 'Menu display must reflect habis=true immediately');

  // Also test race condition branch: cek-stok passes, order/create-batch returns markedSoldOut
  const raceTab = createMenuTab(menuScript, {
    kode: kedai,
    meja: 'Meja 1',
    lock: true,
    clock,
    fetchHook: async (path, init) => {
      if (path === '/api/order/cek-stok') {
        return makeResponse({ status: 200, bytes: 11, text: '{"ok":true}', json: { ok: true } });
      }
      if (path === '/api/order/create-batch') {
        const body = { ok: false, error: 'Menu sedang ditandai habis.', markedSoldOut: true };
        const text = JSON.stringify(body);
        return makeResponse({ status: 409, bytes: text.length, text, json: body });
      }
      const res = await callWorker(env, path, init && init.body ? JSON.parse(init.body) : {});
      log.push({ tabIdx: 98, path, bytes: res.bytes, status: res.status });
      return makeResponse(res);
    },
  });
  await raceTab.waitBoot();
  vm.runInContext(`
    pilihTipeOrder('dine');
    let idx4 = menus.findIndex(x => x.id === 'm4');
    tambahQrCart(idx4);
    document.getElementById('qrNamaPemesan').value = 'Siti';
  `, raceTab.ctx);
  log.length = 0;
  await raceTab.ctx.kirimQrOrder();
  const raceMsg = raceTab.getEl('qrOrderMsg').innerText;
  assert.ok(raceMsg.includes('Menu Andalan 4'), `Expected race message to name menu, got: ${raceMsg}`);
  assert.equal(raceTab.getState().qrCart.length, 1, 'Cart must remain intact after markedSoldOut race');
  assert.ok(log.some((x) => x.path === '/api/menu/list'), 'Race markedSoldOut must refresh menus');

  // =========================================================================
  // PART 6: Active order status polling lifecycle + stops on selesai & batal
  // =========================================================================
  // Re-open m3 isn't needed; use m4
  const orderTab = createMenuTab(menuScript, { kode: kedai, meja: 'Meja 1', lock: true, fetchHook: makeFetchHook(77), clock });
  await orderTab.waitBoot();
  assert.equal(orderTab.getState()._pollTimerStatus, false, 'No status timer before customer orders');

  vm.runInContext(`
    pilihTipeOrder('dine');
    let idx4 = menus.findIndex(x => x.id === 'm4');
    tambahQrCart(idx4);
    document.getElementById('qrNamaPemesan').value = 'Andi';
  `, orderTab.ctx);
  log.length = 0;
  await orderTab.ctx.kirimQrOrder();
  const activeIds = orderTab.getState()._pesananAktifIds;
  assert.equal(activeIds.length, 1, 'Active order ID must be tracked after submit');
  const createdOrderId = activeIds[0];
  assert.equal(orderTab.getState()._pollTimerStatus, true, 'Status timer must start after customer places order');
  assert.ok(log.some((x) => x.path === '/api/order/create-batch'), 'Must submit order via create-batch');
  assert.ok(log.some((x) => x.path === '/api/order/status-pelanggan'), 'Must check status-pelanggan after submit');
  assert.equal(orderTab.getEl('modalNomorAntrian').classList.contains('open'), true, 'Big queue number modal must open after submit');
  vm.runInContext('lihatPesananDariModalAntrian();', orderTab.ctx);

  // Kasir cannot jump tunggu -> masak directly (409 state machine guard)
  const badJump = await callWorker(env, '/api/order/update', { kode_warung: kedai, id: createdOrderId, data: { status: 'masak' } }, 'tok_kasir');
  assert.equal(badJump.status, 409);
  // Kasir advances status tunggu -> baru -> masak
  await callWorker(env, '/api/order/update', { kode_warung: kedai, id: createdOrderId, data: { status: 'baru' } }, 'tok_kasir');
  await callWorker(env, '/api/order/update', { kode_warung: kedai, id: createdOrderId, data: { status: 'masak' } }, 'tok_kasir');
  log.length = 0;
  clock.now += 15000;
  await orderTab.fireDueTimers();
  assert.ok(log.some((x) => x.path === '/api/order/status-pelanggan'));
  assert.equal(orderTab.getState().orders[0].status, 'masak');
  assert.equal(orderTab.getState()._pollTimerStatus, true, 'Status timer stays on while masak');

  // Hidden tab stops BOTH menu & status timers; returning to visible checks both once & restarts both
  log.length = 0;
  await orderTab.fireVisibility('hidden');
  assert.equal(orderTab.activeTimerCount(), 0);
  clock.now += 30000;
  await orderTab.fireDueTimers();
  assert.equal(log.length, 0);
  await orderTab.fireVisibility('visible');
  assert.ok(log.some((x) => x.path === '/api/menu/versi'));
  assert.ok(log.some((x) => x.path === '/api/order/status-pelanggan'));
  assert.equal(orderTab.activeTimerCount(), 2);

  // Kasir marks order selesai -> next poll stops status timer & clears active IDs
  await callWorker(env, '/api/order/update', { kode_warung: kedai, id: createdOrderId, data: { status: 'selesai' } }, 'tok_kasir');
  log.length = 0;
  clock.now += 15000;
  await orderTab.fireDueTimers();
  assert.equal(orderTab.getState()._pesananAktifIds.length, 0, 'Active order IDs cleared once selesai');
  assert.equal(orderTab.getState()._pollTimerStatus, false, 'Status polling must stop once selesai');
  assert.equal(orderTab.activeTimerCount(), 1, 'Only menu version timer should remain');

  // Also confirm batal stops status polling
  const batalOrderRes = await callWorker(env, '/api/order/create', {
    kode_warung: kedai,
    source: 'katalog',
    rowId: 'ord_meja2_batal',
    data: { meja: 'Meja 2', menu: 'Menu Andalan 5', menu_id: 'm5', qty: 1, status: 'tunggu', harga: 15000, total: 15000 },
  });
  assert.equal(batalOrderRes.status, 200);
  const meja2Tab = createMenuTab(menuScript, { kode: kedai, meja: 'Meja 2', lock: true, fetchHook: makeFetchHook(78), clock });
  meja2Tab.ctx.simpanPesananAktifIds(['ord_meja2_batal']);
  await meja2Tab.waitBoot();
  assert.equal(meja2Tab.getState()._pollTimerStatus, true);
  await callWorker(env, '/api/order/update', { kode_warung: kedai, id: 'ord_meja2_batal', data: { status: 'batal', sebab: 'Pelanggan batal' } }, 'tok_kasir');
  clock.now += 15000;
  await meja2Tab.fireDueTimers();
  assert.equal(meja2Tab.getState()._pollTimerStatus, false, 'Status polling must stop once batal');

  // =========================================================================
  // PART 7: Cross-table & cross-shop isolation on /api/order/status-pelanggan
  // =========================================================================
  const otherOrdRes = await callWorker(env, '/api/order/create', {
    kode_warung: kedai,
    source: 'katalog',
    rowId: 'ord_secret_m2',
    data: { meja: 'Meja 2', menu: 'Menu Andalan 6', menu_id: 'm6', qty: 1, status: 'masak', harga: 16000, total: 16000 },
  });
  assert.equal(otherOrdRes.status, 200);

  // Missing order_ids -> 400
  const noIdsRes = await callWorker(env, '/api/order/status-pelanggan', { kode_warung: kedai, source: 'katalog', meja: 'Meja 1' });
  assert.equal(noIdsRes.status, 400);

  // Missing meja -> 400
  const noMejaRes = await callWorker(env, '/api/order/status-pelanggan', { kode_warung: kedai, source: 'katalog', order_ids: ['ord_secret_m2'] });
  assert.equal(noMejaRes.status, 400);

  // Meja 1 trying to read Meja 2's order ID -> empty rows
  const crossTableRes = await callWorker(env, '/api/order/status-pelanggan', { kode_warung: kedai, source: 'katalog', meja: 'Meja 1', order_ids: ['ord_secret_m2'] });
  assert.equal(crossTableRes.status, 200);
  assert.equal(crossTableRes.json.rows.length, 0, 'Meja 1 must NOT read Meja 2 orders');
  assert.equal(crossTableRes.json.has_active, false);

  // Different shop trying to read kedai's order ID -> empty rows
  const crossShopRes = await callWorker(env, '/api/order/status-pelanggan', { kode_warung: kedaiLain, source: 'katalog', meja: 'Meja 2', order_ids: ['ord_secret_m2'] });
  assert.equal(crossShopRes.status, 200);
  assert.equal(crossShopRes.json.rows.length, 0, 'Other shop must NOT read orders');

  // Own table reading own order -> succeeds & omits sensitive fields
  const ownRes = await callWorker(env, '/api/order/status-pelanggan', { kode_warung: kedai, source: 'katalog', meja: 'Meja 2', order_ids: ['ord_secret_m2'] });
  assert.equal(ownRes.status, 200);
  assert.equal(ownRes.json.rows.length, 1);
  assert.equal(ownRes.json.has_active, true);
  const row = ownRes.json.rows[0];
  for (const forbidden of ['modal', 'pelayan', 'kasir', 'bayar', 'harga_asli', 'diskon']) {
    assert.equal(row[forbidden], undefined, `status-pelanggan must NOT leak field ${forbidden}`);
  }

  sqlite.close();
  console.log('KATALOG VERSI POLLING TEST PASSED:', JSON.stringify({
    coldVersiStats: coldStats,
    warmVersiStats,
    fullMenuSampleStats,
    statusPelangganBytes: ownRes.bytes,
    perHour1Tab: {
      beforeFullMenuCalls: beforeCalls1Tab,
      beforeBytes: beforeBytes1Tab,
      afterFullMenuCalls: 1,
      afterVersiCalls: 240,
      afterBytes: afterBytes1Tab,
      byteReductionPct: Number((((beforeBytes1Tab - afterBytes1Tab) / beforeBytes1Tab) * 100).toFixed(2)),
    },
    perHour10Tabs: {
      beforeFullMenuCalls: beforeCalls10Tabs,
      beforeBytes: beforeBytes10Tabs,
      afterFullMenuCalls: 10,
      afterVersiCalls: 2400,
      afterBytes: afterBytes10Tabs,
      byteReductionPct: Number((((beforeBytes10Tabs - afterBytes10Tabs) / beforeBytes10Tabs) * 100).toFixed(2)),
    },
    statusCallsWithoutActiveOrder: 0,
    versionBumpsVerified: { v0, v1, v2, v3, v4, v5, vAfterHabis },
  }, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
