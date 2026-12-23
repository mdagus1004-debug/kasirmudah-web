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

const EXPECTED_SUPPLIER_GLOBALS = [
  'muatSupplierBos',
  'bukaModalSupplier',
  'tutupModalSupplier',
  'simpanSupplierBos',
  'toggleSupplierBos',
  'muatPembelianBos',
  'bukaModalPembelian',
  'tutupModalPembelian',
  'onUbahCaraBayarPembelian',
  'tambahBarisPembelian',
  'hapusBarisPembelian',
  'onUbahBarisPembelian',
  'simpanPembelianBos',
  'bukaModalBatalPembelian',
  'tutupModalBatalPembelian',
  'konfirmBatalPembelianBos',
  'muatHutangRingkasanBos',
  'bukaRuangHutangBos',
  'bukaModalBayarHutang',
  'tutupModalBayarHutang',
  'simpanBayarHutangBos',
  'bukaModalBatalBayar',
  'tutupModalBatalBayar',
  'konfirmBatalBayarBos',
];

function makeFakeEl(id) {
  const classes = new Set();
  return {
    id,
    value: '',
    textContent: '',
    innerText: '',
    innerHTML: '',
    placeholder: '',
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute() {},
    getAttribute() { return ''; },
    scrollIntoView() {},
  };
}

function extractLazyLoaderBlock() {
  const bosJs = read('bos.js');
  const start = bosJs.indexOf('async function simpanBahasaBosKeServer(');
  const end = bosJs.indexOf('function tampilLupaPin()', start);
  assert.ok(start > -1 && end > start, 'Blok bahasa umum & lazy loader bos.js harus ditemukan');
  return bosJs.slice(start, end);
}

function extractBalancedFunc(src, name) {
  const sig = `function ${name}(`;
  const start = src.indexOf(sig);
  assert.ok(start > -1, `Fungsi ${name} tidak ditemukan`);
  const braceStart = src.indexOf('{', start);
  assert.ok(braceStart > -1, `Body fungsi ${name} tidak ditemukan`);
  let depth = 0;
  for (let i = braceStart; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Kurung tutup fungsi ${name} tidak seimbang`);
}

function createBahasaEnv(negara) {
  const store = {
    km_kode_warung: 'KM-' + negara,
    ['negara_KM-' + negara]: JSON.stringify({ negara }),
  };
  const win = {};
  const ctx = {
    console,
    Intl,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    Error,
    Set,
    Map,
    isFinite,
    isNaN,
    parseFloat,
    parseInt,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    location: { search: '', pathname: '/bos.html', href: 'http://localhost/bos.html' },
    document: {
      documentElement: { lang: 'id' },
      getElementById: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    window: win,
  };
  Object.assign(win, ctx);
  win.window = win;
  ctx.self = win;
  vm.runInNewContext(read('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  ctx.KODE = 'KM-' + negara;
  return { ctx, win };
}

await test('1. bos.html dan daftar boot awal tidak memuat bos-supplier.js; bos.js tidak lagi berisi implementasi Supplier/Pembelian/Hutang', async () => {
  const bosHtml = read('bos.html');
  assert.ok(!/<script[^>]+src=["'][^"']*bos-supplier\.js/i.test(bosHtml), 'bos.html tidak boleh memuat bos-supplier.js via tag <script>');
  assert.ok(!/window\.kmMuatSetelahBahasa\(\[[^\]]*bos-supplier\.js/i.test(bosHtml), 'kmMuatSetelahBahasa tidak boleh memuat bos-supplier.js saat boot');

  const bosJs = read('bos.js');
  assert.ok(!bosJs.includes('function muatSupplierBos('), 'muatSupplierBos harus sudah dipindah ke bos-supplier.js');
  assert.ok(!bosJs.includes('function simpanPembelianBos('), 'simpanPembelianBos harus sudah dipindah ke bos-supplier.js');
  assert.ok(!bosJs.includes('function muatHutangRingkasanBos('), 'muatHutangRingkasanBos harus sudah dipindah ke bos-supplier.js');
  assert.ok(!bosJs.includes('function simpanBayarHutangBos('), 'simpanBayarHutangBos harus sudah dipindah ke bos-supplier.js');

  const supJs = read('bos-supplier.js');
  for (const fn of EXPECTED_SUPPLIER_GLOBALS) {
    assert.ok(new RegExp(`(async\\s+)?function ${fn}\\(`).test(supJs), `bos-supplier.js wajib mendefinisikan ${fn}`);
    assert.ok(supJs.includes(`window.${fn} = ${fn};`), `bos-supplier.js wajib mengekspor window.${fn}`);
  }
});

await test('2. sw.js mem-precache bos-supplier.js?v=13.4 untuk mode offline', async () => {
  const swJs = read('sw.js');
  const coreMatch = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  assert.ok(coreMatch[1].includes("'bos-supplier.js?v=13.4'"), 'sw.js CORE wajib memuat bos-supplier.js?v=13.4');
  assert.ok(fs.existsSync(path.join(ROOT, 'bos-supplier.js')), 'bos-supplier.js harus ada di disk');
});

await test('3. Stub pemanggil luar memuat bos-supplier.js sekali walau paralel, menampilkan Memuat..., mendelegasikan, dan menangani gagal muat serta retry', async () => {
  const lazyCode = extractLazyLoaderBlock();

  // A. Sukses muat & delegasi (sekali saja walau dipanggil paralel)
  const els = new Map([
    ['listSupplierBos', makeFakeEl('listSupplierBos')],
    ['listPembelianBos', makeFakeEl('listPembelianBos')],
    ['listHutangSupplierBos', makeFakeEl('listHutangSupplierBos')],
    ['supModalErr', makeFakeEl('supModalErr')],
    ['pmbModalErr', makeFakeEl('pmbModalErr')],
    ['pmbBatalErr', makeFakeEl('pmbBatalErr')],
    ['htgBayarErr', makeFakeEl('htgBayarErr')],
    ['htgBatalBayarErr', makeFakeEl('htgBatalBayarErr')],
  ]);
  const injected = [];
  const called = [];
  const obj = {
    Promise, Error, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
    setTimeout, clearTimeout,
    KODE: 'KM-TEST',
    apiPost: async () => ({ ok: true }),
    TT: (_k, fb) => fb,
    document: {
      getElementById: (id) => els.get(id) || null,
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) {
          injected.push(el.src);
          el.parentNode = this;
          setTimeout(() => {
            for (const fn of EXPECTED_SUPPLIER_GLOBALS) {
              obj[fn] = async (...args) => {
                called.push({ fn, args });
                return `REAL:${fn}`;
              };
            }
            if (el.onload) el.onload();
          }, 5);
        },
        removeChild() {},
      },
    },
  };
  obj.window = obj;
  vm.runInContext(lazyCode, vm.createContext(obj), { filename: 'bos.js#supplier-lazy' });

  for (const fn of EXPECTED_SUPPLIER_GLOBALS) {
    assert.equal(typeof obj[fn], 'function', `Stub window.${fn} wajib tersedia sebelum bos-supplier.js dimuat`);
    assert.equal(obj[fn].__kmLazyStub, true, `window.${fn} awal harus berupa lazy stub`);
  }

  const p1 = obj.muatSupplierBos();
  const p2 = obj.muatPembelianBos();
  const p3 = obj.bukaRuangHutangBos();
  assert.equal(els.get('listSupplierBos').textContent, 'Memuat...', 'Harus menampilkan Memuat... di listSupplierBos');
  assert.equal(els.get('listPembelianBos').textContent, 'Memuat...', 'Harus menampilkan Memuat... di listPembelianBos');
  assert.equal(els.get('listHutangSupplierBos').textContent, 'Memuat...', 'Harus menampilkan Memuat... di listHutangSupplierBos');

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(r1, 'REAL:muatSupplierBos');
  assert.equal(r2, 'REAL:muatPembelianBos');
  assert.equal(r3, 'REAL:bukaRuangHutangBos');
  assert.deepEqual(injected, ['bos-supplier.js?v=13.4'], 'bos-supplier.js hanya boleh disuntikkan sekali walau dipanggil paralel');
  assert.equal(called.filter((c) => c.fn === 'bukaRuangHutangBos').length, 1);

  // B. Gagal muat (offline) -> pesan ramah, tidak lempar error mentah, dan retry berhasil
  let attempts = 0;
  const elsFail = new Map([
    ['listHutangSupplierBos', makeFakeEl('listHutangSupplierBos')],
    ['listSupplierBos', makeFakeEl('listSupplierBos')],
  ]);
  const failObj = {
    Promise, Error, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
    setTimeout, clearTimeout,
    KODE: 'KM-TEST',
    apiPost: async () => ({ ok: true }),
    TT: (_k, fb) => fb,
    document: {
      getElementById: (id) => elsFail.get(id) || null,
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) {
          attempts += 1;
          el.parentNode = this;
          setTimeout(() => {
            if (attempts === 1) {
              if (el.onerror) el.onerror();
            } else {
              for (const fn of EXPECTED_SUPPLIER_GLOBALS) {
                failObj[fn] = async () => `RETRY_OK:${fn}`;
              }
              if (el.onload) el.onload();
            }
          }, 0);
        },
        removeChild() {},
      },
    },
  };
  failObj.window = failObj;
  vm.runInContext(lazyCode, vm.createContext(failObj), { filename: 'bos.js#supplier-lazy-fail' });

  const failRes = await failObj.muatHutangRingkasanBos();
  assert.equal(failRes, null, 'Gagal muat lewat stub tidak boleh melempar error mentah');
  assert.match(elsFail.get('listHutangSupplierBos').textContent, /Gagal memuat fitur Supplier/i);
  assert.equal(attempts, 1);

  const retryRes = await failObj.muatSupplierBos();
  assert.equal(attempts, 2, 'Promise gagal harus dibersihkan agar bisa dicoba ulang');
  assert.equal(retryRes, 'RETRY_OK:muatSupplierBos');
});

await test('4. Sesudah bos-supplier.js dimuat, semua global sama serta formatUang & parseUangInput 4G tepat (Rp/"15.000" ID, RM & sen desimal MY)', async () => {
  const bosJs = read('bos.js');
  const supJs = read('bos-supplier.js');
  const bosFm = extractBalancedFunc(bosJs, 'FM');
  const bosToAngka = extractBalancedFunc(bosJs, 'toAngka');

  const checkCountry = (negara) => {
    const els = new Map([
      ['dashHtgTotal', makeFakeEl('dashHtgTotal')],
      ['dashHtgMingguIni', makeFakeEl('dashHtgMingguIni')],
      ['dashHtgLewat', makeFakeEl('dashHtgLewat')],
      ['dashHtgLewatWrap', makeFakeEl('dashHtgLewatWrap')],
      ['pmbDraftTotal', makeFakeEl('pmbDraftTotal')],
    ]);
    const { ctx, win } = createBahasaEnv(negara);
    ctx.document.getElementById = (id) => els.get(id) || null;
    ctx.TT = (_k, fb) => fb || _k;
    ctx.esc = (s) => String(s ?? '');
    ctx.escAttr = (s) => String(s ?? '');
    ctx.apiPost = async () => ({ ok: true });
    ctx.resolveActionBtn = () => null;
    ctx.setBtnBusy = () => {};
    ctx.tampilFeedbackBos = () => {};
    ctx.tanganiErrorBos = (e) => { throw e; };
    ctx.gantiTabBos = () => {};
    ctx.bahanBosRows = [];
    ctx.todayYmdTzFallback = () => '2026-12-23';

    vm.runInNewContext(`${bosFm}\n${bosToAngka}\n${supJs}`, ctx, { filename: 'bos-supplier.js' });
    for (const fn of EXPECTED_SUPPLIER_GLOBALS) {
      assert.equal(typeof win[fn], 'function', `window.${fn} wajib tersedia sesudah bos-supplier.js dimuat`);
      assert.notEqual(win[fn].__kmLazyStub, true, `window.${fn} harus sudah diganti fungsi asli`);
    }
    return { ctx, els };
  };

  // ID: formatUang -> Rp tanpa desimal; parseUangInput/toAngka -> "15.000" === 15000
  const idRun = checkCountry('ID');
  assert.equal(idRun.ctx.toAngka('15.000'), 15000, 'ID "15.000" harus dibaca 15000');
  idRun.ctx.hutangSummaryBos = { total_hutang: 150000, jatuh_tempo_minggu_ini: 50000, lewat_jatuh_tempo: 15000, lewat_jatuh_tempo_sen: 1500000 };
  idRun.ctx.renderDashboardHutangCard();
  assert.equal(idRun.els.get('dashHtgTotal').innerText, 'Rp150.000');
  assert.equal(idRun.els.get('dashHtgMingguIni').innerText, 'Rp50.000');
  assert.equal(idRun.els.get('dashHtgLewat').innerText, 'Rp15.000');
  assert.ok(!idRun.els.get('dashHtgTotal').innerText.includes('RM'));

  // MY: formatUang -> RM dengan 2 sen desimal; parseUangInput/toAngka -> "15.50" === 15.5 tanpa dibulatkan
  const myRun = checkCountry('MY');
  assert.equal(myRun.ctx.toAngka('15.50'), 15.5, 'MY "15.50" tidak boleh dibulatkan');
  myRun.ctx.hutangSummaryBos = { total_hutang: 1234.5, jatuh_tempo_minggu_ini: 99.75, lewat_jatuh_tempo: 12.25, lewat_jatuh_tempo_sen: 1225 };
  myRun.ctx.renderDashboardHutangCard();
  assert.equal(myRun.els.get('dashHtgTotal').innerText, 'RM 1,234.50');
  assert.equal(myRun.els.get('dashHtgMingguIni').innerText, 'RM 99.75');
  assert.equal(myRun.els.get('dashHtgLewat').innerText, 'RM 12.25');
  assert.ok(!myRun.els.get('dashHtgTotal').innerText.includes('Rp'));
});

await test('5. simpanBahasaBosKeServer ada di bos.js (bukan bos-grow.js) dan berjalan tanpa memuat bos-grow.js', async () => {
  const bosJs = read('bos.js');
  const growJs = read('bos-grow.js');
  assert.ok(bosJs.includes('async function simpanBahasaBosKeServer('), 'simpanBahasaBosKeServer wajib ada di bos.js');
  assert.ok(!growJs.includes('simpanBahasaBosKeServer'), 'bos-grow.js tidak boleh lagi memuat simpanBahasaBosKeServer');

  const lazyCode = extractLazyLoaderBlock();
  const injected = [];
  const apiCalls = [];
  const obj = {
    Promise, Error, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
    setTimeout, clearTimeout,
    KODE: 'KM-LANG',
    TT: (_k, fb) => fb,
    apiPost: async (url, body) => { apiCalls.push({ url, body }); return { ok: true }; },
    document: {
      getElementById: () => null,
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) { injected.push(el.src); },
        removeChild() {},
      },
    },
  };
  obj.window = obj;
  vm.runInContext(lazyCode, vm.createContext(obj), { filename: 'bos.js#lang-check' });

  assert.equal(typeof obj.simpanBahasaBosKeServer, 'function');
  assert.notEqual(obj.simpanBahasaBosKeServer.__kmLazyStub, true, 'simpanBahasaBosKeServer tidak boleh berupa lazy stub');

  await obj.simpanBahasaBosKeServer('id');
  assert.deepEqual(injected, [], 'Ganti bahasa tidak boleh memuat bos-grow.js maupun bos-supplier.js');
  assert.deepEqual(JSON.parse(JSON.stringify(apiCalls)), [{ url: '/api/grow/bahasa', body: { kode_warung: 'KM-LANG', bahasa: 'id' } }]);
});

console.log(`HASIL paket-core4-supplier-lazy: ${passed}/5 lulus`);
