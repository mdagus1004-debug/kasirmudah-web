const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');

const DEFAULT_APPWRITE_ENDPOINT = 'https://sgp.cloud.appwrite.io/v1';
const DEFAULT_APPWRITE_PROJECT = '6b0eb6a000270b14b368';
const DEFAULT_APPWRITE_DB_ID = '6b0eb769002eaf3037c2';

const ORDERS_TABLE_ID = '6b0eba8800128647bee8';
const LICENSES_TABLE_ID = '6b0f0fee0023562e1174';
const PERPANJANG_TABLE_ID = '6b1bd51a00283d4e9ca0';
const ADDON_TABLE_ID = '6961e3e2000c1c5ba2e9';
const SETTINGS_TABLE_ID = '6b1bd5ff003c6d5a0b83';
const DAPURS_TABLE_ID = '6b0eb7cf002bd1fdbf55';
const MENUS_TABLE_ID = '6b0eb96e001b653b9591';
const MEJAS_TABLE_ID = '6b0eba170013a89a10bc';
const STAFS_TABLE_ID = '6b0eba480019619d83cb';
const LOGS_TABLE_ID = '6b0f00a90020ec804e49';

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

const DEFAULT_BACKUP_DIR = path.join(__dirname, 'private_backups');
const BACKUP_RETENTION_DAYS = 7;

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_LOGIN_WINDOW_MS = 60 * 1000;
const ADMIN_LOGIN_MAX_ATTEMPTS = 5;

const adminSessions = new Map();
const adminLoginAttempts = new Map();

let lastBackupState = {
  ok: false,
  status: 'never',
  lastBackupAt: null,
  filename: null,
  filePath: null,
  counts: {},
  totalRows: 0,
  retentionDays: BACKUP_RETENTION_DAYS,
  error: null,
};

function getEnvConfig() {
  return {
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
    APPWRITE_API_KEY: process.env.APPWRITE_API_KEY || '',
    APPWRITE_ENDPOINT: (process.env.APPWRITE_ENDPOINT || DEFAULT_APPWRITE_ENDPOINT).replace(/\/+$/, ''),
    APPWRITE_PROJECT: process.env.APPWRITE_PROJECT || DEFAULT_APPWRITE_PROJECT,
    APPWRITE_DB_ID: process.env.APPWRITE_DB_ID || DEFAULT_APPWRITE_DB_ID,
    PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET || '',
  };
}

function resetAdminLoginRateLimit() {
  adminLoginAttempts.clear();
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function qEqual(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'equal', attribute: attr, values: [val] }));
}

function qStartsWith(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'startsWith', attribute: attr, values: [val] }));
}

async function appwriteServerRequest(apiPath, method = 'GET', body = undefined) {
  const env = getEnvConfig();
  const res = await fetch(env.APPWRITE_ENDPOINT + apiPath, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Appwrite-Project': env.APPWRITE_PROJECT,
      'X-Appwrite-Key': env.APPWRITE_API_KEY,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function fetchAllTableRows(tableId, extraQueries = [], dbId = undefined) {
  const env = getEnvConfig();
  const targetDb = dbId || env.APPWRITE_DB_ID;
  const all = [];
  let offset = 0;
  const limit = 100;
  while (true) {
    const parts = [];
    for (const q of extraQueries) parts.push('queries[]=' + q);
    parts.push('limit=' + limit);
    parts.push('offset=' + offset);
    const url = '/tablesdb/' + encodeURIComponent(targetDb) + '/tables/' + encodeURIComponent(tableId) + '/rows?' + parts.join('&');
    const res = await appwriteServerRequest(url, 'GET');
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
  const env = getEnvConfig();
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return null;
  const url = '/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows' +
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
  const env = getEnvConfig();
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return 'Asia/Jakarta';
  try {
    const url = '/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + SETTINGS_TABLE_ID + '/rows' +
      '?queries[]=' + qEqual('key', 'tz_' + cleanKode) + '&limit=1';
    const res = await appwriteServerRequest(url, 'GET');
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

function pruneSessions() {
  const now = Date.now();
  for (const [tok, sess] of adminSessions.entries()) {
    if (!sess || sess.expiresAt <= now) adminSessions.delete(tok);
  }
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function createAdminSessionCookie(req, token) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').toLowerCase();
  const isHttps = proto.includes('https');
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
  const env = getEnvConfig();
  if (!env.ADMIN_PASSWORD) {
    return { ok: false, status: 503, error: 'ADMIN_PASSWORD belum diset di environment server.' };
  }
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  const headerToken = String(req.headers['x-admin-token'] || '').trim();
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = String(cookies.km_admin_session || '').trim();
  const token = bearer || headerToken || cookieToken;
  if (!token) {
    return { ok: false, status: 401, error: 'Unauthorized: sesi admin diperlukan.' };
  }
  if (!bearer && !headerToken && cookieToken) {
    const origin = String(req.headers.origin || '').trim();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (origin && expectedHost) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== expectedHost) return { ok: false, status: 403, error: 'Origin mismatch' };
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

function pruneOldBackups(backupDir = DEFAULT_BACKUP_DIR, retentionDays = BACKUP_RETENTION_DAYS) {
  if (!fs.existsSync(backupDir)) return 0;
  const maxAgeMs = Math.max(1, Number(retentionDays) || BACKUP_RETENTION_DAYS) * 86400000;
  const cutoff = Date.now() - maxAgeMs;
  let removed = 0;
  const entries = fs.readdirSync(backupDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.startsWith('backup-') || !entry.name.endsWith('.json')) continue;
    const fullPath = path.join(backupDir, entry.name);
    try {
      const st = fs.statSync(fullPath);
      if (st.mtimeMs < cutoff) {
        fs.unlinkSync(fullPath);
        removed++;
      }
    } catch (_) {}
  }
  return removed;
}

async function runBackup(opts = {}) {
  const env = getEnvConfig();
  const backupDir = opts.backupDir || DEFAULT_BACKUP_DIR;
  if (!env.APPWRITE_API_KEY) {
    lastBackupState = {
      ...lastBackupState,
      ok: false,
      status: 'skipped_no_api_key',
      error: 'APPWRITE_API_KEY belum diset',
    };
    return lastBackupState;
  }
  try {
    const tablesData = {};
    const counts = {};
    let totalRows = 0;
    for (const [name, tableId] of Object.entries(BACKUP_TABLES)) {
      const rows = await fetchAllTableRows(tableId);
      tablesData[name] = rows;
      counts[name] = rows.length;
      totalRows += rows.length;
    }
    const nowIso = new Date().toISOString();
    const filename = 'backup-' + nowIso.replace(/[:.]/g, '-') + '.json';
    fs.mkdirSync(backupDir, { recursive: true });
    const filePath = path.join(backupDir, filename);
    const payload = {
      schemaVersion: 1,
      createdAt: nowIso,
      dbId: env.APPWRITE_DB_ID,
      tableIds: BACKUP_TABLES,
      counts,
      totalRows,
      tables: tablesData,
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    pruneOldBackups(backupDir, BACKUP_RETENTION_DAYS);

    lastBackupState = {
      ok: true,
      status: 'ready',
      lastBackupAt: nowIso,
      filename,
      filePath,
      counts,
      totalRows,
      retentionDays: BACKUP_RETENTION_DAYS,
      error: null,
    };
    return lastBackupState;
  } catch (err) {
    lastBackupState = {
      ...lastBackupState,
      ok: false,
      status: 'error',
      error: err.message || 'Backup gagal',
    };
    return lastBackupState;
  }
}

function stripSystemFields(row) {
  const clean = {};
  if (!row || typeof row !== 'object') return clean;
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith('$') || k === 'rowId' || k === 'id') continue;
    clean[k] = v;
  }
  return clean;
}

async function restoreFromBackupFile(filePath, opts = {}) {
  const env = getEnvConfig();
  if (!env.APPWRITE_API_KEY) {
    throw new Error('APPWRITE_API_KEY belum diset di environment server.');
  }
  const targetDbId = String(opts.targetDbId || '').trim();
  if (!targetDbId) {
    throw new Error('targetDbId wajib diisi (database staging) agar tidak menimpa produksi.');
  }
  const allowedBaseDir = path.resolve(opts.allowedBaseDir || DEFAULT_BACKUP_DIR);
  const resolvedFile = path.resolve(filePath);
  if (!resolvedFile.startsWith(allowedBaseDir + path.sep) && resolvedFile !== allowedBaseDir) {
    throw new Error('Path file backup di luar direktori yang diizinkan.');
  }
  const raw = fs.readFileSync(resolvedFile, 'utf8');
  const parsed = JSON.parse(raw);
  const tables = (parsed && parsed.tables && typeof parsed.tables === 'object') ? parsed.tables : {};
  const counts = {};
  let totalRestored = 0;

  for (const [name, tableId] of Object.entries(BACKUP_TABLES)) {
    const rows = Array.isArray(tables[name]) ? tables[name] : [];
    let restoredCount = 0;
    for (const row of rows) {
      const rowId = String(row.$id || row.rowId || row.id || 'unique()');
      const data = stripSystemFields(row);
      const url = '/tablesdb/' + encodeURIComponent(targetDbId) + '/tables/' + encodeURIComponent(tableId) + '/rows';
      const res = await appwriteServerRequest(url, 'POST', { rowId, data });
      if (!res.ok) {
        throw new Error((res.data && res.data.message) || ('Gagal restore tabel ' + name));
      }
      restoredCount++;
      totalRestored++;
    }
    counts[name] = restoredCount;
  }

  return { ok: true, targetDbId, counts, totalRestored };
}

async function verifyAppwriteOtpOwner(otpSession, ownerEmail) {
  const env = getEnvConfig();
  if (!otpSession || typeof otpSession !== 'object' || !ownerEmail) return false;
  const cleanOwner = String(ownerEmail).trim().toLowerCase();
  const sessionSecret = String(otpSession.secret || '').trim();
  const fallbackCookies = String(otpSession.fallbackCookies || '').trim();
  if (sessionSecret || fallbackCookies) {
    const headers = { 'X-Appwrite-Project': env.APPWRITE_PROJECT };
    if (sessionSecret) headers['X-Appwrite-Session'] = sessionSecret;
    if (fallbackCookies) headers['X-Fallback-Cookies'] = fallbackCookies;
    const accRes = await fetch(env.APPWRITE_ENDPOINT + '/account', { method: 'GET', headers });
    if (accRes.ok) {
      const acc = await accRes.json().catch(() => ({}));
      const accEmail = String(acc.email || '').trim().toLowerCase();
      if (accEmail && safeEqual(accEmail, cleanOwner)) return true;
      return false;
    }
  }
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

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Block private backup directory & sensitive server/env files from HTTP access
app.use('/private_backups', (req, res) => {
  res.status(404).json({ ok: false, error: 'Not found' });
});
app.use((req, res, next) => {
  const p = req.path.toLowerCase();
  if (p === '/server.js' || p === '/worker.js' || p === '/worker.mjs' || p === '/package.json' || p === '/package-lock.json' || p === '/wrangler.toml' || p.startsWith('/.env') || p.startsWith('/.git') || p.startsWith('/tests/')) {
    return res.status(404).json({ ok: false, error: 'Not found' });
  }
  next();
});

// Admin auth middleware
app.use('/api/admin', (req, res, next) => {
  const fullPath = '/api/admin' + (req.path === '/' ? '' : req.path);
  if (fullPath === '/api/admin/session' || fullPath === '/api/admin/login' || fullPath === '/api/admin/logout') {
    return next();
  }
  const auth = verifyAdminRequest(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const env = getEnvConfig();
  if (!env.APPWRITE_API_KEY) {
    return res.status(503).json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' });
  }
  req.adminToken = auth.token;
  next();
});

// HEALTH
app.get('/api/health', (req, res) => {
  const env = getEnvConfig();
  res.json({
    ok: true,
    service: 'warungku',
    version: 'node-express',
    features: {
      adminAuth: Boolean(env.ADMIN_PASSWORD),
      appwriteProxy: Boolean(env.APPWRITE_API_KEY),
      paymentWebhook: Boolean(env.PAYMENT_WEBHOOK_SECRET && env.APPWRITE_API_KEY),
      scheduledBackup: Boolean(env.APPWRITE_API_KEY),
    },
    backup: {
      ok: Boolean(lastBackupState.ok),
      status: lastBackupState.status || 'never',
      lastBackupAt: lastBackupState.lastBackupAt || null,
      counts: lastBackupState.counts || {},
      totalRows: Number(lastBackupState.totalRows) || 0,
      retentionDays: BACKUP_RETENTION_DAYS,
    },
    queue: {
      adminSessions: adminSessions.size,
      offlineQueueScope: 'client-localStorage',
    },
    timestamp: new Date().toISOString(),
  });
});

// ADMIN LOGIN / SESSION / LOGOUT
function handleAdminLogin(req, res) {
  const env = getEnvConfig();
  if (!env.ADMIN_PASSWORD) {
    return res.status(503).json({ ok: false, configured: false, error: 'ADMIN_PASSWORD belum diset di server.' });
  }
  const ip = getClientIp(req);
  const now = Date.now();
  let rec = adminLoginAttempts.get(ip);
  if (rec && now >= rec.resetAt) {
    adminLoginAttempts.delete(ip);
    rec = null;
  }
  if (rec && rec.count >= ADMIN_LOGIN_MAX_ATTEMPTS) {
    const retryAfterSec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      ok: false,
      throttled: true,
      retryAfterSec,
      error: 'Terlalu banyak percobaan login. Coba lagi dalam ' + retryAfterSec + ' detik.',
    });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!password || !safeEqual(password, env.ADMIN_PASSWORD)) {
    const nextRec = rec ? { count: rec.count + 1, resetAt: rec.resetAt } : { count: 1, resetAt: now + ADMIN_LOGIN_WINDOW_MS };
    adminLoginAttempts.set(ip, nextRec);
    return res.status(401).json({ ok: false, configured: true, error: 'Password salah' });
  }
  adminLoginAttempts.delete(ip);
  pruneSessions();
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { createdAt: now, expiresAt: now + ADMIN_SESSION_TTL_MS });
  res.setHeader('Set-Cookie', createAdminSessionCookie(req, token));
  return res.json({ ok: true, configured: true, token });
}

app.post('/api/admin/session', handleAdminLogin);
app.post('/api/admin/login', handleAdminLogin);

app.get('/api/admin/session', (req, res) => {
  const auth = verifyAdminRequest(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  return res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  const headerToken = String(req.headers['x-admin-token'] || '').trim();
  const cookies = parseCookies(req.headers.cookie);
  const tok = bearer || headerToken || cookies.km_admin_session;
  if (tok) adminSessions.delete(tok);
  res.setHeader('Set-Cookie', 'km_admin_session=; Path=/; HttpOnly; Max-Age=0; SameSite=None; Partitioned');
  return res.json({ ok: true });
});

// BACKUP
app.post('/api/admin/backup/run', async (req, res) => {
  const result = await runBackup();
  res.status(result.ok ? 200 : 502).json({
    ok: Boolean(result.ok),
    status: result.status,
    lastBackupAt: result.lastBackupAt,
    filename: result.filename,
    counts: result.counts,
    totalRows: result.totalRows,
    retentionDays: result.retentionDays,
    error: result.error || null,
  });
});

// MULTI WARUNG OMSET (READ-ONLY)
app.get('/api/admin/multi-warung/omset', async (req, res, next) => {
  try {
    const reqBulan = String(req.query.bulan || '').trim();
    const bulanIni = /^\d{4}-\d{2}$/.test(reqBulan) ? reqBulan : formatYmdInTz(new Date(), 'Asia/Jakarta').slice(0, 7);
    let y = parseInt(bulanIni.slice(0, 4), 10);
    let m = parseInt(bulanIni.slice(5, 7), 10) - 1;
    if (m <= 0) {
      m = 12;
      y -= 1;
    }
    const bulanLalu = String(y) + '-' + String(m).padStart(2, '0');
    const [licenses, settingRows] = await Promise.all([
      fetchAllTableRows(LICENSES_TABLE_ID),
      fetchAllTableRows(SETTINGS_TABLE_ID, [qStartsWith('key', 'rekap_bulanan_')]),
    ]);
    const rekapByKode = {};
    for (const s of settingRows) {
      const k = String(s.key || '').trim();
      if (!k.startsWith('rekap_bulanan_')) continue;
      const kode = k.slice('rekap_bulanan_'.length).trim().toUpperCase();
      if (!kode) continue;
      try {
        const parsed = s.value ? JSON.parse(String(s.value)) : {};
        if (parsed && typeof parsed === 'object') rekapByKode[kode] = parsed;
      } catch (_) {}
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
          if (/^\d{4}-\d{2}$/.test(ym) && r && typeof r === 'object') {
            totalArsipOmset = Math.round((totalArsipOmset + (Number(r.omset) || 0)) * 100) / 100;
          }
        }
      }
      const exp = String((licObj && licObj.sampai_tanggal) || '').trim();
      const aktifFlag = licObj ? Boolean(licObj.aktif) && (!exp || exp >= todayJkt) : false;
      warungs.push({
        kode_warung: cleanKode,
        nama_warung: String((licObj && licObj.nama_warung) || ''),
        aktif: aktifFlag,
        sampai_tanggal: exp,
        omsetBulanIni,
        omsetBulanLalu,
        totalArsipOmset,
        orderBulanIni: Number(curData && curData.order) || 0,
        hasRekap: Boolean(rekap),
      });
    };
    for (const lic of licenses) pushWarung(lic.kode_warung, lic);
    for (const kode of Object.keys(rekapByKode)) {
      if (!seenKodes.has(kode)) pushWarung(kode, null);
    }
    warungs.sort((a, b) => (b.omsetBulanIni - a.omsetBulanIni) || a.kode_warung.localeCompare(b.kode_warung));
    const totalGabunganBulanIni = Math.round(warungs.reduce((a, w) => a + w.omsetBulanIni, 0) * 100) / 100;
    const totalGabunganBulanLalu = Math.round(warungs.reduce((a, w) => a + w.omsetBulanLalu, 0) * 100) / 100;
    const totalGabunganSemuaArsip = Math.round(warungs.reduce((a, w) => a + w.totalArsipOmset, 0) * 100) / 100;
    res.json({
      ok: true,
      readOnly: true,
      bulanIni,
      bulanLalu,
      totalGabunganBulanIni,
      totalGabunganBulanLalu,
      totalGabunganSemuaArsip,
      jumlahWarung: warungs.length,
      warungs,
    });
  } catch (err) {
    next(err);
  }
});

// PERPANJANG APPROVE / TOLAK
app.post('/api/admin/perpanjang/approve', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const reqId = String(req.body?.reqId || '').trim();
    const kode = String(req.body?.kode || '').trim().toUpperCase();
    const hari = parseInt(req.body?.hari, 10) || 0;
    if (!reqId || !kode || !hari || hari <= 0 || hari > 3650) {
      return res.status(400).json({ ok: false, error: 'reqId, kode, dan jumlah hari (> 0) wajib valid.' });
    }
    const lis = await findLicenseByKode(kode);
    if (!lis) return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
    const lisId = lis.rowId || lis.$id || lis.id;
    const tz = await getShopTimezone(kode);
    const todayStr = formatYmdInTz(new Date(), tz);
    const currentExp = String(lis.sampai_tanggal || '').trim();
    const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
    const sampai = addDaysYmd(baseYmd, hari);
    const r1 = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', {
      data: { sampai_tanggal: sampai, aktif: true },
    });
    if (!r1.ok) return res.status(502).json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' });
    const r2 = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId), 'PATCH', {
      data: { status: 'disetujui' },
    });
    if (!r2.ok) {
      return res.status(502).json({ ok: false, partial: true, sampai_tanggal: sampai, error: 'Lisensi diperpanjang, tapi gagal update status request' });
    }
    return res.json({ ok: true, kode, sampai_tanggal: sampai, tz });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/perpanjang/tolak', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const reqId = String(req.body?.reqId || '').trim();
    if (!reqId) return res.status(400).json({ ok: false, error: 'reqId wajib diisi' });
    const r = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + PERPANJANG_TABLE_ID + '/rows/' + encodeURIComponent(reqId), 'PATCH', {
      data: { status: 'ditolak' },
    });
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal tolak' });
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ADDON APPROVE / TOLAK
app.post('/api/admin/addon/approve', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const rowId = String(req.body?.rowId || '').trim();
    if (!rowId) return res.status(400).json({ ok: false, error: 'rowId wajib diisi' });
    const reqRes = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'GET');
    if (!reqRes.ok || !reqRes.data) {
      return res.status(reqRes.status === 404 ? 404 : 502).json({ ok: false, error: (reqRes.data && reqRes.data.message) || 'Gagal baca data add-on request' });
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
    if (!lis) return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
    const lisId = lis.rowId || lis.$id || lis.id;
    const patchLisensi = {};
    if (jenis === 'meja') patchLisensi.max_meja = (Number(lis.max_meja) || 0) + delta;
    else if (jenis === 'pelayan') patchLisensi.max_pelayan = (Number(lis.max_pelayan) || 0) + delta;
    else if (jenis === 'kasir') patchLisensi.max_kasir = (Number(lis.max_kasir) || 0) + delta;
    else if (jenis === 'dapur') patchLisensi.max_dapur = (Number(lis.max_dapur) || 0) + delta;
    else if (jenis === 'katalog') patchLisensi.katalog = 1;
    else return res.status(400).json({ ok: false, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon });

    const r1 = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', {
      data: patchLisensi,
    });
    if (!r1.ok) return res.status(502).json({ ok: false, error: (r1.data && r1.data.message) || 'Gagal update lisensi' });
    const r2 = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'PATCH', {
      data: { status: 'disetujui' },
    });
    if (!r2.ok) {
      return res.status(502).json({ ok: false, partial: true, patchLisensi, error: 'Lisensi diupdate, tapi gagal update status addon_requests' });
    }
    return res.json({ ok: true, kode, jenis, delta, patchLisensi });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/addon/tolak', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const rowId = String(req.body?.rowId || '').trim();
    if (!rowId) return res.status(400).json({ ok: false, error: 'rowId wajib diisi' });
    const r = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + ADDON_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'PATCH', {
      data: { status: 'ditolak' },
    });
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal tolak' });
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// LICENSE PATCH / CREATE / DELETE
app.post('/api/admin/license/patch', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const kode = String(req.body?.kode || '').trim().toUpperCase();
    const explicitId = String(req.body?.id || '').trim();
    const tambahHari = parseInt(req.body?.tambah_hari, 10) || 0;
    const rawData = (req.body && typeof req.body.data === 'object' && req.body.data) ? req.body.data : {};
    const lis = kode ? await findLicenseByKode(kode) : null;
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
    const r = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', {
      data: cleanData,
    });
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal update lisensi' });
    return res.json({ ok: true, data: cleanData });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/license/create', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const kode = String(req.body?.kode_warung || '').trim().toUpperCase();
    const tgl = String(req.body?.sampai_tanggal || '').trim();
    const aktif = req.body?.aktif === undefined ? true : Boolean(req.body.aktif);
    if (!kode || !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) {
      return res.status(400).json({ ok: false, error: 'kode_warung dan sampai_tanggal (YYYY-MM-DD) wajib valid.' });
    }
    const r = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows', 'POST', {
      rowId: 'unique()',
      data: { kode_warung: kode, sampai_tanggal: tgl, aktif },
    });
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal buat lisensi' });
    return res.json({ ok: true, row: r.data });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/license/delete', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    const explicitId = String(req.body?.id || '').trim();
    const kode = String(req.body?.kode || '').trim().toUpperCase();
    let targetId = explicitId;
    if (!targetId && kode) {
      const lis = await findLicenseByKode(kode);
      if (!lis) return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
      targetId = lis.rowId || lis.$id || lis.id;
    }
    if (!targetId) return res.status(400).json({ ok: false, error: 'id atau kode wajib diisi' });
    const r = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(targetId), 'DELETE');
    if (!r.ok) return res.status(502).json({ ok: false, error: (r.data && r.data.message) || 'Gagal hapus lisensi' });
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// PIN UPDATE
app.post('/api/pin/update', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    if (!env.APPWRITE_API_KEY) {
      return res.status(503).json({ ok: false, error: 'APPWRITE_API_KEY belum diset di environment server.' });
    }
    const kode = String(req.body?.kode || '').trim().toUpperCase();
    const pinBaru = String(req.body?.pinBaru || '').trim();
    if (!kode || !/^\d{4}$/.test(pinBaru)) {
      return res.status(400).json({ ok: false, error: 'Kode warung dan PIN 4 angka wajib valid.' });
    }
    const lis = await findLicenseByKode(kode);
    if (!lis) return res.status(404).json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode });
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
    const upd = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + LICENSES_TABLE_ID + '/rows/' + encodeURIComponent(lisId), 'PATCH', {
      data: { pin_bos: pinBaru },
    });
    if (!upd.ok) return res.status(502).json({ ok: false, error: (upd.data && upd.data.message) || 'Gagal update PIN' });
    return res.json({ ok: true, kode });
  } catch (err) {
    next(err);
  }
});

// WEBHOOK PAYMENT
app.post('/api/webhook/payment', async (req, res, next) => {
  try {
    const env = getEnvConfig();
    if (!env.PAYMENT_WEBHOOK_SECRET || !env.APPWRITE_API_KEY) {
      return res.status(503).json({ ok: false, error: 'PAYMENT_WEBHOOK_SECRET dan APPWRITE_API_KEY belum diset di environment server.' });
    }
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const providedSecret = String(req.headers['x-webhook-secret'] || req.headers['x-callback-token'] || bearer || '').trim();
    if (!providedSecret || !safeEqual(providedSecret, env.PAYMENT_WEBHOOK_SECRET)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized webhook signature' });
    }
    const body = req.body || {};
    const rawStatus = String(body.status_pembayaran || body.transaction_status || body.status || '').toLowerCase();
    const isPaid = ['paid', 'settlement', 'capture', 'success', 'lunas'].includes(rawStatus);
    if (!isPaid) {
      return res.json({ ok: true, ignored: true, reason: 'Status belum lunas: ' + (rawStatus || 'unknown') });
    }
    let targetRows = [];
    if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
      targetRows = body.orderIds.map((id) => ({ $id: String(id).trim() })).filter((x) => x.$id);
    } else if (body.kode_warung && body.meja) {
      const kode = String(body.kode_warung).trim().toUpperCase();
      const meja = String(body.meja).trim();
      const queryUrl = '/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + ORDERS_TABLE_ID + '/rows' +
        '?queries[]=' + qEqual('kedai', kode) + '&queries[]=' + qEqual('meja', meja) + '&queries[]=' + qEqual('status', 'tunggu') + '&limit=100';
      const listRes = await appwriteServerRequest(queryUrl, 'GET');
      if (!listRes.ok) return res.status(502).json({ ok: false, error: 'Gagal baca orders Appwrite', detail: listRes.data });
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
        } catch (_) {}
      }
      const patchData = { status: 'baru', bayar: 'QRIS' };
      if (typeof nextItems === 'string' && nextItems.length <= 255) patchData.items = nextItems;
      const upd = await appwriteServerRequest('/tablesdb/' + encodeURIComponent(env.APPWRITE_DB_ID) + '/tables/' + ORDERS_TABLE_ID + '/rows/' + encodeURIComponent(rowId), 'PATCH', {
        data: patchData,
      });
      if (upd.ok) promotedIds.push(rowId);
    }
    return res.json({ ok: true, promotedCount: promotedIds.length, orderIds: promotedIds });
  } catch (err) {
    next(err);
  }
});

// Unknown /api routes return JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, error: 'Not found: ' + req.originalUrl });
});

// Static frontend files
app.use(express.static(__dirname, { index: 'index.html' }));

// Global error handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ ok: false, error: err.message || 'Server error' });
});

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log('WarungKu server listening on http://0.0.0.0:' + PORT);
  });
}

module.exports = {
  app,
  BACKUP_TABLES,
  runBackup,
  restoreFromBackupFile,
  pruneOldBackups,
  resetAdminLoginRateLimit,
  formatYmdInTz,
  normalizeTimezone,
};
