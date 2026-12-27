// tests/error-messages.test.mjs - Pengujian kamus error 2 bahasa (Inggris untuk user, Indonesia untuk Telegram)
import assert from 'node:assert/strict';
import {
  GENERIC_ERROR_MESSAGE,
  ERROR_MESSAGES,
  translateErrorMessage,
  formatTelegramErrorAlert,
} from '../worker/error-messages.mjs';
import { sendServerErrorAlertTelegram, handleUnhandledErrorSafe } from '../worker/alert.mjs';

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS:', name);
  } catch (err) {
    failed++;
    console.error('FAIL:', name, '-', err && err.message ? err.message : err);
  }
}

await check('1. Pesan user Bahasa Inggris sesuai contoh dan fallback default', () => {
  assert.equal(ERROR_MESSAGES.NEGARA_REQUIRED, 'Shop country not set. Go to Settings > Country, choose Malaysia / Indonesia');
  assert.equal(ERROR_MESSAGES.SHOP_NOT_FOUND, 'Shop code not found. Please re-enter code or scan QR again');
  assert.equal(ERROR_MESSAGES.TOKEN_EXPIRED, 'Session expired. Please login again');
  assert.equal(ERROR_MESSAGES.NETWORK_ERROR, 'Internet connection lost. Check wifi / data, then try again');
  assert.equal(GENERIC_ERROR_MESSAGE, 'Something went wrong. Please try again in a moment.');

  assert.equal(translateErrorMessage('NEGARA_REQUIRED'), ERROR_MESSAGES.NEGARA_REQUIRED);
  assert.equal(translateErrorMessage('SHOP_NOT_FOUND'), ERROR_MESSAGES.SHOP_NOT_FOUND);
  assert.equal(translateErrorMessage('TOKEN_EXPIRED'), ERROR_MESSAGES.TOKEN_EXPIRED);
  assert.equal(translateErrorMessage('NETWORK_ERROR'), ERROR_MESSAGES.NETWORK_ERROR);
  assert.equal(translateErrorMessage('UNKNOWN_MYSTERY_CODE_999'), 'Something went wrong. Please try again in a moment.');
  assert.equal(translateErrorMessage("TypeError: Cannot read properties of null (reading 'kode')"), ERROR_MESSAGES.NEGARA_REQUIRED);
  assert.equal(translateErrorMessage('Something exploded internally'), 'Something went wrong. Please try again in a moment.');
});

await check('2. Format alarm Telegram Bahasa Indonesia tanpa pesan teknis sistem', () => {
  const alertTxt = formatTelegramErrorAlert({
    kode_kedai: 'KM-DXN5-DRKP',
    waktu: '2026-12-27T12:00:00.000Z',
    endpoint: 'POST /api/gateway/config/get',
    error: "Cannot read properties of null (reading 'kode')",
  });
  assert.ok(alertTxt.startsWith('⚠️ Ada Error di KasirMudah\n'));
  assert.ok(alertTxt.includes('\nKedai: KM-DXN5-DRKP\n'));
  assert.ok(/\nWaktu: .+ WIB\n/.test(alertTxt));
  assert.ok(alertTxt.includes('\nMasalah: Data negara kedai kosong, jadi sistem gagal baca kode negara\n'));
  assert.ok(alertTxt.includes('\nDampak: '));
  assert.ok(alertTxt.includes('\nBahaya: Sedang\n'));
  assert.ok(alertTxt.includes('\nTindakan: '));
  assert.equal(alertTxt.includes('Cannot read properties'), false, 'bahasa teknis sistem tidak boleh bocor ke Telegram');

  const noShop = formatTelegramErrorAlert({
    kode_kedai: '',
    waktu: '2026-12-27T12:00:00.000Z',
    endpoint: 'GET /api/unknown',
    error: 'Unexpected crash [SECRET_REDACTED]',
  });
  assert.ok(noShop.includes('\nKedai: -\n'));
  assert.ok(noShop.includes('Ref: [SECRET_REDACTED]'));
});

await check('3. sendServerErrorAlertTelegram pakai format Indonesia, log D1 tetap bahasa Inggris sistem asli', async () => {
  const prevFetch = globalThis.fetch;
  const tgMessages = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.telegram.org')) {
      tgMessages.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const dbLogs = [];
    const env = {
      TELEGRAM_BOT_TOKEN: '123456:TESTTOKEN',
      TELEGRAM_CHAT_ID: '99999',
      DB: {
        prepare() {
          return {
            bind(...args) {
              return {
                async run() {
                  dbLogs.push(args);
                  return { success: true };
                },
              };
            },
          };
        },
      },
    };

    const tgRes = await sendServerErrorAlertTelegram(env, {
      kode_kedai: 'KM-DXN5-DRKP',
      waktu: '2026-12-27T12:00:00.000Z',
      endpoint: 'POST /api/gateway/config/get',
      error: "Cannot read properties of null (reading 'kode')",
    });
    assert.equal(tgRes.sent, true);
    assert.equal(tgMessages.length, 1);
    assert.ok(tgMessages[0].text.includes('⚠️ Ada Error di KasirMudah'));
    assert.ok(tgMessages[0].text.includes('Data negara kedai kosong, jadi sistem gagal baca kode negara'));
    assert.equal(tgMessages[0].text.includes('Cannot read properties'), false);

    await handleUnhandledErrorSafe(
      new Request('https://app.kasirmudah.app/api/gateway/config/get', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kode_warung: 'KM-DXN5-DRKP' }),
      }),
      env,
      {
        url: new URL('https://app.kasirmudah.app/api/gateway/config/get'),
        method: 'POST',
        path: '/api/gateway/config/get',
        err: new TypeError("Cannot read properties of null (reading 'kode')"),
        nowMs: Date.parse('2026-12-27T12:00:00.000Z'),
      }
    );
    assert.equal(dbLogs.length, 1);
    const savedDetail = JSON.parse(dbLogs[0][3]);
    assert.equal(savedDetail.error, "Cannot read properties of null (reading 'kode')", 'log teknis D1/Cloudflare wajib tetap asli');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

console.log(`=== RINGKASAN error-messages: ${passed}/${passed + failed} lulus ===`);
if (failed > 0) process.exit(1);
