import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TIER_QUOTAS,
  ADDON_PRICES_RM,
  ADDON_PRICES_IDR,
  checkAddonEligibility,
  checkKioskAccess,
  checkLayarStatusAccess,
  computeActiveAddons,
  isFeatureAddonEnabled,
  isKatalogEnabled,
} from '../worker/lisensi.mjs';
import { addDaysYmd, DEFAULT_SHOP_TIMEZONE, formatYmdInTz } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Test 1: Kuota TRIAL sama persis dengan kuota Pro (RM 99) tanpa satu pun lebih besar', () => {
  const trial = TIER_QUOTAS['TRIAL'];
  const pro = TIER_QUOTAS['RM 99'];

  assert.equal(trial.harga_bulanan, 0);
  assert.equal(trial.harga_tahunan, 0);
  assert.equal(trial.max_kasir, pro.max_kasir);
  assert.equal(trial.max_pelayan, pro.max_pelayan);
  assert.equal(trial.max_dapur, pro.max_dapur);
  assert.equal(trial.max_staf_dapur, pro.max_staf_dapur);
  assert.equal(trial.max_meja, pro.max_meja);
  assert.equal(trial.max_menu, pro.max_menu);
  assert.equal(trial.max_kiosk, pro.max_kiosk);
  assert.equal(trial.katalog, pro.katalog);

  for (const col of ['max_kasir', 'max_pelayan', 'max_dapur', 'max_staf_dapur', 'max_meja', 'max_menu', 'max_kiosk']) {
    assert.ok(trial[col] <= pro[col], `Kuota TRIAL ${col} tidak boleh lebih besar dari Pro`);
  }

  // Pastikan jalur pendaftaran TRIAL baru di worker.mjs memakai kuota yang sama (1, 7, 4, 4, 60, 999999).
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker.mjs'), 'utf8');
  assert.match(workerSrc, /'TRIAL',\s*'bulanan',\s*'',\s*1,\s*7,\s*4,\s*4,\s*60,\s*999999,\s*1,\s*'aktif'/);
});

test('Test 2: TRIAL tetap max_kiosk 0 dan checkKioskAccess menolak TRIAL', async () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 10);
  const lisTrial = {
    kode_warung: 'KM-TR-KIO',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: future,
    max_kiosk: 0,
    addon_expires_json: '',
  };

  assert.equal(TIER_QUOTAS['TRIAL'].max_kiosk, 0);
  const elig = checkAddonEligibility(lisTrial, 'kiosk', {}, 'MY', DEFAULT_SHOP_TIMEZONE);
  assert.equal(elig.ok, false);
  assert.equal(elig.status, 403);
  assert.equal(elig.reason, 'TRIAL_TIDAK_PERLU_BELI');

  const res = await checkKioskAccess(null, 'KM-TR-KIO', 'Kiosk1', { lisensi: lisTrial, tz: DEFAULT_SHOP_TIMEZONE });
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.meja, 'Kiosk1');
});

test('Test 3: Warung TRIAL aktif tetap dapat Katalog gratis', () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 10);
  const lisTrialAct = {
    kode_warung: 'KM-TR-KAT1',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: future,
    katalog: 1,
  };
  assert.equal(isKatalogEnabled(lisTrialAct, DEFAULT_SHOP_TIMEZONE), true);
  assert.equal(computeActiveAddons(lisTrialAct, {}, DEFAULT_SHOP_TIMEZONE, 'MY').fitur.katalog, true);

  // Bentuk baris mentah aktif: 1 juga tetap dianggap aktif
  assert.equal(isKatalogEnabled({ ...lisTrialAct, aktif: 1 }, DEFAULT_SHOP_TIMEZONE), true);
  // Batas hari ini masih aktif
  assert.equal(isKatalogEnabled({ ...lisTrialAct, sampai_tanggal: today }, DEFAULT_SHOP_TIMEZONE), true);
});

test('Test 4: Warung TRIAL habis -> isKatalogEnabled langsung return false walau katalog: 1', () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const past = addDaysYmd(today, -1);

  assert.equal(isKatalogEnabled({
    kode_warung: 'KM-TR-EXP1',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: past,
    katalog: 1,
  }, DEFAULT_SHOP_TIMEZONE), false);

  assert.equal(isKatalogEnabled({
    kode_warung: 'KM-TR-EXP2',
    tier: 'TRIAL',
    aktif: 1,
    status: 'aktif',
    sampai_tanggal: past,
    katalog: 1,
  }, DEFAULT_SHOP_TIMEZONE), false);

  assert.equal(isKatalogEnabled({
    kode_warung: 'KM-TR-OFF',
    tier: 'TRIAL',
    aktif: false,
    status: 'aktif',
    sampai_tanggal: addDaysYmd(today, 5),
    katalog: 1,
  }, DEFAULT_SHOP_TIMEZONE), false);

  assert.equal(isKatalogEnabled({
    kode_warung: 'KM-TR-SET',
    tier: 'TRIAL',
    aktif: true,
    status: 'setup',
    sampai_tanggal: addDaysYmd(today, 5),
    katalog: 1,
  }, DEFAULT_SHOP_TIMEZONE), false);
});

test('Test 5: Warung Pro (RM 99) aktif tetap dapat Katalog gratis', () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const lisPro = {
    kode_warung: 'KM-PRO-KAT',
    tier: 'RM 99',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: addDaysYmd(today, 20),
    katalog: 1,
  };
  assert.equal(isKatalogEnabled(lisPro, DEFAULT_SHOP_TIMEZONE), true);
  assert.equal(computeActiveAddons(lisPro, {}, DEFAULT_SHOP_TIMEZONE, 'MY').fitur.katalog, true);
});

test('Test 6: Layar Status tetap wajib beli (tidak gratis) di TRIAL maupun Pro (RM 99)', async () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 12);

  assert.equal(ADDON_PRICES_RM.layar_status, 15);
  assert.equal(ADDON_PRICES_IDR.layar_status, 45000);

  for (const tier of ['TRIAL', 'RM 99']) {
    const lis = {
      kode_warung: 'KM-LYR-' + tier.replace(/\s+/g, ''),
      tier,
      aktif: true,
      status: 'aktif',
      sampai_tanggal: future,
      addon_expires_json: '',
    };
    assert.equal(isFeatureAddonEnabled(lis, {}, 'layar_status', DEFAULT_SHOP_TIMEZONE, true, 'MY'), tier === 'TRIAL');
    const acc = await checkLayarStatusAccess(null, lis.kode_warung, {
      lisensi: lis,
      addonSettingsObj: {},
      tz: DEFAULT_SHOP_TIMEZONE,
    });
    if (tier === 'TRIAL') {
      assert.equal(acc.ok, true);
      assert.equal(acc.status, 200);
    } else {
      assert.equal(acc.ok, false);
      assert.equal(acc.status, 403);
      assert.equal(acc.code, 'LAYAR_ADDON_TIDAK_AKTIF');
    }

    const elig = checkAddonEligibility(lis, 'layar_status', {}, 'MY', DEFAULT_SHOP_TIMEZONE);
    if (tier === 'TRIAL') {
      assert.equal(elig.ok, false);
      assert.equal(elig.status, 403);
      assert.equal(elig.reason, 'TRIAL_TIDAK_PERLU_BELI');
    } else {
      assert.equal(elig.ok, true, `Tier ${tier} harus tetap boleh membeli add-on layar_status`);
    }
  }
});
