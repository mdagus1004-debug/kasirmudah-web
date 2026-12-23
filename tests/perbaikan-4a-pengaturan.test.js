import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readFile(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeMockLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [String(k), String(v)]));
  const localStorage = {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
    clear: () => { store.clear(); },
  };
  return { store, localStorage };
}

function extractBalancedFunction(source, funcHeader) {
  const start = source.indexOf(funcHeader);
  assert.ok(start >= 0, `Fungsi "${funcHeader}" harus ditemukan`);
  const braceStart = source.indexOf('{', start);
  assert.ok(braceStart >= 0, `Blok pembuka "${funcHeader}" harus ditemukan`);
  let depth = 0;
  let inStr = '';
  let escape = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i++; }
      continue;
    }
    if (inStr) {
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === inStr) inStr = '';
      continue;
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; continue; }
    if (ch === '\'' || ch === '"' || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Blok fungsi "${funcHeader}" tidak tertutup`);
}

function loadBahasaCoreCtx({ localStorage, fetch, kode = 'KM-TEST-01', token = 'tok-test' }) {
  const coreSrc = readFile('bahasa-core.js');
  const langMsSrc = readFile('lang-ms.js');
  const langIdSrc = readFile('lang-id.js');
  const langEnSrc = readFile('lang-en.js');
  const langMap = {
    'lang-ms.js?v=13.1': langMsSrc,
    'lang-id.js?v=13.1': langIdSrc,
    'lang-en.js?v=13.1': langEnSrc,
  };
  let reloadCount = 0;
  const ctx = {
    localStorage,
    fetch,
    navigator: { onLine: true },
    location: { reload: () => { reloadCount++; }, href: '' },
    Promise,
    Date,
    Intl,
    JSON,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Boolean,
    Error,
    parseInt,
    parseFloat,
    isNaN,
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
    document: {
      readyState: 'complete',
      documentElement: { lang: 'ms', appendChild: () => {} },
      head: null,
      body: null,
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => ({
        tagName: String(tag || '').toUpperCase(),
        style: {},
        setAttribute: () => {},
        appendChild: () => {},
        addEventListener: () => {},
      }),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    window: null,
  };
  ctx.document.head = {
    appendChild: (el) => {
      const code = langMap[el.src];
      if (code) {
        vm.runInContext(code, vmCtx, { filename: el.src });
        if (typeof el.onload === 'function') el.onload();
      } else if (typeof el.onerror === 'function') {
        el.onerror();
      }
    },
  };
  ctx.window = ctx;
  ctx.getKodeWarung = () => kode;
  ctx.kmGetShopToken = () => token;
  const vmCtx = vm.createContext(ctx);
  vm.runInContext(coreSrc, vmCtx, { filename: 'bahasa-core.js' });
  return { ctx, vmCtx, getReloadCount: () => reloadCount };
}

test('4A.1: tukarBahasaMasuk di masuk.html menyetel bahasa_manual=1 saat dipilih pengguna, tidak saat boot/pilihPeran', async () => {
  const masukHtml = readFile('masuk.html');
  const scriptMatch = masukHtml.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(scriptMatch, 'Script inline masuk.html harus ditemukan');

  const { store, localStorage } = makeMockLocalStorage();
  const elMap = new Map();
  const getEl = (id) => {
    if (!elMap.has(id)) elMap.set(id, { textContent: '', placeholder: '', className: '', value: '', style: {} });
    return elMap.get(id);
  };
  const masukCtx = {
    localStorage,
    navigator: { onLine: true },
    fetch: async () => ({ ok: true }),
    document: { getElementById: getEl },
    window: null,
    Promise,
  };
  masukCtx.window = masukCtx;
  vm.runInNewContext(scriptMatch[1], masukCtx, { filename: 'masuk.html.inline.js' });

  // Boot awal tidak boleh mengunci bahasa_manual
  assert.equal(store.get('bahasa_hp'), 'ms');
  assert.equal(store.get('bahasa_manual'), undefined, 'Boot masuk.html tidak boleh menyetel bahasa_manual');

  // Ganti peran otomatis memanggil tukarBahasaMasuk(..., false) — tetap belum manual
  masukCtx.pilihPeran('kasir');
  assert.equal(store.get('bahasa_manual'), undefined, 'pilihPeran tidak boleh menyetel bahasa_manual');

  // Sebelum user memilih bahasa manual, syncBahasaDariNegara untuk warung ID boleh mengubah ke id
  {
    const { ctx: autoCore } = loadBahasaCoreCtx({
      localStorage,
      kode: 'KM-ID-01',
      fetch: async (url) => {
        if (url === '/api/negara/get') return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) };
        return { ok: false, json: async () => ({ ok: false }) };
      },
    });
    await autoCore.kmBahasaReady;
    const resAuto = await autoCore.syncBahasaDariNegara('KM-ID-01');
    assert.equal(resAuto.manual, false);
    assert.equal(resAuto.changed, true);
    assert.equal(store.get('bahasa_hp'), 'id');
  }

  // Pengguna memilih English secara eksplisit di masuk.html -> bahasa_manual = '1'
  masukCtx.tukarBahasaMasuk('en');
  assert.equal(store.get('bahasa_hp'), 'en');
  assert.equal(store.get('bahasa_manual'), '1');

  // syncBahasaDariNegara untuk warung ID TIDAK boleh menimpa pilihan English
  {
    const { ctx: manualCore } = loadBahasaCoreCtx({
      localStorage,
      kode: 'KM-ID-01',
      fetch: async (url) => {
        if (url === '/api/negara/get') return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) };
        return { ok: false, json: async () => ({ ok: false }) };
      },
    });
    await manualCore.kmBahasaReady;
    const resManual = await manualCore.syncBahasaDariNegara('KM-ID-01');
    assert.equal(resManual.manual, true);
    assert.equal(resManual.changed, false);
    assert.equal(store.get('bahasa_hp'), 'en');
    assert.equal(store.get('bahasa_manual'), '1');
    assert.equal(manualCore.getBahasa(), 'en');
  }
});

test('4A.1: tukarBahasaIndex di index.html menyetel bahasa_manual=1 saat dipilih pengguna, tidak saat boot', async () => {
  const indexHtml = readFile('index.html');
  const scriptMatch = indexHtml.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(scriptMatch, 'Script inline index.html harus ditemukan');

  const { store, localStorage } = makeMockLocalStorage();
  const elMap = new Map();
  const getEl = (id) => {
    if (!elMap.has(id)) elMap.set(id, { textContent: '', innerHTML: '', href: '', value: '' });
    return elMap.get(id);
  };
  const indexCtx = {
    localStorage,
    location: { search: '', href: '' },
    URLSearchParams,
    document: { getElementById: getEl },
    setTimeout: () => 0,
    window: null,
  };
  indexCtx.window = indexCtx;
  vm.runInNewContext(scriptMatch[1], indexCtx, { filename: 'index.html.inline.js' });

  // Boot awal tidak boleh mengunci bahasa_manual
  assert.equal(store.get('bahasa_hp'), 'ms');
  assert.equal(store.get('bahasa_manual'), undefined, 'Boot index.html tidak boleh menyetel bahasa_manual');

  // Pengguna memilih English secara eksplisit di index.html -> bahasa_manual = '1'
  indexCtx.tukarBahasaIndex('en');
  assert.equal(store.get('bahasa_hp'), 'en');
  assert.equal(store.get('bahasa_manual'), '1');

  // syncBahasaDariNegara untuk warung ID TIDAK boleh menimpa pilihan English
  const { ctx: core } = loadBahasaCoreCtx({
    localStorage,
    kode: 'KM-ID-02',
    fetch: async (url) => {
      if (url === '/api/negara/get') return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) };
      return { ok: false, json: async () => ({ ok: false }) };
    },
  });
  await core.kmBahasaReady;
  const res = await core.syncBahasaDariNegara('KM-ID-02');
  assert.equal(res.manual, true);
  assert.equal(res.changed, false);
  assert.equal(store.get('bahasa_hp'), 'en');
  assert.equal(store.get('bahasa_manual'), '1');
  assert.equal(core.getBahasa(), 'en');
});

for (const cfg of [
  { file: 'kasir.js', handlerName: 'handlerKasir', syncFnName: 'syncPengaturanLiveKasir', promiseVar: '_syncSettingKasirPromise', uiHooks: ['tampilKasir'] },
  { file: 'pelayan.js', handlerName: 'handlerPelayan', syncFnName: 'syncPengaturanLivePelayan', promiseVar: '_syncSettingPelayanPromise', uiHooks: ['tampilPelayan'] },
  { file: 'dapur.js', handlerName: 'handlerDapur', syncFnName: 'syncPengaturanLiveDapur', promiseVar: '_syncSettingDapurPromise', uiHooks: ['tampilDapur'] },
  { file: 'bos.js', handlerName: 'handlerBos', syncFnName: 'syncPengaturanLiveBos', promiseVar: '_syncSettingBosPromise', uiHooks: ['tampilMataUangBos', 'tampilTimezoneBos'] },
]) {
  test(`4A.2: ${cfg.file} menyinkronkan mata uang & zona waktu saat setting_changed tanpa reload, tanpa dobel, tanpa loop`, async () => {
    const src = readFile(cfg.file);
    const handlerCode = extractBalancedFunction(src, `function ${cfg.handlerName}(`);
    const syncCode = extractBalancedFunction(src, `function ${cfg.syncFnName}(`);
    const kode = 'KM-SYNC-01';
    const { store, localStorage } = makeMockLocalStorage({
      km_kode_warung: kode,
      [`mata_uang_simbol_${kode}`]: 'RM',
      [`mata_uang_sen_${kode}`]: '2',
      mata_uang_simbol: 'RM',
      mata_uang_sen: '2',
      [`km_tz_${kode}`]: 'Asia/Kuala_Lumpur',
      km_tz_warung: 'Asia/Kuala_Lumpur',
    });

    const serverState = {
      mata_uang: { simbol: 'RM', sen: '2' },
      tz: { tz: 'Asia/Kuala_Lumpur' },
    };
    const fetchLog = [];
    let releaseFirstWave;
    let holdRequests = true;

    const { ctx: core, vmCtx, getReloadCount } = loadBahasaCoreCtx({
      localStorage,
      kode,
      fetch: async (url, opts) => {
        const body = opts && opts.body ? JSON.parse(opts.body) : {};
        fetchLog.push({ url, keyPrefix: body.keyPrefix || '' });
        if (url === '/api/setting/set') {
          throw new Error('Tidak boleh memanggil /api/setting/set saat memproses setting_changed!');
        }
        if (holdRequests) {
          await new Promise((resolve) => {
            if (!releaseFirstWave) {
              const waiters = [];
              releaseFirstWave = () => { waiters.splice(0).forEach((fn) => fn()); };
              releaseFirstWave.waiters = waiters;
            }
            releaseFirstWave.waiters.push(resolve);
          });
        }
        if (url === '/api/setting/get') {
          return {
            ok: true,
            json: async () => ({ ok: true, data: serverState[body.keyPrefix] ?? null }),
          };
        }
        return { ok: false, json: async () => ({ ok: false }) };
      },
    });
    await core.kmBahasaReady;

    // Hubungkan fungsi timezone seperti license.js
    core.setTimezoneWarung = (tz, k) => {
      localStorage.setItem('km_tz_' + (k || kode), tz);
      localStorage.setItem('km_tz_warung', tz);
      return tz;
    };
    core.getTimezoneWarung = (k) => localStorage.getItem('km_tz_' + (k || kode)) || 'Asia/Jakarta';

    const uiCalls = [];
    for (const hook of cfg.uiHooks) {
      core[hook] = () => { uiCalls.push(hook); };
    }
    const doSyncCalls = [];
    let renderCalls = 0;
    const renderSpy = () => { renderCalls++; };

    Object.assign(core, {
      KODE: kode,
      db: { orders: [], menus: [], tableGroups: [] },
      loadAll: (_fn, sc) => { doSyncCalls.push(sc); },
      defaultRenderBos: renderSpy,
      renderKasir: renderSpy,
      renderPelayan: renderSpy,
      renderDapur: renderSpy,
      cekBeepPelayan: () => {},
      cekBeepDapur: () => {},
      renderCacheStatusBos: () => {},
      snapshotAtKasir: 0,
      snapshotAtPelayan: 0,
      snapshotAtBos: 0,
      versiMenuLokal: 1,
      versiMenuBos: 1,
      _dirtyOrderRenderKasir: false,
      _dirtyOrderRenderPelayan: false,
      _dirtyOrderRenderDapur: false,
      _dirtyOrderRenderBos: false,
      muatPengaturanKasir: async () => {},
    });

    vm.runInContext(
      `let ${cfg.promiseVar} = null;\n${handlerCode}\n${syncCode}\n`
      + `globalThis.__getSyncPromise = () => ${cfg.promiseVar};\n`,
      vmCtx,
      { filename: `${cfg.file}.setting_changed.js` },
    );

    // Server berubah ke Rupiah + Asia/Makassar (WITA)
    serverState.mata_uang = { simbol: 'Rp', sen: '0' };
    serverState.tz = { tz: 'Asia/Makassar' };

    // Simulasi burst event setting_changed (seperti dari /api/negara/set) + event tidak terkait
    core[cfg.handlerName]({ type: 'setting_changed', data: { keyPrefix: 'negara' } }, (sc) => doSyncCalls.push(sc), { isLast: true }, renderSpy);
    const inFlight = core.__getSyncPromise();
    assert.ok(inFlight, `${cfg.file} harus memulai ${cfg.syncFnName}`);
    core[cfg.handlerName]({ type: 'setting_changed', data: { keyPrefix: 'mata_uang' } }, (sc) => doSyncCalls.push(sc), { isLast: true }, renderSpy);
    core[cfg.handlerName]({ type: 'setting_changed', data: { keyPrefix: 'tz' } }, (sc) => doSyncCalls.push(sc), { isLast: true }, renderSpy);
    core[cfg.handlerName]({ type: 'setting_changed', data: { keyPrefix: 'pajak' } }, (sc) => doSyncCalls.push(sc), { isLast: true }, renderSpy);
    core[cfg.handlerName]({ type: 'setting_changed', data: { keyPrefix: 'shift_2026-12-22' } }, (sc) => doSyncCalls.push(sc), { isLast: true }, renderSpy);

    // Lepaskan request gelombang pertama
    await new Promise((r) => setImmediate(r));
    assert.ok(releaseFirstWave, 'Request sync pengaturan harus terkirim');
    releaseFirstWave();
    await inFlight;

    assert.equal(core.getMataUangSimbol(), 'Rp', `${cfg.file} mata uang lokal harus berubah menjadi Rp tanpa reload`);
    assert.equal(core.getMataUangSen(), '0', `${cfg.file} desimal sen harus berubah menjadi 0`);
    assert.equal(store.get(`mata_uang_simbol_${kode}`), 'Rp');
    assert.equal(core.getTimezoneWarung(kode), 'Asia/Makassar', `${cfg.file} zona waktu lokal harus berubah menjadi Asia/Makassar tanpa reload`);
    assert.equal(store.get(`km_tz_${kode}`), 'Asia/Makassar');
    assert.equal(getReloadCount(), 0, `${cfg.file} tidak boleh reload halaman`);

    assert.equal(fetchLog.filter((f) => f.url === '/api/setting/set').length, 0, `${cfg.file} tidak boleh menulis balik /api/setting/set`);
    assert.deepEqual(
      fetchLog.filter((f) => f.url === '/api/setting/get').map((f) => f.keyPrefix).sort(),
      ['mata_uang', 'pajak', 'tz'],
      `${cfg.file} burst setting_changed harus digabung menjadi 1 fetch mata_uang, 1 fetch pajak, dan 1 fetch tz (tanpa dobel)`,
    );
    for (const hook of cfg.uiHooks) {
      assert.equal(uiCalls.filter((x) => x === hook).length, 1, `${cfg.file} harus memanggil ${hook} setelah sync selesai`);
    }
    assert.equal(renderCalls, 1, `${cfg.file} harus memanggil render callback setelah sync selesai`);
    assert.equal(core.__getSyncPromise(), null, `${cfg.file} promise guard harus di-reset setelah selesai`);
    assert.ok(doSyncCalls.includes('all'), `${cfg.file} tetap menjalankan doSync('all') seperti sebelumnya`);

    // Pastikan perubahan berikutnya setelah selesai tetap disinkronkan
    holdRequests = false;
    fetchLog.length = 0;
    serverState.mata_uang = { simbol: 'S$', sen: '2' };
    serverState.tz = { tz: 'Asia/Singapore' };
    core[cfg.handlerName]({ type: 'setting_changed', data: { keyPrefix: 'tz' } }, (sc) => doSyncCalls.push(sc), { isLast: true }, renderSpy);
    await core.__getSyncPromise();
    assert.equal(core.getMataUangSimbol(), 'S$');
    assert.equal(core.getTimezoneWarung(kode), 'Asia/Singapore');
    assert.equal(fetchLog.filter((f) => f.url === '/api/setting/set').length, 0);
  });
}

test('4A.3: tampilkanStrukDapurSaluranKasir di kasir.js memakai zona waktu warung, bukan zona waktu proses/HP', () => {
  const kasirSrc = readFile('kasir.js');
  const fnCode = extractBalancedFunction(kasirSrc, 'function tampilkanStrukDapurSaluranKasir(');
  const fixedIso = '2026-12-22T20:15:00.000Z';
  const processTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const processFormatted = new Date(fixedIso).toLocaleString();

  // Pilih dua zona waktu berbeda agar pasti berbeda dari TZ proses mana pun (UTC / Asia/Tokyo / America/New_York / dll.)
  const candidateTzs = ['Asia/Jayapura', 'America/New_York'];
  const differentTzs = candidateTzs.filter((tz) => tz !== processTz);
  assert.ok(differentTzs.length >= 1, 'Harus ada zona waktu warung yang berbeda dari zona waktu proses tes');

  for (const shopTz of differentTzs) {
    const expected = new Date(fixedIso).toLocaleString('id-ID', { timeZone: shopTz });
    assert.notEqual(
      expected,
      processFormatted,
      `Sampel uji ${shopTz} harus menghasilkan format jam berbeda dari zona waktu proses (${processTz})`,
    );

    const els = {
      strukPrint: { innerText: '' },
      strukInfo: { innerText: '' },
      modalStruk: { style: {}, classList: { add: () => {} } },
    };
    const RealDate = Date;
    function FakeDate(...args) {
      if (args.length === 0) return new RealDate(fixedIso);
      return new RealDate(...args);
    }
    FakeDate.now = () => new RealDate(fixedIso).getTime();
    FakeDate.prototype = RealDate.prototype;

    const ctx = {
      Date: FakeDate,
      TT: (_k, fb) => fb,
      tzWarung: () => shopTz,
      strukTerakhir: '',
      document: { getElementById: (id) => els[id] || null },
      window: { getLocaleTanggalBahasa: () => 'id-ID' },
    };
    vm.runInNewContext(`${fnCode}\nwindow.run = tampilkanStrukDapurSaluranKasir;`, ctx, { filename: 'kasir.struk_saluran.js' });
    ctx.window.run({ nama: 'GrabFood' }, 'GF-101', [{ qty: 2, nama: 'Nasi Goreng' }]);

    const waktuLine = els.strukPrint.innerText.split('\n').find((line) => line.startsWith('Waktu: '));
    assert.ok(waktuLine, 'Baris Waktu harus ada di struk dapur saluran');
    assert.equal(waktuLine, `Waktu: ${expected}`, `Jam struk harus memakai TZ warung (${shopTz})`);
    assert.notEqual(waktuLine, `Waktu: ${processFormatted}`, `Jam struk tidak boleh memakai TZ proses/HP (${processTz})`);
  }
});
