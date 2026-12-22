const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function loadSql(rel) {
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

async function reqJson(worker, env, method, urlPath, { body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Shop-Token'] = token;
  const res = await worker.fetch(
    new Request('https://test.local' + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    env,
    { waitUntil() {} }
  );
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  return { sqlite, env: { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() } };
}

function seedLicense(sqlite, kode, nama = 'Warung Test') {
  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, 'bos@toko.my', '1234', '2029-12-31', 'RM 99', 'bulanan', 'aktif', now, now);
}

let tokSeq = 1;
async function makeSession(env, kode, peran = 'bos', nama = 'Bos') {
  const tok = 'tok_' + kode + '_' + peran + '_' + (tokSeq++);
  await env.ADMIN_KV.put(
    'shop_sess:' + tok,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
  return tok;
}

async function runTests() {
  const worker = (await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href)).default;
  const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
  const loyaltyMod = await import(pathToFileURL(path.join(ROOT, 'worker/loyalty.mjs')).href);

  const tests = [];
  const t = (name, fn) => tests.push({ name, fn });

  t('1. Pilih Malaysia (MY) mengisi otomatis mata uang, zona waktu, pajak SST, gateway Billplz, kode HP +60', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'MY-01');
    const tok = await makeSession(env, 'MY-01', 'bos');
    const now = new Date().toISOString();
    // Persen pajak lama 6% harus dipertahankan, hanya mode label berubah ke 'ms' (SST).
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('s_pjk', 'pajak_MY-01', JSON.stringify({ mode: 'custom', labelCustom: 'GST', pajakPersen: 6, servicePersen: 10, termasukPajak: true, serviceHanyaDineIn: true }), now, now);

    const r = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tok,
      body: { kode_warung: 'MY-01', negara: 'MY' },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.negara, 'MY');
    assert.strictEqual(r.data.kode_hp, '60');
    assert.strictEqual(r.data.inferred, false);

    const mu = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('mata_uang_MY-01').value);
    assert.deepStrictEqual(mu, { simbol: 'RM', sen: '2' });

    const tz = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('tz_MY-01').value);
    assert.strictEqual(tz.tz, 'Asia/Kuala_Lumpur');

    const pjk = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('pajak_MY-01').value);
    assert.strictEqual(pjk.mode, 'ms');
    assert.strictEqual(pjk.pajakPersen, 6);
    assert.strictEqual(pjk.servicePersen, 10);
    assert.strictEqual(pjk.termasukPajak, true);

    const gw = sqlite.prepare('SELECT provider, aktif FROM payment_gateway_config WHERE kedai = ?').get('MY-01');
    assert.strictEqual(gw.provider, 'billplz');
    assert.strictEqual(gw.aktif, 0);
  });

  t('2. Pilih Indonesia (ID) mengisi preset ID & mereset aktif=0 jika gateway sebelumnya aktif beda provider', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'ID-01');
    const tok = await makeSession(env, 'ID-01', 'bos');
    const now = new Date().toISOString();
    sqlite.prepare(
      'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)'
    ).run('gw_1', 'ID-01', 'billplz', 'production', 'enc_k', 'enc_s', '', now);

    const r = await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tok,
      body: { kode_warung: 'ID-01', negara: 'ID' },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.negara, 'ID');
    assert.strictEqual(r.data.kode_hp, '62');
    assert.strictEqual(r.data.applied.gateway_reset_aktif, true);

    const mu = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('mata_uang_ID-01').value);
    assert.deepStrictEqual(mu, { simbol: 'Rp', sen: '0' });

    const tz = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('tz_ID-01').value);
    assert.strictEqual(tz.tz, 'Asia/Jakarta');

    const pjk = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('pajak_ID-01').value);
    assert.strictEqual(pjk.mode, 'id');

    const gw = sqlite.prepare('SELECT provider, aktif FROM payment_gateway_config WHERE kedai = ?').get('ID-01');
    assert.strictEqual(gw.provider, 'midtrans');
    assert.strictEqual(gw.aktif, 0);
  });

  t('3. Pilihan manual setelah pilih negara tidak ditimpa saat /api/negara/get dipanggil', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'MAN-01');
    const tok = await makeSession(env, 'MAN-01', 'bos');

    await reqJson(worker, env, 'POST', '/api/negara/set', {
      token: tok,
      body: { kode_warung: 'MAN-01', negara: 'MY' },
    });
    // Bos ubah manual zona waktu ke Singapore dan simbol mata uang ke S$
    await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'MAN-01', keyPrefix: 'tz', data: { tz: 'Asia/Singapore' } },
    });
    await reqJson(worker, env, 'POST', '/api/setting/set', {
      token: tok,
      body: { kode_warung: 'MAN-01', keyPrefix: 'mata_uang', data: { simbol: 'S$', sen: '2' } },
    });

    const g = await reqJson(worker, env, 'POST', '/api/negara/get', {
      token: tok,
      body: { kode_warung: 'MAN-01' },
    });
    assert.strictEqual(g.status, 200);
    assert.strictEqual(g.data.negara, 'MY');
    assert.strictEqual(g.data.inferred, false);

    const tzAfter = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('tz_MAN-01').value);
    const muAfter = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('mata_uang_MAN-01').value);
    assert.strictEqual(tzAfter.tz, 'Asia/Singapore');
    assert.strictEqual(muAfter.simbol, 'S$');
  });

  t('4. getShopCurrency membaca dari pengaturan mata_uang, bukan dari zona waktu', async () => {
    const { sqlite, env } = createEnv();
    const now = new Date().toISOString();
    // Toko A: zona waktu Kuala Lumpur tapi mata uang Rp -> harus IDR!
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('s1', 'tz_CUR-A', JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('s2', 'mata_uang_CUR-A', JSON.stringify({ simbol: 'Rp', sen: '0' }), now, now);
    assert.strictEqual(await tokoMod.getShopCurrency(env, 'CUR-A'), 'IDR');

    // Toko B: zona waktu Jakarta tapi mata uang RM -> harus MYR!
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('s3', 'tz_CUR-B', JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('s4', 'mata_uang_CUR-B', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);
    assert.strictEqual(await tokoMod.getShopCurrency(env, 'CUR-B'), 'MYR');

    // Toko C: tidak punya mata_uang, fallback ke tz_CUR-C (Asia/Jakarta -> IDR)
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('s5', 'tz_CUR-C', JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);
    assert.strictEqual(await tokoMod.getShopCurrency(env, 'CUR-C'), 'IDR');
  });

  t('5. Kedai lama tanpa negara: ditebak dari mata_uang tanpa mengubah data lain', async () => {
    const { sqlite, env } = createEnv();
    const now = new Date().toISOString();
    seedLicense(sqlite, 'OLD-ID');
    seedLicense(sqlite, 'OLD-MY');
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('old_mu_id', 'mata_uang_OLD-ID', JSON.stringify({ simbol: 'Rp', sen: '0' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('old_tz_id', 'tz_OLD-ID', JSON.stringify({ tz: 'Asia/Makassar' }), now, now);
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('old_mu_my', 'mata_uang_OLD-MY', JSON.stringify({ simbol: 'RM', sen: '2' }), now, now);

    const tokId = await makeSession(env, 'OLD-ID', 'bos');
    const tokMy = await makeSession(env, 'OLD-MY', 'bos');

    const resId = await reqJson(worker, env, 'POST', '/api/negara/get', {
      token: tokId,
      body: { kode_warung: 'OLD-ID' },
    });
    assert.strictEqual(resId.status, 200);
    assert.strictEqual(resId.data.negara, 'ID');
    assert.strictEqual(resId.data.kode_hp, '62');
    assert.strictEqual(resId.data.inferred, true);
    assert.strictEqual(resId.data.inferred_from, 'mata_uang');

    // Pastikan tidak ada baris baru yang ditulis dan tz_OLD-ID tidak berubah!
    assert.strictEqual(sqlite.prepare('SELECT * FROM settings WHERE "key" = ?').get('negara_OLD-ID'), undefined);
    assert.strictEqual(JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('tz_OLD-ID').value).tz, 'Asia/Makassar');
    assert.strictEqual(sqlite.prepare('SELECT * FROM settings WHERE "key" = ?').get('pajak_OLD-ID'), undefined);

    const resMy = await reqJson(worker, env, 'POST', '/api/negara/get', {
      token: tokMy,
      body: { kode_warung: 'OLD-MY' },
    });
    assert.strictEqual(resMy.status, 200);
    assert.strictEqual(resMy.data.negara, 'MY');
    assert.strictEqual(resMy.data.inferred, true);
    assert.strictEqual(resMy.data.inferred_from, 'mata_uang');
  });

  t('6. Loyalty HP dinormalkan ikut kode negara kedai (0123 & 60123 jadi satu orang; baris lama dipakai ulang)', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'LY-MY');
    seedLicense(sqlite, 'LY-ID');
    const tokMy = await makeSession(env, 'LY-MY', 'bos');
    const tokId = await makeSession(env, 'LY-ID', 'bos');

    await reqJson(worker, env, 'POST', '/api/negara/set', { token: tokMy, body: { kode_warung: 'LY-MY', negara: 'MY' } });
    await reqJson(worker, env, 'POST', '/api/negara/set', { token: tokId, body: { kode_warung: 'LY-ID', negara: 'ID' } });
    await loyaltyMod.saveLoyaltyConfig(env, 'LY-MY', { aktif: true, nominal_per_unit: 10, poin_per_nominal: 1 });
    await loyaltyMod.saveLoyaltyConfig(env, 'LY-ID', { aktif: true, nominal_per_unit: 10000, poin_per_nominal: 1 });

    // Malaysia: 0123456789 dan +60 12-345 6789 dan 60123456789 -> satu orang (60123456789)
    const e1 = await loyaltyMod.awardLoyaltyPoints(env, 'LY-MY', { phone: '0123456789', nama: 'Ali', orders: [{ id: 'o1', totalSen: 2000 }] });
    const e2 = await loyaltyMod.awardLoyaltyPoints(env, 'LY-MY', { phone: '60123456789', nama: 'Ali', orders: [{ id: 'o2', totalSen: 3000 }] });
    assert.strictEqual(e1.phone_norm, '60123456789');
    assert.strictEqual(e2.phone_norm, '60123456789');
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM loyalty_customers WHERE kedai = ?').get('LY-MY').c, 1);
    const balMy = await loyaltyMod.getLoyaltyCustomerByPhone(env, 'LY-MY', '+60 012-345 6789');
    assert.strictEqual(balMy.found, true);
    assert.strictEqual(balMy.phone_norm, '60123456789');
    assert.strictEqual(balMy.poin_saldo, 5);

    // Indonesia: 08123456789 dan 628123456789 -> satu orang (628123456789)
    const id1 = await loyaltyMod.awardLoyaltyPoints(env, 'LY-ID', { phone: '08123456789', nama: 'Budi', orders: [{ id: 'i1', totalSen: 2000000 }] });
    const id2 = await loyaltyMod.awardLoyaltyPoints(env, 'LY-ID', { phone: '+62 812-3456-789', nama: 'Budi', orders: [{ id: 'i2', totalSen: 3000000 }] });
    assert.strictEqual(id1.phone_norm, '628123456789');
    assert.strictEqual(id2.phone_norm, '628123456789');
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM loyalty_customers WHERE kedai = ?').get('LY-ID').c, 1);

    // Baris lama format lokal '0199988877' tidak terpecah jadi 2 orang
    const now = new Date().toISOString();
    sqlite.prepare(
      'INSERT INTO loyalty_customers (id, kedai, phone_norm, nama, poin_saldo, total_belanja_sen, total_kunjungan, created_at, updated_at) VALUES (?, ?, ?, ?, 7, 7000, 1, ?, ?)'
    ).run('lc_old', 'LY-MY', '0199988877', 'Siti Lama', now, now);
    const eOld = await loyaltyMod.awardLoyaltyPoints(env, 'LY-MY', { phone: '60199988877', orders: [{ id: 'o_old', totalSen: 1000 }] });
    assert.strictEqual(eOld.saldo, 8);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS c FROM loyalty_customers WHERE kedai = ? AND nama = ?').get('LY-MY', 'Siti Lama').c, 1);
  });

  t('7. Otorisasi & validasi endpoint /api/negara/set', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'AUTH-N');
    const bosTok = await makeSession(env, 'AUTH-N', 'bos');
    const kasirTok = await makeSession(env, 'AUTH-N', 'kasir');
    const pelayanTok = await makeSession(env, 'AUTH-N', 'pelayan');
    const dapurTok = await makeSession(env, 'AUTH-N', 'dapur');

    for (const tok of [kasirTok, pelayanTok, dapurTok]) {
      const deny = await reqJson(worker, env, 'POST', '/api/negara/set', { token: tok, body: { kode_warung: 'AUTH-N', negara: 'ID' } });
      assert.strictEqual(deny.status, 403);
    }
    const bad = await reqJson(worker, env, 'POST', '/api/negara/set', { token: bosTok, body: { kode_warung: 'AUTH-N', negara: 'US' } });
    assert.strictEqual(bad.status, 400);
  });

  t('8. Format tanggal/jam tampilan ikut bahasa yang dipilih & UI negara tersedia di BOS', async () => {
    const bahasaCode = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    const store = { bahasa_hp: 'ms' };
    const ctx = {
      window: {},
      document: { addEventListener() {}, querySelectorAll() { return []; }, getElementById() { return null; } },
      localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
      navigator: { language: 'ms-MY' },
      location: { search: '', pathname: '/bos.html' },
      console,
    };
    ctx.window = ctx;
    vm.runInNewContext(bahasaCode, ctx);

    assert.strictEqual(ctx.getLocaleTanggalBahasa('ms'), 'ms-MY');
    assert.strictEqual(ctx.getLocaleTanggalBahasa('id'), 'id-ID');
    assert.strictEqual(ctx.getLocaleTanggalBahasa('en'), 'en-GB');

    store.bahasa_hp = 'id';
    assert.strictEqual(ctx.getLocaleTanggalBahasa(), 'id-ID');
    store.bahasa_hp = 'en';
    assert.strictEqual(ctx.getLocaleTanggalBahasa(), 'en-GB');
    store.bahasa_hp = 'ms';
    assert.strictEqual(ctx.getLocaleTanggalBahasa(), 'ms-MY');

    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    assert.ok(bosHtml.includes('id="negaraWarungSelect"'));
    assert.ok(bosHtml.includes('id="modalKonfirmasiNegara"'));

    // Pastikan tampilan tanggal/jam di file utama tidak lagi hardcode 'id-ID' (format angka Rp tetap boleh 'id-ID')
    for (const f of ['offline.js', 'pelayan.js', 'dapur.js', 'kasir.js', 'bos.js']) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.ok(!/toLocale(Date|Time)?String\('id-ID'\s*,/.test(src), f + ' tidak boleh hardcode id-ID untuk tanggal/jam');
    }
  });

  t('9. Dropdown gateway ikut negara (MY: Billplz+ToyyibPay, ID: Midtrans+Xendit), Segera ditolak & peringatan beda negara', async () => {
    const { sqlite, env } = createEnv();
    seedLicense(sqlite, 'GW-MY');
    seedLicense(sqlite, 'GW-ID');
    const tokMy = await makeSession(env, 'GW-MY', 'bos');
    const tokId = await makeSession(env, 'GW-ID', 'bos');
    const now = new Date().toISOString();

    await reqJson(worker, env, 'POST', '/api/negara/set', { token: tokMy, body: { kode_warung: 'GW-MY', negara: 'MY' } });
    // Simpan manual negara ID tanpa overwrite gateway agar billplz lama tetap aktif di DB
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('set_neg_gwid', 'negara_GW-ID', JSON.stringify({ negara: 'ID', kode_hp: '62', updated_at: now }), now, now);
    sqlite.prepare(
      'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)'
    ).run('gw_old_id', 'GW-ID', 'billplz', 'sandbox', 'enc_k', 'enc_s', 'enc_e', now);

    // /api/gateway/config/get menyertakan negara & data lama tidak dihapus
    const gMy = await reqJson(worker, env, 'POST', '/api/gateway/config/get', { token: tokMy, body: { kode_warung: 'GW-MY' } });
    assert.strictEqual(gMy.status, 200);
    assert.strictEqual(gMy.data.negara, 'MY');

    const gId = await reqJson(worker, env, 'POST', '/api/gateway/config/get', { token: tokId, body: { kode_warung: 'GW-ID' } });
    assert.strictEqual(gId.status, 200);
    assert.strictEqual(gId.data.negara, 'ID');
    assert.strictEqual(gId.data.config.provider, 'billplz');
    assert.strictEqual(gId.data.config.aktif, true);

    // ToyyibPay & Xendit kini tersedia di Paket B, tetapi tetap wajib kredensial lengkap saat diaktifkan
    const rToyyibMissing = await reqJson(worker, env, 'POST', '/api/gateway/config/save', {
      token: tokMy,
      body: { kode_warung: 'GW-MY', provider: 'toyyibpay', mode: 'sandbox', aktif: true },
    });
    assert.strictEqual(rToyyibMissing.status, 400, 'toyyibpay tanpa secret key wajib ditolak');

    const rXenditMissing = await reqJson(worker, env, 'POST', '/api/gateway/config/save', {
      token: tokId,
      body: { kode_warung: 'GW-ID', provider: 'xendit', mode: 'sandbox', aktif: true },
    });
    assert.strictEqual(rXenditMissing.status, 400, 'xendit tanpa api key wajib ditolak');

    // Verifikasi UI bos.js filter opsi dropdown dan banner peringatan
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const bosSrc = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    assert.ok(bosHtml.includes('id="gwNegaraWarning"'));
    assert.ok(bosSrc.includes('GATEWAY_BY_NEGARA_BOS'));
    assert.ok(bosSrc.includes("value: 'toyyibpay', label: 'ToyyibPay', ready: true"));
    assert.ok(bosSrc.includes("value: 'xendit', label: 'Xendit', ready: true"));
    assert.ok(!bosHtml.includes('ToyyibPay (Segera)'), 'Label Segera pada ToyyibPay harus dicabut');
    assert.ok(bosSrc.includes('renderGatewayProviderOptionsBos'));

    // Evaluasi fungsi renderGatewayProviderOptionsBos secara terisolasi
    const fnMatch = bosSrc.match(/const GATEWAY_BY_NEGARA_BOS = [\s\S]*?\nfunction onChangeGatewayProvider\(/);
    assert.ok(fnMatch, 'Blok fungsi gateway dropdown harus ditemukan di bos.js');
    const snippet = fnMatch[0].replace(/\nfunction onChangeGatewayProvider\($/, '');
    const selMock = { innerHTML: '', value: '' };
    const warnMock = {
      textContent: '',
      _hidden: true,
      classList: {
        add(c) { if (c === 'hidden') warnMock._hidden = true; },
        remove(c) { if (c === 'hidden') warnMock._hidden = false; },
      },
    };
    const sandbox = {
      document: {
        getElementById(id) {
          if (id === 'gwProvider') return selMock;
          if (id === 'gwNegaraWarning') return warnMock;
          return null;
        },
      },
      _gwConfigState: { loaded: true, negara: 'MY', provider: 'billplz', aktif: false, terkonfigurasi: false, has_api_key: false },
      negaraAktifBos: { negara: 'MY' },
      TT: (_k, d) => d,
      esc: (s) => String(s),
      escAttr: (s) => String(s),
    };
    vm.runInNewContext(snippet, sandbox);

    // MY: Billplz + ToyyibPay (keduanya aktif, tanpa Segera)
    sandbox.renderGatewayProviderOptionsBos('MY', 'billplz');
    assert.ok(selMock.innerHTML.includes('value="billplz"'));
    assert.ok(selMock.innerHTML.includes('value="toyyibpay">ToyyibPay</option>'));
    assert.ok(!/segera/i.test(selMock.innerHTML), 'Opsi MY tidak boleh ada label Segera');
    assert.ok(!selMock.innerHTML.includes('midtrans') && !selMock.innerHTML.includes('xendit'));
    assert.strictEqual(warnMock._hidden, true);

    // ID dengan provider normal: Midtrans + Xendit (keduanya aktif, tanpa Segera)
    sandbox._gwConfigState = { loaded: true, negara: 'ID', provider: 'midtrans', aktif: false, terkonfigurasi: false, has_api_key: false };
    sandbox.renderGatewayProviderOptionsBos('ID', 'midtrans');
    assert.ok(selMock.innerHTML.includes('value="midtrans"'));
    assert.ok(selMock.innerHTML.includes('value="xendit">Xendit</option>'));
    assert.ok(!/segera/i.test(selMock.innerHTML), 'Opsi ID tidak boleh ada label Segera');
    assert.ok(!selMock.innerHTML.includes('billplz') && !selMock.innerHTML.includes('toyyibpay'));
    assert.strictEqual(warnMock._hidden, true);

    // ID dengan Billplz lama aktif: peringatan tampil tanpa menghapus data
    sandbox._gwConfigState = { loaded: true, negara: 'ID', provider: 'billplz', aktif: true, terkonfigurasi: true, has_api_key: true };
    sandbox.renderGatewayProviderOptionsBos('ID', 'billplz');
    assert.strictEqual(warnMock._hidden, false);
    assert.ok(warnMock.textContent.includes('Billplz') && warnMock.textContent.includes('Indonesia') && warnMock.textContent.includes('Midtrans'));
    assert.strictEqual(selMock.value, 'billplz');
  });

  let passed = 0;
  for (const tc of tests) {
    await tc.fn();
    passed += 1;
    console.log('PASS:', tc.name);
  }
  console.log(`\nHASIL nomor13-negara: ${passed}/${tests.length} lulus`);
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
