// tests/layar-status-tahap2.test.mjs
// Pengujian Tahap 2 Layar Status Pesanan (status.html)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';

import worker from '../worker.mjs';
import { formatYmdInTz, addDaysYmd, DEFAULT_SHOP_TIMEZONE } from '../worker/helpers.mjs';

const ROOT = path.resolve(process.cwd());
const STATUS_HTML_PATH = path.join(ROOT, 'status.html');
const STATUS_HTML = fs.readFileSync(STATUS_HTML_PATH, 'utf8');
const SW_SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function extractInlineScript(html) {
  const m = html.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(m && m[1], 'status.html harus memiliki tag <script> inline');
  return m[1];
}

function createFakeClassList(el) {
  const set = new Set();
  return {
    add(...cls) { for (const c of cls) if (c) set.add(c); },
    remove(...cls) { for (const c of cls) set.delete(c); },
    contains(c) { return set.has(c); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
    toArray() { return Array.from(set); },
  };
}

function createFakeElement(tag, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id,
    className: '',
    textContent: '',
    style: {},
    children: [],
    parentNode: null,
    classList: null,
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'class') {
        const cl = el.classList;
        for (const c of String(v).split(/\s+/).filter(Boolean)) cl.add(c);
      }
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    insertBefore(child, refNode) {
      if (child.parentNode) {
        const oldIdx = child.parentNode.children.indexOf(child);
        if (oldIdx >= 0) child.parentNode.children.splice(oldIdx, 1);
      }
      child.parentNode = el;
      if (!refNode) {
        el.children.push(child);
      } else {
        const idx = el.children.indexOf(refNode);
        if (idx >= 0) el.children.splice(idx, 0, child);
        else el.children.push(child);
      }
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) {
        el.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    querySelector(sel) {
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        for (const ch of el.children) {
          if (ch.classList.contains(cls) || ch.className.split(/\s+/).includes(cls)) return ch;
          const nested = ch.querySelector(sel);
          if (nested) return nested;
        }
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(type) {
      const list = listeners.get(type) || [];
      for (const fn of list) fn({ type, target: el });
    },
  };
  el.classList = createFakeClassList(el);
  return el;
}

function collectAllText(el) {
  let out = el.textContent || '';
  for (const ch of el.children) {
    out += ' ' + collectAllText(ch);
  }
  return out;
}

function runStatusRuntime({ search = '?kode=KM-TEST', fetchImpl }) {
  const byId = new Map([
    ['tvShell', createFakeElement('div', 'tvShell')],
    ['namaWarung', createFakeElement('h1', 'namaWarung')],
    ['tvClock', createFakeElement('time', 'tvClock')],
    ['connDot', createFakeElement('span', 'connDot')],
    ['btnMute', createFakeElement('button', 'btnMute')],
    ['iconSoundOn', createFakeElement('svg', 'iconSoundOn')],
    ['iconSoundOff', createFakeElement('svg', 'iconSoundOff')],
    ['gridProc', createFakeElement('div', 'gridProc')],
    ['gridReady', createFakeElement('div', 'gridReady')],
    ['emptyOverlay', createFakeElement('div', 'emptyOverlay')],
    ['lockScreen', createFakeElement('div', 'lockScreen')],
    ['lockMsg', createFakeElement('p', 'lockMsg')],
  ]);
  byId.get('emptyOverlay').classList.add('is-visible');

  const timers = new Map();
  let nextTimerId = 1;
  const intervalsCalled = [];
  const wsInstances = [];
  const storageMap = new Map();
  let chimeCount = 0;

  class FakeAudioContext {
    constructor() {
      this.currentTime = 0;
      this.state = 'running';
      this.destination = {};
    }
    resume() { return Promise.resolve(); }
    createOscillator() {
      return {
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() { chimeCount += 0.5; },
        stop() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      this.closed = false;
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      this.onclose = null;
      wsInstances.push(this);
    }
    send(data) { this.sent.push(data); }
    close(code, reason) {
      this.closed = true;
      this.closeCode = code;
      this.closeReason = reason;
      this.readyState = 3;
      if (this.onclose) this.onclose({ code, reason });
    }
    triggerOpen() {
      this.readyState = 1;
      if (this.onopen) this.onopen({});
    }
    triggerMessage(payload) {
      if (this.onmessage) {
        this.onmessage({ data: typeof payload === 'string' ? payload : JSON.stringify(payload) });
      }
    }
  }

  const fakeDoc = {
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return createFakeElement(tag); },
    addEventListener() {},
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    URLSearchParams,
    encodeURIComponent,
    isFinite,
    document: fakeDoc,
    location: { protocol: 'https:', host: 'kasirmudah.test', search },
    localStorage: {
      getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
      setItem(k, v) { storageMap.set(k, String(v)); },
    },
    WebSocket: FakeWebSocket,
    AudioContext: FakeAudioContext,
    fetch: fetchImpl,
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) {
      intervalsCalled.push(ms);
      return 99999;
    },
    clearInterval() {},
  };
  sandbox.window = sandbox;

  const code = extractInlineScript(STATUS_HTML);
  vm.runInNewContext(code, sandbox, { filename: 'status.html' });

  function flushTimersByMs(targetMs) {
    const entries = Array.from(timers.entries()).filter(([, t]) => t.ms === targetMs);
    for (const [id, t] of entries) {
      if (!timers.has(id)) continue;
      timers.delete(id);
      t.fn();
    }
  }

  return {
    byId,
    wsInstances,
    timers,
    intervalsCalled,
    storageMap,
    getChimeCount: () => Math.round(chimeCount),
    resetChimeCount: () => { chimeCount = 0; },
    flushTimersByMs,
    collectAllText,
  };
}

async function tick() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  PASS:', name);
  } catch (err) {
    failed++;
    console.error('  FAIL:', name, '-', err && err.message ? err.message : err);
  }
}

console.log('=== TEST LAYAR STATUS TAHAP 2 (status.html) ===');

await check('1. Audit statis status.html: tanpa subscribe.js lama, tanpa setInterval polling, tanpa runSync, tanpa /api/pengaturan/get, CACHE tetap v71', async () => {
  assert.equal(/subscribe\.js/i.test(STATUS_HTML), false, 'DILARANG memakai subscribe.js lama');
  assert.equal(/runSync/i.test(STATUS_HTML), false, 'DILARANG memakai runSync');
  assert.equal(/\/api\/pengaturan\/get/i.test(STATUS_HTML), false, 'DILARANG panggil /api/pengaturan/get');
  assert.equal(/\bsetInterval\s*\(/i.test(STATUS_HTML), false, 'DILARANG setInterval polling');
  assert.equal(/\bwindow\.(?:alert|confirm)\s*\(/i.test(STATUS_HTML), false, 'DILARANG alert/confirm');
  assert.equal(/\.innerHTML\b/i.test(STATUS_HTML), false, 'Wajib textContent, tanpa innerHTML');

  assert.ok(STATUS_HTML.includes('/api/layar-subscribe-ticket'));
  assert.ok(STATUS_HTML.includes('/api/layar-snapshot'));
  assert.ok(STATUS_HTML.includes('&role=layar'));
  assert.ok(STATUS_HTML.includes('status_antrian_updated'));
  assert.ok(STATUS_HTML.includes('status_antrian_removed'));

  assert.ok(STATUS_HTML.includes('SEDANG DIPROSES'));
  assert.ok(STATUS_HTML.includes('SUDAH SIAP, SILAKAN AMBIL'));
  assert.ok(STATUS_HTML.includes('Belum Ada Pesanan - Selamat Datang'));
  assert.ok(STATUS_HTML.includes('Terima kasih. Harap periksa nomor pesanan anda.'));
  assert.ok(STATUS_HTML.includes('Layar Status Pesanan belum aktif. Hubungi KasirMudah.'));

  assert.ok(/font-size:\s*120px/.test(STATUS_HTML), 'Nomor antrean minimal 120px');
  assert.ok(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(STATUS_HTML));
  assert.ok(/grid-template-rows:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/.test(STATUS_HTML));
  assert.ok(STATUS_HTML.includes('MAX_PER_COLUMN = 8'));
  assert.ok(STATUS_HTML.includes('FRESH_MS = 10000'));
  assert.ok(STATUS_HTML.includes('0.5s'));
  assert.ok(STATUS_HTML.includes('@keyframes freshGlow'));
  assert.ok(STATUS_HTML.includes('id="btnMute"'));

  assert.ok(SW_SRC.includes("const CACHE = 'kasirmudah-v71';"), 'CACHE sw.js harus tetap kasirmudah-v71');
});

await check('2. Snapshot hanya dipanggil 1 kali saat buka (tidak diulang saat WS open awal), maks 8 kartu per kolom, tanpa data sensitif', async () => {
  const fetchCalls = [];
  const baseMs = Date.parse('2026-12-26T10:00:00Z');
  const daftar = [];
  for (let i = 1; i <= 10; i++) {
    daftar.push({
      no_antrian: 'D-' + String(i).padStart(2, '0'),
      status_layar: 'SEDANG_DISIAPKAN',
      ts: new Date(baseMs + i * 1000).toISOString(),
      // Bidang beracun yang TIDAK boleh pernah muncul di layar
      menu: 'Nasi Goreng Rahasia ' + i,
      harga: 99000 + i,
      total: 150000 + i,
      meja: 'MejaVIP-' + i,
      pelayan: 'QR: PelangganRahasia' + i,
      catatan: 'CatatanRahasia' + i,
      kasir: 'KasirBudi' + i,
      bayar: 'DuitNow' + i,
    });
  }

  const rt = runStatusRuntime({
    search: '?kode=KM-TV01',
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, method: (init && init.method) || 'GET' });
      if (url.includes('/api/layar-snapshot')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            nama_warung: 'Restoran Mantap',
            daftar_antrian: daftar,
          }),
        };
      }
      if (url.includes('/api/layar-subscribe-ticket')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, ticket: 'tiket_layar_abc', role: 'layar' }),
        };
      }
      throw new Error('Unexpected URL: ' + url);
    },
  });

  await tick();
  assert.equal(rt.intervalsCalled.length, 0, 'Tidak boleh memanggil setInterval');
  assert.equal(fetchCalls.filter((c) => c.url.includes('/api/layar-snapshot')).length, 1, 'Snapshot harus 1 kali saat buka');
  assert.equal(fetchCalls.filter((c) => c.url.includes('/api/layar-subscribe-ticket')).length, 1);
  assert.equal(rt.wsInstances.length, 1);
  assert.ok(rt.wsInstances[0].url.includes('role=layar'));

  // Simulasikan WS terbuka pertama kali -> snapshot TIDAK boleh dipanggil ulang
  rt.wsInstances[0].triggerOpen();
  await tick();
  assert.equal(fetchCalls.filter((c) => c.url.includes('/api/layar-snapshot')).length, 1, 'Snapshot tidak boleh dipanggil ulang saat WS open awal');

  assert.equal(rt.byId.get('namaWarung').textContent, 'Restoran Mantap');
  assert.equal(rt.byId.get('emptyOverlay').classList.contains('is-visible'), false);

  const procCards = rt.byId.get('gridProc').children;
  assert.equal(procCards.length, 8, 'Maksimal 8 nomor di kolom kiri');
  const shown = procCards.map((c) => c.getAttribute('data-antrian'));
  assert.deepEqual(shown, ['D-10', 'D-09', 'D-08', 'D-07', 'D-06', 'D-05', 'D-04', 'D-03'], '2 nomor paling lama harus keluar');

  const allDomText = rt.collectAllText(rt.byId.get('gridProc')) + ' ' + rt.collectAllText(rt.byId.get('gridReady'));
  for (const forbidden of ['Nasi Goreng', '99000', '150000', 'MejaVIP', 'PelangganRahasia', 'CatatanRahasia', 'KasirBudi', 'DuitNow']) {
    assert.equal(allDomText.includes(forbidden), false, 'Layar tidak boleh memuat data sensitif: ' + forbidden);
  }
});

await check('3. 403 LAYAR_ADDON_TIDAK_AKTIF menampilkan layar terkunci, tanpa buka WebSocket, tanpa request berulang', async () => {
  const fetchCalls = [];
  const rt = runStatusRuntime({
    search: '?kode=KM-LOCK',
    fetchImpl: async (url) => {
      fetchCalls.push(url);
      return {
        ok: false,
        status: 403,
        json: async () => ({
          ok: false,
          code: 'LAYAR_ADDON_TIDAK_AKTIF',
          error: 'Add-on belum aktif',
        }),
      };
    },
  });

  await tick();
  assert.equal(fetchCalls.length, 1, 'Hanya 1 request snapshot lalu berhenti total');
  assert.equal(fetchCalls[0].includes('/api/layar-snapshot'), true);
  assert.equal(rt.wsInstances.length, 0, 'WebSocket TIDAK boleh dibuka saat 403');
  assert.equal(rt.byId.get('lockScreen').classList.contains('is-visible'), true);
  assert.equal(rt.byId.get('lockMsg').textContent, 'Layar Status Pesanan belum aktif. Hubungi KasirMudah.');
  assert.equal(rt.byId.get('tvShell').style.visibility, 'hidden');
  assert.equal(rt.timers.size, 0, 'Tidak boleh ada timer retry/ping tersisa saat terkunci');
});

await check('4. Nomor pindah ke SUDAH_SIAP dengan animasi 0.5 detik + glow 10 detik + bunyi ting 1 kali saja + mute bekerja', async () => {
  const rt = runStatusRuntime({
    search: '?kode=KM-ANIM',
    fetchImpl: async (url) => {
      if (url.includes('/api/layar-snapshot')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            nama_warung: 'Warung Segar',
            daftar_antrian: [
              { no_antrian: 'D-25', status_layar: 'SEDANG_DISIAPKAN', ts: '2026-12-26T10:00:00Z' },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, ticket: 'tkt_anim', role: 'layar' }),
      };
    },
  });

  await tick();
  const sock = rt.wsInstances[0];
  sock.triggerOpen();
  await tick();

  assert.equal(rt.getChimeCount(), 0, 'Tidak boleh bunyi saat muat snapshot awal');
  assert.equal(rt.byId.get('gridProc').children.length, 1);
  assert.equal(rt.byId.get('gridReady').children.length, 0);

  // Event non-layar harus diabaikan
  sock.triggerMessage({
    type: 'order_created',
    seq: 1,
    data: { no_antrian: 'X-99', status_layar: 'SUDAH_SIAP', menu: 'Rahasia' },
  });
  assert.equal(rt.byId.get('gridReady').children.length, 0);

  // D-25 pindah dari SEDANG_DISIAPKAN ke SUDAH_SIAP
  sock.triggerMessage({
    type: 'status_antrian_updated',
    seq: 2,
    data: { no_antrian: 'D-25', tipe: 'dine', status_layar: 'SUDAH_SIAP', ts: '2026-12-26T10:01:00Z', menu: 'Sembunyi', harga: 20 },
  });
  assert.equal(rt.byId.get('gridProc').children.length, 0);
  assert.equal(rt.byId.get('gridReady').children.length, 1);
  const readyCard = rt.byId.get('gridReady').children[0];
  assert.equal(readyCard.getAttribute('data-antrian'), 'D-25');
  assert.equal(readyCard.classList.contains('anim-enter-ready'), true, 'Harus punya animasi pindah halus');
  assert.equal(readyCard.classList.contains('is-fresh'), true, 'Harus punya glow 10 detik');
  assert.equal(rt.getChimeCount(), 1, 'Bunyi ting tepat 1 kali saat pindah ke SUDAH_SIAP');
  assert.equal(rt.collectAllText(readyCard).includes('Sembunyi'), false);

  // Event duplikat SUDAH_SIAP tidak boleh bunyi lagi
  sock.triggerMessage({
    type: 'status_antrian_updated',
    seq: 3,
    data: { no_antrian: 'D-25', tipe: 'dine', status_layar: 'SUDAH_SIAP', ts: '2026-12-26T10:01:05Z' },
  });
  assert.equal(rt.getChimeCount(), 1, 'Tidak boleh bunyi berulang untuk nomor yang sudah siap');

  // Setelah 10 detik, class glow dilepas
  rt.flushTimersByMs(10000);
  assert.equal(readyCard.classList.contains('is-fresh'), false);

  // Klik tombol mute -> nomor baru T-03 SUDAH_SIAP tidak boleh berbunyi
  rt.byId.get('btnMute').dispatchEvent('click');
  assert.equal(rt.storageMap.get('km_layar_mute'), '1');
  sock.triggerMessage({
    type: 'status_antrian_updated',
    seq: 4,
    data: { no_antrian: 'T-03', tipe: 'takeaway', status_layar: 'SUDAH_SIAP', ts: '2026-12-26T10:02:00Z' },
  });
  assert.equal(rt.getChimeCount(), 1, 'Saat mute aktif, bunyi tidak boleh keluar');

  // Hapus kedua nomor -> keadaan kosong tampil
  sock.triggerMessage({ type: 'status_antrian_removed', seq: 5, data: { no_antrian: 'D-25', tipe: 'dine' } });
  sock.triggerMessage({ type: 'status_antrian_removed', seq: 6, data: { no_antrian: 'T-03', tipe: 'takeaway' } });
  rt.flushTimersByMs(500);
  assert.equal(rt.byId.get('gridReady').children.length, 0);
  assert.equal(rt.byId.get('emptyOverlay').classList.contains('is-visible'), true);
});

await check('5. Heartbeat ping/pong 30 detik, gap seq panggil snapshot 1x, reconnect panggil snapshot 1x', async () => {
  let snapCount = 0;
  const rt = runStatusRuntime({
    search: '?kode=KM-WS',
    fetchImpl: async (url) => {
      if (url.includes('/api/layar-snapshot')) {
        snapCount++;
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, nama_warung: 'Warung WS', daftar_antrian: [] }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, ticket: 'tkt_ws', role: 'layar' }),
      };
    },
  });

  await tick();
  assert.equal(snapCount, 1);
  const ws1 = rt.wsInstances[0];
  ws1.triggerOpen();
  await tick();
  assert.equal(snapCount, 1);

  // Heartbeat 30 detik mengirim 'ping' dan menerima 'pong'
  rt.flushTimersByMs(30000);
  assert.deepEqual(ws1.sent, ['ping']);
  ws1.triggerMessage('pong');
  assert.equal(ws1.closed, false);

  // Seq 1 normal -> tidak panggil snapshot
  ws1.triggerMessage({
    type: 'status_antrian_updated',
    seq: 1,
    data: { no_antrian: 'D-01', tipe: 'dine', status_layar: 'SEDANG_DISIAPKAN', ts: '2026-12-26T10:00:00Z' },
  });
  await tick();
  assert.equal(snapCount, 1);

  // Seq lompat 1 -> 5 (gap) -> panggil snapshot 1x
  ws1.triggerMessage({
    type: 'status_antrian_updated',
    seq: 5,
    data: { no_antrian: 'D-02', tipe: 'dine', status_layar: 'SEDANG_DISIAPKAN', ts: '2026-12-26T10:01:00Z' },
  });
  await tick();
  assert.equal(snapCount, 2, 'Gap seq wajib memicu 1 snapshot resync');

  // Reconnect memicu 1 snapshot resync
  ws1.close(1006, 'network-drop');
  rt.flushTimersByMs(2000);
  await tick();
  assert.equal(rt.wsInstances.length, 2);
  rt.wsInstances[1].triggerOpen();
  await tick();
  assert.equal(snapCount, 3, 'Reconnect wajib memicu 1 snapshot resync');
});

await check('6. Integrasi endpoint worker.mjs: GET /api/layar-snapshot tidak mengembalikan menu/harga dan tolak 403 saat belum aktif', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const exp = addDaysYmd(today, 20);
  const now = new Date().toISOString();

  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, negara, mata_uang, addon_expires_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('l_t2_off', 'T2-OFF', 'Warung Mati', 'a@b.c', 'h', 1, exp, 'RM 59', 'bulanan', '', 'MY', 'MYR', '', now, now);
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, negara, mata_uang, addon_expires_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('l_t2_on', 'T2-ON', 'Restoran Layar', 'a@b.c', 'h', 1, exp, 'RM 59', 'bulanan', '', 'MY', 'MYR', JSON.stringify({ layar_status: exp }), now, now);
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'add_t2_on', 'addons_T2-ON', JSON.stringify({ layar_status: true }), now, now
  );
  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, pelayan, kasir, bayar, items, no_antrian, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('ord_t2_1', 'T2-ON', 'Meja 9', 'Laksa Rahasia', 2, 'siap', '1875', '3750', 'QR: Siti', 'Kasir Ina', 'QRIS', JSON.stringify({ tip: 'takeaway' }), 'T-03', now, now);

  const env = {
    DB: {
      prepare(sql) {
        const make = (args) => ({
          bind(...a) { return make(a); },
          async first() { return sqlite.prepare(sql).get(...args) || null; },
          async all() { return { success: true, results: sqlite.prepare(sql).all(...args) }; },
          async run() {
            const info = sqlite.prepare(sql).run(...args);
            return { success: true, meta: { changes: Number(info.changes) || 0 } };
          },
        });
        return make([]);
      },
    },
    ADMIN_KV: {
      _m: new Map(),
      async get(k, t) { const v = this._m.get(k); return v ? (t === 'json' ? JSON.parse(v) : v) : null; },
      async put(k, v) { this._m.set(k, String(v)); },
      async delete(k) { this._m.delete(k); },
    },
  };

  const rOff = await worker.fetch(new Request('https://example.test/api/layar-snapshot?kode=T2-OFF'), env, { waitUntil() {} });
  assert.equal(rOff.status, 403);
  const dOff = await rOff.json();
  assert.equal(dOff.code, 'LAYAR_ADDON_TIDAK_AKTIF');

  const rOn = await worker.fetch(new Request('https://example.test/api/layar-snapshot?kode=T2-ON'), env, { waitUntil() {} });
  assert.equal(rOn.status, 200);
  const dOn = await rOn.json();
  assert.equal(dOn.nama_warung, 'Restoran Layar');
  assert.deepEqual(Object.keys(dOn.daftar_antrian[0]).sort(), ['no_antrian', 'status_layar', 'ts']);
  const raw = JSON.stringify(dOn);
  for (const forbidden of ['Laksa', '1875', '3750', 'Meja 9', 'Siti', 'Kasir Ina', 'QRIS', 'harga', 'total', 'menu', 'meja', 'pelayan', 'catatan', 'kasir', 'bayar']) {
    assert.equal(raw.includes(forbidden), false, 'Snapshot bocor: ' + forbidden);
  }

  sqlite.close();
});

console.log(`=== HASIL LAYAR STATUS TAHAP 2: ${passed} lulus, ${failed} gagal ===`);
if (failed > 0) process.exit(1);
