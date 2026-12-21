import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';

function makeD1WithStats(sqlite, stats) {
  function track(sql, rows) {
    const t = String(sql || '').trim();
    if (/^\s*(SELECT|PRAGMA|WITH)/i.test(t)) {
      stats.reads += 1;
      stats.rowsRead += rows;
    } else {
      stats.writes += 1;
    }
  }
  function prepare(sql) {
    let bound = [];
    const stmt = {
      bind(...params) {
        bound = params.map((p) => (p === undefined ? null : p));
        return stmt;
      },
      async all() {
        const results = sqlite.prepare(sql).all(...bound);
        track(sql, results.length);
        return { success: true, results };
      },
      async first(col) {
        const row = sqlite.prepare(sql).get(...bound) || null;
        track(sql, row ? 1 : 0);
        return col && row ? row[col] : row;
      },
      async run() {
        const info = sqlite.prepare(sql).run(...bound);
        track(sql, 0);
        return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
      },
      _sql: sql,
    };
    return stmt;
  }
  return {
    prepare,
    async batch(stmts) {
      stats.batchCalls += 1;
      const out = [];
      for (const st of stmts) {
        if (/^\s*(SELECT|PRAGMA|WITH)/i.test(st._sql)) out.push(await st.all());
        else out.push(await st.run());
      }
      return out;
    },
  };
}

function resetStats(s) {
  s.reads = 0; s.writes = 0; s.rowsRead = 0; s.batchCalls = 0;
}

async function callWorker(env, path, body, token, extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers['X-Shop-Token'] = token;
  const req = new Request('https://kasirmudah.test' + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const text = await res.text();
  return { status: res.status, bytes: Buffer.byteLength(text, 'utf8'), json: JSON.parse(text) };
}

async function run() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const nowIso = new Date().toISOString();
  const bulanIni = nowIso.slice(0, 7);

  // Seed 5 branches for the same owner email with mixed timezones, currencies & arsip rekap_bulanan
  const branches = [
    { kode: 'CBG1', tz: 'Asia/Jakarta', mu: { simbol: 'Rp', sen: '0' }, arsip: 10000 },
    { kode: 'CBG2', tz: 'Asia/Kuala_Lumpur', mu: { simbol: 'RM', sen: '2' }, arsip: 25 },
    { kode: 'CBG3', tz: 'Asia/Jakarta', mu: { simbol: 'Rp', sen: '0' }, arsip: 0 },
    { kode: 'CBG4', tz: 'Asia/Singapore', mu: { simbol: 'S$', sen: '2' }, arsip: 0 },
    { kode: 'CBG5', tz: 'Asia/Kuala_Lumpur', mu: { simbol: 'RM', sen: '2' }, arsip: 15.5 },
  ];
  const insLic = sqlite.prepare(`INSERT INTO licenses (id, kode_warung, email_pembeli, nama_warung, paket, tier, periode, status, aktif, katalog, pin_bos, sampai_tanggal, induk_kode, created_at, updated_at)
    VALUES (?, ?, 'owner@multi.local', ?, 'Pro', 'RM 99', 'bulanan', 'Aktif', 1, 1, 'plain:1234', '2099-12-31', ?, ?, ?)`);
  const insSet = sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`);
  const insMenu = sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, ditandai_habis, tampil_sisa_katalog, created_at, updated_at)
    VALUES (?, ?, ?, ?, 1000, 'Dapur 1', 'Makanan', 10, 0, '', 'porsi', 0, 1, ?, ?)`);
  const insOrd = sqlite.prepare(`INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, harga, total, diskon, status, items, created_at, updated_at)
    VALUES (?, ?, 'Meja 1', ?, ?, ?, ?, ?, 0, ?, '{}', ?, ?)`);

  branches.forEach((b, i) => {
    insLic.run(`lic_${i}`, b.kode, `Cabang ${i + 1}`, i === 0 ? '' : 'CBG1', nowIso, nowIso);
    insSet.run(`s_tz_${i}`, `tz_${b.kode}`, JSON.stringify({ tz: b.tz }), nowIso, nowIso);
    insSet.run(`s_mu_${i}`, `mata_uang_${b.kode}`, JSON.stringify(b.mu), nowIso, nowIso);
    if (b.arsip > 0) {
      insSet.run(`s_rk_${i}`, `rekap_bulanan_${b.kode}`, JSON.stringify({ [bulanIni]: { omset: b.arsip, order: 2 } }), nowIso, nowIso);
    }
    insMenu.run(`m_${b.kode}_1`, b.kode, `Menu ${b.kode}`, (i + 1) * 1000, nowIso, nowIso);
    insOrd.run(`ord_done_${b.kode}_1`, b.kode, `Menu ${b.kode}`, `m_${b.kode}_1`, 2, (i + 1) * 1000, (i + 1) * 2000, 'selesai', nowIso, nowIso);
    // Test total=0 fallback to menu price
    insOrd.run(`ord_done_${b.kode}_2`, b.kode, `Menu ${b.kode}`, `m_${b.kode}_1`, 1, (i + 1) * 1000, 0, 'selesai', nowIso, nowIso);
  });

  // Also seed 5 tunggu orders for tolak-grup, 5 for webhook/payment, and 1 other-shop order for 403 check
  const tolakIds = [];
  const whIds = [];
  for (let i = 1; i <= 5; i++) {
    const tid = `ord_tolak_${i}`;
    tolakIds.push(tid);
    insOrd.run(tid, 'CBG1', 'Menu CBG1', 'm_CBG1_1', 1, 1000, 1000, 'tunggu', nowIso, nowIso);
    const wid = `ord_wh_${i}`;
    whIds.push(wid);
    insOrd.run(wid, 'CBG1', 'Menu CBG1', 'm_CBG1_1', 1, 1000, 1000, 'tunggu', nowIso, nowIso);
  }
  insOrd.run('ord_other_shop', 'CBG2', 'Menu CBG2', 'm_CBG2_1', 1, 2000, 2000, 'tunggu', nowIso, nowIso);

  // Seed 6 menus for semak-pagi/simpan
  const semakUpdates = [];
  for (let i = 1; i <= 6; i++) {
    const mid = `m_semak_${i}`;
    insMenu.run(mid, 'CBG1', `Menu Semak ${i}`, 5000, nowIso, nowIso);
    semakUpdates.push({ menu_id: mid, stok: 20 + i });
  }

  const kvStore = new Map();
  kvStore.set('shop_sess:tok_bos', JSON.stringify({ kode_warung: 'CBG1', peran: 'bos', nama: 'BOS', dapur: '', createdAt: Date.now(), expiresAt: Date.now() + 86400000 }));
  const mockKv = {
    async get(k, type) { if (!kvStore.has(k)) return null; const v = kvStore.get(k); return type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { kvStore.set(k, String(v)); },
    async delete(k) { kvStore.delete(k); },
    async list() { return { keys: [], list_complete: true }; },
  };
  const stats = { reads: 0, writes: 0, rowsRead: 0, batchCalls: 0 };
  const env = { DB: makeD1WithStats(sqlite, stats), ADMIN_KV: mockKv, PAYMENT_WEBHOOK_SECRET: 'wh_secret_test' };

  // 1. cabang/ringkasan (5 branches): 3 (licenses) + 3 (settings IN, menus IN, orders IN) = 6 reads total (vs 28 reads before!)
  resetStats(stats);
  const cbgRes = await callWorker(env, '/api/cabang/ringkasan', { kode_warung: 'CBG1' }, 'tok_bos');
  assert.equal(cbgRes.status, 200, JSON.stringify(cbgRes.json));
  assert.equal(cbgRes.json.jumlah_toko, 5);
  assert.equal(stats.reads, 6, `Expected 6 reads for 5-branch cabang/ringkasan, got ${stats.reads}`);
  for (let i = 0; i < branches.length; i++) {
    const b = branches[i];
    const row = cbgRes.json.toko.find((t) => t.kode_warung === b.kode);
    assert.ok(row, `Missing branch ${b.kode}`);
    const expectedHari = (i + 1) * 3000;
    assert.equal(row.omzet_hari_ini, expectedHari, `Hari omzet mismatch for ${b.kode}`);
    assert.equal(row.omzet_bulan_ini, expectedHari + b.arsip, `Bulan omzet mismatch for ${b.kode}`);
    assert.equal(row.arsip_bulan_ini, b.arsip);
    assert.equal(row.zona_waktu, b.tz);
    assert.equal(row.simbol, b.mu.simbol);
  }
  const cbgStats = { ...stats };

  // 2. tolak-grup (5 items): 1 batch pre-fetch + 1 batch post-fetch = 2 reads total (vs 10 reads before!)
  resetStats(stats);
  const tolakRes = await callWorker(env, '/api/order/tolak-grup', { kode_warung: 'CBG1', order_ids: tolakIds, sebab: 'Pelanggan batal' }, 'tok_bos');
  assert.equal(tolakRes.status, 200, JSON.stringify(tolakRes.json));
  assert.equal(tolakRes.json.rejectedIds.length, 5);
  assert.equal(tolakRes.json.rows.length, 5);
  assert.equal(stats.reads, 2, `Expected 2 reads for 5-item tolak-grup, got ${stats.reads}`);
  const tolakStats = { ...stats };

  // 2b. Cross-shop 403 check on tolak-grup
  const crossTolak = await callWorker(env, '/api/order/tolak-grup', { kode_warung: 'CBG1', order_ids: ['ord_other_shop'] }, 'tok_bos');
  assert.equal(crossTolak.status, 403);

  // 3. semak-pagi/simpan (6 touched menus): 0 per-menu getD1RowById queries after allMenusNow!
  resetStats(stats);
  const semakRes = await callWorker(env, '/api/semak-pagi/simpan', { kode_warung: 'CBG1', porsi: semakUpdates }, 'tok_bos');
  assert.equal(semakRes.status, 200, JSON.stringify(semakRes.json));
  const semakStats = { ...stats };
  assert.ok(semakStats.reads <= 9, `Expected no N+1 menu reads in semak-pagi/simpan (got ${semakStats.reads})`);

  // 4. webhook/payment (5 orderIds): 1 batch pre-fetch SELECT + batched UPDATEs
  resetStats(stats);
  const whRes = await callWorker(env, '/api/webhook/payment', {
    status_pembayaran: 'paid',
    orderIds: whIds,
    kode_warung: 'CBG1',
    payment_ref: 'PAY-BATCH-1',
  }, '', { 'x-webhook-secret': 'wh_secret_test' });
  assert.equal(whRes.status, 200, JSON.stringify(whRes.json));
  assert.equal(whRes.json.promotedCount, 5);
  const whStats = { ...stats };

  sqlite.close();
  console.log('N+1 BATCH TEST PASSED:', JSON.stringify({
    cabangRingkasan5Toko: cbgStats,
    tolakGrup5Item: tolakStats,
    semakPagiSimpan6Menu: semakStats,
    webhookPayment5Order: whStats,
  }, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
