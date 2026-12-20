import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { broadcastOrderUpdates } from '../worker/pesanan.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeOrdersEnv(capture) {
  return {
    KEDAI_ROOM: {
      idFromName(n) { return n; },
      get() {
        return {
          async fetch(_url, init) {
            capture.push(JSON.parse(init.body));
            return new Response(JSON.stringify({ ok: true, seq: capture.length, sent: 4 }));
          },
        };
      },
    },
  };
}

function makeOrderRow(i, status = 'baru') {
  return {
    id: `ord_${i}`,
    $id: `ord_${i}`,
    kedai: 'K1',
    meja: 'Meja 1',
    menu: `Menu ${i}`,
    menu_id: `m_${i}`,
    qty: i,
    status,
    harga: '1000',
    total: String(1000 * i),
    harga_asli: 1000,
    diskon: 0,
    pelayan: 'Budi',
    kasir: 'Ani',
    bayar: '',
    items: JSON.stringify({ g: 'G1', src: 'katalog' }),
    created_at: '2026-12-20T01:00:00.000Z',
    updated_at: '2026-12-20T01:05:00.000Z',
    $createdAt: '2026-12-20T01:00:00.000Z',
    $updatedAt: '2026-12-20T01:05:00.000Z',
  };
}

async function runServerTests() {
  // 1. 5 orders (+ duplicate id) -> 1 order_batch_updated to ALL_SHOP_ROLES
  const capBatch = [];
  const pBatch = [];
  const rows5 = [1, 2, 3, 4, 5].map((i) => makeOrderRow(i, 'baru'));
  const count = broadcastOrderUpdates(
    makeOrdersEnv(capBatch),
    { waitUntil: (p) => pBatch.push(p) },
    'K1',
    [...rows5, { ...rows5[0], kasir: 'Siti' }]
  );
  await Promise.all(pBatch);

  assert.equal(count, 5, 'Duplikat id harus di-dedupe menjadi 5 order');
  assert.equal(capBatch.length, 1, 'Harus tepat 1 broadcast order_batch_updated');
  assert.equal(capBatch[0].type, 'order_batch_updated');
  assert.deepEqual(capBatch[0].roles, ['bos', 'kasir', 'pelayan', 'dapur']);
  assert.equal(capBatch[0].data.orders.length, 5);
  assert.equal(capBatch[0].data.orders[0].kasir, 'Siti', 'Entri duplikat terakhir harus menang');
  assert.equal(capBatch[0].data.orders[4].id, 'ord_5');
  assert.equal(capBatch[0].data.orders[4].status, 'baru');

  // 2. Single order -> legacy order_updated
  const capSingle = [];
  const pSingle = [];
  const cSingle = broadcastOrderUpdates(
    makeOrdersEnv(capSingle),
    { waitUntil: (p) => pSingle.push(p) },
    'K1',
    [rows5[0]]
  );
  await Promise.all(pSingle);
  assert.equal(cSingle, 1);
  assert.equal(capSingle.length, 1);
  assert.equal(capSingle[0].type, 'order_updated');
  assert.equal(capSingle[0].data.id, 'ord_1');
  assert.deepEqual(capSingle[0].roles, ['bos', 'kasir', 'pelayan', 'dapur']);

  // 3. Empty -> no broadcast
  const capEmpty = [];
  const cEmpty = broadcastOrderUpdates(makeOrdersEnv(capEmpty), {}, 'K1', []);
  assert.equal(cEmpty, 0);
  assert.equal(capEmpty.length, 0);

  return { batchEv: capBatch[0], singleEv: capSingle[0] };
}

function loadClientHandler(fileName, handlerName, mergeName, role) {
  const code = fs.readFileSync(path.join(ROOT, fileName), 'utf8');
  const mStart = code.indexOf(`function ${mergeName}(`);
  assert.ok(mStart >= 0, `Tidak menemukan ${mergeName} di ${fileName}`);
  const mEnd = code.indexOf('\nfunction ', mStart + 10);
  const mEndAsync = code.indexOf('\nasync function ', mStart + 10);
  const mergeEnd = Math.min(...[mEnd, mEndAsync].filter((n) => n > mStart));
  const mergeSnippet = code.slice(mStart, mergeEnd);

  const startIdx = code.indexOf(`function ${handlerName}(`);
  assert.ok(startIdx >= 0, `Tidak menemukan ${handlerName} di ${fileName}`);
  const endIdx = code.indexOf('function startPush(', startIdx);
  assert.ok(endIdx > startIdx, `Tidak menemukan akhir blok ${handlerName} di ${fileName}`);
  const snippet = code.slice(startIdx, endIdx);

  const storage = new Map();
  let renderCount = 0;
  let beepCount = 0;
  const parseOrderMeta = (raw) => {
    try { return JSON.parse(raw || '{}'); } catch (_) { return {}; }
  };
  const mapOrder = (x) => {
    const meta = parseOrderMeta(x.items);
    return {
      id: x.$id || x.id,
      meja: x.meja,
      menu: x.menu,
      menu_id: x.menu_id || '',
      qty: Number(x.qty) || 1,
      status: x.status,
      harga: Number(x.harga) || 0,
      total: Number(x.total) || 0,
      pelayan: x.pelayan || '',
      kasir: x.kasir || '',
      bayar: x.bayar || '',
      grup: meta.g || '',
      created: x.$createdAt || x.created_at || '',
      updatedAt: x.$updatedAt || x.updated_at || '',
    };
  };
  const ctx = {
    KODE: 'K1',
    window: { parseOrderMeta },
    db: {
      orders: [
        mapOrder(makeOrderRow(1, 'tunggu')),
        mapOrder(makeOrderRow(2, 'tunggu')),
        mapOrder(makeOrderRow(3, 'tunggu')),
      ],
      menus: [],
    },
    versiMenuBos: 1,
    versiMenuLokal: 1,
    snapshotAtBos: 0,
    snapshotAtKasir: 0,
    snapshotAtPelayan: 0,
    _dirtyOrderRenderBos: false,
    _dirtyOrderRenderKasir: false,
    _dirtyOrderRenderPelayan: false,
    _dirtyOrderRenderDapur: false,
    toAngka: (v) => Number(v) || 0,
    parseStok: (v) => Number(v) || 0,
    mapOrderRowBos: mapOrder,
    mapOrderRowKasir: mapOrder,
    mapOrderRowPelayan: mapOrder,
    mapOrderRowDapur: mapOrder,
    renderCacheStatusBos: () => {},
    cekBeepPelayan: () => { beepCount++; },
    cekBeepDapur: () => { beepCount++; },
    simpanRiwayatDapurMenu: () => {},
    loadLogs: () => {},
    localStorage: {
      setItem: (k, v) => storage.set(k, v),
      getItem: (k) => storage.get(k) || null,
    },
    renderFn: () => { renderCount++; },
    console,
    Date,
    Number,
    Boolean,
    Array,
    String,
    Math,
    Object,
  };
  vm.createContext(ctx);
  vm.runInContext(`${mergeSnippet}\n${snippet}`, ctx, { filename: fileName });
  const call = (ev, meta = { isLast: true }) => {
    const syncs = [];
    ctx[handlerName](ev, (scope) => syncs.push(scope), meta, ctx.renderFn);
    return syncs;
  };
  return {
    ctx,
    call,
    getRenderCount: () => renderCount,
    getBeepCount: () => beepCount,
    role,
  };
}

function runClientTests({ batchEv }) {
  const clients = [
    loadClientHandler('bos.js', 'handlerBos', 'mergePartialOrderBos', 'bos'),
    loadClientHandler('kasir.js', 'handlerKasir', 'mergePartialOrderKasir', 'kasir'),
    loadClientHandler('pelayan.js', 'handlerPelayan', 'mergePartialOrderPelayan', 'pelayan'),
    loadClientHandler('dapur.js', 'handlerDapur', 'mergePartialOrderDapur', 'dapur'),
  ];

  for (const c of clients) {
    // 1. Batch event updates 3 existing orders & inserts 2 new full orders in ONE render, 0 doSync
    const sBatch = c.call(batchEv, { isLast: true });
    assert.deepEqual(sBatch, [], `${c.role} tidak boleh doSync pada order_batch_updated lengkap`);
    assert.equal(c.ctx.db.orders.length, 5, `${c.role} harus punya 5 order setelah batch`);
    assert.ok(c.ctx.db.orders.every((o) => o.status === 'baru'), `${c.role} semua order harus berubah ke baru`);
    assert.equal(c.ctx.db.orders[0].kasir, 'Siti', `${c.role} harus memperbarui field kasir`);
    assert.equal(c.ctx.db.orders[4].menu, 'Menu 5', `${c.role} harus memasukkan order baru lengkap`);
    assert.equal(c.getRenderCount(), 1, `${c.role} harus render tepat sekali untuk 1 event batch`);
    if (c.role === 'pelayan' || c.role === 'dapur') {
      assert.equal(c.getBeepCount(), 1, `${c.role} harus memanggil cekBeep sekali`);
    }

    // 2. Legacy order_updated (partial) still works without doSync
    const sPartial = c.call({ type: 'order_updated', data: { id: 'ord_2', status: 'siap' } }, { isLast: true });
    assert.deepEqual(sPartial, [], `${c.role} order_updated parsial harus tetap ditangani`);
    assert.equal(c.ctx.db.orders.find((o) => o.id === 'ord_2').status, 'siap');
    assert.equal(c.getRenderCount(), 2);

    // 3. Legacy order_updated (full row, new id) still inserts without doSync
    const sFullNew = c.call({ type: 'order_updated', data: makeOrderRow(6, 'baru') }, { isLast: true });
    assert.deepEqual(sFullNew, [], `${c.role} order_updated penuh baru harus tetap ditangani`);
    assert.equal(c.ctx.db.orders.length, 6);
    assert.equal(c.ctx.db.orders.find((o) => o.id === 'ord_6').status, 'baru');

    // 4. Fallback doSync('om') for invalid/empty batch & incomplete unknown order
    assert.deepEqual(c.call({ type: 'order_batch_updated', data: { orders: [] } }), ['om']);
    assert.deepEqual(c.call({ type: 'order_batch_updated', data: { orders: [{ id: 'ord_unknown' }] } }), ['om']);
    assert.deepEqual(c.call({ type: 'order_updated', data: { id: 'ord_unknown', status: 'baru' } }), ['om']);
  }
}

const evs = await runServerTests();
runClientTests(evs);
console.log('ORDER_BATCH_BROADCAST_TESTS_PASSED');
