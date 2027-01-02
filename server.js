'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { pathToFileURL } = require('url');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

function createD1Database(schemaPath) {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  sqlite.exec(schemaSql);

  const normalizeParam = (v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  };

  const toPlainRow = (row) => {
    if (!row || typeof row !== 'object') return null;
    return { ...row };
  };

  return {
    _sqlite: sqlite,
    prepare(sql) {
      const makeBound = (boundParams) => {
        const params = boundParams.map(normalizeParam);
        return {
          _execSync() {
            const stmt = sqlite.prepare(sql);
            if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
              const rows = stmt.all(...params).map(toPlainRow);
              return { results: rows, success: true, meta: { changes: 0 } };
            }
            const info = stmt.run(...params);
            return {
              results: [],
              success: true,
              meta: {
                changes: Number(info && info.changes) || 0,
                last_row_id: Number(info && info.lastInsertRowid) || 0,
              },
            };
          },
          async all() {
            const stmt = sqlite.prepare(sql);
            const rows = stmt.all(...params).map(toPlainRow);
            return { results: rows, success: true, meta: { changes: 0 } };
          },
          async first() {
            const stmt = sqlite.prepare(sql);
            const row = stmt.get(...params);
            return toPlainRow(row);
          },
          async run() {
            const stmt = sqlite.prepare(sql);
            const info = stmt.run(...params);
            return {
              success: true,
              meta: {
                changes: Number(info && info.changes) || 0,
                last_row_id: Number(info && info.lastInsertRowid) || 0,
              },
            };
          },
        };
      };

      return {
        bind(...args) {
          return makeBound(args);
        },
        all() {
          return makeBound([]).all();
        },
        first() {
          return makeBound([]).first();
        },
        run() {
          return makeBound([]).run();
        },
      };
    },
    async batch(statements) {
      const list = Array.isArray(statements) ? statements : [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = [];
        for (const s of list) {
          if (!s || typeof s._execSync !== 'function') {
            throw new Error('Invalid statement in batch()');
          }
          results.push(s._execSync());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(String(sql || ''));
      return { count: 0, duration: 0 };
    },
  };
}

function createKvStore() {
  const store = new Map();
  const isExpired = (rec) => rec && rec.expiresAt && Date.now() >= rec.expiresAt;

  return {
    async get(key, type) {
      const rec = store.get(key);
      if (!rec) return null;
      if (isExpired(rec)) {
        store.delete(key);
        return null;
      }
      if (type === 'json') {
        try {
          return JSON.parse(rec.value);
        } catch (_) {
          return null;
        }
      }
      return rec.value;
    },
    async put(key, value, opts = {}) {
      const ttlSec = Number(opts && opts.expirationTtl);
      const expiresAt = Number.isFinite(ttlSec) && ttlSec > 0 ? Date.now() + ttlSec * 1000 : null;
      store.set(key, { value: String(value), expiresAt });
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const [k, rec] of store.entries()) {
        if (isExpired(rec)) {
          store.delete(k);
          continue;
        }
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true, cursor: undefined };
    },
  };
}

function createR2Bucket() {
  const objects = new Map();
  return {
    async put(key, value, opts = {}) {
      let bytes;
      if (value instanceof Uint8Array) {
        bytes = Buffer.from(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = Buffer.from(new Uint8Array(value));
      } else {
        bytes = Buffer.from(String(value), 'utf8');
      }
      objects.set(key, {
        bytes,
        httpMetadata: opts && opts.httpMetadata ? { ...opts.httpMetadata } : {},
        customMetadata: opts && opts.customMetadata ? { ...opts.customMetadata } : {},
      });
    },
    async get(key) {
      if (!objects.has(key)) return null;
      const rec = objects.get(key);
      return {
        httpMetadata: rec.httpMetadata,
        customMetadata: rec.customMetadata,
        text: async () => rec.bytes.toString('utf8'),
        arrayBuffer: async () =>
          rec.bytes.buffer.slice(rec.bytes.byteOffset, rec.bytes.byteOffset + rec.bytes.byteLength),
      };
    },
    async delete(key) {
      objects.delete(key);
    },
    async list({ prefix = '', limit = 1000 } = {}) {
      const result = [];
      for (const key of objects.keys()) {
        if (!prefix || key.startsWith(prefix)) {
          result.push({ key });
          if (result.length >= limit) break;
        }
      }
      return { objects: result, truncated: false };
    },
  };
}

async function seedDemoShopIfEmpty(db, hashPin, negaraRaw = '') {
  const { seedDemoShopIfEmpty: seedDemo } = await import(pathToFileURL(path.join(ROOT, 'worker', 'toko.mjs')).href);
  return seedDemo(db, hashPin, negaraRaw);
}

function isSensitivePath(reqPath) {
  const sensitive = new Set([
    '/server.js',
    '/worker.js',
    '/worker.mjs',
    '/worker.appwrite.mjs',
    '/schema.sql',
    '/fix-d1.sql',
    '/migration-sync-d1.sql',
    '/wrangler.toml',
    '/package.json',
    '/package-lock.json',
    '/bun.lock',
    '/bun.lockb',
    '/metadata.json',
    '/.env',
    '/.env.example',
    '/.assetsignore',
    '/_headers',
    '/RESTORE.md',
  ]);
  return (
    sensitive.has(reqPath) ||
    reqPath.endsWith('.sql') ||
    reqPath.startsWith('/tests/') ||
    reqPath.startsWith('/.github/') ||
    reqPath.startsWith('/private_backups/') ||
    reqPath.startsWith('/docs/') ||
    reqPath.startsWith('/scripts/') ||
    reqPath.startsWith('/worker/')
  );
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function startServer() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const { hashPin } = await import(pathToFileURL(path.join(ROOT, 'worker', 'auth.mjs')).href);
  const worker = workerMod.default;

  const db = createD1Database(path.join(ROOT, 'schema.sql'));
  if (process.env.DEMO_NEGARA) {
    await seedDemoShopIfEmpty(db, hashPin, process.env.DEMO_NEGARA);
  }

  const env = {
    DB: db,
    ADMIN_KV: createKvStore(),
    BACKUP_BUCKET: createR2Bucket(),
    RESI_BUCKET: createR2Bucket(),
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',
    RESEND_API_KEY: process.env.RESEND_API_KEY || '',
    PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET || '',
    OTP_FROM_EMAIL: process.env.OTP_FROM_EMAIL || 'otp@kasirmudah.app',
    CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID || '',
    CF_API_TOKEN: process.env.CF_API_TOKEN || '',
    CF_D1_DATABASE_ID: process.env.CF_D1_DATABASE_ID || '',
    BACKUP_ALERT_EMAIL: process.env.BACKUP_ALERT_EMAIL || '',
    GROW_AI_BASE_URL: process.env.GROW_AI_BASE_URL || '',
    GROW_AI_API_KEY: process.env.GROW_AI_API_KEY || '',
    GROW_AI_MODEL_MAX: process.env.GROW_AI_MODEL_MAX || '',
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || '',
    MODEL_MAX: process.env.MODEL_MAX || '',
    MODEL_FLASH: process.env.MODEL_FLASH || '',
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',
    TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID || '',
    TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET || '',
    GATEWAY_ENC_KEY: process.env.GATEWAY_ENC_KEY || '',
    ALLOW_LOOPBACK_ORIGIN: process.env.ALLOW_LOOPBACK_ORIGIN || '',
  };

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    if (isSensitivePath(req.path)) {
      return res.status(404).send('Not found');
    }
    return next();
  });

  app.use('/api', async (req, res) => {
    try {
      const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').toString().split(',')[0].trim();
      const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost:' + PORT).toString().split(',')[0].trim();
      const fullUrl = proto + '://' + host + req.originalUrl;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, String(item));
        } else {
          headers.set(k, String(v));
        }
      }
      if (!headers.has('cf-connecting-ip')) {
        headers.set('cf-connecting-ip', req.ip || '127.0.0.1');
      }
      // Strip Origin only for verified same-origin requests (AI Studio preview proxy / localhost)
      // so worker.mjs keeps strict cross-origin CORS blocking intact.
      const rawOrigin = headers.get('origin');
      if (rawOrigin) {
        try {
          const originHost = new URL(rawOrigin).host.toLowerCase();
          const expectedHost = host.toLowerCase();
          const reqHost = String(req.headers.host || '').split(',')[0].trim().toLowerCase();
          if (originHost === expectedHost || (reqHost && originHost === reqHost)) {
            headers.delete('origin');
          }
        } catch (_) {}
      }

      const method = req.method.toUpperCase();
      let body;
      if (method !== 'GET' && method !== 'HEAD') {
        const buf = await readRawBody(req);
        if (buf.length > 0) body = buf;
      }

      const webReq = new Request(fullUrl, { method, headers, body });
      const webRes = await worker.fetch(webReq, env, {
        waitUntil(p) {
          Promise.resolve(p).catch(() => {});
        },
      });

      res.status(webRes.status);
      const setCookies = typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') return;
        res.setHeader(key, value);
      });
      if (setCookies.length > 0) {
        res.setHeader('Set-Cookie', setCookies);
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      const ab = await webRes.arrayBuffer();
      res.send(Buffer.from(ab));
    } catch (err) {
      console.error('[server] API error:', err && err.stack ? err.stack : err);
      const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
      const friendlyMsg = acceptLang.startsWith('id')
        ? 'Maaf, terjadi gangguan pada server. Coba lagi sebentar.'
        : (acceptLang.startsWith('en')
          ? 'Sorry, something went wrong on the server. Please try again shortly.'
          : 'Maaf, berlaku ralat pada pelayan. Sila cuba lagi sebentar.');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(500).json({ ok: false, error: friendlyMsg });
    }
  });

  app.get('/customer-display', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    res.sendFile(path.join(ROOT, 'customer-display.html'));
  });

  app.use(express.static(ROOT, {
    index: 'index.html',
    setHeaders(res, filePath) {
      const reqUrl = String((res.req && res.req.originalUrl) || '');
      const base = path.basename(filePath).toLowerCase();
      if (base === 'sw.js') {
        res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
        return;
      }
      if (base.endsWith('.html')) {
        res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
        return;
      }
      if (base.endsWith('.js') || base.endsWith('.css')) {
        if (/[?&]v=/.test(reqUrl)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
        }
        return;
      }
      if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?|json)$/i.test(base)) {
        res.setHeader('Cache-Control', 'public, max-age=259200');
      }
    },
  }));

  app.listen(PORT, HOST, () => {
    console.log('KasirMudah server listening on http://' + HOST + ':' + PORT);
  });
}

module.exports = {
  createD1Database,
  seedDemoShopIfEmpty,
  startServer,
};

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
