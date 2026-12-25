// Tes UI-SEMUA-3d: pola .riwayat-lipat diterapkan ke riwayat bayar/transaksi saja
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function makeEl() {
  const attrs = new Map();
  return {
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k); },
  };
}

const escFn = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const fmFn = (n) => 'RM ' + (Number(n) || 0).toFixed(2);
const ttFn = (_k, d) => d;

await test('1. Struktur HTML: 9 .riwayat-lipat di bos.html, 1 di perpanjang.html & tambahan.html; daftar aktif tidak dilipat', () => {
  const bos = read('bos.html');
  assert.equal((bos.match(/class="riwayat-lipat"/g) || []).length, 9, 'Total 9 blok .riwayat-lipat statis di bos.html');
  for (const id of [
    'riwayatBayarOrderWrap',
    'riwayatBayarBiayaWrap',
    'riwayatBayarEinvoiceWrap',
    'riwayatBayarPembelianWrap',
    'riwayatBayarMutasiWrap',
    'barCariOrderTerbaru', 'inCariOrderTerbaru', 'metaOrderTerbaru', 'aksiLipatOrderTerbaru', 'btnToggleOrderTerbaru',
    'barCariBiayaBos', 'inCariBiayaBos', 'metaBiayaBos', 'aksiLipatBiayaBos', 'btnToggleBiayaBos',
    'barCariMyInvoisLog', 'inCariMyInvoisLog', 'metaMyInvoisLog', 'aksiLipatMyInvoisLog', 'btnToggleMyInvoisLog',
    'barCariPembelianBos', 'inCariPembelianBos', 'metaPembelianBos', 'aksiLipatPembelianBos', 'btnTogglePembelianBos',
    'barCariMutasiAkun', 'inCariMutasiAkun', 'metaMutasiAkun', 'aksiLipatMutasiAkun', 'btnToggleMutasiAkun',
  ]) {
    assert.ok(bos.includes(`id="${id}"`), `bos.html wajib memuat #${id}`);
  }
  assert.ok(!bos.includes('riwayatOrderBelumWrap') && !bos.includes('riwayatHutangWrap'), 'Pesanan aktif & hutang supplier tidak boleh dilipat');

  for (const f of ['perpanjang.html', 'tambahan.html']) {
    const html = read(f);
    assert.equal((html.match(/class="riwayat-lipat"/g) || []).length, 1, `${f} wajib memuat tepat 1 .riwayat-lipat`);
    assert.ok(html.includes('id="riwayatBayarLisensiWrap"'), `${f} wajib memuat #riwayatBayarLisensiWrap`);
    assert.ok(html.includes('id="inCariStatusBayar"') && html.includes('id="btnToggleStatusBayar"'), `${f} wajib memuat kontrol cari & lipat status bayar`);
    assert.ok(html.includes('id="statusListBox"'), `${f} wajib tetap memuat #statusListBox`);
  }
});

await test('2. #orderTerbaru (bos.js): kosong tersembunyi, tanpa batas keras 10, lipat 5/12, cari meja/bayar/no_struk', () => {
  const bosJs = read('bos.js');
  const start = bosJs.indexOf('const ORDER_TERBARU_LIPAT_LIMIT = 5;');
  const end = bosJs.indexOf("if(typeof window !== 'undefined'){", start);
  assert.ok(start > 0 && end > start, 'Blok renderOrderTerbaruBos wajib ditemukan');
  assert.ok(!bosJs.slice(bosJs.indexOf('let hariSorted ='), bosJs.indexOf('let belumGrouped =')).includes('.slice(0, 10)'), 'Batas keras .slice(0, 10) pada #orderTerbaru harus dihapus');

  const dom = {
    orderTerbaru: makeEl(),
    barCariOrderTerbaru: makeEl(),
    aksiLipatOrderTerbaru: makeEl(),
    metaOrderTerbaru: makeEl(),
    btnToggleOrderTerbaru: makeEl(),
    btnTutupOrderTerbaru: makeEl(),
  };
  const ctx = vm.createContext({
    document: { getElementById: (id) => dom[id] || null },
    esc: escFn, FM: fmFn, TT: ttFn,
    tanggalJakarta: (v) => String(v || ''),
    Math, Array, String, Number, Boolean, isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(bosJs.slice(start, end), ctx);

  ctx.renderOrderTerbaruBos();
  assert.ok(dom.orderTerbaru.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.barCariOrderTerbaru.hidden, true);
  assert.equal(dom.aksiLipatOrderTerbaru.hidden, true);

  const sample = [];
  for (let i = 1; i <= 12; i++) {
    sample.push({
      grup: i === 11 ? 'NOTA-KUSUS-11' : '',
      items: [{
        meja: i === 9 ? 'Meja VIP 9' : `Meja ${i}`,
        menu: i === 12 ? 'Laksa Penang' : `Menu ${i}`,
        qty: 1,
        total: 10 + i,
        status: 'selesai',
        bayar: i === 10 ? 'QRIS' : 'Tunai',
        no_struk: i === 12 ? 'STR-0012' : `STR-00${i}`,
        created: `2026-02-01 12:${String(i).padStart(2, '0')}`,
      }],
    });
  }
  ctx.__sample = sample;
  vm.runInContext('_orderTerbaruGroups = __sample;', ctx);
  ctx.renderOrderTerbaruBos();
  assert.equal((dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.barCariOrderTerbaru.hidden, false);
  assert.equal(dom.aksiLipatOrderTerbaru.hidden, false);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 5 dari 12');

  ctx.toggleLipatOrderTerbaruBos();
  assert.equal((dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length, 12, 'Lihat semua wajib menampilkan seluruh 12 baris');
  assert.equal(dom.btnToggleOrderTerbaru.hidden, true);
  assert.equal(dom.btnTutupOrderTerbaru.hidden, false);
  assert.equal(dom.btnTutupOrderTerbaru.textContent, 'Tutup');

  ctx.tutupLipatOrderTerbaruBos();
  assert.equal((dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.btnToggleOrderTerbaru.hidden, false);
  assert.equal(dom.btnTutupOrderTerbaru.hidden, true);

  ctx.cariOrderTerbaruBos('qris');
  assert.equal((dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.orderTerbaru.innerHTML.includes('Meja 10'));

  ctx.cariOrderTerbaruBos('str-0012');
  assert.equal((dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.orderTerbaru.innerHTML.includes('Laksa Penang'));

  ctx.cariOrderTerbaruBos('nota-kusus-11');
  assert.equal((dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);

  ctx.cariOrderTerbaruBos('tidak-ada-xyz');
  assert.ok(dom.orderTerbaru.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.aksiLipatOrderTerbaru.hidden, true);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 0 dari 12');
});

await test('3. #listPembelianBos (bos-supplier.js): kosong, lipat 5/8, jaga tombol aksi & cari supplier/metode/bahan', () => {
  const src = read('bos-supplier.js');
  const start = src.indexOf('const PEMBELIAN_LIPAT_LIMIT = 5;');
  const startFn = src.indexOf('function teksCariPembelianBos(n){');
  const endFn = src.indexOf('async function muatPembelianBos(){');
  assert.ok(start > 0 && startFn > 0 && endFn > startFn, 'Blok renderPembelianBos wajib ditemukan');

  const dom = {
    listPembelianBos: makeEl(),
    barCariPembelianBos: makeEl(),
    aksiLipatPembelianBos: makeEl(),
    metaPembelianBos: makeEl(),
    btnTogglePembelianBos: makeEl(),
    btnTutupPembelianBos: makeEl(),
  };
  const ctx = vm.createContext({
    document: { getElementById: (id) => dom[id] || null },
    esc: escFn, FM: fmFn, TT: ttFn,
    labelSatuanLayar: (s) => s,
    formatAngkaStok: (n) => String(n),
    _labelStatusBayar: (s) => s === 'lunas' ? 'Lunas' : 'Belum Lunas',
    _labelMetodeBayar: (m) => m === 'transfer' ? 'Transfer' : 'Tunai',
    pembelianBosRows: [],
    _pembelianBosExpanded: 5,
    _pembelianBosQuery: '',
    Array, String, Number, Boolean, Math, isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext('const PEMBELIAN_LIPAT_LIMIT = 5;\n' + src.slice(startFn, endFn), ctx);

  ctx.renderPembelianBos();
  assert.ok(dom.listPembelianBos.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.barCariPembelianBos.hidden, true);

  ctx.pembelianBosRows = Array.from({ length: 8 }, (_, idx) => {
    const i = idx + 1;
    return {
      id: `p${i}`,
      nomor: `PMB-00${i}`,
      tanggal: `2026-02-0${i}`,
      supplier_nama: i === 7 ? 'CV Sumber Segar' : `Supplier ${i}`,
      status: 'aktif',
      status_bayar: i === 8 ? 'belum_lunas' : 'lunas',
      cara_bayar: i === 8 ? 'tempo' : 'lunas',
      total: 100 + i,
      dibayar: i === 8 ? 20 : 100 + i,
      sisa: i === 8 ? 80 : 0,
      sisa_sen: i === 8 ? 8000 : 0,
      jumlah_bayar_aktif: i === 8 ? 1 : 0,
      items: [{ bahan_nama: i === 6 ? 'Minyak Sawit' : `Bahan ${i}`, qty: 2, satuan: 'kg', harga_satuan: 50, subtotal: 100 }],
      pembayaran: i === 8 ? [{ id: 'by1', tanggal: '2026-02-08', metode: 'transfer', jumlah: 20, status: 'aktif' }] : [],
    };
  });
  ctx.renderPembelianBos();
  assert.equal((dom.listPembelianBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.aksiLipatPembelianBos.hidden, false);

  ctx.toggleLipatPembelianBos();
  assert.equal((dom.listPembelianBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 8);
  assert.ok(dom.listPembelianBos.innerHTML.includes('bos-btn-32'), 'Tombol Bayar/Batalkan .bos-btn-32 wajib terjaga');
  assert.ok(dom.listPembelianBos.innerHTML.includes('bos-btn-28'), 'Tombol Batal Bayar .bos-btn-28 wajib terjaga');

  ctx.cariPembelianBos('sumber segar');
  assert.equal((dom.listPembelianBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);

  ctx.cariPembelianBos('transfer');
  assert.equal((dom.listPembelianBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listPembelianBos.innerHTML.includes('PMB-008'));

  ctx.cariPembelianBos('minyak sawit');
  assert.equal((dom.listPembelianBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
});

await test('4. #listMutasiAkunBos (bos-akun-uang.js): kosong, lipat 5/7, cari jenis/arah/keterangan & jaga Batal Transfer', () => {
  const src = read('bos-akun-uang.js');
  const start = src.indexOf('function teksCariMutasiAkunBos(m){');
  const end = src.indexOf("if(typeof window !== 'undefined'){", start);
  assert.ok(start > 0 && end > start);

  const dom = {
    listMutasiAkunBos: makeEl(),
    barCariMutasiAkun: makeEl(),
    aksiLipatMutasiAkun: makeEl(),
    metaMutasiAkun: makeEl(),
    btnToggleMutasiAkun: makeEl(),
    btnTutupMutasiAkun: makeEl(),
  };
  const ctx = vm.createContext({
    document: { getElementById: (id) => dom[id] || null },
    esc: escFn, FM: fmFn, TT: ttFn,
    _labelJenisMutasi: (j) => j === 'transfer' ? 'Transfer' : 'Penjualan',
    _mutasiAkunRows: [],
    _mutasiAkunExpanded: 5,
    _mutasiAkunQuery: '',
    Array, String, Number, Boolean, Math, isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext('const MUTASI_LIPAT_LIMIT = 5;\n' + src.slice(start, end), ctx);

  ctx.renderMutasiAkunBos();
  assert.ok(dom.listMutasiAkunBos.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.barCariMutasiAkun.hidden, true);

  ctx._mutasiAkunRows = Array.from({ length: 7 }, (_, idx) => {
    const i = idx + 1;
    return {
      jenis: i === 6 ? 'transfer' : 'penjualan',
      arah: i === 6 ? 'keluar' : 'masuk',
      status: 'aktif',
      tanggal: `2026-02-0${i}`,
      keterangan: i === 7 ? 'Setoran cabang utara' : `Mutasi ${i}`,
      jumlah: 50 + i,
      saldo_berjalan: 500 + i,
      transfer_grup_id: i === 6 ? 'TRF-6' : '',
    };
  });
  ctx.renderMutasiAkunBos();
  assert.equal((dom.listMutasiAkunBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);

  ctx.toggleLipatMutasiAkunBos();
  assert.equal((dom.listMutasiAkunBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 7);
  assert.ok(dom.listMutasiAkunBos.innerHTML.includes('bukaBoxBatalTransfer'), 'Tombol Batal Transfer wajib terjaga');

  ctx.cariMutasiAkunBos('keluar');
  assert.equal((dom.listMutasiAkunBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);

  ctx.cariMutasiAkunBos('cabang utara');
  assert.equal((dom.listMutasiAkunBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
});

await test('5. #listBiayaBos (bos-biaya.js): kosong, lipat 5/7, cari kategori/akun/catatan & jaga tombol Batalkan', () => {
  const src = read('bos-biaya.js');
  const start = src.indexOf('const BIAYA_LIPAT_LIMIT = 5;');
  const end = src.indexOf('function renderLaporanLabaRugiBos(){', start);
  assert.ok(start > 0 && end > start);

  const dom = {
    listBiayaBos: makeEl(),
    barCariBiayaBos: makeEl(),
    aksiLipatBiayaBos: makeEl(),
    metaBiayaBos: makeEl(),
    btnToggleBiayaBos: makeEl(),
    btnTutupBiayaBos: makeEl(),
  };
  const ctx = vm.createContext({
    document: { getElementById: (id) => dom[id] || null },
    esc: escFn, FM: fmFn, TT: ttFn,
    _labelKategoriBiaya: (_k, n) => n || _k,
    biayaBosRows: [],
    Array, String, Number, Boolean, Math, isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(src.slice(start, end), ctx);

  ctx.renderBiayaListBos();
  assert.ok(dom.listBiayaBos.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.barCariBiayaBos.hidden, true);

  ctx.biayaBosRows = Array.from({ length: 7 }, (_, idx) => {
    const i = idx + 1;
    return {
      id: `b${i}`,
      kategori_kode: 'listrik',
      kategori_nama: i === 7 ? 'Listrik Toko' : `Biaya ${i}`,
      akun_nama: i === 6 ? 'Bank Maybank' : 'Kas Laci',
      tanggal: `2026-02-0${i}`,
      catatan: i === 7 ? 'Tagihan TNB' : `Catatan ${i}`,
      jumlah: 40 + i,
      status: 'aktif',
    };
  });
  ctx.renderBiayaListBos();
  assert.equal((dom.listBiayaBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.ok(dom.listBiayaBos.innerHTML.includes('bos-btn-26'), 'Tombol Batalkan .bos-btn-26 wajib terjaga');

  ctx.toggleLipatBiayaBos();
  assert.equal((dom.listBiayaBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 7);

  ctx.cariBiayaBos('maybank');
  assert.equal((dom.listBiayaBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);

  ctx.cariBiayaBos('tnb');
  assert.equal((dom.listBiayaBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
});

await test('6. #myinvoisSubmissionsList (bos-einvoice.js): kosong, lipat 5/7, cari no_struk/status/UUID & jaga Kirim Ulang', () => {
  const src = read('bos-einvoice.js');
  const start = src.indexOf('function teksCariMyInvoisSub(s){');
  const end = src.indexOf('async function muatMyInvoisSubmissionsBos(){', start);
  assert.ok(start > 0 && end > start);

  const dom = {
    myinvoisSubmissionsList: makeEl(),
    barCariMyInvoisLog: makeEl(),
    aksiLipatMyInvoisLog: makeEl(),
    metaMyInvoisLog: makeEl(),
    btnToggleMyInvoisLog: makeEl(),
    btnTutupMyInvoisLog: makeEl(),
  };
  const ctx = vm.createContext({
    document: { getElementById: (id) => dom[id] || null },
    esc: escFn, escAttr: escFn, TT: ttFn,
    _isSafeHttpUrl: () => false,
    myinvoisSubmissionsBos: [],
    _myinvoisLogExpanded: 5,
    _myinvoisLogQuery: '',
    Array, String, Number, Boolean, JSON, Math, isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext('const EINVOICE_LIPAT_LIMIT = 5;\n' + src.slice(start, end), ctx);

  ctx.renderMyInvoisSubmissionsBos([]);
  assert.ok(dom.myinvoisSubmissionsList.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.barCariMyInvoisLog.hidden, true);

  const rows = Array.from({ length: 7 }, (_, idx) => {
    const i = idx + 1;
    return {
      no_struk: `INV-MY-${i}`,
      status: i === 6 ? 'failed' : 'valid',
      mode: 'sandbox',
      uuid: i === 7 ? 'UUID-UNIK-999' : `UUID-${i}`,
      error_message: i === 6 ? 'Timeout LHDN' : '',
    };
  });
  ctx.renderMyInvoisSubmissionsBos(rows);
  assert.equal((dom.myinvoisSubmissionsList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);

  ctx.toggleLipatMyInvoisSubmissionsBos();
  assert.equal((dom.myinvoisSubmissionsList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 7);
  assert.ok(dom.myinvoisSubmissionsList.innerHTML.includes('kirimMyInvoisBos'), 'Tombol Kirim Ulang wajib terjaga');

  ctx.cariMyInvoisSubmissionsBos('uuid-unik-999');
  assert.equal((dom.myinvoisSubmissionsList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);

  ctx.cariMyInvoisSubmissionsBos('failed');
  assert.equal((dom.myinvoisSubmissionsList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
});

await test('7. #statusListBox (bayar-lisensi.js): kosong, lipat 5/8, jaga .status-item & cari nomor_pesanan/paket/status', () => {
  const src = read('bayar-lisensi.js');
  const start = src.indexOf('function teksCariStatusBayarOrder(o){');
  const end = src.indexOf('function tutupLipatStatusBayarLisensi(){', start);
  const endBlock = src.indexOf('}', end) + 1;
  assert.ok(start > 0 && end > start);

  const dom = {
    statusListBox: makeEl(),
    barCariStatusBayar: makeEl(),
    aksiLipatStatusBayar: makeEl(),
    metaStatusBayar: makeEl(),
    btnToggleStatusBayar: makeEl(),
    btnTutupStatusBayar: makeEl(),
  };
  const ctx = vm.createContext({
    document: { getElementById: (id) => dom[id] || null },
    esc: escFn, TT: ttFn,
    getBayarCfg: () => ({ emptyOrderMsgKey: 'prp_belum_ada_pesanan', emptyOrderMsgFb: 'Belum ada pesanan.' }),
    formatPaketOrder: (o) => o.paket || '-',
    formatHargaDisplay: (h, c) => `${c} ${h}`,
    formatWaktuMY: (v) => String(v || ''),
    labelStatusBayar: (s) => s,
    badgeClass: () => 'ok',
    buildAdminContactHtml: () => '',
    CURRENCY: 'RM',
    STATUS_BAYAR_LIPAT_LIMIT: 5,
    _statusBayarExpanded: 5,
    _statusBayarQuery: '',
    _statusBayarLastLabel: '',
    _lastCheckLabel: '',
    _pendingCancelOrderId: null,
    _cachedOrders: [],
    Array, String, Number, Boolean, Math, isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(src.slice(start, endBlock), ctx);

  ctx.renderStatusBayarListBox([]);
  assert.ok(dom.statusListBox.innerHTML.includes('riwayat-lipat-kosong'));
  assert.equal(dom.barCariStatusBayar.hidden, true);

  const orders = Array.from({ length: 8 }, (_, idx) => {
    const i = idx + 1;
    return {
      id: `o${i}`,
      nomor_pesanan: `ORD-00${i}`,
      paket: i === 7 ? 'Tahunan Pro' : `Bulanan ${i}`,
      harga_paket: 30 + i,
      mata_uang: 'RM',
      status: i === 8 ? 'Ditolak' : 'Selesai',
      alasan_tolak: i === 8 ? 'Foto buram' : '',
      diajukan_pada: `2026-02-0${i}`,
    };
  });
  ctx._cachedOrders = orders;
  ctx.renderStatusBayarListBox(orders);
  assert.equal((dom.statusListBox.innerHTML.match(/status-item riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.aksiLipatStatusBayar.hidden, false);

  ctx.toggleLipatStatusBayarLisensi();
  assert.equal((dom.statusListBox.innerHTML.match(/status-item riwayat-lipat-item/g) || []).length, 8);

  ctx.cariStatusBayarLisensi('tahunan pro');
  assert.equal((dom.statusListBox.innerHTML.match(/status-item riwayat-lipat-item/g) || []).length, 1);

  ctx.cariStatusBayarLisensi('ditolak');
  assert.equal((dom.statusListBox.innerHTML.match(/status-item riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.statusListBox.innerHTML.includes('ORD-008'));
});

await test('8. sw.js naik ke kasirmudah-v63', () => {
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v63';"), 'CACHE sw.js wajib kasirmudah-v63');
});

console.log(`HASIL ui-semua-3d-riwayat-bayar: ${passed}/8 lulus`);
