// worker/stok.mjs - Stock movement, ingredient formatting, recipe portion recalculation, and order return stock helpers extracted from worker.mjs
import { makeRowIdSafe, roundQty } from './helpers.mjs';
import { d1All, d1First } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';

const SATUAN_BAHAN_LIST = ['gram', 'kilo', 'ml', 'liter', 'pcs', 'potong', 'biji'];
const ALASAN_KURANG_BAHAN_LIST = ['rusak', 'tumpah', 'makan staf', 'lain-lain'];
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
  gram: { keluarga: 'berat', faktor: 1, basis: 'gram' },
  kilo: { keluarga: 'berat', faktor: 1000, basis: 'gram' },
  ml: { keluarga: 'volume', faktor: 1, basis: 'ml' },
  liter: { keluarga: 'volume', faktor: 1000, basis: 'ml' },
  pcs: { keluarga: 'pcs', faktor: 1, basis: 'pcs' },
  potong: { keluarga: 'potong', faktor: 1, basis: 'potong' },
  biji: { keluarga: 'biji', faktor: 1, basis: 'biji' },
};
const BASIS_SCALE_DIGITS = 6;
const BASIS_SCALE_BIGINT = 1000000n;

function normalisasiSatuan(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SATUAN_INFO, s) ? s : '';
}

function isSatuanValid(raw) {
  return Boolean(normalisasiSatuan(raw));
}

function getKeluargaSatuan(raw) {
  const s = normalisasiSatuan(raw);
  return s ? SATUAN_INFO[s].keluarga : '';
}

function getSatuanSekeluarga(raw) {
  const kel = getKeluargaSatuan(raw);
  if (!kel) return [];
  return SATUAN_BAHAN_LIST.filter((u) => SATUAN_INFO[u].keluarga === kel);
}

function satuanSekeluarga(satA, satB) {
  const kelA = getKeluargaSatuan(satA);
  const kelB = getKeluargaSatuan(satB);
  return Boolean(kelA && kelB && kelA === kelB);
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
  if (!norm) return null;
  const scaled = decimalToScaledBigInt(qty);
  if (scaled === null) return null;
  return scaled * BigInt(SATUAN_INFO[norm].faktor);
}

function dariBasisSatuan(basisVal, satuan) {
  const norm = normalisasiSatuan(satuan);
  if (!norm) return null;
  return scaledBigIntToNumber(BigInt(basisVal), SATUAN_INFO[norm].faktor);
}

function konversiSatuan(qty, dariSatuan, keSatuan) {
  const d = normalisasiSatuan(dariSatuan);
  const k = normalisasiSatuan(keSatuan);
  if (!d || !k || !satuanSekeluarga(d, k)) return null;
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
  now = new Date().toISOString(),
}) {
  const rid = makeRowIdSafe();
  return env.DB.prepare(
    'INSERT INTO pergerakan_stok (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    rid,
    kedai,
    menuId,
    bahanId,
    jenis,
    Number(qty),
    Number(stokSebelum),
    Number(stokSesudah),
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
  return {
    id,
    $id: id,
    nama: String(b.nama || ''),
    satuan: String(b.satuan || ''),
    stok: roundQty(b.stok),
    harga_beli: (b.harga_beli === null || b.harga_beli === undefined || b.harga_beli === '') ? null : roundQty(b.harga_beli),
    created_at: b.created_at || b.$createdAt || '',
    updated_at: b.updated_at || b.$updatedAt || '',
  };
}

function hitungDetailPorsiDariRincian(rincianRows, bahanById) {
  if (!Array.isArray(rincianRows) || rincianRows.length === 0) return null;
  let minPorsi = Infinity;
  let pembatas = [];
  let pembatasIds = [];
  for (const r of rincianRows) {
    const bId = r.bahan_id;
    const b = bahanById instanceof Map ? bahanById.get(bId) : (bahanById && bahanById[bId]);
    const namaBahan = b ? String(b.nama || bId) : String(bId || '');
    const qtyPerPorsi = Number(r.qty);
    let porsi = 0;
    if (Number.isFinite(qtyPerPorsi) && qtyPerPorsi > 0 && b) {
      const stokNum = Number(b.stok);
      if (Number.isFinite(stokNum) && stokNum > 0) {
        const bSat = normalisasiSatuan(b.satuan);
        const rSat = normalisasiSatuan(r.satuan) || bSat;
        if (bSat && rSat && satuanSekeluarga(bSat, rSat)) {
          const stokBasis = keBasisSatuan(stokNum, bSat);
          const needBasis = keBasisSatuan(qtyPerPorsi, rSat);
          if (stokBasis !== null && needBasis !== null && needBasis > 0n && stokBasis > 0n) {
            porsi = Number(stokBasis / needBasis);
          }
        } else if (!bSat && !rSat) {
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
  const safePorsi = Number.isFinite(minPorsi) ? Math.max(0, minPorsi) : 0;
  pembatas = Array.from(new Set(pembatas.filter(Boolean))).sort((a, b) => a.localeCompare(b));
  return { porsi: safePorsi, pembatas, pembatasIds };
}

function hitungPorsiDariRincian(rincianRows, bahanById) {
  const detail = hitungDetailPorsiDariRincian(rincianRows, bahanById);
  return detail ? detail.porsi : null;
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
      });
      continue;
    }
    const detail = hitungDetailPorsiDariRincian(rRows, bahanMap);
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
      cukup_porsi: detail ? detail.porsi : 0,
      pembatas: detail ? detail.pembatas : [],
      pembatas_ids: detail ? detail.pembatasIds : [],
      berbagi: sharedNames.length > 0,
      berbagi_bahan: sharedNames,
    });
  }
  return infoByMenuId;
}

async function prepareHitungUlangPorsiMenu(env, kedai, menuIds, now, stokOverrideByBahanId = null, preloaded = null) {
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
    const stokVal = (stokOverrideByBahanId && stokOverrideByBahanId.has(b.id))
      ? roundQty(stokOverrideByBahanId.get(b.id))
      : roundQty(b.stok);
    bahanMap.set(b.id, { ...b, stok: stokVal });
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
  for (const mid of uniqueIds) {
    const rRows = rincianByMenu.get(mid) || [];
    if (!rRows.length) continue;
    const mRow = menuMap.get(mid);
    if (!mRow || String(mRow.cara_stok || '').trim().toLowerCase() !== 'resep') continue;
    const porsiBaru = hitungPorsiDariRincian(rRows, bahanMap);
    porsiByMenuId.set(mid, porsiBaru);
    const stokLama = Math.max(0, Number(mRow.stok) || 0);
    // Tahap 4: kolom menus.stok tidak diubah untuk menu cara_stok === 'resep' agar stok porsi lama tetap tersimpan utuh tanpa dipakai/tampil.
    updatedMenus.push({
      menu_id: mid,
      nama: String(mRow.nama || ''),
      stok_sebelum: stokLama,
      stok_sesudah: porsiBaru,
      menuRow: { ...mRow, stok: porsiBaru, cukup_porsi: porsiBaru, updated_at: now, $updatedAt: now },
    });
  }
  return { stmts, updatedMenus, porsiByMenuId };
}

async function hitungUlangPorsiDariBahan(env, kedai, bahanIds, now, stokOverrideByBahanId = null, preloaded = null) {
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
  });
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

  const isResepMode = String(menuRow.cara_stok || '').trim().toLowerCase() === 'resep';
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
    return { didRetur: true, isBahan: false, stmts: [primaryStmt, incMenuStmt, psStmt], updatedMenus: [] };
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
    const before = overrideMap.has(b.id) ? overrideMap.get(b.id) : roundQty(b.stok);
    const bSat = normalisasiSatuan(b.satuan);
    const rSat = normalisasiSatuan(r.satuan) || bSat;
    let retQty = 0;
    let after = before;
    if (bSat && rSat && satuanSekeluarga(bSat, rSat)) {
      const needBasis = keBasisSatuan(r.qty, rSat);
      const beforeBasis = keBasisSatuan(before, bSat);
      if (needBasis !== null && beforeBasis !== null && needBasis > 0n) {
        const retBasis = needBasis * BigInt(orderQty);
        retQty = dariBasisSatuan(retBasis, bSat);
        after = dariBasisSatuan(beforeBasis + retBasis, bSat);
      }
    } else {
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
  const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, touchedBahanIds, now, overrideMap, { allBahan });
  stmts.push(...recalc.stmts);
  const menuStokSebelum = hitungPorsiDariRincian(rincianRows, bahanMap) ?? 0;
  const menuStokSesudah = recalc.porsiByMenuId.has(menuId) ? recalc.porsiByMenuId.get(menuId) : menuStokSebelum;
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
  return { didRetur: true, isBahan: true, stmts, updatedMenus: recalc.updatedMenus };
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
    const cara = String(m.cara_stok || '').trim().toLowerCase() === 'resep' ? 'resep' : 'porsi';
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
        sisaPorsi.push({
          menu_id: id,
          nama,
          stok: Math.floor(stokNum),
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
    if (!b) continue;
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

export {
  SATUAN_BAHAN_LIST,
  SATUAN_INFO,
  ALASAN_KURANG_BAHAN_LIST,
  normalisasiAlasanKurangBahan,
  normalisasiSatuan,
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
  hitungInfoResepMenu,
  prepareHitungUlangPorsiMenu,
  hitungUlangPorsiDariBahan,
  buildReturOrderStokStmts,
  getSemakPagiCandidates,
};
