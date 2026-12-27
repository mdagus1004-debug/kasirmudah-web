// worker/gateway.mjs - Inti gateway mandiri per warung, transaksi dinamis (15 menit), sesi meja & webhook idempoten
import { bytesToHex, getFriendlyErrorMessage, makeRowIdSafe, parseJsonSafe, isDuplicateConstraintError, isCheckConstraintError } from './helpers.mjs';
import { d1All, d1First, d1Run, getD1RowsByIds, ensureMenusAllowNegativeStok } from './d1.mjs';
import { broadcastToKedai } from './realtime.mjs';
import { broadcastMenuUpdates } from './menu.mjs';
import { buildVerifikasiOrdersPlan } from './stok.mjs';
import { computeSnapshotOrderPricing, parseOrderMetaServer } from './pesanan.mjs';
import { getShopCurrency, getShopNegara, getNegaraPreset, isGatewayProviderAllowedForNegara } from './toko.mjs';
import { awardLoyaltyPoints } from './loyalty.mjs';
import { buildOrderSaleMutasiStmts } from './akun.mjs';
import { assignNoAntrianForOrders } from './einvoice.mjs';
import { checkKioskAccess } from './lisensi.mjs';
import { broadcastLayarQueueUpdate } from './layar.mjs';
import * as billplzAdapter from './gateway-billplz.mjs';
import * as midtransAdapter from './gateway-midtrans.mjs';
import * as toyyibpayAdapter from './gateway-toyyibpay.mjs';
import * as xenditAdapter from './gateway-xendit.mjs';

const GATEWAY_ADAPTERS = Object.freeze({
  billplz: billplzAdapter,
  midtrans: midtransAdapter,
  toyyibpay: toyyibpayAdapter,
  xendit: xenditAdapter,
});

const SUPPORTED_GATEWAY_PROVIDERS = Object.freeze(Object.keys(GATEWAY_ADAPTERS));

const MIDTRANS_VA_CHANNELS_ALLOWED = Object.freeze(['bca', 'bni', 'bri', 'permata', 'mandiri', 'cimb']);

const VA_BANKS_ID = Object.freeze([
  { code: 'bca', name: 'BCA' },
  { code: 'bni', name: 'BNI' },
  { code: 'bri', name: 'BRI' },
  { code: 'permata', name: 'Permata' },
  { code: 'mandiri', name: 'Mandiri' },
  { code: 'cimb', name: 'CIMB' },
]);

const FPX_BANKS_MY = Object.freeze([
  { code: 'maybank', name: 'Maybank' },
  { code: 'cimb', name: 'CIMB' },
  { code: 'publicbank', name: 'Public Bank' },
  { code: 'rhb', name: 'RHB' },
  { code: 'hongleong', name: 'Hong Leong' },
  { code: 'ambank', name: 'AmBank' },
]);

function getBankDisplayName(method, bankCode) {
  const b = String(bankCode || '').trim().toLowerCase();
  if (!b) return '';
  const list = String(method || '').toLowerCase() === 'fpx' ? FPX_BANKS_MY : VA_BANKS_ID;
  const hit = list.find((x) => x.code === b);
  return hit ? hit.name : b.toUpperCase();
}

function normalizeMidtransVaChannels(input) {
  let list = [];
  if (Array.isArray(input)) {
    list = input;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = parseJsonSafe(trimmed, []);
      list = Array.isArray(parsed) ? parsed : [];
    } else {
      list = trimmed.split(',');
    }
  }
  const seen = new Set();
  for (const item of list) {
    const bank = String(item || '').trim().toLowerCase();
    if (MIDTRANS_VA_CHANNELS_ALLOWED.includes(bank)) seen.add(bank);
  }
  return Array.from(seen);
}

function getGatewayFlow(provider) {
  return String(provider || '').trim().toLowerCase() === 'midtrans' ? 'qris' : 'checkout_url';
}

function isGatewayConfigured(provider, { hasApiKey, hasWebhookSecret, hasExtra }) {
  const p = String(provider || '').trim().toLowerCase();
  if (!hasApiKey || !hasWebhookSecret) return false;
  if (p === 'billplz' || p === 'toyyibpay') return Boolean(hasExtra);
  return true;
}

function getDedicatedWebhookSecretEnc(row, provider) {
  if (!row || typeof row !== 'object') return '';
  const p = String(provider || '').trim().toLowerCase();
  if (p === 'midtrans') return String(row.midtrans_webhook_secret_enc || '').trim();
  if (p === 'toyyibpay') return String(row.toyyibpay_webhook_secret_enc || '').trim();
  return String(row.webhook_secret_enc || '').trim();
}

function isIdrGatewayProvider(provider) {
  const p = String(provider || '').trim().toLowerCase();
  return p === 'midtrans' || p === 'xendit';
}

function sanitizeGatewayErrorMessage(err, secrets = []) {
  let msg = String((err && err.message) || err || 'Gagal menghubungi gateway pembayaran.').trim();
  for (const s of secrets) {
    const clean = String(s || '').trim();
    if (clean && clean.length >= 4) {
      msg = msg.split(clean).join('[REDACTED]');
    }
  }
  msg = msg.replace(/\bBasic\s+[A-Za-z0-9+/=._-]+/gi, 'Basic [REDACTED]');
  msg = msg.replace(/\bBearer\s+[A-Za-z0-9+/=._-]+/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/\bxnd_(?:development|production)_[A-Za-z0-9_-]+/gi, '[REDACTED]');
  return msg.slice(0, 200) || 'Gagal menghubungi gateway pembayaran.';
}
const DYNAMIC_PAYMENT_EXPIRY_MINUTES = 15;
const DYNAMIC_PAYMENT_EXPIRY_MS = DYNAMIC_PAYMENT_EXPIRY_MINUTES * 60 * 1000;
const MEJA_SESSION_TTL_SEC = 2 * 60 * 60; // 2 jam
const ALL_SHOP_ROLES = ['bos', 'kasir', 'pelayan', 'dapur'];
const BOS_KASIR_ROLES = ['bos', 'kasir'];
const BOS_ONLY_ROLES = ['bos'];

function randomTokenHex(byteLen = 16) {
  const b = new Uint8Array(byteLen);
  crypto.getRandomValues(b);
  return bytesToHex(b);
}

async function sha256Hex(text) {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text || '')));
  return bytesToHex(new Uint8Array(digest));
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveGatewayCryptoKey(env) {
  const rawMaster = String((env && env.GATEWAY_ENC_KEY) || '').trim();
  if (!rawMaster || rawMaster.length < 16) {
    throw new Error('GATEWAY_ENC_KEY belum diset di environment server (minimal 16 karakter).');
  }
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(rawMaster));
  return await crypto.subtle.importKey(
    'raw',
    hash,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptGatewaySecret(env, plaintext) {
  const clean = String(plaintext || '');
  if (!clean) return '';
  const key = await deriveGatewayCryptoKey(env);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const enc = new TextEncoder();
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(clean)
  );
  return 'v1:' + bytesToBase64(iv) + ':' + bytesToBase64(new Uint8Array(ct));
}

async function decryptGatewaySecret(env, stored) {
  const raw = String(stored || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Format secret terenkripsi tidak dikenali.');
  }
  const key = await deriveGatewayCryptoKey(env);
  const iv = base64ToBytes(parts[1]);
  const ct = base64ToBytes(parts[2]);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return new TextDecoder().decode(pt);
}

// Format referensi wajib mengandung identitas warung (tanpa hilang data: '-' di kode_warung diubah menjadi '_')
// Contoh: KMP-KM_WARUNG_1-m5abc123-9f2a1c4e (aman untuk Midtrans <= 50 char & Billplz <= 120 char)
function buildGatewayPaymentRef(kedai, nowMs = Date.now()) {
  const safeKode = String(kedai || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').replace(/-/g, '_');
  const tsPart = Math.max(0, Math.floor(Number(nowMs) || Date.now())).toString(36).toUpperCase();
  const rndPart = randomTokenHex(4).toUpperCase();
  return ('KMP-' + safeKode + '-' + tsPart + '-' + rndPart).slice(0, 50);
}

function parseKedaiFromPaymentRef(paymentRef) {
  const s = String(paymentRef || '').trim().toUpperCase();
  const m = s.match(/^KMP-([A-Z0-9_]+)-[A-Z0-9]+-[A-F0-9]{8}$/);
  if (!m) return '';
  return m[1].replace(/_/g, '-');
}

function isGatewayPaymentRef(paymentRef) {
  return Boolean(parseKedaiFromPaymentRef(paymentRef));
}

async function loadGatewayConfigRow(env, kedai) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return null;
  return await d1First(env, 'payment_gateway_config', 'SELECT * FROM payment_gateway_config WHERE kedai = ? LIMIT 1', [cleanKode]);
}

async function loadProviderKeysMap(env, row) {
  const out = {};
  if (!row || typeof row !== 'object') return out;
  const encMap = String(row.provider_keys_enc || '').trim();
  if (encMap) {
    try {
      const parsed = parseJsonSafe(await decryptGatewaySecret(env, encMap), {});
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const p of SUPPORTED_GATEWAY_PROVIDERS) {
          const entry = parsed[p];
          if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
            out[p] = {
              api_key: typeof entry.api_key === 'string' ? entry.api_key : '',
              webhook_secret: typeof entry.webhook_secret === 'string' ? entry.webhook_secret : '',
              extra: entry.extra && typeof entry.extra === 'object' && !Array.isArray(entry.extra) ? { ...entry.extra } : {},
            };
          }
        }
      }
    } catch (_) {}
  }

  // Migrasi baca non-destruktif dari kolom lama (tanpa menimpa kunci multi-provider yang sudah tersimpan)
  const activeProv = String(row.provider || '').trim().toLowerCase();
  if (SUPPORTED_GATEWAY_PROVIDERS.includes(activeProv)) {
    if (!out[activeProv]) out[activeProv] = { api_key: '', webhook_secret: '', extra: {} };
    if (!out[activeProv].api_key && row.api_key_enc) {
      try { out[activeProv].api_key = await decryptGatewaySecret(env, row.api_key_enc); } catch (_) {}
    }
    if (!out[activeProv].extra || !Object.keys(out[activeProv].extra).length) {
      if (row.extra_json_enc) {
        try {
          const ex = parseJsonSafe(await decryptGatewaySecret(env, row.extra_json_enc), {});
          if (ex && typeof ex === 'object' && !Array.isArray(ex)) out[activeProv].extra = ex;
        } catch (_) {}
      }
    }
  }

  // Kode rahasia webhook terpisah untuk Midtrans & ToyyibPay (tidak pernah memakai cadangan api_key_enc)
  if (row.midtrans_webhook_secret_enc) {
    if (!out.midtrans) out.midtrans = { api_key: '', webhook_secret: '', extra: {} };
    if (!out.midtrans.webhook_secret) {
      try { out.midtrans.webhook_secret = await decryptGatewaySecret(env, row.midtrans_webhook_secret_enc); } catch (_) {}
    }
  }
  if (row.toyyibpay_webhook_secret_enc) {
    if (!out.toyyibpay) out.toyyibpay = { api_key: '', webhook_secret: '', extra: {} };
    if (!out.toyyibpay.webhook_secret) {
      try { out.toyyibpay.webhook_secret = await decryptGatewaySecret(env, row.toyyibpay_webhook_secret_enc); } catch (_) {}
    }
  }
  if ((activeProv === 'billplz' || activeProv === 'xendit') && row.webhook_secret_enc) {
    if (!out[activeProv]) out[activeProv] = { api_key: '', webhook_secret: '', extra: {} };
    if (!out[activeProv].webhook_secret) {
      try { out[activeProv].webhook_secret = await decryptGatewaySecret(env, row.webhook_secret_enc); } catch (_) {}
    }
  }
  return out;
}

async function resolveProviderSecrets(env, row, provider) {
  const p = String(provider || '').trim().toLowerCase();
  const keysMap = await loadProviderKeysMap(env, row);
  const entry = keysMap[p] || { api_key: '', webhook_secret: '', extra: {} };
  const apiKey = String(entry.api_key || '').trim();
  const webhookSecret = String(entry.webhook_secret || '').trim();
  const extra = entry.extra && typeof entry.extra === 'object' ? entry.extra : {};
  return { apiKey, webhookSecret, extra, keysMap };
}

function summarizeProvidersSaved(keysMap, row = null) {
  const summary = {};
  const activeProv = row ? String(row.provider || '').trim().toLowerCase() : '';
  for (const p of SUPPORTED_GATEWAY_PROVIDERS) {
    const entry = keysMap && keysMap[p] ? keysMap[p] : null;
    const hasApiKey = Boolean(
      (entry && String(entry.api_key || '').trim())
      || (row && activeProv === p && String(row.api_key_enc || '').trim())
    );
    const hasWebhookSecret = Boolean(
      (entry && String(entry.webhook_secret || '').trim())
      || (row && (p === 'midtrans' || p === 'toyyibpay' ? getDedicatedWebhookSecretEnc(row, p) : (activeProv === p ? row.webhook_secret_enc : '')))
    );
    const hasExtra = Boolean(
      (entry && entry.extra && typeof entry.extra === 'object' && Object.values(entry.extra).some((v) => String(v || '').trim()))
      || (row && activeProv === p && String(row.extra_json_enc || '').trim())
    );
    summary[p] = {
      has_api_key: hasApiKey,
      has_webhook_secret: hasWebhookSecret,
      has_extra: hasExtra,
      terkonfigurasi: isGatewayConfigured(p, { hasApiKey, hasWebhookSecret, hasExtra }),
    };
  }
  return summary;
}

// Versi aman untuk dashboard BOS: TIDAK PERNAH mengembalikan api_key atau webhook_secret mentah
function formatGatewayConfigForBos(row, kedai, originUrl = '', negaraKode = '', providersSavedOverride = null) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const webhookUrl = originUrl ? (String(originUrl).replace(/\/$/, '') + '/api/webhook/payment') : '/api/webhook/payment';
  const rawNegara = String((row && row.negara) || negaraKode || '').trim().toUpperCase();
  const presetFromRaw = getNegaraPreset(rawNegara);
  const presetFromArg = getNegaraPreset(negaraKode);
  const resolvedPreset = presetFromRaw || presetFromArg;
  const resolvedNegara = (resolvedPreset && resolvedPreset.kode) || '';
  if (!resolvedNegara || !resolvedPreset) {
    return { ok: false, error: 'NEGARA_REQUIRED' };
  }
  const defaultProv = resolvedPreset.gateway_provider;
  const emptySummary = summarizeProvidersSaved({}, null);
  if (!row) {
    return {
      kedai: cleanKode,
      negara: resolvedNegara,
      aktif: false,
      terkonfigurasi: false,
      provider: defaultProv,
      mode: 'sandbox',
      has_api_key: false,
      has_webhook_secret: false,
      has_midtrans_webhook_secret: false,
      has_toyyibpay_webhook_secret: false,
      has_extra: false,
      midtrans_va_channels: [],
      providers_saved: providersSavedOverride || emptySummary,
      webhook_url: webhookUrl,
    };
  }
  const provider = SUPPORTED_GATEWAY_PROVIDERS.includes(row.provider) ? row.provider : defaultProv;
  const providersSaved = providersSavedOverride || summarizeProvidersSaved({}, row);
  const activeFlags = providersSaved[provider] || { has_api_key: false, has_webhook_secret: false, has_extra: false };
  const hasApiKey = Boolean(activeFlags.has_api_key);
  const hasWebhookSecret = Boolean(activeFlags.has_webhook_secret);
  const hasExtra = Boolean(activeFlags.has_extra);
  const hasMidtransWh = Boolean(
    (providersSaved.midtrans && providersSaved.midtrans.has_webhook_secret)
    || String(row.midtrans_webhook_secret_enc || '').trim()
  );
  const hasToyyibWh = Boolean(
    (providersSaved.toyyibpay && providersSaved.toyyibpay.has_webhook_secret)
    || String(row.toyyibpay_webhook_secret_enc || '').trim()
  );
  return {
    kedai: cleanKode,
    negara: resolvedNegara,
    aktif: Number(row.aktif) === 1,
    terkonfigurasi: isGatewayConfigured(provider, { hasApiKey, hasWebhookSecret, hasExtra }),
    provider,
    mode: row.mode === 'production' ? 'production' : 'sandbox',
    has_api_key: hasApiKey,
    has_webhook_secret: hasWebhookSecret,
    has_midtrans_webhook_secret: hasMidtransWh,
    has_toyyibpay_webhook_secret: hasToyyibWh,
    has_extra: hasExtra,
    midtrans_va_channels: normalizeMidtransVaChannels(row.midtrans_va_channels),
    providers_saved: providersSaved,
    webhook_url: webhookUrl,
    updated_at: row.updated_at || '',
  };
}

async function buildGatewayConfigForBos(env, row, kedai, originUrl = '', negaraKode = '') {
  if (!row) return formatGatewayConfigForBos(null, kedai, originUrl, negaraKode);
  const keysMap = await loadProviderKeysMap(env, row);
  const summary = summarizeProvidersSaved(keysMap, row);
  return formatGatewayConfigForBos(row, kedai, originUrl, negaraKode, summary);
}

const COMING_SOON_GATEWAY_PROVIDERS = new Set();

async function saveGatewayConfig(env, kedai, body = {}) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const negaraInfo = await getShopNegara(env, cleanKode);
  const preset = getNegaraPreset(negaraInfo.negara);
  if (!negaraInfo.negara || !preset) {
    return { ok: false, status: 400, error: 'NEGARA_REQUIRED' };
  }
  const provider = String(body.provider || preset.gateway_provider).trim().toLowerCase();
  if (COMING_SOON_GATEWAY_PROVIDERS.has(provider)) {
    return { ok: false, status: 400, error: 'Provider "' + provider + '" belum tersedia (Segera).' };
  }
  if (!SUPPORTED_GATEWAY_PROVIDERS.includes(provider)) {
    return { ok: false, status: 400, error: 'Provider tidak didukung. Pilih: ' + preset.gateway_providers.join(', ') };
  }
  if (!isGatewayProviderAllowedForNegara(provider, negaraInfo.negara)) {
    return {
      ok: false,
      status: 400,
      code: 'GATEWAY_NEGARA_MISMATCH',
      error: 'Provider "' + provider + '" tidak tersedia untuk negara ' + preset.nama + '. Pilih: ' + preset.gateway_providers.join(', ') + '.',
    };
  }
  const mode = String(body.mode || 'sandbox').trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
  const aktif = body.aktif === true || Number(body.aktif) === 1 || String(body.aktif || '') === '1';

  const existing = await loadGatewayConfigRow(env, cleanKode);
  const keysMap = await loadProviderKeysMap(env, existing);
  const prevEntry = keysMap[provider] || { api_key: '', webhook_secret: '', extra: {} };
  const rawApiKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';
  const rawWebhookSecret = typeof body.webhook_secret === 'string' ? body.webhook_secret.trim() : '';
  const hasExtraObj = body.extra && typeof body.extra === 'object' && !Array.isArray(body.extra);

  const nextEntry = {
    api_key: rawApiKey || String(prevEntry.api_key || '').trim(),
    webhook_secret: rawWebhookSecret || String(prevEntry.webhook_secret || '').trim(),
    extra: prevEntry.extra && typeof prevEntry.extra === 'object' && !Array.isArray(prevEntry.extra) ? { ...prevEntry.extra } : {},
  };

  if (hasExtraObj) {
    const cleanExtra = { ...nextEntry.extra };
    if (body.extra.collection_id !== undefined) {
      cleanExtra.collection_id = String(body.extra.collection_id || '').trim().slice(0, 80);
    }
    if (body.extra.acquirer !== undefined) {
      cleanExtra.acquirer = String(body.extra.acquirer || '').trim().slice(0, 40);
    }
    if (body.extra.category_code !== undefined) {
      cleanExtra.category_code = String(body.extra.category_code || '').trim().slice(0, 80);
    }
    nextEntry.extra = cleanExtra;
  }

  // Konfigurasi kanal Virtual Account Midtrans (Tahap 2) disimpan terpisah dari adapter QRIS
  const hasVaInput = body.midtrans_va_channels !== undefined || body.va_channels !== undefined;
  const midtransVaChannels = hasVaInput
    ? normalizeMidtransVaChannels(body.midtrans_va_channels !== undefined ? body.midtrans_va_channels : body.va_channels)
    : normalizeMidtransVaChannels(existing && existing.midtrans_va_channels);
  const midtransVaChannelsJson = JSON.stringify(midtransVaChannels);

  if (aktif && !nextEntry.api_key) {
    return { ok: false, status: 400, error: 'API key gateway wajib diisi sebelum mengaktifkan Cara A.' };
  }
  if (aktif && provider === 'midtrans' && !nextEntry.webhook_secret) {
    return { ok: false, status: 400, error: 'Webhook Secret Midtrans wajib diisi sebelum mengaktifkan Cara A.' };
  }
  if (aktif && provider === 'toyyibpay') {
    if (!nextEntry.webhook_secret) {
      return { ok: false, status: 400, error: 'Webhook Secret ToyyibPay wajib diisi sebelum mengaktifkan Cara A.' };
    }
    const categoryCode = String((nextEntry.extra && nextEntry.extra.category_code) || '').trim();
    if (!categoryCode) {
      return { ok: false, status: 400, error: 'Category Code ToyyibPay wajib diisi sebelum mengaktifkan Cara A.' };
    }
  }
  if (aktif && provider === 'billplz') {
    if (!nextEntry.webhook_secret) {
      return { ok: false, status: 400, error: 'X-Signature key (webhook_secret) Billplz wajib diisi.' };
    }
    const collectionId = String((nextEntry.extra && nextEntry.extra.collection_id) || '').trim();
    if (!collectionId) {
      return { ok: false, status: 400, error: 'collection_id Billplz wajib diisi sebelum mengaktifkan Cara A.' };
    }
  }
  if (aktif && provider === 'xendit') {
    if (!nextEntry.webhook_secret) {
      return { ok: false, status: 400, error: 'Webhook Verification Token Xendit wajib diisi sebelum mengaktifkan Cara A.' };
    }
    if (mode === 'production' && rawApiKey && /^xnd_development_/i.test(rawApiKey)) {
      return { ok: false, status: 400, error: 'Mode Production tidak boleh memakai Secret API Key development Xendit.' };
    }
  }

  // Simpan multi-kunci per provider tanpa menimpa kunci provider lain
  keysMap[provider] = nextEntry;
  const providerKeysEnc = await encryptGatewaySecret(env, JSON.stringify(keysMap));

  // Sinkronkan kolom aktif warisan agar tetap kompatibel dengan pembacaan tunggal
  const apiKeyEnc = nextEntry.api_key ? await encryptGatewaySecret(env, nextEntry.api_key) : '';
  const existingWebhookEnc = existing && existing.webhook_secret_enc ? String(existing.webhook_secret_enc) : '';
  const isSameActiveProvider = Boolean(existing && String(existing.provider || '').trim().toLowerCase() === provider);
  let webhookSecretEnc = existingWebhookEnc;
  if (!existingWebhookEnc && (provider === 'billplz' || provider === 'xendit') && nextEntry.webhook_secret) {
    webhookSecretEnc = await encryptGatewaySecret(env, nextEntry.webhook_secret);
  } else if (isSameActiveProvider && (provider === 'billplz' || provider === 'xendit') && rawWebhookSecret) {
    webhookSecretEnc = await encryptGatewaySecret(env, rawWebhookSecret);
  }
  const hasExtraVal = nextEntry.extra && Object.values(nextEntry.extra).some((v) => String(v || '').trim());
  const extraJsonEnc = hasExtraVal ? await encryptGatewaySecret(env, JSON.stringify(nextEntry.extra)) : '';

  // Kolom webhook secret terpisah untuk Midtrans dan ToyyibPay (dipertahankan saat ganti provider)
  const midtransWebhookSecretEnc = (provider === 'midtrans' && rawWebhookSecret)
    ? await encryptGatewaySecret(env, rawWebhookSecret)
    : ((existing && existing.midtrans_webhook_secret_enc)
      ? String(existing.midtrans_webhook_secret_enc)
      : (keysMap.midtrans && keysMap.midtrans.webhook_secret ? await encryptGatewaySecret(env, keysMap.midtrans.webhook_secret) : ''));
  const toyyibpayWebhookSecretEnc = (provider === 'toyyibpay' && rawWebhookSecret)
    ? await encryptGatewaySecret(env, rawWebhookSecret)
    : ((existing && existing.toyyibpay_webhook_secret_enc)
      ? String(existing.toyyibpay_webhook_secret_enc)
      : (keysMap.toyyibpay && keysMap.toyyibpay.webhook_secret ? await encryptGatewaySecret(env, keysMap.toyyibpay.webhook_secret) : ''));

  const now = new Date().toISOString();
  const autoNegara = preset.kode;
  if (existing) {
    await d1Run(
      env,
      'UPDATE payment_gateway_config SET negara = ?, aktif = ?, provider = ?, mode = ?, api_key_enc = ?, webhook_secret_enc = ?, midtrans_webhook_secret_enc = ?, toyyibpay_webhook_secret_enc = ?, extra_json_enc = ?, provider_keys_enc = ?, midtrans_va_channels = ?, updated_at = ? WHERE kedai = ?',
      [autoNegara, aktif ? 1 : 0, provider, mode, apiKeyEnc, webhookSecretEnc, midtransWebhookSecretEnc, toyyibpayWebhookSecretEnc, extraJsonEnc, providerKeysEnc, midtransVaChannelsJson, now, cleanKode]
    );
  } else {
    await d1Run(
      env,
      'INSERT INTO payment_gateway_config (id, kedai, negara, aktif, provider, mode, api_key_enc, webhook_secret_enc, midtrans_webhook_secret_enc, toyyibpay_webhook_secret_enc, extra_json_enc, provider_keys_enc, midtrans_va_channels, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [makeRowIdSafe(), cleanKode, autoNegara, aktif ? 1 : 0, provider, mode, apiKeyEnc, webhookSecretEnc, midtransWebhookSecretEnc, toyyibpayWebhookSecretEnc, extraJsonEnc, providerKeysEnc, midtransVaChannelsJson, now]
    );
  }
  const saved = await loadGatewayConfigRow(env, cleanKode);
  return {
    ok: true,
    negara: autoNegara,
    config: await buildGatewayConfigForBos(env, saved, cleanKode, '', autoNegara),
  };
}

async function getGatewayStatusPublic(env, kedai) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const [gwRow, pengRow, negaraInfo] = await Promise.all([
    loadGatewayConfigRow(env, cleanKode),
    d1First(env, 'pengaturan', 'SELECT qr_bayar_url, no_rekening FROM pengaturan WHERE kedai = ? LIMIT 1', [cleanKode]),
    getShopNegara(env, cleanKode),
  ]);
  const provider = gwRow && SUPPORTED_GATEWAY_PROVIDERS.includes(gwRow.provider) ? gwRow.provider : '';
  const hasApiKey = Boolean(gwRow && String(gwRow.api_key_enc || '').trim());
  const hasWebhookSecret = Boolean(gwRow && getDedicatedWebhookSecretEnc(gwRow, provider));
  const hasExtra = Boolean(gwRow && String(gwRow.extra_json_enc || '').trim());
  const providerAllowed = Boolean(provider && isGatewayProviderAllowedForNegara(provider, negaraInfo.negara));
  const caraAAktif = Boolean(
    gwRow &&
    Number(gwRow.aktif) === 1 &&
    providerAllowed &&
    isGatewayConfigured(provider, { hasApiKey, hasWebhookSecret, hasExtra })
  );
  const qrStatisTersedia = Boolean(
    pengRow && (String(pengRow.qr_bayar_url || '').trim() || String(pengRow.no_rekening || '').trim())
  );

  // Ketersediaan VA (ID: Midtrans/Xendit) dan FPX (MY: Billplz/ToyyibPay)
  let vaAvailable = false;
  let vaBanks = [];
  let fpxAvailable = false;
  let fpxBanks = [];
  let fpxBypassActive = false;
  if (gwRow && Number(gwRow.aktif) === 1) {
    const keysMap = await loadProviderKeysMap(env, gwRow);
    const ready = (p) => {
      const e = keysMap[p] || {};
      const hk = Boolean(String(e.api_key || '').trim());
      const hw = Boolean(String(e.webhook_secret || '').trim());
      const he = Boolean(e.extra && Object.values(e.extra).some((v) => String(v || '').trim()));
      return isGatewayConfigured(p, { hasApiKey: hk, hasWebhookSecret: hw, hasExtra: he });
    };
    if (negaraInfo.negara === 'ID') {
      const midReady = ready('midtrans');
      const xenReady = ready('xendit');
      if (midReady || xenReady) {
        vaAvailable = true;
        const cfgCh = normalizeMidtransVaChannels(gwRow.midtrans_va_channels);
        if (xenReady || !cfgCh.length) {
          vaBanks = VA_BANKS_ID.slice();
        } else {
          vaBanks = VA_BANKS_ID.filter((b) => cfgCh.includes(b.code));
        }
      }
    } else if (negaraInfo.negara === 'MY') {
      const billReady = ready('billplz');
      const toyReady = ready('toyyibpay');
      if (billReady || toyReady) {
        fpxAvailable = true;
        fpxBanks = FPX_BANKS_MY.slice();
        if (billReady && GATEWAY_ADAPTERS.billplz && typeof GATEWAY_ADAPTERS.billplz.fetchActiveFpxBanks === 'function') {
          const billEntry = keysMap.billplz || {};
          const gwCheck = await GATEWAY_ADAPTERS.billplz.fetchActiveFpxBanks({
            apiKey: String(billEntry.api_key || '').trim(),
            mode: gwRow.mode,
          });
          if (gwCheck && gwCheck.ok && Array.isArray(gwCheck.activeBanks) && gwCheck.activeBanks.length > 0) {
            fpxBanks = gwCheck.activeBanks.map((b) => ({ code: b.code, name: b.name }));
            fpxBypassActive = true;
          } else {
            fpxBypassActive = false;
          }
        } else {
          fpxBypassActive = false;
        }
      }
    }
  }

  return {
    ok: true,
    negara: negaraInfo.negara,
    cara_a_aktif: caraAAktif,
    provider: caraAAktif ? provider : '',
    flow: caraAAktif ? getGatewayFlow(provider) : '',
    qr_statis_tersedia: qrStatisTersedia,
    va_available: vaAvailable,
    va_banks: vaBanks,
    fpx_available: fpxAvailable,
    fpx_banks: fpxBanks,
    fpx_bypass_active: fpxBypassActive,
    expiry_minutes: DYNAMIC_PAYMENT_EXPIRY_MINUTES,
  };
}

// Sesi meja untuk mengikat create-dynamic & check-dynamic agar order meja lain tidak bisa diakses
function getMejaTokenFromRequest(request, body) {
  const fromHdr = request && request.headers ? String(request.headers.get('x-meja-token') || '').trim() : '';
  if (fromHdr) return fromHdr;
  return String((body && (body.meja_session_token || body.mejaToken)) || '').trim();
}

async function attachOrderToMejaSession(env, { kedai, meja, orderId = '', orderIds = [], token = '' }) {
  if (!env || !env.ADMIN_KV) return '';
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const cleanMeja = String(meja || '').trim();
  const incomingIds = Array.from(new Set([
    ...(orderId ? [String(orderId).trim()] : []),
    ...(Array.isArray(orderIds) ? orderIds.map((x) => String(x || '').trim()) : []),
  ].filter(Boolean)));
  if (!cleanKode || !cleanMeja || !incomingIds.length) return '';

  let useToken = String(token || '').trim();
  let rec = null;
  if (useToken) {
    rec = await env.ADMIN_KV.get('meja_sess:' + useToken, 'json');
    if (rec && (rec.kedai !== cleanKode || rec.meja !== cleanMeja)) {
      // Token tidak cocok dengan meja/warung ini -> buat sesi baru agar tidak tercampur antar meja
      useToken = '';
      rec = null;
    }
  }
  if (!useToken || !rec) {
    useToken = 'ms_' + randomTokenHex(20);
    rec = { kedai: cleanKode, meja: cleanMeja, order_ids: [], created_at: new Date().toISOString() };
  }
  const setIds = new Set(Array.isArray(rec.order_ids) ? rec.order_ids : []);
  for (const oid of incomingIds) setIds.add(oid);
  rec.order_ids = Array.from(setIds).slice(-100);
  rec.updated_at = new Date().toISOString();
  await env.ADMIN_KV.put('meja_sess:' + useToken, JSON.stringify(rec), { expirationTtl: MEJA_SESSION_TTL_SEC });
  return useToken;
}

async function verifyMejaSession(env, token, expectedKode = '', expectedMeja = '') {
  if (!env || !env.ADMIN_KV) {
    console.error('[config] ADMIN_KV belum tersedia untuk verifikasi sesi meja.');
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return { ok: false, status: 401, error: 'Token sesi meja wajib disertakan.' };
  }
  const rec = await env.ADMIN_KV.get('meja_sess:' + cleanToken, 'json');
  if (!rec || !rec.kedai || !rec.meja) {
    return { ok: false, status: 401, error: 'Sesi meja tidak valid atau sudah berakhir.' };
  }
  if (expectedKode && String(rec.kedai).toUpperCase() !== String(expectedKode).trim().toUpperCase()) {
    return { ok: false, status: 403, error: 'Sesi meja berbeda kedai.' };
  }
  if (expectedMeja && String(rec.meja) !== String(expectedMeja).trim()) {
    return { ok: false, status: 403, error: 'Sesi meja tidak cocok dengan meja tujuan.' };
  }
  return {
    ok: true,
    token: cleanToken,
    tokenHash: await sha256Hex(cleanToken),
    kedai: String(rec.kedai).toUpperCase(),
    meja: String(rec.meja),
    orderIds: new Set(Array.isArray(rec.order_ids) ? rec.order_ids.map(String) : []),
  };
}

const RECONCILE_MIN_AGE_MS = 20 * 1000;
const RECONCILE_COOLDOWN_MS = 15 * 1000;
const _lastReconcileAt = new Map();

async function reconcilePendingDynamicPayment(env, ctx, tx, { nowMs = Date.now(), force = false } = {}) {
  if (!tx || String(tx.status || '').toLowerCase() !== 'pending') return { checked: false };
  const cleanRef = String(tx.payment_ref || '').trim();
  if (!cleanRef) return { checked: false };
  const createdMs = Date.parse(String(tx.created_at || ''));
  if (!force && Number.isFinite(createdMs) && (nowMs - createdMs) < RECONCILE_MIN_AGE_MS) {
    return { checked: false, reason: 'too_fresh' };
  }
  const prevAt = _lastReconcileAt.get(cleanRef) || 0;
  if (!force && (nowMs - prevAt) < RECONCILE_COOLDOWN_MS) {
    return { checked: false, reason: 'cooldown' };
  }
  const adapter = GATEWAY_ADAPTERS[String(tx.provider || '').toLowerCase()];
  if (!adapter || typeof adapter.fetchStatus !== 'function') return { checked: false, reason: 'unsupported' };
  const gwRow = await loadGatewayConfigRow(env, tx.kedai);
  if (!gwRow || String(gwRow.provider || '').toLowerCase() !== String(tx.provider || '').toLowerCase()) {
    return { checked: false, reason: 'no_config' };
  }
  _lastReconcileAt.set(cleanRef, nowMs);
  if (_lastReconcileAt.size > 500) {
    const oldest = _lastReconcileAt.keys().next().value;
    if (oldest) _lastReconcileAt.delete(oldest);
  }
  let apiKey = '';
  try {
    const resolved = await resolveProviderSecrets(env, gwRow, tx.provider);
    apiKey = resolved.apiKey;
  } catch (_) { return { checked: false }; }
  if (!apiKey) return { checked: false };
  let event = null;
  try {
    event = await adapter.fetchStatus({
      apiKey,
      mode: gwRow.mode || 'sandbox',
      providerTxId: tx.provider_tx_id || '',
      paymentRef: cleanRef,
    });
  } catch (_) {
    return { checked: true, error: 'fetch_failed' };
  }
  if (!event || (event.status !== 'paid' && event.status !== 'expired' && event.status !== 'failed')) {
    return { checked: true, status: event ? event.status : 'pending' };
  }
  const res = await applyVerifiedGatewayEvent(env, ctx, tx, event, { nowMs, skipExpireCheck: true });
  return { checked: true, applied: true, result: res };
}

// Kedaluwarsa malas (lazy on-demand, tanpa bergantung pada cron Cloudflare Workers):
// Dipanggil saat check-dynamic, create-dynamic, webhook, dan order/list.
async function expireStaleDynamicPayments(env, { kedai = '', meja = '', paymentRef = '', nowMs = Date.now(), ctx = null } = {}) {
  if (!env || !env.DB) return { expiredCount: 0, cancelledOrderIds: [] };
  const nowIso = new Date(nowMs).toISOString();
  const where = ["status = 'pending'", 'expires_at <= ?'];
  const params = [nowIso];
  if (kedai) {
    where.push('kedai = ?');
    params.push(String(kedai).trim().toUpperCase());
  }
  if (meja) {
    where.push('meja = ?');
    params.push(String(meja).trim());
  }
  if (paymentRef) {
    where.push('payment_ref = ?');
    params.push(String(paymentRef).trim());
  }
  let staleRows = [];
  try {
    staleRows = await d1All(
      env,
      'payment_transactions',
      'SELECT * FROM payment_transactions WHERE ' + where.join(' AND ') + ' LIMIT 20',
      params
    );
  } catch (_) {
    // Jika migrasi 0002 belum dijalankan di DB lama, jangan ganggu jalur utama
    return { expiredCount: 0, cancelledOrderIds: [] };
  }
  if (!staleRows.length) return { expiredCount: 0, cancelledOrderIds: [] };

  let expiredCount = 0;
  const cancelledOrderIds = [];
  for (const tx of staleRows) {
    // Cek ulang status ke API provider sebelum membatalkan agar pembayaran sukses yang webhook-nya telat tidak ikut batal
    const rec = await reconcilePendingDynamicPayment(env, ctx, tx, { nowMs, force: true });
    if (rec && rec.applied && rec.result && (rec.result.tx_status === 'paid' || rec.result.issue_status === 'amount_mismatch')) {
      continue;
    }
    const claim = await d1Run(
      env,
      "UPDATE payment_transactions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'",
      [nowIso, tx.id]
    );
    if (claim && claim.meta && claim.meta.changes === 0) continue;
    expiredCount += 1;
    const orderIds = parseJsonSafe(tx.order_ids_json, []);
    if (Array.isArray(orderIds) && orderIds.length) {
      const stmts = [];
      for (const oid of orderIds) {
        const cleanId = String(oid || '').trim();
        if (!cleanId) continue;
        stmts.push(
          env.DB.prepare("UPDATE orders SET status = 'batal', updated_at = ? WHERE id = ? AND kedai = ? AND status = 'tunggu'")
            .bind(nowIso, cleanId, tx.kedai)
        );
      }
      if (stmts.length) {
        const results = await env.DB.batch(stmts);
        for (let i = 0; i < orderIds.length; i++) {
          const r = results[i];
          if (!r || !r.meta || r.meta.changes > 0) {
            const cid = String(orderIds[i]);
            cancelledOrderIds.push(cid);
            broadcastToKedai(env, ctx, tx.kedai, 'order_updated', { id: cid, status: 'batal' }, ALL_SHOP_ROLES);
          }
        }
      }
    }
  }
  return { expiredCount, cancelledOrderIds };
}

async function createDynamicPayment(env, { kedai, meja, orderIds, mejaToken, originUrl = '', method = '', bankCode = '', isKiosk = false, nowMs = Date.now(), ctx = null }) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const cleanMeja = String(meja || '').trim();
  const reqMethodRaw = String(method || '').trim().toLowerCase();
  const reqMethod = (reqMethodRaw === 'va' || reqMethodRaw === 'fpx' || reqMethodRaw === 'qr' || reqMethodRaw === 'qris')
    ? (reqMethodRaw === 'qris' ? 'qr' : reqMethodRaw)
    : '';
  const reqBank = String(bankCode || '').trim().toLowerCase();
  const sess = await verifyMejaSession(env, mejaToken, cleanKode);
  if (!sess.ok) return sess;
  if (cleanMeja && cleanMeja !== sess.meja) {
    return { ok: false, status: 403, error: 'Sesi meja tidak cocok dengan meja yang diminta.' };
  }
  const targetMeja = sess.meja;

  await expireStaleDynamicPayments(env, { kedai: cleanKode, meja: targetMeja, nowMs, ctx });

  const cleanIds = Array.from(new Set(
    (Array.isArray(orderIds) ? orderIds : []).map((x) => String(x || '').trim()).filter(Boolean)
  ));
  if (!cleanIds.length) {
    return { ok: false, status: 400, error: 'orderIds wajib diisi.' };
  }

  // Pastikan setiap order berasal dari sesi meja yang sama (tolak order meja lain!)
  for (const oid of cleanIds) {
    if (!sess.orderIds.has(oid)) {
      return { ok: false, status: 403, error: 'Order bukan milik sesi meja ini.' };
    }
  }

  const foundMap = await getD1RowsByIds(env, 'orders', cleanIds);
  const validOrders = [];
  for (const oid of cleanIds) {
    const o = foundMap.get(oid);
    if (!o) return { ok: false, status: 404, error: 'Order tidak ditemukan: ' + oid };
    if (String(o.kedai || '').trim().toUpperCase() !== cleanKode) {
      return { ok: false, status: 403, error: 'Order berbeda kedai.' };
    }
    if (String(o.meja || '').trim() !== targetMeja) {
      return { ok: false, status: 403, error: 'Tidak boleh membuat pembayaran untuk order meja lain.' };
    }
    if (String(o.status || '').toLowerCase() !== 'tunggu') {
      return { ok: false, status: 409, error: 'Order sudah diproses atau dibatalkan: ' + oid };
    }
    validOrders.push(o);
  }

  const hasKioskOrder = Boolean(isKiosk) || validOrders.some((o) => {
    const m = parseOrderMetaServer(o && o.items);
    return String(m.src || '').toLowerCase() === 'kiosk';
  });
  if (hasKioskOrder) {
    const kioskAccess = await checkKioskAccess(env, cleanKode, targetMeja);
    if (!kioskAccess.ok) {
      return { ok: false, status: kioskAccess.status || 403, code: kioskAccess.code, error: kioskAccess.error };
    }
  }

  const gwRow = await loadGatewayConfigRow(env, cleanKode);
  if (!gwRow || Number(gwRow.aktif) !== 1) {
    return { ok: false, status: 400, error: 'Pembayaran gateway (Cara A) belum diaktifkan oleh pemilik kedai.' };
  }
  const negaraInfo = await getShopNegara(env, cleanKode);
  if (reqMethod === 'va') {
    if (negaraInfo.negara !== 'ID') {
      return { ok: false, status: 400, code: 'METHOD_NEGARA_MISMATCH', error: 'Virtual Account hanya tersedia untuk toko Indonesia (ID).' };
    }
    if (!VA_BANKS_ID.some((b) => b.code === reqBank)) {
      return { ok: false, status: 400, error: 'Pilih bank Virtual Account yang valid: BCA, BNI, BRI, Permata, Mandiri, atau CIMB.' };
    }
  } else if (reqMethod === 'fpx') {
    if (negaraInfo.negara !== 'MY') {
      return { ok: false, status: 400, code: 'METHOD_NEGARA_MISMATCH', error: 'FPX hanya tersedia untuk toko Malaysia (MY).' };
    }
    if (!FPX_BANKS_MY.some((b) => b.code === reqBank)) {
      return { ok: false, status: 400, error: 'Pilih bank FPX yang valid: Maybank, CIMB, Public Bank, RHB, Hong Leong, atau AmBank.' };
    }
  }
  const primaryProvider = String(gwRow.provider || '').toLowerCase();
  if (!reqMethod) {
    if (!String(gwRow.api_key_enc || '').trim()) {
      return { ok: false, status: 400, error: 'Pembayaran gateway (Cara A) belum diaktifkan oleh pemilik kedai.' };
    }
    if (!GATEWAY_ADAPTERS[primaryProvider]) {
      return { ok: false, status: 400, error: 'Provider gateway tidak didukung: ' + primaryProvider };
    }
    if (!isGatewayProviderAllowedForNegara(primaryProvider, negaraInfo.negara)) {
      return {
        ok: false,
        status: 400,
        code: 'GATEWAY_NEGARA_MISMATCH',
        error: 'Provider gateway "' + primaryProvider + '" tidak tersedia untuk negara warung ini (' + negaraInfo.negara + ').',
      };
    }
  }
  const provider = reqMethod === 'va'
    ? (primaryProvider === 'xendit' ? 'xendit' : 'midtrans')
    : (reqMethod === 'fpx' ? (primaryProvider === 'toyyibpay' ? 'toyyibpay' : 'billplz') : primaryProvider);

  const [pajakSettingRow, currencyRow] = await Promise.all([
    d1First(env, 'settings', 'SELECT * FROM settings WHERE "key" = ? LIMIT 1', ['pajak_' + cleanKode]),
    getShopCurrency(env, cleanKode),
  ]);
  const pajakCfg = parseJsonSafe(pajakSettingRow && pajakSettingRow.value, {});

  let totalDenganPajak = 0;
  for (const o of validOrders) {
    const pr = computeSnapshotOrderPricing({
      existing: o,
      qtyOverride: Math.max(1, Math.floor(Number(o.qty) || 1)),
      pajakCfg,
      currency: currencyRow,
    });
    totalDenganPajak += Number(pr.totalDenganPajak) || 0;
  }
  const amountSen = Math.round(totalDenganPajak * 100);
  if (!Number.isFinite(amountSen) || amountSen <= 0) {
    return { ok: false, status: 400, error: 'Total pembayaran tidak valid.' };
  }

  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + DYNAMIC_PAYMENT_EXPIRY_MS).toISOString();
  const sortedReqIdsKey = JSON.stringify([...cleanIds].sort());

  // Satu meja satu pembayaran aktif: cek transaksi menunggu yang belum kedaluwarsa untuk warung+meja ini
  const activePendingRows = await d1All(
    env,
    'payment_transactions',
    "SELECT * FROM payment_transactions WHERE kedai = ? AND meja = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC",
    [cleanKode, targetMeja, nowIso]
  );
  const currencyFinal = String(currencyRow || (isIdrGatewayProvider(provider) ? 'IDR' : 'MYR'));
  for (const existingTx of activePendingRows) {
    const existingIdsRaw = parseJsonSafe(existingTx.order_ids_json, []);
    const existingIdsSorted = Array.isArray(existingIdsRaw)
      ? JSON.stringify(Array.from(new Set(existingIdsRaw.map((x) => String(x || '').trim()).filter(Boolean))).sort())
      : '[]';
    const isSameOrder = existingIdsSorted === sortedReqIdsKey;
    const isSameAmount = Number(existingTx.amount_sen) === amountSen;
    const existingMethod = String(existingTx.payment_method || '').toLowerCase();
    const isSameMethod = reqMethod
      ? (reqMethod === 'qr' ? (!existingMethod || existingMethod === 'qris' || existingMethod === 'checkout') : existingMethod === reqMethod)
      : true;
    const isSameBank = (reqMethod === 'va' || reqMethod === 'fpx')
      ? String(existingTx.bank_code || '').toLowerCase() === reqBank
      : true;
    const isSameProvider = (reqMethod === 'va' || reqMethod === 'fpx')
      ? true
      : String(existingTx.provider || '').toLowerCase() === provider;
    const hasNoIssue = !String(existingTx.issue_status || '').trim();
    if (isSameOrder && isSameAmount && isSameMethod && isSameBank && isSameProvider && hasNoIssue) {
      const reusedMethod = String(existingTx.payment_method || getGatewayFlow(existingTx.provider));
      return {
        ok: true,
        reused: true,
        payment_ref: existingTx.payment_ref,
        provider: existingTx.provider,
        flow: reusedMethod === 'va' ? 'va' : (reusedMethod === 'fpx' ? 'fpx' : getGatewayFlow(existingTx.provider)),
        payment_method: reusedMethod,
        bank_code: String(existingTx.bank_code || ''),
        bank_name: getBankDisplayName(reusedMethod, existingTx.bank_code),
        va_number: String(existingTx.va_number || ''),
        amount_sen: Number(existingTx.amount_sen) || 0,
        currency: String(existingTx.currency || currencyFinal),
        checkout_url: String(existingTx.checkout_url || ''),
        qr_string: String(existingTx.qr_string || ''),
        qr_url: String(existingTx.qr_url || ''),
        status: 'pending',
        expires_at: existingTx.expires_at,
      };
    }
  }
  if (activePendingRows.length) {
    const expireStmts = activePendingRows.map((oldTx) =>
      env.DB.prepare("UPDATE payment_transactions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'")
        .bind(nowIso, oldTx.id)
    );
    await env.DB.batch(expireStmts);
  }

  const keysMap = await loadProviderKeysMap(env, gwRow);
  const paymentRef = buildGatewayPaymentRef(cleanKode, nowMs);
  const callbackUrl = (String(originUrl || '').replace(/\/$/, '') || 'https://app.kasirmudah.app') + '/api/webhook/payment';
  const redirectUrl = (String(originUrl || '').replace(/\/$/, '') || 'https://app.kasirmudah.app')
    + '/menu.html?kode=' + encodeURIComponent(cleanKode)
    + '&meja=' + encodeURIComponent(targetMeja)
    + '&ref=' + encodeURIComponent(paymentRef);

  const txId = makeRowIdSafe();
  let charge = null;
  let usedProvider = provider;
  let usedPaymentMethod = reqMethod === 'va' ? 'va' : (reqMethod === 'fpx' ? 'fpx' : getGatewayFlow(provider));
  let lastErr = null;
  let lastSecrets = [];

  if (reqMethod === 'va') {
    const midChannels = normalizeMidtransVaChannels(gwRow.midtrans_va_channels);
    const vaCandidates = [];
    const midEntry = keysMap.midtrans || {};
    const midAllowed = (!midChannels.length || midChannels.includes(reqBank))
      && isGatewayConfigured('midtrans', {
        hasApiKey: Boolean(String(midEntry.api_key || '').trim()),
        hasWebhookSecret: Boolean(String(midEntry.webhook_secret || '').trim()),
        hasExtra: true,
      });
    const xenEntry = keysMap.xendit || {};
    const xenAllowed = isGatewayConfigured('xendit', {
      hasApiKey: Boolean(String(xenEntry.api_key || '').trim()),
      hasWebhookSecret: Boolean(String(xenEntry.webhook_secret || '').trim()),
      hasExtra: true,
    });
    if (midAllowed) vaCandidates.push('midtrans');
    if (xenAllowed) vaCandidates.push('xendit');
    if (!vaCandidates.length) {
      return { ok: false, status: 400, error: 'Belum ada provider Virtual Account (Midtrans/Xendit) yang lengkap untuk bank ini.' };
    }
    for (const cand of vaCandidates) {
      const entry = keysMap[cand] || {};
      const candAdapter = GATEWAY_ADAPTERS[cand];
      if (!candAdapter || typeof candAdapter.createVaCharge !== 'function') continue;
      usedProvider = cand;
      lastSecrets = [entry.api_key];
      try {
        charge = await candAdapter.createVaCharge({
          apiKey: String(entry.api_key || '').trim(),
          mode: gwRow.mode,
          paymentRef,
          amountSen,
          bankCode: reqBank,
          expiryMinutes: DYNAMIC_PAYMENT_EXPIRY_MINUTES,
          expiresAt,
          customerName: 'Meja ' + targetMeja,
        });
        break;
      } catch (err) {
        lastErr = err;
      }
    }
  } else if (reqMethod === 'fpx') {
    const fpxCandidates = [];
    const billEntry = keysMap.billplz || {};
    const billReady = isGatewayConfigured('billplz', {
      hasApiKey: Boolean(String(billEntry.api_key || '').trim()),
      hasWebhookSecret: Boolean(String(billEntry.webhook_secret || '').trim()),
      hasExtra: Boolean(billEntry.extra && String(billEntry.extra.collection_id || '').trim()),
    });
    const toyEntry = keysMap.toyyibpay || {};
    const toyReady = isGatewayConfigured('toyyibpay', {
      hasApiKey: Boolean(String(toyEntry.api_key || '').trim()),
      hasWebhookSecret: Boolean(String(toyEntry.webhook_secret || '').trim()),
      hasExtra: Boolean(toyEntry.extra && String(toyEntry.extra.category_code || '').trim()),
    });
    if (billReady) fpxCandidates.push('billplz');
    if (toyReady) fpxCandidates.push('toyyibpay');
    if (!fpxCandidates.length) {
      return { ok: false, status: 400, error: 'Belum ada provider FPX (Billplz/ToyyibPay) yang lengkap.' };
    }
    for (const cand of fpxCandidates) {
      const entry = keysMap[cand] || {};
      const candAdapter = GATEWAY_ADAPTERS[cand];
      if (!candAdapter || typeof candAdapter.createFpxCharge !== 'function') continue;
      usedProvider = cand;
      lastSecrets = [entry.api_key, entry.extra && entry.extra.category_code, entry.extra && entry.extra.collection_id];
      try {
        charge = await candAdapter.createFpxCharge({
          apiKey: String(entry.api_key || '').trim(),
          mode: gwRow.mode,
          extra: entry.extra || {},
          paymentRef,
          amountSen,
          bankCode: reqBank,
          expiryMinutes: DYNAMIC_PAYMENT_EXPIRY_MINUTES,
          expiresAt,
          description: 'Pesanan ' + targetMeja + ' (' + validOrders.length + ' item)',
          customerName: 'Meja ' + targetMeja,
          callbackUrl,
          redirectUrl,
        });
        break;
      } catch (err) {
        if (err && err.code === 'BILLPLZ_BANK_INACTIVE') {
          return {
            ok: false,
            status: 400,
            code: 'BILLPLZ_BANK_INACTIVE',
            error: String(err.message || 'Bank FPX tidak aktif di akun Billplz merchant.'),
            active_banks: Array.isArray(err.activeBanks) ? err.activeBanks.map((b) => ({ code: b.code, name: b.name })) : [],
          };
        }
        lastErr = err;
      }
    }
  } else {
    const adapter = GATEWAY_ADAPTERS[provider];
    const entry = keysMap[provider] || {};
    const apiKey = String(entry.api_key || '').trim();
    const extra = entry.extra && typeof entry.extra === 'object' ? entry.extra : {};
    lastSecrets = [apiKey, extra && extra.category_code, extra && extra.collection_id];
    try {
      charge = await adapter.createCharge({
        apiKey,
        mode: gwRow.mode,
        extra,
        paymentRef,
        amountSen,
        expiryMinutes: DYNAMIC_PAYMENT_EXPIRY_MINUTES,
        expiresAt,
        description: 'Pesanan ' + targetMeja + ' (' + validOrders.length + ' item)',
        customerName: 'Meja ' + targetMeja,
        callbackUrl,
        redirectUrl,
      });
    } catch (err) {
      lastErr = err;
    }
  }

  if (!charge) {
    const safeErr = sanitizeGatewayErrorMessage(lastErr || 'Gagal membuat tagihan.', lastSecrets);
    const issueNote = 'Gagal membuat tagihan ' + usedProvider.toUpperCase() + ': ' + safeErr;
    // Pesanan tetap tersimpan di status 'tunggu'; catat transaksi gagal agar kasir/bos bisa melihat statusnya
    try {
      await d1Run(
        env,
        'INSERT INTO payment_transactions (id, payment_ref, kedai, meja, order_ids_json, provider, provider_tx_id, amount_sen, currency, qr_string, qr_url, checkout_url, payment_method, bank_code, va_number, meja_session_hash, status, issue_status, issue_note, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          txId,
          paymentRef,
          cleanKode,
          targetMeja,
          JSON.stringify(cleanIds),
          usedProvider,
          '',
          amountSen,
          currencyFinal,
          '',
          '',
          '',
          usedPaymentMethod,
          reqBank,
          '',
          sess.tokenHash,
          'failed',
          'create_failed',
          issueNote.slice(0, 240),
          expiresAt,
          nowIso,
          nowIso,
        ]
      );
    } catch (_) {}
    broadcastToKedai(env, ctx, cleanKode, 'payment_issue', {
      type: 'create_failed',
      payment_ref: paymentRef,
      meja: targetMeja,
      provider: usedProvider,
      amount_sen: amountSen,
      note: issueNote.slice(0, 240),
    }, BOS_KASIR_ROLES);
    return {
      ok: false,
      status: 502,
      error: issueNote,
      payment_ref: paymentRef,
      tx_status: 'failed',
    };
  }

  const savedBankCode = String(charge.bankCode || reqBank || '');
  const savedVaNumber = String(charge.vaNumber || '');
  const savedMethod = String(charge.paymentMethod || usedPaymentMethod || '');

  await d1Run(
    env,
    'INSERT INTO payment_transactions (id, payment_ref, kedai, meja, order_ids_json, provider, provider_tx_id, amount_sen, currency, qr_string, qr_url, checkout_url, payment_method, bank_code, va_number, meja_session_hash, status, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      txId,
      paymentRef,
      cleanKode,
      targetMeja,
      JSON.stringify(cleanIds),
      usedProvider,
      String(charge.providerTxId || ''),
      amountSen,
      currencyFinal,
      String(charge.qrString || ''),
      String(charge.qrUrl || ''),
      String(charge.checkoutUrl || ''),
      savedMethod,
      savedBankCode,
      savedVaNumber,
      sess.tokenHash,
      'pending',
      expiresAt,
      nowIso,
      nowIso,
    ]
  );

  return {
    ok: true,
    payment_ref: paymentRef,
    provider: usedProvider,
    flow: charge.flow,
    payment_method: savedMethod,
    bank_code: savedBankCode,
    bank_name: String(charge.bankName || getBankDisplayName(savedMethod, savedBankCode)),
    va_number: savedVaNumber,
    amount_sen: amountSen,
    currency: currencyFinal,
    checkout_url: String(charge.checkoutUrl || ''),
    qr_string: String(charge.qrString || ''),
    qr_url: String(charge.qrUrl || ''),
    bank_selection_on_gateway: Boolean(charge.bankSelectionOnGateway),
    checkout_note: String(charge.checkoutNote || ''),
    status: 'pending',
    expires_at: expiresAt,
  };
}

async function checkDynamicPayment(env, { paymentRef, mejaToken, nowMs = Date.now(), ctx = null }) {
  const cleanRef = String(paymentRef || '').trim();
  if (!cleanRef) return { ok: false, status: 400, error: 'payment_ref wajib diisi.' };
  const sess = await verifyMejaSession(env, mejaToken);
  if (!sess.ok) return sess;

  await expireStaleDynamicPayments(env, { paymentRef: cleanRef, nowMs, ctx });

  let tx = await d1First(env, 'payment_transactions', 'SELECT * FROM payment_transactions WHERE payment_ref = ? LIMIT 1', [cleanRef]);
  if (!tx) return { ok: false, status: 404, error: 'Transaksi pembayaran tidak ditemukan.' };
  if (String(tx.kedai).toUpperCase() !== sess.kedai || String(tx.meja) !== sess.meja) {
    return { ok: false, status: 403, error: 'Tidak boleh memeriksa pembayaran meja lain.' };
  }
  if (!tx.meja_session_hash || tx.meja_session_hash !== sess.tokenHash) {
    return { ok: false, status: 403, error: 'Token sesi meja tidak cocok dengan transaksi ini.' };
  }

  // Jika masih menunggu > 20 detik, cek ulang status ke API penyedia (dibatasi jeda 15 detik)
  if (String(tx.status || '').toLowerCase() === 'pending') {
    const rec = await reconcilePendingDynamicPayment(env, ctx, tx, { nowMs });
    if (rec && rec.applied) {
      tx = await d1First(env, 'payment_transactions', 'SELECT * FROM payment_transactions WHERE payment_ref = ? LIMIT 1', [cleanRef]) || tx;
    }
  }

  const txMethod = String(tx.payment_method || getGatewayFlow(tx.provider));
  let noAntrian = '';
  let noAntrianList = [];
  if (String(tx.status || '').toLowerCase() === 'paid' || String(tx.status || '').toLowerCase() === 'lunas') {
    try {
      const txOrderIds = Array.from(new Set(
        (parseJsonSafe(tx.order_ids_json, []) || [])
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      )).slice(0, 50);
      if (txOrderIds.length && env && env.DB) {
        const ph = txOrderIds.map(() => '?').join(', ');
        const qRows = await d1All(
          env,
          'orders',
          `SELECT id, no_antrian FROM orders WHERE kedai = ? AND id IN (${ph})`,
          [sess.kedai, ...txOrderIds]
        );
        noAntrianList = Array.from(new Set(qRows.map((r) => String(r.no_antrian || '').trim()).filter(Boolean)));
        noAntrian = noAntrianList[0] || '';
      }
    } catch (_) {}
  }
  return {
    ok: true,
    payment_ref: tx.payment_ref,
    provider: tx.provider,
    flow: txMethod === 'va' ? 'va' : (txMethod === 'fpx' ? 'fpx' : getGatewayFlow(tx.provider)),
    payment_method: txMethod,
    bank_code: String(tx.bank_code || ''),
    bank_name: getBankDisplayName(txMethod, tx.bank_code),
    va_number: String(tx.va_number || ''),
    status: tx.status,
    no_antrian: noAntrian,
    no_antrian_list: noAntrianList,
    issue_status: String(tx.issue_status || ''),
    issue_note: String(tx.issue_note || ''),
    received_amount_sen: (tx.received_amount_sen === null || tx.received_amount_sen === undefined) ? null : Number(tx.received_amount_sen),
    amount_sen: Number(tx.amount_sen) || 0,
    currency: tx.currency,
    qr_string: tx.qr_string || '',
    qr_url: tx.qr_url || '',
    checkout_url: tx.checkout_url || '',
    bank_selection_on_gateway: txMethod === 'fpx' && (
      String(tx.provider || '').toLowerCase() === 'toyyibpay'
      || (String(tx.provider || '').toLowerCase() === 'billplz' && !String(tx.checkout_url || '').includes('auto_submit=true'))
    ),
    checkout_note: (txMethod === 'fpx' && String(tx.provider || '').toLowerCase() === 'toyyibpay')
      ? ('ToyyibPay tidak mendukung pilih bank langsung dari aplikasi. Silakan pilih bank ' + (getBankDisplayName(txMethod, tx.bank_code) || String(tx.bank_code || '').toUpperCase()) + ' di halaman pembayaran ToyyibPay.')
      : ((txMethod === 'fpx' && String(tx.provider || '').toLowerCase() === 'billplz' && !String(tx.checkout_url || '').includes('auto_submit=true'))
        ? ('Fitur pilih bank otomatis tidak aktif di akun Billplz ini. Silakan pilih bank ' + (getBankDisplayName(txMethod, tx.bank_code) || String(tx.bank_code || '').toUpperCase()) + ' di halaman pembayaran Billplz.')
        : ''),
    expires_at: tx.expires_at,
    paid_at: tx.paid_at || null,
  };
}

function detectGatewayPayloadRef(payload, headers) {
  for (const provider of SUPPORTED_GATEWAY_PROVIDERS) {
    const ref = GATEWAY_ADAPTERS[provider].extractPaymentRef(payload, headers);
    if (ref && isGatewayPaymentRef(ref)) return { paymentRef: ref, hintedProvider: provider };
  }
  return null;
}

function prepareWebhookEventInsert(env, { kedai, paymentRef, provider, eventKey, processedAt }) {
  return env.DB.prepare(
    'INSERT INTO webhook_events (id, kedai, payment_ref, provider, event_key, processed_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(
    makeRowIdSafe(),
    String(kedai || '').trim().toUpperCase(),
    String(paymentRef || '').trim(),
    String(provider || 'unknown').trim().toLowerCase(),
    String(eventKey || '').trim(),
    processedAt
  );
}

async function processGatewayWebhook(env, ctx, { payload, headers, paymentRef, hintedProvider = '', nowMs = Date.now() }) {
  const cleanRef = String(paymentRef || '').trim();
  const parsedKedai = parseKedaiFromPaymentRef(cleanRef);
  if (!parsedKedai) {
    return { ok: false, status: 400, error: 'Referensi pembayaran tidak valid.' };
  }
  const nowIso = new Date(nowMs).toISOString();

  const tx = await d1First(env, 'payment_transactions', 'SELECT * FROM payment_transactions WHERE payment_ref = ? LIMIT 1', [cleanRef]);
  if (!tx) {
    // Referensi KMP-... tidak dikenal: bila konfigurasi warung & penyedia cocok, tetap tolak tanda tangan palsu (401).
    // Jika tanda tangan valid atau konfigurasi tidak tersedia, catat di webhook_events (upaya terbaik) & balas 200 agar gateway berhenti mencoba ulang.
    const safeHint = SUPPORTED_GATEWAY_PROVIDERS.includes(String(hintedProvider || '').toLowerCase())
      ? String(hintedProvider).toLowerCase()
      : '';
    const gwUnknown = await loadGatewayConfigRow(env, parsedKedai);
    if (gwUnknown && safeHint && String(gwUnknown.provider || '').toLowerCase() === safeHint) {
      const hintAdapter = GATEWAY_ADAPTERS[safeHint];
      const { webhookSecret } = await resolveProviderSecrets(env, gwUnknown, safeHint);
      const sigCheck = await hintAdapter.verifyWebhook({ payload, headers, webhookSecret });
      if (!sigCheck.ok) {
        return { ok: false, status: 401, error: sigCheck.error || 'Tanda tangan webhook tidak valid.' };
      }
    }
    const hintAdapter = safeHint ? GATEWAY_ADAPTERS[safeHint] : null;
    const parsedHint = hintAdapter ? hintAdapter.parseWebhookEvent(payload) : null;
    const unknownTxId = (parsedHint && parsedHint.providerTxId) || 'na';
    const unknownEventKey = (safeHint || 'unknown') + ':' + cleanRef + ':' + unknownTxId + ':unknown_ref';
    let recorded = false;
    try {
      await d1Run(
        env,
        'INSERT INTO webhook_events (id, kedai, payment_ref, provider, event_key, processed_at) VALUES (?, ?, ?, ?, ?, ?)',
        [makeRowIdSafe(), parsedKedai, cleanRef, safeHint || 'unknown', unknownEventKey, nowIso]
      );
      recorded = true;
    } catch (err) {
      if (isDuplicateConstraintError(err)) recorded = true;
    }
    return {
      ok: true,
      status: 200,
      unknownRef: true,
      recorded,
      payment_ref: cleanRef,
    };
  }

  if (String(tx.kedai || '').toUpperCase() !== parsedKedai) {
    return { ok: false, status: 401, error: 'Referensi pembayaran tidak cocok dengan identitas kedai.' };
  }

  const adapter = GATEWAY_ADAPTERS[String(tx.provider || '').toLowerCase()];
  if (!adapter) {
    return { ok: false, status: 400, error: 'Provider transaksi tidak dikenal.' };
  }

  const gwRow = await loadGatewayConfigRow(env, tx.kedai);
  if (!gwRow) {
    return { ok: false, status: 401, error: 'Konfigurasi gateway kedai tidak ditemukan.' };
  }
  const txProv = String(tx.provider || '').toLowerCase();
  const txNegara = String(((await getShopNegara(env, tx.kedai)) || {}).negara || '').trim().toUpperCase();
  if (!isGatewayProviderAllowedForNegara(txProv, txNegara)) {
    return { ok: false, status: 401, error: 'Provider webhook tidak sesuai dengan negara kedai.' };
  }

  const { webhookSecret } = await resolveProviderSecrets(env, gwRow, txProv);

  const sigCheck = await adapter.verifyWebhook({ payload, headers, webhookSecret });
  if (!sigCheck.ok) {
    return { ok: false, status: 401, error: sigCheck.error || 'Tanda tangan webhook tidak valid.' };
  }

  const event = adapter.parseWebhookEvent(payload);
  return await applyVerifiedGatewayEvent(env, ctx, tx, event, { nowMs, skipExpireCheck: false });
}

async function applyVerifiedGatewayEvent(env, ctx, tx, event, { nowMs = Date.now(), skipExpireCheck = false } = {}) {
  const cleanRef = String(tx.payment_ref || '').trim();
  const nowIso = new Date(nowMs).toISOString();

  // Cek kedaluwarsa sebelum memproses pembayaran
  if (!skipExpireCheck) {
    await expireStaleDynamicPayments(env, { paymentRef: cleanRef, nowMs, ctx });
  }
  const freshTx = await d1First(env, 'payment_transactions', 'SELECT * FROM payment_transactions WHERE id = ? LIMIT 1', [tx.id]);

  // Pra-cek idempoten hanya baca (insert webhook_events selalu masuk ke batch atomik bersama perubahan data)
  const existingEvt = await d1First(env, 'webhook_events', 'SELECT id FROM webhook_events WHERE event_key = ? LIMIT 1', [event.eventKey]);
  if (existingEvt) {
    return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: freshTx ? freshTx.status : tx.status };
  }

  const webhookEvtStmt = prepareWebhookEventInsert(env, {
    kedai: tx.kedai,
    paymentRef: cleanRef,
    provider: tx.provider,
    eventKey: event.eventKey,
    processedAt: nowIso,
  });

  // Refund / chargeback: catat audit & broadcast ke BOS saja; jangan ubah order/stok otomatis
  if (event.status === 'refund' || event.status === 'chargeback') {
    const issueNote = (event.status === 'chargeback' ? 'Chargeback' : 'Refund')
      + ' dari ' + tx.provider
      + (event.rawState ? ' (' + event.rawState + ')' : '')
      + (event.amountSen !== null ? ' nominal ' + event.amountSen + ' sen' : '');
    try {
      await env.DB.batch([
        webhookEvtStmt,
        env.DB.prepare(
          "UPDATE payment_transactions SET issue_status = ?, issue_note = ?, received_amount_sen = COALESCE(?, received_amount_sen), issue_resolved_at = NULL, issue_resolved_by = '', webhook_event_id = ?, updated_at = ? WHERE id = ?"
        ).bind(event.status, issueNote.slice(0, 240), event.amountSen, event.eventKey, nowIso, tx.id),
      ]);
    } catch (dupErr) {
      if (isDuplicateConstraintError(dupErr)) {
        return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: freshTx ? freshTx.status : tx.status };
      }
      throw dupErr;
    }
    broadcastToKedai(env, ctx, tx.kedai, 'payment_issue', {
      type: event.status,
      payment_ref: cleanRef,
      meja: tx.meja,
      provider: tx.provider,
      amount_sen: Number(tx.amount_sen) || 0,
      received_amount_sen: event.amountSen,
      note: issueNote.slice(0, 240),
    }, BOS_ONLY_ROLES);
    return {
      ok: true,
      status: 200,
      payment_ref: cleanRef,
      issue_status: event.status,
      tx_status: freshTx ? freshTx.status : tx.status,
      promotedCount: 0,
    };
  }

  // Status kedaluwarsa / gagal dari gateway
  if (event.status === 'expired' || event.status === 'failed') {
    if (freshTx && freshTx.status === 'paid') {
      return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: 'paid' };
    }
    const orderIds = parseJsonSafe(tx.order_ids_json, []);
    const cleanIds = Array.isArray(orderIds) ? orderIds.map((oid) => String(oid || '').trim()).filter(Boolean) : [];
    const batchStmts = [
      webhookEvtStmt,
      env.DB.prepare(
        "UPDATE payment_transactions SET status = ?, webhook_event_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
      ).bind(event.status, event.eventKey, nowIso, tx.id),
    ];
    for (const cid of cleanIds) {
      batchStmts.push(
        env.DB.prepare(
          "UPDATE orders SET status = 'batal', updated_at = ? WHERE id = ? AND kedai = ? AND status = 'tunggu' AND EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status = ? AND webhook_event_id = ?)"
        ).bind(nowIso, cid, tx.kedai, tx.id, event.status, event.eventKey)
      );
    }
    let results;
    try {
      results = await env.DB.batch(batchStmts);
    } catch (dupErr) {
      if (isDuplicateConstraintError(dupErr)) {
        return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: freshTx ? freshTx.status : tx.status };
      }
      throw dupErr;
    }
    for (let i = 0; i < cleanIds.length; i++) {
      const r = results[2 + i];
      if (r && r.meta && r.meta.changes > 0) {
        broadcastToKedai(env, ctx, tx.kedai, 'order_updated', { id: cleanIds[i], status: 'batal' }, ALL_SHOP_ROLES);
      }
    }
    return { ok: true, status: 200, payment_ref: cleanRef, tx_status: event.status, promotedCount: 0 };
  }

  // Selain paid (mis. pending / Billplz 'due' / challenge) -> abaikan
  if (event.status !== 'paid') {
    return { ok: true, status: 200, ignored: true, payment_ref: cleanRef, tx_status: event.status };
  }

  const receivedAmountSen = (event.amountSen === null || event.amountSen === undefined) ? null : Number(event.amountSen);
  const expectedAmountSen = Number(tx.amount_sen) || 0;

  // Bayar telat: transaksi sudah kedaluwarsa di server, tapi webhook lunas valid
  if (freshTx && freshTx.status === 'expired') {
    const lateNote = 'Bayar telat diterima setelah kedaluwarsa (' + tx.provider
      + (receivedAmountSen !== null ? ', ' + receivedAmountSen + ' sen' : '')
      + '). Order tetap batal, perlu refund/penanganan manual.';
    try {
      await env.DB.batch([
        webhookEvtStmt,
        env.DB.prepare(
          "UPDATE payment_transactions SET provider_tx_id = COALESCE(NULLIF(?, ''), provider_tx_id), webhook_event_id = ?, paid_at = ?, issue_status = 'paid_late', issue_note = ?, received_amount_sen = ?, updated_at = ? WHERE id = ? AND status = 'expired'"
        ).bind(event.providerTxId || '', event.eventKey, nowIso, lateNote.slice(0, 240), receivedAmountSen, nowIso, tx.id),
      ]);
    } catch (dupErr) {
      if (isDuplicateConstraintError(dupErr)) {
        return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: 'expired' };
      }
      throw dupErr;
    }
    broadcastToKedai(env, ctx, tx.kedai, 'payment_issue', {
      type: 'paid_late',
      payment_ref: cleanRef,
      meja: tx.meja,
      provider: tx.provider,
      amount_sen: expectedAmountSen,
      received_amount_sen: receivedAmountSen,
      paid_at: nowIso,
      note: lateNote.slice(0, 240),
    }, BOS_KASIR_ROLES);
    return { ok: true, status: 200, expired: true, paid_late: true, promotedCount: 0, payment_ref: cleanRef };
  }

  if (freshTx && freshTx.status === 'paid') {
    return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: 'paid' };
  }

  if (freshTx && freshTx.status !== 'pending') {
    try {
      await d1Run(
        env,
        'INSERT INTO webhook_events (id, kedai, payment_ref, provider, event_key, processed_at) VALUES (?, ?, ?, ?, ?, ?)',
        [makeRowIdSafe(), tx.kedai, cleanRef, tx.provider, event.eventKey, nowIso]
      );
    } catch (_) {}
    return { ok: true, status: 200, ignored: true, payment_ref: cleanRef, tx_status: freshTx.status };
  }

  // Validasi nominal wajib: jangan promosikan order jika nominal tidak ada atau kurang dari tagihan
  if (receivedAmountSen === null || !Number.isFinite(receivedAmountSen) || receivedAmountSen < expectedAmountSen) {
    const mismatchNote = 'Nominal pembayaran tidak cocok (' + tx.provider
      + ': diterima ' + (receivedAmountSen === null ? 'kosong' : receivedAmountSen + ' sen')
      + ', tagihan ' + expectedAmountSen + ' sen). Order tidak dikirim ke dapur.';
    try {
      await env.DB.batch([
        webhookEvtStmt,
        env.DB.prepare(
          "UPDATE payment_transactions SET provider_tx_id = COALESCE(NULLIF(?, ''), provider_tx_id), webhook_event_id = ?, issue_status = 'amount_mismatch', issue_note = ?, received_amount_sen = ?, issue_resolved_at = NULL, issue_resolved_by = '', updated_at = ? WHERE id = ? AND status = 'pending'"
        ).bind(event.providerTxId || '', event.eventKey, mismatchNote.slice(0, 240), receivedAmountSen, nowIso, tx.id),
      ]);
    } catch (dupErr) {
      if (isDuplicateConstraintError(dupErr)) {
        return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: freshTx ? freshTx.status : tx.status };
      }
      throw dupErr;
    }
    broadcastToKedai(env, ctx, tx.kedai, 'payment_issue', {
      type: 'amount_mismatch',
      payment_ref: cleanRef,
      meja: tx.meja,
      provider: tx.provider,
      amount_sen: expectedAmountSen,
      received_amount_sen: receivedAmountSen,
      note: mismatchNote.slice(0, 240),
    }, BOS_ONLY_ROLES);
    return {
      ok: true,
      status: 200,
      payment_ref: cleanRef,
      tx_status: freshTx ? freshTx.status : tx.status,
      issue_status: 'amount_mismatch',
      promotedCount: 0,
    };
  }

  // Siapkan pesanan & rencana potong stok (hanya baca) lalu eksekusi SATU batch atomik bersama webhook_events
  const orderIds = parseJsonSafe(tx.order_ids_json, []);
  const cleanIds = Array.isArray(orderIds) ? orderIds.map((x) => String(x || '').trim()).filter(Boolean) : [];
  const foundMap = await getD1RowsByIds(env, 'orders', cleanIds);
  const targetRows = cleanIds.map((oid) => foundMap.get(oid)).filter((r) => r && String(r.status || '').toLowerCase() === 'tunggu');

  let plan = null;
  if (targetRows.length) {
    const whAuth = { ok: true, kode: tx.kedai, role: 'bos', actorNama: 'WEBHOOK_' + tx.provider.toUpperCase() };
    plan = await buildVerifikasiOrdersPlan(env, whAuth, targetRows, {
      paksa: true,
      allowNegative: true,
      isWebhookBayar: true,
      allowSoldOut: true,
      sebabPrefix: 'Webhook ' + tx.provider,
      actorOverride: { oleh_role: 'sistem', oleh_nama: 'WEBHOOK_' + tx.provider.toUpperCase() },
      now: nowIso,
    });
  }

  const bayarLabel = 'QR_' + tx.provider.toUpperCase();
  const antrianMap = targetRows.length
    ? await assignNoAntrianForOrders(env, tx.kedai, targetRows)
    : new Map();
  const batchStmts = [
    webhookEvtStmt,
    env.DB.prepare(
      "UPDATE payment_transactions SET status = 'paid', provider_tx_id = COALESCE(NULLIF(?, ''), provider_tx_id), webhook_event_id = ?, paid_at = ?, received_amount_sen = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(event.providerTxId || '', event.eventKey, nowIso, receivedAmountSen, nowIso, tx.id),
  ];
  for (const row of targetRows) {
    const assignedNo = String(antrianMap.get(String(row.id)) || row.no_antrian || '').trim();
    batchStmts.push(
      env.DB.prepare(
        "UPDATE orders SET status = 'baru', bayar = ?, no_antrian = CASE WHEN TRIM(COALESCE(no_antrian, '')) != '' THEN no_antrian ELSE ? END, updated_at = ? WHERE id = ? AND kedai = ? AND status = 'tunggu' AND EXISTS (SELECT 1 FROM payment_transactions WHERE id = ? AND status = 'paid' AND webhook_event_id = ?)"
      ).bind(bayarLabel, assignedNo, nowIso, row.id, tx.kedai, tx.id, event.eventKey)
    );
  }
  if (plan && plan.ok && plan.stmts.length) {
    batchStmts.push(...plan.stmts);
  }

  let batchResults = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      batchResults = await env.DB.batch(batchStmts);
      break;
    } catch (bErr) {
      if (isDuplicateConstraintError(bErr)) {
        return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef, tx_status: 'paid' };
      }
      if (attempt === 0 && isCheckConstraintError(bErr)) {
        const migrated = await ensureMenusAllowNegativeStok(env);
        if (migrated) continue;
      }
      // Batch gagal -> pembatalan penuh SQLite/D1 termasuk webhook_events sehingga coba ulang gateway tidak terkunci
      throw bErr;
    }
  }

  const claimRes = batchResults ? batchResults[1] : null;
  if (claimRes && claimRes.meta && claimRes.meta.changes === 0) {
    return { ok: true, status: 200, duplicateIgnored: true, payment_ref: cleanRef };
  }

  const promotedIds = [];
  const promotedNoAntrian = [];
  for (let i = 0; i < targetRows.length; i++) {
    const res = batchResults ? batchResults[2 + i] : null;
    if (!res || !res.meta || res.meta.changes > 0) {
      promotedIds.push(targetRows[i].id);
      const outNo = String(targetRows[i].no_antrian || antrianMap.get(String(targetRows[i].id)) || '').trim();
      if (outNo) promotedNoAntrian.push(outNo);
      broadcastToKedai(env, ctx, tx.kedai, 'order_updated', { id: targetRows[i].id, status: 'baru', bayar: bayarLabel, no_antrian: outNo }, ALL_SHOP_ROLES);
    }
  }
  if (promotedNoAntrian.length) {
    broadcastLayarQueueUpdate(env, ctx, tx.kedai, promotedNoAntrian);
  }
  if (plan && plan.updatedMenus && plan.updatedMenus.length) {
    await broadcastMenuUpdates(env, ctx, tx.kedai, plan.updatedMenus, { preloaded: plan.preloaded });
  }

  // Mutasi otomatis ke akun E-wallet/QR saat webhook gateway lunas (idempotent per order, retry 1x + catat issue bila gagal)
  try {
    const promotedSet = new Set(promotedIds);
    const saleMutStmts = [];
    for (const row of targetRows) {
      if (!promotedSet.has(row.id)) continue;
      let amtSen = Math.round((Number(row.total) || 0) * 100);
      if (amtSen <= 0 && targetRows.length === 1) amtSen = Math.round(Number(tx.amount_sen) || 0);
      if (amtSen <= 0) continue;
      const ms = await buildOrderSaleMutasiStmts(env, {
        kedai: tx.kedai,
        orderId: row.id,
        totalSen: amtSen,
        bayar: bayarLabel,
        keterangan: `Gateway ${tx.provider.toUpperCase()} ${row.meja || ''} ${row.menu || ''}`.trim(),
        olehNama: 'WEBHOOK_' + tx.provider.toUpperCase(),
        mataUang: String(row.mata_uang || tx.currency || '').trim().toUpperCase(),
        now: nowIso,
      });
      saleMutStmts.push(...ms);
    }
    if (saleMutStmts.length) {
      let mutOk = false;
      let lastMutErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await env.DB.batch(saleMutStmts);
          mutOk = true;
          break;
        } catch (retryErr) {
          lastMutErr = retryErr;
        }
      }
      if (!mutOk) throw lastMutErr;
    }
  } catch (mErr) {
    const mutNote = ('Gagal catat mutasi otomatis setelah lunas (' + tx.provider + '): ' + String((mErr && mErr.message) || mErr)).slice(0, 240);
    console.error('gateway akun_mutasi gagal:', mutNote);
    try {
      await d1Run(
        env,
        "UPDATE payment_transactions SET issue_status = 'mutasi_gagal', issue_note = ?, issue_resolved_at = NULL, issue_resolved_by = '', updated_at = ? WHERE id = ? AND COALESCE(issue_status, '') = ''",
        [mutNote, nowIso, tx.id]
      );
    } catch (_) {}
    broadcastToKedai(env, ctx, tx.kedai, 'payment_issue', {
      type: 'mutasi_gagal',
      payment_ref: cleanRef,
      meja: tx.meja,
      provider: tx.provider,
      amount_sen: expectedAmountSen,
      received_amount_sen: receivedAmountSen,
      note: mutNote,
    }, BOS_ONLY_ROLES);
  }

  // Loyalty earn untuk Cara A saat webhook lunas (idempotent per order via ref_key UNIQUE)
  let loyaltyEarned = 0;
  try {
    const promotedSet = new Set(promotedIds);
    const byPhone = new Map();
    for (const row of targetRows) {
      if (!promotedSet.has(row.id)) continue;
      const meta = parseOrderMetaServer(row.items);
      const hp = String(meta.hp || '').trim();
      if (!hp) continue;
      if (!byPhone.has(hp)) byPhone.set(hp, { nama: String(row.pelayan || '').replace(/^QR:\s*/i, '').trim(), orders: [] });
      byPhone.get(hp).orders.push({
        id: row.id,
        totalSen: Math.max(0, Math.round((Number(row.total) || 0) * 100)),
      });
    }
    for (const [phone, group] of byPhone.entries()) {
      const lr = await awardLoyaltyPoints(env, tx.kedai, {
        phone,
        nama: group.nama,
        orders: group.orders,
        source: bayarLabel,
      });
      if (lr && lr.earned > 0) loyaltyEarned += lr.earned;
    }
  } catch (_) {}

  return {
    ok: true,
    status: 200,
    payment_ref: cleanRef,
    kedai: tx.kedai,
    provider: tx.provider,
    loyalty_earned: loyaltyEarned,
    tx_status: 'paid',
    promotedCount: promotedIds.length,
    orderIds: promotedIds,
  };
}

async function listPaymentIssues(env, kedai, { limit = 50 } = {}) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  if (!cleanKode || !env || !env.DB) return { ok: true, rows: [] };
  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));
  const rows = await d1All(
    env,
    'payment_transactions',
    "SELECT id, payment_ref, kedai, meja, provider, status, amount_sen, received_amount_sen, currency, issue_status, issue_note, paid_at, created_at, updated_at, issue_resolved_at, issue_resolved_by FROM payment_transactions WHERE kedai = ? AND COALESCE(issue_status, '') != '' AND COALESCE(issue_resolved_at, '') = '' ORDER BY updated_at DESC, created_at DESC LIMIT ?",
    [cleanKode, safeLimit]
  );
  return {
    ok: true,
    rows: rows.map((r) => ({
      id: r.id,
      payment_ref: r.payment_ref,
      kedai: r.kedai,
      meja: r.meja,
      provider: r.provider,
      status: r.status,
      amount_sen: Number(r.amount_sen) || 0,
      received_amount_sen: (r.received_amount_sen === null || r.received_amount_sen === undefined) ? null : Number(r.received_amount_sen),
      currency: String(r.currency || 'MYR'),
      issue_status: String(r.issue_status || ''),
      issue_note: String(r.issue_note || ''),
      paid_at: r.paid_at || null,
      created_at: r.created_at || '',
      updated_at: r.updated_at || '',
    })),
  };
}

async function resolvePaymentIssue(env, { kedai, paymentRef = '', id = '', resolvedBy = 'BOS', nowMs = Date.now(), ctx = null }) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const cleanRef = String(paymentRef || '').trim();
  const cleanId = String(id || '').trim();
  if (!cleanKode || (!cleanRef && !cleanId)) {
    return { ok: false, status: 400, error: 'payment_ref atau id wajib diisi.' };
  }
  const nowIso = new Date(nowMs).toISOString();
  const actor = String(resolvedBy || 'BOS').trim().slice(0, 80) || 'BOS';

  let row = null;
  if (cleanRef) {
    row = await d1First(
      env,
      'payment_transactions',
      "SELECT id, payment_ref, kedai, meja, issue_status, issue_resolved_at FROM payment_transactions WHERE kedai = ? AND payment_ref = ? AND COALESCE(issue_status, '') != '' LIMIT 1",
      [cleanKode, cleanRef]
    );
  } else {
    row = await d1First(
      env,
      'payment_transactions',
      "SELECT id, payment_ref, kedai, meja, issue_status, issue_resolved_at FROM payment_transactions WHERE kedai = ? AND id = ? AND COALESCE(issue_status, '') != '' LIMIT 1",
      [cleanKode, cleanId]
    );
  }
  if (!row) {
    return { ok: false, status: 404, error: 'Masalah pembayaran tidak ditemukan.' };
  }
  if (row.issue_resolved_at) {
    return { ok: false, status: 404, error: 'Masalah pembayaran sudah ditandai selesai.' };
  }

  const res = await d1Run(
    env,
    "UPDATE payment_transactions SET issue_resolved_at = ?, issue_resolved_by = ?, updated_at = ? WHERE id = ? AND kedai = ? AND COALESCE(issue_resolved_at, '') = ''",
    [nowIso, actor, nowIso, row.id, cleanKode]
  );
  if (res && res.meta && res.meta.changes === 0) {
    return { ok: false, status: 404, error: 'Masalah pembayaran sudah ditandai selesai.' };
  }

  broadcastToKedai(env, ctx, cleanKode, 'payment_issue', {
    type: 'resolved',
    payment_ref: row.payment_ref,
    meja: row.meja,
    issue_resolved_at: nowIso,
    issue_resolved_by: actor,
  }, BOS_ONLY_ROLES);

  return {
    ok: true,
    payment_ref: row.payment_ref,
    issue_resolved_at: nowIso,
    issue_resolved_by: actor,
  };
}

export {
  GATEWAY_ADAPTERS,
  SUPPORTED_GATEWAY_PROVIDERS,
  DYNAMIC_PAYMENT_EXPIRY_MINUTES,
  encryptGatewaySecret,
  decryptGatewaySecret,
  buildGatewayPaymentRef,
  parseKedaiFromPaymentRef,
  isGatewayPaymentRef,
  loadGatewayConfigRow,
  formatGatewayConfigForBos,
  buildGatewayConfigForBos,
  normalizeMidtransVaChannels,
  MIDTRANS_VA_CHANNELS_ALLOWED,
  saveGatewayConfig,
  getGatewayStatusPublic,
  getMejaTokenFromRequest,
  attachOrderToMejaSession,
  verifyMejaSession,
  expireStaleDynamicPayments,
  createDynamicPayment,
  checkDynamicPayment,
  detectGatewayPayloadRef,
  processGatewayWebhook,
  listPaymentIssues,
  resolvePaymentIssue,
};
