// worker/lisensi.mjs - License constants, status/quota helpers, and D1 license queries extracted from worker.mjs
import { DEFAULT_SHOP_TIMEZONE, computeDaysDiffYmd, formatYmdInTz } from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { invalidateShopLicenseCache } from './cache.mjs';
import { getShopNegara, getShopTimezone } from './toko.mjs';

const MAX_KIOSK_QUOTA = 10;

const TIER_QUOTAS = {
  'TRIAL': { tier: 'TRIAL', harga_bulanan: 0, harga_tahunan: 0, max_kasir: 1, max_pelayan: 7, max_dapur: 4, max_staf_dapur: 4, max_meja: 60, max_menu: 999999, max_kiosk: 0, katalog: 1 },
  'RM 29': { tier: 'RM 29', harga_bulanan: 29, harga_tahunan: 290, max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, max_kiosk: 0, katalog: 0 },
  'RM 59': { tier: 'RM 59', harga_bulanan: 59, harga_tahunan: 590, max_kasir: 1, max_pelayan: 3, max_dapur: 3, max_staf_dapur: 3, max_meja: 30, max_menu: 300, max_kiosk: 0, katalog: 0 },
  'RM 99': { tier: 'RM 99', harga_bulanan: 99, harga_tahunan: 990, max_kasir: 1, max_pelayan: 7, max_dapur: 4, max_staf_dapur: 4, max_meja: 60, max_menu: 999999, max_kiosk: 0, katalog: 1 },
};

const ADDON_PRICES_RM = {
  pelayan: 10,
  kasir: 15,
  dapur: 15,
  meja: 10,
  menu: 5,
  katalog: 25,
  laporan: 5,
  grow: 15,
  myinvois: 5,
  // Add-on khusus Indonesia (efaktur) tidak masuk tabel RM.
  kiosk: 25,
  layar_status: 15,
  customer_display: 10,
};

// Backup dan Offline termasuk semua paket, tanpa harga (tidak masuk tabel RM maupun IDR).
// Add-on khusus Malaysia (myinvois) tidak masuk tabel IDR.
const ADDON_PRICES_IDR = {
  pelayan: 30000,
  kasir: 45000,
  dapur: 45000,
  meja: 30000,
  menu: 15000,
  katalog: 75000,
  laporan: 15000,
  grow: 45000,
  efaktur: 15000,
  kiosk: 75000,
  layar_status: 45000,
  customer_display: 30000,
};

const INCLUDED_ALL_TIER_ADDONS = new Set(['backup', 'offline']);
const QUOTA_ADDONS = new Set(['pelayan', 'kasir', 'dapur', 'meja', 'menu', 'kiosk']);
const PRO_PAID_ONLY_ADDONS = new Set(['kiosk']);
const PAID_ONLY_FEATURE_ADDONS = new Set(['layar_status', 'customer_display']);
const SETTINGS_FEATURE_ADDONS = new Set(['grow', 'laporan', 'myinvois', 'efaktur', 'layar_status', 'customer_display']);
const FEATURE_ADDONS = new Set(['katalog', 'grow', 'laporan', 'myinvois', 'efaktur', 'layar_status', 'customer_display']);
const ADDON_PACK_SIZES = {
  pelayan: 1,
  kasir: 1,
  dapur: 1,
  meja: 15,
  menu: 100,
  kiosk: 1,
};

function getAddonPackDelta(jenisAddon) {
  const jenis = String(jenisAddon || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ADDON_PACK_SIZES, jenis)
    ? ADDON_PACK_SIZES[jenis]
    : 0;
}

const ADDON_DURATION_DAYS = 30;

function parseAddonExpiresMap(raw) {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [k, v] of Object.entries(parsed)) {
      const key = String(k || '').trim().toLowerCase();
      const val = String(v || '').trim();
      if (key && /^\d{4}-\d{2}-\d{2}$/.test(val)) out[key] = val;
    }
    return out;
  } catch (_) {
    return {};
  }
}

function getPerpanjangHari(periode) {
  return normalizePeriode(periode) === 'tahunan' ? 365 : 30;
}

function getEffectiveKioskQuota(lis, tz = DEFAULT_SHOP_TIMEZONE) {
  if (!lis) return 0;
  const aktifFlag = (lis.aktif === true || lis.aktif === 1 || lis.aktif === '1');
  if (!aktifFlag || isLicenseSetupServer(lis)) return 0;
  const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  const expPkg = String(lis.sampai_tanggal || '').trim();
  if (expPkg && /^\d{4}-\d{2}-\d{2}$/.test(expPkg) && expPkg < today) return 0;
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'TRIAL') return MAX_KIOSK_QUOTA;
  if (tier !== 'RM 99') return 0;
  const rawMax = readLicenseQuotaCol(lis, ['max_kiosk', 'maxkiosk']);
  const count = rawMax === null ? 0 : Math.min(MAX_KIOSK_QUOTA, Math.max(0, rawMax));
  if (count <= 0) return 0;
  const expMap = parseAddonExpiresMap(lis.addon_expires_json);
  if (expMap.kiosk && expMap.kiosk < today) return 0;
  return count;
}

function checkAddonEligibility(lis, jenisAddon, addonSettingsObj = {}, negaraOpt = '', tzOpt = DEFAULT_SHOP_TIMEZONE) {
  const jenis = String(jenisAddon || '').trim().toLowerCase();
  if (INCLUDED_ALL_TIER_ADDONS.has(jenis)) {
    const labelMap = { backup: 'Backup Cloud', offline: 'Mode Offline' };
    return { ok: false, status: 403, reason: 'included_all', error: 'Fitur ' + (labelMap[jenis] || jenis) + ' sudah termasuk di semua paket.' };
  }
  const isKnownAddonPrice = Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, jenis)
    || Object.prototype.hasOwnProperty.call(ADDON_PRICES_IDR, jenis);
  if (!jenis || !isKnownAddonPrice) {
    return { ok: false, status: 400, reason: 'invalid', error: 'Jenis add-on tidak valid: ' + jenisAddon };
  }
  const currentTier = normalizeTier(lis && lis.tier, lis && lis.kode_warung);
  if (currentTier === 'TRIAL') {
    return { ok: false, status: 403, reason: 'TRIAL_TIDAK_PERLU_BELI', error: 'Paket TRIAL sudah termasuk semua fitur. Tidak perlu tambah Add-on.' };
  }
  // Pengecualian khusus add-on Kiosk: TIDAK gratis di RM 99; wajib paket Pro dan berbayar (maks 10 slot).
  if (PRO_PAID_ONLY_ADDONS.has(jenis)) {
    if (currentTier !== 'RM 99') {
      return { ok: false, status: 403, reason: 'kiosk_pro_only', error: 'Add-on Kiosk hanya tersedia untuk paket Pro (RM 99) dan berbayar.' };
    }
    const aktifKiosk = getEffectiveKioskQuota(lis, tzOpt || DEFAULT_SHOP_TIMEZONE);
    if (aktifKiosk >= MAX_KIOSK_QUOTA) {
      return { ok: false, status: 403, reason: 'kiosk_quota_max', error: 'Kuota Kiosk sudah maksimal (' + MAX_KIOSK_QUOTA + '/' + MAX_KIOSK_QUOTA + ').' };
    }
    return { ok: true, tier: currentTier, jenis };
  }
  // Pengecualian khusus add-on fitur berbayar wajib (layar_status, customer_display): TIDAK gratis di RM 99.
  if (PAID_ONLY_FEATURE_ADDONS.has(jenis)) {
    const aSetPaid = (addonSettingsObj && typeof addonSettingsObj === 'object') ? addonSettingsObj : {};
    const expMapPaid = parseAddonExpiresMap(lis && lis.addon_expires_json);
    const todayPaid = formatYmdInTz(new Date(), tzOpt || DEFAULT_SHOP_TIMEZONE);
    if (Boolean(aSetPaid[jenis]) && expMapPaid[jenis] && expMapPaid[jenis] >= todayPaid) {
      const paidLabel = jenis === 'customer_display' ? 'Customer Display / Layar Pelanggan' : 'Layar Status Pesanan';
      return { ok: false, status: 409, reason: 'already_active', error: 'Add-on ' + paidLabel + ' sudah aktif untuk kedai ini.' };
    }
    return { ok: true, tier: currentTier, jenis };
  }
  if (QUOTA_ADDONS.has(jenis)) {
    if (currentTier === 'RM 99' && jenis === 'menu') {
      const rawMaxMenu = readLicenseQuotaCol(lis, ['max_menu', 'maxmenu']);
      const effMaxMenu = Math.max(rawMaxMenu === null ? 0 : rawMaxMenu, Number(TIER_QUOTAS['RM 99'].max_menu) || UNLIMITED_QUOTA_THRESHOLD);
      if (effMaxMenu >= UNLIMITED_QUOTA_THRESHOLD) {
        return { ok: false, status: 403, reason: 'menu_unlimited', error: 'Menu sudah Unlimited di Pro.' };
      }
    }
    return { ok: true, tier: currentTier, jenis };
  }
  if (FEATURE_ADDONS.has(jenis) && currentTier === 'RM 99') {
    return { ok: false, status: 403, reason: 'tier_all_included', error: 'Paket RM 99 sudah termasuk semua fitur.' };
  }
  const normNegara = String(negaraOpt || (lis && lis.negara) || '').trim().toUpperCase();
  if ((jenis === 'myinvois' || jenis === 'efaktur') && normNegara !== 'MY' && normNegara !== 'ID') {
    return { ok: false, status: 400, reason: 'NEGARA_REQUIRED', code: 'NEGARA_REQUIRED', error: 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' };
  }
  if (jenis === 'myinvois' && normNegara !== 'MY') {
    return { ok: false, status: 403, reason: 'negara_mismatch', error: 'Add-on MyInvois hanya tersedia untuk toko Malaysia (MY).' };
  }
  if (jenis === 'efaktur' && normNegara !== 'ID') {
    return { ok: false, status: 403, reason: 'negara_mismatch', error: 'Add-on e-Faktur hanya tersedia untuk toko Indonesia (ID).' };
  }
  const aSet = (addonSettingsObj && typeof addonSettingsObj === 'object') ? addonSettingsObj : {};
  if (jenis === 'katalog') {
    if (currentTier !== 'RM 59') {
      return { ok: false, status: 403, reason: 'katalog_tier', error: 'Fitur Katalog hanya tersedia sebagai add-on untuk paket RM 59.' };
    }
    if (isKatalogEnabled(lis)) {
      return { ok: false, status: 409, reason: 'already_active', error: 'Fitur Katalog sudah aktif untuk kedai ini.' };
    }
  }
  if (jenis === 'grow') {
    if (currentTier !== 'RM 59') {
      return { ok: false, status: 403, reason: 'grow_tier', error: 'Fitur Grow hanya tersedia sebagai add-on untuk paket RM 59.' };
    }
    if (Boolean(aSet.grow)) {
      return { ok: false, status: 409, reason: 'already_active', error: 'Fitur Grow sudah aktif untuk kedai ini.' };
    }
  }
  if (jenis === 'laporan' || jenis === 'myinvois' || jenis === 'efaktur') {
    const labelMap = { laporan: 'Laporan Lanjutan', myinvois: 'MyInvois', efaktur: 'e-Faktur' };
    if (currentTier !== 'RM 29') {
      return { ok: false, status: 403, reason: 'tier_all_included', error: 'Fitur ' + labelMap[jenis] + ' sudah termasuk di paket ' + currentTier + '.' };
    }
    if (Boolean(aSet[jenis])) {
      return { ok: false, status: 409, reason: 'already_active', error: 'Fitur ' + labelMap[jenis] + ' sudah aktif untuk kedai ini.' };
    }
  }
  return { ok: true, tier: currentTier, jenis };
}

function getPerpanjangPriceRm(tier, periode) {
  const t = normalizeTier(tier);
  const p = normalizePeriode(periode);
  const k = (t === 'TRIAL' ? 'RM 29' : t) + '|' + p;
  const map = {
    'RM 29|bulanan': 29,
    'RM 59|bulanan': 59,
    'RM 99|bulanan': 99,
    'RM 29|tahunan': 290,
    'RM 59|tahunan': 590,
    'RM 99|tahunan': 990,
  };
  return map[k] || 29;
}

const HARGA_PAKET_IDR = {
  'RM 29|bulanan': 87000,
  'RM 59|bulanan': 177000,
  'RM 99|bulanan': 297000,
  'RM 29|tahunan': 870000,
  'RM 59|tahunan': 1770000,
  'RM 99|tahunan': 2970000,
};

function getPerpanjangPriceIdr(tier, periode) {
  const t = normalizeTier(tier);
  const p = normalizePeriode(periode);
  const k = (t === 'TRIAL' ? 'RM 29' : t) + '|' + p;
  return HARGA_PAKET_IDR[k] || 87000;
}

function getPerpanjangPriceForCurrency(tier, periode, currency) {
  return String(currency || '').trim().toUpperCase() === 'IDR'
    ? getPerpanjangPriceIdr(tier, periode)
    : getPerpanjangPriceRm(tier, periode);
}

const CABANG_PRICES_RM = {
  'RM 29|bulanan': 29,
  'RM 59|bulanan': 59,
  'RM 99|bulanan': 99,
  'RM 29|tahunan': 290,
  'RM 59|tahunan': 590,
  'RM 99|tahunan': 990,
};

const CABANG_PRICES_IDR = {
  'RM 29|bulanan': 87000,
  'RM 59|bulanan': 177000,
  'RM 99|bulanan': 297000,
  'RM 29|tahunan': 870000,
  'RM 59|tahunan': 1770000,
  'RM 99|tahunan': 2970000,
};

function isCabangLicense(lis) {
  if (!lis) return false;
  return Boolean(String(lis.induk_kode || '').trim()) || isLicenseSetupServer(lis);
}

function getCabangPriceRm(tier, periode) {
  const t = normalizeTier(tier);
  const p = normalizePeriode(periode);
  const k = (t === 'TRIAL' ? 'RM 29' : t) + '|' + p;
  return CABANG_PRICES_RM[k] || 29;
}

function getCabangPriceIdr(tier, periode) {
  const t = normalizeTier(tier);
  const p = normalizePeriode(periode);
  const k = (t === 'TRIAL' ? 'RM 29' : t) + '|' + p;
  return CABANG_PRICES_IDR[k] || 87000;
}

function getCabangPriceForCurrency(tier, periode, currency) {
  return String(currency || '').trim().toUpperCase() === 'IDR'
    ? getCabangPriceIdr(tier, periode)
    : getCabangPriceRm(tier, periode);
}

function getAddonPriceIdr(jenisAddon) {
  const j = String(jenisAddon || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ADDON_PRICES_IDR, j) ? ADDON_PRICES_IDR[j] : 0;
}

function getAddonPriceForCurrency(jenisAddon, currency) {
  const j = String(jenisAddon || '').trim().toLowerCase();
  const c = String(currency || '').trim().toUpperCase();
  if (c === 'IDR' || c === 'RP') {
    return getAddonPriceIdr(j);
  }
  if (c === 'MYR' || c === 'RM') {
    return Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, j) ? ADDON_PRICES_RM[j] : 0;
  }
  return 0;
}

function formatHargaAddonLabel(nominal, currency) {
  const raw = String(currency || '').trim().toUpperCase();
  if (raw !== 'IDR' && raw !== 'RP' && raw !== 'MYR' && raw !== 'RM') return '';
  const cur = (raw === 'IDR' || raw === 'RP') ? 'IDR' : 'MYR';
  const n = Math.round(Number(nominal) || 0);
  if (cur === 'IDR') {
    return 'Rp' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  return 'RM ' + (Number(nominal) || 0);
}

function getReminderLevel(sisaHari, aktifFlag) {
  if (!aktifFlag || sisaHari === null || sisaHari < 0 || sisaHari > 7) return '';
  if (sisaHari <= 1) return '1 hari';
  if (sisaHari <= 3) return '3 hari';
  return '7 hari';
}

const PRO_INCLUDED_FEATURES = new Set(['katalog', 'grow', 'laporan', 'myinvois', 'efaktur']);
const BUSINESS_INCLUDED_FEATURES = new Set(['laporan', 'myinvois', 'efaktur']);

function computeAddonExpiryReminders(lis, tz = DEFAULT_SHOP_TIMEZONE, todayYmdOverride = '') {
  if (!lis || typeof lis !== 'object') return [];
  const aktifFlag = (lis.aktif === true || lis.aktif === 1 || lis.aktif === '1');
  if (!aktifFlag || isLicenseSetupServer(lis)) return [];
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  // Percobaan aktif 14 hari membuka semua fitur, jangan tampilkan pengingat Tambahan.
  if (tier === 'TRIAL') return [];
  const expMap = parseAddonExpiresMap(lis.addon_expires_json);
  const keys = Object.keys(expMap);
  if (!keys.length) return [];
  const todayYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(todayYmdOverride || '').trim())
    ? String(todayYmdOverride).trim()
    : formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  const reminders = [];
  for (const rawKey of keys) {
    const addon = String(rawKey || '').trim().toLowerCase();
    const expDate = expMap[rawKey];
    if (!addon || !/^\d{4}-\d{2}-\d{2}$/.test(expDate)) continue;
    if (INCLUDED_ALL_TIER_ADDONS.has(addon)) continue;
    // Paket Pro sudah termasuk fitur bawaan (hanya Tambahan berbayar seperti layar_status, kiosk, kuota yang diingatkan).
    if (tier === 'RM 99' && PRO_INCLUDED_FEATURES.has(addon)) continue;
    if (tier === 'RM 59' && BUSINESS_INCLUDED_FEATURES.has(addon)) continue;
    const sisaHari = computeDaysDiffYmd(expDate, todayYmd);
    // Sudah habis (sisa < 0) jangan tampilkan sebagai aktif; > 7 hari belum perlu pengingat.
    if (sisaHari === null || sisaHari < 0 || sisaHari > 7) continue;
    let level = 'kuning';
    let urgency = '7 hari';
    if (sisaHari <= 1) {
      level = 'merah';
      urgency = sisaHari === 0 ? '0 hari' : '1 hari';
    } else if (sisaHari <= 3) {
      level = 'jingga';
      urgency = '3 hari';
    }
    reminders.push({
      addon,
      sampai_tanggal: expDate,
      sisa_hari: sisaHari,
      level,
      urgency,
    });
  }
  reminders.sort((a, b) => (a.sisa_hari - b.sisa_hari) || a.addon.localeCompare(b.addon));
  return reminders;
}

function computeActiveAddons(lis, addonSettingsObj = {}, tz = DEFAULT_SHOP_TIMEZONE, negaraOpt = '') {
  const tier = normalizeTier(lis && lis.tier, lis && lis.kode_warung);
  const baseQ = getQuotaForTier(tier, lis && lis.kode_warung);
  const aSet = (addonSettingsObj && typeof addonSettingsObj === 'object') ? addonSettingsObj : {};
  const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  const expStr = String((lis && lis.sampai_tanggal) || '').trim();
  const isTrialInactive = tier === 'TRIAL' && Boolean(
    isLicenseSetupServer(lis) || (expStr && expStr < today)
  );
  const normNegara = String(negaraOpt || (lis && lis.negara) || '').trim().toUpperCase();
  const katalogAktif = !isTrialInactive && Boolean(isKatalogEnabled(lis, tz));
  const growAktif = isFeatureAddonEnabled(lis, aSet, 'grow', tz, tier !== 'RM 99', normNegara);
  const laporanAktif = isLaporanEnabled(lis, aSet, tz);
  const myinvoisAktif = isMyInvoisEnabled(lis, aSet, tz, normNegara);
  const efakturAktif = isEfakturEnabled(lis, aSet, tz, normNegara);
  const kioskKuotaAktif = getEffectiveKioskQuota(lis, tz);
  const kioskAktif = kioskKuotaAktif > 0;
  const layarStatusAktif = isFeatureAddonEnabled(lis, aSet, 'layar_status', tz, true, normNegara);
  const customerDisplayAktif = isFeatureAddonEnabled(lis, aSet, 'customer_display', tz, true, normNegara);
  const fitur = {
    katalog: katalogAktif,
    laporan: laporanAktif,
    backup: true,
    offline: true,
    grow: growAktif,
    myinvois: myinvoisAktif,
    efaktur: efakturAktif,
    kiosk: kioskAktif,
    layar_status: layarStatusAktif,
    customer_display: customerDisplayAktif,
  };
  const kuota = {
    max_kasir: Number(lis && lis.max_kasir) || 0,
    max_pelayan: Number(lis && lis.max_pelayan) || 0,
    max_dapur: Number(lis && lis.max_dapur) || 0,
    max_meja: Number(lis && lis.max_meja) || 0,
    max_menu: Number(lis && lis.max_menu) || 0,
    max_kiosk: Number(lis && lis.max_kiosk) || 0,
    kiosk_aktif: kioskKuotaAktif,
  };
  const ekstra = {
    kasir: Math.max(0, kuota.max_kasir - (Number(baseQ.max_kasir) || 0)),
    pelayan: Math.max(0, kuota.max_pelayan - (Number(baseQ.max_pelayan) || 0)),
    dapur: Math.max(0, kuota.max_dapur - (Number(baseQ.max_dapur) || 0)),
    meja: Math.max(0, kuota.max_meja - (Number(baseQ.max_meja) || 0)),
    menu: Math.max(0, kuota.max_menu - (Number(baseQ.max_menu) || 0)),
    kiosk: Math.max(0, kuota.max_kiosk - (Number(baseQ.max_kiosk) || 0)),
  };
  const labels = [];
  if (fitur.katalog) labels.push('Katalog Online');
  if (fitur.laporan) labels.push('Laporan Lanjutan');
  if (fitur.backup) labels.push('Backup Auto');
  if (fitur.offline) labels.push('Mode Offline');
  if (fitur.grow) labels.push('Grow');
  if (fitur.myinvois) labels.push('MyInvois');
  if (fitur.efaktur) labels.push('e-Faktur');
  if (fitur.layar_status) labels.push('Layar Status Pesanan');
  if (fitur.customer_display) labels.push('Customer Display / Layar Pelanggan');
  if (kioskKuotaAktif > 0) labels.push('+' + kioskKuotaAktif + ' Kiosk');
  if (ekstra.kasir > 0) labels.push('+' + ekstra.kasir + ' Kasir');
  if (ekstra.pelayan > 0) labels.push('+' + ekstra.pelayan + ' Pelayan');
  if (ekstra.dapur > 0) labels.push('+' + ekstra.dapur + ' Dapur');
  if (ekstra.meja > 0) labels.push('+' + ekstra.meja + ' Meja');
  if (ekstra.menu > 0) labels.push('+' + ekstra.menu + ' Menu');
  return { fitur, kuota, ekstra, labels };
}

function normalizeTier(rawTier, kodeWarung = '') {
  const s = String(rawTier || '').trim().toUpperCase();
  if (!s) return 'RM 29';
  if (s === 'TRIAL') return 'TRIAL';
  if (s.includes('99') || s.includes('VIP') || s.includes('UNLIMITED') || s.includes('ENTERPRISE')) return 'RM 99';
  if (s.includes('59') || s.includes('BUSINESS') || s.includes('STANDARD') || s.includes('STANDAR')) return 'RM 59';
  if (s.includes('PRO')) return 'RM 99';
  if (s.includes('STARTER')) return 'RM 29';
  return 'RM 29';
}

function normalizePeriode(rawPeriode, rawPaket = '') {
  const p = String(rawPeriode || '').trim().toLowerCase();
  const pkt = String(rawPaket || '').trim().toLowerCase();
  if (/tahun|year|12|290|590|990/.test(p) || /tahun|year|12|290|590|990/.test(pkt)) return 'tahunan';
  return 'bulanan';
}

function inferTierFromPaket(rawPaket, fallbackTier = '') {
  const s = String(rawPaket || '').trim().toUpperCase();
  if (s.includes('990') || s.includes('99')) return 'RM 99';
  if (s.includes('590') || s.includes('59') || s.includes('BUSINESS')) return 'RM 59';
  if (s.includes('290') || s.includes('29') || s.includes('STARTER')) return 'RM 29';
  if (s.includes('PRO')) return 'RM 99';
  return fallbackTier ? normalizeTier(fallbackTier) : '';
}

function getQuotaForTier(tier, kodeWarung = '') {
  const t = normalizeTier(tier, kodeWarung);
  return { ...(TIER_QUOTAS[t] || TIER_QUOTAS['RM 29']) };
}

const UNLIMITED_QUOTA_THRESHOLD = 999999;

const QUOTA_COLUMN_MAP = {
  kasir: { cols: ['max_kasir', 'maxkasir'], tierKey: 'max_kasir', fallback: 1, label: 'Kasir' },
  pelayan: { cols: ['max_pelayan', 'maxpelayan'], tierKey: 'max_pelayan', fallback: 1, label: 'Pelayan' },
  staf_dapur: { cols: ['max_staf_dapur', 'max_stafdapur', 'maxstafdapur'], tierKey: 'max_staf_dapur', fallback: 2, label: 'Staf Dapur' },
  dapur: { cols: ['max_dapur', 'maxdapur'], tierKey: 'max_dapur', fallback: 2, label: 'Dapur' },
  meja: { cols: ['max_meja', 'maxmeja'], tierKey: 'max_meja', fallback: 15, label: 'Meja' },
  menu: { cols: ['max_menu', 'maxmenu'], tierKey: 'max_menu', fallback: 100, label: 'Menu' },
  kiosk: { cols: ['max_kiosk', 'maxkiosk'], tierKey: 'max_kiosk', fallback: 0, label: 'Kiosk' },
};

function normalizeQuotaJenis(rawJenis) {
  const j = String(rawJenis || '').trim().toLowerCase();
  if (j === 'staf_dapur' || j === 'stafdapur') return 'staf_dapur';
  if (j === 'dapur' || j === 'stasiun_dapur') return 'dapur';
  if (j === 'kasir' || j === 'pelayan' || j === 'meja' || j === 'menu' || j === 'kiosk') return j;
  return '';
}

function readLicenseQuotaCol(lis, cols) {
  if (!lis || typeof lis !== 'object') return null;
  for (const c of cols) {
    if (lis[c] !== undefined && lis[c] !== null && String(lis[c]).trim() !== '') {
      const n = Number(lis[c]);
      if (Number.isFinite(n) && n >= 0) return Math.floor(n);
    }
  }
  return null;
}

function checkQuotaLimit(lis, jenis, terpakai, tambah = 1) {
  const normJenis = normalizeQuotaJenis(jenis);
  const cfg = QUOTA_COLUMN_MAP[normJenis];
  const cur = Math.max(0, Math.floor(Number(terpakai) || 0));
  const addCount = Math.max(1, Math.floor(Number(tambah) || 1));
  if (!cfg) {
    return { ok: true, jenis: normJenis, label: '', batas: null, terpakai: cur, tambah: addCount, unlimited: false };
  }
  const hasExplicitTier = Boolean(lis && lis.tier && String(lis.tier).trim());
  const tierQuota = getQuotaForTier(lis && lis.tier, lis && lis.kode_warung);
  const rawCol = readLicenseQuotaCol(lis, cfg.cols);
  const tierFloor = hasExplicitTier ? (Number(tierQuota[cfg.tierKey]) || cfg.fallback) : cfg.fallback;
  const batas = Math.max(rawCol === null ? 0 : rawCol, tierFloor);
  const unlimited = batas >= UNLIMITED_QUOTA_THRESHOLD;
  if (unlimited || (cur + addCount) <= batas) {
    return { ok: true, jenis: normJenis, label: cfg.label, batas, terpakai: cur, tambah: addCount, unlimited };
  }
  const error = addCount > 1
    ? `Kuota ${cfg.label} tidak cukup (${cur}/${batas}, butuh +${addCount}). Silakan tambah kuota.`
    : `Kuota ${cfg.label} penuh (${cur}/${batas}). Silakan tambah kuota.`;
  return {
    ok: false,
    status: 403,
    kode: 'kuota_penuh',
    jenis: normJenis,
    label: cfg.label,
    batas,
    terpakai: cur,
    tambah: addCount,
    unlimited: false,
    error,
  };
}

function sanitizeLicense(lis) {
  if (!lis || typeof lis !== 'object') return null;
  const copy = { ...lis };
  const hasPin = Boolean(copy.pin_bos && String(copy.pin_bos).trim());
  delete copy.pin_bos;
  delete copy.layar_token;
  copy.has_pin_bos = hasPin;
  copy.tier = normalizeTier(copy.tier, copy.kode_warung);
  copy.periode = normalizePeriode(copy.periode, copy.paket);
  const rawStatus = String(copy.status || '').trim().toLowerCase();
  copy.status = rawStatus === 'setup' ? 'setup' : 'aktif';
  copy.induk_kode = String(copy.induk_kode || '').trim().toUpperCase();
  return copy;
}

function isKatalogEnabled(lis, tz = DEFAULT_SHOP_TIMEZONE) {
  if (!lis) return false;
  const hasExplicitTier = Boolean(lis.tier && String(lis.tier).trim());
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'TRIAL') {
    const normLis = (lis.aktif === 1 || lis.aktif === '1') ? { ...lis, aktif: true } : lis;
    return isLicenseActiveServer(normLis, tz) && !isLicenseSetupServer(normLis);
  }
  if (tier === 'RM 99') return true;
  if (hasExplicitTier && tier === 'RM 29') return false;
  const v = lis.katalog ?? lis.fitur_katalog ?? lis.addon_katalog ?? lis.katalog_aktif;
  return (v === 1 || v === '1' || v === true || v === 'aktif');
}

function isFeatureAddonEnabled(lis, addonSettingsObj = {}, jenis = '', tz = DEFAULT_SHOP_TIMEZONE, enforcePackageExpiry = true, negaraOpt = '') {
  if (!lis) return false;
  const j = String(jenis || '').trim().toLowerCase();
  if (!j) return false;
  // Kiosk terbuka selama TRIAL aktif; di RM 99 tetap berbayar dan harus punya kuota aktif.
  if (PRO_PAID_ONLY_ADDONS.has(j)) {
    return getEffectiveKioskQuota(lis, tz) > 0;
  }
  if (INCLUDED_ALL_TIER_ADDONS.has(j)) return true;
  const normNegara = String(negaraOpt || lis.negara || '').trim().toUpperCase();
  if (j === 'myinvois' && normNegara !== 'MY') return false;
  if (j === 'efaktur' && normNegara !== 'ID') return false;
  const aktifFlag = (lis.aktif === true || lis.aktif === 1 || lis.aktif === '1');
  if (!aktifFlag || isLicenseSetupServer(lis)) return false;
  const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  const expPkg = String(lis.sampai_tanggal || '').trim();
  if (enforcePackageExpiry && expPkg && /^\d{4}-\d{2}-\d{2}$/.test(expPkg) && expPkg < today) return false;
  // Add-on fitur berbayar wajib (contoh: layar_status) terbuka selama TRIAL aktif, namun tidak gratis di RM 99 dan wajib punya tanggal berlaku aktif.
  if (PAID_ONLY_FEATURE_ADDONS.has(j)) {
    const tierPaid = normalizeTier(lis.tier, lis.kode_warung);
    if (tierPaid === 'TRIAL') return true;
    const aSetPaid = (addonSettingsObj && typeof addonSettingsObj === 'object') ? addonSettingsObj : {};
    if (!aSetPaid[j]) return false;
    const expMapPaid = parseAddonExpiresMap(lis.addon_expires_json);
    return Boolean(expMapPaid[j] && expMapPaid[j] >= today);
  }
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'RM 99' || tier === 'TRIAL') return true;
  if (tier === 'RM 59' && (j === 'laporan' || j === 'myinvois' || j === 'efaktur')) return true;
  if (j === 'grow' && tier === 'RM 29') return false;
  const aSet = (addonSettingsObj && typeof addonSettingsObj === 'object') ? addonSettingsObj : {};
  if (!aSet[j]) return false;
  const expMap = parseAddonExpiresMap(lis.addon_expires_json);
  if (expMap[j] && expMap[j] < today) return false;
  return true;
}

async function checkKioskAccess(env, kode, mejaRaw, opts = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const cleanMeja = String(mejaRaw || '').trim();
  if (!cleanKode) {
    return {
      ok: false,
      status: 403,
      code: 'KIOSK_SHOP_INACTIVE',
      error: 'Toko tidak ditemukan atau lisensi tidak aktif.',
    };
  }
  const lis = (opts && opts.lisensi) ? opts.lisensi : (env && env.DB ? await findLicenseByKode(env, cleanKode) : null);
  const tz = (opts && opts.tz) ? opts.tz : (env && env.DB ? await getShopTimezone(env, cleanKode) : DEFAULT_SHOP_TIMEZONE);
  if (!lis || !isLicenseActiveServer(lis, tz) || isLicenseSetupServer(lis)) {
    return {
      ok: false,
      status: 403,
      code: 'KIOSK_SHOP_INACTIVE',
      error: 'Toko tidak ditemukan atau lisensi tidak aktif.',
    };
  }
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'TRIAL') {
    const mTrial = cleanMeja.match(/^Kiosk([1-9]|10)$/i);
    if (!mTrial) {
      const targetLabel = cleanMeja || 'slot ini';
      return {
        ok: false,
        status: 403,
        code: 'KIOSK_SLOT_INVALID',
        error: 'Slot Kiosk tidak valid (' + targetLabel + '). Hanya Kiosk1-Kiosk' + MAX_KIOSK_QUOTA + '.',
      };
    }
    const slotNumTrial = parseInt(mTrial[1], 10);
    return {
      ok: true,
      status: 200,
      kode: cleanKode,
      meja: 'Kiosk' + slotNumTrial,
      slot: slotNumTrial,
      kuota: MAX_KIOSK_QUOTA,
      lisensi: lis,
      tz,
    };
  }
  if (tier !== 'RM 99') {
    return {
      ok: false,
      status: 403,
      code: 'KIOSK_TIER_FORBIDDEN',
      error: 'Kiosk hanya untuk paket Pro dengan add-on Kiosk aktif.',
    };
  }
  const kuotaAktif = getEffectiveKioskQuota(lis, tz);
  if (kuotaAktif <= 0) {
    return {
      ok: false,
      status: 403,
      code: 'KIOSK_ADDON_REQUIRED',
      error: 'Add-on Kiosk belum aktif atau sudah berakhir. Beli di Tambah Add-on.',
    };
  }
  const m = cleanMeja.match(/^Kiosk([1-9]|10)$/i);
  if (!m) {
    const targetLabel = cleanMeja || 'slot ini';
    return {
      ok: false,
      status: 403,
      code: 'KIOSK_SLOT_INVALID',
      error: 'Kuota Kiosk aktif: ' + kuotaAktif + ' (hanya Kiosk1-Kiosk' + kuotaAktif + '). Tambah kuota untuk membuka ' + targetLabel + '.',
    };
  }
  const slotNum = parseInt(m[1], 10);
  if (slotNum < 1 || slotNum > kuotaAktif) {
    return {
      ok: false,
      status: 403,
      code: 'KIOSK_QUOTA_EXCEEDED',
      error: 'Kuota Kiosk aktif: ' + kuotaAktif + ' (hanya Kiosk1-Kiosk' + kuotaAktif + '). Tambah kuota untuk membuka Kiosk' + slotNum + '.',
    };
  }
  return {
    ok: true,
    status: 200,
    kode: cleanKode,
    meja: 'Kiosk' + slotNum,
    slot: slotNum,
    kuota: kuotaAktif,
    lisensi: lis,
    tz,
  };
}

function deriveKioskShortCode(kode, meja) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const targetMeja = String(meja || '').trim().toLowerCase();
  if (!cleanKode || !targetMeja) return '';
  const used = new Set();
  for (let slot = 1; slot <= MAX_KIOSK_QUOTA; slot++) {
    const m = 'kiosk' + slot;
    const s = cleanKode + '|kiosk-short|' + m;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    let n = h % 9000;
    while (used.has(n)) n = (n + 1) % 9000;
    used.add(n);
    if (m === targetMeja) return String(1000 + n);
  }
  return '';
}

const LAYAR_TOKEN_MIN_LEN = 32;

function makeLayarToken() {
  const bytes = new Uint8Array(24); // 48 hex chars (192-bit entropy)
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function timingSafeEqualToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const enc = new TextEncoder();
  const ha = await crypto.subtle.digest('SHA-256', enc.encode(a));
  const hb = await crypto.subtle.digest('SHA-256', enc.encode(b));
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  if (va.length !== vb.length) return false;
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

const _layarTokenColReady = new WeakSet();
async function ensureLayarTokenColumn(env) {
  if (!env || !env.DB) return;
  if (_layarTokenColReady.has(env.DB)) return;
  try {
    const info = await d1All(env, 'licenses', 'PRAGMA table_info(licenses)', []);
    const hasCol = Array.isArray(info) && info.some((c) => c && c.name === 'layar_token');
    if (!hasCol) {
      try {
        await d1Run(env, "ALTER TABLE licenses ADD COLUMN layar_token TEXT NOT NULL DEFAULT ''", []);
      } catch (alterErr) {
        const msg = String((alterErr && alterErr.message) || alterErr || '').toLowerCase();
        if (!msg.includes('duplicate column')) throw alterErr;
      }
    }
    _layarTokenColReady.add(env.DB);
  } catch (err) {
    // Biarkan caller menangani jika DB benar-benar gagal
    console.error('[layar] ensureLayarTokenColumn gagal:', (err && err.message) || err);
  }
}

async function ensureShopLayarToken(env, kode, existingLis = null) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return { token: '', newlyCreated: false, lisensi: null };
  await ensureLayarTokenColumn(env);
  let lis = existingLis || await findLicenseByKode(env, cleanKode);
  if (!lis) return { token: '', newlyCreated: false, lisensi: null };
  const current = String(lis.layar_token || '').trim();
  if (current && current.length >= LAYAR_TOKEN_MIN_LEN) {
    return { token: current, newlyCreated: false, lisensi: lis };
  }
  const generated = makeLayarToken();
  const now = new Date().toISOString();
  await d1Run(
    env,
    "UPDATE licenses SET layar_token = ?, updated_at = ? WHERE kode_warung = ? AND (layar_token IS NULL OR TRIM(layar_token) = '' OR LENGTH(TRIM(layar_token)) < ?)",
    [generated, now, cleanKode, LAYAR_TOKEN_MIN_LEN]
  );
  invalidateShopLicenseCache(env, cleanKode);
  const refreshed = await findLicenseByKode(env, cleanKode);
  const finalToken = String((refreshed && refreshed.layar_token) || '').trim();
  if (!finalToken) return { token: '', newlyCreated: false, lisensi: refreshed || lis };
  return { token: finalToken, newlyCreated: finalToken === generated, lisensi: refreshed || lis };
}

async function checkLayarStatusAccess(env, kode, opts = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) {
    return {
      ok: false,
      status: 403,
      code: 'LAYAR_ADDON_TIDAK_AKTIF',
      error: 'Toko tidak ditemukan atau add-on Layar Status Pesanan belum aktif.',
    };
  }
  const lis = (opts && opts.lisensi) ? opts.lisensi : (env && env.DB ? await findLicenseByKode(env, cleanKode) : null);
  const tz = (opts && opts.tz) ? opts.tz : (env && env.DB ? await getShopTimezone(env, cleanKode) : DEFAULT_SHOP_TIMEZONE);
  if (!lis || !isLicenseActiveServer(lis, tz) || isLicenseSetupServer(lis)) {
    return {
      ok: false,
      status: 403,
      code: 'LAYAR_ADDON_TIDAK_AKTIF',
      error: 'Toko tidak ditemukan atau lisensi tidak aktif.',
    };
  }
  const requireToken = !(opts && opts.requireToken === false);
  if (requireToken) {
    const storedToken = String(lis.layar_token || '').trim();
    const providedToken = String((opts && opts.token) || '').trim();
    if (!storedToken || storedToken.length < LAYAR_TOKEN_MIN_LEN || !providedToken || !(await timingSafeEqualToken(providedToken, storedToken))) {
      return {
        ok: false,
        status: 403,
        code: 'LAYAR_TOKEN_TIDAK_VALID',
        error: 'Akses ditolak: token Layar Status tidak valid atau tidak ada.',
      };
    }
  }
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'TRIAL') {
    return {
      ok: true,
      status: 200,
      kode: cleanKode,
      expiresAt: String(lis.sampai_tanggal || '').trim(),
      lisensi: lis,
      tz,
    };
  }
  const addonSet = (opts && opts.addonSettingsObj && typeof opts.addonSettingsObj === 'object')
    ? opts.addonSettingsObj
    : (env && env.DB ? await loadShopAddonSettings(env, cleanKode) : {});
  const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  const expMap = parseAddonExpiresMap(lis.addon_expires_json);
  const expDate = expMap.layar_status || '';
  if (!addonSet.layar_status || !expDate || expDate < today) {
    return {
      ok: false,
      status: 403,
      code: 'LAYAR_ADDON_TIDAK_AKTIF',
      error: 'Add-on Layar Status Pesanan belum aktif atau sudah berakhir. Beli di Tambah Add-on.',
    };
  }
  return {
    ok: true,
    status: 200,
    kode: cleanKode,
    expiresAt: expDate,
    lisensi: lis,
    tz,
  };
}

async function checkCustomerDisplayAccess(env, kode, opts = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) {
    return {
      ok: false,
      status: 403,
      code: 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF',
      error: 'Toko tidak ditemukan atau add-on Customer Display belum aktif.',
    };
  }
  const lis = (opts && opts.lisensi) ? opts.lisensi : (env && env.DB ? await findLicenseByKode(env, cleanKode) : null);
  const tz = (opts && opts.tz) ? opts.tz : (env && env.DB ? await getShopTimezone(env, cleanKode) : DEFAULT_SHOP_TIMEZONE);
  if (!lis || !isLicenseActiveServer(lis, tz) || isLicenseSetupServer(lis)) {
    return {
      ok: false,
      status: 403,
      code: 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF',
      error: 'Toko tidak ditemukan atau lisensi tidak aktif.',
    };
  }
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'TRIAL') {
    return {
      ok: true,
      status: 200,
      kode: cleanKode,
      expiresAt: String(lis.sampai_tanggal || '').trim(),
      lisensi: lis,
      tz,
    };
  }
  const addonSet = (opts && opts.addonSettingsObj && typeof opts.addonSettingsObj === 'object')
    ? opts.addonSettingsObj
    : (env && env.DB ? await loadShopAddonSettings(env, cleanKode) : {});
  const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  const expMap = parseAddonExpiresMap(lis.addon_expires_json);
  const expDate = expMap.customer_display || '';
  if (!addonSet.customer_display || !expDate || expDate < today) {
    return {
      ok: false,
      status: 403,
      code: 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF',
      error: 'Add-on Customer Display / Layar Pelanggan belum aktif atau sudah berakhir. Beli di Tambah Add-on.',
    };
  }
  return {
    ok: true,
    status: 200,
    kode: cleanKode,
    expiresAt: expDate,
    lisensi: lis,
    tz,
  };
}

function isLaporanEnabled(lis, addonSettingsObj = {}, tz = DEFAULT_SHOP_TIMEZONE) {
  return isFeatureAddonEnabled(lis, addonSettingsObj, 'laporan', tz);
}

function isMyInvoisEnabled(lis, addonSettingsObj = {}, tz = DEFAULT_SHOP_TIMEZONE, negaraOpt = '') {
  return isFeatureAddonEnabled(lis, addonSettingsObj, 'myinvois', tz, true, negaraOpt);
}

function isEfakturEnabled(lis, addonSettingsObj = {}, tz = DEFAULT_SHOP_TIMEZONE, negaraOpt = '') {
  return isFeatureAddonEnabled(lis, addonSettingsObj, 'efaktur', tz, true, negaraOpt);
}

async function loadShopAddonSettings(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return {};
  try {
    const row = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['addons_' + cleanKode]);
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return {};
}

async function requireAddonFeature(env, kode, jenis, labelOpt = '', tz = DEFAULT_SHOP_TIMEZONE) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const j = String(jenis || '').trim().toLowerCase();
  const labelMap = {
    laporan: 'Laporan Lanjutan',
    myinvois: 'MyInvois',
    efaktur: 'e-Faktur',
    grow: 'Grow',
    layar_status: 'Layar Status Pesanan',
    customer_display: 'Customer Display / Layar Pelanggan',
  };
  const label = labelOpt || labelMap[j] || j;
  const buildErrMsg = (withDuration) => {
    const dur = withDuration ? ' (30 hari)' : '';
    if (PAID_ONLY_FEATURE_ADDONS.has(j)) {
      return `Fitur ${label} memerlukan add-on ${label} aktif${dur}.`;
    }
    if (PRO_PAID_ONLY_ADDONS.has(j)) {
      return `Fitur ${label} memerlukan paket Pro dengan add-on ${label} aktif${dur}.`;
    }
    if (j === 'grow' || j === 'katalog') {
      return `Fitur ${label} memerlukan paket Pro atau paket Business dengan add-on ${label} aktif${dur}.`;
    }
    return `Fitur ${label} memerlukan add-on ${label} aktif${dur} atau paket Pro.`;
  };
  if (!env || !env.DB || !cleanKode) {
    return {
      ok: false,
      status: 403,
      code: 'addon_diperlukan',
      addon: j,
      error: buildErrMsg(false),
    };
  }
  const [lis, addonSet, negaraInfo] = await Promise.all([
    findLicenseByKode(env, cleanKode),
    loadShopAddonSettings(env, cleanKode),
    getShopNegara(env, cleanKode),
  ]);
  const negaraKode = String((negaraInfo && negaraInfo.negara) || (lis && lis.negara) || '').trim().toUpperCase();
  if (isFeatureAddonEnabled(lis, addonSet, j, tz, true, negaraKode)) {
    return { ok: true, status: 200, lis, addonSet };
  }
  return {
    ok: false,
    status: 403,
    code: 'addon_diperlukan',
    addon: j,
    error: buildErrMsg(true),
  };
}

function isLicenseActiveServer(lis, tz = DEFAULT_SHOP_TIMEZONE) {
  if (!lis) return false;
  if (lis.aktif !== true) return false;
  if (lis.sampai_tanggal) {
    const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
    if (String(lis.sampai_tanggal) < today) return false;
  }
  return true;
}

function isLicenseSetupServer(lis) {
  if (!lis) return false;
  return String(lis.status || '').trim().toLowerCase() === 'setup';
}

function isLicenseExpiredOnlyServer(lis, tz = DEFAULT_SHOP_TIMEZONE) {
  if (!lis) return false;
  if (lis.aktif !== true) return false;
  if (isLicenseSetupServer(lis)) return false;
  if (!lis.sampai_tanggal) return false;
  const today = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE);
  return String(lis.sampai_tanggal) < today;
}

function canSetupLicenseServer(lis, tz = DEFAULT_SHOP_TIMEZONE) {
  if (!lis) return false;
  return isLicenseSetupServer(lis) || isLicenseActiveServer(lis, tz);
}

async function findLicenseByKode(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return null;
  return await d1First(env, 'licenses', 'SELECT * FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]);
}

async function findLicenseByEmail(env, email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  return await d1First(env, 'licenses', 'SELECT * FROM licenses WHERE LOWER(email_pembeli) = ? LIMIT 1', [cleanEmail]);
}

async function findLicensesByEmail(env, email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return [];
  return await d1All(env, 'licenses', 'SELECT * FROM licenses WHERE LOWER(email_pembeli) = ? ORDER BY created_at ASC, id ASC', [cleanEmail]);
}

async function getOwnedCabangLicenses(env, authKode) {
  const cleanAuthKode = String(authKode || '').trim().toUpperCase();
  const induk = await findLicenseByKode(env, cleanAuthKode);
  const emailBos = String((induk && induk.email_pembeli) || '').trim().toLowerCase();
  const [byEmail, byInduk] = await Promise.all([
    emailBos ? findLicensesByEmail(env, emailBos) : Promise.resolve(induk ? [induk] : []),
    d1All(env, 'licenses', 'SELECT * FROM licenses WHERE UPPER(induk_kode) = ? ORDER BY created_at ASC, id ASC', [cleanAuthKode]),
  ]);
  const seen = new Set();
  const rows = [];
  for (const r of [...byEmail, ...byInduk]) {
    const k = String((r && r.kode_warung) || '').trim().toUpperCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    rows.push(r);
  }
  return { induk, emailBos, rows };
}

export {
  MAX_KIOSK_QUOTA,
  TIER_QUOTAS,
  ADDON_PRICES_RM,
  ADDON_PRICES_IDR,
  HARGA_PAKET_IDR,
  INCLUDED_ALL_TIER_ADDONS,
  QUOTA_ADDONS,
  PRO_PAID_ONLY_ADDONS,
  PAID_ONLY_FEATURE_ADDONS,
  SETTINGS_FEATURE_ADDONS,
  FEATURE_ADDONS,
  ADDON_PACK_SIZES,
  ADDON_DURATION_DAYS,
  parseAddonExpiresMap,
  getAddonPackDelta,
  getAddonPriceIdr,
  getAddonPriceForCurrency,
  formatHargaAddonLabel,
  getPerpanjangHari,
  getEffectiveKioskQuota,
  checkAddonEligibility,
  checkKioskAccess,
  deriveKioskShortCode,
  LAYAR_TOKEN_MIN_LEN,
  makeLayarToken,
  ensureShopLayarToken,
  checkLayarStatusAccess,
  checkCustomerDisplayAccess,
  getPerpanjangPriceRm,
  getPerpanjangPriceIdr,
  getPerpanjangPriceForCurrency,
  CABANG_PRICES_RM,
  CABANG_PRICES_IDR,
  isCabangLicense,
  getCabangPriceRm,
  getCabangPriceIdr,
  getCabangPriceForCurrency,
  getReminderLevel,
  computeAddonExpiryReminders,
  computeActiveAddons,
  normalizeTier,
  normalizePeriode,
  inferTierFromPaket,
  getQuotaForTier,
  UNLIMITED_QUOTA_THRESHOLD,
  checkQuotaLimit,
  sanitizeLicense,
  isKatalogEnabled,
  isFeatureAddonEnabled,
  isLaporanEnabled,
  isMyInvoisEnabled,
  isEfakturEnabled,
  loadShopAddonSettings,
  requireAddonFeature,
  isLicenseActiveServer,
  isLicenseExpiredOnlyServer,
  isLicenseSetupServer,
  canSetupLicenseServer,
  findLicenseByKode,
  findLicenseByEmail,
  findLicensesByEmail,
  getOwnedCabangLicenses,
};
