import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { formatYmdInTz, addDaysYmd } from '../worker/helpers.mjs';

function makeD1(sqlite) {
  function prepare(sql) {
    let bound = [];
    const stmt = {
      bind(...params) {
        bound = params.map((p) => (p === undefined ? null : p));
        return stmt;
      },
      async all() {
        const s = sqlite.prepare(sql);
        return { success: true, results: s.all(...bound) };
      },
      async first(col) {
        const s = sqlite.prepare(sql);
        const row = s.get(...bound) || null;
        if (col && row) return row[col];
        return row;
      },
      async run() {
        const s = sqlite.prepare(sql);
        const info = s.run(...bound);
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
  return { status: res.status, bytes: Buffer.byteLength(text, 'utf8'), json: JSON.parse(text) };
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
    style: {},
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) { if (force === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (force) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    setAttribute() {},
    getAttribute() { return ''; },
    appendChild() {},
    removeChild() {},
    click() {},
    focus() {},
  };
}

function loadBosVm(apiHandler, tz) {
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
  const alerts = [];
  const downloads = [];
  const ctx = {
    console,
    Math,
    Date,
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
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    alert: (m) => { alerts.push(String(m)); },
    confirm: () => true,
    localStorage,
    sessionStorage: localStorage,
    navigator: { onLine: true },
    location: { search: '?kode=KEDAI1', href: 'https://kasirmudah.test/bos.html?kode=KEDAI1', hostname: 'kasirmudah.test', pathname: '/bos.html', origin: 'https://kasirmudah.test' },
    history: { replaceState() {} },
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: {
      createObjectURL: (b) => { downloads.push(b.parts.join('')); return 'blob:fake'; },
      revokeObjectURL: () => {},
    },
    document: {
      getElementById: getEl,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeFakeEl('dyn'),
      body: { appendChild() {}, removeChild() {}, classList: makeFakeEl('body').classList },
      documentElement: { setAttribute() {}, style: {} },
      addEventListener() {},
    },
    addEventListener() {},
    removeEventListener() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
    window: null,
  };
  ctx.window = ctx;
  ctx.window.KODE_WARUNG = 'KEDAI1';
  ctx.window.getShopToken = () => 'tok_bos';
  ctx.window.getTzWarung = () => tz;
  ctx.window.tzWarung = () => tz;
  ctx.window.parseOrderMeta = (s) => {
    try { return JSON.parse(s || '{}') || {}; } catch { return {}; }
  };
  ctx.window.KM_API_POST = apiHandler;
  ctx.apiPost = apiHandler;
  const lipatSrc = fs.readFileSync(new URL('../riwayat-lipat.js', import.meta.url), 'utf8');
  const src = fs.readFileSync(new URL('../bos.js', import.meta.url), 'utf8');
  vm.createContext(ctx);
  vm.runInContext(lipatSrc, ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(src, ctx, { filename: 'bos.js' });
  // Ensure KODE, tz, and apiPost are wired to our mock (bos.js initializes top-level constants/functions)
  vm.runInContext(`
    KODE = 'KEDAI1';
    window.getTzWarung = () => ${JSON.stringify(tz)};
    tzWarung = () => ${JSON.stringify(tz)};
    apiPost = window.KM_API_POST;
    getShopToken = () => 'tok_bos';
    FM = (n) => 'Rp ' + Number(n || 0).toFixed(2);
    TT = (_k, f) => f;
  `, ctx);
  return { ctx, els, getEl, localStorage, alerts, downloads };
}

async function run() {
  const tz = 'Asia/Jakarta';
  const sqlite = new DatabaseSync(':memory:');
  const schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  sqlite.exec(schema);

  const now = new Date();
  const nowIso = now.toISOString();
  const todayYmd = formatYmdInTz(now, tz);
  const kedai = 'KEDAI1';

  sqlite.prepare(`INSERT INTO licenses (id, kode_warung, email_pembeli, nama_warung, paket, tier, periode, status, aktif, katalog, pin_bos, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_1', ?, 'bos@test.local', 'Warung Uji', 'Pro', 'RM 99', 'bulanan', 'Aktif', 1, 1, 'plain:1234', '2099-12-31', ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('s_tz', 'tz_KEDAI1', ?, ?, ?)`).run(JSON.stringify({ tz }), nowIso, nowIso);
  sqlite.prepare(`INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES ('p1', ?, 'Warung Uji', 'Buka', 1, ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('d1', ?, 'Dapur Utama', ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES ('mj1', ?, 'Meja 1', ?, ?)`).run(kedai, nowIso, nowIso);
  sqlite.prepare(`INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES ('st1', ?, 'Kasir 1', 'kasir', 'plain:1111', '', ?, ?)`).run(kedai, nowIso, nowIso);

  const insMenu = sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, ditandai_habis, tampil_sisa_katalog, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'Dapur Utama', 'Makanan', 50, 0, '', 'porsi', 0, 1, ?, ?)`);
  insMenu.run('m1', kedai, 'Nasi Goreng', 20000, 10000, nowIso, nowIso);
  insMenu.run('m2', kedai, 'Es Teh', 5000, 2000, nowIso, nowIso);

  // Sessions in ADMIN_KV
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

  // Seed 550 orders spread over 30 days (including some total=0 fallback to menu price, some active/baru old & new, some batal)
  const insOrder = sqlite.prepare(`INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, harga, total, diskon, status, pelayan, kasir, bayar, items, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Pelayan 1', 'Kasir 1', ?, '{}', ?, ?)`);

  const allOrders = [];
  for (let i = 0; i < 550; i++) {
    const daysAgo = i % 30;
    const hr = (i * 3) % 24;
    const min = (i * 7) % 60;
    const dt = new Date(now.getTime() - daysAgo * 86400000);
    // Keep within that day cleanly for daysAgo >= 1
    if (daysAgo >= 2) dt.setUTCHours(hr, min, 0, 0);
    const createdAt = dt.toISOString();
    const isMenu1 = i % 2 === 0;
    const menuName = isMenu1 ? 'Nasi Goreng' : 'Es Teh';
    const menuId = isMenu1 ? 'm1' : 'm2';
    const harga = isMenu1 ? 20000 : 5000;
    const qty = (i % 3) + 1;
    // Test total=0 fallback on every 10th order
    const total = i % 10 === 0 ? 0 : harga * qty;
    let status = 'selesai';
    if (i === 549) status = 'baru'; // old order outside cutoff (daysAgo=9)
    else if (i === 548) status = 'masak'; // old active order outside cutoff (daysAgo=8)
    else if (i === 1) status = 'baru'; // recent active order inside cutoff (daysAgo=1)
    else if (i % 25 === 0) status = 'batal';
    const bayar = i % 3 === 0 ? 'QRIS' : (i % 5 === 0 ? 'Transfer' : 'Tunai');
    const row = { id: `ord_${i}`, kedai, meja: `Meja ${(i % 5) + 1}`, menu: menuName, menu_id: menuId, qty, harga, total, status, created_at: createdAt, bayar };
    allOrders.push(row);
    insOrder.run(row.id, kedai, row.meja, row.menu, row.menu_id, row.qty, row.harga, row.total, row.status, row.bayar, row.created_at, row.created_at);
  }
  // Explicitly ensure an old active order is > 5 days ago
  const oldDt = new Date(now.getTime() - 10 * 86400000).toISOString();
  sqlite.prepare(`UPDATE orders SET created_at = ?, updated_at = ?, status = 'baru' WHERE id = 'ord_old_active'`).run(oldDt, oldDt);
  insOrder.run('ord_old_active', kedai, 'Meja 9', 'Nasi Goreng', 'm1', 1, 20000, 20000, 'baru', 'Tunai', oldDt, oldDt);
  allOrders.push({ id: 'ord_old_active', kedai, meja: 'Meja 9', menu: 'Nasi Goreng', menu_id: 'm1', qty: 1, harga: 20000, total: 20000, status: 'baru', created_at: oldDt, bayar: 'Tunai' });

  // Also add an old completed order on exactly 10 days ago with unique keyword for search & report range verification
  const oldDoneYmd = addDaysYmd(todayYmd, -10);
  const oldDoneIso = new Date(oldDoneYmd + 'T05:00:00.000Z').toISOString(); // 12:00 WIB
  insOrder.run('ord_old_10d', kedai, 'Meja Khusus', 'Nasi Goreng', 'm1', 3, 20000, 60000, 'selesai', 'QRIS', oldDoneIso, oldDoneIso);
  allOrders.push({ id: 'ord_old_10d', kedai, meja: 'Meja Khusus', menu: 'Nasi Goreng', menu_id: 'm1', qty: 3, harga: 20000, total: 60000, status: 'selesai', created_at: oldDoneIso, bayar: 'QRIS' });

  const env = { DB: makeD1(sqlite), ADMIN_KV: mockKv };
  const totalSeeded = allOrders.length;

  // Brute-force expected values over ALL rows in Asia/Jakarta
  const hargaMap = { 'Nasi Goreng': 20000, 'Es Teh': 5000 };
  const ymdInTz = (iso) => formatYmdInTz(new Date(iso), tz);
  const curMonth = todayYmd.slice(0, 7);
  let py = parseInt(curMonth.slice(0, 4), 10);
  let pm = parseInt(curMonth.slice(5, 7), 10) - 1;
  if (pm === 0) { pm = 12; py -= 1; }
  const prevMonth = `${py}-${String(pm).padStart(2, '0')}`;
  const expectedOmset7 = {};
  for (let i = 6; i >= 0; i--) expectedOmset7[addDaysYmd(todayYmd, -i)] = 0;
  let expectedToday = 0;
  let expectedTodayCount = 0;
  let expectedMonth = 0;
  let expectedPrevMonth = 0;
  let expectedTotal = 0;
  let expected10d = 0;
  let expectedRange30 = 0;
  const start30 = addDaysYmd(todayYmd, -29);
  for (const o of allOrders) {
    if (o.status !== 'selesai') continue;
    const tgl = ymdInTz(o.created_at);
    const rev = o.total > 0 ? o.total : hargaMap[o.menu] * o.qty;
    expectedTotal += rev;
    if (tgl.slice(0, 7) === curMonth) expectedMonth += rev;
    if (tgl.slice(0, 7) === prevMonth) expectedPrevMonth += rev;
    if (expectedOmset7[tgl] !== undefined) expectedOmset7[tgl] += rev;
    if (tgl === todayYmd) { expectedToday += rev; expectedTodayCount++; }
    if (tgl === oldDoneYmd) expected10d += rev;
    if (tgl >= start30 && tgl <= todayYmd) expectedRange30 += rev;
  }

  // CHECK 1: Old client WITHOUT cutoffIso does NOT get full history & gets truncated flags
  const oldClientRes = await callWorker(env, '/api/order/list', { kode_warung: kedai }, 'tok_bos');
  assert.equal(oldClientRes.status, 200);
  assert.equal(oldClientRes.json.truncated, true);
  assert.equal(oldClientRes.json.default_cutoff_applied, true);
  assert.ok(oldClientRes.json.cutoff_iso);
  assert.ok(oldClientRes.json.rows.length < 100, `Expected truncated rows < 100, got ${oldClientRes.json.rows.length}`);
  assert.ok(oldClientRes.json.rows.length < totalSeeded);

  // CHECK 2: Non-bos (kasir) sending full=true is NOT allowed to bypass cutoff
  const kasirFullRes = await callWorker(env, '/api/order/list', { kode_warung: kedai, full: true }, 'tok_kasir');
  assert.equal(kasirFullRes.status, 200);
  assert.equal(kasirFullRes.json.truncated, true);
  assert.equal(kasirFullRes.json.default_cutoff_applied, true);
  assert.ok(kasirFullRes.json.rows.length < 100);

  // CHECK 3: Katalog sending full=true is NOT allowed to bypass cutoff
  const katFullRes = await callWorker(env, '/api/order/list', { kode_warung: kedai, source: 'katalog', meja: 'Meja 1', full: true });
  assert.equal(katFullRes.status, 200);
  assert.equal(katFullRes.json.truncated, true);
  assert.equal(katFullRes.json.default_cutoff_applied, true);

  // CHECK 4: Bos sending full=true gets ALL rows with truncated=false
  const bosFullRes = await callWorker(env, '/api/order/list', { kode_warung: kedai, full: true }, 'tok_bos');
  assert.equal(bosFullRes.status, 200);
  assert.equal(bosFullRes.json.truncated, false);
  assert.equal(bosFullRes.json.full, true);
  assert.equal(bosFullRes.json.rows.length, totalSeeded);

  // CHECK 5: Non-bos cannot access /api/order/ringkasan
  const kasirRingRes = await callWorker(env, '/api/order/ringkasan', { kode_warung: kedai }, 'tok_kasir');
  assert.equal(kasirRingRes.status, 403);

  // CHECK 6: Standalone /api/order/ringkasan matches brute-force totals EXACTLY
  const ringFullRes = await callWorker(env, '/api/order/ringkasan', { kode_warung: kedai, tanggal: todayYmd }, 'tok_bos');
  assert.equal(ringFullRes.status, 200);
  assert.equal(ringFullRes.json.omset_total, expectedTotal);
  assert.equal(ringFullRes.json.omset_bulan_ini, expectedMonth);
  assert.equal(ringFullRes.json.omset_bulan_lalu, expectedPrevMonth);
  assert.deepEqual(ringFullRes.json.omset7, expectedOmset7);

  // CHECK 7: Run real bos.js VM with API backed by real D1 worker
  const apiCalls = [];
  const apiHandler = async (path, body) => {
    const res = await callWorker(env, path, body, 'tok_bos');
    apiCalls.push({ path, body, bytes: res.bytes, rows: Array.isArray(res.json.rows) ? res.json.rows.length : null, truncated: res.json.truncated });
    if (!res.json.ok) throw Object.assign(new Error(res.json.error || 'err'), { status: res.status });
    return res.json;
  };
  const bos = loadBosVm(apiHandler, tz);
  await bos.ctx.loadAll(() => { bos.ctx.hitungOmset(); });

  // Verify initial load used 2-day cutoff (not 550+ rows)
  const initOrderCall = apiCalls.find((c) => c.path === '/api/order/list');
  assert.ok(initOrderCall && initOrderCall.body.cutoffIso, 'bos.js initial load must send cutoffIso');
  assert.equal(initOrderCall.truncated, false);
  assert.ok(initOrderCall.rows < 100, `Expected bos initial orders < 100, got ${initOrderCall.rows}`);
  assert.equal(bos.ctx.eval ? 0 : 0, 0);

  // Verify old order outside cutoff does NOT appear in daily ops (db.orders / orderBelumList)
  const dbOrderIds = vm.runInContext('db.orders.map(o => o.id)', bos.ctx);
  assert.ok(!dbOrderIds.includes('ord_old_active'), 'Old active order outside cutoff must NOT be in db.orders');
  assert.ok(!dbOrderIds.includes('ord_old_10d'), 'Old completed order outside cutoff must NOT be in db.orders');
  assert.ok(!bos.getEl('orderBelumList').innerHTML.includes('Meja 9'), 'Old active order outside cutoff must NOT appear in daily ops list');

  // Verify today, 7-day, month-this, month-last, total match EXACTLY brute-force!
  const lapToday = vm.runInContext('laporanTerakhir', bos.ctx);
  assert.equal(lapToday.omset, expectedToday, 'Today omset mismatch');
  assert.equal(lapToday.order, expectedTodayCount, 'Today order count mismatch');
  assert.equal(bos.getEl('omsetBulanIni').innerText, `Rp ${expectedMonth.toFixed(2)}`);
  assert.equal(bos.getEl('omsetBulanLalu').innerText, `Rp ${expectedPrevMonth.toFixed(2)}`);
  assert.equal(bos.getEl('omsetTotal').innerText, `Total semua: Rp ${expectedTotal.toFixed(2)}`);
  for (const [d, val] of Object.entries(expectedOmset7)) {
    assert.ok(bos.getEl('grafik7Hari').innerHTML.includes(d), `Missing day ${d} in 7-day chart`);
    assert.ok(bos.getEl('grafik7Hari').innerHTML.includes(`Rp ${val.toFixed(2)}`), `7-day chart mismatch for ${d}: expected ${val}`);
  }

  // CHECK 8: Old order outside cutoff DOES appear when selecting its date report (terapkanTanggal)
  bos.getEl('filterTanggal').value = oldDoneYmd;
  await bos.ctx.terapkanTanggal();
  const lap10d = vm.runInContext('laporanTerakhir', bos.ctx);
  assert.equal(lap10d.omset, expected10d, '10-day-ago report omset mismatch');
  assert.equal((bos.getEl('orderTerbaru').innerHTML.match(/riwayat-lipat-item/g) || []).length, 5, 'Default #orderTerbaru shows 5 newest rows');
  bos.ctx.toggleLipatOrderTerbaruBos();
  assert.ok(bos.getEl('orderTerbaru').innerHTML.includes('Meja Khusus'), 'Old order must appear in selected date report after Lihat semua');
  bos.ctx.toggleLipatOrderTerbaruBos();
  // Daily ops db.orders MUST STILL stay short (no leak into db.orders!)
  const dbOrderIdsAfterReport = vm.runInContext('db.orders.map(o => o.id)', bos.ctx);
  assert.ok(!dbOrderIdsAfterReport.includes('ord_old_10d'), 'Report fetch must NOT pollute db.orders');

  // CHECK 9: 30-day range report (terapkanRentang) matches EXACTLY brute-force
  bos.getEl('filterDari').value = start30;
  bos.getEl('filterSampai').value = todayYmd;
  await bos.ctx.terapkanRentang();
  const lap30 = vm.runInContext('laporanTerakhir', bos.ctx);
  assert.equal(lap30.omset, expectedRange30, '30-day range report omset mismatch');

  // CHECK 10: Search (cariOrder) explicitly fetches full=true and finds old order
  bos.getEl('inputCari').value = 'Meja Khusus';
  await bos.ctx.cariOrder();
  assert.ok(bos.getEl('hasilCari').innerHTML.includes('Meja Khusus'), 'cariOrder must find old order via full fetch');

  // CHECK 11: Export CSV rentang fetches 30-day range explicitly and totals match (requires Laporan Lanjutan / Pro)
  vm.runInContext("LISENSI = { kode_warung: 'KM-CUT', tier: 'RM 99', aktif: true, status: 'aktif', sampai_tanggal: '2099-12-31', laporan_aktif: true };", bos.ctx);
  await bos.ctx.exportCsvRentang();
  assert.ok(bos.downloads.length >= 1, 'exportCsvRentang should trigger download');
  assert.ok(bos.downloads[0].includes('Meja Khusus'), 'Exported CSV must include old order in selected range');

  // CHECK 12: Live WS order_created inside db.orders updates today/7d/month/total without stale drift
  await bos.ctx.resetTanggal();
  const liveOrder = {
    $id: 'ord_live_ws',
    meja: 'Meja Live',
    menu: 'Nasi Goreng',
    qty: 2,
    harga: 20000,
    total: 40000,
    status: 'selesai',
    created_at: new Date(Date.now() + 1000).toISOString(),
    bayar: 'Tunai',
  };
  bos.ctx.handlerBos({ type: 'order_created', data: liveOrder }, () => {}, {}, () => { bos.ctx.hitungOmset(); });
  bos.ctx.hitungOmset();
  assert.equal(bos.getEl('omsetTotal').innerText, `Total semua: Rp ${(expectedTotal + 40000).toFixed(2)}`);
  assert.equal(bos.getEl('omsetBulanIni').innerText, `Rp ${(expectedMonth + 40000).toFixed(2)}`);

  sqlite.close();
  console.log('BOS ORDER CUTOFF TEST PASSED:', {
    totalSeeded,
    oldClientRows: oldClientRes.json.rows.length,
    oldClientBytes: oldClientRes.bytes,
    initBosRows: initOrderCall.rows,
    initBosBytes: initOrderCall.bytes,
    ringkasanBytes: ringFullRes.bytes,
    bosFullRows: bosFullRes.json.rows.length,
    bosFullBytes: bosFullRes.bytes,
    expectedToday,
    expectedRange30,
    expectedTotal,
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
