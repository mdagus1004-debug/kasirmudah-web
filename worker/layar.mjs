// worker/layar.mjs - Peran baca-saja 'layar', agregasi antrean sisi server, snapshot ringkas, dan siaran aman untuk Layar Status Pesanan
import { formatYmdInTz, localWallTimeToUtcIso, getFriendlyErrorMessage } from './helpers.mjs';
import { d1All, d1First } from './d1.mjs';
import { getMemCacheBucket, invalidateLayarSnapshotCache } from './cache.mjs';
import { checkLayarStatusAccess } from './lisensi.mjs';
import { parseOrderMetaServer } from './pesanan.mjs';
import { broadcastToKedai } from './realtime.mjs';

const LAYAR_ROLE = 'layar';
const LAYAR_TICKET_PREFIX = 'layar_ticket:';
const LAYAR_TICKET_TTL_SEC = 60;
const LAYAR_SNAPSHOT_CACHE_TTL_MS = 4000;
const LAYAR_RL_PREFIX = 'layar_rl:';
const LAYAR_RL_WINDOW_SEC = 60;
const LAYAR_RL_MAX_PER_MIN = 30;
const LAYAR_ALLOWED_EVENTS = new Set(['status_antrian_updated', 'status_antrian_removed']);

function normalizeNoAntrianKey(raw) {
  return String(raw || '').trim().toUpperCase();
}

function deriveTipeOrderFromRow(row) {
  const noAnt = normalizeNoAntrianKey(row && row.no_antrian);
  if (noAnt.startsWith('T-')) return 'takeaway';
  if (noAnt.startsWith('D-')) return 'dine';
  const meta = parseOrderMetaServer(row && row.items);
  if (meta && meta.tip === 'takeaway') return 'takeaway';
  return 'dine';
}

function parseTsMsSafe(raw) {
  if (!raw) return 0;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Agregasi baris pesanan hari ini lintas semua stasiun dapur per no_antrian.
 * Aturan mengikuti selesaiDapur(id) per item:
 * - Abaikan no_antrian kosong, status 'tunggu', dan status 'batal'.
 * - SEDANG_DISIAPKAN: masih ada minimal 1 item berstatus 'baru' atau 'masak'.
 * - SUDAH_SIAP: tidak ada lagi item 'baru' / 'masak' dan minimal 1 item berstatus 'siap'.
 * - Hapus dari daftar bila semua item sudah 'selesai' / 'batal' / tidak ada item 'siap' aktif.
 */
function aggregateLayarAntrianRows(rows) {
  const groups = new Map();
  const list = Array.isArray(rows) ? rows : [];

  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const rawNo = String(row.no_antrian || '').trim();
    const key = normalizeNoAntrianKey(rawNo);
    if (!key) continue;

    const st = String(row.status || '').trim().toLowerCase();
    if (st === 'tunggu' || st === 'batal') continue;

    let grp = groups.get(key);
    if (!grp) {
      grp = {
        no_antrian: rawNo,
        tipe: deriveTipeOrderFromRow(row),
        hasPending: false,
        hasSiap: false,
        latestMs: 0,
        latestTs: '',
      };
      groups.set(key, grp);
    }

    if (st === 'baru' || st === 'masak') {
      grp.hasPending = true;
    } else if (st === 'siap') {
      grp.hasSiap = true;
    }

    const tsCand = String(row.updated_at || row.created_at || '').trim();
    const msCand = parseTsMsSafe(tsCand);
    if (msCand >= grp.latestMs) {
      grp.latestMs = msCand;
      grp.latestTs = tsCand || grp.latestTs;
    }
  }

  const out = [];
  for (const grp of groups.values()) {
    let statusLayar = '';
    if (grp.hasPending) {
      statusLayar = 'SEDANG_DISIAPKAN';
    } else if (grp.hasSiap) {
      statusLayar = 'SUDAH_SIAP';
    } else {
      continue;
    }
    out.push({
      no_antrian: grp.no_antrian,
      tipe: grp.tipe,
      status_layar: statusLayar,
      ts: grp.latestTs || new Date().toISOString(),
    });
  }

  out.sort((a, b) => {
    if (a.status_layar !== b.status_layar) {
      return a.status_layar === 'SUDAH_SIAP' ? -1 : 1;
    }
    const msA = parseTsMsSafe(a.ts);
    const msB = parseTsMsSafe(b.ts);
    if (msA !== msB) return msB - msA;
    return a.no_antrian.localeCompare(b.no_antrian);
  });

  return out;
}

async function loadLayarTodayOrders(env, kode, tz, noAntrianFilter = '') {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return [];
  const todayYmd = formatYmdInTz(new Date(), tz);
  const startUtc = localWallTimeToUtcIso(todayYmd, 0, 0, 0, 0, tz);
  const endUtc = localWallTimeToUtcIso(todayYmd, 23, 59, 59, 999, tz);
  const cleanFilter = normalizeNoAntrianKey(noAntrianFilter);

  if (cleanFilter) {
    return await d1All(
      env,
      'orders',
      "SELECT no_antrian, status, items, created_at, updated_at FROM orders WHERE kedai = ? AND UPPER(TRIM(COALESCE(no_antrian, ''))) = ? AND created_at >= ? AND created_at <= ?",
      [cleanKode, cleanFilter, startUtc, endUtc]
    );
  }

  return await d1All(
    env,
    'orders',
    "SELECT no_antrian, status, items, created_at, updated_at FROM orders WHERE kedai = ? AND TRIM(COALESCE(no_antrian, '')) != '' AND status IN ('baru', 'masak', 'siap') AND created_at >= ? AND created_at <= ?",
    [cleanKode, startUtc, endUtc]
  );
}

async function resolveLayarNamaWarung(env, kode, lisensi = null) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  try {
    if (cleanKode && env && env.DB) {
      const pgRow = await d1First(env, 'pengaturan', 'SELECT nama_warung FROM pengaturan WHERE kedai = ? LIMIT 1', [cleanKode]);
      const pgNama = String((pgRow && pgRow.nama_warung) || '').trim();
      if (pgNama) return pgNama;
    }
  } catch (_) {}
  const lisNama = String((lisensi && lisensi.nama_warung) || '').trim();
  if (lisNama) return lisNama;
  if (cleanKode) return cleanKode;
  return 'Status Pesanan';
}

async function checkLayarRateLimit(env, kode, clientIp, action = 'snap', now = Date.now()) {
  const cleanKode = String(kode || '').trim().toUpperCase().slice(0, 40) || 'NONE';
  const cleanIp = String(clientIp || 'unknown').trim().slice(0, 64) || 'unknown';
  const cleanAct = String(action || 'snap').trim().toLowerCase().slice(0, 16) || 'snap';
  const rlKey = LAYAR_RL_PREFIX + cleanAct + ':' + cleanKode + ':' + cleanIp;
  const windowMs = LAYAR_RL_WINDOW_SEC * 1000;

  // Batas per isolate memori (cepat, tetap aktif walau ADMIN_KV tidak ter-bind)
  const bucket = getMemCacheBucket(env);
  if (bucket && bucket.layarRl) {
    if (bucket.layarRl.size > 5000) {
      for (const [k, v] of bucket.layarRl.entries()) {
        if (!v || v.resetAt <= now) bucket.layarRl.delete(k);
      }
    }
    let rec = bucket.layarRl.get(rlKey);
    if (!rec || rec.resetAt <= now) {
      rec = { count: 0, resetAt: now + windowMs };
    }
    rec.count += 1;
    bucket.layarRl.set(rlKey, rec);
    if (rec.count > LAYAR_RL_MAX_PER_MIN) {
      const retryAfterSec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
      return {
        ok: false,
        status: 429,
        code: 'LAYAR_RATE_LIMIT',
        retryAfterSec,
        error: 'Terlalu banyak permintaan Layar Status. Coba lagi sebentar.',
      };
    }
  }

  // Batas lintas isolate lewat ADMIN_KV bila tersedia
  if (env && env.ADMIN_KV) {
    try {
      const kvRec = await env.ADMIN_KV.get(rlKey, 'json');
      let nextRec = (kvRec && Number(kvRec.resetAt) > now)
        ? { count: Number(kvRec.count) || 0, resetAt: Number(kvRec.resetAt) }
        : { count: 0, resetAt: now + windowMs };
      nextRec.count += 1;
      const ttl = Math.max(1, Math.ceil((nextRec.resetAt - now) / 1000));
      await env.ADMIN_KV.put(rlKey, JSON.stringify(nextRec), { expirationTtl: Math.max(60, ttl) });
      if (nextRec.count > LAYAR_RL_MAX_PER_MIN) {
        return {
          ok: false,
          status: 429,
          code: 'LAYAR_RATE_LIMIT',
          retryAfterSec: ttl,
          error: 'Terlalu banyak permintaan Layar Status. Coba lagi sebentar.',
        };
      }
    } catch (_) {}
  }

  return { ok: true };
}

async function issueLayarSubscribeTicket(env, kode, token = '') {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const cleanToken = String(token || '').trim();
  if (!cleanKode) {
    return { ok: false, status: 400, code: 'KODE_WAJIB', error: 'kode_warung wajib diisi.' };
  }
  const access = await checkLayarStatusAccess(env, cleanKode, { token: cleanToken, requireToken: true });
  if (!access.ok) {
    return { ok: false, status: access.status, code: access.code, error: access.error };
  }
  if (!env || !env.ADMIN_KV) {
    console.error('[config] ADMIN_KV belum di-bind di environment server (layar ticket).');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }
  const ticketBytes = new Uint8Array(32);
  crypto.getRandomValues(ticketBytes);
  const ticket = Array.from(ticketBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const ticketRec = {
    kind: LAYAR_ROLE,
    kode: access.kode,
    peran: LAYAR_ROLE,
    layarToken: cleanToken,
    expiresAt: Date.now() + LAYAR_TICKET_TTL_SEC * 1000,
  };
  await env.ADMIN_KV.put(LAYAR_TICKET_PREFIX + ticket, JSON.stringify(ticketRec), {
    expirationTtl: LAYAR_TICKET_TTL_SEC,
  });
  return { ok: true, status: 200, ticket, role: LAYAR_ROLE, kode: access.kode };
}

async function getLayarSnapshot(env, kode, token = '') {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const cleanToken = String(token || '').trim();
  if (!cleanKode) {
    return { ok: false, status: 400, code: 'KODE_WAJIB', error: 'kode_warung wajib diisi.' };
  }
  const access = await checkLayarStatusAccess(env, cleanKode, { token: cleanToken, requireToken: true });
  if (!access.ok) {
    return { ok: false, status: access.status, code: access.code, error: access.error };
  }
  const now = Date.now();
  const bucket = getMemCacheBucket(env);
  if (bucket && bucket.layarSnap && bucket.layarSnap.has(access.kode)) {
    const cached = bucket.layarSnap.get(access.kode);
    if (cached && cached.expiresAt > now && cached.data) {
      return {
        ok: true,
        status: 200,
        nama_warung: cached.data.nama_warung,
        daftar_antrian: cached.data.daftar_antrian,
        cacheHit: true,
      };
    }
    bucket.layarSnap.delete(access.kode);
  }
  const [namaWarung, rows] = await Promise.all([
    resolveLayarNamaWarung(env, access.kode, access.lisensi),
    loadLayarTodayOrders(env, access.kode, access.tz),
  ]);
  const aggregated = aggregateLayarAntrianRows(rows);
  const daftarAntrian = aggregated.map((it) => ({
    no_antrian: it.no_antrian,
    status_layar: it.status_layar,
    ts: it.ts,
  }));
  const payload = {
    nama_warung: namaWarung,
    daftar_antrian: daftarAntrian,
  };
  if (bucket && bucket.layarSnap) {
    bucket.layarSnap.set(access.kode, {
      data: payload,
      expiresAt: now + LAYAR_SNAPSHOT_CACHE_TTL_MS,
    });
  }
  return {
    ok: true,
    status: 200,
    nama_warung: payload.nama_warung,
    daftar_antrian: payload.daftar_antrian,
  };
}

function normalizeNoAntrianList(input) {
  const rawArr = Array.isArray(input) ? input : [input];
  const seen = new Set();
  const out = [];
  for (const x of rawArr) {
    const val = String((x && typeof x === 'object') ? (x.no_antrian || '') : (x || '')).trim();
    const key = normalizeNoAntrianKey(val);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

async function hasActiveLayarSocket(env, cleanKode) {
  try {
    if (!env || !env.KEDAI_ROOM || !cleanKode) return false;
    const roomId = env.KEDAI_ROOM.idFromName(cleanKode);
    const stub = env.KEDAI_ROOM.get(roomId);
    const res = await stub.fetch(
      'https://kedai-room.internal/__internal/has-layar?kode=' + encodeURIComponent(cleanKode),
      {
        method: 'GET',
        headers: { 'X-Kedai-Internal': '1' },
      }
    );
    if (!res || !res.ok) return true;
    const data = await res.json().catch(() => null);
    if (!data || typeof data.active !== 'boolean') return true;
    return data.active;
  } catch (_) {
    // Pengaman: bila pemeriksaan gagal, tetap jalankan cara lama agar TV tidak pernah kehilangan siaran.
    return true;
  }
}

async function publishLayarQueueUpdatesNow(env, ctx, kode, noAntrians) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const list = normalizeNoAntrianList(noAntrians);
  if (!cleanKode || !list.length || !env || !env.DB || !env.KEDAI_ROOM) return 0;

  invalidateLayarSnapshotCache(env, cleanKode);
  const access = await checkLayarStatusAccess(env, cleanKode, { requireToken: false });
  if (!access.ok) return 0;

  const hasLayar = await hasActiveLayarSocket(env, cleanKode);
  if (!hasLayar) return 0;

  let sent = 0;
  for (const noAnt of list) {
    const rows = await loadLayarTodayOrders(env, cleanKode, access.tz, noAnt);
    const aggregated = aggregateLayarAntrianRows(rows);
    if (aggregated.length > 0) {
      const entry = aggregated[0];
      broadcastToKedai(
        env,
        ctx,
        cleanKode,
        'status_antrian_updated',
        {
          no_antrian: entry.no_antrian,
          tipe: entry.tipe,
          status_layar: entry.status_layar,
          ts: entry.ts,
        },
        [LAYAR_ROLE]
      );
      sent++;
    } else {
      const tipe = normalizeNoAntrianKey(noAnt).startsWith('T-') ? 'takeaway' : 'dine';
      broadcastToKedai(
        env,
        ctx,
        cleanKode,
        'status_antrian_removed',
        {
          no_antrian: noAnt,
          tipe,
          ts: new Date().toISOString(),
        },
        [LAYAR_ROLE]
      );
      sent++;
    }
  }
  return sent;
}

function broadcastLayarQueueUpdate(env, ctx, kode, noAntrians) {
  const list = normalizeNoAntrianList(noAntrians);
  if (!kode || !list.length || !env || !env.DB || !env.KEDAI_ROOM) return;
  const task = publishLayarQueueUpdatesNow(env, ctx, kode, list).catch(() => 0);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(task);
  }
  return task;
}

export {
  LAYAR_ROLE,
  LAYAR_TICKET_PREFIX,
  LAYAR_TICKET_TTL_SEC,
  LAYAR_SNAPSHOT_CACHE_TTL_MS,
  LAYAR_RL_WINDOW_SEC,
  LAYAR_RL_MAX_PER_MIN,
  LAYAR_ALLOWED_EVENTS,
  normalizeNoAntrianKey,
  deriveTipeOrderFromRow,
  aggregateLayarAntrianRows,
  loadLayarTodayOrders,
  resolveLayarNamaWarung,
  checkLayarRateLimit,
  issueLayarSubscribeTicket,
  getLayarSnapshot,
  publishLayarQueueUpdatesNow,
  broadcastLayarQueueUpdate,
};
