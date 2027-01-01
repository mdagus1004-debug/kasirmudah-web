// worker/resi-r2.mjs - Penyimpanan foto resi pembayaran di R2 (bucket terpisah: warungku-resi)
import { d1All, d1First, d1Run } from './d1.mjs';
import { getRedactSecretsFromEnv, sanitizeErrorMessage } from './helpers.mjs';

const RESI_R2_PREFIX = 'resi/';
const MAX_RESI_KEY_LEN = 240;
const ALLOWED_RESI_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RESI_DELETE_DAYS = 90;

function mimeToExt(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

function normalizeMime(raw) {
  const m = String(raw || '').trim().toLowerCase();
  if (m === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_RESI_MIME.has(m)) return m;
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

function isSafeResiR2Key(raw) {
  const key = String(raw || '').trim();
  if (!key || key.length > MAX_RESI_KEY_LEN) return false;
  if (!key.startsWith(RESI_R2_PREFIX)) return false;
  if (key.includes('..') || key.includes('//') || key.includes('\\')) return false;
  if (!/^resi\/[A-Za-z0-9._\-\/]+$/.test(key)) return false;
  return true;
}

function buildProofPhotoApiUrl(key) {
  return '/api/admin/payment/proof-photo?key=' + encodeURIComponent(String(key || ''));
}

function parseResiDataUrl(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = s.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) {
    return { ok: false, error: 'Format bukti transfer harus berupa foto bukti (JPG/PNG/WEBP).' };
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

function buildResiR2Key({ kodeWarung, nomorPesanan, timestamp = '', ext = 'jpg' }) {
  const segKode = sanitizeKeySegment(String(kodeWarung || '').toUpperCase(), 'UNKNOWN');
  const segOrder = sanitizeKeySegment(String(nomorPesanan || ''), 'ORDER');
  const tsRaw = String(timestamp || new Date().toISOString()).replace(/[^0-9]/g, '').slice(0, 14) || String(Date.now());
  const safeExt = ['jpg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
  return RESI_R2_PREFIX + segKode + '/' + segOrder + '/' + tsRaw + '-' + randomShortId() + '.' + safeExt;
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

async function uploadResiDataUrlToR2(env, { dataUrl, kodeWarung, nomorPesanan, nowIso = '' }) {
  if (!env || !env.RESI_BUCKET || typeof env.RESI_BUCKET.put !== 'function') {
    return { ok: false, error: 'Bucket R2 foto resi (RESI_BUCKET / warungku-resi) belum di-bind di server.' };
  }
  const parsed = parseResiDataUrl(dataUrl);
  if (!parsed.ok) return parsed;
  const key = buildResiR2Key({
    kodeWarung,
    nomorPesanan,
    timestamp: nowIso || new Date().toISOString(),
    ext: parsed.ext,
  });
  await env.RESI_BUCKET.put(key, parsed.bytes, {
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

async function readResiDataUrlFromR2(env, key) {
  if (!env || !env.RESI_BUCKET || typeof env.RESI_BUCKET.get !== 'function') return '';
  if (!isSafeResiR2Key(key)) return '';
  const obj = await env.RESI_BUCKET.get(key);
  if (!obj) return '';
  const ab = await obj.arrayBuffer();
  const bytes = new Uint8Array(ab);
  if (!bytes.length) return '';
  const rawMime = (obj.httpMetadata && obj.httpMetadata.contentType) || '';
  const mime = normalizeMime(rawMime) || 'image/jpeg';
  return 'data:' + mime + ';base64,' + bytesToBase64(bytes);
}

function guessResiMimeFromKey(key) {
  const lower = String(key || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function buildSafeResiFilename(nomorPesanan, key, mime) {
  const ext = mimeToExt(normalizeMime(mime) || guessResiMimeFromKey(key));
  const keyBase = String(key || '').split('/').pop() || '';
  const safeBase = sanitizeKeySegment(nomorPesanan || keyBase.replace(/\.[^.]+$/, '') || 'resi', 'resi');
  return 'resi-' + safeBase + '.' + ext;
}

async function readResiBytesFromR2(env, key) {
  if (!env || !env.RESI_BUCKET || typeof env.RESI_BUCKET.get !== 'function') return null;
  if (!isSafeResiR2Key(key)) return null;
  try {
    const obj = await env.RESI_BUCKET.get(key);
    if (!obj) return null;
    const ab = await obj.arrayBuffer();
    const bytes = new Uint8Array(ab);
    if (!bytes.length) return null;
    const rawMime = (obj.httpMetadata && obj.httpMetadata.contentType) || '';
    const mime = normalizeMime(rawMime) || guessResiMimeFromKey(key);
    return {
      bytes,
      mime,
      size: bytes.byteLength,
      key,
    };
  } catch (err) {
    console.error('r2_read_bytes_error', key, sanitizeErrorMessage(err?.message || 'gagal', getRedactSecretsFromEnv(env)));
    return null;
  }
}

async function resolveResiPhotoBytes(env, { type = 'perpanjang', reqId = '', meta = null, kodeWarung = '', nomorPesanan = '', dataUrlGambar = '' } = {}) {
  const cleanType = type === 'addon' ? 'addon' : 'perpanjang';
  const cleanId = String(reqId || '').trim();
  const m = (meta && typeof meta === 'object') ? meta : {};
  const lookupKode = String(kodeWarung || m.kode_warung || '').trim().toUpperCase();
  const lookupNomor = String(nomorPesanan || m.nomor_pesanan || '').trim();

  // (1) bukti_bayar_key / bukti_bayar_url dari metadata pesanan
  const metaKey = extractKeyFromProofUrl(m.bukti_bayar_key || m.bukti_bayar_url || '');
  if (metaKey) {
    const hit = await readResiBytesFromR2(env, metaKey);
    if (hit) {
      return {
        ok: true,
        source: 'bukti_bayar_key',
        key: hit.key,
        bytes: hit.bytes,
        mime: hit.mime,
        size: hit.size,
        filename: buildSafeResiFilename(lookupNomor, hit.key, hit.mime),
      };
    }
  }

  // (2) payment_proof_index.r2_key (atau proof_url) berdasarkan jenis & pesanan_id
  let indexKode = lookupKode;
  let indexNomor = lookupNomor;
  if (cleanId && env && env.DB) {
    const indexRow = await d1First(
      env,
      'payment_proof_index',
      'SELECT kode_warung, nomor_pesanan, r2_key, proof_url FROM payment_proof_index WHERE jenis = ? AND pesanan_id = ? LIMIT 1',
      [cleanType, cleanId]
    ).catch(() => null);
    if (indexRow) {
      if (!indexKode) indexKode = String(indexRow.kode_warung || '').trim().toUpperCase();
      if (!indexNomor) indexNomor = String(indexRow.nomor_pesanan || '').trim();
      const idxKey = extractKeyFromProofUrl(indexRow.r2_key || indexRow.proof_url || '');
      if (idxKey && idxKey !== metaKey) {
        const hit = await readResiBytesFromR2(env, idxKey);
        if (hit) {
          return {
            ok: true,
            source: 'payment_proof_index',
            key: hit.key,
            bytes: hit.bytes,
            mime: hit.mime,
            size: hit.size,
            filename: buildSafeResiFilename(indexNomor || lookupNomor, hit.key, hit.mime),
          };
        }
      }
    }
  }

  // (3) Fallback findLatestResiObjectInR2(env, kode_warung, nomor_pesanan)
  if (indexKode && indexNomor) {
    const found = await findLatestResiObjectInR2(env, indexKode, indexNomor);
    if (found && found.key) {
      const hit = await readResiBytesFromR2(env, found.key);
      if (hit) {
        return {
          ok: true,
          source: 'r2_list',
          key: hit.key,
          bytes: hit.bytes,
          mime: hit.mime,
          size: hit.size,
          filename: buildSafeResiFilename(indexNomor, hit.key, hit.mime),
        };
      }
    }
  }

  // (4) Fallback legacy base64 data URL
  const legacyCandidate = (typeof m.bukti_bayar === 'string' && m.bukti_bayar.startsWith('data:image/'))
    ? m.bukti_bayar
    : ((typeof dataUrlGambar === 'string' && dataUrlGambar.startsWith('data:image/')) ? dataUrlGambar : '');
  if (legacyCandidate) {
    const parsed = parseResiDataUrl(legacyCandidate);
    if (parsed.ok) {
      return {
        ok: true,
        source: 'legacy_base64',
        key: '',
        bytes: parsed.bytes,
        mime: parsed.mime,
        size: parsed.size,
        filename: buildSafeResiFilename(indexNomor || lookupNomor, '', parsed.mime),
      };
    }
  }

  return { ok: false, reason: 'foto_tidak_ditemukan' };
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
  if (isSafeResiR2Key(s)) return s;
  try {
    const u = new URL(s, 'https://local.invalid');
    const k = u.searchParams.get('key') || '';
    return isSafeResiR2Key(k) ? k : '';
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
  const tanggal = String(m.tanggal_bayar || m.dikirim_bukti_pada || '-');
  const rujukan = String(m.nomor_rujukan || (m.ai_resi && m.ai_resi.nomor_rujukan) || '-');
  const hash = String(m.bukti_bayar_hash || m.bukti_hash || '-');
  const aktifSejak = String(m.verifikasi_akhir_pada || m.diproses_pada || m.tanggal_bayar || '-');
  const message = 'Foto full sudah dihapus otomatis setelah 90 hari, data pembayaran masih ada: nominal ' + nominalStr + ', tanggal ' + tanggal + ', no rujukan ' + rujukan + ', hash ' + hash + '. Add-on sudah aktif dari tanggal ' + aktifSejak + '.';
  return {
    ok: false,
    foto_status: 'hapus',
    error: message,
    message,
    bukti_data: {
      nominal: Number(m.jumlah_dibayar !== undefined ? m.jumlah_dibayar : m.harga_paket) || 0,
      mata_uang: String(m.mata_uang || ''),
      tanggal,
      nomor_rujukan: rujukan,
      hash,
      aktif_sejak: aktifSejak,
      status: String(m.status || ''),
    },
  };
}

async function findLatestResiObjectInR2(env, kodeWarung, nomorPesanan) {
  if (!env || !env.RESI_BUCKET || typeof env.RESI_BUCKET.list !== 'function') return null;
  const cleanKode = String(kodeWarung || '').trim().toUpperCase();
  const cleanNomor = String(nomorPesanan || '').trim();
  if (!cleanKode || !cleanNomor) return null;
  const segKode = sanitizeKeySegment(cleanKode, '');
  const segOrder = sanitizeKeySegment(cleanNomor, '');
  if (!segKode || !segOrder) return null;
  const prefix = RESI_R2_PREFIX + segKode + '/' + segOrder + '/';
  try {
    const listed = await env.RESI_BUCKET.list({ prefix, limit: 50 });
    const objs = (listed && Array.isArray(listed.objects)) ? listed.objects : [];
    const valid = objs.filter((o) => o && isSafeResiR2Key(o.key));
    if (!valid.length) return null;
    valid.sort((a, b) => {
      const ta = a.uploaded ? new Date(a.uploaded).getTime() : 0;
      const tb = b.uploaded ? new Date(b.uploaded).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return String(b.key || '').localeCompare(String(a.key || ''));
    });
    const pick = valid[0];
    const mime = normalizeMime(pick.httpMetadata && pick.httpMetadata.contentType)
      || (String(pick.key).toLowerCase().endsWith('.png') ? 'image/png'
        : (String(pick.key).toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg'));
    return {
      key: pick.key,
      url: buildProofPhotoApiUrl(pick.key),
      size: Number(pick.size) || 0,
      mime,
      uploaded: pick.uploaded || '',
    };
  } catch (err) {
    console.error('r2_list_resi_error', prefix, sanitizeErrorMessage(err?.message || 'gagal', getRedactSecretsFromEnv(env)));
    return null;
  }
}

async function handleAdminGetProofPhoto(request, env, url) {
  const rawKey = String(url.searchParams.get('key') || '').trim();
  let resolvedKey = '';
  let legacyDataUrl = '';
  let metaObj = null;

  // (1) ?key= valid
  if (rawKey) {
    if (!isSafeResiR2Key(rawKey)) {
      return new Response(JSON.stringify({ ok: false, error: 'Key foto resi tidak valid.' }), {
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

    // (2) settings.value (pay_meta_<type>_<id>)
    const metaKey = 'pay_meta_' + type + '_' + pesananId;
    const row = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', [metaKey]).catch(() => null);
    if (row && row.value) {
      let parsed = null;
      try { parsed = JSON.parse(String(row.value)); } catch (_) {}
      if (parsed && typeof parsed === 'object') {
        metaObj = parsed;
      }
    }

    if (metaObj && metaObj.foto_status === 'hapus') {
      return new Response(JSON.stringify(buildDeletedPhotoPayload(metaObj)), {
        status: 410,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
      });
    }

    if (riwayatIdxRaw !== null && riwayatIdxRaw !== '') {
      const idx = parseInt(riwayatIdxRaw, 10);
      const riw = (metaObj && Array.isArray(metaObj.bukti_riwayat)) ? metaObj.bukti_riwayat : [];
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
      if (metaObj) {
        resolvedKey = extractKeyFromProofUrl(metaObj.bukti_bayar_key || metaObj.bukti_bayar_url || '');
      }

      // (3) payment_proof_index.r2_key / proof_url berdasarkan jenis & pesanan_id
      let indexRow = null;
      if (!resolvedKey) {
        indexRow = await d1First(
          env,
          'payment_proof_index',
          'SELECT kode_warung, nomor_pesanan, r2_key, proof_url FROM payment_proof_index WHERE jenis = ? AND pesanan_id = ? LIMIT 1',
          [type, pesananId]
        ).catch(() => null);
        if (indexRow) {
          resolvedKey = extractKeyFromProofUrl(indexRow.r2_key || indexRow.proof_url || '');
        }
      }

      // (4) Fallback RESI_BUCKET.list dengan prefix resi/<kode_warung>/<nomor_pesanan>/
      if (!resolvedKey) {
        let lookupKode = String(
          (metaObj && metaObj.kode_warung)
          || (indexRow && indexRow.kode_warung)
          || url.searchParams.get('kode_warung')
          || ''
        ).trim().toUpperCase();
        let lookupNomor = String(
          (metaObj && metaObj.nomor_pesanan)
          || (indexRow && indexRow.nomor_pesanan)
          || url.searchParams.get('nomor_pesanan')
          || ''
        ).trim();
        if (!lookupKode || !lookupNomor) {
          if (!indexRow) {
            indexRow = await d1First(
              env,
              'payment_proof_index',
              'SELECT kode_warung, nomor_pesanan FROM payment_proof_index WHERE jenis = ? AND pesanan_id = ? LIMIT 1',
              [type, pesananId]
            ).catch(() => null);
            if (indexRow) {
              if (!lookupKode) lookupKode = String(indexRow.kode_warung || '').trim().toUpperCase();
              if (!lookupNomor) lookupNomor = String(indexRow.nomor_pesanan || '').trim();
            }
          }
          if (!lookupKode) {
            const table = type === 'addon' ? 'addon_requests' : 'perpanjang_requests';
            const reqRow = await d1First(env, table, 'SELECT kode_warung FROM ' + table + ' WHERE id = ? LIMIT 1', [pesananId]).catch(() => null);
            if (reqRow && reqRow.kode_warung) lookupKode = String(reqRow.kode_warung).trim().toUpperCase();
          }
        }
        if (lookupKode && lookupNomor) {
          const foundR2 = await findLatestResiObjectInR2(env, lookupKode, lookupNomor);
          if (foundR2 && foundR2.key) resolvedKey = foundR2.key;
        }
      }

      // (5) Legacy base64 bila masih ada di settings.value
      if (!resolvedKey && metaObj && typeof metaObj.bukti_bayar === 'string' && metaObj.bukti_bayar.startsWith('data:image/')) {
        legacyDataUrl = metaObj.bukti_bayar;
      }
    }
  }

  if (resolvedKey) {
    if (!env || !env.RESI_BUCKET || typeof env.RESI_BUCKET.get !== 'function') {
      return new Response(JSON.stringify({ ok: false, error: 'Bucket R2 RESI_BUCKET belum di-bind.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const obj = await env.RESI_BUCKET.get(resolvedKey);
    if (!obj) {
      if (metaObj) {
        return new Response(JSON.stringify(buildDeletedPhotoPayload(metaObj)), {
          status: 410,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
        });
      }
      const genericMsg = 'Foto full sudah dihapus otomatis setelah 90 hari atau tidak ditemukan di R2; data pembayaran di D1 tetap ada.';
      return new Response(JSON.stringify({ ok: false, foto_status: 'hapus', error: genericMsg, message: genericMsg }), {
        status: 410,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
      });
    }
    const mime = normalizeMime(obj.httpMetadata && obj.httpMetadata.contentType)
      || (resolvedKey.toLowerCase().endsWith('.png') ? 'image/png'
        : (resolvedKey.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg'));
    const body = obj.body !== undefined ? obj.body : new Uint8Array(await obj.arrayBuffer());
    return buildBinaryImageResponse(body, mime);
  }

  if (legacyDataUrl) {
    const parsedImg = parseResiDataUrl(legacyDataUrl);
    if (!parsedImg.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Foto lama tidak valid.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    return buildBinaryImageResponse(parsedImg.bytes, parsedImg.mime);
  }

  return new Response(JSON.stringify({ ok: false, error: 'Foto bukti belum tersedia.' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isBase64DataImage(val) {
  return typeof val === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(val.trim());
}

async function backfillPaymentProofsToR2(env, { dryRun = false, limit = 500, offset = 0 } = {}) {
  if (!env || !env.DB) return { ok: false, error: 'DB tidak tersedia' };
  if (!dryRun && (!env.RESI_BUCKET || typeof env.RESI_BUCKET.put !== 'function')) {
    return { ok: false, error: 'Bucket R2 foto resi (RESI_BUCKET / warungku-resi) belum di-bind.' };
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
        const parsedMain = parseResiDataUrl(parsed.bukti_bayar);
        if (!parsedMain.ok) throw new Error(parsedMain.error || 'parse_main_gagal');
        const mainHash = String(parsed.bukti_bayar_hash || parsed.bukti_hash || '').trim().toLowerCase()
          || await computeBytesSha256Hex(parsedMain.bytes);
        const mainUp = await uploadResiDataUrlToR2(env, {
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
            const parsedHist = parseResiDataUrl(h.bukti_bayar);
            if (!parsedHist.ok) throw new Error(parsedHist.error || 'parse_hist_gagal');
            const hHash = String(h.hash || h.bukti_hash || '').trim().toLowerCase()
              || await computeBytesSha256Hex(parsedHist.bytes);
            const hUp = await uploadResiDataUrlToR2(env, {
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
            copyH.tanggal = copyH.tanggal || copyH.tanggal_bayar || copyH.diganti_pada || '';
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

export {
  RESI_R2_PREFIX,
  RESI_DELETE_DAYS,
  isSafeResiR2Key,
  parseResiDataUrl,
  buildResiR2Key,
  buildProofPhotoApiUrl,
  extractKeyFromProofUrl,
  uploadResiDataUrlToR2,
  readResiDataUrlFromR2,
  readResiBytesFromR2,
  resolveResiPhotoBytes,
  findLatestResiObjectInR2,
  handleAdminGetProofPhoto,
  backfillPaymentProofsToR2,
};
