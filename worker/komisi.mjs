// worker/komisi.mjs - Komisi staf: pengaturan persen per staf, snapshot saat order lunas & rekap BOS
import {
  formatYmdInTz,
  localWallTimeToUtcIso,
  addDaysYmd,
  makeRowIdSafe,
} from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { getShopTimezone } from './toko.mjs';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeKomisiPersen(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, value: 0 };
  }
  const n = Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n)) {
    return { ok: false, error: 'Persen komisi harus berupa angka.' };
  }
  if (n < 0 || n > 100) {
    return { ok: false, error: 'Persen komisi harus antara 0 dan 100.' };
  }
  return { ok: true, value: round2(n) };
}

function hitungKomisiNominal(omzet, persen) {
  const o = Number(omzet);
  const p = Number(persen);
  if (!Number.isFinite(o) || o <= 0 || !Number.isFinite(p) || p <= 0) return 0;
  return round2(o * (p / 100));
}

function stripKomisiFromOrder(row) {
  if (!row || typeof row !== 'object') return row;
  const copy = { ...row };
  delete copy.komisi_staf_id;
  delete copy.komisi_staf;
  delete copy.komisi_persen;
  delete copy.komisi_nominal;
  delete copy.lunas_at;
  return copy;
}

function resolveOrderOmzetForKomisi(order) {
  if (!order || typeof order !== 'object') return 0;
  const tot = Number(order.total);
  if (Number.isFinite(tot) && tot > 0) return round2(tot);
  const harga = Number(order.harga);
  const qty = Number(order.qty);
  if (Number.isFinite(harga) && harga > 0) {
    const q = (Number.isFinite(qty) && qty > 0) ? qty : 1;
    return round2(harga * q);
  }
  return 0;
}

/**
 * Tentukan penerima komisi & snapshot persen saat order dilunaskan:
 * - Pelayan dulu; kalau kosong, baru Kasir.
 * - Kalau staf tidak ditemukan atau komisi_persen = 0, komisi_persen & nominal = 0.
 */
async function resolveKomisiSnapshotForOrder(env, kedai, { pelayan = '', kasir = '', omzet = 0, stafsCache = null } = {}) {
  const pel = String(pelayan || '').trim();
  const kas = String(kasir || '').trim();
  const penerimaNama = pel || kas;
  if (!penerimaNama) {
    return {
      komisi_staf_id: '',
      komisi_staf: '',
      komisi_persen: 0,
      komisi_nominal: 0,
    };
  }

  let matched = null;
  const key = penerimaNama.toLowerCase();
  if (Array.isArray(stafsCache)) {
    matched = stafsCache.find((s) => String(s && s.nama || '').trim().toLowerCase() === key) || null;
  } else if (env && env.DB) {
    try {
      matched = await d1First(
        env,
        'stafs',
        'SELECT id, nama, peran, komisi_persen FROM stafs WHERE kedai = ? AND LOWER(TRIM(nama)) = ? LIMIT 1',
        [kedai, key]
      );
    } catch (_) {
      matched = null;
    }
  }

  const parsedPersen = matched ? normalizeKomisiPersen(matched.komisi_persen) : { ok: true, value: 0 };
  const persen = parsedPersen.ok ? parsedPersen.value : 0;
  const nominal = hitungKomisiNominal(omzet, persen);

  return {
    komisi_staf_id: matched ? String(matched.id || matched.$id || '') : '',
    komisi_staf: matched ? String(matched.nama || penerimaNama).trim() : penerimaNama,
    komisi_persen: persen,
    komisi_nominal: nominal,
  };
}

async function handleKomisiList(env, auth) {
  const stafs = await d1All(
    env,
    'stafs',
    'SELECT id, nama, peran, dapur, komisi_persen FROM stafs WHERE kedai = ? ORDER BY nama ASC',
    [auth.kode]
  );
  return {
    ok: true,
    status: 200,
    stafs: stafs.map((s) => {
      const p = normalizeKomisiPersen(s.komisi_persen);
      return {
        staf_id: String(s.id || s.$id || ''),
        nama_staf: String(s.nama || ''),
        peran: String(s.peran || ''),
        dapur: String(s.dapur || ''),
        komisi_persen: p.ok ? p.value : 0,
      };
    }),
  };
}

async function handleKomisiSave(env, auth, body) {
  const stafId = String(body?.staf_id || '').trim();
  if (!stafId) {
    return { ok: false, status: 400, error: 'Pilih staf terlebih dahulu.' };
  }
  const parsed = normalizeKomisiPersen(body?.komisi_persen ?? body?.persen);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error };
  }
  const staf = await d1First(
    env,
    'stafs',
    'SELECT id, nama, peran, komisi_persen FROM stafs WHERE id = ? AND kedai = ? LIMIT 1',
    [stafId, auth.kode]
  );
  if (!staf) {
    return { ok: false, status: 404, error: 'Staf tidak ditemukan di toko ini.' };
  }
  const oldPersen = normalizeKomisiPersen(staf.komisi_persen).value || 0;
  const nowIso = new Date().toISOString();
  await d1Run(
    env,
    'UPDATE stafs SET komisi_persen = ?, updated_at = ? WHERE id = ? AND kedai = ?',
    [parsed.value, nowIso, stafId, auth.kode]
  );

  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      makeRowIdSafe(),
      auth.kode,
      'KOMISI_UPDATE',
      'Komisi ' + String(staf.nama || '') + ' diubah dari ' + oldPersen + '% menjadi ' + parsed.value + '%',
      String((auth.session && auth.session.nama) || 'BOS'),
      String(oldPersen) + '%',
      String(parsed.value) + '%',
      nowIso,
      nowIso,
    ]
  ).catch(() => {});

  return {
    ok: true,
    status: 200,
    staf: {
      staf_id: String(staf.id || staf.$id || ''),
      nama_staf: String(staf.nama || ''),
      peran: String(staf.peran || ''),
      komisi_persen: parsed.value,
    },
  };
}

async function handleKomisiRekap(env, auth, body) {
  const tz = await getShopTimezone(env, auth.kode);
  const today = formatYmdInTz(new Date(), tz);
  const rawDari = String(body?.dari || '').trim();
  const rawSampai = String(body?.sampai || '').trim();
  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;

  if (rawDari && !ymdRe.test(rawDari)) {
    return { ok: false, status: 400, error: 'Format tanggal dari harus YYYY-MM-DD.' };
  }
  if (rawSampai && !ymdRe.test(rawSampai)) {
    return { ok: false, status: 400, error: 'Format tanggal sampai harus YYYY-MM-DD.' };
  }
  const dari = rawDari || today;
  const sampai = rawSampai || rawDari || today;
  if (dari > sampai) {
    return { ok: false, status: 400, error: 'Tanggal dari tidak boleh lebih besar dari sampai.' };
  }

  const startIso = localWallTimeToUtcIso(dari, 0, 0, 0, 0, tz);
  const endIso = localWallTimeToUtcIso(addDaysYmd(sampai, 1), 0, 0, 0, 0, tz);

  const [stafs, orderRows] = await Promise.all([
    d1All(env, 'stafs', 'SELECT id, nama, peran, komisi_persen FROM stafs WHERE kedai = ? ORDER BY nama ASC', [auth.kode]),
    d1All(
      env,
      'orders',
      `SELECT id, total, harga, qty, status, pelayan, kasir, komisi_staf_id, komisi_staf, komisi_persen, komisi_nominal, lunas_at, created_at
       FROM orders
       WHERE kedai = ?
         AND LOWER(TRIM(status)) = 'selesai'
         AND COALESCE(NULLIF(lunas_at, ''), created_at) >= ?
         AND COALESCE(NULLIF(lunas_at, ''), created_at) < ?
       ORDER BY COALESCE(NULLIF(lunas_at, ''), created_at) DESC`,
      [auth.kode, startIso, endIso]
    ),
  ]);

  const stafById = new Map();
  const stafByName = new Map();
  const groups = new Map();

  for (const s of stafs) {
    const sid = String(s.id || s.$id || '');
    const nama = String(s.nama || '').trim();
    const peran = String(s.peran || '').trim();
    const pNow = normalizeKomisiPersen(s.komisi_persen).value || 0;
    const entry = { staf_id: sid, nama_staf: nama, peran, persen_saat_ini: pNow };
    if (sid) stafById.set(sid, entry);
    if (nama) stafByName.set(nama.toLowerCase(), entry);
    groups.set('id:' + sid, {
      staf_id: sid,
      nama_staf: nama,
      peran,
      persen_saat_ini: pNow,
      jumlah_order: 0,
      omzet: 0,
      komisi_nominal: 0,
      persen_set: new Set(),
      rincian_persen_map: new Map(),
    });
  }

  let totalOmzet = 0;
  let totalKomisi = 0;
  let totalOrder = 0;

  for (const o of orderRows) {
    // Pastikan order batal tidak pernah dihitung
    if (String(o.status || '').trim().toLowerCase() !== 'selesai') continue;
    const omzet = resolveOrderOmzetForKomisi(o);
    const snapId = String(o.komisi_staf_id || '').trim();
    const fallbackNama = String(o.komisi_staf || '').trim() || String(o.pelayan || '').trim() || String(o.kasir || '').trim();
    if (!snapId && !fallbackNama) continue;

    let info = (snapId && stafById.get(snapId)) || (fallbackNama && stafByName.get(fallbackNama.toLowerCase())) || null;
    const gKey = info ? ('id:' + info.staf_id) : ('nm:' + fallbackNama.toLowerCase());
    if (!groups.has(gKey)) {
      groups.set(gKey, {
        staf_id: info ? info.staf_id : snapId,
        nama_staf: info ? info.nama_staf : fallbackNama,
        peran: info ? info.peran : '',
        persen_saat_ini: info ? info.persen_saat_ini : 0,
        jumlah_order: 0,
        omzet: 0,
        komisi_nominal: 0,
        persen_set: new Set(),
        rincian_persen_map: new Map(),
      });
    }
    const g = groups.get(gKey);
    const snapPersen = normalizeKomisiPersen(o.komisi_persen).value || 0;
    const snapNominalRaw = Number(o.komisi_nominal);
    // Gunakan snapshot nominal yang tersimpan saat lunas; jika order lama tanpa snapshot nominal, hitung dari snapshot persen order itu sendiri
    const nominal = (Number.isFinite(snapNominalRaw) && snapNominalRaw > 0)
      ? round2(snapNominalRaw)
      : hitungKomisiNominal(omzet, snapPersen);

    g.jumlah_order += 1;
    g.omzet = round2(g.omzet + omzet);
    g.komisi_nominal = round2(g.komisi_nominal + nominal);
    g.persen_set.add(snapPersen);

    const pKey = String(snapPersen);
    if (!g.rincian_persen_map.has(pKey)) {
      g.rincian_persen_map.set(pKey, { persen: snapPersen, jumlah_order: 0, omzet: 0, komisi_nominal: 0 });
    }
    const rp = g.rincian_persen_map.get(pKey);
    rp.jumlah_order += 1;
    rp.omzet = round2(rp.omzet + omzet);
    rp.komisi_nominal = round2(rp.komisi_nominal + nominal);

    totalOmzet = round2(totalOmzet + omzet);
    totalKomisi = round2(totalKomisi + nominal);
    totalOrder += 1;
  }

  const rekap = Array.from(groups.values())
    .filter((g) => g.jumlah_order > 0 || g.persen_saat_ini > 0)
    .map((g) => {
      const persenList = Array.from(g.persen_set.values()).sort((a, b) => a - b);
      const persenBeragam = persenList.length > 1;
      const persenEfektif = g.omzet > 0
        ? round2((g.komisi_nominal / g.omzet) * 100)
        : g.persen_saat_ini;
      const persenTampil = persenList.length === 1 ? persenList[0] : (persenList.length === 0 ? g.persen_saat_ini : persenEfektif);
      return {
        staf_id: g.staf_id,
        nama_staf: g.nama_staf,
        peran: g.peran,
        jumlah_order: g.jumlah_order,
        omzet: g.omzet,
        persen: persenTampil,
        persen_saat_ini: g.persen_saat_ini,
        persen_beragam: persenBeragam,
        persen_list: persenList,
        rincian_persen: Array.from(g.rincian_persen_map.values()).sort((a, b) => a.persen - b.persen),
        komisi_nominal: g.komisi_nominal,
      };
    })
    .sort((a, b) => (b.komisi_nominal - a.komisi_nominal) || (b.omzet - a.omzet) || a.nama_staf.localeCompare(b.nama_staf));

  return {
    ok: true,
    status: 200,
    dari,
    sampai,
    tz,
    total_order: totalOrder,
    total_omzet: totalOmzet,
    total_komisi: totalKomisi,
    rekap,
  };
}

export {
  normalizeKomisiPersen,
  hitungKomisiNominal,
  stripKomisiFromOrder,
  resolveOrderOmzetForKomisi,
  resolveKomisiSnapshotForOrder,
  handleKomisiList,
  handleKomisiSave,
  handleKomisiRekap,
};
