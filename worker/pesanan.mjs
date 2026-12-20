// worker/pesanan.mjs - Order metadata parsing, tax/service calculation, and server-side order pricing extracted from worker.mjs
import { parseJsonSafe, roundSen } from './helpers.mjs';
import { parseMenuVarianListServer } from './menu.mjs';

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

export {
  ORDER_TOTAL_TOLERANCE,
  parseOrderMetaServer,
  getLabelPajakServer,
  hitungPajakDanServiceServer,
  computeServerOrderPricing,
};
