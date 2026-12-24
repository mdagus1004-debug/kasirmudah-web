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

const EXPECTED_STOK_GLOBALS = [
  'muatRuangStok',
  'renderRuangStok',
  'renderDaftarBahan',
  'bukaSheetTambahStok',
  'bukaSheetAturStok',
  'bukaSheetTambahBahan',
  'bukaSheetAturBahan',
  'bukaSheetKurangBahan',
  'tutupSheetKurangBahan',
  'simpanKurangBahan',
  'tutupSheetStok',
  'simpanSheetStok',
  'toggleRiwayatMenuStok',
  'toggleRiwayatBahanStok',
  'toggleSebabLainStok',
  'setCepatTambahStok',
  'bukaSheetBahanBaru',
  'tutupSheetBahanBaru',
  'simpanBahanBaru',
  'hapusBahanStok',
  'bukaSheetRincianMenu',
  'tutupSheetRincianMenu',
  'tambahBarisRincian',
  'ubahBarisRincian',
  'hapusBarisRincian',
  'simpanRincianMenu',
  'hitungPerkiraanPorsiLayar',
  'hitungDetailPerkiraanPorsiLayar',
  'getSatuanSekeluargaLayar',
  'bukaModalTukarCara',
  'tutupModalTukarCara',
  'tambahBarisTukarRincian',
  'ubahBarisTukarRincian',
  'hapusBarisTukarRincian',
  'simpanTukarCara',
  'cekSemakPagiBos',
  'renderModalSemakPagi',
  'pilihSemakHabis',
  'pilihSemakSisa',
  'ubahStokSemakSisa',
  'betulkanMinusDariSemak',
  'lewatiSemakPagi',
  'selesaiSemakPagi',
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
    BigInt,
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

await test('1. bos.html dan boot awal tidak memuat bos-stok.js; helper/state bersama, dinding negara & __kmPageBusy tetap di bos.js', async () => {
  const bosHtml = read('bos.html');
  assert.ok(!/<script[^>]+src=["'][^"']*bos-stok\.js/i.test(bosHtml), 'bos.html tidak boleh memuat bos-stok.js via <script>');
  assert.ok(!/window\.kmMuatSetelahBahasa\(\[[^\]]*bos-stok\.js/i.test(bosHtml), 'kmMuatSetelahBahasa tidak boleh memuat bos-stok.js');

  const bosJs = read('bos.js');
  const stokJs = read('bos-stok.js');

  for (const fn of EXPECTED_STOK_GLOBALS) {
    assert.ok(!bosJs.includes(`function ${fn}(`), `${fn} harus sudah dipindah ke bos-stok.js`);
    assert.ok(new RegExp(`(async\\s+)?function ${fn}\\(`).test(stokJs), `bos-stok.js wajib mendefinisikan ${fn}`);
    assert.ok(stokJs.includes(`window.${fn} = ${fn};`), `bos-stok.js wajib mengekspor window.${fn}`);
  }

  // Helper/state bersama yang dipakai sinkron oleh bos-supplier.js, bos-grow.js, bos-einvoice.js, dan Rakit Menu
  for (const keep of [
    'let stokRuangRows = [];',
    'let stokBahanRows = [];',
    'const SATUAN_BAHAN_LIST =',
    'const SATUAN_BAHAN_INFO =',
    'function normalisasiSatuanLayar(',
    'function labelSatuanLayar(',
    'function formatAngkaStok(',
    'function formatWaktuRiwayatStok(',
    'window.toggleTampilSisaKatalog = toggleTampilSisaKatalog;',
    'function terapkanDindingNegaraBos(',
    'window.muatNegaraBos = muatNegaraBos;',
    'window.__kmPageBusy = function(){',
  ]) {
    assert.ok(bosJs.includes(keep), `bos.js wajib tetap memuat: ${keep}`);
  }
});

await test('2. sw.js mem-precache bos-stok.js?v=13.4 dan menjaga CACHE = kasirmudah-v57', async () => {
  const swJs = read('sw.js');
  assert.ok(swJs.includes("const CACHE = 'kasirmudah-v57';"), 'CACHE sw.js harus tetap kasirmudah-v57');
  const coreMatch = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  assert.ok(coreMatch[1].includes("'bos-stok.js?v=13.4'"), 'sw.js CORE wajib memuat bos-stok.js?v=13.4');
  assert.ok(fs.existsSync(path.join(ROOT, 'bos-stok.js')), 'bos-stok.js harus ada di disk');
});

await test('3. Stub lazy memuat bos-stok.js sekali walau paralel, menampilkan Memuat..., mendelegasikan, serta menangani gagal muat & retry', async () => {
  const lazyCode = extractLazyLoaderBlock();

  const els = new Map([
    ['listStokMenu', makeFakeEl('listStokMenu')],
    ['listBahanStok', makeFakeEl('listBahanStok')],
    ['rincianSheetErr', makeFakeEl('rincianSheetErr')],
    ['tukarCaraErr', makeFakeEl('tukarCaraErr')],
    ['semakPagiErr', makeFakeEl('semakPagiErr')],
  ]);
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
            for (const fn of EXPECTED_STOK_GLOBALS) obj[fn] = async () => `REAL:${fn}`;
            if (el.onload) el.onload();
          }, 5);
        },
        removeChild() {},
      },
    },
  };
  obj.window = obj;
  vm.runInContext(lazyCode, vm.createContext(obj), { filename: 'bos.js#stok-lazy' });

  for (const fn of EXPECTED_STOK_GLOBALS) {
    assert.equal(typeof obj[fn], 'function', `Stub window.${fn} harus ada sebelum bos-stok.js dimuat`);
    assert.equal(obj[fn].__kmLazyStub, true, `window.${fn} awal harus berupa lazy stub`);
    const hits = lazyCode.split(`['${fn}',`).length - 1;
    assert.equal(hits, 1, `Stub ['${fn}', ...] harus terdaftar tepat 1 kali`);
  }

  const p1 = obj.muatRuangStok();
  const p2 = obj.bukaSheetBahanBaru();
  const p3 = obj.simpanRincianMenu();
  const p4 = obj.bukaModalTukarCara();
  assert.equal(els.get('listStokMenu').textContent, 'Memuat...');
  assert.equal(els.get('listBahanStok').textContent, 'Memuat...');
  assert.equal(els.get('rincianSheetErr').textContent, 'Memuat...');
  assert.equal(els.get('tukarCaraErr').textContent, 'Memuat...');

  const [r1, r2, r3, r4] = await Promise.all([p1, p2, p3, p4]);
  assert.equal(r1, 'REAL:muatRuangStok');
  assert.equal(r2, 'REAL:bukaSheetBahanBaru');
  assert.equal(r3, 'REAL:simpanRincianMenu');
  assert.equal(r4, 'REAL:bukaModalTukarCara');
  assert.deepEqual(injected, ['bos-stok.js?v=13.4'], 'bos-stok.js hanya boleh disuntikkan sekali walau paralel');

  // Gagal muat (offline) -> pesan ramah, lalu retry berhasil
  let attempts = 0;
  const elsFail = new Map([['listStokMenu', makeFakeEl('listStokMenu')]]);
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
              for (const fn of EXPECTED_STOK_GLOBALS) failObj[fn] = async () => `RETRY_OK:${fn}`;
              if (el.onload) el.onload();
            }
          }, 0);
        },
        removeChild() {},
      },
    },
  };
  failObj.window = failObj;
  vm.runInContext(lazyCode, vm.createContext(failObj), { filename: 'bos.js#stok-fail' });

  const rFail = await failObj.muatRuangStok();
  assert.equal(rFail, null, 'Gagal muat tidak boleh lempar error mentah');
  assert.match(elsFail.get('listStokMenu').textContent, /Gagal memuat/i);

  const rRetry = await failObj.muatRuangStok();
  assert.equal(rRetry, 'RETRY_OK:muatRuangStok');
  assert.equal(attempts, 2);
});

await test('4. Perilaku Semak Pagi (pemanasan latar CORE-4) dan guard WS/render tab Stok sesuai keputusan audit', async () => {
  const bosJs = read('bos.js');
  const bosHtml = read('bos.html');

  // loadAll guards cekSemakPagiBos and schedules background warm-up
  assert.ok(bosJs.includes("!window.cekSemakPagiBos.__kmLazyStub"), 'loadAll wajib menjaga cekSemakPagiBos');
  assert.ok(bosJs.includes("else if(mode === 'all' && typeof _jadwalkanHangatStokBos === 'function')"), 'loadAll wajib menjadwalkan _jadwalkanHangatStokBos');
  assert.ok(bosJs.includes('function _jadwalkanHangatStokBos()'), '_jadwalkanHangatStokBos wajib ada');
  // defaultRenderBos guards muatRuangStok so background WS never forces load while hidden
  assert.ok(bosJs.includes("!bs.classList.contains('hidden') && typeof window.muatRuangStok === 'function' && !window.muatRuangStok.__kmLazyStub"), 'defaultRenderBos wajib menjaga muatRuangStok');
  // Opening Stok tab triggers lazy load immediately
  assert.ok(bosJs.includes("if(t === 'stok' && typeof window.muatRuangStok === 'function') window.muatRuangStok();"));
  assert.ok(bosHtml.includes("if(t==='stok' && typeof window.muatRuangStok==='function'){ window.muatRuangStok(); }"));

  // Kartu ringkasan stok di tab Ringkasan tetap dirender dari bos.js tanpa memuat bos-stok.js
  assert.ok(bosHtml.includes('id="ringkasanStokMauHabis"'));
  assert.ok(bosJs.includes("document.getElementById('ringkasanStokMauHabis')"));

  // Simulasi warm-up latar Semak Pagi memanggil ensureBosStokLoaded lalu cekSemakPagiBos
  const lazyCode = extractLazyLoaderBlock();
  let idleCb = null;
  let semakCalled = 0;
  const injected = [];
  const warmObj = {
    Promise, Error, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
    setTimeout, clearTimeout,
    TT: (_k, fb) => fb,
    requestIdleCallback(cb) { idleCb = cb; },
    document: {
      getElementById: () => null,
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) {
          injected.push(el.src);
          el.parentNode = this;
          setTimeout(() => {
            for (const fn of EXPECTED_STOK_GLOBALS) warmObj[fn] = async () => {};
            warmObj.cekSemakPagiBos = async () => { semakCalled += 1; };
            if (el.onload) el.onload();
          }, 0);
        },
        removeChild() {},
      },
    },
  };
  warmObj.window = warmObj;
  vm.runInContext(lazyCode, vm.createContext(warmObj), { filename: 'bos.js#stok-warm' });
  warmObj._jadwalkanHangatStokBos();
  warmObj._jadwalkanHangatStokBos(); // idempotent
  assert.equal(typeof idleCb, 'function', 'requestIdleCallback harus dipakai');
  idleCb();
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(injected, ['bos-stok.js?v=13.4']);
  assert.equal(semakCalled, 1, 'cekSemakPagiBos harus dijalankan otomatis sesudah bos-stok.js hangat di latar');
});

await test('5. bos-stok.js berjalan utuh sesudah dimuat; 4G formatUang/parseUangInput ID & MY serta zona waktu riwayat stok akurat', async () => {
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
    ctx.localeTanggalBos = () => (negara === 'MY' ? 'ms-MY' : 'id-ID');
    ctx.db = { menus: [] };
    ctx.stokRuangRows = [];
    ctx.stokBahanRows = [];
    ctx.SATUAN_BAHAN_LIST = ['gram', 'kilo', 'ml', 'liter', 'pcs', 'potong', 'biji'];
    ctx.SATUAN_BAHAN_INFO = {
      gram: { keluarga: 'berat', faktor: 1n },
      kilo: { keluarga: 'berat', faktor: 1000n },
      ml: { keluarga: 'volume', faktor: 1n },
      liter: { keluarga: 'volume', faktor: 1000n },
      pcs: { keluarga: 'pcs', faktor: 1n },
      potong: { keluarga: 'potong', faktor: 1n },
      biji: { keluarga: 'biji', faktor: 1n },
    };
    ctx.BASIS_SCALE_DIGITS_LAYAR = 6;
    ctx.normalisasiSatuanLayar = (v) => (ctx.SATUAN_BAHAN_INFO[String(v || '').trim().toLowerCase()] ? String(v || '').trim().toLowerCase() : '');
    ctx.labelSatuanLayar = (v) => String(v || '');
    ctx.formatAngkaStok = (v) => String(Number(v) || 0);
    ctx.formatWaktuRiwayatStok = (iso) => new Date(iso).toLocaleString(ctx.localeTanggalBos(), { timeZone: ctx.tzWarung(), day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    ctx.apiPost = async () => ({ ok: true, perlu_semak: false });

    vm.runInNewContext(read('bos-stok.js'), ctx, { filename: 'bos-stok.js' });
    for (const fn of EXPECTED_STOK_GLOBALS) {
      assert.equal(typeof win[fn], 'function', `${negara}: ${fn} wajib ada setelah memuat bos-stok.js`);
      assert.ok(!win[fn].__kmLazyStub, `${negara}: ${fn} bukan lagi stub`);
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

    // Render bahan dengan harga_beli memakai FM() 4G
    ctx.stokBahanRows = [{ id: 'b1', nama: 'Ayam', satuan: 'kilo', stok: 2, harga_beli: negara === 'ID' ? 15000 : 12.5 }];
    win.renderDaftarBahan();
    const htmlBahan = getEl('listBahanStok').innerHTML;
    assert.ok(negara === 'ID' ? htmlBahan.includes('15.000') : htmlBahan.includes('12.50'), `${negara}: harga bahan wajib ikut formatUang 4G`);

    // Waktu riwayat stok mengikuti zona waktu negara warung (2026-12-20T00:15:00Z -> WIB 07:15 vs MYT 08:15)
    const histHtml = ctx.renderBarisRiwayatStokHtml([
      { nama_menu: 'Menu Uji', jenis: 'masuk', qty: 5, stok_sesudah: 5, sebab: 'Restok', created_at: '2026-12-20T00:15:00Z' },
    ], true, false);
    assert.ok(negara === 'ID' ? /07[.:]15/.test(histHtml) : /08[.:]15/.test(histHtml), `${negara}: waktu riwayat wajib ikut zona waktu (${histHtml})`);
  }
});

console.log(`\nALL ${passed}/5 paket-core7-stok-lazy tests passed.`);
