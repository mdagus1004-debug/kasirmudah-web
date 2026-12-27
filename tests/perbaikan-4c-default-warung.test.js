const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function loadFile(rel) {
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
  sqlite.exec(loadFile('schema.sql'));
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password-4c',
      APP_SECRET: 'test-app-secret-4c',
      ALLOWED_ORIGINS: 'https://test.local',
    },
  };
}

async function reqJson(worker, env, method, urlPath, { body, token, adminToken } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  if (adminToken) headers['X-Admin-Token'] = adminToken;
  const res = await worker.fetch(
    new Request('https://test.local' + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} }
  );
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
  return { status: res.status, data, text };
}

let otpSeq = 1;
async function mintVerifiedOtp(env, email) {
  const tok = 'otp_tok_4c_' + (otpSeq++);
  await env.ADMIN_KV.put(
    'otp_verified:' + tok,
    JSON.stringify({ email: String(email).trim().toLowerCase(), expiresAt: Date.now() + 600000 })
  );
  return { otpToken: tok };
}

let tokSeq = 1;
async function loginBos(env, kode) {
  const tok = 'tok_' + kode + '_bos_' + (tokSeq++);
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran: 'bos', nama: 'Bos Uji', expiresAt: Date.now() + 3600000 })
  );
  return tok;
}

async function loginAdmin(worker, env) {
  const res = await reqJson(worker, env, 'POST', '/api/admin/login', {
    body: { password: env.ADMIN_PASSWORD },
  });
  assert.strictEqual(res.status, 200, 'Login admin gagal: ' + JSON.stringify(res.data));
  return res.data.token;
}

function getSettingJson(sqlite, key) {
  const row = sqlite.prepare('SELECT value FROM settings WHERE "key" = ? LIMIT 1').get(key);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch (_) { return row.value; }
}

function makeMockStorage() {
  const m = new Map();
  return {
    _map: m,
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => { m.clear(); },
  };
}

function assertExplicitShopSettings(sqlite, kode, expected) {
  const neg = getSettingJson(sqlite, 'negara_' + kode);
  const mu = getSettingJson(sqlite, 'mata_uang_' + kode);
  const tz = getSettingJson(sqlite, 'tz_' + kode);
  const pjk = getSettingJson(sqlite, 'pajak_' + kode);

  assert.ok(neg && typeof neg === 'object', `negara_${kode} wajib tertulis eksplisit`);
  assert.strictEqual(neg.negara, expected.negara || expected.kode);
  assert.strictEqual(neg.kode_hp, expected.kode_hp);

  assert.deepStrictEqual(mu, { simbol: expected.simbol, sen: expected.sen }, `mata_uang_${kode} wajib eksplisit`);
  assert.deepStrictEqual(tz, { tz: expected.tz }, `tz_${kode} wajib eksplisit`);

  assert.ok(pjk && typeof pjk === 'object', `pajak_${kode} wajib tertulis eksplisit`);
  assert.strictEqual(pjk.mode, expected.pajak_mode);
}

async function main() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;
  const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
  const helpersMod = await import(pathToFileURL(path.join(ROOT, 'worker/helpers.mjs')).href);

  // TES 1: Buat warung negara ID -> settings negara, mata_uang Rp, tz Asia/Jakarta, pajak preset ID tertulis eksplisit
  {
    const { sqlite, env } = createEnv();
    const otpSession = await mintVerifiedOtp(env, 'owner-id@test.local');
    const res = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: {
        email: 'owner-id@test.local',
        namaWarung: 'Warung Nusantara ID',
        pinBos: '1234',
        otpSession,
        negara: 'ID',
      },
    });
    assert.strictEqual(res.status, 200, JSON.stringify(res.data));
    assert.strictEqual(res.data.sudahAda, false);
    assert.strictEqual(res.data.negara, 'ID');

    const kode = res.data.warung.kode_warung;
    assertExplicitShopSettings(sqlite, kode, {
      negara: 'ID',
      kode_hp: '62',
      simbol: 'Rp',
      sen: '0',
      tz: 'Asia/Jakarta',
      pajak_mode: 'id',
    });

    const expectedTodayId = helpersMod.formatYmdInTz(new Date(), 'Asia/Jakarta');
    const expectedExpId = helpersMod.addDaysYmd(expectedTodayId, 14);
    assert.strictEqual(res.data.warung.sampai_tanggal, expectedExpId);

    const negInfo = await tokoMod.getShopNegara(env, kode);
    assert.strictEqual(negInfo.negara, 'ID');
    assert.strictEqual(negInfo.inferred, false);
    assert.strictEqual(negInfo.inferred_from, 'license');
    assert.strictEqual(await tokoMod.getShopCurrency(env, kode), 'IDR');
    assert.strictEqual(await tokoMod.getShopTimezone(env, kode), 'Asia/Jakarta');

    const resolved = await tokoMod.resolveShopTzAndCurrency(env, kode);
    assert.strictEqual(resolved.tz, 'Asia/Jakarta');
    assert.strictEqual(resolved.tzFallback, false);
    assert.strictEqual(resolved.currency, 'IDR');
    assert.strictEqual(resolved.simbol, 'Rp');
    assert.strictEqual(resolved.sen, '0');
    assert.strictEqual(resolved.currencyFallback, false);

    console.log('PASS TES 1: warung negara ID menulis settings eksplisit (negara=ID, Rp/0, Asia/Jakarta, pajak mode=id)');
  }

  // TES 2: Buat warung negara MY dan seluruh negara lain yang didukung preset (NEGARA_PRESETS: MY & ID) + penolakan negara invalid
  {
    const { sqlite, env } = createEnv();
    const presetKeys = Object.keys(tokoMod.NEGARA_PRESETS).sort();
    assert.deepStrictEqual(presetKeys, ['ID', 'MY'], 'Hanya satu tabel preset NEGARA_PRESETS (MY, ID)');

    for (const negaraKode of presetKeys) {
      const preset = tokoMod.NEGARA_PRESETS[negaraKode];
      const email = `preset-${negaraKode.toLowerCase()}@test.local`;
      const otpSession = await mintVerifiedOtp(env, email);
      const res = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
        body: {
          email,
          namaWarung: 'Warung Preset ' + negaraKode,
          pinBos: '2345',
          otpSession,
          negara: negaraKode,
        },
      });
      assert.strictEqual(res.status, 200, JSON.stringify(res.data));
      const kode = res.data.warung.kode_warung;
      assertExplicitShopSettings(sqlite, kode, preset);
    }

    // Negara di luar preset harus ditolak 400 tanpa menulis data apa pun
    const otpInvalid = await mintVerifiedOtp(env, 'invalid-country@test.local');
    const badRes = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: {
        email: 'invalid-country@test.local',
        namaWarung: 'Warung Negara Invalid',
        pinBos: '2345',
        otpSession: otpInvalid,
        negara: 'SG',
      },
    });
    assert.strictEqual(badRes.status, 400);
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM licenses WHERE email_pembeli = ?').get('invalid-country@test.local').c,
      0
    );

    console.log('PASS TES 2: warung negara MY dan negara preset ID tertulis eksplisit & benar; negara invalid ditolak 400');
  }

  // TES 3: Semua jalur pembuatan warung lain juga menulis settings eksplisit
  {
    const { sqlite, env } = createEnv();

    // 3a. Pendaftaran sendiri OTP: tanpa negara ditolak 400 (Perbaikan 4C2), dengan MY tertulis eksplisit MY
    const otpDef = await mintVerifiedOtp(env, 'self-default@test.local');
    const selfNoNeg = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: {
        email: 'self-default@test.local',
        namaWarung: 'Warung Self Default',
        pinBos: '1111',
        otpSession: otpDef,
      },
    });
    assert.strictEqual(selfNoNeg.status, 400, JSON.stringify(selfNoNeg.data));
    assert.strictEqual(selfNoNeg.data.code, 'NEGARA_REQUIRED');
    const selfDef = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: {
        email: 'self-default@test.local',
        namaWarung: 'Warung Self Default',
        pinBos: '1111',
        negara: 'MY',
        otpSession: otpDef,
      },
    });
    assert.strictEqual(selfDef.status, 200, JSON.stringify(selfDef.data));
    assert.strictEqual(selfDef.data.negara, 'MY');
    assertExplicitShopSettings(sqlite, selfDef.data.warung.kode_warung, tokoMod.NEGARA_PRESETS.MY);

    // 3b. Dibuatkan admin (tanpa negara -> 400; dengan negara MY -> MY eksplisit; dengan negara ID -> ID eksplisit; negara invalid -> 400)
    const admTok = await loginAdmin(worker, env);
    const admNoNeg = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADM0-0000', nama_warung: 'Admin Tanpa Negara', sampai_tanggal: '2099-12-31' },
    });
    assert.strictEqual(admNoNeg.status, 400, JSON.stringify(admNoNeg.data));
    assert.strictEqual(admNoNeg.data.code, 'NEGARA_REQUIRED');

    const admMy = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADM1-0001', nama_warung: 'Admin Explicit MY', sampai_tanggal: '2099-12-31', negara: 'MY' },
    });
    assert.strictEqual(admMy.status, 200, JSON.stringify(admMy.data));
    assert.strictEqual(admMy.data.negara, 'MY');
    assertExplicitShopSettings(sqlite, 'KM-ADM1-0001', tokoMod.NEGARA_PRESETS.MY);

    const admId = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADM2-0002', nama_warung: 'Admin Explicit ID', sampai_tanggal: '2099-12-31', negara: 'ID' },
    });
    assert.strictEqual(admId.status, 200, JSON.stringify(admId.data));
    assert.strictEqual(admId.data.negara, 'ID');
    assertExplicitShopSettings(sqlite, 'KM-ADM2-0002', tokoMod.NEGARA_PRESETS.ID);

    const admBad = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADMB-0003', sampai_tanggal: '2099-12-31', negara: 'XX' },
    });
    assert.strictEqual(admBad.status, 400);

    // 3c. Jalur cabang (/api/cabang/buat):
    // - Induk ID -> cabang mewarisi settings eksplisit ID
    const otpIndukId = await mintVerifiedOtp(env, 'induk-id@test.local');
    const resIndukId = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'induk-id@test.local', namaWarung: 'Induk ID', pinBos: '4444', otpSession: otpIndukId, negara: 'ID' },
    });
    assert.strictEqual(resIndukId.status, 200);
    const kodeIndukId = resIndukId.data.warung.kode_warung;
    const tokIndukId = await loginBos(env, kodeIndukId);
    const cbgId = await reqJson(worker, env, 'POST', '/api/cabang/buat', {
      token: tokIndukId,
      body: { kode_warung: kodeIndukId, nama_cabang: 'Cabang ID', tier: 'RM 29' },
    });
    assert.strictEqual(cbgId.status, 200, JSON.stringify(cbgId.data));
    assert.strictEqual(cbgId.data.negara, 'ID');
    assertExplicitShopSettings(sqlite, cbgId.data.cabang.kode_warung, tokoMod.NEGARA_PRESETS.ID);

    // - Induk lama tanpa settings -> cabang baru ditolak NEGARA_REQUIRED (aturan P1), sedangkan settings induk lama tetap kosong (tidak diubah!)
    const now = new Date().toISOString();
    sqlite.prepare(
      `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
       VALUES ('lic_old_parent', 'KM-OLDP-0001', 'Warung Lama Tanpa Settings', 'old-parent@test.local', 'hash', 1, '2099-12-31', 'RM 59', 'bulanan', ?, ?)`
    ).run(now, now);
    const tokOldParent = await loginBos(env, 'KM-OLDP-0001');
    const cbgOldChild = await reqJson(worker, env, 'POST', '/api/cabang/buat', {
      token: tokOldParent,
      body: { kode_warung: 'KM-OLDP-0001', nama_cabang: 'Cabang Dari Induk Lama', tier: 'RM 29' },
    });
    assert.strictEqual(cbgOldChild.status, 400, JSON.stringify(cbgOldChild.data));
    assert.strictEqual(cbgOldChild.data.code, 'NEGARA_REQUIRED');
    // Induk lama tetap tidak ditulisi settings apa pun
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM settings WHERE "key" LIKE ?').get('%KM-OLDP-0001').c,
      0
    );

    // 3d. Jalur demo/contoh (seedDemoShopIfEmpty di worker/toko.mjs, dipakai server.js -> KM-DEMO-2026)
    const authMod = await import(pathToFileURL(path.join(ROOT, 'worker/auth.mjs')).href);
    const sqliteDemo = new DatabaseSync(':memory:');
    sqliteDemo.exec(loadFile('schema.sql'));
    const demoDb = makeSqliteD1(sqliteDemo);
    await tokoMod.seedDemoShopIfEmpty(demoDb, authMod.hashPin, 'MY');
    assertExplicitShopSettings(sqliteDemo, 'KM-DEMO-2026', tokoMod.NEGARA_PRESETS.MY);

    // 3e. Jalur seed E2E (scripts/seed-local-e2e.mjs)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-4c-e2e-'));
    try {
      const sqlMy = path.join(tmpDir, 'seed-my.sql');
      execFileSync(process.execPath, ['scripts/seed-local-e2e.mjs', '--output-sql', sqlMy], {
        cwd: ROOT,
        env: { ...process.env, KODE_WARUNG_TEST: 'KM-E2MY-0001', PIN_BOS_TEST: '1234', E2E_NEGARA: 'MY' },
        stdio: 'pipe',
      });
      const sqlMyTxt = fs.readFileSync(sqlMy, 'utf8');
      assert.ok(sqlMyTxt.includes("'negara_KM-E2MY-0001'"));
      assert.ok(sqlMyTxt.includes("'mata_uang_KM-E2MY-0001'"));
      assert.ok(sqlMyTxt.includes("'tz_KM-E2MY-0001'"));
      assert.ok(sqlMyTxt.includes("'pajak_KM-E2MY-0001'"));
      assert.ok(sqlMyTxt.includes('Asia/Kuala_Lumpur'));

      const sqlId = path.join(tmpDir, 'seed-id.sql');
      execFileSync(process.execPath, ['scripts/seed-local-e2e.mjs', '--output-sql', sqlId], {
        cwd: ROOT,
        env: { ...process.env, KODE_WARUNG_TEST: 'KM-E2ID-0002', PIN_BOS_TEST: '1234', E2E_NEGARA: 'ID' },
        stdio: 'pipe',
      });
      const sqlIdTxt = fs.readFileSync(sqlId, 'utf8');
      assert.ok(sqlIdTxt.includes("'negara_KM-E2ID-0002'"));
      assert.ok(sqlIdTxt.includes('Asia/Jakarta'));
      assert.ok(sqlIdTxt.includes('"simbol":"Rp"'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    console.log('PASS TES 3: semua jalur pembuatan warung (OTP default, Admin, Cabang, Demo server.js, E2E seed) menulis settings eksplisit');
  }

  // TES 4: Fallback server & klien untuk settings kosong identik (MY, MYR/RM/2, Asia/Kuala_Lumpur) + konsistensi tebakan tz->mata_uang 4B
  {
    const { sqlite, env } = createEnv();
    const now = new Date().toISOString();
    sqlite.prepare(
      `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
       VALUES ('lic_empty', 'KM-EMPTY-01', 'Warung Lama Kosong', 'empty@test.local', 'hash', 1, '2099-12-31', 'RM 59', 'bulanan', ?, ?)`
    ).run(now, now);

    // Server fallbacks
    const srvNegara = await tokoMod.getShopNegara(env, 'KM-EMPTY-01');
    const srvCurrency = await tokoMod.getShopCurrency(env, 'KM-EMPTY-01');
    const srvEffCur = await tokoMod.getShopEffectiveCurrencyInfo(env, 'KM-EMPTY-01');
    const srvTz = await tokoMod.getShopTimezone(env, 'KM-EMPTY-01');
    const srvResolved = await tokoMod.resolveShopTzAndCurrency(env, 'KM-EMPTY-01');

    assert.strictEqual(srvNegara.negara, '');
    assert.strictEqual(srvNegara.inferred, false);
    assert.strictEqual(srvNegara.inferred_from, 'missing');
    assert.strictEqual(srvNegara.code, 'NEGARA_REQUIRED');
    assert.strictEqual(srvCurrency, '');
    assert.strictEqual(srvEffCur.code, '');
    assert.strictEqual(srvEffCur.simbol, '');
    assert.strictEqual(srvEffCur.sen, '0');
    assert.strictEqual(srvTz, 'UTC');
    assert.strictEqual(srvResolved.tz, 'UTC');
    assert.strictEqual(srvResolved.currency, '');
    assert.strictEqual(srvResolved.simbol, '');
    assert.strictEqual(srvResolved.sen, '0');

    // Client fallbacks: license.js, bahasa-core.js, offline.js, bos.js, kasir.js, pelayan.js, dapur.js
    const lsLicense = makeMockStorage();
    const licCtx = {
      localStorage: lsLicense,
      navigator: { onLine: true },
      location: { search: '', href: '' },
      Intl,
      Date,
      JSON,
      Math,
      Number,
      String,
      Object,
      Array,
      setTimeout: () => 0,
      clearTimeout: () => {},
      document: { getElementById: () => null, addEventListener: () => {}, readyState: 'complete' },
      window: null,
    };
    licCtx.window = licCtx;
    vm.runInNewContext(loadFile('license.js'), licCtx, { filename: 'license.js' });
    assert.strictEqual(licCtx.normalizeTimezoneWarung(''), 'Asia/Kuala_Lumpur');
    assert.strictEqual(licCtx.normalizeTimezoneWarung('Invalid/Zone'), 'Asia/Kuala_Lumpur');
    assert.strictEqual(licCtx.getTimezoneWarung('KM-EMPTY-01'), 'Asia/Kuala_Lumpur');

    const lsBahasa = makeMockStorage();
    const bahasaCtx = {
      localStorage: lsBahasa,
      fetch: async () => ({ ok: false, json: async () => ({}) }),
      navigator: { onLine: true },
      location: { reload: () => {}, href: '' },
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
      getKodeWarung: () => 'KM-EMPTY-01',
      document: {
        readyState: 'complete',
        documentElement: { lang: 'ms', appendChild: () => {} },
        head: { appendChild: () => {} },
        body: null,
        getElementById: () => null,
        querySelectorAll: () => [],
        createElement: () => ({ tagName: 'SCRIPT', style: {}, setAttribute: () => {} }),
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      window: null,
    };
    bahasaCtx.window = bahasaCtx;
    vm.runInNewContext(loadFile('bahasa-core.js'), bahasaCtx, { filename: 'bahasa-core.js' });
    assert.deepStrictEqual(
      { simbol: bahasaCtx.getMataUangSimbol(), sen: bahasaCtx.getMataUangSen() },
      { simbol: 'RM', sen: '2' }
    );
    assert.strictEqual(await bahasaCtx.syncTimezoneDariServer('KM-EMPTY-01'), 'Asia/Kuala_Lumpur');
    assert.strictEqual(bahasaCtx.getLabelPajak(), 'SST');

    // offline.js formatWaktuSnapshot with empty timezone
    const offCtx = {
      localStorage: makeMockStorage(),
      navigator: { onLine: true },
      Date,
      Intl,
      JSON,
      Math,
      Number,
      String,
      Array,
      Object,
      window: null,
      addEventListener: () => {},
      dispatchEvent: () => {},
      getTimezoneWarung: () => '',
      getLocaleTanggalBahasa: () => 'ms-MY',
    };
    offCtx.window = offCtx;
    vm.runInNewContext(loadFile('offline.js'), offCtx, { filename: 'offline.js' });
    const tsCheck = Date.UTC(2027, 0, 1, 0, 5, 0); // 08:05 MYT (+8) vs 07:05 WIB (+7)
    assert.strictEqual(
      offCtx.formatWaktuSnapshot(tsCheck),
      new Date(tsCheck).toLocaleString('ms-MY', {
        timeZone: 'Asia/Kuala_Lumpur',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    );

    // kasir.js, pelayan.js, dapur.js, bos.js fallback tzWarung() when window.getTimezoneWarung absent
    for (const file of ['bos.js', 'kasir.js', 'pelayan.js', 'dapur.js']) {
      const src = loadFile(file);
      const m = src.match(/function tzWarung\(\)\{[\s\S]*?\}/);
      assert.ok(m, `tzWarung harus ada di ${file}`);
      const c = { KODE: 'KM-EMPTY-01', window: {} };
      vm.runInNewContext(m[0], c, { filename: file });
      const expectedTz = (file === 'bos.js' || file === 'kasir.js') ? 'UTC' : 'Asia/Kuala_Lumpur';
      assert.strictEqual(c.tzWarung(), expectedTz, `${file} tzWarung fallback harus ${expectedTz}`);
    }

    // Konsistensi tebakan tz -> mata_uang 4B (migration 0018, worker/helpers.mjs, bayar-lisensi.js)
    const mig0018Lower = loadFile('migrations/0018_mata_uang_transaksi.sql').toLowerCase();
    const bayarJs = loadFile('bayar-lisensi.js');
    const bayarMatch = bayarJs.match(/var IDR_TIMEZONES = \[([^\]]+)\]/);
    assert.ok(bayarMatch, 'IDR_TIMEZONES harus ada di bayar-lisensi.js');
    for (const idTz of ['Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Jayapura']) {
      assert.strictEqual(helpersMod.getCurrencyForTimezone(idTz), 'IDR', `helpers ${idTz} -> IDR`);
      assert.ok(mig0018Lower.includes(idTz.toLowerCase()), `0018_mata_uang_transaksi.sql memuat ${idTz}`);
      assert.ok(bayarMatch[1].includes(idTz), `bayar-lisensi.js IDR_TIMEZONES memuat ${idTz}`);
    }
    assert.strictEqual(helpersMod.getCurrencyForTimezone('Asia/Kuala_Lumpur'), 'MYR');
    assert.strictEqual(helpersMod.getCurrencyForTimezone(''), '');

    console.log('PASS TES 4: fallback server & klien untuk settings kosong seragam (MY, MYR/RM/2, Asia/Kuala_Lumpur) dan konsisten dengan 4B');
  }

  // TES 5: Warung lama berdata keuangan -> mata uang tetap terkunci seperti 4B & tidak diubah oleh 4C
  {
    const { sqlite, env } = createEnv();
    const now = new Date().toISOString();

    // Warung lama A: punya mata_uang Rp & tz Asia/Jakarta + data order
    sqlite.prepare(
      `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
       VALUES ('lic_old_id', 'KM-OLD-ID1', 'Warung Lama IDR', 'oldid@test.local', 'hash', 1, '2099-12-31', 'RM 59', 'bulanan', ?, ?)`
    ).run(now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('old_mu', 'mata_uang_KM-OLD-ID1', JSON.stringify({ simbol: 'Rp', sen: '0' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('old_tz', 'tz_KM-OLD-ID1', JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, mata_uang, created_at, updated_at)
       VALUES ('ord_old_id', 'KM-OLD-ID1', '1', 'Bakso', 1, 'selesai', '25000', '25000', 'IDR', ?, ?)`
    ).run(now, now);

    // Warung lama B: settings kosong sama sekali + data akun_mutasi (fallback MYR)
    sqlite.prepare(
      `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
       VALUES ('lic_old_empty', 'KM-OLD-EM1', 'Warung Lama Kosong Berdata', 'oldempty@test.local', 'hash', 1, '2099-12-31', 'RM 59', 'bulanan', ?, ?)`
    ).run(now, now);
    sqlite.prepare(
      `INSERT INTO akun_mutasi (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, keterangan, mata_uang, created_at, updated_at)
       VALUES ('mut_1', 'KM-OLD-EM1', 'kas', '2026-01-01', 'masuk', 5000, 'penjualan', 'Setoran awal', 'MYR', ?, ?)`
    ).run(now, now);

    const beforeSettings = sqlite.prepare('SELECT id, "key", value FROM settings ORDER BY "key"').all();

    // Jalankan endpoint baca & OTP login existing shop: tidak boleh menulis ulang settings warung lama
    const otpOldId = await mintVerifiedOtp(env, 'oldid@test.local');
    const loginOtpOld = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'oldid@test.local', otpSession: otpOldId },
    });
    assert.strictEqual(loginOtpOld.status, 200);
    assert.strictEqual(loginOtpOld.data.sudahAda, true);

    const tokOldId = await loginBos(env, 'KM-OLD-ID1');
    const tokOldEm = await loginBos(env, 'KM-OLD-EM1');

    assert.strictEqual((await reqJson(worker, env, 'POST', '/api/negara/get', { token: tokOldId, body: { kode_warung: 'KM-OLD-ID1' } })).status, 200);
    assert.strictEqual((await reqJson(worker, env, 'POST', '/api/negara/get', { token: tokOldEm, body: { kode_warung: 'KM-OLD-EM1' } })).status, 200);
    assert.strictEqual((await reqJson(worker, env, 'POST', '/api/license/check', { body: { kode_warung: 'KM-OLD-EM1' } })).status, 200);

    // Kunci mata uang 4B tetap aktif pada kedua warung lama
    const lockId = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokOldId,
      body: { kode_warung: 'KM-OLD-ID1', keyPrefix: 'mata_uang', data: { simbol: 'RM', sen: '2' } },
    });
    assert.strictEqual(lockId.status, 409);
    assert.strictEqual(lockId.data.code, 'MATA_UANG_LOCKED');

    const lockNegId = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tokOldId,
      body: { kode_warung: 'KM-OLD-ID1', negara: 'MY' },
    });
    assert.strictEqual(lockNegId.status, 409);
    assert.strictEqual(lockNegId.data.code, 'NEGARA_LOCKED');

    const lockEm = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokOldEm,
      body: { kode_warung: 'KM-OLD-EM1', keyPrefix: 'mata_uang', data: { simbol: 'Rp', sen: '0' } },
    });
    assert.strictEqual(lockEm.status, 409);
    assert.strictEqual(lockEm.data.code, 'MATA_UANG_LOCKED');

    const lockNegEm = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tokOldEm,
      body: { kode_warung: 'KM-OLD-EM1', negara: 'ID' },
    });
    assert.strictEqual(lockNegEm.status, 409);
    assert.strictEqual(lockNegEm.data.code, 'NEGARA_LOCKED');

    const afterSettings = sqlite.prepare('SELECT id, "key", value FROM settings ORDER BY "key"').all();
    assert.deepStrictEqual(afterSettings, beforeSettings, 'Settings warung lama tidak boleh ditulis ulang atau dimigrasi oleh 4C');

    console.log('PASS TES 5: warung lama berdata keuangan tetap terkunci mata uangnya (409 CURRENCY_LOCKED) dan negaranya (409 NEGARA_LOCKED)');
  }

  console.log('\nALL 5/5 perbaikan-4c tests passed');
}

main().catch((err) => {
  console.error('TEST GAGAL:', err);
  process.exit(1);
});
