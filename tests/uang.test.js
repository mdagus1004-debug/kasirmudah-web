const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function makeLocalStorage() {
  const store = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { Object.keys(store).forEach((k) => delete store[k]); },
  };
}

function makeBrowserEnv(overrides = {}) {
  const ls = overrides.localStorage || makeLocalStorage();
  const ss = makeLocalStorage();
  const noopEl = () => ({
    innerText: '',
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    style: {},
    className: '',
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getAttribute() { return ''; },
  });
  const ctx = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Date: overrides.Date || Date,
    Intl,
    RegExp,
    Error,
    Promise,
    URLSearchParams,
    setTimeout: () => 0,
    clearTimeout: () => {},
    encodeURIComponent,
    decodeURIComponent,
    isFinite,
    isNaN,
    parseFloat,
    parseInt,
    navigator: overrides.navigator || { onLine: true },
    localStorage: ls,
    sessionStorage: ss,
    location: { search: '', origin: 'http://localhost:3000', pathname: '/', href: '' },
    document: {
      documentElement: {},
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getElementById() { return noopEl(); },
    },
    addEventListener() {},
    dispatchEvent() {},
    Event: function Event(name) { this.type = name; },
    fetch: overrides.fetch || (async () => ({ ok: true, status: 200, json: async () => ({ rows: [] }) })),
    WARUNG_CONFIG: {
      APPWRITE_ENDPOINT: 'https://mock.appwrite.test/v1',
      APPWRITE_PROJECT: 'mock_project',
      DB_ID: 'mock_db',
      COL: {
        dapurs: 'dapurs',
        menus: 'menus',
        mejas: 'mejas',
        stafs: 'stafs',
        orders: 'orders',
        logs: 'logs',
        settings: 'settings',
        licenses: 'licenses',
        perpanjang_requests: 'perpanjang_requests',
        addon_requests: 'addon_requests',
      },
    },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  return ctx;
}

function loadScript(ctx, filename) {
  const code = fs.readFileSync(path.join(ROOT, filename), 'utf8');
  vm.runInNewContext(code, ctx, { filename });
}

async function testPajakDanService() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa.js');
  ctx.setKodeWarung('KM-TAX-1');
  ctx.pilihMataUangCepat('RM', '2');

  // 1. Exclusive tax + service (dine-in)
  const ex = ctx.hitungPajakDanService(100, {
    mode: 'ms',
    pajakPersen: 6,
    servicePersen: 10,
    termasukPajak: false,
    serviceHanyaDineIn: true,
    labelCustom: '',
  }, 'dine');
  assert.strictEqual(ex.pajakLabel, 'SST');
  assert.strictEqual(ex.serviceNilai, 10);
  assert.strictEqual(ex.pajakNilai, 6.6); // 6% on (100 + 10)
  assert.strictEqual(ex.totalAkhir, 116.6);

  // 2. Service dine-in only skipped for takeaway
  const tk = ctx.hitungPajakDanService(100, {
    mode: 'ms',
    pajakPersen: 6,
    servicePersen: 10,
    termasukPajak: false,
    serviceHanyaDineIn: true,
    labelCustom: '',
  }, 'takeaway');
  assert.strictEqual(tk.servicePersen, 0);
  assert.strictEqual(tk.serviceNilai, 0);
  assert.strictEqual(tk.pajakNilai, 6);
  assert.strictEqual(tk.totalAkhir, 106);

  // 3. Inclusive tax keeps totalAkhir unchanged before service, extracts tax inside
  const inc = ctx.hitungPajakDanService(106, {
    mode: 'ms',
    pajakPersen: 6,
    servicePersen: 0,
    termasukPajak: true,
    serviceHanyaDineIn: false,
    labelCustom: '',
  }, 'dine');
  assert.strictEqual(inc.totalAkhir, 106);
  assert.strictEqual(inc.pajakNilai, 6);
}

async function testHargaDiskonDanSplitProportion() {
  const ctx = makeBrowserEnv();
  ctx.Appwrite = {
    Client: class { setEndpoint() { return this; } setProject() { return this; } },
    TablesDB: class {},
    ID: { unique: () => 'unique_id' },
    Query: { equal: () => '', limit: () => '', offset: () => '', orderDesc: () => '' },
  };
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa.js');
  // Prevent boot auto-run in kasir.js by clearing kode before evaluation
  vm.runInNewContext(
    fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8').replace("if(!KODE){ location.href = 'masuk.html'; }", 'if(false){}'),
    ctx,
    { filename: 'kasir.js' }
  );

  // Menu discount 20% on 15.00 => 12.00 x 3 = 36.00
  const hd = ctx.hargaDiskon({ menu: 'Ayam Bakar', harga: 0, harga_asli: 15, diskon: 20, qty: 3 });
  assert.strictEqual(hd.hAsli, 15);
  assert.strictEqual(hd.disc, 20);
  assert.strictEqual(hd.hAkhir, 12);
  assert.strictEqual(hd.total, 36);

  // Proportional split bill rounding remainder goes cleanly to last line so sum(paidTotal) === totalAkhir
  ctx.setPajakConfig({ mode: 'ms', pajakPersen: 6, servicePersen: 10, termasukPajak: false, serviceHanyaDineIn: false }, 'KM-SPLIT-1');
  ctx.setKodeWarung('KM-SPLIT-1');
  const chosen = [
    { orig: { menu: 'Item A', harga: 10, harga_asli: 10, diskon: 0, qty: 1 }, qtyBayar: 1 },
    { orig: { menu: 'Item B', harga: 10, harga_asli: 10, diskon: 0, qty: 1 }, qtyBayar: 1 },
    { orig: { menu: 'Item C', harga: 10, harga_asli: 10, diskon: 0, qty: 1 }, qtyBayar: 1 },
  ];
  const virtualList = chosen.map((c) => ({ ...c.orig, qty: c.qtyBayar }));
  const h = ctx.hitungMeja(virtualList, 0);
  assert.strictEqual(h.totalAkhir, 34.98); // 30 + 3 service + 1.98 SST (6% of 33)

  let sisa = h.totalAkhir;
  const parts = [];
  for (let i = 0; i < chosen.length; i++) {
    const hdItem = ctx.hargaDiskon({ ...chosen[i].orig, qty: chosen[i].qtyBayar });
    let paidTotal = 0;
    if (i === chosen.length - 1) {
      paidTotal = Math.max(0, Math.round(sisa * 100) / 100);
    } else {
      const share = h.subDiskon > 0 ? (hdItem.total / h.subDiskon) : (1 / chosen.length);
      paidTotal = Math.max(0, Math.round(h.totalAkhir * share * 100) / 100);
      sisa = Math.max(0, sisa - paidTotal);
    }
    parts.push(paidTotal);
  }
  const sumParts = Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.strictEqual(sumParts, h.totalAkhir);
}

async function testUangFormatting() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa.js');
  ctx.setKodeWarung('KM-CUR-1');

  ctx.pilihMataUangCepat('Rp', '0');
  assert.strictEqual(ctx.UANG(15000), 'Rp 15,000');

  ctx.pilihMataUangCepat('RM', '2');
  assert.strictEqual(ctx.UANG(15.5), 'RM 15.50');
}

async function testApproveAddonDelta() {
  const prevFetch = global.fetch;
  const prevAdminPass = process.env.ADMIN_PASSWORD;
  const prevAppwriteKey = process.env.APPWRITE_API_KEY;
  process.env.ADMIN_PASSWORD = 'test-admin-password';
  process.env.APPWRITE_API_KEY = 'test-appwrite-key';

  const { app } = require(path.join(ROOT, 'server.js'));

  const mockLic = {
    $id: 'lic_test',
    kode_warung: 'KM-ADD-1',
    max_meja: 25,
    katalog: 0,
    aktif: true,
    sampai_tanggal: '2026-12-31',
  };
  const mockAddons = {
    from_tambahan: { $id: 'from_tambahan', kode_warung: 'KM-ADD-1', jenis_addon: 'meja', jumlah_lama: 0, jumlah_baru: 15, status: 'menunggu' },
    from_bos: { $id: 'from_bos', kode_warung: 'KM-ADD-1', jenis_addon: 'meja', jumlah_lama: 15, jumlah_baru: 30, status: 'menunggu' },
    kat: { $id: 'kat', kode_warung: 'KM-ADD-1', jenis_addon: 'katalog', jumlah_lama: 0, jumlah_baru: 1, status: 'menunggu' },
    bad_delta: { $id: 'bad_delta', kode_warung: 'KM-ADD-1', jenis_addon: 'meja', jumlah_lama: 30, jumlah_baru: 10, status: 'menunggu' },
  };

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : null;
    const mk = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
    if (u.includes('/tables/6b0f0fee0023562e1174/rows?') && method === 'GET') return mk(200, { rows: [mockLic] });
    if (u.includes('/tables/6b0f0fee0023562e1174/rows/lic_test') && method === 'PATCH') {
      Object.assign(mockLic, body.data);
      return mk(200, mockLic);
    }
    if (u.includes('/tables/6961e3e2000c1c5ba2e9/rows/') && method === 'GET') {
      const id = u.split('/').pop();
      return mockAddons[id] ? mk(200, mockAddons[id]) : mk(404, { message: 'Not found' });
    }
    if (u.includes('/tables/6961e3e2000c1c5ba2e9/rows/') && method === 'PATCH') {
      const id = u.split('/').pop();
      Object.assign(mockAddons[id], body.data);
      return mk(200, mockAddons[id]);
    }
    return mk(404, { message: 'Mock miss' });
  };

  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;

  const post = (p, body, tok) => new Promise((resolve, reject) => {
    const req = http.request(base + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }));
    });
    req.on('error', reject);
    req.write(JSON.stringify(body || {}));
    req.end();
  });

  try {
    const login = await post('/api/admin/session', { password: 'test-admin-password' });
    assert.strictEqual(login.status, 200);
    const tok = login.body.token;

    // (0 -> 15) => +15 => 25 + 15 = 40
    const r1 = await post('/api/admin/addon/approve', { rowId: 'from_tambahan' }, tok);
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.body.delta, 15);
    assert.strictEqual(mockLic.max_meja, 40);

    // (15 -> 30) => +15 => 40 + 15 = 55
    const r2 = await post('/api/admin/addon/approve', { rowId: 'from_bos' }, tok);
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.body.delta, 15);
    assert.strictEqual(mockLic.max_meja, 55);

    // katalog => katalog = 1
    const r3 = await post('/api/admin/addon/approve', { rowId: 'kat' }, tok);
    assert.strictEqual(r3.status, 200);
    assert.strictEqual(mockLic.katalog, 1);

    // delta <= 0 => rejected
    const r4 = await post('/api/admin/addon/approve', { rowId: 'bad_delta' }, tok);
    assert.strictEqual(r4.status, 400);
    assert.strictEqual(mockLic.max_meja, 55);
  } finally {
    srv.close();
    global.fetch = prevFetch;
    if (prevAdminPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPass;
    if (prevAppwriteKey === undefined) delete process.env.APPWRITE_API_KEY;
    else process.env.APPWRITE_API_KEY = prevAppwriteKey;
  }
}

async function testOfflineIdempotency() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-IDEMP-1');

  ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 1', menu: 'Kopi', qty: 1 });
  const rawQ = JSON.parse(ctx.localStorage.getItem('km_offline_q'));
  assert.strictEqual(rawQ.length, 1);
  const firstRowId = rawQ[0].rowId;
  assert.ok(firstRowId && /^[a-zA-Z0-9._-]{6,36}$/.test(firstRowId));
  assert.strictEqual(rawQ[0].order._rowId, firstRowId);

  const seenIds = [];
  // Attempt 1 fails with transient error -> row remains with exact same rowId
  const sent1 = await ctx.syncOffline(async (payload) => {
    seenIds.push(payload._rowId);
    throw new Error('network timeout');
  });
  assert.strictEqual(sent1, 0);
  assert.strictEqual(ctx.jumlahOffline(), 1);

  // Attempt 2 server says 409 already exists -> same rowId used, treated as sent and cleared from queue
  const sent2 = await ctx.syncOffline(async (payload) => {
    seenIds.push(payload._rowId);
    const err = new Error('Document with the requested ID already exists');
    err.code = 409;
    throw err;
  });
  assert.strictEqual(sent2, 1);
  assert.strictEqual(ctx.jumlahOffline(), 0);
  assert.deepStrictEqual(seenIds, [firstRowId, firstRowId]);
}

async function testTimezoneBoundary() {
  const { formatYmdInTz, normalizeTimezone } = require(path.join(ROOT, 'server.js'));
  const instant = new Date('2026-12-14T16:30:00Z');
  assert.strictEqual(formatYmdInTz(instant, 'Asia/Jakarta'), '2026-12-14');
  assert.strictEqual(formatYmdInTz(instant, 'Asia/Kuala_Lumpur'), '2026-12-15');
  assert.strictEqual(normalizeTimezone('Asia/Singapura'), 'Asia/Singapore');
  assert.strictEqual(formatYmdInTz(instant, 'Asia/Singapura'), '2026-12-15');
}

function setupAppwriteCtx(overrides = {}) {
  const createdRows = [];
  const updatedRows = [];
  const deletedRows = [];
  const tablesData = overrides.tablesData || {};
  const ctx = makeBrowserEnv(overrides);
  ctx.alert = overrides.alert || (() => {});
  ctx.confirm = overrides.confirm || (() => true);
  ctx.Appwrite = {
    Client: class { setEndpoint() { return this; } setProject() { return this; } subscribe() { return () => {}; } },
    TablesDB: class {
      async listRows(_db, col) {
        return { rows: (tablesData[col] || []).map((x) => ({ ...x })) };
      }
      async getRow(_db, col, rowId) {
        const found = (tablesData[col] || []).find((r) => r.$id === rowId);
        if (!found) {
          const err = new Error('Row not found');
          err.code = 404;
          throw err;
        }
        return { ...found };
      }
      async createRow(_db, col, rowId, data) {
        const row = { $id: rowId, $createdAt: new Date().toISOString(), ...data };
        createdRows.push({ col, rowId, data: row });
        if (!tablesData[col]) tablesData[col] = [];
        tablesData[col].push(row);
        return row;
      }
      async updateRow(_db, col, rowId, data) {
        updatedRows.push({ col, rowId, data: { ...data } });
        if (tablesData[col]) {
          const idx = tablesData[col].findIndex((r) => r.$id === rowId);
          if (idx >= 0) Object.assign(tablesData[col][idx], data);
        }
        return { $id: rowId, ...data };
      }
      async deleteRow(_db, col, rowId) {
        deletedRows.push({ col, rowId });
        if (tablesData[col]) tablesData[col] = tablesData[col].filter((r) => r.$id !== rowId);
        return {};
      }
    },
    ID: { unique: () => 'uid_' + Math.random().toString(36).slice(2, 10) },
    Query: {
      equal: (k, v) => ['eq', k, v],
      limit: (n) => ['limit', n],
      offset: (n) => ['offset', n],
      orderDesc: (k) => ['desc', k],
      greaterThanEqual: (k, v) => ['gte', k, v],
    },
  };
  return { ctx, createdRows, updatedRows, deletedRows, tablesData };
}

function loadBootedModule(ctx, filename) {
  const code = fs.readFileSync(path.join(ROOT, filename), 'utf8')
    .replace("if(!KODE){ location.href = 'masuk.html'; }", 'if(false){}');
  vm.runInNewContext(code, ctx, { filename });
}

async function testNotaIndukDanSplitMetaG() {
  // 1. Meta whitelist 'g' + legacy fallback
  const { ctx, createdRows, tablesData } = setupAppwriteCtx({
    tablesData: {
      dapurs: [{ $id: 'd1', nama: 'Dapur Utama' }],
      menus: [
        { $id: 'm1', nama: 'Nasi Goreng', harga: 15, modal: 7, dapur: 'Dapur Utama', stok: 50, diskon: 0 },
        { $id: 'm2', nama: 'Es Teh', harga: 5, modal: 1, dapur: 'Dapur Utama', stok: 50, diskon: 0 },
        { $id: 'm3', nama: 'Kerupuk', harga: 2, modal: 1, dapur: 'Dapur Utama', stok: 50, diskon: 0 },
      ],
      mejas: [{ $id: 'mj1', nama: 'Meja 1' }],
      stafs: [{ $id: 's1', nama: 'Budi', peran: 'Pelayan', pin: '1111' }, { $id: 's2', nama: 'Ani', peran: 'Kasir', pin: '2222' }],
      orders: [],
    },
  });
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-NOTA-1');

  const metaJson = ctx.buildOrderMeta({ c: 'pedas', v: 'Jumbo', tip: 'dine', src: 'pos', g: 'N-ABC-123' });
  const parsed = ctx.parseOrderMeta(metaJson);
  assert.strictEqual(parsed.g, 'N-ABC-123');
  assert.strictEqual(parsed.c, 'pedas');
  assert.strictEqual(parsed.v, 'Jumbo');
  const legacyParsed = ctx.parseOrderMeta('catatan lama tanpa json');
  assert.strictEqual(legacyParsed.g || '', '');
  assert.strictEqual(legacyParsed.c, 'catatan lama tanpa json');

  // 2. pelayan.js kirimOrder emits 1 shared group ID for all items in the same cart batch
  loadBootedModule(ctx, 'pelayan.js');
  await ctx.loadAll();
  vm.runInContext(`
    stafPelayanDipilih = 'Budi';
    mejaPilih = 'Meja 1';
    keranjang = [
      { nama: 'Nasi Goreng', harga: 15, hAsli: 15, diskon: 0, qty: 2, catatan: 'pedas', varian: '', _rowId: 'r_ng' },
      { nama: 'Es Teh', harga: 5, hAsli: 5, diskon: 0, qty: 1, catatan: '', varian: 'Manis', _rowId: 'r_et' },
      { nama: 'Kerupuk', harga: 2, hAsli: 2, diskon: 0, qty: 3, catatan: '', varian: '', _rowId: 'r_kr' },
    ];
  `, ctx);
  await ctx.kirimOrder();
  const orderCreates = createdRows.filter((r) => r.col === 'orders');
  assert.strictEqual(orderCreates.length, 3);
  const groupIds = orderCreates.map((r) => ctx.parseOrderMeta(r.data.items).g);
  assert.ok(groupIds[0] && groupIds[0].startsWith('N-'));
  assert.strictEqual(groupIds[1], groupIds[0]);
  assert.strictEqual(groupIds[2], groupIds[0]);

  // 3. kasir.js partial split bill copies meta.g onto new split order row and keeps legacy orders safe
  tablesData.orders.push({
    $id: 'legacy_1',
    kedai: 'KM-NOTA-1',
    meja: 'Meja 2',
    menu: 'Es Teh',
    qty: 1,
    status: 'baru',
    harga: '5',
    total: '5',
    pelayan: 'Budi',
    items: '',
    $createdAt: new Date().toISOString(),
  });
  const kasirWrap = setupAppwriteCtx({ tablesData });
  loadScript(kasirWrap.ctx, 'license.js');
  loadScript(kasirWrap.ctx, 'bahasa.js');
  loadScript(kasirWrap.ctx, 'offline.js');
  kasirWrap.ctx.setKodeWarung('KM-NOTA-1');
  kasirWrap.ctx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, 'KM-NOTA-1');
  loadBootedModule(kasirWrap.ctx, 'kasir.js');
  await kasirWrap.ctx.loadAll();

  // Verify legacy order without meta.g has grup === '' and renders without error
  const legacyOrder = vm.runInContext(`db.orders.find(o => o.id === 'legacy_1')`, kasirWrap.ctx);
  assert.strictEqual(legacyOrder.grup, '');
  kasirWrap.ctx.renderKasir();

  // Mock split UI selection for 1x of Nasi Goreng (qty 2 -> split 1, leave 1)
  kasirWrap.ctx.document.querySelectorAll = (sel) => {
    if (sel === '.split-chk') return [{ checked: true, getAttribute: () => 'r_ng' }];
    return [];
  };
  kasirWrap.ctx.document.querySelector = (sel) => {
    if (sel === '.split-qty[data-id="r_ng"]') return { value: '1' };
    return null;
  };
  kasirWrap.ctx.document.getElementById = (id) => {
    const base = {
      innerText: '', innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
      style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
    };
    if (id === 'splitBayarInp') base.value = '20';
    return base;
  };
  vm.runInContext(`_splitMeja = 'Meja 1'; bayarDipilih = 'Tunai'; stafKasirDipilih = 'Ani';`, kasirWrap.ctx);
  await kasirWrap.ctx.prosesSplitBill();

  const splitCreate = kasirWrap.createdRows.find((r) => r.col === 'orders');
  assert.ok(splitCreate, 'Split bill should create a new order row for partial qty');
  assert.strictEqual(splitCreate.data.status, 'selesai');
  assert.strictEqual(splitCreate.data.qty, 1);
  assert.strictEqual(kasirWrap.ctx.parseOrderMeta(splitCreate.data.items).g, groupIds[0]);
}

async function testAuditLogHematDanLockSelesaiDanArsip() {
  const oldDateIso = new Date(Date.now() - 50 * 86400000).toISOString();
  const oldYm = oldDateIso.slice(0, 7);
  const sharedTables = {
    dapurs: [{ $id: 'd1', nama: 'Dapur 1' }],
    menus: [{ $id: 'm1', nama: 'Bakso', harga: 20, modal: 10, dapur: 'Dapur 1', stok: 50, diskon: 0 }],
    mejas: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }],
    stafs: [{ $id: 's1', nama: 'Kasir 1', peran: 'Kasir', pin: '1234' }],
    orders: [
      { $id: 'ord_lunas', kedai: 'KM-AUD-1', meja: 'Meja 1', menu: 'Bakso', qty: 1, status: 'baru', harga: '20', total: '20', pelayan: 'Budi', $createdAt: new Date().toISOString() },
      { $id: 'ord_split', kedai: 'KM-AUD-1', meja: 'Meja 2', menu: 'Bakso', qty: 2, status: 'baru', harga: '20', total: '40', pelayan: 'Budi', $createdAt: new Date().toISOString() },
      { $id: 'ord_bos', kedai: 'KM-AUD-1', meja: 'Meja 3', menu: 'Bakso', qty: 1, status: 'baru', harga: '20', total: '20', pelayan: 'Budi', $createdAt: new Date().toISOString() },
      { $id: 'ord_locked', kedai: 'KM-AUD-1', meja: 'Meja 4', menu: 'Bakso', qty: 1, status: 'selesai', harga: '20', total: '20', pelayan: 'Budi', kasir: 'Kasir 1', bayar: 'Tunai', $createdAt: new Date().toISOString() },
      { $id: 'ord_old_1', kedai: 'KM-AUD-1', meja: 'Meja 5', menu: 'Bakso', qty: 2, status: 'selesai', harga: '20', total: '40', pelayan: 'Budi', kasir: 'Kasir 1', bayar: 'QRIS', $createdAt: oldDateIso },
    ],
  };

  // 1. Mode Hemat ON: payment logs (LUNAS_MEJA, SPLIT_BILL, TUTUP_SHIFT, SELESAI_BOS) MUST still write
  const kasirWrap = setupAppwriteCtx({ tablesData: sharedTables });
  loadScript(kasirWrap.ctx, 'license.js');
  loadScript(kasirWrap.ctx, 'bahasa.js');
  loadScript(kasirWrap.ctx, 'offline.js');
  kasirWrap.ctx.setKodeWarung('KM-AUD-1');
  kasirWrap.ctx.setHematWritesConfig(true, 'KM-AUD-1');
  kasirWrap.ctx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, 'KM-AUD-1');
  kasirWrap.ctx.simpanSettingServer = async () => true;
  loadBootedModule(kasirWrap.ctx, 'kasir.js');
  await kasirWrap.ctx.loadAll();

  vm.runInContext(`stafKasirDipilih = 'Kasir 1'; bayarDipilih = 'Tunai'; kasirState['Meja 1'] = { diskon: 0, bayar: 50 };`, kasirWrap.ctx);
  await kasirWrap.ctx.selesaiMeja('Meja 1', 0);

  kasirWrap.ctx.document.querySelectorAll = (sel) => (sel === '.split-chk' ? [{ checked: true, getAttribute: () => 'ord_split' }] : []);
  kasirWrap.ctx.document.querySelector = (sel) => (sel === '.split-qty[data-id="ord_split"]' ? { value: '1' } : null);
  kasirWrap.ctx.document.getElementById = () => ({
    innerText: '', innerHTML: '', textContent: '', value: '50', checked: false, disabled: false,
    style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
  });
  vm.runInContext(`_splitMeja = 'Meja 2';`, kasirWrap.ctx);
  await kasirWrap.ctx.prosesSplitBill();
  await kasirWrap.ctx.simpanShiftKasir();

  const kasirLogs = kasirWrap.createdRows.filter((r) => r.col === 'logs').map((r) => r.data.aksi);
  assert.ok(kasirLogs.includes('LUNAS_MEJA'), 'LUNAS_MEJA log must be written even when Mode Hemat ON');
  assert.ok(kasirLogs.includes('SPLIT_BILL'), 'SPLIT_BILL log must be written even when Mode Hemat ON');
  assert.ok(kasirLogs.includes('TUTUP_SHIFT'), 'TUTUP_SHIFT log must be written even when Mode Hemat ON');

  // Lock selesai check in kasir.js
  await assert.rejects(() => kasirWrap.ctx.updDoc('orders', 'ord_locked', { status: 'baru' }), /terkunci/i);
  await assert.rejects(() => kasirWrap.ctx.updDocAman('orders', 'ord_locked', { status: 'batal' }), /terkunci/i);
  assert.strictEqual(kasirWrap.updatedRows.some((u) => u.rowId === 'ord_locked'), false);

  // Lock selesai check in pelayan.js & dapur.js
  for (const mod of ['pelayan.js', 'dapur.js']) {
    const w = setupAppwriteCtx({ tablesData: { ...sharedTables } });
    loadScript(w.ctx, 'license.js');
    loadScript(w.ctx, 'bahasa.js');
    loadScript(w.ctx, 'offline.js');
    w.ctx.setKodeWarung('KM-AUD-1');
    loadBootedModule(w.ctx, mod);
    await w.ctx.loadAll();
    await assert.rejects(() => w.ctx.updDoc('orders', 'ord_locked', { status: 'baru' }), /terkunci/i);
    await assert.rejects(() => w.ctx.updDocAman('orders', 'ord_locked', { status: 'masak' }), /terkunci/i);
    assert.strictEqual(w.updatedRows.length, 0);
  }

  // 2. bos.js: SELESAI_BOS audit log under Mode Hemat ON + lock selesai + archive >45 days preserves total omset
  const bosWrap = setupAppwriteCtx({ tablesData: sharedTables });
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung('KM-AUD-1');
  bosWrap.ctx.setHematWritesConfig(true, 'KM-AUD-1');
  let serverRekap = { '2025-01': { omset: 100, modal: 40, order: 4, porsi: 5, tunai: 100, qris: 0, transfer: 0 } };
  bosWrap.ctx.bacaSettingServer = async (key) => (key === 'rekap_bulanan' ? JSON.parse(JSON.stringify(serverRekap)) : null);
  bosWrap.ctx.simpanSettingServer = async (key, val) => {
    if (key === 'rekap_bulanan') serverRekap = JSON.parse(JSON.stringify(val));
    return true;
  };
  loadBootedModule(bosWrap.ctx, 'bos.js');
  await bosWrap.ctx.syncRekapBulanan();
  await bosWrap.ctx.loadAll();

  await bosWrap.ctx.selesaiBos('ord_bos');
  assert.ok(bosWrap.createdRows.some((r) => r.col === 'logs' && r.data.aksi === 'SELESAI_BOS'));

  // Trying to revert completed order fails & never hits updateRow
  await assert.rejects(() => bosWrap.ctx.updDoc('orders', 'ord_locked', { status: 'baru' }), /terkunci/i);
  const updLockedCount = bosWrap.updatedRows.filter((u) => u.rowId === 'ord_locked').length;
  assert.strictEqual(updLockedCount, 0);
  await bosWrap.ctx.batalBos('ord_locked');
  assert.strictEqual(bosWrap.updatedRows.filter((u) => u.rowId === 'ord_locked').length, 0);

  // Archive >45 days: total omset before == total omset after
  const totalBefore = Math.round(
    (vm.runInContext(`db.orders.filter(o => o.status === 'selesai').reduce((a, o) => a + (Number(o.total) || 0), 0)`, bosWrap.ctx)
      + serverRekap['2025-01'].omset) * 100
  ) / 100;
  await bosWrap.ctx.arsipRekap45Hari();
  assert.ok(bosWrap.deletedRows.some((d) => d.rowId === 'ord_old_1'), 'Old >45d order must be deleted after saving rekap');
  assert.ok(serverRekap[oldYm] && serverRekap[oldYm].omset >= 40, 'Archived month omset must be stored in rekap_bulanan');
  assert.strictEqual(serverRekap['2025-01'].omset, 100, 'Existing archived months must be preserved');
  const totalAfter = Math.round(
    (vm.runInContext(`db.orders.filter(o => o.status === 'selesai').reduce((a, o) => a + (Number(o.total) || 0), 0)`, bosWrap.ctx)
      + Object.values(serverRekap).reduce((a, r) => a + (Number(r.omset) || 0), 0)) * 100
  ) / 100;
  assert.strictEqual(totalAfter, totalBefore, 'Total omset before and after archiving must match exactly');
  assert.ok(bosWrap.createdRows.some((r) => r.col === 'logs' && r.data.aksi === 'ARSIP_REKAP_45'));
}

async function testCsvExportKonsistensi() {
  const tablesData = {
    dapurs: [{ $id: 'd1', nama: 'Dapur' }],
    menus: [
      { $id: 'm1', nama: 'Nasi Lemak', harga: 12, modal: 5, dapur: 'Dapur', stok: 50, diskon: 0 },
      { $id: 'm2', nama: 'Kopi O', harga: 4, modal: 1, dapur: 'Dapur', stok: 50, diskon: 10 },
    ],
    mejas: [{ $id: 'mj1', nama: 'Meja 1' }],
    stafs: [{ $id: 's1', nama: 'Ani', peran: 'Kasir', pin: '1234' }],
    orders: [
      {
        $id: 'o1', kedai: 'KM-CSV-1', meja: 'Meja 1', menu: 'Nasi Lemak', qty: 2, status: 'selesai',
        harga: '12', total: '24', diskon: 0, bayar: 'Tunai', kasir: 'Ani', pelayan: 'Budi',
        items: JSON.stringify({ c: '=SUM(A1)', v: 'Pedas', tip: 'dine', g: 'N-1' }),
        // 2026-12-14 16:30 UTC -> 2026-12-14 23:30 WIB (Jakarta), 2026-12-15 00:30 MYT (Kuala Lumpur)
        $createdAt: '2026-12-14T16:30:00Z',
      },
      {
        $id: 'o2', kedai: 'KM-CSV-1', meja: 'Meja 2', menu: 'Kopi O', qty: 1, status: 'selesai',
        harga: '3.6', total: '3.6', diskon: 10, bayar: 'QRIS', kasir: 'Ani', pelayan: 'Budi',
        items: '',
        $createdAt: '2026-12-14T08:00:00Z',
      },
      {
        $id: 'o3', kedai: 'KM-CSV-1', meja: 'Meja 3', menu: 'Kopi O', qty: 1, status: 'batal',
        harga: '4', total: '4', diskon: 0, bayar: '', kasir: '', pelayan: 'Budi',
        items: '',
        $createdAt: '2026-12-14T09:00:00Z',
      },
    ],
  };

  const { ctx } = setupAppwriteCtx({ tablesData });
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-CSV-1');
  ctx.setTimezoneWarung('Asia/Jakarta', 'KM-CSV-1');
  loadBootedModule(ctx, 'bos.js');
  await ctx.loadAll();

  // Dashboard omset for 2026-12-14 in Asia/Jakarta includes both o1 & o2 (27.6) and excludes batal (o3)
  vm.runInContext(`tanggalDipilih = '2026-12-14'; rekapBulananMap = { '2026-12': { omset: 100, modal: 40, order: 5, porsi: 6, tunai: 60, qris: 40, transfer: 0 } };`, ctx);
  ctx.hitungOmset();
  const dashOmset = vm.runInContext(`laporanTerakhir.omset`, ctx);
  assert.strictEqual(dashOmset, 27.6);

  const harian = ctx.buildCsvLaporan({ mode: 'harian', tanggal: '2026-12-14' });
  assert.strictEqual(harian.filename, 'KM-CSV-1_2026-12-14.csv');
  assert.strictEqual(harian.totalOmset, dashOmset);
  assert.strictEqual(harian.rowCount, 2);
  const lines = harian.csv.split('\r\n');
  assert.strictEqual(lines[0], 'tanggal,meja,menu,qty,harga,total,diskon,bayar,kasir,pelayan,status,varian,catatan');
  // Formula-injection prefix sanitized on catatan
  assert.ok(lines.some((ln) => ln.includes("'=SUM(A1)")));
  // Sum of CSV 'total' column matches dashboard omset
  const csvSumHarian = Math.round(lines.slice(1).reduce((a, ln) => a + Number(ln.split(',')[5]), 0) * 100) / 100;
  assert.strictEqual(csvSumHarian, dashOmset);

  // Switch timezone to Asia/Kuala_Lumpur -> o1 moves to 2026-12-15!
  ctx.setTimezoneWarung('Asia/Kuala_Lumpur', 'KM-CSV-1');
  const myt14 = ctx.buildCsvLaporan({ mode: 'harian', tanggal: '2026-12-14' });
  assert.strictEqual(myt14.rowCount, 1);
  assert.strictEqual(myt14.totalOmset, 3.6);
  const myt15 = ctx.buildCsvLaporan({ mode: 'harian', tanggal: '2026-12-15' });
  assert.strictEqual(myt15.rowCount, 1);
  assert.strictEqual(myt15.totalOmset, 24);

  // Monthly CSV includes both live 2026-12 orders (27.6) AND archived rekap_bulanan (100) => 127.6
  const bulanan = ctx.buildCsvLaporan({ mode: 'bulanan', bulan: '2026-12' });
  assert.strictEqual(bulanan.filename, 'KM-CSV-1_2026-12.csv');
  assert.strictEqual(bulanan.totalOmset, 127.6);
  const rentang = ctx.buildCsvLaporan({ mode: 'rentang', dari: '2026-12-14', sampai: '2026-12-15' });
  assert.strictEqual(rentang.filename, 'KM-CSV-1_2026-12-14_sd_2026-12-15.csv');
  assert.strictEqual(rentang.totalOmset, 27.6);
}

async function testSyncKonflikBackoffDanMutex() {
  const t1 = '2026-12-14T10:00:00.000Z';
  const t2 = '2026-12-14T10:05:00.000Z';
  const sharedOrders = [
    { $id: 'ord_back', kedai: 'KM-SYNC-1', meja: 'Meja 1', menu: 'Kopi', qty: 1, status: 'siap', harga: '10', total: '10', pelayan: 'Budi', $createdAt: t1, $updatedAt: t2 },
    { $id: 'ord_fwd', kedai: 'KM-SYNC-1', meja: 'Meja 2', menu: 'Teh', qty: 1, status: 'baru', harga: '8', total: '8', pelayan: 'Budi', $createdAt: t1, $updatedAt: t2 },
    { $id: 'ord_edit', kedai: 'KM-SYNC-1', meja: 'Meja 3', menu: 'Roti', qty: 2, status: 'baru', harga: '5', total: '10', pelayan: 'Budi', $createdAt: t1, $updatedAt: t2 },
  ];

  // Device B had loaded orders at T1 (older than server T2) while offline
  let onlineFlag = false;
  const wrap = setupAppwriteCtx({
    navigator: { get onLine() { return onlineFlag; } },
    tablesData: {
      dapurs: [{ $id: 'd1', nama: 'Dapur' }],
      menus: [{ $id: 'm1', nama: 'Kopi', harga: 10, modal: 4, dapur: 'Dapur', stok: 50, diskon: 0 }],
      mejas: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }, { $id: 'mj3', nama: 'Meja 3' }],
      stafs: [{ $id: 's1', nama: 'Budi', peran: 'Pelayan', pin: '1111' }, { $id: 's2', nama: 'Ani', peran: 'Kasir', pin: '2222' }],
      orders: sharedOrders,
      logs: [],
    },
  });
  loadScript(wrap.ctx, 'license.js');
  loadScript(wrap.ctx, 'bahasa.js');
  loadScript(wrap.ctx, 'offline.js');
  wrap.ctx.setKodeWarung('KM-SYNC-1');
  loadBootedModule(wrap.ctx, 'kasir.js');

  // Seed Device B's local stale snapshot at T1
  vm.runInContext(`
    db.orders = [
      { id: 'ord_back', meja: 'Meja 1', menu: 'Kopi', qty: 1, status: 'baru', created: '${t1}', updatedAt: '${t1}', harga: 10, total: 10 },
      { id: 'ord_fwd', meja: 'Meja 2', menu: 'Teh', qty: 1, status: 'baru', created: '${t1}', updatedAt: '${t1}', harga: 8, total: 8 },
      { id: 'ord_edit', meja: 'Meja 3', menu: 'Roti', qty: 2, status: 'baru', created: '${t1}', updatedAt: '${t1}', harga: 5, total: 10 },
    ];
  `, wrap.ctx);

  // Offline Device B queues:
  // 1) backward status 'baru'->'masak' on ord_back (server is already 'siap' @ T2) -> KONFLIK, skip!
  // 2) valid forward status 'baru'->'masak' on ord_fwd (server is 'baru' @ T2) -> applied!
  // 3) non-status field change { meja: 'Meja 9' } on ord_edit (server is @ T2) -> KONFLIK, skip!
  await wrap.ctx.updDocAman('orders', 'ord_back', { status: 'masak' });
  await wrap.ctx.updDocAman('orders', 'ord_fwd', { status: 'masak' });
  await wrap.ctx.updDocAman('orders', 'ord_edit', { meja: 'Meja 9' });
  assert.strictEqual(wrap.ctx.jumlahOffline(), 3);

  // Also test unknown item stays in queue untouched
  wrap.ctx.simpanOrderOffline({ _type: 'unknown_op', foo: 'bar' });
  assert.strictEqual(wrap.ctx.jumlahOffline(), 4);

  // Come back online and sync
  onlineFlag = true;
  await wrap.ctx.syncOfflineKasir();

  // Server ord_back stays 'siap', ord_edit stays 'Meja 3', ord_fwd advances to 'masak'
  assert.strictEqual(wrap.tablesData.orders.find((o) => o.$id === 'ord_back').status, 'siap');
  assert.strictEqual(wrap.tablesData.orders.find((o) => o.$id === 'ord_edit').meja, 'Meja 3');
  assert.strictEqual(wrap.tablesData.orders.find((o) => o.$id === 'ord_fwd').status, 'masak');

  // Conflicts must be logged in logs table with aksi === 'KONFLIK'
  const konflikLogs = wrap.createdRows.filter((r) => r.col === 'logs' && r.data.aksi === 'KONFLIK');
  assert.strictEqual(konflikLogs.length, 2);

  // Unknown item was NOT silently deleted (still in queue!)
  assert.strictEqual(wrap.ctx.jumlahOffline(), 1);
  const qAfter = JSON.parse(wrap.ctx.localStorage.getItem('km_offline_q'));
  assert.strictEqual(qAfter[0].order._type, 'unknown_op');

  // 2. Verify exponential backoff schedule (1s->2s->4s->8s->16s, max 5), respectBackoff deferral, and mutex
  const boCtx = makeBrowserEnv();
  loadScript(boCtx, 'license.js');
  loadScript(boCtx, 'offline.js');
  boCtx.setKodeWarung('KM-BO-1');
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map((n) => boCtx.getOfflineBackoffDelay(n)), [1000, 2000, 4000, 8000, 16000, null]);

  boCtx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 1', menu: 'Air', qty: 1 });
  let attempts = 0;
  // First attempt fails -> retries becomes 1, nextRetryAt ~ +1000ms
  const r1 = await boCtx.syncOffline(async () => { attempts++; throw new Error('offline'); });
  assert.strictEqual(r1, 0);
  assert.strictEqual(attempts, 1);
  assert.strictEqual(boCtx.jumlahOffline(), 1);
  const q1 = JSON.parse(boCtx.localStorage.getItem('km_offline_q'));
  assert.strictEqual(q1[0].retries, 1);
  assert.strictEqual(q1[0].backoffMs, 1000);

  // Calling with respectBackoff immediately defers without invoking kirimFn
  const r2 = await boCtx.syncOffline(async () => { attempts++; return true; }, { respectBackoff: true });
  assert.strictEqual(r2, 0);
  assert.strictEqual(attempts, 1);
  assert.strictEqual(boCtx.jumlahOffline(), 1);

  // Mutex test: concurrent second syncOffline while first is in-flight returns 0 and doesn't clobber newly added items
  let releaseFirst;
  const gate = new Promise((res) => { releaseFirst = res; });
  const p1 = boCtx.syncOffline(async () => { await gate; return true; });
  const p2 = await boCtx.syncOffline(async () => true); // blocked by mutex
  assert.strictEqual(p2, 0);
  boCtx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 2', menu: 'Sate', qty: 1 });
  releaseFirst();
  const resP1 = await p1;
  assert.strictEqual(resP1, 1);
  assert.strictEqual(boCtx.jumlahOffline(), 1); // Newly added Meja 2 preserved!
}

async function testKeamananRateLimitBackupDanRestore() {
  const prevFetch = global.fetch;
  const prevAdminPass = process.env.ADMIN_PASSWORD;
  const prevAppwriteKey = process.env.APPWRITE_API_KEY;
  process.env.ADMIN_PASSWORD = 'secure-admin-pass-3';
  process.env.APPWRITE_API_KEY = 'test-appwrite-key-3';

  const srvMod = require(path.join(ROOT, 'server.js'));
  const { app, runBackup, restoreFromBackupFile, pruneOldBackups, resetAdminLoginRateLimit, BACKUP_TABLES } = srvMod;
  resetAdminLoginRateLimit();

  const tmpBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'warungku-bak-'));
  const sourceTables = {
    orders: [{ $id: 'o1', kedai: 'W1', meja: 'Meja 1', menu: 'Kopi', qty: 1, status: 'selesai' }],
    menus: [{ $id: 'm1', kedai: 'W1', nama: 'Kopi', harga: 10 }],
    mejas: [{ $id: 'mj1', kedai: 'W1', nama: 'Meja 1' }],
    stafs: [{ $id: 's1', kedai: 'W1', nama: 'Budi', peran: 'Pelayan', pin: '1111' }],
    dapurs: [{ $id: 'd1', kedai: 'W1', nama: 'Dapur' }],
    logs: [{ $id: 'l1', kedai: 'W1', aksi: 'LUNAS_MEJA', detail: 'ok', oleh: 'KASIR' }],
    settings: [{ $id: 'st1', key: 'rekap_bulanan_W1', value: '{"2026-12":{"omset":500}}' }],
    licenses: [{ $id: 'lic1', kode_warung: 'W1', aktif: true, sampai_tanggal: '2027-01-01' }],
    addon_requests: [{ $id: 'ad1', kode_warung: 'W1', jenis_addon: 'meja', jumlah_lama: 15, jumlah_baru: 20, status: 'disetujui' }],
    perpanjang_requests: [{ $id: 'pp1', kode_warung: 'W1', paket: '30 Hari', tambah_hari: 30, status: 'disetujui' }],
  };
  const tableIdToName = Object.fromEntries(Object.entries(BACKUP_TABLES).map(([k, v]) => [v, k]));
  const stagedInserts = {};
  Object.keys(BACKUP_TABLES).forEach((k) => { stagedInserts[k] = []; });

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    const mk = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

    // Source read
    const readMatch = u.match(/\/tablesdb\/6b0eb769002eaf3037c2\/tables\/([^/]+)\/rows/);
    if (readMatch && method === 'GET') {
      const tName = tableIdToName[readMatch[1]];
      return mk(200, { rows: tName ? (sourceTables[tName] || []) : [] });
    }
    // Staging write
    const stageMatch = u.match(/\/tablesdb\/staging_db_drill\/tables\/([^/]+)\/rows/);
    if (stageMatch && method === 'POST') {
      const tName = tableIdToName[stageMatch[1]];
      const body = opts.body ? JSON.parse(opts.body) : {};
      if (tName) stagedInserts[tName].push({ rowId: body.rowId, data: body.data });
      return mk(201, { $id: body.rowId, ...body.data });
    }
    return mk(404, { message: 'Not mocked: ' + u });
  };

  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;

  const reqHttp = (p, method = 'GET', body = null, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request(base + p, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: buf }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });

  try {
    // 1. Run backup to private dir (10 tables) + verify retention pruning + verify restore to staging
    const bak = await runBackup({ backupDir: tmpBackupDir });
    assert.strictEqual(bak.ok, true);
    assert.strictEqual(bak.totalRows, 10);
    assert.ok(fs.existsSync(bak.filePath));
    const parsedBak = JSON.parse(fs.readFileSync(bak.filePath, 'utf8'));
    assert.deepStrictEqual(Object.keys(parsedBak.tables).sort(), Object.keys(BACKUP_TABLES).sort());

    // Simulate >7 day old backup file -> pruneOldBackups removes it, keeps fresh one
    const oldBakPath = path.join(tmpBackupDir, 'backup-2020-01-01T00-00-00-000Z.json');
    fs.writeFileSync(oldBakPath, '{}', 'utf8');
    const oldTime = new Date(Date.now() - 8 * 86400000);
    fs.utimesSync(oldBakPath, oldTime, oldTime);
    const pruned = pruneOldBackups(tmpBackupDir, 7);
    assert.strictEqual(pruned, 1);
    assert.strictEqual(fs.existsSync(oldBakPath), false);
    assert.strictEqual(fs.existsSync(bak.filePath), true);

    // Restore drill to staging -> exact row counts match source
    const restored = await restoreFromBackupFile(bak.filePath, {
      targetDbId: 'staging_db_drill',
      allowedBaseDir: tmpBackupDir,
    });
    assert.strictEqual(restored.ok, true);
    assert.strictEqual(restored.totalRestored, 10);
    for (const k of Object.keys(BACKUP_TABLES)) {
      assert.strictEqual(restored.counts[k], sourceTables[k].length);
      assert.strictEqual(stagedInserts[k].length, sourceTables[k].length);
    }

    // 2. Security headers & /api/health reports lastBackupAt
    const health = await reqHttp('/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(health.headers['x-frame-options'], 'SAMEORIGIN');
    assert.strictEqual(health.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    const healthJson = JSON.parse(health.raw);
    assert.strictEqual(healthJson.backup.ok, true);
    assert.strictEqual(healthJson.backup.lastBackupAt, bak.lastBackupAt);
    assert.ok(healthJson.version);

    // 3. Private backup path blocked via HTTP (404)
    const priv1 = await reqHttp('/private_backups/' + bak.filename);
    assert.strictEqual(priv1.status, 404);
    const priv2 = await reqHttp('/private_backups/latest_status.json');
    assert.strictEqual(priv2.status, 404);

    // 4. Rate limit: 5 wrong attempts -> 401, 6th attempt -> 429 throttled
    for (let i = 1; i <= 5; i++) {
      const bad = await reqHttp('/api/admin/session', 'POST', { password: 'wrong-' + i });
      assert.strictEqual(bad.status, 401);
    }
    const sixth = await reqHttp('/api/admin/login', 'POST', { password: 'wrong-6' });
    assert.strictEqual(sixth.status, 429);
    assert.strictEqual(JSON.parse(sixth.raw).throttled, true);
  } finally {
    resetAdminLoginRateLimit();
    srv.close();
    fs.rmSync(tmpBackupDir, { recursive: true, force: true });
    global.fetch = prevFetch;
    if (prevAdminPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPass;
    if (prevAppwriteKey === undefined) delete process.env.APPWRITE_API_KEY;
    else process.env.APPWRITE_API_KEY = prevAppwriteKey;
  }
}

async function testDashboardMultiWarungReadOnly() {
  const prevFetch = global.fetch;
  const prevAdminPass = process.env.ADMIN_PASSWORD;
  const prevAppwriteKey = process.env.APPWRITE_API_KEY;
  process.env.ADMIN_PASSWORD = 'admin-multi-pass';
  process.env.APPWRITE_API_KEY = 'appwrite-multi-key';

  const { app, resetAdminLoginRateLimit } = require(path.join(ROOT, 'server.js'));
  resetAdminLoginRateLimit();

  let writeCount = 0;
  const mockLicenses = [
    { $id: 'l1', kode_warung: 'WAR-A', nama_warung: 'Warung A', aktif: true, sampai_tanggal: '2027-12-31' },
    { $id: 'l2', kode_warung: 'WAR-B', nama_warung: 'Warung B', aktif: true, sampai_tanggal: '2027-12-31' },
    { $id: 'l3', kode_warung: 'WAR-NONE', nama_warung: 'Warung Baru', aktif: false, sampai_tanggal: '2026-01-01' },
  ];
  const mockSettings = [
    { $id: 's1', key: 'rekap_bulanan_WAR-A', value: JSON.stringify({ '2026-12': { omset: 1500.5, order: 20 }, '2026-11': { omset: 900, order: 12 } }) },
    { $id: 's2', key: 'rekap_bulanan_WAR-B', value: JSON.stringify({ '2026-12': { omset: 2500.25, order: 35 }, '2026-11': { omset: 1100.75, order: 15 } }) },
    { $id: 's3', key: 'tz_WAR-A', value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
  ];

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    if (method !== 'GET') writeCount++;
    const mk = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
    if (u.includes('/tables/6b0f0fee0023562e1174/rows') && method === 'GET') return mk(200, { rows: mockLicenses });
    if (u.includes('/tables/6b1bd5ff003c6d5a0b83/rows') && method === 'GET') return mk(200, { rows: mockSettings });
    return mk(404, { message: 'Unexpected request: ' + method + ' ' + u });
  };

  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;

  const reqJson = (p, method = 'GET', body = null, tok = '') => new Promise((resolve, reject) => {
    const req = http.request(base + p, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(tok ? { Authorization: 'Bearer ' + tok } : {}),
      },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });

  try {
    // 1. Without admin session -> rejected 401
    const unauth = await reqJson('/api/admin/multi-warung/omset?bulan=2026-12', 'GET');
    assert.strictEqual(unauth.status, 401);

    // 2. With valid admin session -> exact consolidated sum, 0 for shop without rekap, zero writes
    const login = await reqJson('/api/admin/session', 'POST', { password: 'admin-multi-pass' });
    assert.strictEqual(login.status, 200);
    const tok = login.body.token;

    const dash = await reqJson('/api/admin/multi-warung/omset?bulan=2026-12', 'GET', null, tok);
    assert.strictEqual(dash.status, 200);
    assert.strictEqual(dash.body.readOnly, true);
    assert.strictEqual(dash.body.jumlahWarung, 3);
    assert.strictEqual(dash.body.totalGabunganBulanIni, 4000.75); // 1500.5 + 2500.25 + 0
    assert.strictEqual(dash.body.totalGabunganBulanLalu, 2000.75); // 900 + 1100.75 + 0

    const warNone = dash.body.warungs.find((w) => w.kode_warung === 'WAR-NONE');
    assert.ok(warNone);
    assert.strictEqual(warNone.omsetBulanIni, 0);
    assert.strictEqual(warNone.omsetBulanLalu, 0);
    assert.strictEqual(warNone.hasRekap, false);
    assert.strictEqual(writeCount, 0);
  } finally {
    resetAdminLoginRateLimit();
    srv.close();
    global.fetch = prevFetch;
    if (prevAdminPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = prevAdminPass;
    if (prevAppwriteKey === undefined) delete process.env.APPWRITE_API_KEY;
    else process.env.APPWRITE_API_KEY = prevAppwriteKey;
  }
}

(async () => {
  await testPajakDanService();
  await testHargaDiskonDanSplitProportion();
  await testUangFormatting();
  await testApproveAddonDelta();
  await testOfflineIdempotency();
  await testTimezoneBoundary();
  await testNotaIndukDanSplitMetaG();
  await testAuditLogHematDanLockSelesaiDanArsip();
  await testCsvExportKonsistensi();
  await testSyncKonflikBackoffDanMutex();
  await testKeamananRateLimitBackupDanRestore();
  await testDashboardMultiWarungReadOnly();
  console.log('ALL_TESTS_PASSED (12/12 suites)');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
