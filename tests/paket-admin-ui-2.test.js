const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
const scriptMatch = adminHtml.match(/<script src="license\.js(?:\?v=[\d.]+)?"><\/script>\s*<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
assert.ok(scriptMatch, 'Inline script admin_perpanjang.html wajib ditemukan');
const scriptSrc = scriptMatch[1];

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log('PASS: ' + name);
}

function makeFakeEl(id) {
  const classes = new Set();
  const attrs = new Map();
  return {
    id,
    innerHTML: '',
    textContent: '',
    value: id === 'laporanBulan' ? '2026-12' : '',
    disabled: false,
    style: {},
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) || '',
    addEventListener: () => {},
    focus: () => {},
    querySelector: () => null,
  };
}

function createAdminVm(fetchImpl) {
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const filterBtns = ['all', 'aktif', 'mau_habis', 'mati'].map((k) => {
    const b = makeFakeEl('sf_' + k);
    b.setAttribute('data-store-filter', k);
    if (k === 'all') b.classList.add('active');
    return b;
  });
  const ctx = {
    window: {},
    document: {
      body: makeFakeEl('body'),
      getElementById: getEl,
      querySelectorAll: (sel) => {
        if (sel === '#storeFilterGroup button') return filterBtns;
        return [];
      },
      addEventListener: () => {},
    },
    fetch: fetchImpl,
    Number, String, Math, JSON, Date, Array, Object, Promise, encodeURIComponent,
    setTimeout: () => {}, clearTimeout: () => {},
  };
  vm.runInNewContext(scriptSrc, ctx);
  return { ctx, els, getEl, filterBtns };
}

async function run() {
  // 1. Struktur satu layar tanpa gulir halaman, 5 tab, Arsip di dalam tab Toko, Buat Lisensi via modal
  await test('1. Layout satu layar: overflow hidden di body, panel-scroll internal, 5 tab, Toko Terarsip di tab Toko, Buat Lisensi modal', () => {
    assert.ok(/html,body\{[\s\S]*?overflow:hidden/.test(adminHtml), 'body wajib overflow:hidden');
    assert.ok(/\.panel-scroll\{[\s\S]*?overflow-y:auto/.test(adminHtml), 'panel wajib scroll internal');
    assert.ok(adminHtml.includes('id="tabPanelVerifikasi"'));
    assert.ok(adminHtml.includes('id="tabPanelToko"'));
    assert.ok(adminHtml.includes('id="tabPanelOmzet"'));
    assert.ok(adminHtml.includes('id="tabPanelBackup"'));
    assert.ok(adminHtml.includes('id="tabPanelLog"'));
    assert.ok(adminHtml.includes('id="tabBadgeVerif"'));
    assert.ok(adminHtml.includes('grid-template-columns:repeat(2,minmax(0,1fr))'), 'mobile KPI wajib 2x2');

    // Toko Terarsip wajib berada di dalam tabPanelToko
    const tokoStart = adminHtml.indexOf('id="tabPanelToko"');
    const omzetStart = adminHtml.indexOf('id="tabPanelOmzet"');
    const arsipIdx = adminHtml.indexOf('id="panelTokoTerarsip"');
    assert.ok(tokoStart > 0 && arsipIdx > tokoStart && arsipIdx < omzetStart, 'panelTokoTerarsip harus berada di dalam tabPanelToko');

    // Buat Lisensi wajib di dalam modalBuatLisensi (bukan terbuka permanen di tab)
    const modalIdx = adminHtml.indexOf('id="modalBuatLisensi"');
    const formIdx = adminHtml.indexOf('id="panelBuatLisensi"');
    assert.ok(modalIdx > 0 && formIdx > modalIdx && formIdx < modalIdx + 300, 'Formulir Buat Lisensi harus berada di dalam modal');
  });

  // 2. Perbaikan bug: loadOverview selalu meminta status=all dan menampilkan semua 6 toko walau filter Verifikasi aktif
  await test('2. Bug fix daftar toko kosong: loadOverview selalu fetch status=all, 6 toko tampil bawaan saat 0 verifikasi menunggu', async () => {
    const requestedUrls = [];
    const sixStores = [1, 2, 3, 4, 5, 6].map((i) => ({
      kode_warung: 'KM-W' + i,
      nama_warung: 'Warung ' + i,
      aktif: true,
      aktif_efektif: true,
      tier: 'RM 29',
      periode: 'bulanan',
      sampai_tanggal: '2027-06-0' + i,
      sisa_hari: i === 1 ? 3 : 30 + i,
      reminder_level: i === 1 ? '3 hari' : '',
      has_verified_payment: i <= 2,
      can_delete_permanently: i > 2,
    }));

    const { ctx, getEl } = createAdminVm(async (url) => {
      requestedUrls.push(String(url));
      if (String(url).startsWith('/api/admin/overview')) {
        assert.ok(String(url).includes('status=all'), 'loadOverview wajib mengirim status=all, bukan status Menunggu Verifikasi');
        assert.ok(!String(url).includes('Menunggu'), 'loadOverview tidak boleh terikat filter Menunggu Verifikasi');
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true,
            summary: { totalTokoAktif: 6, totalMenungguVerifikasi: 0, totalMauHabis7Hari: 1, pemasukanBulanIniMYR: 100, pemasukanBulanIniIDR: 0 },
            reminders: [sixStores[0]],
            stores: sixStores,
            archived_stores: [],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    assert.equal(ctx.currentPayStatusFilter, 'Menunggu Verifikasi');
    assert.equal(ctx.currentStoreFilter, 'all');
    await ctx.loadOverview();

    assert.equal(requestedUrls.length, 1);
    const listHtml = getEl('listLisensi').innerHTML;
    assert.ok(listHtml.includes('<table class="data-table">'), 'Daftar toko harus berupa tabel padat');
    for (let i = 1; i <= 6; i++) {
      assert.ok(listHtml.includes('KM-W' + i), 'Warung ' + i + ' wajib tampil secara bawaan');
    }
    assert.equal(getEl('storeCountChip').textContent, '6 toko');
    // Tidak ada verifikasi menunggu -> tab bawaan adalah Toko, badge verifikasi tersembunyi
    assert.equal(ctx.activeTab, 'toko');
    assert.equal(getEl('tabPanelToko').classList.contains('active'), true);
    assert.equal(getEl('tabPanelVerifikasi').classList.contains('active'), false);
    assert.equal(getEl('tabBadgeVerif').textContent, '');
    assert.equal(getEl('tabBadgeVerif').classList.contains('zero'), true);
  });

  // 3. Tab bawaan = Verifikasi bila ada yang menunggu + badge angka + klik KPI Mau Habis
  await test('3. Tab bawaan menjadi Verifikasi saat ada antrean menunggu, dan klik KPI Mau Habis membuka tab Toko terfilter', async () => {
    const { ctx, getEl } = createAdminVm(async () => ({
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        summary: { totalTokoAktif: 2, totalMenungguVerifikasi: 3, totalMauHabis7Hari: 1, pemasukanBulanIniMYR: 50, pemasukanBulanIniIDR: 0 },
        reminders: [],
        stores: [
          { kode_warung: 'KM-A', nama_warung: 'Warung Segera', aktif: true, aktif_efektif: true, reminder_level: '3 hari', sisa_hari: 3, sampai_tanggal: '2026-12-26' },
          { kode_warung: 'KM-B', nama_warung: 'Warung Aman', aktif: true, aktif_efektif: true, reminder_level: '', sisa_hari: 60, sampai_tanggal: '2027-02-20' },
        ],
        archived_stores: [],
      }),
    }));
    await ctx.loadOverview();
    assert.equal(ctx.activeTab, 'verifikasi');
    assert.equal(getEl('tabPanelVerifikasi').classList.contains('active'), true);
    assert.equal(getEl('tabBadgeVerif').textContent, '3');
    assert.equal(getEl('tabBadgeVerif').classList.contains('zero'), false);

    // Klik KPI Mau Habis
    ctx.bukaTabDariKpi('mau_habis');
    assert.equal(ctx.activeTab, 'toko');
    assert.equal(ctx.currentStoreFilter, 'mau_habis');
    assert.ok(getEl('listLisensi').innerHTML.includes('KM-A'));
    assert.ok(!getEl('listLisensi').innerHTML.includes('KM-B'));

    // Reset filter ke Semua
    ctx.pilihFilterToko('all');
    assert.ok(getEl('listLisensi').innerHTML.includes('KM-A'));
    assert.ok(getEl('listLisensi').innerHTML.includes('KM-B'));
  });

  // 4. Omzet & Log memakai tabel padat dengan angka rata kanan
  await test('4. Omzet dan Log dirender sebagai tabel audit/operasional padat dengan angka rata kanan', async () => {
    const { ctx, getEl } = createAdminVm(async (url) => {
      if (String(url).includes('/api/admin/multi-warung/omset')) {
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true, bulanIni: '2026-12', bulanLalu: '2026-11',
            totalGabunganBulanIni: 1200, totalGabunganBulanLalu: 800, jumlahWarung: 2,
            warungs: [
              { kode_warung: 'KM-1', nama_warung: 'Warung Satu', aktif: true, omsetBulanIni: 700, omsetBulanLalu: 500 },
              { kode_warung: 'KM-2', nama_warung: 'Warung Dua', aktif: false, omsetBulanIni: 500, omsetBulanLalu: 300 },
            ],
          }),
        };
      }
      if (String(url).includes('/api/admin/payment/logs')) {
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true,
            rows: [
              { aksi: 'ADMIN_ARSIP_TOKO', kode_warung: 'KM-1', nama_warung: 'Warung Satu', admin: 'Admin', waktu: '2026-12-23T10:00:00Z', alasan: 'Tes arsip', detail_obj: {} },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });
    ctx.adminToken = 'tok';
    await ctx.loadMultiWarungOmset();
    assert.ok(getEl('listMultiWarung').innerHTML.includes('<table class="data-table">'));
    assert.ok(getEl('listMultiWarung').innerHTML.includes('<td class="num">'));

    await ctx.loadPaymentLogs();
    assert.ok(getEl('listPaymentLogs').innerHTML.includes('<table class="data-table">'));
    assert.ok(getEl('listPaymentLogs').innerHTML.includes('Admin Arsipkan Toko'));
  });

  console.log(`\nHASIL paket-admin-ui-2: ${passed}/4 lulus`);
}

run().catch((err) => {
  console.error('GAGAL paket-admin-ui-2:', err);
  process.exit(1);
});
