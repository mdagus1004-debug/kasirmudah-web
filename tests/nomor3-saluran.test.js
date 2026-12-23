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
  for (const f of files) {
    sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
}

async function seedShop(sqlite, hashPin, kode, nama, { negara = 'MY', tz = 'Asia/Kuala_Lumpur' } = {}) {
  const now = new Date().toISOString();
  const pinBos = await hashPin('1234');
  const pinKasir = await hashPin('2222');
  const pinPelayan = await hashPin('3333');
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, kode.toLowerCase() + '@test.local', pinBos, '2099-12-31', 'PRO', 'bulanan', now, now);
  sqlite.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('st_kasir_' + kode, kode, 'Kasir ' + kode, 'Kasir', pinKasir, '', now, now);
  sqlite.prepare(
    'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('st_pelayan_' + kode, kode, 'Pelayan ' + kode, 'Pelayan', pinPelayan, '', now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_tz_' + kode, 'tz_' + kode, JSON.stringify({ tz }), now, now);
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_neg_' + kode, 'negara_' + kode, JSON.stringify({ negara }), now, now);
  const pajakCfg = negara === 'ID'
    ? { mode: 'id', pajakPersen: 10, servicePersen: 0, serviceHanyaDineIn: false, termasukPajak: false }
    : { mode: 'ms', pajakPersen: 6, servicePersen: 0, serviceHanyaDineIn: false, termasukPajak: false };
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('set_pjk_' + kode, 'pajak_' + kode, JSON.stringify(pajakCfg), now, now);
  if (negara === 'ID') {
    sqlite.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('set_cur_' + kode, 'mata_uang_' + kode, JSON.stringify({ mata_uang: 'IDR', simbol: 'Rp' }), now, now);
  }
}

async function loginRole(worker, env, kode, role, pin) {
  const body = { kode_warung: kode, peran: role, pin };
  if (role === 'kasir') body.nama = 'Kasir ' + kode;
  if (role === 'pelayan') body.nama = 'Pelayan ' + kode;
  const res = await callWorker(worker, env, '/api/auth/login-pin', { body });
  assert.strictEqual(res.status, 200, `Login ${kode}/${role} gagal: ${res.text}`);
  assert.ok(res.json && res.json.token, 'Token login harus ada');
  return res.json.token;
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
  const akunMod = await import(pathToFileURL(path.join(ROOT, 'worker/akun.mjs')).href);
  const salMod = await import(pathToFileURL(path.join(ROOT, 'worker/saluran.mjs')).href);
  const helpersMod = await import(pathToFileURL(path.join(ROOT, 'worker/helpers.mjs')).href);

  const worker = workerMod.default;
  const hashPin = authMod.hashPin;

  const sqlite = new DatabaseSync(':memory:');
  applyAllMigrations(sqlite);

  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    CACHE: makeMockKv(),
    JWT_SECRET: 'test-secret-saluran-123456',
  };

  await seedShop(sqlite, hashPin, 'KDMY', 'Kedai Malaysia Saluran', { negara: 'MY', tz: 'Asia/Kuala_Lumpur' });
  await seedShop(sqlite, hashPin, 'KDID', 'Kedai Indonesia Saluran', { negara: 'ID', tz: 'Asia/Jakarta' });

  const now = new Date().toISOString();
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_nasi_my', 'KDMY', 'Nasi Lemak', 10, 'Makanan', 20, now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_teh_my', 'KDMY', 'Teh Tarik', 5, 'Minuman', 30, now, now);
  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('m_nasgor_id', 'KDID', 'Nasi Goreng', 20000, 'Makanan', 15, now, now);

  const bosMy = await loginRole(worker, env, 'KDMY', 'bos', '1234');
  const kasirMy = await loginRole(worker, env, 'KDMY', 'kasir', '2222');
  const pelayanMy = await loginRole(worker, env, 'KDMY', 'pelayan', '3333');
  const bosId = await loginRole(worker, env, 'KDID', 'bos', '1234');
  const kasirId = await loginRole(worker, env, 'KDID', 'kasir', '2222');

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // Test 1: Default channel list by country MY vs ID
  await test('1. Daftar saluran default ikut negara kedai (MY vs ID)', async () => {
    const getMy = await callWorker(worker, env, '/api/saluran/config-get', { token: kasirMy });
    assert.strictEqual(getMy.status, 200, getMy.text);
    assert.strictEqual(getMy.json.negara, 'MY');
    assert.deepStrictEqual(
      getMy.json.channels.map((c) => c.nama),
      ['GrabFood', 'foodpanda', 'ShopeeFood', 'WhatsApp']
    );
    assert.ok(!getMy.json.channels.some((c) => c.kode === 'gofood'), 'MY tidak boleh punya GoFood');

    const getId = await callWorker(worker, env, '/api/saluran/config-get', { token: bosId });
    assert.strictEqual(getId.status, 200, getId.text);
    assert.strictEqual(getId.json.negara, 'ID');
    assert.deepStrictEqual(
      getId.json.channels.map((c) => c.nama),
      ['GrabFood', 'GoFood', 'ShopeeFood', 'WhatsApp']
    );
    assert.ok(!getId.json.channels.some((c) => c.kode === 'foodpanda'), 'ID tidak boleh punya foodpanda');
  });

  // Test 2: Save channel settings, validation, RBAC, and country restriction
  await test('2. Simpan pengaturan saluran (aktif, komisen, markup), validasi, RBAC, dan negara', async () => {
    const kasirSave = await callWorker(worker, env, '/api/saluran/config-save', {
      token: kasirMy,
      body: { channels: [{ kode: 'grabfood', aktif: true, komisen_persen: 20, markup_persen: 15 }] },
    });
    assert.strictEqual(kasirSave.status, 403, 'Kasir tidak boleh mengubah pengaturan saluran');

    const badKom = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosMy,
      body: { channels: [{ kode: 'grabfood', aktif: true, komisen_persen: 150, markup_persen: 10 }] },
    });
    assert.strictEqual(badKom.status, 400, 'Komisen > 100% harus ditolak');

    const badMk = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosMy,
      body: { channels: [{ kode: 'grabfood', aktif: true, komisen_persen: 20, markup_persen: 600 }] },
    });
    assert.strictEqual(badMk.status, 400, 'Markup > 500% harus ditolak');

    const saveMy = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosMy,
      body: {
        channels: [
          { kode: 'grabfood', aktif: true, komisen_persen: 25, markup_persen: 20 },
          { kode: 'foodpanda', aktif: true, komisen_persen: 30, markup_persen: 10 },
          { kode: 'shopeefood', aktif: false, komisen_persen: 20, markup_persen: 15 },
          { kode: 'whatsapp', aktif: true, komisen_persen: 0, markup_persen: 0 },
          { kode: 'gofood', aktif: true, komisen_persen: 99, markup_persen: 99 }, // harus diabaikan di MY
        ],
      },
    });
    assert.strictEqual(saveMy.status, 200, saveMy.text);
    const grabMy = saveMy.json.channels.find((c) => c.kode === 'grabfood');
    const shopeeMy = saveMy.json.channels.find((c) => c.kode === 'shopeefood');
    assert.strictEqual(grabMy.komisen_persen, 25);
    assert.strictEqual(grabMy.markup_persen, 20);
    assert.strictEqual(shopeeMy.aktif, false);
    assert.ok(!saveMy.json.channels.some((c) => c.kode === 'gofood'), 'GoFood tidak boleh tersimpan di kedai MY');

    const saveId = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosId,
      body: {
        channels: [
          { kode: 'gofood', aktif: true, komisen_persen: 20, markup_persen: 15 },
        ],
      },
    });
    assert.strictEqual(saveId.status, 200, saveId.text);
    const goId = saveId.json.channels.find((c) => c.kode === 'gofood');
    assert.strictEqual(goId.komisen_persen, 20);
    assert.strictEqual(goId.markup_persen, 15);
  });

  // Test 3: Create channel order validation, markup, manual override, stock deduction, bayar
  await test('3. Buat order saluran: validasi wajib no order, saluran aktif, RBAC, markup, harga manual, dan potong stok', async () => {
    const pelayanTry = await callWorker(worker, env, '/api/order/create', {
      token: pelayanMy,
      body: { kode_warung: 'KDMY', menu_id: 'm_nasi_my', menu: 'Nasi Lemak', qty: 1, saluran: 'grabfood', saluran_order_no: 'GF-001' },
    });
    assert.strictEqual(pelayanTry.status, 403, 'Pelayan tidak boleh membuat order saluran');

    const noOrderNo = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', menu_id: 'm_nasi_my', menu: 'Nasi Lemak', qty: 1, saluran: 'grabfood', saluran_order_no: '   ' },
    });
    assert.strictEqual(noOrderNo.status, 400, 'Nomor order saluran wajib diisi');

    const disabledCh = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', menu_id: 'm_nasi_my', menu: 'Nasi Lemak', qty: 1, saluran: 'shopeefood', saluran_order_no: 'SPF-001' },
    });
    assert.strictEqual(disabledCh.status, 400, 'Saluran yang dimatikan harus ditolak');

    const wrongCountry = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', menu_id: 'm_nasi_my', menu: 'Nasi Lemak', qty: 1, saluran: 'gofood', saluran_order_no: 'GO-001' },
    });
    assert.strictEqual(wrongCountry.status, 400, 'GoFood tidak boleh dipakai di kedai MY');

    // Auto markup GrabFood (+20%): Nasi Lemak 10 -> 12 x 2 = 24
    const oAuto = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 2,
        status: 'baru',
        saluran: 'grabfood',
        saluran_order_no: 'GF-1001',
      },
    });
    assert.strictEqual(oAuto.status, 200, oAuto.text);
    assert.strictEqual(oAuto.json.saluran, 'grabfood');
    assert.strictEqual(oAuto.json.saluran_nama, 'GrabFood');
    assert.strictEqual(oAuto.json.saluran_order_no, 'GF-1001');
    assert.strictEqual(Number(oAuto.json.row.harga), 12, 'Harga satuan harus ikut markup +20% (10 -> 12)');
    assert.strictEqual(Number(oAuto.json.row.total), 24, 'Total harus 12 x 2 = 24');
    assert.strictEqual(oAuto.json.row.bayar, 'GrabFood', 'Metode bayar tercatat sudah dibayar via GrabFood');
    assert.strictEqual(oAuto.json.row.status, 'baru', 'Order saluran masuk dapur dengan status baru');
    assert.strictEqual(Number(oAuto.json.row.saluran_harga_manual), 0);
    assert.ok(String(oAuto.json.row.meja).includes('GrabFood') && String(oAuto.json.row.meja).includes('GF-1001'));

    // Cek stok berkurang 20 -> 18
    const stokAfter1 = sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('m_nasi_my');
    assert.strictEqual(Number(stokAfter1.stok), 18, 'Stok menu harus berkurang seperti penjualan biasa');

    // Manual override price per item: Nasi Lemak di GrabFood ternyata 15 -> 15 x 1 = 15
    const oManual = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 1,
        status: 'baru',
        saluran: 'grabfood',
        saluran_order_no: 'GF-1002',
        harga_manual: 15,
      },
    });
    assert.strictEqual(oManual.status, 200, oManual.text);
    assert.strictEqual(Number(oManual.json.row.harga), 15, 'Harga manual harus mengganti harga markup');
    assert.strictEqual(Number(oManual.json.row.total), 15);
    assert.strictEqual(Number(oManual.json.row.saluran_harga_manual), 1);

    const stokAfter2 = sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('m_nasi_my');
    assert.strictEqual(Number(stokAfter2.stok), 17);

    // Order Indonesia dengan GoFood (+15%): 20000 -> 23000
    const oId = await callWorker(worker, env, '/api/order/create', {
      token: kasirId,
      body: {
        kode_warung: 'KDID',
        menu_id: 'm_nasgor_id',
        menu: 'Nasi Goreng',
        qty: 1,
        status: 'baru',
        saluran: 'gofood',
        saluran_order_no: 'GO-888',
      },
    });
    assert.strictEqual(oId.status, 200, oId.text);
    assert.strictEqual(Number(oId.json.row.harga), 23000);
    assert.strictEqual(oId.json.row.bayar, 'GoFood');
    assert.strictEqual(oId.json.saluran_komisen_sen, 460000, 'Komisen 20% dari 23000 = 4600 (460000 sen)');
  });

  // Test 4: No double tax & separate commission, preserved when transitioning baru -> selesai
  await test('4. Tidak kena pajak ganda, komisen dicatat terpisah tanpa mengurangi pajak, dan aman saat selesai', async () => {
    // foodpanda MY: markup 10%, komisen 30%, pajak kedai MY 6%
    // Teh Tarik base 5 -> markup 10% = 5.50 x 4 = 22.00
    // Pajak 6% dari 22.00 = 1.32 (132 sen) — BUKAN dari (22 - komisen)
    // Komisen 30% dari 22.00 = 6.60 (660 sen)
    const oFp = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_teh_my',
        menu: 'Teh Tarik',
        qty: 4,
        status: 'baru',
        saluran: 'foodpanda',
        saluran_order_no: 'FP-5001',
      },
    });
    assert.strictEqual(oFp.status, 200, oFp.text);
    assert.strictEqual(Number(oFp.json.row.total), 22);
    assert.strictEqual(Number(oFp.json.row.pajak_sen), 132, 'Pajak 6% dari 22.00 harus 132 sen (sekali, tidak dikurangi komisen)');
    assert.strictEqual(Number(oFp.json.row.pajak_persen), 6);
    assert.strictEqual(Number(oFp.json.saluran_komisen_sen), 660, 'Komisen 30% dari 22.00 harus 660 sen');

    // Transisi baru -> selesai tidak menggandakan pajak dan menjaga metode bayar foodpanda
    const finish = await callWorker(worker, env, '/api/order/update', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', id: oFp.json.row.id, data: { status: 'selesai' } },
    });
    assert.strictEqual(finish.status, 200, finish.text);
    assert.strictEqual(finish.json.row.status, 'selesai');
    assert.strictEqual(finish.json.row.bayar, 'foodpanda');
    assert.strictEqual(Number(finish.json.row.total), 23.32, 'Total selesai harus subtotal 22 + pajak sekali 1.32 = 23.32 (tidak pajak ganda)');
    assert.strictEqual(Number(finish.json.row.pajak_sen), 132, 'pajak_sen tetap 132 sen (tidak ganda)');
    assert.strictEqual(Number(finish.json.row.saluran_komisen_sen), 660, 'Komisen tetap 660 sen');
    assert.strictEqual(finish.json.row.saluran_order_no, 'FP-5001');

    // Pure helper sanity check
    const calc = salMod.computeSaluranPriceUnit({ basePrice: 100, markupPersen: 15, currency: 'MYR' });
    assert.strictEqual(calc.hargaUnit, 115);
    assert.strictEqual(salMod.computeSaluranKomisenSen(10000, 20), 2000);
  });

  // Test 5: Channel payments never enter cash drawer (worker/akun.mjs + kasir.js hitungShiftHariIni)
  await test('5. Pembayaran saluran tidak masuk akun kas maupun laci tunai kasir', async () => {
    for (const metode of ['GrabFood', 'foodpanda', 'ShopeeFood', 'GoFood', 'WhatsApp']) {
      assert.strictEqual(
        akunMod.metodeKeJenisAkun(metode),
        'ewallet',
        `Metode ${metode} harus masuk ewallet, bukan kas`
      );
      assert.strictEqual(salMod.isSaluranPaymentMethod(metode), true);
    }
    assert.strictEqual(akunMod.metodeKeJenisAkun('Tunai'), 'kas');
    assert.strictEqual(salMod.isSaluranPaymentMethod('Tunai'), false);

    // Pastikan kasir.js menghitung shift memisahkan saluran dari tunai
    const kasirSrc = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
    assert.ok(kasirSrc.includes('saluran = 0') && kasirSrc.includes('isSaluranOrder'), 'hitungShiftHariIni harus memisahkan pembayaran saluran dari tunai');
    assert.ok(kasirSrc.includes('tampilkanStrukDapurSaluranKasir'), 'kasir.js harus membuka struk dapur saluran');
  });

  // Test 6: Bos daily & monthly recap, excludes cancelled orders, RBAC & isolation
  await test('6. Rekap Bos harian dan bulanan per saluran (kecuali batal, RBAC, isolasi kedai)', async () => {
    // Tambah 1 order WhatsApp lalu batalkan -> tidak boleh masuk rekap
    const oWa = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_teh_my',
        menu: 'Teh Tarik',
        qty: 2,
        status: 'baru',
        saluran: 'whatsapp',
        saluran_order_no: 'WA-999',
      },
    });
    assert.strictEqual(oWa.status, 200, oWa.text);
    const cancelWa = await callWorker(worker, env, '/api/order/update', {
      token: bosMy,
      body: { kode_warung: 'KDMY', id: oWa.json.row.id, data: { status: 'batal', sebab: 'Pelanggan batal' } },
    });
    assert.strictEqual(cancelWa.status, 200, cancelWa.text);

    // Kasir ditolak membuka rekap Bos
    const kasirRekap = await callWorker(worker, env, '/api/saluran/rekap', {
      token: kasirMy,
      body: { mode: 'harian' },
    });
    assert.strictEqual(kasirRekap.status, 403);

    const todayMy = helpersMod.formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const rekapHarian = await callWorker(worker, env, '/api/saluran/rekap', {
      token: bosMy,
      body: { mode: 'harian', tanggal: todayMy },
    });
    assert.strictEqual(rekapHarian.status, 200, rekapHarian.text);
    assert.strictEqual(rekapHarian.json.mode, 'harian');
    assert.strictEqual(rekapHarian.json.periode, todayMy);

    const grab = rekapHarian.json.saluran.find((s) => s.kode === 'grabfood');
    const fp = rekapHarian.json.saluran.find((s) => s.kode === 'foodpanda');
    const wa = rekapHarian.json.saluran.find((s) => s.kode === 'whatsapp');

    // GrabFood MY: GF-1001 (24.00, kom 6.00) + GF-1002 (15.00, kom 3.75) = 39.00, kom 9.75, bersih 29.25
    assert.strictEqual(grab.jumlah_order, 2);
    assert.strictEqual(grab.total_penjualan, 39);
    assert.strictEqual(grab.total_komisen, 9.75);
    assert.strictEqual(grab.uang_bersih, 29.25);

    // foodpanda MY (selesai): FP-5001 (total 23.32 incl. pajak sekali 1.32, kom 6.60, bersih 16.72)
    assert.strictEqual(fp.jumlah_order, 1);
    assert.strictEqual(fp.total_penjualan, 23.32);
    assert.strictEqual(fp.total_pajak, 1.32);
    assert.strictEqual(fp.total_komisen, 6.6);
    assert.strictEqual(fp.uang_bersih, 16.72);

    // WhatsApp dibatalkan -> 0
    assert.strictEqual(wa.jumlah_order, 0);
    assert.strictEqual(wa.total_penjualan, 0);

    // Grand totals MY: 39 + 23.32 = 62.32, kom 9.75 + 6.6 = 16.35, bersih 45.97
    assert.strictEqual(rekapHarian.json.total_order, 3);
    assert.strictEqual(rekapHarian.json.total_penjualan, 62.32);
    assert.strictEqual(rekapHarian.json.total_komisen, 16.35);
    assert.strictEqual(rekapHarian.json.total_uang_bersih, 45.97);

    // Rekap bulanan MY
    const bulanMy = todayMy.slice(0, 7);
    const rekapBulan = await callWorker(worker, env, '/api/saluran/rekap', {
      token: bosMy,
      body: { mode: 'bulanan', bulan: bulanMy },
    });
    assert.strictEqual(rekapBulan.status, 200, rekapBulan.text);
    assert.strictEqual(rekapBulan.json.mode, 'bulanan');
    assert.strictEqual(rekapBulan.json.total_penjualan, 62.32);

    // Isolasi kedai ID (hanya 1 order GoFood 23000)
    const todayId = helpersMod.formatYmdInTz(new Date(), 'Asia/Jakarta');
    const rekapId = await callWorker(worker, env, '/api/saluran/rekap', {
      token: bosId,
      body: { mode: 'harian', tanggal: todayId },
    });
    assert.strictEqual(rekapId.status, 200, rekapId.text);
    assert.strictEqual(rekapId.json.total_order, 1);
    assert.strictEqual(rekapId.json.total_penjualan, 23000);
    assert.strictEqual(rekapId.json.total_komisen, 4600);
    assert.strictEqual(rekapId.json.total_uang_bersih, 18400);
  });

  // Test 7: Dictionary ms/id/en & UI hooks (Bos, Kasir, Dapur kitchen ticket)
  await test('7. Kamus ms/id/en lengkap & elemen UI Bos/Kasir/Dapur tersedia', async () => {
    const kamus = loadKamus();
    const salKeys = Object.keys(kamus.id).filter((k) => k.startsWith('sal_'));
    assert.ok(salKeys.length >= 30, `Harap minimal 30 kunci sal_*, dapat ${salKeys.length}`);
    for (const k of salKeys) {
      for (const lang of ['ms', 'id', 'en']) {
        assert.ok(kamus[lang][k] && String(kamus[lang][k]).trim().length > 0, `Kunci ${k} kosong di bahasa ${lang}`);
      }
    }

    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');

    for (const id of ['saluranRekapCard', 'saluranRekapBody', 'cardSaluranBos', 'saluranConfigList', 'btnSimpanSaluranBos']) {
      assert.ok(bosHtml.includes(`id="${id}"`), `bos.html harus punya #${id}`);
    }
    for (const id of ['kasirSaluranBox', 'listSaluranKasir', 'kasirSaluranOrderNoWrap', 'kasirSaluranOrderNo', 'kasirMejaTipeCard']) {
      assert.ok(kasirHtml.includes(`id="${id}"`), `kasir.html harus punya #${id}`);
    }
    assert.ok(dapurJs.includes('saluran_order_no') && dapurJs.includes('sal_dapur_badge'), 'dapur.js harus menampilkan nama saluran & nomor order besar');
  });

  // Test 8: Custom free-name sales channels (MY & ID, full flow, rename/disable, built-in preserved)
  await test('8. Saluran custom nama bebas (MY & ID): tambah, ubah nama, nonaktif, order wajib no, stok, non-laci & rekap Bos', async () => {
    // Tambah saluran custom di MY dan ID
    const addMy = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosMy,
      body: { add_custom: { nama: 'Kurir Kedai', aktif: true, komisen_persen: 10, markup_persen: 10 } },
    });
    assert.strictEqual(addMy.status, 200, addMy.text);
    const customMy = addMy.json.channels.find((c) => c.nama === 'Kurir Kedai');
    assert.ok(customMy && customMy.is_custom === true && customMy.kode.startsWith('c_'));
    assert.strictEqual(customMy.komisen_persen, 10);
    assert.strictEqual(customMy.markup_persen, 10);
    // Pastikan 4 saluran bawaan MY tetap utuh
    for (const builtinKode of ['grabfood', 'foodpanda', 'shopeefood', 'whatsapp']) {
      assert.ok(addMy.json.channels.some((c) => c.kode === builtinKode && c.is_custom === false));
    }

    // Duplikat nama (termasuk sama dengan bawaan) harus ditolak
    const dupMy = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosMy,
      body: { add_custom: { nama: 'GrabFood', komisen_persen: 5, markup_persen: 0 } },
    });
    assert.strictEqual(dupMy.status, 400);

    // Tambah di ID juga bisa
    const addId = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosId,
      body: { add_custom: { nama: 'Instagram DM', aktif: true, komisen_persen: 5, markup_persen: 0 } },
    });
    assert.strictEqual(addId.status, 200, addId.text);
    const customId = addId.json.channels.find((c) => c.nama === 'Instagram DM');
    assert.ok(customId && customId.is_custom === true);

    // Wajib nomor order untuk saluran custom
    const noNo = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', menu_id: 'm_teh_my', menu: 'Teh Tarik', qty: 1, saluran: customMy.kode, saluran_order_no: '' },
    });
    assert.strictEqual(noNo.status, 400);

    // Order saluran custom MY: Teh Tarik 5 -> markup +10% = 5.50 x 2 = 11.00; komisen 10% = 1.10; stok berkurang 2
    const stokBefore = Number(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('m_teh_my').stok);
    const oCustom = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_teh_my',
        menu: 'Teh Tarik',
        qty: 2,
        status: 'baru',
        saluran: customMy.kode,
        saluran_order_no: 'KK-77',
      },
    });
    assert.strictEqual(oCustom.status, 200, oCustom.text);
    assert.strictEqual(oCustom.json.saluran, customMy.kode);
    assert.strictEqual(oCustom.json.saluran_nama, 'Kurir Kedai');
    assert.strictEqual(oCustom.json.row.bayar, 'Kurir Kedai');
    assert.strictEqual(Number(oCustom.json.row.total), 11);
    assert.strictEqual(Number(oCustom.json.saluran_komisen_sen), 110);
    const stokAfter = Number(sqlite.prepare('SELECT stok FROM menus WHERE id = ?').get('m_teh_my').stok);
    assert.strictEqual(stokAfter, stokBefore - 2, 'Stok wajib terpotong untuk saluran custom');

    // Selesaikan order custom -> masuk akun ewallet (non-laci), bukan kas
    const finCustom = await callWorker(worker, env, '/api/order/update', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', id: oCustom.json.row.id, data: { status: 'selesai' } },
    });
    assert.strictEqual(finCustom.status, 200, finCustom.text);
    const mutRow = sqlite.prepare(
      `SELECT m.jumlah_sen, a.jenis FROM akun_mutasi m JOIN akun_uang a ON a.id = m.akun_id WHERE m.kedai = ? AND m.ref_id = ?`
    ).get('KDMY', oCustom.json.row.id);
    assert.ok(mutRow, 'Mutasi akun penjualan custom harus tercatat');
    assert.strictEqual(mutRow.jenis, 'ewallet', 'Pembayaran saluran custom wajib masuk ewallet, bukan kas');

    // Ubah nama & nonaktifkan saluran custom
    const updCustom = await callWorker(worker, env, '/api/saluran/config-save', {
      token: bosMy,
      body: {
        channels: [
          { kode: customMy.kode, is_custom: true, nama: 'Kurir Express', aktif: false, komisen_persen: 12, markup_persen: 10 },
        ],
      },
    });
    assert.strictEqual(updCustom.status, 200, updCustom.text);
    const renamed = updCustom.json.channels.find((c) => c.kode === customMy.kode);
    assert.strictEqual(renamed.nama, 'Kurir Express');
    assert.strictEqual(renamed.aktif, false);
    assert.strictEqual(renamed.komisen_persen, 12);

    // Order baru ke saluran custom nonaktif wajib ditolak
    const rejectInactive = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: { kode_warung: 'KDMY', menu_id: 'm_teh_my', menu: 'Teh Tarik', qty: 1, saluran: customMy.kode, saluran_order_no: 'KK-78' },
    });
    assert.strictEqual(rejectInactive.status, 400);

    // Order lama tetap masuk rekap Bos per saluran
    const todayMy = helpersMod.formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const rekap = await callWorker(worker, env, '/api/saluran/rekap', {
      token: bosMy,
      body: { mode: 'harian', tanggal: todayMy },
    });
    const customRekap = rekap.json.saluran.find((s) => s.kode === customMy.kode);
    assert.ok(customRekap, 'Saluran custom wajib muncul di rekap Bos');
    assert.strictEqual(customRekap.jumlah_order, 1);
    assert.strictEqual(customRekap.total_penjualan, 11.66);
    assert.strictEqual(customRekap.total_komisen, 1.1);

    // UI bos.html & bos-saluran.js memiliki form tambah custom
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const saluranSrc = fs.readFileSync(path.join(ROOT, 'bos-saluran.js'), 'utf8');
    assert.ok(bosHtml.includes('id="saluranCustomAddBox"') && bosHtml.includes('id="btnTambahSaluranCustom"'));
    assert.ok(saluranSrc.includes('function tambahSaluranCustomBos'));
  });

  // Test 9: Promo, ongkir, diskaun saluran (migration 0015, optional inputs, Bos recap separation, non-channel untouched)
  await test('9. Promo, ongkir, diskaun saluran (migrasi 0015, opsional, validasi, rekap terpisah, order biasa tetap 0)', async () => {
    // 1. Cek file migrasi 0015 ada & kolom default 0
    const mig0015Path = path.join(ROOT, 'migrations', '0015_saluran_promo_ongkir.sql');
    assert.ok(fs.existsSync(mig0015Path), 'migrations/0015_saluran_promo_ongkir.sql wajib ada');
    const mig0015 = fs.readFileSync(mig0015Path, 'utf8');
    for (const col of ['promo_platform', 'ongkir_platform', 'diskaun_platform']) {
      assert.ok(mig0015.includes(col) && /DEFAULT\s+0/i.test(mig0015), `Migrasi 0015 harus tambah kolom ${col} DEFAULT 0`);
    }

    // 2. Order non-saluran tidak berubah (semua kolom 0 walau dikirim)
    const oBiasa = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 1,
        meja: 'Meja 1',
        status: 'baru',
        promo_platform: 5,
        ongkir_platform: 3,
        diskaun_platform: 2,
      },
    });
    assert.strictEqual(oBiasa.status, 200, oBiasa.text);
    const rowBiasa = sqlite.prepare(
      'SELECT promo_platform, ongkir_platform, diskaun_platform FROM orders WHERE id = ?'
    ).get(oBiasa.json.row.id);
    assert.strictEqual(Number(rowBiasa.promo_platform), 0);
    assert.strictEqual(Number(rowBiasa.ongkir_platform), 0);
    assert.strictEqual(Number(rowBiasa.diskaun_platform), 0);

    // 3. Nilai negatif ditolak HTTP 400
    for (const field of ['promo_platform', 'ongkir_platform', 'diskaun_platform', 'promo_platform_sen']) {
      const badNeg = await callWorker(worker, env, '/api/order/create', {
        token: kasirMy,
        body: {
          kode_warung: 'KDMY',
          menu_id: 'm_nasi_my',
          menu: 'Nasi Lemak',
          qty: 1,
          status: 'baru',
          saluran: 'grabfood',
          saluran_order_no: 'GF-NEG-1',
          [field]: -1,
        },
      });
      assert.strictEqual(badNeg.status, 400, `${field} negatif harus ditolak 400`);
    }

    // 4. Order saluran dengan input nominal mata uang (GrabFood MY: Nasi Lemak 10 -> markup +20% = 12 x 1 = 12, kom 25% = 3.00)
    // Promo 2.00 (200 sen), Ongkir 1.50 (150 sen), Diskaun 0.50 (50 sen)
    // Bersih = 12.00 - 3.00 - 2.00 - 0.50 + 1.50 = 8.00
    const oPromoGrab = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_nasi_my',
        menu: 'Nasi Lemak',
        qty: 1,
        status: 'baru',
        saluran: 'grabfood',
        saluran_order_no: 'GF-PROMO-1',
        promo_platform: 2,
        ongkir_platform: 1.5,
        diskaun_platform: 0.5,
      },
    });
    assert.strictEqual(oPromoGrab.status, 200, oPromoGrab.text);
    assert.strictEqual(Number(oPromoGrab.json.promo_platform), 200);
    assert.strictEqual(Number(oPromoGrab.json.ongkir_platform), 150);
    assert.strictEqual(Number(oPromoGrab.json.diskaun_platform), 50);

    // 5. Order saluran dengan input *_sen (foodpanda MY: Teh Tarik 5 -> markup +10% = 5.50 x 2 = 11.00, kom 30% = 3.30)
    // Promo 100 sen (1.00), Ongkir 250 sen (2.50), Diskaun 50 sen (0.50)
    // Bersih = 11.00 - 3.30 - 1.00 - 0.50 + 2.50 = 8.70
    const oPromoFp = await callWorker(worker, env, '/api/order/create', {
      token: kasirMy,
      body: {
        kode_warung: 'KDMY',
        menu_id: 'm_teh_my',
        menu: 'Teh Tarik',
        qty: 2,
        status: 'baru',
        saluran: 'foodpanda',
        saluran_order_no: 'FP-PROMO-1',
        promo_platform_sen: 100,
        ongkir_platform_sen: 250,
        diskaun_platform_sen: 50,
      },
    });
    assert.strictEqual(oPromoFp.status, 200, oPromoFp.text);
    assert.strictEqual(Number(oPromoFp.json.promo_platform), 100);
    assert.strictEqual(Number(oPromoFp.json.ongkir_platform), 250);
    assert.strictEqual(Number(oPromoFp.json.diskaun_platform), 50);

    // 6. Cek rekap Bos memisahkan kotor / komisen / promo / ongkir / diskaun / bersih
    const todayMy = helpersMod.formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const rekap = await callWorker(worker, env, '/api/saluran/rekap', {
      token: bosMy,
      body: { mode: 'harian', tanggal: todayMy },
    });
    assert.strictEqual(rekap.status, 200, rekap.text);

    const grab = rekap.json.saluran.find((s) => s.kode === 'grabfood');
    // Sebelumnya GrabFood: 39.00, kom 9.75, bersih 29.25 + baru: 12.00, kom 3.00, promo 2.00, ongkir 1.50, diskaun 0.50, bersih 8.00
    assert.strictEqual(grab.total_kotor, 51);
    assert.strictEqual(grab.total_penjualan, 51);
    assert.strictEqual(grab.total_komisen, 12.75);
    assert.strictEqual(grab.total_promo, 2);
    assert.strictEqual(grab.total_ongkir, 1.5);
    assert.strictEqual(grab.total_diskaun, 0.5);
    assert.strictEqual(grab.uang_bersih, 37.25);

    const fp = rekap.json.saluran.find((s) => s.kode === 'foodpanda');
    // Sebelumnya foodpanda: 23.32, kom 6.60, bersih 16.72 + baru: 11.00, kom 3.30, promo 1.00, ongkir 2.50, diskaun 0.50, bersih 8.70
    assert.strictEqual(fp.total_kotor, 34.32);
    assert.strictEqual(fp.total_komisen, 9.9);
    assert.strictEqual(fp.total_promo, 1);
    assert.strictEqual(fp.total_ongkir, 2.5);
    assert.strictEqual(fp.total_diskaun, 0.5);
    assert.strictEqual(fp.uang_bersih, 25.42);

    // Grand totals: custom Kurir Express (11.66, kom 1.10, bersih 10.56) + grab (51, kom 12.75, p 2, o 1.5, d 0.5, b 37.25) + fp (34.32, kom 9.9, p 1, o 2.5, d 0.5, b 25.42)
    assert.strictEqual(rekap.json.total_kotor, 96.98);
    assert.strictEqual(rekap.json.total_komisen, 23.75);
    assert.strictEqual(rekap.json.total_promo, 3);
    assert.strictEqual(rekap.json.total_ongkir, 4);
    assert.strictEqual(rekap.json.total_diskaun, 1);
    assert.strictEqual(rekap.json.total_uang_bersih, 73.23);

    // Pastikan per-order detail juga membawa nominal terpisah
    const fpOrderRow = fp.orders.find((o) => o.saluran_order_no === 'FP-PROMO-1');
    assert.ok(fpOrderRow);
    assert.strictEqual(fpOrderRow.promo_platform_sen, 100);
    assert.strictEqual(fpOrderRow.ongkir_platform_sen, 250);
    assert.strictEqual(fpOrderRow.diskaun_platform_sen, 50);
    assert.strictEqual(fpOrderRow.uang_bersih, 8.7);

    // 7. Pastikan UI hooks kasir.html, kasir.js, dan bos-saluran.js tersedia
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    const kasirSrc = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
    const saluranJsSrc = fs.readFileSync(path.join(ROOT, 'bos-saluran.js'), 'utf8');
    for (const id of ['kasirSaluranPromo', 'kasirSaluranOngkir', 'kasirSaluranDiskaun']) {
      assert.ok(kasirHtml.includes(`id="${id}"`), `kasir.html harus punya #${id}`);
    }
    assert.ok(kasirSrc.includes('i === 0') && kasirSrc.includes('payload.promo_platform'), 'kasir.js harus kirim promo/ongkir/diskaun hanya di item pertama (i === 0)');
    for (const key of ['sal_rekap_kotor', 'sal_rekap_promo', 'sal_rekap_ongkir', 'sal_rekap_diskaun']) {
      assert.ok(saluranJsSrc.includes(key), `bos-saluran.js harus merender ${key}`);
    }
  });

  console.log(`\nSemua tes nomor3-saluran selesai: ${passed}/9 lulus.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
