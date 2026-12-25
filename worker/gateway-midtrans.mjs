// worker/gateway-midtrans.mjs - Adapter Midtrans Core API (Indonesia, model QRIS dinamis)
import { bytesToHex } from './helpers.mjs';
import { safeEqual } from './auth.mjs';

const MIDTRANS_BASE_URL = {
  sandbox: 'https://api.sandbox.midtrans.com/v2',
  production: 'https://api.midtrans.com/v2',
};

function getBaseUrl(mode) {
  return String(mode || '').toLowerCase() === 'production'
    ? MIDTRANS_BASE_URL.production
    : MIDTRANS_BASE_URL.sandbox;
}

async function sha512Hex(message) {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-512', enc.encode(String(message || '')));
  return bytesToHex(new Uint8Array(digest));
}

async function createCharge({
  apiKey,
  mode,
  extra,
  paymentRef,
  amountSen,
  expiryMinutes = 15,
}) {
  if (!apiKey) throw new Error('Server key Midtrans belum dikonfigurasi.');
  const grossAmount = Math.round(Number(amountSen) / 100);
  if (!Number.isFinite(grossAmount) || grossAmount <= 0) {
    throw new Error('Nominal pembayaran Midtrans tidak valid.');
  }
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  const acquirer = String((extra && extra.acquirer) || 'gopay').trim() || 'gopay';
  const body = {
    payment_type: 'qris',
    transaction_details: {
      order_id: String(paymentRef || '').slice(0, 50),
      gross_amount: grossAmount,
    },
    qris: { acquirer },
    custom_expiry: {
      expiry_duration: Math.max(1, Math.min(60, Math.floor(Number(expiryMinutes) || 15))),
      unit: 'minute',
    },
  };
  const res = await fetch(getBaseUrl(mode) + '/charge', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  const statusCode = String((data && data.status_code) || res.status || '');
  const actions = Array.isArray(data && data.actions) ? data.actions : [];
  const qrAction = actions.find((a) => a && a.name === 'generate-qr-code' && a.url) || null;
  const qrUrl = qrAction ? String(qrAction.url) : '';
  const qrString = String((data && data.qr_string) || '');
  if (!res.ok || (statusCode && !/^2\d\d$/.test(statusCode)) || (!qrString && !qrUrl)) {
    const errMsg = (data && data.status_message) || ('Midtrans HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }
  return {
    provider: 'midtrans',
    flow: 'qris',
    providerTxId: String(data.transaction_id || ''),
    checkoutUrl: '',
    qrString,
    qrUrl,
  };
}

const MIDTRANS_VA_BANKS = Object.freeze({
  bca: 'BCA',
  bni: 'BNI',
  bri: 'BRI',
  permata: 'Permata',
  mandiri: 'Mandiri',
  cimb: 'CIMB',
});

async function createVaCharge({
  apiKey,
  mode,
  paymentRef,
  amountSen,
  bankCode,
  expiryMinutes = 15,
}) {
  if (!apiKey) throw new Error('Server key Midtrans belum dikonfigurasi.');
  const bank = String(bankCode || '').trim().toLowerCase();
  if (!MIDTRANS_VA_BANKS[bank]) {
    throw new Error('Bank Virtual Account Midtrans tidak didukung: ' + bank);
  }
  const grossAmount = Math.round(Number(amountSen) / 100);
  if (!Number.isFinite(grossAmount) || grossAmount <= 0) {
    throw new Error('Nominal pembayaran Midtrans VA tidak valid.');
  }
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  const orderId = String(paymentRef || '').slice(0, 50);
  const body = {
    transaction_details: {
      order_id: orderId,
      gross_amount: grossAmount,
    },
    custom_expiry: {
      expiry_duration: Math.max(1, Math.min(1440, Math.floor(Number(expiryMinutes) || 15))),
      unit: 'minute',
    },
  };
  if (bank === 'permata') {
    body.payment_type = 'permata';
  } else if (bank === 'mandiri') {
    body.payment_type = 'echannel';
    body.echannel = { bill_info1: 'Pembayaran', bill_info2: orderId.slice(0, 30) };
  } else {
    body.payment_type = 'bank_transfer';
    body.bank_transfer = { bank };
  }

  const res = await fetch(getBaseUrl(mode) + '/charge', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  const statusCode = String((data && data.status_code) || res.status || '');
  let vaNumber = '';
  if (Array.isArray(data && data.va_numbers) && data.va_numbers[0] && data.va_numbers[0].va_number) {
    vaNumber = String(data.va_numbers[0].va_number).trim();
  } else if (data && data.permata_va_number) {
    vaNumber = String(data.permata_va_number).trim();
  } else if (data && data.bill_key) {
    vaNumber = (data.biller_code ? String(data.biller_code).trim() + '-' : '') + String(data.bill_key).trim();
  }
  if (!res.ok || (statusCode && !/^2\d\d$/.test(statusCode)) || !vaNumber) {
    const errMsg = (data && data.status_message) || ('Midtrans VA HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }
  return {
    provider: 'midtrans',
    flow: 'va',
    paymentMethod: 'va',
    bankCode: bank,
    bankName: MIDTRANS_VA_BANKS[bank],
    vaNumber,
    providerTxId: String(data.transaction_id || ''),
    checkoutUrl: '',
    qrString: '',
    qrUrl: '',
  };
}

function extractPaymentRef(payload) {
  if (!payload || typeof payload !== 'object') return '';
  return String(payload.order_id || payload.payment_ref || '').trim();
}

async function verifyWebhook({ payload, webhookSecret }) {
  const signingKey = String(webhookSecret || '').trim();
  if (!signingKey) return { ok: false, error: 'Webhook Secret Midtrans kedai belum dikonfigurasi.' };
  const provided = String((payload && payload.signature_key) || '').trim().toLowerCase();
  if (!provided) return { ok: false, error: 'signature_key Midtrans tidak ditemukan.' };
  const orderId = String((payload && payload.order_id) || '');
  const statusCode = String((payload && payload.status_code) || '');
  const grossAmount = String((payload && payload.gross_amount) || '');
  if (!orderId || !statusCode || !grossAmount) {
    return { ok: false, error: 'Payload signature Midtrans tidak lengkap.' };
  }
  const expected = (await sha512Hex(orderId + statusCode + grossAmount + signingKey)).toLowerCase();
  const match = await safeEqual(provided, expected);
  if (!match) return { ok: false, error: 'signature_key Midtrans tidak valid.' };
  return { ok: true };
}

function parseMidtransAmountToSen(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload.gross_amount !== undefined && payload.gross_amount !== null ? String(payload.gross_amount).trim() : '';
  const m = raw.match(/^(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const intPart = m[1];
  const fracRaw = m[2] || '';
  if (fracRaw.length > 2) {
    const extra = fracRaw.slice(2);
    if (!/^0+$/.test(extra)) return null;
  }
  const fracTwo = fracRaw.slice(0, 2).padEnd(2, '0');
  const senBig = BigInt(intPart) * 100n + BigInt(fracTwo);
  if (senBig > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(senBig);
}

function parseWebhookEvent(payload) {
  const paymentRef = extractPaymentRef(payload);
  const providerTxId = String((payload && payload.transaction_id) || '').trim();
  const txStatus = String((payload && payload.transaction_status) || '').trim().toLowerCase();
  const fraudStatus = String((payload && payload.fraud_status) || '').trim().toLowerCase();
  const amountSen = parseMidtransAmountToSen(payload);
  let status = 'pending';
  if (txStatus === 'settlement' || (txStatus === 'capture' && (!fraudStatus || fraudStatus === 'accept'))) {
    status = 'paid';
  } else if (txStatus === 'refund' || txStatus === 'partial_refund') {
    status = 'refund';
  } else if (txStatus === 'chargeback' || txStatus === 'partial_chargeback') {
    status = 'chargeback';
  } else if (txStatus === 'expire') {
    status = 'expired';
  } else if (txStatus === 'cancel' || txStatus === 'deny' || txStatus === 'failure') {
    status = 'failed';
  }
  const eventKey = 'midtrans:' + paymentRef + ':' + (providerTxId || 'na') + ':' + status;
  return {
    provider: 'midtrans',
    paymentRef,
    providerTxId,
    status,
    amountSen,
    rawState: txStatus,
    eventKey,
  };
}

async function fetchStatus({ apiKey, mode, paymentRef }) {
  const ref = String(paymentRef || '').trim();
  if (!apiKey || !ref) return null;
  const authHeader = 'Basic ' + btoa(apiKey + ':');
  const res = await fetch(getBaseUrl(mode) + '/' + encodeURIComponent(ref) + '/status', {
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
  MIDTRANS_VA_BANKS,
  sha512Hex,
  parseMidtransAmountToSen,
  createCharge,
  createVaCharge,
  extractPaymentRef,
  verifyWebhook,
  parseWebhookEvent,
  fetchStatus,
};
