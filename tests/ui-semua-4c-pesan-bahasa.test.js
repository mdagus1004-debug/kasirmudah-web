import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('PASS:', name);
}

function makeEl() {
  const attrs = {};
  return {
    innerHTML: '',
    innerText: '',
    textContent: '',
    value: '',
    className: '',
    focused: false,
    style: {},
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] || ''; },
    focus() { this.focused = true; },
    appendChild(child) { this._children = (this._children || []).concat(child); },
  };
}

function extractFunction(src, fnName) {
  const start = src.indexOf(`function ${fnName}(`);
  assert.ok(start >= 0, `Fungsi ${fnName} harus ditemukan`);
  let depth = 0;
  let inBrace = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') { depth++; inBrace = true; }
    else if (ch === '}') {
      depth--;
      if (inBrace && depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Akhir fungsi ${fnName} tidak ditemukan`);
}

await test('1. CSS .km-toast aman di mobile (di bawah header, tidak menutupi tombol header/bawah) & sw.js kasirmudah-v60', () => {
  const css = read('style.css');
  assert.match(css, /\.km-toast\s*\{[^}]*position:\s*fixed/i);
  const start = css.indexOf('\n.km-toast{');
  assert.ok(start >= 0);
  const mediaStart = css.indexOf('@media(max-width:719px)', start);
  const mediaSlice = css.slice(mediaStart, mediaStart + 320);
  assert.match(mediaSlice, /\.km-toast\s*\{[^}]*top:\s*max\(56px/i, 'Toast HP wajib di bawah header (~56px) agar tidak menutupi tombol header maupun tombol bawah');
  assert.match(mediaSlice, /bottom:\s*auto/i);
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v60';"));
});

await test('2. Toast non-blokir & pesan error jaringan jujur di dapur.js, pelayan.js, kasir.js, menu.html, masuk.html', () => {
  const dapurJs = read('dapur.js');
  const pelayanJs = read('pelayan.js');
  const kasirJs = read('kasir.js');
  const menuHtml = read('menu.html');
  const masukHtml = read('masuk.html');

  assert.ok(!dapurJs.includes("alert(TT('kurang_bahan_berhasil'"), 'Sukses kurang bahan dapur tidak boleh pakai alert');
  assert.ok(dapurJs.includes("tampilFeedbackDapur('success'"));
  assert.ok(dapurJs.includes("inKurangBahanDapurJumlah") && dapurJs.includes('.focus()'));
  assert.ok(dapurJs.includes("TT('err_jaringan_aman'"));

  assert.ok(pelayanJs.includes('formatErrJaringanPelayan'));
  assert.ok(pelayanJs.includes("setAttribute('role', isErr ? 'alert' : 'status')"));
  assert.ok(pelayanJs.includes('_pelayanMsgTimer'));

  assert.ok(kasirJs.includes('formatErrJaringanKasir'));
  assert.ok(kasirJs.includes("setAttribute('role', isErr ? 'alert' : 'status')"));
  assert.ok(kasirJs.includes('_kasirMsgTimer') && kasirJs.includes('_kasirOrderMsgTimer'));
  assert.ok(kasirJs.includes("inpNo.focus()"));

  assert.ok(!menuHtml.includes("alert(TT('pesan_qr_terkirim'"), 'Sukses order pelanggan tidak boleh pakai alert');
  assert.ok(menuHtml.includes("confirm(TT('ganti_meja'"), 'Konfirmasi ganti meja tetap dipertahankan');
  assert.ok(menuHtml.includes("TT('err_jaringan_pelanggan'"));

  assert.ok(masukHtml.includes('formatErrMasuk'));
  assert.ok(masukHtml.includes('kodeEl.focus()') && masukHtml.includes('pinEl.focus()'));
  assert.ok(masukHtml.includes('kosongKedaiOtp') && masukHtml.includes('errJaringanAman'));
});

await test('3. Runtime: format error jaringan mengembalikan pesan jujur & pesan sukses hilang otomatis', () => {
  const kasirJs = read('kasir.js');
  const dapurJs = read('dapur.js');
  const el = makeEl();
  let scheduledMs = 0;
  let scheduledFn = null;
  const ctx = {
    navigator: { onLine: true },
    TT: (_k, def) => def,
    document: { getElementById: () => el, body: makeEl(), createElement: () => makeEl() },
    setTimeout: (fn, ms) => { scheduledFn = fn; scheduledMs = ms; return 1; },
    clearTimeout: () => {},
    _kasirMsgTimer: null,
  };
  vm.createContext(ctx);
  vm.runInContext(extractFunction(kasirJs, 'setMsgKasir'), ctx);
  vm.runInContext(extractFunction(kasirJs, 'formatErrJaringanKasir'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'formatErrJaringanDapur'), ctx);

  ctx.setMsgKasir('Tersimpan', false);
  assert.equal(el.getAttribute('role'), 'status');
  assert.equal(scheduledMs, 4000);
  scheduledFn();
  assert.equal(el.textContent, '');

  const netErr = ctx.formatErrJaringanKasir(new Error('Failed to fetch'));
  assert.ok(netErr.includes('aman di keranjang') && !/failed to fetch/i.test(netErr));
  const bizErr = ctx.formatErrJaringanDapur({ data: { error: 'Pesanan sudah selesai.' }, status: 409 }, 'Gagal');
  assert.equal(bizErr, 'Pesanan sudah selesai.');
});

await test('4. Bahasa: semua 27 kunci baru 4a/4b/4c lengkap & berbeda wajar di ms, id, dan en', () => {
  const keys = [
    'kosong_dapur_rakit', 'kosong_menu_rakit', 'kosong_meja_rakit', 'kosong_staf_rakit',
    'kosong_aktivitas_bos', 'kosong_aktivitas_cari',
    'kosong_meja_kasir', 'kosong_menu_kasir', 'kosong_menu_cari_kasir', 'hapus_pencarian_btn',
    'kosong_pelayan_hint', 'kosong_meja_pelayan_bungkus', 'kosong_menu_pelayan',
    'kosong_menu_cari_pelayan_hint', 'tampilkan_semua_btn', 'kosong_keranjang_pelayan_hint',
    'kosong_dapur_qr_tidak_ketemu', 'kosong_dapur_antrean_tenang',
    'kosong_menu_dapur_pilih_hint', 'kosong_menu_dapur_stasiun',
    'kosong_menu_pelanggan', 'kosong_menu_pelanggan_habis_filter',
    'kosong_menu_pelanggan_cari_hint', 'kosong_keranjang_pelanggan_hint',
    'err_jaringan_aman', 'err_jaringan_keranjang_aman', 'err_jaringan_pelanggan',
  ];
  const sandbox = { window: null, document: { documentElement: { lang: 'ms' }, addEventListener() {}, querySelectorAll: () => [], getElementById: () => null }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { reload() {} }, console, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('bahasa-core.js'), sandbox);
  for (const f of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) vm.runInContext(read(f), sandbox);
  const k = sandbox.KAMUS_KASIRMUDAH;
  for (const key of keys) {
    for (const lang of ['ms', 'id', 'en']) {
      assert.ok(typeof k[lang][key] === 'string' && k[lang][key].trim().length > 0, `Kunci hilang: ${lang}.${key}`);
    }
    assert.notEqual(k.en[key], k.id[key], `Terjemahan en tidak boleh sama persis dengan id: ${key}`);
  }
  assert.ok(!/tambah\w*\s+menu/i.test(k.id.kosong_menu_pelanggan));
  assert.ok(!/add\s+menu/i.test(k.en.kosong_menu_pelanggan));
});

await test('5. Batasan cakupan: admin & file migrasi lokal tetap utuh', () => {
  assert.ok(!read('admin_perpanjang.html').includes('km-toast'));
  assert.ok(read('server.js').includes('express'));
});

console.log(`HASIL ui-semua-4c-pesan-bahasa: ${passed}/5 lulus`);
