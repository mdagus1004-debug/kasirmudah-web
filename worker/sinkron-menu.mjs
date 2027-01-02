// worker/sinkron-menu.mjs - Sinkron harga & menu antar cabang milik bos yang sama
import { makeRowIdSafe, roundUang, getFriendlyErrorMessage } from './helpers.mjs';
import { d1All } from './d1.mjs';
import { checkQuotaLimit, getOwnedCabangLicenses } from './lisensi.mjs';
import { bumpShopMenuVersion, broadcastMenuUpdates } from './menu.mjs';

function normalizeMenuNameKey(nama) {
  return String(nama || '').trim().toLowerCase();
}

function getManualModalFromSource(srcMenu) {
  const cara = String((srcMenu && srcMenu.cara_stok) || 'porsi').trim().toLowerCase();
  if (cara === 'resep') return null;
  return Math.max(0, roundUang(Number(srcMenu && srcMenu.modal) || 0));
}

function buildFirstMenuByNameMap(menus) {
  const map = new Map();
  for (const m of (Array.isArray(menus) ? menus : [])) {
    const key = normalizeMenuNameKey(m && m.nama);
    if (!key || map.has(key)) continue;
    map.set(key, m);
  }
  return map;
}

async function verifyOwnedBranchPair(env, sourceKode, targetKodeRaw) {
  const cleanSource = String(sourceKode || '').trim().toUpperCase();
  const cleanTarget = String(targetKodeRaw || '').trim().toUpperCase();
  if (!cleanTarget) {
    return { ok: false, status: 400, error: 'Kode cabang tujuan wajib dipilih.' };
  }
  if (cleanTarget === cleanSource) {
    return { ok: false, status: 400, error: 'Cabang tujuan harus berbeda dari cabang ini.' };
  }
  const { induk, rows } = await getOwnedCabangLicenses(env, cleanSource);
  if (!induk) {
    return { ok: false, status: 404, error: 'Cabang asal tidak ditemukan.' };
  }
  const targetLis = (Array.isArray(rows) ? rows : []).find(
    (r) => String((r && r.kode_warung) || '').trim().toUpperCase() === cleanTarget
  ) || null;
  if (!targetLis) {
    return { ok: false, status: 403, error: 'Akses ditolak: cabang tujuan bukan milik Anda.' };
  }
  return {
    ok: true,
    sourceKode: cleanSource,
    targetKode: cleanTarget,
    sourceLis: induk,
    targetLis,
  };
}

function buildMenuSyncPreview(sourceMenus, targetMenus) {
  const srcList = Array.isArray(sourceMenus) ? sourceMenus : [];
  const tgtList = Array.isArray(targetMenus) ? targetMenus : [];
  const srcByName = buildFirstMenuByNameMap(srcList);
  const tgtByName = buildFirstMenuByNameMap(tgtList);

  const baru = [];
  const hargaBeda = [];
  let samaCount = 0;

  for (const [key, src] of srcByName.entries()) {
    const srcId = String(src.id || src.$id || '');
    const nama = String(src.nama || '').trim();
    const hargaAsal = Math.round(Number(src.harga) || 0);
    const manualModal = getManualModalFromSource(src);
    const hasManualModal = manualModal !== null;
    const modalAsal = hasManualModal ? manualModal : Math.max(0, roundUang(Number(src.modal) || 0));
    const rawCaraAsal = String(src.cara_stok || 'porsi').trim().toLowerCase();
    const caraAsal = (rawCaraAsal === 'resep' || rawCaraAsal === 'tidak') ? rawCaraAsal : 'porsi';

    const tgt = tgtByName.get(key);
    if (!tgt) {
      baru.push({
        source_id: srcId,
        nama,
        harga_asal: hargaAsal,
        modal_asal: modalAsal,
        ada_modal_manual: hasManualModal,
        cara_stok_asal: caraAsal,
        kategori: String(src.kategori || 'Makanan').trim() || 'Makanan',
        dapur: String(src.dapur || '').trim(),
        diskon: Math.min(100, Math.max(0, Math.floor(Number(src.diskon) || 0))),
        foto_url: String(src.foto_url || '').trim(),
        default_checked: true,
      });
      continue;
    }

    const hargaTujuan = Math.round(Number(tgt.harga) || 0);
    const modalTujuan = Math.max(0, roundUang(Number(tgt.modal) || 0));
    if (hargaAsal !== hargaTujuan) {
      hargaBeda.push({
        source_id: srcId,
        target_id: String(tgt.id || tgt.$id || ''),
        nama,
        harga_tujuan: hargaTujuan,
        harga_asal: hargaAsal,
        selisih_harga: hargaAsal - hargaTujuan,
        modal_tujuan: modalTujuan,
        modal_asal: modalAsal,
        ada_modal_manual: hasManualModal,
        cara_stok_asal: caraAsal,
        stok_tujuan: Math.round(Number(tgt.stok) || 0),
        default_checked: false,
      });
    } else {
      samaCount += 1;
    }
  }

  let hanyaTujuanCount = 0;
  for (const key of tgtByName.keys()) {
    if (!srcByName.has(key)) hanyaTujuanCount += 1;
  }

  baru.sort((a, b) => a.nama.localeCompare(b.nama));
  hargaBeda.sort((a, b) => a.nama.localeCompare(b.nama));

  return {
    baru,
    harga_beda: hargaBeda,
    sama_count: samaCount,
    hanya_tujuan_count: hanyaTujuanCount,
  };
}

async function handleCabangMenuPreview(env, auth, body) {
  if (!env || !env.DB) {
    console.error('[config] Database D1 (DB) belum di-bind (sinkron preview).');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', body?.bahasa || body?.lang || 'ms') };
  }
  const targetKodeRaw = body?.kode_tujuan || body?.target_kode || body?.kodeTujuan || '';
  const pair = await verifyOwnedBranchPair(env, auth.kode, targetKodeRaw);
  if (!pair.ok) return pair;

  const [sourceMenus, targetMenus] = await Promise.all([
    d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ? ORDER BY created_at ASC, id ASC', [pair.sourceKode]),
    d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ? ORDER BY created_at ASC, id ASC', [pair.targetKode]),
  ]);

  const diff = buildMenuSyncPreview(sourceMenus, targetMenus);
  return {
    ok: true,
    status: 200,
    kode_asal: pair.sourceKode,
    nama_asal: String(pair.sourceLis.nama_warung || pair.sourceKode),
    kode_tujuan: pair.targetKode,
    nama_tujuan: String(pair.targetLis.nama_warung || pair.targetKode),
    baru: diff.baru,
    harga_beda: diff.harga_beda,
    sama_count: diff.sama_count,
    hanya_tujuan_count: diff.hanya_tujuan_count,
    catatan: 'Stok cabang tujuan tidak diubah. Menu yang hanya ada di cabang tujuan tidak dihapus. Bahan dan resep tidak ikut disalin. Modal manual ikut hanya untuk menu yang dipilih.',
  };
}

async function handleCabangMenuSync(env, ctx, auth, body) {
  if (!env || !env.DB) {
    console.error('[config] Database D1 (DB) belum di-bind (sinkron sync).');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', body?.bahasa || body?.lang || 'ms') };
  }
  const targetKodeRaw = body?.kode_tujuan || body?.target_kode || body?.kodeTujuan || '';
  const pair = await verifyOwnedBranchPair(env, auth.kode, targetKodeRaw);
  if (!pair.ok) return pair;

  const rawSelected = body?.selected_source_ids ?? body?.menu_ids ?? null;
  if (!Array.isArray(rawSelected)) {
    return { ok: false, status: 400, error: 'Daftar menu yang dipilih wajib berupa array.' };
  }
  const selectedIds = new Set(
    rawSelected
      .map((x) => String(x || '').trim())
      .filter(Boolean)
  );
  if (!selectedIds.size) {
    return { ok: false, status: 400, error: 'Pilih minimal satu menu untuk disamakan.' };
  }

  const [sourceMenus, targetMenus] = await Promise.all([
    d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ? ORDER BY created_at ASC, id ASC', [pair.sourceKode]),
    d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ? ORDER BY created_at ASC, id ASC', [pair.targetKode]),
  ]);

  const srcByName = buildFirstMenuByNameMap(sourceMenus);
  const tgtByName = buildFirstMenuByNameMap(targetMenus);

  const toInsert = [];
  const toUpdate = [];
  let tidakDiubah = 0;

  for (const [key, src] of srcByName.entries()) {
    const srcId = String(src.id || src.$id || '');
    const tgt = tgtByName.get(key) || null;
    if (!selectedIds.has(srcId)) {
      if (!tgt || Math.round(Number(src.harga) || 0) !== Math.round(Number(tgt.harga) || 0)) {
        tidakDiubah += 1;
      }
      continue;
    }

    const hargaAsal = Math.round(Number(src.harga) || 0);
    if (hargaAsal <= 0) continue;
    const manualModal = getManualModalFromSource(src);

    if (!tgt) {
      toInsert.push({
        id: makeRowIdSafe(),
        kedai: pair.targetKode,
        nama: String(src.nama || '').trim(),
        harga: hargaAsal,
        modal: manualModal !== null ? manualModal : 0,
        dapur: '',
        dapur_id: String(src.dapur_id || '').trim(),
        kategori: String(src.kategori || 'Makanan').trim() || 'Makanan',
        stok: 0,
        diskon: Math.min(100, Math.max(0, Math.floor(Number(src.diskon) || 0))),
        foto_url: String(src.foto_url || '').trim(),
        cara_stok: 'porsi',
      });
    } else {
      const targetId = String(tgt.id || tgt.$id || '');
      const hargaTujuan = Math.round(Number(tgt.harga) || 0);
      const modalTujuan = Math.max(0, roundUang(Number(tgt.modal) || 0));
      const newModal = manualModal !== null ? manualModal : modalTujuan;
      if (hargaAsal !== hargaTujuan || newModal !== modalTujuan) {
        toUpdate.push({
          target_id: targetId,
          nama: String(tgt.nama || src.nama || '').trim(),
          harga_lama: hargaTujuan,
          harga_baru: hargaAsal,
          modal_lama: modalTujuan,
          modal_baru: newModal,
          update_modal: manualModal !== null,
        });
      }
    }
  }

  if (toInsert.length > 0) {
    const qMenu = checkQuotaLimit(pair.targetLis, 'menu', targetMenus.length, toInsert.length);
    if (!qMenu.ok) {
      return {
        ok: false,
        status: 403,
        quotaFull: true,
        kode: qMenu.kode,
        jenis: qMenu.jenis,
        batas: qMenu.batas,
        terpakai: qMenu.terpakai,
        error: qMenu.error,
      };
    }
  }

  const now = new Date().toISOString();
  const stmts = [];
  const broadcastItems = [];

  for (const ins of toInsert) {
    stmts.push(
      env.DB.prepare(
        'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, dapur_id, kategori, stok, diskon, foto_url, cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, ?, ?)'
      ).bind(
        ins.id,
        ins.kedai,
        ins.nama,
        ins.harga,
        ins.modal,
        '',
        ins.dapur_id || '',
        ins.kategori,
        ins.diskon,
        ins.foto_url,
        'porsi',
        '',
        '',
        now,
        now
      )
    );
    broadcastItems.push({ menu_id: ins.id });
  }

  for (const upd of toUpdate) {
    if (upd.update_modal) {
      // Hanya ubah harga & modal manual; stok, cara_stok, bahan, dan resep tujuan tidak disentuh.
      stmts.push(
        env.DB.prepare(
          'UPDATE menus SET harga = ?, modal = ?, updated_at = ? WHERE id = ? AND kedai = ?'
        ).bind(upd.harga_baru, upd.modal_baru, now, upd.target_id, pair.targetKode)
      );
    } else {
      // Sumber pakai resep (tanpa modal manual), jadi modal cabang tujuan dibiarkan tetap.
      stmts.push(
        env.DB.prepare(
          'UPDATE menus SET harga = ?, updated_at = ? WHERE id = ? AND kedai = ?'
        ).bind(upd.harga_baru, now, upd.target_id, pair.targetKode)
      );
    }
    broadcastItems.push({ menu_id: upd.target_id });
  }

  if (stmts.length > 0) {
    const detail = JSON.stringify({
      dari: pair.sourceKode,
      ke: pair.targetKode,
      ditambah: toInsert.length,
      diperbarui: toUpdate.length,
      nama_ditambah: toInsert.map((x) => x.nama),
      nama_diperbarui: toUpdate.map((x) => ({ nama: x.nama, harga_lama: x.harga_lama, harga_baru: x.harga_baru })),
      stok_diubah: false,
      bahan_disalin: false,
      resep_disalin: false,
    });
    stmts.push(
      env.DB.prepare(
        'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(makeRowIdSafe(), pair.targetKode, 'SINKRON_MENU_CABANG', detail, 'Bos', pair.sourceKode, pair.targetKode, now, now)
    );
    await env.DB.batch(stmts);
  }

  let versiMenuTujuan = null;
  if (broadcastItems.length > 0) {
    try {
      versiMenuTujuan = await broadcastMenuUpdates(env, ctx, pair.targetKode, broadcastItems);
    } catch (_) {
      try {
        versiMenuTujuan = await bumpShopMenuVersion(env, pair.targetKode);
      } catch (__) {}
    }
  }

  return {
    ok: true,
    status: 200,
    kode_asal: pair.sourceKode,
    kode_tujuan: pair.targetKode,
    ditambah: toInsert.length,
    diperbarui: toUpdate.length,
    tidak_diubah: tidakDiubah,
    stok_diubah: false,
    bahan_disalin: false,
    resep_disalin: false,
    versi_menu_tujuan: versiMenuTujuan,
  };
}

export {
  normalizeMenuNameKey,
  verifyOwnedBranchPair,
  buildMenuSyncPreview,
  handleCabangMenuPreview,
  handleCabangMenuSync,
};
