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
    async put(key, value) {
      objects.set(key, String(value));
    },
    async get(key) {
      if (!objects.has(key)) return null;
      const body = objects.get(key);
      return { text: async () => body };
    },
  };
}

async function seedDemoShopIfEmpty(db, hashPin) {
  const existing = await db.prepare('SELECT id FROM licenses LIMIT 1').first();
  if (existing) return;

  const now = new Date().toISOString();
  const expDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const kode = 'KM-DEMO-2026';
  const pinBosHash = await hashPin('1234');
  const pinKasirHash = await hashPin('2222');
  const pinPelayanHash = await hashPin('1111');
  const pinDapurHash = await hashPin('3333');

  await db
    .prepare(
      'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      'lic_demo_1',
      kode,
      'Restoran Demo KasirMudah',
      'demo@kasirmudah.app',
      pinBosHash,
      1,
      expDate,
      'TRIAL',
      'bulanan',
      '',
      5,
      10,
      5,
      5,
      999999,
      999999,
      1,
      now,
      now
    )
    .run();

  await db
    .prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind('dap_demo_1', kode, 'Dapur Utama', now, now)
    .run();
  await db
    .prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind('dap_demo_2', kode, 'Minuman', now, now)
    .run();

  for (let i = 1; i <= 4; i++) {
    await db
      .prepare('INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind('mj_demo_' + i, kode, 'Meja ' + i, now, now)
      .run();
  }

  const menus = [
    ['mn_demo_1', 'Nasi Goreng Spesial', 15, 7, 'Dapur Utama', 'Makanan', 50],
    ['mn_demo_2', 'Ayam Bakar Madu', 18, 9, 'Dapur Utama', 'Makanan', 50],
    ['mn_demo_3', 'Es Teh Manis', 4, 1, 'Minuman', 'Minuman', 50],
    ['mn_demo_4', 'Kopi Susu', 7, 2, 'Minuman', 'Minuman', 50],
  ];
  const menuBatch = [];
  for (let idx = 0; idx < menus.length; idx++) {
    const [id, nama, harga, modal, dapur, kategori, stokAwal] = menus[idx];
    menuBatch.push(
      db.prepare(
        'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, kode, nama, harga, modal, dapur, kategori, stokAwal, 0, '', now, now)
    );
    if (stokAwal > 0) {
      menuBatch.push(
        db.prepare(
          'INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind('ps_demo_' + (idx + 1), kode, id, '', 'awal', stokAwal, 0, stokAwal, 'Seed menu demo', 'seed', id, 'system', 'seed', now)
      );
    }
  }
  await db.batch(menuBatch);

  const stafs = [
    ['st_demo_1', 'Ani', 'Kasir', pinKasirHash, ''],
    ['st_demo_2', 'Budi', 'Pelayan', pinPelayanHash, ''],
    ['st_demo_3', 'Chef Rina', 'Dapur', pinDapurHash, 'Dapur Utama'],
  ];
  for (const [id, nama, peran, pin, dapur] of stafs) {
    await db
      .prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, kode, nama, peran, pin, dapur, now, now)
      .run();
  }

  await db
    .prepare(
      'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind('pg_demo_1', kode, 'Restoran Demo KasirMudah', 'Buka', '', '', 1, '08:00 - 22:00', '', '', '', '', now, now)
    .run();

  const { buildNewShopSettingsInsertStmts, DEFAULT_SHOP_NEGARA } = await import(pathToFileURL(path.join(ROOT, 'worker', 'toko.mjs')).href);
  const demoSettingsStmts = buildNewShopSettingsInsertStmts({ DB: db }, kode, DEFAULT_SHOP_NEGARA, {}, now);
  if (demoSettingsStmts.length) {
    await db.batch(demoSettingsStmts);
  }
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
  await seedDemoShopIfEmpty(db, hashPin);

  const env = {
    DB: db,
    ADMIN_KV: createKvStore(),
    BACKUP_BUCKET: createR2Bucket(),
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
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(500).json({ ok: false, error: err && err.message ? err.message : 'Server error' });
    }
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
