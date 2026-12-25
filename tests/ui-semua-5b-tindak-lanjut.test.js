import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `Fungsi ${name} tidak ditemukan`);
  const bodyStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = bodyStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Kurung tutup fungsi ${name} tidak ditemukan`);
}

function makeEl(initial = {}) {
  const attrs = {};
  return {
    innerHTML: '',
    innerText: '',
    textContent: '',
    hidden: false,
    className: '',
    style: {},
    classList: {
      _set: new Set(initial.classes || []),
      contains(c) { return this._set.has(c); },
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
  };
}

let passed = 0;
async function test(nama, fn) {
  try {
    await fn();
    passed++;
    console.log('  OK:', nama);
  } catch (e) {
    console.error('  GAGAL:', nama);
    throw e;
  }
}

await test('1. CSS tab pelayan mobile >= 40px hanya di @media(max-width:719px) & sw.js kasirmudah-v67', () => {
  const css = read('style.css');
  const ruleIdx = css.indexOf('.pelayan-page .pelayan-mobile-tabs button{');
  assert.ok(ruleIdx >= 0, 'Aturan .pelayan-page .pelayan-mobile-tabs button tidak ditemukan');
  const mediaStart = css.lastIndexOf('@media(max-width:719px){', ruleIdx);
  assert.ok(mediaStart >= 0, 'Aturan harus berada di dalam @media(max-width:719px)');
  const ruleEnd = css.indexOf('}', ruleIdx);
  const rule = css.slice(ruleIdx, ruleEnd + 1);
  assert.ok(rule.includes('min-height:40px'), `min-height tombol tab pelayan di <=719px wajib 40px, aktual: ${rule}`);
  assert.ok(!rule.includes('min-height:36px'), 'Tidak boleh ada min-height:36px lagi pada tab pelayan mobile');
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v67';"), 'sw.js wajib kasirmudah-v67');
});

await test('2. bos.js: 9 alert() sukses dihapus, toast tampilFeedbackBos tetap menerima pesan lengkap', () => {
  const bosJs = read('bos.js');
  assert.ok(!/alert\([^)]*bos_data_offline_terkirim/.test(bosJs));
  assert.ok(/tampilFeedbackBos\('success',\s*n \+ ' ' \+ TT\('bos_data_offline_terkirim'/.test(bosJs));

  assert.ok(!/alert\(okMsg\)/.test(bosJs));
  assert.ok(/tampilFeedbackBos\('success',\s*okMsg\)/.test(bosJs));

  assert.ok(!/alert\(TT\('bos_pin_reset_ok'/.test(bosJs));
  assert.ok(/tampilFeedbackBos\('success',\s*TT\('bos_pin_reset_ok'/.test(bosJs));

  assert.ok(!/alert\(TT\('bos_arsip_45_ok_a'/.test(bosJs));
  assert.ok(/tampilFeedbackBos\('success',\s*TT\('bos_arsip_45_ok_a'/.test(bosJs));

  assert.ok(!/tampilFeedbackBos\('success',\s*pesanSukses\);\s*alert\(pesanSukses\)/.test(bosJs));
  const suksesToastCount = (bosJs.match(/tampilFeedbackBos\('success',\s*pesanSukses\);/g) || []).length;
  assert.equal(suksesToastCount, 4, 'Keempat toast pesanSukses (dapur, meja, staf, menu) wajib tetap ada');

  assert.ok(!/tampilFeedbackBos\('success',\s*m\);\s*alert\(m\)/.test(bosJs));
  assert.ok(/tampilFeedbackBos\('success',\s*m\);\s*return;/.test(bosJs));
});

await test('3. Handler error sekunder: pesan jaringan jujur, pesan bisnis tetap utuh', () => {
  const pelayanJs = read('pelayan.js');
  const kasirJs = read('kasir.js');
  const dapurJs = read('dapur.js');
  const menuHtml = read('menu.html');
  const masukHtml = read('masuk.html');

  const ctx = {
    navigator: { onLine: true },
    TT: (_k, def) => def,
  };
  vm.createContext(ctx);
  vm.runInContext(extractFunction(pelayanJs, 'formatErrJaringanUmumPelayan'), ctx);
  vm.runInContext(extractFunction(kasirJs, 'formatErrJaringanUmumKasir'), ctx);
  vm.runInContext(extractFunction(dapurJs, 'formatErrJaringanDapur'), ctx);

  for (const fnName of ['formatErrJaringanUmumPelayan', 'formatErrJaringanUmumKasir', 'formatErrJaringanDapur']) {
    const netMsg = ctx[fnName](new Error('Failed to fetch'), 'Fallback');
    assert.ok(!/failed to fetch/i.test(netMsg), `${fnName} tidak boleh membocorkan Failed to fetch`);
    assert.ok(/aman|safe/i.test(netMsg), `${fnName} wajib menyebut data aman`);

    const s500Msg = ctx[fnName]({ status: 502, message: 'HTTP 502 Bad Gateway' }, 'Fallback');
    assert.ok(!/502|bad gateway/i.test(s500Msg), `${fnName} tidak boleh membocorkan HTTP 502`);

    const bizMsg = ctx[fnName]({ status: 409, data: { error: 'Pesanan sudah dibayar.' } }, 'Fallback');
    assert.equal(bizMsg, 'Pesanan sudah dibayar.', `${fnName} wajib mempertahankan pesan bisnis 409`);

    const emptyMsg = ctx[fnName]({}, 'PIN salah!');
    assert.equal(emptyMsg, 'PIN salah!', `${fnName} wajib memakai fallback kontekstual bila pesan kosong`);
  }

  assert.ok(!pelayanJs.includes('errEl.innerText = e.message ||'));
  assert.ok(!dapurJs.includes('errEl.innerText = e.message ||'));
  assert.ok(!kasirJs.includes('errEl.innerText = e.message ||'));
  assert.ok(!masukHtml.includes("setPesan(e.message || 'Gagal masuk ke kedai terpilih'"));
  assert.ok(!masukHtml.includes("setPesan(e.message || 'OTP salah / gagal verifikasi'"));
  assert.ok(menuHtml.includes('err_jaringan_bayar_pelanggan'), 'menu.html wajib memakai err_jaringan_bayar_pelanggan');
});

await test('4. bos.js #bosPerluTindakan menampilkan ringkasan menu tanpa dapur hanya bila ada', () => {
  const bosJs = read('bos.js');
  const box = makeEl();
  const list = makeEl();
  const elements = {
    bosPerluTindakan: box,
    bosPerluTindakanList: list,
    orderBelum: { innerText: '0' },
    ringkasanStokMauHabis: { textContent: '0' },
    dashHtgLewatWrap: makeEl({ classes: ['hidden'] }),
    dashHtgLewat: { innerText: '0' },
  };
  const ctx = {
    window: {},
    db: { dapurs: [{ nama: 'Utama' }], menus: [{ n: 'Nasi Lemak', d: 'Utama' }] },
    document: { getElementById: (id) => elements[id] || null },
    esc: (s) => String(s || '').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    TT: (_k, def) => def,
  };
  vm.createContext(ctx);
  vm.runInContext(extractFunction(bosJs, 'getMenuTanpaDapurValid'), ctx);
  vm.runInContext(extractFunction(bosJs, 'renderPerluTindakanBos'), ctx);

  // Semua menu punya dapur valid -> blok tetap tersembunyi
  ctx.renderPerluTindakanBos(0);
  assert.equal(box.hidden, true);
  assert.equal(list.innerHTML, '');

  // Ada 2 menu tanpa dapur valid -> tampil dengan angka 2 & tombol ke tab rakit
  ctx.db.menus.push({ n: 'Teh Tarik', d: 'Bar Lama' }, { n: 'Kopi O', d: 'Dapur Dihapus' });
  ctx.renderPerluTindakanBos(0);
  assert.equal(box.hidden, false);
  assert.ok(list.innerHTML.includes('Menu tanpa stasiun dapur'), 'Label ringkasan wajib muncul');
  assert.ok(list.innerHTML.includes("gantiTabBos('rakit')"), 'Tombol wajib mengarah ke tab Kelola Menu');
  assert.ok(list.innerHTML.includes('>2<'), 'Jumlah menu tanpa dapur wajib 2');
});

await test('5. Bahasa & batas cakupan: 2 kunci baru lengkap di ms/id/en, file terlarang tidak berubah', () => {
  const keys = ['bos_tindakan_menu_tanpa_dapur', 'err_jaringan_bayar_pelanggan'];
  const sandbox = {
    window: null,
    document: { documentElement: { lang: 'ms' }, addEventListener() {}, querySelectorAll: () => [], getElementById: () => null },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { reload() {} },
    console, setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('bahasa-core.js'), sandbox);
  for (const f of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) vm.runInContext(read(f), sandbox);
  const k = sandbox.KAMUS_KASIRMUDAH;
  for (const key of keys) {
    for (const lang of ['ms', 'id', 'en']) {
      assert.ok(typeof k[lang][key] === 'string' && k[lang][key].trim().length > 0, `Kunci hilang: ${lang}.${key}`);
    }
    assert.notEqual(k.en[key], k.id[key], `Terjemahan en tidak boleh sama dengan id: ${key}`);
  }
  assert.ok(!read('admin_perpanjang.html').includes('km-toast'));
  assert.ok(read('server.js').includes('express'));
});

console.log(`HASIL ui-semua-5b-tindak-lanjut: ${passed}/5 lulus`);
