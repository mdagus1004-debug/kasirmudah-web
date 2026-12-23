// worker/pembayaran.mjs - Manajemen pembayaran, verifikasi resit AI & approval
import { DEFAULT_SHOP_TIMEZONE, getRedactSecretsFromEnv, sanitizeErrorMessage, convertPriceToIdr, formatCurrencyLabel, computeDaysDiffYmd, makeRowIdSafe, formatYmdInTz, addDaysYmd } from './helpers.mjs';
import { invalidateShopLicenseCache } from './cache.mjs';
import { d1All, d1First, d1Run, getD1RowById } from './d1.mjs';
import { ADDON_PRICES_RM, checkAddonEligibility, getPerpanjangPriceRm, isCabangLicense, normalizeTier, normalizePeriode, inferTierFromPaket, getQuotaForTier, isLicenseSetupServer, findLicenseByKode } from './lisensi.mjs';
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
    const locUang = String(mataUang || 'MYR').toUpperCase() === 'IDR' ? 'id-ID' : 'en-MY';
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString(locUang) + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString(locUang) + ').' }; // PERBAIKAN IDR: pesan error dengan format mata uang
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
    const locUang = String(mataUang || 'MYR').toUpperCase() === 'IDR' ? 'id-ID' : 'en-MY';
    return { ok: false, status: 400, error: 'Jumlah yang dibayar (' + labelUang + ' ' + jumlahDibayar.toLocaleString(locUang) + ') tidak sama dengan harga paket (' + labelUang + ' ' + hargaValidasi.toLocaleString(locUang) + ').' }; // PERBAIKAN IDR: pesan error dengan format mata uang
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

export {
  PAYMENT_STATUS,
  MODEL_BACA_RESIT,
  normalizePaymentStatus,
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
  evaluasiResitOtomatis,
};
