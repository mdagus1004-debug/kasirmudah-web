const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function loadFile(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeMockStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem(k) { return m.has(String(k)) ? m.get(String(k)) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(String(k)); },
    clear() { m.clear(); },
  };
}

function loadBahasaCore(initialStorage = {}) {
  const ls = makeMockStorage(initialStorage);
  const w = {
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
    Intl, Math, Number, String, Object, Array, JSON, Date, Promise,
    parseInt, parseFloat, isFinite, isNaN, console,
  };
  w.window = w;
  w.globalThis = w;
  const ctx = vm.createContext(w);
  vm.runInContext(loadFile('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  return { ctx, ls };
}

// Tanggal & jam tetap yang tidak ambigu: 23 Desember 2026
const FIXED_ID_ISO = '2026-12-23T08:04:00.000Z'; // 15:04 WIB (Asia/Jakarta)
const FIXED_MY_ISO = '2026-12-23T07:04:00.000Z'; // 15:04 MYT (Asia/Kuala_Lumpur)

(async () => {
  // TES 1: UI en + warung ID -> en-ID, 23/12/2026 atau 23 Dec 2026, BUKAN 12/23/2026, jam 24 jam
  {
    const { ctx } = loadBahasaCore({
      bahasa_hp: 'en',
      km_kode_warung: 'KM-ID-01',
      'negara_KM-ID-01': JSON.stringify({ negara: 'ID' }),
    });
    const loc = ctx.getLocaleTanggalBahasa();
    assert.strictEqual(loc, 'en-ID');
    const dateStr = new Date(FIXED_ID_ISO).toLocaleDateString(loc, { timeZone: 'Asia/Jakarta' });
    const fullStr = new Date(FIXED_ID_ISO).toLocaleString(loc, { timeZone: 'Asia/Jakarta' });
    const shortStr = new Date(FIXED_ID_ISO).toLocaleString(loc, { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = new Date(FIXED_ID_ISO).toLocaleTimeString(loc, { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
    assert.ok(dateStr.includes('23/12/2026'), 'Harus 23/12/2026, dapat: ' + dateStr);
    assert.ok(!dateStr.includes('12/23/2026') && !fullStr.includes('12/23/2026'), 'Tidak boleh format US 12/23/2026');
    assert.ok(/23\s+Dec\s+2026/i.test(shortStr), 'Harus 23 Dec 2026, dapat: ' + shortStr);
    assert.ok(timeStr.includes('15') && timeStr.includes('04') && !/am|pm/i.test(timeStr), 'Jam warung ID harus 24 jam, dapat: ' + timeStr);
    console.log('PASS TES 1: UI en + warung ID ->', loc, '|', dateStr, '|', shortStr, '|', timeStr);
  }

  // TES 2: UI en + warung MY -> en-MY, pola hari/bulan sama, jam 12 dengan AM/PM
  {
    const { ctx } = loadBahasaCore({
      bahasa_hp: 'en',
      km_kode_warung: 'KM-MY-01',
      'negara_KM-MY-01': JSON.stringify({ negara: 'MY' }),
    });
    const loc = ctx.getLocaleTanggalBahasa();
    assert.strictEqual(loc, 'en-MY');
    const dateStr = new Date(FIXED_MY_ISO).toLocaleDateString(loc, { timeZone: 'Asia/Kuala_Lumpur' });
    const shortStr = new Date(FIXED_MY_ISO).toLocaleString(loc, { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = new Date(FIXED_MY_ISO).toLocaleTimeString(loc, { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit' });
    assert.ok(dateStr.includes('23/12/2026'), 'Harus 23/12/2026, dapat: ' + dateStr);
    assert.ok(!dateStr.includes('12/23/2026'), 'Tidak boleh format US 12/23/2026');
    assert.ok(/23\s+Dec\s+2026/i.test(shortStr), 'Harus 23 Dec 2026, dapat: ' + shortStr);
    assert.ok(/0?3:04\s*(am|pm)/i.test(timeStr), 'Jam warung MY harus 12 jam AM/PM, dapat: ' + timeStr);
    console.log('PASS TES 2: UI en + warung MY ->', loc, '|', dateStr, '|', shortStr, '|', timeStr);
  }

  // TES 3: UI id + warung ID -> id-ID, nama bulan Indonesia
  {
    const { ctx } = loadBahasaCore({
      bahasa_hp: 'id',
      km_kode_warung: 'KM-ID-02',
      'negara_KM-ID-02': JSON.stringify({ negara: 'ID' }),
    });
    const loc = ctx.getLocaleTanggalBahasa();
    assert.strictEqual(loc, 'id-ID');
    const monthLong = new Date(FIXED_ID_ISO).toLocaleDateString(loc, { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', year: 'numeric' });
    assert.ok(/Desember/i.test(monthLong), 'Harus bulan Indonesia Desember, dapat: ' + monthLong);
    console.log('PASS TES 3: UI id + warung ID ->', loc, '|', monthLong);
  }

  // TES 4: UI ms + warung MY -> ms-MY, nama bulan Melayu
  {
    const { ctx } = loadBahasaCore({
      bahasa_hp: 'ms',
      km_kode_warung: 'KM-MY-02',
      'negara_KM-MY-02': JSON.stringify({ negara: 'MY' }),
    });
    const loc = ctx.getLocaleTanggalBahasa();
    assert.strictEqual(loc, 'ms-MY');
    const monthLong = new Date(FIXED_MY_ISO).toLocaleDateString(loc, { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'long', year: 'numeric' });
    assert.ok(/Disember/i.test(monthLong), 'Harus bulan Melayu Disember, dapat: ' + monthLong);
    console.log('PASS TES 4: UI ms + warung MY ->', loc, '|', monthLong);
  }

  // TES 5: Negara tidak diketahui -> perilaku lama per bahasa (ms->MY, id->ID, en->MY), plus fallback mata uang
  {
    const { ctx, ls } = loadBahasaCore({ bahasa_hp: 'ms' });
    assert.strictEqual(ctx.getLocaleTanggalBahasa(), 'ms-MY');
    ls.setItem('bahasa_hp', 'id');
    assert.strictEqual(ctx.getLocaleTanggalBahasa(), 'id-ID');
    ls.setItem('bahasa_hp', 'en');
    assert.strictEqual(ctx.getLocaleTanggalBahasa(), 'en-MY');

    // Fallback mata uang bila negara_<kode> tidak ada
    ls.setItem('km_kode_warung', 'KM-OLD-RP');
    ls.setItem('mata_uang_simbol_KM-OLD-RP', 'Rp');
    assert.strictEqual(ctx.getLocaleTanggalBahasa('en'), 'en-ID');
    assert.strictEqual(ctx.getLocaleTanggalBahasa('ms'), 'ms-ID');
    ls.setItem('mata_uang_simbol_KM-OLD-RP', 'RM');
    assert.strictEqual(ctx.getLocaleTanggalBahasa('en'), 'en-MY');
    assert.strictEqual(ctx.getLocaleTanggalBahasa('id'), 'id-MY');
    console.log('PASS TES 5: Negara tidak diketahui & fallback mata uang benar');
  }

  // TES 6: Ganti bahasa UI tidak mengubah pola hari/bulan warung yang sama
  {
    const { ctx, ls } = loadBahasaCore({
      km_kode_warung: 'KM-STABLE-ID',
      'negara_KM-STABLE-ID': JSON.stringify({ negara: 'ID' }),
    });
    for (const lang of ['ms', 'id', 'en']) {
      ls.setItem('bahasa_hp', lang);
      const loc = ctx.getLocaleTanggalBahasa();
      assert.strictEqual(loc, lang + '-ID');
      const d = new Date(FIXED_ID_ISO).toLocaleDateString(loc, { timeZone: 'Asia/Jakarta' });
      assert.strictEqual(d, '23/12/2026', `Warung ID bahasa=${lang} harus tetap 23/12/2026, dapat: ${d}`);
    }

    ls.setItem('km_kode_warung', 'KM-STABLE-MY');
    ls.setItem('negara_KM-STABLE-MY', JSON.stringify({ negara: 'MY' }));
    for (const lang of ['ms', 'id', 'en']) {
      ls.setItem('bahasa_hp', lang);
      const loc = ctx.getLocaleTanggalBahasa();
      assert.strictEqual(loc, lang + '-MY');
      const d = new Date(FIXED_MY_ISO).toLocaleDateString(loc, { timeZone: 'Asia/Kuala_Lumpur' });
      assert.strictEqual(d, '23/12/2026', `Warung MY bahasa=${lang} harus tetap 23/12/2026, dapat: ${d}`);
    }
    console.log('PASS TES 6: Ganti bahasa UI ms/id/en tidak mengubah pola hari/bulan 23/12/2026');
  }

  // TES 7: formatJamAbsenBos & formatJamAbsenKasir -> 24 jam untuk ID, ikut locale (12 jam) untuk MY
  // dan hitungOmset tetap memakai hour12: false untuk perhitungan 0-23
  {
    const bosJs = loadFile('bos.js');
    const bosAbsensiJs = loadFile('bos-absensi.js');
    const bStart = bosAbsensiJs.indexOf('function formatJamAbsenBos(');
    const bEnd = bosAbsensiJs.indexOf('function formatDurasiAbsenBos(');
    const bosCtx = vm.createContext({
      KODE: 'KM-ABS-ID',
      tzWarung: () => 'Asia/Jakarta',
      localeTanggalBos: () => bosCtx.window.getLocaleTanggalBahasa(),
      window: {
        getLocaleTanggalBahasa: () => 'en-ID',
        localeNegaraWarung: () => 'id-ID',
      },
      Date, String,
    });
    vm.runInContext(bosAbsensiJs.slice(bStart, bEnd), bosCtx);
    const jamBosId = bosCtx.formatJamAbsenBos(FIXED_ID_ISO);
    assert.ok(jamBosId.includes('15') && jamBosId.includes('04') && !/am|pm|ptg/i.test(jamBosId), 'Jam absen BOS ID harus 24 jam, dapat: ' + jamBosId);

    bosCtx.tzWarung = () => 'Asia/Kuala_Lumpur';
    bosCtx.window.getLocaleTanggalBahasa = () => 'en-MY';
    bosCtx.window.localeNegaraWarung = () => 'en-MY';
    const jamBosMyEn = bosCtx.formatJamAbsenBos(FIXED_MY_ISO);
    assert.ok(/0?3:04\s*(am|pm)/i.test(jamBosMyEn), 'Jam absen BOS MY (en) harus 12 jam, dapat: ' + jamBosMyEn);

    bosCtx.window.getLocaleTanggalBahasa = () => 'ms-MY';
    const jamBosMyMs = bosCtx.formatJamAbsenBos(FIXED_MY_ISO);
    assert.ok(/0?3:04\s*(pg|ptg|mlm)/i.test(jamBosMyMs), 'Jam absen BOS MY (ms) harus 12 jam, dapat: ' + jamBosMyMs);

    const kasirJs = loadFile('kasir.js');
    const kStart = kasirJs.indexOf('function formatJamAbsenKasir(');
    const kEnd = kasirJs.indexOf('function formatDurasiAbsenKasir(');
    const kasirCtx = vm.createContext({
      KODE: 'KM-ABS-K',
      tzWarung: () => 'Asia/Jakarta',
      window: {
        getLocaleTanggalBahasa: () => 'en-ID',
        localeNegaraWarung: () => 'id-ID',
      },
      Date, String,
    });
    vm.runInContext(kasirJs.slice(kStart, kEnd), kasirCtx);
    const jamKasirId = kasirCtx.formatJamAbsenKasir(FIXED_ID_ISO);
    assert.ok(jamKasirId.includes('15') && jamKasirId.includes('04') && !/am|pm|ptg/i.test(jamKasirId), 'Jam absen Kasir ID harus 24 jam, dapat: ' + jamKasirId);

    kasirCtx.tzWarung = () => 'Asia/Kuala_Lumpur';
    kasirCtx.window.getLocaleTanggalBahasa = () => 'en-MY';
    kasirCtx.window.localeNegaraWarung = () => 'en-MY';
    const jamKasirMy = kasirCtx.formatJamAbsenKasir(FIXED_MY_ISO);
    assert.ok(/0?3:04\s*(am|pm)/i.test(jamKasirMy), 'Jam absen Kasir MY (en) harus 12 jam, dapat: ' + jamKasirMy);

    // hitungOmset tetap memakai hour12: false untuk bucket 0-23
    assert.ok(bosJs.includes("toLocaleTimeString(localeTanggalBos(), { timeZone: tzWarung(), hour: '2-digit', hour12: false })"));

    // Semua pemanggil kelompok (b) tetap lewat getLocaleTanggalBahasa / localeTanggalBos / formatWaktuSnapshot
    assert.ok(bosJs.includes('function localeTanggalBos()') && bosJs.includes('window.getLocaleTanggalBahasa()'));
    assert.ok(loadFile('offline.js').includes('window.getLocaleTanggalBahasa()'));
    assert.ok(loadFile('dapur.js').includes('window.getLocaleTanggalBahasa()'));
    assert.ok(loadFile('pelayan.js').includes('window.getLocaleTanggalBahasa()'));
    assert.ok(kasirJs.includes('new Date().toLocaleString(typeof window.getLocaleTanggalBahasa'));
    console.log('PASS TES 7: Jam absen ID=24j, MY=12j (' + jamBosMyEn + ' / ' + jamBosMyMs + '); hitungOmset tetap 0-23');
  }

  console.log('SEMUA TES PERBAIKAN 4D2 LULUS!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
