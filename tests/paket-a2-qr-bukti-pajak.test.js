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

function applyAllMigrations(sqlite) {
  const migDir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
}

async function callWorker(worker, env, pathname, { method = 'POST', body = null, token = '', headers: extra = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extra };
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

function makeFakeEl(id) {
  const attrs = new Map();
  const classes = new Set();
  return {
    id,
    textContent: '',
    innerText: '',
    innerHTML: '',
    style: {},
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); }
        else if (force) classes.add(c); else classes.delete(c);
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
  };
}

function extractKasirQrHelpers() {
  const src = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const start = src.indexOf('let _pengaturanKasir = null;');
  assert.ok(start > 0, 'Blok QR bayar kasir harus ada di kasir.js');
  const code = src.slice(start);
  const els = {
    kasirQrBayarImgWrap: makeFakeEl('kasirQrBayarImgWrap'),
    kasirQrBayarImg: makeFakeEl('kasirQrBayarImg'),
    kasirQrBayarEmpty: makeFakeEl('kasirQrBayarEmpty'),
    btnPerbesarQrKasir: makeFakeEl('btnPerbesarQrKasir'),
    kasirQrBayarRek: makeFakeEl('kasirQrBayarRek'),
    modalQrBayarKasir: makeFakeEl('modalQrBayarKasir'),
    modalQrBayarKasirImg: makeFakeEl('modalQrBayarKasirImg'),
    modalQrBayarKasirRek: makeFakeEl('modalQrBayarKasirRek'),
  };
  const ctx = {
    window: {},
    document: { getElementById: (id) => els[id] || null },
    KODE: 'KDMY',
    apiPost: async () => ({ ok: true, row: null }),
    console,
  };
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  return { ctx, els };
}

async function run() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const authMod = await import(pathToFileURL(path.join(ROOT, 'worker/auth.mjs')).href);
  const worker = workerMod.default;
  const hashPin = authMod.hashPin;

  const sqlite = new DatabaseSync(':memory:');
  applyAllMigrations(sqlite);
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    CACHE: makeMockKv(),
    JWT_SECRET: 'test-secret-paket-a2-123456',
  };

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // Test 1 (Item 4): QR bayar toko tampil di layar kasir + petunjuk saat kosong + sanitasi URL
  await test('1. [Item 4] QR bayar toko tampil di kasir.html, petunjuk saat belum upload, dan tolak URL tidak aman', async () => {
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    for (const id of [
      'kasirQrBayarBox',
      'kasirQrBayarImgWrap',
      'kasirQrBayarImg',
      'kasirQrBayarEmpty',
      'btnPerbesarQrKasir',
      'modalQrBayarKasir',
      'modalQrBayarKasirImg',
    ]) {
      assert.ok(kasirHtml.includes(`id="${id}"`), `kasir.html wajib punya #${id}`);
    }
    // Pastikan <img> default tidak punya src kosong
    assert.ok(!/<img[^>]*id="kasirQrBayarImg"[^>]*src=""/i.test(kasirHtml), 'img QR kasir tidak boleh pakai src=""');

    const { ctx, els } = extractKasirQrHelpers();
    // Belum upload QR -> tampil petunjuk, img tersembunyi, tanpa src
    ctx.renderQrBayarTokoKasir({ qr_bayar_url: '', nama_bank: 'BCA', no_rekening: '123' });
    assert.ok(els.kasirQrBayarImgWrap.classList.contains('hidden'));
    assert.ok(!els.kasirQrBayarEmpty.classList.contains('hidden'));
    assert.ok(els.btnPerbesarQrKasir.classList.contains('hidden'));
    assert.strictEqual(els.kasirQrBayarImg.getAttribute('src'), null);

    // URL berbahaya (javascript:) wajib ditolak
    ctx.renderQrBayarTokoKasir({ qr_bayar_url: 'javascript:alert(1)' });
    assert.ok(els.kasirQrBayarImgWrap.classList.contains('hidden'));
    assert.strictEqual(els.kasirQrBayarImg.getAttribute('src'), null);

    // Data URL gambar valid -> tampil QR besar, sembunyikan petunjuk, tampilkan rekening & tombol perbesar
    const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    ctx.renderQrBayarTokoKasir({
      qr_bayar_url: sampleDataUrl,
      nama_bank: 'BCA',
      no_rekening: '1234567890',
      nama_pemilik: 'Warung Maju',
    });
    assert.ok(!els.kasirQrBayarImgWrap.classList.contains('hidden'));
    assert.ok(els.kasirQrBayarEmpty.classList.contains('hidden'));
    assert.ok(!els.btnPerbesarQrKasir.classList.contains('hidden'));
    assert.strictEqual(els.kasirQrBayarImg.getAttribute('src'), sampleDataUrl);
    assert.strictEqual(els.modalQrBayarKasirImg.getAttribute('src'), sampleDataUrl);
    assert.strictEqual(els.kasirQrBayarRek.textContent, 'BCA · 1234567890 · Warung Maju');

    // URL https valid juga didukung
    ctx.renderQrBayarTokoKasir({ qr_bayar_url: 'https://cdn.example.com/qr.png' });
    assert.strictEqual(els.kasirQrBayarImg.getAttribute('src'), 'https://cdn.example.com/qr.png');

    // Verifikasi end-to-end API /api/pengaturan/get mengembalikan qr_bayar_url untuk kasir
    const now = new Date().toISOString();
    const pinBos = await hashPin('1234');
    const pinKasir = await hashPin('2222');
    sqlite.prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)'
    ).run('lic_qr', 'KDQR', 'Warung QR', 'qr@test.local', pinBos, '2099-12-31', 'PRO', 'bulanan', now, now);
    sqlite.prepare(
      'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('st_k_qr', 'KDQR', 'Kasir QR', 'Kasir', pinKasir, '', now, now);
    sqlite.prepare(
      'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)'
    ).run('pg_qr', 'KDQR', 'Warung QR', 'Buka', '0812', sampleDataUrl, '08-22', '', '888999', 'BRI', 'Budi', now, now);
    const loginKasir = await callWorker(worker, env, '/api/auth/login-pin', {
      body: { kode_warung: 'KDQR', peran: 'kasir', nama: 'Kasir QR', pin: '2222' },
    });
    assert.strictEqual(loginKasir.status, 200, loginKasir.text);
    const getPg = await callWorker(worker, env, '/api/pengaturan/get', {
      token: loginKasir.json.token,
      body: { kode_warung: 'KDQR' },
    });
    assert.strictEqual(getPg.status, 200, getPg.text);
    assert.strictEqual(getPg.json.row.qr_bayar_url, sampleDataUrl);
  });

  // Test 3 (Item 6): Label pajak Indonesia "Pajak Restoran" (ganti "PPN"), Malaysia tetap "SST", hitungan & data lama utuh
  await test('3. [Item 6] Label pajak ID Pajak Restoran di preset, hitungan, rekap, CSV, UI; SST MY & data lama tetap utuh', async () => {
    const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
    const pesananMod = await import(pathToFileURL(path.join(ROOT, 'worker/pesanan.mjs')).href);

    // Preset negara server
    assert.strictEqual(tokoMod.getNegaraPreset('ID').pajak_label, 'Pajak Restoran');
    assert.strictEqual(tokoMod.getNegaraPreset('MY').pajak_label, 'SST');

    // Helper label pajak server
    assert.strictEqual(pesananMod.getLabelPajakServer({ mode: 'id' }, 'MYR'), 'Pajak Restoran');
    assert.strictEqual(pesananMod.getLabelPajakServer({ mode: 'auto' }, 'IDR'), 'Pajak Restoran');
    assert.strictEqual(pesananMod.getLabelPajakServer({ mode: 'auto' }, 'Rp'), 'Pajak Restoran');
    assert.strictEqual(pesananMod.getLabelPajakServer({ mode: 'ms' }, 'IDR'), 'SST');
    assert.strictEqual(pesananMod.getLabelPajakServer({ mode: 'auto' }, 'MYR'), 'SST');
    assert.strictEqual(pesananMod.getLabelPajakServer({ mode: 'auto' }, 'RM'), 'SST');

    // Hitungan pajak 0% (nonaktif) dan 10%/11% tidak berubah
    const tx0 = pesananMod.hitungPajakDanServiceServer(100000, { mode: 'id', pajakPersen: 0, servicePersen: 0 }, 'dine', 'IDR');
    assert.strictEqual(tx0.pajakLabel, 'Pajak Restoran');
    assert.strictEqual(tx0.pajakNilai, 0);
    assert.strictEqual(tx0.totalAkhir, 100000);

    const tx10 = pesananMod.hitungPajakDanServiceServer(100000, { mode: 'id', pajakPersen: 10, servicePersen: 0 }, 'dine', 'IDR');
    assert.strictEqual(tx10.pajakLabel, 'Pajak Restoran');
    assert.strictEqual(tx10.pajakNilai, 10000);
    assert.strictEqual(tx10.totalAkhir, 110000);

    const txInc = pesananMod.hitungPajakDanServiceServer(110000, { mode: 'id', pajakPersen: 10, termasukPajak: true }, 'dine', 'IDR');
    assert.strictEqual(txInc.pajakLabel, 'Pajak Restoran');
    assert.strictEqual(txInc.pajakNilai, 10000);
    assert.strictEqual(txInc.totalAkhir, 110000);

    const txMy = pesananMod.hitungPajakDanServiceServer(100, { mode: 'ms', pajakPersen: 6 }, 'dine', 'MYR');
    assert.strictEqual(txMy.pajakLabel, 'SST');
    assert.strictEqual(txMy.pajakNilai, 6);
    assert.strictEqual(txMy.totalAkhir, 106);

    // bahasa-core.js + lang-*.js getLabelPajak (ID -> Pajak Restoran, MY -> SST)
    const bahasaSrc = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    const storage = new Map();
    const bCtx = {
      window: {},
      document: { addEventListener() {}, querySelectorAll() { return []; }, getElementById() { return null; } },
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k),
      },
      navigator: { language: 'id-ID' },
      location: { search: '', pathname: '/kasir.html', href: 'https://kasirmudah.app/kasir.html' },
      URLSearchParams,
      console,
    };
    bCtx.window = bCtx;
    vm.runInNewContext(bahasaSrc, bCtx);
    assert.strictEqual(bCtx.getLabelPajak({ mode: 'id' }), 'Pajak Restoran');
    assert.strictEqual(bCtx.getLabelPajak({ mode: 'ms' }), 'SST');
    bCtx.localStorage.setItem('mata_uang_simbol', 'Rp');
    assert.strictEqual(bCtx.getLabelPajak({ mode: 'auto' }), 'Pajak Restoran');
    bCtx.localStorage.setItem('mata_uang_simbol', 'RM');
    assert.strictEqual(bCtx.getLabelPajak({ mode: 'auto' }), 'SST');

    // End-to-end toko ID: order baru selesai -> pajak_label 'Pajak Restoran' di DB, rekap, CSV; order lama 'PPN' tetap utuh
    const now = new Date().toISOString();
    const bulan = now.slice(0, 7);
    const pinBos = await hashPin('1111');
    sqlite.prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)'
    ).run('lic_id6', 'KDID6', 'Warung ID', 'id6@test.local', pinBos, '2099-12-31', 'PRO', 'bulanan', now, now);
    sqlite.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('set_neg_id6', 'negara_KDID6', 'ID', now, now);
    sqlite.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('set_pjk_id6', 'pajak_KDID6', JSON.stringify({ mode: 'id', pajakPersen: 10, servicePersen: 0, termasukPajak: false }), now, now);
    sqlite.prepare(
      'INSERT INTO menus (id, kedai, nama, harga, kategori, dapur, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 50, ?, 0, ?, ?)'
    ).run('mn_id6', 'KDID6', 'Bakso', 20000, 'Makanan', 'Dapur', 'porsi', now, now);

    // Order lama dengan label PPN sudah tersimpan (simulasi data historis)
    sqlite.prepare(
      'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, harga, total, status, bayar, kasir, lunas_at, no_struk, pajak_sen, pajak_label, pajak_persen, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 20000, 22000, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('ord_legacy_ppn', 'KDID6', 'M1', 'Bakso', 'mn_id6', 'selesai', 'Tunai', 'Kasir', now, 'STR-OLD-001', 200000, 'PPN', 10, now, now);

    const loginBos = await callWorker(worker, env, '/api/auth/login-pin', {
      body: { kode_warung: 'KDID6', peran: 'bos', nama: 'BOS', pin: '1111' },
    });
    assert.strictEqual(loginBos.status, 200, loginBos.text);
    const tokBos = loginBos.json.token;

    // Order baru dibuat & diselesaikan oleh BOS
    const ordNew = await callWorker(worker, env, '/api/order/create', {
      token: tokBos,
      body: {
        kode_warung: 'KDID6',
        meja: 'M2',
        menu: 'Bakso',
        menu_id: 'mn_id6',
        qty: 1,
        harga: 20000,
        total: 20000,
        status: 'baru',
      },
    });
    assert.strictEqual(ordNew.status, 200, ordNew.text);
    const idNew = ordNew.json.row.id;

    const ordDone = await callWorker(worker, env, '/api/order/update', {
      token: tokBos,
      body: {
        kode_warung: 'KDID6',
        id: idNew,
        data: { status: 'selesai', bayar: 'Tunai', kasir: 'BOS', total: 22000 },
      },
    });
    assert.strictEqual(ordDone.status, 200, ordDone.text);

    const rowNew = sqlite.prepare('SELECT pajak_label FROM orders WHERE id = ?').get(idNew);
    const rowOld = sqlite.prepare('SELECT pajak_label FROM orders WHERE id = ?').get('ord_legacy_ppn');
    assert.strictEqual(rowNew.pajak_label, 'Pajak Restoran', 'Order ID baru wajib memakai label Pajak Restoran');
    assert.strictEqual(rowOld.pajak_label, 'PPN', 'Data lama di DB tidak boleh diubah');

    // Rekap e-invoice dan CSV
    const rekap = await callWorker(worker, env, '/api/einvoice/rekap', {
      token: tokBos,
      body: { kode_warung: 'KDID6', bulan },
    });
    assert.strictEqual(rekap.status, 200, rekap.text);
    const allRekapRows = rekap.json.all_receipts || [];
    assert.ok(allRekapRows.some((r) => r.pajak_label === 'Pajak Restoran'), 'Rekap wajib memuat Pajak Restoran');
    assert.ok(allRekapRows.some((r) => r.pajak_label === 'PPN'), 'Rekap tetap menghormati label data lama PPN');

    const rekapCsv = await callWorker(worker, env, '/api/einvoice/rekap-csv', {
      token: tokBos,
      body: { kode_warung: 'KDID6', bulan },
    });
    assert.strictEqual(rekapCsv.status, 200, rekapCsv.text);
    assert.ok(rekapCsv.text.includes('Pajak Restoran') || (rekapCsv.json && String(rekapCsv.json.csv || '').includes('Pajak Restoran')), 'CSV rekap wajib memuat Pajak Restoran');

    // Pastikan UI tidak lagi menampilkan label preset ID "PPN" yang terlihat
    for (const rel of ['bos.html', 'bos.js', 'kasir.js', 'menu.html', 'worker/toko.mjs', 'worker/pesanan.mjs']) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(!/\bPPN\b/.test(content), `${rel} tidak boleh lagi memiliki label preset PPN`);
    }
  });

  console.log(`\nSemua tes paket-a2-qr-bukti-pajak selesai: ${passed}/2 lulus.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
