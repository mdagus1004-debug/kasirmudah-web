import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();

const LANG_FILES = { ms: 'lang-ms.js', id: 'lang-id.js', en: 'lang-en.js' };
const EXPECTED_KEY_COUNT = 2192;
const SEVEN_PAGES = ['bos.html', 'kasir.html', 'pelayan.html', 'dapur.html', 'menu.html', 'perpanjang.html', 'tambahan.html'];

function makeMockLocalStorage(initialStorage = {}) {
  const store = new Map(Object.entries(initialStorage));
  return {
    store,
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, String(v)); },
      removeItem(k) { store.delete(k); },
      clear() { store.clear(); },
    },
  };
}

function loadBahasaContext(initialStorage = {}, langsToLoad = ['ms', 'id', 'en']) {
  const { store, localStorage } = makeMockLocalStorage(initialStorage);
  let reloadCount = 0;
  let autoTranslateCount = 0;
  const doc = {
    documentElement: { lang: 'ms' },
    title: '',
    addEventListener() {},
    querySelectorAll() {
      autoTranslateCount++;
      return [];
    },
    getElementById() { return null; },
  };
  const sandbox = {
    window: null,
    document: doc,
    localStorage,
    location: { reload() { reloadCount++; } },
    console,
    fetch: async () => ({ ok: false, json: async () => ({}) }),
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;
  const coreSrc = fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8');
  vm.runInNewContext(coreSrc, sandbox, { filename: 'bahasa-core.js' });
  for (const lang of langsToLoad) {
    const fname = LANG_FILES[lang];
    const src = fs.readFileSync(path.join(ROOT, fname), 'utf8');
    vm.runInNewContext(src, sandbox, { filename: fname });
  }
  return { sandbox, store, getReloadCount: () => reloadCount, getAutoTranslateCount: () => autoTranslateCount };
}

test('KAMUS_KASIRMUDAH lengkap tepat 1.743 kunci di ms, id, dan en tanpa kunci hilang atau kosong', () => {
  const { sandbox } = loadBahasaContext();
  const kamus = sandbox.KAMUS_KASIRMUDAH;
  assert.ok(kamus && kamus.ms && kamus.id && kamus.en, 'ms/id/en harus ada');

  const langs = ['ms', 'id', 'en'];
  const allKeys = new Set();
  for (const lang of langs) {
    const keys = Object.keys(kamus[lang]);
    assert.equal(keys.length, EXPECTED_KEY_COUNT, `Jumlah kunci ${lang} harus ${EXPECTED_KEY_COUNT}, aktual ${keys.length}`);
    for (const k of keys) allKeys.add(k);
  }
  assert.equal(allKeys.size, EXPECTED_KEY_COUNT, `Total gabungan kunci harus ${EXPECTED_KEY_COUNT}, aktual ${allKeys.size}`);

  const problems = [];
  for (const k of allKeys) {
    for (const lang of langs) {
      const val = kamus[lang][k];
      if (typeof val !== 'string' || val.trim() === '') {
        problems.push(`${lang}.${k}`);
      }
    }
  }
  assert.deepEqual(problems, [], `Kunci hilang atau kosong: ${problems.slice(0, 20).join(', ')}`);
});

test('lang-ms.js, lang-id.js, dan lang-en.js tidak punya kunci duplikat', () => {
  const seen = { ms: {}, id: {}, en: {} };
  for (const [lang, fname] of Object.entries(LANG_FILES)) {
    const lines = fs.readFileSync(path.join(ROOT, fname), 'utf8').split('\n');
    let inside = false;
    for (const line of lines) {
      if (/^\s*var DATA\s*=\s*\{/.test(line)) { inside = true; continue; }
      if (inside && /^\s*\}\s*;?\s*$/.test(line)) { inside = false; continue; }
      if (!inside) continue;
      const stripped = line
        .replace(/'(?:\\.|[^'\\])*'/g, "''")
        .replace(/"(?:\\.|[^"\\])*"/g, '""');
      for (const m of stripped.matchAll(/(?:^|[{,])\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)) {
        const k = m[1];
        seen[lang][k] = (seen[lang][k] || 0) + 1;
      }
    }
  }
  for (const lang of ['ms', 'id', 'en']) {
    const dups = Object.entries(seen[lang]).filter(([, n]) => n > 1).map(([k, n]) => `${k}(${n}x)`);
    assert.deepEqual(dups, [], `Duplikat di ${lang}: ${dups.join(', ')}`);
  }
});

test('semua data-i18n di menu.html, kasir.html, pelayan.html, dapur.html tersedia di ms/id/en', () => {
  const { sandbox } = loadBahasaContext();
  const kamus = sandbox.KAMUS_KASIRMUDAH;
  const files = ['menu.html', 'kasir.html', 'pelayan.html', 'dapur.html'];
  const missing = [];
  for (const file of files) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of html.matchAll(/data-i18n(?:-ph|-title|-html)?="([^"]+)"/g)) {
      const key = m[1];
      for (const lang of ['ms', 'id', 'en']) {
        if (typeof kamus[lang][key] !== 'string' || !kamus[lang][key].trim()) {
          missing.push(`${file}:${lang}.${key}`);
        }
      }
    }
  }
  assert.deepEqual(missing, [], `Atribut data-i18n belum ada di kamus: ${missing.join(', ')}`);
});

test('bahasa awal perangkat baru ikut negara kedai, dan pilihan manual selalu menang', () => {
  const ctxMY = loadBahasaContext();
  const rMY = ctxMY.sandbox.terapkanBahasaAwalDariNegara('MY');
  assert.equal(rMY.bahasa, 'ms');
  assert.equal(ctxMY.sandbox.getBahasa(), 'ms');

  const ctxID = loadBahasaContext();
  const rID = ctxID.sandbox.terapkanBahasaAwalDariNegara('ID');
  assert.equal(rID.bahasa, 'id');
  assert.equal(rID.changed, true);
  assert.equal(ctxID.sandbox.getBahasa(), 'id');

  ctxID.sandbox.setBahasa('en');
  assert.equal(ctxID.store.get('bahasa_manual'), '1');
  assert.equal(ctxID.sandbox.getBahasa(), 'en');

  const afterMY = ctxID.sandbox.terapkanBahasaAwalDariNegara('MY');
  assert.equal(afterMY.manual, true);
  assert.equal(afterMY.changed, false);
  assert.equal(ctxID.sandbox.getBahasa(), 'en');

  const afterID = ctxID.sandbox.terapkanBahasaAwalDariNegara('ID');
  assert.equal(afterID.manual, true);
  assert.equal(afterID.changed, false);
  assert.equal(ctxID.sandbox.getBahasa(), 'en');
});

test('syncBahasaDariNegara tidak menimpa saat bahasa_manual=1 dan ikut /api/negara/get saat belum manual', async () => {
  const ctxAuto = loadBahasaContext();
  ctxAuto.sandbox.KM_IS_KATALOG_PAGE = true;
  ctxAuto.sandbox.fetch = async (url) => {
    assert.equal(url, '/api/negara/get');
    return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) };
  };
  const r1 = await ctxAuto.sandbox.syncBahasaDariNegara('TEST01');
  assert.equal(r1.bahasa, 'id');
  assert.equal(r1.changed, true);
  assert.equal(ctxAuto.sandbox.getBahasa(), 'id');

  const ctxManual = loadBahasaContext({ bahasa_hp: 'en', bahasa_manual: '1' });
  ctxManual.sandbox.KM_IS_KATALOG_PAGE = true;
  let fetchCalled = false;
  ctxManual.sandbox.fetch = async () => { fetchCalled = true; return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) }; };
  const r2 = await ctxManual.sandbox.syncBahasaDariNegara('TEST01');
  assert.equal(fetchCalled, false);
  assert.equal(r2.manual, true);
  assert.equal(ctxManual.sandbox.getBahasa(), 'en');
});

test('Syarat A: urutan muat terjamin di ketujuh halaman tanpa document.write', async () => {
  const cases = [
    { label: 'kosong->ms', init: {}, expectedLang: 'lang-ms.js?v=13.7' },
    { label: 'tidak dikenal->ms', init: { bahasa_hp: 'jp' }, expectedLang: 'lang-ms.js?v=13.7' },
    { label: 'id->lang-id', init: { bahasa_hp: 'id' }, expectedLang: 'lang-id.js?v=13.7' },
    { label: 'en->lang-en', init: { bahasa_hp: 'en' }, expectedLang: 'lang-en.js?v=13.7' },
  ];

  for (const page of SEVEN_PAGES) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.ok(html.includes('src="bahasa-core.js?v=13.7"'), `${page} wajib memuat bahasa-core.js?v=13.7`);
    assert.ok(!html.includes('document.write'), `${page} tidak boleh memakai document.write`);
    assert.ok(!html.includes('bahasa.js'), `${page} tidak boleh lagi merujuk bahasa.js`);

    const usesMuatSetelah = html.match(/window\.kmMuatSetelahBahasa\(\[([^\]]*)\]/);
    const usesSaatSiap = html.includes('window.kmSaatBahasaSiap(');
    assert.ok(usesMuatSetelah || usesSaatSiap, `${page} wajib menunda init/skrip peran dengan kmMuatSetelahBahasa atau kmSaatBahasaSiap`);

    const roleScripts = usesMuatSetelah
      ? Array.from(usesMuatSetelah[1].matchAll(/'([^']+)'/g)).map((m) => m[1])
      : [];

    for (const tc of cases) {
      const events = [];
      const { localStorage } = makeMockLocalStorage(tc.init);
      const docListeners = {};
      const mockHead = {
        appendChild(el) {
          events.push(`insert:${el.src}`);
          // Simulasikan jaringan lambat agar race condition pasti tertangkap jika tidak dijaga
          setTimeout(() => {
            if (el.src.startsWith('lang-')) {
              const langFile = el.src.split('?')[0];
              const langSrc = fs.readFileSync(path.join(ROOT, langFile), 'utf8');
              vm.runInNewContext(langSrc, sandbox, { filename: langFile });
              events.push(`exec:${el.src}`);
            } else {
              events.push(`exec:${el.src}`);
            }
            if (typeof el.onload === 'function') el.onload();
          }, 5);
        },
      };
      const sandbox = {
        window: null,
        localStorage,
        location: { reload() {} },
        console,
        setTimeout,
        clearTimeout,
        document: {
          readyState: 'loading',
          documentElement: { lang: 'ms' },
          head: mockHead,
          body: mockHead,
          createElement() { return { src: '', async: true, onload: null, onerror: null, parentNode: mockHead, setAttribute() {}, style: {} }; },
          addEventListener(t, fn) { docListeners[t] = fn; },
          getElementById() { return null; },
          querySelectorAll(sel) {
            if (sel === '[data-i18n]') {
              events.push(`translate:T(masuk)=${sandbox.T('masuk')}`);
            }
            return [];
          },
        },
      };
      sandbox.window = sandbox;

      vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), sandbox, { filename: 'bahasa-core.js' });
      let readyPromise;
      if (usesMuatSetelah) {
        readyPromise = sandbox.kmMuatSetelahBahasa(roleScripts, () => {
          events.push(`init:${page}:T(simpan)=${sandbox.T('simpan')}`);
        });
      } else {
        readyPromise = sandbox.kmSaatBahasaSiap(() => {
          events.push(`init:${page}:T(simpan)=${sandbox.T('simpan')}`);
        });
      }

      // Simulasikan DOMContentLoaded terpicu SEBELUM file bahasa selesai dimuat
      if (typeof docListeners.DOMContentLoaded === 'function') docListeners.DOMContentLoaded();
      assert.equal(events.some((e) => e.startsWith('init:')), false, `${page} [${tc.label}] init tidak boleh jalan sebelum file bahasa selesai`);
      assert.equal(events.some((e) => e.startsWith('translate:')), false, `${page} [${tc.label}] terjemahan otomatis tidak boleh jalan sebelum file bahasa selesai`);

      await readyPromise;

      const idxLangExec = events.indexOf(`exec:${tc.expectedLang}`);
      const idxTranslate = events.findIndex((e) => e.startsWith('translate:'));
      const idxInit = events.findIndex((e) => e.startsWith(`init:${page}:`));
      assert.ok(idxLangExec !== -1, `${page} [${tc.label}] harus memuat ${tc.expectedLang}`);
      assert.ok(idxTranslate > idxLangExec, `${page} [${tc.label}] terjemahan harus sesudah ${tc.expectedLang}`);
      assert.ok(idxInit > idxLangExec, `${page} [${tc.label}] init harus sesudah ${tc.expectedLang}`);
      assert.ok(!events[idxTranslate].endsWith('=masuk'), `${page} [${tc.label}] tidak boleh tampil kunci mentah`);
      assert.ok(!events[idxInit].endsWith('=simpan'), `${page} [${tc.label}] init tidak boleh dapat kunci mentah`);

      for (const rs of roleScripts) {
        const idxRoleExec = events.indexOf(`exec:${rs}`);
        assert.ok(idxRoleExec > idxLangExec, `${page} [${tc.label}] skrip peran ${rs} wajib dimuat sesudah ${tc.expectedLang}`);
      }
    }
  }
});

test('Syarat B: T() aman saat KAMUS.ms tidak dimuat dan tetap jatuh ke ms saat ms tersedia', () => {
  const onlyEn = loadBahasaContext({ bahasa_hp: 'en' }, ['en']);
  assert.equal(onlyEn.sandbox.T('masuk'), 'Login');
  // Kunci yang tidak ada: tidak boleh throw TypeError walau KAMUS.ms belum dimuat
  assert.equal(onlyEn.sandbox.T('kunci_tidak_ada_xyz'), 'kunci_tidak_ada_xyz');

  // Saat ms ikut dimuat (fallback), kunci yang hilang di en jatuh ke ms
  const enAndMs = loadBahasaContext({ bahasa_hp: 'en' }, ['en', 'ms']);
  delete enAndMs.sandbox.KAMUS_KASIRMUDAH.en.masuk;
  assert.equal(enAndMs.sandbox.T('masuk'), 'Masuk');
});

test('Syarat C: ganti bahasa offline batal ramah bila file belum di-cache, berhasil bila sudah di-cache', async () => {
  const { store, localStorage } = makeMockLocalStorage({ bahasa_hp: 'ms' });
  let reloads = 0;
  const offlineMessages = [];
  const selectEl = { value: 'ms' };
  const cachedUrls = new Set(['lang-id.js?v=13.7']);

  const sandbox = {
    window: null,
    localStorage,
    navigator: { onLine: false },
    caches: {
      async match(url) {
        const key = String(url).split('?')[0];
        for (const c of cachedUrls) {
          if (c.split('?')[0] === key) return { ok: true };
        }
        return undefined;
      },
    },
    location: { reload() { reloads++; } },
    kmOnBahasaOffline(msg) { offlineMessages.push(msg); },
    document: {
      readyState: 'complete',
      documentElement: { lang: 'ms' },
      head: { appendChild() {} },
      body: { appendChild() {} },
      createElement() { return { style: {}, setAttribute() {} }; },
      addEventListener() {},
      querySelectorAll() { return []; },
      getElementById(id) { return id === 'pilihBahasaKasir' ? selectEl : null; },
    },
    console,
    setTimeout,
    clearTimeout,
  };
  sandbox.window = sandbox;

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), sandbox, { filename: 'bahasa-core.js' });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'lang-ms.js'), 'utf8'), sandbox, { filename: 'lang-ms.js' });

  // 1) Offline + lang-en.js BELUM di-cache -> BATAL, pesan ramah, localStorage & reload tidak tersentuh
  selectEl.value = 'en';
  const rFail = await sandbox.setBahasa('en');
  assert.equal(rFail.ok, false);
  assert.equal(rFail.cancelled, true);
  assert.equal(rFail.reason, 'offline_uncached');
  assert.equal(store.get('bahasa_hp'), 'ms');
  assert.equal(store.get('bahasa_manual'), undefined);
  assert.equal(reloads, 0);
  assert.equal(selectEl.value, 'ms');
  assert.equal(offlineMessages.length, 1);
  assert.ok(/luar talian|offline/i.test(offlineMessages[0]));

  // 2) Offline + lang-id.js SUDAH di-cache -> DIIZINKAN, simpan & reload
  const rOk = await sandbox.setBahasa('id');
  assert.equal(rOk.ok, true);
  assert.equal(rOk.bahasa, 'id');
  assert.equal(store.get('bahasa_hp'), 'id');
  assert.equal(store.get('bahasa_manual'), '1');
  assert.equal(reloads, 1);
});

test('Syarat D: pengguna baru localStorage kosong memuat lang-ms, lalu syncBahasaDariNegara(ID) memuat lang-id SEBELUM menerjemahkan', async () => {
  const { store, localStorage } = makeMockLocalStorage({});
  const trace = [];
  const head = {
    appendChild(el) {
      trace.push(`fetch:${el.src}`);
      setTimeout(() => {
        const fname = el.src.split('?')[0];
        vm.runInNewContext(fs.readFileSync(path.join(ROOT, fname), 'utf8'), sandbox, { filename: fname });
        trace.push(`loaded:${fname}`);
        if (typeof el.onload === 'function') el.onload();
      }, 5);
    },
  };
  const sandbox = {
    window: null,
    KM_IS_KATALOG_PAGE: true,
    localStorage,
    location: { reload() {} },
    console,
    setTimeout,
    clearTimeout,
    fetch: async (url) => {
      assert.equal(url, '/api/negara/get');
      return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) };
    },
    document: {
      readyState: 'complete',
      documentElement: { lang: 'ms' },
      head,
      body: head,
      createElement() { return { src: '', async: true, onload: null, onerror: null, parentNode: head }; },
      addEventListener() {},
      getElementById() { return null; },
      querySelectorAll(sel) {
        if (sel === '[data-i18n]') {
          trace.push(`translate:lang=${sandbox.getBahasa()}:kasir=${sandbox.T('kasir')}`);
        }
        return [];
      },
    },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), sandbox, { filename: 'bahasa-core.js' });
  await sandbox.kmBahasaReady;
  assert.equal(trace[0], 'fetch:lang-ms.js?v=13.7');
  assert.equal(sandbox.isLangLoaded('ms'), true);
  assert.equal(sandbox.isLangLoaded('id'), false);

  const res = await sandbox.syncBahasaDariNegara('KM-TEST-ID');
  assert.equal(res.bahasa, 'id');
  assert.equal(res.changed, true);
  assert.equal(store.get('bahasa_hp'), 'id');

  const idxLoadedId = trace.indexOf('loaded:lang-id.js');
  const idxTranslateId = trace.findIndex((t) => t.startsWith('translate:lang=id:'));
  assert.ok(idxLoadedId !== -1, 'lang-id.js wajib dimuat');
  assert.ok(idxTranslateId > idxLoadedId, 'terjemahan id wajib dijalankan SETELAH lang-id.js selesai dimuat');
  assert.ok(trace[idxTranslateId].endsWith(':kasir=Kasir'), `harus memakai terjemahan id "Kasir", bukan ms "Juruwang": ${trace[idxTranslateId]}`);
});

test('Syarat E: bahasa-core.js & lang-ms.js di CORE sw.js, lang-id/lang-en runtime cache saja, bahasa.js terhapus & tanpa rujukan tersisa', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'bahasa.js')), false, 'bahasa.js lama harus sudah dihapus');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE = 'kasirmudah-v79'"), 'Versi cache sw.js wajib naik ke kasirmudah-v79');
  const coreMatch = swSrc.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'CORE harus ada di sw.js');
  const coreAssets = Array.from(coreMatch[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
  assert.ok(coreAssets.includes('bahasa-core.js?v=13.7'), 'bahasa-core.js?v=13.7 wajib ada di CORE');
  assert.ok(coreAssets.includes('lang-ms.js?v=13.7'), 'lang-ms.js?v=13.7 (bahasa bawaan/cadangan) wajib ada di CORE');
  assert.equal(coreAssets.some((a) => /^bahasa\.js/.test(a)), false, 'bahasa.js tidak boleh ada di CORE');
  assert.equal(coreAssets.some((a) => /^lang-(?:id|en)\.js/.test(a)), false, 'lang-id.js dan lang-en.js TIDAK boleh ada di CORE (runtime cache saja)');
  assert.equal(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8').includes('document.write'), false);

  // Cek tidak ada rujukan aktif tersisa ke bahasa.js di HTML, JS akar, sw.js
  const scanFiles = [...SEVEN_PAGES, 'sw.js', 'bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js', 'bos.js', 'kasir.js', 'pelayan.js', 'dapur.js', 'masuk.html', 'index.html', 'admin_perpanjang.html'];
  for (const f of scanFiles) {
    const content = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.equal(/\bbahasa\.js\b/.test(content), false, `Masih ada rujukan ke bahasa.js di ${f}`);
  }
});

test('Audit 1: inisialisasi tetap jalan bila skrip peran dan bahasa-core.js dimuat SESUDAH DOMContentLoaded terpicu', async () => {
  // 1) Static guard: tidak ada DOMContentLoaded/window.onload tanpa guard di file peran dan script inline 7 halaman
  for (const f of ['bos.js', 'kasir.js', 'pelayan.js', 'dapur.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.equal(/\bDOMContentLoaded\b/.test(src), false, `${f} tidak seharusnya memakai DOMContentLoaded tanpa guard`);
    assert.equal(/\bwindow\.onload\b/.test(src), false, `${f} tidak seharusnya memakai window.onload`);
  }
  for (const page of SEVEN_PAGES) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const inlineScripts = Array.from(html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))
      .map((m) => m[1])
      .filter((s) => s.trim().length > 0);
    for (const s of inlineScripts) {
      if (/\bDOMContentLoaded\b/.test(s)) {
        assert.ok(/document\.readyState\s*===\s*'loading'/.test(s), `${page} inline script tidak boleh memakai DOMContentLoaded tanpa guard`);
      }
      assert.equal(/\bwindow\.onload\b/.test(s), false, `${page} inline script tidak boleh memakai window.onload`);
    }
  }
  const bkSrc = fs.readFileSync(path.join(ROOT, 'bos-katalog.js'), 'utf8');
  assert.ok(/document\.readyState\s*===\s*'loading'/.test(bkSrc), 'bos-katalog.js wajib punya guard readyState');

  // 2) Simulasi bos-katalog.js dimuat terlambat (readyState = 'complete', DOMContentLoaded tidak pernah terpicu lagi)
  let apiGetCalls = 0;
  let dclRegistered = false;
  const timers = [];
  const bkCtx = {
    document: {
      readyState: 'complete',
      addEventListener(ev) { if (ev === 'DOMContentLoaded') dclRegistered = true; },
      getElementById() { return null; },
      querySelectorAll() { return []; },
    },
    window: null,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Promise,
    encodeURIComponent,
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    beliTambah: () => {},
    tambah: async () => {},
    qrItems: () => [],
    getTierAktifBos: () => 'RM 99',
    baseUrl: () => 'https://example.test/',
    db: { mejas: [] },
    KODE: 'KM-TEST-01',
    LISENSI: { tier: 'RM 99', katalog: 1 },
    JATAH: { katalog: 0 },
    apiPost: async (path) => {
      if (path === '/api/pengaturan/get') apiGetCalls++;
      return { row: null };
    },
  };
  bkCtx.window = bkCtx;
  vm.runInNewContext(bkSrc, bkCtx, { filename: 'bos-katalog.js' });
  assert.equal(dclRegistered, false, 'Saat readyState=complete bos-katalog.js tidak boleh hanya menunggu DOMContentLoaded');
  const t800 = timers.filter((t) => t.ms === 800);
  assert.equal(t800.length, 1, 'Timer 800ms bos-katalog.js harus langsung dijadwalkan di cabang else readyState');
  await t800[0].fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(bkCtx.JATAH.katalog, 1, 'syncJatahKatalog nyata harus jalan pada pemuatan terlambat');
  assert.equal(apiGetCalls, 1, 'loadPengaturan nyata harus memanggil /api/pengaturan/get pada pemuatan terlambat');

  // 3) Simulasi bahasa-core.js dimuat terlambat (readyState = 'complete', DOMContentLoaded tidak pernah terpicu lagi)
  const { localStorage } = makeMockLocalStorage({ bahasa_hp: 'ms' });
  let mataUangRendered = false;
  let pilihBahasaRendered = false;
  let translatedAfterLateLoad = false;
  const mockMataUang = { querySelector() { return null; }, innerHTML: '' };
  const mockPilihBahasa = { querySelector() { return null; }, innerHTML: '' };
  const coreCtx = {
    window: null,
    localStorage,
    location: { reload() {} },
    console,
    setTimeout,
    clearTimeout,
    document: {
      readyState: 'complete',
      documentElement: { lang: 'ms' },
      head: {
        appendChild(el) {
          setTimeout(() => {
            if (el.src && el.src.startsWith('lang-ms.js')) {
              vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'lang-ms.js'), 'utf8'), coreCtx, { filename: 'lang-ms.js' });
            }
            if (typeof el.onload === 'function') el.onload();
          }, 2);
        },
      },
      body: { appendChild() {} },
      createElement() { return { src: '', async: true, onload: null, onerror: null, style: {}, setAttribute() {} }; },
      addEventListener(ev) { if (ev === 'DOMContentLoaded') assert.fail('bahasa-core.js tidak boleh hanya mengandalkan DOMContentLoaded saat readyState=complete'); },
      getElementById(id) {
        if (id === 'pilihMataUang') return mockMataUang;
        if (id === 'pilihBahasa') return mockPilihBahasa;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '[data-i18n]') translatedAfterLateLoad = true;
        return [];
      },
    },
  };
  coreCtx.window = coreCtx;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), coreCtx, { filename: 'bahasa-core.js' });
  await coreCtx.kmBahasaReady;
  await new Promise((r) => setImmediate(r));
  mataUangRendered = mockMataUang.innerHTML.includes('Simpan Mata Wang Kedai');
  pilihBahasaRendered = mockPilihBahasa.innerHTML.includes('Melayu');
  assert.equal(mataUangRendered, true, 'renderPilihMataUang harus langsung jalan saat readyState=complete');
  assert.equal(pilihBahasaRendered, true, 'renderPilihBahasa harus langsung jalan saat readyState=complete');
  assert.equal(translatedAfterLateLoad, true, 'terapkanTerjemahanOtomatis harus langsung jalan saat readyState=complete');
});

test('Audit 2: kunjungan pertama kasir.html saat offline (fallback CORE lang-ms, banner gagal penuh, & prefetch masuk.html)', async () => {
  // 2a) bahasa_hp='id' belum di-cache, offline, lang-ms.js tersedia dari CORE -> tidak macet, tidak kunci mentah, tampil pesan fallback
  {
    const { store, localStorage } = makeMockLocalStorage({ bahasa_hp: 'id' });
    const events = [];
    const appendedToBody = [];
    const head = {
      appendChild(el) {
        const fname = el.src.split('?')[0];
        events.push(`try:${fname}`);
        setTimeout(() => {
          if (fname === 'lang-id.js') {
            if (typeof el.onerror === 'function') el.onerror();
            return;
          }
          if (fname === 'lang-ms.js') {
            vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'lang-ms.js'), 'utf8'), ctx, { filename: 'lang-ms.js' });
            if (typeof el.onload === 'function') el.onload();
            return;
          }
          events.push(`role:${fname}`);
          if (typeof el.onload === 'function') el.onload();
        }, 2);
      },
    };
    const makeEl = (tag) => ({
      tagName: tag,
      id: '',
      textContent: '',
      style: {},
      attrs: {},
      parentNode: null,
      children: [],
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); c.parentNode = this; },
      addEventListener() {},
    });
    const ctx = {
      window: null,
      localStorage,
      navigator: { onLine: false },
      location: { reload() {} },
      console,
      setTimeout,
      clearTimeout,
      document: {
        readyState: 'complete',
        documentElement: { lang: 'ms' },
        head,
        body: { appendChild(el) { appendedToBody.push(el); el.parentNode = this; } },
        createElement: makeEl,
        addEventListener() {},
        getElementById() { return null; },
        querySelectorAll() { return []; },
      },
    };
    ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), ctx, { filename: 'bahasa-core.js' });
    let initRan = false;
    await ctx.kmMuatSetelahBahasa(['kasir.js?v=13.3'], () => { initRan = true; });
    assert.equal(initRan, true, 'kasir.html init tetap jalan');
    assert.ok(events.includes('try:lang-id.js'), 'Mencoba memuat lang-id.js dahulu');
    assert.ok(events.includes('try:lang-ms.js'), 'Jatuh ke cadangan CORE lang-ms.js');
    assert.ok(events.includes('role:kasir.js'), 'kasir.js tetap dimuat setelah fallback');
    assert.equal(ctx.T('kasir'), 'Juruwang', 'T() harus mengembalikan terjemahan ms, bukan kunci mentah');
    assert.equal(store.get('bahasa_hp'), 'id', 'Fallback offline tidak boleh mengubah localStorage bahasa_hp');
    assert.equal(ctx.getBahasa(), 'id', 'getBahasa() harus tetap mengembalikan id');
    assert.ok(appendedToBody.some((el) => el.id === 'kmBahasaFallbackToast' && el.attrs.role === 'status'), 'Harus menampilkan pesan sementara Bahasa Melayu');
  }

  // 2b) Kasus ekstrem: lang-id.js DAN lang-ms.js sama-sama gagal offline -> tidak macet, muncul banner gagal dengan tombol Coba Lagi
  {
    const { localStorage } = makeMockLocalStorage({ bahasa_hp: 'id' });
    const appendedToBody = [];
    const head = {
      appendChild(el) {
        setTimeout(() => {
          if (el.src.startsWith('lang-') && typeof el.onerror === 'function') {
            el.onerror();
          } else if (typeof el.onload === 'function') {
            el.onload();
          }
        }, 2);
      },
    };
    const makeEl = (tag) => ({
      tagName: tag,
      id: '',
      textContent: '',
      style: {},
      attrs: {},
      parentNode: null,
      children: [],
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); c.parentNode = this; },
      addEventListener() {},
    });
    const ctx = {
      window: null,
      localStorage,
      navigator: { onLine: false },
      location: { reload() {} },
      console,
      setTimeout,
      clearTimeout,
      document: {
        readyState: 'complete',
        documentElement: { lang: 'ms' },
        head,
        body: { appendChild(el) { appendedToBody.push(el); el.parentNode = this; } },
        createElement: makeEl,
        addEventListener() {},
        getElementById() { return null; },
        querySelectorAll() { return []; },
      },
    };
    ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), ctx, { filename: 'bahasa-core.js' });
    const res = await ctx.kmBahasaReady;
    assert.equal(res.ok, false);
    assert.equal(ctx.__kmBahasaLoadFailed, true, 'Penanda gagal muat bahasa harus aktif');
    const banner = appendedToBody.find((el) => el.id === 'kmBahasaGagalBanner' && el.attrs.role === 'alert');
    assert.ok(banner, 'Banner gagal muat bahasa ramah harus tampil');
    assert.ok(banner.children.some((c) => c.tagName === 'span' && /offline|luar talian/i.test(c.textContent)), 'Banner harus menjelaskan gagal muat saat offline');
    assert.ok(banner.children.some((c) => c.tagName === 'button' && /Coba Lagi|Cuba Lagi|Retry/.test(c.textContent)), 'Banner harus punya tombol Coba Lagi');
  }

  // 2c) masuk.html memicu prefetch lang-*.js sekali saat dimuat (bawaan ms), tidak dobel, dan hanya saat online
  {
    const masukHtml = fs.readFileSync(path.join(ROOT, 'masuk.html'), 'utf8');
    const fnMatch = masukHtml.match(/var _prefetchedBahasaMasuk = \{\};\s*function prefetchBahasaMasuk\([\s\S]*?\n\}/);
    assert.ok(fnMatch, 'masuk.html harus memiliki _prefetchedBahasaMasuk dan helper prefetchBahasaMasuk');
    assert.ok(/prefetchBahasaMasuk\(localStorage\.getItem\('bahasa_hp'\)\s*\|\|\s*'ms'\);/.test(masukHtml), 'masuk.html harus memanggil prefetchBahasaMasuk saat halaman dimuat');

    const fetched = [];
    const onlineCtx = {
      navigator: { onLine: true },
      fetch: async (url) => { fetched.push(url); return { ok: true }; },
    };
    vm.runInNewContext(fnMatch[0], onlineCtx);
    onlineCtx.prefetchBahasaMasuk('id');
    onlineCtx.prefetchBahasaMasuk('id');
    onlineCtx.prefetchBahasaMasuk('en');
    onlineCtx.prefetchBahasaMasuk('id');
    onlineCtx.prefetchBahasaMasuk('jp');
    onlineCtx.prefetchBahasaMasuk('ms');
    assert.deepEqual(
      fetched,
      ['lang-id.js?v=13.7', 'lang-en.js?v=13.7', 'lang-ms.js?v=13.7'],
      'masuk.html tidak boleh prefetch bahasa yang sama dua kali dalam satu kunjungan dan fallback tidak dikenal ke ms',
    );

    const offlineFetched = [];
    const offlineCtx = {
      navigator: { onLine: false },
      fetch: async (url) => { offlineFetched.push(url); return { ok: true }; },
    };
    vm.runInNewContext(fnMatch[0], offlineCtx);
    offlineCtx.prefetchBahasaMasuk('en');
    assert.deepEqual(offlineFetched, [], 'masuk.html tidak boleh prefetch saat offline');
    offlineCtx.navigator.onLine = true;
    offlineCtx.prefetchBahasaMasuk('en');
    assert.deepEqual(offlineFetched, ['lang-en.js?v=13.7'], 'Saat kembali online, bahasa yang gagal dilewati saat offline masih boleh di-prefetch sekali');

    // Simulasi boot awal penuh masuk.html (pilihPeran + tukarBahasaMasuk + prefetchBahasaMasuk): hanya 1 fetch
    const scriptMatch = masukHtml.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
    assert.ok(scriptMatch, 'Script inline masuk.html harus ditemukan');
    const runMasukBoot = (initStorage) => {
      const bootFetched = [];
      const elMap = new Map();
      const getEl = (id) => {
        if (!elMap.has(id)) elMap.set(id, { textContent: '', placeholder: '', className: '', value: '', style: {} });
        return elMap.get(id);
      };
      const { localStorage } = makeMockLocalStorage(initStorage);
      const bootCtx = {
        localStorage,
        navigator: { onLine: true },
        fetch: async (url) => { bootFetched.push(url); return { ok: true }; },
        document: { getElementById: getEl },
        window: null,
        Promise,
      };
      bootCtx.window = bootCtx;
      vm.runInNewContext(scriptMatch[1], bootCtx, { filename: 'masuk.html.inline.js' });
      return bootFetched;
    };
    assert.deepEqual(runMasukBoot({}), ['lang-ms.js?v=13.7'], 'Boot masuk.html dengan localStorage kosong harus prefetch lang-ms.js sekali');
    assert.deepEqual(runMasukBoot({ bahasa_hp: 'id' }), ['lang-id.js?v=13.7'], 'Boot masuk.html dengan bahasa_hp=id harus prefetch lang-id.js sekali');
  }
});

test('Audit 3: versi ?v= bahasa-core.js dan lang-*.js konsisten di loader, CORE sw.js, semua HTML, dan masuk.html', () => {
  function assertVersiBahasaKonsisten({ coreSrc, swSrc, pageHtmlMap, allHtmlMap = {}, masukSrc }) {
    const loaderMatch = coreSrc.match(/var\s+LANG_VERSION\s*=\s*'([^']+)'/);
    assert.ok(loaderMatch, 'LANG_VERSION harus didefinisikan di bahasa-core.js');
    const expectedVer = loaderMatch[1];

    const coreMatch = swSrc.match(/const CORE = \[([\s\S]*?)\];/);
    assert.ok(coreMatch, 'CORE harus ada di sw.js');
    const coreAssets = Array.from(coreMatch[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
    const swCoreVer = coreAssets.find((a) => a.startsWith('bahasa-core.js'));
    assert.equal(swCoreVer, `bahasa-core.js?v=${expectedVer}`, `Versi bahasa-core.js di sw.js CORE harus ${expectedVer}`);
    const swLangEntries = coreAssets.filter((a) => /^lang-(?:ms|id|en)\.js/.test(a));
    assert.ok(swLangEntries.length >= 1, 'Minimal lang-ms.js harus ada di CORE sw.js');
    for (const entry of swLangEntries) {
      const m = entry.match(/^(lang-(?:ms|id|en)\.js)\?v=([^&'"]+)$/);
      assert.ok(m, `Entri CORE ${entry} wajib memakai query ?v=`);
      assert.equal(m[2], expectedVer, `Versi ${m[1]} di sw.js CORE harus ${expectedVer}, aktual ${m[2]}`);
    }

    for (const [page, html] of Object.entries(pageHtmlMap)) {
      const refs = Array.from(html.matchAll(/src="(bahasa-core\.js[^"]*)"/g)).map((m) => m[1]);
      assert.ok(refs.length >= 1, `${page} wajib memuat bahasa-core.js`);
      for (const ref of refs) {
        assert.equal(ref, `bahasa-core.js?v=${expectedVer}`, `${page} merujuk ${ref}, seharusnya bahasa-core.js?v=${expectedVer}`);
      }
      for (const lm of html.matchAll(/(lang-(?:ms|id|en)\.js(?:\?v=[^'"\s>]+)?)/g)) {
        assert.equal(lm[1].split('?v=')[1], expectedVer, `${page} merujuk versi lang tidak cocok: ${lm[1]}`);
      }
    }

    // Pastikan seluruh file HTML lain di root (bila suatu saat memuat bahasa-core.js / lang-*.js) juga konsisten
    for (const [page, html] of Object.entries(allHtmlMap)) {
      if (Object.prototype.hasOwnProperty.call(pageHtmlMap, page)) continue;
      for (const bm of html.matchAll(/src="(bahasa-core\.js[^"]*)"/g)) {
        assert.equal(bm[1], `bahasa-core.js?v=${expectedVer}`, `${page} merujuk ${bm[1]}, seharusnya bahasa-core.js?v=${expectedVer}`);
      }
      for (const lm of html.matchAll(/(lang-(?:ms|id|en)\.js(?:\?v=[^'"\s>]+)?)/g)) {
        assert.equal(lm[1].split('?v=')[1], expectedVer, `${page} merujuk versi lang tidak cocok: ${lm[1]}`);
      }
    }

    const masukLangRefs = Array.from(masukSrc.matchAll(/fetch\('lang-'\s*\+\s*[a-zA-Z0-9_]+\s*\+\s*'\.js\?v=([^']+)'/g)).map((m) => m[1]);
    assert.ok(masukLangRefs.length >= 1, 'masuk.html harus memiliki URL prefetch lang-*.js?v=...');
    for (const v of masukLangRefs) {
      assert.equal(v, expectedVer, `Versi prefetch di masuk.html harus ${expectedVer}, aktual ${v}`);
    }
    return expectedVer;
  }

  const coreSrc = fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const masukSrc = fs.readFileSync(path.join(ROOT, 'masuk.html'), 'utf8');
  const pageHtmlMap = Object.fromEntries(SEVEN_PAGES.map((p) => [p, fs.readFileSync(path.join(ROOT, p), 'utf8')]));
  const allHtmlFiles = fs.readdirSync(ROOT).filter((f) => /\.html$/i.test(f));
  const allHtmlMap = Object.fromEntries(allHtmlFiles.map((p) => [p, fs.readFileSync(path.join(ROOT, p), 'utf8')]));

  assert.equal(assertVersiBahasaKonsisten({ coreSrc, swSrc, pageHtmlMap, allHtmlMap, masukSrc }), '13.7');

  // Bukti negatif: ketidakcocokan versi di satu tempat wajib membuat tes gagal
  assert.throws(() => assertVersiBahasaKonsisten({
    coreSrc,
    swSrc: swSrc.replace('lang-ms.js?v=13.7', 'lang-ms.js?v=13.0'),
    pageHtmlMap,
    allHtmlMap,
    masukSrc,
  }));
  assert.throws(() => assertVersiBahasaKonsisten({
    coreSrc,
    swSrc,
    pageHtmlMap: { ...pageHtmlMap, 'kasir.html': pageHtmlMap['kasir.html'].replace('bahasa-core.js?v=13.7', 'bahasa-core.js?v=13.0') },
    allHtmlMap,
    masukSrc,
  }));
  assert.throws(() => assertVersiBahasaKonsisten({
    coreSrc,
    swSrc,
    pageHtmlMap,
    allHtmlMap,
    masukSrc: masukSrc.replace("'.js?v=13.7'", "'.js?v=13.0'"),
  }));
  assert.throws(() => assertVersiBahasaKonsisten({
    coreSrc,
    swSrc,
    pageHtmlMap,
    allHtmlMap: { ...allHtmlMap, 'index.html': '<script src="bahasa-core.js?v=13.0"></script>' },
    masukSrc,
  }));
});

test('tidak ada alert literal mentah di kasir.js, pelayan.js, dapur.js, dan menu.html', () => {
  const targets = ['kasir.js', 'pelayan.js', 'dapur.js', 'menu.html'];
  const bad = [];
  for (const file of targets) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (/\balert\(\s*['"`]/.test(line)) {
        bad.push(`${file}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(bad, [], `Masih ada alert literal mentah:\n${bad.join('\n')}`);
});
