// tests/paket-trial-bos.test.js
// Tes khusus Paket TRIAL-BOS:
// 1. license.js: tanggalLisensiHariIni pakai offset waktu server; isKatalogAktif tolak TRIAL habis, setup, dan cache offline
// 2. bos.js cekLisensiBos: TRIAL habis tetap bisa buka laporan (tidak throw Kedaluarsa), JATAH.katalog = 0,
//    banner #trialExpiredBanner arahkan ke perpanjang.html?kode=..., tambah/pasangMenuContoh/buatMejaCepat diblokir,
//    cabang setup (TRIAL / RM 99) tetap JATAH.katalog = 0
// 3. bos-katalog.js: TRIAL aktif mengaktifkan katalog & QR; TRIAL habis & setup mematikan katalog, sembunyikan kotak,
//    blokir simpanPengaturanKatalog, tidak bocor KATALOG - <meja> di qrItems; RM 59 tanpa addon tidak bocor di qrItems
// 4. perpanjang.html: hitungSisaHari memakai window.tanggalLisensiHariIni (offset server & zona waktu toko)
// 5. Server: /api/pengaturan/save & /api/grow/ringkasan menolak TRIAL habis (403) dan menerima TRIAL aktif (200)
// 6. Versi cache & ?v= konsisten (kasirmudah-v32, license.js?v=10.2, bos.js?v=14.3, bos-katalog.js?v=13.1)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { getQuotaForTier } from '../worker/lisensi.mjs';
import { formatYmdInTz, addDaysYmd } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeMemoryStorage(init = {}) {
  const map = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    key(i) { return Array.from(map.keys())[i] || null; },
    get length() { return map.size; },
  };
}

function makeEl(id = '', tag = 'div') {
  const children = [];
  const classes = new Set();
  const attrs = new Map();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    textContent: '',
    innerHTML: '',
    value: '',
    href: '',
    style: {},
    disabled: false,
    files: [],
    parentNode: null,
    children,
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const has = classes.has(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) { child.parentNode = el; children.push(child); return child; },
    insertBefore(child, ref) {
      child.parentNode = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx === -1) children.push(child);
      else children.splice(idx, 0, child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx !== -1) { children.splice(idx, 1); child.parentNode = null; }
      return child;
    },
    addEventListener() {},
    focus() {},
    click() { if (typeof el.onclick === 'function') el.onclick(); },
  };
  return el;
}

function makeBrowserCtx({ search = '', ls = {}, lisensiMock = null, fetchMock = null } = {}) {
  const byId = new Map();
  const body = makeEl('body', 'body');
  const wrap = makeEl('wrap', 'div');
  const bosContent = makeEl('bosContent', 'div');
  const btnBeliKatalog = makeEl('btnBeliKatalog', 'button');
  const katalogInfo = makeEl('katalogInfo', 'div');
  const boxPengaturanKatalog = makeEl('boxPengaturanKatalog', 'div');
  const bosHeaderTierBadge = makeEl('bosHeaderTierBadge', 'span');
  body.appendChild(wrap);
  wrap.appendChild(bosContent);
  [wrap, bosContent, btnBeliKatalog, katalogInfo, boxPengaturanKatalog, bosHeaderTierBadge].forEach((el) => {
    if (el.id) byId.set(el.id, el);
  });

  const alerts = [];
  const doc = {
    readyState: 'complete',
    body,
    head: makeEl('head', 'head'),
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      const find = (node) => {
        for (const c of node.children || []) {
          if (c.id === id) return c;
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(body);
    },
    createElement(tag) { return makeEl('', tag); },
    querySelector(sel) {
      if (sel === '.pos-role-chip') return bosHeaderTierBadge;
      if (sel === '.wrap') return wrap;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
  };

  const storage = makeMemoryStorage(ls);
  const location = {
    href: 'https://kasirmudah.app/bos.html' + search,
    origin: 'https://kasirmudah.app',
    pathname: '/bos.html',
    search,
    reload() {},
  };

  const timers = [];
  const ctx = {
    console,
    Date,
    Math,
    JSON,
    String,
    Number,
    Boolean,
    Array,
    Object,
    RegExp,
    Promise,
    Set,
    Map,
    Error,
    URL,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    isFinite,
    isNaN,
    parseInt,
    parseFloat,
    navigator: { onLine: true, language: 'id-ID' },
    localStorage: storage,
    sessionStorage: makeMemoryStorage(),
    document: doc,
    location,
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    setInterval() { return 1; },
    clearInterval() {},
    requestAnimationFrame(fn) { return timers.push(fn); },
    addEventListener() {},
    dispatchEvent() {},
    alert(msg) { alerts.push(String(msg)); },
    confirm() { return true; },
    fetch: fetchMock || (async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, lisensi: lisensiMock }),
      json: async () => ({ ok: true, lisensi: lisensiMock }),
    })),
    _alerts: alerts,
    _byId: byId,
    _body: body,
    _doc: doc,
    _storage: storage,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  return ctx;
}

function loadBosAndKatalog(ctx, { kode = 'KM-TRIAL-1', lisensiMock = null, withKatalog = false } = {}) {
  vm.runInContext(read('license.js'), ctx, { filename: 'license.js' });
  ctx.setKodeWarung(kode);
  ctx.localStorage.setItem('km_token_bos_' + kode, 'tok-bos');
  ctx.cekLisensi = async () => (typeof lisensiMock === 'function' ? lisensiMock() : lisensiMock);

  const bosCode = read('bos.js').replace("if(!KODE){ location.href = 'masuk.html'; }", 'if(false){}');
  vm.runInContext(bosCode, ctx, { filename: 'bos.js' });
  if (withKatalog) {
    vm.runInContext(read('bos-katalog.js'), ctx, { filename: 'bos-katalog.js' });
  }
}

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      bind(...args) { return makeStmt(sql, args); },
      async all() {
        return { success: true, results: sqlite.prepare(sql).all(...params), meta: { changes: 0 } };
      },
      async first(col) {
        const row = sqlite.prepare(sql).get(...params);
        if (!row) return null;
        return col !== undefined ? row[col] : row;
      },
      async run() {
        const info = sqlite.prepare(sql).run(...params);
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
        for (const s of stmts) out.push(await s.run());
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
      const v = map.get(k);
      if (type === 'json') { try { return JSON.parse(v); } catch (_) { return null; } }
      return v;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      return { keys, list_complete: true };
    },
  };
}

async function reqJson(env, method, pathname, body = null, headersExtra = {}) {
  const req = new Request('http://localhost' + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...headersExtra },
    body: body === null ? undefined : JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, data: json, raw: text };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('PASS:', name);
}

await test('1. license.js: tanggalLisensiHariIni ikut waktu server & isKatalogAktif blokir TRIAL habis/setup/offline', async () => {
  const ctx = makeBrowserCtx({ search: '?kode=KM-TZ-1' });
  vm.runInContext(read('license.js'), ctx, { filename: 'license.js' });
  ctx.setKodeWarung('KM-TZ-1');
  ctx.localStorage.setItem('km_tz_KM-TZ-1', 'Asia/Kuala_Lumpur');

  // Geser waktu server +30 hari ke depan untuk simulasi jam perangkat mundur
  const plus30Ms = 30 * 86400000;
  const expectedYmd = new Date(Date.now() + plus30Ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
  ctx._serverTimeOffsetMs = plus30Ms;
  assert.equal(ctx.tanggalLisensiHariIni('KM-TZ-1'), expectedYmd, 'tanggalLisensiHariIni wajib pakai _serverTimeOffsetMs');

  // Fallback _serverTimeISO saat offset kosong
  delete ctx._serverTimeOffsetMs;
  ctx._serverTimeISO = '2030-05-10T02:00:00Z';
  assert.equal(ctx.tanggalLisensiHariIni('KM-TZ-1'), '2030-05-10', 'tanggalLisensiHariIni wajib pakai _serverTimeISO');

  // Uji isKatalogAktif
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'TRIAL', aktif: true, status: 'aktif', sampai_tanggal: '2030-05-20' }), true);
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'TRIAL', aktif: true, status: 'aktif', sampai_tanggal: '2030-05-09' }), false, 'TRIAL kedaluwarsa tidak boleh dianggap katalog aktif');
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'TRIAL', aktif: false, status: 'setup', sampai_tanggal: '' }), false, 'Cabang setup tidak boleh dianggap katalog aktif');
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'RM 99', aktif: true, status: 'setup', sampai_tanggal: '' }), false, 'Cabang setup RM 99 tidak boleh dianggap katalog aktif');
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'TRIAL', aktif: true, status: 'aktif', sampai_tanggal: '2030-05-20', _offlineDisplayOnly: true }), false, 'Cache offline tidak boleh mengaktifkan katalog');
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'RM 99', aktif: true, status: 'aktif', sampai_tanggal: '2030-05-20' }), true);
  assert.equal(ctx.isKatalogAktif({ kode_warung: 'KM-TZ-1', tier: 'RM 29', aktif: true, status: 'aktif', sampai_tanggal: '2030-05-20', katalog: 1 }), false, 'RM 29 tidak boleh punya katalog');
});

await test('2. bos.js cekLisensiBos: TRIAL habis tetap bisa lihat laporan, JATAH.katalog = 0, banner & blokir mutasi benar', async () => {
  const kode = 'KM-TRIAL-EXP';
  const expiredLis = {
    kode_warung: kode,
    nama_warung: 'Warung Uji Trial',
    tier: 'TRIAL',
    periode: 'bulanan',
    status: 'aktif',
    aktif: true,
    sampai_tanggal: '2025-01-01',
    katalog: 1,
    max_kasir: 5,
    max_pelayan: 10,
    max_dapur: 5,
    max_staf_dapur: 5,
    max_meja: 999999,
    max_menu: 999999,
  };
  const ctx = makeBrowserCtx({ search: '?kode=' + kode });
  ctx._serverTimeISO = '2025-01-10T04:00:00Z';
  loadBosAndKatalog(ctx, { kode, lisensiMock: expiredLis });

  // Tidak boleh throw 'Kedaluarsa' agar laporan tetap bisa dibaca
  await vm.runInContext('cekLisensiBos()', ctx);
  assert.equal(vm.runInContext('isTrialExpired()', ctx), true);
  assert.equal(vm.runInContext('JATAH.katalog', ctx), 0, 'TRIAL habis wajib menetapkan JATAH.katalog = 0');
  assert.equal(ctx._byId.get('btnBeliKatalog').style.display, 'none', '#btnBeliKatalog wajib tersembunyi untuk TRIAL habis');

  const banner = ctx._doc.getElementById('trialExpiredBanner');
  assert.ok(banner, '#trialExpiredBanner wajib tampil saat TRIAL habis');
  assert.ok(banner.innerHTML.includes('perpanjang.html?kode=' + encodeURIComponent(kode)), 'Link perpanjang di banner wajib menyertakan ?kode=');

  // Blokir mutasi tambah, pasangMenuContoh, buatMejaCepat
  ctx._alerts.length = 0;
  await vm.runInContext("tambah('menus', null)", ctx);
  await vm.runInContext('pasangMenuContoh(null)', ctx);
  await vm.runInContext('buatMejaCepat(null)', ctx);
  assert.equal(ctx._alerts.length, 3, 'Ketiga aksi tambah data wajib diblokir saat TRIAL habis');
  assert.ok(ctx._alerts.every((m) => /trial/i.test(m)), 'Pesan blokir wajib menyebutkan trial');

  // Cabang setup dengan tier TRIAL / RM 99 wajib tetap JATAH.katalog = 0
  for (const t of ['TRIAL', 'RM 99']) {
    const ctxSetup = makeBrowserCtx({ search: '?kode=KM-SETUP-1' });
    loadBosAndKatalog(ctxSetup, {
      kode: 'KM-SETUP-1',
      lisensiMock: {
        kode_warung: 'KM-SETUP-1',
        tier: t,
        status: 'setup',
        aktif: false,
        sampai_tanggal: '',
        katalog: 1,
      },
    });
    await vm.runInContext('cekLisensiBos()', ctxSetup);
    assert.equal(vm.runInContext('JATAH.katalog', ctxSetup), 0, `Cabang setup (${t}) wajib JATAH.katalog = 0`);
    assert.equal(ctxSetup._byId.get('btnBeliKatalog').style.display, 'none', `Cabang setup (${t}) wajib sembunyikan #btnBeliKatalog`);
  }

  // TRIAL aktif -> JATAH.katalog = 1, tanpa banner expired
  const ctxAktif = makeBrowserCtx({ search: '?kode=KM-TRIAL-OK' });
  ctxAktif._serverTimeISO = '2025-01-10T04:00:00Z';
  loadBosAndKatalog(ctxAktif, {
    kode: 'KM-TRIAL-OK',
    lisensiMock: { ...expiredLis, kode_warung: 'KM-TRIAL-OK', sampai_tanggal: '2025-01-20' },
  });
  await vm.runInContext('cekLisensiBos()', ctxAktif);
  assert.equal(vm.runInContext('JATAH.katalog', ctxAktif), 1, 'TRIAL aktif wajib JATAH.katalog = 1');
  assert.equal(ctxAktif._doc.getElementById('trialExpiredBanner'), null, 'TRIAL aktif tidak boleh menampilkan banner expired');
});

await test('3. bos-katalog.js: aktif/expired TRIAL, setup, dan RM 59 tanpa/dengan addon katalog', async () => {
  let apiCalls = 0;
  const fetchSpy = async () => {
    apiCalls += 1;
    return { ok: true, status: 200, text: async () => '{"ok":true}', json: async () => ({ ok: true }) };
  };

  // A. TRIAL aktif -> katalog aktif & QR memuat KATALOG - Meja 1
  const ctxOk = makeBrowserCtx({ search: '?kode=KM-KAT-OK', fetchMock: fetchSpy });
  ctxOk._serverTimeISO = '2025-01-10T04:00:00Z';
  loadBosAndKatalog(ctxOk, {
    kode: 'KM-KAT-OK',
    withKatalog: true,
    lisensiMock: { kode_warung: 'KM-KAT-OK', tier: 'TRIAL', status: 'aktif', aktif: true, sampai_tanggal: '2025-01-20', katalog: 1 },
  });
  await vm.runInContext('cekLisensiBos()', ctxOk);
  vm.runInContext("db.mejas = [{ id: 'm1', nama: 'Meja 1' }]; syncJatahKatalog(); tampilPengaturanKatalog();", ctxOk);
  assert.equal(vm.runInContext('isKatalogAktif()', ctxOk), true);
  assert.equal(vm.runInContext('JATAH.katalog', ctxOk), 1);
  assert.ok(ctxOk._byId.get('katalogInfo').textContent.includes('AKTIF (Termasuk Paket TRIAL)'));
  assert.equal(ctxOk._byId.get('boxPengaturanKatalog').style.display, 'block');
  assert.ok(vm.runInContext('qrItems()', ctxOk).some((it) => it.judul === 'MENU DIGITAL - Meja 1'));

  // B. TRIAL kedaluwarsa -> nonaktif, kotak tersembunyi, simpan diblokir, QR tidak bocor
  const ctxExp = makeBrowserCtx({ search: '?kode=KM-KAT-EXP', fetchMock: fetchSpy });
  ctxExp._serverTimeISO = '2025-01-10T04:00:00Z';
  loadBosAndKatalog(ctxExp, {
    kode: 'KM-KAT-EXP',
    withKatalog: true,
    lisensiMock: { kode_warung: 'KM-KAT-EXP', tier: 'TRIAL', status: 'aktif', aktif: true, sampai_tanggal: '2025-01-01', katalog: 1 },
  });
  await vm.runInContext('cekLisensiBos()', ctxExp);
  vm.runInContext("db.mejas = [{ id: 'm1', nama: 'Meja 1' }]; pengaturan.katalog_aktif = true; syncJatahKatalog(); tampilPengaturanKatalog();", ctxExp);
  assert.equal(vm.runInContext('isKatalogAktif()', ctxExp), false);
  assert.equal(vm.runInContext('JATAH.katalog', ctxExp), 0);
  assert.ok(ctxExp._byId.get('katalogInfo').textContent.includes('NONAKTIF'), 'Info katalog TRIAL habis wajib NONAKTIF');
  assert.ok(!ctxExp._byId.get('katalogInfo').textContent.includes('AKTIF (Termasuk'), 'Tidak boleh menampilkan AKTIF (Termasuk Paket TRIAL)');
  assert.equal(ctxExp._byId.get('btnBeliKatalog').style.display, 'none');
  assert.equal(ctxExp._byId.get('boxPengaturanKatalog').style.display, 'none');
  assert.equal(vm.runInContext('qrItems()', ctxExp).some((it) => String(it.judul).startsWith('KATALOG - ')), false, 'QR TRIAL habis tidak boleh bocor KATALOG');
  apiCalls = 0;
  await vm.runInContext('simpanPengaturanKatalog(null)', ctxExp);
  assert.equal(apiCalls, 0, 'simpanPengaturanKatalog tidak boleh memanggil API saat TRIAL habis');
  assert.ok(ctxExp._alerts.length >= 1);

  // C. Cabang setup dengan tier TRIAL -> pesan setup & tidak bocor QR
  const ctxSet = makeBrowserCtx({ search: '?kode=KM-KAT-SET', fetchMock: fetchSpy });
  loadBosAndKatalog(ctxSet, {
    kode: 'KM-KAT-SET',
    withKatalog: true,
    lisensiMock: { kode_warung: 'KM-KAT-SET', tier: 'TRIAL', status: 'setup', aktif: false, sampai_tanggal: '', katalog: 1 },
  });
  await vm.runInContext('cekLisensiBos()', ctxSet);
  vm.runInContext("db.mejas = [{ id: 'm1', nama: 'Meja 1' }]; syncJatahKatalog(); tampilPengaturanKatalog();", ctxSet);
  assert.equal(vm.runInContext('isKatalogAktif()', ctxSet), false);
  assert.ok(ctxSet._byId.get('katalogInfo').textContent.includes('Setup'));
  assert.equal(vm.runInContext('qrItems()', ctxSet).some((it) => String(it.judul).startsWith('KATALOG - ')), false);

  // D. RM 59 tanpa addon katalog -> QR tidak bocor
  const ctx59No = makeBrowserCtx({ search: '?kode=KM-59-NO', fetchMock: fetchSpy });
  ctx59No._serverTimeISO = '2025-01-10T04:00:00Z';
  loadBosAndKatalog(ctx59No, {
    kode: 'KM-59-NO',
    withKatalog: true,
    lisensiMock: { kode_warung: 'KM-59-NO', tier: 'RM 59', status: 'aktif', aktif: true, sampai_tanggal: '2025-01-20', katalog: 0 },
  });
  await vm.runInContext('cekLisensiBos()', ctx59No);
  vm.runInContext("db.mejas = [{ id: 'm1', nama: 'Meja 1' }]; syncJatahKatalog();", ctx59No);
  assert.equal(vm.runInContext('isKatalogAktif()', ctx59No), false);
  assert.equal(vm.runInContext('qrItems()', ctx59No).some((it) => String(it.judul).startsWith('KATALOG - ')), false, 'RM 59 tanpa addon tidak boleh bocor QR KATALOG');

  // E. RM 59 dengan addon katalog -> QR KATALOG muncul
  const ctx59Yes = makeBrowserCtx({ search: '?kode=KM-59-YES', fetchMock: fetchSpy });
  ctx59Yes._serverTimeISO = '2025-01-10T04:00:00Z';
  loadBosAndKatalog(ctx59Yes, {
    kode: 'KM-59-YES',
    withKatalog: true,
    lisensiMock: { kode_warung: 'KM-59-YES', tier: 'RM 59', status: 'aktif', aktif: true, sampai_tanggal: '2025-01-20', katalog: 1 },
  });
  await vm.runInContext('cekLisensiBos()', ctx59Yes);
  vm.runInContext("db.mejas = [{ id: 'm1', nama: 'Meja 1' }]; syncJatahKatalog();", ctx59Yes);
  assert.equal(vm.runInContext('isKatalogAktif()', ctx59Yes), true);
  assert.ok(vm.runInContext('qrItems()', ctx59Yes).some((it) => it.judul === 'MENU DIGITAL - Meja 1'));
});

await test('4. perpanjang.html: hitungSisaHari memakai window.tanggalLisensiHariIni (offset waktu server)', async () => {
  const html = read('perpanjang.html');
  const m = html.match(/function hitungSisaHari\(sampaiTanggal\)\{[\s\S]*?\n\}/);
  assert.ok(m, 'fungsi hitungSisaHari harus ada di perpanjang.html');
  const ctx = {
    Date, Math, String, RegExp, isNaN,
    ambilKodeAktif: () => 'KM-PRG-1',
    getKodeWarung: () => 'KM-PRG-1',
    tanggalLisensiHariIni: (kode) => {
      assert.equal(kode, 'KM-PRG-1');
      return '2026-06-10';
    },
  };
  ctx.window = ctx;
  vm.runInContext(m[0], vm.createContext(ctx), { filename: 'perpanjang.html#hitungSisaHari' });
  assert.equal(ctx.hitungSisaHari('2026-06-15'), 5);
  assert.equal(ctx.hitungSisaHari('2026-06-10'), 0);
  assert.equal(ctx.hitungSisaHari('2026-06-01'), 0);
  assert.equal(ctx.hitungSisaHari(''), 0);
});

await test('5. Server: /api/pengaturan/save & /api/grow/ringkasan tolak TRIAL habis (403) dan izinkan TRIAL aktif (200)', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(read('schema.sql'));
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
  };
  const pinHash = await hashPin('1234');
  const todayMy = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
  const now = new Date().toISOString();

  async function seedTrial(kode, sampai) {
    const q = getQuotaForTier('TRIAL', kode);
    sqlite.prepare(`
      INSERT INTO licenses (
        id, kode_warung, nama_warung, email_pembeli, tier, paket, periode,
        sampai_tanggal, status, aktif, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
        max_meja, max_menu, katalog, pin_bos, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'TRIAL', 'TRIAL bulanan', 'bulanan', ?, 'aktif', 1, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run('lic_' + kode, kode, 'Warung ' + kode, 'bos@' + kode.toLowerCase() + '.test', sampai,
      q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur, q.max_meja, q.max_menu, pinHash, now, now);
    const login = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: kode, peran: 'bos', pin: '1234' });
    assert.equal(login.status, 200, `Login bos ${kode} harus berhasil (TRIAL habis tetap boleh login untuk baca laporan)`);
    return login.data.token;
  }

  // A. Login saat TRIAL masih aktif, lalu diuji saat aktif (200)
  const tokAktif = await seedTrial('KM-SRV-ACT', addDaysYmd(todayMy, 7));
  const saveAktif = await reqJson(env, 'POST', '/api/pengaturan/save', {
    kode_warung: 'KM-SRV-ACT',
    data: { kedai: 'KM-SRV-ACT', nama_warung: 'Kedai Aktif', katalog_aktif: true },
  }, { Authorization: 'Bearer ' + tokAktif });
  assert.equal(saveAktif.status, 200, 'TRIAL aktif wajib bisa menyimpan katalog_aktif: true');

  const growAktif = await reqJson(env, 'POST', '/api/grow/ringkasan', { kode_warung: 'KM-SRV-ACT' }, { Authorization: 'Bearer ' + tokAktif });
  assert.equal(growAktif.status, 200, 'TRIAL aktif wajib bisa membuka /api/grow/ringkasan');

  // B. Sesi lama yang terbit sebelum TRIAL kedaluwarsa -> DB diubah kedaluwarsa
  sqlite.prepare('UPDATE licenses SET sampai_tanggal = ? WHERE kode_warung = ?').run(addDaysYmd(todayMy, -3), 'KM-SRV-ACT');

  const saveAfterExp = await reqJson(env, 'POST', '/api/pengaturan/save', {
    kode_warung: 'KM-SRV-ACT',
    data: { kedai: 'KM-SRV-ACT', nama_warung: 'Kedai Habis', katalog_aktif: true },
  }, { Authorization: 'Bearer ' + tokAktif });
  assert.equal(saveAfterExp.status, 403, 'Sesi lama TRIAL habis wajib ditolak 403 saat menyimpan katalog_aktif: true');

  const growAfterExp = await reqJson(env, 'POST', '/api/grow/ringkasan', { kode_warung: 'KM-SRV-ACT' }, { Authorization: 'Bearer ' + tokAktif });
  assert.equal(growAfterExp.status, 403, 'Sesi lama TRIAL habis wajib ditolak 403 pada /api/grow/ringkasan');
  assert.equal(growAfterExp.data && growAfterExp.data.expired, true, 'Response 403 Grow untuk TRIAL habis wajib expired: true');
  assert.equal(growAfterExp.data && growAfterExp.data.kode_error, 'LISENSI_KEDALUWARSA');

  // C. Login baru saat TRIAL sudah kedaluwarsa -> sesi billing_only juga ditolak 403
  const tokExpired = await seedTrial('KM-SRV-EXP', addDaysYmd(todayMy, -3));
  const saveExp = await reqJson(env, 'POST', '/api/pengaturan/save', {
    kode_warung: 'KM-SRV-EXP',
    data: { kedai: 'KM-SRV-EXP', nama_warung: 'Kedai Habis', katalog_aktif: true },
  }, { Authorization: 'Bearer ' + tokExpired });
  assert.equal(saveExp.status, 403, 'TRIAL habis wajib ditolak 403 saat menyimpan katalog_aktif: true');

  const growExp = await reqJson(env, 'POST', '/api/grow/ringkasan', { kode_warung: 'KM-SRV-EXP' }, { Authorization: 'Bearer ' + tokExpired });
  assert.equal(growExp.status, 403, 'TRIAL habis (billing_only) wajib ditolak 403 pada /api/grow/ringkasan');
  assert.match(String(growExp.data && growExp.data.error || ''), /kedaluwarsa/i);

  sqlite.close();
});

await test('6. Konsistensi versi cache & ?v= pasca TRIAL-BOS', async () => {
  const sw = read('sw.js');
  assert.ok(sw.includes("const CACHE = 'kasirmudah-v81';"), 'sw.js wajib CACHE kasirmudah-v81');
  assert.ok(sw.includes("'license.js?v=10.2'"), 'sw.js CORE wajib license.js?v=10.2');
  assert.ok(sw.includes("'bos.js?v=14.3'"), 'sw.js CORE wajib bos.js?v=14.3');
  assert.ok(sw.includes("'bos-katalog.js?v=13.1'"), 'sw.js CORE wajib bos-katalog.js?v=13.1');

  const bosHtml = read('bos.html');
  assert.ok(bosHtml.includes('license.js?v=10.2'), 'bos.html wajib memuat license.js?v=10.2');
  assert.ok(bosHtml.includes('bos.js?v=14.3'), 'bos.html wajib memuat bos.js?v=14.3');

  const bosJs = read('bos.js');
  assert.ok(bosJs.includes("'bos-katalog.js?v=13.1'"), 'bos.js lazy loader wajib memuat bos-katalog.js?v=13.1');

  for (const p of ['admin_perpanjang.html', 'dapur.html', 'kasir.html', 'masuk.html', 'menu.html', 'pelayan.html', 'perpanjang.html', 'tambahan.html']) {
    const html = read(p);
    assert.ok(html.includes('license.js?v=10.2'), `${p} wajib memuat license.js?v=10.2`);
  }
});

console.log(`HASIL paket-trial-bos: ${passed}/6 lulus`);
