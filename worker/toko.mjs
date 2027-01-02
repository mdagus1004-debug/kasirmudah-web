// worker/toko.mjs - Shop timezone, currency, and default timezone settings helpers extracted from worker.mjs
import { DEFAULT_SHOP_CURRENCY, DEFAULT_SHOP_NEGARA, DEFAULT_SHOP_TIMEZONE, formatCurrencyLabel, getCurrencyForTimezone, getFriendlyErrorMessage, makeRowIdSafe, normalizeCabangCurrencyGroup, normalizeTimezone } from './helpers.mjs';
import { getMemCacheBucket, invalidateShopTzCache } from './cache.mjs';
import { d1First, d1Run } from './d1.mjs';

const BACKUP_TIMEZONE = 'UTC';

const MEM_TTL_TZ_MS = 5 * 60 * 1000;

const NEGARA_PRESETS = Object.freeze({
  MY: Object.freeze({
    kode: 'MY',
    nama: 'Malaysia',
    simbol: 'RM',
    currency: 'MYR',
    nama_mata_uang: 'Ringgit',
    sen: '2',
    tz: 'Asia/Kuala_Lumpur',
    timezones: Object.freeze(['Asia/Kuala_Lumpur']),
    pajak_mode: 'ms',
    pajak_label: 'SST',
    gateway_provider: 'billplz',
    gateway_providers: Object.freeze(['billplz', 'toyyibpay']),
    metode_non_tunai: 'DuitNow',
    einvoice_jenis: 'myinvois',
    kode_hp: '60',
    kode_hp_label: '+60',
    contoh_hp: '0123456789',
    contoh_bank: 'Maybank',
  }),
  ID: Object.freeze({
    kode: 'ID',
    nama: 'Indonesia',
    simbol: 'Rp',
    currency: 'IDR',
    nama_mata_uang: 'Rupiah',
    sen: '0',
    tz: 'Asia/Jakarta',
    timezones: Object.freeze(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']),
    pajak_mode: 'id',
    pajak_label: 'Pajak Restoran',
    gateway_provider: 'midtrans',
    gateway_providers: Object.freeze(['midtrans', 'xendit']),
    metode_non_tunai: 'QRIS',
    einvoice_jenis: 'coretax',
    kode_hp: '62',
    kode_hp_label: '+62',
    contoh_hp: '08123456789',
    contoh_bank: 'BCA',
  }),
});

function isGatewayProviderAllowedForNegara(provider, negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return false;
  const p = String(provider || '').trim().toLowerCase();
  return NEGARA_PRESETS[norm].gateway_providers.includes(p);
}

function isTimezoneAllowedForNegara(tz, negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return false;
  const raw = String(tz || '').trim();
  if (!raw) return false;
  return NEGARA_PRESETS[norm].timezones.includes(raw);
}

function isPajakModeAllowedForNegara(mode, negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return false;
  const m = String(mode || '').trim().toLowerCase();
  if (!m || m === 'auto' || m === 'custom') return true;
  return m === NEGARA_PRESETS[norm].pajak_mode;
}

function getMetodeNonTunaiForNegara(negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return '';
  return NEGARA_PRESETS[norm].metode_non_tunai || '';
}

function isEinvoiceJenisAllowedForNegara(jenis, negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return false;
  const j = String(jenis || '').trim().toLowerCase();
  if (!j) return false;
  return j === String(NEGARA_PRESETS[norm].einvoice_jenis || '').toLowerCase();
}

function isPaymentMethodAllowedForNegara(metode, negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return false;
  const raw = String(metode || '').trim();
  if (!raw) return true;
  const low = raw.toLowerCase();
  if (low === 'tunai' || low === 'cash' || low === 'transfer' || low === 'bank' || low === 'campur' || low === 'bayar di kasir' || low === 'bayar online') {
    return true;
  }
  // Cek format QR_<PROVIDER> (mis. QR_BILLPLZ, QR_MIDTRANS)
  if (low.startsWith('qr_')) {
    const prov = low.slice(3).trim();
    if (prov) return isGatewayProviderAllowedForNegara(prov, norm);
  }
  // Cek semua metode_non_tunai negara di NEGARA_PRESETS (satu sumber kebenaran)
  const ownNonTunai = String(NEGARA_PRESETS[norm].metode_non_tunai || '').toLowerCase();
  for (const [k, p] of Object.entries(NEGARA_PRESETS)) {
    const m = String(p.metode_non_tunai || '').toLowerCase();
    if (!m) continue;
    if (low === m || low.includes(m)) {
      if (k !== norm) return false;
      return true;
    }
  }
  // FPX hanya tersedia untuk Malaysia
  if (low === 'fpx' || low.includes('fpx')) {
    return norm === 'MY';
  }
  // Cek nama provider gateway negara lain yang disebut langsung dalam label metode
  for (const [k, p] of Object.entries(NEGARA_PRESETS)) {
    if (k === norm) continue;
    for (const prov of (p.gateway_providers || [])) {
      if (prov && low.includes(String(prov).toLowerCase())) return false;
    }
  }
  if (ownNonTunai && (low === 'qr' || low === 'klaim qr/transfer')) return true;
  return true;
}

function normalizeNegaraKode(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'MY' || s === 'MALAYSIA' || s === 'MS' || s === 'MYR' || s === 'RM') return 'MY';
  if (s === 'ID' || s === 'INDONESIA' || s === 'IDR' || s === 'RP') return 'ID';
  return '';
}

function inferNegaraFromCurrency(simbolOrCode) {
  const s = String(simbolOrCode || '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'IDR' || s === 'RP') return 'ID';
  if (s === 'MYR' || s === 'RM') return 'MY';
  return null;
}

function getNegaraPreset(negaraKode) {
  const norm = normalizeNegaraKode(negaraKode);
  if (!norm || !NEGARA_PRESETS[norm]) return null;
  return NEGARA_PRESETS[norm];
}

const MODE_RESTORAN_VALUES = Object.freeze(['layan_diri', 'tidak_layan_diri', 'campuran']);

function normalizeModeRestoran(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'layan_diri' || s === 'self_service') return 'layan_diri';
  if (s === 'tidak_layan_diri' || s === 'ada_pelayan' || s === 'pelayan') return 'tidak_layan_diri';
  if (s === 'campuran' || s === 'mixed') return 'campuran';
  return '';
}

function _parseSettingJsonObj(raw) {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : null;
  } catch (_) {
    return null;
  }
}

function resolveModeRestoran({ modeRestoranRow = null, kioskCfgRow = null, menuQrCfgRow = null } = {}) {
  const mrObj = _parseSettingJsonObj(modeRestoranRow && modeRestoranRow.value !== undefined ? modeRestoranRow.value : modeRestoranRow);
  const kObj = _parseSettingJsonObj(kioskCfgRow && kioskCfgRow.value !== undefined ? kioskCfgRow.value : kioskCfgRow);
  const qObj = _parseSettingJsonObj(menuQrCfgRow && menuQrCfgRow.value !== undefined ? menuQrCfgRow.value : menuQrCfgRow);

  const explicitMr = mrObj ? normalizeModeRestoran(mrObj.mode_restoran || mrObj.mode) : '';
  const rawK = (kObj && typeof kObj.kiosk_mode === 'string') ? kObj.kiosk_mode.trim().toLowerCase() : '';
  const hasK = rawK === 'self_service' || rawK === 'pelayan';
  const rawQ = (qObj && typeof qObj.menu_qr_mode === 'string') ? qObj.menu_qr_mode.trim().toLowerCase() : '';
  const hasQ = rawQ === 'self_service' || rawQ === 'pelayan';

  if (explicitMr === 'layan_diri') {
    return { mode_restoran: 'layan_diri', kiosk_mode: 'self_service', menu_qr_mode: 'self_service', source: 'setting' };
  }
  if (explicitMr === 'tidak_layan_diri') {
    return { mode_restoran: 'tidak_layan_diri', kiosk_mode: 'pelayan', menu_qr_mode: 'pelayan', source: 'setting' };
  }
  if (explicitMr === 'campuran') {
    return {
      mode_restoran: 'campuran',
      kiosk_mode: hasK ? rawK : 'pelayan',
      menu_qr_mode: hasQ ? rawQ : 'pelayan',
      source: 'setting',
    };
  }

  // Warung lama tanpa mode_restoran eksplisit: jangan ubah pengaturan lama diam-diam.
  if (hasK && hasQ) {
    if (rawK === 'self_service' && rawQ === 'self_service') {
      return { mode_restoran: 'layan_diri', kiosk_mode: 'self_service', menu_qr_mode: 'self_service', source: 'legacy_inferred' };
    }
    if (rawK === 'pelayan' && rawQ === 'pelayan') {
      return { mode_restoran: 'tidak_layan_diri', kiosk_mode: 'pelayan', menu_qr_mode: 'pelayan', source: 'legacy_inferred' };
    }
    return { mode_restoran: 'campuran', kiosk_mode: rawK, menu_qr_mode: rawQ, source: 'legacy_mixed' };
  }
  if (hasK && !hasQ) {
    if (rawK === 'self_service') {
      return { mode_restoran: 'campuran', kiosk_mode: 'self_service', menu_qr_mode: 'pelayan', source: 'legacy_mixed' };
    }
    return { mode_restoran: 'tidak_layan_diri', kiosk_mode: 'pelayan', menu_qr_mode: 'pelayan', source: 'legacy_inferred' };
  }
  if (!hasK && hasQ) {
    if (rawQ === 'self_service') {
      return { mode_restoran: 'campuran', kiosk_mode: 'pelayan', menu_qr_mode: 'self_service', source: 'legacy_mixed' };
    }
    return { mode_restoran: 'tidak_layan_diri', kiosk_mode: 'pelayan', menu_qr_mode: 'pelayan', source: 'legacy_inferred' };
  }

  // Default warung baru: Tidak Layan Diri untuk Kios maupun Menu Kode QR.
  return { mode_restoran: 'tidak_layan_diri', kiosk_mode: 'pelayan', menu_qr_mode: 'pelayan', source: 'default' };
}

function normalizeTampilkanPelayan(raw) {
  let v = raw;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (Object.prototype.hasOwnProperty.call(v, 'tampilkan_pelayan')) v = v.tampilkan_pelayan;
    else if (Object.prototype.hasOwnProperty.call(v, 'value')) v = v.value;
    else return null;
  }
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (v === 1) return true;
    if (v === 0) return false;
    return null;
  }
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'tampil' || s === 'show' || s === 'ya') return true;
  if (s === 'false' || s === '0' || s === 'sembunyi' || s === 'hide' || s === 'tidak') return false;
  return null;
}

function resolveTampilkanPelayan(row = null) {
  const rawVal = (row && typeof row === 'object' && row.value !== undefined) ? row.value : row;
  const parsedObj = _parseSettingJsonObj(rawVal);
  const norm = parsedObj !== null
    ? normalizeTampilkanPelayan(parsedObj)
    : normalizeTampilkanPelayan(rawVal);
  if (norm === false) {
    return { tampilkan_pelayan: false, value: 'sembunyi', source: 'setting' };
  }
  if (norm === true) {
    return { tampilkan_pelayan: true, value: 'tampil', source: 'setting' };
  }
  return { tampilkan_pelayan: true, value: 'tampil', source: 'default' };
}

function buildNewShopSettingsEntries(kode, negaraRaw = DEFAULT_SHOP_NEGARA, overrides = {}, now = new Date().toISOString()) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const preset = getNegaraPreset(negaraRaw);
  if (!preset) {
    const err = new Error('Negara warung wajib dipilih (Indonesia atau Malaysia).');
    err.code = 'NEGARA_REQUIRED';
    err.status = 400;
    throw err;
  }
  const ov = (overrides && typeof overrides === 'object') ? overrides : {};
  const mataUangVal = (ov.mata_uang && typeof ov.mata_uang === 'object')
    ? ov.mata_uang
    : { simbol: preset.simbol, sen: preset.sen };
  const tzVal = (ov.tz && typeof ov.tz === 'object' && ov.tz.tz)
    ? { tz: normalizeTimezone(ov.tz.tz) }
    : { tz: preset.tz };
  const pajakVal = (ov.pajak && typeof ov.pajak === 'object')
    ? ov.pajak
    : {
        mode: preset.pajak_mode,
        labelCustom: '',
        pajakPersen: 0,
        servicePersen: 0,
        termasukPajak: false,
        serviceHanyaDineIn: false,
      };
  const modeRestoranVal = (ov.mode_restoran && typeof ov.mode_restoran === 'object' && normalizeModeRestoran(ov.mode_restoran.mode_restoran))
    ? { mode_restoran: normalizeModeRestoran(ov.mode_restoran.mode_restoran), updated_at: now }
    : { mode_restoran: 'tidak_layan_diri', updated_at: now };
  const resolvedMode = resolveModeRestoran({
    modeRestoranRow: modeRestoranVal,
    kioskCfgRow: ov.kiosk_config || null,
    menuQrCfgRow: ov.menu_qr_config || null,
  });
  const ovTampil = ov.tampilkan_pelayan !== undefined ? normalizeTampilkanPelayan(ov.tampilkan_pelayan) : null;
  const tampilPelayanBool = ovTampil === null ? true : ovTampil;
  return [
    {
      key: 'negara_' + cleanKode,
      value: { negara: preset.kode, kode_hp: preset.kode_hp, updated_at: now },
    },
    {
      key: 'mata_uang_' + cleanKode,
      value: mataUangVal,
    },
    {
      key: 'tz_' + cleanKode,
      value: tzVal,
    },
    {
      key: 'pajak_' + cleanKode,
      value: pajakVal,
    },
    {
      key: 'mode_restoran_' + cleanKode,
      value: { mode_restoran: resolvedMode.mode_restoran, updated_at: now },
    },
    {
      key: 'kiosk_config_' + cleanKode,
      value: { kiosk_mode: resolvedMode.kiosk_mode },
    },
    {
      key: 'menu_qr_config_' + cleanKode,
      value: { menu_qr_mode: resolvedMode.menu_qr_mode },
    },
    {
      key: 'tampilkan_pelayan_' + cleanKode,
      value: { tampilkan_pelayan: tampilPelayanBool, value: tampilPelayanBool ? 'tampil' : 'sembunyi', updated_at: now },
    },
  ];
}

function buildNewShopSettingsInsertStmts(env, kode, negaraRaw = DEFAULT_SHOP_NEGARA, overrides = {}, now = new Date().toISOString()) {
  if (!env || !env.DB) return [];
  const entries = buildNewShopSettingsEntries(kode, negaraRaw, overrides, now);
  return entries.map((e) => (
    env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(makeRowIdSafe(), e.key, JSON.stringify(e.value), now, now)
  ));
}

function normalizeShopCurrencySetting(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawSimbol = raw.simbol || raw.kode || raw.currency || '';
  if (!String(rawSimbol).trim()) return null;
  return normalizeCabangCurrencyGroup(rawSimbol, raw.sen);
}

function currencyInfoFromCode(code) {
  const c = String(code || '').trim().toUpperCase();
  if (c === 'IDR' || c === 'RP') return { code: 'IDR', simbol: 'Rp', sen: '0' };
  if (c === 'MYR' || c === 'RM') return { code: 'MYR', simbol: 'RM', sen: '2' };
  const norm = normalizeCabangCurrencyGroup(c, undefined);
  return norm || null;
}

function isSameCurrencySetting(curA, curB) {
  if (!curA || !curB) return false;
  return String(curA.code || '').toUpperCase() === String(curB.code || '').toUpperCase()
    && String(curA.simbol || '') === String(curB.simbol || '')
    && String(curA.sen) === String(curB.sen);
}

async function getShopEffectiveCurrencyInfo(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) {
    return { code: '', simbol: '', sen: '0', source: 'missing' };
  }
  try {
    const licRow = await d1First(env, 'licenses', 'SELECT negara FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]);
    const licNegara = licRow && licRow.negara ? normalizeNegaraKode(licRow.negara) : '';
    const licPreset = licNegara ? getNegaraPreset(licNegara) : null;
    if (licPreset && licPreset.currency) {
      return { ...currencyInfoFromCode(licPreset.currency), source: 'license' };
    }
  } catch (_) {}
  try {
    const negRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['negara_' + cleanKode]);
    if (negRow && negRow.value) {
      const rawNeg = String(negRow.value).trim();
      let negVal = rawNeg;
      try {
        const parsedNeg = JSON.parse(rawNeg);
        negVal = (parsedNeg && typeof parsedNeg === 'object') ? (parsedNeg.negara || parsedNeg.kode || '') : parsedNeg;
      } catch (_) {}
      const negKode = normalizeNegaraKode(negVal);
      if (negKode) {
        return { ...currencyInfoFromCode(getNegaraPreset(negKode).currency), source: 'negara_setting' };
      }
    }
  } catch (_) {}
  try {
    const muRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + cleanKode]);
    const parsedMu = parseCurrencyFromSettingRow(muRow);
    if (parsedMu && parsedMu.code) {
      return { ...parsedMu, source: 'setting' };
    }
  } catch (_) {}
  try {
    const tzRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]);
    if (tzRow && tzRow.value) {
      const parsed = JSON.parse(String(tzRow.value));
      if (parsed && parsed.tz) {
        const tzCurrency = getCurrencyForTimezone(parsed.tz);
        const tzInfo = tzCurrency ? currencyInfoFromCode(tzCurrency) : null;
        if (tzInfo) return { ...tzInfo, source: 'tz' };
      }
    }
  } catch (_) {}
  return { code: '', simbol: '', sen: '0', source: 'missing' };
}

const FINANCIAL_DATA_TABLES = Object.freeze([
  'orders',
  'payment_transactions',
  'payment_parts',
  'pembelian',
  'pembelian_bayar',
  'akun_mutasi',
  'biaya',
]);

async function findShopFinancialData(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const counts = {};
  const tables = [];
  let totalRows = 0;
  if (!cleanKode || !env || !env.DB) {
    return { hasData: false, counts, tables, totalRows };
  }
  for (const tbl of FINANCIAL_DATA_TABLES) {
    try {
      const row = await env.DB.prepare(`SELECT COUNT(1) AS cnt FROM ${tbl} WHERE kedai = ?`).bind(cleanKode).first();
      const cnt = Number(row && row.cnt) || 0;
      counts[tbl] = cnt;
      if (cnt > 0) {
        tables.push(tbl);
        totalRows += cnt;
      }
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (!/no such table/i.test(msg)) throw e;
      counts[tbl] = 0;
    }
  }
  try {
    const rekapRow = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['rekap_bulanan_' + cleanKode]);
    if (rekapRow && rekapRow.value) {
      const parsed = JSON.parse(String(rekapRow.value));
      const hasEntries = (Array.isArray(parsed) && parsed.length > 0)
        || (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0);
      if (hasEntries) {
        counts.rekap_bulanan = 1;
        tables.push('rekap_bulanan');
        totalRows += 1;
      }
    }
  } catch (_) {}
  return { hasData: tables.length > 0, counts, tables, totalRows };
}

async function checkCurrencyChangeAllowed(env, kode, nextData) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const next = normalizeShopCurrencySetting(nextData);
  if (!next || !next.code) {
    return {
      ok: false,
      status: 400,
      code: 'CURRENCY_INVALID',
      error: 'Simbol mata uang wajib diisi.',
    };
  }
  const current = await getShopEffectiveCurrencyInfo(env, cleanKode);
  if (isSameCurrencySetting(current, next)) {
    return { ok: true, allowed: true, unchanged: true, current, next };
  }
  const fin = await findShopFinancialData(env, cleanKode);
  if (fin.hasData) {
    return {
      ok: false,
      status: 409,
      code: 'CURRENCY_LOCKED',
      error: 'Mata uang warung tidak boleh diubah karena sudah ada data keuangan (' + fin.tables.join(', ') + '). Hubungi tim dukungan untuk pembukaan kunci manual.',
      mata_uang_lama: { code: current.code, simbol: current.simbol, sen: current.sen },
      mata_uang_baru: { code: next.code, simbol: next.simbol, sen: next.sen },
      penanda: fin.tables,
      jumlah_data: fin.counts,
    };
  }
  return { ok: true, allowed: true, unchanged: false, current, next };
}

async function adminUnlockAndChangeCurrency(_env, _params) {
  return {
    ok: false,
    status: 409,
    code: 'MATA_UANG_LOCKED',
    error: 'Perubahan mata uang terpisah dari negara telah dikunci. Mata uang selalu mengikuti negara di lisensi. Gunakan koreksi negara (/api/admin/negara/koreksi) jika salah pilih negara saat daftar.',
  };
}

function parseCurrencyFromSettingRow(muRow) {
  if (!muRow || !muRow.value) return null;
  try {
    const parsedMu = JSON.parse(String(muRow.value));
    return normalizeShopCurrencySetting(parsedMu);
  } catch (_) {
    return null;
  }
}

async function getShopCurrency(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return DEFAULT_SHOP_CURRENCY;
  try {
    const licRow = await d1First(env, 'licenses', 'SELECT negara FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]);
    const licNegara = normalizeNegaraKode(licRow && licRow.negara);
    if (licNegara && NEGARA_PRESETS[licNegara] && NEGARA_PRESETS[licNegara].currency) {
      return NEGARA_PRESETS[licNegara].currency;
    }
  } catch (_) {}
  try {
    const negRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['negara_' + cleanKode]);
    if (negRow && negRow.value) {
      const rawNeg = String(negRow.value).trim();
      let negVal = rawNeg;
      try {
        const parsedNeg = JSON.parse(rawNeg);
        negVal = (parsedNeg && typeof parsedNeg === 'object') ? (parsedNeg.negara || parsedNeg.kode || '') : parsedNeg;
      } catch (_) {}
      const negNorm = normalizeNegaraKode(negVal);
      if (negNorm && NEGARA_PRESETS[negNorm] && NEGARA_PRESETS[negNorm].currency) {
        return NEGARA_PRESETS[negNorm].currency;
      }
    }
  } catch (_) {}
  try {
    const muRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + cleanKode]);
    const parsedMu = parseCurrencyFromSettingRow(muRow);
    if (parsedMu && parsedMu.code) return parsedMu.code;
  } catch (_) {}
  try {
    const tzRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]);
    if (tzRow && tzRow.value) {
      const parsed = JSON.parse(String(tzRow.value));
      if (parsed && parsed.tz) {
        const tzCur = getCurrencyForTimezone(parsed.tz);
        if (tzCur) return tzCur;
      }
    }
  } catch (_) {}
  return '';
}

async function getShopTimezone(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env.DB) return DEFAULT_SHOP_TIMEZONE;
  const bucket = getMemCacheBucket(env);
  const now = Date.now();
  if (bucket && bucket.tz.has(cleanKode)) {
    const cached = bucket.tz.get(cleanKode);
    if (cached && cached.expiresAt > now) return cached.value;
    bucket.tz.delete(cleanKode);
  }
  let resolved = DEFAULT_SHOP_TIMEZONE;
  try {
    const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]);
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      if (parsed && parsed.tz) resolved = normalizeTimezone(parsed.tz);
    }
  } catch (_) {}
  if (bucket) {
    bucket.tz.set(cleanKode, { value: resolved, expiresAt: now + MEM_TTL_TZ_MS });
  }
  return resolved;
}

function buildTzAndCurrencyResult(tzRow, muRow) {
  let tzRaw = '';
  let tz = DEFAULT_SHOP_TIMEZONE;
  let tzFallback = true;
  let tzFallbackReason = 'missing';
  let hasValidTzSetting = false;
  let currencyObj = null;

  if (tzRow && tzRow.value) {
    try {
      const parsedTz = JSON.parse(String(tzRow.value));
      const candidate = String((parsedTz && parsedTz.tz) || '').trim();
      if (candidate) {
        tzRaw = candidate;
        const mappedCandidate = candidate === 'Asia/Singapura' ? 'Asia/Singapore' : candidate;
        try {
          new Intl.DateTimeFormat('en-CA', { timeZone: mappedCandidate }).format(new Date());
          tz = mappedCandidate;
          tzFallback = false;
          tzFallbackReason = '';
          hasValidTzSetting = true;
        } catch (_) {
          tz = DEFAULT_SHOP_TIMEZONE;
          tzFallback = true;
          tzFallbackReason = 'invalid';
        }
      }
    } catch (_) {
      tzFallback = true;
      tzFallbackReason = 'invalid';
    }
  }
  if (muRow && muRow.value) {
    currencyObj = parseCurrencyFromSettingRow(muRow);
  }

  let currencyFallback = false;
  if (!currencyObj) {
    if (hasValidTzSetting) {
      const code = getCurrencyForTimezone(tz);
      if (code) {
        currencyObj = {
          code,
          simbol: formatCurrencyLabel(code),
          sen: code === 'IDR' ? '0' : '2',
        };
      } else {
        currencyObj = { code: '', simbol: '', sen: '0' };
        currencyFallback = true;
      }
    } else {
      currencyObj = {
        code: '',
        simbol: '',
        sen: '0',
      };
      currencyFallback = true;
    }
  }

  return {
    tz,
    tzRaw,
    tzFallback,
    tzFallbackReason,
    currency: currencyObj.code,
    simbol: currencyObj.simbol,
    sen: currencyObj.sen,
    currencyFallback,
  };
}

async function resolveShopTzAndCurrency(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (cleanKode && env && env.DB) {
    const [tzRow, muRow] = await Promise.all([
      d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]).catch(() => null),
      d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + cleanKode]).catch(() => null),
    ]);
    return buildTzAndCurrencyResult(tzRow, muRow);
  }
  return buildTzAndCurrencyResult(null, null);
}

async function upsertSettingJson(env, key, obj, now = new Date().toISOString()) {
  const valStr = JSON.stringify(obj);
  const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
  if (existing && existing.id) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existing.id]);
    return existing.id;
  }
  const rid = makeRowIdSafe();
  await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, key, valStr, now, now]);
  return rid;
}

async function getShopNegara(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env?.DB) {
    return {
      kedai: cleanKode,
      negara: '',
      nama_negara: '',
      kode_hp: '',
      kode_hp_label: '',
      preset: null,
      inferred: false,
      inferred_from: 'missing',
      code: 'NEGARA_REQUIRED',
    };
  }
  try {
    const licRow = await d1First(env, 'licenses', 'SELECT negara FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]);
    const licNorm = normalizeNegaraKode(licRow && licRow.negara);
    if (licNorm && NEGARA_PRESETS[licNorm]) {
      const preset = NEGARA_PRESETS[licNorm];
      return {
        kedai: cleanKode,
        negara: preset.kode,
        nama_negara: preset.nama,
        kode_hp: preset.kode_hp,
        kode_hp_label: preset.kode_hp_label,
        preset,
        inferred: false,
        inferred_from: 'license',
      };
    }
  } catch (_) {}

  try {
    const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['negara_' + cleanKode]);
    if (row && row.value) {
      const rawNeg = String(row.value).trim();
      let negVal = rawNeg;
      try {
        const parsed = JSON.parse(rawNeg);
        negVal = (parsed && typeof parsed === 'object') ? (parsed.negara || parsed.kode || '') : parsed;
      } catch (_) {}
      const norm = normalizeNegaraKode(negVal);
      if (norm && NEGARA_PRESETS[norm]) {
        const preset = NEGARA_PRESETS[norm];
        return {
          kedai: cleanKode,
          negara: preset.kode,
          nama_negara: preset.nama,
          kode_hp: preset.kode_hp,
          kode_hp_label: preset.kode_hp_label,
          preset,
          inferred: false,
          inferred_from: 'setting',
        };
      }
    }
  } catch (_) {}

  // Warung lama tanpa pengaturan negara: tebak dari mata_uang lalu tz (konsisten dengan getShopCurrency & pengisian ulang 4B), tanpa mengubah data apa pun.
  try {
    const muRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + cleanKode]);
    const parsedMu = parseCurrencyFromSettingRow(muRow);
    if (parsedMu && parsedMu.code) {
      const inferredKode = inferNegaraFromCurrency(parsedMu.code) || inferNegaraFromCurrency(parsedMu.simbol);
      if (inferredKode && NEGARA_PRESETS[inferredKode]) {
        const preset = NEGARA_PRESETS[inferredKode];
        return {
          kedai: cleanKode,
          negara: preset.kode,
          nama_negara: preset.nama,
          kode_hp: preset.kode_hp,
          kode_hp_label: preset.kode_hp_label,
          preset,
          inferred: true,
          inferred_from: 'mata_uang',
        };
      }
    }
  } catch (_) {}

  try {
    const tzRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]);
    if (tzRow && tzRow.value) {
      const parsedTz = JSON.parse(String(tzRow.value));
      if (parsedTz && parsedTz.tz) {
        const tzCurrency = getCurrencyForTimezone(parsedTz.tz);
        const inferredKode = inferNegaraFromCurrency(tzCurrency);
        if (inferredKode && NEGARA_PRESETS[inferredKode]) {
          const preset = NEGARA_PRESETS[inferredKode];
          return {
            kedai: cleanKode,
            negara: preset.kode,
            nama_negara: preset.nama,
            kode_hp: preset.kode_hp,
            kode_hp_label: preset.kode_hp_label,
            preset,
            inferred: true,
            inferred_from: 'tz',
          };
        }
      }
    }
  } catch (_) {}

  return {
    kedai: cleanKode,
    negara: '',
    nama_negara: '',
    kode_hp: '',
    kode_hp_label: '',
    preset: null,
    inferred: false,
    inferred_from: 'missing',
    code: 'NEGARA_REQUIRED',
  };
}

async function loadCoreShopSettings(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const negaraInfo = await getShopNegara(env, cleanKode);
  const preset = negaraInfo.preset || null;
  let tzRow = null;
  let muRow = null;
  let pajakRow = null;
  if (cleanKode && env && env.DB) {
    [tzRow, muRow, pajakRow] = await Promise.all([
      d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]).catch(() => null),
      d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + cleanKode]).catch(() => null),
      d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + cleanKode]).catch(() => null),
    ]);
  }
  const tzCur = buildTzAndCurrencyResult(tzRow, muRow);
  let pajakObj = {
    mode: preset ? preset.pajak_mode : '',
    pajakPersen: 0,
    servicePersen: 0,
    termasukPajak: false,
    serviceHanyaDineIn: false,
    labelCustom: '',
  };
  if (pajakRow && pajakRow.value) {
    try {
      const parsedPajak = JSON.parse(String(pajakRow.value));
      if (parsedPajak && typeof parsedPajak === 'object') {
        pajakObj = {
          mode: parsedPajak.mode || (preset ? preset.pajak_mode : ''),
          pajakPersen: Math.max(0, Math.min(100, Number(parsedPajak.pajakPersen) || 0)),
          servicePersen: Math.max(0, Math.min(100, Number(parsedPajak.servicePersen) || 0)),
          termasukPajak: !!parsedPajak.termasukPajak,
          serviceHanyaDineIn: !!parsedPajak.serviceHanyaDineIn,
          labelCustom: String(parsedPajak.labelCustom || '').trim(),
        };
      }
    } catch (_) {}
  }
  return {
    negara: {
      negara: negaraInfo.negara,
      kode_hp: negaraInfo.kode_hp || (preset ? preset.kode_hp : '') || '',
      inferred: !!negaraInfo.inferred,
      inferred_from: negaraInfo.inferred_from || '',
      ...(negaraInfo.code ? { code: negaraInfo.code } : {}),
    },
    mata_uang: {
      simbol: tzCur.simbol,
      sen: tzCur.sen,
    },
    tz: {
      tz: tzCur.tz,
    },
    pajak: pajakObj,
  };
}

async function setShopNegara(env, kode, negaraRaw, { applyPreset = true } = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const norm = normalizeNegaraKode(negaraRaw);
  if (!norm || !NEGARA_PRESETS[norm]) {
    return { ok: false, status: 400, error: 'Pilihan negara hanya Malaysia (MY) atau Indonesia (ID).' };
  }
  if (!cleanKode || !env?.DB) {
    console.error('[config] Database D1 (DB) belum di-bind di environment server (setShopNegara).');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }
  const preset = NEGARA_PRESETS[norm];
  // Cek kunci mata uang SEBELUM menulis apa pun agar penolakan bersifat utuh (tidak ada perubahan sebagian).
  if (applyPreset) {
    const curCheck = await checkCurrencyChangeAllowed(env, cleanKode, { simbol: preset.simbol, sen: preset.sen });
    if (!curCheck.ok) {
      return curCheck;
    }
  }
  const now = new Date().toISOString();

  await upsertSettingJson(env, 'negara_' + cleanKode, {
    negara: preset.kode,
    kode_hp: preset.kode_hp,
    updated_at: now,
  }, now);

  let applied = null;
  let gatewayResetAktif = false;

  if (applyPreset) {
    const mataUangObj = { simbol: preset.simbol, sen: preset.sen };
    const tzObj = { tz: preset.tz };

    // Pertahankan persen pajak/service lama bila ada, hanya ganti label mode sesuai negara.
    let pajakObj = {
      mode: preset.pajak_mode,
      labelCustom: '',
      pajakPersen: 0,
      servicePersen: 0,
      termasukPajak: false,
      serviceHanyaDineIn: false,
    };
    try {
      const existingPajak = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + cleanKode]);
      if (existingPajak && existingPajak.value) {
        const prev = JSON.parse(String(existingPajak.value));
        if (prev && typeof prev === 'object') {
          pajakObj = {
            ...prev,
            mode: preset.pajak_mode,
            labelCustom: '',
          };
        }
      }
    } catch (_) {}

    await Promise.all([
      upsertSettingJson(env, 'mata_uang_' + cleanKode, mataUangObj, now),
      upsertSettingJson(env, 'tz_' + cleanKode, tzObj, now),
      upsertSettingJson(env, 'pajak_' + cleanKode, pajakObj, now),
    ]);
    invalidateShopTzCache(env, cleanKode);

    // Atur penyedia gateway bawaan & isi otomatis negara; jika penyedia berubah dari konfigurasi aktif sebelumnya, nonaktifkan dulu agar kunci lama tidak salah kirim.
    try {
      const existingGw = await d1First(env, 'payment_gateway_config', 'SELECT * FROM payment_gateway_config WHERE kedai = ? LIMIT 1', [cleanKode]);
      if (existingGw && existingGw.id) {
        const prevProvider = String(existingGw.provider || '').trim().toLowerCase();
        const wasAktif = Number(existingGw.aktif) === 1;
        if (prevProvider !== preset.gateway_provider) {
          if (wasAktif) gatewayResetAktif = true;
          await d1Run(
            env,
            'UPDATE payment_gateway_config SET negara = ?, provider = ?, aktif = ?, updated_at = ? WHERE id = ?',
            [preset.kode, preset.gateway_provider, wasAktif ? 0 : Number(existingGw.aktif || 0), now, existingGw.id]
          );
        } else if (String(existingGw.negara || '').trim().toUpperCase() !== preset.kode) {
          await d1Run(
            env,
            'UPDATE payment_gateway_config SET negara = ?, updated_at = ? WHERE id = ?',
            [preset.kode, now, existingGw.id]
          );
        }
      } else {
        await d1Run(
          env,
          'INSERT INTO payment_gateway_config (id, kedai, negara, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?)',
          [makeRowIdSafe(), cleanKode, preset.kode, preset.gateway_provider, 'sandbox', '', '', '', now]
        );
      }
    } catch (_) {}

    applied = {
      mata_uang: mataUangObj,
      tz: tzObj.tz,
      pajak: pajakObj,
      gateway_provider: preset.gateway_provider,
      gateway_reset_aktif: gatewayResetAktif,
      kode_hp: preset.kode_hp,
      kode_hp_label: preset.kode_hp_label,
    };
  }

  return {
    ok: true,
    status: 200,
    kedai: cleanKode,
    negara: preset.kode,
    nama_negara: preset.nama,
    kode_hp: preset.kode_hp,
    kode_hp_label: preset.kode_hp_label,
    preset,
    inferred: false,
    inferred_from: 'setting',
    applied,
  };
}

async function adminCorrectShopNegara(env, { kode, negara, alasan, oleh = 'ADMIN' }) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const cleanAlasan = String(alasan || '').trim().slice(0, 500);
  const cleanOleh = String(oleh || 'ADMIN').trim().slice(0, 80) || 'ADMIN';
  if (!cleanKode) return { ok: false, status: 400, error: 'Kode warung wajib diisi.' };
  const rawNeg = String(negara || '').trim();
  if (!rawNeg) return { ok: false, status: 400, code: 'NEGARA_REQUIRED', error: 'Pilih negara wajib (Malaysia atau Indonesia).' };
  const norm = normalizeNegaraKode(rawNeg);
  if (!norm || !NEGARA_PRESETS[norm]) {
    return { ok: false, status: 400, code: 'NEGARA_INVALID', error: 'Pilihan negara hanya Malaysia (MY) atau Indonesia (ID).' };
  }
  if (!cleanAlasan) return { ok: false, status: 400, error: 'Alasan pembetulan negara wajib diisi.' };
  if (!env || !env.DB) {
    console.error('[config] Database D1 (DB) belum di-bind di environment server (adminCorrectShopNegara).');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }

  const lic = await d1First(env, 'licenses', 'SELECT id, kode_warung, negara, mata_uang FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]);
  if (!lic) return { ok: false, status: 404, error: 'Warung tidak ditemukan: ' + cleanKode };

  const fin = await findShopFinancialData(env, cleanKode);
  if (fin.hasData) {
    return {
      ok: false,
      status: 409,
      code: 'NEGARA_LOCKED',
      error: 'Negara warung tidak dapat diubah karena sudah ada transaksi/data keuangan (' + fin.tables.join(', ') + ').',
      penanda: fin.tables,
      jumlah_data: fin.counts,
    };
  }

  const prevNegaraInfo = await getShopNegara(env, cleanKode);
  const res = await setShopNegara(env, cleanKode, norm, { applyPreset: true });
  if (!res.ok) return res;

  const now = new Date().toISOString();
  const presetBaru = getNegaraPreset(norm);
  const mataUangLama = String(lic.mata_uang || '').trim().toUpperCase();
  const mataUangBaru = presetBaru.currency;
  await d1Run(
    env,
    'UPDATE licenses SET negara = ?, mata_uang = ?, updated_at = ? WHERE id = ?',
    [norm, mataUangBaru, now, lic.id]
  );

  // Pastikan payment_gateway_config.negara selalu ikut sinkron (perbarui jika ada, sisipkan bawaan nonaktif jika belum ada).
  const existingGw = await d1First(env, 'payment_gateway_config', 'SELECT id, negara, provider, aktif FROM payment_gateway_config WHERE kedai = ? LIMIT 1', [cleanKode]);
  if (existingGw && existingGw.id) {
    if (String(existingGw.negara || '').trim().toUpperCase() !== norm) {
      await d1Run(
        env,
        'UPDATE payment_gateway_config SET negara = ?, updated_at = ? WHERE id = ?',
        [norm, now, existingGw.id]
      );
    }
  } else {
    await d1Run(
      env,
      'INSERT INTO payment_gateway_config (id, kedai, negara, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?)',
      [makeRowIdSafe(), cleanKode, norm, presetBaru.gateway_provider, 'sandbox', '', '', '', now]
    );
  }

  const logId = makeRowIdSafe();
  const detailObj = {
    siapa: cleanOleh,
    kapan: now,
    warung: cleanKode,
    negara_lama: prevNegaraInfo.negara,
    negara_baru: norm,
    mata_uang_lama: mataUangLama,
    mata_uang_baru: mataUangBaru,
    alasan: cleanAlasan,
    applied: res.applied,
  };
  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [logId, cleanKode, 'ADMIN_KOREKSI_NEGARA', JSON.stringify(detailObj), cleanOleh, prevNegaraInfo.negara || '-', norm, now, now]
  );

  return {
    ...res,
    negara_lama: prevNegaraInfo.negara,
    negara_baru: norm,
    mata_uang_lama: mataUangLama,
    mata_uang_baru: mataUangBaru,
    oleh: cleanOleh,
    alasan: cleanAlasan,
    waktu: now,
    log_id: logId,
  };
}

const GROW_ALLOWED_BAHASA = Object.freeze(['ms', 'id', 'en']);

function normalizeGrowBahasa(raw) {
  const b = String(raw || '').trim().toLowerCase();
  return GROW_ALLOWED_BAHASA.includes(b) ? b : 'ms';
}

async function getShopBahasa(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env?.DB) return 'ms';
  try {
    const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['bahasa_' + cleanKode]);
    if (row && row.value) {
      const val = String(row.value).trim();
      if (GROW_ALLOWED_BAHASA.includes(val.toLowerCase())) return val.toLowerCase();
      try {
        const parsed = JSON.parse(val);
        if (parsed && parsed.bahasa) return normalizeGrowBahasa(parsed.bahasa);
      } catch (_) {}
    }
  } catch (_) {}
  return 'ms';
}

async function setShopBahasa(env, kode, bahasa) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const safe = normalizeGrowBahasa(bahasa);
  if (!cleanKode || !env?.DB) return safe;
  const key = 'bahasa_' + cleanKode;
  const now = new Date().toISOString();
  const valStr = JSON.stringify({ bahasa: safe, updated_at: now });
  const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
  if (existing && existing.id) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existing.id]);
  } else {
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, valStr, now, now]);
  }
  return safe;
}

async function seedDemoShopIfEmpty(db, hashPin, negaraRaw = '') {
  const existing = await db.prepare('SELECT id FROM licenses LIMIT 1').first();
  if (existing) return;

  const normNeg = normalizeNegaraKode(negaraRaw);
  const demoPreset = normNeg ? getNegaraPreset(normNeg) : null;
  if (!demoPreset) {
    const err = new Error('Negara warung contoh wajib dipilih (Indonesia atau Malaysia).');
    err.code = 'NEGARA_REQUIRED';
    err.status = 400;
    throw err;
  }

  const now = new Date().toISOString();
  const expDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const kode = 'KM-DEMO-2026';
  const pinBosHash = await hashPin('1234');
  const pinKasirHash = await hashPin('2222');
  const pinPelayanHash = await hashPin('1111');
  const pinDapurHash = await hashPin('3333');

  await db
    .prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      'lic_demo_1',
      kode,
      'Restoran Demo KasirMudah',
      'demo@kasirmudah.app',
      pinBosHash,
      1,
      expDate,
      'TRIAL',
      'bulanan',
      '',
      5,
      10,
      5,
      5,
      999999,
      999999,
      1,
      demoPreset.kode,
      demoPreset.currency,
      now,
      now
    )
    .run();

  await db
    .prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind('dap_demo_1', kode, 'Dapur Utama', now, now)
    .run();
  await db
    .prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind('dap_demo_2', kode, 'Minuman', now, now)
    .run();

  for (let i = 1; i <= 4; i++) {
    await db
      .prepare('INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind('mj_demo_' + i, kode, 'Meja ' + i, now, now)
      .run();
  }

  const menus = [
    ['mn_demo_1', 'Nasi Goreng Spesial', 15, 7, 'dap_demo_1', 'Makanan', 50],
    ['mn_demo_2', 'Ayam Bakar Madu', 18, 9, 'dap_demo_1', 'Makanan', 50],
    ['mn_demo_3', 'Es Teh Manis', 4, 1, 'dap_demo_2', 'Minuman', 50],
    ['mn_demo_4', 'Kopi Susu', 7, 2, 'dap_demo_2', 'Minuman', 50],
  ];
  const menuBatch = [];
  for (let idx = 0; idx < menus.length; idx++) {
    const [id, nama, harga, modal, dapurId, kategori, stokAwal] = menus[idx];
    menuBatch.push(
      db.prepare(
        'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, dapur_id, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, kode, nama, harga, modal, '', dapurId, kategori, stokAwal, 0, '', now, now)
    );
    if (stokAwal > 0) {
      menuBatch.push(
        db.prepare(
          'INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind('ps_demo_' + (idx + 1), kode, id, '', 'awal', stokAwal, 0, stokAwal, 'Seed menu demo', 'seed', id, 'system', 'seed', now)
      );
    }
  }
  await db.batch(menuBatch);

  const stafs = [
    ['st_demo_1', 'Ani', 'Kasir', pinKasirHash, ''],
    ['st_demo_2', 'Budi', 'Pelayan', pinPelayanHash, ''],
    ['st_demo_3', 'Chef Rina', 'Dapur', pinDapurHash, 'Dapur Utama'],
  ];
  for (const [id, nama, peran, pin, dapur] of stafs) {
    await db
      .prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, kode, nama, peran, pin, dapur, now, now)
      .run();
  }

  await db
    .prepare(
      'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind('pg_demo_1', kode, 'Restoran Demo KasirMudah', 'Buka', '', '', 1, '08:00 - 22:00', '', '', '', '', now, now)
    .run();

  const demoSettingsStmts = buildNewShopSettingsInsertStmts({ DB: db }, kode, demoPreset.kode, {}, now);
  if (demoSettingsStmts.length) {
    await db.batch(demoSettingsStmts);
  }
}

export {
  BACKUP_TIMEZONE,
  MEM_TTL_TZ_MS,
  NEGARA_PRESETS,
  DEFAULT_SHOP_NEGARA,
  normalizeNegaraKode,
  inferNegaraFromCurrency,
  getNegaraPreset,
  isGatewayProviderAllowedForNegara,
  isTimezoneAllowedForNegara,
  isPajakModeAllowedForNegara,
  getMetodeNonTunaiForNegara,
  isEinvoiceJenisAllowedForNegara,
  isPaymentMethodAllowedForNegara,
  MODE_RESTORAN_VALUES,
  normalizeModeRestoran,
  resolveModeRestoran,
  normalizeTampilkanPelayan,
  resolveTampilkanPelayan,
  buildNewShopSettingsEntries,
  buildNewShopSettingsInsertStmts,
  normalizeShopCurrencySetting,
  currencyInfoFromCode,
  isSameCurrencySetting,
  getShopEffectiveCurrencyInfo,
  FINANCIAL_DATA_TABLES,
  findShopFinancialData,
  checkCurrencyChangeAllowed,
  adminUnlockAndChangeCurrency,
  parseCurrencyFromSettingRow,
  getShopNegara,
  setShopNegara,
  adminCorrectShopNegara,
  loadCoreShopSettings,
  getShopCurrency,
  getShopTimezone,
  DEFAULT_SHOP_TIMEZONE,
  buildTzAndCurrencyResult,
  resolveShopTzAndCurrency,
  GROW_ALLOWED_BAHASA,
  normalizeGrowBahasa,
  getShopBahasa,
  setShopBahasa,
  seedDemoShopIfEmpty,
};
