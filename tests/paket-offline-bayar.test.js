import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const NEW_KEYS = [
  'byr_offline_banner',
  'byr_offline_aksi',
  'byr_gagal_buat_aman',
  'byr_timeout_buat_ragu',
  'byr_status_tidak_pasti_bukti',
  'byr_status_menunggu_cek_ulang',
  'byr_online_kembali',
  'byr_btn_offline_title',
];

function loadDict(lang) {
  const ctx = { window: null };
  ctx.window = ctx;
  ctx.KAMUS_KASIRMUDAH = {};
  vm.runInNewContext(read(`lang-${lang}.js`), ctx, { filename: `lang-${lang}.js` });
  return ctx.KAMUS_KASIRMUDAH[lang];
}

function makeEl(id, extra = {}) {
  const attrs = new Map(Object.entries(extra.attrs || {}));
  return {
    id,
    textContent: extra.textContent || '',
    innerHTML: extra.innerHTML || '',
    innerText: extra.innerText || '',
    value: extra.value || '',
    src: '',
    alt: '',
    className: extra.className || '',
    disabled: Boolean(extra.disabled),
    style: { ...(extra.style || {}) },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    removeAttribute(k) { attrs.delete(k); },
    scrollIntoView() {},
    focus() {},
    select() {},
    closest() { return this; },
  };
}

function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
}

function setupPayPageCtx({
  pageFile,
  lang = 'id',
  kode = 'KM-TEST-01',
  online = true,
  storageInit = {},
  fetchImpl,
  cekLisensiImpl,
  extraEls = {},
}) {
  const html = read(pageFile);
  const inlineMatch = html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(inlineMatch, `${pageFile} wajib punya script inline`);

  const dict = loadDict(lang);
  const els = new Map();
  const baseIds = [
    'kode', 'kodeInput', 'payMsg', 'offlinePayBanner', 'proofMsg', 'pollNetMsg',
    'statusListBox', 'statusAdminContact', 'paymentProofBox', 'btnKirimBukti',
    'ordNomor', 'ordPaket', 'ordJumlah', 'ordTanggal', 'ordBuktiFile', 'ordBuktiPreview',
    'labelMataUangJumlah', 'payExactAmount', 'qrPayImg', 'qrScanHint',
    'qrRecipientName', 'qrStepRecipientName', 'negaraLisensiNotice',
    'tierAktifInfo', 'cabangInfoBox', 'pageTitlePerpanjang', 'pageSubPerpanjang',
    'planTitleBulanan', 'planListBulanan', 'planTitleTahunan', 'planSubTahunan', 'planListTahunan',
    'tierInfoBox', 'addonButtonsWrap', 'rm99Notice', 'katalogNotice',
    'btnAddonPelayan', 'btnAddonKasir', 'btnAddonDapur', 'btnAddonMeja', 'btnAddonMenu',
    'btnAddonKatalog', 'btnAddonGrow',
  ];
  for (const id of baseIds) els.set(id, makeEl(id));
  for (const [id, spec] of Object.entries(extraEls)) els.set(id, makeEl(id, spec));

  const planBtns = [makeEl('planBtn0'), makeEl('planBtn1')];
  const hargaEls = [
    makeEl('harga29', { attrs: { 'data-rm': '29' } }),
    makeEl('harga59', { attrs: { 'data-rm': '59' } }),
  ];

  const listeners = new Map();
  const fetchCalls = [];
  let reloadCalls = 0;

  const nav = { onLine: online };
  const ls = makeStorage({ bahasa_hp: lang, ...storageInit });
  const ss = makeStorage();

  const doc = {
    hidden: false,
    getElementById: (id) => (els.has(id) ? els.get(id) : null),
    querySelectorAll: (sel) => {
      if (sel === '.plan-btn') return planBtns;
      if (sel === '.harga-display[data-rm]') return hargaEls;
      return [];
    },
    addEventListener: () => {},
    createElement: () => makeEl('tmp'),
    body: { appendChild() {}, removeChild() {} },
    execCommand: () => true,
  };

  let readyCb = null;
  const ctx = {
    console, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON, Error,
    Intl, setTimeout, clearTimeout, AbortController, encodeURIComponent,
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    navigator: nav,
    localStorage: ls,
    sessionStorage: ss,
    document: doc,
    location: { href: '', reload: () => { reloadCalls++; } },
    KURS_RM_RP: 3000,
    T: (k) => (dict && dict[k] !== undefined ? dict[k] : k),
    getKodeWarung: () => kode,
    setKodeWarung: (k) => { kode = k; },
    kmGetShopToken: () => 'tok-bos',
    cekLisensi: cekLisensiImpl || (async () => ({ ok: true, tier: 'RM 59', periode: 'bulanan', status: 'aktif', sampai_tanggal: '2027-01-01' })),
    isLisensiAktif: (lis) => Boolean(lis && lis.status === 'aktif'),
    normalizeTierWarung: (t) => t || 'RM 29',
    normalizePeriodeWarung: (p) => p || 'bulanan',
    kmSaatBahasaSiap: (cb) => { readyCb = cb; },
    terapkanTerjemahanOtomatis: () => {},
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    fetch: (url, opts) => {
      fetchCalls.push({ url, opts });
      if (fetchImpl) return fetchImpl(url, opts);
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, orders: [] }) });
    },
  };
  ctx.window = ctx;
  const sandbox = vm.createContext(ctx);
  vm.runInContext(read('riwayat-lipat.js'), sandbox, { filename: 'riwayat-lipat.js' });
  vm.runInContext(read('bayar-lisensi.js'), sandbox, { filename: 'bayar-lisensi.js' });
  vm.runInContext(inlineMatch[1], sandbox, { filename: `${pageFile}.inline.js` });

  return {
    sandbox,
    dict,
    els,
    planBtns,
    hargaEls,
    nav,
    fetchCalls,
    getReloadCalls: () => reloadCalls,
    emit: (ev) => (listeners.get(ev) || []).forEach((fn) => fn()),
    runReady: async () => { if (readyCb) await readyCb(); },
  };
}

test('1. 8 kunci kamus offline/error baru lengkap di ms/id/en dan netral negara/mata uang', () => {
  const ms = loadDict('ms');
  const id = loadDict('id');
  const en = loadDict('en');
  for (const k of NEW_KEYS) {
    assert.equal(typeof ms[k], 'string', `ms wajib punya ${k}`);
    assert.equal(typeof id[k], 'string', `id wajib punya ${k}`);
    assert.equal(typeof en[k], 'string', `en wajib punya ${k}`);
    assert.ok(ms[k].trim().length > 10, `ms.${k} terlalu pendek`);
    assert.ok(id[k].trim().length > 10, `id.${k} terlalu pendek`);
    assert.ok(en[k].trim().length > 10, `en.${k} terlalu pendek`);
    assert.notEqual(id[k], en[k], `${k} id dan en tidak boleh identik`);
    for (const [lng, val] of [['ms', ms[k]], ['id', id[k]], ['en', en[k]]]) {
      assert.ok(!/\b(Rp|RM|QRIS|DuitNow|DANA|Touch\s*'?\s*n\s*Go|Malaysia|Indonesia)\b/i.test(val), `${lng}.${k} tidak boleh menyebut negara/mata uang/penyedia: ${val}`);
    }
  }
});

test('2. Offline terdeteksi: banner tampil, tombol nonaktif, tidak memanggil fetch, di perpanjang.html & tambahan.html', async () => {
  for (const pageFile of ['perpanjang.html', 'tambahan.html']) {
    const html = read(pageFile);
    assert.ok(html.includes('id="offlinePayBanner"'), `${pageFile} wajib punya #offlinePayBanner`);
    assert.ok(!html.includes('offline.js'), `${pageFile} tetap mengikuti audit (tidak memuat offline.js)`);

    for (const lang of ['ms', 'id', 'en']) {
      const app = setupPayPageCtx({ pageFile, lang, online: false });
      await app.runReady();

      const banner = app.els.get('offlinePayBanner');
      assert.equal(banner.textContent, app.dict.byr_offline_banner, `${pageFile} (${lang}) banner offline wajib sesuai kamus`);
      assert.equal(banner.className, 'pay-msg err');

      for (const btn of app.planBtns) {
        assert.equal(btn.disabled, true, `${pageFile} (${lang}) tombol paket wajib nonaktif saat offline`);
        assert.equal(btn.getAttribute('data-km-offline-disabled'), '1');
        assert.equal(btn.getAttribute('title'), app.dict.byr_btn_offline_title);
      }
      assert.equal(app.els.get('btnKirimBukti').disabled, true);
      assert.equal(app.els.get('btnKirimBukti').getAttribute('title'), app.dict.byr_btn_offline_title);

      // Aksi bayar saat offline: tidak boleh memanggil fetch & tampilkan penjelasan aman
      if (pageFile === 'perpanjang.html') {
        await app.sandbox.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
      } else {
        await app.sandbox.ajukan(null, 'pelayan', 1, 'tambah_pelayan', 'RM 10 / bulan', 10);
      }
      assert.equal(app.els.get('payMsg').textContent, app.dict.byr_offline_aksi);
      assert.equal(app.els.get('payMsg').className, 'pay-msg err');

      await app.sandbox.kirimBuktiBayar();
      assert.equal(app.els.get('proofMsg').textContent, app.dict.byr_offline_aksi);

      // Tidak ada request pembayaran/status keluar saat offline
      const payFetches = app.fetchCalls.filter((c) => c.url.startsWith('/api/'));
      assert.equal(payFetches.length, 0, `${pageFile} (${lang}) tidak boleh fetch /api/ saat offline`);
    }
  }
});

test('3. Koneksi kembali: banner hilang, tombol aktif lagi tanpa reload paksa, #btnKirimBukti patuhi state bukti', async () => {
  for (const pageFile of ['perpanjang.html', 'tambahan.html']) {
    const app = setupPayPageCtx({
      pageFile,
      lang: 'id',
      online: true,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, negara: 'ID', orders: [] }) }),
    });
    await app.runReady();
    assert.equal(app.els.get('offlinePayBanner').textContent, '');

    // Putus koneksi
    app.nav.onLine = false;
    app.emit('offline');
    assert.equal(app.els.get('offlinePayBanner').textContent, app.dict.byr_offline_banner);
    assert.equal(app.planBtns[0].disabled, true);
    assert.equal(app.els.get('btnKirimBukti').disabled, true);

    // Online kembali tanpa bukti terunggah -> btnKirimBukti tetap nonaktif
    app.nav.onLine = true;
    app.emit('online');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(app.els.get('offlinePayBanner').textContent, '');
    assert.equal(app.els.get('offlinePayBanner').className, 'pay-msg');
    assert.equal(app.planBtns[0].disabled, false);
    assert.equal(app.planBtns[0].getAttribute('title'), null);
    assert.equal(app.els.get('btnKirimBukti').disabled, true, 'btnKirimBukti tidak boleh aktif tanpa bukti');
    assert.equal(app.els.get('payMsg').textContent, app.dict.byr_online_kembali);
    assert.equal(app.els.get('payMsg').className, 'pay-msg ok');
    assert.equal(app.getReloadCalls(), 0, 'Tidak boleh reload paksa saat online kembali');

    // Dengan activeOrder & bukti siap -> offline menonaktifkan, online mengaktifkan kembali
    vm.runInContext("activeOrder = { id: 'o1', nomor_pesanan: 'ORD-1' }; uploadedProofDataUrl = 'data:image/jpeg;base64,abc';", app.sandbox);
    app.nav.onLine = false;
    app.emit('offline');
    assert.equal(app.els.get('btnKirimBukti').disabled, true);
    app.nav.onLine = true;
    app.emit('online');
    assert.equal(app.els.get('btnKirimBukti').disabled, false);
  }
});

test('4. Gagal HTTP saat membuat pesanan membedakan "belum terbuat, aman coba lagi" & 401 sesi habis', async () => {
  for (const pageFile of ['perpanjang.html', 'tambahan.html']) {
    const endpoint = pageFile === 'perpanjang.html' ? '/api/perpanjang/request' : '/api/addon/request';
    const app = setupPayPageCtx({
      pageFile,
      lang: 'id',
      fetchImpl: async (url) => {
        if (url === endpoint) return { ok: false, status: 500, json: async () => ({ ok: false, error: 'Server sibuk' }) };
        return { ok: true, status: 200, json: async () => ({ ok: true, negara: 'ID', orders: [] }) };
      },
    });
    await app.runReady();

    if (pageFile === 'perpanjang.html') {
      await app.sandbox.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
    } else {
      await app.sandbox.ajukan(null, 'pelayan', 1, 'tambah_pelayan', 'RM 10 / bulan', 10);
    }
    const msg = app.els.get('payMsg').textContent;
    assert.ok(msg.includes('Server sibuk'), `${pageFile} wajib sertakan pesan server`);
    assert.ok(msg.includes(app.dict.byr_gagal_buat_aman), `${pageFile} wajib tampilkan jaminan belum terbuat / aman coba lagi`);
    assert.equal(vm.runInContext('_statusTidakPasti', app.sandbox), false, 'HTTP 500 bukan status ragu');

    // 401 sesi habis
    const app401 = setupPayPageCtx({
      pageFile,
      lang: 'id',
      fetchImpl: async (url) => {
        if (url === endpoint) return { ok: false, status: 401, json: async () => ({ ok: false }) };
        return { ok: true, status: 200, json: async () => ({ ok: true, negara: 'ID', orders: [] }) };
      },
    });
    await app401.runReady();
    if (pageFile === 'perpanjang.html') {
      await app401.sandbox.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
    } else {
      await app401.sandbox.ajukan(null, 'pelayan', 1, 'tambah_pelayan', 'RM 10 / bulan', 10);
    }
    assert.ok(app401.els.get('payMsg').textContent.includes(app401.dict.byr_wajib_login_bos));
  }
});

test('5. Status tidak pasti (timeout/putus saat buat pesanan, kirim bukti, dan cek status) tidak menyuruh bayar ulang & menjaga daftar status', async () => {
  for (const pageFile of ['perpanjang.html', 'tambahan.html']) {
    const endpoint = pageFile === 'perpanjang.html' ? '/api/perpanjang/request' : '/api/addon/request';
    let failCreate = true;
    let failStatus = false;
    let failProof = false;

    const app = setupPayPageCtx({
      pageFile,
      lang: 'id',
      fetchImpl: async (url) => {
        if (url === endpoint && failCreate) {
          throw new Error('Failed to fetch');
        }
        if (url === '/api/payment/submit-proof' && failProof) {
          const e = new Error('The operation was aborted.');
          e.name = 'AbortError';
          throw e;
        }
        if (url === '/api/payment/status' && failStatus) {
          throw new Error('Network down');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            negara: 'ID',
            orders: [{
              id: 'ord-1',
              type: pageFile === 'perpanjang.html' ? 'perpanjang' : 'addon',
              nomor_pesanan: 'INV-001',
              paket: 'RM 29 Bulanan',
              harga_paket: 29,
              mata_uang: 'IDR',
              status: 'Menunggu Verifikasi',
              diajukan_pada: '2026-12-01T10:00:00Z',
            }],
          }),
        };
      },
    });
    await app.runReady();
    const initialStatusHtml = app.els.get('statusListBox').innerHTML;
    assert.ok(initialStatusHtml.includes('INV-001') && initialStatusHtml.includes('status-item'));

    // A. Putus saat buat pesanan
    if (pageFile === 'perpanjang.html') {
      await app.sandbox.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
    } else {
      await app.sandbox.ajukan(null, 'pelayan', 1, 'tambah_pelayan', 'RM 10 / bulan', 10);
    }
    assert.equal(vm.runInContext('_statusTidakPasti', app.sandbox), true);
    assert.equal(app.els.get('payMsg').textContent, app.dict.byr_timeout_buat_ragu);
    assert.equal(app.els.get('pollNetMsg').textContent, app.dict.byr_timeout_buat_ragu);
    assert.ok(app.els.get('statusListBox').innerHTML.includes('INV-001'), 'Daftar status lama tidak boleh terhapus');

    // B. Timeout/putus saat kirim bukti
    failProof = true;
    vm.runInContext("activeOrder = { id: 'ord-1', nomor_pesanan: 'INV-001' }; uploadedProofDataUrl = 'data:image/jpeg;base64,abc';", app.sandbox);
    await app.sandbox.kirimBuktiBayar();
    assert.equal(vm.runInContext('_statusTidakPasti', app.sandbox), true);
    assert.equal(app.els.get('proofMsg').textContent, app.dict.byr_status_tidak_pasti_bukti);
    assert.equal(app.els.get('payMsg').textContent, app.dict.byr_status_tidak_pasti_bukti);
    assert.equal(app.els.get('pollNetMsg').textContent, app.dict.byr_status_tidak_pasti_bukti);

    // C. Gagal jaringan saat cek status manual: daftar .status-item wajib tetap utuh
    failStatus = true;
    await app.sandbox.muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
    assert.equal(app.els.get('pollNetMsg').textContent, app.dict.byr_status_menunggu_cek_ulang);
    assert.ok(app.els.get('statusListBox').innerHTML.includes('INV-001'), 'Gagal cek status tidak boleh menghapus daftar pesanan');

    // D. Status list kosong saat gagal buat pesanan -> tampilkan pesan menunggu cek ulang
    const emptyApp = setupPayPageCtx({
      pageFile,
      lang: 'id',
      fetchImpl: async (url) => {
        if (url === endpoint) throw new Error('Connection reset');
        return { ok: true, status: 200, json: async () => ({ ok: true, negara: 'ID', orders: [] }) };
      },
    });
    await emptyApp.runReady();
    if (pageFile === 'perpanjang.html') {
      await emptyApp.sandbox.ajukan('RM 29 Bulanan', 30, 'RM 29', 'bulanan');
    } else {
      await emptyApp.sandbox.ajukan(null, 'pelayan', 1, 'tambah_pelayan', 'RM 10 / bulan', 10);
    }
    assert.equal(emptyApp.els.get('statusListBox').textContent, emptyApp.dict.byr_status_menunggu_cek_ulang);

    // E. Offline/gagal saat cekLagi -> tidak pernah tampilkan raw Error: ...
    const cekFail = setupPayPageCtx({
      pageFile,
      lang: 'id',
      cekLisensiImpl: async () => { throw new Error('Raw network boom'); },
    });
    await cekFail.runReady();
    await cekFail.sandbox.cekLagi();
    assert.equal(cekFail.els.get('payMsg').textContent, cekFail.dict.byr_status_menunggu_cek_ulang);

    // F. Online kembali saat _statusTidakPasti -> refresh status otomatis & hapus flag saat OK
    failStatus = false;
    app.nav.onLine = false;
    app.emit('offline');
    app.nav.onLine = true;
    app.emit('online');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(vm.runInContext('_statusTidakPasti', app.sandbox), false);
    assert.notEqual(app.els.get('payMsg').textContent, app.dict.byr_online_kembali, 'Saat status masih ragu jangan langsung timpa dengan online_kembali');
  }
});

test('6. fetchDenganBatasBayar menandai timeout nyata dengan isTimeout=true', async () => {
  const app = setupPayPageCtx({
    pageFile: 'perpanjang.html',
    lang: 'id',
    fetchImpl: (_url, opts) => new Promise((_resolve, reject) => {
      if (opts && opts.signal) {
        opts.signal.addEventListener('abort', () => {
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        });
      }
    }),
  });
  await assert.rejects(
    () => app.sandbox.fetchDenganBatasBayar('/api/perpanjang/request', { method: 'POST' }, 25),
    (err) => err && err.isTimeout === true,
  );
});

test('7. Fondasi 4F/4G tetap utuh: ID (DANA & Rp tanpa spasi) dan MY (Touch n Go & RM)', async () => {
  const idApp = setupPayPageCtx({
    pageFile: 'perpanjang.html',
    lang: 'id',
    storageInit: { negara_KM_TEST_ID: 'ID' },
    kode: 'KM_TEST_ID',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, negara: 'ID', orders: [] }) }),
  });
  await idApp.runReady();
  assert.equal(idApp.hargaEls[0].textContent, 'Rp87.000');
  idApp.sandbox.terapkanQrPembayaran('IDR');
  assert.equal(idApp.els.get('qrPayImg').src, 'dana.png');
  assert.equal(idApp.els.get('qrRecipientName').textContent, 'RAJA GABUS NUSANTARA');

  const myApp = setupPayPageCtx({
    pageFile: 'perpanjang.html',
    lang: 'ms',
    kode: 'KM_TEST_MY',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, negara: 'MY', orders: [] }) }),
  });
  await myApp.runReady();
  assert.equal(myApp.hargaEls[0].textContent, 'RM 29');
  myApp.sandbox.terapkanQrPembayaran('MYR');
  assert.equal(myApp.els.get('qrPayImg').src, 'tng.png');
  assert.equal(myApp.els.get('qrRecipientName').textContent, 'HAFIS MUHAMMAD');
});
