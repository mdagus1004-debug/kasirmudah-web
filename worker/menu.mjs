// worker/menu.mjs - Menu/katalog allowlists, version counter, patch applier, variant parser, and menu broadcast extracted from worker.mjs
import { ALL_SHOP_ROLES, makeRowIdSafe, roundSen } from './helpers.mjs';
import { d1First, d1Run, getD1RowById } from './d1.mjs';
import { broadcastToKedai } from './realtime.mjs';

const PUBLIC_KATALOG_SETTINGS = new Set([
  'mata_uang', 'tz', 'pajak', 'menu_opsi', 'katalog_extra', 'hemat_writes'
]);

async function broadcastMenuUpdates(env, ctx, kedai, updatedMenus) {
  if (!Array.isArray(updatedMenus) || !updatedMenus.length) return null;
  const versiMenu = await bumpShopMenuVersion(env, kedai);
  for (const item of updatedMenus) {
    broadcastToKedai(env, ctx, kedai, 'menu_updated', { ...(item.menuRow || {}), id: item.menu_id, stok: item.stok_sesudah, versi_menu: versiMenu }, ALL_SHOP_ROLES);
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
  broadcastToKedai(env, ctx, auth.kode, 'menu_updated', { ...(updated || {}), versi_menu: versiMenu }, ALL_SHOP_ROLES);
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
  broadcastMenuUpdates,
  MENU_PATCH_ALLOWED_COLS,
  applyMenuPatchForBos,
  parseMenuVarianListServer,
  getShopMenuVersion,
  bumpShopMenuVersion,
};
