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

const EXPECTED_ABSENSI_GLOBALS = [
  'muatAbsensiBos',
  'bukaKoreksiAbsen',
  'tutupKoreksiAbsen',
  'simpanKoreksiAbsen',
  'bukaModalJadwal',
  'tutupModalJadwal',
  'muatJadwalStafBos',
  'onGantiStafJadwal',
  'onToggleHariJadwal',
  'simpanJadwalStaf',
  'muatKomisiBos',
  'bukaModalKomisi',
  'tutupModalKomisi',
  'simpanKomisiStaf',
  'bukaModalSinkronMenu',
  'tutupModalSinkronMenu',
  'muatPreviewSinkronMenu',
  'terapkanSinkronMenu',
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

await test('1. bos.html dan daftar boot awal tidak memuat bos-absensi.js; bos.js tidak lagi berisi implementasi Absensi/Jadwal/Komisi/Sinkron', async () => {
  const bosHtml = read('bos.html');
  assert.ok(!/<script[^>]+src=["'][^"']*bos-absensi\.js/i.test(bosHtml), 'bos.html tidak boleh memuat bos-absensi.js via tag <script>');
  assert.ok(!/window\.kmMuatSetelahBahasa\(\[[^\]]*bos-absensi\.js/i.test(bosHtml), 'kmMuatSetelahBahasa tidak boleh memuat bos-absensi.js saat boot');

  const bosJs = read('bos.js');
  assert.ok(!bosJs.includes('function muatAbsensiBos('), 'muatAbsensiBos harus sudah dipindah ke bos-absensi.js');
  assert.ok(!bosJs.includes('function simpanJadwalStaf('), 'simpanJadwalStaf harus sudah dipindah ke bos-absensi.js');
  assert.ok(!bosJs.includes('function muatKomisiBos('), 'muatKomisiBos harus sudah dipindah ke bos-absensi.js');
  assert.ok(!bosJs.includes('function bukaModalSinkronMenu('), 'bukaModalSinkronMenu harus sudah dipindah ke bos-absensi.js');
  // Dinding negara wajib tetap di bos.js
  assert.ok(bosJs.includes('function terapkanDindingNegaraBos('), 'terapkanDindingNegaraBos harus tetap di bos.js');
  assert.ok(bosJs.includes('window.muatNegaraBos = muatNegaraBos;'), 'muatNegaraBos harus tetap di bos.js');

  const absJs = read('bos-absensi.js');
  for (const fn of EXPECTED_ABSENSI_GLOBALS) {
    assert.ok(new RegExp(`(async\\s+)?function ${fn}\\(`).test(absJs), `bos-absensi.js wajib mendefinisikan ${fn}`);
    assert.ok(absJs.includes(`window.${fn} = ${fn};`), `bos-absensi.js wajib mengekspor window.${fn}`);
  }
});

await test('2. sw.js mem-precache bos-absensi.js?v=13.4 untuk mode offline', async () => {
  const swJs = read('sw.js');
  const coreMatch = swJs.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  assert.ok(coreMatch[1].includes("'bos-absensi.js?v=13.4'"), 'sw.js CORE wajib memuat bos-absensi.js?v=13.4');
  assert.ok(fs.existsSync(path.join(ROOT, 'bos-absensi.js')), 'bos-absensi.js harus ada di disk');
});

await test('3. Stub pemanggil luar memuat bos-absensi.js sekali walau paralel, menampilkan Memuat..., mendelegasikan, dan menangani gagal muat serta retry', async () => {
  const lazyCode = extractLazyLoaderBlock();

  // A. Sukses muat & delegasi (sekali saja walau dipanggil paralel)
  const els = new Map([
    ['absensiBosSummary', makeFakeEl('absensiBosSummary')],
    ['komisiBosSummary', makeFakeEl('komisiBosSummary')],
    ['sinkronMenuSummary', makeFakeEl('sinkronMenuSummary')],
    ['koreksiAbsenErr', makeFakeEl('koreksiAbsenErr')],
    ['jadwalModalErr', makeFakeEl('jadwalModalErr')],
    ['komisiModalErr', makeFakeEl('komisiModalErr')],
    ['sinkronMenuErr', makeFakeEl('sinkronMenuErr')],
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
            for (const fn of EXPECTED_ABSENSI_GLOBALS) {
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
  vm.runInContext(lazyCode, vm.createContext(obj), { filename: 'bos.js#absensi-lazy' });

  for (const fn of EXPECTED_ABSENSI_GLOBALS) {
    assert.equal(typeof obj[fn], 'function', `Stub window.${fn} wajib tersedia sebelum bos-absensi.js dimuat`);
    assert.equal(obj[fn].__kmLazyStub, true, `window.${fn} awal harus berupa lazy stub`);
  }

  const p1 = obj.muatAbsensiBos();
  const p2 = obj.muatKomisiBos();
  const p3 = obj.bukaModalSinkronMenu();
  assert.equal(els.get('absensiBosSummary').textContent, 'Memuat...', 'Harus menampilkan Memuat... di absensiBosSummary');
  assert.equal(els.get('komisiBosSummary').textContent, 'Memuat...', 'Harus menampilkan Memuat... di komisiBosSummary');
  assert.equal(els.get('sinkronMenuSummary').textContent, 'Memuat...', 'Harus menampilkan Memuat... di sinkronMenuSummary');

  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
  assert.equal(r1, 'REAL:muatAbsensiBos');
  assert.equal(r2, 'REAL:muatKomisiBos');
  assert.equal(r3, 'REAL:bukaModalSinkronMenu');
  assert.deepEqual(injected, ['bos-absensi.js?v=13.4'], 'bos-absensi.js hanya boleh disuntikkan sekali walau dipanggil paralel');
  assert.equal(called.filter((c) => c.fn === 'bukaModalSinkronMenu').length, 1);

  // B. Gagal muat (offline) -> pesan ramah, tidak lempar error mentah, lalu retry berhasil
  let attempts = 0;
  const elsFail = new Map([
    ['absensiBosSummary', makeFakeEl('absensiBosSummary')],
    ['komisiBosSummary', makeFakeEl('komisiBosSummary')],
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
              for (const fn of EXPECTED_ABSENSI_GLOBALS) {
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
  vm.runInContext(lazyCode, vm.createContext(failObj), { filename: 'bos.js#absensi-lazy-fail' });

  const failRes = await failObj.muatAbsensiBos();
  assert.equal(failRes, null, 'Gagal muat lewat stub tidak boleh melempar error mentah');
  assert.match(elsFail.get('absensiBosSummary').textContent, /Gagal memuat fitur Absensi/i);
  assert.equal(attempts, 1);

  const retryRes = await failObj.muatKomisiBos();
  assert.equal(attempts, 2, 'Promise gagal harus dibersihkan agar bisa dicoba ulang');
  assert.equal(retryRes, 'RETRY_OK:muatKomisiBos');
});

await test('4. Sesudah bos-absensi.js dimuat, semua global sama, komisi mengikuti formatUang 4G, dan jam mengikuti zona waktu negara warung', async () => {
  const bosJs = read('bos.js');
  const absJs = read('bos-absensi.js');
  const bosFm = extractBalancedFunc(bosJs, 'FM');

  const checkCountry = (negara, tz) => {
    const els = new Map([
      ['komisiBosSummary', makeFakeEl('komisiBosSummary')],
      ['komisiRekapList', makeFakeEl('komisiRekapList')],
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
    ctx.tzWarung = () => tz;
    ctx.localeTanggalBos = () => (negara === 'ID' ? 'id-ID' : 'en-MY');
    ctx.tanggalDipilih = '2026-12-23';
    ctx.tanggalDari = '';
    ctx.tanggalSampai = '';
    ctx.tanggalJakartaHariIni = () => '2026-12-23';

    vm.runInNewContext(`${bosFm}\n${absJs}`, ctx, { filename: 'bos-absensi.js' });
    for (const fn of EXPECTED_ABSENSI_GLOBALS) {
      assert.equal(typeof win[fn], 'function', `window.${fn} wajib tersedia sesudah bos-absensi.js dimuat`);
      assert.notEqual(win[fn].__kmLazyStub, true, `window.${fn} harus sudah diganti fungsi asli`);
    }
    return { ctx, els };
  };

  // Uji UTC 03:30:00Z -> Asia/Jakarta (UTC+7) = 10:30, Asia/Kuala_Lumpur (UTC+8) = 11:30
  const iso = '2026-12-23T03:30:00.000Z';

  const idRun = checkCountry('ID', 'Asia/Jakarta');
  const jamId = idRun.ctx.formatJamAbsenBos(iso);
  assert.match(jamId, /10[.:]30/, `Jam ID (Asia/Jakarta) harus 10:30, dapat: ${jamId}`);
  idRun.ctx.renderKomisiBos({
    total_order: 4,
    total_omzet: 150000,
    total_komisi: 15000,
    rekap: [{ staf_id: 's1', nama: 'Ani', role: 'kasir', jumlah_order: 4, omzet: 150000, komisi_nominal: 15000, komisi_persen_terakhir: 10 }],
  });
  assert.ok(idRun.els.get('komisiBosSummary').innerText.includes('Rp150.000'), 'Ringkasan komisi ID harus pakai Rp150.000');
  assert.ok(idRun.els.get('komisiBosSummary').innerText.includes('Rp15.000'), 'Total komisi ID harus pakai Rp15.000');
  assert.ok(!idRun.els.get('komisiBosSummary').innerText.includes('RM '), 'Komisi ID tidak boleh bocor RM');

  const myRun = checkCountry('MY', 'Asia/Kuala_Lumpur');
  const jamMy = myRun.ctx.formatJamAbsenBos(iso);
  assert.match(jamMy, /11[.:]30/, `Jam MY (Asia/Kuala_Lumpur) harus 11:30, dapat: ${jamMy}`);
  myRun.ctx.renderKomisiBos({
    total_order: 3,
    total_omzet: 123.5,
    total_komisi: 12.35,
    rekap: [{ staf_id: 's2', nama: 'Siti', role: 'kasir', jumlah_order: 3, omzet: 123.5, komisi_nominal: 12.35, komisi_persen_terakhir: 10 }],
  });
  assert.ok(myRun.els.get('komisiBosSummary').innerText.includes('RM 123.50'), 'Ringkasan komisi MY harus pakai RM 123.50');
  assert.ok(myRun.els.get('komisiBosSummary').innerText.includes('RM 12.35'), 'Total komisi MY harus pakai RM 12.35');
  assert.ok(!myRun.els.get('komisiBosSummary').innerText.includes('Rp'), 'Komisi MY tidak boleh bocor Rp');
});

console.log(`HASIL paket-core5-absensi-lazy: ${passed}/4 lulus`);
