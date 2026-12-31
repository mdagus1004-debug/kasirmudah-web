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

async function callWorker(worker, env, pathname, { method = 'POST', body = null, token = '' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
    headers['X-Shop-Token'] = token;
  }
  const req = new Request('https://kasirmudah.app' + pathname, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text };
}

function setupEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  const now = new Date().toISOString();
  sqlite.prepare(
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, katalog, created_at, updated_at)
     VALUES ('lic_c', 'PKC', 'Warung Paket C', 'c@test.com', '1234', 1, '2099-12-31', 'RM 99', 'bulanan', 1, ?, ?)`
  ).run(now, now);
  sqlite.prepare(
    `INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES ('dp_c1', 'PKC', 'Dapur Utama', ?, ?)`
  ).run(now, now);
  sqlite.prepare(
    `INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('set_tz_c', 'tz_PKC', ?, ?, ?)`
  ).run(JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);
  sqlite.prepare(
    `INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES ('set_cur_c', 'mata_uang_PKC', ?, ?, ?)`
  ).run(JSON.stringify({ simbol: 'Rp', sen: '0', kode: 'IDR' }), now, now);

  const kv = makeMockKv();
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: kv, APP_ENV: 'test' };
  async function seedSessions() {
    const expiresAt = Date.now() + 24 * 3600 * 1000;
    await kv.put('shop_sess:tok_bos', JSON.stringify({ kode_warung: 'PKC', peran: 'bos', nama: 'Bos C', expiresAt }));
    await kv.put('shop_sess:tok_kas', JSON.stringify({ kode_warung: 'PKC', peran: 'kasir', nama: 'Kasir C', expiresAt }));
  }
  return { sqlite, env, seedSessions, bos: 'tok_bos', kasir: 'tok_kas' };
}

async function runTest(name, fn) {
  await fn();
  console.log('PASS:', name);
}

(async () => {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const worker = workerMod.default;

  await runTest('1. Edit semua mode cara_stok (porsi, resep, tidak) menjaga tanda habis manual PAKET-B3', async () => {
    const { sqlite, env, seedSessions, bos } = setupEnv();
    await seedSessions();

    const cPorsi = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Nasi Goreng', harga: 20000, modal: 8000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 10, tampil_sisa_katalog: 1 },
    });
    const cResep = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Mie Goreng', harga: 18000, dapur: 'Dapur Utama', cara_stok: 'resep' },
    });
    const cTidak = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Es Teh', harga: 5000, modal: 1000, dapur: 'Dapur Utama', cara_stok: 'tidak' },
    });
    assert.strictEqual(cPorsi.status, 200);
    assert.strictEqual(cResep.status, 200);
    assert.strictEqual(cTidak.status, 200);

    const idP = cPorsi.json.row.id;
    const idR = cResep.json.row.id;
    const idT = cTidak.json.row.id;

    // Tandai habis manual ketiga menu
    for (const id of [idP, idR, idT]) {
      const h = await callWorker(worker, env, '/api/menu/habis', {
        token: bos,
        body: { kode_warung: 'PKC', menu_id: id, habis: true },
      });
      assert.strictEqual(h.status, 200);
    }

    // Edit semua menu (termasuk mencoba menyelundupkan ditandai_habis: 0)
    const uP = await callWorker(worker, env, '/api/menu/update', {
      token: bos,
      body: { kode_warung: 'PKC', id: idP, data: { nama: 'Nasi Goreng Spesial', harga: 25000, modal: 9000, stok: 15, ditandai_habis: 0 } },
    });
    const uR = await callWorker(worker, env, '/api/menu/update', {
      token: bos,
      body: { kode_warung: 'PKC', id: idR, data: { nama: 'Mie Goreng Tektek', harga: 22000, ditandai_habis: 0 } },
    });
    const uT = await callWorker(worker, env, '/api/menu/update', {
      token: bos,
      body: { kode_warung: 'PKC', id: idT, data: { nama: 'Es Teh Jumbo', harga: 7000, modal: 1500, ditandai_habis: 0 } },
    });
    assert.strictEqual(uP.status, 200);
    assert.strictEqual(uR.status, 200);
    assert.strictEqual(uT.status, 200);

    for (const id of [idP, idR, idT]) {
      const row = sqlite.prepare('SELECT nama, ditandai_habis FROM menus WHERE id = ?').get(id);
      assert.strictEqual(Number(row.ditandai_habis), 1, 'ditandai_habis tidak boleh berubah saat edit');
    }
    assert.strictEqual(sqlite.prepare('SELECT nama FROM menus WHERE id = ?').get(idP).nama, 'Nasi Goreng Spesial');
    assert.strictEqual(sqlite.prepare('SELECT nama FROM menus WHERE id = ?').get(idR).nama, 'Mie Goreng Tektek');
    assert.strictEqual(sqlite.prepare('SELECT nama FROM menus WHERE id = ?').get(idT).nama, 'Es Teh Jumbo');
  });

  await runTest('2. Tukar cara stok: porsi->resep, resep->porsi hapus rincian_menu lama, resep->tidak hapus rincian_menu lama, log akurat', async () => {
    const { sqlite, env, seedSessions, bos } = setupEnv();
    await seedSessions();

    const b1 = await callWorker(worker, env, '/api/bahan/buat', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Mie Telur', satuan: 'gram', stok_awal: 1000, harga_beli: 20 },
    });
    assert.strictEqual(b1.status, 200);
    const bId = b1.json.row.id;

    // porsi -> resep
    const c1 = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Bakmi', harga: 20000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 12, tampil_sisa_katalog: 1 },
    });
    const m1 = c1.json.row.id;
    const sw1 = await callWorker(worker, env, '/api/menu/tukar-cara', {
      token: bos,
      body: { kode_warung: 'PKC', menu_id: m1, cara_stok_baru: 'resep', rincian: [{ bahan_id: bId, qty: 100, satuan: 'gram' }] },
    });
    assert.strictEqual(sw1.status, 200);
    assert.strictEqual(sw1.json.tampil_sisa_katalog, 0);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS n FROM rincian_menu WHERE menu_id = ?').get(m1).n, 1);

    // resep -> porsi: rincian lama WAJIB terhapus
    const sw2 = await callWorker(worker, env, '/api/menu/tukar-cara', {
      token: bos,
      body: { kode_warung: 'PKC', menu_id: m1, cara_stok_baru: 'porsi', stok_awal: 7 },
    });
    assert.strictEqual(sw2.status, 200);
    assert.strictEqual(sw2.json.cara_stok, 'porsi');
    assert.strictEqual(sw2.json.stok_baru, 7);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS n FROM rincian_menu WHERE menu_id = ?').get(m1).n, 0, 'rincian_menu lama harus terhapus saat resep -> porsi');

    // tidak -> porsi: log dari='tidak', ke='porsi'
    const c2 = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Air Mineral', harga: 4000, dapur: 'Dapur Utama', cara_stok: 'tidak' },
    });
    const m2 = c2.json.row.id;
    const sw3 = await callWorker(worker, env, '/api/menu/tukar-cara', {
      token: bos,
      body: { kode_warung: 'PKC', menu_id: m2, cara_stok_baru: 'porsi', stok_awal: 30 },
    });
    assert.strictEqual(sw3.status, 200);

    // porsi -> resep -> tidak: rincian lama WAJIB terhapus
    const sw4 = await callWorker(worker, env, '/api/menu/tukar-cara', {
      token: bos,
      body: { kode_warung: 'PKC', menu_id: m2, cara_stok_baru: 'resep', rincian: [{ bahan_id: bId, qty: 50, satuan: 'gram' }] },
    });
    assert.strictEqual(sw4.status, 200);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS n FROM rincian_menu WHERE menu_id = ?').get(m2).n, 1);

    const sw5 = await callWorker(worker, env, '/api/menu/tukar-cara', {
      token: bos,
      body: { kode_warung: 'PKC', menu_id: m2, cara_stok_baru: 'tidak' },
    });
    assert.strictEqual(sw5.status, 200);
    assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS n FROM rincian_menu WHERE menu_id = ?').get(m2).n, 0, 'rincian_menu lama harus terhapus saat resep -> tidak');

    const logs = sqlite.prepare("SELECT dari, ke FROM logs WHERE aksi = 'TUKAR_CARA_STOK'").all();
    assert.ok(logs.some((l) => l.dari === 'porsi' && l.ke === 'resep'));
    assert.ok(logs.some((l) => l.dari === 'resep' && l.ke === 'porsi'));
    assert.ok(logs.some((l) => l.dari === 'tidak' && l.ke === 'porsi'));
    assert.ok(logs.some((l) => l.dari === 'resep' && l.ke === 'tidak'));
  });

  await runTest('3. Varian terikat menu_id: bertahan saat ganti nama, abaikan kunci nama lama, masuk total pesanan, terhapus saat hapus menu', async () => {
    const { sqlite, env, seedSessions, bos, kasir } = setupEnv();
    await seedSessions();

    const c1 = await callWorker(worker, env, '/api/menu/create', {
      token: bos,
      body: { kode_warung: 'PKC', nama: 'Soto Ayam', harga: 20000, dapur: 'Dapur Utama', cara_stok: 'porsi', stok: 20 },
    });
    const mId = c1.json.row.id;

    // Simpan varian terikat menu_id (plus kunci nama palsu untuk membuktikan server tidak membaca kunci nama)
    const opsiSave = await callWorker(worker, env, '/api/setting/set', {
      token: bos,
      body: {
        kode_warung: 'PKC',
        key: 'menu_opsi',
        data: {
          [mId]: [{ id: 'v_jumbo', nama: 'Jumbo', tambah: 5000 }, { id: 'v_biasa', nama: 'Biasa', tambah: 0 }],
          'Soto Ayam Lamongan': [{ id: 'v_palsu', nama: 'Jumbo', tambah: 99000 }],
        },
      },
    });
    assert.strictEqual(opsiSave.status, 200);

    // Ganti nama menu
    const ren = await callWorker(worker, env, '/api/menu/update', {
      token: bos,
      body: { kode_warung: 'PKC', id: mId, data: { nama: 'Soto Ayam Lamongan' } },
    });
    assert.strictEqual(ren.status, 200);

    // Pesan varian Jumbo -> harus pakai tambah=5000 (bukan 99000 dari kunci nama!)
    const ord = await callWorker(worker, env, '/api/order/create', {
      token: kasir,
      body: {
        kode_warung: 'PKC',
        rowId: 'ord_var_1',
        data: {
          meja: 'M1',
          menu: 'Soto Ayam Lamongan',
          menu_id: mId,
          qty: 2,
          harga: '25000',
          total: '50000',
          items: JSON.stringify({ v: 'Jumbo', c: 'tanpa seledri' }),
        },
      },
    });
    assert.strictEqual(ord.status, 200);
    const savedOrd = sqlite.prepare('SELECT harga, total, items FROM orders WHERE id = ?').get('ord_var_1');
    assert.strictEqual(Number(savedOrd.harga), 25000);
    assert.strictEqual(Number(savedOrd.total), 50000);
    assert.strictEqual(JSON.parse(savedOrd.items).v, 'Jumbo');

    // Hapus menu -> entri varian untuk mId di settings ikut terhapus
    const del = await callWorker(worker, env, '/api/menu/delete', {
      token: bos,
      body: { kode_warung: 'PKC', id: mId },
    });
    assert.strictEqual(del.status, 200);
    const afterOpsi = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('menu_opsi_PKC').value);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(afterOpsi, mId), false, 'Kunci varian menu_id wajib terhapus saat menu dihapus');

    // Uji helper bahasa-core.js getMenuVarianList strictly by menu_id
    const storage = new Map([
      ['km_menu_opsi_PKC', JSON.stringify({ [mId]: [{ id: 'v1', nama: 'Pedas', tambah: 2000 }], 'Soto Ayam': [{ nama: 'Lama', tambah: 1000 }] })],
    ]);
    const sb = {
      window: null,
      document: { documentElement: { lang: 'id' }, addEventListener() {}, querySelectorAll() { return []; }, getElementById() { return null; } },
      localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
      location: { reload() {} },
      console, setTimeout, clearTimeout,
    };
    sb.window = sb;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'), sb, { filename: 'bahasa-core.js' });
    assert.strictEqual(sb.getMenuVarianList('Soto Ayam Lamongan', 'PKC').length, 0, 'getMenuVarianList tidak boleh jatuh ke nama menu');
    const byId = sb.getMenuVarianList(mId, 'PKC');
    assert.strictEqual(byId.length, 1);
    assert.strictEqual(byId[0].id, 'v1');
    assert.strictEqual(byId[0].nama, 'Pedas');
    assert.strictEqual(byId[0].tambah, 2000);
  });

  await runTest('4. Duplikat menu menyalin cara_stok, resep, varian (id baru) ke form Tambah tanpa menyalin ditandai_habis', async () => {
    const bosSrc = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    // Ekstrak fungsi helper duplikat & form dari bos.js dengan stub DOM minimal
    const els = new Map();
    const getEl = (id) => {
      if (!els.has(id)) {
        els.set(id, {
          id, value: '', textContent: '', innerHTML: '', checked: false, disabled: false,
          options: [], attrs: {},
          classList: {
            _set: new Set(),
            add(...xs) { xs.forEach((x) => this._set.add(x)); },
            remove(...xs) { xs.forEach((x) => this._set.delete(x)); },
            toggle(x, force) { if (force === undefined) { if (this._set.has(x)) this._set.delete(x); else this._set.add(x); } else if (force) this._set.add(x); else this._set.delete(x); },
            contains(x) { return this._set.has(x); },
          },
          setAttribute(k, v) { this.attrs[k] = v; },
          removeAttribute(k) { delete this.attrs[k]; },
          hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
          appendChild(o) { if (this.options) this.options.push(o); },
          scrollIntoView() {}, focus() {},
        });
      }
      return els.get(id);
    };
    const radios = {
      inMenuCaraTidak: getEl('inMenuCaraTidak'),
      inMenuCaraPorsi: getEl('inMenuCaraPorsi'),
      inMenuCaraResep: getEl('inMenuCaraResep'),
    };
    radios.inMenuCaraPorsi.checked = true;

    const ctx = {
      window: null,
      document: {
        getElementById: getEl,
        createElement: () => ({ value: '', text: '' }),
        querySelector: (sel) => {
          if (sel === 'input[name="inMenuCaraStok"]:checked') {
            return Object.values(radios).find((r) => r.checked) || null;
          }
          return null;
        },
      },
      KODE: 'PKC',
      _lastMenuKategori: 'Makanan',
      _menuFotoPreviewUrl: '',
      _bahanSuggestCache: [{ id: 'bh_1', nama: 'Beras', satuan: 'gram', stok: 1000, harga_beli: 10 }],
      _bahanSuggestLoaded: true,
      _resepFormRows: [],
      _resepRowSeq: 1,
      _menuFormMode: 'tambah',
      _menuEditId: '',
      _menuEditOrigCara: '',
      _menuEditOrigNama: '',
      _varianFormRows: [],
      _varianRowSeq: 1,
      db: {
        menus: [{
          id: 'mn_orig', n: 'Nasi Uduk', h: 15000, modal: 0, d: 'Dapur Utama', kategori: 'Makanan',
          cara_stok: 'resep', stok: 0, diskon: 10, foto_url: 'https://img.test/uduk.jpg',
          tampil_sisa_katalog: 0, ditandai_habis: 1, ditandai_habis_oleh: 'Bos', ditandai_habis_pada: '2026-12-20T00:00:00Z',
        }],
      },
      TT: (_k, fb) => fb,
      FM: (v) => 'Rp' + v,
      esc: (v) => String(v || ''),
      escAttr: (v) => String(v || ''),
      toAngka: (v) => Number(String(v || '').replace(/[^0-9.-]/g, '')) || 0,
      getMenuLowThresh: () => 5,
      defaultMenuSvg: () => 'data:image/svg+xml,',
      hapusFotoTerpilihMenu: () => {},
      muatBahanSuggestResep: async () => {},
      renderBarisResepForm: () => {},
      onChangeCaraStokMenu: () => {},
      updateMenuFormPreview: () => {},
      tampilFeedbackBos: () => {},
      _simpanDraftMenuBos: () => {},
      _hapusDraftMenuBos: () => {},
      apiPost: async (p) => {
        if (p === '/api/rincian/list') {
          return { rows: [{ bahan_id: 'bh_1', bahan_nama: 'Beras', qty: 150, satuan: 'gram' }] };
        }
        return {};
      },
      console, Date, Math, Number, String, Array, Object, Set, JSON,
    };
    ctx.window = {
      makeVarianId: () => 'v_new_' + Math.random().toString(36).slice(2, 6),
      getMenuVarianList: (id) => (id === 'mn_orig' ? [{ id: 'v_orig_1', nama: 'Telur Balado', tambah: 4000 }] : []),
    };

    const startIdx = bosSrc.indexOf('function genVarianRowId()');
    const endIdx = bosSrc.indexOf('async function editMenu(id, btnEl)');
    const endDupIdx = bosSrc.indexOf('async function simpanEditMenu(btn)');
    assert.ok(startIdx > 0 && endIdx > startIdx && endDupIdx > endIdx, 'Fungsi form menu bos.js harus ditemukan');
    vm.runInNewContext(bosSrc.slice(startIdx, endDupIdx), ctx, { filename: 'bos.form.slice.js' });

    await ctx.duplikatMenu('mn_orig');
    assert.strictEqual(ctx._menuFormMode, 'duplikat');
    assert.strictEqual(ctx._menuEditId, '', 'Duplikat tidak boleh mengisi _menuEditId agar disimpan sebagai menu baru');
    assert.strictEqual(getEl('inMenuNama').value, 'Nasi Uduk (Salinan)');
    assert.strictEqual(radios.inMenuCaraResep.checked, true);
    assert.strictEqual(ctx._resepFormRows.length, 1);
    assert.strictEqual(ctx._resepFormRows[0].bahan_id, 'bh_1');
    assert.strictEqual(ctx._varianFormRows.length, 1);
    assert.strictEqual(ctx._varianFormRows[0].nama, 'Telur Balado');
    assert.notStrictEqual(ctx._varianFormRows[0].id, 'v_orig_1', 'Varian hasil duplikat harus memakai id baru');
    assert.strictEqual(ctx.db.menus[0].ditandai_habis, 1, 'Menu asal tidak boleh berubah');
    assert.strictEqual(getEl('btnTambahMenu').textContent, 'Tambah Menu');
  });

  await runTest('5. Pemeriksaan statis: tidak ada prompt di editMenu, semua lookup varian pakai .id, sw.js kasirmudah-v78', async () => {
    const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
    const pelayanJs = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');
    const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');
    const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

    const editMatch = bosJs.match(/async function editMenu\([\s\S]*?\n\}/);
    assert.ok(editMatch && !/\bprompt\(/.test(editMatch[0]), 'editMenu tidak boleh lagi memakai prompt()');
    const simpanEditMatch = bosJs.match(/async function simpanEditMenu\([\s\S]*?\n\}/);
    assert.ok(simpanEditMatch && !/ditandai_habis\s*:/.test(simpanEditMatch[0]), 'simpanEditMenu tidak boleh menyentuh ditandai_habis');

    assert.strictEqual(/getMenuVarianList\(\s*[a-zA-Z_$][\w$]*\.n\b/.test(bosJs), false, 'bos.js tidak boleh lookup varian dengan .n');
    assert.strictEqual(/getVarianForMenuKasir\(\s*[a-zA-Z_$][\w$]*\.n\b/.test(kasirJs), false, 'kasir.js tidak boleh lookup varian dengan .n');
    assert.strictEqual(/getVarianForMenuPelayan\(\s*[a-zA-Z_$][\w$]*\.n\b/.test(pelayanJs), false, 'pelayan.js tidak boleh lookup varian dengan .n');
    assert.strictEqual(/getVarianForMenu\(\s*[a-zA-Z_$][\w$]*\.n\b/.test(menuHtml), false, 'menu.html tidak boleh lookup varian dengan .n');

    assert.ok(bosJs.includes('duplikatMenu('), 'bos.js harus merender tombol Duplikat');
    assert.ok(swJs.includes("const CACHE = 'kasirmudah-v78';"), 'sw.js wajib kasirmudah-v78');
  });

  await runTest('6. Pratinjau Pilihan B: default tersembunyi, klik Lihat Pratinjau tampil full lebar rata kiri, simpan km_bos_view_', async () => {
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');

    assert.ok(bosHtml.includes('id="btnTogglePratinjauMenu"'), 'Tombol Lihat Pratinjau wajib ada');
    assert.ok(bosHtml.includes('id="menuPreviewPanel" class="menu-preview-panel hidden"'), 'Panel #menuPreviewPanel wajib hidden secara default');
    assert.ok(bosHtml.includes('id="btnSembunyiPratinjauMenu"'), 'Tombol Sembunyikan Pratinjau wajib ada di dalam panel');
    assert.ok(styleCss.includes('.menu-preview-card-wrap{width:100%;max-width:none;margin:0;text-align:left}'), 'Pratinjau wajib full lebar dan rata kiri');
    assert.ok(!styleCss.includes('grid-template-columns:220px minmax(0,1fr)'), 'Grid lama 220px tidak boleh ada lagi');

    const savedViews = [];
    let previewRendered = 0;
    const mkEl = (id, initClasses = []) => {
      const set = new Set(initClasses);
      return {
        id, textContent: '', attrs: {},
        classList: {
          add: (c) => set.add(c),
          remove: (c) => set.delete(c),
          toggle: (c, f) => (f === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (f ? set.add(c) : set.delete(c))),
          contains: (c) => set.has(c),
        },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] || ''; },
      };
    };
    const panel = mkEl('menuPreviewPanel', ['menu-preview-panel', 'hidden']);
    const btnToggle = mkEl('btnTogglePratinjauMenu');
    const pCtx = {
      window: { _tulisBosView: (patch) => savedViews.push(patch) },
      document: { getElementById: (id) => (id === 'menuPreviewPanel' ? panel : id === 'btnTogglePratinjauMenu' ? btnToggle : null) },
      TT: (_k, fb) => fb,
      updateMenuFormPreview: () => { previewRendered += 1; },
    };
    const pStart = bosJs.indexOf('var _menuPreviewOpen = false;');
    const pEnd = bosJs.indexOf('function updateMenuFormPreview()');
    assert.ok(pStart > 0 && pEnd > pStart, 'Blok togglePratinjauMenuBos harus ditemukan di bos.js');
    vm.runInNewContext(bosJs.slice(pStart, pEnd), pCtx, { filename: 'bos.pratinjau.slice.js' });

    // Default tanpa klik: tersembunyi
    pCtx.syncPratinjauMenuUI();
    assert.strictEqual(panel.classList.contains('hidden'), true, 'Default tanpa klik harus tersembunyi');
    assert.strictEqual(btnToggle.textContent, 'Lihat Pratinjau');
    assert.strictEqual(btnToggle.getAttribute('aria-expanded'), 'false');

    // Klik Lihat Pratinjau: tampil & tersimpan ke km_bos_view_
    pCtx.togglePratinjauMenuBos();
    assert.strictEqual(panel.classList.contains('hidden'), false, 'Setelah klik Lihat Pratinjau panel harus tampil');
    assert.strictEqual(btnToggle.textContent, 'Sembunyikan Pratinjau');
    assert.strictEqual(btnToggle.getAttribute('aria-expanded'), 'true');
    assert.ok(previewRendered >= 1, 'updateMenuFormPreview harus dipanggil saat pratinjau dibuka');
    assert.strictEqual(savedViews.at(-1).menuPreviewOpen, true);

    // Klik Sembunyikan Pratinjau: tutup lagi & tersimpan
    pCtx.togglePratinjauMenuBos(false);
    assert.strictEqual(panel.classList.contains('hidden'), true, 'Setelah klik Sembunyikan Pratinjau panel harus tersembunyi lagi');
    assert.strictEqual(btnToggle.textContent, 'Lihat Pratinjau');
    assert.strictEqual(savedViews.at(-1).menuPreviewOpen, false);

    // Pastikan hanya 1 tombol #btnTambahMenu, tidak sticky/fixed, di paling bawah form + tombol Batal kecil di bawahnya
    assert.strictEqual((bosHtml.match(/id="btnTambahMenu"/g) || []).length, 1, 'Harus ada tepat 1 tombol #btnTambahMenu');
    assert.ok(bosHtml.includes('id="btnBatalFormMenu"'), 'Tombol Batal kecil di bawah tombol simpan harus ada');
    const idxVarian = bosHtml.indexOf('id="menuFormLanjutan"');
    const idxNote = bosHtml.indexOf('id="menuStickySaveNote"');
    const idxDraft = bosHtml.indexOf('id="menuDraftBadge"');
    const idxSubmit = bosHtml.indexOf('id="btnTambahMenu"');
    const idxBatal = bosHtml.indexOf('id="btnBatalFormMenu"');
    assert.ok(idxVarian > 0 && idxDraft > idxVarian && idxNote > idxVarian && idxSubmit > idxNote && idxBatal > idxSubmit, 'Urutan wajib: Varian -> Draft/Peringatan -> Tambah Menu -> Batal');
    const submitCssMatch = styleCss.match(/\.menu-sticky-submit-bar\s*\{([^}]*)\}/);
    assert.ok(submitCssMatch, '.menu-sticky-submit-bar rule harus ada');
    assert.ok(/position\s*:\s*static/.test(submitCssMatch[1]), '.menu-sticky-submit-bar wajib position:static');
    assert.ok(!/position\s*:\s*(?:sticky|fixed)/.test(submitCssMatch[1]), '.menu-sticky-submit-bar tidak boleh sticky/fixed');
    assert.ok(!/@media\s*\(max-width:\s*719px\)\s*\{[^@]*\.menu-sticky-submit-bar/.test(styleCss), 'Tidak boleh ada override bottom/sticky mobile untuk .menu-sticky-submit-bar');
  });

  console.log('SEMUA TES PAKET-C LULUS');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
