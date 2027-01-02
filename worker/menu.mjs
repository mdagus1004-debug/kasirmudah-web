// worker/menu.mjs - Menu/katalog allowlists, version counter, patch applier, variant parser, shared role masking, and menu broadcast
import { ALL_SHOP_ROLES, makeRowIdSafe, roundSen } from './helpers.mjs';
import { d1All, d1First, d1Run, getD1RowById } from './d1.mjs';
import { broadcastToKedai } from './realtime.mjs';
import { hitungInfoResepMenu, normCaraStok } from './stok.mjs';

const PUBLIC_KATALOG_SETTINGS = new Set([
  'negara', 'mata_uang', 'tz', 'pajak', 'menu_opsi', 'katalog_extra', 'hemat_writes', 'mode_restoran', 'kiosk_config', 'menu_qr_config', 'tampilkan_pelayan'
]);

function maskMenuForRole(menuRow, role, info = null, extras = {}) {
  if (!menuRow) return null;
  const r = String(role || '').trim().toLowerCase();
  const id = menuRow.id || menuRow.$id || '';
  const cara = normCaraStok(menuRow.cara_stok);
  const isResep = cara === 'resep';
  const isTidak = cara === 'tidak';
  const stokReal = Number(menuRow.stok) || 0;
  const ditandaiHabis = Number(menuRow.ditandai_habis) === 1 ? 1 : 0;
  const hasInfo = Boolean(info && typeof info === 'object');
  const rawCukup = hasInfo && info.cukup_porsi !== undefined
    ? info.cukup_porsi
    : (extras && extras.cukup_porsi !== undefined
      ? extras.cukup_porsi
      : (menuRow.cukup_porsi !== undefined ? menuRow.cukup_porsi : null));
  const cukupNum = rawCukup === null || rawCukup === undefined ? null : (Number(rawCukup) || 0);
  const resepSemuaKosong = isResep && hasInfo && Boolean(info.dari_bahan) && info.cukup_porsi === null;
  const versiMenu = extras && extras.versi_menu !== undefined ? extras.versi_menu : undefined;

  if (r === 'katalog') {
    const stokAda = (isTidak || isResep)
      ? true
      : (stokReal > 0);
    const stokNum = (isTidak || isResep) ? 0 : stokReal;
    const habis = !stokAda || ditandaiHabis === 1;
    const tampilSisa = cara === 'porsi' && (Number(menuRow.tampil_sisa_katalog) === 1) && ditandaiHabis !== 1 && stokNum > 0;
    const out = {
      id,
      $id: id,
      kedai: menuRow.kedai,
      nama: menuRow.nama,
      harga: menuRow.harga,
      dapur_id: String(menuRow.dapur_id || ''),
      dapur: menuRow.dapur,
      kategori: menuRow.kategori,
      diskon: menuRow.diskon,
      foto_url: menuRow.foto_url,
      ditandai_habis: ditandaiHabis,
      habis,
      tersedia: !habis,
      created_at: menuRow.created_at,
      updated_at: menuRow.updated_at,
    };
    if (tampilSisa) {
      out.stok = Math.floor(stokNum);
    }
    return out;
  }

  if (r === 'dapur') {
    const out = {
      id,
      $id: id,
      kedai: menuRow.kedai,
      nama: menuRow.nama,
      dapur_id: String(menuRow.dapur_id || ''),
      dapur: menuRow.dapur,
      kategori: menuRow.kategori,
      ditandai_habis: ditandaiHabis,
      habis: ditandaiHabis === 1,
      created_at: menuRow.created_at,
      updated_at: menuRow.updated_at,
    };
    if (menuRow.$createdAt !== undefined) out.$createdAt = menuRow.$createdAt;
    if (menuRow.$updatedAt !== undefined) out.$updatedAt = menuRow.$updatedAt;
    if (versiMenu !== undefined) out.versi_menu = versiMenu;
    return out;
  }

  if (r === 'bos') {
    const out = {
      ...menuRow,
      id,
      $id: id,
      cara_stok: cara,
      ditandai_habis: ditandaiHabis,
      stok: cara === 'porsi' ? stokReal : null,
      tampil_sisa_katalog: cara === 'porsi' ? (Number(menuRow.tampil_sisa_katalog) === 1 ? 1 : 0) : 0,
      ambang_menipis: (cara === 'porsi' && menuRow.ambang_menipis !== null && menuRow.ambang_menipis !== undefined && String(menuRow.ambang_menipis).trim() !== '' && Number.isFinite(Number(menuRow.ambang_menipis)) && Number(menuRow.ambang_menipis) >= 0) ? Math.floor(Number(menuRow.ambang_menipis)) : null,
    };
    if (isResep) {
      out.modal_otomatis = true;
      out.bahan_kurang = Boolean(!resepSemuaKosong && cukupNum !== null && Number(cukupNum) <= 0);
      if (hasInfo) {
        out.dari_bahan = Boolean(info.dari_bahan);
        out.cukup_porsi = info.cukup_porsi;
        out.pembatas = Array.isArray(info.pembatas) ? info.pembatas : [];
        out.berbagi = Boolean(info.berbagi);
        out.berbagi_bahan = Array.isArray(info.berbagi_bahan) ? info.berbagi_bahan : [];
        if (info.modal_lengkap !== undefined) {
          out.modal_lengkap = Boolean(info.modal_lengkap);
          out.modal_resep = info.modal_lengkap ? Number(info.modal_resep ?? 0) : null;
          out.modal_bahan_kurang = Array.isArray(info.modal_bahan_kurang) ? info.modal_bahan_kurang : [];
          out.modal_belum_ada_resep = Boolean(info.modal_belum_ada_resep);
          if (info.modal_lengkap) out.modal = Number(info.modal_resep ?? 0);
        }
      } else if (cukupNum !== null) {
        out.cukup_porsi = cukupNum;
      }
    } else {
      out.modal_otomatis = false;
      delete out.dari_bahan;
      delete out.cukup_porsi;
      delete out.pembatas;
      delete out.berbagi;
      delete out.berbagi_bahan;
      delete out.modal_lengkap;
      delete out.modal_resep;
      delete out.modal_bahan_kurang;
      delete out.modal_belum_ada_resep;
    }
    if (versiMenu !== undefined) out.versi_menu = versiMenu;
    return out;
  }

  // kasir & pelayan
  const out = {
    ...menuRow,
    id,
    $id: id,
    cara_stok: cara,
    ditandai_habis: ditandaiHabis,
  };
  delete out.modal;
  delete out.tampil_sisa_katalog;
  delete out.ambang_menipis;
  if (isResep) {
    const cukupSafe = resepSemuaKosong ? null : Math.max(0, Number(cukupNum) || 0);
    out.stok = cukupSafe;
    out.bahan_kurang = Boolean(!resepSemuaKosong && cukupNum !== null && Number(cukupNum) <= 0);
    if (hasInfo) {
      out.dari_bahan = Boolean(info.dari_bahan);
      out.cukup_porsi = cukupSafe;
      out.pembatas = Array.isArray(info.pembatas) ? info.pembatas : [];
      out.berbagi = Boolean(info.berbagi);
      out.berbagi_bahan = Array.isArray(info.berbagi_bahan) ? info.berbagi_bahan : [];
    } else if (cukupNum !== null) {
      out.cukup_porsi = cukupSafe;
    }
  } else if (isTidak) {
    out.stok = null;
    delete out.bahan_kurang;
    delete out.dari_bahan;
    delete out.cukup_porsi;
    delete out.pembatas;
    delete out.berbagi;
    delete out.berbagi_bahan;
  } else {
    out.stok = Math.max(0, stokReal);
    delete out.bahan_kurang;
    delete out.dari_bahan;
    delete out.cukup_porsi;
    delete out.pembatas;
    delete out.berbagi;
    delete out.berbagi_bahan;
  }
  if (versiMenu !== undefined) out.versi_menu = versiMenu;
  return out;
}

function broadcastMaskedMenuEvent(env, ctx, kedai, type, menuRow, opts = {}) {
  if (!menuRow) return;
  const info = opts.info || null;
  const extras = {};
  if (opts.versiMenu !== undefined) extras.versi_menu = opts.versiMenu;
  if (opts.cukupPorsi !== undefined) extras.cukup_porsi = opts.cukupPorsi;
  broadcastToKedai(env, ctx, kedai, type, maskMenuForRole(menuRow, 'bos', info, extras), ['bos']);
  broadcastToKedai(env, ctx, kedai, type, maskMenuForRole(menuRow, 'kasir', info, extras), ['kasir', 'pelayan']);
  broadcastToKedai(env, ctx, kedai, type, maskMenuForRole(menuRow, 'dapur', info, extras), ['dapur']);
  const kioskMenu = maskMenuForRole(menuRow, 'katalog', info, extras);
  if (kioskMenu && opts.versiMenu !== undefined) kioskMenu.versi_menu = opts.versiMenu;
  broadcastToKedai(env, ctx, kedai, type, kioskMenu, ['kiosk']);
}

function broadcastMaskedMenuBatchEvent(env, ctx, kedai, type, items, opts = {}) {
  if (!Array.isArray(items) || !items.length) return;
  const versiMenu = opts.versiMenu;
  const bosMenus = [];
  const kpMenus = [];
  const dapMenus = [];
  const kioskMenus = [];
  for (const it of items) {
    if (!it || !it.menuRow) continue;
    const info = it.info || null;
    const extras = {};
    if (versiMenu !== undefined) extras.versi_menu = versiMenu;
    if (it.cukupPorsi !== undefined) extras.cukup_porsi = it.cukupPorsi;
    bosMenus.push(maskMenuForRole(it.menuRow, 'bos', info, extras));
    kpMenus.push(maskMenuForRole(it.menuRow, 'kasir', info, extras));
    dapMenus.push(maskMenuForRole(it.menuRow, 'dapur', info, extras));
    kioskMenus.push(maskMenuForRole(it.menuRow, 'katalog', info, extras));
  }
  if (!bosMenus.length) return;
  const suffix = versiMenu !== undefined ? { versi_menu: versiMenu } : {};
  broadcastToKedai(env, ctx, kedai, type, { menus: bosMenus, ...suffix }, ['bos']);
  broadcastToKedai(env, ctx, kedai, type, { menus: kpMenus, ...suffix }, ['kasir', 'pelayan']);
  broadcastToKedai(env, ctx, kedai, type, { menus: dapMenus, ...suffix }, ['dapur']);
  broadcastToKedai(env, ctx, kedai, type, { menus: kioskMenus, ...suffix }, ['kiosk']);
}

async function loadMenuInfoMap(env, kedai, preloaded = null) {
  const hasMenus = Array.isArray(preloaded)
    ? true
    : Boolean(preloaded && Array.isArray(preloaded.allMenus));
  const menusInput = Array.isArray(preloaded)
    ? preloaded
    : (hasMenus ? preloaded.allMenus : null);
  const hasInfoMap = Boolean(preloaded && !Array.isArray(preloaded) && preloaded.infoMap instanceof Map);
  const hasRincian = Boolean(preloaded && !Array.isArray(preloaded) && Array.isArray(preloaded.allRincian));
  const hasBahan = Boolean(preloaded && !Array.isArray(preloaded) && Array.isArray(preloaded.allBahan));

  const allMenus = hasMenus
    ? menusInput
    : await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [kedai]);

  if (hasInfoMap) {
    return { allMenus, infoMap: preloaded.infoMap };
  }

  const [allRincian, allBahan] = await Promise.all([
    hasRincian ? Promise.resolve(preloaded.allRincian) : d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [kedai]),
    hasBahan ? Promise.resolve(preloaded.allBahan) : d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [kedai]),
  ]);
  return { allMenus, infoMap: hitungInfoResepMenu(allMenus, allRincian, allBahan) };
}

async function broadcastMenuUpdates(env, ctx, kedai, updatedMenus, opts = {}) {
  if (!Array.isArray(updatedMenus) || !updatedMenus.length) return null;
  const dedupedMap = new Map();
  for (const item of updatedMenus) {
    if (!item) continue;
    const id = item.menu_id || (item.menuRow && (item.menuRow.id || item.menuRow.$id));
    if (!id) continue;
    dedupedMap.set(id, { ...item, menu_id: id });
  }
  const deduped = Array.from(dedupedMap.values());
  if (!deduped.length) return null;

  const preloaded = (opts && opts.preloaded && typeof opts.preloaded === 'object') ? opts.preloaded : null;
  const hasFullPreload = Boolean(
    preloaded &&
    Array.isArray(preloaded.allMenus) &&
    ((preloaded.infoMap instanceof Map) || (Array.isArray(preloaded.allRincian) && Array.isArray(preloaded.allBahan)))
  );

  let loaded;
  let versiMenu;
  if (hasFullPreload) {
    const infoMap = preloaded.infoMap instanceof Map
      ? preloaded.infoMap
      : hitungInfoResepMenu(preloaded.allMenus, preloaded.allRincian, preloaded.allBahan);
    loaded = { allMenus: preloaded.allMenus, infoMap };
    versiMenu = await bumpShopMenuVersion(env, kedai);
  } else {
    [versiMenu, loaded] = await Promise.all([
      bumpShopMenuVersion(env, kedai),
      env.DB ? loadMenuInfoMap(env, kedai, preloaded).catch(() => ({ allMenus: [], infoMap: new Map() })) : Promise.resolve({ allMenus: [], infoMap: new Map() }),
    ]);
  }

  const menuById = new Map((loaded.allMenus || []).map((m) => [m.id || m.$id, m]));
  if (deduped.length === 1) {
    const item = deduped[0];
    const id = item.menu_id;
    const baseRow = menuById.get(id) || item.menuRow || {};
    const info = loaded.infoMap.get(id) || null;
    broadcastMaskedMenuEvent(env, ctx, kedai, 'menu_updated', { ...baseRow, id }, {
      info,
      cukupPorsi: item.stok_sesudah,
      versiMenu,
    });
    return versiMenu;
  }

  const batchItems = deduped.map((item) => {
    const id = item.menu_id;
    const baseRow = menuById.get(id) || item.menuRow || {};
    const info = loaded.infoMap.get(id) || null;
    return {
      menuRow: { ...baseRow, id },
      info,
      cukupPorsi: item.stok_sesudah,
    };
  });
  broadcastMaskedMenuBatchEvent(env, ctx, kedai, 'menu_batch_updated', batchItems, { versiMenu });
  return versiMenu;
}

// cara_stok dan ditandai_habis* sengaja tidak dimasukkan: tidak boleh diubah lewat patch menu biasa.
const MENU_PATCH_ALLOWED_COLS = new Set(['nama', 'harga', 'modal', 'dapur', 'dapur_id', 'kategori', 'stok', 'diskon', 'foto_url', 'ambang_menipis']);

function attachLiveDapurToMenu(row, dapurById) {
  if (!row || typeof row !== 'object') return row;
  const did = String(row.dapur_id || '').trim();
  if (did && dapurById && dapurById.has(did)) {
    return { ...row, dapur_id: did, dapur: String(dapurById.get(did) || '') };
  }
  return { ...row, dapur_id: did };
}

async function loadDapurNameMap(env, kedai) {
  const rows = await d1All(env, 'dapurs', 'SELECT id, nama FROM dapurs WHERE kedai = ?', [kedai]);
  const map = new Map();
  for (const d of rows || []) {
    if (d && d.id) map.set(String(d.id), String(d.nama || '').trim());
  }
  return map;
}

async function applyMenuPatchForBos(env, ctx, auth, menuId, patch, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const cols = Object.keys(patch || {}).filter((c) => MENU_PATCH_ALLOWED_COLS.has(c));
  if (!cols.length) throw new Error('Tidak ada field valid untuk diperbarui.');
  const sets = cols.map((c) => c + ' = ?');
  sets.push('updated_at = ?');
  const vals = [...cols.map((c) => patch[c]), now, menuId, auth.kode];
  const extraStmts = Array.isArray(opts.extraBatchStmts) ? opts.extraBatchStmts : [];
  if (extraStmts.length) {
    const updateMenuStmt = env.DB.prepare('UPDATE menus SET ' + sets.join(', ') + ' WHERE id = ? AND kedai = ?').bind(...vals);
    await env.DB.batch([updateMenuStmt, ...extraStmts]);
  } else {
    await d1Run(env, 'UPDATE menus SET ' + sets.join(', ') + ' WHERE id = ? AND kedai = ?', vals);
  }
  const [rawUpdated, versiMenu, dapurById] = await Promise.all([
    getD1RowById(env, 'menus', menuId),
    bumpShopMenuVersion(env, auth.kode),
    loadDapurNameMap(env, auth.kode).catch(() => new Map()),
  ]);
  const updated = attachLiveDapurToMenu(rawUpdated, dapurById);
  let info = null;
  if (updated && String(updated.cara_stok || '').trim().toLowerCase() === 'resep') {
    const loaded = await loadMenuInfoMap(env, auth.kode).catch(() => ({ infoMap: new Map() }));
    info = loaded.infoMap.get(menuId) || null;
  }
  broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { info, versiMenu });
  return { updated, versiMenu };
}

function parseMenuVarianListServer(raw) {
  if (Array.isArray(raw)) {
    return raw
      .map((v) => {
        const nama = String(v && v.nama || '').trim().slice(0, 40);
        const tambah = Math.max(0, roundSen(v && v.tambah));
        const idRaw = String(v && v.id || '').trim().slice(0, 48);
        const out = idRaw ? { id: idRaw, nama, tambah } : { nama, tambah };
        const asalTipe = String(v && v.asal_tipe || '').trim().toLowerCase();
        if (asalTipe === 'tambah_bahan' || asalTipe === 'naik_porsi') {
          out.asal_tipe = asalTipe;
        }
        if (Array.isArray(v && v.bahan_list) && v.bahan_list.length) {
          const bList = v.bahan_list
            .map((b) => {
              const bNama = String(b && b.nama || '').trim().slice(0, 120);
              if (!bNama) return null;
              const bQty = Number(b && b.qty);
              const bItem = {
                nama: bNama,
                qty: Number.isFinite(bQty) && bQty > 0 ? Math.round(bQty * 1e6) / 1e6 : 1,
                satuan: String(b && b.satuan || '').trim().slice(0, 30),
              };
              if (b && b.bahan_id) bItem.bahan_id = String(b.bahan_id).trim().slice(0, 64);
              return bItem;
            })
            .filter(Boolean);
          if (bList.length) out.bahan_list = bList;
        }
        return out;
      })
      .filter((v) => v.nama);
  }
  if (typeof raw !== 'string') return [];
  const out = [];
  raw.split(',').forEach((part) => {
    const s = part.trim();
    if (!s) return;
    const idx = s.lastIndexOf(':');
    let nama = s;
    let tambah = 0;
    if (idx > 0) {
      nama = s.slice(0, idx).trim();
      const num = parseFloat(s.slice(idx + 1).replace(/[^0-9.-]/g, ''));
      if (!Number.isNaN(num)) tambah = Math.max(0, roundSen(num));
    }
    if (nama) out.push({ nama: nama.slice(0, 40), tambah });
  });
  return out;
}

async function getShopMenuVersion(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env.DB) return 1;
  try {
    const row = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['versi_menu_' + cleanKode]);
    if (row && row.value) {
      const parsed = JSON.parse(String(row.value));
      const v = parseInt(parsed && parsed.v, 10);
      if (Number.isFinite(v) && v >= 1) return v;
    }
  } catch (_) {}
  return 1;
}

async function bumpShopMenuVersion(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode || !env.DB) return 1;
  const key = 'versi_menu_' + cleanKode;
  const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
  let curV = 1;
  if (existing && existing.value) {
    try {
      const parsed = JSON.parse(String(existing.value));
      const v = parseInt(parsed && parsed.v, 10);
      if (Number.isFinite(v) && v >= 1) curV = v;
    } catch (_) {}
  }
  const nextV = curV + 1;
  const now = new Date().toISOString();
  const valStr = JSON.stringify({ v: nextV, updatedAt: now });
  if (existing) {
    await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existing.id]);
  } else {
    await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, valStr, now, now]);
  }
  return nextV;
}

export {
  PUBLIC_KATALOG_SETTINGS,
  maskMenuForRole,
  broadcastMaskedMenuEvent,
  broadcastMaskedMenuBatchEvent,
  broadcastMenuUpdates,
  MENU_PATCH_ALLOWED_COLS,
  applyMenuPatchForBos,
  attachLiveDapurToMenu,
  loadDapurNameMap,
  parseMenuVarianListServer,
  getShopMenuVersion,
  bumpShopMenuVersion,
};
