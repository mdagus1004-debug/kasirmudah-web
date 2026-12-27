// worker/layar.mjs - Peran baca-saja 'layar', agregasi antrean sisi server, snapshot ringkas, dan siaran aman untuk Layar Status Pesanan
import { formatYmdInTz, localWallTimeToUtcIso, getFriendlyErrorMessage } from './helpers.mjs';
import { d1All, d1First } from './d1.mjs';
import { checkLayarStatusAccess } from './lisensi.mjs';
import { parseOrderMetaServer } from './pesanan.mjs';
import { broadcastToKedai } from './realtime.mjs';

const LAYAR_ROLE = 'layar';
const LAYAR_TICKET_PREFIX = 'layar_ticket:';
const LAYAR_TICKET_TTL_SEC = 60;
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

async function issueLayarSubscribeTicket(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) {
    return { ok: false, status: 400, code: 'KODE_WAJIB', error: 'kode_warung wajib diisi.' };
  }
  const access = await checkLayarStatusAccess(env, cleanKode);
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
    expiresAt: Date.now() + LAYAR_TICKET_TTL_SEC * 1000,
  };
  await env.ADMIN_KV.put(LAYAR_TICKET_PREFIX + ticket, JSON.stringify(ticketRec), {
    expirationTtl: LAYAR_TICKET_TTL_SEC,
  });
  return { ok: true, status: 200, ticket, role: LAYAR_ROLE, kode: access.kode };
}

async function getLayarSnapshot(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) {
    return { ok: false, status: 400, code: 'KODE_WAJIB', error: 'kode_warung wajib diisi.' };
  }
  const access = await checkLayarStatusAccess(env, cleanKode);
  if (!access.ok) {
    return { ok: false, status: access.status, code: access.code, error: access.error };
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
  return {
    ok: true,
    status: 200,
    nama_warung: namaWarung,
    daftar_antrian: daftarAntrian,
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

async function publishLayarQueueUpdatesNow(env, ctx, kode, noAntrians) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const list = normalizeNoAntrianList(noAntrians);
  if (!cleanKode || !list.length || !env || !env.DB || !env.KEDAI_ROOM) return 0;

  const access = await checkLayarStatusAccess(env, cleanKode);
  if (!access.ok) return 0;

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
  LAYAR_ALLOWED_EVENTS,
  normalizeNoAntrianKey,
  deriveTipeOrderFromRow,
  aggregateLayarAntrianRows,
  loadLayarTodayOrders,
  resolveLayarNamaWarung,
  issueLayarSubscribeTicket,
  getLayarSnapshot,
  publishLayarQueueUpdatesNow,
  broadcastLayarQueueUpdate,
};
