import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');

function extractInlineScript(html) {
  const matches = [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const inline = matches.filter((m) => !/\ssrc=/i.test(m[1] || ''));
  assert.ok(inline.length >= 1, 'menu.html must have an inline <script>');
  return inline[inline.length - 1][2];
}

const menuScript = extractInlineScript(menuHtml);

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
    className: '',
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
    scrollIntoView() {},
    click() {},
    focus() {},
  };
}

function createStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
    keys: () => Array.from(m.keys()),
  };
}

function makeResp(body, status = 200) {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => text,
  };
}

function baseMenus() {
  return [
    { id: 'm1', nama: 'Nasi Lemak', harga: 10, dapur: 'Dapur', stok: 20 },
    { id: 'm2', nama: 'Teh Tarik', harga: 3, dapur: 'Minum', stok: 20 },
    { id: 'm3', nama: 'Mee Goreng', harga: 8, dapur: 'Dapur', stok: 20 },
  ];
}

function createPhoneTab({ kode = 'KM-ISO-2026', meja = 'Meja 1', lock = false, sharedLocalStorage = null, sessionStorage = null, fetchImpl, uuidPrefix = 'u' }) {
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const ls = sharedLocalStorage || createStorage();
  const ss = sessionStorage || createStorage();
  let bootCb = null;
  let uuidCounter = 0;
  let currentHref = `https://kasirmudah.test/menu.html?kode=${encodeURIComponent(kode)}&meja=${encodeURIComponent(meja)}${lock ? '&lock=1' : ''}`;
  let currentSearch = `?kode=${encodeURIComponent(kode)}&meja=${encodeURIComponent(meja)}${lock ? '&lock=1' : ''}`;

  const sandbox = {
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
    URL,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    crypto: {
      randomUUID: () => `${uuidPrefix}-0000-0000-0000-${String(++uuidCounter).padStart(12, '0')}`,
    },
    history: {
      replaceState: (_s, _t, url) => {
        const s = String(url || '');
        const qi = s.indexOf('?');
        currentSearch = qi >= 0 ? s.slice(qi) : '';
        currentHref = `https://kasirmudah.test${s}`;
        sandbox.location.search = currentSearch;
        sandbox.location.href = currentHref;
      },
    },
    localStorage: ls,
    sessionStorage: ss,
    navigator: { onLine: true },
    location: {
      search: currentSearch,
      href: currentHref,
      pathname: '/menu.html',
    },
    document: {
      visibilityState: 'visible',
      body: makeFakeEl('body'),
      head: makeFakeEl('head'),
      documentElement: makeFakeEl('html'),
      getElementById: getEl,
      querySelectorAll: () => [],
      createElement: (tag) => makeFakeEl(tag),
      addEventListener() {},
    },
    confirm: () => true,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: fetchImpl,
  };
  sandbox.window = sandbox;
  sandbox.getKodeWarung = () => kode;
  sandbox.cekLisensi = async () => ({ kode_warung: kode, aktif: true, katalog: 1 });
  sandbox.isLisensiAktif = () => true;
  sandbox.kmSaatBahasaSiap = (cb) => { bootCb = cb; };
  sandbox.terapkanTerjemahanOtomatis = () => {};
  sandbox.getBahasa = () => 'id';
  sandbox.getMenuVarianList = () => [];
  sandbox.buildOrderMeta = (o) => JSON.stringify(o);
  sandbox.parseOrderMeta = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
  sandbox.hitungPajakDanService = (sub) => ({ servicePersen: 0, serviceNilai: 0, pajakPersen: 0, pajakLabel: 'Pajak', pajakNilai: 0, termasukPajak: false, totalAkhir: sub });
  sandbox.scrollTo = () => {};

  const ctx = vm.createContext(sandbox);
  vm.runInContext(menuScript, ctx, { filename: 'menu.html' });

  return {
    ctx,
    getEl,
    localStorage: ls,
    sessionStorage: ss,
    async boot() {
      if (bootCb) await bootCb();
    },
  };
}

// Static assertions for new UI elements
assert.ok(menuHtml.includes('id="btnPelangganBaru"'), 'Must include Selesai / Pelanggan Baru button');
assert.ok(menuHtml.includes('Selesai / Pelanggan Baru'), 'Must label button Selesai / Pelanggan Baru');
assert.ok(menuHtml.includes('id="modalGantiMeja"'), 'Must include Ganti Meja choice modal');
assert.ok(menuHtml.includes('id="btnPindahKeranjangMeja"'), 'Must include Pindah keranjang button');
assert.ok(menuHtml.includes('id="btnMulaiBaruMeja"'), 'Must include Mulai baru button');
assert.ok(menuHtml.includes("confirm(TT('ganti_meja'"), 'Must keep confirm fallback string');

// Case 1: 2 phones scan Meja 1 simultaneously -> different sessionId, isolated carts & history
{
  const makeFetch = () => async (url) => {
    if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
    if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }] });
    if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Demo', status_buka: 'Buka' } });
    if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: false });
    if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: true });
    return makeResp({ ok: true, rows: [], has_active: false });
  };
  const sharedDeviceLS = createStorage();
  const phoneA = createPhoneTab({ meja: 'Meja 1', lock: true, sharedLocalStorage: sharedDeviceLS, fetchImpl: makeFetch(), uuidPrefix: 'phoneA' });
  const phoneB = createPhoneTab({ meja: 'Meja 1', lock: true, sharedLocalStorage: sharedDeviceLS, fetchImpl: makeFetch(), uuidPrefix: 'phoneB' });
  await phoneA.boot();
  await phoneB.boot();

  const sidA = vm.runInContext('SESSION_ID', phoneA.ctx);
  const sidB = vm.runInContext('SESSION_ID', phoneB.ctx);
  assert.notEqual(sidA, sidB, 'Two phones on Meja 1 must have different sessionIds');

  vm.runInContext('pilihTipeOrder("dine"); tambahQrCart(0);', phoneA.ctx);
  vm.runInContext('pilihTipeOrder("takeaway"); tambahQrCart(1); tambahQrCart(1);', phoneB.ctx);

  assert.equal(vm.runInContext('qrCart.length', phoneA.ctx), 1);
  assert.equal(vm.runInContext('qrCart[0].nama', phoneA.ctx), 'Nasi Lemak');
  assert.equal(vm.runInContext('qrCart.length', phoneB.ctx), 1);
  assert.equal(vm.runInContext('qrCart[0].nama', phoneB.ctx), 'Teh Tarik');
  assert.equal(vm.runInContext('qrCart[0].qty', phoneB.ctx), 2);
}

// Case 2: New person scans Meja 1 after old person leaves (same shared device LS OR fresh sessionStorage)
// AND Selesai / Pelanggan Baru wipes old session cleanly
{
  const deviceLS = createStorage();
  const serverOrders = new Map();
  let seq = 11;
  const makeFetch = () => async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : {};
    if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
    if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }] });
    if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Demo', status_buka: 'Buka' } });
    if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: false });
    if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: true });
    if (url === '/api/order/cek-stok') return makeResp({ ok: true, kurang: [] });
    if (url === '/api/order/create-batch') {
      seq += 1;
      const no = (body.tip === 'takeaway' ? 'T-' : 'D-') + seq;
      const grup = 'GRP' + seq;
      const ids = body.items.map((_it, idx) => `ord_${seq}_${idx}`);
      body.items.forEach((it, idx) => {
        const m = baseMenus().find((x) => x.id === it.menu_id);
        serverOrders.set(ids[idx], {
          id: ids[idx],
          meja: body.meja,
          menu: m.nama,
          menu_id: it.menu_id,
          qty: it.qty,
          harga: m.harga,
          status: 'baru',
          no_antrian: no,
          items: JSON.stringify({ tip: body.tip, g: grup }),
        });
      });
      return makeResp({ ok: true, grup, tip: body.tip, no_antrian: no, orderIds: ids, meja_session_token: 'tok_' + seq, cara_a_aktif: false });
    }
    if (url === '/api/order/status-pelanggan') {
      const reqIds = Array.isArray(body.order_ids) ? body.order_ids : [];
      const rows = reqIds.map((id) => serverOrders.get(id)).filter((r) => r && r.meja === body.meja);
      return makeResp({ ok: true, rows, has_active: rows.some((r) => r.status !== 'selesai' && r.status !== 'batal') });
    }
    return makeResp({ ok: true });
  };

  // Customer 1 orders on Meja 1 -> gets D-12
  const cust1 = createPhoneTab({ meja: 'Meja 1', lock: true, sharedLocalStorage: deviceLS, fetchImpl: makeFetch(), uuidPrefix: 'cust1' });
  await cust1.boot();
  vm.runInContext(`
    pilihTipeOrder('dine');
    tambahQrCart(0);
    document.getElementById('qrNamaPemesan').value = 'Budi Lama';
    document.getElementById('qrNoHp').value = '08111111111';
  `, cust1.ctx);
  await cust1.ctx.kirimQrOrder();
  assert.equal(cust1.getEl('antrianBigNum').textContent, 'Nomor D-12');

  // Customer 2 scans Meja 1 (new tab / fresh sessionStorage, even with same device localStorage)
  const cust2 = createPhoneTab({ meja: 'Meja 1', lock: true, sharedLocalStorage: deviceLS, fetchImpl: makeFetch(), uuidPrefix: 'cust2' });
  await cust2.boot();
  vm.runInContext('bukaQrCart();', cust2.ctx);
  assert.equal(vm.runInContext('qrCart.length', cust2.ctx), 0, 'New customer must start with empty cart');
  assert.equal(vm.runInContext('_pesananAktifIds.length', cust2.ctx), 0, 'New customer must NOT see old customer orders');
  assert.equal(cust2.getEl('qrNamaPemesan').value, '', 'New customer must NOT see old customer name');
  assert.equal(cust2.getEl('qrNoHp').value, '', 'New customer must NOT see old customer phone');
  assert.equal(cust2.getEl('pesananBox').style.display, 'none', 'History box must stay hidden for new customer');

  // Customer 1 orders a second time (Pesan Lagi) -> MUST get D-13, NOT merged into D-12
  const firstRowIds = [];
  const cust1b = createPhoneTab({ meja: 'Meja 1', lock: true, fetchImpl: async (url, init) => {
    if (url === '/api/order/create-batch') firstRowIds.push(JSON.parse(init.body).rowId);
    return makeFetch()(url, init);
  }, uuidPrefix: 'cust1b' });
  await cust1b.boot();
  vm.runInContext(`
    pilihTipeOrder('dine');
    tambahQrCart(0);
    document.getElementById('qrNamaPemesan').value = 'Siti';
  `, cust1b.ctx);
  await cust1b.ctx.kirimQrOrder();
  const num1 = cust1b.getEl('antrianBigNum').textContent; // D-13
  vm.runInContext(`
    pesanLagiDariModalAntrian();
    pilihTipeOrder('dine');
    tambahQrCart(1);
  `, cust1b.ctx);
  await cust1b.ctx.kirimQrOrder();
  const num2 = cust1b.getEl('antrianBigNum').textContent; // D-14
  assert.notEqual(num1, num2, 'Adding another order must allocate a brand-new queue number');
  assert.equal(firstRowIds.length, 2);
  assert.notEqual(firstRowIds[0], firstRowIds[1], 'New order must use a brand-new rowId');
  const historyHtml = cust1b.getEl('listPesanan').innerHTML;
  const groupCardCount = (historyHtml.match(/class="order-group-card"/g) || []).length;
  assert.equal(groupCardCount, 2, 'Order history must show 2 separate order group cards');
  assert.ok(historyHtml.includes(num1.replace('Nomor ', '')), 'History must contain first queue number');
  assert.ok(historyHtml.includes(num2.replace('Nomor ', '')), 'History must contain second queue number');
  assert.ok(cust1b.getEl('judulPesanan').innerText.includes('2 nomor'), 'Title must indicate 2 separate order numbers');

  // Clicking [Selesai / Pelanggan Baru] wipes cart, history, inputs, rotates sessionId, returns to D/T picker
  const oldSid = vm.runInContext('SESSION_ID', cust1b.ctx);
  vm.runInContext(`
    pilihTipeOrder('dine');
    tambahQrCart(2);
    selesaiPelangganBaru();
  `, cust1b.ctx);
  const newSid = vm.runInContext('SESSION_ID', cust1b.ctx);
  assert.notEqual(newSid, oldSid, 'Selesai / Pelanggan Baru must rotate sessionId');
  assert.equal(vm.runInContext('qrCart.length', cust1b.ctx), 0);
  assert.equal(vm.runInContext('_pesananAktifIds.length', cust1b.ctx), 0);
  assert.equal(cust1b.getEl('qrNamaPemesan').value, '');
  assert.equal(cust1b.getEl('qrNoHp').value, '');
  assert.equal(cust1b.getEl('tipeOrderPicker').style.display, 'block');
  assert.equal(cust1b.getEl('pesananBox').style.display, 'none');
}

// Case 3: Ganti Meja choice modal -> Pindah keranjang vs Mulai baru
{
  const makeFetch = () => async (url) => {
    if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
    if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }] });
    if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Demo', status_buka: 'Buka' } });
    if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: false });
    if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: false });
    return makeResp({ ok: true, rows: [], has_active: false });
  };
  const tab = createPhoneTab({ meja: 'Meja 1', lock: false, fetchImpl: makeFetch(), uuidPrefix: 'gm' });
  await tab.boot();
  vm.runInContext('pilihTipeOrder("dine"); tambahQrCart(0);', tab.ctx);
  const sid1 = vm.runInContext('SESSION_ID', tab.ctx);

  // Open Ganti Meja modal -> labels must reflect Meja 2
  vm.runInContext('gantiMeja();', tab.ctx);
  assert.equal(tab.getEl('modalGantiMeja').classList.contains('open'), true);
  assert.equal(tab.getEl('btnPindahKeranjangMeja').textContent, 'Pindah keranjang ke Meja 2');
  assert.equal(tab.getEl('btnMulaiBaruMeja').textContent, 'Mulai baru di Meja 2');

  // Option A: Pindah keranjang ke Meja 2 -> keeps cart & sessionId, updates MEJA
  vm.runInContext('pindahKeranjangKeMeja("Meja 2");', tab.ctx);
  assert.equal(vm.runInContext('MEJA', tab.ctx), 'Meja 2');
  assert.equal(vm.runInContext('SESSION_ID', tab.ctx), sid1, 'Moving cart must keep same sessionId');
  assert.equal(vm.runInContext('qrCart.length', tab.ctx), 1, 'Moving cart must keep items');
  assert.equal(tab.getEl('mejaTampil').innerText, 'Meja 2');
  assert.equal(tab.getEl('modalGantiMeja').classList.contains('open'), false);

  // Option B: Mulai baru di Meja 3 -> empties cart, rotates sessionId, updates MEJA, back to D/T picker
  vm.runInContext('mulaiBaruDiMeja("Meja 3");', tab.ctx);
  const sid2 = vm.runInContext('SESSION_ID', tab.ctx);
  assert.equal(vm.runInContext('MEJA', tab.ctx), 'Meja 3');
  assert.notEqual(sid2, sid1, 'Starting new on Meja 3 must create new sessionId');
  assert.equal(vm.runInContext('qrCart.length', tab.ctx), 0, 'Starting new must empty cart');
  assert.equal(tab.getEl('tipeOrderPicker').style.display, 'block');
}

// Case 4: 24-hour expired session rotates automatically
{
  const ss = createStorage();
  const staleSid = 'stale-session-0001';
  ss.setItem('km_qr_session_id_KM-ISO-2026', staleSid);
  ss.setItem(`km_qr_sess_ts_KM-ISO-2026_${staleSid}`, String(Date.now() - (25 * 60 * 60 * 1000)));
  ss.setItem(`km_qrcart_KM-ISO-2026_${staleSid}`, JSON.stringify([{ menuId: 'm1', nama: 'Nasi Lemak', harga: 10, qty: 2 }]));
  ss.setItem(`km_qr_active_orders_KM-ISO-2026_${staleSid}`, JSON.stringify(['ord_old_999']));

  const tab = createPhoneTab({ meja: 'Meja 1', lock: true, sessionStorage: ss, fetchImpl: async () => makeResp({ ok: true, rows: [], has_active: false }), uuidPrefix: 'fresh' });
  await tab.boot();
  assert.notEqual(vm.runInContext('SESSION_ID', tab.ctx), staleSid, 'Expired 24h session must rotate');
  assert.equal(vm.runInContext('qrCart.length', tab.ctx), 0, 'Expired cart must be discarded');
  assert.equal(vm.runInContext('_pesananAktifIds.length', tab.ctx), 0, 'Expired order IDs must be discarded');
  assert.equal(ss.getItem(`km_qrcart_KM-ISO-2026_${staleSid}`), null, 'Expired session storage keys must be purged');
}

console.log('HASIL menu-session-isolation: 4/4 lulus');
