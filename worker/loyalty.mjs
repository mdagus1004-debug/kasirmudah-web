// worker/loyalty.mjs - Pengaturan & perolehan poin loyalitas pelanggan per warung (langkah 1: kumpul poin + cek saldo)
import { isDuplicateConstraintError, makeRowIdSafe } from './helpers.mjs';
import { d1First, d1Run } from './d1.mjs';
import { getShopNegara } from './toko.mjs';

const DEFAULT_LOYALTY_CONFIG = Object.freeze({
  aktif: 0,
  poin_per_nominal: 1,
  nominal_per_unit: 10,
  nilai_tukar_sen: 10,
  min_tukar_poin: 10,
  updated_at: '',
});

function isMissingLoyaltyTableError(err) {
  const msg = String((err && (err.message || err)) || '');
  return /no such table/i.test(msg) && /loyalty_/i.test(msg);
}

function normalizePhone(raw, kodeHp = '') {
  let digits = String(raw ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  const cc = String(kodeHp || '').replace(/\D+/g, '');
  if (cc) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith(cc + '0')) {
      digits = cc + digits.slice(cc.length + 1);
    } else if (digits.startsWith('0')) {
      digits = cc + digits.slice(1);
    }
  }
  if (digits.length < 7 || digits.length > 16) return '';
  return digits;
}

function getLegacyLocalPhoneAlt(phoneNorm, kodeHp) {
  const cc = String(kodeHp || '').replace(/\D+/g, '');
  if (!cc || !phoneNorm || !phoneNorm.startsWith(cc)) return '';
  const rest = phoneNorm.slice(cc.length);
  if (!rest || rest.startsWith('0')) return '';
  return '0' + rest;
}

async function resolveShopKodeHp(env, kode) {
  if (!env?.DB || !kode) return '60';
  try {
    const info = await getShopNegara(env, kode);
    if (info && info.kode_hp) return String(info.kode_hp).replace(/\D+/g, '') || '60';
  } catch (_) {}
  return '60';
}

function formatLoyaltyConfig(row, kode = '') {
  if (!row) {
    return {
      kedai: String(kode || '').trim().toUpperCase(),
      aktif: false,
      poin_per_nominal: DEFAULT_LOYALTY_CONFIG.poin_per_nominal,
      nominal_per_unit: DEFAULT_LOYALTY_CONFIG.nominal_per_unit,
      nilai_tukar_sen: DEFAULT_LOYALTY_CONFIG.nilai_tukar_sen,
      min_tukar_poin: DEFAULT_LOYALTY_CONFIG.min_tukar_poin,
      updated_at: '',
    };
  }
  return {
    kedai: String(row.kedai || kode || '').trim().toUpperCase(),
    aktif: Number(row.aktif) === 1,
    poin_per_nominal: Math.max(1, Math.floor(Number(row.poin_per_nominal) || 1)),
    nominal_per_unit: Math.max(1, Math.floor(Number(row.nominal_per_unit) || 1)),
    nilai_tukar_sen: Math.max(0, Math.floor(Number(row.nilai_tukar_sen) || 0)),
    min_tukar_poin: Math.max(1, Math.floor(Number(row.min_tukar_poin) || 1)),
    updated_at: String(row.updated_at || ''),
  };
}

async function getLoyaltyConfig(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!env?.DB || !cleanKode) return formatLoyaltyConfig(null, cleanKode);
  try {
    const row = await d1First(env, 'loyalty_config', 'SELECT * FROM loyalty_config WHERE kedai = ? LIMIT 1', [cleanKode]);
    return formatLoyaltyConfig(row, cleanKode);
  } catch (err) {
    if (isMissingLoyaltyTableError(err)) return formatLoyaltyConfig(null, cleanKode);
    throw err;
  }
}

async function saveLoyaltyConfig(env, kode, body) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) return { ok: false, status: 400, error: 'Kode kedai wajib diisi.' };

  const existing = await getLoyaltyConfig(env, cleanKode);
  const rawAktif = body?.aktif;
  const aktif = rawAktif === true || rawAktif === 1 || rawAktif === '1' || rawAktif === 'true' ? 1 : 0;

  let nominalPerUnit = existing.nominal_per_unit;
  if (body?.nominal_per_unit !== undefined && body?.nominal_per_unit !== null && String(body.nominal_per_unit).trim() !== '') {
    const parsed = Number(body.nominal_per_unit);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100000000) {
      return { ok: false, status: 400, error: 'Nominal belanja per 1 poin harus angka minimal 1.' };
    }
    nominalPerUnit = Math.floor(parsed);
  }

  let poinPerNominal = existing.poin_per_nominal || 1;
  if (body?.poin_per_nominal !== undefined && body?.poin_per_nominal !== null && String(body.poin_per_nominal).trim() !== '') {
    const parsed = Number(body.poin_per_nominal);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10000) {
      return { ok: false, status: 400, error: 'Poin per nominal harus angka minimal 1.' };
    }
    poinPerNominal = Math.floor(parsed);
  }

  let nilaiTukarSen = existing.nilai_tukar_sen;
  if (body?.nilai_tukar_sen !== undefined && body?.nilai_tukar_sen !== null && String(body.nilai_tukar_sen).trim() !== '') {
    const parsed = Number(body.nilai_tukar_sen);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000000) {
      return { ok: false, status: 400, error: 'Nilai tukar per 1 poin harus angka 0 atau lebih.' };
    }
    nilaiTukarSen = Math.round(parsed);
  } else if (body?.nilai_tukar_unit !== undefined && body?.nilai_tukar_unit !== null && String(body.nilai_tukar_unit).trim() !== '') {
    const parsed = Number(body.nilai_tukar_unit);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000000) {
      return { ok: false, status: 400, error: 'Nilai tukar per 1 poin harus angka 0 atau lebih.' };
    }
    nilaiTukarSen = Math.round(parsed * 100);
  }

  let minTukarPoin = existing.min_tukar_poin || 1;
  if (body?.min_tukar_poin !== undefined && body?.min_tukar_poin !== null && String(body.min_tukar_poin).trim() !== '') {
    const parsed = Number(body.min_tukar_poin);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1000000) {
      return { ok: false, status: 400, error: 'Minimal tukar poin harus angka minimal 1.' };
    }
    minTukarPoin = Math.floor(parsed);
  }

  const now = new Date().toISOString();
  const cfgId = 'loycfg_' + cleanKode;
  await d1Run(
    env,
    `INSERT INTO loyalty_config (id, kedai, aktif, poin_per_nominal, nominal_per_unit, nilai_tukar_sen, min_tukar_poin, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(kedai) DO UPDATE SET
       aktif = excluded.aktif,
       poin_per_nominal = excluded.poin_per_nominal,
       nominal_per_unit = excluded.nominal_per_unit,
       nilai_tukar_sen = excluded.nilai_tukar_sen,
       min_tukar_poin = excluded.min_tukar_poin,
       updated_at = excluded.updated_at`,
    [
      cfgId,
      cleanKode,
      aktif,
      poinPerNominal,
      nominalPerUnit,
      nilaiTukarSen,
      minTukarPoin,
      now,
    ]
  );
  const fresh = await getLoyaltyConfig(env, cleanKode);
  return { ok: true, config: fresh };
}

function hitungPoinEarn(totalSen, cfg) {
  if (!cfg || !cfg.aktif) return 0;
  const sen = Math.max(0, Math.round(Number(totalSen) || 0));
  if (sen <= 0) return 0;
  const poinPer = Math.max(1, Math.floor(Number(cfg.poin_per_nominal) || 1));
  const unitSen = Math.max(1, Math.round((Number(cfg.nominal_per_unit) || 1) * 100));
  return Math.floor((sen * poinPer) / unitSen);
}

function parseRedeemPoin(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '' || Number(raw) === 0) {
    return { ok: true, poin: 0 };
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || Math.floor(num) !== num || num < 0) {
    return { ok: false, status: 400, code: 'LOYALTY_REDEEM_INVALID', error: 'Jumlah poin tukar harus berupa bilangan bulat positif.' };
  }
  return { ok: true, poin: num };
}

function makeRedeemRefKey(kode, txKey) {
  return 'redeem:' + String(kode || '').trim().toUpperCase() + ':' + String(txKey || '').trim();
}

function allocateSenByWeight(items, discountSen) {
  const n = Array.isArray(items) ? items.length : 0;
  if (!n) return [];
  const totalSen = items.reduce((s, it) => s + Math.max(0, Math.round(Number(it && it.totalSen) || 0)), 0);
  const disc = Math.max(0, Math.min(totalSen, Math.round(Number(discountSen) || 0)));
  if (disc <= 0 || totalSen <= 0) return items.map(() => 0);
  if (n === 1) return [disc];

  const shares = items.map((it, idx) => {
    const w = Math.max(0, Math.round(Number(it && it.totalSen) || 0));
    const exact = (disc * w) / totalSen;
    const base = Math.min(w, Math.floor(exact));
    return { idx, w, base, rem: exact - base };
  });
  let used = shares.reduce((s, x) => s + x.base, 0);
  let left = disc - used;
  shares.sort((a, b) => (b.rem - a.rem) || (b.w - a.w) || (a.idx - b.idx));
  for (let i = 0; i < shares.length && left > 0; i++) {
    if (shares[i].base < shares[i].w) {
      shares[i].base += 1;
      left -= 1;
    }
  }
  const out = new Array(n).fill(0);
  for (const s of shares) out[s.idx] = s.base;
  return out;
}

async function validateLoyaltyRedeem(env, kode, { phone, poin, maxDiscountSen = 0, refKey = '' } = {}) {
  const parsed = parseRedeemPoin(poin);
  if (!parsed.ok) return parsed;
  if (parsed.poin <= 0) return { ok: true, skipped: true, poin: 0, potonganSen: 0, potongan: 0 };

  const cleanKode = String(kode || '').trim().toUpperCase();
  const kodeHp = await resolveShopKodeHp(env, cleanKode);
  const phoneNorm = normalizePhone(phone, kodeHp);
  if (!phoneNorm) {
    return { ok: false, status: 400, code: 'LOYALTY_PHONE_REQUIRED', error: 'Nomor HP wajib diisi untuk menukar poin.' };
  }

  let cfg;
  try {
    cfg = await getLoyaltyConfig(env, cleanKode);
  } catch (err) {
    if (isMissingLoyaltyTableError(err)) {
      return { ok: false, status: 400, code: 'LOYALTY_INACTIVE', error: 'Fitur loyalty belum aktif.' };
    }
    throw err;
  }
  if (!cfg.aktif) {
    return { ok: false, status: 400, code: 'LOYALTY_INACTIVE', error: 'Loyalty sedang nonaktif. Tidak dapat menukar poin.' };
  }
  if (!cfg.nilai_tukar_sen || cfg.nilai_tukar_sen <= 0) {
    return { ok: false, status: 400, code: 'LOYALTY_RATE_UNSET', error: 'Nilai tukar poin belum diatur di Pengaturan BOS.' };
  }
  if (parsed.poin < cfg.min_tukar_poin) {
    return { ok: false, status: 400, code: 'LOYALTY_MIN_POIN', error: 'Minimal tukar ' + cfg.min_tukar_poin + ' poin.' };
  }

  let cust;
  try {
    cust = await d1First(
      env,
      'loyalty_customers',
      'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
      [cleanKode, phoneNorm]
    );
    if (!cust) {
      const legacyAlt = getLegacyLocalPhoneAlt(phoneNorm, kodeHp);
      if (legacyAlt) {
        cust = await d1First(
          env,
          'loyalty_customers',
          'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
          [cleanKode, legacyAlt]
        );
      }
    }
  } catch (err) {
    if (isMissingLoyaltyTableError(err)) {
      return { ok: false, status: 409, code: 'LOYALTY_INSUFFICIENT', error: 'Saldo poin tidak cukup.' };
    }
    throw err;
  }
  const saldo = cust ? Math.max(0, Math.floor(Number(cust.poin_saldo) || 0)) : 0;
  if (!cust || saldo < parsed.poin) {
    return {
      ok: false,
      status: 409,
      code: 'LOYALTY_INSUFFICIENT',
      error: 'Saldo poin tidak cukup (saldo: ' + saldo + ', diminta: ' + parsed.poin + ').',
      saldo,
    };
  }

  const maxSen = Math.max(0, Math.round(Number(maxDiscountSen) || 0));
  const rawPotonganSen = parsed.poin * cfg.nilai_tukar_sen;
  const potonganSen = maxSen > 0 ? Math.min(rawPotonganSen, maxSen) : rawPotonganSen;
  if (potonganSen <= 0) {
    return { ok: false, status: 400, code: 'LOYALTY_ZERO_DISCOUNT', error: 'Total tagihan tidak memiliki nilai yang bisa dipotong poin.' };
  }

  return {
    ok: true,
    skipped: false,
    customer_id: String(cust.id),
    phone_norm: phoneNorm,
    nama: String(cust.nama || ''),
    saldo_sebelum: saldo,
    poin: parsed.poin,
    nilai_tukar_sen: cfg.nilai_tukar_sen,
    potonganSen,
    potongan: Math.round(potonganSen) / 100,
    ref_key: refKey || makeRedeemRefKey(cleanKode, Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)),
  };
}

async function claimRedeemPoints(env, kode, { customerId, phoneNorm, poin, refKey, catatan = '' } = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const cleanPoin = Math.max(0, Math.floor(Number(poin) || 0));
  if (!cleanKode || !customerId || cleanPoin <= 0 || !refKey) {
    return { ok: false, status: 400, code: 'LOYALTY_REDEEM_INVALID', error: 'Data penukaran poin tidak lengkap.' };
  }
  const now = new Date().toISOString();

  // Pengurangan atomik terjaga: saldo TIDAK PERNAH bisa minus
  const updRes = await d1Run(
    env,
    'UPDATE loyalty_customers SET poin_saldo = poin_saldo - ?, updated_at = ? WHERE id = ? AND kedai = ? AND poin_saldo >= ?',
    [cleanPoin, now, customerId, cleanKode, cleanPoin]
  );
  if (!updRes || !updRes.meta || Number(updRes.meta.changes) === 0) {
    return {
      ok: false,
      status: 409,
      code: 'LOYALTY_INSUFFICIENT',
      error: 'Saldo poin tidak cukup atau sudah berubah. Silakan cek saldo ulang.',
    };
  }

  const lid = makeRowIdSafe('ll_rdm_' + cleanKode + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
  try {
    await d1Run(
      env,
      "INSERT INTO loyalty_ledger (id, kedai, customer_id, jenis, poin, ref_key, catatan, created_at) VALUES (?, ?, ?, 'redeem', ?, ?, ?, ?)",
      [lid, cleanKode, customerId, -cleanPoin, refKey, String(catatan || '').slice(0, 120), now]
    );
  } catch (err) {
    // Rollback deduction if ledger insert fails (e.g. duplicate ref_key)
    await d1Run(
      env,
      'UPDATE loyalty_customers SET poin_saldo = poin_saldo + ?, updated_at = ? WHERE id = ? AND kedai = ?',
      [cleanPoin, now, customerId, cleanKode]
    ).catch(() => {});
    if (isDuplicateConstraintError(err)) {
      return { ok: false, status: 409, code: 'LOYALTY_REDEEM_DUPLICATE', error: 'Penukaran poin untuk transaksi ini sudah diproses.' };
    }
    throw err;
  }

  const fresh = await d1First(env, 'loyalty_customers', 'SELECT poin_saldo FROM loyalty_customers WHERE id = ? LIMIT 1', [customerId]);
  return {
    ok: true,
    customer_id: String(customerId),
    phone_norm: String(phoneNorm || ''),
    redeemed: cleanPoin,
    saldo: fresh ? Math.max(0, Math.floor(Number(fresh.poin_saldo) || 0)) : 0,
    ref_key: refKey,
    ledger_id: lid,
  };
}

async function rollbackRedeemPoints(env, kode, claim) {
  if (!claim || !claim.ok || !claim.customer_id || !claim.redeemed) return;
  const cleanKode = String(kode || '').trim().toUpperCase();
  const now = new Date().toISOString();
  try {
    const delRes = await d1Run(
      env,
      "DELETE FROM loyalty_ledger WHERE kedai = ? AND ref_key = ? AND jenis = 'redeem'",
      [cleanKode, claim.ref_key]
    );
    if (!delRes || !delRes.meta || Number(delRes.meta.changes) > 0) {
      await d1Run(
        env,
        'UPDATE loyalty_customers SET poin_saldo = poin_saldo + ?, updated_at = ? WHERE id = ? AND kedai = ?',
        [Math.max(0, Math.floor(Number(claim.redeemed) || 0)), now, claim.customer_id, cleanKode]
      );
    }
  } catch (_) {}
}

async function getLoyaltyCustomerByPhone(env, kode, rawPhone) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const kodeHp = await resolveShopKodeHp(env, cleanKode);
  const phoneNorm = normalizePhone(rawPhone, kodeHp);
  if (!phoneNorm) {
    return { ok: false, status: 400, error: 'Nomor HP tidak valid (7–16 digit).' };
  }
  try {
    let row = await d1First(
      env,
      'loyalty_customers',
      'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
      [cleanKode, phoneNorm]
    );
    if (!row) {
      const legacyAlt = getLegacyLocalPhoneAlt(phoneNorm, kodeHp);
      if (legacyAlt) {
        row = await d1First(
          env,
          'loyalty_customers',
          'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
          [cleanKode, legacyAlt]
        );
      }
    }
    if (!row) {
      return {
        ok: true,
        found: false,
        phone_norm: phoneNorm,
        nama: '',
        poin_saldo: 0,
        total_belanja_sen: 0,
        total_kunjungan: 0,
      };
    }
    return {
      ok: true,
      found: true,
      customer_id: String(row.id || ''),
      phone_norm: String(row.phone_norm || phoneNorm),
      nama: String(row.nama || ''),
      poin_saldo: Math.max(0, Math.floor(Number(row.poin_saldo) || 0)),
      total_belanja_sen: Math.max(0, Math.round(Number(row.total_belanja_sen) || 0)),
      total_kunjungan: Math.max(0, Math.floor(Number(row.total_kunjungan) || 0)),
    };
  } catch (err) {
    if (isMissingLoyaltyTableError(err)) {
      return {
        ok: true,
        found: false,
        phone_norm: phoneNorm,
        nama: '',
        poin_saldo: 0,
        total_belanja_sen: 0,
        total_kunjungan: 0,
      };
    }
    throw err;
  }
}

function makeEarnRefKey(kode, orderId) {
  return 'earn:' + String(kode || '').trim().toUpperCase() + ':' + String(orderId || '').trim();
}

function allocatePointsAcrossOrders(items, totalPoin) {
  const n = items.length;
  if (!n) return [];
  const totalSen = items.reduce((s, it) => s + it.totalSen, 0);
  if (totalPoin <= 0 || totalSen <= 0) return items.map(() => 0);
  if (n === 1) return [totalPoin];

  const shares = items.map((it, idx) => {
    const exact = (totalPoin * it.totalSen) / totalSen;
    const base = Math.floor(exact);
    return { idx, base, rem: exact - base };
  });
  let used = shares.reduce((s, x) => s + x.base, 0);
  let left = totalPoin - used;
  shares.sort((a, b) => (b.rem - a.rem) || (a.idx - b.idx));
  for (let i = 0; i < shares.length && left > 0; i++) {
    shares[i].base += 1;
    left -= 1;
  }
  const out = new Array(n).fill(0);
  for (const s of shares) out[s.idx] = s.base;
  return out;
}

async function awardLoyaltyPoints(env, kode, { phone, nama = '', orders = [], source = '' } = {}) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const kodeHp = await resolveShopKodeHp(env, cleanKode);
  const phoneNorm = normalizePhone(phone, kodeHp);
  if (!env?.DB || !cleanKode) return { earned: 0, skipped: true, reason: 'missing_env' };
  if (!phoneNorm) return { earned: 0, skipped: true, reason: 'no_phone' };

  const cleanOrders = [];
  const seenIds = new Set();
  for (const o of (Array.isArray(orders) ? orders : [])) {
    const id = String(o && o.id || '').trim();
    const totalSen = Math.max(0, Math.round(Number(o && o.totalSen) || 0));
    if (!id || seenIds.has(id) || totalSen <= 0) continue;
    seenIds.add(id);
    cleanOrders.push({ id, totalSen });
  }
  if (!cleanOrders.length) return { earned: 0, skipped: true, reason: 'no_orders' };

  try {
    const cfg = await getLoyaltyConfig(env, cleanKode);
    if (!cfg.aktif) return { earned: 0, skipped: true, reason: 'inactive', phone_norm: phoneNorm };

    // Filter order yang belum pernah mendapat catatan earn di loyalty_ledger
    const freshOrders = [];
    let duplicateCount = 0;
    for (const o of cleanOrders) {
      const refKey = makeEarnRefKey(cleanKode, o.id);
      const exists = await d1First(env, 'loyalty_ledger', 'SELECT id FROM loyalty_ledger WHERE ref_key = ? LIMIT 1', [refKey]);
      if (exists) {
        duplicateCount += 1;
      } else {
        freshOrders.push({ ...o, refKey });
      }
    }

    if (!freshOrders.length) {
      const existingCust = await getLoyaltyCustomerByPhone(env, cleanKode, phoneNorm);
      return {
        earned: 0,
        skipped: true,
        duplicate: true,
        duplicate_count: duplicateCount,
        inserted_count: 0,
        phone_norm: phoneNorm,
        saldo: existingCust.ok ? existingCust.poin_saldo : 0,
      };
    }

    const totalNewSen = freshOrders.reduce((s, o) => s + o.totalSen, 0);
    const totalPoin = hitungPoinEarn(totalNewSen, cfg);
    const allocs = allocatePointsAcrossOrders(freshOrders, totalPoin);
    const now = new Date().toISOString();
    const cleanNama = String(nama || '').trim().slice(0, 60);

    // Pastikan pelanggan terdaftar (cek format baru dulu, lalu pakai format lokal lama agar tidak terpecah jadi 2 orang)
    let cust = await d1First(
      env,
      'loyalty_customers',
      'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
      [cleanKode, phoneNorm]
    );
    if (!cust) {
      const legacyAlt = getLegacyLocalPhoneAlt(phoneNorm, kodeHp);
      if (legacyAlt) {
        cust = await d1First(
          env,
          'loyalty_customers',
          'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
          [cleanKode, legacyAlt]
        );
      }
    }
    if (!cust) {
      const custNewId = makeRowIdSafe('lc_' + cleanKode + '_' + phoneNorm);
      await d1Run(
        env,
        'INSERT OR IGNORE INTO loyalty_customers (id, kedai, phone_norm, nama, poin_saldo, total_belanja_sen, total_kunjungan, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?)',
        [custNewId, cleanKode, phoneNorm, cleanNama, now, now]
      );
      cust = await d1First(
        env,
        'loyalty_customers',
        'SELECT * FROM loyalty_customers WHERE kedai = ? AND phone_norm = ? LIMIT 1',
        [cleanKode, phoneNorm]
      );
    }
    if (!cust || !cust.id) {
      return { earned: 0, skipped: true, reason: 'customer_missing', phone_norm: phoneNorm };
    }

    let insertedCount = 0;
    let earnedTotal = 0;
    let spentTotalSen = 0;
    const srcLabel = String(source || '').trim().slice(0, 30);

    for (let i = 0; i < freshOrders.length; i++) {
      const o = freshOrders[i];
      const poin = Math.max(0, Math.floor(allocs[i] || 0));
      const catatan = ('Order ' + o.id + (srcLabel ? ' • ' + srcLabel : '')).slice(0, 120);
      const lid = makeRowIdSafe('ll_' + cleanKode + '_' + o.id.slice(0, 18) + '_' + Date.now().toString(36));
      let inserted = false;
      try {
        const res = await d1Run(
          env,
          "INSERT INTO loyalty_ledger (id, kedai, customer_id, jenis, poin, ref_key, catatan, created_at) VALUES (?, ?, ?, 'earn', ?, ?, ?, ?)",
          [lid, cleanKode, cust.id, poin, o.refKey, catatan, now]
        );
        inserted = !res || !res.meta || Number(res.meta.changes) > 0;
      } catch (insErr) {
        if (isDuplicateConstraintError(insErr)) {
          duplicateCount += 1;
          inserted = false;
        } else {
          throw insErr;
        }
      }
      if (inserted) {
        insertedCount += 1;
        earnedTotal += poin;
        spentTotalSen += o.totalSen;
      }
    }

    if (insertedCount > 0) {
      const nextNama = (cust.nama && String(cust.nama).trim()) ? String(cust.nama) : cleanNama;
      await d1Run(
        env,
        'UPDATE loyalty_customers SET poin_saldo = poin_saldo + ?, total_belanja_sen = total_belanja_sen + ?, total_kunjungan = total_kunjungan + 1, nama = ?, updated_at = ? WHERE id = ? AND kedai = ?',
        [earnedTotal, spentTotalSen, nextNama, now, cust.id, cleanKode]
      );
    }

    const updatedCust = await d1First(
      env,
      'loyalty_customers',
      'SELECT poin_saldo FROM loyalty_customers WHERE id = ? LIMIT 1',
      [cust.id]
    );
    const saldo = updatedCust ? Math.max(0, Math.floor(Number(updatedCust.poin_saldo) || 0)) : Math.max(0, Math.floor(Number(cust.poin_saldo) || 0) + earnedTotal);

    return {
      earned: earnedTotal,
      saldo,
      phone_norm: phoneNorm,
      customer_id: String(cust.id),
      inserted_count: insertedCount,
      duplicate_count: duplicateCount,
      duplicate: insertedCount === 0 && duplicateCount > 0,
      total_belanja_sen: spentTotalSen,
    };
  } catch (err) {
    if (isMissingLoyaltyTableError(err)) {
      return { earned: 0, skipped: true, reason: 'no_table' };
    }
    throw err;
  }
}

export {
  DEFAULT_LOYALTY_CONFIG,
  normalizePhone,
  formatLoyaltyConfig,
  getLoyaltyConfig,
  saveLoyaltyConfig,
  hitungPoinEarn,
  parseRedeemPoin,
  makeRedeemRefKey,
  allocateSenByWeight,
  validateLoyaltyRedeem,
  claimRedeemPoints,
  rollbackRedeemPoints,
  getLoyaltyCustomerByPhone,
  makeEarnRefKey,
  awardLoyaltyPoints,
};
