// worker/alert.mjs - Email (Resend), Telegram bot, error alert cooldown, and unhandled error handler extracted from worker.mjs
import { isBackupSecretSet, sanitizeErrorMessage, getRedactSecretsFromEnv, escapeHtmlSimple, makeRowIdSafe } from './helpers.mjs';
import { d1Run } from './d1.mjs';
import { formatTelegramErrorAlert } from './error-messages.mjs';

const OTP_FROM_EMAIL = 'KasirMudah <otp@kasirmudah.app>';
function getOtpFromEmail(env) {
  const raw = String(env?.OTP_FROM_EMAIL || '').trim();
  if (!raw) return OTP_FROM_EMAIL;
  return raw.includes('<') ? raw : 'KasirMudah <' + raw + '>';
}

const ERROR_ALERT_COOLDOWN_MS = 15 * 60 * 1000; // max 1 alert (email/telegram) per jenis error per 15 menit

const errAlertMemCooldown = new Map();

async function computeErrorAlertSig(method, path, message) {
  const normMsg = String(message || '')
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, '#')
    .replace(/\b\d+\b/g, '#')
    .slice(0, 200);
  const raw = String(method || 'GET').toUpperCase() + ' ' + String(path || '/') + '|' + normMsg;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf)).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function extractKedaiFromRequestBestEffort(request, url) {
  try {
    const q = url?.searchParams?.get('kode_warung') || url?.searchParams?.get('kode') || url?.searchParams?.get('kedai') || '';
    if (q) return String(q).trim().toUpperCase().slice(0, 40);
  } catch (_) {}
  try {
    const ct = String(request?.headers?.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json') && request?.clone) {
      const b = await request.clone().json();
      const k = b?.kode_warung || b?.kode || b?.kedai || '';
      if (k) return String(k).trim().toUpperCase().slice(0, 40);
    }
  } catch (_) {}
  return '';
}

function formatServerErrorAlertText(info) {
  const waktu = String(info?.waktu || '');
  const kedai = String(info?.kode_kedai || '-');
  const endpoint = String(info?.endpoint || '-');
  const pesan = String(info?.error || 'Server error');
  return 'Terjadi error server yang tidak tertangani.\nWaktu: ' + waktu + '\nKedai: ' + kedai + '\nEndpoint: ' + endpoint + '\nPesan: ' + pesan;
}

async function sendServerErrorAlertEmail(env, info) {
  const alertEmail = String(env?.BACKUP_ALERT_EMAIL || '').trim();
  if (!isBackupSecretSet(alertEmail) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail)) {
    return { sent: false, reason: 'BACKUP_ALERT_EMAIL belum diset atau tidak valid' };
  }
  if (!isResendConfigured(env)) {
    return { sent: false, reason: 'RESEND_API_KEY belum diset' };
  }
  try {
    const waktu = String(info?.waktu || '');
    const kedai = String(info?.kode_kedai || '-');
    const endpoint = String(info?.endpoint || '-');
    const pesan = sanitizeErrorMessage(info?.error || 'Server error', getRedactSecretsFromEnv(env));
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + String(env.RESEND_API_KEY).trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: getOtpFromEmail(env),
        to: [alertEmail],
        subject: '[KasirMudah] SERVER_ERROR ' + endpoint,
        text: formatServerErrorAlertText({ ...info, error: pesan }),
        html: '<p><strong>Error Server KasirMudah</strong></p><ul><li>Waktu: ' + escapeHtmlSimple(waktu) + '</li><li>Kedai: ' + escapeHtmlSimple(kedai) + '</li><li>Endpoint: ' + escapeHtmlSimple(endpoint) + '</li><li>Pesan: ' + escapeHtmlSimple(pesan) + '</li></ul>',
      }),
    });
    if (!res.ok) return { sent: false, reason: 'Resend HTTP ' + res.status };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: sanitizeErrorMessage(err?.message || 'Gagal kirim alert email', getRedactSecretsFromEnv(env)) };
  }
}

function getTelegramConfig(env) {
  const token = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env?.TELEGRAM_CHAT_ID || '').trim();
  if (!isBackupSecretSet(token)) {
    return { ok: false, token: '', chatId, reason: 'TELEGRAM_BOT_TOKEN belum diset' };
  }
  if (/[\s/?#]/.test(token)) {
    return { ok: false, token: '', chatId, reason: 'TELEGRAM_BOT_TOKEN tidak valid' };
  }
  return { ok: true, token, chatId, reason: '' };
}

async function callTelegramBotApi(env, apiMethod, payload) {
  const cfg = getTelegramConfig(env);
  if (!cfg.ok) {
    return { sent: false, reason: cfg.reason };
  }
  try {
    const res = await fetch('https://api.telegram.org/bot' + cfg.token + '/' + apiMethod, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    if (!res.ok) return { sent: false, status: res.status, reason: 'Telegram HTTP ' + res.status };
    return { sent: true, status: res.status };
  } catch (err) {
    return { sent: false, reason: sanitizeErrorMessage(err?.message || 'Gagal kirim alert Telegram', getRedactSecretsFromEnv(env, [cfg.token])) };
  }
}

async function sendTelegramPaymentNotification(env, text, inlineButtons = null) {
  const cfg = getTelegramConfig(env);
  if (!cfg.ok || !isBackupSecretSet(cfg.chatId)) {
    return { sent: false, reason: 'TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diset' };
  }
  const payload = {
    chat_id: cfg.chatId,
    text: String(text || '').slice(0, 4000),
    disable_web_page_preview: true,
  };
  if (Array.isArray(inlineButtons) && inlineButtons.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineButtons };
  }
  return await callTelegramBotApi(env, 'sendMessage', payload);
}

const TELEGRAM_CAPTION_MAX_LEN = 1024;
const TELEGRAM_PHOTO_FALLBACK_NOTE = 'Foto gagal dilampirkan, cek di Panel Admin';

function appendPhotoFallbackNote(text) {
  const base = String(text || '').trim();
  if (!base) return TELEGRAM_PHOTO_FALLBACK_NOTE;
  if (base.includes(TELEGRAM_PHOTO_FALLBACK_NOTE)) return base;
  return base + '\n' + TELEGRAM_PHOTO_FALLBACK_NOTE;
}

function normalizePhotoBytes(photoBytes) {
  if (!photoBytes) return null;
  if (photoBytes instanceof Uint8Array) return photoBytes.byteLength > 0 ? photoBytes : null;
  if (photoBytes instanceof ArrayBuffer) return photoBytes.byteLength > 0 ? new Uint8Array(photoBytes) : null;
  if (ArrayBuffer.isView(photoBytes)) {
    const view = new Uint8Array(photoBytes.buffer, photoBytes.byteOffset, photoBytes.byteLength);
    return view.byteLength > 0 ? view : null;
  }
  return null;
}

async function sendTelegramPaymentPhoto(env, photoBytes, mimeType, filename, caption, inlineButtons = null) {
  const cfg = getTelegramConfig(env);
  if (!cfg.ok || !isBackupSecretSet(cfg.chatId)) {
    return { sent: false, photoSent: false, fallback: false, reason: 'TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diset' };
  }
  const bytes = normalizePhotoBytes(photoBytes);
  if (!bytes) {
    const fallbackRes = await sendTelegramPaymentNotification(env, appendPhotoFallbackNote(caption), inlineButtons);
    return { ...fallbackRes, photoSent: false, fallback: true, photoReason: 'foto_kosong' };
  }
  const safeMime = ['image/jpeg', 'image/png', 'image/webp'].includes(String(mimeType || '').toLowerCase())
    ? String(mimeType).toLowerCase()
    : 'image/jpeg';
  const safeFilename = String(filename || '').trim() || ('resi.' + (safeMime === 'image/png' ? 'png' : (safeMime === 'image/webp' ? 'webp' : 'jpg')));
  const safeCaption = String(caption || '').slice(0, TELEGRAM_CAPTION_MAX_LEN);
  try {
    const form = new FormData();
    form.append('chat_id', cfg.chatId);
    form.append('photo', new Blob([bytes], { type: safeMime }), safeFilename);
    form.append('caption', safeCaption);
    if (Array.isArray(inlineButtons) && inlineButtons.length > 0) {
      form.append('reply_markup', JSON.stringify({ inline_keyboard: inlineButtons }));
    }
    const res = await fetch('https://api.telegram.org/bot' + cfg.token + '/sendPhoto', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      const fallbackRes = await sendTelegramPaymentNotification(env, appendPhotoFallbackNote(caption), inlineButtons);
      return { ...fallbackRes, photoSent: false, fallback: true, photoStatus: res.status, photoReason: 'Telegram HTTP ' + res.status };
    }
    return { sent: true, status: res.status, photoSent: true, fallback: false };
  } catch (err) {
    const photoReason = sanitizeErrorMessage(err?.message || 'Gagal kirim foto Telegram', getRedactSecretsFromEnv(env, [cfg.token]));
    const fallbackRes = await sendTelegramPaymentNotification(env, appendPhotoFallbackNote(caption), inlineButtons);
    return { ...fallbackRes, photoSent: false, fallback: true, photoReason };
  }
}

async function answerTelegramCallback(env, callbackQueryId, text) {
  if (!callbackQueryId) return { sent: false, reason: 'callback_query_id kosong' };
  return await callTelegramBotApi(env, 'answerCallbackQuery', {
    callback_query_id: String(callbackQueryId),
    text: String(text || '').slice(0, 200),
  });
}

async function editTelegramMessageText(env, chatId, messageId, text) {
  if (!chatId || !messageId) return { sent: false, reason: 'chatId atau messageId kosong' };
  return await callTelegramBotApi(env, 'editMessageText', {
    chat_id: String(chatId),
    message_id: messageId,
    text: String(text || '').slice(0, 4000),
    disable_web_page_preview: true,
  });
}

async function editTelegramMessageCaption(env, chatId, messageId, caption) {
  if (!chatId || !messageId) return { sent: false, reason: 'chatId atau messageId kosong' };
  return await callTelegramBotApi(env, 'editMessageCaption', {
    chat_id: String(chatId),
    message_id: messageId,
    caption: String(caption || '').slice(0, TELEGRAM_CAPTION_MAX_LEN),
  });
}

async function sendServerErrorAlertTelegram(env, info) {
  const cfg = getTelegramConfig(env);
  if (!cfg.ok || !isBackupSecretSet(cfg.chatId)) {
    return { sent: false, reason: 'TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diset' };
  }
  const pesan = sanitizeErrorMessage(info?.error || 'Server error', getRedactSecretsFromEnv(env, [cfg.token]));
  const text = formatTelegramErrorAlert({ ...info, error: pesan });
  return await callTelegramBotApi(env, 'sendMessage', {
    chat_id: cfg.chatId,
    text,
    disable_web_page_preview: true,
  });
}


async function handleUnhandledErrorSafe(request, env, { url, method, path, err, nowMs }) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const waktu = new Date(now).toISOString();
  const endpoint = String(method || 'GET').toUpperCase() + ' ' + String(path || '/');
  const safeMsg = sanitizeErrorMessage(err?.message || String(err || 'Server error'), getRedactSecretsFromEnv(env));
  let kodeKedai = '';
  try {
    kodeKedai = await extractKedaiFromRequestBestEffort(request, url);
  } catch (_) {}
  const detailObj = {
    waktu,
    kode_kedai: kodeKedai,
    endpoint,
    error: safeMsg,
  };
  let logged = false;
  try {
    if (env?.DB) {
      const rid = makeRowIdSafe();
      await d1Run(
        env,
        'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [rid, kodeKedai || 'SYSTEM', 'SERVER_ERROR', JSON.stringify(detailObj), 'server', '', endpoint, waktu, waktu]
      );
      logged = true;
    }
  } catch (_) {}

  let alertSent = false;
  let emailSent = false;
  let telegramSent = false;
  let throttled = false;
  try {
    const sig = await computeErrorAlertSig(method, path, safeMsg);
    const kvKey = 'err_alert:' + sig;
    let inCooldown = false;
    if (env?.ADMIN_KV) {
      try {
        const hit = await env.ADMIN_KV.get(kvKey, 'json');
        if (hit && hit.expiresAt && hit.expiresAt > now) inCooldown = true;
      } catch (_) {}
    }
    if (!inCooldown) {
      const memExp = errAlertMemCooldown.get(kvKey) || 0;
      if (memExp > now) inCooldown = true;
    }
    if (inCooldown) {
      throttled = true;
    } else {
      const expAt = now + ERROR_ALERT_COOLDOWN_MS;
      errAlertMemCooldown.set(kvKey, expAt);
      if (env?.ADMIN_KV) {
        try {
          await env.ADMIN_KV.put(kvKey, JSON.stringify({ sentAt: now, expiresAt: expAt }), {
            expirationTtl: Math.floor(ERROR_ALERT_COOLDOWN_MS / 1000),
          });
        } catch (_) {}
      }
      const [mailSettled, tgSettled] = await Promise.allSettled([
        sendServerErrorAlertEmail(env, detailObj),
        sendServerErrorAlertTelegram(env, detailObj),
      ]);
      emailSent = mailSettled.status === 'fulfilled' && Boolean(mailSettled.value && mailSettled.value.sent);
      telegramSent = tgSettled.status === 'fulfilled' && Boolean(tgSettled.value && tgSettled.value.sent);
      alertSent = emailSent || telegramSent;
    }
  } catch (_) {}
  return { logged, alertSent, emailSent, telegramSent, throttled, detail: detailObj };
}

function formatBackupAlertText(detail, env) {
  const dateYmd = String(detail?.date || '');
  const reason = sanitizeErrorMessage(detail?.error || 'Backup gagal', getRedactSecretsFromEnv(env));
  const source = String(detail?.source || 'cron');
  const key = String(detail?.dailyKey || '');
  return 'Backup D1 gagal.\nTanggal: ' + dateYmd + '\nSumber: ' + source + '\nKey target: ' + key + '\nAlasan: ' + reason;
}

async function sendBackupAlertEmail(env, detail) {
  const alertEmail = String(env?.BACKUP_ALERT_EMAIL || '').trim();
  if (!isBackupSecretSet(alertEmail) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail)) {
    return { sent: false, reason: 'BACKUP_ALERT_EMAIL belum diset atau tidak valid' };
  }
  if (!isResendConfigured(env)) {
    return { sent: false, reason: 'RESEND_API_KEY belum diset' };
  }
  try {
    const dateYmd = String(detail?.date || '');
    const reason = sanitizeErrorMessage(detail?.error || 'Backup gagal', getRedactSecretsFromEnv(env));
    const source = String(detail?.source || 'cron');
    const key = String(detail?.dailyKey || '');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + String(env.RESEND_API_KEY).trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: getOtpFromEmail(env),
        to: [alertEmail],
        subject: '[KasirMudah] BACKUP_FAIL ' + dateYmd,
        text: formatBackupAlertText({ ...detail, error: reason }, env),
        html: '<p><strong>Backup D1 KasirMudah GAGAL</strong></p><ul><li>Tanggal: ' + escapeHtmlSimple(dateYmd) + '</li><li>Sumber: ' + escapeHtmlSimple(source) + '</li><li>Target: ' + escapeHtmlSimple(key) + '</li><li>Alasan: ' + escapeHtmlSimple(reason) + '</li></ul>',
      }),
    });
    if (!res.ok) return { sent: false, reason: 'Resend HTTP ' + res.status };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: sanitizeErrorMessage(err?.message || 'Gagal kirim alert email', getRedactSecretsFromEnv(env)) };
  }
}

async function sendBackupAlertTelegram(env, detail) {
  const cfg = getTelegramConfig(env);
  if (!cfg.ok || !isBackupSecretSet(cfg.chatId)) {
    return { sent: false, reason: 'TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diset' };
  }
  const dateYmd = String(detail?.date || '');
  const reason = sanitizeErrorMessage(detail?.error || 'Backup gagal', getRedactSecretsFromEnv(env, [cfg.token]));
  const text = '[KasirMudah] BACKUP_FAIL ' + dateYmd + '\n' + formatBackupAlertText({ ...detail, error: reason }, env);
  return await callTelegramBotApi(env, 'sendMessage', {
    chat_id: cfg.chatId,
    text,
    disable_web_page_preview: true,
  });
}

function isResendConfigured(env) {
  const key = String(env?.RESEND_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('REPLACE_') && !key.startsWith('YOUR_'));
}

export {
  OTP_FROM_EMAIL,
  getOtpFromEmail,
  ERROR_ALERT_COOLDOWN_MS,
  errAlertMemCooldown,
  computeErrorAlertSig,
  extractKedaiFromRequestBestEffort,
  formatServerErrorAlertText,
  sendServerErrorAlertEmail,
  getTelegramConfig,
  callTelegramBotApi,
  TELEGRAM_CAPTION_MAX_LEN,
  sendTelegramPaymentNotification,
  sendTelegramPaymentPhoto,
  answerTelegramCallback,
  editTelegramMessageText,
  editTelegramMessageCaption,
  sendServerErrorAlertTelegram,
  handleUnhandledErrorSafe,
  formatBackupAlertText,
  sendBackupAlertEmail,
  sendBackupAlertTelegram,
  isResendConfigured,
};
