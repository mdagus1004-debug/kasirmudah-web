import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {
  SATUAN_BAHAN_LIST,
  SATUAN_INFO,
  normalisasiSatuan,
  keBasisSatuan,
  dariBasisSatuan,
  konversiSatuan,
  hitungModalDariRincian,
} from '../worker/stok.mjs';

const ROOT = process.cwd();

function loadFrontendCtx() {
  const ctx = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    BigInt,
    Infinity,
    NaN,
    isFinite,
    isNaN,
    parseInt,
    parseFloat,
    window: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    TT: (k, d) => {
      if (k === 'satuan_L') return 'L';
      if (k.startsWith('satuan_')) return k.slice('satuan_'.length);
      return d || k;
    },
    FM: (n) => 'Rp' + Number(n),
    esc: (s) => String(s ?? ''),
    escAttr: (s) => String(s ?? ''),
    formatAngkaStok: (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? String(Math.round(n * 1e6) / 1e6) : '0';
    },
    toAngka: (v) => Number(v) || 0,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const bosSrc = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  // Extract pure unit helpers from bos.js
  const m1 = bosSrc.match(/function mapSatuanUiToServer[\s\S]*?function konversiSatuanClient[\s\S]*?\n\}/);
  const m2 = bosSrc.match(/const SATUAN_BAHAN_LIST = [\s\S]*?function labelSatuanLayar[\s\S]*?\n\}/);
  assert.ok(m1 && m2, 'Helper satuan bos.js wajib ditemukan');
  vm.runInContext(m2[0] + '\n' + m1[0], ctx);

  const bosStokSrc = fs.readFileSync(path.join(ROOT, 'bos-stok.js'), 'utf8');
  const m3 = bosStokSrc.match(/function getSatuanSekeluargaLayar[\s\S]*?function keBasisSatuanLayar[\s\S]*?\n\}/);
  const m4 = bosStokSrc.match(/function hitungModalPreviewLayar[\s\S]*?function hitungKalkulatorMasakBanyak[\s\S]*?\n\}/);
  assert.ok(m3 && m4, 'Helper kalkulator bos-stok.js wajib ditemukan');
  vm.runInContext(m3[0] + '\n' + m4[0], ctx);
  return ctx;
}

const ctx = loadFrontendCtx();
let passed = 0;

function run(name, fn) {
  fn();
  passed += 1;
  console.log('OK:', name);
}

run('0. Daftar satuan metrik ASEAN bersih, sinonim lama aktif, label L huruf besar', () => {
  assert.deepStrictEqual(SATUAN_BAHAN_LIST, ['kg', 'g', 'mg', 'l', 'ml', 'pcs', 'butir', 'potong', 'slice']);
  assert.deepStrictEqual(Array.from(vm.runInContext('SATUAN_BAHAN_LIST', ctx)), ['kg', 'g', 'mg', 'l', 'ml', 'pcs', 'butir', 'potong', 'slice']);
  for (const banned of ['kilo', 'gram', 'liter', 'biji', 'sendok', 'bungkus', 'oz', 'lb', 'fl oz', 'cl']) {
    assert.ok(!SATUAN_BAHAN_LIST.includes(banned), `Satuan terlarang ${banned} tidak boleh ada di daftar resmi`);
  }
  assert.strictEqual(normalisasiSatuan('kilo'), 'kg');
  assert.strictEqual(normalisasiSatuan('kilogram'), 'kg');
  assert.strictEqual(normalisasiSatuan('kgs'), 'kg');
  assert.strictEqual(normalisasiSatuan('gram'), 'g');
  assert.strictEqual(normalisasiSatuan('gr'), 'g');
  assert.strictEqual(normalisasiSatuan('grams'), 'g');
  assert.strictEqual(normalisasiSatuan('liter'), 'l');
  assert.strictEqual(normalisasiSatuan('litre'), 'l');
  assert.strictEqual(normalisasiSatuan('ltr'), 'l');
  assert.strictEqual(normalisasiSatuan('liters'), 'l');
  assert.strictEqual(normalisasiSatuan('L'), 'l');
  assert.strictEqual(normalisasiSatuan('biji'), 'butir');
  assert.strictEqual(normalisasiSatuan('bj'), 'butir');
  assert.strictEqual(normalisasiSatuan('pc'), 'pcs');
  assert.strictEqual(normalisasiSatuan('piece'), 'pcs');
  assert.strictEqual(normalisasiSatuan('pieces'), 'pcs');
  assert.strictEqual(normalisasiSatuan('ptg'), 'potong');
  assert.strictEqual(normalisasiSatuan('slice'), 'slice');
  assert.strictEqual(ctx.labelSatuanLayar('l'), 'L');
  assert.strictEqual(ctx.labelSatuanLayar('liter'), 'L');
  assert.strictEqual(SATUAN_INFO.kg.basis, 'mg');
  assert.strictEqual(SATUAN_INFO.kg.faktor, 1000000);
  assert.strictEqual(SATUAN_INFO.g.faktor, 1000);
  assert.strictEqual(SATUAN_INFO.mg.faktor, 1);

  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const dlMatch = bosHtml.match(/<datalist id="resepSatuanSuggest">([\s\S]*?)<\/datalist>/);
  assert.ok(dlMatch);
  const dlValues = Array.from(dlMatch[1].matchAll(/value="([^"]+)"/g)).map((m) => m[1]);
  assert.deepStrictEqual(dlValues, ['kg', 'g', 'mg', 'L', 'ml', 'pcs', 'butir', 'potong', 'slice']);
  assert.ok(bosHtml.includes('id="inKalkMasakPorsi"'));
  assert.ok(bosHtml.includes('Mau masak berapa porsi?'));
});

run('1. Nasi Ayam 1 porsi = modal 8200; kalkulator 10 porsi = 1000 g, 1500 g, 2000 ml, modal 82000', () => {
  const bahanList = [
    { id: 'b_beras', nama: 'Beras', satuan: 'kg', stok: 5, harga_beli: 20000 },
    { id: 'b_ayam', nama: 'Ayam', satuan: 'kg', stok: 3, harga_beli: 40000 },
    { id: 'b_air', nama: 'Air', satuan: 'l', stok: 10, harga_beli: 1000 },
  ];
  const bahanMap = new Map(bahanList.map((b) => [b.id, b]));
  const rincian = [
    { bahan_id: 'b_beras', qty: 100, satuan: 'g' },
    { bahan_id: 'b_ayam', qty: 150, satuan: 'g' },
    { bahan_id: 'b_air', qty: 200, satuan: 'ml' },
  ];
  const modalBackend = hitungModalDariRincian(rincian, bahanMap);
  assert.strictEqual(modalBackend.lengkap, true);
  assert.strictEqual(modalBackend.modal, 8200);

  const kalk = ctx.hitungKalkulatorMasakBanyak(rincian, bahanList, 10);
  assert.strictEqual(kalk.jumlah_porsi, 10);
  assert.strictEqual(kalk.modal_per_porsi, 8200);
  assert.strictEqual(kalk.total_modal, 82000);
  assert.strictEqual(kalk.items[0].total_qty, 1000);
  assert.strictEqual(kalk.items[0].satuan_label, 'g');
  assert.strictEqual(kalk.items[1].total_qty, 1500);
  assert.strictEqual(kalk.items[1].satuan_label, 'g');
  assert.strictEqual(kalk.items[2].total_qty, 2000);
  assert.strictEqual(kalk.items[2].satuan_label, 'ml');
});

run('2. Bahan 5 kg beras, dipakai 100 g x 10 porsi -> sisa tepat 4 kg', () => {
  const stokAwalBasis = keBasisSatuan(5, 'kg');
  const perPorsiBasis = keBasisSatuan(100, 'g');
  const totalPakaiBasis = perPorsiBasis * 10n;
  const sisaBasis = stokAwalBasis - totalPakaiBasis;
  const terpakaiKg = dariBasisSatuan(totalPakaiBasis, 'kg');
  const sisaKg = dariBasisSatuan(sisaBasis, 'kg');
  assert.strictEqual(terpakaiKg, 1);
  assert.strictEqual(sisaKg, 4);
  assert.strictEqual(ctx.konversiSatuanClient(1000, 'g', 'kg'), 1);
  console.log(`   -> basis awal=${stokAwalBasis} (5 kg), pakai=${totalPakaiBasis} (${terpakaiKg} kg), sisa=${sisaBasis} (${sisaKg} kg)`);
});

run('3. Bumbu 500 mg garam, bahan pakai g -> auto convert tepat 0.5 g tanpa error pecahan', () => {
  assert.strictEqual(konversiSatuan(500, 'mg', 'g'), 0.5);
  assert.strictEqual(konversiSatuan(500, 'mg', 'kg'), 0.0005);
  assert.strictEqual(ctx.konversiSatuanClient(500, 'mg', 'g'), 0.5);
  assert.strictEqual(ctx.konversiSatuanClient(500, 'mg', 'kg'), 0.0005);

  const garam = { id: 'b_garam', nama: 'Garam', satuan: 'g', stok: 10, harga_beli: 10000 };
  const bahanMap = new Map([[garam.id, garam]]);
  const resep = [{ bahan_id: 'b_garam', qty: 500, satuan: 'mg' }];
  const modalGaram = hitungModalDariRincian(resep, bahanMap);
  assert.strictEqual(modalGaram.modal, 5000);

  const sisa1 = dariBasisSatuan(keBasisSatuan(10, 'g') - keBasisSatuan(500, 'mg'), 'g');
  const sisa3 = dariBasisSatuan(keBasisSatuan(10, 'g') - keBasisSatuan(500, 'mg') * 3n, 'g');
  assert.strictEqual(sisa1, 9.5);
  assert.strictEqual(sisa3, 8.5);
  const modalPrev = ctx.hitungModalPreviewLayar(resep, [garam]);
  assert.strictEqual(modalPrev.modal, 5000);
  console.log(`   -> 500 mg = 0.5 g = 0.0005 kg, modal=${modalGaram.modal}, sisa 1x=${sisa1} g, sisa 3x=${sisa3} g`);
});

console.log(`\nSATUAN-ASEAN-KALKULATOR: ${passed}/3 (+cek daftar) LULUS`);
