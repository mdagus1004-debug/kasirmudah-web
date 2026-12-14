const crypto = require('crypto');
const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const APPWRITE_ENDPOINT = process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = process.env.APPWRITE_PROJECT || '6b0eb6a000270b14b368';
const APPWRITE_DB_ID = process.env.APPWRITE_DB_ID || '6b0eb769002eaf3037c2';
const ORDERS_TABLE_ID = '6b0eba8800128647bee8';
const LICENSES_TABLE_ID = '6b0f0fee0023562e1174';
const PERPANJANG_TABLE_ID = '6b1bd51a00283d4e9ca0';
const ADDON_TABLE_ID = '6961e3e2000c1c5ba2e9';
const SETTINGS_TABLE_ID = '6b1bd5ff003c6d5a0b83';

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const adminSessions = new Map();

const BLOCKED_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/bun.lockb',
  '/metadata.json',
  '/.env',
  '/.env.example',
]);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function appwriteServerRequest(apiPath, method, body) {
  const apiKey = process.env.APPWRITE_API_KEY || '';
  const headers = {
    'Content-Type': 'application/json',
    'X-Appwrite-Project': APPWRITE_PROJECT,
    'X-Appwrite-Key': apiKey,
  };
  const res = await fetch(APPWRITE_ENDPOINT + apiPath, {
    method: method || 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function qEqual(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'equal', attribute: attr, values: [val] }));
}

function normalizeTimezone(tz) {
  let t = String(tz || '').trim();
  if (t === 'Asia/Singapura') t = 'Asia/Singapore';
  if (!t) return 'Asia/Jakarta';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date());
    return t;
  } catch (_) {
    return 'Asia/Jakarta';
  }
}

function formatYmdInTz(dateObj, tz) {
  const safeTz = normalizeTimezone(tz);
  try {
    return new Date(dateObj).toLocaleDateString('en-CA', { timeZone: safeTz });
  } catch (_) {
    return new Date(dateObj).toISOString().slice(0, 10);
  }
}

function addDaysYmd(baseYmd, days) {
  const d = new Date(baseYmd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function findLicenseByKode(kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return null;
  const url =
    '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows' +
    '?queries[]=' + qEqual('kode_warung', cleanKode) + '&limit=1';
  const res = await appwriteServerRequest(url, 'GET');
  if (!res.ok) {
    const err = new Error((res.data && res.data.message) || 'Gagal baca lisensi');
    err.status = res.status >= 400 ? res.status : 502;
    throw err;
  }
  const rows = res.data.rows || res.data.documents || [];
  return rows[0] || null;
}

async function getShopTimezone(kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return 'Asia/Jakarta';
  try {
    const url =
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + SETTINGS_TABLE_ID + '/rows' +
      '?queries[]=' + qEqual('key', 'tz_' + cleanKode) + '&limit=1';
    const res = await appwriteServerRequest(url, 'GET');
    if (!res.ok) return 'Asia/Jakarta';
    const rows = res.data.rows || res.data.documents || [];
    const row = rows[0];
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      if (parsed && parsed.tz) return normalizeTimezone(parsed.tz);
    }
  } catch (_) {
    // fallback to Asia/Jakarta
  }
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
    try {
      out[k] = decodeURIComponent(v);
    } catch (_) {
      out[k] = v;
    }
  }
  return out;
}

function pruneSessions() {
  const now = Date.now();
  for (const [tok, sess] of adminSessions.entries()) {
    if (!sess || sess.expiresAt <= now) adminSessions.delete(tok);
  }
}

function createAdminSessionCookie(req, token) {
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  const attrs = [
    'km_admin_session=' + encodeURIComponent(token),
    'Path=/',
    'HttpOnly',
    'Max-Age=' + Math.floor(ADMIN_SESSION_TTL_MS / 1000),
    'SameSite=None',
    'Partitioned',
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

function verifyAdminRequest(req) {
  pruneSessions();
  const configuredPass = process.env.ADMIN_PASSWORD || '';
  if (!configuredPass) {
    return { ok: false, status: 503, error: 'ADMIN_PASSWORD belum diset di environment server.' };
  }

  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const headerToken = String(req.headers['x-admin-token'] || '').trim();
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = String(cookies.km_admin_session || '').trim();

  const token = bearer || headerToken || cookieToken;
  if (!token) {
    return { ok: false, status: 401, error: 'Unauthorized: sesi admin diperlukan.' };
  }

  // Origin check when authenticating purely via cookie on mutating requests
  if (!bearer && !headerToken && cookieToken) {
    const origin = String(req.headers.origin || '').trim();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (origin && expectedHost) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== expectedHost) {
          return { ok: false, status: 403, error: 'Origin mismatch' };
        }
      } catch (_) {
        return { ok: false, status: 403, error: 'Invalid origin' };
      }
    }
  }

  const sess = adminSessions.get(token);
  if (!sess || sess.expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return { ok: false, status: 401, error: 'Sesi admin tidak valid atau kedaluwarsa.' };
  }

  return { ok: true, token };
}

function requireAdmin(req, res, next) {
  const auth = verifyAdminRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }
  if (!process.env.APPWRITE_API_KEY) {
    return res.status(503).json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' });
  }
  req.adminToken = auth.token;
  return next();
}

function handleAdminLogin(req, res) {
  const configuredPass = process.env.ADMIN_PASSWORD || '';
  if (!configuredPass) {
    return res.status(503).json({ ok: false, configured: false, error: 'ADMIN_PASSWORD belum diset di server.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!password || !safeEqual(password, configuredPass)) {
    return res.status(401).json({ ok: false, configured: true, error: 'Password salah' });
  }
  pruneSessions();
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { createdAt: Date.now(), expiresAt: Date.now() + ADMIN_SESSION_TTL_MS });
  res.setHeader('Set-Cookie', createAdminSessionCookie(req, token));
  return res.json({ ok: true, configured: true, token });
}

app.use((req, res, next) => {
  if (BLOCKED_FILES.has(req.path) || req.path.startsWith('/tests/')) {
    return res.status(404).send('Not found');
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'warungku',
    features: {
      adminAuth: Boolean(process.env.ADMIN_PASSWORD),
      appwriteProxy: Boolean(process.env.APPWRITE_API_KEY),
      paymentWebhook: Boolean(process.env.PAYMENT_WEBHOOK_SECRET && process.env.APPWRITE_API_KEY),
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/admin/session', handleAdminLogin);
app.post('/api/admin/login', handleAdminLogin);

app.get('/api/admin/session', (req, res) => {
  const auth = verifyAdminRequest(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  return res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const headerToken = String(req.headers['x-admin-token'] || '').trim();
  const cookies = parseCookies(req.headers.cookie);
  const tok = bearer || headerToken || cookies.km_admin_session;
  if (tok) adminSessions.delete(tok);
  res.setHeader('Set-Cookie', 'km_admin_session=; Path=/; HttpOnly; Max-Age=0; SameSite=None; Partitioned');
  res.json({ ok: true });
});

app.post('/api/admin/perpanjang/approve', requireAdmin, async (req, res) => {
  const reqId = String(req.body?.reqId || '').trim();
  const kode = String(req.body?.kode || '').trim().toUpperCase();
  const hari = parseInt(req.body?.hari, 10) || 0;
  if (!reqId || !kode || !hari || hari <= 0 || hari > 3650) {
    return res.status(400).json({ ok: false, error: 'reqId, kode, dan jumlah hari (> 0) wajib valid.' });
  }
  try {
    const lis = await findLicenseByKode(kode);
    if (!lis) {
      return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
    }
    const lisId = lis.rowId || lis.$id || lis.id;
    const tz = await getShopTimezone(kode);
    const todayStr = formatYmdInTz(new Date(), tz);
    const currentExp = String(lis.sampai_tanggal || '').trim();
    const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
    const sampai = addDaysYmd(baseYmd, hari);

    const r1 = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId),
      'PATCH',
      { data: { sampai_tanggal: sampai, aktif: true } }
    );
    if (!r1.ok) {
      return res.status(502).json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' });
    }
    const r2 = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId),
      'PATCH',
      { data: { status: 'disetujui' } }
    );
    if (!r2.ok) {
      return res.status(502).json({ ok: false, partial: true, sampai_tanggal: sampai, error: 'Lisensi diperpanjang, tapi gagal update status request' });
    }
    return res.json({ ok: true, kode, sampai_tanggal: sampai, tz });
  } catch (err) {
    return res.status(err.status || 500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/admin/perpanjang/tolak', requireAdmin, async (req, res) => {
  const reqId = String(req.body?.reqId || '').trim();
  if (!reqId) return res.status(400).json({ ok: false, error: 'reqId wajib diisi' });
  try {
    const r = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId),
      'PATCH',
      { data: { status: 'ditolak' } }
    );
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal tolak' });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/admin/addon/approve', requireAdmin, async (req, res) => {
  const rowId = String(req.body?.rowId || '').trim();
  if (!rowId) return res.status(400).json({ ok: false, error: 'rowId wajib diisi' });
  try {
    const reqRes = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId),
      'GET'
    );
    if (!reqRes.ok || !reqRes.data) {
      return res.status(reqRes.status === 404 ? 404 : 502).json({
        ok: false,
        error: (reqRes.data && reqRes.data.message) || 'Gagal baca data add-on request',
      });
    }
    const reqRow = reqRes.data;
    if (reqRow.status && reqRow.status !== 'menunggu') {
      return res.status(409).json({ ok: false, error: 'Request ini sudah diproses (' + reqRow.status + ').' });
    }
    const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
    const jenis = String(reqRow.jenis_addon || '').trim().toLowerCase();
    const jLama = Number(reqRow.jumlah_lama) || 0;
    const jBaru = Number(reqRow.jumlah_baru);
    const delta = jBaru - jLama;

    if (jenis !== 'katalog' && (!Number.isFinite(delta) || delta <= 0)) {
      return res.status(400).json({ ok: false, error: 'Delta jumlah tidak valid: ' + delta });
    }

    const lis = await findLicenseByKode(kode);
    if (!lis) {
      return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
    }
    const lisId = lis.rowId || lis.$id || lis.id;
    const patchLisensi = {};
    if (jenis === 'meja') { patchLisensi.max_meja = (Number(lis.max_meja) || 0) + delta; }
    else if (jenis === 'pelayan') { patchLisensi.max_pelayan = (Number(lis.max_pelayan) || 0) + delta; }
    else if (jenis === 'kasir') { patchLisensi.max_kasir = (Number(lis.max_kasir) || 0) + delta; }
    else if (jenis === 'dapur') { patchLisensi.max_dapur = (Number(lis.max_dapur) || 0) + delta; }
    else if (jenis === 'katalog') { patchLisensi.katalog = 1; }
    else {
      return res.status(400).json({ ok: false, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon });
    }

    const r1 = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId),
      'PATCH',
      { data: patchLisensi }
    );
    if (!r1.ok) {
      return res.status(502).json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' });
    }
    const r2 = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId),
      'PATCH',
      { data: { status: 'disetujui' } }
    );
    if (!r2.ok) {
      return res.status(502).json({ ok: false, partial: true, patchLisensi, error: 'Lisensi diupdate, tapi gagal update status addon_requests' });
    }
    return res.json({ ok: true, kode, jenis, delta, patchLisensi });
  } catch (err) {
    return res.status(err.status || 500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/admin/addon/tolak', requireAdmin, async (req, res) => {
  const rowId = String(req.body?.rowId || '').trim();
  if (!rowId) return res.status(400).json({ ok: false, error: 'rowId wajib diisi' });
  try {
    const r = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId),
      'PATCH',
      { data: { status: 'ditolak' } }
    );
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal tolak' });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/admin/license/patch', requireAdmin, async (req, res) => {
  const kode = String(req.body?.kode || '').trim().toUpperCase();
  const explicitId = String(req.body?.id || '').trim();
  const tambahHari = parseInt(req.body?.tambah_hari, 10) || 0;
  const rawData = (req.body && typeof req.body.data === 'object' && req.body.data) ? req.body.data : {};

  try {
    let lis = kode ? await findLicenseByKode(kode) : null;
    if (!lis && !explicitId) {
      return res.status(kode ? 404 : 400).json({ ok: false, error: kode ? ('Lisensi tidak ketemu: ' + kode) : 'kode atau id wajib diisi' });
    }
    const lisId = lis ? (lis.rowId || lis.$id || lis.id) : explicitId;

    const cleanData = {};
    const numFields = ['max_dapur', 'max_pelayan', 'max_kasir', 'max_meja', 'max_staf_dapur', 'max_menu', 'katalog'];
    if (typeof rawData.aktif === 'boolean') cleanData.aktif = rawData.aktif;
    if (typeof rawData.sampai_tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawData.sampai_tanggal.trim())) {
      cleanData.sampai_tanggal = rawData.sampai_tanggal.trim();
    }
    if (typeof rawData.nama_warung === 'string' && rawData.nama_warung.trim()) {
      cleanData.nama_warung = rawData.nama_warung.trim().slice(0, 80);
    }
    for (const f of numFields) {
      if (rawData[f] !== undefined && Number.isFinite(Number(rawData[f])) && Number(rawData[f]) >= 0) {
        cleanData[f] = Math.floor(Number(rawData[f]));
      }
    }

    if (tambahHari > 0 && tambahHari <= 3650) {
      const targetKode = kode || (lis && lis.kode_warung) || '';
      const tz = await getShopTimezone(targetKode);
      const todayStr = formatYmdInTz(new Date(), tz);
      const currentExp = String((lis && lis.sampai_tanggal) || '').trim();
      const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
      cleanData.sampai_tanggal = addDaysYmd(baseYmd, tambahHari);
      cleanData.aktif = true;
    }

    if (!Object.keys(cleanData).length) {
      return res.status(400).json({ ok: false, error: 'Tidak ada field valid untuk diupdate.' });
    }

    const r = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId),
      'PATCH',
      { data: cleanData }
    );
    if (!r.ok) {
      return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal update lisensi' });
    }
    return res.json({ ok: true, data: cleanData });
  } catch (err) {
    return res.status(err.status || 500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/admin/license/create', requireAdmin, async (req, res) => {
  const kode = String(req.body?.kode_warung || '').trim().toUpperCase();
  const tgl = String(req.body?.sampai_tanggal || '').trim();
  const aktif = req.body?.aktif === undefined ? true : Boolean(req.body.aktif);
  if (!kode || !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) {
    return res.status(400).json({ ok: false, error: 'kode_warung dan sampai_tanggal (YYYY-MM-DD) wajib valid.' });
  }
  try {
    const r = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows',
      'POST',
      { rowId: 'unique()', data: { kode_warung: kode, sampai_tanggal: tgl, aktif } }
    );
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal buat lisensi' });
    return res.json({ ok: true, row: r.data });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/admin/license/delete', requireAdmin, async (req, res) => {
  const explicitId = String(req.body?.id || '').trim();
  const kode = String(req.body?.kode || '').trim().toUpperCase();
  try {
    let targetId = explicitId;
    if (!targetId && kode) {
      const lis = await findLicenseByKode(kode);
      if (!lis) return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
      targetId = lis.rowId || lis.$id || lis.id;
    }
    if (!targetId) return res.status(400).json({ ok: false, error: 'id atau kode wajib diisi' });
    const r = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(targetId),
      'DELETE'
    );
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal hapus lisensi' });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(err.status || 500).json({ ok: false, error: err.message || 'Server error' });
  }
});

async function verifyAppwriteOtpOwner(otpSession, ownerEmail) {
  if (!otpSession || typeof otpSession !== 'object' || !ownerEmail) return false;
  const cleanOwner = String(ownerEmail).trim().toLowerCase();

  // Path 1: Verify session secret / fallback cookie directly against Appwrite /account
  const sessionSecret = String(otpSession.secret || '').trim();
  const fallbackCookies = String(otpSession.fallbackCookies || '').trim();
  if (sessionSecret || fallbackCookies) {
    const headers = { 'X-Appwrite-Project': APPWRITE_PROJECT };
    if (sessionSecret) headers['X-Appwrite-Session'] = sessionSecret;
    if (fallbackCookies) headers['X-Fallback-Cookies'] = fallbackCookies;
    const accRes = await fetch(APPWRITE_ENDPOINT + '/account', { method: 'GET', headers });
    if (accRes.ok) {
      const acc = await accRes.json().catch(() => ({}));
      const accEmail = String(acc.email || '').trim().toLowerCase();
      if (accEmail && safeEqual(accEmail, cleanOwner)) return true;
      return false;
    }
  }

  // Path 2: Verify userId + sessionId via Appwrite Admin API (APPWRITE_API_KEY)
  const userId = String(otpSession.userId || '').trim();
  const sessionId = String(otpSession.sessionId || '').trim();
  if (userId && sessionId) {
    const userRes = await appwriteServerRequest('/users/' + encodeURIComponent(userId), 'GET');
    if (!userRes.ok || !userRes.data) return false;
    const userEmail = String(userRes.data.email || '').trim().toLowerCase();
    if (!userEmail || !safeEqual(userEmail, cleanOwner)) return false;

    const sessRes = await appwriteServerRequest('/users/' + encodeURIComponent(userId) + '/sessions', 'GET');
    if (!sessRes.ok || !sessRes.data) return false;
    const list = sessRes.data.sessions || [];
    return list.some((s) => String(s.$id || s.id || '') === sessionId);
  }

  return false;
}

app.post('/api/pin/update', async (req, res) => {
  if (!process.env.APPWRITE_API_KEY) {
    return res.status(503).json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' });
  }
  const kode = String(req.body?.kode || '').trim().toUpperCase();
  const pinBaru = String(req.body?.pinBaru || '').trim();
  if (!kode || !/^\d{4}$/.test(pinBaru)) {
    return res.status(400).json({ ok: false, error: 'Kode warung dan PIN 4 angka wajib valid.' });
  }
  try {
    const lis = await findLicenseByKode(kode);
    if (!lis) {
      return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
    }
    const lisId = lis.rowId || lis.$id || lis.id;
    const existingPin = String(lis.pin_bos || '').trim();
    const ownerEmail = String(lis.email_pembeli || '').trim().toLowerCase();
    const otpSession = req.body?.otpSession;
    const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';

    let authorized = false;
    if (otpSession) {
      authorized = await verifyAppwriteOtpOwner(otpSession, ownerEmail);
      if (!authorized) {
        return res.status(403).json({ ok: false, error: 'Sesi OTP tidak valid atau email bukan pemilik warung ini.' });
      }
    } else if (!existingPin) {
      authorized = true;
    } else if (currentPin && safeEqual(currentPin, existingPin)) {
      authorized = true;
    }

    if (!authorized) {
      return res.status(401).json({ ok: false, error: 'Otorisasi diperlukan: verifikasi OTP email pemilik.' });
    }

    const upd = await appwriteServerRequest(
      '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId),
      'PATCH',
      { data: { pin_bos: pinBaru } }
    );
    if (!upd.ok) {
      return res.status(502).json({ ok: false, error: (upd.data && upd.data.message) || 'Gagal update PIN' });
    }
    return res.json({ ok: true, kode });
  } catch (err) {
    return res.status(err.status || 500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.post('/api/webhook/payment', async (req, res) => {
  const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || '';
  const apiKey = process.env.APPWRITE_API_KEY || '';
  if (!webhookSecret || !apiKey) {
    return res.status(503).json({
      ok: false,
      error: 'PAYMENT_WEBHOOK_SECRET dan APPWRITE_API_KEY belum diset di environment server.',
    });
  }

  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const providedSecret = String(
    req.headers['x-webhook-secret'] ||
    req.headers['x-callback-token'] ||
    bearer ||
    ''
  ).trim();

  if (!providedSecret || !safeEqual(providedSecret, webhookSecret)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized webhook signature' });
  }

  const body = req.body || {};
  const rawStatus = String(
    body.status_pembayaran || body.transaction_status || body.status || ''
  ).toLowerCase();
  const isPaid = ['paid', 'settlement', 'capture', 'success', 'lunas'].includes(rawStatus);

  if (!isPaid) {
    return res.json({ ok: true, ignored: true, reason: 'Status belum lunas: ' + (rawStatus || 'unknown') });
  }

  try {
    let targetRows = [];
    if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
      targetRows = body.orderIds.map((id) => ({ $id: String(id).trim() })).filter((x) => x.$id);
    } else if (body.kode_warung && body.meja) {
      const kode = String(body.kode_warung).trim().toUpperCase();
      const meja = String(body.meja).trim();
      const queryUrl =
        '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ORDERS_TABLE_ID + '/rows' +
        '?queries[]=' + qEqual('kedai', kode) +
        '&queries[]=' + qEqual('meja', meja) +
        '&queries[]=' + qEqual('status', 'tunggu') +
        '&limit=100';
      const listRes = await appwriteServerRequest(queryUrl, 'GET');
      if (!listRes.ok) {
        return res.status(502).json({ ok: false, error: 'Gagal baca orders Appwrite', detail: listRes.data });
      }
      targetRows = listRes.data.rows || [];
    } else {
      return res.status(400).json({ ok: false, error: 'Kirim orderIds[] atau kode_warung + meja' });
    }

    const promotedIds = [];
    const paymentRef = String(body.payment_ref || body.order_id || body.external_id || 'GATEWAY').slice(0, 40);

    for (const row of targetRows) {
      const rowId = row.rowId || row.$id || row.id;
      if (!rowId) continue;

      let nextItems = row.items;
      if (typeof row.items === 'string' && row.items.trim().startsWith('{')) {
        try {
          const meta = JSON.parse(row.items);
          meta.pay = 'LUNAS:' + paymentRef;
          nextItems = JSON.stringify(meta);
        } catch (_) {
          // keep original items string
        }
      }

      const patchData = { status: 'baru', bayar: 'QRIS' };
      if (typeof nextItems === 'string' && nextItems.length <= 255) {
        patchData.items = nextItems;
      }

      const upd = await appwriteServerRequest(
        '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ORDERS_TABLE_ID + '/rows/' + encodeURIComponent(rowId),
        'PATCH',
        { data: patchData }
      );
      if (upd.ok) {
        promotedIds.push(rowId);
      }
    }

    return res.json({
      ok: true,
      promotedCount: promotedIds.length,
      orderIds: promotedIds,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.use(express.static(__dirname, { dotfiles: 'ignore' }));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`WarungKu server running on http://${HOST}:${PORT}`);
  });
}

module.exports = { app, adminSessions, findLicenseByKode, getShopTimezone, normalizeTimezone, formatYmdInTz, addDaysYmd };
