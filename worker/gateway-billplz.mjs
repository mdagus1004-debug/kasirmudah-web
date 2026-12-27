// worker/gateway-billplz.mjs - Adapter Billplz v3 (Malaysia, model checkout_url)
import { bytesToHex } from './helpers.mjs';
import { safeEqual } from './auth.mjs';

const BILLPLZ_BASE_URL = {
  sandbox: 'https://www.billplz-sandbox.com/api/v3',
  production: 'https://www.billplz.com/api/v3',
};

function getBaseUrl(mode) {
  return String(mode || '').toLowerCase() === 'production'
    ? BILLPLZ_BASE_URL.production
    : BILLPLZ_BASE_URL.sandbox;
}

function getV4BaseUrl(mode) {
  return getBaseUrl(mode).replace(/\/api\/v3$/, '/api/v4');
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret || '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message || '')));
  return bytesToHex(new Uint8Array(sig));
}

function buildBillplzSignatureSource(payload) {
  const entries = [];
  if (!payload || typeof payload !== 'object') return '';
  for (const [k, v] of Object.entries(payload)) {
    if (k === 'x_signature') continue;
    if (v === undefined || v === null) continue;
    if (typeof v === 'object') continue;
    entries.push([k, String(v)]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return entries.map(([k, v]) => k + v).join('|');
}

async function createCharge({
  apiKey,
  mode,
  extra,
  paymentRef,
  amountSen,
  expiryMinutes = 15,
  expiresAt,
  description,
  customerName,
  customerEmail,
  callbackUrl,
  redirectUrl,
}) {
  const collectionId = String((extra && extra.collection_id) || '').trim();
  if (!apiKey) throw new Error('API key Billplz belum dikonfigurasi.');
  if (!collectionId) throw new Error('collection_id Billplz wajib diisi.');
  const dueAt = String(expiresAt || '').trim()
    || new Date(Date.now() + Math.max(1, Math.min(60, Math.floor(Number(expiryMinutes) || 15))) * 60 * 1000).toISOString();
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  const body = {
    collection_id: collectionId,
    email: String(customerEmail || 'pelanggan@kasirmudah.app').trim(),
    name: String(customerName || 'Pelanggan').trim().slice(0, 80),
    amount: Math.round(Number(amountSen) || 0),
    due_at: dueAt,
    callback_url: String(callbackUrl || ''),
    redirect_url: String(redirectUrl || callbackUrl || ''),
    description: String(description || ('Pesanan ' + paymentRef)).slice(0, 190),
    reference_1_label: 'Ref',
    reference_1: String(paymentRef || '').slice(0, 120),
  };
  const res = await fetch(getBaseUrl(mode) + '/bills', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || !data || !data.url) {
    const errMsg = (data && data.error && (data.error.message || JSON.stringify(data.error))) || ('Billplz HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }
  return {
    provider: 'billplz',
    flow: 'checkout_url',
    providerTxId: String(data.id || ''),
    checkoutUrl: String(data.url || ''),
    qrString: '',
    qrUrl: '',
  };
}

const BILLPLZ_FPX_BANKS = Object.freeze({
  maybank: { code: 'MB2U0227', name: 'Maybank' },
  cimb: { code: 'BCBB0235', name: 'CIMB' },
  publicbank: { code: 'PBB0233', name: 'Public Bank' },
  rhb: { code: 'RHB0218', name: 'RHB' },
  hongleong: { code: 'HLB0224', name: 'Hong Leong' },
  ambank: { code: 'AMBB0209', name: 'AmBank' },
});

async function fetchActiveFpxBanks({ apiKey, mode }) {
  if (!apiKey) {
    return { ok: false, bypassSupported: false, activeBanks: [], activeBankCodes: [], error: 'API key Billplz belum dikonfigurasi.' };
  }
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  let res;
  try {
    res = await fetch(getV4BaseUrl(mode) + '/payment_gateways', {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
    });
  } catch (err) {
    return { ok: false, bypassSupported: false, activeBanks: [], activeBankCodes: [], error: String((err && err.message) || err || 'Gagal cek payment_gateways Billplz.') };
  }
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || !data || !Array.isArray(data.payment_gateways)) {
    return {
      ok: false,
      bypassSupported: false,
      activeBanks: [],
      activeBankCodes: [],
      error: (data && data.error && (data.error.message || JSON.stringify(data.error))) || ('Billplz payment_gateways HTTP ' + res.status),
    };
  }
  const activeGatewayCodes = new Set();
  for (const gw of data.payment_gateways) {
    if (!gw || typeof gw !== 'object') continue;
    const cat = String(gw.category || '').trim().toLowerCase();
    const isActive = gw.active === true;
    const isAvailable = !(gw.extras && gw.extras.available === false);
    const code = String(gw.code || '').trim().toUpperCase();
    if (isActive && isAvailable && code && (!cat || cat === 'fpx')) {
      activeGatewayCodes.add(code);
    }
  }
  const activeBanks = Object.entries(BILLPLZ_FPX_BANKS)
    .filter(([, info]) => activeGatewayCodes.has(String(info.code || '').toUpperCase()))
    .map(([key, info]) => ({ code: key, bank_code: info.code, name: info.name }));
  return {
    ok: true,
    bypassSupported: activeBanks.length > 0,
    activeBanks,
    activeBankCodes: activeBanks.map((b) => b.code),
    rawActiveCount: activeGatewayCodes.size,
  };
}

async function createFpxCharge({
  apiKey,
  mode,
  extra,
  paymentRef,
  amountSen,
  bankCode,
  expiryMinutes = 15,
  expiresAt,
  description,
  customerName,
  customerEmail,
  callbackUrl,
  redirectUrl,
}) {
  const collectionId = String((extra && extra.collection_id) || '').trim();
  if (!apiKey) throw new Error('API key Billplz belum dikonfigurasi.');
  if (!collectionId) throw new Error('collection_id Billplz wajib diisi.');
  const bankKey = String(bankCode || '').trim().toLowerCase();
  const bankInfo = BILLPLZ_FPX_BANKS[bankKey];
  if (!bankInfo) {
    throw new Error('Bank FPX Billplz tidak didukung: ' + bankKey);
  }
  const gwCheck = await fetchActiveFpxBanks({ apiKey, mode });
  const bypassActive = Boolean(gwCheck.ok && gwCheck.activeBanks.length > 0);
  if (gwCheck.ok && gwCheck.activeBanks.length > 0 && !gwCheck.activeBankCodes.includes(bankKey)) {
    const activeNames = gwCheck.activeBanks.map((b) => b.name).join(', ');
    const err = new Error('Bank FPX ' + bankInfo.name + ' tidak aktif di akun Billplz merchant. Bank aktif: ' + activeNames + '.');
    err.code = 'BILLPLZ_BANK_INACTIVE';
    err.status = 400;
    err.activeBanks = gwCheck.activeBanks;
    throw err;
  }
  const dueAt = String(expiresAt || '').trim()
    || new Date(Date.now() + Math.max(1, Math.min(60, Math.floor(Number(expiryMinutes) || 15))) * 60 * 1000).toISOString();
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  const body = {
    collection_id: collectionId,
    email: String(customerEmail || 'pelanggan@kasirmudah.app').trim(),
    name: String(customerName || 'Pelanggan').trim().slice(0, 80),
    amount: Math.round(Number(amountSen) || 0),
    due_at: dueAt,
    callback_url: String(callbackUrl || ''),
    redirect_url: String(redirectUrl || callbackUrl || ''),
    description: String(description || ('Pesanan ' + paymentRef)).slice(0, 190),
  };
  if (bypassActive) {
    body.reference_1_label = 'Bank Code';
    body.reference_1 = bankInfo.code;
    body.reference_2_label = 'Ref';
    body.reference_2 = String(paymentRef || '').slice(0, 120);
  } else {
    body.reference_1_label = 'Ref';
    body.reference_1 = String(paymentRef || '').slice(0, 120);
  }
  const res = await fetch(getBaseUrl(mode) + '/bills', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || !data || !data.url) {
    const errMsg = (data && data.error && (data.error.message || JSON.stringify(data.error))) || ('Billplz FPX HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }
  const fpxUrl = bypassActive
    ? (String(data.url) + (String(data.url).includes('?') ? '&' : '?') + 'auto_submit=true')
    : String(data.url);
  return {
    provider: 'billplz',
    flow: 'fpx',
    paymentMethod: 'fpx',
    bankCode: bankKey,
    bankName: bankInfo.name,
    vaNumber: '',
    providerTxId: String(data.id || ''),
    checkoutUrl: fpxUrl,
    qrString: '',
    qrUrl: '',
    bankSelectionOnGateway: !bypassActive,
    checkoutNote: bypassActive
      ? ''
      : ('Fitur pilih bank otomatis tidak aktif di akun Billplz ini. Silakan pilih bank ' + bankInfo.name + ' di halaman pembayaran Billplz.'),
    activeFpxBanks: bypassActive ? gwCheck.activeBanks : [],
  };
}

function extractPaymentRef(payload, headers) {
  if (!payload || typeof payload !== 'object') return '';
  const ref1Label = String(payload.reference_1_label || '').trim().toLowerCase();
  const ref1 = String(payload.reference_1 || '').trim();
  const ref2 = String(payload.reference_2 || '').trim();
  const fromBody = (ref1Label === 'bank code' && ref2)
    ? ref2
    : String((ref1 && !Object.values(BILLPLZ_FPX_BANKS).some((b) => b.code === ref1)) ? ref1 : (ref2 || payload.payment_ref || '')).trim();
  if (fromBody) return fromBody;
  if (headers && typeof headers.get === 'function') {
    return String(headers.get('x-payment-ref') || '').trim();
  }
  return '';
}

async function verifyWebhook({ payload, webhookSecret, headers }) {
  if (!webhookSecret) return { ok: false, error: 'X-Signature key Billplz kedai belum dikonfigurasi.' };
  const provided = String(
    (payload && payload.x_signature) ||
    (headers && typeof headers.get === 'function' ? headers.get('x-signature') : '') ||
    ''
  ).trim().toLowerCase();
  if (!provided) return { ok: false, error: 'Signature Billplz tidak ditemukan.' };
  const source = buildBillplzSignatureSource(payload);
  const expected = (await hmacSha256Hex(webhookSecret, source)).toLowerCase();
  const match = await safeEqual(provided, expected);
  if (!match) return { ok: false, error: 'Signature Billplz tidak valid.' };
  return { ok: true };
}

function parseBillplzAmountToSen(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload.amount !== undefined && payload.amount !== null ? String(payload.amount).trim() : '';
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  return num;
}

function parseWebhookEvent(payload) {
  const paymentRef = extractPaymentRef(payload, null);
  const providerTxId = String((payload && payload.id) || '').trim();
  const paidRaw = payload && payload.paid;
  const isPaidFlag = paidRaw === true || String(paidRaw || '').toLowerCase() === 'true';
  const state = String((payload && payload.state) || '').trim().toLowerCase();
  const amountSen = parseBillplzAmountToSen(payload);
  let status = 'pending';
  if (isPaidFlag || state === 'paid') status = 'paid';
  else if (state === 'refund' || state === 'refunded') status = 'refund';
  else if (state === 'deleted') status = 'failed';
  // state === 'due' berarti belum dibayar / masih menunggu jatuh tempo -> tetap 'menunggu' (diabaikan)
  const eventKey = 'billplz:' + paymentRef + ':' + (providerTxId || 'na') + ':' + status;
  return {
    provider: 'billplz',
    paymentRef,
    providerTxId,
    status,
    amountSen,
    rawState: state,
    eventKey,
  };
}

async function fetchStatus({ apiKey, mode, providerTxId }) {
  const billId = String(providerTxId || '').trim();
  if (!apiKey || !billId) return null;
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  const res = await fetch(getBaseUrl(mode) + '/bills/' + encodeURIComponent(billId), {
    method: 'GET',
    headers: { Authorization: authHeader, Accept: 'application/json' },
  });
  if (!res.ok) return null;
  let data = null;
  try { data = await res.json(); } catch (_) { return null; }
  if (!data || typeof data !== 'object') return null;
  return parseWebhookEvent(data);
}

export {
  BILLPLZ_FPX_BANKS,
  getV4BaseUrl,
  fetchActiveFpxBanks,
  buildBillplzSignatureSource,
  parseBillplzAmountToSen,
  createCharge,
  createFpxCharge,
  extractPaymentRef,
  verifyWebhook,
  parseWebhookEvent,
  fetchStatus,
};
