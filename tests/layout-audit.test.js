import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const HTML_FILES = [
  'bos.html',
  'kasir.html',
  'pelayan.html',
  'dapur.html',
  'menu.html',
  'masuk.html',
  'perpanjang.html',
  'tambahan.html',
];

function extractIds(html) {
  const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  const withoutStyles = withoutScripts.replace(/<style[\s\S]*?<\/style>/gi, '');
  const ids = [];
  for (const m of withoutStyles.matchAll(/\sid\s*=\s*"([^"]+)"/g)) {
    ids.push(m[1]);
  }
  return ids;
}

function findDuplicates(ids) {
  const seen = new Set();
  const dups = new Set();
  for (const id of ids) {
    if (seen.has(id)) dups.add(id);
    seen.add(id);
  }
  return [...dups];
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('Tidak ada id duplikat di 8 halaman HTML utama', () => {
  for (const file of HTML_FILES) {
    const ids = extractIds(read(file));
    const dups = findDuplicates(ids);
    assert.deepEqual(dups, [], `Duplicate IDs in ${file}: ${dups.join(', ')}`);
  }
});

test('Status online/offline #statusKonek ada di semua 4 halaman POS dan tidak disembunyikan di CSS', () => {
  for (const file of ['bos.html', 'kasir.html', 'pelayan.html', 'dapur.html']) {
    const html = read(file);
    assert.ok(html.includes('id="statusKonek"'), `${file} missing #statusKonek`);
  }
  const css = read('style.css');
  assert.ok(
    !/(?:^|[}\s,])(?:\.status-strip-info\s+)?#statusKonek\s*\{[^}]*display\s*:\s*none/im.test(css),
    'style.css must not hide #statusKonek'
  );
  assert.ok(
    !/(?:^|[}\s,])\.status-strip\s*\{[^}]*display\s*:\s*none/im.test(css),
    'style.css must not hide .status-strip'
  );
});

test('ID penting bos.html tetap utuh di DOM termasuk di dalam tab/accordion tersembunyi', () => {
  const ids = new Set(extractIds(read('bos.html')));
  const required = [
    'bosDashboard',
    'bosRakit',
    'bosStok',
    'bosPengaturan',
    'bosGrow',
    'bosLog',
    'barDashboard',
    'barRakit',
    'barStok',
    'barPengaturan',
    'barLainnya',
    'barGrow',
    'barLog',
    'modalLainnyaBos',
    'filterTanggal',
    'filterDari',
    'filterSampai',
    'btnTampilkan',
    'btnRentang',
    'btnHariIni',
    'cardPanduanSetup',
    'cardEinvoicePajakBos',
    'cardGatewayBos',
    'cardSaluranBos',
    'cardLoyaltyBos',
    'qrList',
    'pinBaru',
    'hematWritesAktif',
    'untungMenuList',
    'menuSepiList',
    'absensiRiwayatList',
    'listBiayaBos',
    'myinvoisSubmissionsList',
    'rekapBulananList',
    'hasilCari',
    'orderTerbaru',
  ];
  for (const id of required) {
    assert.ok(ids.has(id), `bos.html missing #${id}`);
  }
});

test('bos.html dashboard punya 5 sub-tab tanpa nested scroll dan pengaturan punya 6 grup accordion tertutup di HP', () => {
  const bos = read('bos.html');
  const iDash = bos.indexOf('id="bosDashboard"');
  const iRakit = bos.indexOf('id="bosRakit"');
  assert.ok(iDash > -1 && iRakit > iDash, 'bosDashboard/bosRakit section markers missing');
  const dash = bos.slice(iDash, iRakit);

  assert.ok(dash.includes('<div data-dash-tab="ringkasan">'), 'ringkasan tab should be visible by default');
  for (const t of ['laporan', 'keuangan', 'staf', 'einvoice']) {
    assert.ok(
      dash.includes(`<div data-dash-tab="${t}" class="hidden">`),
      `dashboard sub-tab ${t} should start hidden`
    );
  }
  assert.ok(
    !/max-height\s*:[^"]*overflow\s*:\s*auto/i.test(dash),
    'bosDashboard should not contain nested max-height+overflow:auto scroll boxes'
  );
  assert.ok(
    dash.includes('<details class="card bos-setup-details no-print" id="cardPanduanSetup">'),
    'cardPanduanSetup should be a collapsed <details> element'
  );

  const iSet = bos.indexOf('id="bosPengaturan"');
  const iGrow = bos.indexOf('id="bosGrow"', iSet);
  const set = bos.slice(iSet, iGrow).replace(/<script[\s\S]*?<\/script>/gi, '');
  for (const g of ['toko', 'bahasa', 'pajak', 'bayar', 'saluran', 'sistem']) {
    assert.ok(set.includes(`data-sg="${g}"`), `missing settings group ${g}`);
  }
  assert.ok(set.includes('class="bos-settings-group is-active-desk" data-sg="toko"'), 'toko should be active on desktop');
  assert.ok(!/class="bos-settings-group[^"]*\bis-open\b/.test(set), 'no settings accordion should start open on mobile');

  const bosJs = read('bos.js');
  const bosEinvoiceJs = read('bos-einvoice.js');
  assert.ok(
    !/max-height\s*:\s*200px\s*;\s*overflow\s*:\s*auto/i.test(bosJs) &&
    !/max-height\s*:\s*200px\s*;\s*overflow\s*:\s*auto/i.test(bosEinvoiceJs),
    'bos.js / bos-einvoice.js should not have nested 200px scroll boxes in e-Invoice list'
  );
});

test('Token warna tombol semantik di style.css lengkap dan berbeda', () => {
  const css = read('style.css');
  const getVar = (name) => {
    const m = css.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{3,8})`));
    assert.ok(m, `Missing CSS variable ${name}`);
    return m[1].toLowerCase();
  };
  const primary = getVar('--primary');
  const green = getVar('--btn-green');
  const amber = getVar('--btn-amber');
  const danger = getVar('--danger');
  assert.equal(new Set([primary, green, amber, danger]).size, 4, 'Semantic button colors must all be distinct');
  assert.ok(css.includes('.btn-green'), 'Missing .btn-green rule');
  assert.ok(css.includes('.btn-orange'), 'Missing .btn-orange rule');
});

test('Aturan layout CSS utama: kasir 2 kolom di 1366px, sticky sidebar, billing 2 kolom, masuk 2x2', () => {
  const css = read('style.css');
  assert.ok(css.includes('max-width:1179px'), 'Kasir breakpoint should be max-width:1179px');
  assert.ok(!css.includes('max-width:1360px'), 'Old 1360px kasir breakpoint should be removed');
  assert.ok(css.includes('max-height:calc(100vh - 86px)'), 'Sticky sidebar max-height missing');
  assert.ok(css.includes('.billing-grid'), 'Shared .billing-grid CSS missing');
  assert.ok(css.includes('.peran-grid'), '.peran-grid CSS missing');
  assert.ok(css.includes('.kasir-mode-tabs'), '.kasir-mode-tabs CSS missing');
  assert.ok(css.includes('.sticky-pos-cta'), '.sticky-pos-cta CSS missing');
  assert.ok(css.includes('.bos-settings-layout'), '.bos-settings-layout CSS missing');
  assert.ok(read('masuk.html').includes('class="peran-grid"'), 'masuk.html should use .peran-grid');
});

test('kasir.html dan kasir.js memakai sticky CTA dan tombol bayar hijau semantik', () => {
  const html = read('kasir.html');
  assert.ok(html.includes('kasir-page has-sticky-cta'), 'kasir body classes missing');
  for (const needle of [
    'kasir-mode-tabs',
    'id="kasirBayarControlsCard"',
    'id="kasirSheetBackdrop"',
    'id="kasirStickyCta"',
    'id="btnKasirStickyLunas"',
    'id="btnKasirStickyKirim"',
  ]) {
    assert.ok(html.includes(needle), `kasir.html missing ${needle}`);
  }
  assert.ok(/<button[^>]*btn-green[^>]*id="btnProsesSplit"|<button[^>]*id="btnProsesSplit"[^>]*btn-green/.test(html), 'btnProsesSplit must use btn-green');
  assert.ok(/<button[^>]*btn-green[^>]*id="btnKasirStickyLunas"|<button[^>]*id="btnKasirStickyLunas"[^>]*btn-green/.test(html), 'btnKasirStickyLunas must use btn-green');

  const js = read('kasir.js');
  assert.ok(/id="btnLunas_\$\{idx\}"\s+class="btn-green"/.test(js), 'btnLunas_ in kasir.js must use btn-green');
  assert.ok(js.includes('function updateKasirStickyCta'), 'updateKasirStickyCta missing in kasir.js');
});

test('pelayan.html dan dapur.js memiliki filter menu, tab HP, sticky CTA, dan tombol Masak amber', () => {
  const html = read('pelayan.html');
  for (const needle of [
    'id="cariMenuPelayan"',
    'id="katMenuPelayan"',
    'id="tabPelayanMenu"',
    'id="tabPelayanOrder"',
    'id="badgeOrderAktifPelayan"',
    'id="pelayanStickyCta"',
    'id="cardStatusOrderPelayan"',
    'pelayan-page has-sticky-cta',
  ]) {
    assert.ok(html.includes(needle), `pelayan.html missing ${needle}`);
  }
  const pelayanJs = read('pelayan.js');
  assert.ok(pelayanJs.includes('function setModePelayanMobile'), 'setModePelayanMobile missing');
  assert.ok(pelayanJs.includes('function updatePelayanStickyCta'), 'updatePelayanStickyCta missing');

  const dapurJs = read('dapur.js');
  assert.ok(
    /class="btn-orange"[^>]*mulaiMasakDapur/.test(dapurJs),
    'mulaiMasakDapur button in dapur.js must use btn-orange (amber)'
  );
});

test('menu.html punya pesanan aktif lipat, QR Bayar cepat, dan #caraAResumeWrap tetap di luar .pesanan-body', () => {
  const html = read('menu.html');
  assert.ok(html.includes('id="btnTogglePesananBox"'), 'missing #btnTogglePesananBox');
  assert.ok(html.includes('id="btnQuickQrBayar"'), 'missing #btnQuickQrBayar');
  const iBody = html.indexOf('class="pesanan-body"');
  const iResume = html.indexOf('id="caraAResumeWrap"');
  assert.ok(iBody > -1 && iResume > iBody, '#caraAResumeWrap must sit outside .pesanan-body after it');
  const between = html.slice(iBody, iResume);
  const opens = (between.match(/<div\b/gi) || []).length;
  const closes = (between.match(/<\/div>/gi) || []).length;
  assert.ok(closes >= opens, '.pesanan-body must close before #caraAResumeWrap');
});

test('perpanjang.html dan tambahan.html memakai layout 2 kolom bersama tanpa CSS duplikat', () => {
  for (const file of ['perpanjang.html', 'tambahan.html']) {
    const html = read(file);
    assert.ok(html.includes('billing-grid'), `${file} missing billing-grid`);
    assert.ok(!html.includes('.qr-pay-box'), `${file} should not duplicate .qr-pay-box inline CSS`);
  }
});

test('bos.js memiliki helper escAttr agar Gateway/MyInvois/Saluran tidak crash ReferenceError', () => {
  const bosJs = read('bos.js');
  assert.ok(/function\s+escAttr\s*\(/.test(bosJs), 'bos.js must define function escAttr()');
});

test('kasir.js menghitung ulang total sticky bar (pajak/service/diskon/redeem) saat ringkasan meja berubah', () => {
  const kasirJs = read('kasir.js');
  assert.ok(kasirJs.includes('function recalcKasirStickyTotal()'), 'recalcKasirStickyTotal missing');
  assert.ok(kasirJs.includes('recalcKasirStickyTotal()'), 'recalcKasirStickyTotal must be invoked');
  assert.ok(
    /function updateRingkasanMeja[\s\S]{0,2600}recalcKasirStickyTotal\(\)/.test(kasirJs),
    'updateRingkasanMeja must call recalcKasirStickyTotal()'
  );
});

test('style.css aman overflow HP, sticky CTA tablet 960px, z-index modal > sheet, safe-area, dan kontras WCAG AA', () => {
  const css = read('style.css');
  assert.ok(css.includes('.kasir-workspace>*{min-width:0}'), 'kasir-workspace grid children need min-width:0');
  assert.ok(css.includes('.pelayan-workspace>*{min-width:0}'), 'pelayan-workspace grid children need min-width:0');
  assert.ok(
    /\.pelayan-filter-bar\s+\.store-filters\{[^}]*max-width:100%/.test(css),
    'pelayan chip strip must constrain max-width:100%'
  );
  assert.ok(/left:236px;\s*bottom:0/.test(css), 'sticky-pos-cta must anchor left:236px bottom:0 at >=960px');
  const modalZ = Number((css.match(/\.modal\{[^}]*z-index:(\d+)/) || [])[1]);
  const sheetZ = Number((css.match(/#kasirBayarControlsCard\.is-mobile-sheet\{[^}]*z-index:(\d+)/) || [])[1]);
  const backdropZ = Number((css.match(/\.kasir-sheet-backdrop\{[^}]*z-index:(\d+)/) || [])[1]);
  assert.ok(modalZ > sheetZ && sheetZ > backdropZ, `expected modal(${modalZ}) > sheet(${sheetZ}) > backdrop(${backdropZ})`);
  assert.ok(css.includes('--btn-amber:#b45309'), 'amber button should use WCAG AA #b45309 for white text');
  assert.ok(css.includes('--muted:#475569'), 'muted text should use WCAG AA #475569');
  assert.ok(/\.pos-bottom-bar\{[^}]*env\(safe-area-inset-bottom/.test(css), 'pos-bottom-bar needs safe-area-inset-bottom');
  assert.ok(/\.sticky-pos-cta\{[^}]*env\(safe-area-inset-bottom/.test(css), 'sticky-pos-cta needs safe-area-inset-bottom');
});

test('Semua 8 halaman utama memakai viewport-fit=cover dan tombol Bayar online menu.html berwarna hijau', () => {
  for (const file of HTML_FILES) {
    assert.ok(read(file).includes('viewport-fit=cover'), `${file} missing viewport-fit=cover`);
  }
  const menu = read('menu.html');
  assert.ok(/class="btn-green"[^>]*id="btnLanjutBayarCaraA"/.test(menu), 'btnLanjutBayarCaraA should be btn-green');
  assert.ok(/id="dynPayCheckoutBtn"[^>]*class="btn-green"/.test(menu), 'dynPayCheckoutBtn should be btn-green');
});

test('Kasir #16 mode ringkas meja, detail drawer/sheet, preservasi fokus polling, dan Shift di atas', () => {
  const html = read('kasir.html');
  for (const needle of [
    'id="btnMenuKasirTop"',
    'id="kasirSideTabs"',
    'id="kasirDetailBackdrop"',
    'id="modalMenuKasir"',
    'data-ks-panel="kasir"',
    'data-ks-panel="qr"',
    'data-ks-panel="loyalty"',
    'data-ks-panel="einvoice"',
    'data-ks-panel="jadwal"',
  ]) {
    assert.ok(html.includes(needle), `kasir.html missing ${needle}`);
  }
  const iModal = html.indexOf('id="modalMenuKasir"');
  const iShift = html.indexOf('id="txtShiftKasir"');
  const iLang = html.indexOf('id="pilihBahasaKasir"');
  assert.ok(iModal > -1 && iShift > iModal && iLang > iModal, 'Shift and Bahasa controls must live inside #modalMenuKasir');

  const js = read('kasir.js');
  for (const needle of [
    'function bukaDetailMejaKasir',
    'function tutupDetailMejaKasir',
    'function pilihTabSidebarKasir',
    'function bukaMenuKasir',
    'function tutupMenuKasir',
    'meja-compact-head',
    'meja-detail-body',
    'mejaCompactTotal_',
    'mejaCompactStatus_',
    '_kasirStickyMejaNames.indexOf(meja)',
  ]) {
    assert.ok(js.includes(needle), `kasir.js missing ${needle}`);
  }
  assert.ok(/meja-kasir\.is-detail-open/.test(js), 'kasir.js must mark active table with is-detail-open');
});

test('Urutan z-index Kasir #16 lengkap: modal > payment sheet > detail sheet > backdrop', () => {
  const css = read('style.css');
  const modalZ = Number((css.match(/\.modal\{[^}]*z-index:(\d+)/) || [])[1]);
  const sheetZ = Number((css.match(/#kasirBayarControlsCard\.is-mobile-sheet\{[^}]*z-index:(\d+)/) || [])[1]);
  const sheetBdZ = Number((css.match(/\.kasir-sheet-backdrop\{[^}]*z-index:(\d+)/) || [])[1]);
  const detailZ = Number((css.match(/\.meja-kasir\.is-detail-open>\.meja-detail-body\{[^}]*z-index:(\d+)/) || [])[1]);
  const detailBdZ = Number((css.match(/\.kasir-detail-backdrop\{[^}]*z-index:(\d+)/) || [])[1]);
  assert.ok(
    modalZ > sheetZ && sheetZ > sheetBdZ && sheetBdZ > detailZ && detailZ > detailBdZ,
    `expected modal(${modalZ}) > sheet(${sheetZ}) > sheetBd(${sheetBdZ}) > detail(${detailZ}) > detailBd(${detailBdZ})`
  );
  assert.ok(css.includes('.status-strip:has(#statusKonek button)'), 'mobile status-strip must wrap when retry button renders');
});

test('Pelayan desktop mini-tabs, grid 2 kolom HP + badge keranjang, dan Dapur empty state', () => {
  const pelayanHtml = read('pelayan.html');
  for (const needle of [
    'id="pelayanSideTabs"',
    'id="badgeOrderSidePelayan"',
    'data-ps-panel="cart"',
    'data-ps-panel="order"',
    'data-ps-panel="lang"',
    'pelayan-d-hidden',
  ]) {
    assert.ok(pelayanHtml.includes(needle), `pelayan.html missing ${needle}`);
  }
  const pelayanJs = read('pelayan.js');
  for (const needle of [
    'function pilihTabSidebarPelayan',
    'function updatePelayanMenuCartBadges',
    'data-menu-qty-id',
    'menu-cart-qty',
  ]) {
    assert.ok(pelayanJs.includes(needle), `pelayan.js missing ${needle}`);
  }
  const css = read('style.css');
  assert.ok(/max-width:719px[\s\S]*?\.pelayan-menu-grid\{[^}]*repeat\(2,minmax\(0,1fr\)\)/.test(css), 'pelayan menu grid must be 2 columns on HP');
  assert.ok(css.includes('.kds-empty-box'), 'style.css missing .kds-empty-box');

  const dapurJs = read('dapur.js');
  assert.ok(dapurJs.includes('function buildDapurEmptyStationHtml'), 'dapur.js missing buildDapurEmptyStationHtml');
  assert.ok(dapurJs.includes('kds-empty-box'), 'dapur.js should render .kds-empty-box when no station exists/selected');
});

console.log(`ALL ${passed}/${passed} layout-audit tests passed`);

