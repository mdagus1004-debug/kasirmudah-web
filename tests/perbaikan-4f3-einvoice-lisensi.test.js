// tests/perbaikan-4f3-einvoice-lisensi.test.js
// Verifikasi Perbaikan 4F3: dinding negara di e-invoice dan halaman lisensi.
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
      ADMIN_PASSWORD: 'test-admin-password-4f3',
      SESSION_SECRET: 'test-session-secret-4f3-0123456789abcdef',
      GATEWAY_ENC_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    },
  };
}

async function seedShop(env, kode, negara, extra = {}) {
  const { buildNewShopSettingsEntries } = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, tier, periode, status, sampai_tanggal, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind('lic_' + kode, kode, extra.nama || ('Warung ' + kode), 'owner@example.test', 'RM 99', 'bulanan', 'Aktif', '2099-12-31', now, now).run();
  const entries = buildNewShopSettingsEntries(kode, negara, {}, now);
  for (const e of entries) {
    await env.DB.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).bind('set_' + kode + '_' + e.key, e.key, JSON.stringify(e.value), now, now).run();
  }
}

function makeFakeElement(id) {
  const classes = new Set();
  const el = {
    id,
    textContent: '',
    innerHTML: '',
    placeholder: '',
    value: '',
    src: '',
    alt: '',
    disabled: false,
    style: {},
    removed: false,
    attributes: {},
    classList: {
      add(...xs) { xs.forEach((x) => classes.add(x)); },
      remove(...xs) { xs.forEach((x) => classes.delete(x)); },
      toggle(x, force) {
        if (force === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); }
        else if (force) classes.add(x);
        else classes.delete(x);
      },
      contains(x) { return classes.has(x); },
    },
    getAttribute(k) { return this.attributes[k]; },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    remove() { this.removed = true; this.innerHTML = ''; this.textContent = ''; },
  };
  return el;
}

function loadBosEinvoiceHelpers(kode, negara) {
  const snippet = loadFile('bos-einvoice.js');
  assert.ok(snippet.includes('// KESIAPAN E-INVOICE & ADAPTER MYINVOIS (Paket C)'), 'Blok e-invoice bos-einvoice.js harus ditemukan');

  const elements = new Map();
  const ids = [
    'einvoiceFieldsMY', 'einvoiceFieldsID', 'einvoiceMyInvoisSection', 'einvoiceIdCsvOnlyNote',
    'myinvoisSubmissionsWrap', 'einvoiceRekapHint', 'einvoiceTplInfo', 'einvoiceCardSub',
    'einvoiceHelpLinkWrap', 'einvoiceSubmissionsTitle', 'einvoiceApiHeading', 'einvoiceApiSub',
    'lblEinvIdNpwp', 'einvIdNpwp', 'lblEinvIdPkp', 'einvIdPkp',
    'lblEinvMyTin', 'einvMyTin', 'lblEinvMySsm', 'einvMySsm', 'lblEinvMySst', 'einvMySst',
    'lblEinvMyMsic', 'einvMyMsic', 'lblEinvMyBidang', 'einvMyBidang', 'lblEinvMyAlamat', 'einvMyAlamat',
    'lblMyinvoisMode', 'myinvoisMode', 'lblMyinvoisTin', 'myinvoisTin',
    'lblMyinvoisClientId', 'myinvoisClientId', 'lblMyinvoisClientSecret', 'myinvoisClientSecret',
    'btnSimpanMyInvois', 'myinvoisSigNote', 'myinvoisSubmissionsList', 'einvoiceRekapBody',
    'einvoiceRekapStatus', 'einvoicePajakInfo', 'einvoiceTaxIdWarning', 'einvoiceTglAwal',
    'einvoiceTglAkhir', 'einvoiceBulanInput', 'btnSimpanEinvoicePajak',
  ];
  for (const id of ids) elements.set(id, makeFakeElement(id));
  elements.get('einvoiceFieldsMY').classList.add('hidden');
  elements.get('einvoiceFieldsID').classList.add('hidden');
  elements.get('einvoiceMyInvoisSection').classList.add('hidden');
  elements.get('einvoiceIdCsvOnlyNote').classList.add('hidden');
  elements.get('myinvoisSubmissionsWrap').classList.add('hidden');

  const apiCalls = [];
  const doc = {
    getElementById(id) {
      const el = elements.get(id);
      if (!el || el.removed) return null;
      return el;
    },
  };
  const win = {
    negaraWarungAktif: () => negara,
    getEinvoiceInfoWarung: () => (negara === 'ID'
      ? { negara: 'ID', jenis: 'coretax', nama: 'Coretax', taxLabel: 'NPWP', helpTitle: 'Panduan Coretax', helpUrl: 'https://coretaxdjp.pajak.go.id' }
      : { negara: 'MY', jenis: 'myinvois', nama: 'MyInvois', taxLabel: 'TIN', helpTitle: 'Panduan MyInvois', helpUrl: 'https://myinvois.hasil.gov.my' }),
  };
  const ctx = {
    KODE: kode,
    NEGARA: negara,
    window: win,
    document: doc,
    TT: (_k, fb) => fb || _k,
    esc: (s) => String(s ?? ''),
    escAttr: (s) => String(s ?? ''),
    FM: (n) => String(n ?? 0),
    apiPost: async (url, payload) => {
      apiCalls.push({ url, payload });
      if (url === '/api/einvoice/config-get') return { ok: true, negara, pajak_identitas: { my: {}, id: {} } };
      if (url === '/api/einvoice/config-save') return { ok: true, negara };
      if (url === '/api/einvoice/rekap') return { ok: true, jumlah_struk: 0, total_penjualan: 0, total_pajak: 0, consolidated: { items: [] }, individual: { items: [] } };
      if (url === '/api/einvoice/reminder') return { ok: true, show: false };
      if (url === '/api/einvoice/myinvois-config-get') return { ok: true, negara, config: { mode: 'sandbox' } };
      if (url === '/api/einvoice/myinvois-submissions') return { ok: true, rows: [] };
      return { ok: true };
    },
    resolveActionBtn: () => null,
    setBtnBusy: () => {},
    tampilFeedbackBos: () => {},
    tanganiErrorBos: (e) => { throw e; },
    todayYmdTzFallback: () => '2026-12-01',
    formatWaktuRiwayatStok: (v) => String(v || ''),
    Map, Array, Object, String, Number, Boolean, JSON, Date, Promise,
    setTimeout,
  };
  vm.runInNewContext(snippet, ctx);
  return { ctx, doc, elements, apiCalls };
}

function loadBahasaCoreCtx(storage = {}) {
  const src = loadFile('bahasa-core.js');
  const store = { ...storage };
  const ctx = {
    window: {},
    document: {
      readyState: 'loading',
      addEventListener: () => {},
      querySelectorAll: () => [],
      getElementById: () => null,
      documentElement: { lang: 'id' },
    },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    location: { search: '', pathname: '/' },
    navigator: { language: 'id-ID' },
    URLSearchParams, Intl, Object, Array, String, Number, Boolean, JSON, Date, Promise, Math, RegExp,
    setTimeout, clearTimeout,
    fetch: async () => ({ ok: false }),
  };
  ctx.window = ctx;
  vm.runInNewContext(src, ctx);
  return ctx;
}

function extractVisibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('✓', name);
  }

  // 1. Markup awal HTML netral negara
  await test('1. Markup awal bos.html, kasir.html, perpanjang.html, tambahan.html bebas nama negara', () => {
    const bosHtml = loadFile('bos.html');
    const einvCardMatch = bosHtml.match(/id="cardEinvoicePajakBos"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<div class="bos-settings-group"/);
    assert.ok(einvCardMatch, 'cardEinvoicePajakBos harus ditemukan di bos.html');
    const einvCardText = extractVisibleText(einvCardMatch[0]);
    for (const forbidden of ['Coretax', 'MyInvois', 'LHDN', 'NPWP', 'TIN', 'BRN', 'SSM', 'MSIC']) {
      assert.ok(!new RegExp('\\b' + forbidden + '\\b', 'i').test(einvCardText), `bos.html awal e-invoice tidak boleh memuat "${forbidden}"`);
    }
    const rekapMatch = bosHtml.match(/id="einvoiceRekapCard"[\s\S]*?id="saluranRekapCard"/);
    assert.ok(rekapMatch, 'einvoiceRekapCard harus ditemukan di bos.html');
    const rekapText = extractVisibleText(rekapMatch[0]);
    for (const forbidden of ['Coretax', 'MyInvois', 'LHDN']) {
      assert.ok(!new RegExp('\\b' + forbidden + '\\b', 'i').test(rekapText), `bos.html awal rekap e-invoice tidak boleh memuat "${forbidden}"`);
    }

    const kasirHtml = loadFile('kasir.html');
    const ksEinvMatch = kasirHtml.match(/id="kasirEinvoiceBox"[\s\S]*?data-ks-panel="jadwal"/);
    assert.ok(ksEinvMatch, 'kasirEinvoiceBox harus ditemukan di kasir.html');
    assert.ok(!/\b(TIN|NPWP|Coretax|MyInvois)\b/i.test(ksEinvMatch[0]), 'kasir.html awal e-invoice tidak boleh memuat TIN/NPWP/Coretax/MyInvois');

    for (const f of ['perpanjang.html', 'tambahan.html']) {
      const html = loadFile(f);
      const visible = extractVisibleText(html);
      for (const forbidden of ['RM 29', 'RM 59', 'RM 99', 'RM 290', 'RM 590', 'RM 990', 'RM 10', 'RM 15', 'RM 5', 'RM 25', '(RM)', 'Ringgit', 'Rupiah', "Touch 'n Go", 'DANA']) {
        assert.ok(!visible.includes(forbidden), `${f} markup awal tidak boleh memuat teks terlihat "${forbidden}"`);
      }
    }
  });

  // 2. Helper bahasa-core.js getEinvoiceInfoWarung membaca NEGARA_CONFIG
  await test('2. getEinvoiceInfoWarung di bahasa-core.js memakai NEGARA_CONFIG', () => {
    const idCtx = loadBahasaCoreCtx({ km_kode_warung: 'KM-ID-1', 'negara_KM-ID-1': 'ID' });
    const myCtx = loadBahasaCoreCtx({ km_kode_warung: 'KM-MY-1', 'negara_KM-MY-1': 'MY' });
    const unkCtx = loadBahasaCoreCtx({});
    assert.strictEqual(idCtx.getEinvoiceInfoWarung('KM-ID-1').jenis, 'coretax');
    assert.strictEqual(idCtx.getEinvoiceInfoWarung('KM-ID-1').nama, 'Coretax');
    assert.strictEqual(idCtx.getEinvoiceInfoWarung('KM-ID-1').taxLabel, 'NPWP');
    assert.strictEqual(myCtx.getEinvoiceInfoWarung('KM-MY-1').jenis, 'myinvois');
    assert.strictEqual(myCtx.getEinvoiceInfoWarung('KM-MY-1').nama, 'MyInvois');
    assert.strictEqual(myCtx.getEinvoiceInfoWarung('KM-MY-1').taxLabel, 'TIN');
    assert.strictEqual(unkCtx.getEinvoiceInfoWarung('').jenis, '');
  });

  // 3. Bos ID hanya Coretax (MyInvois dihapus dari DOM), Bos MY hanya MyInvois (Coretax dihapus dari DOM)
  await test('3. Bos ID hanya menampilkan Coretax & menghapus MyInvois dari DOM; Bos MY kebalikannya', async () => {
    const idBos = loadBosEinvoiceHelpers('KM-ID-BOS', 'ID');
    await idBos.ctx.muatEinvoiceBos();
    assert.strictEqual(idBos.doc.getElementById('einvoiceFieldsMY'), null, 'ID: einvoiceFieldsMY harus dihapus dari DOM');
    assert.strictEqual(idBos.doc.getElementById('einvoiceMyInvoisSection'), null, 'ID: einvoiceMyInvoisSection harus dihapus dari DOM');
    assert.strictEqual(idBos.doc.getElementById('myinvoisSubmissionsWrap'), null, 'ID: myinvoisSubmissionsWrap harus dihapus dari DOM');
    assert.ok(idBos.doc.getElementById('einvoiceFieldsID'), 'ID: einvoiceFieldsID wajib ada');
    assert.ok(idBos.elements.get('einvoiceCardSub').textContent.includes('Coretax'));
    assert.ok(idBos.elements.get('lblEinvIdNpwp').textContent.includes('NPWP'));
    assert.ok(!idBos.elements.get('einvoiceRekapHint').textContent.includes('MyInvois'));
    assert.ok(!idBos.elements.get('einvoiceTplInfo').textContent.includes('MyInvois'));
    assert.ok(!idBos.apiCalls.some((c) => c.url.includes('myinvois')), 'ID: tidak boleh memanggil endpoint myinvois');

    await idBos.ctx.simpanEinvoicePajakBos(null);
    const idSave = idBos.apiCalls.find((c) => c.url === '/api/einvoice/config-save');
    assert.strictEqual(idSave.payload.jenis, 'coretax');
    assert.strictEqual(idSave.payload.my, undefined, 'ID save tidak boleh mengirim payload my');

    const myBos = loadBosEinvoiceHelpers('KM-MY-BOS', 'MY');
    await myBos.ctx.muatEinvoiceBos();
    assert.strictEqual(myBos.doc.getElementById('einvoiceFieldsID'), null, 'MY: einvoiceFieldsID harus dihapus dari DOM');
    assert.strictEqual(myBos.doc.getElementById('einvoiceIdCsvOnlyNote'), null, 'MY: einvoiceIdCsvOnlyNote harus dihapus dari DOM');
    assert.ok(myBos.doc.getElementById('einvoiceFieldsMY'), 'MY: einvoiceFieldsMY wajib ada');
    assert.ok(myBos.doc.getElementById('einvoiceMyInvoisSection'), 'MY: einvoiceMyInvoisSection wajib ada');
    assert.ok(myBos.elements.get('einvoiceCardSub').textContent.includes('MyInvois'));
    assert.ok(myBos.elements.get('lblEinvMyTin').textContent.includes('TIN'));
    assert.ok(myBos.elements.get('lblEinvMySsm').textContent.includes('BRN'));
    assert.ok(!myBos.elements.get('einvoiceRekapHint').textContent.includes('Coretax'));
    assert.ok(!myBos.elements.get('einvoiceTplInfo').textContent.includes('Coretax'));
    assert.ok(myBos.apiCalls.some((c) => c.url === '/api/einvoice/myinvois-config-get'));

    await myBos.ctx.simpanEinvoicePajakBos(null);
    const mySave = myBos.apiCalls.find((c) => c.url === '/api/einvoice/config-save');
    assert.strictEqual(mySave.payload.jenis, 'myinvois');
    assert.strictEqual(mySave.payload.id, undefined, 'MY save tidak boleh mengirim payload id');
  });

  // 4. Kasir placeholder label NPWP vs TIN vs netral
  await test('4. Kasir memakai label NPWP (ID), TIN (MY), atau netral saat negara belum diketahui', () => {
    const kasirJs = loadFile('kasir.js');
    const fnMatch = kasirJs.match(/function _terapkanLabelPajakPembeliKasir\(\)\{[\s\S]*?\n\}/);
    assert.ok(fnMatch, '_terapkanLabelPajakPembeliKasir harus ada di kasir.js');
    for (const [neg, expected] of [['ID', 'NPWP'], ['MY', 'TIN'], ['', 'ID Pajak']]) {
      const inp = { placeholder: '' };
      const ctx = {
        KODE: 'KM-T',
        _einvoiceConfigKasir: neg ? { negara: neg } : null,
        window: { negaraWarungAktif: () => neg },
        document: { getElementById: () => inp },
        TT: (_k, fb) => fb,
        String,
      };
      vm.runInNewContext(fnMatch[0] + ';_terapkanLabelPajakPembeliKasir();', ctx);
      assert.ok(inp.placeholder.includes(expected), `Negara "${neg}" harus punya "${expected}", dapat "${inp.placeholder}"`);
    }
  });

  // 5. Halaman lisensi: netral sebelum negara diketahui, ID hanya Rupiah/DANA, MY hanya RM/TNG
  await test('5. Halaman lisensi netral saat negara belum diketahui, ID hanya Rp/DANA, MY hanya RM/TNG', async () => {
    const bayarJs = loadFile('bayar-lisensi.js');
    const perpHtml = loadFile('perpanjang.html');
    const perpScript = perpHtml.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/)[1];

    async function runLisensi(kode, negara, mataUang) {
      const nodes = [
        { getAttribute: () => '29', textContent: '' },
        { getAttribute: () => '59', textContent: '' },
        { getAttribute: () => '99', textContent: '' },
      ];
      const byId = new Map();
      const getEl = (id) => {
        if (!byId.has(id)) byId.set(id, makeFakeElement(id));
        return byId.get(id);
      };
      const ctx = {
        window: {
          getKodeWarung: () => kode,
          kmSaatBahasaSiap: () => {},
          negaraWarungAktif: () => '',
        },
        localStorage: { getItem: () => '' },
        sessionStorage: { getItem: () => null, setItem: () => {} },
        document: {
          hidden: false,
          addEventListener: () => {},
          getElementById: getEl,
          querySelectorAll: () => nodes,
        },
        fetch: async () => ({
          ok: true,
          json: async () => ({ ok: true, negara, mata_uang: mataUang, orders: [] }),
        }),
        Intl, Number, String, Math, JSON, Date, Promise, Array, Object, encodeURIComponent,
        setTimeout: () => 1, clearTimeout: () => {},
      };
      vm.runInNewContext(bayarJs + '\n' + perpScript, ctx);
      await ctx.deteksiMataUangToko();
      ctx.updateSemuaHargaTampilan();
      ctx.terapkanQrPembayaran(ctx.CURRENCY);
      return { ctx, nodes, byId };
    }

    // Netral (belum login / belum ada kode)
    const unk = await runLisensi('', '', '');
    assert.strictEqual(unk.ctx.CURRENCY, '');
    assert.ok(unk.nodes.every((n) => n.textContent === '-'), 'Harga harus "-" saat negara belum diketahui');
    assert.ok(!unk.byId.get('labelMataUangJumlah').textContent.includes('RM'));
    assert.ok(!unk.byId.get('labelMataUangJumlah').textContent.includes('Rp'));
    assert.strictEqual(unk.byId.get('qrPayImg').src, '');
    assert.strictEqual(unk.byId.get('qrScanHint').textContent, '');
    assert.strictEqual(unk.byId.get('negaraLisensiNotice').style.display, 'block');

    // ID
    const id = await runLisensi('KM-ID-LIS', 'ID', 'IDR');
    assert.strictEqual(id.ctx.CURRENCY, 'IDR');
    assert.strictEqual(id.nodes[0].textContent, 'Rp87.000');
    assert.ok(id.byId.get('labelMataUangJumlah').textContent.includes('(Rp)'));
    assert.ok(!id.byId.get('labelMataUangJumlah').textContent.includes('RM'));
    assert.strictEqual(id.byId.get('qrPayImg').src, 'dana.png');
    assert.ok(id.byId.get('qrScanHint').textContent.includes('DANA'));
    assert.ok(!id.byId.get('qrScanHint').textContent.includes("Touch 'n Go"));
    assert.strictEqual(id.byId.get('qrRecipientName').textContent, 'RAJA GABUS NUSANTARA');
    assert.ok(!id.ctx.formatPaketDisplayCabang('RM 29 Bulanan', false).includes('RM'));

    // MY
    const my = await runLisensi('KM-MY-LIS', 'MY', 'MYR');
    assert.strictEqual(my.ctx.CURRENCY, 'MYR');
    assert.strictEqual(my.nodes[0].textContent, 'RM 29');
    assert.ok(my.byId.get('labelMataUangJumlah').textContent.includes('(RM)'));
    assert.ok(!my.byId.get('labelMataUangJumlah').textContent.includes('Rp'));
    assert.strictEqual(my.byId.get('qrPayImg').src, 'tng.png');
    assert.ok(my.byId.get('qrScanHint').textContent.includes("Touch 'n Go"));
    assert.ok(!my.byId.get('qrScanHint').textContent.includes('DANA'));
    assert.strictEqual(my.byId.get('qrRecipientName').textContent, 'HAFIS MUHAMMAD');
  });

  // 6. Server: tolak simpan & kirim e-invoice negara sebelah 400; terima negara sendiri; dokumen lama tetap terbaca
  await test('6. Server menolak simpan/kirim e-invoice negara sebelah (400) dan menjaga dokumen lama tetap terbaca', async () => {
    const { env } = createEnv();
    await seedShop(env, 'KM-ID-SRV', 'ID');
    await seedShop(env, 'KM-MY-SRV', 'MY');

    const tokoMod = await import(pathToFileURL(path.join(ROOT, 'worker/toko.mjs')).href);
    const einvMod = await import(pathToFileURL(path.join(ROOT, 'worker/einvoice.mjs')).href);
    const myInvMod = await import(pathToFileURL(path.join(ROOT, 'worker/einvoice-myinvois.mjs')).href);

    assert.strictEqual(tokoMod.isEinvoiceJenisAllowedForNegara('coretax', 'ID'), true);
    assert.strictEqual(tokoMod.isEinvoiceJenisAllowedForNegara('myinvois', 'ID'), false);
    assert.strictEqual(tokoMod.isEinvoiceJenisAllowedForNegara('myinvois', 'MY'), true);
    assert.strictEqual(tokoMod.isEinvoiceJenisAllowedForNegara('coretax', 'MY'), false);

    const authId = { ok: true, kode: 'KM-ID-SRV', peran: 'bos', nama: 'Bos ID' };
    const authMy = { ok: true, kode: 'KM-MY-SRV', peran: 'bos', nama: 'Bos MY' };

    // ID menolak myinvois
    let r = await einvMod.handleEinvoiceConfigSave(env, authId, { jenis: 'myinvois', my: { tin: 'C12345678900' } });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    r = await einvMod.handleEinvoiceConfigSave(env, authId, { my: { ssm_brn: '202001012345' } });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    r = await myInvMod.handleMyInvoisConfigSave(env, authId, { mode: 'sandbox', tin: 'C12345678900' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    r = await myInvMod.handleMyInvoisSend(env, authId, { no_struk: 'STR-000001' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    r = await einvMod.handleEinvoiceExportTemplateCsv(env, authId, { template: 'myinvois', tanggal_awal: '2026-12-01', tanggal_akhir: '2026-12-02' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    // ID menerima coretax
    r = await einvMod.handleEinvoiceConfigSave(env, authId, { jenis: 'coretax', id: { npwp: '01.234.567.8-012.000', pkp: true } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.pajak_identitas.id.npwp, '01.234.567.8-012.000');

    // MY menolak coretax
    r = await einvMod.handleEinvoiceConfigSave(env, authMy, { jenis: 'coretax', id: { npwp: '01.234.567.8-012.000' } });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    r = await einvMod.handleEinvoiceConfigSave(env, authMy, { id: { pkp: true } });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    r = await einvMod.handleEinvoiceExportTemplateCsv(env, authMy, { template: 'coretax', tanggal_awal: '2026-12-01', tanggal_akhir: '2026-12-02' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.code, 'EINVOICE_NEGARA_MISMATCH');

    // MY menerima myinvois
    r = await einvMod.handleEinvoiceConfigSave(env, authMy, { jenis: 'myinvois', my: { tin: 'C12345678900', ssm_brn: '202001012345' } });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.pajak_identitas.my.tin, 'C12345678900');

    // Dokumen e-invoice lama tetap tersimpan utuh di DB; akses API MyInvois tetap khusus MY berfitur aktif
    await myInvMod.ensureMyInvoisTables(env);
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO einvoice_submissions (id, kedai, no_struk, mode, status, uuid, submission_uid, long_id, validation_url, error_message, attempts, sent_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind('sub_old_1', 'KM-ID-SRV', 'STR-000099', 'sandbox', 'valid', 'UUID-LAMA-123', 'SUID-1', '', 'https://myinvois.hasil.gov.my/uuid', '', 1, now, now, now).run();
    const rawOld = await env.DB.prepare('SELECT uuid, no_struk FROM einvoice_submissions WHERE id = ?').bind('sub_old_1').first();
    assert.strictEqual(rawOld.uuid, 'UUID-LAMA-123');
    assert.strictEqual(rawOld.no_struk, 'STR-000099');
    const subsIdDenied = await myInvMod.handleMyInvoisListSubmissions(env, authId, { limit: 10 });
    assert.strictEqual(subsIdDenied.ok, false);
    assert.strictEqual(subsIdDenied.status, 403);

    await env.DB.prepare(
      'INSERT INTO einvoice_submissions (id, kedai, no_struk, mode, status, uuid, submission_uid, long_id, validation_url, error_message, attempts, sent_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind('sub_old_my', 'KM-MY-SRV', 'STR-000100', 'sandbox', 'valid', 'UUID-MY-100', 'SUID-2', '', 'https://myinvois.hasil.gov.my/uuid-my', '', 1, now, now, now).run();
    const subs = await myInvMod.handleMyInvoisListSubmissions(env, authMy, { limit: 10 });
    assert.strictEqual(subs.ok, true);
    assert.strictEqual(subs.rows.length, 1);
    assert.strictEqual(subs.rows[0].uuid, 'UUID-MY-100');
    assert.strictEqual(subs.rows[0].no_struk, 'STR-000100');
  });

  // 7. Admin lisensi tetap boleh melihat kedua negara
  await test('7. admin_perpanjang.html secara eksplisit mendukung MY/RM dan ID/Rp sekaligus', () => {
    const adminHtml = loadFile('admin_perpanjang.html');
    assert.ok(adminHtml.includes('value="MY"') && adminHtml.includes('value="ID"'), 'Admin harus punya opsi MY dan ID');
    assert.ok(adminHtml.includes('fmtHargaAdmin') && adminHtml.includes('IDR') && adminHtml.includes('MYR'));
    assert.ok(adminHtml.includes('pemasukanBulanIniMYR') && adminHtml.includes('pemasukanBulanIniIDR'));
  });

  // 8. worker.mjs mengirim field negara di /api/payment/status
  await test('8. worker.mjs /api/payment/status mengirim field negara bersama mata_uang', () => {
    const workerSrc = loadFile('worker.mjs');
    const idx = workerSrc.indexOf("if (path === '/api/payment/status'");
    assert.ok(idx > 0);
    const block = workerSrc.slice(idx, idx + 4500);
    assert.ok(block.includes('getShopNegara(env, kode)'));
    assert.ok(block.includes('negara:'));
    assert.ok(block.includes('mata_uang: shopCurrency'));
  });

  console.log(`\nSemua tes perbaikan-4f3-einvoice-lisensi selesai: ${passed}/8 lulus.`);
}

run().catch((err) => {
  console.error('TES 4F3 GAGAL:', err);
  process.exit(1);
});
