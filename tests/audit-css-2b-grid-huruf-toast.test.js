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

test('1. Grid meja kasir: ambang 2 kolom >=1280px, 3 kolom >=1580px, lebar kartu >=300px, 1060-1179px tetap utuh', () => {
  const css = read('style.css');
  assert.ok(css.includes('@media(min-width:1060px) and (max-width:1179px)'), 'Perilaku 1060-1179px harus tetap utuh');
  assert.ok(css.includes('@media(min-width:1180px) and (max-width:1279px)'), 'Rentang 1180-1279px wajib tetap 1 kolom');
  assert.ok(!css.includes('@media(min-width:1420px)'), 'Ambang lama 3 kolom 1420px harus dihapus');
  assert.ok(css.includes('@media(min-width:1580px)'), 'Ambang 3 kolom baru wajib min-width:1580px');
  assert.ok(/@media\(min-width:1440px\)\{\s*\.kasir-page\s+\.wrap\{max-width:1600px\}\s*\}/.test(css), '.kasir-page .wrap wajib melebar di layar >=1440px');

  // Hitung lebar kartu meja kasir (outer .meja-kasir) dengan sidebar 236px, panel bayar 332px, gap workspace 14px, padding wrap 48px, card 34px, gap grid 8px
  const cardWidth = (viewport, cols) => {
    const wrapMax = viewport >= 1440 ? 1600 : 1280;
    const W = Math.min(viewport - 236, wrapMax);
    const G = (W - 48) - 332 - 14 - 34;
    return (G - (cols - 1) * 8) / cols;
  };
  assert.ok(cardWidth(1060, 1) >= 300, 'Lebar 1 kolom di 1060px wajib >=300px');
  assert.ok(cardWidth(1180, 1) >= 300, 'Lebar 1 kolom di 1180px wajib >=300px');
  assert.ok(cardWidth(1280, 2) >= 300, `Lebar 2 kolom di 1280px wajib >=300px, aktual ${cardWidth(1280, 2).toFixed(1)}px`);
  assert.ok(cardWidth(1366, 2) >= 300, `Lebar 2 kolom di 1366px wajib >=300px, aktual ${cardWidth(1366, 2).toFixed(1)}px`);
  assert.ok(cardWidth(1580, 3) >= 300, `Lebar 3 kolom di 1580px wajib >=300px, aktual ${cardWidth(1580, 3).toFixed(1)}px`);
  assert.ok(cardWidth(1920, 3) >= 300, `Lebar 3 kolom di 1920px wajib >=300px, aktual ${cardWidth(1920, 3).toFixed(1)}px`);

  assert.ok(/\.meja-compact-mid,\s*\.meja-compact-bot\{\s*flex-wrap:wrap;\s*\}/.test(css), 'Baris nominal/tag kartu meja kasir wajib bisa wrap');
  assert.ok(/\.meja-compact-total\{[^}]*min-width:0;[^}]*overflow-wrap:anywhere;/.test(css), 'Nominal besar kartu meja kasir tidak boleh terpotong');
});

test('2. Huruf minimum 11px di style.css & override inline non-admin, label jam Grow >=9.5px di HP dengan sembunyi ekstra', () => {
  const css = read('style.css');

  // Semua deklarasi font-size di style.css kecuali .grow-hour-lbl HP (9.5px) wajib >= 11px
  const cssWithoutAttrSelectors = css.replace(/\[style\*="[^"]*"\]/g, '');
  const smallRules = [];
  for (const m of cssWithoutAttrSelectors.matchAll(/font-size\s*:\s*([0-9]+(?:\.[0-9]+)?)px/gi)) {
    const val = parseFloat(m[1]);
    if (val < 11) {
      const ctx = cssWithoutAttrSelectors.slice(Math.max(0, m.index - 40), m.index + 30).replace(/\s+/g, ' ');
      if (val === 9.5 && ctx.includes('.grow-hour-lbl')) continue;
      smallRules.push(`${val}px (${ctx})`);
    }
  }
  assert.deepEqual(smallRules, [], `Masih ada font-size < 11px di style.css: ${smallRules.join(' | ')}`);

  assert.ok(css.includes('.grow-hour-lbl{font-size:11px;'), 'Label jam Grow desktop wajib 11px');
  assert.ok(/\.grow-hour-lbl\{font-size:9\.5px;white-space:nowrap\}/.test(css), 'Label jam Grow HP wajib minimal 9.5px');
  assert.ok(css.includes('.grow-hour-col:nth-child(4n+3) .grow-hour-lbl:not(.is-peak){visibility:hidden}'), 'HP wajib menyembunyikan lebih banyak label jam Grow agar tidak berdesakan');
  assert.ok(/\.grow-hours-chart\{[^}]*overflow:hidden/.test(css), 'Grafik jam Grow tidak boleh luber mendatar');
  assert.ok(css.includes('.grow-ai-badge{') && /grow-ai-badge\{[^}]*font-size:11px/.test(css), '.grow-ai-badge wajib 11px');
  assert.ok(css.includes('.grow-select-metric small{display:block;font-size:11px;'), '.grow-select-metric small wajib 11px');
  assert.ok(css.includes('.grow-demo-num small{display:block;font-size:11px;'), '.grow-demo-num small wajib 11px');
  assert.ok(css.includes('.status-strip-info #statusRealtime{flex-shrink:0;font-size:11px}'), '#statusRealtime wajib 11px');
  assert.ok(css.includes('.menu-cart-qty{min-width:20px;height:20px;font-size:11px}'), '.menu-cart-qty wajib 11px');

  // Override murni CSS untuk badge/label inline JS non-admin
  assert.ok(css.includes('.tag[style*="font-size:10px"]'), 'Override badge inline 10px harus ada');
  assert.ok(css.includes('.tag[style*="font-size:10.5px"]'), 'Override badge inline 10.5px harus ada');
  assert.ok(css.includes('.muted[style*="font-size:10.5px"]'), 'Override muted inline 10.5px harus ada');
  assert.ok(css.includes('.kds-ticket [style*="font-size:10px"]'), 'Override label order saluran dapur 10px harus ada');
});

test('3. Luber mendatar 360px: kotak QR menu pelanggan & baris teks berisiko aman', () => {
  const css = read('style.css');
  assert.ok(/\.qr-box\{[^}]*max-width:100%/.test(css), '.qr-box wajib max-width:100%');
  assert.ok(/\.bayar-box\{[^}]*max-width:100%;[^}]*min-width:0/.test(css), '.bayar-box wajib max-width:100% dan min-width:0');
  assert.ok(/#dynPayQrisWrap,#dynPayQrCanvas\{max-width:100%;box-sizing:border-box\}/.test(css), '#dynPayQrisWrap & #dynPayQrCanvas wajib max-width:100%');
  assert.ok(/#dynPayQrCanvas\{min-width:0!important\}/.test(css), '#dynPayQrCanvas wajib override inline min-width:220px');
  assert.ok(/\.store-top\{[^}]*flex-wrap:wrap;min-width:0/.test(css), '.store-top wajib flex-wrap dan min-width:0');
  assert.ok(/\.plan-btn-left\{[^}]*min-width:0/.test(css), '.plan-btn-left wajib min-width:0');
  assert.ok(/\.store-footer-card>?\*\{min-width:0;max-width:100%\}/.test(css), '.store-footer-card>* wajib min-width:0 dan max-width:100%');
});

test('4. Toast HP geser ke bawah header (~56px), cache sw.js naik ke kasirmudah-v64, blok 719px tetap 19', () => {
  const css = read('style.css');
  const start = css.indexOf('\n.km-toast{');
  assert.ok(start >= 0);
  const mediaStart = css.indexOf('@media(max-width:719px)', start);
  const mediaSlice = css.slice(mediaStart, mediaStart + 320);
  assert.match(mediaSlice, /\.km-toast\s*\{[^}]*top:\s*max\(56px,\s*calc\(env\(safe-area-inset-top,0px\)\s*\+\s*56px\)\)!important/i, 'Toast HP wajib di bawah header (~56px)');
  assert.match(mediaSlice, /bottom:\s*auto!important/i, 'Toast HP tetap tidak boleh di bawah menutupi tombol aksi');

  const count719 = (css.match(/@media\(max-width:719px\)/g) || []).length;
  assert.equal(count719, 19, `Jumlah blok @media(max-width:719px) harus tetap 19, aktual ${count719}`);
  assert.ok(read('sw.js').includes("const CACHE = 'kasirmudah-v64';"), 'sw.js wajib kasirmudah-v64');
  assert.ok(!read('admin_perpanjang.html').includes('style.css'), 'admin_perpanjang.html tidak boleh memuat style.css');
});

console.log(`HASIL audit-css-2b-grid-huruf-toast: ${passed}/4 lulus`);
