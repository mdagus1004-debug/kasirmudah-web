// worker/pesanan.mjs - Order metadata parsing, tax/service calculation, and server-side order pricing extracted from worker.mjs
import { ALL_SHOP_ROLES, parseJsonSafe, roundSen } from './helpers.mjs';
import { parseMenuVarianListServer } from './menu.mjs';
import { broadcastToKedai } from './realtime.mjs';

const ORDER_TOTAL_TOLERANCE = 0.01;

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
  return out;
}

function getLabelPajakServer(cfg, currency) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  if (c.mode === 'id') return 'PPN';
  if (c.mode === 'ms') return 'SST';
  if (c.mode === 'custom' && c.labelCustom) return String(c.labelCustom).trim().slice(0, 20);
  const cur = String(currency || '').trim().toUpperCase();
  if (cur === 'IDR' || cur === 'RP') return 'PPN';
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
    const rawList = menuOpsiMap[menuRow && menuRow.nama] ?? menuOpsiMap[menuRow && menuRow.id];
    const list = parseMenuVarianListServer(rawList);
    const wanted = meta.v.toLowerCase();
    const matched = list.find((item) => item.nama.toLowerCase() === wanted);
    if (matched) extraHarga = matched.tambah;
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
  const tipeOrder = meta.tip === 'takeaway' || /^(take\s*away|bungkus)$/i.test(mejaStr)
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

export {
  ORDER_TOTAL_TOLERANCE,
  isExactSen,
  parseOrderMetaServer,
  mergeOrderMetaPreservingPricing,
  getLabelPajakServer,
  hitungPajakDanServiceServer,
  computeServerOrderPricing,
  computeSnapshotOrderPricing,
  broadcastOrderUpdates,
};
