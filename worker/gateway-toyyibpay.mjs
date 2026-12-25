// worker/gateway-toyyibpay.mjs - Adapter ToyyibPay (Malaysia, model checkout_url)
import { safeEqual } from './auth.mjs';

const TOYYIBPAY_BASE_URL = {
  sandbox: 'https://dev.toyyibpay.com',
  production: 'https://toyyibpay.com',
};

function getBaseUrl(mode) {
  return String(mode || '').toLowerCase() === 'production'
    ? TOYYIBPAY_BASE_URL.production
    : TOYYIBPAY_BASE_URL.sandbox;
}

// Pure-JS RFC 1321 MD5 (Cloudflare Workers Web Crypto tidak mendukung MD5)
const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

function md5Hex(message) {
  const input = new TextEncoder().encode(String(message || ''));
  const origBitLen = input.length * 8;
  const padLen = ((56 - ((input.length + 1) % 64)) + 64) % 64;
  const buf = new Uint8Array(input.length + 1 + padLen + 8);
  buf.set(input, 0);
  buf[input.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 8, origBitLen >>> 0, true);
  view.setUint32(buf.length - 4, Math.floor(origBitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < buf.length; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(offset + j * 4, true);

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | ((~B) & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | ((~D) & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | (~D));
        g = (7 * i) % 16;
      }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const s = MD5_SHIFTS[i];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  let hex = '';
  for (let i = 0; i < out.length; i++) hex += out[i].toString(16).padStart(2, '0');
  return hex;
}

function buildToyyibPayCallbackHash(secretKey, payload) {
  const status = String((payload && payload.status) || '');
  const orderId = String((payload && payload.order_id) || '');
  const refno = String((payload && payload.refno) || '');
  return md5Hex(String(secretKey || '') + status + orderId + refno + 'ok').toLowerCase();
}

async function createCharge({
  apiKey,
  mode,
  extra,
  paymentRef,
  amountSen,
  description,
  customerName,
  customerEmail,
  customerPhone,
  callbackUrl,
  redirectUrl,
}) {
  const secretKey = String(apiKey || '').trim();
  const categoryCode = String((extra && extra.category_code) || '').trim();
  if (!secretKey) throw new Error('Secret Key ToyyibPay belum dikonfigurasi.');
  if (!categoryCode) throw new Error('Category Code ToyyibPay wajib diisi.');
  const roundedSen = Math.round(Number(amountSen) || 0);
  if (!Number.isSafeInteger(roundedSen) || roundedSen <= 0) {
    throw new Error('Nominal pembayaran ToyyibPay tidak valid.');
  }

  const baseUrl = getBaseUrl(mode);
  const billName = String(description || ('Pesanan ' + paymentRef)).replace(/[^a-zA-Z0-9\s_-]/g, ' ').trim().slice(0, 30) || 'Pesanan';
  const form = new URLSearchParams();
  form.set('userSecretKey', secretKey);
  form.set('categoryCode', categoryCode);
  form.set('billName', billName);
  form.set('billDescription', String(description || ('Pesanan ' + paymentRef)).trim().slice(0, 100));
  form.set('billPriceSetting', '1');
  form.set('billPayorInfo', '0');
  form.set('billAmount', String(roundedSen));
  form.set('billReturnUrl', String(redirectUrl || callbackUrl || ''));
  form.set('billCallbackUrl', String(callbackUrl || ''));
  form.set('billExternalReferenceNo', String(paymentRef || '').slice(0, 50));
  form.set('billTo', String(customerName || 'Pelanggan').trim().slice(0, 60));
  form.set('billEmail', String(customerEmail || 'pelanggan@kasirmudah.app').trim());
  form.set('billPhone', String(customerPhone || '0123456789').trim());
  form.set('billPaymentChannel', '0');
  form.set('billChargeToCustomer', '0');

  const res = await fetch(baseUrl + '/index.php/api/createBill', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const rawText = await res.text();
  let data = null;
  try { data = JSON.parse(rawText); } catch (_) { data = null; }
  const firstItem = Array.isArray(data) ? data[0] : data;
  const billCode = String((firstItem && firstItem.BillCode) || '').trim();
  if (!res.ok || !billCode || !/^[A-Za-z0-9_-]{3,80}$/.test(billCode)) {
    const errMsg = (firstItem && (firstItem.msg || firstItem.message || firstItem.error))
      || (typeof rawText === 'string' && rawText.trim() && rawText.trim().length <= 160 ? rawText.trim() : '')
      || ('ToyyibPay HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }

  return {
    provider: 'toyyibpay',
    flow: 'checkout_url',
    providerTxId: billCode,
    checkoutUrl: baseUrl + '/' + billCode,
    qrString: '',
    qrUrl: '',
  };
}

const TOYYIBPAY_FPX_BANKS = Object.freeze({
  maybank: { code: 'MB2U0227', name: 'Maybank' },
  cimb: { code: 'BCBB0235', name: 'CIMB' },
  publicbank: { code: 'PBB0233', name: 'Public Bank' },
  rhb: { code: 'RHB0218', name: 'RHB' },
  hongleong: { code: 'HLB0224', name: 'Hong Leong' },
  ambank: { code: 'AMBB0209', name: 'AmBank' },
});

async function createFpxCharge({
  apiKey,
  mode,
  extra,
  paymentRef,
  amountSen,
  bankCode,
  description,
  customerName,
  customerEmail,
  customerPhone,
  callbackUrl,
  redirectUrl,
}) {
  const bankKey = String(bankCode || '').trim().toLowerCase();
  const bankInfo = TOYYIBPAY_FPX_BANKS[bankKey];
  if (!bankInfo) {
    throw new Error('Bank FPX ToyyibPay tidak didukung: ' + bankKey);
  }
  const secretKey = String(apiKey || '').trim();
  const categoryCode = String((extra && extra.category_code) || '').trim();
  if (!secretKey) throw new Error('Secret Key ToyyibPay belum dikonfigurasi.');
  if (!categoryCode) throw new Error('Category Code ToyyibPay wajib diisi.');
  const roundedSen = Math.round(Number(amountSen) || 0);
  if (!Number.isSafeInteger(roundedSen) || roundedSen <= 0) {
    throw new Error('Nominal pembayaran ToyyibPay FPX tidak valid.');
  }

  const baseUrl = getBaseUrl(mode);
  const billName = String(description || ('Pesanan ' + paymentRef)).replace(/[^a-zA-Z0-9\s_-]/g, ' ').trim().slice(0, 30) || 'Pesanan';
  const form = new URLSearchParams();
  form.set('userSecretKey', secretKey);
  form.set('categoryCode', categoryCode);
  form.set('billName', billName);
  form.set('billDescription', String(description || ('Pesanan ' + paymentRef)).trim().slice(0, 100));
  form.set('billPriceSetting', '1');
  form.set('billPayorInfo', '0');
  form.set('billAmount', String(roundedSen));
  form.set('billReturnUrl', String(redirectUrl || callbackUrl || ''));
  form.set('billCallbackUrl', String(callbackUrl || ''));
  form.set('billExternalReferenceNo', String(paymentRef || '').slice(0, 50));
  form.set('billTo', String(customerName || 'Pelanggan').trim().slice(0, 60));
  form.set('billEmail', String(customerEmail || 'pelanggan@kasirmudah.app').trim());
  form.set('billPhone', String(customerPhone || '0123456789').trim());
  form.set('billPaymentChannel', '0');
  form.set('billChargeToCustomer', '0');

  const res = await fetch(baseUrl + '/index.php/api/createBill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const rawText = await res.text();
  let data = null;
  try { data = JSON.parse(rawText); } catch (_) { data = null; }
  const firstItem = Array.isArray(data) ? data[0] : data;
  const billCode = String((firstItem && firstItem.BillCode) || '').trim();
  if (!res.ok || !billCode || !/^[A-Za-z0-9_-]{3,80}$/.test(billCode)) {
    const errMsg = (firstItem && (firstItem.msg || firstItem.message || firstItem.error))
      || (typeof rawText === 'string' && rawText.trim() && rawText.trim().length <= 160 ? rawText.trim() : '')
      || ('ToyyibPay FPX HTTP ' + res.status);
    throw new Error(String(errMsg).slice(0, 240));
  }
  return {
    provider: 'toyyibpay',
    flow: 'fpx',
    paymentMethod: 'fpx',
    bankCode: bankKey,
    bankName: bankInfo.name,
    vaNumber: '',
    providerTxId: billCode,
    checkoutUrl: baseUrl + '/' + billCode,
    qrString: '',
    qrUrl: '',
    bankSelectionOnGateway: true,
    checkoutNote: 'ToyyibPay tidak mendukung pilih bank langsung dari aplikasi. Silakan pilih bank ' + bankInfo.name + ' di halaman pembayaran ToyyibPay.',
  };
}

function extractPaymentRef(payload, headers) {
  if (!payload || typeof payload !== 'object') return '';
  const fromBody = String(payload.order_id || payload.billExternalReferenceNo || payload.payment_ref || '').trim();
  if (fromBody) return fromBody;
  if (headers && typeof headers.get === 'function') {
    return String(headers.get('x-payment-ref') || '').trim();
  }
  return '';
}

async function verifyWebhook({ payload, webhookSecret }) {
  const signingKey = String(webhookSecret || '').trim();
  if (!signingKey) return { ok: false, error: 'Webhook Secret ToyyibPay kedai belum dikonfigurasi.' };
  const provided = String((payload && payload.hash) || '').trim().toLowerCase();
  if (!provided) return { ok: false, error: 'Hash callback ToyyibPay tidak ditemukan.' };
  const status = String((payload && payload.status) || '').trim();
  const orderId = String((payload && payload.order_id) || '').trim();
  const refno = String((payload && payload.refno) || '').trim();
  if (!status || !orderId) {
    return { ok: false, error: 'Payload callback ToyyibPay tidak lengkap.' };
  }
  const expected = buildToyyibPayCallbackHash(signingKey, { status, order_id: orderId, refno });
  const match = await safeEqual(provided, expected);
  if (!match) return { ok: false, error: 'Hash callback ToyyibPay tidak valid.' };
  return { ok: true };
}

function parseToyyibPayAmountToSen(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const raw = payload.amount !== undefined && payload.amount !== null ? String(payload.amount).trim() : '';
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
  const providerTxId = String((payload && (payload.refno || payload.billcode)) || '').trim();
  const rawStatus = String((payload && payload.status) || '').trim();
  const amountSen = parseToyyibPayAmountToSen(payload);
  // Status ToyyibPay: 1 = berjaya/paid, 2 = pending, 3 = gagal/fail
  let status = 'pending';
  if (rawStatus === '1') status = 'paid';
  else if (rawStatus === '3') status = 'failed';
  const eventKey = 'toyyibpay:' + paymentRef + ':' + (providerTxId || 'na') + ':' + status;
  return {
    provider: 'toyyibpay',
    paymentRef,
    providerTxId,
    status,
    amountSen,
    rawState: rawStatus,
    eventKey,
  };
}

async function fetchStatus({ apiKey, mode, providerTxId, paymentRef }) {
  const billCode = String(providerTxId || '').trim();
  if (!billCode) return null;
  const form = new URLSearchParams();
  form.set('billCode', billCode);
  if (apiKey) form.set('userSecretKey', String(apiKey).trim());
  const res = await fetch(getBaseUrl(mode) + '/index.php/api/getBillTransactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  if (!res.ok) return null;
  let data = null;
  try { data = await res.json(); } catch (_) { return null; }
  if (!Array.isArray(data) || !data.length) return null;
  const paidRow = data.find((r) => String((r && r.billpaymentStatus) || '').trim() === '1');
  const chosen = paidRow || data[0];
  if (!chosen || typeof chosen !== 'object') return null;
  const rawStatus = String(chosen.billpaymentStatus || '').trim();
  const amountSen = parseToyyibPayAmountToSen({ amount: chosen.billpaymentAmount });
  const refno = String(chosen.billpaymentInvoiceNo || billCode || '').trim();
  let status = 'pending';
  if (rawStatus === '1') status = 'paid';
  else if (rawStatus === '3') status = 'failed';
  return {
    provider: 'toyyibpay',
    paymentRef: String(paymentRef || chosen.billExternalReferenceNo || '').trim(),
    providerTxId: refno,
    status,
    amountSen,
    rawState: rawStatus,
    eventKey: 'toyyibpay:' + String(paymentRef || chosen.billExternalReferenceNo || '').trim() + ':' + (refno || 'na') + ':' + status,
  };
}

export {
  TOYYIBPAY_FPX_BANKS,
  md5Hex,
  buildToyyibPayCallbackHash,
  parseToyyibPayAmountToSen,
  createCharge,
  createFpxCharge,
  extractPaymentRef,
  verifyWebhook,
  parseWebhookEvent,
  fetchStatus,
};
