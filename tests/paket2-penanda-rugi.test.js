const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');

function extractFn(src, fnName) {
  const start = src.indexOf('function ' + fnName + '(');
  assert.ok(start >= 0, 'Fungsi ' + fnName + ' harus ada di bos.js');
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('Gagal menemukan penutup fungsi ' + fnName);
}

const sandbox = {
  TT: (_k, fb) => fb,
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
};
vm.createContext(sandbox);
vm.runInContext(
  extractFn(bosJs, 'hitungInfoMarginMenuBos') + '\n' + extractFn(bosJs, 'renderBadgeMarginMenuBos'),
  sandbox
);

const hitung = sandbox.hitungInfoMarginMenuBos;
const badge = sandbox.renderBadgeMarginMenuBos;

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log('PASS:', name);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error('FAIL:', name, err && err.stack ? err.stack : err);
  }
}

test('1. Modal lebih besar dari harga: status rugi, untung negatif, badge merah RUGI', () => {
  const menu = { h: 10, modal: 12.5, cara_stok: 'porsi' };
  const info = hitung(menu);
  assert.strictEqual(info.terpercaya, true);
  assert.strictEqual(info.untung, -2.5);
  assert.strictEqual(info.marginTeks, '-25%');
  assert.strictEqual(info.status, 'rugi');
  const html = badge(info);
  assert.ok(html.includes('status-badge-err'));
  assert.ok(html.includes('RUGI'));
  // Tidak mengubah harga atau modal
  assert.strictEqual(menu.h, 10);
  assert.strictEqual(menu.modal, 12.5);
});

test('2. Modal sama dengan harga: status impas, untung 0, badge IMPAS', () => {
  const info = hitung({ h: 15, modal: 15, cara_stok: 'porsi' });
  assert.strictEqual(info.terpercaya, true);
  assert.strictEqual(info.untung, 0);
  assert.strictEqual(info.marginTeks, '0%');
  assert.strictEqual(info.status, 'impas');
  const html = badge(info);
  assert.ok(html.includes('IMPAS'));
  assert.ok(!html.includes('status-badge-err'));
  assert.ok(!html.includes('status-badge-wait'));
});

test('3. Margin di bawah 15% (termasuk 14.9%): status tipis, badge kuning TIPIS', () => {
  const info1 = hitung({ h: 10, modal: 8.51, cara_stok: 'porsi' });
  assert.strictEqual(info1.terpercaya, true);
  assert.strictEqual(info1.untung, 1.49);
  assert.strictEqual(info1.marginTeks, '14.9%');
  assert.strictEqual(info1.status, 'tipis');
  const html = badge(info1);
  assert.ok(html.includes('status-badge-wait'));
  assert.ok(html.includes('TIPIS'));

  // Tepat 15% dan 50% tidak ditandai tipis
  const exact15 = hitung({ h: 10, modal: 8.5, cara_stok: 'porsi' });
  assert.strictEqual(exact15.marginTeks, '15%');
  assert.strictEqual(exact15.status, '');
  assert.strictEqual(badge(exact15), '');

  const healthy = hitung({ h: 20, modal: 10, cara_stok: 'porsi' });
  assert.strictEqual(healthy.marginTeks, '50%');
  assert.strictEqual(healthy.status, '');
  assert.strictEqual(badge(healthy), '');
});

test('4. Menu resep dengan harga bahan belum lengkap TIDAK ditandai rugi, impas, atau tipis', () => {
  const belumLengkap = hitung({
    h: 10,
    modal: 50,
    cara_stok: 'resep',
    modal_lengkap: false,
    modal_resep: null,
    modal_bahan_kurang: ['Ayam'],
  });
  assert.strictEqual(belumLengkap.terpercaya, false);
  assert.strictEqual(belumLengkap.status, '');
  assert.strictEqual(badge(belumLengkap), '');

  const belumResep = hitung({
    h: 10,
    modal: 10,
    cara_stok: 'resep',
    modal_lengkap: false,
    modal_belum_ada_resep: true,
    modal_resep: null,
  });
  assert.strictEqual(belumResep.terpercaya, false);
  assert.strictEqual(belumResep.status, '');
  assert.strictEqual(badge(belumResep), '');

  const resepUndefined = hitung({ h: 10, modal: 9, cara_stok: 'resep' });
  assert.strictEqual(resepUndefined.terpercaya, false);
  assert.strictEqual(badge(resepUndefined), '');
});

test('5. Menu resep dengan harga bahan lengkap dihitung dari modal_resep dan ditandai akurat', () => {
  const rugi = hitung({ h: 10, modal: 0, cara_stok: 'resep', modal_lengkap: true, modal_resep: 12 });
  assert.strictEqual(rugi.terpercaya, true);
  assert.strictEqual(rugi.untung, -2);
  assert.strictEqual(rugi.status, 'rugi');
  assert.ok(badge(rugi).includes('RUGI'));

  const tipis = hitung({ h: 10, modal: 0, cara_stok: 'resep', modal_lengkap: true, modal_resep: 9 });
  assert.strictEqual(tipis.terpercaya, true);
  assert.strictEqual(tipis.untung, 1);
  assert.strictEqual(tipis.marginTeks, '10%');
  assert.strictEqual(tipis.status, 'tipis');
  assert.ok(badge(tipis).includes('TIPIS'));
});

test('6. Sanity UI: daftar menu & laporan untung per menu menandai menu rugi dengan merah + badge RUGI', () => {
  assert.ok(bosJs.includes("TT('untung_per_porsi', 'Untung')"));
  assert.ok(bosJs.includes('let marginInfo = hitungInfoMarginMenuBos(x);'));
  assert.ok(bosJs.includes('let isRugi = modalTerpercaya && d.untung < 0;'));
  assert.ok(bosJs.includes('<b class="text-danger">${esc(n)}</b>'));
  assert.ok(bosJs.includes('<b class="text-danger">${FM(d.untung)}</b>'));
});

const failed = results.filter((r) => !r.ok);
console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
if (failed.length) process.exit(1);
