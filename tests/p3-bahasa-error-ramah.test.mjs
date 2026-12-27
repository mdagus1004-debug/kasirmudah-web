import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { getFriendlyErrorMessage, resolveRequestLang } from '../worker/helpers.mjs';

function loadDict(file, code) {
  const src = fs.readFileSync(file, 'utf8');
  const win = { KAMUS_KASIRMUDAH: {} };
  new Function('window', src)(win);
  return win.KAMUS_KASIRMUDAH[code];
}

test('P3: kamus ms/id/en paritas kunci penuh tanpa nilai kosong', () => {
  const ms = loadDict('lang-ms.js', 'ms');
  const id = loadDict('lang-id.js', 'id');
  const en = loadDict('lang-en.js', 'en');
  const msKeys = Object.keys(ms).sort();
  const idKeys = Object.keys(id).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(msKeys, idKeys);
  assert.deepEqual(enKeys, idKeys);
  for (const k of idKeys) {
    assert.ok(String(ms[k] || '').trim().length > 0, `ms.${k} kosong`);
    assert.ok(String(id[k] || '').trim().length > 0, `id.${k} kosong`);
    assert.ok(String(en[k] || '').trim().length > 0, `en.${k} kosong`);
  }
});

test('P3.14: kiosk.html dan status.html terhubung ke bahasa-core.js dan kamus 3 bahasa', () => {
  for (const file of ['kiosk.html', 'status.html']) {
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /bahasa-core\.js\?v=13\.6/, `${file} harus memuat bahasa-core.js?v=13.6`);
    assert.match(html, /window\.getKodeWarung/, `${file} harus mendefinisikan window.getKodeWarung`);
    assert.match(html, /data-i18n="/, `${file} harus memiliki atribut data-i18n`);
  }
  const kioskHtml = fs.readFileSync('kiosk.html', 'utf8');
  const statusHtml = fs.readFileSync('status.html', 'utf8');
  assert.match(kioskHtml, /function\s+terapkanTerjemahanKiosk\s*\(/);
  assert.match(kioskHtml, /kioskErrRamah/);
  assert.match(statusHtml, /function\s+terapkanTerjemahanLayar\s*\(/);
  assert.match(statusHtml, /KM_IS_LAYAR_PAGE/);
});

test('P3.15: pesan sistem teknis ditutup dan diganti pesan ramah sesuai bahasa', () => {
  const msMsg = getFriendlyErrorMessage('service_unavailable', 'ms');
  const idMsg = getFriendlyErrorMessage('service_unavailable', 'id');
  const enMsg = getFriendlyErrorMessage('service_unavailable', 'en');
  assert.ok(msMsg && idMsg && enMsg);
  assert.notEqual(idMsg, enMsg);
  assert.equal(resolveRequestLang(new Request('https://example.test', { headers: { 'accept-language': 'en-GB,en;q=0.9' } })), 'en');
  assert.equal(resolveRequestLang(new Request('https://example.test', { headers: { 'accept-language': 'id-ID,id;q=0.9' } })), 'id');

  const serverFiles = ['worker.mjs', ...fs.readdirSync('worker').filter((f) => f.endsWith('.mjs')).map((f) => `worker/${f}`)];
  for (const file of serverFiles) {
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /error:\s*['"]Database D1 \(DB\) belum di-bind/, `${file} masih bocor pesan D1`);
    assert.doesNotMatch(src, /error:\s*['"]ADMIN_KV belum di-bind/, `${file} masih bocor pesan ADMIN_KV`);
    assert.doesNotMatch(src, /error:\s*['"]KEDAI_ROOM belum di-bind/, `${file} masih bocor pesan KEDAI_ROOM`);
    assert.doesNotMatch(src, /error:\s*['"]RESEND_API_KEY belum diset/, `${file} masih bocor pesan RESEND_API_KEY`);
    assert.doesNotMatch(src, /error:\s*['"]Assets belum di-bind/, `${file} masih bocor pesan Assets`);
    assert.doesNotMatch(src, /error:\s*['"]Not found:\s*['"]\s*\+\s*path/, `${file} masih bocor path 404`);
  }

  const workerSrc = fs.readFileSync('worker.mjs', 'utf8');
  assert.match(workerSrc, /allowLayar:\s*true/);
  const bahasaCore = fs.readFileSync('bahasa-core.js', 'utf8');
  assert.match(bahasaCore, /window\.kmPesanRamahError\s*=/);
  assert.match(bahasaCore, /KM_IS_LAYAR_PAGE/);
  assert.match(bahasaCore, /KM_IS_KIOSK_PAGE/);
});

test('P3.16: 4 halaman (Menu QR, Tambahan, Masuk, Bayar) terhubung ke atribut data-i18n', () => {
  const checks = [
    ['menu.html', ['menu_dt_judul', 'menu_makan_di_tempat', 'menu_ganti_btn', 'btnPanggilPelayan']],
    ['tambahan.html', ['tmb_notice_negara_lisensi', 'tmb_kiosk_card_title', 'tmb_layar_card_title', 'tmb_mode_simpan_btn', 'byr_jumlah_bayar']],
    ['masuk.html', ['tabLoginPin', 'tabLoginOtp', 't-pilihKedai', 'data-i18n-ph=']],
    ['perpanjang.html', ['tmb_notice_negara_lisensi', 'byr_jumlah_bayar', 'btnToggleStatusBayar', 'modalPengingatGantiPaket']],
  ];
  for (const [file, tokens] of checks) {
    const html = fs.readFileSync(file, 'utf8');
    for (const tok of tokens) {
      assert.ok(html.includes(tok), `${file} harus memuat ${tok}`);
    }
  }
});
