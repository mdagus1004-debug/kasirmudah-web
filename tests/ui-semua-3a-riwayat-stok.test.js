// Tes UI-SEMUA-3a: pola .riwayat-lipat diterapkan ke riwayat stok menu, riwayat stok bahan, dan riwayat stok semua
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

function loadBosStokSandbox(apiHandler) {
  const src = read('bos-stok.js');
  const dom = {
    listStokMenu: makeEl(),
    listBahanStok: makeEl(),
    listRiwayatStokSemua: makeEl(),
    barCariRiwayatStokSemua: makeEl(),
    aksiLipatRiwayatStokSemua: makeEl(),
    btnToggleRiwayatStokSemua: makeEl(),
    btnTutupRiwayatStokSemua: makeEl(),
    metaRiwayatStokSemua: makeEl(),
    stokCountHabis: makeEl(),
    stokCountMenipis: makeEl(),
    stokCountAman: makeEl(),
    inCariStok: makeEl(),
    inCariBahan: makeEl(),
  };
  const win = {};
  const ctx = vm.createContext({
    window: win,
    document: {
      getElementById(id) { return dom[id] || null; },
    },
    apiPost: apiHandler || (async () => ({ ok: true, rows: [] })),
    KODE: 'KM-STOK-TEST',
    TT: (_k, d) => d,
    esc: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    formatAngkaStok: (n) => String(Number(n) || 0),
    formatWaktuRiwayatStok: (iso) => String(iso || ''),
    labelSatuanLayar: (s) => String(s || ''),
    normalisasiSatuanLayar: (s) => String(s || ''),
    SATUAN_BAHAN_INFO: {},
    SATUAN_BAHAN_LIST: [],
    BASIS_SCALE_DIGITS_LAYAR: 6,
    stokRuangRows: [],
    stokBahanRows: [],
    db: { menus: [] },
    FM: (n) => 'RM ' + Number(n || 0).toFixed(2),
    tampilFeedbackBos: () => {},
    tanganiErrorBos: () => {},
    renderRakit: () => {},
    hitungOmset: () => {},
    loadAll: async () => {},
    setBtnBusy: () => {},
    resolveActionBtn: () => null,
    parseHargaInputBos: (v) => Number(v),
    Date,
    String,
    Array,
    Number,
    Boolean,
    Object,
    Map,
    Set,
    Promise,
    Math,
    BigInt,
    isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(src, ctx, { filename: 'bos-stok.js' });
  return { ctx, win, dom, makeEl };
}

function makeStokRows(count, opts = {}) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    out.push({
      id: `hist-${i}`,
      nama_menu: opts.isBahanOnly ? '' : (i === 7 ? 'Nasi Lemak Spesial' : `Menu Ke-${i}`),
      nama_bahan: opts.withBahan && i === 6 ? 'Ayam Kampung' : (opts.isBahanOnly ? 'Gula Pasir' : ''),
      bahan_id: opts.withBahan && i === 6 ? 'bh-1' : (opts.isBahanOnly ? 'bh-gula' : ''),
      is_bahan: Boolean((opts.withBahan && i === 6) || opts.isBahanOnly),
      satuan_bahan: ((opts.withBahan && i === 6) || opts.isBahanOnly) ? 'gram' : '',
      jenis: i % 3 === 0 ? 'penyesuaian' : (i % 2 === 0 ? 'jual' : 'masuk'),
      ref_jenis: i === 6 ? 'kurang_bahan' : (i === 1 ? 'pembelian' : ''),
      qty: i % 2 === 0 ? -2 : 5,
      stok_sesudah: 20 - i,
      sebab: i === 8 ? 'Koreksi fisik pagi' : `Sebab ke-${i}`,
      oleh_nama: 'BOS',
      created_at: new Date(Date.UTC(2026, 0, 1, 10, count - i, 0)).toISOString(),
    });
  }
  return out;
}

await test('1. bos.html menerapkan .riwayat-lipat statis ke log, riwayat stok semua, riwayat Grow, dan riwayat absensi (bukan bayar)', () => {
  const html = read('bos.html');
  assert.equal((html.match(/class="riwayat-lipat"/g) || []).length, 9, 'Total 9 blok .riwayat-lipat statis di bos.html');
  assert.ok(html.includes('id="riwayatStokSemuaWrap"'), 'Harus ada #riwayatStokSemuaWrap');
  assert.ok(html.includes('id="inCariRiwayatStokSemua"'), 'Harus ada pencarian riwayat stok semua');
  assert.ok(html.includes('id="btnToggleRiwayatStokSemua"'), 'Harus ada toggle riwayat stok semua');
  assert.ok(!html.includes('riwayatBayarWrap'), 'Jangan sentuh riwayat bayar');
});

await test('2. Riwayat stok semua kosong tampil ringkas dan sembunyikan bar pencarian & toggle', () => {
  const { win, dom } = loadBosStokSandbox();
  win.renderRiwayatStokSemua();
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('riwayat-lipat-kosong'), 'Pakai kelas .riwayat-lipat-kosong');
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Belum ada riwayat pergerakan stok.'), 'Pesan kosong sesuai');
  assert.equal(dom.barCariRiwayatStokSemua.hidden, true);
  assert.equal(dom.aksiLipatRiwayatStokSemua.hidden, true);
  assert.equal(dom.metaRiwayatStokSemua.textContent, '');
});

await test('3. Riwayat stok semua > 5 baris: tampil 5 terbaru, Lihat semua buka semua, Tutup lipat kembali', () => {
  const { ctx, win, dom } = loadBosStokSandbox();
  vm.runInContext('stokRiwayatSemuaRows = ' + JSON.stringify(makeStokRows(8, { withBahan: true })), ctx);
  win.renderRiwayatStokSemua();

  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Sebab ke-1'));
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Sebab ke-5'));
  assert.ok(!dom.listRiwayatStokSemua.innerHTML.includes('Ayam Kampung'));
  assert.equal(dom.barCariRiwayatStokSemua.hidden, false);
  assert.equal(dom.aksiLipatRiwayatStokSemua.hidden, false);
  assert.equal(dom.btnToggleRiwayatStokSemua.textContent, 'Lihat semua');
  assert.equal(dom.btnToggleRiwayatStokSemua.hidden, false);
  assert.equal(dom.btnTutupRiwayatStokSemua.hidden, true);
  assert.equal(dom.btnToggleRiwayatStokSemua.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 5 dari 8');

  win.toggleLipatRiwayatStokSemua();
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 8);
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Ayam Kampung'));
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Koreksi fisik pagi'));
  assert.equal(dom.btnToggleRiwayatStokSemua.hidden, true);
  assert.equal(dom.btnTutupRiwayatStokSemua.hidden, false);
  assert.equal(dom.btnTutupRiwayatStokSemua.textContent, 'Tutup');
  assert.equal(dom.btnToggleRiwayatStokSemua.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 8 dari 8');

  win.tutupLipatRiwayatStokSemua();
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.btnToggleRiwayatStokSemua.hidden, false);
  assert.equal(dom.btnToggleRiwayatStokSemua.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupRiwayatStokSemua.hidden, true);
});

await test('4. Pencarian riwayat stok semua menemukan nama menu, nama bahan, kata kunci perubahan, dan reset aman', () => {
  const { ctx, win, dom } = loadBosStokSandbox();
  vm.runInContext('stokRiwayatSemuaRows = ' + JSON.stringify(makeStokRows(8, { withBahan: true })), ctx);
  win.renderRiwayatStokSemua();

  // Cari nama menu
  win.cariRiwayatStokSemua('nasi lemak spesial');
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Nasi Lemak Spesial'));
  assert.equal(dom.aksiLipatRiwayatStokSemua.hidden, true);
  assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 1 dari 1');

  // Cari nama bahan
  win.cariRiwayatStokSemua('ayam kampung');
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Ayam Kampung'));

  // Cari kata kunci perubahan (label jenis / ref_jenis)
  win.cariRiwayatStokSemua('kurang bahan');
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Kurang bahan'));

  // Cari sebab
  win.cariRiwayatStokSemua('koreksi fisik');
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Koreksi fisik pagi'));

  // Tidak ada hasil
  win.cariRiwayatStokSemua('xyz-tidak-ada');
  assert.ok(dom.listRiwayatStokSemua.innerHTML.includes('Tidak ada riwayat yang cocok'));
  assert.equal(dom.aksiLipatRiwayatStokSemua.hidden, true);
  assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 0 dari 8');

  // Reset pencarian -> 5 terbaru kembali utuh
  win.cariRiwayatStokSemua('');
  assert.equal((dom.listRiwayatStokSemua.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.aksiLipatRiwayatStokSemua.hidden, false);
  assert.equal(dom.metaRiwayatStokSemua.textContent, 'Menampilkan 5 dari 8');
});

await test('5. Riwayat stok per menu (inline) memakai .riwayat-lipat dan menjaga tombol Tutup .bos-btn-28 (>=40px di HP)', async () => {
  const rowsMenu = makeStokRows(7);
  const { ctx, win, dom, makeEl: mk } = loadBosStokSandbox(async () => ({ ok: true, rows: rowsMenu }));
  ctx.stokRuangRows = [{ id: 'm1', nama: 'Nasi Goreng', stok: 10, cara_stok: 'menu' }];

  await win.toggleRiwayatMenuStok('m1');
  const html = dom.listStokMenu.innerHTML;
  assert.ok(html.includes('id="stokMenuHist_m1"'));
  assert.ok(html.includes('class="btn-ghost bos-btn-28"'), 'Tombol Tutup riwayat menu harus tetap memakai .bos-btn-28');
  assert.ok(html.includes('class="riwayat-lipat" id="wrapMenuHist_m1"'));
  assert.ok(html.includes('id="inMenuHist_m1"'));
  assert.equal((html.match(/riwayat-lipat-item/g) || []).length, 5, 'Awalnya hanya 5 baris terbaru di riwayat menu');
  assert.ok(html.includes('Lihat semua'));

  // Simulasikan DOM terpasang untuk update pencarian/toggle tanpa hilangkan fokus input
  dom.listMenuHist_m1 = mk();
  dom.barMenuHist_m1 = mk();
  dom.aksiMenuHist_m1 = mk();
  dom.metaMenuHist_m1 = mk();
  dom.btnMenuHist_m1 = mk();
  dom.btnTutupMenuHist_m1 = mk();

  win.toggleLipatRiwayatMenuStok('m1');
  assert.equal((dom.listMenuHist_m1.innerHTML.match(/riwayat-lipat-item/g) || []).length, 7);
  assert.equal(dom.btnMenuHist_m1.hidden, true);
  assert.equal(dom.btnTutupMenuHist_m1.hidden, false);
  assert.equal(dom.btnTutupMenuHist_m1.textContent, 'Tutup');
  assert.equal(dom.btnMenuHist_m1.getAttribute('aria-expanded'), 'true');

  win.cariRiwayatMenuStok('m1', 'nasi lemak spesial');
  assert.equal((dom.listMenuHist_m1.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listMenuHist_m1.innerHTML.includes('Sebab ke-7'));
  assert.equal(dom.aksiMenuHist_m1.hidden, true);

  win.cariRiwayatMenuStok('m1', 'terjual');
  assert.ok(dom.listMenuHist_m1.innerHTML.includes('Terjual'));
  assert.ok(!dom.listMenuHist_m1.innerHTML.includes('Masuk'));
});

await test('6. Riwayat stok per bahan (inline) memakai .riwayat-lipat, kosong ringkas, dan menjaga tombol Tutup .bos-btn-28', async () => {
  let rowsBahan = [];
  const { ctx, win, dom, makeEl: mk } = loadBosStokSandbox(async () => ({ ok: true, rows: rowsBahan }));
  ctx.stokBahanRows = [{ id: 'b1', nama: 'Gula Pasir', satuan: 'gram', stok: 500, harga_beli: 12 }];

  // Kosong
  await win.toggleRiwayatBahanStok('b1');
  let html = dom.listBahanStok.innerHTML;
  assert.ok(html.includes('class="btn-ghost bos-btn-28"'));
  assert.ok(html.includes('id="barBahanHist_b1" hidden'), 'Bar pencarian disembunyikan saat riwayat bahan kosong');
  assert.ok(html.includes('id="aksiBahanHist_b1" hidden'), 'Tombol lihat semua disembunyikan saat riwayat bahan kosong');
  assert.ok(html.includes('riwayat-lipat-kosong'));

  // Tutup lalu buka lagi dengan 6 baris
  await win.toggleRiwayatBahanStok('b1');
  rowsBahan = makeStokRows(6, { isBahanOnly: true });
  await win.toggleRiwayatBahanStok('b1');
  html = dom.listBahanStok.innerHTML;
  assert.equal((html.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.ok(html.includes('Lihat semua'));

  dom.listBahanHist_b1 = mk();
  dom.barBahanHist_b1 = mk();
  dom.aksiBahanHist_b1 = mk();
  dom.metaBahanHist_b1 = mk();
  dom.btnBahanHist_b1 = mk();
  dom.btnTutupBahanHist_b1 = mk();

  win.cariRiwayatBahanStok('b1', 'kurang bahan');
  assert.equal((dom.listBahanHist_b1.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listBahanHist_b1.innerHTML.includes('Kurang bahan'));
  assert.equal(dom.metaBahanHist_b1.textContent, 'Menampilkan 1 dari 1');
});

console.log(`HASIL ui-semua-3a-riwayat-stok: ${passed}/6 lulus`);
