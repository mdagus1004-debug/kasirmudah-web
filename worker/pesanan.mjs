// worker/pesanan.mjs - Order metadata parsing, tax/service calculation, and server-side order pricing extracted from worker.mjs
import { ALL_SHOP_ROLES, parseJsonSafe, roundSen } from './helpers.mjs';
import { parseMenuVarianListServer } from './menu.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { broadcastToKedai } from './realtime.mjs';
import { getMetodeNonTunaiForNegara, isPaymentMethodAllowedForNegara } from './toko.mjs';

const ORDER_TOTAL_TOLERANCE = 0.01;
const MIXED_PAYMENT_METHODS = ['Tunai', 'QRIS', 'DuitNow', 'Transfer'];

function parseOrderMetaServer(rawItems) {
  if (!rawItems) return {};
  const obj = typeof rawItems === 'object' ? rawItems : parseJsonSafe(rawItems, null);
  if (!obj || typeof obj !== 'object') return {};
  const out = {};
  if (obj.c) out.c = String(obj.c).trim().slice(0, 120);
  if (obj.v) out.v = String(obj.v).trim().slice(0, 50);
  if (obj.tip === 'takeaway' || obj.tip === 'dine') out.tip = obj.tip;
  if (obj.src) out.src = String(obj.src).trim().slice(0, 20);
  if (obj.pay) out.pay = String(obj.pay).trim().slice(0, 30);
  if (obj.g !== undefined && obj.g !== null) {
    const g = String(obj.g).trim().slice(0, 40);
    if (g) out.g = g;
  }
  if (obj.hp !== undefined && obj.hp !== null) {
    const hp = String(obj.hp).replace(/\D+/g, '').slice(0, 16);
    if (hp.length >= 7) out.hp = hp;
  }
  return out;
}

function getLabelPajakServer(cfg, currency) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  if (c.mode === 'id') return 'Pajak Restoran';
  if (c.mode === 'ms') return 'SST';
  if (c.mode === 'custom' && c.labelCustom) return String(c.labelCustom).trim().slice(0, 20);
  const cur = String(currency || '').trim().toUpperCase();
  if (cur === 'IDR' || cur === 'RP') return 'Pajak Restoran';
  if (cur === 'MYR' || cur === 'RM') return 'SST';
  return 'Tax';
}

function hitungPajakDanServiceServer(subtotalSetelahDiskon, cfg, tipeOrder, currency) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const sub = Math.max(0, Number(subtotalSetelahDiskon) || 0);
  let svcPct = Math.max(0, Number(c.servicePersen) || 0);
  if (c.serviceHanyaDineIn && tipeOrder === 'takeaway') svcPct = 0;
  const taxPct = Math.max(0, Number(c.pajakPersen) || 0);
  const label = getLabelPajakServer(c, currency);
  const serviceNilai = roundSen(sub * (svcPct / 100));
  let pajakNilai = 0;
  let totalAkhir = sub + serviceNilai;
  if (taxPct > 0) {
    if (c.termasukPajak) {
      pajakNilai = roundSen(totalAkhir - (totalAkhir / (1 + taxPct / 100)));
    } else {
      pajakNilai = roundSen(totalAkhir * (taxPct / 100));
      totalAkhir = roundSen(totalAkhir + pajakNilai);
    }
  } else {
    totalAkhir = roundSen(totalAkhir);
  }
  return {
    servicePersen: svcPct,
    serviceNilai,
    pajakPersen: taxPct,
    pajakLabel: label,
    pajakNilai,
    termasukPajak: !!c.termasukPajak,
    totalAkhir,
  };
}

function computeServerOrderPricing({ menuRow, qty, itemsStr, meja, pajakCfg, menuOpsiMap, currency }) {
  const safeQty = Math.max(1, parseInt(qty, 10) || 1);
  const basePrice = Math.max(0, Number(menuRow && menuRow.harga) || 0);
  const discPersen = Math.min(100, Math.max(0, Number(menuRow && menuRow.diskon) || 0));
  const hargaSetelahDiskonMenu = roundSen((basePrice * (100 - discPersen)) / 100);

  const meta = parseOrderMetaServer(itemsStr);
  let extraHarga = 0;
  if (meta.v && menuOpsiMap && typeof menuOpsiMap === 'object') {
    const menuKey = menuRow && menuRow.id ? String(menuRow.id) : '';
    const rawList = menuKey ? menuOpsiMap[menuKey] : undefined;
    const list = parseMenuVarianListServer(rawList);
    const wanted = meta.v.trim().toLowerCase();
    const exactMatch = list.find((item) => item.nama.toLowerCase() === wanted);
    if (exactMatch) {
      extraHarga = exactMatch.tambah;
    } else if (wanted.includes(',')) {
      const parts = wanted.split(',').map((p) => p.trim()).filter(Boolean);
      const seenNames = new Set();
      let sum = 0;
      for (const part of parts) {
        if (seenNames.has(part)) continue;
        const matched = list.find((item) => item.nama.toLowerCase() === part);
        if (matched) {
          seenNames.add(part);
          sum += Number(matched.tambah) || 0;
        }
      }
      extraHarga = roundSen(sum);
    }
  }

  const hargaAsliUnit = roundSen(basePrice + extraHarga);
  const hargaUnit = roundSen(hargaSetelahDiskonMenu + extraHarga);
  const subtotal = roundSen(hargaUnit * safeQty);
  const tipeOrder = meta.tip === 'takeaway' || /^(take\s*away|bungkus)$/i.test(String(meja || '').trim())
    ? 'takeaway'
    : 'dine';
  const tax = hitungPajakDanServiceServer(subtotal, pajakCfg, tipeOrder, currency);

  return {
    basePrice,
    discPersen,
    extraHarga,
    hargaSetelahDiskonMenu,
    hargaAsliUnit,
    hargaUnit,
    qty: safeQty,
    subtotal,
    tipeOrder,
    servicePersen: tax.servicePersen,
    serviceNilai: tax.serviceNilai,
    pajakPersen: tax.pajakPersen,
    pajakLabel: tax.pajakLabel,
    pajakNilai: tax.pajakNilai,
    termasukPajak: tax.termasukPajak,
    totalDenganPajak: tax.totalAkhir,
  };
}

function extractVariantBahanNeedsServer({ menuId, qty, varianStr, menuOpsiMap }) {
  const rawV = String(varianStr || '').trim();
  const menuKey = String(menuId || '').trim();
  if (!rawV || !menuKey || !menuOpsiMap || typeof menuOpsiMap !== 'object') return [];
  if (!Object.prototype.hasOwnProperty.call(menuOpsiMap, menuKey)) return [];
  const safeQty = Math.max(1, parseInt(qty, 10) || 1);
  const list = parseMenuVarianListServer(menuOpsiMap[menuKey]);
  if (!list.length) return [];
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const wantedNorm = norm(rawV);
  const matchedVars = [];
  const exact = list.find((item) => norm(item.nama) === wantedNorm);
  if (exact) {
    matchedVars.push(exact);
  } else {
    const parts = rawV.split(',').map((p) => norm(p)).filter(Boolean);
    const seen = new Set();
    for (const part of parts) {
      if (seen.has(part)) continue;
      const found = list.find((item) => norm(item.nama) === part);
      if (found) {
        seen.add(part);
        matchedVars.push(found);
      }
    }
  }
  const out = [];
  for (const v of matchedVars) {
    if (!Array.isArray(v.bahan_list) || !v.bahan_list.length) continue;
    for (const b of v.bahan_list) {
      if (!b || !b.nama) continue;
      const qtyPer = Number(b.qty) || 0;
      if (!Number.isFinite(qtyPer) || qtyPer <= 0) continue;
      out.push({
        bahan_id: b.bahan_id ? String(b.bahan_id).trim() : '',
        nama: String(b.nama).trim(),
        qtyPer,
        qtyTotal: qtyPer * safeQty,
        satuan: String(b.satuan || '').trim(),
        varianNama: String(v.nama || '').trim(),
      });
    }
  }
  return out;
}

function isExactSen(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
  return Math.round(na * 100) === Math.round(nb * 100);
}

function mergeOrderMetaPreservingPricing(existingItemsStr, incomingItemsStr) {
  const origMeta = parseOrderMetaServer(existingItemsStr);
  const incMeta = parseOrderMetaServer(incomingItemsStr);
  const merged = { ...origMeta };
  if (incMeta.c !== undefined) merged.c = incMeta.c;
  else if (incomingItemsStr !== undefined && incMeta.c === undefined) delete merged.c;
  if (incMeta.g !== undefined) merged.g = incMeta.g;
  if (incMeta.src !== undefined && !origMeta.src) merged.src = incMeta.src;
  if (incMeta.pay !== undefined) merged.pay = incMeta.pay;
  if (incMeta.tip === 'takeaway' || incMeta.tip === 'dine') merged.tip = incMeta.tip;
  if (origMeta.hp) merged.hp = origMeta.hp;
  else if (incMeta.hp) merged.hp = incMeta.hp;
  // Snapshot varian (v) selalu dipertahankan agar harga tambahan varian tidak bisa dihapus dari client
  if (origMeta.v) merged.v = origMeta.v;
  else delete merged.v;
  if (!Object.keys(merged).length) return '';
  return JSON.stringify(merged).slice(0, 255);
}

function computeSnapshotOrderPricing({
  existing,
  qtyOverride,
  diskonOverride,
  diskonManualOverride,
  mejaOverride,
  itemsOverride,
  pajakCfg,
  currency,
}) {
  const safeQty = qtyOverride !== undefined
    ? Math.max(1, parseInt(qtyOverride, 10) || 1)
    : Math.max(1, parseInt(existing && existing.qty, 10) || 1);
  const origDiscPersen = Math.min(100, Math.max(0, Math.floor(Number(existing && existing.diskon) || 0)));
  const snapHargaUnit = roundSen(Math.max(0, Number(existing && existing.harga) || 0));
  const rawHargaAsli = Number(existing && existing.harga_asli) || 0;
  const snapHargaAsli = rawHargaAsli > 0
    ? roundSen(rawHargaAsli)
    : (origDiscPersen > 0 && origDiscPersen < 100
      ? roundSen(snapHargaUnit / (1 - origDiscPersen / 100))
      : snapHargaUnit);

  let discPersen = origDiscPersen;
  let hargaUnit = snapHargaUnit;
  let diskonPersenChanged = false;
  if (diskonOverride !== undefined && Number.isFinite(Number(diskonOverride))) {
    const nextDisc = Math.min(100, Math.max(0, Math.floor(Number(diskonOverride))));
    if (nextDisc !== origDiscPersen) {
      discPersen = nextDisc;
      diskonPersenChanged = true;
      hargaUnit = roundSen((snapHargaAsli * (100 - nextDisc)) / 100);
    }
  }

  const subtotal = roundSen(hargaUnit * safeQty);
  const rawDiskonManual = (diskonManualOverride !== undefined && diskonManualOverride !== null && String(diskonManualOverride).trim() !== '')
    ? Number(diskonManualOverride)
    : 0;
  const diskonManual = Number.isFinite(rawDiskonManual) ? roundSen(Math.max(0, rawDiskonManual)) : 0;
  const diskonManualExceeds = diskonManual > subtotal + 1e-9;
  const diskonManualCapped = Math.min(subtotal, diskonManual);
  const subtotalSetelahDiskon = roundSen(Math.max(0, subtotal - diskonManualCapped));

  const itemsForMeta = itemsOverride !== undefined ? itemsOverride : (existing && existing.items);
  const meta = parseOrderMetaServer(itemsForMeta);
  const mejaStr = String(mejaOverride !== undefined ? mejaOverride : (existing && existing.meja) || '').trim();
  const isSaluranOrder = Boolean(existing && String(existing.saluran || '').trim());
  const tipeOrder = isSaluranOrder || meta.tip === 'takeaway' || /^(take\s*away|bungkus)$/i.test(mejaStr)
    ? 'takeaway'
    : 'dine';
  const tax = hitungPajakDanServiceServer(subtotalSetelahDiskon, pajakCfg, tipeOrder, currency);

  return {
    snapHargaUnit,
    snapHargaAsli,
    origDiscPersen,
    discPersen,
    diskonPersenChanged,
    hargaUnit,
    qty: safeQty,
    subtotal,
    diskonManual: diskonManualCapped,
    diskonManualRaw: diskonManual,
    diskonManualExceeds,
    subtotalSetelahDiskon,
    tipeOrder,
    servicePersen: tax.servicePersen,
    serviceNilai: tax.serviceNilai,
    pajakPersen: tax.pajakPersen,
    pajakLabel: tax.pajakLabel,
    pajakNilai: tax.pajakNilai,
    termasukPajak: tax.termasukPajak,
    totalDenganPajak: tax.totalAkhir,
  };
}

function broadcastOrderUpdates(env, ctx, kode, orders, roles = ALL_SHOP_ROLES) {
  if (!Array.isArray(orders) || !orders.length) return 0;
  const dedupedMap = new Map();
  for (const row of orders) {
    if (!row || typeof row !== 'object') continue;
    const id = row.$id || row.id || '';
    if (!id) continue;
    dedupedMap.set(id, row);
  }
  const deduped = Array.from(dedupedMap.values());
  if (!deduped.length) return 0;
  if (deduped.length === 1) {
    broadcastToKedai(env, ctx, kode, 'order_updated', deduped[0], roles);
    return 1;
  }
  broadcastToKedai(env, ctx, kode, 'order_batch_updated', { orders: deduped }, roles);
  return deduped.length;
}

function normalizePaymentMethodName(raw, negaraKode = '') {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'tunai' || s === 'cash') return 'Tunai';
  if (s === 'qris') return 'QRIS';
  if (s === 'duitnow' || s === 'duit now') return 'DuitNow';
  if (s === 'qr') {
    const own = negaraKode ? getMetodeNonTunaiForNegara(negaraKode) : '';
    return own || 'QRIS';
  }
  if (s === 'transfer' || s === 'bank') return 'Transfer';
  return '';
}

function normalizeMixedPaymentParts(rawParts, opts = {}) {
  if (!Array.isArray(rawParts) || !rawParts.length) {
    return { ok: false, code: 'PAYMENT_PARTS_INVALID', error: 'Rincian pembayaran campur wajib diisi.' };
  }
  const negaraKode = String((opts && opts.negaraKode) || '').trim().toUpperCase();
  const nonTunaiNeg = negaraKode ? getMetodeNonTunaiForNegara(negaraKode) : '';
  const mergedMap = new Map();
  const orderKeys = [];
  let totalSen = 0;
  for (let i = 0; i < rawParts.length; i++) {
    const row = rawParts[i];
    if (!row || typeof row !== 'object') {
      return { ok: false, code: 'PAYMENT_PARTS_INVALID', error: 'Format baris pembayaran campur tidak valid.' };
    }
    const rawMetode = row.metode || row.method || row.bayar;
    const metode = normalizePaymentMethodName(rawMetode, negaraKode);
    if (!metode) {
      if (negaraKode && !isPaymentMethodAllowedForNegara(rawMetode, negaraKode)) {
        return {
          ok: false,
          code: 'METODE_BAYAR_NEGARA_MISMATCH',
          error: 'Metode bayar tidak tersedia untuk negara warung ini (' + negaraKode + ').',
        };
      }
      const allowedTxt = nonTunaiNeg ? ('Tunai, ' + nonTunaiNeg + ', atau Transfer') : 'Tunai, QRIS, DuitNow, atau Transfer';
      return { ok: false, code: 'PAYMENT_PARTS_INVALID', error: 'Metode bayar hanya boleh ' + allowedTxt + '.' };
    }
    if (negaraKode && !isPaymentMethodAllowedForNegara(metode, negaraKode)) {
      return {
        ok: false,
        code: 'METODE_BAYAR_NEGARA_MISMATCH',
        error: 'Metode bayar "' + metode + '" tidak tersedia untuk negara warung ini (' + negaraKode + '). Gunakan ' + (nonTunaiNeg || 'metode negara Anda') + '.',
      };
    }
    let amountSen = 0;
    if (row.amount_sen !== undefined && row.amount_sen !== null && String(row.amount_sen).trim() !== '') {
      const numSen = Number(row.amount_sen);
      if (!Number.isFinite(numSen) || Math.floor(numSen) !== numSen || numSen <= 0) {
        return { ok: false, code: 'PAYMENT_PARTS_INVALID', error: 'Nominal setiap baris bayar campur harus lebih dari 0.' };
      }
      amountSen = numSen;
    } else {
      const rawVal = row.amount !== undefined ? row.amount : row.nominal;
      const numVal = Number(rawVal);
      if (!Number.isFinite(numVal) || numVal <= 0) {
        return { ok: false, code: 'PAYMENT_PARTS_INVALID', error: 'Nominal setiap baris bayar campur harus lebih dari 0.' };
      }
      amountSen = Math.round(numVal * 100);
      if (amountSen <= 0) {
        return { ok: false, code: 'PAYMENT_PARTS_INVALID', error: 'Nominal setiap baris bayar campur harus lebih dari 0.' };
      }
    }
    totalSen += amountSen;
    if (!mergedMap.has(metode)) {
      mergedMap.set(metode, amountSen);
      orderKeys.push(metode);
    } else {
      mergedMap.set(metode, mergedMap.get(metode) + amountSen);
    }
  }
  const parts = orderKeys.map((metode) => {
    const amountSen = mergedMap.get(metode);
    return { metode, amount_sen: amountSen, amount: roundSen(amountSen / 100) };
  });
  return { ok: true, parts, totalSen, total: roundSen(totalSen / 100) };
}

function allocatePaymentPartsToOrders(orderTargets, parts) {
  const safeOrders = Array.isArray(orderTargets) ? orderTargets : [];
  const safeParts = Array.isArray(parts) ? parts : [];
  let sumOrdersSen = 0;
  for (const o of safeOrders) sumOrdersSen += Math.max(0, Math.round(Number(o.totalSen) || 0));
  let sumPartsSen = 0;
  for (const p of safeParts) sumPartsSen += Math.max(0, Math.round(Number(p.amount_sen) || 0));
  if (sumOrdersSen !== sumPartsSen) {
    return {
      ok: false,
      code: 'PAYMENT_PARTS_MISMATCH',
      error: 'Total bayar campur harus sama persis dengan total tagihan.',
      serverTotalSen: sumOrdersSen,
      clientTotalSen: sumPartsSen,
    };
  }
  const allocated = [];
  const pool = safeParts.map((p) => ({ metode: p.metode, rem: Math.round(Number(p.amount_sen) || 0) }));
  let pIdx = 0;
  for (const o of safeOrders) {
    let need = Math.round(Number(o.totalSen) || 0);
    const oParts = [];
    while (need > 0 && pIdx < pool.length) {
      if (pool[pIdx].rem <= 0) { pIdx++; continue; }
      const take = Math.min(need, pool[pIdx].rem);
      if (take > 0) {
        oParts.push({ order_id: o.id, metode: pool[pIdx].metode, amount_sen: take, amount: roundSen(take / 100) });
        pool[pIdx].rem -= take;
        need -= take;
      }
      if (pool[pIdx].rem <= 0) pIdx++;
    }
    allocated.push({ order_id: o.id, parts: oParts });
  }
  return { ok: true, allocations: allocated, totalSen: sumOrdersSen };
}

async function attachPaymentPartsToOrders(env, kode, rows) {
  if (!env || !env.DB || !Array.isArray(rows) || !rows.length) return rows;
  const campurIds = [];
  for (const r of rows) {
    if (r && String(r.bayar || '').trim().toLowerCase() === 'campur' && r.id) {
      campurIds.push(String(r.id));
    }
  }
  if (!campurIds.length) return rows;
  const byOrder = new Map();
  const chunkSize = 80;
  for (let i = 0; i < campurIds.length; i += chunkSize) {
    const chunk = campurIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(', ');
    const ppRows = await d1All(
      env,
      'payment_parts',
      `SELECT id, order_id, metode, amount_sen, payment_ref, created_at FROM payment_parts WHERE kedai = ? AND order_id IN (${placeholders}) ORDER BY created_at ASC, id ASC`,
      [kode, ...chunk]
    );
    for (const pp of ppRows) {
      const oid = String(pp.order_id || '');
      if (!oid) continue;
      if (!byOrder.has(oid)) byOrder.set(oid, []);
      const amtSen = Math.round(Number(pp.amount_sen) || 0);
      byOrder.get(oid).push({
        id: pp.id,
        order_id: oid,
        metode: normalizePaymentMethodName(pp.metode) || String(pp.metode || ''),
        amount_sen: amtSen,
        amount: roundSen(amtSen / 100),
        payment_ref: String(pp.payment_ref || ''),
        created_at: pp.created_at || '',
      });
    }
  }
  return rows.map((r) => {
    const oid = String((r && r.id) || '');
    if (oid && byOrder.has(oid)) {
      return { ...r, payment_parts: byOrder.get(oid) };
    }
    return r;
  });
}

function computePaymentBreakdownForOrders(orders) {
  const totalsSen = { Tunai: 0, QRIS: 0, DuitNow: 0, Transfer: 0 };
  const extraSen = {};
  let totalSen = 0;
  for (const o of (Array.isArray(orders) ? orders : [])) {
    if (!o || String(o.status || '').toLowerCase() !== 'selesai') continue;
    const ordTotalSen = Math.round((Number(o.total) || 0) * 100);
    totalSen += ordTotalSen;
    const isCampur = String(o.bayar || '').trim().toLowerCase() === 'campur';
    if (isCampur && Array.isArray(o.payment_parts) && o.payment_parts.length > 0) {
      for (const pp of o.payment_parts) {
        const m = normalizePaymentMethodName(pp.metode) || String(pp.metode || 'Tunai');
        const amtSen = pp.amount_sen !== undefined
          ? Math.round(Number(pp.amount_sen) || 0)
          : Math.round((Number(pp.amount) || 0) * 100);
        if (amtSen <= 0) continue;
        if (Object.prototype.hasOwnProperty.call(totalsSen, m)) totalsSen[m] += amtSen;
        else extraSen[m] = (extraSen[m] || 0) + amtSen;
      }
    } else {
      const m = normalizePaymentMethodName(o.bayar) || (String(o.bayar || '').trim() || 'Tunai');
      if (Object.prototype.hasOwnProperty.call(totalsSen, m)) totalsSen[m] += ordTotalSen;
      else extraSen[m] = (extraSen[m] || 0) + ordTotalSen;
    }
  }
  const byMetode = {
    Tunai: roundSen(totalsSen.Tunai / 100),
    QRIS: roundSen(totalsSen.QRIS / 100),
    Transfer: roundSen(totalsSen.Transfer / 100),
  };
  if (totalsSen.DuitNow > 0) {
    byMetode.DuitNow = roundSen(totalsSen.DuitNow / 100);
  }
  for (const [k, v] of Object.entries(extraSen)) {
    byMetode[k] = roundSen(v / 100);
  }
  return {
    tunai: byMetode.Tunai,
    qris: byMetode.QRIS,
    duitnow: roundSen(totalsSen.DuitNow / 100),
    transfer: byMetode.Transfer,
    total: roundSen(totalSen / 100),
    byMetode,
  };
}

function parseTableGroupRow(row) {
  if (!row || typeof row !== 'object') return null;
  const parsed = parseJsonSafe(row.meja_list_json, []);
  const mejaList = Array.isArray(parsed)
    ? Array.from(new Set(parsed.map((m) => String(m || '').trim()).filter(Boolean)))
    : [];
  return {
    id: String(row.id || ''),
    kedai: String(row.kedai || ''),
    nama_grup: String(row.nama_grup || ''),
    meja_utama: String(row.meja_utama || (mejaList[0] || '')),
    meja_list: mejaList,
    meja_list_json: JSON.stringify(mejaList),
    aktif: Number(row.aktif) === 1 ? 1 : 0,
    dibuat_oleh: String(row.dibuat_oleh || ''),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

async function listActiveTableGroups(env, kode) {
  if (!env || !env.DB || !kode) return [];
  const rows = await d1All(
    env,
    'table_groups',
    'SELECT * FROM table_groups WHERE kedai = ? AND aktif = 1 ORDER BY created_at ASC, id ASC',
    [kode]
  );
  return rows.map(parseTableGroupRow).filter(Boolean);
}

async function dissolveEmptyTableGroups(env, ctx, kode, touchedMejas = []) {
  if (!env || !env.DB || !kode) return [];
  let activeGroups = [];
  try {
    activeGroups = await listActiveTableGroups(env, kode);
  } catch (err) {
    const msg = String((err && err.message) || err || '').toLowerCase();
    if (msg.includes('no such table') || msg.includes('table_groups')) return [];
    return [];
  }
  if (!activeGroups.length) return [];
  const touchedSet = new Set(
    (Array.isArray(touchedMejas) ? touchedMejas : [])
      .map((m) => String(m || '').trim())
      .filter(Boolean)
  );
  const candidates = touchedSet.size > 0
    ? activeGroups.filter((g) => g.meja_list.some((m) => touchedSet.has(m)))
    : activeGroups;
  const dissolved = [];
  const now = new Date().toISOString();
  for (const grp of candidates) {
    if (!grp.meja_list.length) continue;
    const placeholders = grp.meja_list.map(() => '?').join(', ');
    const cntRow = await d1First(
      env,
      'orders',
      `SELECT COUNT(*) AS cnt FROM orders WHERE kedai = ? AND meja IN (${placeholders}) AND status NOT IN ('selesai', 'batal', 'tunggu')`,
      [kode, ...grp.meja_list]
    );
    const activeCount = Number(cntRow && cntRow.cnt) || 0;
    if (activeCount === 0) {
      const updRes = await d1Run(
        env,
        'UPDATE table_groups SET aktif = 0, updated_at = ? WHERE id = ? AND kedai = ? AND aktif = 1',
        [now, grp.id, kode]
      );
      if (updRes && updRes.meta && Number(updRes.meta.changes) > 0) {
        const nextRow = { ...grp, aktif: 0, updated_at: now };
        dissolved.push(nextRow);
        broadcastToKedai(env, ctx, kode, 'table_group_updated', nextRow, ALL_SHOP_ROLES);
      }
    }
  }
  return dissolved;
}

const ALASAN_BATAL_LIST = [
  'Salah pesan',
  'Pelanggan batal',
  'Bahan habis',
  'Salah input',
  'Lainnya',
];

function normalisasiAlasanBatal(rawSebab, rawLain = '') {
  const s = String(rawSebab ?? '').trim().replace(/\s+/g, ' ');
  const detail = String(rawLain ?? '').trim().replace(/\s+/g, ' ');
  if (!s) {
    return {
      ok: false,
      code: 'SEBAB_BATAL_REQUIRED',
      error: 'Alasan batal wajib dipilih: ' + ALASAN_BATAL_LIST.join(', ') + '.',
    };
  }
  const lower = s.toLowerCase();
  if (lower === 'lainnya') {
    if (!detail) {
      return {
        ok: false,
        code: 'SEBAB_BATAL_REQUIRED',
        error: 'Untuk alasan "Lainnya", wajib tuliskan keterangan pembatalan.',
      };
    }
    return { ok: true, sebab: ('Lainnya: ' + detail).slice(0, 160), kategori: 'Lainnya' };
  }
  if (lower.startsWith('lainnya:')) {
    const custom = s.slice('lainnya:'.length).trim() || detail;
    if (!custom) {
      return {
        ok: false,
        code: 'SEBAB_BATAL_REQUIRED',
        error: 'Untuk alasan "Lainnya", wajib tuliskan keterangan pembatalan.',
      };
    }
    return { ok: true, sebab: ('Lainnya: ' + custom).slice(0, 160), kategori: 'Lainnya' };
  }
  const matched = ALASAN_BATAL_LIST.find((item) => item !== 'Lainnya' && item.toLowerCase() === lower);
  if (matched) {
    return { ok: true, sebab: matched, kategori: matched };
  }
  return {
    ok: false,
    code: 'SEBAB_BATAL_INVALID',
    error: 'Alasan batal tidak valid. Pilih salah satu: ' + ALASAN_BATAL_LIST.join(', ') + '.',
  };
}

export {
  ORDER_TOTAL_TOLERANCE,
  MIXED_PAYMENT_METHODS,
  ALASAN_BATAL_LIST,
  normalisasiAlasanBatal,
  isExactSen,
  parseOrderMetaServer,
  mergeOrderMetaPreservingPricing,
  getLabelPajakServer,
  hitungPajakDanServiceServer,
  computeServerOrderPricing,
  computeSnapshotOrderPricing,
  broadcastOrderUpdates,
  normalizePaymentMethodName,
  normalizeMixedPaymentParts,
  allocatePaymentPartsToOrders,
  attachPaymentPartsToOrders,
  computePaymentBreakdownForOrders,
  parseTableGroupRow,
  listActiveTableGroups,
  dissolveEmptyTableGroups,
  extractVariantBahanNeedsServer,
};
