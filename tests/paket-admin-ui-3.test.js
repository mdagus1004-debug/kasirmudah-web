'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
const styleMatch = adminHtml.match(/<style>([\s\S]*?)<\/style>/);
assert.ok(styleMatch, 'Blok <style> admin_perpanjang.html wajib ditemukan');
const styleSrc = styleMatch[1];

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
  const listeners = new Map();
  return {
    id,
    innerHTML: '',
    textContent: '',
    value: id === 'laporanBulan' ? '2026-12' : '',
    disabled: false,
    open: false,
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
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    _emit: (ev, eObj) => {
      (listeners.get(ev) || []).forEach((fn) => fn(eObj || {}));
    },
    focus: () => {},
    querySelector: () => null,
    closest: () => null,
  };
}

function createAdminVm(fetchImpl) {
  const els = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const openMenus = [];
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, makeFakeEl(id));
    return els.get(id);
  };
  const ctx = {
    window: {
      addEventListener: (ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, []);
        winListeners.get(ev).push(fn);
      },
    },
    document: {
      body: makeFakeEl('body'),
      getElementById: getEl,
      querySelectorAll: (sel) => {
        if (sel === 'details.row-menu[open]') return openMenus.filter((m) => m.open);
        return [];
      },
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      },
    },
    fetch: fetchImpl,
    Number, String, Math, JSON, Date, Array, Object, Promise, encodeURIComponent,
    setTimeout: () => {}, clearTimeout: () => {},
  };
  vm.runInNewContext(scriptSrc, ctx);
  return { ctx, els, getEl, docListeners, winListeners, openMenus };
}

async function run() {
  await test('1. CSS @media(min-width:1024px) ada di akhir <style>, memuat skala & layout dua kolom, body terkunci 100dvh, .item-title terhapus', () => {
    assert.ok(/html,body\{[\s\S]*?height:100dvh;[\s\S]*?overflow:hidden/.test(adminHtml), 'body wajib terkunci 100dvh overflow hidden');
    assert.ok(!styleSrc.includes('.item-title'), 'class CSS mati .item-title harus sudah dihapus');

    const idx960 = styleSrc.indexOf('@media(max-width:960px)');
    const idx560 = styleSrc.indexOf('@media(max-width:560px)');
    const idx1024 = styleSrc.indexOf('@media(min-width:1024px)');
    assert.ok(idx960 >= 0 && idx560 > idx960 && idx1024 > idx560, '@media(min-width:1024px) wajib diletakkan di akhir <style> setelah 960px dan 560px');

    const desktopCss = styleSrc.slice(idx1024);
    assert.ok(desktopCss.includes('font-size:14px'), 'huruf dasar & tabel desktop wajib naik ke 14px');
    assert.ok(desktopCss.includes('max-width:1440px'), 'max-width konten desktop wajib 1440px');
    assert.ok(desktopCss.includes('grid-template-columns:'), 'layout dua kolom wajib ada di dalam @media(min-width:1024px)');
    assert.ok(desktopCss.includes('.panel-stage>.panel-companion'), 'panel pendamping wajib diatur hanya di dalam @media(min-width:1024px)');
    assert.ok(desktopCss.includes('.comp-card'), 'comp-card wajib di dalam @media(min-width:1024px)');
    assert.ok(desktopCss.includes('.comp-scroll'), 'comp-scroll wajib di dalam @media(min-width:1024px)');
    assert.ok(desktopCss.includes('min-height:0'), 'desktop layout wajib punya min-height:0');
    assert.ok(desktopCss.includes('overflow-y:auto'), 'isi kolom pendamping/reminder wajib overflow-y:auto');
    assert.ok(desktopCss.includes('.reminder-inline-list{max-height:170px;overflow-y:auto'), 'panelReminders saat terbuka wajib punya max-height dengan scroll internal');

    // Di luar blok @media(min-width:1024px), tidak boleh ada aturan grid dua kolom atau tampilnya panel pendamping
    const before1024 = styleSrc.slice(0, idx1024);
    assert.ok(!before1024.includes('.panel-companion'), 'aturan .panel-companion tidak boleh bocor ke bawah 1024px');
    assert.ok(!before1024.includes('.comp-card'), 'aturan .comp-card tidak boleh bocor ke bawah 1024px');

    // Elemen pendamping tersembunyi secara bawaan di bawah 1024px lewat atribut HTML hidden
    assert.ok(/<aside[^>]*class="panel-companion"[^>]*id="panelCompanion"[^>]*\bhidden\b/.test(adminHtml), 'panelCompanion wajib memiliki atribut hidden agar tidak tampil di bawah 1024px');
  });

  await test('2. Tidak ada endpoint atau panggilan API baru di admin_perpanjang.html', () => {
    const apiMatches = [...scriptSrc.matchAll(/admin(?:Get|Post)\(\s*'([^']+)'/g)].map((m) => m[1]);
    const allowed = new Set([
      '/api/admin/session',
      '/api/admin/logout',
      '/api/admin/store/archive',
      '/api/admin/store/restore',
      '/api/admin/store/delete',
      '/api/admin/store/action',
      '/api/admin/overview',
      '/api/admin/store/detail?kode=',
      '/api/admin/reports/monthly?bulan=',
      '/api/admin/multi-warung/omset',
      '/api/admin/requests/list?type=perpanjang&status=lulus_otomatis&q=',
      '/api/admin/requests/list?type=addon&status=lulus_otomatis&q=',
      '/api/admin/requests/list?type=perpanjang&status=perlu_keputusan_admin&q=',
      '/api/admin/requests/list?type=addon&status=perlu_keputusan_admin&q=',
      '/api/admin/payment/verify-final',
      '/api/admin/payment/revoke',
      '/api/admin/payment/cancel',
      '/api/admin/perpanjang/approve',
      '/api/admin/perpanjang/tolak',
      '/api/admin/addon/approve',
      '/api/admin/addon/tolak',
      '/api/admin/backup/status',
      '/api/admin/backup/trigger',
      '/api/admin/payment/logs',
      '/api/admin/license/create',
    ]);
    for (const url of apiMatches) {
      assert.ok(allowed.has(url), 'Endpoint tidak dikenal/baru terdeteksi: ' + url);
    }
    const compStart = scriptSrc.indexOf('function renderCompanionLogsHtml()');
    const compEnd = scriptSrc.indexOf('/* Global listeners for overflow-safe row menus */');
    assert.ok(compStart > 0 && compEnd > compStart, 'Blok fungsi renderCompanion harus ditemukan');
    const compBlock = scriptSrc.slice(compStart, compEnd);
    assert.ok(!/admin(?:Get|Post)|\bfetch\s*\(/.test(compBlock), 'renderCompanion tidak boleh memanggil API');
  });

  await test('3. Variabel global menyimpan hasil omset, backup, dan requests/list tanpa request ganda + pendamping tidak menduplikasi tab aktif', async () => {
    const calls = [];
    const { ctx, getEl } = createAdminVm(async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.startsWith('/api/admin/overview')) {
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true,
            summary: { totalTokoAktif: 2, totalMenungguVerifikasi: 0, totalMauHabis7Hari: 1, pemasukanBulanIniMYR: 50, pemasukanBulanIniIDR: 0 },
            reminders: [{ kode_warung: 'KM-EXP', nama_warung: 'Warung Segera', sisa_hari: 2, reminder_level: '3 hari', sampai_tanggal: '2026-12-25' }],
            stores: [{ kode_warung: 'KM-EXP', nama_warung: 'Warung Segera', aktif: true, aktif_efektif: true, reminder_level: '3 hari', sisa_hari: 2, sampai_tanggal: '2026-12-25' }],
            archived_stores: [],
          }),
        };
      }
      if (u === '/api/admin/multi-warung/omset') {
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true, bulanIni: '2026-12', bulanLalu: '2026-11',
            totalGabunganBulanIni: 1500, totalGabunganBulanLalu: 1000, jumlahWarung: 1,
            warungs: [{ kode_warung: 'KM-OMZ', nama_warung: 'Warung Omzet', aktif: true, omsetBulanIni: 1500, omsetBulanLalu: 1000 }],
          }),
        };
      }
      if (u === '/api/admin/backup/status') {
        return {
          ok: true, status: 200,
          json: async () => ({ ok: true, lastBackup: { status: 'BACKUP_OK', lastBackupAt: '2026-12-23T01:00:00Z', gzBytes: 2048 }, secretsConfigured: {} }),
        };
      }
      if (u === '/api/admin/payment/logs') {
        const rows = Array.from({ length: 10 }, (_, idx) => ({
          aksi: 'ADMIN_TAMBAH_DURASI',
          kode_warung: 'KM-L' + idx,
          nama_warung: 'Toko Log ' + idx,
          waktu: '2026-12-23T10:0' + idx + ':00Z',
          detail_obj: {},
        }));
        return { ok: true, status: 200, json: async () => ({ ok: true, rows }) };
      }
      if (u.includes('/api/admin/requests/list')) {
        const isAddon = u.includes('type=addon');
        const tag = u.includes('lulus_otomatis') ? 'LULUS' : (u.includes('perlu_keputusan_admin') ? 'PERLU' : 'WAIT');
        return {
          ok: true, status: 200,
          json: async () => ({
            ok: true,
            rows: [{ id: (isAddon ? 'A_' : 'P_') + tag, kode_warung: 'KM-R', nama_warung: 'Toko Req', type: isAddon ? 'addon' : 'perpanjang', status: 'Menunggu Verifikasi', belum_verifikasi_akhir: tag === 'LULUS', harga_paket: 29, jumlah_dibayar: 29 }],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    ctx.adminToken = 'tok';
    await Promise.all([
      ctx.loadOverview(),
      ctx.loadMultiWarungOmset(),
      ctx.loadBackupStatus(),
      ctx.loadPaymentLogs(),
      ctx.loadList(),
      ctx.loadAddonRequests(),
      ctx.loadAiReviewColumns(),
    ]);

    assert.equal(ctx.lastMultiWarungOmset.totalGabunganBulanIni, 1500);
    assert.equal(ctx.lastBackupStatus.lastBackup.status, 'BACKUP_OK');
    assert.equal(ctx.lastRequestsPerpanjang.length, 1);
    assert.equal(ctx.lastRequestsAddon.length, 1);
    assert.equal(ctx.lastAiLulusRows.length, 2);
    assert.equal(ctx.lastAiBelumRows.length, 2);
    assert.equal(ctx.lastAiPerluRows.length, 2);
    assert.equal(ctx.lastOverviewReminders.length, 1);
    assert.equal(calls.filter((c) => c === '/api/admin/multi-warung/omset').length, 1);
    assert.equal(calls.filter((c) => c === '/api/admin/backup/status').length, 1);
    assert.equal(calls.filter((c) => c === '/api/admin/payment/logs').length, 1);

    // Tab Toko aktif -> pendamping menampilkan Log (8 terbaru) + Omzet
    ctx.pilihTab('toko');
    assert.ok(getEl('compTitle1').textContent.includes('Log Aktivitas'));
    assert.ok(getEl('compBody1').innerHTML.includes('Toko Log 7'));
    assert.ok(!getEl('compBody1').innerHTML.includes('Toko Log 8'), 'Pendamping Log hanya menampilkan 8 entri terbaru');
    assert.ok(getEl('compTitle2').textContent.includes('Omzet'));
    assert.ok(getEl('compBody2').innerHTML.includes('Warung Omzet'));

    // Tab Log aktif -> pendamping tidak menduplikasi Log, ganti ke Omzet + Toko Mau Habis
    ctx.pilihTab('log');
    assert.ok(getEl('compTitle1').textContent.includes('Omzet'));
    assert.ok(getEl('compTitle2').textContent.includes('Toko Mau Habis'));
    assert.ok(getEl('compBody2').innerHTML.includes('KM-EXP'));

    // Tab Omzet aktif -> pendamping tidak menduplikasi Omzet, ganti ke Log + Toko Mau Habis
    ctx.pilihTab('omzet');
    assert.ok(getEl('compTitle1').textContent.includes('Log Aktivitas'));
    assert.ok(getEl('compTitle2').textContent.includes('Toko Mau Habis'));
    assert.ok(getEl('compBody2').innerHTML.includes('KM-EXP'));

    // Klik judul pendamping membuka tab penuhnya
    ctx.bukaTabPendamping(1);
    assert.equal(ctx.activeTab, 'log');
    ctx.bukaTabPendamping(2);
    assert.equal(ctx.activeTab, 'toko');
    assert.equal(ctx.currentStoreFilter, 'mau_habis');
  });

  await test('4. Menu titik tiga tertutup saat window resize dan saat kontainer mana pun digulir', () => {
    const { docListeners, winListeners, openMenus } = createAdminVm(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
    const m = makeFakeEl('menu1');
    m.open = true;
    openMenus.push(m);

    assert.ok((winListeners.get('resize') || []).length > 0, 'wajib ada listener window resize');
    winListeners.get('resize').forEach((fn) => fn({}));
    assert.equal(m.open, false, 'menu titik tiga wajib tertutup saat resize');

    m.open = true;
    assert.ok((docListeners.get('scroll') || []).length > 0, 'wajib ada capture listener scroll di document');
    docListeners.get('scroll').forEach((fn) => fn({ target: makeFakeEl('compBody1') }));
    assert.equal(m.open, false, 'menu titik tiga wajib tertutup saat kolom pendamping/kontainer mana pun digulir');
  });

  console.log(`\nHASIL paket-admin-ui-3: ${passed}/4 lulus`);
}

run().catch((err) => {
  console.error('GAGAL paket-admin-ui-3:', err);
  process.exit(1);
});
