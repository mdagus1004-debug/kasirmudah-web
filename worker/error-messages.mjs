// worker/error-messages.mjs - Kamus terjemahan error: Inggris/Melayu/Indonesia (user di aplikasi) & Indonesia (alarm Telegram admin)
import { getFriendlyErrorMessage } from './helpers.mjs';

const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again in a moment.';

// Pesan untuk user di aplikasi (Bahasa Inggris simpel & mudah dipahami)
const ERROR_MESSAGES = Object.freeze({
  NEGARA_REQUIRED: 'Shop country not set. Go to Settings > Country, choose Malaysia / Indonesia',
  NULL_KODE_NEGARA: 'Shop country not set. Go to Settings > Country, choose Malaysia / Indonesia',
  SHOP_NOT_FOUND: 'Shop code not found. Please re-enter code or scan QR again',
  GATEWAY_CONFIG_ERROR: 'Payment settings failed to open. Please try again in a minute.',
  TOKEN_EXPIRED: 'Session expired. Please login again',
  NETWORK_ERROR: 'Internet connection lost. Check wifi / data, then try again',
  UNAUTHORIZED: 'Session expired. Please login again',
  FORBIDDEN: 'Access denied. Please check your account permissions.',
  LICENSE_EXPIRED_BILLING_ONLY: 'Shop subscription expired. Please renew your plan to continue.',
  CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF: 'Customer Display add-on is not active. Enable it in Add-ons.',
  LAYAR_ADDON_TIDAK_AKTIF: 'Order Display add-on is not active. Enable it in Add-ons.',
  CD_DEVICE_INVALID: 'Customer display is not paired. Scan QR or enter the 6-digit code again.',
  CD_DEVICE_EXPIRED: 'Customer display session ended. Please pair again.',
  CD_PAIR_RATE_LIMIT: 'Too many attempts. Please wait a few minutes and try again.',
  CD_PAIR_INVALID: 'Invalid or expired pairing code. Create a new code on the Cashier screen.',
  KODE_WAJIB: 'Shop code is required. Please enter code or scan QR again.',
  SERVICE_UNAVAILABLE: 'Service is temporarily unavailable. Please try again in a moment.',
  SCHEMA_ERROR: 'Database rules are not updated yet (schema mismatch). Contact admin to run migration.',
  DATA_ERROR: 'Data was rejected by storage rules. Please check your input.',
  SERVER_ERROR: GENERIC_ERROR_MESSAGE,
  NOT_FOUND: 'Page or data not found. Please refresh and try again.',
  RATE_LIMIT: 'Too many requests. Please wait a moment and try again.',
  VALIDATION_ERROR: 'Some details are missing or invalid. Please check your input.',
  GENERIC_ERROR: GENERIC_ERROR_MESSAGE,
});

// Pesan alarm Telegram untuk pembuat aplikasi (Bahasa Indonesia, tanpa bahasa teknis sistem)
const ERROR_ALERT_META = Object.freeze({
  NEGARA_REQUIRED: {
    masalah: 'Data negara kedai kosong, jadi pengaturan tidak bisa dimuat.',
    dampak: 'Pemilik kedai tidak bisa membuka pengaturan pembayaran sampai negara dipilih.',
    bahaya: 'Sedang',
    tindakan: 'Minta pemilik kedai buka Pengaturan > Negara lalu pilih Malaysia atau Indonesia.',
  },
  NULL_KODE_NEGARA: {
    masalah: 'Data negara kedai kosong, jadi sistem gagal baca kode negara',
    dampak: 'Pemilik kedai tidak bisa membuka pengaturan pembayaran sampai negara dipilih.',
    bahaya: 'Sedang',
    tindakan: 'Minta pemilik kedai buka Pengaturan > Negara lalu pilih Malaysia atau Indonesia.',
  },
  SHOP_NOT_FOUND: {
    masalah: 'Kode kedai yang diminta tidak ditemukan di data lisensi.',
    dampak: 'User tidak bisa masuk atau membuka data kedai.',
    bahaya: 'Rendah',
    tindakan: 'Pastikan kode kedai benar dan masih terdaftar di panel admin.',
  },
  GATEWAY_CONFIG_ERROR: {
    masalah: 'Pengaturan pembayaran kedai gagal dibuka di server.',
    dampak: 'Pemilik kedai tidak bisa melihat atau mengubah setting pembayaran online.',
    bahaya: 'Sedang',
    tindakan: 'Cek log teknis Cloudflare untuk endpoint gateway dan pastikan data negara/gateway kedai lengkap.',
  },
  TOKEN_EXPIRED: {
    masalah: 'Sesi login atau token akses sudah kedaluwarsa.',
    dampak: 'User diminta login ulang sebelum lanjut memakai aplikasi.',
    bahaya: 'Rendah',
    tindakan: 'Tidak perlu tindakan darurat jika hanya sekali; cek log jika terjadi massal.',
  },
  NETWORK_ERROR: {
    masalah: 'Koneksi ke server atau layanan luar terputus atau timeout.',
    dampak: 'Permintaan user gagal terkirim dan perlu dicoba ulang.',
    bahaya: 'Sedang',
    tindakan: 'Cek status jaringan/layanan terkait dan pantau apakah error berulang.',
  },
  SERVICE_UNAVAILABLE: {
    masalah: 'Layanan database atau penyimpanan sementara tidak dapat dijangkau.',
    dampak: 'Sebagian fitur aplikasi tidak bisa memuat atau menyimpan data.',
    bahaya: 'Tinggi',
    tindakan: 'Segera cek status Cloudflare D1, KV, R2, dan binding environment Worker.',
  },
  SCHEMA_ERROR: {
    masalah: 'Aturan database belum diperbarui (masalah skema/migrasi), bukan database mati.',
    dampak: 'Sebagian aksi simpan atau muat data ditolak sampai migrasi database dijalankan.',
    bahaya: 'Tinggi',
    tindakan: 'Hubungi admin untuk jalankan migrasi D1 yang tertinggal dan cek detail di tabel logs (SERVER_ERROR).',
  },
  DATA_ERROR: {
    masalah: 'Data ditolak oleh aturan database (duplikat atau nilai tidak cocok), bukan database mati.',
    dampak: 'Permintaan tersebut gagal disimpan; layanan database lain tetap berjalan.',
    bahaya: 'Sedang',
    tindakan: 'Cek detail error asli di tabel logs (SERVER_ERROR) untuk melihat kolom atau nilai yang ditolak.',
  },
  UNAUTHORIZED: {
    masalah: 'Permintaan ditolak karena sesi tidak valid atau sudah habis.',
    dampak: 'User tidak bisa mengakses data sampai login ulang.',
    bahaya: 'Rendah',
    tindakan: 'Arahkan user untuk login ulang; cek jika semua user mendadak terkeluar.',
  },
  FORBIDDEN: {
    masalah: 'Permintaan ditolak karena peran akun atau origin tidak diizinkan.',
    dampak: 'User tidak bisa menjalankan aksi tersebut.',
    bahaya: 'Sedang',
    tindakan: 'Cek hak akses akun dan pastikan domain aplikasi sudah masuk daftar izin CORS.',
  },
  NOT_FOUND: {
    masalah: 'Endpoint atau data yang diminta tidak ditemukan.',
    dampak: 'Tampilan gagal menampilkan data yang dicari.',
    bahaya: 'Rendah',
    tindakan: 'Cek apakah perangkat memakai versi aplikasi lama atau URL yang salah.',
  },
  RATE_LIMIT: {
    masalah: 'Permintaan terlalu sering dalam waktu singkat.',
    dampak: 'User sementara harus menunggu sebelum mencoba lagi.',
    bahaya: 'Rendah',
    tindakan: 'Pantau apakah ada spam request atau perangkat yang mengulang request terus-menerus.',
  },
  SERVER_ERROR: {
    masalah: 'Terjadi gangguan teknis yang belum terduga di server.',
    dampak: 'User melihat pesan kesalahan dan aksi gagal diproses.',
    bahaya: 'Tinggi',
    tindakan: 'Segera buka log teknis Cloudflare pada waktu yang sama untuk melihat detail error.',
  },
  GENERIC_ERROR: {
    masalah: 'Terjadi gangguan teknis yang belum terdaftar di kamus error.',
    dampak: 'User gagal menyelesaikan proses yang sedang dibuka.',
    bahaya: 'Tinggi',
    tindakan: 'Cek log teknis Cloudflare untuk endpoint terkait lalu tambahkan kode error bila perlu.',
  },
});

const TECHNICAL_ERROR_RE = /(cannot read propert|undefined is not|typeerror|referenceerror|syntaxerror|rangeerror|sqlite_|d1_error|check constraint failed|unique constraint failed|not null constraint failed|foreign key constraint failed|no such table|no such column|admin_kv|kedai_room|backup_bucket|database d1|assets belum|belum di-?bind|resend_api_key|openrouter|model_flash|model_max|econnrefused|etimedout|enotfound|fetch failed|networkerror|failed to fetch|load failed|unexpected token|json\.parse|stack trace|secret_redacted|\berr_[a-z0-9_]+\b|\bat\s+\S+\s+\(.*:\d+:\d+\))/i;

function extractSafeConstraintDetail(rawMessage) {
  const s = String(rawMessage || '');
  const mCheck = s.match(/CHECK constraint failed:\s*([a-zA-Z0-9_.]+)/i);
  if (mCheck) return 'CHECK constraint failed ' + mCheck[1];
  if (/check constraint failed|sqlite_constraint_check/i.test(s)) return 'CHECK constraint failed';
  const mNoCol = s.match(/(?:no such column|has no column named)[:\s]+([a-zA-Z0-9_.]+)/i);
  if (mNoCol) return 'no such column ' + mNoCol[1];
  const mNoTbl = s.match(/no such table[:\s]+([a-zA-Z0-9_.]+)/i);
  if (mNoTbl) return 'no such table ' + mNoTbl[1];
  const mUnique = s.match(/UNIQUE constraint failed:\s*([a-zA-Z0-9_.,\s]{1,60})/i);
  if (mUnique) return 'UNIQUE constraint failed ' + mUnique[1].trim().replace(/\s+/g, ' ');
  const mNotNull = s.match(/NOT NULL constraint failed:\s*([a-zA-Z0-9_.]+)/i);
  if (mNotNull) return 'NOT NULL constraint failed ' + mNotNull[1];
  const mFk = s.match(/FOREIGN KEY constraint failed/i);
  if (mFk) return 'FOREIGN KEY constraint failed';
  if (/sqlite_constraint/i.test(s)) return 'SQLITE_CONSTRAINT';
  return '';
}

function isTechnicalErrorText(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  return TECHNICAL_ERROR_RE.test(s);
}

function normalizeErrorCode(raw) {
  const s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
  return Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, s) ? s : '';
}

function inferErrorCodeFromRaw(rawMessage, endpoint = '') {
  const direct = normalizeErrorCode(rawMessage);
  if (direct) return direct;

  const msg = String(rawMessage || '').trim().toLowerCase();
  const ep = String(endpoint || '').trim().toLowerCase();

  if (msg.includes('negara_required') || msg.includes('belum atur negara')) return 'NEGARA_REQUIRED';
  if ((msg.includes('cannot read propert') || msg.includes('undefined is not')) && msg.includes("'kode'")) return 'NULL_KODE_NEGARA';
  if (msg.includes('shop_not_found') || msg.includes('kode warung tidak ditemukan') || msg.includes('kode kedai tidak ditemukan') || msg.includes('warung tidak ditemukan')) return 'SHOP_NOT_FOUND';
  if (ep.includes('/api/gateway/config')) return 'GATEWAY_CONFIG_ERROR';
  if (msg.includes('gateway_config_error') || msg.includes('setting pembayaran gagal')) return 'GATEWAY_CONFIG_ERROR';
  if (msg.includes('token_expired') || msg.includes('token expired') || msg.includes('jwt expired') || msg.includes('sesi habis') || msg.includes('kedaluwarsa') || msg.includes('sesi login tidak valid')) return 'TOKEN_EXPIRED';

  // Pisahkan error skema / constraint database dari gangguan layanan mati (SERVICE_UNAVAILABLE)
  if (
    msg.includes('check constraint failed') ||
    msg.includes('sqlite_constraint_check') ||
    msg.includes('no such column') ||
    msg.includes('no such table') ||
    msg.includes('has no column named')
  ) return 'SCHEMA_ERROR';
  if (
    msg.includes('unique constraint failed') ||
    msg.includes('not null constraint failed') ||
    msg.includes('foreign key constraint failed') ||
    msg.includes('sqlite_constraint')
  ) return 'DATA_ERROR';

  // Hanya koneksi/timeout/binding gagal ke D1/KV/R2/DO atau service unavailable yang benar-benar SERVICE_UNAVAILABLE
  const mentionsStorage = /\b(d1|kv|r2|admin_kv|kedai_room|backup_bucket|resi_bucket|database)\b/.test(msg);
  const isStorageDown =
    msg.includes('service unavailable') ||
    msg.includes('belum di-bind') ||
    msg.includes('belum dibind') ||
    msg.includes('database is locked') ||
    msg.includes('sqlite_busy') ||
    msg.includes('sqlite_cantopen') ||
    (mentionsStorage && (
      msg.includes('connection failed') ||
      msg.includes('connection refused') ||
      msg.includes('connection reset') ||
      msg.includes('unreachable') ||
      msg.includes('unavailable') ||
      msg.includes('timeout') ||
      msg.includes('timed out') ||
      msg.includes('econnrefused') ||
      msg.includes('etimedout') ||
      msg.includes('fetch failed')
    ));
  if (isStorageDown) return 'SERVICE_UNAVAILABLE';

  if (msg.includes('network_error') || msg.includes('failed to fetch') || msg.includes('fetch failed') || msg.includes('networkerror') || msg.includes('econnrefused') || msg.includes('etimedout') || msg.includes('timeout') || msg.includes('abort')) return 'NETWORK_ERROR';
  if (msg.includes('unauthorized') || msg.includes('belum login')) return 'UNAUTHORIZED';
  if (msg.includes('forbidden') || msg.includes('origin tidak diizinkan') || msg.includes('akses ditolak')) return 'FORBIDDEN';
  if (msg.includes('terlalu banyak') || msg.includes('rate limit')) return 'RATE_LIMIT';
  if (msg.includes('not found')) return 'NOT_FOUND';
  return 'GENERIC_ERROR';
}

function resolveLocalizedByCode(code, lang = '') {
  const effectiveLang = String(lang || '').trim().toLowerCase() || 'en';
  if (code === 'SERVICE_UNAVAILABLE') {
    return getFriendlyErrorMessage('service_unavailable', effectiveLang);
  }
  if (code === 'SCHEMA_ERROR') {
    return getFriendlyErrorMessage('schema_error', effectiveLang);
  }
  if (code === 'DATA_ERROR') {
    return getFriendlyErrorMessage('data_error', effectiveLang);
  }
  if (code === 'SERVER_ERROR' || code === 'GENERIC_ERROR') {
    return getFriendlyErrorMessage('server_error', effectiveLang);
  }
  if (code === 'NOT_FOUND') {
    return getFriendlyErrorMessage('not_found', effectiveLang);
  }
  return ERROR_MESSAGES[code] || getFriendlyErrorMessage('server_error', effectiveLang);
}

function translateErrorMessage(codeOrRaw, endpoint = '', fallbackCode = 'GENERIC_ERROR', lang = '') {
  const hasExplicitLang = Boolean(String(lang || '').trim());
  const direct = normalizeErrorCode(codeOrRaw);
  if (direct) {
    return hasExplicitLang ? resolveLocalizedByCode(direct, lang) : ERROR_MESSAGES[direct];
  }

  const raw = String(codeOrRaw || '').trim();
  if (!raw) {
    return hasExplicitLang
      ? resolveLocalizedByCode(fallbackCode, lang)
      : (ERROR_MESSAGES[fallbackCode] || GENERIC_ERROR_MESSAGE);
  }

  const inferred = inferErrorCodeFromRaw(raw, endpoint);
  if (inferred && inferred !== 'GENERIC_ERROR') {
    return hasExplicitLang ? resolveLocalizedByCode(inferred, lang) : ERROR_MESSAGES[inferred];
  }
  return hasExplicitLang
    ? resolveLocalizedByCode(fallbackCode, lang)
    : (ERROR_MESSAGES[fallbackCode] || GENERIC_ERROR_MESSAGE);
}

function formatWaktuWib(isoOrMs) {
  const d = isoOrMs ? new Date(isoOrMs) : new Date();
  if (Number.isNaN(d.getTime())) return '-';
  try {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (t) => (parts.find((p) => p.type === t) || {}).value || '00';
    return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')} WIB`;
  } catch (_) {
    return d.toISOString();
  }
}

function getErrorAlertMeta(codeOrRaw, endpoint = '') {
  const code = inferErrorCodeFromRaw(codeOrRaw, endpoint);
  const meta = ERROR_ALERT_META[code] || ERROR_ALERT_META.GENERIC_ERROR;
  let masalah = meta.masalah;
  if (code === 'SCHEMA_ERROR' || code === 'DATA_ERROR') {
    const detail = extractSafeConstraintDetail(codeOrRaw);
    if (detail) {
      masalah = code === 'SCHEMA_ERROR'
        ? `Aturan database belum diperbarui: ${detail}, hubungi admin untuk jalankan migrasi.`
        : `Data ditolak oleh aturan database: ${detail}, bukan database mati.`;
    }
  }
  return {
    code,
    masalah,
    dampak: meta.dampak,
    bahaya: meta.bahaya,
    tindakan: meta.tindakan,
  };
}

function formatTelegramErrorAlert(info = {}) {
  const kedai = String(info?.kode_kedai || '').trim() || '-';
  const waktu = formatWaktuWib(info?.waktu);
  const endpoint = String(info?.endpoint || '-');
  const rawErr = String(info?.error || '');
  const meta = getErrorAlertMeta(info?.code || rawErr, endpoint);
  const lines = [
    '⚠️ Ada Error di KasirMudah',
    'Kedai: ' + kedai,
    'Waktu: ' + waktu,
    'Masalah: ' + meta.masalah,
    'Dampak: ' + meta.dampak,
    'Bahaya: ' + meta.bahaya,
    'Tindakan: ' + meta.tindakan,
  ];
  if (rawErr.includes('[SECRET_REDACTED]')) {
    lines.push('Ref: [SECRET_REDACTED]');
  }
  return lines.join('\n');
}

export {
  GENERIC_ERROR_MESSAGE,
  ERROR_MESSAGES,
  ERROR_ALERT_META,
  isTechnicalErrorText,
  normalizeErrorCode,
  inferErrorCodeFromRaw,
  translateErrorMessage,
  formatWaktuWib,
  getErrorAlertMeta,
  formatTelegramErrorAlert,
};
