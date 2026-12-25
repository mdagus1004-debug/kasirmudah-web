// Tes UI-SEMUA-3b: pola .riwayat-lipat diterapkan ke riwayat keputusan saran Grow (#growListSaranRiwayat)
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

function loadBosGrowSandbox() {
  const src = read('bos-grow.js');
  const dom = {
    growListSaranBaru: makeEl(),
    growListSaranRiwayat: makeEl(),
    barCariGrowSaranRiwayat: makeEl(),
    aksiLipatGrowSaranRiwayat: makeEl(),
    btnToggleGrowSaranRiwayat: makeEl(),
    btnTutupGrowSaranRiwayat: makeEl(),
    metaGrowSaranRiwayat: makeEl(),
    inCariGrowSaranRiwayat: makeEl(),
  };
  const win = {};
  const ctx = vm.createContext({
    window: win,
    document: {
      getElementById(id) { return dom[id] || null; },
    },
    apiPost: async () => ({ ok: true }),
    KODE: 'KM-GROW-TEST',
    TT: (_k, d) => d,
    esc: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    formatWaktuRiwayatStok: (iso) => String(iso || ''),
    tzLabelShort: (z) => String(z || 'WIB'),
    tzWarung: () => 'Asia/Jakarta',
    db: { menus: [] },
    FM: (n) => 'RM ' + Number(n || 0).toFixed(2),
    tampilFeedbackBos: () => {},
    tanganiErrorBos: () => {},
    setBtnBusy: () => {},
    resolveActionBtn: () => null,
    Date,
    String,
    Array,
    Number,
    Boolean,
    Object,
    JSON,
    Math,
    Promise,
    isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(src, ctx, { filename: 'bos-grow.js' });
  return { ctx, win, dom };
}

function makeRiwayatRows(count) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    out.push({
      id: `saran-${i}`,
      judul: i === 7 ? 'Promo Es Teh Sore' : `Saran Bisnis Ke-${i}`,
      status: i % 3 === 0 ? 'diabaikan' : (i % 2 === 0 ? 'selesai' : 'diterima'),
      oleh_nama: i === 8 ? 'Siti Rahayu' : (i === 2 ? 'Budi Santoso' : 'Bos Warung'),
      alasan_abaikan: i % 3 === 0 ? (i === 9 ? 'Stok gula terbatas' : `Alasan abaikan ke-${i}`) : '',
      diputuskan_pada: new Date(Date.UTC(2026, 0, 10, 12, count - i, 0)).toISOString(),
    });
  }
  return out;
}

await test('1. bos.html menerapkan .riwayat-lipat ke #growListSaranRiwayat dan tidak melipat antrean saran aktif atau kartu snapshot Grow', () => {
  const html = read('bos.html');
  assert.equal((html.match(/class="riwayat-lipat"/g) || []).length, 9, 'Total 9 blok .riwayat-lipat statis di bos.html');
  assert.ok(html.includes('id="riwayatGrowSaranWrap"'), 'Harus ada #riwayatGrowSaranWrap');
  assert.ok(html.includes('id="inCariGrowSaranRiwayat"') && html.includes('class="riwayat-lipat-search"'), 'Input pencarian riwayat Grow harus pakai .riwayat-lipat-search');
  assert.ok(html.includes('id="btnToggleGrowSaranRiwayat"') && html.includes('class="btn-ghost riwayat-lipat-toggle"'), 'Tombol lipat riwayat Grow harus pakai .btn-ghost .riwayat-lipat-toggle');
  assert.ok(html.includes('oninput="cariRiwayatSaranGrow(this.value)"'), 'Input harus memanggil cariRiwayatSaranGrow');
  assert.ok(html.includes('onclick="toggleLipatRiwayatSaranGrow()"'), 'Tombol harus memanggil toggleLipatRiwayatSaranGrow');
  assert.ok(!html.includes('riwayatGrowSaranBaruWrap') && !html.includes('riwayatTerlarisWrap'), 'Antrean saran aktif dan daftar snapshot tidak boleh dilipat');
  assert.ok(!html.includes('riwayatBayarWrap'), 'Jangan sentuh riwayat bayar');
});

await test('2. Riwayat keputusan Grow kosong tampil satu baris ringkas dan menyembunyikan pencarian & toggle', () => {
  const { win, dom } = loadBosGrowSandbox();
  win.renderSaranGrow();
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('riwayat-lipat-kosong'), 'Pesan kosong wajib memakai .riwayat-lipat-kosong');
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Belum ada keputusan saran.'), 'Teks kosong harus sesuai');
  assert.equal(dom.barCariGrowSaranRiwayat.hidden, true, 'Bar pencarian disembunyikan saat kosong');
  assert.equal(dom.aksiLipatGrowSaranRiwayat.hidden, true, 'Tombol toggle disembunyikan saat kosong');
  assert.equal(dom.metaGrowSaranRiwayat.textContent, '');
});

await test('3. Riwayat keputusan Grow > 5 baris: tampil 5 terbaru, Lihat semua buka semua, Tutup lipat kembali', () => {
  const { ctx, win, dom } = loadBosGrowSandbox();
  vm.runInContext('growSaranRiwayat = ' + JSON.stringify(makeRiwayatRows(10)), ctx);
  win.renderSaranGrow();

  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5, 'Awalnya hanya 5 baris terbaru yang tampil');
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Saran Bisnis Ke-1'), 'Baris terbaru ke-1 harus tampil');
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Saran Bisnis Ke-5'), 'Baris ke-5 harus tampil');
  assert.ok(!dom.growListSaranRiwayat.innerHTML.includes('Promo Es Teh Sore'), 'Baris ke-7 belum tampil saat terlipat');
  assert.equal(dom.barCariGrowSaranRiwayat.hidden, false);
  assert.equal(dom.aksiLipatGrowSaranRiwayat.hidden, false);
  assert.equal(dom.btnToggleGrowSaranRiwayat.textContent, 'Lihat semua');
  assert.equal(dom.btnToggleGrowSaranRiwayat.hidden, false);
  assert.equal(dom.btnTutupGrowSaranRiwayat.hidden, true);
  assert.equal(dom.btnToggleGrowSaranRiwayat.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.metaGrowSaranRiwayat.textContent, 'Menampilkan 5 dari 10');

  win.toggleLipatRiwayatSaranGrow();
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 10, 'Setelah Lihat semua, semua 10 baris tampil');
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Promo Es Teh Sore'));
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Siti Rahayu'));
  assert.equal(dom.btnToggleGrowSaranRiwayat.hidden, true);
  assert.equal(dom.btnTutupGrowSaranRiwayat.hidden, false);
  assert.equal(dom.btnTutupGrowSaranRiwayat.textContent, 'Tutup');
  assert.equal(dom.btnToggleGrowSaranRiwayat.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.metaGrowSaranRiwayat.textContent, 'Menampilkan 10 dari 10');

  win.tutupLipatRiwayatSaranGrow();
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5, 'Setelah Tutup, kembali 5 baris terbaru');
  assert.equal(dom.btnToggleGrowSaranRiwayat.hidden, false);
  assert.equal(dom.btnToggleGrowSaranRiwayat.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupGrowSaranRiwayat.hidden, true);
  assert.equal(dom.btnToggleGrowSaranRiwayat.getAttribute('aria-expanded'), 'false');
});

await test('4. Pencarian sisi klien menemukan judul, nama, status, alasan, dan menjaga data asli utuh', () => {
  const { ctx, win, dom } = loadBosGrowSandbox();
  vm.runInContext('growSaranRiwayat = ' + JSON.stringify(makeRiwayatRows(10)), ctx);
  win.renderSaranGrow();

  // Cari berdasarkan nama orang
  win.cariRiwayatSaranGrow('siti rahayu');
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Siti Rahayu'));
  assert.equal(dom.aksiLipatGrowSaranRiwayat.hidden, true, 'Toggle disembunyikan bila hasil <= 5');
  assert.equal(dom.metaGrowSaranRiwayat.textContent, 'Menampilkan 1 dari 1');

  // Cari berdasarkan judul saran
  win.cariRiwayatSaranGrow('es teh sore');
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Promo Es Teh Sore'));

  // Cari berdasarkan status
  win.cariRiwayatSaranGrow('diabaikan');
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 3);
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Diabaikan'));

  // Cari berdasarkan alasan abaikan
  win.cariRiwayatSaranGrow('stok gula terbatas');
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Stok gula terbatas'));

  // Tanpa hasil
  win.cariRiwayatSaranGrow('tidak-cocok-sama-sekali');
  assert.ok(dom.growListSaranRiwayat.innerHTML.includes('Tidak ada riwayat yang cocok'));
  assert.equal(dom.aksiLipatGrowSaranRiwayat.hidden, true);
  assert.equal(dom.metaGrowSaranRiwayat.textContent, 'Menampilkan 0 dari 10');

  // Bersihkan pencarian -> kembali 5 terbaru dan data asli tetap 10 baris
  win.cariRiwayatSaranGrow('');
  assert.equal((dom.growListSaranRiwayat.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.aksiLipatGrowSaranRiwayat.hidden, false);
  assert.equal(dom.metaGrowSaranRiwayat.textContent, 'Menampilkan 5 dari 10');
  assert.equal(vm.runInContext('growSaranRiwayat.length', ctx), 10, 'Data asli growSaranRiwayat tidak boleh berubah');
});

await test('5. sw.js naik ke kasirmudah-v61', () => {
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v61';"), 'CACHE sw.js wajib kasirmudah-v61');
});

console.log(`HASIL ui-semua-3b-riwayat-grow: ${passed}/5 lulus`);
