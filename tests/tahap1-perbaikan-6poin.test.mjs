import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import worker from '../worker.mjs';
import {
  ADDON_PRICES_RM,
  ADDON_PRICES_IDR,
  MAX_KIOSK_QUOTA,
  getEffectiveKioskQuota,
  isFeatureAddonEnabled,
  computeActiveAddons,
  checkAddonEligibility,
} from '../worker/lisensi.mjs';
import {
  getShopEffectiveCurrencyInfo,
  adminUnlockAndChangeCurrency,
} from '../worker/toko.mjs';
import {
  getOrderExpectedAmount,
  enrichPaymentRow,
  rejectPerpanjangOrder,
  rejectAddonOrder,
  cancelPendingPaymentOrder,
  markPaymentFinalVerified,
  revokeAutoApprovedOrder,
  PAYMENT_STATUS,
  savePaymentMeta,
} from '../worker/pembayaran.mjs';
import { createShopSession } from '../worker/auth.mjs';
import { formatYmdInTz, addDaysYmd, DEFAULT_SHOP_TIMEZONE } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createMockD1(sqlite) {
  function makeStmt(sql, boundArgs = []) {
    return {
      bind(...args) { return makeStmt(sql, args); },
      async first(col) {
        const row = sqlite.prepare(sql).get(...boundArgs);
        if (!row) return null;
        return col ? row[col] : { ...row };
      },
      async all() {
        const rows = sqlite.prepare(sql).all(...boundArgs);
        return { success: true, results: rows.map((r) => ({ ...r })) };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...boundArgs);
        return { success: true, meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
      },
    };
  }
  return {
    prepare(sql) { return makeStmt(sql); },
    async batch(stmts) {
      const out = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of stmts) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql) { sqlite.exec(sql); },
  };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  const migDir = path.join(ROOT, 'migrations');
  for (const f of fs.readdirSync(migDir).filter((n) => n.endsWith('.sql')).sort()) {
    sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
  const kvStore = new Map();
  const mockKv = {
    async get(k, opts) {
      const v = kvStore.has(k) ? kvStore.get(k) : null;
      if (v === null) return null;
      return opts === 'json' || opts?.type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { kvStore.set(k, String(v)); },
    async delete(k) { kvStore.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const name of kvStore.keys()) {
        if (!prefix || name.startsWith(prefix)) keys.push({ name });
      }
      return { keys, list_complete: true };
    },
  };
  const env = {
    DB: createMockD1(sqlite),
    ADMIN_KV: mockKv,
    ADMIN_PASSWORD: 'admin-password-test',
    ASSETS: { fetch: async () => new Response('OK', { status: 200 }) },
  };
  return { sqlite, env };
}

function seedLicense(sqlite, {
  kode,
  tier = 'RM 29',
  sampai,
  aktif = 1,
  negara = 'MY',
  mata_uang = 'MYR',
  max_kiosk = 0,
  status = 'aktif',
  addon_expires_json = '',
}) {
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal,
      tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, max_kiosk, katalog, status, induk_kode, negara, mata_uang,
      addon_expires_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, '', ?, ?, ?, 'bulanan', '', 1, 3, 3, 3, 30, 300, ?, 0, ?, '', ?, ?, ?, ?, ?)
  `).run('lic_' + kode, kode, 'Warung ' + kode, kode.toLowerCase() + '@test.local', aktif, sampai, tier, max_kiosk, status, negara, mata_uang, addon_expires_json, now, now);
}

function setSetting(sqlite, key, obj) {
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('st_' + key, key, JSON.stringify(obj), now, now);
}

async function callApi(env, pathname, body, { token = '', adminToken = '' } = {}) {
  const req = new Request('https://test.local' + pathname, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Shop-Token': token } : {}),
      ...(adminToken ? { Authorization: 'Bearer ' + adminToken } : {}),
    },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Poin 1: getEffectiveKioskQuota, isFeatureAddonEnabled, dan computeActiveAddons selaras dengan TRIAL aktif & expired', () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 10);
  const past = addDaysYmd(today, -1);

  const trialAktif = { kode_warung: 'TR-OK', tier: 'TRIAL', aktif: 1, status: 'aktif', sampai_tanggal: future, max_kiosk: 0, negara: 'MY' };
  assert.equal(getEffectiveKioskQuota(trialAktif, DEFAULT_SHOP_TIMEZONE), MAX_KIOSK_QUOTA);
  assert.equal(isFeatureAddonEnabled(trialAktif, {}, 'layar_status', DEFAULT_SHOP_TIMEZONE, true, 'MY'), true);
  assert.equal(isFeatureAddonEnabled(trialAktif, {}, 'kiosk', DEFAULT_SHOP_TIMEZONE, true, 'MY'), true);
  const addonsTrialAktif = computeActiveAddons(trialAktif, {}, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(addonsTrialAktif.fitur.kiosk, true);
  assert.equal(addonsTrialAktif.fitur.layar_status, true);
  assert.equal(addonsTrialAktif.kuota.kiosk_aktif, MAX_KIOSK_QUOTA);

  const trialHabis = { ...trialAktif, kode_warung: 'TR-EXP', sampai_tanggal: past };
  assert.equal(getEffectiveKioskQuota(trialHabis, DEFAULT_SHOP_TIMEZONE), 0);
  assert.equal(isFeatureAddonEnabled(trialHabis, { layar_status: true }, 'layar_status', DEFAULT_SHOP_TIMEZONE, true, 'MY'), false);
  const addonsTrialHabis = computeActiveAddons(trialHabis, { layar_status: true }, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(addonsTrialHabis.fitur.kiosk, false);
  assert.equal(addonsTrialHabis.fitur.layar_status, false);
  assert.equal(addonsTrialHabis.kuota.kiosk_aktif, 0);

  // Pro RM 99 tetap berbayar untuk Kiosk dan Layar Status
  const proTanpaAddon = { kode_warung: 'PRO-0', tier: 'RM 99', aktif: 1, status: 'aktif', sampai_tanggal: future, max_kiosk: 0, negara: 'MY' };
  assert.equal(getEffectiveKioskQuota(proTanpaAddon, DEFAULT_SHOP_TIMEZONE), 0);
  assert.equal(isFeatureAddonEnabled(proTanpaAddon, {}, 'layar_status', DEFAULT_SHOP_TIMEZONE, true, 'MY'), false);
  const addonsPro = computeActiveAddons(proTanpaAddon, {}, DEFAULT_SHOP_TIMEZONE, 'MY');
  assert.equal(addonsPro.fitur.kiosk, false);
  assert.equal(addonsPro.fitur.layar_status, false);
  assert.equal(addonsPro.kuota.kiosk_aktif, 0);
});

test('Poin 2: getShopEffectiveCurrencyInfo & computeShopsOmzetSummaryBatch (ringkasan pemilik) prioritaskan licenses.negara', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 20);
    seedLicense(sqlite, { kode: 'CUR-ID', tier: 'RM 59', sampai: future, negara: 'ID', mata_uang: 'IDR' });
    setSetting(sqlite, 'mata_uang_CUR-ID', { simbol: 'RM', sen: '2' });

    const infoId = await getShopEffectiveCurrencyInfo(env, 'CUR-ID');
    assert.equal(infoId.code, 'IDR');
    assert.equal(infoId.source, 'license');

    // Warung lama tanpa licenses.negara fallback ke settings.negara lalu settings.mata_uang
    seedLicense(sqlite, { kode: 'CUR-LEG1', tier: 'RM 29', sampai: future, negara: '', mata_uang: '' });
    setSetting(sqlite, 'negara_CUR-LEG1', { negara: 'ID' });
    setSetting(sqlite, 'mata_uang_CUR-LEG1', { simbol: 'RM', sen: '2' });
    const infoLeg1 = await getShopEffectiveCurrencyInfo(env, 'CUR-LEG1');
    assert.equal(infoLeg1.code, 'IDR');
    assert.equal(infoLeg1.source, 'negara_setting');

    seedLicense(sqlite, { kode: 'CUR-LEG2', tier: 'RM 29', sampai: future, negara: '', mata_uang: '' });
    setSetting(sqlite, 'mata_uang_CUR-LEG2', { simbol: 'Rp', sen: '0' });
    const infoLeg2 = await getShopEffectiveCurrencyInfo(env, 'CUR-LEG2');
    assert.equal(infoLeg2.code, 'IDR');
    assert.equal(infoLeg2.source, 'setting');

    // Cek computeShopsOmzetSummaryBatch lewat /api/cabang/ringkasan (bos dengan >= 2 toko)
    sqlite.prepare(`
      INSERT INTO licenses (
        id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal,
        tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
        max_meja, max_menu, max_kiosk, katalog, status, induk_kode, negara, mata_uang,
        addon_expires_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, '', 1, ?, 'RM 29', 'bulanan', '', 1, 1, 2, 2, 15, 100, 0, 0, 'aktif', 'CUR-ID', 'MY', 'MYR', '', ?, ?)
    `).run('lic_CUR-MY2', 'CUR-MY2', 'Cabang MY', 'cur-id@test.local', future, new Date().toISOString(), new Date().toISOString());
    setSetting(sqlite, 'mata_uang_CUR-MY2', { simbol: 'Rp', sen: '0' });

    const tokBos = await createShopSession(env, { kode_warung: 'CUR-ID', peran: 'bos', nama: 'Bos' });
    const ringRes = await callApi(env, '/api/cabang/ringkasan', { kode_warung: 'CUR-ID' }, { token: tokBos });
    assert.equal(ringRes.status, 200, JSON.stringify(ringRes));
    const tokoList = ringRes.data.toko || [];
    const tokoId = tokoList.find((t) => String(t.kode_warung || t.kode).toUpperCase() === 'CUR-ID');
    const tokoMy = tokoList.find((t) => String(t.kode_warung || t.kode).toUpperCase() === 'CUR-MY2');
    assert.ok(tokoId, 'CUR-ID harus ada di ringkasan cabang');
    assert.ok(tokoMy, 'CUR-MY2 harus ada di ringkasan cabang');
    assert.equal(String(tokoId.currency || tokoId.mata_uang || '').toUpperCase(), 'IDR');
    assert.equal(String(tokoMy.currency || tokoMy.mata_uang || '').toUpperCase(), 'MYR');
  } finally {
    sqlite.close();
  }
});

test('Poin 3: adminUnlockAndChangeCurrency dan POST /api/admin/currency/unlock dikunci 409 MATA_UANG_LOCKED', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 20);
    seedLicense(sqlite, { kode: 'LOCK-ADM', tier: 'RM 29', sampai: future, negara: 'MY', mata_uang: 'MYR' });
    setSetting(sqlite, 'mata_uang_LOCK-ADM', { simbol: 'RM', sen: '2' });

    const direct = await adminUnlockAndChangeCurrency(env, {
      kode: 'LOCK-ADM',
      simbol: 'Rp',
      sen: '0',
      alasan: 'Coba ubah langsung',
      oleh: 'Admin',
    });
    assert.equal(direct.ok, false);
    assert.equal(direct.status, 409);
    assert.equal(direct.code, 'MATA_UANG_LOCKED');

    const loginRes = await callApi(env, '/api/admin/login', { password: 'admin-password-test' });
    const admToken = loginRes.data.token;
    const httpRes = await callApi(env, '/api/admin/currency/unlock', {
      kode_warung: 'LOCK-ADM',
      simbol: 'Rp',
      sen: '0',
      alasan: 'Coba lewat HTTP',
    }, { adminToken: admToken });
    assert.equal(httpRes.status, 409);
    assert.equal(httpRes.data.ok, false);
    assert.equal(httpRes.data.code, 'MATA_UANG_LOCKED');

    const stored = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('mata_uang_LOCK-ADM').value);
    assert.deepEqual(stored, { simbol: 'RM', sen: '2' });
  } finally {
    sqlite.close();
  }
});

test('Poin 4: worker/pembayaran.mjs memakai zona waktu toko (bukan RESIT_TIMEZONE tunggal Asia/Kuala_Lumpur)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'worker/pembayaran.mjs'), 'utf8');
  assert.equal(/RESIT_TIMEZONE/.test(src), false, 'RESIT_TIMEZONE tunggal harus dihapus');
  assert.equal(/getShopTimezone\(env,\s*kode\)/.test(src), true, 'Harus memanggil getShopTimezone(env, kode) saat cek tanggal resit');
});

test('Poin 5: efaktur tidak punya angka cadangan RM 5 di lisensi/tambahan, tetapi tetap bisa dibeli toko ID Rp 15.000', async () => {
  assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, 'efaktur'), false);
  assert.equal(ADDON_PRICES_IDR.efaktur, 15000);

  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  const btnMatch = tambahanHtml.match(/<button[^>]*id="btnAddonEfaktur"[\s\S]*?<\/button>/);
  assert.ok(btnMatch, 'Tombol btnAddonEfaktur harus ada');
  assert.equal(/data-rm=/.test(btnMatch[0]), false, 'btnAddonEfaktur tidak boleh punya data-rm');
  assert.equal(/RM\s*5/.test(btnMatch[0]), false, 'btnAddonEfaktur tidak boleh punya cadangan RM 5');
  assert.equal(/data-idr="15000"/.test(btnMatch[0]), true);

  // Uji render label di bayar-lisensi.js untuk elemen hanya data-idr
  const bayarJs = fs.readFileSync(path.join(ROOT, 'bayar-lisensi.js'), 'utf8');
  const efSpan = {
    textContent: '-',
    hasAttribute: (k) => k === 'data-idr',
    getAttribute: (k) => (k === 'data-idr' ? '15000' : null),
  };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    document: {
      getElementById: () => null,
      querySelectorAll: (sel) => (sel === '.harga-display[data-idr]:not([data-rm])' ? [efSpan] : []),
      addEventListener: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: { onLine: true },
    location: { href: 'http://localhost/tambahan.html' },
    addEventListener: () => {},
    TT: (_k, fb) => fb,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bayarJs, ctx);
  ctx.setMataUangAktif('IDR');
  ctx.updateSemuaHargaTampilan();
  assert.equal(efSpan.textContent, 'Rp15.000');
  ctx.setMataUangAktif('MYR');
  ctx.updateSemuaHargaTampilan();
  assert.equal(efSpan.textContent, '-');

  // Uji checkAddonEligibility + POST /api/addon/request untuk warung ID paket Starter (RM 29)
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 20);
    seedLicense(sqlite, { kode: 'EFK-ID', tier: 'RM 29', sampai: future, negara: 'ID', mata_uang: 'IDR' });
    const lis = { kode_warung: 'EFK-ID', tier: 'RM 29', aktif: 1, status: 'aktif', sampai_tanggal: future, negara: 'ID' };
    const elig = checkAddonEligibility(lis, 'efaktur', {}, 'ID', 'Asia/Jakarta');
    assert.equal(elig.ok, true, JSON.stringify(elig));

    const tok = await createShopSession(env, { kode_warung: 'EFK-ID', peran: 'bos', nama: 'Bos ID' });
    const reqRes = await callApi(env, '/api/addon/request', { kode_warung: 'EFK-ID', jenis_addon: 'efaktur' }, { token: tok });
    assert.equal(reqRes.status, 200, JSON.stringify(reqRes));
    assert.equal(reqRes.data.mata_uang, 'IDR');
    assert.equal(reqRes.data.harga_paket_tampilan, 15000);
    assert.equal(reqRes.data.harga_rm, 0);
  } finally {
    sqlite.close();
  }
});

test('Poin 6: meta.mata_uang kosong membaca licenses.negara (tidak jatuh diam-diam ke MYR untuk warung ID)', async () => {
  // Helper sinkron
  const amtId = getOrderExpectedAmount({ paket: 'RM 59 (Bulanan)' }, 'perpanjang', '', 'ID');
  assert.equal(amtId.mataUang, 'IDR');
  assert.equal(amtId.expectedCurrency, 'Rp');
  assert.equal(amtId.hargaValidasi, 177000);

  const rowId = enrichPaymentRow(
    { id: 'r1', kode_warung: 'ID-1', paket: 'RM 29 (Bulanan)', status: PAYMENT_STATUS.WAITING_PAYMENT },
    'perpanjang',
    { nomor_pesanan: 'ORD-1' },
    'Warung ID',
    'ID'
  );
  assert.equal(rowId.mata_uang, 'IDR');

  // Helper async audit log
  const { sqlite, env } = createEnv();
  try {
    const now = new Date().toISOString();
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 20);
    seedLicense(sqlite, { kode: 'PM-ID', tier: 'RM 29', sampai: future, negara: 'ID', mata_uang: 'IDR' });

    // 1. rejectPerpanjangOrder tanpa meta.mata_uang -> audit log IDR
    sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('p_rej', 'PM-ID', 'a@test.local', 'RM 29 (Bulanan)', PAYMENT_STATUS.WAITING_VERIFICATION, '', now, now);
    await savePaymentMeta(env, 'perpanjang', 'p_rej', { reqId: 'p_rej', type: 'perpanjang', kode_warung: 'PM-ID', status: PAYMENT_STATUS.WAITING_VERIFICATION, paket: 'RM 29 (Bulanan)', harga_paket: 29, jumlah_dibayar: 87000 });
    const rRejPerp = await rejectPerpanjangOrder(env, { reqId: 'p_rej', alasan: 'Tidak cocok', oleh: 'Admin' });
    assert.equal(rRejPerp.ok, true, JSON.stringify(rRejPerp));

    // 2. rejectAddonOrder tanpa meta.mata_uang -> audit log IDR
    sqlite.prepare('INSERT INTO addon_requests (id, kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?)')
      .run('a_rej', 'PM-ID', 'a@test.local', 'layar_status', 'Fitur Layar Status', PAYMENT_STATUS.WAITING_VERIFICATION, '', now, now);
    await savePaymentMeta(env, 'addon', 'a_rej', { reqId: 'a_rej', type: 'addon', kode_warung: 'PM-ID', status: PAYMENT_STATUS.WAITING_VERIFICATION, paket: 'Fitur Layar Status', harga_paket: 15, jumlah_dibayar: 45000 });
    const rRejAdd = await rejectAddonOrder(env, { rowId: 'a_rej', alasan: 'Bukti buram', oleh: 'Admin' });
    assert.equal(rRejAdd.ok, true, JSON.stringify(rRejAdd));

    // 3. cancelPendingPaymentOrder tanpa meta.mata_uang -> audit log IDR
    sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('p_can', 'PM-ID', 'a@test.local', 'RM 29 (Bulanan)', PAYMENT_STATUS.WAITING_PAYMENT, '', now, now);
    await savePaymentMeta(env, 'perpanjang', 'p_can', { reqId: 'p_can', type: 'perpanjang', kode_warung: 'PM-ID', status: PAYMENT_STATUS.WAITING_PAYMENT, paket: 'RM 29 (Bulanan)', harga_paket: 29 });
    const rCan = await cancelPendingPaymentOrder(env, { type: 'perpanjang', reqId: 'p_can', kode: 'PM-ID', oleh: 'Bos' });
    assert.equal(rCan.ok, true, JSON.stringify(rCan));

    // 4. markPaymentFinalVerified tanpa meta.mata_uang -> audit log IDR
    sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('p_ver', 'PM-ID', 'a@test.local', 'RM 29 (Bulanan)', PAYMENT_STATUS.ACTIVE, '', now, now);
    await savePaymentMeta(env, 'perpanjang', 'p_ver', { reqId: 'p_ver', type: 'perpanjang', kode_warung: 'PM-ID', status: PAYMENT_STATUS.ACTIVE, ai_status: 'lulus_otomatis', paket: 'RM 29 (Bulanan)', harga_paket: 29, jumlah_dibayar: 87000 });
    const rVer = await markPaymentFinalVerified(env, { type: 'perpanjang', reqId: 'p_ver', oleh: 'Admin', catatan: 'OK' });
    assert.equal(rVer.ok, true, JSON.stringify(rVer));

    // 5. revokeAutoApprovedOrder tanpa meta.mata_uang -> audit log IDR
    sqlite.prepare('INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('p_rev', 'PM-ID', 'a@test.local', 'RM 29 (Bulanan)', PAYMENT_STATUS.ACTIVE, '', now, now);
    await savePaymentMeta(env, 'perpanjang', 'p_rev', { reqId: 'p_rev', type: 'perpanjang', kode_warung: 'PM-ID', status: PAYMENT_STATUS.ACTIVE, ai_status: 'lulus_otomatis', paket: 'RM 29 (Bulanan)', harga_paket: 29, jumlah_dibayar: 87000, sebelum_aktif: 1, sebelum_sampai: today, sebelum_tier: 'RM 29', sebelum_periode: 'bulanan' });
    const rRev = await revokeAutoApprovedOrder(env, { type: 'perpanjang', reqId: 'p_rev', alasan: 'Mutasi palsu', oleh: 'Admin' });
    assert.equal(rRev.ok, true, JSON.stringify(rRev));

    const logs = sqlite.prepare('SELECT aksi, detail FROM logs WHERE kedai = ?').all('PM-ID');
    assert.equal(logs.length >= 5, true, 'Harus ada minimal 5 log pembayaran');
    for (const l of logs) {
      const det = JSON.parse(l.detail);
      assert.equal(det.mata_uang, 'IDR', `Audit log ${l.aksi} harus mencatat IDR, bukan ${det.mata_uang}`);
    }
  } finally {
    sqlite.close();
  }
});
