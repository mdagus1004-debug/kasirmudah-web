const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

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

async function callWorker(worker, env, pathname, { method = 'POST', body = null, token = '' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
    headers['X-Shop-Token'] = token;
  }
  const req = new Request('https://kasirmudah.app' + pathname, {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const res = await worker.fetch(req, env, { waitUntil(p) { Promise.resolve(p).catch(() => {}); } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, text, json };
}

function applyAllMigrations(sqlite) {
  const migDir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.includes('0017_einvoice_myinvois.sql'), 'Migrasi 0017_einvoice_myinvois.sql harus ada');
  for (const f of files) {
    sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
}

async function seedShop(sqlite, hashPin, kode, nama, { negara = 'MY', tz = 'Asia/Kuala_Lumpur' } = {}) {
  const now = new Date().toISOString();
  const pinBos = await hashPin('1234');
  const pinKasir = await hashPin('2222');
  const currency = negara === 'ID'
    ? { simbol: 'Rp', kode: 'IDR', sen: 0 }
    : { simbol: 'RM', kode: 'MYR', sen: 2 };
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, kode.toLowerCase() + '@test.local', pinBos, '2099-12-31', 'PRO', 'bulanan', now, now);
  sqlite.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('st_kasir_' + kode, kode, 'Kasir ' + kode, 'Kasir', pinKasir, '', now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_tz_' + kode, 'tz_' + kode, JSON.stringify({ tz }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_neg_' + kode, 'negara_' + kode, JSON.stringify({ negara }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_cur_' + kode, 'mata_uang_' + kode, JSON.stringify(currency), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_pjk_' + kode, 'pajak_' + kode, JSON.stringify({ aktif: true, persen: negara === 'ID' ? 10 : 6, label: negara === 'ID' ? 'Pajak Restoran' : 'SST' }), now, now);
}

async function loginRole(worker, env, kode, role, pin) {
  const body = { kode_warung: kode, peran: role, pin };
  if (role !== 'bos') body.nama = 'Kasir ' + kode;
  const res = await callWorker(worker, env, '/api/auth/login-pin', { body });
  assert.strictEqual(res.status, 200, `Login ${kode}/${role} gagal: ${res.text}`);
  return res.json.token;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCsvRows(csvText) {
  const clean = String(csvText || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.length > 0);
  if (!lines.length) return { headers: [], rows: [] };
  const headers = parseCsvLine(lines[0]);
  const rows = lines.slice(1).map((l) => {
    const vals = parseCsvLine(l);
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] !== undefined ? vals[i] : ''; });
    return obj;
  });
  return { headers, rows };
}

function loadKamus() {
  const src = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const ctx = {
    window: {},
    localStorage: { getItem: () => 'ms', setItem: () => {} },
    document: { querySelectorAll: () => [], getElementById: () => null, addEventListener: () => {}, readyState: 'loading', documentElement: { lang: 'ms' } },
    console,
  };
  ctx.window = ctx;
  vm.runInNewContext(src, ctx);
  return ctx.KAMUS_KASIRMUDAH;
}

async function run() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const authMod = await import(pathToFileURL(path.join(ROOT, 'worker/auth.mjs')).href);
  const einvMod = await import(pathToFileURL(path.join(ROOT, 'worker/einvoice.mjs')).href);
  const myinvoisMod = await import(pathToFileURL(path.join(ROOT, 'worker/einvoice-myinvois.mjs')).href);
  const worker = workerMod.default;
  const hashPin = authMod.hashPin;

  const sqlite = new DatabaseSync(':memory:');
  applyAllMigrations(sqlite);

  const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('einvoice_myinvois_config','einvoice_submissions')").all().map((r) => r.name).sort();
  assert.deepStrictEqual(tables, ['einvoice_myinvois_config', 'einvoice_submissions'], 'Tabel migrasi 0017 harus terbentuk');

  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    CACHE: makeMockKv(),
    JWT_SECRET: 'test-secret-paket-c-einvoice-987654',
    GATEWAY_ENC_KEY: 'test-gateway-enc-key-paket-c-0123456789abcdef',
  };

  await seedShop(sqlite, hashPin, 'PKCMY', 'Kedai Kopi MY', { negara: 'MY', tz: 'Asia/Kuala_Lumpur' });
  await seedShop(sqlite, hashPin, 'PKCID', 'Warung Nusantara ID', { negara: 'ID', tz: 'Asia/Jakarta' });
  const tokBosMy = await loginRole(worker, env, 'PKCMY', 'bos', '1234');
  const tokKasirMy = await loginRole(worker, env, 'PKCMY', 'kasir', '2222');
  const tokBosId = await loginRole(worker, env, 'PKCID', 'bos', '1234');

  // TES 1: Validasi format TIN (MY) dan NPWP (ID)
  for (const okTin of ['C12345678900', 'IG12345678090', 'CS12345678090']) {
    assert.strictEqual(myinvoisMod.validateMalaysiaTin(okTin).ok, true, `TIN valid ditolak: ${okTin}`);
  }
  for (const badTin of ['12345', 'Z999', 'C123']) {
    assert.strictEqual(myinvoisMod.validateMalaysiaTin(badTin).ok, false, `TIN invalid lolos: ${badTin}`);
  }
  for (const okNpwp of ['01.234.567.8-901.000', '012345678901000', '1234567890123456']) {
    assert.strictEqual(myinvoisMod.validateIndonesiaNpwp(okNpwp).ok, true, `NPWP valid ditolak: ${okNpwp}`);
  }
  for (const badNpwp of ['12345', '12345678901234567', 'ABC123456789012']) {
    assert.strictEqual(myinvoisMod.validateIndonesiaNpwp(badNpwp).ok, false, `NPWP invalid lolos: ${badNpwp}`);
  }

  // Simpan TIN/NPWP invalid via API -> ditolak 400
  let res = await callWorker(worker, env, '/api/einvoice/config-save', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', my: { tin: 'Z999', ssm_brn: '202001012345' } },
  });
  assert.strictEqual(res.status, 400, 'TIN invalid harus ditolak 400');

  res = await callWorker(worker, env, '/api/einvoice/config-save', {
    token: tokBosId,
    body: { kode_warung: 'PKCID', id: { npwp: '12345', pkp: true } },
  });
  assert.strictEqual(res.status, 400, 'NPWP invalid harus ditolak 400');

  // Data lama invalid tidak dihapus & mengembalikan tax_id_warning
  const nowIso = new Date().toISOString();
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'legacy_my_tax',
    'einvoice_pajak_PKCMY',
    JSON.stringify({ my: { tin: 'OLD-BAD-TIN', ssm_brn: '202001012345', sst_no: '' }, id: { npwp: '', pkp: false } }),
    nowIso,
    nowIso
  );
  res = await callWorker(worker, env, '/api/einvoice/config-get', { token: tokBosMy, body: { kode_warung: 'PKCMY' } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.pajak_identitas.my.tin, 'OLD-BAD-TIN', 'TIN lama invalid tidak boleh dihapus');
  assert.ok(res.json.tax_id_warning && res.json.tax_id_warning.valid === false, 'tax_id_warning harus muncul untuk TIN lama invalid');

  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'legacy_id_tax',
    'einvoice_pajak_PKCID',
    JSON.stringify({ my: { tin: '', ssm_brn: '', sst_no: '' }, id: { npwp: 'LEGACY-NPWP', pkp: true } }),
    nowIso,
    nowIso
  );
  res = await callWorker(worker, env, '/api/einvoice/config-get', { token: tokBosId, body: { kode_warung: 'PKCID' } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.pajak_identitas.id.npwp, 'LEGACY-NPWP', 'NPWP lama invalid tidak boleh dihapus');
  assert.ok(res.json.tax_id_warning && res.json.tax_id_warning.valid === false, 'tax_id_warning harus muncul untuk NPWP lama invalid');

  // Simpan TIN & NPWP valid
  res = await callWorker(worker, env, '/api/einvoice/config-save', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', my: { tin: 'C12345678900', ssm_brn: '202001012345', sst_no: 'W10-2401-32000001' } },
  });
  assert.strictEqual(res.status, 200, 'TIN valid harus tersimpan');
  res = await callWorker(worker, env, '/api/einvoice/config-save', {
    token: tokBosId,
    body: { kode_warung: 'PKCID', id: { npwp: '01.234.567.8-901.000', pkp: true } },
  });
  assert.strictEqual(res.status, 200, 'NPWP valid harus tersimpan');
  console.log('✓ TES 1 lulus: validasi format TIN/NPWP + peringatan data lama');

  // TES 2: Konfigurasi MyInvois terenkripsi, bawaan sandbox, MY only, bos only
  res = await callWorker(worker, env, '/api/einvoice/myinvois-config-get', { token: tokKasirMy, body: { kode_warung: 'PKCMY' } });
  assert.strictEqual(res.status, 403, 'Kasir tidak boleh akses config MyInvois');

  res = await callWorker(worker, env, '/api/einvoice/myinvois-config-get', { token: tokBosMy, body: { kode_warung: 'PKCMY' } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.config.mode, 'sandbox', 'Mode bawaan harus sandbox');
  assert.strictEqual(res.json.config.terkonfigurasi, false);

  res = await callWorker(worker, env, '/api/einvoice/myinvois-config-save', {
    token: tokBosId,
    body: { kode_warung: 'PKCID', client_id: 'abc', client_secret: 'xyz', tin: 'C12345678900' },
  });
  assert.strictEqual(res.status, 400, 'Toko ID tidak boleh konfigurasi API MyInvois');

  const rawClientId = 'myinvois-cid-SECRET-9988';
  const rawClientSecret = 'myinvois-sec-TOPSECRET-7766';
  res = await callWorker(worker, env, '/api/einvoice/myinvois-config-save', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', mode: 'sandbox', tin: 'C12345678900', client_id: rawClientId, client_secret: rawClientSecret },
  });
  assert.strictEqual(res.status, 200, `Simpan config MyInvois gagal: ${res.text}`);
  assert.strictEqual(res.json.config.has_client_id, true);
  assert.strictEqual(res.json.config.has_client_secret, true);
  assert.strictEqual(res.json.config.terkonfigurasi, true);
  assert.strictEqual(res.text.includes(rawClientId), false, 'Client ID mentah tidak boleh bocor ke response');
  assert.strictEqual(res.text.includes(rawClientSecret), false, 'Client Secret mentah tidak boleh bocor ke response');
  assert.ok(String(res.json.config.signature_note || '').includes('.p12'), 'Catatan tanda tangan digital v1.1 harus ada');

  const dbCfg = sqlite.prepare('SELECT client_id_enc, client_secret_enc, mode FROM einvoice_myinvois_config WHERE kedai = ?').get('PKCMY');
  assert.ok(dbCfg.client_id_enc && !dbCfg.client_id_enc.includes(rawClientId), 'client_id harus terenkripsi di DB');
  assert.ok(dbCfg.client_secret_enc && !dbCfg.client_secret_enc.includes(rawClientSecret), 'client_secret harus terenkripsi di DB');

  // Update mode ke production tanpa isi ulang secret -> secret tetap terjaga
  res = await callWorker(worker, env, '/api/einvoice/myinvois-config-save', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', mode: 'production', tin: 'C12345678900' },
  });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.config.mode, 'production');
  assert.strictEqual(res.json.config.has_client_id, true);
  assert.strictEqual(res.json.config.has_client_secret, true);
  // Kembalikan ke sandbox untuk mock test
  await callWorker(worker, env, '/api/einvoice/myinvois-config-save', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', mode: 'sandbox', tin: 'C12345678900' },
  });
  console.log('✓ TES 2 lulus: konfigurasi MyInvois terenkripsi, tidak bocor, MY only');

  // Seed orders MY & ID
  sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, qty, total, bayar, status, lunas_at, created_at, updated_at, no_struk, pajak_sen, pajak_label, pajak_persen, einvoice_minta, einvoice_wajib, einvoice_pembeli_json)
    VALUES
      ('o_my_1', 'PKCMY', '1', 'Nasi Lemak', 2, 21.20, 'Tunai', 'selesai', '2026-11-10T05:00:00.000Z', '2026-11-10T04:50:00.000Z', '2026-11-10T05:00:00.000Z', 'INV-0001', 120, 'SST', 6, 1, 0, '{"nama":"Ali Sdn Bhd","tax_id":"C99999999000","alamat":"KL","hp":"0123456789"}'),
      ('o_my_2', 'PKCMY', '2', 'Teh Tarik', 1, 5.30, 'QR', 'selesai', '2026-11-15T06:00:00.000Z', '2026-11-15T05:55:00.000Z', '2026-11-15T06:00:00.000Z', 'INV-0002', 30, 'SST', 6, 0, 0, ''),
      ('o_my_unpaid', 'PKCMY', '3', 'Mee Goreng', 1, 10.00, '', 'baru', '', '2026-11-12T06:00:00.000Z', '2026-11-12T06:00:00.000Z', 'INV-0003', 0, 'SST', 0, 0, 0, ''),
      ('o_my_out', 'PKCMY', '4', 'Kopi O', 1, 3.00, 'Tunai', 'selesai', '2026-10-05T04:00:00.000Z', '2026-10-05T03:55:00.000Z', '2026-10-05T04:00:00.000Z', 'INV-0000', 0, 'SST', 0, 0, 0, ''),
      ('o_id_1', 'PKCID', '1', 'Soto Ayam', 2, 55000, 'QRIS', 'selesai', '2026-11-11T05:00:00.000Z', '2026-11-11T04:50:00.000Z', '2026-11-11T05:00:00.000Z', 'INV-0001', 5000, 'Pajak Restoran', 10, 1, 0, '{"nama":"PT Maju","tax_id":"02.345.678.9-012.000","alamat":"Jakarta","hp":"08123456789"}'),
      ('o_id_unpaid', 'PKCID', '2', 'Es Teh', 1, 5000, '', 'baru', '', '2026-11-12T05:00:00.000Z', '2026-11-12T05:00:00.000Z', 'INV-0002', 0, 'Pajak Restoran', 0, 0, 0, '')
  `).run();

  // TES 3: Mock OAuth gagal -> gagal terkirim, secret ter-redact, retry berhasil, duplikat 409, unpaid 400
  const origFetch = global.fetch;
  let fetchCalls = [];
  try {
    // 3a. Transaksi belum lunas ditolak 400
    res = await callWorker(worker, env, '/api/einvoice/myinvois-send', {
      token: tokBosMy,
      body: { kode_warung: 'PKCMY', no_struk: 'INV-0003' },
    });
    assert.strictEqual(res.status, 400, 'Transaksi belum lunas harus ditolak 400');

    // 3b. Toko ID ditolak kirim API MyInvois
    res = await callWorker(worker, env, '/api/einvoice/myinvois-send', {
      token: tokBosId,
      body: { kode_warung: 'PKCID', no_struk: 'INV-0001' },
    });
    assert.strictEqual(res.status, 400, 'Toko ID tidak boleh kirim ke MyInvois');

    // 3c. OAuth gagal (mengembalikan secret di pesan error untuk menguji redaksi)
    fetchCalls = [];
    global.fetch = async (url, opts = {}) => {
      fetchCalls.push({ url: String(url), opts });
      return new Response(JSON.stringify({ error_description: 'Invalid secret ' + rawClientSecret }), { status: 401 });
    };
    res = await callWorker(worker, env, '/api/einvoice/myinvois-send', {
      token: tokBosMy,
      body: { kode_warung: 'PKCMY', no_struk: 'INV-0001' },
    });
    assert.strictEqual(res.status, 502, 'OAuth gagal harus return 502');
    assert.strictEqual(res.json.submission.status, 'failed');
    assert.strictEqual(res.text.includes(rawClientSecret), false, 'Secret tidak boleh bocor di error OAuth');
    assert.strictEqual(sqlite.prepare('SELECT status FROM orders WHERE id = ?').get('o_my_1').status, 'selesai', 'Transaksi harus tetap utuh');

    // 3d. Retry manual sukses: OAuth -> submit v1.0 -> details longId
    fetchCalls = [];
    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      fetchCalls.push({ url: u, opts });
      if (u.endsWith('/connect/token')) {
        assert.ok(u.startsWith('https://preprod-api.myinvois.hasil.gov.my/'), 'Harus pakai endpoint sandbox');
        assert.ok(String(opts.body).includes('grant_type=client_credentials'));
        return new Response(JSON.stringify({ access_token: 'mock-tok-123', expires_in: 3600, token_type: 'Bearer' }), { status: 200 });
      }
      if (u.endsWith('/api/v1.0/documentsubmissions')) {
        const parsed = JSON.parse(opts.body);
        assert.strictEqual(parsed.documents[0].codeNumber, 'INV-0001');
        assert.ok(parsed.documents[0].documentHash && parsed.documents[0].documentHash.length === 64);
        return new Response(JSON.stringify({
          submissionUid: 'SUB-UID-001',
          acceptedDocuments: [{ uuid: 'UUID-MY-0001', invoiceCodeNumber: 'INV-0001' }],
          rejectedDocuments: [],
        }), { status: 202 });
      }
      if (u.includes('/api/v1.0/documents/UUID-MY-0001/details')) {
        return new Response(JSON.stringify({ status: 'Valid', longId: 'LONG-999' }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };
    res = await callWorker(worker, env, '/api/einvoice/myinvois-send', {
      token: tokBosMy,
      body: { kode_warung: 'PKCMY', no_struk: 'INV-0001' },
    });
    assert.strictEqual(res.status, 200, `Retry MyInvois harus sukses: ${res.text}`);
    assert.strictEqual(res.json.submission.status, 'valid');
    assert.strictEqual(res.json.submission.uuid, 'UUID-MY-0001');
    assert.strictEqual(res.json.submission.submission_uid, 'SUB-UID-001');
    assert.strictEqual(res.json.submission.validation_url, 'https://preprod.myinvois.hasil.gov.my/UUID-MY-0001/share/LONG-999');
    assert.strictEqual(res.json.submission.attempts, 2);

    // 3e. Kirim ulang transaksi yang sudah sukses ditolak 409 tanpa memanggil API lagi
    const prevCalls = fetchCalls.length;
    res = await callWorker(worker, env, '/api/einvoice/myinvois-send', {
      token: tokBosMy,
      body: { kode_warung: 'PKCMY', no_struk: 'INV-0001' },
    });
    assert.strictEqual(res.status, 409, 'Kirim ganda harus ditolak 409');
    assert.strictEqual(fetchCalls.length, prevCalls, 'Kirim ganda tidak boleh memanggil fetch');

    // 3f. Daftar riwayat submissions mengembalikan row INV-0001
    res = await callWorker(worker, env, '/api/einvoice/myinvois-submissions', {
      token: tokBosMy,
      body: { kode_warung: 'PKCMY' },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.rows.length, 1);
    assert.strictEqual(res.json.rows[0].uuid, 'UUID-MY-0001');
  } finally {
    global.fetch = origFetch;
  }
  console.log('✓ TES 3 lulus: OAuth/submit mock, gagal redact & utuh, retry, blokir duplikat & belum lunas');

  // TES 4: Ekspor CSV templat resmi MY (MyInvois) & ID (Coretax) + kolom kosong + rentang tanggal
  res = await callWorker(worker, env, '/api/einvoice/export-template-csv', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', tanggal_awal: '2026-11-20', tanggal_akhir: '2026-11-01' },
  });
  assert.strictEqual(res.status, 400, 'Rentang tanggal terbalik harus ditolak 400');

  // 4a. Sebelum MSIC / Keterangan Usaha / Alamat diisi: tetap sukses tanpa error, email dari profil licenses
  res = await callWorker(worker, env, '/api/einvoice/export-template-csv', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', tanggal_awal: '2026-11-01', tanggal_akhir: '2026-11-30' },
  });
  assert.strictEqual(res.status, 200, `CSV MY (tanpa MSIC) gagal: ${res.text}`);
  assert.strictEqual(res.json.template, 'myinvois');
  assert.deepStrictEqual(res.json.empty_columns, [...einvMod.MYINVOIS_CSV_EMPTY_COLUMNS]);
  const myEmptyParsed = parseCsvRows(res.json.csv);
  assert.strictEqual(myEmptyParsed.rows.length, 2, 'CSV MY hanya boleh memuat 2 transaksi selesai bulan Nov');
  assert.strictEqual(myEmptyParsed.rows[0].Supplier_Email, 'pkcmy@test.local', 'Supplier_Email harus diambil dari licenses.email_pembeli');
  assert.strictEqual(myEmptyParsed.rows[0].Supplier_MSIC_Code, '', 'MSIC belum diisi harus kosong tanpa error');
  assert.strictEqual(myEmptyParsed.rows[0].Supplier_Business_Activity_Desc, '', 'Keterangan Usaha belum diisi harus kosong tanpa error');
  assert.strictEqual(myEmptyParsed.rows[0].Supplier_Address, '', 'Alamat belum diisi harus kosong tanpa error');
  for (const col of einvMod.MYINVOIS_CSV_EMPTY_COLUMNS) {
    assert.strictEqual(myEmptyParsed.rows[0][col], '', `Kolom kosong MyInvois harus blank: ${col}`);
  }

  // 4b. Simpan MSIC, Keterangan Usaha, dan Alamat Toko lalu pastikan muncul di CSV MY
  res = await callWorker(worker, env, '/api/einvoice/config-save', {
    token: tokBosMy,
    body: {
      kode_warung: 'PKCMY',
      my: {
        tin: 'C12345678900',
        ssm_brn: '202001012345',
        sst_no: 'W10-2401-32000001',
        msic_code: '56101',
        business_activity_desc: 'Restoran dan kafe',
        alamat: 'No. 12 Jalan Bukit Bintang, Kuala Lumpur',
      },
    },
  });
  assert.strictEqual(res.status, 200, `Simpan profil MSIC gagal: ${res.text}`);
  assert.strictEqual(res.json.pajak_identitas.my.msic_code, '56101');
  assert.strictEqual(res.json.pajak_identitas.my.business_activity_desc, 'Restoran dan kafe');
  assert.strictEqual(res.json.pajak_identitas.my.alamat, 'No. 12 Jalan Bukit Bintang, Kuala Lumpur');

  // Simpan parsial gaya lama tanpa field baru tidak boleh menghapus MSIC / Keterangan Usaha / Alamat
  res = await callWorker(worker, env, '/api/einvoice/config-save', {
    token: tokBosMy,
    body: {
      kode_warung: 'PKCMY',
      my: { tin: 'C12345678900', ssm_brn: '202001012345', sst_no: 'W10-2401-32000001' },
    },
  });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.json.pajak_identitas.my.msic_code, '56101', 'Simpan parsial tidak boleh menghapus msic_code');
  assert.strictEqual(res.json.pajak_identitas.my.alamat, 'No. 12 Jalan Bukit Bintang, Kuala Lumpur', 'Simpan parsial tidak boleh menghapus alamat');

  res = await callWorker(worker, env, '/api/einvoice/export-template-csv', {
    token: tokBosMy,
    body: { kode_warung: 'PKCMY', tanggal_awal: '2026-11-01', tanggal_akhir: '2026-11-30' },
  });
  assert.strictEqual(res.status, 200, `CSV MY gagal: ${res.text}`);
  const myParsed = parseCsvRows(res.json.csv);
  assert.strictEqual(myParsed.rows.length, 2, 'CSV MY hanya boleh memuat 2 transaksi selesai bulan Nov');
  assert.strictEqual(myParsed.rows[0].Invoice_Number, 'INV-0001');
  assert.strictEqual(myParsed.rows[0].MyInvois_UUID, 'UUID-MY-0001');
  assert.strictEqual(myParsed.rows[0].MyInvois_Status, 'valid');
  assert.strictEqual(myParsed.rows[0].Supplier_Email, 'pkcmy@test.local');
  assert.strictEqual(myParsed.rows[0].Supplier_Address, 'No. 12 Jalan Bukit Bintang, Kuala Lumpur');
  assert.strictEqual(myParsed.rows[0].Supplier_MSIC_Code, '56101');
  assert.strictEqual(myParsed.rows[0].Supplier_Business_Activity_Desc, 'Restoran dan kafe');
  for (const col of einvMod.MYINVOIS_CSV_EMPTY_COLUMNS) {
    assert.strictEqual(myParsed.rows[0][col], '', `Kolom kosong MyInvois harus blank: ${col}`);
  }

  res = await callWorker(worker, env, '/api/einvoice/export-template-csv', {
    token: tokBosId,
    body: { kode_warung: 'PKCID', tanggal_awal: '2026-11-01', tanggal_akhir: '2026-11-30' },
  });
  assert.strictEqual(res.status, 200, `CSV ID gagal: ${res.text}`);
  assert.strictEqual(res.json.template, 'coretax');
  assert.deepStrictEqual(res.json.empty_columns, [...einvMod.CORETAX_CSV_EMPTY_COLUMNS]);
  const idParsed = parseCsvRows(res.json.csv);
  assert.strictEqual(idParsed.rows.length, 1, 'CSV ID hanya boleh memuat 1 transaksi selesai bulan Nov');
  assert.strictEqual(idParsed.rows[0].NPWP_Penjual, '01.234.567.8-901.000');
  assert.strictEqual(idParsed.rows[0].Status_PKP_Penjual, 'PKP');
  assert.strictEqual(idParsed.rows[0].Label_Pajak, 'Pajak Restoran');
  for (const col of einvMod.CORETAX_CSV_EMPTY_COLUMNS) {
    assert.strictEqual(idParsed.rows[0][col], '', `Kolom kosong Coretax harus blank: ${col}`);
  }
  console.log('✓ TES 4 lulus: ekspor CSV templat resmi MyInvois (MY) & Coretax (ID)');

  // TES 5: Terjemahan bahasa-core.js + lang-*.js & elemen UI bos.html
  const kamus = loadKamus();
  const einvKeys = Object.keys(kamus.id).filter((k) => k.startsWith('einv_'));
  for (const k of einvKeys) {
    assert.ok(kamus.ms[k] && String(kamus.ms[k]).trim(), `Key ${k} kosong di ms`);
    assert.ok(kamus.id[k] && String(kamus.id[k]).trim(), `Key ${k} kosong di id`);
    assert.ok(kamus.en[k] && String(kamus.en[k]).trim(), `Key ${k} kosong di en`);
  }
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  for (const id of [
    'einvoiceTaxIdWarning',
    'einvoiceTglAwal',
    'einvoiceTglAkhir',
    'btnEinvoiceTplCsv',
    'einvoiceMyInvoisSection',
    'myinvoisMode',
    'myinvoisClientId',
    'myinvoisClientSecret',
    'myinvoisTin',
    'myinvoisSigNote',
    'myinvoisSubmissionsList',
    'einvoiceIdCsvOnlyNote',
    'einvMyMsic',
    'einvMyBidang',
    'einvMyAlamat',
  ]) {
    assert.ok(bosHtml.includes(`id="${id}"`), `Elemen #${id} wajib ada di bos.html`);
  }
  console.log('✓ TES 5 lulus: bahasa-core.js + lang-*.js (ms/id/en) & elemen UI bos.html lengkap');
  console.log('=== SEMUA TES PAKET C E-INVOICE LULUS (5/5) ===');
}

run().catch((err) => {
  console.error('TES PAKET C GAGAL:', err);
  process.exit(1);
});
