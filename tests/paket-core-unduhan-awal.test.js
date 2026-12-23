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

function makeMemoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => { m.clear(); },
  };
}

function getStaticScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const sm = m[1].match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (sm) out.push(sm[1]);
  }
  return out;
}

await test('1. Halaman utama tidak memuat otp.js/bos-katalog.js/lang-*.js secara eager', async () => {
  const pages = ['masuk.html', 'bos.html', 'kasir.html', 'menu.html', 'pelayan.html', 'dapur.html'];
  for (const p of pages) {
    const html = read(p);
    const scripts = getStaticScripts(html);
    assert.ok(!scripts.some((s) => /^otp\.js(\?|$)/.test(s)), `${p} tidak boleh memuat otp.js secara eager`);
    assert.ok(!scripts.some((s) => /^bos-katalog\.js(\?|$)/.test(s)), `${p} tidak boleh memuat bos-katalog.js secara eager`);
    assert.equal(scripts.filter((s) => /^lang-(ms|id|en)\.js(\?|$)/.test(s)).length, 0, `${p} tidak boleh memuat kamus lang-*.js via tag <script> statis`);
  }

  const bosHtml = read('bos.html');
  assert.ok(bosHtml.includes("window.kmMuatSetelahBahasa(['bos.js?v=13.4']"), 'bos.html hanya memuat bos.js?v=13.4 saat boot');
  assert.ok(!bosHtml.includes("window.kmMuatSetelahBahasa(['bos.js?v=13.4', 'bos-katalog.js?v=13.0']"), 'bos-katalog.js tidak boleh dimuat eager saat boot bos.html');

  const swJs = read('sw.js');
  assert.ok(swJs.includes("'otp.js'"), 'sw.js tetap precache otp.js untuk mode offline');
  assert.ok(swJs.includes("'bos-katalog.js?v=13.0'"), 'sw.js tetap precache bos-katalog.js?v=13.0 untuk mode offline');
  assert.ok(swJs.includes("'lang-ms.js?v=13.3'"), 'sw.js tetap precache lang-ms.js?v=13.3 sebagai fallback offline');
  assert.ok(!swJs.includes("'lang-id.js"), 'sw.js tidak mem-precache semua kamus bahasa sekaligus');
  assert.ok(!swJs.includes("'lang-en.js"), 'sw.js tidak mem-precache semua kamus bahasa sekaligus');
});

await test('2. Ganti bahasa ke bahasa yang belum termuat memuat skrip secara lazy dan mengubah teks DOM', async () => {
  const ls = makeMemoryStorage({ bahasa_hp: 'ms' });
  const loadedUrls = [];
  const labelDashboard = {
    tagName: 'SPAN',
    textContent: 'Dashboard Awal',
    getAttribute: (k) => (k === 'data-i18n' ? 'dashboard' : null),
    setAttribute() {},
  };
  const labelMasuk = {
    tagName: 'SPAN',
    textContent: 'Masuk Awal',
    getAttribute: (k) => (k === 'data-i18n' ? 'keluar' : null),
    setAttribute() {},
  };

  let sandbox;
  const head = {
    appendChild(el) {
      loadedUrls.push(el.src);
      const fname = String(el.src).split('?')[0];
      setTimeout(() => {
        vm.runInContext(read(fname), sandbox, { filename: fname });
        if (el.onload) el.onload();
      }, 0);
    },
  };

  const doc = {
    readyState: 'complete',
    documentElement: { lang: 'ms' },
    head,
    body: { appendChild() {} },
    createElement: () => ({ style: {}, setAttribute() {}, parentNode: null }),
    getElementById: () => null,
    addEventListener() {},
    querySelectorAll(sel) {
      if (sel === '[data-i18n]') return [labelDashboard, labelMasuk];
      return [];
    },
  };

  const ctxObj = {
    URL, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON, Error,
    Intl, console, setTimeout, clearTimeout,
    localStorage: ls,
    navigator: { onLine: true },
    location: { reload() { throw new Error('Tidak boleh reload saat noReload: true'); } },
    document: doc,
  };
  ctxObj.window = ctxObj;
  sandbox = vm.createContext(ctxObj);

  vm.runInContext(read('bahasa-core.js'), sandbox, { filename: 'bahasa-core.js' });
  await sandbox.kmBahasaReady;

  assert.deepEqual(loadedUrls, ['lang-ms.js?v=13.3'], 'Boot awal hanya memuat lang-ms.js');
  assert.equal(sandbox.isLangLoaded('ms'), true);
  assert.equal(sandbox.isLangLoaded('en'), false);
  assert.equal(sandbox.isLangLoaded('id'), false);

  // Fondasi 4F/4G tetap utuh
  assert.equal(sandbox.KURS_RM_RP, 3000);
  assert.ok(sandbox.NEGARA_CONFIG && sandbox.NEGARA_CONFIG.MY && sandbox.NEGARA_CONFIG.ID);
  assert.equal(typeof sandbox.formatUang, 'function');
  assert.equal(typeof sandbox.parseUangInput, 'function');

  // Terapkan awal dalam Bahasa Melayu
  sandbox.terapkanTerjemahanOtomatis();
  const teksMsKeluar = labelMasuk.textContent;
  assert.equal(teksMsKeluar, sandbox.KAMUS_KASIRMUDAH.ms.keluar);

  // Ganti ke English (belum termuat) tanpa reload -> harus unduh lang-en.js dan ubah DOM
  const resEn = await sandbox.setBahasa('en', { noReload: true });
  assert.equal(resEn.ok, true);
  assert.equal(resEn.bahasa, 'en');
  assert.deepEqual(loadedUrls, ['lang-ms.js?v=13.3', 'lang-en.js?v=13.3']);
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(labelMasuk.textContent, sandbox.KAMUS_KASIRMUDAH.en.keluar);
  assert.notEqual(labelMasuk.textContent, teksMsKeluar, 'Teks DOM harus berubah setelah ganti ke English');

  // Ganti ke Bahasa Indonesia (belum termuat) -> harus unduh lang-id.js dan ubah DOM
  const resId = await sandbox.setBahasa('id', { noReload: true });
  assert.equal(resId.ok, true);
  assert.equal(resId.bahasa, 'id');
  assert.deepEqual(loadedUrls, ['lang-ms.js?v=13.3', 'lang-en.js?v=13.3', 'lang-id.js?v=13.3']);
  assert.equal(doc.documentElement.lang, 'id');
  assert.equal(labelMasuk.textContent, sandbox.KAMUS_KASIRMUDAH.id.keluar);
});

await test('3. Lazy loader otp.js di masuk.html memuat saat dibutuhkan dan menangani error jaringan', async () => {
  const masukHtml = read('masuk.html');
  const m = masukHtml.match(/var _otpMasukPromise = null;[\s\S]*?window\.ensureOtpMasuk = ensureOtpMasuk;/);
  assert.ok(m, 'masuk.html harus memiliki ensureOtpMasuk');

  // A. Sukses memuat otp.js sekali saja walau dipanggil dua kali
  const injected = [];
  let ctxOk;
  const objOk = {
    Promise, Error, setTimeout, clearTimeout,
    document: {
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) {
          injected.push(el.src);
          el.parentNode = this;
          setTimeout(() => {
            objOk.OTP = { kirimOTP: async () => ({ ok: true }) };
            if (el.onload) el.onload();
          }, 0);
        },
        removeChild() {},
      },
    },
  };
  objOk.window = objOk;
  ctxOk = vm.createContext(objOk);
  vm.runInContext(m[0], ctxOk, { filename: 'masuk.html#ensureOtpMasuk' });

  await Promise.all([objOk.ensureOtpMasuk(), objOk.ensureOtpMasuk()]);
  assert.deepEqual(injected, ['otp.js'], 'otp.js hanya boleh disuntikkan sekali');

  // B. Gagal memuat (offline) -> reject dengan pesan ramah & boleh dicoba ulang
  let attempts = 0;
  const objFail = {
    Promise, Error, setTimeout, clearTimeout,
    document: {
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) {
          attempts += 1;
          el.parentNode = this;
          setTimeout(() => { if (el.onerror) el.onerror(); }, 0);
        },
        removeChild() {},
      },
    },
  };
  objFail.window = objFail;
  vm.runInContext(m[0], vm.createContext(objFail), { filename: 'masuk.html#ensureOtpMasuk-fail' });

  await assert.rejects(() => objFail.ensureOtpMasuk(), /Gagal memuat modul OTP/i);
  assert.equal(attempts, 1);
  await assert.rejects(() => objFail.ensureOtpMasuk(), /Gagal memuat modul OTP/i);
  assert.equal(attempts, 2, 'Promise gagal harus dibersihkan agar user bisa mencoba lagi');
});

await test('4. Lazy loader otp.js dan bos-katalog.js di bos.js menampilkan status memuat dan dapat dibuka', async () => {
  const bosJs = read('bos.js');
  const m = bosJs.match(/var _scriptPromisesBos = \{\};[\s\S]*?\n\}\s*(?=function tampilLupaPin)/);
  assert.ok(m, 'bos.js harus memiliki blok lazy loader ensureOtpBos & ensureBosKatalogLoaded');
  assert.ok(bosJs.includes('await ensureOtpBos();'), 'kirimOtpLupaPin/resetPinLupa wajib menunggu ensureOtpBos()');
  assert.ok(bosJs.includes('ensureBosKatalogLoaded().then('), 'gantiTabBos(pengaturan) wajib memuat bos-katalog.js');

  const els = {
    katalogInfo: { textContent: '' },
  };
  const injected = [];
  let loadedCatalog = false;
  let savedWithRealFn = false;
  const obj = {
    Promise, Error, setTimeout, clearTimeout,
    TT: (_k, fb) => fb,
    document: {
      getElementById: (id) => els[id] || null,
      createElement: () => ({ src: '', async: false, parentNode: null }),
      head: {
        appendChild(el) {
          injected.push(el.src);
          el.parentNode = this;
          setTimeout(() => {
            if (el.src === 'otp.js') {
              obj.OTP = { kirimOTP: async () => ({}), buatSesiOTP: async () => ({}) };
            } else if (el.src.startsWith('bos-katalog.js')) {
              loadedCatalog = true;
              obj.loadPengaturan = async () => {};
              obj.simpanPengaturanKatalog = async () => { savedWithRealFn = true; return 'OK'; };
              obj.uploadQrBayar = async () => 'QR_OK';
            }
            if (el.onload) el.onload();
          }, 0);
        },
        removeChild() {},
      },
    },
  };
  obj.window = obj;
  vm.runInContext(m[0], vm.createContext(obj), { filename: 'bos.js#lazyLoaders' });

  // Saat stub dipanggil sebelum bos-katalog.js dimuat -> status memuat muncul, skrip dimuat, lalu didelegasikan
  const stubPromise = obj.simpanPengaturanKatalog(null);
  assert.equal(els.katalogInfo.textContent, 'Memuat...', 'Harus menampilkan keadaan memuat sebelum skrip selesai');
  const res = await stubPromise;
  assert.equal(loadedCatalog, true);
  assert.equal(savedWithRealFn, true);
  assert.equal(res, 'OK');
  assert.deepEqual(injected, ['bos-katalog.js?v=13.0']);

  // Panggil ensureOtpBos() -> hanya memuat otp.js saat dibutuhkan
  await obj.ensureOtpBos();
  assert.deepEqual(injected, ['bos-katalog.js?v=13.0', 'otp.js']);
});

console.log(`HASIL paket-core-unduhan-awal: ${passed}/4 lulus`);
