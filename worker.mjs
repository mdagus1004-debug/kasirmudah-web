// worker.mjs - Cloudflare Worker + Cloudflare D1 (Zero Appwrite)
import { json, getAllowedCorsOrigin, applyCorsHeaders, getRedactSecretsFromEnv, sanitizeErrorMessage, computeDaysDiffYmd, makeRowIdSafe, isDuplicateConstraintError, isCheckConstraintError, roundQty, parseNonNegReal, parsePosReal, parseOptionalHargaBeli, normalizeTimezone, formatYmdInTz, addDaysYmd, roundUang, localWallTimeToUtcIso, parseJsonSafe, roundSen, getNextMonthStartYmd, groupCabangTotalsByCurrency, DEFAULT_SHOP_CURRENCY, ALL_SHOP_ROLES, getFriendlyErrorMessage, resolveRequestLang } from './worker/helpers.mjs';
import { getMemCacheBucket, invalidateShopTzCache, invalidateShopKatalogCache, invalidateShopLicenseCache } from './worker/cache.mjs';
import { d1All, d1First, d1Run, getD1RowById, getD1RowsByIds, tryAutoAddMissingColumns, ensureMenusAllowNegativeStok } from './worker/d1.mjs';
import { broadcastToKedai } from './worker/realtime.mjs';
export { KedaiRoom } from './worker/realtime.mjs';
import { ADDON_PRICES_RM, INCLUDED_ALL_TIER_ADDONS, QUOTA_ADDONS, MAX_KIOSK_QUOTA, parseAddonExpiresMap, getAddonPackDelta, getAddonPriceIdr, getAddonPriceForCurrency, formatHargaAddonLabel, getPerpanjangHari, getEffectiveKioskQuota, checkAddonEligibility, checkKioskAccess, deriveKioskShortCode, makeLayarToken, ensureShopLayarToken, checkLayarStatusAccess, checkQuotaLimit, getPerpanjangPriceRm, getPerpanjangPriceForCurrency, isCabangLicense, getCabangPriceRm, getCabangPriceForCurrency, getReminderLevel, computeAddonExpiryReminders, computeActiveAddons, normalizeTier, normalizePeriode, inferTierFromPaket, getQuotaForTier, sanitizeLicense, isKatalogEnabled, isLicenseActiveServer, isLicenseSetupServer, canSetupLicenseServer, isLicenseExpiredOnlyServer, findLicenseByKode, findLicenseByEmail, findLicensesByEmail, getOwnedCabangLicenses, requireAddonFeature } from './worker/lisensi.mjs';
import { LAYAR_ROLE, LAYAR_TICKET_PREFIX, checkLayarRateLimit, issueLayarSubscribeTicket, getLayarSnapshot, broadcastLayarQueueUpdate } from './worker/layar.mjs';
import { CD_ROLE, CD_WS_TICKET_PREFIX, verifyCdDeviceToken, startCustomerDisplayPair, redeemCustomerDisplayPair, issueCustomerDisplayWsTicketFromDevice, getCustomerDisplaySnapshot, pushCustomerDisplayState, unpairCustomerDisplay } from './worker/customer-display.mjs';
import { PIN_LOGIN_MAX_ATTEMPTS, checkLoginRateLimit, recordLoginFailure, safeEqual, hashPin, verifyPinHash, sanitizeStaf, parseCookies, getClientIp, getShopTokenFromRequest, revokeShopSockets, createShopSession, deleteMatchingShopSessions, verifyShopSession, verifyAdminRequest, handleAdminLogin, generateSixDigitOtp, verifyOtpOwnerSession, getActorFromAuth, verifyShopOrKatalog } from './worker/auth.mjs';
import { getOtpFromEmail, isResendConfigured, answerTelegramCallback, editTelegramMessageText, editTelegramMessageCaption, handleUnhandledErrorSafe, sendBackupAlertEmail, sendBackupAlertTelegram } from './worker/alert.mjs';
import { translateErrorMessage } from './worker/error-messages.mjs';
import { PUBLIC_KATALOG_SETTINGS, maskMenuForRole, broadcastMaskedMenuEvent, broadcastMenuUpdates, applyMenuPatchForBos, attachLiveDapurToMenu, loadDapurNameMap, getShopMenuVersion, bumpShopMenuVersion } from './worker/menu.mjs';
import { SATUAN_BAHAN_LIST, ALASAN_KURANG_BAHAN_LIST, ALASAN_OPNAME_KURANG_LIST, normCaraStok, isStokBahanKosong, parseNullableStokBahan, ensurePaketEColumns, ensurePaketGSchema, parseOptionalAmbangMenipis, parseOptionalAmbangMenu, normalisasiAlasanKurangBahan, normalisasiAlasanOpnameKurang, normalisasiSatuan, isSatuanKnown, satuanSekeluarga, keBasisSatuan, dariBasisSatuan, decimalToScaledBigInt, scaledBigIntToNumber, preparePergerakanStok, prepareLogStok, formatBahanRow, hitungDetailPorsiDariRincian, hitungPorsiDariRincian, hitungModalDariRincian, hitungInfoResepMenu, hitungUlangPorsiDariBahan, buildReturOrderStokStmts, buildVerifikasiOrdersPlan, getSemakPagiCandidates } from './worker/stok.mjs';
import { ORDER_TOTAL_TOLERANCE, ALASAN_BATAL_LIST, normalisasiAlasanBatal, isExactSen, parseOrderMetaServer, mergeOrderMetaPreservingPricing, hitungPajakDanServiceServer, computeServerOrderPricing, computeSnapshotOrderPricing, broadcastOrderUpdates, normalizeMixedPaymentParts, allocatePaymentPartsToOrders, attachPaymentPartsToOrders, parseTableGroupRow, listActiveTableGroups, dissolveEmptyTableGroups, extractVariantBahanNeedsServer } from './worker/pesanan.mjs';
import { BACKUP_TIMEZONE, DEFAULT_SHOP_NEGARA, normalizeNegaraKode, getNegaraPreset, isTimezoneAllowedForNegara, isPajakModeAllowedForNegara, getMetodeNonTunaiForNegara, isPaymentMethodAllowedForNegara, normalizeModeRestoran, resolveModeRestoran, normalizeTampilkanPelayan, resolveTampilkanPelayan, buildNewShopSettingsInsertStmts, parseCurrencyFromSettingRow, getShopCurrency, getShopTimezone, DEFAULT_SHOP_TIMEZONE, buildTzAndCurrencyResult, resolveShopTzAndCurrency, GROW_ALLOWED_BAHASA, normalizeGrowBahasa, getShopBahasa, setShopBahasa, getShopNegara, setShopNegara, adminCorrectShopNegara, loadCoreShopSettings, checkCurrencyChangeAllowed, adminUnlockAndChangeCurrency } from './worker/toko.mjs';
import { GROW_SELECT_SESSION_TTL_MS, GROW_SELECT_MAX_DEPTH, GROW_SELECT_ALLOWED_PINTU, GROW_NIGHTLY_CRON, GROW_MIN_SALES_DAYS_FOR_AI, GROW_AI_DISKON_MIN, GROW_AI_DISKON_MAX, GROW_AI_HARGA_MIN_RATIO, GROW_AI_HARGA_MAX_RATIO, ensureGrowSaranTable, ensureGrowAiTables, validateGrowAksi, parseGrowAksiSafe, formatGrowSaranRow, writeGrowSaranLog, computeGrowRingkasan, buildGrowSaranKandidat, recordGrowKeputusan, loadGrowKeputusan30Hari, insertGrowSaranCandidates, computeGrowSalesDayStats, buildGrowDemoBriefing, formatGrowBriefingRow, formatGrowMingguanRow } from './worker/grow.mjs';
import { getGrowSelectDoors, computeGrowSelectMetrics, pickGrowSelectMostImportant, generateGrowSelectOptionsStep, generateGrowSelectActionStep, formatGrowSelectSessionResponse } from './worker/grow-select.mjs';
import { GROW_DEMO_ALLOWED_EVENTS, getGrowAccessInfo, buildGrowLockedResponse, buildGrowShowcaseDemo, runGrowNightly } from './worker/grow-nightly.mjs';
import { BACKUP_DAILY_CRON, RETENTION_POLICY, getDurableBackupStatus, runBackup } from './worker/backup.mjs';
import { PAYMENT_STATUS, MAX_AI_UPLOAD_ATTEMPTS, AI_LIMIT_REACHED_REASON, AI_LIMIT_REACHED_BOS_MSG, AI_QUEUE_BATCH_SIZE, normalizePaymentStatus, getPaymentMeta, savePaymentMeta, generatePaymentOrderNumber, writePaymentAuditLog, validateProofImageDataUrl, bacaResi, enrichPaymentRow, approvePerpanjangOrder, rejectPerpanjangOrder, approveAddonOrder, rejectAddonOrder, cancelPendingPaymentOrder, markPaymentFinalVerified, revokeAutoApprovedOrder, evaluasiResiOtomatis, nextAiQueueSeq, getAiQueueLoad, processAiEvaluationQueue, computeProofHash, upsertPaymentProofIndex, backfillPaymentProofIndex, checkAndSendWajibManualReminders, maybeCheckWajibManualReminders, expireOverdueAddons } from './worker/pembayaran.mjs';
import { buildProofPhotoApiUrl, uploadResiDataUrlToR2, findLatestResiObjectInR2, handleAdminGetProofPhoto, backfillPaymentProofsToR2 } from './worker/resi-r2.mjs';
import { loadGatewayConfigRow, formatGatewayConfigForBos, buildGatewayConfigForBos, saveGatewayConfig, getGatewayStatusPublic, getMejaTokenFromRequest, attachOrderToMejaSession, expireStaleDynamicPayments, createDynamicPayment, checkDynamicPayment, detectGatewayPayloadRef, processGatewayWebhook, listPaymentIssues, resolvePaymentIssue } from './worker/gateway.mjs';
import { getLoyaltyConfig, saveLoyaltyConfig, getLoyaltyCustomerByPhone, awardLoyaltyPoints, validateLoyaltyRedeem, claimRedeemPoints, rollbackRedeemPoints, makeRedeemRefKey, allocateSenByWeight } from './worker/loyalty.mjs';
import { handleAbsenMasuk, handleAbsenPulang, handleAbsenList, handleAbsenKoreksi, handleJadwalList, handleJadwalSave, handleJadwalHariIni } from './worker/absensi.mjs';
import { normalizeKomisiPersen, stripKomisiFromOrder, resolveOrderOmzetForKomisi, resolveKomisiSnapshotForOrder, handleKomisiList, handleKomisiSave, handleKomisiRekap } from './worker/komisi.mjs';
import { handleCabangMenuPreview, handleCabangMenuSync } from './worker/sinkron-menu.mjs';
import { handleSupplierList, handleSupplierSave, handleSupplierToggle, handlePembelianList, handlePembelianSimpan, handlePembelianBatal, handlePembelianBayar, handlePembelianBayarBatal, handleHutangRingkasan } from './worker/pembelian.mjs';
import { ensureAkunTables, buildOrderSaleMutasiStmts, prepareMutasiCancelByRef, handleAkunList, handleAkunSave, handleAkunToggle, handleAkunMutasiList, handleAkunTransfer, handleAkunTransferBatal, handleAkunMutasiEditBlocked } from './worker/akun.mjs';
import { handleBiayaKategoriList, handleBiayaKategoriSave, handleBiayaList, handleBiayaSimpan, handleBiayaBatal, handleLaporanLabaRugi, handleLaporanArusKas } from './worker/keuangan.mjs';
import { applyEinvoiceOnOrderFinish, assignNoAntrianForOrders, handleEinvoiceConfigGet, handleEinvoiceConfigSave, handleEinvoiceTandai, handleEinvoiceRekap, handleEinvoiceRekapCsv, handleEinvoiceExportTemplateCsv, handleEinvoiceExportCoretaxXml, handleEinvoiceReminder } from './worker/einvoice.mjs';
import { handleMyInvoisConfigGet, handleMyInvoisConfigSave, handleMyInvoisListSubmissions, handleMyInvoisSend } from './worker/einvoice-myinvois.mjs';
import { handleSaluranConfigGet, handleSaluranConfigSave, handleSaluranRekap, computeSaluranPriceUnit, computeSaluranKomisenSen, resolveChannelForOrder } from './worker/saluran.mjs';
import { handleLaporanSelisihBahan } from './worker/selisih-bahan.mjs';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_SESSION_TTL_MS = 10 * 60 * 1000;


const CORS_ALLOW_METHODS = 'GET, POST, PATCH, DELETE, OPTIONS';
const CORS_ALLOW_HEADERS = 'Content-Type, Authorization, X-Admin-Token, X-Shop-Token';


const MEM_TTL_LICENSE_MS = 45 * 1000;
const MEM_TTL_KATALOG_MS = 5 * 60 * 1000;
const KIOSK_ROLE = 'kiosk';
const KIOSK_TICKET_PREFIX = 'kiosk_ws_ticket:';
const KIOSK_TICKET_TTL_SEC = 60;

// ---------- helper ----------
function sanitizePaymentOrderForBoss(out) {
  if (!out || typeof out !== 'object') return out;
  delete out.bukti_bayar;
  delete out.bukti_bayar_url;
  delete out.bukti_bayar_key;
  delete out.bukti_bayar_hash;
  delete out.bukti_bayar_size;
  delete out.bukti_bayar_mime;
  delete out.bukti_hash;
  delete out.bukti_versi;
  delete out.bukti_riwayat;
  delete out.ai_status;
  delete out.ai_alasan;
  delete out.ai_resi;
  delete out.ai_dibaca_pada;
  delete out.wajib_manual;
  delete out.wajib_manual_alasan;
  delete out.wajib_manual_sejak;
  delete out.wajib_manual_duplikat_id;
  delete out.wajib_manual_duplikat_nomor;
  delete out.wajib_manual_duplikat_kode;
  delete out.wajib_manual_diloloskan;
  delete out.wajib_manual_alasan_sebelumnya;
  delete out.wajib_manual_duplikat_sebelumnya;
  delete out.pengingat_manual_dikirim_pada;
  delete out.pengingat_manual_sent;
  delete out.nomor_rujukan;
  delete out.perlu_admin;
  delete out.ai_antri_at;
  delete out.ai_antri_urutan;
  return out;
}






async function writeAdminAuditLog(env, {
  kode_warung,
  aksi,
  admin = 'Admin',
  dari = '',
  ke = '',
  alasan = '',
  ringkasan = '',
  extra = {},
  waktu = new Date().toISOString(),
}) {
  if (!env || !env.DB || !kode_warung) return null;
  const rid = makeRowIdSafe();
  const detailObj = {
    admin: String(admin || 'Admin'),
    aksi: String(aksi || ''),
    alasan: String(alasan || ''),
    paket: String(ringkasan || ''),
    ...extra,
    waktu,
  };
  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [rid, String(kode_warung).trim().toUpperCase(), String(aksi || 'ADMIN_AKSI'), JSON.stringify(detailObj), String(admin || 'Admin'), String(dari || ''), String(ke || ''), waktu, waktu]
  );
  return rid;
}

async function loadAdminDashboardState(env, reqBulan = '') {
  const bulanIni = /^\d{4}-\d{2}$/.test(String(reqBulan || '').trim())
    ? String(reqBulan).trim()
    : formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE).slice(0, 7);

  const [licenses, perpRows, addonRows, pengaturanRows, metaPerpRows, metaAddonRows, addonSetRows, tzRows, negaraRows, archivedRows, bayarLogsRows] = await Promise.all([
    d1All(env, 'licenses', 'SELECT * FROM licenses'),
    d1All(env, 'perpanjang_requests', 'SELECT * FROM perpanjang_requests ORDER BY created_at DESC'),
    d1All(env, 'addon_requests', 'SELECT * FROM addon_requests ORDER BY created_at DESC'),
    d1All(env, 'pengaturan', 'SELECT * FROM pengaturan'),
    d1All(env, 'settings', 'SELECT "key", json_remove(value, \'$.bukti_bayar\', \'$.bukti_riwayat\') AS value FROM settings WHERE "key" LIKE ?', ['pay_meta_perpanjang_%']),
    d1All(env, 'settings', 'SELECT "key", json_remove(value, \'$.bukti_bayar\', \'$.bukti_riwayat\') AS value FROM settings WHERE "key" LIKE ?', ['pay_meta_addon_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['addons_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['tz_%']),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['negara_%']).catch(() => []),
    d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['archived_%']).catch(() => []),
    d1All(env, 'logs', 'SELECT * FROM logs WHERE aksi LIKE ?', ['BAYAR_%']).catch(() => []),
  ]);

  const pgByKode = {};
  for (const p of pengaturanRows) {
    const k = String(p.kedai || '').trim().toUpperCase();
    if (k) pgByKode[k] = p;
  }

  const tzByKode = {};
  for (const r of tzRows) {
    const k = String(r.key || '');
    if (!k.startsWith('tz_')) continue;
    const kode = k.slice(3).trim().toUpperCase();
    try {
      const parsed = JSON.parse(String(r.value || '{}'));
      if (parsed && parsed.tz) tzByKode[kode] = normalizeTimezone(parsed.tz);
    } catch (_) {}
  }

  const negaraByKode = {};
  for (const r of negaraRows) {
    const k = String(r.key || '');
    if (!k.startsWith('negara_')) continue;
    const kode = k.slice(7).trim().toUpperCase();
    try {
      const parsed = JSON.parse(String(r.value || '{}'));
      const nVal = parsed && typeof parsed === 'object' ? parsed.negara : parsed;
      const norm = normalizeNegaraKode(nVal);
      if (kode && norm) negaraByKode[kode] = norm;
    } catch (_) {
      const norm = normalizeNegaraKode(r.value);
      if (kode && norm) negaraByKode[kode] = norm;
    }
  }

  const addonSetByKode = {};
  for (const r of addonSetRows) {
    const k = String(r.key || '');
    if (!k.startsWith('addons_')) continue;
    const kode = k.slice(7).trim().toUpperCase();
    try {
      const parsed = JSON.parse(String(r.value || '{}'));
      if (parsed && typeof parsed === 'object') addonSetByKode[kode] = parsed;
    } catch (_) {}
  }

  const archivedByKode = {};
  for (const r of archivedRows) {
    const k = String(r.key || '');
    if (!k.startsWith('archived_')) continue;
    const kode = k.slice(9).trim().toUpperCase();
    if (!kode) continue;
    try {
      const parsed = JSON.parse(String(r.value || '{}'));
      if (parsed && parsed.archived) archivedByKode[kode] = parsed;
    } catch (_) {}
  }

  const verifiedKodeFromLogs = new Set();
  for (const l of bayarLogsRows) {
    const aksi = String(l.aksi || '').trim().toUpperCase();
    if (aksi === 'BAYAR_SETUJU' || aksi === 'BAYAR_VERIFIKASI_AKHIR') {
      const k = String(l.kedai || '').trim().toUpperCase();
      if (k) verifiedKodeFromLogs.add(k);
    }
  }

  const parseMetaMap = (rows, prefix) => {
    const out = {};
    for (const mr of rows) {
      const k = String(mr.key || '');
      if (!k.startsWith(prefix)) continue;
      try { out[k.slice(prefix.length)] = JSON.parse(String(mr.value || '{}')); } catch (_) {}
    }
    return out;
  };
  const perpMetaById = parseMetaMap(metaPerpRows, 'pay_meta_perpanjang_');
  const addonMetaById = parseMetaMap(metaAddonRows, 'pay_meta_addon_');

  const namaByKode = {};
  const licNegaraByKode = {};
  for (const l of licenses) {
    const k = String(l.kode_warung || '').trim().toUpperCase();
    if (k) {
      namaByKode[k] = String(l.nama_warung || (pgByKode[k] && pgByKode[k].nama_warung) || '');
      licNegaraByKode[k] = l.negara ? normalizeNegaraKode(l.negara) : '';
    }
  }

  const allPayments = [
    ...perpRows.map((r) => {
      const id = r.id || r.$id;
      const kode = String(r.kode_warung || '').trim().toUpperCase();
      const row = enrichPaymentRow(r, 'perpanjang', perpMetaById[id], namaByKode[kode] || '', licNegaraByKode[kode] || negaraByKode[kode] || '');
      row.no_wa = String((pgByKode[kode] && pgByKode[kode].no_wa) || '');
      return row;
    }),
    ...addonRows.map((r) => {
      const id = r.id || r.$id;
      const kode = String(r.kode_warung || '').trim().toUpperCase();
      const row = enrichPaymentRow(r, 'addon', addonMetaById[id], namaByKode[kode] || '', licNegaraByKode[kode] || negaraByKode[kode] || '');
      row.no_wa = String((pgByKode[kode] && pgByKode[kode].no_wa) || '');
      return row;
    }),
  ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

  const paymentsByKode = {};
  let totalMenungguVerifikasi = 0;
  let totalBelumVerifikasiAkhir = 0;
  let pemasukanBulanIni = 0;
  let pemasukanBulanIniMYR = 0; // PERBAIKAN IDR: total pemasukan bulan ini mata uang MYR
  let pemasukanBulanIniIDR = 0; // PERBAIKAN IDR: total pemasukan bulan ini mata uang IDR
  const monthlyPayments = [];

  for (const p of allPayments) {
    const k = String(p.kode_warung || '').trim().toUpperCase();
    if (k) {
      if (!paymentsByKode[k]) paymentsByKode[k] = [];
      paymentsByKode[k].push(p);
    }
    if (p.status === PAYMENT_STATUS.WAITING_VERIFICATION) totalMenungguVerifikasi++;
    if (p.belum_verifikasi_akhir) totalBelumVerifikasiAkhir++;
    if (p.status === PAYMENT_STATUS.ACTIVE) {
      const effDate = String(p.diproses_pada || p.tanggal_bayar || p.updated_at || p.created_at || '').slice(0, 7);
      if (effDate === bulanIni) {
        const mataUang = p.mata_uang || 'MYR'; // PERBAIKAN IDR: ambil mata uang transaksi
        const fallbackIdrSum = p.type === 'addon'
          ? getAddonPriceIdr(p.jenis_addon || '')
          : (p.is_cabang
            ? getCabangPriceForCurrency(p.tier || inferTierFromPaket(p.paket, 'RM 29'), p.periode || normalizePeriode('', p.paket), 'IDR')
            : getPerpanjangPriceForCurrency(p.tier || inferTierFromPaket(p.paket, 'RM 29'), p.periode || normalizePeriode('', p.paket), 'IDR'));
        const nom = Number(p.jumlah_dibayar || (mataUang === 'IDR' ? (p.harga_paket_tampilan || fallbackIdrSum) : p.harga_paket)) || 0; // PERBAIKAN IDR: nominal dibayar sesuai tabel IDR/MYR
        if (mataUang === 'IDR') { // PERBAIKAN IDR: pisahkan akumulasi IDR dan MYR
          pemasukanBulanIniIDR = Math.round((pemasukanBulanIniIDR + nom) * 100) / 100; // PERBAIKAN IDR: tambah pemasukan IDR
        } else {
          pemasukanBulanIniMYR = Math.round((pemasukanBulanIniMYR + nom) * 100) / 100; // PERBAIKAN IDR: tambah pemasukan MYR
          pemasukanBulanIni = Math.round((pemasukanBulanIni + nom) * 100) / 100; // PERBAIKAN IDR: jaga pemasukanBulanIni MYR
        }
        monthlyPayments.push({
          id: p.id || p.$id || '',
          nomor_pesanan: p.nomor_pesanan || '-',
          tanggal: String(p.diproses_pada || p.tanggal_bayar || p.created_at || '').slice(0, 10),
          kode_warung: k,
          nama_warung: p.nama_warung || namaByKode[k] || '',
          no_wa: p.no_wa || '',
          tipe: p.type === 'addon' ? 'Add-on' : 'Perpanjang',
          paket: p.paket || p.jenis_addon || '-',
          mata_uang: mataUang, // PERBAIKAN IDR: sertakan mata uang per item laporan
          jumlah_dibayar: nom,
          diproses_pada: p.diproses_pada || p.created_at || '',
        });
      }
    }
  }

  let totalTokoAktif = 0;
  let totalMauHabis7Hari = 0;
  let totalTokoTerarsip = 0;
  const reminders = [];
  const allStores = [];

  for (const rawLis of licenses) {
    const lis = sanitizeLicense(rawLis);
    const kode = String(lis.kode_warung || '').trim().toUpperCase();
    const pg = pgByKode[kode] || {};
    const tz = tzByKode[kode] || DEFAULT_SHOP_TIMEZONE;
    const todayShop = formatYmdInTz(new Date(), tz);
    const exp = String(lis.sampai_tanggal || '').trim();
    const sisaHariNum = computeDaysDiffYmd(exp, todayShop);
    const aktifDb = Boolean(lis.aktif);
    const aktifEfektif = aktifDb && (sisaHariNum === null || sisaHariNum >= 0);
    const reminderLevel = getReminderLevel(sisaHariNum, aktifDb);
    const negaraKode = normalizeNegaraKode(lis.negara) || negaraByKode[kode] || '';
    const addonsInfo = computeActiveAddons(lis, addonSetByKode[kode] || {}, tz, negaraKode);
    const shopPays = paymentsByKode[kode] || [];
    const orderNumbers = shopPays.map((p) => p.nomor_pesanan).filter(Boolean);
    const hasPendingVerification = shopPays.some((p) => p.status === PAYMENT_STATUS.WAITING_VERIFICATION);
    const hasRejected = shopPays.some((p) => p.status === PAYMENT_STATUS.REJECTED);
    const hasVerifiedPayment = verifiedKodeFromLogs.has(kode) || shopPays.some(
      (p) => p.status === PAYMENT_STATUS.ACTIVE || p.verifikasi_akhir_status === 'sudah'
    );
    const archInfo = archivedByKode[kode] || null;
    const isArchived = Boolean(archInfo && archInfo.archived);

    if (isArchived) {
      totalTokoTerarsip++;
    } else {
      if (aktifEfektif) totalTokoAktif++;
      if (reminderLevel) {
        totalMauHabis7Hari++;
        reminders.push({
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || pg.nama_warung || ''),
          no_wa: String(pg.no_wa || ''),
          email_pembeli: String(lis.email_pembeli || ''),
          sampai_tanggal: exp,
          sisa_hari: sisaHariNum,
          reminder_level: reminderLevel,
          tier: lis.tier,
        });
      }
    }

    allStores.push({
      id: lis.id || lis.$id || '',
      kode_warung: kode,
      nama_warung: String(lis.nama_warung || pg.nama_warung || ''),
      no_wa: String(pg.no_wa || ''),
      email_pembeli: String(lis.email_pembeli || ''),
      aktif: aktifDb,
      aktif_efektif: aktifEfektif,
      diblokir: !aktifDb,
      sampai_tanggal: exp,
      sisa_hari: sisaHariNum,
      reminder_level: reminderLevel,
      tier: lis.tier,
      periode: lis.periode,
      addons_aktif: addonsInfo.labels,
      addons_detail: addonsInfo,
      order_numbers: orderNumbers,
      latest_payment_status: shopPays[0] ? shopPays[0].status : '',
      has_pending_verification: hasPendingVerification,
      has_rejected: hasRejected,
      jumlah_bayaran: shopPays.length,
      archived: isArchived,
      archived_at: (archInfo && archInfo.archived_at) || '',
      has_verified_payment: hasVerifiedPayment,
      can_delete_permanently: !hasVerifiedPayment,
    });
  }

  reminders.sort((a, b) => (a.sisa_hari - b.sisa_hari) || a.kode_warung.localeCompare(b.kode_warung));
  const sortStores = (arr) => arr.sort((a, b) => {
    const aUrg = a.reminder_level ? 0 : 1;
    const bUrg = b.reminder_level ? 0 : 1;
    if (aUrg !== bUrg) return aUrg - bUrg;
    if (aUrg === 0) return (a.sisa_hari - b.sisa_hari) || a.kode_warung.localeCompare(b.kode_warung);
    return String(a.sampai_tanggal || '9999-12-31').localeCompare(String(b.sampai_tanggal || '9999-12-31')) || a.kode_warung.localeCompare(b.kode_warung);
  });
  const stores = sortStores(allStores.filter((s) => !s.archived));
  const archivedStores = allStores
    .filter((s) => s.archived)
    .sort((a, b) => String(b.archived_at || '').localeCompare(String(a.archived_at || '')) || a.kode_warung.localeCompare(b.kode_warung));

  return {
    bulanIni,
    summary: {
      totalToko: stores.length,
      totalTokoAktif,
      totalTokoTerarsip,
      totalMenungguVerifikasi,
      totalBelumVerifikasiAkhir,
      totalMauHabis7Hari,
      pemasukanBulanIni,
      pemasukanBulanIniMYR, // PERBAIKAN IDR: ringkasan pemasukan MYR
      pemasukanBulanIniIDR, // PERBAIKAN IDR: ringkasan pemasukan IDR
    },
    reminders,
    stores,
    archivedStores,
    allStores,
    allPayments,
    paymentsByKode,
    monthlyPayments,
    pgByKode,
    addonSetByKode,
    namaByKode,
  };
}

function makeKodeWarung() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  let s = '', s2 = '';
  for (let i = 0; i < 4; i++) s += chars[b[i] % chars.length];
  for (let i = 4; i < 8; i++) s2 += chars[b[i] % chars.length];
  return 'KM-' + s + '-' + s2;
}


// ---------- D1 layer (single data strategy, Appwrite system field mapping) ----------















async function computeShopOmzetSummary(env, licRow, nowDate) {
  const cleanKode = String((licRow && licRow.kode_warung) || '').trim().toUpperCase();
  const tzMu = await resolveShopTzAndCurrency(env, cleanKode);
  const todayYmd = formatYmdInTz(nowDate, tzMu.tz);
  const bulanIni = todayYmd.slice(0, 7);
  const monthStartYmd = bulanIni + '-01';
  const nextMonthStartYmd = getNextMonthStartYmd(bulanIni);
  const queryStartIso = new Date(Date.parse(localWallTimeToUtcIso(monthStartYmd, 0, 0, 0, 0, tzMu.tz)) - 14 * 3600000).toISOString();
  const queryEndIso = new Date(Date.parse(localWallTimeToUtcIso(nextMonthStartYmd, 0, 0, 0, 0, tzMu.tz)) + 14 * 3600000).toISOString();

  const [orders, menus, rekapRow] = await Promise.all([
    d1All(
      env,
      'orders',
      'SELECT * FROM orders WHERE kedai = ? AND status = ? AND created_at >= ? AND created_at < ?',
      [cleanKode, 'selesai', queryStartIso, queryEndIso]
    ),
    d1All(env, 'menus', 'SELECT id, nama, harga FROM menus WHERE kedai = ?', [cleanKode]),
    d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['rekap_bulanan_' + cleanKode]).catch(() => null),
  ]);

  const menuHargaById = new Map();
  const menuHargaByNama = new Map();
  for (const m of menus) {
    const h = Number(m && m.harga) || 0;
    const mid = String((m && (m.id || m.$id)) || '').trim();
    const mn = String((m && m.nama) || '').trim();
    if (mid && !menuHargaById.has(mid)) menuHargaById.set(mid, h);
    if (mn && !menuHargaByNama.has(mn)) menuHargaByNama.set(mn, h);
  }

  let omzetHari = 0;
  let orderHari = 0;
  let omzetBulan = 0;
  let orderBulan = 0;
  for (const o of orders) {
    if (!o || String(o.status || '') !== 'selesai') continue;
    const ts = o.created_at || o.created;
    if (!ts) continue;
    const tgl = formatYmdInTz(ts, tzMu.tz);
    if (tgl.slice(0, 7) !== bulanIni) continue;
    const rawTotal = Number(o.total);
    const qty = Number(o.qty) || 1;
    let unitHarga = 0;
    const mid = String(o.menu_id || '').trim();
    const mn = String(o.menu || '').trim();
    if (mid && menuHargaById.has(mid)) unitHarga = menuHargaById.get(mid);
    else if (mn && menuHargaByNama.has(mn)) unitHarga = menuHargaByNama.get(mn);
    const total = rawTotal > 0 ? rawTotal : unitHarga * qty;
    omzetBulan += total;
    orderBulan += 1;
    if (tgl === todayYmd) {
      omzetHari += total;
      orderHari += 1;
    }
  }

  let arsipBulanIni = 0;
  let arsipOrderBulanIni = 0;
  if (rekapRow && rekapRow.value) {
    try {
      const rekapParsed = JSON.parse(String(rekapRow.value));
      const curRekap = rekapParsed && typeof rekapParsed === 'object' ? rekapParsed[bulanIni] : null;
      if (curRekap && typeof curRekap === 'object') {
        arsipBulanIni = Number(curRekap.omset) || 0;
        arsipOrderBulanIni = Number(curRekap.order) || 0;
        omzetBulan += arsipBulanIni;
        orderBulan += arsipOrderBulanIni;
      }
    } catch (_) {}
  }

  const sanitized = sanitizeLicense(licRow);
  const exp = String(sanitized.sampai_tanggal || '').trim();
  const aktifSekarang = Boolean(sanitized.aktif) && (!exp || exp >= todayYmd);

  return {
    kode_warung: cleanKode,
    nama_warung: String(sanitized.nama_warung || cleanKode),
    status: String(sanitized.status || ''),
    aktif: Boolean(sanitized.aktif),
    aktif_sekarang: aktifSekarang,
    sampai_tanggal: exp,
    zona_waktu: tzMu.tz,
    tz_fallback: tzMu.tzFallback,
    tz_fallback_reason: tzMu.tzFallbackReason,
    mata_uang: tzMu.currency,
    simbol: tzMu.simbol,
    sen: tzMu.sen,
    currency_fallback: tzMu.currencyFallback,
    tanggal_lokal: todayYmd,
    bulan_lokal: bulanIni,
    omzet_hari_ini: roundUang(omzetHari),
    order_hari_ini: orderHari,
    omzet_bulan_ini: roundUang(omzetBulan),
    order_bulan_ini: orderBulan,
    arsip_bulan_ini: roundUang(arsipBulanIni),
  };
}

async function computeShopsOmzetSummaryBatch(env, licRows, nowDate) {
  if (!Array.isArray(licRows) || !licRows.length) return [];
  const kodes = Array.from(new Set(licRows.map((r) => String((r && r.kode_warung) || '').trim().toUpperCase()).filter(Boolean)));
  if (!kodes.length) return [];

  // 1. Batch settings (negara_, tz_, mata_uang_, rekap_bulanan_) for all shops
  const licNegaraMap = new Map();
  for (const r of licRows) {
    const k = String((r && r.kode_warung) || '').trim().toUpperCase();
    if (!k || licNegaraMap.has(k)) continue;
    const n = r && r.negara ? normalizeNegaraKode(r.negara) : '';
    if (n) licNegaraMap.set(k, n);
  }
  const settingMap = new Map();
  const settingKeys = [];
  for (const k of kodes) {
    settingKeys.push('negara_' + k, 'tz_' + k, 'mata_uang_' + k, 'rekap_bulanan_' + k);
  }
  for (let i = 0; i < settingKeys.length; i += 90) {
    const chunk = settingKeys.slice(i, i + 90);
    const ph = chunk.map(() => '?').join(', ');
    const sRows = await d1All(env, 'settings', `SELECT "key", value FROM settings WHERE "key" IN (${ph})`, chunk).catch(() => []);
    for (const s of sRows) {
      if (s && s.key) settingMap.set(String(s.key), s);
    }
  }

  // Resolve timezone, currency (licenses.negara first) & monthly window per shop
  const shopMeta = new Map();
  let minStartIso = '';
  let maxEndIso = '';
  for (const k of kodes) {
    const tzMu = buildTzAndCurrencyResult(settingMap.get('tz_' + k) || null, settingMap.get('mata_uang_' + k) || null);
    let resolvedNegara = licNegaraMap.get(k) || '';
    if (!resolvedNegara) {
      const negRow = settingMap.get('negara_' + k) || null;
      if (negRow && negRow.value) {
        try {
          const parsedNeg = JSON.parse(String(negRow.value));
          if (parsedNeg && parsedNeg.negara) resolvedNegara = normalizeNegaraKode(parsedNeg.negara);
        } catch (_) {}
      }
    }
    if (resolvedNegara) {
      const preset = getNegaraPreset(resolvedNegara);
      tzMu.currency = preset.currency;
      tzMu.simbol = preset.simbol;
      tzMu.sen = preset.sen;
      tzMu.currencyFallback = false;
    }
    const todayYmd = formatYmdInTz(nowDate, tzMu.tz);
    const bulanIni = todayYmd.slice(0, 7);
    const monthStartYmd = bulanIni + '-01';
    const nextMonthStartYmd = getNextMonthStartYmd(bulanIni);
    const queryStartIso = new Date(Date.parse(localWallTimeToUtcIso(monthStartYmd, 0, 0, 0, 0, tzMu.tz)) - 14 * 3600000).toISOString();
    const queryEndIso = new Date(Date.parse(localWallTimeToUtcIso(nextMonthStartYmd, 0, 0, 0, 0, tzMu.tz)) + 14 * 3600000).toISOString();
    if (!minStartIso || queryStartIso < minStartIso) minStartIso = queryStartIso;
    if (!maxEndIso || queryEndIso > maxEndIso) maxEndIso = queryEndIso;
    shopMeta.set(k, { tzMu, todayYmd, bulanIni, queryStartIso, queryEndIso });
  }

  // 2 & 3. Batch menus & completed orders across all shops in one widest time range
  const menusByKedai = new Map();
  const ordersByKedai = new Map();
  for (let i = 0; i < kodes.length; i += 85) {
    const chunk = kodes.slice(i, i + 85);
    const ph = chunk.map(() => '?').join(', ');
    const [mRows, oRows] = await Promise.all([
      d1All(env, 'menus', `SELECT kedai, id, nama, harga FROM menus WHERE kedai IN (${ph})`, chunk),
      d1All(
        env,
        'orders',
        `SELECT kedai, status, created_at, total, qty, menu_id, menu FROM orders WHERE kedai IN (${ph}) AND status = ? AND created_at >= ? AND created_at < ?`,
        [...chunk, 'selesai', minStartIso, maxEndIso]
      ),
    ]);
    for (const m of mRows) {
      const mk = String((m && m.kedai) || '').trim().toUpperCase();
      if (!mk) continue;
      if (!menusByKedai.has(mk)) menusByKedai.set(mk, []);
      menusByKedai.get(mk).push(m);
    }
    for (const o of oRows) {
      const ok = String((o && o.kedai) || '').trim().toUpperCase();
      if (!ok) continue;
      if (!ordersByKedai.has(ok)) ordersByKedai.set(ok, []);
      ordersByKedai.get(ok).push(o);
    }
  }

  return licRows.map((licRow) => {
    const cleanKode = String((licRow && licRow.kode_warung) || '').trim().toUpperCase();
    const meta = shopMeta.get(cleanKode);
    const { tzMu, todayYmd, bulanIni, queryStartIso, queryEndIso } = meta;
    const menus = menusByKedai.get(cleanKode) || [];
    const orders = ordersByKedai.get(cleanKode) || [];
    const rekapRow = settingMap.get('rekap_bulanan_' + cleanKode) || null;

    const menuHargaById = new Map();
    const menuHargaByNama = new Map();
    for (const m of menus) {
      const h = Number(m && m.harga) || 0;
      const mid = String((m && (m.id || m.$id)) || '').trim();
      const mn = String((m && m.nama) || '').trim();
      if (mid && !menuHargaById.has(mid)) menuHargaById.set(mid, h);
      if (mn && !menuHargaByNama.has(mn)) menuHargaByNama.set(mn, h);
    }

    let omzetHari = 0;
    let orderHari = 0;
    let omzetBulan = 0;
    let orderBulan = 0;
    for (const o of orders) {
      if (!o || String(o.status || '') !== 'selesai') continue;
      const ts = o.created_at || o.created;
      if (!ts || ts < queryStartIso || ts >= queryEndIso) continue;
      const tgl = formatYmdInTz(ts, tzMu.tz);
      if (tgl.slice(0, 7) !== bulanIni) continue;
      const rawTotal = Number(o.total);
      const qty = Number(o.qty) || 1;
      let unitHarga = 0;
      const mid = String(o.menu_id || '').trim();
      const mn = String(o.menu || '').trim();
      if (mid && menuHargaById.has(mid)) unitHarga = menuHargaById.get(mid);
      else if (mn && menuHargaByNama.has(mn)) unitHarga = menuHargaByNama.get(mn);
      const total = rawTotal > 0 ? rawTotal : unitHarga * qty;
      omzetBulan += total;
      orderBulan += 1;
      if (tgl === todayYmd) {
        omzetHari += total;
        orderHari += 1;
      }
    }

    let arsipBulanIni = 0;
    let arsipOrderBulanIni = 0;
    if (rekapRow && rekapRow.value) {
      try {
        const rekapParsed = JSON.parse(String(rekapRow.value));
        const curRekap = rekapParsed && typeof rekapParsed === 'object' ? rekapParsed[bulanIni] : null;
        if (curRekap && typeof curRekap === 'object') {
          arsipBulanIni = Number(curRekap.omset) || 0;
          arsipOrderBulanIni = Number(curRekap.order) || 0;
          omzetBulan += arsipBulanIni;
          orderBulan += arsipOrderBulanIni;
        }
      } catch (_) {}
    }

    const sanitized = sanitizeLicense(licRow);
    const exp = String(sanitized.sampai_tanggal || '').trim();
    const aktifSekarang = Boolean(sanitized.aktif) && (!exp || exp >= todayYmd);

    return {
      kode_warung: cleanKode,
      nama_warung: String(sanitized.nama_warung || cleanKode),
      status: String(sanitized.status || ''),
      aktif: Boolean(sanitized.aktif),
      aktif_sekarang: aktifSekarang,
      sampai_tanggal: exp,
      zona_waktu: tzMu.tz,
      tz_fallback: tzMu.tzFallback,
      tz_fallback_reason: tzMu.tzFallbackReason,
      mata_uang: tzMu.currency,
      simbol: tzMu.simbol,
      sen: tzMu.sen,
      currency_fallback: tzMu.currencyFallback,
      tanggal_lokal: todayYmd,
      bulan_lokal: bulanIni,
      omzet_hari_ini: roundUang(omzetHari),
      order_hari_ini: orderHari,
      omzet_bulan_ini: roundUang(omzetBulan),
      order_bulan_ini: orderBulan,
      arsip_bulan_ini: roundUang(arsipBulanIni),
    };
  });
}


// ---------- router ----------
async function handleWorkerFetch(request, env, ctx, corsInfo) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const reqLang = resolveRequestLang(request, null, 'ms');
    const friendlySvcErr = (techMsg, extra = {}, status = 503) => {
      try { console.error('[KasirMudah]', path, techMsg); } catch (_) {}
      return json({ ok: false, error: getFriendlyErrorMessage('service_unavailable', reqLang), ...extra }, status);
    };
    const friendlyNotFound = () => {
      try { console.warn('[KasirMudah] 404:', path); } catch (_) {}
      return json({ ok: false, error: getFriendlyErrorMessage('not_found', reqLang) }, 404);
    };

    const SENSITIVE = new Set(['/server.js', '/worker.js', '/worker.mjs', '/worker.appwrite.mjs', '/schema.sql', '/fix-d1.sql', '/migration-sync-d1.sql', '/wrangler.toml', '/package.json', '/package-lock.json', '/bun.lock', '/bun.lockb', '/metadata.json', '/.env', '/.env.example', '/RESTORE.md']);
    if (SENSITIVE.has(path) || path.endsWith('.sql') || path.startsWith('/tests/') || path.startsWith('/.github/') || path.startsWith('/private_backups/') || path.startsWith('/docs/') || path.startsWith('/scripts/') || path.startsWith('/worker/')) {
      return new Response('Not found', { status: 404 });
    }
    if (path.startsWith('/__internal/') || path.includes('/__internal/')) {
      return json({ ok: false, error: 'Forbidden' }, 403);
    }
    if (path === '/kiosk.html') {
      const escapeHtmlKiosk = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      const renderKioskBlockedHtml = (msg) =>
        '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<title>Akses Kiosk Ditolak</title></head>'
        + '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#faf8f5;color:#111;font-family:system-ui,-apple-system,Arial,sans-serif;padding:20px">'
        + '<main style="max-width:460px;width:100%;background:#fff;border:1px solid #e8e2d9;border-radius:16px;padding:24px;text-align:center">'
        + '<h1 style="margin:0 0 10px;font-size:20px">Akses Kiosk Ditolak</h1>'
        + '<p style="margin:0;color:#444;line-height:1.5">' + escapeHtmlKiosk(msg) + '</p>'
        + '</main></body></html>';
      if (!env.DB) {
        return new Response(renderKioskBlockedHtml('Database belum tersedia. Coba lagi sebentar.'), {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      const kodeParam = url.searchParams.get('kode') || url.searchParams.get('kode_warung') || '';
      const mejaParam = url.searchParams.get('meja') || '';
      if (kodeParam || mejaParam) {
        const kioskAccess = await checkKioskAccess(env, kodeParam, mejaParam);
        if (!kioskAccess.ok) {
          return new Response(renderKioskBlockedHtml(kioskAccess.error), {
            status: kioskAccess.status || 403,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      try { console.error('[KasirMudah]', path, 'Assets belum di-bind'); } catch (_) {}
      return new Response(getFriendlyErrorMessage('service_unavailable', reqLang), { status: 500 });
    }
    if (!path.startsWith('/api/')) {
      if ((method === 'GET' || method === 'HEAD') && (path === '/customer-display' || path === '/customer-display.html')) {
        if (!env.ASSETS) {
          try { console.error('[KasirMudah]', path, 'Assets belum di-bind'); } catch (_) {}
          return new Response(getFriendlyErrorMessage('service_unavailable', reqLang), { status: 500 });
        }
        const cdAssetReq = new Request(new URL('/customer-display.html', url.origin), { method, headers: request.headers });
        let cdAssetRes = await env.ASSETS.fetch(cdAssetReq);
        if (cdAssetRes.status >= 300 && cdAssetRes.status < 400) {
          const loc = cdAssetRes.headers.get('location');
          if (loc) {
            const redirectUrl = new URL(loc, url.origin);
            if (redirectUrl.origin === url.origin) {
              cdAssetRes = await env.ASSETS.fetch(new Request(redirectUrl, { method, headers: request.headers }));
            }
          }
        }
        return cdAssetRes;
      }
      if ((method === 'GET' || method === 'HEAD') && (path === '/' || path === '/index.html')) {
        const host = url.hostname.toLowerCase();
        const targetAsset = (host === 'kasirmudah.app' || host === 'www.kasirmudah.app')
          ? '/landing.html'
          : (host === 'app.kasirmudah.app' ? '/index.html' : null);
        if (targetAsset) {
          if (!env.ASSETS) {
            try { console.error('[KasirMudah]', path, 'Assets belum di-bind'); } catch (_) {}
            return new Response(getFriendlyErrorMessage('service_unavailable', reqLang), { status: 500 });
          }
          const assetReq = new Request(new URL(targetAsset, url.origin), { method, headers: request.headers });
          let assetRes = await env.ASSETS.fetch(assetReq);
          if (assetRes.status >= 300 && assetRes.status < 400) {
            const loc = assetRes.headers.get('location');
            if (loc) {
              const redirectUrl = new URL(loc, url.origin);
              if (redirectUrl.origin === url.origin) {
                assetRes = await env.ASSETS.fetch(new Request(redirectUrl, { method, headers: request.headers }));
              }
            }
          }
          return assetRes;
        }
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      try { console.error('[KasirMudah]', path, 'Assets belum di-bind'); } catch (_) {}
      return new Response(getFriendlyErrorMessage('service_unavailable', reqLang), { status: 500 });
    }

    // CORS preflight & strict origin check
    if (method === 'OPTIONS') {
      if (corsInfo.hasOrigin && !corsInfo.allowed) {
        return new Response(null, { status: 403, headers: { 'Vary': 'Origin' } });
      }
      const preHeaders = {
        'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
        'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
        'Vary': 'Origin',
      };
      if (corsInfo.hasOrigin && corsInfo.allowed) {
        preHeaders['Access-Control-Allow-Origin'] = corsInfo.origin;
      }
      return new Response(null, { status: 204, headers: preHeaders });
    }
    if (corsInfo.hasOrigin && !corsInfo.allowed) {
      return json({ ok: false, error: 'Origin tidak diizinkan.' }, 403);
    }

    let reqForErrLog = null;
    try {
      const ctLog = String(request.headers.get('content-type') || '').toLowerCase();
      const clLog = Number(request.headers.get('content-length') || 0);
      if (method !== 'GET' && method !== 'HEAD' && ctLog.includes('application/json') && (!clLog || clLog <= 16384)) {
        reqForErrLog = request.clone();
      }
    } catch (_) {}

    // LAYAR STATUS SUBSCRIBE TICKET (peran baca-saja 'layar', wajib token rahasia per toko + rate limit)
    if (path === '/api/layar-subscribe-ticket' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const bodyToken = String(body?.token || url.searchParams.get('token') || '').trim();
      const rlLayarTicket = await checkLayarRateLimit(env, bodyKode, getClientIp(request), 'ticket');
      if (!rlLayarTicket.ok) {
        return json({ ok: false, code: rlLayarTicket.code, error: rlLayarTicket.error }, 429, { 'Retry-After': String(rlLayarTicket.retryAfterSec || 60) });
      }
      const resTicket = await issueLayarSubscribeTicket(env, bodyKode, bodyToken);
      if (!resTicket.ok) {
        return json({ ok: false, code: resTicket.code || 'LAYAR_ADDON_TIDAK_AKTIF', error: resTicket.error }, resTicket.status || 403);
      }
      return json({ ok: true, ticket: resTicket.ticket, role: resTicket.role });
    }

    // KIOSK SUBSCRIBE TICKET (peran baca-saja 'kiosk', validasi checkKioskAccess, tiket 60 detik 1x pakai)
    if (path === '/api/kiosk-subscribe-ticket' && method === 'POST') {
      if (!env.ADMIN_KV) {
        return friendlySvcErr('ADMIN_KV belum di-bind di environment server.');
      }
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const bodyMeja = String(body?.meja || '').trim();
      const accessKiosk = await checkKioskAccess(env, bodyKode, bodyMeja);
      if (!accessKiosk.ok) {
        return json({ ok: false, code: accessKiosk.code || 'KIOSK_ADDON_REQUIRED', error: accessKiosk.error }, accessKiosk.status || 403);
      }
      const ticketBytes = new Uint8Array(32);
      crypto.getRandomValues(ticketBytes);
      const ticket = Array.from(ticketBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
      const ticketRec = {
        kind: KIOSK_ROLE,
        kode: accessKiosk.kode,
        peran: KIOSK_ROLE,
        meja: accessKiosk.meja,
        expiresAt: Date.now() + KIOSK_TICKET_TTL_SEC * 1000,
      };
      await env.ADMIN_KV.put(KIOSK_TICKET_PREFIX + ticket, JSON.stringify(ticketRec), {
        expirationTtl: KIOSK_TICKET_TTL_SEC,
      });
      return json({ ok: true, ticket, role: KIOSK_ROLE, kode: accessKiosk.kode, meja: accessKiosk.meja });
    }

    // LAYAR STATUS SNAPSHOT RINGKAS (wajib token rahasia per toko + rate limit + cache 4 detik)
    if (path === '/api/layar-snapshot' && method === 'GET') {
      const qKode = String(url.searchParams.get('kode') || url.searchParams.get('kode_warung') || '').trim().toUpperCase();
      const qToken = String(url.searchParams.get('token') || '').trim();
      const rlLayarSnap = await checkLayarRateLimit(env, qKode, getClientIp(request), 'snapshot');
      if (!rlLayarSnap.ok) {
        return json({ ok: false, code: rlLayarSnap.code, error: rlLayarSnap.error }, 429, { 'Retry-After': String(rlLayarSnap.retryAfterSec || 60) });
      }
      const snap = await getLayarSnapshot(env, qKode, qToken);
      if (!snap.ok) {
        return json({ ok: false, code: snap.code || 'LAYAR_ADDON_TIDAK_AKTIF', error: snap.error }, snap.status || 403);
      }
      return json({
        ok: true,
        nama_warung: snap.nama_warung,
        daftar_antrian: snap.daftar_antrian,
      }, 200, { 'Cache-Control': 'no-store' });
    }

    // AMBIL / BUAT OTOMATIS TOKEN RAHASIA LAYAR STATUS (KHUSUS BOS)
    if (path === '/api/layar-token-get' && method === 'POST') {
      if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
      let body = {}; try { body = await request.json(); } catch (_) {}
      const reqKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const auth = await verifyShopSession(request, env, reqKode, ['bos']);
      if (!auth || !auth.ok) {
        return json({ ok: false, error: (auth && auth.error) || 'Unauthorized' }, (auth && auth.status) || 401);
      }
      try {
        const tokInfo = await ensureShopLayarToken(env, auth.kode);
        if (!tokInfo.token) {
          return json({ ok: false, error: 'Tautan TV belum bisa dibuat, coba lagi.' }, 404);
        }
        const layarCheck = await checkLayarStatusAccess(env, auth.kode, { lisensi: tokInfo.lisensi, requireToken: false });
        return json({
          ok: true,
          kode: auth.kode,
          layar_token: tokInfo.token,
          newly_created: Boolean(tokInfo.newlyCreated),
          layar_status_aktif: Boolean(layarCheck && layarCheck.ok),
        }, 200, { 'Cache-Control': 'no-store' });
      } catch (err) {
        console.error('[layar-token-get] error:', (err && err.message) || err);
        return json({ ok: false, error: 'Tautan TV belum bisa dibuat, coba lagi.' }, 500, { 'Cache-Control': 'no-store' });
      }
    }

    // KIOSK KODE PENDEK (KOMBINASI KODE RESTORAN + KODE KIOSK 4 ANGKA) -> RESOLVE KE (kode_warung, Kiosk1..Kiosk10)
    if (path === '/api/kiosk/resolve-code' && method === 'POST') {
      if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
      const ip = getClientIp(request);
      const rlKey = 'kiosk_code_rl_' + String(ip || 'unknown').slice(0, 80);
      if (env.ADMIN_KV) {
        const rl = await checkLoginRateLimit(env, rlKey);
        if (rl.blocked) {
          return json({ ok: false, error: 'Terlalu banyak percobaan. Coba lagi sebentar.' }, 429);
        }
      }
      let body = {}; try { body = await request.json(); } catch (_) {}
      const cleanKode = String(body?.kode_warung || body?.kode_restoran || body?.kode || '').trim().toUpperCase();
      const rawCode = String(body?.code || body?.kode_pendek || body?.pin || '').trim();
      const failRl = async () => {
        if (env.ADMIN_KV) {
          const prev = await env.ADMIN_KV.get(rlKey, 'json').catch(() => null);
          await recordLoginFailure(env, rlKey, prev, PIN_LOGIN_MAX_ATTEMPTS);
        }
      };
      if (!cleanKode) {
        await failRl();
        return json({ ok: false, error: 'Kode Restoran Salah', field: 'kode_warung' }, 400);
      }
      const lic = await d1First(env, 'licenses', 'SELECT * FROM licenses WHERE kode_warung = ? AND aktif = 1 LIMIT 1', [cleanKode]);
      if (!lic) {
        await failRl();
        return json({ ok: false, error: 'Kode Restoran Salah', field: 'kode_warung' }, 404);
      }
      if (!/^\d{4}$/.test(rawCode)) {
        await failRl();
        return json({ ok: false, error: 'Kode Kiosk Salah', field: 'code' }, 400);
      }
      let hit = null;
      for (let slot = 1; slot <= MAX_KIOSK_QUOTA; slot++) {
        const mejaName = 'Kiosk' + slot;
        if (deriveKioskShortCode(cleanKode, mejaName) !== rawCode) continue;
        const access = await checkKioskAccess(env, cleanKode, mejaName, { lisensi: lic });
        if (access.ok) {
          hit = { kode: access.kode, meja: access.meja };
        }
        break;
      }
      if (!hit) {
        await failRl();
        return json({ ok: false, error: 'Kode Kiosk Salah', field: 'code' }, 404);
      }
      if (env.ADMIN_KV) {
        try { await env.ADMIN_KV.delete(rlKey); } catch (_) {}
      }
      return json({
        ok: true,
        kode: hit.kode,
        meja: hit.meja,
        url: '/kiosk.html?kode=' + encodeURIComponent(hit.kode) + '&meja=' + encodeURIComponent(hit.meja),
      });
    }

    // CUSTOMER DISPLAY / LAYAR PELANGGAN (pairing 1x QR / kode 6 digit, baca-saja, hanya kerja saat bayar)
    if (path === '/api/customer-display-pair-start' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const auth = await verifyShopSession(request, env, bodyKode, ['bos', 'kasir']);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      const resPair = await startCustomerDisplayPair(env, auth.kode, body?.channel || '1');
      if (!resPair.ok) {
        return json({ ok: false, code: resPair.code || 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF', error: resPair.error }, resPair.status || 403);
      }
      return json({
        ok: true,
        kode: resPair.kode,
        channel: resPair.channel,
        pair_code: resPair.pair_code,
        pair_token: resPair.pair_token,
        pair_path: resPair.pair_path,
        expires_in: resPair.expires_in,
      });
    }

    if (path === '/api/customer-display-pair-redeem' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const resRedeem = await redeemCustomerDisplayPair(
        env,
        { pair_code: body?.pair_code || body?.code || '', pair_token: body?.pair_token || body?.token || '' },
        getClientIp(request)
      );
      if (!resRedeem.ok) {
        return json({ ok: false, code: resRedeem.code || 'CD_PAIR_INVALID', error: resRedeem.error }, resRedeem.status || 401);
      }
      return json({
        ok: true,
        device_token: resRedeem.device_token,
        ws_ticket: resRedeem.ws_ticket,
        role: resRedeem.role,
        kode: resRedeem.kode,
        channel: resRedeem.channel,
        nama_warung: resRedeem.nama_warung,
        mata_uang: resRedeem.mata_uang,
        simbol: resRedeem.simbol,
        sen: resRedeem.sen,
      });
    }

    if (path === '/api/customer-display-ticket' && method === 'POST') {
      const authHeader = String(request.headers.get('authorization') || '');
      const deviceToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const resTicket = await issueCustomerDisplayWsTicketFromDevice(env, deviceToken);
      if (!resTicket.ok) {
        return json({ ok: false, code: resTicket.code || 'CD_DEVICE_INVALID', error: resTicket.error }, resTicket.status || 401);
      }
      return json({
        ok: true,
        ws_ticket: resTicket.ws_ticket,
        role: resTicket.role,
        kode: resTicket.kode,
        channel: resTicket.channel,
      });
    }

    if (path === '/api/customer-display-snapshot' && method === 'GET') {
      const authHeader = String(request.headers.get('authorization') || '');
      const deviceToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const snap = await getCustomerDisplaySnapshot(env, deviceToken);
      if (!snap.ok) {
        return json({ ok: false, code: snap.code || 'CD_DEVICE_INVALID', error: snap.error }, snap.status || 401);
      }
      return json({ ok: true, state: snap.state });
    }

    if (path === '/api/customer-display-push' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const auth = await verifyShopSession(request, env, bodyKode, ['bos', 'kasir']);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      const resPush = await pushCustomerDisplayState(env, ctx, auth.kode, body);
      if (!resPush.ok) {
        return json({ ok: false, code: resPush.code || 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF', error: resPush.error }, resPush.status || 403);
      }
      return json({ ok: true, state: resPush.state });
    }

    if (path === '/api/customer-display-unpair' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const auth = await verifyShopSession(request, env, bodyKode, ['bos', 'kasir']);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      const resUnpair = await unpairCustomerDisplay(env, ctx, auth.kode, body?.channel || '1');
      if (!resUnpair.ok) return json({ ok: false, error: resUnpair.error }, resUnpair.status || 400);
      return json({ ok: true, kode: resUnpair.kode, channel: resUnpair.channel, unpaired: true });
    }

    // SUBSCRIBE TICKET (one-time short-lived WebSocket ticket)
    if (path === '/api/subscribe-ticket' && method === 'POST') {
      let body = {}; try { body = await request.json(); } catch (_) {}
      const bodyKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
      const auth = await verifyShopSession(request, env, bodyKode, ALL_SHOP_ROLES);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      const ticketBytes = new Uint8Array(32);
      crypto.getRandomValues(ticketBytes);
      const ticket = Array.from(ticketBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
      const ticketTtlSec = 60;
      const nowMs = Date.now();
      const ticketRec = {
        kode: auth.kode,
        peran: auth.role,
        nama: String((auth.session && auth.session.nama) || ''),
        sessionKey: 'shop_sess:' + auth.token,
        expiresAt: nowMs + ticketTtlSec * 1000,
      };
      await env.ADMIN_KV.put('sub_ticket:' + ticket, JSON.stringify(ticketRec), {
        expirationTtl: ticketTtlSec,
      });
      return json({ ok: true, ticket });
    }

    // REALTIME SUBSCRIBE (WebSocket Hibernation via KedaiRoom DO)
    if (path === '/api/subscribe' && method === 'GET') {
      if (!env.ADMIN_KV) {
        return friendlySvcErr('ADMIN_KV belum di-bind di environment server.');
      }
      if (url.searchParams.has('token')) {
        return json({ ok: false, error: 'Unauthorized: parameter token ditolak, gunakan ticket.' }, 401);
      }
      const cleanKode = String(url.searchParams.get('kode') || url.searchParams.get('kode_warung') || '').trim().toUpperCase();
      const requestedRole = String(url.searchParams.get('role') || '').trim().toLowerCase();
      const ticket = String(url.searchParams.get('ticket') || '').trim();
      if (!ticket) {
        return json({ ok: false, error: 'Unauthorized: ticket subscribe diperlukan.' }, 401);
      }
      const layarTicketKey = LAYAR_TICKET_PREFIX + ticket;
      const cdTicketKey = CD_WS_TICKET_PREFIX + ticket;
      const kioskTicketKey = KIOSK_TICKET_PREFIX + ticket;
      const staffTicketKey = 'sub_ticket:' + ticket;
      const wantLayar = requestedRole === LAYAR_ROLE;
      const wantCd = requestedRole === CD_ROLE;
      const wantKiosk = requestedRole === KIOSK_ROLE;
      const wantStaff = Boolean(requestedRole && !wantLayar && !wantCd && !wantKiosk);

      let layarTicketRec = null;
      let cdTicketRec = null;
      let kioskTicketRec = null;
      let ticketRec = null;
      if (wantLayar) {
        layarTicketRec = await env.ADMIN_KV.get(layarTicketKey, 'json');
      } else if (wantCd) {
        cdTicketRec = await env.ADMIN_KV.get(cdTicketKey, 'json');
      } else if (wantKiosk) {
        kioskTicketRec = await env.ADMIN_KV.get(kioskTicketKey, 'json');
      } else if (wantStaff) {
        ticketRec = await env.ADMIN_KV.get(staffTicketKey, 'json');
      } else {
        ticketRec = await env.ADMIN_KV.get(staffTicketKey, 'json');
        if (!ticketRec) layarTicketRec = await env.ADMIN_KV.get(layarTicketKey, 'json');
        if (!ticketRec && !layarTicketRec) cdTicketRec = await env.ADMIN_KV.get(cdTicketKey, 'json');
        if (!ticketRec && !layarTicketRec && !cdTicketRec) kioskTicketRec = await env.ADMIN_KV.get(kioskTicketKey, 'json');
      }

      if (kioskTicketRec) {
        if (wantStaff || wantLayar || wantCd || kioskTicketRec.kind !== KIOSK_ROLE || String(kioskTicketRec.peran || '').trim().toLowerCase() !== KIOSK_ROLE) {
          return json({ ok: false, error: 'Akses ditolak: tiket kiosk tidak boleh dipakai untuk peran lain.' }, 403);
        }
        if (!kioskTicketRec.expiresAt || kioskTicketRec.expiresAt <= Date.now()) {
          await env.ADMIN_KV.delete(kioskTicketKey);
          return json({ ok: false, error: 'Ticket kiosk tidak valid atau kedaluwarsa.' }, 401);
        }
        const ticketKodeKiosk = String(kioskTicketRec.kode || '').trim().toUpperCase();
        if (!ticketKodeKiosk || (cleanKode && ticketKodeKiosk !== cleanKode)) {
          return json({ ok: false, error: 'Akses ditolak: kode warung tidak sesuai tiket kiosk.' }, 403);
        }
        await env.ADMIN_KV.delete(kioskTicketKey);
        const accessKiosk = await checkKioskAccess(env, ticketKodeKiosk, String(kioskTicketRec.meja || '').trim());
        if (!accessKiosk.ok) {
          return json({ ok: false, code: accessKiosk.code, error: accessKiosk.error }, accessKiosk.status || 403);
        }
        if (String(request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
          return json({ ok: false, error: 'Upgrade: websocket required' }, 426);
        }
        if (!env.KEDAI_ROOM) {
          return friendlySvcErr('KEDAI_ROOM belum di-bind di environment server.');
        }
        const roomIdKiosk = env.KEDAI_ROOM.idFromName(accessKiosk.kode);
        const stubKiosk = env.KEDAI_ROOM.get(roomIdKiosk);
        const doHeadersKiosk = new Headers(request.headers);
        doHeadersKiosk.set('x-kedai-internal', '1');
        doHeadersKiosk.set('x-shop-kode', accessKiosk.kode);
        doHeadersKiosk.set('x-shop-role', KIOSK_ROLE);
        doHeadersKiosk.set('x-shop-nama', accessKiosk.meja);
        return stubKiosk.fetch('https://kedai-room.internal/__internal/subscribe', {
          method: 'GET',
          headers: doHeadersKiosk,
        });
      }

      if (cdTicketRec) {
        if (wantStaff || wantLayar || wantKiosk || cdTicketRec.kind !== CD_ROLE || String(cdTicketRec.peran || '').trim().toLowerCase() !== CD_ROLE) {
          return json({ ok: false, error: 'Akses ditolak: tiket layar pelanggan tidak boleh dipakai untuk peran lain.' }, 403);
        }
        if (!cdTicketRec.expiresAt || cdTicketRec.expiresAt <= Date.now()) {
          await env.ADMIN_KV.delete(cdTicketKey);
          return json({ ok: false, error: 'Ticket layar pelanggan tidak valid atau kedaluwarsa.' }, 401);
        }
        const ticketKodeCd = String(cdTicketRec.kode || '').trim().toUpperCase();
        if (!ticketKodeCd || (cleanKode && ticketKodeCd !== cleanKode)) {
          return json({ ok: false, error: 'Akses ditolak: kode warung tidak sesuai tiket layar pelanggan.' }, 403);
        }
        await env.ADMIN_KV.delete(cdTicketKey);
        const verifiedCd = await verifyCdDeviceToken(env, cdTicketRec.deviceToken);
        if (!verifiedCd.ok || verifiedCd.kode !== ticketKodeCd) {
          return json({ ok: false, code: verifiedCd.code || 'CD_DEVICE_INVALID', error: verifiedCd.error || 'Perangkat tidak sah.' }, verifiedCd.status || 401);
        }
        if (String(request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
          return json({ ok: false, error: 'Upgrade: websocket required' }, 426);
        }
        if (!env.KEDAI_ROOM) {
          return friendlySvcErr('KEDAI_ROOM belum di-bind di environment server.');
        }
        const roomIdCd = env.KEDAI_ROOM.idFromName(verifiedCd.kode);
        const stubCd = env.KEDAI_ROOM.get(roomIdCd);
        const doHeadersCd = new Headers(request.headers);
        doHeadersCd.set('x-kedai-internal', '1');
        doHeadersCd.set('x-shop-kode', verifiedCd.kode);
        doHeadersCd.set('x-shop-role', CD_ROLE);
        doHeadersCd.set('x-shop-nama', verifiedCd.channel);
        return stubCd.fetch('https://kedai-room.internal/__internal/subscribe', {
          method: 'GET',
          headers: doHeadersCd,
        });
      }

      if (layarTicketRec) {
        if (wantStaff || wantCd || wantKiosk || layarTicketRec.kind !== LAYAR_ROLE || String(layarTicketRec.peran || '').trim().toLowerCase() !== LAYAR_ROLE) {
          return json({ ok: false, error: 'Akses ditolak: tiket layar tidak boleh dipakai untuk peran staf.' }, 403);
        }
        if (!layarTicketRec.expiresAt || layarTicketRec.expiresAt <= Date.now()) {
          await env.ADMIN_KV.delete(layarTicketKey);
          return json({ ok: false, error: 'Ticket layar tidak valid atau kedaluwarsa.' }, 401);
        }
        const ticketKodeLayar = String(layarTicketRec.kode || '').trim().toUpperCase();
        if (!ticketKodeLayar || (cleanKode && ticketKodeLayar !== cleanKode)) {
          return json({ ok: false, error: 'Akses ditolak: kode warung tidak sesuai tiket layar.' }, 403);
        }
        await env.ADMIN_KV.delete(layarTicketKey);
        const accessLayar = await checkLayarStatusAccess(env, ticketKodeLayar, {
          token: String(layarTicketRec.layarToken || '').trim(),
          requireToken: true,
        });
        if (!accessLayar.ok) {
          return json({ ok: false, code: accessLayar.code, error: accessLayar.error }, accessLayar.status);
        }
        if (String(request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
          return json({ ok: false, error: 'Upgrade: websocket required' }, 426);
        }
        if (!env.KEDAI_ROOM) {
          return friendlySvcErr('KEDAI_ROOM belum di-bind di environment server.');
        }
        const roomIdLayar = env.KEDAI_ROOM.idFromName(accessLayar.kode);
        const stubLayar = env.KEDAI_ROOM.get(roomIdLayar);
        const doHeadersLayar = new Headers(request.headers);
        doHeadersLayar.set('x-kedai-internal', '1');
        doHeadersLayar.set('x-shop-kode', accessLayar.kode);
        doHeadersLayar.set('x-shop-role', LAYAR_ROLE);
        doHeadersLayar.set('x-shop-nama', 'Layar Status');
        return stubLayar.fetch('https://kedai-room.internal/__internal/subscribe', {
          method: 'GET',
          headers: doHeadersLayar,
        });
      }

      if (!ticketRec || !ticketRec.expiresAt || ticketRec.expiresAt <= Date.now()) {
        if (ticketRec) await env.ADMIN_KV.delete(staffTicketKey);
        if (wantKiosk) {
          return json({ ok: false, error: 'Akses ditolak: tiket tidak sah untuk kiosk.' }, 403);
        }
        if (wantCd) {
          return json({ ok: false, error: 'Akses ditolak: tiket tidak sah untuk layar pelanggan.' }, 403);
        }
        if (wantLayar) {
          return json({ ok: false, error: 'Akses ditolak: tiket staf tidak boleh dipakai untuk peran layar.' }, 403);
        }
        if (wantStaff && await env.ADMIN_KV.get(layarTicketKey, 'json')) {
          return json({ ok: false, error: 'Akses ditolak: tiket layar tidak boleh dipakai untuk peran staf.' }, 403);
        }
        if (wantStaff && await env.ADMIN_KV.get(cdTicketKey, 'json')) {
          return json({ ok: false, error: 'Akses ditolak: tiket layar pelanggan tidak boleh dipakai untuk peran staf.' }, 403);
        }
        if (wantStaff && await env.ADMIN_KV.get(kioskTicketKey, 'json')) {
          return json({ ok: false, error: 'Akses ditolak: tiket kiosk tidak boleh dipakai untuk peran staf.' }, 403);
        }
        return json({ ok: false, error: 'Ticket subscribe tidak valid atau kedaluwarsa.' }, 401);
      }
      if (wantLayar || wantCd || wantKiosk) {
        return json({ ok: false, error: 'Akses ditolak: tiket staf tidak boleh dipakai untuk peran layar.' }, 403);
      }
      const ticketKode = String(ticketRec.kode || '').trim().toUpperCase();
      if (!ticketKode || (cleanKode && ticketKode !== cleanKode)) {
        return json({ ok: false, error: 'Akses ditolak: kode warung tidak sesuai ticket.' }, 403);
      }
      await env.ADMIN_KV.delete(staffTicketKey);
      const sessionKey = String(ticketRec.sessionKey || '').trim();
      const sess = sessionKey ? await env.ADMIN_KV.get(sessionKey, 'json') : null;
      if (!sess || !sess.expiresAt || sess.expiresAt <= Date.now()) {
        if (sess && sessionKey) await env.ADMIN_KV.delete(sessionKey);
        return json({ ok: false, error: 'Sesi login tidak valid atau sudah keluar. Silakan masuk ulang.' }, 401);
      }
      const sessKode = String(sess.kode_warung || '').trim().toUpperCase();
      const role = String(sess.peran || ticketRec.peran || '').trim().toLowerCase();
      if (!sessKode || sessKode !== ticketKode || !ALL_SHOP_ROLES.includes(role)) {
        return json({ ok: false, error: 'Akses ditolak: sesi warung tidak sesuai.' }, 403);
      }
      if (String(request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
        return json({ ok: false, error: 'Upgrade: websocket required' }, 426);
      }
      if (!env.KEDAI_ROOM) {
        return friendlySvcErr('KEDAI_ROOM belum di-bind di environment server.');
      }
      const roomId = env.KEDAI_ROOM.idFromName(sessKode);
      const stub = env.KEDAI_ROOM.get(roomId);
      const doHeaders = new Headers(request.headers);
      doHeaders.set('x-kedai-internal', '1');
      doHeaders.set('x-shop-kode', sessKode);
      doHeaders.set('x-shop-role', role);
      doHeaders.set('x-shop-nama', String(sess.nama || ticketRec.nama || ''));
      return stub.fetch(new Request('https://kedai-room.internal/__internal/subscribe', {
        method: 'GET',
        headers: doHeaders,
      }));
    }

    const needAdmin = (path.startsWith('/api/admin/') && path !== '/api/admin/session' && path !== '/api/admin/login');
    if (needAdmin) {
      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
      if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
    }

    try {
      // HEALTH
      if (path === '/api/health' && method === 'GET') {
        let adminSessionCount = 0;
        try {
          if (env.ADMIN_KV) adminSessionCount = (await env.ADMIN_KV.list({ prefix: 'sess:' })).keys.length;
        } catch (_) { adminSessionCount = 0; }
        let durableBackup = null;
        try {
          const st = await getDurableBackupStatus(env);
          durableBackup = st?.lastBackup || null;
        } catch (_) { durableBackup = null; }
        const bk = durableBackup || { ok: false, status: 'never', lastBackupAt: null, dailyKey: null, sizeBytes: 0, counts: {}, totalRows: 0, retention: RETENTION_POLICY };
        return json({
          ok: true, service: 'warungku', version: 'cloudflare-worker-d1',
          features: {
            adminAuth: Boolean(env.ADMIN_PASSWORD),
            d1Database: Boolean(env.DB),
            resendOtp: Boolean(isResendConfigured(env) && env.DB),
            paymentWebhook: Boolean(env.PAYMENT_WEBHOOK_SECRET && env.DB),
            scheduledBackup: Boolean(env.DB),
          },
          backup: {
            ok: Boolean(bk.ok),
            status: bk.status || 'never',
            lastBackupAt: bk.lastBackupAt || null,
            dailyKey: bk.dailyKey || null,
            sizeBytes: Number(bk.sizeBytes) || 0,
            counts: bk.counts || {},
            totalRows: Number(bk.totalRows) || 0,
            retention: bk.retention || RETENTION_POLICY,
          },
          queue: { adminSessions: adminSessionCount, offlineQueueScope: 'client-localStorage' },
          timestamp: new Date().toISOString(),
        });
      }

      // OTP SEND / VERIFY (D1 otp_codes + Resend)
      if (path === '/api/otp/send' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const otpPeranSend = String(body?.peranTujuan || body?.peran || 'bos').trim().toLowerCase();
        if (otpPeranSend !== 'bos') {
          return json({ ok: false, error: 'OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.' }, 403);
        }
        const email = String(body?.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return json({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        const targetKodeOtp = String(body?.kode_warung || body?.kodePilih || body?.kode || '').trim().toUpperCase();
        if (targetKodeOtp) {
          const targetLic = await findLicenseByKode(env, targetKodeOtp);
          if (!targetLic) {
            return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + targetKodeOtp }, 404);
          }
          const targetOwner = String(targetLic.email_pembeli || '').trim().toLowerCase();
          if (!targetOwner || targetOwner !== email) {
            return json({ ok: false, error: 'Email ini tidak terdaftar sebagai pemilik kedai tersebut.' }, 403);
          }
        }
        if (!isResendConfigured(env)) return friendlySvcErr('RESEND_API_KEY belum diset di environment server.');
        const code = generateSixDigitOtp();
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const expiresAtIso = new Date(nowMs + OTP_TTL_MS).toISOString();
        const rid = makeRowIdSafe();

        await d1Run(env, 'DELETE FROM otp_codes WHERE LOWER(email) = ?', [email]);
        await d1Run(
          env,
          'INSERT INTO otp_codes (id, email, code, attempts, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [rid, email, code, 0, expiresAtIso, nowIso, nowIso]
        );

        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + String(env.RESEND_API_KEY).trim(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: getOtpFromEmail(env),
            to: [email],
            subject: 'Kode OTP KasirMudah: ' + code,
            html: '<p>Kode OTP KasirMudah Anda: <strong style="font-size:20px;letter-spacing:3px">' + code + '</strong></p><p>Kode berlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.</p><p style="color:#64748b;font-size:12px">KasirMudah - kasirmudah.app</p>',
            text: 'Kode OTP KasirMudah Anda: ' + code + ' (berlaku 5 menit). Jangan bagikan kode ini kepada siapa pun.\n\nKasirMudah - kasirmudah.app',
          }),
        });
        if (!resendRes.ok) {
          await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [rid]);
          const errBody = await resendRes.json().catch(() => ({}));
          return json({ ok: false, error: errBody?.message || 'Gagal mengirim email OTP via Resend.' }, 502);
        }
        return json({ ok: true, email, expiresInSec: Math.floor(OTP_TTL_MS / 1000) });
      }

      if (path === '/api/otp/verify' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        if (!env.ADMIN_KV) return friendlySvcErr('ADMIN_KV belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const otpPeranVerify = String(body?.peranTujuan || body?.peran || 'bos').trim().toLowerCase();
        if (otpPeranVerify !== 'bos') {
          return json({ ok: false, error: 'OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.' }, 403);
        }
        const email = String(body?.email || '').trim().toLowerCase();
        const otp = String(body?.otp || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return json({ ok: false, error: 'Format email tidak valid.' }, 400);
        }
        if (!/^\d{6}$/.test(otp)) {
          return json({ ok: false, error: 'Kode OTP wajib 6 angka.' }, 400);
        }

        const row = await d1First(env, 'otp_codes', 'SELECT * FROM otp_codes WHERE LOWER(email) = ? LIMIT 1', [email]);
        if (!row) {
          return json({ ok: false, error: 'Kode OTP tidak ditemukan. Silakan kirim OTP baru.' }, 401);
        }
        const nowMs = Date.now();
        const expiresMs = Date.parse(String(row.expires_at || ''));
        if (!Number.isFinite(expiresMs) || nowMs > expiresMs) {
          await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
          return json({ ok: false, expired: true, error: 'Kode OTP kedaluwarsa (lebih dari 5 menit). Silakan kirim ulang.' }, 401);
        }
        const curAttempts = Number(row.attempts) || 0;
        if (curAttempts >= OTP_MAX_ATTEMPTS) {
          await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
          return json({ ok: false, maxAttempts: true, error: 'Batas percobaan OTP (5 kali) tercapai. Silakan kirim OTP baru.' }, 429);
        }
        if (!(await safeEqual(otp, String(row.code || '').trim()))) {
          const nextAttempts = curAttempts + 1;
          if (nextAttempts >= OTP_MAX_ATTEMPTS) {
            await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
            return json({ ok: false, maxAttempts: true, attempts: nextAttempts, error: 'Kode OTP salah (5/5). Silakan kirim OTP baru.' }, 429);
          }
          await d1Run(env, 'UPDATE otp_codes SET attempts = ?, updated_at = ? WHERE id = ?', [nextAttempts, new Date(nowMs).toISOString(), row.id]);
          return json({ ok: false, attempts: nextAttempts, remainingAttempts: OTP_MAX_ATTEMPTS - nextAttempts, error: 'Kode OTP salah! Sisa percobaan: ' + (OTP_MAX_ATTEMPTS - nextAttempts) }, 401);
        }

        await d1Run(env, 'DELETE FROM otp_codes WHERE id = ?', [row.id]);
        const tokBytes = new Uint8Array(32);
        crypto.getRandomValues(tokBytes);
        const otpToken = Array.from(tokBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.ADMIN_KV.put(
          'otp_verified:' + otpToken,
          JSON.stringify({ email, verifiedAt: nowMs, expiresAt: nowMs + OTP_SESSION_TTL_MS }),
          { expirationTtl: Math.floor(OTP_SESSION_TTL_MS / 1000) }
        );
        return json({ ok: true, email, otpToken });
      }

      // ADMIN LOGIN / SESSION / LIST
      if ((path === '/api/admin/session' || path === '/api/admin/login') && method === 'POST') {
        return await handleAdminLogin(request, env);
      }
      if (path === '/api/admin/session' && method === 'GET') {
        const auth = await verifyAdminRequest(request, env);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        return json({ ok: true });
      }
      if (path === '/api/admin/logout' && method === 'POST') {
        const authHeader = request.headers.get('authorization') || '';
        const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
        const headerToken = (request.headers.get('x-admin-token') || '').trim();
        const cookies = parseCookies(request.headers.get('cookie'));
        const tok = bearer || headerToken || cookies.km_admin_session;
        if (tok && env.ADMIN_KV) await env.ADMIN_KV.delete('sess:' + tok);
        return json({ ok: true }, 200, { 'Set-Cookie': 'km_admin_session=; Path=/; HttpOnly; Max-Age=0; SameSite=None; Partitioned' });
      }
      if (path === '/api/admin/requests/list' && method === 'GET') {
        const type = String(url.searchParams.get('type') || 'perpanjang').trim().toLowerCase();
        const statusParam = String(url.searchParams.get('status') || '').trim();
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const table = type === 'addon' ? 'addon_requests' : 'perpanjang_requests';
        const allRows = await d1All(env, table, 'SELECT * FROM ' + table + ' ORDER BY created_at DESC LIMIT 100');
        const prefix = 'pay_meta_' + type + '_';
        const reqIds = allRows
          .map((r) => String(r.id || r.$id || '').trim())
          .filter(Boolean);
        const reqMetaKeys = reqIds.map((id) => prefix + id);
        const loadReqMetaRows = async () => {
          const out = [];
          for (let i = 0; i < reqMetaKeys.length; i += 80) {
            const chunk = reqMetaKeys.slice(i, i + 80);
            const ph = chunk.map(() => '?').join(', ');
            const part = await d1All(
              env,
              'settings',
              'SELECT "key", ' +
              'CASE WHEN json_valid(value) THEN json_remove(value, \'$.bukti_bayar\', \'$.bukti_riwayat\') ELSE value END AS value, ' +
              'CASE WHEN json_valid(value) AND CAST(json_extract(value, \'$.bukti_bayar\') AS TEXT) LIKE \'data:image/%\' THEN 1 ELSE 0 END AS has_legacy_b64, ' +
              'CASE WHEN json_valid(value) AND json_type(value, \'$.bukti_riwayat\') = \'array\' THEN json_array_length(value, \'$.bukti_riwayat\') ELSE 0 END AS bukti_riwayat_count ' +
              'FROM settings WHERE "key" IN (' + ph + ')',
              chunk
            );
            out.push(...part);
          }
          return out;
        };
        const loadProofIndexRows = async () => {
          const out = [];
          for (let i = 0; i < reqIds.length; i += 80) {
            const chunk = reqIds.slice(i, i + 80);
            const ph = chunk.map(() => '?').join(', ');
            const part = await d1All(
              env,
              'payment_proof_index',
              'SELECT id, pesanan_id, jenis, kode_warung, nomor_pesanan, bukti_hash, nomor_rujukan_normalisasi, nominal, tanggal_resi, r2_key, proof_url, mime, size, status, created_at, updated_at ' +
              'FROM payment_proof_index WHERE jenis = ? AND pesanan_id IN (' + ph + ')',
              [type, ...chunk]
            ).catch(() => []);
            out.push(...part);
          }
          return out;
        };
        const [metaRows, proofIndexRows, licenseRows, pengaturanRows, tzRows] = await Promise.all([
          loadReqMetaRows(),
          loadProofIndexRows(),
          d1All(env, 'licenses', 'SELECT * FROM licenses'),
          d1All(env, 'pengaturan', 'SELECT * FROM pengaturan'),
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['tz_%']),
        ]);
        const metaById = {};
        const legacyB64ById = {};
        const riwayatCountById = {};
        for (const mr of metaRows) {
          const k = String(mr.key || '');
          if (!k.startsWith(prefix)) continue;
          const mid = k.slice(prefix.length);
          legacyB64ById[mid] = Number(mr.has_legacy_b64) === 1;
          riwayatCountById[mid] = Number(mr.bukti_riwayat_count) || 0;
          try { metaById[mid] = JSON.parse(String(mr.value || '{}')); } catch (_) {}
        }
        const proofIndexById = {};
        for (const pi of proofIndexRows) {
          const pid = String(pi.pesanan_id || '').trim();
          if (!pid) continue;
          proofIndexById[pid] = {
            id: pi.id || '',
            pesanan_id: pid,
            jenis: pi.jenis || type,
            kode_warung: String(pi.kode_warung || '').trim().toUpperCase(),
            nomor_pesanan: pi.nomor_pesanan || '',
            bukti_hash: pi.bukti_hash || '',
            nomor_rujukan_normalisasi: pi.nomor_rujukan_normalisasi || '',
            nominal: (pi.nominal !== null && pi.nominal !== undefined) ? Number(pi.nominal) : null,
            tanggal_resi: pi.tanggal_resi || '',
            r2_key: pi.r2_key || '',
            proof_url: pi.proof_url || '',
            mime: pi.mime || '',
            size: Number(pi.size) || 0,
            status: pi.status || '',
            created_at: pi.created_at || '',
            updated_at: pi.updated_at || '',
          };
        }
        const noWaByKode = {};
        const pgNamaByKode = {};
        for (const pg of pengaturanRows) {
          const k = String(pg.kedai || '').trim().toUpperCase();
          if (!k) continue;
          noWaByKode[k] = String(pg.no_wa || '');
          pgNamaByKode[k] = String(pg.nama_warung || '');
        }
        const tzByKode = {};
        for (const tr of tzRows) {
          const k = String(tr.key || '');
          if (!k.startsWith('tz_')) continue;
          try {
            const parsed = JSON.parse(String(tr.value || '{}'));
            if (parsed && parsed.tz) tzByKode[k.slice(3).trim().toUpperCase()] = normalizeTimezone(parsed.tz);
          } catch (_) {}
        }
        const namaByKode = {};
        const negaraByKode = {};
        const expiringKodes = new Set();
        for (const l of licenseRows) {
          const k = String(l.kode_warung || '').trim().toUpperCase();
          if (!k) continue;
          namaByKode[k] = String(l.nama_warung || pgNamaByKode[k] || '');
          negaraByKode[k] = l.negara ? normalizeNegaraKode(l.negara) : '';
          const todayShop = formatYmdInTz(new Date(), tzByKode[k] || DEFAULT_SHOP_TIMEZONE);
          const diff = computeDaysDiffYmd(l.sampai_tanggal, todayShop);
          if (Boolean(l.aktif) && diff !== null && diff >= 0 && diff <= 7) expiringKodes.add(k);
        }
        let enriched = allRows.map((r) => {
          const id = r.id || r.$id;
          const kode = String(r.kode_warung || '').trim().toUpperCase();
          const ppi = proofIndexById[id] || null;
          const row = enrichPaymentRow(r, type, metaById[id], namaByKode[kode] || '', negaraByKode[kode] || '');
          row.no_wa = noWaByKode[kode] || '';
          row.has_legacy_b64 = Boolean(legacyB64ById[id]);
          row.bukti_riwayat_count = riwayatCountById[id] || 0;
          row.payment_proof_index = ppi;
          if (!row.nomor_pesanan && ppi && ppi.nomor_pesanan) row.nomor_pesanan = ppi.nomor_pesanan;
          if (!row.bukti_hash && ppi && ppi.bukti_hash) row.bukti_hash = ppi.bukti_hash;
          if (!row.bukti_bayar_hash && ppi && ppi.bukti_hash) row.bukti_bayar_hash = ppi.bukti_hash;
          if (!row.bukti_bayar_key && ppi && ppi.r2_key) row.bukti_bayar_key = ppi.r2_key;
          if (!row.bukti_bayar_url && ppi && ppi.proof_url) row.bukti_bayar_url = ppi.proof_url;
          if (!row.bukti_bayar_url && row.bukti_bayar_key) row.bukti_bayar_url = buildProofPhotoApiUrl(row.bukti_bayar_key);
          if (!row.bukti_bayar_mime && ppi && ppi.mime) row.bukti_bayar_mime = ppi.mime;
          if (!row.bukti_bayar_size && ppi && ppi.size) row.bukti_bayar_size = ppi.size;
          if (!row.tanggal_bayar && ppi && ppi.tanggal_resi) row.tanggal_bayar = ppi.tanggal_resi;
          row.has_bukti = Boolean(row.has_bukti || row.bukti_bayar_url || row.bukti_bayar_key || row.has_legacy_b64);
          return row;
        });
        // Fallback ringan ke R2 bila settings.value & payment_proof_index belum menyimpan r2_key
        if (env && env.RESI_BUCKET && typeof env.RESI_BUCKET.list === 'function') {
          const needR2Lookup = enriched.filter((r) => (
            !r.bukti_bayar_key
            && !r.bukti_bayar_url
            && r.foto_status !== 'hapus'
            && r.kode_warung
            && r.nomor_pesanan
            && (r.status === PAYMENT_STATUS.WAITING_VERIFICATION || r.status === PAYMENT_STATUS.ACTIVE)
          ));
          if (needR2Lookup.length) {
            await Promise.all(needR2Lookup.slice(0, 20).map(async (r) => {
              const found = await findLatestResiObjectInR2(env, r.kode_warung, r.nomor_pesanan);
              if (found && found.key) {
                r.bukti_bayar_key = found.key;
                r.bukti_bayar_url = found.url;
                if (!r.bukti_bayar_mime && found.mime) r.bukti_bayar_mime = found.mime;
                if (!r.bukti_bayar_size && found.size) r.bukti_bayar_size = found.size;
                r.has_bukti = true;
              }
            }));
          }
        }
        if (q) {
          enriched = enriched.filter((r) => {
            const hay = [r.nama_warung, r.kode_warung, r.nomor_pesanan, r.no_wa, r.email_pembeli].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        if (statusParam && statusParam.toLowerCase() !== 'all' && statusParam.toLowerCase() !== 'semua') {
          const sp = statusParam.toLowerCase();
          if (sp === 'menunggu') {
            enriched = enriched.filter((r) => r.status === PAYMENT_STATUS.WAITING_VERIFICATION || r.status === PAYMENT_STATUS.WAITING_PAYMENT);
          } else if (sp === 'mau habis') {
            enriched = enriched.filter((r) => expiringKodes.has(String(r.kode_warung || '').trim().toUpperCase()));
          } else if (sp === 'lulus_otomatis') {
            enriched = enriched.filter((r) => r.ai_status === 'lulus_otomatis');
          } else if (sp === 'belum_verifikasi_akhir') {
            enriched = enriched.filter((r) => Boolean(r.belum_verifikasi_akhir));
          } else if (sp === 'perlu_keputusan_admin') {
            enriched = enriched.filter((r) => r.status === PAYMENT_STATUS.WAITING_VERIFICATION && r.ai_status !== 'lulus_otomatis');
          } else {
            const target = normalizePaymentStatus(statusParam);
            enriched = enriched.filter((r) => r.status === target);
          }
        }
        const remTask = maybeCheckWajibManualReminders(env).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(remTask);
        return json({ ok: true, rows: enriched.slice(0, 50) });
      }
      if (path === '/api/admin/payment/logs' && method === 'GET') {
        const filterKode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        const [bayarLogs, adminLogs, licenseRows, pengaturanRows] = await Promise.all([
          d1All(env, 'logs', 'SELECT * FROM logs WHERE aksi LIKE ? ORDER BY created_at DESC LIMIT 150', ['BAYAR_%']),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE aksi LIKE ? ORDER BY created_at DESC LIMIT 150', ['ADMIN_%']),
          d1All(env, 'licenses', 'SELECT * FROM licenses'),
          d1All(env, 'pengaturan', 'SELECT * FROM pengaturan'),
        ]);
        const namaByKode = {};
        for (const pg of pengaturanRows) {
          const k = String(pg.kedai || '').trim().toUpperCase();
          if (k && pg.nama_warung) namaByKode[k] = String(pg.nama_warung);
        }
        for (const l of licenseRows) {
          const k = String(l.kode_warung || '').trim().toUpperCase();
          if (k && l.nama_warung) namaByKode[k] = String(l.nama_warung);
        }
        const merged = [...bayarLogs, ...adminLogs].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        let rows = merged.map((l) => {
          let parsed = {};
          try { parsed = l.detail ? JSON.parse(String(l.detail)) : {}; } catch (_) {}
          const kode = String(l.kedai || '').trim().toUpperCase();
          return {
            ...l,
            kode_warung: kode,
            nama_warung: namaByKode[kode] || parsed.nama_warung || '',
            admin: parsed.admin || l.oleh || '-',
            alasan: parsed.alasan || '',
            waktu: parsed.waktu || l.created_at || '',
            detail_obj: parsed,
          };
        });
        if (filterKode) {
          rows = rows.filter((r) => r.kode_warung === filterKode);
        }
        return json({ ok: true, immutable: true, rows: rows.slice(0, 200) });
      }
      if (path === '/api/admin/overview' && method === 'GET') {
        const bulanParam = String(url.searchParams.get('bulan') || '').trim();
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const statusParam = String(url.searchParams.get('status') || '').trim();
        const state = await loadAdminDashboardState(env, bulanParam);
        const includeArchived = url.searchParams.get('include_archived') === '1';
        let stores = includeArchived ? state.allStores : state.stores;
        if (q) {
          stores = stores.filter((s) => {
            const hay = [
              s.nama_warung,
              s.kode_warung,
              s.no_wa,
              s.email_pembeli,
              ...(s.order_numbers || []),
            ].join(' ').toLowerCase();
            return hay.includes(q);
          });
        }
        if (statusParam && statusParam.toLowerCase() !== 'all' && statusParam.toLowerCase() !== 'semua') {
          const low = statusParam.toLowerCase();
          if (low === 'aktif') {
            stores = stores.filter((s) => s.aktif_efektif);
          } else if (low === 'mau habis') {
            stores = stores.filter((s) => Boolean(s.reminder_level));
          } else if (low === 'menunggu verifikasi') {
            stores = stores.filter((s) => s.has_pending_verification);
          } else if (low === 'ditolak') {
            stores = stores.filter((s) => s.has_rejected);
          } else if (low === 'diblokir') {
            stores = stores.filter((s) => !s.aktif);
          }
        }
        return json({
          ok: true,
          bulanIni: state.bulanIni,
          summary: state.summary,
          reminders: state.reminders,
          stores,
          archived_stores: state.archivedStores,
        });
      }
      if (path === '/api/admin/store/detail' && method === 'GET') {
        const kode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        if (!kode) return json({ ok: false, error: 'Parameter kode wajib diisi.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const state = await loadAdminDashboardState(env);
        const store = state.allStores.find((s) => s.kode_warung === kode) || null;
        const payments = state.paymentsByKode[kode] || [];
        const riwayatBayaran = payments.map((p) => {
          const copy = { ...p };
          delete copy.bukti_bayar;
          return copy;
        });
        const riwayatPerpanjang = riwayatBayaran.filter((p) => p.type === 'perpanjang');
        const [bayarLogs, adminLogs] = await Promise.all([
          d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 60', [kode, 'BAYAR_%']),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 60', [kode, 'ADMIN_%']),
        ]);
        const logs = [...bayarLogs, ...adminLogs]
          .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
          .map((l) => {
            let parsed = {};
            try { parsed = l.detail ? JSON.parse(String(l.detail)) : {}; } catch (_) {}
            return {
              ...l,
              admin: parsed.admin || l.oleh || '-',
              alasan: parsed.alasan || '',
              waktu: parsed.waktu || l.created_at || '',
              detail_obj: parsed,
            };
          });
        return json({
          ok: true,
          store,
          license: sanitizeLicense(lis),
          addons: store ? store.addons_detail : computeActiveAddons(lis, state.addonSetByKode[kode] || {}, DEFAULT_SHOP_TIMEZONE, normalizeNegaraKode(lis.negara) || ''),
          riwayat_bayaran: riwayatBayaran,
          riwayat_perpanjang: riwayatPerpanjang,
          logs,
        });
      }
      if (path === '/api/admin/store/action' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || '').trim().toUpperCase();
        const aksi = String(body?.aksi || '').trim().toLowerCase();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        if (!kode) return json({ ok: false, error: 'Kode toko wajib diisi.' }, 400);
        if (!aksi) return json({ ok: false, error: 'Jenis aksi wajib dipilih.' }, 400);
        if (!alasan) return json({ ok: false, error: 'Alasan wajib diisi untuk semua aksi admin.' }, 400);

        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const lisId = lis.id || lis.$id;
        const tz = await getShopTimezone(env, kode);
        const todayStr = formatYmdInTz(new Date(), tz);
        const now = new Date().toISOString();
        const currentExp = String(lis.sampai_tanggal || '').trim();
        let dariVal = '';
        let keVal = '';
        let ringkasan = '';
        const patch = {};

        if (aksi === 'tambah_durasi') {
          const hari = parseInt(body?.hari, 10) || 0;
          if (!hari || hari <= 0 || hari > 3650) {
            return json({ ok: false, error: 'Jumlah hari tambah durasi harus antara 1 sampai 3650 hari.' }, 400);
          }
          const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
          const nextExp = addDaysYmd(baseYmd, hari);
          patch.sampai_tanggal = nextExp;
          patch.aktif = 1;
          dariVal = currentExp || todayStr;
          keVal = nextExp;
          ringkasan = 'Tambah Durasi +' + hari + ' hari';
        } else if (aksi === 'potong_durasi') {
          const hari = parseInt(body?.hari, 10) || 0;
          if (!hari || hari <= 0 || hari > 3650) {
            return json({ ok: false, error: 'Jumlah hari potong durasi harus antara 1 sampai 3650 hari.' }, 400);
          }
          const baseYmd = /^\d{4}-\d{2}-\d{2}$/.test(currentExp) ? currentExp : todayStr;
          const nextExp = addDaysYmd(baseYmd, -hari);
          patch.sampai_tanggal = nextExp;
          dariVal = baseYmd;
          keVal = nextExp;
          ringkasan = 'Potong Durasi -' + hari + ' hari';
        } else if (aksi === 'blokir') {
          patch.aktif = 0;
          dariVal = lis.aktif ? 'Aktif' : 'Diblokir';
          keVal = 'Diblokir';
          ringkasan = 'Blokir Sementara';
        } else if (aksi === 'buka_blokir') {
          patch.aktif = 1;
          dariVal = lis.aktif ? 'Aktif' : 'Diblokir';
          keVal = 'Aktif';
          ringkasan = 'Buka Blokir';
        } else if (aksi === 'tambah_addon' || aksi === 'hapus_addon') {
          const jenis = String(body?.jenis_addon || '').trim().toLowerCase();
          const quotaMap = {
            pelayan: { col: 'max_pelayan', defaultQty: 1, label: 'Pelayan' },
            kasir: { col: 'max_kasir', defaultQty: 1, label: 'Kasir' },
            dapur: { col: 'max_dapur', defaultQty: 1, label: 'Dapur' },
            meja: { col: 'max_meja', defaultQty: 15, label: 'Meja' },
            menu: { col: 'max_menu', defaultQty: 100, label: 'Menu' },
          };
          const featureCols = ['katalog', 'laporan', 'backup', 'offline', 'grow'];
          if (!quotaMap[jenis] && !featureCols.includes(jenis)) {
            return json({ ok: false, error: 'Jenis add-on tidak valid: ' + jenis }, 400);
          }
          const isAdd = aksi === 'tambah_addon';
          if (quotaMap[jenis]) {
            const qInfo = quotaMap[jenis];
            const qty = parseInt(body?.jumlah, 10) || qInfo.defaultQty;
            if (!qty || qty <= 0 || qty > 5000) {
              return json({ ok: false, error: 'Jumlah kuota add-on tidak valid.' }, 400);
            }
            const curVal = Number(lis[qInfo.col]) || 0;
            const nextVal = isAdd ? (curVal + qty) : Math.max(0, curVal - qty);
            patch[qInfo.col] = nextVal;
            if (jenis === 'dapur' && lis.max_staf_dapur !== undefined) {
              const curStafDapur = Number(lis.max_staf_dapur) || 0;
              patch.max_staf_dapur = isAdd ? (curStafDapur + qty) : Math.max(0, curStafDapur - qty);
            }
            dariVal = qInfo.label + ': ' + curVal;
            keVal = qInfo.label + ': ' + nextVal;
            ringkasan = (isAdd ? 'Tambah' : 'Kurangi') + ' Add-on ' + qInfo.label + ' (' + (isAdd ? '+' : '-') + qty + ')';
          } else if (jenis === 'katalog') {
            dariVal = lis.katalog ? 'Katalog Aktif' : 'Katalog Nonaktif';
            patch.katalog = isAdd ? 1 : 0;
            keVal = isAdd ? 'Katalog Aktif' : 'Katalog Nonaktif';
            ringkasan = (isAdd ? 'Aktifkan' : 'Nonaktifkan') + ' Add-on Katalog';
          } else {
            const addonKey = 'addons_' + kode;
            const existingSet = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [addonKey]);
            let curObj = {};
            if (existingSet && existingSet.value) { try { curObj = JSON.parse(String(existingSet.value)) || {}; } catch (_) {} }
            dariVal = jenis + ': ' + (curObj[jenis] ? 'Aktif' : 'Nonaktif');
            curObj[jenis] = isAdd;
            const valStr = JSON.stringify(curObj);
            if (existingSet) {
              await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [valStr, now, existingSet.id]);
            } else {
              await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), addonKey, valStr, now, now]);
            }
            keVal = jenis + ': ' + (isAdd ? 'Aktif' : 'Nonaktif');
            ringkasan = (isAdd ? 'Aktifkan' : 'Nonaktifkan') + ' Add-on ' + jenis.toUpperCase();
          }
        } else {
          return json({ ok: false, error: 'Aksi tidak dikenal: ' + aksi }, 400);
        }

        if (Object.keys(patch).length > 0) {
          const cols = Object.keys(patch);
          const sets = cols.map((c) => c + ' = ?');
          sets.push('updated_at = ?');
          const vals = [...cols.map((c) => patch[c]), now, lisId];
          await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);
        }

        const logAksi = 'ADMIN_' + aksi.toUpperCase();
        await writeAdminAuditLog(env, {
          kode_warung: kode,
          aksi: logAksi,
          admin: 'Admin',
          dari: dariVal,
          ke: keVal,
          alasan,
          ringkasan,
          waktu: now,
        });

        const updatedLis = await findLicenseByKode(env, kode);
        invalidateShopLicenseCache(env, kode);
        return json({
          ok: true,
          kode,
          aksi: logAksi,
          alasan,
          dari: dariVal,
          ke: keVal,
          ringkasan,
          license: sanitizeLicense(updatedLis),
        });
      }
      if (path === '/api/admin/store/archive' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || body?.kode_warung || '').trim().toUpperCase();
        const alasan = String(body?.alasan || '').trim().slice(0, 300) || 'Diarsipkan dari daftar utama admin';
        if (!kode) return json({ ok: false, error: 'Kode toko wajib diisi.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const pg = await d1First(env, 'pengaturan', 'SELECT nama_warung FROM pengaturan WHERE kedai = ? LIMIT 1', [kode]).catch(() => null);
        const namaWarung = String(lis.nama_warung || (pg && pg.nama_warung) || '').trim();
        const now = new Date().toISOString();
        const archKey = 'archived_' + kode;
        const archVal = JSON.stringify({ archived: true, archived_at: now, archived_by: 'Admin' });
        const existing = await d1First(env, 'settings', 'SELECT id FROM settings WHERE "key" = ? LIMIT 1', [archKey]);
        if (existing) {
          await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [archVal, now, existing.id]);
        } else {
          await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), archKey, archVal, now, now]);
        }
        await writeAdminAuditLog(env, {
          kode_warung: kode,
          aksi: 'ADMIN_ARSIP_TOKO',
          admin: 'Admin',
          dari: 'Daftar Utama',
          ke: 'Terarsip',
          alasan,
          ringkasan: 'Arsipkan toko ' + (namaWarung || kode),
          extra: { nama_warung: namaWarung },
          waktu: now,
        });
        return json({ ok: true, kode, nama_warung: namaWarung, archived: true, archived_at: now });
      }
      if (path === '/api/admin/store/restore' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || body?.kode_warung || '').trim().toUpperCase();
        const alasan = String(body?.alasan || '').trim().slice(0, 300) || 'Dipulihkan ke daftar utama admin';
        if (!kode) return json({ ok: false, error: 'Kode toko wajib diisi.' }, 400);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const pg = await d1First(env, 'pengaturan', 'SELECT nama_warung FROM pengaturan WHERE kedai = ? LIMIT 1', [kode]).catch(() => null);
        const namaWarung = String(lis.nama_warung || (pg && pg.nama_warung) || '').trim();
        const now = new Date().toISOString();
        await d1Run(env, 'DELETE FROM settings WHERE "key" = ?', ['archived_' + kode]);
        await writeAdminAuditLog(env, {
          kode_warung: kode,
          aksi: 'ADMIN_PULIHKAN_TOKO',
          admin: 'Admin',
          dari: 'Terarsip',
          ke: 'Daftar Utama',
          alasan,
          ringkasan: 'Pulihkan toko ' + (namaWarung || kode),
          extra: { nama_warung: namaWarung },
          waktu: now,
        });
        return json({ ok: true, kode, nama_warung: namaWarung, archived: false, restored_at: now });
      }
      if (path === '/api/admin/store/delete' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || body?.kode_warung || '').trim().toUpperCase();
        const confirmNama = String(body?.confirm_nama || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300) || 'Hapus permanen toko dari panel admin';
        if (!kode) return json({ ok: false, error: 'Kode toko wajib diisi.' }, 400);

        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Toko tidak ditemukan: ' + kode }, 404);
        const pg = await d1First(env, 'pengaturan', 'SELECT * FROM pengaturan WHERE kedai = ? LIMIT 1', [kode]).catch(() => null);
        const displayName = String(lis.nama_warung || (pg && pg.nama_warung) || '').trim() || kode;

        // Pengaman 1: tolak penghapusan bila toko PERNAH punya pembayaran terverifikasi (perpanjang / add-on / log)
        const [perpRows, addonRows, shopBayarLogs] = await Promise.all([
          d1All(env, 'perpanjang_requests', 'SELECT * FROM perpanjang_requests WHERE UPPER(kode_warung) = ?', [kode]).catch(() => []),
          d1All(env, 'addon_requests', 'SELECT * FROM addon_requests WHERE UPPER(kode_warung) = ?', [kode]).catch(() => []),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE UPPER(kedai) = ? AND aksi LIKE ?', [kode, 'BAYAR_%']).catch(() => []),
        ]);
        const perpMetaKeys = perpRows.map((r) => 'pay_meta_perpanjang_' + String(r.id || r.$id || '')).filter((k) => !k.endsWith('_'));
        const addonMetaKeys = addonRows.map((r) => 'pay_meta_addon_' + String(r.id || r.$id || '')).filter((k) => !k.endsWith('_'));
        const allPayMetaKeys = [...perpMetaKeys, ...addonMetaKeys];
        const payMetaRows = [];
        for (let i = 0; i < allPayMetaKeys.length; i += 80) {
          const chunk = allPayMetaKeys.slice(i, i + 80);
          const ph = chunk.map(() => '?').join(', ');
          const rows = await d1All(
            env,
            'settings',
            'SELECT "key", json_extract(value, \'$.status\') AS status, json_extract(value, \'$.verifikasi_akhir_status\') AS verifikasi_akhir_status FROM settings WHERE "key" IN (' + ph + ')',
            chunk
          ).catch(() => []);
          payMetaRows.push(...rows);
        }
        const metaByKey = {};
        for (const mr of payMetaRows) {
          metaByKey[String(mr.key || '')] = {
            status: mr.status,
            verifikasi_akhir_status: mr.verifikasi_akhir_status,
          };
        }

        const isVerifiedStatus = (st) => normalizePaymentStatus(st) === PAYMENT_STATUS.ACTIVE;
        const hasVerifiedPerp = perpRows.some((r) => {
          const rid = String(r.id || r.$id || '');
          const m = metaByKey['pay_meta_perpanjang_' + rid] || {};
          return isVerifiedStatus(r.status) || isVerifiedStatus(m.status) || m.verifikasi_akhir_status === 'sudah';
        });
        const hasVerifiedAddon = addonRows.some((r) => {
          const rid = String(r.id || r.$id || '');
          const m = metaByKey['pay_meta_addon_' + rid] || {};
          return isVerifiedStatus(r.status) || isVerifiedStatus(m.status) || m.verifikasi_akhir_status === 'sudah';
        });
        const hasVerifiedLog = shopBayarLogs.some((l) => {
          const a = String(l.aksi || '').trim().toUpperCase();
          return a === 'BAYAR_SETUJU' || a === 'BAYAR_VERIFIKASI_AKHIR';
        });
        if (hasVerifiedPerp || hasVerifiedAddon || hasVerifiedLog) {
          return json({
            ok: false,
            code: 'HAS_VERIFIED_PAYMENT',
            error: 'Toko pernah memiliki pembayaran terverifikasi dan tidak dapat dihapus permanen. Gunakan fitur Arsipkan.',
          }, 409);
        }

        // Pengaman 2: wajib ketik nama toko persis sama
        if (confirmNama !== displayName) {
          return json({
            ok: false,
            code: 'CONFIRM_NAME_MISMATCH',
            error: 'Nama toko konfirmasi tidak sesuai. Ketik persis: ' + displayName,
          }, 400);
        }

        // Kumpulkan tabel yang benar-benar ada di D1 agar kompatibel dengan schema minimal maupun penuh
        let existingTables = null;
        try {
          const tblRes = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
          const rows = (tblRes && Array.isArray(tblRes.results)) ? tblRes.results : [];
          if (rows.length > 0) {
            existingTables = new Set(rows.map((r) => String(r && r.name || '').trim().toLowerCase()).filter(Boolean));
          }
        } catch (_) {
          existingTables = null;
        }
        const hasTable = (tbl) => !existingTables || existingTables.has(tbl.toLowerCase());

        const kedaiTables = [
          'orders',
          'menus',
          'mejas',
          'stafs',
          'dapurs',
          'pengaturan',
          'bahan',
          'rincian_menu',
          'pergerakan_stok',
          'grow_saran',
          'grow_briefing',
          'grow_laporan_mingguan',
          'grow_ai_usage',
          'grow_keputusan_riwayat',
          'grow_select_sesi',
          'payment_gateway_config',
          'payment_transactions',
          'webhook_events',
          'payment_parts',
          'table_groups',
          'loyalty_config',
          'loyalty_customers',
          'loyalty_ledger',
          'absensi_staf',
          'jadwal_staf',
          'suppliers',
          'pembelian',
          'pembelian_item',
          'pembelian_bayar',
          'akun_uang',
          'akun_mutasi',
          'biaya_kategori',
          'biaya',
          'struk_counter',
          'einvoice_struk_ref',
          'einvoice_rekap_log',
          'einvoice_myinvois_config',
          'einvoice_submissions',
        ];
        const shopSettingPrefixes = [
          'archived_',
          'addons_',
          'bahasa_',
          'einvoice_pajak_',
          'mata_uang_',
          'menu_opsi_',
          'negara_',
          'pajak_',
          'rekap_bulanan_',
          'saluran_cfg_',
          'semak_pagi_',
          'tz_',
          'versi_menu_',
        ];
        const settingKeysToDelete = Array.from(new Set([
          ...shopSettingPrefixes.map((p) => p + kode),
          ...allPayMetaKeys,
        ]));

        const now = new Date().toISOString();
        const logId = makeRowIdSafe();
        const logDetail = {
          admin: 'Admin',
          aksi: 'ADMIN_HAPUS_TOKO',
          nama_warung: displayName,
          kode_warung: kode,
          alasan,
          paket: 'Toko ' + displayName + ' (' + kode + ') dihapus permanen oleh admin pada ' + now,
          unverified_perpanjang_deleted: perpRows.length,
          unverified_addon_deleted: addonRows.length,
          waktu: now,
        };

        // Seluruh penghapusan + pencatatan log dilakukan dalam SATU batch atomik
        // (logs TIDAK pernah dihapus!)
        const batchStmts = [];
        for (const tbl of kedaiTables) {
          if (hasTable(tbl)) {
            batchStmts.push(env.DB.prepare('DELETE FROM ' + tbl + ' WHERE UPPER(kedai) = ?').bind(kode));
          }
        }
        if (hasTable('perpanjang_requests')) {
          batchStmts.push(env.DB.prepare('DELETE FROM perpanjang_requests WHERE UPPER(kode_warung) = ?').bind(kode));
        }
        if (hasTable('addon_requests')) {
          batchStmts.push(env.DB.prepare('DELETE FROM addon_requests WHERE UPPER(kode_warung) = ?').bind(kode));
        }
        if (hasTable('settings') && settingKeysToDelete.length) {
          for (let i = 0; i < settingKeysToDelete.length; i += 80) {
            const chunk = settingKeysToDelete.slice(i, i + 80);
            const ph = chunk.map(() => '?').join(', ');
            batchStmts.push(env.DB.prepare('DELETE FROM settings WHERE "key" IN (' + ph + ')').bind(...chunk));
          }
        }
        if (hasTable('licenses')) {
          batchStmts.push(env.DB.prepare('DELETE FROM licenses WHERE UPPER(kode_warung) = ?').bind(kode));
        }
        if (hasTable('logs')) {
          batchStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              logId,
              kode,
              'ADMIN_HAPUS_TOKO',
              JSON.stringify(logDetail),
              'Admin',
              displayName + ' (' + kode + ')',
              'Dihapus Permanen',
              now,
              now
            )
          );
        }

        await env.DB.batch(batchStmts);
        invalidateShopLicenseCache(env, kode);
        invalidateShopTzCache(env, kode);

        return json({
          ok: true,
          kode,
          nama_warung: displayName,
          deleted_at: now,
          log_id: logId,
        });
      }
      if (path === '/api/admin/currency/unlock' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const simbol = body?.simbol ?? body?.currency ?? '';
        const sen = body?.sen;
        const alasan = String(body?.alasan || '').trim();
        const oleh = String(body?.oleh || body?.admin || 'Admin').trim().slice(0, 80) || 'Admin';
        const result = await adminUnlockAndChangeCurrency(env, { kode, simbol, sen, alasan, oleh });
        if (!result.ok) return json(result, result.status || 400);
        broadcastToKedai(env, ctx, kode, 'setting_changed', { keyPrefix: 'mata_uang' }, ALL_SHOP_ROLES);
        return json(result, 200);
      }
      if (path === '/api/admin/negara/koreksi' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const negara = body?.negara ?? body?.kode_negara ?? '';
        const alasan = String(body?.alasan || '').trim();
        const oleh = String(body?.oleh || body?.admin || 'Admin').trim().slice(0, 80) || 'Admin';
        const result = await adminCorrectShopNegara(env, { kode, negara, alasan, oleh });
        if (!result.ok) return json(result, result.status || 400);
        invalidateShopLicenseCache(env, kode);
        broadcastToKedai(env, ctx, kode, 'setting_changed', { keyPrefix: 'negara' }, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, kode, 'setting_changed', { keyPrefix: 'mata_uang' }, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, kode, 'setting_changed', { keyPrefix: 'tz' }, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, kode, 'setting_changed', { keyPrefix: 'pajak' }, ALL_SHOP_ROLES);
        return json(result, 200);
      }
      if (path === '/api/admin/reports/monthly' && method === 'GET') {
        const bulanParam = String(url.searchParams.get('bulan') || '').trim();
        const state = await loadAdminDashboardState(env, bulanParam);
        return json({
          ok: true,
          bulan: state.bulanIni,
          count: state.monthlyPayments.length,
          total_pemasukan: state.summary.pemasukanBulanIni,
          total_pemasukan_myr: state.summary.pemasukanBulanIniMYR, // PERBAIKAN IDR: total pemasukan bulanan MYR
          total_pemasukan_idr: state.summary.pemasukanBulanIniIDR, // PERBAIKAN IDR: total pemasukan bulanan IDR
          items: state.monthlyPayments,
        });
      }
      if (path === '/api/admin/licenses/list' && method === 'GET') {
        const kode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
        const rawRows = kode
          ? await d1All(env, 'licenses', 'SELECT * FROM licenses WHERE kode_warung = ? LIMIT 50', [kode])
          : await d1All(env, 'licenses', 'SELECT * FROM licenses LIMIT 100');
        return json({ ok: true, rows: rawRows.map(sanitizeLicense) });
      }

      // BACKUP (admin only)
      if (path === '/api/admin/backup/status' && method === 'GET') {
        const statusData = await getDurableBackupStatus(env);
        return json({ ok: true, ...statusData });
      }
      if ((path === '/api/admin/backup/trigger' || path === '/api/admin/backup/run') && method === 'POST') {
        const result = await runBackup(env, { source: 'admin' });
        return json({
          ok: Boolean(result.ok),
          skipped: Boolean(result.skipped),
          status: result.status,
          lastBackupAt: result.lastBackupAt,
          filename: result.filename,
          dailyKey: result.dailyKey,
          manifestKey: result.manifestKey,
          weeklyKey: result.weeklyKey,
          monthlyKey: result.monthlyKey,
          sizeBytes: result.sizeBytes,
          gzBytes: result.gzBytes,
          rawBytes: result.rawBytes,
          sha256: result.sha256,
          counts: result.counts,
          totalRows: result.totalRows,
          durationMs: result.durationMs,
          retention: result.retention || RETENTION_POLICY,
          alertSent: Boolean(result.alertSent),
          emailAlertSent: Boolean(result.emailAlertSent),
          telegramAlertSent: Boolean(result.telegramAlertSent),
          error: result.error || null,
        }, result.ok ? 200 : 502);
      }

      // MULTI WARUNG OMSET
      if (path === '/api/admin/multi-warung/omset' && method === 'GET') {
        const reqBulan = String(url.searchParams.get('bulan') || '').trim();
        const bulanIni = /^\d{4}-\d{2}$/.test(reqBulan) ? reqBulan : formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE).slice(0, 7);
        let y = parseInt(bulanIni.slice(0, 4), 10);
        let m = parseInt(bulanIni.slice(5, 7), 10) - 1;
        if (m <= 0) { m = 12; y -= 1; }
        const bulanLalu = String(y) + '-' + String(m).padStart(2, '0');
        const [licenses, settingRows] = await Promise.all([
          d1All(env, 'licenses', 'SELECT * FROM licenses'),
          d1All(env, 'settings', 'SELECT * FROM settings WHERE "key" LIKE ?', ['rekap_bulanan_%']),
        ]);
        const rekapByKode = {};
        for (const s of settingRows) {
          const k = String(s.key || '').trim();
          if (!k.startsWith('rekap_bulanan_')) continue;
          const kode = k.slice('rekap_bulanan_'.length).trim().toUpperCase();
          if (!kode) continue;
          try { const parsed = s.value ? JSON.parse(String(s.value)) : {}; if (parsed && typeof parsed === 'object') rekapByKode[kode] = parsed; } catch (_) {}
        }
        const todayJkt = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
        const seenKodes = new Set();
        const warungs = [];
        const pushWarung = (kode, licObj) => {
          const cleanKode = String(kode || '').trim().toUpperCase();
          if (!cleanKode || seenKodes.has(cleanKode)) return;
          seenKodes.add(cleanKode);
          const rekap = rekapByKode[cleanKode] || null;
          const curData = (rekap && rekap[bulanIni] && typeof rekap[bulanIni] === 'object') ? rekap[bulanIni] : null;
          const prevData = (rekap && rekap[bulanLalu] && typeof rekap[bulanLalu] === 'object') ? rekap[bulanLalu] : null;
          const omsetBulanIni = Math.round((Number(curData && curData.omset) || 0) * 100) / 100;
          const omsetBulanLalu = Math.round((Number(prevData && prevData.omset) || 0) * 100) / 100;
          let totalArsipOmset = 0;
          if (rekap) {
            for (const [ym, r] of Object.entries(rekap)) {
              if (/^\d{4}-\d{2}$/.test(ym) && r && typeof r === 'object') totalArsipOmset = Math.round((totalArsipOmset + (Number(r.omset) || 0)) * 100) / 100;
            }
          }
          const exp = String((licObj && licObj.sampai_tanggal) || '').trim();
          const aktifFlag = licObj ? Boolean(licObj.aktif) && (!exp || exp >= todayJkt) : false;
          warungs.push({ kode_warung: cleanKode, nama_warung: String((licObj && licObj.nama_warung) || ''), aktif: aktifFlag, sampai_tanggal: exp, omsetBulanIni, omsetBulanLalu, totalArsipOmset, orderBulanIni: Number(curData && curData.order) || 0, hasRekap: Boolean(rekap) });
        };
        for (const lic of licenses) pushWarung(lic.kode_warung, lic);
        for (const kode of Object.keys(rekapByKode)) { if (!seenKodes.has(kode)) pushWarung(kode, null); }
        warungs.sort((a, b) => (b.omsetBulanIni - a.omsetBulanIni) || a.kode_warung.localeCompare(b.kode_warung));
        const totalGabunganBulanIni = Math.round(warungs.reduce((a, w) => a + w.omsetBulanIni, 0) * 100) / 100;
        const totalGabunganBulanLalu = Math.round(warungs.reduce((a, w) => a + w.omsetBulanLalu, 0) * 100) / 100;
        const totalGabunganSemuaArsip = Math.round(warungs.reduce((a, w) => a + w.totalArsipOmset, 0) * 100) / 100;
        return json({ ok: true, readOnly: true, bulanIni, bulanLalu, totalGabunganBulanIni, totalGabunganBulanLalu, totalGabunganSemuaArsip, jumlahWarung: warungs.length, warungs });
      }

      // PERPANJANG APPROVE / TOLAK
      if (path === '/api/admin/perpanjang/approve' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const reqId = String(body?.reqId || '').trim();
        const kode = String(body?.kode || '').trim().toUpperCase();
        if (!reqId || !kode) return json({ ok: false, error: 'reqId dan kode wajib diisi.' }, 400);
        // Server menurunkan hari/tier/periode mutlak dari metadata pesanan; nilai dari klien/body diabaikan.
        const res = await approvePerpanjangOrder(env, {
          reqId,
          kode,
          oleh: 'Admin',
        });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/perpanjang/tolak' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const reqId = String(body?.reqId || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        const res = await rejectPerpanjangOrder(env, { reqId, alasan, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }

      // ADDON APPROVE / TOLAK
      if (path === '/api/admin/addon/approve' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rowId = String(body?.rowId || '').trim();
        const res = await approveAddonOrder(env, { rowId, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/addon/tolak' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const rowId = String(body?.rowId || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        const res = await rejectAddonOrder(env, { rowId, alasan, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }

      // VERIFIKASI AKHIR, PEMBALIKAN LULUS OTOMATIS & BATAL PESANAN MENUNGGU BAYARAN (ADMIN)
      if (path === '/api/admin/payment/verify-final' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const type = String(body?.type || 'perpanjang').trim().toLowerCase();
        const reqId = String(body?.reqId || body?.rowId || body?.id || '').trim();
        const catatan = String(body?.catatan || '').trim().slice(0, 300);
        if (!['perpanjang', 'addon'].includes(type) || !reqId) {
          return json({ ok: false, error: 'type dan reqId wajib diisi.' }, 400);
        }
        const res = await markPaymentFinalVerified(env, { type, reqId, oleh: 'Admin', catatan });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/payment/revoke' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const type = String(body?.type || 'perpanjang').trim().toLowerCase();
        const reqId = String(body?.reqId || body?.rowId || body?.id || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        if (!['perpanjang', 'addon'].includes(type) || !reqId) {
          return json({ ok: false, error: 'type dan reqId wajib diisi.' }, 400);
        }
        const res = await revokeAutoApprovedOrder(env, { type, reqId, alasan, oleh: 'Admin' });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/payment/cancel' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const type = String(body?.type || 'perpanjang').trim().toLowerCase();
        const reqId = String(body?.reqId || body?.rowId || body?.id || '').trim();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        if (!['perpanjang', 'addon'].includes(type) || !reqId) {
          return json({ ok: false, error: 'type dan reqId wajib diisi.' }, 400);
        }
        const res = await cancelPendingPaymentOrder(env, { type, reqId, oleh: 'Admin', alasan, isAdmin: true });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }
      if (path === '/api/admin/payment/proof-photo' && method === 'GET') {
        return await handleAdminGetProofPhoto(request, env, url);
      }
      if (path === '/api/admin/payment/backfill-proof-r2' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const dryRun = Boolean(body?.dryRun);
        const limit = Number(body?.limit) || 500;
        const offset = Number(body?.offset) || 0;
        const res = await backfillPaymentProofsToR2(env, { dryRun, limit, offset });
        if (!res.ok) return json({ ok: false, error: res.error || 'Gagal backfill foto resi ke R2.' }, 500);
        return json(res);
      }
      if (path === '/api/admin/payment/backfill-proof-index' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const res = await backfillPaymentProofIndex(env, {
          dryRun: Boolean(body?.dryRun),
          limit: body?.limit,
          offset: body?.offset,
        });
        if (!res.ok) return json({ ok: false, error: res.error || 'Backfill gagal.' }, 500);
        return json(res);
      }

      // UJI BACA STRUK (ADMIN, HANYA BACA, TANPA SIMPAN / UBAH DATA)
      if (path === '/api/admin/resi/tes' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const imgCheck = validateProofImageDataUrl(body?.gambar);
        if (!imgCheck.ok) return json({ ok: false, alasan: imgCheck.error }, 400);
        const hasil = await bacaResi(env, imgCheck.value);
        return json(hasil, 200);
      }

      // LICENSE PATCH / CREATE / DELETE (ADMIN)
      if (path === '/api/admin/license/patch' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || '').trim().toUpperCase();
        const explicitId = String(body?.id || '').trim();
        const tambahHari = parseInt(body?.tambah_hari, 10) || 0;
        const rawData = (body && typeof body.data === 'object' && body.data) ? body.data : {};
        let lis = kode ? await findLicenseByKode(env, kode) : (explicitId ? await getD1RowById(env, 'licenses', explicitId) : null);
        if (!lis && !explicitId) return json({ ok: false, error: kode ? ('Lisensi tidak ketemu: ' + kode) : 'kode atau id wajib diisi' }, kode ? 404 : 400);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu' }, 404);
        const lisId = lis.id || lis.$id;
        const cleanData = {};
        const numFields = ['max_dapur', 'max_pelayan', 'max_kasir', 'max_meja', 'max_staf_dapur', 'max_menu', 'katalog'];
        if (typeof rawData.aktif === 'boolean') cleanData.aktif = rawData.aktif;
        if (typeof rawData.sampai_tanggal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawData.sampai_tanggal.trim())) cleanData.sampai_tanggal = rawData.sampai_tanggal.trim();
        if (typeof rawData.nama_warung === 'string' && rawData.nama_warung.trim()) cleanData.nama_warung = rawData.nama_warung.trim().slice(0, 80);
        if (typeof rawData.tier === 'string' && rawData.tier.trim()) {
          cleanData.tier = normalizeTier(rawData.tier, kode || (lis && lis.kode_warung) || '');
          const tq = getQuotaForTier(cleanData.tier, kode || (lis && lis.kode_warung) || '');
          cleanData.max_kasir = tq.max_kasir;
          cleanData.max_pelayan = tq.max_pelayan;
          cleanData.max_dapur = tq.max_dapur;
          cleanData.max_staf_dapur = tq.max_staf_dapur;
          cleanData.max_meja = tq.max_meja;
          cleanData.max_menu = tq.max_menu;
          if (tq.katalog !== undefined) cleanData.katalog = tq.katalog;
        }
        if (typeof rawData.periode === 'string' && rawData.periode.trim()) {
          cleanData.periode = normalizePeriode(rawData.periode);
        }
        for (const f of numFields) {
          if (rawData[f] !== undefined && Number.isFinite(Number(rawData[f])) && Number(rawData[f]) >= 0) cleanData[f] = Math.floor(Number(rawData[f]));
        }
        if (tambahHari > 0 && tambahHari <= 3650) {
          const targetKode = kode || (lis && lis.kode_warung) || '';
          const tz = await getShopTimezone(env, targetKode);
          const todayStr = formatYmdInTz(new Date(), tz);
          const currentExp = String((lis && lis.sampai_tanggal) || '').trim();
          const baseYmd = (/^\d{4}-\d{2}-\d{2}$/.test(currentExp) && currentExp >= todayStr) ? currentExp : todayStr;
          cleanData.sampai_tanggal = addDaysYmd(baseYmd, tambahHari);
          cleanData.aktif = true;
        }
        if (!Object.keys(cleanData).length) return json({ ok: false, error: 'Tidak ada field valid untuk diupdate.' }, 400);
        const now = new Date().toISOString();
        const cols = Object.keys(cleanData);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = cols.map(c => c === 'aktif' ? (cleanData[c] ? 1 : 0) : cleanData[c]);
        vals.push(now, lisId);
        await d1Run(env, 'UPDATE licenses SET ' + sets.join(', ') + ' WHERE id = ?', vals);
        invalidateShopLicenseCache(env, kode || (lis && lis.kode_warung) || '');
        return json({ ok: true, data: cleanData });
      }
      if (path === '/api/admin/license/create' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || '').trim().toUpperCase();
        const tgl = String(body?.sampai_tanggal || '').trim();
        const aktif = body?.aktif === undefined ? true : Boolean(body.aktif);
        if (!kode || !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) return json({ ok: false, error: 'kode_warung dan sampai_tanggal (YYYY-MM-DD) wajib valid.' }, 400);
        const rawNegara = String(body?.negara || body?.kode_negara || '').trim();
        if (!rawNegara) {
          return json({ ok: false, code: 'NEGARA_REQUIRED', error: 'Pilih negara wajib (Malaysia atau Indonesia).' }, 400);
        }
        const negaraFinal = normalizeNegaraKode(rawNegara);
        if (!negaraFinal) {
          return json({ ok: false, code: 'NEGARA_INVALID', error: 'Pilihan negara hanya Malaysia (MY) atau Indonesia (ID).' }, 400);
        }
        let tier = normalizeTier(body?.tier || 'RM 29', kode);
        if (tier === 'TRIAL') tier = 'RM 29';
        const periode = normalizePeriode(body?.periode || 'bulanan');
        const q = getQuotaForTier(tier, kode);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        const emailPembeli = String(body?.email_pembeli || '').trim().toLowerCase();
        const namaWarung = String(body?.nama_warung || '').trim().slice(0, 80);
        const katalogVal = q.katalog !== undefined ? q.katalog : 0;
        const mataUangAdmin = negaraFinal === 'ID' ? 'IDR' : 'MYR';
        const layarTokenAdmin = makeLayarToken();
        try {
          await d1Run(
            env,
            'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, negara, mata_uang, layar_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, kode, namaWarung, emailPembeli, '', aktif ? 1 : 0, tgl, tier, periode, '', q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur, q.max_meja, q.max_menu, katalogVal, 'aktif', '', negaraFinal, mataUangAdmin, layarTokenAdmin, now, now]
          );
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: false, error: 'Kode warung sudah ada: ' + kode }, 409);
          throw err;
        }
        const initSettingStmts = buildNewShopSettingsInsertStmts(env, kode, negaraFinal, {}, now);
        if (initSettingStmts.length) await env.DB.batch(initSettingStmts);
        invalidateShopTzCache(env, kode);
        invalidateShopLicenseCache(env, kode);
        const created = await getD1RowById(env, 'licenses', rid);
        return json({ ok: true, row: sanitizeLicense(created), negara: negaraFinal });
      }
      if (path === '/api/admin/license/delete' && method === 'POST') {
        let body = {}; try { body = await request.json(); } catch (_) {}
        const explicitId = String(body?.id || '').trim();
        const kode = String(body?.kode || '').trim().toUpperCase();
        let targetId = explicitId;
        let delKode = kode;
        if (!targetId && kode) {
          const lis = await findLicenseByKode(env, kode);
          if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
          targetId = lis.id || lis.$id;
        } else if (targetId && !delKode) {
          const lis = await getD1RowById(env, 'licenses', targetId);
          if (lis && lis.kode_warung) delKode = String(lis.kode_warung).trim().toUpperCase();
        }
        if (!targetId) return json({ ok: false, error: 'id atau kode wajib diisi' }, 400);
        await d1Run(env, 'DELETE FROM licenses WHERE id = ?', [targetId]);
        if (delKode) invalidateShopLicenseCache(env, delKode);
        return json({ ok: true });
      }

      // ---------- PUBLIC / SHOP PROXY ENDPOINTS (D1) ----------

      // LICENSE CHECK (Memory Lapis 3 cache hanya untuk metadata tampil kode, TTL 45 detik; otorisasi transaksi tetap baca D1 langsung)
      if (path === '/api/license/check' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.', { waktu_server: new Date().toISOString() });
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const email = String(body?.email || body?.email_pembeli || '').trim().toLowerCase();
        if (!kode && !email) return json({ ok: false, error: 'kode_warung atau email wajib diisi', waktu_server: new Date().toISOString() }, 400);
        if (kode) {
          const bucket = getMemCacheBucket(env);
          const now = Date.now();
          if (bucket && bucket.lic.has(kode)) {
            const cached = bucket.lic.get(kode);
            if (cached && cached.expiresAt > now) {
              const cachedVal = cached.value;
              const tzCached = cachedVal && cachedVal.timezone ? cachedVal.timezone : DEFAULT_SHOP_TIMEZONE;
              const todayCached = formatYmdInTz(new Date(now), tzCached);
              const sisaCached = cachedVal ? computeDaysDiffYmd(String(cachedVal.sampai_tanggal || '').trim(), todayCached) : null;
              const addonRemCached = cachedVal ? computeAddonExpiryReminders(cachedVal, tzCached, todayCached) : [];
              return json({ ok: true, lisensi: cachedVal ? { ...cachedVal, timezone: tzCached, sisa_hari: sisaCached, addon_reminders: addonRemCached } : null, cacheHit: true, waktu_server: new Date().toISOString() });
            }
            bucket.lic.delete(kode);
          }
          const lis = await findLicenseByKode(env, kode);
          let sanitized = sanitizeLicense(lis);
          if (sanitized) {
            let addonSetObj = {};
            try {
              const addonRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['addons_' + kode]);
              if (addonRow && addonRow.value) addonSetObj = JSON.parse(String(addonRow.value)) || {};
            } catch (_) {}
            const [tz, negaraInfo] = await Promise.all([
              getShopTimezone(env, kode),
              getShopNegara(env, kode),
            ]);
            const negaraKode = String((negaraInfo && negaraInfo.negara) || lis.negara || '').trim().toUpperCase();
            const addonsInfo = computeActiveAddons(lis, addonSetObj, tz, negaraKode);
            const todayShop = formatYmdInTz(new Date(now), tz);
            const sisaHari = computeDaysDiffYmd(String(sanitized.sampai_tanggal || '').trim(), todayShop);
            const expMapLic = parseAddonExpiresMap(lis.addon_expires_json);
            const katalogExpired = normalizeTier(lis.tier, lis.kode_warung) === 'RM 59' && Boolean(expMapLic.katalog && expMapLic.katalog < todayShop);
            const addonReminders = computeAddonExpiryReminders(lis, tz, todayShop);
            sanitized = {
              ...sanitized,
              timezone: tz,
              negara: negaraKode || sanitized.negara,
              sisa_hari: sisaHari,
              katalog_aktif: katalogExpired ? false : Boolean(addonsInfo.fitur && addonsInfo.fitur.katalog),
              grow_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.grow),
              laporan_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.laporan),
              myinvois_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.myinvois),
              efaktur_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.efaktur),
              kiosk_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.kiosk),
              layar_status_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.layar_status),
              customer_display_aktif: Boolean(addonsInfo.fitur && addonsInfo.fitur.customer_display),
              max_kiosk: Number(addonsInfo.kuota && addonsInfo.kuota.max_kiosk) || 0,
              kiosk_kuota_aktif: Number(addonsInfo.kuota && addonsInfo.kuota.kiosk_aktif) || 0,
              addon_reminders: addonReminders,
            };
          }
          if (bucket && sanitized) {
            bucket.lic.set(kode, { value: sanitized, expiresAt: now + MEM_TTL_LICENSE_MS });
          }
          return json({ ok: true, lisensi: sanitized, waktu_server: new Date().toISOString() });
        }
        const lis = await findLicenseByEmail(env, email);
        let sanitizedEmail = sanitizeLicense(lis);
        if (sanitizedEmail) {
          const tzEmail = sanitizedEmail.kode_warung ? await getShopTimezone(env, sanitizedEmail.kode_warung) : DEFAULT_SHOP_TIMEZONE;
          const todayEmail = formatYmdInTz(new Date(), tzEmail);
          sanitizedEmail = {
            ...sanitizedEmail,
            timezone: tzEmail,
            sisa_hari: computeDaysDiffYmd(String(sanitizedEmail.sampai_tanggal || '').trim(), todayEmail),
          };
        }
        return json({ ok: true, lisensi: sanitizedEmail, waktu_server: new Date().toISOString() });
      }

      // LOGIN PIN (SHOP SESSION + RATE LIMIT + QUOTA + SINGLE SESSION PER KODE+PERAN+NAMA)
      if (path === '/api/auth/login-pin' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        if (!env.ADMIN_KV) return friendlySvcErr('ADMIN_KV belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const lang = resolveRequestLang(request, body, reqLang);
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const pin = String(body?.pin || '').trim();
        const cleanPeran = String(body?.peran || 'bos').trim().toLowerCase();
        if (!['bos', 'kasir', 'pelayan', 'dapur'].includes(cleanPeran)) {
          return json({ ok: false, error: 'Peran tidak valid.' }, 400);
        }
        const pinBosErr = {
          id: 'PIN Bos harus 6 angka. Contoh: 123456.',
          ms: 'PIN Bos mesti 6 digit. Contoh: 123456.',
          en: 'Bos PIN must be 6 digits. Example: 123456.',
        };
        const pinKasirErr = {
          id: 'PIN Kasir harus 4 angka. Contoh: 1234.',
          ms: 'PIN Juruwang mesti 4 digit. Contoh: 1234.',
          en: 'Cashier PIN must be 4 digits. Example: 1234.',
        };
        const pinLockMsg = {
          id: 'Salah PIN 5 kali. Warung ini dikunci 15 menit. Coba lagi nanti.',
          ms: 'Salah PIN 5 kali. Kedai ini dikunci 15 minit. Cuba lagi nanti.',
          en: 'Wrong PIN 5 times. This shop is locked for 15 minutes. Try again later.',
        };
        const pinFormatValid = cleanPeran === 'bos'
          ? (/^\d{6}$/.test(pin) || /^\d{4}$/.test(pin))
          : (/^\d{4}$/.test(pin) || /^\d{6}$/.test(pin));
        if (!cleanKode || !pinFormatValid) {
          const msg = cleanPeran === 'bos' ? (pinBosErr[lang] || pinBosErr.ms) : (pinKasirErr[lang] || pinKasirErr.ms);
          return json({ ok: false, error: msg }, 400);
        }

        const ip = getClientIp(request);
        const rlKey = 'pin_rl:' + ip + ':' + cleanKode + ':' + cleanPeran;
        const rlKeyShop = 'pin_rl_shop:' + cleanKode + ':' + cleanPeran;
        const now = Date.now();
        const [rlCheck, rlShopCheck] = await Promise.all([
          checkLoginRateLimit(env, rlKey, now),
          checkLoginRateLimit(env, rlKeyShop, now),
        ]);
        if (rlCheck.blocked || rlShopCheck.blocked) {
          const retryAfterSec = Math.max(rlCheck.retryAfterSec || 0, rlShopCheck.retryAfterSec || 0, 1);
          const lockLevel = Math.max(rlCheck.lockLevel || 0, rlShopCheck.lockLevel || 0, 1);
          return json({
            ok: false, throttled: true, retryAfterSec, lockLevel,
            error: pinLockMsg[lang] || pinLockMsg.ms
          }, 429, { 'Retry-After': String(retryAfterSec) });
        }

        const lis = await findLicenseByKode(env, cleanKode);
        if (!lis) {
          return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + cleanKode }, 404);
        }
        const kodeFinal = String(lis.kode_warung || cleanKode).trim().toUpperCase();
        const tz = await getShopTimezone(env, kodeFinal);
        const isExpiredBosPin = cleanPeran === 'bos' && isLicenseExpiredOnlyServer(lis, tz);
        if (!canSetupLicenseServer(lis, tz) && !isExpiredBosPin) {
          return json({
            ok: false, expired: true,
            lisensi: sanitizeLicense(lis),
            error: 'Lisensi warung ' + kodeFinal + ' tidak aktif atau sudah kedaluwarsa.'
          }, 403);
        }

        let matched = false;
        let namaStaf = '';
        let dapurStaf = '';
        const pinBos = String(lis.pin_bos || '').trim();

        if (cleanPeran === 'bos') {
          if (!pinBos) {
            return json({ ok: false, noPinSet: true, error: 'PIN BOS belum dibuat.' }, 401);
          }
          if (await verifyPinHash(pin, pinBos)) {
            matched = true;
            namaStaf = 'BOS';
          }
        } else {
          if (/^\d{4}$/.test(pin)) {
            const stafs = await d1All(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ?', [kodeFinal]);
            for (const s of stafs) {
              const sRole = String(s.peran || '').trim().toLowerCase();
              const sPin = String(s.pin || '').trim();
              if ((sRole === cleanPeran || sRole === 'bos') && sPin && await verifyPinHash(pin, sPin)) {
                matched = true;
                namaStaf = String(s.nama || '').trim() || cleanPeran.toUpperCase();
                dapurStaf = String(s.dapur || '').trim();
                break;
              }
            }
          }
          if (!matched && pinBos && await verifyPinHash(pin, pinBos)) {
            matched = true;
            namaStaf = 'BOS';
          }
        }

        if (!matched) {
          const [failIp, failShop] = await Promise.all([
            recordLoginFailure(env, rlKey, rlCheck.rec, PIN_LOGIN_MAX_ATTEMPTS, now),
            recordLoginFailure(env, rlKeyShop, rlShopCheck.rec, PIN_LOGIN_MAX_ATTEMPTS, now),
          ]);
          if (failIp.lockedNow || failShop.lockedNow) {
            const retryAfterSec = Math.max(failIp.retryAfterSec || 0, failShop.retryAfterSec || 0, 1);
            const lockLevel = Math.max(failIp.lockLevel || 0, failShop.lockLevel || 0, 1);
            return json({
              ok: false, throttled: true, retryAfterSec, lockLevel,
              error: pinLockMsg[lang] || pinLockMsg.ms
            }, 429, { 'Retry-After': String(retryAfterSec) });
          }
          return json({ ok: false, error: 'PIN salah!' }, 401);
        }

        const mustUpgradePin = cleanPeran === 'bos' && /^\d{4}$/.test(pin);
        await Promise.all([env.ADMIN_KV.delete(rlKey), env.ADMIN_KV.delete(rlKeyShop)]);
        if (['pelayan', 'kasir', 'dapur'].includes(cleanPeran)) {
          const tierQuota = getQuotaForTier(lis.tier, kodeFinal);
          const hasExplicitTier = Boolean(lis && lis.tier && String(lis.tier).trim());
          let maxAllowed = null;
          if (cleanPeran === 'pelayan') {
            maxAllowed = Math.max(Number(lis.max_pelayan ?? lis.maxpelayan) || 0, hasExplicitTier ? tierQuota.max_pelayan : 1);
          } else if (cleanPeran === 'kasir') {
            maxAllowed = Math.max(Number(lis.max_kasir ?? lis.maxkasir) || 0, hasExplicitTier ? tierQuota.max_kasir : 1);
          } else if (cleanPeran === 'dapur') {
            maxAllowed = Math.max(Number(lis.max_staf_dapur) || 0, hasExplicitTier ? tierQuota.max_staf_dapur : 2);
          }
          if (maxAllowed !== null) {
            let activeCount = 0;
            let cursor = undefined;
            const targetNamaLower = String(namaStaf || '').trim().toLowerCase();
            const quotaPrefix = 'shop_sess:' + kodeFinal + ':';
            do {
              const listed = await env.ADMIN_KV.list(cursor ? { prefix: quotaPrefix, cursor } : { prefix: quotaPrefix });
              const keys = (listed && Array.isArray(listed.keys)) ? listed.keys : [];
              for (const k of keys) {
                try {
                  const s = await env.ADMIN_KV.get(k.name, 'json');
                  if (!s || (s.expiresAt && s.expiresAt <= now)) continue;
                  const sKode = String(s.kode_warung || '').trim().toUpperCase();
                  const sPeran = String(s.peran || '').trim().toLowerCase();
                  const sNama = String(s.nama || '').trim().toLowerCase();
                  if (sKode === kodeFinal && sPeran === cleanPeran && sNama !== targetNamaLower) {
                    activeCount++;
                  }
                } catch (_) {}
              }
              cursor = (listed && !listed.list_complete && listed.cursor) ? listed.cursor : undefined;
            } while (cursor);
            if (activeCount >= maxAllowed) {
              return json({ ok: false, quotaExceeded: true, activeCount, maxAllowed, error: 'Kuota habis, beli addon' }, 403);
            }
          }
        }
        await deleteMatchingShopSessions(env, kodeFinal, cleanPeran, namaStaf, ctx);
        const token = await createShopSession(env, {
          kode_warung: kodeFinal,
          peran: cleanPeran,
          nama: namaStaf,
          dapur: dapurStaf,
          billing_only: isExpiredBosPin,
        });
        const coreSettings = await loadCoreShopSettings(env, kodeFinal);
        return json({
          ok: true,
          token,
          kode_warung: kodeFinal,
          peran: cleanPeran,
          nama: namaStaf,
          dapur: dapurStaf,
          ...(mustUpgradePin ? { mustUpgradePin: true } : {}),
          ...(isExpiredBosPin ? { billingOnly: true, expired: true } : {}),
          settings: coreSettings,
          lisensi: sanitizeLicense(lis),
        });
      }

      // LOGOUT SHOP SESSION
      if (path === '/api/auth/logout' && method === 'POST') {
        const tok = getShopTokenFromRequest(request);
        if (tok && env.ADMIN_KV) {
          const sessKey = 'shop_sess:' + tok;
          let sess = null;
          try { sess = await env.ADMIN_KV.get(sessKey, 'json'); } catch (_) {}
          await env.ADMIN_KV.delete(sessKey);
          if (sess && sess.kode_warung) {
            revokeShopSockets(env, sess.kode_warung, sess.peran, sess.nama, ctx);
          }
        }
        return json({ ok: true });
      }

      // CREATE / CHECK LICENSE BY OTP (D1)
      if (path === '/api/license/create-by-otp' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const email = String(body?.email || '').trim().toLowerCase();
        const namaWarung = String(body?.namaWarung || body?.nama_warung || body?.nama_toko || body?.nama || 'WarungKu').trim().slice(0, 80) || 'WarungKu';
        const pinBos = String(body?.pinBos || body?.pin_bos || '').trim();
        const otpSession = body?.otpSession;
        const otpPeranTujuan = String(body?.peranTujuan || body?.peran || 'bos').trim().toLowerCase();
        if (otpPeranTujuan !== 'bos') {
          return json({ ok: false, error: 'OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.' }, 403);
        }
        const peranTujuan = 'bos';

        if (!email) return json({ ok: false, error: 'Email wajib diisi.' }, 400);
        const verified = await verifyOtpOwnerSession(env, otpSession, email, false);
        if (!verified) {
          return json({ ok: false, error: 'Sesi OTP tidak valid atau email tidak cocok.' }, 403);
        }
        const consumeOtp = async () => {
          const tok = String((otpSession && otpSession.otpToken) || '').trim();
          if (tok && env.ADMIN_KV) await env.ADMIN_KV.delete('otp_verified:' + tok);
        };

        const kodePilih = String(body?.kodePilih || body?.kode_warung || '').trim().toUpperCase();
        const existingList = await findLicensesByEmail(env, email);
        if (kodePilih) {
          const chosen = existingList.find(l => String(l.kode_warung || '').trim().toUpperCase() === kodePilih);
          if (!chosen) {
            return json({ ok: false, error: 'Email ini tidak terdaftar sebagai pemilik kedai tersebut.' }, 403);
          }
          await consumeOtp();
          const chosenKode = String(chosen.kode_warung || '').trim().toUpperCase();
          const tzChosen = await getShopTimezone(env, chosenKode);
          const billingOnlyOtp = !canSetupLicenseServer(chosen, tzChosen);
          await deleteMatchingShopSessions(env, chosenKode, 'bos', 'BOS', ctx);
          const token = await createShopSession(env, {
            kode_warung: chosenKode,
            peran: 'bos',
            nama: 'BOS',
            billing_only: billingOnlyOtp,
          });
          const coreSettingsChosen = await loadCoreShopSettings(env, chosenKode);
          return json({
            ok: true,
            sudahAda: true,
            token,
            peran: 'bos',
            ...(billingOnlyOtp ? { billingOnly: true, expired: true } : {}),
            settings: coreSettingsChosen,
            warung: sanitizeLicense(chosen),
          });
        }
        if (existingList.length > 1) {
          return json({
            ok: true,
            sudahAda: true,
            pilihKedai: true,
            kedais: existingList.map(sanitizeLicense),
          });
        }
        if (existingList.length === 1) {
          await consumeOtp();
          const existing = existingList[0];
          const existingKode = String(existing.kode_warung || '').trim().toUpperCase();
          const tzExisting = await getShopTimezone(env, existingKode);
          const billingOnlyOtp = !canSetupLicenseServer(existing, tzExisting);
          await deleteMatchingShopSessions(env, existingKode, 'bos', 'BOS', ctx);
          const token = await createShopSession(env, {
            kode_warung: existingKode,
            peran: 'bos',
            nama: 'BOS',
            billing_only: billingOnlyOtp,
          });
          const coreSettingsExisting = await loadCoreShopSettings(env, existingKode);
          return json({
            ok: true,
            sudahAda: true,
            token,
            peran: 'bos',
            ...(billingOnlyOtp ? { billingOnly: true, expired: true } : {}),
            settings: coreSettingsExisting,
            warung: sanitizeLicense(existing),
          });
        }

        if (!/^\d{6}$/.test(pinBos)) {
          const langDaftar = resolveRequestLang(request, body, reqLang);
          const msgPinDaftar = {
            id: 'PIN Bos harus 6 angka. Contoh: 123456.',
            ms: 'PIN Bos mesti 6 digit. Contoh: 123456.',
            en: 'Bos PIN must be 6 digits. Example: 123456.',
          };
          return json({ ok: false, error: msgPinDaftar[langDaftar] || msgPinDaftar.ms }, 400);
        }
        const rawNegara = String(body?.negara || body?.kode_negara || '').trim();
        if (!rawNegara) {
          return json({ ok: false, code: 'NEGARA_REQUIRED', error: 'Pilih negara wajib (Malaysia atau Indonesia).' }, 400);
        }
        const negaraFinal = normalizeNegaraKode(rawNegara);
        if (!negaraFinal) {
          return json({ ok: false, code: 'NEGARA_INVALID', error: 'Pilihan negara hanya Malaysia (MY) atau Indonesia (ID).' }, 400);
        }
        const presetNegara = getNegaraPreset(negaraFinal);

        await consumeOtp();
        // Kode toko SELALU dibuat acak oleh server (abaikan sepenuhnya kodeBaru dari klien).
        let kodeFinal = '';
        for (let attempt = 0; attempt < 5; attempt++) {
          const candidateKode = makeKodeWarung();
          const collision = await findLicenseByKode(env, candidateKode);
          if (!collision) {
            kodeFinal = candidateKode;
            break;
          }
        }
        if (!kodeFinal) {
          return json({ ok: false, error: 'Gagal membuat kode toko unik. Silakan coba lagi.' }, 503);
        }

        const todayYmd = formatYmdInTz(new Date(), presetNegara.tz);
        const sampaiTanggal = addDaysYmd(todayYmd, 14);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        const pinBosHash = await hashPin(pinBos);
        const mataUangSignup = negaraFinal === 'ID' ? 'IDR' : 'MYR';
        const layarTokenSignup = makeLayarToken();
        const stmts = [
          env.DB.prepare(
            'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, negara, mata_uang, layar_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(rid, kodeFinal, namaWarung, email, pinBosHash, 1, sampaiTanggal, 'TRIAL', 'bulanan', '', 1, 7, 4, 4, 60, 999999, 1, 'aktif', '', negaraFinal, mataUangSignup, layarTokenSignup, now, now),
          ...buildNewShopSettingsInsertStmts(env, kodeFinal, negaraFinal, {}, now),
        ];
        try {
          await env.DB.batch(stmts);
        } catch (err) {
          if (isDuplicateConstraintError(err)) {
            return json({ ok: false, error: 'Kode toko bentrok saat menyimpan. Silakan coba daftar lagi.' }, 409);
          }
          throw err;
        }
        const created = await getD1RowById(env, 'licenses', rid);
        invalidateShopTzCache(env, kodeFinal);
        invalidateShopLicenseCache(env, kodeFinal);
        const token = await createShopSession(env, { kode_warung: kodeFinal, peran: 'bos', nama: 'BOS' });
        const coreSettingsNew = await loadCoreShopSettings(env, kodeFinal);
        return json({
          ok: true,
          sudahAda: false,
          token,
          peran: 'bos',
          negara: negaraFinal,
          settings: coreSettingsNew,
          warung: sanitizeLicense(created),
        });
      }

      // B2: CABANG (/api/cabang/*) — tiap cabang adalah kode_warung sendiri terikat email bos
      if (path === '/api/cabang/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const { emailBos, rows } = await getOwnedCabangLicenses(env, auth.kode);
        return json({
          ok: true,
          email_bos: emailBos,
          rows: rows.map(sanitizeLicense),
        });
      }
      if (path === '/api/cabang/ringkasan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const { rows } = await getOwnedCabangLicenses(env, auth.kode);
        const nowDate = new Date();
        if (rows.length <= 1) {
          return json({
            ok: true,
            multi_toko: false,
            jumlah_toko: rows.length,
            tz_fallback_default: DEFAULT_SHOP_TIMEZONE,
            currency_fallback_default: DEFAULT_SHOP_CURRENCY,
            ada_tz_fallback: false,
            ada_currency_fallback: false,
            waktu_server: nowDate.toISOString(),
            toko: [],
            total_per_mata_uang: [],
          });
        }
        const toko = await computeShopsOmzetSummaryBatch(env, rows, nowDate);
        const totalPerMataUang = groupCabangTotalsByCurrency(toko);
        return json({
          ok: true,
          multi_toko: true,
          jumlah_toko: toko.length,
          tz_fallback_default: DEFAULT_SHOP_TIMEZONE,
          currency_fallback_default: DEFAULT_SHOP_CURRENCY,
          ada_tz_fallback: toko.some((t) => t.tz_fallback),
          ada_currency_fallback: toko.some((t) => t.currency_fallback),
          waktu_server: nowDate.toISOString(),
          toko,
          total_per_mata_uang: totalPerMataUang,
        });
      }
      if (path === '/api/cabang/buat' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const induk = await findLicenseByKode(env, auth.kode);
        if (!induk) return json({ ok: false, error: 'Kedai induk tidak ditemukan.' }, 404);
        const namaCabang = String(body?.nama_cabang || body?.namaCabang || body?.nama || '').trim().slice(0, 80);
        if (!namaCabang) return json({ ok: false, error: 'Nama cabang wajib diisi.' }, 400);
        const emailCabang = String(body?.email_bos || body?.emailBos || body?.email || induk.email_pembeli || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCabang)) {
          return json({ ok: false, error: 'Email bos cabang tidak valid.' }, 400);
        }

        const rawTierCabang = body?.tier ?? body?.paket_cabang ?? body?.paket ?? '';
        let tierCabang = 'RM 29';
        if (String(rawTierCabang || '').trim()) {
          const rawUpper = String(rawTierCabang).trim().toUpperCase();
          if (rawUpper === 'TRIAL') {
            return json({ ok: false, error: 'Paket cabang harus RM 29, RM 59, atau RM 99.' }, 400);
          }
          tierCabang = normalizeTier(rawTierCabang, '');
          if (tierCabang !== 'RM 29' && tierCabang !== 'RM 59' && tierCabang !== 'RM 99') {
            return json({ ok: false, error: 'Paket cabang harus RM 29, RM 59, atau RM 99.' }, 400);
          }
        }
        const periodeCabang = body?.periode ? normalizePeriode(body.periode) : 'bulanan';

        const rawNegaraCabang = String(body?.negara || body?.kode_negara || '').trim();
        if (rawNegaraCabang && !normalizeNegaraKode(rawNegaraCabang)) {
          return json({ ok: false, error: 'Pilihan negara hanya Malaysia (MY) atau Indonesia (ID).' }, 400);
        }
        const explicitNegaraCabang = normalizeNegaraKode(rawNegaraCabang);

        let kodeBaru = '';
        for (let attempt = 0; attempt < 5; attempt++) {
          const candidateCabang = makeKodeWarung();
          const hit = await findLicenseByKode(env, candidateCabang);
          if (!hit) {
            kodeBaru = candidateCabang;
            break;
          }
        }
        if (!kodeBaru) {
          return json({ ok: false, error: 'Gagal membuat kode cabang unik. Silakan coba lagi.' }, 503);
        }
        const qCabang = getQuotaForTier(tierCabang, kodeBaru);
        const katalogCabang = qCabang.katalog !== undefined ? qCabang.katalog : 0;
        const hargaBulanan = getCabangPriceRm(tierCabang, 'bulanan');
        const hargaTahunan = getCabangPriceRm(tierCabang, 'tahunan');
        const now = new Date().toISOString();
        const licId = makeRowIdSafe();

        const [dapursInduk, menusInduk, pajakInduk, parentNegaraInfo, parentMuRow, parentTzRow] = await Promise.all([
          d1All(env, 'dapurs', 'SELECT * FROM dapurs WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          getShopNegara(env, auth.kode),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mata_uang_' + auth.kode]),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['tz_' + auth.kode]),
        ]);

        const negaraInduk = String(parentNegaraInfo.negara || '').trim().toUpperCase();
        const negaraCabang = String(explicitNegaraCabang || negaraInduk || '').trim().toUpperCase();
        if (!negaraCabang || (negaraCabang !== 'ID' && negaraCabang !== 'MY')) {
          return json({
            ok: false,
            code: 'NEGARA_REQUIRED',
            error: 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).',
          }, 400);
        }
        const lintasNegara = Boolean(negaraInduk && negaraCabang !== negaraInduk);
        const peringatanLintasNegara = 'Negara cabang (' + negaraCabang + ') berbeda dari induk (' + negaraInduk + '). Harga dan modal menu TIDAK disalin mentah antar mata uang (diatur ke 0) — wajib isi ulang semua harga di cabang baru sebelum dijual.';
        const konfirmasiLintasNegara = body?.konfirmasi_lintas_negara === true || body?.konfirmasi_harga_cabang === true;
        if (lintasNegara && !konfirmasiLintasNegara) {
          return json({
            ok: false,
            code: 'CABANG_LINTAS_NEGARA_PERLU_KONFIRMASI',
            lintas_negara: true,
            negara_induk: negaraInduk,
            negara_cabang: negaraCabang,
            harga_disalin: false,
            peringatan: peringatanLintasNegara,
            error: peringatanLintasNegara,
          }, 400);
        }
        const cabangOverrides = {};
        let pajakDisalin = false;
        if (!explicitNegaraCabang) {
          const parsedParentMu = parseCurrencyFromSettingRow(parentMuRow);
          if (parsedParentMu && parsedParentMu.simbol) {
            cabangOverrides.mata_uang = { simbol: parsedParentMu.simbol, sen: parsedParentMu.sen };
          }
          if (parentTzRow && parentTzRow.value) {
            const parsedParentTz = parseJsonSafe(parentTzRow.value, null);
            if (parsedParentTz && parsedParentTz.tz) {
              cabangOverrides.tz = { tz: normalizeTimezone(parsedParentTz.tz) };
            }
          }
          if (pajakInduk && pajakInduk.value) {
            const parsedParentPajak = parseJsonSafe(pajakInduk.value, null);
            if (parsedParentPajak) {
              cabangOverrides.pajak = parsedParentPajak;
              pajakDisalin = true;
            }
          }
        }

        const mataUangCabang = negaraCabang === 'ID' ? 'IDR' : 'MYR';
        const layarTokenCabang = makeLayarToken();
        const stmts = [
          env.DB.prepare(
            'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, negara, mata_uang, layar_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(licId, kodeBaru, namaCabang, emailCabang, '', 0, '', tierCabang, periodeCabang, '', qCabang.max_kasir, qCabang.max_pelayan, qCabang.max_dapur, qCabang.max_staf_dapur, qCabang.max_meja, qCabang.max_menu, katalogCabang, 'setup', auth.kode, negaraCabang, mataUangCabang, layarTokenCabang, now, now),
        ];

        const dapurIdMap = new Map();
        const dapurNameMap = new Map();
        for (const d of dapursInduk) {
          const newDid = makeRowIdSafe();
          const dNama = String(d.nama || '').trim();
          if (d.id) dapurIdMap.set(String(d.id), newDid);
          if (dNama) dapurNameMap.set(dNama.toLowerCase(), newDid);
          stmts.push(
            env.DB.prepare('INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
              .bind(newDid, kodeBaru, dNama, now, now)
          );
        }
        for (const m of menusInduk) {
          const hargaCabang = lintasNegara ? 0 : Math.round(Number(m.harga) || 0);
          const modalCabang = lintasNegara ? 0 : Math.max(0, Math.round(Number(m.modal) || 0));
          const oldDid = String(m.dapur_id || '').trim();
          const oldDNama = String(m.dapur || '').trim().toLowerCase();
          const mappedDid = (oldDid && dapurIdMap.get(oldDid)) || (oldDNama && dapurNameMap.get(oldDNama)) || '';
          stmts.push(
            env.DB.prepare(
              'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, dapur_id, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe(),
              kodeBaru,
              String(m.nama || '').trim(),
              hargaCabang,
              modalCabang,
              '',
              mappedDid,
              String(m.kategori || 'Makanan').trim(),
              0,
              Math.min(100, Math.max(0, Math.floor(Number(m.diskon) || 0))),
              String(m.foto_url || '').trim(),
              now,
              now
            )
          );
        }
        for (let i = 1; i <= 5; i++) {
          stmts.push(
            env.DB.prepare('INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
              .bind(makeRowIdSafe(), kodeBaru, 'Meja ' + i, now, now)
          );
        }
        stmts.push(...buildNewShopSettingsInsertStmts(env, kodeBaru, negaraCabang, cabangOverrides, now));

        await env.DB.batch(stmts);
        invalidateShopTzCache(env, kodeBaru);
        invalidateShopLicenseCache(env, kodeBaru);
        const created = await getD1RowById(env, 'licenses', licId);
        return json({
          ok: true,
          cabang: sanitizeLicense(created),
          negara: negaraCabang,
          negara_induk: negaraInduk,
          lintas_negara: lintasNegara,
          ...(lintasNegara ? { peringatan_harga: peringatanLintasNegara, perlu_isi_harga: true, harga_disalin: false } : { harga_disalin: true }),
          harga_bulanan: hargaBulanan,
          harga_tahunan: hargaTahunan,
          disalin: {
            dapurs: dapursInduk.length,
            menus: menusInduk.length,
            harga_menu: !lintasNegara,
            mejas: 5,
            pajak: pajakDisalin,
          },
        });
      }
      if (path === '/api/cabang/sinkron-menu/preview' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const result = await handleCabangMenuPreview(env, auth, body);
        return json(result, result.status || (result.ok ? 200 : 400));
      }
      if (path === '/api/cabang/sinkron-menu/apply' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const result = await handleCabangMenuSync(env, ctx, auth, body);
        return json(result, result.status || (result.ok ? 200 : 400));
      }

      // PIN UPDATE
      if (path === '/api/pin/update' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode || body?.kode_warung || '').trim().toUpperCase();
        const pinBaru = String(body?.pinBaru || '').trim();
        const langPinUpd = resolveRequestLang(request, body, reqLang);
        if (!kode || !/^\d{6}$/.test(pinBaru)) {
          const msgPinBosUpd = {
            id: 'PIN Bos harus 6 angka. Contoh: 123456.',
            ms: 'PIN Bos mesti 6 digit. Contoh: 123456.',
            en: 'Bos PIN must be 6 digits. Example: 123456.',
          };
          return json({ ok: false, error: msgPinBosUpd[langPinUpd] || msgPinBosUpd.ms }, 400);
        }
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Lisensi tidak ketemu: ' + kode }, 404);
        const lisId = lis.id || lis.$id;
        const existingPin = String(lis.pin_bos || '').trim();
        const ownerEmail = String(lis.email_pembeli || '').trim().toLowerCase();
        const otpSession = body?.otpSession;
        const currentPin = typeof body?.currentPin === 'string' ? body.currentPin.trim() : '';
        let authorized = false;
        if (otpSession) {
          authorized = await verifyOtpOwnerSession(env, otpSession, ownerEmail);
          if (!authorized) return json({ ok: false, error: 'Sesi OTP tidak valid atau email bukan pemilik warung ini.' }, 403);
        } else if (!existingPin) {
          authorized = true;
        } else if (currentPin && await verifyPinHash(currentPin, existingPin)) {
          authorized = true;
        } else if (getShopTokenFromRequest(request)) {
          const auth = await verifyShopSession(request, env, kode, ['bos']);
          if (auth.ok) authorized = true;
        }
        if (!authorized) return json({ ok: false, error: 'Otorisasi diperlukan: verifikasi OTP email pemilik.' }, 401);
        const now = new Date().toISOString();
        const pinBaruHash = await hashPin(pinBaru);
        await d1Run(env, 'UPDATE licenses SET pin_bos = ?, updated_at = ? WHERE id = ?', [pinBaruHash, now, lisId]);
        if (env.ADMIN_KV) {
          try { await env.ADMIN_KV.delete('pin_rl_shop:' + kode + ':bos'); } catch (_) {}
        }
        invalidateShopLicenseCache(env, kode);
        const token = await createShopSession(env, { kode_warung: kode, peran: 'bos', nama: 'BOS' });
        return json({ ok: true, kode, token });
      }

      // LAPOR MASALAH BOS-ONLY (OPSI B: RIWAYAT TEKS DI D1, TANPA R2 / TANPA FOTO)
      if (path === '/api/lapor/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const langLapor = resolveRequestLang(request, body, reqLang);
        const jenis = String(body?.jenis || '').trim().slice(0, 60);
        const isi = String(body?.isi || '').trim().slice(0, 2000);
        const errorTerakhir = String(body?.error_terakhir || '').trim().slice(0, 500);
        if (!jenis || !isi) {
          const msgWajib = {
            id: 'Pilih jenis masalah dan isi deskripsi dulu.',
            ms: 'Pilih jenis masalah dan isi penerangan dahulu.',
            en: 'Select a problem type and fill in the description first.',
          };
          return json({ ok: false, error: msgWajib[langLapor] || msgWajib.ms }, 400);
        }
        await env.DB.prepare(
          'CREATE TABLE IF NOT EXISTS lapor_masalah (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, jenis TEXT NOT NULL, isi TEXT NOT NULL, error_terakhir TEXT DEFAULT \'\', bahasa TEXT DEFAULT \'ms\', status TEXT DEFAULT \'tercatat\', created_at TEXT NOT NULL)'
        ).run();
        const randHex = bytesToHex(crypto.getRandomValues(new Uint8Array(3))).toUpperCase();
        const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const rid = 'LP-' + dateTag + '-' + randHex;
        const nowIso = new Date().toISOString();
        await d1Run(
          env,
          'INSERT INTO lapor_masalah (id, kedai, jenis, isi, error_terakhir, bahasa, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, auth.kode, jenis, isi, errorTerakhir, langLapor, 'tercatat', nowIso]
        );
        return json({
          ok: true,
          id: rid,
          report: { id: rid, kedai: auth.kode, jenis, isi, error_terakhir: errorTerakhir, bahasa: langLapor, status: 'tercatat', created_at: nowIso }
        });
      }
      if (path === '/api/lapor/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await env.DB.prepare(
          'CREATE TABLE IF NOT EXISTS lapor_masalah (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, jenis TEXT NOT NULL, isi TEXT NOT NULL, error_terakhir TEXT DEFAULT \'\', bahasa TEXT DEFAULT \'ms\', status TEXT DEFAULT \'tercatat\', created_at TEXT NOT NULL)'
        ).run();
        const rows = await d1All(
          env,
          'lapor_masalah',
          'SELECT id, kedai, jenis, isi, error_terakhir, bahasa, status, created_at FROM lapor_masalah WHERE kedai = ? ORDER BY created_at DESC LIMIT 30',
          [auth.kode]
        );
        return json({ ok: true, rows: rows || [] });
      }

      // STAF PROXY (/api/staf/*)
      if (path === '/api/staf/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ?', [auth.kode]);
        return json({ ok: true, rows: rows.map((r) => sanitizeStaf(r, { includeKomisi: auth.role === 'bos' })) });
      }
      if (path === '/api/staf/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        const peran = String(raw?.peran || '').trim();
        const pin = String(raw?.pin || '').trim();
        const dapur = String(raw?.dapur || '').trim();
        const komisiCheck = normalizeKomisiPersen(raw?.komisi_persen);
        if (!komisiCheck.ok) return json({ ok: false, error: komisiCheck.error }, 400);
        const komisiPersen = komisiCheck.value;
        if (!nama || !peran) return json({ ok: false, error: 'Nama dan peran staf wajib diisi.' }, 400);
        if (!/^\d{4}$/.test(pin)) {
          const langStaf = resolveRequestLang(request, body, reqLang);
          const msgPinStaf = {
            id: 'PIN Kasir harus 4 angka. Contoh: 1234.',
            ms: 'PIN Juruwang mesti 4 digit. Contoh: 1234.',
            en: 'Cashier PIN must be 4 digits. Example: 1234.',
          };
          return json({ ok: false, error: msgPinStaf[langStaf] || msgPinStaf.ms }, 400);
        }
        if (peran.toLowerCase() === 'dapur' && !dapur) return json({ ok: false, error: 'Dapur staf wajib dipilih.' }, 400);

        const [lis, existing, tz] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          d1All(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ?', [auth.kode]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lis, tz)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah staf baru.' }, 403);
        }
        const pLower = peran.toLowerCase();
        const quotaJenisStaf = pLower === 'dapur' ? 'staf_dapur' : pLower;
        if (quotaJenisStaf === 'pelayan' || quotaJenisStaf === 'kasir' || quotaJenisStaf === 'staf_dapur') {
          const curCount = existing.filter((s) => String(s.peran || '').trim().toLowerCase() === pLower).length;
          const qCheck = checkQuotaLimit(lis, quotaJenisStaf, curCount, 1);
          if (!qCheck.ok) {
            return json({
              ok: false,
              quotaFull: true,
              kode: qCheck.kode,
              jenis: qCheck.jenis,
              batas: qCheck.batas,
              terpakai: qCheck.terpakai,
              error: 'Kuota ' + peran + ' penuh (' + qCheck.terpakai + '/' + qCheck.batas + '). Silakan tambah kuota.',
            }, 403);
          }
        }

        const rid = makeRowIdSafe(body?.rowId);
        const now = new Date().toISOString();
        const pinHash = await hashPin(pin);
        try {
          await d1Run(
            env,
            'INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, komisi_persen, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, auth.kode, nama, peran, pinHash, dapur, komisiPersen, now, now]
          );
        } catch (err) {
          if (isDuplicateConstraintError(err)) {
            return json({ ok: true, duplicateIgnored: true, row: sanitizeStaf({ $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama, peran, pin: pinHash, dapur, komisi_persen: komisiPersen }, { includeKomisi: true }) });
          }
          throw err;
        }
        const created = await getD1RowById(env, 'stafs', rid);
        const safeCreatedForBos = sanitizeStaf(created, { includeKomisi: true });
        broadcastToKedai(env, ctx, auth.kode, 'staf_created', sanitizeStaf(created), ALL_SHOP_ROLES);
        return json({ ok: true, row: safeCreatedForBos });
      }
      if (path === '/api/staf/update' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id staf wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'stafs', id);
        if (!existing) return json({ ok: false, error: 'Staf tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const patch = {};
        if (raw.nama !== undefined) patch.nama = String(raw.nama).trim();
        if (raw.dapur !== undefined) patch.dapur = String(raw.dapur).trim();
        if (raw.komisi_persen !== undefined) {
          const kc = normalizeKomisiPersen(raw.komisi_persen);
          if (!kc.ok) return json({ ok: false, error: kc.error }, 400);
          patch.komisi_persen = kc.value;
        }
        if (raw.pin !== undefined && String(raw.pin).trim()) {
          const p = String(raw.pin).trim();
          if (!/^\d{4}$/.test(p)) {
            const langStafUpd = resolveRequestLang(request, body, reqLang);
            const msgPinStafUpd = {
              id: 'PIN Kasir harus 4 angka. Contoh: 1234.',
              ms: 'PIN Juruwang mesti 4 digit. Contoh: 1234.',
              en: 'Cashier PIN must be 4 digits. Example: 1234.',
            };
            return json({ ok: false, error: msgPinStafUpd[langStafUpd] || msgPinStafUpd.ms }, 400);
          }
          patch.pin = await hashPin(p);
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada data yang diubah.' }, 400);
        const now = new Date().toISOString();
        const cols = Object.keys(patch);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = [...cols.map(c => patch[c]), now, id];
        await d1Run(env, 'UPDATE stafs SET ' + sets.join(', ') + ' WHERE id = ?', vals);
        const updated = await getD1RowById(env, 'stafs', id);
        const safeUpdatedForBos = sanitizeStaf(updated, { includeKomisi: true });
        broadcastToKedai(env, ctx, auth.kode, 'staf_updated', sanitizeStaf(updated), ALL_SHOP_ROLES);
        return json({ ok: true, row: safeUpdatedForBos });
      }
      if (path === '/api/staf/delete' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'stafs', id);
        if (!existing) return json({ ok: false, error: 'Staf tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await d1Run(env, 'DELETE FROM stafs WHERE id = ?', [id]);
        broadcastToKedai(env, ctx, auth.kode, 'staf_deleted', { id }, ALL_SHOP_ROLES);
        return json({ ok: true });
      }

      // DAPUR PROXY (/api/dapur/*)
      if (path === '/api/dapur/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'dapurs', 'SELECT * FROM dapurs WHERE kedai = ?', [auth.kode]);
        return json({ ok: true, rows });
      }
      if (path === '/api/dapur/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisDapur, existingDapurs, tzDapur] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          d1All(env, 'dapurs', 'SELECT id FROM dapurs WHERE kedai = ?', [auth.kode]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lisDapur, tzDapur)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah dapur baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama dapur wajib diisi.' }, 400);
        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingDapur = await getD1RowById(env, 'dapurs', rid);
          if (existingDapur) return json({ ok: true, duplicateIgnored: true, row: existingDapur });
        }
        const qDapur = checkQuotaLimit(lisDapur, 'dapur', existingDapurs.length, 1);
        if (!qDapur.ok) {
          const dLang = String(body?.bahasa || raw?.bahasa || 'id').trim().toLowerCase();
          const friendlyQuotaMsg = dLang === 'en'
            ? 'Your plan kitchen limit is full. Add a kitchen add-on first to add another kitchen.'
            : (dLang === 'ms'
              ? 'Had dapur pada pakej anda sudah penuh. Tambah pakej dapur dulu untuk menambah dapur baharu.'
              : 'Batas dapur pada paketmu sudah penuh. Tambah paket dapur dulu untuk menambah dapur baru.');
          return json({
            ok: false,
            quotaFull: true,
            kode: qDapur.kode,
            jenis: qDapur.jenis,
            batas: qDapur.batas,
            terpakai: qDapur.terpakai,
            error: friendlyQuotaMsg,
          }, 403);
        }
        const now = new Date().toISOString();
        try {
          await d1Run(env, 'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, auth.kode, nama, now, now]);
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama } });
          throw err;
        }
        const created = await getD1RowById(env, 'dapurs', rid);
        broadcastToKedai(env, ctx, auth.kode, 'dapur_created', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }
      if (path === '/api/dapur/update' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'dapurs', id);
        if (!existing) return json({ ok: false, error: 'Dapur tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const nama = String(raw.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama dapur wajib diisi.' }, 400);
        const now = new Date().toISOString();
        await d1Run(env, 'UPDATE dapurs SET nama = ?, updated_at = ? WHERE id = ?', [nama, now, id]);
        const updated = await getD1RowById(env, 'dapurs', id);
        broadcastToKedai(env, ctx, auth.kode, 'dapur_updated', updated, ALL_SHOP_ROLES);
        return json({ ok: true, row: updated });
      }
      if (path === '/api/dapur/delete' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'dapurs', id);
        if (!existing) return json({ ok: false, error: 'Dapur tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await d1Run(env, 'DELETE FROM dapurs WHERE id = ?', [id]);
        broadcastToKedai(env, ctx, auth.kode, 'dapur_deleted', { id }, ALL_SHOP_ROLES);
        return json({ ok: true });
      }

      // MEJA PROXY (/api/meja/*)
      if (path === '/api/meja/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'mejas', 'SELECT * FROM mejas WHERE kedai = ?', [auth.kode]);
        if (body?.include_occupied) {
          const occRows = await d1All(
            env,
            'orders',
            "SELECT DISTINCT meja FROM orders WHERE kedai = ? AND status NOT IN ('selesai', 'batal') AND TRIM(COALESCE(meja, '')) != ''",
            [auth.kode]
          );
          const occupied = Array.from(new Set(occRows.map((r) => String(r.meja || '').trim()).filter(Boolean)));
          return json({ ok: true, rows, occupied });
        }
        return json({ ok: true, rows });
      }
      if (path === '/api/meja/status' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [mejaRows, activeOrderRows] = await Promise.all([
          d1All(env, 'mejas', 'SELECT nama FROM mejas WHERE kedai = ? ORDER BY nama ASC', [auth.kode]),
          d1All(
            env,
            'orders',
            "SELECT meja, status, no_antrian, items FROM orders WHERE kedai = ? AND status NOT IN ('selesai', 'batal') AND TRIM(COALESCE(meja, '')) != ''",
            [auth.kode]
          ),
        ]);
        const activeByMeja = new Map();
        for (const r of activeOrderRows) {
          const mejaKey = String(r.meja || '').trim().toLowerCase();
          if (!mejaKey) continue;
          if (!activeByMeja.has(mejaKey)) activeByMeja.set(mejaKey, new Set());
          const noAnt = String(r.no_antrian || '').trim();
          if (noAnt) {
            activeByMeja.get(mejaKey).add(noAnt);
          } else {
            const meta = parseOrderMetaServer(r.items);
            const gLabel = String(meta.g || '').trim();
            activeByMeja.get(mejaKey).add(gLabel ? ('#' + gLabel.slice(0, 6)) : String(r.status || 'aktif'));
          }
        }
        const rows = mejaRows
          .map((m) => String(m.nama || '').trim())
          .filter(Boolean)
          .map((nama) => {
            const setAktif = activeByMeja.get(nama.toLowerCase());
            const orderAktif = setAktif ? Array.from(setAktif) : [];
            return {
              meja: nama,
              status: orderAktif.length > 0 ? 'penuh' : 'kosong',
              orderAktif,
            };
          });
        return json({ ok: true, rows });
      }
      if (path === '/api/meja/kosongkan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const mejaReq = String(body?.meja || '').trim();
        if (!mejaReq) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const activeRows = await d1All(
          env,
          'orders',
          "SELECT * FROM orders WHERE kedai = ? AND LOWER(TRIM(meja)) = LOWER(TRIM(?)) AND status NOT IN ('selesai', 'batal')",
          [auth.kode, mejaReq]
        );
        if (!activeRows.length) {
          return json({ ok: true, meja: mejaReq, closedCount: 0, orderIds: [], orderAktif: [], message: 'Meja sudah kosong.' });
        }
        const getLabel = (r) => {
          const noAnt = String(r.no_antrian || '').trim();
          if (noAnt) return noAnt;
          const meta = parseOrderMetaServer(r.items);
          const gLabel = String(meta.g || '').trim();
          if (gLabel) return '#' + gLabel.slice(0, 6);
          return '#' + String(r.id || '').slice(-4);
        };
        const orderAktifLabels = Array.from(new Set(activeRows.map(getLabel).filter(Boolean)));
        const belumDiantarRows = activeRows.filter((r) => String(r.status || '').trim().toLowerCase() !== 'antar');
        const belumDiantarLabels = Array.from(new Set(belumDiantarRows.map(getLabel).filter(Boolean)));
        const konfirmasi = Boolean(body?.konfirmasi);
        if (!konfirmasi && belumDiantarRows.length > 0) {
          return json({
            ok: false,
            needsConfirm: true,
            meja: mejaReq,
            count: activeRows.length,
            orderAktif: orderAktifLabels,
            belumDiantar: belumDiantarLabels,
            message: mejaReq + ' masih ada order ' + belumDiantarLabels.join(', ') + ' yang belum diantar. Yakin kosongkan?',
          }, 409);
        }
        const now = new Date().toISOString();
        const updStmts = activeRows.map((r) =>
          env.DB.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind('selesai', now, r.id, auth.kode)
        );
        await env.DB.batch(updStmts);
        const orderIds = activeRows.map((r) => r.id);
        for (const r of activeRows) {
          broadcastToKedai(env, ctx, auth.kode, 'order_updated', { ...r, $id: r.id, status: 'selesai', updated_at: now, $updatedAt: now }, ALL_SHOP_ROLES);
        }
        broadcastLayarQueueUpdate(env, ctx, auth.kode, activeRows.map((r) => r.no_antrian));
        return json({ ok: true, meja: mejaReq, closedCount: activeRows.length, orderIds, orderAktif: orderAktifLabels });
      }
      if (path === '/api/meja/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMeja, existingMejas, tzMeja] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          d1All(env, 'mejas', 'SELECT id FROM mejas WHERE kedai = ?', [auth.kode]),
          getShopTimezone(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lisMeja, tzMeja)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah meja baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingMeja = await getD1RowById(env, 'mejas', rid);
          if (existingMeja) return json({ ok: true, duplicateIgnored: true, row: existingMeja });
        }
        const qMeja = checkQuotaLimit(lisMeja, 'meja', existingMejas.length, 1);
        if (!qMeja.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qMeja.kode,
            jenis: qMeja.jenis,
            batas: qMeja.batas,
            terpakai: qMeja.terpakai,
            error: qMeja.error,
          }, 403);
        }
        const now = new Date().toISOString();
        try {
          await d1Run(env, 'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, auth.kode, nama, now, now]);
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama } });
          throw err;
        }
        const created = await getD1RowById(env, 'mejas', rid);
        broadcastToKedai(env, ctx, auth.kode, 'meja_created', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }
      if (path === '/api/meja/update' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'mejas', id);
        if (!existing) return json({ ok: false, error: 'Meja tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        const nama = String(raw.nama || '').trim();
        if (!nama) return json({ ok: false, error: 'Nama meja wajib diisi.' }, 400);
        const now = new Date().toISOString();
        await d1Run(env, 'UPDATE mejas SET nama = ?, updated_at = ? WHERE id = ?', [nama, now, id]);
        const updated = await getD1RowById(env, 'mejas', id);
        broadcastToKedai(env, ctx, auth.kode, 'meja_updated', updated, ALL_SHOP_ROLES);
        return json({ ok: true, row: updated });
      }
      if (path === '/api/meja/delete' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'mejas', id);
        if (!existing) return json({ ok: false, error: 'Meja tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await d1Run(env, 'DELETE FROM mejas WHERE id = ?', [id]);
        broadcastToKedai(env, ctx, auth.kode, 'meja_deleted', { id }, ALL_SHOP_ROLES);
        return json({ ok: true });
      }

      // MENU PROXY (/api/menu/*)
      if (path === '/api/menu/versi' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur'], { cacheLicense: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const serverVersi = await getShopMenuVersion(env, auth.kode);
        const rawClientVersi = body?.versi_menu !== undefined ? body.versi_menu : body?.versi;
        const clientVersi = parseInt(String(rawClientVersi ?? ''), 10);
        const hasValidClient = Number.isFinite(clientVersi) && clientVersi >= 1;
        const berubah = !hasValidClient || clientVersi !== serverVersi;
        return json({ ok: true, versi_menu: serverVersi, berubah });
      }
      if (path === '/api/menu/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        if (auth.isKatalog) {
          await ensurePaketGSchema(env);
          const [rawRows, versiMenu, dapurById] = await Promise.all([
            d1All(
              env,
              'menus',
              'SELECT id, kedai, nama, harga, dapur, dapur_id, kategori, diskon, foto_url, cara_stok, ditandai_habis, stok, tampil_sisa_katalog, created_at, updated_at FROM menus WHERE kedai = ?',
              [auth.kode]
            ),
            getShopMenuVersion(env, auth.kode),
            loadDapurNameMap(env, auth.kode).catch(() => new Map()),
          ]);
          const enrichedKat = rawRows.map((m) => attachLiveDapurToMenu(m, dapurById));
          const hasResepKat = enrichedKat.some((m) => m && m.cara_stok === 'resep');
          let katInfoMap = new Map();
          if (hasResepKat) {
            const [allRincian, allBahan] = await Promise.all([
              d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
              d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
            ]);
            katInfoMap = hitungInfoResepMenu(enrichedKat, allRincian, allBahan);
          }
          const rows = enrichedKat.map((m) => maskMenuForRole(m, 'katalog', katInfoMap.get(m.id) || null));
          return json({ ok: true, rows, versi_menu: versiMenu });
        }
        await ensurePaketGSchema(env);
        const [rawShopRows, versiMenu, dapurById] = await Promise.all([
          d1All(
            env,
            'menus',
            'SELECT * FROM menus WHERE kedai = ?',
            [auth.kode]
          ),
          getShopMenuVersion(env, auth.kode),
          loadDapurNameMap(env, auth.kode).catch(() => new Map()),
        ]);
        const enrichedShopRows = rawShopRows.map((m) => attachLiveDapurToMenu(m, dapurById));
        const hasResepMenu = enrichedShopRows.some((m) => m && m.cara_stok === 'resep');
        let infoMap = new Map();
        if (hasResepMenu) {
          const [allRincian, allBahan] = await Promise.all([
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          infoMap = hitungInfoResepMenu(enrichedShopRows, allRincian, allBahan);
        }
        const enrichedRows = enrichedShopRows.map((m) => maskMenuForRole(m, auth.role, infoMap.get(m.id) || null));
        return json({ ok: true, rows: enrichedRows, versi_menu: versiMenu });
      }
      if (path === '/api/menu/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMenu, tzMenu] = await Promise.all([findLicenseByKode(env, auth.kode), getShopTimezone(env, auth.kode)]);
        if (!canSetupLicenseServer(lisMenu, tzMenu)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah menu baru.' }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const nama = String(raw?.nama || '').trim();
        const harga = Number(raw?.harga);
        if (!nama || !Number.isFinite(harga) || harga <= 0) return json({ ok: false, error: 'Nama dan harga (> 0) menu wajib valid.' }, 400);
        const caraStok = String(raw?.cara_stok || '').trim().toLowerCase();
        if (caraStok !== 'porsi' && caraStok !== 'resep' && caraStok !== 'tidak') {
          return json({ ok: false, error: 'cara_stok wajib bernilai porsi, resep, atau tidak.' }, 400);
        }
        const hargaInt = Math.round(harga);
        const modalInt = caraStok === 'resep' ? 0 : Math.max(0, roundUang(Number(raw?.modal) || 0));
        const reqDapurId = String(raw?.dapur_id || '').trim();
        const reqDapurNama = String(raw?.dapur || '').trim();
        const kategoriStr = String(raw?.kategori || 'Makanan').trim() || 'Makanan';
        const rawStok = raw?.stok;
        const stokInt = caraStok === 'porsi'
          ? ((rawStok !== undefined && rawStok !== null && String(rawStok).trim() !== '')
              ? Math.max(0, Math.floor(Number(rawStok) || 0))
              : 0)
          : 0;
        const diskonInt = Math.min(100, Math.max(0, Math.floor(Number(raw?.diskon) || 0)));
        const fotoStr = raw?.foto_url ? String(raw.foto_url).trim() : '';
        const rawTampilSisa = raw?.tampil_sisa_katalog;
        const reqTampilSisa = (rawTampilSisa === true || rawTampilSisa === 1 || String(rawTampilSisa) === '1' || String(rawTampilSisa).toLowerCase() === 'true') ? 1 : 0;
        if (caraStok !== 'porsi' && reqTampilSisa === 1) {
          return json({ ok: false, error: 'Saklar tampilkan sisa katalog hanya untuk menu kira porsi.' }, 400);
        }
        await ensurePaketGSchema(env);
        const tampilSisaInt = caraStok === 'porsi' ? reqTampilSisa : 0;
        const ambMenuRes = caraStok === 'porsi' ? parseOptionalAmbangMenu(raw?.ambang_menipis) : { ok: true, value: null };
        if (!ambMenuRes.ok) {
          return json({ ok: false, error: 'ambang_menipis menu harus bilangan bulat >= 0.' }, 400);
        }
        const ambMenuVal = caraStok === 'porsi' ? ambMenuRes.value : null;
        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingMenu = await getD1RowById(env, 'menus', rid);
          if (existingMenu) {
            const curVersi = await getShopMenuVersion(env, auth.kode);
            return json({ ok: true, duplicateIgnored: true, versi_menu: curVersi, row: existingMenu });
          }
        }
        const [existingMenus, existingDapurs] = await Promise.all([
          d1All(env, 'menus', 'SELECT id FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'dapurs', 'SELECT id, nama FROM dapurs WHERE kedai = ?', [auth.kode]),
        ]);
        const qMenu = checkQuotaLimit(lisMenu, 'menu', existingMenus.length, 1);
        if (!qMenu.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qMenu.kode,
            jenis: qMenu.jenis,
            batas: qMenu.batas,
            terpakai: qMenu.terpakai,
            error: qMenu.error,
          }, 403);
        }
        const now = new Date().toISOString();
        let resolvedDapurId = '';
        let resolvedDapurNama = '';
        if (reqDapurId) {
          const matchById = existingDapurs.find((d) => String(d.id) === reqDapurId);
          if (matchById) {
            resolvedDapurId = String(matchById.id);
            resolvedDapurNama = String(matchById.nama || '');
          }
        }
        if (!resolvedDapurId && reqDapurNama) {
          const matchByName = existingDapurs.find((d) => String(d.nama || '').trim().toLowerCase() === reqDapurNama.toLowerCase());
          if (matchByName) {
            resolvedDapurId = String(matchByName.id);
            resolvedDapurNama = String(matchByName.nama || '');
          }
        }
        if (!resolvedDapurId && existingDapurs.length > 0) {
          resolvedDapurId = String(existingDapurs[0].id);
          resolvedDapurNama = String(existingDapurs[0].nama || '');
        }
        if (!resolvedDapurId) {
          const qDapurFallback = checkQuotaLimit(lisMenu, 'dapur', existingDapurs.length, 1);
          if (qDapurFallback.ok) {
            const cLang = String(body?.bahasa || raw?.bahasa || 'id').trim().toLowerCase();
            resolvedDapurNama = cLang === 'en' ? 'Main Kitchen' : 'Dapur Utama';
            resolvedDapurId = makeRowIdSafe('dap_' + auth.kode.replace(/[^A-Z0-9]/g, '').slice(0, 20) + '_1');
            try {
              await d1Run(env, 'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [resolvedDapurId, auth.kode, resolvedDapurNama, now, now]);
              broadcastToKedai(env, ctx, auth.kode, 'dapur_created', { id: resolvedDapurId, $id: resolvedDapurId, kedai: auth.kode, nama: resolvedDapurNama, created_at: now, updated_at: now }, ALL_SHOP_ROLES);
            } catch (err) {
              if (!isDuplicateConstraintError(err)) throw err;
            }
          }
        }
        const dapurStr = resolvedDapurNama;
        const insertSql = 'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, dapur_id, kategori, stok, diskon, foto_url, cara_stok, tampil_sisa_katalog, ambang_menipis, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)';
        const insertVals = [rid, auth.kode, nama, hargaInt, modalInt, '', resolvedDapurId, kategoriStr, stokInt, diskonInt, fotoStr, caraStok, tampilSisaInt, ambMenuVal, '', '', now, now];
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              if (stokInt > 0) {
                const actor = getActorFromAuth(auth, 'BOS');
                const insertMenuStmt = env.DB.prepare(insertSql).bind(...insertVals);
                const psStmt = preparePergerakanStok(env, {
                  kedai: auth.kode,
                  menuId: rid,
                  jenis: 'awal',
                  qty: stokInt,
                  stokSebelum: 0,
                  stokSesudah: stokInt,
                  sebab: String(raw?.sebab ?? body?.sebab ?? '').trim(),
                  refJenis: 'menu',
                  refId: rid,
                  olehRole: actor.oleh_role,
                  olehNama: actor.oleh_nama,
                  now,
                });
                await env.DB.batch([insertMenuStmt, psStmt]);
              } else {
                await d1Run(env, insertSql, insertVals);
              }
              break;
            } catch (insErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, insErr, insertSql, 'menus')) continue;
              throw insErr;
            }
          }
        } catch (err) {
          if (isDuplicateConstraintError(err)) {
            const curVersi = await getShopMenuVersion(env, auth.kode);
            return json({ ok: true, duplicateIgnored: true, versi_menu: curVersi, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, nama, harga: hargaInt, modal: modalInt, dapur: dapurStr, kategori: kategoriStr, stok: stokInt, diskon: diskonInt, foto_url: fotoStr, cara_stok: caraStok, tampil_sisa_katalog: tampilSisaInt, ditandai_habis: 0, ditandai_habis_oleh: '', ditandai_habis_pada: '' } });
          }
          throw err;
        }
        const [rawCreated, versiMenu, dapurByIdCreate] = await Promise.all([
          getD1RowById(env, 'menus', rid),
          bumpShopMenuVersion(env, auth.kode),
          loadDapurNameMap(env, auth.kode).catch(() => new Map()),
        ]);
        const created = attachLiveDapurToMenu(rawCreated, dapurByIdCreate);
        const createInfo = caraStok === 'resep'
          ? {
              dari_bahan: false,
              cukup_porsi: null,
              pembatas: [],
              berbagi: false,
              berbagi_bahan: [],
              modal_otomatis: true,
              modal_lengkap: false,
              modal_resep: null,
              modal_bahan_kurang: [],
              modal_belum_ada_resep: true,
            }
          : null;
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_created', created, { info: createInfo, versiMenu });
        return json({ ok: true, row: maskMenuForRole(created, auth.role, createInfo), versi_menu: versiMenu });
      }
      if (path === '/api/menu/habis' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || body?.id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        if (body?.habis === undefined || body?.habis === null) {
          return json({ ok: false, error: 'Parameter habis wajib diisi (true/false).' }, 400);
        }
        const nextHabis = (body.habis === true || body.habis === 1 || String(body.habis) === '1' || String(body.habis).toLowerCase() === 'true') ? 1 : 0;
        const existing = await d1First(
          env,
          'menus',
          'SELECT id, kedai, nama, stok, cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada FROM menus WHERE id = ? LIMIT 1',
          [menuId]
        );
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const oldHabis = Number(existing.ditandai_habis) === 1 ? 1 : 0;
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, auth.role === 'bos' ? 'BOS' : (auth.role === 'kasir' ? 'Kasir' : 'Dapur'));
        const actorNama = String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const aksi = nextHabis === 1 ? 'TANDAI_HABIS' : 'BUKA_HABIS';
        const labelAksi = nextHabis === 1 ? 'Tandai habis' : 'Buka lagi';
        const detail = (existing.nama || menuId) + ' • ' + labelAksi + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        const logId = makeRowIdSafe();
        const updSql = 'UPDATE menus SET ditandai_habis = ?, ditandai_habis_oleh = ?, ditandai_habis_pada = ?, updated_at = ? WHERE id = ? AND kedai = ?';
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const updStmt = env.DB.prepare(updSql).bind(nextHabis, actorNama, now, now, menuId, auth.kode);
            const logStmt = env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              logId,
              auth.kode,
              aksi,
              detail.slice(0, 250),
              olehStr,
              oldHabis === 1 ? 'habis' : 'tersedia',
              nextHabis === 1 ? 'habis' : 'tersedia',
              now,
              now
            );
            await env.DB.batch([updStmt, logStmt]);
            break;
          } catch (updErr) {
            if (attempt === 0 && await tryAutoAddMissingColumns(env, updErr, updSql, 'menus')) continue;
            throw updErr;
          }
        }
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        let infoHabis = null;
        if (updated && String(updated.cara_stok || '').trim().toLowerCase() === 'resep') {
          const [allM, allR, allB] = await Promise.all([
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          infoHabis = hitungInfoResepMenu(allM, allR, allB).get(menuId) || null;
        }
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { info: infoHabis, versiMenu });
        return json({ ok: true, row: maskMenuForRole(updated, auth.role, infoHabis), versi_menu: versiMenu });
      }
      if (path === '/api/menu/update' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id menu wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'menus', id);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        if (auth.role !== 'bos' && raw.stok !== undefined) {
          return json({ ok: false, error: 'Akses ditolak: hanya pemilik (bos) yang boleh mengubah stok menu.' }, 403);
        }
        const patch = {};
        if (auth.role === 'bos') {
          if (raw.nama !== undefined && String(raw.nama).trim()) patch.nama = String(raw.nama).trim();
          if (raw.harga !== undefined && Number.isFinite(Number(raw.harga)) && Number(raw.harga) > 0) patch.harga = Math.round(Number(raw.harga));
          if (raw.modal !== undefined && Number.isFinite(Number(raw.modal)) && Number(raw.modal) >= 0 && String(existing.cara_stok || '').trim().toLowerCase() !== 'resep') {
            patch.modal = roundUang(Number(raw.modal));
          }
          if (raw.dapur_id !== undefined || raw.dapur !== undefined) {
            await ensurePaketGSchema(env);
            const dapursUpd = await d1All(env, 'dapurs', 'SELECT id, nama FROM dapurs WHERE kedai = ?', [auth.kode]);
            const rawDid = String(raw.dapur_id || '').trim();
            const rawDNama = String(raw.dapur || '').trim();
            let nextDid = '';
            if (rawDid) {
              const foundById = dapursUpd.find((d) => String(d.id) === rawDid);
              if (foundById) nextDid = String(foundById.id);
            }
            if (!nextDid && rawDNama) {
              const foundByName = dapursUpd.find((d) => String(d.nama || '').trim().toLowerCase() === rawDNama.toLowerCase());
              if (foundByName) nextDid = String(foundByName.id);
            }
            if (nextDid) {
              patch.dapur_id = nextDid;
              patch.dapur = '';
            }
          }
          if (raw.kategori !== undefined) patch.kategori = String(raw.kategori).trim();
          if (raw.stok !== undefined && Number.isFinite(Number(raw.stok)) && Number(raw.stok) >= 0) patch.stok = Math.floor(Number(raw.stok));
          if (raw.diskon !== undefined && Number.isFinite(Number(raw.diskon))) patch.diskon = Math.min(100, Math.max(0, Math.floor(Number(raw.diskon))));
          if (raw.foto_url !== undefined) patch.foto_url = String(raw.foto_url).trim();
          if (raw.tampil_sisa_katalog !== undefined) {
            const curCara = normCaraStok(existing.cara_stok);
            const nextTampil = (raw.tampil_sisa_katalog === true || raw.tampil_sisa_katalog === 1 || String(raw.tampil_sisa_katalog) === '1' || String(raw.tampil_sisa_katalog).toLowerCase() === 'true') ? 1 : 0;
            if (nextTampil === 1 && curCara !== 'porsi') {
              return json({ ok: false, error: 'Saklar tampilkan sisa katalog hanya untuk menu kira porsi.' }, 400);
            }
            patch.tampil_sisa_katalog = curCara === 'porsi' ? nextTampil : 0;
          }
          if (Object.prototype.hasOwnProperty.call(raw, 'ambang_menipis')) {
            await ensurePaketGSchema(env);
            const curCaraAmb = normCaraStok(existing.cara_stok);
            if (curCaraAmb === 'porsi') {
              const ambRes = parseOptionalAmbangMenu(raw.ambang_menipis);
              if (!ambRes.ok) {
                return json({ ok: false, error: 'ambang_menipis menu harus bilangan bulat >= 0.' }, 400);
              }
              patch.ambang_menipis = ambRes.value;
            } else {
              patch.ambang_menipis = null;
            }
          }
        }
        if (!Object.keys(patch).length) return json({ ok: false, error: 'Tidak ada field valid untuk diupdate oleh peran ini.' }, 400);
        const existingCaraStok = normCaraStok(existing.cara_stok);
        const stokSebelum = Number(existing.stok) || 0;
        const delta = patch.stok !== undefined ? (Number(patch.stok) - stokSebelum) : 0;
        if (patch.stok !== undefined && delta !== 0) {
          if (existingCaraStok === 'resep') {
            return json({ ok: false, error: 'Stok menu ini mengikuti bahan dan tidak bisa diubah manual.' }, 400);
          }
          if (existingCaraStok === 'tidak') {
            return json({ ok: false, error: 'Menu ini tidak menghitung stok.' }, 400);
          }
        }
        const now = new Date().toISOString();
        const cols = Object.keys(patch);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = [...cols.map(c => patch[c]), now, id];
        if (patch.stok !== undefined && delta !== 0) {
          const actor = getActorFromAuth(auth);
          const sebab = String(raw?.sebab ?? body?.sebab ?? '').trim();
          const updSql = 'UPDATE menus SET ' + sets.join(', ') + ' WHERE id = ?';
          const psStmt = preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId: id,
            jenis: delta > 0 ? 'masuk' : 'penyesuaian',
            qty: delta,
            stokSebelum,
            stokSesudah: Number(patch.stok),
            sebab,
            refJenis: 'menu',
            refId: id,
            olehRole: actor.oleh_role,
            olehNama: actor.oleh_nama,
            now,
          });
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const updateStmt = env.DB.prepare(updSql).bind(...vals);
              await env.DB.batch([updateStmt, psStmt]);
              break;
            } catch (updErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, updErr, updSql, 'menus')) continue;
              throw updErr;
            }
          }
        } else if (patch.tampil_sisa_katalog !== undefined) {
          const updSql = 'UPDATE menus SET ' + sets.join(', ') + ' WHERE id = ?';
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await d1Run(env, updSql, vals);
              break;
            } catch (updErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, updErr, updSql, 'menus')) continue;
              throw updErr;
            }
          }
        } else {
          const { updated, versiMenu } = await applyMenuPatchForBos(env, ctx, auth, id, patch, { now });
          return json({ ok: true, row: updated, versi_menu: versiMenu });
        }
        const [rawUpdated, versiMenu, dapurByIdUpd] = await Promise.all([
          getD1RowById(env, 'menus', id),
          bumpShopMenuVersion(env, auth.kode),
          loadDapurNameMap(env, auth.kode).catch(() => new Map()),
        ]);
        const updated = attachLiveDapurToMenu(rawUpdated, dapurByIdUpd);
        let infoUpd = null;
        if (updated && String(updated.cara_stok || '').trim().toLowerCase() === 'resep') {
          const [allM, allR, allB] = await Promise.all([
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          infoUpd = hitungInfoResepMenu(allM, allR, allB).get(id) || null;
        }
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { info: infoUpd, versiMenu });
        return json({ ok: true, row: maskMenuForRole(updated, auth.role, infoUpd), versi_menu: versiMenu });
      }
      if (path === '/api/menu/delete' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'menus', id);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, id),
          env.DB.prepare('DELETE FROM menus WHERE id = ?').bind(id),
        ]);
        try {
          const opsiKey = 'menu_opsi_' + auth.kode;
          const opsiRow = await d1First(env, 'settings', 'SELECT id, value FROM settings WHERE "key" = ? LIMIT 1', [opsiKey]);
          if (opsiRow && opsiRow.value) {
            const parsedOpsi = JSON.parse(String(opsiRow.value));
            if (parsedOpsi && typeof parsedOpsi === 'object' && Object.prototype.hasOwnProperty.call(parsedOpsi, id)) {
              delete parsedOpsi[id];
              const nowDel = new Date().toISOString();
              await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE "key" = ?', [JSON.stringify(parsedOpsi), nowDel, opsiKey]);
            }
          }
        } catch (_) {}
        const versiMenu = await bumpShopMenuVersion(env, auth.kode);
        broadcastToKedai(env, ctx, auth.kode, 'menu_deleted', { id, versi_menu: versiMenu }, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, auth.kode, 'menu_deleted', { id, versi_menu: versiMenu }, [KIOSK_ROLE]);
        return json({ ok: true, versi_menu: versiMenu });
      }

      // E1: MENU CONTOH (/api/menu/contoh/*) — ditandai prefix id "contoh_"
      if (path === '/api/menu/contoh/pasang' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [lisMenu, tzMenu, currency] = await Promise.all([
          findLicenseByKode(env, auth.kode),
          getShopTimezone(env, auth.kode),
          getShopCurrency(env, auth.kode),
        ]);
        if (!canSetupLicenseServer(lisMenu, tzMenu)) {
          return json({ ok: false, error: 'Trial habis, tidak bisa menambah menu contoh.' }, 403);
        }
        const rawLang = String(body?.bahasa || 'ms').trim().toLowerCase();
        const lang = (rawLang === 'id' || rawLang === 'en') ? rawLang : 'ms';
        const isIdr = String(currency || '').toUpperCase() === 'IDR';
        const daftarContoh = {
          ms: [
            { nama: 'Nasi Goreng Kampung', hRm: 12, mRm: 6, hRp: 20000, mRp: 10000, kategori: 'Makanan' },
            { nama: 'Ayam Goreng Berempah', hRm: 14, mRm: 7, hRp: 25000, mRp: 13000, kategori: 'Makanan' },
            { nama: 'Mee Goreng Mamak', hRm: 11, mRm: 5, hRp: 18000, mRp: 9000, kategori: 'Makanan' },
            { nama: 'Teh Tarik', hRm: 4, mRm: 1, hRp: 6000, mRp: 2000, kategori: 'Minuman' },
            { nama: 'Kopi Ais', hRm: 5, mRm: 2, hRp: 15000, mRp: 7000, kategori: 'Minuman' },
            { nama: 'Air Limau Ais', hRm: 3, mRm: 1, hRp: 8000, mRp: 3000, kategori: 'Minuman' },
          ],
          id: [
            { nama: 'Nasi Goreng Spesial', hRm: 12, mRm: 6, hRp: 20000, mRp: 10000, kategori: 'Makanan' },
            { nama: 'Ayam Bakar Madu', hRm: 14, mRm: 7, hRp: 25000, mRp: 13000, kategori: 'Makanan' },
            { nama: 'Mie Goreng Jawa', hRm: 11, mRm: 5, hRp: 18000, mRp: 9000, kategori: 'Makanan' },
            { nama: 'Es Teh Manis', hRm: 3, mRm: 1, hRp: 5000, mRp: 2000, kategori: 'Minuman' },
            { nama: 'Es Kopi Susu', hRm: 5, mRm: 2, hRp: 15000, mRp: 7000, kategori: 'Minuman' },
            { nama: 'Jus Jeruk Segar', hRm: 4, mRm: 1, hRp: 10000, mRp: 4000, kategori: 'Minuman' },
          ],
          en: [
            { nama: 'Fried Rice', hRm: 12, mRm: 6, hRp: 20000, mRp: 10000, kategori: 'Food' },
            { nama: 'Crispy Fried Chicken', hRm: 14, mRm: 7, hRp: 25000, mRp: 13000, kategori: 'Food' },
            { nama: 'Stir-Fry Noodles', hRm: 11, mRm: 5, hRp: 18000, mRp: 9000, kategori: 'Food' },
            { nama: 'Milk Tea', hRm: 4, mRm: 1, hRp: 6000, mRp: 2000, kategori: 'Drinks' },
            { nama: 'Iced Coffee Latte', hRm: 5, mRm: 2, hRp: 15000, mRp: 7000, kategori: 'Drinks' },
            { nama: 'Fresh Lime Juice', hRm: 3, mRm: 1, hRp: 8000, mRp: 3000, kategori: 'Drinks' },
          ],
        }[lang];

        const [dapurs, allMenus] = await Promise.all([
          d1All(env, 'dapurs', 'SELECT * FROM dapurs WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT id FROM menus WHERE kedai = ?', [auth.kode]),
        ]);
        const now = new Date().toISOString();
        const safeKode = auth.kode.replace(/[^A-Z0-9]/g, '').slice(0, 20);
        const existingSet = new Set(
          allMenus.map(r => String(r.id || '')).filter(id => id.startsWith('contoh_'))
        );
        const toInsert = [];
        for (let i = 0; i < daftarContoh.length; i++) {
          const item = daftarContoh[i];
          const rid = makeRowIdSafe('contoh_' + safeKode + '_' + (i + 1));
          if (existingSet.has(rid)) continue;
          toInsert.push({ item, rid });
        }

        if (!toInsert.length) {
          const curVersi = await getShopMenuVersion(env, auth.kode);
          return json({ ok: true, added: 0, alreadyExists: true, versi_menu: curVersi });
        }

        const qContoh = checkQuotaLimit(lisMenu, 'menu', allMenus.length, toInsert.length);
        if (!qContoh.ok) {
          return json({
            ok: false,
            quotaFull: true,
            kode: qContoh.kode,
            jenis: qContoh.jenis,
            batas: qContoh.batas,
            terpakai: qContoh.terpakai,
            error: qContoh.error,
          }, 403);
        }

        await ensurePaketGSchema(env);
        let dapurIdContoh = dapurs.length ? String(dapurs[0].id || '').trim() : '';
        let dapurNama = dapurs.length ? String(dapurs[0].nama || '').trim() : '';
        if (!dapurIdContoh) {
          const qDapurAuto = checkQuotaLimit(lisMenu, 'dapur', dapurs.length, 1);
          if (!qDapurAuto.ok) {
            return json({
              ok: false,
              quotaFull: true,
              kode: qDapurAuto.kode,
              jenis: qDapurAuto.jenis,
              batas: qDapurAuto.batas,
              terpakai: qDapurAuto.terpakai,
              error: qDapurAuto.error,
            }, 403);
          }
          dapurNama = lang === 'en' ? 'Main Kitchen' : 'Dapur Utama';
          const dapId = makeRowIdSafe('dap_' + auth.kode.replace(/[^A-Z0-9]/g, '').slice(0, 20) + '_1');
          dapurIdContoh = dapId;
          try {
            await d1Run(env, 'INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [dapId, auth.kode, dapurNama, now, now]);
            broadcastToKedai(env, ctx, auth.kode, 'dapur_created', { id: dapId, $id: dapId, kedai: auth.kode, nama: dapurNama, created_at: now, updated_at: now }, ALL_SHOP_ROLES);
          } catch (err) {
            if (!isDuplicateConstraintError(err)) throw err;
          }
        }

        const stmts = toInsert.map(({ item, rid }) => {
          const hargaInt = isIdr ? item.hRp : item.hRm;
          const modalInt = isIdr ? item.mRp : item.mRm;
          return env.DB.prepare(
            'INSERT OR IGNORE INTO menus (id, kedai, nama, harga, modal, dapur, dapur_id, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(rid, auth.kode, item.nama, hargaInt, modalInt, '', dapurIdContoh, item.kategori, 50, 0, '', now, now);
        });

        await env.DB.batch(stmts);
        const versiMenu = await bumpShopMenuVersion(env, auth.kode);
        broadcastToKedai(env, ctx, auth.kode, 'menu_created', { contoh: true, added: stmts.length, versi_menu: versiMenu }, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, auth.kode, 'menu_created', { contoh: true, added: stmts.length, versi_menu: versiMenu }, [KIOSK_ROLE]);
        return json({ ok: true, added: stmts.length, alreadyExists: false, versi_menu: versiMenu });
      }
      if (path === '/api/menu/contoh/hapus' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const existingContoh = await d1All(env, 'menus', "SELECT id FROM menus WHERE kedai = ? AND id LIKE 'contoh_%'", [auth.kode]);
        if (!existingContoh.length) {
          const curVersi = await getShopMenuVersion(env, auth.kode);
          return json({ ok: true, deleted: 0, versi_menu: curVersi });
        }
        await env.DB.batch([
          env.DB.prepare("DELETE FROM rincian_menu WHERE kedai = ? AND menu_id LIKE 'contoh_%'").bind(auth.kode),
          env.DB.prepare("DELETE FROM menus WHERE kedai = ? AND id LIKE 'contoh_%'").bind(auth.kode),
        ]);
        try {
          const opsiKey = 'menu_opsi_' + auth.kode;
          const opsiRow = await d1First(env, 'settings', 'SELECT id, value FROM settings WHERE "key" = ? LIMIT 1', [opsiKey]);
          if (opsiRow && opsiRow.value) {
            const parsedOpsi = JSON.parse(String(opsiRow.value));
            if (parsedOpsi && typeof parsedOpsi === 'object') {
              let changed = false;
              for (const rowContoh of existingContoh) {
                if (rowContoh && rowContoh.id && Object.prototype.hasOwnProperty.call(parsedOpsi, rowContoh.id)) {
                  delete parsedOpsi[rowContoh.id];
                  changed = true;
                }
              }
              if (changed) {
                const nowDel = new Date().toISOString();
                await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE "key" = ?', [JSON.stringify(parsedOpsi), nowDel, opsiKey]);
              }
            }
          }
        } catch (_) {}
        const versiMenu = await bumpShopMenuVersion(env, auth.kode);
        broadcastToKedai(env, ctx, auth.kode, 'menu_deleted', { contoh: true, deleted: existingContoh.length, versi_menu: versiMenu }, ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, auth.kode, 'menu_deleted', { contoh: true, deleted: existingContoh.length, versi_menu: versiMenu }, [KIOSK_ROLE]);
        return json({ ok: true, deleted: existingContoh.length, versi_menu: versiMenu });
      }

      // TAHAP 4: TUKAR CARA STOK (/api/menu/tukar-cara) — khusus bos
      if (path === '/api/menu/tukar-cara' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || body?.id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const caraBaru = String(body?.cara_stok_baru || body?.cara_stok || '').trim().toLowerCase();
        if (caraBaru !== 'porsi' && caraBaru !== 'resep' && caraBaru !== 'tidak') {
          return json({ ok: false, error: 'cara_stok_baru wajib bernilai porsi, resep, atau tidak.' }, 400);
        }
        const menuRow = await getD1RowById(env, 'menus', menuId);
        if (!menuRow) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(menuRow.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const caraLama = normCaraStok(menuRow.cara_stok);
        if (caraLama === caraBaru) {
          return json({ ok: false, error: 'Cara stok menu sudah "' + caraBaru + '".' }, 400);
        }
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);

        if (caraBaru === 'resep') {
          const rawRincian = body?.rincian;
          if (!Array.isArray(rawRincian) || rawRincian.length === 0) {
            return json({ ok: false, error: 'Isi rincian dulu.' }, 400);
          }
          const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
          const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
          const seen = new Set();
          const cleanItems = [];
          for (const item of rawRincian) {
            const bId = String(item?.bahan_id || '').trim();
            if (!bId) return json({ ok: false, error: 'bahan_id pada setiap baris rincian wajib diisi.' }, 400);
            if (seen.has(bId)) return json({ ok: false, error: 'Bahan tidak boleh dobel dalam satu rincian menu.' }, 400);
            const qtyVal = parsePosReal(item?.qty);
            if (qtyVal === null) return json({ ok: false, error: 'qty rincian harus lebih dari 0.' }, 400);
            if (!bahanMap.has(bId)) {
              const otherBahan = await getD1RowById(env, 'bahan', bId);
              if (otherBahan) return json({ ok: false, error: 'Akses ditolak: bahan milik kedai lain.' }, 403);
              return json({ ok: false, error: 'Bahan tidak ditemukan di kedai ini: ' + bId }, 404);
            }
            const bObj = bahanMap.get(bId);
            const bSat = normalisasiSatuan(bObj.satuan);
            let rSat = '';
            if (item?.satuan !== undefined && String(item.satuan).trim() !== '') {
              rSat = normalisasiSatuan(item.satuan);
              if (!rSat) {
                return json({ ok: false, error: 'Satuan rincian wajib diisi.' }, 400);
              }
            } else {
              rSat = bSat;
            }
            if (!bSat || !rSat || !satuanSekeluarga(bSat, rSat)) {
              return json({ ok: false, error: 'Satuan "' + (rSat || item?.satuan || '') + '" tidak sekeluarga dengan satuan bahan "' + String(bObj.satuan || '') + '".' }, 400);
            }
            seen.add(bId);
            cleanItems.push({ bahan_id: bId, qty: qtyVal, satuan: rSat, bahan: bObj });
          }

          const stokDiabaikan = Number(menuRow.stok) || 0;
          const stmts = [
            env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, menuId),
          ];
          for (const it of cleanItems) {
            stmts.push(
              env.DB.prepare(
                'INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(makeRowIdSafe(), auth.kode, menuId, it.bahan_id, it.qty, it.satuan, now, now)
            );
          }
          const modalDetailSwap = hitungModalDariRincian(cleanItems, bahanMap);
          // Stok porsi lama dibiarkan di kolom menus.stok (tidak diubah/dihapus), saklar tampil_sisa_katalog otomatis dimatikan.
          if (modalDetailSwap.lengkap) {
            stmts.push(
              env.DB.prepare('UPDATE menus SET cara_stok = ?, tampil_sisa_katalog = ?, modal = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind('resep', 0, modalDetailSwap.modal, now, menuId, auth.kode)
            );
          } else {
            stmts.push(
              env.DB.prepare('UPDATE menus SET cara_stok = ?, tampil_sisa_katalog = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind('resep', 0, now, menuId, auth.kode)
            );
          }
          const logDetail = (menuRow.nama || menuId) + ' • tukar ' + caraLama + '→resep'
            + (caraLama === 'porsi' ? ' • stok porsi diabaikan=' + stokDiabaikan : '')
            + ' • rincian=' + cleanItems.length + ' bahan • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
          stmts.push(prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'TUKAR_CARA_STOK',
            detail: logDetail,
            oleh: olehStr,
            dari: caraLama,
            ke: 'resep',
            now,
          }));
          await env.DB.batch(stmts);
          const [updatedRow, allMenus, allRincian, versiMenu] = await Promise.all([
            getD1RowById(env, 'menus', menuId),
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            bumpShopMenuVersion(env, auth.kode),
          ]);
          const infoMap = hitungInfoResepMenu(allMenus, allRincian, allBahan);
          const info = infoMap.get(menuId) || { dari_bahan: true, cukup_porsi: 0, pembatas: [], berbagi: false, berbagi_bahan: [] };
          broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedRow, { info, versiMenu });
          return json({
            ok: true,
            menu_id: menuId,
            cara_stok: 'resep',
            tampil_sisa_katalog: 0,
            stok_diabaikan: stokDiabaikan,
            cukup_porsi: info.cukup_porsi,
            pembatas: info.pembatas,
            berbagi: info.berbagi,
            modal_otomatis: true,
            modal_lengkap: modalDetailSwap.lengkap,
            modal_resep: modalDetailSwap.lengkap ? modalDetailSwap.modal : null,
            modal_bahan_kurang: modalDetailSwap.bahan_tanpa_harga.map((x) => x.nama),
            modal: modalDetailSwap.lengkap ? modalDetailSwap.modal : Number(updatedRow?.modal || 0),
            versi_menu: versiMenu,
          });
        }

        if (caraBaru === 'tidak') {
          const stmts = [];
          if (caraLama === 'resep') {
            stmts.push(env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, menuId));
          }
          stmts.push(
            env.DB.prepare('UPDATE menus SET cara_stok = ?, tampil_sisa_katalog = ?, updated_at = ? WHERE id = ? AND kedai = ?')
              .bind('tidak', 0, now, menuId, auth.kode),
            prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'TUKAR_CARA_STOK',
              detail: (menuRow.nama || menuId) + ' • tukar ' + caraLama + '→tidak • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: caraLama,
              ke: 'tidak',
              now,
            }),
          );
          await env.DB.batch(stmts);
          const [updatedRow, versiMenu] = await Promise.all([
            getD1RowById(env, 'menus', menuId),
            bumpShopMenuVersion(env, auth.kode),
          ]);
          broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedRow, { versiMenu });
          return json({
            ok: true,
            menu_id: menuId,
            cara_stok: 'tidak',
            tampil_sisa_katalog: 0,
            versi_menu: versiMenu,
          });
        }

        // resep/tidak -> porsi
        const rawStokAwal = body?.stok_awal;
        if (rawStokAwal === undefined || rawStokAwal === null || String(rawStokAwal).trim() === '') {
          return json({ ok: false, error: 'Stok porsi awal wajib diisi.' }, 400);
        }
        const stokAwalNum = Number(rawStokAwal);
        if (!Number.isFinite(stokAwalNum) || stokAwalNum < 0 || Math.floor(stokAwalNum) !== stokAwalNum) {
          return json({ ok: false, error: 'Stok porsi awal tidak boleh negatif dan harus bilangan bulat.' }, 400);
        }
        const stokAwalInt = Math.floor(stokAwalNum);
        const stokSebelum = Number(menuRow.stok) || 0;
        // PAKET-C: saat beralih resep -> porsi, rincian resep lama dihapus setelah bos menyimpan.
        const stmts = [];
        if (caraLama === 'resep') {
          stmts.push(env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, menuId));
        }
        stmts.push(
          env.DB.prepare('UPDATE menus SET cara_stok = ?, stok = ?, tampil_sisa_katalog = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind('porsi', stokAwalInt, 0, now, menuId, auth.kode),
          preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId,
            jenis: 'penyesuaian',
            qty: stokAwalInt - stokSebelum,
            stokSebelum,
            stokSesudah: stokAwalInt,
            sebab: 'Tukar cara ' + caraLama + '→porsi (stok awal ' + stokAwalInt + ')',
            refJenis: 'tukar_cara',
            refId: menuId,
            olehRole: actorRole,
            olehNama: actorNama,
            now,
          }),
          prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'TUKAR_CARA_STOK',
            detail: (menuRow.nama || menuId) + ' • tukar ' + caraLama + '→porsi • stok porsi awal=' + stokAwalInt + (caraLama === 'resep' ? ' • rincian lama dihapus' : '') + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
            oleh: olehStr,
            dari: caraLama,
            ke: 'porsi',
            now,
          }),
        );
        await env.DB.batch(stmts);
        const [updatedRow, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedRow, { versiMenu });
        return json({
          ok: true,
          menu_id: menuId,
          cara_stok: 'porsi',
          stok_baru: stokAwalInt,
          tampil_sisa_katalog: 0,
          versi_menu: versiMenu,
        });
      }

      // TAHAP 4: PERIKSA PAGI (/api/semak-pagi/*) — khusus bos
      if (path === '/api/semak-pagi/cek' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tz = await getShopTimezone(env, auth.kode);
        const nowDate = new Date();
        const nowIso = nowDate.toISOString();
        const hariIni = formatYmdInTz(nowDate, tz);
        const settingsKey = 'semak_pagi_' + auth.kode;
        const savedRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [settingsKey]).catch(() => null);
        if (savedRow && savedRow.value) {
          const parsed = parseJsonSafe(savedRow.value, null);
          if (parsed && parsed.tanggal === hariIni) {
            return json({
              ok: true,
              perlu_semak: false,
              sudah_disemak: true,
              status: String(parsed.status || ''),
              tanggal: hariIni,
              zona_waktu: tz,
              habis_lama: [],
              sisa_porsi: [],
              menu_minus: [],
              bahan_minus: [],
            });
          }
        }
        const [allMenus, allBahan] = await Promise.all([
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const c = getSemakPagiCandidates(allMenus, allBahan, hariIni, tz, formatYmdInTz);
        if (!c.perluSemak) {
          const actor = getActorFromAuth(auth, 'BOS');
          const olehStr = (String(actor.oleh_nama || 'BOS') + ' (' + String(actor.oleh_role || auth.role) + ')').slice(0, 60);
          const markerVal = JSON.stringify({ tanggal: hariIni, status: 'otomatis_kosong', oleh: olehStr, pada: nowIso });
          if (savedRow && savedRow.id) {
            await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [markerVal, nowIso, savedRow.id]);
          } else {
            await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), settingsKey, markerVal, nowIso, nowIso]);
          }
          return json({
            ok: true,
            perlu_semak: false,
            sudah_disemak: true,
            otomatis_kosong: true,
            status: 'otomatis_kosong',
            tanggal: hariIni,
            zona_waktu: tz,
            habis_lama: [],
            sisa_porsi: [],
            menu_minus: [],
            bahan_minus: [],
          });
        }
        return json({
          ok: true,
          perlu_semak: true,
          sudah_disemak: false,
          tanggal: hariIni,
          zona_waktu: tz,
          habis_lama: c.habisLama,
          sisa_porsi: c.sisaPorsi,
          menu_minus: c.menuMinus,
          bahan_minus: c.bahanMinus,
        });
      }

      if (path === '/api/semak-pagi/simpan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const aksi = String(body?.aksi || 'selesai').trim().toLowerCase();
        if (aksi !== 'selesai' && aksi !== 'lewati') {
          return json({ ok: false, error: 'aksi semak pagi harus selesai atau lewati.' }, 400);
        }
        const tz = await getShopTimezone(env, auth.kode);
        const nowDate = new Date();
        const now = nowDate.toISOString();
        const hariIni = formatYmdInTz(nowDate, tz);
        const settingsKey = 'semak_pagi_' + auth.kode;
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);

        const existingMarker = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [settingsKey]).catch(() => null);
        if (aksi === 'lewati') {
          const markerVal = JSON.stringify({ tanggal: hariIni, status: 'lewati', oleh: olehStr, pada: now });
          const markerStmt = existingMarker && existingMarker.id
            ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(markerVal, now, existingMarker.id)
            : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(makeRowIdSafe(), settingsKey, markerVal, now, now);
          await env.DB.batch([
            markerStmt,
            prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'SEMAK_PAGI_LEWATI',
              detail: 'Semak pagi ' + hariIni + ' dilewati • tidak ada perubahan • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: hariIni,
              ke: 'lewati',
              now,
            }),
          ]);
          return json({ ok: true, status: 'lewati', tanggal: hariIni, zona_waktu: tz });
        }

        const allMenus = await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]);
        const menuMap = new Map(allMenus.map((m) => [m.id, m]));
        const kepHabis = Array.isArray(body?.keputusan_habis) ? body.keputusan_habis : [];
        const kepSisa = Array.isArray(body?.keputusan_sisa) ? body.keputusan_sisa : [];
        const stmts = [];
        const ringkasan = [];
        const touchedMenuIds = new Set();

        for (const it of kepHabis) {
          const mId = String(it?.menu_id || '').trim();
          const pilih = String(it?.pilih || '').trim().toLowerCase();
          if (!mId) continue;
          const m = menuMap.get(mId);
          if (!m) return json({ ok: false, error: 'Menu tidak ditemukan: ' + mId }, 404);
          if (pilih !== 'buka' && pilih !== 'tetap') {
            return json({ ok: false, error: 'Pilihan habis untuk "' + (m.nama || mId) + '" harus buka atau tetap.' }, 400);
          }
          if (pilih === 'buka') {
            stmts.push(
              env.DB.prepare('UPDATE menus SET ditandai_habis = ?, ditandai_habis_oleh = ?, ditandai_habis_pada = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(0, '', '', now, mId, auth.kode)
            );
            stmts.push(prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'BUKA_HABIS',
              detail: (m.nama || mId) + ' • Buka lagi (semak pagi ' + hariIni + ') • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: 'habis',
              ke: 'tersedia',
              now,
            }));
            touchedMenuIds.add(mId);
            ringkasan.push((m.nama || mId) + ': buka lagi');
          } else {
            ringkasan.push((m.nama || mId) + ': tetap habis');
          }
        }

        for (const it of kepSisa) {
          const mId = String(it?.menu_id || '').trim();
          const pilih = String(it?.pilih || '').trim().toLowerCase();
          if (!mId) continue;
          const m = menuMap.get(mId);
          if (!m) return json({ ok: false, error: 'Menu tidak ditemukan: ' + mId }, 404);
          if (String(m.cara_stok || '').trim().toLowerCase() !== 'porsi') {
            return json({ ok: false, error: 'Keputusan sisa hanya untuk menu kira porsi: ' + (m.nama || mId) }, 400);
          }
          const stokSebelum = Number(m.stok) || 0;
          if (pilih === 'jual') {
            ringkasan.push((m.nama || mId) + ': masih bisa jual (' + stokSebelum + ')');
          } else if (pilih === 'buang') {
            const qtyBuang = Math.max(0, stokSebelum);
            const hasModalBuang = m.modal !== null && m.modal !== undefined && String(m.modal).trim() !== '' && Number.isFinite(Number(m.modal)) && Number(m.modal) >= 0;
            const nilaiUangSen = (qtyBuang > 0 && hasModalBuang) ? Math.round(qtyBuang * Number(m.modal) * 100) : null;
            stmts.push(
              env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(0, now, mId, auth.kode)
            );
            stmts.push(preparePergerakanStok(env, {
              kedai: auth.kode,
              menuId: mId,
              jenis: 'penyesuaian',
              qty: -qtyBuang,
              stokSebelum,
              stokSesudah: 0,
              sebab: 'Buang pagi (' + hariIni + ')',
              refJenis: 'buang_pagi',
              refId: mId,
              olehRole: actorRole,
              olehNama: actorNama,
              nilaiUangSen,
              now,
            }));
            stmts.push(prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'BUANG_PAGI',
              detail: (m.nama || mId) + ' • buang sisa pagi=' + qtyBuang + ' (stok ' + stokSebelum + '→0) • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
              oleh: olehStr,
              dari: String(stokSebelum),
              ke: '0',
              now,
            }));
            touchedMenuIds.add(mId);
            ringkasan.push((m.nama || mId) + ': buang ' + qtyBuang);
          } else if (pilih === 'betulkan') {
            const rawBaru = it?.stok_baru;
            const numBaru = Number(rawBaru);
            if (rawBaru === undefined || rawBaru === null || String(rawBaru).trim() === '' || !Number.isFinite(numBaru) || numBaru < 0 || Math.floor(numBaru) !== numBaru) {
              return json({ ok: false, error: 'stok_baru untuk "' + (m.nama || mId) + '" harus bilangan bulat >= 0.' }, 400);
            }
            const baruInt = Math.floor(numBaru);
            const delta = baruInt - stokSebelum;
            if (delta === 0) {
              stmts.push(prepareLogStok(env, {
                kedai: auth.kode,
                aksi: 'PENGESAHAN_STOK',
                detail: (m.nama || mId) + ' • Pengesahan kira fizikal=' + stokSebelum + ' (semak pagi ' + hariIni + ') • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
                oleh: olehStr,
                dari: String(stokSebelum),
                ke: String(baruInt),
                now,
              }));
              ringkasan.push((m.nama || mId) + ': disahkan ' + baruInt);
            } else {
              const selisihStr = delta > 0 ? ('+' + delta) : String(delta);
              stmts.push(
                env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                  .bind(baruInt, now, mId, auth.kode)
              );
              stmts.push(preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId: mId,
                jenis: 'penyesuaian',
                qty: delta,
                stokSebelum,
                stokSesudah: baruInt,
                sebab: 'Betulkan semak pagi (' + hariIni + ')',
                refJenis: 'selisih_fizikal',
                refId: mId,
                olehRole: actorRole,
                olehNama: actorNama,
                now,
              }));
              stmts.push(prepareLogStok(env, {
                kedai: auth.kode,
                aksi: 'SELISIH_STOK',
                detail: (m.nama || mId) + ' • sebelum=' + stokSebelum + ' sesudah=' + baruInt + ' selisih=' + selisihStr + ' (semak pagi ' + hariIni + ') • oleh ' + actorNama + ' (' + actorRole + ') • ' + now,
                oleh: olehStr,
                dari: String(stokSebelum),
                ke: String(baruInt),
                now,
              }));
              touchedMenuIds.add(mId);
              ringkasan.push((m.nama || mId) + ': betulkan ' + stokSebelum + '→' + baruInt);
            }
          } else {
            return json({ ok: false, error: 'Pilihan sisa untuk "' + (m.nama || mId) + '" tidak valid.' }, 400);
          }
        }

        const semakSisaIds = kepSisa.map((it) => String(it?.menu_id || '').trim()).filter(Boolean);
        const markerVal = JSON.stringify({ tanggal: hariIni, status: 'selesai', oleh: olehStr, pada: now, sisa_menu_ids: Array.from(new Set(semakSisaIds)) });
        stmts.push(
          existingMarker && existingMarker.id
            ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(markerVal, now, existingMarker.id)
            : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(makeRowIdSafe(), settingsKey, markerVal, now, now)
        );
        stmts.push(prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'SEMAK_PAGI_SELESAI',
          detail: ('Semak pagi ' + hariIni + ' • ' + (ringkasan.join('; ') || 'tanpa perubahan') + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now).slice(0, 255),
          oleh: olehStr,
          dari: hariIni,
          ke: 'selesai',
          now,
        }));
        await env.DB.batch(stmts);

        let versiMenu = null;
        if (touchedMenuIds.size > 0) {
          versiMenu = await bumpShopMenuVersion(env, auth.kode);
          const [allMenusNow, allRincianNow, allBahanNow] = await Promise.all([
            d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
            d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
            d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          ]);
          const infoMapNow = hitungInfoResepMenu(allMenusNow, allRincianNow, allBahanNow);
          const menuByIdNow = new Map(allMenusNow.map((m) => [m.id, m]));
          for (const mid of touchedMenuIds) {
            const upd = menuByIdNow.get(mid);
            if (!upd) continue;
            const info = String(upd.cara_stok || '').trim().toLowerCase() === 'resep'
              ? (infoMapNow.get(mid) || { dari_bahan: true, cukup_porsi: 0, pembatas: [], berbagi: false, berbagi_bahan: [] })
              : null;
            broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', upd, { info, versiMenu });
          }
        }
        return json({ ok: true, status: 'selesai', tanggal: hariIni, zona_waktu: tz, ringkasan, versi_menu: versiMenu });
      }

      // STOK RUANG BOS (/api/stok/*) — khusus role bos
      if (path === '/api/stok/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [rawMenus, rawRincian, rawBahan] = await Promise.all([
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const rincianCountMap = new Map();
        for (const r of rawRincian) {
          rincianCountMap.set(r.menu_id, (rincianCountMap.get(r.menu_id) || 0) + 1);
        }
        const infoMap = hitungInfoResepMenu(rawMenus, rawRincian, rawBahan);
        const rows = rawMenus
          .map((m) => {
            const cara = normCaraStok(m.cara_stok);
            const base = {
              id: m.id,
              $id: m.id,
              nama: String(m.nama || ''),
              cara_stok: cara,
              stok: cara === 'porsi' ? (Number(m.stok) || 0) : null,
              tampil_sisa_katalog: (cara === 'porsi' && Number(m.tampil_sisa_katalog) === 1) ? 1 : 0,
              ambang_menipis: (cara === 'porsi' && m.ambang_menipis !== null && m.ambang_menipis !== undefined && String(m.ambang_menipis).trim() !== '' && Number.isFinite(Number(m.ambang_menipis)) && Number(m.ambang_menipis) >= 0) ? Math.floor(Number(m.ambang_menipis)) : null,
              aktif: m.aktif !== undefined ? (m.aktif === true || Number(m.aktif) === 1) : true,
              dari_bahan: cara === 'resep' && (rincianCountMap.get(m.id) || 0) > 0,
              jumlah_bahan: cara === 'resep' ? (rincianCountMap.get(m.id) || 0) : 0,
              ditandai_habis: Number(m.ditandai_habis) === 1 ? 1 : 0,
              ditandai_habis_oleh: String(m.ditandai_habis_oleh || ''),
              ditandai_habis_pada: String(m.ditandai_habis_pada || ''),
            };
            if (cara === 'resep') {
              const info = infoMap.get(m.id);
              return {
                ...base,
                cukup_porsi: info ? info.cukup_porsi : null,
                pembatas: info ? info.pembatas : [],
                berbagi: info ? info.berbagi : false,
                berbagi_bahan: info ? info.berbagi_bahan : [],
              };
            }
            return base;
          })
          .sort((a, b) => {
            const sortKey = (x) => {
              if (x.cara_stok === 'tidak') return Number.MAX_SAFE_INTEGER;
              if (x.cara_stok === 'resep') {
                return (x.cukup_porsi === null || x.cukup_porsi === undefined) ? (Number.MAX_SAFE_INTEGER - 1) : x.cukup_porsi;
              }
              return x.stok;
            };
            const sa = sortKey(a);
            const sb = sortKey(b);
            if (sa !== sb) return sa - sb;
            return a.nama.localeCompare(b.nama);
          });
        return json({ ok: true, rows });
      }
      if (path === '/api/stok/tambah' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const rawJumlah = body?.jumlah;
        const jumlahNum = Number(rawJumlah);
        if (rawJumlah === undefined || rawJumlah === null || String(rawJumlah).trim() === '' || !Number.isFinite(jumlahNum) || jumlahNum <= 0 || Math.floor(jumlahNum) !== jumlahNum) {
          return json({ ok: false, error: 'Jumlah tambah stok harus bilangan bulat lebih dari 0.' }, 400);
        }
        const jumlahInt = Math.floor(jumlahNum);
        const existing = await getD1RowById(env, 'menus', menuId);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const existingCaraTambah = normCaraStok(existing.cara_stok);
        if (existingCaraTambah === 'resep') {
          return json({ ok: false, error: 'Stok menu ini mengikuti bahan dan tidak bisa diubah manual.' }, 400);
        }
        if (existingCaraTambah === 'tidak') {
          return json({ ok: false, error: 'Menu ini tidak menghitung stok.' }, 400);
        }
        const stokSebelum = Number(existing.stok) || 0;
        const stokSesudah = stokSebelum + jumlahInt;
        const sebab = String(body?.sebab || '').trim();
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const updateStmt = env.DB.prepare('UPDATE menus SET stok = stok + ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(jumlahInt, now, menuId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId,
          jenis: 'masuk',
          qty: jumlahInt,
          stokSebelum,
          stokSesudah,
          sebab,
          refJenis: 'menu',
          refId: menuId,
          olehRole: actor.oleh_role,
          olehNama: actor.oleh_nama,
          now,
        });
        await env.DB.batch([updateStmt, psStmt]);
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { versiMenu });
        return json({ ok: true, stok_baru: Number(updated?.stok ?? stokSesudah), row: maskMenuForRole(updated, auth.role), versi_menu: versiMenu });
      }
      if (path === '/api/stok/atur' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const rawStokBaru = body?.stok_baru;
        const stokBaruNum = Number(rawStokBaru);
        if (rawStokBaru === undefined || rawStokBaru === null || String(rawStokBaru).trim() === '' || !Number.isFinite(stokBaruNum) || stokBaruNum < 0 || Math.floor(stokBaruNum) !== stokBaruNum) {
          return json({ ok: false, error: 'stok_baru tidak boleh negatif dan harus bilangan bulat.' }, 400);
        }
        const sebab = String(body?.sebab || '').trim();
        if (!sebab) return json({ ok: false, error: 'Sebab wajib diisi untuk pengaturan stok.' }, 400);
        const existing = await getD1RowById(env, 'menus', menuId);
        if (!existing) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const existingCaraAtur = normCaraStok(existing.cara_stok);
        if (existingCaraAtur === 'resep') {
          return json({ ok: false, error: 'Stok menu ini mengikuti bahan dan tidak bisa diubah manual.' }, 400);
        }
        if (existingCaraAtur === 'tidak') {
          return json({ ok: false, error: 'Menu ini tidak menghitung stok.' }, 400);
        }
        const stokSebelum = Number(existing.stok) || 0;
        const stokBaruInt = Math.floor(stokBaruNum);
        const delta = stokBaruInt - stokSebelum;
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        if (delta === 0) {
          const detailPengesahan = (existing.nama || menuId) + ' • Pengesahan kira fizikal=' + stokSebelum + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
          const logStmt = prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'PENGESAHAN_STOK',
            detail: detailPengesahan,
            oleh: olehStr,
            dari: String(stokSebelum),
            ke: String(stokBaruInt),
            now,
          });
          await logStmt.run();
          return json({ ok: true, stok_baru: stokSebelum, delta: 0, disahkan: true, row: existing });
        }
        const updateStmt = env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(stokBaruInt, now, menuId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId,
          jenis: 'penyesuaian',
          qty: delta,
          stokSebelum,
          stokSesudah: stokBaruInt,
          sebab,
          refJenis: 'selisih_fizikal',
          refId: menuId,
          olehRole: actorRole,
          olehNama: actorNama,
          now,
        });
        const selisihStr = delta > 0 ? ('+' + delta) : String(delta);
        const logDetail = (existing.nama || menuId) + ' • sebelum=' + stokSebelum + ' sesudah=' + stokBaruInt + ' selisih=' + selisihStr + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'SELISIH_STOK',
          detail: logDetail,
          oleh: olehStr,
          dari: String(stokSebelum),
          ke: String(stokBaruInt),
          now,
        });
        await env.DB.batch([updateStmt, psStmt, logStmt]);
        const [updated, versiMenu] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          bumpShopMenuVersion(env, auth.kode),
        ]);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updated, { versiMenu });
        return json({ ok: true, stok_baru: Number(updated?.stok ?? stokBaruInt), delta, row: maskMenuForRole(updated, auth.role), versi_menu: versiMenu });
      }
      if (path === '/api/stok/riwayat' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const rawBatas = Number(body?.batas);
        const batas = (Number.isFinite(rawBatas) && rawBatas > 0) ? Math.min(100, Math.floor(rawBatas)) : 50;
        const menuIdFilter = String(body?.menu_id || '').trim();
        const bahanIdFilter = String(body?.bahan_id || '').trim();
        const tipeFilter = String(body?.tipe || '').trim().toLowerCase();
        const jenisFilter = String(body?.jenis || '').trim().toLowerCase();
        const dariFilter = String(body?.dari || '').trim();
        const sampaiFilter = String(body?.sampai || '').trim();
        const where = ['kedai = ?'];
        const params = [auth.kode];
        if (menuIdFilter) {
          where.push('menu_id = ?');
          params.push(menuIdFilter);
        }
        if (bahanIdFilter) {
          where.push('bahan_id = ?');
          params.push(bahanIdFilter);
        }
        if (tipeFilter === 'bahan') {
          where.push("bahan_id IS NOT NULL AND bahan_id != ''");
        } else if (tipeFilter === 'menu') {
          where.push("(bahan_id IS NULL OR bahan_id = '') AND menu_id IS NOT NULL AND menu_id != ''");
        }
        if (jenisFilter && jenisFilter !== 'semua') {
          if (jenisFilter === 'opname') {
            where.push("jenis = 'opname'");
          } else if (jenisFilter === 'buang') {
            where.push("ref_jenis = 'buang_pagi'");
          } else if (jenisFilter === 'kurang_bahan') {
            where.push("ref_jenis = 'kurang_bahan'");
          } else if (jenisFilter === 'pembelian') {
            where.push("(ref_jenis = 'pembelian' OR (jenis = 'masuk' AND bahan_id IS NOT NULL AND bahan_id != '' AND ref_jenis != 'menu'))");
          } else if (jenisFilter === 'penjualan') {
            where.push("jenis = 'jual'");
          } else if (jenisFilter === 'awal' || jenisFilter === 'masuk' || jenisFilter === 'jual' || jenisFilter === 'retur' || jenisFilter === 'penyesuaian') {
            where.push('jenis = ?');
            params.push(jenisFilter);
          }
        }
        const ymdRx = /^\d{4}-\d{2}-\d{2}$/;
        if (dariFilter && ymdRx.test(dariFilter)) {
          const tz = await getShopTimezone(env, auth.kode);
          const startIso = localWallTimeToUtcIso(dariFilter, 0, 0, 0, 0, tz);
          if (startIso) {
            where.push('created_at >= ?');
            params.push(startIso);
          }
        }
        if (sampaiFilter && ymdRx.test(sampaiFilter)) {
          const tz = await getShopTimezone(env, auth.kode);
          const endIso = localWallTimeToUtcIso(sampaiFilter, 23, 59, 59, 999, tz);
          if (endIso) {
            where.push('created_at <= ?');
            params.push(endIso);
          }
        }
        const [movRows, menuRows, bahanRows] = await Promise.all([
          d1All(env, 'pergerakan_stok', 'SELECT * FROM pergerakan_stok WHERE ' + where.join(' AND ') + ' ORDER BY created_at DESC, rowid DESC LIMIT ' + batas, params),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const menuNameMap = new Map(menuRows.map((m) => [m.id, String(m.nama || '')]));
        const bahanMap = new Map(bahanRows.map((b) => [b.id, b]));
        let totalMasukQty = 0;
        let totalKeluarQty = 0;
        let totalMasukNilaiSen = 0;
        let totalKeluarNilaiSen = 0;
        let adaNilai = false;
        const rows = movRows.map((r) => {
          const bId = r.bahan_id || '';
          const bObj = bId ? bahanMap.get(bId) : null;
          const qVal = roundQty(r.qty);
          const nSen = (r.nilai_uang_sen === null || r.nilai_uang_sen === undefined || r.nilai_uang_sen === '' || !Number.isFinite(Number(r.nilai_uang_sen))) ? null : Math.round(Number(r.nilai_uang_sen));
          if (qVal > 0) {
            totalMasukQty += qVal;
            if (nSen !== null) { totalMasukNilaiSen += nSen; adaNilai = true; }
          } else if (qVal < 0) {
            totalKeluarQty += Math.abs(qVal);
            if (nSen !== null) { totalKeluarNilaiSen += nSen; adaNilai = true; }
          }
          return {
            id: r.id,
            $id: r.id,
            menu_id: r.menu_id || '',
            nama_menu: menuNameMap.get(r.menu_id || '') || '',
            bahan_id: bId,
            nama_bahan: bObj ? String(bObj.nama || '') : '',
            satuan_bahan: bObj ? String(bObj.satuan || '') : '',
            is_bahan: Boolean(bId),
            jenis: r.jenis || '',
            qty: qVal,
            stok_sebelum: parseNullableStokBahan(r.stok_sebelum),
            stok_sesudah: parseNullableStokBahan(r.stok_sesudah),
            sebab: r.sebab || '',
            ref_jenis: r.ref_jenis || '',
            ref_id: r.ref_id || '',
            oleh_role: r.oleh_role || '',
            oleh_nama: r.oleh_nama || '',
            nilai_uang_sen: nSen,
            nilai_uang: nSen === null ? null : nSen / 100,
            created_at: r.created_at || '',
          };
        });
        return json({
          ok: true,
          rows,
          ringkasan: {
            jumlah: rows.length,
            total_masuk_qty: roundQty(totalMasukQty),
            total_keluar_qty: roundQty(totalKeluarQty),
            total_masuk_nilai_sen: adaNilai ? totalMasukNilaiSen : null,
            total_masuk_nilai: adaNilai ? totalMasukNilaiSen / 100 : null,
            total_keluar_nilai_sen: adaNilai ? totalKeluarNilaiSen : null,
            total_keluar_nilai: adaNilai ? totalKeluarNilaiSen / 100 : null,
            ada_nilai: adaNilai,
          },
        });
      }

      // STOK OPNAME (/api/opname/*) — khusus bos
      if (path === '/api/opname/list-kandidat' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketGSchema(env);
        const tz = await getShopTimezone(env, auth.kode);
        const hariIni = formatYmdInTz(new Date(), tz);
        const startIso = localWallTimeToUtcIso(hariIni, 0, 0, 0, 0, tz);
        const endIso = localWallTimeToUtcIso(hariIni, 23, 59, 59, 999, tz);
        const [allBahan, allMenus, semakRow, semakMovs] = await Promise.all([
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ? ORDER BY LOWER(nama) ASC', [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ? ORDER BY LOWER(nama) ASC', [auth.kode]),
          d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['semak_pagi_' + auth.kode]).catch(() => null),
          d1All(env, 'pergerakan_stok', "SELECT menu_id FROM pergerakan_stok WHERE kedai = ? AND ref_jenis IN ('buang_pagi', 'semak_pagi') AND created_at >= ? AND created_at <= ?", [auth.kode, startIso, endIso]).catch(() => []),
        ]);
        const semakSet = new Set();
        if (semakRow && semakRow.value) {
          const parsed = parseJsonSafe(semakRow.value, null);
          if (parsed && parsed.tanggal === hariIni && Array.isArray(parsed.sisa_menu_ids)) {
            parsed.sisa_menu_ids.forEach((mid) => { if (mid) semakSet.add(String(mid)); });
          }
        }
        for (const mv of semakMovs || []) {
          if (mv && mv.menu_id) semakSet.add(String(mv.menu_id));
        }
        const bahan = allBahan
          .filter((b) => b && !isStokBahanKosong(b.stok))
          .map((b) => ({
            id: b.id,
            nama: String(b.nama || ''),
            satuan: String(b.satuan || ''),
            stok: roundQty(b.stok),
            harga_beli: (b.harga_beli !== null && b.harga_beli !== undefined && String(b.harga_beli).trim() !== '' && Number.isFinite(Number(b.harga_beli)) && Number(b.harga_beli) >= 0) ? Number(b.harga_beli) : null,
          }));
        const menus = allMenus
          .filter((m) => m && normCaraStok(m.cara_stok) === 'porsi')
          .map((m) => ({
            id: m.id,
            nama: String(m.nama || ''),
            stok: Number(m.stok) || 0,
            modal: (m.modal !== null && m.modal !== undefined && String(m.modal).trim() !== '' && Number.isFinite(Number(m.modal)) && Number(m.modal) >= 0) ? Number(m.modal) : null,
            sudah_semak_pagi: semakSet.has(String(m.id)),
          }));
        return json({ ok: true, tanggal: hariIni, zona_waktu: tz, bahan, menus, semak_pagi_menu_ids: Array.from(semakSet) });
      }

      if (path === '/api/opname/simpan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketGSchema(env);
        const rawItems = Array.isArray(body?.items) ? body.items : [];
        if (!rawItems.length) {
          return json({ ok: false, error: 'Tidak ada item yang diisi untuk opname.' }, 400);
        }
        const [allBahan, allMenus] = await Promise.all([
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
        ]);
        const bahanMap = new Map(allBahan.map((b) => [String(b.id), b]));
        const menuMap = new Map(allMenus.map((m) => [String(m.id), m]));
        const tz = await getShopTimezone(env, auth.kode);
        const now = new Date().toISOString();
        const hariIni = formatYmdInTz(new Date(), tz);
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const opnameId = makeRowIdSafe();

        const seen = new Set();
        const rincian = [];
        const stmts = [];
        const touchedMenuIds = new Set();
        let jumlahCocok = 0;
        let jumlahLebih = 0;
        let jumlahKurang = 0;
        let totalNilaiKurangSen = 0;
        let totalNilaiLebihSen = 0;

        for (let i = 0; i < rawItems.length; i++) {
          const it = rawItems[i] || {};
          const tipe = String(it.tipe || '').trim().toLowerCase();
          const itemId = String(it.id || '').trim();
          const rawFisik = it.hitung_fisik;
          if (rawFisik === undefined || rawFisik === null || String(rawFisik).trim() === '') continue;
          if ((tipe !== 'bahan' && tipe !== 'menu') || !itemId) {
            return json({ ok: false, error: 'Data item opname tidak valid.' }, 400);
          }
          const key = tipe + ':' + itemId;
          if (seen.has(key)) continue;
          seen.add(key);

          const numFisik = Number(rawFisik);
          if (!Number.isFinite(numFisik) || numFisik < 0) {
            return json({ ok: false, error: 'Hitung fisik harus angka >= 0.' }, 400);
          }

          if (tipe === 'bahan') {
            const b = bahanMap.get(itemId);
            if (!b) return json({ ok: false, error: 'Bahan tidak ditemukan: ' + itemId }, 404);
            if (isStokBahanKosong(b.stok)) {
              return json({ ok: false, error: 'Bahan kosong (modal saja) tidak ikut opname angka: ' + (b.nama || itemId) }, 400);
            }
            const sistem = roundQty(b.stok);
            const fisik = roundQty(numFisik);
            const selisih = roundQty(fisik - sistem);
            const hasHarga = b.harga_beli !== null && b.harga_beli !== undefined && String(b.harga_beli).trim() !== '' && Number.isFinite(Number(b.harga_beli)) && Number(b.harga_beli) >= 0;
            const nilaiSen = (selisih !== 0 && hasHarga) ? Math.round(Math.abs(selisih) * Number(b.harga_beli) * 100) : null;
            let alasan = '';
            if (selisih === 0) {
              jumlahCocok++;
            } else if (selisih > 0) {
              jumlahLebih++;
              if (nilaiSen !== null) totalNilaiLebihSen += nilaiSen;
              alasan = 'lebih';
              stmts.push(env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?').bind(fisik, now, itemId, auth.kode));
              stmts.push(preparePergerakanStok(env, {
                kedai: auth.kode,
                bahanId: itemId,
                jenis: 'opname',
                qty: selisih,
                stokSebelum: sistem,
                stokSesudah: fisik,
                sebab: 'lebih • opname ' + hariIni,
                refJenis: 'opname',
                refId: opnameId,
                olehRole: actorRole,
                olehNama: actorNama,
                nilaiUangSen: nilaiSen,
                now,
              }));
            } else {
              alasan = normalisasiAlasanOpnameKurang(it.alasan);
              if (!alasan) {
                return json({ ok: false, error: 'Selisih kurang pada "' + (b.nama || itemId) + '" wajib pilih alasan.' }, 400);
              }
              jumlahKurang++;
              if (nilaiSen !== null) totalNilaiKurangSen += nilaiSen;
              stmts.push(env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?').bind(fisik, now, itemId, auth.kode));
              stmts.push(preparePergerakanStok(env, {
                kedai: auth.kode,
                bahanId: itemId,
                jenis: 'opname',
                qty: selisih,
                stokSebelum: sistem,
                stokSesudah: fisik,
                sebab: alasan + ' • opname ' + hariIni,
                refJenis: 'opname',
                refId: opnameId,
                olehRole: actorRole,
                olehNama: actorNama,
                nilaiUangSen: nilaiSen,
                now,
              }));
            }
            rincian.push({
              tipe: 'bahan',
              id: itemId,
              nama: String(b.nama || ''),
              satuan: String(b.satuan || ''),
              stok_sistem: sistem,
              hitung_fisik: fisik,
              selisih,
              nilai_uang_sen: nilaiSen,
              nilai_uang: nilaiSen === null ? null : nilaiSen / 100,
              alasan,
            });
          } else {
            const m = menuMap.get(itemId);
            if (!m) return json({ ok: false, error: 'Menu tidak ditemukan: ' + itemId }, 404);
            if (normCaraStok(m.cara_stok) !== 'porsi') {
              return json({ ok: false, error: 'Menu ini tidak ikut opname angka: ' + (m.nama || itemId) }, 400);
            }
            if (Math.floor(numFisik) !== numFisik) {
              return json({ ok: false, error: 'Hitung fisik hidangan harus bilangan bulat >= 0: ' + (m.nama || itemId) }, 400);
            }
            const sistem = Number(m.stok) || 0;
            const fisik = Math.floor(numFisik);
            const selisih = fisik - sistem;
            const hasModal = m.modal !== null && m.modal !== undefined && String(m.modal).trim() !== '' && Number.isFinite(Number(m.modal)) && Number(m.modal) >= 0;
            const nilaiSen = (selisih !== 0 && hasModal) ? Math.round(Math.abs(selisih) * Number(m.modal) * 100) : null;
            let alasan = '';
            if (selisih === 0) {
              jumlahCocok++;
            } else if (selisih > 0) {
              jumlahLebih++;
              if (nilaiSen !== null) totalNilaiLebihSen += nilaiSen;
              alasan = 'lebih';
              stmts.push(env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?').bind(fisik, now, itemId, auth.kode));
              stmts.push(preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId: itemId,
                jenis: 'opname',
                qty: selisih,
                stokSebelum: sistem,
                stokSesudah: fisik,
                sebab: 'lebih • opname ' + hariIni,
                refJenis: 'opname',
                refId: opnameId,
                olehRole: actorRole,
                olehNama: actorNama,
                nilaiUangSen: nilaiSen,
                now,
              }));
              touchedMenuIds.add(itemId);
            } else {
              alasan = normalisasiAlasanOpnameKurang(it.alasan);
              if (!alasan) {
                return json({ ok: false, error: 'Selisih kurang pada "' + (m.nama || itemId) + '" wajib pilih alasan.' }, 400);
              }
              jumlahKurang++;
              if (nilaiSen !== null) totalNilaiKurangSen += nilaiSen;
              stmts.push(env.DB.prepare('UPDATE menus SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?').bind(fisik, now, itemId, auth.kode));
              stmts.push(preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId: itemId,
                jenis: 'opname',
                qty: selisih,
                stokSebelum: sistem,
                stokSesudah: fisik,
                sebab: alasan + ' • opname ' + hariIni,
                refJenis: 'opname',
                refId: opnameId,
                olehRole: actorRole,
                olehNama: actorNama,
                nilaiUangSen: nilaiSen,
                now,
              }));
              touchedMenuIds.add(itemId);
            }
            rincian.push({
              tipe: 'menu',
              id: itemId,
              nama: String(m.nama || ''),
              satuan: '',
              stok_sistem: sistem,
              hitung_fisik: fisik,
              selisih,
              nilai_uang_sen: nilaiSen,
              nilai_uang: nilaiSen === null ? null : nilaiSen / 100,
              alasan,
            });
          }
        }

        if (!rincian.length) {
          return json({ ok: false, error: 'Tidak ada item yang diisi untuk opname.' }, 400);
        }

        stmts.push(
          env.DB.prepare(
            'INSERT INTO stok_opname (id, kedai, tanggal, oleh_role, oleh_nama, jumlah_item, jumlah_cocok, jumlah_lebih, jumlah_kurang, total_nilai_kurang_sen, total_nilai_lebih_sen, rincian_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(opnameId, auth.kode, hariIni, actorRole, actorNama, rincian.length, jumlahCocok, jumlahLebih, jumlahKurang, totalNilaiKurangSen, totalNilaiLebihSen, JSON.stringify(rincian), now)
        );
        stmts.push(prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'STOK_OPNAME',
          detail: ('Opname ' + hariIni + ' • item=' + rincian.length + ' cocok=' + jumlahCocok + ' lebih=' + jumlahLebih + ' kurang=' + jumlahKurang + ' • oleh ' + actorNama + ' (' + actorRole + ')').slice(0, 255),
          oleh: (actorNama + ' (' + actorRole + ')').slice(0, 60),
          dari: hariIni,
          ke: String(rincian.length),
          now,
        }));
        await env.DB.batch(stmts);

        let versiMenu = null;
        if (touchedMenuIds.size > 0) {
          versiMenu = await bumpShopMenuVersion(env, auth.kode);
          const allMenusNow = await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]);
          const menuByIdNow = new Map(allMenusNow.map((m) => [m.id, m]));
          for (const mid of touchedMenuIds) {
            const upd = menuByIdNow.get(mid);
            if (!upd) continue;
            broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', upd, { versiMenu });
          }
        }
        return json({
          ok: true,
          id: opnameId,
          tanggal: hariIni,
          oleh_nama: actorNama,
          oleh_role: actorRole,
          jumlah_item: rincian.length,
          jumlah_cocok: jumlahCocok,
          jumlah_lebih: jumlahLebih,
          jumlah_kurang: jumlahKurang,
          total_nilai_kurang_sen: totalNilaiKurangSen,
          total_nilai_kurang: totalNilaiKurangSen / 100,
          total_nilai_lebih_sen: totalNilaiLebihSen,
          total_nilai_lebih: totalNilaiLebihSen / 100,
          rincian,
          versi_menu: versiMenu,
        });
      }

      if (path === '/api/opname/riwayat' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketGSchema(env);
        const rawBatas = Number(body?.batas);
        const batas = (Number.isFinite(rawBatas) && rawBatas > 0) ? Math.min(100, Math.floor(rawBatas)) : 30;
        const rowsRaw = await d1All(
          env,
          'stok_opname',
          'SELECT * FROM stok_opname WHERE kedai = ? ORDER BY created_at DESC, rowid DESC LIMIT ' + batas,
          [auth.kode]
        ).catch(() => []);
        const rows = (rowsRaw || []).map((r) => ({
          id: r.id,
          tanggal: r.tanggal || '',
          oleh_role: r.oleh_role || '',
          oleh_nama: r.oleh_nama || '',
          jumlah_item: Number(r.jumlah_item) || 0,
          jumlah_cocok: Number(r.jumlah_cocok) || 0,
          jumlah_lebih: Number(r.jumlah_lebih) || 0,
          jumlah_kurang: Number(r.jumlah_kurang) || 0,
          total_nilai_kurang_sen: Number(r.total_nilai_kurang_sen) || 0,
          total_nilai_kurang: (Number(r.total_nilai_kurang_sen) || 0) / 100,
          total_nilai_lebih_sen: Number(r.total_nilai_lebih_sen) || 0,
          total_nilai_lebih: (Number(r.total_nilai_lebih_sen) || 0) / 100,
          rincian: parseJsonSafe(r.rincian_json, []) || [],
          created_at: r.created_at || '',
        }));
        return json({ ok: true, rows });
      }

      // LAPORAN SELISIH BAHAN TEORI VS NYATA (/api/stok/laporan-selisih) — khusus bos, hanya baca
      if (path === '/api/stok/laporan-selisih' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const result = await handleLaporanSelisihBahan(env, auth, body);
        return json(result, result.status || 200);
      }

      // BAHAN BAKU (/api/bahan/*) — bos penuh, dapur daftar minimal & kurang bahan
      if (path === '/api/bahan/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const [rawBahan, rawRincian, rawMenus] = await Promise.all([
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          auth.role === 'dapur'
            ? Promise.resolve([])
            : d1All(env, 'rincian_menu', 'SELECT menu_id, bahan_id FROM rincian_menu WHERE kedai = ?', [auth.kode]),
          auth.role === 'dapur'
            ? Promise.resolve([])
            : d1All(env, 'menus', 'SELECT id, nama, cara_stok, ditandai_habis FROM menus WHERE kedai = ?', [auth.kode]),
        ]);
        if (auth.role === 'dapur') {
          const rows = rawBahan
            .map((b) => {
              const id = b.id || b.$id || '';
              return {
                id,
                $id: id,
                nama: String(b.nama || ''),
                satuan: String(b.satuan || ''),
              };
            })
            .sort((a, b) => a.nama.localeCompare(b.nama));
          return json({ ok: true, rows });
        }
        const resepMenuMap = new Map();
        for (const m of rawMenus) {
          if (m && normCaraStok(m.cara_stok) === 'resep') {
            resepMenuMap.set(m.id, {
              id: m.id,
              nama: String(m.nama || ''),
              ditandai_habis: Number(m.ditandai_habis) === 1 ? 1 : 0,
            });
          }
        }
        const menuResepByBahan = new Map();
        for (const r of rawRincian) {
          const bId = r && r.bahan_id;
          const mInfo = r && resepMenuMap.get(r.menu_id);
          if (!bId || !mInfo) continue;
          if (!menuResepByBahan.has(bId)) menuResepByBahan.set(bId, new Map());
          menuResepByBahan.get(bId).set(mInfo.id, mInfo);
        }
        const rows = rawBahan
          .map((b) => {
            const base = formatBahanRow(b);
            const usedMap = menuResepByBahan.get(base.id);
            const menuResep = usedMap
              ? Array.from(usedMap.values()).sort((a, c) => a.nama.localeCompare(c.nama))
              : [];
            return { ...base, menu_resep: menuResep };
          })
          .sort((a, b) => a.nama.localeCompare(b.nama));
        return json({ ok: true, rows });
      }
      if (path === '/api/bahan/buat' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const nama = String(body?.nama || '').trim().slice(0, 120);
        if (!nama) return json({ ok: false, error: 'Nama bahan wajib diisi.' }, 400);
        const satuan = normalisasiSatuan(body?.satuan);
        if (!satuan) {
          return json({
            ok: false,
            error: 'Satuan bahan wajib diisi.',
          }, 400);
        }
        const stokAwalKosong = body?.stok_awal === undefined || body?.stok_awal === null || String(body.stok_awal).trim() === '';
        const stokAwal = stokAwalKosong ? null : parseNonNegReal(body.stok_awal);
        if (!stokAwalKosong && stokAwal === null) return json({ ok: false, error: 'stok_awal tidak boleh negatif dan harus angka valid.' }, 400);
        const hb = parseOptionalHargaBeli(body?.harga_beli);
        if (!hb.ok) return json({ ok: false, error: 'harga_beli tidak valid.' }, 400);
        const amb = parseOptionalAmbangMenipis(body?.ambang_menipis);
        if (!amb.ok) return json({ ok: false, error: 'ambang_menipis harus angka >= 0.' }, 400);
        const dup = await d1First(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ? AND LOWER(nama) = ? LIMIT 1', [auth.kode, nama.toLowerCase()]);
        if (dup) return json({ ok: false, error: 'Nama bahan "' + nama + '" sudah ada di kedai ini.' }, 409);
        const rid = makeRowIdSafe(body?.rowId);
        const now = new Date().toISOString();
        if (stokAwal !== null && stokAwal > 0) {
          const actor = getActorFromAuth(auth, 'BOS');
          const insStmt = env.DB.prepare(
            'INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(rid, auth.kode, nama, satuan, stokAwal, hb.value, amb.value, now, now);
          const psStmt = preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId: null,
            bahanId: rid,
            jenis: 'awal',
            qty: stokAwal,
            stokSebelum: 0,
            stokSesudah: stokAwal,
            sebab: String(body?.sebab || '').trim(),
            refJenis: 'bahan',
            refId: rid,
            olehRole: actor.oleh_role,
            olehNama: actor.oleh_nama,
            now,
          });
          await env.DB.batch([insStmt, psStmt]);
        } else {
          await d1Run(
            env,
            'INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, auth.kode, nama, satuan, stokAwal, hb.value, amb.value, now, now]
          );
        }
        const created = await getD1RowById(env, 'bahan', rid);
        return json({ ok: true, row: formatBahanRow(created) });
      }
      if (path === '/api/bahan/tambah' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const jumlah = parsePosReal(body?.jumlah);
        if (jumlah === null) return json({ ok: false, error: 'Jumlah tambah bahan harus lebih dari 0.' }, 400);
        const hasHargaBeli = body?.harga_beli !== undefined && body?.harga_beli !== null && String(body.harga_beli).trim() !== '';
        const hb = hasHargaBeli ? parseOptionalHargaBeli(body.harga_beli) : { ok: true, value: null };
        if (!hb.ok) return json({ ok: false, error: 'harga_beli tidak valid.' }, 400);
        const hasAmbang = Object.prototype.hasOwnProperty.call(body || {}, 'ambang_menipis') && body.ambang_menipis !== undefined;
        const amb = hasAmbang ? parseOptionalAmbangMenipis(body.ambang_menipis) : { ok: true, value: null };
        if (!amb.ok) return json({ ok: false, error: 'ambang_menipis harus angka >= 0.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (body?.satuan !== undefined && String(body.satuan).trim() !== '') {
          const reqSat = normalisasiSatuan(body.satuan);
          const curSat = normalisasiSatuan(existing.satuan);
          if (!reqSat || reqSat !== curSat) {
            return json({ ok: false, error: 'Satuan bahan sudah terkunci dan tidak bisa diubah.' }, 400);
          }
        }
        const stokSebelumKosong = isStokBahanKosong(existing.stok);
        const stokSebelum = stokSebelumKosong ? null : roundQty(existing.stok);
        const curSat = normalisasiSatuan(existing.satuan);
        let stokSesudah = stokSebelumKosong ? jumlah : roundQty(stokSebelum + jumlah);
        if (!stokSebelumKosong) {
          if (curSat && isSatuanKnown(curSat)) {
            const sb = keBasisSatuan(stokSebelum, curSat);
            const jb = keBasisSatuan(jumlah, curSat);
            if (sb !== null && jb !== null) stokSesudah = dariBasisSatuan(sb + jb, curSat);
          } else {
            const ss = decimalToScaledBigInt(stokSebelum);
            const js = decimalToScaledBigInt(jumlah);
            if (ss !== null && js !== null) stokSesudah = scaledBigIntToNumber(ss + js, 1);
          }
        }
        const sebab = String(body?.sebab || '').trim();
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const updSets = ['stok = ?'];
        const updVals = [stokSesudah];
        if (hasHargaBeli) { updSets.push('harga_beli = ?'); updVals.push(hb.value); }
        if (hasAmbang) { updSets.push('ambang_menipis = ?'); updVals.push(amb.value); }
        updSets.push('updated_at = ?'); updVals.push(now);
        updVals.push(bahanId, auth.kode);
        const updStmt = env.DB.prepare(`UPDATE bahan SET ${updSets.join(', ')} WHERE id = ? AND kedai = ?`)
          .bind(...updVals);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId: null,
          bahanId,
          jenis: 'masuk',
          qty: jumlah,
          stokSebelum,
          stokSesudah,
          sebab,
          refJenis: 'bahan',
          refId: bahanId,
          olehRole: actor.oleh_role,
          olehNama: actor.oleh_nama,
          now,
        });
        const hargaOverride = hasHargaBeli ? new Map([[bahanId, hb.value]]) : null;
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, new Map([[bahanId, stokSesudah]]), null, hargaOverride);
        await env.DB.batch([updStmt, psStmt, ...recalc.stmts]);
        const updated = await getD1RowById(env, 'bahan', bahanId);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        return json({
          ok: true,
          stok_baru: roundQty(updated?.stok ?? stokSesudah),
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({
            menu_id: u.menu_id,
            nama: u.nama,
            stok_sebelum: u.stok_sebelum,
            stok_sesudah: u.stok_sesudah,
            modal_sebelum: u.modal_sebelum,
            modal_sesudah: u.modal_sesudah,
            modal_lengkap: u.modal_lengkap,
            modal_bahan_kurang: u.modal_bahan_kurang,
          })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/harga' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const hb = parseOptionalHargaBeli(body?.harga_beli);
        if (!hb.ok) return json({ ok: false, error: 'harga_beli tidak valid.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const now = new Date().toISOString();
        const updStmt = env.DB.prepare('UPDATE bahan SET harga_beli = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(hb.value, now, bahanId, auth.kode);
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, null, null, new Map([[bahanId, hb.value]]));
        await env.DB.batch([updStmt, ...recalc.stmts]);
        const updated = await getD1RowById(env, 'bahan', bahanId);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        return json({
          ok: true,
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({
            menu_id: u.menu_id,
            nama: u.nama,
            modal_sebelum: u.modal_sebelum,
            modal_sesudah: u.modal_sesudah,
            modal_lengkap: u.modal_lengkap,
            modal_bahan_kurang: u.modal_bahan_kurang,
          })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/kurang' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const jumlah = parsePosReal(body?.jumlah);
        if (jumlah === null) return json({ ok: false, error: 'Jumlah kurang bahan harus lebih dari 0.' }, 400);
        const alasan = normalisasiAlasanKurangBahan(body?.alasan);
        if (!alasan) {
          return json({
            ok: false,
            error: 'Alasan wajib dipilih: ' + ALASAN_KURANG_BAHAN_LIST.join(', ') + '.',
          }, 400);
        }
        const catatan = String(body?.catatan || body?.sebab || '').trim().slice(0, 120);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (isStokBahanKosong(existing.stok)) {
          return json({ ok: false, error: 'Stok bahan belum diisi; tidak bisa dikurangi.' }, 400);
        }
        const stokSebelum = roundQty(existing.stok);
        const curSat = normalisasiSatuan(existing.satuan);
        let stokSesudah = roundQty(stokSebelum - jumlah);
        if (curSat && isSatuanKnown(curSat)) {
          const sb = keBasisSatuan(stokSebelum, curSat);
          const jb = keBasisSatuan(jumlah, curSat);
          if (sb !== null && jb !== null) stokSesudah = dariBasisSatuan(sb - jb, curSat);
        } else {
          const ss = decimalToScaledBigInt(stokSebelum);
          const js = decimalToScaledBigInt(jumlah);
          if (ss !== null && js !== null) stokSesudah = scaledBigIntToNumber(ss - js, 1);
        }
        const hasValidHarga = existing.harga_beli !== null && existing.harga_beli !== undefined && String(existing.harga_beli).trim() !== '' && Number.isFinite(Number(existing.harga_beli)) && Number(existing.harga_beli) >= 0;
        const nilaiUangSen = hasValidHarga ? Math.round(jumlah * Number(existing.harga_beli) * 100) : null;
        const sebabText = catatan ? (alasan + ' • ' + catatan) : alasan;
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, auth.role === 'bos' ? 'BOS' : 'Dapur');
        const actorNama = String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        const updStmt = env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(stokSesudah, now, bahanId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId: null,
          bahanId,
          jenis: 'penyesuaian',
          qty: -jumlah,
          stokSebelum,
          stokSesudah,
          sebab: sebabText,
          refJenis: 'kurang_bahan',
          refId: bahanId,
          olehRole: actorRole,
          olehNama: actorNama,
          nilaiUangSen,
          now,
        });
        const satLabel = existing.satuan ? (' ' + existing.satuan) : '';
        const logDetail = (existing.nama || bahanId) + ' • -' + jumlah + satLabel + ' • ' + sebabText
          + ' • sebelum=' + stokSebelum + ' sesudah=' + stokSesudah
          + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'KURANG_BAHAN',
          detail: logDetail,
          oleh: olehStr,
          dari: String(stokSebelum),
          ke: String(stokSesudah),
          now,
        });
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, new Map([[bahanId, stokSesudah]]));
        await env.DB.batch([updStmt, psStmt, logStmt, ...recalc.stmts]);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        if (auth.role === 'dapur') {
          return json({
            ok: true,
            bahan_id: bahanId,
            nama: String(existing.nama || ''),
            satuan: String(existing.satuan || ''),
            jumlah,
            alasan,
            ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
          });
        }
        const updated = await getD1RowById(env, 'bahan', bahanId);
        return json({
          ok: true,
          stok_sebelum: stokSebelum,
          stok_sesudah: roundQty(updated?.stok ?? stokSesudah),
          stok_baru: roundQty(updated?.stok ?? stokSesudah),
          alasan,
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({ menu_id: u.menu_id, nama: u.nama, stok_sebelum: u.stok_sebelum, stok_sesudah: u.stok_sesudah })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/atur' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        await ensurePaketEColumns(env);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const stokBaru = parseNonNegReal(body?.stok_baru);
        if (stokBaru === null) return json({ ok: false, error: 'stok_baru tidak boleh negatif dan harus angka valid.' }, 400);
        const hasAmbang = Object.prototype.hasOwnProperty.call(body || {}, 'ambang_menipis') && body.ambang_menipis !== undefined;
        const amb = hasAmbang ? parseOptionalAmbangMenipis(body.ambang_menipis) : { ok: true, value: null };
        if (!amb.ok) return json({ ok: false, error: 'ambang_menipis harus angka >= 0.' }, 400);
        const sebab = String(body?.sebab || '').trim();
        if (!sebab) return json({ ok: false, error: 'Sebab wajib diisi untuk pengaturan stok bahan.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        if (body?.satuan !== undefined && String(body.satuan).trim() !== '') {
          const reqSat = normalisasiSatuan(body.satuan);
          const curSat = normalisasiSatuan(existing.satuan);
          if (!reqSat || reqSat !== curSat) {
            return json({ ok: false, error: 'Satuan bahan sudah terkunci dan tidak bisa diubah.' }, 400);
          }
        }
        const stokSebelumKosong = isStokBahanKosong(existing.stok);
        const stokSebelum = stokSebelumKosong ? null : roundQty(existing.stok);
        const curSat = normalisasiSatuan(existing.satuan);
        let delta = stokSebelumKosong ? stokBaru : roundQty(stokBaru - stokSebelum);
        if (!stokSebelumKosong) {
          if (curSat && isSatuanKnown(curSat)) {
            const nb = keBasisSatuan(stokBaru, curSat);
            const ob = keBasisSatuan(stokSebelum, curSat);
            if (nb !== null && ob !== null) delta = dariBasisSatuan(nb - ob, curSat);
          } else {
            const ns = decimalToScaledBigInt(stokBaru);
            const os = decimalToScaledBigInt(stokSebelum);
            if (ns !== null && os !== null) delta = scaledBigIntToNumber(ns - os, 1);
          }
        }
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const actorNama = String(actor.oleh_nama || 'BOS').slice(0, 80);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 30);
        const olehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);
        const satLabel = existing.satuan ? (' ' + existing.satuan) : '';
        if (!stokSebelumKosong && delta === 0) {
          const detailPengesahan = (existing.nama || bahanId) + ' • Pengesahan kira fizikal=' + stokSebelum + satLabel + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
          const logStmt = prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'PENGESAHAN_STOK',
            detail: detailPengesahan,
            oleh: olehStr,
            dari: String(stokSebelum),
            ke: String(stokBaru),
            now,
          });
          if (hasAmbang) {
            await env.DB.batch([
              env.DB.prepare('UPDATE bahan SET ambang_menipis = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(amb.value, now, bahanId, auth.kode),
              logStmt,
            ]);
            const updatedSame = await getD1RowById(env, 'bahan', bahanId);
            return json({ ok: true, stok_baru: stokSebelum, delta: 0, disahkan: true, row: formatBahanRow(updatedSame), menu_diperbarui: [] });
          }
          await logStmt.run();
          return json({ ok: true, stok_baru: stokSebelum, delta: 0, disahkan: true, row: formatBahanRow(existing), menu_diperbarui: [] });
        }
        const updStmt = hasAmbang
          ? env.DB.prepare('UPDATE bahan SET stok = ?, ambang_menipis = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind(stokBaru, amb.value, now, bahanId, auth.kode)
          : env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
            .bind(stokBaru, now, bahanId, auth.kode);
        const psStmt = preparePergerakanStok(env, {
          kedai: auth.kode,
          menuId: null,
          bahanId,
          jenis: 'penyesuaian',
          qty: delta,
          stokSebelum,
          stokSesudah: stokBaru,
          sebab,
          refJenis: 'selisih_fizikal',
          refId: bahanId,
          olehRole: actorRole,
          olehNama: actorNama,
          now,
        });
        const selisihStr = delta > 0 ? ('+' + delta) : String(delta);
        const logDetail = (existing.nama || bahanId) + ' • sebelum=' + stokSebelum + satLabel + ' sesudah=' + stokBaru + satLabel + ' selisih=' + selisihStr + satLabel + ' • ' + sebab + ' • oleh ' + actorNama + ' (' + actorRole + ') • ' + now;
        const logStmt = prepareLogStok(env, {
          kedai: auth.kode,
          aksi: 'SELISIH_STOK',
          detail: logDetail,
          oleh: olehStr,
          dari: String(stokSebelum),
          ke: String(stokBaru),
          now,
        });
        const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, [bahanId], now, new Map([[bahanId, stokBaru]]));
        await env.DB.batch([updStmt, psStmt, logStmt, ...recalc.stmts]);
        const updated = await getD1RowById(env, 'bahan', bahanId);
        const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
        return json({
          ok: true,
          stok_baru: roundQty(updated?.stok ?? stokBaru),
          delta,
          row: formatBahanRow(updated),
          menu_diperbarui: recalc.updatedMenus.map((u) => ({ menu_id: u.menu_id, nama: u.nama, stok_sebelum: u.stok_sebelum, stok_sesudah: u.stok_sesudah })),
          ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
        });
      }
      if (path === '/api/bahan/hapus' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bahanId = String(body?.bahan_id || '').trim();
        if (!bahanId) return json({ ok: false, error: 'bahan_id wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'bahan', bahanId);
        if (!existing) return json({ ok: false, error: 'Bahan tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const usedRows = await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND bahan_id = ?', [auth.kode, bahanId]);
        if (usedRows.length > 0) {
          const allMenus = await d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]);
          const menuMap = new Map(allMenus.map((m) => [m.id, String(m.nama || '')]));
          const menuNames = Array.from(new Set(usedRows.map((r) => menuMap.get(r.menu_id) || r.menu_id))).sort((a, b) => a.localeCompare(b));
          return json({
            ok: false,
            inUse: true,
            menu_names: menuNames,
            error: 'Bahan "' + existing.nama + '" masih dipakai oleh menu: ' + menuNames.join(', ') + '.',
          }, 409);
        }
        await d1Run(env, 'DELETE FROM bahan WHERE id = ? AND kedai = ?', [bahanId, auth.kode]);
        return json({ ok: true, id: bahanId });
      }

      // RINCIAN MENU (/api/rincian/*) — khusus role bos
      if (path === '/api/rincian/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        const menuRow = await getD1RowById(env, 'menus', menuId);
        if (!menuRow) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(menuRow.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const [rincianRows, bahanRows, allMenus, allRincian] = await Promise.all([
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
        ]);
        const bahanMap = new Map(bahanRows.map((b) => [b.id, b]));
        const rows = rincianRows
          .map((r) => {
            const b = bahanMap.get(r.bahan_id);
            const satBahan = b ? String(b.satuan || '') : '';
            const satRincian = String(r.satuan || '') || satBahan;
            return {
              id: r.id,
              $id: r.id,
              menu_id: r.menu_id,
              bahan_id: r.bahan_id,
              nama_bahan: b ? String(b.nama || '') : '',
              satuan: satRincian,
              satuan_bahan: satBahan,
              qty: roundQty(r.qty),
              stok_bahan: b ? parseNullableStokBahan(b.stok) : null,
              harga_beli: (b && b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== '') ? roundQty(b.harga_beli) : null,
            };
          })
          .sort((a, b) => a.nama_bahan.localeCompare(b.nama_bahan));
        const detail = hitungDetailPorsiDariRincian(rows, bahanMap);
        const modalDetail = hitungModalDariRincian(rows, bahanMap);
        const infoMap = hitungInfoResepMenu(allMenus, allRincian, bahanRows);
        const info = infoMap.get(menuId);
        return json({
          ok: true,
          menu_id: menuId,
          nama_menu: String(menuRow.nama || ''),
          porsi_tersedia: detail ? detail.porsi : null,
          pembatas: detail ? detail.pembatas : [],
          berbagi: info ? info.berbagi : false,
          berbagi_bahan: info ? info.berbagi_bahan : [],
          modal_otomatis: String(menuRow.cara_stok || '').trim().toLowerCase() === 'resep',
          modal_lengkap: modalDetail.lengkap,
          modal_resep: modalDetail.lengkap ? modalDetail.modal : null,
          modal_bahan_kurang: modalDetail.bahan_tanpa_harga.map((x) => x.nama),
          modal_belum_ada_resep: modalDetail.belum_ada_resep,
          rows,
        });
      }
      if (path === '/api/rincian/atur' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const menuId = String(body?.menu_id || '').trim();
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        if (!Array.isArray(body?.rincian)) return json({ ok: false, error: 'rincian harus berupa array.' }, 400);
        const menuRow = await getD1RowById(env, 'menus', menuId);
        if (!menuRow) return json({ ok: false, error: 'Menu tidak ditemukan.' }, 404);
        if (String(menuRow.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const caraStokMenu = normCaraStok(menuRow.cara_stok);
        if (caraStokMenu !== 'resep') {
          return json({
            ok: false,
            error: caraStokMenu === 'porsi'
              ? 'Menu kira porsi tidak boleh memiliki rincian bahan.'
              : 'Menu tidak hitung stok tidak boleh memiliki rincian bahan.',
          }, 400);
        }

        const [oldRincian, allBahan] = await Promise.all([
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const bahanMap = new Map(allBahan.map((b) => [b.id, b]));

        const seen = new Set();
        const cleanItems = [];
        for (const item of body.rincian) {
          const bId = String(item?.bahan_id || '').trim();
          if (!bId) return json({ ok: false, error: 'bahan_id pada setiap baris rincian wajib diisi.' }, 400);
          if (seen.has(bId)) return json({ ok: false, error: 'Bahan tidak boleh dobel dalam satu rincian menu.' }, 400);
          const qtyVal = parsePosReal(item?.qty);
          if (qtyVal === null) return json({ ok: false, error: 'qty rincian harus lebih dari 0.' }, 400);
          if (!bahanMap.has(bId)) {
            const otherBahan = await getD1RowById(env, 'bahan', bId);
            if (otherBahan) return json({ ok: false, error: 'Akses ditolak: bahan milik kedai lain.' }, 403);
            return json({ ok: false, error: 'Bahan tidak ditemukan di kedai ini: ' + bId }, 404);
          }
          const bObj = bahanMap.get(bId);
          const bSat = normalisasiSatuan(bObj.satuan);
          let rSat = '';
          if (item?.satuan !== undefined && String(item.satuan).trim() !== '') {
            rSat = normalisasiSatuan(item.satuan);
            if (!rSat) {
              return json({
                ok: false,
                error: 'Satuan rincian wajib diisi.',
              }, 400);
            }
          } else {
            rSat = bSat;
          }
          if (!bSat || !rSat || !satuanSekeluarga(bSat, rSat)) {
            return json({
              ok: false,
              error: 'Satuan "' + (rSat || item?.satuan || '') + '" tidak sekeluarga dengan satuan bahan "' + String(bObj.satuan || '') + '".',
            }, 400);
          }
          seen.add(bId);
          cleanItems.push({ bahan_id: bId, qty: qtyVal, satuan: rSat, bahan: bObj });
        }

        const wasBerincian = oldRincian.length > 0;
        const nowBerincian = cleanItems.length > 0;
        const stokLama = wasBerincian
          ? (hitungPorsiDariRincian(oldRincian, bahanMap) ?? 0)
          : Math.max(0, Number(menuRow.stok) || 0);
        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, 'BOS');
        const stmts = [
          env.DB.prepare('DELETE FROM rincian_menu WHERE kedai = ? AND menu_id = ?').bind(auth.kode, menuId),
        ];
        for (const it of cleanItems) {
          const rId = makeRowIdSafe();
          stmts.push(
            env.DB.prepare(
              'INSERT INTO rincian_menu (id, kedai, menu_id, bahan_id, qty, satuan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(rId, auth.kode, menuId, it.bahan_id, it.qty, it.satuan, now, now)
          );
        }

        let stokBaru = stokLama;
        if (nowBerincian) {
          stokBaru = hitungPorsiDariRincian(cleanItems, bahanMap);
          const delta = (stokBaru !== null && stokLama !== null) ? (stokBaru - stokLama) : 0;
          // Tahap 4: jangan timpa kolom menus.stok untuk menu resep agar stok porsi lama tetap utuh.
          if (stokBaru !== null && !wasBerincian && delta !== 0) {
            stmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId,
                bahanId: null,
                jenis: 'penyesuaian',
                qty: delta,
                stokSebelum: stokLama,
                stokSesudah: stokBaru,
                sebab: 'Pasang rincian',
                refJenis: 'rincian',
                refId: menuId,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
          } else if (stokBaru !== null && wasBerincian && delta !== 0) {
            stmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId,
                bahanId: null,
                jenis: 'penyesuaian',
                qty: delta,
                stokSebelum: stokLama,
                stokSesudah: stokBaru,
                sebab: 'Ubah rincian',
                refJenis: 'rincian',
                refId: menuId,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
          }
        } else if (wasBerincian) {
          const porsiAkhir = hitungPorsiDariRincian(oldRincian, bahanMap);
          stokBaru = porsiAkhir !== null ? porsiAkhir : stokLama;
          const delta = stokBaru - stokLama;
          stmts.push(
            preparePergerakanStok(env, {
              kedai: auth.kode,
              menuId,
              bahanId: null,
              jenis: 'penyesuaian',
              qty: delta,
              stokSebelum: stokLama,
              stokSesudah: stokBaru,
              sebab: 'Lepas rincian',
              refJenis: 'rincian',
              refId: menuId,
              olehRole: actor.oleh_role,
              olehNama: actor.oleh_nama,
              now,
            })
          );
        }

        const modalDetailSave = nowBerincian
          ? hitungModalDariRincian(cleanItems, bahanMap)
          : { lengkap: false, modal: null, total_diketahui: 0, bahan_tanpa_harga: [], belum_ada_resep: true };
        if (modalDetailSave.lengkap) {
          stmts.push(
            env.DB.prepare('UPDATE menus SET modal = ?, updated_at = ? WHERE id = ? AND kedai = ?')
              .bind(modalDetailSave.modal, now, menuId, auth.kode)
          );
        }

        await env.DB.batch(stmts);
        const [updatedMenu, savedRincian, versiMenu, allMenus, allRincian] = await Promise.all([
          getD1RowById(env, 'menus', menuId),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]),
          bumpShopMenuVersion(env, auth.kode),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
        ]);
        const detailOut = nowBerincian ? hitungDetailPorsiDariRincian(savedRincian, bahanMap) : null;
        const infoMap = hitungInfoResepMenu(allMenus, allRincian, allBahan);
        const info = infoMap.get(menuId);
        broadcastMaskedMenuEvent(env, ctx, auth.kode, 'menu_updated', updatedMenu, {
          info: info || null,
          cukupPorsi: stokBaru,
          versiMenu,
        });
        const rincianOut = savedRincian
          .map((r) => {
            const b = bahanMap.get(r.bahan_id);
            const satBahan = b ? String(b.satuan || '') : '';
            const satRincian = String(r.satuan || '') || satBahan;
            return {
              id: r.id,
              $id: r.id,
              menu_id: r.menu_id,
              bahan_id: r.bahan_id,
              nama_bahan: b ? String(b.nama || '') : '',
              satuan: satRincian,
              satuan_bahan: satBahan,
              qty: roundQty(r.qty),
              stok_bahan: b ? parseNullableStokBahan(b.stok) : null,
              harga_beli: (b && b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== '') ? roundQty(b.harga_beli) : null,
            };
          })
          .sort((a, b) => a.nama_bahan.localeCompare(b.nama_bahan));
        return json({
          ok: true,
          menu_id: menuId,
          stok_baru: stokBaru,
          dari_bahan: nowBerincian,
          pembatas: detailOut ? detailOut.pembatas : [],
          berbagi: info ? info.berbagi : false,
          berbagi_bahan: info ? info.berbagi_bahan : [],
          modal_otomatis: true,
          modal_lengkap: modalDetailSave.lengkap,
          modal_resep: modalDetailSave.lengkap ? modalDetailSave.modal : null,
          modal_bahan_kurang: modalDetailSave.bahan_tanpa_harga.map((x) => x.nama),
          modal_belum_ada_resep: modalDetailSave.belum_ada_resep,
          modal: modalDetailSave.lengkap ? modalDetailSave.modal : Number(updatedMenu?.modal || 0),
          rincian: rincianOut,
          versi_menu: versiMenu,
        });
      }

      // MESIN GROW (/api/grow/ringkasan) — khusus role bos, hanya membaca
      if (path === '/api/grow/ringkasan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);

        const { payload } = await computeGrowRingkasan(env, auth.kode);
        return json(payload);
      }

      // MESIN GROW SARAN (/api/grow/saran/*) — khusus role bos, daftar putih ketat
      if (path === '/api/grow/saran/buat' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const nowMs = Date.now();
        const [{ detail }] = await Promise.all([
          computeGrowRingkasan(env, auth.kode),
        ]);
        const kandidat = buildGrowSaranKandidat(detail);
        const { dibuat, dilewati, rows: createdRows } = await insertGrowSaranCandidates(env, auth.kode, kandidat, 'aturan', nowMs);
        return json({ ok: true, dibuat, dilewati, rows: createdRows });
      }

      if (path === '/api/grow/saran/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const [baruRaw, riwayatRaw, menuRows] = await Promise.all([
          d1All(env, 'grow_saran', "SELECT * FROM grow_saran WHERE kedai = ? AND status = 'baru' ORDER BY dibuat_pada DESC, rowid DESC", [auth.kode]),
          d1All(env, 'grow_saran', "SELECT * FROM grow_saran WHERE kedai = ? AND status IN ('diterima', 'diabaikan', 'selesai') ORDER BY diputuskan_pada DESC, rowid DESC LIMIT 10", [auth.kode]),
          d1All(env, 'menus', 'SELECT * FROM menus WHERE kedai = ?', [auth.kode]),
        ]);
        const menuNameMap = new Map();
        for (const m of menuRows) menuNameMap.set(String(m.id || ''), String(m.nama || ''));
        return json({
          ok: true,
          baru: baruRaw.map((r) => formatGrowSaranRow(r, menuNameMap)),
          riwayat: riwayatRaw.map((r) => formatGrowSaranRow(r, menuNameMap)),
        });
      }

      if (path === '/api/grow/saran/terima' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const saranId = String(body?.saran_id || body?.id || '').trim();
        if (!saranId) return json({ ok: false, error: 'saran_id wajib diisi.' }, 400);
        const saran = await getD1RowById(env, 'grow_saran', saranId);
        if (!saran) return json({ ok: false, error: 'Saran tidak ditemukan.' }, 404);
        if (String(saran.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        if (String(saran.status || '') !== 'baru') {
          return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
        }

        // Periksa dua kali: jangan pernah percaya isi kolom aksi di tabel
        const parsedAksi = parseGrowAksiSafe(saran.aksi);
        const check = validateGrowAksi(parsedAksi);
        if (!check.ok) {
          return json({ ok: false, error: check.error }, 400);
        }
        const aksi = check.aksi;
        const actor = getActorFromAuth(auth, 'BOS');
        const now = new Date().toISOString();

        if (aksi.tipe === 'pengingat') {
          const upd = await d1Run(
            env,
            "UPDATE grow_saran SET status = 'selesai', diputuskan_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ? AND status = 'baru'",
            [now, actor.oleh_nama, saranId, auth.kode]
          );
          if (!upd?.meta?.changes) {
            return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
          }
          const tzPeng = await getShopTimezone(env, auth.kode);
          await recordGrowKeputusan(env, {
            kedai: auth.kode,
            sumber_jenis: 'saran',
            referensi_id: saranId,
            tanggal: formatYmdInTz(new Date(now), tzPeng),
            jenis: saran.jenis,
            target_id: saran.target_id,
            aksi_tipe: 'pengingat',
            judul: saran.judul,
            keputusan: 'selesai',
            created_at: now,
          });
          await writeGrowSaranLog(env, ctx, auth, {
            aksi: 'GROW_SARAN_TERIMA',
            detail: `Pengingat selesai: ${saran.judul}`,
            dari: 'baru',
            ke: 'selesai',
            now,
          });
          const updatedSaran = await getD1RowById(env, 'grow_saran', saranId);
          return json({ ok: true, row: formatGrowSaranRow(updatedSaran), efek: { tipe: 'pengingat' } });
        }

        // Aksi menu: diskon_menu atau harga_menu — jalankan lewat jalur yang sama dengan /api/menu/update
        const existingMenu = await getD1RowById(env, 'menus', aksi.menu_id);
        if (!existingMenu) {
          return json({ ok: false, error: 'Menu target tidak ditemukan.' }, 404);
        }
        if (String(existingMenu.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: menu target milik warung lain.' }, 403);
        }

        const isAiSaran = String(saran.sumber || 'aturan') === 'ai';
        const patch = {};
        let logDetail = '';
        let logDari = '';
        let logKe = '';
        if (aksi.tipe === 'diskon_menu') {
          if (isAiSaran && (aksi.diskon < GROW_AI_DISKON_MIN || aksi.diskon > GROW_AI_DISKON_MAX)) {
            return json({ ok: false, error: 'Diskon saran AI di luar batas 5 sampai 50 persen.' }, 400);
          }
          patch.diskon = aksi.diskon;
          const lama = Number(existingMenu.diskon) || 0;
          logDetail = `${existingMenu.nama}: diskon ${lama}% -> ${aksi.diskon}%`;
          logDari = String(lama);
          logKe = String(aksi.diskon);
        } else if (aksi.tipe === 'harga_menu') {
          const lama = Number(existingMenu.harga) || 0;
          if (isAiSaran && (lama <= 0 || aksi.harga < lama * GROW_AI_HARGA_MIN_RATIO - 1e-9 || aksi.harga > lama * GROW_AI_HARGA_MAX_RATIO + 1e-9)) {
            return json({ ok: false, error: 'Harga saran AI di luar batas 70% sampai 130% dari harga sekarang.' }, 400);
          }
          patch.harga = aksi.harga;
          logDetail = `${existingMenu.nama}: harga ${lama} -> ${aksi.harga}`;
          logDari = String(lama);
          logKe = String(aksi.harga);
        }

        const updateSaranStmt = env.DB.prepare(
          "UPDATE grow_saran SET status = 'diterima', diputuskan_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ? AND status = 'baru'"
        ).bind(now, actor.oleh_nama, saranId, auth.kode);

        let updatedMenu = null;
        let versiMenu = null;
        try {
          const res = await applyMenuPatchForBos(env, ctx, auth, aksi.menu_id, patch, {
            now,
            extraBatchStmts: [updateSaranStmt],
          });
          updatedMenu = res.updated;
          versiMenu = res.versiMenu;
        } catch (_) {
          return json({ ok: false, error: 'Gagal menjalankan aksi perubahan menu.' }, 500);
        }

        const tzAcc = await getShopTimezone(env, auth.kode);
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'saran',
          referensi_id: saranId,
          tanggal: formatYmdInTz(new Date(now), tzAcc),
          jenis: saran.jenis,
          target_id: saran.target_id,
          aksi_tipe: aksi.tipe,
          judul: saran.judul,
          keputusan: 'diterima',
          hasil_json: aksi,
          created_at: now,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_SARAN_TERIMA',
          detail: logDetail,
          dari: logDari,
          ke: logKe,
          now,
        });
        const updatedSaran = await getD1RowById(env, 'grow_saran', saranId);
        const nameMap = new Map([[String(existingMenu.id || ''), String((updatedMenu && updatedMenu.nama) || existingMenu.nama || '')]]);
        return json({ ok: true, row: formatGrowSaranRow(updatedSaran, nameMap), menu: updatedMenu, versi_menu: versiMenu });
      }

      if (path === '/api/grow/saran/abaikan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowSaranTable(env);

        const saranId = String(body?.saran_id || body?.id || '').trim();
        if (!saranId) return json({ ok: false, error: 'saran_id wajib diisi.' }, 400);
        const saran = await getD1RowById(env, 'grow_saran', saranId);
        if (!saran) return json({ ok: false, error: 'Saran tidak ditemukan.' }, 404);
        if (String(saran.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        if (String(saran.status || '') !== 'baru') {
          return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
        }

        const alasan = String(body?.alasan ?? '').trim().slice(0, 300);
        const actor = getActorFromAuth(auth, 'BOS');
        const now = new Date().toISOString();
        const upd = await d1Run(
          env,
          "UPDATE grow_saran SET status = 'diabaikan', alasan_abaikan = ?, diputuskan_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ? AND status = 'baru'",
          [alasan, now, actor.oleh_nama, saranId, auth.kode]
        );
        if (!upd?.meta?.changes) {
          return json({ ok: false, error: 'Saran sudah diputuskan sebelumnya.' }, 409);
        }
        const tzRej = await getShopTimezone(env, auth.kode);
        const aksiRej = parseGrowAksiSafe(saran.aksi);
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'saran',
          referensi_id: saranId,
          tanggal: formatYmdInTz(new Date(now), tzRej),
          jenis: saran.jenis,
          target_id: saran.target_id,
          aksi_tipe: aksiRej?.tipe || '',
          judul: saran.judul,
          keputusan: 'diabaikan',
          alasan,
          created_at: now,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_SARAN_ABAIKAN',
          detail: alasan ? `${saran.judul} (${alasan})` : saran.judul,
          dari: 'baru',
          ke: 'diabaikan',
          now,
        });
        const updatedSaran = await getD1RowById(env, 'grow_saran', saranId);
        return json({ ok: true, row: formatGrowSaranRow(updatedSaran) });
      }

      // MESIN GROW BRIEFING & BAHASA (/api/grow/briefing*, /api/grow/bahasa) — khusus role bos
      if (path === '/api/grow/bahasa' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        const rawBahasa = String(body?.bahasa || '').trim().toLowerCase();
        if (!GROW_ALLOWED_BAHASA.includes(rawBahasa)) {
          return json({ ok: false, error: 'Bahasa harus salah satu dari: ms, id, en.' }, 400);
        }
        const saved = await setShopBahasa(env, auth.kode, rawBahasa);
        return json({ ok: true, bahasa: saved });
      }

      if (path === '/api/grow/briefing' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        let bahasa;
        if (GROW_ALLOWED_BAHASA.includes(reqBahasa)) {
          bahasa = await setShopBahasa(env, auth.kode, reqBahasa);
        } else {
          bahasa = await getShopBahasa(env, auth.kode);
        }

        const tz = await getShopTimezone(env, auth.kode);
        const stats = await computeGrowSalesDayStats(env, auth.kode, new Date(), tz);
        const modeAwal = stats.distinctDays < GROW_MIN_SALES_DAYS_FOR_AI;
        if (modeAwal) {
          const menuRows = await d1All(env, 'menus', 'SELECT stok FROM menus WHERE kedai = ?', [auth.kode]);
          const menuCount = menuRows.length;
          const stokTerisiCount = menuRows.filter((m) => (Number(m.stok) || 0) > 0).length;
          return json({
            ok: true,
            mode_awal: true,
            hari_jualan: stats.distinctDays,
            min_hari_jualan: GROW_MIN_SALES_DAYS_FOR_AI,
            menu_count: menuCount,
            stok_terisi_count: stokTerisiCount,
            bahasa,
            briefing: null,
            mingguan: null,
            contoh_demo: buildGrowDemoBriefing(bahasa),
          });
        }

        const [briefRow, weekRow] = await Promise.all([
          d1First(env, 'grow_briefing', 'SELECT * FROM grow_briefing WHERE kedai = ? ORDER BY tanggal DESC, rowid DESC LIMIT 1', [auth.kode]),
          d1First(env, 'grow_laporan_mingguan', 'SELECT * FROM grow_laporan_mingguan WHERE kedai = ? ORDER BY dibuat_pada DESC, rowid DESC LIMIT 1', [auth.kode]),
        ]);
        return json({
          ok: true,
          mode_awal: false,
          hari_jualan: stats.distinctDays,
          min_hari_jualan: GROW_MIN_SALES_DAYS_FOR_AI,
          bahasa,
          briefing: formatGrowBriefingRow(briefRow),
          mingguan: formatGrowMingguanRow(weekRow),
          contoh_demo: null,
        });
      }

      if (path === '/api/grow/briefing/respon' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const briefingId = String(body?.briefing_id || body?.id || '').trim();
        const respon = String(body?.respon || '').trim().toLowerCase();
        if (!briefingId) return json({ ok: false, error: 'briefing_id wajib diisi.' }, 400);
        if (respon !== 'buat' && respon !== 'tidak_cocok') {
          return json({ ok: false, error: 'respon harus buat atau tidak_cocok.' }, 400);
        }
        const existing = await getD1RowById(env, 'grow_briefing', briefingId);
        if (!existing) return json({ ok: false, error: 'Briefing tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const actor = getActorFromAuth(auth, 'BOS');
        const now = new Date().toISOString();
        await d1Run(
          env,
          'UPDATE grow_briefing SET status_respon = ?, direspon_pada = ?, oleh_nama = ? WHERE id = ? AND kedai = ?',
          [respon, now, actor.oleh_nama, briefingId, auth.kode]
        );
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'briefing',
          referensi_id: briefingId,
          tanggal: String(existing.tanggal || ''),
          jenis: 'briefing',
          target_id: 'kedai',
          aksi_tipe: 'briefing',
          judul: String(existing.prioritas_hari_ini || '').slice(0, 160),
          keputusan: respon,
          created_at: now,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_BRIEFING_RESPON',
          detail: `Briefing ${existing.tanggal}: ${respon}`,
          dari: String(existing.status_respon || ''),
          ke: respon,
          now,
        });
        const updated = await getD1RowById(env, 'grow_briefing', briefingId);
        return json({ ok: true, row: formatGrowBriefingRow(updated) });
      }

      // ETALASE DEMO GROW (/api/grow/demo & /api/grow/demo/event) — boleh untuk warung terkunci & terbuka (khusus bos)
      // Server mengambil warung secara ketat dari token login; tidak memanggil AI; tidak mengubah data/laporan/ingatan keputusan.
      if (path === '/api/grow/demo' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        for (const extraField of ['menu_kedai', 'target_kedai', 'kedai_lain']) {
          const v = String(body?.[extraField] || '').trim().toUpperCase();
          if (v && v !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: demo hanya boleh memakai menu kedai yang sedang login.' }, 403);
          }
        }
        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        const bahasa = GROW_ALLOWED_BAHASA.includes(reqBahasa) ? reqBahasa : await getShopBahasa(env, auth.kode);
        const [access, menuRow] = await Promise.all([
          getGrowAccessInfo(env, auth.kode),
          d1First(env, 'menus', 'SELECT nama FROM menus WHERE kedai = ? ORDER BY nama ASC LIMIT 1', [auth.kode]),
        ]);
        const menuNama = menuRow && menuRow.nama ? String(menuRow.nama).trim().slice(0, 80) : '';
        return json({
          ok: true,
          demo: buildGrowShowcaseDemo(menuNama, bahasa, access),
        });
      }

      if (path === '/api/grow/demo/event' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const ev = String(body?.event || '').trim().toLowerCase();
        if (!GROW_DEMO_ALLOWED_EVENTS.includes(ev)) {
          return json({ ok: false, error: 'event demo tidak valid.' }, 400);
        }
        const access = await getGrowAccessInfo(env, auth.kode);
        const aksi = 'GROW_DEMO_' + ev.toUpperCase();
        const detail = ev === 'beli'
          ? `Demo Grow: tombol beli (${String(body?.target || '').slice(0, 40) || 'addon'})`
          : `Demo Grow: ${ev}`;
        await writeGrowSaranLog(env, ctx, auth, {
          aksi,
          detail,
          dari: access.open ? 'terbuka' : 'terkunci',
          ke: ev,
          now: new Date().toISOString(),
        });
        return json({ ok: true, event: ev });
      }

      // MESIN GROW SELECT (/api/grow/select/*) — khusus role bos, kedalaman maks 3, sesi 30 menit
      if (path === '/api/grow/select/beranda' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        const bahasa = GROW_ALLOWED_BAHASA.includes(reqBahasa)
          ? await setShopBahasa(env, auth.kode, reqBahasa)
          : await getShopBahasa(env, auth.kode);
        const tz = await getShopTimezone(env, auth.kode);
        const metrics = await computeGrowSelectMetrics(env, auth.kode, new Date(), tz);
        const palingPenting = pickGrowSelectMostImportant(metrics, bahasa);
        return json({
          ok: true,
          bahasa,
          pintu: getGrowSelectDoors(bahasa),
          paling_penting: palingPenting,
          max_tingkat: GROW_SELECT_MAX_DEPTH,
        });
      }

      if (path === '/api/grow/select/mulai' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const pintu = String(body?.pintu || '').trim().toLowerCase();
        if (!GROW_SELECT_ALLOWED_PINTU.includes(pintu)) {
          return json({ ok: false, error: 'pintu tidak valid.' }, 400);
        }
        const reqBahasa = String(body?.bahasa || '').trim().toLowerCase();
        const bahasa = GROW_ALLOWED_BAHASA.includes(reqBahasa)
          ? await setShopBahasa(env, auth.kode, reqBahasa)
          : await getShopBahasa(env, auth.kode);
        const nowDate = new Date();
        const tz = await getShopTimezone(env, auth.kode);
        const [metrics, riwayat30] = await Promise.all([
          computeGrowSelectMetrics(env, auth.kode, nowDate, tz),
          loadGrowKeputusan30Hari(env, auth.kode, nowDate, tz),
        ]);
        const step = await generateGrowSelectOptionsStep(env, auth.kode, pintu, 1, [], [], metrics, riwayat30, bahasa, nowDate, { tier: access.tier });
        const sesiId = makeRowIdSafe();
        const nowIso = nowDate.toISOString();
        const expiresAt = new Date(nowDate.getTime() + GROW_SELECT_SESSION_TTL_MS).toISOString();
        const pilihanPayload = { judul_langkah: step.judul_langkah, pertanyaan: step.pertanyaan, pilihan: step.pilihan };
        await d1Run(
          env,
          'INSERT INTO grow_select_sesi (id, kedai, pintu, bahasa, tingkat, tahap, jalur_json, riwayat_json, pilihan_json, tindakan_json, sumber, status_respon, direspon_pada, oleh_nama, version, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            sesiId, auth.kode, pintu, bahasa, 1, 'pilihan',
            '[]', '[]', JSON.stringify(pilihanPayload), '{}',
            step.sumber, '', null, '', 1, nowIso, nowIso, expiresAt,
          ]
        );
        return json(formatGrowSelectSessionResponse({
          id: sesiId, kedai: auth.kode, pintu, bahasa, tingkat: 1, tahap: 'pilihan',
          jalur_json: '[]', pilihan_json: JSON.stringify(pilihanPayload), tindakan_json: '{}',
          sumber: step.sumber, status_respon: '', version: 1, expires_at: expiresAt,
        }, { ai_harian_habis: step.ai_harian_habis, kuota_ai_harian: step.kuota_ai_harian }));
      }

      if (path === '/api/grow/select/pilih' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const sesiId = String(body?.sesi_id || '').trim();
        if (!sesiId) return json({ ok: false, error: 'sesi_id wajib diisi.' }, 400);
        const sesi = await getD1RowById(env, 'grow_select_sesi', sesiId);
        if (!sesi) return json({ ok: false, error: 'Sesi SELECT tidak ditemukan.' }, 404);
        if (String(sesi.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const nowDate = new Date();
        if (!sesi.expires_at || new Date(sesi.expires_at).getTime() <= nowDate.getTime()) {
          return json({ ok: false, expired: true, error: 'Sesi SELECT sudah kedaluwarsa (30 menit).' }, 410);
        }
        if (String(sesi.tahap || 'pilihan') === 'tindakan') {
          return json(formatGrowSelectSessionResponse(sesi));
        }

        const bahasa = normalizeGrowBahasa(sesi.bahasa);
        const pintu = String(sesi.pintu || 'sepi');
        const curTingkat = Math.max(1, Math.min(GROW_SELECT_MAX_DEPTH, Number(sesi.tingkat) || 1));
        const jalur = Array.isArray(parseJsonSafe(sesi.jalur_json, [])) ? parseJsonSafe(sesi.jalur_json, []) : [];
        const riwayat = parseJsonSafe(sesi.riwayat_json, {});
        const stack = Array.isArray(riwayat?.stack) ? riwayat.stack : (Array.isArray(riwayat) ? riwayat : []);
        const ditolakMap = (riwayat && typeof riwayat === 'object' && !Array.isArray(riwayat) && riwayat.ditolak && typeof riwayat.ditolak === 'object')
          ? riwayat.ditolak
          : {};
        const curPilihanObj = parseJsonSafe(sesi.pilihan_json, { judul_langkah: '', pertanyaan: '', pilihan: [] });
        const curPilihanList = Array.isArray(curPilihanObj?.pilihan) ? curPilihanObj.pilihan : [];
        const isTidakCocok = body?.tidak_cocok === true;
        const tz = await getShopTimezone(env, auth.kode);
        const [metrics, riwayat30] = await Promise.all([
          computeGrowSelectMetrics(env, auth.kode, nowDate, tz),
          loadGrowKeputusan30Hari(env, auth.kode, nowDate, tz),
        ]);

        const nowIso = nowDate.toISOString();
        const expiresAt = new Date(nowDate.getTime() + GROW_SELECT_SESSION_TTL_MS).toISOString();
        const curVersion = Math.max(1, Number(sesi.version) || 1);
        const nextVersion = curVersion + 1;
        const makeConflictRes = async () => {
          const latest = await getD1RowById(env, 'grow_select_sesi', sesiId);
          const sameShop = latest && String(latest.kedai || '').trim().toUpperCase() === auth.kode;
          return json({
            ok: false,
            conflict: true,
            error: 'Sesi SELECT telah diperbarui. Memuat ulang sesi.',
            sesi: sameShop ? formatGrowSelectSessionResponse(latest) : null,
          }, 409);
        };

        if (isTidakCocok) {
          const prevRejected = Array.isArray(ditolakMap[String(curTingkat)]) ? ditolakMap[String(curTingkat)] : [];
          const added = curPilihanList.map((o) => String(o?.label || '').trim()).filter(Boolean);
          const mergedRejected = Array.from(new Set([...prevRejected, ...added])).slice(-16);
          ditolakMap[String(curTingkat)] = mergedRejected;

          const step = await generateGrowSelectOptionsStep(env, auth.kode, pintu, curTingkat, jalur, mergedRejected, metrics, riwayat30, bahasa, nowDate, { tier: access.tier });
          const nextPilihan = { judul_langkah: step.judul_langkah, pertanyaan: step.pertanyaan, pilihan: step.pilihan };
          const nextRiwayat = { stack, ditolak: ditolakMap };
          const upd = await d1Run(
            env,
            'UPDATE grow_select_sesi SET riwayat_json = ?, pilihan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
            [JSON.stringify(nextRiwayat), JSON.stringify(nextPilihan), step.sumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
          );
          if ((Number(upd?.meta?.changes) || 0) === 0) return await makeConflictRes();
          return json(formatGrowSelectSessionResponse({
            ...sesi,
            riwayat_json: JSON.stringify(nextRiwayat),
            pilihan_json: JSON.stringify(nextPilihan),
            sumber: step.sumber,
            version: nextVersion,
            updated_at: nowIso,
            expires_at: expiresAt,
          }, { ai_harian_habis: step.ai_harian_habis, kuota_ai_harian: step.kuota_ai_harian }));
        }

        const pilihanId = String(body?.pilihan_id || '').trim();
        const picked = curPilihanList.find((o) => String(o?.id || '') === pilihanId);
        if (!picked) {
          return json({ ok: false, error: 'pilihan_id tidak valid.' }, 400);
        }

        const nextStack = [...stack, {
          tingkat: curTingkat,
          sumber: String(sesi.sumber || 'aturan'),
          pilihan_obj: curPilihanObj,
        }];
        const nextJalur = [...jalur, {
          tingkat: curTingkat,
          id: String(picked.id || ''),
          label: String(picked.label || '').slice(0, 80),
          target_id: String(picked.target_id || 'kedai').slice(0, 64),
        }];
        const nextRiwayat = { stack: nextStack, ditolak: ditolakMap };

        if (curTingkat < GROW_SELECT_MAX_DEPTH) {
          const nextTingkat = curTingkat + 1;
          const rejNext = Array.isArray(ditolakMap[String(nextTingkat)]) ? ditolakMap[String(nextTingkat)] : [];
          const step = await generateGrowSelectOptionsStep(env, auth.kode, pintu, nextTingkat, nextJalur, rejNext, metrics, riwayat30, bahasa, nowDate, { tier: access.tier });
          const nextPilihan = { judul_langkah: step.judul_langkah, pertanyaan: step.pertanyaan, pilihan: step.pilihan };
          const upd = await d1Run(
            env,
            'UPDATE grow_select_sesi SET tingkat = ?, tahap = ?, jalur_json = ?, riwayat_json = ?, pilihan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
            [nextTingkat, 'pilihan', JSON.stringify(nextJalur), JSON.stringify(nextRiwayat), JSON.stringify(nextPilihan), step.sumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
          );
          if ((Number(upd?.meta?.changes) || 0) === 0) return await makeConflictRes();
          return json(formatGrowSelectSessionResponse({
            ...sesi,
            tingkat: nextTingkat,
            tahap: 'pilihan',
            jalur_json: JSON.stringify(nextJalur),
            riwayat_json: JSON.stringify(nextRiwayat),
            pilihan_json: JSON.stringify(nextPilihan),
            sumber: step.sumber,
            version: nextVersion,
            updated_at: nowIso,
            expires_at: expiresAt,
          }, { ai_harian_habis: step.ai_harian_habis, kuota_ai_harian: step.kuota_ai_harian }));
        }

        // Tingkat 3 selesai -> kartu tindakan akhir (GROW_AI_MODEL_MAX / default qwen4-35b-a3b)
        const allRejected = Object.values(ditolakMap).flat().filter(Boolean);
        const finalStep = await generateGrowSelectActionStep(env, auth.kode, pintu, nextJalur, allRejected, metrics, riwayat30, bahasa, nowDate, { tier: access.tier });
        const upd = await d1Run(
          env,
          'UPDATE grow_select_sesi SET tingkat = ?, tahap = ?, jalur_json = ?, riwayat_json = ?, tindakan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
          [GROW_SELECT_MAX_DEPTH, 'tindakan', JSON.stringify(nextJalur), JSON.stringify(nextRiwayat), JSON.stringify(finalStep.tindakan), finalStep.sumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
        );
        if ((Number(upd?.meta?.changes) || 0) === 0) return await makeConflictRes();
        return json(formatGrowSelectSessionResponse({
          ...sesi,
          tingkat: GROW_SELECT_MAX_DEPTH,
          tahap: 'tindakan',
          jalur_json: JSON.stringify(nextJalur),
          riwayat_json: JSON.stringify(nextRiwayat),
          tindakan_json: JSON.stringify(finalStep.tindakan),
          sumber: finalStep.sumber,
          version: nextVersion,
          updated_at: nowIso,
          expires_at: expiresAt,
        }, { ai_harian_habis: finalStep.ai_harian_habis, kuota_ai_harian: finalStep.kuota_ai_harian }));
      }

      if (path === '/api/grow/select/kembali' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const sesiId = String(body?.sesi_id || '').trim();
        if (!sesiId) return json({ ok: false, error: 'sesi_id wajib diisi.' }, 400);
        const sesi = await getD1RowById(env, 'grow_select_sesi', sesiId);
        if (!sesi) return json({ ok: false, error: 'Sesi SELECT tidak ditemukan.' }, 404);
        if (String(sesi.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const nowDate = new Date();
        if (!sesi.expires_at || new Date(sesi.expires_at).getTime() <= nowDate.getTime()) {
          return json({ ok: false, expired: true, error: 'Sesi SELECT sudah kedaluwarsa (30 menit).' }, 410);
        }

        const jalur = Array.isArray(parseJsonSafe(sesi.jalur_json, [])) ? parseJsonSafe(sesi.jalur_json, []) : [];
        const riwayat = parseJsonSafe(sesi.riwayat_json, {});
        const stack = Array.isArray(riwayat?.stack) ? riwayat.stack : (Array.isArray(riwayat) ? riwayat : []);
        const ditolakMap = (riwayat && typeof riwayat === 'object' && !Array.isArray(riwayat) && riwayat.ditolak && typeof riwayat.ditolak === 'object')
          ? riwayat.ditolak
          : {};
        if (stack.length === 0) {
          return json({ ok: true, kembali_ke_pintu: true, sesi_id: sesiId });
        }

        const prev = stack[stack.length - 1];
        const nextStack = stack.slice(0, -1);
        const nextJalur = jalur.slice(0, -1);
        const nextRiwayat = { stack: nextStack, ditolak: ditolakMap };
        const prevTingkat = Math.max(1, Math.min(GROW_SELECT_MAX_DEPTH, Number(prev?.tingkat) || 1));
        const prevPilihan = prev?.pilihan_obj || { judul_langkah: '', pertanyaan: '', pilihan: [] };
        const prevSumber = String(prev?.sumber || 'aturan') === 'ai' ? 'ai' : 'aturan';
        const nowIso = nowDate.toISOString();
        const expiresAt = new Date(nowDate.getTime() + GROW_SELECT_SESSION_TTL_MS).toISOString();
        const curVersion = Math.max(1, Number(sesi.version) || 1);
        const nextVersion = curVersion + 1;

        const upd = await d1Run(
          env,
          'UPDATE grow_select_sesi SET tingkat = ?, tahap = ?, jalur_json = ?, riwayat_json = ?, pilihan_json = ?, tindakan_json = ?, sumber = ?, version = ?, updated_at = ?, expires_at = ? WHERE id = ? AND kedai = ? AND version = ?',
          [prevTingkat, 'pilihan', JSON.stringify(nextJalur), JSON.stringify(nextRiwayat), JSON.stringify(prevPilihan), '{}', prevSumber, nextVersion, nowIso, expiresAt, sesiId, auth.kode, curVersion]
        );
        if ((Number(upd?.meta?.changes) || 0) === 0) {
          const latest = await getD1RowById(env, 'grow_select_sesi', sesiId);
          const sameShop = latest && String(latest.kedai || '').trim().toUpperCase() === auth.kode;
          return json({
            ok: false,
            conflict: true,
            error: 'Sesi SELECT telah diperbarui. Memuat ulang sesi.',
            sesi: sameShop ? formatGrowSelectSessionResponse(latest) : null,
          }, 409);
        }
        return json(formatGrowSelectSessionResponse({
          ...sesi,
          tingkat: prevTingkat,
          tahap: 'pilihan',
          jalur_json: JSON.stringify(nextJalur),
          riwayat_json: JSON.stringify(nextRiwayat),
          pilihan_json: JSON.stringify(prevPilihan),
          tindakan_json: '{}',
          sumber: prevSumber,
          version: nextVersion,
          updated_at: nowIso,
          expires_at: expiresAt,
        }));
      }

      if (path === '/api/grow/select/respon' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const access = await getGrowAccessInfo(env, auth.kode);
        if (!access.open) return buildGrowLockedResponse(access);
        await ensureGrowAiTables(env);

        const sesiId = String(body?.sesi_id || '').trim();
        const respon = String(body?.respon || '').trim().toLowerCase();
        const alasan = String(body?.alasan ?? '').trim().slice(0, 300);
        if (!sesiId) return json({ ok: false, error: 'sesi_id wajib diisi.' }, 400);
        if (respon !== 'buat' && respon !== 'tidak_cocok') {
          return json({ ok: false, error: 'respon harus buat atau tidak_cocok.' }, 400);
        }
        const sesi = await getD1RowById(env, 'grow_select_sesi', sesiId);
        if (!sesi) return json({ ok: false, error: 'Sesi SELECT tidak ditemukan.' }, 404);
        if (String(sesi.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const nowDate = new Date();
        if (!sesi.expires_at || new Date(sesi.expires_at).getTime() <= nowDate.getTime()) {
          return json({ ok: false, expired: true, error: 'Sesi SELECT sudah kedaluwarsa (30 menit).' }, 410);
        }
        if (String(sesi.tahap || '') !== 'tindakan') {
          return json({ ok: false, error: 'Kartu tindakan belum selesai.' }, 400);
        }

        const actor = getActorFromAuth(auth, 'BOS');
        const nowIso = nowDate.toISOString();
        const tz = await getShopTimezone(env, auth.kode);
        const tindakan = parseJsonSafe(sesi.tindakan_json, {});
        const jalur = parseJsonSafe(sesi.jalur_json, []);
        const curVersion = Math.max(1, Number(sesi.version) || 1);
        const nextVersion = curVersion + 1;
        const upd = await d1Run(
          env,
          'UPDATE grow_select_sesi SET status_respon = ?, direspon_pada = ?, oleh_nama = ?, version = ?, updated_at = ? WHERE id = ? AND kedai = ? AND version = ?',
          [respon, nowIso, actor.oleh_nama, nextVersion, nowIso, sesiId, auth.kode, curVersion]
        );
        if ((Number(upd?.meta?.changes) || 0) === 0) {
          const latest = await getD1RowById(env, 'grow_select_sesi', sesiId);
          const sameShop = latest && String(latest.kedai || '').trim().toUpperCase() === auth.kode;
          return json({
            ok: false,
            conflict: true,
            error: 'Sesi SELECT telah diperbarui. Memuat ulang sesi.',
            sesi: sameShop ? formatGrowSelectSessionResponse(latest) : null,
          }, 409);
        }
        await recordGrowKeputusan(env, {
          kedai: auth.kode,
          sumber_jenis: 'select',
          referensi_id: 'select:' + sesiId,
          tanggal: formatYmdInTz(nowDate, tz),
          jenis: 'select_' + String(sesi.pintu || 'sepi'),
          target_id: String(tindakan?.target_id || 'kedai').slice(0, 64),
          aksi_tipe: 'select',
          judul: String(tindakan?.judul || tindakan?.tindakan || '').slice(0, 160),
          keputusan: respon,
          alasan,
          hasil_json: {
            pintu: String(sesi.pintu || ''),
            jalur: Array.isArray(jalur) ? jalur.map((j) => j.label).slice(0, 3) : [],
            perkiraan_hasil_rm: Number(tindakan?.perkiraan_hasil_rm) || 0,
            usaha: String(tindakan?.usaha || 'ringan'),
            modal_rm: Number(tindakan?.modal_rm) || 0,
            sumber: String(sesi.sumber || 'aturan'),
          },
          created_at: nowIso,
        });
        await writeGrowSaranLog(env, ctx, auth, {
          aksi: 'GROW_SELECT_RESPON',
          detail: `SELECT ${sesi.pintu}: ${respon} — ${String(tindakan?.judul || '').slice(0, 80)}`,
          dari: String(sesi.status_respon || ''),
          ke: respon,
          now: nowIso,
        });
        return json(formatGrowSelectSessionResponse({
          ...sesi,
          status_respon: respon,
          direspon_pada: nowIso,
          oleh_nama: actor.oleh_nama,
          version: nextVersion,
          updated_at: nowIso,
        }));
      }

      // ORDER PROXY (/api/order/*)
      const DEFAULT_ORDER_LIST_CUTOFF_DAYS = 2;
      if (path === '/api/order/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const where = ['kedai = ?'];
        const params = [auth.kode];
        if (body?.meja) {
          where.push('meja = ?');
          params.push(String(body.meja).trim());
        }
        const rawCutoff = body?.cutoffIso !== undefined && body?.cutoffIso !== null ? String(body.cutoffIso).trim() : '';
        const hasValidCutoff = !!(rawCutoff && /^\d{4}-\d{2}-\d{2}T/.test(rawCutoff) && Number.isFinite(Date.parse(rawCutoff)));
        const rawEnd = body?.endIso !== undefined && body?.endIso !== null ? String(body.endIso).trim() : '';
        const hasValidEnd = !!(rawEnd && /^\d{4}-\d{2}-\d{2}T/.test(rawEnd) && Number.isFinite(Date.parse(rawEnd)));
        const wantsFull = !auth.isKatalog && auth.role === 'bos' && (body?.full === true || body?.rentangPenuh === true);
        let truncated = false;
        let defaultCutoffApplied = false;
        let appliedCutoffIso = '';
        if (wantsFull) {
          if (hasValidCutoff) {
            where.push('created_at >= ?');
            params.push(rawCutoff);
            appliedCutoffIso = rawCutoff;
          }
        } else if (hasValidCutoff) {
          where.push('created_at >= ?');
          params.push(rawCutoff);
          appliedCutoffIso = rawCutoff;
        } else {
          appliedCutoffIso = new Date(Date.now() - DEFAULT_ORDER_LIST_CUTOFF_DAYS * 86400000).toISOString();
          where.push('created_at >= ?');
          params.push(appliedCutoffIso);
          truncated = true;
          defaultCutoffApplied = true;
        }
        if (hasValidEnd) {
          where.push('created_at < ?');
          params.push(rawEnd);
        }
        await expireStaleDynamicPayments(env, { kedai: auth.kode, meja: body?.meja ? String(body.meja).trim() : '', ctx });
        let rows = await d1All(env, 'orders', 'SELECT * FROM orders WHERE ' + where.join(' AND '), params);
        if (auth.isKatalog) {
          rows = rows.filter((r) => {
            const st = String(r.status || '').toLowerCase();
            return st !== 'selesai' && st !== 'batal';
          });
        } else if (rows.some((r) => String(r.status || '').toLowerCase() === 'tunggu')) {
          try {
            const nowIso = new Date().toISOString();
            const pendingTxs = await d1All(
              env,
              'payment_transactions',
              "SELECT order_ids_json FROM payment_transactions WHERE kedai = ? AND status = 'pending' AND expires_at > ?",
              [auth.kode, nowIso]
            );
            const caraAOrderIds = new Set();
            for (const ptx of pendingTxs) {
              const ids = parseJsonSafe(ptx.order_ids_json, []);
              if (Array.isArray(ids)) {
                for (const oid of ids) {
                  const cleanOid = String(oid || '').trim();
                  if (cleanOid) caraAOrderIds.add(cleanOid);
                }
              }
            }
            if (caraAOrderIds.size > 0) {
              rows = rows.map((r) => {
                if (String(r.status || '').toLowerCase() === 'tunggu' && caraAOrderIds.has(String(r.id || ''))) {
                  return { ...r, pending_cara_a: true };
                }
                return r;
              });
            }
          } catch (_) {}
        }
        if (!auth.isKatalog) {
          rows = await attachPaymentPartsToOrders(env, auth.kode, rows);
        }
        if (auth.isKatalog || auth.role !== 'bos') {
          rows = rows.map(stripKomisiFromOrder);
        }
        const metaResp = {
          ok: true,
          rows,
          truncated,
          default_cutoff_applied: defaultCutoffApplied,
          cutoff_iso: appliedCutoffIso || null,
        };
        if (wantsFull) metaResp.full = true;
        if (hasValidEnd) metaResp.end_iso = rawEnd;
        return json(metaResp);
      }
      if (path === '/api/order/ringkasan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tz = await getShopTimezone(env, auth.kode);
        const rawTgl = String(body?.tanggal || '').trim();
        const hariIni = /^\d{4}-\d{2}-\d{2}$/.test(rawTgl) ? rawTgl : formatYmdInTz(new Date(), tz);
        const kemarin = addDaysYmd(hariIni, -1);
        const bulanIni = hariIni.slice(0, 7);
        let py = parseInt(bulanIni.slice(0, 4), 10);
        let pm = parseInt(bulanIni.slice(5, 7), 10) - 1;
        if (pm === 0) { pm = 12; py -= 1; }
        const bulanLalu = String(py) + '-' + String(pm).padStart(2, '0');
        const mPrevStartIso = localWallTimeToUtcIso(bulanLalu + '-01', 0, 0, 0, 0, tz);
        const mCurrStartIso = localWallTimeToUtcIso(bulanIni + '-01', 0, 0, 0, 0, tz);
        const mNextStartIso = localWallTimeToUtcIso(getNextMonthStartYmd(bulanIni + '-01'), 0, 0, 0, 0, tz);
        const dayKeys = [];
        const dayBounds = [];
        for (let i = 6; i >= 0; i--) {
          const ymd = addDaysYmd(hariIni, -i);
          dayKeys.push(ymd);
          dayBounds.push({
            start: localWallTimeToUtcIso(ymd, 0, 0, 0, 0, tz),
            end: localWallTimeToUtcIso(addDaysYmd(ymd, 1), 0, 0, 0, 0, tz),
          });
        }
        const rawEnd = body?.endIso !== undefined && body?.endIso !== null ? String(body.endIso).trim() : '';
        const hasValidEnd = !!(rawEnd && /^\d{4}-\d{2}-\d{2}T/.test(rawEnd) && Number.isFinite(Date.parse(rawEnd)));
        const totExpr = 'CASE WHEN CAST(o.total AS REAL) > 0 THEN CAST(o.total AS REAL) ELSE COALESCE((SELECT m.harga FROM menus m WHERE m.kedai = o.kedai AND m.nama = o.menu LIMIT 1), 0) * CASE WHEN CAST(o.qty AS REAL) > 0 THEN CAST(o.qty AS REAL) ELSE 1 END END';
        const whereSql = hasValidEnd
          ? "o.kedai = ? AND o.status = 'selesai' AND o.created_at < ?"
          : "o.kedai = ? AND o.status = 'selesai'";
        const sqlParams = [
          mCurrStartIso, mNextStartIso,
          mPrevStartIso, mCurrStartIso,
          dayBounds[5].start, dayBounds[5].end,
          dayBounds[5].start, dayBounds[5].end,
          dayBounds[0].start, dayBounds[0].end,
          dayBounds[1].start, dayBounds[1].end,
          dayBounds[2].start, dayBounds[2].end,
          dayBounds[3].start, dayBounds[3].end,
          dayBounds[4].start, dayBounds[4].end,
          dayBounds[5].start, dayBounds[5].end,
          dayBounds[6].start, dayBounds[6].end,
          auth.kode,
        ];
        if (hasValidEnd) sqlParams.push(rawEnd);
        const aggSql = `SELECT
          COUNT(*) AS order_total,
          COALESCE(SUM(${totExpr}), 0) AS omset_total,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_bulan_ini,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_bulan_lalu,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_kemarin,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN 1 ELSE 0 END), 0) AS order_kemarin,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d0,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d1,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d2,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d3,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d4,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d5,
          COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN ${totExpr} ELSE 0 END), 0) AS omset_d6
        FROM orders o
        WHERE ${whereSql}`;
        const row = (await d1First(env, 'orders', aggSql, sqlParams)) || {};
        const omset7 = {};
        for (let i = 0; i < 7; i++) {
          omset7[dayKeys[i]] = roundUang(row['omset_d' + i] || 0);
        }
        return json({
          ok: true,
          tanggal: hariIni,
          kemarin,
          bulan_ini: bulanIni,
          bulan_lalu: bulanLalu,
          zona_waktu: tz,
          end_iso: hasValidEnd ? rawEnd : null,
          order_total: Number(row.order_total) || 0,
          omset_total: roundUang(row.omset_total || 0),
          omset_bulan_ini: roundUang(row.omset_bulan_ini || 0),
          omset_bulan_lalu: roundUang(row.omset_bulan_lalu || 0),
          omset_kemarin: roundUang(row.omset_kemarin || 0),
          order_kemarin: Number(row.order_kemarin) || 0,
          omset7,
        });
      }
      if (path === '/api/order/status-pelanggan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const meja = String(body?.meja || '').trim();
        if (!meja) {
          return json({ ok: false, error: 'meja wajib diisi.' }, 400);
        }
        const rawIds = Array.isArray(body?.order_ids) ? body.order_ids : [];
        const cleanIds = Array.from(new Set(
          rawIds
            .map((x) => String(x || '').trim())
            .filter((x) => /^[a-zA-Z0-9_-]{3,48}$/.test(x))
        )).slice(0, 30);
        if (!cleanIds.length) {
          return json({ ok: false, error: 'order_ids wajib berisi minimal 1 ID pesanan milik Anda.' }, 400);
        }
        const placeholders = cleanIds.map(() => '?').join(', ');
        const rows = await d1All(
          env,
          'orders',
          `SELECT id, meja, menu, menu_id, qty, status, no_antrian, harga, total, items, created_at, updated_at FROM orders WHERE kedai = ? AND meja = ? AND id IN (${placeholders})`,
          [auth.kode, meja, ...cleanIds]
        );
        const mapped = rows.map((r) => {
          const st = String(r.status || '').trim().toLowerCase();
          return {
            id: r.id,
            $id: r.id,
            meja: r.meja,
            menu: r.menu,
            menu_id: r.menu_id || '',
            qty: r.qty,
            status: st,
            no_antrian: String(r.no_antrian || '').trim(),
            harga: r.harga,
            total: r.total,
            items: r.items || '',
            created_at: r.created_at,
            updated_at: r.updated_at,
          };
        });
        const aktifCount = mapped.filter((r) => r.status !== 'selesai' && r.status !== 'batal').length;
        return json({
          ok: true,
          meja,
          rows: mapped,
          aktif: aktifCount,
          has_active: aktifCount > 0,
        });
      }
      if (path === '/api/order/get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const row = await getD1RowById(env, 'orders', id);
        if (!row) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        return json({ ok: true, row });
      }
      if (path === '/api/order/cek-stok' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, ...(auth.code ? { code: auth.code } : {}), error: auth.error }, auth.status);
        const rawItems = Array.isArray(body?.items) ? body.items : [];
        if (!rawItems.length) return json({ ok: false, error: 'items wajib berupa daftar menu tidak kosong.' }, 400);
        const [allMenus, allRincian, allBahan] = await Promise.all([
          d1All(env, 'menus', 'SELECT id, kedai, nama, stok, cara_stok, ditandai_habis FROM menus WHERE kedai = ?', [auth.kode]),
          d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
          d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
        ]);
        const menuMap = new Map(allMenus.map((m) => [m.id, m]));
        const rincianByMenu = new Map();
        for (const r of allRincian) {
          if (!rincianByMenu.has(r.menu_id)) rincianByMenu.set(r.menu_id, []);
          rincianByMenu.get(r.menu_id).push(r);
        }
        const remMenuStok = new Map();
        for (const m of allMenus) {
          remMenuStok.set(m.id, Math.max(0, Math.floor(Number(m.stok) || 0)));
        }
        const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
        const remBahanVal = new Map();
        for (const b of allBahan) {
          if (isStokBahanKosong(b.stok)) {
            remBahanVal.set(b.id, { mode: 'kosong', sat: normalisasiSatuan(b.satuan), val: null });
            continue;
          }
          const bSat = normalisasiSatuan(b.satuan);
          if (bSat && isSatuanKnown(bSat)) {
            const bi = keBasisSatuan(b.stok, bSat);
            remBahanVal.set(b.id, { mode: 'basis', sat: bSat, val: bi !== null ? bi : 0n });
          } else {
            const sc = decimalToScaledBigInt(b.stok);
            remBahanVal.set(b.id, { mode: 'scaled', sat: bSat, val: sc !== null ? sc : 0n });
          }
        }
        const kurang = [];
        const peringatanBahan = [];
        for (const rawIt of rawItems) {
          const mId = String(rawIt?.menu_id || rawIt?.menuId || '').trim();
          const qtyNum = Number(rawIt?.qty);
          const qtyReq = Number.isFinite(qtyNum) ? Math.floor(qtyNum) : 0;
          if (!mId || qtyReq < 1) {
            kurang.push({ menu_id: mId, nama: String(rawIt?.nama || mId || ''), diminta: qtyReq, tersedia: 0, habis: true });
            continue;
          }
          const m = menuMap.get(mId);
          if (!m) {
            kurang.push({ menu_id: mId, nama: String(rawIt?.nama || mId), diminta: qtyReq, tersedia: 0, habis: true });
            continue;
          }
          const namaMenu = String(m.nama || rawIt?.nama || mId);
          if (Number(m.ditandai_habis) === 1) {
            kurang.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: 0, habis: true });
            continue;
          }
          const caraMenuCek = normCaraStok(m.cara_stok);
          if (caraMenuCek === 'tidak') {
            continue;
          }
          const rRows = rincianByMenu.get(m.id) || [];
          if (caraMenuCek === 'resep') {
            if (!rRows.length) {
              continue;
            }
            let maxPorsi = Infinity;
            const reqPerPorsiList = [];
            for (const r of rRows) {
              const b = bahanMap.get(r.bahan_id);
              const rv = remBahanVal.get(r.bahan_id);
              const qPer = Number(r.qty) || 0;
              if (!b || !rv || qPer <= 0) { maxPorsi = 0; break; }
              if (rv.mode === 'kosong') continue;
              if (rv.mode === 'basis') {
                const rSat = normalisasiSatuan(r.satuan) || rv.sat;
                if (!rSat || !satuanSekeluarga(rv.sat, rSat)) { maxPorsi = 0; break; }
                const needPer = keBasisSatuan(qPer, rSat);
                if (needPer === null || needPer <= 0n) { maxPorsi = 0; break; }
                const can = rv.val > 0n ? Number(rv.val / needPer) : 0;
                if (can < maxPorsi) maxPorsi = can;
                reqPerPorsiList.push({ id: b.id, needPer });
              } else {
                const rSat = normalisasiSatuan(r.satuan) || rv.sat;
                if ((rv.sat && rSat !== rv.sat) || (!rv.sat && rSat)) { maxPorsi = 0; break; }
                const needPer = decimalToScaledBigInt(qPer);
                if (needPer === null || needPer <= 0n) { maxPorsi = 0; break; }
                const can = rv.val > 0n ? Number(rv.val / needPer) : 0;
                if (can < maxPorsi) maxPorsi = can;
                reqPerPorsiList.push({ id: b.id, needPer });
              }
            }
            // Kunci lunak kira resep: pesanan tetap diterima walau bahan 0 atau minus; hanya catat peringatan non-blocking.
            if (maxPorsi === Infinity) continue;
            const safeMax = Number.isFinite(maxPorsi) ? Math.max(0, maxPorsi) : 0;
            if (safeMax < qtyReq && !(auth.isKatalog || auth.role === 'dapur')) {
              peringatanBahan.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: safeMax });
            }
            for (const rq of reqPerPorsiList) {
              const rv = remBahanVal.get(rq.id);
              if (rv && rv.val !== null) rv.val = rv.val - (rq.needPer * BigInt(qtyReq));
            }
          } else {
            const avail = remMenuStok.get(m.id) || 0;
            if (avail < qtyReq) {
              kurang.push({ menu_id: m.id, nama: namaMenu, diminta: qtyReq, tersedia: avail, habis: avail <= 0 });
              remMenuStok.set(m.id, 0);
            } else {
              remMenuStok.set(m.id, avail - qtyReq);
            }
          }
        }
        if (kurang.length > 0) {
          return json({
            ok: false,
            insufficientStock: true,
            error: 'Maaf, beberapa menu di keranjang melebihi ketersediaan.',
            kurang,
          }, 400);
        }
        const cekResp = { ok: true, kurang: [] };
        if (peringatanBahan.length > 0 && !(auth.isKatalog || auth.role === 'dapur')) {
          cekResp.peringatan_bahan = peringatanBahan;
        }
        return json(cekResp);
      }
      if (path === '/api/order/create-batch' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, ...(auth.code ? { code: auth.code } : {}), error: auth.error }, auth.status);
        const lis = auth.lisensi || await findLicenseByKode(env, auth.kode);
        const tzOrder = await getShopTimezone(env, auth.kode);
        if (!isLicenseActiveServer(lis, tzOrder)) {
          const msg = isLicenseSetupServer(lis)
            ? 'Cabang belum aktif (masih status setup), belum bisa menerima order. Aktifkan paket dulu.'
            : 'Trial habis, tidak bisa buat order baru';
          return json({ ok: false, error: msg }, 403);
        }
        const rawSaluran = auth.isKatalog ? '' : String(body?.saluran || '').trim();
        const rawSaluranOrderNo = body?.saluran_order_no || '';
        const meja = String(body?.meja || (auth.isKiosk ? auth.kioskSlot : '') || '').trim();
        if (!meja && !rawSaluran) return json({ ok: false, error: 'meja wajib diisi.' }, 400);
        const rawTip = String(body?.tip || '').trim().toLowerCase();
        if (auth.isKiosk && rawTip !== 'dine' && rawTip !== 'takeaway') {
          return json({ ok: false, error: 'Pilih Dine In (D) atau Take Away (T) terlebih dahulu.' }, 400);
        }
        const tipFinal = rawSaluran ? 'takeaway' : (rawTip === 'takeaway' ? 'takeaway' : 'dine');
        const rawItems = Array.isArray(body?.items) ? body.items : [];
        if (!rawItems.length || rawItems.length > 50) {
          return json({ ok: false, error: 'Keranjang harus berisi 1 sampai 50 item.' }, 400);
        }
        const parsedReqItems = [];
        for (const it of rawItems) {
          const mid = String(it?.menu_id || '').trim();
          const qty = Math.floor(Number(it?.qty));
          if (!mid || !Number.isInteger(qty) || qty < 1 || qty > 99) {
            return json({ ok: false, error: 'Item keranjang tidak valid.' }, 400);
          }
          const rawExpTotal = (it?.expected_total !== undefined && it?.expected_total !== null && String(it.expected_total).trim() !== '')
            ? Number(it.expected_total) : null;
          const rawHarga = (it?.harga !== undefined && it?.harga !== null && String(it.harga).trim() !== '')
            ? Number(it.harga) : null;
          const rawHargaManual = (!auth.isKatalog && it?.harga_manual !== undefined && it?.harga_manual !== null && String(it.harga_manual).trim() !== '')
            ? Number(it.harga_manual) : null;
          parsedReqItems.push({
            menu_id: mid,
            qty,
            catatan: String(it?.catatan || '').trim().slice(0, 120),
            varian: String(it?.varian || '').trim().slice(0, 50),
            expected_total: Number.isFinite(rawExpTotal) ? rawExpTotal : null,
            client_harga: Number.isFinite(rawHarga) ? rawHarga : null,
            harga_manual: Number.isFinite(rawHargaManual) ? rawHargaManual : null,
          });
        }
        const rawTopRowId = String(body?.rowId || '').trim();
        const rawFirstItemRowId = String((rawItems[0] && rawItems[0].rowId) || '').trim();
        const rawBatchRowId = rawTopRowId || rawFirstItemRowId;
        const cleanedBatchKey = rawBatchRowId.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
        const batchKey = (cleanedBatchKey && /^[a-zA-Z0-9]/.test(cleanedBatchKey)) ? cleanedBatchKey : '';
        const scopedBatchId = batchKey
          ? 'b_' + Array.from(
              new Uint8Array(
                await crypto.subtle.digest(
                  'SHA-256',
                  new TextEncoder().encode(String(auth.kode || '').trim().toUpperCase() + ':' + batchKey)
                )
              ),
              (b) => b.toString(16).padStart(2, '0')
            ).join('').slice(0, 30)
          : '';

        const buildDuplicateBatchResponse = async () => {
          if (!scopedBatchId) return null;
          const legacyKey = batchKey.slice(0, 36);
          const existingFirst = await d1First(
            env,
            'orders',
            'SELECT * FROM orders WHERE (id = ? OR id = ?) AND kedai = ? LIMIT 1',
            [scopedBatchId, legacyKey, auth.kode]
          );
          if (!existingFirst) return null;
          const existingMeta = parseOrderMetaServer(existingFirst.items);
          const existingGrup = String(existingMeta.g || '').trim();
          let existingRows = [existingFirst];
          if (existingGrup) {
            const escapedGrup = existingGrup.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
            const likePattern = '%"g":"' + escapedGrup + '"%';
            const peers = await d1All(
              env,
              'orders',
              "SELECT * FROM orders WHERE kedai = ? AND items LIKE ? ESCAPE '\\' ORDER BY created_at ASC, id ASC",
              [auth.kode, likePattern]
            );
            const matched = peers.filter((r) => String(parseOrderMetaServer(r.items).g || '').trim() === existingGrup);
            if (matched.length > 0) {
              existingRows = [existingFirst, ...matched.filter((r) => r.id !== existingFirst.id)];
            }
          }
          const existingIds = existingRows.map((r) => r.id);
          let issuedDupToken = '';
          if (auth.isKatalog) {
            const reqMejaToken = getMejaTokenFromRequest(request, body);
            issuedDupToken = await attachOrderToMejaSession(env, {
              kedai: auth.kode,
              meja: existingFirst.meja || meja,
              orderIds: existingIds,
              token: reqMejaToken,
            });
          }
          const gwStatusDup = auth.isKatalog ? await getGatewayStatusPublic(env, auth.kode).catch(() => ({ cara_a_aktif: false })) : { cara_a_aktif: false };
          return {
            ok: true,
            duplicateIgnored: true,
            row: existingFirst,
            rows: existingRows,
            orderIds: existingIds,
            grup: existingGrup,
            grupId: existingGrup,
            tip: existingMeta.tip || tipFinal,
            meja: existingFirst.meja || meja,
            cara_a_aktif: Boolean(gwStatusDup && gwStatusDup.cara_a_aktif),
            ...(issuedDupToken ? { meja_session_token: issuedDupToken } : {}),
          };
        };

        // Cek duplikat SEBELUM validasi stok agar retry order yang menghabiskan stok tetap aman
        if (scopedBatchId) {
          const dupResp = await buildDuplicateBatchResponse();
          if (dupResp) return json(dupResp);
        }

        let saluranInfo = null;
        let promoPlatformSen = 0;
        let ongkirPlatformSen = 0;
        let diskaunPlatformSen = 0;
        if (rawSaluran) {
          if (auth.role !== 'bos' && auth.role !== 'kasir') {
            return json({ ok: false, error: 'Hanya BOS atau Kasir yang boleh membuat order saluran.' }, 403);
          }
          const resolvedSal = await resolveChannelForOrder(env, auth.kode, rawSaluran, rawSaluranOrderNo);
          if (!resolvedSal.ok) {
            return json({ ok: false, error: resolvedSal.error }, resolvedSal.status || 400);
          }
          saluranInfo = resolvedSal;
          const parsePlatformSen = (rawSenVal, rawUnitVal, label) => {
            if (rawSenVal !== undefined && rawSenVal !== null && String(rawSenVal).trim() !== '') {
              const n = Number(rawSenVal);
              if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label} tidak boleh negatif.` };
              return { ok: true, sen: Math.round(n) };
            }
            if (rawUnitVal !== undefined && rawUnitVal !== null && String(rawUnitVal).trim() !== '') {
              const n = Number(rawUnitVal);
              if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label} tidak boleh negatif.` };
              return { ok: true, sen: Math.round(n * 100) };
            }
            return { ok: true, sen: 0 };
          };
          const pPromo = parsePlatformSen(body?.promo_platform_sen, body?.promo_platform, 'Promo platform');
          if (!pPromo.ok) return json({ ok: false, error: pPromo.error }, 400);
          const pOngkir = parsePlatformSen(body?.ongkir_platform_sen, body?.ongkir_platform, 'Ongkir platform');
          if (!pOngkir.ok) return json({ ok: false, error: pOngkir.error }, 400);
          const pDiskaun = parsePlatformSen(body?.diskaun_platform_sen, body?.diskaun_platform, 'Diskaun platform');
          if (!pDiskaun.ok) return json({ ok: false, error: pDiskaun.error }, 400);
          promoPlatformSen = pPromo.sen;
          ongkirPlatformSen = pOngkir.sen;
          diskaunPlatformSen = pDiskaun.sen;
        }

        let orderMeja = meja || (saluranInfo ? `${saluranInfo.channel.nama} #${saluranInfo.orderNo}` : '');
        let enforceExclusiveMeja = false;
        let kioskModeForOrder = 'pelayan';
        if (auth.isKiosk) {
          const [modeRestoranRowK, kioskCfgRow, menuQrCfgRowK] = await Promise.all([
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['mode_restoran_' + auth.kode]),
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['kiosk_config_' + auth.kode]),
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['menu_qr_config_' + auth.kode]),
          ]);
          const resolvedModeK = resolveModeRestoran({ modeRestoranRow: modeRestoranRowK, kioskCfgRow, menuQrCfgRow: menuQrCfgRowK });
          kioskModeForOrder = resolvedModeK.kiosk_mode;
          if (tipFinal === 'dine' && kioskModeForOrder === 'pelayan') {
            const reqMejaAntar = String(body?.meja_antar || '').trim();
            if (!reqMejaAntar) {
              return json({ ok: false, error: 'Pilih meja terlebih dahulu.' }, 400);
            }
            const existingMejasKiosk = await d1All(env, 'mejas', 'SELECT nama FROM mejas WHERE kedai = ?', [auth.kode]);
            const matchedMeja = existingMejasKiosk.find(
              (m) => String(m.nama || '').trim().toLowerCase() === reqMejaAntar.toLowerCase()
            );
            if (!matchedMeja) {
              return json({ ok: false, error: 'Meja tidak ditemukan di toko ini.' }, 400);
            }
            orderMeja = String(matchedMeja.nama || reqMejaAntar).trim();
            enforceExclusiveMeja = true;
            const activeAtMeja = await d1First(
              env,
              'orders',
              "SELECT id, no_antrian FROM orders WHERE kedai = ? AND LOWER(TRIM(meja)) = LOWER(TRIM(?)) AND status NOT IN ('selesai', 'batal') LIMIT 1",
              [auth.kode, orderMeja]
            );
            if (activeAtMeja) {
              return json({
                ok: false,
                code: 'MEJA_PENUH',
                meja: orderMeja,
                error: 'Maaf, ' + orderMeja + ' baru saja dipakai, silakan pilih meja lain',
              }, 409);
            }
          }
        }

        const uniqMenuIds = Array.from(new Set(parsedReqItems.map((x) => x.menu_id)));
        const hasVarian = parsedReqItems.some((x) => Boolean(x.varian));
        const loadRincianDanBahanForMenus = async () => {
          const fallbackAll = async () => {
            const [rRows, bRows] = await Promise.all([
              d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ?', [auth.kode]),
              d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]),
            ]);
            return { allRincian: rRows, allBahan: bRows, filtered: false };
          };
          if (!uniqMenuIds.length) {
            return { allRincian: [], allBahan: [], filtered: true };
          }
          try {
            const chunkSize = 90;
            const rRows = [];
            for (let i = 0; i < uniqMenuIds.length; i += chunkSize) {
              const part = uniqMenuIds.slice(i, i + chunkSize);
              const ph = part.map(() => '?').join(', ');
              const fetched = await d1All(
                env,
                'rincian_menu',
                'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id IN (' + ph + ')',
                [auth.kode, ...part]
              );
              if (Array.isArray(fetched) && fetched.length) rRows.push(...fetched);
            }
            const usedBahanIds = Array.from(new Set(rRows.map((r) => r && r.bahan_id).filter(Boolean)));
            if (!usedBahanIds.length) {
              return { allRincian: rRows, allBahan: [], filtered: true };
            }
            const bRows = [];
            for (let i = 0; i < usedBahanIds.length; i += chunkSize) {
              const part = usedBahanIds.slice(i, i + chunkSize);
              const ph = part.map(() => '?').join(', ');
              const fetched = await d1All(
                env,
                'bahan',
                'SELECT * FROM bahan WHERE kedai = ? AND id IN (' + ph + ')',
                [auth.kode, ...part]
              );
              if (Array.isArray(fetched) && fetched.length) bRows.push(...fetched);
            }
            return { allRincian: rRows, allBahan: bRows, filtered: true };
          } catch (_) {
            return await fallbackAll();
          }
        };
        const [menuMap, pajakSettingRow, menuOpsiSettingRow, currencyRow, rincianBahanRes] = await Promise.all([
          getD1RowsByIds(env, 'menus', uniqMenuIds),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          hasVarian
            ? d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['menu_opsi_' + auth.kode])
            : Promise.resolve(null),
          getShopCurrency(env, auth.kode),
          loadRincianDanBahanForMenus(),
        ]);
        const allRincian = rincianBahanRes.allRincian;
        let allBahan = rincianBahanRes.allBahan;
        const isRincianBahanFiltered = Boolean(rincianBahanRes.filtered);
        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});
        const menuOpsiMap = parseJsonSafe(menuOpsiSettingRow && menuOpsiSettingRow.value, {});
        const orderCurrency = String(currencyRow || '').trim().toUpperCase();
        if (!orderCurrency) {
          return json({ ok: false, code: 'NEGARA_REQUIRED', error: 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' }, 400);
        }
        const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
        const variantNeedsByItemIdx = new Map();
        if (hasVarian && menuOpsiMap && typeof menuOpsiMap === 'object') {
          const missingVarBahanIds = new Set();
          let needAllBahanForNameLookup = false;
          for (let vi = 0; vi < parsedReqItems.length; vi++) {
            const it = parsedReqItems[vi];
            if (!it.varian) continue;
            const vNeeds = extractVariantBahanNeedsServer({
              menuId: it.menu_id,
              qty: it.qty,
              varianStr: it.varian,
              menuOpsiMap,
            });
            if (vNeeds.length) {
              variantNeedsByItemIdx.set(vi, vNeeds);
              for (const vn of vNeeds) {
                if (vn.bahan_id && !bahanMap.has(vn.bahan_id)) {
                  missingVarBahanIds.add(vn.bahan_id);
                } else if (!vn.bahan_id) {
                  needAllBahanForNameLookup = true;
                }
              }
            }
          }
          if (needAllBahanForNameLookup) {
            const fetchedAll = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
            allBahan = fetchedAll;
            bahanMap.clear();
            for (const b of fetchedAll) bahanMap.set(b.id, b);
          } else if (missingVarBahanIds.size > 0) {
            const missArr = Array.from(missingVarBahanIds);
            for (let ci = 0; ci < missArr.length; ci += 90) {
              const part = missArr.slice(ci, ci + 90);
              const ph = part.map(() => '?').join(', ');
              const fetchedExtra = await d1All(
                env,
                'bahan',
                'SELECT * FROM bahan WHERE kedai = ? AND id IN (' + ph + ')',
                [auth.kode, ...part]
              );
              for (const b of (fetchedExtra || [])) {
                if (b && b.id && !bahanMap.has(b.id)) {
                  bahanMap.set(b.id, b);
                  allBahan.push(b);
                }
              }
            }
          }
        }
        const bahanByNormName = new Map();
        for (const b of bahanMap.values()) {
          const nk = String(b && b.nama || '').trim().toLowerCase().replace(/\s+/g, ' ');
          if (nk && !bahanByNormName.has(nk)) bahanByNormName.set(nk, b);
        }
        const rincianByMenu = new Map();
        for (const r of allRincian) {
          if (!rincianByMenu.has(r.menu_id)) rincianByMenu.set(r.menu_id, []);
          rincianByMenu.get(r.menu_id).push(r);
        }

        const isStaffOrder = !auth.isKatalog;
        const allowNegative = isStaffOrder && (auth.role === 'bos' || auth.role === 'kasir');
        const hideBahanInfo = Boolean(auth.isKatalog || auth.role === 'dapur');
        const status = auth.isKatalog ? 'tunggu' : 'baru';

        // Validasi keberadaan, status habis, dan stok gabungan seluruh keranjang sebelum menulis ke DB
        const porsiNeedByMenu = new Map();
        const bahanNeedBasisMap = new Map();
        const kurang = [];
        for (let itemIdx = 0; itemIdx < parsedReqItems.length; itemIdx++) {
          const it = parsedReqItems[itemIdx];
          const mRow = menuMap.get(it.menu_id);
          if (!mRow || String(mRow.kedai || '').trim().toUpperCase() !== auth.kode) {
            return json({ ok: false, error: 'Menu tidak ditemukan di toko ini: ' + it.menu_id }, 404);
          }
          if (Number(mRow.ditandai_habis) === 1) {
            kurang.push({ menu_id: it.menu_id, nama: mRow.nama || it.menu_id, alasan: 'habis' });
            continue;
          }
          const cara = normCaraStok(mRow.cara_stok);
          if (cara === 'porsi') {
            porsiNeedByMenu.set(it.menu_id, (porsiNeedByMenu.get(it.menu_id) || 0) + it.qty);
          } else if (cara === 'resep') {
            const rincianRows = rincianByMenu.get(it.menu_id) || [];
            for (const r of rincianRows) {
              const b = bahanMap.get(r.bahan_id);
              if (!b || isStokBahanKosong(b.stok)) continue;
              const qtyPer = Number(r.qty) || 0;
              if (qtyPer <= 0) continue;
              const bSat = normalisasiSatuan(b.satuan);
              const rSat = normalisasiSatuan(r.satuan) || bSat;
              let needVal = null;
              let isScaled = false;
              if (bSat && rSat && isSatuanKnown(bSat) && isSatuanKnown(rSat) && satuanSekeluarga(bSat, rSat)) {
                const needPerBasis = keBasisSatuan(qtyPer, rSat);
                if (needPerBasis !== null && needPerBasis > 0n) needVal = needPerBasis * BigInt(it.qty);
              } else if ((!bSat && !rSat) || (bSat && rSat && bSat === rSat)) {
                const needPerScaled = decimalToScaledBigInt(qtyPer);
                if (needPerScaled !== null && needPerScaled > 0n) { needVal = needPerScaled * BigInt(it.qty); isScaled = true; }
              } else if (isStaffOrder) {
                return json({
                  ok: false,
                  insufficientStock: true,
                  tersedia: 0,
                  error: hideBahanInfo
                    ? 'Maaf, ketersediaan "' + (mRow.nama || it.menu_id) + '" tidak mencukupi.'
                    : 'Satuan rincian "' + (r.satuan || '') + '" tidak sekeluarga dengan bahan "' + (b.nama || r.bahan_id) + '" (' + (b.satuan || '') + ').',
                }, 400);
              }
              if (needVal !== null) {
                const prev = bahanNeedBasisMap.get(b.id) || { total: 0n, isScaled, b, sampleMenu: mRow.nama || it.menu_id, menuId: it.menu_id };
                prev.total += needVal;
                bahanNeedBasisMap.set(b.id, prev);
              }
            }
          }
          // Potong bahan tambahan varian berbayar HANYA dari menu_id ini (tidak pernah dobel resep utama)
          const vNeeds = variantNeedsByItemIdx.get(itemIdx) || [];
          for (const vn of vNeeds) {
            const b = (vn.bahan_id && bahanMap.get(vn.bahan_id)) || bahanByNormName.get(String(vn.nama || '').trim().toLowerCase().replace(/\s+/g, ' '));
            if (!b || isStokBahanKosong(b.stok)) continue;
            const bSat = normalisasiSatuan(b.satuan);
            const rSat = normalisasiSatuan(vn.satuan) || bSat;
            let needVal = null;
            let isScaled = false;
            if (bSat && rSat && isSatuanKnown(bSat) && isSatuanKnown(rSat) && satuanSekeluarga(bSat, rSat)) {
              const needPerBasis = keBasisSatuan(vn.qtyPer, rSat);
              if (needPerBasis !== null && needPerBasis > 0n) needVal = needPerBasis * BigInt(it.qty);
            } else if ((!bSat && !rSat) || (bSat && rSat && bSat === rSat)) {
              const needPerScaled = decimalToScaledBigInt(vn.qtyPer);
              if (needPerScaled !== null && needPerScaled > 0n) { needVal = needPerScaled * BigInt(it.qty); isScaled = true; }
            }
            if (needVal !== null && needVal > 0n) {
              const prev = bahanNeedBasisMap.get(b.id) || { total: 0n, isScaled, b, sampleMenu: mRow.nama || it.menu_id, menuId: it.menu_id };
              if (prev.isScaled === isScaled) {
                prev.total += needVal;
                bahanNeedBasisMap.set(b.id, prev);
              }
            }
          }
        }
        for (const [mid, totalQty] of porsiNeedByMenu.entries()) {
          const mRow = menuMap.get(mid);
          const avail = Math.max(0, Math.floor(Number(mRow && mRow.stok) || 0));
          if (avail < totalQty && !allowNegative) {
            kurang.push({ menu_id: mid, nama: (mRow && mRow.nama) || mid, tersedia: avail, diminta: totalQty });
          }
        }
        if (!isStaffOrder) {
          for (const entry of bahanNeedBasisMap.values()) {
            const bSat = normalisasiSatuan(entry.b.satuan);
            const availVal = entry.isScaled ? decimalToScaledBigInt(entry.b.stok) : keBasisSatuan(entry.b.stok, bSat);
            if (availVal !== null && availVal < entry.total) {
              kurang.push({ menu_id: entry.menuId, nama: entry.sampleMenu, alasan: 'stok_kurang' });
            }
          }
        }
        if (kurang.length > 0) {
          return json({
            ok: false,
            insufficientStock: true,
            kurang,
            error: 'Maaf, beberapa menu di keranjang sedang habis atau stoknya tidak mencukupi.',
          }, 400);
        }

        const rawReqGrup = isStaffOrder ? String(body?.grup || body?.grupId || '').trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) : '';
        const grupId = rawReqGrup || ('K' + makeRowIdSafe().slice(0, 12));
        const now = new Date().toISOString();
        const isMenuQrOrder = Boolean(auth.isKatalog && !auth.isKiosk);
        let menuQrMode = 'pelayan';
        let qrPayMode = '';
        let pelayanVal = isStaffOrder ? String(body?.pelayan || '').slice(0, 60) : '';
        let kasirVal = isStaffOrder ? (saluranInfo ? String(body?.kasir || body?.pelayan || '').slice(0, 60) : String(body?.kasir || '').slice(0, 60)) : '';
        let bayarLabel = auth.isKiosk
          ? String(body?.bayar_label || '').trim().slice(0, 40)
          : (saluranInfo ? saluranInfo.channel.nama : (isStaffOrder ? String(body?.bayar || '').trim().slice(0, 40) : ''));
        let shouldAssignMenuAntrian = isStaffOrder;
        if (auth.isKiosk) {
          const reqPayModeRawK = String(body?.pay_mode || '').trim().toLowerCase();
          const reqBayarLowerK = bayarLabel.toLowerCase();
          const isOnlineReqK = reqPayModeRawK === 'online' || reqBayarLowerK === 'bayar online';
          if (kioskModeForOrder === 'self_service') {
            if (isOnlineReqK) {
              qrPayMode = 'online';
              bayarLabel = 'Bayar Online';
            } else {
              qrPayMode = 'kasir';
              bayarLabel = 'Bayar di Kasir';
            }
          } else {
            if (isOnlineReqK) {
              qrPayMode = 'online';
              bayarLabel = 'Bayar Online';
            } else {
              qrPayMode = 'nanti';
              bayarLabel = 'Bayar Nanti';
            }
          }
        } else if (isMenuQrOrder) {
          const [modeRestoranRowQ, kioskCfgRowQ, menuQrCfgRow] = await Promise.all([
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['mode_restoran_' + auth.kode]),
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['kiosk_config_' + auth.kode]),
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['menu_qr_config_' + auth.kode]),
          ]);
          const resolvedModeQ = resolveModeRestoran({ modeRestoranRow: modeRestoranRowQ, kioskCfgRow: kioskCfgRowQ, menuQrCfgRow });
          menuQrMode = resolvedModeQ.menu_qr_mode;
          const reqPayModeRaw = String(body?.pay_mode || '').trim().toLowerCase();
          const reqBayarLabelRaw = String(body?.bayar_label || '').trim().slice(0, 40);
          const reqBayarLower = reqBayarLabelRaw.toLowerCase();
          const isOnlineReq = reqPayModeRaw === 'online' || reqBayarLower === 'bayar online';
          if (menuQrMode === 'self_service') {
            if (isOnlineReq) {
              qrPayMode = 'online';
              bayarLabel = 'Bayar Online';
            } else {
              qrPayMode = 'kasir';
              bayarLabel = 'Bayar di Kasir';
              shouldAssignMenuAntrian = true;
            }
          } else {
            if (isOnlineReq) {
              qrPayMode = 'online';
              bayarLabel = 'Bayar Online';
            } else {
              qrPayMode = 'nanti';
              const isExplicitNanti = reqPayModeRaw === 'nanti' || reqBayarLower === 'bayar nanti';
              bayarLabel = isExplicitNanti ? 'Bayar Nanti' : reqBayarLabelRaw;
              shouldAssignMenuAntrian = isExplicitNanti;
            }
          }
        } else if (isStaffOrder && bayarLabel && !saluranInfo) {
          const negCreate = await getShopNegara(env, auth.kode);
          if (!isPaymentMethodAllowedForNegara(bayarLabel, negCreate.negara)) {
            const ownMt = getMetodeNonTunaiForNegara(negCreate.negara);
            return json({
              ok: false,
              code: 'METODE_BAYAR_NEGARA_MISMATCH',
              error: 'Metode bayar "' + bayarLabel + '" tidak tersedia untuk negara warung ini (' + negCreate.negara + '). Gunakan ' + (ownMt || 'metode negara Anda') + '.',
            }, 400);
          }
        }
        await ensureAkunTables(env).catch(() => {});

        const actor = getActorFromAuth(auth, pelayanVal || kasirVal || (auth.isKatalog ? 'Katalog' : ''));
        const batchStmts = [];
        const createdIds = [];
        const createdSnapshots = [];
        const priceNotices = [];
        const priceAdjustLogs = [];
        let subtotalServer = 0;
        let totalServer = 0;
        const kioskSlotLabel = auth.isKiosk
          ? (Number.isFinite(Number(auth.kioskSlot)) && Number(auth.kioskSlot) > 0
              ? ('Kiosk' + Number(auth.kioskSlot))
              : String(meja || '').trim())
          : '';
        const staffSrc = isStaffOrder ? String(body?.src || (auth.role === 'pelayan' ? 'pelayan' : 'kasir')).trim().slice(0, 20) : '';
        const tolEps = ORDER_TOTAL_TOLERANCE + 1e-9;

        for (let idx = 0; idx < parsedReqItems.length; idx++) {
          const it = parsedReqItems[idx];
          const mRow = menuMap.get(it.menu_id);
          const metaObj = { g: grupId, tip: tipFinal };
          if (auth.isKiosk) {
            metaObj.src = 'kiosk';
            metaObj.slot = kioskSlotLabel;
            metaObj.qrm = kioskModeForOrder;
            metaObj.qrp = qrPayMode;
          } else if (isMenuQrOrder) {
            metaObj.qrm = menuQrMode;
            metaObj.qrp = qrPayMode;
          } else if (staffSrc) {
            metaObj.src = staffSrc;
          }
          if (it.catatan) metaObj.c = it.catatan;
          if (it.varian) metaObj.v = it.varian;
          const itemsStr = JSON.stringify(metaObj).slice(0, 255);
          const basePricing = computeServerOrderPricing({
            menuRow: mRow,
            qty: it.qty,
            itemsStr,
            meja: orderMeja,
            pajakCfg,
            menuOpsiMap,
            currency: currencyRow,
          });
          let pricing = basePricing;
          let saluranHargaManual = 0;
          let saluranKomisenSen = 0;
          let salTaxSen = 0;
          if (saluranInfo) {
            const salPrice = computeSaluranPriceUnit({
              basePrice: basePricing.basePrice,
              discPersen: basePricing.discPersen,
              extraHarga: basePricing.extraHarga,
              markupPersen: saluranInfo.channel.markup_persen,
              manualHargaUnit: it.harga_manual,
              currency: currencyRow,
            });
            saluranHargaManual = salPrice.isManual ? 1 : 0;
            const salSubtotal = Math.round(salPrice.hargaUnit * it.qty * 100) / 100;
            const salTax = hitungPajakDanServiceServer(salSubtotal, pajakCfg, 'takeaway', currencyRow);
            salTaxSen = Math.round((Number(salTax && salTax.pajakNilai) || 0) * 100);
            saluranKomisenSen = computeSaluranKomisenSen(Math.round(salSubtotal * 100), saluranInfo.channel.komisen_persen);
            pricing = {
              ...basePricing,
              hargaAsliUnit: salPrice.hargaAsliUnit,
              hargaUnit: salPrice.hargaUnit,
              subtotal: salSubtotal,
              tipeOrder: 'takeaway',
              servicePersen: salTax.servicePersen,
              serviceNilai: salTax.serviceNilai,
              pajakPersen: salTax.pajakPersen,
              pajakLabel: salTax.pajakLabel,
              pajakNilai: salTax.pajakNilai,
              termasukPajak: salTax.termasukPajak,
              totalDenganPajak: salTax.totalAkhir,
            };
          }
          subtotalServer = roundSen(subtotalServer + pricing.subtotal);
          totalServer = roundSen(totalServer + pricing.totalDenganPajak);
          const rid = (idx === 0 && scopedBatchId) ? scopedBatchId : makeRowIdSafe();
          const hargaStr = String(pricing.hargaUnit);
          const totalStr = String(pricing.subtotal);
          const hargaAsli = roundSen(pricing.hargaAsliUnit);
          const diskon = pricing.discPersen;
          const modalSnapshotVal = (mRow && mRow.modal !== undefined && mRow.modal !== null && Number.isFinite(Number(mRow.modal))) ? Number(mRow.modal) : 0;

          if (isStaffOrder) {
            const hasClientTotal = it.expected_total !== null;
            const hasClientHarga = it.client_harga !== null;
            const diffPreTax = hasClientTotal ? Math.abs(it.expected_total - pricing.subtotal) : 0;
            const diffWithTax = hasClientTotal ? Math.abs(it.expected_total - pricing.totalDenganPajak) : 0;
            const diffHarga = hasClientHarga ? Math.abs(it.client_harga - pricing.hargaUnit) : 0;
            const priceAdjusted = (hasClientTotal && diffPreTax > tolEps && diffWithTax > tolEps)
              || (!hasClientTotal && hasClientHarga && diffHarga > tolEps);
            if (priceAdjusted) {
              const clientVal = hasClientTotal ? it.expected_total : it.client_harga;
              const notice = 'Total ' + (mRow.nama || it.menu_id) + ' disesuaikan ke harga server ' + pricing.subtotal + ' (nilai dari klien: ' + clientVal + ').';
              priceNotices.push(notice);
              const selisihTotal = hasClientTotal ? Math.round((pricing.subtotal - it.expected_total) * 100) / 100 : 0;
              const logDetail = ('Order ' + rid + ' • ' + (mRow.nama || it.menu_id) + ' x' + it.qty
                + ' • klien=' + (hasClientTotal ? it.expected_total : '-') + ' (harga=' + (hasClientHarga ? it.client_harga : '-') + ')'
                + ' • server=' + pricing.subtotal + ' (selisih=' + selisihTotal + ')').slice(0, 255);
              priceAdjustLogs.push({ order_id: rid, dari: String(clientVal), ke: String(pricing.subtotal) });
              batchStmts.push(
                env.DB.prepare(
                  'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
                ).bind(
                  makeRowIdSafe('log_prc_' + rid.slice(0, 16) + '_' + Date.now().toString(36)),
                  auth.kode,
                  'SELISIH_TOTAL_ORDER',
                  logDetail,
                  String(actor.oleh_nama || auth.role || 'SISTEM').slice(0, 60),
                  String(clientVal),
                  String(pricing.subtotal),
                  now,
                  now
                )
              );
            }
          }

          const itemPromoSen = saluranInfo && idx === 0 ? promoPlatformSen : 0;
          const itemOngkirSen = saluranInfo && idx === 0 ? ongkirPlatformSen : 0;
          const itemDiskaunSen = saluranInfo && idx === 0 ? diskaunPlatformSen : 0;
          createdIds.push(rid);
          const snap = {
            id: rid,
            $id: rid,
            kedai: auth.kode,
            meja: orderMeja,
            menu: mRow.nama || it.menu_id,
            menu_id: it.menu_id,
            qty: it.qty,
            status,
            no_antrian: '',
            harga: hargaStr,
            total: totalStr,
            harga_asli: hargaAsli,
            diskon,
            pelayan: pelayanVal,
            kasir: kasirVal,
            bayar: bayarLabel,
            items: itemsStr,
            mata_uang: orderCurrency,
            created_at: now,
            updated_at: now,
          };
          if (saluranInfo) {
            snap.saluran = saluranInfo.channel.kode;
            snap.saluran_nama = saluranInfo.channel.nama;
            snap.saluran_order_no = saluranInfo.orderNo;
            snap.saluran_komisen_persen = saluranInfo.channel.komisen_persen;
            snap.saluran_komisen_sen = saluranKomisenSen;
            snap.saluran_markup_persen = saluranInfo.channel.markup_persen;
            snap.saluran_harga_manual = saluranHargaManual;
            snap.promo_platform = itemPromoSen;
            snap.ongkir_platform = itemOngkirSen;
            snap.diskaun_platform = itemDiskaunSen;
            snap.pajak_sen = salTaxSen;
            snap.pajak_label = String((pricing && pricing.pajakLabel) || '');
            snap.pajak_persen = Number(pricing && pricing.pajakPersen) || 0;
          }
          createdSnapshots.push(snap);

          if (enforceExclusiveMeja) {
            const escapedOwnGrup = grupId.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
            const ownGrupLike = '%"g":"' + escapedOwnGrup + '"%';
            batchStmts.push(
              env.DB.prepare(
                "INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, modal_snapshot, mata_uang, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM orders WHERE kedai = ? AND LOWER(TRIM(meja)) = LOWER(TRIM(?)) AND status NOT IN ('selesai', 'batal') AND (items IS NULL OR items NOT LIKE ? ESCAPE '\\'))"
              ).bind(
                rid, auth.kode, orderMeja, mRow.nama || it.menu_id, it.menu_id, it.qty, status, hargaStr, totalStr, hargaAsli, diskon, pelayanVal, kasirVal, bayarLabel, itemsStr, modalSnapshotVal, orderCurrency, now, now,
                auth.kode, orderMeja, ownGrupLike
              )
            );
          } else if (saluranInfo) {
            batchStmts.push(
              env.DB.prepare(
                'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, modal_snapshot, mata_uang, saluran, saluran_nama, saluran_order_no, saluran_komisen_persen, saluran_komisen_sen, saluran_markup_persen, saluran_harga_manual, promo_platform, ongkir_platform, diskaun_platform, pajak_sen, pajak_label, pajak_persen, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(
                rid, auth.kode, orderMeja, mRow.nama || it.menu_id, it.menu_id, it.qty, status, hargaStr, totalStr, hargaAsli, diskon, pelayanVal, kasirVal, bayarLabel, itemsStr, modalSnapshotVal, orderCurrency,
                saluranInfo.channel.kode, saluranInfo.channel.nama, saluranInfo.orderNo, saluranInfo.channel.komisen_persen, saluranKomisenSen, saluranInfo.channel.markup_persen, saluranHargaManual, itemPromoSen, itemOngkirSen, itemDiskaunSen, salTaxSen, String((pricing && pricing.pajakLabel) || ''), Number(pricing && pricing.pajakPersen) || 0,
                now, now
              )
            );
          } else {
            batchStmts.push(
              env.DB.prepare(
                'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, modal_snapshot, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(rid, auth.kode, orderMeja, mRow.nama || it.menu_id, it.menu_id, it.qty, status, hargaStr, totalStr, hargaAsli, diskon, pelayanVal, kasirVal, bayarLabel, itemsStr, modalSnapshotVal, orderCurrency, now, now)
            );
          }
        }

        // Potong stok porsi & resep secara atomik dalam transaksi yang sama untuk order staf (status 'baru')
        let updatedMenusFromBahan = [];
        let preloadedFromBahan = null;
        const porsiMenuUpdates = [];
        if (isStaffOrder) {
          for (const [mid, totalQty] of porsiNeedByMenu.entries()) {
            const mRow = menuMap.get(mid);
            const stokSebelum = Number(mRow && mRow.stok) || 0;
            const stokSesudah = stokSebelum - totalQty;
            batchStmts.push(
              env.DB.prepare('UPDATE menus SET stok = stok - ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(totalQty, now, mid, auth.kode)
            );
            batchStmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId: mid,
                jenis: 'jual',
                qty: -totalQty,
                stokSebelum,
                stokSesudah,
                sebab: 'Order ' + orderMeja + ' (' + status + ')',
                refJenis: 'order',
                refId: createdIds[0] || grupId,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
            if (stokSesudah <= 0 || Number(mRow && mRow.tampil_sisa_katalog) === 1) {
              porsiMenuUpdates.push({
                menu_id: mid,
                nama: String((mRow && mRow.nama) || mid),
                stok_sebelum: stokSebelum,
                stok_sesudah: stokSesudah,
                menuRow: { ...mRow, stok: stokSesudah, updated_at: now, $updatedAt: now },
              });
            }
          }
          if (bahanNeedBasisMap.size > 0) {
            const overrideMap = new Map();
            const touchedBahanIds = [];
            for (const entry of bahanNeedBasisMap.values()) {
              const b = entry.b;
              const bSat = normalisasiSatuan(b.satuan);
              const avail = roundQty(b.stok);
              let need = 0;
              let after = avail;
              if (entry.isScaled) {
                const availScaled = decimalToScaledBigInt(b.stok);
                if (availScaled !== null) {
                  need = scaledBigIntToNumber(entry.total, 1);
                  after = scaledBigIntToNumber(availScaled - entry.total, 1);
                }
              } else {
                const availBasis = keBasisSatuan(b.stok, bSat);
                if (availBasis !== null) {
                  need = dariBasisSatuan(entry.total, bSat);
                  after = dariBasisSatuan(availBasis - entry.total, bSat);
                }
              }
              if (need <= 0) continue;
              overrideMap.set(b.id, after);
              touchedBahanIds.push(b.id);
              batchStmts.push(
                env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                  .bind(after, now, b.id, auth.kode)
              );
              batchStmts.push(
                preparePergerakanStok(env, {
                  kedai: auth.kode,
                  menuId: entry.menuId,
                  bahanId: b.id,
                  jenis: 'jual',
                  qty: -need,
                  stokSebelum: avail,
                  stokSesudah: after,
                  sebab: 'Order ' + orderMeja + ' (' + status + ')',
                  refJenis: 'order',
                  refId: createdIds[0] || grupId,
                  olehRole: actor.oleh_role,
                  olehNama: actor.oleh_nama,
                  now,
                })
              );
            }
            if (touchedBahanIds.length > 0) {
              let recalcPreload = { allBahan };
              if (isRincianBahanFiltered) {
                try {
                  const chunkSize = 90;
                  const uniqTouched = Array.from(new Set(touchedBahanIds.filter(Boolean)));
                  const orderMenuIdSet = new Set(uniqMenuIds);
                  const extraMenuIds = [];
                  const extraMenuIdSet = new Set();
                  for (let i = 0; i < uniqTouched.length; i += chunkSize) {
                    const part = uniqTouched.slice(i, i + chunkSize);
                    const ph = part.map(() => '?').join(', ');
                    const sibRows = await d1All(
                      env,
                      'rincian_menu',
                      'SELECT DISTINCT menu_id FROM rincian_menu WHERE kedai = ? AND bahan_id IN (' + ph + ')',
                      [auth.kode, ...part]
                    );
                    for (const sr of (sibRows || [])) {
                      const smid = sr && sr.menu_id;
                      if (smid && !orderMenuIdSet.has(smid) && !extraMenuIdSet.has(smid)) {
                        extraMenuIdSet.add(smid);
                        extraMenuIds.push(smid);
                      }
                    }
                  }
                  let recalcRincian = allRincian;
                  let recalcBahan = allBahan;
                  if (extraMenuIds.length > 0) {
                    const extraRincian = [];
                    for (let i = 0; i < extraMenuIds.length; i += chunkSize) {
                      const part = extraMenuIds.slice(i, i + chunkSize);
                      const ph = part.map(() => '?').join(', ');
                      const fetched = await d1All(
                        env,
                        'rincian_menu',
                        'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id IN (' + ph + ')',
                        [auth.kode, ...part]
                      );
                      if (Array.isArray(fetched) && fetched.length) extraRincian.push(...fetched);
                    }
                    const missingBahanIds = Array.from(new Set(
                      extraRincian
                        .map((r) => r && r.bahan_id)
                        .filter((bid) => bid && !bahanMap.has(bid))
                    ));
                    const extraBahan = [];
                    for (let i = 0; i < missingBahanIds.length; i += chunkSize) {
                      const part = missingBahanIds.slice(i, i + chunkSize);
                      const ph = part.map(() => '?').join(', ');
                      const fetched = await d1All(
                        env,
                        'bahan',
                        'SELECT * FROM bahan WHERE kedai = ? AND id IN (' + ph + ')',
                        [auth.kode, ...part]
                      );
                      if (Array.isArray(fetched) && fetched.length) extraBahan.push(...fetched);
                    }
                    recalcRincian = allRincian.concat(extraRincian);
                    recalcBahan = allBahan.concat(extraBahan);
                  }
                  recalcPreload = { allRincian: recalcRincian, allBahan: recalcBahan };
                } catch (_) {
                  recalcPreload = null;
                }
              }
              const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, touchedBahanIds, now, overrideMap, recalcPreload);
              batchStmts.push(...recalc.stmts);
              updatedMenusFromBahan = recalc.updatedMenus;
              preloadedFromBahan = recalc.preloaded || null;
              for (const it of parsedReqItems) {
                const mRow = menuMap.get(it.menu_id);
                if (!mRow || normCaraStok(mRow.cara_stok) !== 'resep') continue;
                const rincianRows = rincianByMenu.get(it.menu_id) || [];
                const menuStokSebelum = hitungPorsiDariRincian(rincianRows, bahanMap);
                const menuStokSesudah = recalc.porsiByMenuId.has(it.menu_id) ? recalc.porsiByMenuId.get(it.menu_id) : menuStokSebelum;
                if (menuStokSebelum !== null || menuStokSesudah !== null) {
                  batchStmts.push(
                    preparePergerakanStok(env, {
                      kedai: auth.kode,
                      menuId: it.menu_id,
                      bahanId: null,
                      jenis: 'jual',
                      qty: -it.qty,
                      stokSebelum: menuStokSebelum,
                      stokSesudah: menuStokSesudah,
                      sebab: 'Order ' + orderMeja + ' (' + status + ')',
                      refJenis: 'order',
                      refId: createdIds[0] || grupId,
                      olehRole: actor.oleh_role,
                      olehNama: actor.oleh_nama,
                      now,
                    })
                  );
                }
              }
            }
          }
        }

        // Satu batch atomik: semua item & pemotongan stok berhasil masuk atau seluruh keranjang dibatalkan
        let batchResults;
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              batchResults = await env.DB.batch(batchStmts);
              break;
            } catch (bErr) {
              if (attempt === 0 && allowNegative && isCheckConstraintError(bErr)) {
                const migrated = await ensureMenusAllowNegativeStok(env);
                if (migrated) continue;
              }
              throw bErr;
            }
          }
        } catch (err) {
          if (isCheckConstraintError(err)) {
            return json({
              ok: false,
              insufficientStock: true,
              error: 'Stok salah satu menu di keranjang tidak cukup.',
            }, 400);
          }
          if (scopedBatchId && isDuplicateConstraintError(err)) {
            const dupResp = await buildDuplicateBatchResponse();
            if (dupResp) return json(dupResp);
          }
          throw err;
        }
        if (enforceExclusiveMeja && (!Array.isArray(batchResults) || !batchResults[0] || Number(batchResults[0]?.meta?.changes || 0) === 0)) {
          return json({
            ok: false,
            code: 'MEJA_PENUH',
            meja: orderMeja,
            error: 'Maaf, ' + orderMeja + ' baru saja dipakai, silakan pilih meja lain',
          }, 409);
        }
        let assignedNoAntrian = '';
        if (shouldAssignMenuAntrian && createdSnapshots.length > 0) {
          try {
            const antrianMapMenu = await assignNoAntrianForOrders(env, auth.kode, createdSnapshots);
            const updateNoStmts = [];
            for (const snap of createdSnapshots) {
              const noA = antrianMapMenu.get(snap.id) || '';
              if (noA) {
                snap.no_antrian = noA;
                if (!assignedNoAntrian) assignedNoAntrian = noA;
                updateNoStmts.push(
                  env.DB.prepare("UPDATE orders SET no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END WHERE id = ? AND kedai = ?")
                    .bind(noA, snap.id, auth.kode)
                );
              }
            }
            if (updateNoStmts.length > 0) {
              await env.DB.batch(updateNoStmts);
            }
          } catch (errAnt) {
            console.error('[ORDER] assignNoAntrianForOrders create-batch gagal:', errAnt?.message || errAnt);
          }
        }
        const broadcastRoles = isStaffOrder
          ? ALL_SHOP_ROLES
          : (((isMenuQrOrder && menuQrMode === 'self_service' && qrPayMode === 'kasir') || (auth.isKiosk && kioskModeForOrder === 'self_service' && qrPayMode === 'kasir'))
            ? ['bos', 'kasir']
            : ['bos', 'kasir', 'pelayan']);
        // 1 DO broadcast untuk seluruh batch (multi-item pakai order_batch_updated; 1 item tetap order_created)
        if (createdSnapshots.length === 1) {
          broadcastToKedai(env, ctx, auth.kode, 'order_created', createdSnapshots[0], broadcastRoles);
        } else if (createdSnapshots.length > 1) {
          broadcastOrderUpdates(env, ctx, auth.kode, createdSnapshots, broadcastRoles);
        }
        broadcastLayarQueueUpdate(env, ctx, auth.kode, createdSnapshots.map((s) => s && s.no_antrian));
        for (const pl of priceAdjustLogs) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'SELISIH_TOTAL_ORDER',
            kedai: auth.kode,
            order_id: pl.order_id,
            dari: pl.dari,
            ke: pl.ke,
          }, ['bos']);
        }
        let versiMenuOrder = null;
        if (updatedMenusFromBahan.length) {
          versiMenuOrder = await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromBahan, { preloaded: preloadedFromBahan });
        } else if (porsiMenuUpdates.length) {
          versiMenuOrder = await broadcastMenuUpdates(env, ctx, auth.kode, porsiMenuUpdates);
        }
        let issuedMejaToken = '';
        if (auth.isKatalog) {
          const reqMejaToken = getMejaTokenFromRequest(request, body);
          issuedMejaToken = await attachOrderToMejaSession(env, {
            kedai: auth.kode,
            meja: orderMeja,
            orderIds: createdIds,
            token: reqMejaToken,
          });
        }
        const gwStatus = auth.isKatalog ? await getGatewayStatusPublic(env, auth.kode).catch(() => ({ cara_a_aktif: false })) : { cara_a_aktif: false };
        return json({
          ok: true,
          grup: grupId,
          grupId,
          tip: tipFinal,
          meja: orderMeja,
          ...(assignedNoAntrian ? { no_antrian: assignedNoAntrian } : {}),
          ...(isMenuQrOrder ? { menu_qr_mode: menuQrMode, qr_pay: qrPayMode } : {}),
          ...(auth.isKiosk ? { slot: kioskSlotLabel, kiosk_mode: kioskModeForOrder, qr_pay: qrPayMode } : {}),
          orderIds: createdIds,
          rows: createdSnapshots,
          subtotal_server: subtotalServer,
          total_server: totalServer,
          mata_uang: orderCurrency,
          cara_a_aktif: Boolean(gwStatus && gwStatus.cara_a_aktif),
          ...(priceNotices.length ? { price_notices: priceNotices } : {}),
          ...(versiMenuOrder !== null ? { versi_menu: versiMenuOrder } : {}),
          ...(issuedMejaToken ? { meja_session_token: issuedMejaToken } : {}),
        });
      }
      if (path === '/api/order/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, ...(auth.code ? { code: auth.code } : {}), error: auth.error }, auth.status);
        const lis = auth.lisensi || await findLicenseByKode(env, auth.kode);
        const tzOrder = await getShopTimezone(env, auth.kode);
        if (!isLicenseActiveServer(lis, tzOrder)) {
          const msg = isLicenseSetupServer(lis)
            ? 'Cabang belum aktif (masih status setup), belum bisa menerima order. Aktifkan paket dulu.'
            : 'Trial habis, tidak bisa buat order baru';
          return json({ ok: false, error: msg }, 403);
        }
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const meja = String(raw?.meja || '').trim();
        const menu = String(raw?.menu || '').trim();
        const menuId = String(raw?.menu_id || body?.menu_id || '').trim();
        const rawQty = Number(raw?.qty);
        const qty = (raw?.qty === undefined || raw?.qty === null || raw?.qty === '')
          ? 1
          : (Number.isFinite(rawQty) ? Math.floor(rawQty) : NaN);
        const _hasSaluranReq = !auth.isKatalog && String(raw?.saluran ?? body?.saluran ?? '').trim() !== '';
        if ((!meja && !_hasSaluranReq) || !menu) return json({ ok: false, error: 'Meja dan menu order wajib diisi.' }, 400);
        if (!menuId) return json({ ok: false, error: 'menu_id wajib diisi.' }, 400);
        if (!Number.isInteger(qty) || qty < 1) return json({ ok: false, error: 'qty order tidak valid.' }, 400);
        const VALID_ORDER_STATUSES = ['tunggu', 'baru', 'masak', 'siap', 'antar', 'selesai', 'batal'];
        let status = String(raw?.status || 'baru').trim().toLowerCase();
        if (auth.isKatalog) {
          status = 'tunggu';
        } else {
          if (!VALID_ORDER_STATUSES.includes(status)) {
            return json({ ok: false, code: 'INVALID_STATUS', error: 'Status awal order tidak valid: ' + status }, 409);
          }
          if (auth.role === 'pelayan' && status !== 'baru') {
            return json({ ok: false, error: 'Pelayan hanya boleh membuat order berstatus baru.' }, status === 'selesai' ? 403 : 409);
          }
          if (status !== 'baru' && status !== 'selesai') {
            return json({ ok: false, code: 'INVALID_INITIAL_STATUS', error: 'Status awal order harus baru atau selesai, bukan "' + status + '".' }, 409);
          }
        }
        const clientHargaRaw = raw?.harga;
        const clientTotalRaw = raw?.total;
        const clientDiskonManualRaw = raw?.diskon_manual;
        if (clientDiskonManualRaw !== undefined && clientDiskonManualRaw !== null && String(clientDiskonManualRaw).trim() !== '') {
          const dm = Number(clientDiskonManualRaw);
          if (Number.isFinite(dm) && dm > 0 && (auth.isKatalog || (auth.role !== 'bos' && auth.role !== 'kasir'))) {
            return json({ ok: false, error: 'Hanya BOS atau Kasir yang boleh memberi diskon manual.' }, 403);
          }
        }
        const clientHargaNum = (clientHargaRaw !== undefined && clientHargaRaw !== null && String(clientHargaRaw).trim() !== '')
          ? Number(clientHargaRaw) : null;
        const clientTotalNum = (clientTotalRaw !== undefined && clientTotalRaw !== null && String(clientTotalRaw).trim() !== '')
          ? Number(clientTotalRaw) : null;
        const pelayan = raw?.pelayan !== undefined ? String(raw.pelayan || '').slice(0, 60) : '';
        const kasir = raw?.kasir !== undefined ? (auth.isKatalog ? '' : String(raw.kasir || '').slice(0, 60)) : '';
        let bayar = raw?.bayar !== undefined ? (auth.isKatalog ? '' : String(raw.bayar || '').slice(0, 40)) : '';
        let items = raw?.items !== undefined ? String(raw.items || '').slice(0, 255) : '';
        if (auth.isKiosk) {
          const parsedMeta = parseJsonSafe(items, null);
          const baseMeta = (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta))
            ? { ...parsedMeta, src: 'kiosk' }
            : (items ? { c: items.slice(0, 120), src: 'kiosk' } : { src: 'kiosk' });
          items = JSON.stringify(baseMeta).slice(0, 255);
        }

        // Saluran penjualan manual (GrabFood/foodpanda/ShopeeFood/GoFood/WhatsApp)
        const rawSaluran = auth.isKatalog ? '' : String(raw?.saluran ?? body?.saluran ?? '').trim();
        const rawSaluranOrderNo = raw?.saluran_order_no ?? body?.saluran_order_no ?? '';
        const rawHargaManual = raw?.harga_manual ?? body?.harga_manual;
        let saluranInfo = null;
        if (rawSaluran) {
          if (auth.role !== 'bos' && auth.role !== 'kasir') {
            return json({ ok: false, error: 'Hanya BOS atau Kasir yang boleh membuat order saluran.' }, 403);
          }
          const resolvedSal = await resolveChannelForOrder(env, auth.kode, rawSaluran, rawSaluranOrderNo);
          if (!resolvedSal.ok) {
            return json({ ok: false, error: resolvedSal.error }, resolvedSal.status || 400);
          }
          saluranInfo = resolvedSal;
          // Pembayaran tercatat sudah dibayar lewat saluran (tidak masuk laci tunai)
          bayar = resolvedSal.channel.nama;
        } else if (bayar) {
          const negCreate = await getShopNegara(env, auth.kode);
          if (!isPaymentMethodAllowedForNegara(bayar, negCreate.negara)) {
            const ownMt = getMetodeNonTunaiForNegara(negCreate.negara);
            return json({
              ok: false,
              code: 'METODE_BAYAR_NEGARA_MISMATCH',
              error: 'Metode bayar "' + bayar + '" tidak tersedia untuk negara warung ini (' + negCreate.negara + '). Gunakan ' + (ownMt || 'metode negara Anda') + '.',
            }, 400);
          }
        }
        const mejaFinal = meja || (saluranInfo ? `${saluranInfo.channel.nama} #${saluranInfo.orderNo}` : '');

        const rid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const existingOrder = await getD1RowById(env, 'orders', rid);
          if (existingOrder) {
            return json({ ok: true, duplicateIgnored: true, row: existingOrder });
          }
        }

        const menuRow = await d1First(
          env,
          'menus',
          'SELECT id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, cara_stok, tampil_sisa_katalog, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada, created_at, updated_at FROM menus WHERE id = ? AND kedai = ? LIMIT 1',
          [menuId, auth.kode]
        );
        if (!menuRow) {
          return json({ ok: false, error: 'Menu tidak ditemukan di kedai ini: ' + menuId }, 404);
        }
        if (Number(menuRow.ditandai_habis) === 1) {
          return json({
            ok: false,
            markedSoldOut: true,
            error: 'Menu "' + (menuRow.nama || menu) + '" sedang ditandai habis.',
          }, 400);
        }

        // Hitung ulang harga & total dari database server (jangan percaya harga/total klien)
        const orderMeta = parseOrderMetaServer(items);
        const [pajakSettingRow, menuOpsiSettingRow, currencyRow] = await Promise.all([
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          orderMeta.v
            ? d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['menu_opsi_' + auth.kode])
            : Promise.resolve(null),
          getShopCurrency(env, auth.kode),
        ]);
        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});
        const menuOpsiMap = parseJsonSafe(menuOpsiSettingRow && menuOpsiSettingRow.value, {});
        const basePricing = computeServerOrderPricing({
          menuRow,
          qty,
          itemsStr: items,
          meja: mejaFinal || meja,
          pajakCfg,
          menuOpsiMap,
          currency: currencyRow,
        });
        let pricing = basePricing;
        let saluranHargaManual = 0;
        let saluranKomisenSen = 0;
        let promoPlatformSen = 0;
        let ongkirPlatformSen = 0;
        let diskaunPlatformSen = 0;
        if (saluranInfo) {
          const parsePlatformSen = (rawSenVal, rawUnitVal, label) => {
            if (rawSenVal !== undefined && rawSenVal !== null && String(rawSenVal).trim() !== '') {
              const n = Number(rawSenVal);
              if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label} tidak boleh negatif.` };
              return { ok: true, sen: Math.round(n) };
            }
            if (rawUnitVal !== undefined && rawUnitVal !== null && String(rawUnitVal).trim() !== '') {
              const n = Number(rawUnitVal);
              if (!Number.isFinite(n) || n < 0) return { ok: false, error: `${label} tidak boleh negatif.` };
              return { ok: true, sen: Math.round(n * 100) };
            }
            return { ok: true, sen: 0 };
          };
          const pPromo = parsePlatformSen(raw?.promo_platform_sen ?? body?.promo_platform_sen, raw?.promo_platform ?? body?.promo_platform, 'Promo platform');
          if (!pPromo.ok) return json({ ok: false, error: pPromo.error }, 400);
          const pOngkir = parsePlatformSen(raw?.ongkir_platform_sen ?? body?.ongkir_platform_sen, raw?.ongkir_platform ?? body?.ongkir_platform, 'Ongkir platform');
          if (!pOngkir.ok) return json({ ok: false, error: pOngkir.error }, 400);
          const pDiskaun = parsePlatformSen(raw?.diskaun_platform_sen ?? body?.diskaun_platform_sen, raw?.diskaun_platform ?? body?.diskaun_platform, 'Diskaun platform');
          if (!pDiskaun.ok) return json({ ok: false, error: pDiskaun.error }, 400);
          promoPlatformSen = pPromo.sen;
          ongkirPlatformSen = pOngkir.sen;
          diskaunPlatformSen = pDiskaun.sen;

          const salPrice = computeSaluranPriceUnit({
            basePrice: basePricing.basePrice,
            discPersen: basePricing.discPersen,
            extraHarga: basePricing.extraHarga,
            markupPersen: saluranInfo.channel.markup_persen,
            manualHargaUnit: rawHargaManual !== undefined && rawHargaManual !== null && String(rawHargaManual).trim() !== '' ? Number(rawHargaManual) : null,
            currency: currencyRow,
          });
          saluranHargaManual = salPrice.isManual ? 1 : 0;
          const salSubtotal = Math.round(salPrice.hargaUnit * qty * 100) / 100;
          // Pajak dihitung SEKALI mengikuti aturan warung (mode bungkus, tanpa pajak ganda). Komisi dihitung terpisah.
          const salTax = hitungPajakDanServiceServer(salSubtotal, pajakCfg, 'takeaway', currencyRow);
          saluranKomisenSen = computeSaluranKomisenSen(Math.round(salSubtotal * 100), saluranInfo.channel.komisen_persen);
          pricing = {
            ...basePricing,
            hargaAsliUnit: salPrice.hargaAsliUnit,
            hargaUnit: salPrice.hargaUnit,
            subtotal: salSubtotal,
            tipeOrder: 'takeaway',
            servicePersen: salTax.servicePersen,
            serviceNilai: salTax.serviceNilai,
            pajakPersen: salTax.pajakPersen,
            pajakLabel: salTax.pajakLabel,
            pajakNilai: salTax.pajakNilai,
            termasukPajak: salTax.termasukPajak,
            totalDenganPajak: salTax.totalAkhir,
          };
        }
        const hargaStr = String(pricing.hargaUnit);
        const totalStr = String(pricing.subtotal);
        const hargaAsli = roundSen(pricing.hargaAsliUnit);
        const diskon = pricing.discPersen;

        const isOfflineOrder = /^OFFLINE-/i.test(rid);
        const hasClientTotal = clientTotalNum !== null && Number.isFinite(clientTotalNum);
        const hasClientHarga = clientHargaNum !== null && Number.isFinite(clientHargaNum);
        const diffPreTax = hasClientTotal ? Math.abs(clientTotalNum - pricing.subtotal) : 0;
        const diffWithTax = hasClientTotal ? Math.abs(clientTotalNum - pricing.totalDenganPajak) : 0;
        const diffHarga = hasClientHarga ? Math.abs(clientHargaNum - pricing.hargaUnit) : 0;
        const tolEps = ORDER_TOTAL_TOLERANCE + 1e-9;
        const priceAdjusted = (hasClientTotal && diffPreTax > tolEps && diffWithTax > tolEps)
          || (!hasClientTotal && hasClientHarga && diffHarga > tolEps);
        const selisihTotal = hasClientTotal ? Math.round((pricing.subtotal - clientTotalNum) * 100) / 100 : 0;
        const priceNotice = priceAdjusted
          ? (isOfflineOrder
              ? 'Harga menu berubah saat offline. Order tetap diterima dengan total server ' + pricing.subtotal + ' (sebelumnya ' + (hasClientTotal ? clientTotalNum : clientHargaNum) + ').'
              : 'Total disesuaikan ke harga server ' + pricing.subtotal + ' (nilai dari klien: ' + (hasClientTotal ? clientTotalNum : clientHargaNum) + ').')
          : '';

        const rincianRows = await d1All(env, 'rincian_menu', 'SELECT * FROM rincian_menu WHERE kedai = ? AND menu_id = ?', [auth.kode, menuId]);
        const actor = getActorFromAuth(auth, pelayan || kasir || (auth.isKatalog ? 'Katalog' : ''));
        const allowNegative = !auth.isKatalog && (auth.role === 'bos' || auth.role === 'kasir');
        const now = new Date().toISOString();
        await ensureAkunTables(env).catch(() => {});
        const modalSnapshotVal = (menuRow && menuRow.modal !== undefined && menuRow.modal !== null && Number.isFinite(Number(menuRow.modal))) ? Number(menuRow.modal) : 0;
        const orderCurrency = String(currencyRow || '').trim().toUpperCase();
        if (!orderCurrency) {
          return json({ ok: false, code: 'NEGARA_REQUIRED', error: 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' }, 400);
        }
        const insertOrderStmt = env.DB.prepare(
          'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, modal_snapshot, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(rid, auth.kode, mejaFinal, menu, menuId, qty, status, hargaStr, totalStr, hargaAsli, diskon, pelayan, kasir, bayar, items, modalSnapshotVal, orderCurrency, now, now);

        let updatedMenusFromBahan = [];
        let preloadedFromBahan = null;
        let batchStmts = [];
        const isTungguOrder = status === 'tunggu';
        const caraMenuOrder = normCaraStok(menuRow.cara_stok);
        const isResepMode = caraMenuOrder === 'resep';
        let shouldBumpPorsiVersi = false;
        let porsiStokSesudah = null;
        let hasResepBahanKurang = false;
        const singleVariantBahanNeeds = orderMeta.v
          ? extractVariantBahanNeedsServer({ menuId, qty, varianStr: orderMeta.v, menuOpsiMap })
          : [];
        const _appendSingleVariantBahan = (allBahanList, existingOverrideMap, existingStmts, existingTouched) => {
          if (isTungguOrder || !singleVariantBahanNeeds.length || !Array.isArray(allBahanList) || !allBahanList.length) {
            return { stmts: existingStmts, touched: existingTouched };
          }
          const bMap = new Map(allBahanList.map((b) => [b.id, b]));
          const bNameMap = new Map();
          for (const b of allBahanList) {
            const nk = String(b && b.nama || '').trim().toLowerCase().replace(/\s+/g, ' ');
            if (nk && !bNameMap.has(nk)) bNameMap.set(nk, b);
          }
          const agg = new Map();
          for (const vn of singleVariantBahanNeeds) {
            const b = (vn.bahan_id && bMap.get(vn.bahan_id)) || bNameMap.get(String(vn.nama || '').trim().toLowerCase().replace(/\s+/g, ' '));
            if (!b || isStokBahanKosong(b.stok)) continue;
            const startStok = existingOverrideMap.has(b.id) ? existingOverrideMap.get(b.id) : b.stok;
            const bSat = normalisasiSatuan(b.satuan);
            const rSat = normalisasiSatuan(vn.satuan) || bSat;
            let need = 0;
            let after = roundQty(startStok);
            const curEntry = agg.get(b.id) || { b, avail: roundQty(startStok), need: 0, after: roundQty(startStok), isScaled: false, totalBasis: 0n };
            if (bSat && rSat && isSatuanKnown(bSat) && isSatuanKnown(rSat) && satuanSekeluarga(bSat, rSat)) {
              const needPerBasis = keBasisSatuan(vn.qtyPer, rSat);
              const availBasis = keBasisSatuan(curEntry.avail, bSat);
              if (needPerBasis !== null && availBasis !== null && needPerBasis > 0n) {
                curEntry.totalBasis += needPerBasis * BigInt(qty);
                need = dariBasisSatuan(curEntry.totalBasis, bSat);
                after = dariBasisSatuan(availBasis - curEntry.totalBasis, bSat);
                curEntry.need = need;
                curEntry.after = after;
                agg.set(b.id, curEntry);
              }
            } else if ((!bSat && !rSat) || (bSat && rSat && bSat === rSat)) {
              const needPerScaled = decimalToScaledBigInt(vn.qtyPer);
              const availScaled = decimalToScaledBigInt(curEntry.avail);
              if (needPerScaled !== null && availScaled !== null && needPerScaled > 0n) {
                curEntry.isScaled = true;
                curEntry.totalBasis += needPerScaled * BigInt(qty);
                need = scaledBigIntToNumber(curEntry.totalBasis, 1);
                after = scaledBigIntToNumber(availScaled - curEntry.totalBasis, 1);
                curEntry.need = need;
                curEntry.after = after;
                agg.set(b.id, curEntry);
              }
            }
          }
          for (const item of agg.values()) {
            if (item.need <= 0) continue;
            existingOverrideMap.set(item.b.id, item.after);
            existingTouched.push(item.b.id);
            existingStmts.push(
              env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                .bind(item.after, now, item.b.id, auth.kode)
            );
            existingStmts.push(
              preparePergerakanStok(env, {
                kedai: auth.kode,
                menuId,
                bahanId: item.b.id,
                jenis: 'jual',
                qty: -item.need,
                stokSebelum: item.avail,
                stokSesudah: item.after,
                sebab: 'Varian Order ' + meja + ' (' + status + ')',
                refJenis: 'order',
                refId: rid,
                olehRole: actor.oleh_role,
                olehNama: actor.oleh_nama,
                now,
              })
            );
          }
          return { stmts: existingStmts, touched: existingTouched };
        };
        if (caraMenuOrder === 'tidak') {
          batchStmts = [insertOrderStmt];
          if (!isTungguOrder && singleVariantBahanNeeds.length > 0) {
            const allBahanVar = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
            const vOv = new Map();
            const vTouched = [];
            _appendSingleVariantBahan(allBahanVar, vOv, batchStmts, vTouched);
          }
        } else if (!isResepMode) {
          const stokSebelum = Number(menuRow.stok) || 0;
          if (stokSebelum < qty && !allowNegative) {
            const tersedia = Math.max(0, Math.floor(stokSebelum));
            return json({
              ok: false,
              insufficientStock: true,
              tersedia,
              error: (auth.isKatalog || auth.role === 'dapur')
                ? 'Maaf, ketersediaan "' + (menuRow.nama || menu) + '" tidak mencukupi.'
                : 'Stok "' + (menuRow.nama || menu) + '" tidak cukup (sisa ' + tersedia + ', minta ' + qty + ').',
            }, 400);
          }
          if (isTungguOrder) {
            // Pesanan katalog (tunggu): cek-awal tetap jalan, stok TIDAK bergerak sampai diverifikasi (tunggu -> baru).
            batchStmts = [insertOrderStmt];
          } else {
            const stokSesudah = stokSebelum - qty;
            porsiStokSesudah = stokSesudah;
            shouldBumpPorsiVersi = (stokSesudah <= 0 || Number(menuRow.tampil_sisa_katalog) === 1);
            const decMenuStmt = env.DB.prepare(
              'UPDATE menus SET stok = stok - ?, updated_at = ? WHERE id = ? AND kedai = ?'
            ).bind(qty, now, menuId, auth.kode);
            const psStmt = preparePergerakanStok(env, {
              kedai: auth.kode,
              menuId,
              jenis: 'jual',
              qty: -qty,
              stokSebelum,
              stokSesudah,
              sebab: 'Order ' + meja + ' (' + status + ')',
              refJenis: 'order',
              refId: rid,
              olehRole: actor.oleh_role,
              olehNama: actor.oleh_nama,
              now,
            });
            batchStmts = [decMenuStmt, insertOrderStmt, psStmt];
            if (singleVariantBahanNeeds.length > 0) {
              const allBahanVar = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
              const vOv = new Map();
              const vTouched = [];
              _appendSingleVariantBahan(allBahanVar, vOv, batchStmts, vTouched);
            }
          }
        } else {
          const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
          const bahanMap = new Map(allBahan.map((b) => [b.id, b]));
          const hideBahanInfo = Boolean(auth.isKatalog || auth.role === 'dapur');
          const plan = [];
          for (const r of rincianRows) {
            const b = bahanMap.get(r.bahan_id);
            const qtyPerPorsi = Number(r.qty) || 0;
            // Bahan berstok kosong (NULL) hanya untuk modal — tidak dicek & tidak dipotong
            if (b && isStokBahanKosong(b.stok)) {
              continue;
            }
            const avail = b ? roundQty(b.stok) : 0;
            const bSat = b ? normalisasiSatuan(b.satuan) : '';
            const rSat = normalisasiSatuan(r.satuan) || bSat;
            let need = 0;
            let after = avail;
            let cukup = false;
            if (b && qtyPerPorsi > 0) {
              if (bSat && rSat && isSatuanKnown(bSat) && isSatuanKnown(rSat) && satuanSekeluarga(bSat, rSat)) {
                const availBasis = keBasisSatuan(b.stok, bSat);
                const needPerBasis = keBasisSatuan(qtyPerPorsi, rSat);
                if (availBasis !== null && needPerBasis !== null && needPerBasis > 0n) {
                  const needBasis = needPerBasis * BigInt(qty);
                  need = dariBasisSatuan(needBasis, bSat);
                  after = dariBasisSatuan(availBasis - needBasis, bSat);
                  if (availBasis >= needBasis) {
                    cukup = true;
                  }
                }
              } else if ((!bSat && !rSat) || (bSat && rSat && bSat === rSat)) {
                const availScaled = decimalToScaledBigInt(b.stok);
                const needPerScaled = decimalToScaledBigInt(qtyPerPorsi);
                if (availScaled !== null && needPerScaled !== null && needPerScaled > 0n) {
                  const needScaled = needPerScaled * BigInt(qty);
                  need = scaledBigIntToNumber(needScaled, 1);
                  after = scaledBigIntToNumber(availScaled - needScaled, 1);
                  if (availScaled >= needScaled) {
                    cukup = true;
                  }
                }
              } else {
                return json({
                  ok: false,
                  insufficientStock: true,
                  tersedia: 0,
                  error: hideBahanInfo
                    ? 'Maaf, ketersediaan "' + (menuRow.nama || menu) + '" tidak mencukupi.'
                    : 'Satuan rincian "' + (r.satuan || '') + '" tidak sekeluarga dengan bahan "' + (b.nama || r.bahan_id) + '" (' + (b.satuan || '') + ').',
                }, 400);
              }
            }
            if (!b || need <= 0) {
              const sat = b && b.satuan ? ' ' + b.satuan : '';
              const detailPorsi = hitungDetailPorsiDariRincian(rincianRows, bahanMap);
              const tersediaPorsi = (b && need > 0 && detailPorsi && detailPorsi.porsi !== null) ? detailPorsi.porsi : 0;
              return json({
                ok: false,
                insufficientStock: true,
                tersedia: tersediaPorsi,
                error: hideBahanInfo
                  ? 'Maaf, ketersediaan "' + (menuRow.nama || menu) + '" tidak mencukupi.'
                  : 'Stok bahan "' + (b ? b.nama : r.bahan_id) + '" tidak valid untuk "' + (menuRow.nama || menu) + '" (sisa ' + avail + sat + ', butuh ' + need + sat + ').',
              }, 400);
            }
            if (!cukup) {
              // Kunci lunak kira resep: terima pesanan di semua jalur walau bahan 0 atau minus.
              hasResepBahanKurang = true;
            }
            plan.push({ b, need, avail, after });
          }
          if (isTungguOrder || (!plan.length && !singleVariantBahanNeeds.length)) {
            // Pesanan katalog (tunggu) atau semua bahan hanya untuk modal: bahan TIDAK dipotong.
            batchStmts = [insertOrderStmt];
          } else {
            const overrideMap = new Map();
            const touchedBahanIds = [];
            for (const p of plan) {
              overrideMap.set(p.b.id, p.after);
              touchedBahanIds.push(p.b.id);
              batchStmts.push(
                env.DB.prepare('UPDATE bahan SET stok = ?, updated_at = ? WHERE id = ? AND kedai = ?')
                  .bind(p.after, now, p.b.id, auth.kode)
              );
              batchStmts.push(
                preparePergerakanStok(env, {
                  kedai: auth.kode,
                  menuId,
                  bahanId: p.b.id,
                  jenis: 'jual',
                  qty: -p.need,
                  stokSebelum: p.avail,
                  stokSesudah: p.after,
                  sebab: 'Order ' + meja + ' (' + status + ')',
                  refJenis: 'order',
                  refId: rid,
                  olehRole: actor.oleh_role,
                  olehNama: actor.oleh_nama,
                  now,
                })
              );
            }
            // Tambah potongan bahan varian berbayar secara kumulatif (mis. Naik Porsi Beras ikut terpotong tanpa dobel resep utama)
            _appendSingleVariantBahan(allBahan, overrideMap, batchStmts, touchedBahanIds);
            batchStmts.push(insertOrderStmt);
            if (touchedBahanIds.length > 0) {
              const recalc = await hitungUlangPorsiDariBahan(env, auth.kode, touchedBahanIds, now, overrideMap, { allBahan });
              batchStmts.push(...recalc.stmts);
              updatedMenusFromBahan = recalc.updatedMenus;
              preloadedFromBahan = recalc.preloaded || null;
              const menuStokSebelum = hitungPorsiDariRincian(rincianRows, bahanMap);
              const menuStokSesudah = recalc.porsiByMenuId.has(menuId) ? recalc.porsiByMenuId.get(menuId) : menuStokSebelum;
              if (menuStokSebelum !== null || menuStokSesudah !== null) {
                batchStmts.push(
                  preparePergerakanStok(env, {
                    kedai: auth.kode,
                    menuId,
                    bahanId: null,
                    jenis: 'jual',
                    qty: -qty,
                    stokSebelum: menuStokSebelum,
                    stokSesudah: menuStokSesudah,
                    sebab: 'Order ' + meja + ' (' + status + ')',
                    refJenis: 'order',
                    refId: rid,
                    olehRole: actor.oleh_role,
                    olehNama: actor.oleh_nama,
                    now,
                  })
                );
              }
            }
          }
        }
        if (status === 'selesai') {
          try {
            const createAmtSen = Math.round((Number(totalStr) || 0) * 100);
            if (createAmtSen > 0 && String(bayar || 'Tunai').toLowerCase() !== 'campur') {
              const createSaleStmts = await buildOrderSaleMutasiStmts(env, {
                kedai: auth.kode,
                orderId: rid,
                totalSen: createAmtSen,
                bayar: String(bayar || 'Tunai'),
                saluran: saluranInfo ? saluranInfo.channel.kode : '',
                keterangan: `Penjualan ${meja || ''} ${menu || ''}`.trim(),
                olehNama: String(kasir || actor.oleh_nama || auth.role || ''),
                mataUang: orderCurrency,
                now,
              });
              if (createSaleStmts.length) batchStmts.push(...createSaleStmts);
            }
          } catch (mErr) {
            console.warn('akun_mutasi order create selesai gagal:', mErr && mErr.message);
          }
        }
        if (priceAdjusted) {
          const logAksi = isOfflineOrder ? 'SELISIH_HARGA_OFFLINE' : 'SELISIH_TOTAL_ORDER';
          const logDetail = (isOfflineOrder ? 'Order offline ' : 'Order ') + rid + ' • ' + (menuRow.nama || menu) + ' x' + qty
            + ' • klien=' + (hasClientTotal ? clientTotalNum : '-') + ' (harga=' + (hasClientHarga ? clientHargaNum : '-') + ')'
            + ' • server=' + pricing.subtotal + ' (selisih=' + selisihTotal + ')';
          const logId = makeRowIdSafe('log_prc_' + rid.slice(0, 20) + '_' + Date.now().toString(36));
          const logOleh = String(actor.oleh_nama || auth.role || 'SISTEM').slice(0, 60);
          batchStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              logId,
              auth.kode,
              logAksi,
              logDetail.slice(0, 255),
              logOleh,
              String(hasClientTotal ? clientTotalNum : (hasClientHarga ? clientHargaNum : '')),
              String(pricing.subtotal),
              now,
              now
            )
          );
        }
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await env.DB.batch(batchStmts);
              break;
            } catch (bErr) {
              if (attempt === 0 && allowNegative && isCheckConstraintError(bErr)) {
                const migrated = await ensureMenusAllowNegativeStok(env);
                if (migrated) continue;
              }
              throw bErr;
            }
          }
        } catch (err) {
          if (isCheckConstraintError(err)) {
            return json({
              ok: false,
              insufficientStock: true,
              error: 'Stok "' + (menuRow.nama || menu) + '" tidak cukup.',
            }, 400);
          }
          if (isDuplicateConstraintError(err)) {
            const existingDup = await getD1RowById(env, 'orders', rid);
            return json({ ok: true, duplicateIgnored: true, row: existingDup || { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, meja, menu, menu_id: menuId, qty, status, harga: hargaStr, total: totalStr, harga_asli: hargaAsli, diskon, pelayan, kasir, bayar, items } });
          }
          throw err;
        }
        let created = await getD1RowById(env, 'orders', rid);
        if (saluranInfo && created) {
          try {
            const salTaxSen = Math.round((Number(pricing && pricing.pajakNilai) || 0) * 100);
            await d1Run(
              env,
              `UPDATE orders SET saluran = ?, saluran_nama = ?, saluran_order_no = ?, saluran_komisen_persen = ?, saluran_komisen_sen = ?, saluran_markup_persen = ?, saluran_harga_manual = ?, promo_platform = ?, ongkir_platform = ?, diskaun_platform = ?, pajak_sen = ?, pajak_label = ?, pajak_persen = ?, bayar = ?, updated_at = ? WHERE id = ? AND kedai = ?`,
              [
                saluranInfo.channel.kode,
                saluranInfo.channel.nama,
                saluranInfo.orderNo,
                saluranInfo.channel.komisen_persen,
                saluranKomisenSen,
                saluranInfo.channel.markup_persen,
                saluranHargaManual,
                promoPlatformSen,
                ongkirPlatformSen,
                diskaunPlatformSen,
                salTaxSen,
                String((pricing && pricing.pajakLabel) || ''),
                Number(pricing && pricing.pajakPersen) || 0,
                saluranInfo.channel.nama,
                now,
                rid,
                auth.kode,
              ]
            );
            created = await getD1RowById(env, 'orders', rid) || created;
          } catch (salErr) {
            console.warn('saluran order simpan gagal:', salErr && salErr.message);
          }
        }
        // Berikan nomor antrian harian D/T untuk order baru dari pelayan/kasir (ikut grup jika meta.g sama, jangan timpa nomor lama)
        if (status === 'baru' && created && !String(created.no_antrian || '').trim()) {
          try {
            const antrianMapCreate = await assignNoAntrianForOrders(env, auth.kode, [created]);
            const assignedNoCreate = String(antrianMapCreate.get(String(rid)) || created.no_antrian || '').trim();
            if (assignedNoCreate) {
              await d1Run(
                env,
                "UPDATE orders SET no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END, updated_at = ? WHERE id = ? AND kedai = ?",
                [assignedNoCreate, now, rid, auth.kode]
              );
              created = await getD1RowById(env, 'orders', rid) || { ...created, no_antrian: assignedNoCreate };
            }
          } catch (anErr) {
            console.warn('assign no_antrian order create gagal:', anErr && anErr.message);
          }
        }
        if (status === 'selesai' && created) {
          try {
            const createAmtSen = Math.round((Number(created.total) || 0) * 100);
            const createTaxSen = Math.round((Number(pricing && pricing.pajakNilai) || 0) * 100);
            const einvCreateRes = await applyEinvoiceOnOrderFinish(env, {
              kedai: auth.kode,
              orderId: rid,
              existingNoStruk: String(created.no_struk || ''),
              checkoutKey: String(body?.checkout_key || body?.struk_key || ''),
              totalSen: createAmtSen,
              pajakSen: createTaxSen,
              pajakLabel: String((pricing && pricing.pajakLabel) || ''),
              pajakPersen: Number(pricing && pricing.pajakPersen) || 0,
              einvoiceMinta: body?.einvoice_minta ?? raw?.einvoice_minta,
              einvoicePembeli: body?.einvoice_pembeli ?? raw?.einvoice_pembeli,
              now,
            });
            if (einvCreateRes) {
              created = await getD1RowById(env, 'orders', rid) || created;
            }
          } catch (eiErr) {
            console.warn('einvoice order create selesai gagal:', eiErr && eiErr.message);
          }
        }
        broadcastToKedai(env, ctx, auth.kode, 'order_created', created, ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, created && created.no_antrian);
        if (priceAdjusted) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: isOfflineOrder ? 'SELISIH_HARGA_OFFLINE' : 'SELISIH_TOTAL_ORDER',
            kedai: auth.kode,
            order_id: rid,
            dari: String(hasClientTotal ? clientTotalNum : ''),
            ke: String(pricing.subtotal),
          }, ['bos']);
        }
        let versiMenuOrder = null;
        if (updatedMenusFromBahan.length) {
          versiMenuOrder = await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromBahan, { preloaded: preloadedFromBahan });
        } else if (shouldBumpPorsiVersi) {
          versiMenuOrder = await broadcastMenuUpdates(env, ctx, auth.kode, [{
            menu_id: menuId,
            nama: String(menuRow.nama || menu),
            stok_sebelum: Number(menuRow.stok) || 0,
            stok_sesudah: porsiStokSesudah,
            menuRow: { ...menuRow, stok: porsiStokSesudah, updated_at: now, $updatedAt: now },
          }]);
        }
        let issuedMejaToken = '';
        if (auth.isKatalog) {
          const reqMejaToken = getMejaTokenFromRequest(request, body);
          issuedMejaToken = await attachOrderToMejaSession(env, {
            kedai: auth.kode,
            meja,
            orderId: rid,
            token: reqMejaToken,
          });
        }
        const resp = {
          ok: true,
          row: created,
          serverRecalculated: true,
          priceAdjusted,
          selisihTotal,
          pricing,
        };
        if (created && String(created.no_antrian || '').trim()) resp.no_antrian = String(created.no_antrian).trim();
        if (created && created.no_struk) resp.no_struk = created.no_struk;
        if (created && Number(created.einvoice_wajib) === 1) resp.einvoice_wajib = 1;
        if (saluranInfo && created) {
          resp.saluran = created.saluran || saluranInfo.channel.kode;
          resp.saluran_nama = created.saluran_nama || saluranInfo.channel.nama;
          resp.saluran_order_no = created.saluran_order_no || saluranInfo.orderNo;
          resp.saluran_komisen_sen = Number(created.saluran_komisen_sen) || saluranKomisenSen;
          resp.promo_platform = Number(created.promo_platform) || promoPlatformSen;
          resp.ongkir_platform = Number(created.ongkir_platform) || ongkirPlatformSen;
          resp.diskaun_platform = Number(created.diskaun_platform) || diskaunPlatformSen;
        }
        if (versiMenuOrder !== null) resp.versi_menu = versiMenuOrder;
        if (hasResepBahanKurang && !(auth.isKatalog || auth.role === 'dapur')) {
          resp.bahanKurangWarning = true;
        }
        if (priceNotice) resp.priceNotice = priceNotice;
        if (issuedMejaToken) resp.meja_session_token = issuedMejaToken;
        return json(resp);
      }
      if (path === '/api/order/update' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'orders', id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);

        const raw = (body?.data && typeof body.data === 'object') ? body.data : {};
        if (raw.qty !== undefined) {
          return json({ ok: false, error: 'Field qty tidak boleh diubah lewat /api/order/update. Gunakan /api/order/split.' }, 400);
        }
        const curStatus = String(existing.status || '').toLowerCase();
        const isBosOrKasir = auth.role === 'bos' || auth.role === 'kasir';

        // Tolak pergantian menu / menu_id pada pesanan yang sudah dibuat
        if (raw.menu !== undefined && String(raw.menu).trim() !== String(existing.menu || '').trim()) {
          return json({ ok: false, error: 'Menu pesanan tidak boleh diubah. Batalkan lalu buat order baru.' }, 400);
        }
        if (raw.menu_id !== undefined && String(raw.menu_id).trim() !== String(existing.menu_id || '').trim()) {
          return json({ ok: false, error: 'menu_id pesanan tidak boleh diubah.' }, 400);
        }

        // Kunci pesanan yang sudah dibayar / selesai atau batal
        if (curStatus === 'selesai') {
          const triesNonSelesai = raw.status !== undefined && String(raw.status).trim().toLowerCase() !== 'selesai';
          const triesContentEdit =
            (raw.meja !== undefined && String(raw.meja).trim() !== String(existing.meja || '').trim())
            || (raw.harga !== undefined && !isExactSen(raw.harga, existing.harga))
            || (raw.total !== undefined && !isExactSen(raw.total, existing.total))
            || (raw.harga_asli !== undefined && Number(raw.harga_asli) !== Number(existing.harga_asli || 0))
            || (raw.diskon !== undefined && Number(raw.diskon) !== Number(existing.diskon || 0))
            || (raw.diskon_manual !== undefined && Number(raw.diskon_manual) > 0)
            || (raw.items !== undefined && String(raw.items || '').slice(0, 255) !== String(existing.items || ''))
            || (raw.bayar !== undefined && String(raw.bayar || '') !== String(existing.bayar || ''));
          if (triesNonSelesai || triesContentEdit) {
            return json({
              ok: false,
              code: 'ORDER_LOCKED',
              error: 'Order selesai terkunci, tidak bisa diubah status maupun isinya.',
              row: existing,
            }, 409);
          }
          return json({ ok: true, alreadyLocked: true, row: existing });
        }
        if (curStatus === 'batal') {
          const triesNonBatal = raw.status !== undefined && String(raw.status).trim().toLowerCase() !== 'batal';
          const triesContentEdit =
            raw.meja !== undefined
            || raw.harga !== undefined
            || raw.total !== undefined
            || raw.harga_asli !== undefined
            || raw.diskon !== undefined
            || raw.diskon_manual !== undefined
            || raw.items !== undefined
            || raw.bayar !== undefined;
          if (triesNonBatal || triesContentEdit) {
            return json({
              ok: false,
              code: 'ORDER_LOCKED',
              error: 'Order batal terkunci, tidak bisa diubah lagi.',
              row: existing,
            }, 409);
          }
          return json({ ok: true, row: existing });
        }

        if (raw.status !== undefined) {
          const nextStatus = String(raw.status).trim().toLowerCase();
          const ALLOWED_TRANSITIONS = {
            tunggu: ['baru', 'batal'],
            baru: ['masak', 'siap', 'antar', 'selesai', 'batal'],
            masak: ['siap', 'antar', 'selesai', 'batal'],
            siap: ['antar', 'selesai', 'batal'],
            antar: ['selesai', 'batal'],
            selesai: [],
            batal: [],
          };
          if ((auth.role === 'pelayan' || auth.role === 'dapur') && nextStatus === 'selesai') {
            return json({ ok: false, error: 'Peran "' + auth.role + '" tidak diizinkan menyelesaikan order.' }, 403);
          }
          if (!Object.prototype.hasOwnProperty.call(ALLOWED_TRANSITIONS, nextStatus)) {
            return json({ ok: false, code: 'INVALID_STATUS', error: 'Status order tidak dikenal: ' + nextStatus }, 409);
          }
          if (nextStatus !== curStatus && !(ALLOWED_TRANSITIONS[curStatus] || []).includes(nextStatus)) {
            return json({
              ok: false,
              code: 'INVALID_STATUS_TRANSITION',
              error: 'Transisi status dari "' + curStatus + '" ke "' + nextStatus + '" tidak diizinkan.',
              row: existing,
            }, 409);
          }
        }

        // Batasi peran untuk perubahan isi/harga/diskon/pembayaran
        const touchesPriceOrDiscount =
          raw.harga !== undefined
          || raw.total !== undefined
          || raw.harga_asli !== undefined
          || raw.diskon !== undefined
          || raw.diskon_manual !== undefined;
        const touchesPaymentFields = raw.bayar !== undefined || raw.kasir !== undefined;
        const changesMeja = raw.meja !== undefined && String(raw.meja).trim() !== String(existing.meja || '').trim();
        const changesItems = raw.items !== undefined && String(raw.items || '').slice(0, 255) !== String(existing.items || '');
        const allowPelayanMoveMeja = auth.role === 'pelayan' && changesMeja;
        if (!isBosOrKasir && (touchesPriceOrDiscount || touchesPaymentFields || (changesMeja && !allowPelayanMoveMeja) || changesItems)) {
          return json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: 'Peran "' + auth.role + '" tidak diizinkan mengubah harga, diskon, isi, meja, atau pembayaran pesanan.',
          }, 403);
        }

        // Validasi nilai diskon manual & diskon persen bila dikirim oleh bos/kasir
        const hasDiskonPersen = raw.diskon !== undefined && raw.diskon !== null && String(raw.diskon).trim() !== '';
        let reqDiskonPersen = undefined;
        if (hasDiskonPersen) {
          const numD = Number(raw.diskon);
          if (!Number.isFinite(numD) || numD < 0 || numD > 100) {
            return json({ ok: false, error: 'Diskon persen harus antara 0 sampai 100.' }, 400);
          }
          reqDiskonPersen = Math.floor(numD);
        }
        const hasDiskonManual = raw.diskon_manual !== undefined && raw.diskon_manual !== null && String(raw.diskon_manual).trim() !== '';
        let reqDiskonManual = 0;
        if (hasDiskonManual) {
          const numDm = Number(raw.diskon_manual);
          if (!Number.isFinite(numDm) || numDm < 0) {
            return json({ ok: false, error: 'Diskon manual harus berupa angka 0 atau lebih.' }, 400);
          }
          reqDiskonManual = numDm;
        }

        const patch = {};
        if (raw.status !== undefined) patch.status = String(raw.status).trim().toLowerCase();
        if (raw.meja !== undefined && (isBosOrKasir || allowPelayanMoveMeja)) patch.meja = String(raw.meja).trim();
        if (raw.pelayan !== undefined) patch.pelayan = String(raw.pelayan || '').slice(0, 60);
        if (raw.kasir !== undefined && isBosOrKasir) patch.kasir = String(raw.kasir || '').slice(0, 60);
        if (raw.bayar !== undefined && isBosOrKasir) {
          const cleanBayarUpd = String(raw.bayar || '').slice(0, 40);
          if (cleanBayarUpd) {
            const negUpd = await getShopNegara(env, auth.kode);
            if (!isPaymentMethodAllowedForNegara(cleanBayarUpd, negUpd.negara)) {
              const ownMt = getMetodeNonTunaiForNegara(negUpd.negara);
              return json({
                ok: false,
                code: 'METODE_BAYAR_NEGARA_MISMATCH',
                error: 'Metode bayar "' + cleanBayarUpd + '" tidak tersedia untuk negara warung ini (' + negUpd.negara + '). Gunakan ' + (ownMt || 'metode negara Anda') + '.',
              }, 400);
            }
          }
          patch.bayar = cleanBayarUpd;
        }
        if (raw.items !== undefined && isBosOrKasir) {
          // Pertahankan snapshot varian (v) agar harga tambahan varian tidak bisa dihapus diam-diam
          patch.items = mergeOrderMetaPreservingPricing(existing.items, String(raw.items || '').slice(0, 255));
        }

        const isFinishing = patch.status === 'selesai' && curStatus !== 'selesai';
        if (isFinishing && String(patch.bayar || '').trim().toLowerCase() === 'campur') {
          return json({
            ok: false,
            code: 'USE_PAY_MIXED',
            error: 'Pembayaran Campur wajib lewat /api/order/pay-mixed atau /api/order/split agar rincian tersimpan.',
          }, 400);
        }
        let priceAdjusted = false;
        let selisihTotal = 0;
        let priceNotice = '';
        let pricingSnapshot = null;
        let diskonAudit = null;
        let clientCompareVal = null;

        // Server selalu menghitung ulang harga/diskon/pajak/service dari snapshot pesanan di database
        if (isBosOrKasir && (touchesPriceOrDiscount || isFinishing || changesMeja || changesItems)) {
          const [pajakSettingRow, currencyRow] = await Promise.all([
            d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
            getShopCurrency(env, auth.kode),
          ]);
          const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});
          pricingSnapshot = computeSnapshotOrderPricing({
            existing,
            diskonOverride: reqDiskonPersen,
            diskonManualOverride: hasDiskonManual ? reqDiskonManual : undefined,
            mejaOverride: patch.meja !== undefined ? patch.meja : existing.meja,
            itemsOverride: patch.items !== undefined ? patch.items : existing.items,
            pajakCfg,
            currency: currencyRow,
          });
          if (hasDiskonManual && pricingSnapshot.diskonManualExceeds) {
            return json({
              ok: false,
              code: 'DISKON_INVALID',
              error: 'Diskon manual (' + pricingSnapshot.diskonManualRaw + ') tidak boleh melebihi subtotal pesanan (' + pricingSnapshot.subtotal + ').',
              serverSubtotal: pricingSnapshot.subtotal,
              serverTotal: pricingSnapshot.totalDenganPajak,
            }, 400);
          }

          if (pricingSnapshot.diskonPersenChanged || pricingSnapshot.diskonManual > 0) {
            diskonAudit = {
              dariPersen: pricingSnapshot.origDiscPersen,
              kePersen: pricingSnapshot.discPersen,
              diskonManual: pricingSnapshot.diskonManual,
              subtotalSebelum: pricingSnapshot.subtotal,
              subtotalSesudah: pricingSnapshot.subtotalSetelahDiskon,
              totalAkhir: pricingSnapshot.totalDenganPajak,
            };
          }

          // Cek selisih kiriman klien hanya untuk deteksi & log (TIDAK dipakai untuk hitungan)
          const hasClientTotal = raw.total !== undefined && raw.total !== null && String(raw.total).trim() !== '';
          const hasClientHarga = raw.harga !== undefined && raw.harga !== null && String(raw.harga).trim() !== '';
          const clientTotalNum = hasClientTotal ? Number(raw.total) : null;
          const clientHargaNum = hasClientHarga ? Number(raw.harga) : null;
          const tolEps = ORDER_TOTAL_TOLERANCE + 1e-9;
          const validClientTotal = clientTotalNum !== null && Number.isFinite(clientTotalNum);
          const validClientHarga = clientHargaNum !== null && Number.isFinite(clientHargaNum);
          const expectedTotalForWrite = isFinishing ? pricingSnapshot.totalDenganPajak : pricingSnapshot.subtotalSetelahDiskon;
          let redeemPlanForUpdate = null;
          if (isFinishing) {
            const rawRedeemPoin = body?.redeem_poin ?? raw?.redeem_poin;
            const custPhoneForRedeem = String(body?.customer_phone ?? raw?.customer_phone ?? parseOrderMetaServer(patch.items !== undefined ? patch.items : existing.items).hp ?? '').trim();
            redeemPlanForUpdate = await validateLoyaltyRedeem(env, auth.kode, {
              phone: custPhoneForRedeem,
              poin: rawRedeemPoin,
              maxDiscountSen: Math.round(pricingSnapshot.totalDenganPajak * 100),
              refKey: makeRedeemRefKey(auth.kode, 'upd_' + id),
            });
            if (!redeemPlanForUpdate.ok) {
              return json({ ok: false, code: redeemPlanForUpdate.code, error: redeemPlanForUpdate.error, saldo: redeemPlanForUpdate.saldo }, redeemPlanForUpdate.status || 400);
            }
          }
          const finalTotalAfterRedeem = (isFinishing && redeemPlanForUpdate && !redeemPlanForUpdate.skipped)
            ? roundSen(Math.max(0, Math.round(pricingSnapshot.totalDenganPajak * 100) - redeemPlanForUpdate.potonganSen) / 100)
            : expectedTotalForWrite;

          if (validClientTotal) {
            const diffPreTax = Math.abs(clientTotalNum - pricingSnapshot.subtotalSetelahDiskon);
            const diffWithTax = Math.abs(clientTotalNum - pricingSnapshot.totalDenganPajak);
            const diffAfterRedeem = Math.abs(clientTotalNum - finalTotalAfterRedeem);
            if (diffPreTax > tolEps && diffWithTax > tolEps && diffAfterRedeem > tolEps) {
              priceAdjusted = true;
              clientCompareVal = clientTotalNum;
              selisihTotal = Math.round((finalTotalAfterRedeem - clientTotalNum) * 100) / 100;
            }
          } else if (validClientHarga) {
            const diffHarga = Math.abs(clientHargaNum - pricingSnapshot.hargaUnit);
            if (diffHarga > tolEps) {
              priceAdjusted = true;
              clientCompareVal = clientHargaNum;
              selisihTotal = Math.round((pricingSnapshot.hargaUnit - clientHargaNum) * 100) / 100;
            }
          }

          if (priceAdjusted) {
            priceNotice = 'Total disesuaikan ke hitungan server ' + finalTotalAfterRedeem + ' (nilai dari klien: ' + clientCompareVal + ').';
          }

          if (isFinishing) {
            patch.harga = String(pricingSnapshot.hargaUnit);
            patch.diskon = pricingSnapshot.discPersen;
            patch.total = String(finalTotalAfterRedeem);
            patch._redeemPlan = (redeemPlanForUpdate && !redeemPlanForUpdate.skipped) ? redeemPlanForUpdate : null;
          } else if (pricingSnapshot.diskonPersenChanged || pricingSnapshot.diskonManual > 0 || (priceAdjusted && (raw.total !== undefined || raw.harga !== undefined))) {
            patch.harga = String(pricingSnapshot.hargaUnit);
            patch.diskon = pricingSnapshot.discPersen;
            patch.total = String(pricingSnapshot.subtotalSetelahDiskon);
          }
        }
        const updateRedeemPlan = patch._redeemPlan || null;
        delete patch._redeemPlan;

        if (!Object.keys(patch).length && !priceAdjusted) {
          return json({ ok: false, error: 'Tidak ada data valid untuk diupdate.' }, 400);
        }

        const expectedUpdatedAt = String(body?.expected_updated_at || raw?.expected_updated_at || '').trim();
        if (expectedUpdatedAt && String(existing.updated_at || '') && expectedUpdatedAt !== String(existing.updated_at || '')) {
          return json({
            ok: false,
            code: 'ORDER_CONFLICT',
            error: 'Order sudah diubah oleh pengguna lain. Silakan muat ulang dan coba lagi.',
            row: existing,
          }, 409);
        }
        let now = new Date().toISOString();
        if (existing.updated_at && now <= String(existing.updated_at)) {
          const prevMs = Date.parse(String(existing.updated_at));
          now = new Date((Number.isFinite(prevMs) ? prevMs : Date.now()) + 1).toISOString();
        }
        const actor = getActorFromAuth(auth, auth.role ? auth.role.toUpperCase() : 'STAF');
        const actorNama = String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40);
        const actorRole = String(actor.oleh_role || auth.role).slice(0, 20);
        const actorOlehStr = (actorNama + ' (' + actorRole + ')').slice(0, 60);

        const isCancellingEarly = patch.status === 'batal' && curStatus !== 'batal';
        if (isCancellingEarly) {
          const sebabCheck = normalisasiAlasanBatal(
            raw?.sebab ?? body?.sebab,
            raw?.sebab_lain ?? body?.sebab_lain
          );
          if (!sebabCheck.ok) {
            return json({
              ok: false,
              code: sebabCheck.code,
              error: sebabCheck.error,
              pilihan: ALASAN_BATAL_LIST,
            }, 400);
          }
          patch.sebab = sebabCheck.sebab;
          patch.dibatalkan_oleh = actorOlehStr;
        }

        const auditLogStmts = [];
        if (priceAdjusted && pricingSnapshot) {
          const expectedLogTotal = isFinishing ? pricingSnapshot.totalDenganPajak : pricingSnapshot.subtotalSetelahDiskon;
          const logDetail = ('Update order ' + id + ' • ' + (existing.menu || existing.menu_id) + ' x' + (Number(existing.qty) || 1)
            + ' • klien=' + (clientCompareVal !== null ? clientCompareVal : '-')
            + ' • server=' + expectedLogTotal + ' (selisih=' + selisihTotal + ')'
            + ' • oleh ' + actorOlehStr).slice(0, 255);
          auditLogStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe('log_upd_prc_' + id.slice(0, 14) + '_' + Date.now().toString(36)),
              auth.kode,
              'SELISIH_TOTAL_ORDER',
              logDetail,
              actorOlehStr,
              String(clientCompareVal !== null ? clientCompareVal : ''),
              String(expectedLogTotal),
              now,
              now
            )
          );
        }
        if (diskonAudit) {
          const parts = [];
          if (diskonAudit.kePersen !== diskonAudit.dariPersen) {
            parts.push('diskon ' + diskonAudit.dariPersen + '% -> ' + diskonAudit.kePersen + '%');
          }
          if (diskonAudit.diskonManual > 0) {
            parts.push('diskon_manual=' + diskonAudit.diskonManual);
          }
          const logDetail = ('Order ' + id + ' • ' + (existing.menu || existing.menu_id) + ' x' + (Number(existing.qty) || 1)
            + ' • ' + parts.join(', ')
            + ' • sub=' + diskonAudit.subtotalSebelum + ' -> ' + diskonAudit.subtotalSesudah
            + ' • total=' + diskonAudit.totalAkhir
            + ' • oleh ' + actorOlehStr).slice(0, 255);
          auditLogStmts.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe('log_disc_' + id.slice(0, 16) + '_' + Date.now().toString(36)),
              auth.kode,
              'DISKON_MANUAL',
              logDetail,
              actorOlehStr,
              String(diskonAudit.subtotalSebelum),
              String(diskonAudit.subtotalSesudah),
              now,
              now
            )
          );
        }

        if (isFinishing) {
          const effPelayan = patch.pelayan !== undefined ? patch.pelayan : String(existing.pelayan || '');
          const effKasir = patch.kasir !== undefined ? patch.kasir : String(existing.kasir || '');
          const effOmzet = resolveOrderOmzetForKomisi({
            total: patch.total !== undefined ? patch.total : existing.total,
            harga: patch.harga !== undefined ? patch.harga : existing.harga,
            qty: existing.qty,
          });
          const komSnap = await resolveKomisiSnapshotForOrder(env, auth.kode, {
            pelayan: effPelayan,
            kasir: effKasir,
            omzet: effOmzet,
          });
          patch.komisi_staf_id = komSnap.komisi_staf_id;
          patch.komisi_staf = komSnap.komisi_staf;
          patch.komisi_persen = komSnap.komisi_persen;
          patch.komisi_nominal = komSnap.komisi_nominal;
          patch.lunas_at = now;
          if (existing.modal_snapshot === null || existing.modal_snapshot === undefined) {
            const mSnapRow = existing.menu_id ? await getD1RowById(env, 'menus', String(existing.menu_id)) : null;
            patch.modal_snapshot = (mSnapRow && Number.isFinite(Number(mSnapRow.modal))) ? Number(mSnapRow.modal) : 0;
          }
        }

        const cols = Object.keys(patch);
        const sets = cols.map(c => c + ' = ?');
        sets.push('updated_at = ?');
        const vals = [...cols.map(c => patch[c]), now, id];

        const isVerifying = patch.status === 'baru' && curStatus === 'tunggu';
        const isAlreadyVerifiedRetry = patch.status === 'baru' && curStatus === 'baru';
        const isCancelling = patch.status === 'batal' && curStatus !== 'batal';
        const shouldReturnStock = isCancelling && curStatus === 'baru';
        const shouldLogBuang = isCancelling && (curStatus === 'masak' || curStatus === 'siap' || curStatus === 'antar');
        let didReturBatch = false;
        let updatedMenusFromRetur = [];
        let preloadedFromRetur = null;
        let verifyMeta = null;

        if (isVerifying) {
          if (auth.role === 'dapur') {
            return json({ ok: false, error: 'Peran "dapur" tidak diizinkan memverifikasi pesanan menunggu.' }, 403);
          }
          const allowForce = auth.role === 'bos' || auth.role === 'kasir';
          const paksaFlag = Boolean(body?.paksa || raw?.paksa);
          const plan = await buildVerifikasiOrdersPlan(env, auth, [existing], {
            paksa: allowForce && paksaFlag,
            allowNegative: allowForce,
            // Penandaan habis manual tidak boleh dipaksa oleh verifikasi bos/kasir; hanya webhook bayar.
            allowSoldOut: false,
            pelayanName: patch.pelayan,
            kasirName: patch.kasir,
            now,
          });
          if (!plan.ok) {
            return json({
              ok: false,
              insufficientStock: Boolean(plan.insufficientStock),
              markedSoldOut: Boolean(plan.markedSoldOut),
              needConfirm: Boolean(plan.needConfirm),
              masalah: plan.masalah || [],
              error: plan.error,
            }, plan.status || 400);
          }
          // Tetapkan nomor antrian harian D/T saat verifikasi 1 item (tunggu -> baru), pakai ulang nomor lama/grup jika sudah ada
          const existingNoAntrian = String(existing.no_antrian || '').trim();
          let assignedVerifyNo = existingNoAntrian;
          if (!assignedVerifyNo) {
            const antrianMapVerify = await assignNoAntrianForOrders(env, auth.kode, [existing]);
            assignedVerifyNo = String(antrianMapVerify.get(String(id)) || '').trim();
          }
          const verifySets = [...sets];
          const verifyVals = [...vals];
          if (assignedVerifyNo) {
            verifySets.unshift("no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END");
            verifyVals.unshift(assignedVerifyNo);
          }
          // Penjaga klaim atomik: hanya satu permintaan yang bisa mengubah tunggu -> baru
          const claimRes = await d1Run(
            env,
            "UPDATE orders SET " + verifySets.join(', ') + " WHERE id = ? AND kedai = ? AND status = 'tunggu'",
            [...verifyVals, auth.kode]
          );
          if (claimRes && claimRes.meta && claimRes.meta.changes === 0) {
            const curRow = await getD1RowById(env, 'orders', id);
            const curNo = String((curRow && curRow.no_antrian) || existing.no_antrian || '').trim();
            return json({ ok: true, alreadyVerified: true, row: curRow || existing, ...(curNo ? { no_antrian: curNo } : {}) });
          }
          try {
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                await env.DB.batch([...plan.stmts, ...auditLogStmts]);
                break;
              } catch (bErr) {
                if (attempt === 0 && allowForce && isCheckConstraintError(bErr)) {
                  const migrated = await ensureMenusAllowNegativeStok(env);
                  if (migrated) continue;
                }
                throw bErr;
              }
            }
          } catch (vErr) {
            // Rollback status agar tidak ada pesanan 'baru' tanpa pemotongan stok
            await d1Run(env, "UPDATE orders SET status = 'tunggu', updated_at = ? WHERE id = ? AND kedai = ?", [now, id, auth.kode]).catch(() => {});
            if (isCheckConstraintError(vErr)) {
              return json({ ok: false, insufficientStock: true, error: 'Stok "' + (existing.menu || existing.menu_id) + '" tidak cukup.' }, 400);
            }
            throw vErr;
          }
          didReturBatch = true;
          updatedMenusFromRetur = plan.updatedMenus || [];
          preloadedFromRetur = plan.preloaded || null;
          verifyMeta = { paksa: plan.isPaksa, logAksi: plan.logAksi, logDetail: plan.logDetail };
        } else if (shouldReturnStock) {
          const sebab = patch.sebab || String(raw?.sebab ?? body?.sebab ?? '').trim();
          const ret = await buildReturOrderStokStmts(env, auth, existing, id, null, now, sebab);
          if (ret.didRetur) {
            let claimRes = null;
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                claimRes = await d1Run(
                  env,
                  "UPDATE orders SET " + sets.join(', ') + " WHERE id = ? AND kedai = ? AND status = 'baru' AND updated_at = ?",
                  [...vals, auth.kode, String(existing.updated_at || '')]
                );
                break;
              } catch (bErr) {
                if (attempt === 0 && await tryAutoAddMissingColumns(env, bErr, 'UPDATE orders SET ' + sets.join(', '), 'orders')) {
                  continue;
                }
                throw bErr;
              }
            }
            if (claimRes && claimRes.meta && Number(claimRes.meta.changes) === 0) {
              const latestRow = await getD1RowById(env, 'orders', id);
              return json({
                ok: false,
                code: 'ORDER_CONFLICT',
                error: 'Order sudah diubah oleh pengguna lain. Silakan muat ulang dan coba lagi.',
                row: latestRow || existing,
              }, 409);
            }
            try {
              await env.DB.batch([...ret.stmts.slice(1), ...auditLogStmts]);
            } catch (bErr) {
              const rollbackCols = cols.filter((c) => Object.prototype.hasOwnProperty.call(existing, c));
              const rollbackSets = [...rollbackCols.map((c) => c + ' = ?'), 'updated_at = ?'];
              const rollbackVals = [...rollbackCols.map((c) => existing[c]), String(existing.updated_at || now), id, auth.kode];
              await d1Run(env, 'UPDATE orders SET ' + rollbackSets.join(', ') + ' WHERE id = ? AND kedai = ?', rollbackVals).catch(() => {});
              throw bErr;
            }
            didReturBatch = true;
            updatedMenusFromRetur = ret.updatedMenus || [];
            preloadedFromRetur = ret.preloaded || null;
          }
        } else if (shouldLogBuang) {
          const sebabRaw = patch.sebab || String(raw?.sebab ?? body?.sebab ?? '').trim();
          const mId = existing.menu_id ? String(existing.menu_id) : null;
          let curStok = 0;
          if (mId) {
            const mRow = await getD1RowById(env, 'menus', mId);
            if (mRow) curStok = Number(mRow.stok) || 0;
          }
          let claimRes = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              claimRes = await d1Run(
                env,
                "UPDATE orders SET " + sets.join(', ') + " WHERE id = ? AND kedai = ? AND status NOT IN ('selesai', 'batal') AND updated_at = ?",
                [...vals, auth.kode, String(existing.updated_at || '')]
              );
              break;
            } catch (bErr) {
              if (attempt === 0 && await tryAutoAddMissingColumns(env, bErr, 'UPDATE orders SET ' + sets.join(', '), 'orders')) {
                continue;
              }
              throw bErr;
            }
          }
          if (claimRes && claimRes.meta && Number(claimRes.meta.changes) === 0) {
            const latestRow = await getD1RowById(env, 'orders', id);
            return json({
              ok: false,
              code: 'ORDER_CONFLICT',
              error: 'Order sudah diubah oleh pengguna lain. Silakan muat ulang dan coba lagi.',
              row: latestRow || existing,
            }, 409);
          }
          const psStmt = preparePergerakanStok(env, {
            kedai: auth.kode,
            menuId: mId,
            jenis: 'penyesuaian',
            qty: 0,
            stokSebelum: curStok,
            stokSesudah: curStok,
            sebab: ('Buang: ' + sebabRaw).slice(0, 200),
            refJenis: 'batal_buang',
            refId: id,
            olehRole: actorRole,
            olehNama: actorNama,
            now,
          });
          const logDetail = (existing.menu || mId || id) + ' x' + (Number(existing.qty) || 0)
            + ' • batal dari ' + curStatus + ' (buang, stok tidak kembali) • ' + sebabRaw
            + ' • oleh ' + actorOlehStr + ' • ' + now;
          const logStmt = prepareLogStok(env, {
            kedai: auth.kode,
            aksi: 'BATAL_BUANG',
            detail: logDetail,
            oleh: actorOlehStr,
            dari: curStatus,
            ke: 'batal',
            now,
          });
          try {
            await env.DB.batch([psStmt, logStmt, ...auditLogStmts]);
          } catch (bErr) {
            const rollbackCols = cols.filter((c) => Object.prototype.hasOwnProperty.call(existing, c));
            const rollbackSets = [...rollbackCols.map((c) => c + ' = ?'), 'updated_at = ?'];
            const rollbackVals = [...rollbackCols.map((c) => existing[c]), String(existing.updated_at || now), id, auth.kode];
            await d1Run(env, 'UPDATE orders SET ' + rollbackSets.join(', ') + ' WHERE id = ? AND kedai = ?', rollbackVals).catch(() => {});
            throw bErr;
          }
          didReturBatch = true;
        }
        if (isCancelling && !shouldReturnStock && !shouldLogBuang) {
          auditLogStmts.push(
            prepareLogStok(env, {
              kedai: auth.kode,
              aksi: curStatus === 'tunggu' ? 'TOLAK_QR' : 'BATAL_ORDER',
              detail: ((existing.meja || '-') + ' • ' + (existing.menu || existing.menu_id || id) + ' x' + (Number(existing.qty) || 0)
                + ' • ' + (patch.sebab || '') + ' • oleh ' + actorOlehStr).slice(0, 255),
              oleh: actorOlehStr,
              dari: curStatus,
              ke: 'batal',
              now,
            })
          );
        }
        let redeemClaimForUpdate = null;
        if (!didReturBatch) {
          if (updateRedeemPlan && isFinishing) {
            // Klaim atomik pesanan dulu agar poin tidak terpotong bila pesanan sudah lunas/batal atau berubah
            const guardClaim = await d1Run(
              env,
              "UPDATE orders SET " + sets.join(', ') + " WHERE id = ? AND kedai = ? AND status NOT IN ('selesai', 'batal') AND updated_at = ?",
              [...vals, auth.kode, String(existing.updated_at || '')]
            );
            if (!guardClaim || !guardClaim.meta || Number(guardClaim.meta.changes) === 0) {
              return json({
                ok: false,
                code: 'ORDER_LOCKED',
                error: 'Order sudah selesai atau dibatalkan oleh transaksi lain. Poin tidak dipotong.',
              }, 409);
            }
            redeemClaimForUpdate = await claimRedeemPoints(env, auth.kode, {
              customerId: updateRedeemPlan.customer_id,
              phoneNorm: updateRedeemPlan.phone_norm,
              poin: updateRedeemPlan.poin,
              refKey: updateRedeemPlan.ref_key,
              catatan: 'Tukar poin order ' + id + ' (potongan ' + updateRedeemPlan.potongan + ')',
            });
            if (!redeemClaimForUpdate.ok) {
              // Kembalikan order ke kondisi semula -> batal bayar, order & poin utuh
              await d1Run(
                env,
                'UPDATE orders SET status = ?, kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ?',
                [
                  String(existing.status || 'baru'),
                  String(existing.kasir || ''),
                  String(existing.bayar || ''),
                  String(existing.harga || '0'),
                  roundSen(Number(existing.harga_asli) || 0),
                  Math.round(Number(existing.diskon) || 0),
                  String(existing.total || '0'),
                  String(existing.komisi_staf_id || ''),
                  String(existing.komisi_staf || ''),
                  Number(existing.komisi_persen) || 0,
                  Number(existing.komisi_nominal) || 0,
                  String(existing.lunas_at || ''),
                  String(existing.updated_at || now),
                  id,
                  auth.kode,
                ]
              ).catch(() => {});
              return json({ ok: false, code: redeemClaimForUpdate.code, error: redeemClaimForUpdate.error }, redeemClaimForUpdate.status || 409);
            }
            if (auditLogStmts.length) {
              try {
                await env.DB.batch(auditLogStmts);
              } catch (logErr) {
                await rollbackRedeemPoints(env, auth.kode, redeemClaimForUpdate);
                await d1Run(
                  env,
                  'UPDATE orders SET status = ?, kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ?',
                  [
                    String(existing.status || 'baru'),
                    String(existing.kasir || ''),
                    String(existing.bayar || ''),
                    String(existing.harga || '0'),
                    roundSen(Number(existing.harga_asli) || 0),
                    Math.round(Number(existing.diskon) || 0),
                    String(existing.total || '0'),
                    String(existing.komisi_staf_id || ''),
                    String(existing.komisi_staf || ''),
                    Number(existing.komisi_persen) || 0,
                    Number(existing.komisi_nominal) || 0,
                    String(existing.lunas_at || ''),
                    String(existing.updated_at || now),
                    id,
                    auth.kode,
                  ]
                ).catch(() => {});
                throw logErr;
              }
            }
          } else if (auditLogStmts.length && cols.length) {
            const lockVals = [...vals, auth.kode, String(existing.updated_at || '')];
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const updStmt = env.DB.prepare(
                  "UPDATE orders SET " + sets.join(', ') + " WHERE id = ? AND kedai = ? AND status NOT IN ('selesai', 'batal') AND updated_at = ?"
                ).bind(...lockVals);
                const batchRes = await env.DB.batch([updStmt, ...auditLogStmts]);
                const updMeta = batchRes && batchRes[0] && batchRes[0].meta;
                if (updMeta && Number(updMeta.changes) === 0) {
                  const latestRow = await getD1RowById(env, 'orders', id);
                  return json({
                    ok: false,
                    code: 'ORDER_CONFLICT',
                    error: 'Order sudah diubah oleh pengguna lain. Silakan muat ulang dan coba lagi.',
                    row: latestRow || existing,
                  }, 409);
                }
                break;
              } catch (bErr) {
                if (attempt === 0 && await tryAutoAddMissingColumns(env, bErr, 'UPDATE orders SET ' + sets.join(', '), 'orders')) {
                  continue;
                }
                throw bErr;
              }
            }
          } else if (auditLogStmts.length) {
            await env.DB.batch(auditLogStmts);
          } else {
            const lockRes = await d1Run(
              env,
              "UPDATE orders SET " + sets.join(', ') + " WHERE id = ? AND kedai = ? AND status NOT IN ('selesai', 'batal') AND updated_at = ?",
              [...vals, auth.kode, String(existing.updated_at || '')]
            );
            if (lockRes && lockRes.meta && Number(lockRes.meta.changes) === 0) {
              const latestRow = await getD1RowById(env, 'orders', id);
              return json({
                ok: false,
                code: 'ORDER_CONFLICT',
                error: 'Order sudah diubah oleh pengguna lain. Silakan muat ulang dan coba lagi.',
                row: latestRow || existing,
              }, 409);
            }
          }
        }
        let updated = await getD1RowById(env, 'orders', id);
        let einvUpdRes = null;
        if (isFinishing && updated) {
          try {
            const amtSen = Math.round((Number(updated.total) || 0) * 100);
            const taxSen = Math.round((Number(pricingSnapshot && pricingSnapshot.pajakNilai) || 0) * 100);
            einvUpdRes = await applyEinvoiceOnOrderFinish(env, {
              kedai: auth.kode,
              orderId: id,
              existingNoStruk: String(existing.no_struk || updated.no_struk || ''),
              checkoutKey: String(body?.checkout_key || body?.struk_key || raw?.checkout_key || ''),
              totalSen: amtSen,
              pajakSen: taxSen,
              pajakLabel: String((pricingSnapshot && pricingSnapshot.pajakLabel) || ''),
              pajakPersen: Number(pricingSnapshot && pricingSnapshot.pajakPersen) || 0,
              einvoiceMinta: body?.einvoice_minta ?? raw?.einvoice_minta,
              einvoicePembeli: body?.einvoice_pembeli ?? raw?.einvoice_pembeli,
              now,
            });
            if (einvUpdRes) {
              updated = await getD1RowById(env, 'orders', id) || updated;
            }
          } catch (eiErr) {
            console.warn('einvoice order selesai gagal:', eiErr && eiErr.message);
          }
          try {
            const amtSen = Math.round((Number(updated.total) || 0) * 100);
            if (amtSen > 0) {
              const saleMutStmts = await buildOrderSaleMutasiStmts(env, {
                kedai: auth.kode,
                orderId: id,
                totalSen: amtSen,
                bayar: String(updated.bayar || 'Tunai'),
                saluran: String(updated.saluran || ''),
                keterangan: `Penjualan ${updated.meja || ''} ${updated.menu || ''}`.trim(),
                olehNama: String(updated.kasir || actorOlehStr || auth.role || ''),
                mataUang: String(updated.mata_uang || '').trim().toUpperCase() || await getShopCurrency(env, auth.kode),
                now,
              });
              if (saleMutStmts.length) await env.DB.batch(saleMutStmts);
            }
          } catch (mErr) {
            console.warn('akun_mutasi order selesai gagal:', mErr && mErr.message);
          }
        } else if (isCancelling) {
          try {
            await ensureAkunTables(env);
            await prepareMutasiCancelByRef(env, {
              kedai: auth.kode,
              refJenis: 'order',
              refId: id,
              alasan: String(patch.sebab || 'Order dibatalkan'),
              oleh: actorOlehStr,
              now,
            }).run();
          } catch (mErr) {
            console.warn('akun_mutasi order batal gagal:', mErr && mErr.message);
          }
        }
        broadcastToKedai(env, ctx, auth.kode, 'order_updated', stripKomisiFromOrder(updated), ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, (updated && updated.no_antrian) || (existing && existing.no_antrian));
        if (isFinishing || isCancelling) {
          await dissolveEmptyTableGroups(env, ctx, auth.kode, [String(existing.meja || ''), String((updated && updated.meja) || '')]);
        }
        if (verifyMeta) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: verifyMeta.logAksi,
            kedai: auth.kode,
            order_id: id,
            detail: verifyMeta.logDetail,
          }, ['bos']);
        }
        if (priceAdjusted && pricingSnapshot) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'SELISIH_TOTAL_ORDER',
            kedai: auth.kode,
            order_id: id,
            dari: String(clientCompareVal !== null ? clientCompareVal : ''),
            ke: String(isFinishing ? pricingSnapshot.totalDenganPajak : pricingSnapshot.subtotalSetelahDiskon),
          }, ['bos']);
        }
        if (diskonAudit) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'DISKON_MANUAL',
            kedai: auth.kode,
            order_id: id,
            oleh: actorOlehStr,
            dari: String(diskonAudit.subtotalSebelum),
            ke: String(diskonAudit.subtotalSesudah),
          }, ['bos']);
        }
        if (updatedMenusFromRetur.length) {
          await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromRetur, { preloaded: preloadedFromRetur });
        }
        let loyaltyRes = null;
        if (isFinishing && updated) {
          const custPhone = String(body?.customer_phone ?? raw?.customer_phone ?? parseOrderMetaServer(updated.items).hp ?? '').trim();
          if (custPhone) {
            loyaltyRes = await awardLoyaltyPoints(env, auth.kode, {
              phone: custPhone,
              orders: [{ id, totalSen: Math.max(0, Math.round((Number(updated.total) || 0) * 100)) }],
              source: String(updated.bayar || patch.bayar || 'kasir'),
            });
          }
        }
        if (redeemClaimForUpdate && redeemClaimForUpdate.ok) {
          loyaltyRes = {
            ...(loyaltyRes || { earned: 0, phone_norm: redeemClaimForUpdate.phone_norm }),
            redeemed: redeemClaimForUpdate.redeemed,
            potongan_sen: updateRedeemPlan.potonganSen,
            potongan: updateRedeemPlan.potongan,
            saldo: (loyaltyRes && loyaltyRes.saldo !== undefined) ? loyaltyRes.saldo : redeemClaimForUpdate.saldo,
          };
        }
        const updRowSafe = auth.role === 'bos' ? updated : stripKomisiFromOrder(updated);
        const resp = { ok: true, row: updRowSafe };
        if (updated && String(updated.no_antrian || '').trim()) resp.no_antrian = String(updated.no_antrian).trim();
        if (einvUpdRes) {
          resp.no_struk = einvUpdRes.no_struk;
          resp.einvoice_wajib = einvUpdRes.einvoice_wajib;
        } else if (updated && updated.no_struk) {
          resp.no_struk = updated.no_struk;
          resp.einvoice_wajib = Number(updated.einvoice_wajib) === 1 ? 1 : 0;
        }
        if (isAlreadyVerifiedRetry) resp.alreadyVerified = true;
        if (verifyMeta) resp.paksa = verifyMeta.paksa;
        if (pricingSnapshot) {
          resp.serverRecalculated = true;
          resp.priceAdjusted = priceAdjusted;
          resp.selisihTotal = selisihTotal;
          resp.pricing = pricingSnapshot;
          if (priceNotice) resp.priceNotice = priceNotice;
        }
        if (loyaltyRes && (loyaltyRes.earned > 0 || loyaltyRes.redeemed > 0 || loyaltyRes.duplicate_count > 0)) {
          resp.loyalty = loyaltyRes;
        }
        return json(resp);
      }
      if (path === '/api/order/verifikasi-grup' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const reqIds = Array.isArray(body?.order_ids)
          ? Array.from(new Set(body.order_ids.map((x) => String(x || '').trim()).filter(Boolean)))
          : [];
        const mejaFilter = String(body?.meja || '').trim();
        const grupFilter = String(body?.grup || '').trim();
        if (!reqIds.length && !mejaFilter) {
          return json({ ok: false, error: 'order_ids atau meja wajib diisi.' }, 400);
        }

        let targetRows = [];
        if (reqIds.length) {
          const fetchedMap = await getD1RowsByIds(env, 'orders', reqIds);
          const allMejaRows = [];
          for (const oid of reqIds) {
            const row = fetchedMap.get(oid);
            if (!row) continue;
            if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) {
              return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
            }
            allMejaRows.push(row);
          }
          targetRows = allMejaRows.filter((r) => String(r.status || '').toLowerCase() === 'tunggu');
          if (!targetRows.length) {
            return json({ ok: true, alreadyVerified: true, updatedIds: [], rows: allMejaRows });
          }
        } else {
          const candidates = await d1All(
            env,
            'orders',
            "SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = 'tunggu' ORDER BY created_at ASC",
            [auth.kode, mejaFilter]
          );
          targetRows = grupFilter
            ? candidates.filter((r) => String(parseOrderMetaServer(r.items).g || '').trim() === grupFilter)
            : candidates;
          if (!targetRows.length) {
            return json({ ok: true, alreadyVerified: true, updatedIds: [], rows: [] });
          }
        }

        const allowForce = auth.role === 'bos' || auth.role === 'kasir';
        const paksaFlag = Boolean(body?.paksa);
        const pelayanVal = body?.pelayan !== undefined ? String(body.pelayan || '').slice(0, 60) : undefined;
        const kasirVal = body?.kasir !== undefined ? String(body.kasir || '').slice(0, 60) : undefined;
        const now = new Date().toISOString();

        const plan = await buildVerifikasiOrdersPlan(env, auth, targetRows, {
          paksa: allowForce && paksaFlag,
          allowNegative: allowForce,
          // Penandaan habis manual tidak boleh dipaksa oleh verifikasi bos/kasir; hanya webhook bayar.
          allowSoldOut: false,
          pelayanName: pelayanVal,
          kasirName: kasirVal,
          grupLabel: grupFilter || String(parseOrderMetaServer(targetRows[0].items).g || '').trim() || '',
          now,
        });
        if (!plan.ok) {
          return json({
            ok: false,
            insufficientStock: Boolean(plan.insufficientStock),
            markedSoldOut: Boolean(plan.markedSoldOut),
            needConfirm: Boolean(plan.needConfirm),
            masalah: plan.masalah || [],
            error: plan.error,
          }, plan.status || 400);
        }

        // Tetapkan nomor antrian harian D/T per grup order secara atomik saat masuk dapur (tunggu -> baru)
        const antrianMap = await assignNoAntrianForOrders(env, auth.kode, targetRows);

        // Klaim semua baris tunggu secara atomik dalam satu batch
        const claimStmts = targetRows.map((ord) => {
          const assignedNo = String(antrianMap.get(String(ord.id)) || ord.no_antrian || '').trim();
          const setCols = ["status = 'baru'", "no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END", 'updated_at = ?'];
          const bindVals = [assignedNo, now];
          if (pelayanVal !== undefined && pelayanVal !== '') {
            setCols.push('pelayan = ?');
            bindVals.push(pelayanVal);
          }
          if (kasirVal !== undefined && kasirVal !== '') {
            setCols.push('kasir = ?');
            bindVals.push(kasirVal);
          }
          bindVals.push(ord.id, auth.kode);
          return env.DB.prepare(
            "UPDATE orders SET " + setCols.join(', ') + " WHERE id = ? AND kedai = ? AND status = 'tunggu'"
          ).bind(...bindVals);
        });

        const claimResults = await env.DB.batch(claimStmts);
        const wonIds = [];
        for (let i = 0; i < targetRows.length; i++) {
          const ch = claimResults[i] && claimResults[i].meta ? Number(claimResults[i].meta.changes) : 0;
          if (ch > 0) wonIds.push(targetRows[i].id);
        }
        if (wonIds.length === 0) {
          return json({ ok: true, alreadyVerified: true, updatedIds: [], rows: [] });
        }
        if (wonIds.length !== targetRows.length) {
          const revertStmts = wonIds.map((oid) =>
            env.DB.prepare("UPDATE orders SET status = 'tunggu', updated_at = ? WHERE id = ? AND kedai = ?").bind(now, oid, auth.kode)
          );
          await env.DB.batch(revertStmts).catch(() => {});
          return json({ ok: false, error: 'Sebagian pesanan dalam grup sudah berubah status oleh pengguna lain. Muat ulang dan coba lagi.' }, 409);
        }

        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await env.DB.batch(plan.stmts);
              break;
            } catch (bErr) {
              if (attempt === 0 && allowForce && isCheckConstraintError(bErr)) {
                const migrated = await ensureMenusAllowNegativeStok(env);
                if (migrated) continue;
              }
              throw bErr;
            }
          }
        } catch (vErr) {
          const revertStmts = wonIds.map((oid) =>
            env.DB.prepare("UPDATE orders SET status = 'tunggu', updated_at = ? WHERE id = ? AND kedai = ?").bind(now, oid, auth.kode)
          );
          await env.DB.batch(revertStmts).catch(() => {});
          if (isCheckConstraintError(vErr)) {
            return json({ ok: false, insufficientStock: true, error: 'Stok tidak mencukupi untuk memverifikasi grup ini.' }, 400);
          }
          throw vErr;
        }

        const updatedMap = await getD1RowsByIds(env, 'orders', wonIds);
        const updatedRows = [];
        for (const oid of wonIds) {
          const r = updatedMap.get(oid);
          if (r) updatedRows.push(r);
        }
        broadcastOrderUpdates(env, ctx, auth.kode, updatedRows, ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, updatedRows.map((r) => r && r.no_antrian));
        broadcastToKedai(env, ctx, auth.kode, 'log_created', {
          aksi: plan.logAksi,
          kedai: auth.kode,
          detail: plan.logDetail,
        }, ['bos']);
        if (plan.updatedMenus && plan.updatedMenus.length) {
          await broadcastMenuUpdates(env, ctx, auth.kode, plan.updatedMenus, { preloaded: plan.preloaded });
        }
        const firstAntrian = updatedRows.map((r) => String((r && r.no_antrian) || '').trim()).find(Boolean) || '';
        return json({
          ok: true,
          updatedIds: wonIds,
          rows: updatedRows,
          ...(firstAntrian ? { no_antrian: firstAntrian } : {}),
          paksa: plan.isPaksa,
          masalah: plan.masalah || [],
        });
      }
      if (path === '/api/order/tolak-grup' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const reqIds = Array.isArray(body?.order_ids)
          ? Array.from(new Set(body.order_ids.map((x) => String(x || '').trim()).filter(Boolean)))
          : [];
        const mejaFilter = String(body?.meja || '').trim();
        const grupFilter = String(body?.grup || '').trim();
        if (!reqIds.length && !mejaFilter) {
          return json({ ok: false, error: 'order_ids atau meja wajib diisi.' }, 400);
        }

        let targetRows = [];
        if (reqIds.length) {
          const fetchedMap = await getD1RowsByIds(env, 'orders', reqIds);
          for (const oid of reqIds) {
            const row = fetchedMap.get(oid);
            if (!row) continue;
            if (String(row.kedai || '').trim().toUpperCase() !== auth.kode) {
              return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
            }
            if (String(row.status || '').toLowerCase() === 'tunggu') targetRows.push(row);
          }
        } else {
          const candidates = await d1All(
            env,
            'orders',
            "SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = 'tunggu' ORDER BY created_at ASC",
            [auth.kode, mejaFilter]
          );
          targetRows = grupFilter
            ? candidates.filter((r) => String(parseOrderMetaServer(r.items).g || '').trim() === grupFilter)
            : candidates;
        }
        if (!targetRows.length) {
          return json({ ok: true, rejectedIds: [], rows: [] });
        }

        const sebabCheck = normalisasiAlasanBatal(body?.sebab, body?.sebab_lain);
        if (!sebabCheck.ok) {
          return json({
            ok: false,
            code: sebabCheck.code,
            error: sebabCheck.error,
            pilihan: ALASAN_BATAL_LIST,
          }, 400);
        }

        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, body?.pelayan || body?.kasir || '');
        const olehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role) + ')').slice(0, 60);
        const mejaLabel = String(targetRows[0].meja || mejaFilter || '-');
        const grupTag = grupFilter ? `grup ${grupFilter} • ` : '';
        const summary = targetRows.map((o) => `${o.menu || o.menu_id} x${Math.max(1, Math.floor(Number(o.qty) || 1))}`).join(', ');
        let results = [];
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const logStmt = prepareLogStok(env, {
              kedai: auth.kode,
              aksi: 'TOLAK_QR_GRUP',
              detail: `${mejaLabel} • ${grupTag}${summary} • ${sebabCheck.sebab} • ditolak oleh ${olehStr} • ${now}`,
              oleh: olehStr,
              dari: 'tunggu',
              ke: 'batal',
              now,
            });
            const stmts = targetRows.map((ord) =>
              env.DB.prepare("UPDATE orders SET status = 'batal', sebab = ?, dibatalkan_oleh = ?, updated_at = ? WHERE id = ? AND kedai = ? AND status = 'tunggu'")
                .bind(sebabCheck.sebab, olehStr, now, ord.id, auth.kode)
            );
            stmts.push(logStmt);
            results = await env.DB.batch(stmts);
            break;
          } catch (bErr) {
            if (attempt === 0 && await tryAutoAddMissingColumns(env, bErr, "UPDATE orders SET status = 'batal', sebab = ?, dibatalkan_oleh = ?, updated_at = ?", 'orders')) {
              continue;
            }
            throw bErr;
          }
        }
        const rejectedIds = [];
        for (let i = 0; i < targetRows.length; i++) {
          const ch = results[i] && results[i].meta ? Number(results[i].meta.changes) : 0;
          if (ch > 0) rejectedIds.push(targetRows[i].id);
        }
        const updatedMap = rejectedIds.length ? await getD1RowsByIds(env, 'orders', rejectedIds) : new Map();
        const updatedRows = [];
        for (const oid of rejectedIds) {
          const r = updatedMap.get(oid);
          if (r) {
            updatedRows.push(r);
            broadcastToKedai(env, ctx, auth.kode, 'order_updated', r, ALL_SHOP_ROLES);
          }
        }
        broadcastLayarQueueUpdate(env, ctx, auth.kode, updatedRows.map((r) => r && r.no_antrian));
        return json({ ok: true, rejectedIds, rows: updatedRows });
      }
      if (path === '/api/order/split' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order asal wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'orders', id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const curStatus = String(existing.status || '').toLowerCase();
        if (curStatus === 'selesai' || curStatus === 'batal') {
          return json({ ok: false, code: 'ORDER_LOCKED', error: 'Order berstatus "' + curStatus + '" tidak dapat di-split.', row: existing }, 409);
        }
        const origQty = Math.floor(Number(existing.qty) || 0);
        if (origQty <= 0) {
          return json({ ok: false, error: 'Qty pesanan asal tidak valid.' }, 400);
        }

        const [pajakSettingRow, currencyRow] = await Promise.all([
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          getShopCurrency(env, auth.kode),
        ]);
        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});

        // Validasi opsional split nominal / multi-pembayaran: jumlah semua split wajib persis sama dengan total server
        if (Array.isArray(body?.splits)) {
          if (!body.splits.length) {
            return json({ ok: false, code: 'SPLIT_TOTAL_MISMATCH', error: 'Daftar splits tidak boleh kosong.' }, 400);
          }
          const origPricing = computeSnapshotOrderPricing({
            existing,
            qtyOverride: origQty,
            pajakCfg,
            currency: currencyRow,
          });
          let sumSplit = 0;
          for (const sp of body.splits) {
            const amt = typeof sp === 'object' && sp !== null ? Number(sp.total ?? sp.jumlah ?? sp.amount) : Number(sp);
            if (!Number.isFinite(amt) || amt <= 0) {
              return json({ ok: false, code: 'SPLIT_INVALID', error: 'Setiap nominal split harus lebih dari 0.' }, 400);
            }
            sumSplit += amt;
          }
          sumSplit = roundSen(sumSplit);
          if (!isExactSen(sumSplit, origPricing.totalDenganPajak)) {
            return json({
              ok: false,
              code: 'SPLIT_TOTAL_MISMATCH',
              error: 'Jumlah semua split (' + sumSplit + ') harus sama persis dengan total server (' + origPricing.totalDenganPajak + ').',
              serverTotal: origPricing.totalDenganPajak,
              clientSum: sumSplit,
              row: existing,
            }, 400);
          }
        }

        const rawQtyBayar = Number(body?.qtyBayar);
        const qtyBayar = Math.floor(rawQtyBayar);
        if (!Number.isFinite(rawQtyBayar) || rawQtyBayar !== qtyBayar || qtyBayar <= 0) {
          return json({ ok: false, error: 'qtyBayar wajib bilangan bulat lebih dari 0.' }, 400);
        }
        if (qtyBayar >= origQty) {
          return json({
            ok: false,
            code: 'SPLIT_QTY_EXCEEDED',
            error: 'qtyBayar harus kurang dari qty pesanan asal (' + origQty + ').',
            origQty,
            row: existing,
          }, 400);
        }

        const splitRid = makeRowIdSafe(body?.rowId);
        if (body?.rowId) {
          const dupSplit = await getD1RowById(env, 'orders', splitRid);
          if (dupSplit) {
            return json({ ok: true, duplicateIgnored: true, originalRow: existing, row: dupSplit });
          }
        }

        // Validasi diskon opsional untuk split (hanya bos/kasir)
        const hasDiskonPersen = body?.diskon !== undefined && body?.diskon !== null && String(body.diskon).trim() !== '';
        const hasDiskonManual = body?.diskon_manual !== undefined && body?.diskon_manual !== null && String(body.diskon_manual).trim() !== '';
        if (auth.role === 'pelayan' && (hasDiskonPersen || hasDiskonManual)) {
          return json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: 'Peran "pelayan" tidak diizinkan memberikan diskon pada pisah bayar.',
          }, 403);
        }
        let reqDiskonPersen = undefined;
        if (hasDiskonPersen) {
          const numD = Number(body.diskon);
          if (!Number.isFinite(numD) || numD < 0 || numD > 100) {
            return json({ ok: false, error: 'Diskon persen harus antara 0 sampai 100.' }, 400);
          }
          reqDiskonPersen = Math.floor(numD);
        }
        let reqDiskonManual = 0;
        if (hasDiskonManual) {
          const numDm = Number(body.diskon_manual);
          if (!Number.isFinite(numDm) || numDm < 0) {
            return json({ ok: false, error: 'Diskon manual harus berupa angka 0 atau lebih.' }, 400);
          }
          reqDiskonManual = numDm;
        }

        const sisaQty = origQty - qtyBayar;
        const itemsVal = body?.items !== undefined
          ? mergeOrderMetaPreservingPricing(existing.items, String(body.items || '').slice(0, 255))
          : String(existing.items || '').slice(0, 255);

        const origPricingAll = computeSnapshotOrderPricing({
          existing,
          qtyOverride: origQty,
          pajakCfg,
          currency: currencyRow,
        });
        const paidPricing = computeSnapshotOrderPricing({
          existing,
          qtyOverride: qtyBayar,
          diskonOverride: reqDiskonPersen,
          diskonManualOverride: hasDiskonManual ? reqDiskonManual : undefined,
          itemsOverride: itemsVal,
          pajakCfg,
          currency: currencyRow,
        });
        if (hasDiskonManual && paidPricing.diskonManualExceeds) {
          return json({
            ok: false,
            code: 'DISKON_INVALID',
            error: 'Diskon manual (' + paidPricing.diskonManualRaw + ') tidak boleh melebihi subtotal split (' + paidPricing.subtotal + ').',
            serverSubtotal: paidPricing.subtotal,
            serverTotal: paidPricing.totalDenganPajak,
          }, 400);
        }
        const sisaPricing = computeSnapshotOrderPricing({
          existing,
          qtyOverride: sisaQty,
          pajakCfg,
          currency: currencyRow,
        });

        const splitPhoneInput = String(body?.customer_phone ?? parseOrderMetaServer(itemsVal).hp ?? '').trim();
        const splitBasePaidSen = Math.round(paidPricing.totalDenganPajak * 100);
        const splitRedeemPlan = await validateLoyaltyRedeem(env, auth.kode, {
          phone: splitPhoneInput,
          poin: body?.redeem_poin,
          maxDiscountSen: splitBasePaidSen,
          refKey: makeRedeemRefKey(auth.kode, 'spl_' + splitRid),
        });
        if (!splitRedeemPlan.ok) {
          return json({
            ok: false,
            code: splitRedeemPlan.code,
            error: splitRedeemPlan.error,
            saldo: splitRedeemPlan.saldo,
          }, splitRedeemPlan.status || 400);
        }
        const splitPotonganSen = splitRedeemPlan.skipped ? 0 : splitRedeemPlan.potonganSen;
        const paidTotalAfterRedeemSen = Math.max(0, splitBasePaidSen - splitPotonganSen);
        const paidTotalAfterRedeem = roundSen(paidTotalAfterRedeemSen / 100);

        // Tolak jika nominal total/sisaTotal kiriman client tidak sama persis dengan hitungan server
        if (body?.total !== undefined && body?.total !== null && String(body.total).trim() !== '') {
          const clientPaidTotal = Number(body.total);
          if (!Number.isFinite(clientPaidTotal) || !isExactSen(clientPaidTotal, paidTotalAfterRedeem)) {
            return json({
              ok: false,
              code: 'SPLIT_TOTAL_MISMATCH',
              error: 'Total split (' + body.total + ') tidak sesuai total server (' + paidTotalAfterRedeem + '). Muat ulang pesanan dan coba lagi.',
              serverTotal: paidTotalAfterRedeem,
              serverSubtotal: paidPricing.subtotalSetelahDiskon,
              serverSisaTotal: sisaPricing.subtotal,
              serverOrderTotal: origPricingAll.totalDenganPajak,
              row: existing,
            }, 400);
          }
        }
        if (body?.sisaTotal !== undefined && body?.sisaTotal !== null && String(body.sisaTotal).trim() !== '') {
          const clientSisaTotal = Number(body.sisaTotal);
          if (!Number.isFinite(clientSisaTotal) || !isExactSen(clientSisaTotal, sisaPricing.subtotal)) {
            return json({
              ok: false,
              code: 'SPLIT_TOTAL_MISMATCH',
              error: 'Sisa total split (' + body.sisaTotal + ') tidak sesuai hitungan server (' + sisaPricing.subtotal + '). Muat ulang pesanan dan coba lagi.',
              serverTotal: paidTotalAfterRedeem,
              serverSubtotal: paidPricing.subtotalSetelahDiskon,
              serverSisaTotal: sisaPricing.subtotal,
              serverOrderTotal: origPricingAll.totalDenganPajak,
              row: existing,
            }, 400);
          }
        }

        const sisaTotalStr = String(sisaPricing.subtotal);
        const paidTotalStr = String(paidTotalAfterRedeem);
        const hargaAsliVal = roundSen(paidPricing.snapHargaAsli);
        const diskonVal = paidPricing.discPersen;
        const kasirVal = body?.kasir !== undefined ? String(body.kasir || '').slice(0, 60) : String(existing.kasir || '').slice(0, 60);
        let bayarVal = body?.bayar !== undefined ? String(body.bayar || '').slice(0, 40) : String(existing.bayar || '').slice(0, 40);
        const isSplitMixed = bayarVal.trim().toLowerCase() === 'campur' || Array.isArray(body?.payment_parts);
        let splitMixedParts = [];
        let splitPayRef = '';
        const negSplit = await getShopNegara(env, auth.kode);
        if (isSplitMixed) {
          const normParts = normalizeMixedPaymentParts(body?.payment_parts, { negaraKode: negSplit.negara });
          if (!normParts.ok) {
            return json({ ok: false, code: normParts.code, error: normParts.error }, 400);
          }
          if (normParts.totalSen !== paidTotalAfterRedeemSen) {
            return json({
              ok: false,
              code: 'PAYMENT_PARTS_MISMATCH',
              error: 'Total bayar campur (' + normParts.total + ') harus sama persis dengan total split (' + paidTotalAfterRedeem + ').',
              serverTotal: paidTotalAfterRedeem,
              clientTotal: normParts.total,
              selisihSen: normParts.totalSen - paidTotalAfterRedeemSen,
              row: existing,
            }, 400);
          }
          bayarVal = 'Campur';
          splitMixedParts = normParts.parts;
          splitPayRef = String(body?.payment_ref || ('MIX_S_' + splitRid.slice(0, 18))).slice(0, 80);
        } else if (body?.bayar !== undefined && bayarVal && !isPaymentMethodAllowedForNegara(bayarVal, negSplit.negara)) {
          const ownMt = getMetodeNonTunaiForNegara(negSplit.negara);
          return json({
            ok: false,
            code: 'METODE_BAYAR_NEGARA_MISMATCH',
            error: 'Metode bayar "' + bayarVal + '" tidak tersedia untuk negara warung ini (' + negSplit.negara + '). Gunakan ' + (ownMt || 'metode negara Anda') + '.',
          }, 400);
        }
        const now = new Date().toISOString();

        // Penjaga klaim atomik: cegah bayar ganda / balapan jumlah atau perubahan status yang membuat total bayar > jumlah asal
        const claimRes = await d1Run(
          env,
          'UPDATE orders SET qty = ?, total = ?, updated_at = ? WHERE id = ? AND kedai = ? AND qty = ? AND status = ?',
          [sisaQty, sisaTotalStr, now, id, auth.kode, origQty, String(existing.status || '')]
        );
        if (claimRes && claimRes.meta && Number(claimRes.meta.changes) === 0) {
          const freshOrig = await getD1RowById(env, 'orders', id);
          return json({
            ok: false,
            code: 'ORDER_CHANGED',
            error: 'Qty atau status pesanan sudah berubah oleh transaksi lain. Muat ulang dan periksa sisa qty.',
            row: freshOrig || existing,
          }, 409);
        }
        let splitRedeemClaim = null;
        if (!splitRedeemPlan.skipped) {
          splitRedeemClaim = await claimRedeemPoints(env, auth.kode, {
            customerId: splitRedeemPlan.customer_id,
            phoneNorm: splitRedeemPlan.phone_norm,
            poin: splitRedeemPlan.poin,
            refKey: splitRedeemPlan.ref_key,
            catatan: 'Tukar poin split ' + splitRid + ' (potongan ' + splitRedeemPlan.potongan + ')',
          });
          if (!splitRedeemClaim.ok) {
            await d1Run(
              env,
              'UPDATE orders SET qty = ?, total = ?, updated_at = ? WHERE id = ? AND kedai = ?',
              [origQty, String(existing.total || '0'), now, id, auth.kode]
            ).catch(() => {});
            return json({ ok: false, code: splitRedeemClaim.code, error: splitRedeemClaim.error }, splitRedeemClaim.status || 409);
          }
        }

        const splitKomSnap = await resolveKomisiSnapshotForOrder(env, auth.kode, {
          pelayan: String(existing.pelayan || ''),
          kasir: kasirVal,
          omzet: paidTotalAfterRedeem,
        });
        await ensureAkunTables(env).catch(() => {});
        let splitModalSnap = (existing.modal_snapshot !== null && existing.modal_snapshot !== undefined && Number.isFinite(Number(existing.modal_snapshot)))
          ? Number(existing.modal_snapshot)
          : null;
        if (splitModalSnap === null && existing.menu_id) {
          const smRow = await getD1RowById(env, 'menus', String(existing.menu_id));
          splitModalSnap = (smRow && Number.isFinite(Number(smRow.modal))) ? Number(smRow.modal) : 0;
        }
        const splitCurrency = String(existing.mata_uang || '').trim().toUpperCase() || await getShopCurrency(env, auth.kode);
        const insSplitStmt = env.DB.prepare(
          'INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, komisi_staf_id, komisi_staf, komisi_persen, komisi_nominal, lunas_at, modal_snapshot, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          splitRid,
          auth.kode,
          String(existing.meja || ''),
          String(existing.menu || ''),
          String(existing.menu_id || ''),
          qtyBayar,
          'selesai',
          String(paidPricing.hargaUnit),
          paidTotalStr,
          hargaAsliVal,
          diskonVal,
          String(existing.pelayan || ''),
          kasirVal,
          bayarVal,
          itemsVal,
          splitKomSnap.komisi_staf_id,
          splitKomSnap.komisi_staf,
          splitKomSnap.komisi_persen,
          splitKomSnap.komisi_nominal,
          now,
          splitModalSnap !== null ? splitModalSnap : 0,
          splitCurrency,
          now,
          now
        );
        const splitBatch = [insSplitStmt];
        try {
          const splitSaleMutStmts = await buildOrderSaleMutasiStmts(env, {
            kedai: auth.kode,
            orderId: splitRid,
            totalSen: paidTotalAfterRedeemSen,
            bayar: bayarVal,
            paymentParts: splitMixedParts,
            keterangan: `Split ${existing.meja || ''} ${existing.menu || ''}`.trim(),
            olehNama: kasirVal || auth.role || '',
            mataUang: splitCurrency,
            now,
          });
          splitBatch.push(...splitSaleMutStmts);
        } catch (mErr) {
          console.warn('akun_mutasi split gagal:', mErr && mErr.message);
        }
        if (splitMixedParts.length) {
          for (let pi = 0; pi < splitMixedParts.length; pi++) {
            const mp = splitMixedParts[pi];
            splitBatch.push(
              env.DB.prepare(
                'INSERT INTO payment_parts (id, kedai, order_id, metode, amount_sen, payment_ref, mata_uang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(
                makeRowIdSafe('pp_' + splitRid.slice(0, 12) + '_' + mp.metode.toLowerCase() + '_' + pi + '_' + Date.now().toString(36)),
                auth.kode,
                splitRid,
                mp.metode,
                mp.amount_sen,
                splitPayRef,
                splitCurrency,
                now
              )
            );
          }
        }
        const hasSplitDiscAudit = paidPricing.diskonPersenChanged || paidPricing.diskonManual > 0;
        if (hasSplitDiscAudit) {
          const actor = getActorFromAuth(auth, kasirVal || auth.role.toUpperCase());
          const actorOlehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role).slice(0, 16) + ')').slice(0, 60);
          const dParts = [];
          if (paidPricing.diskonPersenChanged) dParts.push('diskon ' + paidPricing.origDiscPersen + '% -> ' + paidPricing.discPersen + '%');
          if (paidPricing.diskonManual > 0) dParts.push('diskon_manual=' + paidPricing.diskonManual);
          const dDetail = ('Split ' + splitRid + ' dari ' + id + ' • ' + (existing.menu || existing.menu_id) + ' x' + qtyBayar
            + ' • ' + dParts.join(', ') + ' • total=' + paidPricing.totalDenganPajak + ' • oleh ' + actorOlehStr).slice(0, 255);
          splitBatch.push(
            env.DB.prepare(
              'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(
              makeRowIdSafe('log_sdisc_' + splitRid.slice(0, 14) + '_' + Date.now().toString(36)),
              auth.kode,
              'DISKON_MANUAL',
              dDetail,
              actorOlehStr,
              String(paidPricing.subtotal),
              String(paidPricing.subtotalSetelahDiskon),
              now,
              now
            )
          );
        }
        try {
          await env.DB.batch(splitBatch);
        } catch (err) {
          // Kembalikan qty, total pesanan asal & poin redeem bila insert split gagal
          if (splitRedeemClaim && splitRedeemClaim.ok) {
            await rollbackRedeemPoints(env, auth.kode, splitRedeemClaim);
          }
          await d1Run(
            env,
            'UPDATE orders SET qty = ?, total = ?, updated_at = ? WHERE id = ? AND kedai = ?',
            [origQty, String(existing.total || '0'), now, id, auth.kode]
          ).catch(() => {});
          if (isDuplicateConstraintError(err)) {
            const dupSplit = await getD1RowById(env, 'orders', splitRid);
            const curOrig = await getD1RowById(env, 'orders', id);
            return json({ ok: true, duplicateIgnored: true, originalRow: curOrig || existing, row: dupSplit });
          }
          throw err;
        }
        const [originalRow, createdSplitBase] = await Promise.all([
          getD1RowById(env, 'orders', id),
          getD1RowById(env, 'orders', splitRid),
        ]);
        let createdSplitRaw = createdSplitBase;
        let einvSplitRes = null;
        if (createdSplitRaw) {
          try {
            const splitTaxSen = Math.round((Number(paidPricing && paidPricing.pajakNilai) || 0) * 100);
            einvSplitRes = await applyEinvoiceOnOrderFinish(env, {
              kedai: auth.kode,
              orderId: splitRid,
              existingNoStruk: String(createdSplitRaw.no_struk || ''),
              checkoutKey: String(body?.checkout_key || body?.struk_key || splitPayRef || ''),
              totalSen: paidTotalAfterRedeemSen,
              pajakSen: splitTaxSen,
              pajakLabel: String((paidPricing && paidPricing.pajakLabel) || ''),
              pajakPersen: Number(paidPricing && paidPricing.pajakPersen) || 0,
              einvoiceMinta: body?.einvoice_minta,
              einvoicePembeli: body?.einvoice_pembeli,
              now,
            });
            if (einvSplitRes) {
              createdSplitRaw = await getD1RowById(env, 'orders', splitRid) || createdSplitRaw;
            }
          } catch (eiErr) {
            console.warn('einvoice split gagal:', eiErr && eiErr.message);
          }
        }
        const createdSplit = createdSplitRaw && splitMixedParts.length
          ? (await attachPaymentPartsToOrders(env, auth.kode, [createdSplitRaw]))[0]
          : createdSplitRaw;
        broadcastToKedai(env, ctx, auth.kode, 'order_updated', stripKomisiFromOrder(originalRow), ALL_SHOP_ROLES);
        broadcastToKedai(env, ctx, auth.kode, 'order_created', stripKomisiFromOrder(createdSplit), ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, [originalRow && originalRow.no_antrian, createdSplit && createdSplit.no_antrian]);
        if (hasSplitDiscAudit) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'DISKON_MANUAL',
            kedai: auth.kode,
            order_id: splitRid,
            dari: String(paidPricing.subtotal),
            ke: String(paidPricing.subtotalSetelahDiskon),
          }, ['bos']);
        }
        let splitLoyaltyRes = null;
        if (createdSplit) {
          const splitPhone = String(body?.customer_phone ?? parseOrderMetaServer(createdSplit.items).hp ?? '').trim();
          if (splitPhone) {
            splitLoyaltyRes = await awardLoyaltyPoints(env, auth.kode, {
              phone: splitPhone,
              orders: [{ id: splitRid, totalSen: paidTotalAfterRedeemSen }],
              source: bayarVal || 'split',
            });
          }
        }
        if (splitRedeemClaim && splitRedeemClaim.ok) {
          splitLoyaltyRes = {
            ...(splitLoyaltyRes || { earned: 0, phone_norm: splitRedeemClaim.phone_norm }),
            redeemed: splitRedeemClaim.redeemed,
            potongan_sen: splitRedeemPlan.potonganSen,
            potongan: splitRedeemPlan.potongan,
            saldo: (splitLoyaltyRes && splitLoyaltyRes.saldo !== undefined) ? splitLoyaltyRes.saldo : splitRedeemClaim.saldo,
          };
        }
        const splitResp = { ok: true, originalRow, row: createdSplit, serverRecalculated: true, pricing: paidPricing };
        if (einvSplitRes) {
          splitResp.no_struk = einvSplitRes.no_struk;
          splitResp.einvoice_wajib = einvSplitRes.einvoice_wajib;
        }
        if (splitMixedParts.length) splitResp.payment_parts = createdSplit && createdSplit.payment_parts ? createdSplit.payment_parts : splitMixedParts;
        if (splitLoyaltyRes && (splitLoyaltyRes.earned > 0 || splitLoyaltyRes.redeemed > 0 || splitLoyaltyRes.duplicate_count > 0)) {
          splitResp.loyalty = splitLoyaltyRes;
        }
        return json(splitResp);
      }
      if (path === '/api/order/update-batch' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const rawItems = Array.isArray(body?.items) ? body.items : [];
        if (!rawItems.length) {
          return json({ ok: false, code: 'ITEMS_EMPTY', error: 'Daftar pesanan wajib diisi.' }, 400);
        }
        if (rawItems.length > 100) {
          return json({ ok: false, code: 'ITEMS_LIMIT', error: 'Maksimal 100 item dalam satu transaksi.' }, 400);
        }

        const nextStatus = String(body?.status || 'selesai').trim().toLowerCase();
        if (nextStatus !== 'selesai') {
          return json({ ok: false, code: 'BATCH_STATUS_INVALID', error: 'Endpoint batch hanya mendukung status selesai.' }, 400);
        }

        const cleanBayar = String(body?.bayar || '').trim().slice(0, 40);
        if (!cleanBayar) {
          return json({ ok: false, code: 'BAYAR_WAJIB', error: 'Metode bayar wajib diisi.' }, 400);
        }
        if (cleanBayar.toLowerCase() === 'campur') {
          return json({
            ok: false,
            code: 'USE_PAY_MIXED',
            error: 'Pembayaran Campur wajib lewat /api/order/pay-mixed atau /api/order/split.',
          }, 400);
        }

        const seenIds = new Set();
        const reqItems = [];
        for (const it of rawItems) {
          const oid = String((it && it.id) || '').trim();
          if (!oid) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
          if (seenIds.has(oid)) return json({ ok: false, error: 'Terdapat order duplikat dalam satu transaksi.' }, 400);
          seenIds.add(oid);
          reqItems.push(it);
        }

        const [negBatch, orderMap, pajakSettingRow, currencyRow, stafsForKomisi] = await Promise.all([
          getShopNegara(env, auth.kode),
          getD1RowsByIds(env, 'orders', reqItems.map((x) => String(x.id).trim())),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          getShopCurrency(env, auth.kode),
          d1All(env, 'stafs', 'SELECT id, nama, peran, komisi_persen FROM stafs WHERE kedai = ?', [auth.kode]).catch(() => []),
        ]);

        if (!isPaymentMethodAllowedForNegara(cleanBayar, negBatch.negara)) {
          const ownMt = getMetodeNonTunaiForNegara(negBatch.negara);
          return json({
            ok: false,
            code: 'METODE_BAYAR_NEGARA_MISMATCH',
            error: 'Metode bayar "' + cleanBayar + '" tidak tersedia untuk negara warung ini (' + negBatch.negara + '). Gunakan ' + (ownMt || 'metode negara Anda') + '.',
          }, 400);
        }

        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});
        const prepared = [];
        let grandTotalSen = 0;

        for (const it of reqItems) {
          const oid = String(it.id).trim();
          const existing = orderMap.get(oid);
          if (!existing) {
            return json({ ok: false, error: 'Order tidak ditemukan: ' + oid }, 404);
          }
          if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
          }
          const curStatus = String(existing.status || '').toLowerCase();
          if (curStatus === 'selesai' || curStatus === 'batal') {
            return json({
              ok: false,
              code: 'ORDER_LOCKED',
              error: 'Order berstatus "' + curStatus + '" terkunci dan tidak bisa dibayar ulang.',
              row: existing,
            }, 409);
          }
          if (curStatus === 'tunggu') {
            return json({
              ok: false,
              code: 'ORDER_WAIT_VERIFY',
              error: 'Order berstatus "tunggu" harus diverifikasi dulu sebelum diselesaikan.',
              row: existing,
            }, 409);
          }

          const hasDiskonPersen = it.diskon !== undefined && it.diskon !== null && String(it.diskon).trim() !== '';
          let reqDiskonPersen = undefined;
          if (hasDiskonPersen) {
            const numD = Number(it.diskon);
            if (!Number.isFinite(numD) || numD < 0 || numD > 100) {
              return json({ ok: false, error: 'Diskon persen harus antara 0 sampai 100.' }, 400);
            }
            reqDiskonPersen = Math.floor(numD);
          }
          const hasDiskonManual = it.diskon_manual !== undefined && it.diskon_manual !== null && String(it.diskon_manual).trim() !== '';
          let reqDiskonManual = 0;
          if (hasDiskonManual) {
            const numDm = Number(it.diskon_manual);
            if (!Number.isFinite(numDm) || numDm < 0) {
              return json({ ok: false, error: 'Diskon manual harus berupa angka 0 atau lebih.' }, 400);
            }
            reqDiskonManual = numDm;
          }

          const pricing = computeSnapshotOrderPricing({
            existing,
            diskonOverride: reqDiskonPersen,
            diskonManualOverride: hasDiskonManual ? reqDiskonManual : undefined,
            pajakCfg,
            currency: currencyRow,
          });
          if (hasDiskonManual && pricing.diskonManualExceeds) {
            return json({
              ok: false,
              code: 'DISKON_INVALID',
              error: 'Diskon manual (' + pricing.diskonManualRaw + ') tidak boleh melebihi subtotal pesanan (' + pricing.subtotal + ').',
              serverSubtotal: pricing.subtotal,
              serverTotal: pricing.totalDenganPajak,
            }, 400);
          }
          const expectedClientTotal = (it.expected_total !== undefined && it.expected_total !== null && String(it.expected_total).trim() !== '')
            ? Number(it.expected_total)
            : null;
          const totalSen = Math.round(pricing.totalDenganPajak * 100);
          grandTotalSen += totalSen;
          prepared.push({ id: oid, existing, pricing, totalSen, expectedClientTotal: Number.isFinite(expectedClientTotal) ? expectedClientTotal : null });
        }

        const batchRef = String(body?.checkout_key || body?.struk_key || ('CHK_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase())).slice(0, 80);
        const phoneForRedeem = String(body?.customer_phone || parseOrderMetaServer(prepared[0] && prepared[0].existing && prepared[0].existing.items).hp || '').trim();
        const redeemPlan = await validateLoyaltyRedeem(env, auth.kode, {
          phone: phoneForRedeem,
          poin: body?.redeem_poin,
          maxDiscountSen: grandTotalSen,
          refKey: makeRedeemRefKey(auth.kode, batchRef),
        });
        if (!redeemPlan.ok) {
          return json({
            ok: false,
            code: redeemPlan.code,
            error: redeemPlan.error,
            saldo: redeemPlan.saldo,
          }, redeemPlan.status || 400);
        }

        const potonganSen = redeemPlan.skipped ? 0 : redeemPlan.potonganSen;
        const grandTotalAfterSen = Math.max(0, grandTotalSen - potonganSen);
        const redeemShares = allocateSenByWeight(prepared, potonganSen);
        for (let i = 0; i < prepared.length; i++) {
          const shareSen = redeemShares[i] || 0;
          prepared[i].redeemShareSen = shareSen;
          prepared[i].afterTotalSen = Math.max(0, prepared[i].totalSen - shareSen);
          prepared[i].afterTotal = roundSen(prepared[i].afterTotalSen / 100);
        }

        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, body?.kasir || auth.role.toUpperCase());
        const kasirVal = body?.kasir !== undefined ? String(body.kasir || '').slice(0, 60) : String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 60);
        const actorOlehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role).slice(0, 16) + ')').slice(0, 60);

        const claimStmts = [];
        for (const p of prepared) {
          const komSnap = await resolveKomisiSnapshotForOrder(env, auth.kode, {
            pelayan: String(p.existing.pelayan || ''),
            kasir: kasirVal,
            omzet: p.afterTotal,
            stafsCache: stafsForKomisi,
          });
          claimStmts.push(
            env.DB.prepare(
              "UPDATE orders SET status = 'selesai', kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ? AND status NOT IN ('selesai', 'batal', 'tunggu')"
            ).bind(
              kasirVal,
              cleanBayar,
              String(p.pricing.hargaUnit),
              roundSen(p.pricing.snapHargaAsli),
              p.pricing.discPersen,
              String(p.afterTotal),
              komSnap.komisi_staf_id,
              komSnap.komisi_staf,
              komSnap.komisi_persen,
              komSnap.komisi_nominal,
              now,
              now,
              p.id,
              auth.kode
            )
          );
        }

        const rollbackOrders = async (rowsToRollback) => {
          if (!rowsToRollback.length) return;
          const rbStmts = rowsToRollback.map((c) =>
            env.DB.prepare(
              'UPDATE orders SET status = ?, kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ?'
            ).bind(
              String(c.existing.status || 'baru'),
              String(c.existing.kasir || ''),
              String(c.existing.bayar || ''),
              String(c.existing.harga || '0'),
              roundSen(Number(c.existing.harga_asli) || 0),
              Math.round(Number(c.existing.diskon) || 0),
              String(c.existing.total || '0'),
              String(c.existing.komisi_staf_id || ''),
              String(c.existing.komisi_staf || ''),
              Number(c.existing.komisi_persen) || 0,
              Number(c.existing.komisi_nominal) || 0,
              String(c.existing.lunas_at || ''),
              String(c.existing.updated_at || now),
              c.id,
              auth.kode
            )
          );
          await env.DB.batch(rbStmts).catch(() => {});
        };

        const claimResults = await env.DB.batch(claimStmts);
        const claimed = [];
        let conflictFound = false;
        for (let i = 0; i < prepared.length; i++) {
          const ch = Number(claimResults && claimResults[i] && claimResults[i].meta && claimResults[i].meta.changes) || 0;
          if (ch > 0) claimed.push(prepared[i]);
          else conflictFound = true;
        }
        if (conflictFound || claimed.length !== prepared.length) {
          await rollbackOrders(claimed);
          return json({
            ok: false,
            code: 'ORDER_CHANGED',
            error: 'Status pesanan sudah berubah oleh transaksi lain. Muat ulang dan coba lagi.',
          }, 409);
        }

        let redeemClaim = null;
        if (!redeemPlan.skipped) {
          redeemClaim = await claimRedeemPoints(env, auth.kode, {
            customerId: redeemPlan.customer_id,
            phoneNorm: redeemPlan.phone_norm,
            poin: redeemPlan.poin,
            refKey: redeemPlan.ref_key,
            catatan: 'Tukar poin ' + batchRef + ' (potongan ' + redeemPlan.potongan + ')',
          });
          if (!redeemClaim.ok) {
            await rollbackOrders(claimed);
            return json({ ok: false, code: redeemClaim.code, error: redeemClaim.error }, redeemClaim.status || 409);
          }
        }

        const sideEffectStmts = [];
        const discAudits = [];
        for (const p of prepared) {
          const ordCurrency = String((p.existing && p.existing.mata_uang) || '').trim().toUpperCase() || currencyRow;
          if (p.afterTotalSen > 0) {
            try {
              const mutStmts = await buildOrderSaleMutasiStmts(env, {
                kedai: auth.kode,
                orderId: p.id,
                totalSen: p.afterTotalSen,
                bayar: cleanBayar,
                saluran: String(p.existing.saluran || ''),
                keterangan: `Penjualan ${p.existing.meja || ''} ${p.existing.menu || ''}`.trim(),
                olehNama: kasirVal || auth.role || '',
                mataUang: ordCurrency,
                now,
              });
              sideEffectStmts.push(...mutStmts);
            } catch (mErr) {
              console.warn('akun_mutasi batch gagal:', mErr && mErr.message);
            }
          }
          if (p.pricing.diskonPersenChanged || p.pricing.diskonManual > 0) {
            const dParts = [];
            if (p.pricing.diskonPersenChanged) dParts.push('diskon ' + p.pricing.origDiscPersen + '% -> ' + p.pricing.discPersen + '%');
            if (p.pricing.diskonManual > 0) dParts.push('diskon_manual=' + p.pricing.diskonManual);
            const dDetail = ('Batch ' + p.id + ' • ' + (p.existing.menu || p.existing.menu_id) + ' x' + p.pricing.qty
              + ' • ' + dParts.join(', ') + ' • total=' + p.pricing.totalDenganPajak + ' • oleh ' + actorOlehStr).slice(0, 255);
            discAudits.push({ order_id: p.id, dari: String(p.pricing.subtotal), ke: String(p.pricing.subtotalSetelahDiskon) });
            sideEffectStmts.push(
              env.DB.prepare(
                'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(
                makeRowIdSafe('log_bdisc_' + p.id.slice(0, 14) + '_' + Date.now().toString(36)),
                auth.kode,
                'DISKON_MANUAL',
                dDetail,
                actorOlehStr,
                String(p.pricing.subtotal),
                String(p.pricing.subtotalSetelahDiskon),
                now,
                now
              )
            );
          }
        }

        try {
          if (sideEffectStmts.length) await env.DB.batch(sideEffectStmts);
        } catch (bErr) {
          if (redeemClaim && redeemClaim.ok) {
            await rollbackRedeemPoints(env, auth.kode, redeemClaim);
          }
          await rollbackOrders(claimed);
          throw bErr;
        }

        let batchNoStruk = '';
        let batchWajib = 0;
        for (const p of prepared) {
          try {
            const pTaxSen = Math.round((Number(p.pricing && p.pricing.pajakNilai) || 0) * 100);
            const eiRes = await applyEinvoiceOnOrderFinish(env, {
              kedai: auth.kode,
              orderId: p.id,
              existingNoStruk: String(p.existing.no_struk || ''),
              checkoutKey: batchRef,
              totalSen: p.afterTotalSen,
              pajakSen: pTaxSen,
              pajakLabel: String((p.pricing && p.pricing.pajakLabel) || ''),
              pajakPersen: Number(p.pricing && p.pricing.pajakPersen) || 0,
              einvoiceMinta: body?.einvoice_minta,
              einvoicePembeli: body?.einvoice_pembeli,
              now,
            });
            if (eiRes) {
              if (!batchNoStruk) batchNoStruk = eiRes.no_struk;
              if (eiRes.einvoice_wajib === 1) batchWajib = 1;
            }
          } catch (eiErr) {
            console.warn('einvoice update-batch gagal:', eiErr && eiErr.message);
          }
        }

        const freshMap = await getD1RowsByIds(env, 'orders', prepared.map((p) => p.id));
        const freshRows = prepared.map((p) => freshMap.get(p.id)).filter(Boolean);
        broadcastOrderUpdates(env, ctx, auth.kode, freshRows.map(stripKomisiFromOrder), ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, freshRows.map((r) => r && r.no_antrian));
        const touchedMejas = Array.from(new Set(freshRows.map((r) => String(r.meja || '')).filter(Boolean)));
        await dissolveEmptyTableGroups(env, ctx, auth.kode, touchedMejas);
        for (const da of discAudits) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'DISKON_MANUAL',
            kedai: auth.kode,
            order_id: da.order_id,
            dari: da.dari,
            ke: da.ke,
          }, ['bos']);
        }

        let batchLoyaltyRes = null;
        const bodyPhone = String(body?.customer_phone || '').trim();
        const byPhone = new Map();
        for (const r of freshRows) {
          const hp = bodyPhone || String(parseOrderMetaServer(r.items).hp || '').trim();
          if (!hp) continue;
          if (!byPhone.has(hp)) byPhone.set(hp, []);
          byPhone.get(hp).push({
            id: r.id,
            totalSen: Math.max(0, Math.round((Number(r.total) || 0) * 100)),
          });
        }
        for (const [phone, orders] of byPhone.entries()) {
          const lr = await awardLoyaltyPoints(env, auth.kode, { phone, orders, source: cleanBayar });
          if (lr && (lr.earned > 0 || lr.duplicate_count > 0)) {
            batchLoyaltyRes = batchLoyaltyRes
              ? { ...lr, earned: batchLoyaltyRes.earned + lr.earned }
              : lr;
          }
        }
        if (redeemClaim && redeemClaim.ok) {
          batchLoyaltyRes = {
            ...(batchLoyaltyRes || { earned: 0, phone_norm: redeemClaim.phone_norm }),
            redeemed: redeemClaim.redeemed,
            potongan_sen: redeemPlan.potonganSen,
            potongan: redeemPlan.potongan,
            saldo: (batchLoyaltyRes && batchLoyaltyRes.saldo !== undefined) ? batchLoyaltyRes.saldo : redeemClaim.saldo,
          };
        }

        const resp = {
          ok: true,
          bayar: cleanBayar,
          checkout_key: batchRef,
          total: roundSen(grandTotalAfterSen / 100),
          total_sebelum_poin: roundSen(grandTotalSen / 100),
          rows: freshRows,
        };
        if (batchNoStruk) {
          resp.no_struk = batchNoStruk;
          resp.einvoice_wajib = batchWajib;
        }
        if (batchLoyaltyRes) resp.loyalty = batchLoyaltyRes;
        return json(resp);
      }

      if (path === '/api/order/pay-mixed' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const rawItems = Array.isArray(body?.items) ? body.items : [];
        if (!rawItems.length) {
          return json({ ok: false, code: 'ITEMS_EMPTY', error: 'Daftar pesanan wajib diisi untuk bayar campur.' }, 400);
        }
        const seenIds = new Set();
        const reqItems = [];
        for (const it of rawItems) {
          const oid = String((it && it.id) || '').trim();
          if (!oid) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
          if (seenIds.has(oid)) return json({ ok: false, error: 'Terdapat order duplikat dalam satu pembayaran.' }, 400);
          seenIds.add(oid);
          reqItems.push(it);
        }

        const negMix = await getShopNegara(env, auth.kode);
        const normParts = normalizeMixedPaymentParts(body?.payment_parts, { negaraKode: negMix.negara });
        if (!normParts.ok) {
          return json({ ok: false, code: normParts.code, error: normParts.error }, 400);
        }

        const [orderMap, pajakSettingRow, currencyRow] = await Promise.all([
          getD1RowsByIds(env, 'orders', reqItems.map((x) => String(x.id).trim())),
          d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + auth.kode]),
          getShopCurrency(env, auth.kode),
        ]);
        const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});

        const prepared = [];
        let grandTotalSen = 0;
        for (const it of reqItems) {
          const oid = String(it.id).trim();
          const existing = orderMap.get(oid);
          if (!existing) {
            return json({ ok: false, error: 'Order tidak ditemukan: ' + oid }, 404);
          }
          if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
          }
          const curStatus = String(existing.status || '').toLowerCase();
          if (curStatus === 'selesai' || curStatus === 'batal') {
            return json({
              ok: false,
              code: 'ORDER_LOCKED',
              error: 'Order berstatus "' + curStatus + '" terkunci dan tidak bisa dibayar ulang.',
              row: existing,
            }, 409);
          }

          const hasDiskonPersen = it.diskon !== undefined && it.diskon !== null && String(it.diskon).trim() !== '';
          let reqDiskonPersen = undefined;
          if (hasDiskonPersen) {
            const numD = Number(it.diskon);
            if (!Number.isFinite(numD) || numD < 0 || numD > 100) {
              return json({ ok: false, error: 'Diskon persen harus antara 0 sampai 100.' }, 400);
            }
            reqDiskonPersen = Math.floor(numD);
          }
          const hasDiskonManual = it.diskon_manual !== undefined && it.diskon_manual !== null && String(it.diskon_manual).trim() !== '';
          let reqDiskonManual = 0;
          if (hasDiskonManual) {
            const numDm = Number(it.diskon_manual);
            if (!Number.isFinite(numDm) || numDm < 0) {
              return json({ ok: false, error: 'Diskon manual harus berupa angka 0 atau lebih.' }, 400);
            }
            reqDiskonManual = numDm;
          }

          const pricing = computeSnapshotOrderPricing({
            existing,
            diskonOverride: reqDiskonPersen,
            diskonManualOverride: hasDiskonManual ? reqDiskonManual : undefined,
            pajakCfg,
            currency: currencyRow,
          });
          if (hasDiskonManual && pricing.diskonManualExceeds) {
            return json({
              ok: false,
              code: 'DISKON_INVALID',
              error: 'Diskon manual (' + pricing.diskonManualRaw + ') tidak boleh melebihi subtotal pesanan (' + pricing.subtotal + ').',
              serverSubtotal: pricing.subtotal,
              serverTotal: pricing.totalDenganPajak,
            }, 400);
          }
          const totalSen = Math.round(pricing.totalDenganPajak * 100);
          grandTotalSen += totalSen;
          prepared.push({ id: oid, existing, pricing, totalSen });
        }

        const payRef = String(body?.payment_ref || ('MIX_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase())).slice(0, 80);
        const mixedPhoneForRedeem = String(body?.customer_phone || parseOrderMetaServer(prepared[0] && prepared[0].existing && prepared[0].existing.items).hp || '').trim();
        const mixedRedeemPlan = await validateLoyaltyRedeem(env, auth.kode, {
          phone: mixedPhoneForRedeem,
          poin: body?.redeem_poin,
          maxDiscountSen: grandTotalSen,
          refKey: makeRedeemRefKey(auth.kode, payRef),
        });
        if (!mixedRedeemPlan.ok) {
          return json({
            ok: false,
            code: mixedRedeemPlan.code,
            error: mixedRedeemPlan.error,
            saldo: mixedRedeemPlan.saldo,
          }, mixedRedeemPlan.status || 400);
        }
        const mixedPotonganSen = mixedRedeemPlan.skipped ? 0 : mixedRedeemPlan.potonganSen;
        const grandTotalAfterSen = Math.max(0, grandTotalSen - mixedPotonganSen);
        if (!mixedRedeemPlan.skipped && grandTotalAfterSen <= 0) {
          return json({
            ok: false,
            code: 'LOYALTY_FULL_COVER_USE_SINGLE',
            error: 'Total tagihan menjadi 0 setelah potongan poin. Gunakan metode bayar tunggal untuk menyelesaikan transaksi.',
          }, 400);
        }
        const redeemShares = allocateSenByWeight(prepared, mixedPotonganSen);
        for (let i = 0; i < prepared.length; i++) {
          const shareSen = redeemShares[i] || 0;
          prepared[i].redeemShareSen = shareSen;
          prepared[i].afterTotalSen = Math.max(0, prepared[i].totalSen - shareSen);
          prepared[i].afterTotal = roundSen(prepared[i].afterTotalSen / 100);
        }

        const allocRes = allocatePaymentPartsToOrders(
          prepared.map((p) => ({ id: p.id, totalSen: p.afterTotalSen })),
          normParts.parts
        );
        if (!allocRes.ok) {
          const serverTotal = roundSen(grandTotalAfterSen / 100);
          return json({
            ok: false,
            code: 'PAYMENT_PARTS_MISMATCH',
            error: 'Total bayar campur (' + normParts.total + ') harus sama persis dengan total tagihan (' + serverTotal + ').',
            serverTotal,
            clientTotal: normParts.total,
            selisihSen: normParts.totalSen - grandTotalAfterSen,
          }, 400);
        }

        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, body?.kasir || auth.role.toUpperCase());
        const kasirVal = body?.kasir !== undefined ? String(body.kasir || '').slice(0, 60) : String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 60);
        const actorOlehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role).slice(0, 16) + ')').slice(0, 60);

        const stafsForKomisi = await d1All(env, 'stafs', 'SELECT id, nama, peran, komisi_persen FROM stafs WHERE kedai = ?', [auth.kode]).catch(() => []);
        // Atomic claim per order before redeeming points or writing payment_parts
        const claimed = [];
        for (const p of prepared) {
          const komSnap = await resolveKomisiSnapshotForOrder(env, auth.kode, {
            pelayan: String(p.existing.pelayan || ''),
            kasir: kasirVal,
            omzet: p.afterTotal,
            stafsCache: stafsForKomisi,
          });
          const claimRes = await d1Run(
            env,
            "UPDATE orders SET status = 'selesai', kasir = ?, bayar = 'Campur', harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ? AND status NOT IN ('selesai', 'batal')",
            [
              kasirVal,
              String(p.pricing.hargaUnit),
              roundSen(p.pricing.snapHargaAsli),
              p.pricing.discPersen,
              String(p.afterTotal),
              komSnap.komisi_staf_id,
              komSnap.komisi_staf,
              komSnap.komisi_persen,
              komSnap.komisi_nominal,
              now,
              now,
              p.id,
              auth.kode,
            ]
          );
          if (!claimRes || !claimRes.meta || Number(claimRes.meta.changes) === 0) {
            for (const c of claimed) {
              await d1Run(
                env,
                'UPDATE orders SET status = ?, kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ?',
                [
                  String(c.existing.status || 'baru'),
                  String(c.existing.kasir || ''),
                  String(c.existing.bayar || ''),
                  String(c.existing.harga || '0'),
                  roundSen(Number(c.existing.harga_asli) || 0),
                  Math.round(Number(c.existing.diskon) || 0),
                  String(c.existing.total || '0'),
                  String(c.existing.komisi_staf_id || ''),
                  String(c.existing.komisi_staf || ''),
                  Number(c.existing.komisi_persen) || 0,
                  Number(c.existing.komisi_nominal) || 0,
                  String(c.existing.lunas_at || ''),
                  String(c.existing.updated_at || now),
                  c.id,
                  auth.kode,
                ]
              ).catch(() => {});
            }
            return json({
              ok: false,
              code: 'ORDER_CHANGED',
              error: 'Status pesanan sudah berubah oleh transaksi lain. Muat ulang dan coba lagi.',
            }, 409);
          }
          claimed.push(p);
        }

        let mixedRedeemClaim = null;
        if (!mixedRedeemPlan.skipped) {
          mixedRedeemClaim = await claimRedeemPoints(env, auth.kode, {
            customerId: mixedRedeemPlan.customer_id,
            phoneNorm: mixedRedeemPlan.phone_norm,
            poin: mixedRedeemPlan.poin,
            refKey: mixedRedeemPlan.ref_key,
            catatan: 'Tukar poin campur ' + payRef + ' (potongan ' + mixedRedeemPlan.potongan + ')',
          });
          if (!mixedRedeemClaim.ok) {
            for (const c of claimed) {
              await d1Run(
                env,
                'UPDATE orders SET status = ?, kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ?',
                [
                  String(c.existing.status || 'baru'),
                  String(c.existing.kasir || ''),
                  String(c.existing.bayar || ''),
                  String(c.existing.harga || '0'),
                  roundSen(Number(c.existing.harga_asli) || 0),
                  Math.round(Number(c.existing.diskon) || 0),
                  String(c.existing.total || '0'),
                  String(c.existing.komisi_staf_id || ''),
                  String(c.existing.komisi_staf || ''),
                  Number(c.existing.komisi_persen) || 0,
                  Number(c.existing.komisi_nominal) || 0,
                  String(c.existing.lunas_at || ''),
                  String(c.existing.updated_at || now),
                  c.id,
                  auth.kode,
                ]
              ).catch(() => {});
            }
            return json({ ok: false, code: mixedRedeemClaim.code, error: mixedRedeemClaim.error }, mixedRedeemClaim.status || 409);
          }
        }

        const fallbackShopCurrency = await getShopCurrency(env, auth.kode);
        const batchStmts = [];
        for (const al of allocRes.allocations) {
          const pInfo = prepared.find((x) => x.id === al.order_id);
          const exRow = pInfo ? pInfo.existing : null;
          const ordCurrency = String((exRow && exRow.mata_uang) || '').trim().toUpperCase() || fallbackShopCurrency;
          for (let pi = 0; pi < al.parts.length; pi++) {
            const mp = al.parts[pi];
            batchStmts.push(
              env.DB.prepare(
                'INSERT INTO payment_parts (id, kedai, order_id, metode, amount_sen, payment_ref, mata_uang, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(
                makeRowIdSafe('pp_' + al.order_id.slice(0, 12) + '_' + mp.metode.toLowerCase() + '_' + pi + '_' + Date.now().toString(36)),
                auth.kode,
                al.order_id,
                mp.metode,
                mp.amount_sen,
                payRef,
                ordCurrency,
                now
              )
            );
          }
          try {
            const mixMutStmts = await buildOrderSaleMutasiStmts(env, {
              kedai: auth.kode,
              orderId: al.order_id,
              totalSen: al.total_sen || 0,
              bayar: 'Campur',
              paymentParts: al.parts,
              keterangan: `Penjualan ${exRow ? (exRow.meja || '') + ' ' + (exRow.menu || '') : al.order_id}`.trim(),
              olehNama: kasirVal || auth.role || '',
              mataUang: ordCurrency,
              now,
            });
            batchStmts.push(...mixMutStmts);
          } catch (mErr) {
            console.warn('akun_mutasi campur gagal:', mErr && mErr.message);
          }
        }
        const discAudits = [];
        for (const p of prepared) {
          if (p.pricing.diskonPersenChanged || p.pricing.diskonManual > 0) {
            const dParts = [];
            if (p.pricing.diskonPersenChanged) dParts.push('diskon ' + p.pricing.origDiscPersen + '% -> ' + p.pricing.discPersen + '%');
            if (p.pricing.diskonManual > 0) dParts.push('diskon_manual=' + p.pricing.diskonManual);
            const dDetail = ('Campur ' + p.id + ' • ' + (p.existing.menu || p.existing.menu_id) + ' x' + p.pricing.qty
              + ' • ' + dParts.join(', ') + ' • total=' + p.pricing.totalDenganPajak + ' • oleh ' + actorOlehStr).slice(0, 255);
            discAudits.push({ order_id: p.id, dari: String(p.pricing.subtotal), ke: String(p.pricing.subtotalSetelahDiskon) });
            batchStmts.push(
              env.DB.prepare(
                'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).bind(
                makeRowIdSafe('log_mdisc_' + p.id.slice(0, 14) + '_' + Date.now().toString(36)),
                auth.kode,
                'DISKON_MANUAL',
                dDetail,
                actorOlehStr,
                String(p.pricing.subtotal),
                String(p.pricing.subtotalSetelahDiskon),
                now,
                now
              )
            );
          }
        }
        try {
          if (batchStmts.length) await env.DB.batch(batchStmts);
        } catch (bErr) {
          if (mixedRedeemClaim && mixedRedeemClaim.ok) {
            await rollbackRedeemPoints(env, auth.kode, mixedRedeemClaim);
          }
          for (const c of claimed) {
            await d1Run(
              env,
              'UPDATE orders SET status = ?, kasir = ?, bayar = ?, harga = ?, harga_asli = ?, diskon = ?, total = ?, komisi_staf_id = ?, komisi_staf = ?, komisi_persen = ?, komisi_nominal = ?, lunas_at = ?, updated_at = ? WHERE id = ? AND kedai = ?',
              [
                String(c.existing.status || 'baru'),
                String(c.existing.kasir || ''),
                String(c.existing.bayar || ''),
                String(c.existing.harga || '0'),
                roundSen(Number(c.existing.harga_asli) || 0),
                Math.round(Number(c.existing.diskon) || 0),
                String(c.existing.total || '0'),
                String(c.existing.komisi_staf_id || ''),
                String(c.existing.komisi_staf || ''),
                Number(c.existing.komisi_persen) || 0,
                Number(c.existing.komisi_nominal) || 0,
                String(c.existing.lunas_at || ''),
                String(c.existing.updated_at || now),
                c.id,
                auth.kode,
              ]
            ).catch(() => {});
          }
          throw bErr;
        }

        let mixedNoStruk = '';
        let mixedWajib = 0;
        const mixedCheckoutKey = String(body?.checkout_key || body?.struk_key || payRef || '').trim();
        for (const p of prepared) {
          try {
            const pTaxSen = Math.round((Number(p.pricing && p.pricing.pajakNilai) || 0) * 100);
            const eiRes = await applyEinvoiceOnOrderFinish(env, {
              kedai: auth.kode,
              orderId: p.id,
              existingNoStruk: String(p.existing.no_struk || ''),
              checkoutKey: mixedCheckoutKey,
              totalSen: p.afterTotalSen,
              pajakSen: pTaxSen,
              pajakLabel: String((p.pricing && p.pricing.pajakLabel) || ''),
              pajakPersen: Number(p.pricing && p.pricing.pajakPersen) || 0,
              einvoiceMinta: body?.einvoice_minta,
              einvoicePembeli: body?.einvoice_pembeli,
              now,
            });
            if (eiRes) {
              if (!mixedNoStruk) mixedNoStruk = eiRes.no_struk;
              if (eiRes.einvoice_wajib === 1) mixedWajib = 1;
            }
          } catch (eiErr) {
            console.warn('einvoice pay-mixed gagal:', eiErr && eiErr.message);
          }
        }
        const freshMap = await getD1RowsByIds(env, 'orders', prepared.map((p) => p.id));
        const freshRows = prepared.map((p) => freshMap.get(p.id)).filter(Boolean);
        const enrichedRows = await attachPaymentPartsToOrders(env, auth.kode, freshRows);
        broadcastOrderUpdates(env, ctx, auth.kode, enrichedRows.map(stripKomisiFromOrder), ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, enrichedRows.map((r) => r && r.no_antrian));
        const touchedMejas = Array.from(new Set(enrichedRows.map((r) => String(r.meja || '')).filter(Boolean)));
        await dissolveEmptyTableGroups(env, ctx, auth.kode, touchedMejas);
        for (const da of discAudits) {
          broadcastToKedai(env, ctx, auth.kode, 'log_created', {
            aksi: 'DISKON_MANUAL',
            kedai: auth.kode,
            order_id: da.order_id,
            dari: da.dari,
            ke: da.ke,
          }, ['bos']);
        }
        let mixedLoyaltyRes = null;
        const bodyPhone = String(body?.customer_phone || '').trim();
        const byPhone = new Map();
        for (const r of enrichedRows) {
          const hp = bodyPhone || String(parseOrderMetaServer(r.items).hp || '').trim();
          if (!hp) continue;
          if (!byPhone.has(hp)) byPhone.set(hp, []);
          byPhone.get(hp).push({
            id: r.id,
            totalSen: Math.max(0, Math.round((Number(r.total) || 0) * 100)),
          });
        }
        for (const [phone, orders] of byPhone.entries()) {
          const lr = await awardLoyaltyPoints(env, auth.kode, { phone, orders, source: 'Campur' });
          if (lr && (lr.earned > 0 || lr.duplicate_count > 0)) {
            mixedLoyaltyRes = mixedLoyaltyRes
              ? { ...lr, earned: mixedLoyaltyRes.earned + lr.earned }
              : lr;
          }
        }
        if (mixedRedeemClaim && mixedRedeemClaim.ok) {
          mixedLoyaltyRes = {
            ...(mixedLoyaltyRes || { earned: 0, phone_norm: mixedRedeemClaim.phone_norm }),
            redeemed: mixedRedeemClaim.redeemed,
            potongan_sen: mixedRedeemPlan.potonganSen,
            potongan: mixedRedeemPlan.potongan,
            saldo: (mixedLoyaltyRes && mixedLoyaltyRes.saldo !== undefined) ? mixedLoyaltyRes.saldo : mixedRedeemClaim.saldo,
          };
        }
        const mixedResp = {
          ok: true,
          payment_ref: payRef,
          total: roundSen(grandTotalAfterSen / 100),
          total_sebelum_poin: roundSen(grandTotalSen / 100),
          payment_parts: normParts.parts,
          rows: enrichedRows,
        };
        if (mixedNoStruk) {
          mixedResp.no_struk = mixedNoStruk;
          mixedResp.einvoice_wajib = mixedWajib;
        }
        if (mixedLoyaltyRes) mixedResp.loyalty = mixedLoyaltyRes;
        return json(mixedResp);
      }
      if (path === '/api/table-group/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await listActiveTableGroups(env, auth.kode);
        return json({ ok: true, rows });
      }
      if (path === '/api/table-group/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const rawList = Array.isArray(body?.meja_list) ? body.meja_list : [];
        const mejaList = Array.from(new Set(rawList.map((m) => String(m || '').trim()).filter(Boolean)));
        if (mejaList.length < 2) {
          return json({ ok: false, code: 'TABLE_GROUP_MIN_2', error: 'Pilih minimal 2 meja untuk digabung.' }, 400);
        }

        const activeGroups = await listActiveTableGroups(env, auth.kode);
        for (const m of mejaList) {
          const conflict = activeGroups.find((g) => g.meja_list.includes(m));
          if (conflict) {
            return json({
              ok: false,
              code: 'TABLE_ALREADY_GROUPED',
              error: 'Meja "' + m + '" sudah ada di gabungan "' + conflict.nama_grup + '". Pisahkan dulu sebelum digabung ulang.',
              group: conflict,
            }, 409);
          }
        }

        const placeholders = mejaList.map(() => '?').join(', ');
        const activeOrderRows = await d1All(
          env,
          'orders',
          `SELECT DISTINCT meja FROM orders WHERE kedai = ? AND meja IN (${placeholders}) AND status NOT IN ('selesai', 'batal', 'tunggu')`,
          [auth.kode, ...mejaList]
        );
        const mesasWithActive = new Set(activeOrderRows.map((r) => String(r.meja || '').trim()));
        const emptyMejas = mejaList.filter((m) => !mesasWithActive.has(m));
        if (emptyMejas.length) {
          return json({
            ok: false,
            code: 'TABLE_NO_ACTIVE_ORDER',
            error: 'Meja tanpa order aktif tidak bisa digabung: ' + emptyMejas.join(', ') + '.',
            emptyMejas,
          }, 400);
        }

        const now = new Date().toISOString();
        const actor = getActorFromAuth(auth, auth.role ? auth.role.toUpperCase() : 'KASIR');
        const olehStr = (String(actor.oleh_nama || auth.role.toUpperCase()).slice(0, 40) + ' (' + String(actor.oleh_role || auth.role).slice(0, 16) + ')').slice(0, 60);
        const mejaUtama = mejaList[0];
        const rawNama = String(body?.nama_grup || '').trim();
        const namaGrup = (rawNama || mejaList.join(' + ')).slice(0, 80);
        const grpId = makeRowIdSafe('tg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7));

        await d1Run(
          env,
          'INSERT INTO table_groups (id, kedai, nama_grup, meja_utama, meja_list_json, aktif, dibuat_oleh, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)',
          [grpId, auth.kode, namaGrup, mejaUtama, JSON.stringify(mejaList), olehStr, now, now]
        );
        const createdRaw = await getD1RowById(env, 'table_groups', grpId);
        const created = parseTableGroupRow(createdRaw);
        broadcastToKedai(env, ctx, auth.kode, 'table_group_created', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }
      if (path === '/api/table-group/dissolve' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

        const grpId = String(body?.id || '').trim();
        if (!grpId) return json({ ok: false, error: 'id gabungan meja wajib diisi.' }, 400);
        const existingRaw = await getD1RowById(env, 'table_groups', grpId);
        if (!existingRaw) return json({ ok: false, error: 'Gabungan meja tidak ditemukan.' }, 404);
        if (String(existingRaw.kedai || '').trim().toUpperCase() !== auth.kode) {
          return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        }
        const now = new Date().toISOString();
        await d1Run(
          env,
          'UPDATE table_groups SET aktif = 0, updated_at = ? WHERE id = ? AND kedai = ?',
          [now, grpId, auth.kode]
        );
        const updatedRaw = await getD1RowById(env, 'table_groups', grpId);
        const updated = parseTableGroupRow(updatedRaw);
        broadcastToKedai(env, ctx, auth.kode, 'table_group_updated', updated, ALL_SHOP_ROLES);
        return json({ ok: true, row: updated });
      }
      if (path === '/api/order/delete' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const id = String(body?.id || '').trim();
        if (!id) return json({ ok: false, error: 'id order wajib diisi.' }, 400);
        const existing = await getD1RowById(env, 'orders', id);
        if (!existing) return json({ ok: false, error: 'Order tidak ditemukan.' }, 404);
        if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
        const curStatus = String(existing.status || '').trim().toLowerCase();
        if (curStatus === 'batal' || curStatus === 'tunggu') {
          // Pesanan 'tunggu' belum memotong stok, jadi hapus tidak meretur stok.
          await d1Run(env, 'DELETE FROM orders WHERE id = ?', [id]);
          broadcastToKedai(env, ctx, auth.kode, 'order_deleted', { id }, ALL_SHOP_ROLES);
          return json({ ok: true });
        }
        if (curStatus !== 'baru') {
          return json({ ok: false, error: 'Pesanan berstatus "' + (curStatus || 'tidak dikenal') + '" tidak boleh dihapus.' }, 409);
        }
        const now = new Date().toISOString();
        const delStmt = env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(id);
        const sebab = String(body?.sebab || ('Hapus order dari status ' + curStatus)).trim();
        const ret = await buildReturOrderStokStmts(env, auth, existing, id, delStmt, now, sebab);
        let updatedMenusFromRetur = [];
        let preloadedFromRetur = null;
        if (ret.didRetur) {
          await env.DB.batch(ret.stmts);
          updatedMenusFromRetur = ret.updatedMenus || [];
          preloadedFromRetur = ret.preloaded || null;
        } else {
          await d1Run(env, 'DELETE FROM orders WHERE id = ?', [id]);
        }
        broadcastToKedai(env, ctx, auth.kode, 'order_deleted', { id }, ALL_SHOP_ROLES);
        broadcastLayarQueueUpdate(env, ctx, auth.kode, existing && existing.no_antrian);
        if (updatedMenusFromRetur.length) {
          await broadcastMenuUpdates(env, ctx, auth.kode, updatedMenusFromRetur, { preloaded: preloadedFromRetur });
        }
        return json({ ok: true });
      }

      // LOG PROXY (/api/log/*)
      if (path === '/api/log/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const rows = await d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? ORDER BY created_at DESC LIMIT 100', [auth.kode]);
        return json({ ok: true, rows });
      }
      if (path === '/api/log/create' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const aksi = String(raw?.aksi || 'INFO').slice(0, 60);
        const detail = String(raw?.detail || '').slice(0, 250);
        const oleh = String(raw?.oleh || auth.role.toUpperCase()).slice(0, 60);
        const dari = String(raw?.dari || '').slice(0, 60);
        const ke = String(raw?.ke || '').slice(0, 60);
        const rid = makeRowIdSafe(body?.rowId);
        const now = new Date().toISOString();
        try {
          await d1Run(
            env,
            'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [rid, auth.kode, aksi, detail, oleh, dari, ke, now, now]
          );
        } catch (err) {
          if (isDuplicateConstraintError(err)) return json({ ok: true, duplicateIgnored: true, row: { $id: rid, id: rid, $createdAt: now, $updatedAt: now, kedai: auth.kode, aksi, detail, oleh, dari, ke } });
          throw err;
        }
        const created = await getD1RowById(env, 'logs', rid);
        broadcastToKedai(env, ctx, auth.kode, 'log_created', created, ['bos', 'kasir']);
        return json({ ok: true, row: created });
      }

      // SETTINGS PROXY (key = keyPrefix + '_' + kode, value = JSON.stringify(data))
      if (path === '/api/setting/get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const keyPrefix = String(body?.keyPrefix || body?.prefix || body?.key || '').trim();
        if (!keyPrefix) return json({ ok: false, error: 'keyPrefix wajib diisi.' }, 400);
        if (auth.isKatalog && !PUBLIC_KATALOG_SETTINGS.has(keyPrefix)) {
          return json({ ok: false, error: 'Akses setting privat ditolak untuk katalog.' }, 403);
        }
        const key = keyPrefix + '_' + auth.kode;
        if (keyPrefix === 'katalog_extra') {
          const bucket = getMemCacheBucket(env);
          const now = Date.now();
          const memKey = 'extra:' + auth.kode;
          if (bucket && bucket.katalog.has(memKey)) {
            const cached = bucket.katalog.get(memKey);
            if (cached && cached.expiresAt > now) {
              return json({ ok: true, key, data: cached.value, cacheHit: true });
            }
            bucket.katalog.delete(memKey);
          }
          const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
          let parsed = null;
          if (row && row.value !== undefined && row.value !== null && row.value !== '') {
            try { parsed = JSON.parse(String(row.value)); } catch (_) { parsed = row.value; }
          }
          if (bucket) bucket.katalog.set(memKey, { value: parsed, expiresAt: now + MEM_TTL_KATALOG_MS });
          return json({ ok: true, key, data: parsed });
        }
        if (keyPrefix === 'mode_restoran') {
          const [mrRow, kRow, qRow] = await Promise.all([
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['mode_restoran_' + auth.kode]),
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['kiosk_config_' + auth.kode]),
            d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['menu_qr_config_' + auth.kode]),
          ]);
          const resolved = resolveModeRestoran({ modeRestoranRow: mrRow, kioskCfgRow: kRow, menuQrCfgRow: qRow });
          return json({ ok: true, key, data: resolved });
        }
        if (keyPrefix === 'tampilkan_pelayan') {
          const tpRow = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['tampilkan_pelayan_' + auth.kode]);
          const resolvedTp = resolveTampilkanPelayan(tpRow);
          return json({
            ok: true,
            key,
            tampilkan_pelayan: resolvedTp.tampilkan_pelayan,
            value: resolvedTp.value,
            data: resolvedTp,
          });
        }
        if (keyPrefix === 'panggil_pelayan') {
          if (auth.isKatalog) {
            return json({ ok: false, error: 'Akses panggilan pelayan ditolak untuk katalog.' }, 403);
          }
          const ppRow = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['panggil_pelayan_' + auth.kode]);
          const ppObj = ppRow && ppRow.value ? parseJsonSafe(String(ppRow.value), null) : null;
          const calls = (ppObj && Array.isArray(ppObj.calls)) ? ppObj.calls : [];
          return json({ ok: true, key, data: { calls } });
        }
        const row = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
        let parsed = null;
        if (row && row.value !== undefined && row.value !== null && row.value !== '') {
          try { parsed = JSON.parse(String(row.value)); } catch (_) { parsed = row.value; }
        }
        return json({ ok: true, key, data: parsed });
      }
      if (path === '/api/panggil-pelayan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        if (!cleanKode) return json({ ok: false, error: 'kode_warung wajib diisi.' }, 400);
        const lis = await findLicenseByKode(env, cleanKode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan.' }, 404);
        const tz = await getShopTimezone(env, cleanKode);
        if (!canSetupLicenseServer(lis, tz)) {
          return json({ ok: false, error: 'Lisensi warung tidak aktif.' }, 403);
        }
        const meja = String(body?.meja || '').trim().slice(0, 40);
        const catatan = String(body?.catatan || '').trim().slice(0, 120);
        if (!meja) return json({ ok: false, error: 'Nomor meja wajib diisi.' }, 400);
        const key = 'panggil_pelayan_' + cleanKode;
        const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
        const curObj = existing && existing.value ? parseJsonSafe(String(existing.value), null) : null;
        const curCalls = (curObj && Array.isArray(curObj.calls)) ? curObj.calls : [];
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const dup = curCalls.find((c) => c && c.status === 'menunggu' && String(c.meja || '').toLowerCase() === meja.toLowerCase() && (nowMs - (Date.parse(c.waktu || '') || 0)) < 30000);
        if (dup) {
          return json({ ok: true, call: dup, duplicateIgnored: true });
        }
        const newCall = { id: makeRowIdSafe(), meja, catatan, waktu: nowIso, status: 'menunggu' };
        const nextCalls = [newCall, ...curCalls].slice(0, 30);
        const val = JSON.stringify({ calls: nextCalls, updated_at: nowIso });
        if (existing) {
          await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [val, nowIso, existing.id]);
        } else {
          await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [makeRowIdSafe(), key, val, nowIso, nowIso]);
        }
        broadcastToKedai(env, ctx, cleanKode, 'setting_changed', { keyPrefix: 'panggil_pelayan', call: newCall }, ['bos', 'pelayan', 'kasir']);
        return json({ ok: true, call: newCall, calls: nextCalls });
      }
      if (path === '/api/setting/set' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const keyPrefix = String(body?.keyPrefix || body?.prefix || body?.key || '').trim();
        const allowedSetRoles = keyPrefix === 'panggil_pelayan' ? ['bos', 'pelayan'] : ['bos', 'kasir'];
        const auth = await verifyShopSession(request, env, cleanKode, allowedSetRoles);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        if (!keyPrefix) return json({ ok: false, error: 'keyPrefix wajib diisi.' }, 400);
        if (auth.role !== 'bos' && !keyPrefix.startsWith('shift_') && keyPrefix !== 'panggil_pelayan') {
          return json({ ok: false, error: 'Hanya BOS yang boleh mengubah pengaturan "' + keyPrefix + '".' }, 403);
        }
        const key = keyPrefix + '_' + auth.kode;
        let payloadToStore = body?.data === undefined ? null : body.data;
        if (keyPrefix === 'negara') {
          return json({
            ok: false,
            code: 'NEGARA_LOCKED',
            error: 'Negara warung terkunci sejak warung dibuat dan tidak dapat diubah.',
          }, 409);
        }
        if (keyPrefix === 'mata_uang') {
          return json({
            ok: false,
            code: 'MATA_UANG_LOCKED',
            error: 'Mata uang warung terkunci mengikuti negara warung dan tidak dapat diubah.',
          }, 409);
        }
        if (keyPrefix === 'tz') {
          const negaraInfo = await getShopNegara(env, auth.kode);
          const tzVal = payloadToStore && typeof payloadToStore === 'object' ? payloadToStore.tz : payloadToStore;
          if (!isTimezoneAllowedForNegara(tzVal, negaraInfo.negara)) {
            const preset = getNegaraPreset(negaraInfo.negara);
            return json({
              ok: false,
              code: 'TIMEZONE_NEGARA_MISMATCH',
              error: 'Zona waktu "' + String(tzVal || '') + '" tidak sesuai dengan negara ' + preset.nama + '. Pilihan: ' + preset.timezones.join(', ') + '.',
            }, 400);
          }
          payloadToStore = { tz: String(tzVal).trim() };
        }
        if (keyPrefix === 'pajak') {
          const negaraInfo = await getShopNegara(env, auth.kode);
          const modeVal = payloadToStore && typeof payloadToStore === 'object' ? payloadToStore.mode : '';
          if (modeVal && !isPajakModeAllowedForNegara(modeVal, negaraInfo.negara)) {
            const preset = getNegaraPreset(negaraInfo.negara);
            return json({
              ok: false,
              code: 'PAJAK_MODE_NEGARA_MISMATCH',
              error: 'Mode pajak "' + String(modeVal) + '" tidak tersedia untuk negara ' + preset.nama + '.',
            }, 400);
          }
        }
        if (keyPrefix === 'mode_restoran') {
          const rawMr = (payloadToStore && typeof payloadToStore === 'object')
            ? (payloadToStore.mode_restoran || payloadToStore.mode || '')
            : String(payloadToStore || '');
          const nextMr = normalizeModeRestoran(rawMr);
          if (!nextMr) {
            return json({
              ok: false,
              code: 'MODE_RESTORAN_INVALID',
              error: 'Pilihan mode restoran tidak valid. Gunakan layan_diri, tidak_layan_diri, atau campuran.',
            }, 400);
          }
          const nowMr = new Date().toISOString();
          const [mrExisting, kExisting, qExisting] = await Promise.all([
            d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['mode_restoran_' + auth.kode]),
            d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['kiosk_config_' + auth.kode]),
            d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['menu_qr_config_' + auth.kode]),
          ]);
          let nextKioskMode = 'pelayan';
          let nextMenuQrMode = 'pelayan';
          if (nextMr === 'layan_diri') {
            nextKioskMode = 'self_service';
            nextMenuQrMode = 'self_service';
          } else if (nextMr === 'tidak_layan_diri') {
            nextKioskMode = 'pelayan';
            nextMenuQrMode = 'pelayan';
          } else {
            const curResolved = resolveModeRestoran({ modeRestoranRow: null, kioskCfgRow: kExisting, menuQrCfgRow: qExisting });
            const reqK = (payloadToStore && typeof payloadToStore === 'object' && payloadToStore.kiosk_mode)
              ? String(payloadToStore.kiosk_mode).trim().toLowerCase()
              : '';
            const reqQ = (payloadToStore && typeof payloadToStore === 'object' && payloadToStore.menu_qr_mode)
              ? String(payloadToStore.menu_qr_mode).trim().toLowerCase()
              : '';
            nextKioskMode = (reqK === 'self_service' || reqK === 'pelayan') ? reqK : curResolved.kiosk_mode;
            nextMenuQrMode = (reqQ === 'self_service' || reqQ === 'pelayan') ? reqQ : curResolved.menu_qr_mode;
          }
          const mrValue = JSON.stringify({ mode_restoran: nextMr, updated_at: nowMr });
          const kValue = JSON.stringify({ kiosk_mode: nextKioskMode });
          const qValue = JSON.stringify({ menu_qr_mode: nextMenuQrMode });
          const mrRowId = mrExisting ? mrExisting.id : makeRowIdSafe();
          const stmtsMr = [
            mrExisting
              ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(mrValue, nowMr, mrExisting.id)
              : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(mrRowId, 'mode_restoran_' + auth.kode, mrValue, nowMr, nowMr),
            kExisting
              ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(kValue, nowMr, kExisting.id)
              : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(makeRowIdSafe(), 'kiosk_config_' + auth.kode, kValue, nowMr, nowMr),
            qExisting
              ? env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').bind(qValue, nowMr, qExisting.id)
              : env.DB.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(makeRowIdSafe(), 'menu_qr_config_' + auth.kode, qValue, nowMr, nowMr),
          ];
          await env.DB.batch(stmtsMr);
          const updatedMr = await getD1RowById(env, 'settings', mrRowId);
          broadcastToKedai(env, ctx, auth.kode, 'setting_changed', {
            keyPrefix: 'mode_restoran',
            mode_restoran: nextMr,
            kiosk_mode: nextKioskMode,
            menu_qr_mode: nextMenuQrMode,
          }, ALL_SHOP_ROLES);
          broadcastToKedai(env, ctx, auth.kode, 'kiosk_config_changed', {
            keyPrefix: 'kiosk_config',
            kiosk_mode: nextKioskMode,
          }, [KIOSK_ROLE]);
          return json({
            ok: true,
            key,
            row: updatedMr,
            mode_restoran: nextMr,
            kiosk_mode: nextKioskMode,
            menu_qr_mode: nextMenuQrMode,
            data: {
              mode_restoran: nextMr,
              kiosk_mode: nextKioskMode,
              menu_qr_mode: nextMenuQrMode,
            },
          });
        }
        if (keyPrefix === 'kiosk_config') {
          const rawMode = (payloadToStore && typeof payloadToStore === 'object')
            ? String(payloadToStore.kiosk_mode || '').trim().toLowerCase()
            : String(payloadToStore || '').trim().toLowerCase();
          const kioskMode = rawMode === 'self_service' ? 'self_service' : 'pelayan';
          const mrCheck = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['mode_restoran_' + auth.kode]);
          const mrObjCheck = parseJsonSafe(mrCheck && mrCheck.value, null);
          const explicitMrCheck = mrObjCheck ? normalizeModeRestoran(mrObjCheck.mode_restoran || mrObjCheck.mode) : '';
          if (explicitMrCheck === 'layan_diri' && kioskMode !== 'self_service') {
            return json({
              ok: false,
              code: 'MODE_RESTORAN_HARUS_CAMPURAN',
              error: 'Mode restoran sedang Layan Diri. Ubah ke Campuran terlebih dahulu untuk mengatur Kios secara terpisah.',
            }, 409);
          }
          if (explicitMrCheck === 'tidak_layan_diri' && kioskMode !== 'pelayan') {
            return json({
              ok: false,
              code: 'MODE_RESTORAN_HARUS_CAMPURAN',
              error: 'Mode restoran sedang Tidak Layan Diri. Ubah ke Campuran terlebih dahulu untuk mengatur Kios secara terpisah.',
            }, 409);
          }
          payloadToStore = { kiosk_mode: kioskMode };
        }
        if (keyPrefix === 'menu_qr_config') {
          const rawQrMode = (payloadToStore && typeof payloadToStore === 'object')
            ? String(payloadToStore.menu_qr_mode || '').trim().toLowerCase()
            : String(payloadToStore || '').trim().toLowerCase();
          const menuQrMode = rawQrMode === 'self_service' ? 'self_service' : 'pelayan';
          const mrCheckQ = await d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['mode_restoran_' + auth.kode]);
          const mrObjCheckQ = parseJsonSafe(mrCheckQ && mrCheckQ.value, null);
          const explicitMrCheckQ = mrObjCheckQ ? normalizeModeRestoran(mrObjCheckQ.mode_restoran || mrObjCheckQ.mode) : '';
          if (explicitMrCheckQ === 'layan_diri' && menuQrMode !== 'self_service') {
            return json({
              ok: false,
              code: 'MODE_RESTORAN_HARUS_CAMPURAN',
              error: 'Mode restoran sedang Layan Diri. Ubah ke Campuran terlebih dahulu untuk mengatur Menu Kode QR secara terpisah.',
            }, 409);
          }
          if (explicitMrCheckQ === 'tidak_layan_diri' && menuQrMode !== 'pelayan') {
            return json({
              ok: false,
              code: 'MODE_RESTORAN_HARUS_CAMPURAN',
              error: 'Mode restoran sedang Tidak Layan Diri. Ubah ke Campuran terlebih dahulu untuk mengatur Menu Kode QR secara terpisah.',
            }, 409);
          }
          payloadToStore = { menu_qr_mode: menuQrMode };
        }
        if (keyPrefix === 'tampilkan_pelayan') {
          const nextTp = normalizeTampilkanPelayan(payloadToStore);
          if (nextTp === null) {
            return json({
              ok: false,
              code: 'TAMPILKAN_PELAYAN_INVALID',
              error: 'Pilihan tampilkan_pelayan tidak valid. Gunakan tampil atau sembunyi.',
            }, 400);
          }
          const nowTp = new Date().toISOString();
          const tpValueStr = nextTp ? 'tampil' : 'sembunyi';
          const tpPayload = { tampilkan_pelayan: nextTp, value: tpValueStr, updated_at: nowTp };
          const tpExisting = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
          let tpRow = null;
          if (tpExisting) {
            await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify(tpPayload), nowTp, tpExisting.id]);
            tpRow = await getD1RowById(env, 'settings', tpExisting.id);
          } else {
            const ridTp = makeRowIdSafe();
            await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [ridTp, key, JSON.stringify(tpPayload), nowTp, nowTp]);
            tpRow = await getD1RowById(env, 'settings', ridTp);
          }
          broadcastToKedai(env, ctx, auth.kode, 'setting_changed', {
            keyPrefix: 'tampilkan_pelayan',
            tampilkan_pelayan: nextTp,
            value: tpValueStr,
          }, ALL_SHOP_ROLES);
          return json({
            ok: true,
            key,
            row: tpRow,
            tampilkan_pelayan: nextTp,
            value: tpValueStr,
            data: tpPayload,
          });
        }
        if (keyPrefix === 'panggil_pelayan') {
          const nowPp = new Date().toISOString();
          const ppExisting = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
          const curObj = ppExisting && ppExisting.value ? parseJsonSafe(String(ppExisting.value), null) : null;
          let calls = (curObj && Array.isArray(curObj.calls)) ? curObj.calls.slice() : [];
          const reqObj = (payloadToStore && typeof payloadToStore === 'object' && !Array.isArray(payloadToStore)) ? payloadToStore : {};
          if (reqObj.action === 'ack' || reqObj.ack_id) {
            const ackId = String(reqObj.ack_id || reqObj.id || '').trim();
            calls = calls.map((c) => (c && c.id === ackId ? { ...c, status: 'selesai', selesai_pada: nowPp } : c));
          } else if (reqObj.action === 'clear') {
            calls = calls.filter((c) => c && c.status === 'menunggu');
          } else if (Array.isArray(reqObj.calls)) {
            calls = reqObj.calls.slice(0, 30).map((c) => ({
              id: String((c && c.id) || makeRowIdSafe()).slice(0, 40),
              meja: String((c && c.meja) || '').trim().slice(0, 40),
              catatan: String((c && c.catatan) || '').trim().slice(0, 120),
              waktu: String((c && c.waktu) || nowPp).slice(0, 40),
              status: (c && c.status === 'selesai') ? 'selesai' : 'menunggu',
            })).filter((c) => c.meja);
          }
          const ppPayload = { calls, updated_at: nowPp };
          let ppRow = null;
          if (ppExisting) {
            await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [JSON.stringify(ppPayload), nowPp, ppExisting.id]);
            ppRow = await getD1RowById(env, 'settings', ppExisting.id);
          } else {
            const ridPp = makeRowIdSafe();
            await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [ridPp, key, JSON.stringify(ppPayload), nowPp, nowPp]);
            ppRow = await getD1RowById(env, 'settings', ridPp);
          }
          broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix: 'panggil_pelayan' }, ['bos', 'pelayan', 'kasir']);
          return json({ ok: true, key, row: ppRow, data: ppPayload });
        }
        const value = JSON.stringify(payloadToStore);
        const existing = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', [key]);
        const now = new Date().toISOString();
        if (existing) {
          await d1Run(env, 'UPDATE settings SET value = ?, updated_at = ? WHERE id = ?', [value, now, existing.id]);
          if (keyPrefix === 'tz') invalidateShopTzCache(env, auth.kode);
          if (keyPrefix === 'katalog_extra') invalidateShopKatalogCache(env, auth.kode);
          const versiMenuSet = keyPrefix === 'menu_opsi' ? await bumpShopMenuVersion(env, auth.kode) : null;
          const updated = await getD1RowById(env, 'settings', existing.id);
          broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) }, ALL_SHOP_ROLES);
          if (keyPrefix === 'menu_opsi') {
            broadcastToKedai(env, ctx, auth.kode, 'versi_menu_updated', { keyPrefix: 'menu_opsi', versi_menu: versiMenuSet }, [KIOSK_ROLE]);
          } else if (keyPrefix === 'kiosk_config') {
            broadcastToKedai(env, ctx, auth.kode, 'kiosk_config_changed', { keyPrefix: 'kiosk_config', kiosk_mode: payloadToStore && payloadToStore.kiosk_mode ? payloadToStore.kiosk_mode : 'pelayan' }, [KIOSK_ROLE]);
          }
          return json({ ok: true, key, row: updated, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) });
        }
        const rid = makeRowIdSafe();
        await d1Run(env, 'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [rid, key, value, now, now]);
        if (keyPrefix === 'tz') invalidateShopTzCache(env, auth.kode);
        if (keyPrefix === 'katalog_extra') invalidateShopKatalogCache(env, auth.kode);
        const versiMenuSet = keyPrefix === 'menu_opsi' ? await bumpShopMenuVersion(env, auth.kode) : null;
        const created = await getD1RowById(env, 'settings', rid);
        broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) }, ALL_SHOP_ROLES);
        if (keyPrefix === 'menu_opsi') {
          broadcastToKedai(env, ctx, auth.kode, 'versi_menu_updated', { keyPrefix: 'menu_opsi', versi_menu: versiMenuSet }, [KIOSK_ROLE]);
        } else if (keyPrefix === 'kiosk_config') {
          broadcastToKedai(env, ctx, auth.kode, 'kiosk_config_changed', { keyPrefix: 'kiosk_config', kiosk_mode: payloadToStore && payloadToStore.kiosk_mode ? payloadToStore.kiosk_mode : 'pelayan' }, [KIOSK_ROLE]);
        }
        return json({ ok: true, key, row: created, ...(versiMenuSet !== null ? { versi_menu: versiMenuSet } : {}) });
      }
      if (path === '/api/negara/get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur'], { allowLayar: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const info = await getShopNegara(env, auth.kode);
        return json({ ok: true, ...info });
      }
      if (path === '/api/negara/set' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        return json({
          ok: false,
          code: 'NEGARA_LOCKED',
          error: 'Negara warung terkunci sejak warung dibuat dan tidak dapat diubah. Hubungi admin bila terjadi salah pilih sebelum ada transaksi.',
        }, 409);
      }

      // PENGATURAN KATALOG PROXY
      if (path === '/api/pengaturan/get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const bucket = getMemCacheBucket(env);
        const now = Date.now();
        if (bucket && bucket.katalog.has(auth.kode)) {
          const cached = bucket.katalog.get(auth.kode);
          if (cached && cached.expiresAt > now) {
            return json({ ok: true, row: cached.value, cacheHit: true });
          }
          bucket.katalog.delete(auth.kode);
        }
        const row = await d1First(env, 'pengaturan', 'SELECT * FROM pengaturan WHERE kedai = ? LIMIT 1', [auth.kode]);
        if (bucket && row) {
          bucket.katalog.set(auth.kode, { value: row, expiresAt: now + MEM_TTL_KATALOG_MS });
        }
        return json({ ok: true, row });
      }
      if (path === '/api/pengaturan/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || body?.data?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const raw = (body?.data && typeof body.data === 'object') ? body.data : body;
        const wantKatalog = raw?.katalog_aktif === undefined ? true : Boolean(raw.katalog_aktif);
        if (wantKatalog) {
          const [lisKat, tzKat] = await Promise.all([
            findLicenseByKode(env, auth.kode),
            getShopTimezone(env, auth.kode),
          ]);
          if (!canSetupLicenseServer(lisKat, tzKat)) {
            return json({ ok: false, error: 'Trial habis atau lisensi tidak aktif. Perpanjang paket untuk mengaktifkan katalog.' }, 403);
          }
          if (!isKatalogEnabled(lisKat)) {
            return json({ ok: false, error: 'Fitur Katalog belum aktif untuk paket ini.' }, 403);
          }
        }

        let existing = null;
        const explicitId = String(body?.id || '').trim();
        if (explicitId) {
          existing = await getD1RowById(env, 'pengaturan', explicitId);
          if (existing && String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
            return json({ ok: false, error: 'Akses ditolak: beda warung.' }, 403);
          }
        }
        if (!existing) {
          existing = await d1First(env, 'pengaturan', 'SELECT * FROM pengaturan WHERE kedai = ? LIMIT 1', [auth.kode]);
        }

        const namaWarung = String(raw?.nama_warung || '').trim();
        const statusBuka = String(raw?.status_buka || 'Buka').trim();
        const noWa = String(raw?.no_wa || '').trim();
        const qrBayarUrl = String(raw?.qr_bayar_url || '').trim();
        const jamBuka = raw?.jam_buka !== undefined ? String(raw.jam_buka || '').trim() : String((existing && existing.jam_buka) || '');
        const bannerPromo = raw?.banner_promo !== undefined ? String(raw.banner_promo || '').trim() : String((existing && existing.banner_promo) || '');
        const noRekening = raw?.no_rekening !== undefined ? String(raw.no_rekening || '').trim() : String((existing && existing.no_rekening) || '');
        const namaBank = raw?.nama_bank !== undefined ? String(raw.nama_bank || '').trim() : String((existing && existing.nama_bank) || '');
        const namaPemilik = raw?.nama_pemilik !== undefined ? String(raw.nama_pemilik || '').trim() : String((existing && existing.nama_pemilik) || '');
        const now = new Date().toISOString();

        if (existing) {
          await d1Run(
            env,
            'UPDATE pengaturan SET kedai = ?, nama_warung = ?, status_buka = ?, no_wa = ?, qr_bayar_url = ?, katalog_aktif = ?, jam_buka = ?, banner_promo = ?, no_rekening = ?, nama_bank = ?, nama_pemilik = ?, updated_at = ? WHERE id = ?',
            [auth.kode, namaWarung, statusBuka, noWa, qrBayarUrl, wantKatalog ? 1 : 0, jamBuka, bannerPromo, noRekening, namaBank, namaPemilik, now, existing.id]
          );
          invalidateShopKatalogCache(env, auth.kode);
          const updated = await getD1RowById(env, 'pengaturan', existing.id);
          broadcastToKedai(env, ctx, auth.kode, 'pengaturan_changed', updated, ALL_SHOP_ROLES);
          return json({ ok: true, row: updated });
        }

        const rid = makeRowIdSafe();
        await d1Run(
          env,
          'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, auth.kode, namaWarung, statusBuka, noWa, qrBayarUrl, wantKatalog ? 1 : 0, jamBuka, bannerPromo, noRekening, namaBank, namaPemilik, now, now]
        );
        invalidateShopKatalogCache(env, auth.kode);
        const created = await getD1RowById(env, 'pengaturan', rid);
        broadcastToKedai(env, ctx, auth.kode, 'pengaturan_changed', created, ALL_SHOP_ROLES);
        return json({ ok: true, row: created });
      }

      // PERPANJANG & ADDON REQUEST + BUKTI BAYAR + STATUS
      if (path === '/api/perpanjang/request' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const paketRaw = String(body?.paket || '').trim();
        if (!kode || !paketRaw) {
          return json({ ok: false, error: 'kode_warung dan paket wajib diisi.' }, 400);
        }
        const auth = await verifyShopSession(request, env, kode, ['bos'], { allowBillingOnly: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        const isCabang = isCabangLicense(lis);
        let tierReq = body?.tier
          ? normalizeTier(body.tier, kode)
          : (inferTierFromPaket(paketRaw, '') || (isCabang ? normalizeTier(lis.tier, kode) : ''));
        if (!tierReq || tierReq === 'TRIAL') tierReq = 'RM 29';
        const periodeReq = body?.periode ? normalizePeriode(body.periode) : normalizePeriode('', paketRaw);
        // Server menurunkan jumlah hari mutlak dari periode (nilai tambah_hari klien diabaikan).
        const tambahHariFinal = getPerpanjangHari(periodeReq);
        const paketFinal = isCabang
          ? ('Cabang ' + tierReq + ' (' + (periodeReq === 'tahunan' ? 'Tahunan' : 'Bulanan') + ')')
          : (tierReq + ' (' + (periodeReq === 'tahunan' ? 'Tahunan' : 'Bulanan') + ')');
        const hargaPaket = isCabang ? getCabangPriceRm(tierReq, periodeReq) : getPerpanjangPriceRm(tierReq, periodeReq);
        const emailPembeli = String(lis.email_pembeli || '').trim().toLowerCase();
        const tz = await getShopTimezone(env, kode);
        const currency = await getShopCurrency(env, kode);
        if (!currency) {
          return json({ ok: false, code: 'NEGARA_REQUIRED', error: 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' }, 400);
        }
        const hargaTampilan = isCabang
          ? getCabangPriceForCurrency(tierReq, periodeReq, currency)
          : getPerpanjangPriceForCurrency(tierReq, periodeReq, currency);
        const nomorPesanan = await generatePaymentOrderNumber(env, tz);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        await d1Run(
          env,
          'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, kode, emailPembeli, paketFinal, tambahHariFinal, PAYMENT_STATUS.WAITING_PAYMENT, '', now, now]
        );
        const meta = {
          reqId: rid,
          type: 'perpanjang',
          nomor_pesanan: nomorPesanan,
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || ''),
          email_pembeli: emailPembeli,
          paket: paketFinal,
          tier: tierReq,
          periode: periodeReq,
          tambah_hari: tambahHariFinal,
          harga_paket: hargaPaket,
          mata_uang: currency, // PERBAIKAN IDR: wajib simpan mata uang di payment meta
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: simpan harga tampilan di payment meta
          jumlah_dibayar: 0,
          tanggal_bayar: '',
          bukti_bayar: '',
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          alasan_tolak: '',
          diajukan_oleh: emailPembeli || kode,
          diajukan_pada: now,
          dikirim_bukti_pada: '',
          diproses_oleh: '',
          diproses_pada: '',
          is_cabang: isCabang,
          kode_cabang: isCabang ? kode : '',
          induk_kode: isCabang ? String(lis.induk_kode || '').trim().toUpperCase() : '',
          tier_pilihan: isCabang ? tierReq : '',
        };
        await savePaymentMeta(env, 'perpanjang', rid, meta);
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_BUAT',
          oleh: emailPembeli || kode,
          dari: '',
          ke: PAYMENT_STATUS.WAITING_PAYMENT,
          nomor_pesanan: nomorPesanan,
          paket: paketFinal,
          harga_paket: hargaPaket,
          mata_uang: currency, // PERBAIKAN IDR: catat mata uang di audit log
          waktu: now,
        });
        const created = await getD1RowById(env, 'perpanjang_requests', rid);
        return json({
          ok: true,
          tier: tierReq,
          periode: periodeReq,
          tambah_hari: tambahHariFinal,
          nomor_pesanan: nomorPesanan,
          harga_paket: hargaPaket,
          mata_uang: currency, // PERBAIKAN IDR: kirim mata uang ke frontend
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: kirim harga tampilan ke frontend
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          is_cabang: isCabang,
          kode_cabang: isCabang ? kode : '',
          row: enrichPaymentRow(created, 'perpanjang', meta, lis.nama_warung || '', lis.negara || ''),
        });
      }

      if (path === '/api/addon/request' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const jenisAddon = String(body?.jenis_addon || '').trim().toLowerCase();
        if (!kode || !jenisAddon) {
          return json({ ok: false, error: 'kode_warung dan jenis_addon wajib diisi.' }, 400);
        }
        if (!INCLUDED_ALL_TIER_ADDONS.has(jenisAddon) && !Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, jenisAddon) && !(getAddonPriceIdr(jenisAddon) > 0)) {
          return json({ ok: false, error: 'Jenis add-on tidak valid: ' + jenisAddon }, 400);
        }
        const auth = await verifyShopSession(request, env, kode, ['bos'], { allowBillingOnly: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        let addonSetObj = {};
        try {
          const addonRow = await d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['addons_' + kode]);
          if (addonRow && addonRow.value) addonSetObj = JSON.parse(String(addonRow.value)) || {};
        } catch (_) {}
        const negaraInfoReq = await getShopNegara(env, kode);
        const lisTierReq = normalizeTier(lis && lis.tier, lis && lis.kode_warung);
        const lisMaxMenuReq = Math.max(Number(lis && lis.max_menu) || 0, Number(getQuotaForTier(lisTierReq, kode).max_menu) || 0);
        if (lisTierReq === 'RM 99' && jenisAddon === 'menu' && lisMaxMenuReq >= 999999) {
          return json({ ok: false, error: 'Menu sudah Unlimited di Pro.' }, 403);
        }
        const tz = await getShopTimezone(env, kode);
        const elig = checkAddonEligibility(lis, jenisAddon, addonSetObj, negaraInfoReq.negara, tz);
        if (!elig.ok) {
          return json({ ok: false, error: elig.error }, elig.status);
        }
        const emailPembeli = String(lis.email_pembeli || '').trim().toLowerCase();
        const unitHargaRm = Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, jenisAddon) ? ADDON_PRICES_RM[jenisAddon] : 0;
        // Server menghitung sendiri kuota lama, delta resmi & label paket (body.paket/email_pembeli/jumlah_* diabaikan).
        const isQuotaAddon = QUOTA_ADDONS.has(jenisAddon);
        const quotaColName = jenisAddon === 'pelayan' ? 'max_pelayan'
          : (jenisAddon === 'kasir' ? 'max_kasir'
            : (jenisAddon === 'dapur' ? 'max_dapur'
              : (jenisAddon === 'meja' ? 'max_meja'
                : (jenisAddon === 'menu' ? 'max_menu'
                  : (jenisAddon === 'kiosk' ? 'max_kiosk' : '')))));
        const jumlahLama = jenisAddon === 'kiosk'
          ? getEffectiveKioskQuota(lis, tz)
          : (quotaColName ? (Number(lis[quotaColName]) || 0) : 0);
        let packDelta = isQuotaAddon ? getAddonPackDelta(jenisAddon) : 0;
        if (jenisAddon === 'kiosk') {
          const rawQty = body?.qty ?? body?.jumlah ?? body?.jumlah_beli;
          const qtyReq = (rawQty === undefined || rawQty === null || rawQty === '') ? 1 : Number(rawQty);
          if (!Number.isInteger(qtyReq) || qtyReq < 1 || qtyReq > MAX_KIOSK_QUOTA) {
            return json({ ok: false, error: 'Jumlah Kiosk harus berupa angka 1 sampai ' + MAX_KIOSK_QUOTA + '.' }, 400);
          }
          if (jumlahLama + qtyReq > MAX_KIOSK_QUOTA) {
            const sisaSlot = Math.max(0, MAX_KIOSK_QUOTA - jumlahLama);
            return json({ ok: false, error: 'Kuota Kiosk maksimal ' + MAX_KIOSK_QUOTA + '. Sisa slot yang bisa ditambah: ' + sisaSlot + '.' }, 400);
          }
          packDelta = qtyReq;
        }
        const hargaRm = jenisAddon === 'kiosk' ? (unitHargaRm * packDelta) : unitHargaRm;
        const addonLabelMap = {
          pelayan: 'Pelayan',
          kasir: 'Kasir',
          dapur: 'Dapur',
          meja: 'Meja',
          menu: 'Menu',
          kiosk: 'Kiosk',
          katalog: 'Katalog Online',
          laporan: 'Laporan Lanjutan',
          myinvois: 'MyInvois',
          efaktur: 'e-Faktur',
          backup: 'Backup Cloud',
          offline: 'Mode Offline',
          grow: 'Grow',
          layar_status: 'Layar Status Pesanan',
          customer_display: 'Layar Pelanggan',
        };
        const addonLabel = addonLabelMap[jenisAddon] || jenisAddon;
        const currency = await getShopCurrency(env, kode);
        if (!currency) {
          return json({ ok: false, code: 'NEGARA_REQUIRED', error: 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' }, 400);
        }
        const unitHargaTampilan = getAddonPriceForCurrency(jenisAddon, currency);
        const hargaTampilan = jenisAddon === 'kiosk' ? (unitHargaTampilan * packDelta) : unitHargaTampilan;
        const hargaLabelFinal = formatHargaAddonLabel(hargaTampilan, currency);
        const paketFinal = isQuotaAddon
          ? ('Tambah +' + packDelta + ' ' + addonLabel + ' (' + hargaLabelFinal + '/bln)')
          : ('Fitur ' + addonLabel + ' (' + hargaLabelFinal + '/bln)');
        const jumlahBaru = isQuotaAddon ? (jumlahLama + packDelta) : 1;
        const nomorPesanan = await generatePaymentOrderNumber(env, tz);
        const rid = makeRowIdSafe();
        const now = new Date().toISOString();
        await d1Run(
          env,
          'INSERT INTO addon_requests (id, kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [rid, kode, emailPembeli, jenisAddon, paketFinal, jumlahLama, jumlahBaru, PAYMENT_STATUS.WAITING_PAYMENT, '', now, now]
        );
        const meta = {
          reqId: rid,
          type: 'addon',
          nomor_pesanan: nomorPesanan,
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || ''),
          email_pembeli: emailPembeli,
          jenis_addon: jenisAddon,
          paket: paketFinal,
          jumlah_lama: jumlahLama,
          jumlah_baru: jumlahBaru,
          delta: packDelta,
          harga_paket: hargaRm,
          mata_uang: currency, // PERBAIKAN IDR: wajib simpan mata uang di payment meta
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: simpan harga tampilan di payment meta
          jumlah_dibayar: 0,
          tanggal_bayar: '',
          bukti_bayar: '',
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          alasan_tolak: '',
          diajukan_oleh: emailPembeli || kode,
          diajukan_pada: now,
          dikirim_bukti_pada: '',
          diproses_oleh: '',
          diproses_pada: '',
        };
        await savePaymentMeta(env, 'addon', rid, meta);
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_BUAT',
          oleh: emailPembeli || kode,
          dari: '',
          ke: PAYMENT_STATUS.WAITING_PAYMENT,
          nomor_pesanan: nomorPesanan,
          paket: paketFinal,
          harga_paket: hargaRm,
          mata_uang: currency, // PERBAIKAN IDR: catat mata uang di audit log
          waktu: now,
        });
        const created = await getD1RowById(env, 'addon_requests', rid);
        return json({
          ok: true,
          harga_rm: hargaRm,
          harga_paket: hargaRm,
          mata_uang: currency, // PERBAIKAN IDR: kirim mata uang ke frontend
          harga_paket_tampilan: hargaTampilan, // PERBAIKAN IDR: kirim harga tampilan ke frontend
          delta: packDelta,
          nomor_pesanan: nomorPesanan,
          status: PAYMENT_STATUS.WAITING_PAYMENT,
          row: enrichPaymentRow(created, 'addon', meta, lis.nama_warung || '', negaraInfoReq.negara || lis.negara || ''),
        });
      }

      if (path === '/api/payment/cancel' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const type = String(body?.type || 'perpanjang').trim().toLowerCase();
        const reqId = String(body?.reqId || body?.rowId || body?.id || '').trim();
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const alasan = String(body?.alasan || '').trim().slice(0, 300);
        if (!['perpanjang', 'addon'].includes(type) || !reqId || !kode) {
          return json({ ok: false, error: 'type, reqId, dan kode_warung wajib diisi.' }, 400);
        }
        const auth = await verifyShopSession(request, env, kode, ['bos'], { allowBillingOnly: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const lis = await findLicenseByKode(env, kode);
        const res = await cancelPendingPaymentOrder(env, {
          type,
          reqId,
          kode,
          oleh: (lis && lis.email_pembeli) || kode,
          alasan,
          isAdmin: false,
        });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res.data);
      }

      if (path === '/api/payment/submit-proof' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const type = String(body?.type || 'perpanjang').trim().toLowerCase();
        const reqId = String(body?.reqId || body?.id || '').trim();
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        if (!['perpanjang', 'addon'].includes(type) || !reqId || !kode) {
          return json({ ok: false, error: 'type, reqId, dan kode_warung wajib diisi.' }, 400);
        }
        const auth = await verifyShopSession(request, env, kode, ['bos'], { allowBillingOnly: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const table = type === 'addon' ? 'addon_requests' : 'perpanjang_requests';
        const reqRow = await getD1RowById(env, table, reqId);
        if (!reqRow) return json({ ok: false, error: 'Pesanan pembayaran tidak ditemukan.' }, 404);
        if (String(reqRow.kode_warung || '').trim().toUpperCase() !== kode) {
          return json({ ok: false, error: 'Kode warung tidak cocok dengan pesanan.' }, 403);
        }
        const meta = await getPaymentMeta(env, type, reqId);
        const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
        const isReupload = curStatus === PAYMENT_STATUS.WAITING_VERIFICATION;
        if (curStatus !== PAYMENT_STATUS.WAITING_PAYMENT && !isReupload) {
          return json({ ok: false, error: 'Status pesanan sudah "' + curStatus + '" dan tidak bisa diubah kembali.' }, 409);
        }
        const imgCheck = validateProofImageDataUrl(body?.bukti_bayar);
        if (!imgCheck.ok) {
          const rawStr = typeof body?.bukti_bayar === 'string' ? body.bukti_bayar.trim() : '';
          let alasanVal = imgCheck.error || 'validasi bukti gagal';
          if (!rawStr) {
            alasanVal = 'bukti kosong';
          } else if (rawStr.length > 750000) {
            const approxKb = Math.round((rawStr.length * 0.75) / 1024);
            alasanVal = 'ukuran ' + approxKb + ' KB melebihi 500 KB';
          } else if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawStr)) {
            alasanVal = 'format salah (harus JPG/PNG/WEBP)';
          }
          await writePaymentAuditLog(env, {
            kode_warung: kode,
            aksi: 'BAYAR_GAGAL_VALIDASI',
            oleh: (meta && meta.diajukan_oleh) || kode,
            dari: curStatus,
            ke: curStatus,
            nomor_pesanan: (meta && meta.nomor_pesanan) || reqId,
            paket: (meta && meta.paket) || reqRow.paket || type,
            harga_paket: (meta && meta.harga_paket) || 0,
            mata_uang: (meta && meta.mata_uang) || '',
            alasan: alasanVal,
            waktu: new Date().toISOString(),
          }).catch(() => {});
          return json({ ok: false, error: imgCheck.error }, 400);
        }

        const jumlahDibayar = Number(body?.jumlah_dibayar);
        if (!Number.isFinite(jumlahDibayar) || jumlahDibayar <= 0) {
          return json({ ok: false, error: 'Jumlah yang dibayar wajib diisi (> 0).' }, 400);
        }
        const rawTgl = String(body?.tanggal_bayar || '').trim();
        const tanggalBayar = /^\d{4}-\d{2}-\d{2}$/.test(rawTgl) ? rawTgl : formatYmdInTz(new Date(), await getShopTimezone(env, kode));
        const now = new Date().toISOString();
        const r2Up = await uploadResiDataUrlToR2(env, {
          dataUrl: imgCheck.value,
          kodeWarung: kode,
          nomorPesanan: (meta && meta.nomor_pesanan) || reqId,
          nowIso: now,
        });
        if (!r2Up.ok) {
          return json({ ok: false, error: r2Up.error || 'Gagal menyimpan foto resi ke penyimpanan.' }, 503);
        }
        const claimRes = await d1Run(
          env,
          'UPDATE ' + table + ' SET status = ?, tanggal_bayar = ?, updated_at = ? WHERE id = ? AND status = ?',
          [PAYMENT_STATUS.WAITING_VERIFICATION, tanggalBayar, now, reqId, curStatus]
        );
        if ((Number(claimRes && claimRes.meta && claimRes.meta.changes) || 0) === 0) {
          if (env.RESI_BUCKET && typeof env.RESI_BUCKET.delete === 'function') {
            await env.RESI_BUCKET.delete(r2Up.key).catch(() => {});
          }
          return json({ ok: false, error: 'Pesanan sudah berubah status dan bukti tidak dapat dikirim lagi.' }, 409);
        }
        const buktiHash = await computeProofHash(imgCheck.value);
        const buktiVersi = now + '_' + makeRowIdSafe().slice(0, 8);
        const prevRiwayat = Array.isArray(meta && meta.bukti_riwayat) ? meta.bukti_riwayat.slice() : [];
        if (isReupload && meta && (meta.bukti_bayar_key || meta.bukti_bayar_url || meta.bukti_bayar || meta.bukti_hash || meta.dikirim_bukti_pada)) {
          let prevUrl = meta.bukti_bayar_url || '';
          let prevKey = meta.bukti_bayar_key || '';
          let prevSize = Number(meta.bukti_bayar_size) || 0;
          let prevMime = meta.bukti_bayar_mime || '';
          // Migrasi aman foto lama (base64) ke R2 bila ada upload ulang sebelum backfill dijalankan.
          if (!prevKey && typeof meta.bukti_bayar === 'string' && meta.bukti_bayar.startsWith('data:image/')) {
            const legacyUp = await uploadResiDataUrlToR2(env, {
              dataUrl: meta.bukti_bayar,
              kodeWarung: kode,
              nomorPesanan: (meta && meta.nomor_pesanan) || reqId,
              nowIso: meta.dikirim_bukti_pada || now,
            });
            if (legacyUp.ok) {
              prevUrl = legacyUp.url;
              prevKey = legacyUp.key;
              prevSize = legacyUp.size;
              prevMime = legacyUp.mime;
            }
          }
          const prevHash = meta.bukti_bayar_hash || meta.bukti_hash || '';
          prevRiwayat.push({
            url: prevUrl,
            key: prevKey,
            hash: prevHash,
            bukti_hash: prevHash,
            tanggal: meta.tanggal_bayar || meta.dikirim_bukti_pada || '',
            ukuran: prevSize,
            mime: prevMime,
            jumlah_dibayar: Number(meta.jumlah_dibayar) || 0,
            tanggal_bayar: meta.tanggal_bayar || '',
            dikirim_bukti_pada: meta.dikirim_bukti_pada || '',
            nomor_rujukan: meta.nomor_rujukan || '',
            ai_status: meta.ai_status || '',
            ai_alasan: meta.ai_alasan || '',
            wajib_manual: Boolean(meta.wajib_manual),
            wajib_manual_alasan: meta.wajib_manual_alasan || '',
            wajib_manual_duplikat_id: meta.wajib_manual_duplikat_id || '',
            diganti_pada: now,
          });
        }
        const nextRiwayat = prevRiwayat.slice(-10);
        const nextUploadKe = (Number(meta && meta.upload_ke) || (isReupload ? 1 : 0)) + 1;
        const prevAiCount = (meta && meta.upload_ai_count !== undefined)
          ? (Number(meta.upload_ai_count) || 0)
          : (Number(meta && meta.upload_ke) || 0);
        const aiLimitHit = prevAiCount >= MAX_AI_UPLOAD_ATTEMPTS;
        const nextUploadAiCount = aiLimitHit ? prevAiCount : (prevAiCount + 1);
        const queueLoad = aiLimitHit ? { active: 0, queued: 0 } : await getAiQueueLoad(env);
        const queueSeq = aiLimitHit ? 0 : await nextAiQueueSeq(env);
        const isQueueBusy = !aiLimitHit && (queueLoad.active >= AI_QUEUE_BATCH_SIZE || queueLoad.queued > 0);
        const nextMeta = {
          ...(meta || { reqId, type, kode_warung: kode, paket: reqRow.paket, harga_paket: 0 }),
          status: PAYMENT_STATUS.WAITING_VERIFICATION,
          jumlah_dibayar: jumlahDibayar,
          tanggal_bayar: tanggalBayar,
          bukti_bayar_url: r2Up.url,
          bukti_bayar_key: r2Up.key,
          bukti_bayar_hash: buktiHash,
          bukti_bayar_size: r2Up.size,
          bukti_bayar_mime: r2Up.mime,
          bukti_hash: buktiHash,
          bukti_versi: buktiVersi,
          upload_ke: nextUploadKe,
          upload_ai_count: nextUploadAiCount,
          upload_terakhir_at: now,
          bukti_riwayat: nextRiwayat,
          dikirim_bukti_pada: now,
          ai_status: aiLimitHit ? 'perlu_keputusan_admin' : 'menunggu_giliran_ai',
          ai_alasan: aiLimitHit ? AI_LIMIT_REACHED_REASON : '',
          ai_resi: null,
          ai_dibaca_pada: '',
          ai_antri_status: aiLimitHit ? 'manual_batas_ai' : 'menunggu_giliran',
          ai_antri_at: aiLimitHit ? '' : now,
          ai_antri_urutan: aiLimitHit ? 0 : queueSeq,
          nomor_rujukan: '',
          wajib_manual: aiLimitHit,
          wajib_manual_alasan: aiLimitHit ? AI_LIMIT_REACHED_REASON : '',
          wajib_manual_sejak: aiLimitHit ? now : '',
          wajib_manual_duplikat_id: '',
          wajib_manual_duplikat_nomor: '',
          wajib_manual_duplikat_kode: '',
          pengingat_manual_dikirim_pada: '',
          pengingat_manual_sent: false,
        };
        delete nextMeta.bukti_bayar;
        try {
          await savePaymentMeta(env, type, reqId, nextMeta);
        } catch (metaErr) {
          console.error('submit_proof_save_meta_failed', {
            type,
            reqId,
            kode_warung: kode,
            nomor_pesanan: nextMeta.nomor_pesanan || '',
            r2_key: r2Up.key,
            error: sanitizeErrorMessage(metaErr?.message || 'savePaymentMeta gagal', getRedactSecretsFromEnv(env)),
          });
          if (env.RESI_BUCKET && typeof env.RESI_BUCKET.delete === 'function') {
            await env.RESI_BUCKET.delete(r2Up.key).catch((delErr) => {
              console.error('submit_proof_r2_cleanup_failed', r2Up.key, delErr?.message || delErr);
            });
          }
          await d1Run(
            env,
            'UPDATE ' + table + ' SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
            [curStatus, new Date().toISOString(), reqId, PAYMENT_STATUS.WAITING_VERIFICATION]
          ).catch((revErr) => {
            console.error('submit_proof_revert_status_failed', type, reqId, revErr?.message || revErr);
          });
          return json({ ok: false, error: 'Gagal menyimpan metadata bukti transfer. Silakan coba upload ulang.' }, 500);
        }
        await upsertPaymentProofIndex(env, {
          type,
          reqId,
          kode_warung: kode,
          nomor_pesanan: nextMeta.nomor_pesanan || '',
          bukti_hash: buktiHash,
          nomor_rujukan: '',
          nominal: jumlahDibayar,
          tanggal_resi: tanggalBayar,
          r2_key: r2Up.key,
          proof_url: r2Up.url,
          mime: r2Up.mime,
          size: r2Up.size,
          status: PAYMENT_STATUS.WAITING_VERIFICATION,
          created_at: now,
        }).catch((idxErr) => {
          console.error('submit_proof_upsert_index_failed', {
            type,
            reqId,
            kode_warung: kode,
            r2_key: r2Up.key,
            error: sanitizeErrorMessage(idxErr?.message || 'upsertPaymentProofIndex gagal', getRedactSecretsFromEnv(env)),
          });
        });
        const negInfoProof = await getShopNegara(env, kode).catch(() => null);
        const mataUangProof = nextMeta.mata_uang || (negInfoProof && negInfoProof.negara === 'ID' ? 'IDR' : 'MYR');
        await writePaymentAuditLog(env, {
          kode_warung: kode,
          aksi: 'BAYAR_KIRIM_BUKTI',
          oleh: nextMeta.diajukan_oleh || kode,
          dari: curStatus,
          ke: PAYMENT_STATUS.WAITING_VERIFICATION,
          alasan: isReupload ? 'Upload ulang bukti pembayaran' : '',
          nomor_pesanan: nextMeta.nomor_pesanan || '',
          paket: nextMeta.paket || reqRow.paket || '',
          harga_paket: nextMeta.harga_paket || 0,
          jumlah_dibayar: jumlahDibayar,
          mata_uang: mataUangProof,
          waktu: now,
        });
        if (aiLimitHit) {
          await writePaymentAuditLog(env, {
            kode_warung: kode,
            aksi: 'BAYAR_WAJIB_MANUAL',
            oleh: 'AI_OTOMATIS',
            dari: PAYMENT_STATUS.WAITING_VERIFICATION,
            ke: 'Wajib Manual',
            nomor_pesanan: nextMeta.nomor_pesanan || reqId,
            paket: nextMeta.paket || reqRow.paket || type,
            harga_paket: nextMeta.harga_paket || 0,
            jumlah_dibayar: jumlahDibayar,
            mata_uang: mataUangProof,
            alasan: AI_LIMIT_REACHED_REASON,
            waktu: now,
          }).catch(() => {});
        } else {
          if (isQueueBusy) {
            await writePaymentAuditLog(env, {
              kode_warung: kode,
              aksi: 'BAYAR_AI_ANTRI',
              oleh: 'AI_OTOMATIS',
              dari: PAYMENT_STATUS.WAITING_VERIFICATION,
              ke: 'Menunggu Giliran AI',
              nomor_pesanan: nextMeta.nomor_pesanan || reqId,
              paket: nextMeta.paket || reqRow.paket || type,
              harga_paket: nextMeta.harga_paket || 0,
              jumlah_dibayar: jumlahDibayar,
              mata_uang: mataUangProof,
              alasan: 'Antrean AI penuh (' + queueLoad.active + ' aktif, ' + (queueLoad.queued + 1) + ' menunggu), menunggu giliran FIFO',
              waktu: now,
            }).catch(() => {});
          }
          const memImgs = new Map([[type + ':' + reqId + ':' + buktiVersi, imgCheck.value]]);
          const aiTask = processAiEvaluationQueue(env, { maxBatch: AI_QUEUE_BATCH_SIZE, maxWaves: 5, memoryImages: memImgs }).catch(() => {});
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(aiTask);
          }
        }
        const updatedRow = await getD1RowById(env, table, reqId);
        const enriched = sanitizePaymentOrderForBoss(enrichPaymentRow(updatedRow, type, nextMeta, nextMeta.nama_warung || '', negInfoProof && negInfoProof.negara));
        return json({
          ok: true,
          status: PAYMENT_STATUS.WAITING_VERIFICATION,
          nomor_pesanan: nextMeta.nomor_pesanan || '',
          ai_limit_reached: aiLimitHit,
          ai_antri_status: nextMeta.ai_antri_status,
          pesan_bos: aiLimitHit ? AI_LIMIT_REACHED_BOS_MSG : (isQueueBusy ? 'Sedang diproses, silakan tunggu' : ''),
          row: enriched,
        });
      }

      if (path === '/api/payment/status' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const kode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        if (!kode) return json({ ok: false, error: 'kode_warung wajib diisi.' }, 400);
        const auth = await verifyShopSession(request, env, kode, ['bos'], { allowBillingOnly: true });
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const lis = await findLicenseByKode(env, kode);
        if (!lis) return json({ ok: false, error: 'Kode warung tidak ditemukan: ' + kode }, 404);
        const [perpRows, addonRows, logRows] = await Promise.all([
          d1All(env, 'perpanjang_requests', 'SELECT * FROM perpanjang_requests WHERE kode_warung = ? ORDER BY created_at DESC LIMIT 30', [kode]),
          d1All(env, 'addon_requests', 'SELECT * FROM addon_requests WHERE kode_warung = ? ORDER BY created_at DESC LIMIT 30', [kode]),
          d1All(env, 'logs', 'SELECT * FROM logs WHERE kedai = ? AND aksi LIKE ? ORDER BY created_at DESC LIMIT 50', [kode, 'BAYAR_%']),
        ]);
        const perpKeys = perpRows.map((r) => 'pay_meta_perpanjang_' + (r.id || r.$id)).filter(Boolean);
        const addonKeys = addonRows.map((r) => 'pay_meta_addon_' + (r.id || r.$id)).filter(Boolean);
        const [metaPerpRows, metaAddonRows] = await Promise.all([
          perpKeys.length
            ? d1All(env, 'settings', 'SELECT "key", json_remove(value, \'$.bukti_bayar\', \'$.bukti_bayar_url\', \'$.bukti_bayar_key\', \'$.bukti_bayar_hash\', \'$.bukti_bayar_size\', \'$.bukti_bayar_mime\', \'$.bukti_riwayat\', \'$.ai_resi\', \'$.ai_alasan\', \'$.wajib_manual_alasan\', \'$.nomor_rujukan\') AS value FROM settings WHERE "key" IN (' + perpKeys.map(() => '?').join(',') + ')', perpKeys)
            : Promise.resolve([]),
          addonKeys.length
            ? d1All(env, 'settings', 'SELECT "key", json_remove(value, \'$.bukti_bayar\', \'$.bukti_bayar_url\', \'$.bukti_bayar_key\', \'$.bukti_bayar_hash\', \'$.bukti_bayar_size\', \'$.bukti_bayar_mime\', \'$.bukti_riwayat\', \'$.ai_resi\', \'$.ai_alasan\', \'$.wajib_manual_alasan\', \'$.nomor_rujukan\') AS value FROM settings WHERE "key" IN (' + addonKeys.map(() => '?').join(',') + ')', addonKeys)
            : Promise.resolve([]),
        ]);
        const perpMetaMap = {};
        for (const r of metaPerpRows) {
          const k = String(r.key || '');
          if (k.startsWith('pay_meta_perpanjang_')) {
            try { perpMetaMap[k.slice('pay_meta_perpanjang_'.length)] = JSON.parse(String(r.value || '{}')); } catch (_) {}
          }
        }
        const addonMetaMap = {};
        for (const r of metaAddonRows) {
          const k = String(r.key || '');
          if (k.startsWith('pay_meta_addon_')) {
            try { addonMetaMap[k.slice('pay_meta_addon_'.length)] = JSON.parse(String(r.value || '{}')); } catch (_) {}
          }
        }
        const orders = [
          ...perpRows.map((r) => sanitizePaymentOrderForBoss(enrichPaymentRow(r, 'perpanjang', perpMetaMap[r.id || r.$id], lis.nama_warung || '', lis.negara || ''))),
          ...addonRows.map((r) => sanitizePaymentOrderForBoss(enrichPaymentRow(r, 'addon', addonMetaMap[r.id || r.$id], lis.nama_warung || '', lis.negara || ''))),
        ].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        const logs = logRows.map((l) => {
          let detailObj = {};
          try { detailObj = l.detail ? JSON.parse(String(l.detail)) : {}; } catch (_) {}
          return { ...l, detail_obj: detailObj };
        });
        const [shopCurrency, shopNegaraInfo] = await Promise.all([
          getShopCurrency(env, kode),
          getShopNegara(env, kode),
        ]); // PERBAIKAN IDR & 4F3: deteksi mata uang & negara toko untuk halaman bayar
        return json({
          ok: true,
          kode_warung: kode,
          nama_warung: String(lis.nama_warung || ''),
          negara: (shopNegaraInfo && shopNegaraInfo.negara) || '', // PERBAIKAN 4F3: kirim negara toko ke halaman perpanjang/tambahan
          mata_uang: shopCurrency, // PERBAIKAN IDR: kirim mata uang toko ke halaman perpanjang/tambahan
          lisensi: sanitizeLicense(lis),
          orders,
          logs,
        });
      }

      // WEBHOOK TELEGRAM (APPROVE / TOLAK VIA INLINE BUTTON)
      if (path === '/api/telegram/webhook' && method === 'POST') {
        const expectedSecret = String(env?.TELEGRAM_WEBHOOK_SECRET || '').trim();
        const providedSecret = String(request.headers.get('x-telegram-bot-api-secret-token') || '').trim();
        if (!expectedSecret || !providedSecret || !(await safeEqual(providedSecret, expectedSecret))) {
          return json({ ok: false, error: 'Forbidden' }, 403);
        }
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cb = body && body.callback_query;
        if (!cb || typeof cb !== 'object') {
          return json({ ok: true, ignored: true });
        }
        const cbId = String(cb.id || '');
        const msg = cb.message || {};
        const chatId = msg.chat && msg.chat.id;
        const messageId = msg.message_id;
        const adminChatId = String(env?.TELEGRAM_CHAT_ID || '').trim();
        if (!adminChatId || String(chatId ?? '') !== adminChatId) {
          return json({ ok: true, ignored: true });
        }
        const isPhotoMsg = Boolean(Array.isArray(msg.photo) && msg.photo.length > 0);
        const editTgMsg = (text) => isPhotoMsg
          ? editTelegramMessageCaption(env, chatId, messageId, text)
          : editTelegramMessageText(env, chatId, messageId, text);
        const cbData = String(cb.data || '');
        const match = cbData.match(/^bayar:(lulus|tolak|verif|balik):(perpanjang|tambahan):([A-Za-z0-9_-]{1,80})$/);
        if (!match) {
          await answerTelegramCallback(env, cbId, 'Aksi tidak dikenal');
          return json({ ok: true, ignored: true });
        }
        const action = match[1];
        const cbJenis = match[2];
        const reqId = match[3];
        const foundType = cbJenis === 'tambahan' ? 'addon' : 'perpanjang';
        const targetTable = foundType === 'addon' ? 'addon_requests' : 'perpanjang_requests';
        const reqRow = await getD1RowById(env, targetTable, reqId);
        if (!reqRow) {
          await answerTelegramCallback(env, cbId, 'Pesanan tidak ditemukan');
          return json({ ok: true, found: false });
        }

        if (action === 'verif') {
          const res = await markPaymentFinalVerified(env, { type: foundType, reqId, oleh: 'Admin (Telegram)' });
          if (!res.ok) {
            await answerTelegramCallback(env, cbId, res.error || 'Gagal menandai verifikasi akhir');
            return json({ ok: false, error: res.error }, 200);
          }
          await answerTelegramCallback(env, cbId, 'Sudah ditandai verifikasi akhir oleh admin');
          await editTgMsg('Sudah dicek mutasi & verifikasi akhir selesai oleh admin');
          return json({ ok: true, action: 'verif', type: foundType, reqId });
        }

        if (action === 'balik') {
          const res = await revokeAutoApprovedOrder(env, {
            type: foundType,
            reqId,
            alasan: 'Bukti palsu / tidak ditemukan di mutasi (via Telegram)',
            oleh: 'Admin (Telegram)',
          });
          if (!res.ok) {
            await answerTelegramCallback(env, cbId, res.alreadyDecided ? 'Pesanan sudah dibalikkan' : (res.error || 'Gagal membalikkan'));
            return json({ ok: false, error: res.error }, 200);
          }
          await answerTelegramCallback(env, cbId, 'Aktivasi dimatikan & dibalikkan');
          await editTgMsg('Aktivasi otomatis dimatikan & dibalikkan oleh admin: ' + (res.data.pembalikan_detail || ''));
          return json({ ok: true, action: 'balik', type: foundType, reqId, pembalikan_detail: res.data.pembalikan_detail });
        }

        const meta = await getPaymentMeta(env, foundType, reqId);
        const curStatus = normalizePaymentStatus((meta && meta.status) || reqRow.status);
        if (curStatus !== PAYMENT_STATUS.WAITING_VERIFICATION || (meta && meta.ai_status === 'lulus_otomatis')) {
          await answerTelegramCallback(env, cbId, 'Pesanan sudah diputuskan');
          return json({ ok: true, alreadyDecided: true });
        }

        if (action === 'lulus') {
          const res = foundType === 'addon'
            ? await approveAddonOrder(env, { rowId: reqId, oleh: 'Admin (Telegram)' })
            : await approvePerpanjangOrder(env, {
                reqId,
                kode: String(reqRow.kode_warung || '').trim().toUpperCase(),
                oleh: 'Admin (Telegram)',
              });
          if (!res.ok) {
            await answerTelegramCallback(env, cbId, res.alreadyDecided ? 'Pesanan sudah diputuskan' : (res.error || 'Gagal meluluskan'));
            return json({ ok: false, error: res.error }, 200);
          }
          await answerTelegramCallback(env, cbId, 'Sudah diluluskan oleh admin');
          await editTgMsg('Sudah diluluskan oleh admin');
          return json({ ok: true, action: 'lulus', type: foundType, reqId });
        }

        const res = foundType === 'addon'
          ? await rejectAddonOrder(env, { rowId: reqId, alasan: 'Ditolak admin via Telegram', oleh: 'Admin (Telegram)' })
          : await rejectPerpanjangOrder(env, { reqId, alasan: 'Ditolak admin via Telegram', oleh: 'Admin (Telegram)' });
        if (!res.ok) {
          await answerTelegramCallback(env, cbId, res.alreadyDecided ? 'Pesanan sudah diputuskan' : (res.error || 'Gagal menolak'));
          return json({ ok: false, error: res.error }, 200);
        }
        await answerTelegramCallback(env, cbId, 'Sudah ditolak oleh admin');
        await editTgMsg('Sudah ditolak oleh admin');
        return json({ ok: true, action: 'tolak', type: foundType, reqId });
      }

      // BYO PAYMENT GATEWAY CONFIG (BOS) & DYNAMIC PAYMENT (CARA A)
      if (path === '/api/gateway/config/get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [row, negaraInfo] = await Promise.all([
          loadGatewayConfigRow(env, auth.kode),
          getShopNegara(env, auth.kode),
        ]);
        const cfg = await buildGatewayConfigForBos(env, row, auth.kode, url.origin, negaraInfo.negara);
        if (cfg && cfg.ok === false) return json(cfg, 400);
        return json({ ok: true, negara: negaraInfo.negara, config: cfg });
      }
      if (path === '/api/gateway/config/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await saveGatewayConfig(env, auth.kode, body);
        if (!res.ok) return json({ ok: false, code: res.code, error: res.error }, res.status || 400);
        return json({ ok: true, negara: res.negara, config: { ...res.config, webhook_url: url.origin + '/api/webhook/payment' } });
      }
      if (path === '/api/gateway/issues/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await listPaymentIssues(env, auth.kode, { limit: body?.limit });
        return json(res);
      }
      if (path === '/api/gateway/issues/resolve' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const resolvedBy = getActorFromAuth(auth, 'BOS').oleh_nama;
        const res = await resolvePaymentIssue(env, {
          kedai: auth.kode,
          paymentRef: body?.payment_ref || body?.paymentRef || '',
          id: body?.id || '',
          resolvedBy,
          ctx,
        });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res);
      }
      if (path === '/api/gateway/config/status-public' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const status = await getGatewayStatusPublic(env, auth.kode);
        return json(status);
      }
      // LOYALTY PELANGGAN (LANGKAH 1: PENGATURAN, STATUS PUBLIK, CEK SALDO)
      if (path === '/api/loyalty/config/get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const config = await getLoyaltyConfig(env, auth.kode);
        return json({ ok: true, config });
      }
      if (path === '/api/loyalty/config/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await saveLoyaltyConfig(env, auth.kode, body);
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        broadcastToKedai(env, ctx, auth.kode, 'loyalty_config_updated', res.config, ALL_SHOP_ROLES);
        return json({ ok: true, config: res.config });
      }
      if (path === '/api/loyalty/status-public' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const cfg = await getLoyaltyConfig(env, auth.kode);
        return json({
          ok: true,
          aktif: Boolean(cfg.aktif),
          poin_per_nominal: cfg.poin_per_nominal,
          nominal_per_unit: cfg.nominal_per_unit,
          nilai_tukar_sen: cfg.nilai_tukar_sen,
          min_tukar_poin: cfg.min_tukar_poin,
        });
      }
      if (path === '/api/loyalty/balance' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await getLoyaltyCustomerByPhone(env, auth.kode, body?.phone ?? body?.no_hp ?? body?.hp ?? '');
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        const cfg = await getLoyaltyConfig(env, auth.kode);
        return json({
          ...res,
          aktif: Boolean(cfg.aktif),
          nominal_per_unit: cfg.nominal_per_unit,
          poin_per_nominal: cfg.poin_per_nominal,
          nilai_tukar_sen: cfg.nilai_tukar_sen,
          min_tukar_poin: cfg.min_tukar_poin,
        });
      }
      if (path === '/api/payment/create-dynamic' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const auth = await verifyShopOrKatalog(request, env, body, ['bos', 'kasir', 'pelayan']);
        if (!auth.ok) return json({ ok: false, ...(auth.code ? { code: auth.code } : {}), error: auth.error }, auth.status);
        const mejaToken = getMejaTokenFromRequest(request, body);
        const res = await createDynamicPayment(env, {
          kedai: auth.kode,
          meja: body?.meja || '',
          orderIds: body?.orderIds || body?.order_ids || [],
          mejaToken,
          originUrl: url.origin,
          method: body?.method || body?.payment_method || '',
          bankCode: body?.bank_code || body?.bankCode || '',
          isKiosk: Boolean(auth.isKiosk),
          ctx,
        });
        if (!res.ok) return json({ ok: false, ...(res.code ? { code: res.code } : {}), error: res.error, payment_ref: res.payment_ref || '', tx_status: res.tx_status || '' }, res.status || 400);
        return json(res);
      }
      if (path === '/api/payment/check-dynamic' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const mejaToken = getMejaTokenFromRequest(request, body);
        const res = await checkDynamicPayment(env, {
          paymentRef: body?.payment_ref || body?.paymentRef || '',
          mejaToken,
          ctx,
        });
        if (!res.ok) return json({ ok: false, error: res.error }, res.status || 400);
        return json(res);
      }

      // WEBHOOK PEMBAYARAN (satu alamat untuk semua warung: gateway sendiri KMP-* dan jalur cadangan lama)
      if (path === '/api/webhook/payment' && method === 'POST') {
        let body = {};
        const ct = String(request.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/x-www-form-urlencoded')) {
          try {
            const rawText = await request.text();
            const usp = new URLSearchParams(rawText);
            for (const [k, v] of usp.entries()) body[k] = v;
          } catch (_) {}
        } else {
          try { body = await request.json(); } catch (_) {}
        }

        // Jalur BYO Gateway (Billplz / ToyyibPay / Midtrans / Xendit) berdasarkan payment_ref yang mengandung identitas kedai
        const detected = detectGatewayPayloadRef(body, request.headers);
        if (detected && env.DB) {
          const gwRes = await processGatewayWebhook(env, ctx, {
            payload: body,
            headers: request.headers,
            paymentRef: detected.paymentRef,
            hintedProvider: detected.hintedProvider,
          });
          return json(gwRes, gwRes.status || (gwRes.ok ? 200 : 400));
        }

        const webhookSecret = env.PAYMENT_WEBHOOK_SECRET || '';
        if (!webhookSecret || !env.DB) return friendlySvcErr('PAYMENT_WEBHOOK_SECRET dan DB belum diset di environment server.');
        const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const providedSecret = String(request.headers.get('x-webhook-secret') || request.headers.get('x-callback-token') || bearer || '').trim();
        if (!providedSecret || !(await safeEqual(providedSecret, webhookSecret))) return json({ ok: false, error: 'Unauthorized webhook signature' }, 401);
        const rawStatus = String(body.status_pembayaran || body.transaction_status || body.status || '').toLowerCase();
        const isPaid = ['paid', 'settlement', 'capture', 'success', 'lunas'].includes(rawStatus);
        if (!isPaid) return json({ ok: true, ignored: true, reason: 'Status belum lunas: ' + (rawStatus || 'unknown') });
        let targetRows = [];
        if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
          const cleanIds = Array.from(new Set(body.orderIds.map((rawId) => String(rawId || '').trim()).filter(Boolean)));
          const foundMap = await getD1RowsByIds(env, 'orders', cleanIds);
          for (const oid of cleanIds) {
            targetRows.push(foundMap.get(oid) || { id: oid, $id: oid });
          }
        } else if (body.kode_warung && body.meja) {
          const kode = String(body.kode_warung).trim().toUpperCase();
          const meja = String(body.meja).trim();
          targetRows = await d1All(env, 'orders', 'SELECT * FROM orders WHERE kedai = ? AND meja = ? AND status = ? LIMIT 100', [kode, meja, 'tunggu']);
        } else {
          return json({ ok: false, error: 'Kirim orderIds[] atau kode_warung + meja' }, 400);
        }
        const promotedIds = [];
        const paymentRef = String(body.payment_ref || body.order_id || body.external_id || 'GATEWAY').slice(0, 40);
        const now = new Date().toISOString();
        const promotedByKode = new Map();
        const validRows = [];
        const updStmts = [];
        const whMethodByKode = new Map();
        const getWhNonTunai = async (k) => {
          const ck = String(k || '').trim().toUpperCase();
          if (!ck) return 'QRIS';
          if (whMethodByKode.has(ck)) return whMethodByKode.get(ck);
          const nInfo = await getShopNegara(env, ck);
          const m = getMetodeNonTunaiForNegara(nInfo && nInfo.negara) || 'QRIS';
          whMethodByKode.set(ck, m);
          return m;
        };
        const rowsByKodeWh = new Map();
        for (const row of targetRows) {
          const rowId = row.id || row.$id;
          if (!rowId) continue;
          const rowKode = String(row.kedai || body.kode_warung || '').trim().toUpperCase();
          if (!rowKode) continue;
          if (!rowsByKodeWh.has(rowKode)) rowsByKodeWh.set(rowKode, []);
          rowsByKodeWh.get(rowKode).push(row);
        }
        const antrianByOrderIdWh = new Map();
        for (const [rKode, rList] of rowsByKodeWh.entries()) {
          const menungguList = rList.filter((r) => String(r.status || '').toLowerCase() === 'tunggu');
          if (!menungguList.length) continue;
          const assignedMap = await assignNoAntrianForOrders(env, rKode, menungguList);
          for (const [oid, noVal] of assignedMap.entries()) {
            antrianByOrderIdWh.set(oid, noVal);
          }
        }
        for (const row of targetRows) {
          const rowId = row.id || row.$id;
          if (!rowId) continue;
          const rowKode = String(row.kedai || body.kode_warung || '').trim().toUpperCase();
          const rowBayar = await getWhNonTunai(rowKode);
          const assignedNo = String(row.no_antrian || antrianByOrderIdWh.get(String(rowId)) || '').trim();
          let nextItems = row.items;
          if (typeof row.items === 'string' && row.items.trim().startsWith('{')) {
            try { const meta = JSON.parse(row.items); meta.pay = 'LUNAS:' + paymentRef; nextItems = JSON.stringify(meta); } catch (_) {}
          }
          validRows.push({ ...row, _whBayar: rowBayar, _whNoAntrian: assignedNo });
          updStmts.push(
            (typeof nextItems === 'string' && nextItems.length <= 255)
              ? env.DB.prepare("UPDATE orders SET status = ?, bayar = ?, items = ?, no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END, updated_at = ? WHERE id = ? AND status = 'tunggu'").bind('baru', rowBayar, nextItems, assignedNo, now, rowId)
              : env.DB.prepare("UPDATE orders SET status = ?, bayar = ?, no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END, updated_at = ? WHERE id = ? AND status = 'tunggu'").bind('baru', rowBayar, assignedNo, now, rowId)
          );
        }
        const updResults = updStmts.length ? await env.DB.batch(updStmts) : [];
        for (let i = 0; i < validRows.length; i++) {
          const row = validRows[i];
          const rowId = row.id || row.$id;
          const prevStatus = String(row.status || '').toLowerCase();
          const res = updResults[i];
          if (res && (!res.meta || res.meta.changes > 0)) {
            promotedIds.push(rowId);
            const rowKode = String(row.kedai || body.kode_warung || '').trim().toUpperCase();
            if (rowKode) {
              if (prevStatus === 'tunggu') {
                if (!promotedByKode.has(rowKode)) promotedByKode.set(rowKode, []);
                promotedByKode.get(rowKode).push(row);
              }
              broadcastToKedai(env, ctx, rowKode, 'order_updated', { id: rowId, status: 'baru', bayar: row._whBayar, no_antrian: row._whNoAntrian || '' }, ALL_SHOP_ROLES);
              broadcastLayarQueueUpdate(env, ctx, rowKode, row._whNoAntrian || row.no_antrian || '');
            }
          }
        }
        // Potong stok untuk pesanan tunggu yang naik ke baru lewat webhook pembayaran
        for (const [kKode, kRows] of promotedByKode.entries()) {
          const whAuth = { ok: true, kode: kKode, role: 'bos', actorNama: 'WEBHOOK_BAYAR' };
          const plan = await buildVerifikasiOrdersPlan(env, whAuth, kRows, {
            paksa: true,
            allowNegative: true,
            isWebhookBayar: true,
            allowSoldOut: true,
            sebabPrefix: 'Webhook bayar',
            actorOverride: { oleh_role: 'sistem', oleh_nama: 'WEBHOOK_BAYAR' },
            now,
          });
          if (plan.ok && plan.stmts.length) {
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                await env.DB.batch(plan.stmts);
                break;
              } catch (bErr) {
                if (attempt === 0 && isCheckConstraintError(bErr)) {
                  const migrated = await ensureMenusAllowNegativeStok(env);
                  if (migrated) continue;
                }
                throw bErr;
              }
            }
            if (plan.updatedMenus && plan.updatedMenus.length) {
              await broadcastMenuUpdates(env, ctx, kKode, plan.updatedMenus, { preloaded: plan.preloaded });
            }
          }
          try {
            const whMutStmts = [];
            for (const wRow of kRows) {
              const wAmtSen = Math.round((Number(wRow.total) || 0) * 100);
              if (wAmtSen <= 0) continue;
              const ms = await buildOrderSaleMutasiStmts(env, {
                kedai: kKode,
                orderId: wRow.id || wRow.$id,
                totalSen: wAmtSen,
                bayar: wRow._whBayar || await getWhNonTunai(kKode),
                keterangan: `Webhook QR ${wRow.meja || ''} ${wRow.menu || ''}`.trim(),
                olehNama: 'WEBHOOK_BAYAR',
                mataUang: String(wRow.mata_uang || '').trim().toUpperCase(),
                now,
              });
              whMutStmts.push(...ms);
            }
            if (whMutStmts.length) await env.DB.batch(whMutStmts);
          } catch (mErr) {
            console.warn('webhook akun_mutasi gagal:', mErr && mErr.message);
          }
        }
        return json({ ok: true, promotedCount: promotedIds.length, orderIds: promotedIds });
      }

      // ABSENSI STAF (/api/absen/*)
      if (path === '/api/absen/masuk' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAbsenMasuk(request, env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/absen/pulang' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAbsenPulang(request, env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/absen/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAbsenList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/absen/koreksi' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAbsenKoreksi(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      // JADWAL STAF (/api/jadwal/*)
      if (path === '/api/jadwal/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleJadwalList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/jadwal/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleJadwalSave(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/jadwal/hari-ini' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir', 'pelayan', 'dapur']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleJadwalHariIni(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      // KOMISI STAF (/api/komisi/*) - khusus BOS
      if (path === '/api/komisi/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleKomisiList(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/komisi/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleKomisiSave(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/komisi/rekap' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleKomisiRekap(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      // SUPPLIER & PEMBELIAN BAHAN (/api/supplier/*, /api/pembelian/*) - khusus BOS
      if (path === '/api/supplier/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleSupplierList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/supplier/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleSupplierSave(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/supplier/toggle' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleSupplierToggle(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/pembelian/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handlePembelianList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/pembelian/simpan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handlePembelianSimpan(env, ctx, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/pembelian/batal' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handlePembelianBatal(env, ctx, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/pembelian/bayar' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handlePembelianBayar(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/pembelian/bayar-batal' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handlePembelianBayarBatal(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/hutang/ringkasan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleHutangRingkasan(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      // AKUN UANG & MUTASI (Paket 4 nomor 8 tahap 1 — khusus BOS)
      if (path === '/api/akun/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAkunList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/akun/save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAkunSave(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/akun/toggle' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAkunToggle(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/akun/mutasi' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAkunMutasiList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/akun/mutasi-edit' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = handleAkunMutasiEditBlocked();
        return json(res, res.status || 403);
      }
      if (path === '/api/akun/transfer' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAkunTransfer(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/akun/transfer-batal' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleAkunTransferBatal(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      // BIAYA & LAPORAN KEUANGAN (Paket 4 nomor 8 tahap 2 — khusus BOS)
      if (path === '/api/biaya/kategori-list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleBiayaKategoriList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/biaya/kategori-save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleBiayaKategoriSave(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/biaya/list' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleBiayaList(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/biaya/simpan' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleBiayaSimpan(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/biaya/batal' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleBiayaBatal(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/laporan/laba-rugi' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'laporan', 'Laporan Lanjutan', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleLaporanLabaRugi(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/laporan/arus-kas' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'laporan', 'Laporan Lanjutan', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleLaporanArusKas(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      // KESIAPAN E-INVOICE (Nomor 2 — tanpa sambung API LHDN/Coretax dulu)
      if (path === '/api/einvoice/config-get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ALL_SHOP_ROLES);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleEinvoiceConfigGet(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/config-save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleEinvoiceConfigSave(env, auth, body);
        if (res.ok) broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix: 'einvoice_pajak' }, ALL_SHOP_ROLES);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/tandai' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos', 'kasir']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleEinvoiceTandai(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/rekap' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleEinvoiceRekap(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/rekap-csv' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'laporan', 'Laporan Lanjutan', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleEinvoiceRekapCsv(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/reminder' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleEinvoiceReminder(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/export-template-csv' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const [tzCheck, negCheck] = await Promise.all([
          getShopTimezone(env, auth.kode),
          getShopNegara(env, auth.kode),
        ]);
        const isIdTpl = negCheck.negara === 'ID';
        const gate = await requireAddonFeature(env, auth.kode, isIdTpl ? 'efaktur' : 'myinvois', isIdTpl ? 'e-Faktur' : 'MyInvois', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleEinvoiceExportTemplateCsv(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/export-coretax-xml' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'efaktur', 'e-Faktur', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleEinvoiceExportCoretaxXml(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/myinvois-config-get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'myinvois', 'MyInvois', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleMyInvoisConfigGet(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/myinvois-config-save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const negaraInfo = await getShopNegara(env, auth.kode);
        if (negaraInfo.negara !== 'MY') {
          return json({ ok: false, code: 'EINVOICE_NEGARA_MISMATCH', error: 'Konfigurasi API MyInvois hanya untuk toko Malaysia (MY).' }, 400);
        }
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'myinvois', 'MyInvois', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleMyInvoisConfigSave(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/myinvois-send' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const negaraInfo = await getShopNegara(env, auth.kode);
        if (negaraInfo.negara !== 'MY') {
          return json({ ok: false, code: 'EINVOICE_NEGARA_MISMATCH', error: 'Pengiriman API MyInvois hanya tersedia untuk toko Malaysia (MY).' }, 400);
        }
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'myinvois', 'MyInvois', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleMyInvoisSend(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/einvoice/myinvois-submissions' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const tzCheck = await getShopTimezone(env, auth.kode);
        const gate = await requireAddonFeature(env, auth.kode, 'myinvois', 'MyInvois', tzCheck);
        if (!gate.ok) return json(gate, gate.status);
        const res = await handleMyInvoisListSubmissions(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/saluran/config-get' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ALL_SHOP_ROLES);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleSaluranConfigGet(env, auth);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/saluran/config-save' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleSaluranConfigSave(env, auth, body);
        if (res.ok) broadcastToKedai(env, ctx, auth.kode, 'setting_changed', { keyPrefix: 'saluran_cfg' }, ALL_SHOP_ROLES);
        return json(res, res.status || (res.ok ? 200 : 400));
      }
      if (path === '/api/saluran/rekap' && method === 'POST') {
        if (!env.DB) return friendlySvcErr('Database D1 (DB) belum di-bind di environment server.');
        let body = {}; try { body = await request.json(); } catch (_) {}
        const cleanKode = String(body?.kode_warung || body?.kode || body?.kedai || '').trim().toUpperCase();
        const auth = await verifyShopSession(request, env, cleanKode, ['bos']);
        if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
        const res = await handleSaluranRekap(env, auth, body);
        return json(res, res.status || (res.ok ? 200 : 400));
      }

      return friendlyNotFound();
    } catch (err) {
      const status = Number(err?.status) || 500;
      const safeErrMsg = sanitizeErrorMessage(err?.message || String(err || 'Server error'), getRedactSecretsFromEnv(env));
      if (status >= 500) {
        const task = handleUnhandledErrorSafe(reqForErrLog || request, env, { url, method, path, err });
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(task);
        } else {
          await task;
        }
      }
      const userErrMsg = translateErrorMessage(safeErrMsg, path, 'GENERIC_ERROR', reqLang);
      return json({ ok: false, error: safeErrMsg.includes('[SECRET_REDACTED]') ? (userErrMsg + ' [SECRET_REDACTED]') : userErrMsg }, status);
    }
}

export default {
  async fetch(request, env, ctx) {
    const corsInfo = getAllowedCorsOrigin(request, env);
    const res = await handleWorkerFetch(request, env, ctx, corsInfo);
    return applyCorsHeaders(res, corsInfo);
  },
  async scheduled(event, env, ctx) {
    const cron = String(event?.cron || '').trim();
    ctx.waitUntil(checkAndSendWajibManualReminders(env).catch(() => {}));
    ctx.waitUntil(processAiEvaluationQueue(env, { maxBatch: AI_QUEUE_BATCH_SIZE, maxWaves: 5 }).catch(() => {}));
    ctx.waitUntil(expireOverdueAddons(env, { now: event?.scheduledTime }).catch(() => {}));
    if (cron === GROW_NIGHTLY_CRON) {
      ctx.waitUntil(runGrowNightly(env, { source: 'cron', now: event?.scheduledTime }).catch(() => {}));
      return;
    }
    if (cron === BACKUP_DAILY_CRON) {
      ctx.waitUntil(runBackup(env, { source: 'cron' }).catch(async (err) => {
        const detailObj = {
          date: formatYmdInTz(new Date(), BACKUP_TIMEZONE),
          dailyKey: '',
          source: 'cron',
          error: sanitizeErrorMessage(err?.message || String(err || 'Backup cron exception'), getRedactSecretsFromEnv(env)),
        };
        await Promise.allSettled([
          sendBackupAlertEmail(env, detailObj),
          sendBackupAlertTelegram(env, detailObj),
        ]);
      }));
    }
  }
};
