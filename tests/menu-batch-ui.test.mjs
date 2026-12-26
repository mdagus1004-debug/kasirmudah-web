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
  };
}

function createMenuSandbox({ fetchImpl, kode = 'KM-TEST-2026', meja = 'Meja 3' }) {
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const localStorage = createStorage();
  const sessionStorage = createStorage();
  const intervals = new Map();
  let nextTimerId = 1;
  let bootCb = null;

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
    localStorage,
    sessionStorage,
    navigator: { onLine: true },
    location: { search: `?kode=${encodeURIComponent(kode)}&meja=${encodeURIComponent(meja)}&lock=1`, href: '' },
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
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: (fn, ms) => {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => { intervals.delete(id); },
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
  vm.runInContext(extractInlineScript(menuHtml), ctx, { filename: 'menu.html' });

  return {
    ctx,
    getEl,
    localStorage,
    async boot() {
      if (bootCb) await bootCb();
    },
    async runIntervals() {
      for (const [, rec] of Array.from(intervals.entries())) {
        await rec.fn();
      }
    },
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
    { id: 'm1', nama: 'Nasi Lemak', harga: 10, dapur: 'Dapur', stok: 10 },
    { id: 'm2', nama: 'Mee Goreng', harga: 8, dapur: 'Dapur', stok: 10 },
    { id: 'm3', nama: 'Teh Tarik', harga: 3, dapur: 'Minum', stok: 10 },
    { id: 'm4', nama: 'Kopi O', harga: 3, dapur: 'Minum', stok: 10 },
    { id: 'm5', nama: 'Roti Canai', harga: 4, dapur: 'Dapur', stok: 10 },
  ];
}

// 1. Static safety & UI assertions
assert.ok(!menuHtml.includes('target="_blank"'), 'menu.html must not contain target="_blank"');
assert.ok(!menuHtml.includes("target='_blank'"), "menu.html must not contain target='_blank'");
assert.ok(menuHtml.includes('id="dynPayIframe"'), 'menu.html must embed payment iframe');
assert.ok(menuHtml.includes('id="tipeOrderPicker"'), 'menu.html must have front D/T picker');
assert.ok(menuHtml.includes('Makan di Tempat'), 'menu.html must show Makan di Tempat button');
assert.ok(menuHtml.includes('Bungkus'), 'menu.html must show Bungkus button');
assert.ok(menuHtml.includes('id="btnGantiTipeOrder"'), 'menu.html must have Ganti button');
assert.ok(menuHtml.includes('id="modalNomorAntrian"'), 'menu.html must have big queue number modal');
assert.ok(menuHtml.includes('id="btnAntrianLihatPesanan"'), 'menu.html must have Lihat Pesanan button');
assert.ok(menuHtml.includes('id="btnAntrianPesanLagi"'), 'menu.html must have Pesan Lagi button');
assert.ok(menuHtml.includes('/api/order/create-batch'), 'menu.html must call /api/order/create-batch');
assert.ok(!menuHtml.includes("'/api/order/create'"), 'menu.html must no longer loop /api/order/create');

// 2. Test 5-item cart -> 1 batch request with stable rowId & front Bungkus -> T number modal
{
  const calls = [];
  const sb = createMenuSandbox({
    fetchImpl: async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : {};
      calls.push({ url, body });
      if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
      if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 3' }] });
      if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Test', status_buka: 'Buka' } });
      if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: false });
      if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: true, poin_per_nominal: 1, nominal_per_unit: 10 });
      if (url === '/api/order/cek-stok') return makeResp({ ok: true, kurang: [] });
      if (url === '/api/order/create-batch') {
        return makeResp({
          ok: true,
          grup: 'KTEST1',
          tip: body.tip,
          no_antrian: 'T-05',
          orderIds: ['o1', 'o2', 'o3', 'o4', 'o5'],
          rows: body.items.map((it, i) => ({ id: 'o' + (i + 1), menu_id: it.menu_id, no_antrian: 'T-05' })),
          meja_session_token: 'msess_123',
          cara_a_aktif: false,
        });
      }
      if (url === '/api/order/status-pelanggan') {
        return makeResp({ ok: true, rows: [{ id: 'o1', meja: 'Meja 3', menu: 'Nasi Lemak', qty: 1, status: 'tunggu', no_antrian: 'T-05', harga: 10, items: '{"tip":"takeaway"}' }], has_active: true });
      }
      return makeResp({ ok: true });
    },
  });
  await sb.boot();

  // Before selecting D/T, menu is locked and adding item is blocked
  assert.equal(sb.getEl('tipeOrderPicker').style.display, 'block');
  assert.equal(sb.getEl('menuAreaWrap').style.display, 'none');
  vm.runInContext('tambahQrCart(0);', sb.ctx);
  assert.equal(vm.runInContext('qrCart.length', sb.ctx), 0, 'Cannot add menu before choosing D/T');

  // Choose Bungkus (takeaway)
  vm.runInContext('pilihTipeOrder("takeaway");', sb.ctx);
  assert.equal(sb.getEl('tipeOrderPicker').style.display, 'none');
  assert.equal(sb.getEl('menuAreaWrap').style.display, 'block');
  assert.equal(sb.getEl('tipeOrderBannerText').textContent, 'Kamu pilih: Bungkus - T');

  // Add all 5 items and submit
  vm.runInContext(`
    for (let i = 0; i < 5; i++) tambahQrCart(i);
    document.getElementById('qrNamaPemesan').value = 'Budi';
    document.getElementById('qrNoHp').value = '08123456789';
  `, sb.ctx);
  calls.length = 0;
  await sb.ctx.kirimQrOrder();

  const batchCalls = calls.filter((c) => c.url === '/api/order/create-batch');
  assert.equal(batchCalls.length, 1, '5 items must be sent in exactly 1 batch request');
  assert.equal(batchCalls[0].body.items.length, 5);
  assert.equal(batchCalls[0].body.tip, 'takeaway');
  assert.ok(batchCalls[0].body.rowId && batchCalls[0].body.rowId.length >= 6, 'Batch request must include rowId');
  assert.ok(batchCalls[0].body.items.every((x) => Boolean(x.rowId)), 'Every item must include rowId');
  assert.equal(sb.localStorage.getItem('km_qr_nama_KM-TEST-2026'), 'Budi');
  assert.equal(sb.localStorage.getItem('km_qr_hp_KM-TEST-2026'), '08123456789');

  // Big modal shown with T-05
  assert.equal(sb.getEl('modalNomorAntrian').classList.contains('open'), true);
  assert.equal(sb.getEl('antrianBigNum').textContent, 'Nomor T-05');
  assert.ok(sb.getEl('antrianSub').textContent.includes('Tunjukkan nomor ini ke Kasir untuk bayar'));

  // Pesan Lagi resets tip picker
  vm.runInContext('pesanLagiDariModalAntrian();', sb.ctx);
  assert.equal(sb.getEl('modalNomorAntrian').classList.contains('open'), false);
  assert.equal(sb.getEl('tipeOrderPicker').style.display, 'block');
}

// 3. Test batch failure -> exact message, cart preserved, same rowId reused on Kirim Ulang
{
  const seenRowIds = [];
  let failOnce = true;
  const sb = createMenuSandbox({
    fetchImpl: async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : {};
      if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
      if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 3' }] });
      if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Test', status_buka: 'Buka' } });
      if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: false });
      if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: false });
      if (url === '/api/order/cek-stok') return makeResp({ ok: true, kurang: [] });
      if (url === '/api/order/create-batch') {
        seenRowIds.push(body.rowId);
        if (failOnce) {
          failOnce = false;
          throw new Error('Failed to fetch');
        }
        return makeResp({ ok: true, grup: 'KRETRY', tip: body.tip, no_antrian: 'D-01', orderIds: ['r1', 'r2'], cara_a_aktif: false });
      }
      if (url === '/api/order/status-pelanggan') return makeResp({ ok: true, rows: [], has_active: false });
      return makeResp({ ok: true });
    },
  });
  await sb.boot();
  vm.runInContext(`
    pilihTipeOrder('dine');
    tambahQrCart(0);
    tambahQrCart(1);
    document.getElementById('qrNamaPemesan').value = 'Ani';
  `, sb.ctx);
  assert.equal(sb.getEl('tipeOrderBannerText').textContent, 'Kamu pilih: Makan di Tempat - D');

  await sb.ctx.kirimQrOrder();
  assert.ok(sb.getEl('qrOrderMsg').innerText.includes('Order gagal dikirim, cek WiFi, klik Kirim Ulang'));
  assert.equal(sb.getEl('btnKirimQrOrder').textContent, 'Kirim Ulang');
  assert.equal(vm.runInContext('qrCart.length', sb.ctx), 2, 'Cart must stay intact after failure');

  await sb.ctx.kirimQrOrder();
  assert.equal(seenRowIds.length, 2);
  assert.equal(seenRowIds[0], seenRowIds[1], 'Retry must reuse exact same rowId to avoid duplicate orders');
  assert.equal(sb.getEl('antrianBigNum').textContent, 'Nomor D-01');
}

// 4. Test single item out of stock -> names exact item, keeps other items in cart
{
  const sb = createMenuSandbox({
    fetchImpl: async (url) => {
      if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
      if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 3' }] });
      if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Test', status_buka: 'Buka' } });
      if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: false });
      if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: false });
      if (url === '/api/order/cek-stok') {
        return makeResp({ ok: false, insufficientStock: true, kurang: [{ menu_id: 'm1', nama: 'Nasi Lemak', tersedia: 0, habis: true }] }, 400);
      }
      return makeResp({ ok: true });
    },
  });
  await sb.boot();
  vm.runInContext(`
    pilihTipeOrder('dine');
    tambahQrCart(0);
    tambahQrCart(1);
    document.getElementById('qrNamaPemesan').value = 'Cici';
  `, sb.ctx);
  await sb.ctx.kirimQrOrder();
  assert.ok(sb.getEl('qrOrderMsg').innerText.includes('Nasi Lemak stok habis'), `Got: ${sb.getEl('qrOrderMsg').innerText}`);
  assert.equal(vm.runInContext('qrCart.length', sb.ctx), 2, 'Other items must remain in cart');
}

// 5. Test online payment uses in-page iframe, paid -> big D-12 modal, failed -> restores cart
{
  let payStatus = 'paid';
  const sb = createMenuSandbox({
    fetchImpl: async (url) => {
      if (url === '/api/menu/list') return makeResp({ ok: true, rows: baseMenus(), versi_menu: 1 });
      if (url === '/api/meja/list') return makeResp({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 3' }] });
      if (url === '/api/pengaturan/get') return makeResp({ ok: true, row: { nama_warung: 'Warung Test', status_buka: 'Buka' } });
      if (url === '/api/gateway/config/status-public') return makeResp({ ok: true, cara_a_aktif: true, negara: 'MY', fpx_available: false, va_available: false });
      if (url === '/api/loyalty/status-public') return makeResp({ ok: true, aktif: false });
      if (url === '/api/order/cek-stok') return makeResp({ ok: true, kurang: [] });
      if (url === '/api/order/create-batch') {
        return makeResp({
          ok: true,
          grup: 'KPAY1',
          tip: 'dine',
          orderIds: ['p1'],
          meja_session_token: 'msess_pay',
          cara_a_aktif: true,
        });
      }
      if (url === '/api/payment/create-dynamic') {
        return makeResp({
          ok: true,
          payment_ref: 'KMP-TEST-1',
          amount_sen: 1000,
          currency: 'MYR',
          flow: 'checkout_url',
          checkout_url: 'https://pay.example.test/bill/123',
          expires_at: new Date(Date.now() + 600000).toISOString(),
        });
      }
      if (url === '/api/payment/check-dynamic') {
        return makeResp({ ok: true, status: payStatus, no_antrian: payStatus === 'paid' ? 'D-12' : '' });
      }
      if (url === '/api/order/status-pelanggan') return makeResp({ ok: true, rows: [], has_active: false });
      return makeResp({ ok: true });
    },
  });
  await sb.boot();
  vm.runInContext(`
    pilihTipeOrder('dine');
    tambahQrCart(0);
    document.getElementById('qrNamaPemesan').value = 'Dina';
    document.getElementById('qrBayarMetode').value = 'qr';
  `, sb.ctx);
  await sb.ctx.kirimQrOrder();
  assert.equal(sb.getEl('modalBayarCaraA').classList.contains('open'), true);
  assert.equal(sb.getEl('dynPayIframe').src, 'https://pay.example.test/bill/123', 'Checkout URL must open in iframe');

  await sb.ctx.cekStatusCaraASekali();
  assert.equal(sb.getEl('modalBayarCaraA').classList.contains('open'), false);
  assert.equal(sb.getEl('dynPayIframe').src, 'about:blank');
  assert.equal(sb.getEl('modalNomorAntrian').classList.contains('open'), true);
  assert.equal(sb.getEl('antrianBigNum').textContent, 'Nomor D-12');
  assert.ok(sb.getEl('antrianSub').textContent.includes('Pembayaran diterima, Pesanan masuk dapur'));

  // Now simulate payment failure -> returns to cart with items preserved
  payStatus = 'failed';
  sb.localStorage.removeItem('km_qr_last_send_KM-TEST-2026');
  vm.runInContext(`
    pesanLagiDariModalAntrian();
    pilihTipeOrder('dine');
    tambahQrCart(0);
    document.getElementById('qrNamaPemesan').value = 'Dina';
    document.getElementById('qrBayarMetode').value = 'qr';
  `, sb.ctx);
  await sb.ctx.kirimQrOrder();
  await sb.ctx.cekStatusCaraASekali();
  assert.equal(sb.getEl('modalBayarCaraA').classList.contains('open'), false);
  assert.equal(sb.getEl('modalQrCart').classList.contains('open'), true, 'Failed payment must reopen cart modal');
  assert.equal(vm.runInContext('qrCart.length', sb.ctx), 1, 'Cart must not be lost when online payment fails');
}

console.log('HASIL menu-batch-ui: 5/5 lulus');
