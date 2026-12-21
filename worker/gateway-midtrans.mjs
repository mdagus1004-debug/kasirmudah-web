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

function extractPaymentRef(payload) {
  if (!payload || typeof payload !== 'object') return '';
  return String(payload.order_id || payload.payment_ref || '').trim();
}

async function verifyWebhook({ payload, apiKey, webhookSecret }) {
  const signingKey = String(webhookSecret || apiKey || '').trim();
  if (!signingKey) return { ok: false, error: 'Server key Midtrans kedai belum dikonfigurasi.' };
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

function parseWebhookEvent(payload) {
  const paymentRef = extractPaymentRef(payload);
  const providerTxId = String((payload && payload.transaction_id) || '').trim();
  const txStatus = String((payload && payload.transaction_status) || '').trim().toLowerCase();
  const fraudStatus = String((payload && payload.fraud_status) || '').trim().toLowerCase();
  let status = 'pending';
  if (txStatus === 'settlement' || (txStatus === 'capture' && (!fraudStatus || fraudStatus === 'accept'))) {
    status = 'paid';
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
    eventKey,
  };
}

export {
  sha512Hex,
  createCharge,
  extractPaymentRef,
  verifyWebhook,
  parseWebhookEvent,
};
