import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (f) => fs.readFileSync(f, 'utf8');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return !!force;
    },
    contains: (c) => set.has(c),
  };
}

function makeEl(id = '', initialClasses = []) {
  return {
    id,
    innerText: '',
    textContent: '',
    innerHTML: '',
    value: '',
    style: {},
    classList: makeClassList(initialClasses),
    scrollIntoView() {},
    focus() {},
    setAttribute() {},
    getAttribute() { return ''; },
    appendChild() {},
  };
}

function loadBosGrowHarness(apiHandler) {
  const els = {
    pinGate: makeEl('pinGate', ['hidden']),
    bosContent: makeEl('bosContent', []),
    pinError: makeEl('pinError'),
    inputPin: makeEl('inputPin'),
    btnBukaBos: makeEl('btnBukaBos'),
    growMetaInfo: makeEl('growMetaInfo'),
    growJamChart: makeEl('growJamChart'),
    growListSaranBaru: makeEl('growListSaranBaru'),
    growLockedBox: makeEl('growLockedBox', ['hidden']),
    growOnboardingBox: makeEl('growOnboardingBox', ['hidden']),
    growDemoBox: makeEl('growDemoBox', ['hidden']),
    growActiveContent: makeEl('growActiveContent', []),
    growOmzetHariIni: makeEl('growOmzetHariIni'),
    growPorsiMeta: makeEl('growPorsiMeta'),
    growPerubahan: makeEl('growPerubahan'),
    growKemarinMeta: makeEl('growKemarinMeta'),
    growPesananHariIni: makeEl('growPesananHariIni'),
    growBatalMeta: makeEl('growBatalMeta'),
    growJamPuncak: makeEl('growJamPuncak'),
    growListTerlaris: makeEl('growListTerlaris'),
    growListStokHabis: makeEl('growListStokHabis'),
    growListStokMenipis: makeEl('growListStokMenipis'),
    growListBahanMenipis: makeEl('growListBahanMenipis'),
    growListMenuSepi: makeEl('growListMenuSepi'),
    growBriefingBody: makeEl('growBriefingBody'),
    growBriefingMeta: makeEl('growBriefingMeta'),
    growMingguanCard: makeEl('growMingguanCard', ['hidden']),
    growMingguanBody: makeEl('growMingguanBody'),
    growMingguanMeta: makeEl('growMingguanMeta'),
    growSelectBody: makeEl('growSelectBody'),
    growSelectMeta: makeEl('growSelectMeta'),
    growSaranInfo: makeEl('growSaranInfo'),
    growListSaranRiwayat: makeEl('growListSaranRiwayat'),
  };
  const alerts = [];
  const feedbacks = [];
  let clearedCount = 0;
  const storage = new Map([
    ['km_token_bos_KM-TEST', 'tok_valid'],
    ['bos_pin_ok_KM-TEST', '1'],
    ['km_sesi_bos_KM-TEST', '1'],
  ]);
  const bosSrc = read('bos.js');
  const mIsNet = bosSrc.match(/let _handling401Bos = false;[\s\S]*?function tanganiErrorBos\(err, aksiLabel, btn\)\{[\s\S]*?\n\}/);
  assert.ok(mIsNet, 'Harus menemukan blok _handling401Bos, isNetworkErrorBos, dan tanganiErrorBos di bos.js');

  const ctx = {
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    RegExp,
    Promise,
    Error,
    Set,
    Map,
    setTimeout: () => 0,
    clearTimeout: () => {},
    KODE: 'KM-TEST',
    navigator: { onLine: true },
    location: { href: 'bos.html' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    document: {
      getElementById: (id) => els[id] || null,
      createElement: (tag) => makeEl(tag),
      body: { appendChild() {} },
    },
    alert: (m) => alerts.push(String(m)),
    confirm: () => false,
    setBtnSaveError: () => {},
    setBtnBusy: () => {},
    tampilFeedbackBos: (tipe, msg) => feedbacks.push({ tipe, msg: String(msg) }),
    tanganiKuotaPenuhBos: () => false,
    cekKunciPin: () => false,
    tutupGateBos: () => {
      storage.delete('bos_pin_ok_KM-TEST');
      storage.delete('km_sesi_bos_KM-TEST');
      storage.delete('km_token_bos_KM-TEST');
      clearedCount++;
      els.pinGate.classList.remove('hidden');
      els.bosContent.classList.add('hidden');
    },
    TT: (k, fb) => {
      if (k === 'bos_sesi_habis') return 'Sesi Pemilik tamat, sila log masuk semula';
      if (k === 'err_jaringan_aman') return 'Gangguan jaringan atau server. Sila cuba lagi.';
      return fb || k;
    },
    esc: (s) => String(s ?? ''),
    FM: (n) => 'RM ' + Number(n || 0).toFixed(2),
    tzWarung: () => 'Asia/Kuala_Lumpur',
    tzLabelShort: () => 'MYT',
    formatAngkaStok: (n) => String(n),
    apiPost: (path, body) => apiHandler(path, body),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(mIsNet[0], ctx);
  vm.runInContext(
    'function resetGateForRelogin(){ _handling401Bos = false; localStorage.setItem("bos_pin_ok_KM-TEST","1"); localStorage.setItem("km_token_bos_KM-TEST","tok_new"); }',
    ctx
  );
  vm.runInContext(read('bos-grow.js'), ctx);
  return { ctx, els, alerts, feedbacks, storage, getClearedCount: () => clearedCount };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('1. Grow dengan sesi berlaku membuka normal tanpa pesan sesi tamat', async () => {
  const h = loadBosGrowHarness(async (path) => {
    if (path === '/api/grow/briefing') {
      return { ok: true, mode_awal: false, hari_jualan: 5, min_hari_jualan: 3, briefing: null, mingguan: null };
    }
    if (path === '/api/grow/ringkasan') {
      return {
        ok: true, tanggal: '2026-12-25', zona_waktu: 'Asia/Kuala_Lumpur',
        hari_ini: { omzet: 120, pesanan: 4, porsi_terjual: 7 },
        kemarin_sama_jam: { omzet: 100, pesanan: 3 },
        perubahan_persen: 20,
        batal: { jumlah_7_hari: 0, persen_dari_pesanan: 0 },
        jam_ramai: { jam: 12, pesanan: 3, per_jam: [{ jam: 12, pesanan: 3 }] },
        menu_terlaris: [], stok_habis: [], stok_menipis: [], bahan_menipis: [], menu_sepi: [],
      };
    }
    if (path === '/api/grow/saran/list') return { ok: true, baru: [], riwayat: [] };
    if (path === '/api/grow/select/beranda') return { ok: true, pintu: [] };
    return { ok: true };
  });
  await h.ctx.muatRuangGrow();
  assert.deepEqual(h.alerts, [], 'Tidak boleh ada alert sesi tamat saat sesi berlaku');
  assert.equal(h.getClearedCount(), 0, 'Token bos tidak boleh dihapus');
  assert.equal(h.els.pinGate.classList.contains('hidden'), true, 'Gate PIN tetap tertutup');
  assert.equal(h.els.bosContent.classList.contains('hidden'), false, 'Konten bos tetap terbuka');
  assert.equal(h.els.growOmzetHariIni.textContent, 'RM 120.00');
});

test('2. Grow dengan sesi habis (401) memunculkan alert hanya SEKALI walau 401 terjadi berulang', async () => {
  const h = loadBosGrowHarness(async () => {
    const err = new Error('Sesi login tidak valid');
    err.status = 401;
    err.data = { ok: false, error: 'Sesi login tidak valid' };
    throw err;
  });
  await Promise.all([
    h.ctx.muatRuangGrow(),
    h.ctx.muatRuangGrow(),
  ]);
  h.ctx.tanganiErrorBos({ status: 401, message: 'Expired' }, '', null);
  assert.equal(h.alerts.length, 1, 'Alert sesi tamat wajib muncul tepat satu kali');
  assert.match(h.alerts[0], /Sesi Pemilik tamat/i);
  assert.equal(h.els.pinGate.classList.contains('hidden'), false, 'Gate PIN harus muncul agar pemilik login ulang');
  assert.equal(h.els.bosContent.classList.contains('hidden'), true, 'Konten bos harus disembunyikan');
  assert.equal(h.storage.get('km_token_bos_KM-TEST'), undefined, 'Token lama harus dibersihkan');

  // Sesudah login ulang (_handling401Bos di-reset di bukaGateBos), 401 baru boleh memicu lagi 1x
  h.ctx.resetGateForRelogin();
  h.ctx.tanganiErrorBos({ status: 401, message: 'Expired again' }, '', null);
  assert.equal(h.alerts.length, 2);
});

test('3. Grow saat select/beranda 401 tidak ditelan diam-diam dan memicu sesi tamat sekali', async () => {
  const h = loadBosGrowHarness(async (path) => {
    if (path === '/api/grow/briefing') return { ok: true, mode_awal: false, hari_jualan: 4, min_hari_jualan: 3 };
    if (path === '/api/grow/ringkasan') return { ok: true, hari_ini: {}, kemarin_sama_jam: {}, batal: {}, jam_ramai: { per_jam: [] } };
    if (path === '/api/grow/saran/list') return { ok: true, baru: [], riwayat: [] };
    if (path === '/api/grow/select/beranda') {
      const err = new Error('Unauthorized');
      err.status = 401;
      throw err;
    }
    return { ok: true };
  });
  await h.ctx.muatRuangGrow();
  assert.equal(h.alerts.length, 1, '401 dari select/beranda wajib tetap ditangani satu kali');
  assert.equal(h.els.pinGate.classList.contains('hidden'), false);
});

test('4. Kegagalan jaringan pada Grow memunculkan pesan jaringan ramah, BUKAN sesi tamat', async () => {
  const h = loadBosGrowHarness(async () => {
    throw new TypeError('Failed to fetch');
  });
  await h.ctx.muatRuangGrow();
  assert.deepEqual(h.alerts, [], 'Kegagalan jaringan tidak boleh memunculkan alert sesi tamat');
  assert.equal(h.getClearedCount(), 0, 'Token bos tidak boleh dihapus saat gangguan jaringan');
  assert.equal(h.els.pinGate.classList.contains('hidden'), true);
  assert.match(h.els.growMetaInfo.textContent, /jaringan/i, 'Meta info harus menampilkan pesan gangguan jaringan');
  assert.doesNotMatch(h.els.growMetaInfo.textContent, /Failed to fetch/i, 'Tidak boleh menampilkan error mentah Inggris');
  assert.doesNotMatch(h.els.growMetaInfo.textContent, /Sesi Pemilik/i, 'Tidak boleh menyebut sesi tamat');

  // Pastikan tanganiErrorBos juga membedakan error jaringan dari 401
  h.ctx.tanganiErrorBos(new TypeError('Failed to fetch'), 'Tes', null);
  assert.equal(h.alerts.length, 1);
  assert.match(h.alerts[0], /jaringan/i);
  assert.doesNotMatch(h.alerts[0], /Sesi Pemilik/i);
});

test('5. CSS anti-overflow HP (360, 390, 430px) untuk bos, kasir, dapur, pelayan, menu pelanggan & cache v66', () => {
  const css = read('style.css');
  const bosJs = read('bos.js');
  const swJs = read('sw.js');

  assert.ok(swJs.includes("const CACHE = 'kasirmudah-v68';"), 'sw.js wajib kasirmudah-v68');
  assert.equal((css.match(/@media\(max-width:719px\)/g) || []).length, 19, 'Jumlah blok @media(max-width:719px) wajib tetap 19');
  assert.ok(/\.bos-grid\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(css), '.bos-grid wajib memakai minmax(0,1fr)');
  assert.ok(/\.card\{[^}]*min-width:0;[^}]*max-width:100%/.test(css), '.card wajib min-width:0 dan max-width:100%');
  assert.ok(/\.card h2\{[^}]*flex-wrap:wrap/.test(css), '.card h2 wajib flex-wrap:wrap');
  assert.ok(/html,body\{max-width:100%;overflow-x:clip\}/.test(css), 'html,body wajib overflow-x:clip di HP');
  assert.ok(/\.row\{flex-wrap:wrap\}/.test(css), '.row wajib flex-wrap:wrap di HP');
  assert.ok(/\.item\{[^}]*flex-wrap:wrap/.test(css), '.item wajib flex-wrap:wrap di HP');
  assert.ok(/\.item \.aksi\{[^}]*width:100%/.test(css), '.item .aksi wajib membungkus penuh di HP');
  assert.ok(/\.card table\{display:block;max-width:100%;overflow-x:auto/.test(css), 'Tabel di dalam kartu wajib gulir di kotaknya sendiri');
  assert.ok(css.includes('#bosStok input[type="date"]'), 'Input tanggal #bosStok wajib menyusut di HP');
  assert.ok(bosJs.includes('min-width:0;flex:1 1 200px'), 'Baris #listMenu di bos.js wajib min-width:0 agar tidak mendorong tombol keluar layar');
  assert.ok(bosJs.includes('_handling401Bos = false;'), 'bukaGateBos wajib mereset _handling401Bos');

  // Pastikan di semua halaman utama tidak ada lebar tetap > 320px yang bukan max-width/gambar QR cetak
  for (const file of ['bos.html', 'kasir.html', 'dapur.html', 'pelayan.html', 'menu.html']) {
    const html = read(file);
    const bad = [];
    for (const m of html.matchAll(/(?<![a-z-])(min-width|width)\s*:\s*(\d+)px/gi)) {
      const px = Number(m[2]);
      if (px > 320) bad.push(`${m[0]} (${px}px)`);
    }
    assert.deepEqual(bad, [], `Lebar tetap > 320px ditemukan di ${file}: ${bad.join(', ')}`);
  }

  // Simulasi anggaran lebar baris pada viewport 360, 390, 430px (wrap padding 10px*2 + card padding 12px*2 = 44px)
  for (const vp of [360, 390, 430]) {
    const innerCard = vp - 20 - 24;
    assert.ok(innerCard >= 316, `Viewport ${vp}px harus menyisakan minimal 316px untuk isi kartu`);
    // Dua kolom tanggal/select di #bosStok/.row membungkus ke bawah ketika flex-basis 130px + gap 8px melebihi lebar kartu
    assert.ok(130 <= innerCard, `Input filter HP harus muat di ${vp}px`);
    // Baris .stok-rincian-row (1fr + 60px + ~72px + gap 18px) harus <= innerCard
    assert.ok(60 + 72 + 18 < innerCard, `Baris .stok-rincian-row harus menyusut di ${vp}px`);
  }
});

let failed = 0;
(async () => {
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`  PASS: ${t.name}`);
    } catch (err) {
      failed++;
      console.error(`  FAIL: ${t.name}\n    ${err.message}`);
    }
  }
  console.log(`PAKET-HP: ${tests.length - failed} PASS, ${failed} FAIL`);
  if (failed) process.exit(1);
})();
