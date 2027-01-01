// worker/resit-r2.mjs - Penyimpanan foto resit pembayaran di R2 (bucket terpisah: warungku-resit)
import { d1All, d1First, d1Run } from './d1.mjs';
import { getRedactSecretsFromEnv, sanitizeErrorMessage } from './helpers.mjs';

const RESIT_R2_PREFIX = 'resit/';
const MAX_RESIT_KEY_LEN = 240;
const ALLOWED_RESIT_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RESIT_ARCHIVE_DAYS = 90;
const RESIT_DELETE_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
const FOTO_ARSIP_MSG = 'Foto sudah diarsipkan, sila tunggu sebentar, sedang diambil dari arsip.';

function mimeToExt(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

function normalizeMime(raw) {
  const m = String(raw || '').trim().toLowerCase();
  if (m === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_RESIT_MIME.has(m)) return m;
  return '';
}

function sanitizeKeySegment(raw, fallback = 'item') {
  const s = String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return s || fallback;
}

function isSafeResitR2Key(raw) {
  const key = String(raw || '').trim();
  if (!key || key.length > MAX_RESIT_KEY_LEN) return false;
  if (!key.startsWith(RESIT_R2_PREFIX)) return false;
  if (key.includes('..') || key.includes('//') || key.includes('\\')) return false;
  if (!/^resit\/[A-Za-z0-9._\-\/]+$/.test(key)) return false;
  return true;
}

function buildProofPhotoApiUrl(key) {
  return '/api/admin/payment/proof-photo?key=' + encodeURIComponent(String(key || ''));
}

function parseResitDataUrl(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = s.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) {
    return { ok: false, error: 'Format bukti transfer harus berupa gambar screenshot (JPG/PNG/WEBP).' };
  }
  const mime = normalizeMime(m[1]);
  if (!mime) {
    return { ok: false, error: 'Tipe gambar tidak didukung.' };
  }
  const b64 = m[2];
  let bytes;
  try {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch (_) {
    return { ok: false, error: 'Data base64 bukti transfer tidak valid.' };
  }
  if (!bytes.length) {
    return { ok: false, error: 'Data gambar bukti transfer kosong.' };
  }
  return {
    ok: true,
    mime,
    ext: mimeToExt(mime),
    bytes,
    size: bytes.byteLength,
  };
}

function randomShortId() {
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function buildResitR2Key({ kodeWarung, nomorPesanan, timestamp = '', ext = 'jpg' }) {
  const segKode = sanitizeKeySegment(String(kodeWarung || '').toUpperCase(), 'UNKNOWN');
  const segOrder = sanitizeKeySegment(String(nomorPesanan || ''), 'ORDER');
  const tsRaw = String(timestamp || new Date().toISOString()).replace(/[^0-9]/g, '').slice(0, 14) || String(Date.now());
  const safeExt = ['jpg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
  return RESIT_R2_PREFIX + segKode + '/' + segOrder + '/' + tsRaw + '-' + randomShortId() + '.' + safeExt;
}

async function computeBytesSha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

async function uploadResitDataUrlToR2(env, { dataUrl, kodeWarung, nomorPesanan, nowIso = '' }) {
  if (!env || !env.RESIT_BUCKET || typeof env.RESIT_BUCKET.put !== 'function') {
    return { ok: false, error: 'Bucket R2 foto resit (RESIT_BUCKET / warungku-resit) belum di-bind di server.' };
  }
  const parsed = parseResitDataUrl(dataUrl);
  if (!parsed.ok) return parsed;
  const key = buildResitR2Key({
    kodeWarung,
    nomorPesanan,
    timestamp: nowIso || new Date().toISOString(),
    ext: parsed.ext,
  });
  await env.RESIT_BUCKET.put(key, parsed.bytes, {
    httpMetadata: {
      contentType: parsed.mime,
      cacheControl: 'private, max-age=86400',
    },
    customMetadata: {
      kode_warung: String(kodeWarung || '').trim().toUpperCase(),
      nomor_pesanan: String(nomorPesanan || '').trim(),
      uploaded_at: nowIso || new Date().toISOString(),
    },
  });
  return {
    ok: true,
    key,
    url: buildProofPhotoApiUrl(key),
    size: parsed.size,
    mime: parsed.mime,
  };
}

async function readResitDataUrlFromR2(env, key) {
  if (!env || !env.RESIT_BUCKET || typeof env.RESIT_BUCKET.get !== 'function') return '';
  if (!isSafeResitR2Key(key)) return '';
  const obj = await env.RESIT_BUCKET.get(key);
  if (!obj) return '';
  const ab = await obj.arrayBuffer();
  const bytes = new Uint8Array(ab);
  if (!bytes.length) return '';
  const rawMime = (obj.httpMetadata && obj.httpMetadata.contentType) || '';
  const mime = normalizeMime(rawMime) || 'image/jpeg';
  return 'data:' + mime + ';base64,' + bytesToBase64(bytes);
}

function buildBinaryImageResponse(body, mime) {
  const safeMime = normalizeMime(mime) || 'image/jpeg';
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': safeMime,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}

function extractKeyFromProofUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (isSafeResitR2Key(s)) return s;
  try {
    const u = new URL(s, 'https://local.invalid');
    const k = u.searchParams.get('key') || '';
    return isSafeResitR2Key(k) ? k : '';
  } catch (_) {
    return '';
  }
}

function formatNominalProofInfo(parsed) {
  const m = (parsed && typeof parsed === 'object') ? parsed : {};
  const val = Number(m.jumlah_dibayar !== undefined ? m.jumlah_dibayar : m.harga_paket) || 0;
  const mu = String(m.mata_uang || '').trim().toUpperCase();
  if (mu === 'IDR' || mu === 'RP') return 'Rp' + Math.round(val).toLocaleString('id-ID');
  if (mu === 'MYR' || mu === 'RM') return 'RM ' + val.toLocaleString('en-MY', { minimumFractionDigits: Number.isInteger(val) ? 0 : 2, maximumFractionDigits: 2 });
  return String(val);
}

function buildDeletedPhotoPayload(parsed) {
  const m = (parsed && typeof parsed === 'object') ? parsed : {};
  const nominalStr = formatNominalProofInfo(m);
  const tarikh = String(m.tanggal_bayar || m.dikirim_bukti_pada || '-');
  const rujukan = String(m.nomor_rujukan || (m.ai_resit && m.ai_resit.nomor_rujukan) || '-');
  const hash = String(m.bukti_bayar_hash || m.bukti_hash || '-');
  const aktifSejak = String(m.verifikasi_akhir_pada || m.diproses_pada || m.tanggal_bayar || '-');
  const message = 'Foto full sudah dihapus selepas 90 hari arsip, data pembayaran masih ada: nominal ' + nominalStr + ', tarikh ' + tarikh + ', no rujukan ' + rujukan + ', hash ' + hash + '. Add-on sudah aktif dari tarikh ' + aktifSejak + '.';
  return {
    ok: false,
    foto_status: 'hapus',
    error: message,
    message,
    bukti_data: {
      nominal: Number(m.jumlah_dibayar !== undefined ? m.jumlah_dibayar : m.harga_paket) || 0,
      mata_uang: String(m.mata_uang || ''),
      tarikh,
      nomor_rujukan: rujukan,
      hash,
      aktif_sejak: aktifSejak,
      status: String(m.status || ''),
      foto_arsip_at: String(m.foto_arsip_at || ''),
      foto_hapus_at: String(m.foto_hapus_at || ''),
    },
  };
}

function buildBinaryImageResponseWithMeta(body, mime, extraHeaders = {}) {
  const safeMime = normalizeMime(mime) || 'image/jpeg';
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': safeMime,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      ...extraHeaders,
    },
  });
}

async function handleAdminGetProofPhoto(request, env, url) {
  const rawKey = String(url.searchParams.get('key') || '').trim();
  let resolvedKey = '';
  let legacyDataUrl = '';
  let metaObj = null;

  if (rawKey) {
    if (!isSafeResitR2Key(rawKey)) {
      return new Response(JSON.stringify({ ok: false, error: 'Key foto resit tidak valid.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    resolvedKey = rawKey;
  } else {
    const type = String(url.searchParams.get('type') || 'perpanjang').trim().toLowerCase();
    const pesananId = String(url.searchParams.get('pesanan_id') || url.searchParams.get('reqId') || '').trim();
    const riwayatIdxRaw = url.searchParams.get('riwayat');
    if (!['perpanjang', 'addon'].includes(type) || !pesananId) {
      return new Response(JSON.stringify({ ok: false, error: 'Parameter key atau (type & pesanan_id) wajib diisi.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const metaKey = 'pay_meta_' + type + '_' + pesananId;
    const row = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', [metaKey]);
    if (!row || !row.value) {
      return new Response(JSON.stringify({ ok: false, error: 'Metadata pesanan tidak ditemukan.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    let parsed = null;
    try { parsed = JSON.parse(String(row.value)); } catch (_) {}
    if (!parsed || typeof parsed !== 'object') {
      return new Response(JSON.stringify({ ok: false, error: 'Metadata pesanan tidak valid.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    metaObj = parsed;
    if (parsed.foto_status === 'hapus') {
      return new Response(JSON.stringify(buildDeletedPhotoPayload(parsed)), {
        status: 410,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
      });
    }
    if (riwayatIdxRaw !== null && riwayatIdxRaw !== '') {
      const idx = parseInt(riwayatIdxRaw, 10);
      const riw = Array.isArray(parsed.bukti_riwayat) ? parsed.bukti_riwayat : [];
      const item = (Number.isInteger(idx) && idx >= 0 && idx < riw.length) ? riw[idx] : null;
      if (!item) {
        return new Response(JSON.stringify({ ok: false, error: 'Riwayat foto tidak ditemukan.' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
      resolvedKey = extractKeyFromProofUrl(item.key || item.url || '');
      if (!resolvedKey && typeof item.bukti_bayar === 'string' && item.bukti_bayar.startsWith('data:image/')) {
        legacyDataUrl = item.bukti_bayar;
      }
    } else {
      resolvedKey = extractKeyFromProofUrl(parsed.bukti_bayar_key || parsed.bukti_bayar_url || '');
      if (!resolvedKey && typeof parsed.bukti_bayar === 'string' && parsed.bukti_bayar.startsWith('data:image/')) {
        legacyDataUrl = parsed.bukti_bayar;
      }
    }
  }

  if (resolvedKey) {
    if (!env || !env.RESIT_BUCKET || typeof env.RESIT_BUCKET.get !== 'function') {
      return new Response(JSON.stringify({ ok: false, error: 'Bucket R2 RESIT_BUCKET belum di-bind.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const obj = await env.RESIT_BUCKET.get(resolvedKey);
    if (!obj) {
      if (metaObj && metaObj.foto_status === 'arsip') {
        return new Response(JSON.stringify({ ok: false, foto_status: 'arsip', message: FOTO_ARSIP_MSG, error: FOTO_ARSIP_MSG }), {
          status: 202,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
        });
      }
      if (metaObj && metaObj.foto_status === 'hapus') {
        return new Response(JSON.stringify(buildDeletedPhotoPayload(metaObj)), {
          status: 410,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
        });
      }
      return new Response(JSON.stringify({ ok: false, error: 'File foto resit tidak ditemukan di R2.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const mime = normalizeMime(obj.httpMetadata && obj.httpMetadata.contentType) || 'image/jpeg';
    if (metaObj && metaObj.foto_status === 'arsip') {
      return buildBinaryImageResponseWithMeta(obj.body, mime, {
        'X-Resit-Foto-Status': 'arsip',
        'X-Resit-Foto-Arsip-At': String(metaObj.foto_arsip_at || ''),
      });
    }
    return buildBinaryImageResponse(obj.body, mime);
  }

  if (legacyDataUrl) {
    const parsedImg = parseResitDataUrl(legacyDataUrl);
    if (!parsedImg.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Foto lama tidak valid.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    return buildBinaryImageResponse(parsedImg.bytes, parsedImg.mime);
  }

  return new Response(JSON.stringify({ ok: false, error: 'Bukti foto belum tersedia.' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isBase64DataImage(val) {
  return typeof val === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(val.trim());
}

async function backfillPaymentProofsToR2(env, { dryRun = false, limit = 500, offset = 0 } = {}) {
  if (!env || !env.DB) return { ok: false, error: 'DB tidak tersedia' };
  if (!dryRun && (!env.RESIT_BUCKET || typeof env.RESIT_BUCKET.put !== 'function')) {
    return { ok: false, error: 'Bucket R2 foto resit (RESIT_BUCKET / warungku-resit) belum di-bind.' };
  }
  const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 500));
  const safeOffset = Math.max(0, Number(offset) || 0);

  // Tarik hanya kolom id dan "key" agar tidak memuat seluruh base64 ke memori sekaligus.
  const keyRows = await d1All(
    env,
    'settings',
    'SELECT id, "key" FROM settings WHERE "key" LIKE ? OR "key" LIKE ? ORDER BY created_at ASC LIMIT ? OFFSET ?',
    ['pay_meta_perpanjang_%', 'pay_meta_addon_%', safeLimit, safeOffset]
  );

  let scanned = 0;
  let ordersToMigrate = 0;
  let ordersMigrated = 0;
  let photosMainFound = 0;
  let photosHistoryFound = 0;
  let photosUploaded = 0;
  let skipped = 0;
  let errors = 0;
  let bytesBefore = 0;
  let bytesAfter = 0;

  for (const kr of (keyRows || [])) {
    scanned++;
    const k = String(kr.key || '');
    const isPerp = k.startsWith('pay_meta_perpanjang_');
    const isAddon = k.startsWith('pay_meta_addon_');
    if (!isPerp && !isAddon) { skipped++; continue; }
    const idFromKey = isPerp ? k.slice('pay_meta_perpanjang_'.length) : k.slice('pay_meta_addon_'.length);

    try {
      const valRow = await d1First(env, 'settings', 'SELECT value FROM settings WHERE id = ? LIMIT 1', [kr.id]);
      if (!valRow || !valRow.value) { skipped++; continue; }
      const rawStr = String(valRow.value);
      bytesBefore += rawStr.length;

      let parsed = null;
      try { parsed = JSON.parse(rawStr); } catch (_) {}
      if (!parsed || typeof parsed !== 'object') { bytesAfter += rawStr.length; skipped++; continue; }

      const hasMainB64 = isBase64DataImage(parsed.bukti_bayar);
      const riw = Array.isArray(parsed.bukti_riwayat) ? parsed.bukti_riwayat : [];
      const histB64Count = riw.filter((h) => h && isBase64DataImage(h.bukti_bayar)).length;

      if (!hasMainB64 && histB64Count === 0) {
        bytesAfter += rawStr.length;
        skipped++;
        continue;
      }

      ordersToMigrate++;
      if (hasMainB64) photosMainFound++;
      photosHistoryFound += histB64Count;

      if (dryRun) {
        bytesAfter += rawStr.length;
        continue;
      }

      const kodeWarung = String(parsed.kode_warung || '').trim().toUpperCase() || 'UNKNOWN';
      const nomorPesanan = String(parsed.nomor_pesanan || parsed.reqId || idFromKey || 'ORDER').trim();
      const nextMeta = { ...parsed };

      if (hasMainB64) {
        const parsedMain = parseResitDataUrl(parsed.bukti_bayar);
        if (!parsedMain.ok) throw new Error(parsedMain.error || 'parse_main_gagal');
        const mainHash = String(parsed.bukti_bayar_hash || parsed.bukti_hash || '').trim().toLowerCase()
          || await computeBytesSha256Hex(parsedMain.bytes);
        const mainUp = await uploadResitDataUrlToR2(env, {
          dataUrl: parsed.bukti_bayar,
          kodeWarung,
          nomorPesanan,
          nowIso: parsed.dikirim_bukti_pada || parsed.updated_at || new Date().toISOString(),
        });
        if (!mainUp.ok) throw new Error(mainUp.error || 'upload_main_gagal');
        nextMeta.bukti_bayar_url = mainUp.url;
        nextMeta.bukti_bayar_key = mainUp.key;
        nextMeta.bukti_bayar_hash = mainHash;
        nextMeta.bukti_hash = mainHash;
        nextMeta.bukti_bayar_size = mainUp.size;
        nextMeta.bukti_bayar_mime = mainUp.mime;
        delete nextMeta.bukti_bayar;
        photosUploaded++;
      }

      if (riw.length) {
        const nextRiw = [];
        for (const h of riw) {
          if (!h || typeof h !== 'object') continue;
          if (isBase64DataImage(h.bukti_bayar)) {
            const parsedHist = parseResitDataUrl(h.bukti_bayar);
            if (!parsedHist.ok) throw new Error(parsedHist.error || 'parse_hist_gagal');
            const hHash = String(h.hash || h.bukti_hash || '').trim().toLowerCase()
              || await computeBytesSha256Hex(parsedHist.bytes);
            const hUp = await uploadResitDataUrlToR2(env, {
              dataUrl: h.bukti_bayar,
              kodeWarung,
              nomorPesanan,
              nowIso: h.diganti_pada || h.dikirim_bukti_pada || new Date().toISOString(),
            });
            if (!hUp.ok) throw new Error(hUp.error || 'upload_hist_gagal');
            const copyH = { ...h };
            delete copyH.bukti_bayar;
            copyH.url = hUp.url;
            copyH.key = hUp.key;
            copyH.hash = hHash;
            copyH.bukti_hash = hHash;
            copyH.tarikh = copyH.tarikh || copyH.tanggal_bayar || copyH.diganti_pada || '';
            copyH.ukuran = hUp.size;
            copyH.mime = hUp.mime;
            nextRiw.push(copyH);
            photosUploaded++;
          } else {
            nextRiw.push(h);
          }
        }
        nextMeta.bukti_riwayat = nextRiw;
      }

      const nextStr = JSON.stringify(nextMeta);
      await d1Run(
        env,
        'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?',
        [nextStr, new Date().toISOString(), kr.id]
      );
      bytesAfter += nextStr.length;
      ordersMigrated++;
    } catch (err) {
      errors++;
      console.error('backfill_r2_error', kr.key, sanitizeErrorMessage(err?.message || 'gagal', getRedactSecretsFromEnv(env)));
    }
  }

  return {
    ok: true,
    dryRun: Boolean(dryRun),
    limit: safeLimit,
    offset: safeOffset,
    scanned,
    ordersToMigrate,
    ordersMigrated,
    photosMainFound,
    photosHistoryFound,
    photosUploaded,
    skipped,
    errors,
    bytesBefore,
    bytesAfter,
    hasMore: (keyRows || []).length === safeLimit,
  };
}

function isEligibleForResitLifecycle(meta, reqStatus) {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const st = String(reqStatus || m.status || '').trim();
  const stLow = st.toLowerCase();

  // Tolak tegas bila masih antre AI, diproses, wajib manual, atau menunggu keputusan/bayaran.
  if (m.ai_antri_status === 'menunggu_giliran' || m.ai_antri_status === 'diproses') return { ok: false, alasan: 'masih_dalam_antrean_ai' };
  if (stLow.includes('menunggu')) return { ok: false, alasan: 'status_menunggu' };
  if (st !== 'Aktif' && st !== 'Ditolak' && st !== 'Dibatalkan') return { ok: false, alasan: 'status_belum_final' };
  if (st === 'Aktif' && m.ai_status === 'lulus_otomatis' && m.verifikasi_akhir_status !== 'sudah') {
    return { ok: false, alasan: 'belum_verifikasi_akhir' };
  }
  return { ok: true, statusFinal: st };
}

function getResitDecisionDateIso(meta, reqRow) {
  const m = (meta && typeof meta === 'object') ? meta : {};
  const candidates = [
    m.verifikasi_akhir_pada,
    m.diproses_pada,
    m.dibatalkan_pada,
    m.updated_at,
    reqRow && reqRow.updated_at,
  ];
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s && Number.isFinite(Date.parse(s))) return s;
  }
  return '';
}

async function writeLifecycleLog(env, {
  kodeWarung,
  aksi,
  pesananId,
  nomorPesanan,
  tarikhUpload,
  tarikhKeputusan,
  tarikhArsip,
  tarikhHapus,
  alasan,
  waktu,
}) {
  const rid = crypto.randomUUID ? crypto.randomUUID() : ('log_' + Date.now() + '_' + randomShortId());
  const detailObj = {
    pesanan_id: String(pesananId || ''),
    nomor_pesanan: String(nomorPesanan || ''),
    kode_warung: String(kodeWarung || '').toUpperCase(),
    tarikh_upload: String(tarikhUpload || ''),
    tarikh_keputusan: String(tarikhKeputusan || ''),
    ...(tarikhArsip ? { tarikh_arsip: String(tarikhArsip) } : {}),
    ...(tarikhHapus ? { tarikh_hapus: String(tarikhHapus) } : {}),
    alasan: String(alasan || ''),
    waktu,
  };
  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      rid,
      String(kodeWarung || 'UNKNOWN').trim().toUpperCase(),
      aksi,
      JSON.stringify(detailObj),
      'RESIT_LIFECYCLE',
      aksi === 'BAYAR_FOTO_ARSIP' ? 'aktif' : 'arsip',
      aksi === 'BAYAR_FOTO_ARSIP' ? 'arsip' : 'hapus',
      waktu,
      waktu,
    ]
  );
}

async function runResitPhotoLifecycle(env, {
  dryRun = true,
  allowDelete = false,
  archiveDays = RESIT_ARCHIVE_DAYS,
  deleteDays = RESIT_DELETE_DAYS,
  limit = 200,
  offset = 0,
  nowMs = Date.now(),
} = {}) {
  if (!env || !env.DB) return { ok: false, error: 'DB tidak tersedia' };
  const safeArchiveDays = Math.max(RESIT_ARCHIVE_DAYS, Number(archiveDays) || RESIT_ARCHIVE_DAYS);
  const safeDeleteDays = Math.max(RESIT_ARCHIVE_DAYS + 1, Number(deleteDays) || RESIT_DELETE_DAYS);
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const nowIso = new Date(nowMs).toISOString();

  const rows = await d1All(
    env,
    'settings',
    'SELECT id, "key", json_remove(value, \'$.bukti_bayar\', \'$.bukti_riwayat\') AS value FROM settings WHERE "key" LIKE ? OR "key" LIKE ? ORDER BY created_at ASC LIMIT ? OFFSET ?',
    ['pay_meta_perpanjang_%', 'pay_meta_addon_%', safeLimit, safeOffset]
  );

  let scanned = 0;
  let skippedInProcess = 0;
  let skippedNoDecisionDate = 0;
  let skippedActiveYoung = 0;
  let skippedAlreadyDeleted = 0;
  let toArchive = 0;
  let archived = 0;
  let toDelete = 0;
  let deleted = 0;
  let r2ObjectsDeleted = 0;
  const actions = [];

  for (const row of (rows || [])) {
    scanned++;
    const k = String(row.key || '');
    const isAddon = k.startsWith('pay_meta_addon_');
    const isPerp = k.startsWith('pay_meta_perpanjang_');
    if (!isAddon && !isPerp) continue;
    const type = isAddon ? 'addon' : 'perpanjang';
    const pesananId = isAddon ? k.slice('pay_meta_addon_'.length) : k.slice('pay_meta_perpanjang_'.length);
    const table = isAddon ? 'addon_requests' : 'perpanjang_requests';

    let meta = null;
    try { meta = JSON.parse(String(row.value || '{}')); } catch (_) {}
    if (!meta || typeof meta !== 'object') continue;
    if (meta.foto_status === 'hapus') { skippedAlreadyDeleted++; continue; }

    const reqRow = await d1First(env, table, 'SELECT id, kode_warung, status, updated_at FROM ' + table + ' WHERE id = ? LIMIT 1', [pesananId]);
    const reqStatus = reqRow ? String(reqRow.status || '') : String(meta.status || '');
    const elig = isEligibleForResitLifecycle(meta, reqStatus);
    if (!elig.ok) {
      skippedInProcess++;
      continue;
    }

    const decisionIso = getResitDecisionDateIso(meta, reqRow);
    if (!decisionIso) {
      skippedNoDecisionDate++;
      continue;
    }
    const ageDays = (nowMs - Date.parse(decisionIso)) / DAY_MS;
    if (ageDays < safeArchiveDays) {
      skippedActiveYoung++;
      continue;
    }

    const kodeWarung = String((reqRow && reqRow.kode_warung) || meta.kode_warung || 'UNKNOWN').trim().toUpperCase();
    const nomorPesanan = String(meta.nomor_pesanan || pesananId);
    const tarikhUpload = String(meta.dikirim_bukti_pada || meta.tanggal_bayar || '');

    if (ageDays >= safeDeleteDays) {
      toDelete++;
      const alasan = 'Foto full melewati ' + safeDeleteDays + ' hari sejak keputusan (' + Math.floor(ageDays) + ' hari), dihapus dari R2; data pembayaran D1 tetap utuh.';
      actions.push({ key: k, pesanan_id: pesananId, action: 'hapus', age_days: Math.floor(ageDays), applied: false });
      if (dryRun || !allowDelete) continue;

      // Baca bukti_riwayat hanya untuk pesanan yang benar-benar akan dihapus R2 key-nya.
      const fullRow = await d1First(env, 'settings', 'SELECT value FROM settings WHERE id = ? LIMIT 1', [row.id]);
      let fullMeta = null;
      try { fullMeta = fullRow && fullRow.value ? JSON.parse(String(fullRow.value)) : null; } catch (_) {}
      if (!fullMeta || typeof fullMeta !== 'object') continue;

      const keysToDelete = [];
      const mainKey = extractKeyFromProofUrl(fullMeta.bukti_bayar_key || fullMeta.bukti_bayar_url || '');
      if (mainKey) keysToDelete.push(mainKey);
      if (Array.isArray(fullMeta.bukti_riwayat)) {
        for (const h of fullMeta.bukti_riwayat) {
          const hk = extractKeyFromProofUrl(h && (h.key || h.url || ''));
          if (hk && !keysToDelete.includes(hk)) keysToDelete.push(hk);
        }
      }
      if (keysToDelete.length && env.RESIT_BUCKET && typeof env.RESIT_BUCKET.delete === 'function') {
        for (const dk of keysToDelete) {
          await env.RESIT_BUCKET.delete(dk).catch(() => {});
          r2ObjectsDeleted++;
        }
      }
      const arsipAt = String(fullMeta.foto_arsip_at || nowIso);
      await d1Run(
        env,
        'UPDATE settings SET value = json_set(value, \'$.foto_status\', \'hapus\', \'$.foto_arsip_at\', ?, \'$.foto_hapus_at\', ?), updated_at = ? WHERE id = ?',
        [arsipAt, nowIso, nowIso, row.id]
      );
      await writeLifecycleLog(env, {
        kodeWarung,
        aksi: 'BAYAR_FOTO_HAPUS',
        pesananId,
        nomorPesanan,
        tarikhUpload,
        tarikhKeputusan: decisionIso,
        tarikhArsip: arsipAt,
        tarikhHapus: nowIso,
        alasan,
        waktu: nowIso,
      }).catch(() => {});
      deleted++;
      actions[actions.length - 1].applied = true;
      continue;
    }

    if (meta.foto_status !== 'arsip') {
      toArchive++;
      const alasan = 'Foto melewati ' + safeArchiveDays + ' hari sejak keputusan (' + Math.floor(ageDays) + ' hari), ditandai arsip (masih bisa dibuka admin).';
      actions.push({ key: k, pesanan_id: pesananId, action: 'arsip', age_days: Math.floor(ageDays), applied: false });
      if (dryRun) continue;

      await d1Run(
        env,
        'UPDATE settings SET value = json_set(value, \'$.foto_status\', \'arsip\', \'$.foto_arsip_at\', ?), updated_at = ? WHERE id = ?',
        [nowIso, nowIso, row.id]
      );
      await writeLifecycleLog(env, {
        kodeWarung,
        aksi: 'BAYAR_FOTO_ARSIP',
        pesananId,
        nomorPesanan,
        tarikhUpload,
        tarikhKeputusan: decisionIso,
        tarikhArsip: nowIso,
        tarikhHapus: '',
        alasan,
        waktu: nowIso,
      }).catch(() => {});
      archived++;
      actions[actions.length - 1].applied = true;
    }
  }

  return {
    ok: true,
    dryRun: Boolean(dryRun),
    allowDelete: Boolean(allowDelete),
    archiveDays: safeArchiveDays,
    deleteDays: safeDeleteDays,
    scanned,
    skippedInProcess,
    skippedNoDecisionDate,
    skippedActiveYoung,
    skippedAlreadyDeleted,
    toArchive,
    archived,
    toDelete,
    deleted,
    r2ObjectsDeleted,
    hasMore: (rows || []).length === safeLimit,
    actions,
  };
}

export {
  RESIT_R2_PREFIX,
  RESIT_ARCHIVE_DAYS,
  RESIT_DELETE_DAYS,
  FOTO_ARSIP_MSG,
  isSafeResitR2Key,
  parseResitDataUrl,
  buildResitR2Key,
  buildProofPhotoApiUrl,
  extractKeyFromProofUrl,
  uploadResitDataUrlToR2,
  readResitDataUrlFromR2,
  handleAdminGetProofPhoto,
  backfillPaymentProofsToR2,
  isEligibleForResitLifecycle,
  getResitDecisionDateIso,
  runResitPhotoLifecycle,
};
