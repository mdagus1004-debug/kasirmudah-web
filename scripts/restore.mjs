#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DEFAULT_BUCKET = 'warungku-backups';
const DEFAULT_DUMMY_DB = 'warung-1-restore-test';
const VERIFY_TABLES = ['licenses', 'orders', 'menus'];

function validateIdentifier(val, label) {
  const s = String(val || '').trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(s)) {
    throw new Error(`Parameter ${label} tidak valid: ${s}`);
  }
  return s;
}

function validateDateYmd(val) {
  const s = String(val || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new Error(`Format tanggal harus YYYY-MM-DD, diterima: ${s}`);
  }
  return s;
}

export async function verifyGzSha256(gzPath, expectedSha256) {
  const expected = String(expectedSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error(`Hash SHA-256 pada manifest tidak valid: ${expectedSha256}`);
  }
  const hasher = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(gzPath);
    rs.on('data', (chunk) => hasher.update(chunk));
    rs.on('error', reject);
    rs.on('end', resolve);
  });
  const actual = hasher.digest('hex').toLowerCase();
  const matched = crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expected, 'utf8'));
  return { matched, actual, expected };
}

export async function gunzipToFile(gzPath, outSqlPath) {
  await pipeline(
    fs.createReadStream(gzPath),
    zlib.createGunzip(),
    fs.createWriteStream(outSqlPath)
  );
  return outSqlPath;
}

export function parseManifest(manifestRaw) {
  const m = typeof manifestRaw === 'string' ? JSON.parse(manifestRaw) : manifestRaw;
  if (!m || typeof m !== 'object') {
    throw new Error('Manifest backup kosong atau bukan JSON valid');
  }
  if (!m.sha256 || !/^[a-f0-9]{64}$/i.test(String(m.sha256))) {
    throw new Error('Manifest tidak memiliki field sha256 yang valid');
  }
  if (!m.counts || typeof m.counts !== 'object') {
    throw new Error('Manifest tidak memiliki field counts');
  }
  return m;
}

function getVerifyTables(expectedCounts) {
  const keys = expectedCounts && typeof expectedCounts === 'object' ? Object.keys(expectedCounts) : [];
  const valid = keys.filter((k) => /^[a-z_][a-z0-9_]*$/.test(k));
  return valid.length ? valid : VERIFY_TABLES;
}

export function compareCounts(expectedCounts, actualCounts) {
  const diffs = [];
  for (const tbl of getVerifyTables(expectedCounts)) {
    const exp = Number(expectedCounts?.[tbl]);
    const act = Number(actualCounts?.[tbl]);
    if (!Number.isFinite(exp) || !Number.isFinite(act) || exp !== act) {
      diffs.push({ table: tbl, expected: exp, actual: act });
    }
  }
  return {
    matched: diffs.length === 0,
    diffs,
  };
}

export function parseWranglerCountJson(rawStdout) {
  const parsed = typeof rawStdout === 'string' ? JSON.parse(rawStdout) : rawStdout;
  const rows = Array.isArray(parsed)
    ? (parsed[0]?.results || parsed)
    : (parsed?.results || []);
  const counts = {};
  for (const r of rows) {
    if (r && r.tbl) counts[String(r.tbl)] = Number(r.cnt) || 0;
  }
  return counts;
}

function defaultExecWrangler(args) {
  return execFileSync('npx', ['wrangler', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export async function runRestoreHelper(opts = {}) {
  const execWrangler = typeof opts.execWrangler === 'function' ? opts.execWrangler : defaultExecWrangler;
  const ownsWorkDir = !opts.workDir;
  const workDir = ownsWorkDir ? fs.mkdtempSync(path.join(os.tmpdir(), 'km-restore-')) : path.resolve(opts.workDir);
  const bucket = validateIdentifier(opts.bucket || DEFAULT_BUCKET, 'bucket');
  const dummyDb = validateIdentifier(opts.dummyDb || DEFAULT_DUMMY_DB, 'dummy-db');
  const remoteFlag = opts.local ? '--local' : '--remote';

  if (dummyDb.toLowerCase() === 'warung-1' && !opts.allowProduction) {
    throw new Error('Pengaman aktif: target database adalah "warung-1" (produksi). Gunakan database dummy atau tambahkan --allow-production untuk restore darurat.');
  }

  let gzPath = opts.gzPath ? path.resolve(opts.gzPath) : '';
  let manifestPath = opts.manifestPath ? path.resolve(opts.manifestPath) : '';
  let dateYmd = opts.date ? validateDateYmd(opts.date) : '';

  if (!gzPath || !manifestPath) {
    if (!dateYmd) {
      throw new Error('Wajib mengisi --date YYYY-MM-DD atau pasangan --gz dan --manifest');
    }
    const r2GzKey = opts.r2Key ? String(opts.r2Key).trim() : `daily/${dateYmd}.sql.gz`;
    if (!/^[a-zA-Z0-9._/-]+$/.test(r2GzKey) || r2GzKey.includes('..') || r2GzKey.startsWith('/')) {
      throw new Error(`Parameter r2-key tidak valid: ${r2GzKey}`);
    }
    const r2ManifestKey = `backup-meta/${dateYmd}.json`;
    if (!manifestPath) {
      manifestPath = path.join(workDir, `${dateYmd}.manifest.json`);
      execWrangler(['r2', 'object', 'get', `${bucket}/${r2ManifestKey}`, `--file=${manifestPath}`, remoteFlag]);
    }
    if (!gzPath) {
      gzPath = path.join(workDir, `${dateYmd}.sql.gz`);
      execWrangler(['r2', 'object', 'get', `${bucket}/${r2GzKey}`, `--file=${gzPath}`, remoteFlag]);
    }
  }

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`File manifest tidak ditemukan: ${manifestPath}`);
  }
  if (!fs.existsSync(gzPath)) {
    throw new Error(`File backup .sql.gz tidak ditemukan: ${gzPath}`);
  }

  const manifest = parseManifest(fs.readFileSync(manifestPath, 'utf8'));
  const hashCheck = await verifyGzSha256(gzPath, manifest.sha256);
  if (!hashCheck.matched) {
    throw new Error(
      `HASH_MISMATCH: SHA-256 file (${hashCheck.actual}) tidak cocok dengan manifest (${hashCheck.expected}). Restore DIBATALKAN.`
    );
  }

  const verifyTables = getVerifyTables(manifest.counts);
  const tempSqlPath = path.join(workDir, `restore-${Date.now()}.sql`);
  try {
    await gunzipToFile(gzPath, tempSqlPath);
    if (!opts.verifyOnly) {
      execWrangler(['d1', 'execute', dummyDb, remoteFlag, `--file=${tempSqlPath}`]);
      const countSql = verifyTables.map((tbl) => `SELECT '${tbl}' AS tbl, COUNT(*) AS cnt FROM ${tbl}`).join(' UNION ALL ') + ';';
      const countOut = execWrangler(['d1', 'execute', dummyDb, remoteFlag, '--json', `--command=${countSql}`]);
      const actualCounts = typeof opts.readCounts === 'function'
        ? await opts.readCounts()
        : parseWranglerCountJson(countOut);
      const cmp = compareCounts(manifest.counts, actualCounts);
      if (!cmp.matched) {
        throw new Error(`COUNT_MISMATCH sesudah restore ke ${dummyDb}: ${JSON.stringify(cmp.diffs)}`);
      }
      return {
        ok: true,
        verifiedHash: hashCheck.actual,
        dummyDb,
        verifyTables,
        expectedCounts: manifest.counts,
        actualCounts,
      };
    }
    return {
      ok: true,
      verifiedHash: hashCheck.actual,
      dummyDb,
      verifyOnly: true,
      verifyTables,
      expectedCounts: manifest.counts,
    };
  } finally {
    try { if (fs.existsSync(tempSqlPath)) fs.unlinkSync(tempSqlPath); } catch (_) {}
    if (ownsWorkDir && !opts.keepTemp) {
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
    }
  }
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--date') out.date = argv[++i];
    else if (a === '--bucket') out.bucket = argv[++i];
    else if (a === '--dummy-db') out.dummyDb = argv[++i];
    else if (a === '--gz') out.gzPath = argv[++i];
    else if (a === '--manifest') out.manifestPath = argv[++i];
    else if (a === '--r2-key') out.r2Key = argv[++i];
    else if (a === '--local') out.local = true;
    else if (a === '--verify-only') out.verifyOnly = true;
    else if (a === '--allow-production') out.allowProduction = true;
  }
  return out;
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCliEntry) {
  const args = parseCliArgs(process.argv.slice(2));
  runRestoreHelper(args)
    .then((res) => {
      console.log('RESTORE_VERIFIED_OK', JSON.stringify(res));
    })
    .catch((err) => {
      console.error('RESTORE_FAILED:', err.message);
      process.exit(1);
    });
}
