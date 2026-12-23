#!/usr/bin/env node
// scripts/seed-local-e2e.mjs
// Seed satu kedai uji unik ke database D1 LOKAL (--local) untuk Playwright E2E.
// TIDAK PERNAH menggunakan --remote dan tidak pernah menyentuh warung-1 production.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const out = { persistTo: '.wrangler-e2e', outputSql: '', printEnv: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--remote') {
      throw new Error('DITOLAK: script ini hanya boleh jalan ke D1 --local, tidak pernah --remote.');
    }
    if (a === '--persist-to' && argv[i + 1]) {
      out.persistTo = argv[++i];
    } else if (a === '--output-sql' && argv[i + 1]) {
      out.outputSql = argv[++i];
    } else if (a === '--print-env') {
      out.printEnv = true;
    }
  }
  return out;
}

function sqlQuote(v) {
  return "'" + String(v ?? '').replace(/'/g, "''") + "'";
}

function randomCode4() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(4);
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[bytes[i] % chars.length];
  return s;
}

function randomPin4() {
  const n = crypto.randomInt(1000, 10000);
  return String(n);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const workerPath = path.join(root, 'worker', 'auth.mjs');
  const workerMod = await import(pathToFileURL(workerPath).href);
  if (typeof workerMod.hashPin !== 'function') {
    throw new Error('hashPin tidak ditemukan di worker/auth.mjs.');
  }

  const tokoPath = path.join(root, 'worker', 'toko.mjs');
  const tokoMod = await import(pathToFileURL(tokoPath).href);
  if (typeof tokoMod.buildNewShopSettingsEntries !== 'function') {
    throw new Error('buildNewShopSettingsEntries tidak ditemukan di worker/toko.mjs.');
  }
  const rawNegara = String(process.env.E2E_NEGARA || '').trim();
  const negaraSeed = (rawNegara ? tokoMod.normalizeNegaraKode(rawNegara) : tokoMod.DEFAULT_SHOP_NEGARA) || '';
  if (!negaraSeed) {
    throw new Error('E2E_NEGARA tidak valid (hanya MY atau ID).');
  }

  const runTag = (process.env.E2E_RUN_TAG || crypto.randomBytes(3).toString('hex')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'E2E1';
  const kode = (process.env.KODE_WARUNG_TEST || `KM-E2E${randomCode4()[0]}-${randomCode4()}`).trim().toUpperCase();
  const pinBos = (process.env.PIN_BOS_TEST || randomPin4()).trim();
  if (!/^\d{4}$/.test(pinBos)) {
    throw new Error('PIN_BOS_TEST harus 4 angka.');
  }

  const now = new Date().toISOString();
  const expDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const licId = 'lic_e2e_' + runTag.toLowerCase();
  const pgId = 'pg_e2e_' + runTag.toLowerCase();
  const namaWarung = `Warung Uji E2E ${runTag}`;
  const emailUji = `e2e-${runTag.toLowerCase()}@example.invalid`;
  const pinBosHash = await workerMod.hashPin(pinBos);
  const settingEntries = tokoMod.buildNewShopSettingsEntries(kode, negaraSeed, {}, now);
  const settingSqlLines = settingEntries.map((entry, idx) => {
    const sid = `set_e2e_${runTag.toLowerCase()}_${idx + 1}`;
    return `INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (${[
      sqlQuote(sid),
      sqlQuote(entry.key),
      sqlQuote(JSON.stringify(entry.value)),
      sqlQuote(now),
      sqlQuote(now),
    ].join(', ')});`;
  });

  const sql = [
    '-- Data seed sementara untuk Playwright E2E lokal (bukan production)',
    `INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at) VALUES (${[
      sqlQuote(licId),
      sqlQuote(kode),
      sqlQuote(namaWarung),
      sqlQuote(emailUji),
      sqlQuote(pinBosHash),
      '1',
      sqlQuote(expDate),
      sqlQuote('TRIAL'),
      sqlQuote('bulanan'),
      sqlQuote(''),
      '5',
      '10',
      '5',
      '5',
      '999999',
      '999999',
      '1',
      sqlQuote('aktif'),
      sqlQuote(''),
      sqlQuote(now),
      sqlQuote(now),
    ].join(', ')});`,
    `INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (${[
      sqlQuote(pgId),
      sqlQuote(kode),
      sqlQuote(namaWarung),
      sqlQuote('Buka'),
      sqlQuote(''),
      sqlQuote(''),
      '1',
      sqlQuote('08:00 - 22:00'),
      sqlQuote(''),
      sqlQuote(''),
      sqlQuote(''),
      sqlQuote(''),
      sqlQuote(now),
      sqlQuote(now),
    ].join(', ')});`,
    ...settingSqlLines,
    '',
  ].join('\n');

  if (args.outputSql) {
    fs.writeFileSync(args.outputSql, sql, 'utf8');
  } else {
    const tmpFile = path.join(os.tmpdir(), `km-e2e-seed-${runTag}-${Date.now()}.sql`);
    fs.writeFileSync(tmpFile, sql, 'utf8');
    try {
      const wranglerArgs = [
        '--yes',
        'wrangler',
        'd1',
        'execute',
        'warung-1',
        '--local',
        '--persist-to',
        args.persistTo,
        '--file',
        tmpFile,
      ];
      execFileSync('npx', wranglerArgs, { stdio: 'inherit' });
    } finally {
      try { fs.unlinkSync(tmpFile); } catch (_) {}
    }
  }

  if (process.env.GITHUB_ACTIONS === 'true') {
    console.log(`::add-mask::${pinBos}`);
  }
  if (process.env.GITHUB_ENV) {
    const lines = [
      `KODE_WARUNG_TEST=${kode}`,
      `PIN_BOS_TEST=${pinBos}`,
      `E2E_RUN_TAG=${runTag}`,
      '',
    ].join('\n');
    fs.appendFileSync(process.env.GITHUB_ENV, lines, 'utf8');
  }
  if (args.printEnv) {
    console.log(JSON.stringify({ kode, runTag }));
  } else {
    console.log(`Seed lokal siap: KODE_WARUNG_TEST=${kode}, E2E_RUN_TAG=${runTag} (PIN disamarkan)`);
  }
}

main().catch((err) => {
  console.error('Seed lokal gagal:', err && err.message ? err.message : err);
  process.exit(1);
});
