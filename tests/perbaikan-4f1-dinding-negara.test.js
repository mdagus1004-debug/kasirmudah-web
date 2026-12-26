const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
      ADMIN_PASSWORD: 'test-admin-password-4f1',
      APP_SECRET: 'test-app-secret-4f1',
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

function seedLicense(sqlite, kode, { nama = 'Warung 4F1', pin = '1234' } = {}) {
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, status, created_at, updated_at)
     VALUES (?, ?, ?, 'owner@test.local', ?, 1, '2099-12-31', 'RM 59', 'bulanan', 'aktif', ?, ?)`
  ).run('lic_' + kode, kode, nama, pin, now, now);
}

let tokSeq = 1;
async function makeSession(env, kode, peran = 'bos', nama = 'Bos 4F1') {
  const tok = 'tok_' + kode + '_' + peran + '_' + (tokSeq++);
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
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

function createBahasaSandbox(initialStore = {}) {
  const store = { ...initialStore };
  const ctx = {
    window: {},
    document: { addEventListener() {}, querySelectorAll() { return []; }, getElementById() { return null; } },
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    navigator: { language: 'ms-MY' },
    location: { search: '', pathname: '/bos.html' },
    console,
  };
  ctx.window = ctx;
  vm.runInNewContext(loadFile('bahasa-core.js'), ctx);
  return { ctx, store };
}

function extractFunction(src, fnName) {
  const marker = `function ${fnName}(`;
  let start = src.indexOf(marker);
  assert.ok(start !== -1, `Fungsi ${fnName} tidak ditemukan`);
  const before = src.slice(Math.max(0, start - 6), start);
  if (before === 'async ') start -= 6;
  const braceStart = src.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Penutup fungsi ${fnName} tidak ditemukan`);
}

async function runTests() {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);

  const tests = [];
  const t = (name, fn) => tests.push({ name, fn });

  t('1. NEGARA_CONFIG terpisah bersih & negaraWarungAktif() membaca localStorage + fallback mata uang', async () => {
    const { ctx, store } = createBahasaSandbox();
    assert.ok(ctx.NEGARA_CONFIG && ctx.NEGARA_CONFIG.ID && ctx.NEGARA_CONFIG.MY);

    const idJson = JSON.stringify(ctx.NEGARA_CONFIG.ID);
    const myJson = JSON.stringify(ctx.NEGARA_CONFIG.MY);

    for (const forbidden of ['billplz', 'toyyibpay', 'DuitNow', 'SST', 'MyInvois', '+60']) {
      assert.ok(!idJson.toLowerCase().includes(forbidden.toLowerCase()), `NEGARA_CONFIG.ID tidak boleh mengandung "${forbidden}"`);
    }
    for (const forbidden of ['midtrans', 'xendit', 'QRIS', 'Pajak Restoran', 'PB1', 'Coretax', '+62']) {
      assert.ok(!myJson.toLowerCase().includes(forbidden.toLowerCase()), `NEGARA_CONFIG.MY tidak boleh mengandung "${forbidden}"`);
    }

    assert.strictEqual(ctx.negaraWarungAktif('K1'), '', 'Kosong bila belum ada negara atau mata uang');
    store['mata_uang_simbol_K1'] = 'Rp';
    assert.strictEqual(ctx.negaraWarungAktif('K1'), 'ID', 'Fallback dari mata uang Rp -> ID');
    store['mata_uang_simbol_K2'] = 'RM';
    assert.strictEqual(ctx.negaraWarungAktif('K2'), 'MY', 'Fallback dari mata uang RM -> MY');
    store['negara_K2'] = JSON.stringify({ negara: 'ID' });
    assert.strictEqual(ctx.negaraWarungAktif('K2'), 'ID', 'negara_<kode> menang atas mata_uang_simbol_<kode>');
  });

  t('2. Markup awal bos.html netral tanpa nama provider, dropdown ganti negara, tombol RM/Rp, atau banner beda negara', async () => {
    const bosHtml = loadFile('bos.html');
    assert.ok(!/billplz|toyyibpay|midtrans|xendit/i.test(bosHtml), 'bos.html awal tidak boleh memuat nama provider gateway');
    assert.ok(!bosHtml.includes('id="negaraWarungSelect"'), 'Dropdown ganti negara harus dihapus');
    assert.ok(!bosHtml.includes('id="btnSimpanNegara"'), 'Tombol simpan negara harus dihapus');
    assert.ok(!bosHtml.includes('id="modalKonfirmasiNegara"'), 'Modal ganti negara di bos.html harus dihapus');
    assert.ok(!bosHtml.includes('id="btnRM"'), 'Tombol cepat RM harus dihapus');
    assert.ok(!bosHtml.includes('id="btnRP"'), 'Tombol cepat Rp harus dihapus');
    assert.ok(!bosHtml.includes('id="mataUangSimbol"'), 'Input bebas simbol mata uang harus dihapus');
    assert.ok(!bosHtml.includes('id="mataUangSen"'), 'Select sen mata uang harus dihapus');
    assert.ok(!bosHtml.includes('id="gwNegaraWarning"'), 'Banner gwNegaraWarning harus dihapus');
    assert.ok(bosHtml.includes('id="negaraWarungLocked"'), 'Label negara terkunci wajib ada');

    for (const selId of ['tzWarungSelect', 'pajakMode', 'gwProvider']) {
      const re = new RegExp(`<select[^>]*id="${selId}"[^>]*>\\s*</select>`, 'i');
      assert.ok(re.test(bosHtml), `<select id="${selId}"> harus kosong pada markup awal bos.html`);
    }

    // Pastikan kamus bahasa netral pada label pajak umum agar terapkanTerjemahanOtomatis tidak bocor
    for (const f of ['lang-id.js', 'lang-ms.js', 'lang-en.js']) {
      const src = loadFile(f);
      const matchKeys = ['pajak_sst_ppn', 'negara_label_pajak', 'pajak_auto', 'persen_pajak'];
      for (const k of matchKeys) {
        const m = src.match(new RegExp(`\\b${k}\\s*:\\s*'([^']*)'`));
        assert.ok(m, `${f} harus punya key ${k}`);
        assert.ok(!/\b(SST|PPN|PB1)\b/i.test(m[1]), `${f} key ${k} harus netral negara, dapat: "${m[1]}"`);
      }
    }
  });

  t('3. UI bos.js merender pengaturan terkunci sesuai negara ID dan MY tanpa bocor negara sebelah', async () => {
    const bosSrc = loadFile('bos.js');
    const bahasaCoreSrc = loadFile('bahasa-core.js');
    const fns = [
      '_getNegaraConfigBos',
      'renderPajakOptionsBos',
      '_getNegaraKodeGatewayBos',
      '_getGatewayListForNegaraBos',
      '_getDefaultGatewayForNegaraBos',
      'renderGatewayProviderOptionsBos',
      'renderTimezoneOptionsBos',
      'terapkanDindingNegaraBos',
    ].map((n) => extractFunction(bosSrc, n)).join('\n');

    function makeEl(id) {
      return { id, innerHTML: '', textContent: '', value: '', placeholder: '', options: [] };
    }

    const runFor = (negaraKode) => {
      const els = {};
      const getEl = (id) => {
        if (!els[id]) els[id] = makeEl(id);
        return els[id];
      };
      const sandbox = {
        window: {},
        document: {
          getElementById: getEl,
          addEventListener() {},
          querySelectorAll() { return []; },
        },
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        navigator: { language: 'ms-MY' },
        location: { search: '', pathname: '/bos.html' },
        KODE: 'TEST-1',
        negaraAktifBos: { negara: negaraKode },
        _gwConfigState: { loaded: true, negara: negaraKode, provider: '' },
        TT: (_k, d) => d,
        esc: (s) => String(s),
        escAttr: (s) => String(s),
        renderCabangNegaraInfoBos() {},
        console,
      };
      sandbox.window = sandbox;
      sandbox.window.tampilMataUangBos = () => {};
      vm.runInNewContext(bahasaCoreSrc, sandbox);
      vm.runInNewContext(fns, sandbox);
      sandbox.terapkanDindingNegaraBos(negaraKode);
      return els;
    };

    const idEls = runFor('ID');
    assert.ok(idEls.negaraWarungLocked.textContent.includes('Indonesia') && idEls.negaraWarungLocked.textContent.includes('+62'));
    assert.ok(idEls.gwProvider.innerHTML.includes('value="midtrans"') && idEls.gwProvider.innerHTML.includes('value="xendit"'));
    assert.ok(!/billplz|toyyibpay|beda negara/i.test(idEls.gwProvider.innerHTML));
    assert.ok(idEls.pajakMode.innerHTML.includes('value="id"') && idEls.pajakMode.innerHTML.includes('value="auto"') && idEls.pajakMode.innerHTML.includes('value="custom"'));
    assert.ok(!/value="ms"|SST/i.test(idEls.pajakMode.innerHTML));
    assert.ok(idEls.tzWarungSelect.innerHTML.includes('Asia/Jakarta') && idEls.tzWarungSelect.innerHTML.includes('Asia/Makassar') && idEls.tzWarungSelect.innerHTML.includes('Asia/Jayapura'));
    assert.ok(!/Kuala_Lumpur/i.test(idEls.tzWarungSelect.innerHTML));
    assert.ok(/BCA/i.test(idEls.inBank.placeholder));
    assert.ok(/0812/.test(idEls.supHpInput.placeholder));

    const myEls = runFor('MY');
    assert.ok(myEls.negaraWarungLocked.textContent.includes('Malaysia') && myEls.negaraWarungLocked.textContent.includes('+60'));
    assert.ok(myEls.gwProvider.innerHTML.includes('value="billplz"') && myEls.gwProvider.innerHTML.includes('value="toyyibpay"'));
    assert.ok(!/midtrans|xendit|beda negara/i.test(myEls.gwProvider.innerHTML));
    assert.ok(myEls.pajakMode.innerHTML.includes('value="ms"') && myEls.pajakMode.innerHTML.includes('value="auto"') && myEls.pajakMode.innerHTML.includes('value="custom"'));
    assert.ok(!/value="id"|Pajak Restoran|PB1/i.test(myEls.pajakMode.innerHTML));
    assert.ok(myEls.tzWarungSelect.innerHTML.includes('Asia/Kuala_Lumpur'));
    assert.ok(!/Jakarta|Makassar|Jayapura/i.test(myEls.tzWarungSelect.innerHTML));
    assert.ok(!/BCA/i.test(myEls.inBank.placeholder));
  });

  t('4. Dinding server menolak gateway, mode pajak, dan zona waktu negara sebelah (400)', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'WALL-ID');
    seedLicense(sqlite, 'WALL-MY');
    await tokoMod.setShopNegara(env, 'WALL-ID', 'ID', { applyPreset: true });
    await tokoMod.setShopNegara(env, 'WALL-MY', 'MY', { applyPreset: true });
    const tokId = await makeSession(env, 'WALL-ID', 'bos');
    const tokMy = await makeSession(env, 'WALL-MY', 'bos');

    // Gateway lintas negara -> 400 GATEWAY_NEGARA_MISMATCH
    for (const badProv of ['billplz', 'toyyibpay']) {
      const r = await reqJson(worker, env, 'POST', '/api/gateway/config/save', {
        token: tokId,
        body: { kode_warung: 'WALL-ID', provider: badProv, mode: 'sandbox', aktif: false },
      });
      assert.strictEqual(r.status, 400, `ID simpan ${badProv} harus 400`);
      assert.strictEqual(r.data.code, 'GATEWAY_NEGARA_MISMATCH');
    }
    for (const badProv of ['midtrans', 'xendit']) {
      const r = await reqJson(worker, env, 'POST', '/api/gateway/config/save', {
        token: tokMy,
        body: { kode_warung: 'WALL-MY', provider: badProv, mode: 'sandbox', aktif: false },
      });
      assert.strictEqual(r.status, 400, `MY simpan ${badProv} harus 400`);
      assert.strictEqual(r.data.code, 'GATEWAY_NEGARA_MISMATCH');
    }

    // Pajak mode lintas negara -> 400 PAJAK_MODE_NEGARA_MISMATCH
    const badPjkId = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokId,
      body: { kode_warung: 'WALL-ID', keyPrefix: 'pajak', data: { mode: 'ms', pajakPersen: 6 } },
    });
    assert.strictEqual(badPjkId.status, 400);
    assert.strictEqual(badPjkId.data.code, 'PAJAK_MODE_NEGARA_MISMATCH');

    const badPjkMy = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokMy,
      body: { kode_warung: 'WALL-MY', keyPrefix: 'pajak', data: { mode: 'id', pajakPersen: 10 } },
    });
    assert.strictEqual(badPjkMy.status, 400);
    assert.strictEqual(badPjkMy.data.code, 'PAJAK_MODE_NEGARA_MISMATCH');

    const okPjkId = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokId,
      body: { kode_warung: 'WALL-ID', keyPrefix: 'pajak', data: { mode: 'id', pajakPersen: 10 } },
    });
    assert.strictEqual(okPjkId.status, 200);

    // Timezone lintas negara -> 400 TIMEZONE_NEGARA_MISMATCH; ID terima WIB/WITA/WIT
    for (const badTz of ['Asia/Kuala_Lumpur', 'Asia/Singapore']) {
      const r = await reqJson(worker, env, 'POST', '/api/setting/set', {
        token: tokId,
        body: { kode_warung: 'WALL-ID', keyPrefix: 'tz', data: { tz: badTz } },
      });
      assert.strictEqual(r.status, 400, `ID simpan ${badTz} harus 400`);
      assert.strictEqual(r.data.code, 'TIMEZONE_NEGARA_MISMATCH');
    }
    for (const okTz of ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']) {
      const r = await reqJson(worker, env, 'POST', '/api/setting/set', {
        token: tokId,
        body: { kode_warung: 'WALL-ID', keyPrefix: 'tz', data: { tz: okTz } },
      });
      assert.strictEqual(r.status, 200, `ID simpan ${okTz} harus 200`);
    }
    const badTzMy = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokMy,
      body: { kode_warung: 'WALL-MY', keyPrefix: 'tz', data: { tz: 'Asia/Jakarta' } },
    });
    assert.strictEqual(badTzMy.status, 400);
    assert.strictEqual(badTzMy.data.code, 'TIMEZONE_NEGARA_MISMATCH');
  });

  t('5. Bos tidak bisa mengubah negara meski belum ada transaksi; admin koreksi berhasil sebelum transaksi dan ditolak sesudah transaksi', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'LOCK-N1');
    await tokoMod.setShopNegara(env, 'LOCK-N1', 'MY', { applyPreset: true });
    const tokBos = await makeSession(env, 'LOCK-N1', 'bos');

    // Bos via /api/negara/set -> 409 NEGARA_LOCKED
    const rBos = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tokBos,
      body: { kode_warung: 'LOCK-N1', negara: 'ID', apply_preset: true },
    });
    assert.strictEqual(rBos.status, 409);
    assert.strictEqual(rBos.data.code, 'NEGARA_LOCKED');

    // Bos via /api/setting/set keyPrefix: 'negara' -> 409 NEGARA_LOCKED
    const rSet = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tokBos,
      body: { kode_warung: 'LOCK-N1', keyPrefix: 'negara', data: { negara: 'ID' } },
    });
    assert.strictEqual(rSet.status, 409);
    assert.strictEqual(rSet.data.code, 'NEGARA_LOCKED');

    // Admin tanpa token -> 401
    const unauth = await reqJson(worker, env, 'POST', '/api/admin/negara/koreksi', {
      body: { kode_warung: 'LOCK-N1', negara: 'ID', alasan: 'Salah pilih' },
    });
    assert.strictEqual(unauth.status, 401);

    const admTok = await loginAdmin(worker, env);
    // Admin tanpa alasan -> 400
    const noReason = await reqJson(worker, env, 'POST', '/api/admin/negara/koreksi', {
      adminToken: admTok,
      body: { kode_warung: 'LOCK-N1', negara: 'ID', alasan: '' },
    });
    assert.strictEqual(noReason.status, 400);

    // Admin koreksi sebelum ada transaksi -> 200 & semua preset ikut berubah + log audit
    const okKor = await reqJson(worker, env, 'POST', '/api/admin/negara/koreksi', {
      adminToken: admTok,
      body: { kode_warung: 'LOCK-N1', negara: 'ID', alasan: 'Salah klik saat pendaftaran', oleh: 'Support Rani' },
    });
    assert.strictEqual(okKor.status, 200, JSON.stringify(okKor.data));
    assert.strictEqual(getSettingJson(sqlite, 'negara_LOCK-N1').negara, 'ID');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_LOCK-N1'), { simbol: 'Rp', sen: '0' });
    assert.strictEqual(getSettingJson(sqlite, 'tz_LOCK-N1').tz, 'Asia/Jakarta');
    assert.strictEqual(getSettingJson(sqlite, 'pajak_LOCK-N1').mode, 'id');
    const gwKor = sqlite.prepare('SELECT provider, aktif FROM payment_gateway_config WHERE kedai = ?').get('LOCK-N1');
    assert.strictEqual(gwKor.provider, 'midtrans');
    assert.strictEqual(gwKor.aktif, 0);

    const logRow = sqlite.prepare("SELECT * FROM logs WHERE kedai = 'LOCK-N1' AND aksi = 'ADMIN_KOREKSI_NEGARA'").get();
    assert.ok(logRow, 'Log ADMIN_KOREKSI_NEGARA wajib tercatat');
    assert.strictEqual(logRow.oleh, 'Support Rani');
    assert.strictEqual(logRow.dari, 'MY');
    assert.strictEqual(logRow.ke, 'ID');

    // Setelah ada order, admin pun ditolak 409 NEGARA_LOCKED dan settings tidak berubah
    const now = new Date().toISOString();
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, mata_uang, created_at, updated_at)
       VALUES ('ord_lock_n1', 'LOCK-N1', '1', 'Nasi Goreng', 1, 'selesai', '25000', '25000', 'IDR', ?, ?)`
    ).run(now, now);

    const blockedKor = await reqJson(worker, env, 'POST', '/api/admin/negara/koreksi', {
      adminToken: admTok,
      body: { kode_warung: 'LOCK-N1', negara: 'MY', alasan: 'Coba ubah setelah transaksi', oleh: 'Support Rani' },
    });
    assert.strictEqual(blockedKor.status, 409);
    assert.strictEqual(blockedKor.data.code, 'NEGARA_LOCKED');
    assert.strictEqual(getSettingJson(sqlite, 'negara_LOCK-N1').negara, 'ID');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_LOCK-N1'), { simbol: 'Rp', sen: '0' });
  });

  t('6. Konfirmasi ganda negara pada masuk.html (sebelum OTP daftar) dan admin_perpanjang.html (sebelum create)', async () => {
    const masukHtml = loadFile('masuk.html');
    assert.ok(masukHtml.includes('id="modalKonfirmasiNegaraDaftar"'));
    assert.ok(masukHtml.includes('tidak dapat diubah'));
    assert.ok(masukHtml.includes('tidak boleh ditukar'));
    assert.ok(masukHtml.includes('cannot be changed'));

    const masukScriptMatch = masukHtml.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
    assert.ok(masukScriptMatch, 'Blok script masuk.html tidak ditemukan');
    let otpCalls = 0;
    const masukEls = {
      emailDaftar: { value: 'baru@warung.id' },
      emailMasuk: { value: 'lama@warung.id' },
      negaraDaftar: { value: 'ID' },
      namaWarung: { value: 'Warung Nusantara' },
      pinBosDaftar: { value: '1234' },
      pesan: { textContent: '', className: '' },
      konfNegDaftarJudul: { textContent: '' },
      konfNegDaftarIsi: { textContent: '' },
      btnBatalNegDaftar: { textContent: '' },
      btnYaNegDaftar: { textContent: '' },
      modalKonfirmasiNegaraDaftar: { style: { display: 'none' } },
      otp: { value: '' },
      otpHelp: { style: { display: 'none' }, textContent: '' },
    };
    const masukCtx = {
      window: {},
      document: {
        getElementById: (id) => masukEls[id] || { value: '', textContent: '', className: '', style: {}, disabled: false, classList: { add() {}, remove() {}, toggle() {} } },
        addEventListener() {},
        querySelectorAll() { return []; },
      },
      localStorage: { getItem: (k) => (k === 'bahasa_hp' ? 'id' : null), setItem() {}, removeItem() {} },
      navigator: { language: 'id-ID' },
      location: { search: '', href: '' },
      OTP: { async kirimOTP() { otpCalls++; return { ok: true }; } },
      setTimeout,
      clearTimeout,
      console,
    };
    masukCtx.window = masukCtx;
    vm.runInNewContext(masukScriptMatch[1], masukCtx);

    await masukCtx.kirimOTP('daftar');
    assert.strictEqual(otpCalls, 0, 'OTP tidak boleh terkirim sebelum konfirmasi negara');
    assert.strictEqual(masukEls.modalKonfirmasiNegaraDaftar.style.display, 'flex');
    assert.ok(masukEls.konfNegDaftarIsi.textContent.includes('Indonesia'));
    assert.ok(masukEls.konfNegDaftarIsi.textContent.includes('tidak dapat diubah'));

    masukCtx.konfirmasiNegaraDaftarDanKirimOtp();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(otpCalls, 1, 'OTP baru terkirim setelah tombol konfirmasi diklik');

    // Login OTP lama tidak memunculkan modal konfirmasi negara
    masukEls.modalKonfirmasiNegaraDaftar.style.display = 'none';
    await masukCtx.kirimOTP('masuk');
    assert.strictEqual(masukEls.modalKonfirmasiNegaraDaftar.style.display, 'none');
    assert.strictEqual(otpCalls, 2);

    // Admin create license confirmation
    const adminHtml = loadFile('admin_perpanjang.html');
    assert.ok(adminHtml.includes('id="modalKonfirmasiNegaraAdmin"'));
    assert.ok(adminHtml.includes('tidak dapat diubah'));
    const adminFns = [
      extractFunction(adminHtml, 'tutupKonfirmasiNegaraAdmin'),
      extractFunction(adminHtml, 'konfirmasiBuatLisensiAdmin'),
      extractFunction(adminHtml, 'buatLisensi'),
    ].join('\n');
    let adminCreateCalls = 0;
    const adminEls = {
      newKode: { value: 'KM-TEST-01' },
      newNama: { value: 'Warung Baru' },
      newNegara: { value: 'MY' },
      newTanggal: { value: '2028-12-31' },
      newTier: { value: 'RM 59' },
      newPeriode: { value: 'bulanan' },
      konfNegAdminIsi: { textContent: '' },
      btnYaNegAdmin: { textContent: '' },
      modalKonfirmasiNegaraAdmin: { style: { display: 'none' } },
    };
    const adminCtx = {
      _pendingBuatLisensiAdmin: null,
      document: { getElementById: (id) => adminEls[id] || null },
      setPesan() {},
      refreshSemuaAdmin() {},
      async adminPost(url) {
        if (url === '/api/admin/license/create') adminCreateCalls++;
        return { ok: true, status: 200, data: { ok: true } };
      },
    };
    vm.runInNewContext('var _pendingBuatLisensiAdmin = null;\n' + adminFns, adminCtx);

    await adminCtx.buatLisensi();
    assert.strictEqual(adminCreateCalls, 0, 'API create lisensi tidak boleh dipanggil sebelum konfirmasi');
    assert.strictEqual(adminEls.modalKonfirmasiNegaraAdmin.style.display, 'flex');
    assert.ok(adminEls.konfNegAdminIsi.textContent.includes('Malaysia'));
    assert.ok(adminEls.konfNegAdminIsi.textContent.includes('tidak dapat diubah'));

    await adminCtx.konfirmasiBuatLisensiAdmin();
    assert.strictEqual(adminCreateCalls, 1, 'API create lisensi dipanggil setelah konfirmasi');
  });

  t('7. Kunci mata uang 4B (CURRENCY_LOCKED) tetap utuh saat ada data keuangan', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'CUR4B');
    const now = new Date().toISOString();
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('mu_4b', 'mata_uang_CUR4B', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    sqlite.prepare(
      `INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, mata_uang, created_at, updated_at)
       VALUES ('ord_4b', 'CUR4B', '1', 'Kopi', 1, 'selesai', '5', '5', 'MYR', ?, ?)`
    ).run(now, now);
    const tok = await makeSession(env, 'CUR4B', 'bos');

    const res = await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'CUR4B', keyPrefix: 'mata_uang', data: { simbol: 'Rp', sen: '0' } },
    });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.data.code, 'MATA_UANG_LOCKED');
    assert.deepStrictEqual(getSettingJson(sqlite, 'mata_uang_CUR4B'), { simbol: 'RM', sen: '2' });
  });

  let passed = 0;
  for (const tc of tests) {
    await tc.fn();
    passed += 1;
    console.log('PASS:', tc.name);
  }
  console.log(`\nHASIL perbaikan-4f1-dinding-negara: ${passed}/${tests.length} lulus`);
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
