// worker/backup.mjs - Backup D1 -> R2 (streaming gzip + SHA-256 + manifest)
import { getRedactSecretsFromEnv, sanitizeErrorMessage, makeRowIdSafe, formatYmdInTz, isBackupSecretSet, getIsoWeekKey } from './helpers.mjs';
import { d1First, d1Run } from './d1.mjs';
import { isResendConfigured, sendBackupAlertEmail, sendBackupAlertTelegram } from './alert.mjs';
import { BACKUP_TIMEZONE } from './toko.mjs';

const D1_DATABASE_ID = '2dc94108-66c4-4767-b0a1-23f86d14283c';
const BACKUP_DAILY_CRON = '0 19 * * *'; // 03:00 Asia/Kuala_Lumpur (UTC+8)
const BACKUP_MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const BACKUP_MAX_BUCKET_BYTES = 25 * 1024 * 1024 * 1024; // 25 GB
const BACKUP_MAX_DURATION_MS = 12 * 60 * 1000; // 12 menit
const BACKUP_PART_SIZE_BYTES = 16 * 1024 * 1024; // 16 MiB per part R2 (>= 5 MiB min R2, <= 128 subrequest pada 2 GB)
const BACKUP_COUNT_TABLES = ['licenses', 'orders', 'menus'];
const RETENTION_DAYS = {
  daily: 7,
  weekly: 28,
  monthly: 365,
  backupMeta: 365,
};
const RETENTION_POLICY = {
  ...RETENTION_DAYS,
  note: 'Sesuai Lifecycle Rule di R2 warungku-backups',
};

let lastBackupState = {
  ok: false, status: 'never', lastBackupAt: null,
  filename: null, dailyKey: null, manifestKey: null,
  weeklyKey: null, monthlyKey: null,
  sizeBytes: 0, gzBytes: 0, rawBytes: 0, sha256: null,
  counts: {}, totalRows: 0, durationMs: 0, retention: RETENTION_POLICY, error: null
};

const SHA256_K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

class Sha256Streamer {
  constructor() {
    this._h = new Int32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    this._buf = new Uint8Array(64);
    this._bufLen = 0;
    this._totalBytes = 0;
    this._w = new Int32Array(64);
  }

  _processBlock(block, offset) {
    const w = this._w;
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = this._h[0];
    let b = this._h[1];
    let c = this._h[2];
    let d = this._h[3];
    let e = this._h[4];
    let f = this._h[5];
    let g = this._h[6];
    let h = this._h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    this._h[0] = (this._h[0] + a) | 0;
    this._h[1] = (this._h[1] + b) | 0;
    this._h[2] = (this._h[2] + c) | 0;
    this._h[3] = (this._h[3] + d) | 0;
    this._h[4] = (this._h[4] + e) | 0;
    this._h[5] = (this._h[5] + f) | 0;
    this._h[6] = (this._h[6] + g) | 0;
    this._h[7] = (this._h[7] + h) | 0;
  }

  update(input) {
    if (!input) return;
    const chunk = input instanceof Uint8Array ? input : new Uint8Array(input);
    const len = chunk.byteLength;
    if (!len) return;
    this._totalBytes += len;
    let pos = 0;
    if (this._bufLen > 0) {
      const take = Math.min(64 - this._bufLen, len);
      this._buf.set(chunk.subarray(0, take), this._bufLen);
      this._bufLen += take;
      pos += take;
      if (this._bufLen === 64) {
        this._processBlock(this._buf, 0);
        this._bufLen = 0;
      }
    }
    while (pos + 64 <= len) {
      this._processBlock(chunk, pos);
      pos += 64;
    }
    if (pos < len) {
      this._buf.set(chunk.subarray(pos), 0);
      this._bufLen = len - pos;
    }
  }

  digestHex() {
    const bitLen = BigInt(this._totalBytes) * 8n;
    this._buf[this._bufLen++] = 0x80;
    if (this._bufLen > 56) {
      this._buf.fill(0, this._bufLen, 64);
      this._processBlock(this._buf, 0);
      this._bufLen = 0;
    }
    this._buf.fill(0, this._bufLen, 56);
    const hi = Number((bitLen >> 32n) & 0xffffffffn);
    const lo = Number(bitLen & 0xffffffffn);
    this._buf[56] = (hi >>> 24) & 0xff;
    this._buf[57] = (hi >>> 16) & 0xff;
    this._buf[58] = (hi >>> 8) & 0xff;
    this._buf[59] = hi & 0xff;
    this._buf[60] = (lo >>> 24) & 0xff;
    this._buf[61] = (lo >>> 16) & 0xff;
    this._buf[62] = (lo >>> 8) & 0xff;
    this._buf[63] = lo & 0xff;
    this._processBlock(this._buf, 0);
    let hex = '';
    for (let i = 0; i < 8; i++) {
      hex += (this._h[i] >>> 0).toString(16).padStart(8, '0');
    }
    return hex;
  }
}


function getMissingBackupSecrets(env) {
  const missing = [];
  if (!isBackupSecretSet(env?.CF_API_TOKEN)) missing.push('CF_API_TOKEN');
  if (!isBackupSecretSet(env?.CF_ACCOUNT_ID)) missing.push('CF_ACCOUNT_ID');
  if (!isBackupSecretSet(env?.BACKUP_ALERT_EMAIL)) missing.push('BACKUP_ALERT_EMAIL');
  return missing;
}


function getBackupDateContext(nowInput) {
  const d = nowInput instanceof Date ? nowInput : new Date(nowInput || Date.now());
  const dateYmd = formatYmdInTz(d, BACKUP_TIMEZONE);
  const utcDay = new Date(dateYmd + 'T12:00:00Z').getUTCDay();
  const isMonday = utcDay === 1;
  const isFirstOfMonth = dateYmd.endsWith('-01');
  return {
    nowDate: d,
    nowIso: d.toISOString(),
    dateYmd,
    isMonday,
    isFirstOfMonth,
    dailyKey: 'daily/' + dateYmd + '.sql.gz',
    weeklyKey: isMonday ? ('weekly/' + getIsoWeekKey(dateYmd) + '.sql.gz') : null,
    monthlyKey: isFirstOfMonth ? ('monthly/' + dateYmd.slice(0, 7) + '.sql.gz') : null,
    manifestKey: 'backup-meta/' + dateYmd + '.json',
  };
}

async function checkR2KeyExists(bucket, key) {
  if (!bucket || !key) return false;
  if (typeof bucket.head === 'function') {
    const obj = await bucket.head(key);
    return Boolean(obj);
  }
  const obj = await bucket.get(key);
  if (obj && obj.body && typeof obj.body.cancel === 'function') {
    await obj.body.cancel().catch(() => {});
  }
  return Boolean(obj);
}

async function getR2BucketTotalBytes(bucket) {
  if (!bucket || typeof bucket.list !== 'function') return 0;
  let total = 0;
  let cursor = undefined;
  for (let page = 0; page < 500; page++) {
    const listed = await bucket.list(cursor ? { cursor } : undefined);
    const objects = Array.isArray(listed?.objects) ? listed.objects : [];
    for (const obj of objects) {
      total += Number(obj?.size) || 0;
    }
    if (!listed?.truncated || !listed?.cursor) break;
    cursor = listed.cursor;
  }
  return total;
}

function concatUint8Parts(chunks, totalLen) {
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function streamReadableToR2(bucket, key, readableStream, opts = {}) {
  const partSizeBytes = Math.max(1024, Number(opts.partSizeBytes) || BACKUP_PART_SIZE_BYTES);
  const maxFileBytes = Number(opts.maxFileBytes) || BACKUP_MAX_FILE_BYTES;
  const maxBucketBytes = Number(opts.maxBucketBytes) || BACKUP_MAX_BUCKET_BYTES;
  const baseBucketBytes = Number(opts.baseBucketBytes) || 0;
  const checkDuration = typeof opts.checkDuration === 'function' ? opts.checkDuration : null;
  const hashStreamer = opts.hash ? new Sha256Streamer() : null;

  if (typeof bucket.createMultipartUpload === 'function') {
    const mpu = await bucket.createMultipartUpload(key, {
      httpMetadata: { contentType: 'application/gzip' },
    });
    const reader = readableStream.getReader();
    const parts = [];
    let partNumber = 1;
    let totalBytes = 0;
    let pending = [];
    let pendingLen = 0;
    let aborted = false;

    const abortMpu = async () => {
      if (aborted) return;
      aborted = true;
      try { await reader.cancel(); } catch (_) {}
      try { await mpu.abort(); } catch (_) {}
    };

    try {
      while (true) {
        if (checkDuration) checkDuration();
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || !value.byteLength) continue;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        totalBytes += chunk.byteLength;
        if (checkDuration) checkDuration();
        if (totalBytes > maxFileBytes) {
          throw new Error('Rem ukuran file trip: gz melebihi batas ' + maxFileBytes + ' byte');
        }
        if (baseBucketBytes + totalBytes > maxBucketBytes) {
          throw new Error('Rem ukuran bucket trip: total bucket melebihi batas ' + maxBucketBytes + ' byte');
        }
        if (hashStreamer) hashStreamer.update(chunk);

        let offset = 0;
        while (offset < chunk.byteLength) {
          const need = partSizeBytes - pendingLen;
          const avail = chunk.byteLength - offset;
          if (avail >= need) {
            const slice = chunk.subarray(offset, offset + need);
            pending.push(slice);
            pendingLen += slice.byteLength;
            offset += need;
            const partBuf = concatUint8Parts(pending, pendingLen);
            pending = [];
            pendingLen = 0;
            const uploadedPart = await mpu.uploadPart(partNumber++, partBuf);
            parts.push(uploadedPart);
          } else {
            const rem = chunk.subarray(offset);
            pending.push(rem);
            pendingLen += rem.byteLength;
            offset = chunk.byteLength;
          }
        }
      }
      if (checkDuration) checkDuration();
      if (pendingLen > 0 || parts.length === 0) {
        const finalBuf = concatUint8Parts(pending, pendingLen);
        pending = [];
        pendingLen = 0;
        const uploadedPart = await mpu.uploadPart(partNumber++, finalBuf);
        parts.push(uploadedPart);
      }
      await mpu.complete(parts);
      return {
        bytes: totalBytes,
        sha256: hashStreamer ? hashStreamer.digestHex() : null,
      };
    } catch (err) {
      await abortMpu();
      throw err;
    }
  }

  // Cadangan jika penyimpanan tiruan sangat sederhana tanpa createMultipartUpload
  const reader = readableStream.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      if (checkDuration) checkDuration();
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || !value.byteLength) continue;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      totalBytes += chunk.byteLength;
      if (checkDuration) checkDuration();
      if (totalBytes > maxFileBytes) {
        throw new Error('Rem ukuran file trip: gz melebihi batas ' + maxFileBytes + ' byte');
      }
      if (baseBucketBytes + totalBytes > maxBucketBytes) {
        throw new Error('Rem ukuran bucket trip: total bucket melebihi batas ' + maxBucketBytes + ' byte');
      }
      if (hashStreamer) hashStreamer.update(chunk);
      chunks.push(chunk);
    }
    const merged = concatUint8Parts(chunks, totalBytes);
    await bucket.put(key, merged, { httpMetadata: { contentType: 'application/gzip' } });
    return {
      bytes: totalBytes,
      sha256: hashStreamer ? hashStreamer.digestHex() : null,
    };
  } catch (err) {
    try { await reader.cancel(); } catch (_) {}
    throw err;
  }
}

async function writeBackupLog(env, aksi, detailObj, source = 'cron', targetKey = '') {
  if (!env || !env.DB) return;
  try {
    const nowIso = new Date().toISOString();
    const rid = makeRowIdSafe();
    await d1Run(
      env,
      'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [rid, 'SYSTEM', String(aksi || 'BACKUP_FAIL'), JSON.stringify(detailObj || {}), String(source || 'cron'), '', String(targetKey || ''), nowIso, nowIso]
    );
  } catch (_) {}
}

async function requestD1ExportSignedUrl(env, accountId, databaseId, apiToken, opts = {}) {
  const exportUrl = 'https://api.cloudflare.com/client/v4/accounts/' +
    encodeURIComponent(accountId) + '/d1/database/' + encodeURIComponent(databaseId) + '/export';
  const nowMs = opts.nowMs;
  const startedAt = opts.startedAt;
  const maxDurationMs = opts.maxDurationMs;
  const pollIntervalMs = Number.isFinite(opts.pollIntervalMs) ? Math.max(0, opts.pollIntervalMs) : 2000;
  const sleepFn = typeof opts.sleep === 'function'
    ? opts.sleep
    : (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  let bookmark = null;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const elapsed = nowMs() - startedAt;
    const remaining = maxDurationMs - elapsed;
    if (remaining <= 0) {
      throw new Error('Rem durasi trip: export melebihi batas 12 menit');
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.max(1, remaining));
    let res;
    let body;
    try {
      res = await fetch(exportUrl, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + apiToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bookmark ? { output_format: 'polling', current_bookmark: bookmark } : { output_format: 'polling' }),
        signal: ctrl.signal,
      });
      body = await res.json().catch(() => null);
    } catch (err) {
      if (err?.name === 'AbortError' || (nowMs() - startedAt) >= maxDurationMs) {
        throw new Error('Rem durasi trip: export melebihi batas 12 menit');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok || !body || body.success === false) {
      const apiErr = body?.errors?.[0]?.message || body?.result?.error || ('D1 export HTTP ' + res.status);
      throw new Error('Export D1 gagal: ' + apiErr);
    }
    const result = body.result || {};
    if (result.status === 'error') {
      throw new Error('Export D1 gagal: ' + (result.error || 'status error'));
    }
    const signedUrl = String(result?.result?.signed_url || result?.signed_url || '').trim();
    if (result.status === 'complete' || signedUrl) {
      if (!signedUrl) throw new Error('Export D1 selesai tanpa signed_url');
      return {
        signedUrl,
        exportFilename: String(result?.result?.filename || ''),
        bookmark: String(result?.at_bookmark || result?.current_bookmark || bookmark || ''),
      };
    }
    bookmark = result.current_bookmark || result.at_bookmark || bookmark;
    const afterRemaining = maxDurationMs - (nowMs() - startedAt);
    if (afterRemaining <= 0) {
      throw new Error('Rem durasi trip: export melebihi batas 12 menit');
    }
    if (pollIntervalMs > 0) {
      await sleepFn(Math.min(pollIntervalMs, afterRemaining));
    }
  }
  throw new Error('Rem durasi trip: polling export melebihi batas percobaan');
}

async function getBackupVerificationCounts(env) {
  const counts = {};
  for (const tbl of BACKUP_COUNT_TABLES) {
    const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM ' + tbl).first();
    counts[tbl] = Number(row && (row.cnt ?? row['COUNT(*)'])) || 0;
  }
  return counts;
}

async function readLatestManifestFromBucket(bucket) {
  if (!bucket || typeof bucket.list !== 'function') return null;
  const allMetaKeys = [];
  let cursor = undefined;
  for (let page = 0; page < 100; page++) {
    const listed = await bucket.list(cursor ? { prefix: 'backup-meta/', cursor } : { prefix: 'backup-meta/' });
    for (const obj of (listed?.objects || [])) {
      if (obj?.key && obj.key.endsWith('.json')) allMetaKeys.push(obj.key);
    }
    if (!listed?.truncated || !listed?.cursor) break;
    cursor = listed.cursor;
  }
  if (!allMetaKeys.length) return null;
  allMetaKeys.sort();
  const latestKey = allMetaKeys[allMetaKeys.length - 1];
  const obj = await bucket.get(latestKey);
  if (!obj) return null;
  const parsed = JSON.parse(await obj.text());
  return { manifestKey: latestKey, manifest: parsed };
}

async function getDurableBackupStatus(env) {
  let latestManifestWrap = null;
  let latestLog = null;
  try {
    latestManifestWrap = await readLatestManifestFromBucket(env?.BACKUP_BUCKET);
  } catch (_) {}
  try {
    if (env?.DB) {
      latestLog = await d1First(
        env,
        'logs',
        'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 1',
        ['SYSTEM', 'BACKUP_%']
      );
    }
  } catch (_) {}

  let logDetail = null;
  if (latestLog && latestLog.detail) {
    try { logDetail = JSON.parse(String(latestLog.detail)); } catch (_) {}
  }

  const m = latestManifestWrap?.manifest || null;
  const manifestData = m ? {
    ok: m.status === 'BACKUP_OK',
    status: m.status || 'BACKUP_OK',
    lastBackupAt: m.createdAt || null,
    dailyKey: m.dailyKey || null,
    manifestKey: latestManifestWrap.manifestKey,
    weeklyKey: m.copies?.weeklyKey || null,
    monthlyKey: m.copies?.monthlyKey || null,
    sizeBytes: Number(m.gzBytes) || 0,
    gzBytes: Number(m.gzBytes) || 0,
    rawBytes: Number(m.rawBytes) || 0,
    sha256: m.sha256 || null,
    counts: m.counts || {},
    totalRows: (Number(m.counts?.licenses) || 0) + (Number(m.counts?.orders) || 0) + (Number(m.counts?.menus) || 0),
    durationMs: Number(m.durationMs) || 0,
    retention: RETENTION_POLICY,
    source: 'r2',
    error: null,
  } : null;

  const emptyDurable = {
    ok: false,
    status: 'never',
    lastBackupAt: null,
    filename: null,
    dailyKey: null,
    manifestKey: null,
    weeklyKey: null,
    monthlyKey: null,
    sizeBytes: 0,
    gzBytes: 0,
    rawBytes: 0,
    sha256: null,
    counts: {},
    totalRows: 0,
    durationMs: 0,
    retention: RETENTION_POLICY,
    source: 'none',
    error: null,
  };

  let currentStatus = manifestData ? { ...manifestData } : { ...emptyDurable };
  if (latestLog && (!manifestData || (latestLog.created_at && String(latestLog.created_at) >= String(manifestData.lastBackupAt || '')))) {
    const logOk = latestLog.aksi === 'BACKUP_OK' || latestLog.aksi === 'BACKUP_SKIP';
    const sameOkManifest = Boolean(manifestData && latestLog.aksi === 'BACKUP_OK' && logDetail?.dailyKey && logDetail.dailyKey === manifestData.dailyKey);
    currentStatus = {
      ...(manifestData || emptyDurable),
      ok: logOk,
      status: latestLog.aksi,
      lastBackupAt: sameOkManifest ? manifestData.lastBackupAt : (latestLog.created_at || currentStatus.lastBackupAt || null),
      dailyKey: logDetail?.dailyKey || currentStatus.dailyKey || null,
      manifestKey: logDetail?.manifestKey || currentStatus.manifestKey || null,
      sizeBytes: Number(logDetail?.gzBytes ?? currentStatus.sizeBytes) || 0,
      gzBytes: Number(logDetail?.gzBytes ?? currentStatus.gzBytes) || 0,
      durationMs: Number(logDetail?.durationMs ?? currentStatus.durationMs) || 0,
      source: manifestData ? 'r2+log' : 'log',
      error: latestLog.aksi === 'BACKUP_FAIL' ? sanitizeErrorMessage(logDetail?.error || 'Backup gagal', getRedactSecretsFromEnv(env)) : null,
    };
  }

  return {
    lastBackup: currentStatus,
    latestManifest: m,
    latestManifestKey: latestManifestWrap?.manifestKey || null,
    latestLog: latestLog ? { aksi: latestLog.aksi, created_at: latestLog.created_at, oleh: latestLog.oleh, detail: logDetail || latestLog.detail } : null,
    limits: {
      maxFileBytes: BACKUP_MAX_FILE_BYTES,
      maxBucketBytes: BACKUP_MAX_BUCKET_BYTES,
      maxDurationMs: BACKUP_MAX_DURATION_MS,
    },
    retention: RETENTION_POLICY,
    secretsConfigured: {
      cfApiToken: isBackupSecretSet(env?.CF_API_TOKEN),
      cfAccountId: isBackupSecretSet(env?.CF_ACCOUNT_ID),
      backupAlertEmail: isBackupSecretSet(env?.BACKUP_ALERT_EMAIL),
      resendApiKey: isResendConfigured(env),
      telegramConfigured: isBackupSecretSet(env?.TELEGRAM_BOT_TOKEN) && isBackupSecretSet(env?.TELEGRAM_CHAT_ID),
    },
  };
}

async function runBackup(env, options = {}) {
  const nowMs = typeof options.nowMs === 'function' ? options.nowMs : () => Date.now();
  const startedAt = nowMs();
  const source = String(options.source || 'cron');
  const dateCtx = getBackupDateContext(options.now || startedAt);
  const maxFileBytes = Number(options.maxFileBytes) || BACKUP_MAX_FILE_BYTES;
  const maxBucketBytes = Number(options.maxBucketBytes) || BACKUP_MAX_BUCKET_BYTES;
  const maxDurationMs = Number(options.maxDurationMs) || BACKUP_MAX_DURATION_MS;
  const partSizeBytes = Number(options.partSizeBytes) || BACKUP_PART_SIZE_BYTES;
  const createdKeysInRun = [];

  const failBackup = async (reason) => {
    const durationMs = Math.max(0, nowMs() - startedAt);
    const errMsg = sanitizeErrorMessage(reason || 'Backup gagal', getRedactSecretsFromEnv(env));
    if (env?.BACKUP_BUCKET && typeof env.BACKUP_BUCKET.delete === 'function' && createdKeysInRun.length) {
      for (const k of createdKeysInRun) {
        await env.BACKUP_BUCKET.delete(k).catch(() => {});
      }
    }
    const detailObj = {
      date: dateCtx.dateYmd,
      dailyKey: dateCtx.dailyKey,
      source,
      durationMs,
      error: errMsg,
    };
    await writeBackupLog(env, 'BACKUP_FAIL', detailObj, source, dateCtx.dailyKey);
    const [mailSettled, tgSettled] = await Promise.allSettled([
      sendBackupAlertEmail(env, detailObj),
      sendBackupAlertTelegram(env, detailObj),
    ]);
    const emailAlertSent = mailSettled.status === 'fulfilled' && Boolean(mailSettled.value && mailSettled.value.sent);
    const telegramAlertSent = tgSettled.status === 'fulfilled' && Boolean(tgSettled.value && tgSettled.value.sent);
    lastBackupState = {
      ...lastBackupState,
      ok: false,
      status: 'BACKUP_FAIL',
      lastBackupAt: dateCtx.nowIso,
      dailyKey: dateCtx.dailyKey,
      durationMs,
      error: errMsg,
      alertSent: emailAlertSent || telegramAlertSent,
      emailAlertSent,
      telegramAlertSent,
    };
    return lastBackupState;
  };

  if (!env || !env.DB) {
    return await failBackup('Database D1 (DB) belum di-bind');
  }
  if (!env.BACKUP_BUCKET) {
    return await failBackup('Bucket R2 (BACKUP_BUCKET) belum di-bind');
  }

  const missingSecrets = getMissingBackupSecrets(env);
  if (missingSecrets.length > 0) {
    return await failBackup('Secret backup belum diset: ' + missingSecrets.join(', '));
  }

  try {
    // Idempotency guard: tidak pernah menimpa key daily hari ini
    const alreadyExists = await checkR2KeyExists(env.BACKUP_BUCKET, dateCtx.dailyKey);
    if (alreadyExists) {
      const durationMs = Math.max(0, nowMs() - startedAt);
      const skipDetail = {
        date: dateCtx.dateYmd,
        dailyKey: dateCtx.dailyKey,
        source,
        durationMs,
        reason: 'Key harian sudah ada, tidak menimpa',
      };
      await writeBackupLog(env, 'BACKUP_SKIP', skipDetail, source, dateCtx.dailyKey);
      lastBackupState = {
        ...lastBackupState,
        ok: true,
        skipped: true,
        status: 'BACKUP_SKIP',
        lastBackupAt: dateCtx.nowIso,
        filename: dateCtx.dailyKey,
        dailyKey: dateCtx.dailyKey,
        durationMs,
        error: null,
      };
      return lastBackupState;
    }

    // Rem total bucket > 25 GB sebelum mulai export
    const bucketBytesBefore = await getR2BucketTotalBytes(env.BACKUP_BUCKET);
    if (bucketBytesBefore > maxBucketBytes) {
      return await failBackup('Rem ukuran bucket trip: total bucket saat ini (' + bucketBytesBefore + ' byte) melebihi batas 25 GB');
    }

    const accountId = String(env.CF_ACCOUNT_ID).trim();
    const apiToken = String(env.CF_API_TOKEN).trim();
    const databaseId = String(env.CF_D1_DATABASE_ID || D1_DATABASE_ID).trim();

    // 1x export per malam via D1 REST /export + polling
    const exported = await requestD1ExportSignedUrl(env, accountId, databaseId, apiToken, {
      nowMs,
      startedAt,
      maxDurationMs,
      pollIntervalMs: options.pollIntervalMs,
      sleep: options.sleep,
    });

    const checkDuration = () => {
      if ((nowMs() - startedAt) > maxDurationMs) {
        throw new Error('Rem durasi trip: backup melebihi batas 12 menit');
      }
    };
    checkDuration();

    const parsedSigned = new URL(exported.signedUrl);
    if (parsedSigned.protocol !== 'https:' && !options.allowInsecureSignedUrl) {
      throw new Error('signed_url D1 tidak valid (wajib HTTPS)');
    }

    const remainingBeforeDownload = Math.max(1, maxDurationMs - (nowMs() - startedAt));
    const dlCtrl = new AbortController();
    const dlTimer = setTimeout(() => dlCtrl.abort(), remainingBeforeDownload);
    let dlRes;
    try {
      dlRes = await fetch(exported.signedUrl, { method: 'GET', signal: dlCtrl.signal });
    } catch (err) {
      clearTimeout(dlTimer);
      if (err?.name === 'AbortError' || (nowMs() - startedAt) >= maxDurationMs) {
        throw new Error('Rem durasi trip: unduhan export melebihi batas 12 menit');
      }
      throw err;
    }

    let rawBytes = 0;
    let uploadDailyRes;
    try {
      if (!dlRes.ok) {
        throw new Error('Gagal mengunduh file export D1: HTTP ' + dlRes.status);
      }
      let sourceBody = dlRes.body;
      if (!sourceBody) {
        const ab = await dlRes.arrayBuffer();
        sourceBody = new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(ab));
            c.close();
          },
        });
      }
      const rawCounterStream = new TransformStream({
        transform(chunk, controller) {
          checkDuration();
          const u8 = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
          rawBytes += u8.byteLength;
          controller.enqueue(u8);
        },
      });
      const gzipStream = sourceBody
        .pipeThrough(rawCounterStream)
        .pipeThrough(new CompressionStream('gzip'));

      uploadDailyRes = await streamReadableToR2(env.BACKUP_BUCKET, dateCtx.dailyKey, gzipStream, {
        partSizeBytes,
        maxFileBytes,
        maxBucketBytes,
        baseBucketBytes: bucketBytesBefore,
        checkDuration,
        hash: true,
      });
      createdKeysInRun.push(dateCtx.dailyKey);
    } finally {
      clearTimeout(dlTimer);
    }

    const gzBytes = uploadDailyRes.bytes;
    const sha256 = uploadDailyRes.sha256;
    let runningBucketBytes = bucketBytesBefore + gzBytes;

    // Koreksi 3: Weekly (Senin) & Monthly (tgl 1) adalah SALINAN dari dailyKey, TANPA export kedua
    let copiedWeeklyKey = null;
    if (dateCtx.weeklyKey) {
      const weeklyExists = await checkR2KeyExists(env.BACKUP_BUCKET, dateCtx.weeklyKey);
      if (!weeklyExists) {
        checkDuration();
        if (runningBucketBytes + gzBytes > maxBucketBytes) {
          throw new Error('Rem ukuran bucket trip saat menyalin weekly backup (> 25 GB)');
        }
        const srcDaily = await env.BACKUP_BUCKET.get(dateCtx.dailyKey);
        if (!srcDaily) throw new Error('File daily tidak ditemukan untuk salinan weekly');
        let copyStream = srcDaily.body;
        if (!copyStream) {
          const ab = await srcDaily.arrayBuffer();
          copyStream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(ab)); c.close(); } });
        }
        await streamReadableToR2(env.BACKUP_BUCKET, dateCtx.weeklyKey, copyStream, {
          partSizeBytes,
          maxFileBytes,
          maxBucketBytes,
          baseBucketBytes: runningBucketBytes,
          checkDuration,
          hash: false,
        });
        createdKeysInRun.push(dateCtx.weeklyKey);
        runningBucketBytes += gzBytes;
        copiedWeeklyKey = dateCtx.weeklyKey;
      } else {
        copiedWeeklyKey = dateCtx.weeklyKey;
      }
    }

    let copiedMonthlyKey = null;
    if (dateCtx.monthlyKey) {
      const monthlyExists = await checkR2KeyExists(env.BACKUP_BUCKET, dateCtx.monthlyKey);
      if (!monthlyExists) {
        checkDuration();
        if (runningBucketBytes + gzBytes > maxBucketBytes) {
          throw new Error('Rem ukuran bucket trip saat menyalin monthly backup (> 25 GB)');
        }
        const srcDaily = await env.BACKUP_BUCKET.get(dateCtx.dailyKey);
        if (!srcDaily) throw new Error('File daily tidak ditemukan untuk salinan monthly');
        let copyStream = srcDaily.body;
        if (!copyStream) {
          const ab = await srcDaily.arrayBuffer();
          copyStream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(ab)); c.close(); } });
        }
        await streamReadableToR2(env.BACKUP_BUCKET, dateCtx.monthlyKey, copyStream, {
          partSizeBytes,
          maxFileBytes,
          maxBucketBytes,
          baseBucketBytes: runningBucketBytes,
          checkDuration,
          hash: false,
        });
        createdKeysInRun.push(dateCtx.monthlyKey);
        runningBucketBytes += gzBytes;
        copiedMonthlyKey = dateCtx.monthlyKey;
      } else {
        copiedMonthlyKey = dateCtx.monthlyKey;
      }
    }

    // Sesudah upload: COUNT licenses, orders, menus + tulis manifest backup-meta/YYYY-MM-DD.json
    const counts = await getBackupVerificationCounts(env);
    const totalRows = (counts.licenses || 0) + (counts.orders || 0) + (counts.menus || 0);
    const durationMs = Math.max(0, nowMs() - startedAt);
    const manifest = {
      schemaVersion: 3,
      engine: 'cloudflare-d1-export',
      date: dateCtx.dateYmd,
      createdAt: dateCtx.nowIso,
      status: 'BACKUP_OK',
      source,
      dailyKey: dateCtx.dailyKey,
      copies: {
        weeklyKey: copiedWeeklyKey,
        monthlyKey: copiedMonthlyKey,
      },
      sha256,
      gzBytes,
      rawBytes,
      durationMs,
      bucketBytesBefore,
      bucketBytesAfter: runningBucketBytes,
      counts,
    };
    await env.BACKUP_BUCKET.put(
      dateCtx.manifestKey,
      JSON.stringify(manifest, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    );
    createdKeysInRun.push(dateCtx.manifestKey);

    await writeBackupLog(
      env,
      'BACKUP_OK',
      {
        date: dateCtx.dateYmd,
        dailyKey: dateCtx.dailyKey,
        manifestKey: dateCtx.manifestKey,
        weeklyKey: copiedWeeklyKey,
        monthlyKey: copiedMonthlyKey,
        gzBytes,
        rawBytes,
        sha256,
        counts,
        durationMs,
      },
      source,
      dateCtx.dailyKey
    );

    lastBackupState = {
      ok: true,
      skipped: false,
      status: 'BACKUP_OK',
      lastBackupAt: dateCtx.nowIso,
      filename: dateCtx.dailyKey,
      dailyKey: dateCtx.dailyKey,
      manifestKey: dateCtx.manifestKey,
      weeklyKey: copiedWeeklyKey,
      monthlyKey: copiedMonthlyKey,
      sizeBytes: gzBytes,
      gzBytes,
      rawBytes,
      sha256,
      counts,
      totalRows,
      durationMs,
      retention: RETENTION_POLICY,
      error: null,
    };
    return lastBackupState;
  } catch (err) {
    return await failBackup(err?.message || 'Backup gagal');
  }
}

export {
  BACKUP_DAILY_CRON,
  RETENTION_DAYS,
  RETENTION_POLICY,
  Sha256Streamer,
  getDurableBackupStatus,
  runBackup,
};
