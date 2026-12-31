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
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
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

function createBaseCtx(dom, extra = {}) {
  const lipatSrc = read('riwayat-lipat.js');
  const win = {
    getMenuVarianList: () => [],
    getStatusOrderMap: () => ({}),
    getOfflineQueue: () => [],
    MAX_OFFLINE_RETRIES: 5,
    getQuickNotes: () => ['Pedas'],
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
    localStorage: { getItem: () => '', setItem: () => {} },
    navigator: { onLine: true },
    window: win,
    document: {
      body: makeEl(),
      getElementById: (id) => dom[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    TT: (_k, def) => def,
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    escAttr: (s) => String(s ?? '').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    FM: (v) => 'RM' + (Number(v) || 0).toFixed(2),
    tzWarung: () => 'Asia/Kuala_Lumpur',
    formatWaktuRiwayatStok: () => '01 Jan 10:00',
    formatWaktuLogBos: () => '01 Jan 10:00',
    formatJamAbsenBos: () => '09:00',
    formatDurasiAbsenBos: () => '8j',
    formatAngkaStok: (n) => String(n),
    tanggalJakarta: () => '2026-01-01',
    labelJenisPergerakanStok: (j) => String(j || ''),
    tagClassJenisStok: () => '',
    hitungRingkasanStok: () => ({ habis: 0, menipis: 0, aman: 0 }),
    updatePreviewRincian: () => {},
    renderFilterSupplierPembelian: () => {},
    isTierTrial: () => false,
    isTierRm99: () => false,
    terapkanVisibilitasBtnLockBos: () => {},
    fmtMaxKuota: (v) => String(v),
    toggleDapurStaf: () => {},
    updateCekOtomatis: () => {},
    getMenuImg: () => '',
    defaultMenuSvg: () => '',
    isMenuContoh: () => false,
    syncTombolMenuContoh: () => {},
    bindMenuFormPreviewListeners: () => {},
    onChangeCaraStokMenu: () => {},
    hitungInfoMarginMenuBos: () => null,
    renderBadgeMarginMenuBos: () => '',
    updateBadgeKeranjangKasir: () => {},
    getActiveSaluranObjKasir: () => null,
    renderSaluranSelectorKasir: () => {},
    updateKasirStickyCta: () => {},
    hargaDiskonMenuKasir: (m) => ({ hAkhir: m.h, hAsli: m.h, disc: 0 }),
    stokSisaKasir: (n) => 10,
    getVarianForMenuKasir: () => [],
    getMenuImgKasir: () => '',
    defaultMenuSvgKasir: () => '',
    renderPendingQrKasir: () => {},
    tampilInfoPajakKasir: () => {},
    daftarMetodeBayarKasir: () => ['Tunai'],
    ...extra,
  };
  win.document = ctx.document;
  vm.createContext(ctx);
  vm.runInContext(lipatSrc, ctx);
  ctx.KMRiwayatLipat = win.KMRiwayatLipat;
  return ctx;
}

await test('1. CSS .riwayat-lipat-kosong & tombol aksi >= 40px di mobile, sw.js kasirmudah-v79', () => {
  const css = read('style.css');
  assert.match(css, /\.riwayat-lipat-kosong\s*\{[^}]*display:\s*flex/i);
  assert.match(css, /\.riwayat-lipat-kosong\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/i);
  assert.match(css, /\.riwayat-lipat-kosong-btn\s*\{/);
  const baseStart = css.indexOf('\n.riwayat-lipat-kosong{');
  assert.ok(baseStart >= 0, '.riwayat-lipat-kosong harus ada');
  const mediaStart = css.indexOf('@media(max-width:719px)', baseStart);
  assert.ok(mediaStart >= 0, '@media(max-width:719px) riwayat-lipat harus ada');
  const mediaSlice = css.slice(mediaStart, mediaStart + 900);
  assert.match(mediaSlice, /\.riwayat-lipat-kosong-btn\s*\{[^}]*min-height:\s*40px/i, 'Tombol aksi keadaan kosong mobile wajib min-height:40px');
  assert.match(mediaSlice, /\.riwayat-lipat-toggle\s*\{[^}]*min-height:\s*40px/i, 'Aturan toggle mobile wajib tetap ada');
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v79';"), 'CACHE sw.js wajib kasirmudah-v79');
});

await test('2. Bos Kelola Menu (sebelumnya kosong tanpa teks): #listDapur, #listMenu, #listMeja, #listStaf', () => {
  const bosJs = read('bos.js');
  const dom = {
    countDapur: makeEl(),
    countMenu: makeEl(),
    countMeja: makeEl(),
    countStaf: makeEl(),
    infoJatahDapur: makeEl(),
    infoJatahStaf: makeEl(),
    infoJatahMeja: makeEl(),
    listDapur: makeEl(),
    listMenu: makeEl(),
    listMeja: makeEl(),
    listStaf: makeEl(),
    inMenuDapur: makeEl(),
  };
  const ctx = createBaseCtx(dom, {
    KODE: 'TEST1',
    JATAH: { maxDapur: 2, maxMenu: 50, maxMeja: 20, maxPelayan: 5, maxKasir: 2, maxStafDapur: 3 },
    db: { dapurs: [], menus: [], mejas: [], stafs: [] },
    renderBarisVarianForm: () => {},
    syncMenuFormModeUI: () => {},
  });
  vm.runInContext(extractFunction(bosJs, 'renderRakit'), ctx);
  ctx.renderRakit();

  assert.ok(dom.listDapur.innerHTML.includes('riwayat-lipat-kosong') && dom.listDapur.innerHTML.includes('Belum ada dapur.'));
  assert.ok(dom.listDapur.innerHTML.includes('di atas') && !dom.listDapur.innerHTML.includes('riwayat-lipat-kosong-btn'));
  assert.ok(dom.listMenu.innerHTML.includes('riwayat-lipat-kosong') && dom.listMenu.innerHTML.includes('Belum ada menu.'));
  assert.ok(dom.listMenu.innerHTML.includes('di atas') && !dom.listMenu.innerHTML.includes('riwayat-lipat-kosong-btn'));
  assert.ok(dom.listMeja.innerHTML.includes('riwayat-lipat-kosong') && dom.listMeja.innerHTML.includes('Belum ada meja.'));
  assert.ok(dom.listMeja.innerHTML.includes('di atas') && !dom.listMeja.innerHTML.includes('riwayat-lipat-kosong-btn'));
  assert.ok(dom.listStaf.innerHTML.includes('riwayat-lipat-kosong') && dom.listStaf.innerHTML.includes('Belum ada staf.'));
  assert.ok(dom.listStaf.innerHTML.includes('di atas') && !dom.listStaf.innerHTML.includes('riwayat-lipat-kosong-btn'));
});

await test('3. Bos Dashboard & Log membedakan kosong data vs pencarian tidak ketemu (bukan "-" lagi)', () => {
  const bosJs = read('bos.js');
  assert.ok(!bosJs.includes(`document.getElementById('menuSepiList').innerHTML = sepi.length ? sepi.map(n => \`<div class="item"><b>\${esc(n)}</b><span class="muted">0x</span></div>\`).join('') : '<p class="muted">-</p>';`));
  assert.ok(!bosJs.includes(`}).join('') : '<p class="muted">-</p>');`));

  const dom = {
    listLog: makeEl(),
    barCariLog: makeEl(),
    aksiLipatLog: makeEl(),
    btnToggleLog: makeEl(),
    btnTutupLog: makeEl(),
    metaLogAktivitas: makeEl(),
    orderTerbaru: makeEl(),
    barCariOrderTerbaru: makeEl(),
    aksiLipatOrderTerbaru: makeEl(),
    metaOrderTerbaru: makeEl(),
    btnToggleOrderTerbaru: makeEl(),
    btnTutupOrderTerbaru: makeEl(),
  };
  const ctx = createBaseCtx(dom, {
    _logRowsCache: [],
    _logQuery: '',
    _logExpanded: false,
    teksCariLogBos: (x) => String(x.aksi || '').toLowerCase(),
    _orderTerbaruGroups: [],
    _orderTerbaruQuery: '',
    _orderTerbaruExpanded: false,
    teksCariOrderTerbaruGrp: (g) => String(g.meja || '').toLowerCase(),
  });
  vm.runInContext(extractFunction(bosJs, 'renderLogAktivitas'), ctx);
  vm.runInContext(extractFunction(bosJs, 'renderOrderTerbaruBos'), ctx);

  ctx.renderLogAktivitas();
  assert.ok(dom.listLog.innerHTML.includes('Belum ada aktivitas.'));
  assert.ok(!dom.listLog.innerHTML.includes('kata kunci'));

  ctx._logRowsCache = [{ aksi: 'LOGIN', detail: 'ok', oleh: 'Bos', $createdAt: '2026-01-01T00:00:00Z' }];
  ctx._logQuery = 'tidakada';
  ctx.renderLogAktivitas();
  assert.ok(dom.listLog.innerHTML.includes('Tidak ada aktivitas yang cocok'));
  assert.ok(dom.listLog.innerHTML.includes('kata kunci'));

  ctx.renderOrderTerbaruBos();
  assert.ok(dom.orderTerbaru.innerHTML.includes('Belum ada pesanan pada periode ini.'));
  assert.ok(!dom.orderTerbaru.innerHTML.includes('kata kunci'));

  ctx._orderTerbaruGroups = [{ grup: '', meja: 'Meja 1', items: [{ meja: 'Meja 1', menu: 'Kopi', qty: 1, total: 5, status: 'selesai', created: '2026-01-01' }] }];
  ctx._orderTerbaruQuery = 'zzzz';
  ctx.renderOrderTerbaruBos();
  assert.ok(dom.orderTerbaru.innerHTML.includes('Tidak ada pesanan yang cocok'));
  assert.ok(dom.orderTerbaru.innerHTML.includes('kata kunci'));
});

await test('4. Bos Stok, Supplier, Akun Uang, Biaya, Absensi memakai .riwayat-lipat-kosong + tombol aksi yang sudah ada', () => {
  const stokSrc = read('bos-stok.js');
  const supSrc = read('bos-supplier.js');
  const akunSrc = read('bos-akun-uang.js');
  const biayaSrc = read('bos-biaya.js');
  const absSrc = read('bos-absensi.js');

  assert.ok(stokSrc.includes('riwayat-lipat-kosong-btn" onclick="gantiTabBos(\\\'rakit\\\')"'));
  assert.ok(stokSrc.includes('riwayat-lipat-kosong-btn" onclick="bukaSheetBahanBaru()"'));
  assert.ok(supSrc.includes('riwayat-lipat-kosong-btn" onclick="bukaModalSupplier()"'));
  assert.ok(supSrc.includes('riwayat-lipat-kosong-btn" onclick="bukaModalPembelian()"'));
  assert.ok(akunSrc.includes('riwayat-lipat-kosong-btn" onclick="bukaModalAkunUang()"'));
  assert.ok(biayaSrc.includes('riwayat-lipat-kosong-btn" onclick="bukaModalBiaya()"'));

  const dom = {
    listStokMenu: makeEl(),
    inCariStok: makeEl(),
    stokCountHabis: makeEl(),
    stokCountMenipis: makeEl(),
    stokCountAman: makeEl(),
    listBahanStok: makeEl(),
    inCariBahan: makeEl(),
    listSupplierBos: makeEl(),
    listHutangSupplierBos: makeEl(),
    htgTotalSaldo: makeEl(),
    htgTotalSub: makeEl(),
    htgMingguIni: makeEl(),
    htgMingguSub: makeEl(),
    htgLewatSaldo: makeEl(),
    htgLewatSub: makeEl(),
    listAkunUangBos: makeEl(),
    listBiayaBos: makeEl(),
    jadwalHariRows: makeEl(),
  };
  const ctx = createBaseCtx(dom, {
    stokRuangRows: [],
    stokBahanRows: [],
    supplierBosRows: [],
    hutangSuppliersBos: [],
    renderDashboardHutangCard: () => {},
    hutangSummaryBos: { total_hutang: 0, jumlah_nota_belum_lunas: 0, jatuh_tempo_minggu_ini: 0, jumlah_nota_minggu_ini: 0, lewat_jatuh_tempo: 0, jumlah_nota_lewat: 0 },
    akunUangBosRows: [],
    akunSummaryBos: {},
    biayaBosRows: [],
    teksCariBiayaBos: () => '',
    _biayaBosExpanded: false,
    _biayaBosQuery: '',
    jadwalDataBos: { stafs: [] },
  });
  vm.runInContext(extractFunction(stokSrc, 'renderRuangStok'), ctx);
  vm.runInContext(extractFunction(stokSrc, 'renderDaftarBahan'), ctx);
  vm.runInContext(extractFunction(supSrc, 'renderSupplierBos'), ctx);
  vm.runInContext(extractFunction(supSrc, 'renderHutangSupplierBos'), ctx);
  vm.runInContext(extractFunction(akunSrc, 'renderAkunUangBos'), ctx);
  vm.runInContext(extractFunction(biayaSrc, 'renderBiayaListBos'), ctx);
  vm.runInContext(extractFunction(absSrc, 'renderJadwalFormBos'), ctx);

  ctx.renderRuangStok();
  assert.ok(dom.listStokMenu.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listStokMenu.innerHTML.includes("gantiTabBos('rakit')"));

  ctx.stokRuangRows = [{ id: 'm1', nama: 'Nasi Goreng', stok: 5, cara_stok: 'porsi' }];
  dom.inCariStok.value = 'soto';
  ctx.renderRuangStok();
  assert.ok(dom.listStokMenu.innerHTML.includes('kata kunci'));
  assert.ok(!dom.listStokMenu.innerHTML.includes('Belum ada menu.'));

  ctx.renderDaftarBahan();
  assert.ok(dom.listBahanStok.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listBahanStok.innerHTML.includes('bukaSheetBahanBaru()'));

  ctx.renderSupplierBos();
  assert.ok(dom.listSupplierBos.innerHTML.includes('bukaModalSupplier()'));

  ctx.renderHutangSupplierBos();
  assert.ok(dom.listHutangSupplierBos.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listHutangSupplierBos.innerHTML.includes('Tidak ada hutang supplier'));

  ctx.renderAkunUangBos();
  assert.ok(dom.listAkunUangBos.innerHTML.includes('bukaModalAkunUang()'));

  ctx.renderBiayaListBos();
  assert.ok(dom.listBiayaBos.innerHTML.includes('bukaModalBiaya()'));

  ctx.renderJadwalFormBos();
  assert.ok(dom.jadwalHariRows.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.jadwalHariRows.innerHTML.includes('+ Tambah Staf'));
});

await test('5. Kasir: membedakan katalog kosong vs pencarian tidak ketemu + tombol aksi + QR kosong', () => {
  const kasirJs = read('kasir.js');
  const kasirHtml = read('kasir.html');

  assert.match(kasirHtml, /id="kasirQrBayarEmpty"[^>]*class="[^"]*riwayat-lipat-kosong/);

  const dom = {
    isiKeranjangKasir: makeEl(),
    totalKeranjangKasir: makeEl(),
    hematKeranjangKasir: makeEl(),
    listMejaKasirOrder: makeEl(),
    mejaKasirOrderDipilih: makeEl(),
    listMenuKasirOrder: makeEl(),
    cariMenuKasir: makeEl(),
    pilihKasirArea: makeEl(),
    pilihBayarArea: makeEl(),
    listKasir: makeEl(),
    jadwalHariIniList: makeEl(),
    jadwalHariIniMeta: makeEl(),
    kasirDetailBackdrop: makeEl(),
  };
  const ctx = createBaseCtx(dom, {
    KODE: 'TEST1',
    keranjangKasir: [],
    tipeOrderKasir: 'dine',
    mejaOrderKasir: '',
    stafKasirDipilih: '',
    bayarDipilih: 'Tunai',
    mejaDetailAktifKasir: '',
    _loadedOnceKasir: false,
    _tulisKasirView: () => {},
    recalcKasirStickyTotal: () => {},
    db: { mejas: [], menus: [], stafs: [], orders: [] },
  });
  vm.runInContext(extractFunction(kasirJs, 'renderKeranjangKasir'), ctx);
  vm.runInContext(extractFunction(kasirJs, 'renderOrderKasir'), ctx);
  vm.runInContext(extractFunction(kasirJs, 'renderKasir'), ctx);
  vm.runInContext(extractFunction(kasirJs, 'renderJadwalHariIniKasir'), ctx);

  ctx.renderKeranjangKasir();
  assert.ok(dom.isiKeranjangKasir.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.isiKeranjangKasir.innerHTML.includes('Keranjang kosong'));

  ctx.renderOrderKasir();
  assert.ok(dom.listMenuKasirOrder.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listMenuKasirOrder.innerHTML.includes('Belum ada menu tersedia.'));
  assert.ok(!dom.listMenuKasirOrder.innerHTML.includes('Hapus Pencarian'));

  ctx.db.menus = [{ id: 'm1', n: 'Teh Tarik', d: 'Minuman', h: 3, cara_stok: 'porsi' }];
  dom.cariMenuKasir.value = 'pizza';
  ctx.renderOrderKasir();
  assert.ok(dom.listMenuKasirOrder.innerHTML.includes('Menu tidak ditemukan.'));
  assert.ok(dom.listMenuKasirOrder.innerHTML.includes('kata kunci'));
  assert.ok(dom.listMenuKasirOrder.innerHTML.includes('Hapus Pencarian'));

  ctx.renderKasir();
  assert.ok(dom.pilihKasirArea.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listKasir.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.listKasir.innerHTML.includes("setModeKasir('order')"));
  assert.ok(dom.listKasir.innerHTML.includes('+ Buat Pesanan'));

  ctx.renderJadwalHariIniKasir({ rows: [], tanggal: '2026-01-01', nama_hari: 'Kamis' });
  assert.ok(dom.jadwalHariIniList.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.jadwalHariIniList.innerHTML.includes('Tidak ada jadwal kerja hari ini.'));
});

await test('6. Batasan cakupan: tidak menyentuh admin atau file migrasi lokal', () => {
  const adminSrc = read('admin_perpanjang.html');
  assert.ok(!adminSrc.includes('riwayat-lipat-kosong'), 'admin_perpanjang.html tidak boleh diubah');
  const serverSrc = read('server.js');
  assert.ok(serverSrc.includes('express'), 'server.js tetap utuh');
});

console.log(`HASIL ui-semua-4a-keadaan-kosong: ${passed}/6 lulus`);
