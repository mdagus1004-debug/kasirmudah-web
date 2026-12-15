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
    headers: { 'Content-Type': 'application/json', ...extraHeaders }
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

function sanitizeLicense(lis) {
  if (!lis || typeof lis !== 'object') return null;
  const copy = { ...lis };
  const hasPin = Boolean(copy.pin_bos && String(copy.pin_bos).trim());
  delete copy.pin_bos;
  copy.has_pin_bos = hasPin;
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

    const SENSITIVE = new Set(['/server.js','/worker.js','/worker.mjs','/wrangler.toml','/package.json','/package-lock.json','/bun.lock','/bun.lockb','/metadata.json','/.env','/.env.example','/RESTORE.md']);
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
        const r1 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: { sampai_tanggal: sampai, aktif: true } });
        if (!r1.ok) return json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' }, 502);
        const r2 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId), 'PATCH', { data: { status: 'disetujui' } });
        if (!r2.ok) return json({ ok: false, partial: true, sampai_tanggal: sampai, error: 'Lisensi diperpanjang, tapi gagal update status request' }, 502);
        return json({ ok: true, kode, sampai_tanggal: sampai, tz });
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
        if (jenis !== 'katalog' && (!Number.isFinite(delta) || delta <= 0)) return json({ ok: false, error: 'Delta jumlah tidak valid: ' + delta }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
        const lisId = lis.rowId || lis.$id || lis.id;
        const patchLisensi = {};
        if (jenis === 'meja') patchLisensi.max_meja = (Number(lis.max_meja) || 0) + delta;
        else if (jenis === 'pelayan') patchLisensi.max_pelayan = (Number(lis.max_pelayan) || 0) + delta;
        else if (jenis === 'kasir') patchLisensi.max_kasir = (Number(lis.max_kasir) || 0) + delta;
        else if (jenis === 'dapur') patchLisensi.max_dapur = (Number(lis.max_dapur) || 0) + delta;
        else if (jenis === 'katalog') patchLisensi.katalog = 1;
        else return json({ ok: false, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon }, 400);
        const r1 = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: patchLisensi });
        if (!r1.ok) return json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' }, 502);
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

      // LICENSE PATCH / CREATE / DELETE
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
        const r = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows', 'POST', { rowId: 'unique()', data: { kode_warung: kode, sampai_tanggal: tgl, aktif } });
        if (!r.ok) return json({ ok: false, error: (r.data && r.data.message) || 'Gagal buat lisensi' }, 502);
        return json({ ok: true, row: r.data });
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
  if (path === '/api/license/create-by-otp' && method === 'POST') {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const otp = String(body.otp || body.kode || '').trim();
  if (!email || !otp) return json({ ok: false, error: 'Email dan OTP wajib diisi' }, 400);
  const now = new Date().toISOString();
  const res = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows', 'POST', {
    email: email,
    nama_toko: String(body.nama_toko || body.nama || ''),
    status: 'aktif',
    created_at: now
  });
  if (!res.ok) return json({ ok: false, error: (res.data && res.data.message) || 'Gagal buat license' }, 502);
  return json({ ok: true, license: res.data });
      }

      // PIN UPDATE
      if (path === '/api/pin/update' && method === 'POST') {
        if (!env.APPWRITE_API_KEY) return json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || '').trim().toUpperCase();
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
        } else if (!existingPin) authorized = true;
        else if (currentPin && await safeEqual(currentPin, existingPin)) authorized = true;
        if (!authorized) return json({ ok: false, error: 'Otorisasi diperlukan: verifikasi OTP email pemilik.' }, 401);
        const upd = await appwriteServerRequest(env, '/tablesdb/' + databaseId + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', { data: { pin_bos: pinBaru } });
        if (!upd.ok) return json({ ok: false, error: (upd.data && upd.data.message) || 'Gagal update PIN' }, 502);
        return json({ ok: true, kode });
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
