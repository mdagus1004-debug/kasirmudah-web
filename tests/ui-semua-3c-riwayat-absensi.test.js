// Tes UI-SEMUA-3c: pola .riwayat-lipat diterapkan ke riwayat masuk/pulang absensi bos (#absensiRiwayatList)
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
  const classes = new Set();
  return {
    innerHTML: '',
    innerText: '',
    textContent: '',
    value: '',
    hidden: false,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k); },
  };
}

function loadBosAbsensiSandbox(apiHandler) {
  const src = read('bos-absensi.js');
  const dom = {
    absensiBosSummary: makeEl(),
    absensiBelumPulangWrap: makeEl(),
    absensiBelumPulangList: makeEl(),
    absensiRekapList: makeEl(),
    absensiRiwayatList: makeEl(),
    barCariRiwayatAbsen: makeEl(),
    aksiLipatRiwayatAbsen: makeEl(),
    btnToggleRiwayatAbsen: makeEl(),
    btnTutupRiwayatAbsen: makeEl(),
    metaRiwayatAbsen: makeEl(),
    inCariRiwayatAbsen: makeEl(),
  };
  const win = {};
  const ctx = vm.createContext({
    window: win,
    document: {
      getElementById(id) { return dom[id] || null; },
    },
    apiPost: apiHandler || (async () => ({ ok: true, rows: [], belum_pulang: [], rekap: [], dari: '2026-01-01', sampai: '2026-01-07' })),
    KODE: 'KM-ABSEN-TEST',
    TT: (_k, d) => d,
    esc: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    tzWarung: () => 'Asia/Jakarta',
    localeTanggalBos: () => 'id-ID',
    tanggalDipilih: '2026-01-07',
    tanggalDari: '2026-01-01',
    tanggalSampai: '2026-01-07',
    tanggalJakartaHariIni: () => '2026-01-07',
    tanggalJakarta: (iso) => String(iso || '').slice(0, 10),
    FM: (n) => 'Rp' + String(Number(n) || 0),
    resolveActionBtn: () => null,
    setBtnBusy: () => {},
    tampilFeedbackBos: () => {},
    tanganiErrorBos: () => {},
    renderRakit: () => {},
    db: { stafs: [] },
    Date,
    String,
    Array,
    Number,
    Boolean,
    Object,
    Map,
    Set,
    Math,
    JSON,
    Promise,
    isFinite,
  });
  vm.runInContext(read('riwayat-lipat.js'), ctx, { filename: 'riwayat-lipat.js' });
  vm.runInContext(src, ctx, { filename: 'bos-absensi.js' });
  return { ctx, win, dom };
}

function makeAbsensiRows(count) {
  const out = [];
  for (let i = 1; i <= count; i++) {
    out.push({
      id: `abs-${i}`,
      nama_staf: i === 7 ? 'Siti Aminah' : (i === 2 ? 'Budi Santoso' : `Staf Ke-${i}`),
      tanggal: `2026-01-${String(Math.max(1, 15 - i)).padStart(2, '0')}`,
      jam_masuk: new Date(Date.UTC(2026, 0, 15 - Math.min(i, 14), 2, 0, 0)).toISOString(),
      jam_pulang: i === 6 ? '' : new Date(Date.UTC(2026, 0, 15 - Math.min(i, 14), 10, 0, 0)).toISOString(),
      belum_pulang: i === 6,
      dikoreksi_bos: i === 8,
      telat_menit: i === 9 ? 25 : 0,
      durasi_menit: i === 6 ? 0 : 480,
      jadwal_masuk: '09:00',
      jadwal_pulang: '17:00',
      catatan: i === 10 ? 'Lembur stok opname' : '',
    });
  }
  return out;
}

await test('1. bos.html menerapkan .riwayat-lipat ke #absensiRiwayatList dan tidak melipat belum pulang atau rekap per staf', () => {
  const html = read('bos.html');
  assert.equal((html.match(/class="riwayat-lipat"/g) || []).length, 9, 'Total 9 blok .riwayat-lipat statis');
  assert.ok(html.includes('id="riwayatAbsenWrap"'), 'Harus ada #riwayatAbsenWrap');
  assert.ok(html.includes('id="inCariRiwayatAbsen"') && html.includes('class="riwayat-lipat-search"'));
  assert.ok(html.includes('id="btnToggleRiwayatAbsen"') && html.includes('class="btn-ghost riwayat-lipat-toggle"'));
  assert.ok(html.includes('oninput="cariRiwayatAbsensiBos(this.value)"'));
  assert.ok(html.includes('onclick="toggleLipatRiwayatAbsenBos()"'));
  assert.ok(!html.includes('riwayatBelumPulangWrap') && !html.includes('riwayatRekapAbsenWrap'), 'Daftar belum pulang & rekap per staf tidak boleh dilipat');
  assert.ok(!html.includes('riwayatBayarWrap'), 'Jangan sentuh riwayat bayar');
});

await test('2. Riwayat absensi kosong tampil satu baris ringkas dan menyembunyikan pencarian & toggle', () => {
  const { win, dom } = loadBosAbsensiSandbox();
  win.renderAbsensiBos({ rows: [], belum_pulang: [], rekap: [], dari: '2026-01-01', sampai: '2026-01-07' });
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('riwayat-lipat-kosong'));
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Belum ada riwayat absensi.'));
  assert.equal(dom.barCariRiwayatAbsen.hidden, true);
  assert.equal(dom.aksiLipatRiwayatAbsen.hidden, true);
  assert.equal(dom.metaRiwayatAbsen.textContent, '');
});

await test('3. Riwayat absensi > 5 baris: tampil 5 terbaru, Lihat semua buka semua, Tutup lipat kembali, tombol Edit Pulang tetap ada (.bos-btn-28)', () => {
  const rows = makeAbsensiRows(10);
  const { win, dom } = loadBosAbsensiSandbox();
  win.renderAbsensiBos({
    rows,
    belum_pulang: [rows[5]],
    rekap: [{ nama_staf: 'Budi Santoso', peran: 'Kasir', hari_hadir: 1, total_jam: 8, total_menit: 480 }],
    dari: '2026-01-01',
    sampai: '2026-01-14',
    tz: 'Asia/Jakarta',
  });

  // Daftar belum pulang tetap tampil penuh di atas tanpa dilipat
  assert.equal(dom.absensiBelumPulangWrap.classList.contains('hidden'), false);
  assert.ok(dom.absensiBelumPulangList.innerHTML.includes('Betulkan Jam Pulang'));

  // Riwayat masuk/pulang awalnya terlipat 5 baris terbaru
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Staf Ke-1'));
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Staf Ke-5'));
  assert.ok(!dom.absensiRiwayatList.innerHTML.includes('Siti Aminah'));
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('class="btn-ghost no-print bos-btn-28"'), 'Tombol Edit Pulang wajib tetap memakai .bos-btn-28 (>=40px di HP)');
  assert.ok(dom.absensiRiwayatList.innerHTML.includes("bukaKoreksiAbsen('abs-1')"));
  assert.equal(dom.barCariRiwayatAbsen.hidden, false);
  assert.equal(dom.aksiLipatRiwayatAbsen.hidden, false);
  assert.equal(dom.btnToggleRiwayatAbsen.textContent, 'Lihat semua');
  assert.equal(dom.btnToggleRiwayatAbsen.hidden, false);
  assert.equal(dom.btnTutupRiwayatAbsen.hidden, true);
  assert.equal(dom.btnToggleRiwayatAbsen.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.metaRiwayatAbsen.textContent, 'Menampilkan 5 dari 10');

  win.toggleLipatRiwayatAbsenBos();
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 10);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Siti Aminah'));
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Lembur stok opname'));
  assert.equal(dom.btnToggleRiwayatAbsen.hidden, true);
  assert.equal(dom.btnTutupRiwayatAbsen.hidden, false);
  assert.equal(dom.btnTutupRiwayatAbsen.textContent, 'Tutup');
  assert.equal(dom.btnToggleRiwayatAbsen.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.metaRiwayatAbsen.textContent, 'Menampilkan 10 dari 10');

  win.tutupLipatRiwayatAbsenBos();
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.btnToggleRiwayatAbsen.hidden, false);
  assert.equal(dom.btnToggleRiwayatAbsen.textContent, 'Lihat semua');
  assert.equal(dom.btnTutupRiwayatAbsen.hidden, true);
});

await test('4. Pencarian menemukan nama staf, status, tanggal, catatan; filter tanggal baru tetap bekerja bersama pencarian & lipatan', async () => {
  const rows1 = makeAbsensiRows(10);
  const rows2 = [
    {
      id: 'abs-f1',
      nama_staf: 'Siti Aminah',
      tanggal: '2026-02-01',
      jam_masuk: '2026-02-01T02:00:00.000Z',
      jam_pulang: '2026-02-01T10:00:00.000Z',
      belum_pulang: false,
      durasi_menit: 480,
      catatan: 'Shift pagi baru',
    },
    {
      id: 'abs-f2',
      nama_staf: 'Raka Pratama',
      tanggal: '2026-02-02',
      jam_masuk: '2026-02-02T02:00:00.000Z',
      jam_pulang: '2026-02-02T10:00:00.000Z',
      belum_pulang: false,
      durasi_menit: 480,
    },
  ];
  let currentRows = rows1;
  const { ctx, win, dom } = loadBosAbsensiSandbox(async () => ({
    ok: true,
    rows: currentRows,
    belum_pulang: [],
    rekap: [],
    dari: ctx.tanggalDari,
    sampai: ctx.tanggalSampai,
    tz: 'Asia/Jakarta',
  }));
  await win.muatAbsensiBos();

  // Cari nama staf
  win.cariRiwayatAbsensiBos('siti aminah');
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Siti Aminah'));
  assert.equal(dom.aksiLipatRiwayatAbsen.hidden, true);
  assert.equal(dom.metaRiwayatAbsen.textContent, 'Menampilkan 1 dari 1');

  // Filter tanggal berubah -> pencarian aktif tetap menyaring hasil tanggal baru
  ctx.tanggalDari = '2026-02-01';
  ctx.tanggalSampai = '2026-02-02';
  currentRows = rows2;
  await win.muatAbsensiBos();
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Shift pagi baru'));
  assert.equal(dom.metaRiwayatAbsen.textContent, 'Menampilkan 1 dari 1');

  // Kembalikan rentang awal & cek kata kunci status / catatan
  ctx.tanggalDari = '2026-01-01';
  ctx.tanggalSampai = '2026-01-14';
  currentRows = rows1;
  await win.muatAbsensiBos();

  win.cariRiwayatAbsensiBos('telat');
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Telat 25 mnt'));

  win.cariRiwayatAbsensiBos('belum pulang');
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('abs-6'));

  win.cariRiwayatAbsensiBos('dikoreksi bos');
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Dikoreksi BOS'));

  win.cariRiwayatAbsensiBos('lembur stok');
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 1);
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Lembur stok opname'));

  // Tidak ada hasil
  win.cariRiwayatAbsensiBos('tidak-ketemu-zzz');
  assert.ok(dom.absensiRiwayatList.innerHTML.includes('Tidak ada riwayat absensi yang cocok'));
  assert.equal(dom.aksiLipatRiwayatAbsen.hidden, true);
  assert.equal(dom.metaRiwayatAbsen.textContent, 'Menampilkan 0 dari 10');

  // Kosongkan pencarian -> kembali 5 terbaru, data asli tetap 10 baris
  win.cariRiwayatAbsensiBos('');
  assert.equal((dom.absensiRiwayatList.innerHTML.match(/riwayat-lipat-item/g) || []).length, 5);
  assert.equal(dom.aksiLipatRiwayatAbsen.hidden, false);
  assert.equal(dom.metaRiwayatAbsen.textContent, 'Menampilkan 5 dari 10');
  assert.equal(vm.runInContext('absensiDataBos.rows.length', ctx), 10);
});

await test('5. sw.js naik ke kasirmudah-v62', () => {
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v62';"), 'CACHE sw.js wajib kasirmudah-v62');
});

console.log(`HASIL ui-semua-3c-riwayat-absensi: ${passed}/5 lulus`);
