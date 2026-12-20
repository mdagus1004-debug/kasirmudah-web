// worker/stok.mjs - Stock movement, ingredient formatting, recipe portion recalculation, and order return stock helpers extracted from worker.mjs
import { makeRowIdSafe, roundQty } from './helpers.mjs';
import { d1All, d1First } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';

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

function hitungPorsiDariRincian(rincianRows, bahanById) {
  if (!Array.isArray(rincianRows) || rincianRows.length === 0) return null;
  let minPorsi = Infinity;
  for (const r of rincianRows) {
    const qtyPerPorsi = Number(r.qty);
    if (!Number.isFinite(qtyPerPorsi) || qtyPerPorsi <= 0) return 0;
    const b = bahanById instanceof Map ? bahanById.get(r.bahan_id) : (bahanById && bahanById[r.bahan_id]);
    const stokBahan = b ? Number(b.stok) : 0;
    if (!Number.isFinite(stokBahan) || stokBahan <= 0) return 0;
    const porsi = Math.floor((roundQty(stokBahan) + 1e-9) / qtyPerPorsi);
    if (porsi < minPorsi) minPorsi = porsi;
  }
  return Number.isFinite(minPorsi) ? Math.max(0, minPorsi) : 0;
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
    const porsiBaru = hitungPorsiDariRincian(rRows, bahanMap);
    porsiByMenuId.set(mid, porsiBaru);
    const mRow = menuMap.get(mid);
    if (!mRow) continue;
    const stokLama = Math.max(0, Number(mRow.stok) || 0);
    if (porsiBaru !== stokLama) {
      stmts.push(
        env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(porsiBaru, now, mid, kedai)
      );
      updatedMenus.push({
        menu_id: mid,
        nama: String(mRow.nama || ''),
        stok_sebelum: stokLama,
        stok_sesudah: porsiBaru,
        menuRow: { ...mRow, stok: porsiBaru, updated_at: now, $updatedAt: now },
      });
    }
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

  if (!rincianRows.length) {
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

  const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
  const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
  const stmts = [primaryStmt];
  const overrideMap = new Map();
  const touchedBahanIds = [];
  for (const r of rincianRows) {
    const b = bahanMap.get(r.bahan_id);
    if (!b) continue;
    const retQty = roundQty((Number(r.qty) || 0) * orderQty);
    if (retQty <= 0) continue;
    const before = overrideMap.has(b.id) ? overrideMap.get(b.id) : roundQty(b.stok);
    const after = roundQty(before + retQty);
    overrideMap.set(b.id, after);
    touchedBahanIds.push(b.id);
    stmts.push(
      env.DB.prepare('UPDATE bahan SET stok = stok + ?, updated_at = ? WHERE id = ? AND kedai = ?')
        .bind(retQty, now, b.id, auth.kode)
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
  const menuStokSebelum = Math.max(0, Number(menuRow.stok) || 0);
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

export {
  preparePergerakanStok,
  formatBahanRow,
  hitungPorsiDariRincian,
  prepareHitungUlangPorsiMenu,
  hitungUlangPorsiDariBahan,
  buildReturOrderStokStmts,
};
