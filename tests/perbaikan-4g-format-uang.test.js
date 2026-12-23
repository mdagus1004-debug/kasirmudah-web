'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function loadBahasaCore(init = {}) {
  const ls = makeStorage(init);
  const windowObj = {
    location: { search: '', href: 'http://localhost/', pathname: '/' },
    localStorage: ls,
  };
  const ctx = {
    window: windowObj,
    localStorage: ls,
    sessionStorage: makeStorage(),
    location: windowObj.location,
    document: {
      readyState: 'loading',
      documentElement: { lang: 'ms' },
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
    },
    Intl, Number, String, Math, JSON, Date, Array, Object, Promise, RegExp,
    parseInt, parseFloat, isNaN, isFinite,
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
  };
  windowObj.window = windowObj;
  vm.createContext(ctx);
  vm.runInContext(read('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  return { ctx: ctx.window, rawCtx: ctx, ls };
}

function extractBalancedFunc(src, name) {
  const marker = `function ${name}(`;
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `Fungsi ${name} tidak ditemukan`);
  const braceOpen = src.indexOf('{', start);
  let depth = 0;
  for (let i = braceOpen; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Kurung tidak seimbang untuk ${name}`);
}

test('4G.1 — formatUang pusat untuk ID (Rp15.000, tanpa spasi/sen, bulat) dan MY (RM 15.00, 2 desimal)', () => {
  const { ctx } = loadBahasaCore({
    km_kode_warung: 'KM-ID-4G',
    'negara_KM-ID-4G': JSON.stringify({ negara: 'ID' }),
  });

  // Eksplisit ID
  assert.equal(ctx.formatUang(15000, 'ID'), 'Rp15.000');
  assert.equal(ctx.formatUang(1500000, 'ID'), 'Rp1.500.000');
  assert.equal(ctx.formatUang(0, 'ID'), 'Rp0');
  assert.equal(ctx.formatUang(15000.6, 'ID'), 'Rp15.001');
  assert.equal(ctx.formatUang(15000.4, 'ID'), 'Rp15.000');
  assert.equal(ctx.formatUang(-15000, 'ID'), '-Rp15.000');
  assert.equal(ctx.formatUang(-0.01, 'ID'), 'Rp0');

  // Eksplisit MY
  assert.equal(ctx.formatUang(15, 'MY'), 'RM 15.00');
  assert.equal(ctx.formatUang(1234.5, 'MY'), 'RM 1,234.50');
  assert.equal(ctx.formatUang(0, 'MY'), 'RM 0.00');
  assert.equal(ctx.formatUang(-15.5, 'MY'), '-RM 15.50');
  assert.equal(ctx.formatUang(15.555, 'MY'), 'RM 15.56');

  // Harga paket admin: MY bulat tanpa sen, ID tanpa spasi
  assert.equal(ctx.formatUang(99, 'MY', { admin: true }), 'RM 99');
  assert.equal(ctx.formatUang(29, 'MY', { admin: true }), 'RM 29');
  assert.equal(ctx.formatHargaAdmin(99, 'MY'), 'RM 99');
  assert.equal(ctx.formatHargaAdmin(99, 'ID'), 'Rp297.000');
  assert.equal(ctx.formatHargaAdmin(29, 'ID'), 'Rp87.000');
  // Harga transaksi MY tetap 2 desimal
  assert.equal(ctx.formatUang(99, 'MY'), 'RM 99.00');

  // Wrapper UANG ikut negara warung aktif
  assert.equal(ctx.UANG(15000), 'Rp15.000');
  assert.equal(ctx.UANG(1500000), 'Rp1.500.000');
  assert.equal(ctx.UANG(0), 'Rp0');
});

test('4G.2 — Ganti bahasa UI (ms/id/en) tidak mengubah format uang negara warung', () => {
  const idEnv = loadBahasaCore({
    km_kode_warung: 'KM-ID-LANG',
    'negara_KM-ID-LANG': JSON.stringify({ negara: 'ID' }),
  });
  const myEnv = loadBahasaCore({
    km_kode_warung: 'KM-MY-LANG',
    'negara_KM-MY-LANG': JSON.stringify({ negara: 'MY' }),
  });
  for (const lang of ['ms', 'id', 'en']) {
    idEnv.ls.setItem('bahasa_hp', lang);
    myEnv.ls.setItem('bahasa_hp', lang);
    assert.equal(idEnv.ctx.formatUang(15000), 'Rp15.000', `ID bahasa=${lang}`);
    assert.equal(idEnv.ctx.UANG(1500000), 'Rp1.500.000', `ID UANG bahasa=${lang}`);
    assert.equal(myEnv.ctx.formatUang(15), 'RM 15.00', `MY bahasa=${lang}`);
    assert.equal(myEnv.ctx.UANG(1234.5), 'RM 1,234.50', `MY UANG bahasa=${lang}`);
  }
});

test('4G.3 — Parsing input harga (parseUangInput & toAngka) tidak salah baca titik ribuan ID sebagai desimal', () => {
  const idEnv = loadBahasaCore({
    km_kode_warung: 'KM-ID-IN',
    'negara_KM-ID-IN': JSON.stringify({ negara: 'ID' }),
  });
  const myEnv = loadBahasaCore({
    km_kode_warung: 'KM-MY-IN',
    'negara_KM-MY-IN': JSON.stringify({ negara: 'MY' }),
  });

  // ID: "15.000" dan "15000" sama-sama 15000, bukan 15
  assert.equal(idEnv.ctx.parseUangInput('15.000', 'ID'), 15000);
  assert.equal(idEnv.ctx.parseUangInput('15000', 'ID'), 15000);
  assert.equal(idEnv.ctx.parseUangInput('1.500.000', 'ID'), 1500000);
  assert.equal(idEnv.ctx.parseUangInput('Rp15.000', 'ID'), 15000);
  assert.equal(idEnv.ctx.parseUangInput('Rp 1.500.000', 'ID'), 1500000);
  assert.equal(idEnv.ctx.parseUangInput('15.000,50', 'ID'), 15000.5);
  assert.equal(idEnv.ctx.parseUangInput('150.50', 'ID'), 150.5);
  assert.equal(idEnv.ctx.parseUangInput('15.000'), 15000);

  // MY: "15.50" -> 15.5, "1,234.50" -> 1234.5
  assert.equal(myEnv.ctx.parseUangInput('15.50', 'MY'), 15.5);
  assert.equal(myEnv.ctx.parseUangInput('1,234.50', 'MY'), 1234.5);
  assert.equal(myEnv.ctx.parseUangInput('RM 1,500.00', 'MY'), 1500);
  assert.equal(myEnv.ctx.parseUangInput('15.000', 'MY'), 15);
  assert.equal(myEnv.ctx.parseUangInput('15.50'), 15.5);

  // Cek toAngka bos.js dan bulatHargaPerNegara (MY tidak dibulatkan ke integer!)
  const bosJs = read('bos.js');
  const toAngkaFn = extractBalancedFunc(bosJs, 'toAngka');
  const bulatFn = extractBalancedFunc(bosJs, 'bulatHargaPerNegara');
  for (const [env, kode, raw, expectedParsed, decTest, expectedBulat] of [
    [idEnv, 'KM-ID-IN', '15.000', 15000, 15000.6, 15001],
    [myEnv, 'KM-MY-IN', '15.50', 15.5, 15.5, 15.5],
  ]) {
    env.ctx.KODE = kode;
    vm.runInNewContext(`${toAngkaFn}\n${bulatFn}`, env.ctx);
    assert.equal(env.ctx.toAngka(raw), expectedParsed);
    assert.equal(env.ctx.bulatHargaPerNegara(decTest), expectedBulat);
  }
});

test('4G.4 — Formatter kasir, menu, bos (termasuk formatRmSelect), admin, bayar-lisensi konsisten tanpa bocor simbol negara sebelah', () => {
  const bosJs = read('bos.js');
  const kasirJs = read('kasir.js');
  const menuHtml = read('menu.html');
  const bayarJs = read('bayar-lisensi.js');
  const adminHtml = read('admin_perpanjang.html');

  const idEnv = loadBahasaCore({
    km_kode_warung: 'KM-ID-UI',
    'negara_KM-ID-UI': JSON.stringify({ negara: 'ID' }),
  });
  const myEnv = loadBahasaCore({
    km_kode_warung: 'KM-MY-UI',
    'negara_KM-MY-UI': JSON.stringify({ negara: 'MY' }),
  });

  // kasir.js: FM & formatUangStruk
  const kasirFm = extractBalancedFunc(kasirJs, 'FM');
  const kasirStruk = extractBalancedFunc(kasirJs, 'formatUangStruk');
  idEnv.ctx.KODE = 'KM-ID-UI';
  myEnv.ctx.KODE = 'KM-MY-UI';
  vm.runInNewContext(`${kasirFm}\n${kasirStruk}`, idEnv.ctx);
  vm.runInNewContext(`${kasirFm}\n${kasirStruk}`, myEnv.ctx);
  assert.equal(idEnv.ctx.FM(15000), 'Rp15.000');
  assert.ok(!idEnv.ctx.FM(15000).includes('RM '));
  assert.equal(idEnv.ctx.formatUangStruk(15000, 'IDR'), 'Rp15.000');
  assert.equal(idEnv.ctx.formatUangStruk(-5000, 'IDR'), '-Rp5.000');
  assert.equal(myEnv.ctx.FM(15.5), 'RM 15.50');
  assert.ok(!myEnv.ctx.FM(15.5).includes('Rp'));
  assert.equal(myEnv.ctx.formatUangStruk(1234.5, 'MYR'), 'RM 1,234.50');
  assert.equal(myEnv.ctx.formatUangStruk(-5.5, 'MYR'), '-RM 5.50');

  // menu.html: FM & formatNominalCaraA
  const menuFm = extractBalancedFunc(menuHtml, 'FM');
  const menuCaraA = extractBalancedFunc(menuHtml, 'formatNominalCaraA');
  vm.runInNewContext(`${menuFm}\n${menuCaraA}`, idEnv.ctx);
  vm.runInNewContext(`${menuFm}\n${menuCaraA}`, myEnv.ctx);
  assert.equal(idEnv.ctx.formatNominalCaraA(1500000, 'IDR'), 'Rp15.000');
  assert.ok(!idEnv.ctx.formatNominalCaraA(1500000, 'IDR').includes('RM '));
  assert.equal(myEnv.ctx.formatNominalCaraA(1550, 'MYR'), 'RM 15.50');
  assert.ok(!myEnv.ctx.formatNominalCaraA(1550, 'MYR').includes('Rp'));

  // bos.js: FM, _formatNominalMasalahBos, fmtUangCabang; bos-grow.js: formatRmSelect (tidak lagi hardcoded RM!), formatHargaGrowPayload
  const bosGrowJs = read('bos-grow.js');
  const bosFm = extractBalancedFunc(bosJs, 'FM');
  const bosRmSel = extractBalancedFunc(bosGrowJs, 'formatRmSelect');
  const bosGrow = extractBalancedFunc(bosGrowJs, 'formatHargaGrowPayload');
  const bosMasalah = extractBalancedFunc(bosJs, '_formatNominalMasalahBos');
  const bosCabang = extractBalancedFunc(bosJs, 'fmtUangCabang');
  vm.runInNewContext(`${bosFm}\n${bosRmSel}\n${bosGrow}\n${bosMasalah}\n${bosCabang}`, idEnv.ctx);
  vm.runInNewContext(`${bosFm}\n${bosRmSel}\n${bosGrow}\n${bosMasalah}\n${bosCabang}`, myEnv.ctx);
  assert.equal(idEnv.ctx.formatRmSelect(15000), 'Rp15.000');
  assert.ok(!idEnv.ctx.formatRmSelect(15000).includes('RM '), 'formatRmSelect di warung ID tidak boleh tampil RM');
  assert.equal(myEnv.ctx.formatRmSelect(15), 'RM 15.00');
  assert.equal(idEnv.ctx.formatHargaGrowPayload(99, 297000, 'IDR'), 'Rp297.000');
  assert.equal(myEnv.ctx.formatHargaGrowPayload(99, null, 'MYR'), 'RM 99');
  assert.equal(idEnv.ctx._formatNominalMasalahBos({ amount_sen: 1500000, currency: 'IDR' }), 'Rp15.000');
  assert.equal(myEnv.ctx._formatNominalMasalahBos({ amount_sen: 1550, currency: 'MYR' }), 'RM 15.50');
  assert.equal(idEnv.ctx.fmtUangCabang(1500000, 'Rp', '0'), 'Rp1.500.000');
  assert.equal(myEnv.ctx.fmtUangCabang(1234.5, 'RM', '2'), 'RM 1,234.50');

  // bayar-lisensi.js: formatHargaDisplay
  const bayarStart = bayarJs.indexOf('function hargaTampilan(');
  const bayarEnd = bayarJs.indexOf('function setMataUangAktif(');
  idEnv.ctx.CURRENCY = 'IDR';
  idEnv.ctx.IDR_MULTIPLIER = 3000;
  vm.runInNewContext(bayarJs.slice(bayarStart, bayarEnd), idEnv.ctx);
  assert.equal(idEnv.ctx.formatHargaDisplay(99, 'IDR'), 'Rp297.000');
  assert.equal(idEnv.ctx.formatHargaDisplay(99, 'MYR'), 'RM 99');

  // admin_perpanjang.html: fmtHargaAdmin
  const adminFn = extractBalancedFunc(adminHtml, 'fmtHargaAdmin');
  vm.runInNewContext(adminFn, idEnv.ctx);
  assert.equal(idEnv.ctx.fmtHargaAdmin(297000, 'IDR'), 'Rp297.000');
  assert.equal(idEnv.ctx.fmtHargaAdmin(99, 'MYR'), 'RM 99');
});

test('4G.5 — Input HTML & kamus bahasa tidak lagi mengunci format angka/RM', () => {
  const bosHtml = read('bos.html');
  const bosJs = read('bos.js');
  const kasirHtml = read('kasir.html');
  assert.ok(bosHtml.includes('id="inMenuHarga" type="text" inputmode="decimal"'));
  assert.ok(bosHtml.includes('id="inMenuModal" type="text" inputmode="decimal"'));
  assert.ok(bosHtml.includes('id="biayaJumlahInput" type="text" inputmode="decimal"'));
  assert.ok(kasirHtml.includes('id="splitDiskon" type="text" inputmode="decimal"'));
  assert.ok(kasirHtml.includes('id="splitBayarInp" type="text" inputmode="decimal"'));
  const bosBiayaJs = read('bos-biaya.js');
  assert.ok(bosBiayaJs.includes('let jumlah = toAngka(jumlahRaw);'));
  assert.ok(!bosJs.includes('harga: Math.round(h), modal: Math.round(mo)'));

  for (const langFile of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) {
    const src = read(langFile);
    assert.ok(!src.includes('(RM)'), `${langFile} masih memuat label hardcoded (RM) pada grow_select`);
  }
});
