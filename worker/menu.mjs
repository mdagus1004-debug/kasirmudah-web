// worker/menu.mjs - Menu/katalog allowlists, version counter, patch applier, variant parser, shared role masking, and menu broadcast
import { ALL_SHOP_ROLES, makeRowIdSafe, roundSen } from './helpers.mjs';
import { d1All, d1First, d1Run, getD1RowById } from './d1.mjs';
import { broadcastToKedai } from './realtime.mjs';
import { hitungInfoResepMenu } from './stok.mjs';

const PUBLIC_KATALOG_SETTINGS = new Set([
  'mata_uang', 'tz', 'pajak', 'menu_opsi', 'katalog_extra', 'hemat_writes'
]);

function maskMenuForRole(menuRow, role, info = null, extras = {}) {
  if (!menuRow) return null;
  const r = String(role || '').trim().toLowerCase();
  const id = menuRow.id || menuRow.$id || '';
  const isResep = String(menuRow.cara_stok || '').trim().toLowerCase() === 'resep';
  const stokReal = Number(menuRow.stok) || 0;
  const ditandaiHabis = Number(menuRow.ditandai_habis) === 1 ? 1 : 0;
  const hasInfo = Boolean(info && typeof info === 'object');
  const rawCukup = hasInfo && info.cukup_porsi !== undefined
    ? info.cukup_porsi
    : (extras && extras.cukup_porsi !== undefined
      ? extras.cukup_porsi
      : (menuRow.cukup_porsi !== undefined ? menuRow.cukup_porsi : null));
  const cukupNum = rawCukup === null || rawCukup === undefined ? null : (Number(rawCukup) || 0);
  const versiMenu = extras && extras.versi_menu !== undefined ? extras.versi_menu : undefined;

  if (r === 'katalog') {
    const stokNum = isResep ? Number(cukupNum || 0) : stokReal;
    const stokAda = stokNum > 0;
    const habis = !stokAda || ditandaiHabis === 1;
    const tampilSisa = !isResep && (Number(menuRow.tampil_sisa_katalog) === 1) && ditandaiHabis !== 1 && stokNum > 0;
    const out = {
      id,
      $id: id,
      kedai: menuRow.kedai,
      nama: menuRow.nama,
      harga: menuRow.harga,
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
      cara_stok: isResep ? 'resep' : 'porsi',
      ditandai_habis: ditandaiHabis,
      stok: isResep ? null : stokReal,
      tampil_sisa_katalog: isResep ? 0 : (Number(menuRow.tampil_sisa_katalog) === 1 ? 1 : 0),
    };
    if (isResep) {
      if (hasInfo) {
        out.dari_bahan = Boolean(info.dari_bahan);
        out.cukup_porsi = info.cukup_porsi;
        out.pembatas = Array.isArray(info.pembatas) ? info.pembatas : [];
        out.berbagi = Boolean(info.berbagi);
        out.berbagi_bahan = Array.isArray(info.berbagi_bahan) ? info.berbagi_bahan : [];
      } else if (cukupNum !== null) {
        out.cukup_porsi = cukupNum;
      }
    } else {
      delete out.dari_bahan;
      delete out.cukup_porsi;
      delete out.pembatas;
      delete out.berbagi;
      delete out.berbagi_bahan;
    }
    if (versiMenu !== undefined) out.versi_menu = versiMenu;
    return out;
  }

  // kasir & pelayan
  const out = {
    ...menuRow,
    id,
    $id: id,
    cara_stok: isResep ? 'resep' : 'porsi',
    ditandai_habis: ditandaiHabis,
  };
  delete out.modal;
  delete out.tampil_sisa_katalog;
  if (isResep) {
    const cukupSafe = Math.max(0, Number(cukupNum) || 0);
    out.stok = cukupSafe;
    if (hasInfo) {
      out.dari_bahan = Boolean(info.dari_bahan);
      out.cukup_porsi = cukupSafe;
      out.pembatas = Array.isArray(info.pembatas) ? info.pembatas : [];
      out.berbagi = Boolean(info.berbagi);
      out.berbagi_bahan = Array.isArray(info.berbagi_bahan) ? info.berbagi_bahan : [];
    } else if (cukupNum !== null) {
      out.cukup_porsi = cukupSafe;
    }
  } else {
    out.stok = Math.max(0, stokReal);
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
}

async function loadMenuInfoMap(env, kedai, menus = null) {
  const [allMenus, allRincian, allBahan] = await Promise.all([
    Array.isArray(menus) ? Promise.resolve(menus) : d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [kedai]),
    d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [kedai]),
    d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [kedai]),
  ]);
  return { allMenus, infoMap: hitungInfoResepMenu(allMenus, allRincian, allBahan) };
}

async function broadcastMenuUpdates(env, ctx, kedai, updatedMenus) {
  if (!Array.isArray(updatedMenus) || !updatedMenus.length) return null;
  const [versiMenu, loaded] = await Promise.all([
    bumpShopMenuVersion(env, kedai),
    env.DB ? loadMenuInfoMap(env, kedai).catch(() => ({ allMenus: [], infoMap: new Map() })) : Promise.resolve({ allMenus: [], infoMap: new Map() }),
  ]);
  const menuById = new Map((loaded.allMenus || []).map((m) => [m.id || m.$id, m]));
  for (const item of updatedMenus) {
    const id = item.menu_id || (item.menuRow && (item.menuRow.id || item.menuRow.$id));
    const baseRow = menuById.get(id) || item.menuRow || {};
    const info = loaded.infoMap.get(id) || null;
    broadcastMaskedMenuEvent(env, ctx, kedai, 'menu_updated', { ...baseRow, id }, {
      info,
      cukupPorsi: item.stok_sesudah,
      versiMenu,
    });
  }
  return versiMenu;
}

// cara_stok dan ditandai_habis* sengaja tidak dimasukkan: tidak boleh diubah lewat patch menu biasa.
const MENU_PATCH_ALLOWED_COLS = new Set(['nama', 'harga', 'modal', 'dapur', 'kategori', 'stok', 'diskon', 'foto_url']);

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
  const [updated, versiMenu] = await Promise.all([
    getD1RowById(env, 'menus', menuId),
    bumpShopMenuVersion(env, auth.kode),
  ]);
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
      .map((v) => ({
        nama: String(v && v.nama || '').trim().slice(0, 40),
        tambah: Math.max(0, roundSen(v && v.tambah)),
      }))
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
    const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['versi_menu_' + cleanKode]);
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
  broadcastMenuUpdates,
  MENU_PATCH_ALLOWED_COLS,
  applyMenuPatchForBos,
  parseMenuVarianListServer,
  getShopMenuVersion,
  bumpShopMenuVersion,
};
