// worker/helpers.mjs - Pure helper functions extracted from worker.mjs

const ALLOWED_CORS_ORIGINS = new Set([
  'https://kasirmudah.app',
  'https://www.kasirmudah.app',
  'https://app.kasirmudah.app',
]);
const ALLOWED_LOOPBACK_ORIGINS = new Set([
  'http://127.0.0.1:8787',
  'http://localhost:8787',
  'http://127.0.0.1:3000',
  'http://localhost:3000',
]);
function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Vary': 'Origin',
      ...extraHeaders,
    }
  });
}
function getAllowedCorsOrigin(request, env) {
  const origin = String(request?.headers?.get('origin') || '').trim();
  if (!origin) return { hasOrigin: false, origin: '', allowed: true };
  const normalized = origin.replace(/\/+$/, '');
  const allowLoopback = Boolean(env && String(env.ALLOW_LOOPBACK_ORIGIN) === '1');
  const allowed = ALLOWED_CORS_ORIGINS.has(normalized) || (allowLoopback && ALLOWED_LOOPBACK_ORIGINS.has(normalized));
  return { hasOrigin: true, origin: normalized, allowed };
}
function applyCorsHeaders(res, corsInfo) {
  if (!res || res.status === 101 || res.webSocket || !res.headers) return res;
  const headers = new Headers(res.headers);
  headers.delete('Access-Control-Allow-Origin');
  headers.set('Vary', 'Origin');
  if (corsInfo && corsInfo.hasOrigin && corsInfo.allowed) {
    headers.set('Access-Control-Allow-Origin', corsInfo.origin);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
const REDACTED_SECRET_KEYS = [
  'ADMIN_PASSWORD',
  'CF_API_TOKEN',
  'CF_ACCOUNT_ID',
  'RESEND_API_KEY',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'TELEGRAM_WEBHOOK_SECRET',
  'PAYMENT_WEBHOOK_SECRET',
];
function getRedactSecretsFromEnv(env, extra = []) {
  const out = [];
  if (env && typeof env === 'object') {
    for (const key of REDACTED_SECRET_KEYS) {
      if (env[key] !== undefined && env[key] !== null) out.push(env[key]);
    }
  }
  if (Array.isArray(extra)) {
    for (const v of extra) {
      if (v !== undefined && v !== null) out.push(v);
    }
  }
  return out;
}
function sanitizeErrorMessage(raw, extraSecrets = []) {
  let s = String(raw ?? 'Server error').replace(/\s+/g, ' ').trim();
  if (Array.isArray(extraSecrets)) {
    for (const sec of extraSecrets) {
      const sv = String(sec || '').trim();
      if (sv.length >= 6) {
        s = s.split(sv).join('[SECRET_REDACTED]');
      }
    }
  }
  s = s.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=_-]+/gi, '[MEDIA_REDACTED]');
  s = s.replace(/\/bot[^/\s]+\//gi, '/bot[REDACTED]/');
  s = s.replace(/\b\d{6,12}:[A-Za-z0-9_-]{30,}\b/g, '[TG_TOKEN_REDACTED]');
  s = s.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]');
  s = s.replace(/("(?:pin|pin_bos|pin_baru|pin_lama|password|pass|secret|token|bot_?token|telegram_?bot_?token|otpToken|api_?key|authorization|cookie|bukti_?bayar|otp|kode_otp|session)"\s*:\s*)("[^"]*"|\d+)/gi, '$1"[REDACTED]"');
  s = s.replace(/\b(pin|pin_bos|pin_baru|pin_lama|password|pass|secret|token|bot_?token|telegram_?bot_?token|otpToken|api_?key|authorization|cookie|bukti_?bayar|otp|kode_otp|session)\s*[:=]\s*([^\s,;&"']+)/gi, '$1=[REDACTED]');
  s = s.replace(/\b(?:re|sk|pk|cf)_[A-Za-z0-9_-]{12,}\b/g, '[KEY_REDACTED]');
  if (s.length > 500) s = s.slice(0, 500) + '...';
  return s || 'Server error';
}
function escapeHtmlSimple(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function hexToBytes(hex) {
  const clean = String(hex || '').trim().toLowerCase();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
const KURS_RM_RP = 3000; // PERBAIKAN 4F4: satu sumber rumus harga admin RM -> Rp
const IDR_MULTIPLIER = KURS_RM_RP; // PERBAIKAN IDR: alias patokan kurs tetap 1 RM = Rp 3000
const IDR_TIMEZONES = new Set(['Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Jayapura']); // Zona waktu Indonesia (WIB/WITA/WIT)
const MYR_TIMEZONES = new Set(['Asia/Kuala_Lumpur', 'Asia/Kuching']); // Zona waktu Malaysia
function getCurrencyForTimezone(tz) {
  const clean = normalizeTimezone(tz);
  if (IDR_TIMEZONES.has(clean)) return 'IDR';
  if (MYR_TIMEZONES.has(clean)) return 'MYR';
  return '';
}
function convertPriceToIdr(hargaRm) {
  return Math.round(Number(hargaRm) * IDR_MULTIPLIER);
}
function formatCurrencyLabel(currency) {
  const c = String(currency || '').trim().toUpperCase();
  if (c === 'IDR' || c === 'RP') return 'Rp';
  if (c === 'MYR' || c === 'RM') return 'RM';
  return '';
}
function computeDaysDiffYmd(targetYmd, baseYmd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(targetYmd || '').trim()) || !/^\d{4}-\d{2}-\d{2}$/.test(String(baseYmd || '').trim())) {
    return null;
  }
  const [ty, tm, td] = String(targetYmd).trim().split('-').map(Number);
  const [by, bm, bd] = String(baseYmd).trim().split('-').map(Number);
  const utcT = Date.UTC(ty, tm - 1, td);
  const utcB = Date.UTC(by, bm - 1, bd);
  return Math.round((utcT - utcB) / 86400000);
}
function makeRowIdSafe(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 36);
  if (cleaned && /^[a-zA-Z0-9]/.test(cleaned)) return cleaned;
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  const rnd = Array.from(b).map(x => x.toString(36)).join('').slice(0, 12);
  return ('km' + Date.now().toString(36) + rnd).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
}
function mapRow(table, row) {
  if (!row || typeof row !== 'object') return null;
  const out = { ...row };
  const rid = out.id || out.$id || out.rowId || '';
  const created = out.created_at || out.$createdAt || '';
  const updated = out.updated_at || out.$updatedAt || created;
  out.id = rid;
  out.$id = rid;
  out.$createdAt = created;
  out.$updatedAt = updated;
  if (table === 'licenses' && out.aktif !== undefined) {
    out.aktif = out.aktif === true || Number(out.aktif) === 1;
  }
  if (table === 'pengaturan' && out.katalog_aktif !== undefined) {
    out.katalog_aktif = out.katalog_aktif === true || Number(out.katalog_aktif) === 1;
  }
  return out;
}
function isDuplicateConstraintError(err) {
  const msg = String((err && err.message) || err || '');
  return /UNIQUE constraint failed|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT_PRIMARYKEY|SQLITE_CONSTRAINT_UNIQUE/i.test(msg);
}
function isCheckConstraintError(err) {
  const msg = String((err && err.message) || err || '');
  return /CHECK constraint failed|SQLITE_CONSTRAINT_CHECK/i.test(msg);
}
function parseMissingColumnError(err, sql, tableHint = '') {
  const msg = String((err && err.message) || err || '');
  let m = msg.match(/table\s+["'`\[]?([a-zA-Z0-9_]+)["'`\]]?\s+has no column named\s+["'`\[]?([a-zA-Z0-9_]+)["'`\]]?/i);
  if (m) return { table: m[1].toLowerCase(), col: m[2].toLowerCase() };
  m = msg.match(/no such column:\s*["'`\[]?([a-zA-Z0-9_]+)["'`\]]?/i);
  if (m) {
    let table = String(tableHint || '').trim().toLowerCase();
    if (!table && sql) {
      const sm = String(sql).match(/\b(?:FROM|INTO|UPDATE)\s+["'`\[]?([a-zA-Z0-9_]+)["'`\]]?/i);
      if (sm) table = sm[1].toLowerCase();
    }
    return { table, col: m[1].toLowerCase() };
  }
  return null;
}
function roundQty(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1e6) / 1e6;
}
function parseNonNegReal(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return roundQty(n);
}
function parsePosReal(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return roundQty(n);
}
function parseOptionalHargaBeli(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, value: null };
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { ok: false, value: null };
  return { ok: true, value: roundQty(n) };
}
const DEFAULT_SHOP_NEGARA = '';
const DEFAULT_SHOP_TIMEZONE = 'UTC';
function normalizeTimezone(tz) {
  let t = String(tz || '').trim();
  if (t === 'Asia/Singapura') t = 'Asia/Singapore';
  if (!t) return DEFAULT_SHOP_TIMEZONE;
  try { new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date()); return t; }
  catch (_) { return DEFAULT_SHOP_TIMEZONE; }
}
function formatYmdInTz(dateObj, tz) {
  const safeTz = normalizeTimezone(tz);
  try { return new Date(dateObj).toLocaleDateString('en-CA', { timeZone: safeTz }); }
  catch (_) { return new Date(dateObj).toISOString().slice(0, 10); }
}
function addDaysYmd(baseYmd, days) {
  const d = new Date(baseYmd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function roundUang(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}
function round1(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}
function getLocalPartsInTz(dateObj, tz) {
  const safeTz = normalizeTimezone(tz);
  const d = new Date(dateObj);
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const map = {};
    for (const p of fmt.formatToParts(d)) {
      if (p.type !== 'literal') map[p.type] = parseInt(p.value, 10);
    }
    return {
      year: map.year || d.getUTCFullYear(),
      month: map.month || (d.getUTCMonth() + 1),
      day: map.day || d.getUTCDate(),
      hour: (map.hour === 24 ? 0 : (map.hour || 0)),
      minute: map.minute || 0,
      second: map.second || 0,
      ms: d.getUTCMilliseconds(),
    };
  } catch (_) {
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
      ms: d.getUTCMilliseconds(),
    };
  }
}
function getTzOffsetMinutes(dateObj, tz) {
  const d = new Date(dateObj);
  const p = getLocalPartsInTz(d, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const actualUtc = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds()
  );
  return Math.round((asUtc - actualUtc) / 60000);
}
function localWallTimeToUtcIso(ymd, hour, minute, second, ms, tz) {
  const [y, m, d] = String(ymd).split('-').map((x) => parseInt(x, 10));
  const targetAsUtc = Date.UTC(y, m - 1, d, hour, minute, second, ms);
  const off1 = getTzOffsetMinutes(new Date(targetAsUtc), tz);
  let guess = targetAsUtc - off1 * 60000;
  const off2 = getTzOffsetMinutes(new Date(guess), tz);
  if (off2 !== off1) {
    guess = targetAsUtc - off2 * 60000;
  }
  return new Date(guess).toISOString();
}
function parseJsonSafe(str, fallback) {
  try {
    const parsed = JSON.parse(String(str || ''));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}
function roundSen(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
const DEFAULT_SHOP_CURRENCY = '';
function normalizeCabangCurrencyGroup(rawSimbol, rawSen) {
  const s = String(rawSimbol || '').trim();
  const upper = s.toUpperCase();
  if (!s) return null;
  let code = upper;
  let simbol = s;
  if (upper === 'RM' || upper === 'MYR') { code = 'MYR'; simbol = 'RM'; }
  else if (upper === 'RP' || upper === 'IDR') { code = 'IDR'; simbol = 'Rp'; }
  let sen = '2';
  if (rawSen === '0' || rawSen === 0 || rawSen === false) sen = '0';
  else if (rawSen === '2' || rawSen === 2 || rawSen === true) sen = '2';
  else if (simbol === 'Rp' || simbol === '₫' || simbol === '₭' || simbol === '៛' || simbol === 'K') sen = '0';
  return { code, simbol, sen };
}
function getNextMonthStartYmd(bulanYmd) {
  let y = parseInt(String(bulanYmd).slice(0, 4), 10);
  let m = parseInt(String(bulanYmd).slice(5, 7), 10) + 1;
  if (m > 12) { m = 1; y += 1; }
  return String(y) + '-' + String(m).padStart(2, '0') + '-01';
}
function groupCabangTotalsByCurrency(tokoSummaries) {
  const map = new Map();
  for (const t of tokoSummaries) {
    const key = String(t.mata_uang || '').trim().toUpperCase() || 'UNKNOWN';
    if (!map.has(key)) {
      map.set(key, {
        mata_uang: key,
        simbol: String(t.simbol || key),
        sen: t.sen === '0' ? '0' : '2',
        jumlah_toko: 0,
        omzet_hari_ini: 0,
        order_hari_ini: 0,
        omzet_bulan_ini: 0,
        order_bulan_ini: 0,
      });
    }
    const g = map.get(key);
    g.jumlah_toko += 1;
    g.omzet_hari_ini = roundUang(g.omzet_hari_ini + (Number(t.omzet_hari_ini) || 0));
    g.order_hari_ini += Number(t.order_hari_ini) || 0;
    g.omzet_bulan_ini = roundUang(g.omzet_bulan_ini + (Number(t.omzet_bulan_ini) || 0));
    g.order_bulan_ini += Number(t.order_bulan_ini) || 0;
  }
  return Array.from(map.values()).sort((a, b) => a.mata_uang.localeCompare(b.mata_uang));
}
function isBackupSecretSet(val) {
  const s = String(val || '').trim();
  return Boolean(s && !s.startsWith('REPLACE_') && !s.startsWith('YOUR_'));
}
function getIsoWeekKey(ymd) {
  const d = new Date(String(ymd) + 'T12:00:00Z');
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return String(isoYear) + '-W' + String(weekNo).padStart(2, '0');
}

const ALL_SHOP_ROLES = ['bos', 'kasir', 'pelayan', 'dapur'];

const FRIENDLY_ERROR_MESSAGES = {
  service_unavailable: {
    ms: 'Perkhidmatan sedang gangguan sebentar. Cuba lagi sebentar. Pesanan kamu disimpan. Kalau perlu bantuan, lapor di dashboard Bos.',
    id: 'Layanan sedang gangguan sebentar. Coba lagi sebentar. Order kamu disimpan. Kalau perlu bantuan, lapor di dashboard Bos.',
    en: 'Service is temporarily unavailable. Please try again in a moment. Your order is saved. If you need help, report in Bos dashboard.',
  },
  server_error: {
    ms: 'Berlaku masalah sebentar. Cuba lagi sebentar. Kalau masih error, lapor di dashboard Bos.',
    id: 'Terjadi masalah sebentar. Coba lagi sebentar. Kalau masih error, lapor di dashboard Bos.',
    en: 'Something went wrong. Please try again in a moment. If still error, report in Bos dashboard.',
  },
  not_found: {
    ms: 'Permintaan tidak dijumpai.',
    id: 'Permintaan tidak ditemukan.',
    en: 'Request not found.',
  },
  schema_error: {
    ms: 'Peraturan pangkalan data belum dikemas kini (masalah skema). Hubungi admin untuk jalankan migrasi.',
    id: 'Aturan database belum diperbarui (masalah skema). Hubungi admin untuk jalankan migrasi.',
    en: 'Database rules are not updated yet (schema mismatch). Contact admin to run migration.',
  },
  data_error: {
    ms: 'Data ditolak kerana bercanggah dengan peraturan simpanan. Semak semula isian kamu.',
    id: 'Data ditolak karena bentrok dengan aturan penyimpanan. Periksa kembali isian kamu.',
    en: 'Data was rejected by storage rules. Please check your input.',
  },
};

function normalizeLangCode(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'id' || s.startsWith('id-') || s.startsWith('id_')) return 'id';
  if (s === 'en' || s.startsWith('en-') || s.startsWith('en_')) return 'en';
  if (s === 'ms' || s.startsWith('ms-') || s.startsWith('ms_')) return 'ms';
  return '';
}

function getFriendlyErrorMessage(kind = 'service_unavailable', lang = 'ms') {
  const table = FRIENDLY_ERROR_MESSAGES[kind] || FRIENDLY_ERROR_MESSAGES.service_unavailable;
  const code = normalizeLangCode(lang) || 'ms';
  return table[code] || table.ms;
}

function resolveRequestLang(request, body = null, fallback = 'ms') {
  const fromBody = normalizeLangCode(body && (body.bahasa || body.lang));
  if (fromBody) return fromBody;
  try {
    const accept = String(request?.headers?.get?.('accept-language') || '');
    if (accept) {
      const first = accept.split(',')[0].split(';')[0].trim();
      const fromHdr = normalizeLangCode(first);
      if (fromHdr) return fromHdr;
    }
  } catch (_) {}
  return normalizeLangCode(fallback) || 'ms';
}

export {
  json,
  getAllowedCorsOrigin,
  applyCorsHeaders,
  getRedactSecretsFromEnv,
  sanitizeErrorMessage,
  escapeHtmlSimple,
  bytesToHex,
  hexToBytes,
  getCurrencyForTimezone,
  convertPriceToIdr,
  formatCurrencyLabel,
  computeDaysDiffYmd,
  makeRowIdSafe,
  mapRow,
  isDuplicateConstraintError,
  isCheckConstraintError,
  parseMissingColumnError,
  roundQty,
  parseNonNegReal,
  parsePosReal,
  parseOptionalHargaBeli,
  normalizeTimezone,
  formatYmdInTz,
  addDaysYmd,
  roundUang,
  round1,
  getLocalPartsInTz,
  getTzOffsetMinutes,
  localWallTimeToUtcIso,
  parseJsonSafe,
  roundSen,
  normalizeCabangCurrencyGroup,
  getNextMonthStartYmd,
  groupCabangTotalsByCurrency,
  isBackupSecretSet,
  getIsoWeekKey,
  KURS_RM_RP,
  IDR_MULTIPLIER,
  DEFAULT_SHOP_NEGARA,
  DEFAULT_SHOP_TIMEZONE,
  DEFAULT_SHOP_CURRENCY,
  ALL_SHOP_ROLES,
  FRIENDLY_ERROR_MESSAGES,
  getFriendlyErrorMessage,
  resolveRequestLang,
};
