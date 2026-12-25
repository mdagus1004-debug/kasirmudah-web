// worker/selisih-bahan.mjs - Read-only ingredient variance report (theoretical vs actual between stock counts)
import { formatYmdInTz, parseJsonSafe, roundQty } from './helpers.mjs';
import { d1All } from './d1.mjs';
import { getShopTimezone, getShopCurrency } from './toko.mjs';
import { ensurePaketGSchema, isStokBahanKosong } from './stok.mjs';

const DEFAULT_AMBANG_PERSEN = 5;

function parseAmbangPersen(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return DEFAULT_AMBANG_PERSEN;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_AMBANG_PERSEN;
  return Math.round(n * 100) / 100;
}

function getValidHargaBeli(b) {
  if (!b) return null;
  const raw = b.harga_beli;
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function roundPct(num, den) {
  if (!Number.isFinite(den) || den <= 0) return null;
  return Math.round((num / den) * 10000) / 100;
}

function parseOpnameBahanItems(rincianJson) {
  const arr = parseJsonSafe(rincianJson, []);
  if (!Array.isArray(arr)) return [];
  return arr.filter((it) => it && String(it.tipe || '').trim().toLowerCase() === 'bahan' && it.id);
}

async function handleLaporanSelisihBahan(env, auth, body = {}) {
  await ensurePaketGSchema(env);
  const ambangPersen = parseAmbangPersen(body?.ambang_persen);
  const tz = await getShopTimezone(env, auth.kode);
  const currency = await getShopCurrency(env, auth.kode);

  const rawOpnames = await d1All(
    env,
    'stok_opname',
    'SELECT * FROM stok_opname WHERE kedai = ? ORDER BY created_at ASC, rowid ASC',
    [auth.kode]
  ).catch(() => []);

  const opnameBahanRows = [];
  for (const op of rawOpnames || []) {
    const bahanItems = parseOpnameBahanItems(op.rincian_json);
    if (!bahanItems.length) continue;
    opnameBahanRows.push({
      id: String(op.id || ''),
      tanggal: String(op.tanggal || formatYmdInTz(op.created_at || new Date(), tz)),
      created_at: String(op.created_at || ''),
      oleh_nama: String(op.oleh_nama || ''),
      bahanItems,
    });
  }

  const opnameList = opnameBahanRows
    .slice()
    .reverse()
    .map((op) => ({
      id: op.id,
      tanggal: op.tanggal,
      created_at: op.created_at,
      oleh_nama: op.oleh_nama,
      jumlah_bahan: op.bahanItems.length,
    }));

  if (!opnameBahanRows.length) {
    return {
      ok: true,
      status: 200,
      status_periode: 'belum_ada_opname',
      ambang_persen: ambangPersen,
      currency,
      zona_waktu: tz,
      opname_list: [],
      periode: null,
      ringkasan: null,
      rows: [],
      tidak_lengkap: [],
    };
  }

  const reqAkhirId = String(body?.opname_akhir_id || '').trim();
  const reqAwalId = String(body?.opname_awal_id || '').trim();

  let akhirIdx = reqAkhirId ? opnameBahanRows.findIndex((x) => x.id === reqAkhirId) : (opnameBahanRows.length - 1);
  if (akhirIdx < 0) akhirIdx = opnameBahanRows.length - 1;
  const opnameAkhir = opnameBahanRows[akhirIdx];

  let opnameAwal = null;
  let periodePertama = false;
  if (reqAwalId) {
    const idx = opnameBahanRows.findIndex((x) => x.id === reqAwalId);
    if (idx >= 0 && idx < akhirIdx) {
      opnameAwal = opnameBahanRows[idx];
    } else if (akhirIdx > 0) {
      opnameAwal = opnameBahanRows[akhirIdx - 1];
    } else {
      periodePertama = true;
    }
  } else if (akhirIdx > 0) {
    opnameAwal = opnameBahanRows[akhirIdx - 1];
  } else {
    periodePertama = true;
  }

  const [allBahan, allMenus, allMovs, allOrders] = await Promise.all([
    d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ? ORDER BY LOWER(nama) ASC', [auth.kode]).catch(() => []),
    d1All(env, 'menus', 'SELECT id, nama, harga FROM menus WHERE kedai = ?', [auth.kode]).catch(() => []),
    d1All(env, 'pergerakan_stok', 'SELECT rowid AS _rowid, * FROM pergerakan_stok WHERE kedai = ? ORDER BY created_at ASC, rowid ASC', [auth.kode]).catch(() => []),
    d1All(
      env,
      'orders',
      "SELECT id, status, menu, menu_id, qty, total, created_at FROM orders WHERE kedai = ? AND status = 'selesai' AND created_at <= ?",
      [auth.kode, opnameAkhir.created_at]
    ).catch(() => []),
  ]);

  const akhirMap = new Map(opnameAkhir.bahanItems.map((it) => [String(it.id), it]));
  const awalMap = opnameAwal ? new Map(opnameAwal.bahanItems.map((it) => [String(it.id), it])) : new Map();

  let awalMaxRowid = null;
  let akhirMinRowid = null;
  for (const mv of allMovs || []) {
    const rid = String(mv.ref_id || '');
    const rowNum = Number(mv._rowid);
    if (!Number.isFinite(rowNum)) continue;
    if (opnameAwal && rid === opnameAwal.id) {
      if (awalMaxRowid === null || rowNum > awalMaxRowid) awalMaxRowid = rowNum;
    }
    if (rid === opnameAkhir.id) {
      if (akhirMinRowid === null || rowNum < akhirMinRowid) akhirMinRowid = rowNum;
    }
  }

  function isAfterAwal(mv) {
    if (!opnameAwal) return true;
    if (String(mv.ref_id || '') === opnameAwal.id) return false;
    const t = String(mv.created_at || '');
    if (t > opnameAwal.created_at) return true;
    if (t === opnameAwal.created_at) {
      return awalMaxRowid !== null && Number(mv._rowid) > awalMaxRowid;
    }
    return false;
  }

  function isUpToAkhir(mv) {
    if (String(mv.ref_id || '') === opnameAkhir.id) return false;
    const t = String(mv.created_at || '');
    if (t < opnameAkhir.created_at) return true;
    if (t === opnameAkhir.created_at) {
      return akhirMinRowid === null || Number(mv._rowid) < akhirMinRowid;
    }
    return false;
  }

  // Group movements per ingredient id
  const movByBahan = new Map();
  for (const mv of allMovs || []) {
    const bid = String(mv.bahan_id || '').trim();
    if (!bid) continue;
    if (!movByBahan.has(bid)) movByBahan.set(bid, []);
    movByBahan.get(bid).push(mv);
  }

  const rows = [];
  const tidakLengkap = [];
  let earliestPeriodePertamaIso = '';

  let totalTeoriSen = 0;
  let totalNyataSen = 0;
  let adaNilai = false;
  let jumlahMelebihiAmbang = 0;

  for (const b of allBahan || []) {
    // Requirement 4: bahan kosong hanya modal tidak masuk laporan ini
    if (isStokBahanKosong(b.stok)) continue;

    const bid = String(b.id || '');
    const nama = String(b.nama || bid);
    const satuan = String(b.satuan || '');
    const inAwal = periodePertama ? true : awalMap.has(bid);
    const inAkhir = akhirMap.has(bid);

    if (!inAwal || !inAkhir) {
      let keterangan = 'belum_opname_keduanya';
      if (!inAwal && inAkhir) keterangan = 'belum_opname_awal';
      else if (inAwal && !inAkhir) keterangan = 'belum_opname_akhir';
      tidakLengkap.push({
        bahan_id: bid,
        nama,
        satuan,
        keterangan,
      });
      continue;
    }

    const akhirIt = akhirMap.get(bid);
    const stokAkhir = roundQty(Number(akhirIt.hitung_fisik) || 0);
    const bMovs = movByBahan.get(bid) || [];

    let stokAwal = 0;
    let periodMovs = [];

    if (!periodePertama) {
      const awalIt = awalMap.get(bid);
      stokAwal = roundQty(Number(awalIt.hitung_fisik) || 0);
      periodMovs = bMovs.filter((mv) => isAfterAwal(mv) && isUpToAkhir(mv));
    } else {
      const priorMovs = bMovs.filter((mv) => isUpToAkhir(mv));
      const awalMov = priorMovs.find((mv) => String(mv.jenis || '').toLowerCase() === 'awal');
      if (awalMov) {
        stokAwal = roundQty(Number(awalMov.stok_sesudah) || 0);
        const awalMovRow = Number(awalMov._rowid);
        const awalMovTs = String(awalMov.created_at || '');
        if (awalMovTs && (!earliestPeriodePertamaIso || awalMovTs < earliestPeriodePertamaIso)) {
          earliestPeriodePertamaIso = awalMovTs;
        }
        periodMovs = priorMovs.filter((mv) => {
          const t = String(mv.created_at || '');
          if (t > awalMovTs) return true;
          if (t === awalMovTs) return Number(mv._rowid) > awalMovRow;
          return false;
        });
      } else if (priorMovs.length) {
        const firstMov = priorMovs[0];
        stokAwal = roundQty(firstMov.stok_sebelum !== null && firstMov.stok_sebelum !== undefined ? Number(firstMov.stok_sebelum) || 0 : 0);
        const fTs = String(firstMov.created_at || '');
        if (fTs && (!earliestPeriodePertamaIso || fTs < earliestPeriodePertamaIso)) {
          earliestPeriodePertamaIso = fTs;
        }
        periodMovs = priorMovs;
      } else {
        stokAwal = roundQty(Number(akhirIt.stok_sistem) || 0);
        periodMovs = [];
      }
    }

    let pembelianMasuk = 0;
    let jualNet = 0;
    let kurangBuang = 0;

    for (const mv of periodMovs) {
      const j = String(mv.jenis || '').toLowerCase();
      const rj = String(mv.ref_jenis || '').toLowerCase();
      const q = Number(mv.qty) || 0;

      // Pembelian dan penambahan tercatat selama periode (dikurangi pembatalan pembelian)
      if (j === 'masuk') {
        pembelianMasuk += q;
      } else if (j === 'penyesuaian' && rj === 'pembelian_batal') {
        pembelianMasuk += q; // qty sudah negatif
      }

      // Pemakaian teori: penjualan menu kira bahan (dikurangi retur batal order)
      // Catatan: menu kira hidangan (porsi) selalu mencatat bahan_id = NULL sehingga otomatis tidak ikut.
      if (j === 'jual' || j === 'retur') {
        jualNet += -q; // jual negatif -> +, retur positif -> -
      }

      // Ditambah kurang bahan tercatat dan buang tercatat yang memakai bahan ini
      if ((rj === 'kurang_bahan' || rj === 'buang_pagi') && q < 0) {
        kurangBuang += Math.abs(q);
      }
    }

    pembelianMasuk = roundQty(pembelianMasuk);
    jualNet = Math.max(0, roundQty(jualNet));
    kurangBuang = roundQty(kurangBuang);

    const pemakaianNyata = roundQty(stokAwal + pembelianMasuk - stokAkhir);
    const pemakaianTeori = roundQty(jualNet + kurangBuang);
    const selisihQty = roundQty(pemakaianNyata - pemakaianTeori);

    const hargaBeli = getValidHargaBeli(b);
    const hasHarga = hargaBeli !== null;
    const nilaiTeoriSen = hasHarga ? Math.round(pemakaianTeori * hargaBeli * 100) : null;
    const nilaiNyataSen = hasHarga ? Math.round(pemakaianNyata * hargaBeli * 100) : null;
    const selisihNilaiSen = hasHarga ? Math.round(selisihQty * hargaBeli * 100) : null;
    const selisihPersen = roundPct(selisihQty, pemakaianTeori);
    const melebihiAmbang = selisihPersen !== null && Math.abs(selisihPersen) >= ambangPersen;

    if (hasHarga) {
      adaNilai = true;
      totalTeoriSen += nilaiTeoriSen;
      totalNyataSen += nilaiNyataSen;
    }
    if (melebihiAmbang) jumlahMelebihiAmbang += 1;

    rows.push({
      bahan_id: bid,
      nama,
      satuan,
      harga_beli: hargaBeli,
      stok_awal: stokAwal,
      pembelian_masuk: pembelianMasuk,
      stok_akhir: stokAkhir,
      teori_jual: jualNet,
      teori_kurang_buang: kurangBuang,
      teori_qty: pemakaianTeori,
      nyata_qty: pemakaianNyata,
      selisih_qty: selisihQty,
      nilai_teori_sen: nilaiTeoriSen,
      nilai_teori: nilaiTeoriSen === null ? null : nilaiTeoriSen / 100,
      nilai_nyata_sen: nilaiNyataSen,
      nilai_nyata: nilaiNyataSen === null ? null : nilaiNyataSen / 100,
      selisih_nilai_sen: selisihNilaiSen,
      selisih_nilai: selisihNilaiSen === null ? null : selisihNilaiSen / 100,
      selisih_persen: selisihPersen,
      melebihi_ambang: melebihiAmbang,
    });
  }

  // Sort by largest variance value (absolute, positive before negative on tie)
  rows.sort((a, b) => {
    const aHas = a.selisih_nilai_sen !== null;
    const bHas = b.selisih_nilai_sen !== null;
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    if (aHas && bHas) {
      const diffAbs = Math.abs(b.selisih_nilai_sen) - Math.abs(a.selisih_nilai_sen);
      if (diffAbs !== 0) return diffAbs;
      return b.selisih_nilai_sen - a.selisih_nilai_sen;
    }
    return Math.abs(b.selisih_qty) - Math.abs(a.selisih_qty);
  });

  // Period start/end timestamps & dates
  const mulaiIso = periodePertama ? (earliestPeriodePertamaIso || opnameAkhir.created_at) : opnameAwal.created_at;
  const akhirIso = opnameAkhir.created_at;
  const tanggalMulai = periodePertama
    ? (earliestPeriodePertamaIso ? formatYmdInTz(earliestPeriodePertamaIso, tz) : opnameAkhir.tanggal)
    : opnameAwal.tanggal;
  const tanggalAkhir = opnameAkhir.tanggal;

  // Sales revenue strictly inside period for Food Cost %
  const menuById = new Map();
  const menuByNama = new Map();
  for (const m of allMenus || []) {
    const mid = String(m.id || '').trim();
    const mn = String(m.nama || '').trim();
    if (mid && !menuById.has(mid)) menuById.set(mid, m);
    if (mn && !menuByNama.has(mn)) menuByNama.set(mn, m);
  }
  let penjualanSen = 0;
  for (const o of allOrders || []) {
    const ts = String(o.created_at || '');
    if (!ts) continue;
    if (!periodePertama && ts <= opnameAwal.created_at) continue;
    if (ts > opnameAkhir.created_at) continue;
    const qty = Math.max(1, Number(o.qty) || 1);
    const mRef = menuById.get(String(o.menu_id || '').trim()) || menuByNama.get(String(o.menu || '').trim()) || null;
    const rawTotal = Number(o.total);
    const orderTotal = (Number.isFinite(rawTotal) && rawTotal > 0)
      ? rawTotal
      : ((mRef ? Number(mRef.harga) || 0 : 0) * qty);
    penjualanSen += Math.round(orderTotal * 100);
  }

  const totalSelisihSen = adaNilai ? (totalNyataSen - totalTeoriSen) : null;
  const totalSelisihPersen = adaNilai ? roundPct(totalSelisihSen, totalTeoriSen) : null;
  const biayaTeoriPersen = (adaNilai && penjualanSen > 0) ? roundPct(totalTeoriSen, penjualanSen) : null;
  const biayaNyataPersen = (adaNilai && penjualanSen > 0) ? roundPct(totalNyataSen, penjualanSen) : null;

  return {
    ok: true,
    status: 200,
    status_periode: 'siap',
    ambang_persen: ambangPersen,
    currency,
    zona_waktu: tz,
    opname_list: opnameList,
    periode: {
      opname_awal_id: opnameAwal ? opnameAwal.id : null,
      opname_akhir_id: opnameAkhir.id,
      periode_pertama: periodePertama,
      tanggal_mulai: tanggalMulai,
      tanggal_akhir: tanggalAkhir,
      mulai_iso: mulaiIso,
      akhir_iso: akhirIso,
    },
    ringkasan: {
      jumlah_bahan_dihitung: rows.length,
      jumlah_tidak_lengkap: tidakLengkap.length,
      jumlah_melebihi_ambang: jumlahMelebihiAmbang,
      ada_nilai: adaNilai,
      total_nilai_teori_sen: adaNilai ? totalTeoriSen : null,
      total_nilai_teori: adaNilai ? totalTeoriSen / 100 : null,
      total_nilai_nyata_sen: adaNilai ? totalNyataSen : null,
      total_nilai_nyata: adaNilai ? totalNyataSen / 100 : null,
      total_selisih_nilai_sen: totalSelisihSen,
      total_selisih_nilai: totalSelisihSen === null ? null : totalSelisihSen / 100,
      total_selisih_persen: totalSelisihPersen,
      penjualan_periode_sen: penjualanSen,
      penjualan_periode: penjualanSen / 100,
      biaya_bahan_teori_persen: biayaTeoriPersen,
      biaya_bahan_nyata_persen: biayaNyataPersen,
    },
    rows,
    tidak_lengkap: tidakLengkap,
  };
}

export { handleLaporanSelisihBahan, DEFAULT_AMBANG_PERSEN };
