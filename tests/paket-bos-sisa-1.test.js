// tests/paket-bos-sisa-1.test.js
// Tes khusus Paket BOS-SISA-1:
// 1. Server POST /api/license/check mengembalikan sisa_hari (sama persis dengan computeDaysDiffYmd admin) & timezone
//    untuk branch kode (cache miss + cache hit) maupun email.
// 2. Header bos (#bosHeaderMasaAktif) menampilkan sisa hari untuk trial & berbayar (tenang >7, lembut 4..7, mendesak <=3).
// 3. #bannerPaket tampil mulai H-7 (lembut, bisa ditutup per hari), H-3 (kuning), H-0 (merah countdown),
//    sembunyi di H-8 dan sembunyi untuk role non-bos (kasir/pelayan/dapur).
// 4. Format tanggal manusia (e.g. '29 Jan 2027') dipakai di perpanjang.html, #trialExpiredBanner,
//    layar Lisensi Kedaluwarsa bos, dan bayar-lisensi.js.
// 5. Pesan kedaluwarsa di kasir.js, pelayan.js, dapur.js untuk toko berbayar TIDAK menyebut "trial"
//    dan mengarahkan staf menghubungi pemilik (bos).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { computeDaysDiffYmd, formatYmdInTz, addDaysYmd } from '../worker/helpers.mjs';
import { hashPin } from '../worker/auth.mjs';
import { getQuotaForTier } from '../worker/lisensi.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeSqliteD1(sqlite) {
  function wrap(sql, params = []) {
    return {
      bind(...args) { return wrap(sql, args); },
      async first() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        return row === undefined ? null : row;
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...params);
        return { results, success: true };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
      },
    };
  }
  return {
    prepare(sql) { return wrap(sql); },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1 };
    },
  };
}

function makeMockKv() {
  const store = new Map();
  return {
    async get(k, type) {
      if (!store.has(k)) return null;
      const val = store.get(k);
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(k, v) { store.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

async function reqJson(env, method, pathname, body = null, headers = {}) {
  const req = new Request('https://kasirmudah.test' + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json();
  return { status: res.status, data };
}

function makeMemoryStorage(init = {}) {
  const map = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

function makeEl(id = '', tag = 'div') {
  const classes = new Set();
  const attrs = new Map();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    textContent: '',
    innerHTML: '',
    className: '',
    href: '',
    title: '',
    hidden: false,
    style: {},
    parentNode: null,
    children: [],
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    querySelector(sel) {
      if (sel === '.banner-paket-tutup' && el.innerHTML.includes('banner-paket-tutup')) {
        return el._btnTutup || (el._btnTutup = { onclick: null, click() { if (typeof this.onclick === 'function') this.onclick(); } });
      }
      return null;
    },
    appendChild(child) { child.parentNode = el; el.children.push(child); return child; },
    insertBefore(child) { child.parentNode = el; el.children.push(child); return child; },
    removeChild(child) {
      const i = el.children.indexOf(child);
      if (i !== -1) el.children.splice(i, 1);
      return child;
    },
  };
  return el;
}

function loadLicenseSandbox({ role = 'bos', ls = {}, serverISO = null } = {}) {
  const bannerPaket = makeEl('bannerPaket', 'div');
  const storage = makeMemoryStorage({ peran_dipilih: role, ...ls });
  const win = {
    KM_PAGE_ROLE: role,
    _serverTimeISO: serverISO,
    _serverTimeOffsetMs: serverISO ? (Date.parse(serverISO) - Date.now()) : null,
    localStorage: storage,
    setInterval: () => 999,
    clearInterval: () => {},
    console,
    Intl,
    Date,
    encodeURIComponent,
    decodeURIComponent,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Object,
    Array,
    RegExp,
    isFinite,
    isNaN,
    parseInt,
    location: { href: 'https://kasirmudah.test/bos.html', search: '', pathname: '/bos.html' },
    document: {
      getElementById(id) { return id === 'bannerPaket' ? bannerPaket : null; },
      querySelector() { return null; },
      createElement: (t) => makeEl('', t),
    },
  };
  win.window = win;
  win.globalThis = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('license.js'), ctx, { filename: 'license.js' });
  return { win, bannerPaket, storage };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('PASS:', name);
}

await test('1. Server /api/license/check mengembalikan sisa_hari identik dengan computeDaysDiffYmd admin (miss, hit, email)', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(read('schema.sql'));
  const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv(), ADMIN_PASSWORD: 'secret' };
  const tz = 'Asia/Jakarta';
  const todayJkt = formatYmdInTz(new Date(), tz);
  const exp36 = addDaysYmd(todayJkt, 36);
  const now = new Date().toISOString();
  const pinHash = await hashPin('1234');
  const q = getQuotaForTier('RM 29', 'KM-BEJO-1');

  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, tier, paket, periode,
      sampai_tanggal, status, aktif, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, katalog, pin_bos, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'RM 29', 'RM 29 (Bulanan)', 'bulanan', ?, 'aktif', 1, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run('lic_bejo', 'KM-BEJO-1', 'Warung Bejo', 'bejo@test.local', exp36,
    q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur, q.max_meja, q.max_menu, pinHash, now, now);

  sqlite.prepare(`INSERT INTO settings ("key", value) VALUES (?, ?)`).run('tz_KM-BEJO-1', JSON.stringify({ tz }));

  const expectedSisa = computeDaysDiffYmd(exp36, todayJkt);
  assert.equal(expectedSisa, 36);

  // Cache miss
  const r1 = await reqJson(env, 'POST', '/api/license/check', { kode_warung: 'KM-BEJO-1' });
  assert.equal(r1.status, 200);
  assert.equal(r1.data.lisensi.timezone, tz);
  assert.equal(r1.data.lisensi.sisa_hari, expectedSisa);

  // Cache hit
  const r2 = await reqJson(env, 'POST', '/api/license/check', { kode_warung: 'KM-BEJO-1' });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.cacheHit, true);
  assert.equal(r2.data.lisensi.timezone, tz);
  assert.equal(r2.data.lisensi.sisa_hari, expectedSisa);

  // Email branch
  const r3 = await reqJson(env, 'POST', '/api/license/check', { email: 'bejo@test.local' });
  assert.equal(r3.status, 200);
  assert.equal(r3.data.lisensi.timezone, tz);
  assert.equal(r3.data.lisensi.sisa_hari, expectedSisa);

  sqlite.close();
});

await test('2. formatTanggalManusia & ambilSisaHariLisensi memakai sumber server tanpa rumus Math.ceil lama', async () => {
  const { win } = loadLicenseSandbox();
  assert.equal(win.formatTanggalManusia('2027-01-29', 'id'), '29 Jan 2027');
  assert.equal(win.formatTanggalManusia('2027-08-05', 'id'), '5 Agu 2027');
  assert.equal(win.formatTanggalManusia('2027-08-05', 'ms'), '5 Ogo 2027');
  assert.equal(win.formatTanggalManusia('2027-08-05', 'en'), '5 Aug 2027');
  assert.equal(win.formatTanggalManusia('invalid-date', 'id'), 'invalid-date');

  // Memakai lis.sisa_hari server secara langsung
  assert.equal(win.ambilSisaHariLisensi({ kode_warung: 'KM-1', sampai_tanggal: '2099-01-01', sisa_hari: 36 }), 36);
  assert.equal(win.ambilSisaHariLisensi({ kode_warung: 'KM-1', sampai_tanggal: '2099-01-01', sisa_hari: 0 }), 0);
  assert.equal(win.ambilSisaHariLisensi({ kode_warung: 'KM-1', sampai_tanggal: '2099-01-01', sisa_hari: -2 }), -2);

  // Rumus lama Math.ceil di license.js sudah tidak ada
  const licSrc = read('license.js');
  assert.ok(!licSrc.includes('Math.ceil((targetDate - todayDate)'), 'Rumus Math.ceil lama harus sudah dihapus dari license.js');
});

await test('3. #bannerPaket tampil di H-7 (lembut, dismissible), H-3 (kuning), H-0 (merah countdown), sembunyi di H-8 & non-bos', async () => {
  const baseIso = '2026-12-24T04:00:00Z';
  const { win, bannerPaket, storage } = loadLicenseSandbox({ role: 'bos', serverISO: baseIso });

  // H-8: tersembunyi
  win.renderBannerPaket({ kode_warung: 'KM-1', sampai_tanggal: '2027-01-01', sisa_hari: 8, timezone: 'Asia/Kuala_Lumpur' });
  assert.equal(bannerPaket.style.display, 'none');
  assert.equal(bannerPaket.innerHTML, '');

  // H-7: lembut, bisa ditutup
  win.renderBannerPaket({ kode_warung: 'KM-1', sampai_tanggal: '2026-12-31', sisa_hari: 7, timezone: 'Asia/Kuala_Lumpur' });
  assert.equal(bannerPaket.style.display, 'block');
  assert.ok(bannerPaket.className.includes('banner-paket-lembut'));
  assert.ok(bannerPaket.innerHTML.includes('7 hari lagi'));
  assert.ok(bannerPaket.innerHTML.includes('31 Des 2026'));
  assert.ok(bannerPaket.innerHTML.includes('perpanjang.html?kode=KM-1'));
  bannerPaket.querySelector('.banner-paket-tutup').click();
  assert.equal(bannerPaket.style.display, 'none');
  assert.equal(storage.getItem('bannerPaketTutup'), '2026-12-24');

  // H-5 pada hari yang sama tetap tersembunyi karena sudah ditutup
  win.renderBannerPaket({ kode_warung: 'KM-1', sampai_tanggal: '2026-12-29', sisa_hari: 5, timezone: 'Asia/Kuala_Lumpur' });
  assert.equal(bannerPaket.style.display, 'none');

  // Reset tutup -> H-3 kuning
  storage.removeItem('bannerPaketTutup');
  win.renderBannerPaket({ kode_warung: 'KM-1', sampai_tanggal: '2026-12-27', sisa_hari: 3, timezone: 'Asia/Kuala_Lumpur' });
  assert.equal(bannerPaket.style.display, 'block');
  assert.ok(bannerPaket.className.includes('banner-paket-kuning'));
  assert.ok(bannerPaket.innerHTML.includes('3 hari lagi'));

  // H-0 merah dengan countdown HH:MM:SS
  win.renderBannerPaket({ kode_warung: 'KM-1', sampai_tanggal: '2026-12-24', sisa_hari: 0, timezone: 'Asia/Kuala_Lumpur' });
  assert.equal(bannerPaket.style.display, 'block');
  assert.ok(bannerPaket.className.includes('banner-paket-merah'));
  assert.match(bannerPaket.innerHTML, /\d{2}:\d{2}:\d{2}/);

  // Role non-bos (kasir/pelayan/dapur): wajib selalu sembunyi
  for (const r of ['kasir', 'pelayan', 'dapur']) {
    const sb = loadLicenseSandbox({ role: r, serverISO: baseIso });
    sb.win.renderBannerPaket({ kode_warung: 'KM-1', sampai_tanggal: '2026-12-29', sisa_hari: 5, timezone: 'Asia/Kuala_Lumpur' });
    assert.equal(sb.bannerPaket.style.display, 'none', `Banner wajib sembunyi untuk role ${r}`);
  }
});

await test('4. Header bos (#bosHeaderMasaAktif) menampilkan teks presisi untuk trial, berbayar 36 hari, dan H-5', async () => {
  const bosHtml = read('bos.html');
  assert.ok(bosHtml.includes('id="bosHeaderMasaAktif"'), 'bos.html wajib memuat #bosHeaderMasaAktif');

  const bosSrc = read('bos.js');
  const fnStart = bosSrc.indexOf('function updateBosTierBadge(tierAktif){');
  const fnEnd = bosSrc.indexOf('\nfunction renderBannerTrialExpired()', fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart, 'updateBosTierBadge harus ditemukan di bos.js');
  const fnSrc = bosSrc.slice(fnStart, fnEnd);

  function runBadge({ tier, sisa, exp }) {
    const chip = makeEl('bosHeaderTierBadge', 'span');
    const masaEl = makeEl('bosHeaderMasaAktif', 'a');
    masaEl.hidden = true;
    const ctx = vm.createContext({
      KODE: 'KM-BEJO-1',
      LISENSI: { kode_warung: 'KM-BEJO-1', tier, sisa_hari: sisa, sampai_tanggal: exp, status: 'aktif' },
      isSetupBranch: () => false,
      TT: (_k, fb) => fb,
      encodeURIComponent,
      document: {
        querySelector: (s) => (s === '.pos-role-chip' ? chip : null),
        getElementById: (id) => (id === 'bosHeaderMasaAktif' ? masaEl : null),
      },
      window: {
        ambilSisaHariLisensi: (l) => l.sisa_hari,
        formatTanggalManusia: (d) => (d === '2027-01-29' ? '29 Jan 2027' : d),
        formatTierLabelAdmin: (t) => (t === 'TRIAL' ? 'Trial' : 'Starter (' + t + ')'),
      },
    });
    vm.runInContext(fnSrc, ctx);
    ctx.updateBosTierBadge(tier);
    return masaEl;
  }

  const mTrial = runBadge({ tier: 'TRIAL', sisa: 11, exp: '2027-01-04' });
  assert.equal(mTrial.hidden, false);
  assert.equal(mTrial.textContent, 'Trial • Sisa 11 hari');
  assert.equal(mTrial.classList.contains('is-soft-warn'), false);
  assert.equal(mTrial.classList.contains('is-urgent'), false);
  assert.equal(mTrial.href, 'perpanjang.html?kode=KM-BEJO-1');

  const mPaid36 = runBadge({ tier: 'RM 29', sisa: 36, exp: '2027-01-29' });
  assert.equal(mPaid36.hidden, false);
  assert.equal(mPaid36.textContent, 'RM 29 • Sisa 36 hari');
  assert.equal(mPaid36.title, 's/d 29 Jan 2027');
  assert.equal(mPaid36.classList.contains('is-soft-warn'), false);
  assert.equal(mPaid36.classList.contains('is-urgent'), false);

  const mH5 = runBadge({ tier: 'RM 29', sisa: 5, exp: '2026-12-29' });
  assert.equal(mH5.hidden, false);
  assert.equal(mH5.textContent, 'RM 29 • Sisa 5 hari');
  assert.equal(mH5.classList.contains('is-soft-warn'), true);
  assert.equal(mH5.classList.contains('is-urgent'), false);

  const mH2 = runBadge({ tier: 'RM 29', sisa: 2, exp: '2026-12-26' });
  assert.equal(mH2.classList.contains('is-urgent'), true);
});

await test('5. perpanjang.html, bayar-lisensi.js, bos.js pakai format tanggal manusia; paket berbayar di perpanjang tampilkan sisa hari', async () => {
  const prp = read('perpanjang.html');
  assert.ok(prp.includes('lis.sisa_hari'), 'perpanjang.html wajib mengutamakan lis.sisa_hari dari server');
  assert.ok(prp.includes('window.formatTanggalManusia'), 'perpanjang.html wajib format tanggal manusia');
  assert.ok(prp.includes("bos_masa_sisa_hari"), 'perpanjang.html wajib menampilkan sisa hari untuk paket berbayar');

  const byr = read('bayar-lisensi.js');
  assert.ok(byr.includes('window.formatTanggalManusia(expDate)'), 'bayar-lisensi.js wajib format tanggal manusia');

  const bos = read('bos.js');
  assert.ok(bos.includes('window.formatTanggalManusia(LISENSI.sampai_tanggal)'), 'bos.js wajib format tanggal manusia di banner trial & layar kedaluwarsa');
});

await test('6. kasir.js, pelayan.js, dapur.js: pesan kedaluwarsa toko BERBAYAR tidak menyebut "trial" dan arahkan hubungi bos', async () => {
  const cases = [
    { file: 'kasir.js', fn: 'cekLisensiKasir' },
    { file: 'pelayan.js', fn: 'cekLisensiPelayan' },
    { file: 'dapur.js', fn: 'cekLisensiDapur' },
  ];

  for (const c of cases) {
    const src = read(c.file);
    const startIdx = src.indexOf(`async function ${c.fn}()`);
    assert.ok(startIdx >= 0, `${c.fn} harus ada di ${c.file}`);
    const endIdx = src.indexOf('\nfunction ', startIdx + 10);
    const slice = src.slice(startIdx, endIdx > 0 ? endIdx : startIdx + 1800);

    // Eksekusi untuk toko BERBAYAR (RM 29) kedaluwarsa
    let bodyHtml = '';
    const ctx = vm.createContext({
      KODE: 'KM-PAID-1',
      LISENSI: null,
      esc: (s) => String(s || ''),
      TT: (_k, fb) => fb,
      encodeURIComponent,
      lisensiHTML: (j, i, b) => `<h2>${j}</h2><p>${i}</p>${b}`,
      document: { body: { set innerHTML(v) { bodyHtml = v; }, get innerHTML() { return bodyHtml; } } },
      localStorage: makeMemoryStorage(),
      window: {
        cekLisensi: async () => ({ kode_warung: 'KM-PAID-1', tier: 'RM 29', aktif: true, sampai_tanggal: '2026-12-10' }),
        isLisensiAktif: () => false,
        tanggalLisensiHariIni: () => '2026-12-24',
        normalizeTierWarung: (t) => String(t || '').toUpperCase(),
        formatTanggalManusia: () => '10 Des 2026',
      },
    });
    vm.runInContext(slice, ctx);
    await assert.rejects(() => ctx[c.fn](), /Lisensi berakhir/);
    assert.ok(!/trial/i.test(bodyHtml), `${c.file}: pesan kedaluwarsa toko berbayar DILARANG menyebut "trial". Actual: ${bodyHtml}`);
    assert.ok(/10 Des 2026/.test(bodyHtml), `${c.file}: pesan wajib memakai tanggal manusia`);
    assert.ok(/pemilik|bos/i.test(bodyHtml), `${c.file}: pesan wajib mengarahkan staf menghubungi pemilik (bos)`);

    // Pastikan toko TRIAL kedaluwarsa tetap menampilkan Trial Habis
    bodyHtml = '';
    ctx.window.cekLisensi = async () => ({ kode_warung: 'KM-TR-1', tier: 'TRIAL', aktif: true, sampai_tanggal: '2026-12-10' });
    await assert.rejects(() => ctx[c.fn](), /Trial habis/);
    assert.ok(/Trial Habis/i.test(bodyHtml), `${c.file}: pesan kedaluwarsa TRIAL tetap menyebut Trial Habis`);
    assert.ok(/10 Des 2026/.test(bodyHtml), `${c.file}: pesan TRIAL wajib memakai tanggal manusia`);
  }
});

console.log(`ALL ${passed} TESTS PASSED (paket-bos-sisa-1)`);
