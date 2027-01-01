// worker/pembayaran.mjs - Manajemen pembayaran, verifikasi struk AI & persetujuan
import { DEFAULT_SHOP_TIMEZONE, getRedactSecretsFromEnv, sanitizeErrorMessage, formatCurrencyLabel, computeDaysDiffYmd, makeRowIdSafe, formatYmdInTz, addDaysYmd } from './helpers.mjs';
import { invalidateShopLicenseCache } from './cache.mjs';
import { d1All, d1First, d1Run, getD1RowById } from './d1.mjs';
import { ADDON_PRICES_RM, QUOTA_ADDONS, PAID_ONLY_FEATURE_ADDONS, SETTINGS_FEATURE_ADDONS, ADDON_DURATION_DAYS, MAX_KIOSK_QUOTA, parseAddonExpiresMap, getAddonPackDelta, getAddonPriceIdr, getPerpanjangHari, getEffectiveKioskQuota, checkAddonEligibility, getPerpanjangPriceRm, getPerpanjangPriceIdr, getCabangPriceIdr, isCabangLicense, normalizeTier, normalizePeriode, inferTierFromPaket, getQuotaForTier, isLicenseSetupServer, findLicenseByKode } from './lisensi.mjs';
import { sendTelegramPaymentNotification, sendTelegramPaymentPhoto } from './alert.mjs';
import { getShopTimezone, getShopNegara } from './toko.mjs';
import { readResiDataUrlFromR2, resolveResiPhotoBytes } from './resi-r2.mjs';

function hasOrderProof(meta) {
  if (!meta || typeof meta !== 'object') return false;
  return Boolean(meta.bukti_bayar_url || meta.bukti_bayar_key || meta.bukti_bayar || meta.has_bukti);
}

// Kata kunci wajib nama penerima struk transfer sesuai mata uang pesanan.
// MYR/RM: Touch 'n Go Malaysia (HAFIS MUHAMMAD)
// IDR/Rp: DANA Indonesia (RAJA GABUS NUSANTARA)
const PENERIMA_KATA_KUNCI = {
  MYR: ['HAFIS', 'MUHAMMAD'],
  IDR: ['RAJA', 'GABUS'],
};
// Panjang awalan minimal jika nama penerima di struk terpotong dengan "..." atau "…" (mis. "HAFIS MUHA...").
const PENERIMA_MIN_PREFIX_LEN = 4;
// Batas kesegaran tanggal struk (dihitung terhadap hari ini di zona waktu masing-masing toko).
const RESI_MAX_AGE_DAYS = 3;
const RESI_MAX_FUTURE_DAYS = 1;
const WAJIB_MANUAL_REMINDER_MS = 6 * 60 * 60 * 1000; // 6 jam
const WAJIB_MANUAL_REMINDER_THROTTLE_MS = 15 * 60 * 1000; // 15 menit
const WAJIB_MANUAL_REMINDER_CHECK_KEY = 'wajib_manual_reminder_last_check';
const MAX_AI_UPLOAD_ATTEMPTS = 3;
const AI_LIMIT_REACHED_REASON = 'Sudah 3x coba AI, foto masih gagal dibaca, diteruskan ke manual supaya tidak bakar Neurons, admin silakan cek manual';
const AI_LIMIT_REACHED_BOS_MSG = 'Sudah 3x coba AI, foto diteruskan ke admin untuk cek manual, silakan tunggu. Kamu masih bisa upload foto yang lebih jelas.';
const AI_QUEUE_BATCH_SIZE = 10;
const AI_QUEUE_MAX_WAIT_MS = 10 * 60 * 1000;
const AI_QUEUE_STALE_ACTIVE_MS = 90 * 1000;
const AI_QUEUE_SEQ_KEY = 'ai_queue_seq';
const AI_QUEUE_TIMEOUT_REASON = 'Antrean AI melewati batas waktu tunggu, diteruskan ke cek manual admin';
let _inIsolateActiveAi = 0;

async function computeProofHash(dataUrl) {
  const s = String(dataUrl || '').trim();
  if (!s) return '';
  let bytes;
  const m = s.match(/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/i);
  if (m && typeof atob === 'function') {
    try {
      const bin = atob(m[1]);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch (_) {
      bytes = new TextEncoder().encode(s);
    }
  } else {
    bytes = new TextEncoder().encode(s);
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}









const PAYMENT_STATUS = {
  WAITING_PAYMENT: 'Menunggu Bayaran',
  WAITING_VERIFICATION: 'Menunggu Verifikasi',
  ACTIVE: 'Aktif',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
};

function normalizePaymentStatus(raw) {
  const s = String(raw || '').trim();
  const low = s.toLowerCase();
  if (s === PAYMENT_STATUS.WAITING_PAYMENT || low === 'menunggu_bayaran' || low === 'menunggu') return PAYMENT_STATUS.WAITING_PAYMENT;
  if (s === PAYMENT_STATUS.WAITING_VERIFICATION || low === 'menunggu_verifikasi') return PAYMENT_STATUS.WAITING_VERIFICATION;
  if (s === PAYMENT_STATUS.ACTIVE || low === 'aktif' || low === 'disetujui') return PAYMENT_STATUS.ACTIVE;
  if (s === PAYMENT_STATUS.REJECTED || low === 'ditolak') return PAYMENT_STATUS.REJECTED;
  if (s === PAYMENT_STATUS.CANCELLED || low === 'dibatalkan' || low === 'batal') return PAYMENT_STATUS.CANCELLED;
  return PAYMENT_STATUS.WAITING_PAYMENT;
}

function normalizeExplicitCurrency(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'IDR' || s === 'RP') return 'IDR';
  if (s === 'MYR' || s === 'RM') return 'MYR';
  return '';
}

function currencyFromNegaraKode(negaraRaw) {
  const s = String(negaraRaw || '').trim().toUpperCase();
  if (s === 'ID') return 'IDR';
  if (s === 'MY') return 'MYR';
  return '';
}

async function resolveOrderCurrency(env, meta, kode = '') {
  const explicit = normalizeExplicitCurrency(meta && meta.mata_uang);
  if (explicit) return explicit;
  const cleanKode = String(kode || (meta && meta.kode_warung) || '').trim().toUpperCase();
  if (cleanKode) {
    try {
      const negInfo = await getShopNegara(env, cleanKode);
      if (negInfo && negInfo.negara) return currencyFromNegaraKode(negInfo.negara);
    } catch (_) {}
  }
  return '';
}

function getOrderExpectedAmount(meta, type = 'perpanjang', jenisAddon = '', negaraOpt = '') {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const explicitMu = normalizeExplicitCurrency(m.mata_uang);
  const mataUang = explicitMu || currencyFromNegaraKode(negaraOpt);
  const hargaPaketRm = Number(m.harga_paket) || (type === 'addon' ? (ADDON_PRICES_RM[String(jenisAddon || '').toLowerCase()] || 0) : 0);
  const rawSaved = m.harga_paket_tampilan;
  const hasSavedNominal = rawSaved !== undefined && rawSaved !== null && rawSaved !== '' && Number.isFinite(Number(rawSaved)) && Number(rawSaved) > 0;
  let fallbackIdr = 0;
  if (!hasSavedNominal && mataUang === 'IDR') {
    if (type === 'addon') {
      fallbackIdr = getAddonPriceIdr(jenisAddon || m.jenis_addon || '');
    } else {
      const tMeta = m.tier || inferTierFromPaket(m.paket, 'RM 29');
      const pMeta = m.periode || normalizePeriode('', m.paket);
      fallbackIdr = m.is_cabang ? getCabangPriceIdr(tMeta, pMeta) : getPerpanjangPriceIdr(tMeta, pMeta);
    }
    if (!fallbackIdr) {
      const rmToIdrPaket = { 29: 87000, 59: 177000, 99: 297000, 290: 870000, 590: 1770000, 990: 2970000, 5: 15000, 10: 30000, 15: 45000, 25: 75000 };
      fallbackIdr = rmToIdrPaket[hargaPaketRm] || 0;
    }
  }
  const hargaValidasi = hasSavedNominal
    ? Number(rawSaved)
    : (mataUang === 'IDR' ? fallbackIdr : hargaPaketRm);
  return {
    mataUang,
    expectedCurrency: mataUang === 'IDR' ? 'Rp' : 'RM',
    hargaPaketRm,
    hargaValidasi,
    usedSavedNominal: hasSavedNominal,
  };
}

function isOrderPendingFinalVerification(meta, status) {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const st = normalizePaymentStatus(status || m.status);
  if (st !== PAYMENT_STATUS.ACTIVE) return false;
  if (m.ai_status !== 'lulus_otomatis') return false;
  return m.verifikasi_akhir_status !== 'sudah';
}

function getAddonQuotaColumn(jenisAddon) {
  const j = String(jenisAddon || '').trim().toLowerCase();
  if (j === 'meja') return 'max_meja';
  if (j === 'pelayan') return 'max_pelayan';
  if (j === 'kasir') return 'max_kasir';
  if (j === 'dapur') return 'max_dapur';
  if (j === 'menu') return 'max_menu';
  if (j === 'kiosk') return 'max_kiosk';
  return '';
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

async function getPaymentMetaLight(env, type, reqId) {
  const key = getPaymentMetaKey(type, reqId);
  const row = await d1First(
    env,
    'settings',
    'SELECT json_remove(value, \'$.bukti_bayar\', \'$.bukti_riwayat\') AS value FROM settings WHERE "key" = ? LIMIT 1',
    [key]
  );
  if (!row || !row.value) return null;
  try {
    const parsed = JSON.parse(String(row.value));
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function patchReminderFlagsIfPending(env, type, reqId, sentAtIso, sentFlag) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const key = getPaymentMetaKey(cleanType, reqId);
  const now = new Date().toISOString();
  const res = await d1Run(
    env,
    'UPDATE settings SET value = json_set(value, \'$.pengingat_manual_dikirim_pada\', ?, \'$.pengingat_manual_sent\', json(?)), updated_at = ? WHERE "key" = ? AND EXISTS (SELECT 1 FROM ' + table + ' WHERE id = ? AND status = ?)',
    [String(sentAtIso || ''), sentFlag ? 'true' : 'false', now, key, reqId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  return (Number(res && res.meta && res.meta.changes) || 0) > 0;
}

async function savePaymentMeta(env, type, reqId, meta) {
  const key = getPaymentMetaKey(type, reqId);
  const now = new Date().toISOString();
  const valStr = JSON.stringify(meta || {});
  const existing = await d1First(env, 'settings', 'SELECT id FROM settings WHERE "key" = ? LIMIT 1', [key]);
  if (existing) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existing.id]);
  } else {
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, valStr, now, now]);
  }
}

async function saveAiFallbackMetaIfPending(env, type, reqId, meta) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const key = getPaymentMetaKey(cleanType, reqId);
  const now = new Date().toISOString();
  const valStr = JSON.stringify(meta || {});
  const res = await d1Run(
    env,
    'UPDATE settings SET value = ?, updated_at = ? WHERE "key" = ? AND EXISTS (SELECT 1 FROM ' + table + ' WHERE id = ? AND status = ?)',
    [valStr, now, key, reqId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  return (Number(res && res.meta && res.meta.changes) || 0) > 0;
}

const QUOTA_COLS_ALL = ['max_kasir', 'max_pelayan', 'max_dapur', 'max_staf_dapur', 'max_meja', 'max_menu', 'max_kiosk'];

function getTierRank(tier) {
  const t = normalizeTier(tier);
  if (t === 'RM 99') return 3;
  if (t === 'RM 59') return 2;
  if (t === 'RM 29') return 1;
  return 0;
}

async function generatePaymentOrderNumber(env, tz = DEFAULT_SHOP_TIMEZONE) {
  const ymd = formatYmdInTz(new Date(), tz || DEFAULT_SHOP_TIMEZONE).replace(/-/g, '');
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
  if (!s) return { ok: false, error: 'Foto bukti transfer wajib diupload.' };
  if (s.length > 750000) return { ok: false, error: 'Ukuran gambar bukti transfer terlalu besar (maksimal 500 KB).' };
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return { ok: false, error: 'Format bukti transfer harus berupa foto bukti (JPG/PNG/WEBP).' };
  }
  return { ok: true, value: s };
}

const MODEL_BACA_RESI = '@cf/qwen/qwen3.8-27b';
const BACA_RESI_TIMEOUT_MS = 25000;
const PROMPT_BACA_RESI_ID = [
  'Baca screenshot resi transfer ini dengan teliti.',
  'Jawab HANYA dengan satu objek JSON valid tanpa teks lain, tanpa penjelasan, tanpa markdown.',
  'Format wajib:',
  '{"nominal": angka atau null, "mata_uang": "RM"/"Rp"/null, "tanggal": "YYYY-MM-DD" atau null, "penerima": teks atau null, "nomor_rujukan": teks atau null, "pengirim": teks atau null, "status_transaksi": "berjaya"/"gagal"/"pending"/null, "yakin": true/false}',
  'Aturan ketat:',
  '- Kalau ada field yang tidak terbaca jelas, isi null. Jangan menebak.',
  '- Nominal harus berupa angka saja tanpa pemisah ribuan dan tanpa simbol mata uang.',
  '- Mata uang hanya boleh "RM", "Rp", atau null.',
  '- Tanggal dalam format YYYY-MM-DD atau null.',
  '- status_transaksi: "berjaya" jika di resi tertulis berjaya/successful/success/berhasil/sukses/completed; "gagal" jika gagal/failed/declined; "pending" jika pending/menunggu/diproses; selain itu null.',
].join('\n');

function stripJsonCodeFence(rawText) {
  let s = String(rawText || '').trim();
  const fenceMatch = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) return fenceMatch[1].trim();
  return s;
}

async function bacaResi(env, dataUrlGambar) {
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
    const aiPromise = env.AI.run(MODEL_BACA_RESI, {
      messages: [
        { role: 'system', content: PROMPT_BACA_RESI_ID },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Baca screenshot resi transfer ini dan jawab HANYA JSON sesuai format.' },
            { type: 'image_url', image_url: { url: imgCheck.value } },
          ],
        },
      ],
      reasoning_effort: 'low',
      temperature: 0,
      max_tokens: 1000,
    });
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('timeout')), BACA_RESI_TIMEOUT_MS);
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

function enrichPaymentRow(reqRow, type, meta, namaWarungFallback = '', negaraOpt = '') {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const status = normalizePaymentStatus(m.status || reqRow.status);
  const explicitMu = normalizeExplicitCurrency(m.mata_uang);
  const mataUang = explicitMu || currencyFromNegaraKode(negaraOpt);
  const inferHarga = type === 'addon'
    ? (ADDON_PRICES_RM[String(reqRow.jenis_addon || '').toLowerCase()] || 0)
    : getPerpanjangPriceRm(inferTierFromPaket(reqRow.paket, 'RM 29'), normalizePeriode('', reqRow.paket));
  return {
    ...reqRow,
    type,
    nomor_pesanan: m.nomor_pesanan || '',
    nama_warung: m.nama_warung || namaWarungFallback || '',
    harga_paket: m.harga_paket !== undefined ? Number(m.harga_paket) : inferHarga,
    mata_uang: mataUang,
    harga_paket_tampilan: m.harga_paket_tampilan !== undefined ? Number(m.harga_paket_tampilan) : undefined, // PERBAIKAN IDR: harga tampilan sesuai mata uang
    jumlah_dibayar: m.jumlah_dibayar !== undefined ? Number(m.jumlah_dibayar) : 0,
    tanggal_bayar: m.tanggal_bayar || reqRow.tanggal_bayar || '',
    bukti_bayar: m.bukti_bayar || '',
    bukti_bayar_url: m.bukti_bayar_url || '',
    bukti_bayar_key: m.bukti_bayar_key || '',
    bukti_bayar_hash: m.bukti_bayar_hash || m.bukti_hash || '',
    bukti_bayar_size: m.bukti_bayar_size !== undefined ? Number(m.bukti_bayar_size) : 0,
    bukti_bayar_mime: m.bukti_bayar_mime || '',
    foto_status: m.foto_status || 'aktif',
    foto_arsip_at: m.foto_arsip_at || '',
    foto_hapus_at: m.foto_hapus_at || '',
    has_bukti: hasOrderProof(m),
    bukti_hash: m.bukti_hash || m.bukti_bayar_hash || '',
    bukti_versi: m.bukti_versi || '',
    upload_ke: Number(m.upload_ke) || (hasOrderProof(m) ? 1 : 0),
    upload_ai_count: m.upload_ai_count !== undefined ? (Number(m.upload_ai_count) || 0) : 0,
    upload_terakhir_at: m.upload_terakhir_at || m.dikirim_bukti_pada || '',
    ai_limit_reached: (Number(m.upload_ai_count) || 0) >= MAX_AI_UPLOAD_ATTEMPTS && (m.ai_antri_status === 'manual_batas_ai' || (m.wajib_manual === true && m.ai_status !== 'lulus_otomatis')),
    ai_antri_status: m.ai_antri_status || '',
    ai_antri_at: m.ai_antri_at || '',
    ai_antri_urutan: m.ai_antri_urutan !== undefined ? (Number(m.ai_antri_urutan) || 0) : 0,
    ai_pesan_bos: ((Number(m.upload_ai_count) || 0) >= MAX_AI_UPLOAD_ATTEMPTS && (m.ai_antri_status === 'manual_batas_ai' || (m.wajib_manual === true && m.ai_status !== 'lulus_otomatis')))
      ? AI_LIMIT_REACHED_BOS_MSG
      : ((m.ai_antri_status === 'menunggu_giliran' || m.ai_antri_status === 'diproses')
          ? 'Sedang diproses, silakan tunggu'
          : ''),
    bukti_riwayat: Array.isArray(m.bukti_riwayat) ? m.bukti_riwayat : [],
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
    ai_resi: (m.ai_resi && typeof m.ai_resi === 'object') ? m.ai_resi : null,
    ai_dibaca_pada: m.ai_dibaca_pada || '',
    wajib_manual: Boolean(m.wajib_manual),
    wajib_manual_alasan: m.wajib_manual_alasan || '',
    wajib_manual_sejak: m.wajib_manual_sejak || '',
    wajib_manual_duplikat_id: m.wajib_manual_duplikat_id || '',
    wajib_manual_duplikat_nomor: m.wajib_manual_duplikat_nomor || '',
    wajib_manual_duplikat_kode: m.wajib_manual_duplikat_kode || '',
    wajib_manual_diloloskan: Boolean(m.wajib_manual_diloloskan),
    wajib_manual_alasan_sebelumnya: m.wajib_manual_alasan_sebelumnya || '',
    wajib_manual_duplikat_sebelumnya: m.wajib_manual_duplikat_sebelumnya || '',
    pengingat_manual_dikirim_pada: m.pengingat_manual_dikirim_pada || '',
    nomor_rujukan: m.nomor_rujukan || (m.ai_resi && m.ai_resi.nomor_rujukan) || '',
    diputuskan_oleh: m.diputuskan_oleh || m.diproses_oleh || '',
    verifikasi_akhir_status: m.verifikasi_akhir_status || (m.ai_status === 'lulus_otomatis' && status === PAYMENT_STATUS.ACTIVE ? 'belum' : ''),
    verifikasi_akhir_oleh: m.verifikasi_akhir_oleh || '',
    verifikasi_akhir_pada: m.verifikasi_akhir_pada || '',
    verifikasi_akhir_catatan: m.verifikasi_akhir_catatan || '',
    belum_verifikasi_akhir: isOrderPendingFinalVerification(m, status),
    dibatalkan_dari_otomatis: Boolean(m.dibatalkan_dari_otomatis),
    dibalikkan_oleh: m.dibalikkan_oleh || '',
    dibalikkan_pada: m.dibalikkan_pada || '',
    pembalikan_detail: m.pembalikan_detail || '',
    dibatalkan_oleh: m.dibatalkan_oleh || '',
    dibatalkan_pada: m.dibatalkan_pada || '',
    alasan_batal: m.alasan_batal || '',
  };
}

function formatNominalSingkat(curSymbol, val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  const symUp = String(curSymbol || '').trim().toUpperCase();
  if (symUp === 'RP' || symUp === 'IDR') return 'Rp' + new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(num));
  const minD = Number.isInteger(num) ? 0 : 2;
  return 'RM' + new Intl.NumberFormat('en-MY', { minimumFractionDigits: minD, maximumFractionDigits: 2 }).format(num);
}

function normalizeNomorRujukan(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Normalisasi khusus tabel indeks cek duplikat (O->0, I->1) agar OCR meleset tetap tertangkap.
// Nomor rujukan asli di tabel settings tetap memakai normalizeNomorRujukan.
function normalizeNomorRujukanIndex(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/I/g, '1');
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

function isDuplicateComparisonStatus(st) {
  const norm = normalizePaymentStatus(st);
  return norm === PAYMENT_STATUS.ACTIVE || norm === PAYMENT_STATUS.WAITING_VERIFICATION;
}

async function resolveDuplicateCandidate(env, entryType, entryId, parsedMeta) {
  const stMeta = normalizePaymentStatus(parsedMeta && parsedMeta.status);
  if (!isDuplicateComparisonStatus(stMeta)) return null;
  const table = entryType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const row = await getD1RowById(env, table, entryId);
  if (row) {
    const stSql = normalizePaymentStatus(row.status);
    if (!isDuplicateComparisonStatus(stSql)) return null;
    return {
      matchReqId: entryId,
      matchType: entryType,
      matchStatus: stSql,
      matchNomorPesanan: String((parsedMeta && parsedMeta.nomor_pesanan) || '').trim(),
      matchKodeWarung: String(row.kode_warung || (parsedMeta && parsedMeta.kode_warung) || '').trim().toUpperCase(),
    };
  }
  return {
    matchReqId: entryId,
    matchType: entryType,
    matchStatus: stMeta,
    matchNomorPesanan: String((parsedMeta && parsedMeta.nomor_pesanan) || '').trim(),
    matchKodeWarung: String((parsedMeta && parsedMeta.kode_warung) || '').trim().toUpperCase(),
  };
}

function buildAutoApproveAuditAlasan(aiResi, mataUang, hargaValidasi, fallbackAlasan = '') {
  const r = aiResi && typeof aiResi === 'object' ? aiResi : {};
  const nom = typeof r.nominal === 'number' ? formatNominalSingkat(r.mata_uang || mataUang, r.nominal) : formatNominalSingkat(mataUang, hargaValidasi);
  const parts = ['AI lolos: nominal cocok ' + nom];
  if (r.penerima) parts.push('penerima cocok ' + String(r.penerima).trim().slice(0, 60));
  if (r.nomor_rujukan) parts.push('rujukan ' + normalizeNomorRujukan(r.nomor_rujukan) + ' baru');
  else if (fallbackAlasan) parts.push(String(fallbackAlasan).trim().slice(0, 120));
  return parts.join(', ');
}

function getProofIndexId(type, reqId) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  return cleanType + '_' + String(reqId || '').trim();
}

async function upsertPaymentProofIndex(env, {
  type,
  reqId,
  kode_warung = '',
  nomor_pesanan = '',
  bukti_hash = '',
  nomor_rujukan = '',
  nominal = null,
  tanggal_resi = '',
  r2_key = '',
  proof_url = '',
  mime = '',
  size = 0,
  status = PAYMENT_STATUS.WAITING_VERIFICATION,
  created_at = '',
}) {
  if (!env || !env.DB) return false;
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const cleanId = String(reqId || '').trim();
  if (!cleanId) return false;
  const indexId = getProofIndexId(cleanType, cleanId);
  const cleanKode = String(kode_warung || '').trim().toUpperCase();
  const cleanNomor = String(nomor_pesanan || '').trim();
  const cleanHash = String(bukti_hash || '').trim().toLowerCase();
  const normRefIndex = normalizeNomorRujukanIndex(nomor_rujukan);
  const numNominal = (nominal !== null && nominal !== undefined && Number.isFinite(Number(nominal)))
    ? Number(nominal)
    : null;
  const cleanTanggal = String(tanggal_resi || '').trim().slice(0, 32);
  const cleanR2Key = String(r2_key || '').trim();
  const cleanProofUrl = String(proof_url || '').trim()
    || (cleanR2Key ? '/api/admin/payment/proof-photo?key=' + encodeURIComponent(cleanR2Key) : '');
  const cleanMime = String(mime || '').trim().toLowerCase().slice(0, 64);
  const numSize = (size !== null && size !== undefined && Number.isFinite(Number(size)) && Number(size) > 0)
    ? Math.round(Number(size))
    : 0;
  const cleanStatus = normalizePaymentStatus(status);
  const nowIso = new Date().toISOString();
  const createdIso = created_at ? String(created_at).trim() : nowIso;

  await d1Run(
    env,
    'INSERT INTO payment_proof_index (id, pesanan_id, jenis, kode_warung, nomor_pesanan, bukti_hash, nomor_rujukan_normalisasi, nominal, tanggal_resi, r2_key, proof_url, mime, size, status, created_at, updated_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(jenis, pesanan_id) DO UPDATE SET ' +
    'kode_warung = CASE WHEN excluded.kode_warung != \'\' THEN excluded.kode_warung ELSE payment_proof_index.kode_warung END, ' +
    'nomor_pesanan = CASE WHEN excluded.nomor_pesanan != \'\' THEN excluded.nomor_pesanan ELSE payment_proof_index.nomor_pesanan END, ' +
    'bukti_hash = CASE WHEN excluded.bukti_hash != \'\' THEN excluded.bukti_hash ELSE payment_proof_index.bukti_hash END, ' +
    'nomor_rujukan_normalisasi = CASE WHEN excluded.nomor_rujukan_normalisasi != \'\' THEN excluded.nomor_rujukan_normalisasi ELSE payment_proof_index.nomor_rujukan_normalisasi END, ' +
    'nominal = COALESCE(excluded.nominal, payment_proof_index.nominal), ' +
    'tanggal_resi = CASE WHEN excluded.tanggal_resi != \'\' THEN excluded.tanggal_resi ELSE payment_proof_index.tanggal_resi END, ' +
    'r2_key = CASE WHEN excluded.r2_key != \'\' THEN excluded.r2_key ELSE payment_proof_index.r2_key END, ' +
    'proof_url = CASE WHEN excluded.proof_url != \'\' THEN excluded.proof_url ELSE payment_proof_index.proof_url END, ' +
    'mime = CASE WHEN excluded.mime != \'\' THEN excluded.mime ELSE payment_proof_index.mime END, ' +
    'size = CASE WHEN excluded.size > 0 THEN excluded.size ELSE payment_proof_index.size END, ' +
    'status = excluded.status, ' +
    'updated_at = excluded.updated_at',
    [indexId, cleanId, cleanType, cleanKode, cleanNomor, cleanHash, normRefIndex, numNominal, cleanTanggal, cleanR2Key, cleanProofUrl, cleanMime, numSize, cleanStatus, createdIso, nowIso]
  );
  return true;
}

async function updatePaymentProofIndexStatus(env, type, reqId, status) {
  if (!env || !env.DB) return false;
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const cleanId = String(reqId || '').trim();
  if (!cleanId) return false;
  const nowIso = new Date().toISOString();
  await d1Run(
    env,
    'UPDATE payment_proof_index SET status = ?, updated_at = ? WHERE jenis = ? AND pesanan_id = ?',
    [normalizePaymentStatus(status), nowIso, cleanType, cleanId]
  );
  return true;
}

async function backfillPaymentProofIndex(env, { dryRun = false, limit = 500, offset = 0 } = {}) {
  if (!env || !env.DB) return { ok: false, error: 'DB tidak tersedia' };
  const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 500));
  const safeOffset = Math.max(0, Number(offset) || 0);
  // Tarik hanya kolom id dan "key" agar tidak menarik seluruh foto base64 ke memori sekaligus.
  const keyRows = await d1All(
    env,
    'settings',
    'SELECT id, "key" FROM settings WHERE "key" LIKE ? OR "key" LIKE ? ORDER BY created_at ASC LIMIT ? OFFSET ?',
    ['pay_meta_perpanjang_%', 'pay_meta_addon_%', safeLimit, safeOffset]
  );
  let scanned = 0;
  let indexed = 0;
  let skipped = 0;
  let errors = 0;
  for (const kr of (keyRows || [])) {
    scanned++;
    const k = String(kr.key || '');
    const isPerp = k.startsWith('pay_meta_perpanjang_');
    const isAddon = k.startsWith('pay_meta_addon_');
    if (!isPerp && !isAddon) { skipped++; continue; }
    const entryType = isAddon ? 'addon' : 'perpanjang';
    const idFromKey = isPerp ? k.slice('pay_meta_perpanjang_'.length) : k.slice('pay_meta_addon_'.length);
    try {
      const valRow = await d1First(env, 'settings', 'SELECT value, created_at FROM settings WHERE id = ? LIMIT 1', [kr.id]);
      if (!valRow || !valRow.value) { skipped++; continue; }
      let parsed = null;
      try { parsed = JSON.parse(String(valRow.value)); } catch (_) {}
      if (!parsed || typeof parsed !== 'object') { skipped++; continue; }
      const entryId = String(parsed.reqId || idFromKey || '').trim();
      if (!entryId) { skipped++; continue; }
      const hash = String(parsed.bukti_hash || '').trim().toLowerCase()
        || (parsed.bukti_bayar ? await computeProofHash(parsed.bukti_bayar) : '');
      const rawRef = parsed.nomor_rujukan || (parsed.ai_resi && parsed.ai_resi.nomor_rujukan) || '';
      const normRefIndex = normalizeNomorRujukanIndex(rawRef);
      const r2Key = String(parsed.bukti_bayar_key || '').trim();
      const proofUrl = String(parsed.bukti_bayar_url || '').trim();
      const mime = String(parsed.bukti_bayar_mime || '').trim();
      const size = Number(parsed.bukti_bayar_size) || 0;
      if (!hash && !normRefIndex && !r2Key && !proofUrl) { skipped++; continue; }
      const table = entryType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
      const sqlRow = await getD1RowById(env, table, entryId);
      const finalStatus = normalizePaymentStatus((sqlRow && sqlRow.status) || parsed.status || PAYMENT_STATUS.WAITING_VERIFICATION);
      const nominalVal = (parsed.ai_resi && typeof parsed.ai_resi.nominal === 'number')
        ? parsed.ai_resi.nominal
        : (Number(parsed.jumlah_dibayar) || null);
      const tanggalVal = (parsed.ai_resi && parsed.ai_resi.tanggal) || parsed.tanggal_bayar || '';
      if (!dryRun) {
        await upsertPaymentProofIndex(env, {
          type: entryType,
          reqId: entryId,
          kode_warung: String((sqlRow && sqlRow.kode_warung) || parsed.kode_warung || '').trim().toUpperCase(),
          nomor_pesanan: String(parsed.nomor_pesanan || ''),
          bukti_hash: hash,
          nomor_rujukan: rawRef,
          nominal: nominalVal,
          tanggal_resi: tanggalVal,
          r2_key: r2Key,
          proof_url: proofUrl,
          mime,
          size,
          status: finalStatus,
          created_at: String((sqlRow && sqlRow.created_at) || parsed.dikirim_bukti_pada || valRow.created_at || ''),
        });
      }
      indexed++;
    } catch (_) {
      errors++;
    }
  }
  return { ok: true, dryRun: Boolean(dryRun), limit: safeLimit, offset: safeOffset, scanned, indexed, skipped, errors, hasMore: (keyRows || []).length === safeLimit };
}

async function resolveIndexDuplicateRows(env, rows) {
  for (const row of (rows || [])) {
    const entryType = row.jenis === 'addon' ? 'addon' : 'perpanjang';
    const entryId = String(row.pesanan_id || '').trim();
    if (!entryId) continue;
    const match = await resolveDuplicateCandidate(env, entryType, entryId, {
      status: row.status,
      nomor_pesanan: row.nomor_pesanan,
      kode_warung: row.kode_warung,
    });
    if (match) return { duplicate: true, ...match };
  }
  return { duplicate: false, matchReqId: '', matchNomorPesanan: '', matchKodeWarung: '', matchStatus: '', matchType: '' };
}

async function findDuplicateNomorRujukan(env, nomorRujukan, excludeReqId = '') {
  const normRefIndex = normalizeNomorRujukanIndex(nomorRujukan);
  if (!normRefIndex) return { duplicate: false, matchReqId: '', matchNomorPesanan: '', matchKodeWarung: '', matchStatus: '', matchType: '' };
  const exclude = String(excludeReqId || '').trim();
  const rows = await d1All(
    env,
    'payment_proof_index',
    'SELECT pesanan_id, jenis, kode_warung, nomor_pesanan, status FROM payment_proof_index WHERE nomor_rujukan_normalisasi = ? AND pesanan_id != ? AND status IN (?, ?) LIMIT 10',
    [normRefIndex, exclude, PAYMENT_STATUS.ACTIVE, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  return await resolveIndexDuplicateRows(env, rows);
}

async function findDuplicateProofHash(env, proofHash, excludeReqId = '') {
  const cleanHash = String(proofHash || '').trim().toLowerCase();
  if (!cleanHash) return { duplicate: false, matchReqId: '', matchNomorPesanan: '', matchKodeWarung: '', matchStatus: '', matchType: '' };
  const exclude = String(excludeReqId || '').trim();
  const rows = await d1All(
    env,
    'payment_proof_index',
    'SELECT pesanan_id, jenis, kode_warung, nomor_pesanan, status FROM payment_proof_index WHERE bukti_hash = ? AND pesanan_id != ? AND status IN (?, ?) LIMIT 10',
    [cleanHash, exclude, PAYMENT_STATUS.ACTIVE, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  return await resolveIndexDuplicateRows(env, rows);
}

function formatDupOrderRef(dup) {
  if (!dup || !dup.duplicate) return '';
  const no = String(dup.matchNomorPesanan || '').trim();
  const id = String(dup.matchReqId || '').trim();
  const kode = String(dup.matchKodeWarung || '').trim();
  const core = no && id && no !== id ? (no + ' / ' + id) : (no || id);
  return kode ? (core + ' [' + kode + ']') : core;
}

async function approvePerpanjangOrder(env, { reqId, kode = '', oleh = 'Admin', metaPatch = null }) {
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
  if (!hasOrderProof(meta)) {
    return { ok: false, status: 400, error: 'Bukti transfer wajib ada sebelum menyetujui.' };
  }
  const negInfoPerp = await getShopNegara(env, resolvedKode).catch(() => null);
  const { mataUang, hargaPaketRm: hargaPaket, hargaValidasi } = getOrderExpectedAmount(meta, 'perpanjang', '', negInfoPerp && negInfoPerp.negara);
  const labelUang = formatCurrencyLabel(mataUang);
  const jumlahDibayar = Number(meta.jumlah_dibayar) || 0;
  if (!hargaValidasi || jumlahDibayar !== hargaValidasi) {
    const locUang = String(mataUang || 'MYR').toUpperCase() === 'IDR' ? 'id-ID' : 'en-MY';
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString(locUang) + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString(locUang) + ').' };
  }

  const lis = await findLicenseByKode(env, resolvedKode);
  if (!lis) return { ok: false, status: 404, error: 'Lisensi tidak ketemu: ' + resolvedKode };
  const lisId = lis.id || lis.$id;
  const tz = await getShopTimezone(env, resolvedKode);
  const todayStr = formatYmdInTz(new Date(), tz);
  const isSetupApprove = isLicenseSetupServer(lis);
  const isCabangTagihan = Boolean(meta.is_cabang || isCabangLicense(lis));

  // Mutlak diturunkan dari metadata pesanan sisi server (tidak percaya kiriman klien/caller).
  let resolvedTier = normalizeTier(
    meta.tier_pilihan || meta.tier || inferTierFromPaket(meta.paket || (reqRow && reqRow.paket), '') || lis.tier,
    resolvedKode
  );
  if (!resolvedTier || resolvedTier === 'TRIAL') resolvedTier = 'RM 29';
  const resolvedPeriode = meta.periode
    ? normalizePeriode(meta.periode)
    : normalizePeriode('', meta.paket || (reqRow && reqRow.paket) || '');
  const hariFinal = getPerpanjangHari(resolvedPeriode);

  const currentExp = String(lis.sampai_tanggal || '').trim();
  const baseYmd = isSetupApprove
    ? todayStr
    : ((/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr);
  const sampai = addDaysYmd(baseYmd, hariFinal);

  const tQuota = getQuotaForTier(resolvedTier, resolvedKode);
  const now = new Date().toISOString();
  const prevTier = normalizeTier(lis.tier, resolvedKode);
  const prevAddonExpiresJson = String(lis.addon_expires_json || '').trim();

  // Pertahankan masa aktif add-on yang masih berjalan (belum kedaluwarsa) saat perpanjangan paket; add-on kedaluwarsa tetap dibersihkan.
  const prevExpMap = parseAddonExpiresMap(prevAddonExpiresJson);
  const keptExpMap = {};
  for (const [kExp, vExp] of Object.entries(prevExpMap)) {
    if (vExp && vExp >= todayStr) keptExpMap[kExp] = vExp;
  }
  // Bersihkan sisa tanggal kedaluwarsa add-on yang tidak berlaku pada paket tujuan.
  if (resolvedTier !== 'RM 99') {
    delete keptExpMap.kiosk;
  }
  if (resolvedTier === 'RM 29') {
    delete keptExpMap.grow;
    delete keptExpMap.katalog;
  }
  const nextAddonExpiresJson = Object.keys(keptExpMap).length > 0 ? JSON.stringify(keptExpMap) : '';

  const activeAddonRows = await d1All(
    env,
    'addon_requests',
    'SELECT jenis_addon, jumlah_lama, jumlah_baru, sampai_tanggal FROM addon_requests WHERE kode_warung = ? AND status = ? AND sampai_tanggal >= ?',
    [resolvedKode, PAYMENT_STATUS.ACTIVE, todayStr]
  ).catch(() => []);
  const activeDeltaByJenis = new Map();
  let hasActiveKatalogRow = false;
  for (const ar of activeAddonRows) {
    const jAr = String((ar && ar.jenis_addon) || '').trim().toLowerCase();
    const sAr = String((ar && ar.sampai_tanggal) || '').trim();
    if (!jAr || !/^\d{4}-\d{2}-\d{2}$/.test(sAr) || sAr < todayStr) continue;
    if (jAr === 'katalog') {
      hasActiveKatalogRow = true;
      continue;
    }
    const qCol = getAddonQuotaColumn(jAr);
    if (!qCol) continue;
    const dRaw = (Number(ar.jumlah_baru) || 0) - (Number(ar.jumlah_lama) || 0);
    const d = dRaw > 0 ? dRaw : getAddonPackDelta(jAr);
    if (d > 0) {
      activeDeltaByJenis.set(jAr, (activeDeltaByJenis.get(jAr) || 0) + d);
    }
  }

  const nextQuotas = {};
  const kuotaDitambahkan = {};
  for (const col of QUOTA_COLS_ALL) {
    const baseNew = Number(tQuota[col]) || 0;
    const curCol = Number(lis[col]) || 0;
    let extraActive = 0;
    if (col === 'max_pelayan' && keptExpMap.pelayan) extraActive = activeDeltaByJenis.get('pelayan') || 0;
    else if (col === 'max_kasir' && keptExpMap.kasir) extraActive = activeDeltaByJenis.get('kasir') || 0;
    else if (col === 'max_dapur' && keptExpMap.dapur) extraActive = activeDeltaByJenis.get('dapur') || 0;
    else if (col === 'max_staf_dapur' && keptExpMap.dapur) extraActive = activeDeltaByJenis.get('dapur') || 0;
    else if (col === 'max_meja' && keptExpMap.meja) extraActive = activeDeltaByJenis.get('meja') || 0;
    else if (col === 'max_menu' && keptExpMap.menu) extraActive = activeDeltaByJenis.get('menu') || 0;
    else if (col === 'max_kiosk' && keptExpMap.kiosk && resolvedTier === 'RM 99') {
      extraActive = Math.min(MAX_KIOSK_QUOTA, activeDeltaByJenis.get('kiosk') || 0);
    }
    const totalNew = col === 'max_kiosk' ? Math.min(MAX_KIOSK_QUOTA, baseNew + extraActive) : (baseNew + extraActive);
    nextQuotas[col] = totalNew;
    kuotaDitambahkan[col] = Math.max(0, totalNew - curCol);
  }
  const prevKatalog = Number(lis.katalog) ? 1 : 0;
  const keepKatalogActive = Boolean(
    (resolvedTier === 'RM 59' || resolvedTier === 'RM 99') &&
    keptExpMap.katalog &&
    (hasActiveKatalogRow || prevKatalog === 1)
  );
  const nextKatalog = (tQuota.katalog || keepKatalogActive) ? 1 : 0;

  // Klaim atomik: hanya satu jalur (AI / web admin / Telegram) yang boleh mengubah status.
  const claimRes = await d1Run(
    env,
    'UPDATE perpanjang_requests SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
    [PAYMENT_STATUS.ACTIVE, now, reqId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Pesanan sudah diproses oleh jalur lain.',
    };
  }

  try {
    await d1Run(
      env,
      'UPDATE licenses SET sampai_tanggal = ?, aktif = ?, status = ?, tier = ?, periode = ?, max_kasir = ?, max_pelayan = ?, max_dapur = ?, max_staf_dapur = ?, max_meja = ?, max_menu = ?, max_kiosk = ?, katalog = ?, addon_expires_json = ?, updated_at = ? WHERE id = ?',
      [sampai, 1, 'aktif', resolvedTier, resolvedPeriode, nextQuotas.max_kasir, nextQuotas.max_pelayan, nextQuotas.max_dapur, nextQuotas.max_staf_dapur, nextQuotas.max_meja, nextQuotas.max_menu, nextQuotas.max_kiosk, nextKatalog, nextAddonExpiresJson, now, lisId]
    );
    const addonKey = 'addons_' + resolvedKode;
    const existingAddonSet = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKey]);
    if (existingAddonSet) {
      let curAddonObj = {};
      if (existingAddonSet.value) {
        try {
          const parsedAddon = JSON.parse(String(existingAddonSet.value));
          if (parsedAddon && typeof parsedAddon === 'object' && !Array.isArray(parsedAddon)) {
            curAddonObj = { ...parsedAddon };
          }
        } catch (_) {}
      }
      let changedAddon = false;
      for (const kAddon of SETTINGS_FEATURE_ADDONS) {
        if (!Object.prototype.hasOwnProperty.call(curAddonObj, kAddon)) continue;
        const isPaidOnly = PAID_ONLY_FEATURE_ADDONS.has(kAddon);
        const blockedByNewTier = (kAddon === 'grow' && resolvedTier === 'RM 29');
        const stillValid = !blockedByNewTier && Boolean(keptExpMap[kAddon] && keptExpMap[kAddon] >= todayStr);
        const includedByNewTier = !isPaidOnly && (resolvedTier === 'RM 99' || resolvedTier === 'TRIAL');
        if (!stillValid && !includedByNewTier) {
          delete curAddonObj[kAddon];
          changedAddon = true;
        }
      }
      if (changedAddon) {
        if (Object.keys(curAddonObj).length === 0) {
          await d1Run(env, 'DELETE FROM settings WHERE id = ?', [existingAddonSet.id]);
        } else {
          await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify(curAddonObj), now, existingAddonSet.id]);
        }
      }
    }
  } catch (err) {
    await d1Run(
      env,
      'UPDATE perpanjang_requests SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
      [PAYMENT_STATUS.WAITING_VERIFICATION, new Date().toISOString(), reqId, PAYMENT_STATUS.ACTIVE]
    ).catch(() => {});
    throw err;
  }

  const efekDiberikan = {
    type: 'perpanjang',
    hari_ditambahkan: hariFinal,
    is_setup_approve: isSetupApprove,
    naik_tier: prevTier !== resolvedTier,
    addon_direset: Object.keys(keptExpMap).length === 0 && Boolean(prevAddonExpiresJson),
    addon_dipertahankan: Object.keys(keptExpMap),
    kuota_ditambahkan: kuotaDitambahkan,
    katalog_diaktifkan: !prevKatalog && nextKatalog === 1,
    sebelum: {
      sampai_tanggal: currentExp,
      aktif: lis.aktif ? 1 : 0,
      status: String(lis.status || 'aktif'),
      tier: prevTier,
      periode: normalizePeriode(lis.periode, lis.paket),
      max_kasir: Number(lis.max_kasir) || 0,
      max_pelayan: Number(lis.max_pelayan) || 0,
      max_dapur: Number(lis.max_dapur) || 0,
      max_staf_dapur: Number(lis.max_staf_dapur) || 0,
      max_meja: Number(lis.max_meja) || 0,
      max_menu: Number(lis.max_menu) || 0,
      max_kiosk: Number(lis.max_kiosk) || 0,
      katalog: prevKatalog,
      addon_expires_json: prevAddonExpiresJson,
    },
    sesudah: {
      sampai_tanggal: sampai,
      tier: resolvedTier,
      periode: resolvedPeriode,
      addon_expires_json: nextAddonExpiresJson,
    },
  };
  const isAuto = oleh === 'AI_OTOMATIS' || Boolean(metaPatch && metaPatch.ai_status === 'lulus_otomatis');
  const wasFlagged = Boolean(meta.wajib_manual || meta.ai_status === 'perlu_keputusan_admin');
  const flaggedAlasan = String(meta.wajib_manual_alasan || meta.ai_alasan || '').trim();
  const flaggedDupId = String(meta.wajib_manual_duplikat_id || '').trim();
  const flaggedDupNo = String(meta.wajib_manual_duplikat_nomor || '').trim();
  await savePaymentMeta(env, 'perpanjang', reqId, {
    ...meta,
    ...(metaPatch && typeof metaPatch === 'object' ? metaPatch : {}),
    tier: resolvedTier,
    periode: resolvedPeriode,
    tambah_hari: hariFinal,
    harga_paket_tampilan: hargaValidasi,
    status: PAYMENT_STATUS.ACTIVE,
    efek_diberikan: efekDiberikan,
    wajib_manual: false,
    wajib_manual_alasan: '',
    wajib_manual_sejak: '',
    wajib_manual_duplikat_id: '',
    wajib_manual_duplikat_nomor: '',
    wajib_manual_duplikat_kode: '',
    ...(wasFlagged && !isAuto ? {
      wajib_manual_diloloskan: true,
      wajib_manual_alasan_sebelumnya: flaggedAlasan,
      wajib_manual_duplikat_sebelumnya: flaggedDupId,
      wajib_manual_duplikat_nomor_sebelumnya: flaggedDupNo,
    } : {}),
    verifikasi_akhir_status: isAuto ? 'belum' : 'sudah',
    verifikasi_akhir_oleh: isAuto ? '' : oleh,
    verifikasi_akhir_pada: isAuto ? '' : now,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await upsertPaymentProofIndex(env, {
    type: 'perpanjang',
    reqId,
    kode_warung: resolvedKode,
    nomor_pesanan: meta.nomor_pesanan || '',
    bukti_hash: (metaPatch && metaPatch.bukti_hash) || meta.bukti_hash || '',
    nomor_rujukan: (metaPatch && metaPatch.nomor_rujukan) || meta.nomor_rujukan || (meta.ai_resi && meta.ai_resi.nomor_rujukan) || '',
    nominal: (metaPatch && metaPatch.ai_resi && typeof metaPatch.ai_resi.nominal === 'number') ? metaPatch.ai_resi.nominal : jumlahDibayar,
    tanggal_resi: (metaPatch && metaPatch.ai_resi && metaPatch.ai_resi.tanggal) || meta.tanggal_bayar || '',
    r2_key: (metaPatch && metaPatch.bukti_bayar_key) || meta.bukti_bayar_key || '',
    proof_url: (metaPatch && metaPatch.bukti_bayar_url) || meta.bukti_bayar_url || '',
    mime: (metaPatch && metaPatch.bukti_bayar_mime) || meta.bukti_bayar_mime || '',
    size: (metaPatch && metaPatch.bukti_bayar_size) || meta.bukti_bayar_size || 0,
    status: PAYMENT_STATUS.ACTIVE,
  }).catch((err) => { console.error('upsert_ppi_approve_perp_error', reqId, err?.message || err); });
  const auditAlasan = isAuto
    ? buildAutoApproveAuditAlasan((metaPatch && metaPatch.ai_resi) || meta.ai_resi, mataUang, hargaValidasi, (metaPatch && metaPatch.ai_alasan) || meta.ai_alasan || '')
    : ((wasFlagged && flaggedAlasan)
        ? ('Admin meloloskan pesanan bertanda wajib manual: ' + flaggedAlasan + (flaggedDupId ? ' (pembanding: ' + (flaggedDupNo && flaggedDupNo !== flaggedDupId ? flaggedDupNo + ' / ' : '') + flaggedDupId + ')' : ''))
        : '');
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
    mata_uang: mataUang,
    ...(auditAlasan ? { alasan: auditAlasan } : {}),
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
      tambah_hari: hariFinal,
      tier: resolvedTier,
      periode: resolvedPeriode,
      verifikasi_akhir_status: isAuto ? 'belum' : 'sudah',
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
  if (curStatus === PAYMENT_STATUS.WAITING_PAYMENT) {
    return await cancelPendingPaymentOrder(env, {
      type: 'perpanjang',
      reqId,
      oleh,
      alasan: cleanAlasan,
      isAdmin: true,
    });
  }
  if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_VERIFICATION + '" atau "' + PAYMENT_STATUS.WAITING_PAYMENT + '" yang bisa ditolak (status sekarang: ' + curStatus + ').',
    };
  }
  const now = new Date().toISOString();
  const claimRes = await d1Run(
    env,
    'UPDATE perpanjang_requests SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
    [PAYMENT_STATUS.REJECTED, now, reqId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Pesanan sudah diproses oleh jalur lain.',
    };
  }
  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  const mataUang = await resolveOrderCurrency(env, meta, kode);
  await savePaymentMeta(env, 'perpanjang', reqId, {
    ...(meta || { reqId, type: 'perpanjang', kode_warung: kode, paket: reqRow.paket }),
    status: PAYMENT_STATUS.REJECTED,
    alasan_tolak: cleanAlasan,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await updatePaymentProofIndexStatus(env, 'perpanjang', reqId, PAYMENT_STATUS.REJECTED).catch(() => {});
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
    mata_uang: mataUang,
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
  if (!hasOrderProof(meta)) {
    return { ok: false, status: 400, error: 'Bukti transfer wajib ada sebelum menyetujui.' };
  }
  const jenis = String(reqRow.jenis_addon || '').trim().toLowerCase();
  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  const negInfoAddon = await getShopNegara(env, kode).catch(() => null);
  const { mataUang, hargaPaketRm: hargaPaket, hargaValidasi } = getOrderExpectedAmount(meta, 'addon', jenis, negInfoAddon && negInfoAddon.negara);
  const labelUang = formatCurrencyLabel(mataUang);
  const jumlahDibayar = Number(meta.jumlah_dibayar) || 0;
  if (!hargaValidasi || jumlahDibayar !== hargaValidasi) {
    const locUang = String(mataUang || 'MYR').toUpperCase() === 'IDR' ? 'id-ID' : 'en-MY';
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString(locUang) + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString(locUang) + ').' };
  }

  const featureOnlyAddons = ['katalog', 'laporan', 'backup', 'offline', 'grow', 'myinvois', 'efaktur', 'layar_status', 'customer_display'];
  const isQuotaAddon = QUOTA_ADDONS.has(jenis);
  let delta = isQuotaAddon ? getAddonPackDelta(jenis) : 0;
  if (jenis === 'kiosk') {
    const reqDelta = Number(meta && meta.delta);
    const rowDelta = (Number(reqRow.jumlah_baru) || 0) - (Number(reqRow.jumlah_lama) || 0);
    const chosen = Number.isInteger(reqDelta) && reqDelta > 0
      ? reqDelta
      : (Number.isInteger(rowDelta) && rowDelta > 0 ? rowDelta : getAddonPackDelta('kiosk'));
    delta = Math.max(1, Math.min(MAX_KIOSK_QUOTA, chosen));
  }
  if (isQuotaAddon && delta <= 0) {
    return { ok: false, status: 400, error: 'Jenis add-on kuota tidak valid: ' + reqRow.jenis_addon };
  }
  if (!isQuotaAddon && !featureOnlyAddons.includes(jenis)) {
    return { ok: false, status: 400, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon };
  }

  const lis = await findLicenseByKode(env, kode);
  if (!lis) return { ok: false, status: 404, error: 'Lisensi tidak ketemu: ' + kode };
  const addonKeyCheck = 'addons_' + kode;
  const [addonSetRowCheck, negaraInfoCheck] = await Promise.all([
    d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKeyCheck]),
    getShopNegara(env, kode),
  ]);
  let addonSetObjCheck = {};
  if (addonSetRowCheck && addonSetRowCheck.value) { try { addonSetObjCheck = JSON.parse(String(addonSetRowCheck.value)) || {}; } catch (_) {} }
  const lisTierCheck = normalizeTier(lis && lis.tier, lis && lis.kode_warung);
  const lisMaxMenuCheck = Math.max(Number(lis && lis.max_menu) || 0, Number(getQuotaForTier(lisTierCheck, kode).max_menu) || 0);
  if (lisTierCheck === 'RM 99' && jenis === 'menu' && lisMaxMenuCheck >= 999999) {
    return { ok: false, status: 403, error: 'Menu sudah Unlimited di Pro.' };
  }
  const tz = await getShopTimezone(env, kode);
  const elig = checkAddonEligibility(lis, jenis, addonSetObjCheck, negaraInfoCheck.negara, tz);
  if (!elig.ok) {
    return { ok: false, status: elig.status, error: elig.error };
  }
  const lisId = lis.id || lis.$id;
  const todayStr = formatYmdInTz(new Date(), tz);
  const addonSampai = addDaysYmd(todayStr, ADDON_DURATION_DAYS);
  const prevAddonExpiresJson = String(lis.addon_expires_json || '').trim();
  const nextAddonExpiresMap = { ...parseAddonExpiresMap(lis.addon_expires_json), [jenis]: addonSampai };
  const nextAddonExpiresJson = JSON.stringify(nextAddonExpiresMap);

  const patchLisensi = { addon_expires_json: nextAddonExpiresJson };
  const quotaCol = getAddonQuotaColumn(jenis);
  const dapurStafIkutTambah = Boolean(jenis === 'dapur' && lis.max_staf_dapur !== undefined);
  const isSettingsFeature = !quotaCol && jenis !== 'katalog';
  if (quotaCol) {
    if (jenis === 'kiosk') {
      const activeKioskBase = getEffectiveKioskQuota(lis, tz);
      patchLisensi[quotaCol] = Math.min(MAX_KIOSK_QUOTA, activeKioskBase + delta);
    } else {
      patchLisensi[quotaCol] = (Number(lis[quotaCol]) || 0) + delta;
      if (dapurStafIkutTambah) patchLisensi.max_staf_dapur = (Number(lis.max_staf_dapur) || 0) + delta;
    }
  } else if (jenis === 'katalog') {
    patchLisensi.katalog = 1;
  }

  const now = new Date().toISOString();
  // Klaim atomik sebelum memodifikasi kuota/fitur lisensi dan menyimpan masa berlaku 30 hari.
  const claimRes = await d1Run(
    env,
    'UPDATE addon_requests SET status = ?, sampai_tanggal = ?, updated_at = ? WHERE id = ? AND status = ?',
    [PAYMENT_STATUS.ACTIVE, addonSampai, now, rowId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Pesanan sudah diproses oleh jalur lain.',
    };
  }

  try {
    const cols = Object.keys(patchLisensi);
    const sets = cols.map(c => c + ' = ?');
    sets.push('updated_at = ?');
    const vals = [...cols.map(c => patchLisensi[c]), now, lisId];
    await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);

    if (isSettingsFeature) {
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
  } catch (err) {
    await d1Run(
      env,
      'UPDATE addon_requests SET status = ?, sampai_tanggal = ?, updated_at = ? WHERE id = ? AND status = ?',
      [PAYMENT_STATUS.WAITING_VERIFICATION, '', new Date().toISOString(), rowId, PAYMENT_STATUS.ACTIVE]
    ).catch(() => {});
    throw err;
  }

  const efekDiberikan = {
    type: 'addon',
    jenis_addon: jenis,
    delta,
    durasi_hari: ADDON_DURATION_DAYS,
    sampai_tanggal: addonSampai,
    dapur_staf_ikut_tambah: dapurStafIkutTambah,
    katalog_diaktifkan: jenis === 'katalog',
    fitur_settings_diaktifkan: isSettingsFeature ? jenis : '',
    sebelum: {
      max_kasir: Number(lis.max_kasir) || 0,
      max_pelayan: Number(lis.max_pelayan) || 0,
      max_dapur: Number(lis.max_dapur) || 0,
      max_staf_dapur: Number(lis.max_staf_dapur) || 0,
      max_meja: Number(lis.max_meja) || 0,
      max_menu: Number(lis.max_menu) || 0,
      katalog: Number(lis.katalog) ? 1 : 0,
      addon_expires_json: prevAddonExpiresJson,
    },
    sesudah: {
      sampai_tanggal: addonSampai,
      addon_expires_json: nextAddonExpiresJson,
    },
  };
  const isAuto = oleh === 'AI_OTOMATIS' || Boolean(metaPatch && metaPatch.ai_status === 'lulus_otomatis');
  const wasFlagged = Boolean(meta.wajib_manual || meta.ai_status === 'perlu_keputusan_admin');
  const flaggedAlasan = String(meta.wajib_manual_alasan || meta.ai_alasan || '').trim();
  const flaggedDupId = String(meta.wajib_manual_duplikat_id || '').trim();
  const flaggedDupNo = String(meta.wajib_manual_duplikat_nomor || '').trim();
  await savePaymentMeta(env, 'addon', rowId, {
    ...meta,
    ...(metaPatch && typeof metaPatch === 'object' ? metaPatch : {}),
    delta,
    durasi_hari: ADDON_DURATION_DAYS,
    sampai_tanggal: addonSampai,
    harga_paket_tampilan: hargaValidasi,
    status: PAYMENT_STATUS.ACTIVE,
    efek_diberikan: efekDiberikan,
    wajib_manual: false,
    wajib_manual_alasan: '',
    wajib_manual_sejak: '',
    wajib_manual_duplikat_id: '',
    wajib_manual_duplikat_nomor: '',
    wajib_manual_duplikat_kode: '',
    ...(wasFlagged && !isAuto ? {
      wajib_manual_diloloskan: true,
      wajib_manual_alasan_sebelumnya: flaggedAlasan,
      wajib_manual_duplikat_sebelumnya: flaggedDupId,
      wajib_manual_duplikat_nomor_sebelumnya: flaggedDupNo,
    } : {}),
    verifikasi_akhir_status: isAuto ? 'belum' : 'sudah',
    verifikasi_akhir_oleh: isAuto ? '' : oleh,
    verifikasi_akhir_pada: isAuto ? '' : now,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await upsertPaymentProofIndex(env, {
    type: 'addon',
    reqId: rowId,
    kode_warung: kode,
    nomor_pesanan: meta.nomor_pesanan || '',
    bukti_hash: (metaPatch && metaPatch.bukti_hash) || meta.bukti_hash || '',
    nomor_rujukan: (metaPatch && metaPatch.nomor_rujukan) || meta.nomor_rujukan || (meta.ai_resi && meta.ai_resi.nomor_rujukan) || '',
    nominal: (metaPatch && metaPatch.ai_resi && typeof metaPatch.ai_resi.nominal === 'number') ? metaPatch.ai_resi.nominal : jumlahDibayar,
    tanggal_resi: (metaPatch && metaPatch.ai_resi && metaPatch.ai_resi.tanggal) || meta.tanggal_bayar || '',
    r2_key: (metaPatch && metaPatch.bukti_bayar_key) || meta.bukti_bayar_key || '',
    proof_url: (metaPatch && metaPatch.bukti_bayar_url) || meta.bukti_bayar_url || '',
    mime: (metaPatch && metaPatch.bukti_bayar_mime) || meta.bukti_bayar_mime || '',
    size: (metaPatch && metaPatch.bukti_bayar_size) || meta.bukti_bayar_size || 0,
    status: PAYMENT_STATUS.ACTIVE,
  }).catch((err) => { console.error('upsert_ppi_approve_addon_error', rowId, err?.message || err); });
  const auditAlasan = isAuto
    ? buildAutoApproveAuditAlasan((metaPatch && metaPatch.ai_resi) || meta.ai_resi, mataUang, hargaValidasi, (metaPatch && metaPatch.ai_alasan) || meta.ai_alasan || '')
    : ((wasFlagged && flaggedAlasan)
        ? ('Admin meloloskan pesanan bertanda wajib manual: ' + flaggedAlasan + (flaggedDupId ? ' (pembanding: ' + (flaggedDupNo && flaggedDupNo !== flaggedDupId ? flaggedDupNo + ' / ' : '') + flaggedDupId + ')' : ''))
        : '');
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
    mata_uang: mataUang,
    ...(auditAlasan ? { alasan: auditAlasan } : {}),
    waktu: now,
  });
  invalidateShopLicenseCache(env, kode);
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      kode,
      status: PAYMENT_STATUS.ACTIVE,
      nomor_pesanan: meta.nomor_pesanan || '',
      jenis,
      delta,
      durasi_hari: ADDON_DURATION_DAYS,
      sampai_tanggal: addonSampai,
      patchLisensi,
      verifikasi_akhir_status: isAuto ? 'belum' : 'sudah',
    },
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
  if (curStatus === PAYMENT_STATUS.WAITING_PAYMENT) {
    return await cancelPendingPaymentOrder(env, {
      type: 'addon',
      reqId: rowId,
      oleh,
      alasan: cleanAlasan,
      isAdmin: true,
    });
  }
  if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_VERIFICATION + '" atau "' + PAYMENT_STATUS.WAITING_PAYMENT + '" yang bisa ditolak (status sekarang: ' + curStatus + ').',
    };
  }
  const now = new Date().toISOString();
  const claimRes = await d1Run(
    env,
    'UPDATE addon_requests SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
    [PAYMENT_STATUS.REJECTED, now, rowId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Pesanan sudah diproses oleh jalur lain.',
    };
  }
  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  const mataUang = await resolveOrderCurrency(env, meta, kode);
  await savePaymentMeta(env, 'addon', rowId, {
    ...(meta || { reqId: rowId, type: 'addon', kode_warung: kode, paket: reqRow.paket }),
    status: PAYMENT_STATUS.REJECTED,
    alasan_tolak: cleanAlasan,
    diproses_oleh: oleh,
    diputuskan_oleh: oleh,
    diproses_pada: now,
  });
  await updatePaymentProofIndexStatus(env, 'addon', rowId, PAYMENT_STATUS.REJECTED).catch(() => {});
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
    mata_uang: mataUang,
    alasan: cleanAlasan,
    waktu: now,
  });
  return { ok: true, status: 200, data: { ok: true, status: PAYMENT_STATUS.REJECTED, alasan_tolak: cleanAlasan } };
}

async function cancelPendingPaymentOrder(env, { type, reqId, kode = '', oleh = '', alasan = '', isAdmin = false }) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const cleanId = String(reqId || '').trim();
  if (!cleanId) return { ok: false, status: 400, error: 'reqId wajib diisi.' };
  const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const reqRow = await getD1RowById(env, table, cleanId);
  if (!reqRow) return { ok: false, status: 404, error: 'Pesanan pembayaran tidak ditemukan.' };
  const rowKode = String(reqRow.kode_warung || '').trim().toUpperCase();
  if (!isAdmin) {
    const cleanKode = String(kode || '').trim().toUpperCase();
    if (!cleanKode || rowKode !== cleanKode) {
      return { ok: false, status: 403, error: 'Kode warung tidak cocok dengan pesanan.' };
    }
  }
  const meta = await getPaymentMeta(env, cleanType, cleanId);
  const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.WAITING_PAYMENT || hasOrderProof(meta)) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan berstatus "' + PAYMENT_STATUS.WAITING_PAYMENT + '" tanpa bukti bayar yang bisa dibatalkan (status sekarang: ' + curStatus + ').',
    };
  }
  const targetStatus = isAdmin ? PAYMENT_STATUS.REJECTED : PAYMENT_STATUS.CANCELLED;
  const cleanAlasan = String(alasan || (isAdmin ? 'Ditolak admin sebelum bukti dikirim' : 'Dibatalkan oleh pemilik warung')).trim().slice(0, 300);
  const now = new Date().toISOString();
  const claimRes = await d1Run(
    env,
    'UPDATE ' + table + ' SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
    [targetStatus, now, cleanId, PAYMENT_STATUS.WAITING_PAYMENT]
  );
  if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Pesanan sudah berubah status dan tidak bisa dibatalkan.',
    };
  }
  const actor = String(oleh || (isAdmin ? 'Admin' : rowKode));
  const mataUang = await resolveOrderCurrency(env, meta, rowKode);
  await savePaymentMeta(env, cleanType, cleanId, {
    ...(meta || { reqId: cleanId, type: cleanType, kode_warung: rowKode, paket: reqRow.paket }),
    status: targetStatus,
    ...(isAdmin ? { alasan_tolak: cleanAlasan } : { alasan_batal: cleanAlasan }),
    dibatalkan_oleh: actor,
    dibatalkan_pada: now,
    diproses_oleh: actor,
    diputuskan_oleh: actor,
    diproses_pada: now,
  });
  await updatePaymentProofIndexStatus(env, cleanType, cleanId, targetStatus).catch(() => {});
  await writePaymentAuditLog(env, {
    kode_warung: rowKode,
    aksi: isAdmin ? 'BAYAR_TOLAK' : 'BAYAR_BATAL',
    oleh: actor,
    dari: PAYMENT_STATUS.WAITING_PAYMENT,
    ke: targetStatus,
    nomor_pesanan: (meta && meta.nomor_pesanan) || '',
    paket: (meta && meta.paket) || reqRow.paket || '',
    harga_paket: (meta && meta.harga_paket) || 0,
    jumlah_dibayar: 0,
    mata_uang: mataUang,
    alasan: cleanAlasan,
    waktu: now,
  });
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      type: cleanType,
      reqId: cleanId,
      kode_warung: rowKode,
      nomor_pesanan: (meta && meta.nomor_pesanan) || '',
      status: targetStatus,
      ...(isAdmin ? { alasan_tolak: cleanAlasan } : { alasan_batal: cleanAlasan }),
    },
  };
}

async function markPaymentFinalVerified(env, { type, reqId, oleh = 'Admin', catatan = '' }) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const cleanId = String(reqId || '').trim();
  if (!cleanId) return { ok: false, status: 400, error: 'reqId wajib diisi.' };
  const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const reqRow = await getD1RowById(env, table, cleanId);
  if (!reqRow) return { ok: false, status: 404, error: 'Pesanan tidak ditemukan.' };
  const meta = await getPaymentMeta(env, cleanType, cleanId);
  if (!meta) return { ok: false, status: 404, error: 'Metadata pesanan tidak ditemukan.' };
  const sqlStatus = normalizePaymentStatus(reqRow.status);
  const metaStatus = normalizePaymentStatus(meta.status || reqRow.status);
  if (sqlStatus !== PAYMENT_STATUS.ACTIVE || metaStatus !== PAYMENT_STATUS.ACTIVE || meta.ai_status !== 'lulus_otomatis' || meta.dibatalkan_dari_otomatis) {
    return {
      ok: false,
      status: 409,
      error: 'Hanya pesanan lulus otomatis yang berstatus Aktif yang bisa ditandai verifikasi akhir.',
    };
  }
  if (meta.verifikasi_akhir_status === 'sudah') {
    return {
      ok: true,
      status: 200,
      alreadyVerified: true,
      data: {
        ok: true,
        alreadyVerified: true,
        type: cleanType,
        reqId: cleanId,
        nomor_pesanan: meta.nomor_pesanan || '',
        verifikasi_akhir_status: 'sudah',
        verifikasi_akhir_oleh: meta.verifikasi_akhir_oleh || oleh,
        verifikasi_akhir_pada: meta.verifikasi_akhir_pada || '',
      },
    };
  }
  const now = new Date().toISOString();
  const cleanCatatan = String(catatan || '').trim().slice(0, 300);
  const kode = String(reqRow.kode_warung || meta.kode_warung || '').trim().toUpperCase();
  const nextMetaVal = JSON.stringify({
    ...meta,
    status: PAYMENT_STATUS.ACTIVE,
    verifikasi_akhir_status: 'sudah',
    verifikasi_akhir_oleh: oleh,
    verifikasi_akhir_pada: now,
    verifikasi_akhir_catatan: cleanCatatan,
  });
  const key = getPaymentMetaKey(cleanType, cleanId);
  const updRes = await d1Run(
    env,
    'UPDATE settings SET value = ?, updated_at = ? WHERE "key" = ? AND EXISTS (SELECT 1 FROM ' + table + ' WHERE id = ? AND status = ?) AND COALESCE(json_extract(value, \'$.verifikasi_akhir_status\'), \'\') != \'sudah\' AND COALESCE(json_extract(value, \'$.verifikasi_akhir_status\'), \'\') != \'dibatalkan\' AND COALESCE(json_extract(value, \'$.dibatalkan_dari_otomatis\'), 0) != 1',
    [nextMetaVal, now, key, cleanId, PAYMENT_STATUS.ACTIVE]
  );
  if ((Number(updRes && updRes.meta && updRes.meta.changes) || 0) === 0) {
    const latestRow = await getD1RowById(env, table, cleanId);
    const latestMeta = await getPaymentMeta(env, cleanType, cleanId);
    if (latestRow && normalizePaymentStatus(latestRow.status) === PAYMENT_STATUS.ACTIVE && latestMeta && latestMeta.verifikasi_akhir_status === 'sudah' && !latestMeta.dibatalkan_dari_otomatis) {
      return {
        ok: true,
        status: 200,
        alreadyVerified: true,
        data: {
          ok: true,
          alreadyVerified: true,
          type: cleanType,
          reqId: cleanId,
          nomor_pesanan: latestMeta.nomor_pesanan || '',
          verifikasi_akhir_status: 'sudah',
          verifikasi_akhir_oleh: latestMeta.verifikasi_akhir_oleh || oleh,
          verifikasi_akhir_pada: latestMeta.verifikasi_akhir_pada || '',
        },
      };
    }
    return {
      ok: false,
      status: 409,
      error: 'Status pesanan sudah berubah dan tidak bisa ditandai verifikasi akhir.',
    };
  }
  const mataUangFinal = await resolveOrderCurrency(env, meta, kode);
  await writePaymentAuditLog(env, {
    kode_warung: kode,
    aksi: 'BAYAR_VERIFIKASI_AKHIR',
    oleh,
    dari: 'belum_verifikasi_akhir',
    ke: 'sudah_verifikasi_akhir',
    nomor_pesanan: meta.nomor_pesanan || '',
    paket: meta.paket || reqRow.paket || '',
    harga_paket: Number(meta.harga_paket) || 0,
    jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
    mata_uang: mataUangFinal,
    alasan: cleanCatatan || 'Mutasi sudah dicek admin',
    waktu: now,
  });
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      type: cleanType,
      reqId: cleanId,
      kode_warung: kode,
      nomor_pesanan: meta.nomor_pesanan || '',
      verifikasi_akhir_status: 'sudah',
      verifikasi_akhir_oleh: oleh,
      verifikasi_akhir_pada: now,
    },
  };
}

async function revokeAutoApprovedOrder(env, { type, reqId, alasan, oleh = 'Admin' }) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const cleanId = String(reqId || '').trim();
  const cleanAlasan = String(alasan || '').trim().slice(0, 300);
  if (!cleanId) return { ok: false, status: 400, error: 'reqId wajib diisi.' };
  if (!cleanAlasan) return { ok: false, status: 400, error: 'Alasan pembatalan wajib diisi.' };
  const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const reqRow = await getD1RowById(env, table, cleanId);
  if (!reqRow) return { ok: false, status: 404, error: 'Pesanan tidak ditemukan.' };
  const meta = await getPaymentMeta(env, cleanType, cleanId);
  if (!meta) return { ok: false, status: 404, error: 'Metadata pesanan tidak ditemukan.' };
  const curStatus = normalizePaymentStatus(meta.status || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.ACTIVE || meta.ai_status !== 'lulus_otomatis' || meta.dibatalkan_dari_otomatis) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Hanya pesanan lulus otomatis yang masih Aktif yang bisa dimatikan dan dibalikkan.',
    };
  }

  const kode = String(reqRow.kode_warung || meta.kode_warung || '').trim().toUpperCase();
  const lis = await findLicenseByKode(env, kode);
  if (!lis) return { ok: false, status: 404, error: 'Lisensi tidak ketemu: ' + kode };
  const lisId = lis.id || lis.$id;
  const now = new Date().toISOString();

  // Klaim atomik: pastikan satu pesanan hanya bisa dibalikkan sekali.
  const claimRes = await d1Run(
    env,
    'UPDATE ' + table + ' SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
    [PAYMENT_STATUS.REJECTED, now, cleanId, PAYMENT_STATUS.ACTIVE]
  );
  if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
    return {
      ok: false,
      status: 409,
      alreadyDecided: true,
      error: 'Pesanan sudah dibalikkan atau berubah status oleh jalur lain.',
    };
  }

  const efek = (meta.efek_diberikan && typeof meta.efek_diberikan === 'object') ? meta.efek_diberikan : {};
  let pembalikanDetail = '';
  const patchInfo = {};

  try {
    if (cleanType === 'perpanjang') {
      const sebelum = (efek.sebelum && typeof efek.sebelum === 'object') ? efek.sebelum : null;
      const hariKurang = Number(efek.hari_ditambahkan) || getPerpanjangHari(meta.periode || normalizePeriode('', meta.paket || reqRow.paket));
      if (efek.is_setup_approve) {
        const nextTier = (sebelum && sebelum.tier) ? normalizeTier(sebelum.tier, kode) : normalizeTier(lis.tier, kode);
        const nextPeriode = (sebelum && sebelum.periode) ? normalizePeriode(sebelum.periode) : normalizePeriode(lis.periode, lis.paket);
        const qSet = sebelum || getQuotaForTier(nextTier, kode);
        await d1Run(
          env,
          'UPDATE licenses SET sampai_tanggal = ?, aktif = ?, status = ?, tier = ?, periode = ?, max_kasir = ?, max_pelayan = ?, max_dapur = ?, max_staf_dapur = ?, max_meja = ?, max_menu = ?, katalog = ?, updated_at = ? WHERE id = ?',
          ['', 0, 'setup', nextTier, nextPeriode, Number(qSet.max_kasir) || 0, Number(qSet.max_pelayan) || 0, Number(qSet.max_dapur) || 0, Number(qSet.max_staf_dapur) || 0, Number(qSet.max_meja) || 0, Number(qSet.max_menu) || 0, Number(qSet.katalog) ? 1 : 0, now, lisId]
        );
        pembalikanDetail = 'Cabang dikembalikan ke status setup (nonaktif)';
        patchInfo.status_lisensi = 'setup';
        patchInfo.sampai_tanggal = '';
      } else {
        const curExp = String(lis.sampai_tanggal || '').trim();
        const exactRestore = Boolean(sebelum && sebelum.sampai_tanggal && efek.sesudah && efek.sesudah.sampai_tanggal && curExp === efek.sesudah.sampai_tanggal);
        const nextExp = exactRestore
          ? sebelum.sampai_tanggal
          : (/^\d{4}-\d{2}-\d{2}$/.test(curExp) ? addDaysYmd(curExp, -hariKurang) : '');
        const shouldRevertTier = Boolean(efek.naik_tier && sebelum);
        if (shouldRevertTier) {
          const prevTierRev = normalizeTier(sebelum.tier, kode);
          const newTierRev = normalizeTier((efek.sesudah && efek.sesudah.tier) || lis.tier, kode);
          const prevBaseQuota = getQuotaForTier(prevTierRev, kode);
          const newBaseQuota = getQuotaForTier(newTierRev, kode);
          const savedDelta = (efek.kuota_ditambahkan && typeof efek.kuota_ditambahkan === 'object') ? efek.kuota_ditambahkan : null;
          const nextRevQuotas = {};
          for (const col of QUOTA_COLS_ALL) {
            const curCol = Number(lis[col]) || 0;
            const floorCol = Number(prevBaseQuota[col]) || 0;
            const deltaCol = savedDelta && savedDelta[col] !== undefined
              ? Math.max(0, Number(savedDelta[col]) || 0)
              : Math.max(0, (Number(newBaseQuota[col]) || 0) - floorCol);
            nextRevQuotas[col] = Math.max(floorCol, curCol - deltaCol);
          }
          let nextKatalogRev = Number(lis.katalog) ? 1 : 0;
          if (prevBaseQuota.katalog) {
            nextKatalogRev = 1;
          } else {
            const sepKat = await d1First(
              env,
              'addon_requests',
              'SELECT id FROM addon_requests WHERE kode_warung = ? AND jenis_addon = ? AND status = ? LIMIT 1',
              [kode, 'katalog', PAYMENT_STATUS.ACTIVE]
            );
            if (sepKat) {
              nextKatalogRev = 1;
            } else if (efek.katalog_diaktifkan === true || (efek.katalog_diaktifkan === undefined && Number(sebelum.katalog) === 0)) {
              nextKatalogRev = 0;
            }
          }
          await d1Run(
            env,
            'UPDATE licenses SET sampai_tanggal = ?, tier = ?, periode = ?, max_kasir = ?, max_pelayan = ?, max_dapur = ?, max_staf_dapur = ?, max_meja = ?, max_menu = ?, katalog = ?, updated_at = ? WHERE id = ?',
            [
              nextExp,
              prevTierRev,
              normalizePeriode(sebelum.periode),
              nextRevQuotas.max_kasir,
              nextRevQuotas.max_pelayan,
              nextRevQuotas.max_dapur,
              nextRevQuotas.max_staf_dapur,
              nextRevQuotas.max_meja,
              nextRevQuotas.max_menu,
              nextKatalogRev,
              now,
              lisId,
            ]
          );
          pembalikanDetail = 'Masa aktif dikurangi ' + hariKurang + ' hari (menjadi ' + (nextExp || '-') + ') dan tier dikembalikan ke ' + prevTierRev;
          patchInfo.tier = prevTierRev;
        } else {
          await d1Run(
            env,
            'UPDATE licenses SET sampai_tanggal = ?, updated_at = ? WHERE id = ?',
            [nextExp, now, lisId]
          );
          pembalikanDetail = 'Masa aktif dikurangi ' + hariKurang + ' hari (menjadi ' + (nextExp || '-') + ')';
        }
        patchInfo.hari_dikurangi = hariKurang;
        patchInfo.sampai_tanggal = nextExp;
      }
    } else {
      const jenis = String(reqRow.jenis_addon || efek.jenis_addon || '').trim().toLowerCase();
      const quotaCol = getAddonQuotaColumn(jenis);
      if (quotaCol) {
        const delta = Number(efek.delta) || getAddonPackDelta(jenis);
        const curTier = normalizeTier(lis.tier, kode);
        const baseQuota = getQuotaForTier(curTier, kode);
        const floorVal = Number(baseQuota[quotaCol]) || 0;
        const curVal = Number(lis[quotaCol]) || 0;
        const nextVal = Math.max(floorVal, curVal - delta);
        const actualReduced = Math.max(0, curVal - nextVal);
        const cols = [quotaCol];
        const vals = [nextVal];
        if (jenis === 'dapur' && efek.dapur_staf_ikut_tambah !== false && lis.max_staf_dapur !== undefined) {
          const stafFloor = Number(baseQuota.max_staf_dapur) || 0;
          cols.push('max_staf_dapur');
          vals.push(Math.max(stafFloor, (Number(lis.max_staf_dapur) || 0) - delta));
        }
        vals.push(now, lisId);
        await d1Run(env, 'UPDATE licenses SET ' + cols.map((c) => c + ' = ?').join(', ') + ', updated_at = ? WHERE id = ?', vals);
        pembalikanDetail = 'Kuota ' + jenis + ' dikurangi ' + actualReduced + ' (menjadi ' + nextVal + ')';
        patchInfo.jenis = jenis;
        patchInfo.delta_dikurangi = actualReduced;
      } else if (jenis === 'katalog') {
        const curTier = normalizeTier(lis.tier, kode);
        if (curTier !== 'RM 99' && curTier !== 'TRIAL') {
          await d1Run(env, 'UPDATE licenses SET katalog = ?, updated_at = ? WHERE id = ?', [0, now, lisId]);
          pembalikanDetail = 'Fitur Katalog dimatikan';
        } else {
          pembalikanDetail = 'Fitur Katalog bawaan tier ' + curTier + ' tidak dimatikan';
        }
        patchInfo.jenis = jenis;
      } else {
        const addonKey = 'addons_' + kode;
        const existingSet = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKey]);
        if (existingSet && existingSet.value) {
          let curObj = {};
          try { curObj = JSON.parse(String(existingSet.value)) || {}; } catch (_) {}
          curObj[jenis] = false;
          await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify(curObj), now, existingSet.id]);
        }
        pembalikanDetail = 'Fitur ' + jenis + ' dimatikan';
        patchInfo.jenis = jenis;
      }
    }
  } catch (err) {
    await d1Run(
      env,
      'UPDATE ' + table + ' SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
      [PAYMENT_STATUS.ACTIVE, new Date().toISOString(), cleanId, PAYMENT_STATUS.REJECTED]
    ).catch(() => {});
    throw err;
  }

  const mataUang = await resolveOrderCurrency(env, meta, kode);
  await savePaymentMeta(env, cleanType, cleanId, {
    ...meta,
    status: PAYMENT_STATUS.REJECTED,
    alasan_tolak: cleanAlasan,
    verifikasi_akhir_status: 'dibatalkan',
    verifikasi_akhir_oleh: oleh,
    verifikasi_akhir_pada: now,
    dibatalkan_dari_otomatis: true,
    dibalikkan_oleh: oleh,
    dibalikkan_pada: now,
    pembalikan_detail: pembalikanDetail,
    diputuskan_oleh: oleh,
    diproses_oleh: oleh,
    diproses_pada: now,
  });
  await updatePaymentProofIndexStatus(env, cleanType, cleanId, PAYMENT_STATUS.REJECTED).catch(() => {});
  await writePaymentAuditLog(env, {
    kode_warung: kode,
    aksi: 'BAYAR_BALIK_OTOMATIS',
    oleh,
    dari: PAYMENT_STATUS.ACTIVE,
    ke: PAYMENT_STATUS.REJECTED,
    nomor_pesanan: meta.nomor_pesanan || '',
    paket: meta.paket || reqRow.paket || '',
    harga_paket: Number(meta.harga_paket) || 0,
    jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
    mata_uang: mataUang,
    alasan: cleanAlasan + ' | Pembalikan: ' + pembalikanDetail,
    waktu: now,
  });
  invalidateShopLicenseCache(env, kode);
  return {
    ok: true,
    status: 200,
    data: {
      ok: true,
      type: cleanType,
      reqId: cleanId,
      kode_warung: kode,
      nomor_pesanan: meta.nomor_pesanan || '',
      status: PAYMENT_STATUS.REJECTED,
      dibatalkan_dari_otomatis: true,
      alasan_tolak: cleanAlasan,
      pembalikan_detail: pembalikanDetail,
      ...patchInfo,
    },
  };
}

function buildWajibManualTelegramText({ reqId, nomorPesanan, warungLabel, paket = '', hargaStr, nominalTerbacaTxt, tanggalResi = '', rujukan, alasan, dupRefLabel, isReminder = false }) {
  const header = isReminder
    ? 'PENGINGAT - PERLU VERIFIKASI MANUAL (lebih dari 6 jam belum diputuskan admin)'
    : 'PERLU VERIFIKASI MANUAL';
  const lines = [
    header,
    'ID Pesanan: ' + String(reqId || '-'),
    'No Pesanan: ' + String(nomorPesanan || reqId || '-'),
    'Warung: ' + String(warungLabel || '-'),
  ];
  if (paket) lines.push('Jenis/Paket: ' + String(paket));
  lines.push('Tagihan: ' + String(hargaStr || '-'));
  if (nominalTerbacaTxt) lines.push('Nominal terbaca: ' + nominalTerbacaTxt);
  if (!isReminder || tanggalResi) {
    lines.push('Tanggal Resi: ' + (String(tanggalResi || '').trim() || 'tidak terbaca'));
  }
  if (rujukan) lines.push('Rujukan: ' + rujukan);
  lines.push('Alasan: ' + String(alasan || 'wajib verifikasi manual'));
  if (dupRefLabel) lines.push('Pembanding duplikat: ' + dupRefLabel);
  return lines.join('\n');
}

async function sendWajibManualTelegramPhoto(env, { type, reqId, meta, kodeWarung, nomorPesanan, dataUrlGambar, text, inlineButtons }) {
  let photo = null;
  try {
    photo = await resolveResiPhotoBytes(env, {
      type,
      reqId,
      meta,
      kodeWarung,
      nomorPesanan,
      dataUrlGambar,
    });
  } catch (_) {
    photo = null;
  }
  if (photo && photo.ok && photo.bytes) {
    return await sendTelegramPaymentPhoto(env, photo.bytes, photo.mime, photo.filename, text, inlineButtons);
  }
  return await sendTelegramPaymentPhoto(env, null, '', '', text, inlineButtons);
}

async function evaluasiResiOtomatis(env, { type, reqId, dataUrlGambar = '', buktiHash = '', buktiVersi = '' }) {
  try {
    const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
    const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
    const cleanId = String(reqId || '').trim();
    if (!cleanId) return { ok: false, skipped: true, reason: 'reqId_kosong' };

    const reqBefore = await getD1RowById(env, table, cleanId);
    const metaBefore = await getPaymentMeta(env, cleanType, cleanId);
    if (!reqBefore || !metaBefore) return { ok: false, skipped: true, reason: 'pesanan_tidak_ditemukan' };

    const statusBeforeSql = normalizePaymentStatus(reqBefore.status);
    const statusBefore = normalizePaymentStatus(metaBefore.status || reqBefore.status);
    if (statusBeforeSql !== PAYMENT_STATUS.WAITING_VERIFICATION || statusBefore !== PAYMENT_STATUS.WAITING_VERIFICATION || metaBefore.ai_status === 'lulus_otomatis') {
      return { ok: true, skipped: true, reason: 'already_decided' };
    }
    const expectedVersi = String(buktiVersi || metaBefore.bukti_versi || '').trim();
    if (buktiVersi && metaBefore.bukti_versi && String(metaBefore.bukti_versi).trim() !== String(buktiVersi).trim()) {
      return { ok: true, skipped: true, reason: 'stale_bukti' };
    }
    if ((Number(metaBefore.upload_ai_count) || 0) > MAX_AI_UPLOAD_ATTEMPTS || metaBefore.ai_antri_status === 'manual_batas_ai') {
      return { ok: true, skipped: true, reason: 'ai_limit_reached' };
    }

    const imgUrl = dataUrlGambar
      || (metaBefore.bukti_bayar_key ? await readResiDataUrlFromR2(env, metaBefore.bukti_bayar_key) : '')
      || metaBefore.bukti_bayar
      || '';
    const resolvedHash = String(buktiHash || metaBefore.bukti_hash || metaBefore.bukti_bayar_hash || '').trim().toLowerCase() || (imgUrl ? await computeProofHash(imgUrl) : '');
    const dupHash = resolvedHash ? await findDuplicateProofHash(env, resolvedHash, cleanId) : { duplicate: false, matchReqId: '', matchNomorPesanan: '', matchKodeWarung: '' };
    const aiOut = await bacaResi(env, imgUrl);

    const reqRow = await getD1RowById(env, table, cleanId);
    let meta = await getPaymentMeta(env, cleanType, cleanId);
    if (!reqRow || !meta) return { ok: false, skipped: true, reason: 'pesanan_tidak_ditemukan' };

    const curStatusSql = normalizePaymentStatus(reqRow.status);
    const curStatus = normalizePaymentStatus(meta.status || reqRow.status);
    if (curStatusSql !== PAYMENT_STATUS.WAITING_VERIFICATION || curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION || meta.ai_status === 'lulus_otomatis') {
      return { ok: true, skipped: true, reason: 'already_decided' };
    }
    if (expectedVersi && meta.bukti_versi && String(meta.bukti_versi).trim() !== expectedVersi) {
      return { ok: true, skipped: true, reason: 'stale_bukti' };
    }

    const nowIso = new Date().toISOString();
    const kode = String(reqRow.kode_warung || meta.kode_warung || '').trim().toUpperCase();
    const namaWarung = String(meta.nama_warung || '').trim();
    const warungLabel = namaWarung ? (kode + ' / ' + namaWarung) : kode;

    const jenisAddon = cleanType === 'addon' ? String(reqRow.jenis_addon || '').trim().toLowerCase() : '';
    const negInfoEval = kode ? await getShopNegara(env, kode).catch(() => null) : null;
    const { mataUang: mataUangMeta, expectedCurrency, hargaValidasi } = getOrderExpectedAmount(meta, cleanType, jenisAddon, negInfoEval && negInfoEval.negara);
    const cbJenis = cleanType === 'addon' ? 'tambahan' : 'perpanjang';
    const inlineButtons = [[
      { text: 'Lulus', callback_data: 'bayar:lulus:' + cbJenis + ':' + cleanId },
      { text: 'Tolak', callback_data: 'bayar:tolak:' + cbJenis + ':' + cleanId },
    ]];

    const buildManualMeta = (aiResiObj, alasanStr, rujukanStr, dupObj) => ({
      ...meta,
      status: PAYMENT_STATUS.WAITING_VERIFICATION,
      bukti_hash: resolvedHash || meta.bukti_hash || '',
      ai_resi: aiResiObj,
      ai_status: 'perlu_keputusan_admin',
      ai_alasan: alasanStr,
      ai_dibaca_pada: nowIso,
      ai_antri_status: 'selesai',
      nomor_rujukan: rujukanStr,
      wajib_manual: true,
      wajib_manual_alasan: alasanStr,
      wajib_manual_sejak: nowIso,
      wajib_manual_duplikat_id: (dupObj && dupObj.duplicate) ? dupObj.matchReqId : '',
      wajib_manual_duplikat_nomor: (dupObj && dupObj.duplicate) ? (dupObj.matchNomorPesanan || '') : '',
      wajib_manual_duplikat_kode: (dupObj && dupObj.duplicate) ? (dupObj.matchKodeWarung || '') : '',
      pengingat_manual_dikirim_pada: '',
      pengingat_manual_sent: false,
    });

    if (!aiOut || !aiOut.ok || !aiOut.hasil) {
      const rawAiReason = String((aiOut && aiOut.alasan) || 'tidak_diketahui').slice(0, 120);
      const aiFailMsg = rawAiReason === 'timeout'
        ? ('AI timeout ' + Math.round(BACA_RESI_TIMEOUT_MS / 1000) + ' detik')
        : ('resi tidak terbaca (AI gagal/timeout — AI gagal membaca resi: ' + rawAiReason + ')');
      const failReasons = [aiFailMsg];
      if (dupHash.duplicate) {
        failReasons.push('bukti duplikat: file sama dengan pesanan ' + formatDupOrderRef(dupHash));
      }
      const alasanGagal = failReasons.join('; ');
      const aiResiEmpty = {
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
      const savedFallback = await saveAiFallbackMetaIfPending(env, cleanType, cleanId, buildManualMeta(aiResiEmpty, alasanGagal, '', dupHash));
      if (!savedFallback) {
        return { ok: true, skipped: true, reason: 'already_decided' };
      }
      await writePaymentAuditLog(env, {
        kode_warung: kode,
        aksi: 'BAYAR_AI_GAGAL',
        oleh: 'AI_OTOMATIS',
        dari: PAYMENT_STATUS.WAITING_VERIFICATION,
        ke: 'Wajib Manual',
        nomor_pesanan: meta.nomor_pesanan || cleanId,
        paket: meta.paket || reqRow.paket || cleanType,
        harga_paket: Number(meta.harga_paket) || 0,
        jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
        mata_uang: mataUangMeta,
        alasan: alasanGagal,
        waktu: nowIso,
      }).catch(() => {});
      const tgText = buildWajibManualTelegramText({
        reqId: cleanId,
        nomorPesanan: meta.nomor_pesanan || cleanId,
        warungLabel,
        paket: meta.paket || reqRow.paket || cleanType,
        hargaStr: formatNominalSingkat(expectedCurrency, hargaValidasi),
        nominalTerbacaTxt: 'tidak terbaca',
        tanggalResi: 'tidak terbaca',
        rujukan: '-',
        alasan: alasanGagal,
        dupRefLabel: dupHash.duplicate ? formatDupOrderRef(dupHash) : '',
      });
      const tgRes = await sendWajibManualTelegramPhoto(env, {
        type: cleanType,
        reqId: cleanId,
        meta,
        kodeWarung: kode,
        nomorPesanan: meta.nomor_pesanan || cleanId,
        dataUrlGambar,
        text: tgText,
        inlineButtons,
      });
      return {
        ok: true,
        keputusan: 'perlu_keputusan_admin',
        wajib_manual: true,
        alasan: alasanGagal,
        wajib_manual_duplikat_id: dupHash.duplicate ? dupHash.matchReqId : '',
        telegramSent: Boolean(tgRes && tgRes.sent),
      };
    }

    const h = aiOut.hasil;
    const normalizedRujukan = normalizeNomorRujukan(h.nomor_rujukan);
    const aiResiRecord = {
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

    // Simpan nomor_rujukan (dan hash bila belum ada) segera setelah AI selesai,
    // sebelum cek duplikat maupun keputusan lulus/manual, agar pesanan paralel bisa melihatnya.
    const metaWithAiRef = {
      ...meta,
      status: PAYMENT_STATUS.WAITING_VERIFICATION,
      bukti_hash: resolvedHash || meta.bukti_hash || '',
      nomor_rujukan: normalizedRujukan,
      ai_resi: aiResiRecord,
      ai_dibaca_pada: nowIso,
    };
    const savedAiRef = await saveAiFallbackMetaIfPending(env, cleanType, cleanId, metaWithAiRef);
    if (!savedAiRef) {
      return { ok: true, skipped: true, reason: 'already_decided' };
    }
    meta = metaWithAiRef;
    // Sinkronkan hash + nomor_rujukan_normalisasi (O->0, I->1) ke tabel indeks ringan
    // segera setelah AI selesai agar cek duplikat paralel & recheck langsung melihatnya.
    await upsertPaymentProofIndex(env, {
      type: cleanType,
      reqId: cleanId,
      kode_warung: kode,
      nomor_pesanan: meta.nomor_pesanan || '',
      bukti_hash: resolvedHash || meta.bukti_hash || '',
      nomor_rujukan: normalizedRujukan,
      nominal: typeof h.nominal === 'number' ? h.nominal : (Number(meta.jumlah_dibayar) || null),
      tanggal_resi: h.tanggal || meta.tanggal_bayar || '',
      status: PAYMENT_STATUS.WAITING_VERIFICATION,
    }).catch(() => {});

    const reasons = [];
    let dupMatched = null;
    if (dupHash.duplicate) {
      dupMatched = dupHash;
      reasons.push('bukti duplikat: file sama dengan pesanan ' + formatDupOrderRef(dupHash));
    }
    if (h.nominal === null) {
      reasons.push('resi tidak terbaca: nominal tidak terbaca');
    } else if (!hargaValidasi || h.nominal !== hargaValidasi) {
      reasons.push('nominal tidak cocok: dibayar ' + formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal) + ', tagihan ' + formatNominalSingkat(expectedCurrency, hargaValidasi));
    }
    if (h.mata_uang !== expectedCurrency) {
      reasons.push('mata uang tidak cocok: terbaca ' + (h.mata_uang || '-') + ', tagihan ' + expectedCurrency);
    }
    if (!isPenerimaCocok(h.penerima, mataUangMeta)) {
      reasons.push('terdeteksi tidak wajar: penerima tidak cocok: ' + (h.penerima || '-'));
    }
    if (h.status_transaksi !== 'berjaya') {
      reasons.push('terdeteksi tidak wajar: status transaksi bukan berjaya: ' + (h.status_transaksi || '-'));
    }
    const shopTz = kode ? await getShopTimezone(env, kode) : DEFAULT_SHOP_TIMEZONE;
    const todayShop = formatYmdInTz(new Date(), shopTz);
    const tanggalDiff = isValidCalendarYmd(h.tanggal) ? computeDaysDiffYmd(h.tanggal, todayShop) : null;
    if (tanggalDiff === null || tanggalDiff < -RESI_MAX_AGE_DAYS || tanggalDiff > RESI_MAX_FUTURE_DAYS) {
      reasons.push('tanggal resi lama (tanggal resi tidak segar: ' + (h.tanggal || '-') + ')');
    }
    if (h.yakin !== true) {
      reasons.push('terdeteksi tidak wajar: AI tidak yakin');
    }
    if (!normalizedRujukan) {
      reasons.push('resi tidak terbaca: nomor rujukan tidak terbaca');
    } else {
      const dupRef = await findDuplicateNomorRujukan(env, normalizedRujukan, cleanId);
      if (dupRef.duplicate) {
        if (!dupMatched) dupMatched = dupRef;
        reasons.push('bukti duplikat: rujukan sudah pernah dipakai (pesanan ' + formatDupOrderRef(dupRef) + ')');
      }
    }

    if (reasons.length === 0) {
      // Cek ulang duplikat hash dan nomor_rujukan tepat sebelum auto-approve
      // untuk menutup race condition dua pesanan paralel.
      const recheckReasons = [];
      let recheckDup = null;
      if (resolvedHash) {
        const dupHashFinal = await findDuplicateProofHash(env, resolvedHash, cleanId);
        if (dupHashFinal.duplicate) {
          recheckDup = dupHashFinal;
          recheckReasons.push('bukti duplikat: file sama dengan pesanan ' + formatDupOrderRef(dupHashFinal));
        }
      }
      if (normalizedRujukan) {
        const dupRefFinal = await findDuplicateNomorRujukan(env, normalizedRujukan, cleanId);
        if (dupRefFinal.duplicate) {
          if (!recheckDup) recheckDup = dupRefFinal;
          recheckReasons.push('bukti duplikat: rujukan sudah pernah dipakai (pesanan ' + formatDupOrderRef(dupRefFinal) + ')');
        }
      }
      if (recheckReasons.length > 0) {
        const recheckAlasan = recheckReasons.join('; ');
        const savedRecheck = await saveAiFallbackMetaIfPending(
          env,
          cleanType,
          cleanId,
          buildManualMeta(aiResiRecord, recheckAlasan, normalizedRujukan, recheckDup)
        );
        if (!savedRecheck) {
          return { ok: true, skipped: true, reason: 'already_decided' };
        }
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_WAJIB_MANUAL',
          oleh: 'AI_OTOMATIS',
          dari: PAYMENT_STATUS.WAITING_VERIFICATION,
          ke: 'Wajib Manual',
          nomor_pesanan: meta.nomor_pesanan || cleanId,
          paket: meta.paket || reqRow.paket || cleanType,
          harga_paket: Number(meta.harga_paket) || 0,
          jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
          mata_uang: mataUangMeta,
          alasan: recheckAlasan,
          waktu: nowIso,
        }).catch(() => {});
        const nominalTerbacaTxt = h.nominal !== null
          ? formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal)
          : 'tidak terbaca';
        const tgText = buildWajibManualTelegramText({
          reqId: cleanId,
          nomorPesanan: meta.nomor_pesanan || cleanId,
          warungLabel,
          paket: meta.paket || reqRow.paket || cleanType,
          hargaStr: formatNominalSingkat(expectedCurrency, hargaValidasi),
          nominalTerbacaTxt,
          tanggalResi: h.tanggal || 'tidak terbaca',
          rujukan: normalizedRujukan || '-',
          alasan: recheckAlasan,
          dupRefLabel: recheckDup ? formatDupOrderRef(recheckDup) : '',
        });
        const tgRes = await sendWajibManualTelegramPhoto(env, {
          type: cleanType,
          reqId: cleanId,
          meta,
          kodeWarung: kode,
          nomorPesanan: meta.nomor_pesanan || cleanId,
          dataUrlGambar,
          text: tgText,
          inlineButtons,
        });
        return {
          ok: true,
          keputusan: 'perlu_keputusan_admin',
          wajib_manual: true,
          alasan: recheckAlasan,
          wajib_manual_duplikat_id: recheckDup ? recheckDup.matchReqId : '',
          telegramSent: Boolean(tgRes && tgRes.sent),
        };
      }

      const aiAlasan = 'nominal cocok, mata uang cocok, penerima cocok, status berjaya, tanggal segar, AI yakin, rujukan baru';
      const metaPatch = {
        bukti_hash: resolvedHash || meta.bukti_hash || '',
        ai_resi: aiResiRecord,
        ai_status: 'lulus_otomatis',
        ai_alasan: aiAlasan,
        ai_dibaca_pada: nowIso,
        ai_antri_status: 'selesai',
        nomor_rujukan: normalizedRujukan,
        wajib_manual: false,
        wajib_manual_alasan: '',
        wajib_manual_sejak: '',
        wajib_manual_duplikat_id: '',
        wajib_manual_duplikat_nomor: '',
        wajib_manual_duplikat_kode: '',
        pengingat_manual_dikirim_pada: '',
        pengingat_manual_sent: false,
      };
      const approveRes = cleanType === 'addon'
        ? await approveAddonOrder(env, { rowId: cleanId, oleh: 'AI_OTOMATIS', metaPatch })
        : await approvePerpanjangOrder(env, { reqId: cleanId, kode, oleh: 'AI_OTOMATIS', metaPatch });

      if (approveRes && approveRes.ok) {
        const tgVerifyButtons = [[
          { text: 'Sudah Dicek Mutasi', callback_data: 'bayar:verif:' + cbJenis + ':' + cleanId },
          { text: 'Matikan (Palsu)', callback_data: 'bayar:balik:' + cbJenis + ':' + cleanId },
        ]];
        const tgText =
          'Lulus otomatis (BELUM VERIFIKASI AKHIR ADMIN)\n' +
          'No Pesanan: ' + (meta.nomor_pesanan || cleanId) + '\n' +
          'Warung: ' + warungLabel + '\n' +
          'Jenis/Paket: ' + (meta.paket || reqRow.paket || cleanType) + '\n' +
          'Nominal: ' + formatNominalSingkat(expectedCurrency, h.nominal) + '\n' +
          'Rujukan: ' + normalizedRujukan + '\n' +
          'Bukti: cek foto bukti di Panel Admin (bagian Belum Verifikasi Akhir). Silakan cocokkan mutasi lalu tekan Sudah Dicek Mutasi atau Matikan (Palsu).';
        const tgRes = await sendTelegramPaymentNotification(env, tgText, tgVerifyButtons);
        return { ok: true, keputusan: 'lulus_otomatis', wajib_manual: false, verifikasi_akhir_status: 'belum', alasan: aiAlasan, telegramSent: Boolean(tgRes && tgRes.sent) };
      }

      if (approveRes && approveRes.alreadyDecided) {
        return { ok: true, skipped: true, reason: 'already_decided' };
      }

      const fallbackAlasan = String((approveRes && approveRes.error) || 'validasi aktivasi gagal').slice(0, 200);
      const savedFallback = await saveAiFallbackMetaIfPending(env, cleanType, cleanId, buildManualMeta(aiResiRecord, fallbackAlasan, normalizedRujukan, null));
      if (!savedFallback) {
        return { ok: true, skipped: true, reason: 'already_decided' };
      }
      await writePaymentAuditLog(env, {
        kode_warung: kode,
        aksi: 'BAYAR_WAJIB_MANUAL',
        oleh: 'AI_OTOMATIS',
        dari: PAYMENT_STATUS.WAITING_VERIFICATION,
        ke: 'Wajib Manual',
        nomor_pesanan: meta.nomor_pesanan || cleanId,
        paket: meta.paket || reqRow.paket || cleanType,
        harga_paket: Number(meta.harga_paket) || 0,
        jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
        mata_uang: mataUangMeta,
        alasan: 'aktivasi gagal: ' + fallbackAlasan,
        waktu: nowIso,
      }).catch(() => {});
      const tgText = buildWajibManualTelegramText({
        reqId: cleanId,
        nomorPesanan: meta.nomor_pesanan || cleanId,
        warungLabel,
        paket: meta.paket || reqRow.paket || cleanType,
        hargaStr: formatNominalSingkat(expectedCurrency, hargaValidasi),
        nominalTerbacaTxt: formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal),
        tanggalResi: h.tanggal || 'tidak terbaca',
        rujukan: normalizedRujukan || '-',
        alasan: fallbackAlasan,
        dupRefLabel: '',
      });
      const tgRes = await sendWajibManualTelegramPhoto(env, {
        type: cleanType,
        reqId: cleanId,
        meta,
        kodeWarung: kode,
        nomorPesanan: meta.nomor_pesanan || cleanId,
        dataUrlGambar,
        text: tgText,
        inlineButtons,
      });
      return { ok: true, keputusan: 'perlu_keputusan_admin', wajib_manual: true, alasan: fallbackAlasan, telegramSent: Boolean(tgRes && tgRes.sent) };
    }

    const aiAlasan = reasons.join('; ');
    const savedFallback = await saveAiFallbackMetaIfPending(env, cleanType, cleanId, buildManualMeta(aiResiRecord, aiAlasan, normalizedRujukan, dupMatched));
    if (!savedFallback) {
      return { ok: true, skipped: true, reason: 'already_decided' };
    }
    await writePaymentAuditLog(env, {
      kode_warung: kode,
      aksi: 'BAYAR_WAJIB_MANUAL',
      oleh: 'AI_OTOMATIS',
      dari: PAYMENT_STATUS.WAITING_VERIFICATION,
      ke: 'Wajib Manual',
      nomor_pesanan: meta.nomor_pesanan || cleanId,
      paket: meta.paket || reqRow.paket || cleanType,
      harga_paket: Number(meta.harga_paket) || 0,
      jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
      mata_uang: mataUangMeta,
      alasan: aiAlasan,
      waktu: nowIso,
    }).catch(() => {});
    const nominalTerbacaTxt = h.nominal !== null
      ? formatNominalSingkat(h.mata_uang || expectedCurrency, h.nominal)
      : 'tidak terbaca';
    const tgText = buildWajibManualTelegramText({
      reqId: cleanId,
      nomorPesanan: meta.nomor_pesanan || cleanId,
      warungLabel,
      paket: meta.paket || reqRow.paket || cleanType,
      hargaStr: formatNominalSingkat(expectedCurrency, hargaValidasi),
      nominalTerbacaTxt,
      tanggalResi: h.tanggal || 'tidak terbaca',
      rujukan: normalizedRujukan || '-',
      alasan: aiAlasan,
      dupRefLabel: dupMatched ? formatDupOrderRef(dupMatched) : '',
    });
    const tgRes = await sendWajibManualTelegramPhoto(env, {
      type: cleanType,
      reqId: cleanId,
      meta,
      kodeWarung: kode,
      nomorPesanan: meta.nomor_pesanan || cleanId,
      dataUrlGambar,
      text: tgText,
      inlineButtons,
    });
    return {
      ok: true,
      keputusan: 'perlu_keputusan_admin',
      wajib_manual: true,
      alasan: aiAlasan,
      wajib_manual_duplikat_id: dupMatched ? dupMatched.matchReqId : '',
      telegramSent: Boolean(tgRes && tgRes.sent),
    };
  } catch (err) {
    return { ok: false, alasan: sanitizeErrorMessage(err?.message || 'evaluasi_gagal', getRedactSecretsFromEnv(env)) };
  }
}

async function nextAiQueueSeq(env) {
  const nowMs = Date.now();
  const baseSeq = nowMs * 1000;
  if (!env || !env.DB) return baseSeq;
  try {
    const row = await d1First(env, 'settings', 'SELECT id, value FROM settings WHERE "key" = ? LIMIT 1', [AI_QUEUE_SEQ_KEY]);
    const nowIso = new Date(nowMs).toISOString();
    let prev = 0;
    if (row && row.value) {
      try {
        const p = JSON.parse(String(row.value));
        prev = Number(p && p.seq) || 0;
      } catch (_) {
        prev = Number(row.value) || 0;
      }
      const next = Math.max(prev + 1, baseSeq);
      await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ seq: next }), nowIso, row.id]);
      return next;
    }
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), AI_QUEUE_SEQ_KEY, JSON.stringify({ seq: baseSeq }), nowIso, nowIso]);
    return baseSeq;
  } catch (_) {
    return baseSeq;
  }
}

async function getAiQueueLoad(env, nowMs = Date.now()) {
  if (!env || !env.DB) return { active: _inIsolateActiveAi, queued: 0 };
  const rows = await d1All(
    env,
    'settings',
    'SELECT json_extract(value, \'$.ai_antri_status\') AS st, json_extract(value, \'$.ai_antri_started_at\') AS started_at FROM settings WHERE ("key" LIKE ? OR "key" LIKE ?) AND json_extract(value, \'$.ai_antri_status\') IN (\'menunggu_giliran\', \'diproses\')',
    ['pay_meta_perpanjang_%', 'pay_meta_addon_%']
  ).catch(() => []);
  let dbActive = 0;
  let queued = 0;
  for (const r of (rows || [])) {
    if (r.st === 'menunggu_giliran') {
      queued++;
    } else if (r.st === 'diproses') {
      const sMs = Date.parse(String(r.started_at || ''));
      if (Number.isFinite(sMs) && (nowMs - sMs) < AI_QUEUE_STALE_ACTIVE_MS) dbActive++;
    }
  }
  return { active: Math.max(dbActive, _inIsolateActiveAi), queued };
}

async function claimAiQueueItem(env, metaKey, buktiVersi, nowIso) {
  const res = await d1Run(
    env,
    'UPDATE settings SET value = json_set(value, \'$.ai_antri_status\', \'diproses\', \'$.ai_antri_started_at\', ?), updated_at = ? WHERE "key" = ? AND json_extract(value, \'$.ai_antri_status\') = \'menunggu_giliran\' AND json_extract(value, \'$.bukti_versi\') = ?',
    [nowIso, nowIso, metaKey, String(buktiVersi || '')]
  );
  return (Number(res && res.meta && res.meta.changes) || 0) > 0;
}

async function finishAiQueueItem(env, metaKey, buktiVersi, statusStr = 'selesai', nowIso = new Date().toISOString()) {
  await d1Run(
    env,
    'UPDATE settings SET value = json_set(value, \'$.ai_antri_status\', ?), updated_at = ? WHERE "key" = ? AND json_extract(value, \'$.ai_antri_status\') = \'diproses\' AND json_extract(value, \'$.bukti_versi\') = ?',
    [statusStr, nowIso, metaKey, String(buktiVersi || '')]
  ).catch(() => {});
}

async function escalateQueuedItemToManual(env, item, alasanStr, antriStatus, nowIso) {
  const table = item.type === 'addon' ? 'addon_requests' : 'perpanjang_requests';
  const metaKey = item.key;
  const res = await d1Run(
    env,
    'UPDATE settings SET value = json_set(value, \'$.ai_antri_status\', ?, \'$.ai_status\', \'perlu_keputusan_admin\', \'$.ai_alasan\', ?, \'$.wajib_manual\', json(\'true\'), \'$.wajib_manual_alasan\', ?, \'$.wajib_manual_sejak\', ?, \'$.pengingat_manual_dikirim_pada\', \'\', \'$.pengingat_manual_sent\', json(\'false\')), updated_at = ? WHERE "key" = ? AND json_extract(value, \'$.ai_antri_status\') = \'menunggu_giliran\' AND json_extract(value, \'$.bukti_versi\') = ? AND EXISTS (SELECT 1 FROM ' + table + ' WHERE id = ? AND status = ?)',
    [antriStatus, alasanStr, alasanStr, nowIso, nowIso, metaKey, String(item.buktiVersi || ''), item.reqId, PAYMENT_STATUS.WAITING_VERIFICATION]
  );
  if ((Number(res && res.meta && res.meta.changes) || 0) === 0) return false;
  await writePaymentAuditLog(env, {
    kode_warung: item.kodeWarung || 'UNKNOWN',
    aksi: 'BAYAR_WAJIB_MANUAL',
    oleh: 'AI_OTOMATIS',
    dari: PAYMENT_STATUS.WAITING_VERIFICATION,
    ke: 'Wajib Manual',
    nomor_pesanan: item.meta.nomor_pesanan || item.reqId,
    paket: item.meta.paket || item.type,
    harga_paket: Number(item.meta.harga_paket) || 0,
    jumlah_dibayar: Number(item.meta.jumlah_dibayar) || 0,
    mata_uang: item.meta.mata_uang || '',
    alasan: alasanStr,
    waktu: nowIso,
  }).catch(() => {});
  return true;
}

async function processAiEvaluationQueue(env, {
  maxBatch = AI_QUEUE_BATCH_SIZE,
  maxWaves = 5,
  maxWaitMs = AI_QUEUE_MAX_WAIT_MS,
  nowMsFn = () => Date.now(),
  evalFn = null,
  memoryImages = null,
} = {}) {
  if (!env || !env.DB) return { ok: false, processed: 0, escalated: 0, waves: 0, remaining: 0 };
  const safeBatch = Math.max(1, Math.min(AI_QUEUE_BATCH_SIZE, Number(maxBatch) || AI_QUEUE_BATCH_SIZE));
  const safeWaves = Math.max(1, Math.min(20, Number(maxWaves) || 5));
  const runEval = typeof evalFn === 'function' ? evalFn : evaluasiResiOtomatis;

  let processed = 0;
  let escalated = 0;
  let waves = 0;
  let remaining = 0;

  for (let w = 0; w < safeWaves; w++) {
    const nowMs = nowMsFn();
    const nowIso = new Date(nowMs).toISOString();
    const rawRows = await d1All(
      env,
      'settings',
      'SELECT "key", json_remove(value, \'$.bukti_bayar\', \'$.bukti_riwayat\') AS value FROM settings WHERE ("key" LIKE ? OR "key" LIKE ?) AND json_extract(value, \'$.ai_antri_status\') = \'menunggu_giliran\'',
      ['pay_meta_perpanjang_%', 'pay_meta_addon_%']
    ).catch(() => []);

    if (!rawRows || !rawRows.length) {
      remaining = 0;
      break;
    }

    const items = [];
    for (const r of rawRows) {
      const k = String(r.key || '');
      const isAddon = k.startsWith('pay_meta_addon_');
      const isPerp = k.startsWith('pay_meta_perpanjang_');
      if (!isAddon && !isPerp) continue;
      let meta = null;
      try { meta = JSON.parse(String(r.value || '{}')); } catch (_) {}
      if (!meta || typeof meta !== 'object') continue;
      const reqId = isAddon ? k.slice('pay_meta_addon_'.length) : k.slice('pay_meta_perpanjang_'.length);
      items.push({
        key: k,
        type: isAddon ? 'addon' : 'perpanjang',
        reqId,
        kodeWarung: String(meta.kode_warung || '').trim().toUpperCase(),
        buktiVersi: String(meta.bukti_versi || '').trim(),
        buktiHash: String(meta.bukti_hash || meta.bukti_bayar_hash || '').trim().toLowerCase(),
        antriUrutan: Number(meta.ai_antri_urutan) || Number.MAX_SAFE_INTEGER,
        antriAt: String(meta.ai_antri_at || meta.dikirim_bukti_pada || ''),
        uploadAiCount: Number(meta.upload_ai_count) || 0,
        meta,
      });
    }

    items.sort((a, b) => {
      if (a.antriUrutan !== b.antriUrutan) return a.antriUrutan - b.antriUrutan;
      const cmpAt = a.antriAt.localeCompare(b.antriAt);
      if (cmpAt !== 0) return cmpAt;
      return a.key.localeCompare(b.key);
    });

    const eligible = [];
    for (const item of items) {
      if (item.uploadAiCount > MAX_AI_UPLOAD_ATTEMPTS) {
        const didEsc = await escalateQueuedItemToManual(env, item, AI_LIMIT_REACHED_REASON, 'manual_batas_ai', nowIso);
        if (didEsc) escalated++;
        continue;
      }
      const enqMs = Date.parse(item.antriAt);
      if (Number.isFinite(enqMs) && (nowMs - enqMs) > maxWaitMs) {
        const didEsc = await escalateQueuedItemToManual(env, item, AI_QUEUE_TIMEOUT_REASON, 'manual_antri_timeout', nowIso);
        if (didEsc) escalated++;
        continue;
      }
      eligible.push(item);
    }

    if (!eligible.length) {
      remaining = 0;
      break;
    }

    const load = await getAiQueueLoad(env, nowMs);
    const available = Math.max(0, safeBatch - load.active);
    if (available <= 0) {
      remaining = eligible.length;
      break;
    }

    const batch = eligible.slice(0, available);
    const claimed = [];
    for (const item of batch) {
      const ok = await claimAiQueueItem(env, item.key, item.buktiVersi, nowIso);
      if (ok) claimed.push(item);
    }

    if (!claimed.length) {
      remaining = eligible.length;
      break;
    }

    waves++;
    _inIsolateActiveAi += claimed.length;
    try {
      await Promise.allSettled(claimed.map(async (item) => {
        const memKey = item.type + ':' + item.reqId + ':' + item.buktiVersi;
        const memImg = (memoryImages && typeof memoryImages.get === 'function') ? (memoryImages.get(memKey) || '') : '';
        try {
          await runEval(env, {
            type: item.type,
            reqId: item.reqId,
            dataUrlGambar: memImg,
            buktiHash: item.buktiHash,
            buktiVersi: item.buktiVersi,
          });
          processed++;
        } finally {
          if (memoryImages && typeof memoryImages.delete === 'function') memoryImages.delete(memKey);
          await finishAiQueueItem(env, item.key, item.buktiVersi, 'selesai', new Date().toISOString());
        }
      }));
    } finally {
      _inIsolateActiveAi = Math.max(0, _inIsolateActiveAi - claimed.length);
    }

    remaining = Math.max(0, eligible.length - claimed.length);
    if (remaining === 0) break;
  }

  return { ok: true, processed, escalated, waves, remaining };
}

async function checkAndSendWajibManualReminders(env, { nowMs = Date.now(), thresholdMs = WAJIB_MANUAL_REMINDER_MS } = {}) {
  if (!env || !env.DB) return { ok: false, checked: 0, sent: 0, skipped: 0 };
  const nowIso = new Date(nowMs).toISOString();
  let checked = 0;
  let sent = 0;
  let skipped = 0;

  for (const cleanType of ['perpanjang', 'addon']) {
    const table = cleanType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
    const cbJenis = cleanType === 'addon' ? 'tambahan' : 'perpanjang';
    const rows = await d1All(env, table, 'SELECT * FROM ' + table + ' WHERE status = ?', [PAYMENT_STATUS.WAITING_VERIFICATION]);
    for (const reqRow of (rows || [])) {
      const reqId = String(reqRow.id || reqRow.$id || '').trim();
      if (!reqId) continue;
      checked += 1;
      const meta = await getPaymentMetaLight(env, cleanType, reqId);
      if (!meta || !meta.wajib_manual) { skipped += 1; continue; }
      if (meta.pengingat_manual_dikirim_pada || meta.pengingat_manual_sent === true) { skipped += 1; continue; }
      const stMeta = normalizePaymentStatus(meta.status || reqRow.status);
      if (stMeta !== PAYMENT_STATUS.WAITING_VERIFICATION) { skipped += 1; continue; }
      const sinceIso = meta.wajib_manual_sejak || meta.ai_dibaca_pada || meta.dikirim_bukti_pada || reqRow.updated_at || reqRow.created_at || '';
      const sinceMs = Date.parse(sinceIso);
      if (!Number.isFinite(sinceMs) || (nowMs - sinceMs) < thresholdMs) { skipped += 1; continue; }

      const claimed = await patchReminderFlagsIfPending(env, cleanType, reqId, nowIso, true);
      if (!claimed) { skipped += 1; continue; }

      const kode = String(reqRow.kode_warung || meta.kode_warung || '').trim().toUpperCase();
      const namaWarung = String(meta.nama_warung || '').trim();
      const warungLabel = namaWarung ? (kode + ' / ' + namaWarung) : kode;
      const jenisAddon = cleanType === 'addon' ? String(reqRow.jenis_addon || '').trim().toLowerCase() : '';
      const negInfoRem = kode ? await getShopNegara(env, kode).catch(() => null) : null;
      const { expectedCurrency, hargaValidasi } = getOrderExpectedAmount(meta, cleanType, jenisAddon, negInfoRem && negInfoRem.negara);
      const dupRefLabel = meta.wajib_manual_duplikat_id
        ? formatDupOrderRef({
            duplicate: true,
            matchReqId: meta.wajib_manual_duplikat_id,
            matchNomorPesanan: meta.wajib_manual_duplikat_nomor || '',
            matchKodeWarung: meta.wajib_manual_duplikat_kode || '',
          })
        : '';
      const tgText = buildWajibManualTelegramText({
        reqId,
        nomorPesanan: meta.nomor_pesanan || reqId,
        warungLabel,
        paket: meta.paket || reqRow.paket || cleanType,
        hargaStr: formatNominalSingkat(expectedCurrency, hargaValidasi),
        nominalTerbacaTxt: '',
        rujukan: meta.nomor_rujukan || '-',
        alasan: meta.wajib_manual_alasan || meta.ai_alasan || 'wajib verifikasi manual',
        dupRefLabel,
        isReminder: true,
      });
      const inlineButtons = [[
        { text: 'Lulus', callback_data: 'bayar:lulus:' + cbJenis + ':' + reqId },
        { text: 'Tolak', callback_data: 'bayar:tolak:' + cbJenis + ':' + reqId },
      ]];
      const tgRes = await sendTelegramPaymentNotification(env, tgText, inlineButtons);
      if (tgRes && tgRes.sent) {
        sent += 1;
      } else {
        // Kembalikan flag agar pengingat tidak hilang bila pengiriman Telegram gagal sementara
        const latestMeta = await getPaymentMetaLight(env, cleanType, reqId);
        if (latestMeta && latestMeta.pengingat_manual_dikirim_pada === nowIso) {
          await patchReminderFlagsIfPending(env, cleanType, reqId, '', false).catch(() => {});
        }
        skipped += 1;
      }
    }
  }
  return { ok: true, checked, sent, skipped };
}

async function maybeCheckWajibManualReminders(env, {
  nowMs = Date.now(),
  thresholdMs = WAJIB_MANUAL_REMINDER_MS,
  throttleMs = WAJIB_MANUAL_REMINDER_THROTTLE_MS,
  force = false,
} = {}) {
  if (!env || !env.DB) return { ok: false, throttled: false, checked: 0, sent: 0, skipped: 0 };
  const safeNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const safeThrottleMs = Number.isFinite(Number(throttleMs)) && Number(throttleMs) >= 0
    ? Number(throttleMs)
    : WAJIB_MANUAL_REMINDER_THROTTLE_MS;
  const nowIso = new Date(safeNowMs).toISOString();

  if (!force && safeThrottleMs > 0) {
    const existing = await d1First(
      env,
      'settings',
      'SELECT * FROM settings WHERE "key" = ? LIMIT 1',
      [WAJIB_MANUAL_REMINDER_CHECK_KEY]
    );
    if (existing) {
      const prevRaw = String(existing.value || '');
      const prevMs = Date.parse(prevRaw);
      if (Number.isFinite(prevMs) && (safeNowMs - prevMs) >= 0 && (safeNowMs - prevMs) < safeThrottleMs) {
        return { ok: true, throttled: true, checked: 0, sent: 0, skipped: 0 };
      }
      const upd = await d1Run(
        env,
        'UPDATE settings SET value = ?, updated_at = ? WHERE id = ? AND value = ?',
        [nowIso, nowIso, existing.id, prevRaw]
      );
      if ((Number(upd && upd.meta && upd.meta.changes) || 0) === 0) {
        return { ok: true, throttled: true, checked: 0, sent: 0, skipped: 0 };
      }
    } else {
      try {
        await d1Run(
          env,
          'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          ['set_' + WAJIB_MANUAL_REMINDER_CHECK_KEY, WAJIB_MANUAL_REMINDER_CHECK_KEY, nowIso, nowIso, nowIso]
        );
      } catch (_) {
        return { ok: true, throttled: true, checked: 0, sent: 0, skipped: 0 };
      }
    }
  }

  const res = await checkAndSendWajibManualReminders(env, { nowMs: safeNowMs, thresholdMs });
  return { ...res, throttled: false };
}

async function expireOverdueAddons(env, { now = null } = {}) {
  if (!env || !env.DB) return { ok: true, checked: 0, expired: 0, shops: [] };
  const nowDate = (now instanceof Date)
    ? now
    : (now !== null && now !== undefined ? new Date(now) : new Date());
  const safeNowDate = Number.isFinite(nowDate.getTime()) ? nowDate : new Date();
  const utcPlusOneYmd = addDaysYmd(formatYmdInTz(safeNowDate, 'UTC'), 1);

  const [expReqRows, licWithExpRows] = await Promise.all([
    d1All(
      env,
      'addon_requests',
      "SELECT id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, sampai_tanggal FROM addon_requests WHERE status = ? AND sampai_tanggal != '' AND sampai_tanggal <= ?",
      [PAYMENT_STATUS.ACTIVE, utcPlusOneYmd]
    ),
    d1All(
      env,
      'licenses',
      "SELECT * FROM licenses WHERE addon_expires_json IS NOT NULL AND TRIM(addon_expires_json) NOT IN ('', '{}')"
    ),
  ]);

  const candidateKodes = new Set();
  const licByKode = new Map();
  for (const l of licWithExpRows) {
    const k = String(l.kode_warung || '').trim().toUpperCase();
    if (!k) continue;
    candidateKodes.add(k);
    licByKode.set(k, l);
  }
  const reqMinExpByKode = new Map();
  for (const r of expReqRows) {
    const k = String(r.kode_warung || '').trim().toUpperCase();
    const j = String(r.jenis_addon || '').trim().toLowerCase();
    const s = String(r.sampai_tanggal || '').trim();
    if (!k || !j || !/^\d{4}-\d{2}-\d{2}$/.test(s)) continue;
    candidateKodes.add(k);
    if (!reqMinExpByKode.has(k)) reqMinExpByKode.set(k, new Map());
    const jMap = reqMinExpByKode.get(k);
    if (!jMap.has(j) || s < jMap.get(j)) jMap.set(j, s);
  }

  let checked = 0;
  let expired = 0;
  const affectedShops = [];
  const nowIso = safeNowDate.toISOString();

  for (const kode of candidateKodes) {
    checked++;
    const lis = licByKode.get(kode) || await findLicenseByKode(env, kode);
    if (!lis) continue;
    const tz = await getShopTimezone(env, kode);
    const todayStr = formatYmdInTz(safeNowDate, tz);
    const prevExpStr = String(lis.addon_expires_json || '').trim();
    const curExpMap = parseAddonExpiresMap(prevExpStr);
    const nextExpMap = { ...curExpMap };

    const expiredJenis = new Set();
    for (const [j, exp] of Object.entries(curExpMap)) {
      if (exp < todayStr) expiredJenis.add(j);
    }
    const reqMap = reqMinExpByKode.get(kode);
    if (reqMap) {
      for (const [j, minExp] of reqMap.entries()) {
        if (minExp < todayStr && Object.prototype.hasOwnProperty.call(curExpMap, j)) {
          expiredJenis.add(j);
        }
      }
    }
    if (expiredJenis.size === 0) continue;

    const curTier = normalizeTier(lis.tier, kode);
    const baseQuota = getQuotaForTier(curTier, kode);
    const patchLisensi = {};
    const expiredLabels = [];
    let settingsChanged = false;

    for (const jenis of expiredJenis) {
      const activeRows = await d1All(
        env,
        'addon_requests',
        'SELECT jenis_addon, jumlah_lama, jumlah_baru, sampai_tanggal FROM addon_requests WHERE kode_warung = ? AND jenis_addon = ? AND status = ? AND sampai_tanggal >= ?',
        [kode, jenis, PAYMENT_STATUS.ACTIVE, todayStr]
      );
      const validActive = activeRows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(String(r.sampai_tanggal || '').trim()));
      const maxActiveExp = validActive.reduce((acc, r) => {
        const s = String(r.sampai_tanggal).trim();
        return s > acc ? s : acc;
      }, '');

      const quotaCol = getAddonQuotaColumn(jenis);
      if (quotaCol) {
        const activeDelta = validActive.reduce((sum, r) => {
          const d = (Number(r.jumlah_baru) || 0) - (Number(r.jumlah_lama) || 0);
          return sum + (d > 0 ? d : getAddonPackDelta(jenis));
        }, 0);
        const rawTargetVal = (Number(baseQuota[quotaCol]) || 0) + activeDelta;
        const targetVal = jenis === 'kiosk' ? Math.min(MAX_KIOSK_QUOTA, rawTargetVal) : rawTargetVal;
        const curVal = Number(lis[quotaCol]) || 0;
        if (curVal > targetVal) {
          patchLisensi[quotaCol] = targetVal;
          expiredLabels.push(jenis);
        }
        if (jenis === 'dapur' && lis.max_staf_dapur !== undefined) {
          const targetStaf = (Number(baseQuota.max_staf_dapur) || 0) + activeDelta;
          const curStaf = Number(lis.max_staf_dapur) || 0;
          if (curStaf > targetStaf) {
            patchLisensi.max_staf_dapur = targetStaf;
            if (!expiredLabels.includes(jenis)) expiredLabels.push(jenis);
          }
        }
      } else if (jenis === 'katalog') {
        const targetKat = (baseQuota.katalog || validActive.length > 0) ? 1 : 0;
        const curKat = Number(lis.katalog) ? 1 : 0;
        if (curKat > targetKat) {
          patchLisensi.katalog = targetKat;
          expiredLabels.push('katalog');
        }
      } else if (SETTINGS_FEATURE_ADDONS.has(jenis)) {
        if (validActive.length === 0) {
          const addonKey = 'addons_' + kode;
          const existingSet = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKey]);
          if (existingSet) {
            let curObj = {};
            if (existingSet.value) {
              try {
                const parsed = JSON.parse(String(existingSet.value));
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) curObj = { ...parsed };
              } catch (_) {}
            }
            if (Object.prototype.hasOwnProperty.call(curObj, jenis)) {
              delete curObj[jenis];
              if (Object.keys(curObj).length === 0) {
                await d1Run(env, 'DELETE FROM settings WHERE id = ?', [existingSet.id]);
              } else {
                await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify(curObj), nowIso, existingSet.id]);
              }
              settingsChanged = true;
              expiredLabels.push(jenis);
            }
          }
        }
      }

      if (maxActiveExp && Object.prototype.hasOwnProperty.call(curExpMap, jenis)) {
        nextExpMap[jenis] = maxActiveExp;
      } else {
        delete nextExpMap[jenis];
      }
    }

    const nextExpJson = Object.keys(nextExpMap).length > 0 ? JSON.stringify(nextExpMap) : '';
    if (nextExpJson !== prevExpStr) {
      patchLisensi.addon_expires_json = nextExpJson;
    }

    if (Object.keys(patchLisensi).length > 0) {
      const cols = Object.keys(patchLisensi);
      const sets = cols.map((c) => c + ' = ?');
      sets.push('updated_at = ?');
      const vals = [...cols.map((c) => patchLisensi[c]), nowIso, lis.id || lis.$id];
      await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);
    }

    if (Object.keys(patchLisensi).length > 0 || settingsChanged) {
      expired++;
      affectedShops.push({ kode, expired: expiredLabels, addon_expires_json: nextExpJson });
      invalidateShopLicenseCache(env, kode);
      await d1Run(
        env,
        'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          makeRowIdSafe(),
          kode,
          'ADDON_KEDALUWARSA',
          JSON.stringify({ expired: expiredLabels, tanggal: todayStr }),
          'CRON',
          prevExpStr,
          nextExpJson,
          nowIso,
          nowIso,
        ]
      ).catch(() => {});
    }
  }

  return { ok: true, checked, expired, shops: affectedShops };
}

export {
  PAYMENT_STATUS,
  MODEL_BACA_RESI,
  WAJIB_MANUAL_REMINDER_MS,
  WAJIB_MANUAL_REMINDER_THROTTLE_MS,
  normalizePaymentStatus,
  getOrderExpectedAmount,
  isOrderPendingFinalVerification,
  getPaymentMeta,
  savePaymentMeta,
  generatePaymentOrderNumber,
  writePaymentAuditLog,
  validateProofImageDataUrl,
  computeProofHash,
  normalizeNomorRujukanIndex,
  upsertPaymentProofIndex,
  backfillPaymentProofIndex,
  findDuplicateNomorRujukan,
  findDuplicateProofHash,
  bacaResi,
  enrichPaymentRow,
  approvePerpanjangOrder,
  rejectPerpanjangOrder,
  approveAddonOrder,
  rejectAddonOrder,
  cancelPendingPaymentOrder,
  markPaymentFinalVerified,
  revokeAutoApprovedOrder,
  MAX_AI_UPLOAD_ATTEMPTS,
  AI_LIMIT_REACHED_REASON,
  AI_LIMIT_REACHED_BOS_MSG,
  AI_QUEUE_BATCH_SIZE,
  AI_QUEUE_MAX_WAIT_MS,
  nextAiQueueSeq,
  getAiQueueLoad,
  processAiEvaluationQueue,
  evaluasiResiOtomatis,
  checkAndSendWajibManualReminders,
  maybeCheckWajibManualReminders,
  expireOverdueAddons,
  currencyFromNegaraKode,
  resolveOrderCurrency,
};
