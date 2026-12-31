import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'perpanjang.html'), 'utf8');
const SW_SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function extractInlineScript(htmlSrc) {
  const matches = [...htmlSrc.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const inline = matches.map((m) => m[1]).filter((s) => s.trim().length > 0);
  assert.ok(inline.length >= 1, 'Script inline perpanjang.html harus ada');
  return inline[inline.length - 1];
}

function addDaysYmd(ymd, days) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function makeSandbox(opts = {}) {
  const today = opts.today || '2026-12-26';
  const fetchCalls = [];
  const messages = [];
  const openedProofs = [];

  function makeEl(id) {
    const classes = new Set();
    return {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      style: {},
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      _classes: classes,
    };
  }

  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };
  // Pre-create key DOM elements
  [
    'modalPengingatGantiPaket', 'modalPengingatJudul', 'modalPengingatRingkas', 'modalPengingatIsi',
    'pageTitlePerpanjang', 'pageSubPerpanjang', 'planTitleBulanan', 'planListBulanan',
    'planTitleTahunan', 'planSubTahunan', 'planListTahunan', 'cabangInfoBox', 'tierAktifInfo',
    'kode', 'kodeInput',
  ].forEach(getEl);

  const keydownListeners = [];
  const documentMock = {
    getElementById: getEl,
    addEventListener(type, fn) {
      if (type === 'keydown') keydownListeners.push(fn);
    },
  };

  const localStorageMap = new Map([['km_email', 'bos@test.local']]);
  const localStorageMock = {
    getItem(k) { return localStorageMap.has(k) ? localStorageMap.get(k) : null; },
    setItem(k, v) { localStorageMap.set(k, String(v)); },
  };

  let initCb = null;
  const ctx = {
    console,
    Date,
    Math,
    JSON,
    Promise,
    String,
    Number,
    Boolean,
    Array,
    Object,
    RegExp,
    isNaN,
    isFinite,
    CURRENCY: opts.currency || 'MYR',
    document: documentMock,
    localStorage: localStorageMock,
    esc(s) {
      return String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    TT(_k, fb) { return fb || _k; },
    isOfflineBayar() { return false; },
    terapkanStatusKoneksiBayar() {},
    setMsg(txt, isErr) { messages.push({ txt, isErr: Boolean(isErr) }); },
    ambilKodeAktif() { return opts.kode || 'KM-TEST-01'; },
    bosAuthHeaders() { return { 'Content-Type': 'application/json', Authorization: 'Bearer tok' }; },
    cariPesananMenungguBayaran() { return null; },
    formatHargaDisplay(rm, cur) { return cur === 'IDR' ? 'Rp' + (rm * 3000) : 'RM ' + rm; },
    hargaTampilan(rm) { return rm; },
    setMataUangAktif() {},
    updateSemuaHargaTampilan() {},
    bukaFormBukti(ord) { openedProofs.push(ord); },
    muatStatusPembayaran() {},
    tanganiGagalBuatPesanan(err, resData) { messages.push({ txt: (resData && resData.error) || String(err || ''), isErr: true }); },
    deteksiMataUangToko: async () => opts.currency || 'MYR',
    fetchDenganBatasBayar: async (url, init) => {
      fetchCalls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          nomor_pesanan: 'ORD-001',
          harga_paket: 99,
          mata_uang: opts.currency || 'MYR',
          harga_paket_tampilan: 99,
        }),
      };
    },
  };
  ctx.window = {
    BAYAR_LISENSI_CONFIG: null,
    kmSaatBahasaSiap(fn) { initCb = fn; },
    getKodeWarung() { return opts.kode || 'KM-TEST-01'; },
    setKodeWarung() {},
    tanggalLisensiHariIni() { return today; },
    normalizeTierWarung(t) { return String(t || 'RM 29').trim().toUpperCase(); },
    cekLisensi: async () => opts.lisensi || null,
  };
  ctx.globalThis = ctx;

  const scriptSrc = extractInlineScript(HTML);
  vm.createContext(ctx);
  vm.runInContext(scriptSrc, ctx);

  return { ctx, getEl, fetchCalls, messages, openedProofs, keydownListeners, initCb, today };
}

test('Test 1: Business + Grow aktif, tekan tombol Pro -> pengingat tampil JADI_GRATIS untuk Grow', async () => {
  const today = '2026-12-26';
  const s = makeSandbox({
    today,
    lisensi: {
      kode_warung: 'KM-T1',
      tier: 'RM 59',
      periode: 'bulanan',
      aktif: true,
      status: 'aktif',
      grow_aktif: true,
      addon_expires_json: JSON.stringify({ grow: addDaysYmd(today, 14) }),
    },
  });

  const p = s.ctx.ajukan('RM 99 Bulanan', 30, 'RM 99', 'bulanan');
  await new Promise((r) => setImmediate(r));

  const modal = s.getEl('modalPengingatGantiPaket');
  assert.equal(modal.classList.contains('open'), true, 'Modal pengingat harus terbuka');
  assert.equal(s.getEl('modalPengingatRingkas').textContent, 'Paket sekarang: Business RM 59 -> Paket tujuan: Pro RM 99');
  const isi = s.getEl('modalPengingatIsi').innerHTML;
  assert.match(isi, /data-group="JADI_GRATIS"/);
  assert.match(isi, /Grow kamu masih aktif 14 hari/);
  assert.match(isi, /sudah termasuk gratis/);
  assert.equal(s.fetchCalls.length, 0, 'POST /api/perpanjang/request belum boleh dipanggil sebelum konfirmasi');

  s.ctx.tutupPengingatGantiPaket(true);
  await p;
  assert.equal(s.fetchCalls.length, 1);
  assert.equal(s.fetchCalls[0].url, '/api/perpanjang/request');
});

test('Test 2: Pro + Kiosk aktif, tekan tombol Business -> pengingat tampil AKAN_MATI untuk Kiosk', async () => {
  const today = '2026-12-26';
  const s = makeSandbox({
    today,
    lisensi: {
      kode_warung: 'KM-T2',
      tier: 'RM 99',
      periode: 'bulanan',
      aktif: true,
      status: 'aktif',
      kiosk_aktif: true,
      addon_expires_json: JSON.stringify({ kiosk: addDaysYmd(today, 19) }),
    },
  });

  const p = s.ctx.ajukan('RM 59 Bulanan', 30, 'RM 59', 'bulanan');
  await new Promise((r) => setImmediate(r));

  assert.equal(s.getEl('modalPengingatGantiPaket').classList.contains('open'), true);
  assert.equal(s.getEl('modalPengingatRingkas').textContent, 'Paket sekarang: Pro RM 99 -> Paket tujuan: Business RM 59');
  const isi = s.getEl('modalPengingatIsi').innerHTML;
  assert.match(isi, /data-group="AKAN_MATI"/);
  assert.match(isi, /Kiosk kamu masih aktif 19 hari/);
  assert.match(isi, /tidak boleh dipakai/);
  assert.match(isi, /Kiosk akan mati/);
  assert.equal(s.fetchCalls.length, 0);

  s.ctx.tutupPengingatGantiPaket(false);
  await p;
  assert.equal(s.fetchCalls.length, 0);
});

test('Test 3: Business + Grow/Katalog + Layar aktif, tekan Starter -> AKAN_MATI untuk Grow/Katalog, TETAP_JALAN untuk Layar', async () => {
  const today = '2026-12-26';
  const s = makeSandbox({
    today,
    lisensi: {
      kode_warung: 'KM-T3',
      tier: 'RM 59',
      periode: 'bulanan',
      aktif: true,
      status: 'aktif',
      grow_aktif: true,
      katalog_aktif: true,
      layar_status_aktif: true,
      addon_expires_json: JSON.stringify({
        grow: addDaysYmd(today, 10),
        katalog: addDaysYmd(today, 12),
        layar_status: addDaysYmd(today, 21),
      }),
    },
  });

  const p = s.ctx.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
  await new Promise((r) => setImmediate(r));

  const isi = s.getEl('modalPengingatIsi').innerHTML;
  const idxMati = isi.indexOf('data-group="AKAN_MATI"');
  const idxTetap = isi.indexOf('data-group="TETAP_JALAN"');
  assert.ok(idxMati !== -1, 'Blok AKAN_MATI harus ada');
  assert.ok(idxTetap !== -1, 'Blok TETAP_JALAN harus ada');

  const blokMati = isi.slice(idxMati, idxTetap);
  const blokTetap = isi.slice(idxTetap);
  assert.match(blokMati, /Grow kamu masih aktif 10 hari/);
  assert.match(blokMati, /Menu Digital kamu masih aktif 12 hari/);
  assert.match(blokTetap, /Layar Status Pesanan masih aktif 21 hari\. Layar tetap jalan di semua paket\./);
  assert.equal(/Layar/.test(blokMati), false, 'Layar tidak boleh masuk AKAN_MATI');

  s.ctx.tutupPengingatGantiPaket(false);
  await p;
});

test('Test 4: Warung tanpa Add-on aktif -> tidak ada pengingat, langsung lanjut POST /api/perpanjang/request', async () => {
  const s = makeSandbox({
    today: '2026-12-26',
    lisensi: {
      kode_warung: 'KM-T4',
      tier: 'RM 59',
      periode: 'bulanan',
      aktif: true,
      status: 'aktif',
      addon_expires_json: '',
    },
  });

  await s.ctx.ajukan('RM 99 Bulanan', 30, 'RM 99', 'bulanan');
  assert.equal(s.getEl('modalPengingatGantiPaket').classList.contains('open'), false, 'Modal tidak boleh terbuka');
  assert.equal(s.fetchCalls.length, 1);
  assert.equal(s.fetchCalls[0].url, '/api/perpanjang/request');
  assert.equal(s.openedProofs.length, 1);
});

test('Test 5: Tekan Batal di pengingat -> POST /api/perpanjang/request tidak dipanggil, pesanan tidak dibuat', async () => {
  const today = '2026-12-26';
  const s = makeSandbox({
    today,
    lisensi: {
      kode_warung: 'KM-T5',
      tier: 'RM 99',
      periode: 'bulanan',
      aktif: true,
      status: 'aktif',
      kiosk_aktif: true,
      layar_status_aktif: true,
      addon_expires_json: JSON.stringify({
        kiosk: addDaysYmd(today, 8),
        layar_status: addDaysYmd(today, 15),
      }),
    },
  });

  const p = s.ctx.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
  await new Promise((r) => setImmediate(r));
  assert.equal(s.getEl('modalPengingatGantiPaket').classList.contains('open'), true);

  s.ctx.tutupPengingatGantiPaket(false);
  await p;
  assert.equal(s.getEl('modalPengingatGantiPaket').classList.contains('open'), false);
  assert.equal(s.fetchCalls.length, 0, 'Request pembuatan pesanan tidak boleh dikirim saat user Batal');
  assert.equal(s.openedProofs.length, 0, 'Form QR tidak boleh dibuka saat user Batal');
});

test('Test 6: Label cabang sudah betul (RM 29 = Starter, RM 59 = Business, RM 99 = Pro) & aturan modal/cache', () => {
  const s = makeSandbox({ today: '2026-12-26', currency: 'MYR' });
  s.ctx.terapkanModeTampilanCabang(true, {
    kode_warung: 'KM-CB-1',
    nama_warung: 'Cabang Satu',
    induk_kode: 'KM-IND-1',
    status: 'aktif',
  });

  const blnHtml = s.getEl('planListBulanan').innerHTML;
  const thnHtml = s.getEl('planListTahunan').innerHTML;

  assert.match(blnHtml, /ajukan\('Cabang RM 29 \(Bulanan\)',30,'RM 29','bulanan'\)[\s\S]*?Paket Starter/);
  assert.match(blnHtml, /ajukan\('Cabang RM 59 \(Bulanan\)',30,'RM 59','bulanan'\)[\s\S]*?Paket Business/);
  assert.match(blnHtml, /ajukan\('Cabang RM 99 \(Bulanan\)',30,'RM 99','bulanan'\)[\s\S]*?Paket Pro/);
  assert.equal(/Paket Atas/.test(blnHtml), false);

  assert.match(thnHtml, /ajukan\('Cabang RM 29 \(Tahunan\)',365,'RM 29','tahunan'\)[\s\S]*?Paket Starter/);
  assert.match(thnHtml, /ajukan\('Cabang RM 59 \(Tahunan\)',365,'RM 59','tahunan'\)[\s\S]*?Paket Business/);
  assert.match(thnHtml, /ajukan\('Cabang RM 99 \(Tahunan\)',365,'RM 99','tahunan'\)[\s\S]*?Paket Pro/);
  assert.equal(/Paket Atas/.test(thnHtml), false);

  // Pastikan pola modal standar, tidak memanggil /api/pengaturan/get, dan CACHE tetap kasirmudah-v81
  assert.match(HTML, /id="modalPengingatGantiPaket"\s+class="modal modal-sheet no-print"/);
  assert.match(HTML, /class="modal-box modal-box-sm"/);
  assert.match(HTML, /Batal, Kembali/);
  assert.match(HTML, /Ya, Lanjut Ganti Paket/);
  assert.equal(/\/api\/pengaturan\/get/.test(HTML), false);
  assert.ok(SW_SRC.includes("const CACHE = 'kasirmudah-v81';"));
});
