// worker.mjs - Cloudflare Worker + Cloudflare D1 (Zero Appwrite)
import { json, getAllowedCorsOrigin, applyCorsHeaders, getRedactSecretsFromEnv, sanitizeErrorMessage, escapeHtmlSimple, bytesToHex, hexToBytes, getCurrencyForTimezone, convertPriceToIdr, formatCurrencyLabel, computeDaysDiffYmd, makeRowIdSafe, mapRow, isDuplicateConstraintError, isCheckConstraintError, parseMissingColumnError, roundQty, parseNonNegReal, parsePosReal, parseOptionalHargaBeli, normalizeTimezone, formatYmdInTz, addDaysYmd, roundUang, round1, getLocalPartsInTz, getTzOffsetMinutes, localWallTimeToUtcIso, parseJsonSafe, roundSen, normalizeCabangCurrencyGroup, getNextMonthStartYmd, groupCabangTotalsByCurrency, isBackupSecretSet, getIsoWeekKey, IDR_MULTIPLIER, DEFAULT_SHOP_CURRENCY, ALL_SHOP_ROLES } from './worker/helpers.mjs';
import { getMemCacheBucket, invalidateShopTzCache, invalidateShopKatalogCache, invalidateShopLicenseCache } from './worker/cache.mjs';
import { d1All, d1First, d1Run, getD1RowById, getD1RowsByIds, tryAutoAddMissingColumns, ensureMenusAllowNegativeStok } from './worker/d1.mjs';
import { broadcastToKedai } from './worker/realtime.mjs';
export { KedaiRoom } from './worker/realtime.mjs';
import { TIER_QUOTAS, ADDON_PRICES_RM, checkAddonEligibility, checkQuotaLimit, getPerpanjangPriceRm, isCabangLicense, getCabangPriceRm, getReminderLevel, computeActiveAddons, normalizeTier, normalizePeriode, inferTierFromPaket, getQuotaForTier, sanitizeLicense, isKatalogEnabled, isLicenseActiveServer, isLicenseSetupServer, canSetupLicenseServer, findLicenseByKode, findLicenseByEmail, findLicensesByEmail, getOwnedCabangLicenses } from './worker/lisensi.mjs';
import { PIN_LOGIN_MAX_ATTEMPTS, checkLoginRateLimit, recordLoginFailure, safeEqual, hashPin, verifyPinHash, sanitizeStaf, parseCookies, getClientIp, getShopTokenFromRequest, revokeShopSockets, createShopSession, deleteMatchingShopSessions, verifyShopSession, verifyAdminRequest, handleAdminLogin, generateSixDigitOtp, verifyOtpOwnerSession, getActorFromAuth, verifyShopOrKatalog } from './worker/auth.mjs';
import { getOtpFromEmail, isResendConfigured, sendTelegramPaymentNotification, answerTelegramCallback, editTelegramMessageText, handleUnhandledErrorSafe, sendBackupAlertEmail, sendBackupAlertTelegram } from './worker/alert.mjs';
import { PUBLIC_KATALOG_SETTINGS, maskMenuForRole, broadcastMaskedMenuEvent, broadcastMenuUpdates, applyMenuPatchForBos, parseMenuVarianListServer, getShopMenuVersion, bumpShopMenuVersion } from './worker/menu.mjs';
import { SATUAN_BAHAN_LIST, ALASAN_KURANG_BAHAN_LIST, normalisasiAlasanKurangBahan, normalisasiSatuan, satuanSekeluarga, keBasisSatuan, dariBasisSatuan, decimalToScaledBigInt, scaledBigIntToNumber, preparePergerakanStok, prepareLogStok, formatBahanRow, hitungDetailPorsiDariRincian, hitungPorsiDariRincian, hitungInfoResepMenu, hitungUlangPorsiDariBahan, buildReturOrderStokStmts, buildVerifikasiOrdersPlan, getSemakPagiCandidates } from './worker/stok.mjs';
import { ORDER_TOTAL_TOLERANCE, isExactSen, parseOrderMetaServer, mergeOrderMetaPreservingPricing, hitungPajakDanServiceServer, computeServerOrderPricing, computeSnapshotOrderPricing, broadcastOrderUpdates } from './worker/pesanan.mjs';
import { BACKUP_TIMEZONE, getShopCurrency, getShopTimezone, DEFAULT_SHOP_TIMEZONE, buildTzAndCurrencyResult, resolveShopTzAndCurrency, GROW_ALLOWED_BAHASA, normalizeGrowBahasa, getShopBahasa, setShopBahasa } from './worker/toko.mjs';
import { getGrowTimeBounds, GROW_AI_DEFAULT_BASE_URL, GROW_AI_DEFAULT_MODEL_MAX, GROW_AI_DEFAULT_MODEL_FLASH, GROW_AI_MONTHLY_CAP_RM, GROW_SELECT_SESSION_TTL_MS, GROW_SELECT_MAX_DEPTH, GROW_SELECT_ALLOWED_PINTU, GROW_AI_USD_TO_RM, GROW_AI_MODEL_RATES_USD_PER_1M, GROW_NIGHTLY_CRON, GROW_NIGHTLY_BATCH_SIZE, GROW_MIN_SALES_DAYS_FOR_AI, GROW_AI_MAX_SARAN_HARIAN, GROW_AI_DISKON_MIN, GROW_AI_DISKON_MAX, GROW_AI_HARGA_MIN_RATIO, GROW_AI_HARGA_MAX_RATIO, ensureGrowSaranTable, ensureGrowAiTables, validateGrowAksi, parseGrowAksiSafe, formatGrowSaranRow, writeGrowSaranLog, computeGrowRingkasan, buildGrowSaranKandidat, getGrowModelMax, getGrowModelFlash, getGrowAiBaseUrl, getGrowAiApiKey, getGrowNightlyCursor, setGrowNightlyCursor, recordGrowKeputusan, loadGrowKeputusan30Hari, buildRecentRejectedSaranKeys, computeGrowAiCostRm, getGrowAiMonthlyUsage, recordGrowAiUsage, insertGrowSaranCandidates, computeGrowPeriodTotals, computeGrowSalesDayStats, loadGrowCandidateMaps, getGrowThinDataText, computeGrowSaranOutcomes, validateAiGrowSaranItem, callOpenRouterJson, buildGrowFallbackBriefing, buildGrowDemoBriefing, formatGrowBriefingRow, formatGrowMingguanRow, buildGrowDailySystemPrompt, maybeGenerateGrowWeeklyReport } from './worker/grow.mjs';
import { getGrowSelectDoors, computeGrowSelectMetrics, pickGrowSelectMostImportant, generateGrowSelectOptionsStep, generateGrowSelectActionStep, formatGrowSelectSessionResponse } from './worker/grow-select.mjs';
import { GROW_DEMO_ALLOWED_EVENTS, getGrowAccessInfo, buildGrowLockedResponse, buildGrowShowcaseDemo, runGrowNightly } from './worker/grow-nightly.mjs';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_SESSION_TTL_MS = 10 * 60 * 1000;

const D1_DATABASE_ID = '2dc94108-66c4-4767-b0a1-23f86d14283c';
const BACKUP_MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const BACKUP_MAX_BUCKET_BYTES = 25 * 1024 * 1024 * 1024; // 25 GB
const BACKUP_MAX_DURATION_MS = 12 * 60 * 1000; // 12 menit
const BACKUP_PART_SIZE_BYTES = 16 * 1024 * 1024; // 16 MiB per part R2 (>= 5 MiB min R2, <= 128 subrequest pada 2 GB)
const BACKUP_COUNT_TABLES = ['licenses', 'orders', 'menus'];

const CORS_ALLOW_METHODS = 'GET, POST, PATCH, DELETE, OPTIONS';
const CORS_ALLOW_HEADERS = 'Content-Type, Authorization, X-Admin-Token, X-Shop-Token';

let lastBackupState = {
  ok: false, status: 'never', lastBackupAt: null,
  filename: null, dailyKey: null, manifestKey: null,
  weeklyKey: null, monthlyKey: null,
  sizeBytes: 0, gzBytes: 0, rawBytes: 0, sha256: null,
  counts: {}, totalRows: 0, durationMs: 0, retentionDays: 7, error: null
};

const MEM_TTL_LICENSE_MS = 45 * 1000;
const MEM_TTL_KATALOG_MS = 5 * 60 * 1000;

// ---------- helper ----------




// Kata kunci wajib nama penerima resit transfer sesuai mata uang pesanan.
// MYR/RM: Touch 'n Go Malaysia (HAFIS MUHAMMAD)
// IDR/Rp: DANA Indonesia (RAJA GABUS NUSANTARA)
const PENERIMA_KATA_KUNCI = {
  MYR: ['HAFIS', 'MUHAMMAD'],
  IDR: ['RAJA', 'GABUS'],
};
// Panjang awalan minimal jika nama penerima di resit terpotong dengan "..." atau "…" (mis. "HAFIS MUHA...").
const PENERIMA_MIN_PREFIX_LEN = 4;
// Batas kesegaran tanggal resit (dihitung terhadap hari ini di zona Asia/Kuala_Lumpur).
const RESIT_TIMEZONE = 'Asia/Kuala_Lumpur';
const RESIT_MAX_AGE_DAYS = 3;
const RESIT_MAX_FUTURE_DAYS = 1;









const PAYMENT_STATUS = {
  WAITING_PAYMENT: 'Menunggu Bayaran',
  WAITING_VERIFICATION: 'Menunggu Verifikasi',
  ACTIVE: 'Aktif',
  REJECTED: 'Ditolak',
};

function normalizePaymentStatus(raw) {
  const s = String(raw || '').trim();
  const low = s.toLowerCase();
  if (s === PAYMENT_STATUS.WAITING_PAYMENT || low === 'menunggu_bayaran' || low === 'menunggu') return PAYMENT_STATUS.WAITING_PAYMENT;
  if (s === PAYMENT_STATUS.WAITING_VERIFICATION || low === 'menunggu_verifikasi') return PAYMENT_STATUS.WAITING_VERIFICATION;
  if (s === PAYMENT_STATUS.ACTIVE || low === 'aktif' || low === 'disetujui') return PAYMENT_STATUS.ACTIVE;
  if (s === PAYMENT_STATUS.REJECTED || low === 'ditolak') return PAYMENT_STATUS.REJECTED;
  return PAYMENT_STATUS.WAITING_PAYMENT;
}

function getPaymentMetaKey(type, reqId) {
  return 'pay_meta_' + String(type || 'perpanjang').trim().toLowerCase() + '_' + String(reqId || '').trim();
}

async function getPaymentMeta(env, type, reqId) {
  const key = getPaymentMetaKey(type, reqId);
  const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
  if (!row || !row.value) return null;
  try {
    const parsed = JSON.parse(String(row.value));
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function savePaymentMeta(env, type, reqId, meta) {
  const key = getPaymentMetaKey(type, reqId);
  const now = new Date().toISOString();
  const valStr = JSON.stringify(meta || {});
  const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
  if (existing) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existing.id]);
  } else {
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, valStr, now, now]);
  }
}

async function generatePaymentOrderNumber(env, tz = 'Asia/Jakarta') {
  const ymd = formatYmdInTz(new Date(), tz || 'Asia/Jakarta').replace(/-/g, '');
  const key = 'pay_seq_' + ymd;
  const now = new Date().toISOString();
  const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
  let seq = 1;
  if (row && row.value) {
    try {
      const parsed = JSON.parse(String(row.value));
      seq = (Number(parsed && parsed.seq) || 0) + 1;
    } catch (_) {
      seq = (parseInt(String(row.value), 10) || 0) + 1;
    }
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ seq }), now, row.id]);
  } else {
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, JSON.stringify({ seq }), now, now]);
  }
  return 'KM-' + ymd + '-' + String(seq).padStart(3, '0');
}

async function writePaymentAuditLog(env, {
  kode_warung,
  aksi,
  oleh,
  dari = '',
  ke = '',
  nomor_pesanan = '',
  paket = '',
  harga_paket = 0,
  jumlah_dibayar = null,
  mata_uang = '', // PERBAIKAN IDR: mata uang pembayaran opsional untuk audit log
  alasan = '',
  waktu = new Date().toISOString(),
}) {
  if (!env || !env.DB || !kode_warung) return null;
  const rid = makeRowIdSafe();
  const detailObj = {
    nomor_pesanan: String(nomor_pesanan || ''),
    paket: String(paket || ''),
    harga_paket: Number(harga_paket) || 0,
    ...(jumlah_dibayar !== null && jumlah_dibayar !== undefined ? { jumlah_dibayar: Number(jumlah_dibayar) } : {}),
    ...(mata_uang ? { mata_uang: String(mata_uang) } : {}), // PERBAIKAN IDR: catat mata uang di detail log
    ...(alasan ? { alasan: String(alasan) } : {}),
    waktu,
  };
  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [rid, String(kode_warung).trim().toUpperCase(), String(aksi || 'BAYAR_INFO'), JSON.stringify(detailObj), String(oleh || ''), String(dari || ''), String(ke || ''), waktu, waktu]
  );
  return rid;
}

function validateProofImageDataUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: false, error: 'Bukti transfer (screenshot) wajib diupload.' };
  if (s.length > 750000) return { ok: false, error: 'Ukuran gambar bukti transfer terlalu besar (maksimal 500 KB).' };
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return { ok: false, error: 'Format bukti transfer harus berupa gambar screenshot (JPG/PNG/WEBP).' };
  }
  return { ok: true, value: s };
}

const MODEL_BACA_RESIT = '@cf/qwen/qwen3.8-27b';
const BACA_RESIT_TIMEOUT_MS = 25000;
const PROMPT_BACA_RESIT_ID = [
  'Baca screenshot resit transfer ini dengan teliti.',
  'Jawab HANYA dengan satu objek JSON valid tanpa teks lain, tanpa penjelasan, tanpa markdown.',
  'Format wajib:',
  '{"nominal": angka atau null, "mata_uang": "RM"/"Rp"/null, "tanggal": "YYYY-MM-DD" atau null, "penerima": teks atau null, "nomor_rujukan": teks atau null, "pengirim": teks atau null, "status_transaksi": "berjaya"/"gagal"/"pending"/null, "yakin": true/false}',
  'Aturan ketat:',
  '- Kalau ada field yang tidak terbaca jelas, isi null. Jangan menebak.',
  '- Nominal harus berupa angka saja tanpa pemisah ribuan dan tanpa simbol mata uang.',
  '- Mata uang hanya boleh "RM", "Rp", atau null.',
  '- Tanggal dalam format YYYY-MM-DD atau null.',
  '- status_transaksi: "berjaya" jika di resit tertulis berjaya/successful/success/berhasil/sukses/completed; "gagal" jika gagal/failed/declined; "pending" jika pending/menunggu/diproses; selain itu null.',
].join('\n');

function stripJsonCodeFence(rawText) {
  let s = String(rawText || '').trim();
  const fenceMatch = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) return fenceMatch[1].trim();
  return s;
}

async function bacaResit(env, dataUrlGambar) {
  const imgCheck = validateProofImageDataUrl(dataUrlGambar);
  if (!imgCheck.ok) {
    return { ok: false, alasan: imgCheck.error };
  }
  if (!env || !env.AI || typeof env.AI.run !== 'function') {
    return { ok: false, alasan: 'ai_tidak_tersedia' };
  }
  let timeoutId = null;
  let aiRes = null;
  try {
    const aiPromise = env.AI.run(MODEL_BACA_RESIT, {
      messages: [
        { role: 'system', content: PROMPT_BACA_RESIT_ID },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Baca screenshot resit transfer ini dan jawab HANYA JSON sesuai format.' },
            { type: 'image_url', image_url: { url: imgCheck.value } },
          ],
        },
      ],
      reasoning_effort: 'low',
      temperature: 0,
      max_tokens: 1000,
    });
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('timeout')), BACA_RESIT_TIMEOUT_MS);
    });
    aiRes = await Promise.race([aiPromise, timeoutPromise]);
  } catch (err) {
    if (err && err.message === 'timeout') {
      return { ok: false, alasan: 'timeout' };
    }
    const rawMsg = err && err.message ? String(err.message) : 'ai_gagal';
    const cleanMsg = sanitizeErrorMessage(
      rawMsg.replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[gambar]'),
      getRedactSecretsFromEnv(env)
    ).slice(0, 240);
    return { ok: false, alasan: cleanMsg || 'ai_gagal' };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }

  let rawText = '';
  if (aiRes && typeof aiRes === 'object') {
    if (typeof aiRes.response === 'string' && aiRes.response.trim()) {
      rawText = aiRes.response;
    } else if (
      aiRes.choices &&
      aiRes.choices[0] &&
      aiRes.choices[0].message &&
      typeof aiRes.choices[0].message.content === 'string' &&
      aiRes.choices[0].message.content.trim()
    ) {
      rawText = aiRes.choices[0].message.content;
    }
  }
  if (!rawText.trim()) {
    return { ok: false, alasan: 'respons_kosong' };
  }

  let parsed = null;
  const cleaned = stripJsonCodeFence(rawText);
  try {
    const candidate = JSON.parse(cleaned);
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return { ok: false, alasan: 'parse_gagal', mentah: rawText };
    }
    parsed = candidate;
  } catch (_) {
    return { ok: false, alasan: 'parse_gagal', mentah: rawText };
  }

  const rawStatusTx = typeof parsed.status_transaksi === 'string'
    ? parsed.status_transaksi.trim().toLowerCase()
    : '';
  const statusTransaksi = (rawStatusTx === 'berjaya' || rawStatusTx === 'gagal' || rawStatusTx === 'pending')
    ? rawStatusTx
    : null;

  return {
    ok: true,
    hasil: {
      nominal: (typeof parsed.nominal === 'number' && Number.isFinite(parsed.nominal)) ? parsed.nominal : null,
      mata_uang: (parsed.mata_uang === 'RM' || parsed.mata_uang === 'Rp') ? parsed.mata_uang : null,
      tanggal: (typeof parsed.tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.tanggal.trim())) ? parsed.tanggal.trim() : null,
      penerima: (typeof parsed.penerima === 'string' && parsed.penerima.trim()) ? parsed.penerima.trim() : null,
      nomor_rujukan: (typeof parsed.nomor_rujukan === 'string' && parsed.nomor_rujukan.trim()) ? parsed.nomor_rujukan.trim() : null,
      pengirim: (typeof parsed.pengirim === 'string' && parsed.pengirim.trim()) ? parsed.pengirim.trim() : null,
      status_transaksi: statusTransaksi,
      yakin: parsed.yakin === true,
    },
  };
}

function enrichPaymentRow(reqRow, type, meta, namaWarungFallback = '') {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const status = normalizePaymentStatus(m.status || reqRow.status);
  const inferHarga = type === 'addon'
    ? (ADDON_PRICES_RM[String(reqRow.jenis_addon || '').toLowerCase()] || 0)
    : getPerpanjangPriceRm(inferTierFromPaket(reqRow.paket, 'RM 29'), normalizePeriode('', reqRow.paket));
  return {
    ...reqRow,
    type,
    nomor_pesanan: m.nomor_pesanan || '',
    nama_warung: m.nama_warung || namaWarungFallback || '',
    harga_paket: m.harga_paket !== undefined ? Number(m.harga_paket) : inferHarga,
    mata_uang: m.mata_uang || 'MYR', // PERBAIKAN IDR: mata uang transaksi (default MYR untuk transaksi lama)
    harga_paket_tampilan: m.harga_paket_tampilan !== undefined ? Number(m.harga_paket_tampilan) : undefined, // PERBAIKAN IDR: harga tampilan sesuai mata uang
    jumlah_dibayar: m.jumlah_dibayar !== undefined ? Number(m.jumlah_dibayar) : 0,
    tanggal_bayar: m.tanggal_bayar || reqRow.tanggal_bayar || '',
    bukti_bayar: m.bukti_bayar || '',
    has_bukti: Boolean(m.bukti_bayar),
    status,
    alasan_tolak: m.alasan_tolak || '',
    diajukan_oleh: m.diajukan_oleh || reqRow.email_pembeli || reqRow.kode_warung || '',
    diajukan_pada: m.diajukan_pada || reqRow.created_at || '',
    dikirim_bukti_pada: m.dikirim_bukti_pada || '',
    diproses_oleh: m.diproses_oleh || '',
    diproses_pada: m.diproses_pada || '',
    is_cabang: Boolean(m.is_cabang),
    kode_cabang: m.kode_cabang || '',
    induk_kode: m.induk_kode || '',
    tier_pilihan: m.tier_pilihan || '',
    ai_status: m.ai_status || '',
    ai_alasan: m.ai_alasan || '',
    ai_resit: (m.ai_resit && typeof m.ai_resit === 'object') ? m.ai_resit : null,
    ai_dibaca_pada: m.ai_dibaca_pada || '',
    nomor_rujukan: m.nomor_rujukan || (m.ai_resit && m.ai_resit.nomor_rujukan) || '',
    diputuskan_oleh: m.diputuskan_oleh || m.diproses_oleh || '',
  };
}

function formatNominalSingkat(curSymbol, val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  if (curSymbol === 'Rp') return 'Rp' + Math.round(num).toLocaleString('id-ID');
  return 'RM' + (Number.isInteger(num) ? String(num) : num.toFixed(2));
}

function normalizeNomorRujukan(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizePenerima(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPenerimaCocok(penerimaRaw, mataUangMeta) {
  const curKey = String(mataUangMeta || 'MYR').toUpperCase() === 'IDR' ? 'IDR' : 'MYR';
  const required = PENERIMA_KATA_KUNCI[curKey] || [];
  const rawStr = String(penerimaRaw || '').trim();
  if (!rawStr || required.length === 0) return false;
  const isTruncated = /(\.{2,}|…)\s*$/.test(rawStr);
  const normalized = normalizePenerima(rawStr);
  if (!normalized) return false;
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 0) return false;
  const lastToken = tokens[tokens.length - 1];
  return required.every((kw) => {
    if (tokens.includes(kw)) return true;
    if (isTruncated && lastToken.length >= PENERIMA_MIN_PREFIX_LEN && kw.startsWith(lastToken)) {
      return true;
    }
    return false;
  });
}

function isValidCalendarYmd(ymd) {
  const s = String(ymd || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && (dt.getUTCMonth() + 1) === m && dt.getUTCDate() === d;
}

async function findDuplicateNomorRujukan(env, nomorRujukan, excludeReqId = '') {
  const normRef = normalizeNomorRujukan(nomorRujukan);
  if (!normRef) return { duplicate: false, matchReqId: '' };
  const exclude = String(excludeReqId || '').trim();
  const [perpMetas, addonMetas] = await Promise.all([
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_perpanjang_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_addon_%']),
  ]);
  const allRows = [...(perpMetas || []), ...(addonMetas || [])];
  for (const row of allRows) {
    const k = String(row.key || '');
    const idFromKey = k.startsWith('pay_meta_perpanjang_')
      ? k.slice('pay_meta_perpanjang_'.length)
      : (k.startsWith('pay_meta_addon_') ? k.slice('pay_meta_addon_'.length) : '');
    let parsed = null;
    try { parsed = JSON.parse(String(row.value || '{}')); } catch (_) {}
    if (!parsed || typeof parsed !== 'object') continue;
    const entryId = String(parsed.reqId || idFromKey || '').trim();
    if (exclude && entryId === exclude) continue;
    const st = normalizePaymentStatus(parsed.status);
    const isApproved = st === PAYMENT_STATUS.ACTIVE || parsed.ai_status === 'lulus_otomatis';
    if (!isApproved) continue;
    const existingRef = normalizeNomorRujukan(parsed.nomor_rujukan || (parsed.ai_resit && parsed.ai_resit.nomor_rujukan) || '');
    if (existingRef && existingRef === normRef) {
      return { duplicate: true, matchReqId: entryId };
    }
  }
  return { duplicate: false, matchReqId: '' };
}

async function approvePerpanjangOrder(env, { reqId, kode = '', hari = 0, tier = '', periode = '', oleh = 'Admin', metaPatch = null }) {
  const reqRow = await getD1RowById(env, 'perpanjang_requests', reqId);
  if (!reqRow) return { ok: false, status: 404, error: 'Data perpanjang request tidak ditemukan.' };
  const rowKode = String(reqRow.kode_warung || '').trim().toUpperCase();
  const resolvedKode = String(kode || rowKode).trim().toUpperCase();
  if (!resolvedKode || rowKode !== resolvedKode) {
    return { ok: false, status: 400, error: 'Kode warung tidak sesuai dengan pesanan.' };
  }
  const meta = await getPaymentMeta(env, 'perpanjang', reqId);
  const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_VERIFICATION + '" yang bisa disetujui (status sekarang: ' + curStatus + ').',
    };
  }
  if (!meta || !meta.bukti_bayar) {
    return { ok: false, status: 400, error: 'Bukti transfer wajib ada sebelum menyetujui.' };
  }
  const hariInput = parseInt(hari, 10) || parseInt(reqRow.tambah_hari, 10) || (String(meta.periode || '').toLowerCase() === 'tahunan' ? 365 : 30);
  if (!hariInput || hariInput <= 0 || hariInput > 3650) {
    return { ok: false, status: 400, error: 'reqId, kode, dan jumlah hari (> 0) wajib valid.' };
  }
  const hargaPaket = Number(meta.harga_paket) || 0;
  const mataUang = meta.mata_uang || 'MYR'; // PERBAIKAN IDR: ambil mata uang dari payment meta
  const hargaValidasi = mataUang === 'IDR' ? convertPriceToIdr(hargaPaket) : hargaPaket; // PERBAIKAN IDR: hitung nominal validasi sesuai mata uang
  const labelUang = formatCurrencyLabel(mataUang); // PERBAIKAN IDR: label mata uang untuk pesan error
  const jumlahDibayar = Number(meta.jumlah_dibayar) || 0;
  if (!hargaValidasi || jumlahDibayar !== hargaValidasi) { // PERBAIKAN IDR: validasi jumlah dibayar terhadap hargaValidasi
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString('id-ID') + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString('id-ID') + ').' }; // PERBAIKAN IDR: pesan error dengan format mata uang
  }

  const lis = await findLicenseByKode(env, resolvedKode);
  if (!lis) return { ok: false, status: 404, error: 'Lisensi tidak ketemu: ' + resolvedKode };
  const lisId = lis.id || lis.$id;
  const tz = await getShopTimezone(env, resolvedKode);
  const todayStr = formatYmdInTz(new Date(), tz);
  const isSetupApprove = isLicenseSetupServer(lis);
  const isCabangTagihan = Boolean(meta.is_cabang || isCabangLicense(lis));

  const hasTierInput = Boolean(tier && String(tier).trim());
  const hasPeriodeInput = Boolean(periode && String(periode).trim());
  let resolvedTier = hasTierInput
    ? normalizeTier(tier, resolvedKode)
    : normalizeTier(meta.tier_pilihan || meta.tier || inferTierFromPaket(reqRow && reqRow.paket, '') || lis.tier, resolvedKode);
  if (!resolvedTier || resolvedTier === 'TRIAL') resolvedTier = 'RM 29';
  const resolvedPeriode = hasPeriodeInput
    ? normalizePeriode(periode)
    : (meta.periode || normalizePeriode('', (reqRow && reqRow.paket) || (hariInput >= 360 ? 'tahunan' : 'bulanan')));

  const hariFinal = isSetupApprove ? (resolvedPeriode === 'tahunan' ? 365 : 30) : hariInput;
  const currentExp = String(lis.sampai_tanggal || '').trim();
  const baseYmd = isSetupApprove
    ? todayStr
    : ((/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr);
  const sampai = addDaysYmd(baseYmd, hariFinal);

  const tQuota = getQuotaForTier(resolvedTier, resolvedKode);
  const now = new Date().toISOString();
  const nextKatalog = tQuota.katalog !== undefined
    ? tQuota.katalog
    : (normalizeTier(lis.tier, resolvedKode) === 'TRIAL' ? 0 : (Number(lis.katalog) || 0));

  await d1Run(
    env,
    'UPDATE licenses SET sampai_tanggal = ?, aktif = ?, status = ?, tier = ?, periode = ?, max_kasir = ?, max_pelayan = ?, max_dapur = ?, max_staf_dapur = ?, max_meja = ?, max_menu = ?, katalog = ?, updated_at = ? WHERE id = ?',
    [sampai, 1, 'aktif', resolvedTier, resolvedPeriode, tQuota.max_kasir, tQuota.max_pelayan, tQuota.max_dapur, tQuota.max_staf_dapur, tQuota.max_meja, tQuota.max_menu, nextKatalog, now, lisId]
  );
  await d1Run(
    env,
    'UPDATE perpanjang_requests SET status = ?, updated_at = ? WHERE id = ?',
    [PAYMENT_STATUS.ACTIVE, now, reqId]
  );
  await savePaymentMeta(env, 'perpanjang', reqId, {
    ...meta,
    ...(metaPatch && typeof metaPatch === 'object' ? metaPatch : {}),
    status: PAYMENT_STATUS.ACTIVE,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await writePaymentAuditLog(env, {
    kode_warung: resolvedKode,
    aksi: 'BAYAR_SETUJU',
    oleh,
    dari: PAYMENT_STATUS.WAITING_VERIFICATION,
    ke: PAYMENT_STATUS.ACTIVE,
    nomor_pesanan: meta.nomor_pesanan || '',
    paket: meta.paket || reqRow.paket || '',
    harga_paket: hargaPaket,
    jumlah_dibayar: jumlahDibayar,
    mata_uang: mataUang, // PERBAIKAN IDR: simpan mata uang ke audit log
    waktu: now,
  });
  invalidateShopLicenseCache(env, resolvedKode);
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      kode: resolvedKode,
      status: PAYMENT_STATUS.ACTIVE,
      status_lisensi: 'aktif',
      is_cabang: isCabangTagihan,
      nomor_pesanan: meta.nomor_pesanan || '',
      sampai_tanggal: sampai,
      tier: resolvedTier,
      periode: resolvedPeriode,
      tz,
    },
  };
}

async function rejectPerpanjangOrder(env, { reqId, alasan, oleh = 'Admin' }) {
  const cleanAlasan = String(alasan || '').trim().slice(0, 300);
  if (!reqId) return { ok: false, status: 400, error: 'reqId wajib diisi' };
  if (!cleanAlasan) return { ok: false, status: 400, error: 'Alasan penolakan wajib diisi.' };
  const reqRow = await getD1RowById(env, 'perpanjang_requests', reqId);
  if (!reqRow) return { ok: false, status: 404, error: 'Data perpanjang request tidak ditemukan.' };
  const meta = await getPaymentMeta(env, 'perpanjang', reqId);
  const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_VERIFICATION + '" yang bisa ditolak (status sekarang: ' + curStatus + ').',
    };
  }
  const now = new Date().toISOString();
  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  await d1Run(env, 'UPDATE perpanjang_requests SET status = ?, updated_at = ? WHERE id = ?', [PAYMENT_STATUS.REJECTED, now, reqId]);
  await savePaymentMeta(env, 'perpanjang', reqId, {
    ...(meta || { reqId, type: 'perpanjang', kode_warung: kode, paket: reqRow.paket }),
    status: PAYMENT_STATUS.REJECTED,
    alasan_tolak: cleanAlasan,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await writePaymentAuditLog(env, {
    kode_warung: kode,
    aksi: 'BAYAR_TOLAK',
    oleh,
    dari: PAYMENT_STATUS.WAITING_VERIFICATION,
    ke: PAYMENT_STATUS.REJECTED,
    nomor_pesanan: (meta && meta.nomor_pesanan) || '',
    paket: (meta && meta.paket) || reqRow.paket || '',
    harga_paket: (meta && meta.harga_paket) || 0,
    jumlah_dibayar: (meta && meta.jumlah_dibayar) || 0,
    alasan: cleanAlasan,
    waktu: now,
  });
  return { ok: true, status: 200, data: { ok: true, status: PAYMENT_STATUS.REJECTED, alasan_tolak: cleanAlasan } };
}

async function approveAddonOrder(env, { rowId, oleh = 'Admin', metaPatch = null }) {
  if (!rowId) return { ok: false, status: 400, error: 'rowId wajib diisi' };
  const reqRow = await getD1RowById(env, 'addon_requests', rowId);
  if (!reqRow) return { ok: false, status: 404, error: 'Data add-on request tidak ditemukan' };
  const meta = await getPaymentMeta(env, 'addon', rowId);
  const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_VERIFICATION + '" yang bisa disetujui (status sekarang: ' + curStatus + ').',
    };
  }
  if (!meta || !meta.bukti_bayar) {
    return { ok: false, status: 400, error: 'Bukti transfer wajib ada sebelum menyetujui.' };
  }
  const jenis = String(reqRow.jenis_addon || '').trim().toLowerCase();
  const hargaPaket = Number(meta.harga_paket) || ADDON_PRICES_RM[jenis] || 0;
  const mataUang = meta.mata_uang || 'MYR'; // PERBAIKAN IDR: ambil mata uang dari payment meta
  const hargaValidasi = mataUang === 'IDR' ? convertPriceToIdr(hargaPaket) : hargaPaket; // PERBAIKAN IDR: hitung nominal validasi sesuai mata uang
  const labelUang = formatCurrencyLabel(mataUang); // PERBAIKAN IDR: label mata uang untuk pesan error
  const jumlahDibayar = Number(meta.jumlah_dibayar) || 0;
  if (!hargaValidasi || jumlahDibayar !== hargaValidasi) { // PERBAIKAN IDR: validasi jumlah dibayar terhadap hargaValidasi
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString('id-ID') + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString('id-ID') + ').' }; // PERBAIKAN IDR: pesan error dengan format mata uang
  }

  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  const jLama = Number(reqRow.jumlah_lama) || 0;
  const jBaru = Number(reqRow.jumlah_baru);
  const delta = jBaru - jLama;
  const featureOnlyAddons = ['katalog', 'laporan', 'backup', 'offline', 'grow'];
  if (!featureOnlyAddons.includes(jenis) && (!Number.isFinite(delta) || delta <= 0)) {
    return { ok: false, status: 400, error: 'Delta jumlah tidak valid: ' + delta };
  }
  const lis = await findLicenseByKode(env, kode);
  if (!lis) return { ok: false, status: 404, error: 'Lisensi tidak ketemu: ' + kode };
  const addonKeyCheck = 'addons_' + kode;
  const addonSetRowCheck = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKeyCheck]);
  let addonSetObjCheck = {};
  if (addonSetRowCheck && addonSetRowCheck.value) { try { addonSetObjCheck = JSON.parse(String(addonSetRowCheck.value)) || {}; } catch (_) {} }
  const elig = checkAddonEligibility(lis, jenis, addonSetObjCheck);
  if (!elig.ok) {
    return { ok: false, status: elig.status, error: elig.error };
  }
  const lisId = lis.id || lis.$id;
  const patchLisensi = {};
  if (jenis === 'meja') patchLisensi.max_meja = (Number(lis.max_meja) || 0) + delta;
  else if (jenis === 'pelayan') patchLisensi.max_pelayan = (Number(lis.max_pelayan) || 0) + delta;
  else if (jenis === 'kasir') patchLisensi.max_kasir = (Number(lis.max_kasir) || 0) + delta;
  else if (jenis === 'dapur') {
    patchLisensi.max_dapur = (Number(lis.max_dapur) || 0) + delta;
    if (lis.max_staf_dapur !== undefined) patchLisensi.max_staf_dapur = (Number(lis.max_staf_dapur) || 0) + delta;
  }
  else if (jenis === 'menu') patchLisensi.max_menu = (Number(lis.max_menu) || 0) + delta;
  else if (jenis === 'katalog') patchLisensi.katalog = 1;
  else if (!['laporan', 'backup', 'offline', 'grow'].includes(jenis)) {
    return { ok: false, status: 400, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon };
  }

  const now = new Date().toISOString();
  if (Object.keys(patchLisensi).length > 0) {
    const cols = Object.keys(patchLisensi);
    const sets = cols.map(c => c + ' = ?');
    sets.push('updated_at = ?');
    const vals = [...cols.map(c => patchLisensi[c]), now, lisId];
    await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);
  } else {
    const addonKey = 'addons_' + kode;
    const existingSet = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKey]);
    let curObj = {};
    if (existingSet && existingSet.value) { try { curObj = JSON.parse(String(existingSet.value)) || {}; } catch (_) {} }
    curObj[jenis] = true;
    const valStr = JSON.stringify(curObj);
    if (existingSet) {
      await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existingSet.id]);
    } else {
      await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), addonKey, valStr, now, now]);
    }
  }
  await d1Run(env, 'UPDATE addon_requests SET status = ?, updated_at = ? WHERE id = ?', [PAYMENT_STATUS.ACTIVE, now, rowId]);
  await savePaymentMeta(env, 'addon', rowId, {
    ...meta,
    ...(metaPatch && typeof metaPatch === 'object' ? metaPatch : {}),
    status: PAYMENT_STATUS.ACTIVE,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await writePaymentAuditLog(env, {
    kode_warung: kode,
    aksi: 'BAYAR_SETUJU',
    oleh,
    dari: PAYMENT_STATUS.WAITING_VERIFICATION,
    ke: PAYMENT_STATUS.ACTIVE,
    nomor_pesanan: meta.nomor_pesanan || '',
    paket: meta.paket || reqRow.paket || '',
    harga_paket: hargaPaket,
    jumlah_dibayar: jumlahDibayar,
    mata_uang: mataUang, // PERBAIKAN IDR: simpan mata uang ke audit log
    waktu: now,
  });
  invalidateShopLicenseCache(env, kode);
  return {
    ok: true,
    status: 200,
    data: { ok: true, kode, status: PAYMENT_STATUS.ACTIVE, nomor_pesanan: meta.nomor_pesanan || '', jenis, delta, patchLisensi },
  };
}

async function rejectAddonOrder(env, { rowId, alasan, oleh = 'Admin' }) {
  const cleanAlasan = String(alasan || '').trim().slice(0, 300);
  if (!rowId) return { ok: false, status: 400, error: 'rowId wajib diisi' };
  if (!cleanAlasan) return { ok: false, status: 400, error: 'Alasan penolakan wajib diisi.' };
  const reqRow = await getD1RowById(env, 'addon_requests', rowId);
  if (!reqRow) return { ok: false, status: 404, error: 'Data add-on request tidak ditemukan' };
  const meta = await getPaymentMeta(env, 'addon', rowId);
  const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_VERIFICATION + '" yang bisa ditolak (status sekarang: ' + curStatus + ').',
    };
  }
  const now = new Date().toISOString();
  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  await d1Run(env, 'UPDATE addon_requests SET status = ?, updated_at = ? WHERE id = ?', [PAYMENT_STATUS.REJECTED, now, rowId]);
  await savePaymentMeta(env, 'addon', rowId, {
    ...(meta || { reqId: rowId, type: 'addon', kode_warung: kode, paket: reqRow.paket }),
    status: PAYMENT_STATUS.REJECTED,
    alasan_tolak: cleanAlasan,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await writePaymentAuditLog(env, {
    kode_warung: kode,
    aksi: 'BAYAR_TOLAK',
    oleh,
    dari: PAYMENT_STATUS.WAITING_VERIFICATION,
    ke: PAYMENT_STATUS.REJECTED,
    nomor_pesanan: (meta && meta.nomor_pesanan) || '',
    paket: (meta && meta.paket) || reqRow.paket || '',
    harga_paket: (meta && meta.harga_paket) || 0,
    jumlah_dibayar: (meta && meta.jumlah_dibayar) || 0,
    alasan: cleanAlasan,
    waktu: now,
  });
  return { ok: true, status: 200, data: { ok: true, status: PAYMENT_STATUS.REJECTED, alasan_tolak: cleanAlasan } };
}

async function evaluasiResitOtomatis(env, { type, reqId, dataUrlGambar = '' }) {
  try {
    const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
    const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
    const cleanId = String(reqId || '').trim();
    if (!cleanId) return { ok: false, skipped: true, reason: 'reqId_kosong' };

    const reqBefore = await getD1RowById(env, table, cleanId);
    const metaBefore = await getPaymentMeta(env, cleanType, cleanId);
    if (!reqBefore || !metaBefore) return { ok: false, skipped: true, reason: 'pesanan_tidak_ditemukan' };

    const statusBefore = normalizePaymentStatus(metaBefore.status || reqBefore.status);
    if (statusBefore !== PAYMENT_STATUS.WAITING_VERIFICATION || metaBefore.ai_status === 'lulus_otomatis') {
      return { ok: true, skipped: true, reason: 'already_decided' };
    }

    const imgUrl = dataUrlGambar || metaBefore.bukti_bayar || '';
    const aiOut = await bacaResit(env, imgUrl);

    const reqRow = await getD1RowById(env, table, cleanId);
    const meta = await getPaymentMeta(env, cleanType, cleanId);
    if (!reqRow || !meta) return { ok: false, skipped: true, reason: 'pesanan_tidak_ditemukan' };

    const curStatus = normalizePaymentStatus(meta.status || reqRow.status);
    if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION || meta.ai_status === 'lulus_otomatis') {
      return { ok: true, skipped: true, reason: 'already_decided' };
    }

    const nowIso = new Date().toISOString();
    const kode = String(reqRow.kode_warung || meta.kode_warung || '').trim().toUpperCase();
    const namaWarung = String(meta.nama_warung || '').trim();
    const warungLabel = namaWarung ? (kode + ' / ' + namaWarung) : kode;

    const jenisAddon = cleanType === 'addon' ? String(reqRow.jenis_addon || '').trim().toLowerCase() : '';
    const hargaPaket = Number(meta.harga_paket) || (cleanType === 'addon' ? (ADDON_PRICES_RM[jenisAddon] || 0) : 0);
    const mataUangMeta = String(meta.mata_uang || 'MYR').toUpperCase();
    const expectedCurrency = mataUangMeta === 'IDR' ? 'Rp' : 'RM';
    const hargaValidasi = mataUangMeta === 'IDR' ? convertPriceToIdr(hargaPaket) : hargaPaket;
    const cbJenis = cleanType === 'addon' ? 'tambahan' : 'perpanjang';
    const inlineButtons = [[
      { text: 'Lulus', callback_data: 'bayar:lulus:' + cbJenis + ':' + cleanId },
      { text: 'Tolak', callback_data: 'bayar:tolak:' + cbJenis + ':' + cleanId },
    ]];

    if (!aiOut || !aiOut.ok || !aiOut.hasil) {
      const alasanGagal = 'AI gagal/timeout: ' + String((aiOut && aiOut.alasan) || 'tidak_diketahui').slice(0, 120);
      const aiResitEmpty = {
        nominal: null,
        mata_uang: null,
        tanggal: null,
        penerima: null,
        nomor_rujukan: null,
        pengirim: null,
        status_transaksi: null,
        yakin: false,
        waktu_dibaca: nowIso,
      };
      await savePaymentMeta(env, cleanType, cleanId, {
        ...meta,
        ai_resit: aiResitEmpty,
        ai_status: 'perlu_keputusan_admin',
        ai_alasan: alasanGagal,
        ai_dibaca_pada: nowIso,
        nomor_rujukan: '',
      });
      const tgText =
        'Peringatan: AI gagal membaca resit, pesanan masuk keputusan manual.\n' +
        'Warung: ' + warungLabel + '\n' +
        'Tagihan: ' + formatNominalSingkat(expectedCurrency, hargaValidasi) + '\n' +
        'Nominal terbaca: tidak terbaca\n' +
        'Alasan: ' + alasanGagal;
      const tgRes = await sendTelegramPaymentNotification(env, tgText, inlineButtons);
      return { ok: true, keputusan: 'perlu_keputusan_admin', alasan: alasanGagal, telegramSent: Boolean(tgRes && tgRes.sent) };
    }

    const h = aiOut.hasil;
    const normalizedRujukan = normalizeNomorRujukan(h.nomor_rujukan);
    const aiResitRecord = {
      nominal: h.nominal,
      mata_uang: h.mata_uang,
      tanggal: h.tanggal,
      penerima: h.penerima,
      nomor_rujukan: normalizedRujukan || null,
      pengirim: h.pengirim,
      status_transaksi: h.status_transaksi || null,
      yakin: h.yakin === true,
      waktu_dibaca: nowIso,
    };

    const reasons = [];
    if (h.nominal === null) {
      reasons.push('nominal tidak terbaca');
    } else if (!hargaValidasi || h.nominal !== hargaValidasi) {
      reasons.push('nominal tidak cocok: dibayar ' + formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal) + ', tagihan ' + formatNominalSingkat(expectedCurrency, hargaValidasi));
    }
    if (h.mata_uang !== expectedCurrency) {
      reasons.push('mata uang tidak cocok: terbaca ' + (h.mata_uang || '-') + ', tagihan ' + expectedCurrency);
    }
    if (!isPenerimaCocok(h.penerima, mataUangMeta)) {
      reasons.push('penerima tidak cocok: ' + (h.penerima || '-'));
    }
    if (h.status_transaksi !== 'berjaya') {
      reasons.push('status transaksi bukan berjaya: ' + (h.status_transaksi || '-'));
    }
    const todayMy = formatYmdInTz(new Date(), RESIT_TIMEZONE);
    const tanggalDiff = isValidCalendarYmd(h.tanggal) ? computeDaysDiffYmd(h.tanggal, todayMy) : null;
    if (tanggalDiff === null || tanggalDiff < -RESIT_MAX_AGE_DAYS || tanggalDiff > RESIT_MAX_FUTURE_DAYS) {
      reasons.push('tanggal resit tidak segar: ' + (h.tanggal || '-'));
    }
    if (h.yakin !== true) {
      reasons.push('AI tidak yakin');
    }
    if (!normalizedRujukan) {
      reasons.push('nomor rujukan tidak terbaca');
    } else {
      const dup = await findDuplicateNomorRujukan(env, normalizedRujukan, cleanId);
      if (dup.duplicate) {
        reasons.push('rujukan sudah pernah dipakai');
      }
    }

    if (reasons.length === 0) {
      const aiAlasan = 'nominal cocok, mata uang cocok, penerima cocok, status berjaya, tanggal segar, AI yakin, rujukan baru';
      const metaPatch = {
        ai_resit: aiResitRecord,
        ai_status: 'lulus_otomatis',
        ai_alasan: aiAlasan,
        ai_dibaca_pada: nowIso,
        nomor_rujukan: normalizedRujukan,
      };
      const approveRes = cleanType === 'addon'
        ? await approveAddonOrder(env, { rowId: cleanId, oleh: 'AI_OTOMATIS', metaPatch })
        : await approvePerpanjangOrder(env, { reqId: cleanId, kode, hari: reqRow.tambah_hari, oleh: 'AI_OTOMATIS', metaPatch });

      if (approveRes && approveRes.ok) {
        const tgText = 'Lulus otomatis: warung ' + warungLabel + ', ' + formatNominalSingkat(expectedCurrency, h.nominal) + ', rujukan ' + normalizedRujukan + ', lisensi aktif. Silakan cocokkan mutasi.';
        const tgRes = await sendTelegramPaymentNotification(env, tgText);
        return { ok: true, keputusan: 'lulus_otomatis', alasan: aiAlasan, telegramSent: Boolean(tgRes && tgRes.sent) };
      }

      if (approveRes && approveRes.alreadyDecided) {
        return { ok: true, skipped: true, reason: 'already_decided' };
      }

      const fallbackAlasan = String((approveRes && approveRes.error) || 'validasi aktivasi gagal').slice(0, 200);
      await savePaymentMeta(env, cleanType, cleanId, {
        ...meta,
        ai_resit: aiResitRecord,
        ai_status: 'perlu_keputusan_admin',
        ai_alasan: fallbackAlasan,
        ai_dibaca_pada: nowIso,
        nomor_rujukan: normalizedRujukan,
      });
      const tgText =
        'Perlu keputusan admin: warung ' + warungLabel + '\n' +
        'Tagihan: ' + formatNominalSingkat(expectedCurrency, hargaValidasi) + '\n' +
        'Nominal terbaca: ' + formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal) + '\n' +
        'Rujukan: ' + (normalizedRujukan || '-') + '\n' +
        'Alasan: ' + fallbackAlasan;
      const tgRes = await sendTelegramPaymentNotification(env, tgText, inlineButtons);
      return { ok: true, keputusan: 'perlu_keputusan_admin', alasan: fallbackAlasan, telegramSent: Boolean(tgRes && tgRes.sent) };
    }

    const aiAlasan = reasons.join('; ');
    await savePaymentMeta(env, cleanType, cleanId, {
      ...meta,
      ai_resit: aiResitRecord,
      ai_status: 'perlu_keputusan_admin',
      ai_alasan: aiAlasan,
      ai_dibaca_pada: nowIso,
      nomor_rujukan: normalizedRujukan,
    });
    const nominalTerbacaTxt = h.nominal !== null
      ? formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal)
      : 'tidak terbaca';
    const tgText =
      'Perlu keputusan admin: warung ' + warungLabel + '\n' +
      'Tagihan: ' + formatNominalSingkat(expectedCurrency, hargaValidasi) + '\n' +
      'Nominal terbaca: ' + nominalTerbacaTxt + '\n' +
      'Rujukan: ' + (normalizedRujukan || '-') + '\n' +
      'Alasan: ' + aiAlasan;
    const tgRes = await sendTelegramPaymentNotification(env, tgText, inlineButtons);
    return { ok: true, keputusan: 'perlu_keputusan_admin', alasan: aiAlasan, telegramSent: Boolean(tgRes && tgRes.sent) };
  } catch (err) {
    return { ok: false, alasan: sanitizeErrorMessage(err?.message || 'evaluasi_gagal', getRedactSecretsFromEnv(env)) };
  }
}


async function writeAdminAuditLog(env, {
  kode_warung,
  aksi,
  admin = 'Admin',
  dari = '',
  ke = '',
  alasan = '',
  ringkasan = '',
  extra = {},
  waktu = new Date().toISOString(),
}) {
  if (!env || !env.DB || !kode_warung) return null;
  const rid = makeRowIdSafe();
  const detailObj = {
    admin: String(admin || 'Admin'),
    aksi: String(aksi || ''),
    alasan: String(alasan || ''),
    paket: String(ringkasan || ''),
    ...extra,
    waktu,
  };
  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [rid, String(kode_warung).trim().toUpperCase(), String(aksi || 'ADMIN_AKSI'), JSON.stringify(detailObj), String(admin || 'Admin'), String(dari || ''), String(ke || ''), waktu, waktu]
  );
  return rid;
}

async function loadAdminDashboardState(env, reqBulan = '') {
  const bulanIni = /^\d{4}-\d{2}$/.test(String(reqBulan || '').trim())
    ? String(reqBulan).trim()
    : formatYmdInTz(new Date(), 'Asia/Jakarta').slice(0, 7);

  const [licenses, perpRows, addonRows, pengaturanRows, metaPerpRows, metaAddonRows, addonSetRows, tzRows] = await Promise.all([
    d1All(env, 'licenses', 'SELECT * FROM licenses'),
    d1All(env, 'perpanjang_requests', 'SELECT * FROM perpanjang_requests ORDER BY created_at DESC'),
    d1All(env, 'addon_requests', 'SELECT * FROM addon_requests ORDER BY created_at DESC'),
    d1All(env, 'pengaturan', 'SELECT * FROM pengaturan'),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_perpanjang_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_addon_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['addons_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['tz_%']),
  ]);

  const pgByKode = {};
  for (const p of pengaturanRows) {
    const k = String(p.kedai || '').trim().toUpperCase();
    if (k) pgByKode[k] = p;
  }

  const tzByKode = {};
  for (const r of tzRows) {
    const k = String(r.key || '');
    if (!k.startsWith('tz_')) continue;
    const kode = k.slice(3).trim().toUpperCase();
    try {
      const parsed = JSON.parse(String(r.value || '{}'));
      if (parsed && parsed.tz) tzByKode[kode] = normalizeTimezone(parsed.tz);
    } catch (_) {}
  }

  const addonSetByKode = {};
  for (const r of addonSetRows) {
    const k = String(r.key || '');
    if (!k.startsWith('addons_')) continue;
    const kode = k.slice(7).trim().toUpperCase();
    try {
      const parsed = JSON.parse(String(r.value || '{}'));
      if (parsed && typeof parsed === 'object') addonSetByKode[kode] = parsed;
    } catch (_) {}
  }

  const parseMetaMap = (rows, prefix) => {
    const out = {};
    for (const mr of rows) {
      const k = String(mr.key || '');
      if (!k.startsWith(prefix)) continue;
      try { out[k.slice(prefix.length)] = JSON.parse(String(mr.value || '{}')); } catch (_) {}
    }
    return out;
  };
  const perpMetaById = parseMetaMap(metaPerpRows, 'pay_meta_perpanjang_');
  const addonMetaById = parseMetaMap(metaAddonRows, 'pay_meta_addon_');

  const namaByKode = {};
  for (const l of licenses) {
    const k = String(l.kode_warung || '').trim().toUpperCase();
    if (k) namaByKode[k] = String(l.nama_warung || (pgByKode[k] && pgByKode[k].nama_warung) || '');
  }

  const allPayments = [
    ...perpRows.map((r) => {
      const id = r.id || r.$id;
      const kode = String(r.kode_warung || '').trim().toUpperCase();
      const row = enrichPaymentRow(r, 'perpanjang', perpMetaById[id], namaByKode[kode] || '');
      row.no_wa = String((pgByKode[kode] && pgByKode[kode].no_wa) || '');
      return row;
    }),
    ...addonRows.map((r) => {
      const id = r.id || r.$id;
      const kode = String(r.kode_warung || '').trim().toUpperCase();
      const row = enrichPaymentRow(r, 'addon', addonMetaById[id], namaByKode[kode] || '');
      row.no_wa = String((pgByKode[kode] && pgByKode[kode].no_wa) || '');
      return row;
    }),
  ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

  const paymentsByKode = {};
  let totalMenungguVerifikasi = 0;
  let pemasukanBulanIni = 0;
  let pemasukanBulanIniMYR = 0; // PERBAIKAN IDR: total pemasukan bulan ini mata uang MYR
  let pemasukanBulanIniIDR = 0; // PERBAIKAN IDR: total pemasukan bulan ini mata uang IDR
  const monthlyPayments = [];

  for (const p of allPayments) {
    const k = String(p.kode_warung || '').trim().toUpperCase();
    if (k) {
      if (!paymentsByKode[k]) paymentsByKode[k] = [];
      paymentsByKode[k].push(p);
    }
    if (p.status === PAYMENT_STATUS.WAITING_VERIFICATION) totalMenungguVerifikasi++;
    if (p.status === PAYMENT_STATUS.ACTIVE) {
      const effDate = String(p.diproses_pada || p.tanggal_bayar || p.updated_at || p.created_at || '').slice(0, 7);
      if (effDate === bulanIni) {
        const mataUang = p.mata_uang || 'MYR'; // PERBAIKAN IDR: ambil mata uang transaksi
        const nom = Number(p.jumlah_dibayar || (mataUang === 'IDR' ? (p.harga_paket_tampilan || convertPriceToIdr(p.harga_paket)) : p.harga_paket)) || 0; // PERBAIKAN IDR: nominal dibayar sesuai mata uang
        if (mataUang === 'IDR') { // PERBAIKAN IDR: pisahkan akumulasi IDR dan MYR
          pemasukanBulanIniIDR = Math.round((pemasukanBulanIniIDR + nom) * 100) / 100; // PERBAIKAN IDR: tambah pemasukan IDR
        } else {
          pemasukanBulanIniMYR = Math.round((pemasukanBulanIniMYR + nom) * 100) / 100; // PERBAIKAN IDR: tambah pemasukan MYR
          pemasukanBulanIni = Math.round((pemasukanBulanIni + nom) * 100) / 100; // PERBAIKAN IDR: jaga pemasukanBulanIni MYR
        }
        monthlyPayments.push({
          id: p.id || p.$id || '',
          nomor_pesanan: p.nomor_pesanan || '-',
          tanggal: String(p.diproses_pada || p.tanggal_bayar || p.created_at || '').slice(0, 10),
          kode_warung: k,
          nama_warung: p.nama_warung || namaByKode[k] || '',
          no_wa: p.no_wa || '',
          tipe: p.type === 'addon' ? 'Add-on' : 'Perpanjang',
          paket: p.paket || p.jenis_addon || '-',
          mata_uang: mataUang, // PERBAIKAN IDR: sertakan mata uang per item laporan
          jumlah_dibayar: nom,
          diproses_pada: p.diproses_pada || p.created_at || '',
        });
      }
    }
  }

  let totalTokoAktif = 0;
  let totalMauHabis7Hari = 0;
  const reminders = [];
  const stores = [];

  for (const rawLis of licenses) {
    const lis = sanitizeLicense(rawLis);
    const kode = String(lis.kode_warung || '').trim().toUpperCase();
    const pg = pgByKode[kode] || {};
    const tz = tzByKode[kode] || 'Asia/Jakarta';
    const todayShop = formatYmdInTz(new Date(), tz);
    const exp = String(lis.sampai_tanggal || '').trim();
    const sisaHariNum = computeDaysDiffYmd(exp, todayShop);
    const aktifDb = Boolean(lis.aktif);
    const aktifEfektif = aktifDb && (sisaHariNum === null || sisaHariNum >= 0);
    const reminderLevel = getReminderLevel(sisaHariNum, aktifDb);
    const addonsInfo = computeActiveAddons(lis, addonSetByKode[kode] || {});
    const shopPays = paymentsByKode[kode] || [];
    const orderNumbers = shopPays.map((p) => p.nomor_pesanan).filter(Boolean);
    const hasPendingVerification = shopPays.some((p) => p.status === PAYMENT_STATUS.WAITING_VERIFICATION);
    const hasRejected = shopPays.some((p) => p.status === PAYMENT_STATUS.REJECTED);

    if (aktifEfektif) totalTokoAktif++;
    if (reminderLevel) {
      totalMauHabis7Hari++;
      reminders.push({
        kode_warung: kode,
        nama_warung: String(lis.nama_warung || pg.nama_warung || ''),
        no_wa: String(pg.no_wa || ''),
        email_pembeli: String(lis.email_pembeli || ''),
        sampai_tanggal: exp,
        sisa_hari: sisaHariNum,
        reminder_level: reminderLevel,
        tier: lis.tier,
      });
    }

    stores.push({
      id: lis.id || lis.$id || '',
      kode_warung: kode,
      nama_warung: String(lis.nama_warung || pg.nama_warung || ''),
      no_wa: String(pg.no_wa || ''),
      email_pembeli: String(lis.email_pembeli || ''),
      aktif: aktifDb,
      aktif_efektif: aktifEfektif,
      diblokir: !aktifDb,
      sampai_tanggal: exp,
      sisa_hari: sisaHariNum,
      reminder_level: reminderLevel,
      tier: lis.tier,
      periode: lis.periode,
      addons_aktif: addonsInfo.labels,
      addons_detail: addonsInfo,
      order_numbers: orderNumbers,
      latest_payment_status: shopPays[0] ? shopPays[0].status : '',
      has_pending_verification: hasPendingVerification,
      has_rejected: hasRejected,
      jumlah_bayaran: shopPays.length,
    });
  }

  reminders.sort((a, b) => (a.sisa_hari - b.sisa_hari) || a.kode_warung.localeCompare(b.kode_warung));
  stores.sort((a, b) => {
    const aUrg = a.reminder_level ? 0 : 1;
    const bUrg = b.reminder_level ? 0 : 1;
    if (aUrg !== bUrg) return aUrg - bUrg;
    if (aUrg === 0) return (a.sisa_hari - b.sisa_hari) || a.kode_warung.localeCompare(b.kode_warung);
    return String(a.sampai_tanggal || '9999-12-31').localeCompare(String(b.sampai_tanggal || '9999-12-31')) || a.kode_warung.localeCompare(b.kode_warung);
  });

  return {
    bulanIni,
    summary: {
      totalToko: stores.length,
      totalTokoAktif,
      totalMenungguVerifikasi,
      totalMauHabis7Hari,
      pemasukanBulanIni,
      pemasukanBulanIniMYR, // PERBAIKAN IDR: ringkasan pemasukan MYR
      pemasukanBulanIniIDR, // PERBAIKAN IDR: ringkasan pemasukan IDR
    },
    reminders,
    stores,
    allPayments,
    paymentsByKode,
    monthlyPayments,
    pgByKode,
    addonSetByKode,
    namaByKode,
  };
}

function makeKodeWarung() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  let s = '', s2 = '';
  for (let i = 0; i < 4; i++) s += chars[b[i] % chars.length];
  for (let i = 4; i < 8; i++) s2 += chars[b[i] % chars.length];
  return 'KM-' + s + '-' + s2;
}


// ---------- D1 layer (single data strategy, Appwrite system field mapping) ----------















async function computeShopOmzetSummary(env, licRow, nowDate) {
  const cleanKode = String((licRow && licRow.kode_warung) || '').trim().toUpperCase();
  const tzMu = await resolveShopTzAndCurrency(env, cleanKode);
  const todayYmd = formatYmdInTz(nowDate, tzMu.tz);
  const bulanIni = todayYmd.slice(0, 7);
  const monthStartYmd = bulanIni + '-01';
  const nextMonthStartYmd = getNextMonthStartYmd(bulanIni);
  const queryStartIso = new Date(Date.parse(localWallTimeToUtcIso(monthStartYmd, 0, 0, 0, 0, tzMu.tz)) - 14 * 3600000).toISOString();
  const queryEndIso = new Date(Date.parse(localWallTimeToUtcIso(nextMonthStartYmd, 0, 0, 0, 0, tzMu.tz)) + 14 * 3600000).toISOString();

  const [orders, menus, rekapRow] = await Promise.all([
    d1All(
      env,
      'orders',
      'SELECT * FROM orders WHERE kedai = ? AND status = ? AND created_at >= ? AND created_at < ?',
      [cleanKode, 'selesai', queryStartIso, queryEndIso]
    ),
    d1All(env, 'menus', 'SELECT id, nama, harga FROM menus WHERE kedai = ?', [cleanKode]),
    d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['rekap_bulanan_' + cleanKode]).catch(() => null),
  ]);

  const menuHargaById = new Map();
  const menuHargaByNama = new Map();
  for (const m of menus) {
    const h = Number(m && m.harga) || 0;
    const mid = String((m && (m.id || m.$id)) || '').trim();
    const mn = String((m && m.nama) || '').trim();
    if (mid && !menuHargaById.has(mid)) menuHargaById.set(mid, h);
    if (mn && !menuHargaByNama.has(mn)) menuHargaByNama.set(mn, h);
  }

  let omzetHari = 0;
  let orderHari = 0;
  let omzetBulan = 0;
  let orderBulan = 0;
  for (const o of orders) {
    if (!o || String(o.status || '') !== 'selesai') continue;
    const ts = o.created_at || o.created;
    if (!ts) continue;
    const tgl = formatYmdInTz(ts, tzMu.tz);
    if (tgl.slice(0, 7) !== bulanIni) continue;
    const rawTotal = Number(o.total);
    const qty = Number(o.qty) || 1;
    let unitHarga = 0;
    const mid = String(o.menu_id || '').trim();
    const mn = String(o.menu || '').trim();
    if (mid && menuHargaById.has(mid)) unitHarga = menuHargaById.get(mid);
    else if (mn && menuHargaByNama.has(mn)) unitHarga = menuHargaByNama.get(mn);
    const total = rawTotal > 0 ? rawTotal : unitHarga * qty;
    omzetBulan += total;
    orderBulan += 1;
    if (tgl === todayYmd) {
      omzetHari += total;
      orderHari += 1;
    }
  }

  let arsipBulanIni = 0;
  let arsipOrderBulanIni = 0;
  if (rekapRow && rekapRow.value) {
    try {
      const rekapParsed = JSON.parse(String(rekapRow.value));
      const curRekap = rekapParsed && typeof rekapParsed === 'object' ? rekapParsed[bulanIni] : null;
      if (curRekap && typeof curRekap === 'object') {
        arsipBulanIni = Number(curRekap.omset) || 0;
        arsipOrderBulanIni = Number(curRekap.order) || 0;
        omzetBulan += arsipBulanIni;
        orderBulan += arsipOrderBulanIni;
      }
    } catch (_) {}
  }

  const sanitized = sanitizeLicense(licRow);
  const exp = String(sanitized.sampai_tanggal || '').trim();
  const aktifSekarang = Boolean(sanitized.aktif) && (!exp || exp >= todayYmd);

  return {
    kode_warung: cleanKode,
    nama_warung: String(sanitized.nama_warung || cleanKode),
    status: String(sanitized.status || ''),
    aktif: Boolean(sanitized.aktif),
    aktif_sekarang: aktifSekarang,
    sampai_tanggal: exp,
    zona_waktu: tzMu.tz,
    tz_fallback: tzMu.tzFallback,
    tz_fallback_reason: tzMu.tzFallbackReason,
    mata_uang: tzMu.currency,
    simbol: tzMu.simbol,
    sen: tzMu.sen,
    currency_fallback: tzMu.currencyFallback,
    tanggal_lokal: todayYmd,
    bulan_lokal: bulanIni,
    omzet_hari_ini: roundUang(omzetHari),
    order_hari_ini: orderHari,
    omzet_bulan_ini: roundUang(omzetBulan),
    order_bulan_ini: orderBulan,
    arsip_bulan_ini: roundUang(arsipBulanIni),
  };
}

async function computeShopsOmzetSummaryBatch(env, licRows, nowDate) {
  if (!Array.isArray(licRows) || !licRows.length) return [];
  const kodes = Array.from(new Set(licRows.map((r) => String((r && r.kode_warung) || '').trim().toUpperCase()).filter(Boolean)));
  if (!kodes.length) return [];

  // 1. Batch settings (tz_, mata_uang_, rekap_bulanan_) for all shops
  const settingMap = new Map();
  const settingKeys = [];
  for (const k of kodes) {
    settingKeys.push('tz_' + k, 'mata_uang_' + k, 'rekap_bulanan_' + k);
  }
  for (let i = 0; i < settingKeys.length; i += 90) {
    const chunk = settingKeys.slice(i, i + 90);
    const ph = chunk.map(() => '?').join(', ');
    const sRows = await d1All(env, 'settings', `SELECT "key", value FROM settings WHERE "key" IN (${ph})`, chunk).catch(() => []);
    for (const s of sRows) {
      if (s && s.key) settingMap.set(String(s.key), s);
    }
  }

  // Resolve timezone, currency & monthly window per shop
  const shopMeta = new Map();
  let minStartIso = '';
  let maxEndIso = '';
  for (const k of kodes) {
    const tzMu = buildTzAndCurrencyResult(settingMap.get('tz_' + k) || null, settingMap.get('mata_uang_' + k) || null);
    const todayYmd = formatYmdInTz(nowDate, tzMu.tz);
    const bulanIni = todayYmd.slice(0, 7);
    const monthStartYmd = bulanIni + '-01';
    const nextMonthStartYmd = getNextMonthStartYmd(bulanIni);
    const queryStartIso = new Date(Date.parse(localWallTimeToUtcIso(monthStartYmd, 0, 0, 0, 0, tzMu.tz)) - 14 * 3600000).toISOString();
    const queryEndIso = new Date(Date.parse(localWallTimeToUtcIso(nextMonthStartYmd, 0, 0, 0, 0, tzMu.tz)) + 14 * 3600000).toISOString();
    if (!minStartIso || queryStartIso < minStartIso) minStartIso = queryStartIso;
    if (!maxEndIso || queryEndIso > maxEndIso) maxEndIso = queryEndIso;
    shopMeta.set(k, { tzMu, todayYmd, bulanIni, queryStartIso, queryEndIso });
  }

  // 2 & 3. Batch menus & completed orders across all shops in one widest time range
  const menusByKedai = new Map();
  const ordersByKedai = new Map();
  for (let i = 0; i < kodes.length; i += 85) {
    const chunk = kodes.slice(i, i + 85);
    const ph = chunk.map(() => '?').join(', ');
    const [mRows, oRows] = await Promise.all([
      d1All(env, 'menus', `SELECT kedai, id, nama, harga FROM menus WHERE kedai IN (${ph})`, chunk),
      d1All(
        env,
        'orders',
        `SELECT kedai, status, created_at, total, qty, menu_id, menu FROM orders WHERE kedai IN (${ph}) AND status = ? AND created_at >= ? AND created_at < ?`,
        [...chunk, 'selesai', minStartIso, maxEndIso]
      ),
    ]);
    for (const m of mRows) {
      const mk = String((m && m.kedai) || '').trim().toUpperCase();
      if (!mk) continue;
      if (!menusByKedai.has(mk)) menusByKedai.set(mk, []);
      menusByKedai.get(mk).push(m);
    }
    for (const o of oRows) {
      const ok = String((o && o.kedai) || '').trim().toUpperCase();
      if (!ok) continue;
      if (!ordersByKedai.has(ok)) ordersByKedai.set(ok, []);
      ordersByKedai.get(ok).push(o);
    }
  }

  return licRows.map((licRow) => {
    const cleanKode = String((licRow && licRow.kode_warung) || '').trim().toUpperCase();
    const meta = shopMeta.get(cleanKode);
    const { tzMu, todayYmd, bulanIni, queryStartIso, queryEndIso } = meta;
    const menus = menusByKedai.get(cleanKode) || [];
    const orders = ordersByKedai.get(cleanKode) || [];
    const rekapRow = settingMap.get('rekap_bulanan_' + cleanKode) || null;

    const menuHargaById = new Map();
    const menuHargaByNama = new Map();
    for (const m of menus) {
      const h = Number(m && m.harga) || 0;
      const mid = String((m && (m.id || m.$id)) || '').trim();
      const mn = String((m && m.nama) || '').trim();
      if (mid && !menuHargaById.has(mid)) menuHargaById.set(mid, h);
      if (mn && !menuHargaByNama.has(mn)) menuHargaByNama.set(mn, h);
    }

    let omzetHari = 0;
    let orderHari = 0;
    let omzetBulan = 0;
    let orderBulan = 0;
    for (const o of orders) {
      if (!o || String(o.status || '') !== 'selesai') continue;
      const ts = o.created_at || o.created;
      if (!ts || ts < queryStartIso || ts >= queryEndIso) continue;
      const tgl = formatYmdInTz(ts, tzMu.tz);
      if (tgl.slice(0, 7) !== bulanIni) continue;
      const rawTotal = Number(o.total);
      const qty = Number(o.qty) || 1;
      let unitHarga = 0;
      const mid = String(o.menu_id || '').trim();
      const mn = String(o.menu || '').trim();
      if (mid && menuHargaById.has(mid)) unitHarga = menuHargaById.get(mid);
      else if (mn && menuHargaByNama.has(mn)) unitHarga = menuHargaByNama.get(mn);
      const total = rawTotal > 0 ? rawTotal : unitHarga * qty;
      omzetBulan += total;
      orderBulan += 1;
      if (tgl === todayYmd) {
        omzetHari += total;
        orderHari += 1;
      }
    }

    let arsipBulanIni = 0;
    let arsipOrderBulanIni = 0;
    if (rekapRow && rekapRow.value) {
      try {
        const rekapParsed = JSON.parse(String(rekapRow.value));
        const curRekap = rekapParsed && typeof rekapParsed === 'object' ? rekapParsed[bulanIni] : null;
        if (curRekap && typeof curRekap === 'object') {
          arsipBulanIni = Number(curRekap.omset) || 0;
          arsipOrderBulanIni = Number(curRekap.order) || 0;
          omzetBulan += arsipBulanIni;
          orderBulan += arsipOrderBulanIni;
        }
      } catch (_) {}
    }

    const sanitized = sanitizeLicense(licRow);
    const exp = String(sanitized.sampai_tanggal || '').trim();
    const aktifSekarang = Boolean(sanitized.aktif) && (!exp || exp >= todayYmd);

    return {
      kode_warung: cleanKode,
      nama_warung: String(sanitized.nama_warung || cleanKode),
      status: String(sanitized.status || ''),
      aktif: Boolean(sanitized.aktif),
      aktif_sekarang: aktifSekarang,
      sampai_tanggal: exp,
      zona_waktu: tzMu.tz,
      tz_fallback: tzMu.tzFallback,
      tz_fallback_reason: tzMu.tzFallbackReason,
      mata_uang: tzMu.currency,
      simbol: tzMu.simbol,
      sen: tzMu.sen,
      currency_fallback: tzMu.currencyFallback,
      tanggal_lokal: todayYmd,
      bulan_lokal: bulanIni,
      omzet_hari_ini: roundUang(omzetHari),
      order_hari_ini: orderHari,
      omzet_bulan_ini: roundUang(omzetBulan),
      order_bulan_ini: orderBulan,
      arsip_bulan_ini: roundUang(arsipBulanIni),
    };
  });
}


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

  // Fallback jika mock bucket sangat sederhana tanpa createMultipartUpload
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
    retentionDays: 7,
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
    retentionDays: 7,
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
      retentionDays: 7,
      error: null,
    };
    return lastBackupState;
  } catch (err) {
    return await failBackup(err?.message || 'Backup gagal');
  }
}

// ---------- router ----------
async function handleWorkerFetch(request, env, ctx, corsInfo) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    const SENSITIVE = new Set(['/server.js', '/worker.js', '/worker.mjs', '/worker.appwrite.mjs', '/schema.sql', '/fix-d1.sql', '/migration-sync-d1.sql', '/wrangler.toml', '/package.json', '/package-lock.json', '/bun.lock', '/bun.lockb', '/metadata.json', '/.env', '/.env.example', '/RESTORE.md']);
    if (SENSITIVE.has(path) || path.endsWith('.sql') || path.startsWith('/tests/') || path.startsWith('/.github/') || path.startsWith('/private_backups/') || path.startsWith('/docs/') || path.startsWith('/scripts/') || path.startsWith('/worker/')) {
      return new Response('Not found', { status: 404 });
    }
    if (path.startsWith('/__internal/') || path.includes('/__internal/')) {
      return json({ ok: false, error: 'Forbidden' }, 403);
    }
    if (!path.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Assets belum di-bind', { status: 500 });
    }

    // CORS preflight & strict origin check
    if (method === 'OPTIONS') {
      if (corsInfo.hasOrigin && !corsInfo.allowed) {
        return new Response(null, { status: 403, headers: { 'Vary': 'Origin' } });
      }
      const preHeaders = {
        'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
        'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
        'Vary': 'Origin',
      };
      if (corsInfo.hasOrigin && corsInfo.allowed) {
        preHeaders['Access-Control-Allow-Origin'] = corsInfo.origin;
      }
      return new Response(null, { status: 204, headers: preHeaders });
    }
    if (corsInfo.hasOrigin && !corsInfo.allowed) {
      return json({ ok: false, error: 'Origin tidak diizinkan.' }, 403);
    }

    let reqForErrLog = null;
    try {
      const ctLog = String(request.headers.get('content-type') || '').toLowerCase();
      const clLog = Number(request.headers.get('content-length') || 0);
      if (method !== 'GET' && method !== 'HEAD' && ctLog.includes('application/json') && (!clLog || clLog <= 16384)) {
        reqForErrLog = request.clone();
      }
    } catch (_) {}

    // SUBSCRIBE TICKET (one-time short-lived WebSocket ticket)
    if (path === '/api/subscribe-ticket' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const auth = await verifyShopSession(request, env, bodyKode, ALL_SHOP_ROLES);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      const ticketBytes = new Uint8Array(32);
      crypto.getRandomValues(ticketBytes);
      const ticket = Array.from(ticketBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
      const ticketTtlSec = 60;
      const nowMs = Date.now();
      const ticketRec = {
        kode: auth.kode,
        peran: auth.role,
        nama: String((auth.session && auth.session.nama) || ''),
        sessionKey: 'shop_sess:' + auth.token,
        expiresAt: nowMs + ticketTtlSec * 1000,
      };
      await env.ADMIN_KV.put('sub_ticket:' + ticket, JSON.stringify(ticketRec), {
        expirationTtl: ticketTtlSec,
      });
      return json({ ok: true, ticket });
    }

    // REALTIME SUBSCRIBE (WebSocket Hibernation via KedaiRoom DO)
    if (path === '/api/subscribe' && method === 'GET') {
      if (!env.ADMIN_KV) {
        return json({ ok: false, error: 'ADMIN_KV belum di-bind di environment server.' }, 503);
      }
      if (url.searchParams.has('token')) {
        return json({ ok: false, error: 'Unauthorized: parameter token ditolak, gunakan ticket.' }, 401);
      }
      const cleanKode = String(url.searchParams.get('kode') || url.searchParams.get('kode_warung') || '').trim().toUpperCase();
      const ticket = String(url.searchParams.get('ticket') || '').trim();
      if (!ticket) {
        return json({ ok: false, error: 'Unauthorized: ticket subscribe diperlukan.' }, 401);
      }
      const ticketKey = 'sub_ticket:' + ticket;
      const ticketRec = await env.ADMIN_KV.get(ticketKey, 'json');
      if (!ticketRec || !ticketRec.expiresAt || ticketRec.expiresAt <= Date.now()) {
        if (ticketRec) await env.ADMIN_KV.delete(ticketKey);
        return json({ ok: false, error: 'Ticket subscribe tidak valid atau kedaluwarsa.' }, 401);
      }
      const ticketKode = String(ticketRec.kode || '').trim().toUpperCase();
      if (!ticketKode || (cleanKode && ticketKode !== cleanKode)) {
        return json({ ok: false, error: 'Akses ditolak: kode warung tidak sesuai ticket.' }, 403);
      }
      await env.ADMIN_KV.delete(ticketKey);
      const sessionKey = String(ticketRec.sessionKey || '').trim();
      const sess = sessionKey ? await env.ADMIN_KV.get(sessionKey, 'json') : null;
      if (!sess || !sess.expiresAt || sess.expiresAt <= Date.now()) {
        if (sess && sessionKey) await env.ADMIN_KV.delete(sessionKey);
        return json({ ok: false, error: 'Sesi login tidak valid atau sudah keluar. Silakan masuk ulang.' }, 401);
      }
      const sessKode = String(sess.kode_warung || '').trim().toUpperCase();
      const role = String(sess.peran || ticketRec.peran || '').trim().toLowerCase();
      if (!sessKode || sessKode !== ticketKode || !ALL_SHOP_ROLES.includes(role)) {
        return json({ ok: false, error: 'Akses ditolak: sesi warung tidak sesuai.' }, 403);
      }
      if (String(request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
        return json({ ok: false, error: 'Upgrade: websocket required' }, 426);
      }
      if (!env.KEDAI_ROOM) {
        return json({ ok: false, error: 'KEDAI_ROOM belum di-bind di environment server.' }, 503);
      }
      const roomId = env.KEDAI_ROOM.idFromName(sessKode);
      const stub = env.KEDAI_ROOM.get(roomId);
      const doHeaders = new Headers(request.headers);
      doHeaders.set('x-kedai-internal', '1');
      doHeaders.set('x-shop-kode', sessKode);
      doHeaders.set('x-shop-role', role);
      doHeaders.set('x-shop-nama', String(sess.nama || ticketRec.nama || ''));
      return stub.fetch(new Request('https://kedai-room.internal/__internal/subscribe', {
        method: 'GET',
        headers: doHeaders,
      }));
    }

    const needAdmin = (path.startsWith('/api/admin/') && path !== '/api/admin/session' && path !== '/api/admin/login');
    if (needAdmin) {
      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
    }

    try {
      // HEALTH
      if (path === '/api/health' && method === 'GET') {
        let adminSessionCount = 0;
        try {
          if (env.ADMIN_KV) adminSessionCount = (await env.ADMIN_KV.list({ prefix: 'sess:' })).keys.length;
        } catch (_) { adminSessionCount = 0; }
        let durableBackup = null;
        try {
          const st = await getDurableBackupStatus(env);
          durableBackup = st?.lastBackup || null;
        } catch (_) { durableBackup = null; }
        const bk = durableBackup || { ok: false, status: 'never', lastBackupAt: null, dailyKey: null, sizeBytes: 0, counts: {}, totalRows: 0, retentionDays: 7 };
        return json({
          ok: true, service: 'warungku', version: 'cloudflare-worker-d1',
          features: {
            adminAuth: Boolean(env.ADMIN_PASSWORD),
            d1Database: Boolean(env.DB),
            resendOtp: Boolean(isResendConfigured(env) && env.DB),
            paymentWebhook: Boolean(env.PAYMENT_WEBHOOK_SECRET && env.DB),
            scheduledBackup: Boolean(env.DB),
          },
          backup: {
            ok: Boolean(bk.ok),
            status: bk.status || 'never',
            lastBackupAt: bk.lastBackupAt || null,
            dailyKey: bk.dailyKey || null,
            sizeBytes: Number(bk.sizeBytes) || 0,
            counts: bk.counts || {},
            totalRows: Number(bk.totalRows) || 0,
            retentionDays: 7,
          },
          queue: { adminSessions: adminSessionCount, offlineQueueScope: 'client-localStorage' },
          timestamp: new Date().toISOString(),
        });
      }

      // OTP SEND / VERIFY (D1 otp_codes + Resend)
      if (path === '/api/otp/send' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const otpPeranSend = String(body?.peranTujuan || body?.peran || 'bos').trim().toLowerCase();
        if (otpPeranSend !== 'bos') {
          return json({ ok: false, error: 'OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.' }, 403);
        }
        const email = String(body?.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return json({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        const targetKodeOtp = String(body?.kode_warung || body?.kodePilih || body?.kode || '').trim().toUpperCase();
        if (targetKodeOtp) {
          const targetLic = await findLicenseByKode(env, targetKodeOtp);
          if (!targetLic) {
            return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + targetKodeOtp }, 404);
          }
          const targetOwner = String(targetLic.email_pembeli || '').trim().toLowerCase();
          if (!targetOwner || targetOwner !== email) {
            return json({ ok: false, error: 'Email ini tidak terdaftar sebagai pemilik kedai tersebut.' }, 403);
          }
        }
        if (!isResendConfigured(env)) return json({ ok: false, error: 'RESEND_API_KEY belum diset di environment server.' }, 503);
        const code = generateSixDigitOtp();
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const expiresAtIso = new Date(nowMs + OTP_TTL_MS).toISOString();
        const rid = makeRowIdSafe();

        await d1Run(env, 'DELETE FROM otp_codes WHERE LOWER(email) = ?', [email]);
        await d1Run(
          env,
          'INSERT INTO otp_codes (id, email, code, attempts, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [rid, email, code, 0, expiresAtIso, nowIso, nowIso]
        );

        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + String(env.RESEND_API_KEY).trim(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: getOtpFromEmail(env),
            to: [email],
            subject: 'Kode OTP KasirMudah: ' + code,
            html: '<p>Kode OTP KasirMudah Anda: <strong style="font-size:20px;letter-spacing:3px">' + code + '</strong></p><p>Kode berlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.</p><p style="color:#64748b;font-size:12px">KasirMudah - kasirmudah.app</p>',
            text: 'Kode OTP KasirMudah Anda: ' + code + ' (berlaku 5 menit). Jangan bagikan kode ini kepada siapa pun.\n\nKasirMudah - kasirmudah.app',
          }),
        });
        if (!resendRes.ok) {
          await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [rid]);
          const errBody = await resendRes.json().catch(() => ({}));
          return json({ ok: false, error: errBody?.message || 'Gagal mengirim email OTP via Resend.' }, 502);
        }
        return json({ ok: true, email, expiresInSec: Math.floor(OTP_TTL_MS / 1000) });
      }

      if (path === '/api/otp/verify' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        if (!env.ADMIN_KV) return json({ ok: false, error: 'ADMIN_KV belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const otpPeranVerify = String(body?.peranTujuan || body?.peran || 'bos').trim().toLowerCase();
        if (otpPeranVerify !== 'bos') {
          return json({ ok: false, error: 'OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.' }, 403);
        }
        const email = String(body?.email || '').trim().toLowerCase();
        const otp = String(body?.otp || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return json({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        if (!/^\d{6}$/.test(otp)) {
          return json({ ok: false, error: 'Kode OTP wajib 6 angka.' }, 400);
        }

        const row = await d1First(env, 'otp_codes', 'SELECT * FROM otp_codes WHERE LOWER(email) = ? LIMIT 1', [email]);
        if (!row) {
          return json({ ok: false, error: 'Kode OTP tidak ditemukan. Silakan kirim OTP baru.' }, 401);
        }
        const nowMs = Date.now();
        const expiresMs = Date.parse(String(row.expires_at || ''));
        if (!Number.isFinite(expiresMs) || nowMs > expiresMs) {
          await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
          return json({ ok: false, expired: true, error: 'Kode OTP kedaluwarsa (lebih dari 5 menit). Silakan kirim ulang.' }, 401);
        }
        const curAttempts = Number(row.attempts) || 0;
        if (curAttempts >= OTP_MAX_ATTEMPTS) {
          await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
          return json({ ok: false, maxAttempts: true, error: 'Batas percobaan OTP (5 kali) tercapai. Silakan kirim OTP baru.' }, 429);
        }
        if (!(await safeEqual(otp, String(row.code || '').trim()))) {
          const nextAttempts = curAttempts + 1;
          if (nextAttempts >= OTP_MAX_ATTEMPTS) {
            await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
            return json({ ok: false, maxAttempts: true, attempts: nextAttempts, error: 'Kode OTP salah (5/5). Silakan kirim OTP baru.' }, 429);
          }
          await d1Run(env, 'UPDATE otp_codes SET attempts = ?, updated_at = ? WHERE id = ?', [nextAttempts, new Date(nowMs).toISOString(), row.id]);
          return json({ ok: false, attempts: nextAttempts, remainingAttempts: OTP_MAX_ATTEMPTS - nextAttempts, error: 'Kode OTP salah! Sisa percobaan: ' + (OTP_MAX_ATTEMPTS - nextAttempts) }, 401);
        }

        await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
        const tokBytes = new Uint8Array(32);
        crypto.getRandomValues(tokBytes);
        const otpToken = Array.from(tokBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.ADMIN_KV.put(
          'otp_verified:' + otpToken,
          JSON.stringify({ email, verifiedAt: nowMs, expiresAt: nowMs + OTP_SESSION_TTL_MS }),
          { expirationTtl: Math.floor(OTP_SESSION_TTL_MS / 1000) }
        );
        return json({ ok: true, email, otpToken });
      }

      // ADMIN LOGIN / SESSION / LIST
      if ((path === '/api/admin/session' || path === '/api/admin/login') && method === 'POST') {
        return await handleAdminLogin(request, env);
      }
      if (path === '/api/admin/session' && method === 'GET') {
        const auth = await verifyAdminRequest(request, env);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        return json({ ok: true });
      }
      if (path === '/api/admin/logout' && method === 'POST') {
        const authHeader = request.headers.get('authorization') || '';
        const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
        const headerToken = (request.headers.get('x-admin-token') || '').trim();
        const cookies = parseCookies(request.headers.get('cookie'));
        const tok = bearer || headerToken || cookies.km_admin_session;
        if (tok && env.ADMIN_KV) await env.ADMIN_KV.delete('sess:' + tok);
        return json({ ok: true }, 200, { 'Set-Cookie': 'km_admin_session=; Path=/; HttpOnly; Max-Age=0; SameSite=None; Partitioned' });
      }
      if (path === '/api/admin/requests/list' && method === 'GET') {
        const type = String(url.searchParams.get('type') || 'perpanjang').trim().toLowerCase();
        const statusParam = String(url.searchParams.get('status') || '').trim();
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const table = type === 'addon' ? 'addon_requests' : 'perpanjang_requests';
        const allRows = await d1All(env, table, 'SELECT * FROM ' + table + ' ORDER BY created_at DESC LIMIT 100');
        const [metaRows, licenseRows, pengaturanRows, tzRows] = await Promise.all([
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_' + type + '_%']),
          d1All(env, 'licenses', 'SELECT * FROM licenses'),
          d1All(env, 'pengaturan', 'SELECT * FROM pengaturan'),
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['tz_%']),
        ]);
        const metaById = {};
        const prefix = 'pay_meta_' + type + '_';
        for (const mr of metaRows) {
          const k = String(mr.key || '');
          if (!k.startsWith(prefix)) continue;
          try { metaById[k.slice(prefix.length)] = JSON.parse(String(mr.value || '{}')); } catch (_) {}
        }
        const noWaByKode = {};
        const pgNamaByKode = {};
        for (const pg of pengaturanRows) {
          const k = String(pg.kedai || '').trim().toUpperCase();
          if (!k) continue;
          noWaByKode[k] = String(pg.no_wa || '');
          pgNamaByKode[k] = String(pg.nama_warung || '');
        }
        const tzByKode = {};
        for (const tr of tzRows) {
          const k = String(tr.key || '');
          if (!k.startsWith('tz_')) continue;
          try {
            const parsed = JSON.parse(String(tr.value || '{}'));
            if (parsed && parsed.tz) tzByKode[k.slice(3).trim().toUpperCase()] = normalizeTimezone(parsed.tz);
          } catch (_) {}
        }
        const namaByKode = {};
        const expiringKodes = new Set();
        for (const l of licenseRows) {
          const k = String(l.kode_warung || '').trim().toUpperCase();
          if (!k) continue;
          namaByKode[k] = String(l.nama_warung || pgNamaByKode[k] || '');
          const todayShop = formatYmdInTz(new Date(), tzByKode[k] || 'Asia/Jakarta');
          const diff = computeDaysDiffYmd(l.sampai_tanggal, todayShop);
          if (Boolean(l.aktif) && diff !== null && diff >= 0 && diff <= 7) expiringKodes.add(k);
        }
        let enriched = allRows.map((r) => {
          const id = r.id || r.$id;
          const kode = String(r.kode_warung || '').trim().toUpperCase();
          const row = enrichPaymentRow(r, type, metaById[id], namaByKode[kode] || '');
          row.no_wa = noWaByKode[kode] || '';
          return row;
        });
        if (q) {
          enriched = enriched.filter((r) => {
            const hay = [r.nama_warung, r.kode_warung, r.nomor_pesanan, r.no_wa, r.email_pembeli].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        if (statusParam && statusParam.toLowerCase() !== 'all' && statusParam.toLowerCase() !== 'semua') {
          const sp = statusParam.toLowerCase();
          if (sp === 'menunggu') {
            enriched = enriched.filter((r) => r.status === PAYMENT_STATUS.WAITING_VERIFICATION || r.status === PAYMENT_STATUS.WAITING_PAYMENT);
          } else if (sp === 'mau habis') {
            enriched = enriched.filter((r) => expiringKodes.has(String(r.kode_warung || '').trim().toUpperCase()));
          } else if (sp === 'lulus_otomatis') {
            enriched = enriched.filter((r) => r.ai_status === 'lulus_otomatis');
          } else if (sp === 'perlu_keputusan_admin') {
            enriched = enriched.filter((r) => r.status === PAYMENT_STATUS.WAITING_VERIFICATION && r.ai_status !== 'lulus_otomatis');
          } else {
            const target = normalizePaymentStatus(statusParam);
            enriched = enriched.filter((r) => r.status === target);
          }
        }
        return json({ ok: true, rows: enriched.slice(0, 50) });
      }
      if (path === '/api/admin/payment/logs' && method === 'GET') {
        const filterKode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        const [bayarLogs, adminLogs, licenseRows, pengaturanRows] = await Promise.all([
          d1All(env, 'logs', 'SELECT * FROM logs WHERE aksi LIKE ? ORDER BY created_at DESC LIMIT 150', ['BAYAR_%']),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE aksi LIKE ? ORDER BY created_at DESC LIMIT 150', ['ADMIN_%']),
          d1All(env, 'licenses', 'SELECT * FROM licenses'),
          d1All(env, 'pengaturan', 'SELECT * FROM pengaturan'),
        ]);
        const namaByKode = {};
        for (const pg of pengaturanRows) {
          const k = String(pg.kedai || '').trim().toUpperCase();
          if (k && pg.nama_warung) namaByKode[k] = String(pg.nama_warung);
        }
        for (const l of licenseRows) {
          const k = String(l.kode_warung || '').trim().toUpperCase();
          if (k && l.nama_warung) namaByKode[k] = String(l.nama_warung);
        }
        const merged = [...bayarLogs, ...adminLogs].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        let rows = merged.map((l) => {
          let parsed = {};
          try { parsed = l.detail ? JSON.parse(String(l.detail)) : {}; } catch (_) {}
          const kode = String(l.kedai || '').trim().toUpperCase();
          return {
            ...l,
            kode_warung: kode,
            nama_warung: namaByKode[kode] || '',
            admin: parsed.admin || l.oleh || '-',
            alasan: parsed.alasan || '',
            waktu: parsed.waktu || l.created_at || '',
            detail_obj: parsed,
          };
        });
        if (filterKode) {
          rows = rows.filter((r) => r.kode_warung === filterKode);
        }
        return json({ ok: true, immutable: true, rows: rows.slice(0, 200) });
      }
      if (path === '/api/admin/overview' && method === 'GET') {
        const bulanParam = String(url.searchParams.get('bulan') || '').trim();
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const statusParam = String(url.searchParams.get('status') || '').trim();
        const state = await loadAdminDashboardState(env, bulanParam);
        let stores = state.stores;
        if (q) {
          stores = stores.filter((s) => {
            const hay = [
              s.nama_warung,
              s.kode_warung,
              s.no_wa,
              s.email_pembeli,
              ...(s.order_numbers || []),
            ].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        if (statusParam && statusParam.toLowerCase() !== 'all' && statusParam.toLowerCase() !== 'semua') {
          const low = statusParam.toLowerCase();
          if (low === 'aktif') {
            stores = stores.filter((s) => s.aktif_efektif);
          } else if (low === 'mau habis') {
            stores = stores.filter((s) => Boolean(s.reminder_level));
          } else if (low === 'menunggu verifikasi') {
            stores = stores.filter((s) => s.has_pending_verification);
          } else if (low === 'ditolak') {
            stores = stores.filter((s) => s.has_rejected);
          } else if (low === 'diblokir') {
            stores = stores.filter((s) => !s.aktif);
          }
        }
        return json({
          ok: true,
          bulanIni: state.bulanIni,
          summary: state.summary,
          reminders: state.reminders,
          stores,
        });
      }
      if (path === '/api/admin/store/detail' && method === 'GET') {
        const kode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        if (!kode) return json({ ok: false, error: 'Parameter kode wajib diisi.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const state = await loadAdminDashboardState(env);
        const store = state.stores.find((s) => s.kode_warung === kode) || null;
        const payments = state.paymentsByKode[kode] || [];
        const riwayatBayaran = payments.map((p) => {
          const copy = { ...p };
          delete copy.bukti_bayar;
          return copy;
        });
        const riwayatPerpanjang = riwayatBayaran.filter((p) => p.type === 'perpanjang');
        const [bayarLogs, adminLogs] = await Promise.all([
          d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 60', [kode, 'BAYAR_%']),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 60', [kode, 'ADMIN_%']),
        ]);
        const logs = [...bayarLogs, ...adminLogs]
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
          .map((l) => {
            let parsed = {};
            try { parsed = l.detail ? JSON.parse(String(l.detail)) : {}; } catch (_) {}
            return {
              ...l,
              admin: parsed.admin || l.oleh || '-',
              alasan: parsed.alasan || '',
              waktu: parsed.waktu || l.created_at || '',
              detail_obj: parsed,
            };
          });
        return json({
          ok: true,
          store,
          license: sanitizeLicense(lis),
          addons: store ? store.addons_detail : computeActiveAddons(lis, state.addonSetByKode[kode] || {}),
          riwayat_bayaran: riwayatBayaran,
          riwayat_perpanjang: riwayatPerpanjang,
          logs,
        });
      }
      if (path === '/api/admin/store/action' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || '').trim().toUpperCase();
        const aksi = String(body?.aksi || '').trim().toLowerCase();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        if (!kode) return json({ ok: false, error: 'Kode toko wajib diisi.' }, 400);
        if (!aksi) return json({ ok: false, error: 'Jenis aksi wajib dipilih.' }, 400);
        if (!alasan) return json({ ok: false, error: 'Alasan wajib diisi untuk semua aksi admin.' }, 400);

        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const lisId = lis.id || lis.$id;
        const tz = await getShopTimezone(env, kode);
        const todayStr = formatYmdInTz(new Date(), tz);
        const now = new Date().toISOString();
        const currentExp = String(lis.sampai_tanggal || '').trim();
        let dariVal = '';
        let keVal = '';
        let ringkasan = '';
        const patch = {};

        if (aksi === 'tambah_durasi') {
          const hari = parseInt(body?.hari, 10) || 0;
          if (!hari || hari <= 0 || hari > 3650) {
            return json({ ok: false, error: 'Jumlah hari tambah durasi harus antara 1 sampai 3650 hari.' }, 400);
          }
          const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
          const nextExp = addDaysYmd(baseYmd, hari);
          patch.sampai_tanggal = nextExp;
          patch.aktif = 1;
          dariVal = currentExp || todayStr;
          keVal = nextExp;
          ringkasan = 'Tambah Durasi +' + hari + ' hari';
        } else if (aksi === 'potong_durasi') {
          const hari = parseInt(body?.hari, 10) || 0;
          if (!hari || hari <= 0 || hari > 3650) {
            return json({ ok: false, error: 'Jumlah hari potong durasi harus antara 1 sampai 3650 hari.' }, 400);
          }
          const baseYmd = /^\d{4}-\d{2}-\d{2}$/.test(currentExp) ? currentExp : todayStr;
          const nextExp = addDaysYmd(baseYmd, -hari);
          patch.sampai_tanggal = nextExp;
          dariVal = baseYmd;
          keVal = nextExp;
          ringkasan = 'Potong Durasi -' + hari + ' hari';
        } else if (aksi === 'blokir') {
          patch.aktif = 0;
          dariVal = lis.aktif ? 'Aktif' : 'Diblokir';
          keVal = 'Diblokir';
          ringkasan = 'Blokir Sementara';
        } else if (aksi === 'buka_blokir') {
          patch.aktif = 1;
          dariVal = lis.aktif ? 'Aktif' : 'Diblokir';
          keVal = 'Aktif';
          ringkasan = 'Buka Blokir';
        } else if (aksi === 'tambah_addon' || aksi === 'hapus_addon') {
          const jenis = String(body?.jenis_addon || '').trim().toLowerCase();
          const quotaMap = {
            pelayan: { col: 'max_pelayan', defaultQty: 1, label: 'Pelayan' },
            kasir: { col: 'max_kasir', defaultQty: 1, label: 'Kasir' },
            dapur: { col: 'max_dapur', defaultQty: 1, label: 'Dapur' },
            meja: { col: 'max_meja', defaultQty: 15, label: 'Meja' },
            menu: { col: 'max_menu', defaultQty: 100, label: 'Menu' },
          };
          const featureCols = ['katalog', 'laporan', 'backup', 'offline', 'grow'];
          if (!quotaMap[jenis] && !featureCols.includes(jenis)) {
            return json({ ok: false, error: 'Jenis add-on tidak valid: ' + jenis }, 400);
          }
          const isAdd = aksi === 'tambah_addon';
          if (quotaMap[jenis]) {
            const qInfo = quotaMap[jenis];
            const qty = parseInt(body?.jumlah, 10) || qInfo.defaultQty;
            if (!qty || qty <= 0 || qty > 5000) {
              return json({ ok: false, error: 'Jumlah kuota add-on tidak valid.' }, 400);
            }
            const curVal = Number(lis[qInfo.col]) || 0;
            const nextVal = isAdd ? (curVal + qty) : Math.max(0, curVal - qty);
            patch[qInfo.col] = nextVal;
            if (jenis === 'dapur' && lis.max_staf_dapur !== undefined) {
              const curStafDapur = Number(lis.max_staf_dapur) || 0;
              patch.max_staf_dapur = isAdd ? (curStafDapur + qty) : Math.max(0, curStafDapur - qty);
            }
            dariVal = qInfo.label + ': ' + curVal;
            keVal = qInfo.label + ': ' + nextVal;
            ringkasan = (isAdd ? 'Tambah' : 'Kurangi') + ' Add-on ' + qInfo.label + ' (' + (isAdd ? '+' : '-') + qty + ')';
          } else if (jenis === 'katalog') {
            dariVal = lis.katalog ? 'Katalog Aktif' : 'Katalog Nonaktif';
            patch.katalog = isAdd ? 1 : 0;
            keVal = isAdd ? 'Katalog Aktif' : 'Katalog Nonaktif';
            ringkasan = (isAdd ? 'Aktifkan' : 'Nonaktifkan') + ' Add-on Katalog';
          } else {
            const addonKey = 'addons_' + kode;
            const existingSet = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKey]);
            let curObj = {};
            if (existingSet && existingSet.value) { try { curObj = JSON.parse(String(existingSet.value)) || {}; } catch (_) {} }
            dariVal = jenis + ': ' + (curObj[jenis] ? 'Aktif' : 'Nonaktif');
            curObj[jenis] = isAdd;
            const valStr = JSON.stringify(curObj);
            if (existingSet) {
              await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existingSet.id]);
            } else {
              await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), addonKey, valStr, now, now]);
            }
            keVal = jenis + ': ' + (isAdd ? 'Aktif' : 'Nonaktif');
            ringkasan = (isAdd ? 'Aktifkan' : 'Nonaktifkan') + ' Add-on ' + jenis.toUpperCase();
          }
        } else {
          return json({ ok: false, error: 'Aksi tidak dikenal: ' + aksi }, 400);
        }

        if (Object.keys(patch).length > 0) {
          const cols = Object.keys(patch);
          const sets = cols.map((c) => c + ' = ?');
          sets.push('updated_at = ?');
          const vals = [...cols.map((c) => patch[c]), now, lisId];
          await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);
        }

        const logAksi = 'ADMIN_' + aksi.toUpperCase();
        await writeAdminAuditLog(env, {
          kode_warung: kode,
          aksi: logAksi,
          admin: 'Admin',
          dari: dariVal,
          ke: keVal,
          alasan,
          ringkasan,
          waktu: now,
        });

        const updatedLis = await findLicenseByKode(env, kode);
        invalidateShopLicenseCache(env, kode);
        return json({
          ok: true,
          kode,
          aksi: logAksi,
          alasan,
          dari: dariVal,
          ke: keVal,
          ringkasan,
          license: sanitizeLicense(updatedLis),
        });
      }
      if (path === '/api/admin/reports/monthly' && method === 'GET') {
        const bulanParam = String(url.searchParams.get('bulan') || '').trim();
        const state = await loadAdminDashboardState(env, bulanParam);
        return json({
          ok: true,
          bulan: state.bulanIni,
          count: state.monthlyPayments.length,
          total_pemasukan: state.summary.pemasukanBulanIni,
          total_pemasukan_myr: state.summary.pemasukanBulanIniMYR, // PERBAIKAN IDR: total pemasukan bulanan MYR
          total_pemasukan_idr: state.summary.pemasukanBulanIniIDR, // PERBAIKAN IDR: total pemasukan bulanan IDR
          items: state.monthlyPayments,
        });
      }
      if (path === '/api/admin/licenses/list' && method === 'GET') {
        const kode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        const rawRows = kode
          ? await d1All(env, 'licenses', 'SELECT * FROM licenses WHERE kode_warung = ? LIMIT 50', [kode])
          : await d1All(env, 'licenses', 'SELECT * FROM licenses LIMIT 100');
        return json({ ok: true, rows: rawRows.map(sanitizeLicense) });
      }

      // BACKUP (admin only)
      if (path === '/api/admin/backup/status' && method === 'GET') {
        const statusData = await getDurableBackupStatus(env);
        return json({ ok: true, ...statusData });
      }
      if ((path === '/api/admin/backup/trigger' || path === '/api/admin/backup/run') && method === 'POST') {
        const result = await runBackup(env, { source: 'admin' });
        return json({
          ok: Boolean(result.ok),
          skipped: Boolean(result.skipped),
          status: result.status,
          lastBackupAt: result.lastBackupAt,
          filename: result.filename,
          dailyKey: result.dailyKey,
          manifestKey: result.manifestKey,
          weeklyKey: result.weeklyKey,
          monthlyKey: result.monthlyKey,
          sizeBytes: result.sizeBytes,
          gzBytes: result.gzBytes,
          rawBytes: result.rawBytes,
          sha256: result.sha256,
          counts: result.counts,
          totalRows: result.totalRows,
          durationMs: result.durationMs,
          retentionDays: result.retentionDays,
          alertSent: Boolean(result.alertSent),
          emailAlertSent: Boolean(result.emailAlertSent),
          telegramAlertSent: Boolean(result.telegramAlertSent),
          error: result.error || null,
        }, result.ok ? 200 : 502);
      }

      // MULTI WARUNG OMSET
      if (path === '/api/admin/multi-warung/omset' && method === 'GET') {
        const reqBulan = String(url.searchParams.get('bulan') || '').trim();
        const bulanIni = /^\d{4}-\d{2}$/.test(reqBulan) ? reqBulan : formatYmdInTz(new Date(), 'Asia/Jakarta').slice(0, 7);
        let y = parseInt(bulanIni.slice(0, 4), 10);
        let m = parseInt(bulanIni.slice(5, 7), 10) - 1;
        if (m <= 0) { m = 12; y -= 1; }
        const bulanLalu = String(y) + '-' + String(m).padStart(2, '0');
        const [licenses, settingRows] = await Promise.all([
          d1All(env, 'licenses', 'SELECT * FROM licenses'),
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['rekap_bulanan_%']),
        ]);
        const rekapByKode = {};
        for (const s of settingRows) {
          const k = String(s.key || '').trim();
          if (!k.startsWith('rekap_bulanan_')) continue;
          const kode = k.slice('rekap_bulanan_'.length).trim().toUpperCase();
          if (!kode) continue;
          try { const parsed = s.value ? JSON.parse(String(s.value)) : {}; if (parsed && typeof parsed === 'object') rekapByKode[kode] = parsed; } catch (_) {}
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
              if (/^\d{4}-\d{2}$/.test(ym) && r && typeof r === 'object') totalArsipOmset = Math.round((totalArsipOmset + (Number(r.omset) || 0)) * 100) / 100;
            }
          }
          const exp = String((licObj && licObj.sampai_tanggal) || '').trim();
          const aktifFlag = licObj ? Boolean(licObj.aktif) && (!exp || exp >= todayJkt) : false;
          warungs.push({ kode_warung: cleanKode, nama_warung: String((licObj && licObj.nama_warung) || ''), aktif: aktifFlag, sampai_tanggal: exp, omsetBulanIni, omsetBulanLalu, totalArsipOmset, orderBulanIni: Number(curData && curData.order) || 0, hasRekap: Boolean(rekap) });
        };
        for (const lic of licenses) pushWarung(lic.kode_warung, lic);
        for (const kode of Object.keys(rekapByKode)) { if (!seenKodes.has(kode)) pushWarung(kode, null); }
        warungs.sort((a, b) => (b.omsetBulanIni - a.omsetBulanIni) || a.kode_warung.localeCompare(b.kode_warung));
        const totalGabunganBulanIni = Math.round(warungs.reduce((a, w) => a + w.omsetBulanIni, 0) * 100) / 100;
        const totalGabunganBulanLalu = Math.round(warungs.reduce((a, w) => a + w.omsetBulanLalu, 0) * 100) / 100;
        const totalGabunganSemuaArsip = Math.round(warungs.reduce((a, w) => a + w.totalArsipOmset, 0) * 100) / 100;
        return json({ ok: true, readOnly: true, bulanIni, bulanLalu, totalGabunganBulanIni, totalGabunganBulanLalu, totalGabunganSemuaArsip, jumlahWarung: warungs.length, warungs });
      }

      // PERPANJANG APPROVE / TOLAK
      if (path === '/api/admin/perpanjang/approve' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const reqId = String(body?.reqId || '').trim();
        const kode = String(body?.kode || '').trim().toUpperCase();
        const hari = parseInt(body?.hari, 10) || 0;
        if (!reqId || !kode || !hari || hari <= 0 || hari > 3650) return json({ ok: false, error: 'reqId, kode, dan jumlah hari (> 0) wajib valid.' }, 400);
        const res = await approvePerpanjangOrder(env, {
          reqId,
          kode,
          hari,
          tier: body?.tier,
          periode: body?.periode,
          oleh: 'Admin',
        });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/perpanjang/tolak' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const reqId = String(body?.reqId || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        const res = await rejectPerpanjangOrder(env, { reqId, alasan, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }

      // ADDON APPROVE / TOLAK
      if (path === '/api/admin/addon/approve' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rowId = String(body?.rowId || '').trim();
        const res = await approveAddonOrder(env, { rowId, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/addon/tolak' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rowId = String(body?.rowId || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        const res = await rejectAddonOrder(env, { rowId, alasan, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }

      // TES BACA RESIT (ADMIN, READ-ONLY, TANPA SIMPAN / UBAH DATA)
      if (path === '/api/admin/resit/tes' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const imgCheck = validateProofImageDataUrl(body?.gambar);
        if (!imgCheck.ok) return json({ ok: false, alasan: imgCheck.error }, 400);
        const hasil = await bacaResit(env, imgCheck.value);
        return json(hasil, 200);
      }

      // LICENSE PATCH / CREATE / DELETE (ADMIN)
      if (path === '/api/admin/license/patch' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || '').trim().toUpperCase();
        const explicitId = String(body?.id || '').trim();
        const tambahHari = parseInt(body?.tambah_hari, 10) || 0;
        const rawData = (body && typeof body.data === 'object' && body.data) ? body.data : {};
        let lis = kode ? await findLicenseByKode(env, kode) : (explicitId ? await getD1RowById(env, 'licenses', explicitId) : null);
        if (!lis && !explicitId) return json({ ok: false, error: kode ? ('Lisensi tidak ketemu: ' + kode) : 'kode atau id wajib diisi' }, kode ? 404 : 400);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu' }, 404);
        const lisId = lis.id || lis.$id;
        const cleanData = {};
        const numFields = ['max_dapur', 'max_pelayan', 'max_kasir', 'max_meja', 'max_staf_dapur', 'max_menu', 'katalog'];
        if (typeof rawData.aktif === 'boolean') cleanData.aktif = rawData.aktif;
        if (typeof rawData.sampai_tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawData.sampai_tanggal.trim())) cleanData.sampai_tanggal = rawData.sampai_tanggal.trim();
        if (typeof rawData.nama_warung === 'string' && rawData.nama_warung.trim()) cleanData.nama_warung = rawData.nama_warung.trim().slice(0, 80);
        if (typeof rawData.tier === 'string' && rawData.tier.trim()) {
          cleanData.tier = normalizeTier(rawData.tier, kode || (lis && lis.kode_warung) || '');
          const tq = getQuotaForTier(cleanData.tier, kode || (lis && lis.kode_warung) || '');
          cleanData.max_kasir = tq.max_kasir;
          cleanData.max_pelayan = tq.max_pelayan;
          cleanData.max_dapur = tq.max_dapur;
          cleanData.max_staf_dapur = tq.max_staf_dapur;
          cleanData.max_meja = tq.max_meja;
          cleanData.max_menu = tq.max_menu;
          if (tq.katalog !== undefined) cleanData.katalog = tq.katalog;
        }
        if (typeof rawData.periode === 'string' && rawData.periode.trim()) {
          cleanData.periode = normalizePeriode(rawData.periode);
        }
        for (const f of numFields) {
          if (rawData[f] !== undefined && Number.isFinite(Number(rawData[f])) && Number(rawData[f]) >= 0) cleanData[f] = Math.floor(Number(rawData[f]));
        }
        if (tambahHari > 0 && tambahHari <= 3650) {
          const targetKode = kode || (lis && lis.kode_warung) || '';
          const tz = await getShopTimezone(env, targetKode);
          const todayStr = formatYmdInTz(new Date(), tz);
          const currentExp = String((lis && lis.sampai_tanggal) || '').trim();
          const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
          cleanData.sampai_tanggal = addDaysYmd(baseYmd, tambahHari);
          cleanData.aktif = true;
        }
        if (!Object.keys(cleanData).length) return json({ ok: false, error: 'Tidak ada field valid untuk diupdate.' }, 400);
        const now = new Date().toISOString();
        const cols = Object.keys(cleanData);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = cols.map(c => c === 'aktif' ? (cleanData[c] ? 1 : 0) : cleanData[c]);
        vals.push(now, lisId);
        await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);
        invalidateShopLicenseCache(env, kode || (lis && lis.kode_warung) || '');
        return json({ ok: true, data: cleanData });
      }
      if (path === '/api/admin/license/create' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || '').trim().toUpperCase();
        const tgl = String(body?.sampai_tanggal || '').trim();
        const aktif = body?.aktif === undefined ? true : Boolean(body.aktif);
        if (!kode || !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) return json({ ok: false, error: 'kode_warung dan sampai_tanggal (YYYY-MM-DD) wajib valid.' }, 400);
        let tier = normalizeTier(body?.tier || 'RM 29', kode);
        if (tier === 'TRIAL') tier = 'RM 29';
        const periode = normalizePeriode(body?.periode || 'bulanan');
        const q = getQuotaForTier(tier, kode);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        const emailPembeli = String(body?.email_pembeli || '').trim().toLowerCase();
        const namaWarung = String(body?.nama_warung || '').trim().slice(0, 80);
        const katalogVal = q.katalog !== undefined ? q.katalog : 0;
        try {
          await d1Run(
            env,
            'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, kode, namaWarung, emailPembeli, '', aktif ? 1 : 0, tgl, tier, periode, '', q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur, q.max_meja, q.max_menu, katalogVal, 'aktif', '', now, now]
          );
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: false, error: 'Kode warung sudah ada: ' + kode }, 409);
          throw err;
        }
        invalidateShopLicenseCache(env, kode);
        const created = await getD1RowById(env, 'licenses', rid);
        return json({ ok: true, row: sanitizeLicense(created) });
      }
      if (path === '/api/admin/license/delete' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const explicitId = String(body?.id || '').trim();
        const kode = String(body?.kode || '').trim().toUpperCase();
        let targetId = explicitId;
        let delKode = kode;
        if (!targetId && kode) {
          const lis = await findLicenseByKode(env, kode);
          if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
          targetId = lis.id || lis.$id;
        } else if (targetId && !delKode) {
          const lis = await getD1RowById(env, 'licenses', targetId);
          if (lis && lis.kode_warung) delKode = String(lis.kode_warung).trim().toUpperCase();
        }
        if (!targetId) return json({ ok: false, error: 'id atau kode wajib diisi' }, 400);
        await d1Run(env, 'DELETE FROM licenses WHERE id = ?', [targetId]);
        if (delKode) invalidateShopLicenseCache(env, delKode);
        return json({ ok: true });
      }

      // ---------- PUBLIC / SHOP PROXY ENDPOINTS (D1) ----------

      // LICENSE CHECK (Memory Lapis 3 cache hanya untuk metadata tampil kode, TTL 45 detik; otorisasi transaksi tetap baca D1 langsung)
      if (path === '/api/license/check' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.', waktu_server: new Date().toISOString() }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const email = String(body?.email || body?.email_pembeli || '').trim().toLowerCase();
        if (!kode && !email) return json({ ok: false, error: 'kode_warung atau email wajib diisi', waktu_server: new Date().toISOString() }, 400);
        if (kode) {
          const bucket = getMemCacheBucket(env);
          const now = Date.now();
          if (bucket && bucket.lic.has(kode)) {
            const cached = bucket.lic.get(kode);
            if (cached && cached.expiresAt > now) {
              return json({ ok: true, lisensi: cached.value, cacheHit: true, waktu_server: new Date().toISOString() });
            }
            bucket.lic.delete(kode);
          }
          const lis = await findLicenseByKode(env, kode);
          let sanitized = sanitizeLicense(lis);
          if (sanitized) {
            let addonSetObj = {};
            try {
              const addonRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['addons_' + kode]);
              if (addonRow && addonRow.value) addonSetObj = JSON.parse(String(addonRow.value)) || {};
            } catch (_) {}
            const addonsInfo = computeActiveAddons(lis, addonSetObj);
            sanitized = {
              ...sanitized,
              katalog_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.katalog),
              grow_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.grow),
            };
          }
          if (bucket && sanitized) {
            bucket.lic.set(kode, { value: sanitized, expiresAt: now + MEM_TTL_LICENSE_MS });
          }
          return json({ ok: true, lisensi: sanitized, waktu_server: new Date().toISOString() });
        }
        const lis = await findLicenseByEmail(env, email);
        return json({ ok: true, lisensi: sanitizeLicense(lis), waktu_server: new Date().toISOString() });
      }

      // LOGIN PIN (SHOP SESSION + RATE LIMIT + QUOTA + SINGLE SESSION PER KODE+PERAN+NAMA)
      if (path === '/api/auth/login-pin' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        if (!env.ADMIN_KV) return json({ ok: false, error: 'ADMIN_KV belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const pin = String(body?.pin || '').trim();
        const cleanPeran = String(body?.peran || 'bos').trim().toLowerCase();
        if (!cleanKode || !/^\d{4}$/.test(pin)) {
          return json({ ok: false, error: 'Kode warung dan PIN 4 angka wajib valid.' }, 400);
        }
        if (!['bos', 'kasir', 'pelayan', 'dapur'].includes(cleanPeran)) {
          return json({ ok: false, error: 'Peran tidak valid.' }, 400);
        }

        const ip = getClientIp(request);
        const rlKey = 'pin_rl:' + ip + ':' + cleanKode + ':' + cleanPeran;
        const now = Date.now();
        const rlCheck = await checkLoginRateLimit(env, rlKey, now);
        if (rlCheck.blocked) {
          return json({
            ok: false, throttled: true, retryAfterSec: rlCheck.retryAfterSec, lockLevel: rlCheck.lockLevel,
            error: 'Terlalu banyak percobaan PIN salah. Coba lagi dalam ' + rlCheck.retryAfterSec + ' detik.'
          }, 429, { 'Retry-After': String(rlCheck.retryAfterSec) });
        }

        const lis = await findLicenseByKode(env, cleanKode);
        if (!lis) {
          return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + cleanKode }, 404);
        }
        const kodeFinal = String(lis.kode_warung || cleanKode).trim().toUpperCase();
        const tz = await getShopTimezone(env, kodeFinal);
        if (!canSetupLicenseServer(lis, tz)) {
          return json({
            ok: false, expired: true,
            lisensi: sanitizeLicense(lis),
            error: 'Lisensi warung ' + kodeFinal + ' tidak aktif atau sudah kedaluwarsa.'
          }, 403);
        }

        let matched = false;
        let namaStaf = '';
        let dapurStaf = '';
        const pinBos = String(lis.pin_bos || '').trim();

        if (cleanPeran === 'bos') {
          if (!pinBos) {
            return json({ ok: false, noPinSet: true, error: 'PIN BOS belum dibuat.' }, 401);
          }
          if (await verifyPinHash(pin, pinBos)) {
            matched = true;
            namaStaf = 'BOS';
          }
        } else {
          const stafs = await d1All(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ?', [kodeFinal]);
          for (const s of stafs) {
            const sRole = String(s.peran || '').trim().toLowerCase();
            const sPin = String(s.pin || '').trim();
            if ((sRole === cleanPeran || sRole === 'bos') && sPin && await verifyPinHash(pin, sPin)) {
              matched = true;
              namaStaf = String(s.nama || '').trim() || cleanPeran.toUpperCase();
              dapurStaf = String(s.dapur || '').trim();
              break;
            }
          }
          if (!matched && pinBos && await verifyPinHash(pin, pinBos)) {
            matched = true;
            namaStaf = 'BOS';
          }
        }

        if (!matched) {
          const failRes = await recordLoginFailure(env, rlKey, rlCheck.rec, PIN_LOGIN_MAX_ATTEMPTS, now);
          if (failRes.lockedNow) {
            return json({
              ok: false, throttled: true, retryAfterSec: failRes.retryAfterSec, lockLevel: failRes.lockLevel,
              error: 'Terlalu banyak percobaan PIN salah. Coba lagi dalam ' + failRes.retryAfterSec + ' detik.'
            }, 429, { 'Retry-After': String(failRes.retryAfterSec) });
          }
          return json({ ok: false, error: 'PIN salah!' }, 401);
        }

        await env.ADMIN_KV.delete(rlKey);
        if (['pelayan', 'kasir', 'dapur'].includes(cleanPeran)) {
          const tierQuota = getQuotaForTier(lis.tier, kodeFinal);
          const hasExplicitTier = Boolean(lis && lis.tier && String(lis.tier).trim());
          let maxAllowed = null;
          if (cleanPeran === 'pelayan') {
            maxAllowed = Math.max(Number(lis.max_pelayan ?? lis.maxpelayan) || 0, hasExplicitTier ? tierQuota.max_pelayan : 1);
          } else if (cleanPeran === 'kasir') {
            maxAllowed = Math.max(Number(lis.max_kasir ?? lis.maxkasir) || 0, hasExplicitTier ? tierQuota.max_kasir : 1);
          } else if (cleanPeran === 'dapur') {
            maxAllowed = Math.max(Number(lis.max_dapur ?? lis.max_staf_dapur ?? lis.max_stafdapur ?? lis.maxstafdapur) || 0, hasExplicitTier ? tierQuota.max_dapur : 2);
          }
          if (maxAllowed !== null) {
            let activeCount = 0;
            let cursor = undefined;
            const targetNamaLower = String(namaStaf || '').trim().toLowerCase();
            const quotaPrefix = 'shop_sess:' + kodeFinal + ':';
            do {
              const listed = await env.ADMIN_KV.list(cursor ? { prefix: quotaPrefix, cursor } : { prefix: quotaPrefix });
              const keys = (listed && Array.isArray(listed.keys)) ? listed.keys : [];
              for (const k of keys) {
                try {
                  const s = await env.ADMIN_KV.get(k.name, 'json');
                  if (!s || (s.expiresAt && s.expiresAt <= now)) continue;
                  const sKode = String(s.kode_warung || '').trim().toUpperCase();
                  const sPeran = String(s.peran || '').trim().toLowerCase();
                  const sNama = String(s.nama || '').trim().toLowerCase();
                  if (sKode === kodeFinal && sPeran === cleanPeran && sNama !== targetNamaLower) {
                    activeCount++;
                  }
                } catch (_) {}
              }
              cursor = (listed && !listed.list_complete && listed.cursor) ? listed.cursor : undefined;
            } while (cursor);
            if (activeCount >= maxAllowed) {
              return json({ ok: false, quotaExceeded: true, activeCount, maxAllowed, error: 'Kuota habis, beli addon' }, 403);
            }
          }
        }
        await deleteMatchingShopSessions(env, kodeFinal, cleanPeran, namaStaf, ctx);
        const token = await createShopSession(env, {
          kode_warung: kodeFinal,
          peran: cleanPeran,
          nama: namaStaf,
          dapur: dapurStaf,
        });
        return json({
          ok: true,
          token,
          kode_warung: kodeFinal,
          peran: cleanPeran,
          nama: namaStaf,
          dapur: dapurStaf,
          lisensi: sanitizeLicense(lis),
        });
      }

      // LOGOUT SHOP SESSION
      if (path === '/api/auth/logout' && method === 'POST') {
        const tok = getShopTokenFromRequest(request);
        if (tok && env.ADMIN_KV) {
          const sessKey = 'shop_sess:' + tok;
          let sess = null;
          try { sess = await env.ADMIN_KV.get(sessKey, 'json'); } catch (_) {}
          await env.ADMIN_KV.delete(sessKey);
          if (sess && sess.kode_warung) {
            revokeShopSockets(env, sess.kode_warung, sess.peran, sess.nama, ctx);
          }
        }
        return json({ ok: true });
      }

      // CREATE / CHECK LICENSE BY OTP (D1)
      if (path === '/api/license/create-by-otp' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const email = String(body?.email || '').trim().toLowerCase();
        const namaWarung = String(body?.namaWarung || body?.nama_warung || body?.nama_toko || body?.nama || 'WarungKu').trim().slice(0, 80) || 'WarungKu';
        const rawKodeBaru = String(body?.kodeBaru || body?.kode_warung || '').trim().toUpperCase();
        const pinBos = String(body?.pinBos || body?.pin_bos || '').trim();
        const otpSession = body?.otpSession;
        const otpPeranTujuan = String(body?.peranTujuan || body?.peran || 'bos').trim().toLowerCase();
        if (otpPeranTujuan !== 'bos') {
          return json({ ok: false, error: 'OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.' }, 403);
        }
        const peranTujuan = 'bos';

        if (!email) return json({ ok: false, error: 'Email wajib diisi.' }, 400);
        const verified = await verifyOtpOwnerSession(env, otpSession, email, false);
        if (!verified) {
          return json({ ok: false, error: 'Sesi OTP tidak valid atau email tidak cocok.' }, 403);
        }
        const consumeOtp = async () => {
          const tok = String((otpSession && otpSession.otpToken) || '').trim();
          if (tok && env.ADMIN_KV) await env.ADMIN_KV.delete('otp_verified:' + tok);
        };

        const kodePilih = String(body?.kodePilih || body?.kode_warung || '').trim().toUpperCase();
        const existingList = await findLicensesByEmail(env, email);
        if (kodePilih) {
          const chosen = existingList.find(l => String(l.kode_warung || '').trim().toUpperCase() === kodePilih);
          if (!chosen) {
            return json({ ok: false, error: 'Email ini tidak terdaftar sebagai pemilik kedai tersebut.' }, 403);
          }
          await consumeOtp();
          const chosenKode = String(chosen.kode_warung || '').trim().toUpperCase();
          await deleteMatchingShopSessions(env, chosenKode, 'bos', 'BOS', ctx);
          const token = await createShopSession(env, {
            kode_warung: chosenKode,
            peran: 'bos',
            nama: 'BOS',
          });
          return json({
            ok: true,
            sudahAda: true,
            token,
            peran: 'bos',
            warung: sanitizeLicense(chosen),
          });
        }
        if (existingList.length > 1) {
          return json({
            ok: true,
            sudahAda: true,
            pilihKedai: true,
            kedais: existingList.map(sanitizeLicense),
          });
        }
        if (existingList.length === 1) {
          await consumeOtp();
          const existing = existingList[0];
          const existingKode = String(existing.kode_warung || '').trim().toUpperCase();
          await deleteMatchingShopSessions(env, existingKode, 'bos', 'BOS', ctx);
          const token = await createShopSession(env, {
            kode_warung: existingKode,
            peran: 'bos',
            nama: 'BOS',
          });
          return json({
            ok: true,
            sudahAda: true,
            token,
            peran: 'bos',
            warung: sanitizeLicense(existing),
          });
        }

        if (!/^\d{4}$/.test(pinBos)) {
          return json({ ok: false, error: 'PIN BOS wajib 4 angka!' }, 400);
        }
        await consumeOtp();
        let kodeFinal = /^KM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(rawKodeBaru) ? rawKodeBaru : makeKodeWarung();
        const collision = await findLicenseByKode(env, kodeFinal);
        if (collision) kodeFinal = makeKodeWarung();

        const todayYmd = formatYmdInTz(new Date(), 'Asia/Jakarta');
        const sampaiTanggal = addDaysYmd(todayYmd, 14);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        const pinBosHash = await hashPin(pinBos);
        await d1Run(
          env,
          'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, kodeFinal, namaWarung, email, pinBosHash, 1, sampaiTanggal, 'TRIAL', 'bulanan', '', 5, 10, 5, 5, 999999, 999999, 1, 'aktif', '', now, now]
        );
        const created = await getD1RowById(env, 'licenses', rid);
        invalidateShopLicenseCache(env, kodeFinal);
        const token = await createShopSession(env, { kode_warung: kodeFinal, peran: 'bos', nama: 'BOS' });
        return json({
          ok: true,
          sudahAda: false,
          token,
          peran: 'bos',
          warung: sanitizeLicense(created),
        });
      }

      // B2: CABANG (/api/cabang/*) — tiap cabang adalah kode_warung sendiri terikat email bos
      if (path === '/api/cabang/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const { emailBos, rows } = await getOwnedCabangLicenses(env, auth.kode);
        return json({
          ok: true,
          email_bos: emailBos,
          rows: rows.map(sanitizeLicense),
        });
      }
      if (path === '/api/cabang/ringkasan' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const { rows } = await getOwnedCabangLicenses(env, auth.kode);
        const nowDate = new Date();
        if (rows.length <= 1) {
          return json({
            ok: true,
            multi_toko: false,
            jumlah_toko: rows.length,
            tz_fallback_default: DEFAULT_SHOP_TIMEZONE,
            currency_fallback_default: DEFAULT_SHOP_CURRENCY,
            ada_tz_fallback: false,
            ada_currency_fallback: false,
            waktu_server: nowDate.toISOString(),
            toko: [],
            total_per_mata_uang: [],
          });
        }
        const toko = await computeShopsOmzetSummaryBatch(env, rows, nowDate);
        const totalPerMataUang = groupCabangTotalsByCurrency(toko);
        return json({
          ok: true,
          multi_toko: true,
          jumlah_toko: toko.length,
          tz_fallback_default: DEFAULT_SHOP_TIMEZONE,
          currency_fallback_default: DEFAULT_SHOP_CURRENCY,
          ada_tz_fallback: toko.some((t) => t.tz_fallback),
          ada_currency_fallback: toko.some((t) => t.currency_fallback),
          waktu_server: nowDate.toISOString(),
          toko,
          total_per_mata_uang: totalPerMataUang,
        });
      }
      if (path === '/api/cabang/buat' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const induk = await findLicenseByKode(env, auth.kode);
        if (!induk) return json({ ok: false, error: 'Kedai induk tidak ditemukan.' }, 404);
        const namaCabang = String(body?.nama_cabang || body?.namaCabang || body?.nama || '').trim().slice(0, 80);
        if (!namaCabang) return json({ ok: false, error: 'Nama cabang wajib diisi.' }, 400);
        const emailCabang = String(body?.email_bos || body?.emailBos || body?.email || induk.email_pembeli || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCabang)) {
          return json({ ok: false, error: 'Email bos cabang tidak valid.' }, 400);
        }

        const rawTierCabang = body?.tier ?? body?.paket_cabang ?? body?.paket ?? '';
        let tierCabang = 'RM 29';
        if (String(rawTierCabang || '').trim()) {
          const rawUpper = String(rawTierCabang).trim().toUpperCase();
          if (rawUpper === 'TRIAL') {
            return json({ ok: false, error: 'Paket cabang harus RM 29, RM 59, atau RM 99.' }, 400);
          }
          tierCabang = normalizeTier(rawTierCabang, '');
          if (tierCabang !== 'RM 29' && tierCabang !== 'RM 59' && tierCabang !== 'RM 99') {
            return json({ ok: false, error: 'Paket cabang harus RM 29, RM 59, atau RM 99.' }, 400);
          }
        }
        const periodeCabang = body?.periode ? normalizePeriode(body.periode) : 'bulanan';

        let kodeBaru = makeKodeWarung();
        for (let attempt = 0; attempt < 5; attempt++) {
          const hit = await findLicenseByKode(env, kodeBaru);
          if (!hit) break;
          kodeBaru = makeKodeWarung();
        }
        const qCabang = getQuotaForTier(tierCabang, kodeBaru);
        const katalogCabang = qCabang.katalog !== undefined ? qCabang.katalog : 0;
        const hargaBulanan = getCabangPriceRm(tierCabang, 'bulanan');
        const hargaTahunan = getCabangPriceRm(tierCabang, 'tahunan');
        const now = new Date().toISOString();
        const licId = makeRowIdSafe();

        const [dapursInduk, menusInduk, pajakInduk] = await Promise.all([
          d1All(env, 'dapurs', 'SELECT * FROM dapurs WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
        ]);

        const stmts = [
          env.DB.prepare(
            'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(licId, kodeBaru, namaCabang, emailCabang, '', 0, '', tierCabang, periodeCabang, '', qCabang.max_kasir, qCabang.max_pelayan, qCabang.max_dapur, qCabang.max_staf_dapur, qCabang.max_meja, qCabang.max_menu, katalogCabang, 'setup', auth.kode, now, now),
        ];

        for (const d of dapursInduk) {
          stmts.push(
            env.DB.prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
              .bind(makeRowIdSafe(), kodeBaru, String(d.nama || '').trim(), now, now)
          );
        }
        for (const m of menusInduk) {
          stmts.push(
            env.DB.prepare(
              'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe(),
              kodeBaru,
              String(m.nama || '').trim(),
              Math.round(Number(m.harga) || 0),
              Math.max(0, Math.round(Number(m.modal) || 0)),
              String(m.dapur || '').trim(),
              String(m.kategori || 'Makanan').trim(),
              0,
              Math.min(100, Math.max(0, Math.floor(Number(m.diskon) || 0))),
              String(m.foto_url || '').trim(),
              now,
              now
            )
          );
        }
        for (let i = 1; i <= 5; i++) {
          stmts.push(
            env.DB.prepare('INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
              .bind(makeRowIdSafe(), kodeBaru, 'Meja ' + i, now, now)
          );
        }
        let pajakDisalin = false;
        if (pajakInduk && pajakInduk.value) {
          stmts.push(
            env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
              .bind(makeRowIdSafe(), 'pajak_' + kodeBaru, String(pajakInduk.value), now, now)
          );
          pajakDisalin = true;
        }

        await env.DB.batch(stmts);
        invalidateShopLicenseCache(env, kodeBaru);
        const created = await getD1RowById(env, 'licenses', licId);
        return json({
          ok: true,
          cabang: sanitizeLicense(created),
          harga_bulanan: hargaBulanan,
          harga_tahunan: hargaTahunan,
          disalin: {
            dapurs: dapursInduk.length,
            menus: menusInduk.length,
            mejas: 5,
            pajak: pajakDisalin,
          },
        });
      }

      // PIN UPDATE
      if (path === '/api/pin/update' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || body?.kode_warung || '').trim().toUpperCase();
        const pinBaru = String(body?.pinBaru || '').trim();
        if (!kode || !/^\d{4}$/.test(pinBaru)) return json({ ok: false, error: 'Kode warung dan PIN 4 angka wajib valid.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
        const lisId = lis.id || lis.$id;
        const existingPin = String(lis.pin_bos || '').trim();
        const ownerEmail = String(lis.email_pembeli || '').trim().toLowerCase();
        const otpSession = body?.otpSession;
        const currentPin = typeof body?.currentPin === 'string' ? body.currentPin.trim() : '';
        let authorized = false;
        if (otpSession) {
          authorized = await verifyOtpOwnerSession(env, otpSession, ownerEmail);
          if (!authorized) return json({ ok: false, error: 'Sesi OTP tidak valid atau email bukan pemilik warung ini.' }, 403);
        } else if (!existingPin) {
          authorized = true;
        } else if (currentPin && await verifyPinHash(currentPin, existingPin)) {
          authorized = true;
        } else if (getShopTokenFromRequest(request)) {
          const auth = await verifyShopSession(request, env, kode, ['bos']);
          if (auth.ok) authorized = true;
        }
        if (!authorized) return json({ ok: false, error: 'Otorisasi diperlukan: verifikasi OTP email pemilik.' }, 401);
        const now = new Date().toISOString();
        const pinBaruHash = await hashPin(pinBaru);
        await d1Run(env, 'UPDATE licenses SET pin_bos = ?, updated_at = ? WHERE id = ?', [pinBaruHash, now, lisId]);
        invalidateShopLicenseCache(env, kode);
        const token = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'BOS' });
        return json({ ok: true, kode, token });
      }

      // STAF PROXY (/api/staf/*)
      if (path === '/api/staf/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ?', [auth.kode]);
        return json({ ok: true, rows: rows.map(sanitizeStaf) });
      }
      if (path === '/api/staf/create' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        const peran = String(raw?.peran || '').trim();
        const pin = String(raw?.pin || '').trim();
        const dapur = String(raw?.dapur || '').trim();
        if (!nama || !peran) return json({ ok: false, error: 'Nama dan peran staf wajib diisi.' }, 400);
        if (!/^\d{4}$/.test(pin)) return json({ ok: false, error: 'PIN staf wajib 4 angka!' }, 400);
        if (peran.toLowerCase() === 'dapur' && !dapur) return json({ ok: false, error: 'Dapur staf wajib dipilih.' }, 400);

        const [lis, existing, tz] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          d1All(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ?', [auth.kode]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lis, tz)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah staf baru.' }, 403);
        }
        const pLower = peran.toLowerCase();
        const quotaJenisStaf = pLower === 'dapur' ? 'staf_dapur' : pLower;
        if (quotaJenisStaf === 'pelayan' || quotaJenisStaf === 'kasir' || quotaJenisStaf === 'staf_dapur') {
          const curCount = existing.filter((s) => String(s.peran || '').trim().toLowerCase() === pLower).length;
          const qCheck = checkQuotaLimit(lis, quotaJenisStaf, curCount, 1);
          if (!qCheck.ok) {
            return json({
              ok: false,
              quotaFull: true,
              kode: qCheck.kode,
              jenis: qCheck.jenis,
              batas: qCheck.batas,
              terpakai: qCheck.terpakai,
              error: 'Kuota ' + peran + ' penuh (' + qCheck.terpakai + '/' + qCheck.batas + '). Silakan tambah kuota.',
            }, 403);
          }
        }

        const rid = makeRowIdSafe(body?.rowId);
        const now = new Date().toISOString();
        const pinHash = await hashPin(pin);
        try {
          await d1Run(
            env,
            'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, auth.kode, nama, peran, pinHash, dapur, now, now]
          );
        } catch (err) {
          if (isDuplicateConstraintError(err)) {
            return json({ ok: true, duplicateIgnored: true, row: sanitizeStaf({ $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama, peran, pin: pinHash, dapur }) });
          }
          throw err;
        }
        const created = await getD1RowById(env, 'stafs', rid);
        const safeCreated = sanitizeStaf(created);
        broadcastToKedai(env, ctx, auth.kode, 'staf_created', safeCreated, ALL_SHOP_ROLES);
        return json({ ok: true, row: safeCreated });
      }
      if (path === '/api/staf/update' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id staf wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'stafs', id);
        if (!existing) return json({ ok: false, error: 'Staf tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const patch = {};
        if (raw.nama !== undefined) patch.nama = String(raw.nama).trim();
        if (raw.dapur !== undefined) patch.dapur = String(raw.dapur).trim();
        if (raw.pin !== undefined && String(raw.pin).trim()) {
          const p = String(raw.pin).trim();
          if (!/^\d{4}$/.test(p)) return json({ ok: false, error: 'PIN wajib 4 angka!' }, 400);
          patch.pin = await hashPin(p);
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada data yang diubah.' }, 400);
        const now = new Date().toISOString();
        const cols = Object.keys(patch);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = [...cols.map(c => patch[c]), now, id];
        await d1Run(env, 'UPDATE stafs SET ' + sets.join(', ') + ' WHERE id = ?', vals);
        const updated = await getD1RowById(env, 'stafs', id);
        const safeUpdated = sanitizeStaf(updated);
        broadcastToKedai(env, ctx, auth.kode, 'staf_updated', safeUpdated, ALL_SHOP_ROLES);
        return json({ ok: true, row: safeUpdated });
      }
      if (path === '/api/staf/delete' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'stafs', id);
        if (!existing) return json({ ok: false, error: 'Staf tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await d1Run(env, 'DELETE FROM stafs WHERE id = ?', [id]);
        broadcastToKedai(env, ctx, auth.kode, 'staf_deleted', { id }, ALL_SHOP_ROLES);
        return json({ ok: true });
      }

      // DAPUR PROXY (/api/dapur/*)
      if (path === '/api/dapur/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'dapurs', 'SELECT * FROM dapurs WHERE kedai = ?', [auth.kode]);
        return json({ ok: true, rows });
      }
      if (path === '/api/dapur/create' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisDapur, existingDapurs, tzDapur] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          d1All(env, 'dapurs', 'SELECT id FROM dapurs WHERE kedai = ?', [auth.kode]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lisDapur, tzDapur)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah dapur baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama dapur wajib diisi.' }, 400);
        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingDapur = await getD1RowById(env, 'dapurs', rid);
          if (existingDapur) return json({ ok: true, duplicateIgnored: true, row: existingDapur });
        }
        const qDapur = checkQuotaLimit(lisDapur, 'dapur', existingDapurs.length, 1);
        if (!qDapur.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qDapur.kode,
            jenis: qDapur.jenis,
            batas: qDapur.batas,
            terpakai: qDapur.terpakai,
            error: qDapur.error,
          }, 403);
        }
        const now = new Date().toISOString();
        try {
          await d1Run(env, 'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, auth.kode, nama, now, now]);
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama } });
          throw err;
        }
        const created = await getD1RowById(env, 'dapurs', rid);
        broadcastToKedai(env, ctx, auth.kode, 'dapur_created', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }
      if (path === '/api/dapur/update' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'dapurs', id);
        if (!existing) return json({ ok: false, error: 'Dapur tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const nama = String(raw.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama dapur wajib diisi.' }, 400);
        const now = new Date().toISOString();
        await d1Run(env, 'UPDATE dapurs SET nama = ?, updated_at = ? WHERE id = ?', [nama, now, id]);
        const updated = await getD1RowById(env, 'dapurs', id);
        broadcastToKedai(env, ctx, auth.kode, 'dapur_updated', updated, ALL_SHOP_ROLES);
        return json({ ok: true, row: updated });
      }
      if (path === '/api/dapur/delete' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'dapurs', id);
        if (!existing) return json({ ok: false, error: 'Dapur tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await d1Run(env, 'DELETE FROM dapurs WHERE id = ?', [id]);
        broadcastToKedai(env, ctx, auth.kode, 'dapur_deleted', { id }, ALL_SHOP_ROLES);
        return json({ ok: true });
      }

      // MEJA PROXY (/api/meja/*)
      if (path === '/api/meja/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'mejas', 'SELECT * FROM mejas WHERE kedai = ?', [auth.kode]);
        return json({ ok: true, rows });
      }
      if (path === '/api/meja/create' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMeja, existingMejas, tzMeja] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          d1All(env, 'mejas', 'SELECT id FROM mejas WHERE kedai = ?', [auth.kode]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lisMeja, tzMeja)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah meja baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingMeja = await getD1RowById(env, 'mejas', rid);
          if (existingMeja) return json({ ok: true, duplicateIgnored: true, row: existingMeja });
        }
        const qMeja = checkQuotaLimit(lisMeja, 'meja', existingMejas.length, 1);
        if (!qMeja.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qMeja.kode,
            jenis: qMeja.jenis,
            batas: qMeja.batas,
            terpakai: qMeja.terpakai,
            error: qMeja.error,
          }, 403);
        }
        const now = new Date().toISOString();
        try {
          await d1Run(env, 'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, auth.kode, nama, now, now]);
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama } });
          throw err;
        }
        const created = await getD1RowById(env, 'mejas', rid);
        broadcastToKedai(env, ctx, auth.kode, 'meja_created', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }
      if (path === '/api/meja/update' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'mejas', id);
        if (!existing) return json({ ok: false, error: 'Meja tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const nama = String(raw.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const now = new Date().toISOString();
        await d1Run(env, 'UPDATE mejas SET nama = ?, updated_at = ? WHERE id = ?', [nama, now, id]);
        const updated = await getD1RowById(env, 'mejas', id);
        broadcastToKedai(env, ctx, auth.kode, 'meja_updated', updated, ALL_SHOP_ROLES);
        return json({ ok: true, row: updated });
      }
      if (path === '/api/meja/delete' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'mejas', id);
        if (!existing) return json({ ok: false, error: 'Meja tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await d1Run(env, 'DELETE FROM mejas WHERE id = ?', [id]);
        broadcastToKedai(env, ctx, auth.kode, 'meja_deleted', { id }, ALL_SHOP_ROLES);
        return json({ ok: true });
      }

      // MENU PROXY (/api/menu/*)
      if (path === '/api/menu/versi' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur'], { cacheLicense: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const serverVersi = await getShopMenuVersion(env, auth.kode);
        const rawClientVersi = body?.versi_menu !== undefined ? body.versi_menu : body?.versi;
        const clientVersi = parseInt(String(rawClientVersi ?? ''), 10);
        const hasValidClient = Number.isFinite(clientVersi) && clientVersi >= 1;
        const berubah = !hasValidClient || clientVersi !== serverVersi;
        return json({ ok: true, versi_menu: serverVersi, berubah });
      }
      if (path === '/api/menu/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        if (auth.isKatalog) {
          const [rawRows, versiMenu] = await Promise.all([
            d1All(
              env,
              'menus',
              'SELECT id, kedai, nama, harga, dapur, kategori, diskon, foto_url, cara_stok, ditandai_habis, stok, tampil_sisa_katalog, created_at, updated_at FROM menus WHERE kedai = ?',
              [auth.kode]
            ),
            getShopMenuVersion(env, auth.kode),
          ]);
          const hasResepKat = rawRows.some((m) => m && m.cara_stok === 'resep');
          let katInfoMap = new Map();
          if (hasResepKat) {
            const [allRincian, allBahan] = await Promise.all([
              d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
              d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
            ]);
            katInfoMap = hitungInfoResepMenu(rawRows, allRincian, allBahan);
          }
          const rows = rawRows.map((m) => maskMenuForRole(m, 'katalog', katInfoMap.get(m.id) || null));
          return json({ ok: true, rows, versi_menu: versiMenu });
        }
        const [rawShopRows, versiMenu] = await Promise.all([
          d1All(
            env,
            'menus',
            'SELECT id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, tampil_sisa_katalog, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, created_at, updated_at FROM menus WHERE kedai = ?',
            [auth.kode]
          ),
          getShopMenuVersion(env, auth.kode),
        ]);
        const hasResepMenu = rawShopRows.some((m) => m && m.cara_stok === 'resep');
        let infoMap = new Map();
        if (hasResepMenu) {
          const [allRincian, allBahan] = await Promise.all([
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          infoMap = hitungInfoResepMenu(rawShopRows, allRincian, allBahan);
        }
        const enrichedRows = rawShopRows.map((m) => maskMenuForRole(m, auth.role, infoMap.get(m.id) || null));
        return json({ ok: true, rows: enrichedRows, versi_menu: versiMenu });
      }
      if (path === '/api/menu/create' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMenu, tzMenu] = await Promise.all([findLicenseByKode(env, auth.kode), getShopTimezone(env, auth.kode)]);
        if (!canSetupLicenseServer(lisMenu, tzMenu)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah menu baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        const harga = Number(raw?.harga);
        if (!nama || !Number.isFinite(harga) || harga <= 0) return json({ ok: false, error: 'Nama dan harga (> 0) menu wajib valid.' }, 400);
        const caraStok = String(raw?.cara_stok || '').trim();
        if (caraStok !== 'porsi' && caraStok !== 'resep') {
          return json({ ok: false, error: 'cara_stok wajib bernilai porsi atau resep.' }, 400);
        }
        const hargaInt = Math.round(harga);
        const modalInt = Math.max(0, Math.round(Number(raw?.modal) || 0));
        const dapurStr = String(raw?.dapur || '').trim();
        const kategoriStr = String(raw?.kategori || 'Makanan').trim();
        const rawStok = raw?.stok;
        const stokInt = caraStok === 'resep'
          ? 0
          : ((rawStok !== undefined && rawStok !== null && String(rawStok).trim() !== '')
              ? Math.max(0, Math.floor(Number(rawStok) || 0))
              : 0);
        const diskonInt = Math.min(100, Math.max(0, Math.floor(Number(raw?.diskon) || 0)));
        const fotoStr = raw?.foto_url ? String(raw.foto_url).trim() : '';
        const rawTampilSisa = raw?.tampil_sisa_katalog;
        const reqTampilSisa = (rawTampilSisa === true || rawTampilSisa === 1 || String(rawTampilSisa) === '1' || String(rawTampilSisa).toLowerCase() === 'true') ? 1 : 0;
        if (caraStok === 'resep' && reqTampilSisa === 1) {
          return json({ ok: false, error: 'Saklar tampilkan sisa katalog hanya untuk menu kira porsi.' }, 400);
        }
        const tampilSisaInt = caraStok === 'porsi' ? reqTampilSisa : 0;
        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingMenu = await getD1RowById(env, 'menus', rid);
          if (existingMenu) {
            const curVersi = await getShopMenuVersion(env, auth.kode);
            return json({ ok: true, duplicateIgnored: true, versi_menu: curVersi, row: existingMenu });
          }
        }
        const existingMenus = await d1All(env, 'menus', 'SELECT id FROM menus WHERE kedai = ?', [auth.kode]);
        const qMenu = checkQuotaLimit(lisMenu, 'menu', existingMenus.length, 1);
        if (!qMenu.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qMenu.kode,
            jenis: qMenu.jenis,
            batas: qMenu.batas,
            terpakai: qMenu.terpakai,
            error: qMenu.error,
          }, 403);
        }
        const now = new Date().toISOString();
        const insertSql = 'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, tampil_sisa_katalog, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)';
        const insertVals = [rid, auth.kode, nama, hargaInt, modalInt, dapurStr, kategoriStr, stokInt, diskonInt, fotoStr, caraStok, tampilSisaInt, '', '', now, now];
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              if (stokInt > 0) {
                const actor = getActorFromAuth(auth, 'BOS');
                const insertMenuStmt = env.DB.prepare(insertSql).bind(...insertVals);
                const psStmt = preparePergerakanStok(env, {
                  kedai: auth.kode,
                  menuId: rid,
                  jenis: 'awal',
                  qty: stokInt,
                  stokSebelum: 0,
                  stokSesudah: stokInt,
                  sebab: String(raw?.sebab ?? body?.sebab ?? '').trim(),
                  refJenis: 'menu',
                  refId: rid,
                  olehRole: actor.oleh_role,
                  olehNama: actor.oleh_nama,
                  now,
                });
                await env.DB.batch([insertMenuStmt, psStmt]);
              } else {
                await d1Run(env, insertSql, insertVals);
              }
              break;
            } catch (insErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, insErr, insertSql, 'menus')) continue;
              throw insErr;
            }
          }
        } catch (err) {
          if (isDuplicateConstraintError(err)) {
            const curVersi = await getShopMenuVersion(env, auth.kode);
            return json({ ok: true, duplicateIgnored: true, versi_menu: curVersi, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama, harga: hargaInt, modal: modalInt, dapur: dapurStr, kategori: kategoriStr, stok: stokInt, diskon: diskonInt, foto_url: fotoStr, cara_stok: caraStok, tampil_sisa_katalog: tampilSisaInt, ditandai_habis: 0, ditandai_habis_oleh: '', ditandai_habis_pada: '' } });
          }
          throw err;
        }
        const [created, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', rid),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_created', created, { versiMenu });
        return json({ ok: true, row: maskMenuForRole(created, auth.role), versi_menu: versiMenu });
      }
      if (path === '/api/menu/habis' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || body?.id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        if (body?.habis === undefined || body?.habis === null) {
          return json({ ok: false, error: 'Parameter habis wajib diisi (true/false).' }, 400);
        }
        const nextHabis = (body.habis === true || body.habis === 1 || String(body.habis) === '1' || String(body.habis).toLowerCase() === 'true') ? 1 : 0;
        const existing = await d1First(
          env,
          'menus',
          'SELECT id, kedai, nama, stok, cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada FROM menus WHERE id = ? LIMIT 1',
          [menuId]
        );
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const oldHabis = Number(existing.ditandai_habis) === 1 ? 1 : 0;
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, auth.role === 'bos' ? 'BOS' : 'Dapur');
        const actorNama = String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const aksi = nextHabis === 1 ? 'TANDAI_HABIS' : 'BUKA_HABIS';
        const labelAksi = nextHabis === 1 ? 'Tandai habis' : 'Buka lagi';
        const detail = (existing.nama || menuId) + ' • ' + labelAksi + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        const logId = makeRowIdSafe();
        const updSql = 'UPDATE menus SET ditandai_habis = ?, ditandai_habis_oleh = ?, ditandai_habis_pada = ?, updated_at = ? WHERE id = ? AND kedai = ?';
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const updStmt = env.DB.prepare(updSql).bind(nextHabis, actorNama, now, now, menuId, auth.kode);
            const logStmt = env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              logId,
              auth.kode,
              aksi,
              detail.slice(0, 250),
              olehStr,
              oldHabis === 1 ? 'habis' : 'tersedia',
              nextHabis === 1 ? 'habis' : 'tersedia',
              now,
              now
            );
            await env.DB.batch([updStmt, logStmt]);
            break;
          } catch (updErr) {
            if (attempt === 0 && await tryAutoAddMissingColumns(env, updErr, updSql, 'menus')) continue;
            throw updErr;
          }
        }
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        let infoHabis = null;
        if (updated && String(updated.cara_stok || '').trim().toLowerCase() === 'resep') {
          const [allM, allR, allB] = await Promise.all([
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          infoHabis = hitungInfoResepMenu(allM, allR, allB).get(menuId) || null;
        }
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { info: infoHabis, versiMenu });
        return json({ ok: true, row: maskMenuForRole(updated, auth.role, infoHabis), versi_menu: versiMenu });
      }
      if (path === '/api/menu/update' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id menu wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'menus', id);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        if (auth.role !== 'bos' && raw.stok !== undefined) {
          return json({ ok: false, error: 'Akses ditolak: hanya pemilik (bos) yang boleh mengubah stok menu.' }, 403);
        }
        const patch = {};
        if (auth.role === 'bos') {
          if (raw.nama !== undefined && String(raw.nama).trim()) patch.nama = String(raw.nama).trim();
          if (raw.harga !== undefined && Number.isFinite(Number(raw.harga)) && Number(raw.harga) > 0) patch.harga = Math.round(Number(raw.harga));
          if (raw.modal !== undefined && Number.isFinite(Number(raw.modal)) && Number(raw.modal) >= 0) patch.modal = Math.round(Number(raw.modal));
          if (raw.dapur !== undefined) patch.dapur = String(raw.dapur).trim();
          if (raw.kategori !== undefined) patch.kategori = String(raw.kategori).trim();
          if (raw.stok !== undefined && Number.isFinite(Number(raw.stok)) && Number(raw.stok) >= 0) patch.stok = Math.floor(Number(raw.stok));
          if (raw.diskon !== undefined && Number.isFinite(Number(raw.diskon))) patch.diskon = Math.min(100, Math.max(0, Math.floor(Number(raw.diskon))));
          if (raw.foto_url !== undefined) patch.foto_url = String(raw.foto_url).trim();
          if (raw.tampil_sisa_katalog !== undefined) {
            const curCara = existing.cara_stok === 'resep' ? 'resep' : 'porsi';
            const nextTampil = (raw.tampil_sisa_katalog === true || raw.tampil_sisa_katalog === 1 || String(raw.tampil_sisa_katalog) === '1' || String(raw.tampil_sisa_katalog).toLowerCase() === 'true') ? 1 : 0;
            if (nextTampil === 1 && curCara === 'resep') {
              return json({ ok: false, error: 'Saklar tampilkan sisa katalog hanya untuk menu kira porsi.' }, 400);
            }
            patch.tampil_sisa_katalog = curCara === 'porsi' ? nextTampil : 0;
          }
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada field valid untuk diupdate oleh peran ini.' }, 400);
        const stokSebelum = Number(existing.stok) || 0;
        const delta = patch.stok !== undefined ? (Number(patch.stok) - stokSebelum) : 0;
        if (patch.stok !== undefined && delta !== 0) {
          if (String(existing.cara_stok || '').trim().toLowerCase() === 'resep') {
            return json({ ok: false, error: 'Stok menu ini mengikuti bahan dan tidak bisa diubah manual.' }, 400);
          }
        }
        const now = new Date().toISOString();
        const cols = Object.keys(patch);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = [...cols.map(c => patch[c]), now, id];
        if (patch.stok !== undefined && delta !== 0) {
          const actor = getActorFromAuth(auth);
          const sebab = String(raw?.sebab ?? body?.sebab ?? '').trim();
          const updSql = 'UPDATE menus SET ' + sets.join(', ') + ' WHERE id = ?';
          const psStmt = preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId: id,
            jenis: delta > 0 ? 'masuk' : 'penyesuaian',
            qty: delta,
            stokSebelum,
            stokSesudah: Number(patch.stok),
            sebab,
            refJenis: 'menu',
            refId: id,
            olehRole: actor.oleh_role,
            olehNama: actor.oleh_nama,
            now,
          });
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const updateStmt = env.DB.prepare(updSql).bind(...vals);
              await env.DB.batch([updateStmt, psStmt]);
              break;
            } catch (updErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, updErr, updSql, 'menus')) continue;
              throw updErr;
            }
          }
        } else if (patch.tampil_sisa_katalog !== undefined) {
          const updSql = 'UPDATE menus SET ' + sets.join(', ') + ' WHERE id = ?';
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await d1Run(env, updSql, vals);
              break;
            } catch (updErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, updErr, updSql, 'menus')) continue;
              throw updErr;
            }
          }
        } else {
          const { updated, versiMenu } = await applyMenuPatchForBos(env, ctx, auth, id, patch, { now });
          return json({ ok: true, row: updated, versi_menu: versiMenu });
        }
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', id),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        let infoUpd = null;
        if (updated && String(updated.cara_stok || '').trim().toLowerCase() === 'resep') {
          const [allM, allR, allB] = await Promise.all([
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          infoUpd = hitungInfoResepMenu(allM, allR, allB).get(id) || null;
        }
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { info: infoUpd, versiMenu });
        return json({ ok: true, row: maskMenuForRole(updated, auth.role, infoUpd), versi_menu: versiMenu });
      }
      if (path === '/api/menu/delete' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'menus', id);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, id),
          env.DB.prepare('DELETE FROM menus WHERE id = ?').bind(id),
        ]);
        const versiMenu = await bumpShopMenuVersion(env, auth.kode);
        broadcastToKedai(env, ctx, auth.kode, 'menu_deleted', { id, versi_menu: versiMenu }, ALL_SHOP_ROLES);
        return json({ ok: true, versi_menu: versiMenu });
      }

      // E1: MENU CONTOH (/api/menu/contoh/*) — ditandai prefix id "contoh_"
      if (path === '/api/menu/contoh/pasang' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMenu, tzMenu, currency] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          getShopTimezone(env, auth.kode),
          getShopCurrency(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lisMenu, tzMenu)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah menu contoh.' }, 403);
        }
        const rawLang = String(body?.bahasa || 'ms').trim().toLowerCase();
        const lang = (rawLang === 'id' || rawLang === 'en') ? rawLang : 'ms';
        const isIdr = String(currency || '').toUpperCase() === 'IDR';
        const daftarContoh = {
          ms: [
            { nama: 'Nasi Goreng Kampung', hRm: 12, mRm: 6, hRp: 20000, mRp: 10000, kategori: 'Makanan' },
            { nama: 'Ayam Goreng Berempah', hRm: 14, mRm: 7, hRp: 25000, mRp: 13000, kategori: 'Makanan' },
            { nama: 'Mee Goreng Mamak', hRm: 11, mRm: 5, hRp: 18000, mRp: 9000, kategori: 'Makanan' },
            { nama: 'Teh Tarik', hRm: 4, mRm: 1, hRp: 6000, mRp: 2000, kategori: 'Minuman' },
            { nama: 'Kopi Ais', hRm: 5, mRm: 2, hRp: 15000, mRp: 7000, kategori: 'Minuman' },
            { nama: 'Air Limau Ais', hRm: 3, mRm: 1, hRp: 8000, mRp: 3000, kategori: 'Minuman' },
          ],
          id: [
            { nama: 'Nasi Goreng Spesial', hRm: 12, mRm: 6, hRp: 20000, mRp: 10000, kategori: 'Makanan' },
            { nama: 'Ayam Bakar Madu', hRm: 14, mRm: 7, hRp: 25000, mRp: 13000, kategori: 'Makanan' },
            { nama: 'Mie Goreng Jawa', hRm: 11, mRm: 5, hRp: 18000, mRp: 9000, kategori: 'Makanan' },
            { nama: 'Es Teh Manis', hRm: 3, mRm: 1, hRp: 5000, mRp: 2000, kategori: 'Minuman' },
            { nama: 'Es Kopi Susu', hRm: 5, mRm: 2, hRp: 15000, mRp: 7000, kategori: 'Minuman' },
            { nama: 'Jus Jeruk Segar', hRm: 4, mRm: 1, hRp: 10000, mRp: 4000, kategori: 'Minuman' },
          ],
          en: [
            { nama: 'Fried Rice', hRm: 12, mRm: 6, hRp: 20000, mRp: 10000, kategori: 'Food' },
            { nama: 'Crispy Fried Chicken', hRm: 14, mRm: 7, hRp: 25000, mRp: 13000, kategori: 'Food' },
            { nama: 'Stir-Fry Noodles', hRm: 11, mRm: 5, hRp: 18000, mRp: 9000, kategori: 'Food' },
            { nama: 'Milk Tea', hRm: 4, mRm: 1, hRp: 6000, mRp: 2000, kategori: 'Drinks' },
            { nama: 'Iced Coffee Latte', hRm: 5, mRm: 2, hRp: 15000, mRp: 7000, kategori: 'Drinks' },
            { nama: 'Fresh Lime Juice', hRm: 3, mRm: 1, hRp: 8000, mRp: 3000, kategori: 'Drinks' },
          ],
        }[lang];

        const [dapurs, allMenus] = await Promise.all([
          d1All(env, 'dapurs', 'SELECT * FROM dapurs WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT id FROM menus WHERE kedai = ?', [auth.kode]),
        ]);
        const now = new Date().toISOString();
        const safeKode = auth.kode.replace(/[^A-Z0-9]/g, '').slice(0, 20);
        const existingSet = new Set(
          allMenus.map(r => String(r.id || '')).filter(id => id.startsWith('contoh_'))
        );
        const toInsert = [];
        for (let i = 0; i < daftarContoh.length; i++) {
          const item = daftarContoh[i];
          const rid = makeRowIdSafe('contoh_' + safeKode + '_' + (i + 1));
          if (existingSet.has(rid)) continue;
          toInsert.push({ item, rid });
        }

        if (!toInsert.length) {
          const curVersi = await getShopMenuVersion(env, auth.kode);
          return json({ ok: true, added: 0, alreadyExists: true, versi_menu: curVersi });
        }

        const qContoh = checkQuotaLimit(lisMenu, 'menu', allMenus.length, toInsert.length);
        if (!qContoh.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qContoh.kode,
            jenis: qContoh.jenis,
            batas: qContoh.batas,
            terpakai: qContoh.terpakai,
            error: qContoh.error,
          }, 403);
        }

        let dapurNama = dapurs.length ? String(dapurs[0].nama || '').trim() : '';
        if (!dapurNama) {
          const qDapurAuto = checkQuotaLimit(lisMenu, 'dapur', dapurs.length, 1);
          if (!qDapurAuto.ok) {
            return json({
              ok: false,
              quotaFull: true,
              kode: qDapurAuto.kode,
              jenis: qDapurAuto.jenis,
              batas: qDapurAuto.batas,
              terpakai: qDapurAuto.terpakai,
              error: qDapurAuto.error,
            }, 403);
          }
          dapurNama = lang === 'en' ? 'Main Kitchen' : 'Dapur Utama';
          const dapId = makeRowIdSafe('dap_' + auth.kode.replace(/[^A-Z0-9]/g, '').slice(0, 20) + '_1');
          try {
            await d1Run(env, 'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [dapId, auth.kode, dapurNama, now, now]);
            broadcastToKedai(env, ctx, auth.kode, 'dapur_created', { id: dapId, $id: dapId, kedai: auth.kode, nama: dapurNama, created_at: now, updated_at: now }, ALL_SHOP_ROLES);
          } catch (err) {
            if (!isDuplicateConstraintError(err)) throw err;
          }
        }

        const stmts = toInsert.map(({ item, rid }) => {
          const hargaInt = isIdr ? item.hRp : item.hRm;
          const modalInt = isIdr ? item.mRp : item.mRm;
          return env.DB.prepare(
            'INSERT OR IGNORE INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(rid, auth.kode, item.nama, hargaInt, modalInt, dapurNama, item.kategori, 50, 0, '', now, now);
        });

        await env.DB.batch(stmts);
        const versiMenu = await bumpShopMenuVersion(env, auth.kode);
        broadcastToKedai(env, ctx, auth.kode, 'menu_created', { contoh: true, added: stmts.length, versi_menu: versiMenu }, ALL_SHOP_ROLES);
        return json({ ok: true, added: stmts.length, alreadyExists: false, versi_menu: versiMenu });
      }
      if (path === '/api/menu/contoh/hapus' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const existingContoh = await d1All(env, 'menus', "SELECT id FROM menus WHERE kedai = ? AND id LIKE 'contoh_%'", [auth.kode]);
        if (!existingContoh.length) {
          const curVersi = await getShopMenuVersion(env, auth.kode);
          return json({ ok: true, deleted: 0, versi_menu: curVersi });
        }
        await env.DB.batch([
          env.DB.prepare("DELETE FROM rincian_menu WHERE kedai = ? AND menu_id LIKE 'contoh_%'").bind(auth.kode),
          env.DB.prepare("DELETE FROM menus WHERE kedai = ? AND id LIKE 'contoh_%'").bind(auth.kode),
        ]);
        const versiMenu = await bumpShopMenuVersion(env, auth.kode);
        broadcastToKedai(env, ctx, auth.kode, 'menu_deleted', { contoh: true, deleted: existingContoh.length, versi_menu: versiMenu }, ALL_SHOP_ROLES);
        return json({ ok: true, deleted: existingContoh.length, versi_menu: versiMenu });
      }

      // TAHAP 4: TUKAR CARA STOK (/api/menu/tukar-cara) — khusus bos
      if (path === '/api/menu/tukar-cara' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || body?.id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const caraBaru = String(body?.cara_stok_baru || body?.cara_stok || '').trim().toLowerCase();
        if (caraBaru !== 'porsi' && caraBaru !== 'resep') {
          return json({ ok: false, error: 'cara_stok_baru wajib bernilai porsi atau resep.' }, 400);
        }
        const menuRow = await getD1RowById(env, 'menus', menuId);
        if (!menuRow) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(menuRow.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const caraLama = String(menuRow.cara_stok || '').trim().toLowerCase() === 'resep' ? 'resep' : 'porsi';
        if (caraLama === caraBaru) {
          return json({ ok: false, error: 'Cara stok menu sudah "' + caraBaru + '".' }, 400);
        }
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);

        if (caraBaru === 'resep') {
          const rawRincian = body?.rincian;
          if (!Array.isArray(rawRincian) || rawRincian.length === 0) {
            return json({ ok: false, error: 'Isi rincian dulu.' }, 400);
          }
          const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
          const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
          const seen = new Set();
          const cleanItems = [];
          for (const item of rawRincian) {
            const bId = String(item?.bahan_id || '').trim();
            if (!bId) return json({ ok: false, error: 'bahan_id pada setiap baris rincian wajib diisi.' }, 400);
            if (seen.has(bId)) return json({ ok: false, error: 'Bahan tidak boleh dobel dalam satu rincian menu.' }, 400);
            const qtyVal = parsePosReal(item?.qty);
            if (qtyVal === null) return json({ ok: false, error: 'qty rincian harus lebih dari 0.' }, 400);
            if (!bahanMap.has(bId)) {
              const otherBahan = await getD1RowById(env, 'bahan', bId);
              if (otherBahan) return json({ ok: false, error: 'Akses ditolak: bahan milik kedai lain.' }, 403);
              return json({ ok: false, error: 'Bahan tidak ditemukan di kedai ini: ' + bId }, 404);
            }
            const bObj = bahanMap.get(bId);
            const bSat = normalisasiSatuan(bObj.satuan);
            let rSat = '';
            if (item?.satuan !== undefined && String(item.satuan).trim() !== '') {
              rSat = normalisasiSatuan(item.satuan);
              if (!rSat) {
                return json({ ok: false, error: 'Satuan rincian tidak valid. Pilih salah satu: ' + SATUAN_BAHAN_LIST.join(', ') + '.' }, 400);
              }
            } else {
              rSat = bSat;
            }
            if (!bSat || !rSat || !satuanSekeluarga(bSat, rSat)) {
              return json({ ok: false, error: 'Satuan "' + (rSat || item?.satuan || '') + '" tidak sekeluarga dengan satuan bahan "' + String(bObj.satuan || '') + '".' }, 400);
            }
            seen.add(bId);
            cleanItems.push({ bahan_id: bId, qty: qtyVal, satuan: rSat, bahan: bObj });
          }

          const stokDiabaikan = Number(menuRow.stok) || 0;
          const stmts = [
            env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, menuId),
          ];
          for (const it of cleanItems) {
            stmts.push(
              env.DB.prepare(
                'INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(makeRowIdSafe(), auth.kode, menuId, it.bahan_id, it.qty, it.satuan, now, now)
            );
          }
          // Stok porsi lama dibiarkan di kolom menus.stok (tidak diubah/dihapus), saklar tampil_sisa_katalog otomatis dimatikan.
          stmts.push(
            env.DB.prepare('UPDATE menus SET cara_stok = ?, tampil_sisa_katalog = ?, updated_at = ? WHERE id = ? AND kedai = ?')
              .bind('resep', 0, now, menuId, auth.kode)
          );
          const logDetail = (menuRow.nama || menuId) + ' • tukar porsi→resep • stok porsi diabaikan=' + stokDiabaikan
            + ' • rincian=' + cleanItems.length + ' bahan • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
          stmts.push(prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'TUKAR_CARA_STOK',
            detail: logDetail,
            oleh: olehStr,
            dari: 'porsi',
            ke: 'resep',
            now,
          }));
          await env.DB.batch(stmts);
          const [updatedRow, allMenus, allRincian, versiMenu] = await Promise.all([
            getD1RowById(env, 'menus', menuId),
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            bumpShopMenuVersion(env, auth.kode),
          ]);
          const infoMap = hitungInfoResepMenu(allMenus, allRincian, allBahan);
          const info = infoMap.get(menuId) || { dari_bahan: true, cukup_porsi: 0, pembatas: [], berbagi: false, berbagi_bahan: [] };
          broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedRow, { info, versiMenu });
          return json({
            ok: true,
            menu_id: menuId,
            cara_stok: 'resep',
            tampil_sisa_katalog: 0,
            stok_diabaikan: stokDiabaikan,
            cukup_porsi: info.cukup_porsi,
            pembatas: info.pembatas,
            berbagi: info.berbagi,
            versi_menu: versiMenu,
          });
        }

        // resep -> porsi
        const rawStokAwal = body?.stok_awal;
        if (rawStokAwal === undefined || rawStokAwal === null || String(rawStokAwal).trim() === '') {
          return json({ ok: false, error: 'Stok porsi awal wajib diisi.' }, 400);
        }
        const stokAwalNum = Number(rawStokAwal);
        if (!Number.isFinite(stokAwalNum) || stokAwalNum < 0 || Math.floor(stokAwalNum) !== stokAwalNum) {
          return json({ ok: false, error: 'Stok porsi awal tidak boleh negatif dan harus bilangan bulat.' }, 400);
        }
        const stokAwalInt = Math.floor(stokAwalNum);
        const stokSebelum = Number(menuRow.stok) || 0;
        // Rincian lama di rincian_menu dibiarkan utuh agar tukar balik nanti form terisi.
        const stmts = [
          env.DB.prepare('UPDATE menus SET cara_stok = ?, stok = ?, tampil_sisa_katalog = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind('porsi', stokAwalInt, 0, now, menuId, auth.kode),
          preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId,
            jenis: 'penyesuaian',
            qty: stokAwalInt - stokSebelum,
            stokSebelum,
            stokSesudah: stokAwalInt,
            sebab: 'Tukar cara resep→porsi (stok awal ' + stokAwalInt + ')',
            refJenis: 'tukar_cara',
            refId: menuId,
            olehRole: actorRole,
            olehNama: actorNama,
            now,
          }),
          prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'TUKAR_CARA_STOK',
            detail: (menuRow.nama || menuId) + ' • tukar resep→porsi • stok porsi awal=' + stokAwalInt + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
            oleh: olehStr,
            dari: 'resep',
            ke: 'porsi',
            now,
          }),
        ];
        await env.DB.batch(stmts);
        const [updatedRow, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedRow, { versiMenu });
        return json({
          ok: true,
          menu_id: menuId,
          cara_stok: 'porsi',
          stok_baru: stokAwalInt,
          tampil_sisa_katalog: 0,
          versi_menu: versiMenu,
        });
      }

      // TAHAP 4: SEMAK PAGI (/api/semak-pagi/*) — khusus bos
      if (path === '/api/semak-pagi/cek' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tz = await getShopTimezone(env, auth.kode);
        const nowDate = new Date();
        const nowIso = nowDate.toISOString();
        const hariIni = formatYmdInTz(nowDate, tz);
        const settingsKey = 'semak_pagi_' + auth.kode;
        const savedRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [settingsKey]).catch(() => null);
        if (savedRow && savedRow.value) {
          const parsed = parseJsonSafe(savedRow.value, null);
          if (parsed && parsed.tanggal === hariIni) {
            return json({
              ok: true,
              perlu_semak: false,
              sudah_disemak: true,
              status: String(parsed.status || ''),
              tanggal: hariIni,
              zona_waktu: tz,
              habis_lama: [],
              sisa_porsi: [],
              menu_minus: [],
              bahan_minus: [],
            });
          }
        }
        const [allMenus, allBahan] = await Promise.all([
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const c = getSemakPagiCandidates(allMenus, allBahan, hariIni, tz, formatYmdInTz);
        if (!c.perluSemak) {
          const actor = getActorFromAuth(auth, 'BOS');
          const olehStr = (String(actor.oleh_nama || 'BOS') + ' (' + String(actor.oleh_role || auth.role) + ')').slice(0, 60);
          const markerVal = JSON.stringify({ tanggal: hariIni, status: 'otomatis_kosong', oleh: olehStr, pada: nowIso });
          if (savedRow && savedRow.id) {
            await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [markerVal, nowIso, savedRow.id]);
          } else {
            await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), settingsKey, markerVal, nowIso, nowIso]);
          }
          return json({
            ok: true,
            perlu_semak: false,
            sudah_disemak: true,
            otomatis_kosong: true,
            status: 'otomatis_kosong',
            tanggal: hariIni,
            zona_waktu: tz,
            habis_lama: [],
            sisa_porsi: [],
            menu_minus: [],
            bahan_minus: [],
          });
        }
        return json({
          ok: true,
          perlu_semak: true,
          sudah_disemak: false,
          tanggal: hariIni,
          zona_waktu: tz,
          habis_lama: c.habisLama,
          sisa_porsi: c.sisaPorsi,
          menu_minus: c.menuMinus,
          bahan_minus: c.bahanMinus,
        });
      }

      if (path === '/api/semak-pagi/simpan' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const aksi = String(body?.aksi || 'selesai').trim().toLowerCase();
        if (aksi !== 'selesai' && aksi !== 'lewati') {
          return json({ ok: false, error: 'aksi semak pagi harus selesai atau lewati.' }, 400);
        }
        const tz = await getShopTimezone(env, auth.kode);
        const nowDate = new Date();
        const now = nowDate.toISOString();
        const hariIni = formatYmdInTz(nowDate, tz);
        const settingsKey = 'semak_pagi_' + auth.kode;
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);

        const existingMarker = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [settingsKey]).catch(() => null);
        if (aksi === 'lewati') {
          const markerVal = JSON.stringify({ tanggal: hariIni, status: 'lewati', oleh: olehStr, pada: now });
          const markerStmt = existingMarker && existingMarker.id
            ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(markerVal, now, existingMarker.id)
            : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(makeRowIdSafe(), settingsKey, markerVal, now, now);
          await env.DB.batch([
            markerStmt,
            prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'SEMAK_PAGI_LEWATI',
              detail: 'Semak pagi ' + hariIni + ' dilewati • tidak ada perubahan • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: hariIni,
              ke: 'lewati',
              now,
            }),
          ]);
          return json({ ok: true, status: 'lewati', tanggal: hariIni, zona_waktu: tz });
        }

        const allMenus = await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]);
        const menuMap = new Map(allMenus.map((m) => [m.id, m]));
        const kepHabis = Array.isArray(body?.keputusan_habis) ? body.keputusan_habis : [];
        const kepSisa = Array.isArray(body?.keputusan_sisa) ? body.keputusan_sisa : [];
        const stmts = [];
        const ringkasan = [];
        const touchedMenuIds = new Set();

        for (const it of kepHabis) {
          const mId = String(it?.menu_id || '').trim();
          const pilih = String(it?.pilih || '').trim().toLowerCase();
          if (!mId) continue;
          const m = menuMap.get(mId);
          if (!m) return json({ ok: false, error: 'Menu tidak ditemukan: ' + mId }, 404);
          if (pilih !== 'buka' && pilih !== 'tetap') {
            return json({ ok: false, error: 'Pilihan habis untuk "' + (m.nama || mId) + '" harus buka atau tetap.' }, 400);
          }
          if (pilih === 'buka') {
            stmts.push(
              env.DB.prepare('UPDATE menus SET ditandai_habis = ?, ditandai_habis_oleh = ?, ditandai_habis_pada = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(0, '', '', now, mId, auth.kode)
            );
            stmts.push(prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'BUKA_HABIS',
              detail: (m.nama || mId) + ' • Buka lagi (semak pagi ' + hariIni + ') • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: 'habis',
              ke: 'tersedia',
              now,
            }));
            touchedMenuIds.add(mId);
            ringkasan.push((m.nama || mId) + ': buka lagi');
          } else {
            ringkasan.push((m.nama || mId) + ': tetap habis');
          }
        }

        for (const it of kepSisa) {
          const mId = String(it?.menu_id || '').trim();
          const pilih = String(it?.pilih || '').trim().toLowerCase();
          if (!mId) continue;
          const m = menuMap.get(mId);
          if (!m) return json({ ok: false, error: 'Menu tidak ditemukan: ' + mId }, 404);
          if (String(m.cara_stok || '').trim().toLowerCase() !== 'porsi') {
            return json({ ok: false, error: 'Keputusan sisa hanya untuk menu kira porsi: ' + (m.nama || mId) }, 400);
          }
          const stokSebelum = Number(m.stok) || 0;
          if (pilih === 'jual') {
            ringkasan.push((m.nama || mId) + ': masih bisa jual (' + stokSebelum + ')');
          } else if (pilih === 'buang') {
            const qtyBuang = Math.max(0, stokSebelum);
            stmts.push(
              env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(0, now, mId, auth.kode)
            );
            stmts.push(preparePergerakanStok(env, {
              kedai: auth.kode,
              menuId: mId,
              jenis: 'penyesuaian',
              qty: -qtyBuang,
              stokSebelum,
              stokSesudah: 0,
              sebab: 'Buang pagi (' + hariIni + ')',
              refJenis: 'buang_pagi',
              refId: mId,
              olehRole: actorRole,
              olehNama: actorNama,
              now,
            }));
            stmts.push(prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'BUANG_PAGI',
              detail: (m.nama || mId) + ' • buang sisa pagi=' + qtyBuang + ' (stok ' + stokSebelum + '→0) • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: String(stokSebelum),
              ke: '0',
              now,
            }));
            touchedMenuIds.add(mId);
            ringkasan.push((m.nama || mId) + ': buang ' + qtyBuang);
          } else if (pilih === 'betulkan') {
            const rawBaru = it?.stok_baru;
            const numBaru = Number(rawBaru);
            if (rawBaru === undefined || rawBaru === null || String(rawBaru).trim() === '' || !Number.isFinite(numBaru) || numBaru < 0 || Math.floor(numBaru) !== numBaru) {
              return json({ ok: false, error: 'stok_baru untuk "' + (m.nama || mId) + '" harus bilangan bulat >= 0.' }, 400);
            }
            const baruInt = Math.floor(numBaru);
            const delta = baruInt - stokSebelum;
            if (delta === 0) {
              stmts.push(prepareLogStok(env, {
                kedai: auth.kode,
                aksi: 'PENGESAHAN_STOK',
                detail: (m.nama || mId) + ' • Pengesahan kira fizikal=' + stokSebelum + ' (semak pagi ' + hariIni + ') • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
                oleh: olehStr,
                dari: String(stokSebelum),
                ke: String(baruInt),
                now,
              }));
              ringkasan.push((m.nama || mId) + ': disahkan ' + baruInt);
            } else {
              const selisihStr = delta > 0 ? ('+' + delta) : String(delta);
              stmts.push(
                env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                  .bind(baruInt, now, mId, auth.kode)
              );
              stmts.push(preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId: mId,
                jenis: 'penyesuaian',
                qty: delta,
                stokSebelum,
                stokSesudah: baruInt,
                sebab: 'Betulkan semak pagi (' + hariIni + ')',
                refJenis: 'selisih_fizikal',
                refId: mId,
                olehRole: actorRole,
                olehNama: actorNama,
                now,
              }));
              stmts.push(prepareLogStok(env, {
                kedai: auth.kode,
                aksi: 'SELISIH_STOK',
                detail: (m.nama || mId) + ' • sebelum=' + stokSebelum + ' sesudah=' + baruInt + ' selisih=' + selisihStr + ' (semak pagi ' + hariIni + ') • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
                oleh: olehStr,
                dari: String(stokSebelum),
                ke: String(baruInt),
                now,
              }));
              touchedMenuIds.add(mId);
              ringkasan.push((m.nama || mId) + ': betulkan ' + stokSebelum + '→' + baruInt);
            }
          } else {
            return json({ ok: false, error: 'Pilihan sisa untuk "' + (m.nama || mId) + '" tidak valid.' }, 400);
          }
        }

        const markerVal = JSON.stringify({ tanggal: hariIni, status: 'selesai', oleh: olehStr, pada: now });
        stmts.push(
          existingMarker && existingMarker.id
            ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(markerVal, now, existingMarker.id)
            : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(makeRowIdSafe(), settingsKey, markerVal, now, now)
        );
        stmts.push(prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'SEMAK_PAGI_SELESAI',
          detail: ('Semak pagi ' + hariIni + ' • ' + (ringkasan.join('; ') || 'tanpa perubahan') + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now).slice(0, 255),
          oleh: olehStr,
          dari: hariIni,
          ke: 'selesai',
          now,
        }));
        await env.DB.batch(stmts);

        let versiMenu = null;
        if (touchedMenuIds.size > 0) {
          versiMenu = await bumpShopMenuVersion(env, auth.kode);
          const [allMenusNow, allRincianNow, allBahanNow] = await Promise.all([
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          const infoMapNow = hitungInfoResepMenu(allMenusNow, allRincianNow, allBahanNow);
          const menuByIdNow = new Map(allMenusNow.map((m) => [m.id, m]));
          for (const mid of touchedMenuIds) {
            const upd = menuByIdNow.get(mid);
            if (!upd) continue;
            const info = String(upd.cara_stok || '').trim().toLowerCase() === 'resep'
              ? (infoMapNow.get(mid) || { dari_bahan: true, cukup_porsi: 0, pembatas: [], berbagi: false, berbagi_bahan: [] })
              : null;
            broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', upd, { info, versiMenu });
          }
        }
        return json({ ok: true, status: 'selesai', tanggal: hariIni, zona_waktu: tz, ringkasan, versi_menu: versiMenu });
      }

      // STOK RUANG BOS (/api/stok/*) — khusus role bos
      if (path === '/api/stok/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [rawMenus, rawRincian, rawBahan] = await Promise.all([
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const rincianCountMap = new Map();
        for (const r of rawRincian) {
          rincianCountMap.set(r.menu_id, (rincianCountMap.get(r.menu_id) || 0) + 1);
        }
        const infoMap = hitungInfoResepMenu(rawMenus, rawRincian, rawBahan);
        const rows = rawMenus
          .map((m) => {
            const cara = m.cara_stok === 'resep' ? 'resep' : 'porsi';
            const base = {
              id: m.id,
              $id: m.id,
              nama: String(m.nama || ''),
              cara_stok: cara,
              stok: cara === 'resep' ? null : (Number(m.stok) || 0),
              tampil_sisa_katalog: (cara === 'porsi' && Number(m.tampil_sisa_katalog) === 1) ? 1 : 0,
              aktif: m.aktif !== undefined ? (m.aktif === true || Number(m.aktif) === 1) : true,
              dari_bahan: (rincianCountMap.get(m.id) || 0) > 0,
              jumlah_bahan: rincianCountMap.get(m.id) || 0,
            };
            if (cara === 'resep') {
              const info = infoMap.get(m.id);
              return {
                ...base,
                cukup_porsi: info ? info.cukup_porsi : null,
                pembatas: info ? info.pembatas : [],
                berbagi: info ? info.berbagi : false,
                berbagi_bahan: info ? info.berbagi_bahan : [],
              };
            }
            return base;
          })
          .sort((a, b) => {
            const sa = a.cara_stok === 'resep' ? (a.cukup_porsi ?? 0) : a.stok;
            const sb = b.cara_stok === 'resep' ? (b.cukup_porsi ?? 0) : b.stok;
            if (sa !== sb) return sa - sb;
            return a.nama.localeCompare(b.nama);
          });
        return json({ ok: true, rows });
      }
      if (path === '/api/stok/tambah' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const rawJumlah = body?.jumlah;
        const jumlahNum = Number(rawJumlah);
        if (rawJumlah === undefined || rawJumlah === null || String(rawJumlah).trim() === '' || !Number.isFinite(jumlahNum) || jumlahNum <= 0 || Math.floor(jumlahNum) !== jumlahNum) {
          return json({ ok: false, error: 'Jumlah tambah stok harus bilangan bulat lebih dari 0.' }, 400);
        }
        const jumlahInt = Math.floor(jumlahNum);
        const existing = await getD1RowById(env, 'menus', menuId);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (String(existing.cara_stok || '').trim().toLowerCase() === 'resep') {
          return json({ ok: false, error: 'Stok menu ini mengikuti bahan dan tidak bisa diubah manual.' }, 400);
        }
        const stokSebelum = Number(existing.stok) || 0;
        const stokSesudah = stokSebelum + jumlahInt;
        const sebab = String(body?.sebab || '').trim();
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const updateStmt = env.DB.prepare('UPDATE menus SET stok = stok + ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(jumlahInt, now, menuId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId,
          jenis: 'masuk',
          qty: jumlahInt,
          stokSebelum,
          stokSesudah,
          sebab,
          refJenis: 'menu',
          refId: menuId,
          olehRole: actor.oleh_role,
          olehNama: actor.oleh_nama,
          now,
        });
        await env.DB.batch([updateStmt, psStmt]);
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { versiMenu });
        return json({ ok: true, stok_baru: Number(updated?.stok ?? stokSesudah), row: maskMenuForRole(updated, auth.role), versi_menu: versiMenu });
      }
      if (path === '/api/stok/atur' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const rawStokBaru = body?.stok_baru;
        const stokBaruNum = Number(rawStokBaru);
        if (rawStokBaru === undefined || rawStokBaru === null || String(rawStokBaru).trim() === '' || !Number.isFinite(stokBaruNum) || stokBaruNum < 0 || Math.floor(stokBaruNum) !== stokBaruNum) {
          return json({ ok: false, error: 'stok_baru tidak boleh negatif dan harus bilangan bulat.' }, 400);
        }
        const sebab = String(body?.sebab || '').trim();
        if (!sebab) return json({ ok: false, error: 'Sebab wajib diisi untuk pengaturan stok.' }, 400);
        const existing = await getD1RowById(env, 'menus', menuId);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (String(existing.cara_stok || '').trim().toLowerCase() === 'resep') {
          return json({ ok: false, error: 'Stok menu ini mengikuti bahan dan tidak bisa diubah manual.' }, 400);
        }
        const stokSebelum = Number(existing.stok) || 0;
        const stokBaruInt = Math.floor(stokBaruNum);
        const delta = stokBaruInt - stokSebelum;
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        if (delta === 0) {
          const detailPengesahan = (existing.nama || menuId) + ' • Pengesahan kira fizikal=' + stokSebelum + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
          const logStmt = prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'PENGESAHAN_STOK',
            detail: detailPengesahan,
            oleh: olehStr,
            dari: String(stokSebelum),
            ke: String(stokBaruInt),
            now,
          });
          await logStmt.run();
          return json({ ok: true, stok_baru: stokSebelum, delta: 0, disahkan: true, row: existing });
        }
        const updateStmt = env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(stokBaruInt, now, menuId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId,
          jenis: 'penyesuaian',
          qty: delta,
          stokSebelum,
          stokSesudah: stokBaruInt,
          sebab,
          refJenis: 'selisih_fizikal',
          refId: menuId,
          olehRole: actorRole,
          olehNama: actorNama,
          now,
        });
        const selisihStr = delta > 0 ? ('+' + delta) : String(delta);
        const logDetail = (existing.nama || menuId) + ' • sebelum=' + stokSebelum + ' sesudah=' + stokBaruInt + ' selisih=' + selisihStr + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'SELISIH_STOK',
          detail: logDetail,
          oleh: olehStr,
          dari: String(stokSebelum),
          ke: String(stokBaruInt),
          now,
        });
        await env.DB.batch([updateStmt, psStmt, logStmt]);
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { versiMenu });
        return json({ ok: true, stok_baru: Number(updated?.stok ?? stokBaruInt), delta, row: maskMenuForRole(updated, auth.role), versi_menu: versiMenu });
      }
      if (path === '/api/stok/riwayat' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rawBatas = Number(body?.batas);
        const batas = (Number.isFinite(rawBatas) && rawBatas > 0) ? Math.min(100, Math.floor(rawBatas)) : 50;
        const menuIdFilter = String(body?.menu_id || '').trim();
        const bahanIdFilter = String(body?.bahan_id || '').trim();
        const where = ['kedai = ?'];
        const params = [auth.kode];
        if (menuIdFilter) {
          where.push('menu_id = ?');
          params.push(menuIdFilter);
        }
        if (bahanIdFilter) {
          where.push('bahan_id = ?');
          params.push(bahanIdFilter);
        }
        const [movRows, menuRows, bahanRows] = await Promise.all([
          d1All(env, 'pergerakan_stok', 'SELECT * FROM pergerakan_stok WHERE ' + where.join(' AND ') + ' ORDER BY created_at DESC, rowid DESC LIMIT ' + batas, params),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const menuNameMap = new Map(menuRows.map((m) => [m.id, String(m.nama || '')]));
        const bahanMap = new Map(bahanRows.map((b) => [b.id, b]));
        const rows = movRows.map((r) => {
          const bId = r.bahan_id || '';
          const bObj = bId ? bahanMap.get(bId) : null;
          return {
            id: r.id,
            $id: r.id,
            menu_id: r.menu_id || '',
            nama_menu: menuNameMap.get(r.menu_id || '') || '',
            bahan_id: bId,
            nama_bahan: bObj ? String(bObj.nama || '') : '',
            satuan_bahan: bObj ? String(bObj.satuan || '') : '',
            is_bahan: Boolean(bId),
            jenis: r.jenis || '',
            qty: roundQty(r.qty),
            stok_sebelum: roundQty(r.stok_sebelum),
            stok_sesudah: roundQty(r.stok_sesudah),
            sebab: r.sebab || '',
            ref_jenis: r.ref_jenis || '',
            ref_id: r.ref_id || '',
            oleh_role: r.oleh_role || '',
            oleh_nama: r.oleh_nama || '',
            created_at: r.created_at || '',
          };
        });
        return json({ ok: true, rows });
      }

      // BAHAN BAKU (/api/bahan/*) — bos penuh, dapur daftar minimal & kurang bahan
      if (path === '/api/bahan/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rawBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
        if (auth.role === 'dapur') {
          const rows = rawBahan
            .map((b) => {
              const id = b.id || b.$id || '';
              return {
                id,
                $id: id,
                nama: String(b.nama || ''),
                satuan: String(b.satuan || ''),
              };
            })
            .sort((a, b) => a.nama.localeCompare(b.nama));
          return json({ ok: true, rows });
        }
        const rows = rawBahan
          .map(formatBahanRow)
          .sort((a, b) => a.nama.localeCompare(b.nama));
        return json({ ok: true, rows });
      }
      if (path === '/api/bahan/buat' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const nama = String(body?.nama || '').trim().slice(0, 120);
        if (!nama) return json({ ok: false, error: 'Nama bahan wajib diisi.' }, 400);
        const satuan = normalisasiSatuan(body?.satuan);
        if (!satuan) {
          return json({
            ok: false,
            error: 'Satuan bahan tidak valid. Pilih salah satu: ' + SATUAN_BAHAN_LIST.join(', ') + '.',
          }, 400);
        }
        const stokAwal = (body?.stok_awal === undefined || body?.stok_awal === null || String(body.stok_awal).trim() === '')
          ? 0
          : parseNonNegReal(body.stok_awal);
        if (stokAwal === null) return json({ ok: false, error: 'stok_awal tidak boleh negatif dan harus angka valid.' }, 400);
        const hb = parseOptionalHargaBeli(body?.harga_beli);
        if (!hb.ok) return json({ ok: false, error: 'harga_beli tidak valid.' }, 400);
        const dup = await d1First(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ? AND LOWER(nama) = ? LIMIT 1', [auth.kode, nama.toLowerCase()]);
        if (dup) return json({ ok: false, error: 'Nama bahan "' + nama + '" sudah ada di kedai ini.' }, 409);
        const rid = makeRowIdSafe(body?.rowId);
        const now = new Date().toISOString();
        if (stokAwal > 0) {
          const actor = getActorFromAuth(auth, 'BOS');
          const insStmt = env.DB.prepare(
            'INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(rid, auth.kode, nama, satuan, stokAwal, hb.value, now, now);
          const psStmt = preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId: null,
            bahanId: rid,
            jenis: 'awal',
            qty: stokAwal,
            stokSebelum: 0,
            stokSesudah: stokAwal,
            sebab: String(body?.sebab || '').trim(),
            refJenis: 'bahan',
            refId: rid,
            olehRole: actor.oleh_role,
            olehNama: actor.oleh_nama,
            now,
          });
          await env.DB.batch([insStmt, psStmt]);
        } else {
          await d1Run(
            env,
            'INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, auth.kode, nama, satuan, stokAwal, hb.value, now, now]
          );
        }
        const created = await getD1RowById(env, 'bahan', rid);
        return json({ ok: true, row: formatBahanRow(created) });
      }
      if (path === '/api/bahan/tambah' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const jumlah = parsePosReal(body?.jumlah);
        if (jumlah === null) return json({ ok: false, error: 'Jumlah tambah bahan harus lebih dari 0.' }, 400);
        const hasHargaBeli = body?.harga_beli !== undefined && body?.harga_beli !== null && String(body.harga_beli).trim() !== '';
        const hb = hasHargaBeli ? parseOptionalHargaBeli(body.harga_beli) : { ok: true, value: null };
        if (!hb.ok) return json({ ok: false, error: 'harga_beli tidak valid.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (body?.satuan !== undefined && String(body.satuan).trim() !== '') {
          const reqSat = normalisasiSatuan(body.satuan);
          const curSat = normalisasiSatuan(existing.satuan);
          if (!reqSat || reqSat !== curSat) {
            return json({ ok: false, error: 'Satuan bahan sudah terkunci dan tidak bisa diubah.' }, 400);
          }
        }
        const stokSebelum = roundQty(existing.stok);
        const curSat = normalisasiSatuan(existing.satuan);
        let stokSesudah = roundQty(stokSebelum + jumlah);
        if (curSat) {
          const sb = keBasisSatuan(stokSebelum, curSat);
          const jb = keBasisSatuan(jumlah, curSat);
          if (sb !== null && jb !== null) stokSesudah = dariBasisSatuan(sb + jb, curSat);
        } else {
          const ss = decimalToScaledBigInt(stokSebelum);
          const js = decimalToScaledBigInt(jumlah);
          if (ss !== null && js !== null) stokSesudah = scaledBigIntToNumber(ss + js, 1);
        }
        const sebab = String(body?.sebab || '').trim();
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const updStmt = hasHargaBeli
          ? env.DB.prepare('UPDATE bahan SET stok = ?, harga_beli = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind(stokSesudah, hb.value, now, bahanId, auth.kode)
          : env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind(stokSesudah, now, bahanId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId: null,
          bahanId,
          jenis: 'masuk',
          qty: jumlah,
          stokSebelum,
          stokSesudah,
          sebab,
          refJenis: 'bahan',
          refId: bahanId,
          olehRole: actor.oleh_role,
          olehNama: actor.oleh_nama,
          now,
        });
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, new Map([[bahanId, stokSesudah]]));
        await env.DB.batch([updStmt, psStmt, ...recalc.stmts]);
        const updated = await getD1RowById(env, 'bahan', bahanId);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        return json({
          ok: true,
          stok_baru: roundQty(updated?.stok ?? stokSesudah),
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({ menu_id: u.menu_id, nama: u.nama, stok_sebelum: u.stok_sebelum, stok_sesudah: u.stok_sesudah })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/kurang' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const jumlah = parsePosReal(body?.jumlah);
        if (jumlah === null) return json({ ok: false, error: 'Jumlah kurang bahan harus lebih dari 0.' }, 400);
        const alasan = normalisasiAlasanKurangBahan(body?.alasan);
        if (!alasan) {
          return json({
            ok: false,
            error: 'Alasan wajib dipilih: ' + ALASAN_KURANG_BAHAN_LIST.join(', ') + '.',
          }, 400);
        }
        const catatan = String(body?.catatan || body?.sebab || '').trim().slice(0, 120);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const stokSebelum = roundQty(existing.stok);
        const curSat = normalisasiSatuan(existing.satuan);
        let stokSesudah = roundQty(stokSebelum - jumlah);
        if (curSat) {
          const sb = keBasisSatuan(stokSebelum, curSat);
          const jb = keBasisSatuan(jumlah, curSat);
          if (sb !== null && jb !== null) stokSesudah = dariBasisSatuan(sb - jb, curSat);
        } else {
          const ss = decimalToScaledBigInt(stokSebelum);
          const js = decimalToScaledBigInt(jumlah);
          if (ss !== null && js !== null) stokSesudah = scaledBigIntToNumber(ss - js, 1);
        }
        const sebabText = catatan ? (alasan + ' • ' + catatan) : alasan;
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, auth.role === 'bos' ? 'BOS' : 'Dapur');
        const actorNama = String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        const updStmt = env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(stokSesudah, now, bahanId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId: null,
          bahanId,
          jenis: 'penyesuaian',
          qty: -jumlah,
          stokSebelum,
          stokSesudah,
          sebab: sebabText,
          refJenis: 'kurang_bahan',
          refId: bahanId,
          olehRole: actorRole,
          olehNama: actorNama,
          now,
        });
        const satLabel = existing.satuan ? (' ' + existing.satuan) : '';
        const logDetail = (existing.nama || bahanId) + ' • -' + jumlah + satLabel + ' • ' + sebabText
          + ' • sebelum=' + stokSebelum + ' sesudah=' + stokSesudah
          + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'KURANG_BAHAN',
          detail: logDetail,
          oleh: olehStr,
          dari: String(stokSebelum),
          ke: String(stokSesudah),
          now,
        });
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, new Map([[bahanId, stokSesudah]]));
        await env.DB.batch([updStmt, psStmt, logStmt, ...recalc.stmts]);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        if (auth.role === 'dapur') {
          return json({
            ok: true,
            bahan_id: bahanId,
            nama: String(existing.nama || ''),
            satuan: String(existing.satuan || ''),
            jumlah,
            alasan,
            ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
          });
        }
        const updated = await getD1RowById(env, 'bahan', bahanId);
        return json({
          ok: true,
          stok_sebelum: stokSebelum,
          stok_sesudah: roundQty(updated?.stok ?? stokSesudah),
          stok_baru: roundQty(updated?.stok ?? stokSesudah),
          alasan,
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({ menu_id: u.menu_id, nama: u.nama, stok_sebelum: u.stok_sebelum, stok_sesudah: u.stok_sesudah })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/atur' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const stokBaru = parseNonNegReal(body?.stok_baru);
        if (stokBaru === null) return json({ ok: false, error: 'stok_baru tidak boleh negatif dan harus angka valid.' }, 400);
        const sebab = String(body?.sebab || '').trim();
        if (!sebab) return json({ ok: false, error: 'Sebab wajib diisi untuk pengaturan stok bahan.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (body?.satuan !== undefined && String(body.satuan).trim() !== '') {
          const reqSat = normalisasiSatuan(body.satuan);
          const curSat = normalisasiSatuan(existing.satuan);
          if (!reqSat || reqSat !== curSat) {
            return json({ ok: false, error: 'Satuan bahan sudah terkunci dan tidak bisa diubah.' }, 400);
          }
        }
        const stokSebelum = roundQty(existing.stok);
        const curSat = normalisasiSatuan(existing.satuan);
        let delta = roundQty(stokBaru - stokSebelum);
        if (curSat) {
          const nb = keBasisSatuan(stokBaru, curSat);
          const ob = keBasisSatuan(stokSebelum, curSat);
          if (nb !== null && ob !== null) delta = dariBasisSatuan(nb - ob, curSat);
        } else {
          const ns = decimalToScaledBigInt(stokBaru);
          const os = decimalToScaledBigInt(stokSebelum);
          if (ns !== null && os !== null) delta = scaledBigIntToNumber(ns - os, 1);
        }
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        const satLabel = existing.satuan ? (' ' + existing.satuan) : '';
        if (delta === 0) {
          const detailPengesahan = (existing.nama || bahanId) + ' • Pengesahan kira fizikal=' + stokSebelum + satLabel + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
          const logStmt = prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'PENGESAHAN_STOK',
            detail: detailPengesahan,
            oleh: olehStr,
            dari: String(stokSebelum),
            ke: String(stokBaru),
            now,
          });
          await logStmt.run();
          return json({ ok: true, stok_baru: stokSebelum, delta: 0, disahkan: true, row: formatBahanRow(existing), menu_diperbarui: [] });
        }
        const updStmt = env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(stokBaru, now, bahanId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId: null,
          bahanId,
          jenis: 'penyesuaian',
          qty: delta,
          stokSebelum,
          stokSesudah: stokBaru,
          sebab,
          refJenis: 'selisih_fizikal',
          refId: bahanId,
          olehRole: actorRole,
          olehNama: actorNama,
          now,
        });
        const selisihStr = delta > 0 ? ('+' + delta) : String(delta);
        const logDetail = (existing.nama || bahanId) + ' • sebelum=' + stokSebelum + satLabel + ' sesudah=' + stokBaru + satLabel + ' selisih=' + selisihStr + satLabel + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'SELISIH_STOK',
          detail: logDetail,
          oleh: olehStr,
          dari: String(stokSebelum),
          ke: String(stokBaru),
          now,
        });
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, new Map([[bahanId, stokBaru]]));
        await env.DB.batch([updStmt, psStmt, logStmt, ...recalc.stmts]);
        const updated = await getD1RowById(env, 'bahan', bahanId);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        return json({
          ok: true,
          stok_baru: roundQty(updated?.stok ?? stokBaru),
          delta,
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({ menu_id: u.menu_id, nama: u.nama, stok_sebelum: u.stok_sebelum, stok_sesudah: u.stok_sesudah })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/hapus' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const usedRows = await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND bahan_id = ?', [auth.kode, bahanId]);
        if (usedRows.length > 0) {
          const allMenus = await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]);
          const menuMap = new Map(allMenus.map((m) => [m.id, String(m.nama || '')]));
          const menuNames = Array.from(new Set(usedRows.map((r) => menuMap.get(r.menu_id) || r.menu_id))).sort((a, b) => a.localeCompare(b));
          return json({
            ok: false,
            inUse: true,
            menu_names: menuNames,
            error: 'Bahan "' + existing.nama + '" masih dipakai oleh menu: ' + menuNames.join(', ') + '.',
          }, 409);
        }
        await d1Run(env, 'DELETE FROM bahan WHERE id = ? AND kedai = ?', [bahanId, auth.kode]);
        return json({ ok: true, id: bahanId });
      }

      // RINCIAN MENU (/api/rincian/*) — khusus role bos
      if (path === '/api/rincian/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const menuRow = await getD1RowById(env, 'menus', menuId);
        if (!menuRow) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(menuRow.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const [rincianRows, bahanRows, allMenus, allRincian] = await Promise.all([
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
        ]);
        const bahanMap = new Map(bahanRows.map((b) => [b.id, b]));
        const rows = rincianRows
          .map((r) => {
            const b = bahanMap.get(r.bahan_id);
            const satBahan = b ? String(b.satuan || '') : '';
            const satRincian = String(r.satuan || '') || satBahan;
            return {
              id: r.id,
              $id: r.id,
              menu_id: r.menu_id,
              bahan_id: r.bahan_id,
              nama_bahan: b ? String(b.nama || '') : '',
              satuan: satRincian,
              satuan_bahan: satBahan,
              qty: roundQty(r.qty),
              stok_bahan: b ? roundQty(b.stok) : 0,
            };
          })
          .sort((a, b) => a.nama_bahan.localeCompare(b.nama_bahan));
        const detail = hitungDetailPorsiDariRincian(rows, bahanMap);
        const infoMap = hitungInfoResepMenu(allMenus, allRincian, bahanRows);
        const info = infoMap.get(menuId);
        return json({
          ok: true,
          menu_id: menuId,
          nama_menu: String(menuRow.nama || ''),
          porsi_tersedia: detail ? detail.porsi : null,
          pembatas: detail ? detail.pembatas : [],
          berbagi: info ? info.berbagi : false,
          berbagi_bahan: info ? info.berbagi_bahan : [],
          rows,
        });
      }
      if (path === '/api/rincian/atur' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        if (!Array.isArray(body?.rincian)) return json({ ok: false, error: 'rincian harus berupa array.' }, 400);
        const menuRow = await getD1RowById(env, 'menus', menuId);
        if (!menuRow) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(menuRow.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const caraStokMenu = String(menuRow.cara_stok ?? '').trim().toLowerCase();
        if (caraStokMenu !== 'resep') {
          return json({
            ok: false,
            error: caraStokMenu === 'porsi'
              ? 'Menu kira porsi tidak boleh memiliki rincian bahan.'
              : 'Cara hitung stok menu tidak valid; rincian hanya untuk menu kira resep.',
          }, 400);
        }

        const [oldRincian, allBahan] = await Promise.all([
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const bahanMap = new Map(allBahan.map((b) => [b.id, b]));

        const seen = new Set();
        const cleanItems = [];
        for (const item of body.rincian) {
          const bId = String(item?.bahan_id || '').trim();
          if (!bId) return json({ ok: false, error: 'bahan_id pada setiap baris rincian wajib diisi.' }, 400);
          if (seen.has(bId)) return json({ ok: false, error: 'Bahan tidak boleh dobel dalam satu rincian menu.' }, 400);
          const qtyVal = parsePosReal(item?.qty);
          if (qtyVal === null) return json({ ok: false, error: 'qty rincian harus lebih dari 0.' }, 400);
          if (!bahanMap.has(bId)) {
            const otherBahan = await getD1RowById(env, 'bahan', bId);
            if (otherBahan) return json({ ok: false, error: 'Akses ditolak: bahan milik kedai lain.' }, 403);
            return json({ ok: false, error: 'Bahan tidak ditemukan di kedai ini: ' + bId }, 404);
          }
          const bObj = bahanMap.get(bId);
          const bSat = normalisasiSatuan(bObj.satuan);
          let rSat = '';
          if (item?.satuan !== undefined && String(item.satuan).trim() !== '') {
            rSat = normalisasiSatuan(item.satuan);
            if (!rSat) {
              return json({
                ok: false,
                error: 'Satuan rincian tidak valid. Pilih salah satu: ' + SATUAN_BAHAN_LIST.join(', ') + '.',
              }, 400);
            }
          } else {
            rSat = bSat;
          }
          if (!bSat || !rSat || !satuanSekeluarga(bSat, rSat)) {
            return json({
              ok: false,
              error: 'Satuan "' + (rSat || item?.satuan || '') + '" tidak sekeluarga dengan satuan bahan "' + String(bObj.satuan || '') + '".',
            }, 400);
          }
          seen.add(bId);
          cleanItems.push({ bahan_id: bId, qty: qtyVal, satuan: rSat, bahan: bObj });
        }

        const wasBerincian = oldRincian.length > 0;
        const nowBerincian = cleanItems.length > 0;
        const stokLama = wasBerincian
          ? (hitungPorsiDariRincian(oldRincian, bahanMap) ?? 0)
          : Math.max(0, Number(menuRow.stok) || 0);
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const stmts = [
          env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, menuId),
        ];
        for (const it of cleanItems) {
          const rId = makeRowIdSafe();
          stmts.push(
            env.DB.prepare(
              'INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(rId, auth.kode, menuId, it.bahan_id, it.qty, it.satuan, now, now)
          );
        }

        let stokBaru = stokLama;
        if (nowBerincian) {
          stokBaru = hitungPorsiDariRincian(cleanItems, bahanMap);
          const delta = stokBaru - stokLama;
          // Tahap 4: jangan timpa kolom menus.stok untuk menu resep agar stok porsi lama tetap utuh.
          if (!wasBerincian && delta !== 0) {
            stmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId,
                bahanId: null,
                jenis: 'penyesuaian',
                qty: delta,
                stokSebelum: stokLama,
                stokSesudah: stokBaru,
                sebab: 'Pasang rincian',
                refJenis: 'rincian',
                refId: menuId,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
          } else if (wasBerincian && delta !== 0) {
            stmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId,
                bahanId: null,
                jenis: 'penyesuaian',
                qty: delta,
                stokSebelum: stokLama,
                stokSesudah: stokBaru,
                sebab: 'Ubah rincian',
                refJenis: 'rincian',
                refId: menuId,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
          }
        } else if (wasBerincian) {
          const porsiAkhir = hitungPorsiDariRincian(oldRincian, bahanMap);
          stokBaru = porsiAkhir !== null ? porsiAkhir : stokLama;
          const delta = stokBaru - stokLama;
          stmts.push(
            preparePergerakanStok(env, {
              kedai: auth.kode,
              menuId,
              bahanId: null,
              jenis: 'penyesuaian',
              qty: delta,
              stokSebelum: stokLama,
              stokSesudah: stokBaru,
              sebab: 'Lepas rincian',
              refJenis: 'rincian',
              refId: menuId,
              olehRole: actor.oleh_role,
              olehNama: actor.oleh_nama,
              now,
            })
          );
        }

        await env.DB.batch(stmts);
        const [updatedMenu, savedRincian, versiMenu, allMenus, allRincian] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]),
          bumpShopMenuVersion(env, auth.kode),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
        ]);
        const detailOut = nowBerincian ? hitungDetailPorsiDariRincian(savedRincian, bahanMap) : null;
        const infoMap = hitungInfoResepMenu(allMenus, allRincian, allBahan);
        const info = infoMap.get(menuId);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedMenu, {
          info: nowBerincian ? info : null,
          cukupPorsi: stokBaru,
          versiMenu,
        });
        const rincianOut = savedRincian
          .map((r) => {
            const b = bahanMap.get(r.bahan_id);
            const satBahan = b ? String(b.satuan || '') : '';
            const satRincian = String(r.satuan || '') || satBahan;
            return {
              id: r.id,
              $id: r.id,
              menu_id: r.menu_id,
              bahan_id: r.bahan_id,
              nama_bahan: b ? String(b.nama || '') : '',
              satuan: satRincian,
              satuan_bahan: satBahan,
              qty: roundQty(r.qty),
              stok_bahan: b ? roundQty(b.stok) : 0,
            };
          })
          .sort((a, b) => a.nama_bahan.localeCompare(b.nama_bahan));
        return json({
          ok: true,
          menu_id: menuId,
          stok_baru: stokBaru,
          dari_bahan: nowBerincian,
          pembatas: detailOut ? detailOut.pembatas : [],
          berbagi: info ? info.berbagi : false,
          berbagi_bahan: info ? info.berbagi_bahan : [],
          rincian: rincianOut,
          versi_menu: versiMenu,
        });
      }

      // MESIN GROW (/api/grow/ringkasan) — khusus role bos, hanya membaca
      if (path === '/api/grow/ringkasan' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);

        const { payload } = await computeGrowRingkasan(env, auth.kode);
        return json(payload);
      }

      // MESIN GROW SARAN (/api/grow/saran/*) — khusus role bos, daftar putih ketat
      if (path === '/api/grow/saran/buat' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const nowMs = Date.now();
        const [{ detail }] = await Promise.all([
          computeGrowRingkasan(env, auth.kode),
        ]);
        const kandidat = buildGrowSaranKandidat(detail);
        const { dibuat, dilewati, rows: createdRows } = await insertGrowSaranCandidates(env, auth.kode, kandidat, 'aturan', nowMs);
        return json({ ok: true, dibuat, dilewati, rows: createdRows });
      }

      if (path === '/api/grow/saran/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const [baruRaw, riwayatRaw, menuRows] = await Promise.all([
          d1All(env, 'grow_saran', "SELECT * FROM grow_saran WHERE kedai = ? AND status = 'baru' ORDER BY dibuat_pada DESC, rowid DESC", [auth.kode]),
          d1All(env, 'grow_saran', "SELECT * FROM grow_saran WHERE kedai = ? AND status IN ('diterima', 'diabaikan', 'selesai') ORDER BY diputuskan_pada DESC, rowid DESC LIMIT 10", [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
        ]);
        const menuNameMap = new Map();
        for (const m of menuRows) menuNameMap.set(String(m.id || ''), String(m.nama || ''));
        return json({
          ok: true,
          baru: baruRaw.map((r) => formatGrowSaranRow(r, menuNameMap)),
          riwayat: riwayatRaw.map((r) => formatGrowSaranRow(r, menuNameMap)),
        });
      }

      if (path === '/api/grow/saran/terima' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const saranId = String(body?.saran_id || body?.id || '').trim();
        if (!saranId) return json({ ok: false, error: 'saran_id wajib diisi.' }, 400);
        const saran = await getD1RowById(env, 'grow_saran', saranId);
        if (!saran) return json({ ok: false, error: 'Saran tidak ditemukan.' }, 404);
        if (String(saran.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        if (String(saran.status || '') !== 'baru') {
          return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
        }

        // Periksa dua kali: jangan pernah percaya isi kolom aksi di tabel
        const parsedAksi = parseGrowAksiSafe(saran.aksi);
        const check = validateGrowAksi(parsedAksi);
        if (!check.ok) {
          return json({ ok: false, error: check.error }, 400);
        }
        const aksi = check.aksi;
        const actor = getActorFromAuth(auth, 'BOS');
        const now = new Date().toISOString();

        if (aksi.tipe === 'pengingat') {
          const upd = await d1Run(
            env,
            "UPDATE grow_saran SET status = 'selesai', diputuskan_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ? AND status = 'baru'",
            [now, actor.oleh_nama, saranId, auth.kode]
          );
          if (!upd?.meta?.changes) {
            return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
          }
          const tzPeng = await getShopTimezone(env, auth.kode);
          await recordGrowKeputusan(env, {
            kedai: auth.kode,
            sumber_jenis: 'saran',
            referensi_id: saranId,
            tanggal: formatYmdInTz(new Date(now), tzPeng),
            jenis: saran.jenis,
            target_id: saran.target_id,
            aksi_tipe: 'pengingat',
            judul: saran.judul,
            keputusan: 'selesai',
            created_at: now,
          });
          await writeGrowSaranLog(env, ctx, auth, {
            aksi: 'GROW_SARAN_TERIMA',
            detail: `Pengingat selesai: ${saran.judul}`,
            dari: 'baru',
            ke: 'selesai',
            now,
          });
          const updatedSaran = await getD1RowById(env, 'grow_saran', saranId);
          return json({ ok: true, row: formatGrowSaranRow(updatedSaran), efek: { tipe: 'pengingat' } });
        }

        // Aksi menu: diskon_menu atau harga_menu — jalankan lewat jalur yang sama dengan /api/menu/update
        const existingMenu = await getD1RowById(env, 'menus', aksi.menu_id);
        if (!existingMenu) {
          return json({ ok: false, error: 'Menu target tidak ditemukan.' }, 404);
        }
        if (String(existingMenu.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: menu target milik warung lain.' }, 403);
        }

        const isAiSaran = String(saran.sumber || 'aturan') === 'ai';
        const patch = {};
        let logDetail = '';
        let logDari = '';
        let logKe = '';
        if (aksi.tipe === 'diskon_menu') {
          if (isAiSaran && (aksi.diskon < GROW_AI_DISKON_MIN || aksi.diskon > GROW_AI_DISKON_MAX)) {
            return json({ ok: false, error: 'Diskon saran AI di luar batas 5 sampai 50 persen.' }, 400);
          }
          patch.diskon = aksi.diskon;
          const lama = Number(existingMenu.diskon) || 0;
          logDetail = `${existingMenu.nama}: diskon ${lama}% -> ${aksi.diskon}%`;
          logDari = String(lama);
          logKe = String(aksi.diskon);
        } else if (aksi.tipe === 'harga_menu') {
          const lama = Number(existingMenu.harga) || 0;
          if (isAiSaran && (lama <= 0 || aksi.harga < lama * GROW_AI_HARGA_MIN_RATIO - 1e-9 || aksi.harga > lama * GROW_AI_HARGA_MAX_RATIO + 1e-9)) {
            return json({ ok: false, error: 'Harga saran AI di luar batas 70% sampai 130% dari harga sekarang.' }, 400);
          }
          patch.harga = aksi.harga;
          logDetail = `${existingMenu.nama}: harga ${lama} -> ${aksi.harga}`;
          logDari = String(lama);
          logKe = String(aksi.harga);
        }

        const updateSaranStmt = env.DB.prepare(
          "UPDATE grow_saran SET status = 'diterima', diputuskan_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ? AND status = 'baru'"
        ).bind(now, actor.oleh_nama, saranId, auth.kode);

        let updatedMenu = null;
        let versiMenu = null;
        try {
          const res = await applyMenuPatchForBos(env, ctx, auth, aksi.menu_id, patch, {
            now,
            extraBatchStmts: [updateSaranStmt],
          });
          updatedMenu = res.updated;
          versiMenu = res.versiMenu;
        } catch (_) {
          return json({ ok: false, error: 'Gagal menjalankan aksi perubahan menu.' }, 500);
        }

        const tzAcc = await getShopTimezone(env, auth.kode);
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'saran',
          referensi_id: saranId,
          tanggal: formatYmdInTz(new Date(now), tzAcc),
          jenis: saran.jenis,
          target_id: saran.target_id,
          aksi_tipe: aksi.tipe,
          judul: saran.judul,
          keputusan: 'diterima',
          hasil_json: aksi,
          created_at: now,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_SARAN_TERIMA',
          detail: logDetail,
          dari: logDari,
          ke: logKe,
          now,
        });
        const updatedSaran = await getD1RowById(env, 'grow_saran', saranId);
        const nameMap = new Map([[String(existingMenu.id || ''), String((updatedMenu && updatedMenu.nama) || existingMenu.nama || '')]]);
        return json({ ok: true, row: formatGrowSaranRow(updatedSaran, nameMap), menu: updatedMenu, versi_menu: versiMenu });
      }

      if (path === '/api/grow/saran/abaikan' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const saranId = String(body?.saran_id || body?.id || '').trim();
        if (!saranId) return json({ ok: false, error: 'saran_id wajib diisi.' }, 400);
        const saran = await getD1RowById(env, 'grow_saran', saranId);
        if (!saran) return json({ ok: false, error: 'Saran tidak ditemukan.' }, 404);
        if (String(saran.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        if (String(saran.status || '') !== 'baru') {
          return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
        }

        const alasan = String(body?.alasan ?? '').trim().slice(0, 300);
        const actor = getActorFromAuth(auth, 'BOS');
        const now = new Date().toISOString();
        const upd = await d1Run(
          env,
          "UPDATE grow_saran SET status = 'diabaikan', alasan_abaikan = ?, diputuskan_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ? AND status = 'baru'",
          [alasan, now, actor.oleh_nama, saranId, auth.kode]
        );
        if (!upd?.meta?.changes) {
          return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
        }
        const tzRej = await getShopTimezone(env, auth.kode);
        const aksiRej = parseGrowAksiSafe(saran.aksi);
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'saran',
          referensi_id: saranId,
          tanggal: formatYmdInTz(new Date(now), tzRej),
          jenis: saran.jenis,
          target_id: saran.target_id,
          aksi_tipe: aksiRej?.tipe || '',
          judul: saran.judul,
          keputusan: 'diabaikan',
          alasan,
          created_at: now,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_SARAN_ABAIKAN',
          detail: alasan ? `${saran.judul} (${alasan})` : saran.judul,
          dari: 'baru',
          ke: 'diabaikan',
          now,
        });
        const updatedSaran = await getD1RowById(env, 'grow_saran', saranId);
        return json({ ok: true, row: formatGrowSaranRow(updatedSaran) });
      }

      // MESIN GROW BRIEFING & BAHASA (/api/grow/briefing*, /api/grow/bahasa) — khusus role bos
      if (path === '/api/grow/bahasa' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        const rawBahasa = String(body?.bahasa || '').trim().toLowerCase();
        if (!GROW_ALLOWED_BAHASA.includes(rawBahasa)) {
          return json({ ok: false, error: 'Bahasa harus salah satu dari: ms, id, en.' }, 400);
        }
        const saved = await setShopBahasa(env, auth.kode, rawBahasa);
        return json({ ok: true, bahasa: saved });
      }

      if (path === '/api/grow/briefing' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        let bahasa;
        if (GROW_ALLOWED_BAHASA.includes(reqBahasa)) {
          bahasa = await setShopBahasa(env, auth.kode, reqBahasa);
        } else {
          bahasa = await getShopBahasa(env, auth.kode);
        }

        const tz = await getShopTimezone(env, auth.kode);
        const stats = await computeGrowSalesDayStats(env, auth.kode, new Date(), tz);
        const modeAwal = stats.distinctDays < GROW_MIN_SALES_DAYS_FOR_AI;
        if (modeAwal) {
          const menuRows = await d1All(env, 'menus', 'SELECT stok FROM menus WHERE kedai = ?', [auth.kode]);
          const menuCount = menuRows.length;
          const stokTerisiCount = menuRows.filter((m) => (Number(m.stok) || 0) > 0).length;
          return json({
            ok: true,
            mode_awal: true,
            hari_jualan: stats.distinctDays,
            min_hari_jualan: GROW_MIN_SALES_DAYS_FOR_AI,
            menu_count: menuCount,
            stok_terisi_count: stokTerisiCount,
            bahasa,
            briefing: null,
            mingguan: null,
            contoh_demo: buildGrowDemoBriefing(bahasa),
          });
        }

        const [briefRow, weekRow] = await Promise.all([
          d1First(env, 'grow_briefing', 'SELECT * FROM grow_briefing WHERE kedai = ? ORDER BY tanggal DESC, rowid DESC LIMIT 1', [auth.kode]),
          d1First(env, 'grow_laporan_mingguan', 'SELECT * FROM grow_laporan_mingguan WHERE kedai = ? ORDER BY dibuat_pada DESC, rowid DESC LIMIT 1', [auth.kode]),
        ]);
        return json({
          ok: true,
          mode_awal: false,
          hari_jualan: stats.distinctDays,
          min_hari_jualan: GROW_MIN_SALES_DAYS_FOR_AI,
          bahasa,
          briefing: formatGrowBriefingRow(briefRow),
          mingguan: formatGrowMingguanRow(weekRow),
          contoh_demo: null,
        });
      }

      if (path === '/api/grow/briefing/respon' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const briefingId = String(body?.briefing_id || body?.id || '').trim();
        const respon = String(body?.respon || '').trim().toLowerCase();
        if (!briefingId) return json({ ok: false, error: 'briefing_id wajib diisi.' }, 400);
        if (respon !== 'buat' && respon !== 'tidak_cocok') {
          return json({ ok: false, error: 'respon harus buat atau tidak_cocok.' }, 400);
        }
        const existing = await getD1RowById(env, 'grow_briefing', briefingId);
        if (!existing) return json({ ok: false, error: 'Briefing tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const actor = getActorFromAuth(auth, 'BOS');
        const now = new Date().toISOString();
        await d1Run(
          env,
          'UPDATE grow_briefing SET status_respon = ?, direspon_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ?',
          [respon, now, actor.oleh_nama, briefingId, auth.kode]
        );
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'briefing',
          referensi_id: briefingId,
          tanggal: String(existing.tanggal || ''),
          jenis: 'briefing',
          target_id: 'kedai',
          aksi_tipe: 'briefing',
          judul: String(existing.prioritas_hari_ini || '').slice(0, 160),
          keputusan: respon,
          created_at: now,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_BRIEFING_RESPON',
          detail: `Briefing ${existing.tanggal}: ${respon}`,
          dari: String(existing.status_respon || ''),
          ke: respon,
          now,
        });
        const updated = await getD1RowById(env, 'grow_briefing', briefingId);
        return json({ ok: true, row: formatGrowBriefingRow(updated) });
      }

      // ETALASE DEMO GROW (/api/grow/demo & /api/grow/demo/event) — boleh untuk kedai terkunci & terbuka (khusus bos)
      // Server mengambil kedai strictly dari token login; tidak memanggil AI; tidak mengubah data/laporan/ingatan keputusan.
      if (path === '/api/grow/demo' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        for (const extraField of ['menu_kedai', 'target_kedai', 'kedai_lain']) {
          const v = String(body?.[extraField] || '').trim().toUpperCase();
          if (v && v !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: demo hanya boleh memakai menu kedai yang sedang login.' }, 403);
          }
        }
        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        const bahasa = GROW_ALLOWED_BAHASA.includes(reqBahasa) ? reqBahasa : await getShopBahasa(env, auth.kode);
        const [access, menuRow] = await Promise.all([
          getGrowAccessInfo(env, auth.kode),
          d1First(env, 'menus', 'SELECT nama FROM menus WHERE kedai = ? ORDER BY nama ASC LIMIT 1', [auth.kode]),
        ]);
        const menuNama = menuRow && menuRow.nama ? String(menuRow.nama).trim().slice(0, 80) : '';
        return json({
          ok: true,
          demo: buildGrowShowcaseDemo(menuNama, bahasa, access),
        });
      }

      if (path === '/api/grow/demo/event' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const ev = String(body?.event || '').trim().toLowerCase();
        if (!GROW_DEMO_ALLOWED_EVENTS.includes(ev)) {
          return json({ ok: false, error: 'event demo tidak valid.' }, 400);
        }
        const access = await getGrowAccessInfo(env, auth.kode);
        const aksi = 'GROW_DEMO_' + ev.toUpperCase();
        const detail = ev === 'beli'
          ? `Demo Grow: tombol beli (${String(body?.target || '').slice(0, 40) || 'addon'})`
          : `Demo Grow: ${ev}`;
        await writeGrowSaranLog(env, ctx, auth, {
          aksi,
          detail,
          dari: access.open ? 'terbuka' : 'terkunci',
          ke: ev,
          now: new Date().toISOString(),
        });
        return json({ ok: true, event: ev });
      }

      // MESIN GROW SELECT (/api/grow/select/*) — khusus role bos, kedalaman maks 3, sesi 30 menit
      if (path === '/api/grow/select/beranda' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        const bahasa = GROW_ALLOWED_BAHASA.includes(reqBahasa)
          ? await setShopBahasa(env, auth.kode, reqBahasa)
          : await getShopBahasa(env, auth.kode);
        const tz = await getShopTimezone(env, auth.kode);
        const metrics = await computeGrowSelectMetrics(env, auth.kode, new Date(), tz);
        const palingPenting = pickGrowSelectMostImportant(metrics, bahasa);
        return json({
          ok: true,
          bahasa,
          pintu: getGrowSelectDoors(bahasa),
          paling_penting: palingPenting,
          max_tingkat: GROW_SELECT_MAX_DEPTH,
        });
      }

      if (path === '/api/grow/select/mulai' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const pintu = String(body?.pintu || '').trim().toLowerCase();
        if (!GROW_SELECT_ALLOWED_PINTU.includes(pintu)) {
          return json({ ok: false, error: 'pintu tidak valid.' }, 400);
        }
        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        const bahasa = GROW_ALLOWED_BAHASA.includes(reqBahasa)
          ? await setShopBahasa(env, auth.kode, reqBahasa)
          : await getShopBahasa(env, auth.kode);
        const nowDate = new Date();
        const tz = await getShopTimezone(env, auth.kode);
        const [metrics, riwayat30] = await Promise.all([
          computeGrowSelectMetrics(env, auth.kode, nowDate, tz),
          loadGrowKeputusan30Hari(env, auth.kode, nowDate, tz),
        ]);
        const step = await generateGrowSelectOptionsStep(env, auth.kode, pintu, 1, [], [], metrics, riwayat30, bahasa, nowDate);
        const sesiId = makeRowIdSafe();
        const nowIso = nowDate.toISOString();
        const expiresAt = new Date(nowDate.getTime() + GROW_SELECT_SESSION_TTL_MS).toISOString();
        const pilihanPayload = { judul_langkah: step.judul_langkah, pertanyaan: step.pertanyaan, pilihan: step.pilihan };
        await d1Run(
          env,
          'INSERT INTO grow_select_sesi (id, kedai, pintu, bahasa, tingkat, tahap, jalur_json, riwayat_json, pilihan_json, tindakan_json, sumber, status_respon, direspon_pada, oleh_nama, version, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            sesiId, auth.kode, pintu, bahasa, 1, 'pilihan',
            '[]', '[]', JSON.stringify(pilihanPayload), '{}',
            step.sumber, '', null, '', 1, nowIso, nowIso, expiresAt,
          ]
        );
        return json(formatGrowSelectSessionResponse({
          id: sesiId, kedai: auth.kode, pintu, bahasa, tingkat: 1, tahap: 'pilihan',
          jalur_json: '[]', pilihan_json: JSON.stringify(pilihanPayload), tindakan_json: '{}',
          sumber: step.sumber, status_respon: '', version: 1, expires_at: expiresAt,
        }));
      }

      if (path === '/api/grow/select/pilih' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const sesiId = String(body?.sesi_id || '').trim();
        if (!sesiId) return json({ ok: false, error: 'sesi_id wajib diisi.' }, 400);
        const sesi = await getD1RowById(env, 'grow_select_sesi', sesiId);
        if (!sesi) return json({ ok: false, error: 'Sesi SELECT tidak ditemukan.' }, 404);
        if (String(sesi.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const nowDate = new Date();
        if (!sesi.expires_at || new Date(sesi.expires_at).getTime() <= nowDate.getTime()) {
          return json({ ok: false, expired: true, error: 'Sesi SELECT sudah kedaluwarsa (30 menit).' }, 410);
        }
        if (String(sesi.tahap || 'pilihan') === 'tindakan') {
          return json(formatGrowSelectSessionResponse(sesi));
        }

        const bahasa = normalizeGrowBahasa(sesi.bahasa);
        const pintu = String(sesi.pintu || 'sepi');
        const curTingkat = Math.max(1, Math.min(GROW_SELECT_MAX_DEPTH, Number(sesi.tingkat) || 1));
        const jalur = Array.isArray(parseJsonSafe(sesi.jalur_json, [])) ? parseJsonSafe(sesi.jalur_json, []) : [];
        const riwayat = parseJsonSafe(sesi.riwayat_json, {});
        const stack = Array.isArray(riwayat?.stack) ? riwayat.stack : (Array.isArray(riwayat) ? riwayat : []);
        const ditolakMap = (riwayat && typeof riwayat === 'object' && !Array.isArray(riwayat) && riwayat.ditolak && typeof riwayat.ditolak === 'object')
          ? riwayat.ditolak
          : {};
        const curPilihanObj = parseJsonSafe(sesi.pilihan_json, { judul_langkah: '', pertanyaan: '', pilihan: [] });
        const curPilihanList = Array.isArray(curPilihanObj?.pilihan) ? curPilihanObj.pilihan : [];
        const isTidakCocok = body?.tidak_cocok === true;
        const tz = await getShopTimezone(env, auth.kode);
        const [metrics, riwayat30] = await Promise.all([
          computeGrowSelectMetrics(env, auth.kode, nowDate, tz),
          loadGrowKeputusan30Hari(env, auth.kode, nowDate, tz),
        ]);

        const nowIso = nowDate.toISOString();
        const expiresAt = new Date(nowDate.getTime() + GROW_SELECT_SESSION_TTL_MS).toISOString();
        const curVersion = Math.max(1, Number(sesi.version) || 1);
        const nextVersion = curVersion + 1;
        const makeConflictRes = async () => {
          const latest = await getD1RowById(env, 'grow_select_sesi', sesiId);
          const sameShop = latest && String(latest.kedai || '').trim().toUpperCase() === auth.kode;
          return json({
            ok: false,
            conflict: true,
            error: 'Sesi SELECT telah diperbarui. Memuat ulang sesi.',
            sesi: sameShop ? formatGrowSelectSessionResponse(latest) : null,
          }, 409);
        };

        if (isTidakCocok) {
          const prevRejected = Array.isArray(ditolakMap[String(curTingkat)]) ? ditolakMap[String(curTingkat)] : [];
          const added = curPilihanList.map((o) => String(o?.label || '').trim()).filter(Boolean);
          const mergedRejected = Array.from(new Set([...prevRejected, ...added])).slice(-16);
          ditolakMap[String(curTingkat)] = mergedRejected;

          const step = await generateGrowSelectOptionsStep(env, auth.kode, pintu, curTingkat, jalur, mergedRejected, metrics, riwayat30, bahasa, nowDate);
          const nextPilihan = { judul_langkah: step.judul_langkah, pertanyaan: step.pertanyaan, pilihan: step.pilihan };
          const nextRiwayat = { stack, ditolak: ditolakMap };
          const upd = await d1Run(
            env,
            'UPDATE grow_select_sesi SET riwayat_json = ?, pilihan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
            [JSON.stringify(nextRiwayat), JSON.stringify(nextPilihan), step.sumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
          );
          if ((Number(upd?.meta?.changes) || 0) === 0) return await makeConflictRes();
          return json(formatGrowSelectSessionResponse({
            ...sesi,
            riwayat_json: JSON.stringify(nextRiwayat),
            pilihan_json: JSON.stringify(nextPilihan),
            sumber: step.sumber,
            version: nextVersion,
            updated_at: nowIso,
            expires_at: expiresAt,
          }));
        }

        const pilihanId = String(body?.pilihan_id || '').trim();
        const picked = curPilihanList.find((o) => String(o?.id || '') === pilihanId);
        if (!picked) {
          return json({ ok: false, error: 'pilihan_id tidak valid.' }, 400);
        }

        const nextStack = [...stack, {
          tingkat: curTingkat,
          sumber: String(sesi.sumber || 'aturan'),
          pilihan_obj: curPilihanObj,
        }];
        const nextJalur = [...jalur, {
          tingkat: curTingkat,
          id: String(picked.id || ''),
          label: String(picked.label || '').slice(0, 80),
          target_id: String(picked.target_id || 'kedai').slice(0, 64),
        }];
        const nextRiwayat = { stack: nextStack, ditolak: ditolakMap };

        if (curTingkat < GROW_SELECT_MAX_DEPTH) {
          const nextTingkat = curTingkat + 1;
          const rejNext = Array.isArray(ditolakMap[String(nextTingkat)]) ? ditolakMap[String(nextTingkat)] : [];
          const step = await generateGrowSelectOptionsStep(env, auth.kode, pintu, nextTingkat, nextJalur, rejNext, metrics, riwayat30, bahasa, nowDate);
          const nextPilihan = { judul_langkah: step.judul_langkah, pertanyaan: step.pertanyaan, pilihan: step.pilihan };
          const upd = await d1Run(
            env,
            'UPDATE grow_select_sesi SET tingkat = ?, tahap = ?, jalur_json = ?, riwayat_json = ?, pilihan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
            [nextTingkat, 'pilihan', JSON.stringify(nextJalur), JSON.stringify(nextRiwayat), JSON.stringify(nextPilihan), step.sumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
          );
          if ((Number(upd?.meta?.changes) || 0) === 0) return await makeConflictRes();
          return json(formatGrowSelectSessionResponse({
            ...sesi,
            tingkat: nextTingkat,
            tahap: 'pilihan',
            jalur_json: JSON.stringify(nextJalur),
            riwayat_json: JSON.stringify(nextRiwayat),
            pilihan_json: JSON.stringify(nextPilihan),
            sumber: step.sumber,
            version: nextVersion,
            updated_at: nowIso,
            expires_at: expiresAt,
          }));
        }

        // Tingkat 3 selesai -> kartu tindakan akhir (MODEL_MAX)
        const allRejected = Object.values(ditolakMap).flat().filter(Boolean);
        const finalStep = await generateGrowSelectActionStep(env, auth.kode, pintu, nextJalur, allRejected, metrics, riwayat30, bahasa, nowDate);
        const upd = await d1Run(
          env,
          'UPDATE grow_select_sesi SET tingkat = ?, tahap = ?, jalur_json = ?, riwayat_json = ?, tindakan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
          [GROW_SELECT_MAX_DEPTH, 'tindakan', JSON.stringify(nextJalur), JSON.stringify(nextRiwayat), JSON.stringify(finalStep.tindakan), finalStep.sumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
        );
        if ((Number(upd?.meta?.changes) || 0) === 0) return await makeConflictRes();
        return json(formatGrowSelectSessionResponse({
          ...sesi,
          tingkat: GROW_SELECT_MAX_DEPTH,
          tahap: 'tindakan',
          jalur_json: JSON.stringify(nextJalur),
          riwayat_json: JSON.stringify(nextRiwayat),
          tindakan_json: JSON.stringify(finalStep.tindakan),
          sumber: finalStep.sumber,
          version: nextVersion,
          updated_at: nowIso,
          expires_at: expiresAt,
        }));
      }

      if (path === '/api/grow/select/kembali' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const sesiId = String(body?.sesi_id || '').trim();
        if (!sesiId) return json({ ok: false, error: 'sesi_id wajib diisi.' }, 400);
        const sesi = await getD1RowById(env, 'grow_select_sesi', sesiId);
        if (!sesi) return json({ ok: false, error: 'Sesi SELECT tidak ditemukan.' }, 404);
        if (String(sesi.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const nowDate = new Date();
        if (!sesi.expires_at || new Date(sesi.expires_at).getTime() <= nowDate.getTime()) {
          return json({ ok: false, expired: true, error: 'Sesi SELECT sudah kedaluwarsa (30 menit).' }, 410);
        }

        const jalur = Array.isArray(parseJsonSafe(sesi.jalur_json, [])) ? parseJsonSafe(sesi.jalur_json, []) : [];
        const riwayat = parseJsonSafe(sesi.riwayat_json, {});
        const stack = Array.isArray(riwayat?.stack) ? riwayat.stack : (Array.isArray(riwayat) ? riwayat : []);
        const ditolakMap = (riwayat && typeof riwayat === 'object' && !Array.isArray(riwayat) && riwayat.ditolak && typeof riwayat.ditolak === 'object')
          ? riwayat.ditolak
          : {};
        if (stack.length === 0) {
          return json({ ok: true, kembali_ke_pintu: true, sesi_id: sesiId });
        }

        const prev = stack[stack.length - 1];
        const nextStack = stack.slice(0, -1);
        const nextJalur = jalur.slice(0, -1);
        const nextRiwayat = { stack: nextStack, ditolak: ditolakMap };
        const prevTingkat = Math.max(1, Math.min(GROW_SELECT_MAX_DEPTH, Number(prev?.tingkat) || 1));
        const prevPilihan = prev?.pilihan_obj || { judul_langkah: '', pertanyaan: '', pilihan: [] };
        const prevSumber = String(prev?.sumber || 'aturan') === 'ai' ? 'ai' : 'aturan';
        const nowIso = nowDate.toISOString();
        const expiresAt = new Date(nowDate.getTime() + GROW_SELECT_SESSION_TTL_MS).toISOString();
        const curVersion = Math.max(1, Number(sesi.version) || 1);
        const nextVersion = curVersion + 1;

        const upd = await d1Run(
          env,
          'UPDATE grow_select_sesi SET tingkat = ?, tahap = ?, jalur_json = ?, riwayat_json = ?, pilihan_json = ?, tindakan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
          [prevTingkat, 'pilihan', JSON.stringify(nextJalur), JSON.stringify(nextRiwayat), JSON.stringify(prevPilihan), '{}', prevSumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
        );
        if ((Number(upd?.meta?.changes) || 0) === 0) {
          const latest = await getD1RowById(env, 'grow_select_sesi', sesiId);
          const sameShop = latest && String(latest.kedai || '').trim().toUpperCase() === auth.kode;
          return json({
            ok: false,
            conflict: true,
            error: 'Sesi SELECT telah diperbarui. Memuat ulang sesi.',
            sesi: sameShop ? formatGrowSelectSessionResponse(latest) : null,
          }, 409);
        }
        return json(formatGrowSelectSessionResponse({
          ...sesi,
          tingkat: prevTingkat,
          tahap: 'pilihan',
          jalur_json: JSON.stringify(nextJalur),
          riwayat_json: JSON.stringify(nextRiwayat),
          pilihan_json: JSON.stringify(prevPilihan),
          tindakan_json: '{}',
          sumber: prevSumber,
          version: nextVersion,
          updated_at: nowIso,
          expires_at: expiresAt,
        }));
      }

      if (path === '/api/grow/select/respon' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const sesiId = String(body?.sesi_id || '').trim();
        const respon = String(body?.respon || '').trim().toLowerCase();
        const alasan = String(body?.alasan ?? '').trim().slice(0, 300);
        if (!sesiId) return json({ ok: false, error: 'sesi_id wajib diisi.' }, 400);
        if (respon !== 'buat' && respon !== 'tidak_cocok') {
          return json({ ok: false, error: 'respon harus buat atau tidak_cocok.' }, 400);
        }
        const sesi = await getD1RowById(env, 'grow_select_sesi', sesiId);
        if (!sesi) return json({ ok: false, error: 'Sesi SELECT tidak ditemukan.' }, 404);
        if (String(sesi.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const nowDate = new Date();
        if (!sesi.expires_at || new Date(sesi.expires_at).getTime() <= nowDate.getTime()) {
          return json({ ok: false, expired: true, error: 'Sesi SELECT sudah kedaluwarsa (30 menit).' }, 410);
        }
        if (String(sesi.tahap || '') !== 'tindakan') {
          return json({ ok: false, error: 'Kartu tindakan belum selesai.' }, 400);
        }

        const actor = getActorFromAuth(auth, 'BOS');
        const nowIso = nowDate.toISOString();
        const tz = await getShopTimezone(env, auth.kode);
        const tindakan = parseJsonSafe(sesi.tindakan_json, {});
        const jalur = parseJsonSafe(sesi.jalur_json, []);
        const curVersion = Math.max(1, Number(sesi.version) || 1);
        const nextVersion = curVersion + 1;
        const upd = await d1Run(
          env,
          'UPDATE grow_select_sesi SET status_respon = ?, direspon_pada = ?, oleh_nama = ?, version = ?, updated_at = ? WHERE id = ? AND kedai = ? AND version = ?',
          [respon, nowIso, actor.oleh_nama, nextVersion, nowIso, sesiId, auth.kode, curVersion]
        );
        if ((Number(upd?.meta?.changes) || 0) === 0) {
          const latest = await getD1RowById(env, 'grow_select_sesi', sesiId);
          const sameShop = latest && String(latest.kedai || '').trim().toUpperCase() === auth.kode;
          return json({
            ok: false,
            conflict: true,
            error: 'Sesi SELECT telah diperbarui. Memuat ulang sesi.',
            sesi: sameShop ? formatGrowSelectSessionResponse(latest) : null,
          }, 409);
        }
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'select',
          referensi_id: 'select:' + sesiId,
          tanggal: formatYmdInTz(nowDate, tz),
          jenis: 'select_' + String(sesi.pintu || 'sepi'),
          target_id: String(tindakan?.target_id || 'kedai').slice(0, 64),
          aksi_tipe: 'select',
          judul: String(tindakan?.judul || tindakan?.tindakan || '').slice(0, 160),
          keputusan: respon,
          alasan,
          hasil_json: {
            pintu: String(sesi.pintu || ''),
            jalur: Array.isArray(jalur) ? jalur.map((j) => j.label).slice(0, 3) : [],
            perkiraan_hasil_rm: Number(tindakan?.perkiraan_hasil_rm) || 0,
            usaha: String(tindakan?.usaha || 'ringan'),
            modal_rm: Number(tindakan?.modal_rm) || 0,
            sumber: String(sesi.sumber || 'aturan'),
          },
          created_at: nowIso,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_SELECT_RESPON',
          detail: `SELECT ${sesi.pintu}: ${respon} — ${String(tindakan?.judul || '').slice(0, 80)}`,
          dari: String(sesi.status_respon || ''),
          ke: respon,
          now: nowIso,
        });
        return json(formatGrowSelectSessionResponse({
          ...sesi,
          status_respon: respon,
          direspon_pada: nowIso,
          oleh_nama: actor.oleh_nama,
          version: nextVersion,
          updated_at: nowIso,
        }));
      }

      // ORDER PROXY (/api/order/*)
      const DEFAULT_ORDER_LIST_CUTOFF_DAYS = 2;
      if (path === '/api/order/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const where = ['kedai = ?'];
        const params = [auth.kode];
        if (body?.meja) {
          where.push('meja = ?');
          params.push(String(body.meja).trim());
        }
        const rawCutoff = body?.cutoffIso !== undefined && body?.cutoffIso !== null ? String(body.cutoffIso).trim() : '';
        const hasValidCutoff = !!(rawCutoff && /^\d{4}-\d{2}-\d{2}T/.test(rawCutoff) && Number.isFinite(Date.parse(rawCutoff)));
        const rawEnd = body?.endIso !== undefined && body?.endIso !== null ? String(body.endIso).trim() : '';
        const hasValidEnd = !!(rawEnd && /^\d{4}-\d{2}-\d{2}T/.test(rawEnd) && Number.isFinite(Date.parse(rawEnd)));
        const wantsFull = !auth.isKatalog && auth.role === 'bos' && (body?.full === true || body?.rentangPenuh === true);
        let truncated = false;
        let defaultCutoffApplied = false;
        let appliedCutoffIso = '';
        if (wantsFull) {
          if (hasValidCutoff) {
            where.push('created_at >= ?');
            params.push(rawCutoff);
            appliedCutoffIso = rawCutoff;
          }
        } else if (hasValidCutoff) {
          where.push('created_at >= ?');
          params.push(rawCutoff);
          appliedCutoffIso = rawCutoff;
        } else {
          appliedCutoffIso = new Date(Date.now() - DEFAULT_ORDER_LIST_CUTOFF_DAYS * 86400000).toISOString();
          where.push('created_at >= ?');
          params.push(appliedCutoffIso);
          truncated = true;
          defaultCutoffApplied = true;
        }
        if (hasValidEnd) {
          where.push('created_at < ?');
          params.push(rawEnd);
        }
        let rows = await d1All(env, 'orders', 'SELECT * FROM orders WHERE ' + where.join(' AND '), params);
        if (auth.isKatalog) {
          rows = rows.filter((r) => {
            const st = String(r.status || '').toLowerCase();
            return st !== 'selesai' && st !== 'batal';
          });
        }
        const metaResp = {
          ok: true,
          rows,
          truncated,
          default_cutoff_applied: defaultCutoffApplied,
          cutoff_iso: appliedCutoffIso || null,
        };
        if (wantsFull) metaResp.full = true;
        if (hasValidEnd) metaResp.end_iso = rawEnd;
        return json(metaResp);
      }
      if (path === '/api/order/ringkasan' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tz = await getShopTimezone(env, auth.kode);
        const rawTgl = String(body?.tanggal || '').trim();
        const hariIni = /^\d{4}-\d{2}-\d{2}$/.test(rawTgl) ? rawTgl : formatYmdInTz(new Date(), tz);
        const kemarin = addDaysYmd(hariIni, -1);
        const bulanIni = hariIni.slice(0, 7);
        let py = parseInt(bulanIni.slice(0, 4), 10);
        let pm = parseInt(bulanIni.slice(5, 7), 10) - 1;
        if (pm === 0) { pm = 12; py -= 1; }
        const bulanLalu = String(py) + '-' + String(pm).padStart(2, '0');
        const mPrevStartIso = localWallTimeToUtcIso(bulanLalu + '-01', 0, 0, 0, 0, tz);
        const mCurrStartIso = localWallTimeToUtcIso(bulanIni + '-01', 0, 0, 0, 0, tz);
        const mNextStartIso = localWallTimeToUtcIso(getNextMonthStartYmd(bulanIni + '-01'), 0, 0, 0, 0, tz);
        const dayKeys = [];
        const dayBounds = [];
        for (let i = 6; i >= 0; i--) {
          const ymd = addDaysYmd(hariIni, -i);
          dayKeys.push(ymd);
          dayBounds.push({
            start: localWallTimeToUtcIso(ymd, 0, 0, 0, 0, tz),
            end: localWallTimeToUtcIso(addDaysYmd(ymd, 1), 0, 0, 0, 0, tz),
          });
        }
        const rawEnd = body?.endIso !== undefined && body?.endIso !== null ? String(body.endIso).trim() : '';
        const hasValidEnd = !!(rawEnd && /^\d{4}-\d{2}-\d{2}T/.test(rawEnd) && Number.isFinite(Date.parse(rawEnd)));
        const totExpr = 'CASE WHEN CAST(o.total AS REAL) > 0 THEN CAST(o.total AS REAL) ELSE COALESCE((SELECT m.harga FROM menus m WHERE m.kedai = o.kedai AND m.nama = o.menu LIMIT 1), 0) * CASE WHEN CAST(o.qty AS REAL) > 0 THEN CAST(o.qty AS REAL) ELSE 1 END END';
        const whereSql = hasValidEnd
          ? "o.kedai = ? AND o.status = 'selesai' AND o.created_at < ?"
          : "o.kedai = ? AND o.status = 'selesai'";
        const sqlParams = [
          mCurrStartIso, mNextStartIso,
          mPrevStartIso, mCurrStartIso,
          dayBounds[5].start, dayBounds[5].end,
          dayBounds[5].start, dayBounds[5].end,
          dayBounds[0].start, dayBounds[0].end,
          dayBounds[1].start, dayBounds[1].end,
          dayBounds[2].start, dayBounds[2].end,
          dayBounds[3].start, dayBounds[3].end,
          dayBounds[4].start, dayBounds[4].end,
          dayBounds[5].start, dayBounds[5].end,
          dayBounds[6].start, dayBounds[6].end,
          auth.kode,
        ];
        if (hasValidEnd) sqlParams.push(rawEnd);
        const aggSql = `SELECT
          COUNT(*) AS order_total,
          COALESCE(SUM(${totExpr}), 0) AS omset_total,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_bulan_ini,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_bulan_lalu,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_kemarin,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN 1 ELSE 0 END), 0) AS order_kemarin,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d0,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d1,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d2,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d3,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d4,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d5,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d6
        FROM orders o
        WHERE ${whereSql}`;
        const row = (await d1First(env, 'orders', aggSql, sqlParams)) || {};
        const omset7 = {};
        for (let i = 0; i < 7; i++) {
          omset7[dayKeys[i]] = roundUang(row['omset_d' + i] || 0);
        }
        return json({
          ok: true,
          tanggal: hariIni,
          kemarin,
          bulan_ini: bulanIni,
          bulan_lalu: bulanLalu,
          zona_waktu: tz,
          end_iso: hasValidEnd ? rawEnd : null,
          order_total: Number(row.order_total) || 0,
          omset_total: roundUang(row.omset_total || 0),
          omset_bulan_ini: roundUang(row.omset_bulan_ini || 0),
          omset_bulan_lalu: roundUang(row.omset_bulan_lalu || 0),
          omset_kemarin: roundUang(row.omset_kemarin || 0),
          order_kemarin: Number(row.order_kemarin) || 0,
          omset7,
        });
      }
      if (path === '/api/order/status-pelanggan' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const meja = String(body?.meja || '').trim();
        if (!meja) {
          return json({ ok: false, error: 'meja wajib diisi.' }, 400);
        }
        const rawIds = Array.isArray(body?.order_ids) ? body.order_ids : [];
        const cleanIds = Array.from(new Set(
          rawIds
            .map((x) => String(x || '').trim())
            .filter((x) => /^[a-zA-Z0-9_-]{3,48}$/.test(x))
        )).slice(0, 30);
        if (!cleanIds.length) {
          return json({ ok: false, error: 'order_ids wajib berisi minimal 1 ID pesanan milik Anda.' }, 400);
        }
        const placeholders = cleanIds.map(() => '?').join(', ');
        const rows = await d1All(
          env,
          'orders',
          `SELECT id, meja, menu, menu_id, qty, status, harga, total, items, created_at, updated_at FROM orders WHERE kedai = ? AND meja = ? AND id IN (${placeholders})`,
          [auth.kode, meja, ...cleanIds]
        );
        const mapped = rows.map((r) => {
          const st = String(r.status || '').trim().toLowerCase();
          return {
            id: r.id,
            $id: r.id,
            meja: r.meja,
            menu: r.menu,
            menu_id: r.menu_id || '',
            qty: r.qty,
            status: st,
            harga: r.harga,
            total: r.total,
            items: r.items || '',
            created_at: r.created_at,
            updated_at: r.updated_at,
          };
        });
        const aktifCount = mapped.filter((r) => r.status !== 'selesai' && r.status !== 'batal').length;
        return json({
          ok: true,
          meja,
          rows: mapped,
          aktif: aktifCount,
          has_active: aktifCount > 0,
        });
      }
      if (path === '/api/order/get' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const row = await getD1RowById(env, 'orders', id);
        if (!row) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        return json({ ok: true, row });
      }
      if (path === '/api/order/cek-stok' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rawItems = Array.isArray(body?.items) ? body.items : [];
        if (!rawItems.length) return json({ ok: false, error: 'items wajib berupa daftar menu tidak kosong.' }, 400);
        const [allMenus, allRincian, allBahan] = await Promise.all([
          d1All(env, 'menus', 'SELECT id, kedai, nama, stok, cara_stok, ditandai_habis FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const menuMap = new Map(allMenus.map((m) => [m.id, m]));
        const rincianByMenu = new Map();
        for (const r of allRincian) {
          if (!rincianByMenu.has(r.menu_id)) rincianByMenu.set(r.menu_id, []);
          rincianByMenu.get(r.menu_id).push(r);
        }
        const remMenuStok = new Map();
        for (const m of allMenus) {
          remMenuStok.set(m.id, Math.max(0, Math.floor(Number(m.stok) || 0)));
        }
        const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
        const remBahanVal = new Map();
        for (const b of allBahan) {
          const bSat = normalisasiSatuan(b.satuan);
          if (bSat) {
            const bi = keBasisSatuan(b.stok, bSat);
            remBahanVal.set(b.id, { mode: 'basis', sat: bSat, val: bi !== null ? bi : 0n });
          } else {
            const sc = decimalToScaledBigInt(b.stok);
            remBahanVal.set(b.id, { mode: 'scaled', sat: '', val: sc !== null ? sc : 0n });
          }
        }
        const kurang = [];
        for (const rawIt of rawItems) {
          const mId = String(rawIt?.menu_id || rawIt?.menuId || '').trim();
          const qtyNum = Number(rawIt?.qty);
          const qtyReq = Number.isFinite(qtyNum) ? Math.floor(qtyNum) : 0;
          if (!mId || qtyReq < 1) {
            kurang.push({ menu_id: mId, nama: String(rawIt?.nama || mId || ''), diminta: qtyReq, tersedia: 0, habis: true });
            continue;
          }
          const m = menuMap.get(mId);
          if (!m) {
            kurang.push({ menu_id: mId, nama: String(rawIt?.nama || mId), diminta: qtyReq, tersedia: 0, habis: true });
            continue;
          }
          const namaMenu = String(m.nama || rawIt?.nama || mId);
          if (Number(m.ditandai_habis) === 1) {
            kurang.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: 0, habis: true });
            continue;
          }
          const rRows = rincianByMenu.get(m.id) || [];
          if (String(m.cara_stok || '').trim().toLowerCase() === 'resep') {
            if (!rRows.length) {
              kurang.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: 0, habis: true });
              continue;
            }
            let maxPorsi = Infinity;
            const reqPerPorsiList = [];
            for (const r of rRows) {
              const b = bahanMap.get(r.bahan_id);
              const rv = remBahanVal.get(r.bahan_id);
              const qPer = Number(r.qty) || 0;
              if (!b || !rv || qPer <= 0) { maxPorsi = 0; break; }
              if (rv.mode === 'basis') {
                const rSat = normalisasiSatuan(r.satuan) || rv.sat;
                if (!rSat || !satuanSekeluarga(rv.sat, rSat)) { maxPorsi = 0; break; }
                const needPer = keBasisSatuan(qPer, rSat);
                if (needPer === null || needPer <= 0n) { maxPorsi = 0; break; }
                const can = rv.val > 0n ? Number(rv.val / needPer) : 0;
                if (can < maxPorsi) maxPorsi = can;
                reqPerPorsiList.push({ id: b.id, needPer });
              } else {
                const rSat = normalisasiSatuan(r.satuan);
                if (rSat) { maxPorsi = 0; break; }
                const needPer = decimalToScaledBigInt(qPer);
                if (needPer === null || needPer <= 0n) { maxPorsi = 0; break; }
                const can = rv.val > 0n ? Number(rv.val / needPer) : 0;
                if (can < maxPorsi) maxPorsi = can;
                reqPerPorsiList.push({ id: b.id, needPer });
              }
            }
            const safeMax = Number.isFinite(maxPorsi) ? Math.max(0, maxPorsi) : 0;
            const reserve = Math.min(qtyReq, safeMax);
            if (safeMax < qtyReq) {
              kurang.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: safeMax, habis: safeMax <= 0 });
            }
            if (reserve > 0) {
              for (const rq of reqPerPorsiList) {
                const rv = remBahanVal.get(rq.id);
                if (rv) rv.val = rv.val - (rq.needPer * BigInt(reserve));
              }
            }
          } else {
            const avail = remMenuStok.get(m.id) || 0;
            if (avail < qtyReq) {
              kurang.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: avail, habis: avail <= 0 });
              remMenuStok.set(m.id, 0);
            } else {
              remMenuStok.set(m.id, avail - qtyReq);
            }
          }
        }
        if (kurang.length > 0) {
          return json({
            ok: false,
            insufficientStock: true,
            error: 'Maaf, beberapa menu di keranjang melebihi ketersediaan.',
            kurang,
          }, 400);
        }
        return json({ ok: true, kurang: [] });
      }
      if (path === '/api/order/create' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const lis = auth.lisensi || await findLicenseByKode(env, auth.kode);
        const tzOrder = await getShopTimezone(env, auth.kode);
        if (!isLicenseActiveServer(lis, tzOrder)) {
          const msg = isLicenseSetupServer(lis)
            ? 'Cabang belum aktif (masih status setup), belum bisa menerima order. Aktifkan paket dulu.'
            : 'Trial habis, tidak bisa buat order baru';
          return json({ ok: false, error: msg }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const meja = String(raw?.meja || '').trim();
        const menu = String(raw?.menu || '').trim();
        const menuId = String(raw?.menu_id || body?.menu_id || '').trim();
        const rawQty = Number(raw?.qty);
        const qty = (raw?.qty === undefined || raw?.qty === null || raw?.qty === '')
          ? 1
          : (Number.isFinite(rawQty) ? Math.floor(rawQty) : NaN);
        if (!meja || !menu) return json({ ok: false, error: 'Meja dan menu order wajib diisi.' }, 400);
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        if (!Number.isInteger(qty) || qty < 1) return json({ ok: false, error: 'qty order tidak valid.' }, 400);
        let status = String(raw?.status || 'baru').trim().toLowerCase();
        if (auth.isKatalog) {
          status = 'tunggu';
        } else if (auth.role === 'pelayan' && status === 'selesai') {
          return json({ ok: false, error: 'Pelayan tidak diizinkan membuat order berstatus selesai.' }, 403);
        }
        const clientHargaRaw = raw?.harga;
        const clientTotalRaw = raw?.total;
        const clientDiskonManualRaw = raw?.diskon_manual;
        if (clientDiskonManualRaw !== undefined && clientDiskonManualRaw !== null && String(clientDiskonManualRaw).trim() !== '') {
          const dm = Number(clientDiskonManualRaw);
          if (Number.isFinite(dm) && dm > 0 && (auth.isKatalog || (auth.role !== 'bos' && auth.role !== 'kasir'))) {
            return json({ ok: false, error: 'Hanya BOS atau Kasir yang boleh memberi diskon manual.' }, 403);
          }
        }
        const clientHargaNum = (clientHargaRaw !== undefined && clientHargaRaw !== null && String(clientHargaRaw).trim() !== '')
          ? Number(clientHargaRaw) : null;
        const clientTotalNum = (clientTotalRaw !== undefined && clientTotalRaw !== null && String(clientTotalRaw).trim() !== '')
          ? Number(clientTotalRaw) : null;
        const pelayan = raw?.pelayan !== undefined ? String(raw.pelayan || '').slice(0, 60) : '';
        const kasir = raw?.kasir !== undefined ? (auth.isKatalog ? '' : String(raw.kasir || '').slice(0, 60)) : '';
        const bayar = raw?.bayar !== undefined ? (auth.isKatalog ? '' : String(raw.bayar || '').slice(0, 40)) : '';
        const items = raw?.items !== undefined ? String(raw.items || '').slice(0, 255) : '';

        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingOrder = await getD1RowById(env, 'orders', rid);
          if (existingOrder) {
            return json({ ok: true, duplicateIgnored: true, row: existingOrder });
          }
        }

        const menuRow = await d1First(
          env,
          'menus',
          'SELECT id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, tampil_sisa_katalog, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, created_at, updated_at FROM menus WHERE id = ? AND kedai = ? LIMIT 1',
          [menuId, auth.kode]
        );
        if (!menuRow) {
          return json({ ok: false, error: 'Menu tidak ditemukan di kedai ini: ' + menuId }, 404);
        }
        if (Number(menuRow.ditandai_habis) === 1 && (auth.isKatalog || auth.role === 'pelayan')) {
          return json({
            ok: false,
            markedSoldOut: true,
            error: 'Menu "' + (menuRow.nama || menu) + '" sedang ditandai habis.',
          }, 400);
        }

        // Hitung ulang harga & total dari database server (jangan percaya harga/total klien)
        const orderMeta = parseOrderMetaServer(items);
        const [pajakSettingRow, menuOpsiSettingRow, currencyRow] = await Promise.all([
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          orderMeta.v
            ? d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['menu_opsi_' + auth.kode])
            : Promise.resolve(null),
          getShopCurrency(env, auth.kode),
        ]);
        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});
        const menuOpsiMap = parseJsonSafe(menuOpsiSettingRow && menuOpsiSettingRow.value, {});
        const pricing = computeServerOrderPricing({
          menuRow,
          qty,
          itemsStr: items,
          meja,
          pajakCfg,
          menuOpsiMap,
          currency: currencyRow,
        });
        const hargaStr = String(pricing.hargaUnit);
        const totalStr = String(pricing.subtotal);
        const hargaAsli = Math.round(pricing.hargaAsliUnit);
        const diskon = pricing.discPersen;

        const isOfflineOrder = /^OFFLINE-/i.test(rid);
        const hasClientTotal = clientTotalNum !== null && Number.isFinite(clientTotalNum);
        const hasClientHarga = clientHargaNum !== null && Number.isFinite(clientHargaNum);
        const diffPreTax = hasClientTotal ? Math.abs(clientTotalNum - pricing.subtotal) : 0;
        const diffWithTax = hasClientTotal ? Math.abs(clientTotalNum - pricing.totalDenganPajak) : 0;
        const diffHarga = hasClientHarga ? Math.abs(clientHargaNum - pricing.hargaUnit) : 0;
        const tolEps = ORDER_TOTAL_TOLERANCE + 1e-9;
        const priceAdjusted = (hasClientTotal && diffPreTax > tolEps && diffWithTax > tolEps)
          || (!hasClientTotal && hasClientHarga && diffHarga > tolEps);
        const selisihTotal = hasClientTotal ? Math.round((pricing.subtotal - clientTotalNum) * 100) / 100 : 0;
        const priceNotice = priceAdjusted
          ? (isOfflineOrder
              ? 'Harga menu berubah saat offline. Order tetap diterima dengan total server ' + pricing.subtotal + ' (sebelumnya ' + (hasClientTotal ? clientTotalNum : clientHargaNum) + ').'
              : 'Total disesuaikan ke harga server ' + pricing.subtotal + ' (nilai dari klien: ' + (hasClientTotal ? clientTotalNum : clientHargaNum) + ').')
          : '';

        const rincianRows = await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]);
        const actor = getActorFromAuth(auth, pelayan || kasir || (auth.isKatalog ? 'Katalog' : ''));
        const allowNegative = !auth.isKatalog && (auth.role === 'bos' || auth.role === 'kasir');
        const now = new Date().toISOString();
        const insertOrderStmt = env.DB.prepare(
          'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(rid, auth.kode, meja, menu, menuId, qty, status, hargaStr, totalStr, hargaAsli, diskon, pelayan, kasir, bayar, items, now, now);

        let updatedMenusFromBahan = [];
        let preloadedFromBahan = null;
        let batchStmts = [];
        const isTungguOrder = status === 'tunggu';
        const isResepMode = String(menuRow.cara_stok || '').trim().toLowerCase() === 'resep';
        let shouldBumpPorsiVersi = false;
        let porsiStokSesudah = null;
        if (!isResepMode) {
          const stokSebelum = Number(menuRow.stok) || 0;
          if (stokSebelum < qty && !allowNegative) {
            const tersedia = Math.max(0, Math.floor(stokSebelum));
            return json({
              ok: false,
              insufficientStock: true,
              tersedia,
              error: (auth.isKatalog || auth.role === 'dapur')
                ? 'Maaf, ketersediaan "' + (menuRow.nama || menu) + '" tidak mencukupi.'
                : 'Stok "' + (menuRow.nama || menu) + '" tidak cukup (sisa ' + tersedia + ', minta ' + qty + ').',
            }, 400);
          }
          if (isTungguOrder) {
            // Pesanan katalog (tunggu): cek-awal tetap jalan, stok TIDAK bergerak sampai diverifikasi (tunggu -> baru).
            batchStmts = [insertOrderStmt];
          } else {
            const stokSesudah = stokSebelum - qty;
            porsiStokSesudah = stokSesudah;
            shouldBumpPorsiVersi = (stokSesudah <= 0 || Number(menuRow.tampil_sisa_katalog) === 1);
            const decMenuStmt = env.DB.prepare(
              'UPDATE menus SET stok = stok - ?, updated_at = ? WHERE id = ? AND kedai = ?'
            ).bind(qty, now, menuId, auth.kode);
            const psStmt = preparePergerakanStok(env, {
              kedai: auth.kode,
              menuId,
              jenis: 'jual',
              qty: -qty,
              stokSebelum,
              stokSesudah,
              sebab: 'Order ' + meja + ' (' + status + ')',
              refJenis: 'order',
              refId: rid,
              olehRole: actor.oleh_role,
              olehNama: actor.oleh_nama,
              now,
            });
            batchStmts = [decMenuStmt, insertOrderStmt, psStmt];
          }
        } else {
          const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
          const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
          const hideBahanInfo = Boolean(auth.isKatalog || auth.role === 'dapur');
          const plan = [];
          for (const r of rincianRows) {
            const b = bahanMap.get(r.bahan_id);
            const qtyPerPorsi = Number(r.qty) || 0;
            const avail = b ? roundQty(b.stok) : 0;
            const bSat = b ? normalisasiSatuan(b.satuan) : '';
            const rSat = normalisasiSatuan(r.satuan) || bSat;
            let need = 0;
            let after = avail;
            let cukup = false;
            if (b && qtyPerPorsi > 0) {
              if (bSat && rSat && satuanSekeluarga(bSat, rSat)) {
                const availBasis = keBasisSatuan(b.stok, bSat);
                const needPerBasis = keBasisSatuan(qtyPerPorsi, rSat);
                if (availBasis !== null && needPerBasis !== null && needPerBasis > 0n) {
                  const needBasis = needPerBasis * BigInt(qty);
                  need = dariBasisSatuan(needBasis, bSat);
                  after = dariBasisSatuan(availBasis - needBasis, bSat);
                  if (availBasis >= needBasis) {
                    cukup = true;
                  }
                }
              } else if (!bSat && !rSat) {
                const availScaled = decimalToScaledBigInt(b.stok);
                const needPerScaled = decimalToScaledBigInt(qtyPerPorsi);
                if (availScaled !== null && needPerScaled !== null && needPerScaled > 0n) {
                  const needScaled = needPerScaled * BigInt(qty);
                  need = scaledBigIntToNumber(needScaled, 1);
                  after = scaledBigIntToNumber(availScaled - needScaled, 1);
                  if (availScaled >= needScaled) {
                    cukup = true;
                  }
                }
              } else {
                return json({
                  ok: false,
                  insufficientStock: true,
                  tersedia: 0,
                  error: hideBahanInfo
                    ? 'Maaf, ketersediaan "' + (menuRow.nama || menu) + '" tidak mencukupi.'
                    : 'Satuan rincian "' + (r.satuan || '') + '" tidak sekeluarga dengan bahan "' + (b.nama || r.bahan_id) + '" (' + (b.satuan || '') + ').',
                }, 400);
              }
            }
            if (!b || (!cukup && !allowNegative) || need <= 0) {
              const sat = b && b.satuan ? ' ' + b.satuan : '';
              const detailPorsi = hitungDetailPorsiDariRincian(rincianRows, bahanMap);
              const tersediaPorsi = (b && need > 0 && detailPorsi) ? detailPorsi.porsi : 0;
              return json({
                ok: false,
                insufficientStock: true,
                tersedia: tersediaPorsi,
                error: hideBahanInfo
                  ? 'Maaf, ketersediaan "' + (menuRow.nama || menu) + '" tidak mencukupi.'
                  : 'Stok bahan "' + (b ? b.nama : r.bahan_id) + '" tidak cukup untuk "' + (menuRow.nama || menu) + '" (sisa ' + Math.max(0, avail) + sat + ', butuh ' + need + sat + ').',
              }, 400);
            }
            plan.push({ b, need, avail, after });
          }
          if (isTungguOrder) {
            // Pesanan katalog (tunggu): cek-awal bahan tetap jalan, bahan TIDAK dipotong sampai diverifikasi (tunggu -> baru).
            batchStmts = [insertOrderStmt];
          } else {
            const overrideMap = new Map();
            const touchedBahanIds = [];
            for (const p of plan) {
              overrideMap.set(p.b.id, p.after);
              touchedBahanIds.push(p.b.id);
              batchStmts.push(
                env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                  .bind(p.after, now, p.b.id, auth.kode)
              );
              batchStmts.push(
                preparePergerakanStok(env, {
                  kedai: auth.kode,
                  menuId,
                  bahanId: p.b.id,
                  jenis: 'jual',
                  qty: -p.need,
                  stokSebelum: p.avail,
                  stokSesudah: p.after,
                  sebab: 'Order ' + meja + ' (' + status + ')',
                  refJenis: 'order',
                  refId: rid,
                  olehRole: actor.oleh_role,
                  olehNama: actor.oleh_nama,
                  now,
                })
              );
            }
            batchStmts.push(insertOrderStmt);
            const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, touchedBahanIds, now, overrideMap, { allBahan });
            batchStmts.push(...recalc.stmts);
            updatedMenusFromBahan = recalc.updatedMenus;
            preloadedFromBahan = recalc.preloaded || null;
            const menuStokSebelum = hitungPorsiDariRincian(rincianRows, bahanMap) ?? 0;
            const menuStokSesudah = recalc.porsiByMenuId.has(menuId) ? recalc.porsiByMenuId.get(menuId) : menuStokSebelum;
            batchStmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId,
                bahanId: null,
                jenis: 'jual',
                qty: -qty,
                stokSebelum: menuStokSebelum,
                stokSesudah: menuStokSesudah,
                sebab: 'Order ' + meja + ' (' + status + ')',
                refJenis: 'order',
                refId: rid,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
          }
        }
        if (priceAdjusted) {
          const logAksi = isOfflineOrder ? 'SELISIH_HARGA_OFFLINE' : 'SELISIH_TOTAL_ORDER';
          const logDetail = (isOfflineOrder ? 'Order offline ' : 'Order ') + rid + ' • ' + (menuRow.nama || menu) + ' x' + qty
            + ' • klien=' + (hasClientTotal ? clientTotalNum : '-') + ' (harga=' + (hasClientHarga ? clientHargaNum : '-') + ')'
            + ' • server=' + pricing.subtotal + ' (selisih=' + selisihTotal + ')';
          const logId = makeRowIdSafe('log_prc_' + rid.slice(0, 20) + '_' + Date.now().toString(36));
          const logOleh = String(actor.oleh_nama || auth.role || 'SISTEM').slice(0, 60);
          batchStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              logId,
              auth.kode,
              logAksi,
              logDetail.slice(0, 255),
              logOleh,
              String(hasClientTotal ? clientTotalNum : (hasClientHarga ? clientHargaNum : '')),
              String(pricing.subtotal),
              now,
              now
            )
          );
        }
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await env.DB.batch(batchStmts);
              break;
            } catch (bErr) {
              if (attempt === 0 && allowNegative && isCheckConstraintError(bErr)) {
                const migrated = await ensureMenusAllowNegativeStok(env);
                if (migrated) continue;
              }
              throw bErr;
            }
          }
        } catch (err) {
          if (isCheckConstraintError(err)) {
            return json({
              ok: false,
              insufficientStock: true,
              error: 'Stok "' + (menuRow.nama || menu) + '" tidak cukup.',
            }, 400);
          }
          if (isDuplicateConstraintError(err)) {
            const existingDup = await getD1RowById(env, 'orders', rid);
            return json({ ok: true, duplicateIgnored: true, row: existingDup || { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, meja, menu, menu_id: menuId, qty, status, harga: hargaStr, total: totalStr, harga_asli: hargaAsli, diskon, pelayan, kasir, bayar, items } });
          }
          throw err;
        }
        const created = await getD1RowById(env, 'orders', rid);
        broadcastToKedai(env, ctx, auth.kode, 'order_created', created, ALL_SHOP_ROLES);
        if (priceAdjusted) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: isOfflineOrder ? 'SELISIH_HARGA_OFFLINE' : 'SELISIH_TOTAL_ORDER',
            kedai: auth.kode,
            order_id: rid,
            dari: String(hasClientTotal ? clientTotalNum : ''),
            ke: String(pricing.subtotal),
          }, ['bos']);
        }
        let versiMenuOrder = null;
        if (updatedMenusFromBahan.length) {
          versiMenuOrder = await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromBahan, { preloaded: preloadedFromBahan });
        } else if (shouldBumpPorsiVersi) {
          versiMenuOrder = await broadcastMenuUpdates(env, ctx, auth.kode, [{
            menu_id: menuId,
            nama: String(menuRow.nama || menu),
            stok_sebelum: Number(menuRow.stok) || 0,
            stok_sesudah: porsiStokSesudah,
            menuRow: { ...menuRow, stok: porsiStokSesudah, updated_at: now, $updatedAt: now },
          }]);
        }
        const resp = {
          ok: true,
          row: created,
          serverRecalculated: true,
          priceAdjusted,
          selisihTotal,
          pricing,
        };
        if (versiMenuOrder !== null) resp.versi_menu = versiMenuOrder;
        if (priceNotice) resp.priceNotice = priceNotice;
        return json(resp);
      }
      if (path === '/api/order/update' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'orders', id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);

        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        if (raw.qty !== undefined) {
          return json({ ok: false, error: 'Field qty tidak boleh diubah lewat /api/order/update. Gunakan /api/order/split.' }, 400);
        }
        const curStatus = String(existing.status || '').toLowerCase();
        const isBosOrKasir = auth.role === 'bos' || auth.role === 'kasir';

        // Tolak pergantian menu / menu_id pada pesanan yang sudah dibuat
        if (raw.menu !== undefined && String(raw.menu).trim() !== String(existing.menu || '').trim()) {
          return json({ ok: false, error: 'Menu pesanan tidak boleh diubah. Batalkan lalu buat order baru.' }, 400);
        }
        if (raw.menu_id !== undefined && String(raw.menu_id).trim() !== String(existing.menu_id || '').trim()) {
          return json({ ok: false, error: 'menu_id pesanan tidak boleh diubah.' }, 400);
        }

        // Kunci pesanan yang sudah dibayar / selesai atau batal
        if (curStatus === 'selesai') {
          const triesNonSelesai = raw.status !== undefined && String(raw.status).trim().toLowerCase() !== 'selesai';
          const triesContentEdit =
            (raw.meja !== undefined && String(raw.meja).trim() !== String(existing.meja || '').trim())
            || (raw.harga !== undefined && !isExactSen(raw.harga, existing.harga))
            || (raw.total !== undefined && !isExactSen(raw.total, existing.total))
            || (raw.harga_asli !== undefined && Number(raw.harga_asli) !== Number(existing.harga_asli || 0))
            || (raw.diskon !== undefined && Number(raw.diskon) !== Number(existing.diskon || 0))
            || (raw.diskon_manual !== undefined && Number(raw.diskon_manual) > 0)
            || (raw.items !== undefined && String(raw.items || '').slice(0, 255) !== String(existing.items || ''))
            || (raw.bayar !== undefined && String(raw.bayar || '') !== String(existing.bayar || ''));
          if (triesNonSelesai || triesContentEdit) {
            return json({
              ok: false,
              code: 'ORDER_LOCKED',
              error: 'Order selesai terkunci, tidak bisa diubah status maupun isinya.',
              row: existing,
            }, 409);
          }
          return json({ ok: true, alreadyLocked: true, row: existing });
        }
        if (curStatus === 'batal') {
          const triesNonBatal = raw.status !== undefined && String(raw.status).trim().toLowerCase() !== 'batal';
          const triesContentEdit =
            raw.meja !== undefined
            || raw.harga !== undefined
            || raw.total !== undefined
            || raw.harga_asli !== undefined
            || raw.diskon !== undefined
            || raw.diskon_manual !== undefined
            || raw.items !== undefined
            || raw.bayar !== undefined;
          if (triesNonBatal || triesContentEdit) {
            return json({
              ok: false,
              code: 'ORDER_LOCKED',
              error: 'Order batal terkunci, tidak bisa diubah lagi.',
              row: existing,
            }, 409);
          }
          return json({ ok: true, row: existing });
        }

        if (raw.status !== undefined) {
          const nextStatus = String(raw.status).trim().toLowerCase();
          if ((auth.role === 'pelayan' || auth.role === 'dapur') && nextStatus === 'selesai') {
            return json({ ok: false, error: 'Peran "' + auth.role + '" tidak diizinkan menyelesaikan order.' }, 403);
          }
        }

        // Batasi peran untuk perubahan isi/harga/diskon/pembayaran
        const touchesPriceOrDiscount =
          raw.harga !== undefined
          || raw.total !== undefined
          || raw.harga_asli !== undefined
          || raw.diskon !== undefined
          || raw.diskon_manual !== undefined;
        const touchesPaymentFields = raw.bayar !== undefined || raw.kasir !== undefined;
        const changesMeja = raw.meja !== undefined && String(raw.meja).trim() !== String(existing.meja || '').trim();
        const changesItems = raw.items !== undefined && String(raw.items || '').slice(0, 255) !== String(existing.items || '');
        if (!isBosOrKasir && (touchesPriceOrDiscount || touchesPaymentFields || changesMeja || changesItems)) {
          return json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: 'Peran "' + auth.role + '" tidak diizinkan mengubah harga, diskon, isi, meja, atau pembayaran pesanan.',
          }, 403);
        }

        // Validasi nilai diskon manual & diskon persen bila dikirim oleh bos/kasir
        const hasDiskonPersen = raw.diskon !== undefined && raw.diskon !== null && String(raw.diskon).trim() !== '';
        let reqDiskonPersen = undefined;
        if (hasDiskonPersen) {
          const numD = Number(raw.diskon);
          if (!Number.isFinite(numD) || numD < 0 || numD > 100) {
            return json({ ok: false, error: 'Diskon persen harus antara 0 sampai 100.' }, 400);
          }
          reqDiskonPersen = Math.floor(numD);
        }
        const hasDiskonManual = raw.diskon_manual !== undefined && raw.diskon_manual !== null && String(raw.diskon_manual).trim() !== '';
        let reqDiskonManual = 0;
        if (hasDiskonManual) {
          const numDm = Number(raw.diskon_manual);
          if (!Number.isFinite(numDm) || numDm < 0) {
            return json({ ok: false, error: 'Diskon manual harus berupa angka 0 atau lebih.' }, 400);
          }
          reqDiskonManual = numDm;
        }

        const patch = {};
        if (raw.status !== undefined) patch.status = String(raw.status).trim().toLowerCase();
        if (raw.meja !== undefined && isBosOrKasir) patch.meja = String(raw.meja).trim();
        if (raw.pelayan !== undefined) patch.pelayan = String(raw.pelayan || '').slice(0, 60);
        if (raw.kasir !== undefined && isBosOrKasir) patch.kasir = String(raw.kasir || '').slice(0, 60);
        if (raw.bayar !== undefined && isBosOrKasir) patch.bayar = String(raw.bayar || '').slice(0, 40);
        if (raw.items !== undefined && isBosOrKasir) {
          // Pertahankan snapshot varian (v) agar harga tambahan varian tidak bisa dihapus diam-diam
          patch.items = mergeOrderMetaPreservingPricing(existing.items, String(raw.items || '').slice(0, 255));
        }

        const isFinishing = patch.status === 'selesai' && curStatus !== 'selesai';
        let priceAdjusted = false;
        let selisihTotal = 0;
        let priceNotice = '';
        let pricingSnapshot = null;
        let diskonAudit = null;
        let clientCompareVal = null;

        // Server selalu menghitung ulang harga/diskon/pajak/service dari snapshot pesanan di database
        if (isBosOrKasir && (touchesPriceOrDiscount || isFinishing || changesMeja || changesItems)) {
          const [pajakSettingRow, currencyRow] = await Promise.all([
            d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
            getShopCurrency(env, auth.kode),
          ]);
          const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});
          pricingSnapshot = computeSnapshotOrderPricing({
            existing,
            diskonOverride: reqDiskonPersen,
            diskonManualOverride: hasDiskonManual ? reqDiskonManual : undefined,
            mejaOverride: patch.meja !== undefined ? patch.meja : existing.meja,
            itemsOverride: patch.items !== undefined ? patch.items : existing.items,
            pajakCfg,
            currency: currencyRow,
          });
          if (hasDiskonManual && pricingSnapshot.diskonManualExceeds) {
            return json({
              ok: false,
              code: 'DISKON_INVALID',
              error: 'Diskon manual (' + pricingSnapshot.diskonManualRaw + ') tidak boleh melebihi subtotal pesanan (' + pricingSnapshot.subtotal + ').',
              serverSubtotal: pricingSnapshot.subtotal,
              serverTotal: pricingSnapshot.totalDenganPajak,
            }, 400);
          }

          if (pricingSnapshot.diskonPersenChanged || pricingSnapshot.diskonManual > 0) {
            diskonAudit = {
              dariPersen: pricingSnapshot.origDiscPersen,
              kePersen: pricingSnapshot.discPersen,
              diskonManual: pricingSnapshot.diskonManual,
              subtotalSebelum: pricingSnapshot.subtotal,
              subtotalSesudah: pricingSnapshot.subtotalSetelahDiskon,
              totalAkhir: pricingSnapshot.totalDenganPajak,
            };
          }

          // Cek selisih kiriman klien hanya untuk deteksi & log (TIDAK dipakai untuk hitungan)
          const hasClientTotal = raw.total !== undefined && raw.total !== null && String(raw.total).trim() !== '';
          const hasClientHarga = raw.harga !== undefined && raw.harga !== null && String(raw.harga).trim() !== '';
          const clientTotalNum = hasClientTotal ? Number(raw.total) : null;
          const clientHargaNum = hasClientHarga ? Number(raw.harga) : null;
          const tolEps = ORDER_TOTAL_TOLERANCE + 1e-9;
          const validClientTotal = clientTotalNum !== null && Number.isFinite(clientTotalNum);
          const validClientHarga = clientHargaNum !== null && Number.isFinite(clientHargaNum);
          const expectedTotalForWrite = isFinishing ? pricingSnapshot.totalDenganPajak : pricingSnapshot.subtotalSetelahDiskon;
          if (validClientTotal) {
            const diffPreTax = Math.abs(clientTotalNum - pricingSnapshot.subtotalSetelahDiskon);
            const diffWithTax = Math.abs(clientTotalNum - pricingSnapshot.totalDenganPajak);
            if (diffPreTax > tolEps && diffWithTax > tolEps) {
              priceAdjusted = true;
              clientCompareVal = clientTotalNum;
              selisihTotal = Math.round((expectedTotalForWrite - clientTotalNum) * 100) / 100;
            }
          } else if (validClientHarga) {
            const diffHarga = Math.abs(clientHargaNum - pricingSnapshot.hargaUnit);
            if (diffHarga > tolEps) {
              priceAdjusted = true;
              clientCompareVal = clientHargaNum;
              selisihTotal = Math.round((pricingSnapshot.hargaUnit - clientHargaNum) * 100) / 100;
            }
          }

          if (priceAdjusted) {
            priceNotice = 'Total disesuaikan ke hitungan server ' + expectedTotalForWrite + ' (nilai dari klien: ' + clientCompareVal + ').';
          }

          if (isFinishing) {
            patch.harga = String(pricingSnapshot.hargaUnit);
            patch.diskon = pricingSnapshot.discPersen;
            patch.total = String(pricingSnapshot.totalDenganPajak);
          } else if (pricingSnapshot.diskonPersenChanged || pricingSnapshot.diskonManual > 0 || (priceAdjusted && (raw.total !== undefined || raw.harga !== undefined))) {
            patch.harga = String(pricingSnapshot.hargaUnit);
            patch.diskon = pricingSnapshot.discPersen;
            patch.total = String(pricingSnapshot.subtotalSetelahDiskon);
          }
        }

        if (!Object.keys(patch).length && !priceAdjusted) {
          return json({ ok: false, error: 'Tidak ada data valid untuk diupdate.' }, 400);
        }

        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, auth.role ? auth.role.toUpperCase() : 'STAF');
        const actorNama = String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 20);
        const actorOlehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);

        const auditLogStmts = [];
        if (priceAdjusted && pricingSnapshot) {
          const expectedLogTotal = isFinishing ? pricingSnapshot.totalDenganPajak : pricingSnapshot.subtotalSetelahDiskon;
          const logDetail = ('Update order ' + id + ' • ' + (existing.menu || existing.menu_id) + ' x' + (Number(existing.qty) || 1)
            + ' • klien=' + (clientCompareVal !== null ? clientCompareVal : '-')
            + ' • server=' + expectedLogTotal + ' (selisih=' + selisihTotal + ')'
            + ' • oleh ' + actorOlehStr).slice(0, 255);
          auditLogStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe('log_upd_prc_' + id.slice(0, 14) + '_' + Date.now().toString(36)),
              auth.kode,
              'SELISIH_TOTAL_ORDER',
              logDetail,
              actorOlehStr,
              String(clientCompareVal !== null ? clientCompareVal : ''),
              String(expectedLogTotal),
              now,
              now
            )
          );
        }
        if (diskonAudit) {
          const parts = [];
          if (diskonAudit.kePersen !== diskonAudit.dariPersen) {
            parts.push('diskon ' + diskonAudit.dariPersen + '% -> ' + diskonAudit.kePersen + '%');
          }
          if (diskonAudit.diskonManual > 0) {
            parts.push('diskon_manual=' + diskonAudit.diskonManual);
          }
          const logDetail = ('Order ' + id + ' • ' + (existing.menu || existing.menu_id) + ' x' + (Number(existing.qty) || 1)
            + ' • ' + parts.join(', ')
            + ' • sub=' + diskonAudit.subtotalSebelum + ' -> ' + diskonAudit.subtotalSesudah
            + ' • total=' + diskonAudit.totalAkhir
            + ' • oleh ' + actorOlehStr).slice(0, 255);
          auditLogStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe('log_disc_' + id.slice(0, 16) + '_' + Date.now().toString(36)),
              auth.kode,
              'DISKON_MANUAL',
              logDetail,
              actorOlehStr,
              String(diskonAudit.subtotalSebelum),
              String(diskonAudit.subtotalSesudah),
              now,
              now
            )
          );
        }

        const cols = Object.keys(patch);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = [...cols.map(c => patch[c]), now, id];

        const isVerifying = patch.status === 'baru' && curStatus === 'tunggu';
        const isAlreadyVerifiedRetry = patch.status === 'baru' && curStatus === 'baru';
        const isCancelling = patch.status === 'batal' && curStatus !== 'batal';
        const shouldReturnStock = isCancelling && curStatus === 'baru';
        const shouldLogBuang = isCancelling && (curStatus === 'masak' || curStatus === 'siap' || curStatus === 'antar');
        let didReturBatch = false;
        let updatedMenusFromRetur = [];
        let preloadedFromRetur = null;
        let verifyMeta = null;

        if (isVerifying) {
          if (auth.role === 'dapur') {
            return json({ ok: false, error: 'Peran "dapur" tidak diizinkan memverifikasi pesanan menunggu.' }, 403);
          }
          const allowForce = auth.role === 'bos' || auth.role === 'kasir';
          const paksaFlag = Boolean(body?.paksa || raw?.paksa);
          const plan = await buildVerifikasiOrdersPlan(env, auth, [existing], {
            paksa: allowForce && paksaFlag,
            allowNegative: allowForce,
            allowSoldOut: allowForce,
            pelayanName: patch.pelayan,
            kasirName: patch.kasir,
            now,
          });
          if (!plan.ok) {
            return json({
              ok: false,
              insufficientStock: Boolean(plan.insufficientStock),
              markedSoldOut: Boolean(plan.markedSoldOut),
              needConfirm: Boolean(plan.needConfirm),
              masalah: plan.masalah || [],
              error: plan.error,
            }, plan.status || 400);
          }
          // Atomic claim guard: hanya satu permintaan yang bisa mengubah tunggu -> baru
          const claimRes = await d1Run(
            env,
            "UPDATE orders SET " + sets.join(', ') + " WHERE id = ? AND kedai = ? AND status = 'tunggu'",
            [...vals, auth.kode]
          );
          if (claimRes && claimRes.meta && claimRes.meta.changes === 0) {
            const curRow = await getD1RowById(env, 'orders', id);
            return json({ ok: true, alreadyVerified: true, row: curRow || existing });
          }
          try {
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                await env.DB.batch([...plan.stmts, ...auditLogStmts]);
                break;
              } catch (bErr) {
                if (attempt === 0 && allowForce && isCheckConstraintError(bErr)) {
                  const migrated = await ensureMenusAllowNegativeStok(env);
                  if (migrated) continue;
                }
                throw bErr;
              }
            }
          } catch (vErr) {
            // Rollback status agar tidak ada pesanan 'baru' tanpa pemotongan stok
            await d1Run(env, "UPDATE orders SET status = 'tunggu', updated_at = ? WHERE id = ? AND kedai = ?", [now, id, auth.kode]).catch(() => {});
            if (isCheckConstraintError(vErr)) {
              return json({ ok: false, insufficientStock: true, error: 'Stok "' + (existing.menu || existing.menu_id) + '" tidak cukup.' }, 400);
            }
            throw vErr;
          }
          didReturBatch = true;
          updatedMenusFromRetur = plan.updatedMenus || [];
          preloadedFromRetur = plan.preloaded || null;
          verifyMeta = { paksa: plan.isPaksa, logAksi: plan.logAksi, logDetail: plan.logDetail };
        } else if (shouldReturnStock) {
          const updateOrderStmt = env.DB.prepare('UPDATE orders SET ' + sets.join(', ') + ' WHERE id = ?').bind(...vals);
          const sebab = String(raw?.sebab ?? body?.sebab ?? ('Batal order dari status ' + curStatus)).trim();
          const ret = await buildReturOrderStokStmts(env, auth, existing, id, updateOrderStmt, now, sebab);
          if (ret.didRetur) {
            await env.DB.batch([...ret.stmts, ...auditLogStmts]);
            didReturBatch = true;
            updatedMenusFromRetur = ret.updatedMenus || [];
            preloadedFromRetur = ret.preloaded || null;
          }
        } else if (shouldLogBuang) {
          const updateOrderStmt = env.DB.prepare('UPDATE orders SET ' + sets.join(', ') + ' WHERE id = ?').bind(...vals);
          const sebabRaw = String(raw?.sebab ?? body?.sebab ?? ('Batal order dari status ' + curStatus)).trim();
          const mId = existing.menu_id ? String(existing.menu_id) : null;
          let curStok = 0;
          if (mId) {
            const mRow = await getD1RowById(env, 'menus', mId);
            if (mRow) curStok = Number(mRow.stok) || 0;
          }
          const psStmt = preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId: mId,
            jenis: 'penyesuaian',
            qty: 0,
            stokSebelum: curStok,
            stokSesudah: curStok,
            sebab: ('Buang: ' + sebabRaw).slice(0, 200),
            refJenis: 'batal_buang',
            refId: id,
            olehRole: actorRole,
            olehNama: actorNama,
            now,
          });
          const logDetail = (existing.menu || mId || id) + ' x' + (Number(existing.qty) || 0)
            + ' • batal dari ' + curStatus + ' (buang, stok tidak kembali) • ' + sebabRaw
            + ' • oleh ' + actorOlehStr + ' • ' + now;
          const logStmt = prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'BATAL_BUANG',
            detail: logDetail,
            oleh: actorOlehStr,
            dari: curStatus,
            ke: 'batal',
            now,
          });
          await env.DB.batch([updateOrderStmt, psStmt, logStmt, ...auditLogStmts]);
          didReturBatch = true;
        }
        if (!didReturBatch) {
          if (auditLogStmts.length && cols.length) {
            const updStmt = env.DB.prepare('UPDATE orders SET ' + sets.join(', ') + ' WHERE id = ?').bind(...vals);
            await env.DB.batch([updStmt, ...auditLogStmts]);
          } else if (auditLogStmts.length) {
            await env.DB.batch(auditLogStmts);
          } else {
            await d1Run(env, 'UPDATE orders SET ' + sets.join(', ') + ' WHERE id = ?', vals);
          }
        }
        const updated = await getD1RowById(env, 'orders', id);
        broadcastToKedai(env, ctx, auth.kode, 'order_updated', updated, ALL_SHOP_ROLES);
        if (verifyMeta) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: verifyMeta.logAksi,
            kedai: auth.kode,
            order_id: id,
            detail: verifyMeta.logDetail,
          }, ['bos']);
        }
        if (priceAdjusted && pricingSnapshot) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'SELISIH_TOTAL_ORDER',
            kedai: auth.kode,
            order_id: id,
            dari: String(clientCompareVal !== null ? clientCompareVal : ''),
            ke: String(isFinishing ? pricingSnapshot.totalDenganPajak : pricingSnapshot.subtotalSetelahDiskon),
          }, ['bos']);
        }
        if (diskonAudit) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'DISKON_MANUAL',
            kedai: auth.kode,
            order_id: id,
            oleh: actorOlehStr,
            dari: String(diskonAudit.subtotalSebelum),
            ke: String(diskonAudit.subtotalSesudah),
          }, ['bos']);
        }
        if (updatedMenusFromRetur.length) {
          await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromRetur, { preloaded: preloadedFromRetur });
        }
        const resp = { ok: true, row: updated };
        if (isAlreadyVerifiedRetry) resp.alreadyVerified = true;
        if (verifyMeta) resp.paksa = verifyMeta.paksa;
        if (pricingSnapshot) {
          resp.serverRecalculated = true;
          resp.priceAdjusted = priceAdjusted;
          resp.selisihTotal = selisihTotal;
          resp.pricing = pricingSnapshot;
          if (priceNotice) resp.priceNotice = priceNotice;
        }
        return json(resp);
      }
      if (path === '/api/order/verifikasi-grup' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const reqIds = Array.isArray(body?.order_ids)
          ? Array.from(new Set(body.order_ids.map((x) => String(x || '').trim()).filter(Boolean)))
          : [];
        const mejaFilter = String(body?.meja || '').trim();
        const grupFilter = String(body?.grup || '').trim();
        if (!reqIds.length && !mejaFilter) {
          return json({ ok: false, error: 'order_ids atau meja wajib diisi.' }, 400);
        }

        let targetRows = [];
        if (reqIds.length) {
          const fetchedMap = await getD1RowsByIds(env, 'orders', reqIds);
          const allMejaRows = [];
          for (const oid of reqIds) {
            const row = fetchedMap.get(oid);
            if (!row) continue;
            if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) {
              return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
            }
            allMejaRows.push(row);
          }
          targetRows = allMejaRows.filter((r) => String(r.status || '').toLowerCase() === 'tunggu');
          if (!targetRows.length) {
            return json({ ok: true, alreadyVerified: true, updatedIds: [], rows: allMejaRows });
          }
        } else {
          const candidates = await d1All(
            env,
            'orders',
            "SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = 'tunggu' ORDER BY created_at ASC",
            [auth.kode, mejaFilter]
          );
          targetRows = grupFilter
            ? candidates.filter((r) => String(parseOrderMetaServer(r.items).g || '').trim() === grupFilter)
            : candidates;
          if (!targetRows.length) {
            return json({ ok: true, alreadyVerified: true, updatedIds: [], rows: [] });
          }
        }

        const allowForce = auth.role === 'bos' || auth.role === 'kasir';
        const paksaFlag = Boolean(body?.paksa);
        const pelayanVal = body?.pelayan !== undefined ? String(body.pelayan || '').slice(0, 60) : undefined;
        const kasirVal = body?.kasir !== undefined ? String(body.kasir || '').slice(0, 60) : undefined;
        const now = new Date().toISOString();

        const plan = await buildVerifikasiOrdersPlan(env, auth, targetRows, {
          paksa: allowForce && paksaFlag,
          allowNegative: allowForce,
          allowSoldOut: allowForce,
          pelayanName: pelayanVal,
          kasirName: kasirVal,
          grupLabel: grupFilter || String(parseOrderMetaServer(targetRows[0].items).g || '').trim() || '',
          now,
        });
        if (!plan.ok) {
          return json({
            ok: false,
            insufficientStock: Boolean(plan.insufficientStock),
            markedSoldOut: Boolean(plan.markedSoldOut),
            needConfirm: Boolean(plan.needConfirm),
            masalah: plan.masalah || [],
            error: plan.error,
          }, plan.status || 400);
        }

        // Klaim semua baris tunggu secara atomik dalam satu batch
        const claimStmts = targetRows.map((ord) => {
          const setCols = ["status = 'baru'", 'updated_at = ?'];
          const bindVals = [now];
          if (pelayanVal !== undefined && pelayanVal !== '') {
            setCols.push('pelayan = ?');
            bindVals.push(pelayanVal);
          }
          if (kasirVal !== undefined && kasirVal !== '') {
            setCols.push('kasir = ?');
            bindVals.push(kasirVal);
          }
          bindVals.push(ord.id, auth.kode);
          return env.DB.prepare(
            "UPDATE orders SET " + setCols.join(', ') + " WHERE id = ? AND kedai = ? AND status = 'tunggu'"
          ).bind(...bindVals);
        });

        const claimResults = await env.DB.batch(claimStmts);
        const wonIds = [];
        for (let i = 0; i < targetRows.length; i++) {
          const ch = claimResults[i] && claimResults[i].meta ? Number(claimResults[i].meta.changes) : 0;
          if (ch > 0) wonIds.push(targetRows[i].id);
        }
        if (wonIds.length === 0) {
          return json({ ok: true, alreadyVerified: true, updatedIds: [], rows: [] });
        }
        if (wonIds.length !== targetRows.length) {
          const revertStmts = wonIds.map((oid) =>
            env.DB.prepare("UPDATE orders SET status = 'tunggu', updated_at = ? WHERE id = ? AND kedai = ?").bind(now, oid, auth.kode)
          );
          await env.DB.batch(revertStmts).catch(() => {});
          return json({ ok: false, error: 'Sebagian pesanan dalam grup sudah berubah status oleh pengguna lain. Muat ulang dan coba lagi.' }, 409);
        }

        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await env.DB.batch(plan.stmts);
              break;
            } catch (bErr) {
              if (attempt === 0 && allowForce && isCheckConstraintError(bErr)) {
                const migrated = await ensureMenusAllowNegativeStok(env);
                if (migrated) continue;
              }
              throw bErr;
            }
          }
        } catch (vErr) {
          const revertStmts = wonIds.map((oid) =>
            env.DB.prepare("UPDATE orders SET status = 'tunggu', updated_at = ? WHERE id = ? AND kedai = ?").bind(now, oid, auth.kode)
          );
          await env.DB.batch(revertStmts).catch(() => {});
          if (isCheckConstraintError(vErr)) {
            return json({ ok: false, insufficientStock: true, error: 'Stok tidak mencukupi untuk memverifikasi grup ini.' }, 400);
          }
          throw vErr;
        }

        const updatedMap = await getD1RowsByIds(env, 'orders', wonIds);
        const updatedRows = [];
        for (const oid of wonIds) {
          const r = updatedMap.get(oid);
          if (r) updatedRows.push(r);
        }
        broadcastOrderUpdates(env, ctx, auth.kode, updatedRows, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, auth.kode, 'log_created', {
          aksi: plan.logAksi,
          kedai: auth.kode,
          detail: plan.logDetail,
        }, ['bos']);
        if (plan.updatedMenus && plan.updatedMenus.length) {
          await broadcastMenuUpdates(env, ctx, auth.kode, plan.updatedMenus, { preloaded: plan.preloaded });
        }
        return json({
          ok: true,
          updatedIds: wonIds,
          rows: updatedRows,
          paksa: plan.isPaksa,
          masalah: plan.masalah || [],
        });
      }
      if (path === '/api/order/tolak-grup' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const reqIds = Array.isArray(body?.order_ids)
          ? Array.from(new Set(body.order_ids.map((x) => String(x || '').trim()).filter(Boolean)))
          : [];
        const mejaFilter = String(body?.meja || '').trim();
        const grupFilter = String(body?.grup || '').trim();
        if (!reqIds.length && !mejaFilter) {
          return json({ ok: false, error: 'order_ids atau meja wajib diisi.' }, 400);
        }

        let targetRows = [];
        if (reqIds.length) {
          const fetchedMap = await getD1RowsByIds(env, 'orders', reqIds);
          for (const oid of reqIds) {
            const row = fetchedMap.get(oid);
            if (!row) continue;
            if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) {
              return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
            }
            if (String(row.status || '').toLowerCase() === 'tunggu') targetRows.push(row);
          }
        } else {
          const candidates = await d1All(
            env,
            'orders',
            "SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = 'tunggu' ORDER BY created_at ASC",
            [auth.kode, mejaFilter]
          );
          targetRows = grupFilter
            ? candidates.filter((r) => String(parseOrderMetaServer(r.items).g || '').trim() === grupFilter)
            : candidates;
        }
        if (!targetRows.length) {
          return json({ ok: true, rejectedIds: [], rows: [] });
        }

        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, body?.pelayan || body?.kasir || '');
        const olehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role) + ')').slice(0, 60);
        const mejaLabel = String(targetRows[0].meja || mejaFilter || '-');
        const grupTag = grupFilter ? `grup ${grupFilter} • ` : '';
        const summary = targetRows.map((o) => `${o.menu || o.menu_id} x${Math.max(1, Math.floor(Number(o.qty) || 1))}`).join(', ');
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'TOLAK_QR_GRUP',
          detail: `${mejaLabel} • ${grupTag}${summary} • ditolak oleh ${olehStr} • ${now}`,
          oleh: olehStr,
          dari: 'tunggu',
          ke: 'batal',
          now,
        });

        const stmts = targetRows.map((ord) =>
          env.DB.prepare("UPDATE orders SET status = 'batal', updated_at = ? WHERE id = ? AND kedai = ? AND status = 'tunggu'")
            .bind(now, ord.id, auth.kode)
        );
        stmts.push(logStmt);
        const results = await env.DB.batch(stmts);
        const rejectedIds = [];
        for (let i = 0; i < targetRows.length; i++) {
          const ch = results[i] && results[i].meta ? Number(results[i].meta.changes) : 0;
          if (ch > 0) rejectedIds.push(targetRows[i].id);
        }
        const updatedMap = rejectedIds.length ? await getD1RowsByIds(env, 'orders', rejectedIds) : new Map();
        const updatedRows = [];
        for (const oid of rejectedIds) {
          const r = updatedMap.get(oid);
          if (r) {
            updatedRows.push(r);
            broadcastToKedai(env, ctx, auth.kode, 'order_updated', r, ALL_SHOP_ROLES);
          }
        }
        return json({ ok: true, rejectedIds, rows: updatedRows });
      }
      if (path === '/api/order/split' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order asal wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'orders', id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const curStatus = String(existing.status || '').toLowerCase();
        if (curStatus === 'selesai' || curStatus === 'batal') {
          return json({ ok: false, code: 'ORDER_LOCKED', error: 'Order berstatus "' + curStatus + '" tidak dapat di-split.', row: existing }, 409);
        }
        const origQty = Math.floor(Number(existing.qty) || 0);
        if (origQty <= 0) {
          return json({ ok: false, error: 'Qty pesanan asal tidak valid.' }, 400);
        }

        const [pajakSettingRow, currencyRow] = await Promise.all([
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          getShopCurrency(env, auth.kode),
        ]);
        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});

        // Validasi opsional split nominal / multi-pembayaran: jumlah semua split wajib persis sama dengan total server
        if (Array.isArray(body?.splits)) {
          if (!body.splits.length) {
            return json({ ok: false, code: 'SPLIT_TOTAL_MISMATCH', error: 'Daftar splits tidak boleh kosong.' }, 400);
          }
          const origPricing = computeSnapshotOrderPricing({
            existing,
            qtyOverride: origQty,
            pajakCfg,
            currency: currencyRow,
          });
          let sumSplit = 0;
          for (const sp of body.splits) {
            const amt = typeof sp === 'object' && sp !== null ? Number(sp.total ?? sp.jumlah ?? sp.amount) : Number(sp);
            if (!Number.isFinite(amt) || amt <= 0) {
              return json({ ok: false, code: 'SPLIT_INVALID', error: 'Setiap nominal split harus lebih dari 0.' }, 400);
            }
            sumSplit += amt;
          }
          sumSplit = roundSen(sumSplit);
          if (!isExactSen(sumSplit, origPricing.totalDenganPajak)) {
            return json({
              ok: false,
              code: 'SPLIT_TOTAL_MISMATCH',
              error: 'Jumlah semua split (' + sumSplit + ') harus sama persis dengan total server (' + origPricing.totalDenganPajak + ').',
              serverTotal: origPricing.totalDenganPajak,
              clientSum: sumSplit,
              row: existing,
            }, 400);
          }
        }

        const rawQtyBayar = Number(body?.qtyBayar);
        const qtyBayar = Math.floor(rawQtyBayar);
        if (!Number.isFinite(rawQtyBayar) || rawQtyBayar !== qtyBayar || qtyBayar <= 0) {
          return json({ ok: false, error: 'qtyBayar wajib bilangan bulat lebih dari 0.' }, 400);
        }
        if (qtyBayar >= origQty) {
          return json({
            ok: false,
            code: 'SPLIT_QTY_EXCEEDED',
            error: 'qtyBayar harus kurang dari qty pesanan asal (' + origQty + ').',
            origQty,
            row: existing,
          }, 400);
        }

        const splitRid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const dupSplit = await getD1RowById(env, 'orders', splitRid);
          if (dupSplit) {
            return json({ ok: true, duplicateIgnored: true, originalRow: existing, row: dupSplit });
          }
        }

        // Validasi diskon opsional untuk split (hanya bos/kasir, sudah dibatasi auth di atas)
        const hasDiskonPersen = body?.diskon !== undefined && body?.diskon !== null && String(body.diskon).trim() !== '';
        let reqDiskonPersen = undefined;
        if (hasDiskonPersen) {
          const numD = Number(body.diskon);
          if (!Number.isFinite(numD) || numD < 0 || numD > 100) {
            return json({ ok: false, error: 'Diskon persen harus antara 0 sampai 100.' }, 400);
          }
          reqDiskonPersen = Math.floor(numD);
        }
        const hasDiskonManual = body?.diskon_manual !== undefined && body?.diskon_manual !== null && String(body.diskon_manual).trim() !== '';
        let reqDiskonManual = 0;
        if (hasDiskonManual) {
          const numDm = Number(body.diskon_manual);
          if (!Number.isFinite(numDm) || numDm < 0) {
            return json({ ok: false, error: 'Diskon manual harus berupa angka 0 atau lebih.' }, 400);
          }
          reqDiskonManual = numDm;
        }

        const sisaQty = origQty - qtyBayar;
        const itemsVal = body?.items !== undefined
          ? mergeOrderMetaPreservingPricing(existing.items, String(body.items || '').slice(0, 255))
          : String(existing.items || '').slice(0, 255);

        const origPricingAll = computeSnapshotOrderPricing({
          existing,
          qtyOverride: origQty,
          pajakCfg,
          currency: currencyRow,
        });
        const paidPricing = computeSnapshotOrderPricing({
          existing,
          qtyOverride: qtyBayar,
          diskonOverride: reqDiskonPersen,
          diskonManualOverride: hasDiskonManual ? reqDiskonManual : undefined,
          itemsOverride: itemsVal,
          pajakCfg,
          currency: currencyRow,
        });
        if (hasDiskonManual && paidPricing.diskonManualExceeds) {
          return json({
            ok: false,
            code: 'DISKON_INVALID',
            error: 'Diskon manual (' + paidPricing.diskonManualRaw + ') tidak boleh melebihi subtotal split (' + paidPricing.subtotal + ').',
            serverSubtotal: paidPricing.subtotal,
            serverTotal: paidPricing.totalDenganPajak,
          }, 400);
        }
        const sisaPricing = computeSnapshotOrderPricing({
          existing,
          qtyOverride: sisaQty,
          pajakCfg,
          currency: currencyRow,
        });

        // Tolak jika nominal total/sisaTotal kiriman client tidak sama persis dengan hitungan server
        if (body?.total !== undefined && body?.total !== null && String(body.total).trim() !== '') {
          const clientPaidTotal = Number(body.total);
          if (!Number.isFinite(clientPaidTotal) || !isExactSen(clientPaidTotal, paidPricing.totalDenganPajak)) {
            return json({
              ok: false,
              code: 'SPLIT_TOTAL_MISMATCH',
              error: 'Total split (' + body.total + ') tidak sesuai total server (' + paidPricing.totalDenganPajak + '). Muat ulang pesanan dan coba lagi.',
              serverTotal: paidPricing.totalDenganPajak,
              serverSubtotal: paidPricing.subtotalSetelahDiskon,
              serverSisaTotal: sisaPricing.subtotal,
              serverOrderTotal: origPricingAll.totalDenganPajak,
              row: existing,
            }, 400);
          }
        }
        if (body?.sisaTotal !== undefined && body?.sisaTotal !== null && String(body.sisaTotal).trim() !== '') {
          const clientSisaTotal = Number(body.sisaTotal);
          if (!Number.isFinite(clientSisaTotal) || !isExactSen(clientSisaTotal, sisaPricing.subtotal)) {
            return json({
              ok: false,
              code: 'SPLIT_TOTAL_MISMATCH',
              error: 'Sisa total split (' + body.sisaTotal + ') tidak sesuai hitungan server (' + sisaPricing.subtotal + '). Muat ulang pesanan dan coba lagi.',
              serverTotal: paidPricing.totalDenganPajak,
              serverSubtotal: paidPricing.subtotalSetelahDiskon,
              serverSisaTotal: sisaPricing.subtotal,
              serverOrderTotal: origPricingAll.totalDenganPajak,
              row: existing,
            }, 400);
          }
        }

        const sisaTotalStr = String(sisaPricing.subtotal);
        const paidTotalStr = String(paidPricing.totalDenganPajak);
        const hargaAsliVal = Math.round(paidPricing.snapHargaAsli);
        const diskonVal = paidPricing.discPersen;
        const kasirVal = body?.kasir !== undefined ? String(body.kasir || '').slice(0, 60) : String(existing.kasir || '').slice(0, 60);
        const bayarVal = body?.bayar !== undefined ? String(body.bayar || '').slice(0, 40) : String(existing.bayar || '').slice(0, 40);
        const now = new Date().toISOString();

        // Atomic claim guard: cegah double-pay / balapan qty atau perubahan status yang membuat total bayar > qty asal
        const claimRes = await d1Run(
          env,
          'UPDATE orders SET qty = ?, total = ?, updated_at = ? WHERE id = ? AND kedai = ? AND qty = ? AND status = ?',
          [sisaQty, sisaTotalStr, now, id, auth.kode, origQty, String(existing.status || '')]
        );
        if (claimRes && claimRes.meta && Number(claimRes.meta.changes) === 0) {
          const freshOrig = await getD1RowById(env, 'orders', id);
          return json({
            ok: false,
            code: 'ORDER_CHANGED',
            error: 'Qty atau status pesanan sudah berubah oleh transaksi lain. Muat ulang dan periksa sisa qty.',
            row: freshOrig || existing,
          }, 409);
        }

        const insSplitStmt = env.DB.prepare(
          'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          splitRid,
          auth.kode,
          String(existing.meja || ''),
          String(existing.menu || ''),
          String(existing.menu_id || ''),
          qtyBayar,
          'selesai',
          String(paidPricing.hargaUnit),
          paidTotalStr,
          hargaAsliVal,
          diskonVal,
          String(existing.pelayan || ''),
          kasirVal,
          bayarVal,
          itemsVal,
          now,
          now
        );
        const splitBatch = [insSplitStmt];
        const hasSplitDiscAudit = paidPricing.diskonPersenChanged || paidPricing.diskonManual > 0;
        if (hasSplitDiscAudit) {
          const actor = getActorFromAuth(auth, kasirVal || auth.role.toUpperCase());
          const actorOlehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role).slice(0, 16) + ')').slice(0, 60);
          const dParts = [];
          if (paidPricing.diskonPersenChanged) dParts.push('diskon ' + paidPricing.origDiscPersen + '% -> ' + paidPricing.discPersen + '%');
          if (paidPricing.diskonManual > 0) dParts.push('diskon_manual=' + paidPricing.diskonManual);
          const dDetail = ('Split ' + splitRid + ' dari ' + id + ' • ' + (existing.menu || existing.menu_id) + ' x' + qtyBayar
            + ' • ' + dParts.join(', ') + ' • total=' + paidPricing.totalDenganPajak + ' • oleh ' + actorOlehStr).slice(0, 255);
          splitBatch.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe('log_sdisc_' + splitRid.slice(0, 14) + '_' + Date.now().toString(36)),
              auth.kode,
              'DISKON_MANUAL',
              dDetail,
              actorOlehStr,
              String(paidPricing.subtotal),
              String(paidPricing.subtotalSetelahDiskon),
              now,
              now
            )
          );
        }
        try {
          await env.DB.batch(splitBatch);
        } catch (err) {
          // Kembalikan qty & total pesanan asal bila insert split gagal
          await d1Run(
            env,
            'UPDATE orders SET qty = ?, total = ?, updated_at = ? WHERE id = ? AND kedai = ?',
            [origQty, String(existing.total || '0'), now, id, auth.kode]
          ).catch(() => {});
          if (isDuplicateConstraintError(err)) {
            const dupSplit = await getD1RowById(env, 'orders', splitRid);
            const curOrig = await getD1RowById(env, 'orders', id);
            return json({ ok: true, duplicateIgnored: true, originalRow: curOrig || existing, row: dupSplit });
          }
          throw err;
        }
        const [originalRow, createdSplit] = await Promise.all([
          getD1RowById(env, 'orders', id),
          getD1RowById(env, 'orders', splitRid),
        ]);
        broadcastToKedai(env, ctx, auth.kode, 'order_updated', originalRow, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, auth.kode, 'order_created', createdSplit, ALL_SHOP_ROLES);
        if (hasSplitDiscAudit) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'DISKON_MANUAL',
            kedai: auth.kode,
            order_id: splitRid,
            dari: String(paidPricing.subtotal),
            ke: String(paidPricing.subtotalSetelahDiskon),
          }, ['bos']);
        }
        return json({ ok: true, originalRow, row: createdSplit, serverRecalculated: true, pricing: paidPricing });
      }
      if (path === '/api/order/delete' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'orders', id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const curStatus = String(existing.status || '').trim().toLowerCase();
        if (curStatus === 'batal' || curStatus === 'tunggu') {
          // Pesanan 'tunggu' belum memotong stok, jadi hapus tidak meretur stok.
          await d1Run(env, 'DELETE FROM orders WHERE id = ?', [id]);
          broadcastToKedai(env, ctx, auth.kode, 'order_deleted', { id }, ALL_SHOP_ROLES);
          return json({ ok: true });
        }
        if (curStatus !== 'baru') {
          return json({ ok: false, error: 'Pesanan berstatus "' + (curStatus || 'tidak dikenal') + '" tidak boleh dihapus.' }, 409);
        }
        const now = new Date().toISOString();
        const delStmt = env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(id);
        const sebab = String(body?.sebab || ('Hapus order dari status ' + curStatus)).trim();
        const ret = await buildReturOrderStokStmts(env, auth, existing, id, delStmt, now, sebab);
        let updatedMenusFromRetur = [];
        let preloadedFromRetur = null;
        if (ret.didRetur) {
          await env.DB.batch(ret.stmts);
          updatedMenusFromRetur = ret.updatedMenus || [];
          preloadedFromRetur = ret.preloaded || null;
        } else {
          await d1Run(env, 'DELETE FROM orders WHERE id = ?', [id]);
        }
        broadcastToKedai(env, ctx, auth.kode, 'order_deleted', { id }, ALL_SHOP_ROLES);
        if (updatedMenusFromRetur.length) {
          await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromRetur, { preloaded: preloadedFromRetur });
        }
        return json({ ok: true });
      }

      // LOG PROXY (/api/log/*)
      if (path === '/api/log/list' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? ORDER BY created_at DESC LIMIT 100', [auth.kode]);
        return json({ ok: true, rows });
      }
      if (path === '/api/log/create' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const aksi = String(raw?.aksi || 'INFO').slice(0, 60);
        const detail = String(raw?.detail || '').slice(0, 250);
        const oleh = String(raw?.oleh || auth.role.toUpperCase()).slice(0, 60);
        const dari = String(raw?.dari || '').slice(0, 60);
        const ke = String(raw?.ke || '').slice(0, 60);
        const rid = makeRowIdSafe(body?.rowId);
        const now = new Date().toISOString();
        try {
          await d1Run(
            env,
            'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, auth.kode, aksi, detail, oleh, dari, ke, now, now]
          );
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, aksi, detail, oleh, dari, ke } });
          throw err;
        }
        const created = await getD1RowById(env, 'logs', rid);
        broadcastToKedai(env, ctx, auth.kode, 'log_created', created, ['bos', 'kasir']);
        return json({ ok: true, row: created });
      }

      // SETTINGS PROXY (key = keyPrefix + '_' + kode, value = JSON.stringify(data))
      if (path === '/api/setting/get' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const keyPrefix = String(body?.keyPrefix || body?.prefix || body?.key || '').trim();
        if (!keyPrefix) return json({ ok: false, error: 'keyPrefix wajib diisi.' }, 400);
        if (auth.isKatalog && !PUBLIC_KATALOG_SETTINGS.has(keyPrefix)) {
          return json({ ok: false, error: 'Akses setting privat ditolak untuk katalog.' }, 403);
        }
        const key = keyPrefix + '_' + auth.kode;
        if (keyPrefix === 'katalog_extra') {
          const bucket = getMemCacheBucket(env);
          const now = Date.now();
          const memKey = 'extra:' + auth.kode;
          if (bucket && bucket.katalog.has(memKey)) {
            const cached = bucket.katalog.get(memKey);
            if (cached && cached.expiresAt > now) {
              return json({ ok: true, key, data: cached.value, cacheHit: true });
            }
            bucket.katalog.delete(memKey);
          }
          const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
          let parsed = null;
          if (row && row.value !== undefined && row.value !== null && row.value !== '') {
            try { parsed = JSON.parse(String(row.value)); } catch (_) { parsed = row.value; }
          }
          if (bucket) bucket.katalog.set(memKey, { value: parsed, expiresAt: now + MEM_TTL_KATALOG_MS });
          return json({ ok: true, key, data: parsed });
        }
        const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
        let parsed = null;
        if (row && row.value !== undefined && row.value !== null && row.value !== '') {
          try { parsed = JSON.parse(String(row.value)); } catch (_) { parsed = row.value; }
        }
        return json({ ok: true, key, data: parsed });
      }
      if (path === '/api/setting/set' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const keyPrefix = String(body?.keyPrefix || body?.prefix || body?.key || '').trim();
        if (!keyPrefix) return json({ ok: false, error: 'keyPrefix wajib diisi.' }, 400);
        if (auth.role !== 'bos' && !keyPrefix.startsWith('shift_')) {
          return json({ ok: false, error: 'Hanya BOS yang boleh mengubah pengaturan "' + keyPrefix + '".' }, 403);
        }
        const key = keyPrefix + '_' + auth.kode;
        const value = JSON.stringify(body?.data === undefined ? null : body.data);
        const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
        const now = new Date().toISOString();
        if (existing) {
          await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [value, now, existing.id]);
          if (keyPrefix === 'tz') invalidateShopTzCache(env, auth.kode);
          if (keyPrefix === 'katalog_extra') invalidateShopKatalogCache(env, auth.kode);
          const versiMenuSet = keyPrefix === 'menu_opsi' ? await bumpShopMenuVersion(env, auth.kode) : null;
          const updated = await getD1RowById(env, 'settings', existing.id);
          broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) }, ALL_SHOP_ROLES);
          return json({ ok: true, key, row: updated, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) });
        }
        const rid = makeRowIdSafe();
        await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, key, value, now, now]);
        if (keyPrefix === 'tz') invalidateShopTzCache(env, auth.kode);
        if (keyPrefix === 'katalog_extra') invalidateShopKatalogCache(env, auth.kode);
        const versiMenuSet = keyPrefix === 'menu_opsi' ? await bumpShopMenuVersion(env, auth.kode) : null;
        const created = await getD1RowById(env, 'settings', rid);
        broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) }, ALL_SHOP_ROLES);
        return json({ ok: true, key, row: created, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) });
      }

      // PENGATURAN KATALOG PROXY
      if (path === '/api/pengaturan/get' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bucket = getMemCacheBucket(env);
        const now = Date.now();
        if (bucket && bucket.katalog.has(auth.kode)) {
          const cached = bucket.katalog.get(auth.kode);
          if (cached && cached.expiresAt > now) {
            return json({ ok: true, row: cached.value, cacheHit: true });
          }
          bucket.katalog.delete(auth.kode);
        }
        const row = await d1First(env, 'pengaturan', 'SELECT * FROM pengaturan WHERE kedai = ? LIMIT 1', [auth.kode]);
        if (bucket && row) {
          bucket.katalog.set(auth.kode, { value: row, expiresAt: now + MEM_TTL_KATALOG_MS });
        }
        return json({ ok: true, row });
      }
      if (path === '/api/pengaturan/save' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || body?.data?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const wantKatalog = raw?.katalog_aktif === undefined ? true : Boolean(raw.katalog_aktif);
        if (wantKatalog) {
          const lisKat = await findLicenseByKode(env, auth.kode);
          if (lisKat && lisKat.tier && normalizeTier(lisKat.tier, auth.kode) === 'RM 29') {
            return json({ ok: false, error: 'Fitur Katalog hanya untuk paket RM 59 ke atas.' }, 403);
          }
        }

        let existing = null;
        const explicitId = String(body?.id || '').trim();
        if (explicitId) {
          existing = await getD1RowById(env, 'pengaturan', explicitId);
          if (existing && String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
          }
        }
        if (!existing) {
          existing = await d1First(env, 'pengaturan', 'SELECT * FROM pengaturan WHERE kedai = ? LIMIT 1', [auth.kode]);
        }

        const namaWarung = String(raw?.nama_warung || '').trim();
        const statusBuka = String(raw?.status_buka || 'Buka').trim();
        const noWa = String(raw?.no_wa || '').trim();
        const qrBayarUrl = String(raw?.qr_bayar_url || '').trim();
        const jamBuka = raw?.jam_buka !== undefined ? String(raw.jam_buka || '').trim() : String((existing && existing.jam_buka) || '');
        const bannerPromo = raw?.banner_promo !== undefined ? String(raw.banner_promo || '').trim() : String((existing && existing.banner_promo) || '');
        const noRekening = raw?.no_rekening !== undefined ? String(raw.no_rekening || '').trim() : String((existing && existing.no_rekening) || '');
        const namaBank = raw?.nama_bank !== undefined ? String(raw.nama_bank || '').trim() : String((existing && existing.nama_bank) || '');
        const namaPemilik = raw?.nama_pemilik !== undefined ? String(raw.nama_pemilik || '').trim() : String((existing && existing.nama_pemilik) || '');
        const now = new Date().toISOString();

        if (existing) {
          await d1Run(
            env,
            'UPDATE pengaturan SET kedai = ?, nama_warung = ?, status_buka = ?, no_wa = ?, qr_bayar_url = ?, katalog_aktif = ?, jam_buka = ?, banner_promo = ?, no_rekening = ?, nama_bank = ?, nama_pemilik = ?, updated_at = ? WHERE id = ?',
            [auth.kode, namaWarung, statusBuka, noWa, qrBayarUrl, wantKatalog ? 1 : 0, jamBuka, bannerPromo, noRekening, namaBank, namaPemilik, now, existing.id]
          );
          invalidateShopKatalogCache(env, auth.kode);
          const updated = await getD1RowById(env, 'pengaturan', existing.id);
          broadcastToKedai(env, ctx, auth.kode, 'pengaturan_changed', updated, ALL_SHOP_ROLES);
          return json({ ok: true, row: updated });
        }

        const rid = makeRowIdSafe();
        await d1Run(
          env,
          'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, auth.kode, namaWarung, statusBuka, noWa, qrBayarUrl, wantKatalog ? 1 : 0, jamBuka, bannerPromo, noRekening, namaBank, namaPemilik, now, now]
        );
        invalidateShopKatalogCache(env, auth.kode);
        const created = await getD1RowById(env, 'pengaturan', rid);
        broadcastToKedai(env, ctx, auth.kode, 'pengaturan_changed', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }

      // PERPANJANG & ADDON REQUEST + BUKTI BAYAR + STATUS
      if (path === '/api/perpanjang/request' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const paketRaw = String(body?.paket || '').trim();
        const tambahHari = parseInt(body?.tambah_hari, 10) || 0;
        if (!kode || !paketRaw || tambahHari <= 0) {
          return json({ ok: false, error: 'kode_warung, paket, dan tambah_hari wajib valid.' }, 400);
        }
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        const isCabang = isCabangLicense(lis);
        let tierReq = body?.tier
          ? normalizeTier(body.tier, kode)
          : (inferTierFromPaket(paketRaw, '') || (isCabang ? normalizeTier(lis.tier, kode) : ''));
        if (!tierReq || tierReq === 'TRIAL') tierReq = 'RM 29';
        const periodeReq = body?.periode ? normalizePeriode(body.periode) : normalizePeriode('', paketRaw);
        const tambahHariFinal = isCabang ? (periodeReq === 'tahunan' ? 365 : 30) : tambahHari;
        const paketFinal = isCabang
          ? ('Cabang ' + tierReq + ' (' + (periodeReq === 'tahunan' ? 'Tahunan' : 'Bulanan') + ')')
          : (/RM\s*(29|59|99|290|590|990)/i.test(paketRaw) ? paketRaw : (tierReq + ' (' + (periodeReq === 'tahunan' ? 'Tahunan' : 'Bulanan') + ')'));
        const hargaPaket = isCabang ? getCabangPriceRm(tierReq, periodeReq) : getPerpanjangPriceRm(tierReq, periodeReq);
        const emailPembeli = String(body?.email_pembeli || lis.email_pembeli || '').trim().toLowerCase();
        const tz = await getShopTimezone(env, kode);
        const currency = await getShopCurrency(env, kode); // PERBAIKAN IDR: deteksi mata uang toko dari settings tz_KODE (default MYR)
        const hargaTampilan = currency === 'IDR' ? convertPriceToIdr(hargaPaket) : hargaPaket; // PERBAIKAN IDR: hitung harga tampilan IDR/MYR
        const nomorPesanan = await generatePaymentOrderNumber(env, tz);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        await d1Run(
          env,
          'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, kode, emailPembeli, paketFinal, tambahHariFinal, PAYMENT_STATUS.WAITING_PAYMENT, '', now, now]
        );
        const meta = {
          reqId: rid,
          type: 'perpanjang',
          nomor_pesanan: nomorPesanan,
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || ''),
          email_pembeli: emailPembeli,
          paket: paketFinal,
          tier: tierReq,
          periode: periodeReq,
          tambah_hari: tambahHariFinal,
          harga_paket: hargaPaket,
          mata_uang: currency, // PERBAIKAN IDR: wajib simpan mata uang di payment meta
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: simpan harga tampilan di payment meta
          jumlah_dibayar: 0,
          tanggal_bayar: '',
          bukti_bayar: '',
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          alasan_tolak: '',
          diajukan_oleh: emailPembeli || kode,
          diajukan_pada: now,
          dikirim_bukti_pada: '',
          diproses_oleh: '',
          diproses_pada: '',
          is_cabang: isCabang,
          kode_cabang: isCabang ? kode : '',
          induk_kode: isCabang ? String(lis.induk_kode || '').trim().toUpperCase() : '',
          tier_pilihan: isCabang ? tierReq : '',
        };
        await savePaymentMeta(env, 'perpanjang', rid, meta);
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_BUAT',
          oleh: emailPembeli || kode,
          dari: '',
          ke: PAYMENT_STATUS.WAITING_PAYMENT,
          nomor_pesanan: nomorPesanan,
          paket: paketFinal,
          harga_paket: hargaPaket,
          mata_uang: currency, // PERBAIKAN IDR: catat mata uang di audit log
          waktu: now,
        });
        const created = await getD1RowById(env, 'perpanjang_requests', rid);
        return json({
          ok: true,
          tier: tierReq,
          periode: periodeReq,
          nomor_pesanan: nomorPesanan,
          harga_paket: hargaPaket,
          mata_uang: currency, // PERBAIKAN IDR: kirim mata uang ke frontend
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: kirim harga tampilan ke frontend
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          is_cabang: isCabang,
          kode_cabang: isCabang ? kode : '',
          row: enrichPaymentRow(created, 'perpanjang', meta, lis.nama_warung || ''),
        });
      }

      if (path === '/api/addon/request' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const jenisAddon = String(body?.jenis_addon || '').trim().toLowerCase();
        if (!kode || !jenisAddon) {
          return json({ ok: false, error: 'kode_warung dan jenis_addon wajib diisi.' }, 400);
        }
        if (!Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, jenisAddon)) {
          return json({ ok: false, error: 'Jenis add-on tidak valid: ' + jenisAddon }, 400);
        }
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        let addonSetObj = {};
        try {
          const addonRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['addons_' + kode]);
          if (addonRow && addonRow.value) addonSetObj = JSON.parse(String(addonRow.value)) || {};
        } catch (_) {}
        const elig = checkAddonEligibility(lis, jenisAddon, addonSetObj);
        if (!elig.ok) {
          return json({ ok: false, error: elig.error }, elig.status);
        }
        const emailPembeli = String(body?.email_pembeli || lis.email_pembeli || '').trim().toLowerCase();
        const hargaRm = ADDON_PRICES_RM[jenisAddon];
        const paketRaw = String(body?.paket || '').trim();
        const paketFinal = paketRaw || ('Tambah ' + jenisAddon + ' (RM ' + hargaRm + '/bln)');
        const jumlahLama = Number(body?.jumlah_lama) || 0;
        const jumlahBaru = Number(body?.jumlah_baru) || 0;
        const tz = await getShopTimezone(env, kode);
        const currency = await getShopCurrency(env, kode); // PERBAIKAN IDR: deteksi mata uang toko dari settings tz_KODE (default MYR)
        const hargaTampilan = currency === 'IDR' ? convertPriceToIdr(hargaRm) : hargaRm; // PERBAIKAN IDR: hitung harga tampilan IDR/MYR
        const nomorPesanan = await generatePaymentOrderNumber(env, tz);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        await d1Run(
          env,
          'INSERT INTO addon_requests (id, kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, kode, emailPembeli, jenisAddon, paketFinal, jumlahLama, jumlahBaru, PAYMENT_STATUS.WAITING_PAYMENT, '', now, now]
        );
        const meta = {
          reqId: rid,
          type: 'addon',
          nomor_pesanan: nomorPesanan,
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || ''),
          email_pembeli: emailPembeli,
          jenis_addon: jenisAddon,
          paket: paketFinal,
          jumlah_lama: jumlahLama,
          jumlah_baru: jumlahBaru,
          harga_paket: hargaRm,
          mata_uang: currency, // PERBAIKAN IDR: wajib simpan mata uang di payment meta
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: simpan harga tampilan di payment meta
          jumlah_dibayar: 0,
          tanggal_bayar: '',
          bukti_bayar: '',
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          alasan_tolak: '',
          diajukan_oleh: emailPembeli || kode,
          diajukan_pada: now,
          dikirim_bukti_pada: '',
          diproses_oleh: '',
          diproses_pada: '',
        };
        await savePaymentMeta(env, 'addon', rid, meta);
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_BUAT',
          oleh: emailPembeli || kode,
          dari: '',
          ke: PAYMENT_STATUS.WAITING_PAYMENT,
          nomor_pesanan: nomorPesanan,
          paket: paketFinal,
          harga_paket: hargaRm,
          mata_uang: currency, // PERBAIKAN IDR: catat mata uang di audit log
          waktu: now,
        });
        const created = await getD1RowById(env, 'addon_requests', rid);
        return json({
          ok: true,
          harga_rm: hargaRm,
          harga_paket: hargaRm,
          mata_uang: currency, // PERBAIKAN IDR: kirim mata uang ke frontend
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: kirim harga tampilan ke frontend
          nomor_pesanan: nomorPesanan,
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          row: enrichPaymentRow(created, 'addon', meta, lis.nama_warung || ''),
        });
      }

      if (path === '/api/payment/submit-proof' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const type = String(body?.type || 'perpanjang').trim().toLowerCase();
        const reqId = String(body?.reqId || body?.id || '').trim();
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        if (!['perpanjang', 'addon'].includes(type) || !reqId || !kode) {
          return json({ ok: false, error: 'type, reqId, dan kode_warung wajib diisi.' }, 400);
        }
        const table = type === 'addon' ? 'addon_requests' : 'perpanjang_requests';
        const reqRow = await getD1RowById(env, table, reqId);
        if (!reqRow) return json({ ok: false, error: 'Pesanan pembayaran tidak ditemukan.' }, 404);
        if (String(reqRow.kode_warung || '').trim().toUpperCase() !== kode) {
          return json({ ok: false, error: 'Kode warung tidak cocok dengan pesanan.' }, 403);
        }
        const meta = await getPaymentMeta(env, type, reqId);
        const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
        if (curStatus !== PAYMENT_STATUS.WAITING_PAYMENT) {
          return json({ ok: false, error: 'Status pesanan sudah "' + curStatus + '" dan tidak bisa diubah kembali.' }, 409);
        }
        const imgCheck = validateProofImageDataUrl(body?.bukti_bayar);
        if (!imgCheck.ok) return json({ ok: false, error: imgCheck.error }, 400);

        const jumlahDibayar = Number(body?.jumlah_dibayar);
        if (!Number.isFinite(jumlahDibayar) || jumlahDibayar <= 0) {
          return json({ ok: false, error: 'Jumlah yang dibayar wajib diisi (> 0).' }, 400);
        }
        const rawTgl = String(body?.tanggal_bayar || '').trim();
        const tanggalBayar = /^\d{4}-\d{2}-\d{2}$/.test(rawTgl) ? rawTgl : formatYmdInTz(new Date(), await getShopTimezone(env, kode));
        const now = new Date().toISOString();
        await d1Run(
          env,
          'UPDATE ' + table + ' SET status = ?, tanggal_bayar = ?, updated_at = ? WHERE id = ?',
          [PAYMENT_STATUS.WAITING_VERIFICATION, tanggalBayar, now, reqId]
        );
        const nextMeta = {
          ...(meta || { reqId, type, kode_warung: kode, paket: reqRow.paket, harga_paket: 0 }),
          status: PAYMENT_STATUS.WAITING_VERIFICATION,
          jumlah_dibayar: jumlahDibayar,
          tanggal_bayar: tanggalBayar,
          bukti_bayar: imgCheck.value,
          dikirim_bukti_pada: now,
        };
        await savePaymentMeta(env, type, reqId, nextMeta);
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_KIRIM_BUKTI',
          oleh: nextMeta.diajukan_oleh || kode,
          dari: PAYMENT_STATUS.WAITING_PAYMENT,
          ke: PAYMENT_STATUS.WAITING_VERIFICATION,
          nomor_pesanan: nextMeta.nomor_pesanan || '',
          paket: nextMeta.paket || reqRow.paket || '',
          harga_paket: nextMeta.harga_paket || 0,
          jumlah_dibayar: jumlahDibayar,
          mata_uang: nextMeta.mata_uang || 'MYR', // PERBAIKAN IDR: catat mata uang di audit log
          waktu: now,
        });
        const aiTask = evaluasiResitOtomatis(env, { type, reqId, dataUrlGambar: imgCheck.value }).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(aiTask);
        }
        const updatedRow = await getD1RowById(env, table, reqId);
        const enriched = enrichPaymentRow(updatedRow, type, nextMeta, nextMeta.nama_warung || '');
        delete enriched.bukti_bayar;
        return json({
          ok: true,
          status: PAYMENT_STATUS.WAITING_VERIFICATION,
          nomor_pesanan: nextMeta.nomor_pesanan || '',
          row: enriched,
        });
      }

      if (path === '/api/payment/status' && method === 'POST') {
        if (!env.DB) return json({ ok: false, error: 'Database D1 (DB) belum di-bind di environment server.' }, 503);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        if (!kode) return json({ ok: false, error: 'kode_warung wajib diisi.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        const [perpRows, addonRows, metaPerpRows, metaAddonRows, logRows] = await Promise.all([
          d1All(env, 'perpanjang_requests', 'SELECT * FROM perpanjang_requests WHERE kode_warung = ? ORDER BY created_at DESC LIMIT 30', [kode]),
          d1All(env, 'addon_requests', 'SELECT * FROM addon_requests WHERE kode_warung = ? ORDER BY created_at DESC LIMIT 30', [kode]),
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_perpanjang_%']),
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['pay_meta_addon_%']),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 50', [kode, 'BAYAR_%']),
        ]);
        const perpMetaMap = {};
        for (const r of metaPerpRows) {
          const k = String(r.key || '');
          if (k.startsWith('pay_meta_perpanjang_')) {
            try { perpMetaMap[k.slice('pay_meta_perpanjang_'.length)] = JSON.parse(String(r.value || '{}')); } catch (_) {}
          }
        }
        const addonMetaMap = {};
        for (const r of metaAddonRows) {
          const k = String(r.key || '');
          if (k.startsWith('pay_meta_addon_')) {
            try { addonMetaMap[k.slice('pay_meta_addon_'.length)] = JSON.parse(String(r.value || '{}')); } catch (_) {}
          }
        }
        const sanitizeOrderForUser = (out) => {
          const perluAdmin = out.ai_status === 'perlu_keputusan_admin';
          delete out.bukti_bayar;
          delete out.ai_status;
          delete out.ai_alasan;
          delete out.ai_resit;
          delete out.ai_dibaca_pada;
          out.perlu_admin = perluAdmin;
          return out;
        };
        const orders = [
          ...perpRows.map((r) => sanitizeOrderForUser(enrichPaymentRow(r, 'perpanjang', perpMetaMap[r.id || r.$id], lis.nama_warung || ''))),
          ...addonRows.map((r) => sanitizeOrderForUser(enrichPaymentRow(r, 'addon', addonMetaMap[r.id || r.$id], lis.nama_warung || ''))),
        ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        const logs = logRows.map((l) => {
          let detailObj = {};
          try { detailObj = l.detail ? JSON.parse(String(l.detail)) : {}; } catch (_) {}
          return { ...l, detail_obj: detailObj };
        });
        const shopCurrency = await getShopCurrency(env, kode); // PERBAIKAN IDR: deteksi mata uang toko untuk halaman bayar
        return json({
          ok: true,
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || ''),
          mata_uang: shopCurrency, // PERBAIKAN IDR: kirim mata uang toko ke halaman perpanjang/tambahan
          lisensi: sanitizeLicense(lis),
          orders,
          logs,
        });
      }

      // WEBHOOK TELEGRAM (APPROVE / TOLAK VIA INLINE BUTTON)
      if (path === '/api/telegram/webhook' && method === 'POST') {
        const expectedSecret = String(env?.TELEGRAM_WEBHOOK_SECRET || '').trim();
        const providedSecret = String(request.headers.get('x-telegram-bot-api-secret-token') || '').trim();
        if (!expectedSecret || !providedSecret || !(await safeEqual(providedSecret, expectedSecret))) {
          return json({ ok: false, error: 'Forbidden' }, 403);
        }
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cb = body && body.callback_query;
        if (!cb || typeof cb !== 'object') {
          return json({ ok: true, ignored: true });
        }
        const cbId = String(cb.id || '');
        const msg = cb.message || {};
        const chatId = msg.chat && msg.chat.id;
        const messageId = msg.message_id;
        const adminChatId = String(env?.TELEGRAM_CHAT_ID || '').trim();
        if (!adminChatId || String(chatId ?? '') !== adminChatId) {
          return json({ ok: true, ignored: true });
        }
        const cbData = String(cb.data || '');
        const match = cbData.match(/^bayar:(lulus|tolak):(perpanjang|tambahan):([A-Za-z0-9_-]{1,80})$/);
        if (!match) {
          await answerTelegramCallback(env, cbId, 'Aksi tidak dikenal');
          return json({ ok: true, ignored: true });
        }
        const action = match[1];
        const cbJenis = match[2];
        const reqId = match[3];
        const foundType = cbJenis === 'tambahan' ? 'addon' : 'perpanjang';
        const targetTable = foundType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
        const reqRow = await getD1RowById(env, targetTable, reqId);
        if (!reqRow) {
          await answerTelegramCallback(env, cbId, 'Pesanan tidak ditemukan');
          return json({ ok: true, found: false });
        }

        const meta = await getPaymentMeta(env, foundType, reqId);
        const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
        if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION || (meta && meta.ai_status === 'lulus_otomatis')) {
          await answerTelegramCallback(env, cbId, 'Pesanan sudah diputuskan');
          return json({ ok: true, alreadyDecided: true });
        }

        if (action === 'lulus') {
          const res = foundType === 'addon'
            ? await approveAddonOrder(env, { rowId: reqId, oleh: 'Admin (Telegram)' })
            : await approvePerpanjangOrder(env, {
                reqId,
                kode: String(reqRow.kode_warung || '').trim().toUpperCase(),
                hari: reqRow.tambah_hari,
                oleh: 'Admin (Telegram)',
              });
          if (!res.ok) {
            await answerTelegramCallback(env, cbId, res.alreadyDecided ? 'Pesanan sudah diputuskan' : (res.error || 'Gagal meluluskan'));
            return json({ ok: false, error: res.error }, 200);
          }
          await answerTelegramCallback(env, cbId, 'Sudah diluluskan oleh admin');
          await editTelegramMessageText(env, chatId, messageId, 'Sudah diluluskan oleh admin');
          return json({ ok: true, action: 'lulus', type: foundType, reqId });
        }

        const res = foundType === 'addon'
          ? await rejectAddonOrder(env, { rowId: reqId, alasan: 'Ditolak admin via Telegram', oleh: 'Admin (Telegram)' })
          : await rejectPerpanjangOrder(env, { reqId, alasan: 'Ditolak admin via Telegram', oleh: 'Admin (Telegram)' });
        if (!res.ok) {
          await answerTelegramCallback(env, cbId, res.alreadyDecided ? 'Pesanan sudah diputuskan' : (res.error || 'Gagal menolak'));
          return json({ ok: false, error: res.error }, 200);
        }
        await answerTelegramCallback(env, cbId, 'Sudah ditolak oleh admin');
        await editTelegramMessageText(env, chatId, messageId, 'Sudah ditolak oleh admin');
        return json({ ok: true, action: 'tolak', type: foundType, reqId });
      }

      // WEBHOOK PAYMENT
      if (path === '/api/webhook/payment' && method === 'POST') {
        const webhookSecret = env.PAYMENT_WEBHOOK_SECRET || '';
        if (!webhookSecret || !env.DB) return json({ ok: false, error: 'PAYMENT_WEBHOOK_SECRET dan DB belum diset di environment server.' }, 503);
        const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const providedSecret = String(request.headers.get('x-webhook-secret') || request.headers.get('x-callback-token') || bearer || '').trim();
        if (!providedSecret || !(await safeEqual(providedSecret, webhookSecret))) return json({ ok: false, error: 'Unauthorized webhook signature' }, 401);
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rawStatus = String(body.status_pembayaran || body.transaction_status || body.status || '').toLowerCase();
        const isPaid = ['paid', 'settlement', 'capture', 'success', 'lunas'].includes(rawStatus);
        if (!isPaid) return json({ ok: true, ignored: true, reason: 'Status belum lunas: ' + (rawStatus || 'unknown') });
        let targetRows = [];
        if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
          const cleanIds = Array.from(new Set(body.orderIds.map((rawId) => String(rawId || '').trim()).filter(Boolean)));
          const foundMap = await getD1RowsByIds(env, 'orders', cleanIds);
          for (const oid of cleanIds) {
            targetRows.push(foundMap.get(oid) || { id: oid, $id: oid });
          }
        } else if (body.kode_warung && body.meja) {
          const kode = String(body.kode_warung).trim().toUpperCase();
          const meja = String(body.meja).trim();
          targetRows = await d1All(env, 'orders', 'SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = ? LIMIT 100', [kode, meja, 'tunggu']);
        } else {
          return json({ ok: false, error: 'Kirim orderIds[] atau kode_warung + meja' }, 400);
        }
        const promotedIds = [];
        const paymentRef = String(body.payment_ref || body.order_id || body.external_id || 'GATEWAY').slice(0, 40);
        const now = new Date().toISOString();
        const promotedByKode = new Map();
        const validRows = [];
        const updStmts = [];
        for (const row of targetRows) {
          const rowId = row.id || row.$id;
          if (!rowId) continue;
          let nextItems = row.items;
          if (typeof row.items === 'string' && row.items.trim().startsWith('{')) {
            try { const meta = JSON.parse(row.items); meta.pay = 'LUNAS:' + paymentRef; nextItems = JSON.stringify(meta); } catch (_) {}
          }
          validRows.push(row);
          updStmts.push(
            (typeof nextItems === 'string' && nextItems.length <= 255)
              ? env.DB.prepare("UPDATE orders SET status = ?, bayar = ?, items = ?, updated_at = ? WHERE id = ? AND status = 'tunggu'").bind('baru', 'QRIS', nextItems, now, rowId)
              : env.DB.prepare("UPDATE orders SET status = ?, bayar = ?, updated_at = ? WHERE id = ? AND status = 'tunggu'").bind('baru', 'QRIS', now, rowId)
          );
        }
        const updResults = updStmts.length ? await env.DB.batch(updStmts) : [];
        for (let i = 0; i < validRows.length; i++) {
          const row = validRows[i];
          const rowId = row.id || row.$id;
          const prevStatus = String(row.status || '').toLowerCase();
          const res = updResults[i];
          if (res && (!res.meta || res.meta.changes > 0)) {
            promotedIds.push(rowId);
            const rowKode = String(row.kedai || body.kode_warung || '').trim().toUpperCase();
            if (rowKode) {
              if (prevStatus === 'tunggu') {
                if (!promotedByKode.has(rowKode)) promotedByKode.set(rowKode, []);
                promotedByKode.get(rowKode).push(row);
              }
              broadcastToKedai(env, ctx, rowKode, 'order_updated', { id: rowId, status: 'baru', bayar: 'QRIS' }, ALL_SHOP_ROLES);
            }
          }
        }
        // Potong stok untuk pesanan tunggu yang naik ke baru lewat webhook pembayaran
        for (const [kKode, kRows] of promotedByKode.entries()) {
          const whAuth = { ok: true, kode: kKode, role: 'bos', actorNama: 'WEBHOOK_BAYAR' };
          const plan = await buildVerifikasiOrdersPlan(env, whAuth, kRows, {
            paksa: true,
            allowNegative: true,
            allowSoldOut: true,
            sebabPrefix: 'Webhook bayar',
            actorOverride: { oleh_role: 'sistem', oleh_nama: 'WEBHOOK_BAYAR' },
            now,
          });
          if (plan.ok && plan.stmts.length) {
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                await env.DB.batch(plan.stmts);
                break;
              } catch (bErr) {
                if (attempt === 0 && isCheckConstraintError(bErr)) {
                  const migrated = await ensureMenusAllowNegativeStok(env);
                  if (migrated) continue;
                }
                throw bErr;
              }
            }
            if (plan.updatedMenus && plan.updatedMenus.length) {
              await broadcastMenuUpdates(env, ctx, kKode, plan.updatedMenus, { preloaded: plan.preloaded });
            }
          }
        }
        return json({ ok: true, promotedCount: promotedIds.length, orderIds: promotedIds });
      }

      return json({ ok: false, error: 'Not found: ' + path }, 404);
    } catch (err) {
      const status = Number(err?.status) || 500;
      const safeErrMsg = sanitizeErrorMessage(err?.message || String(err || 'Server error'), getRedactSecretsFromEnv(env));
      if (status >= 500) {
        const task = handleUnhandledErrorSafe(reqForErrLog || request, env, { url, method, path, err });
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(task);
        } else {
          await task;
        }
      }
      return json({ ok: false, error: safeErrMsg || 'Server error' }, status);
    }
}

export default {
  async fetch(request, env, ctx) {
    const corsInfo = getAllowedCorsOrigin(request, env);
    const res = await handleWorkerFetch(request, env, ctx, corsInfo);
    return applyCorsHeaders(res, corsInfo);
  },
  async scheduled(event, env, ctx) {
    const cron = String(event?.cron || '').trim();
    if (cron === GROW_NIGHTLY_CRON) {
      ctx.waitUntil(runGrowNightly(env, { source: 'cron', now: event?.scheduledTime }).catch(() => {}));
      return;
    }
    ctx.waitUntil(runBackup(env, { source: 'cron' }).catch(async (err) => {
      const detailObj = {
        date: formatYmdInTz(new Date(), BACKUP_TIMEZONE),
        dailyKey: '',
        source: 'cron',
        error: sanitizeErrorMessage(err?.message || String(err || 'Backup cron exception'), getRedactSecretsFromEnv(env)),
      };
      await Promise.allSettled([
        sendBackupAlertEmail(env, detailObj),
        sendBackupAlertTelegram(env, detailObj),
      ]);
    }));
  }
};
export {
  runBackup,
  runGrowNightly,
  getGrowModelMax,
  getGrowModelFlash,
  getGrowAiBaseUrl,
  getGrowAiApiKey,
  computeGrowAiCostRm,
  GROW_AI_DEFAULT_BASE_URL,
  GROW_AI_DEFAULT_MODEL_MAX,
  GROW_AI_DEFAULT_MODEL_FLASH,
  GROW_AI_MONTHLY_CAP_RM,
  GROW_AI_USD_TO_RM,
  GROW_AI_MODEL_RATES_USD_PER_1M,
  GROW_SELECT_SESSION_TTL_MS,
  GROW_NIGHTLY_CRON,
  ORDER_TOTAL_TOLERANCE,
  hitungPajakDanServiceServer,
  computeServerOrderPricing,
  ADDON_PRICES_RM,
  getGrowAccessInfo,
  getIsoWeekKey,
  getBackupDateContext,
  Sha256Streamer,
  formatYmdInTz,
  normalizeTimezone,
  sanitizeLicense,
  sanitizeStaf,
  hashPin,
  verifyPinHash,
  MODEL_BACA_RESIT,
  bacaResit,
  evaluasiResitOtomatis,
  findDuplicateNomorRujukan,
};
