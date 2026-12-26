// worker/einvoice-myinvois.mjs - Adapter LHDN MyInvois Malaysia (OAuth + Submit v1.0)
// CATATAN PENTING: Tanda tangan digital dokumen MyInvois v1.1 (sertifikat X.509 .p12/.pfx dari CA berlisensi
// Malaysia di dalam UBLExtensions) TIDAK dapat dibuat dari kode ini karena tidak ada sertifikat privat CA
// di environment server. Pengiriman memakai struktur UBL 2.1 v1.0 tanpa tanda tangan palsu.
import { bytesToHex, makeRowIdSafe, parseJsonSafe, isDuplicateConstraintError } from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import { encryptGatewaySecret, decryptGatewaySecret } from './gateway.mjs';
import { getShopNegara, getShopTimezone } from './toko.mjs';
import { requireAddonFeature } from './lisensi.mjs';

const MYINVOIS_ENDPOINTS = Object.freeze({
  sandbox: {
    api: 'https://preprod-api.myinvois.hasil.gov.my',
    portal: 'https://preprod.myinvois.hasil.gov.my',
  },
  production: {
    api: 'https://api.myinvois.hasil.gov.my',
    portal: 'https://myinvois.hasil.gov.my',
  },
});

const MYINVOIS_DIGITAL_SIGNATURE_NOTE = 'Tanda tangan digital dokumen MyInvois v1.1 (sertifikat X.509 .p12/.pfx dari CA berlisensi Malaysia + UBLExtensions) belum dapat dibuat dari kode ini karena sertifikat privat CA pemilik tidak tersedia. Adapter saat ini hanya menyiapkan struktur UBL 2.1 v1.0 tanpa tanda tangan digital; untuk validasi produksi v1.1 diperlukan modul penandatanganan sertifikat CA resmi.';

const _myinvoisTablesReady = new WeakSet();

function getMyInvoisUrls(mode) {
  return String(mode || '').trim().toLowerCase() === 'production'
    ? MYINVOIS_ENDPOINTS.production
    : MYINVOIS_ENDPOINTS.sandbox;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function sha256Hex(text) {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text || '')));
  return bytesToHex(new Uint8Array(digest));
}

function sanitizeMyInvoisError(err, secrets = []) {
  let msg = String((err && err.message) || err || 'Gagal menghubungi MyInvois.').trim();
  for (const s of secrets) {
    const clean = String(s || '').trim();
    if (clean && clean.length >= 4) {
      msg = msg.split(clean).join('[REDACTED]');
    }
  }
  msg = msg.replace(/\bBearer\s+[A-Za-z0-9+/=._-]+/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/\bBasic\s+[A-Za-z0-9+/=._-]+/gi, 'Basic [REDACTED]');
  return msg.slice(0, 240) || 'Gagal menghubungi MyInvois.';
}

// Validasi format murni (bukan cek ke server pajak)
function validateMalaysiaTin(raw) {
  const clean = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return { ok: true, value: '', empty: true };
  // Format resmi LHDN Malaysia: awalan huruf resmi diikuti 10-12 digit (mis. C12345678900, IG12345678090)
  if (!/^(IG|CS|FA|PT|TA|TC|TN|TR|TP|LE|C|D|E|F|J)\d{10,12}$/.test(clean)) {
    return {
      ok: false,
      value: clean,
      code: 'INVALID_MY_TIN',
      error: 'Format TIN Malaysia tidak sah. Contoh: C12345678900 atau IG12345678090.',
    };
  }
  return { ok: true, value: clean, empty: false };
}

function validateIndonesiaNpwp(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return { ok: true, value: '', empty: true };
  if (!/^[\d.\-\s]+$/.test(clean)) {
    return {
      ok: false,
      value: clean,
      code: 'INVALID_ID_NPWP',
      error: 'Format NPWP Indonesia tidak valid. Gunakan 15 digit (mis. 01.234.567.8-012.000) atau 16 digit.',
    };
  }
  const digits = clean.replace(/\D/g, '');
  if (digits.length !== 15 && digits.length !== 16) {
    return {
      ok: false,
      value: clean,
      code: 'INVALID_ID_NPWP',
      error: 'Format NPWP Indonesia tidak valid. Gunakan 15 digit (mis. 01.234.567.8-012.000) atau 16 digit.',
    };
  }
  return { ok: true, value: clean, digits, empty: false };
}

async function ensureMyInvoisTables(env) {
  if (!env || !env.DB) return;
  if (_myinvoisTablesReady.has(env.DB)) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS einvoice_myinvois_config (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL UNIQUE,
      mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
      client_id_enc TEXT NOT NULL DEFAULT '',
      client_secret_enc TEXT NOT NULL DEFAULT '',
      tin TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_einvoice_myinvois_cfg_kedai ON einvoice_myinvois_config (kedai)`,
    `CREATE TABLE IF NOT EXISTS einvoice_submissions (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      no_struk TEXT NOT NULL,
      order_ids_json TEXT NOT NULL DEFAULT '[]',
      mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'valid', 'failed')),
      uuid TEXT NOT NULL DEFAULT '',
      submission_uid TEXT NOT NULL DEFAULT '',
      long_id TEXT NOT NULL DEFAULT '',
      validation_url TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 0,
      sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (kedai, no_struk)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_einvoice_sub_kedai_status ON einvoice_submissions (kedai, status)`,
  ];
  for (const sql of ddl) {
    await env.DB.prepare(sql).run();
  }
  _myinvoisTablesReady.add(env.DB);
}

async function loadMyInvoisConfigRow(env, kedai) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  if (!cleanKode || !env?.DB) return null;
  await ensureMyInvoisTables(env);
  return await d1First(env, 'einvoice_myinvois_config', 'SELECT * FROM einvoice_myinvois_config WHERE kedai = ? LIMIT 1', [cleanKode]);
}

function formatMyInvoisConfigForBos(row, kedai) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const hasClientId = Boolean(row && String(row.client_id_enc || '').trim());
  const hasClientSecret = Boolean(row && String(row.client_secret_enc || '').trim());
  const tin = row ? String(row.tin || '').trim() : '';
  const tinCheck = validateMalaysiaTin(tin);
  return {
    kedai: cleanKode,
    mode: row && row.mode === 'production' ? 'production' : 'sandbox',
    tin,
    has_client_id: hasClientId,
    has_client_secret: hasClientSecret,
    terkonfigurasi: hasClientId && hasClientSecret && Boolean(tin),
    tin_warning: (!tinCheck.ok && tin) ? tinCheck.error : '',
    signature_required_for_v1_1: true,
    signature_note: MYINVOIS_DIGITAL_SIGNATURE_NOTE,
    updated_at: row ? String(row.updated_at || '') : '',
  };
}

async function getMyInvoisAccessToken({ clientId, clientSecret, mode = 'sandbox' }) {
  const cleanId = String(clientId || '').trim();
  const cleanSecret = String(clientSecret || '').trim();
  if (!cleanId || !cleanSecret) {
    throw new Error('Client ID dan Client Secret MyInvois wajib diisi.');
  }
  const { api } = getMyInvoisUrls(mode);
  const form = new URLSearchParams();
  form.set('client_id', cleanId);
  form.set('client_secret', cleanSecret);
  form.set('grant_type', 'client_credentials');
  form.set('scope', 'InvoicingAPI');

  const res = await fetch(api + '/connect/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || !data || !data.access_token) {
    const errMsg = (data && (data.error_description || data.error || data.message)) || ('MyInvois OAuth HTTP ' + res.status);
    throw new Error(sanitizeMyInvoisError(errMsg, [cleanId, cleanSecret]));
  }
  return {
    accessToken: String(data.access_token),
    expiresIn: Number(data.expires_in) || 3600,
    tokenType: String(data.token_type || 'Bearer'),
  };
}

function buildMyInvoisDocumentJson({
  noStruk,
  issueDate,
  issueTime,
  currency = 'MYR',
  totalSen = 0,
  taxSen = 0,
  taxPercent = 0,
  supplierName = '',
  supplierTin = '',
  supplierBrn = '',
  supplierSst = '',
  buyerName = '',
  buyerTin = '',
  buyerAlamat = '',
  buyerHp = '',
  items = [],
}) {
  const safeTotal = Math.max(0, Math.round(Number(totalSen) || 0));
  const safeTax = Math.max(0, Math.round(Number(taxSen) || 0));
  const exclTaxSen = Math.max(0, safeTotal - safeTax);
  const exclTax = Number((exclTaxSen / 100).toFixed(2));
  const taxAmt = Number((safeTax / 100).toFixed(2));
  const inclTax = Number((safeTotal / 100).toFixed(2));

  const invoiceLines = (Array.isArray(items) && items.length ? items : [{ menu: 'Penjualan', qty: 1, total_sen: exclTaxSen }]).map((it, idx) => {
    const qty = Math.max(1, Number(it.qty) || 1);
    const lineSen = Math.max(0, Math.round(Number(it.total_sen) || 0));
    const lineVal = Number((lineSen / 100).toFixed(2));
    return {
      ID: [{ _: String(idx + 1) }],
      InvoicedQuantity: [{ _: qty, unitCode: 'C62' }],
      LineExtensionAmount: [{ _: lineVal, currencyID: currency }],
      Item: [{
        Description: [{ _: String(it.menu || 'Item').slice(0, 200) }],
      }],
    };
  });

  const supplierPartyIds = [];
  if (supplierTin) supplierPartyIds.push({ ID: [{ _: supplierTin, schemeID: 'TIN' }] });
  if (supplierBrn) supplierPartyIds.push({ ID: [{ _: supplierBrn, schemeID: 'BRN' }] });
  if (supplierSst) supplierPartyIds.push({ ID: [{ _: supplierSst, schemeID: 'SST' }] });

  const buyerPartyIds = [];
  if (buyerTin) buyerPartyIds.push({ ID: [{ _: buyerTin, schemeID: 'TIN' }] });

  return {
    _D: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
    _A: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
    _B: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
    Invoice: [{
      ID: [{ _: String(noStruk || '') }],
      IssueDate: [{ _: String(issueDate || '') }],
      IssueTime: [{ _: String(issueTime || '00:00:00Z') }],
      InvoiceTypeCode: [{ _: '01', listVersionID: '1.0' }],
      DocumentCurrencyCode: [{ _: currency }],
      AccountingSupplierParty: [{
        Party: [{
          PartyIdentification: supplierPartyIds,
          PartyLegalEntity: [{ RegistrationName: [{ _: String(supplierName || 'Kedai') }] }],
        }],
      }],
      AccountingCustomerParty: [{
        Party: [{
          PartyIdentification: buyerPartyIds,
          PostalAddress: buyerAlamat ? [{ AddressLine: [{ Line: [{ _: String(buyerAlamat).slice(0, 200) }] }] }] : [],
          Contact: buyerHp ? [{ Telephone: [{ _: String(buyerHp) }] }] : [],
          PartyLegalEntity: [{ RegistrationName: [{ _: String(buyerName || 'General Public') }] }],
        }],
      }],
      TaxTotal: [{
        TaxAmount: [{ _: taxAmt, currencyID: currency }],
        TaxSubtotal: [{
          TaxableAmount: [{ _: exclTax, currencyID: currency }],
          TaxAmount: [{ _: taxAmt, currencyID: currency }],
          TaxCategory: [{
            ID: [{ _: safeTax > 0 ? '01' : '06' }],
            Percent: [{ _: Number(taxPercent) || 0 }],
            TaxScheme: [{ ID: [{ _: 'OTH', schemeID: 'UN/ECE 5153', schemeAgencyID: '6' }] }],
          }],
        }],
      }],
      LegalMonetaryTotal: [{
        LineExtensionAmount: [{ _: exclTax, currencyID: currency }],
        TaxExclusiveAmount: [{ _: exclTax, currencyID: currency }],
        TaxInclusiveAmount: [{ _: inclTax, currencyID: currency }],
        PayableAmount: [{ _: inclTax, currencyID: currency }],
      }],
      InvoiceLine: invoiceLines,
    }],
  };
}

async function submitMyInvoisDocument({ accessToken, mode = 'sandbox', noStruk, documentObj }) {
  const { api, portal } = getMyInvoisUrls(mode);
  const docStr = JSON.stringify(documentObj);
  const docBytes = new TextEncoder().encode(docStr);
  const documentHash = await sha256Hex(docStr);
  const documentB64 = bytesToBase64(docBytes);

  const res = await fetch(api + '/api/v1.0/documentsubmissions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      documents: [{
        format: 'JSON',
        document: documentB64,
        documentHash,
        codeNumber: String(noStruk || ''),
      }],
    }),
  });

  let data = {};
  try { data = await res.json(); } catch (_) {}
  const rejected = Array.isArray(data && data.rejectedDocuments) ? data.rejectedDocuments[0] : null;
  const accepted = Array.isArray(data && data.acceptedDocuments) ? data.acceptedDocuments[0] : null;

  if (!res.ok || rejected || !accepted || !accepted.uuid) {
    const rejErr = rejected && rejected.error
      ? (rejected.error.message || rejected.error.code || JSON.stringify(rejected.error))
      : '';
    const errMsg = rejErr || (data && (data.error_description || data.message || data.error)) || ('MyInvois Submit HTTP ' + res.status);
    throw new Error(sanitizeMyInvoisError(errMsg, [accessToken]));
  }

  const uuid = String(accepted.uuid || '').trim();
  const submissionUid = String(data.submissionUid || '').trim();
  let status = 'submitted';
  let longId = String(accepted.longId || data.longId || '').trim();
  let validationUrl = String(accepted.validationUrl || data.validationUrl || accepted.qrCodeUrl || '').trim();

  // Best-effort ambil status validasi / longId untuk membentuk tautan validasi resmi
  if (uuid && (!longId || !validationUrl)) {
    try {
      const detRes = await fetch(api + '/api/v1.0/documents/' + encodeURIComponent(uuid) + '/details', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      if (detRes.ok) {
        const det = await detRes.json().catch(() => ({}));
        if (det && String(det.status || '').toLowerCase() === 'valid') status = 'valid';
        if (det && det.longId && !longId) longId = String(det.longId).trim();
        if (det && det.validationUrl && !validationUrl) validationUrl = String(det.validationUrl).trim();
      }
    } catch (_) {}
  }

  if (!validationUrl && uuid && longId) {
    validationUrl = `${portal}/${encodeURIComponent(uuid)}/share/${encodeURIComponent(longId)}`;
  }

  return {
    status,
    uuid,
    submissionUid,
    longId,
    validationUrl,
    signature_version: 'v1.0_unsigned',
  };
}

async function handleMyInvoisConfigGet(env, auth) {
  const tzCheck = await getShopTimezone(env, auth.kode);
  const access = await requireAddonFeature(env, auth.kode, 'myinvois', 'MyInvois', tzCheck);
  if (!access.ok) return access;
  const negaraInfo = await getShopNegara(env, auth.kode);
  const row = await loadMyInvoisConfigRow(env, auth.kode);
  return {
    ok: true,
    status: 200,
    negara: negaraInfo.negara,
    config: formatMyInvoisConfigForBos(row, auth.kode),
  };
}

async function handleMyInvoisConfigSave(env, auth, body = {}) {
  const cleanKode = auth.kode;
  const negaraInfo = await getShopNegara(env, cleanKode);
  if (negaraInfo.negara !== 'MY') {
    return { ok: false, status: 400, code: 'EINVOICE_NEGARA_MISMATCH', error: 'Konfigurasi API MyInvois hanya untuk toko Malaysia (MY).' };
  }
  const tzCheck = await getShopTimezone(env, cleanKode);
  const access = await requireAddonFeature(env, cleanKode, 'myinvois', 'MyInvois', tzCheck);
  if (!access.ok) return access;
  await ensureMyInvoisTables(env);
  const existing = await loadMyInvoisConfigRow(env, cleanKode);
  const mode = String(body.mode || (existing && existing.mode) || 'sandbox').trim().toLowerCase() === 'production'
    ? 'production'
    : 'sandbox';
  const rawTin = body.tin !== undefined ? String(body.tin || '').trim() : (existing ? String(existing.tin || '') : '');
  const tinCheck = validateMalaysiaTin(rawTin);
  if (!tinCheck.ok) {
    return { ok: false, status: 400, error: tinCheck.error, code: tinCheck.code };
  }

  const rawClientId = typeof body.client_id === 'string' ? body.client_id.trim() : '';
  const rawClientSecret = typeof body.client_secret === 'string' ? body.client_secret.trim() : '';
  let clientIdEnc = existing ? String(existing.client_id_enc || '') : '';
  let clientSecretEnc = existing ? String(existing.client_secret_enc || '') : '';
  if (rawClientId) clientIdEnc = await encryptGatewaySecret(env, rawClientId);
  if (rawClientSecret) clientSecretEnc = await encryptGatewaySecret(env, rawClientSecret);

  const now = new Date().toISOString();
  if (existing) {
    await d1Run(
      env,
      'UPDATE einvoice_myinvois_config SET mode = ?, client_id_enc = ?, client_secret_enc = ?, tin = ?, updated_at = ? WHERE kedai = ?',
      [mode, clientIdEnc, clientSecretEnc, tinCheck.value, now, cleanKode]
    );
  } else {
    await d1Run(
      env,
      'INSERT INTO einvoice_myinvois_config (id, kedai, mode, client_id_enc, client_secret_enc, tin, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [makeRowIdSafe(), cleanKode, mode, clientIdEnc, clientSecretEnc, tinCheck.value, now]
    );
  }
  const saved = await loadMyInvoisConfigRow(env, cleanKode);
  return {
    ok: true,
    status: 200,
    negara: negaraInfo.negara,
    config: formatMyInvoisConfigForBos(saved, cleanKode),
  };
}

function formatSubmissionRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    no_struk: r.no_struk,
    mode: r.mode,
    status: r.status,
    uuid: r.uuid || '',
    submission_uid: r.submission_uid || '',
    long_id: r.long_id || '',
    validation_url: r.validation_url || '',
    error_message: r.error_message || '',
    attempts: Number(r.attempts) || 0,
    sent_at: r.sent_at || null,
    updated_at: r.updated_at || '',
  };
}

async function handleMyInvoisListSubmissions(env, auth, body = {}) {
  const tzCheck = await getShopTimezone(env, auth.kode);
  const access = await requireAddonFeature(env, auth.kode, 'myinvois', 'MyInvois', tzCheck);
  if (!access.ok) return access;
  await ensureMyInvoisTables(env);
  const limit = Math.max(1, Math.min(200, Math.floor(Number(body?.limit) || 50)));
  const rows = await d1All(
    env,
    'einvoice_submissions',
    'SELECT * FROM einvoice_submissions WHERE kedai = ? ORDER BY updated_at DESC, created_at DESC LIMIT ?',
    [auth.kode, limit]
  );
  return {
    ok: true,
    status: 200,
    rows: rows.map(formatSubmissionRow),
    signature_note: MYINVOIS_DIGITAL_SIGNATURE_NOTE,
  };
}

async function handleMyInvoisSend(env, auth, body = {}) {
  const cleanKode = auth.kode;
  const negaraInfo = await getShopNegara(env, cleanKode);
  if (negaraInfo.negara !== 'MY') {
    return { ok: false, status: 400, code: 'EINVOICE_NEGARA_MISMATCH', error: 'Pengiriman API MyInvois hanya tersedia untuk toko Malaysia (MY).' };
  }
  const tzCheck = await getShopTimezone(env, cleanKode);
  const access = await requireAddonFeature(env, cleanKode, 'myinvois', 'MyInvois', tzCheck);
  if (!access.ok) return access;
  await ensureMyInvoisTables(env);

  const reqNoStruk = String(body?.no_struk || '').trim();
  const reqOrderId = String(body?.order_id || '').trim();
  if (!reqNoStruk && !reqOrderId) {
    return { ok: false, status: 400, error: 'no_struk atau order_id wajib diisi.' };
  }

  let rows = [];
  if (reqNoStruk) {
    rows = await d1All(env, 'orders', 'SELECT * FROM orders WHERE kedai = ? AND no_struk = ?', [cleanKode, reqNoStruk]);
  } else {
    const first = await d1First(env, 'orders', 'SELECT * FROM orders WHERE kedai = ? AND id = ? LIMIT 1', [cleanKode, reqOrderId]);
    if (first && first.no_struk) {
      rows = await d1All(env, 'orders', 'SELECT * FROM orders WHERE kedai = ? AND no_struk = ?', [cleanKode, first.no_struk]);
    } else if (first) {
      rows = [first];
    }
  }
  if (!rows.length) {
    return { ok: false, status: 404, error: 'Transaksi tidak ditemukan.' };
  }

  // Wajib lunas (status = 'selesai') untuk seluruh baris dalam struk
  const unpaid = rows.find((r) => String(r.status || '').toLowerCase() !== 'selesai');
  if (unpaid) {
    return { ok: false, status: 400, error: 'Hanya transaksi yang sudah lunas (selesai) yang boleh dikirim ke MyInvois.' };
  }

  const noStruk = String(rows[0].no_struk || ('ORD-' + String(rows[0].id || '').slice(0, 8))).trim();
  const orderIds = rows.map((r) => String(r.id));

  // Cek konfigurasi MyInvois
  const cfgRow = await loadMyInvoisConfigRow(env, cleanKode);
  if (!cfgRow || !cfgRow.client_id_enc || !cfgRow.client_secret_enc || !String(cfgRow.tin || '').trim()) {
    return { ok: false, status: 400, error: 'Kredensial MyInvois (Client ID, Client Secret, dan TIN toko) belum lengkap.' };
  }
  const tinCheck = validateMalaysiaTin(cfgRow.tin);
  if (!tinCheck.ok) {
    return { ok: false, status: 400, error: tinCheck.error };
  }

  // Cek & kunci pengiriman agar tidak terkirim dua kali
  const existingSub = await d1First(
    env,
    'einvoice_submissions',
    'SELECT * FROM einvoice_submissions WHERE kedai = ? AND no_struk = ? LIMIT 1',
    [cleanKode, noStruk]
  );
  if (existingSub && (existingSub.status === 'submitted' || existingSub.status === 'valid')) {
    return {
      ok: false,
      status: 409,
      error: 'Transaksi ini sudah pernah dikirim ke MyInvois.',
      submission: formatSubmissionRow(existingSub),
    };
  }
  if (existingSub && existingSub.status === 'pending') {
    return {
      ok: false,
      status: 409,
      error: 'Transaksi ini sedang diproses ke MyInvois.',
      submission: formatSubmissionRow(existingSub),
    };
  }

  const now = new Date().toISOString();
  const mode = cfgRow.mode === 'production' ? 'production' : 'sandbox';
  let subId = '';
  if (existingSub && existingSub.status === 'failed') {
    const claim = await d1Run(
      env,
      "UPDATE einvoice_submissions SET status = 'pending', mode = ?, error_message = '', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'failed'",
      [mode, now, existingSub.id]
    );
    if (claim && claim.meta && claim.meta.changes === 0) {
      return { ok: false, status: 409, error: 'Transaksi sedang diproses atau sudah terkirim.' };
    }
    subId = existingSub.id;
  } else {
    subId = makeRowIdSafe();
    try {
      await d1Run(
        env,
        "INSERT INTO einvoice_submissions (id, kedai, no_struk, order_ids_json, mode, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', 1, ?, ?)",
        [subId, cleanKode, noStruk, JSON.stringify(orderIds), mode, now, now]
      );
    } catch (err) {
      if (isDuplicateConstraintError(err)) {
        return { ok: false, status: 409, error: 'Transaksi ini sudah pernah dikirim atau sedang diproses ke MyInvois.' };
      }
      throw err;
    }
  }

  const clientId = await decryptGatewaySecret(env, cfgRow.client_id_enc);
  const clientSecret = await decryptGatewaySecret(env, cfgRow.client_secret_enc);

  const [licRow, taxRow, tz] = await Promise.all([
    d1First(env, 'licenses', 'SELECT nama_warung FROM licenses WHERE kode_warung = ? LIMIT 1', [cleanKode]).catch(() => null),
    d1First(env, 'settings', 'SELECT value FROM settings WHERE "key" = ? LIMIT 1', ['einvoice_pajak_' + cleanKode]).catch(() => null),
    getShopTimezone(env, cleanKode),
  ]);
  const taxSaved = taxRow && taxRow.value ? parseJsonSafe(taxRow.value, {}) : {};
  const myTax = (taxSaved && taxSaved.my) ? taxSaved.my : {};

  let totalSen = 0;
  let taxSen = 0;
  let taxPercent = 0;
  let buyerObj = {};
  const items = [];
  for (const r of rows) {
    const rTotal = Math.max(0, Math.round((Number(r.total) || 0) * 100));
    const rTax = Math.max(0, Math.round(Number(r.pajak_sen) || 0));
    totalSen += rTotal;
    taxSen += rTax;
    if (!taxPercent && Number(r.pajak_persen) > 0) taxPercent = Number(r.pajak_persen);
    if (!buyerObj.nama && r.einvoice_pembeli_json) {
      const p = parseJsonSafe(r.einvoice_pembeli_json, {});
      if (p && typeof p === 'object') buyerObj = p;
    }
    items.push({ menu: r.menu || 'Item', qty: r.qty || 1, total_sen: Math.max(0, rTotal - rTax) });
  }
  const refTs = String(rows[0].lunas_at || rows[0].created_at || now);
  const issueDate = refTs.slice(0, 10);
  const issueTime = (refTs.includes('T') ? refTs.split('T')[1].slice(0, 8) : '00:00:00') + 'Z';

  let accessToken = '';
  try {
    const tok = await getMyInvoisAccessToken({ clientId, clientSecret, mode });
    accessToken = tok.accessToken;
    const docObj = buildMyInvoisDocumentJson({
      noStruk,
      issueDate,
      issueTime,
      currency: 'MYR',
      totalSen,
      taxSen,
      taxPercent,
      supplierName: (licRow && licRow.nama_warung) || cleanKode,
      supplierTin: tinCheck.value,
      supplierBrn: String(myTax.ssm_brn || ''),
      supplierSst: String(myTax.sst_no || ''),
      buyerName: String(buyerObj.nama || ''),
      buyerTin: String(buyerObj.tax_id || ''),
      buyerAlamat: String(buyerObj.alamat || ''),
      buyerHp: String(buyerObj.hp || ''),
      items,
    });
    const sent = await submitMyInvoisDocument({ accessToken, mode, noStruk, documentObj: docObj });
    const doneNow = new Date().toISOString();
    await d1Run(
      env,
      'UPDATE einvoice_submissions SET status = ?, uuid = ?, submission_uid = ?, long_id = ?, validation_url = ?, error_message = ?, sent_at = ?, updated_at = ? WHERE id = ?',
      [sent.status, sent.uuid, sent.submissionUid, sent.longId, sent.validationUrl, '', doneNow, doneNow, subId]
    );
    const savedSub = await d1First(env, 'einvoice_submissions', 'SELECT * FROM einvoice_submissions WHERE id = ? LIMIT 1', [subId]);
    return {
      ok: true,
      status: 200,
      timezone: tz,
      submission: formatSubmissionRow(savedSub),
      signature_required_for_v1_1: true,
      signature_note: MYINVOIS_DIGITAL_SIGNATURE_NOTE,
    };
  } catch (err) {
    const safeErr = sanitizeMyInvoisError(err, [clientId, clientSecret, accessToken]);
    const failNow = new Date().toISOString();
    await d1Run(
      env,
      "UPDATE einvoice_submissions SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?",
      [safeErr, failNow, subId]
    );
    const failedSub = await d1First(env, 'einvoice_submissions', 'SELECT * FROM einvoice_submissions WHERE id = ? LIMIT 1', [subId]);
    return {
      ok: false,
      status: 502,
      error: 'Gagal mengirim ke MyInvois: ' + safeErr,
      submission: formatSubmissionRow(failedSub),
    };
  }
}

export {
  MYINVOIS_ENDPOINTS,
  MYINVOIS_DIGITAL_SIGNATURE_NOTE,
  getMyInvoisUrls,
  validateMalaysiaTin,
  validateIndonesiaNpwp,
  ensureMyInvoisTables,
  loadMyInvoisConfigRow,
  formatMyInvoisConfigForBos,
  getMyInvoisAccessToken,
  buildMyInvoisDocumentJson,
  submitMyInvoisDocument,
  handleMyInvoisConfigGet,
  handleMyInvoisConfigSave,
  handleMyInvoisListSubmissions,
  handleMyInvoisSend,
};
