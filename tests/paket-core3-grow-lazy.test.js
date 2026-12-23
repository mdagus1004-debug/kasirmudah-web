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

const EXPECTED_GROW_GLOBALS = [
  'muatRuangGrow',
  'renderRuangGrow',
  'renderGrowJamChartHtml',
  'formatAngkaGrow1',
  'muatSaranGrow',
  'renderSaranGrow',
  'periksaSaranGrow',
  'terimaSaranGrow',
  'bukaAbaikanSaranGrow',
  'tutupAbaikanSaranGrow',
  'kirimAbaikanSaranGrow',
  'formatAkibatSaranGrow',
  'renderBriefingGrow',
  'renderMingguanGrow',
  'responBriefingGrow',
  'getBahasaAktifGrow',
  'renderSelectGrow',
  'mulaiSelectGrow',
  'pilihSelectGrow',
  'tidakCocokSelectGrow',
  'kembaliSelectGrow',
  'tutupSelectGrow',
  'responSelectGrow',
  'bukaDemoGrow',
  'pilihDemoGrow',
  'langkahDemoGrow',
  'tutupDemoGrow',
  'pergiBeliDariDemo',
  'renderGrowLocked',
  'renderGrowOnboarding',
  'renderDemoGrow',
];

function makeFakeEl(id) {
  const classes = new Set();
  return {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    placeholder: '',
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

await test('1. bos.html dan daftar boot awal tidak memuat bos-grow.js; bos.js tidak lagi berisi implementasi Grow AI', async () => {
  const bosHtml = read('bos.html');
  assert.ok(!/<script[^>]+src=["'][^"']*bos-grow\.js/i.test(bosHtml), 'bos.html tidak boleh memuat bos-grow.js via tag <script>');
  assert.ok(!/window\.kmMuatSetelahBahasa\(\[[^\]]*bos-grow\.js/i.test(bosHtml), 'kmMuatSetelahBahasa tidak boleh memuat bos-grow.js saat boot');

  const bosJs = read('bos.js');
  assert.ok(!bosJs.includes('function muatRuangGrow('), 'Implementasi muatRuangGrow harus sudah dipindah ke bos-grow.js');
  assert.ok(!bosJs.includes('function renderSelectGrow('), 'Implementasi renderSelectGrow harus sudah dipindah ke bos-grow.js');
  assert.ok(!bosJs.includes('function bukaDemoGrow('), 'Implementasi bukaDemoGrow harus sudah dipindah ke bos-grow.js');
  assert.ok(bosJs.includes('function simpanBahasaBosKeServer('), 'simpanBahasaBosKeServer harus berada di bos.js (bukan bos-grow.js)');
  assert.ok(!read('bos-grow.js').includes('function simpanBahasaBosKeServer('), 'bos-grow.js tidak boleh lagi memuat simpanBahasaBosKeServer');

  const growJs = read('bos-grow.js');
  for (const fn of EXPECTED_GROW_GLOBALS) {
    assert.ok(new RegExp(`(async\\s+)?function ${fn}\\(`).test(growJs), `bos-grow.js wajib mendefinisikan ${fn}`);
    assert.ok(growJs.includes(`window.${fn} = ${fn};`), `bos-grow.js wajib mengekspor window.${fn}`);
  }
});

await test('2. sw.js mem-precache bos-grow.js?v=13.4 untuk mode offline', async () => {
  const swJs = read('sw.js');
  const coreMatch = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  assert.ok(coreMatch[1].includes("'bos-grow.js?v=13.4'"), 'sw.js CORE wajib memuat bos-grow.js?v=13.4');
  assert.ok(fs.existsSync(path.join(ROOT, 'bos-grow.js')), 'bos-grow.js harus ada di disk');
});

await test('3. Stub pemanggil luar memuat bos-grow.js sekali walau paralel, menampilkan Memuat..., mendelegasikan, dan menangani gagal muat serta retry', async () => {
  const lazyCode = extractLazyLoaderBlock();

  // A. Sukses muat & delegasi (sekali saja walau dipanggil paralel)
  const els = new Map([
    ['growMetaInfo', makeFakeEl('growMetaInfo')],
    ['growSaranInfo', makeFakeEl('growSaranInfo')],
    ['growBriefingMeta', makeFakeEl('growBriefingMeta')],
    ['growMingguanMeta', makeFakeEl('growMingguanMeta')],
    ['growSelectMeta', makeFakeEl('growSelectMeta')],
  ]);
  const injected = [];
  const called = [];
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
            for (const fn of EXPECTED_GROW_GLOBALS) {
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
  vm.runInContext(lazyCode, vm.createContext(obj), { filename: 'bos.js#grow-lazy' });

  for (const fn of EXPECTED_GROW_GLOBALS) {
    assert.equal(typeof obj[fn], 'function', `Stub window.${fn} wajib tersedia sebelum bos-grow.js dimuat`);
    assert.equal(obj[fn].__kmLazyStub, true, `window.${fn} awal harus berupa lazy stub`);
  }

  const p1 = obj.muatRuangGrow();
  const p2 = obj.periksaSaranGrow('BTN_SARAN');
  const p3 = obj.mulaiSelectGrow('omzet');
  assert.equal(els.get('growMetaInfo').textContent, 'Memuat...', 'Harus menampilkan Memuat... di growMetaInfo');
  assert.equal(els.get('growSaranInfo').textContent, 'Memuat...', 'Harus menampilkan Memuat... di growSaranInfo');
  assert.equal(els.get('growSelectMeta').textContent, 'Memuat...', 'Harus menampilkan Memuat... di growSelectMeta');

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(r1, 'REAL:muatRuangGrow');
  assert.equal(r2, 'REAL:periksaSaranGrow');
  assert.equal(r3, 'REAL:mulaiSelectGrow');
  assert.deepEqual(injected, ['bos-grow.js?v=13.4'], 'bos-grow.js hanya boleh disuntikkan sekali walau dipanggil paralel');
  assert.equal(called.some((c) => c.fn === 'periksaSaranGrow' && c.args[0] === 'BTN_SARAN'), true);
  assert.equal(called.some((c) => c.fn === 'mulaiSelectGrow' && c.args[0] === 'omzet'), true);

  // B. Gagal muat (offline) -> pesan wajar, tidak lempar error mentah, lalu retry berhasil
  let attempts = 0;
  const elsFail = new Map([
    ['growMetaInfo', makeFakeEl('growMetaInfo')],
    ['growSaranInfo', makeFakeEl('growSaranInfo')],
  ]);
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
              for (const fn of EXPECTED_GROW_GLOBALS) {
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
  vm.runInContext(lazyCode, vm.createContext(failObj), { filename: 'bos.js#grow-lazy-fail' });

  const failRes = await failObj.muatRuangGrow();
  assert.equal(failRes, null, 'Gagal muat lewat stub tidak boleh melempar error mentah');
  assert.match(elsFail.get('growMetaInfo').textContent, /Gagal memuat fitur Grow AI/i);
  assert.equal(attempts, 1);

  const retryRes = await failObj.periksaSaranGrow();
  assert.equal(attempts, 2, 'Promise gagal harus dibersihkan agar bisa dicoba ulang');
  assert.equal(retryRes, 'RETRY_OK:periksaSaranGrow');
});

await test('4. Sesudah bos-grow.js dimuat, semua nama fungsi global sama dan format uang mengikuti formatUang 4G (Rp untuk ID, RM untuk MY)', async () => {
  const bosJs = read('bos.js');
  const growJs = read('bos-grow.js');
  const bosFm = extractBalancedFunc(bosJs, 'FM');

  const checkCountry = (negara) => {
    const { ctx, win } = createBahasaEnv(negara);
    ctx.TT = (_k, fb) => fb || _k;
    ctx.esc = (s) => String(s ?? '');
    ctx.escAttr = (s) => String(s ?? '');
    ctx.apiPost = async () => ({ ok: true });
    ctx.resolveActionBtn = () => null;
    ctx.setBtnBusy = () => {};
    ctx.tampilFeedbackBos = () => {};
    ctx.tanganiErrorBos = (e) => { throw e; };
    ctx.tzWarung = () => (negara === 'ID' ? 'Asia/Jakarta' : 'Asia/Kuala_Lumpur');
    ctx.tzLabelShort = (z) => z;
    ctx.formatAngkaStok = (v) => String(v ?? 0);
    ctx.gantiTabBos = () => {};

    vm.runInNewContext(`${bosFm}\n${growJs}`, ctx, { filename: 'bos-grow.js' });
    for (const fn of EXPECTED_GROW_GLOBALS) {
      assert.equal(typeof win[fn], 'function', `window.${fn} wajib tersedia sesudah bos-grow.js dimuat`);
      assert.notEqual(win[fn].__kmLazyStub, true, `window.${fn} harus sudah diganti fungsi asli`);
    }
    return ctx;
  };

  const idCtx = checkCountry('ID');
  assert.equal(idCtx.formatRmSelect(15000), 'Rp15.000');
  assert.ok(!idCtx.formatRmSelect(15000).includes('RM '), 'formatRmSelect ID tidak boleh mengandung RM');
  assert.equal(idCtx.formatHargaGrowPayload(99, 297000, 'IDR'), 'Rp297.000');
  assert.equal(idCtx.formatHargaGrowPayload(99, undefined, 'IDR'), 'Rp297.000');
  assert.equal(idCtx.formatAngkaGrow1(1.44), '1.4');

  const myCtx = checkCountry('MY');
  assert.equal(myCtx.formatRmSelect(15), 'RM 15.00');
  assert.ok(!myCtx.formatRmSelect(15).includes('Rp'), 'formatRmSelect MY tidak boleh mengandung Rp');
  assert.equal(myCtx.formatHargaGrowPayload(99, null, 'MYR'), 'RM 99');
  assert.equal(myCtx.formatHargaGrowPayload(1500.5, null, 'MYR'), 'RM 1,500.50');
});

console.log(`HASIL paket-core3-grow-lazy: ${passed}/4 lulus`);
