import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker, { KedaiRoom, hashPin } from '../worker.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const schemaSql = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');

function createSqliteD1(sqlite) {
  const stats = resetStats();
  const capturedSql = new Map(); // normalized sql -> { sql, sampleParams, tables, calls, totalRows, maxRows, maxParams, origins }

  function classify(sql) {
    const s = String(sql || '').trim().replace(/^\/\*[\s\S]*?\*\/\s*/, '').toUpperCase();
    if (s.startsWith('SELECT') || s.startsWith('PRAGMA') || s.startsWith('WITH')) return 'read';
    return 'write';
  }

  function record(sql, params, rowCount, inBatch, origin) {
    const kind = classify(sql);
    const paramCount = Array.isArray(params) ? params.length : 0;
    if (kind === 'read') stats.reads++;
    else stats.writes++;
    if (paramCount > stats.maxParams) {
      stats.maxParams = paramCount;
      stats.maxParamsSql = sql.replace(/\s+/g, ' ').trim().slice(0, 140);
    }
    stats.rowsReturned += rowCount;
    stats.queries.push({
      kind,
      inBatch,
      params: paramCount,
      bound: Array.isArray(params) ? params.slice(0, 2) : [],
      rows: rowCount,
      sql: sql.replace(/\s+/g, ' ').trim(),
    });
    const norm = sql.replace(/\s+/g, ' ').trim();
    if (!capturedSql.has(norm)) {
      capturedSql.set(norm, {
        sql: norm,
        kind,
        sampleParams: params ? [...params] : [],
        calls: 0,
        totalRows: 0,
        maxRows: 0,
        maxParams: 0,
        origins: new Set(),
      });
    }
    const entry = capturedSql.get(norm);
    entry.calls++;
    entry.totalRows += rowCount;
    if (rowCount > entry.maxRows) entry.maxRows = rowCount;
    if (paramCount > entry.maxParams) entry.maxParams = paramCount;
    if (origin) entry.origins.add(origin);
  }

  function makeStmt(sql, params = []) {
    const stmt = {
      _sql: sql,
      _params: params,
      bind(...args) {
        return makeStmt(sql, args);
      },
      async all() {
        const ps = sqlite.prepare(sql);
        const rows = ps.all(...params);
        record(sql, params, rows.length, false, stats.origin);
        return { results: rows, success: true, meta: { rows_read: rows.length, rows_written: 0 } };
      },
      async first(col) {
        const ps = sqlite.prepare(sql);
        const row = ps.get(...params) ?? null;
        record(sql, params, row ? 1 : 0, false, stats.origin);
        if (!row) return null;
        return col ? row[col] : row;
      },
      async run() {
        const ps = sqlite.prepare(sql);
        const info = ps.run(...params);
        const changes = Number(info?.changes || 0);
        record(sql, params, 0, false, stats.origin);
        return { success: true, meta: { changes, last_row_id: Number(info?.lastInsertRowid || 0), rows_written: changes } };
      },
    };
    return stmt;
  }

  const db = {
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    async batch(stmts) {
      const arr = Array.isArray(stmts) ? stmts : [];
      stats.batchCalls++;
      if (arr.length > stats.maxBatchSize) {
        stats.maxBatchSize = arr.length;
        stats.maxBatchOrigin = stats.origin;
      }
      stats.batchSizes.push(arr.length);
      const out = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const s of arr) {
          const ps = sqlite.prepare(s._sql);
          const kind = classify(s._sql);
          if (kind === 'read') {
            const rows = ps.all(...s._params);
            record(s._sql, s._params, rows.length, true, stats.origin);
            out.push({ results: rows, success: true, meta: { rows_read: rows.length } });
          } else {
            const info = ps.run(...s._params);
            const changes = Number(info?.changes || 0);
            record(s._sql, s._params, 0, true, stats.origin);
            out.push({ success: true, meta: { changes, last_row_id: Number(info?.lastInsertRowid || 0), rows_written: changes } });
          }
        }
        sqlite.exec('COMMIT');
      } catch (e) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw e;
      }
      return out;
    },
  };

  function resetStats(origin = '') {
    return {
      origin,
      reads: 0,
      writes: 0,
      batchCalls: 0,
      maxBatchSize: 0,
      maxBatchOrigin: '',
      batchSizes: [],
      maxParams: 0,
      maxParamsSql: '',
      rowsReturned: 0,
      queries: [],
    };
  }

  return {
    db,
    getStats: () => stats,
    reset(origin = '') {
      const fresh = resetStats(origin);
      Object.assign(stats, fresh);
    },
    capturedSql,
  };
}

function createMockKv() {
  const store = new Map();
  const stats = { gets: 0, puts: 0, deletes: 0, lists: 0, listKeys: 0 };
  const kv = {
    store,
    stats,
    reset() {
      stats.gets = 0; stats.puts = 0; stats.deletes = 0; stats.lists = 0; stats.listKeys = 0;
    },
    async get(key, type) {
      stats.gets++;
      const v = store.get(key);
      if (v === undefined) return null;
      if (type === 'json') {
        try { return JSON.parse(v); } catch { return null; }
      }
      return v;
    },
    async put(key, val) {
      stats.puts++;
      store.set(key, typeof val === 'string' ? val : JSON.stringify(val));
    },
    async delete(key) {
      stats.deletes++;
      store.delete(key);
    },
    async list(opts = {}) {
      stats.lists++;
      const prefix = String(opts?.prefix || '');
      const keys = [];
      for (const k of store.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      stats.listKeys += keys.length;
      return { keys, list_complete: true, cursor: '' };
    },
  };
  return kv;
}

function createMockKedaiRoom(connectedClients) {
  const stats = { seqWrites: 0, broadcastCalls: 0, recipientsTotal: 0, events: [] };
  const rooms = new Map();

  function getRoom(name) {
    if (!rooms.has(name)) {
      const storageMap = new Map();
      const sockets = connectedClients.map((c) => ({
        _att: { ...c },
        _tags: [c.kode, c.role, c.nama],
        deserializeAttachment() { return this._att; },
        send(payloadStr) {
          stats.recipientsTotal++;
          const parsed = JSON.parse(payloadStr);
          stats.events.at(-1)?.recipients.push(`${c.role}:${c.nama}`);
        },
        close() {},
      }));
      const state = {
        storage: {
          async get(k) { return storageMap.get(k); },
          async put(k, v) {
            if (k === 'seq') stats.seqWrites++;
            storageMap.set(k, v);
          },
        },
        setWebSocketAutoResponse() {},
        blockConcurrencyWhile(fn) { return fn(); },
        getWebSockets() { return sockets; },
        getTags(ws) { return ws._tags || []; },
        acceptWebSocket() {},
      };
      const instance = new KedaiRoom(state, {});
      rooms.set(name, instance);
    }
    return rooms.get(name);
  }

  return {
    stats,
    reset() {
      stats.seqWrites = 0;
      stats.broadcastCalls = 0;
      stats.recipientsTotal = 0;
      stats.events = [];
    },
    namespace: {
      idFromName(name) { return String(name); },
      get(id) {
        const room = getRoom(String(id));
        return {
          async fetch(url, init) {
            const u = new URL(url);
            if (u.pathname === '/__internal/broadcast') {
              const body = JSON.parse(init?.body || '{}');
              stats.broadcastCalls++;
              stats.events.push({ type: body.type, roles: body.roles, recipients: [] });
            }
            return room.fetch(new Request(url, init));
          },
        };
      },
    },
  };
}

async function seedDatabase(sqlite, kv) {
  sqlite.exec(schemaSql);
  const now = new Date();
  const nowIso = now.toISOString();
  const kedai = 'KEDAI1';
  const kedai2 = 'KEDAI2';
  const bosPinHash = await hashPin('1234');
  const stafPinHash = await hashPin('1111');

  // Licenses (10 total, 2 owned by same email)
  const insLic = sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, '2028-12-31', ?, 'bulanan', ?, 5, 10, 5, 5, 9999, 9999, 1, 'aktif', ?, ?, ?)
  `);
  insLic.run('lic_1', kedai, 'Warung Audit 1', 'bos@audit.test', bosPinHash, 'RM 99', 'pro', '', nowIso, nowIso);
  insLic.run('lic_2', kedai2, 'Warung Audit Cabang', 'bos@audit.test', bosPinHash, 'RM 59', 'plus', kedai, nowIso, nowIso);
  for (let i = 3; i <= 10; i++) {
    insLic.run(`lic_${i}`, `KEDAI${i}`, `Warung Lain ${i}`, `other${i}@audit.test`, bosPinHash, 'RM 29', 'basic', '', nowIso, nowIso);
  }

  // Settings
  const insSet = sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  insSet.run('set_1', `tz_${kedai}`, JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), nowIso, nowIso);
  insSet.run('set_2', `mata_uang_${kedai}`, JSON.stringify({ simbol: 'RM', sen: '2' }), nowIso, nowIso);
  insSet.run('set_3', `pajak_${kedai}`, JSON.stringify({ aktif: true, nama: 'SST', persen: 6, service_aktif: true, service_persen: 10 }), nowIso, nowIso);
  insSet.run('set_4', `bahasa_${kedai}`, JSON.stringify({ bahasa: 'ms' }), nowIso, nowIso);
  insSet.run('set_5', `versi_menu_${kedai}`, JSON.stringify({ v: 3, updatedAt: nowIso }), nowIso, nowIso);
  insSet.run('set_6', `addons_${kedai}`, JSON.stringify({ grow: true, katalog: true }), nowIso, nowIso);
  insSet.run('set_7', `menu_opsi_${kedai}`, JSON.stringify({}), nowIso, nowIso);
  insSet.run('set_8', `tz_${kedai2}`, JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), nowIso, nowIso);
  for (let i = 3; i <= 10; i++) {
    insSet.run(`set_tz_${i}`, `tz_KEDAI${i}`, JSON.stringify({ tz: 'Asia/Jakarta' }), nowIso, nowIso);
  }
  insSet.run('set_pm_1', 'pay_meta_addon_REF1', JSON.stringify({ kode_warung: kedai }), nowIso, nowIso);
  insSet.run('set_pm_2', 'pay_meta_perpanjang_REF2', JSON.stringify({ kode_warung: kedai }), nowIso, nowIso);

  // Pengaturan
  const insPeng = sqlite.prepare('INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)');
  insPeng.run('peng_1', kedai, 'Warung Audit 1', 'Buka', nowIso, nowIso);
  insPeng.run('peng_2', kedai2, 'Warung Audit Cabang', 'Buka', nowIso, nowIso);

  // Dapurs (2)
  const insDap = sqlite.prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  insDap.run('dap_1', kedai, 'Dapur Makanan', nowIso, nowIso);
  insDap.run('dap_2', kedai, 'Dapur Minuman', nowIso, nowIso);

  // Mejas (15)
  const insMeja = sqlite.prepare('INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 15; i++) {
    insMeja.run(`meja_${i}`, kedai, `Meja ${i}`, nowIso, nowIso);
  }

  // Stafs (10: 2 kasir, 4 pelayan, 4 dapur)
  const insStaf = sqlite.prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  insStaf.run('staf_1', kedai, 'Kasir 1', 'kasir', stafPinHash, '', nowIso, nowIso);
  insStaf.run('staf_2', kedai, 'Kasir 2', 'kasir', stafPinHash, '', nowIso, nowIso);
  for (let i = 1; i <= 4; i++) {
    insStaf.run(`staf_p${i}`, kedai, `Pelayan ${i}`, 'pelayan', stafPinHash, '', nowIso, nowIso);
  }
  for (let i = 1; i <= 4; i++) {
    insStaf.run(`staf_d${i}`, kedai, `Dapur ${i}`, 'dapur', stafPinHash, i <= 2 ? 'Dapur Makanan' : 'Dapur Minuman', nowIso, nowIso);
  }

  // Bahan (15)
  const insBahan = sqlite.prepare('INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 15; i++) {
    insBahan.run(`bahan_${i}`, kedai, `Bahan ${i}`, i % 2 === 0 ? 'gram' : 'pcs', 5000, 10, nowIso, nowIso);
  }

  // Menus (100: 70 porsi + 30 resep)
  const insMenu = sqlite.prepare(`
    INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, ditandai_habis, tampil_sisa_katalog, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, 0, 1, ?, ?)
  `);
  const insRincian = sqlite.prepare(`
    INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (let i = 1; i <= 100; i++) {
    const isResep = i > 70;
    const dapur = i % 3 === 0 ? 'Dapur Minuman' : 'Dapur Makanan';
    const kategori = i % 3 === 0 ? 'Minuman' : 'Makanan';
    insMenu.run(`menu_${i}`, kedai, `Menu ${i}`, 1000 + i * 50, 500 + i * 20, dapur, kategori, isResep ? 0 : 50, isResep ? 'resep' : 'porsi', nowIso, nowIso);
    if (isResep) {
      // Every resep menu uses bahan_1 (shared across ALL 30 resep menus!) plus 2 rotating bahan
      const bA = 'bahan_1';
      const bB = `bahan_${((i - 70) % 14) + 2}`;
      const bC = `bahan_${(((i - 70) + 5) % 14) + 2}`;
      const bIds = Array.from(new Set([bA, bB, bC]));
      for (let j = 0; j < bIds.length; j++) {
        const bIdx = Number(bIds[j].split('_')[1]);
        const sat = bIdx % 2 === 0 ? 'gram' : 'pcs';
        insRincian.run(`rm_${i}_${j}`, kedai, `menu_${i}`, bIds[j], 10, sat, nowIso, nowIso);
      }
    }
  }
  // Cabang 2 minimal menu
  insMenu.run('menu_k2_1', kedai2, 'Menu Cabang', 1200, 600, 'Dapur Makanan', 'Makanan', 30, 'porsi', nowIso, nowIso);

  // Orders: 50 today + 500 historical over past 30 days
  const insOrd = sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Pelayan 1', 'Kasir 1', ?, ?, ?, ?)
  `);
  for (let i = 1; i <= 50; i++) {
    const t = new Date(now.getTime() - i * 60000).toISOString();
    const isTunggu = i <= 10;
    const isResep = i % 2 === 0;
    const menuId = isResep ? `menu_${71 + (i % 30)}` : `menu_${(i % 70) + 1}`;
    const menuName = isResep ? `Menu ${71 + (i % 30)}` : `Menu ${(i % 70) + 1}`;
    const status = isTunggu ? 'tunggu' : (i <= 20 ? 'baru' : (i <= 30 ? 'masak' : (i <= 35 ? 'siap' : (i <= 45 ? 'selesai' : 'batal'))));
    const meja = `Meja ${(i % 15) + 1}`;
    const grup = isTunggu && i <= 5 ? 'GRP1' : '';
    const items = grup ? JSON.stringify({ g: grup, tip: 'dine' }) : '';
    insOrd.run(`ord_today_${i}`, kedai, meja, menuName, menuId, 2, status, '1500', '3000', 1500, status === 'selesai' ? 'Tunai' : '', items, t, t);
  }
  for (let i = 1; i <= 500; i++) {
    const daysAgo = (i % 30) + 1;
    const t = new Date(now.getTime() - daysAgo * 86400000 - (i % 60) * 60000).toISOString();
    const meja = `Meja ${(i % 15) + 1}`;
    const status = i % 20 === 0 ? 'batal' : 'selesai';
    insOrd.run(`ord_hist_${i}`, kedai, meja, `Menu ${(i % 70) + 1}`, `menu_${(i % 70) + 1}`, 1, status, '1200', '1200', 1200, status === 'selesai' ? 'Tunai' : '', '', t, t);
  }
  // Cabang 2 orders today (5)
  for (let i = 1; i <= 5; i++) {
    const t = new Date(now.getTime() - i * 120000).toISOString();
    insOrd.run(`ord_k2_${i}`, kedai2, 'Meja 1', 'Menu Cabang', 'menu_k2_1', 1, 'selesai', '1200', '1200', 1200, 'Tunai', '', t, t);
  }

  // Pergerakan stok (150 rows)
  const insPs = sqlite.prepare(`
    INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at)
    VALUES (?, ?, ?, ?, 'jual', -1, 50, 49, 'Verifikasi', 'order', ?, 'kasir', 'Kasir 1', ?)
  `);
  for (let i = 1; i <= 150; i++) {
    const t = new Date(now.getTime() - i * 3600000).toISOString();
    insPs.run(`ps_${i}`, kedai, `menu_${(i % 70) + 1}`, i % 3 === 0 ? `bahan_${(i % 15) + 1}` : null, `ord_hist_${i}`, t);
  }

  // Logs (100 rows)
  const insLog = sqlite.prepare('INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= 100; i++) {
    const t = new Date(now.getTime() - i * 1800000).toISOString();
    insLog.run(`log_${i}`, kedai, i % 10 === 0 ? 'BAYAR_CEK' : 'VERIFIKASI_ORDER', 'detail', 'Kasir 1', 'tunggu', 'baru', t, t);
  }

  // Seed KV shop sessions (1 bos, 1 kasir, 2 pelayan, 2 dapur)
  const expiresAt = Date.now() + 7 * 86400000;
  const sessions = {
    bos: `${kedai}:bos_tok_1`,
    kasir: `${kedai}:kasir_tok_1`,
    pelayan1: `${kedai}:pelayan_tok_1`,
    pelayan2: `${kedai}:pelayan_tok_2`,
    dapur1: `${kedai}:dapur_tok_1`,
    dapur2: `${kedai}:dapur_tok_2`,
  };
  const sessMeta = [
    ['bos', sessions.bos, 'BOS', ''],
    ['kasir', sessions.kasir, 'Kasir 1', ''],
    ['pelayan', sessions.pelayan1, 'Pelayan 1', ''],
    ['pelayan', sessions.pelayan2, 'Pelayan 2', ''],
    ['dapur', sessions.dapur1, 'Dapur 1', 'Dapur Makanan'],
    ['dapur', sessions.dapur2, 'Dapur 2', 'Dapur Minuman'],
  ];
  for (const [peran, tok, nama, dapur] of sessMeta) {
    kv.store.set(`shop_sess:${tok}`, JSON.stringify({
      kode_warung: kedai, peran, nama, dapur, createdAt: Date.now(), expiresAt,
    }));
  }
  return { sessions, kedai, kedai2 };
}

async function run() {
  const sqlite = new DatabaseSync(':memory:');
  const d1 = createSqliteD1(sqlite);
  const kv = createMockKv();
  const connected = [
    { kode: 'KEDAI1', role: 'bos', nama: 'BOS' },
    { kode: 'KEDAI1', role: 'kasir', nama: 'Kasir 1' },
    { kode: 'KEDAI1', role: 'pelayan', nama: 'Pelayan 1' },
    { kode: 'KEDAI1', role: 'pelayan', nama: 'Pelayan 2' },
    { kode: 'KEDAI1', role: 'dapur', nama: 'Dapur 1' },
    { kode: 'KEDAI1', role: 'dapur', nama: 'Dapur 2' },
  ];
  const room = createMockKedaiRoom(connected);
  const { sessions, kedai } = await seedDatabase(sqlite, kv);

  const env = {
    DB: d1.db,
    ADMIN_KV: kv,
    KEDAI_ROOM: room.namespace,
    ADMIN_PASSWORD: 'secret-audit-password',
    RESEND_API_KEY: '',
  };

  async function callApi(label, pathName, body, token = '') {
    d1.reset(label);
    kv.reset();
    room.reset();
    const pending = [];
    const ctx = { waitUntil(p) { pending.push(Promise.resolve(p)); } };
    const headers = { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1' };
    if (token) headers['x-shop-token'] = token;
    const req = new Request(`https://audit.local${pathName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const res = await worker.fetch(req, env, ctx);
    await Promise.allSettled(pending);
    const text = await res.text();
    let jsonBody = null;
    try { jsonBody = JSON.parse(text); } catch {}
    const s = d1.getStats();
    const settingsQueries = s.queries.filter((q) => /FROM settings|INTO settings|UPDATE settings/i.test(q.sql));
    const tableCounts = {};
    for (const q of s.queries) {
      const m = q.sql.match(/\b(?:FROM|INTO|UPDATE)\s+"?([a-z_]+)"?/i);
      const t = m ? m[1] : '?';
      tableCounts[t] = (tableCounts[t] || 0) + 1;
    }
    return {
      label,
      status: res.status,
      ok: Boolean(jsonBody?.ok),
      bytes: text.length,
      reads: s.reads,
      writes: s.writes,
      batchCalls: s.batchCalls,
      maxBatchSize: s.maxBatchSize,
      batchSizes: s.batchSizes,
      maxParams: s.maxParams,
      maxParamsSql: s.maxParamsSql,
      rowsReturned: s.rowsReturned,
      settingsHits: settingsQueries.length,
      settingsKeys: settingsQueries.map((q) => `${q.sql} [${q.bound.join(',')}]`),
      kvGets: kv.stats.gets,
      kvLists: kv.stats.lists,
      kvPuts: kv.stats.puts,
      kvDeletes: kv.stats.deletes,
      seqWrites: room.stats.seqWrites,
      broadcastCalls: room.stats.broadcastCalls,
      recipientsTotal: room.stats.recipientsTotal,
      broadcastTypes: room.stats.events.map((e) => `${e.type}[${e.roles.join(',')}]->${e.recipients.length}`),
      tableCounts,
      jsonBody,
      queries: s.queries,
    };
  }

  const cutoff2d = new Date(Date.now() - 2 * 86400000).toISOString();
  const cutoff1d = new Date(Date.now() - 86400000).toISOString();
  const results = [];

  // 1. Order list polling variants
  results.push(await callApi('order/list (kasir/dapur/pelayan, cutoff 2h)', '/api/order/list', { kode_warung: kedai, cutoffIso: cutoff2d }, sessions.kasir));
  results.push(await callApi('order/list (bos, cutoff 2h)', '/api/order/list', { kode_warung: kedai, cutoffIso: cutoff2d }, sessions.bos));
  results.push(await callApi('order/ringkasan (bos, endIso 2h)', '/api/order/ringkasan', { kode_warung: kedai, endIso: cutoff2d }, sessions.bos));
  results.push(await callApi('order/list (bos, TANPA cutoff)', '/api/order/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('order/list (bos, full=true arsip/ekspor)', '/api/order/list', { kode_warung: kedai, full: true }, sessions.bos));
  results.push(await callApi('order/list (katalog Meja 1, cutoff 1h)', '/api/order/list', { kode_warung: kedai, source: 'katalog', meja: 'Meja 1', cutoffIso: cutoff1d }));

  // 2. Menu list variants
  results.push(await callApi('menu/list (katalog publik, 100 menu/30 resep)', '/api/menu/list', { kode_warung: kedai, source: 'katalog' }));
  results.push(await callApi('menu/list (kasir/bos staf)', '/api/menu/list', { kode_warung: kedai }, sessions.kasir));

  // 3. License check (login-pin runs near end so it does not revoke bos/kasir tokens)
  results.push(await callApi('license/check (cache MISS)', '/api/license/check', { kode_warung: kedai }));
  results.push(await callApi('license/check (cache HIT)', '/api/license/check', { kode_warung: kedai }));

  // 4. Semak pagi cek (belum cek hari ini vs sudah cek)
  results.push(await callApi('semak-pagi/cek (pertama hari ini)', '/api/semak-pagi/cek', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('semak-pagi/cek (kedua, sudah ditandai)', '/api/semak-pagi/cek', { kode_warung: kedai }, sessions.bos));

  // 5. Order create: katalog (porsi & resep) dan langsung (porsi & resep)
  const ordCatPorsi = await callApi('order/create (katalog, porsi)', '/api/order/create', {
    kode_warung: kedai, source: 'katalog',
    data: { meja: 'Meja 2', menu: 'Menu 1', menu_id: 'menu_1', qty: 2, status: 'tunggu', items: JSON.stringify({ g: 'GCAT1', tip: 'dine' }) },
  });
  results.push(ordCatPorsi);

  const ordCatResep = await callApi('order/create (katalog, resep)', '/api/order/create', {
    kode_warung: kedai, source: 'katalog',
    data: { meja: 'Meja 2', menu: 'Menu 71', menu_id: 'menu_71', qty: 1, status: 'tunggu', items: JSON.stringify({ g: 'GCAT2', tip: 'dine' }) },
  });
  results.push(ordCatResep);

  const ordDirectPorsi = await callApi('order/create (langsung kasir, porsi)', '/api/order/create', {
    kode_warung: kedai,
    data: { meja: 'Meja 3', menu: 'Menu 2', menu_id: 'menu_2', qty: 1, status: 'baru' },
  }, sessions.kasir);
  results.push(ordDirectPorsi);

  const ordDirectResep = await callApi('order/create (langsung kasir, resep)', '/api/order/create', {
    kode_warung: kedai,
    data: { meja: 'Meja 3', menu: 'Menu 72', menu_id: 'menu_72', qty: 1, status: 'baru' },
  }, sessions.kasir);
  results.push(ordDirectResep);

  // 6. Order update: verifikasi (porsi & resep) dan selesai
  const createdCatPorsiId = ordCatPorsi.jsonBody?.row?.id || ordCatPorsi.jsonBody?.id;
  const createdCatResepId = ordCatResep.jsonBody?.row?.id || ordCatResep.jsonBody?.id;
  const createdDirPorsiId = ordDirectPorsi.jsonBody?.row?.id || ordDirectPorsi.jsonBody?.id;

  results.push(await callApi('order/update verifikasi (tunggu->baru, porsi)', '/api/order/update', {
    kode_warung: kedai, id: createdCatPorsiId, data: { status: 'baru', kasir: 'Kasir 1' },
  }, sessions.kasir));

  results.push(await callApi('order/update verifikasi (tunggu->baru, resep bahan berbagi 30 menu!)', '/api/order/update', {
    kode_warung: kedai, id: createdCatResepId, data: { status: 'baru', kasir: 'Kasir 1' },
  }, sessions.kasir));

  results.push(await callApi('order/update selesai (->selesai)', '/api/order/update', {
    kode_warung: kedai, id: createdDirPorsiId, data: { status: 'selesai', bayar: 'Tunai', kasir: 'Kasir 1' },
  }, sessions.kasir));

  // 7. Verifikasi grup (5 items tunggu seeded as ord_today_1..5 with GRP1)
  results.push(await callApi('order/verifikasi-grup (5 item campuran porsi+resep)', '/api/order/verifikasi-grup', {
    kode_warung: kedai, meja: 'Meja 1', grup: 'GRP1',
    order_ids: ['ord_today_1', 'ord_today_2', 'ord_today_3', 'ord_today_4', 'ord_today_5'],
    kasir: 'Kasir 1',
  }, sessions.kasir));

  // 8. Dashboard Bos endpoints
  results.push(await callApi('bos: dapur/list', '/api/dapur/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: meja/list', '/api/meja/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: staf/list', '/api/staf/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: stok/list', '/api/stok/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: bahan/list', '/api/bahan/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: log/list', '/api/log/list', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: cabang/ringkasan (2 toko)', '/api/cabang/ringkasan', { kode_warung: kedai }, sessions.bos));
  results.push(await callApi('bos: grow/ringkasan', '/api/grow/ringkasan', { kode_warung: kedai }, sessions.bos));

  // 9. Admin overview & requests list (check full-table scans)
  kv.store.set('sess:admin_tok_1', JSON.stringify({ createdAt: Date.now(), expiresAt: Date.now() + 3600000 }));
  async function callAdmin(label, pathName, body = {}) {
    d1.reset(label); kv.reset(); room.reset();
    const pending = [];
    const ctx = { waitUntil(p) { pending.push(Promise.resolve(p)); } };
    const req = new Request(`https://audit.local${pathName}`, {
      method: pathName.includes('overview') || pathName.includes('requests/list') ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': 'admin_tok_1' },
      body: pathName.includes('overview') || pathName.includes('requests/list') ? undefined : JSON.stringify(body),
    });
    const res = await worker.fetch(req, env, ctx);
    await Promise.allSettled(pending);
    const text = await res.text();
    const s = d1.getStats();
    return { label, status: res.status, bytes: text.length, reads: s.reads, writes: s.writes, batchCalls: s.batchCalls, maxBatchSize: s.maxBatchSize, maxParams: s.maxParams, rowsReturned: s.rowsReturned, kvGets: kv.stats.gets };
  }
  const adminResults = [
    await callAdmin('admin/overview', '/api/admin/overview'),
    await callAdmin('admin/requests/list', '/api/admin/requests/list'),
  ];

  // 10. Stress test: menu/update (resep), rincian/atur (10 bahan), menu/contoh/pasang (clean shop?)
  results.push(await callApi('menu/update (resep, 1 menu)', '/api/menu/update', {
    kode_warung: kedai, id: 'menu_71', data: { harga: 2500 },
  }, sessions.bos));

  // Create a clean shop for menu/contoh/pasang measurement
  const nowIso = new Date().toISOString();
  sqlite.prepare(`INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at) VALUES ('lic_fresh','FRESH1','Fresh','f@a.test','h',1,'2028-12-31','RM 99','bulanan','pro',5,10,5,5,9999,9999,1,'aktif','',?,?)`).run(nowIso, nowIso);
  kv.store.set('shop_sess:FRESH1:bos', JSON.stringify({ kode_warung: 'FRESH1', peran: 'bos', nama: 'BOS', dapur: '', createdAt: Date.now(), expiresAt: Date.now() + 86400000 }));
  results.push(await callApi('menu/contoh/pasang (batch insert template)', '/api/menu/contoh/pasang', { kode_warung: 'FRESH1', bahasa: 'ms' }, 'FRESH1:bos'));

  // Test rincian/atur with 15 bahan (batch delete + 15 inserts + recalc)
  const rincian15 = [];
  for (let i = 1; i <= 15; i++) {
    rincian15.push({ bahan_id: `bahan_${i}`, qty: 5, satuan: i % 2 === 0 ? 'gram' : 'pcs' });
  }
  results.push(await callApi('rincian/atur (15 bahan)', '/api/rincian/atur', { kode_warung: kedai, menu_id: 'menu_71', rincian: rincian15 }, sessions.bos));

  // Test order/create with invalid/unmatched? No, valid order with varian to measure menu_opsi read
  sqlite.prepare('UPDATE settings SET value = ? WHERE "key" = ?').run(JSON.stringify({ menu_1: { varian: [{ nama: 'Jumbo', tambah: 300 }] } }), `menu_opsi_${kedai}`);
  results.push(await callApi('order/create (katalog, porsi + varian)', '/api/order/create', {
    kode_warung: kedai, source: 'katalog',
    data: { meja: 'Meja 2', menu: 'Menu 1', menu_id: 'menu_1', qty: 1, status: 'tunggu', items: JSON.stringify({ v: 'Jumbo' }) },
  }));

  // Login calls (run last because deleteMatchingShopSessions revokes matching sessions)
  results.push(await callApi('auth/login-pin (bos)', '/api/auth/login-pin', { kode_warung: kedai, peran: 'bos', pin: '1234' }));
  results.push(await callApi('auth/login-pin (staf kasir, 6 sesi KV aktif)', '/api/auth/login-pin', { kode_warung: kedai, peran: 'kasir', nama: 'Kasir 2', pin: '1111' }));

  // Run EXPLAIN QUERY PLAN on every unique SELECT/UPDATE/DELETE captured
  const eqpFindings = [];
  for (const [normSql, info] of d1.capturedSql.entries()) {
    if (normSql.startsWith('PRAGMA') || normSql.startsWith('ALTER') || normSql.startsWith('INSERT')) continue;
    try {
      const planRows = sqlite.prepare('EXPLAIN QUERY PLAN ' + normSql).all(...info.sampleParams);
      const details = planRows.map((r) => r.detail).join(' | ');
      const isScan = /\bSCAN\b/i.test(details) && !/COVERING INDEX/i.test(details);
      const hasTempBtree = /USE TEMP B-TREE/i.test(details);
      const hasKedai = /\bkedai\b|\bkode_warung\b|"key"/i.test(normSql);
      eqpFindings.push({
        sql: normSql,
        calls: info.calls,
        totalRows: info.totalRows,
        maxRows: info.maxRows,
        maxParams: info.maxParams,
        isScan,
        hasTempBtree,
        hasKedai,
        plan: details,
        origins: Array.from(info.origins).slice(0, 4),
      });
    } catch (e) {
      // ignore if e.g. missing param mismatch
    }
  }

  console.log('\n=== RINGKASAN PER ENDPOINT ===');
  console.log('Endpoint | Status | Baca | Tulis | Baris | Batch(max) | MaxParam | Settings | KV(G/L/P/D) | SeqW | Bcast | Penerima | Bytes');
  for (const r of results) {
    console.log([
      r.label, r.status, r.reads, r.writes, r.rowsReturned,
      `${r.batchCalls}(${r.maxBatchSize})`, r.maxParams, r.settingsHits,
      `${r.kvGets}/${r.kvLists}/${r.kvPuts}/${r.kvDeletes}`,
      r.seqWrites, r.broadcastCalls, r.recipientsTotal, r.bytes,
    ].join(' | '));
  }

  console.log('\n=== ADMIN ENDPOINTS ===');
  for (const r of adminResults) {
    console.log([r.label, r.status, `baca=${r.reads}`, `tulis=${r.writes}`, `baris=${r.rowsReturned}`, `batch=${r.batchCalls}(${r.maxBatchSize})`, `maxParam=${r.maxParams}`, `kvG=${r.kvGets}`, `bytes=${r.bytes}`].join(' | '));
  }

  console.log('\n=== DETAIL BROADCAST ===');
  for (const r of results) {
    if (r.broadcastCalls > 0 || r.seqWrites > 0) {
      console.log(`- ${r.label}: seqWrites=${r.seqWrites}, bcast=${r.broadcastCalls}, totalPenerima=${r.recipientsTotal}`);
      const summary = {};
      for (const t of r.broadcastTypes) summary[t] = (summary[t] || 0) + 1;
      console.log('  events:', summary);
    }
  }

  console.log('\n=== DETAIL SETTINGS READ/WRITE PER REQUEST ===');
  for (const r of results) {
    if (r.settingsHits > 1) {
      console.log(`- ${r.label}: ${r.settingsHits}x ->`, r.settingsKeys);
    }
  }

  console.log('\n=== DETAIL MAX BATCH & MAX PARAMS ===');
  const byBatch = [...results].sort((a, b) => b.maxBatchSize - a.maxBatchSize).slice(0, 6);
  for (const r of byBatch) {
    if (r.maxBatchSize > 0) console.log(`- ${r.label}: batchCalls=${r.batchCalls}, sizes=${JSON.stringify(r.batchSizes)}, maxParam=${r.maxParams} (${r.maxParamsSql})`);
  }

  console.log('\n=== EXPLAIN QUERY PLAN: SCAN / NO INDEX / TANPA WHERE KEDAI ===');
  for (const f of eqpFindings.filter((x) => x.isScan || x.hasTempBtree || !x.hasKedai)) {
    const flags = [
      f.isScan ? 'SCAN' : '',
      f.hasTempBtree ? 'TEMP_BTREE' : '',
      !f.hasKedai ? 'NO_KEDAI_WHERE' : '',
    ].filter(Boolean).join(',');
    console.log(`[${flags}] calls=${f.calls} maxRows=${f.maxRows} :: ${f.sql}`);
    console.log(`   PLAN: ${f.plan}`);
    console.log(`   FROM: ${f.origins.join('; ')}`);
  }

  // Also test specific suspect queries from worker.mjs & worker/*.mjs via EQP directly
  console.log('\n=== EXPLAIN QUERY PLAN: QUERY TAMBAHAN (LISENSI, GROW, ADMIN, STOK) ===');
  const extraEqp = [
    ['SELECT * FROM licenses WHERE LOWER(email_pembeli) = ? LIMIT 1', ['bos@audit.test']],
    ['SELECT * FROM licenses WHERE UPPER(induk_kode) = ? ORDER BY created_at ASC, id ASC', ['KEDAI1']],
    ['SELECT * FROM settings WHERE "key" LIKE ?', ['tz_%']],
    ['SELECT * FROM logs WHERE aksi LIKE ? ORDER BY created_at DESC LIMIT 150', ['BAYAR_%']],
    ['SELECT * FROM pergerakan_stok WHERE kedai = ? AND bahan_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50', ['KEDAI1', 'bahan_1']],
    ['SELECT * FROM rincian_menu WHERE kedai = ? AND bahan_id = ?', ['KEDAI1', 'bahan_1']],
    ['SELECT * FROM orders WHERE kedai = ?', ['KEDAI1']],
    ['SELECT * FROM orders WHERE kedai = ? AND created_at >= ?', ['KEDAI1', cutoff2d]],
    ['SELECT * FROM orders WHERE kedai = ? AND meja = ? AND created_at >= ?', ['KEDAI1', 'Meja 1', cutoff1d]],
    ['SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = ? ORDER BY created_at ASC', ['KEDAI1', 'Meja 1', 'tunggu']],
    ['SELECT * FROM orders WHERE kedai = ? AND status = ? AND created_at >= ? AND created_at < ?', ['KEDAI1', 'selesai', cutoff2d, new Date().toISOString()]],
    ['SELECT * FROM otp_codes WHERE LOWER(email) = ? LIMIT 1', ['bos@audit.test']],
    ['SELECT * FROM menus WHERE kedai = ? ORDER BY nama ASC', ['KEDAI1']],
    ['SELECT * FROM addon_requests ORDER BY created_at DESC', []],
    ['SELECT * FROM perpanjang_requests ORDER BY created_at DESC', []],
    ['SELECT * FROM grow_saran WHERE kedai = ? AND status = ? AND diputuskan_pada > ?', ['KEDAI1', 'diabaikan', cutoff2d]],
  ];
  for (const [sql, params] of extraEqp) {
    try {
      const planRows = sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params);
      console.log(`SQL: ${sql}`);
      console.log(`  PLAN: ${planRows.map((r) => r.detail).join(' | ')}`);
    } catch (e) {
      console.log(`SQL ERROR: ${sql} -> ${e.message}`);
    }
  }

  // Dashboard bos total calculation
  const bosDashLabels = [
    'bos: dapur/list', 'menu/list (kasir/bos staf)', 'bos: meja/list', 'bos: staf/list',
    'order/list (bos, cutoff 2h)', 'order/ringkasan (bos, endIso 2h)', 'semak-pagi/cek (pertama hari ini)',
  ];
  const bosSum = results.filter((r) => bosDashLabels.includes(r.label)).reduce((acc, r) => ({
    reads: acc.reads + r.reads, writes: acc.writes + r.writes, rows: acc.rows + r.rowsReturned, bytes: acc.bytes + r.bytes,
  }), { reads: 0, writes: 0, rows: 0, bytes: 0 });
  console.log('\n=== TOTAL LOAD DASHBOARD BOS (mode=all + cutoff 2h + ringkasan + semak-pagi) ===');
  console.log(bosSum);

  // Check if bos laporan harian calls extra endpoint
  console.log('\n=== DETAIL TABEL PER ENDPOINT PENTING ===');
  for (const r of results.filter((x) => /verifikasi|create|grow|cabang|menu\/list|semak-pagi|order\/list|order\/ringkasan/.test(x.label))) {
    console.log(`- ${r.label}: tables=`, JSON.stringify(r.tableCounts));
  }

  console.log('\n=== PERBANDINGAN SEBELUM vs SESUDAH (BROADCAST MENU GABUNGAN) ===');
  const baseline = [
    { label: 'order/create (langsung kasir, resep)', before: { reads: 13, rows: 419, seqWrites: 91, recipients: 186 } },
    { label: 'order/update verifikasi (tunggu->baru, resep bahan berbagi 30 menu!)', before: { reads: 9, rows: 413, seqWrites: 92, recipients: 187 } },
    { label: 'order/verifikasi-grup (5 item campuran porsi+resep)', before: { reads: 17, rows: 421, seqWrites: 105, recipients: 229 } },
    { label: 'order/update verifikasi (tunggu->baru, porsi)', before: { reads: 9, rows: 413, seqWrites: 5, recipients: 13 } },
  ];
  for (const b of baseline) {
    const r = results.find((x) => x.label === b.label);
    if (!r) continue;
    console.log(`- ${b.label}: baca ${b.before.reads}->${r.reads} | baris ${b.before.rows}->${r.rowsReturned} | seqWrites ${b.before.seqWrites}->${r.seqWrites} | penerimaWS ${b.before.recipients}->${r.recipientsTotal}`);
  }

  sqlite.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
