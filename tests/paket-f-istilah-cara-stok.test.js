const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function loadDict(file) {
  const code = read(file);
  const ctx = { window: { KAMUS_KASIRMUDAH: {}, registerBahasa(l, d) { this.KAMUS_KASIRMUDAH[l] = d; } } };
  vm.runInNewContext(code, ctx);
  const lang = Object.keys(ctx.window.KAMUS_KASIRMUDAH)[0];
  return ctx.window.KAMUS_KASIRMUDAH[lang];
}

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log('  PASS:', name);
    passed++;
  } catch (err) {
    console.error('  FAIL:', name, '-', err && err.message ? err.message : err);
    failed++;
  }
}

const ms = loadDict('lang-ms.js');
const id = loadDict('lang-id.js');
const en = loadDict('lang-en.js');

const OLD_LABELS_RX = /kira\s+resep|kira\s+resipi|hitung\s+resep|ikut\s+resep|count\s+by\s+recipe|count\s+recipe|kira\s+porsi|hitung\s+porsi\s+siap|kira\s+hidangan\s+siap|track\s+ready\s+servings|hitung\s+dari\s+bahan|kira\s+daripada\s+bahan|track\s+by\s+ingredients|tidak\s+hitung\s+stok|tidak\s+kira\s+stok|no\s+stock\s+tracking/i;

test('1. Label cara stok tiga bahasa persis sesuai keputusan pemilik', () => {
  assert.strictEqual(id.cara_stok_porsi, 'Hitung porsi');
  assert.strictEqual(id.cara_stok_resep, 'Hitung bahan');
  assert.strictEqual(id.cara_stok_tidak, 'Tidak dihitung');
  assert.strictEqual(id.kira_porsi, 'Hitung porsi');
  assert.strictEqual(id.kira_resep, 'Hitung bahan');
  assert.strictEqual(id.stok_tab_porsi, 'Porsi Siap');

  assert.strictEqual(ms.cara_stok_porsi, 'Kira hidangan');
  assert.strictEqual(ms.cara_stok_resep, 'Kira bahan');
  assert.strictEqual(ms.cara_stok_tidak, 'Tidak dikira');
  assert.strictEqual(ms.kira_porsi, 'Kira hidangan');
  assert.strictEqual(ms.kira_resep, 'Kira bahan');
  assert.strictEqual(ms.stok_tab_porsi, 'Hidangan Siap');

  assert.strictEqual(en.cara_stok_porsi, 'Count servings');
  assert.strictEqual(en.cara_stok_resep, 'Count ingredients');
  assert.strictEqual(en.cara_stok_tidak, 'Not counted');
  assert.strictEqual(en.kira_porsi, 'Count servings');
  assert.strictEqual(en.kira_resep, 'Count ingredients');
  assert.strictEqual(en.stok_tab_porsi, 'Ready Servings');
  assert.strictEqual(en.stok_tidak_hitung_judul, 'Not Counted Menu Items');
});

test('2. Kamus MY bebas kata porsi & kamus EN bebas kata portion', () => {
  const msPorsi = Object.entries(ms).filter(([, v]) => /porsi/i.test(String(v)));
  assert.strictEqual(msPorsi.length, 0, 'Kamus MY tidak boleh mengandung porsi: ' + JSON.stringify(msPorsi));

  const enPortion = Object.entries(en).filter(([, v]) => /portion/i.test(String(v)));
  assert.strictEqual(enPortion.length, 0, 'Kamus EN tidak boleh mengandung portion: ' + JSON.stringify(enPortion));
});

test('3. Tidak ada label lama (kira resep dkk.) di tiga kamus maupun HTML/JS pengguna', () => {
  for (const [lang, dict] of [['ms', ms], ['id', id], ['en', en]]) {
    const hits = Object.entries(dict).filter(([, v]) => OLD_LABELS_RX.test(String(v)));
    assert.strictEqual(hits.length, 0, `Kamus ${lang} masih punya istilah lama: ` + JSON.stringify(hits));
  }

  const uiFiles = ['bos.html', 'bos.js', 'bos-stok.js', 'kasir.html', 'kasir.js', 'pelayan.html', 'pelayan.js', 'dapur.html', 'dapur.js', 'menu.html'];
  for (const f of uiFiles) {
    const txt = read(f);
    const m = txt.match(OLD_LABELS_RX);
    assert.strictEqual(m, null, `File ${f} masih punya teks istilah lama: ${m && m[0]}`);
  }
});

test('4. Paritas jumlah kunci 3 kamus tetap identik (1917 kunci)', () => {
  const kMs = Object.keys(ms).sort();
  const kId = Object.keys(id).sort();
  const kEn = Object.keys(en).sort();
  assert.strictEqual(kMs.length, kId.length, 'ms === id');
  assert.strictEqual(kMs.length, kEn.length, 'ms === en');
  assert.deepStrictEqual(kMs, kId, 'kunci ms dan id identik');
  assert.deepStrictEqual(kMs, kEn, 'kunci ms dan en identik');
  assert.ok(ms.rincian_tidak_untuk_porsi && id.rincian_tidak_untuk_porsi && en.rincian_tidak_untuk_porsi);
});

test('5. Nilai internal cara_stok tetap & versi cache sw.js naik ke kasirmudah-v70', () => {
  const bosHtml = read('bos.html');
  assert.ok(bosHtml.includes('id="inMenuCaraTidak" value="tidak"'), 'nilai internal tidak tetap');
  assert.ok(bosHtml.includes('id="inMenuCaraPorsi" value="porsi"'), 'nilai internal porsi tetap');
  assert.ok(bosHtml.includes('id="inMenuCaraResep" value="resep"'), 'nilai internal resep tetap');

  const sw = read('sw.js');
  assert.ok(sw.includes("const CACHE = 'kasirmudah-v70';"), 'sw.js wajib kasirmudah-v70');
});

console.log(`\nHASIL paket-f-istilah-cara-stok: ${passed}/${passed + failed} lulus`);
if (failed > 0) process.exit(1);
