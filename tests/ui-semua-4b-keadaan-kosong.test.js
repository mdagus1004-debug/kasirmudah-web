import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('PASS:', name);
}

function makeEl() {
  const classes = new Set();
  return {
    innerHTML: '',
    innerText: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    style: {},
    children: [],
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    appendChild(child) { this.children.push(child); },
    setAttribute() {},
    getAttribute() { return ''; },
    focus() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}

function extractFunction(src, fnName) {
  const start = src.indexOf(`function ${fnName}(`);
  assert.ok(start >= 0, `Fungsi ${fnName} harus ditemukan`);
  let depth = 0;
  let inBrace = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') { depth++; inBrace = true; }
    else if (ch === '}') {
      depth--;
      if (inBrace && depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Akhir fungsi ${fnName} tidak ditemukan`);
}

function createCtx(dom, extra = {}) {
  const win = {
    getMenuVarianList: () => [],
    getStatusOrderMap: () => ({}),
    getOfflineQueue: () => [],
    MAX_OFFLINE_RETRIES: 5,
    getQuickNotes: () => ['Pedas'],
    isHematWritesAktif: () => true,
  };
  const ctx = {
    console,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Map,
    Set,
    JSON,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    localStorage: { getItem: () => '', setItem: () => {}, removeItem: () => {} },
    navigator: { onLine: true },
    window: win,
    document: {
      body: makeEl(),
      getElementById: (id) => dom[id] || null,
      createElement: () => makeEl(),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    TT: (_k, def) => def,
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    escAttr: (s) => String(s ?? '').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    FM: (v) => 'RM' + (Number(v) || 0).toFixed(2),
    ...extra,
  };
  win.document = ctx.document;
  vm.createContext(ctx);
  return ctx;
}

await test('1. Bagian 1: tombol duplikat renderRakit dihapus, tombol modal/sub-tab lain tetap dipertahankan', () => {
  const bosJs = read('bos.js');
  const stokSrc = read('bos-stok.js');
  const supSrc = read('bos-supplier.js');
  const akunSrc = read('bos-akun-uang.js');
  const biayaSrc = read('bos-biaya.js');
  const absSrc = read('bos-absensi.js');
  const kasirJs = read('kasir.js');

  const rakitFn = extractFunction(bosJs, 'renderRakit');
  assert.ok(!rakitFn.includes('riwayat-lipat-kosong-btn'), 'renderRakit tidak boleh punya tombol duplikat');
  for (const label of ['Belum ada dapur.', 'Belum ada menu.', 'Belum ada meja.', 'Belum ada staf.']) {
    assert.ok(rakitFn.includes(label), `renderRakit wajib tetap punya teks ${label}`);
  }
  assert.ok(stokSrc.includes("bukaSheetBahanBaru()\">+ Bahan Baru"));
  assert.ok(supSrc.includes("bukaModalSupplier()\">+ Supplier"));
  assert.ok(supSrc.includes("bukaModalPembelian()\">+ Catat Pembelian"));
  assert.ok(akunSrc.includes("bukaModalAkunUang()\">+ Akun"));
  assert.ok(biayaSrc.includes("bukaModalBiaya()\">+ Catat Biaya"));
  assert.ok(absSrc.includes('+ Tambah Staf'));
  assert.ok(kasirJs.includes("setModeKasir(\\'order\\')\">+ Buat Pesanan"));
});

await test('2. Pelayan: staff, meja bungkus, menu kosong vs filter tidak ketemu, keranjang, pesanan aktif', () => {
  const pelHtml = read('pelayan.html');
  assert.match(pelHtml, /id="isiKeranjang"><div class="riwayat-lipat-kosong/);
  assert.match(pelHtml, /id="listOrderPelayan"><div class="riwayat-lipat-kosong/);

  const pelJs = read('pelayan.js');
  const dom = {
    btnTipeDine: makeEl(),
    btnTipeTake: makeEl(),
    pilihPelayanArea: makeEl(),
    listMejaBtn: makeEl(),
    mejaDipilih: makeEl(),
    cardPendingQr: makeEl(),
    listPendingQr: makeEl(),
    katMenuPelayan: makeEl(),
    cariMenuPelayan: makeEl(),
    listMenuPelayan: makeEl(),
    badgeOrderSidePelayan: makeEl(),
    listOrderPelayan: makeEl(),
    badgeOrderAktifPelayan: makeEl(),
    isiKeranjang: makeEl(),
    totalKeranjang: makeEl(),
    hematKeranjang: makeEl(),
  };
  const ctx = createCtx(dom, {
    KODE: 'TEST1',
    tipeOrderPelayan: 'dine',
    stafPelayanDipilih: '',
    mejaPilih: '',
    katMenuPelayanAktif: '__ALL__',
    keranjang: [],
    db: { stafs: [], mejas: [], menus: [], orders: [] },
    hargaDiskonMenu: (m) => ({ hAkhir: m.h, hAsli: m.h, disc: 0 }),
    stokSisa: () => 5,
    getVarianForMenuPelayan: () => [],
    getMenuImg: () => '',
    defaultMenuSvg: () => '',
    getQtyMenuPelayanDiKeranjang: () => 0,
    updatePelayanMenuCartBadges: () => {},
    updatePelayanStickyCta: () => {},
    _loadedOncePelayan: false,
    _tulisPelayanView: () => {},
  });
  vm.runInContext(extractFunction(pelJs, 'renderKeranjang'), ctx);
  vm.runInContext(extractFunction(pelJs, 'renderPelayan'), ctx);

  ctx.renderPelayan();
  assert.ok(dom.pilihPelayanArea.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.pilihPelayanArea.innerHTML.includes('Belum ada Pelayan'));
  assert.ok(dom.listMejaBtn.innerHTML.includes('Takeaway') && dom.listMejaBtn.innerHTML.includes('Belum ada meja terdaftar.'));
  assert.ok(dom.listMenuPelayan.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listMenuPelayan.innerHTML.includes('Belum ada menu tersedia.'));
  assert.ok(!dom.listMenuPelayan.innerHTML.includes('Tampilkan Semua'));
  assert.ok(dom.listOrderPelayan.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listOrderPelayan.innerHTML.includes('Belum ada pesanan aktif.'));
  assert.ok(dom.isiKeranjang.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.isiKeranjang.innerHTML.includes('Keranjang kosong'));

  ctx.db.menus = [{ id: 'm1', n: 'Teh Tarik', d: 'Minuman', h: 3 }];
  dom.cariMenuPelayan.value = 'pizza';
  ctx.renderPelayan();
  assert.ok(dom.listMenuPelayan.innerHTML.includes('Menu tidak ditemukan.'));
  assert.ok(dom.listMenuPelayan.innerHTML.includes('kata kunci'));
  assert.ok(dom.listMenuPelayan.innerHTML.includes('Tampilkan Semua'));
});

await test('3. Dapur: antrean kosong bernada tenang & positif, stasiun & menu kosong memakai .riwayat-lipat-kosong', () => {
  const dapurJs = read('dapur.js');
  const css = read('style.css');
  assert.ok(css.includes('.kds-empty-box.riwayat-lipat-kosong{'));

  const dom = {
    judulDapur: makeEl(),
    listDapurBtn: makeEl(),
    lockInfo: makeEl(),
    orderDapur: makeEl(),
    listMenuDapur: makeEl(),
  };
  const ctx = createCtx(dom, {
    KODE: 'TEST1',
    QR_LOCK: false,
    QR_DAPUR: '',
    _loadedOnce: true,
    _dismissedBatalIds: {},
    dapurFilter: '',
    bacaRiwayatDapurMenu: () => ({}),
    _tulisDapurView: () => {},
    db: { dapurs: [], menus: [], orders: [] },
  });
  vm.runInContext(extractFunction(dapurJs, 'buildDapurEmptyStationHtml'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'buildDapurOfflineBarHtml'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'formatKdsElapsed'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'renderMenuDapur'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'filterDapur'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'renderDapur'), ctx);

  ctx.renderDapur();
  assert.ok(dom.listDapurBtn.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.orderDapur.innerHTML.includes('kds-empty-box') && dom.orderDapur.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listMenuDapur.innerHTML.includes('riwayat-lipat-kosong'));

  ctx.db.dapurs = [{ id: 'd1', nama: 'Dapur Utama' }];
  ctx.renderDapur();
  assert.ok(dom.orderDapur.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.orderDapur.innerHTML.includes('Semua beres!'));
  assert.ok(!dom.orderDapur.innerHTML.includes('text-danger'));
  assert.ok(dom.listMenuDapur.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listMenuDapur.innerHTML.includes('Belum ada menu untuk stasiun dapur ini.'));
});

await test('4. Menu pelanggan: sudut pandang pelanggan (tidak menyuruh tambah menu), beda 3 keadaan, keranjang kosong', () => {
  const menuHtml = read('menu.html');
  assert.match(menuHtml, /id="kosong"[^>]*class="riwayat-lipat-kosong/);

  const dom = {
    inputCari: makeEl(),
    urutSelect: makeEl(),
    kosong: makeEl(),
    gridMenu: makeEl(),
    qrCartItems: makeEl(),
    qrCartPajakInfo: makeEl(),
    qrCartTotal: makeEl(),
    qrNamaPemesan: makeEl(),
    txtRekInline: makeEl(),
  };
  const ctx = createCtx(dom, {
    menus: [],
    kategoriAktif: '__ALL__',
    sembunyiHabis: false,
    selfOrderAktif: false,
    pengaturan: { status_buka: 'Buka' },
    qrCart: [],
    isMenuHabis: (m) => !!m.habis,
    hargaAkhir: (m) => m.h,
    getVarianForMenu: () => [],
    fotoMenu: () => '',
    svgMenu: () => '',
    renderKategori: () => {},
    updateQrCartBar: () => {},
    KODE: 'TEST1',
    MEJA: 'Meja 1',
    LOCK: true,
    mejas: [],
    syncMejaHeaderChip: () => {},
    toggleQrPaymentBox: () => {},
    _tulisMenuView: () => {},
  });
  vm.runInContext(extractFunction(menuHtml, 'renderMenu'), ctx);
  vm.runInContext(extractFunction(menuHtml, 'renderQrCartModal'), ctx);

  ctx.renderMenu();
  assert.equal(dom.kosong.style.display, 'flex');
  assert.ok(dom.kosong.textContent.includes('Belum ada menu yang tersedia saat ini.'));
  assert.ok(!/tambah\w*\s+menu/i.test(dom.kosong.textContent), 'Tidak boleh menyuruh pelanggan menambah menu');

  ctx.menus = [{ n: 'Kopi O', d: 'Minuman', h: 3, habis: true }];
  ctx.sembunyiHabis = true;
  ctx.renderMenu();
  assert.ok(dom.kosong.textContent.includes('Sembunyikan Habis'));

  ctx.sembunyiHabis = false;
  dom.inputCari.value = 'sushi';
  ctx.renderMenu();
  assert.ok(dom.kosong.textContent.includes('Menu tidak ditemukan.'));
  assert.ok(dom.kosong.textContent.includes('kata kunci'));
  assert.ok(!/tambah\w*\s+menu/i.test(dom.kosong.textContent));

  ctx.renderQrCartModal();
  assert.ok(dom.qrCartItems.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.qrCartItems.innerHTML.includes('Keranjang kosong'));
});

await test('5. Masuk: fallback kosong pada daftar kedai OTP & cache sw.js kasirmudah-v80', () => {
  const masukHtml = read('masuk.html');
  const dom = { pilihKedaiBox: makeEl(), pilihKedaiList: makeEl(), pesan: makeEl() };
  const ctx = createCtx(dom, { _otpSessionPilih: null, setPesan: (t) => { dom.pesan.textContent = t; } });
  vm.runInContext(extractFunction(masukHtml, 'tampilPilihKedai'), ctx);
  ctx.tampilPilihKedai([], 'sess1');
  assert.ok(dom.pilihKedaiList.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.pilihKedaiList.innerHTML.includes('Tidak ada kedai yang terhubung'));
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v80';"));
  assert.ok(!read('admin_perpanjang.html').includes('riwayat-lipat-kosong'));
  assert.ok(read('server.js').includes('express'));
});

console.log(`HASIL ui-semua-4b-keadaan-kosong: ${passed}/5 lulus`);
