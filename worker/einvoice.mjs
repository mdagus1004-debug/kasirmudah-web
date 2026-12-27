// worker/einvoice.mjs - e-Invoice readiness (no external LHDN/Coretax API calls)
// Covers: shop tax identity (MY/ID), immutable sequential receipt numbers, buyer e-Invoice flag,
// Malaysia > RM 10,000 mandatory flag, monthly recap & safe CSV export, and MY day 1-7 reminder.
import { makeRowIdSafe, formatYmdInTz, addDaysYmd, localWallTimeToUtcIso, parseJsonSafe, roundSen } from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';
import { getShopNegara, getShopTimezone, getShopCurrency, isEinvoiceJenisAllowedForNegara } from './toko.mjs';
import { validateMalaysiaTin, validateIndonesiaNpwp, ensureMyInvoisTables } from './einvoice-myinvois.mjs';
import { requireAddonFeature } from './lisensi.mjs';

const MY_EINVOICE_THRESHOLD_SEN = 1000000; // RM 10.000,00 (di atas RM 10.000 wajib e-Invoice)
const EINVOICE_PAJAK_PREFIX = 'einvoice_pajak_';
const _einvoiceTablesReady = new WeakSet();
const _antrianTablesReady = new WeakSet();

function formatNoStruk(seq) {
  const n = Math.max(1, Math.floor(Number(seq) || 0));
  return 'STR-' + String(n).padStart(6, '0');
}

function formatNoAntrian(tipe, seq) {
  const t = String(tipe || '').trim().toUpperCase() === 'T' ? 'T' : 'D';
  const n = Math.max(1, Math.floor(Number(seq) || 0));
  return t + '-' + String(n).padStart(2, '0');
}

function resolveTipeAntrian(orderRow) {
  if (!orderRow || typeof orderRow !== 'object') return 'D';
  const meta = parseJsonSafe(orderRow.items, null);
  const tipMeta = meta && typeof meta === 'object' ? String(meta.tip || '').trim().toLowerCase() : '';
  if (tipMeta === 'takeaway') return 'T';
  if (tipMeta === 'dine') return 'D';
  const tipCol = String(orderRow.tipe || '').trim().toLowerCase();
  if (tipCol === 'takeaway') return 'T';
  if (String(orderRow.saluran || '').trim()) return 'T';
  if (/^(take\s*away|bungkus)$/i.test(String(orderRow.meja || '').trim())) return 'T';
  return 'D';
}

function isValidBulan(str) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(str || '').trim());
}

function getPreviousBulan(ym) {
  if (!isValidBulan(ym)) return '';
  const [yStr, mStr] = ym.split('-');
  let y = Number(yStr);
  let m = Number(mStr) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

function getNextBulan(ym) {
  if (!isValidBulan(ym)) return '';
  const [yStr, mStr] = ym.split('-');
  let y = Number(yStr);
  let m = Number(mStr) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

function sanitizeText(raw, maxLen) {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function normalizePembeliData(raw) {
  const obj = typeof raw === 'string' ? parseJsonSafe(raw, {}) : (raw && typeof raw === 'object' ? raw : {});
  const nama = sanitizeText(obj.nama ?? obj.name, 120);
  const taxId = sanitizeText(obj.tax_id ?? obj.tin ?? obj.npwp ?? obj.tin_npwp, 40);
  const alamat = sanitizeText(obj.alamat ?? obj.address, 250);
  const hp = sanitizeText(obj.hp ?? obj.phone ?? obj.tel, 30);
  return { nama, tax_id: taxId, alamat, hp };
}

function normalizePajakIdentitas(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const myRaw = (obj.my && typeof obj.my === 'object') ? obj.my : obj;
  const idRaw = (obj.id && typeof obj.id === 'object') ? obj.id : obj;
  return {
    my: {
      tin: sanitizeText(myRaw.tin ?? myRaw.my_tin, 40),
      ssm_brn: sanitizeText(myRaw.ssm_brn ?? myRaw.ssm ?? myRaw.brn ?? myRaw.my_ssm_brn, 40),
      sst_no: sanitizeText(myRaw.sst_no ?? myRaw.sst ?? myRaw.my_sst_no, 40),
      msic_code: sanitizeText(myRaw.msic_code ?? myRaw.msic ?? myRaw.my_msic_code, 20),
      business_activity_desc: sanitizeText(myRaw.business_activity_desc ?? myRaw.business_activity ?? myRaw.keterangan_usaha ?? myRaw.my_business_activity_desc, 200),
      alamat: sanitizeText(myRaw.alamat ?? myRaw.supplier_address ?? myRaw.address ?? myRaw.my_alamat, 250),
    },
    id: {
      npwp: sanitizeText(idRaw.npwp ?? idRaw.id_npwp, 40),
      pkp: Boolean(idRaw.pkp === true || idRaw.pkp === 1 || idRaw.pkp === '1' || idRaw.pkp === 'true' || idRaw.status_pkp === 'pkp'),
    },
  };
}

function isMalaysiaWajibEinvoice(negara, totalSen) {
  return String(negara || '').trim().toUpperCase() === 'MY' && Math.round(Number(totalSen) || 0) > MY_EINVOICE_THRESHOLD_SEN;
}

function computeEinvoiceReminderState({ negara, todayYmd, lastMonthDownloaded }) {
  const safeNegara = String(negara || '').trim().toUpperCase();
  const safeToday = String(todayYmd || '').trim();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(safeToday) ? Number(safeToday.slice(8, 10)) : 0;
  const bulanSekarang = /^\d{4}-\d{2}-\d{2}$/.test(safeToday) ? safeToday.slice(0, 7) : '';
  const bulanLalu = getPreviousBulan(bulanSekarang);
  const inWindow = day >= 1 && day <= 7;
  const downloaded = Boolean(lastMonthDownloaded);
  const show = safeNegara === 'MY' && inWindow && Boolean(bulanLalu) && !downloaded;
  return {
    show,
    negara: safeNegara,
    today: safeToday,
    day,
    in_window: inWindow,
    bulan_lalu: bulanLalu,
    downloaded,
    downloaded_at: lastMonthDownloaded || '',
  };
}

async function ensureEinvoiceTables(env) {
  if (!env || !env.DB) return;
  if (_einvoiceTablesReady.has(env.DB)) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS struk_counter (
      kedai TEXT PRIMARY KEY,
      last_no INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE TABLE IF NOT EXISTS einvoice_struk_ref (
      kedai TEXT NOT NULL,
      checkout_key TEXT NOT NULL,
      no_struk TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (kedai, checkout_key)
    )`,
    `CREATE TABLE IF NOT EXISTS einvoice_rekap_log (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      bulan TEXT NOT NULL,
      downloaded_at TEXT NOT NULL,
      oleh_nama TEXT NOT NULL DEFAULT '',
      UNIQUE (kedai, bulan)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_einvoice_rekap_log_kedai ON einvoice_rekap_log (kedai, bulan)`,
  ];
  for (const sql of ddl) {
    await env.DB.prepare(sql).run();
  }
  _einvoiceTablesReady.add(env.DB);
}

async function getEinvoicePajakConfig(env, kedai) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const negaraInfo = await getShopNegara(env, cleanKode);
  let stored = {};
  if (cleanKode && env?.DB) {
    try {
      const row = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', [EINVOICE_PAJAK_PREFIX + cleanKode]);
      if (row && row.value) {
        const parsed = parseJsonSafe(row.value, {});
        if (parsed && typeof parsed === 'object') stored = parsed;
      }
    } catch (_) {}
  }
  const normalized = normalizePajakIdentitas(stored);
  const taxCheck = negaraInfo.negara === 'ID'
    ? validateIndonesiaNpwp(normalized.id.npwp)
    : validateMalaysiaTin(normalized.my.tin);
  const taxIdWarning = (!taxCheck.ok) ? {
    valid: false,
    code: taxCheck.code || 'INVALID_TAX_ID',
    field: negaraInfo.negara === 'ID' ? 'npwp' : 'tin',
    value: taxCheck.value,
    message: taxCheck.error,
  } : null;
  return {
    kedai: cleanKode,
    negara: negaraInfo.negara,
    nama_negara: negaraInfo.nama_negara,
    pajak_identitas: normalized,
    tax_id_warning: taxIdWarning,
    ambang_wajib_my_sen: MY_EINVOICE_THRESHOLD_SEN,
    ambang_wajib_my: MY_EINVOICE_THRESHOLD_SEN / 100,
    updated_at: String(stored.updated_at || ''),
  };
}

async function allocateNextNoStruk(env, kedai, checkoutKey = '', now = new Date().toISOString()) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  if (!cleanKode || !env?.DB) return '';
  await ensureEinvoiceTables(env);
  const cleanKey = sanitizeText(checkoutKey, 80);

  if (cleanKey) {
    const existingRef = await d1First(
      env,
      'einvoice_struk_ref',
      'SELECT no_struk FROM einvoice_struk_ref WHERE kedai = ? AND checkout_key = ? LIMIT 1',
      [cleanKode, cleanKey]
    );
    if (existingRef && existingRef.no_struk) {
      return String(existingRef.no_struk);
    }
  }

  // Atomic monotonic increment per shop (compatible with D1 & SQLite without RETURNING)
  const batchRes = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO struk_counter (kedai, last_no, updated_at) VALUES (?, 0, ?)').bind(cleanKode, now),
    env.DB.prepare('UPDATE struk_counter SET last_no = last_no + 1, updated_at = ? WHERE kedai = ?').bind(now, cleanKode),
    env.DB.prepare('SELECT last_no FROM struk_counter WHERE kedai = ? LIMIT 1').bind(cleanKode),
  ]);
  const seqRows = batchRes && batchRes[2] && Array.isArray(batchRes[2].results) ? batchRes[2].results : [];
  let seq = seqRows.length ? Number(seqRows[0].last_no) : 0;
  if (!Number.isFinite(seq) || seq < 1) {
    const fb = await d1First(env, 'struk_counter', 'SELECT last_no FROM struk_counter WHERE kedai = ? LIMIT 1', [cleanKode]);
    seq = Number(fb && fb.last_no) || 1;
  }
  const noStruk = formatNoStruk(seq);

  if (cleanKey) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO einvoice_struk_ref (kedai, checkout_key, no_struk, created_at) VALUES (?, ?, ?, ?)'
    ).bind(cleanKode, cleanKey, noStruk, now).run();
    const savedRef = await d1First(
      env,
      'einvoice_struk_ref',
      'SELECT no_struk FROM einvoice_struk_ref WHERE kedai = ? AND checkout_key = ? LIMIT 1',
      [cleanKode, cleanKey]
    );
    if (savedRef && savedRef.no_struk) {
      return String(savedRef.no_struk);
    }
  }

  return noStruk;
}

async function ensureAntrianTables(env) {
  if (!env || !env.DB) return;
  if (_antrianTablesReady.has(env.DB)) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS antrian_counter (
      kedai TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      tipe TEXT NOT NULL CHECK (tipe IN ('D', 'T')),
      last_no INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (kedai, tanggal, tipe)
    )`
  ).run();
  try {
    const infoRes = await env.DB.prepare('PRAGMA table_info(orders)').all();
    const cols = new Set(
      ((infoRes && Array.isArray(infoRes.results)) ? infoRes.results : [])
        .map((r) => String((r && r.name) || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (cols.size > 0 && !cols.has('no_antrian')) {
      try {
        await env.DB.prepare("ALTER TABLE orders ADD COLUMN no_antrian TEXT NOT NULL DEFAULT ''").run();
      } catch (alterErr) {
        if (!/duplicate column/i.test(String((alterErr && alterErr.message) || ''))) throw alterErr;
      }
    }
  } catch (err) {
    if (!/no such table/i.test(String((err && err.message) || ''))) {
      console.warn('ensureAntrianTables pragma orders:', err && err.message);
    }
  }
  _antrianTablesReady.add(env.DB);
}

async function allocateNextNoAntrian(env, kode, tipe = 'D', tanggal = '') {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env?.DB) return '';
  const cleanTipe = String(tipe || '').trim().toUpperCase() === 'T' ? 'T' : 'D';
  let cleanTanggal = String(tanggal || '').trim();
  if (!isValidYmd(cleanTanggal)) {
    const tz = await getShopTimezone(env, cleanKode);
    cleanTanggal = formatYmdInTz(new Date(), tz);
  }
  await ensureAntrianTables(env);
  const now = new Date().toISOString();

  // Penambahan berurutan atomik per (warung, tanggal, tipe) — meniru pola allocateNextNoStruk
  const batchRes = await env.DB.batch([
    env.DB.prepare(
      'INSERT OR IGNORE INTO antrian_counter (kedai, tanggal, tipe, last_no, updated_at) VALUES (?, ?, ?, 0, ?)'
    ).bind(cleanKode, cleanTanggal, cleanTipe, now),
    env.DB.prepare(
      'UPDATE antrian_counter SET last_no = last_no + 1, updated_at = ? WHERE kedai = ? AND tanggal = ? AND tipe = ?'
    ).bind(now, cleanKode, cleanTanggal, cleanTipe),
    env.DB.prepare(
      'SELECT last_no FROM antrian_counter WHERE kedai = ? AND tanggal = ? AND tipe = ? LIMIT 1'
    ).bind(cleanKode, cleanTanggal, cleanTipe),
  ]);
  const seqRows = batchRes && batchRes[2] && Array.isArray(batchRes[2].results) ? batchRes[2].results : [];
  let seq = seqRows.length ? Number(seqRows[0].last_no) : 0;
  if (!Number.isFinite(seq) || seq < 1) {
    const fb = await d1First(
      env,
      'antrian_counter',
      'SELECT last_no FROM antrian_counter WHERE kedai = ? AND tanggal = ? AND tipe = ? LIMIT 1',
      [cleanKode, cleanTanggal, cleanTipe]
    );
    seq = Number(fb && fb.last_no) || 1;
  }
  return formatNoAntrian(cleanTipe, seq);
}

function escapeSqlLikePattern(raw) {
  return String(raw || '').replace(/[\\%_]/g, '\\$&');
}

async function assignNoAntrianForOrders(env, kode, orderRows, opts = {}) {
  const result = new Map();
  const cleanKode = String(kode || '').trim().toUpperCase();
  const rows = Array.isArray(orderRows) ? orderRows.filter((r) => r && (r.id || r.$id)) : [];
  if (!cleanKode || !rows.length || !env?.DB) return result;
  await ensureAntrianTables(env);

  let cleanTanggal = String((opts && opts.tanggal) || '').trim();
  if (!isValidYmd(cleanTanggal)) {
    const tz = (opts && opts.tz) || await getShopTimezone(env, cleanKode);
    cleanTanggal = formatYmdInTz(new Date(), tz);
  }

  const groups = new Map();
  for (const r of rows) {
    const oid = String(r.id || r.$id || '').trim();
    const meta = parseJsonSafe(r.items, null);
    const grupId = meta && typeof meta === 'object' ? String(meta.g || '').trim().slice(0, 40) : '';
    const gKey = grupId ? ('g:' + grupId) : ('id:' + oid);
    if (!groups.has(gKey)) groups.set(gKey, { grupId, items: [] });
    groups.get(gKey).items.push({ row: r, id: oid });
  }

  for (const group of groups.values()) {
    let existingNo = '';
    for (const entry of group.items) {
      const cur = String(entry.row.no_antrian || '').trim();
      if (cur) {
        existingNo = cur;
        break;
      }
    }
    if (!existingNo && group.grupId) {
      try {
        const likeVal = '%' + escapeSqlLikePattern('"g":"' + group.grupId + '"') + '%';
        const peerRows = await d1All(
          env,
          'orders',
          "SELECT no_antrian, items FROM orders WHERE kedai = ? AND no_antrian != '' AND items LIKE ? ESCAPE '\\' LIMIT 20",
          [cleanKode, likeVal]
        );
        for (const p of peerRows) {
          const pMeta = parseJsonSafe(p.items, null);
          const pGrup = pMeta && typeof pMeta === 'object' ? String(pMeta.g || '').trim() : '';
          const pNo = String(p.no_antrian || '').trim();
          if (pGrup === group.grupId && pNo) {
            existingNo = pNo;
            break;
          }
        }
      } catch (_) {}
    }

    let finalNo = existingNo;
    if (!finalNo) {
      const tipe = group.items.some((entry) => resolveTipeAntrian(entry.row) === 'T') ? 'T' : 'D';
      finalNo = await allocateNextNoAntrian(env, cleanKode, tipe, cleanTanggal);
    }
    for (const entry of group.items) {
      const ownNo = String(entry.row.no_antrian || '').trim();
      result.set(entry.id, ownNo || finalNo);
    }
  }

  return result;
}


async function applyEinvoiceOnOrderFinish(env, {
  kedai,
  orderId,
  existingNoStruk = '',
  checkoutKey = '',
  totalSen = 0,
  pajakSen = 0,
  pajakLabel = '',
  pajakPersen = 0,
  einvoiceMinta = undefined,
  einvoicePembeli = undefined,
  now = new Date().toISOString(),
}) {
  if (!env?.DB || !kedai || !orderId) return null;
  const cleanKode = String(kedai).trim().toUpperCase();
  const safeExisting = String(existingNoStruk || '').trim();
  const noStruk = safeExisting || await allocateNextNoStruk(env, cleanKode, checkoutKey, now);
  if (!noStruk) return null;

  const negaraInfo = await getShopNegara(env, cleanKode);
  const safePajakSen = Math.max(0, Math.round(Number(pajakSen) || 0));
  const safePajakLabel = sanitizeText(pajakLabel, 20);
  const safePajakPersen = Math.max(0, Number(pajakPersen) || 0);
  const isWajibSingle = isMalaysiaWajibEinvoice(negaraInfo.negara, totalSen);

  const setParts = ['no_struk = ?', 'pajak_sen = ?', 'pajak_label = ?', 'pajak_persen = ?'];
  const vals = [noStruk, safePajakSen, safePajakLabel, safePajakPersen];

  if (isWajibSingle) {
    setParts.push('einvoice_wajib = 1');
  }

  if (einvoiceMinta === true || einvoiceMinta === 1 || einvoiceMinta === '1') {
    const pembeli = normalizePembeliData(einvoicePembeli);
    setParts.push('einvoice_minta = 1', 'einvoice_pembeli_json = ?');
    vals.push(JSON.stringify(pembeli));
  }

  vals.push(orderId, cleanKode);
  await d1Run(env, `UPDATE orders SET ${setParts.join(', ')} WHERE id = ? AND kedai = ?`, vals);

  // Re-evaluate mandatory MY > RM 10,000 threshold across the entire receipt sharing this no_struk
  let receiptTotalSen = Math.round(Number(totalSen) || 0);
  let wajib = isWajibSingle ? 1 : 0;
  if (negaraInfo.negara === 'MY') {
    const sameStrukRows = await d1All(
      env,
      'orders',
      'SELECT id, total FROM orders WHERE kedai = ? AND no_struk = ?',
      [cleanKode, noStruk]
    );
    let sumSen = 0;
    for (const r of sameStrukRows) {
      sumSen += Math.max(0, Math.round((Number(r.total) || 0) * 100));
    }
    if (sumSen > 0) receiptTotalSen = sumSen;
    if (isMalaysiaWajibEinvoice(negaraInfo.negara, receiptTotalSen)) {
      wajib = 1;
      await d1Run(
        env,
        'UPDATE orders SET einvoice_wajib = 1 WHERE kedai = ? AND no_struk = ?',
        [cleanKode, noStruk]
      );
    }
  }

  return { no_struk: noStruk, einvoice_wajib: wajib, receipt_total_sen: receiptTotalSen };
}

async function handleEinvoiceConfigGet(env, auth) {
  const cfg = await getEinvoicePajakConfig(env, auth.kode);
  return { ok: true, status: 200, ...cfg };
}

async function handleEinvoiceConfigSave(env, auth, body = {}) {
  const cleanKode = auth.kode;
  const negaraInfo = await getShopNegara(env, cleanKode);
  const reqJenis = sanitizeText(body?.jenis ?? body?.template ?? body?.einvoice_jenis, 40).toLowerCase();
  if (reqJenis && !isEinvoiceJenisAllowedForNegara(reqJenis, negaraInfo.negara)) {
    return {
      ok: false,
      status: 400,
      code: 'EINVOICE_NEGARA_MISMATCH',
      error: `Jenis e-Invoice "${reqJenis}" tidak diizinkan untuk warung ${negaraInfo.negara}.`,
    };
  }

  const incomingMy = (body?.my && typeof body.my === 'object') ? body.my : null;
  const incomingId = (body?.id && typeof body.id === 'object') ? body.id : null;
  const hasNonEmptyMyFields = Boolean(
    (incomingMy && (
      sanitizeText(incomingMy.tin, 40) ||
      sanitizeText(incomingMy.ssm_brn ?? incomingMy.ssm ?? incomingMy.brn, 40) ||
      sanitizeText(incomingMy.sst_no ?? incomingMy.sst, 40) ||
      sanitizeText(incomingMy.msic_code ?? incomingMy.msic, 20) ||
      sanitizeText(incomingMy.business_activity_desc ?? incomingMy.business_activity ?? incomingMy.keterangan_usaha, 200) ||
      sanitizeText(incomingMy.alamat ?? incomingMy.supplier_address ?? incomingMy.address, 250)
    )) ||
    sanitizeText(body?.tin, 40) ||
    sanitizeText(body?.ssm_brn, 40) ||
    sanitizeText(body?.sst_no, 40) ||
    sanitizeText(body?.msic_code, 20) ||
    sanitizeText(body?.business_activity_desc, 200)
  );
  const hasNonEmptyIdFields = Boolean(
    (incomingId && (
      sanitizeText(incomingId.npwp, 40) ||
      incomingId.pkp === true || incomingId.pkp === 1 || incomingId.pkp === '1' || incomingId.pkp === 'true'
    )) ||
    sanitizeText(body?.npwp, 40) ||
    body?.pkp === true || body?.pkp === 1 || body?.pkp === '1' || body?.pkp === 'true'
  );

  if (negaraInfo.negara === 'ID' && hasNonEmptyMyFields) {
    return {
      ok: false,
      status: 400,
      code: 'EINVOICE_NEGARA_MISMATCH',
      error: 'Konfigurasi e-Invoice Malaysia (MyInvois) tidak diizinkan untuk warung Indonesia (ID).',
    };
  }
  if (negaraInfo.negara === 'MY' && hasNonEmptyIdFields) {
    return {
      ok: false,
      status: 400,
      code: 'EINVOICE_NEGARA_MISMATCH',
      error: 'Konfigurasi e-Invoice Indonesia (Coretax) tidak diizinkan untuk warung Malaysia (MY).',
    };
  }

  const prevRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [EINVOICE_PAJAK_PREFIX + cleanKode]).catch(() => null);
  const prevParsed = prevRow && prevRow.value ? parseJsonSafe(prevRow.value, {}) : {};
  const prevNorm = normalizePajakIdentitas(prevParsed);

  const nextObj = {
    my: negaraInfo.negara === 'MY'
      ? (incomingMy ? {
          tin: sanitizeText(incomingMy.tin, 40),
          ssm_brn: sanitizeText(incomingMy.ssm_brn ?? incomingMy.ssm ?? incomingMy.brn, 40),
          sst_no: sanitizeText(incomingMy.sst_no ?? incomingMy.sst, 40),
          msic_code: (incomingMy.msic_code !== undefined || incomingMy.msic !== undefined)
            ? sanitizeText(incomingMy.msic_code ?? incomingMy.msic, 20)
            : prevNorm.my.msic_code,
          business_activity_desc: (incomingMy.business_activity_desc !== undefined || incomingMy.business_activity !== undefined || incomingMy.keterangan_usaha !== undefined)
            ? sanitizeText(incomingMy.business_activity_desc ?? incomingMy.business_activity ?? incomingMy.keterangan_usaha, 200)
            : prevNorm.my.business_activity_desc,
          alamat: (incomingMy.alamat !== undefined || incomingMy.supplier_address !== undefined || incomingMy.address !== undefined)
            ? sanitizeText(incomingMy.alamat ?? incomingMy.supplier_address ?? incomingMy.address, 250)
            : prevNorm.my.alamat,
        } : {
          tin: body?.tin !== undefined ? sanitizeText(body.tin, 40) : prevNorm.my.tin,
          ssm_brn: body?.ssm_brn !== undefined ? sanitizeText(body.ssm_brn, 40) : prevNorm.my.ssm_brn,
          sst_no: body?.sst_no !== undefined ? sanitizeText(body.sst_no, 40) : prevNorm.my.sst_no,
          msic_code: body?.msic_code !== undefined ? sanitizeText(body.msic_code, 20) : prevNorm.my.msic_code,
          business_activity_desc: body?.business_activity_desc !== undefined ? sanitizeText(body.business_activity_desc, 200) : prevNorm.my.business_activity_desc,
          alamat: body?.alamat !== undefined ? sanitizeText(body.alamat, 250) : prevNorm.my.alamat,
        })
      : prevNorm.my,
    id: negaraInfo.negara === 'ID'
      ? (incomingId ? {
          npwp: sanitizeText(incomingId.npwp, 40),
          pkp: Boolean(incomingId.pkp === true || incomingId.pkp === 1 || incomingId.pkp === '1' || incomingId.pkp === 'true'),
        } : {
          npwp: body?.npwp !== undefined ? sanitizeText(body.npwp, 40) : prevNorm.id.npwp,
          pkp: body?.pkp !== undefined ? Boolean(body.pkp === true || body.pkp === 1 || body.pkp === '1' || body.pkp === 'true') : prevNorm.id.pkp,
        })
      : prevNorm.id,
    updated_at: new Date().toISOString(),
  };

  // Validasi format TIN Malaysia / NPWP Indonesia saat pemilik menyimpan (hanya validasi format lokal)
  if (negaraInfo.negara === 'ID') {
    const npwpCheck = validateIndonesiaNpwp(nextObj.id.npwp);
    if (!npwpCheck.ok) {
      return { ok: false, status: 400, error: npwpCheck.error, code: npwpCheck.code };
    }
    nextObj.id.npwp = npwpCheck.value;
  } else {
    const tinCheck = validateMalaysiaTin(nextObj.my.tin);
    if (!tinCheck.ok) {
      return { ok: false, status: 400, error: tinCheck.error, code: tinCheck.code };
    }
    nextObj.my.tin = tinCheck.value;
  }

  const key = EINVOICE_PAJAK_PREFIX + cleanKode;
  const valStr = JSON.stringify(nextObj);
  if (prevRow && prevRow.id) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, nextObj.updated_at, prevRow.id]);
  } else {
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, valStr, nextObj.updated_at, nextObj.updated_at]);
  }

  return {
    ok: true,
    status: 200,
    kedai: cleanKode,
    negara: negaraInfo.negara,
    nama_negara: negaraInfo.nama_negara,
    pajak_identitas: { my: nextObj.my, id: nextObj.id },
    ambang_wajib_my_sen: MY_EINVOICE_THRESHOLD_SEN,
    ambang_wajib_my: MY_EINVOICE_THRESHOLD_SEN / 100,
    updated_at: nextObj.updated_at,
  };
}

async function handleEinvoiceTandai(env, auth, body = {}) {
  const cleanKode = auth.kode;
  const noStrukParam = sanitizeText(body?.no_struk, 40);
  const rawIds = Array.isArray(body?.order_ids)
    ? body.order_ids
    : (body?.order_id || body?.id ? [body.order_id || body.id] : []);
  const orderIds = Array.from(new Set(rawIds.map((x) => sanitizeText(x, 80)).filter(Boolean)));

  if (!noStrukParam && !orderIds.length) {
    return { ok: false, status: 400, error: 'order_ids atau no_struk wajib diisi.' };
  }

  const minta = body?.minta === undefined ? true : Boolean(body.minta === true || body.minta === 1 || body.minta === '1' || body.minta === 'true');
  const pembeli = minta ? normalizePembeliData(body?.pembeli || body) : { nama: '', tax_id: '', alamat: '', hp: '' };
  if (minta && !pembeli.nama) {
    return { ok: false, status: 400, error: 'Nama pembeli wajib diisi untuk permintaan e-Invoice.' };
  }

  let targetRows = [];
  if (noStrukParam) {
    targetRows = await d1All(env, 'orders', 'SELECT id, kedai, no_struk FROM orders WHERE kedai = ? AND no_struk = ?', [cleanKode, noStrukParam]);
  } else {
    const ph = orderIds.map(() => '?').join(', ');
    targetRows = await d1All(env, 'orders', `SELECT id, kedai, no_struk FROM orders WHERE kedai = ? AND id IN (${ph})`, [cleanKode, ...orderIds]);
  }

  if (!targetRows.length) {
    return { ok: false, status: 404, error: 'Order atau struk tidak ditemukan.' };
  }

  // Also include sibling rows sharing the same non-empty no_struk so a receipt flag stays consistent
  const strukSet = new Set(targetRows.map((r) => String(r.no_struk || '').trim()).filter(Boolean));
  const targetIdSet = new Set(targetRows.map((r) => String(r.id)));
  const now = new Date().toISOString();
  const pembeliJson = minta ? JSON.stringify(pembeli) : '';
  const stmts = [];

  for (const id of targetIdSet) {
    stmts.push(
      env.DB.prepare('UPDATE orders SET einvoice_minta = ?, einvoice_pembeli_json = ?, updated_at = ? WHERE id = ? AND kedai = ?')
        .bind(minta ? 1 : 0, pembeliJson, now, id, cleanKode)
    );
  }
  for (const st of strukSet) {
    stmts.push(
      env.DB.prepare('UPDATE orders SET einvoice_minta = ?, einvoice_pembeli_json = ?, updated_at = ? WHERE kedai = ? AND no_struk = ?')
        .bind(minta ? 1 : 0, pembeliJson, now, cleanKode, st)
    );
  }
  await env.DB.batch(stmts);

  return {
    ok: true,
    status: 200,
    minta,
    pembeli: minta ? pembeli : null,
    no_struk_list: Array.from(strukSet),
    order_ids: Array.from(targetIdSet),
  };
}

async function handleEinvoiceRekap(env, auth, body = {}) {
  await ensureEinvoiceTables(env);
  const cleanKode = auth.kode;
  const [tz, negaraInfo, cfg, currency] = await Promise.all([
    getShopTimezone(env, cleanKode),
    getShopNegara(env, cleanKode),
    getEinvoicePajakConfig(env, cleanKode),
    getShopCurrency(env, cleanKode),
  ]);

  const todayYmd = formatYmdInTz(new Date(), tz);
  const bulanRaw = String(body?.bulan || '').trim();
  const bulan = bulanRaw || todayYmd.slice(0, 7);
  if (!isValidBulan(bulan)) {
    return { ok: false, status: 400, error: 'Format bulan tidak valid (gunakan YYYY-MM).' };
  }

  const lastDayBulan = addDaysYmd(getNextBulan(bulan) + '-01', -1);
  const cutoff45Ymd = addDaysYmd(todayYmd, -45);
  if (lastDayBulan && cutoff45Ymd && lastDayBulan < cutoff45Ymd) {
    const gate = await requireAddonFeature(env, cleanKode, 'laporan', 'Laporan Lanjutan', tz);
    if (!gate.ok) return gate;
  }

  const startYmd = bulan + '-01';
  const nextMonthStartYmd = getNextBulan(bulan) + '-01';
  const startIso = new Date(Date.parse(localWallTimeToUtcIso(startYmd, 0, 0, 0, 0, tz)) - 24 * 3600000).toISOString();
  const endIso = new Date(Date.parse(localWallTimeToUtcIso(nextMonthStartYmd, 0, 0, 0, 0, tz)) + 24 * 3600000).toISOString();

  const [ordersRaw, logRow] = await Promise.all([
    d1All(
      env,
      'orders',
      `SELECT id, meja, menu, qty, total, bayar, status, lunas_at, created_at,
              no_struk, pajak_sen, pajak_label, pajak_persen,
              einvoice_minta, einvoice_wajib, einvoice_pembeli_json, mata_uang
       FROM orders
       WHERE kedai = ? AND status = 'selesai'
         AND COALESCE(NULLIF(lunas_at, ''), created_at) >= ?
         AND COALESCE(NULLIF(lunas_at, ''), created_at) < ?
       ORDER BY COALESCE(NULLIF(lunas_at, ''), created_at) ASC, id ASC`,
      [cleanKode, startIso, endIso]
    ),
    d1First(env, 'einvoice_rekap_log', 'SELECT downloaded_at, oleh_nama FROM einvoice_rekap_log WHERE kedai = ? AND bulan = ? LIMIT 1', [cleanKode, bulan]).catch(() => null),
  ]);

  const receiptMap = new Map();
  for (const o of ordersRaw) {
    const ts = String(o.lunas_at || o.created_at || '');
    if (!ts) continue;
    const tgl = formatYmdInTz(ts, tz);
    if (tgl.slice(0, 7) !== bulan) continue;

    const noStruk = String(o.no_struk || '').trim();
    const key = noStruk ? ('S:' + noStruk) : ('O:' + String(o.id || ''));
    let grp = receiptMap.get(key);
    if (!grp) {
      grp = {
        no_struk: noStruk || ('ORD-' + String(o.id || '').slice(0, 8)),
        is_legacy_no_struk: !noStruk,
        tanggal: tgl,
        waktu: ts,
        meja: String(o.meja || ''),
        bayar: String(o.bayar || ''),
        mata_uang: String(o.mata_uang || '').trim().toUpperCase() || currency,
        total_sen: 0,
        pajak_sen: 0,
        pajak_label: String(o.pajak_label || negaraInfo.preset.pajak_label || ''),
        pajak_persen: Number(o.pajak_persen) || 0,
        einvoice_minta: 0,
        einvoice_wajib: 0,
        pembeli: null,
        item_count: 0,
        order_ids: [],
        ringkas_item: [],
      };
      receiptMap.set(key, grp);
    }
    grp.total_sen += Math.max(0, Math.round((Number(o.total) || 0) * 100));
    grp.pajak_sen += Math.max(0, Math.round(Number(o.pajak_sen) || 0));
    if (!grp.pajak_label && o.pajak_label) grp.pajak_label = String(o.pajak_label);
    if (!grp.pajak_persen && Number(o.pajak_persen) > 0) grp.pajak_persen = Number(o.pajak_persen);
    if (Number(o.einvoice_minta) === 1) grp.einvoice_minta = 1;
    if (Number(o.einvoice_wajib) === 1) grp.einvoice_wajib = 1;
    if (!grp.pembeli && o.einvoice_pembeli_json) {
      const p = normalizePembeliData(o.einvoice_pembeli_json);
      if (p.nama || p.tax_id || p.alamat || p.hp) grp.pembeli = p;
    }
    grp.item_count += Math.max(1, Number(o.qty) || 1);
    grp.order_ids.push(String(o.id || ''));
    grp.ringkas_item.push(`${String(o.menu || '')} x${Math.max(1, Number(o.qty) || 1)}`);
  }

  const allReceipts = [];
  const consolidatedItems = [];
  const individualItems = [];
  let totalPenjualanSen = 0;
  let totalPajakSen = 0;
  let conPenjualanSen = 0;
  let conPajakSen = 0;
  let indPenjualanSen = 0;
  let indPajakSen = 0;

  for (const grp of receiptMap.values()) {
    // Safety net: also flag > RM 10.000 Malaysia receipts dynamically
    if (isMalaysiaWajibEinvoice(negaraInfo.negara, grp.total_sen)) {
      grp.einvoice_wajib = 1;
    }
    const isIndividual = grp.einvoice_minta === 1 || grp.einvoice_wajib === 1;
    const alasan = [];
    if (grp.einvoice_minta === 1) alasan.push('minta');
    if (grp.einvoice_wajib === 1) alasan.push('wajib');

    const row = {
      no_struk: grp.no_struk,
      is_legacy_no_struk: grp.is_legacy_no_struk,
      tanggal: grp.tanggal,
      waktu: grp.waktu,
      meja: grp.meja,
      bayar: grp.bayar,
      mata_uang: grp.mata_uang || currency,
      total_sen: grp.total_sen,
      total: roundSen(grp.total_sen / 100),
      pajak_sen: grp.pajak_sen,
      pajak: roundSen(grp.pajak_sen / 100),
      pajak_label: grp.pajak_label,
      pajak_persen: grp.pajak_persen,
      kategori: isIndividual ? 'individual' : 'consolidated',
      einvoice_minta: grp.einvoice_minta,
      einvoice_wajib: grp.einvoice_wajib,
      alasan,
      pembeli: grp.pembeli,
      item_count: grp.item_count,
      order_ids: grp.order_ids,
      ringkas_item: grp.ringkas_item.join('; ').slice(0, 300),
    };

    allReceipts.push(row);
    totalPenjualanSen += row.total_sen;
    totalPajakSen += row.pajak_sen;
    if (isIndividual) {
      individualItems.push(row);
      indPenjualanSen += row.total_sen;
      indPajakSen += row.pajak_sen;
    } else {
      consolidatedItems.push(row);
      conPenjualanSen += row.total_sen;
      conPajakSen += row.pajak_sen;
    }
  }

  return {
    ok: true,
    status: 200,
    kedai: cleanKode,
    bulan,
    negara: negaraInfo.negara,
    mata_uang: currency,
    zona_waktu: tz,
    pajak_identitas: cfg.pajak_identitas,
    ambang_wajib_my: MY_EINVOICE_THRESHOLD_SEN / 100,
    total_penjualan_sen: totalPenjualanSen,
    total_penjualan: roundSen(totalPenjualanSen / 100),
    total_pajak_sen: totalPajakSen,
    total_pajak: roundSen(totalPajakSen / 100),
    jumlah_struk: allReceipts.length,
    consolidated: {
      jumlah_struk: consolidatedItems.length,
      total_penjualan_sen: conPenjualanSen,
      total_penjualan: roundSen(conPenjualanSen / 100),
      total_pajak_sen: conPajakSen,
      total_pajak: roundSen(conPajakSen / 100),
      items: consolidatedItems,
    },
    individual: {
      jumlah_struk: individualItems.length,
      total_penjualan_sen: indPenjualanSen,
      total_penjualan: roundSen(indPenjualanSen / 100),
      total_pajak_sen: indPajakSen,
      total_pajak: roundSen(indPajakSen / 100),
      items: individualItems,
    },
    all_receipts: allReceipts,
    downloaded_at: logRow ? String(logRow.downloaded_at || '') : '',
    downloaded_oleh: logRow ? String(logRow.oleh_nama || '') : '',
  };
}

function csvCell(raw) {
  let s = String(raw ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function formatAmountCsv(sen, mataUang) {
  const decimals = String(mataUang || '').toUpperCase() === 'IDR' ? 0 : 2;
  return (Math.round(Number(sen) || 0) / 100).toFixed(decimals);
}

async function handleEinvoiceRekapCsv(env, auth, body = {}) {
  const tzCheck = await getShopTimezone(env, auth.kode);
  const gate = await requireAddonFeature(env, auth.kode, 'laporan', 'Laporan Lanjutan', tzCheck);
  if (!gate.ok) return gate;
  const rekap = await handleEinvoiceRekap(env, auth, body);
  if (!rekap.ok) return rekap;

  const isId = rekap.negara === 'ID';
  const pi = rekap.pajak_identitas || { my: {}, id: {} };
  const sellerTaxId = isId ? (pi.id.npwp || '') : (pi.my.tin || '');
  const sellerRegOrPkp = isId ? (pi.id.pkp ? 'PKP' : 'NON-PKP') : (pi.my.ssm_brn || '');
  const sellerSst = isId ? '' : (pi.my.sst_no || '');

  const headers = [
    'Bulan',
    'Kategori_eInvoice',
    'Alasan',
    'No_Struk',
    'Tanggal',
    'Mata_Uang',
    'Total',
    'Pajak_Label',
    'Pajak_Persen',
    'Pajak_Nilai',
    'Metode_Bayar',
    'Nama_Pembeli',
    isId ? 'NPWP_Pembeli' : 'TIN_Pembeli',
    'Alamat_Pembeli',
    'HP_Pembeli',
    isId ? 'NPWP_Kedai' : 'TIN_Kedai',
    isId ? 'Status_PKP_Kedai' : 'SSM_BRN_Kedai',
    'No_SST_Kedai',
    'Ringkasan_Item',
  ];

  const lines = [headers.map(csvCell).join(',')];

  // Separated rows first (individual: requested or mandatory MY > RM 10.000), then consolidated rows
  const orderedRows = [...rekap.individual.items, ...rekap.consolidated.items];
  for (const r of orderedRows) {
    const p = r.pembeli || {};
    const katLabel = r.kategori === 'individual' ? 'TERPISAH_EINVOICE' : 'GABUNGAN';
    const alasanStr = r.alasan && r.alasan.length ? r.alasan.join('+').toUpperCase() : 'GABUNGAN';
    const rowCurrency = r.mata_uang || rekap.mata_uang;
    lines.push([
      rekap.bulan,
      katLabel,
      alasanStr,
      r.no_struk,
      r.tanggal,
      rowCurrency,
      formatAmountCsv(r.total_sen, rowCurrency),
      r.pajak_label,
      r.pajak_persen,
      formatAmountCsv(r.pajak_sen, rowCurrency),
      r.bayar,
      p.nama || '',
      p.tax_id || '',
      p.alamat || '',
      p.hp || '',
      sellerTaxId,
      sellerRegOrPkp,
      sellerSst,
      r.ringkas_item || '',
    ].map(csvCell).join(','));
  }

  const csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const existingLog = await d1First(env, 'einvoice_rekap_log', 'SELECT id FROM einvoice_rekap_log WHERE kedai = ? AND bulan = ? LIMIT 1', [auth.kode, rekap.bulan]).catch(() => null);
  if (existingLog && existingLog.id) {
    await d1Run(env, 'UPDATE einvoice_rekap_log SET downloaded_at = ?, oleh_nama = ? WHERE id = ?', [now, actor.oleh_nama, existingLog.id]);
  } else {
    await d1Run(
      env,
      'INSERT INTO einvoice_rekap_log (id, kedai, bulan, downloaded_at, oleh_nama) VALUES (?, ?, ?, ?, ?)',
      [makeRowIdSafe(), auth.kode, rekap.bulan, now, actor.oleh_nama]
    );
  }

  return {
    ok: true,
    status: 200,
    bulan: rekap.bulan,
    negara: rekap.negara,
    filename: `einvoice-${auth.kode.toLowerCase()}-${rekap.bulan}.csv`,
    csv,
    downloaded_at: now,
    jumlah_struk: rekap.jumlah_struk,
    jumlah_terpisah: rekap.individual.jumlah_struk,
    jumlah_gabungan: rekap.consolidated.jumlah_struk,
  };
}

async function handleEinvoiceReminder(env, auth) {
  await ensureEinvoiceTables(env);
  const cleanKode = auth.kode;
  const [tz, negaraInfo] = await Promise.all([
    getShopTimezone(env, cleanKode),
    getShopNegara(env, cleanKode),
  ]);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const bulanLalu = getPreviousBulan(todayYmd.slice(0, 7));
  const logRow = bulanLalu
    ? await d1First(env, 'einvoice_rekap_log', 'SELECT downloaded_at FROM einvoice_rekap_log WHERE kedai = ? AND bulan = ? LIMIT 1', [cleanKode, bulanLalu]).catch(() => null)
    : null;
  const state = computeEinvoiceReminderState({
    negara: negaraInfo.negara,
    todayYmd,
    lastMonthDownloaded: logRow ? String(logRow.downloaded_at || '') : '',
  });
  return { ok: true, status: 200, ...state };
}

const MYINVOIS_CSV_EMPTY_COLUMNS = Object.freeze([
  'Buyer_ID_Type',
  'Buyer_ID_Number',
  'Buyer_SST_No',
  'Buyer_Email',
  'Item_Classification_Code',
]);

const CORETAX_CSV_EMPTY_COLUMNS = Object.freeze([
  'Kode_Transaksi',
  'Keterangan_Tambahan',
  'Cap_Fasilitas',
  'ID_TKU_Penjual',
  'Jenis_ID_Pembeli',
  'Negara_Pembeli',
  'Nomor_Dokumen_Pembeli',
  'Email_Pembeli',
  'ID_TKU_Pembeli',
  'Kode_Barang_Jasa',
  'Satuan_Ukur',
  'DPP_Nilai_Lain',
  'PPnBM',
]);

function isValidYmd(str) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(str || '').trim())) return false;
  const d = new Date(String(str).trim() + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === String(str).trim();
}

function formatTimeInTz(isoStr, tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz || 'Asia/Kuala_Lumpur',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(isoStr));
    const hh = (parts.find((p) => p.type === 'hour') || {}).value || '00';
    const mm = (parts.find((p) => p.type === 'minute') || {}).value || '00';
    const ss = (parts.find((p) => p.type === 'second') || {}).value || '00';
    return `${hh === '24' ? '00' : hh}:${mm}:${ss}`;
  } catch (_) {
    return '00:00:00';
  }
}

async function handleEinvoiceExportTemplateCsv(env, auth, body = {}) {
  await ensureEinvoiceTables(env);
  await ensureMyInvoisTables(env);
  const cleanKode = auth.kode;
  const [tz, negaraInfo, cfg, currency, licRow, pengRow] = await Promise.all([
    getShopTimezone(env, cleanKode),
    getShopNegara(env, cleanKode),
    getEinvoicePajakConfig(env, cleanKode),
    getShopCurrency(env, cleanKode),
    d1First(env, 'licenses', 'SELECT nama_warung, email_pembeli FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]).catch(() => null),
    d1First(env, 'pengaturan', 'SELECT no_wa FROM pengaturan WHERE kedai = ? LIMIT 1', [cleanKode]).catch(() => null),
  ]);

  const reqTpl = sanitizeText(body?.template ?? body?.jenis ?? body?.einvoice_jenis, 40).toLowerCase();
  if (reqTpl && !isEinvoiceJenisAllowedForNegara(reqTpl, negaraInfo.negara)) {
    return {
      ok: false,
      status: 400,
      code: 'EINVOICE_NEGARA_MISMATCH',
      error: `Templat e-Invoice "${reqTpl}" tidak diizinkan untuk warung ${negaraInfo.negara}.`,
    };
  }

  const isIdEarly = negaraInfo.negara === 'ID';
  const tplGate = await requireAddonFeature(
    env,
    cleanKode,
    isIdEarly ? 'efaktur' : 'myinvois',
    isIdEarly ? 'e-Faktur' : 'MyInvois',
    tz
  );
  if (!tplGate.ok) return tplGate;

  const todayYmd = formatYmdInTz(new Date(), tz);
  const monthStart = todayYmd.slice(0, 7) + '-01';
  const tglAwal = String(body?.tanggal_awal || body?.start_date || monthStart).trim();
  const tglAkhir = String(body?.tanggal_akhir || body?.end_date || todayYmd).trim();
  if (!isValidYmd(tglAwal) || !isValidYmd(tglAkhir)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }
  if (tglAwal > tglAkhir) {
    return { ok: false, status: 400, error: 'Tanggal awal tidak boleh lebih besar dari tanggal akhir.' };
  }

  const startIso = new Date(Date.parse(localWallTimeToUtcIso(tglAwal, 0, 0, 0, 0, tz)) - 24 * 3600000).toISOString();
  const endIso = new Date(Date.parse(localWallTimeToUtcIso(tglAkhir, 23, 59, 59, 999, tz)) + 24 * 3600000).toISOString();

  const [ordersRaw, subsRaw] = await Promise.all([
    d1All(
      env,
      'orders',
      `SELECT id, meja, menu, qty, total, bayar, status, lunas_at, created_at,
              no_struk, pajak_sen, pajak_label, pajak_persen,
              einvoice_minta, einvoice_wajib, einvoice_pembeli_json, mata_uang
       FROM orders
       WHERE kedai = ? AND status = 'selesai'
         AND COALESCE(NULLIF(lunas_at, ''), created_at) >= ?
         AND COALESCE(NULLIF(lunas_at, ''), created_at) <= ?
       ORDER BY COALESCE(NULLIF(lunas_at, ''), created_at) ASC, id ASC`,
      [cleanKode, startIso, endIso]
    ),
    d1All(
      env,
      'einvoice_submissions',
      'SELECT no_struk, status, uuid, submission_uid, validation_url FROM einvoice_submissions WHERE kedai = ?',
      [cleanKode]
    ).catch(() => []),
  ]);

  const subByStruk = new Map();
  for (const s of subsRaw) {
    if (s && s.no_struk) subByStruk.set(String(s.no_struk), s);
  }

  const receiptMap = new Map();
  for (const o of ordersRaw) {
    const ts = String(o.lunas_at || o.created_at || '');
    if (!ts) continue;
    const tgl = formatYmdInTz(ts, tz);
    if (tgl < tglAwal || tgl > tglAkhir) continue;
    const noStruk = String(o.no_struk || '').trim();
    const key = noStruk ? ('S:' + noStruk) : ('O:' + String(o.id || ''));
    let grp = receiptMap.get(key);
    if (!grp) {
      grp = {
        no_struk: noStruk || ('ORD-' + String(o.id || '').slice(0, 8)),
        tanggal: tgl,
        waktu_lokal: formatTimeInTz(ts, tz),
        bayar: String(o.bayar || ''),
        mata_uang: String(o.mata_uang || '').trim().toUpperCase() || currency,
        total_sen: 0,
        pajak_sen: 0,
        pajak_label: String(o.pajak_label || negaraInfo.preset.pajak_label || ''),
        pajak_persen: Number(o.pajak_persen) || 0,
        einvoice_minta: 0,
        einvoice_wajib: 0,
        pembeli: null,
        item_count: 0,
        line_count: 0,
        single_unit_price_sen: 0,
        ringkas_item: [],
      };
      receiptMap.set(key, grp);
    }
    const rowTotalSen = Math.max(0, Math.round((Number(o.total) || 0) * 100));
    const rowPajakSen = Math.max(0, Math.round(Number(o.pajak_sen) || 0));
    const rowQty = Math.max(1, Number(o.qty) || 1);
    grp.total_sen += rowTotalSen;
    grp.pajak_sen += rowPajakSen;
    grp.line_count += 1;
    grp.item_count += rowQty;
    if (grp.line_count === 1) {
      grp.single_unit_price_sen = Math.round(Math.max(0, rowTotalSen - rowPajakSen) / rowQty);
    }
    if (!grp.pajak_label && o.pajak_label) grp.pajak_label = String(o.pajak_label);
    if (!grp.pajak_persen && Number(o.pajak_persen) > 0) grp.pajak_persen = Number(o.pajak_persen);
    if (Number(o.einvoice_minta) === 1) grp.einvoice_minta = 1;
    if (Number(o.einvoice_wajib) === 1) grp.einvoice_wajib = 1;
    if (!grp.pembeli && o.einvoice_pembeli_json) {
      const p = normalizePembeliData(o.einvoice_pembeli_json);
      if (p.nama || p.tax_id || p.alamat || p.hp) grp.pembeli = p;
    }
    grp.ringkas_item.push(`${String(o.menu || '')} x${rowQty}`);
  }

  const isId = negaraInfo.negara === 'ID';
  const pi = cfg.pajak_identitas || { my: {}, id: {} };
  const supplierName = (licRow && licRow.nama_warung) || '';
  const supplierPhone = (pengRow && pengRow.no_wa) || '';
  const supplierEmail = (licRow && licRow.email_pembeli) || '';
  const supplierAddress = (pi.my && pi.my.alamat) || '';
  const supplierMsic = (pi.my && pi.my.msic_code) || '';
  const supplierBusinessDesc = (pi.my && pi.my.business_activity_desc) || '';

  let templateName = isId ? 'coretax' : 'myinvois';
  let headers = [];
  let emptyColumns = [];
  const lines = [];

  if (isId) {
    headers = [
      'Baris',
      'Tanggal_Faktur',
      'Jenis_Faktur',
      'Kode_Transaksi',
      'Keterangan_Tambahan',
      'Dokumen_Pendukung',
      'Referensi',
      'Cap_Fasilitas',
      'ID_TKU_Penjual',
      'NPWP_Penjual',
      'Status_PKP_Penjual',
      'NPWP_NIK_Pembeli',
      'Jenis_ID_Pembeli',
      'Negara_Pembeli',
      'Nomor_Dokumen_Pembeli',
      'Nama_Pembeli',
      'Alamat_Pembeli',
      'Email_Pembeli',
      'ID_TKU_Pembeli',
      'Barang_Jasa',
      'Kode_Barang_Jasa',
      'Satuan_Ukur',
      'Jumlah_Barang_Jasa',
      'Mata_Uang',
      'DPP',
      'DPP_Nilai_Lain',
      'Tarif_Pajak_Persen',
      'Label_Pajak',
      'Nilai_Pajak',
      'Total_Harga',
      'PPnBM',
      'Metode_Bayar',
    ];
    emptyColumns = [...CORETAX_CSV_EMPTY_COLUMNS];
    lines.push(headers.map(csvCell).join(','));
    let rowIdx = 1;
    for (const grp of receiptMap.values()) {
      const p = grp.pembeli || {};
      const dppSen = Math.max(0, grp.total_sen - grp.pajak_sen);
      lines.push([
        rowIdx++,
        grp.tanggal,
        'Normal',
        '', // Kode_Transaksi
        '', // Keterangan_Tambahan
        grp.no_struk,
        grp.no_struk,
        '', // Cap_Fasilitas
        '', // ID_TKU_Penjual
        pi.id.npwp || '',
        pi.id.pkp ? 'PKP' : 'NON-PKP',
        p.tax_id || '',
        '', // Jenis_ID_Pembeli
        '', // Negara_Pembeli
        '', // Nomor_Dokumen_Pembeli
        p.nama || '',
        p.alamat || '',
        '', // Email_Pembeli
        '', // ID_TKU_Pembeli
        grp.ringkas_item.join('; ').slice(0, 300),
        '', // Kode_Barang_Jasa
        '', // Satuan_Ukur
        grp.item_count,
        grp.mata_uang || currency || 'IDR',
        formatAmountCsv(dppSen, grp.mata_uang || currency || 'IDR'),
        '', // DPP_Nilai_Lain
        grp.pajak_persen,
        grp.pajak_label,
        formatAmountCsv(grp.pajak_sen, grp.mata_uang || currency || 'IDR'),
        formatAmountCsv(grp.total_sen, grp.mata_uang || currency || 'IDR'),
        '', // PPnBM
        grp.bayar,
      ].map(csvCell).join(','));
    }
  } else {
    headers = [
      'Invoice_Number',
      'Invoice_Date',
      'Invoice_Time',
      'Invoice_Type_Code',
      'Invoice_Category',
      'Currency_Code',
      'Supplier_Name',
      'Supplier_TIN',
      'Supplier_BRN_SSM',
      'Supplier_SST_No',
      'Supplier_MSIC_Code',
      'Supplier_Business_Activity_Desc',
      'Supplier_Address',
      'Supplier_Email',
      'Supplier_Phone',
      'Buyer_Name',
      'Buyer_TIN',
      'Buyer_ID_Type',
      'Buyer_ID_Number',
      'Buyer_SST_No',
      'Buyer_Address',
      'Buyer_Email',
      'Buyer_Phone',
      'Item_Classification_Code',
      'Item_Description',
      'Quantity',
      'Unit_Price',
      'Subtotal_Excl_Tax',
      'Tax_Type',
      'Tax_Rate_Percent',
      'Tax_Amount',
      'Total_Incl_Tax',
      'Payment_Mode',
      'MyInvois_UUID',
      'MyInvois_Submission_UID',
      'MyInvois_Status',
      'MyInvois_Validation_URL',
    ];
    emptyColumns = [...MYINVOIS_CSV_EMPTY_COLUMNS];
    lines.push(headers.map(csvCell).join(','));
    for (const grp of receiptMap.values()) {
      if (isMalaysiaWajibEinvoice(negaraInfo.negara, grp.total_sen)) grp.einvoice_wajib = 1;
      const isIndividual = grp.einvoice_minta === 1 || grp.einvoice_wajib === 1;
      const p = grp.pembeli || {};
      const exclSen = Math.max(0, grp.total_sen - grp.pajak_sen);
      const sub = subByStruk.get(grp.no_struk) || {};
      lines.push([
        grp.no_struk,
        grp.tanggal,
        grp.waktu_lokal,
        '01',
        isIndividual ? 'INDIVIDUAL' : 'CONSOLIDATED',
        grp.mata_uang || currency || 'MYR',
        supplierName,
        pi.my.tin || '',
        pi.my.ssm_brn || '',
        pi.my.sst_no || '',
        supplierMsic, // Supplier_MSIC_Code
        supplierBusinessDesc, // Supplier_Business_Activity_Desc
        supplierAddress, // Supplier_Address
        supplierEmail, // Supplier_Email
        supplierPhone,
        p.nama || (isIndividual ? '' : 'General Public'),
        p.tax_id || '',
        '', // Buyer_ID_Type
        '', // Buyer_ID_Number
        '', // Buyer_SST_No
        p.alamat || '',
        '', // Buyer_Email
        p.hp || '',
        '', // Item_Classification_Code
        grp.ringkas_item.join('; ').slice(0, 300),
        grp.item_count,
        grp.line_count === 1 ? formatAmountCsv(grp.single_unit_price_sen, grp.mata_uang || currency || 'MYR') : '',
        formatAmountCsv(exclSen, grp.mata_uang || currency || 'MYR'),
        grp.pajak_label,
        grp.pajak_persen,
        formatAmountCsv(grp.pajak_sen, grp.mata_uang || currency || 'MYR'),
        formatAmountCsv(grp.total_sen, grp.mata_uang || currency || 'MYR'),
        grp.bayar,
        sub.uuid || '',
        sub.submission_uid || '',
        sub.status || '',
        sub.validation_url || '',
      ].map(csvCell).join(','));
    }
  }

  const csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
  return {
    ok: true,
    status: 200,
    template: templateName,
    negara: negaraInfo.negara,
    tanggal_awal: tglAwal,
    tanggal_akhir: tglAkhir,
    filename: `einvoice-${templateName}-${cleanKode.toLowerCase()}-${tglAwal}_${tglAkhir}.csv`,
    csv,
    jumlah_struk: receiptMap.size,
    headers,
    empty_columns: emptyColumns,
  };
}

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildCoretaxXmlDocument({ sellerTin = '', invoices = [] } = {}) {
  const safeSellerTin = escapeXml(String(sellerTin || '').replace(/\D+/g, '') || String(sellerTin || '').trim());
  const invoiceXmlParts = [];

  for (const inv of Array.isArray(invoices) ? invoices : []) {
    const p = inv && inv.pembeli && typeof inv.pembeli === 'object' ? inv.pembeli : {};
    const rawBuyerTin = String(p.tax_id || '').replace(/\D+/g, '');
    const hasBuyerTin = rawBuyerTin.length >= 15;
    const buyerTin = hasBuyerTin ? rawBuyerTin : '0000000000000000';
    const buyerDoc = hasBuyerTin ? 'TIN' : 'National ID';
    const buyerDocNum = hasBuyerTin ? '' : String(p.tax_id || '-').trim();
    const buyerName = String(p.nama || 'Pembeli Umum').trim();
    const buyerAddr = String(p.alamat || '-').trim();
    const sellerIdTku = safeSellerTin ? `${safeSellerTin}000000` : '';
    const buyerIdTku = hasBuyerTin ? `${buyerTin}000000` : '000000';
    const items = Array.isArray(inv.items) ? inv.items : [];
    const itemXmlParts = [];

    for (const it of items) {
      const qty = Math.max(1, Number(it.qty) || 1);
      const totalSen = Math.max(0, Math.round(Number(it.total_sen) || 0));
      const pajakSen = Math.max(0, Math.round(Number(it.pajak_sen) || 0));
      const dppSen = Math.max(0, totalSen - pajakSen);
      const unitPrice = Math.round(dppSen / qty) / 100;
      const dpp = Math.round(dppSen) / 100;
      const vatRate = Math.max(0, Number(it.pajak_persen) || 0);
      const vat = Math.round(pajakSen) / 100;
      const taxBase = dpp.toFixed(0);
      itemXmlParts.push(
        `      <GoodService>\n` +
        `        <Opt>A</Opt>\n` +
        `        <Code>000000</Code>\n` +
        `        <Name>${escapeXml(String(it.nama || 'Item').slice(0, 250))}</Name>\n` +
        `        <Unit>UM.0018</Unit>\n` +
        `        <Price>${escapeXml(unitPrice.toFixed(0))}</Price>\n` +
        `        <Qty>${escapeXml(String(qty))}</Qty>\n` +
        `        <TotalDiscount>0</TotalDiscount>\n` +
        `        <TaxBase>${escapeXml(taxBase)}</TaxBase>\n` +
        `        <OtherTaxBase>${escapeXml(taxBase)}</OtherTaxBase>\n` +
        `        <VATRate>${escapeXml(String(vatRate))}</VATRate>\n` +
        `        <VAT>${escapeXml(vat.toFixed(0))}</VAT>\n` +
        `        <STLGRate>0</STLGRate>\n` +
        `        <STLG>0</STLG>\n` +
        `      </GoodService>`
      );
    }

    invoiceXmlParts.push(
      `    <TaxInvoice>\n` +
      `      <TaxInvoiceDate>${escapeXml(inv.tanggal || '')}</TaxInvoiceDate>\n` +
      `      <TaxInvoiceOpt>Normal</TaxInvoiceOpt>\n` +
      `      <TrxCode>04</TrxCode>\n` +
      `      <AddInfo></AddInfo>\n` +
      `      <CustomDoc></CustomDoc>\n` +
      `      <RefDesc>${escapeXml(inv.no_struk || '')}</RefDesc>\n` +
      `      <FacilityStamp></FacilityStamp>\n` +
      `      <SellerIDTKU>${sellerIdTku}</SellerIDTKU>\n` +
      `      <BuyerTin>${escapeXml(buyerTin)}</BuyerTin>\n` +
      `      <BuyerDocument>${escapeXml(buyerDoc)}</BuyerDocument>\n` +
      `      <BuyerCountry>IDN</BuyerCountry>\n` +
      `      <BuyerDocumentNumber>${escapeXml(buyerDocNum)}</BuyerDocumentNumber>\n` +
      `      <BuyerName>${escapeXml(buyerName)}</BuyerName>\n` +
      `      <BuyerAdress>${escapeXml(buyerAddr)}</BuyerAdress>\n` +
      `      <BuyerEmail></BuyerEmail>\n` +
      `      <BuyerIDTKU>${escapeXml(buyerIdTku)}</BuyerIDTKU>\n` +
      `      <ListOfGoodService>\n` +
      itemXmlParts.join('\n') +
      (itemXmlParts.length ? '\n' : '') +
      `      </ListOfGoodService>\n` +
      `    </TaxInvoice>`
    );
  }

  return (
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<TaxInvoiceBulk xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="TaxInvoice.xsd">\n` +
    `  <TIN>${safeSellerTin}</TIN>\n` +
    `  <ListOfTaxInvoice>\n` +
    invoiceXmlParts.join('\n') +
    (invoiceXmlParts.length ? '\n' : '') +
    `  </ListOfTaxInvoice>\n` +
    `</TaxInvoiceBulk>\n`
  );
}

async function handleEinvoiceExportCoretaxXml(env, auth, body = {}) {
  await ensureEinvoiceTables(env);
  const cleanKode = auth.kode;
  const [tz, negaraInfo, cfg] = await Promise.all([
    getShopTimezone(env, cleanKode),
    getShopNegara(env, cleanKode),
    getEinvoicePajakConfig(env, cleanKode),
  ]);

  if (negaraInfo.negara !== 'ID') {
    return {
      ok: false,
      status: 400,
      code: 'EINVOICE_NEGARA_MISMATCH',
      error: 'Ekspor XML Coretax (e-Faktur Tahap 1) hanya tersedia untuk warung Indonesia (ID).',
    };
  }

  const gate = await requireAddonFeature(env, cleanKode, 'efaktur', 'e-Faktur', tz);
  if (!gate.ok) return gate;

  const todayYmd = formatYmdInTz(new Date(), tz);
  const monthStart = todayYmd.slice(0, 7) + '-01';
  const tglAwal = String(body?.tanggal_awal || body?.start_date || monthStart).trim();
  const tglAkhir = String(body?.tanggal_akhir || body?.end_date || todayYmd).trim();
  if (!isValidYmd(tglAwal) || !isValidYmd(tglAkhir)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }
  if (tglAwal > tglAkhir) {
    return { ok: false, status: 400, error: 'Tanggal awal tidak boleh lebih besar dari tanggal akhir.' };
  }

  const startIso = new Date(Date.parse(localWallTimeToUtcIso(tglAwal, 0, 0, 0, 0, tz)) - 24 * 3600000).toISOString();
  const endIso = new Date(Date.parse(localWallTimeToUtcIso(tglAkhir, 23, 59, 59, 999, tz)) + 24 * 3600000).toISOString();

  const ordersRaw = await d1All(
    env,
    'orders',
    `SELECT id, menu, qty, total, lunas_at, created_at,
            no_struk, pajak_sen, pajak_persen,
            einvoice_minta, einvoice_pembeli_json
     FROM orders
     WHERE kedai = ? AND status = 'selesai'
       AND COALESCE(NULLIF(lunas_at, ''), created_at) >= ?
       AND COALESCE(NULLIF(lunas_at, ''), created_at) <= ?
     ORDER BY COALESCE(NULLIF(lunas_at, ''), created_at) ASC, id ASC`,
    [cleanKode, startIso, endIso]
  );

  const invoiceMap = new Map();
  for (const o of ordersRaw) {
    const ts = String(o.lunas_at || o.created_at || '');
    if (!ts) continue;
    const tgl = formatYmdInTz(ts, tz);
    if (tgl < tglAwal || tgl > tglAkhir) continue;
    const noStruk = String(o.no_struk || '').trim();
    const key = noStruk ? ('S:' + noStruk) : ('O:' + String(o.id || ''));
    let inv = invoiceMap.get(key);
    if (!inv) {
      inv = {
        no_struk: noStruk || ('ORD-' + String(o.id || '').slice(0, 8)),
        tanggal: tgl,
        pembeli: null,
        items: [],
      };
      invoiceMap.set(key, inv);
    }
    if (!inv.pembeli && o.einvoice_pembeli_json) {
      const p = normalizePembeliData(o.einvoice_pembeli_json);
      if (p.nama || p.tax_id || p.alamat || p.hp) inv.pembeli = p;
    }
    inv.items.push({
      nama: String(o.menu || 'Item'),
      qty: Math.max(1, Number(o.qty) || 1),
      total_sen: Math.max(0, Math.round((Number(o.total) || 0) * 100)),
      pajak_sen: Math.max(0, Math.round(Number(o.pajak_sen) || 0)),
      pajak_persen: Math.max(0, Number(o.pajak_persen) || 0),
    });
  }

  const pi = cfg.pajak_identitas || { my: {}, id: {} };
  const invoices = Array.from(invoiceMap.values());
  const xml = buildCoretaxXmlDocument({
    sellerTin: (pi.id && pi.id.npwp) || '',
    invoices,
  });

  return {
    ok: true,
    status: 200,
    template: 'coretax_xml',
    tahap: 1,
    mode: 'xml_upload_portal',
    pjap_h2h_status: 'tahap_2_belum_tersedia',
    negara: 'ID',
    tanggal_awal: tglAwal,
    tanggal_akhir: tglAkhir,
    filename: `efaktur-coretax-${cleanKode.toLowerCase()}-${tglAwal}_${tglAkhir}.xml`,
    xml,
    jumlah_faktur: invoices.length,
  };
}

export {
  MY_EINVOICE_THRESHOLD_SEN,
  MYINVOIS_CSV_EMPTY_COLUMNS,
  CORETAX_CSV_EMPTY_COLUMNS,
  formatNoStruk,
  formatNoAntrian,
  resolveTipeAntrian,
  isValidBulan,
  isValidYmd,
  getPreviousBulan,
  normalizePembeliData,
  normalizePajakIdentitas,
  isMalaysiaWajibEinvoice,
  computeEinvoiceReminderState,
  ensureEinvoiceTables,
  ensureAntrianTables,
  getEinvoicePajakConfig,
  allocateNextNoStruk,
  allocateNextNoAntrian,
  assignNoAntrianForOrders,
  applyEinvoiceOnOrderFinish,
  handleEinvoiceConfigGet,
  handleEinvoiceConfigSave,
  handleEinvoiceTandai,
  handleEinvoiceRekap,
  handleEinvoiceRekapCsv,
  handleEinvoiceExportTemplateCsv,
  handleEinvoiceExportCoretaxXml,
  handleEinvoiceReminder,
  escapeXml,
  buildCoretaxXmlDocument,
  csvCell,
};
