// worker/grow-nightly.mjs - Grow access control, locked/demo showcase, and nightly job runner extracted from worker.mjs
import { addDaysYmd, formatCurrencyLabel, formatYmdInTz, getFriendlyErrorMessage, json, localWallTimeToUtcIso, makeRowIdSafe, normalizeTimezone } from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { ADDON_PRICES_RM, TIER_QUOTAS, computeActiveAddons, findLicenseByKode, getAddonPriceForCurrency, getPerpanjangPriceForCurrency, isLicenseActiveServer, normalizeTier } from './lisensi.mjs';
import { BACKUP_TIMEZONE, getShopBahasa, getShopCurrency, getShopNegara, getShopTimezone, normalizeGrowBahasa } from './toko.mjs';
import { GROW_AI_MAX_SARAN_HARIAN, GROW_MIN_SALES_DAYS_FOR_AI, GROW_NIGHTLY_BATCH_SIZE, buildGrowDailySystemPrompt, buildGrowFallbackBriefing, buildGrowSaranKandidat, buildRecentRejectedSaranKeys, callOpenRouterJson, computeGrowPeriodTotals, computeGrowRingkasan, computeGrowSalesDayStats, computeGrowSaranOutcomes, ensureGrowAiTables, getGrowAiApiKey, getGrowAiMonthlyCapRmForTier, getGrowAiMonthlyUsage, getGrowModelMax, getGrowNightlyCursor, insertGrowSaranCandidates, loadGrowCandidateMaps, loadGrowKeputusan30Hari, maybeGenerateGrowWeeklyReport, recordGrowAiUsage, recordGrowKeputusan, setGrowNightlyCursor, validateAiGrowSaranItem } from './grow.mjs';
const GROW_DEMO_ALLOWED_EVENTS = Object.freeze(['buka', 'selesai', 'beli']);
const GROW_UNLOCK_TIER = 'RM 99';
const GROW_UNLOCK_TIER_NAME = 'Pro';
const GROW_ADDON_KEY = 'grow';

async function getGrowAccessInfo(env, kode) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const lis = await findLicenseByKode(env, cleanKode);
  const tier = normalizeTier(lis && lis.tier, cleanKode);
  let addonSettingsObj = {};
  if (env && env.DB && cleanKode) {
    try {
      const addonRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['addons_' + cleanKode]);
      if (addonRow && addonRow.value) {
        const parsed = JSON.parse(String(addonRow.value));
        if (parsed && typeof parsed === 'object') addonSettingsObj = parsed;
      }
    } catch (_) {}
  }
  const [tz, negaraInfo] = await Promise.all([
    getShopTimezone(env, cleanKode),
    getShopNegara(env, cleanKode),
  ]);
  const negaraKode = String((negaraInfo && negaraInfo.negara) || (lis && lis.negara) || '').trim().toUpperCase();
  const addons = computeActiveAddons(lis, addonSettingsObj, tz, negaraKode);
  const licenseActive = isLicenseActiveServer(lis, tz);
  const open = Boolean(lis) && licenseActive && (tier === GROW_UNLOCK_TIER || tier === 'TRIAL' || Boolean(addons.fitur && addons.fitur.grow));
  const currency = await getShopCurrency(env, cleanKode);
  const addonHargaRm = Number(ADDON_PRICES_RM[GROW_ADDON_KEY]) || 0;
  const paketHargaRm = Number(TIER_QUOTAS[GROW_UNLOCK_TIER]?.harga_bulanan) || 0;
  return {
    open,
    expired: Boolean(lis) && !licenseActive,
    tier,
    paket_pembuka: GROW_UNLOCK_TIER,
    paket_pembuka_nama: GROW_UNLOCK_TIER_NAME,
    paket_pembuka_harga_rm: paketHargaRm,
    paket_pembuka_harga_tampilan: getPerpanjangPriceForCurrency(GROW_UNLOCK_TIER, 'bulanan', currency),
    addon_key: GROW_ADDON_KEY,
    addon_harga_rm: addonHargaRm,
    addon_harga_tampilan: getAddonPriceForCurrency(GROW_ADDON_KEY, currency),
    mata_uang: currency,
    addons,
  };
}

function buildGrowLockedResponse(access) {
  if (access && access.expired) {
    return json({
      ok: false,
      locked: true,
      expired: true,
      kode_error: 'LISENSI_KEDALUWARSA',
      error: 'Lisensi sudah kedaluwarsa. Perpanjang paket untuk menggunakan Grow.',
      tier: access.tier,
    }, 403);
  }
  const curLbl = formatCurrencyLabel(access.mata_uang);
  const addonTxt = access.mata_uang === 'IDR'
    ? `${curLbl} ${new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(Number(access.addon_harga_tampilan || 0)))}`
    : `${curLbl} ${new Intl.NumberFormat('en-MY', { minimumFractionDigits: Number.isInteger(Number(access.addon_harga_rm || 0)) ? 0 : 2, maximumFractionDigits: 2 }).format(Number(access.addon_harga_rm || 0))}`;
  return json({
    ok: false,
    locked: true,
    kode_error: 'GROW_LOCKED',
    error: `Grow termasuk di paket ${access.paket_pembuka_nama} (${access.paket_pembuka}) atau add-on Grow ${addonTxt}/bulan.`,
    tier: access.tier,
    paket_pembuka: access.paket_pembuka,
    paket_pembuka_nama: access.paket_pembuka_nama,
    paket_pembuka_harga_rm: access.paket_pembuka_harga_rm,
    paket_pembuka_harga_tampilan: access.paket_pembuka_harga_tampilan,
    addon_key: access.addon_key,
    addon_harga_rm: access.addon_harga_rm,
    addon_harga_tampilan: access.addon_harga_tampilan,
    mata_uang: access.mata_uang,
  }, 403);
}

function buildGrowShowcaseDemo(menuNamaAsli, bahasa, access) {
  const lang = normalizeGrowBahasa(bahasa);
  const pakaiMenuAsli = Boolean(menuNamaAsli && String(menuNamaAsli).trim());
  const menuNama = pakaiMenuAsli ? String(menuNamaAsli).trim().slice(0, 80) : 'Nasi Lemak Ayam Goreng';
  const cur = String(access?.mata_uang || 'MYR').toUpperCase();
  const sym = cur === 'IDR' ? 'Rp' : 'RM';
  const DEMO_AMOUNTS_IDR = { 12: 36000, 10: 30000, 2: 6000, 1: 3000, 0.8: 2400, 600: 1800000, 480: 1440000 };
  const fmt = (rm) => {
    const v = cur === 'IDR' ? (DEMO_AMOUNTS_IDR[rm] ?? Math.round(rm)) : rm;
    return cur === 'IDR'
      ? `${sym} ${new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(v))}`
      : `${sym} ${new Intl.NumberFormat('en-MY', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v)}`;
  };
  const hargaJual = 12;
  const modal = 10;
  const untung = hargaJual - modal;
  const porsiHarian = 20;
  const tambahanHarga = 1;
  const hematPorsi = 0.8;
  const ekstraBulanA = Math.round(porsiHarian * tambahanHarga * 30);
  const ekstraBulanB = Math.round(porsiHarian * hematPorsi * 30);

  const labelContoh = lang === 'en' ? 'Example' : 'Contoh';
  const disclaimer = lang === 'en'
    ? 'Estimated from example data — not a guaranteed result.'
    : (lang === 'ms'
        ? 'Anggaran daripada data contoh — bukan janji hasil.'
        : 'Perkiraan dari data contoh — bukan janji hasil.');

  const masalah = lang === 'en'
    ? {
        judul: `${menuNama} sells well, but profit is thin`,
        ringkasan: `Example: sells about ${porsiHarian} portions/day at ${fmt(hargaJual)}, cost ${fmt(modal)}. Profit is only ${fmt(untung)} per portion (${Math.round((untung / hargaJual) * 100)}%).`,
        angka: [
          { label: 'Selling price', nilai: fmt(hargaJual) },
          { label: 'Cost', nilai: fmt(modal) },
          { label: 'Profit / portion', nilai: fmt(untung) },
          { label: 'Est. daily sales', nilai: `${porsiHarian} portions` },
        ],
      }
    : (lang === 'ms'
        ? {
            judul: `${menuNama} laku, tetapi untung nipis`,
            ringkasan: `Contoh: terjual lebih kurang ${porsiHarian} hidangan/hari pada harga ${fmt(hargaJual)}, modal ${fmt(modal)}. Untung cuma ${fmt(untung)} sehidangan (${Math.round((untung / hargaJual) * 100)}%).`,
            angka: [
              { label: 'Harga jual', nilai: fmt(hargaJual) },
              { label: 'Modal', nilai: fmt(modal) },
              { label: 'Untung / hidangan', nilai: fmt(untung) },
              { label: 'Anggaran jualan/hari', nilai: `${porsiHarian} hidangan` },
            ],
          }
        : {
            judul: `${menuNama} laku, tapi untung tipis`,
            ringkasan: `Contoh: terjual sekitar ${porsiHarian} porsi/hari dengan harga ${fmt(hargaJual)}, modal ${fmt(modal)}. Untung hanya ${fmt(untung)} per porsi (${Math.round((untung / hargaJual) * 100)}%).`,
            angka: [
              { label: 'Harga jual', nilai: fmt(hargaJual) },
              { label: 'Modal', nilai: fmt(modal) },
              { label: 'Untung / porsi', nilai: fmt(untung) },
              { label: 'Perkiraan terjual/hari', nilai: `${porsiHarian} porsi` },
            ],
          });

  const pilihan = lang === 'en'
    ? {
        pertanyaan: `What would you test first for ${menuNama}?`,
        opsi: [
          { id: 'naik_harga', label: `Raise price by ${fmt(tambahanHarga)}`, ringkas: `From ${fmt(hargaJual)} to ${fmt(hargaJual + tambahanHarga)}` },
          { id: 'kurangi_porsi', label: `Trim portion / ingredient cost by ${fmt(hematPorsi)}`, ringkas: `Keep price at ${fmt(hargaJual)}` },
        ],
      }
    : (lang === 'ms'
        ? {
            pertanyaan: `Apa yang bos mahu cuba dulu untuk ${menuNama}?`,
            opsi: [
              { id: 'naik_harga', label: `Naikkan harga ${fmt(tambahanHarga)}`, ringkas: `Daripada ${fmt(hargaJual)} kepada ${fmt(hargaJual + tambahanHarga)}` },
              { id: 'kurangi_porsi', label: `Kurangkan kos / saiz lauk ${fmt(hematPorsi)}`, ringkas: `Kekalkan harga ${fmt(hargaJual)}` },
            ],
          }
        : {
            pertanyaan: `Apa yang ingin bos coba dulu untuk ${menuNama}?`,
            opsi: [
              { id: 'naik_harga', label: `Naikkan harga ${fmt(tambahanHarga)}`, ringkas: `Dari ${fmt(hargaJual)} ke ${fmt(hargaJual + tambahanHarga)}` },
              { id: 'kurangi_porsi', label: `Kurangi biaya / porsi lauk ${fmt(hematPorsi)}`, ringkas: `Harga tetap ${fmt(hargaJual)}` },
            ],
          });

  const hasilMap = {
    naik_harga: lang === 'en'
      ? {
          judul: `Test ${fmt(hargaJual + tambahanHarga)} on ${menuNama}`,
          tindakan: `Raise ${menuNama} by ${fmt(tambahanHarga)} today and monitor whether daily orders hold near ${porsiHarian} portions.`,
          perkiraan_bulanan_rm: ekstraBulanA,
          perkiraan_bulanan_teks: `+${fmt(ekstraBulanA)} / month`,
          dasar: `${porsiHarian} portions × ${fmt(tambahanHarga)} × 30 days`,
          usaha: 'ringan',
          modal_teks: fmt(0),
          risiko: 'Regular customers may pause briefly if other menus also rise at the same time.',
        }
      : (lang === 'ms'
          ? {
              judul: `Cuba harga ${fmt(hargaJual + tambahanHarga)} untuk ${menuNama}`,
              tindakan: `Naikkan harga ${menuNama} sebanyak ${fmt(tambahanHarga)} hari ini dan pantau sama ada jualan kekal sekitar ${porsiHarian} hidangan sehari.`,
              perkiraan_bulanan_rm: ekstraBulanA,
              perkiraan_bulanan_teks: `+${fmt(ekstraBulanA)} / bulan`,
              dasar: `${porsiHarian} hidangan × ${fmt(tambahanHarga)} × 30 hari`,
              usaha: 'ringan',
              modal_teks: fmt(0),
              risiko: 'Pelanggan tetap mungkin perasan jika banyak menu dinaikkan serentak.',
            }
          : {
              judul: `Uji harga ${fmt(hargaJual + tambahanHarga)} untuk ${menuNama}`,
              tindakan: `Naikkan harga ${menuNama} sebesar ${fmt(tambahanHarga)} hari ini dan pantau apakah penjualan tetap sekitar ${porsiHarian} porsi per hari.`,
              perkiraan_bulanan_rm: ekstraBulanA,
              perkiraan_bulanan_teks: `+${fmt(ekstraBulanA)} / bulan`,
              dasar: `${porsiHarian} porsi × ${fmt(tambahanHarga)} × 30 hari`,
              usaha: 'ringan',
              modal_teks: fmt(0),
              risiko: 'Pelanggan tetap bisa merasa berat bila banyak menu dinaikkan bersamaan.',
            }),
    kurangi_porsi: lang === 'en'
      ? {
          judul: `Tighten portion cost for ${menuNama}`,
          tindakan: `Standardize side-dish portions to save about ${fmt(hematPorsi)} per portion while keeping the price at ${fmt(hargaJual)}.`,
          perkiraan_bulanan_rm: ekstraBulanB,
          perkiraan_bulanan_teks: `+${fmt(ekstraBulanB)} / month`,
          dasar: `${porsiHarian} portions × ${fmt(hematPorsi)} × 30 days`,
          usaha: 'ringan',
          modal_teks: fmt(0),
          risiko: 'Do not cut too sharply or customers may feel value dropped.',
        }
      : (lang === 'ms'
          ? {
              judul: `Seragamkan kos lauk ${menuNama}`,
              tindakan: `Sukat bahagian lauk supaya jimat sekitar ${fmt(hematPorsi)} sehidangan sambil mengekalkan harga ${fmt(hargaJual)}.`,
              perkiraan_bulanan_rm: ekstraBulanB,
              perkiraan_bulanan_teks: `+${fmt(ekstraBulanB)} / bulan`,
              dasar: `${porsiHarian} hidangan × ${fmt(hematPorsi)} × 30 hari`,
              usaha: 'ringan',
              modal_teks: fmt(0),
              risiko: 'Jangan kurangkan terlalu banyak supaya pelanggan tidak kecewa.',
            }
          : {
              judul: `Rapikan porsi lauk ${menuNama}`,
              tindakan: `Takar porsi lauk agar hemat sekitar ${fmt(hematPorsi)} per porsi sambil mempertahankan harga ${fmt(hargaJual)}.`,
              perkiraan_bulanan_rm: ekstraBulanB,
              perkiraan_bulanan_teks: `+${fmt(ekstraBulanB)} / bulan`,
              dasar: `${porsiHarian} porsi × ${fmt(hematPorsi)} × 30 hari`,
              usaha: 'ringan',
              modal_teks: fmt(0),
              risiko: 'Jangan kurangi terlalu drastis agar pelanggan tidak kecewa.',
            }),
  };

  return {
    is_demo: true,
    label_contoh: labelContoh,
    disclaimer,
    sumber: 'contoh',
    pakai_menu_asli: pakaiMenuAsli,
    menu_nama: menuNama,
    terkunci: !access?.open,
    paket_pembuka: access?.paket_pembuka || GROW_UNLOCK_TIER,
    paket_pembuka_nama: access?.paket_pembuka_nama || GROW_UNLOCK_TIER_NAME,
    paket_pembuka_harga_rm: access?.paket_pembuka_harga_rm || 0,
    paket_pembuka_harga_tampilan: access?.paket_pembuka_harga_tampilan || 0,
    addon_key: access?.addon_key || GROW_ADDON_KEY,
    addon_harga_rm: access?.addon_harga_rm || 0,
    addon_harga_tampilan: access?.addon_harga_tampilan || 0,
    mata_uang: cur,
    masalah,
    pilihan,
    hasil_map: hasilMap,
  };
}

async function checkGrowShopEligible(env, kode, nowDate) {
  const access = await getGrowAccessInfo(env, kode);
  if (!access.open) {
    return { eligible: false, result: { kode, status: 'skipped_locked', tier: access.tier } };
  }
  const tz = await getShopTimezone(env, kode);
  const stats = await computeGrowSalesDayStats(env, kode, nowDate, tz);
  if (stats.distinctDays < GROW_MIN_SALES_DAYS_FOR_AI) {
    return { eligible: false, result: { kode, status: 'skipped_new_shop', hari_jualan: stats.distinctDays } };
  }
  if (!stats.hasSalesYesterday) {
    return { eligible: false, result: { kode, status: 'skipped_no_sales_yesterday' } };
  }
  const tanggal = stats.todayYmd;
  const existing = await d1First(
    env,
    'grow_briefing',
    'SELECT * FROM grow_briefing WHERE kedai = ? AND tanggal = ? LIMIT 1',
    [kode, tanggal]
  );
  if (existing) {
    return { eligible: false, result: { kode, status: 'skipped_exists', tanggal } };
  }
  return { eligible: true, tz, stats, tanggal, tier: access.tier };
}

async function runGrowNightlyForShop(env, kode, nowDate, opts = {}) {
  let tz = opts.precheck?.tz;
  let stats = opts.precheck?.stats;
  let tier = opts.precheck?.tier || opts.tier || '';
  if (!tz || !stats) {
    const chk = await checkGrowShopEligible(env, kode, nowDate);
    if (!chk.eligible) return chk.result;
    tz = chk.tz;
    stats = chk.stats;
    tier = chk.tier || tier;
  }
  const tanggal = stats.todayYmd;

  const bahasa = await getShopBahasa(env, kode);
  const safeTz = normalizeTimezone(tz);
  const yesterdayYmd = stats.yesterdayYmd;
  const lastWeekYmd = addDaysYmd(yesterdayYmd, -7);

  const [{ payload, detail }, kemarin, mingguLalu, candidateMaps, riwayat30] = await Promise.all([
    computeGrowRingkasan(env, kode, nowDate),
    computeGrowPeriodTotals(env, kode, localWallTimeToUtcIso(yesterdayYmd, 0, 0, 0, 0, safeTz), localWallTimeToUtcIso(tanggal, 0, 0, 0, 0, safeTz)),
    computeGrowPeriodTotals(env, kode, localWallTimeToUtcIso(lastWeekYmd, 0, 0, 0, 0, safeTz), localWallTimeToUtcIso(addDaysYmd(lastWeekYmd, 1), 0, 0, 0, 0, safeTz)),
    loadGrowCandidateMaps(env, kode),
    loadGrowKeputusan30Hari(env, kode, nowDate, safeTz),
  ]);
  const outcomes = await computeGrowSaranOutcomes(env, kode, nowDate, safeTz, bahasa, candidateMaps);
  const rejectedKeys = buildRecentRejectedSaranKeys(riwayat30);

  const bulan = tanggal.slice(0, 7);
  const apiKey = getGrowAiApiKey(env);
  const usage = await getGrowAiMonthlyUsage(env, kode, bulan);
  const capRm = getGrowAiMonthlyCapRmForTier(tier);
  const canUseAi = !!apiKey && usage.biaya_rm < capRm;
  const modelMax = getGrowModelMax(env);

  let sumber = 'aturan';
  let briefingObj = null;
  let aiCandidates = [];
  let saranDibuang = 0;

  if (canUseAi) {
    // Mesin tangan, AI mulut: hanya angka ringkas, riwayat keputusan terstruktur, & ID kandidat; tanpa nama staf, pelanggan, kontak, atau ID pesanan.
    const userPayload = {
      tanggal,
      zona_waktu: safeTz,
      bahasa,
      kemarin: { tanggal: yesterdayYmd, ...kemarin },
      hari_sama_minggu_lalu: { tanggal: lastWeekYmd, ...mingguLalu },
      ringkasan_7_14_hari: {
        menu_terlaris: payload.menu_terlaris,
        menu_sepi: detail.menu_sepi.slice(0, 20),
        stok_habis: detail.stok_habis.slice(0, 20),
        stok_menipis: detail.stok_menipis.slice(0, 20).map(({ _sisaRaw, ...rest }) => rest),
        bahan_menipis: detail.bahan_menipis.slice(0, 20).map(({ _sisaRaw, ...rest }) => rest),
        jam_puncak: { jam: payload.jam_ramai.jam, pesanan: payload.jam_ramai.pesanan },
        batal: payload.batal,
      },
      hasil_saran_7_hari_lalu: outcomes.map(({ saran_id, ...rest }) => rest),
      riwayat_keputusan_30_hari: riwayat30,
      kandidat_menu: candidateMaps.menusList,
      kandidat_bahan: candidateMaps.bahanList,
    };

    const aiRes = await callOpenRouterJson(env, {
      model: modelMax,
      systemPrompt: buildGrowDailySystemPrompt(bahasa),
      userPayload,
    });
    if (aiRes.usage) {
      await recordGrowAiUsage(env, kode, bulan, aiRes.model || modelMax, aiRes.usage);
    }
    if (aiRes.ok && aiRes.data) {
      const b = aiRes.data.briefing;
      const k1 = typeof b?.keadaan_kemarin === 'string' ? b.keadaan_kemarin.trim().slice(0, 600) : '';
      const k2 = typeof b?.prioritas_hari_ini === 'string' ? b.prioritas_hari_ini.trim().slice(0, 300) : '';
      const k3 = typeof b?.angka_dijaga === 'string' ? b.angka_dijaga.trim().slice(0, 200) : '';
      if (k1 && k2 && k3) {
        sumber = 'ai';
        briefingObj = { keadaan_kemarin: k1, prioritas_hari_ini: k2, angka_dijaga: k3, hasil_saran: outcomes };
        const rawList = Array.isArray(aiRes.data.saran) ? aiRes.data.saran : [];
        for (const item of rawList) {
          if (aiCandidates.length >= GROW_AI_MAX_SARAN_HARIAN) break;
          const valid = validateAiGrowSaranItem(item, candidateMaps, rejectedKeys);
          if (valid) {
            aiCandidates.push(valid);
          } else {
            saranDibuang++;
          }
        }
      }
    }
  }

  let saranRes;
  if (sumber === 'ai' && briefingObj) {
    saranRes = await insertGrowSaranCandidates(env, kode, aiCandidates, 'ai', nowDate.getTime());
  } else {
    sumber = 'aturan';
    briefingObj = buildGrowFallbackBriefing(bahasa, kemarin, mingguLalu, detail, outcomes);
    const ruleCandidates = buildGrowSaranKandidat(detail);
    saranRes = await insertGrowSaranCandidates(env, kode, ruleCandidates, 'aturan', nowDate.getTime());
  }

  const briefingId = makeRowIdSafe();
  const nowIso = nowDate.toISOString();
  await d1Run(
    env,
    'INSERT INTO grow_briefing (id, kedai, tanggal, bahasa, sumber, keadaan_kemarin, prioritas_hari_ini, angka_dijaga, hasil_saran, ringkasan_json, status_respon, direspon_pada, oleh_nama, dibuat_pada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      briefingId,
      kode,
      tanggal,
      bahasa,
      sumber,
      briefingObj.keadaan_kemarin,
      briefingObj.prioritas_hari_ini,
      briefingObj.angka_dijaga,
      JSON.stringify(outcomes),
      JSON.stringify({ kemarin, minggu_lalu: mingguLalu }),
      '',
      null,
      '',
      nowIso,
    ]
  );

  for (const o of outcomes) {
    if (!o.saran_id) continue;
    await recordGrowKeputusan(env, {
      kedai: kode,
      sumber_jenis: 'hasil_7_hari',
      referensi_id: o.saran_id,
      tanggal: o.tanggal_sesudah,
      jenis: o.jenis,
      target_id: o.target_id,
      aksi_tipe: o.aksi_tipe,
      judul: o.judul,
      keputusan: 'dievaluasi',
      alasan: '',
      hasil_json: {
        tanggal_diterima: o.tanggal_diterima,
        tanggal_sebelum: o.tanggal_sebelum,
        tanggal_sesudah: o.tanggal_sesudah,
        sebelum: o.sebelum,
        sesudah: o.sesudah,
        delta_porsi_persen: o.delta_porsi_persen,
        delta_omzet_persen: o.delta_omzet_persen,
        data_tipis: o.data_tipis,
      },
      data_tipis: o.data_tipis ? 1 : 0,
      created_at: nowIso,
    });
  }

  const weeklyRes = stats.hasSalesLast7
    ? await maybeGenerateGrowWeeklyReport(env, kode, nowDate, safeTz, bahasa, payload, { ...opts, tier })
    : { status: 'skipped_no_sales_week' };

  return {
    kode,
    status: 'created',
    tanggal,
    sumber,
    briefing_id: briefingId,
    saran_dibuat: saranRes.dibuat,
    saran_dilewati: saranRes.dilewati,
    saran_dibuang: saranDibuang,
    mingguan: weeklyRes,
  };
}

async function runGrowNightly(env, opts = {}) {
  if (!env || !env.DB) {
    console.error('[config] DB tidak tersedia (runGrowNightly).');
    return { ok: false, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }
  await ensureGrowAiTables(env);
  const nowDate = opts.now instanceof Date ? opts.now : (opts.now ? new Date(opts.now) : new Date());
  const todayMyt = formatYmdInTz(nowDate, BACKUP_TIMEZONE);
  const licenses = await d1All(env, 'licenses', 'SELECT * FROM licenses WHERE aktif = 1', []);
  const kodeSet = new Set();
  for (const lic of licenses) {
    const kode = String(lic.kode_warung || '').trim().toUpperCase();
    if (!kode) continue;
    const exp = String(lic.sampai_tanggal || '').trim();
    if (exp && /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp < todayMyt) continue;
    kodeSet.add(kode);
  }
  const activeKodes = Array.from(kodeSet).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const batchSize = Math.max(1, Number(opts.batchSize) || GROW_NIGHTLY_BATCH_SIZE);
  const cursor = await getGrowNightlyCursor(env);
  const skippedResults = [];

  const scanPool = async (kodes) => {
    const picked = [];
    for (const k of kodes) {
      const chk = await checkGrowShopEligible(env, k, nowDate);
      if (chk.eligible) {
        picked.push({ kode: k, precheck: chk });
        if (picked.length > batchSize) break;
      } else {
        skippedResults.push(chk.result);
      }
    }
    return picked;
  };

  const afterKodes = cursor ? activeKodes.filter((k) => k > cursor) : activeKodes;
  let picked = await scanPool(afterKodes);
  if (picked.length === 0 && cursor) {
    const beforeKodes = activeKodes.filter((k) => k <= cursor);
    picked = await scanPool(beforeKodes);
  }

  if (picked.length === 0) {
    return {
      ok: true,
      processed: 0,
      skipped: skippedResults.length,
      cursor_sebelum: cursor,
      cursor_sesudah: cursor,
      results: skippedResults,
    };
  }

  const hasMore = picked.length > batchSize;
  const batch = picked.slice(0, batchSize);
  const nextCursor = hasMore ? batch[batch.length - 1].kode : '';

  const settled = await Promise.allSettled(
    batch.map((item) => runGrowNightlyForShop(env, item.kode, nowDate, { ...opts, precheck: item.precheck }))
  );
  const batchResults = settled.map((s, idx) => (
    s.status === 'fulfilled' ? s.value : { kode: batch[idx].kode, status: 'error' }
  ));

  await setGrowNightlyCursor(env, nextCursor);
  return {
    ok: true,
    processed: batch.length,
    skipped: skippedResults.length,
    cursor_sebelum: cursor,
    cursor_sesudah: nextCursor,
    results: [...batchResults, ...skippedResults],
  };
}

export {
  GROW_DEMO_ALLOWED_EVENTS,
  GROW_UNLOCK_TIER,
  GROW_UNLOCK_TIER_NAME,
  GROW_ADDON_KEY,
  getGrowAccessInfo,
  buildGrowLockedResponse,
  buildGrowShowcaseDemo,
  checkGrowShopEligible,
  runGrowNightlyForShop,
  runGrowNightly,
};
