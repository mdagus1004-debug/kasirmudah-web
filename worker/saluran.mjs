// worker/saluran.mjs - Manual sales channels (no external Grab/foodpanda/ShopeeFood/GoFood APIs)
// Covers: per-country channel settings (MY/ID), markup pricing + manual override,
// commission snapshot (separate from tax), and daily/monthly per-channel payout recap.
import { formatYmdInTz, localWallTimeToUtcIso, parseJsonSafe, roundSen } from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { makeRowIdSafe } from './helpers.mjs';
import { getShopNegara, getShopTimezone, getShopCurrency } from './toko.mjs';

const SALURAN_CFG_PREFIX = 'saluran_cfg_';

const DEFAULT_SALURAN_BY_NEGARA = Object.freeze({
  MY: Object.freeze([
    Object.freeze({ kode: 'grabfood', nama: 'GrabFood', aktif: true, komisen_persen: 0, markup_persen: 0 }),
    Object.freeze({ kode: 'foodpanda', nama: 'foodpanda', aktif: true, komisen_persen: 0, markup_persen: 0 }),
    Object.freeze({ kode: 'shopeefood', nama: 'ShopeeFood', aktif: true, komisen_persen: 0, markup_persen: 0 }),
    Object.freeze({ kode: 'whatsapp', nama: 'WhatsApp', aktif: true, komisen_persen: 0, markup_persen: 0 }),
  ]),
  ID: Object.freeze([
    Object.freeze({ kode: 'grabfood', nama: 'GrabFood', aktif: true, komisen_persen: 0, markup_persen: 0 }),
    Object.freeze({ kode: 'gofood', nama: 'GoFood', aktif: true, komisen_persen: 0, markup_persen: 0 }),
    Object.freeze({ kode: 'shopeefood', nama: 'ShopeeFood', aktif: true, komisen_persen: 0, markup_persen: 0 }),
    Object.freeze({ kode: 'whatsapp', nama: 'WhatsApp', aktif: true, komisen_persen: 0, markup_persen: 0 }),
  ]),
});

const ALL_SALURAN_KEYS = new Set(['grabfood', 'foodpanda', 'shopeefood', 'gofood', 'whatsapp']);

function normalizeSaluranKey(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return '';
  if (s === 'grab' || s === 'grabfood') return 'grabfood';
  if (s === 'foodpanda' || s === 'fp') return 'foodpanda';
  if (s === 'shopee' || s === 'shopeefood' || s === 'spf') return 'shopeefood';
  if (s === 'gojek' || s === 'gofood' || s === 'gf') return 'gofood';
  if (s === 'wa' || s === 'whatsapp') return 'whatsapp';
  return '';
}

function isSaluranPaymentMethod(metode) {
  return Boolean(normalizeSaluranKey(metode));
}

function getDefaultSaluranForNegara(negara) {
  const code = String(negara || '').trim().toUpperCase() === 'ID' ? 'ID' : 'MY';
  return DEFAULT_SALURAN_BY_NEGARA[code].map((c) => ({ ...c }));
}

function clampPersen(raw, max) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n * 100) / 100);
}

function isValidYmd(str) {
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(str || '').trim());
}

function isValidBulan(str) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(str || '').trim());
}

function getNextBulan(ym) {
  if (!isValidBulan(ym)) return '';
  const [yStr, mStr] = ym.split('-');
  let y = Number(yStr);
  let m = Number(mStr) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

function sanitizeOrderNo(raw) {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
}

function roundPriceByCurrency(val, currency) {
  const n = Math.max(0, Number(val) || 0);
  const isIdr = String(currency || '').trim().toUpperCase() === 'IDR' || String(currency || '').trim().toUpperCase() === 'RP';
  return isIdr ? Math.round(n) : roundSen(n);
}

function computeSaluranPriceUnit({
  basePrice = 0,
  discPersen = 0,
  extraHarga = 0,
  markupPersen = 0,
  manualHargaUnit = null,
  currency = 'MYR',
}) {
  const safeBase = Math.max(0, Number(basePrice) || 0);
  const safeDisc = Math.min(100, Math.max(0, Number(discPersen) || 0));
  const safeExtra = Math.max(0, Number(extraHarga) || 0);
  const safeMarkup = clampPersen(markupPersen, 500);

  const normalUnit = roundSen((safeBase * (100 - safeDisc)) / 100) + safeExtra;
  const normalAsliUnit = roundSen(safeBase + safeExtra);
  const markupFactor = 1 + (safeMarkup / 100);
  const hargaAsliMarkup = roundPriceByCurrency(normalAsliUnit * markupFactor, currency);
  const hargaAuto = roundPriceByCurrency(normalUnit * markupFactor, currency);

  const hasManual = manualHargaUnit !== null && manualHargaUnit !== undefined && manualHargaUnit !== '' && Number.isFinite(Number(manualHargaUnit)) && Number(manualHargaUnit) >= 0;
  if (hasManual) {
    const manualUnit = roundPriceByCurrency(Number(manualHargaUnit), currency);
    return {
      hargaAsliUnit: Math.max(hargaAsliMarkup, manualUnit),
      hargaUnit: manualUnit,
      markupPersen: safeMarkup,
      isManual: true,
    };
  }
  return {
    hargaAsliUnit: hargaAsliMarkup,
    hargaUnit: hargaAuto,
    markupPersen: safeMarkup,
    isManual: false,
  };
}

function computeSaluranKomisenSen(subtotalSen, komisenPersen) {
  const sub = Math.max(0, Math.round(Number(subtotalSen) || 0));
  const pct = clampPersen(komisenPersen, 100);
  if (sub <= 0 || pct <= 0) return 0;
  return Math.round((sub * pct) / 100);
}

function normalizeSaluranList(negara, rawStored) {
  const defaults = getDefaultSaluranForNegara(negara);
  const storedMap = (rawStored && typeof rawStored === 'object' && rawStored.channels && typeof rawStored.channels === 'object')
    ? rawStored.channels
    : (rawStored && typeof rawStored === 'object' ? rawStored : {});
  return defaults.map((def) => {
    const ov = storedMap[def.kode];
    if (!ov || typeof ov !== 'object') return def;
    return {
      kode: def.kode,
      nama: def.nama,
      aktif: ov.aktif === undefined ? def.aktif : Boolean(ov.aktif === true || ov.aktif === 1 || ov.aktif === '1' || ov.aktif === 'true'),
      komisen_persen: ov.komisen_persen !== undefined ? clampPersen(ov.komisen_persen, 100) : def.komisen_persen,
      markup_persen: ov.markup_persen !== undefined ? clampPersen(ov.markup_persen, 500) : def.markup_persen,
    };
  });
}

async function getSaluranConfig(env, kedai) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const negaraInfo = await getShopNegara(env, cleanKode);
  let stored = {};
  if (cleanKode && env?.DB) {
    try {
      const row = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', [SALURAN_CFG_PREFIX + cleanKode]);
      if (row && row.value) {
        const parsed = parseJsonSafe(row.value, {});
        if (parsed && typeof parsed === 'object') stored = parsed;
      }
    } catch (_) {}
  }
  const channels = normalizeSaluranList(negaraInfo.negara, stored);
  return {
    kedai: cleanKode,
    negara: negaraInfo.negara,
    nama_negara: negaraInfo.nama_negara,
    channels,
    updated_at: String(stored.updated_at || ''),
  };
}

async function handleSaluranConfigGet(env, auth) {
  const cfg = await getSaluranConfig(env, auth.kode);
  return { ok: true, status: 200, ...cfg };
}

async function handleSaluranConfigSave(env, auth, body = {}) {
  const cleanKode = auth.kode;
  const negaraInfo = await getShopNegara(env, cleanKode);
  const allowedDefaults = getDefaultSaluranForNegara(negaraInfo.negara);
  const allowedSet = new Set(allowedDefaults.map((c) => c.kode));

  const prevRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [SALURAN_CFG_PREFIX + cleanKode]).catch(() => null);
  const prevParsed = prevRow && prevRow.value ? parseJsonSafe(prevRow.value, {}) : {};
  const prevChannels = (prevParsed && typeof prevParsed.channels === 'object') ? { ...prevParsed.channels } : {};

  const incoming = Array.isArray(body?.channels)
    ? body.channels
    : (body?.channels && typeof body.channels === 'object'
        ? Object.entries(body.channels).map(([kode, val]) => ({ kode, ...(val && typeof val === 'object' ? val : {}) }))
        : []);

  for (const item of incoming) {
    const key = normalizeSaluranKey(item && item.kode);
    if (!key || !allowedSet.has(key)) continue;
    const rawKom = item.komisen_persen;
    const rawMk = item.markup_persen;
    if (rawKom !== undefined && rawKom !== '' && (!Number.isFinite(Number(rawKom)) || Number(rawKom) < 0 || Number(rawKom) > 100)) {
      return { ok: false, status: 400, error: 'Persen komisen harus antara 0 sampai 100.' };
    }
    if (rawMk !== undefined && rawMk !== '' && (!Number.isFinite(Number(rawMk)) || Number(rawMk) < 0 || Number(rawMk) > 500)) {
      return { ok: false, status: 400, error: 'Persen naik harga harus antara 0 sampai 500.' };
    }
    const prevOne = (prevChannels[key] && typeof prevChannels[key] === 'object') ? prevChannels[key] : {};
    prevChannels[key] = {
      aktif: item.aktif === undefined ? Boolean(prevOne.aktif !== false) : Boolean(item.aktif === true || item.aktif === 1 || item.aktif === '1' || item.aktif === 'true'),
      komisen_persen: rawKom !== undefined ? clampPersen(rawKom, 100) : clampPersen(prevOne.komisen_persen, 100),
      markup_persen: rawMk !== undefined ? clampPersen(rawMk, 500) : clampPersen(prevOne.markup_persen, 500),
    };
  }

  const now = new Date().toISOString();
  const saveObj = { channels: prevChannels, updated_at: now };
  const valStr = JSON.stringify(saveObj);
  if (prevRow && prevRow.id) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, prevRow.id]);
  } else {
    await d1Run(
      env,
      'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [makeRowIdSafe(), SALURAN_CFG_PREFIX + cleanKode, valStr, now, now]
    );
  }

  const channels = normalizeSaluranList(negaraInfo.negara, saveObj);
  return {
    ok: true,
    status: 200,
    kedai: cleanKode,
    negara: negaraInfo.negara,
    nama_negara: negaraInfo.nama_negara,
    channels,
    updated_at: now,
  };
}

async function resolveChannelForOrder(env, kedai, rawSaluran, rawOrderNo) {
  const key = normalizeSaluranKey(rawSaluran);
  if (!key) {
    return { ok: false, status: 400, error: 'Saluran penjualan tidak dikenali.' };
  }
  const orderNo = sanitizeOrderNo(rawOrderNo);
  if (!orderNo) {
    return { ok: false, status: 400, error: 'Nomor order dari aplikasi saluran wajib diisi.' };
  }
  const cfg = await getSaluranConfig(env, kedai);
  const ch = cfg.channels.find((c) => c.kode === key);
  if (!ch) {
    return { ok: false, status: 400, error: `Saluran "${key}" tidak tersedia untuk negara ${cfg.negara}.` };
  }
  if (!ch.aktif) {
    return { ok: false, status: 400, error: `Saluran "${ch.nama}" sedang dimatikan di pengaturan.` };
  }
  return { ok: true, channel: ch, orderNo, negara: cfg.negara };
}

async function handleSaluranRekap(env, auth, body = {}) {
  const cleanKode = auth.kode;
  const [tz, negaraInfo, cfg, currency] = await Promise.all([
    getShopTimezone(env, cleanKode),
    getShopNegara(env, cleanKode),
    getSaluranConfig(env, cleanKode),
    getShopCurrency(env, cleanKode),
  ]);

  const todayYmd = formatYmdInTz(new Date(), tz);
  const mode = String(body?.mode || '').trim().toLowerCase() === 'bulanan' ? 'bulanan' : 'harian';

  let startYmd = '';
  let endYmdExcl = '';
  let periodeLabel = '';

  if (mode === 'bulanan') {
    const bulan = String(body?.bulan || '').trim() || todayYmd.slice(0, 7);
    if (!isValidBulan(bulan)) {
      return { ok: false, status: 400, error: 'Format bulan tidak valid (gunakan YYYY-MM).' };
    }
    startYmd = bulan + '-01';
    endYmdExcl = getNextBulan(bulan) + '-01';
    periodeLabel = bulan;
  } else {
    const tanggal = String(body?.tanggal || '').trim() || todayYmd;
    if (!isValidYmd(tanggal)) {
      return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
    }
    startYmd = tanggal;
    const nextMs = Date.parse(tanggal + 'T12:00:00Z') + 24 * 3600000;
    endYmdExcl = new Date(nextMs).toISOString().slice(0, 10);
    periodeLabel = tanggal;
  }

  const startIso = new Date(Date.parse(localWallTimeToUtcIso(startYmd, 0, 0, 0, 0, tz)) - 24 * 3600000).toISOString();
  const endIso = new Date(Date.parse(localWallTimeToUtcIso(endYmdExcl, 0, 0, 0, 0, tz)) + 24 * 3600000).toISOString();

  const rows = await d1All(
    env,
    'orders',
    `SELECT id, meja, menu, qty, harga, total, status, bayar, created_at, lunas_at,
            saluran, saluran_nama, saluran_order_no, saluran_komisen_persen, saluran_komisen_sen,
            saluran_markup_persen, saluran_harga_manual,
            pajak_sen, pajak_label, pajak_persen
     FROM orders
     WHERE kedai = ?
       AND saluran != ''
       AND status != 'batal'
       AND created_at >= ?
       AND created_at < ?
     ORDER BY created_at DESC, id DESC`,
    [cleanKode, startIso, endIso]
  );

  const byChannel = new Map();
  for (const ch of cfg.channels) {
    byChannel.set(ch.kode, {
      kode: ch.kode,
      nama: ch.nama,
      aktif: ch.aktif,
      komisen_persen_cfg: ch.komisen_persen,
      markup_persen_cfg: ch.markup_persen,
      order_refs: new Set(),
      jumlah_baris: 0,
      jumlah_item: 0,
      total_penjualan_sen: 0,
      total_pajak_sen: 0,
      total_komisen_sen: 0,
      uang_bersih_sen: 0,
      orders: [],
    });
  }

  let grandPenjualanSen = 0;
  let grandPajakSen = 0;
  let grandKomisenSen = 0;
  const grandRefs = new Set();

  for (const r of rows) {
    const tgl = formatYmdInTz(r.created_at || r.lunas_at || '', tz);
    if (mode === 'bulanan' ? tgl.slice(0, 7) !== periodeLabel : tgl !== periodeLabel) continue;

    const kode = normalizeSaluranKey(r.saluran);
    if (!kode) continue;
    let bucket = byChannel.get(kode);
    if (!bucket) {
      bucket = {
        kode,
        nama: String(r.saluran_nama || kode),
        aktif: false,
        komisen_persen_cfg: 0,
        markup_persen_cfg: 0,
        order_refs: new Set(),
        jumlah_baris: 0,
        jumlah_item: 0,
        total_penjualan_sen: 0,
        total_pajak_sen: 0,
        total_komisen_sen: 0,
        uang_bersih_sen: 0,
        orders: [],
      };
      byChannel.set(kode, bucket);
    }

    const totalSen = Math.max(0, Math.round((Number(r.total) || 0) * 100));
    const pajakSen = Math.max(0, Math.round(Number(r.pajak_sen) || 0));
    const storedKomSen = Math.round(Number(r.saluran_komisen_sen) || 0);
    const komPct = Number(r.saluran_komisen_persen) || 0;
    const komSen = storedKomSen > 0 ? storedKomSen : computeSaluranKomisenSen(totalSen, komPct);
    const bersihSen = totalSen - komSen;
    const refKey = String(r.saluran_order_no || r.id || '');

    bucket.order_refs.add(refKey);
    grandRefs.add(kode + ':' + refKey);
    bucket.jumlah_baris += 1;
    bucket.jumlah_item += Math.max(1, Number(r.qty) || 1);
    bucket.total_penjualan_sen += totalSen;
    bucket.total_pajak_sen += pajakSen;
    bucket.total_komisen_sen += komSen;
    bucket.uang_bersih_sen += bersihSen;
    bucket.orders.push({
      id: String(r.id || ''),
      tanggal: tgl,
      saluran_order_no: String(r.saluran_order_no || ''),
      menu: String(r.menu || ''),
      qty: Math.max(1, Number(r.qty) || 1),
      status: String(r.status || ''),
      total: roundSen(totalSen / 100),
      pajak: roundSen(pajakSen / 100),
      komisen_persen: komPct,
      komisen: roundSen(komSen / 100),
      uang_bersih: roundSen(bersihSen / 100),
      harga_manual: Number(r.saluran_harga_manual) === 1,
    });

    grandPenjualanSen += totalSen;
    grandPajakSen += pajakSen;
    grandKomisenSen += komSen;
  }

  const saluranList = Array.from(byChannel.values()).map((b) => ({
    kode: b.kode,
    nama: b.nama,
    aktif: b.aktif,
    komisen_persen_cfg: b.komisen_persen_cfg,
    markup_persen_cfg: b.markup_persen_cfg,
    jumlah_order: b.order_refs.size,
    jumlah_baris: b.jumlah_baris,
    jumlah_item: b.jumlah_item,
    total_penjualan_sen: b.total_penjualan_sen,
    total_penjualan: roundSen(b.total_penjualan_sen / 100),
    total_pajak_sen: b.total_pajak_sen,
    total_pajak: roundSen(b.total_pajak_sen / 100),
    total_komisen_sen: b.total_komisen_sen,
    total_komisen: roundSen(b.total_komisen_sen / 100),
    uang_bersih_sen: b.uang_bersih_sen,
    uang_bersih: roundSen(b.uang_bersih_sen / 100),
    orders: b.orders,
  }));

  const grandBersihSen = grandPenjualanSen - grandKomisenSen;

  return {
    ok: true,
    status: 200,
    kedai: cleanKode,
    negara: negaraInfo.negara,
    mata_uang: currency,
    zona_waktu: tz,
    mode,
    periode: periodeLabel,
    total_order: grandRefs.size,
    total_penjualan_sen: grandPenjualanSen,
    total_penjualan: roundSen(grandPenjualanSen / 100),
    total_pajak_sen: grandPajakSen,
    total_pajak: roundSen(grandPajakSen / 100),
    total_komisen_sen: grandKomisenSen,
    total_komisen: roundSen(grandKomisenSen / 100),
    total_uang_bersih_sen: grandBersihSen,
    total_uang_bersih: roundSen(grandBersihSen / 100),
    saluran: saluranList,
  };
}

export {
  DEFAULT_SALURAN_BY_NEGARA,
  ALL_SALURAN_KEYS,
  normalizeSaluranKey,
  isSaluranPaymentMethod,
  getDefaultSaluranForNegara,
  computeSaluranPriceUnit,
  computeSaluranKomisenSen,
  getSaluranConfig,
  resolveChannelForOrder,
  handleSaluranConfigGet,
  handleSaluranConfigSave,
  handleSaluranRekap,
};
