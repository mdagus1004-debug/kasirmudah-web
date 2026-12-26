const assert = require('assert');
const fs = require('fs');
const path = require('path');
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
      ADMIN_PASSWORD: 'test-admin-password-4c2',
      APP_SECRET: 'test-app-secret-4c2',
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
  const tok = 'otp_tok_4c2_' + (otpSeq++);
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

function assertExplicitShopSettings(sqlite, kode, expected) {
  const neg = getSettingJson(sqlite, 'negara_' + kode);
  const mu = getSettingJson(sqlite, 'mata_uang_' + kode);
  const tz = getSettingJson(sqlite, 'tz_' + kode);
  const pjk = getSettingJson(sqlite, 'pajak_' + kode);

  assert.ok(neg && typeof neg === 'object', `negara_${kode} wajib tertulis eksplisit`);
  assert.strictEqual(neg.negara, expected.kode);
  assert.strictEqual(neg.kode_hp, expected.kode_hp);
  assert.deepStrictEqual(mu, { simbol: expected.simbol, sen: expected.sen }, `mata_uang_${kode} wajib eksplisit`);
  assert.deepStrictEqual(tz, { tz: expected.tz }, `tz_${kode} wajib eksplisit`);
  assert.ok(pjk && typeof pjk === 'object', `pajak_${kode} wajib tertulis eksplisit`);
  assert.strictEqual(pjk.mode, expected.pajak_mode);
}

(async () => {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
  const worker = workerMod.default;

  // TES 1: OTP warung baru tanpa negara ditolak 400 (tidak ada warung tercipta, OTP tidak hangus).
  // Dengan ID -> Rp/0/Asia/Jakarta/pajak id. Dengan MY -> RM/2/Asia/Kuala_Lumpur/SST (mode ms).
  {
    const { sqlite, env } = createEnv();

    const otpId = await mintVerifiedOtp(env, 'baru-id@test.local');
    const noNeg = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'baru-id@test.local', namaWarung: 'Warung Tanpa Negara', pinBos: '1234', otpSession: otpId },
    });
    assert.strictEqual(noNeg.status, 400, JSON.stringify(noNeg.data));
    assert.strictEqual(noNeg.data.code, 'NEGARA_REQUIRED');
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM licenses WHERE email_pembeli = ?').get('baru-id@test.local').c,
      0
    );

    // Retry dengan OTP yang sama + negara ID harus berhasil
    const okId = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'baru-id@test.local', namaWarung: 'Warung Baru ID', pinBos: '1234', negara: 'ID', otpSession: otpId },
    });
    assert.strictEqual(okId.status, 200, JSON.stringify(okId.data));
    assert.strictEqual(okId.data.negara, 'ID');
    assertExplicitShopSettings(sqlite, okId.data.warung.kode_warung, tokoMod.NEGARA_PRESETS.ID);
    assert.strictEqual(getSettingJson(sqlite, 'pajak_' + okId.data.warung.kode_warung).mode, 'id');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_' + okId.data.warung.kode_warung).simbol, 'Rp');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_' + okId.data.warung.kode_warung).sen, '0');
    assert.strictEqual(getSettingJson(sqlite, 'tz_' + okId.data.warung.kode_warung).tz, 'Asia/Jakarta');

    const otpMy = await mintVerifiedOtp(env, 'baru-my@test.local');
    const okMy = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'baru-my@test.local', namaWarung: 'Kedai Baru MY', pinBos: '5678', negara: 'MY', otpSession: otpMy },
    });
    assert.strictEqual(okMy.status, 200, JSON.stringify(okMy.data));
    assert.strictEqual(okMy.data.negara, 'MY');
    assertExplicitShopSettings(sqlite, okMy.data.warung.kode_warung, tokoMod.NEGARA_PRESETS.MY);
    assert.strictEqual(getSettingJson(sqlite, 'pajak_' + okMy.data.warung.kode_warung).mode, 'ms');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_' + okMy.data.warung.kode_warung).simbol, 'RM');
    assert.strictEqual(getSettingJson(sqlite, 'mata_uang_' + okMy.data.warung.kode_warung).sen, '2');
    assert.strictEqual(getSettingJson(sqlite, 'tz_' + okMy.data.warung.kode_warung).tz, 'Asia/Kuala_Lumpur');

    // UI contract masuk.html & otp.js: pilihan negara wajib hanya di #formDaftar (bukan #masukOtpBox)
    const masukHtml = loadFile('masuk.html');
    const formDaftarBlock = masukHtml.slice(masukHtml.indexOf('id="formDaftar"'), masukHtml.indexOf('id="formMasuk"'));
    const masukOtpBlock = masukHtml.slice(masukHtml.indexOf('id="masukOtpBox"'), masukHtml.indexOf('id="pilihKedaiBox"'));
    assert.ok(formDaftarBlock.includes('id="negaraDaftar"'), '#formDaftar harus punya #negaraDaftar');
    assert.ok(formDaftarBlock.includes('<option value=""'), '#negaraDaftar harus default kosong');
    assert.ok(!masukOtpBlock.includes('negara'), '#masukOtpBox tidak boleh meminta negara');
    assert.ok(masukHtml.includes("negaraLabel:'Negara:'") && masukHtml.includes("negaraLabel:'Country:'"), 'TEKS_MASUK harus punya i18n label negara');
    assert.ok(masukHtml.includes("negaraWajib:'Pilih negara dahulu") && masukHtml.includes("negaraWajib:'Pilih negara dulu") && masukHtml.includes("negaraWajib:'Select a country first"), 'TEKS_MASUK harus punya pesan wajib negara ms/id/en');
    assert.ok(masukHtml.includes("if(!negAwal){ setPesan(t.negaraWajib, true); return; }"), 'kirimOTP daftar harus validasi negara sebelum kirim OTP');
    assert.ok(masukHtml.includes("if(mode==='daftar' && !negara){ setPesan(t.negaraWajib, true); return; }"), 'verifikasi daftar harus validasi negara');
    assert.ok(masukHtml.includes("window.OTP.verifikasiOTP(otp, nama, mode==='daftar', pinBos, peranDipilih, negara)"), 'verifikasi harus meneruskan negara');

    const otpJs = loadFile('otp.js');
    assert.ok(otpJs.includes('if(isDaftar){') && otpJs.includes('payload.negara'), 'otp.js harus kirim payload.negara hanya saat isDaftar');
    const pilihBlock = otpJs.slice(otpJs.indexOf('async function pilihKedaiOTP'));
    assert.ok(!pilihBlock.includes('negara'), 'pilihKedaiOTP tidak boleh mengirim negara');

    console.log('PASS TES 1: OTP warung baru tanpa negara ditolak 400 tanpa membuat warung; ID & MY tertulis eksplisit');
  }

  // TES 2: Login OTP warung lama tanpa negara tetap berhasil dan settings tidak berubah
  {
    const { sqlite, env } = createEnv();
    const now = new Date().toISOString();

    // Warung lama 1: tanpa settings sama sekali (empty settings)
    sqlite.prepare(
      `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at)
       VALUES ('lic_old_1', 'KM-OLD1-0001', 'Warung Lama Kosong', 'lama-kosong@test.local', 'hash', 1, '2099-12-31', 'RM 29', 'bulanan', ?, ?)`
    ).run(now, now);

    const otpOld1 = await mintVerifiedOtp(env, 'lama-kosong@test.local');
    const loginOld1 = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'lama-kosong@test.local', otpSession: otpOld1 },
    });
    assert.strictEqual(loginOld1.status, 200, JSON.stringify(loginOld1.data));
    assert.strictEqual(loginOld1.data.sudahAda, true);
    assert.strictEqual(loginOld1.data.warung.kode_warung, 'KM-OLD1-0001');
    assert.ok(loginOld1.data.token);
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM settings WHERE "key" LIKE ?').get('%_KM-OLD1-0001').c,
      0,
      'settings warung lama kosong tidak boleh diubah saat login OTP'
    );

    // Warung lama 2: multi-kedai dengan settings ID yang sudah ada
    const otpSetup = await mintVerifiedOtp(env, 'lama-id@test.local');
    const setupRes = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'lama-id@test.local', namaWarung: 'Warung Lama ID', pinBos: '1122', negara: 'ID', otpSession: otpSetup },
    });
    assert.strictEqual(setupRes.status, 200);
    const kodeLamaId = setupRes.data.warung.kode_warung;
    const settingsBefore = sqlite.prepare('SELECT "key", value FROM settings ORDER BY "key"').all();

    const otpOld2 = await mintVerifiedOtp(env, 'lama-id@test.local');
    const loginOld2 = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'lama-id@test.local', isDaftar: false, otpSession: otpOld2 },
    });
    assert.strictEqual(loginOld2.status, 200, JSON.stringify(loginOld2.data));
    assert.strictEqual(loginOld2.data.sudahAda, true);
    assert.strictEqual(loginOld2.data.warung.kode_warung, kodeLamaId);
    const settingsAfter = sqlite.prepare('SELECT "key", value FROM settings ORDER BY "key"').all();
    assert.deepStrictEqual(settingsAfter, settingsBefore, 'settings warung lama tidak boleh berubah saat login OTP');

    console.log('PASS TES 2: Login OTP warung lama tanpa negara tetap 200 dan settings tidak berubah');
  }

  // TES 3: Admin tanpa negara 400, dengan ID dan MY tercipta benar
  {
    const { sqlite, env } = createEnv();
    const admTok = await loginAdmin(worker, env);

    const noNeg = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADMN-0001', nama_warung: 'Admin Tanpa Negara', sampai_tanggal: '2099-12-31' },
    });
    assert.strictEqual(noNeg.status, 400, JSON.stringify(noNeg.data));
    assert.strictEqual(noNeg.data.code, 'NEGARA_REQUIRED');
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM licenses WHERE kode_warung = ?').get('KM-ADMN-0001').c,
      0
    );

    const okId = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADMI-0002', nama_warung: 'Admin ID', sampai_tanggal: '2099-12-31', negara: 'ID' },
    });
    assert.strictEqual(okId.status, 200, JSON.stringify(okId.data));
    assert.strictEqual(okId.data.negara, 'ID');
    assertExplicitShopSettings(sqlite, 'KM-ADMI-0002', tokoMod.NEGARA_PRESETS.ID);

    const okMy = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADMM-0003', nama_warung: 'Admin MY', sampai_tanggal: '2099-12-31', negara: 'MY' },
    });
    assert.strictEqual(okMy.status, 200, JSON.stringify(okMy.data));
    assert.strictEqual(okMy.data.negara, 'MY');
    assertExplicitShopSettings(sqlite, 'KM-ADMM-0003', tokoMod.NEGARA_PRESETS.MY);

    // UI contract admin_perpanjang.html
    const adminHtml = loadFile('admin_perpanjang.html');
    assert.ok(adminHtml.includes('id="newNegara"'), 'admin_perpanjang.html harus punya #newNegara');
    assert.ok(adminHtml.includes('<option value="MY">') && adminHtml.includes('<option value="ID">'), 'admin_perpanjang.html harus punya opsi MY dan ID');
    assert.ok(adminHtml.includes("if(!negara){ setPesan('Pilih negara dulu"), 'buatLisensi harus validasi negara');
    assert.ok(adminHtml.includes('negara: negara'), 'buatLisensi harus mengirim field negara');

    console.log('PASS TES 3: Admin tanpa negara ditolak 400; dengan ID dan MY tercipta benar');
  }

  // TES 4: Cabang tetap mewarisi induk, dan bos.js/bos.html memuat keterangan negara warisan (bukan pilihan)
  {
    const { sqlite, env } = createEnv();
    const admTok = await loginAdmin(worker, env);

    const indukId = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-INID-0001', nama_warung: 'Induk ID', email_pembeli: 'bos-id@test.local', sampai_tanggal: '2099-12-31', negara: 'ID' },
    });
    assert.strictEqual(indukId.status, 200);
    const tokId = await loginBos(env, 'KM-INID-0001');
    const cbgId = await reqJson(worker, env, 'POST', '/api/cabang/buat', {
      token: tokId,
      body: { kode_warung: 'KM-INID-0001', nama_cabang: 'Cabang ID 1', email_bos: 'bos-id@test.local', tier: 'RM 29' },
    });
    assert.strictEqual(cbgId.status, 200, JSON.stringify(cbgId.data));
    assert.strictEqual(cbgId.data.negara, 'ID');
    assertExplicitShopSettings(sqlite, cbgId.data.cabang.kode_warung, tokoMod.NEGARA_PRESETS.ID);

    // Cabang dari induk MY (tanpa field negara) tetap mewarisi MY
    const indukMy = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-INMY-0002', nama_warung: 'Induk MY', email_pembeli: 'bos-my@test.local', sampai_tanggal: '2099-12-31', negara: 'MY' },
    });
    assert.strictEqual(indukMy.status, 200);
    const tokMy = await loginBos(env, 'KM-INMY-0002');
    const cbgMy = await reqJson(worker, env, 'POST', '/api/cabang/buat', {
      token: tokMy,
      body: { kode_warung: 'KM-INMY-0002', nama_cabang: 'Cabang MY 1', email_bos: 'bos-my@test.local', tier: 'RM 29' },
    });
    assert.strictEqual(cbgMy.status, 200, JSON.stringify(cbgMy.data));
    assert.strictEqual(cbgMy.data.negara, 'MY');
    assertExplicitShopSettings(sqlite, cbgMy.data.cabang.kode_warung, tokoMod.NEGARA_PRESETS.MY);

    // UI contract bos.html & bos.js & lang-*.js
    const bosHtml = loadFile('bos.html');
    const formCabangBlock = bosHtml.slice(bosHtml.indexOf('id="formCabangBaru"'), bosHtml.indexOf('id="bannerEinvoiceReminder"'));
    assert.ok(formCabangBlock.includes('id="cabangNegaraInfo"'), '#formCabangBaru harus menampilkan #cabangNegaraInfo');
    assert.ok(formCabangBlock.includes('id="inCabangNegara"'), '#formCabangBaru mendukung pilihan negara opsional #inCabangNegara');
    assert.ok(formCabangBlock.includes('<option value="">Ikut warung induk</option>'), 'Default #inCabangNegara wajib ikut warung induk');

    const bosJs = loadFile('bos.js');
    assert.ok(bosJs.includes('function renderCabangNegaraInfoBos()'), 'bos.js harus punya renderCabangNegaraInfoBos');
    assert.ok(bosJs.includes("TT('cabang_negara_prefix'"), 'bos.js harus pakai i18n cabang_negara_prefix');
    assert.ok(bosJs.includes("TT('cabang_negara_ikut_induk'"), 'bos.js harus pakai i18n cabang_negara_ikut_induk');
    assert.ok(bosJs.includes("renderCabangNegaraInfoBos();"), 'toggleFormCabang/loadCabangBos harus memanggil renderCabangNegaraInfoBos');
    const bikinCabangCall = bosJs.slice(bosJs.indexOf("apiPost('/api/cabang/buat'"), bosJs.indexOf("apiPost('/api/cabang/buat'") + 140);
    assert.ok(bikinCabangCall.includes('payloadCabang') || !/negara/i.test(bikinCabangCall), 'bikinCabangBaru mengirim payloadCabang tervalidasi');

    for (const f of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) {
      const src = loadFile(f);
      assert.ok(src.includes('cabang_negara_prefix:'), `${f} harus punya cabang_negara_prefix`);
      assert.ok(src.includes('cabang_negara_ikut_induk:'), `${f} harus punya cabang_negara_ikut_induk`);
    }

    console.log('PASS TES 4: Cabang tetap mewarisi negara induk dan UI hanya menampilkan keterangan warisan');
  }

  // TES 5: Negara di luar preset (SG) ditolak 400 di OTP dan admin
  {
    const { sqlite, env } = createEnv();

    const otpSg = await mintVerifiedOtp(env, 'sg@test.local');
    const resOtpSg = await reqJson(worker, env, 'POST', '/api/license/create-by-otp', {
      body: { email: 'sg@test.local', namaWarung: 'Warung SG', pinBos: '9999', negara: 'SG', otpSession: otpSg },
    });
    assert.strictEqual(resOtpSg.status, 400, JSON.stringify(resOtpSg.data));
    assert.strictEqual(resOtpSg.data.code, 'NEGARA_INVALID');
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM licenses WHERE email_pembeli = ?').get('sg@test.local').c,
      0
    );

    const admTok = await loginAdmin(worker, env);
    const resAdmSg = await reqJson(worker, env, 'POST', '/api/admin/license/create', {
      adminToken: admTok,
      body: { kode_warung: 'KM-ADSG-0001', nama_warung: 'Admin SG', sampai_tanggal: '2099-12-31', negara: 'SG' },
    });
    assert.strictEqual(resAdmSg.status, 400, JSON.stringify(resAdmSg.data));
    assert.strictEqual(resAdmSg.data.code, 'NEGARA_INVALID');
    assert.strictEqual(
      sqlite.prepare('SELECT COUNT(1) AS c FROM licenses WHERE kode_warung = ?').get('KM-ADSG-0001').c,
      0
    );

    console.log('PASS TES 5: Negara di luar preset (SG) ditolak 400 di OTP dan admin');
  }

  console.log('SEMUA TES PERBAIKAN 4C2 LULUS!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
