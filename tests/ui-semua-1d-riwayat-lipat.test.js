// Tes UI-SEMUA-1d: pola bersama riwayat terlipat (.riwayat-lipat) & log aktivitas bos (#listLog)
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
    hidden: false,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k); },
  };
}

function loadBosLogSandbox(initialRows) {
  const bosJs = read('bos.js');
  const start = bosJs.indexOf('const RIWAYAT_LIPAT_LIMIT = 5;');
  const end = bosJs.indexOf('function toggleDapurStaf(){');
  assert.ok(start > 0 && end > start, 'Blok fungsi log aktivitas harus ditemukan di bos.js');
  const slice = bosJs.slice(start, end);

  const dom = {
    listLog: makeEl(),
    barCariLog: makeEl(),
    aksiLipatLog: makeEl(),
    btnToggleLog: makeEl(),
    btnTutupLog: makeEl(),
    metaLogAktivitas: makeEl(),
  };

  let rowsToReturn = initialRows;
  const ctx = vm.createContext({
    document: {
      getElementById(id) { return dom[id] || null; },
    },
    apiPost: async () => ({ ok: true, rows: rowsToReturn }),
    KODE: 'KM-DEMO-2026',
    TT: (_k, d) => d,
    esc: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    localeTanggalBos: () => 'id-ID',
    tzWarung: () => 'Asia/Jakarta',
    setRows(next) { rowsToReturn = next; },
    Date,
    String,
    Array,
    Number,
    Math,
    isFinite,
  });

  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(slice, ctx, { filename: 'bos-log-slice.js' });
  return { ctx, dom };
}

function makeSampleLogs(count) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    out.push({
      $id: `log-${i}`,
      aksi: i % 2 === 0 ? 'LUNAS_MEJA' : 'MENU_BARU',
      detail: i === 7 ? 'Warung Maju Jaya - Nasi Goreng' : `Aktivitas ke-${i}`,
      oleh: i === 3 ? 'Kasir Budi' : 'BOS',
      $createdAt: new Date(Date.UTC(2026, 0, 1, 12, count - i, 0)).toISOString(),
    });
  }
  return out;
}

await test('1. style.css mendefinisikan pola bersama .riwayat-lipat* dengan target sentuh HP >= 40px', () => {
  const css = read('style.css');
  for (const cls of [
    '.riwayat-lipat',
    '.riwayat-lipat-bar',
    '.riwayat-lipat-search',
    '.riwayat-lipat-meta',
    '.riwayat-lipat-list',
    '.riwayat-lipat-item',
    '.riwayat-lipat-kosong',
    '.riwayat-lipat-actions',
    '.riwayat-lipat-toggle',
  ]) {
    assert.ok(css.includes(cls), `style.css wajib punya kelas ${cls}`);
  }
  const idxRiwayat = css.indexOf('.riwayat-lipat-toggle{');
  assert.ok(idxRiwayat > -1, '.riwayat-lipat-toggle harus ada');
  const mobileStart = css.indexOf('@media(max-width:719px){', idxRiwayat);
  const mobileBlock = css.slice(mobileStart, css.indexOf('}\n\n/* =', mobileStart) > -1 ? css.indexOf('}\n\n/* =', mobileStart) : css.length);
  assert.ok(
    /\.riwayat-lipat-search\s*\{[^}]*min-height:\s*40px/i.test(mobileBlock),
    '.riwayat-lipat-search wajib min-height:40px di HP'
  );
  assert.ok(
    /\.riwayat-lipat-toggle\s*\{[^}]*min-height:\s*40px/i.test(mobileBlock),
    '.riwayat-lipat-toggle wajib min-height:40px di HP'
  );
});

await test('2. bos.html menerapkan pola .riwayat-lipat ke #listLog, #listRiwayatStokSemua, #growListSaranRiwayat, dan #absensiRiwayatList dengan tombol .btn-ghost', () => {
  const html = read('bos.html');
  assert.equal((html.match(/class="riwayat-lipat"/g) || []).length, 9, 'Pola .riwayat-lipat diterapkan ke 9 daftar riwayat statis bos.html');
  assert.ok(html.includes('id="inCariLog"') && html.includes('class="riwayat-lipat-search"'), 'Input pencarian log harus memakai .riwayat-lipat-search');
  assert.ok(html.includes('id="btnToggleLog"') && html.includes('class="btn-ghost riwayat-lipat-toggle"'), 'Tombol lipat harus memakai .btn-ghost dan .riwayat-lipat-toggle');
  assert.ok(html.includes('id="btnRefreshLog"') && html.includes('onclick="loadLogs()"'), 'Tombol Refresh Log tidak boleh berubah');
  assert.ok(html.includes('id="inCariRiwayatStokSemua"') && html.includes('id="btnToggleRiwayatStokSemua"'), 'Riwayat stok semua wajib memakai pola .riwayat-lipat');
  assert.ok(html.includes('id="inCariGrowSaranRiwayat"') && html.includes('id="btnToggleGrowSaranRiwayat"'), 'Riwayat saran Grow wajib memakai pola .riwayat-lipat');
  assert.ok(html.includes('id="inCariRiwayatAbsen"') && html.includes('id="btnToggleRiwayatAbsen"'), 'Riwayat absensi wajib memakai pola .riwayat-lipat');
});

await test('3. Log kosong tampil satu baris ringkas "Belum ada aktivitas" dan menyembunyikan pencarian & toggle', async () => {
  const { ctx, dom } = loadBosLogSandbox([]);
  await ctx.loadLogs();
  assert.ok(dom.listLog.innerHTML.includes('Belum ada aktivitas'), 'Pesan kosong harus "Belum ada aktivitas"');
  assert.ok(dom.listLog.innerHTML.includes('riwayat-lipat-kosong'), 'Pesan kosong harus memakai kelas .riwayat-lipat-kosong');
  assert.equal(dom.barCariLog.hidden, true, 'Bar pencarian disembunyikan saat log kosong');
  assert.equal(dom.aksiLipatLog.hidden, true, 'Tombol lihat semua disembunyikan saat log kosong');
  assert.equal(dom.metaLogAktivitas.textContent, '');
});

await test('4. Log > 5 baris: tampil 5 terbaru, "Lihat semua" membuka semua, "Tutup" melipat kembali', async () => {
  const logs = makeSampleLogs(8);
  const { ctx, dom } = loadBosLogSandbox(logs);
  await ctx.loadLogs();

  assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5, 'Awalnya hanya 5 baris terbaru yang tampil');
  assert.ok(dom.listLog.innerHTML.includes('Aktivitas ke-1'), 'Baris terbaru ke-1 harus tampil');
  assert.ok(dom.listLog.innerHTML.includes('Aktivitas ke-5'), 'Baris ke-5 harus tampil');
  assert.ok(!dom.listLog.innerHTML.includes('Aktivitas ke-6'), 'Baris ke-6 belum boleh tampil saat terlipat');
  assert.equal(dom.barCariLog.hidden, false);
  assert.equal(dom.aksiLipatLog.hidden, false);
  assert.equal(dom.btnToggleLog.textContent, 'Lihat semua');
  assert.equal(dom.btnToggleLog.hidden, false);
  assert.equal(dom.btnTutupLog.hidden, true);
  assert.equal(dom.btnToggleLog.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.metaLogAktivitas.textContent, 'Menampilkan 5 dari 8');

  ctx.toggleLipatLog();
  assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 8, 'Setelah "Lihat semua", semua 8 baris harus tampil');
  assert.ok(dom.listLog.innerHTML.includes('Aktivitas ke-8'), 'Baris ke-8 harus tampil saat dibuka');
  assert.equal(dom.btnToggleLog.hidden, true, 'Setelah habis, tombol Lihat semua/Tampilkan lagi disembunyikan');
  assert.equal(dom.btnTutupLog.hidden, false, 'Tombol Tutup tetap tersedia untuk melipat kembali');
  assert.equal(dom.btnTutupLog.textContent, 'Tutup');
  assert.equal(dom.btnToggleLog.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.metaLogAktivitas.textContent, 'Menampilkan 8 dari 8');

  ctx.tutupLipatLog();
  assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5, 'Setelah "Tutup", kembali 5 baris terbaru');
  assert.equal(dom.btnToggleLog.hidden, false);
  assert.equal(dom.btnToggleLog.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupLog.hidden, true);
  assert.equal(dom.btnToggleLog.getAttribute('aria-expanded'), 'false');
});

await test('5. Pencarian sisi klien menemukan nama toko, kata kunci aksi, dan menangani tanpa hasil', async () => {
  const logs = makeSampleLogs(8);
  const { ctx, dom } = loadBosLogSandbox(logs);
  await ctx.loadLogs();

  // Cari nama toko (case-insensitive)
  ctx.cariLogAktivitas('warung maju jaya');
  assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.listLog.innerHTML.includes('Warung Maju Jaya - Nasi Goreng'));
  assert.equal(dom.aksiLipatLog.hidden, true, 'Toggle disembunyikan bila hasil <= 5');
  assert.equal(dom.metaLogAktivitas.textContent, 'Menampilkan 1 dari 1');

  // Cari kata kunci aksi
  ctx.cariLogAktivitas('lunas_meja');
  assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 4);
  assert.ok(dom.listLog.innerHTML.includes('LUNAS_MEJA'));
  assert.ok(!dom.listLog.innerHTML.includes('MENU_BARU'));

  // Tanpa hasil
  ctx.cariLogAktivitas('tidak-akan-ketemu-xyz');
  assert.ok(dom.listLog.innerHTML.includes('Tidak ada aktivitas yang cocok'));
  assert.equal(dom.aksiLipatLog.hidden, true);
  assert.equal(dom.metaLogAktivitas.textContent, 'Menampilkan 0 dari 8');

  // Bersihkan pencarian -> kembali 5 terbaru + data asli tidak berubah
  ctx.cariLogAktivitas('');
  assert.equal((dom.listLog.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.aksiLipatLog.hidden, false);
  assert.equal(dom.metaLogAktivitas.textContent, 'Menampilkan 5 dari 8');
});

await test('6. sw.js naik ke kasirmudah-v49', () => {
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v49';"), 'CACHE sw.js wajib kasirmudah-v49');
});

console.log(`HASIL ui-semua-1d-riwayat-lipat: ${passed}/6 lulus`);
