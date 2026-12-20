import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { broadcastMenuUpdates } from '../worker/menu.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeEnv(capture) {
  const selects = [];
  const settingsMap = new Map([['versi_menu_K1', { id: 's1', key: 'versi_menu_K1', value: JSON.stringify({ v: 4 }) }]]);
  const menus = Array.from({ length: 30 }, (_, i) => ({
    id: `m_${i + 1}`,
    kedai: 'K1',
    nama: `Menu Resep ${i + 1}`,
    harga: 1500 + i * 100,
    modal: 700 + i * 50,
    dapur: i % 2 === 0 ? 'Makanan' : 'Minuman',
    kategori: 'Makanan',
    stok: 0,
    diskon: 0,
    foto_url: '',
    cara_stok: 'resep',
    ditandai_habis: i === 29 ? 1 : 0,
    ditandai_habis_oleh: i === 29 ? 'BOS' : '',
    ditandai_habis_pada: i === 29 ? '2026-12-20T00:00:00Z' : '',
    tampil_sisa_katalog: 0,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
  }));
  const bahan = [{ id: 'b_1', kedai: 'K1', nama: 'Ayam', satuan: 'gram', stok: 200 }];
  const rincian = menus.map((m, i) => ({ id: `r_${i}`, kedai: 'K1', menu_id: m.id, bahan_id: 'b_1', qty: 100, satuan: 'gram' }));

  const env = {
    DB: {
      prepare(sql) {
        return {
          _sql: sql,
          _params: [],
          bind(...p) { this._params = p; return this; },
          async first() {
            selects.push(this._sql);
            if (/FROM settings/i.test(this._sql)) return settingsMap.get(this._params[0]) || null;
            return null;
          },
          async all() {
            selects.push(this._sql);
            if (/FROM menus/i.test(this._sql)) return { results: menus };
            if (/FROM rincian_menu/i.test(this._sql)) return { results: rincian };
            if (/FROM bahan/i.test(this._sql)) return { results: bahan };
            return { results: [] };
          },
          async run() {
            if (/UPDATE settings/i.test(this._sql)) {
              const cur = settingsMap.get('versi_menu_K1');
              cur.value = this._params[0];
            }
            return { success: true, meta: { changes: 1 } };
          },
        };
      },
    },
    KEDAI_ROOM: {
      idFromName(n) { return n; },
      get() {
        return {
          async fetch(_url, init) {
            capture.push(JSON.parse(init.body));
            return new Response(JSON.stringify({ ok: true, seq: capture.length, sent: 1 }));
          },
        };
      },
    },
  };
  return { env, selects, menus, rincian, bahan };
}

async function runServerTests() {
  // 1. Preloaded 30 shared-ingredient menus -> 3 broadcasts (1 per role group), 0 SELECT on menus/rincian_menu/bahan
  const cap1 = [];
  const pending1 = [];
  const { env: env1, selects: sel1, menus, rincian, bahan } = makeEnv(cap1);
  const updated30 = menus.map((m) => ({ menu_id: m.id, stok_sesudah: 2, menuRow: m }));
  // Duplicate entry should be deduped
  updated30.push({ menu_id: 'm_1', stok_sesudah: 2, menuRow: menus[0] });
  const v1 = await broadcastMenuUpdates(env1, { waitUntil: (p) => pending1.push(p) }, 'K1', updated30, {
    preloaded: { allMenus: menus, allRincian: rincian, allBahan: bahan },
  });
  await Promise.all(pending1);

  assert.equal(v1, 5);
  assert.equal(cap1.length, 3, 'Harus tepat 3 broadcast (bos, kasir+pelayan, dapur)');
  assert.equal(sel1.filter((s) => /FROM (menus|rincian_menu|bahan)/i.test(s)).length, 0, 'Tidak boleh SELECT ulang menus/rincian_menu/bahan saat preloaded ada');
  assert.equal(sel1.filter((s) => /FROM settings/i.test(s)).length, 1, 'Hanya baca settings versi_menu sekali');

  const bosEv = cap1.find((b) => b.roles.length === 1 && b.roles[0] === 'bos');
  const kpEv = cap1.find((b) => b.roles.includes('kasir') && b.roles.includes('pelayan'));
  const dapEv = cap1.find((b) => b.roles.length === 1 && b.roles[0] === 'dapur');

  assert.equal(bosEv.type, 'menu_batch_updated');
  assert.equal(kpEv.type, 'menu_batch_updated');
  assert.equal(dapEv.type, 'menu_batch_updated');
  assert.equal(bosEv.data.menus.length, 30, 'Duplikat menu_id harus di-dedupe');
  assert.equal(bosEv.data.versi_menu, 5);
  assert.equal(bosEv.data.menus[0].modal, 700);
  assert.equal(bosEv.data.menus[0].stok, null);
  assert.equal(bosEv.data.menus[0].cukup_porsi, 2);
  assert.equal(bosEv.data.menus[0].berbagi, true);
  assert.deepEqual(bosEv.data.menus[0].berbagi_bahan, ['Ayam']);
  assert.equal(bosEv.data.menus[29].ditandai_habis, 1);

  assert.equal('modal' in kpEv.data.menus[0], false, 'Kasir/pelayan tidak boleh terima modal');
  assert.equal(kpEv.data.menus[0].stok, 2, 'Kasir/pelayan terima stok resep = cukup_porsi');
  assert.equal(kpEv.data.menus[0].cukup_porsi, 2);

  for (const dm of dapEv.data.menus) {
    for (const f of ['stok', 'cukup_porsi', 'modal', 'cara_stok', 'tampil_sisa_katalog', 'ditandai_habis_pada', 'ditandai_habis_oleh']) {
      assert.equal(f in dm, false, `Dapur dilarang terima ${f}`);
    }
  }
  assert.equal(dapEv.data.menus[29].ditandai_habis, 1);

  // 2. Fallback without preloaded -> reads menus, rincian_menu, bahan and still sends 3 combined events
  const cap2 = [];
  const pending2 = [];
  const { env: env2, selects: sel2 } = makeEnv(cap2);
  await broadcastMenuUpdates(env2, { waitUntil: (p) => pending2.push(p) }, 'K1', updated30.slice(0, 2));
  await Promise.all(pending2);
  assert.equal(cap2.length, 3);
  assert.equal(cap2[0].type, 'menu_batch_updated');
  assert.equal(sel2.filter((s) => /FROM (menus|rincian_menu|bahan)/i.test(s)).length, 3, 'Fallback tanpa preloaded membaca 3 tabel');

  // 3. Single menu -> emits legacy menu_updated (3 events total, 1 per role group)
  const cap3 = [];
  const pending3 = [];
  const { env: env3, selects: sel3 } = makeEnv(cap3);
  await broadcastMenuUpdates(env3, { waitUntil: (p) => pending3.push(p) }, 'K1', [updated30[0]], {
    preloaded: { allMenus: menus, allRincian: rincian, allBahan: bahan },
  });
  await Promise.all(pending3);
  assert.equal(cap3.length, 3);
  assert.ok(cap3.every((b) => b.type === 'menu_updated'));
  assert.equal(sel3.filter((s) => /FROM (menus|rincian_menu|bahan)/i.test(s)).length, 0);

  return { bosEv, kpEv, dapEv };
}

function loadClientHandler(fileName, handlerName, role) {
  const code = fs.readFileSync(path.join(ROOT, fileName), 'utf8');
  const startIdx = code.indexOf(`function ${handlerName}(`);
  assert.ok(startIdx >= 0, `Tidak menemukan ${handlerName} di ${fileName}`);
  const endMarker = 'function startPush(';
  const endIdx = code.indexOf(endMarker, startIdx);
  assert.ok(endIdx > startIdx, `Tidak menemukan akhir blok ${handlerName} di ${fileName}`);
  const snippet = code.slice(startIdx, endIdx);

  const storage = new Map();
  let renderCount = 0;
  const ctx = {
    KODE: 'K1',
    db: {
      orders: [],
      menus: [
        { id: 'm_1', n: 'Menu Lama 1', h: 1000, modal: 500, d: 'Makanan', stok: 10, ditandai_habis: false },
      ],
    },
    versiMenuBos: 4,
    versiMenuLokal: 4,
    _lastMenuVersiServer: 4,
    snapshotAtBos: 0,
    snapshotAtKasir: 0,
    snapshotAtPelayan: 0,
    _dirtyOrderRenderBos: false,
    _dirtyOrderRenderKasir: false,
    _dirtyOrderRenderPelayan: false,
    _dirtyOrderRenderDapur: false,
    toAngka: (v) => Number(v) || 0,
    parseStok: (v) => Number(v) || 0,
    mapOrderRowBos: (x) => x,
    mapOrderRowKasir: (x) => x,
    mapOrderRowPelayan: (x) => x,
    mapOrderRowDapur: (x) => x,
    renderCacheStatusBos: () => {},
    cekBeepPelayan: () => {},
    cekBeepDapur: () => {},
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
  };
  vm.createContext(ctx);
  vm.runInContext(snippet, ctx, { filename: fileName });
  const call = (ev, meta = { isLast: true }) => {
    const syncs = [];
    ctx[handlerName](ev, (scope) => syncs.push(scope), meta, ctx.renderFn);
    return syncs;
  };
  return { ctx, call, getRenderCount: () => renderCount, storage, role };
}

function runClientTests({ bosEv, kpEv, dapEv }) {
  const clients = [
    loadClientHandler('bos.js', 'handlerBos', 'bos'),
    loadClientHandler('kasir.js', 'handlerKasir', 'kasir'),
    loadClientHandler('pelayan.js', 'handlerPelayan', 'pelayan'),
    loadClientHandler('dapur.js', 'handlerDapur', 'dapur'),
  ];
  const evByRole = { bos: bosEv, kasir: kpEv, pelayan: kpEv, dapur: dapEv };

  for (const c of clients) {
    const ev = evByRole[c.role];
    // (a) Combined menu_batch_updated updates all 30 menus WITHOUT calling doSync('menus')
    const sBatch = c.call(ev, { isLast: true });
    assert.deepEqual(sBatch, [], `${c.role} tidak boleh doSync pada menu_batch_updated lengkap`);
    assert.equal(c.ctx.db.menus.length, 30, `${c.role} harus memuat 30 menu terupdate`);
    assert.equal(c.ctx.db.menus[29].ditandai_habis, true, `${c.role} harus menandai m_30 habis`);
    assert.equal(c.getRenderCount(), 1, `${c.role} harus render sekali untuk batch`);

    if (c.role === 'bos') {
      assert.equal(c.ctx.db.menus[0].modal, 700);
      assert.equal(c.ctx.db.menus[0].stok, null);
      assert.equal(c.ctx.db.menus[0].cukup_porsi, 2);
      assert.equal(c.ctx.versiMenuBos, 5);
    } else if (c.role === 'kasir' || c.role === 'pelayan') {
      assert.equal(c.ctx.db.menus[0].modal, 0);
      assert.equal(c.ctx.db.menus[0].stok, 2);
      assert.equal(c.ctx.db.menus[0].cukup_porsi, 2);
      assert.equal(c.ctx.versiMenuLokal, 5);
    } else {
      // dapur preserves pre-existing h & modal for m_1
      assert.equal(c.ctx.db.menus[0].h, 1000, 'dapur mempertahankan harga lama m_1');
      assert.equal(c.ctx.db.menus[0].modal, 500, 'dapur mempertahankan modal lama m_1');
    }

    // (b) Legacy full menu_updated updates menu in-memory WITHOUT doSync
    const singleData = { ...ev.data.menus[0], nama: 'Menu Diubah Single', harga: 2200, ditandai_habis: 1, versi_menu: 6 };
    const sSingle = c.call({ type: 'menu_updated', data: singleData }, { isLast: true });
    assert.deepEqual(sSingle, [], `${c.role} tidak boleh doSync pada menu_updated lengkap`);
    assert.equal(c.ctx.db.menus[0].n, 'Menu Diubah Single');
    assert.equal(c.ctx.db.menus[0].ditandai_habis, true);
    if (c.role !== 'dapur') assert.equal(c.ctx.db.menus[0].h, 2200);

    // (c) Legacy partial menu_updated ({ id: 'm_1' }) still falls back to doSync('menus')
    const sPartial = c.call({ type: 'menu_updated', data: { id: 'm_1' } }, { isLast: true });
    assert.deepEqual(sPartial, ['menus'], `${c.role} harus fallback doSync('menus') untuk payload parsial`);
  }
}

const evs = await runServerTests();
runClientTests(evs);
console.log('MENU_BATCH_BROADCAST_TESTS_PASSED');
