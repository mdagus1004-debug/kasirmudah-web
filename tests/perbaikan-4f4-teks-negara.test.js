import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeEl(id, extra = {}) {
  return {
    id,
    value: '',
    textContent: '',
    innerText: '',
    innerHTML: '',
    placeholder: '',
    style: { display: '' },
    dataset: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c);
          else this._set.add(c);
        } else if (force) this._set.add(c);
        else this._set.delete(c);
      },
      contains(c) { return this._set.has(c); },
    },
    getAttribute(k) { return this.dataset[k] || ''; },
    setAttribute(k, v) { this.dataset[k] = String(v); },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    ...extra,
  };
}

function loadBahasaFull(storageInit = {}) {
  const store = new Map(Object.entries(storageInit));
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
  };
  const elements = new Map();
  const doc = {
    documentElement: { lang: 'ms' },
    title: '',
    addEventListener() {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getElementById(id) { return elements.get(id) || null; },
  };
  const ctx = {
    window: null,
    document: doc,
    localStorage,
    console,
    Intl,
    Math,
    Number,
    String,
    Object,
    Array,
    RegExp,
    JSON,
    Promise,
    Date,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    location: { reload() {}, search: '', pathname: '/' },
    fetch: async () => ({ ok: false, json: async () => ({}) }),
  };
  ctx.window = ctx;
  vm.runInNewContext(read('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });
  for (const f of ['lang-ms.js', 'lang-id.js', 'lang-en.js']) {
    vm.runInNewContext(read(f), ctx, { filename: f });
  }
  return { ctx, store, elements };
}

function extractInlineScriptFunc(html, fnName) {
  const idx = html.indexOf(`function ${fnName}(`);
  assert.ok(idx >= 0, `Fungsi ${fnName} tidak ditemukan`);
  let depth = 0;
  let started = false;
  for (let i = idx; i < html.length; i++) {
    if (html[i] === '{') { depth++; started = true; }
    else if (html[i] === '}') {
      depth--;
      if (started && depth === 0) return html.slice(idx, i + 1);
    }
  }
  throw new Error(`Kurung tutup ${fnName} tidak ditemukan`);
}

function extractBalancedFunc(src, fnName) {
  const idx = src.indexOf(`function ${fnName}(`);
  assert.ok(idx >= 0, `Fungsi ${fnName} tidak ditemukan`);
  let depth = 0;
  let started = false;
  for (let i = idx; i < src.length; i++) {
    if (src[i] === '{') { depth++; started = true; }
    else if (src[i] === '}') {
      depth--;
      if (started && depth === 0) return src.slice(idx, i + 1);
    }
  }
  throw new Error(`Kurung tutup ${fnName} tidak ditemukan`);
}

test('4F4.1 — Markup awal bos/kasir/menu/pelayan netral (tanpa RM 0, RM 0.00, 0123456789, Pajak Restoran, atau nama metode/provider sebelah)', () => {
  for (const page of ['bos.html', 'kasir.html', 'menu.html', 'pelayan.html']) {
    const html = read(page);
    const bodyOnly = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    const visibleText = bodyOnly.replace(/<[^>]+>/g, ' ');
    const placeholders = [...bodyOnly.matchAll(/placeholder="([^"]*)"/gi)].map((m) => m[1]).join(' ');
    const sample = `${visibleText} ${placeholders}`;
    assert.ok(!/\bRM\s*0(?:\.00)?\b/.test(sample), `${page} tidak boleh memuat RM 0 / RM 0.00 di markup awal`);
    assert.ok(!/\b0123456789\b/.test(sample), `${page} tidak boleh memuat placeholder 0123456789 di markup awal`);
    assert.ok(!/\bRM\s*(29|59|99|25|45|75)\b/.test(sample), `${page} tidak boleh memuat harga RM paket hardcoded di markup awal`);
    assert.ok(!/\b(DuitNow|QRIS|Billplz|ToyyibPay|Midtrans|Xendit|MyInvois|Coretax|Pajak Restoran|SST|PB1)\b/.test(sample), `${page} tidak boleh memuat penanda negara hardcoded di markup awal`);
  }
});

test('4F4.2 — Kamus ms/id/en selaras jumlah kuncinya dan bebas bocoran negara pada key netral', () => {
  const { ctx } = loadBahasaFull();
  const kamus = ctx.KAMUS_KASIRMUDAH;
  const msKeys = Object.keys(kamus.ms);
  const idKeys = Object.keys(kamus.id);
  const enKeys = Object.keys(kamus.en);

  assert.equal(msKeys.length, idKeys.length, 'Jumlah kunci ms dan id harus sama');
  assert.equal(msKeys.length, enKeys.length, 'Jumlah kunci ms dan en harus sama');

  const neutralKeys = [
    'ada_sen', 'tidak_sen', 'hp_contoh_ph', 'sup_hp_ph', 'akun_nama_ph', 'einv_pembeli_hp_ph',
    'cabang_opt_starter', 'cabang_opt_business', 'cabang_opt_pro',
    'bos_pajak_persen_umum', 'gw_desc_html', 'gw_wh_url_lbl',
    'kat_hanya_business_info', 'kat_hanya_business_alert', 'kat_pro_semua_fitur',
    'kat_kuota_tanpa_batas_b', 'kat_katalog_status_pro',
    'tmb_notice_rm99', 'tmb_notice_katalog', 'tmb_katalog_hanya_rm59',
  ];
  const forbiddenInNeutral = /\b(RM\s*\d+|Rp\s*\d+|SST|Pajak Restoran|PB1|Billplz|ToyyibPay|Midtrans|Xendit|Maybank|BCA|0123456789|08123456789|\+60123456789)\b/i;

  for (const lang of ['ms', 'id', 'en']) {
    for (const k of neutralKeys) {
      const val = kamus[lang][k];
      assert.equal(typeof val, 'string', `${lang}.${k} harus ada`);
      assert.ok(!forbiddenInNeutral.test(val), `${lang}.${k} masih bocor penanda negara: "${val}"`);
    }
  }
});

test('4F4.3 — klaim_qris di menu.html menampilkan QRIS untuk ID dan DuitNow untuk MY di semua bahasa UI', () => {
  const menuHtml = read('menu.html');
  const fnSrc = extractInlineScriptFunc(menuHtml, 'terapkanDindingNegaraMenu');

  const optElCheck = menuHtml.match(/<option[^>]*id="optKlaimNonTunai"[^>]*>/);
  assert.ok(optElCheck, 'optKlaimNonTunai harus ada di menu.html');
  assert.ok(!/data-i18n="klaim_qris"/.test(optElCheck[0]), 'optKlaimNonTunai tidak boleh di-clobber data-i18n="klaim_qris"');

  for (const lang of ['ms', 'id', 'en']) {
    for (const [neg, expectedNt, forbiddenNt, expectedHp, forbiddenHp] of [
      ['ID', 'QRIS', 'DuitNow', '08123456789', '0123456789'],
      ['MY', 'DuitNow', 'QRIS', '0123456789', '08123456789'],
    ]) {
      const { ctx, elements } = loadBahasaFull({
        bahasa_hp: lang,
        km_kode_warung: 'W1',
        negara_W1: JSON.stringify({ negara: neg }),
      });
      const infoEl = makeEl('bayarInfoMenu');
      const optEl = makeEl('optKlaimNonTunai');
      const hpEl = makeEl('qrNoHp');
      elements.set('bayarInfoMenu', infoEl);
      elements.set('optKlaimNonTunai', optEl);
      elements.set('qrNoHp', hpEl);
      ctx.TT = (k, fb) => (ctx.KAMUS_KASIRMUDAH[lang] && ctx.KAMUS_KASIRMUDAH[lang][k]) || fb || k;
      vm.runInNewContext(`${fnSrc}\nterapkanDindingNegaraMenu('${neg}');`, ctx);

      assert.ok(optEl.textContent.includes(expectedNt), `${neg}/${lang}: optKlaimNonTunai harus memuat ${expectedNt}, dapat "${optEl.textContent}"`);
      assert.ok(!optEl.textContent.includes(forbiddenNt), `${neg}/${lang}: optKlaimNonTunai tidak boleh memuat ${forbiddenNt}`);
      assert.ok(infoEl.textContent.includes(expectedNt), `${neg}/${lang}: bayarInfoMenu harus memuat ${expectedNt}`);
      assert.ok(hpEl.placeholder.includes(expectedHp), `${neg}/${lang}: qrNoHp placeholder harus memuat ${expectedHp}`);
      assert.ok(!hpEl.placeholder.includes(forbiddenHp), `${neg}/${lang}: qrNoHp placeholder tidak boleh memuat ${forbiddenHp}`);
    }
  }
});

test('4F4.4 — Rumus tunggal KURS_RM_RP = 3000 di klien & server tanpa duplikasi * 3000 tersebar', async () => {
  const { ctx } = loadBahasaFull();
  assert.equal(ctx.KURS_RM_RP, 3000);
  assert.equal(ctx.hitungHargaIdrDariRm(29), 87000);
  assert.equal(ctx.hitungHargaIdrDariRm(59), 177000);
  assert.equal(ctx.hitungHargaIdrDariRm(99), 297000);
  assert.equal(ctx.hitungHargaIdrDariRm(25), 75000);
  assert.equal(ctx.hitungHargaIdrDariRm(45), 135000);
  assert.equal(ctx.hitungHargaIdrDariRm(75), 225000);

  const helpersMod = await import('../worker/helpers.mjs');
  assert.equal(helpersMod.KURS_RM_RP, 3000);
  assert.equal(helpersMod.IDR_MULTIPLIER, helpersMod.KURS_RM_RP);
  assert.equal(helpersMod.convertPriceToIdr(99), 99 * helpersMod.KURS_RM_RP);

  // Pastikan tidak ada literal "* 3000" tersebar di bos.js atau admin_perpanjang.html
  assert.ok(!/\*\s*3000\b/.test(read('bos.js')), 'bos.js tidak boleh punya hardcoded * 3000');
  assert.ok(!/\*\s*3000\b/.test(read('admin_perpanjang.html')), 'admin_perpanjang.html tidak boleh punya hardcoded * 3000');
  assert.ok(!/\*\s*3000\b/.test(read('bayar-lisensi.js')), 'bayar-lisensi.js tidak boleh punya hardcoded * 3000');
});

test('4F4.5 — Harga admin pada warung ID selalu sama dengan harga MY * 3000 (helper, tierLabel, bos cabang, grow, perpanjang, tambahan)', () => {
  const idEnv = loadBahasaFull({ km_kode_warung: 'KM-ID1', 'negara_KM-ID1': JSON.stringify({ negara: 'ID' }) });
  const myEnv = loadBahasaFull({ km_kode_warung: 'KM-MY1', 'negara_KM-MY1': JSON.stringify({ negara: 'MY' }) });

  for (const [rm, rpStr, rmStr] of [
    [29, 'Rp 87.000', 'RM 29'],
    [59, 'Rp 177.000', 'RM 59'],
    [99, 'Rp 297.000', 'RM 99'],
    [25, 'Rp 75.000', 'RM 25'],
    [45, 'Rp 135.000', 'RM 45'],
    [75, 'Rp 225.000', 'RM 75'],
    [290, 'Rp 870.000', 'RM 290'],
    [590, 'Rp 1.770.000', 'RM 590'],
    [990, 'Rp 2.970.000', 'RM 990'],
  ]) {
    assert.equal(idEnv.ctx.formatHargaAdmin(rm, 'ID'), rpStr);
    assert.equal(myEnv.ctx.formatHargaAdmin(rm, 'MY'), rmStr);
  }

  // license.js tierLabel
  vm.runInNewContext(read('license.js'), idEnv.ctx, { filename: 'license.js' });
  vm.runInNewContext(read('license.js'), myEnv.ctx, { filename: 'license.js' });
  assert.equal(idEnv.ctx.tierLabel('RM 29'), 'Starter (Rp 87.000)');
  assert.equal(idEnv.ctx.tierLabel('RM 59'), 'Business (Rp 177.000)');
  assert.equal(idEnv.ctx.tierLabel('RM 99'), 'Pro (Rp 297.000)');
  assert.equal(myEnv.ctx.tierLabel('RM 29'), 'Starter (RM 29)');
  assert.equal(myEnv.ctx.tierLabel('RM 59'), 'Business (RM 59)');
  assert.equal(myEnv.ctx.tierLabel('RM 99'), 'Pro (RM 99)');

  // bos.js renderCabangTierOptionsBos + tzLabelShort
  const bosJs = read('bos.js');
  const cabangFn = extractBalancedFunc(bosJs, 'renderCabangTierOptionsBos');
  const tzFn = extractBalancedFunc(bosJs, 'tzLabelShort');
  for (const [env, neg, mustHave, mustNotHave] of [
    [idEnv, 'ID', ['Rp 87.000', 'Rp 75.000', 'Rp 177.000', 'Rp 135.000', 'Rp 297.000', 'Rp 225.000'], ['RM 29', 'RM 59', 'RM 99', 'RM 25', 'RM 45', 'RM 75']],
    [myEnv, 'MY', ['RM 29', 'RM 25', 'RM 59', 'RM 45', 'RM 99', 'RM 75'], ['Rp 87.000', 'Rp 177.000', 'Rp 297.000']],
  ]) {
    const sel = makeEl('inCabangTier');
    env.elements.set('inCabangTier', sel);
    env.ctx.KODE = neg === 'ID' ? 'KM-ID1' : 'KM-MY1';
    env.ctx.TT = (k, fb) => fb || k;
    env.ctx.esc = (s) => String(s);
    env.ctx.escAttr = (s) => String(s);
    vm.runInNewContext(`${cabangFn}\n${tzFn}\nrenderCabangTierOptionsBos('${neg}');`, env.ctx);
    const visibleOpts = sel.innerHTML.replace(/<[^>]+>/g, ' ');
    for (const ok of mustHave) assert.ok(visibleOpts.includes(ok), `${neg} inCabangTier harus memuat ${ok}`);
    for (const bad of mustNotHave) assert.ok(!visibleOpts.includes(bad), `${neg} inCabangTier tidak boleh memuat ${bad}`);
  }
  assert.equal(idEnv.ctx.tzLabelShort('Asia/Jakarta'), 'WIB');
  assert.equal(idEnv.ctx.tzLabelShort('Asia/Makassar'), 'WITA');
  assert.equal(idEnv.ctx.tzLabelShort('Asia/Jayapura'), 'WIT');
  assert.equal(idEnv.ctx.tzLabelShort('Asia/Kuala_Lumpur'), 'MYT');
  assert.equal(idEnv.ctx.tzLabelShort('Unknown/Zone'), 'Unknown/Zone');

  // perpanjang.html formatPaketDisplayCabang
  const prpHtml = read('perpanjang.html');
  const prpFn = extractInlineScriptFunc(prpHtml, 'formatPaketDisplayCabang');
  idEnv.ctx.CURRENCY = 'IDR';
  idEnv.ctx.formatHargaDisplay = (rm) => idEnv.ctx.formatHargaAdmin(rm, 'ID');
  vm.runInNewContext(prpFn, idEnv.ctx);
  assert.ok(idEnv.ctx.formatPaketDisplayCabang('RM 99 Bulanan', false).includes('Rp 297.000'));
  assert.ok(idEnv.ctx.formatPaketDisplayCabang('Cabang RM 99 (Bulanan)', true).includes('Rp 225.000'));
  assert.ok(!idEnv.ctx.formatPaketDisplayCabang('RM 99 Bulanan', false).includes('RM'));

  // tambahan.html notices
  const tmbHtml = read('tambahan.html');
  const tmbFn = extractInlineScriptFunc(tmbHtml, 'terapkanAturanTierTambahan');
  const tmbLblFn = extractInlineScriptFunc(tmbHtml, '_labelTierTanpaBocoran');
  const katNotice = makeEl('katalogNotice');
  const rm99Notice = makeEl('rm99Notice');
  const tierInfoBox = makeEl('tierInfoBox');
  idEnv.elements.set('katalogNotice', katNotice);
  idEnv.elements.set('rm99Notice', rm99Notice);
  idEnv.elements.set('tierInfoBox', tierInfoBox);
  idEnv.ctx.TT = (k, fb) => (idEnv.ctx.KAMUS_KASIRMUDAH.id && idEnv.ctx.KAMUS_KASIRMUDAH.id[k]) || fb || k;
  vm.runInNewContext(`${tmbLblFn}\n${tmbFn}\nvar TIER_AKTIF='RM 99', PERIODE_AKTIF='bulanan', KATALOG_AKTIF_LOKAL=true, GROW_AKTIF_LOKAL=true;\nterapkanAturanTierTambahan('RM 99', 'bulanan', { katalog_aktif: true, grow_aktif: true });`, idEnv.ctx);
  assert.ok(rm99Notice.textContent.includes('Rp 297.000'), `rm99Notice ID harus memuat Rp 297.000, dapat "${rm99Notice.textContent}"`);
  assert.ok(!rm99Notice.textContent.includes('RM 99'), 'rm99Notice ID tidak boleh memuat RM 99');
  assert.ok(katNotice.textContent.includes('Rp 177.000'), `katalogNotice ID harus memuat Rp 177.000, dapat "${katNotice.textContent}"`);
  assert.ok(!katNotice.textContent.includes('RM 59'), 'katalogNotice ID tidak boleh memuat RM 59');
  assert.ok(tierInfoBox.textContent.includes('Rp 297.000'), `tierInfoBox ID harus memuat Rp 297.000, dapat "${tierInfoBox.textContent}"`);
});

test('4F4.6 — Render kasir placeholders dan bos/kasir/menu tanpa kebocoran penanda negara sebelah', () => {
  const kasirJs = read('kasir.js');
  const kasirFn = extractBalancedFunc(kasirJs, '_terapkanLabelPajakPembeliKasir');

  for (const [neg, expTax, badTax, expHp, badHp] of [
    ['ID', 'NPWP', 'TIN', '08123456789', '0123456789'],
    ['MY', 'TIN', 'NPWP', '0123456789', '08123456789'],
  ]) {
    const { ctx, elements } = loadBahasaFull({
      km_kode_warung: 'K1',
      negara_K1: JSON.stringify({ negara: neg }),
    });
    const taxEl = makeEl('kasirEinvoiceTaxId');
    const loyHp = makeEl('kasirLoyaltyPhone');
    const einvHp = makeEl('kasirEinvoiceHp');
    elements.set('kasirEinvoiceTaxId', taxEl);
    elements.set('kasirLoyaltyPhone', loyHp);
    elements.set('kasirEinvoiceHp', einvHp);
    ctx.KODE = 'K1';
    ctx._einvoiceConfigKasir = { negara: neg };
    ctx.TT = (k, fb) => (ctx.KAMUS_KASIRMUDAH.id && ctx.KAMUS_KASIRMUDAH.id[k]) || fb || k;
    vm.runInNewContext(`${kasirFn}\n_terapkanLabelPajakPembeliKasir();`, ctx);

    assert.ok(taxEl.placeholder.includes(expTax), `${neg}: taxId placeholder harus memuat ${expTax}`);
    assert.ok(!taxEl.placeholder.includes(badTax), `${neg}: taxId placeholder tidak boleh memuat ${badTax}`);
    assert.ok(loyHp.placeholder.includes(expHp), `${neg}: loyalty phone placeholder harus memuat ${expHp}`);
    assert.ok(!loyHp.placeholder.includes(badHp), `${neg}: loyalty phone placeholder tidak boleh memuat ${badHp}`);
    assert.ok(einvHp.placeholder.includes(expHp), `${neg}: einvoice hp placeholder harus memuat ${expHp}`);
    assert.ok(!einvHp.placeholder.includes(badHp), `${neg}: einvoice hp placeholder tidak boleh memuat ${badHp}`);
  }
});
