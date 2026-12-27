// worker/auth.mjs - Authentication, session, cookie, PIN hashing, OTP, and login rate-limit helpers extracted from worker.mjs
import { bytesToHex, hexToBytes, json, getFriendlyErrorMessage, resolveRequestLang } from './helpers.mjs';
import { getMemCacheBucket } from './cache.mjs';
import { findLicenseByKode, isKatalogEnabled, isLicenseActiveServer, isLicenseSetupServer, sanitizeLicense, checkKioskAccess, checkLayarStatusAccess } from './lisensi.mjs';
import { getShopTimezone } from './toko.mjs';

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_LOGIN_WINDOW_MS = 60 * 1000;
const ADMIN_LOGIN_MAX_ATTEMPTS = 5;
const SHOP_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PIN_LOGIN_WINDOW_MS = 60 * 1000;
const PIN_LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCK_STEPS_SEC = [60, 300, 900]; // 1 menit -> 5 menit -> 15 menit
const LOGIN_RL_RECORD_TTL_SEC = 3600; // riwayat eskalasi disimpan 1 jam sejak gagal terakhir

async function checkLoginRateLimit(env, rlKey, now = Date.now()) {
  let rec = await env.ADMIN_KV.get(rlKey, 'json');
  if (rec && rec.lockedUntil && now < rec.lockedUntil) {
    const retryAfterSec = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
    return { blocked: true, rec, retryAfterSec, lockLevel: Number(rec.level) || 1 };
  }
  return { blocked: false, rec };
}

async function recordLoginFailure(env, rlKey, prevRec, maxAttempts, now = Date.now()) {
  const prev = prevRec && typeof prevRec === 'object' ? prevRec : null;
  const prevLevel = Number(prev?.level) || 0;
  const prevCount = Number(prev?.count) || 0;
  if (prevLevel >= 1) {
    const nextLevel = Math.min(LOGIN_LOCK_STEPS_SEC.length, prevLevel + 1);
    const lockSec = LOGIN_LOCK_STEPS_SEC[nextLevel - 1];
    const nextRec = { count: prevCount + 1, level: nextLevel, lockedUntil: now + lockSec * 1000, lastFailAt: now };
    await env.ADMIN_KV.put(rlKey, JSON.stringify(nextRec), { expirationTtl: LOGIN_RL_RECORD_TTL_SEC });
    return { lockedNow: true, retryAfterSec: lockSec, lockLevel: nextLevel, rec: nextRec };
  }
  const nextCount = prevCount + 1;
  if (nextCount >= maxAttempts) {
    const lockSec = LOGIN_LOCK_STEPS_SEC[0];
    const nextRec = { count: nextCount, level: 1, lockedUntil: now + lockSec * 1000, lastFailAt: now };
    await env.ADMIN_KV.put(rlKey, JSON.stringify(nextRec), { expirationTtl: LOGIN_RL_RECORD_TTL_SEC });
    return { lockedNow: false, newlyLocked: true, retryAfterSec: lockSec, lockLevel: 1, rec: nextRec };
  }
  const nextRec = { count: nextCount, level: 0, lockedUntil: 0, lastFailAt: now };
  await env.ADMIN_KV.put(rlKey, JSON.stringify(nextRec), { expirationTtl: LOGIN_RL_RECORD_TTL_SEC });
  return { lockedNow: false, newlyLocked: false, retryAfterSec: 0, lockLevel: 0, rec: nextRec };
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

const PIN_HASH_ITERATIONS = 100000;

async function hashPin(pin) {
  const raw = String(pin || '').trim();
  if (!raw) throw new Error('PIN wajib diisi.');
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(raw), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PIN_HASH_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return 'pbkdf2_sha256$' + PIN_HASH_ITERATIONS + '$' + bytesToHex(salt) + '$' + bytesToHex(new Uint8Array(derived));
}

async function verifyPinHash(pin, storedHash) {
  const raw = String(pin || '').trim();
  const stored = String(storedHash || '').trim();
  if (!raw || !stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 500000) return false;
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!salt || !expected || salt.length !== 16 || expected.length !== 32) return false;
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(raw), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const actual = new Uint8Array(derived);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

function sanitizeStaf(s, opts = {}) {
  if (!s || typeof s !== 'object') return null;
  const copy = { ...s };
  const hasPin = Boolean(copy.pin && String(copy.pin).trim());
  delete copy.pin;
  copy.has_pin = hasPin;
  if (opts && opts.includeKomisi) {
    const rawK = Number(copy.komisi_persen);
    copy.komisi_persen = (Number.isFinite(rawK) && rawK > 0) ? Math.min(100, Math.round(rawK * 100) / 100) : 0;
  } else {
    delete copy.komisi_persen;
  }
  return copy;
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

function revokeShopSockets(env, kode, peran, nama, ctx = null) {
  try {
    const cleanKode = String(kode || '').trim().toUpperCase();
    if (!cleanKode || !env || !env.KEDAI_ROOM) return;
    const roomId = env.KEDAI_ROOM.idFromName(cleanKode);
    const stub = env.KEDAI_ROOM.get(roomId);
    const task = Promise.resolve(
      stub.fetch('https://kedai-room.internal/__internal/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kedai-Internal': '1',
        },
        body: JSON.stringify({
          kode: cleanKode,
          peran: String(peran || '').trim().toLowerCase(),
          nama: String(nama || '').trim(),
        }),
      })
    ).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task);
    }
  } catch (_) {}
}

async function createShopSession(env, payload) {
  if (!env.ADMIN_KV) return '';
  const kode = String(payload.kode_warung || '').trim().toUpperCase();
  if (!kode) return '';
  const tokenBytes = new Uint8Array(32);
  crypto.getRandomValues(tokenBytes);
  const randomHex = Array.from(tokenBytes).map(b => b.toString(16).padStart(2, '0')).join('');
  const token = kode + ':' + randomHex;
  const now = Date.now();
  const sess = {
    kode_warung: kode,
    peran: String(payload.peran || 'bos').trim().toLowerCase(),
    nama: String(payload.nama || '').trim(),
    dapur: String(payload.dapur || '').trim(),
    billing_only: Boolean(payload.billing_only),
    createdAt: now,
    expiresAt: now + SHOP_SESSION_TTL_MS,
  };
  await env.ADMIN_KV.put('shop_sess:' + token, JSON.stringify(sess), {
    expirationTtl: Math.floor(SHOP_SESSION_TTL_MS / 1000),
  });
  return token;
}

async function deleteMatchingShopSessions(env, kodeWarung, peran, nama, ctx = null) {
  if (!env.ADMIN_KV) return;
  const targetKode = String(kodeWarung || '').trim().toUpperCase();
  if (!targetKode) return;
  const targetPeran = String(peran || '').trim().toLowerCase();
  const targetNama = String(nama || '').trim().toLowerCase();
  const prefix = 'shop_sess:' + targetKode + ':';
  let cursor = undefined;
  do {
    const listed = await env.ADMIN_KV.list(cursor ? { prefix, cursor } : { prefix });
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
          revokeShopSockets(env, targetKode, targetPeran, existing.nama || nama, ctx);
        }
      } catch (_) {}
    }
    cursor = (listed && !listed.list_complete && listed.cursor) ? listed.cursor : undefined;
  } while (cursor);
}

async function verifyShopSession(request, env, expectedKode, allowedRoles = ['bos', 'kasir', 'pelayan', 'dapur'], opts = {}) {
  if (!env.ADMIN_KV) {
    console.error('[config] ADMIN_KV belum di-bind di environment server.');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', resolveRequestLang(request)) };
  }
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
  // Sesi bos hasil login saat lisensi kedaluwarsa hanya boleh mengakses endpoint perpanjang/add-on
  if (sess.billing_only === true && !(opts && opts.allowBillingOnly)) {
    return {
      ok: false,
      status: 403,
      expired: true,
      code: 'LICENSE_EXPIRED_BILLING_ONLY',
      error: 'Lisensi warung sudah kedaluwarsa. Sesi ini hanya dapat digunakan untuk perpanjang atau tambah paket.',
    };
  }
  return { ok: true, session: sess, token, kode: sessKode, role, billingOnly: sess.billing_only === true };
}

async function verifyAdminRequest(request, env) {
  const configuredPass = env.ADMIN_PASSWORD || '';
  if (!configuredPass) {
    console.error('[config] ADMIN_PASSWORD belum diset di environment server.');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', resolveRequestLang(request)) };
  }
  if (!env.ADMIN_KV) {
    console.error('[config] ADMIN_KV belum di-bind di environment server.');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', resolveRequestLang(request)) };
  }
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
  if (!configuredPass) {
    console.error('[config] ADMIN_PASSWORD belum diset di server.');
    return json({ ok: false, configured: false, error: getFriendlyErrorMessage('service_unavailable', resolveRequestLang(request)) }, 503);
  }
  if (!env.ADMIN_KV) {
    console.error('[config] ADMIN_KV belum di-bind di server.');
    return json({ ok: false, configured: true, error: getFriendlyErrorMessage('service_unavailable', resolveRequestLang(request)) }, 503);
  }
  const ip = getClientIp(request);
  const rlKey = 'rl:' + ip;
  const now = Date.now();
  const rlCheck = await checkLoginRateLimit(env, rlKey, now);
  if (rlCheck.blocked) {
    return json({
      ok: false, throttled: true, retryAfterSec: rlCheck.retryAfterSec, lockLevel: rlCheck.lockLevel,
      error: 'Terlalu banyak percobaan login. Coba lagi dalam ' + rlCheck.retryAfterSec + ' detik.'
    }, 429, { 'Retry-After': String(rlCheck.retryAfterSec) });
  }
  let body = {};
  try { body = await request.json(); } catch (_) {}
  const password = typeof body?.password === 'string' ? body.password.trim() : '';
  if (!password || !(await safeEqual(password, configuredPass))) {
    const failRes = await recordLoginFailure(env, rlKey, rlCheck.rec, ADMIN_LOGIN_MAX_ATTEMPTS, now);
    if (failRes.lockedNow) {
      return json({
        ok: false, throttled: true, retryAfterSec: failRes.retryAfterSec, lockLevel: failRes.lockLevel,
        error: 'Terlalu banyak percobaan login. Coba lagi dalam ' + failRes.retryAfterSec + ' detik.'
      }, 429, { 'Retry-After': String(failRes.retryAfterSec) });
    }
    return json({ ok: false, configured: true, error: 'Password salah' }, 401);
  }
  await env.ADMIN_KV.delete(rlKey);
  const tokenBytes = new Uint8Array(32);
  crypto.getRandomValues(tokenBytes);
  const token = Array.from(tokenBytes).map(b => b.toString(16).padStart(2, '0')).join('');
  await env.ADMIN_KV.put('sess:' + token, JSON.stringify({ createdAt: now, expiresAt: now + ADMIN_SESSION_TTL_MS }), { expirationTtl: Math.floor(ADMIN_SESSION_TTL_MS / 1000) });
  return json({ ok: true, configured: true, token }, 200, { 'Set-Cookie': createAdminSessionCookie(request, token) });
}

function generateSixDigitOtp() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(arr[0] % 1000000).padStart(6, '0');
}

async function verifyOtpOwnerSession(env, otpSession, ownerEmail, consume = true) {
  if (!otpSession || typeof otpSession !== 'object' || !ownerEmail || !env?.ADMIN_KV) return false;
  const cleanOwner = String(ownerEmail).trim().toLowerCase();
  const otpToken = String(otpSession.otpToken || '').trim();
  if (!otpToken) return false;
  const kvKey = 'otp_verified:' + otpToken;
  const rec = await env.ADMIN_KV.get(kvKey, 'json');
  if (!rec || !rec.expiresAt || rec.expiresAt <= Date.now()) {
    if (rec) await env.ADMIN_KV.delete(kvKey);
    return false;
  }
  const recEmail = String(rec.email || '').trim().toLowerCase();
  if (!recEmail || !(await safeEqual(recEmail, cleanOwner))) {
    return false;
  }
  if (consume) await env.ADMIN_KV.delete(kvKey);
  return true;
}

function getActorFromAuth(auth, fallbackNama = '') {
  const role = String((auth && auth.role) || (auth && auth.isKatalog ? 'katalog' : '') || '').trim().toLowerCase();
  const sessNama = auth && auth.session && auth.session.nama ? String(auth.session.nama).trim() : '';
  const nama = sessNama || String(fallbackNama || '').trim() || (role === 'bos' ? 'BOS' : role === 'katalog' ? 'Katalog' : role.toUpperCase());
  return { oleh_role: role, oleh_nama: nama };
}

async function verifyShopOrKatalog(request, env, body, allowedRoles = ['bos', 'kasir', 'pelayan', 'dapur'], opts = {}) {
  const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
  if (!cleanKode) return { ok: false, status: 400, error: 'kode_warung wajib diisi.' };
  const token = getShopTokenFromRequest(request);
  if (token) {
    return await verifyShopSession(request, env, cleanKode, allowedRoles);
  }
  const reqSource = String(body?.source || '').trim().toLowerCase();
  if (reqSource === 'kiosk') {
    const bodyMeja = body?.meja !== undefined && body?.meja !== null ? String(body.meja).trim() : '';
    const dataMeja = (body?.data && typeof body.data === 'object' && body.data.meja !== undefined && body.data.meja !== null)
      ? String(body.data.meja).trim()
      : '';
    if (bodyMeja && dataMeja && bodyMeja.toLowerCase() !== dataMeja.toLowerCase()) {
      return { ok: false, status: 400, code: 'KIOSK_SLOT_MISMATCH', error: 'Slot kiosk tidak konsisten.' };
    }
    const mejaRaw = dataMeja || bodyMeja;
    const kioskAccess = await checkKioskAccess(env, cleanKode, mejaRaw);
    if (!kioskAccess.ok) {
      return { ok: false, status: kioskAccess.status || 403, code: kioskAccess.code, error: kioskAccess.error };
    }
    return {
      ok: true,
      isKatalog: true,
      isKiosk: true,
      kode: cleanKode,
      role: 'katalog',
      kioskSlot: kioskAccess.slot,
      kioskKuota: kioskAccess.kuota,
      lisensi: kioskAccess.lisensi,
    };
  }
  if (reqSource === 'layar' && opts && opts.allowLayar) {
    const layarAccess = await checkLayarStatusAccess(env, cleanKode);
    if (!layarAccess.ok) {
      return { ok: false, status: layarAccess.status || 403, code: layarAccess.code, error: layarAccess.error };
    }
    return {
      ok: true,
      isKatalog: true,
      isLayar: true,
      kode: cleanKode,
      role: 'layar',
      lisensi: layarAccess.lisensi,
    };
  }
  if (reqSource === 'katalog') {
    let lis = null;
    const useCache = Boolean(opts && opts.cacheLicense);
    const bucket = useCache ? getMemCacheBucket(env) : null;
    const now = useCache ? Date.now() : 0;
    if (bucket) {
      const shared = bucket.lic.get(cleanKode);
      if (shared && shared.expiresAt > now) {
        lis = shared.value;
      } else {
        const authCached = bucket.lic.get('auth:' + cleanKode);
        if (authCached && authCached.expiresAt > now) {
          lis = authCached.value;
        } else if (authCached) {
          bucket.lic.delete('auth:' + cleanKode);
        }
      }
    }
    if (!lis) {
      const rawLis = await findLicenseByKode(env, cleanKode);
      lis = rawLis;
      if (bucket && rawLis) {
        bucket.lic.set('auth:' + cleanKode, { value: sanitizeLicense(rawLis), expiresAt: now + 45000 });
      }
    }
    const tz = await getShopTimezone(env, cleanKode);
    if (!lis || !isLicenseActiveServer(lis, tz) || !isKatalogEnabled(lis)) {
      const msg = isLicenseSetupServer(lis)
        ? 'Cabang belum aktif (masih status setup). Katalog publik belum bisa menerima order.'
        : 'Fitur Katalog belum aktif atau lisensi tidak aktif.';
      return { ok: false, status: 403, error: msg };
    }
    return { ok: true, isKatalog: true, kode: cleanKode, role: 'katalog', lisensi: lis };
  }
  return { ok: false, status: 401, error: 'Unauthorized: sesi login warung diperlukan.' };
}

export {
  ADMIN_SESSION_TTL_MS,
  ADMIN_LOGIN_WINDOW_MS,
  ADMIN_LOGIN_MAX_ATTEMPTS,
  SHOP_SESSION_TTL_MS,
  PIN_LOGIN_WINDOW_MS,
  PIN_LOGIN_MAX_ATTEMPTS,
  LOGIN_LOCK_STEPS_SEC,
  LOGIN_RL_RECORD_TTL_SEC,
  checkLoginRateLimit,
  recordLoginFailure,
  safeEqual,
  PIN_HASH_ITERATIONS,
  hashPin,
  verifyPinHash,
  sanitizeStaf,
  parseCookies,
  getClientIp,
  createAdminSessionCookie,
  getShopTokenFromRequest,
  revokeShopSockets,
  createShopSession,
  deleteMatchingShopSessions,
  verifyShopSession,
  verifyAdminRequest,
  handleAdminLogin,
  generateSixDigitOtp,
  verifyOtpOwnerSession,
  getActorFromAuth,
  verifyShopOrKatalog,
};
