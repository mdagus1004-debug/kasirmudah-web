const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function loadFile(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeMockStorage() {
  const m = new Map();
  return {
    _map: m,
    getItem(k) { return m.has(String(k)) ? m.get(String(k)) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); },
  };
}

function loadBahasaCoreSandbox(initialStorage = {}) {
  const ls = makeMockStorage();
  for (const [k, v] of Object.entries(initialStorage)) ls.setItem(k, v);
  const windowObj = {
    localStorage: ls,
    navigator: { onLine: false, language: 'ms-MY' },
    document: {
      readyState: 'loading',
      addEventListener() {},
      querySelectorAll() { return []; },
      getElementById() { return null; },
      createElement() { return { setAttribute() {}, addEventListener() {} }; },
      head: { appendChild() {} },
    },
    location: { search: '', pathname: '/bos.html', href: 'https://test.local/bos.html' },
    addEventListener() {},
    setTimeout,
    clearTimeout,
    fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    Intl,
    Math,
    Number,
    String,
    Object,
    Array,
    JSON,
    Date,
    Promise,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    console,
  };
  windowObj.window = windowObj;
  windowObj.globalThis = windowObj;
  const ctx = vm.createContext(windowObj);
  vm.runInContext(loadFile('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  return { ctx, ls };
}

(async () => {
  // TES 1: Warung ID -> UANG(1500000) mengandung 1.500.000, bukan 1,500,000
  {
    const { ctx } = loadBahasaCoreSandbox({
      km_kode_warung: 'KM-ID-01',
      negara_KM_ID_01: '',
      'negara_KM-ID-01': JSON.stringify({ negara: 'ID' }),
      'mata_uang_simbol_KM-ID-01': 'Rp',
      'mata_uang_sen_KM-ID-01': '0',
    });
    assert.strictEqual(ctx.localeNegaraWarung('KM-ID-01'), 'id-ID');
    const out = ctx.UANG(1500000);
    assert.ok(out.includes('1.500.000'), `Warung ID harus 1.500.000, dapat: ${out}`);
    assert.ok(!out.includes('1,500,000'), `Warung ID tidak boleh 1,500,000, dapat: ${out}`);
    console.log('PASS TES 1: Warung ID format 1.500.000 (' + out + ')');
  }

  // TES 2: Warung MY -> UANG(1500) mengandung 1,500.00, sama seperti lama
  {
    const { ctx } = loadBahasaCoreSandbox({
      km_kode_warung: 'KM-MY-01',
      'negara_KM-MY-01': JSON.stringify({ negara: 'MY' }),
      'mata_uang_simbol_KM-MY-01': 'RM',
      'mata_uang_sen_KM-MY-01': '2',
    });
    assert.strictEqual(ctx.localeNegaraWarung('KM-MY-01'), 'en-MY');
    const out = ctx.UANG(1500);
    assert.strictEqual(out, 'RM 1,500.00', `Warung MY harus RM 1,500.00, dapat: ${out}`);
    assert.strictEqual(ctx.UANG(15.5), 'RM 15.50');
    console.log('PASS TES 2: Warung MY format 1,500.00 (' + out + ')');
  }

  // TES 3: Bahasa UI diganti en/id/ms, format uang tidak berubah (ikut negara warung)
  {
    const { ctx: ctxId, ls: lsId } = loadBahasaCoreSandbox({
      km_kode_warung: 'KM-ID-02',
      'negara_KM-ID-02': JSON.stringify({ negara: 'ID' }),
      'mata_uang_simbol_KM-ID-02': 'Rp',
      'mata_uang_sen_KM-ID-02': '0',
    });
    for (const lang of ['en', 'id', 'ms']) {
      lsId.setItem('bahasa_hp', lang);
      const out = ctxId.UANG(1500000);
      assert.strictEqual(out, 'Rp1.500.000', `Warung ID bahasa=${lang} harus tetap Rp1.500.000, dapat: ${out}`);
    }

    const { ctx: ctxMy, ls: lsMy } = loadBahasaCoreSandbox({
      km_kode_warung: 'KM-MY-02',
      'negara_KM-MY-02': JSON.stringify({ negara: 'MY' }),
      'mata_uang_simbol_KM-MY-02': 'RM',
      'mata_uang_sen_KM-MY-02': '2',
    });
    for (const lang of ['en', 'id', 'ms']) {
      lsMy.setItem('bahasa_hp', lang);
      const out = ctxMy.UANG(1500);
      assert.strictEqual(out, 'RM 1,500.00', `Warung MY bahasa=${lang} harus tetap RM 1,500.00, dapat: ${out}`);
    }
    console.log('PASS TES 3: Ganti bahasa UI en/id/ms tidak mengubah format uang warung ID maupun MY');
  }

  // TES 4: Negara tidak ada tapi mata uang IDR/Rp -> tetap format ID
  {
    const { ctx: ctxRp } = loadBahasaCoreSandbox({
      km_kode_warung: 'KM-OLD-ID1',
      'mata_uang_simbol_KM-OLD-ID1': 'Rp',
      'mata_uang_sen_KM-OLD-ID1': '0',
    });
    assert.strictEqual(ctxRp.localeNegaraWarung('KM-OLD-ID1'), 'id-ID');
    assert.strictEqual(ctxRp.UANG(1500000), 'Rp1.500.000');

    const { ctx: ctxIdr } = loadBahasaCoreSandbox({
      km_kode_warung: 'KM-OLD-ID2',
      'mata_uang_simbol_KM-OLD-ID2': 'IDR',
      'mata_uang_sen_KM-OLD-ID2': '0',
    });
    assert.strictEqual(ctxIdr.localeNegaraWarung('KM-OLD-ID2'), 'id-ID');
    assert.strictEqual(ctxIdr.UANG(1500000), 'Rp1.500.000');
    console.log('PASS TES 4: Negara kosong + mata uang Rp/IDR tetap memakai format id-ID');
  }

  // TES 5: Keduanya tidak ada -> format MY lama (en-MY, RM 1,500.00)
  {
    const { ctx } = loadBahasaCoreSandbox({});
    assert.strictEqual(ctx.localeNegaraWarung(''), 'en-MY');
    assert.strictEqual(ctx.UANG(1500), 'RM 1,500.00');
    console.log('PASS TES 5: Negara & mata uang kosong fallback ke en-MY (RM 1,500.00)');
  }

  // TES 6: Fungsi dengan argumen mata uang -> IDR titik, MYR koma
  {
    // admin_perpanjang.html: fmtAngkaAdmin & fmtHargaAdmin
    const adminHtml = loadFile('admin_perpanjang.html');
    const adminFnStart = adminHtml.indexOf('function fmtAngkaAdmin(');
    const adminFnEnd = adminHtml.indexOf('function setPesan(');
    const adminCtx = vm.createContext({ Number, String, Math, Intl, console });
    vm.runInContext(adminHtml.slice(adminFnStart, adminFnEnd), adminCtx);
    assert.strictEqual(adminCtx.fmtHargaAdmin(1500000, 'IDR'), 'Rp1.500.000');
    assert.strictEqual(adminCtx.fmtHargaAdmin(1500, 'MYR'), 'RM 1,500');
    assert.strictEqual(adminCtx.fmtHargaAdmin(1500.5, 'MYR'), 'RM 1,500.50');
    assert.strictEqual(adminCtx.fmtAngkaAdmin(1500000, 'IDR'), '1.500.000');
    assert.strictEqual(adminCtx.fmtAngkaAdmin(1500.25, 'MYR'), '1,500.25');

    // bayar-lisensi.js: formatHargaDisplay
    const bayarJs = loadFile('bayar-lisensi.js');
    const bStart = bayarJs.indexOf('function hargaTampilan(');
    const bEnd = bayarJs.indexOf('function setMataUangAktif(');
    const bayarCtx = vm.createContext({ CURRENCY: 'MYR', IDR_MULTIPLIER: 3000, Number, String, Math, Intl, isNaN });
    vm.runInContext(bayarJs.slice(bStart, bEnd), bayarCtx);
    assert.strictEqual(bayarCtx.formatHargaDisplay(500, 'IDR', 1500000), 'Rp1.500.000');
    assert.strictEqual(bayarCtx.formatHargaDisplay(1500, 'MYR'), 'RM 1,500');
    assert.strictEqual(bayarCtx.formatHargaDisplay(1500.5, 'MYR'), 'RM 1,500.50');

    // bos-grow.js: formatHargaGrowPayload & bos.js: fmtUangCabang
    const bosJs = loadFile('bos.js');
    const bosGrowJs = loadFile('bos-grow.js');
    const gStart = bosGrowJs.indexOf('function formatHargaGrowPayload(');
    const gEnd = bosGrowJs.indexOf('function setGrowViewMode(');
    const cStart = bosJs.indexOf('function fmtUangCabang(');
    const cEnd = bosJs.indexOf('function hideRingkasanGabunganCabang(');
    const bosCtx = vm.createContext({
      KODE: 'KM-ID',
      Number, String, Math, Intl, isFinite,
      window: { localeNegaraWarung: () => 'id-ID' },
    });
    vm.runInContext(bosGrowJs.slice(gStart, gEnd) + '\n' + bosJs.slice(cStart, cEnd), bosCtx);
    assert.strictEqual(bosCtx.formatHargaGrowPayload(500, 1500000, 'IDR'), 'Rp1.500.000');
    assert.strictEqual(bosCtx.formatHargaGrowPayload(1500, null, 'MYR'), 'RM 1,500');
    assert.strictEqual(bosCtx.formatHargaGrowPayload(1500.5, null, 'MYR'), 'RM 1,500.50');
    assert.strictEqual(bosCtx.fmtUangCabang(1500000, 'Rp', '0'), 'Rp1.500.000');
    bosCtx.window.localeNegaraWarung = () => 'en-MY';
    assert.strictEqual(bosCtx.fmtUangCabang(1500, 'RM', '2'), 'RM 1,500.00');

    // kasir.js: formatUangStruk mengikuti window.localeNegaraWarung
    const kasirJs = loadFile('kasir.js');
    const ksStart = kasirJs.indexOf('function formatUangStruk(');
    const ksEnd = kasirJs.indexOf('function TT(');
    const kasirCtx = vm.createContext({
      KODE: 'KM-STRUK',
      Number, String, Math, Intl,
      FM: (n) => 'FB ' + n,
      window: { localeNegaraWarung: () => 'id-ID' },
    });
    vm.runInContext(kasirJs.slice(ksStart, ksEnd), kasirCtx);
    assert.strictEqual(kasirCtx.formatUangStruk(1500000, 'IDR'), 'Rp1.500.000');
    kasirCtx.window.localeNegaraWarung = () => 'en-MY';
    assert.strictEqual(kasirCtx.formatUangStruk(1500, 'MYR'), 'RM 1,500.00');

    // menu.html: formatNominalCaraA
    const menuHtml = loadFile('menu.html');
    const mStart = menuHtml.indexOf('function formatNominalCaraA(');
    const mEnd = menuHtml.indexOf('function isSafeHttpUrl(');
    const menuCtx = vm.createContext({ Number, String, Math, Intl, FM: (n) => 'FB ' + n });
    vm.runInContext(menuHtml.slice(mStart, mEnd), menuCtx);
    assert.strictEqual(menuCtx.formatNominalCaraA(150000000, 'IDR'), 'Rp1.500.000');
    assert.strictEqual(menuCtx.formatNominalCaraA(150000, 'MYR'), 'RM 1,500.00');

    // worker/pembayaran.mjs: formatNominalSingkat & pesan approve tidak hardcoded id-ID
    const paySrc = loadFile('worker/pembayaran.mjs');
    const pStart = paySrc.indexOf('function formatNominalSingkat(');
    const pEnd = paySrc.indexOf('function normalizeNomorRujukan(');
    const payCtx = vm.createContext({ Number, String, Math, Intl });
    vm.runInContext(paySrc.slice(pStart, pEnd), payCtx);
    assert.strictEqual(payCtx.formatNominalSingkat('Rp', 1500000), 'Rp1.500.000');
    assert.strictEqual(payCtx.formatNominalSingkat('RM', 1500), 'RM1,500');
    assert.strictEqual(payCtx.formatNominalSingkat('RM', 1500.5), 'RM1,500.50');
    assert.ok(!paySrc.includes("jumlahDibayar.toLocaleString('id-ID')"), 'approvePerpanjangOrder/approveAddonOrder tidak boleh hardcoded id-ID');
    assert.ok(paySrc.includes("const locUang = String(mataUang || 'MYR').toUpperCase() === 'IDR' ? 'id-ID' : 'en-MY';"));

    // worker/grow-nightly.mjs: MYR pakai en-MY, IDR pakai id-ID
    const growSrc = loadFile('worker/grow-nightly.mjs');
    assert.ok(growSrc.includes("new Intl.NumberFormat('id-ID'"));
    assert.ok(growSrc.includes("new Intl.NumberFormat('en-MY'"));

    console.log('PASS TES 6: formatHargaDisplay, fmtHargaAdmin, formatHargaGrowPayload, fmtUangCabang, formatUangStruk, formatNominalCaraA, formatNominalSingkat & worker pesan benar');
  }

  // TES 7: 4 fallback inline HTML + fallback FM di bos/dapur/kasir/pelayan/menu memuat logika locale yang sama
  {
    const htmlSpecs = [
      { file: 'bos.html', fn: 'tampilMataUangBos' },
      { file: 'dapur.html', fn: 'tampilDapur' },
      { file: 'kasir.html', fn: 'tampilKasir' },
      { file: 'pelayan.html', fn: 'tampilPelayan' },
    ];
    for (const spec of htmlSpecs) {
      const src = loadFile(spec.file);
      assert.ok(src.includes('window.localeNegaraWarung'), `${spec.file} harus memakai window.localeNegaraWarung`);
      assert.ok(src.includes("localStorage.getItem('negara_'+kU)"), `${spec.file} harus membaca negara_<kode>`);
      assert.ok(src.includes("'id-ID'") && src.includes("'en-MY'"), `${spec.file} harus memuat id-ID dan en-MY`);
      assert.ok(src.includes('new Intl.NumberFormat(loc,'), `${spec.file} harus memakai Intl.NumberFormat(loc,...)`);
      assert.ok(!src.includes("replace(/\\B(?=(\\d{3})+(?!\\d))/g,',')"), `${spec.file} tidak boleh memakai regex koma hardcoded`);
    }

    for (const f of ['bos.js', 'dapur.js', 'kasir.js', 'pelayan.js', 'menu.html']) {
      const src = loadFile(f);
      const fmIdx = src.indexOf('function FM(n){');
      assert.ok(fmIdx >= 0, `${f} harus punya function FM(n)`);
      const fmBody = src.slice(fmIdx, fmIdx + 480);
      assert.ok(fmBody.includes('window.localeNegaraWarung'), `${f} FM fallback harus memakai window.localeNegaraWarung`);
      assert.ok(!fmBody.includes("currency:'MYR'") && !fmBody.includes("'en-US'"), `${f} FM fallback tidak boleh hardcoded MYR/en-US`);
    }
    console.log('PASS TES 7: 4 fallback inline HTML & 5 fallback FM sesuai kontrak locale negara');
  }

  console.log('SEMUA TES PERBAIKAN 4D1 LULUS!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
