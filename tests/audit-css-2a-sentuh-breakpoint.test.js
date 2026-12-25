import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
function test(nama, fn) {
  try {
    fn();
    passed++;
    console.log('  OK:', nama);
  } catch (e) {
    console.error('  GAGAL:', nama);
    throw e;
  }
}

test('1. bos.html: 36 tombol kompak memakai .bos-btn-30/32/34/36 tanpa inline min-height < 40px', () => {
  const bosHtml = read('bos.html');
  const lines = bosHtml.split(/\r?\n/);
  const inlineSmall = [];
  lines.forEach((l, i) => {
    const ln = i + 1;
    if (ln === 47 || ln === 48) return; // #btnRefresh & #btnBersihkanCacheBos sudah !important 40px di .status-strip-actions
    if (/<button\b/.test(l) && /min-height\s*:\s*(?:3[0-9]|2[0-9])px/i.test(l)) {
      inlineSmall.push(`L${ln}`);
    }
  });
  assert.deepEqual(inlineSmall, [], `Masih ada tombol inline min-height < 40px di bos.html: ${inlineSmall.join(', ')}`);

  const bosBtnCount = (bosHtml.match(/\bbos-btn-(?:30|32|34|36)\b/g) || []).length;
  assert.ok(bosBtnCount >= 36, `Harus ada minimal 36 tombol .bos-btn-30/32/34/36 di bos.html, aktual ${bosBtnCount}`);
  assert.ok(!/style=";|;;/.test(bosHtml), 'Tidak boleh ada artefak style=";" atau ";;" di bos.html');
});

test('2. kasir.html, menu.html, pelayan & statusKonek: semua target sentuh HP >= 40px di <=719px', () => {
  const kasirHtml = read('kasir.html');
  for (const id of ['cariMenuKasir', 'kasirLoyaltyPhone', 'kasirRedeemPoin']) {
    const line = kasirHtml.split(/\r?\n/).find((l) => l.includes(`id="${id}"`));
    assert.ok(line, `#${id} tidak ditemukan di kasir.html`);
    assert.ok(line.includes('bos-btn-36'), `#${id} wajib memakai class bos-btn-36`);
    assert.ok(!/min-height\s*:\s*36px/.test(line), `#${id} tidak boleh punya inline min-height:36px`);
  }

  const menuHtml = read('menu.html');
  assert.ok(menuHtml.includes("btn.className = 'btn-ghost bos-btn-36';"), 'Tombol retry QR menu.html wajib memakai bos-btn-36');
  assert.ok(!menuHtml.includes("btn.style.cssText = 'margin-top:8px;min-height:36px;"), 'Inline min-height:36px harus dihapus dari tombol retry QR menu.html');

  const css = read('style.css');
  assert.ok(/\.status-strip-info #statusKonek button\{\s*min-height:40px;/.test(css), 'Tombol #statusKonek wajib min-height:40px di HP');
  assert.ok(css.includes('.pelayan-filter-bar input[type="search"]{min-height:40px;'), 'Input pencarian pelayan wajib min-height:40px di HP');
  assert.ok(css.includes('#cardKeranjangPelayan #btnKirimOrder{min-height:40px!important;'), 'Tombol kirim order pelayan wajib min-height:40px di HP');
  assert.ok(css.includes('#cardBahasaPelayan select{min-height:40px;'), 'Pilihan bahasa pelayan wajib min-height:40px di HP');

  // Pastikan aturan .bos-btn-* otomatis naik ke 40px hanya di <=719px
  const m = css.match(/@media\(max-width:719px\)\{[\s\S]*?\.bos-btn-36\{min-height:40px\}/);
  assert.ok(m, '.bos-btn-30..36 wajib menjadi min-height:40px di dalam @media(max-width:719px)');
});

test('3. Breakpoint: tidak ada lagi max-width:720px atau max-width:1180px di style.css', () => {
  const css = read('style.css');
  assert.ok(!css.includes('max-width:720px'), 'Tidak boleh ada @media(max-width:720px) yang bertabrakan dengan min-width:720px');
  assert.ok(!css.includes('max-width:1180px'), 'Tidak boleh ada max-width:1180px yang bertabrakan dengan min-width:1180px');
  assert.ok(css.includes('@media(min-width:1060px) and (max-width:1179px)'), 'Grid kasir harus berhenti di max-width:1179px');
  assert.ok(css.includes('@media(min-width:720px)'), 'Breakpoint tablet tetap mulai dari min-width:720px');
  assert.ok(css.includes('@media(min-width:1180px)'), 'Breakpoint KDS 3 kolom tetap mulai dari min-width:1180px');
  const count719 = (css.match(/@media\(max-width:719px\)/g) || []).length;
  assert.equal(count719, 19, `Harus ada 19 blok @media(max-width:719px) (12 lama + 7 migrasi), aktual ${count719}`);
});

test('4. Versi cache sw.js naik ke kasirmudah-v64 & batas cakupan terjaga', () => {
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v64';"), 'sw.js wajib kasirmudah-v64');
  assert.ok(!read('admin_perpanjang.html').includes('bos-btn-36'), 'admin_perpanjang.html tidak boleh disentuh');
  assert.ok(read('server.js').includes('express'), 'server.js tetap utuh');
});

console.log(`HASIL audit-css-2a-sentuh-breakpoint: ${passed}/4 lulus`);
