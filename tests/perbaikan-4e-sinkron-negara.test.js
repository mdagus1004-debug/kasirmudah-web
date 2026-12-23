const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const BAHASA_CORE = fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8');
const LICENSE_JS = fs.readFileSync(path.join(ROOT, 'license.js'), 'utf8');
const LANG_MS = fs.readFileSync(path.join(ROOT, 'lang-ms.js'), 'utf8');
const LANG_ID = fs.readFileSync(path.join(ROOT, 'lang-id.js'), 'utf8');
const LANG_EN = fs.readFileSync(path.join(ROOT, 'lang-en.js'), 'utf8');

function readFile(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) { return makeStmt(sql, args); },
      async all() {
        const stmt = sqlite.prepare(sql);
        return { success: true, results: stmt.all(...params), meta: { changes: 0 } };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        if (!row) return null;
        return colName !== undefined ? row[colName] : row;
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return {
          success: true,
          results: [],
          meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
        };
      },
    };
  }
  return {
    prepare(sql) { return makeStmt(sql, []); },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA')) out.push(await s.all());
          else out.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) { sqlite.exec(sql); return { success: true }; },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') { try { return JSON.parse(val); } catch (_) { return null; } }
      return val;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) { if (!prefix || k.startsWith(prefix)) keys.push({ name: k }); }
      return { keys };
    },
  };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFile('schema.sql'));
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password-4e',
      APP_SECRET: 'test-app-secret-4e',
      ALLOWED_ORIGINS: 'https://test.local',
    },
  };
}

async function reqJson(worker, env, method, urlPath, { body, token, ip } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  if (ip) headers['cf-connecting-ip'] = ip;
  const res = await worker.fetch(
    new Request('https://test.local' + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} },
  );
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data, text };
}

let otpSeq = 1;
async function mintVerifiedOtp(env, email) {
  const tok = 'otp_tok_4e_' + (otpSeq++);
  await env.ADMIN_KV.put(
    'otp_verified:' + tok,
    JSON.stringify({ email: String(email).trim().toLowerCase(), expiresAt: Date.now() + 600000 }),
  );
  return { email: String(email).trim().toLowerCase(), otpToken: tok };
}

function makeMockLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    store,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(String(k), String(v)); },
      removeItem: (k) => { store.delete(String(k)); },
    },
  };
}

function extractBalancedFunction(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error('Fungsi tidak ditemukan: ' + marker);
  let idx = src.indexOf('{', start);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (; idx < src.length; idx++) {
    const ch = src[idx];
    const next = src[idx + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; idx++; }
      continue;
    }
    if (!inSingle && !inDouble && !inTemplate) {
      if (ch === '/' && next === '/') { inLineComment = true; idx++; continue; }
      if (ch === '/' && next === '*') { inBlockComment = true; idx++; continue; }
    }
    if (inSingle) {
      if (ch === '\\') { idx++; continue; }
      if (ch === '\'') inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') { idx++; continue; }
      if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === '\\') { idx++; continue; }
      if (ch === '`') inTemplate = false;
      continue;
    }
    if (ch === '\'') { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '`') { inTemplate = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, idx + 1);
    }
  }
  throw new Error('Kurung fungsi tidak seimbang: ' + marker);
}

function makeBrowserCtx({ localStorage, kode = '', fetchImpl = null, preloadLangs = true } = {}) {
  let reloads = 0;
  const elMap = new Map();
  const makeEl = () => ({
    textContent: '',
    innerText: '',
    innerHTML: '',
    value: '',
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    setAttribute() {},
    getAttribute() { return ''; },
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  });
  const ctx = {
    console,
    Date,
    Intl,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Promise,
    Error,
    RegExp,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URLSearchParams,
    localStorage,
    navigator: { onLine: true, language: 'ms-MY' },
    location: {
      search: kode ? `?k=${encodeURIComponent(kode)}` : '',
      pathname: '/kasir.html',
      href: 'https://test.local/kasir.html',
      reload() { reloads++; },
    },
    document: {
      readyState: 'complete',
      documentElement: { lang: 'ms', setAttribute() {} },
      head: { appendChild(el) { if (el && el.onload) el.onload(); } },
      body: { appendChild() {} },
      getElementById(id) {
        if (!elMap.has(id)) elMap.set(id, makeEl());
        return elMap.get(id);
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      createElement() { return makeEl(); },
    },
    fetch: fetchImpl || (async () => ({ ok: false, status: 404, json: async () => ({ ok: false }) })),
    getKodeWarung: () => kode || localStorage.getItem('km_kode_warung') || '',
    KM_PAGE_ROLE: 'kasir',
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  const vmCtx = vm.createContext(ctx);
  vm.runInContext(LICENSE_JS, vmCtx, { filename: 'license.js' });
  if (preloadLangs) {
    vm.runInContext(BAHASA_CORE, vmCtx, { filename: 'bahasa-core.js' });
    vm.runInContext(LANG_MS, vmCtx, { filename: 'lang-ms.js' });
    vm.runInContext(LANG_ID, vmCtx, { filename: 'lang-id.js' });
    vm.runInContext(LANG_EN, vmCtx, { filename: 'lang-en.js' });
  } else {
    vm.runInContext(BAHASA_CORE, vmCtx, { filename: 'bahasa-core.js' });
  }
  return { ctx, vmCtx, getReloads: () => reloads, getEl: (id) => ctx.document.getElementById(id) };
}

let passed = 0;
let failed = 0;
async function runTest(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS:', name);
  } catch (err) {
    failed++;
    console.error('FAIL:', name);
    console.error(err);
  }
}

(async () => {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const { hashPin } = await import(pathToFileURL(path.join(ROOT, 'worker/auth.mjs')).href);

  // TES 1: Payload login-pin (bos, kasir, pelayan, dapur) & create-by-otp berisi keempat settings inti
  await runTest('4E.1: Payload login semua peran (bos/kasir/pelayan/dapur) dan OTP memuat 4 settings inti', async () => {
    const { env } = createEnv();
    const email = 'pemilik4e@test.local';
    const otp1 = await mintVerifiedOtp(env, email);
    const created = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: {
        email,
        namaWarung: 'Warung Nusantara 4E',
        pinBos: '1234',
        negara: 'ID',
        otpSession: otp1,
        peranTujuan: 'bos',
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.ok, true);
    const kode = created.data.warung.kode_warung;
    assert.ok(kode);

    const assertCoreSettings = (s, label) => {
      assert.ok(s && typeof s === 'object', `${label}: settings harus ada`);
      assert.equal(s.negara && s.negara.negara, 'ID', `${label}: negara harus ID`);
      assert.equal(s.mata_uang && s.mata_uang.simbol, 'Rp', `${label}: mata_uang.simbol harus Rp`);
      assert.equal(s.mata_uang && s.mata_uang.sen, '0', `${label}: mata_uang.sen harus 0`);
      assert.equal(s.tz && s.tz.tz, 'Asia/Jakarta', `${label}: tz harus Asia/Jakarta`);
      assert.ok(s.pajak && typeof s.pajak === 'object', `${label}: pajak harus object`);
      assert.equal(s.pajak.mode, 'id', `${label}: pajak.mode harus id`);
    };

    assertCoreSettings(created.data.settings, 'create-by-otp baru');

    // Login ulang lewat OTP (pengguna lama)
    const otp2 = await mintVerifiedOtp(env, email);
    const otpLogin = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email, otpSession: otp2, peranTujuan: 'bos' },
    });
    assert.equal(otpLogin.status, 200);
    assert.equal(otpLogin.data.sudahAda, true);
    assertCoreSettings(otpLogin.data.settings, 'create-by-otp login lama');

    // Tambah staf kasir, pelayan, dapur
    const now = new Date().toISOString();
    const stafRows = [
      ['st_4e_k', 'Kasir 4E', 'Kasir', await hashPin('2222'), ''],
      ['st_4e_p', 'Pelayan 4E', 'Pelayan', await hashPin('3333'), ''],
      ['st_4e_d', 'Dapur 4E', 'Dapur', await hashPin('4444'), 'Dapur Utama'],
    ];
    for (const [id, nama, peran, pin, dapur] of stafRows) {
      await env.DB.prepare(
        'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, kode, nama, peran, pin, dapur, now, now).run();
    }

    for (const [peran, pin, ip] of [
      ['bos', '1234', '10.40.0.1'],
      ['kasir', '2222', '10.40.0.2'],
      ['pelayan', '3333', '10.40.0.3'],
      ['dapur', '4444', '10.40.0.4'],
    ]) {
      const r = await reqJson(worker, env, 'POST', '/api/auth/login-pin', {
        body: { kode_warung: kode, peran, pin },
        ip,
      });
      assert.equal(r.status, 200, `login-pin ${peran} harus 200`);
      assert.equal(r.data.ok, true);
      assertCoreSettings(r.data.settings, `login-pin ${peran}`);
    }
  });

  // TES 2: Simulasi live update negara MY -> ID di perangkat kasir terbuka
  await runTest('4E.2: Live update setting_changed MY -> ID memperbarui localStorage & UANG() ke format titik tanpa reload', async () => {
    const kode = 'KM-LIVE-4E';
    const { store, localStorage } = makeMockLocalStorage({
      km_kode_warung: kode,
      [`km_token_kasir_${kode}`]: 'tok-kasir-4e',
      [`negara_${kode}`]: JSON.stringify({ negara: 'MY', kode_hp: '+60' }),
      [`mata_uang_simbol_${kode}`]: 'RM',
      [`mata_uang_sen_${kode}`]: '2',
      mata_uang_simbol: 'RM',
      mata_uang_sen: '2',
      [`km_tz_${kode}`]: 'Asia/Kuala_Lumpur',
      km_tz_warung: 'Asia/Kuala_Lumpur',
      [`km_pajak_${kode}`]: JSON.stringify({ mode: 'ms', pajakPersen: 6, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' }),
      km_pajak: JSON.stringify({ mode: 'ms', pajakPersen: 6, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' }),
      bahasa_hp: 'ms',
    });

    const serverState = {
      negara: { ok: true, negara: 'MY', kode_hp: '+60' },
      mata_uang: { simbol: 'RM', sen: '2' },
      tz: { tz: 'Asia/Kuala_Lumpur' },
      pajak: { mode: 'ms', pajakPersen: 6, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' },
    };

    const { ctx, vmCtx, getReloads } = makeBrowserCtx({
      localStorage,
      kode,
      fetchImpl: async (url, opts) => {
        const body = opts && opts.body ? JSON.parse(opts.body) : {};
        if (url === '/api/negara/get') {
          return { ok: true, json: async () => serverState.negara };
        }
        if (url === '/api/setting/get') {
          return { ok: true, json: async () => ({ ok: true, data: serverState[body.keyPrefix] ?? null }) };
        }
        return { ok: false, json: async () => ({ ok: false }) };
      },
    });
    await ctx.kmBahasaReady;

    // Pasang tampilKasir asli dari kasir.html (inline fallback window.UANG)
    const kasirHtml = readFile('kasir.html');
    const tampilKasirCode = extractBalancedFunction(kasirHtml, 'function tampilKasir(');
    vm.runInContext(tampilKasirCode + '\nwindow.tampilKasir = tampilKasir;', vmCtx, { filename: 'kasir.html.tampil.js' });
    ctx.tampilKasir();
    assert.equal(ctx.UANG(1500000), 'RM 1,500,000.00');
    assert.equal(ctx.localeNegaraWarung(kode), 'en-MY');

    // Pasang handlerKasir + syncPengaturanLiveKasir asli dari kasir.js
    const kasirJs = readFile('kasir.js');
    const handlerCode = extractBalancedFunction(kasirJs, 'function handlerKasir(');
    const syncCode = extractBalancedFunction(kasirJs, 'function syncPengaturanLiveKasir(');
    let renderCalls = 0;
    const renderSnapshots = [];
    const renderSpy = () => {
      renderCalls++;
      renderSnapshots.push(ctx.UANG(1500000));
    };

    Object.assign(ctx, {
      KODE: kode,
      db: { orders: [], menus: [], tableGroups: [] },
      loadAll: () => {},
      muatPengaturanKasir: async () => {},
      renderKasir: renderSpy,
      snapshotAtKasir: 0,
      versiMenuLokal: 1,
      _dirtyOrderRenderKasir: false,
      terjemahKasir: () => {},
    });
    vm.runInContext(
      `let _syncSettingKasirPromise = null;\n${handlerCode}\n${syncCode}\nwindow.__getSyncPromise = () => _syncSettingKasirPromise;`,
      vmCtx,
      { filename: 'kasir.js.live4e.js' },
    );

    // Server berubah ke ID + preset
    serverState.negara = { ok: true, negara: 'ID', kode_hp: '+62' };
    serverState.mata_uang = { simbol: 'Rp', sen: '0' };
    serverState.tz = { tz: 'Asia/Jakarta' };
    serverState.pajak = { mode: 'id', pajakPersen: 10, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' };

    ctx.handlerKasir({ type: 'setting_changed', data: { keyPrefix: 'negara' } }, () => {}, { isLast: true }, renderSpy);
    await ctx.__getSyncPromise();

    assert.equal(JSON.parse(store.get(`negara_${kode}`)).negara, 'ID');
    assert.equal(store.get(`mata_uang_simbol_${kode}`), 'Rp');
    assert.equal(store.get(`mata_uang_sen_${kode}`), '0');
    assert.equal(store.get(`km_tz_${kode}`), 'Asia/Jakarta');
    assert.equal(JSON.parse(store.get(`km_pajak_${kode}`)).mode, 'id');
    assert.equal(JSON.parse(store.get(`km_pajak_${kode}`)).pajakPersen, 10);

    assert.equal(ctx.localeNegaraWarung(kode), 'id-ID');
    assert.equal(ctx.UANG(1500000), 'Rp 1.500.000');
    assert.equal(renderCalls, 1);
    assert.deepEqual(renderSnapshots, ['Rp 1.500.000']);
    assert.equal(getReloads(), 0);
  });

  // TES 3: Bahasa manual 'en' tidak tertimpa saat sync negara ke ID, namun negara_<kode> tetap terbarui & locale tanggal menjadi en-ID
  await runTest('4E.3: Bahasa manual en tetap en setelah sync negara ke ID sementara negara_<kode> terbarui ke ID', async () => {
    const kode = 'KM-MAN-4E';
    const { store, localStorage } = makeMockLocalStorage({
      km_kode_warung: kode,
      [`km_token_kasir_${kode}`]: 'tok-man-4e',
      [`negara_${kode}`]: JSON.stringify({ negara: 'MY' }),
      [`mata_uang_simbol_${kode}`]: 'RM',
      [`mata_uang_sen_${kode}`]: '2',
      bahasa_hp: 'en',
      bahasa_manual: '1',
    });

    const { ctx, vmCtx } = makeBrowserCtx({
      localStorage,
      kode,
      fetchImpl: async (url, opts) => {
        const body = opts && opts.body ? JSON.parse(opts.body) : {};
        if (url === '/api/negara/get') return { ok: true, json: async () => ({ ok: true, negara: 'ID', kode_hp: '+62' }) };
        if (url === '/api/setting/get') {
          const map = {
            mata_uang: { simbol: 'Rp', sen: '0' },
            tz: { tz: 'Asia/Jakarta' },
            pajak: { mode: 'id', pajakPersen: 10, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' },
          };
          return { ok: true, json: async () => ({ ok: true, data: map[body.keyPrefix] ?? null }) };
        }
        return { ok: false, json: async () => ({ ok: false }) };
      },
    });
    await ctx.kmBahasaReady;

    const kasirJs = readFile('kasir.js');
    const syncCode = extractBalancedFunction(kasirJs, 'function syncPengaturanLiveKasir(');
    Object.assign(ctx, { KODE: kode, tampilKasir: () => {}, terjemahKasir: () => {} });
    vm.runInContext(
      `let _syncSettingKasirPromise = null;\n${syncCode}`,
      vmCtx,
      { filename: 'kasir.js.manual4e.js' },
    );

    await ctx.syncPengaturanLiveKasir(() => {});

    assert.equal(store.get('bahasa_hp'), 'en', 'bahasa_hp manual en tidak boleh berubah');
    assert.equal(store.get('bahasa_manual'), '1', 'flag bahasa_manual harus tetap 1');
    assert.equal(ctx.getBahasa(), 'en');
    assert.equal(JSON.parse(store.get(`negara_${kode}`)).negara, 'ID', 'negara_<kode> tetap harus diperbarui walau bahasa manual');
    assert.equal(ctx.localeNegaraWarung(kode), 'id-ID');
    assert.equal(ctx.getLocaleTanggalBahasa(), 'en-ID', 'locale tanggal harus gabungan bahasa UI en + negara warung ID');
  });

  // TES 4: Login kasir baru untuk warung ID langsung punya localeNegaraWarung() === 'id-ID' tanpa menunggu sync lanjutan
  await runTest('4E.4: Perangkat kasir baru login warung ID langsung memakai id-ID dan Rp 1.500.000 sejak layar pertama', async () => {
    const { env } = createEnv();
    const email = 'loginbaru4e@test.local';
    const otp = await mintVerifiedOtp(env, email);
    const created = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email, namaWarung: 'Warung Baru ID', pinBos: '1111', negara: 'ID', otpSession: otp, peranTujuan: 'bos' },
    });
    const kode = created.data.warung.kode_warung;
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind('st_baru_4e', kode, 'Kasir Baru', 'Kasir', await hashPin('5555'), '', now, now).run();

    const loginRes = await reqJson(worker, env, 'POST', '/api/auth/login-pin', {
      body: { kode_warung: kode, peran: 'kasir', pin: '5555' },
      ip: '10.40.1.1',
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.ok, true);

    // Simulasikan perangkat benar-benar baru (localStorage kosong!)
    const { store, localStorage } = makeMockLocalStorage({});
    let followUpFetchCount = 0;
    const { ctx, vmCtx } = makeBrowserCtx({
      localStorage,
      kode: '',
      fetchImpl: async () => {
        followUpFetchCount++;
        return { ok: false, json: async () => ({ ok: false }) };
      },
    });
    await ctx.kmBahasaReady;

    // Sama persis seperti masuk.html (masukPakaiPin)
    ctx.setKodeWarung(loginRes.data.kode_warung);
    ctx.terapkanCoreSettingsLokal(loginRes.data.kode_warung, loginRes.data.settings);

    assert.equal(followUpFetchCount, 0, 'tidak perlu menunggu fetch sync lanjutan');
    assert.equal(JSON.parse(store.get(`negara_${kode}`)).negara, 'ID');
    assert.equal(store.get(`mata_uang_simbol_${kode}`), 'Rp');
    assert.equal(store.get(`mata_uang_sen_${kode}`), '0');
    assert.equal(store.get(`km_tz_${kode}`), 'Asia/Jakarta');
    assert.equal(JSON.parse(store.get(`km_pajak_${kode}`)).mode, 'id');
    assert.equal(ctx.localeNegaraWarung(kode), 'id-ID');
    assert.equal(ctx.getLocaleTanggalBahasa(), 'ms-ID');
    assert.equal(ctx.UANG(1500000), 'Rp 1.500.000');

    // Pastikan fallback inline kasir.html juga langsung format ID
    const kasirHtml = readFile('kasir.html');
    const tampilKasirCode = extractBalancedFunction(kasirHtml, 'function tampilKasir(');
    vm.runInContext(tampilKasirCode + '\nwindow.tampilKasir = tampilKasir;', vmCtx, { filename: 'kasir.html.baru4e.js' });
    ctx.tampilKasir();
    assert.equal(ctx.UANG(1500000), 'Rp 1.500.000');
  });

  // TES 5: Semua 4 file peran memproses setting_changed untuk pajak & negara tanpa reload
  await runTest('4E.5: bos.js, kasir.js, pelayan.js, dapur.js semua menyinkronkan 4 settings inti pada setting_changed', async () => {
    for (const [file, fnName] of [
      ['bos.js', 'handlerBos'],
      ['kasir.js', 'handlerKasir'],
      ['pelayan.js', 'handlerPelayan'],
      ['dapur.js', 'handlerDapur'],
    ]) {
      const src = readFile(file);
      const handlerCode = extractBalancedFunction(src, `function ${fnName}(`);
      assert.match(handlerCode, /kp === 'pajak'/, `${file} ${fnName} wajib menangani keyPrefix 'pajak'`);
      assert.match(handlerCode, /kp === 'negara'/, `${file} ${fnName} wajib menangani keyPrefix 'negara'`);
      assert.match(handlerCode, /kp === 'mata_uang'/, `${file} ${fnName} wajib menangani keyPrefix 'mata_uang'`);
      assert.match(handlerCode, /kp === 'tz'/, `${file} ${fnName} wajib menangani keyPrefix 'tz'`);
      assert.match(src, /syncNegaraDariServer/, `${file} wajib memanggil syncNegaraDariServer`);
      assert.match(src, /syncPajakDariServer/, `${file} wajib memanggil syncPajakDariServer`);
    }
  });

  console.log(`\nRingkasan 4E: ${passed} lulus, ${failed} gagal`);
  if (failed > 0) process.exit(1);
})();
