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

function extractPaymentRef(payload, headers) {
  if (!payload || typeof payload !== 'object') return '';
  const fromBody = String(payload.reference_1 || payload.payment_ref || '').trim();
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
  // state === 'due' berarti belum dibayar / masih menunggu jatuh tempo -> tetap 'pending' (diabaikan)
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
  buildBillplzSignatureSource,
  parseBillplzAmountToSen,
  createCharge,
  extractPaymentRef,
  verifyWebhook,
  parseWebhookEvent,
  fetchStatus,
};
