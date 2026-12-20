// worker/toko.mjs - Shop timezone, currency, and default timezone settings helpers extracted from worker.mjs
import { DEFAULT_SHOP_CURRENCY, formatCurrencyLabel, getCurrencyForTimezone, makeRowIdSafe, normalizeCabangCurrencyGroup, normalizeTimezone } from './helpers.mjs';
import { getMemCacheBucket } from './cache.mjs';
import { d1First, d1Run } from './d1.mjs';

const BACKUP_TIMEZONE = 'Asia/Kuala_Lumpur';

const MEM_TTL_TZ_MS = 5 * 60 * 1000;

async function getShopCurrency(env, kode) { // PERBAIKAN IDR: ambil mata uang toko dari settings tz_KODE (default MYR jika tidak ketemu)
  const cleanKode = String(kode || '').trim().toUpperCase(); // PERBAIKAN IDR: bersihkan kode warung
  if (!cleanKode || !env || !env.DB) return 'MYR'; // PERBAIKAN IDR: jika tidak ketemu = MYR
  try {
    const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + cleanKode]); // PERBAIKAN IDR: baca timezone toko
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      if (parsed && parsed.tz) return getCurrencyForTimezone(parsed.tz); // PERBAIKAN IDR: petakan timezone ke IDR atau MYR
    }
  } catch (_) {}
  return 'MYR'; // PERBAIKAN IDR: jika tidak ketemu = MYR
} // PERBAIKAN IDR: akhir getShopCurrency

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
    try {
      const parsedMu = JSON.parse(String(muRow.value));
      if (parsedMu && parsedMu.simbol) {
        currencyObj = normalizeCabangCurrencyGroup(parsedMu.simbol, parsedMu.sen);
      }
    } catch (_) {}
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
