import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  ADDON_PRICES_RM,
  ADDON_PRICES_IDR,
  checkKioskAccess,
  checkLayarStatusAccess,
} from '../worker/lisensi.mjs';
import { DEFAULT_SHOP_TIMEZONE, formatYmdInTz, addDaysYmd } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeTambahanEnv({ kode = 'KM-TST-1', currency = 'MYR', negara = 'MY', fetchImpl } = {}) {
  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  const licenseJs = fs.readFileSync(path.join(ROOT, 'license.js'), 'utf8');
  const bayarJs = fs.readFileSync(path.join(ROOT, 'bayar-lisensi.js'), 'utf8');

  const scripts = [...tambahanHtml.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  const inlineJs = scripts[scripts.length - 1][1];

  const storage = new Map();
  const makeEl = (id) => ({
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    disabled: false,
    checked: false,
    options: [],
    style: { display: '' },
    children: [],
    dataset: {},
    setAttribute() {},
    getAttribute() { return ''; },
    addEventListener() {},
    appendChild(child) { this.children.push(child); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
  });

  const els = {};
  for (const id of [
    'tierInfoBox', 'addonButtonsWrap', 'rm99Notice',
    'btnAddonPelayan', 'btnAddonKasir', 'btnAddonDapur', 'btnAddonMeja', 'btnAddonMenu',
    'btnAddonKatalog', 'btnAddonGrow', 'btnAddonLaporan', 'btnAddonMyInvois', 'btnAddonEfaktur',
    'katalogNotice',
    'kioskAddonCard', 'kioskAddonStatusText', 'kioskAddonBuyWrap', 'kioskQtySelect', 'kioskTotalLabel',
    'btnAddonKiosk', 'btnAddonKioskLabel', 'btnAddonKioskPrice',
    'layarAddonCard', 'layarAddonStatusText', 'btnAddonLayar', 'btnAddonLayarLabel',
    'kioskSettingCard', 'menuQrSettingCard',
    'payMsg', 'kode', 'kodeInput', 'statusListBox', 'statusAdminContact',
    'pollNetMsg', 'paymentProofBox', 'ordNomor', 'ordPaket', 'ordJumlah',
    'payExactAmount', 'qrPayImg', 'qrScanHint', 'qrRecipientName', 'qrStepRecipientName',
    'btnKirimBukti', 'ordTanggal', 'ordBuktiPreview', 'labelMataUangJumlah',
  ]) {
    els[id] = makeEl(id);
  }
  els.kioskQtySelect.value = '1';

  const fetchCalls = [];
  const defaultFetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    fetchCalls.push({ url, body });
    if (String(url).includes('/api/addon/request')) {
      const jenis = String(body.jenis_addon || '');
      const qty = Math.max(1, Number(body.qty || 1));
      const unitRm = ADDON_PRICES_RM[jenis] || 0;
      const unitIdr = ADDON_PRICES_IDR[jenis] || 0;
      const cur = currency;
      const hargaRm = jenis === 'kiosk' ? unitRm * qty : unitRm;
      const hargaTampilan = cur === 'IDR' ? (jenis === 'kiosk' ? unitIdr * qty : unitIdr) : hargaRm;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          nomor_pesanan: 'ORD-TEST-001',
          harga_paket: hargaRm,
          mata_uang: cur,
          harga_paket_tampilan: hargaTampilan,
          row: {
            id: 'row-test-1',
            nomor_pesanan: 'ORD-TEST-001',
            paket: body.paket || jenis,
            jenis_addon: jenis,
            harga_paket: hargaRm,
            mata_uang: cur,
            harga_paket_tampilan: hargaTampilan,
            status: 'Menunggu Bayaran',
          },
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, orders: [], mata_uang: currency, negara }),
    };
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    Error,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    navigator: { onLine: true },
    location: { href: 'http://localhost/tambahan.html', pathname: '/tambahan.html', search: '', hash: '' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: (k) => { storage.delete(k); },
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    document: {
      hidden: false,
      body: makeEl('body'),
      getElementById: (id) => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementsByName: () => [],
      createElement: (tag) => makeEl(tag),
      addEventListener: () => {},
    },
    fetch: fetchImpl || defaultFetch,
    addEventListener: () => {},
    kmSaatBahasaSiap: () => {},
    TT: (_k, fb) => fb,
    AbortController: globalThis.AbortController,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(licenseJs, ctx, { filename: 'license.js' });
  ctx.setKodeWarung(kode);
  els.kode.textContent = kode;
  els.kodeInput.value = kode;
  ctx.localStorage.setItem('km_email', 'bos@test.com');
  ctx.localStorage.setItem('km_token_bos_' + kode, 'tok-bos-test');
  ctx.localStorage.setItem('negara_' + kode, negara);
  vm.runInContext(bayarJs, ctx, { filename: 'bayar-lisensi.js' });
  ctx.setNegaraLisensi(negara);

  const cutIdx = inlineJs.indexOf('window.kmSaatBahasaSiap(');
  vm.runInContext(inlineJs.slice(0, cutIdx), ctx, { filename: 'tambahan.inline.js' });

  return { tambahanHtml, ctx, els, fetchCalls };
}

test('Test 1: Tombol beli Layar ada di tambahan.html, tampil untuk Starter/Business/Pro, tersembunyi di TRIAL', () => {
  const { tambahanHtml, ctx, els } = makeTambahanEnv({ kode: 'KM-T1', currency: 'MYR', negara: 'MY' });

  assert.ok(tambahanHtml.includes('id="layarAddonCard"'), 'Harus ada kartu layarAddonCard');
  assert.ok(tambahanHtml.includes('id="btnAddonLayar"'), 'Harus ada tombol btnAddonLayar');
  assert.ok(tambahanHtml.includes('Beli Add-on Layar Status'), 'Teks tombol Layar Status harus sesuai');
  assert.ok(tambahanHtml.includes('data-rm="15" data-idr="45000"'), 'Tombol Layar harus punya data-rm=15 dan data-idr=45000');

  // Starter (RM 29) -> tampil
  vm.runInContext("terapkanAturanTierTambahan('RM 29', 'bulanan', { tier: 'RM 29', layar_status_aktif: false })", ctx);
  assert.equal(els.layarAddonCard.style.display, 'block');
  assert.equal(els.btnAddonLayar.style.display, 'flex');

  // Business (RM 59) -> tampil
  vm.runInContext("terapkanAturanTierTambahan('RM 59', 'bulanan', { tier: 'RM 59', layar_status_aktif: false })", ctx);
  assert.equal(els.layarAddonCard.style.display, 'block');
  assert.equal(els.btnAddonLayar.style.display, 'flex');

  // Pro (RM 99) -> tampil
  vm.runInContext("terapkanAturanTierTambahan('RM 99', 'bulanan', { tier: 'RM 99', layar_status_aktif: false })", ctx);
  assert.equal(els.layarAddonCard.style.display, 'block');
  assert.equal(els.btnAddonLayar.style.display, 'flex');

  // TRIAL -> tidak tampil
  vm.runInContext("terapkanAturanTierTambahan('TRIAL', 'bulanan', { tier: 'TRIAL', layar_status_aktif: false })", ctx);
  assert.equal(els.layarAddonCard.style.display, 'none');
  assert.equal(els.btnAddonLayar.style.display, 'none');
  assert.equal(els.addonButtonsWrap.style.display, 'none');
});

test('Test 2: Warung Pro tekan beli Layar tidak ditolak "Pro sudah termasuk semua fitur" dan pesanan dibuat', async () => {
  const { ctx, els, fetchCalls } = makeTambahanEnv({ kode: 'KM-T2', currency: 'MYR', negara: 'MY' });
  vm.runInContext("terapkanAturanTierTambahan('RM 99', 'bulanan', { tier: 'RM 99', layar_status_aktif: false, kiosk_kuota_aktif: 0 })", ctx);

  await vm.runInContext('ajukanLayarStatus(null)', ctx);

  assert.equal(fetchCalls.filter((c) => c.url === '/api/addon/request').length, 1);
  assert.equal(fetchCalls.find((c) => c.url === '/api/addon/request').body.jenis_addon, 'layar_status');
  assert.ok(!/sudah termasuk semua fitur/i.test(els.payMsg.textContent));
});

test('Test 3: Warung Pro tekan beli Kiosk tidak ditolak "Pro sudah termasuk semua fitur" dan pesanan dibuat', async () => {
  const { ctx, els, fetchCalls } = makeTambahanEnv({ kode: 'KM-T3', currency: 'IDR', negara: 'ID' });
  vm.runInContext("terapkanAturanTierTambahan('RM 99', 'bulanan', { tier: 'RM 99', layar_status_aktif: false, kiosk_kuota_aktif: 0 })", ctx);
  els.kioskQtySelect.value = '2';

  await vm.runInContext('ajukanKiosk(null)', ctx);

  const req = fetchCalls.find((c) => c.url === '/api/addon/request');
  assert.ok(req, 'Harus memanggil /api/addon/request untuk kiosk');
  assert.equal(req.body.jenis_addon, 'kiosk');
  assert.equal(req.body.qty, 2);
  assert.ok(!/sudah termasuk semua fitur/i.test(els.payMsg.textContent));
});

test('Test 4: Warung Pro tekan beli Grow tetap ditolak "Pro sudah termasuk semua fitur"', async () => {
  const { ctx, els, fetchCalls } = makeTambahanEnv({ kode: 'KM-T4', currency: 'MYR', negara: 'MY' });
  vm.runInContext("terapkanAturanTierTambahan('RM 99', 'bulanan', { tier: 'RM 99', grow_aktif: true, katalog_aktif: true })", ctx);

  await vm.runInContext("ajukan(null, 'grow', 1, 'tmb_btn_grow', 'RM 15 / bulan', 15, 45000)", ctx);

  assert.equal(fetchCalls.filter((c) => c.url === '/api/addon/request').length, 0);
  assert.match(els.payMsg.textContent, /Pro.*sudah termasuk semua fitur/i);
});

test('Test 5: Warung TRIAL aktif -> checkLayarStatusAccess dan checkKioskAccess beri akses tanpa add-on', async () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 10);
  const lisTrialAktif = {
    kode_warung: 'KM-TR-OK',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: future,
    max_kiosk: 0,
    addon_expires_json: '',
  };

  const layarRes = await checkLayarStatusAccess(null, 'KM-TR-OK', {
    lisensi: lisTrialAktif,
    addonSettingsObj: {},
    tz: DEFAULT_SHOP_TIMEZONE,
  });
  assert.equal(layarRes.ok, true);
  assert.equal(layarRes.status, 200);

  const kioskRes = await checkKioskAccess(null, 'KM-TR-OK', 'Kiosk1', {
    lisensi: lisTrialAktif,
    tz: DEFAULT_SHOP_TIMEZONE,
  });
  assert.equal(kioskRes.ok, true);
  assert.equal(kioskRes.status, 200);
  assert.equal(kioskRes.meja, 'Kiosk1');
});

test('Test 6: Warung TRIAL habis -> checkLayarStatusAccess dan checkKioskAccess menolak', async () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const past = addDaysYmd(today, -1);
  const lisTrialHabis = {
    kode_warung: 'KM-TR-EXP',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: past,
    max_kiosk: 0,
    addon_expires_json: '',
  };

  const layarRes = await checkLayarStatusAccess(null, 'KM-TR-EXP', {
    lisensi: lisTrialHabis,
    addonSettingsObj: {},
    tz: DEFAULT_SHOP_TIMEZONE,
  });
  assert.equal(layarRes.ok, false);
  assert.equal(layarRes.status, 403);
  assert.equal(layarRes.code, 'LAYAR_ADDON_TIDAK_AKTIF');

  const kioskRes = await checkKioskAccess(null, 'KM-TR-EXP', 'Kiosk1', {
    lisensi: lisTrialHabis,
    tz: DEFAULT_SHOP_TIMEZONE,
  });
  assert.equal(kioskRes.ok, false);
  assert.equal(kioskRes.status, 403);
  assert.equal(kioskRes.code, 'KIOSK_SHOP_INACTIVE');
});

test('Test 7: Warung TRIAL tekan beli Add-on tetap ditolak di tambahan.html', async () => {
  const { ctx, els, fetchCalls } = makeTambahanEnv({ kode: 'KM-T7', currency: 'MYR', negara: 'MY' });
  vm.runInContext("terapkanAturanTierTambahan('TRIAL', 'bulanan', { tier: 'TRIAL' })", ctx);

  await vm.runInContext('ajukanLayarStatus(null)', ctx);
  assert.match(els.payMsg.textContent, /TRIAL sudah termasuk semua fitur/i);

  await vm.runInContext("ajukan(null, 'layar_status', 1, 'tmb_btn_layar_status', 'RM 15 / bulan', 15, 45000)", ctx);
  assert.match(els.payMsg.textContent, /TRIAL sudah termasuk semua fitur/i);

  await vm.runInContext('ajukanKiosk(null)', ctx);
  assert.equal(fetchCalls.filter((c) => c.url === '/api/addon/request').length, 0);
});

test('Test 8: Warung Pro belum beli Layar/Kiosk tetap ditolak oleh checkLayarStatusAccess dan checkKioskAccess', async () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 20);
  const lisProBelumBeli = {
    kode_warung: 'KM-PRO-NO',
    tier: 'RM 99',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: future,
    max_kiosk: 0,
    addon_expires_json: '',
  };

  const layarRes = await checkLayarStatusAccess(null, 'KM-PRO-NO', {
    lisensi: lisProBelumBeli,
    addonSettingsObj: {},
    tz: DEFAULT_SHOP_TIMEZONE,
  });
  assert.equal(layarRes.ok, false);
  assert.equal(layarRes.status, 403);
  assert.equal(layarRes.code, 'LAYAR_ADDON_TIDAK_AKTIF');

  const kioskRes = await checkKioskAccess(null, 'KM-PRO-NO', 'Kiosk1', {
    lisensi: lisProBelumBeli,
    tz: DEFAULT_SHOP_TIMEZONE,
  });
  assert.equal(kioskRes.ok, false);
  assert.equal(kioskRes.status, 403);
  assert.equal(kioskRes.code, 'KIOSK_ADDON_REQUIRED');
});
