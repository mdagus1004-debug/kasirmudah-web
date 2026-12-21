// worker/toko.mjs - Shop timezone, currency, and default timezone settings helpers extracted from worker.mjs
import { DEFAULT_SHOP_CURRENCY, formatCurrencyLabel, getCurrencyForTimezone, makeRowIdSafe, normalizeCabangCurrencyGroup, normalizeTimezone } from './helpers.mjs';
import { getMemCacheBucket, invalidateShopTzCache } from './cache.mjs';
import { d1First, d1Run } from './d1.mjs';

const BACKUP_TIMEZONE = 'Asia/Kuala_Lumpur';

const MEM_TTL_TZ_MS = 5 * 60 * 1000;

const NEGARA_PRESETS = Object.freeze({
  MY: Object.freeze({
    kode: 'MY',
    nama: 'Malaysia',
    simbol: 'RM',
    currency: 'MYR',
    sen: '2',
    tz: 'Asia/Kuala_Lumpur',
    pajak_mode: 'ms',
    pajak_label: 'SST',
    gateway_provider: 'billplz',
    kode_hp: '60',
    kode_hp_label: '+60',
  }),
  ID: Object.freeze({
    kode: 'ID',
    nama: 'Indonesia',
    simbol: 'Rp',
    currency: 'IDR',
    sen: '0',
    tz: 'Asia/Jakarta',
    pajak_mode: 'id',
    pajak_label: 'Pajak Restoran',
    gateway_provider: 'midtrans',
    kode_hp: '62',
    kode_hp_label: '+62',
  }),
});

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
  const norm = normalizeNegaraKode(negaraKode) || 'MY';
  return NEGARA_PRESETS[norm] || NEGARA_PRESETS.MY;
}

function parseCurrencyFromSettingRow(muRow) {
  if (!muRow || !muRow.value) return null;
  try {
    const parsedMu = JSON.parse(String(muRow.value));
    if (!parsedMu || typeof parsedMu !== 'object') return null;
    const raw = parsedMu.simbol || parsedMu.kode || parsedMu.currency || '';
    if (!String(raw).trim()) return null;
    return normalizeCabangCurrencyGroup(raw, parsedMu.sen);
  } catch (_) {
    return null;
  }
}

async function getShopCurrency(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return DEFAULT_SHOP_CURRENCY;
  try {
    const muRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + cleanKode]);
    const parsedMu = parseCurrencyFromSettingRow(muRow);
    if (parsedMu && parsedMu.code) return parsedMu.code;
  } catch (_) {}
  try {
    const tzRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]);
    if (tzRow && tzRow.value) {
      const parsed = JSON.parse(String(tzRow.value));
      if (parsed && parsed.tz) return getCurrencyForTimezone(parsed.tz);
    }
  } catch (_) {}
  return DEFAULT_SHOP_CURRENCY;
}

async function getShopTimezone(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env.DB) return 'Asia/Jakarta';
  const bucket = getMemCacheBucket(env);
  const now = Date.now();
  if (bucket && bucket.tz.has(cleanKode)) {
    const cached = bucket.tz.get(cleanKode);
    if (cached && cached.expiresAt > now) return cached.value;
    bucket.tz.delete(cleanKode);
  }
  let resolved = 'Asia/Jakarta';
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

const DEFAULT_SHOP_TIMEZONE = 'Asia/Jakarta';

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
      currencyObj = {
        code,
        simbol: formatCurrencyLabel(code),
        sen: code === 'IDR' ? '0' : '2',
      };
    } else {
      currencyObj = {
        code: DEFAULT_SHOP_CURRENCY,
        simbol: formatCurrencyLabel(DEFAULT_SHOP_CURRENCY),
        sen: '2',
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
    const preset = NEGARA_PRESETS.MY;
    return {
      kedai: cleanKode,
      negara: preset.kode,
      nama_negara: preset.nama,
      kode_hp: preset.kode_hp,
      kode_hp_label: preset.kode_hp_label,
      preset,
      inferred: true,
      inferred_from: 'default',
    };
  }
  try {
    const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['negara_' + cleanKode]);
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      const norm = normalizeNegaraKode(parsed && (parsed.negara || parsed.kode || parsed));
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

  // Kedai lama tanpa pengaturan negara: tebak hanya dari mata_uang, tanpa mengubah data apa pun.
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

  const fallback = NEGARA_PRESETS.MY;
  return {
    kedai: cleanKode,
    negara: fallback.kode,
    nama_negara: fallback.nama,
    kode_hp: fallback.kode_hp,
    kode_hp_label: fallback.kode_hp_label,
    preset: fallback,
    inferred: true,
    inferred_from: 'default',
  };
}

async function setShopNegara(env, kode, negaraRaw, { applyPreset = true } = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const norm = normalizeNegaraKode(negaraRaw);
  if (!norm || !NEGARA_PRESETS[norm]) {
    return { ok: false, status: 400, error: 'Pilihan negara hanya Malaysia (MY) atau Indonesia (ID).' };
  }
  if (!cleanKode || !env?.DB) {
    return { ok: false, status: 503, error: 'Database D1 (DB) belum di-bind di environment server.' };
  }
  const preset = NEGARA_PRESETS[norm];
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

    // Atur default provider gateway; jika provider berubah dari config aktif sebelumnya, nonaktifkan dulu agar kunci lama tidak salah kirim.
    try {
      const existingGw = await d1First(env, 'payment_gateway_config', 'SELECT * FROM payment_gateway_config WHERE kedai = ? LIMIT 1', [cleanKode]);
      if (existingGw && existingGw.id) {
        const prevProvider = String(existingGw.provider || '').trim().toLowerCase();
        const wasAktif = Number(existingGw.aktif) === 1;
        if (prevProvider !== preset.gateway_provider) {
          if (wasAktif) gatewayResetAktif = true;
          await d1Run(
            env,
            'UPDATE payment_gateway_config SET provider = ?, aktif = ?, updated_at = ? WHERE id = ?',
            [preset.gateway_provider, wasAktif ? 0 : Number(existingGw.aktif || 0), now, existingGw.id]
          );
        }
      } else {
        await d1Run(
          env,
          'INSERT INTO payment_gateway_config (id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?)',
          [makeRowIdSafe(), cleanKode, preset.gateway_provider, 'sandbox', '', '', '', now]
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

export {
  BACKUP_TIMEZONE,
  MEM_TTL_TZ_MS,
  NEGARA_PRESETS,
  normalizeNegaraKode,
  inferNegaraFromCurrency,
  getNegaraPreset,
  parseCurrencyFromSettingRow,
  getShopNegara,
  setShopNegara,
  getShopCurrency,
  getShopTimezone,
  DEFAULT_SHOP_TIMEZONE,
  buildTzAndCurrencyResult,
  resolveShopTzAndCurrency,
  GROW_ALLOWED_BAHASA,
  normalizeGrowBahasa,
  getShopBahasa,
  setShopBahasa,
};
