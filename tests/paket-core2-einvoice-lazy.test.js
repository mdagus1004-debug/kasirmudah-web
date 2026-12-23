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

const EXPECTED_EINVOICE_GLOBALS = [
  'toggleEinvoiceFieldsByNegara',
  'muatEinvoiceConfigBos',
  'simpanEinvoicePajakBos',
  'muatMyInvoisConfigBos',
  'simpanMyInvoisConfigBos',
  'muatMyInvoisSubmissionsBos',
  'kirimMyInvoisBos',
  'muatEinvoiceReminderBos',
  'muatEinvoiceRekapBos',
  'unduhEinvoiceCsvBos',
  'unduhEinvoiceTemplateCsvBos',
  'unduhEinvoiceBulanLaluDariBanner',
  'muatEinvoiceBos',
];

function makeFakeEl(id) {
  const classes = new Set();
  return {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    placeholder: '',
    removed: false,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute() {},
    getAttribute() { return ''; },
    remove() { this.removed = true; this.innerHTML = ''; this.textContent = ''; },
  };
}

function extractLazyLoaderBlock() {
  const bosJs = read('bos.js');
  const start = bosJs.indexOf('var _scriptPromisesBos = {};');
  const end = bosJs.indexOf('function tampilLupaPin()', start);
  assert.ok(start > -1 && end > start, 'Blok lazy loader bos.js harus ditemukan');
  return bosJs.slice(start, end);
}

await test('1. bos.html dan daftar boot awal tidak memuat bos-einvoice.js; bos.js tidak lagi berisi implementasi e-Invoice', async () => {
  const bosHtml = read('bos.html');
  assert.ok(!/<script[^>]+src=["'][^"']*bos-einvoice\.js/i.test(bosHtml), 'bos.html tidak boleh memuat bos-einvoice.js via tag <script>');
  assert.ok(!/window\.kmMuatSetelahBahasa\(\[[^\]]*bos-einvoice\.js/i.test(bosHtml), 'kmMuatSetelahBahasa tidak boleh memuat bos-einvoice.js saat boot');

  const bosJs = read('bos.js');
  assert.ok(!bosJs.includes('function muatEinvoiceBos('), 'Implementasi muatEinvoiceBos harus sudah dipindah ke bos-einvoice.js');
  assert.ok(!bosJs.includes('function toggleEinvoiceFieldsByNegara('), 'Implementasi toggleEinvoiceFieldsByNegara harus sudah dipindah ke bos-einvoice.js');
  assert.ok(!bosJs.includes('function kirimMyInvoisBos('), 'Implementasi kirimMyInvoisBos harus sudah dipindah ke bos-einvoice.js');

  const einvJs = read('bos-einvoice.js');
  for (const fn of EXPECTED_EINVOICE_GLOBALS) {
    assert.ok(einvJs.includes(`function ${fn}(`), `bos-einvoice.js wajib mendefinisikan ${fn}`);
    assert.ok(einvJs.includes(`window.${fn} = ${fn};`), `bos-einvoice.js wajib mengekspor window.${fn}`);
  }
});

await test('2. sw.js mem-precache bos-einvoice.js?v=13.4 untuk mode offline', async () => {
  const swJs = read('sw.js');
  const coreMatch = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  assert.ok(coreMatch[1].includes("'bos-einvoice.js?v=13.4'"), 'sw.js CORE wajib memuat bos-einvoice.js?v=13.4');
  assert.ok(fs.existsSync(path.join(ROOT, 'bos-einvoice.js')), 'bos-einvoice.js harus ada di disk');
});

await test('3. Stub pemanggil luar memuat bos-einvoice.js sekali, menampilkan Memuat..., mendelegasikan, dan menangani gagal muat secara ramah', async () => {
  const lazyCode = extractLazyLoaderBlock();

  // A. Sukses muat & delegasi (sekali saja walau dipanggil paralel)
  const els = new Map([
    ['einvoiceRekapBody', makeFakeEl('einvoiceRekapBody')],
    ['einvoicePajakInfo', makeFakeEl('einvoicePajakInfo')],
    ['einvoiceRekapStatus', makeFakeEl('einvoiceRekapStatus')],
    ['myinvoisConfigInfo', makeFakeEl('myinvoisConfigInfo')],
    ['myinvoisSubmissionsList', makeFakeEl('myinvoisSubmissionsList')],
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
            for (const fn of EXPECTED_EINVOICE_GLOBALS) {
              const realFn = async (...args) => {
                called.push({ fn, args });
                return `REAL:${fn}`;
              };
              obj[fn] = realFn;
            }
            if (el.onload) el.onload();
          }, 5);
        },
        removeChild() {},
      },
    },
  };
  obj.window = obj;
  vm.runInContext(lazyCode, vm.createContext(obj), { filename: 'bos.js#einvoice-lazy' });

  for (const fn of EXPECTED_EINVOICE_GLOBALS) {
    assert.equal(typeof obj[fn], 'function', `Stub window.${fn} wajib tersedia sebelum file dimuat`);
    assert.equal(obj[fn].__kmLazyStub, true, `window.${fn} awal harus berupa lazy stub`);
  }

  const p1 = obj.muatEinvoiceBos();
  const p2 = obj.simpanEinvoicePajakBos('BTN');
  assert.equal(els.get('einvoiceRekapBody').textContent, 'Memuat...', 'Harus menampilkan Memuat... di einvoiceRekapBody');
  assert.equal(els.get('einvoicePajakInfo').textContent, 'Memuat...', 'Harus menampilkan Memuat... di einvoicePajakInfo');

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, 'REAL:muatEinvoiceBos');
  assert.equal(r2, 'REAL:simpanEinvoicePajakBos');
  assert.deepEqual(injected, ['bos-einvoice.js?v=13.4'], 'bos-einvoice.js hanya boleh disuntikkan sekali');
  assert.equal(called.some((c) => c.fn === 'simpanEinvoicePajakBos' && c.args[0] === 'BTN'), true);

  // B. Gagal muat (offline) -> pesan wajar, tidak lempar error mentah, bisa dicoba ulang
  let failAttempts = 0;
  const elsFail = new Map([
    ['einvoiceRekapBody', makeFakeEl('einvoiceRekapBody')],
    ['einvoicePajakInfo', makeFakeEl('einvoicePajakInfo')],
    ['einvoiceRekapStatus', makeFakeEl('einvoiceRekapStatus')],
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
          failAttempts += 1;
          el.parentNode = this;
          setTimeout(() => { if (el.onerror) el.onerror(); }, 0);
        },
        removeChild() {},
      },
    },
  };
  failObj.window = failObj;
  vm.runInContext(lazyCode, vm.createContext(failObj), { filename: 'bos.js#einvoice-lazy-fail' });

  const failRes = await failObj.muatEinvoiceBos();
  assert.equal(failRes, null, 'Gagal muat lewat stub tidak boleh melempar error mentah');
  assert.match(elsFail.get('einvoiceRekapBody').textContent, /Gagal memuat fitur e-Invoice/i);
  assert.equal(failAttempts, 1);

  await failObj.muatEinvoiceConfigBos();
  assert.equal(failAttempts, 2, 'Promise gagal harus dibersihkan agar bisa dicoba ulang');
  assert.match(elsFail.get('einvoicePajakInfo').textContent, /Gagal memuat fitur e-Invoice/i);
});

await test('4. Sesudah bos-einvoice.js dimuat, semua nama fungsi global sama dan dinding negara 4F3 (Coretax ID / MyInvois MY) utuh', async () => {
  const runToggle = (negara) => {
    const ids = [
      'einvoiceFieldsMY', 'einvoiceFieldsID', 'einvoiceMyInvoisSection', 'einvoiceIdCsvOnlyNote',
      'myinvoisSubmissionsWrap', 'einvoiceRekapHint', 'einvoiceTplInfo', 'einvoiceCardSub',
      'einvoiceHelpLinkWrap', 'einvoiceSubmissionsTitle', 'einvoiceApiHeading', 'einvoiceApiSub',
      'lblEinvIdNpwp', 'einvIdNpwp', 'lblEinvIdPkp', 'einvIdPkp',
      'lblEinvMyTin', 'einvMyTin', 'lblEinvMySsm', 'einvMySsm', 'lblEinvMySst', 'einvMySst',
      'lblEinvMyMsic', 'einvMyMsic', 'lblEinvMyBidang', 'einvMyBidang', 'lblEinvMyAlamat', 'einvMyAlamat',
      'lblMyinvoisMode', 'myinvoisMode', 'lblMyinvoisTin', 'myinvoisTin',
      'lblMyinvoisClientId', 'myinvoisClientId', 'lblMyinvoisClientSecret', 'myinvoisClientSecret',
      'btnSimpanMyInvois', 'myinvoisSigNote', 'myinvoisSubmissionsList', 'einvoiceRekapBody',
      'einvoiceRekapStatus', 'einvoicePajakInfo', 'einvoiceTaxIdWarning',
    ];
    const els = new Map(ids.map((id) => [id, makeFakeEl(id)]));
    const win = {
      negaraWarungAktif: () => negara,
      getEinvoiceInfoWarung: () => (negara === 'ID'
        ? { negara: 'ID', jenis: 'coretax', nama: 'Coretax', helpTitle: 'Panduan Coretax', helpUrl: 'https://coretaxdjp.pajak.go.id' }
        : { negara: 'MY', jenis: 'myinvois', nama: 'MyInvois', helpTitle: 'Panduan MyInvois', helpUrl: 'https://myinvois.hasil.gov.my' }),
    };
    const ctx = {
      KODE: 'KM-TEST-' + negara,
      NEGARA: negara,
      window: win,
      document: {
        getElementById: (id) => {
          const el = els.get(id);
          return !el || el.removed ? null : el;
        },
      },
      TT: (_k, fb) => fb || _k,
      esc: (s) => String(s ?? ''),
      escAttr: (s) => String(s ?? ''),
      FM: (n) => String(n ?? 0),
      apiPost: async () => ({ ok: true }),
      resolveActionBtn: () => null,
      setBtnBusy: () => {},
      tampilFeedbackBos: () => {},
      tanganiErrorBos: (e) => { throw e; },
      todayYmdTzFallback: () => '2026-12-23',
      formatWaktuRiwayatStok: (v) => String(v || ''),
      Promise, Map, Set, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON, Error, setTimeout, clearTimeout,
    };
    vm.runInNewContext(read('bos-einvoice.js'), ctx, { filename: 'bos-einvoice.js' });
    for (const fn of EXPECTED_EINVOICE_GLOBALS) {
      assert.equal(typeof win[fn], 'function', `window.${fn} wajib tersedia sesudah bos-einvoice.js dimuat`);
      assert.notEqual(win[fn].__kmLazyStub, true, `window.${fn} harus sudah diganti fungsi asli`);
    }
    win.toggleEinvoiceFieldsByNegara(negara);
    return els;
  };

  // ID -> Coretax aktif, MyInvois dihapus dari DOM
  const elsId = runToggle('ID');
  assert.equal(elsId.get('einvoiceFieldsID').classList.contains('hidden'), false, 'ID wajib tampilkan field Coretax');
  assert.equal(elsId.get('einvoiceFieldsMY').removed, true, 'ID wajib menghapus field MyInvois');
  assert.equal(elsId.get('einvoiceMyInvoisSection').removed, true, 'ID wajib menghapus seksi API MyInvois');
  assert.equal(elsId.get('myinvoisSubmissionsWrap').removed, true, 'ID wajib menghapus riwayat MyInvois');
  assert.match(elsId.get('einvoiceCardSub').textContent, /Coretax/i);

  // MY -> MyInvois aktif, Coretax dihapus dari DOM
  const elsMy = runToggle('MY');
  assert.equal(elsMy.get('einvoiceFieldsMY').classList.contains('hidden'), false, 'MY wajib tampilkan field MyInvois');
  assert.equal(elsMy.get('einvoiceMyInvoisSection').classList.contains('hidden'), false, 'MY wajib tampilkan API MyInvois');
  assert.equal(elsMy.get('einvoiceFieldsID').removed, true, 'MY wajib menghapus field Coretax');
  assert.equal(elsMy.get('einvoiceIdCsvOnlyNote').removed, true, 'MY wajib menghapus catatan CSV-only ID');
  assert.match(elsMy.get('einvoiceCardSub').textContent, /MyInvois/i);
});

console.log(`HASIL paket-core2-einvoice-lazy: ${passed}/4 lulus`);
