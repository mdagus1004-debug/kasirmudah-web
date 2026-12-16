// worker.mjs - Cloudflare Worker + API Proxy Appwrite (Zero Any Permission)

const APPWRITE_ENDPOINT = 'https://sgp.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = '6b0eb6a000270b14b368';
const APPWRITE_DB_ID = '6b0eb769002eaf3037c2';
const ORDERS_TABLE_ID = '6b0eba8800128647bee8';
const LICENSES_TABLE_ID = '6b0f0fee0023562e1174';
const PERPANJANG_TABLE_ID = '6b1bd51a00283d4e9ca0';
const ADDON_TABLE_ID = '6b1dcd970021495f7361';
const SETTINGS_TABLE_ID = '6b1bd5ff003c6d5a0b83';
const DAPURS_TABLE_ID = '6b0eb7cf002bd1fdbf55';
const MENUS_TABLE_ID = '6b0eb96e001b653b9591';
const MEJAS_TABLE_ID = '6b0eba170013a89a10bc';
const STAFS_TABLE_ID = '6b0eba480019619d83cb';
const LOGS_TABLE_ID = '6b0f00a90020ec804e49';
const PENGATURAN_TABLE_ID = '6b1df10b002aaa20ba5c';

const BACKUP_TABLES = {
  orders: ORDERS_TABLE_ID,
  menus: MENUS_TABLE_ID,
  mejas: MEJAS_TABLE_ID,
  stafs: STAFS_TABLE_ID,
  dapurs: DAPURS_TABLE_ID,
  logs: LOGS_TABLE_ID,
  settings: SETTINGS_TABLE_ID,
  licenses: LICENSES_TABLE_ID,
  addon_requests: ADDON_TABLE_ID,
  perpanjang_requests: PERPANJANG_TABLE_ID,
};

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_LOGIN_WINDOW_MS = 60 * 1000;
const ADMIN_LOGIN_MAX_ATTEMPTS = 5;
const SHOP_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PIN_LOGIN_WINDOW_MS = 60 * 1000;
const PIN_LOGIN_MAX_ATTEMPTS = 5;

const PUBLIC_KATALOG_SETTINGS = new Set([
  'mata_uang', 'tz', 'pajak', 'menu_opsi', 'katalog_extra', 'hemat_writes'
]);

let lastBackupState = {
  ok: false, status: 'never', lastBackupAt: null,
  filename: null, counts: {}, totalRows: 0, retentionDays: 7, error: null
};

// ---------- helper ----------
function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      ...extraHeaders,
    }
  });
}

async function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ha = await crypto.subtle.digest('SHA-256', enc.encode(a));
  const hb = await crypto.subtle.digest('SHA-256', enc.encode(b));
  const va = new Uint8Array(ha), vb = new Uint8Array(hb);
  if (va.length !== vb.length) return false;
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

function qEqual(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'equal', attribute: attr, values: [val] }));
}
function qStartsWith(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'startsWith', attribute: attr, values: [val] }));
}
function qGreaterThanEqual(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'greaterThanEqual', attribute: attr, values: [val] }));
}
function qOrderDesc(attr) {
  return encodeURIComponent(JSON.stringify({ method: 'orderDesc', attribute: attr }));
}

const TIER_QUOTAS = {
  'TRIAL': { tier: 'TRIAL', harga_bulanan: 0, harga_tahunan: 0, max_kasir: 5, max_pelayan: 10, max_dapur: 5, max_staf_dapur: 5, max_meja: 999999, max_menu: 999999, katalog: 1 },
  'RM 29': { tier: 'RM 29', harga_bulanan: 29, harga_tahunan: 290, max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
  'RM 59': { tier: 'RM 59', harga_bulanan: 59, harga_tahunan: 590, max_kasir: 2, max_pelayan: 3, max_dapur: 3, max_staf_dapur: 3, max_meja: 30, max_menu: 300 },
  'RM 99': { tier: 'RM 99', harga_bulanan: 99, harga_tahunan: 990, max_kasir: 5, max_pelayan: 10, max_dapur: 5, max_staf_dapur: 5, max_meja: 999999, max_menu: 999999, katalog: 1 },
};

const ADDON_PRICES_RM = {
  pelayan: 10,
  kasir: 15,
  dapur: 15,
  meja: 10,
  menu: 5,
  katalog: 25,
  laporan: 10,
  backup: 5,
  offline: 10,
};

function normalizeTier(rawTier, kodeWarung = '') {
  if (String(kodeWarung || '').trim().toUpperCase() === 'BOS-MASTER-1') return 'RM 99';
  const s = String(rawTier || '').trim().toUpperCase();
  if (!s) return 'RM 29';
  if (s === 'TRIAL') return 'TRIAL';
  if (s.includes('99') || s.includes('VIP') || s.includes('UNLIMITED') || s.includes('ENTERPRISE')) return 'RM 99';
  if (s.includes('59') || s.includes('PRO') || s.includes('STANDARD') || s.includes('STANDAR')) return 'RM 59';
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
  if (s.includes('590') || s.includes('59')) return 'RM 59';
  if (s.includes('290') || s.includes('29')) return 'RM 29';
  return fallbackTier ? normalizeTier(fallbackTier) : '';
}

function getQuotaForTier(tier, kodeWarung = '') {
  const t = normalizeTier(tier, kodeWarung);
  return { ...(TIER_QUOTAS[t] || TIER_QUOTAS['RM 29']) };
}

function sanitizeLicense(lis) {
  if (!lis || typeof lis !== 'object') return null;
  const copy = { ...lis };
  const hasPin = Boolean(copy.pin_bos && String(copy.pin_bos).trim());
  delete copy.pin_bos;
  copy.has_pin_bos = hasPin;
  copy.tier = normalizeTier(copy.tier, copy.kode_warung);
  copy.periode = normalizePeriode(copy.periode, copy.paket);
  return copy;
}

function sanitizeStaf(s) {
  if (!s || typeof s !== 'object') return null;
  const copy = { ...s };
  const hasPin = Boolean(copy.pin && String(copy.pin).trim());
  delete copy.pin;
  copy.has_pin = hasPin;
  return copy;
}

function isKatalogEnabled(lis) {
  if (!lis) return false;
  if (lis.kode_warung === 'BOS-MASTER-1') return true;
  const hasExplicitTier = Boolean(lis.tier && String(lis.tier).trim());
  const tier = normalizeTier(lis.tier, lis.kode_warung);
  if (tier === 'RM 99' || tier === 'TRIAL') return true;
  if (hasExplicitTier && tier === 'RM 29') return false;
  const v = lis.katalog ?? lis.fitur_katalog ?? lis.addon_katalog ?? lis.katalog_aktif;
  return (v === 1 || v === '1' || v === true || v === 'aktif');
}

function isLicenseActiveServer(lis, tz = 'Asia/Jakarta') {
  if (!lis) return false;
  if (lis.kode_warung === 'BOS-MASTER-1') return true;
  if (lis.aktif !== true) return false;
  if (lis.sampai_tanggal) {
    const today = formatYmdInTz(new Date(), tz || 'Asia/Jakarta');
    if (String(lis.sampai_tanggal) < today) return false;
  }
  return true;
}

function makeKodeWarung() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  let s = '', s2 = '';
  for (let i = 0; i < 4; i++) s += chars[b[i] % chars.length];
  for (let i = 4; i < 8; i++) s2 += chars[b[i] % chars.length];
  return 'KM-' + s + '-' + s2;
}

function makeRowIdSafe(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 36);
  if (cleaned && /^[a-zA-Z0-9]/.test(cleaned)) return cleaned;
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  const rnd = Array.from(b).map(x => x.toString(36)).join('').slice(0, 12);
  return ('km' + Date.now().toString(36) + rnd).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
}

async function appwriteServerRequest(env, apiPath, method, body) {
  const endpoint = env.APPWRITE_ENDPOINT || APPWRITE_ENDPOINT;
  const dbProject = env.APPWRITE_PROJECT || APPWRITE_PROJECT;
  const apiKey = env.APPWRITE_API_KEY || '';
  const res = await fetch(endpoint + apiPath, {
    method: method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Appwrite-Project': dbProject,
      'X-Appwrite-Key': apiKey,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function dbId(env) {
  return env.APPWRITE_DB_ID || APPWRITE_DB_ID;
}

async function fetchAllTableRows(env, tableId, extraQueries = []) {
  const all = [];
  let offset = 0;
  const limit = 100;
  const databaseId = dbId(env);
  while (true) {
    const parts = [];
    for (const q of extraQueries) parts.push('queries[]=' + q);
    parts.push('limit=' + limit);
    parts.push('offset=' + offset);
    const url = '/tablesdb/' + databaseId + '/tables/' + tableId + '/rows?' + parts.join('&');
    const res = await appwriteServerRequest(env, url, 'GET');
    if (!res.ok) {
      const err = new Error((res.data && res.data.message) || ('Gagal baca tabel ' + tableId));
      err.status = res.status >= 400 ? res.status : 502;
      throw err;
    }
    const rows = res.data.rows || res.data.documents || [];
    all.push(...rows);
    if (rows.length < limit) break;
    offset += limit;
    if (offset > 50000) break;
  }
  return all;
}

async function getAppwriteRow(env, tableId, id) {
  const url = '/tablesdb/' + dbId(env) + '/tables/' + tableId + '/rows/' + encodeURIComponent(id);
  const res = await appwriteServerRequest(env, url, 'GET');
  if (res.status === 404) return null;
  if (!res.ok) {
    const err = new Error((res.data && res.data.message) || 'Gagal baca data');
    err.status = res.status >= 400 ? res.status : 502;
    throw err;
  }
  return res.data || null;
}

function normalizeTimezone(tz) {
  let t = String(tz || '').trim();
  if (t === 'Asia/Singapura') t = 'Asia/Singapore';
  if (!t) return 'Asia/Jakarta';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date()); return t; }
  catch (_) { return 'Asia/Jakarta'; }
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

async function findLicenseByKode(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return null;
  const url = '/tablesdb/' + dbId(env) + '/tables/' + LICENSES_TABLE_ID + '/rows' +
    '?queries[]=' + qEqual('kode_warung', cleanKode) + '&limit=1';
  const res = await appwriteServerRequest(env, url, 'GET');
  if (!res.ok) {
    const err = new Error((res.data && res.data.message) || 'Gagal baca lisensi');
    err.status = res.status >= 400 ? res.status : 502;
    throw err;
  }
  const rows = res.data.rows || res.data.documents || [];
  return rows[0] || null;
}

async function findLicenseByEmail(env, email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const url = '/tablesdb/' + dbId(env) + '/tables/' + LICENSES_TABLE_ID + '/rows' +
    '?queries[]=' + qEqual('email_pembeli', cleanEmail) + '&limit=1';
  const res = await appwriteServerRequest(env, url, 'GET');
  if (!res.ok) {
    const err = new Error((res.data && res.data.message) || 'Gagal baca lisensi by email');
    err.status = res.status >= 400 ? res.status : 502;
    throw err;
  }
  const rows = res.data.rows || res.data.documents || [];
  return rows[0] || null;
}

async function getShopTimezone(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return 'Asia/Jakarta';
  try {
    const url = '/tablesdb/' + dbId(env) + '/tables/' + SETTINGS_TABLE_ID + '/rows' +
      '?queries[]=' + qEqual('key', 'tz_' + cleanKode) + '&limit=1';
    const res = await appwriteServerRequest(env, url, 'GET');
    if (!res.ok) return 'Asia/Jakarta';
    const rows = res.data.rows || res.data.documents || [];
    const row = rows[0];
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      if (parsed && parsed.tz) return normalizeTimezone(parsed.tz);
    }
  } catch (_) {}
  return 'Asia/Jakarta';
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
  }
  return out;
}
function getClientIp(request) {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
}
function createAdminSessionCookie(request, token) {
  const isHttps = new URL(request.url).protocol === 'https:';
  const attrs = [
    'km_admin_session=' + encodeURIComponent(token),
    'Path=/', 'HttpOnly',
    'Max-Age=' + Math.floor(ADMIN_SESSION_TTL_MS / 1000),
    'SameSite=None', 'Partitioned',
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

function getShopTokenFromRequest(request) {
  const authHeader = request.headers.get('authorization') || '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  const headerToken = (request.headers.get('x-shop-token') || '').trim();
  return headerToken || bearer;
}

async function createShopSession(env, payload) {
  if (!env.ADMIN_KV) return '';
  const tokenBytes = new Uint8Array(32);
  crypto.getRandomValues(tokenBytes);
  const token = Array.from(tokenBytes).map(b => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  const sess = {
    kode_warung: String(payload.kode_warung || '').trim().toUpperCase(),
    peran: String(payload.peran || 'bos').trim().toLowerCase(),
    nama: String(payload.nama || '').trim(),
    dapur: String(payload.dapur || '').trim(),
    createdAt: now,
    expiresAt: now + SHOP_SESSION_TTL_MS,
  };
  await env.ADMIN_KV.put('shop_sess:' + token, JSON.stringify(sess), {
    expirationTtl: Math.floor(SHOP_SESSION_TTL_MS / 1000),
  });
  return token;
}

async function deleteMatchingShopSessions(env, kodeWarung, peran, nama) {
  if (!env.ADMIN_KV) return;
  const targetKode = String(kodeWarung || '').trim().toUpperCase();
  const targetPeran = String(peran || '').trim().toLowerCase();
  const targetNama = String(nama || '').trim().toLowerCase();
  let cursor = undefined;
  do {
    const listed = await env.ADMIN_KV.list(cursor ? { prefix: 'shop_sess:', cursor } : { prefix: 'shop_sess:' });
    const keys = (listed && Array.isArray(listed.keys)) ? listed.keys : [];
    for (const k of keys) {
      try {
        const existing = await env.ADMIN_KV.get(k.name, 'json');
        if (
          existing &&
          String(existing.kode_warung || '').trim().toUpperCase() === targetKode &&
          String(existing.peran || '').trim().toLowerCase() === targetPeran &&
          String(existing.nama || '').trim().toLowerCase() === targetNama
        ) {
          await env.ADMIN_KV.delete(k.name);
        }
      } catch (_) {}
    }
    cursor = (listed && !listed.list_complete && listed.cursor) ? listed.cursor : undefined;
  } while (cursor);
}

async function verifyShopSession(request, env, expectedKode, allowedRoles = ['bos', 'kasir', 'pelayan', 'dapur']) {
  if (!env.ADMIN_KV) return { ok: false, status: 503, error: 'ADMIN_KV belum di-bind di environment server.' };
  const token = getShopTokenFromRequest(request);
  if (!token) return { ok: false, status: 401, error: 'Unauthorized: sesi login warung diperlukan.' };
  const sess = await env.ADMIN_KV.get('shop_sess:' + token, 'json');
  if (!sess || sess.expiresAt <= Date.now()) {
    if (sess) await env.ADMIN_KV.delete('shop_sess:' + token);
    return { ok: false, status: 401, error: 'Sesi login tidak valid atau kedaluwarsa. Silakan masuk ulang.' };
  }
  const cleanExpected = String(expectedKode || '').trim().toUpperCase();
  const sessKode = String(sess.kode_warung || '').trim().toUpperCase();
  if (!sessKode || (cleanExpected && sessKode !== cleanExpected)) {
    return { ok: false, status: 403, error: 'Akses ditolak: kode warung tidak sesuai sesi.' };
  }
  const role = String(sess.peran || '').toLowerCase();
  if (!allowedRoles.includes(role)) {
    return { ok: false, status: 403, error: 'Akses ditolak: peran "' + role + '" tidak diizinkan.' };
  }
  return { ok: true, session: sess, token, kode: sessKode, role };
}

async function verifyShopOrKatalog(request, env, body, allowedRoles = ['bos', 'kasir', 'pelayan', 'dapur']) {
  const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
  if (!cleanKode) return { ok: false, status: 400, error: 'kode_warung wajib diisi.' };
  const token = getShopTokenFromRequest(request);
  if (token) {
    return await verifyShopSession(request, env, cleanKode, allowedRoles);
  }
  if (String(body?.source || '').toLowerCase() === 'katalog') {
    if (cleanKode === 'BOS-MASTER-1') {
      return { ok: true, isKatalog: true, kode: cleanKode, role: 'katalog' };
    }
    const lis = await findLicenseByKode(env, cleanKode);
    const tz = await getShopTimezone(env, cleanKode);
    if (!lis || !isLicenseActiveServer(lis, tz) || !isKatalogEnabled(lis)) {
      return { ok: false, status: 403, error: 'Fitur Katalog belum aktif atau lisensi tidak aktif.' };
    }
    return { ok: true, isKatalog: true, kode: cleanKode, role: 'katalog', lisensi: lis };
  }
  return { ok: false, status: 401, error: 'Unauthorized: sesi login warung diperlukan.' };
}

async function verifyAdminRequest(request, env) {
  const configuredPass = env.ADMIN_PASSWORD || '';
  if (!configuredPass) return { ok: false, status: 503, error: 'ADMIN_PASSWORD belum diset di environment server.' };
  if (!env.ADMIN_KV) return { ok: false, status: 503, error: 'ADMIN_KV belum di-bind di environment server.' };
  const authHeader = request.headers.get('authorization') || '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  const headerToken = (request.headers.get('x-admin-token') || '').trim();
  const cookies = parseCookies(request.headers.get('cookie'));
  const cookieToken = String(cookies.km_admin_session || '').trim();
  const token = bearer || headerToken || cookieToken;
  if (!token) return { ok: false, status: 401, error: 'Unauthorized: sesi admin diperlukan.' };
  if (!bearer && !headerToken && cookieToken) {
    const origin = (request.headers.get('origin') || '').trim();
    const expectedHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim();
    if (origin && expectedHost) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== expectedHost) return { ok: false, status: 403, error: 'Origin mismatch' };
      } catch (_) { return { ok: false, status: 403, error: 'Invalid origin' }; }
    }
  }
  const sess = await env.ADMIN_KV.get('sess:' + token, 'json');
  if (!sess || sess.expiresAt <= Date.now()) {
    if (sess) await env.ADMIN_KV.delete('sess:' + token);
    return { ok: false, status: 401, error: 'Sesi admin tidak valid atau kedaluwarsa.' };
  }
  return { ok: true, token };
}

async function handleAdminLogin(request, env) {
  const configuredPass = env.ADMIN_PASSWORD || '';
  if (!configuredPass) return json({ ok: false, configured: false, error: 'ADMIN_PASSWORD belum diset di server.' }, 503);
  if (!env.ADMIN_KV) return json({ ok: false, configured: true, error: 'ADMIN_KV belum di-bind di server.' }, 503);
  const ip = getClientIp(request);
  const rlKey = 'rl:' + ip;
  const now = Date.now();
  let rec = await env.ADMIN_KV.get(rlKey, 'json');
  if (rec && now >= rec.resetAt) { await env.ADMIN_KV.delete(rlKey); rec = null; }
  if (rec && rec.count >= ADMIN_LOGIN_MAX_ATTEMPTS) {
    const retryAfterSec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
    return json({ ok: false, throttled: true, retryAfterSec, error: 'Terlalu banyak percobaan login. Coba lagi dalam ' + retryAfterSec + ' detik.' }, 429, { 'Retry-After': String(retryAfterSec) });
  }
  let body = {};
  try { body = await request.json(); } catch (_) {}
  const password = typeof body?.password === 'string' ? body.password.trim() : '';
  if (!password || !(await safeEqual(password, configuredPass))) {
    const nextRec = rec ? { count: rec.count + 1, resetAt: rec.resetAt } : { count: 1, resetAt: now + ADMIN_LOGIN_WINDOW_MS };
    await env.ADMIN_KV.put(rlKey, JSON.stringify(nextRec), { expirationTtl: 60 });
    return json({ ok: false, configured: true, error: 'Password salah' }, 401);
  }
  await env.ADMIN_KV.delete(rlKey);
  const tokenBytes = new Uint8Array(32);
  crypto.getRandomValues(tokenBytes);
  const token = Array.from(tokenBytes).map(b => b.toString(16).padStart(2, '0')).join('');
  await env.ADMIN_KV.put('sess:' + token, JSON.stringify({ createdAt: now, expiresAt: now + ADMIN_SESSION_TTL_MS }), { expirationTtl: Math.floor(ADMIN_SESSION_TTL_MS / 1000) });
  return json({ ok: true, configured: true, token }, 200, { 'Set-Cookie': createAdminSessionCookie(request, token) });
}

async function runBackup(env) {
  if (!env.APPWRITE_API_KEY) {
    lastBackupState = { ...lastBackupState, ok: false, status: 'skipped_no_api_key', error: 'APPWRITE_API_KEY belum diset' };
    return lastBackupState;
  }
  try {
    const tablesData = {};
    const counts = {};
    let totalRows = 0;
    for (const [name, tableId] of Object.entries(BACKUP_TABLES)) {
      const rows = await fetchAllTableRows(env, tableId);
      tablesData[name] = rows;
      counts[name] = rows.length;
      totalRows += rows.length;
    }
    const nowIso = new Date().toISOString();
    const key = 'backup-' + nowIso.replace(/[:.]/g, '-') + '.json';
    if (env.BACKUP_BUCKET) {
      await env.BACKUP_BUCKET.put(
        key,
        JSON.stringify({ schemaVersion: 1, createdAt: nowIso, dbId: dbId(env), tableIds: BACKUP_TABLES, counts, totalRows, tables: tablesData })
      );
    }
    lastBackupState = {
      ok: true, status: 'ready', lastBackupAt: nowIso,
      filename: key,
      counts, totalRows, retentionDays: 7, error: null
    };
    return lastBackupState;
  } catch (err) {
    lastBackupState = { ...lastBackupState, ok: false, status: 'error', error: err.message || 'Backup gagal' };
    return lastBackupState;
  }
}

async function verifyAppwriteOtpOwner(env, otpSession, ownerEmail) {
  if (!otpSession || typeof otpSession !== 'object' || !ownerEmail) return false;
  const cleanOwner = String(ownerEmail).trim().toLowerCase();
  const endpoint = env.APPWRITE_ENDPOINT || APPWRITE_ENDPOINT;
  const project = env.APPWRITE_PROJECT || APPWRITE_PROJECT;
  const sessionSecret = String(otpSession.secret || '').trim();
  const fallbackCookies = String(otpSession.fallbackCookies || '').trim();
  if (sessionSecret || fallbackCookies) {
    const headers = { 'X-Appwrite-Project': project };
    if (sessionSecret) headers['X-Appwrite-Session'] = sessionSecret;
    if (fallbackCookies) headers['X-Fallback-Cookies'] = fallbackCookies;
    const accRes = await fetch(endpoint + '/account', { method: 'GET', headers });
    if (accRes.ok) {
      const acc = await accRes.json().catch(() => ({}));
      const accEmail = String(acc.email || '').trim().toLowerCase();
      if (accEmail && await safeEqual(accEmail, cleanOwner)) return true;
      return false;
    }
  }
  const userId = String(otpSession.userId || '').trim();
  const sessionId = String(otpSession.sessionId || '').trim();
  if (userId && sessionId) {
    const userRes = await appwriteServerRequest(env, '/users/' + encodeURIComponent(userId), 'GET');
    if (!userRes.ok || !userRes.data) return false;
    const userEmail = String(userRes.data.email || '').trim().toLowerCase();
    if (!userEmail || !(await safeEqual(userEmail, cleanOwner))) return false;
    const sessRes = await appwriteServerRequest(env, '/users/' + encodeURIComponent(userId) + '/sessions', 'GET');
    if (!sessRes.ok || !sessRes.data) return false;
    const list = sessRes.data.sessions || [];
    return list.some((s) => String(s.$id || s.id || '') === sessionId);
  }
  return false;
}

function buildOwnerPermissions(userId) {
  const uid = String(userId || '').trim();
  if (!uid) return undefined;
  return [
    'read("user:' + uid + '")',
    'update("user:' + uid + '")',
  ];
}

async function findAppwriteUserIdByEmail(env, email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return '';
  try {
    const res = await appwriteServerRequest(
      env,
      '/users?queries[]=' + qEqual('email', cleanEmail) + '&limit=1',
      'GET'
    );
    if (res.ok && res.data && Array.isArray(res.data.users) && res.data.users[0] && res.data.users[0].$id) {
      return String(res.data.users[0].$id).trim();
    }
  } catch (_) {}
  try {
    const cleanId = 'km_' + cleanEmail.replace(/[^a-z0-9]/g, '').slice(0, 30);
    const uRes = await appwriteServerRequest(env, '/users/' + encodeURIComponent(cleanId), 'GET');
    if (uRes.ok && uRes.data && String(uRes.data.email || '').trim().toLowerCase() === cleanEmail) {
      return String(uRes.data.$id || cleanId).trim();
    }
  } catch (_) {}
  return '';
}

async function resolveOtpOwnerUserId(env, otpSession, ownerEmail) {
  if (otpSession && typeof otpSession === 'object') {
    const directUid = String(otpSession.userId || '').trim();
    if (directUid) return directUid;
    const endpoint = env.APPWRITE_ENDPOINT || APPWRITE_ENDPOINT;
    const project = env.APPWRITE_PROJECT || APPWRITE_PROJECT;
    const sessionSecret = String(otpSession.secret || '').trim();
    const fallbackCookies = String(otpSession.fallbackCookies || '').trim();
    if (sessionSecret || fallbackCookies) {
      const headers = { 'X-Appwrite-Project': project };
      if (sessionSecret) headers['X-Appwrite-Session'] = sessionSecret;
      if (fallbackCookies) headers['X-Fallback-Cookies'] = fallbackCookies;
      try {
        const accRes = await fetch(endpoint + '/account', { method: 'GET', headers });
        if (accRes.ok) {
          const acc = await accRes.json().catch(() => ({}));
          if (acc && acc.$id) return String(acc.$id).trim();
        }
      } catch (_) {}
    }
  }
  return await findAppwriteUserIdByEmail(env, ownerEmail);
}

async function resolveShopOwnerPermissions(env, kode, opts = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  let uid = String(opts.ownerUserId || '').trim();
  if (!uid && cleanKode && env.ADMIN_KV) {
    try { uid = String(await env.ADMIN_KV.get('owner_uid:' + cleanKode) || '').trim(); } catch (_) {}
  }
  if (!uid) {
    let email = String(opts.email || '').trim().toLowerCase();
    let lis = opts.lisensi || null;
    if (!lis && cleanKode) {
      try { lis = await findLicenseByKode(env, cleanKode); } catch (_) {}
    }
    if (!email && lis && lis.email_pembeli) {
      email = String(lis.email_pembeli).trim().toLowerCase();
    }
    if (email) {
      uid = await findAppwriteUserIdByEmail(env, email);
    }
    if (uid && cleanKode && env.ADMIN_KV) {
      try { await env.ADMIN_KV.put('owner_uid:' + cleanKode, uid); } catch (_) {}
    }
  }
  return buildOwnerPermissions(uid);
}

// ---------- router ----------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    const SENSITIVE = new Set(['/server.js', '/worker.js', '/worker.mjs', '/wrangler.toml', '/package.json', '/package-lock.json', '/bun.lock', '/bun.lockb', '/metadata.json', '/.env', '/.env.example', '/RESTORE.md']);
    if (SENSITIVE.has(path) || path.startsWith('/tests/') || path.startsWith('/.github/') || path.startsWith('/private_backups/')) {
      return new Response('Not found', { status: 404 });
    }
    if (!path.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Assets belum di-bind', { status: 500 });
    }

    // CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token, X-Shop-Token',
        }
      });
    }

    const needAdmin = (path.startsWith('/api/admin/') && path !== '/api/admin/session' && path !== '/api/admin/login');
    if (needAdmin) {
      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
    }

    const databaseId = dbId(env);

    try {
      // HEALTH
      if (path === '/api/health' && method === 'GET') {
        let adminSessionCount = 0;
        try {
          if (env.ADMIN_KV) adminSessionCount = (await env.ADMIN_KV.list({ prefix: 'sess:' })).keys.length;
        } catch (_) { adminSessionCount = 0; }
        return json({
          ok: true, service: 'warungku', version: 'cloudflare-worker',
          features: {
            adminAuth: Boolean(env.ADMIN_PASSWORD),
            appwriteProxy: Boolean(env.APPWRITE_API_KEY),
            paymentWebhook: Boolean(env.PAYMENT_WEBHOOK_SECRET && env.APPWRITE_API_KEY),
            scheduledBackup: Boolean(env.APPWRITE_API_KEY),
          },
          backup: { ok: Boolean(lastBackupState.ok), status: lastBackupState.status || 'never', lastBackupAt: lastBackupState.lastBackupAt || null, counts: lastBackupState.counts || {}, totalRows: Number(lastBackupState.totalRows) || 0, retentionDays: 7 },
          queue: { adminSessions: adminSessionCount, offlineQueueScope: 'client-localStorage' },
          timestamp: new Date().toISOString(),
        });
      }

      // ADMIN LOGIN / SESSION / LIST
      if ((path === '/api/admin/session' || path === '/api/admin/login') && method === 'POST') {
        return await handleAdminLogin(request, env);
      }
      if (path === '/api/admin/session' && method === 'GET') {
        const auth = await verifyAdminRequest(request, env);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        return json({ ok: true });
      }
      if (path === '/api/admin/logout' && method === 'POST') {
        const authHeader = request.headers.get('authorization') || '';
        const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
        const headerToken = (request.headers.get('x-admin-token') || '').trim();
        const cookies = parseCookies(request.headers.get('cookie'));
        const tok = bearer || headerToken || cookies.km_admin_session;
        if (tok && env.ADMIN_KV) await env.ADMIN_KV.delete('sess:' + tok);
        return json({ ok: true }, 200, { 'Set-Cookie': 'km_admin_session=; Path=/; HttpOnly; Max-Age=0; SameSite=None; Partitioned' });
      }
      if (path === '/api/admin/requests/list' && method === 'GET') {
        const type = String(url.searchParams.get('type') || 'perpanjang').trim().toLowerCase();
        const status = String(url.searchParams.get('status') || 'menunggu').trim();
        const tableId = type === 'addon' ? ADDON_TABLE_ID : PERPANJANG_TABLE_ID;
        const queries = [];
        if (status && status !== 'all') queries.push(qEqual('status', status));
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + tableId + '/rows?' + (queries.length ? queries.map(q => 'queries[]=' + q).join('&') + '&' : '') + 'limit=50', 'GET');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal baca requests' }, 502);
        return json({ ok: true, rows: res.data.rows || res.data.documents || [] });
      }
      if (path === '/api/admin/licenses/list' && method === 'GET') {
        const kode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        const q = kode ? ('queries[]=' + qEqual('kode_warung', kode) + '&limit=50') : 'limit=100';
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows?' + q, 'GET');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal baca lisensi' }, 502);
        const rows = (res.data.rows || res.data.documents || []).map(sanitizeLicense);
        return json({ ok: true, rows });
      }

      // BACKUP
      if (path === '/api/admin/backup/run' && method === 'POST') {
        const result = await runBackup(env);
        return json({ ok: Boolean(result.ok), status: result.status, lastBackupAt: result.lastBackupAt, filename: result.filename, counts: result.counts, totalRows: result.totalRows, retentionDays: result.retentionDays, error: result.error || null }, result.ok ? 200 : 502);
      }

      // MULTI WARUNG OMSET
      if (path === '/api/admin/multi-warung/omset' && method === 'GET') {
        const reqBulan = String(url.searchParams.get('bulan') || '').trim();
        const bulanIni = /^\d{4}-\d{2}$/.test(reqBulan) ? reqBulan : formatYmdInTz(new Date(), 'Asia/Jakarta').slice(0, 7);
        let y = parseInt(bulanIni.slice(0, 4), 10);
        let m = parseInt(bulanIni.slice(5, 7), 10) - 1;
        if (m <= 0) { m = 12; y -= 1; }
        const bulanLalu = String(y) + '-' + String(m).padStart(2, '0');
        const [licenses, settingRows] = await Promise.all([
          fetchAllTableRows(env, LICENSES_TABLE_ID),
          fetchAllTableRows(env, SETTINGS_TABLE_ID, [qStartsWith('key', 'rekap_bulanan_')]),
        ]);
        const rekapByKode = {};
        for (const s of settingRows) {
          const k = String(s.key || '').trim();
          if (!k.startsWith('rekap_bulanan_')) continue;
          const kode = k.slice('rekap_bulanan_'.length).trim().toUpperCase();
          if (!kode) continue;
          try { const parsed = s.value ? JSON.parse(String(s.value)) : {}; if (parsed && typeof parsed === 'object') rekapByKode[kode] = parsed; } catch (_) {}
        }
        const todayJkt = formatYmdInTz(new Date(), 'Asia/Jakarta');
        const seenKodes = new Set();
        const warungs = [];
        const pushWarung = (kode, licObj) => {
          const cleanKode = String(kode || '').trim().toUpperCase();
          if (!cleanKode || seenKodes.has(cleanKode)) return;
          seenKodes.add(cleanKode);
          const rekap = rekapByKode[cleanKode] || null;
          const curData = (rekap && rekap[bulanIni] && typeof rekap[bulanIni] === 'object') ? rekap[bulanIni] : null;
          const prevData = (rekap && rekap[bulanLalu] && typeof rekap[bulanLalu] === 'object') ? rekap[bulanLalu] : null;
          const omsetBulanIni = Math.round((Number(curData && curData.omset) || 0) * 100) / 100;
          const omsetBulanLalu = Math.round((Number(prevData && prevData.omset) || 0) * 100) / 100;
          let totalArsipOmset = 0;
          if (rekap) {
            for (const [ym, r] of Object.entries(rekap)) {
              if (/^\d{4}-\d{2}$/.test(ym) && r && typeof r === 'object') totalArsipOmset = Math.round((totalArsipOmset + (Number(r.omset) || 0)) * 100) / 100;
            }
          }
          const exp = String((licObj && licObj.sampai_tanggal) || '').trim();
          const aktifFlag = licObj ? Boolean(licObj.aktif) && (!exp || exp >= todayJkt) : false;
          warungs.push({ kode_warung: cleanKode, nama_warung: String((licObj && licObj.nama_warung) || ''), aktif: aktifFlag, sampai_tanggal: exp, omsetBulanIni, omsetBulanLalu, totalArsipOmset, orderBulanIni: Number(curData && curData.order) || 0, hasRekap: Boolean(rekap) });
        };
        for (const lic of licenses) pushWarung(lic.kode_warung, lic);
        for (const kode of Object.keys(rekapByKode)) { if (!seenKodes.has(kode)) pushWarung(kode, null); }
        warungs.sort((a, b) => (b.omsetBulanIni - a.omsetBulanIni) || a.kode_warung.localeCompare(b.kode_warung));
        const totalGabunganBulanIni = Math.round(warungs.reduce((a, w) => a + w.omsetBulanIni, 0) * 100) / 100;
        const totalGabunganBulanLalu = Math.round(warungs.reduce((a, w) => a + w.omsetBulanLalu, 0) * 100) / 100;
        const totalGabunganSemuaArsip = Math.round(warungs.reduce((a, w) => a + w.totalArsipOmset, 0) * 100) / 100;
        return json({ ok: true, readOnly: true, bulanIni, bulanLalu, totalGabunganBulanIni, totalGabunganBulanLalu, totalGabunganSemuaArsip, jumlahWarung: warungs.length, warungs });
      }

      // PERPANJANG APPROVE / TOLAK
      if (path === '/api/admin/perpanjang/approve' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const reqId = String(body?.reqId || '').trim();
        const kode = String(body?.kode || '').trim().toUpperCase();
        const hari = parseInt(body?.hari, 10) || 0;
        if (!reqId || !kode || !hari || hari <= 0 || hari > 3650) return json({ ok: false, error: 'reqId, kode, dan jumlah hari (> 0) wajib valid.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
        const lisId = lis.rowId || lis.$id || lis.id;
        const tz = await getShopTimezone(env, kode);
        const todayStr = formatYmdInTz(new Date(), tz);
        const currentExp = String(lis.sampai_tanggal || '').trim();
        const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
        const sampai = addDaysYmd(baseYmd, hari);

        const hasTierInput = Boolean(body?.tier && String(body.tier).trim());
        const hasPeriodeInput = Boolean(body?.periode && String(body.periode).trim());
        let reqRow = null;
        if (!hasTierInput || !hasPeriodeInput) {
          try { reqRow = await getAppwriteRow(env, PERPANJANG_TABLE_ID, reqId); } catch (_) {}
        }
        let resolvedTier = hasTierInput
          ? normalizeTier(body.tier, kode)
          : (inferTierFromPaket(reqRow && reqRow.paket, '') || normalizeTier(lis.tier, kode));
        if (!resolvedTier || resolvedTier === 'TRIAL') resolvedTier = 'RM 29';
        const resolvedPeriode = hasPeriodeInput
          ? normalizePeriode(body.periode)
          : normalizePeriode(reqRow && reqRow.periode, (reqRow && reqRow.paket) || (hari >= 360 ? 'tahunan' : 'bulanan'));
        const tQuota = getQuotaForTier(resolvedTier, kode);
        const patchLicData = {
          sampai_tanggal: sampai,
          aktif: true,
          tier: resolvedTier,
          periode: resolvedPeriode,
          max_kasir: tQuota.max_kasir,
          max_pelayan: tQuota.max_pelayan,
          max_dapur: tQuota.max_dapur,
          max_staf_dapur: tQuota.max_staf_dapur,
          max_meja: tQuota.max_meja,
          max_menu: tQuota.max_menu,
        };
        if (tQuota.katalog !== undefined) {
          patchLicData.katalog = tQuota.katalog;
        } else if (normalizeTier(lis.tier, kode) === 'TRIAL') {
          patchLicData.katalog = 0;
        }

        const r1 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: patchLicData });
        if (!r1.ok) return json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' }, 502);
        const r2 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId), 'PATCH', { data: { status: 'disetujui' } });
        if (!r2.ok) return json({ ok: false, partial: true, sampai_tanggal: sampai, tier: resolvedTier, periode: resolvedPeriode, error: 'Lisensi diperpanjang, tapi gagal update status request' }, 502);
        return json({ ok: true, kode, sampai_tanggal: sampai, tier: resolvedTier, periode: resolvedPeriode, tz });
      }
      if (path === '/api/admin/perpanjang/tolak' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const reqId = String(body?.reqId || '').trim();
        if (!reqId) return json({ ok: false, error: 'reqId wajib diisi' }, 400);
        const r = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId), 'PATCH', { data: { status: 'ditolak' } });
        if (!r.ok) return json({ ok: false, error: (r.data && r.data.message) || 'Gagal tolak' }, 502);
        return json({ ok: true });
      }

      // ADDON APPROVE / TOLAK
      if (path === '/api/admin/addon/approve' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rowId = String(body?.rowId || '').trim();
        if (!rowId) return json({ ok: false, error: 'rowId wajib diisi' }, 400);
        const reqRes = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'GET');
        if (!reqRes.ok || !reqRes.data) return json({ ok: false, error: (reqRes.data && reqRes.data.message) || 'Gagal baca data add-on request' }, reqRes.status === 404 ? 404 : 502);
        const reqRow = reqRes.data;
        if (reqRow.status && reqRow.status !== 'menunggu') return json({ ok: false, error: 'Request ini sudah diproses (' + reqRow.status + ').' }, 409);
        const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
        const jenis = String(reqRow.jenis_addon || '').trim().toLowerCase();
        const jLama = Number(reqRow.jumlah_lama) || 0;
        const jBaru = Number(reqRow.jumlah_baru);
        const delta = jBaru - jLama;
        const featureOnlyAddons = ['katalog', 'laporan', 'backup', 'offline'];
        if (!featureOnlyAddons.includes(jenis) && (!Number.isFinite(delta) || delta <= 0)) return json({ ok: false, error: 'Delta jumlah tidak valid: ' + delta }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
        const hasExplicitTier = Boolean(lis.tier && String(lis.tier).trim());
        const currentTier = normalizeTier(lis.tier, kode);
        if (currentTier === 'RM 99' || currentTier === 'TRIAL') {
          return json({ ok: false, error: 'Paket ' + currentTier + ' sudah termasuk semua fitur dan kuota.' }, 403);
        }
        if (jenis === 'katalog' && hasExplicitTier && currentTier === 'RM 29') {
          return json({ ok: false, error: 'Fitur Katalog hanya untuk paket RM 59 ke atas.' }, 403);
        }
        const lisId = lis.rowId || lis.$id || lis.id;
        const patchLisensi = {};
        if (jenis === 'meja') patchLisensi.max_meja = (Number(lis.max_meja) || 0) + delta;
        else if (jenis === 'pelayan') patchLisensi.max_pelayan = (Number(lis.max_pelayan) || 0) + delta;
        else if (jenis === 'kasir') patchLisensi.max_kasir = (Number(lis.max_kasir) || 0) + delta;
        else if (jenis === 'dapur') {
          patchLisensi.max_dapur = (Number(lis.max_dapur) || 0) + delta;
          if (lis.max_staf_dapur !== undefined) patchLisensi.max_staf_dapur = (Number(lis.max_staf_dapur) || 0) + delta;
        }
        else if (jenis === 'menu') patchLisensi.max_menu = (Number(lis.max_menu) || 0) + delta;
        else if (jenis === 'katalog') patchLisensi.katalog = 1;
        else if (!['laporan', 'backup', 'offline'].includes(jenis)) return json({ ok: false, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon }, 400);

        if (Object.keys(patchLisensi).length > 0) {
          const r1 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: patchLisensi });
          if (!r1.ok) return json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' }, 502);
        } else {
          const addonKey = 'addons_' + kode;
          const curSetRes = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows?queries[]=' + qEqual('key', addonKey) + '&limit=1', 'GET');
          const existingSet = curSetRes.ok ? ((curSetRes.data.rows || curSetRes.data.documents || [])[0] || null) : null;
          let curObj = {};
          if (existingSet && existingSet.value) { try { curObj = JSON.parse(String(existingSet.value)) || {}; } catch (_) {} }
          curObj[jenis] = true;
          const valStr = JSON.stringify(curObj);
          if (existingSet) {
            const eid = existingSet.rowId || existingSet.$id || existingSet.id;
            await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows/' + encodeURIComponent(eid), 'PATCH', { data: { key: addonKey, value: valStr } });
          } else {
            const perms = await resolveShopOwnerPermissions(env, kode, { lisensi: lis });
            const pSet = { rowId: 'unique()', data: { key: addonKey, value: valStr } };
            if (perms) pSet.permissions = perms;
            await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows', 'POST', pSet);
          }
        }
        const r2 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'PATCH', { data: { status: 'disetujui' } });
        if (!r2.ok) return json({ ok: false, partial: true, patchLisensi, error: 'Lisensi diupdate, tapi gagal update status addon_requests' }, 502);
        return json({ ok: true, kode, jenis, delta, patchLisensi });
      }
      if (path === '/api/admin/addon/tolak' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rowId = String(body?.rowId || '').trim();
        if (!rowId) return json({ ok: false, error: 'rowId wajib diisi' }, 400);
        const r = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'PATCH', { data: { status: 'ditolak' } });
        if (!r.ok) return json({ ok: false, error: (r.data && r.data.message) || 'Gagal tolak' }, 502);
        return json({ ok: true });
      }

      // LICENSE PATCH / CREATE / DELETE (ADMIN)
      if (path === '/api/admin/license/patch' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || '').trim().toUpperCase();
        const explicitId = String(body?.id || '').trim();
        const tambahHari = parseInt(body?.tambah_hari, 10) || 0;
        const rawData = (body && typeof body.data === 'object' && body.data) ? body.data : {};
        let lis = kode ? await findLicenseByKode(env, kode) : null;
        if (!lis && !explicitId) return json({ ok: false, error: kode ? ('Lisensi tidak ketemu: ' + kode) : 'kode atau id wajib diisi' }, kode ? 404 : 400);
        const lisId = lis ? (lis.rowId || lis.$id || lis.id) : explicitId;
        const cleanData = {};
        const numFields = ['max_dapur', 'max_pelayan', 'max_kasir', 'max_meja', 'max_staf_dapur', 'max_menu', 'katalog'];
        if (typeof rawData.aktif === 'boolean') cleanData.aktif = rawData.aktif;
        if (typeof rawData.sampai_tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawData.sampai_tanggal.trim())) cleanData.sampai_tanggal = rawData.sampai_tanggal.trim();
        if (typeof rawData.nama_warung === 'string' && rawData.nama_warung.trim()) cleanData.nama_warung = rawData.nama_warung.trim().slice(0, 80);
        if (typeof rawData.tier === 'string' && rawData.tier.trim()) {
          cleanData.tier = normalizeTier(rawData.tier, kode || (lis && lis.kode_warung) || '');
          const tq = getQuotaForTier(cleanData.tier, kode || (lis && lis.kode_warung) || '');
          cleanData.max_kasir = tq.max_kasir;
          cleanData.max_pelayan = tq.max_pelayan;
          cleanData.max_dapur = tq.max_dapur;
          cleanData.max_staf_dapur = tq.max_staf_dapur;
          cleanData.max_meja = tq.max_meja;
          cleanData.max_menu = tq.max_menu;
          if (tq.katalog !== undefined) cleanData.katalog = tq.katalog;
        }
        if (typeof rawData.periode === 'string' && rawData.periode.trim()) {
          cleanData.periode = normalizePeriode(rawData.periode);
        }
        for (const f of numFields) {
          if (rawData[f] !== undefined && Number.isFinite(Number(rawData[f])) && Number(rawData[f]) >= 0) cleanData[f] = Math.floor(Number(rawData[f]));
        }
        if (tambahHari > 0 && tambahHari <= 3650) {
          const targetKode = kode || (lis && lis.kode_warung) || '';
          const tz = await getShopTimezone(env, targetKode);
          const todayStr = formatYmdInTz(new Date(), tz);
          const currentExp = String((lis && lis.sampai_tanggal) || '').trim();
          const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
          cleanData.sampai_tanggal = addDaysYmd(baseYmd, tambahHari);
          cleanData.aktif = true;
        }
        if (!Object.keys(cleanData).length) return json({ ok: false, error: 'Tidak ada field valid untuk diupdate.' }, 400);
        const r = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: cleanData });
        if (!r.ok) return json({ ok: false, error: (r.data && r.data.message) || 'Gagal update lisensi' }, 502);
        return json({ ok: true, data: cleanData });
      }
      if (path === '/api/admin/license/create' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || '').trim().toUpperCase();
        const tgl = String(body?.sampai_tanggal || '').trim();
        const aktif = body?.aktif === undefined ? true : Boolean(body.aktif);
        if (!kode || !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) return json({ ok: false, error: 'kode_warung dan sampai_tanggal (YYYY-MM-DD) wajib valid.' }, 400);
        let tier = normalizeTier(body?.tier || 'RM 29', kode);
        if (tier === 'TRIAL') tier = 'RM 29';
        const periode = normalizePeriode(body?.periode || 'bulanan');
        const q = getQuotaForTier(tier, kode);
        const licData = {
          kode_warung: kode,
          sampai_tanggal: tgl,
          aktif,
          tier,
          periode,
          max_kasir: q.max_kasir,
          max_pelayan: q.max_pelayan,
          max_dapur: q.max_dapur,
          max_staf_dapur: q.max_staf_dapur,
          max_meja: q.max_meja,
          max_menu: q.max_menu,
          katalog: q.katalog !== undefined ? q.katalog : 0,
        };
        const payload = { rowId: 'unique()', data: licData };
        if (body?.email_pembeli) {
          const perms = await resolveShopOwnerPermissions(env, kode, { email: body.email_pembeli });
          if (perms) payload.permissions = perms;
        }
        const r = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows', 'POST', payload);
        if (!r.ok) return json({ ok: false, error: (r.data && r.data.message) || 'Gagal buat lisensi' }, 502);
        return json({ ok: true, row: sanitizeLicense(r.data) });
      }
      if (path === '/api/admin/license/delete' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const explicitId = String(body?.id || '').trim();
        const kode = String(body?.kode || '').trim().toUpperCase();
        let targetId = explicitId;
        if (!targetId && kode) {
          const lis = await findLicenseByKode(env, kode);
          if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
          targetId = lis.rowId || lis.$id || lis.id;
        }
        if (!targetId) return json({ ok: false, error: 'id atau kode wajib diisi' }, 400);
        const r = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(targetId), 'DELETE');
        if (!r.ok) return json({ ok: false, error: (r.data && r.data.message) || 'Gagal hapus lisensi' }, 502);
        return json({ ok: true });
      }

      // ---------- PUBLIC / SHOP PROXY ENDPOINTS (ZERO ANY PERMISSION) ----------

      // LICENSE CHECK
      if (path === '/api/license/check' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const email = String(body?.email || body?.email_pembeli || '').trim().toLowerCase();
        if (!kode && !email) return json({ ok: false, error: 'kode_warung atau email wajib diisi' }, 400);
        if (kode === 'BOS-MASTER-1') {
          return json({ ok: true, lisensi: { kode_warung: 'BOS-MASTER-1', aktif: true, nama_warung: 'BOS MASTER', tier: 'RM 99', periode: 'tahunan', max_kasir: 5, max_pelayan: 10, max_dapur: 5, max_staf_dapur: 5, max_meja: 999999, max_menu: 999999, katalog: 1, has_pin_bos: true } });
        }
        const lis = kode ? await findLicenseByKode(env, kode) : await findLicenseByEmail(env, email);
        return json({ ok: true, lisensi: sanitizeLicense(lis) });
      }

      // LOGIN PIN (SHOP SESSION + RATE LIMIT + [BUG-2] SINGLE SESSION PER KODE+PERAN+NAMA)
      if (path === '/api/auth/login-pin' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        if (!env.ADMIN_KV) return json({ ok: false, error: 'ADMIN_KV belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const pin = String(body?.pin || '').trim();
        const cleanPeran = String(body?.peran || 'bos').trim().toLowerCase();
        if (!cleanKode || !/^\d{4}$/.test(pin)) {
          return json({ ok: false, error: 'Kode warung dan PIN 4 angka wajib valid.' }, 400);
        }
        if (!['bos', 'kasir', 'pelayan', 'dapur'].includes(cleanPeran)) {
          return json({ ok: false, error: 'Peran tidak valid.' }, 400);
        }

        const ip = getClientIp(request);
        const rlKey = 'pin_rl:' + ip + ':' + cleanKode + ':' + cleanPeran;
        const now = Date.now();
        let rec = await env.ADMIN_KV.get(rlKey, 'json');
        if (rec && now >= rec.resetAt) { await env.ADMIN_KV.delete(rlKey); rec = null; }
        if (rec && rec.count >= PIN_LOGIN_MAX_ATTEMPTS) {
          const retryAfterSec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
          return json({
            ok: false, throttled: true, retryAfterSec,
            error: 'Terlalu banyak percobaan PIN salah. Coba lagi dalam ' + retryAfterSec + ' detik.'
          }, 429, { 'Retry-After': String(retryAfterSec) });
        }

        const lis = cleanKode === 'BOS-MASTER-1'
          ? { kode_warung: 'BOS-MASTER-1', aktif: true, nama_warung: 'BOS MASTER', pin_bos: env.MASTER_PIN || '', tier: 'RM 99', periode: 'tahunan', katalog: 1 }
          : await findLicenseByKode(env, cleanKode);
        if (!lis) {
          return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + cleanKode }, 404);
        }
        const kodeFinal = String(lis.kode_warung || cleanKode).trim().toUpperCase();
        const tz = await getShopTimezone(env, kodeFinal);
        if (!isLicenseActiveServer(lis, tz)) {
          return json({
            ok: false, expired: true,
            lisensi: sanitizeLicense(lis),
            error: 'Lisensi warung ' + kodeFinal + ' tidak aktif atau sudah kedaluwarsa.'
          }, 403);
        }

        let matched = false;
        let namaStaf = '';
        let dapurStaf = '';
        const pinBos = String(lis.pin_bos || '').trim();

        if (cleanPeran === 'bos') {
          if (!pinBos) {
            return json({ ok: false, noPinSet: true, error: 'PIN BOS belum dibuat.' }, 401);
          }
          if (await safeEqual(pin, pinBos)) {
            matched = true;
            namaStaf = 'BOS';
          }
        } else {
          const stafs = await fetchAllTableRows(env, STAFS_TABLE_ID, [qEqual('kedai', kodeFinal)]);
          for (const s of stafs) {
            const sRole = String(s.peran || '').trim().toLowerCase();
            const sPin = String(s.pin || '').trim();
            if ((sRole === cleanPeran || sRole === 'bos') && sPin && await safeEqual(pin, sPin)) {
              matched = true;
              namaStaf = String(s.nama || '').trim() || cleanPeran.toUpperCase();
              dapurStaf = String(s.dapur || '').trim();
              break;
            }
          }
          if (!matched && pinBos && await safeEqual(pin, pinBos)) {
            matched = true;
            namaStaf = 'BOS';
          }
        }

        if (!matched) {
          const nextRec = rec
            ? { count: rec.count + 1, resetAt: rec.resetAt }
            : { count: 1, resetAt: now + PIN_LOGIN_WINDOW_MS };
          await env.ADMIN_KV.put(rlKey, JSON.stringify(nextRec), { expirationTtl: 60 });
          return json({ ok: false, error: 'PIN salah!' }, 401);
        }

        await env.ADMIN_KV.delete(rlKey);
        if (['pelayan', 'kasir', 'dapur'].includes(cleanPeran)) {
          const tierQuota = getQuotaForTier(lis.tier, kodeFinal);
          const hasExplicitTier = Boolean(lis && lis.tier && String(lis.tier).trim());
          let maxAllowed = null;
          if (cleanPeran === 'pelayan') {
            maxAllowed = Math.max(Number(lis.max_pelayan ?? lis.maxpelayan) || 0, hasExplicitTier ? tierQuota.max_pelayan : 1);
          } else if (cleanPeran === 'kasir') {
            maxAllowed = Math.max(Number(lis.max_kasir ?? lis.maxkasir) || 0, hasExplicitTier ? tierQuota.max_kasir : 1);
          } else if (cleanPeran === 'dapur') {
            maxAllowed = Math.max(Number(lis.max_dapur ?? lis.max_staf_dapur ?? lis.max_stafdapur ?? lis.maxstafdapur) || 0, hasExplicitTier ? tierQuota.max_dapur : 2);
          }
          if (maxAllowed !== null) {
            let activeCount = 0;
            let cursor = undefined;
            const targetNamaLower = String(namaStaf || '').trim().toLowerCase();
            do {
              const listed = await env.ADMIN_KV.list(cursor ? { prefix: 'shop_sess:', cursor } : { prefix: 'shop_sess:' });
              const keys = (listed && Array.isArray(listed.keys)) ? listed.keys : [];
              for (const k of keys) {
                try {
                  const s = await env.ADMIN_KV.get(k.name, 'json');
                  if (!s || (s.expiresAt && s.expiresAt <= now)) continue;
                  const sKode = String(s.kode_warung || '').trim().toUpperCase();
                  const sPeran = String(s.peran || '').trim().toLowerCase();
                  const sNama = String(s.nama || '').trim().toLowerCase();
                  if (sKode === kodeFinal && sPeran === cleanPeran && sNama !== targetNamaLower) {
                    activeCount++;
                  }
                } catch (_) {}
              }
              cursor = (listed && !listed.list_complete && listed.cursor) ? listed.cursor : undefined;
            } while (cursor);
            if (activeCount >= maxAllowed) {
              return json({ ok: false, quotaExceeded: true, activeCount, maxAllowed, error: 'Kuota habis, beli addon' }, 403);
            }
          }
        }
        // [BUG-2] Hapus session lama di ADMIN_KV prefix 'shop_sess:' dengan kode_warung + peran + nama yang sama
        await deleteMatchingShopSessions(env, kodeFinal, cleanPeran, namaStaf);
        const token = await createShopSession(env, {
          kode_warung: kodeFinal,
          peran: cleanPeran,
          nama: namaStaf,
          dapur: dapurStaf,
        });
        return json({
          ok: true,
          token,
          kode_warung: kodeFinal,
          peran: cleanPeran,
          nama: namaStaf,
          dapur: dapurStaf,
          lisensi: sanitizeLicense(lis),
        });
      }

      // LOGOUT SHOP SESSION
      if (path === '/api/auth/logout' && method === 'POST') {
        const tok = getShopTokenFromRequest(request);
        if (tok && env.ADMIN_KV) await env.ADMIN_KV.delete('shop_sess:' + tok);
        return json({ ok: true });
      }

      // CREATE / CHECK LICENSE BY OTP (OWNER-ONLY PERMISSIONS, NEVER Role.any)
      if (path === '/api/license/create-by-otp' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const email = String(body?.email || '').trim().toLowerCase();
        const namaWarung = String(body?.namaWarung || body?.nama_warung || body?.nama_toko || body?.nama || 'WarungKu').trim().slice(0, 80) || 'WarungKu';
        const rawKodeBaru = String(body?.kodeBaru || body?.kode_warung || '').trim().toUpperCase();
        const pinBos = String(body?.pinBos || body?.pin_bos || '').trim();
        const otpSession = body?.otpSession;
        const peranTujuan = ['bos', 'kasir', 'pelayan', 'dapur'].includes(String(body?.peranTujuan || '').toLowerCase())
          ? String(body.peranTujuan).toLowerCase()
          : 'bos';

        if (!email) return json({ ok: false, error: 'Email wajib diisi.' }, 400);
        const verified = await verifyAppwriteOtpOwner(env, otpSession, email);
        if (!verified) {
          return json({ ok: false, error: 'Sesi OTP tidak valid atau email tidak cocok.' }, 403);
        }

        const ownerUid = await resolveOtpOwnerUserId(env, otpSession, email);
        if (!ownerUid) {
          return json({ ok: false, error: 'User ID pemilik OTP tidak ditemukan.' }, 400);
        }
        const permissions = buildOwnerPermissions(ownerUid);

        const existing = await findLicenseByEmail(env, email);
        if (existing) {
          const existingKode = String(existing.kode_warung || '').trim().toUpperCase();
          if (existingKode && env.ADMIN_KV) {
            try { await env.ADMIN_KV.put('owner_uid:' + existingKode, ownerUid); } catch (_) {}
          }
          await deleteMatchingShopSessions(env, existingKode, peranTujuan, peranTujuan === 'bos' ? 'BOS' : peranTujuan.toUpperCase());
          const token = await createShopSession(env, {
            kode_warung: existingKode,
            peran: peranTujuan,
            nama: peranTujuan === 'bos' ? 'BOS' : peranTujuan.toUpperCase(),
          });
          return json({
            ok: true,
            sudahAda: true,
            token,
            peran: peranTujuan,
            warung: sanitizeLicense(existing),
          });
        }

        if (!/^\d{4}$/.test(pinBos)) {
          return json({ ok: false, error: 'PIN BOS wajib 4 angka!' }, 400);
        }
        let kodeFinal = /^KM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(rawKodeBaru) ? rawKodeBaru : makeKodeWarung();
        const collision = await findLicenseByKode(env, kodeFinal);
        if (collision) kodeFinal = makeKodeWarung();

        const todayYmd = formatYmdInTz(new Date(), 'Asia/Jakarta');
        const sampaiTanggal = addDaysYmd(todayYmd, 14);
        const licenseData = {
          kode_warung: kodeFinal,
          nama_warung: namaWarung,
          email_pembeli: email,
          pin_bos: pinBos,
          aktif: true,
          sampai_tanggal: sampaiTanggal,
          tier: 'TRIAL',
          periode: 'bulanan',
          max_dapur: 5,
          max_pelayan: 10,
          max_kasir: 5,
          max_staf_dapur: 5,
          max_meja: 999999,
          max_menu: 999999,
          katalog: 1,
        };

        const createRes = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows',
          'POST',
          { rowId: 'unique()', permissions, data: licenseData }
        );
        if (!createRes.ok) {
          return json({ ok: false, error: (createRes.data && createRes.data.message) || 'Gagal buat license' }, 502);
        }

        if (env.ADMIN_KV) {
          try { await env.ADMIN_KV.put('owner_uid:' + kodeFinal, ownerUid); } catch (_) {}
        }
        const token = await createShopSession(env, { kode_warung: kodeFinal, peran: 'bos', nama: 'BOS' });
        return json({
          ok: true,
          sudahAda: false,
          token,
          peran: 'bos',
          warung: sanitizeLicense(createRes.data || licenseData),
        });
      }

      // PIN UPDATE
      if (path === '/api/pin/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || body?.kode_warung || '').trim().toUpperCase();
        const pinBaru = String(body?.pinBaru || '').trim();
        if (!kode || !/^\d{4}$/.test(pinBaru)) return json({ ok: false, error: 'Kode warung dan PIN 4 angka wajib valid.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
        const lisId = lis.rowId || lis.$id || lis.id;
        const existingPin = String(lis.pin_bos || '').trim();
        const ownerEmail = String(lis.email_pembeli || '').trim().toLowerCase();
        const otpSession = body?.otpSession;
        const currentPin = typeof body?.currentPin === 'string' ? body.currentPin.trim() : '';
        let authorized = false;
        if (otpSession) {
          authorized = await verifyAppwriteOtpOwner(env, otpSession, ownerEmail);
          if (!authorized) return json({ ok: false, error: 'Sesi OTP tidak valid atau email bukan pemilik warung ini.' }, 403);
        } else if (!existingPin) {
          authorized = true;
        } else if (currentPin && await safeEqual(currentPin, existingPin)) {
          authorized = true;
        } else if (getShopTokenFromRequest(request)) {
          const auth = await verifyShopSession(request, env, kode, ['bos']);
          if (auth.ok) authorized = true;
        }
        if (!authorized) return json({ ok: false, error: 'Otorisasi diperlukan: verifikasi OTP email pemilik.' }, 401);
        const upd = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: { pin_bos: pinBaru } });
        if (!upd.ok) return json({ ok: false, error: (upd.data && upd.data.message) || 'Gagal update PIN' }, 502);
        const token = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'BOS' });
        return json({ ok: true, kode, token });
      }

      // STAF PROXY (/api/staf/*) + [BUG-1] QUOTA VALIDATION ON /api/staf/create
      if (path === '/api/staf/list' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await fetchAllTableRows(env, STAFS_TABLE_ID, [qEqual('kedai', auth.kode)]);
        return json({ ok: true, rows: rows.map(sanitizeStaf) });
      }
      if (path === '/api/staf/create' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        const peran = String(raw?.peran || '').trim();
        const pin = String(raw?.pin || '').trim();
        const dapur = String(raw?.dapur || '').trim();
        if (!nama || !peran) return json({ ok: false, error: 'Nama dan peran staf wajib diisi.' }, 400);
        if (!/^\d{4}$/.test(pin)) return json({ ok: false, error: 'PIN staf wajib 4 angka!' }, 400);
        if (peran.toLowerCase() === 'dapur' && !dapur) return json({ ok: false, error: 'Dapur staf wajib dipilih.' }, 400);

        const [lis, existing, tz] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          fetchAllTableRows(env, STAFS_TABLE_ID, [qEqual('kedai', auth.kode)]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!isLicenseActiveServer(lis, tz)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah staf baru.' }, 403);
        }
        const pLower = peran.toLowerCase();
        const tierQuota = getQuotaForTier(lis && lis.tier, auth.kode);
        const hasExplicitTier = Boolean(lis && lis.tier && String(lis.tier).trim());
        let maxQuota = null;
        if (pLower === 'pelayan') maxQuota = Math.max(Number(lis && (lis.max_pelayan ?? lis.maxpelayan)) || 0, hasExplicitTier ? tierQuota.max_pelayan : 1);
        else if (pLower === 'kasir') maxQuota = Math.max(Number(lis && (lis.max_kasir ?? lis.maxkasir)) || 0, hasExplicitTier ? tierQuota.max_kasir : 1);
        else if (pLower === 'dapur') maxQuota = Math.max(Number(lis && (lis.max_staf_dapur ?? lis.max_stafdapur ?? lis.maxstafdapur)) || 0, hasExplicitTier ? tierQuota.max_staf_dapur : 2);
        if (maxQuota !== null) {
          const curCount = existing.filter((s) => String(s.peran || '').trim().toLowerCase() === pLower).length;
          if (curCount >= maxQuota) {
            return json({
              ok: false, quotaFull: true,
              error: 'Kuota ' + peran + ' penuh (' + curCount + '/' + maxQuota + '). Silakan tambah kuota.'
            }, 403);
          }
        }

        const rid = makeRowIdSafe(body?.rowId);
        const permissions = await resolveShopOwnerPermissions(env, auth.kode, { lisensi: lis });
        const payload = { rowId: rid, data: { kedai: auth.kode, nama, peran, pin, dapur } };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + STAFS_TABLE_ID + '/rows', 'POST', payload);
        if (res.status === 409) return json({ ok: true, duplicateIgnored: true, row: sanitizeStaf({ $id: rid, ...payload.data }) });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal tambah staf' }, 502);
        return json({ ok: true, row: sanitizeStaf(res.data) });
      }
      if (path === '/api/staf/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id staf wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, STAFS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Staf tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const patch = {};
        if (raw.nama !== undefined) patch.nama = String(raw.nama).trim();
        if (raw.dapur !== undefined) patch.dapur = String(raw.dapur).trim();
        if (raw.pin !== undefined && String(raw.pin).trim()) {
          const p = String(raw.pin).trim();
          if (!/^\d{4}$/.test(p)) return json({ ok: false, error: 'PIN wajib 4 angka!' }, 400);
          patch.pin = p;
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada data yang diubah.' }, 400);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + STAFS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'PATCH', { data: patch });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal update staf' }, 502);
        return json({ ok: true, row: sanitizeStaf(res.data) });
      }
      if (path === '/api/staf/delete' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, STAFS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Staf tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + STAFS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'DELETE');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal hapus staf' }, 502);
        return json({ ok: true });
      }

      // DAPUR PROXY (/api/dapur/*)
      if (path === '/api/dapur/list' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await fetchAllTableRows(env, DAPURS_TABLE_ID, [qEqual('kedai', auth.kode)]);
        return json({ ok: true, rows });
      }
      if (path === '/api/dapur/create' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisDapur, tzDapur] = await Promise.all([findLicenseByKode(env, auth.kode), getShopTimezone(env, auth.kode)]);
        if (!isLicenseActiveServer(lisDapur, tzDapur)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah dapur baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama dapur wajib diisi.' }, 400);
        const rid = makeRowIdSafe(body?.rowId);
        const permissions = await resolveShopOwnerPermissions(env, auth.kode);
        const payload = { rowId: rid, data: { kedai: auth.kode, nama } };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + DAPURS_TABLE_ID + '/rows', 'POST', payload);
        if (res.status === 409) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, ...payload.data } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal buat dapur' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/dapur/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, DAPURS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Dapur tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const nama = String(raw.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama dapur wajib diisi.' }, 400);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + DAPURS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'PATCH', { data: { nama } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal update dapur' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/dapur/delete' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, DAPURS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Dapur tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + DAPURS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'DELETE');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal hapus dapur' }, 502);
        return json({ ok: true });
      }

      // MEJA PROXY (/api/meja/*)
      if (path === '/api/meja/list' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await fetchAllTableRows(env, MEJAS_TABLE_ID, [qEqual('kedai', auth.kode)]);
        return json({ ok: true, rows });
      }
      if (path === '/api/meja/create' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMeja, tzMeja] = await Promise.all([findLicenseByKode(env, auth.kode), getShopTimezone(env, auth.kode)]);
        if (!isLicenseActiveServer(lisMeja, tzMeja)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah meja baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const rid = makeRowIdSafe(body?.rowId);
        const permissions = await resolveShopOwnerPermissions(env, auth.kode);
        const payload = { rowId: rid, data: { kedai: auth.kode, nama } };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + MEJAS_TABLE_ID + '/rows', 'POST', payload);
        if (res.status === 409) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, ...payload.data } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal buat meja' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/meja/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, MEJAS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Meja tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const nama = String(raw.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + MEJAS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'PATCH', { data: { nama } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal update meja' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/meja/delete' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, MEJAS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Meja tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + MEJAS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'DELETE');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal hapus meja' }, 502);
        return json({ ok: true });
      }

      // MENU PROXY (/api/menu/*)
      if (path === '/api/menu/list' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await fetchAllTableRows(env, MENUS_TABLE_ID, [qEqual('kedai', auth.kode)]);
        return json({ ok: true, rows });
      }
      if (path === '/api/menu/create' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMenu, tzMenu] = await Promise.all([findLicenseByKode(env, auth.kode), getShopTimezone(env, auth.kode)]);
        if (!isLicenseActiveServer(lisMenu, tzMenu)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah menu baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        const harga = Number(raw?.harga);
        if (!nama || !Number.isFinite(harga) || harga <= 0) return json({ ok: false, error: 'Nama dan harga (> 0) menu wajib valid.' }, 400);
        const rowData = {
          kedai: auth.kode,
          nama,
          harga: Math.round(harga),
          modal: Math.max(0, Math.round(Number(raw?.modal) || 0)),
          dapur: String(raw?.dapur || '').trim(),
          kategori: String(raw?.kategori || 'Makanan').trim(),
          stok: raw?.stok !== undefined ? Math.max(0, Math.floor(Number(raw.stok) || 0)) : 50,
          diskon: Math.min(100, Math.max(0, Math.floor(Number(raw?.diskon) || 0))),
        };
        if (raw?.foto_url) rowData.foto_url = String(raw.foto_url).trim();
        const rid = makeRowIdSafe(body?.rowId);
        const permissions = await resolveShopOwnerPermissions(env, auth.kode);
        const payload = { rowId: rid, data: rowData };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + MENUS_TABLE_ID + '/rows', 'POST', payload);
        if (res.status === 409) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, ...rowData } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal tambah menu' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/menu/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id menu wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, MENUS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const patch = {};
        if (auth.role === 'bos') {
          if (raw.nama !== undefined && String(raw.nama).trim()) patch.nama = String(raw.nama).trim();
          if (raw.harga !== undefined && Number.isFinite(Number(raw.harga)) && Number(raw.harga) > 0) patch.harga = Math.round(Number(raw.harga));
          if (raw.modal !== undefined && Number.isFinite(Number(raw.modal)) && Number(raw.modal) >= 0) patch.modal = Math.round(Number(raw.modal));
          if (raw.dapur !== undefined) patch.dapur = String(raw.dapur).trim();
          if (raw.kategori !== undefined) patch.kategori = String(raw.kategori).trim();
          if (raw.stok !== undefined && Number.isFinite(Number(raw.stok)) && Number(raw.stok) >= 0) patch.stok = Math.floor(Number(raw.stok));
          if (raw.diskon !== undefined && Number.isFinite(Number(raw.diskon))) patch.diskon = Math.min(100, Math.max(0, Math.floor(Number(raw.diskon))));
          if (raw.foto_url !== undefined) patch.foto_url = String(raw.foto_url).trim();
        } else {
          if (raw.stok !== undefined && Number.isFinite(Number(raw.stok)) && Number(raw.stok) >= 0) {
            patch.stok = Math.floor(Number(raw.stok));
          }
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada field valid untuk diupdate oleh peran ini.' }, 400);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + MENUS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'PATCH', { data: patch });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal update menu' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/menu/delete' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, MENUS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + MENUS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'DELETE');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal hapus menu' }, 502);
        return json({ ok: true });
      }

      // ORDER PROXY (/api/order/*)
      if (path === '/api/order/list' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const queries = [qEqual('kedai', auth.kode)];
        if (body?.meja) queries.push(qEqual('meja', String(body.meja).trim()));
        if (body?.cutoffIso && /^\d{4}-\d{2}-\d{2}T/.test(String(body.cutoffIso))) {
          queries.push(qGreaterThanEqual('$createdAt', String(body.cutoffIso).trim()));
        }
        let rows = await fetchAllTableRows(env, ORDERS_TABLE_ID, queries);
        if (auth.isKatalog) {
          rows = rows.filter((r) => {
            const st = String(r.status || '').toLowerCase();
            return st !== 'selesai' && st !== 'batal';
          });
        }
        return json({ ok: true, rows });
      }
      if (path === '/api/order/get' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const row = await getAppwriteRow(env, ORDERS_TABLE_ID, id);
        if (!row) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        return json({ ok: true, row });
      }
      if (path === '/api/order/create' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const lis = auth.lisensi || await findLicenseByKode(env, auth.kode);
        const tzOrder = await getShopTimezone(env, auth.kode);
        if (!isLicenseActiveServer(lis, tzOrder)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa buat order baru' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const meja = String(raw?.meja || '').trim();
        const menu = String(raw?.menu || '').trim();
        const qty = Math.max(1, Math.floor(Number(raw?.qty) || 1));
        if (!meja || !menu) return json({ ok: false, error: 'Meja dan menu order wajib diisi.' }, 400);
        let status = String(raw?.status || 'baru').trim().toLowerCase();
        if (auth.isKatalog) {
          status = 'tunggu';
        } else if (auth.role === 'pelayan' && status === 'selesai') {
          return json({ ok: false, error: 'Pelayan tidak diizinkan membuat order berstatus selesai.' }, 403);
        }
        const rowData = {
          kedai: auth.kode,
          meja,
          menu,
          qty,
          status,
          harga: String(raw?.harga ?? '0'),
          total: String(raw?.total ?? '0'),
        };
        if (raw?.harga_asli !== undefined) rowData.harga_asli = Math.round(Number(raw.harga_asli) || 0);
        if (raw?.diskon !== undefined) rowData.diskon = Math.min(100, Math.max(0, Math.floor(Number(raw.diskon) || 0)));
        if (raw?.pelayan !== undefined) rowData.pelayan = String(raw.pelayan || '').slice(0, 60);
        if (raw?.kasir !== undefined) rowData.kasir = auth.isKatalog ? '' : String(raw.kasir || '').slice(0, 60);
        if (raw?.bayar !== undefined) rowData.bayar = auth.isKatalog ? '' : String(raw.bayar || '').slice(0, 40);
        if (raw?.items !== undefined) rowData.items = String(raw.items || '').slice(0, 255);

        const rid = makeRowIdSafe(body?.rowId);
        const permissions = await resolveShopOwnerPermissions(env, auth.kode, { lisensi: auth.lisensi });
        const payload = { rowId: rid, data: rowData };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ORDERS_TABLE_ID + '/rows', 'POST', payload);
        if (res.status === 409) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, ...rowData } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal buat order' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/order/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, ORDERS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);

        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const curStatus = String(existing.status || '').toLowerCase();
        if (curStatus === 'selesai' && raw.status !== undefined && String(raw.status).toLowerCase() !== 'selesai') {
          return json({ ok: false, error: 'Order selesai terkunci, tidak bisa diubah statusnya.' }, 409);
        }
        if (raw.status !== undefined) {
          const nextStatus = String(raw.status).trim().toLowerCase();
          if ((auth.role === 'pelayan' || auth.role === 'dapur') && nextStatus === 'selesai') {
            return json({ ok: false, error: 'Peran "' + auth.role + '" tidak diizinkan menyelesaikan order.' }, 403);
          }
        }

        const patch = {};
        if (raw.status !== undefined) patch.status = String(raw.status).trim().toLowerCase();
        if (raw.meja !== undefined) patch.meja = String(raw.meja).trim();
        if (raw.qty !== undefined && Number.isFinite(Number(raw.qty)) && Number(raw.qty) >= 1) patch.qty = Math.floor(Number(raw.qty));
        if (raw.harga !== undefined) patch.harga = String(raw.harga);
        if (raw.total !== undefined) patch.total = String(raw.total);
        if (raw.diskon !== undefined && Number.isFinite(Number(raw.diskon))) patch.diskon = Math.min(100, Math.max(0, Math.floor(Number(raw.diskon))));
        if (raw.pelayan !== undefined) patch.pelayan = String(raw.pelayan || '');
        if (raw.kasir !== undefined) patch.kasir = String(raw.kasir || '');
        if (raw.bayar !== undefined) patch.bayar = String(raw.bayar || '');
        if (raw.items !== undefined) patch.items = String(raw.items || '').slice(0, 255);
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada data valid untuk diupdate.' }, 400);

        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ORDERS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'PATCH', { data: patch });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal update order' }, 502);
        return json({ ok: true, row: res.data });
      }
      if (path === '/api/order/delete' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const existing = await getAppwriteRow(env, ORDERS_TABLE_ID, id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (String(existing.status || '').toLowerCase() === 'selesai' && auth.role !== 'bos') {
          return json({ ok: false, error: 'Hanya BOS yang boleh menghapus/mengarsip order selesai.' }, 403);
        }
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ORDERS_TABLE_ID + '/rows/' + encodeURIComponent(id), 'DELETE');
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal hapus order' }, 502);
        return json({ ok: true });
      }

      // LOG PROXY (/api/log/*)
      if (path === '/api/log/list' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + LOGS_TABLE_ID + '/rows?queries[]=' + qEqual('kedai', auth.kode) + '&queries[]=' + qOrderDesc('$createdAt') + '&limit=100',
          'GET'
        );
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal baca logs' }, 502);
        return json({ ok: true, rows: res.data.rows || res.data.documents || [] });
      }
      if (path === '/api/log/create' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const rowData = {
          kedai: auth.kode,
          aksi: String(raw?.aksi || 'INFO').slice(0, 60),
          detail: String(raw?.detail || '').slice(0, 250),
          oleh: String(raw?.oleh || auth.role.toUpperCase()).slice(0, 60),
          dari: String(raw?.dari || '').slice(0, 60),
          ke: String(raw?.ke || '').slice(0, 60),
        };
        const rid = makeRowIdSafe(body?.rowId);
        const permissions = await resolveShopOwnerPermissions(env, auth.kode);
        const payload = { rowId: rid, data: rowData };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LOGS_TABLE_ID + '/rows', 'POST', payload);
        if (res.status === 409) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, ...rowData } });
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal simpan log' }, 502);
        return json({ ok: true, row: res.data });
      }

      // SETTINGS PROXY ([BUG-4] key = keyPrefix + '_' + kode, value = JSON.stringify(data))
      if (path === '/api/setting/get' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const keyPrefix = String(body?.keyPrefix || body?.prefix || body?.key || '').trim();
        if (!keyPrefix) return json({ ok: false, error: 'keyPrefix wajib diisi.' }, 400);
        if (auth.isKatalog && !PUBLIC_KATALOG_SETTINGS.has(keyPrefix)) {
          return json({ ok: false, error: 'Akses setting privat ditolak untuk katalog.' }, 403);
        }
        const key = keyPrefix + '_' + auth.kode;
        const res = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows?queries[]=' + qEqual('key', key) + '&limit=1',
          'GET'
        );
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal baca setting' }, 502);
        const row = (res.data.rows || res.data.documents || [])[0];
        let parsed = null;
        if (row && row.value !== undefined && row.value !== null && row.value !== '') {
          try { parsed = JSON.parse(String(row.value)); } catch (_) { parsed = row.value; }
        }
        return json({ ok: true, key, data: parsed });
      }
      if (path === '/api/setting/set' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const keyPrefix = String(body?.keyPrefix || body?.prefix || body?.key || '').trim();
        if (!keyPrefix) return json({ ok: false, error: 'keyPrefix wajib diisi.' }, 400);
        if (auth.role !== 'bos' && !keyPrefix.startsWith('shift_')) {
          return json({ ok: false, error: 'Hanya BOS yang boleh mengubah pengaturan "' + keyPrefix + '".' }, 403);
        }
        const key = keyPrefix + '_' + auth.kode;
        const value = JSON.stringify(body?.data === undefined ? null : body.data);
        const findRes = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows?queries[]=' + qEqual('key', key) + '&limit=1',
          'GET'
        );
        if (!findRes.ok) return json({ ok: false, error: (findRes.data && findRes.data.message) || 'Gagal cek setting' }, 502);
        const existing = (findRes.data.rows || findRes.data.documents || [])[0];
        if (existing) {
          const eid = existing.rowId || existing.$id || existing.id;
          const upd = await appwriteServerRequest(
            env,
            '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows/' + encodeURIComponent(eid),
            'PATCH',
            { data: { key, value } }
          );
          if (!upd.ok) return json({ ok: false, error: (upd.data && upd.data.message) || 'Gagal update setting' }, 502);
          return json({ ok: true, key, row: upd.data });
        }
        const permissions = await resolveShopOwnerPermissions(env, auth.kode);
        const payload = { rowId: 'unique()', data: { key, value } };
        if (permissions) payload.permissions = permissions;
        const cr = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + SETTINGS_TABLE_ID + '/rows',
          'POST',
          payload
        );
        if (!cr.ok) return json({ ok: false, error: (cr.data && cr.data.message) || 'Gagal simpan setting' }, 502);
        return json({ ok: true, key, row: cr.data });
      }

      // PENGATURAN KATALOG PROXY ([BUG-3] kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif)
      if (path === '/api/pengaturan/get' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + PENGATURAN_TABLE_ID + '/rows?queries[]=' + qEqual('kedai', auth.kode) + '&limit=1',
          'GET'
        );
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal baca pengaturan' }, 502);
        const row = (res.data.rows || res.data.documents || [])[0] || null;
        return json({ ok: true, row });
      }
      if (path === '/api/pengaturan/save' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || body?.data?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const wantKatalog = raw?.katalog_aktif === undefined ? true : Boolean(raw.katalog_aktif);
        if (wantKatalog) {
          const lisKat = await findLicenseByKode(env, auth.kode);
          if (lisKat && lisKat.tier && normalizeTier(lisKat.tier, auth.kode) === 'RM 29') {
            return json({ ok: false, error: 'Fitur Katalog hanya untuk paket RM 59 ke atas.' }, 403);
          }
        }
        const rowData = {
          kedai: auth.kode,
          nama_warung: String(raw?.nama_warung || '').trim(),
          status_buka: String(raw?.status_buka || 'Buka').trim(),
          no_wa: String(raw?.no_wa || '').trim(),
          qr_bayar_url: String(raw?.qr_bayar_url || '').trim(),
          katalog_aktif: wantKatalog,
        };
        if (raw?.jam_buka !== undefined) rowData.jam_buka = String(raw.jam_buka || '').trim();
        if (raw?.banner_promo !== undefined) rowData.banner_promo = String(raw.banner_promo || '').trim();
        if (raw?.no_rekening !== undefined) rowData.no_rekening = String(raw.no_rekening || '').trim();
        if (raw?.nama_bank !== undefined) rowData.nama_bank = String(raw.nama_bank || '').trim();
        if (raw?.nama_pemilik !== undefined) rowData.nama_pemilik = String(raw.nama_pemilik || '').trim();

        let existing = null;
        const explicitId = String(body?.id || '').trim();
        if (explicitId) {
          existing = await getAppwriteRow(env, PENGATURAN_TABLE_ID, explicitId);
          if (existing && String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
          }
        }
        if (!existing) {
          const findRes = await appwriteServerRequest(
            env,
            '/tablesdb/' + databaseId + '/tables/' + PENGATURAN_TABLE_ID + '/rows?queries[]=' + qEqual('kedai', auth.kode) + '&limit=1',
            'GET'
          );
          if (findRes.ok) existing = (findRes.data.rows || findRes.data.documents || [])[0] || null;
        }
        if (existing) {
          const eid = existing.rowId || existing.$id || existing.id;
          const upd = await appwriteServerRequest(
            env,
            '/tablesdb/' + databaseId + '/tables/' + PENGATURAN_TABLE_ID + '/rows/' + encodeURIComponent(eid),
            'PATCH',
            { data: rowData }
          );
          if (!upd.ok) return json({ ok: false, error: (upd.data && upd.data.message) || 'Gagal update pengaturan' }, 502);
          return json({ ok: true, row: upd.data });
        }
        const permissions = await resolveShopOwnerPermissions(env, auth.kode);
        const payload = { rowId: 'unique()', data: rowData };
        if (permissions) payload.permissions = permissions;
        const cr = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + PENGATURAN_TABLE_ID + '/rows',
          'POST',
          payload
        );
        if (!cr.ok) return json({ ok: false, error: (cr.data && cr.data.message) || 'Gagal simpan pengaturan' }, 502);
        return json({ ok: true, row: cr.data });
      }

      // PERPANJANG & ADDON REQUEST ([BUG-5] addon_requests 6b1dcd970021495f7361)
      if (path === '/api/perpanjang/request' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const paketRaw = String(body?.paket || '').trim();
        const tambahHari = parseInt(body?.tambah_hari, 10) || 0;
        if (!kode || !paketRaw || tambahHari <= 0) {
          return json({ ok: false, error: 'kode_warung, paket, dan tambah_hari wajib valid.' }, 400);
        }
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        let tierReq = body?.tier ? normalizeTier(body.tier, kode) : inferTierFromPaket(paketRaw, '');
        if (!tierReq || tierReq === 'TRIAL') tierReq = 'RM 29';
        const periodeReq = body?.periode ? normalizePeriode(body.periode) : normalizePeriode('', paketRaw);
        const paketFinal = /RM\s*(29|59|99|290|590|990)/i.test(paketRaw) ? paketRaw : (tierReq + ' (' + (periodeReq === 'tahunan' ? 'Tahunan' : 'Bulanan') + ')');
        const emailPembeli = String(body?.email_pembeli || lis.email_pembeli || '').trim().toLowerCase();
        const permissions = await resolveShopOwnerPermissions(env, kode, { email: emailPembeli, lisensi: lis });
        const rowData = {
          kode_warung: kode,
          email_pembeli: emailPembeli,
          paket: paketFinal,
          tambah_hari: tambahHari,
          status: 'menunggu',
          tanggal_bayar: String(body?.tanggal_bayar || new Date().toISOString().slice(0, 10)).trim(),
        };
        const payload = { rowId: 'unique()', data: rowData };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + PERPANJANG_TABLE_ID + '/rows',
          'POST',
          payload
        );
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal kirim permintaan perpanjang' }, 502);
        return json({ ok: true, tier: tierReq, periode: periodeReq, row: res.data });
      }

      if (path === '/api/addon/request' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const jenisAddon = String(body?.jenis_addon || '').trim().toLowerCase();
        if (!kode || !jenisAddon) {
          return json({ ok: false, error: 'kode_warung dan jenis_addon wajib diisi.' }, 400);
        }
        if (!Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, jenisAddon)) {
          return json({ ok: false, error: 'Jenis add-on tidak valid: ' + jenisAddon }, 400);
        }
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        const currentTier = normalizeTier(lis.tier, kode);
        if (currentTier === 'RM 99' || currentTier === 'TRIAL') {
          return json({ ok: false, error: 'Paket ' + currentTier + ' sudah termasuk semua fitur dan kuota.' }, 403);
        }
        if (currentTier === 'RM 29' && jenisAddon === 'katalog') {
          return json({ ok: false, error: 'Fitur Katalog hanya untuk paket RM 59 ke atas.' }, 403);
        }
        const emailPembeli = String(body?.email_pembeli || lis.email_pembeli || '').trim().toLowerCase();
        const permissions = await resolveShopOwnerPermissions(env, kode, { email: emailPembeli, lisensi: lis });
        const hargaRm = ADDON_PRICES_RM[jenisAddon];
        const paketRaw = String(body?.paket || '').trim();
        const paketFinal = paketRaw || ('Tambah ' + jenisAddon + ' (RM ' + hargaRm + '/bln)');
        const rowData = {
          kode_warung: kode,
          email_pembeli: emailPembeli,
          jenis_addon: jenisAddon,
          paket: paketFinal,
          jumlah_lama: Number(body?.jumlah_lama) || 0,
          jumlah_baru: Number(body?.jumlah_baru) || 0,
          status: 'menunggu',
          tanggal_bayar: String(body?.tanggal_bayar || new Date().toISOString().slice(0, 10)).trim(),
        };
        const payload = { rowId: 'unique()', data: rowData };
        if (permissions) payload.permissions = permissions;
        const res = await appwriteServerRequest(
          env,
          '/tablesdb/' + databaseId + '/tables/' + ADDON_TABLE_ID + '/rows',
          'POST',
          payload
        );
        if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal kirim permintaan add-on' }, 502);
        return json({ ok: true, harga_rm: hargaRm, row: res.data });
      }

      // WEBHOOK PAYMENT
      if (path === '/api/webhook/payment' && method === 'POST') {
        const webhookSecret = env.PAYMENT_WEBHOOK_SECRET || '';
        const apiKey = env.APPWRITE_API_KEY || '';
        if (!webhookSecret || !apiKey) return json({ ok: false, error: 'PAYMENT_WEBHOOK_SECRET dan APPWRITE_API_KEY belum diset di environment server.' }, 503);
        const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const providedSecret = String(request.headers.get('x-webhook-secret') || request.headers.get('x-callback-token') || bearer || '').trim();
        if (!providedSecret || !(await safeEqual(providedSecret, webhookSecret))) return json({ ok: false, error: 'Unauthorized webhook signature' }, 401);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rawStatus = String(body.status_pembayaran || body.transaction_status || body.status || '').toLowerCase();
        const isPaid = ['paid', 'settlement', 'capture', 'success', 'lunas'].includes(rawStatus);
        if (!isPaid) return json({ ok: true, ignored: true, reason: 'Status belum lunas: ' + (rawStatus || 'unknown') });
        let targetRows = [];
        if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
          targetRows = body.orderIds.map((id) => ({ $id: String(id).trim() })).filter((x) => x.$id);
        } else if (body.kode_warung && body.meja) {
          const kode = String(body.kode_warung).trim().toUpperCase();
          const meja = String(body.meja).trim();
          const queryUrl = '/tablesdb/' + databaseId + '/tables/' + ORDERS_TABLE_ID + '/rows' +
            '?queries[]=' + qEqual('kedai', kode) + '&queries[]=' + qEqual('meja', meja) + '&queries[]=' + qEqual('status', 'tunggu') + '&limit=100';
          const listRes = await appwriteServerRequest(env, queryUrl, 'GET');
          if (!listRes.ok) return json({ ok: false, error: 'Gagal baca orders Appwrite', detail: listRes.data }, 502);
          targetRows = listRes.data.rows || [];
        } else {
          return json({ ok: false, error: 'Kirim orderIds[] atau kode_warung + meja' }, 400);
        }
        const promotedIds = [];
        const paymentRef = String(body.payment_ref || body.order_id || body.external_id || 'GATEWAY').slice(0, 40);
        for (const row of targetRows) {
          const rowId = row.rowId || row.$id || row.id;
          if (!rowId) continue;
          let nextItems = row.items;
          if (typeof row.items === 'string' && row.items.trim().startsWith('{')) {
            try { const meta = JSON.parse(row.items); meta.pay = 'LUNAS:' + paymentRef; nextItems = JSON.stringify(meta); } catch (_) {}
          }
          const patchData = { status: 'baru', bayar: 'QRIS' };
          if (typeof nextItems === 'string' && nextItems.length <= 255) patchData.items = nextItems;
          const upd = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + ORDERS_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'PATCH', { data: patchData });
          if (upd.ok) promotedIds.push(rowId);
        }
        return json({ ok: true, promotedCount: promotedIds.length, orderIds: promotedIds });
      }

      return json({ ok: false, error: 'Not found: ' + path }, 404);
    } catch (err) {
      return json({ ok: false, error: err.message || 'Server error' }, err.status || 500);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runBackup(env));
  }
};
export { runBackup, formatYmdInTz, normalizeTimezone, sanitizeLicense, sanitizeStaf };
