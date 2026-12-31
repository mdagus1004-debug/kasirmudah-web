import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function makeFakeEl(id) {
  const classes = new Set();
  return {
    id,
    value: '',
    checked: false,
    textContent: '',
    innerText: '',
    innerHTML: '',
    placeholder: '',
    className: '',
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute() {},
    getAttribute() { return ''; },
  };
}

function extractBosFn(name) {
  const bosJs = read('bos.js');
  const markers = [`async function ${name}(`, `function ${name}(`];
  let start = -1;
  for (const m of markers) {
    start = bosJs.indexOf(m);
    if (start > -1) break;
  }
  assert.ok(start > -1, `Fungsi ${name} harus ditemukan di bos.js`);
  let braceStart = bosJs.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < bosJs.length; i++) {
    if (bosJs[i] === '{') depth++;
    else if (bosJs[i] === '}') {
      depth--;
      if (depth === 0) return bosJs.slice(start, i + 1);
    }
  }
  throw new Error(`Akhir fungsi ${name} tidak ditemukan`);
}

function createBosStokEnv(negara) {
  const store = {
    km_kode_warung: 'KM-' + negara,
    ['negara_KM-' + negara]: JSON.stringify({ negara }),
  };
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const calls = [];
  const feedbacks = [];
  let promptReply = null;
  const win = {};
  const ctx = {
    console,
    Intl,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    Error,
    Set,
    Map,
    BigInt,
    Promise,
    isFinite,
    isNaN,
    parseFloat,
    parseInt,
    setTimeout,
    clearTimeout,
    navigator: { onLine: true },
    prompt: () => promptReply,
    confirm: () => true,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    location: { search: '', pathname: '/bos.html', href: 'http://localhost/bos.html' },
    document: {
      documentElement: { lang: negara === 'MY' ? 'ms' : 'id' },
      getElementById: getEl,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    window: win,
  };
  Object.assign(win, ctx);
  win.window = win;
  ctx.self = win;
  vm.runInNewContext(read('bahasa-core.js'), ctx, { filename: 'bahasa-core.js' });

  ctx.KODE = 'KM-' + negara;
  ctx.TT = (_k, fb) => fb;
  ctx.esc = (s) => String(s || '');
  ctx.FM = (v) => win.formatUang(v, ctx.KODE);
  ctx.resolveActionBtn = (btn) => btn || null;
  ctx.setBtnBusy = () => {};
  ctx.tampilFeedbackBos = (type, msg) => feedbacks.push({ type, msg });
  ctx.tanganiErrorBos = (e) => feedbacks.push({ type: 'error', msg: (e && e.message) || String(e) });
  ctx.renderRakit = () => {};
  ctx.hitungOmset = () => {};
  ctx.loadAll = async () => {};
  ctx.db = { menus: [{ id: 'm1', nama: 'Nasi Goreng', stok: 5 }] };
  ctx.stokRuangRows = [];
  ctx.stokBahanRows = [{ id: 'b1', nama: 'Ayam', satuan: 'kilo', stok: 2, harga_beli: negara === 'ID' ? 15000 : 12.5 }];
  ctx.SATUAN_BAHAN_LIST = ['gram', 'kilo', 'ml', 'liter', 'pcs', 'potong', 'biji'];
  ctx.SATUAN_BAHAN_INFO = {
    gram: { keluarga: 'berat', faktor: 1n },
    kilo: { keluarga: 'berat', faktor: 1000n },
    ml: { keluarga: 'volume', faktor: 1n },
    liter: { keluarga: 'volume', faktor: 1000n },
    pcs: { keluarga: 'pcs', faktor: 1n },
    potong: { keluarga: 'potong', faktor: 1n },
    biji: { keluarga: 'biji', faktor: 1n },
  };
  ctx.BASIS_SCALE_DIGITS_LAYAR = 6;
  ctx.normalisasiSatuanLayar = (v) => (ctx.SATUAN_BAHAN_INFO[String(v || '').trim().toLowerCase()] ? String(v || '').trim().toLowerCase() : '');
  ctx.labelSatuanLayar = (v) => String(v || '');
  ctx.formatAngkaStok = (v) => String(Number(v) || 0);
  ctx.formatWaktuRiwayatStok = (iso) => String(iso || '');
  ctx.apiPost = async (endpoint, payload) => {
    calls.push({ endpoint, payload });
    return { ok: true, config: { aktif: true, nominal_per_unit: payload.nominal_per_unit, poin_per_nominal: 1, nilai_tukar_sen: payload.nilai_tukar_sen, min_tukar_poin: payload.min_tukar_poin } };
  };

  vm.runInNewContext(extractBosFn('toAngka'), ctx, { filename: 'bos.js#toAngka' });
  vm.runInNewContext(extractBosFn('parseHargaInputBos'), ctx, { filename: 'bos.js#parseHargaInputBos' });
  vm.runInNewContext(extractBosFn('simpanLoyaltyBos'), ctx, { filename: 'bos.js#simpanLoyaltyBos' });
  vm.runInNewContext(read('bos-stok.js'), ctx, { filename: 'bos-stok.js' });
  // Hindari panggilan jaringan di muatRuangStok setelah aksi sukses
  ctx.muatRuangStok = async () => {};

  return {
    ctx,
    win,
    getEl,
    calls,
    feedbacks,
    setPrompt: (v) => { promptReply = v; },
    reset() {
      calls.length = 0;
      feedbacks.length = 0;
    },
  };
}

await test('1. parseHargaInputBos mendukung format ID & MY dan menolak input tidak valid dengan NaN', () => {
  const id = createBosStokEnv('ID');
  assert.equal(id.ctx.parseHargaInputBos('15.000'), 15000);
  assert.equal(id.ctx.parseHargaInputBos('15000'), 15000);
  assert.equal(id.ctx.parseHargaInputBos('Rp15.000'), 15000);
  assert.equal(id.ctx.parseHargaInputBos('Rp 15.000'), 15000);
  assert.equal(id.ctx.parseHargaInputBos('Rp.15.000'), 15000);
  assert.equal(id.ctx.parseHargaInputBos('0'), 0);
  assert.equal(id.ctx.parseHargaInputBos('-15.000'), -15000);
  assert.equal(id.ctx.parseHargaInputBos('-Rp15.000'), -15000);

  const my = createBosStokEnv('MY');
  assert.equal(my.ctx.parseHargaInputBos('15.50'), 15.5);
  assert.equal(my.ctx.parseHargaInputBos('15,50'), 15.5);
  assert.equal(my.ctx.parseHargaInputBos('RM 15.50'), 15.5);
  assert.equal(my.ctx.parseHargaInputBos('RM15,50'), 15.5);
  assert.equal(my.ctx.parseHargaInputBos('15000'), 15000);
  assert.equal(my.ctx.parseHargaInputBos('0.05'), 0.05);
  assert.equal(my.ctx.parseHargaInputBos('-1.50'), -1.5);

  for (const bad of ['', '   ', 'abc', '15abc', 'Rp.', 'RM', '--5', '-Rp-5', '15-00']) {
    assert.ok(Number.isNaN(id.ctx.parseHargaInputBos(bad)), `ID harus menolak ${JSON.stringify(bad)}`);
    assert.ok(Number.isNaN(my.ctx.parseHargaInputBos(bad)), `MY harus menolak ${JSON.stringify(bad)}`);
  }
});

await test('2. simpanSheetStok, ubahHargaBahanBos, simpanBahanBaru membaca harga ID & MY dengan parseUangInput 4G', async () => {
  const cases = [
    { negara: 'ID', input: '15.000', expected: 15000 },
    { negara: 'ID', input: '15000', expected: 15000 },
    { negara: 'ID', input: 'Rp15.000', expected: 15000 },
    { negara: 'MY', input: '15.50', expected: 15.5 },
    { negara: 'MY', input: '15,50', expected: 15.5 },
    { negara: 'MY', input: 'RM 15.50', expected: 15.5 },
    { negara: 'MY', input: '15000', expected: 15000 },
  ];

  for (const c of cases) {
    const env = createBosStokEnv(c.negara);

    // simpanSheetStok (bahan, tambah)
    env.win.bukaSheetTambahBahan('b1');
    env.getEl('inTambahJumlahStok').value = '3';
    env.getEl('inTambahHargaBeli').value = c.input;
    await env.win.simpanSheetStok();
    assert.equal(env.calls.length, 1, `${c.negara} ${c.input}: simpanSheetStok harus memanggil API`);
    assert.equal(env.calls[0].endpoint, '/api/bahan/tambah');
    assert.equal(env.calls[0].payload.harga_beli, c.expected);

    // ubahHargaBahanBos (via modal harga bahan, bukan prompt())
    env.reset();
    env.ctx.ubahHargaBahanBos('b1');
    assert.equal(env.getEl('modalHargaBahanBos').classList.contains('open'), true, 'Modal harga bahan harus terbuka');
    env.getEl('inHargaBahanVal').value = c.input;
    await env.ctx.simpanHargaBahanModalBos();
    assert.equal(env.calls.length, 1, `${c.negara} ${c.input}: ubahHargaBahanBos harus memanggil API`);
    assert.equal(env.calls[0].endpoint, '/api/bahan/harga');
    assert.equal(env.calls[0].payload.harga_beli, c.expected);

    // simpanBahanBaru
    env.reset();
    env.getEl('inBahanBaruNama').value = 'Gula';
    env.getEl('inBahanBaruSatuan').value = 'kilo';
    env.getEl('inBahanBaruStokAwal').value = '2';
    env.getEl('inBahanBaruHargaBeli').value = c.input;
    await env.win.simpanBahanBaru();
    assert.equal(env.calls.length, 1, `${c.negara} ${c.input}: simpanBahanBaru harus memanggil API`);
    assert.equal(env.calls[0].endpoint, '/api/bahan/buat');
    assert.equal(env.calls[0].payload.harga_beli, c.expected);
  }
});

await test('3. Input harga invalid ditolak dengan pesan lama; input kosong tetap bersifat opsional/hapus harga', async () => {
  const env = createBosStokEnv('ID');

  for (const bad of ['abc', '15abc', 'Rp.', '-5', '-1.50', '--5']) {
    // simpanSheetStok
    env.reset();
    env.win.bukaSheetTambahBahan('b1');
    env.getEl('inTambahJumlahStok').value = '1';
    env.getEl('inTambahHargaBeli').value = bad;
    env.getEl('stokSheetErr').textContent = '';
    await env.win.simpanSheetStok();
    assert.equal(env.calls.length, 0, `simpanSheetStok tidak boleh call API untuk ${bad}`);
    assert.equal(env.getEl('stokSheetErr').textContent, 'Harga beli tidak valid.');

    // ubahHargaBahanBos (via modal harga bahan, bukan prompt())
    env.reset();
    env.ctx.ubahHargaBahanBos('b1');
    assert.equal(env.getEl('modalHargaBahanBos').classList.contains('open'), true, 'Modal harga bahan harus terbuka');
    env.getEl('inHargaBahanVal').value = bad;
    env.getEl('hargaBahanErr').textContent = '';
    await env.ctx.simpanHargaBahanModalBos();
    assert.equal(env.calls.length, 0, `ubahHargaBahanBos tidak boleh call API untuk ${bad}`);
    assert.equal(env.getEl('hargaBahanErr').textContent, 'Harga beli tidak valid.');
    assert.equal(env.feedbacks.at(-1)?.msg, 'Harga beli tidak valid.');

    // simpanBahanBaru
    env.reset();
    env.getEl('inBahanBaruNama').value = 'Garam';
    env.getEl('inBahanBaruSatuan').value = 'kilo';
    env.getEl('inBahanBaruStokAwal').value = '1';
    env.getEl('inBahanBaruHargaBeli').value = bad;
    env.getEl('bahanBaruErr').textContent = '';
    await env.win.simpanBahanBaru();
    assert.equal(env.calls.length, 0, `simpanBahanBaru tidak boleh call API untuk ${bad}`);
    assert.equal(env.getEl('bahanBaruErr').textContent, 'Harga beli tidak valid.');
  }

  // Kosong opsional pada tambah & bahan baru
  env.reset();
  env.win.bukaSheetTambahBahan('b1');
  env.getEl('inTambahJumlahStok').value = '2';
  env.getEl('inTambahHargaBeli').value = '   ';
  await env.win.simpanSheetStok();
  assert.equal(env.calls.length, 1);
  assert.ok(!('harga_beli' in env.calls[0].payload), 'harga_beli kosong di tambah bahan tidak boleh dikirim');

  env.reset();
  env.getEl('inBahanBaruNama').value = 'Lada';
  env.getEl('inBahanBaruSatuan').value = 'gram';
  env.getEl('inBahanBaruStokAwal').value = '50';
  env.getEl('inBahanBaruHargaBeli').value = '';
  await env.win.simpanBahanBaru();
  assert.equal(env.calls.length, 1);
  assert.ok(!('harga_beli' in env.calls[0].payload), 'harga_beli kosong di bahan baru tidak boleh dikirim');

  // Kosong pada ubahHargaBahanBos berarti hapus harga (null)
  env.reset();
  env.ctx.ubahHargaBahanBos('b1');
  env.getEl('inHargaBahanVal').value = '   ';
  await env.ctx.simpanHargaBahanModalBos();
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].payload.harga_beli, null);
});

await test('4. simpanLoyaltyBos memakai parseHargaInputBos untuk nominal & nilai tukar, pesan galat & kosong tetap sama', async () => {
  const id = createBosStokEnv('ID');
  id.getEl('loyAktif').checked = true;
  id.getEl('loyNominalUnit').value = '10.000';
  id.getEl('loyNilaiTukarUnit').value = '500';
  id.getEl('loyMinTukarPoin').value = '10';
  await id.ctx.simpanLoyaltyBos();
  assert.equal(id.calls.length, 1);
  assert.equal(id.calls[0].payload.nominal_per_unit, 10000);
  assert.equal(id.calls[0].payload.nilai_tukar_sen, 50000);
  assert.equal(id.calls[0].payload.min_tukar_poin, 10);

  id.reset();
  id.getEl('loyNominalUnit').value = 'Rp10.000';
  id.getEl('loyNilaiTukarUnit').value = '';
  await id.ctx.simpanLoyaltyBos();
  assert.equal(id.calls.length, 1);
  assert.equal(id.calls[0].payload.nominal_per_unit, 10000);
  assert.equal(id.calls[0].payload.nilai_tukar_sen, 0);

  id.reset();
  id.getEl('loyNominalUnit').value = 'abc';
  await id.ctx.simpanLoyaltyBos();
  assert.equal(id.calls.length, 0);
  assert.equal(id.getEl('loyInfo').textContent, 'Nominal belanja per 1 poin harus minimal 1.');

  id.reset();
  id.getEl('loyNominalUnit').value = '10.000';
  id.getEl('loyNilaiTukarUnit').value = 'abc';
  await id.ctx.simpanLoyaltyBos();
  assert.equal(id.calls.length, 0);
  assert.equal(id.getEl('loyInfo').textContent, 'Nilai tukar per 1 poin harus 0 atau lebih.');

  const my = createBosStokEnv('MY');
  my.getEl('loyAktif').checked = true;
  my.getEl('loyNominalUnit').value = '10';
  my.getEl('loyNilaiTukarUnit').value = '0,50';
  my.getEl('loyMinTukarPoin').value = '5';
  await my.ctx.simpanLoyaltyBos();
  assert.equal(my.calls.length, 1);
  assert.equal(my.calls[0].payload.nominal_per_unit, 10);
  assert.equal(my.calls[0].payload.nilai_tukar_sen, 50);

  my.reset();
  my.getEl('loyNilaiTukarUnit').value = '1.25';
  await my.ctx.simpanLoyaltyBos();
  assert.equal(my.calls[0].payload.nilai_tukar_sen, 125);
});

await test('5. Field non-uang (jumlah stok, stok awal, takaran resep) tidak berubah perilakunya', async () => {
  const env = createBosStokEnv('ID');

  // Menu tambah stok: pecahan ditolak
  env.win.bukaSheetTambahStok('m1');
  env.getEl('inTambahJumlahStok').value = '1.5';
  await env.win.simpanSheetStok();
  assert.equal(env.calls.length, 0);
  assert.equal(env.getEl('stokSheetErr').textContent, 'Jumlah tambah harus lebih dari 0.');

  // Menu tambah stok: bilangan bulat valid diterima
  env.getEl('inTambahJumlahStok').value = '4';
  await env.win.simpanSheetStok();
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].payload.jumlah, 4);

  // Bahan stok awal kosong -> null (modal saja); negatif ditolak
  env.reset();
  env.getEl('inBahanBaruNama').value = 'Tepung';
  env.getEl('inBahanBaruSatuan').value = 'kilo';
  env.getEl('inBahanBaruStokAwal').value = '-1';
  env.getEl('inBahanBaruHargaBeli').value = '';
  await env.win.simpanBahanBaru();
  assert.equal(env.calls.length, 0);
  assert.equal(env.getEl('bahanBaruErr').textContent, 'Stok bahan tidak boleh negatif.');

  env.getEl('inBahanBaruStokAwal').value = '';
  await env.win.simpanBahanBaru();
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].payload.stok_awal, null);

  // Resep rincian menu tetap membaca qty desimal via Number()
  env.reset();
  env.ctx.db.menus[0].cara_stok = 'resep';
  await env.win.bukaSheetRincianMenu('m1');
  env.reset();
  env.win.tambahBarisRincian();
  env.win.ubahBarisRincian(0, 'bahan_id', 'b1');
  env.win.ubahBarisRincian(0, 'satuan', 'kilo');
  env.win.ubahBarisRincian(0, 'qty', '0.5');
  await env.win.simpanRincianMenu();
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].endpoint, '/api/rincian/atur');
  assert.equal(env.calls[0].payload.rincian[0].qty, 0.5);
});

await test('6. bos.html memakai type="text" inputmode="decimal" pada 4 input uang dan menjaga input non-uang tetap type="number"', () => {
  const bosHtml = read('bos.html');
  for (const id of ['inTambahHargaBeli', 'inBahanBaruHargaBeli', 'loyNominalUnit', 'loyNilaiTukarUnit']) {
    const m = bosHtml.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`));
    assert.ok(m, `Input #${id} harus ada di bos.html`);
    assert.match(m[0], /type="text"/, `#${id} wajib type="text"`);
    assert.match(m[0], /inputmode="decimal"/, `#${id} wajib inputmode="decimal"`);
  }
  const minPoin = bosHtml.match(/<input[^>]*id="loyMinTukarPoin"[^>]*>/);
  assert.ok(minPoin, '#loyMinTukarPoin harus ada');
  assert.match(minPoin[0], /type="number"/, '#loyMinTukarPoin (non-uang) wajib tetap type="number"');
});

console.log(`\nALL ${passed}/6 perbaikan-harga-bahan tests passed.`);
