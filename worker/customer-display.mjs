// worker/customer-display.mjs - Customer Display / Layar Pelanggan baca-saja (pairing 1x QR + kode 6 digit, KV TTL pendek, WS terisolasi)
import { getFriendlyErrorMessage, roundUang } from './helpers.mjs';
import { d1First } from './d1.mjs';
import { checkCustomerDisplayAccess } from './lisensi.mjs';
import { getShopCurrency, getShopBahasa } from './toko.mjs';
import { broadcastToKedai } from './realtime.mjs';

const CD_ROLE = 'customer_display';
const CD_PAIR_TICKET_PREFIX = 'cd_ticket:';
const CD_PAIR_CODE_PREFIX = 'cd_pair:';
const CD_WS_TICKET_PREFIX = 'cd_ws_ticket:';
const CD_DEVICE_PREFIX = 'cd_device:';
const CD_ACTIVE_DEVICE_PREFIX = 'cd_device_active:';
const CD_STATE_PREFIX = 'cd_state:';
const CD_PAIR_RL_PREFIX = 'cd_pair_rl:';

const CD_PAIR_TTL_SEC = 60;
const CD_WS_TICKET_TTL_SEC = 60;
const CD_DEVICE_TTL_SEC = 18 * 60 * 60; // 18 jam (sampai toko tutup)
const CD_STATE_TTL_SEC = 60; // 60 detik (minimum KV, hanya untuk bayar aktif; lunas langsung dihapus)
const CD_PAIR_RL_WINDOW_SEC = 5 * 60;
const CD_PAIR_RL_MAX_FAIL = 10;

const CD_ALLOWED_EVENTS = new Set(['customer_display_updated', 'customer_display_cleared']);
const CD_ALLOWED_STATUSES = new Set(['idle', 'bayar', 'lunas']);

const CD_MAX_ITEMS = 60;
const CD_MAX_TEXT = 100;
const CD_MAX_QR_LEN = 250000;
const CD_ALLOWED_BAHASA = new Set(['ms', 'id', 'en']);

function normalizeCdBahasa(raw) {
  const b = String(raw || '').trim().toLowerCase();
  return CD_ALLOWED_BAHASA.has(b) ? b : 'ms';
}

function normalizeCdChannel(raw) {
  const s = String(raw || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  return s || '1';
}

function normalizePairCode(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 6 ? digits : '';
}

function randomHex(byteLen = 32) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomSixDigitCode() {
  const buf = new Uint32Array(1);
  // Rejection sampling agar distribusi 000000-999999 seragam tanpa bias modulo.
  const limit = Math.floor(0x100000000 / 1000000) * 1000000;
  let n = 0;
  do {
    crypto.getRandomValues(buf);
    n = buf[0];
  } while (n >= limit);
  return String(n % 1000000).padStart(6, '0');
}

function isSafeCustomerQrUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > CD_MAX_QR_LEN) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return true;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return true;
  return false;
}

function sanitizeText(raw, maxLen = CD_MAX_TEXT) {
  return String(raw || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function toNonNegNum(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return roundUang(n);
}

function sanitizeCustomerDisplayItem(rawItem) {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const nama = sanitizeText(rawItem.nama || rawItem.n || '', 80);
  if (!nama) return null;
  const qtyRaw = Number(rawItem.qty);
  const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? Math.min(9999, Math.round(qtyRaw * 100) / 100) : 1;
  const harga = toNonNegNum(rawItem.harga);
  const subtotalRaw = rawItem.subtotal !== undefined ? toNonNegNum(rawItem.subtotal) : roundUang(harga * qty);
  // Allowlist ketat: TIDAK menyertakan modal, hpp, margin, id internal, alasan diskon/void, dll.
  return {
    nama,
    qty,
    harga,
    subtotal: subtotalRaw,
  };
}

function sanitizeCustomerDisplayPayload(rawInput, defaults = {}) {
  const src = (rawInput && typeof rawInput === 'object') ? rawInput : {};
  const statusRaw = String(src.status || 'idle').trim().toLowerCase();
  const status = CD_ALLOWED_STATUSES.has(statusRaw) ? statusRaw : 'idle';
  const channel = normalizeCdChannel(src.channel || defaults.channel || '1');
  const namaWarung = sanitizeText(src.nama_warung || defaults.nama_warung || '', 80);

  const curRaw = String(src.mata_uang || defaults.currency || 'MYR').trim().toUpperCase();
  const mataUang = curRaw === 'IDR' ? 'IDR' : 'MYR';
  const simbol = mataUang === 'IDR' ? 'Rp' : 'RM';
  const sen = mataUang === 'IDR' ? 0 : 2;

  const rawItems = Array.isArray(src.items) ? src.items : [];
  const items = [];
  for (let i = 0; i < rawItems.length && items.length < CD_MAX_ITEMS; i++) {
    const clean = sanitizeCustomerDisplayItem(rawItems[i]);
    if (clean) items.push(clean);
  }

  const rawQr = src.qr_url !== undefined ? src.qr_url : defaults.qr_url;
  const qrUrl = isSafeCustomerQrUrl(rawQr) ? String(rawQr).trim() : '';

  return {
    nama_warung: namaWarung,
    channel,
    status,
    items: status === 'idle' ? [] : items,
    diskon: status === 'idle' ? 0 : toNonNegNum(src.diskon),
    pajak: status === 'idle' ? 0 : toNonNegNum(src.pajak),
    service: status === 'idle' ? 0 : toNonNegNum(src.service),
    total: status === 'idle' ? 0 : toNonNegNum(src.total),
    bayar: status === 'idle' ? 0 : toNonNegNum(src.bayar),
    kembali: status === 'idle' ? 0 : toNonNegNum(src.kembali),
    mata_uang: mataUang,
    simbol,
    sen,
    bahasa: normalizeCdBahasa(src.bahasa || defaults.bahasa || 'ms'),
    qr_url: status === 'bayar' ? qrUrl : '',
    nama_bank: status === 'bayar' ? sanitizeText(src.nama_bank || defaults.nama_bank || '', 60) : '',
    no_rekening: status === 'bayar' ? sanitizeText(src.no_rekening || defaults.no_rekening || '', 40) : '',
    nama_pemilik: status === 'bayar' ? sanitizeText(src.nama_pemilik || defaults.nama_pemilik || '', 80) : '',
    ts: new Date().toISOString(),
  };
}

async function resolveCdShopMeta(env, kode, lisensi = null) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  let namaWarung = String((lisensi && lisensi.nama_warung) || '').trim();
  let qrUrl = '';
  let namaBank = '';
  let noRekening = '';
  let namaPemilik = '';
  try {
    if (cleanKode && env && env.DB) {
      const pg = await d1First(
        env,
        'pengaturan',
        'SELECT nama_warung, qr_bayar_url, nama_bank, no_rekening, nama_pemilik FROM pengaturan WHERE kedai = ? LIMIT 1',
        [cleanKode]
      );
      if (pg) {
        if (pg.nama_warung) namaWarung = String(pg.nama_warung).trim();
        if (pg.qr_bayar_url && isSafeCustomerQrUrl(pg.qr_bayar_url)) qrUrl = String(pg.qr_bayar_url).trim();
        if (pg.nama_bank) namaBank = sanitizeText(pg.nama_bank, 60);
        if (pg.no_rekening) noRekening = sanitizeText(pg.no_rekening, 40);
        if (pg.nama_pemilik) namaPemilik = sanitizeText(pg.nama_pemilik, 80);
      }
    }
  } catch (_) {}
  let currencyInfo = { currency: 'MYR', simbol: 'RM', sen: 2 };
  try {
    if (cleanKode && env && env.DB) {
      const cur = await getShopCurrency(env, cleanKode);
      if (cur && cur.currency) {
        currencyInfo = {
          currency: String(cur.currency).toUpperCase() === 'IDR' ? 'IDR' : 'MYR',
          simbol: String(cur.currency).toUpperCase() === 'IDR' ? 'Rp' : 'RM',
          sen: String(cur.currency).toUpperCase() === 'IDR' ? 0 : 2,
        };
      }
    }
  } catch (_) {}
  let bahasa = 'ms';
  try {
    if (cleanKode && env && env.DB) {
      bahasa = normalizeCdBahasa(await getShopBahasa(env, cleanKode));
    }
  } catch (_) {}
  return {
    nama_warung: sanitizeText(namaWarung || cleanKode, 80),
    qr_url: qrUrl,
    nama_bank: namaBank,
    no_rekening: noRekening,
    nama_pemilik: namaPemilik,
    bahasa,
    ...currencyInfo,
  };
}

async function issueCdWsTicket(env, { kode, channel, deviceToken }) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const ch = normalizeCdChannel(channel);
  const ticket = randomHex(32);
  const rec = {
    kind: CD_ROLE,
    kode: cleanKode,
    peran: CD_ROLE,
    channel: ch,
    deviceToken: String(deviceToken || '').trim(),
    expiresAt: Date.now() + CD_WS_TICKET_TTL_SEC * 1000,
  };
  await env.ADMIN_KV.put(CD_WS_TICKET_PREFIX + ticket, JSON.stringify(rec), {
    expirationTtl: CD_WS_TICKET_TTL_SEC,
  });
  return ticket;
}

async function verifyCdDeviceToken(env, deviceToken) {
  const tok = String(deviceToken || '').trim();
  if (!tok || !/^[a-f0-9]{32,128}$/i.test(tok) || !env || !env.ADMIN_KV) {
    return { ok: false, status: 401, code: 'CD_DEVICE_INVALID', error: 'Perangkat belum tersambung. Silakan pairing ulang.' };
  }
  const rec = await env.ADMIN_KV.get(CD_DEVICE_PREFIX + tok, 'json');
  if (!rec || rec.kind !== CD_ROLE || !rec.kode || !rec.expiresAt || rec.expiresAt <= Date.now()) {
    if (rec) await env.ADMIN_KV.delete(CD_DEVICE_PREFIX + tok);
    return { ok: false, status: 401, code: 'CD_DEVICE_EXPIRED', error: 'Sambungan Layar Pelanggan sudah berakhir. Silakan pairing ulang.' };
  }
  const kode = String(rec.kode).trim().toUpperCase();
  const channel = normalizeCdChannel(rec.channel);
  const activeTok = await env.ADMIN_KV.get(CD_ACTIVE_DEVICE_PREFIX + kode + ':' + channel);
  if (activeTok && activeTok !== tok) {
    await env.ADMIN_KV.delete(CD_DEVICE_PREFIX + tok);
    return { ok: false, status: 401, code: 'CD_DEVICE_REVOKED', error: 'Sambungan diganti oleh perangkat baru atau diputus oleh kasir.' };
  }
  const access = await checkCustomerDisplayAccess(env, kode);
  if (!access.ok) {
    return { ok: false, status: access.status, code: access.code, error: access.error };
  }
  return { ok: true, status: 200, kode, channel, deviceToken: tok, access };
}

async function startCustomerDisplayPair(env, kode, channelRaw = '1') {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const channel = normalizeCdChannel(channelRaw);
  if (!cleanKode) {
    return { ok: false, status: 400, code: 'KODE_WAJIB', error: 'kode_warung wajib diisi.' };
  }
  const access = await checkCustomerDisplayAccess(env, cleanKode);
  if (!access.ok) {
    return { ok: false, status: access.status, code: access.code, error: access.error };
  }
  if (!env || !env.ADMIN_KV) {
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }

  let pairCode = '';
  for (let i = 0; i < 6; i++) {
    const candidate = randomSixDigitCode();
    const existing = await env.ADMIN_KV.get(CD_PAIR_CODE_PREFIX + candidate);
    if (!existing) {
      pairCode = candidate;
      break;
    }
  }
  if (!pairCode) {
    return { ok: false, status: 503, error: 'Gagal membuat kode pairing. Sila cuba lagi.' };
  }

  const pairToken = randomHex(24);
  const expiresAt = Date.now() + CD_PAIR_TTL_SEC * 1000;
  const ticketRec = {
    kind: 'pair',
    kode: access.kode,
    channel,
    pair_code: pairCode,
    expiresAt,
  };
  const codeRec = {
    kind: 'pair',
    kode: access.kode,
    channel,
    pair_token: pairToken,
    expiresAt,
  };

  await Promise.all([
    env.ADMIN_KV.put(CD_PAIR_TICKET_PREFIX + pairToken, JSON.stringify(ticketRec), {
      expirationTtl: CD_PAIR_TTL_SEC,
    }),
    env.ADMIN_KV.put(CD_PAIR_CODE_PREFIX + pairCode, JSON.stringify(codeRec), {
      expirationTtl: CD_PAIR_TTL_SEC,
    }),
  ]);

  let bahasa = 'ms';
  try {
    if (env && env.DB) {
      bahasa = normalizeCdBahasa(await getShopBahasa(env, access.kode));
    }
  } catch (_) {}

  return {
    ok: true,
    status: 200,
    kode: access.kode,
    channel,
    bahasa,
    pair_code: pairCode,
    pair_token: pairToken,
    pair_path: '/customer-display?pair=' + encodeURIComponent(pairToken) + '&lang=' + encodeURIComponent(bahasa),
    expires_in: CD_PAIR_TTL_SEC,
  };
}

async function redeemCustomerDisplayPair(env, { pair_code = '', pair_token = '' } = {}, clientIp = 'unknown') {
  if (!env || !env.ADMIN_KV) {
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }

  const rlKey = CD_PAIR_RL_PREFIX + String(clientIp || 'unknown').slice(0, 64);
  const rlRec = await env.ADMIN_KV.get(rlKey, 'json').catch(() => null);
  if (rlRec && Number(rlRec.count) >= CD_PAIR_RL_MAX_FAIL && rlRec.until > Date.now()) {
    return { ok: false, status: 429, code: 'CD_PAIR_RATE_LIMIT', error: 'Terlalu banyak percubaan. Sila tunggu beberapa minit.' };
  }

  const bumpFail = async () => {
    const nextCount = (rlRec && rlRec.until > Date.now() ? Number(rlRec.count) || 0 : 0) + 1;
    await env.ADMIN_KV.put(rlKey, JSON.stringify({
      count: nextCount,
      until: Date.now() + CD_PAIR_RL_WINDOW_SEC * 1000,
    }), { expirationTtl: CD_PAIR_RL_WINDOW_SEC });
  };

  const cleanToken = String(pair_token || '').trim();
  const cleanCode = normalizePairCode(pair_code);
  if (!cleanToken && !cleanCode) {
    return { ok: false, status: 400, code: 'CD_PAIR_INPUT_INVALID', error: 'Masukkan kode 6 digit atau scan QR dari kasir.' };
  }

  let matchedToken = '';
  let matchedCode = '';
  let ticketRec = null;

  if (cleanToken) {
    if (!/^[a-f0-9]{32,128}$/i.test(cleanToken)) {
      await bumpFail();
      return { ok: false, status: 401, code: 'CD_PAIR_INVALID', error: 'Kode QR pairing tidak sah atau sudah luput.' };
    }
    ticketRec = await env.ADMIN_KV.get(CD_PAIR_TICKET_PREFIX + cleanToken, 'json');
    if (ticketRec) {
      matchedToken = cleanToken;
      matchedCode = String(ticketRec.pair_code || '');
    }
  } else if (cleanCode) {
    const codeRec = await env.ADMIN_KV.get(CD_PAIR_CODE_PREFIX + cleanCode, 'json');
    if (codeRec && codeRec.pair_token) {
      matchedCode = cleanCode;
      matchedToken = String(codeRec.pair_token);
      ticketRec = await env.ADMIN_KV.get(CD_PAIR_TICKET_PREFIX + matchedToken, 'json');
    }
  }

  if (!ticketRec || ticketRec.kind !== 'pair' || !ticketRec.expiresAt || ticketRec.expiresAt <= Date.now()) {
    // Bersihkan sisa kunci bila ada agar tidak bisa dipakai ulang.
    const dels = [];
    if (matchedToken) dels.push(env.ADMIN_KV.delete(CD_PAIR_TICKET_PREFIX + matchedToken));
    if (matchedCode) dels.push(env.ADMIN_KV.delete(CD_PAIR_CODE_PREFIX + matchedCode));
    if (dels.length) await Promise.all(dels);
    await bumpFail();
    return { ok: false, status: 401, code: 'CD_PAIR_EXPIRED', error: 'Kode pairing tidak sah atau sudah luput (60 saat). Sila buat semula di kasir.' };
  }

  // Tiket sekali pakai: hangus segera saat ditukar (sambungan perangkat tetap hidup sampai toko tutup).
  const delOps = [];
  if (matchedToken) delOps.push(env.ADMIN_KV.delete(CD_PAIR_TICKET_PREFIX + matchedToken));
  if (matchedCode) delOps.push(env.ADMIN_KV.delete(CD_PAIR_CODE_PREFIX + matchedCode));
  await Promise.all(delOps);

  const kode = String(ticketRec.kode || '').trim().toUpperCase();
  const channel = normalizeCdChannel(ticketRec.channel);
  const access = await checkCustomerDisplayAccess(env, kode);
  if (!access.ok) {
    return { ok: false, status: access.status, code: access.code, error: access.error };
  }

  // Putus device lama pada channel yang sama agar tidak ada layar yatim.
  const activeKey = CD_ACTIVE_DEVICE_PREFIX + access.kode + ':' + channel;
  const prevTok = await env.ADMIN_KV.get(activeKey);
  if (prevTok) {
    await env.ADMIN_KV.delete(CD_DEVICE_PREFIX + prevTok);
  }

  const deviceToken = randomHex(32);
  const deviceRec = {
    kind: CD_ROLE,
    kode: access.kode,
    channel,
    pairedAt: Date.now(),
    expiresAt: Date.now() + CD_DEVICE_TTL_SEC * 1000,
  };

  await Promise.all([
    env.ADMIN_KV.put(CD_DEVICE_PREFIX + deviceToken, JSON.stringify(deviceRec), {
      expirationTtl: CD_DEVICE_TTL_SEC,
    }),
    env.ADMIN_KV.put(activeKey, deviceToken, {
      expirationTtl: CD_DEVICE_TTL_SEC,
    }),
    env.ADMIN_KV.delete(rlKey).catch(() => {}),
  ]);

  const [wsTicket, shopMeta] = await Promise.all([
    issueCdWsTicket(env, { kode: access.kode, channel, deviceToken }),
    resolveCdShopMeta(env, access.kode, access.lisensi),
  ]);

  return {
    ok: true,
    status: 200,
    device_token: deviceToken,
    ws_ticket: wsTicket,
    role: CD_ROLE,
    kode: access.kode,
    channel,
    nama_warung: shopMeta.nama_warung,
    bahasa: shopMeta.bahasa,
    mata_uang: shopMeta.currency,
    simbol: shopMeta.simbol,
    sen: shopMeta.sen,
  };
}

async function issueCustomerDisplayWsTicketFromDevice(env, deviceToken) {
  const verified = await verifyCdDeviceToken(env, deviceToken);
  if (!verified.ok) return verified;
  const wsTicket = await issueCdWsTicket(env, {
    kode: verified.kode,
    channel: verified.channel,
    deviceToken: verified.deviceToken,
  });
  return {
    ok: true,
    status: 200,
    ws_ticket: wsTicket,
    role: CD_ROLE,
    kode: verified.kode,
    channel: verified.channel,
  };
}

async function getCustomerDisplaySnapshot(env, deviceToken) {
  const verified = await verifyCdDeviceToken(env, deviceToken);
  if (!verified.ok) return verified;
  const stateKey = CD_STATE_PREFIX + verified.kode + ':' + verified.channel;
  const [savedState, shopMeta] = await Promise.all([
    env.ADMIN_KV.get(stateKey, 'json'),
    resolveCdShopMeta(env, verified.kode, verified.access.lisensi),
  ]);
  const payload = savedState
    ? sanitizeCustomerDisplayPayload(savedState, { ...shopMeta, channel: verified.channel })
    : sanitizeCustomerDisplayPayload({ status: 'idle', channel: verified.channel }, shopMeta);
  return {
    ok: true,
    status: 200,
    state: payload,
  };
}

async function pushCustomerDisplayState(env, ctx, kode, rawPayload) {
  const cleanKode = String(kode || '').trim().toUpperCase();
  if (!cleanKode) {
    return { ok: false, status: 400, code: 'KODE_WAJIB', error: 'kode_warung wajib diisi.' };
  }
  const access = await checkCustomerDisplayAccess(env, cleanKode);
  if (!access.ok) {
    // Prinsip hemat: jika add-on tidak aktif, nol write KV dan nol broadcast.
    return { ok: false, status: access.status, code: access.code, error: access.error };
  }
  if (!env || !env.ADMIN_KV) {
    return { ok: false, status: 503, error: getFriendlyErrorMessage('service_unavailable', 'ms') };
  }

  const shopMeta = await resolveCdShopMeta(env, access.kode, access.lisensi);
  const channel = normalizeCdChannel(rawPayload && rawPayload.channel);
  const cleanPayload = sanitizeCustomerDisplayPayload(rawPayload, { ...shopMeta, channel });
  const stateKey = CD_STATE_PREFIX + access.kode + ':' + channel;

  if (cleanPayload.status === 'idle') {
    await env.ADMIN_KV.delete(stateKey);
    broadcastToKedai(
      env,
      ctx,
      access.kode,
      'customer_display_cleared',
      { channel, nama_warung: cleanPayload.nama_warung, ts: cleanPayload.ts },
      [CD_ROLE],
      { channel }
    );
  } else if (cleanPayload.status === 'lunas') {
    // Hapus state KV langsung (tanpa simpan 30 menit). Layar tampil Terima Kasih 5 detik lalu balik ke Selamat Datang secara lokal.
    await env.ADMIN_KV.delete(stateKey);
    broadcastToKedai(
      env,
      ctx,
      access.kode,
      'customer_display_updated',
      cleanPayload,
      [CD_ROLE],
      { channel }
    );
  } else {
    await env.ADMIN_KV.put(stateKey, JSON.stringify(cleanPayload), {
      expirationTtl: CD_STATE_TTL_SEC,
    });
    broadcastToKedai(
      env,
      ctx,
      access.kode,
      'customer_display_updated',
      cleanPayload,
      [CD_ROLE],
      { channel }
    );
  }

  return {
    ok: true,
    status: 200,
    state: cleanPayload,
  };
}

async function unpairCustomerDisplay(env, ctx, kode, channelRaw = '1') {
  const cleanKode = String(kode || '').trim().toUpperCase();
  const channel = normalizeCdChannel(channelRaw);
  if (!cleanKode || !env || !env.ADMIN_KV) {
    return { ok: false, status: 400, error: 'kode_warung wajib diisi.' };
  }
  const activeKey = CD_ACTIVE_DEVICE_PREFIX + cleanKode + ':' + channel;
  const stateKey = CD_STATE_PREFIX + cleanKode + ':' + channel;
  const activeTok = await env.ADMIN_KV.get(activeKey);
  const ops = [
    env.ADMIN_KV.delete(activeKey),
    env.ADMIN_KV.delete(stateKey),
  ];
  if (activeTok) ops.push(env.ADMIN_KV.delete(CD_DEVICE_PREFIX + activeTok));
  await Promise.all(ops);

  broadcastToKedai(
    env,
    ctx,
    cleanKode,
    'customer_display_cleared',
    { channel, unpaired: true, ts: new Date().toISOString() },
    [CD_ROLE],
    { channel }
  );

  return { ok: true, status: 200, kode: cleanKode, channel, unpaired: true };
}

export {
  CD_ROLE,
  CD_PAIR_TICKET_PREFIX,
  CD_PAIR_CODE_PREFIX,
  CD_WS_TICKET_PREFIX,
  CD_DEVICE_PREFIX,
  CD_ACTIVE_DEVICE_PREFIX,
  CD_STATE_PREFIX,
  CD_PAIR_TTL_SEC,
  CD_WS_TICKET_TTL_SEC,
  CD_DEVICE_TTL_SEC,
  CD_STATE_TTL_SEC,
  CD_ALLOWED_EVENTS,
  normalizeCdChannel,
  normalizePairCode,
  isSafeCustomerQrUrl,
  sanitizeCustomerDisplayPayload,
  verifyCdDeviceToken,
  startCustomerDisplayPair,
  redeemCustomerDisplayPair,
  issueCustomerDisplayWsTicketFromDevice,
  getCustomerDisplaySnapshot,
  pushCustomerDisplayState,
  unpairCustomerDisplay,
};
