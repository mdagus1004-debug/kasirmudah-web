// tests/paket-cron-terpisah.test.js
// Tes Paket CRON-TERPISAH:
// 1. Konstanta BACKUP_DAILY_CRON === '0 19 * * *' dan GROW_NIGHTLY_CRON === '0 18 * * *'
// 2. Cron '0 * * * *' hanya menjalankan pengingat wajib_manual, tidak Grow, tidak backup
// 3. Cron '0 18 * * *' menjalankan Grow dan pengingat wajib_manual, tidak backup
// 4. Cron '0 19 * * *' menjalankan backup dan pengingat wajib_manual, tidak Grow
// 5. Cron tidak dikenal/karangan hanya menjalankan pengingat wajib_manual, tidak Grow, tidak backup

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { GROW_NIGHTLY_CRON } from '../worker/grow.mjs';
import { BACKUP_DAILY_CRON } from '../worker/backup.mjs';
import { PAYMENT_STATUS, WAJIB_MANUAL_REMINDER_MS, savePaymentMeta } from '../worker/pembayaran.mjs';
import { formatYmdInTz } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeSqliteD1(sqlite, sqlLog) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) { return makeStmt(sql, args); },
      async all() {
        sqlLog.push(String(sql));
        return { success: true, results: sqlite.prepare(sql).all(...params), meta: { changes: 0 } };
      },
      async first(colName) {
        sqlLog.push(String(sql));
        const row = sqlite.prepare(sql).get(...params);
        if (!row) return null;
        return colName !== undefined ? row[colName] : row;
      },
      async run() {
        sqlLog.push(String(sql));
        const info = sqlite.prepare(sql).run(...params);
        return {
          success: true,
          results: [],
          meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
        };
      },
    };
  }
  return {
    prepare(sql) { return makeStmt(sql, []); },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          out.push(upper.startsWith('SELECT') || upper.startsWith('PRAGMA') ? await s.all() : await s.run());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) {
      sqlLog.push(String(sql));
      sqlite.exec(sql);
      return { success: true };
    },
  };
}

async function runScheduledScenario(cronValue, reqId) {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
  sqlite.exec(schemaSql);
  const sqlLog = [];
  const DB = makeSqliteD1(sqlite, sqlLog);

  let backupBucketCalls = 0;
  const telegramSent = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url || '');
    if (u.includes('api.telegram.org')) {
      let body = {};
      try { body = JSON.parse(String(init.body || '{}')); } catch (_) {}
      telegramSent.push({ url: u, body });
      return new Response(JSON.stringify({ ok: true, result: { message_id: telegramSent.length } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return origFetch(url, init);
  };

  try {
    const env = {
      DB,
      TELEGRAM_BOT_TOKEN: 'tg-token-cron-test',
      TELEGRAM_CHAT_ID: '123456789',
      BACKUP_BUCKET: {
        async head() { backupBucketCalls += 1; return { key: 'daily/exists.sql.gz', size: 10 }; },
        async get() { backupBucketCalls += 1; return null; },
        async put() { backupBucketCalls += 1; return {}; },
        async delete() { backupBucketCalls += 1; },
      },
    };

    const oldIso = new Date(Date.now() - WAJIB_MANUAL_REMINDER_MS - 60000).toISOString();
    const todayMy = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await DB.prepare(
      'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)'
    ).bind(reqId, 'KM-CRON', 'cron@test.local', 'RM 29 Bulanan', PAYMENT_STATUS.WAITING_VERIFICATION, todayMy, oldIso, oldIso).run();
    await savePaymentMeta(env, 'perpanjang', reqId, {
      reqId,
      type: 'perpanjang',
      nomor_pesanan: 'KM-' + reqId,
      kode_warung: 'KM-CRON',
      paket: 'RM 29 Bulanan',
      harga_paket: 29,
      mata_uang: 'MYR',
      status: PAYMENT_STATUS.WAITING_VERIFICATION,
      wajib_manual: true,
      wajib_manual_alasan: 'nominal tidak cocok',
      wajib_manual_sejak: oldIso,
      pengingat_manual_dikirim_pada: '',
      pengingat_manual_sent: false,
    });

    // Reset log setelah setup
    sqlLog.length = 0;

    const waits = [];
    const ctx = { waitUntil(p) { waits.push(Promise.resolve(p).catch(() => {})); } };
    await worker.scheduled({ cron: cronValue, scheduledTime: Date.now() }, env, ctx);
    await Promise.all(waits);

    const reminderSent = telegramSent.some((m) =>
      String(m.body?.text || '').includes('PENGINGAT - PERLU VERIFIKASI MANUAL') &&
      String(m.body?.text || '').includes(reqId)
    );
    const growRan = sqlLog.some((s) => s.includes('SELECT * FROM licenses WHERE aktif = 1'));
    const backupLogs = sqlite.prepare("SELECT aksi FROM logs WHERE aksi LIKE 'BACKUP_%'").all();
    const backupRan = backupBucketCalls > 0 || backupLogs.length > 0;

    return { reminderSent, growRan, backupRan, backupBucketCalls, backupLogs: backupLogs.map((r) => r.aksi) };
  } finally {
    globalThis.fetch = origFetch;
    sqlite.close();
  }
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  PASS:', name);
  } catch (err) {
    failed++;
    console.error('  FAIL:', name, '\n   ', err.stack || err.message);
  }
}

console.log('=== Paket CRON-TERPISAH ===');

await test('1. Konstanta cron eksplisit sejajar: GROW_NIGHTLY_CRON dan BACKUP_DAILY_CRON', async () => {
  assert.equal(GROW_NIGHTLY_CRON, '0 18 * * *');
  assert.equal(BACKUP_DAILY_CRON, '0 19 * * *');
});

await test("2. Cron '0 * * * *' hanya menjalankan pengingat, tidak Grow, tidak backup", async () => {
  const res = await runScheduledScenario('0 * * * *', 'cron_hourly_1');
  assert.equal(res.reminderSent, true, 'Pengingat wajib_manual harus jalan');
  assert.equal(res.growRan, false, 'Grow nightly tidak boleh jalan pada cron tiap jam');
  assert.equal(res.backupRan, false, 'Backup tidak boleh jalan pada cron tiap jam');
});

await test("3. Cron '0 18 * * *' menjalankan Grow dan pengingat, tidak backup", async () => {
  const res = await runScheduledScenario('0 18 * * *', 'cron_grow_1');
  assert.equal(res.reminderSent, true, 'Pengingat wajib_manual harus jalan');
  assert.equal(res.growRan, true, 'Grow nightly harus jalan pada 0 18 * * *');
  assert.equal(res.backupRan, false, 'Backup tidak boleh jalan pada 0 18 * * *');
});

await test("4. Cron '0 19 * * *' menjalankan backup dan pengingat, tidak Grow", async () => {
  const res = await runScheduledScenario('0 19 * * *', 'cron_backup_1');
  assert.equal(res.reminderSent, true, 'Pengingat wajib_manual harus jalan');
  assert.equal(res.growRan, false, 'Grow nightly tidak boleh jalan pada 0 19 * * *');
  assert.equal(res.backupRan, true, 'Backup harus jalan pada 0 19 * * *');
});

await test("5. Cron tidak dikenal/karangan hanya menjalankan pengingat, tidak Grow, tidak backup", async () => {
  const res = await runScheduledScenario('15 3 * * 1', 'cron_unknown_1');
  assert.equal(res.reminderSent, true, 'Pengingat wajib_manual harus jalan');
  assert.equal(res.growRan, false, 'Grow nightly tidak boleh jalan pada cron karangan');
  assert.equal(res.backupRan, false, 'Backup tidak boleh jalan pada cron karangan');
});

console.log(`HASIL paket-cron-terpisah: ${passed}/${passed + failed} lulus`);
if (failed > 0) process.exit(1);
