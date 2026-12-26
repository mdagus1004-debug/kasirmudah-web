// Tes UI-SEMUA-3e: tampil bertahap bersama (.riwayat-lipat / KMRiwayatLipat) untuk seluruh daftar terlipat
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

function loadHelper() {
  const win = {};
  const ctx = vm.createContext({ window: win, Number, Math, isFinite });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  return win.KMRiwayatLipat;
}

await test('1. KMRiwayatLipat: 0, 5, 12, tepat 50, dan 230 baris bertahap (5 -> 50 -> 100 -> 150 -> 200 -> 230 -> Tutup -> 5)', () => {
  const RL = loadHelper();
  assert.equal(RL.AWAL, 5);
  assert.equal(RL.TAHAP, 50);

  // 0 baris
  let st = RL.hitung(0, 0, 5, ttFn);
  assert.equal(st.kosong, true);
  assert.equal(st.barHidden, true);
  assert.equal(st.aksiHidden, true);
  assert.equal(st.meta, '');

  // 5 baris (tidak perlu dilipat)
  st = RL.hitung(5, 5, 5, ttFn);
  assert.equal(st.aksiHidden, true);
  assert.equal(st.showToggle, false);
  assert.equal(st.showClose, false);
  assert.equal(st.limit, 5);
  assert.equal(st.meta, 'Menampilkan 5 dari 5');

  // 12 baris: 5 -> Lihat semua -> 12 (hanya Tutup) -> Tutup -> 5
  st = RL.hitung(12, 12, 5, ttFn);
  assert.equal(st.aksiHidden, false);
  assert.equal(st.showToggle, true);
  assert.equal(st.toggleText, 'Lihat semua');
  assert.equal(st.showClose, false);
  assert.equal(st.limit, 5);
  assert.equal(st.meta, 'Menampilkan 5 dari 12');

  let cur = RL.lanjut(5);
  assert.equal(cur, 50);
  st = RL.hitung(12, 12, cur, ttFn);
  assert.equal(st.limit, 12);
  assert.equal(st.showToggle, false);
  assert.equal(st.showClose, true);
  assert.equal(st.closeText, 'Tutup');
  assert.equal(st.meta, 'Menampilkan 12 dari 12');

  cur = RL.tutup();
  assert.equal(cur, 5);

  // Tepat 50 baris: 5 -> Lihat semua -> 50 (tombol Tampilkan lagi tidak muncul, hanya Tutup)
  st = RL.hitung(50, 50, 5, ttFn);
  assert.equal(st.toggleText, 'Lihat semua');
  assert.equal(st.showClose, false);
  st = RL.hitung(50, 50, RL.lanjut(5), ttFn);
  assert.equal(st.limit, 50);
  assert.equal(st.hasMore, false);
  assert.equal(st.showToggle, false);
  assert.equal(st.showClose, true);
  assert.equal(st.meta, 'Menampilkan 50 dari 50');

  // 230 baris: 5 -> 50 -> 100 -> 150 -> 200 -> 230 -> Tutup -> 5
  cur = 5;
  const expected = [
    { limit: 5, showToggle: true, toggleText: 'Lihat semua', showClose: false, meta: 'Menampilkan 5 dari 230' },
    { limit: 50, showToggle: true, toggleText: 'Tampilkan lagi', showClose: true, meta: 'Menampilkan 50 dari 230' },
    { limit: 100, showToggle: true, toggleText: 'Tampilkan lagi', showClose: true, meta: 'Menampilkan 100 dari 230' },
    { limit: 150, showToggle: true, toggleText: 'Tampilkan lagi', showClose: true, meta: 'Menampilkan 150 dari 230' },
    { limit: 200, showToggle: true, toggleText: 'Tampilkan lagi', showClose: true, meta: 'Menampilkan 200 dari 230' },
    { limit: 230, showToggle: false, toggleText: 'Lihat semua', showClose: true, meta: 'Menampilkan 230 dari 230' },
  ];
  for (let i = 0; i < expected.length; i++) {
    st = RL.hitung(230, 230, cur, ttFn);
    assert.equal(st.limit, expected[i].limit);
    assert.equal(st.showToggle, expected[i].showToggle);
    assert.equal(st.toggleText, expected[i].toggleText);
    assert.equal(st.showClose, expected[i].showClose);
    assert.equal(st.meta, expected[i].meta);
    cur = RL.lanjut(cur);
  }
  cur = RL.tutup();
  st = RL.hitung(230, 230, cur, ttFn);
  assert.equal(st.limit, 5);
  assert.equal(st.toggleText, 'Lihat semua');
  assert.equal(st.showClose, false);
  assert.equal(st.meta, 'Menampilkan 5 dari 230');

  // Pencarian tanpa hasil
  st = RL.hitung(230, 0, 100, ttFn);
  assert.equal(st.cariKosong, true);
  assert.equal(st.barHidden, false);
  assert.equal(st.aksiHidden, true);
  assert.equal(st.meta, 'Menampilkan 0 dari 230');
});

await test('2. Semua daftar memakai pola bersama KMRiwayatLipat (tidak ada logika lipat per daftar)', () => {
  for (const f of ['bos.js', 'bos-stok.js', 'bos-grow.js', 'bos-absensi.js', 'bos-supplier.js', 'bos-akun-uang.js', 'bos-biaya.js', 'bos-einvoice.js', 'bayar-lisensi.js']) {
    const src = read(f);
    assert.ok(src.includes('KMRiwayatLipat'), `${f} wajib memakai helper bersama KMRiwayatLipat`);
  }
  const bosHtml = read('bos.html');
  assert.ok(bosHtml.includes('<script src="riwayat-lipat.js?v=1"></script>'), 'bos.html wajib memuat riwayat-lipat.js?v=1');
  assert.equal((bosHtml.match(/class="btn-ghost riwayat-lipat-close"/g) || []).length, 9, 'bos.html wajib memiliki 9 tombol Tutup .riwayat-lipat-close');
  for (const f of ['perpanjang.html', 'tambahan.html']) {
    const h = read(f);
    assert.ok(h.includes('<script src="riwayat-lipat.js?v=1"></script>'), `${f} wajib memuat riwayat-lipat.js?v=1`);
    assert.equal((h.match(/class="btn-ghost riwayat-lipat-close"/g) || []).length, 1, `${f} wajib memiliki 1 tombol Tutup .riwayat-lipat-close`);
  }
  const sw = read('sw.js');
  assert.ok(sw.includes("const CACHE = 'kasirmudah-v68';"), 'sw.js wajib kasirmudah-v68');
  assert.ok(sw.includes("'riwayat-lipat.js?v=1'"), 'sw.js wajib mem-precache riwayat-lipat.js?v=1');
});

await test('3. style.css menjaga tombol Tutup & Lihat semua/Tampilkan lagi >= 40px di HP dan keterangan ringkas', () => {
  const css = read('style.css');
  assert.ok(css.includes('.riwayat-lipat-close[hidden]'));
  assert.ok(css.includes('.riwayat-lipat-toggle[hidden]'));
  const mobileIdx = css.indexOf('@media(max-width:719px){', css.indexOf('.riwayat-lipat-toggle{'));
  const mobileBlock = css.slice(mobileIdx, css.indexOf('}\n\n/* =', mobileIdx) > -1 ? css.indexOf('}\n\n/* =', mobileIdx) : css.length);
  assert.ok(/\.riwayat-lipat-close,\s*\.riwayat-lipat-toggle\s*\{[^}]*min-height:\s*40px/i.test(mobileBlock), 'Tombol Tutup & Toggle wajib min-height:40px di HP');
  assert.ok(/\.riwayat-lipat-meta\s*\{[^}]*font-size:\s*11\.5px/i.test(mobileBlock), 'Keterangan jumlah di HP wajib ringkas');
});

await test('4. Integrasi #orderTerbaru (bos.js) 230 baris: bertahap 5 -> 50 -> 100 -> 150 -> 200 -> 230, cari penuh & reset tahap', () => {
  const bosJs = read('bos.js');
  const start = bosJs.indexOf('const ORDER_TERBARU_LIPAT_LIMIT = 5;');
  const end = bosJs.indexOf("if(typeof window !== 'undefined'){", start);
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
  vm.runInContext(read('riwayat-lipat.js'), ctx);
  vm.runInContext(bosJs.slice(start, end), ctx);

  ctx.__sample = Array.from({ length: 230 }, (_, idx) => {
    const i = idx + 1;
    return {
      grup: `G-${i}`,
      items: [{
        meja: i === 210 ? 'Meja Khusus 210' : `Meja ${i}`,
        menu: i <= 120 ? 'Teh Tarik Promo' : `Menu ${i}`,
        qty: 1,
        total: 10,
        status: 'selesai',
        bayar: 'Tunai',
        no_struk: `STR-${String(i).padStart(4, '0')}`,
        created: '2026-02-01 12:00',
      }],
    };
  });
  vm.runInContext('_orderTerbaruGroups = __sample;', ctx);
  ctx.renderOrderTerbaruBos();

  const countRows = () => (dom.orderTerbaru.innerHTML.match(/riwayat-lipat-item/g) || []).length;
  assert.equal(countRows(), 5);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 5 dari 230');
  assert.equal(dom.btnToggleOrderTerbaru.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupOrderTerbaru.hidden, true);

  for (const exp of [50, 100, 150, 200]) {
    ctx.toggleLipatOrderTerbaruBos();
    assert.equal(countRows(), exp);
    assert.equal(dom.metaOrderTerbaru.textContent, `Menampilkan ${exp} dari 230`);
    assert.equal(dom.btnToggleOrderTerbaru.hidden, false);
    assert.equal(dom.btnToggleOrderTerbaru.textContent, 'Tampilkan lagi');
    assert.equal(dom.btnTutupOrderTerbaru.hidden, false);
  }
  ctx.toggleLipatOrderTerbaruBos();
  assert.equal(countRows(), 230);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 230 dari 230');
  assert.equal(dom.btnToggleOrderTerbaru.hidden, true);
  assert.equal(dom.btnTutupOrderTerbaru.hidden, false);

  // Tutup kembali ke 5
  ctx.tutupLipatOrderTerbaruBos();
  assert.equal(countRows(), 5);
  assert.equal(dom.btnToggleOrderTerbaru.hidden, false);
  assert.equal(dom.btnToggleOrderTerbaru.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupOrderTerbaru.hidden, true);

  // Cari baris di luar 5 baris awal (index 210)
  ctx.cariOrderTerbaruBos('meja khusus 210');
  assert.equal(countRows(), 1);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 1 dari 1');
  assert.equal(dom.aksiLipatOrderTerbaru.hidden, true);

  // Hasil pencarian 120 baris -> bertahap 5 -> 50 -> 100 -> 120
  ctx.cariOrderTerbaruBos('teh tarik promo');
  assert.equal(countRows(), 5);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 5 dari 120');
  ctx.toggleLipatOrderTerbaruBos();
  assert.equal(countRows(), 50);
  assert.equal(dom.btnToggleOrderTerbaru.textContent, 'Tampilkan lagi');
  ctx.toggleLipatOrderTerbaruBos();
  assert.equal(countRows(), 100);
  assert.equal(dom.btnToggleOrderTerbaru.textContent, 'Tampilkan lagi');

  // Mengganti kata kunci mengembalikan ke tahap awal (5 baris)
  ctx.cariOrderTerbaruBos('teh tarik');
  assert.equal(countRows(), 5);
  assert.equal(dom.metaOrderTerbaru.textContent, 'Menampilkan 5 dari 120');
  assert.equal(dom.btnToggleOrderTerbaru.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupOrderTerbaru.hidden, true);
});

await test('5. Integrasi #listLog, #listRiwayatStokSemua, #listPembelianBos, #statusListBox bertahap & reset kata kunci', async () => {
  // #listLog
  {
    const bosJs = read('bos.js');
    const slice = bosJs.slice(bosJs.indexOf('const RIWAYAT_LIPAT_LIMIT = 5;'), bosJs.indexOf('function toggleDapurStaf(){'));
    const dom = { listLog: makeEl(), barCariLog: makeEl(), aksiLipatLog: makeEl(), btnToggleLog: makeEl(), btnTutupLog: makeEl(), metaLogAktivitas: makeEl() };
    const logs = Array.from({ length: 120 }, (_, i) => ({ $id: `l${i}`, aksi: 'LUNAS', detail: i === 115 ? 'TARGET-LOG-115' : `Log ${i}`, oleh: 'BOS', $createdAt: '2026-01-01T00:00:00.000Z' }));
    const ctx = vm.createContext({
      document: { getElementById: (id) => dom[id] || null },
      apiPost: async () => ({ ok: true, rows: logs }),
      KODE: 'KM-DEMO', TT: ttFn, esc: escFn,
      localeTanggalBos: () => 'id-ID', tzWarung: () => 'Asia/Jakarta',
      Date, String, Array, Number, Math, isFinite,
    });
    vm.runInContext(read('riwayat-lipat.js'), ctx);
    vm.runInContext(slice, ctx);
    await ctx.loadLogs();
    assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
    ctx.toggleLipatLog();
    assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 50);
    assert.equal(dom.btnToggleLog.textContent, 'Tampilkan lagi');
    ctx.cariLogAktivitas('target-log-115');
    assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
    assert.ok(dom.listLog.innerHTML.includes('TARGET-LOG-115'));
    ctx.cariLogAktivitas('lunas');
    assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  }

  // #listRiwayatStokSemua
  {
    const dom = { listRiwayatStokSemua: makeEl(), barCariRiwayatStokSemua: makeEl(), aksiLipatRiwayatStokSemua: makeEl(), btnToggleRiwayatStokSemua: makeEl(), btnTutupRiwayatStokSemua: makeEl(), metaRiwayatStokSemua: makeEl() };
    const win = {};
    const ctx = vm.createContext({
      window: win, document: { getElementById: (id) => dom[id] || null },
      apiPost: async () => ({ ok: true, rows: [] }), KODE: 'KM', TT: ttFn, esc: escFn,
      formatAngkaStok: (n) => String(n), formatWaktuRiwayatStok: (s) => s, labelSatuanLayar: (s) => s,
      normalisasiSatuanLayar: (s) => s, SATUAN_BAHAN_INFO: {}, SATUAN_BAHAN_LIST: [], BASIS_SCALE_DIGITS_LAYAR: 6,
      stokRuangRows: [], stokBahanRows: [], db: { menus: [] }, FM: fmFn,
      tampilFeedbackBos: () => {}, tanganiErrorBos: () => {}, renderRakit: () => {}, hitungOmset: () => {}, loadAll: async () => {},
      setBtnBusy: () => {}, resolveActionBtn: () => null, parseHargaInputBos: Number,
      Date, String, Array, Number, Boolean, Object, Map, Set, Promise, Math, BigInt, isFinite,
    });
    vm.runInContext(read('riwayat-lipat.js'), ctx);
    vm.runInContext(read('bos-stok.js'), ctx);
    const rows = Array.from({ length: 65 }, (_, i) => ({ id: `h${i}`, nama_menu: `Menu ${i}`, jenis: 'masuk', qty: 1, stok_sesudah: i, sebab: i === 60 ? 'STOK-UNIK-60' : 'rutin', created_at: '2026-01-01T00:00:00.000Z' }));
    vm.runInContext('stokRiwayatSemuaRows = ' + JSON.stringify(rows), ctx);
    win.renderRiwayatStokSemua();
    assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 5 dari 65');
    win.toggleLipatRiwayatStokSemua();
    assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 50 dari 65');
    assert.equal(dom.btnToggleRiwayatStokSemua.textContent, 'Tampilkan lagi');
    win.toggleLipatRiwayatStokSemua();
    assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 65 dari 65');
    assert.equal(dom.btnToggleRiwayatStokSemua.hidden, true);
    win.cariRiwayatStokSemua('stok-unik-60');
    assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  }

  // #listPembelianBos
  {
    const src = read('bos-supplier.js');
    const slice = 'const PEMBELIAN_LIPAT_LIMIT = 5;\n' + src.slice(src.indexOf('function teksCariPembelianBos(n){'), src.indexOf('async function muatPembelianBos(){'));
    const dom = { listPembelianBos: makeEl(), barCariPembelianBos: makeEl(), aksiLipatPembelianBos: makeEl(), metaPembelianBos: makeEl(), btnTogglePembelianBos: makeEl(), btnTutupPembelianBos: makeEl() };
    const rows = Array.from({ length: 55 }, (_, i) => ({
      id: `p${i}`, nomor: `PMB-${i}`, tanggal: '2026-02-01', supplier_nama: i === 53 ? 'PT Khusus 53' : `Sup ${i}`,
      status: 'aktif', status_bayar: 'lunas', cara_bayar: 'lunas', total: 10, dibayar: 10, sisa: 0, sisa_sen: 0, jumlah_bayar_aktif: 0, items: [], pembayaran: [],
    }));
    const ctx = vm.createContext({
      document: { getElementById: (id) => dom[id] || null }, esc: escFn, FM: fmFn, TT: ttFn,
      labelSatuanLayar: (s) => s, formatAngkaStok: String, _labelStatusBayar: String, _labelMetodeBayar: String,
      pembelianBosRows: rows, _pembelianBosExpanded: 5, _pembelianBosQuery: '',
      Array, String, Number, Boolean, Math, isFinite,
    });
    vm.runInContext(read('riwayat-lipat.js'), ctx);
    vm.runInContext(slice, ctx);
    ctx.renderPembelianBos();
    assert.equal(dom.metaPembelianBos.textContent, 'Menampilkan 5 dari 55');
    ctx.toggleLipatPembelianBos();
    assert.equal(dom.metaPembelianBos.textContent, 'Menampilkan 50 dari 55');
    assert.equal(dom.btnTogglePembelianBos.textContent, 'Tampilkan lagi');
    ctx.cariPembelianBos('pt khusus 53');
    assert.equal((dom.listPembelianBos.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  }

  // #statusListBox
  {
    const src = read('bayar-lisensi.js');
    const start = src.indexOf('function teksCariStatusBayarOrder(o){');
    const end = src.indexOf('function tutupLipatStatusBayarLisensi(){', start);
    const slice = src.slice(start, src.indexOf('}', end) + 1);
    const dom = { statusListBox: makeEl(), barCariStatusBayar: makeEl(), aksiLipatStatusBayar: makeEl(), metaStatusBayar: makeEl(), btnToggleStatusBayar: makeEl(), btnTutupStatusBayar: makeEl() };
    const orders = Array.from({ length: 60 }, (_, i) => ({
      id: `o${i}`, nomor_pesanan: `ORD-${i}`, paket: i === 58 ? 'Paket Khusus 58' : 'Bulanan', harga_paket: 30, mata_uang: 'RM', status: 'Selesai', diajukan_pada: '2026-02-01',
    }));
    const ctx = vm.createContext({
      document: { getElementById: (id) => dom[id] || null }, esc: escFn, TT: ttFn,
      getBayarCfg: () => ({ emptyOrderMsgKey: 'prp_belum_ada_pesanan', emptyOrderMsgFb: 'Belum ada.' }),
      formatPaketOrder: (o) => o.paket, formatHargaDisplay: (h, c) => `${c} ${h}`, formatWaktuMY: String,
      labelStatusBayar: String, badgeClass: () => 'ok', buildAdminContactHtml: () => '', CURRENCY: 'RM',
      STATUS_BAYAR_LIPAT_LIMIT: 5, _statusBayarExpanded: 5, _statusBayarQuery: '', _statusBayarLastLabel: '',
      _lastCheckLabel: '', _pendingCancelOrderId: null, _cachedOrders: orders,
      Array, String, Number, Boolean, Math, isFinite,
    });
    vm.runInContext(read('riwayat-lipat.js'), ctx);
    vm.runInContext(slice, ctx);
    ctx.renderStatusBayarListBox(orders);
    assert.equal(dom.metaStatusBayar.textContent, 'Menampilkan 5 dari 60');
    ctx.toggleLipatStatusBayarLisensi();
    assert.equal(dom.metaStatusBayar.textContent, 'Menampilkan 50 dari 60');
    assert.equal(dom.btnToggleStatusBayar.textContent, 'Tampilkan lagi');
    ctx.cariStatusBayarLisensi('paket khusus 58');
    assert.equal((dom.statusListBox.innerHTML.match(/status-item riwayat-lipat-item/g) || []).length, 1);
  }
});

console.log(`HASIL ui-semua-3e-riwayat-bertahap: ${passed}/5 lulus`);
