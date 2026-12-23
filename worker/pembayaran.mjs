// worker/pembayaran.mjs - Manajemen pembayaran, verifikasi resit AI & approval
import { DEFAULT_SHOP_TIMEZONE, getRedactSecretsFromEnv, sanitizeErrorMessage, convertPriceToIdr, formatCurrencyLabel, computeDaysDiffYmd, makeRowIdSafe, formatYmdInTz, addDaysYmd } from './helpers.mjs';
import { invalidateShopLicenseCache } from './cache.mjs';
import { d1All, d1First, d1Run, getD1RowById } from './d1.mjs';
import { ADDON_PRICES_RM, QUOTA_ADDONS, getAddonPackDelta, getPerpanjangHari, checkAddonEligibility, getPerpanjangPriceRm, isCabangLicense, normalizeTier, normalizePeriode, inferTierFromPaket, getQuotaForTier, isLicenseSetupServer, findLicenseByKode } from './lisensi.mjs';
import { sendTelegramPaymentNotification } from './alert.mjs';
import { getShopTimezone } from './toko.mjs';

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

function getOrderExpectedAmount(meta, type = 'perpanjang', jenisAddon = '') {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const mataUang = String(m.mata_uang || 'MYR').trim().toUpperCase() === 'IDR' ? 'IDR' : 'MYR';
  const hargaPaketRm = Number(m.harga_paket) || (type === 'addon' ? (ADDON_PRICES_RM[String(jenisAddon || '').toLowerCase()] || 0) : 0);
  const rawSaved = m.harga_paket_tampilan;
  const hasSavedNominal = rawSaved !== undefined && rawSaved !== null && rawSaved !== '' && Number.isFinite(Number(rawSaved)) && Number(rawSaved) > 0;
  const hargaValidasi = hasSavedNominal
    ? Number(rawSaved)
    : (mataUang === 'IDR' ? convertPriceToIdr(hargaPaketRm) : hargaPaketRm);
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
  if (!meta || !meta.bukti_bayar) {
    return { ok: false, status: 400, error: 'Bukti transfer wajib ada sebelum menyetujui.' };
  }
  const { mataUang, hargaPaketRm: hargaPaket, hargaValidasi } = getOrderExpectedAmount(meta, 'perpanjang');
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
  const nextKatalog = tQuota.katalog !== undefined
    ? tQuota.katalog
    : (prevTier === 'TRIAL' ? 0 : (Number(lis.katalog) || 0));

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
      'UPDATE licenses SET sampai_tanggal = ?, aktif = ?, status = ?, tier = ?, periode = ?, max_kasir = ?, max_pelayan = ?, max_dapur = ?, max_staf_dapur = ?, max_meja = ?, max_menu = ?, katalog = ?, updated_at = ? WHERE id = ?',
      [sampai, 1, 'aktif', resolvedTier, resolvedPeriode, tQuota.max_kasir, tQuota.max_pelayan, tQuota.max_dapur, tQuota.max_staf_dapur, tQuota.max_meja, tQuota.max_menu, nextKatalog, now, lisId]
    );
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
      katalog: Number(lis.katalog) ? 1 : 0,
    },
    sesudah: {
      sampai_tanggal: sampai,
      tier: resolvedTier,
      periode: resolvedPeriode,
    },
  };
  const isAuto = oleh === 'AI_OTOMATIS' || Boolean(metaPatch && metaPatch.ai_status === 'lulus_otomatis');
  await savePaymentMeta(env, 'perpanjang', reqId, {
    ...meta,
    ...(metaPatch && typeof metaPatch === 'object' ? metaPatch : {}),
    tier: resolvedTier,
    periode: resolvedPeriode,
    tambah_hari: hariFinal,
    harga_paket_tampilan: hargaValidasi,
    status: PAYMENT_STATUS.ACTIVE,
    efek_diberikan: efekDiberikan,
    verifikasi_akhir_status: isAuto ? 'belum' : 'sudah',
    verifikasi_akhir_oleh: isAuto ? '' : oleh,
    verifikasi_akhir_pada: isAuto ? '' : now,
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
    mata_uang: mataUang,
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
  const mataUang = (meta && meta.mata_uang) || 'MYR';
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
  if (!meta || !meta.bukti_bayar) {
    return { ok: false, status: 400, error: 'Bukti transfer wajib ada sebelum menyetujui.' };
  }
  const jenis = String(reqRow.jenis_addon || '').trim().toLowerCase();
  const { mataUang, hargaPaketRm: hargaPaket, hargaValidasi } = getOrderExpectedAmount(meta, 'addon', jenis);
  const labelUang = formatCurrencyLabel(mataUang);
  const jumlahDibayar = Number(meta.jumlah_dibayar) || 0;
  if (!hargaValidasi || jumlahDibayar !== hargaValidasi) {
    const locUang = String(mataUang || 'MYR').toUpperCase() === 'IDR' ? 'id-ID' : 'en-MY';
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString(locUang) + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString(locUang) + ').' };
  }

  const kode = String(reqRow.kode_warung || '').trim().toUpperCase();
  const featureOnlyAddons = ['katalog', 'laporan', 'backup', 'offline', 'grow'];
  const isQuotaAddon = QUOTA_ADDONS.has(jenis);
  const delta = isQuotaAddon ? getAddonPackDelta(jenis) : 0;
  if (isQuotaAddon && delta <= 0) {
    return { ok: false, status: 400, error: 'Jenis add-on kuota tidak valid: ' + reqRow.jenis_addon };
  }
  if (!isQuotaAddon && !featureOnlyAddons.includes(jenis)) {
    return { ok: false, status: 400, error: 'Jenis add-on tidak valid: ' + reqRow.jenis_addon };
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
  const quotaCol = getAddonQuotaColumn(jenis);
  const dapurStafIkutTambah = Boolean(jenis === 'dapur' && lis.max_staf_dapur !== undefined);
  if (quotaCol) {
    patchLisensi[quotaCol] = (Number(lis[quotaCol]) || 0) + delta;
    if (dapurStafIkutTambah) patchLisensi.max_staf_dapur = (Number(lis.max_staf_dapur) || 0) + delta;
  } else if (jenis === 'katalog') {
    patchLisensi.katalog = 1;
  }

  const now = new Date().toISOString();
  // Klaim atomik sebelum memodifikasi kuota/fitur lisensi.
  const claimRes = await d1Run(
    env,
    'UPDATE addon_requests SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
    [PAYMENT_STATUS.ACTIVE, now, rowId, PAYMENT_STATUS.WAITING_VERIFICATION]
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
  } catch (err) {
    await d1Run(
      env,
      'UPDATE addon_requests SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
      [PAYMENT_STATUS.WAITING_VERIFICATION, new Date().toISOString(), rowId, PAYMENT_STATUS.ACTIVE]
    ).catch(() => {});
    throw err;
  }

  const efekDiberikan = {
    type: 'addon',
    jenis_addon: jenis,
    delta,
    dapur_staf_ikut_tambah: dapurStafIkutTambah,
    katalog_diaktifkan: jenis === 'katalog',
    fitur_settings_diaktifkan: Object.keys(patchLisensi).length === 0 ? jenis : '',
    sebelum: {
      max_kasir: Number(lis.max_kasir) || 0,
      max_pelayan: Number(lis.max_pelayan) || 0,
      max_dapur: Number(lis.max_dapur) || 0,
      max_staf_dapur: Number(lis.max_staf_dapur) || 0,
      max_meja: Number(lis.max_meja) || 0,
      max_menu: Number(lis.max_menu) || 0,
      katalog: Number(lis.katalog) ? 1 : 0,
    },
  };
  const isAuto = oleh === 'AI_OTOMATIS' || Boolean(metaPatch && metaPatch.ai_status === 'lulus_otomatis');
  await savePaymentMeta(env, 'addon', rowId, {
    ...meta,
    ...(metaPatch && typeof metaPatch === 'object' ? metaPatch : {}),
    delta,
    harga_paket_tampilan: hargaValidasi,
    status: PAYMENT_STATUS.ACTIVE,
    efek_diberikan: efekDiberikan,
    verifikasi_akhir_status: isAuto ? 'belum' : 'sudah',
    verifikasi_akhir_oleh: isAuto ? '' : oleh,
    verifikasi_akhir_pada: isAuto ? '' : now,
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
    mata_uang: mataUang,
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
  const mataUang = (meta && meta.mata_uang) || 'MYR';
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
  if (curStatus !== PAYMENT_STATUS.WAITING_PAYMENT || (meta && meta.bukti_bayar)) {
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
  const mataUang = (meta && meta.mata_uang) || 'MYR';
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
  const curStatus = normalizePaymentStatus(meta.status || reqRow.status);
  if (curStatus !== PAYMENT_STATUS.ACTIVE || meta.ai_status !== 'lulus_otomatis') {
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
  await savePaymentMeta(env, cleanType, cleanId, {
    ...meta,
    verifikasi_akhir_status: 'sudah',
    verifikasi_akhir_oleh: oleh,
    verifikasi_akhir_pada: now,
    verifikasi_akhir_catatan: cleanCatatan,
  });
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
    mata_uang: meta.mata_uang || 'MYR',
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
          await d1Run(
            env,
            'UPDATE licenses SET sampai_tanggal = ?, tier = ?, periode = ?, max_kasir = ?, max_pelayan = ?, max_dapur = ?, max_staf_dapur = ?, max_meja = ?, max_menu = ?, katalog = ?, updated_at = ? WHERE id = ?',
            [
              nextExp,
              normalizeTier(sebelum.tier, kode),
              normalizePeriode(sebelum.periode),
              Number(sebelum.max_kasir) || 0,
              Number(sebelum.max_pelayan) || 0,
              Number(sebelum.max_dapur) || 0,
              Number(sebelum.max_staf_dapur) || 0,
              Number(sebelum.max_meja) || 0,
              Number(sebelum.max_menu) || 0,
              Number(sebelum.katalog) ? 1 : 0,
              now,
              lisId,
            ]
          );
          pembalikanDetail = 'Masa aktif dikurangi ' + hariKurang + ' hari (menjadi ' + (nextExp || '-') + ') dan tier dikembalikan ke ' + normalizeTier(sebelum.tier, kode);
          patchInfo.tier = normalizeTier(sebelum.tier, kode);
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
        const curVal = Number(lis[quotaCol]) || 0;
        const nextVal = Math.max(0, curVal - delta);
        const cols = [quotaCol];
        const vals = [nextVal];
        if (jenis === 'dapur' && efek.dapur_staf_ikut_tambah !== false && lis.max_staf_dapur !== undefined) {
          cols.push('max_staf_dapur');
          vals.push(Math.max(0, (Number(lis.max_staf_dapur) || 0) - delta));
        }
        vals.push(now, lisId);
        await d1Run(env, 'UPDATE licenses SET ' + cols.map((c) => c + ' = ?').join(', ') + ', updated_at = ? WHERE id = ?', vals);
        pembalikanDetail = 'Kuota ' + jenis + ' dikurangi ' + delta + ' (menjadi ' + nextVal + ')';
        patchInfo.jenis = jenis;
        patchInfo.delta_dikurangi = delta;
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

  const mataUang = meta.mata_uang || 'MYR';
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
    const { mataUang: mataUangMeta, expectedCurrency, hargaValidasi } = getOrderExpectedAmount(meta, cleanType, jenisAddon);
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
          'Bukti: cek screenshot di Panel Admin (bagian Belum Verifikasi Akhir). Silakan cocokkan mutasi lalu tekan Sudah Dicek Mutasi atau Matikan (Palsu).';
        const tgRes = await sendTelegramPaymentNotification(env, tgText, tgVerifyButtons);
        return { ok: true, keputusan: 'lulus_otomatis', verifikasi_akhir_status: 'belum', alasan: aiAlasan, telegramSent: Boolean(tgRes && tgRes.sent) };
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

export {
  PAYMENT_STATUS,
  MODEL_BACA_RESIT,
  normalizePaymentStatus,
  getOrderExpectedAmount,
  isOrderPendingFinalVerification,
  getPaymentMeta,
  savePaymentMeta,
  generatePaymentOrderNumber,
  writePaymentAuditLog,
  validateProofImageDataUrl,
  bacaResit,
  enrichPaymentRow,
  approvePerpanjangOrder,
  rejectPerpanjangOrder,
  approveAddonOrder,
  rejectAddonOrder,
  cancelPendingPaymentOrder,
  markPaymentFinalVerified,
  revokeAutoApprovedOrder,
  evaluasiResitOtomatis,
};
