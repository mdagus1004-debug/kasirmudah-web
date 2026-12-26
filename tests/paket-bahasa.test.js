import assert from 'node:assert/strict';
import fs from 'node:fs';

function loadDict(file, code) {
  const src = fs.readFileSync(file, 'utf8');
  const window = { KAMUS_KASIRMUDAH: {} };
  new Function('window', src)(window);
  return window.KAMUS_KASIRMUDAH[code];
}

const id = loadDict('lang-id.js', 'id');
const ms = loadDict('lang-ms.js', 'ms');
const en = loadDict('lang-en.js', 'en');

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

function findForbidden(dict, words) {
  const hits = [];
  for (const [k, v] of Object.entries(dict)) {
    const s = String(v || '');
    for (const w of words) {
      const re = new RegExp(`(?<![a-zA-Z0-9])${w}(?![a-zA-Z0-9])`, 'i');
      if (re.test(s)) hits.push(`${k} (${w}): ${s}`);
    }
  }
  return hits;
}

test('1. Paritas jumlah kunci tiga kamus tetap 2156 dan istilah terkunci tetap utuh', () => {
  const idKeys = Object.keys(id).sort();
  const msKeys = Object.keys(ms).sort();
  const enKeys = Object.keys(en).sort();
  assert.equal(idKeys.length, 2156);
  assert.equal(msKeys.length, 2156);
  assert.equal(enKeys.length, 2156);
  assert.deepEqual(idKeys, msKeys);
  assert.deepEqual(idKeys, enKeys);

  assert.equal(id.kira_porsi, 'Hitung porsi');
  assert.equal(id.cara_stok_resep, 'Hitung bahan');
  assert.equal(id.cara_stok_tidak, 'Tidak dihitung');
  assert.equal(ms.kira_porsi, 'Kira hidangan');
  assert.equal(ms.cara_stok_resep, 'Kira bahan');
  assert.equal(ms.cara_stok_tidak, 'Tidak dikira');
  assert.equal(en.kira_porsi, 'Count servings');
  assert.equal(en.cara_stok_resep, 'Count ingredients');
  assert.equal(en.cara_stok_tidak, 'Not counted');
});

test('2. Kamus MY bebas kata Indonesia/asing terlarang dan (Supplier)', () => {
  const forbidden = ['rincian', 'saran', 'satuan', 'struk', 'kasir', 'paket', 'grafik', 'order', 'supplier', 'hapus', 'perpanjang', 'memperpanjang', 'riwayat', 'dulu', 'cocok', 'penjualan', 'kurir', 'fitur', 'kelola', 'jatuh tempo', 'beda', 'dipakai', 'dinamis', 'minus', 'bakul', 'kakitangan', 'sejarah', 'ditandai'];
  const hits = findForbidden(ms, forbidden);
  assert.deepEqual(hits, [], `Kata terlarang ditemukan di MY:\n${hits.join('\n')}`);
  assert.equal(ms.sup_judul, 'Pembekal');
  assert.equal(ms.export_csv_harian, 'Eksport CSV Tarikh');
  assert.equal(ms.export_csv_rentang, 'Eksport CSV Julat');
  assert.equal(ms.export_csv_bulanan, 'Eksport CSV Bulanan');
  assert.ok(!/\bmemuat\b/i.test(JSON.stringify(Object.values(ms))), 'MY tidak boleh mengandung memuat (gunakan memuatkan)');
});

test('3. Kamus ID bebas kata Melayu/tidak baku terlarang dan mempertahankan hutang serta kata terkunci', () => {
  const forbidden = ['resit', 'komisen', 'diskaun', 'minit', 'supplier', 'order', 'omset', 'bikin', 'dobel', 'nampak', 'pakem', 'semak', 'hidangan', 'fizikal', 'pengesahan', 'sambungan', 'semakan', 'diluluskan', 'rujukan', 'saya buat', 'terbuat'];
  const hits = findForbidden(id, forbidden);
  assert.deepEqual(hits, [], `Kata terlarang ditemukan di ID:\n${hits.join('\n')}`);
  assert.equal(id.sup_judul, 'Pemasok');
  assert.equal(id.htg_judul, 'Hutang Pemasok');
  assert.equal(id.semak_pagi, 'Periksa pagi');
  assert.equal(id.pengesahan_stok, 'Konfirmasi hitung fisik');
  assert.equal(id.export_csv_harian, 'Ekspor CSV Tanggal');
  assert.ok(Object.values(id).some((v) => /\bhutang\b/i.test(v)), 'hutang tetap dipertahankan di ID');
  assert.ok(Object.values(id).some((v) => /\bdulu\b/i.test(v)), 'dulu tetap dipertahankan di ID');
  assert.ok(Object.values(id).some((v) => /\bcek\b/i.test(v)), 'cek tetap dipertahankan di ID');
});

test('4. Kamus EN memakai ejaan UK (catalogue, licence kata benda, summarise, unrecognised, litre)', () => {
  const catalogHits = [];
  const licenseNounHits = [];
  const usOtherHits = [];
  const enForbidden = ['recap', 'store'];
  for (const [k, v] of Object.entries(en)) {
    const s = String(v || '');
    if (/\bcatalog\b/i.test(s)) catalogHits.push(`${k}: ${s}`);
    if (/\blicense\b/i.test(s)) licenseNounHits.push(`${k}: ${s}`);
    if (/\b(summarize|summarized|unrecognized|liter)\b/i.test(s)) usOtherHits.push(`${k}: ${s}`);
  }
  const enWordHits = findForbidden(en, enForbidden);
  assert.deepEqual(catalogHits, [], `EN masih ada catalog tanpa ue:\n${catalogHits.join('\n')}`);
  assert.deepEqual(licenseNounHits, [], `EN masih ada license kata benda:\n${licenseNounHits.join('\n')}`);
  assert.deepEqual(usOtherHits, [], `EN masih ada ejaan US:\n${usOtherHits.join('\n')}`);
  assert.deepEqual(enWordHits, [], `EN masih ada kata terlarang (recap/store):\n${enWordHits.join('\n')}`);
  assert.equal(en.verifikasi_masuk, 'Verify & Log In');
  assert.equal(en.bos_pin_reset_ok, 'New PIN saved. Please log in with the new PIN.');
  assert.equal(en.masuk_kasir, 'Cashier Login');
});

test('5. Fallback HTML/JS bersih dari istilah campur negara dan cache sw.js kasirmudah-v71', () => {
  const kasirHtml = fs.readFileSync('kasir.html', 'utf8');
  const bosHtml = fs.readFileSync('bos.html', 'utf8');
  const perpanjangHtml = fs.readFileSync('perpanjang.html', 'utf8');
  const bayarJs = fs.readFileSync('bayar-lisensi.js', 'utf8');
  const swJs = fs.readFileSync('sw.js', 'utf8');

  assert.ok(!kasirHtml.includes('>Diskaun (opsional)<'));
  assert.ok(!kasirHtml.includes('>No. Order Saluran<'));
  assert.ok(!bosHtml.includes('>Hutang Supplier<'));
  assert.ok(!bosHtml.includes('>Tambah Supplier<'));
  assert.ok(!bosHtml.includes('>Semak pagi<'));
  assert.ok(!bosHtml.includes('>Semak Pagi<'));
  assert.ok(!bosHtml.includes('komisen &amp; uang bersih'));
  assert.ok(!bosHtml.includes('tanpa sambungan API'));
  assert.ok(!bosHtml.includes('>Bikin Meja 1-5<'));
  assert.ok(!bosHtml.includes('>Export CSV Tanggal<'));
  assert.ok(!perpanjangHtml.includes('Screenshot resit'));
  assert.ok(!perpanjangHtml.includes('sebelum sahkan:'));
  assert.ok(!bayarJs.includes('screenshot resit'));
  assert.ok(!bayarJs.includes('sedang disemak'));
  assert.ok(!bayarJs.includes('1 minit'));
  assert.ok(!bayarJs.includes('Sambungan bermasalah'));
  assert.ok(swJs.includes("const CACHE = 'kasirmudah-v71';"));
});

test('6. Setiap kunci yang dipanggil T/TT/TB/TK di kode ada di ketiga kamus (kecuali prefix dinamis)', () => {
  const rootFiles = fs.readdirSync('.').filter((f) => /\.(js|html)$/.test(f) && !/^lang-(id|ms|en)\.js$/.test(f) && f !== 'server.js' && f !== 'admin_perpanjang.html');
  const dynamicPrefixes = ['hari_', 'einv_myinvois_st_', 'satuan_'];
  const missing = [];
  const seen = new Set();
  const re = /(?<![A-Za-z0-9_$])(?:T|TT|TB|TK)\(\s*(['"])([a-z][a-z0-9_]*)\1/g;
  for (const f of rootFiles) {
    const src = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = re.exec(src)) !== null) {
      const k = m[2];
      if (dynamicPrefixes.some((p) => k.startsWith(p))) continue;
      const tag = `${f}:${k}`;
      if (seen.has(tag)) continue;
      seen.add(tag);
      if (!(k in id) || !(k in ms) || !(k in en)) {
        missing.push(`${f}: ${k} (id=${k in id}, ms=${k in ms}, en=${k in en})`);
      }
    }
  }
  assert.deepEqual(missing, [], `Kunci hilang dari kamus:\n${missing.join('\n')}`);
});

test('7. Placeholder {nama} di semua kunci sama persis di tiga kamus', () => {
  const phs = (s) => (String(s || '').match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(',');
  const diffs = [];
  for (const k of Object.keys(id)) {
    const a = phs(id[k]);
    const b = phs(ms[k]);
    const c = phs(en[k]);
    if (a !== b || a !== c) diffs.push(`${k}: id=[${a}] ms=[${b}] en=[${c}]`);
  }
  assert.deepEqual(diffs, [], `Placeholder berbeda:\n${diffs.join('\n')}`);
});

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`  PASS: ${t.name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${t.name}\n    ${err.message}`);
  }
}
console.log(`PAKET-BAHASA: ${tests.length - failed} PASS, ${failed} FAIL`);
if (failed) process.exit(1);
