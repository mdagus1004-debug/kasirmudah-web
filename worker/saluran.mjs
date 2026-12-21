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
const CUSTOM_SALURAN_RE = /^c_[a-z0-9_]{1,40}$/;

function isBuiltinSaluranKey(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return false;
  if (s === 'grab' || s === 'grabfood') return true;
  if (s === 'foodpanda' || s === 'fp') return true;
  if (s === 'shopee' || s === 'shopeefood' || s === 'spf') return true;
  if (s === 'gojek' || s === 'gofood' || s === 'gf') return true;
  if (s === 'wa' || s === 'whatsapp') return true;
  return false;
}

function normalizeSaluranKey(raw) {
  const rawStr = String(raw || '').trim().toLowerCase();
  if (!rawStr) return '';
  if (CUSTOM_SALURAN_RE.test(rawStr)) return rawStr;
  const s = rawStr.replace(/[^a-z0-9]/g, '');
  if (!s) return '';
  if (s === 'grab' || s === 'grabfood') return 'grabfood';
  if (s === 'foodpanda' || s === 'fp') return 'foodpanda';
  if (s === 'shopee' || s === 'shopeefood' || s === 'spf') return 'shopeefood';
  if (s === 'gojek' || s === 'gofood' || s === 'gf') return 'gofood';
  if (s === 'wa' || s === 'whatsapp') return 'whatsapp';
  return '';
}

function sanitizeCustomSaluranNama(raw) {
  return String(raw ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function slugifyCustomSaluranKode(nama, existingCodesSet = new Set()) {
  const base = String(nama || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'saluran';
  let candidate = 'c_' + base;
  let i = 2;
  while (existingCodesSet.has(candidate) || ALL_SALURAN_KEYS.has(candidate)) {
    candidate = ('c_' + base.slice(0, 24) + '_' + i);
    i += 1;
  }
  return candidate;
}

function isSaluranPaymentMethod(metode) {
  return Boolean(normalizeSaluranKey(metode));
}

function getDefaultSaluranForNegara(negara) {
  const code = String(negara || '').trim().toUpperCase() === 'ID' ? 'ID' : 'MY';
  return DEFAULT_SALURAN_BY_NEGARA[code].map((c) => ({ ...c, is_custom: false }));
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

function normalizeCustomSaluranList(rawStored) {
  const list = (rawStored && typeof rawStored === 'object' && Array.isArray(rawStored.custom_channels))
    ? rawStored.custom_channels
    : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const nama = sanitizeCustomSaluranNama(item.nama);
    if (!nama) continue;
    let kode = normalizeSaluranKey(item.kode);
    if (!kode || !CUSTOM_SALURAN_RE.test(kode) || isBuiltinSaluranKey(kode) || seen.has(kode)) {
      kode = slugifyCustomSaluranKode(nama, seen);
    }
    seen.add(kode);
    out.push({
      kode,
      nama,
      aktif: item.aktif === undefined ? true : Boolean(item.aktif === true || item.aktif === 1 || item.aktif === '1' || item.aktif === 'true'),
      komisen_persen: item.komisen_persen !== undefined ? clampPersen(item.komisen_persen, 100) : 0,
      markup_persen: item.markup_persen !== undefined ? clampPersen(item.markup_persen, 500) : 0,
      is_custom: true,
    });
  }
  return out;
}

function normalizeSaluranList(negara, rawStored) {
  const defaults = getDefaultSaluranForNegara(negara);
  const storedMap = (rawStored && typeof rawStored === 'object' && rawStored.channels && typeof rawStored.channels === 'object')
    ? rawStored.channels
    : (rawStored && typeof rawStored === 'object' ? rawStored : {});
  const builtins = defaults.map((def) => {
    const ov = storedMap[def.kode];
    if (!ov || typeof ov !== 'object') return def;
    return {
      kode: def.kode,
      nama: def.nama,
      aktif: ov.aktif === undefined ? def.aktif : Boolean(ov.aktif === true || ov.aktif === 1 || ov.aktif === '1' || ov.aktif === 'true'),
      komisen_persen: ov.komisen_persen !== undefined ? clampPersen(ov.komisen_persen, 100) : def.komisen_persen,
      markup_persen: ov.markup_persen !== undefined ? clampPersen(ov.markup_persen, 500) : def.markup_persen,
      is_custom: false,
    };
  });
  const customs = normalizeCustomSaluranList(rawStored);
  return builtins.concat(customs);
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
  const customList = normalizeCustomSaluranList(prevParsed);
  const customByKode = new Map(customList.map((c) => [c.kode, { ...c }]));
  const usedCustomCodes = new Set(customList.map((c) => c.kode));

  const incoming = Array.isArray(body?.channels)
    ? body.channels
    : (body?.channels && typeof body.channels === 'object'
        ? Object.entries(body.channels).map(([kode, val]) => ({ kode, ...(val && typeof val === 'object' ? val : {}) }))
        : []);

  const hasDuplicateName = (nama, skipKode = '') => {
    const low = nama.toLowerCase();
    for (const def of allowedDefaults) {
      if (def.nama.toLowerCase() === low) return true;
    }
    for (const [ck, cv] of customByKode.entries()) {
      if (skipKode && ck === skipKode) continue;
      if (String(cv.nama || '').toLowerCase() === low) return true;
    }
    return false;
  };

  for (const item of incoming) {
    if (!item || typeof item !== 'object') continue;
    const rawKode = String(item.kode || '').trim().toLowerCase();
    const isCustomEntry = Boolean(
      item.is_custom === true ||
      CUSTOM_SALURAN_RE.test(rawKode) ||
      (!rawKode && item.nama !== undefined)
    );
    const rawKom = item.komisen_persen;
    const rawMk = item.markup_persen;

    if (rawKom !== undefined && rawKom !== '' && (!Number.isFinite(Number(rawKom)) || Number(rawKom) < 0 || Number(rawKom) > 100)) {
      return { ok: false, status: 400, error: 'Persen komisen harus antara 0 sampai 100.' };
    }
    if (rawMk !== undefined && rawMk !== '' && (!Number.isFinite(Number(rawMk)) || Number(rawMk) < 0 || Number(rawMk) > 500)) {
      return { ok: false, status: 400, error: 'Persen naik harga harus antara 0 sampai 500.' };
    }

    if (isCustomEntry) {
      // Cegah penghapusan saluran bawaan atau penyamaran kode bawaan sebagai custom
      if (isBuiltinSaluranKey(rawKode)) continue;
      const existingCustom = rawKode && customByKode.has(rawKode) ? customByKode.get(rawKode) : null;
      const nama = item.nama !== undefined ? sanitizeCustomSaluranNama(item.nama) : (existingCustom ? existingCustom.nama : '');
      if (!nama) {
        return { ok: false, status: 400, error: 'Nama saluran custom wajib diisi.' };
      }
      if (hasDuplicateName(nama, existingCustom ? existingCustom.kode : '')) {
        return { ok: false, status: 400, error: `Nama saluran "${nama}" sudah dipakai.` };
      }
      const kode = existingCustom ? existingCustom.kode : (CUSTOM_SALURAN_RE.test(rawKode) ? rawKode : slugifyCustomSaluranKode(nama, usedCustomCodes));
      usedCustomCodes.add(kode);
      customByKode.set(kode, {
        kode,
        nama,
        aktif: item.aktif === undefined ? (existingCustom ? existingCustom.aktif : true) : Boolean(item.aktif === true || item.aktif === 1 || item.aktif === '1' || item.aktif === 'true'),
        komisen_persen: rawKom !== undefined && rawKom !== '' ? clampPersen(rawKom, 100) : (existingCustom ? existingCustom.komisen_persen : 0),
        markup_persen: rawMk !== undefined && rawMk !== '' ? clampPersen(rawMk, 500) : (existingCustom ? existingCustom.markup_persen : 0),
        is_custom: true,
      });
      continue;
    }

    const key = normalizeSaluranKey(rawKode);
    if (!key || !allowedSet.has(key)) continue;
    const prevOne = (prevChannels[key] && typeof prevChannels[key] === 'object') ? prevChannels[key] : {};
    prevChannels[key] = {
      aktif: item.aktif === undefined ? Boolean(prevOne.aktif !== false) : Boolean(item.aktif === true || item.aktif === 1 || item.aktif === '1' || item.aktif === 'true'),
      komisen_persen: rawKom !== undefined && rawKom !== '' ? clampPersen(rawKom, 100) : clampPersen(prevOne.komisen_persen, 100),
      markup_persen: rawMk !== undefined && rawMk !== '' ? clampPersen(rawMk, 500) : clampPersen(prevOne.markup_persen, 500),
    };
  }

  // Dukungan payload opsional tambah satu saluran custom via body.add_custom
  if (body?.add_custom && typeof body.add_custom === 'object') {
    const nc = body.add_custom;
    const nama = sanitizeCustomSaluranNama(nc.nama);
    if (!nama) {
      return { ok: false, status: 400, error: 'Nama saluran custom wajib diisi.' };
    }
    if (hasDuplicateName(nama)) {
      return { ok: false, status: 400, error: `Nama saluran "${nama}" sudah dipakai.` };
    }
    if (nc.komisen_persen !== undefined && nc.komisen_persen !== '' && (!Number.isFinite(Number(nc.komisen_persen)) || Number(nc.komisen_persen) < 0 || Number(nc.komisen_persen) > 100)) {
      return { ok: false, status: 400, error: 'Persen komisen harus antara 0 sampai 100.' };
    }
    if (nc.markup_persen !== undefined && nc.markup_persen !== '' && (!Number.isFinite(Number(nc.markup_persen)) || Number(nc.markup_persen) < 0 || Number(nc.markup_persen) > 500)) {
      return { ok: false, status: 400, error: 'Persen naik harga harus antara 0 sampai 500.' };
    }
    const kode = slugifyCustomSaluranKode(nama, usedCustomCodes);
    usedCustomCodes.add(kode);
    customByKode.set(kode, {
      kode,
      nama,
      aktif: nc.aktif === undefined ? true : Boolean(nc.aktif === true || nc.aktif === 1 || nc.aktif === '1' || nc.aktif === 'true'),
      komisen_persen: nc.komisen_persen !== undefined && nc.komisen_persen !== '' ? clampPersen(nc.komisen_persen, 100) : 0,
      markup_persen: nc.markup_persen !== undefined && nc.markup_persen !== '' ? clampPersen(nc.markup_persen, 500) : 0,
      is_custom: true,
    });
  }

  const now = new Date().toISOString();
  const saveObj = {
    channels: prevChannels,
    custom_channels: Array.from(customByKode.values()),
    updated_at: now,
  };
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
  const orderNo = sanitizeOrderNo(rawOrderNo);
  if (!orderNo) {
    return { ok: false, status: 400, error: 'Nomor order dari aplikasi saluran wajib diisi.' };
  }
  const cfg = await getSaluranConfig(env, kedai);
  const rawStr = String(rawSaluran || '').trim();
  const key = normalizeSaluranKey(rawStr);
  let ch = key ? cfg.channels.find((c) => c.kode === key) : null;
  if (!ch && rawStr) {
    const rawLow = rawStr.toLowerCase();
    ch = cfg.channels.find((c) => c.is_custom && String(c.nama || '').trim().toLowerCase() === rawLow) || null;
  }
  if (!ch) {
    if (!key) {
      return { ok: false, status: 400, error: 'Saluran penjualan tidak dikenali.' };
    }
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
            promo_platform, ongkir_platform, diskaun_platform,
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
      is_custom: Boolean(ch.is_custom),
      komisen_persen_cfg: ch.komisen_persen,
      markup_persen_cfg: ch.markup_persen,
      order_refs: new Set(),
      jumlah_baris: 0,
      jumlah_item: 0,
      total_penjualan_sen: 0,
      total_pajak_sen: 0,
      total_komisen_sen: 0,
      total_promo_sen: 0,
      total_ongkir_sen: 0,
      total_diskaun_sen: 0,
      uang_bersih_sen: 0,
      orders: [],
    });
  }

  let grandPenjualanSen = 0;
  let grandPajakSen = 0;
  let grandKomisenSen = 0;
  let grandPromoSen = 0;
  let grandOngkirSen = 0;
  let grandDiskaunSen = 0;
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
        is_custom: CUSTOM_SALURAN_RE.test(kode),
        komisen_persen_cfg: 0,
        markup_persen_cfg: 0,
        order_refs: new Set(),
        jumlah_baris: 0,
        jumlah_item: 0,
        total_penjualan_sen: 0,
        total_pajak_sen: 0,
        total_komisen_sen: 0,
        total_promo_sen: 0,
        total_ongkir_sen: 0,
        total_diskaun_sen: 0,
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
    const promoSen = Math.max(0, Math.round(Number(r.promo_platform) || 0));
    const ongkirSen = Math.max(0, Math.round(Number(r.ongkir_platform) || 0));
    const diskaunSen = Math.max(0, Math.round(Number(r.diskaun_platform) || 0));
    const bersihSen = totalSen - komSen - promoSen - diskaunSen + ongkirSen;
    const refKey = String(r.saluran_order_no || r.id || '');

    bucket.order_refs.add(refKey);
    grandRefs.add(kode + ':' + refKey);
    bucket.jumlah_baris += 1;
    bucket.jumlah_item += Math.max(1, Number(r.qty) || 1);
    bucket.total_penjualan_sen += totalSen;
    bucket.total_pajak_sen += pajakSen;
    bucket.total_komisen_sen += komSen;
    bucket.total_promo_sen += promoSen;
    bucket.total_ongkir_sen += ongkirSen;
    bucket.total_diskaun_sen += diskaunSen;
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
      promo_platform_sen: promoSen,
      promo_platform: roundSen(promoSen / 100),
      ongkir_platform_sen: ongkirSen,
      ongkir_platform: roundSen(ongkirSen / 100),
      diskaun_platform_sen: diskaunSen,
      diskaun_platform: roundSen(diskaunSen / 100),
      uang_bersih: roundSen(bersihSen / 100),
      harga_manual: Number(r.saluran_harga_manual) === 1,
    });

    grandPenjualanSen += totalSen;
    grandPajakSen += pajakSen;
    grandKomisenSen += komSen;
    grandPromoSen += promoSen;
    grandOngkirSen += ongkirSen;
    grandDiskaunSen += diskaunSen;
  }

  const saluranList = Array.from(byChannel.values()).map((b) => ({
    kode: b.kode,
    nama: b.nama,
    aktif: b.aktif,
    is_custom: b.is_custom,
    komisen_persen_cfg: b.komisen_persen_cfg,
    markup_persen_cfg: b.markup_persen_cfg,
    jumlah_order: b.order_refs.size,
    jumlah_baris: b.jumlah_baris,
    jumlah_item: b.jumlah_item,
    total_kotor_sen: b.total_penjualan_sen,
    total_kotor: roundSen(b.total_penjualan_sen / 100),
    total_penjualan_sen: b.total_penjualan_sen,
    total_penjualan: roundSen(b.total_penjualan_sen / 100),
    total_pajak_sen: b.total_pajak_sen,
    total_pajak: roundSen(b.total_pajak_sen / 100),
    total_komisen_sen: b.total_komisen_sen,
    total_komisen: roundSen(b.total_komisen_sen / 100),
    total_promo_sen: b.total_promo_sen,
    total_promo: roundSen(b.total_promo_sen / 100),
    total_ongkir_sen: b.total_ongkir_sen,
    total_ongkir: roundSen(b.total_ongkir_sen / 100),
    total_diskaun_sen: b.total_diskaun_sen,
    total_diskaun: roundSen(b.total_diskaun_sen / 100),
    uang_bersih_sen: b.uang_bersih_sen,
    uang_bersih: roundSen(b.uang_bersih_sen / 100),
    orders: b.orders,
  }));

  const grandBersihSen = grandPenjualanSen - grandKomisenSen - grandPromoSen - grandDiskaunSen + grandOngkirSen;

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
    total_kotor_sen: grandPenjualanSen,
    total_kotor: roundSen(grandPenjualanSen / 100),
    total_penjualan_sen: grandPenjualanSen,
    total_penjualan: roundSen(grandPenjualanSen / 100),
    total_pajak_sen: grandPajakSen,
    total_pajak: roundSen(grandPajakSen / 100),
    total_komisen_sen: grandKomisenSen,
    total_komisen: roundSen(grandKomisenSen / 100),
    total_promo_sen: grandPromoSen,
    total_promo: roundSen(grandPromoSen / 100),
    total_ongkir_sen: grandOngkirSen,
    total_ongkir: roundSen(grandOngkirSen / 100),
    total_diskaun_sen: grandDiskaunSen,
    total_diskaun: roundSen(grandDiskaunSen / 100),
    total_uang_bersih_sen: grandBersihSen,
    total_uang_bersih: roundSen(grandBersihSen / 100),
    saluran: saluranList,
  };
}

export {
  DEFAULT_SALURAN_BY_NEGARA,
  ALL_SALURAN_KEYS,
  isBuiltinSaluranKey,
  normalizeSaluranKey,
  slugifyCustomSaluranKode,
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
