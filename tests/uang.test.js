const assert = require('assert');
const fs = require('fs');
const http = require('http');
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

(async () => {
  await testPajakDanService();
  await testHargaDiskonDanSplitProportion();
  await testUangFormatting();
  await testApproveAddonDelta();
  await testOfflineIdempotency();
  await testTimezoneBoundary();
  console.log('ALL_TESTS_PASSED (6/6 suites)');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
