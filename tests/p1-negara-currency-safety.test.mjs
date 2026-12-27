import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import {
  DEFAULT_SHOP_CURRENCY,
  DEFAULT_SHOP_NEGARA,
  DEFAULT_SHOP_TIMEZONE,
  addDaysYmd,
  formatCurrencyLabel,
  formatYmdInTz,
  getCurrencyForTimezone,
} from '../worker/helpers.mjs';
import {
  BACKUP_TIMEZONE,
  buildNewShopSettingsEntries,
  currencyInfoFromCode,
  getNegaraPreset,
  getShopCurrency,
  getShopEffectiveCurrencyInfo,
  getShopNegara,
  loadCoreShopSettings,
  seedDemoShopIfEmpty,
} from '../worker/toko.mjs';
import {
  checkAddonEligibility,
  formatHargaAddonLabel,
  getAddonPriceForCurrency,
  inferTierFromPaket,
  isEfakturEnabled,
  isFeatureAddonEnabled,
  isMyInvoisEnabled,
  normalizeTier,
} from '../worker/lisensi.mjs';
import { currencyFromNegaraKode, resolveOrderCurrency } from '../worker/pembayaran.mjs';
import { createShopSession } from '../worker/auth.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function createMockD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const norm = (v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v));
  const plain = (r) => (r && typeof r === 'object' ? { ...r } : null);
  const wrapStmt = (sql, bound = []) => ({
    sql,
    bound: bound.map(norm),
    bind(...args) {
      return wrapStmt(sql, args);
    },
    async first(col) {
      const row = plain(sqlite.prepare(sql).get(...bound.map(norm)));
      if (!row) return null;
      return col ? row[col] : row;
    },
    async all() {
      const results = sqlite.prepare(sql).all(...bound.map(norm)).map(plain);
      return { results, success: true };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...bound.map(norm));
      return { success: true, meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
    },
  });
  return {
    sqlite,
    DB: {
      prepare(sql) {
        return wrapStmt(sql);
      },
      async batch(stmts) {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const out = stmts.map((s) => {
            const info = sqlite.prepare(s.sql).run(...s.bound);
            return { success: true, meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
          });
          sqlite.exec('COMMIT');
          return out;
        } catch (err) {
          sqlite.exec('ROLLBACK');
          throw err;
        }
      },
    },
  };
}

function makeEnv(DB) {
  const store = new Map();
  const ADMIN_KV = {
    async get(k, type) {
      const v = store.get(k);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) {
      store.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    },
    async delete(k) {
      store.delete(k);
    },
    async list(opts = {}) {
      const prefix = opts.prefix || '';
      const keys = [];
      for (const name of store.keys()) {
        if (!prefix || name.startsWith(prefix)) keys.push({ name });
      }
      return { keys, list_complete: true };
    },
  };
  return {
    DB,
    ADMIN_KV,
    SESSION_SECRET: 'p1-test-secret-key-1234567890',
    ALLOW_LOOPBACK_ORIGIN: '1',
  };
}

test('P1.1: Tidak ada nilai awal Malaysia diam-diam di helpers & toko', async () => {
  assert.equal(DEFAULT_SHOP_NEGARA, '');
  assert.equal(DEFAULT_SHOP_CURRENCY, '');
  assert.equal(DEFAULT_SHOP_TIMEZONE, 'UTC');
  assert.equal(BACKUP_TIMEZONE, 'UTC');

  assert.equal(getCurrencyForTimezone(''), '');
  assert.equal(getCurrencyForTimezone('UTC'), '');
  assert.equal(getCurrencyForTimezone('Asia/Singapore'), '');
  assert.equal(getCurrencyForTimezone('Asia/Jakarta'), 'IDR');
  assert.equal(getCurrencyForTimezone('Asia/Kuala_Lumpur'), 'MYR');

  assert.equal(formatCurrencyLabel(''), '');
  assert.equal(formatCurrencyLabel('USD'), '');
  assert.equal(formatCurrencyLabel('IDR'), 'Rp');
  assert.equal(formatCurrencyLabel('MYR'), 'RM');

  assert.equal(getNegaraPreset(''), null);
  assert.equal(getNegaraPreset('SG'), null);
  assert.equal(currencyInfoFromCode(''), null);

  assert.throws(() => buildNewShopSettingsEntries('KM-KOSONG-1', ''), (err) => err && err.code === 'NEGARA_REQUIRED');

  const { DB, sqlite } = createMockD1();
  try {
    const env = makeEnv(DB);
    const now = new Date().toISOString();
    sqlite.prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('lic_kosong', 'KM-EMPTY-01', 'Warung Kosong', 'empty@test.com', '', 1, addDaysYmd(formatYmdInTz(new Date(), 'UTC'), 30), 'RM 29', 'bulanan', '', '', now, now);

    const neg = await getShopNegara(env, 'KM-EMPTY-01');
    assert.equal(neg.negara, '');
    assert.equal(neg.preset, null);
    assert.equal(neg.code, 'NEGARA_REQUIRED');

    const cur = await getShopCurrency(env, 'KM-EMPTY-01');
    assert.equal(cur, '');

    const curInfo = await getShopEffectiveCurrencyInfo(env, 'KM-EMPTY-01');
    assert.equal(curInfo.code, '');
    assert.equal(curInfo.source, 'missing');

    const core = await loadCoreShopSettings(env, 'KM-EMPTY-01');
    assert.equal(core.negara.negara, '');
    assert.equal(core.negara.code, 'NEGARA_REQUIRED');
    assert.equal(core.mata_uang.simbol, '');

    const emptyD1 = createMockD1();
    try {
      await assert.rejects(
        () => seedDemoShopIfEmpty(emptyD1.DB, async (p) => 'h_' + p, ''),
        (err) => err && err.code === 'NEGARA_REQUIRED'
      );
    } finally {
      emptyD1.sqlite.close();
    }
  } finally {
    sqlite.close();
  }
});

test('P1.2: e-Faktur dan MyInvois ditolak saat negara kosong atau tidak sesuai', () => {
  const today = formatYmdInTz(new Date(), 'UTC');
  const exp = addDaysYmd(today, 30);

  const lisKosong = { kode_warung: 'KM-E1', aktif: 1, tier: 'RM 29', sampai_tanggal: exp, negara: '' };
  const lisMy = { kode_warung: 'KM-M1', aktif: 1, tier: 'RM 29', sampai_tanggal: exp, negara: 'MY' };
  const lisId = { kode_warung: 'KM-I1', aktif: 1, tier: 'RM 29', sampai_tanggal: exp, negara: 'ID' };
  const lisProKosong = { kode_warung: 'KM-PK', aktif: 1, tier: 'RM 99', sampai_tanggal: exp, negara: '' };
  const lisTrialKosong = { kode_warung: 'KM-TK', aktif: 1, tier: 'TRIAL', sampai_tanggal: exp, negara: '' };

  // checkAddonEligibility menolak saat negara kosong maupun negara salah
  const efKosong = checkAddonEligibility(lisKosong, 'efaktur', {}, '', 'UTC');
  assert.equal(efKosong.ok, false);
  assert.equal(efKosong.code, 'NEGARA_REQUIRED');

  const miKosong = checkAddonEligibility(lisKosong, 'myinvois', {}, '', 'UTC');
  assert.equal(miKosong.ok, false);
  assert.equal(miKosong.code, 'NEGARA_REQUIRED');

  const efMy = checkAddonEligibility(lisMy, 'efaktur', {}, 'MY', 'UTC');
  assert.equal(efMy.ok, false);
  assert.equal(efMy.reason, 'negara_mismatch');

  const miId = checkAddonEligibility(lisId, 'myinvois', {}, 'ID', 'UTC');
  assert.equal(miId.ok, false);
  assert.equal(miId.reason, 'negara_mismatch');

  assert.equal(checkAddonEligibility(lisId, 'efaktur', {}, 'ID', 'UTC').ok, true);
  assert.equal(checkAddonEligibility(lisMy, 'myinvois', {}, 'MY', 'UTC').ok, true);

  // isFeatureAddonEnabled / isEfakturEnabled / isMyInvoisEnabled wajib false bila negara kosong atau salah
  assert.equal(isEfakturEnabled(lisKosong, { efaktur: true }, 'UTC', ''), false);
  assert.equal(isMyInvoisEnabled(lisKosong, { myinvois: true }, 'UTC', ''), false);
  assert.equal(isEfakturEnabled(lisProKosong, { efaktur: true }, 'UTC', ''), false);
  assert.equal(isMyInvoisEnabled(lisProKosong, { myinvois: true }, 'UTC', ''), false);
  assert.equal(isFeatureAddonEnabled(lisTrialKosong, {}, 'efaktur', 'UTC', true, ''), false);
  assert.equal(isFeatureAddonEnabled(lisTrialKosong, {}, 'myinvois', 'UTC', true, ''), false);
  assert.equal(isEfakturEnabled(lisMy, { efaktur: true }, 'UTC', 'MY'), false);
  assert.equal(isMyInvoisEnabled(lisId, { myinvois: true }, 'UTC', 'ID'), false);
  assert.equal(isEfakturEnabled(lisId, { efaktur: true }, 'UTC', 'ID'), true);
  assert.equal(isMyInvoisEnabled(lisMy, { myinvois: true }, 'UTC', 'MY'), true);
});

test('P1.3: Harga dan mata uang pembayaran tidak jatuh ke RM/MYR saat tidak jelas', async () => {
  assert.equal(getAddonPriceForCurrency('kasir', ''), 0);
  assert.equal(getAddonPriceForCurrency('kasir', 'USD'), 0);
  assert.equal(getAddonPriceForCurrency('kasir', 'IDR'), 45000);
  assert.equal(getAddonPriceForCurrency('kasir', 'MYR'), 15);

  assert.equal(formatHargaAddonLabel(15, ''), '');
  assert.equal(formatHargaAddonLabel(15, 'USD'), '');
  assert.equal(formatHargaAddonLabel(45000, 'IDR'), 'Rp45.000');
  assert.equal(formatHargaAddonLabel(15, 'MYR'), 'RM 15');

  assert.equal(currencyFromNegaraKode(''), '');
  assert.equal(currencyFromNegaraKode('SG'), '');
  assert.equal(currencyFromNegaraKode('ID'), 'IDR');
  assert.equal(currencyFromNegaraKode('MY'), 'MYR');

  const { DB, sqlite } = createMockD1();
  try {
    const env = makeEnv(DB);
    const now = new Date().toISOString();
    sqlite.prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('lic_no_neg', 'KM-NONEG-1', 'Tanpa Negara', 'noneg@test.com', '', 1, addDaysYmd(formatYmdInTz(new Date(), 'UTC'), 30), 'RM 29', 'bulanan', '', '', now, now);

    assert.equal(await resolveOrderCurrency(env, {}, 'KM-NONEG-1'), '');
    assert.equal(await resolveOrderCurrency(env, {}, ''), '');

    // Request perpanjang & addon pada warung tanpa negara harus ditolak NEGARA_REQUIRED
    const token = await createShopSession(env, { kode_warung: 'KM-NONEG-1', role: 'bos', nama: 'Bos' });
    const reqPrep = new Request('http://127.0.0.1:8787/api/perpanjang/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ kode_warung: 'KM-NONEG-1', paket: 'Starter Bulanan', tier: 'Starter', periode: 'bulanan' }),
    });
    const resPrep = await worker.fetch(reqPrep, env, { waitUntil() {} });
    const bodyPrep = await resPrep.json();
    assert.equal(resPrep.status, 400);
    assert.equal(bodyPrep.code, 'NEGARA_REQUIRED');

    const reqAddon = new Request('http://127.0.0.1:8787/api/addon/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ kode_warung: 'KM-NONEG-1', jenis_addon: 'kasir' }),
    });
    const resAddon = await worker.fetch(reqAddon, env, { waitUntil() {} });
    const bodyAddon = await resAddon.json();
    assert.equal(resAddon.status, 400);
    assert.equal(bodyAddon.code, 'NEGARA_REQUIRED');
  } finally {
    sqlite.close();
  }
});

test('P1.5: Cabang lintas negara tidak menyalin harga mentah RM menjadi Rp', async () => {
  const { DB, sqlite } = createMockD1();
  try {
    const env = makeEnv(DB);
    const now = new Date().toISOString();
    const exp = addDaysYmd(formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur'), 30);

    sqlite.prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('lic_induk_my', 'KM-MYINDUK', 'Induk MY', 'bos@induk.test', '', 1, exp, 'RM 99', 'bulanan', 5, 10, 5, 5, 60, 999999, 'MY', 'MYR', now, now);

    sqlite.prepare(
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('st_neg_induk', 'negara_KM-MYINDUK', JSON.stringify({ negara: 'MY', kode_hp: '60' }), now, now);
    sqlite.prepare(
      'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('dap_my_1', 'KM-MYINDUK', 'Dapur Utama', now, now);
    sqlite.prepare(
      'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('mn_my_1', 'KM-MYINDUK', 'Nasi Lemak', 15, 7, 'Dapur Utama', 'Makanan', 10, 0, '', now, now);

    const token = await createShopSession(env, { kode_warung: 'KM-MYINDUK', role: 'bos', nama: 'Bos' });

    // Tanpa konfirmasi harus ditolak 400
    const resNoConfirm = await worker.fetch(new Request('http://127.0.0.1:8787/api/cabang/buat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ kode_warung: 'KM-MYINDUK', nama_cabang: 'Cabang ID', negara: 'ID' }),
    }), env, { waitUntil() {} });
    const bodyNoConfirm = await resNoConfirm.json();
    assert.equal(resNoConfirm.status, 400);
    assert.equal(bodyNoConfirm.code, 'CABANG_LINTAS_NEGARA_PERLU_KONFIRMASI');
    assert.equal(bodyNoConfirm.harga_disalin, false);

    // Dengan konfirmasi tetap TIDAK boleh menyalin harga mentah RM 15 -> Rp 15
    const resConfirm = await worker.fetch(new Request('http://127.0.0.1:8787/api/cabang/buat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ kode_warung: 'KM-MYINDUK', nama_cabang: 'Cabang ID', negara: 'ID', konfirmasi_lintas_negara: true }),
    }), env, { waitUntil() {} });
    const bodyConfirm = await resConfirm.json();
    assert.equal(resConfirm.status, 200);
    assert.equal(bodyConfirm.ok, true);
    assert.equal(bodyConfirm.lintas_negara, true);
    assert.equal(bodyConfirm.harga_disalin, false);
    assert.equal(bodyConfirm.perlu_isi_harga, true);

    const cabangKode = bodyConfirm.cabang.kode_warung;
    const copiedMenu = sqlite.prepare('SELECT nama, harga, modal FROM menus WHERE kedai = ?').get(cabangKode);
    assert.equal(copiedMenu.nama, 'Nasi Lemak');
    assert.equal(copiedMenu.harga, 0);
    assert.equal(copiedMenu.modal, 0);

    // Cabang senegara tetap menyalin harga
    const resSame = await worker.fetch(new Request('http://127.0.0.1:8787/api/cabang/buat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ kode_warung: 'KM-MYINDUK', nama_cabang: 'Cabang MY 2', negara: 'MY' }),
    }), env, { waitUntil() {} });
    const bodySame = await resSame.json();
    assert.equal(resSame.status, 200);
    assert.equal(bodySame.harga_disalin, true);
    const sameMenu = sqlite.prepare('SELECT harga, modal FROM menus WHERE kedai = ?').get(bodySame.cabang.kode_warung);
    assert.equal(sameMenu.harga, 15);
    assert.equal(sameMenu.modal, 7);
  } finally {
    sqlite.close();
  }
});

test('P1.4 & P1.6: Nama paket pakai Starter/Business/Pro & layar depan bebas fallback Malaysia', () => {
  assert.equal(normalizeTier('Starter'), 'RM 29');
  assert.equal(normalizeTier('Business'), 'RM 59');
  assert.equal(normalizeTier('Pro'), 'RM 99');
  assert.equal(inferTierFromPaket('Starter Bulanan'), 'RM 29');
  assert.equal(inferTierFromPaket('Business Tahunan (Bayar 10 Dapat 12)'), 'RM 59');
  assert.equal(inferTierFromPaket('Pro Bulanan'), 'RM 99');

  const perpanjang = fs.readFileSync(path.join(ROOT, 'perpanjang.html'), 'utf8');
  assert.ok(!/<html\s+lang=["']ms["']/i.test(perpanjang), 'perpanjang.html tidak boleh default lang="ms"');
  assert.ok(!perpanjang.includes("timeZone: 'Asia/Kuala_Lumpur'"), 'perpanjang.html tidak boleh fallback Asia/Kuala_Lumpur');
  assert.ok(!perpanjang.includes("ajukan('RM 29 Bulanan'"), 'perpanjang.html tidak boleh pakai nama paket RM 29');
  assert.ok(!perpanjang.includes("ajukan('RM 59 Bulanan'"), 'perpanjang.html tidak boleh pakai nama paket RM 59');
  assert.ok(!perpanjang.includes("ajukan('RM 99 Bulanan'"), 'perpanjang.html tidak boleh pakai nama paket RM 99');
  assert.ok(perpanjang.includes("ajukan('Starter Bulanan',30,'Starter','bulanan')"));
  assert.ok(perpanjang.includes("ajukan('Business Bulanan',30,'Business','bulanan')"));
  assert.ok(perpanjang.includes("ajukan('Pro Bulanan',30,'Pro','bulanan')"));

  const tambahan = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  assert.ok(!tambahan.includes("var TIER_AKTIF = 'RM 29';"));
  assert.ok(!tambahan.includes("if(CURRENCY === 'MYR') return t || 'RM 29';"));
  assert.ok(!tambahan.includes("if(NEGARA_LISENSI && NEGARA_LISENSI !== 'MY')"));
  assert.ok(!tambahan.includes("if(NEGARA_LISENSI && NEGARA_LISENSI !== 'ID')"));
  assert.ok(tambahan.includes("if(NEGARA_LISENSI !== 'MY')"));
  assert.ok(tambahan.includes("if(NEGARA_LISENSI !== 'ID')"));

  const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  assert.ok(!bosJs.includes("? tzWarung() : 'Asia/Kuala_Lumpur'"));
  assert.ok(!bosJs.includes("timeZone: 'Asia/Kuala_Lumpur'"));
  assert.ok(!bosJs.includes("if(j === 'myinvois' && neg && neg !== 'MY')"));
  assert.ok(!bosJs.includes("if(j === 'efaktur' && neg && neg !== 'ID')"));
  assert.ok(!bosJs.includes("(RM 5 / Rp15.000 per bulan)"));

  const bayar = fs.readFileSync(path.join(ROOT, 'bayar-lisensi.js'), 'utf8');
  assert.ok(!bayar.includes("refOrd.mata_uang || 'MYR'"));

  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  assert.ok(!kasirJs.includes("? window.getTimezoneWarung(KODE) : 'Asia/Kuala_Lumpur'"));

  const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');
  assert.ok(!menuHtml.includes("window.localeNegaraWarung(typeof KODE!=='undefined'?KODE:''):'en-MY'"));

  const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
  assert.ok(!/\|\|\s*'MYR'/.test(adminHtml), 'admin_perpanjang.html tidak boleh fallback || MYR');
});
