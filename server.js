const crypto = require('crypto');
const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const APPWRITE_ENDPOINT = process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = process.env.APPWRITE_PROJECT || '6b0eb6a000270b14b368';
const APPWRITE_DB_ID = process.env.APPWRITE_DB_ID || '6b0eb769002eaf3037c2';
const ORDERS_TABLE_ID = '6b0eba8800128647bee8';

const BLOCKED_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/bun.lockb',
  '/metadata.json',
  '/.env',
  '/.env.example',
]);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function appwriteServerRequest(apiPath, method, body) {
  const apiKey = process.env.APPWRITE_API_KEY || '';
  const headers = {
    'Content-Type': 'application/json',
    'X-Appwrite-Project': APPWRITE_PROJECT,
    'X-Appwrite-Key': apiKey,
  };
  const res = await fetch(APPWRITE_ENDPOINT + apiPath, {
    method: method || 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function qEqual(attr, val) {
  return encodeURIComponent(JSON.stringify({ method: 'equal', attribute: attr, values: [val] }));
}

app.use((req, res, next) => {
  if (BLOCKED_FILES.has(req.path)) {
    return res.status(404).send('Not found');
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'warungku',
    features: {
      adminAuth: Boolean(process.env.ADMIN_PASSWORD),
      paymentWebhook: Boolean(process.env.PAYMENT_WEBHOOK_SECRET && process.env.APPWRITE_API_KEY),
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/admin/login', (req, res) => {
  const configuredPass = process.env.ADMIN_PASSWORD || '';
  if (!configuredPass) {
    return res.json({ ok: false, configured: false });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!password || !safeEqual(password, configuredPass)) {
    return res.status(401).json({ ok: false, configured: true, error: 'Password salah' });
  }
  return res.json({ ok: true, configured: true });
});

app.post('/api/webhook/payment', async (req, res) => {
  const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || '';
  const apiKey = process.env.APPWRITE_API_KEY || '';
  if (!webhookSecret || !apiKey) {
    return res.status(503).json({
      ok: false,
      error: 'PAYMENT_WEBHOOK_SECRET dan APPWRITE_API_KEY belum diset di environment server.',
    });
  }

  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const providedSecret = String(
    req.headers['x-webhook-secret'] ||
    req.headers['x-callback-token'] ||
    bearer ||
    ''
  ).trim();

  if (!providedSecret || !safeEqual(providedSecret, webhookSecret)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized webhook signature' });
  }

  const body = req.body || {};
  const rawStatus = String(
    body.status_pembayaran || body.transaction_status || body.status || ''
  ).toLowerCase();
  const isPaid = ['paid', 'settlement', 'capture', 'success', 'lunas'].includes(rawStatus);

  if (!isPaid) {
    return res.json({ ok: true, ignored: true, reason: 'Status belum lunas: ' + (rawStatus || 'unknown') });
  }

  try {
    let targetRows = [];
    if (Array.isArray(body.orderIds) && body.orderIds.length > 0) {
      targetRows = body.orderIds.map((id) => ({ $id: String(id).trim() })).filter((x) => x.$id);
    } else if (body.kode_warung && body.meja) {
      const kode = String(body.kode_warung).trim().toUpperCase();
      const meja = String(body.meja).trim();
      const queryUrl =
        '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ORDERS_TABLE_ID + '/rows' +
        '?queries[]=' + qEqual('kedai', kode) +
        '&queries[]=' + qEqual('meja', meja) +
        '&queries[]=' + qEqual('status', 'tunggu') +
        '&limit=100';
      const listRes = await appwriteServerRequest(queryUrl, 'GET');
      if (!listRes.ok) {
        return res.status(502).json({ ok: false, error: 'Gagal baca orders Appwrite', detail: listRes.data });
      }
      targetRows = listRes.data.rows || [];
    } else {
      return res.status(400).json({ ok: false, error: 'Kirim orderIds[] atau kode_warung + meja' });
    }

    const promotedIds = [];
    const paymentRef = String(body.payment_ref || body.order_id || body.external_id || 'GATEWAY').slice(0, 40);

    for (const row of targetRows) {
      const rowId = row.rowId || row.$id || row.id;
      if (!rowId) continue;

      let nextItems = row.items;
      if (typeof row.items === 'string' && row.items.trim().startsWith('{')) {
        try {
          const meta = JSON.parse(row.items);
          meta.pay = 'LUNAS:' + paymentRef;
          nextItems = JSON.stringify(meta);
        } catch (_) {
          // keep original items string
        }
      }

      const patchData = { status: 'baru', bayar: 'QRIS' };
      if (typeof nextItems === 'string' && nextItems.length <= 255) {
        patchData.items = nextItems;
      }

      const upd = await appwriteServerRequest(
        '/tablesdb/' + APPWRITE_DB_ID + '/tables/' + ORDERS_TABLE_ID + '/rows/' + encodeURIComponent(rowId),
        'PATCH',
        { data: patchData }
      );
      if (upd.ok) {
        promotedIds.push(rowId);
      }
    }

    return res.json({
      ok: true,
      promotedCount: promotedIds.length,
      orderIds: promotedIds,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Server error' });
  }
});

app.use(express.static(__dirname, { dotfiles: 'ignore' }));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`WarungKu server running on http://${HOST}:${PORT}`);
});
