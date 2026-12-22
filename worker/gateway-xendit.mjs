// worker/gateway-xendit.mjs - Adapter Xendit Invoices API (Indonesia, model checkout_url)
import { safeEqual } from './auth.mjs';

const XENDIT_BASE_URL = 'https://api.xendit.co/v2';

function getBaseUrl() {
  // Xendit membedakan sandbox (development) vs production lewat awalan API key:
  // xnd_development_... vs xnd_production_... pada endpoint yang sama.
  return XENDIT_BASE_URL;
}

async function createCharge({
  apiKey,
  mode,
  paymentRef,
  amountSen,
  expiryMinutes = 15,
  description,
  customerName,
  redirectUrl,
}) {
  const secretKey = String(apiKey || '').trim();
  if (!secretKey) throw new Error('Secret API Key Xendit belum dikonfigurasi.');
  const isProdMode = String(mode || '').toLowerCase() === 'production';
  if (isProdMode && /^xnd_development_/i.test(secretKey)) {
    throw new Error('Mode Production tidak boleh memakai API Key development Xendit.');
  }
  const amountIdr = Math.round(Number(amountSen) / 100);
  if (!Number.isFinite(amountIdr) || amountIdr <= 0) {
    throw new Error('Nominal pembayaran Xendit tidak valid.');
  }

  const durationSec = Math.max(60, Math.min(86400, Math.floor(Number(expiryMinutes) || 15) * 60));
  const authHeader = 'Basic ' + btoa(secretKey + ':');
  const body = {
    external_id: String(paymentRef || '').slice(0, 64),
    amount: amountIdr,
    currency: 'IDR',
    description: String(description || ('Pesanan ' + paymentRef)).slice(0, 200),
    invoice_duration: durationSec,
    success_redirect_url: String(redirectUrl || ''),
    failure_redirect_url: String(redirectUrl || ''),
  };
  if (customerName) {
    body.customer = { given_names: String(customerName).trim().slice(0, 80) };
  }

  const res = await fetch(getBaseUrl() + '/invoices', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok || !data || !data.invoice_url) {
    const errMsg = (data && (data.message || data.error_code)) || ('Xendit HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }

  return {
    provider: 'xendit',
    flow: 'checkout_url',
    providerTxId: String(data.id || ''),
    checkoutUrl: String(data.invoice_url || ''),
    qrString: '',
    qrUrl: '',
  };
}

function extractPaymentRef(payload, headers) {
  if (!payload || typeof payload !== 'object') return '';
  const fromBody = String(payload.external_id || payload.payment_ref || '').trim();
  if (fromBody) return fromBody;
  if (headers && typeof headers.get === 'function') {
    return String(headers.get('x-payment-ref') || '').trim();
  }
  return '';
}

async function verifyWebhook({ headers, webhookSecret }) {
  const expected = String(webhookSecret || '').trim();
  if (!expected) return { ok: false, error: 'Webhook Verification Token Xendit kedai belum dikonfigurasi.' };
  const provided = (headers && typeof headers.get === 'function')
    ? String(headers.get('x-callback-token') || '').trim()
    : '';
  if (!provided) return { ok: false, error: 'Header x-callback-token Xendit tidak ditemukan.' };
  const match = await safeEqual(provided, expected);
  if (!match) return { ok: false, error: 'x-callback-token Xendit tidak valid.' };
  return { ok: true };
}

function parseXenditAmountToSen(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const source = (payload.amount !== undefined && payload.amount !== null && String(payload.amount).trim() !== '')
    ? payload.amount
    : payload.paid_amount;
  const raw = source !== undefined && source !== null ? String(source).trim() : '';
  const m = raw.match(/^(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const intPart = m[1];
  const fracRaw = m[2] || '';
  if (fracRaw.length > 2) {
    if (!/^0+$/.test(fracRaw.slice(2))) return null;
  }
  const fracTwo = fracRaw.slice(0, 2).padEnd(2, '0');
  const senBig = BigInt(intPart) * 100n + BigInt(fracTwo);
  if (senBig > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(senBig);
}

function parseWebhookEvent(payload) {
  const paymentRef = extractPaymentRef(payload, null);
  const providerTxId = String((payload && payload.id) || '').trim();
  const rawStatus = String((payload && payload.status) || '').trim().toUpperCase();
  const amountSen = parseXenditAmountToSen(payload);
  // Status PAID dan SETTLED menandai lunas (eventKey sama agar PAID -> SETTLED idempotent)
  let status = 'pending';
  if (rawStatus === 'PAID' || rawStatus === 'SETTLED') status = 'paid';
  else if (rawStatus === 'EXPIRED') status = 'expired';
  else if (rawStatus === 'FAILED') status = 'failed';
  const eventKey = 'xendit:' + paymentRef + ':' + (providerTxId || 'na') + ':' + status;
  return {
    provider: 'xendit',
    paymentRef,
    providerTxId,
    status,
    amountSen,
    rawState: rawStatus,
    eventKey,
  };
}

async function fetchStatus({ apiKey, providerTxId, paymentRef }) {
  const secretKey = String(apiKey || '').trim();
  if (!secretKey) return null;
  const invId = String(providerTxId || '').trim();
  const authHeader = 'Basic ' + btoa(secretKey + ':');
  let url = '';
  if (invId) url = getBaseUrl() + '/invoices/' + encodeURIComponent(invId);
  else if (paymentRef) url = getBaseUrl() + '/invoices?external_id=' + encodeURIComponent(String(paymentRef).trim());
  else return null;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: authHeader, Accept: 'application/json' },
  });
  if (!res.ok) return null;
  let data = null;
  try { data = await res.json(); } catch (_) { return null; }
  const obj = Array.isArray(data) ? data[0] : data;
  if (!obj || typeof obj !== 'object') return null;
  return parseWebhookEvent(obj);
}

export {
  parseXenditAmountToSen,
  createCharge,
  extractPaymentRef,
  verifyWebhook,
  parseWebhookEvent,
  fetchStatus,
};
