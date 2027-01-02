// worker/stok.mjs - Stock movement, ingredient formatting, recipe portion recalculation, and order return stock helpers extracted from worker.mjs
import { makeRowIdSafe, roundQty, roundUang } from './helpers.mjs';
import { d1All, d1First } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';

const SATUAN_BAHAN_LIST = ['kg', 'g', 'mg', 'l', 'ml', 'pcs', 'butir', 'potong', 'slice'];
const ALASAN_KURANG_BAHAN_LIST = ['rusak', 'tumpah', 'makan staf', 'basi', 'lain-lain'];
function normalisasiAlasanKurangBahan(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (ALASAN_KURANG_BAHAN_LIST.includes(s)) return s;
  return '';
}
function prepareLogStok(env, { kedai, aksi, detail = '', oleh = '', dari = '', ke = '', now = '' }) {
  const ts = now || new Date().toISOString();
  const id = makeRowIdSafe();
  return env.DB.prepare(
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    id,
    String(kedai || ''),
    String(aksi || 'INFO').slice(0, 60),
    String(detail || '').slice(0, 255),
    String(oleh || '').slice(0, 60),
    String(dari ?? '').slice(0, 120),
    String(ke ?? '').slice(0, 120),
    ts,
    ts
  );
}
const SATUAN_INFO = {
  kg: { keluarga: 'berat', faktor: 1000000, basis: 'mg' },
  g: { keluarga: 'berat', faktor: 1000, basis: 'mg' },
  mg: { keluarga: 'berat', faktor: 1, basis: 'mg' },
  l: { keluarga: 'volume', faktor: 1000, basis: 'ml' },
  ml: { keluarga: 'volume', faktor: 1, basis: 'ml' },
  pcs: { keluarga: 'pcs', faktor: 1, basis: 'pcs' },
  butir: { keluarga: 'butir', faktor: 1, basis: 'butir' },
  potong: { keluarga: 'potong', faktor: 1, basis: 'potong' },
  slice: { keluarga: 'slice', faktor: 1, basis: 'slice' },
};
const SATUAN_SINONIM = {
  kg: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  kgs: 'kg',
  g: 'g',
  gr: 'g',
  gram: 'g',
  grams: 'g',
  mg: 'mg',
  miligram: 'mg',
  milligram: 'mg',
  milligrams: 'mg',
  l: 'l',
  ltr: 'l',
  liter: 'l',
  litre: 'l',
  liters: 'l',
  litres: 'l',
  ml: 'ml',
  mililiter: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  pcs: 'pcs',
  pc: 'pcs',
  piece: 'pcs',
  pieces: 'pcs',
  butir: 'butir',
  biji: 'butir',
  bj: 'butir',
  potong: 'potong',
  ptg: 'potong',
  slice: 'slice',
  slices: 'slice',
};
const BASIS_SCALE_DIGITS = 6;
const BASIS_SCALE_BIGINT = 1000000n;

function normCaraStok(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'resep' || s === 'tidak') return s;
  return 'porsi';
}

function isStokBahanKosong(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string' && v.trim() === '') return true;
  return !Number.isFinite(Number(v));
}

function parseNullableStokBahan(v) {
  return isStokBahanKosong(v) ? null : roundQty(v);
}

const _paketEColsReady = new WeakSet();

async function ensurePaketEColumns(env) {
  if (!env || !env.DB) return;
  if (_paketEColsReady.has(env.DB)) return;
  try {
    const bInfo = await env.DB.prepare('PRAGMA table_info(bahan)').all();
    const bCols = new Set(((bInfo && bInfo.results) || []).map((c) => String(c.name || '').toLowerCase()));
    if (bCols.size && !bCols.has('ambang_menipis')) {
      try {
        await env.DB.prepare('ALTER TABLE bahan ADD COLUMN ambang_menipis REAL').run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
    }
  } catch (_) {}
  try {
    const pInfo = await env.DB.prepare('PRAGMA table_info(pergerakan_stok)').all();
    const pCols = new Set(((pInfo && pInfo.results) || []).map((c) => String(c.name || '').toLowerCase()));
    if (pCols.size && !pCols.has('nilai_uang_sen')) {
      try {
        await env.DB.prepare('ALTER TABLE pergerakan_stok ADD COLUMN nilai_uang_sen INTEGER').run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
    }
  } catch (_) {}
  _paketEColsReady.add(env.DB);
}

function parseOptionalAmbangMenipis(v) {
  if (v === undefined || v === null || String(v).trim() === '') {
    return { ok: true, value: null };
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, value: null };
  }
  if (n === 0) return { ok: true, value: null };
  return { ok: true, value: roundQty(n) };
}

const ALASAN_OPNAME_KURANG_LIST = ['basi', 'rusak', 'tumpah', 'makan staf', 'hilang tidak tahu', 'salah catat'];

function normalisasiAlasanOpnameKurang(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return '';
  if (s === 'rosak' || s === 'rusak') return 'rusak';
  if (s === 'basi') return 'basi';
  if (s === 'tumpah') return 'tumpah';
  if (s === 'makan staf' || s === 'makan_staf') return 'makan staf';
  if (s === 'hilang tidak tahu' || s === 'hilang_tidak_tahu' || s === 'hilang') return 'hilang tidak tahu';
  if (s === 'salah catat' || s === 'salah_catat') return 'salah catat';
  return '';
}

function parseOptionalAmbangMenu(v) {
  if (v === undefined || v === null || String(v).trim() === '') {
    return { ok: true, value: null };
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) {
    return { ok: false, value: null };
  }
  return { ok: true, value: Math.floor(n) };
}

const _paketGSchemaReady = new WeakSet();

async function ensurePaketGSchema(env) {
  await ensurePaketEColumns(env);
  if (!env || !env.DB) return;
  if (_paketGSchemaReady.has(env.DB)) return;
  try {
    const mInfo = await env.DB.prepare('PRAGMA table_info(menus)').all();
    const mCols = new Set(((mInfo && mInfo.results) || []).map((c) => String(c.name || '').toLowerCase()));
    if (mCols.size && !mCols.has('ambang_menipis')) {
      try {
        await env.DB.prepare('ALTER TABLE menus ADD COLUMN ambang_menipis INTEGER').run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
    }
    if (mCols.size && !mCols.has('dapur_id')) {
      try {
        await env.DB.prepare("ALTER TABLE menus ADD COLUMN dapur_id TEXT NOT NULL DEFAULT ''").run();
      } catch (e) {
        if (!/duplicate column/i.test(String((e && e.message) || e))) throw e;
      }
      try {
        await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_menus_kedai_dapur_id ON menus (kedai, dapur_id)').run();
      } catch (_) {}
    }
  } catch (_) {}
  try {
    const tblRow = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pergerakan_stok'").first();
    const tblSql = tblRow && tblRow.sql ? String(tblRow.sql) : '';
    if (tblSql && !/'opname'/i.test(tblSql)) {
      await env.DB.exec(
        "PRAGMA foreign_keys = OFF;" +
        "CREATE TABLE IF NOT EXISTS pergerakan_stok_new (" +
        "id TEXT PRIMARY KEY, kedai TEXT NOT NULL, menu_id TEXT, bahan_id TEXT, " +
        "jenis TEXT NOT NULL CHECK (jenis IN ('awal', 'masuk', 'jual', 'retur', 'penyesuaian', 'opname')), " +
        "qty REAL NOT NULL, stok_sebelum REAL, stok_sesudah REAL, sebab TEXT NOT NULL DEFAULT '', " +
        "ref_jenis TEXT NOT NULL DEFAULT '', ref_id TEXT NOT NULL DEFAULT '', " +
        "oleh_role TEXT NOT NULL DEFAULT '', oleh_nama TEXT NOT NULL DEFAULT '', " +
        "nilai_uang_sen INTEGER, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));" +
        "INSERT INTO pergerakan_stok_new (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at) " +
        "SELECT id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at FROM pergerakan_stok;" +
        "DROP TABLE pergerakan_stok;" +
        "ALTER TABLE pergerakan_stok_new RENAME TO pergerakan_stok;" +
        "CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_created ON pergerakan_stok (kedai, created_at);" +
        "CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_menu_created ON pergerakan_stok (kedai, menu_id, created_at);" +
        "CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_bahan_created ON pergerakan_stok (kedai, bahan_id, created_at);" +
        "PRAGMA foreign_keys = ON;"
      );
    }
  } catch (_) {}
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS stok_opname (" +
      "id TEXT PRIMARY KEY, kedai TEXT NOT NULL, tanggal TEXT NOT NULL, " +
      "oleh_role TEXT NOT NULL DEFAULT '', oleh_nama TEXT NOT NULL DEFAULT '', " +
      "jumlah_item INTEGER NOT NULL DEFAULT 0, jumlah_cocok INTEGER NOT NULL DEFAULT 0, " +
      "jumlah_lebih INTEGER NOT NULL DEFAULT 0, jumlah_kurang INTEGER NOT NULL DEFAULT 0, " +
      "total_nilai_kurang_sen INTEGER NOT NULL DEFAULT 0, total_nilai_lebih_sen INTEGER NOT NULL DEFAULT 0, " +
      "rincian_json TEXT NOT NULL DEFAULT '[]', " +
      "created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))"
    ).run();
    await env.DB.prepare(
      "CREATE INDEX IF NOT EXISTS idx_stok_opname_kedai_created ON stok_opname (kedai, created_at)"
    ).run();
  } catch (_) {}
  _paketGSchemaReady.add(env.DB);
}

function normalisasiSatuan(raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30);
  if (!s) return '';
  return Object.prototype.hasOwnProperty.call(SATUAN_SINONIM, s) ? SATUAN_SINONIM[s] : s;
}

function isSatuanKnown(raw) {
  const s = normalisasiSatuan(raw);
  return Boolean(s && Object.prototype.hasOwnProperty.call(SATUAN_INFO, s));
}

function isSatuanValid(raw) {
  return Boolean(normalisasiSatuan(raw));
}

function getKeluargaSatuan(raw) {
  const s = normalisasiSatuan(raw);
  return (s && Object.prototype.hasOwnProperty.call(SATUAN_INFO, s)) ? SATUAN_INFO[s].keluarga : '';
}

function getSatuanSekeluarga(raw) {
  const s = normalisasiSatuan(raw);
  if (!s) return [];
  const kel = getKeluargaSatuan(s);
  if (!kel) return [s];
  return SATUAN_BAHAN_LIST.filter((u) => SATUAN_INFO[u].keluarga === kel);
}

function satuanSekeluarga(satA, satB) {
  const a = normalisasiSatuan(satA);
  const b = normalisasiSatuan(satB);
  if (!a || !b) return false;
  const kelA = getKeluargaSatuan(a);
  const kelB = getKeluargaSatuan(b);
  if (kelA && kelB) return kelA === kelB;
  if (!kelA && !kelB) return a === b;
  return false;
}

function decimalToScaledBigInt(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const fixed = n.toFixed(BASIS_SCALE_DIGITS);
  const neg = fixed.startsWith('-');
  const clean = neg ? fixed.slice(1) : fixed;
  const [intPart, fracPart = ''] = clean.split('.');
  const paddedFrac = fracPart.padEnd(BASIS_SCALE_DIGITS, '0').slice(0, BASIS_SCALE_DIGITS);
  const bi = BigInt(intPart + paddedFrac);
  return neg ? -bi : bi;
}

function scaledBigIntToNumber(bi, extraFactor = 1) {
  const div = BASIS_SCALE_BIGINT * BigInt(extraFactor);
  const neg = bi < 0n;
  const abs = neg ? -bi : bi;
  const whole = abs / div;
  const rem = abs % div;
  if (rem === 0n) {
    const out = Number(whole);
    return neg && out !== 0 ? -out : out;
  }
  const digits = String(div).length - 1;
  const fracStr = String(rem).padStart(digits, '0').replace(/0+$/, '');
  const out = Number(whole.toString() + '.' + fracStr);
  return neg ? -out : out;
}

function keBasisSatuan(qty, satuan) {
  const norm = normalisasiSatuan(satuan);
  if (!norm || !Object.prototype.hasOwnProperty.call(SATUAN_INFO, norm)) return null;
  const scaled = decimalToScaledBigInt(qty);
  if (scaled === null) return null;
  return scaled * BigInt(SATUAN_INFO[norm].faktor);
}

function dariBasisSatuan(basisVal, satuan) {
  const norm = normalisasiSatuan(satuan);
  if (!norm || !Object.prototype.hasOwnProperty.call(SATUAN_INFO, norm)) return null;
  return scaledBigIntToNumber(BigInt(basisVal), SATUAN_INFO[norm].faktor);
}

function konversiSatuan(qty, dariSatuan, keSatuan) {
  const d = normalisasiSatuan(dariSatuan);
  const k = normalisasiSatuan(keSatuan);
  if (!d || !k || !satuanSekeluarga(d, k)) return null;
  if (!Object.prototype.hasOwnProperty.call(SATUAN_INFO, d) || !Object.prototype.hasOwnProperty.call(SATUAN_INFO, k)) {
    return d === k ? roundQty(qty) : null;
  }
  const basis = keBasisSatuan(qty, d);
  if (basis === null) return null;
  return dariBasisSatuan(basis, k);
}

function preparePergerakanStok(env, {
  kedai,
  menuId = null,
  bahanId = null,
  jenis,
  qty,
  stokSebelum,
  stokSesudah,
  sebab = '',
  refJenis = '',
  refId = '',
  olehRole = '',
  olehNama = '',
  nilaiUangSen = null,
  now = new Date().toISOString(),
}) {
  const rid = makeRowIdSafe();
  const hasNilai = nilaiUangSen !== null && nilaiUangSen !== undefined && nilaiUangSen !== '' && Number.isFinite(Number(nilaiUangSen));
  const safeStokSebelum = (stokSebelum === null || stokSebelum === undefined || stokSebelum === '') ? null : Number(stokSebelum);
  const safeStokSesudah = (stokSesudah === null || stokSesudah === undefined || stokSesudah === '') ? null : Number(stokSesudah);
  if (hasNilai) {
    return env.DB.prepare(
      'INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(
      rid,
      kedai,
      menuId,
      bahanId,
      jenis,
      Number(qty),
      safeStokSebelum,
      safeStokSesudah,
      String(sebab || '').slice(0, 200),
      String(refJenis || '').slice(0, 40),
      String(refId || '').slice(0, 64),
      String(olehRole || '').slice(0, 30),
      String(olehNama || '').slice(0, 80),
      Math.round(Number(nilaiUangSen)),
      now
    );
  }
  return env.DB.prepare(
    'INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    rid,
    kedai,
    menuId,
    bahanId,
    jenis,
    Number(qty),
    safeStokSebelum,
    safeStokSesudah,
    String(sebab || '').slice(0, 200),
    String(refJenis || '').slice(0, 40),
    String(refId || '').slice(0, 64),
    String(olehRole || '').slice(0, 30),
    String(olehNama || '').slice(0, 80),
    now
  );
}

function formatBahanRow(b) {
  if (!b) return null;
  const id = b.id || b.$id || '';
  const rawAmb = b.ambang_menipis;
  const ambVal = (rawAmb === null || rawAmb === undefined || String(rawAmb).trim() === '' || !Number.isFinite(Number(rawAmb)) || Number(rawAmb) <= 0)
    ? null
    : roundQty(rawAmb);
  return {
    id,
    $id: id,
    nama: String(b.nama || ''),
    satuan: String(b.satuan || ''),
    stok: parseNullableStokBahan(b.stok),
    harga_beli: (b.harga_beli === null || b.harga_beli === undefined || b.harga_beli === '') ? null : roundQty(b.harga_beli),
    ambang_menipis: ambVal,
    created_at: b.created_at || b.$createdAt || '',
    updated_at: b.updated_at || b.$updatedAt || '',
  };
}

function hitungDetailPorsiDariRincian(rincianRows, bahanById) {
  if (!Array.isArray(rincianRows) || rincianRows.length === 0) return null;
  let minPorsi = Infinity;
  let pembatas = [];
  let pembatasIds = [];
  let adaTracked = false;
  for (const r of rincianRows) {
    const bId = r.bahan_id;
    const b = bahanById instanceof Map ? bahanById.get(bId) : (bahanById && bahanById[bId]);
    // Bahan berstok kosong (NULL) hanya untuk modal — tidak mengunci menu & bukan pembatas
    if (b && isStokBahanKosong(b.stok)) {
      continue;
    }
    adaTracked = true;
    const namaBahan = b ? String(b.nama || bId) : String(bId || '');
    const qtyPerPorsi = Number(r.qty);
    let porsi = 0;
    if (Number.isFinite(qtyPerPorsi) && qtyPerPorsi > 0 && b) {
      const stokNum = Number(b.stok);
      if (Number.isFinite(stokNum) && stokNum > 0) {
        const bSat = normalisasiSatuan(b.satuan);
        const rSat = normalisasiSatuan(r.satuan) || bSat;
        if (bSat && rSat && isSatuanKnown(bSat) && isSatuanKnown(rSat) && satuanSekeluarga(bSat, rSat)) {
          const stokBasis = keBasisSatuan(stokNum, bSat);
          const needBasis = keBasisSatuan(qtyPerPorsi, rSat);
          if (stokBasis !== null && needBasis !== null && needBasis > 0n && stokBasis > 0n) {
            porsi = Number(stokBasis / needBasis);
          }
        } else if ((!bSat && !rSat) || (bSat && rSat && bSat === rSat)) {
          const stokScaled = decimalToScaledBigInt(stokNum);
          const needScaled = decimalToScaledBigInt(qtyPerPorsi);
          if (stokScaled !== null && needScaled !== null && needScaled > 0n && stokScaled > 0n) {
            porsi = Number(stokScaled / needScaled);
          }
        }
      }
    }
    if (porsi < minPorsi) {
      minPorsi = porsi;
      pembatas = [namaBahan];
      pembatasIds = [bId];
    } else if (porsi === minPorsi) {
      if (!pembatasIds.includes(bId)) {
        pembatas.push(namaBahan);
        pembatasIds.push(bId);
      }
    }
  }
  if (!adaTracked) {
    return { porsi: null, pembatas: [], pembatasIds: [] };
  }
  const safePorsi = Number.isFinite(minPorsi) ? Math.max(0, minPorsi) : 0;
  pembatas = Array.from(new Set(pembatas.filter(Boolean))).sort((a, b) => a.localeCompare(b));
  return { porsi: safePorsi, pembatas, pembatasIds };
}

function hitungPorsiDariRincian(rincianRows, bahanById) {
  const detail = hitungDetailPorsiDariRincian(rincianRows, bahanById);
  return detail ? detail.porsi : null;
}

function hitungModalDariRincian(rincianRows, bahanById) {
  if (!Array.isArray(rincianRows) || rincianRows.length === 0) {
    return {
      belum_ada_resep: true,
      lengkap: false,
      modal: null,
      total_diketahui: 0,
      bahan_tanpa_harga: [],
    };
  }
  let subtotal = 0;
  const missing = [];
  const missingIds = new Set();
  for (const r of rincianRows) {
    const bId = r.bahan_id;
    const b = bahanById instanceof Map ? bahanById.get(bId) : (bahanById && bahanById[bId]);
    const namaBahan = b ? String(b.nama || bId) : String(bId || '');
    const satBahan = b ? String(b.satuan || '') : '';
    const hasHarga = Boolean(
      b && b.harga_beli !== null && b.harga_beli !== undefined && String(b.harga_beli).trim() !== ''
      && Number.isFinite(Number(b.harga_beli)) && Number(b.harga_beli) >= 0
    );
    if (!hasHarga) {
      if (!missingIds.has(bId)) {
        missingIds.add(bId);
        missing.push({ id: String(bId || ''), nama: namaBahan, satuan: satBahan });
      }
      continue;
    }
    const qtyNum = Number(r.qty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      if (!missingIds.has(bId)) {
        missingIds.add(bId);
        missing.push({ id: String(bId || ''), nama: namaBahan, satuan: satBahan });
      }
      continue;
    }
    const bSat = normalisasiSatuan(b.satuan);
    const rSat = normalisasiSatuan(r.satuan) || bSat;
    let qtyInBahanUnit = null;
    if (bSat && rSat && satuanSekeluarga(bSat, rSat)) {
      qtyInBahanUnit = konversiSatuan(qtyNum, rSat, bSat);
    } else if (!bSat && !rSat) {
      qtyInBahanUnit = qtyNum;
    }
    if (qtyInBahanUnit === null || !Number.isFinite(qtyInBahanUnit)) {
      if (!missingIds.has(bId)) {
        missingIds.add(bId);
        missing.push({ id: String(bId || ''), nama: namaBahan, satuan: satBahan });
      }
      continue;
    }
    subtotal += qtyInBahanUnit * Number(b.harga_beli);
  }
  missing.sort((a, b) => a.nama.localeCompare(b.nama));
  const totalRounded = roundUang(subtotal);
  const lengkap = missing.length === 0;
  return {
    belum_ada_resep: false,
    lengkap,
    modal: lengkap ? totalRounded : null,
    total_diketahui: totalRounded,
    bahan_tanpa_harga: missing,
  };
}

function hitungInfoResepMenu(allMenus, allRincian, allBahan) {
  const menus = Array.isArray(allMenus) ? allMenus : [];
  const rincian = Array.isArray(allRincian) ? allRincian : [];
  const bahan = Array.isArray(allBahan) ? allBahan : [];
  const bahanMap = new Map(bahan.map((b) => [b.id, b]));
  const resepMenuIds = new Set(menus.filter((m) => m && m.cara_stok === 'resep').map((m) => m.id));
  const rincianByMenu = new Map();
  const usageByBahan = new Map();

  for (const r of rincian) {
    if (!rincianByMenu.has(r.menu_id)) rincianByMenu.set(r.menu_id, []);
    rincianByMenu.get(r.menu_id).push(r);
    if (resepMenuIds.has(r.menu_id) && r.bahan_id) {
      if (!usageByBahan.has(r.bahan_id)) usageByBahan.set(r.bahan_id, new Set());
      usageByBahan.get(r.bahan_id).add(r.menu_id);
    }
  }

  const infoByMenuId = new Map();
  for (const m of menus) {
    if (!m || m.cara_stok !== 'resep') continue;
    const rRows = rincianByMenu.get(m.id) || [];
    if (!rRows.length) {
      infoByMenuId.set(m.id, {
        dari_bahan: false,
        cukup_porsi: null,
        pembatas: [],
        pembatas_ids: [],
        berbagi: false,
        berbagi_bahan: [],
        modal_otomatis: true,
        modal_lengkap: false,
        modal_resep: null,
        modal_bahan_kurang: [],
        modal_belum_ada_resep: true,
      });
      continue;
    }
    const detail = hitungDetailPorsiDariRincian(rRows, bahanMap);
    const modalDetail = hitungModalDariRincian(rRows, bahanMap);
    const sharedNames = [];
    const seenBahan = new Set();
    for (const r of rRows) {
      if (!r.bahan_id || seenBahan.has(r.bahan_id)) continue;
      seenBahan.add(r.bahan_id);
      const users = usageByBahan.get(r.bahan_id);
      if (users && users.size >= 2) {
        const b = bahanMap.get(r.bahan_id);
        sharedNames.push(b ? String(b.nama || r.bahan_id) : String(r.bahan_id));
      }
    }
    sharedNames.sort((a, b) => a.localeCompare(b));
    infoByMenuId.set(m.id, {
      dari_bahan: true,
      cukup_porsi: detail ? detail.porsi : null,
      pembatas: detail ? detail.pembatas : [],
      pembatas_ids: detail ? detail.pembatasIds : [],
      berbagi: sharedNames.length > 0,
      berbagi_bahan: sharedNames,
      modal_otomatis: true,
      modal_lengkap: modalDetail.lengkap,
      modal_resep: modalDetail.lengkap ? modalDetail.modal : null,
      modal_bahan_kurang: modalDetail.bahan_tanpa_harga.map((x) => x.nama),
      modal_belum_ada_resep: false,
    });
  }
  return infoByMenuId;
}

async function prepareHitungUlangPorsiMenu(env, kedai, menuIds, now, stokOverrideByBahanId = null, preloaded = null, hargaOverrideByBahanId = null) {
  const uniqueIds = Array.from(new Set((Array.isArray(menuIds) ? menuIds : []).filter(Boolean)));
  if (!uniqueIds.length) return { stmts: [], updatedMenus: [], porsiByMenuId: new Map() };
  const allRincian = preloaded && preloaded.allRincian
    ? preloaded.allRincian
    : await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [kedai]);
  const allBahan = preloaded && preloaded.allBahan
    ? preloaded.allBahan
    : await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [kedai]);
  const allMenus = preloaded && preloaded.allMenus
    ? preloaded.allMenus
    : await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [kedai]);

  const bahanMap = new Map();
  for (const b of allBahan) {
    const rawOverride = (stokOverrideByBahanId && stokOverrideByBahanId.has(b.id))
      ? stokOverrideByBahanId.get(b.id)
      : b.stok;
    const stokVal = parseNullableStokBahan(rawOverride);
    const hasHargaOverride = Boolean(hargaOverrideByBahanId && hargaOverrideByBahanId.has(b.id));
    const hargaVal = hasHargaOverride ? hargaOverrideByBahanId.get(b.id) : b.harga_beli;
    bahanMap.set(b.id, { ...b, stok: stokVal, harga_beli: hargaVal });
  }
  const menuMap = new Map(allMenus.map((m) => [m.id, m]));
  const rincianByMenu = new Map();
  for (const r of allRincian) {
    if (!rincianByMenu.has(r.menu_id)) rincianByMenu.set(r.menu_id, []);
    rincianByMenu.get(r.menu_id).push(r);
  }

  const stmts = [];
  const updatedMenus = [];
  const porsiByMenuId = new Map();
  const updatedMenusById = new Map();
  for (const mid of uniqueIds) {
    const rRows = rincianByMenu.get(mid) || [];
    if (!rRows.length) continue;
    const mRow = menuMap.get(mid);
    if (!mRow || String(mRow.cara_stok || '').trim().toLowerCase() !== 'resep') continue;
    const porsiBaru = hitungPorsiDariRincian(rRows, bahanMap);
    porsiByMenuId.set(mid, porsiBaru);
    const stokLama = Math.max(0, Number(mRow.stok) || 0);
    const modalDetail = hitungModalDariRincian(rRows, bahanMap);
    const modalLama = Number(mRow.modal) || 0;
    const modalBaru = modalDetail.lengkap ? modalDetail.modal : modalLama;
    const modalBerubah = modalDetail.lengkap && modalBaru !== modalLama;
    if (modalBerubah) {
      stmts.push(
        env.DB.prepare('UPDATE menus SET modal = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(modalBaru, now, mid, kedai)
      );
    }
    const nextRow = {
      ...mRow,
      stok: porsiBaru,
      cukup_porsi: porsiBaru,
      modal: modalBaru,
      modal_otomatis: true,
      modal_lengkap: modalDetail.lengkap,
      modal_resep: modalDetail.lengkap ? modalDetail.modal : null,
      modal_bahan_kurang: modalDetail.bahan_tanpa_harga.map((x) => x.nama),
      modal_belum_ada_resep: false,
      updated_at: now,
      $updatedAt: now,
    };
    updatedMenusById.set(mid, nextRow);
    // Tahap 4: kolom menus.stok tidak diubah untuk menu cara_stok === 'resep' agar stok porsi lama tetap tersimpan utuh tanpa dipakai/tampil.
    updatedMenus.push({
      menu_id: mid,
      nama: String(mRow.nama || ''),
      stok_sebelum: stokLama,
      stok_sesudah: porsiBaru,
      modal_sebelum: modalLama,
      modal_sesudah: modalBaru,
      modal_lengkap: modalDetail.lengkap,
      modal_bahan_kurang: modalDetail.bahan_tanpa_harga.map((x) => x.nama),
      menuRow: nextRow,
    });
  }
  const updatedAllBahan = allBahan.map((b) => (bahanMap.has(b.id) ? bahanMap.get(b.id) : b));
  const updatedAllMenus = allMenus.map((m) => (updatedMenusById.has(m.id) ? updatedMenusById.get(m.id) : m));
  return {
    stmts,
    updatedMenus,
    porsiByMenuId,
    preloaded: { allMenus: updatedAllMenus, allRincian, allBahan: updatedAllBahan },
  };
}

async function hitungUlangPorsiDariBahan(env, kedai, bahanIds, now, stokOverrideByBahanId = null, preloaded = null, hargaOverrideByBahanId = null) {
  const targetSet = new Set((Array.isArray(bahanIds) ? bahanIds : []).filter(Boolean));
  if (!targetSet.size) return { stmts: [], updatedMenus: [], porsiByMenuId: new Map(), menuIds: [] };
  const allRincian = preloaded && preloaded.allRincian
    ? preloaded.allRincian
    : await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [kedai]);
  const affectedMenuIds = [];
  for (const r of allRincian) {
    if (targetSet.has(r.bahan_id)) affectedMenuIds.push(r.menu_id);
  }
  const res = await prepareHitungUlangPorsiMenu(env, kedai, affectedMenuIds, now, stokOverrideByBahanId, {
    ...(preloaded || {}),
    allRincian,
  }, hargaOverrideByBahanId);
  return { ...res, menuIds: Array.from(new Set(affectedMenuIds)) };
}

async function buildReturOrderStokStmts(env, auth, existing, orderId, primaryStmt, now, sebab) {
  const menuId = String(existing.menu_id || '').trim();
  if (!menuId) return { didRetur: false, stmts: [], updatedMenus: [] };
  const menuRow = await d1First(env, 'menus', 'SELECT * FROM menus WHERE id = ? AND kedai = ? LIMIT 1', [menuId, auth.kode]);
  if (!menuRow) return { didRetur: false, stmts: [], updatedMenus: [] };

  const orderQty = Math.max(1, Math.floor(Number(existing.qty) || 1));
  const actor = getActorFromAuth(auth);
  const rincianRows = await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]);

  const caraMenu = normCaraStok(menuRow.cara_stok);
  if (caraMenu === 'tidak') {
    return { didRetur: false, isBahan: false, stmts: [primaryStmt], updatedMenus: [] };
  }
  const isResepMode = caraMenu === 'resep';
  if (!isResepMode) {
    const stokSebelum = Number(menuRow.stok) || 0;
    const stokSesudah = stokSebelum + orderQty;
    const incMenuStmt = env.DB.prepare('UPDATE menus SET stok = stok + ?, updated_at = ? WHERE id = ? AND kedai = ?')
      .bind(orderQty, now, menuId, auth.kode);
    const psStmt = preparePergerakanStok(env, {
      kedai: auth.kode,
      menuId,
      jenis: 'retur',
      qty: orderQty,
      stokSebelum,
      stokSesudah,
      sebab,
      refJenis: 'order',
      refId: orderId,
      olehRole: actor.oleh_role,
      olehNama: actor.oleh_nama,
      now,
    });
    const updatedMenus = [];
    if ((stokSebelum <= 0 && stokSesudah > 0) || Number(menuRow.tampil_sisa_katalog) === 1) {
      updatedMenus.push({
        menu_id: menuId,
        nama: String(menuRow.nama || ''),
        stok_sebelum: stokSebelum,
        stok_sesudah: stokSesudah,
        menuRow: { ...menuRow, stok: stokSesudah, updated_at: now, $updatedAt: now },
      });
    }
    return {
      didRetur: true,
      isBahan: false,
      stmts: [primaryStmt, incMenuStmt, psStmt],
      updatedMenus,
    };
  }
  if (!rincianRows.length) {
    return { didRetur: false, isBahan: true, stmts: [], updatedMenus: [] };
  }

  const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
  const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
  const stmts = [primaryStmt];
  const overrideMap = new Map();
  const touchedBahanIds = [];
  for (const r of rincianRows) {
    const b = bahanMap.get(r.bahan_id);
    if (!b) continue;
    // Retur ke bahan berstok kosong (NULL) tidak boleh mengubahnya jadi angka
    if (!overrideMap.has(b.id) && isStokBahanKosong(b.stok)) continue;
    const before = overrideMap.has(b.id) ? overrideMap.get(b.id) : roundQty(b.stok);
    const bSat = normalisasiSatuan(b.satuan);
    const rSat = normalisasiSatuan(r.satuan) || bSat;
    let retQty = 0;
    let after = before;
    if (bSat && rSat && isSatuanKnown(bSat) && isSatuanKnown(rSat) && satuanSekeluarga(bSat, rSat)) {
      const needBasis = keBasisSatuan(r.qty, rSat);
      const beforeBasis = keBasisSatuan(before, bSat);
      if (needBasis !== null && beforeBasis !== null && needBasis > 0n) {
        const retBasis = needBasis * BigInt(orderQty);
        retQty = dariBasisSatuan(retBasis, bSat);
        after = dariBasisSatuan(beforeBasis + retBasis, bSat);
      }
    } else if ((!bSat && !rSat) || (bSat && rSat && bSat === rSat)) {
      const rScaled = decimalToScaledBigInt(r.qty);
      const bScaled = decimalToScaledBigInt(before);
      if (rScaled !== null && bScaled !== null && rScaled > 0n) {
        const retScaled = rScaled * BigInt(orderQty);
        retQty = scaledBigIntToNumber(retScaled, 1);
        after = scaledBigIntToNumber(bScaled + retScaled, 1);
      }
    }
    if (retQty <= 0) continue;
    overrideMap.set(b.id, after);
    touchedBahanIds.push(b.id);
    stmts.push(
      env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
        .bind(after, now, b.id, auth.kode)
    );
    stmts.push(
      preparePergerakanStok(env, {
        kedai: auth.kode,
        menuId,
        bahanId: b.id,
        jenis: 'retur',
        qty: retQty,
        stokSebelum: before,
        stokSesudah: after,
        sebab,
        refJenis: 'order',
        refId: orderId,
        olehRole: actor.oleh_role,
        olehNama: actor.oleh_nama,
        now,
      })
    );
  }
  if (!touchedBahanIds.length) {
    return { didRetur: false, isBahan: true, stmts: [primaryStmt], updatedMenus: [] };
  }
  const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, touchedBahanIds, now, overrideMap, { allBahan });
  stmts.push(...recalc.stmts);
  const menuStokSebelum = hitungPorsiDariRincian(rincianRows, bahanMap);
  const menuStokSesudah = recalc.porsiByMenuId.has(menuId) ? recalc.porsiByMenuId.get(menuId) : menuStokSebelum;
  if (menuStokSebelum !== null || menuStokSesudah !== null) {
    stmts.push(
      preparePergerakanStok(env, {
        kedai: auth.kode,
        menuId,
        bahanId: null,
        jenis: 'retur',
        qty: orderQty,
        stokSebelum: menuStokSebelum,
        stokSesudah: menuStokSesudah,
        sebab,
        refJenis: 'order',
        refId: orderId,
        olehRole: actor.oleh_role,
        olehNama: actor.oleh_nama,
        now,
      })
    );
  }
  return { didRetur: true, isBahan: true, stmts, updatedMenus: recalc.updatedMenus, preloaded: recalc.preloaded };
}

function getSemakPagiCandidates(allMenus, allBahan, todayYmd, tz, formatYmdFn) {
  const menus = Array.isArray(allMenus) ? allMenus : [];
  const bahan = Array.isArray(allBahan) ? allBahan : [];
  const habisLama = [];
  const sisaPorsi = [];
  const menuMinus = [];
  const bahanMinus = [];

  for (const m of menus) {
    if (!m) continue;
    const id = m.id || m.$id || '';
    const nama = String(m.nama || id);
    const cara = normCaraStok(m.cara_stok);
    const ditandaiHabis = Number(m.ditandai_habis) === 1;
    const stokNum = Number(m.stok) || 0;
    const ditandaiPada = String(m.ditandai_habis_pada || '').trim();

    if (ditandaiHabis) {
      let sebelumHariIni = false;
      if (!ditandaiPada) {
        sebelumHariIni = true;
      } else {
        const dt = new Date(ditandaiPada);
        if (Number.isNaN(dt.getTime())) {
          sebelumHariIni = true;
        } else {
          const ymd = formatYmdFn(dt, tz);
          sebelumHariIni = Boolean(ymd && ymd < todayYmd);
        }
      }
      if (sebelumHariIni) {
        habisLama.push({
          menu_id: id,
          nama,
          cara_stok: cara,
          ditandai_habis_pada: ditandaiPada,
          ditandai_habis_oleh: String(m.ditandai_habis_oleh || ''),
        });
      }
    } else if (cara === 'porsi') {
      if (stokNum > 0) {
        const stokInt = Math.floor(stokNum);
        const hasModal = m.modal !== null && m.modal !== undefined && String(m.modal).trim() !== '' && Number.isFinite(Number(m.modal)) && Number(m.modal) >= 0;
        const modalUnit = hasModal ? Number(m.modal) : null;
        const nilaiRugiSen = hasModal ? Math.round(stokInt * modalUnit * 100) : null;
        sisaPorsi.push({
          menu_id: id,
          nama,
          stok: stokInt,
          modal: hasModal ? roundUang(modalUnit) : null,
          nilai_rugi_sen: nilaiRugiSen,
          nilai_rugi: nilaiRugiSen !== null ? nilaiRugiSen / 100 : null,
        });
      }
    }

    if (cara === 'porsi' && stokNum < 0) {
      menuMinus.push({
        menu_id: id,
        nama,
        stok: stokNum,
      });
    }
  }

  for (const b of bahan) {
    if (!b || isStokBahanKosong(b.stok)) continue;
    const stokNum = roundQty(b.stok);
    if (stokNum < 0) {
      bahanMinus.push({
        bahan_id: b.id || b.$id || '',
        nama: String(b.nama || ''),
        satuan: String(b.satuan || ''),
        stok: stokNum,
      });
    }
  }

  habisLama.sort((a, b) => a.nama.localeCompare(b.nama));
  sisaPorsi.sort((a, b) => a.nama.localeCompare(b.nama));
  menuMinus.sort((a, b) => a.stok - b.stok || a.nama.localeCompare(b.nama));
  bahanMinus.sort((a, b) => a.stok - b.stok || a.nama.localeCompare(b.nama));

  const perluSemak = habisLama.length > 0 || sisaPorsi.length > 0 || menuMinus.length > 0 || bahanMinus.length > 0;
  return { perluSemak, habisLama, sisaPorsi, menuMinus, bahanMinus };
}

function formatMasalahVerifikasi(masalah, opts = {}) {
  const list = Array.isArray(masalah) ? masalah : [];
  if (!list.length) return '';
  const hideBahan = Boolean(opts.hideBahanInfo);
  return list.map((it) => {
    const nama = String(it.nama || it.menu_id || it.order_id || 'Menu');
    if (it.alasan === 'ditandai_habis') {
      return `"${nama}" sedang ditandai habis`;
    }
    if (it.alasan === 'menu_tidak_ditemukan') {
      return `"${nama}" tidak ditemukan`;
    }
    if (it.alasan === 'rincian_tidak_valid') {
      return hideBahan
        ? `"${nama}" tidak mencukupi`
        : `"${nama}": ${it.detail || 'rincian bahan tidak valid'}`;
    }
    if (it.bahan_nama && !hideBahan) {
      const sat = it.satuan ? ' ' + it.satuan : '';
      return `"${nama}" (bahan "${it.bahan_nama}" sisa ${roundQty(it.tersedia_bahan)}${sat}, butuh ${roundQty(it.butuh_bahan)}${sat})`;
    }
    return `"${nama}" tidak cukup (sisa ${Math.max(0, Math.floor(Number(it.tersedia) || 0))}, minta ${Math.max(0, Math.floor(Number(it.diminta) || 0))})`;
  }).join('; ');
}

function summarizeOrderItemsForLog(orderRows) {
  return (Array.isArray(orderRows) ? orderRows : []).map((o) => {
    const nama = String(o.menu || o.menu_id || o.id || 'Item');
    const qty = Math.max(1, Math.floor(Number(o.qty) || 1));
    return `${nama} x${qty}`;
  }).join(', ');
}

async function buildVerifikasiOrdersPlan(env, auth, orderRows, options = {}) {
  const rows = Array.isArray(orderRows) ? orderRows.filter(Boolean) : [];
  if (!rows.length) {
    return {
      ok: true,
      stmts: [],
      updatedMenus: [],
      masalah: [],
      isPaksa: false,
      logAksi: '',
      logDetail: '',
      olehStr: '',
    };
  }

  const now = options.now || new Date().toISOString();
  const allowNegative = Boolean(options.allowNegative);
  const allowSoldOut = Boolean(options.isWebhookBayar && options.allowSoldOut);
  const paksa = Boolean(options.paksa);
  const hideBahanInfo = Boolean(options.hideBahanInfo);
  const actor = options.actorOverride || getActorFromAuth(auth, options.pelayanName || options.kasirName || '');
  const actorNama = String(actor.oleh_nama || (auth && auth.role ? auth.role.toUpperCase() : 'STAF')).slice(0, 80);
  const actorRole = String(actor.oleh_role || (auth && auth.role ? auth.role : 'staf')).slice(0, 30);
  const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
  const sebabPrefix = String(options.sebabPrefix || 'Verifikasi order').trim();

  const [allMenus, allRincian, allBahan] = await Promise.all([
    d1All(env, 'menus', 'SELECT id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, tampil_sisa_katalog, created_at, updated_at FROM menus WHERE kedai = ?', [auth.kode]),
    d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
    d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
  ]);

  const menuMap = new Map(allMenus.map((m) => [m.id, m]));
  const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
  const rincianByMenu = new Map();
  for (const r of allRincian) {
    if (!rincianByMenu.has(r.menu_id)) rincianByMenu.set(r.menu_id, []);
    rincianByMenu.get(r.menu_id).push(r);
  }

  // Working stock trackers so shared menus & shared ingredients within one group are summed accurately
  const remMenuStok = new Map();
  for (const m of allMenus) {
    remMenuStok.set(m.id, Number(m.stok) || 0);
  }
  const remBahanTrack = new Map();
  for (const b of allBahan) {
    if (isStokBahanKosong(b.stok)) {
      remBahanTrack.set(b.id, { mode: 'kosong', sat: normalisasiSatuan(b.satuan), val: null, curReal: null });
      continue;
    }
    const bSat = normalisasiSatuan(b.satuan);
    if (bSat && isSatuanKnown(bSat)) {
      const bi = keBasisSatuan(b.stok, bSat);
      remBahanTrack.set(b.id, { mode: 'basis', sat: bSat, val: bi !== null ? bi : 0n, curReal: roundQty(b.stok) });
    } else {
      const sc = decimalToScaledBigInt(b.stok);
      remBahanTrack.set(b.id, { mode: 'scaled', sat: bSat, val: sc !== null ? sc : 0n, curReal: roundQty(b.stok) });
    }
  }

  const masalah = [];
  let hasKurang = false;
  let hasBahanKurang = false;
  let hasHabis = false;
  let hasFatal = false;
  const stmts = [];
  const touchedBahanIds = new Set();
  const touchedPorsiMenuIds = new Set();
  const porsiBeforeByMenu = new Map();

  for (const ord of rows) {
    const orderId = String(ord.id || ord.$id || '').trim();
    const menuId = String(ord.menu_id || '').trim();
    const qty = Math.max(1, Math.floor(Number(ord.qty) || 1));
    const meja = String(ord.meja || '-');
    const menuRow = menuId ? menuMap.get(menuId) : null;
    if (!menuRow) {
      hasFatal = true;
      masalah.push({
        order_id: orderId,
        menu_id: menuId,
        nama: String(ord.menu || menuId || 'Menu'),
        diminta: qty,
        tersedia: 0,
        alasan: 'menu_tidak_ditemukan',
        habis: true,
      });
      continue;
    }

    const namaMenu = String(menuRow.nama || ord.menu || menuId);
    if (Number(menuRow.ditandai_habis) === 1) {
      hasHabis = true;
      masalah.push({
        order_id: orderId,
        menu_id: menuId,
        nama: namaMenu,
        diminta: qty,
        tersedia: 0,
        alasan: 'ditandai_habis',
        habis: true,
      });
    }

    const caraMenu = normCaraStok(menuRow.cara_stok);
    if (caraMenu === 'tidak') {
      continue;
    }
    const isResepMode = caraMenu === 'resep';
    if (!isResepMode) {
      const stokSebelum = remMenuStok.get(menuId) ?? 0;
      const stokSesudah = stokSebelum - qty;
      if (!porsiBeforeByMenu.has(menuId)) porsiBeforeByMenu.set(menuId, stokSebelum);
      touchedPorsiMenuIds.add(menuId);
      if (stokSebelum < qty) {
        hasKurang = true;
        masalah.push({
          order_id: orderId,
          menu_id: menuId,
          nama: namaMenu,
          diminta: qty,
          tersedia: Math.max(0, Math.floor(stokSebelum)),
          alasan: 'stok_kurang',
          habis: stokSebelum <= 0,
        });
      }
      remMenuStok.set(menuId, stokSesudah);
      stmts.push(
        env.DB.prepare('UPDATE menus SET stok = stok - ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(qty, now, menuId, auth.kode)
      );
      stmts.push(
        preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId,
          jenis: 'jual',
          qty: -qty,
          stokSebelum,
          stokSesudah,
          sebab: `${sebabPrefix} ${meja} (tunggu->baru)`,
          refJenis: 'order',
          refId: orderId,
          olehRole: actorRole,
          olehNama: actorNama,
          now,
        })
      );
    } else {
      const rRows = rincianByMenu.get(menuId) || [];
      if (!rRows.length) {
        hasKurang = true;
        masalah.push({
          order_id: orderId,
          menu_id: menuId,
          nama: namaMenu,
          diminta: qty,
          tersedia: 0,
          alasan: 'rincian_tidak_valid',
          detail: 'menu resep belum punya rincian bahan',
          habis: true,
        });
        continue;
      }

      // Compute working bahan snapshot BEFORE this order for menu-level pergerakan_stok
      const workingBahanMapBefore = new Map();
      for (const b of allBahan) {
        const tr = remBahanTrack.get(b.id);
        workingBahanMapBefore.set(b.id, { ...b, stok: tr ? tr.curReal : parseNullableStokBahan(b.stok) });
      }
      const menuPorsiSebelum = hitungPorsiDariRincian(rRows, workingBahanMapBefore);

      for (const r of rRows) {
        const b = bahanMap.get(r.bahan_id);
        const tr = remBahanTrack.get(r.bahan_id);
        const qtyPerPorsi = Number(r.qty) || 0;
        if (!b || !tr || qtyPerPorsi <= 0) {
          hasFatal = true;
          masalah.push({
            order_id: orderId,
            menu_id: menuId,
            nama: namaMenu,
            diminta: qty,
            tersedia: 0,
            alasan: 'rincian_tidak_valid',
            detail: `bahan "${r.bahan_id}" tidak ditemukan atau qty tidak valid`,
            habis: true,
          });
          continue;
        }
        // Bahan berstok kosong (NULL) hanya untuk modal — tidak dicek & tidak dipotong
        if (tr.mode === 'kosong') {
          continue;
        }
        const availReal = tr.curReal;
        let needReal = 0;
        let afterReal = availReal;
        let cukup = false;
        if (tr.mode === 'basis') {
          const rSat = normalisasiSatuan(r.satuan) || tr.sat;
          if (!rSat || !satuanSekeluarga(tr.sat, rSat)) {
            hasFatal = true;
            masalah.push({
              order_id: orderId,
              menu_id: menuId,
              nama: namaMenu,
              diminta: qty,
              tersedia: 0,
              alasan: 'rincian_tidak_valid',
              detail: `satuan rincian "${r.satuan || ''}" tidak sekeluarga dengan bahan "${b.nama || r.bahan_id}" (${b.satuan || ''})`,
              habis: true,
            });
            continue;
          }
          const needPerBasis = keBasisSatuan(qtyPerPorsi, rSat);
          if (needPerBasis === null || needPerBasis <= 0n) {
            hasFatal = true;
            masalah.push({
              order_id: orderId,
              menu_id: menuId,
              nama: namaMenu,
              diminta: qty,
              tersedia: 0,
              alasan: 'rincian_tidak_valid',
              detail: `qty bahan "${b.nama || r.bahan_id}" tidak valid`,
              habis: true,
            });
            continue;
          }
          const needBasis = needPerBasis * BigInt(qty);
          needReal = dariBasisSatuan(needBasis, tr.sat);
          const afterBasis = tr.val - needBasis;
          afterReal = dariBasisSatuan(afterBasis, tr.sat);
          cukup = tr.val >= needBasis;
          tr.val = afterBasis;
          tr.curReal = afterReal;
        } else {
          const rSat = normalisasiSatuan(r.satuan) || tr.sat;
          if ((tr.sat && rSat !== tr.sat) || (!tr.sat && rSat)) {
            hasFatal = true;
            masalah.push({
              order_id: orderId,
              menu_id: menuId,
              nama: namaMenu,
              diminta: qty,
              tersedia: 0,
              alasan: 'rincian_tidak_valid',
              detail: `satuan rincian "${r.satuan || ''}" tidak sekeluarga dengan bahan "${b.nama || r.bahan_id}"`,
              habis: true,
            });
            continue;
          }
          const needPerScaled = decimalToScaledBigInt(qtyPerPorsi);
          if (needPerScaled === null || needPerScaled <= 0n) {
            hasFatal = true;
            masalah.push({
              order_id: orderId,
              menu_id: menuId,
              nama: namaMenu,
              diminta: qty,
              tersedia: 0,
              alasan: 'rincian_tidak_valid',
              detail: `qty bahan "${b.nama || r.bahan_id}" tidak valid`,
              habis: true,
            });
            continue;
          }
          const needScaled = needPerScaled * BigInt(qty);
          needReal = scaledBigIntToNumber(needScaled, 1);
          const afterScaled = tr.val - needScaled;
          afterReal = scaledBigIntToNumber(afterScaled, 1);
          cukup = tr.val >= needScaled;
          tr.val = afterScaled;
          tr.curReal = afterReal;
        }
        if (!cukup) {
          // Kunci lunak kira resep: kekurangan bahan dicatat sebagai peringatan tanpa menolak verifikasi.
          hasBahanKurang = true;
          masalah.push({
            order_id: orderId,
            menu_id: menuId,
            nama: namaMenu,
            bahan_id: b.id,
            bahan_nama: String(b.nama || b.id),
            satuan: String(b.satuan || ''),
            diminta: qty,
            tersedia: menuPorsiSebelum ?? 0,
            tersedia_bahan: availReal,
            butuh_bahan: needReal,
            alasan: 'bahan_kurang',
            habis: false,
          });
        }
        touchedBahanIds.add(b.id);
        stmts.push(
          preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId,
            bahanId: b.id,
            jenis: 'jual',
            qty: -needReal,
            stokSebelum: availReal,
            stokSesudah: afterReal,
            sebab: `${sebabPrefix} ${meja} (tunggu->baru)`,
            refJenis: 'order',
            refId: orderId,
            olehRole: actorRole,
            olehNama: actorNama,
            now,
          })
        );
      }

      const workingBahanMapAfter = new Map();
      for (const b of allBahan) {
        const tr = remBahanTrack.get(b.id);
        workingBahanMapAfter.set(b.id, { ...b, stok: tr ? tr.curReal : parseNullableStokBahan(b.stok) });
      }
      const menuPorsiSesudah = hitungPorsiDariRincian(rRows, workingBahanMapAfter);
      if (menuPorsiSebelum !== null || menuPorsiSesudah !== null) {
        stmts.push(
          preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId,
            bahanId: null,
            jenis: 'jual',
            qty: -qty,
            stokSebelum: menuPorsiSebelum,
            stokSesudah: menuPorsiSesudah,
            sebab: `${sebabPrefix} ${meja} (tunggu->baru)`,
            refJenis: 'order',
            refId: orderId,
            olehRole: actorRole,
            olehNama: actorNama,
            now,
          })
        );
      }
    }
  }

  const msgMasalah = formatMasalahVerifikasi(masalah, { hideBahanInfo });
  if (hasFatal) {
    return {
      ok: false,
      status: 400,
      insufficientStock: hasKurang,
      markedSoldOut: hasHabis,
      needConfirm: false,
      masalah,
      error: `Verifikasi ditolak: ${msgMasalah}. Pesanan tetap menunggu.`,
    };
  }
  if ((hasHabis && !allowSoldOut) || (hasKurang && !allowNegative)) {
    return {
      ok: false,
      status: 400,
      insufficientStock: hasKurang,
      markedSoldOut: hasHabis,
      needConfirm: false,
      masalah,
      error: `Verifikasi ditolak: ${msgMasalah}. Pesanan tetap menunggu.`,
    };
  }
  if ((hasHabis || hasKurang) && !paksa) {
    return {
      ok: false,
      status: 409,
      insufficientStock: hasKurang,
      markedSoldOut: hasHabis,
      needConfirm: true,
      masalah,
      error: `Peringatan: ${msgMasalah}. Konfirmasi paksa untuk tetap memverifikasi ke Dapur?`,
    };
  }

  // Final UPDATE statements per touched ingredient (net total across all orders in batch)
  const overrideMap = new Map();
  const finalBahanStmts = [];
  for (const bId of touchedBahanIds) {
    const tr = remBahanTrack.get(bId);
    if (!tr) continue;
    overrideMap.set(bId, tr.curReal);
    finalBahanStmts.push(
      env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
        .bind(tr.curReal, now, bId, auth.kode)
    );
  }

  const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, Array.from(touchedBahanIds), now, overrideMap, { allBahan, allRincian, allMenus });
  const updatedMenusMap = new Map();
  for (const u of (recalc.updatedMenus || [])) {
    updatedMenusMap.set(u.menu_id, u);
  }
  for (const mid of touchedPorsiMenuIds) {
    const mRow = menuMap.get(mid);
    if (!mRow) continue;
    const afterStok = remMenuStok.get(mid) ?? 0;
    updatedMenusMap.set(mid, {
      menu_id: mid,
      nama: String(mRow.nama || ''),
      stok_sebelum: porsiBeforeByMenu.get(mid) ?? (Number(mRow.stok) || 0),
      stok_sesudah: afterStok,
      menuRow: { ...mRow, stok: afterStok, updated_at: now, $updatedAt: now },
    });
  }

  const isPaksa = Boolean(paksa && (hasKurang || hasHabis));
  const reasons = [];
  if (hasKurang) reasons.push('minus');
  if (hasHabis) reasons.push('ditandai_habis');
  const mejaLabel = String(rows[0].meja || '-');
  const itemSummary = summarizeOrderItemsForLog(rows);
  const logAksi = isPaksa ? 'VERIFIKASI_PAKSA' : 'VERIFIKASI_ORDER';
  const grupTag = options.grupLabel ? `grup ${options.grupLabel} • ` : (rows.length > 1 ? `grup ${rows.length} item • ` : '');
  const logDetail = isPaksa
    ? `${mejaLabel} • ${grupTag}PAKSA [${reasons.join(',')}] • ${itemSummary} • oleh ${olehStr} • ${now}`
    : `${mejaLabel} • ${grupTag}${itemSummary} • diverifikasi oleh ${olehStr} • ${now}`;
  const logStmt = prepareLogStok(env, {
    kedai: auth.kode,
    aksi: logAksi,
    detail: logDetail,
    oleh: olehStr,
    dari: 'tunggu',
    ke: 'baru',
    now,
  });

  const updatedAllMenus = allMenus.map((m) => (remMenuStok.has(m.id) ? { ...m, stok: remMenuStok.get(m.id) } : m));
  const updatedAllBahan = allBahan.map((b) => (overrideMap.has(b.id) ? { ...b, stok: overrideMap.get(b.id) } : b));

  return {
    ok: true,
    stmts: [...finalBahanStmts, ...stmts, ...recalc.stmts, logStmt],
    updatedMenus: Array.from(updatedMenusMap.values()),
    preloaded: { allMenus: updatedAllMenus, allRincian, allBahan: updatedAllBahan },
    masalah,
    isPaksa,
    hasKurang,
    hasBahanKurang,
    bahanKurangWarning: hasBahanKurang,
    hasHabis,
    logAksi,
    logDetail,
    olehStr,
  };
}

export {
  SATUAN_BAHAN_LIST,
  SATUAN_INFO,
  SATUAN_SINONIM,
  ALASAN_KURANG_BAHAN_LIST,
  normCaraStok,
  isStokBahanKosong,
  parseNullableStokBahan,
  ensurePaketEColumns,
  ensurePaketGSchema,
  parseOptionalAmbangMenipis,
  parseOptionalAmbangMenu,
  ALASAN_OPNAME_KURANG_LIST,
  normalisasiAlasanOpnameKurang,
  normalisasiAlasanKurangBahan,
  normalisasiSatuan,
  isSatuanKnown,
  isSatuanValid,
  getKeluargaSatuan,
  getSatuanSekeluarga,
  satuanSekeluarga,
  keBasisSatuan,
  dariBasisSatuan,
  konversiSatuan,
  decimalToScaledBigInt,
  scaledBigIntToNumber,
  preparePergerakanStok,
  prepareLogStok,
  formatBahanRow,
  hitungDetailPorsiDariRincian,
  hitungPorsiDariRincian,
  hitungModalDariRincian,
  hitungInfoResepMenu,
  prepareHitungUlangPorsiMenu,
  hitungUlangPorsiDariBahan,
  buildReturOrderStokStmts,
  buildVerifikasiOrdersPlan,
  formatMasalahVerifikasi,
  getSemakPagiCandidates,
};
