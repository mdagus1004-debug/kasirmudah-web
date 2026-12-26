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

const MODULES = [
  {
    key: 'akun',
    file: 'bos-akun-uang.js',
    src: 'bos-akun-uang.js?v=13.4',
    ensureFn: 'ensureBosAkunUangLoaded',
    globals: [
      'muatAkunUangBos',
      'bukaModalAkunUang',
      'tutupModalAkunUang',
      'simpanAkunUangBos',
      'toggleAkunUangBos',
      'bukaModalTransferAkun',
      'tutupModalTransferAkun',
      'simpanTransferAkunBos',
      'bukaModalMutasiAkun',
      'tutupModalMutasiAkun',
      'muatMutasiAkunBos',
      'bukaBoxBatalTransfer',
      'batalTransferAkunBos',
    ],
    parallelCalls: [
      ['muatAkunUangBos', 'listAkunUangBos'],
      ['simpanAkunUangBos', 'akunModalErr'],
      ['simpanTransferAkunBos', 'trfModalErr'],
      ['muatMutasiAkunBos', 'listMutasiAkunBos'],
    ],
  },
  {
    key: 'biaya',
    file: 'bos-biaya.js',
    src: 'bos-biaya.js?v=13.4',
    ensureFn: 'ensureBosBiayaLoaded',
    globals: [
      'gantiTabLaporanKeu',
      'muatKeuanganBos',
      'bukaModalBiaya',
      'tutupModalBiaya',
      'simpanBiayaBos',
      'bukaModalKategoriBiaya',
      'tutupModalKategoriBiaya',
      'simpanKategoriBiayaBos',
      'bukaModalBatalBiaya',
      'tutupModalBatalBiaya',
      'konfirmBatalBiayaBos',
    ],
    parallelCalls: [
      ['muatKeuanganBos', 'listBiayaBos'],
      ['gantiTabLaporanKeu', 'laporanLabaRugiBody'],
      ['simpanBiayaBos', 'biayaModalErr'],
      ['konfirmBatalBiayaBos', 'batalBiayaErr'],
    ],
  },
  {
    key: 'saluran',
    file: 'bos-saluran.js',
    src: 'bos-saluran.js?v=13.4',
    ensureFn: 'ensureBosSaluranLoaded',
    globals: [
      'muatSaluranConfigBos',
      'tambahSaluranCustomBos',
      'simpanSaluranConfigBos',
      'gantiModeRekapSaluranBos',
      'muatSaluranRekapBos',
      'muatSaluranBos',
    ],
    parallelCalls: [
      ['muatSaluranConfigBos', 'saluranConfigInfo'],
      ['muatSaluranBos', 'saluranRekapBody'],
      ['muatSaluranRekapBos', 'saluranRekapBody'],
    ],
  },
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
    className: '',
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute() {},
    getAttribute() { return ''; },
  };
}

function extractLazyLoaderBlock() {
  const bosJs = read('bos.js');
  const start = bosJs.indexOf('var _scriptPromisesBos = {};');
  const end = bosJs.indexOf('function tampilLupaPin()', start);
  assert.ok(start > -1 && end > start, 'Blok lazy loader bos.js harus ditemukan');
  return bosJs.slice(start, end);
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
    Promise,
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
      documentElement: { lang: negara === 'MY' ? 'ms' : 'id' },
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

await test('1. bos.html dan boot awal tidak memuat ketiga modul; bos.js bersih tapi fondasi, helper bersama, dinding negara & __kmPageBusy utuh', async () => {
  const bosHtml = read('bos.html');
  const bosJs = read('bos.js');

  for (const mod of MODULES) {
    const reFile = mod.file.replace(/\./g, '\\.');
    assert.ok(!new RegExp(`<script[^>]+src=["'][^"']*${reFile}`, 'i').test(bosHtml), `bos.html tidak boleh memuat ${mod.file} via <script>`);
    assert.ok(!new RegExp(`window\\.kmMuatSetelahBahasa\\(\\[[^\\]]*${reFile}`, 'i').test(bosHtml), `kmMuatSetelahBahasa tidak boleh memuat ${mod.file}`);

    const modSrc = read(mod.file);
    for (const fn of mod.globals) {
      assert.ok(!bosJs.includes(`function ${fn}(`), `${fn} harus sudah dipindah dari bos.js`);
      assert.ok(new RegExp(`(async\\s+)?function ${fn}\\(`).test(modSrc), `${mod.file} wajib mendefinisikan ${fn}`);
      assert.ok(modSrc.includes(`window.${fn} = ${fn};`), `${mod.file} wajib mengekspor window.${fn}`);
    }
  }

  // Shared state & tiny helpers kept in bos.js so bos-supplier.js, hitungOmset, and teksLaporan stay safe
  for (const keep of [
    'let akunUangBosRows = [];',
    'let akunSummaryBos = null;',
    'function _labelJenisAkun(',
    'function _buildAkunSelectHtml(',
    'let biayaKategoriBosRows = [];',
    'let biayaBosRows = [];',
    'let biayaSummaryBos = null;',
    'let laporanLabaRugiBos = null;',
    'let laporanArusKasBos = null;',
    'function _getActiveKeuRange(',
    'function _labelKategoriBiaya(',
    'function terapkanDindingNegaraBos(',
    'window.muatNegaraBos = muatNegaraBos;',
    'window.__kmPageBusy = function(){',
  ]) {
    assert.ok(bosJs.includes(keep), `bos.js wajib tetap memuat: ${keep}`);
  }
});

await test('2. sw.js mem-precache bos-akun-uang.js, bos-biaya.js, bos-saluran.js dan menjaga CACHE = kasirmudah-v68', async () => {
  const swJs = read('sw.js');
  assert.ok(swJs.includes("const CACHE = 'kasirmudah-v68';"), 'CACHE sw.js harus tetap kasirmudah-v68');
  const coreMatch = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  for (const mod of MODULES) {
    assert.ok(coreMatch[1].includes(`'${mod.src}'`), `sw.js CORE wajib memuat ${mod.src}`);
    assert.ok(fs.existsSync(path.join(ROOT, mod.file)), `${mod.file} wajib ada di disk`);
  }
});

await test('3. Stub lazy ketiga modul memuat sekali walau paralel, menampilkan Memuat..., mendelegasikan, serta menangani gagal muat & retry', async () => {
  const lazyCode = extractLazyLoaderBlock();

  for (const mod of MODULES) {
    // A. Paralel & delegasi
    const els = new Map();
    for (const [, elId] of mod.parallelCalls) els.set(elId, makeFakeEl(elId));
    const injected = [];
    const obj = {
      Promise, Error, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
      setTimeout, clearTimeout,
      TT: (_k, fb) => fb,
      document: {
        getElementById: (id) => els.get(id) || null,
        createElement: () => ({ src: '', async: false, parentNode: null }),
        head: {
          appendChild(el) {
            injected.push(el.src);
            el.parentNode = this;
            setTimeout(() => {
              for (const fn of mod.globals) obj[fn] = async () => `REAL:${fn}`;
              if (el.onload) el.onload();
            }, 5);
          },
          removeChild() {},
        },
      },
    };
    obj.window = obj;
    vm.runInContext(lazyCode, vm.createContext(obj), { filename: `bos.js#${mod.key}-lazy` });

    for (const fn of mod.globals) {
      assert.equal(typeof obj[fn], 'function', `Stub window.${fn} harus ada sebelum ${mod.file} dimuat`);
      assert.equal(obj[fn].__kmLazyStub, true, `window.${fn} awal harus berupa lazy stub`);
    }

    const promises = mod.parallelCalls.map(([fn]) => obj[fn]());
    for (const [, elId] of mod.parallelCalls) {
      assert.equal(els.get(elId).textContent, 'Memuat...', `${mod.key}: ${elId} harus menampilkan Memuat...`);
    }
    const results = await Promise.all(promises);
    mod.parallelCalls.forEach(([fn], idx) => {
      assert.equal(results[idx], `REAL:${fn}`);
    });
    assert.deepEqual(injected, [mod.src], `${mod.file} hanya boleh disuntikkan sekali walau dipanggil paralel`);

    // B. Gagal muat (offline) -> pesan ramah, lalu retry berhasil
    let attempts = 0;
    const elsFail = new Map();
    const [firstFn, firstElId] = mod.parallelCalls[0];
    elsFail.set(firstElId, makeFakeEl(firstElId));
    const failObj = {
      Promise, Error, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
      setTimeout, clearTimeout,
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
                for (const fn of mod.globals) failObj[fn] = async () => `RETRY_OK:${fn}`;
                if (el.onload) el.onload();
              }
            }, 0);
          },
          removeChild() {},
        },
      },
    };
    failObj.window = failObj;
    vm.runInContext(lazyCode, vm.createContext(failObj), { filename: `bos.js#${mod.key}-fail` });

    const rFail = await failObj[firstFn]();
    assert.equal(rFail, null, `${mod.key}: gagal muat tidak boleh lempar error mentah`);
    assert.match(elsFail.get(firstElId).textContent, /Gagal memuat/i, `${mod.key}: pesan gagal harus ramah`);

    const rRetry = await failObj[firstFn]();
    assert.equal(rRetry, `RETRY_OK:${firstFn}`, `${mod.key}: retry harus berhasil sesudah koneksi pulih`);
    assert.equal(attempts, 2);
  }
});

await test('4. Guard pemanggil otomatis, pemanasan latar Biaya (Ringkasan), dan pemicu tab bos.html terpasang tanpa duplikat', async () => {
  const bosJs = read('bos.js');
  const bosHtml = read('bos.html');

  // Auto-caller guards
  assert.ok(bosJs.includes("!window.muatAkunUangBos.__kmLazyStub"), 'muatAkunUangBos otomatis wajib dijaga !__kmLazyStub');
  assert.ok(bosJs.includes("!window.muatKeuanganBos.__kmLazyStub"), 'muatKeuanganBos otomatis wajib dijaga !__kmLazyStub');
  assert.ok(bosJs.includes("!window.muatSaluranBos.__kmLazyStub"), 'muatSaluranBos otomatis wajib dijaga !__kmLazyStub');
  assert.ok(bosJs.includes("!window.muatSaluranConfigBos.__kmLazyStub"), 'muatSaluranConfigBos otomatis wajib dijaga !__kmLazyStub');
  assert.ok(bosJs.includes('function _jadwalkanHangatBiayaBos()'), 'Biaya wajib punya pemanasan latar karena #untungBersihBox/#biayaBox ada di Ringkasan');
  assert.ok(bosJs.includes("else if(mode === 'all' && typeof _jadwalkanHangatBiayaBos === 'function')"), 'loadAll wajib menjadwalkan pemanasan latar Biaya');

  // bos.html lazy triggers
  assert.ok(bosHtml.includes("if(t === 'keuangan'){"), 'pilihDashTabBos harus memicu tab keuangan');
  assert.ok(bosHtml.includes("if(t === 'einvoice'){"), 'pilihDashTabBos harus memicu tab einvoice');
  assert.ok(bosHtml.includes('window.muatSaluranBos();'), 'tab einvoice (berbagi dengan Saluran) wajib memicu muatSaluranBos');
  assert.ok(bosHtml.includes('window.muatEinvoiceBos();'), 'tab einvoice tetap memicu muatEinvoiceBos');
  assert.ok(bosHtml.includes("if(sg === 'saluran' && typeof window.muatSaluranConfigBos === 'function')"), 'pilihSettingBos saluran wajib memicu muatSaluranConfigBos');

  // No duplicate stub registration for any global across all 3 modules
  const lazyBlock = extractLazyLoaderBlock();
  for (const mod of MODULES) {
    for (const fn of mod.globals) {
      const hits = lazyBlock.split(`['${fn}',`).length - 1;
      assert.equal(hits, 1, `Stub ['${fn}', ...] harus terdaftar tepat 1 kali (ditemukan ${hits})`);
    }
  }
});

await test('5. Ketiga modul berjalan utuh sesudah dimuat; 4G formatUang/parseUangInput ID & MY serta zona waktu negara tetap akurat', async () => {
  for (const negara of ['ID', 'MY']) {
    const { ctx, win } = createBahasaEnv(negara);
    const els = new Map();
    const getEl = (id) => {
      if (!els.has(id)) els.set(id, makeFakeEl(id));
      return els.get(id);
    };
    ctx.document.getElementById = getEl;
    ctx.TT = (_k, fb) => fb;
    ctx.esc = (s) => String(s || '');
    ctx.FM = (v) => win.formatUang(v, negara === 'MY' ? 'MYR' : 'IDR');
    ctx.toAngka = (v) => win.parseUangInput(v, negara === 'MY' ? 'MYR' : 'IDR');
    ctx.tzWarung = () => (negara === 'MY' ? 'Asia/Kuala_Lumpur' : 'Asia/Jakarta');
    ctx.tanggalJakartaHariIni = (off = 0) => {
      const d = new Date(Date.now() + off * 86400000);
      return d.toLocaleDateString('en-CA', { timeZone: ctx.tzWarung() });
    };
    ctx.tanggalDipilih = '';
    ctx.tanggalDari = '';
    ctx.tanggalSampai = '';
    ctx.akunUangBosRows = [];
    ctx.akunSummaryBos = null;
    ctx.biayaKategoriBosRows = [];
    ctx.biayaBosRows = [];
    ctx.biayaSummaryBos = null;
    ctx.laporanLabaRugiBos = null;
    ctx.laporanArusKasBos = null;
    ctx._labelJenisAkun = (j) => j;
    ctx._buildAkunSelectHtml = () => '';
    ctx._getActiveKeuRange = () => ({ dari: ctx.tanggalJakartaHariIni(0), sampai: ctx.tanggalJakartaHariIni(0) });
    ctx._labelKategoriBiaya = (k, n) => n || k;
    ctx.apiGet = async () => ({ ok: true, rows: [], summary: {}, saluran: [] });
    ctx.apiPost = async () => ({ ok: true, rows: [], summary: {}, saluran: [] });

    for (const mod of MODULES) {
      vm.runInNewContext(read(mod.file), ctx, { filename: mod.file });
      for (const fn of mod.globals) {
        assert.equal(typeof win[fn], 'function', `${negara}: ${fn} wajib ada setelah memuat ${mod.file}`);
        assert.ok(!win[fn].__kmLazyStub, `${negara}: ${fn} bukan lagi stub`);
      }
    }

    // 4G money check
    if (negara === 'ID') {
      assert.equal(ctx.toAngka('15.000'), 15000);
      assert.match(ctx.FM(15000), /Rp/);
      assert.match(ctx.FM(15000), /15\.000/);
      assert.equal(ctx.tzWarung(), 'Asia/Jakarta');
    } else {
      assert.equal(ctx.toAngka('12.50'), 12.5);
      assert.match(ctx.FM(12.5), /RM/);
      assert.match(ctx.FM(12.5), /12\.50/);
      assert.equal(ctx.tzWarung(), 'Asia/Kuala_Lumpur');
    }

    // Saluran render smoke check using FM()
    await win.muatSaluranRekapBos();
    const expectedToday = new Date().toLocaleDateString('en-CA', { timeZone: ctx.tzWarung() });
    assert.equal(getEl('saluranTanggalInput').value, expectedToday, `${negara}: tanggal saluran wajib ikut zona waktu warung`);
  }
});

console.log(`\nALL ${passed}/5 paket-core6-penutup-lazy tests passed.`);
