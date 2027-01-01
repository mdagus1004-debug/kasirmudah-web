const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');

let _workerModPromise = null;
function getWorkerMod() {
  if (!_workerModPromise) {
    const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
    _workerModPromise = Promise.all([
      load('worker.mjs'),
      load('worker/helpers.mjs'),
      load('worker/auth.mjs'),
      load('worker/lisensi.mjs'),
      load('worker/pesanan.mjs'),
      load('worker/grow.mjs'),
      load('worker/grow-nightly.mjs'),
      load('worker/backup.mjs'),
      load('worker/pembayaran.mjs'),
    ]).then(([
      workerMod,
      helpersMod,
      authMod,
      lisensiMod,
      pesananMod,
      growMod,
      growNightlyMod,
      backupMod,
      pembayaranMod,
    ]) => ({
      default: workerMod.default,
      KedaiRoom: workerMod.KedaiRoom,
      formatYmdInTz: helpersMod.formatYmdInTz,
      normalizeTimezone: helpersMod.normalizeTimezone,
      hashPin: authMod.hashPin,
      verifyPinHash: authMod.verifyPinHash,
      createShopSession: authMod.createShopSession,
      ADDON_PRICES_RM: lisensiMod.ADDON_PRICES_RM,
      ORDER_TOTAL_TOLERANCE: pesananMod.ORDER_TOTAL_TOLERANCE,
      hitungPajakDanServiceServer: pesananMod.hitungPajakDanServiceServer,
      computeServerOrderPricing: pesananMod.computeServerOrderPricing,
      GROW_AI_DEFAULT_BASE_URL: growMod.GROW_AI_DEFAULT_BASE_URL,
      GROW_AI_DEFAULT_MODEL_MAX: growMod.GROW_AI_DEFAULT_MODEL_MAX,
      GROW_AI_DEFAULT_MODEL_FLASH: growMod.GROW_AI_DEFAULT_MODEL_FLASH,
      GROW_AI_MONTHLY_CAP_RM: growMod.GROW_AI_MONTHLY_CAP_RM,
      GROW_AI_USD_TO_RM: growMod.GROW_AI_USD_TO_RM,
      GROW_AI_MODEL_RATES_USD_PER_1M: growMod.GROW_AI_MODEL_RATES_USD_PER_1M,
      GROW_NIGHTLY_CRON: growMod.GROW_NIGHTLY_CRON,
      GROW_SELECT_SESSION_TTL_MS: growMod.GROW_SELECT_SESSION_TTL_MS,
      getGrowAiBaseUrl: growMod.getGrowAiBaseUrl,
      getGrowAiApiKey: growMod.getGrowAiApiKey,
      getGrowModelMax: growMod.getGrowModelMax,
      getGrowModelFlash: growMod.getGrowModelFlash,
      computeGrowAiCostRm: growMod.computeGrowAiCostRm,
      runGrowNightly: growNightlyMod.runGrowNightly,
      getGrowAccessInfo: growNightlyMod.getGrowAccessInfo,
      runBackup: backupMod.runBackup,
      Sha256Streamer: backupMod.Sha256Streamer,
      MODEL_BACA_RESI: pembayaranMod.MODEL_BACA_RESI,
      bacaResi: pembayaranMod.bacaResi,
      evaluasiResiOtomatis: pembayaranMod.evaluasiResiOtomatis,
    }));
  }
  return _workerModPromise;
}

function makeMockKv() {
  const map = new Map();
  return {
    _map: map,
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') {
        try { return JSON.parse(val); } catch (_) { return null; }
      }
      return val;
    },
    async put(k, v) {
      map.set(k, String(v));
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys };
    },
  };
}

function makeMockD1(initialTables = {}) {
  const tables = {
    orders: [],
    menus: [],
    mejas: [],
    stafs: [],
    dapurs: [],
    logs: [],
    settings: [],
    licenses: [],
    addon_requests: [],
    perpanjang_requests: [],
    pengaturan: [],
    otp_codes: [],
    bahan: [],
    rincian_menu: [],
    pergerakan_stok: [],
    grow_saran: [],
    grow_briefing: [],
    grow_laporan_mingguan: [],
    grow_ai_usage: [],
    grow_keputusan_riwayat: [],
    grow_select_sesi: [],
  };
  for (const [name, list] of Object.entries(initialTables || {})) {
    if (!tables[name] || !Array.isArray(list)) continue;
    tables[name] = list.map((r) => {
      const copy = { ...r };
      if (!copy.id && copy.$id) copy.id = copy.$id;
      if (!copy.created_at && copy.$createdAt) copy.created_at = copy.$createdAt;
      if (!copy.updated_at && copy.$updatedAt) copy.updated_at = copy.$updatedAt;
      if (!copy.created_at) copy.created_at = new Date().toISOString();
      if (!copy.updated_at) copy.updated_at = copy.created_at;
      delete copy.$id;
      delete copy.$createdAt;
      delete copy.$updatedAt;
      return copy;
    });
  }

  const uniqueCols = {
    licenses: ['kode_warung'],
    settings: ['key'],
    pengaturan: ['kedai'],
    otp_codes: ['email'],
  };

  function cleanIdent(s) {
    return String(s || '').trim().replace(/^["`[]|["`\]]$/g, '');
  }

  function matchLike(value, pattern) {
    const escaped = String(pattern || '').replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const regexStr = '^' + escaped.replace(/%/g, '.*').replace(/_/g, '.') + '$';
    return new RegExp(regexStr, 'i').test(String(value ?? ''));
  }

  function buildFilter(whereSql, params, startIdx) {
    if (!whereSql) return { fn: () => true, nextIdx: startIdx };
    const clauses = whereSql.split(/\s+AND\s+/i).map((c) => c.trim()).filter(Boolean);
    let idx = startIdx;
    const checks = clauses.map((clause) => {
      let m = clause.match(/^LOWER\(\s*([^)]+)\s*\)\s*=\s*\?$/i);
      if (m) {
        const col = cleanIdent(m[1]);
        const target = String(params[idx++] ?? '').toLowerCase();
        return (row) => String(row[col] ?? '').toLowerCase() === target;
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s+LIKE\s+\?$/i);
      if (m) {
        const col = cleanIdent(m[1]);
        const pat = params[idx++];
        return (row) => matchLike(row[col], pat);
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*>=\s*\?$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const val = params[idx++];
        return (row) => String(row[col] ?? '') >= String(val ?? '');
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*<=\s*\?$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const val = params[idx++];
        return (row) => String(row[col] ?? '') <= String(val ?? '');
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*<\s*\?$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const val = params[idx++];
        return (row) => {
          const rv = row[col];
          if (rv === null || rv === undefined || rv === '') return false;
          return String(rv) < String(val ?? '');
        };
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s+NOT\s+IN\s*\(([^)]+)\)$/i);
      if (m) {
        const col = cleanIdent(m[1]);
        const items = m[2].split(',').map((s) => s.trim()).map((s) => {
          if (s === '?') return params[idx++];
          const qm = s.match(/^'(.*)'$/);
          return qm ? qm[1] : s;
        });
        return (row) => !items.includes(row[col]);
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s+IN\s*\(([^)]+)\)$/i);
      if (m) {
        const col = cleanIdent(m[1]);
        const items = m[2].split(',').map((s) => s.trim()).map((s) => {
          if (s === '?') return params[idx++];
          const qm = s.match(/^'(.*)'$/);
          return qm ? qm[1] : s;
        });
        return (row) => items.includes(row[col]);
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*>\s*\?$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const val = params[idx++];
        return (row) => {
          const rv = row[col];
          if (rv === null || rv === undefined || rv === '') return false;
          return String(rv) > String(val ?? '');
        };
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*'([^']*)'$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const val = m[2];
        return (row) => String(row[col] ?? '') === val;
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*(-?\d+(?:\.\d+)?)$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const num = Number(m[2]);
        return (row) => Number(row[col]) === num;
      }
      m = clause.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*\?$/);
      if (m) {
        const col = cleanIdent(m[1]);
        const val = params[idx++];
        return (row) => {
          const rv = row[col];
          if (rv === val) return true;
          if (typeof rv === 'number' || typeof val === 'number') return String(rv) === String(val);
          return rv === val;
        };
      }
      throw new Error('Unsupported WHERE clause in mock D1: ' + clause);
    });
    return { fn: (row) => checks.every((c) => c(row)), nextIdx: idx };
  }

  function checkUnique(tableName, candidateRow, ignoreId = null) {
    const rows = tables[tableName];
    if (candidateRow.id !== undefined) {
      if (rows.some((r) => r.id === candidateRow.id && r.id !== ignoreId)) {
        throw new Error('UNIQUE constraint failed: ' + tableName + '.id');
      }
    }
    for (const col of (uniqueCols[tableName] || [])) {
      if (candidateRow[col] !== undefined && candidateRow[col] !== '') {
        if (rows.some((r) => r[col] === candidateRow[col] && r.id !== ignoreId)) {
          throw new Error('UNIQUE constraint failed: ' + tableName + '.' + col);
        }
      }
    }
    if (tableName === 'rincian_menu') {
      if (rows.some((r) => r.kedai === candidateRow.kedai && r.menu_id === candidateRow.menu_id && r.bahan_id === candidateRow.bahan_id && r.id !== ignoreId)) {
        throw new Error('UNIQUE constraint failed: rincian_menu.kedai, rincian_menu.menu_id, rincian_menu.bahan_id');
      }
    }
    if (tableName === 'pergerakan_stok' && !['awal', 'masuk', 'jual', 'retur', 'penyesuaian'].includes(candidateRow.jenis)) {
      throw new Error('CHECK constraint failed: pergerakan_stok.jenis');
    }
    if (tableName === 'grow_saran' && candidateRow.status !== undefined && !['baru', 'diterima', 'diabaikan', 'selesai'].includes(candidateRow.status)) {
      throw new Error('CHECK constraint failed: grow_saran.status');
    }
    if (tableName === 'grow_saran' && candidateRow.sumber !== undefined && !['aturan', 'ai'].includes(candidateRow.sumber)) {
      throw new Error('CHECK constraint failed: grow_saran.sumber');
    }
    if (tableName === 'grow_briefing') {
      if (rows.some((r) => r.kedai === candidateRow.kedai && r.tanggal === candidateRow.tanggal && r.id !== ignoreId)) {
        throw new Error('UNIQUE constraint failed: grow_briefing.kedai, grow_briefing.tanggal');
      }
      if (candidateRow.status_respon !== undefined && !['', 'buat', 'tidak_cocok'].includes(candidateRow.status_respon)) {
        throw new Error('CHECK constraint failed: grow_briefing.status_respon');
      }
      if (candidateRow.sumber !== undefined && !['ai', 'aturan'].includes(candidateRow.sumber)) {
        throw new Error('CHECK constraint failed: grow_briefing.sumber');
      }
    }
    if (tableName === 'grow_laporan_mingguan') {
      if (rows.some((r) => r.kedai === candidateRow.kedai && r.minggu_key === candidateRow.minggu_key && r.id !== ignoreId)) {
        throw new Error('UNIQUE constraint failed: grow_laporan_mingguan.kedai, grow_laporan_mingguan.minggu_key');
      }
    }
    if (tableName === 'grow_ai_usage') {
      if (rows.some((r) => r.kedai === candidateRow.kedai && r.bulan === candidateRow.bulan && r.id !== ignoreId)) {
        throw new Error('UNIQUE constraint failed: grow_ai_usage.kedai, grow_ai_usage.bulan');
      }
    }
    if (tableName === 'grow_keputusan_riwayat') {
      if (rows.some((r) => r.kedai === candidateRow.kedai && r.sumber_jenis === candidateRow.sumber_jenis && r.referensi_id === candidateRow.referensi_id && r.id !== ignoreId)) {
        throw new Error('UNIQUE constraint failed: grow_keputusan_riwayat.kedai, sumber_jenis, referensi_id');
      }
      if (candidateRow.sumber_jenis !== undefined && !['saran', 'briefing', 'hasil_7_hari', 'select'].includes(candidateRow.sumber_jenis)) {
        throw new Error('CHECK constraint failed: grow_keputusan_riwayat.sumber_jenis');
      }
      if (candidateRow.keputusan !== undefined && !['diterima', 'diabaikan', 'selesai', 'buat', 'tidak_cocok', 'dievaluasi'].includes(candidateRow.keputusan)) {
        throw new Error('CHECK constraint failed: grow_keputusan_riwayat.keputusan');
      }
    }
    if (tableName === 'grow_select_sesi') {
      if (candidateRow.tahap !== undefined && !['pilihan', 'tindakan'].includes(candidateRow.tahap)) {
        throw new Error('CHECK constraint failed: grow_select_sesi.tahap');
      }
      if (candidateRow.sumber !== undefined && !['ai', 'aturan'].includes(candidateRow.sumber)) {
        throw new Error('CHECK constraint failed: grow_select_sesi.sumber');
      }
      if (candidateRow.status_respon !== undefined && !['', 'buat', 'tidak_cocok'].includes(candidateRow.status_respon)) {
        throw new Error('CHECK constraint failed: grow_select_sesi.status_respon');
      }
    }
    if (tableName === 'antrian_counter') {
      if (ignoreId === undefined && rows.some((r) => r.kedai === candidateRow.kedai && r.tanggal === candidateRow.tanggal && r.tipe === candidateRow.tipe)) {
        throw new Error('UNIQUE constraint failed: antrian_counter.kedai, tanggal, tipe');
      }
    }
  }

  function execSql(sql, params = []) {
    const q = String(sql || '').trim();
    if (/^PRAGMA\s+table_info\(\s*grow_saran\s*\)/i.test(q)) {
      return { results: [{ name: 'id' }, { name: 'sumber' }], meta: { changes: 0 } };
    }
    if (/^PRAGMA\s+table_info\(\s*grow_select_sesi\s*\)/i.test(q)) {
      return { results: [{ name: 'id' }, { name: 'version' }], meta: { changes: 0 } };
    }
    if (/^PRAGMA\s+table_info\(\s*orders\s*\)/i.test(q)) {
      return { results: [{ name: 'id' }, { name: 'no_antrian' }], meta: { changes: 0 } };
    }
    if (/^SELECT\s+sql\s+FROM\s+sqlite_master\b/i.test(q)) {
      return { results: [], meta: { changes: 0 } };
    }
    if (/^ALTER\s+TABLE\s+/i.test(q)) {
      return { results: [], meta: { changes: 0 } };
    }
    const ddlTbl = q.match(/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+("?[a-zA-Z0-9_]+"?)/i);
    if (ddlTbl) {
      const tname = cleanIdent(ddlTbl[1]);
      if (!tables[tname]) tables[tname] = [];
      return { results: [], meta: { changes: 0 } };
    }
    if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+/i.test(q)) {
      return { results: [], meta: { changes: 0 } };
    }
    if (/^SELECT\s+DISTINCT\s+substr\(datetime\(created_at,\s*\?\),\s*1,\s*10\)\s+AS\s+ymd\b/i.test(q)) {
      const [tzMod, kedai] = params;
      const mm = String(tzMod || '').match(/^([+-]?\d+)\s*minutes$/i);
      const offMin = mm ? parseInt(mm[1], 10) : 0;
      const seen = new Set();
      for (const o of tables.orders) {
        if (o.kedai !== kedai || o.status !== 'selesai') continue;
        const ms = Date.parse(String(o.created_at || ''));
        if (!Number.isFinite(ms)) continue;
        seen.add(new Date(ms + offMin * 60000).toISOString().slice(0, 10));
      }
      return { results: Array.from(seen).sort().map((ymd) => ({ ymd })), meta: { changes: 0 } };
    }
    if (/^SELECT\b/i.test(q) && /\bAS\s+omzet,\s*COUNT\(\*\)\s+AS\s+pesanan,/i.test(q) && /\bAS\s+porsi\b/i.test(q)) {
      const calcOmzet = (o) => {
        const tot = parseFloat(String(o.total ?? '').trim());
        if (Number.isFinite(tot) && tot > 0) return tot;
        const mid = String(o.menu_id || '');
        const mn = tables.menus.find((m) => m.kedai === o.kedai && (mid !== '' ? m.id === mid : m.nama === o.menu));
        return (Number(mn && mn.harga) || 0) * (Number(o.qty) || 0);
      };
      const isMenuScoped = /o\.menu_id\s*=\s*\?/.test(q);
      const [kedai, p1, p2, p3, p4] = params;
      const startIso = isMenuScoped ? String(p3) : String(p1);
      const endIso = isMenuScoped ? String(p4) : String(p2);
      const menuId = isMenuScoped ? String(p1 || '') : '';
      const menuNama = isMenuScoped ? String(p2 || '') : '';
      let omzet = 0, pesanan = 0, porsi = 0;
      for (const o of tables.orders) {
        const ca = String(o.created_at || '');
        if (o.kedai !== kedai || o.status !== 'selesai' || ca < startIso || ca >= endIso) continue;
        if (isMenuScoped) {
          const omid = String(o.menu_id || '');
          const match = (omid !== '' && omid === menuId) || (omid === '' && String(o.menu || '') === menuNama);
          if (!match) continue;
        }
        omzet += calcOmzet(o);
        pesanan++;
        porsi += (Number(o.qty) || 0);
      }
      return { results: [{ omzet, pesanan, porsi }], meta: { changes: 0 } };
    }
    let cm = q.match(/^SELECT\s+COUNT\(\*\)(?:\s+AS\s+([a-zA-Z0-9_]+))?\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+(.+?))?$/i);
    if (cm) {
      const alias = cm[1] || 'COUNT(*)';
      const rows = tables[cm[2]];
      if (!rows) throw new Error('no such table: ' + cm[2]);
      const { fn } = buildFilter(cm[3], params, 0);
      const cnt = rows.filter(fn).length;
      return { results: [{ [alias]: cnt }], meta: { changes: 0 } };
    }
    if (/^SELECT\b/i.test(q) && /\bAS\s+omzet_hari_ini\b/i.test(q)) {
      const [tS1, tE1, tS2, tE2, tS3, tE3, yS1, yE1, yS2, yE2, kedai, s7, tEnd] = params;
      const calcOmzet = (o) => {
        const tot = parseFloat(String(o.total ?? '').trim());
        if (Number.isFinite(tot) && tot > 0) return tot;
        const mid = String(o.menu_id || '');
        const mn = tables.menus.find((m) => m.kedai === o.kedai && (mid !== '' ? m.id === mid : m.nama === o.menu));
        return (Number(mn && mn.harga) || 0) * (Number(o.qty) || 0);
      };
      let omzetHari = 0, pesHari = 0, porsiHari = 0, omzetKem = 0, pesKem = 0, batal7 = 0, total7 = 0;
      for (const o of tables.orders) {
        const ca = String(o.created_at || '');
        if (o.kedai !== kedai || ca < String(s7) || ca >= String(tEnd)) continue;
        total7++;
        if (o.status === 'batal') batal7++;
        if (o.status === 'selesai') {
          if (ca >= String(tS1) && ca < String(tE1)) omzetHari += calcOmzet(o);
          if (ca >= String(tS2) && ca < String(tE2)) pesHari++;
          if (ca >= String(tS3) && ca < String(tE3)) porsiHari += (Number(o.qty) || 0);
          if (ca >= String(yS1) && ca <= String(yE1)) omzetKem += calcOmzet(o);
          if (ca >= String(yS2) && ca <= String(yE2)) pesKem++;
        }
      }
      return {
        results: [{
          omzet_hari_ini: omzetHari,
          pesanan_hari_ini: pesHari,
          porsi_hari_ini: porsiHari,
          omzet_kemarin: omzetKem,
          pesanan_kemarin: pesKem,
          batal_7_hari: batal7,
          total_pesanan_7_hari: total7,
        }],
        meta: { changes: 0 },
      };
    }
    if (/^SELECT\b/i.test(q) && /\bAS\s+porsi\b/i.test(q) && /\bAS\s+omzet\b/i.test(q) && /\bLIMIT\s+5\b/i.test(q)) {
      const [kedai, s7, tEnd] = params;
      const calcOmzet = (o) => {
        const tot = parseFloat(String(o.total ?? '').trim());
        if (Number.isFinite(tot) && tot > 0) return tot;
        const mid = String(o.menu_id || '');
        const mn = tables.menus.find((m) => m.kedai === o.kedai && (mid !== '' ? m.id === mid : m.nama === o.menu));
        return (Number(mn && mn.harga) || 0) * (Number(o.qty) || 0);
      };
      const agg = new Map();
      for (const o of tables.orders) {
        const ca = String(o.created_at || '');
        if (o.kedai !== kedai || o.status !== 'selesai' || ca < String(s7) || ca >= String(tEnd)) continue;
        const mid = String(o.menu_id || '');
        const key = mid !== '' ? ('id:' + mid) : ('nama:' + String(o.menu || ''));
        if (!agg.has(key)) {
          const mn = mid !== '' ? tables.menus.find((m) => m.kedai === kedai && m.id === mid) : null;
          agg.set(key, { nama: mn ? mn.nama : String(o.menu || ''), porsi: 0, omzet: 0 });
        }
        const cur = agg.get(key);
        cur.porsi += (Number(o.qty) || 0);
        cur.omzet += calcOmzet(o);
      }
      const res = Array.from(agg.values())
        .sort((a, b) => (b.porsi - a.porsi) || (b.omzet - a.omzet) || (a.nama < b.nama ? -1 : a.nama > b.nama ? 1 : 0))
        .slice(0, 5);
      return { results: res, meta: { changes: 0 } };
    }
    if (/^SELECT\b/i.test(q) && /\bAS\s+terjual_14\b/i.test(q)) {
      const [s7i, kedaiI, s14i, tEi, s7n, kedaiN, s14n, tEn, kedaiM] = params;
      const byId = new Map();
      const byNama = new Map();
      for (const o of tables.orders) {
        const ca = String(o.created_at || '');
        const mid = String(o.menu_id || '');
        if (o.status !== 'selesai') continue;
        if (mid !== '' && o.kedai === kedaiI && ca >= String(s14i) && ca < String(tEi)) {
          const cur = byId.get(mid) || { q7: 0, q14: 0 };
          cur.q14 += (Number(o.qty) || 0);
          if (ca >= String(s7i)) cur.q7 += (Number(o.qty) || 0);
          byId.set(mid, cur);
        } else if (mid === '' && o.kedai === kedaiN && ca >= String(s14n) && ca < String(tEn)) {
          const nm = String(o.menu || '');
          const cur = byNama.get(nm) || { q7: 0, q14: 0 };
          cur.q14 += (Number(o.qty) || 0);
          if (ca >= String(s7n)) cur.q7 += (Number(o.qty) || 0);
          byNama.set(nm, cur);
        }
      }
      const res = tables.menus
        .filter((m) => m.kedai === kedaiM)
        .map((m) => {
          const ci = byId.get(m.id) || { q7: 0, q14: 0 };
          const cn = byNama.get(m.nama) || { q7: 0, q14: 0 };
          return { ...m, terjual_7: ci.q7 + cn.q7, terjual_14: ci.q14 + cn.q14 };
        })
        .sort((a, b) => (String(a.nama) < String(b.nama) ? -1 : String(a.nama) > String(b.nama) ? 1 : 0));
      return { results: res, meta: { changes: 0 } };
    }
    if (/^SELECT\b/i.test(q) && /\bAS\s+terpakai_7\b/i.test(q)) {
      const [kedaiP, s7, tEnd, kedaiB] = params;
      const useMap = new Map();
      for (const p of tables.pergerakan_stok) {
        const ca = String(p.created_at || '');
        const bid = p.bahan_id === null || p.bahan_id === undefined ? '' : String(p.bahan_id);
        if (p.kedai !== kedaiP || p.jenis !== 'jual' || bid === '' || ca < String(s7) || ca >= String(tEnd)) continue;
        useMap.set(bid, (useMap.get(bid) || 0) + Math.abs(Number(p.qty) || 0));
      }
      const res = [];
      for (const b of tables.bahan) {
        if (b.kedai !== kedaiB) continue;
        const terpakai7 = useMap.get(b.id) || 0;
        if (terpakai7 <= 0) continue;
        const sisa = (Math.max(0, Number(b.stok) || 0) * 7.0) / terpakai7;
        if (sisa <= 3.000000001) {
          res.push({ id: b.id, nama: b.nama, stok: b.stok, satuan: b.satuan, terpakai_7: terpakai7, __sisa: sisa });
        }
      }
      res.sort((a, b) => (a.__sisa - b.__sisa) || (String(a.nama) < String(b.nama) ? -1 : String(a.nama) > String(b.nama) ? 1 : 0));
      return { results: res.map(({ __sisa, ...rest }) => rest), meta: { changes: 0 } };
    }
    if (/^SELECT\b/i.test(q) && /\bAS\s+jam\b/i.test(q) && /\bGROUP\s+BY\s+jam\b/i.test(q)) {
      const [tzMod, kedai, s14, tEnd] = params;
      const mm = String(tzMod || '').match(/^([+-]?\d+)\s*minutes$/i);
      const offMin = mm ? parseInt(mm[1], 10) : 0;
      const jamMap = new Map();
      for (const o of tables.orders) {
        const ca = String(o.created_at || '');
        if (o.kedai !== kedai || o.status !== 'selesai' || ca < String(s14) || ca >= String(tEnd)) continue;
        const ms = Date.parse(ca);
        if (!Number.isFinite(ms)) continue;
        const jam = new Date(ms + offMin * 60000).getUTCHours();
        jamMap.set(jam, (jamMap.get(jam) || 0) + 1);
      }
      const res = Array.from(jamMap.entries())
        .map(([jam, pesanan]) => ({ jam, pesanan }))
        .sort((a, b) => a.jam - b.jam);
      return { results: res, meta: { changes: 0 } };
    }
    if (/^SELECT\b/i.test(q) && /CASE\s+WHEN\s+stok\s*>\s*0\s+THEN\s+1\s+ELSE\s+0\s+END\s+AS\s+_stok_ada/i.test(q) && /\bFROM\s+menus\b/i.test(q)) {
      const wm = q.match(/\bWHERE\s+(.+)$/i);
      const { fn } = buildFilter(wm ? wm[1] : '', params, 0);
      const res = (tables.menus || []).filter(fn).map((r) => ({
        id: r.id,
        kedai: r.kedai,
        nama: r.nama,
        harga: r.harga,
        dapur: r.dapur,
        kategori: r.kategori,
        diskon: r.diskon,
        foto_url: r.foto_url,
        cara_stok: r.cara_stok,
        ditandai_habis: r.ditandai_habis,
        created_at: r.created_at,
        updated_at: r.updated_at,
        _stok_ada: Number(r.stok) > 0 ? 1 : 0,
      }));
      return { results: res, meta: { changes: 0 } };
    }
    let m = q.match(
      /^SELECT\s+(\*|[a-zA-Z0-9_,\s]+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/i
    );
    if (m) {
      const selCols = m[1].trim() === '*' ? null : m[1].split(',').map((c) => cleanIdent(c)).filter(Boolean);
      const rows = tables[m[2]];
      if (!rows) throw new Error('no such table: ' + m[2]);
      const { fn } = buildFilter(m[3], params, 0);
      let result = rows.map((r, idx) => ({ ...r, __rowid: idx + 1 })).filter(fn);
      if (m[4]) {
        const terms = m[4].split(',').map((part) => {
          const pm = part.trim().match(/^("?[a-zA-Z0-9_]+"?)(?:\s+(ASC|DESC))?$/i);
          return pm ? { col: cleanIdent(pm[1]), desc: String(pm[2] || 'ASC').toUpperCase() === 'DESC' } : null;
        }).filter(Boolean);
        result.sort((a, b) => {
          for (const t of terms) {
            if (t.col.toLowerCase() === 'rowid') {
              if (a.__rowid !== b.__rowid) return t.desc ? (b.__rowid - a.__rowid) : (a.__rowid - b.__rowid);
              continue;
            }
            const av = String(a[t.col] ?? '');
            const bv = String(b[t.col] ?? '');
            if (av < bv) return t.desc ? 1 : -1;
            if (av > bv) return t.desc ? -1 : 1;
          }
          return 0;
        });
      }
      result = result.map(({ __rowid, ...rest }) => {
        if (!selCols) return rest;
        const proj = {};
        for (const c of selCols) proj[c] = rest[c];
        return proj;
      });
      if (m[5]) result = result.slice(0, parseInt(m[5], 10));
      return { results: result, meta: { changes: 0 } };
    }
    m = q.match(/^INSERT\s+(OR\s+IGNORE\s+)?INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)$/i);
    if (m) {
      const orIgnore = Boolean(m[1]);
      const tableName = m[2];
      const rows = tables[tableName];
      if (!rows) throw new Error('no such table: ' + tableName);
      const cols = m[3].split(',').map(cleanIdent);
      const valTokens = [];
      let curTok = '';
      let inStr = false;
      for (let i = 0; i < m[4].length; i++) {
        const ch = m[4][i];
        if (ch === "'" && m[4][i + 1] === "'" && inStr) { curTok += "''"; i++; continue; }
        if (ch === "'") { inStr = !inStr; curTok += ch; continue; }
        if (ch === ',' && !inStr) { valTokens.push(curTok.trim()); curTok = ''; continue; }
        curTok += ch;
      }
      if (curTok.trim() !== '') valTokens.push(curTok.trim());
      const row = {};
      let pIdx = 0;
      cols.forEach((col, i) => {
        const tok = valTokens[i] !== undefined ? valTokens[i] : '?';
        if (tok === '?') row[col] = params[pIdx++];
        else if (/^NULL$/i.test(tok)) row[col] = null;
        else if (/^'([\s\S]*)'$/.test(tok)) row[col] = tok.slice(1, -1).replace(/''/g, "'");
        else if (/^-?\d+(?:\.\d+)?$/.test(tok)) row[col] = Number(tok);
        else row[col] = params[pIdx++];
      });
      try {
        checkUnique(tableName, row);
      } catch (uErr) {
        if (orIgnore && /UNIQUE|PRIMARY/i.test(String(uErr && uErr.message))) {
          return { results: [], meta: { changes: 0 } };
        }
        throw uErr;
      }
      rows.push(row);
      return { results: [], meta: { changes: 1 } };
    }
    m = q.match(/^UPDATE\s+settings\s+SET\s+value\s*=\s*\?,\s*updated_at\s*=\s*\?\s+WHERE\s+"?key"?\s*=\s*\?\s+AND\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+([a-zA-Z0-9_]+)\s+WHERE\s+id\s*=\s*\?\s+AND\s+status\s*=\s*\?\s*\)$/i);
    if (m) {
      const refRows = tables[m[1]];
      if (!refRows) throw new Error('no such table: ' + m[1]);
      const [val, updAt, keyVal, refId, refStatus] = params;
      const okExists = refRows.some((r) => r.id === refId && r.status === refStatus);
      let changes = 0;
      if (okExists) {
        for (const row of tables.settings) {
          if (row.key === keyVal) {
            row.value = val;
            row.updated_at = updAt;
            changes++;
          }
        }
      }
      return { results: [], meta: { changes } };
    }
    m = q.match(/^UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+(.+?)\s+WHERE\s+(.+)$/i);
    if (m) {
      const rows = tables[m[1]];
      if (!rows) throw new Error('no such table: ' + m[1]);
      const setParts = [];
      let curSet = '';
      let parenDepth = 0;
      let inSetStr = false;
      for (let i = 0; i < m[2].length; i++) {
        const ch = m[2][i];
        if (ch === "'" && m[2][i + 1] === "'" && inSetStr) { curSet += "''"; i++; continue; }
        if (ch === "'") { inSetStr = !inSetStr; curSet += ch; continue; }
        if (!inSetStr) {
          if (ch === '(') parenDepth++;
          else if (ch === ')' && parenDepth > 0) parenDepth--;
          else if (ch === ',' && parenDepth === 0) {
            if (curSet.trim()) setParts.push(curSet.trim());
            curSet = '';
            continue;
          }
        }
        curSet += ch;
      }
      if (curSet.trim()) setParts.push(curSet.trim());
      const updaters = [];
      let pIdx = 0;
      for (const sp of setParts) {
        let sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*CASE\s+WHEN\s+TRIM\(COALESCE\(([a-zA-Z0-9_]+),\s*''\)\)\s*!=\s*''\s+THEN\s+\2\s+ELSE\s+\?\s+END$/i);
        if (sm) {
          const col = cleanIdent(sm[1]);
          const val = params[pIdx++];
          updaters.push((row, patch) => {
            patch[col] = String(row[col] || '').trim() !== '' ? row[col] : val;
          });
          continue;
        }
        sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*\?$/);
        if (sm) {
          const col = cleanIdent(sm[1]);
          const val = params[pIdx++];
          updaters.push((_row, patch) => { patch[col] = val; });
          continue;
        }
        sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*'([^']*)'$/);
        if (sm) {
          const col = cleanIdent(sm[1]);
          const val = sm[2];
          updaters.push((_row, patch) => { patch[col] = val; });
          continue;
        }
        sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*("?[a-zA-Z0-9_]+"?)\s*([+-])\s*\?$/);
        if (sm) {
          const col = cleanIdent(sm[1]);
          const srcCol = cleanIdent(sm[2]);
          const op = sm[3];
          const deltaVal = Number(params[pIdx++]);
          updaters.push((row, patch) => {
            const curVal = Number(row[srcCol] || 0);
            patch[col] = op === '+' ? (curVal + deltaVal) : (curVal - deltaVal);
          });
          continue;
        }
        sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*("?[a-zA-Z0-9_]+"?)\s*([+-])\s*(\d+(?:\.\d+)?)$/);
        if (sm) {
          const col = cleanIdent(sm[1]);
          const srcCol = cleanIdent(sm[2]);
          const op = sm[3];
          const deltaVal = Number(sm[4]);
          updaters.push((row, patch) => {
            const curVal = Number(row[srcCol] || 0);
            patch[col] = op === '+' ? (curVal + deltaVal) : (curVal - deltaVal);
          });
          continue;
        }
        sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*(-?\d+(?:\.\d+)?)$/);
        if (sm) {
          const col = cleanIdent(sm[1]);
          const val = Number(sm[2]);
          updaters.push((_row, patch) => { patch[col] = val; });
          continue;
        }
        sm = sp.match(/^("?[a-zA-Z0-9_]+"?)\s*=\s*NULL$/i);
        if (sm) {
          const col = cleanIdent(sm[1]);
          updaters.push((_row, patch) => { patch[col] = null; });
          continue;
        }
        throw new Error('Unsupported SET clause in mock D1: ' + sp);
      }
      const { fn } = buildFilter(m[3], params, pIdx);
      let changes = 0;
      for (const row of rows) {
        if (fn(row)) {
          const patch = {};
          for (const u of updaters) u(row, patch);
          checkUnique(m[1], { ...row, ...patch }, row.id !== undefined ? row.id : '__self_update__');
          Object.assign(row, patch);
          changes++;
        }
      }
      return { results: [], meta: { changes } };
    }
    m = q.match(/^DELETE\s+FROM\s+([a-zA-Z0-9_]+)\s+WHERE\s+(.+)$/i);
    if (m) {
      const rows = tables[m[1]];
      if (!rows) throw new Error('no such table: ' + m[1]);
      const { fn } = buildFilter(m[2], params, 0);
      const before = rows.length;
      tables[m[1]] = rows.filter((r) => !fn(r));
      return { results: [], meta: { changes: before - tables[m[1]].length } };
    }
    throw new Error('Unsupported SQL in mock D1: ' + q);
  }

  return {
    _tables: tables,
    prepare(sql) {
      const makeBound = (boundParams) => ({
        async all() {
          const res = execSql(sql, boundParams);
          return { results: res.results, success: true, meta: res.meta };
        },
        async first() {
          const res = execSql(sql, boundParams);
          return res.results[0] || null;
        },
        async run() {
          const res = execSql(sql, boundParams);
          return { success: true, meta: res.meta };
        },
      });
      return {
        bind(...args) { return makeBound(args); },
        all() { return makeBound([]).all(); },
        first() { return makeBound([]).first(); },
        run() { return makeBound([]).run(); },
      };
    },
    async batch(stmts) {
      const snapshot = {};
      for (const [k, arr] of Object.entries(tables)) {
        snapshot[k] = arr.map((r) => ({ ...r }));
      }
      try {
        const out = [];
        for (const s of (Array.isArray(stmts) ? stmts : [])) {
          out.push(await s.run());
        }
        return out;
      } catch (err) {
        for (const k of Object.keys(tables)) {
          tables[k].splice(0, tables[k].length, ...(snapshot[k] || []));
        }
        throw err;
      }
    },
  };
}

function makeMockR2Bucket(initialObjects = {}) {
  const bucketMap = new Map();
  const extraSizeMap = new Map();
  const stats = { abortedCount: 0, putCount: 0, multipartCreated: 0 };

  const toUint8 = (v) => {
    if (v instanceof Uint8Array) return new Uint8Array(v);
    if (v instanceof ArrayBuffer) return new Uint8Array(v);
    if (typeof v === 'string') return new TextEncoder().encode(v);
    return new TextEncoder().encode(String(v ?? ''));
  };

  for (const [k, v] of Object.entries(initialObjects || {})) {
    if (v && typeof v === 'object' && typeof v.size === 'number' && !v.bytes) {
      bucketMap.set(k, new Uint8Array(0));
      extraSizeMap.set(k, v.size);
    } else {
      bucketMap.set(k, toUint8(v));
    }
  }

  const wrapObj = (k, bytes) => ({
    key: k,
    size: extraSizeMap.has(k) ? extraSizeMap.get(k) : bytes.byteLength,
    get body() {
      return new ReadableStream({
        start(c) {
          if (bytes.byteLength) c.enqueue(new Uint8Array(bytes));
          c.close();
        },
      });
    },
    async text() { return new TextDecoder().decode(bytes); },
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
    async json() { return JSON.parse(new TextDecoder().decode(bytes)); },
  });

  return {
    _map: bucketMap,
    _extraSizeMap: extraSizeMap,
    _stats: stats,
    async put(k, v) {
      stats.putCount++;
      extraSizeMap.delete(k);
      bucketMap.set(k, toUint8(v));
    },
    async get(k) {
      if (!bucketMap.has(k)) return null;
      return wrapObj(k, bucketMap.get(k));
    },
    async head(k) {
      if (!bucketMap.has(k)) return null;
      const bytes = bucketMap.get(k);
      return { key: k, size: extraSizeMap.has(k) ? extraSizeMap.get(k) : bytes.byteLength };
    },
    async delete(k) {
      extraSizeMap.delete(k);
      bucketMap.delete(k);
    },
    async list({ prefix = '' } = {}) {
      const objects = [];
      for (const [k, bytes] of bucketMap.entries()) {
        if (!prefix || k.startsWith(prefix)) {
          objects.push({ key: k, size: extraSizeMap.has(k) ? extraSizeMap.get(k) : bytes.byteLength });
        }
      }
      return { objects, truncated: false };
    },
    async createMultipartUpload(k) {
      stats.multipartCreated++;
      const partMap = new Map();
      let closed = false;
      return {
        uploadId: 'mpu_' + stats.multipartCreated,
        async uploadPart(partNumber, data) {
          if (closed) throw new Error('Multipart sudah ditutup');
          const u8 = toUint8(data);
          partMap.set(partNumber, u8);
          return { partNumber, etag: 'etag_' + partNumber };
        },
        async complete(parts) {
          if (closed) throw new Error('Multipart sudah ditutup');
          closed = true;
          const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
          const bufs = ordered.map((p) => partMap.get(p.partNumber) || new Uint8Array(0));
          const total = bufs.reduce((s, b) => s + b.byteLength, 0);
          const merged = new Uint8Array(total);
          let off = 0;
          for (const b of bufs) {
            merged.set(b, off);
            off += b.byteLength;
          }
          extraSizeMap.delete(k);
          bucketMap.set(k, merged);
        },
        async abort() {
          if (!closed) {
            closed = true;
            stats.abortedCount++;
            partMap.clear();
          }
        },
      };
    },
  };
}

function makeMockWorkerEnv(overrides = {}) {
  return {
    DB: overrides.DB || makeMockD1(overrides.tables || {}),
    ADMIN_PASSWORD: overrides.ADMIN_PASSWORD !== undefined ? overrides.ADMIN_PASSWORD : 'test-admin-password',
    RESEND_API_KEY: overrides.RESEND_API_KEY !== undefined ? overrides.RESEND_API_KEY : 're_test_mock_key',
    PAYMENT_WEBHOOK_SECRET: overrides.PAYMENT_WEBHOOK_SECRET || '',
    CF_API_TOKEN: overrides.CF_API_TOKEN !== undefined ? overrides.CF_API_TOKEN : '',
    CF_ACCOUNT_ID: overrides.CF_ACCOUNT_ID !== undefined ? overrides.CF_ACCOUNT_ID : '',
    BACKUP_ALERT_EMAIL: overrides.BACKUP_ALERT_EMAIL !== undefined ? overrides.BACKUP_ALERT_EMAIL : '',
    OPENROUTER_API_KEY: overrides.OPENROUTER_API_KEY !== undefined ? overrides.OPENROUTER_API_KEY : '',
    GROW_AI_BASE_URL: overrides.GROW_AI_BASE_URL !== undefined ? overrides.GROW_AI_BASE_URL : '',
    GROW_AI_API_KEY: overrides.GROW_AI_API_KEY !== undefined ? overrides.GROW_AI_API_KEY : '',
    MODEL_MAX: overrides.MODEL_MAX !== undefined ? overrides.MODEL_MAX : '',
    MODEL_FLASH: overrides.MODEL_FLASH !== undefined ? overrides.MODEL_FLASH : '',
    ADMIN_KV: overrides.ADMIN_KV || makeMockKv(),
    BACKUP_BUCKET: overrides.BACKUP_BUCKET || makeMockR2Bucket(),
    ASSETS: overrides.ASSETS || {
      async fetch() { return new Response('Static OK', { status: 200 }); },
    },
  };
}

async function callWorker(worker, env, pathUrl, method = 'GET', body = null, headers = {}) {
  const reqHeaders = {
    'cf-connecting-ip': '127.0.0.1',
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  };
  const req = new Request('https://warungku.test' + pathUrl, {
    method,
    headers: reqHeaders,
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const raw = await res.text();
  let jsonBody = {};
  try { jsonBody = JSON.parse(raw); } catch (_) {}
  return { status: res.status, headers: res.headers, raw, body: jsonBody };
}

function makeLocalStorage() {
  const store = {};
  return {
    get length() { return Object.keys(store).length; },
    key(i) { const ks = Object.keys(store); return (i >= 0 && i < ks.length) ? ks[i] : null; },
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { Object.keys(store).forEach((k) => delete store[k]); },
  };
}

function makeBrowserEnv(overrides = {}) {
  const ls = overrides.localStorage || makeLocalStorage();
  const ss = makeLocalStorage();
  const noopEl = () => ({
    innerText: '',
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    style: {},
    className: '',
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getAttribute() { return ''; },
  });
  const ctx = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Date: overrides.Date || Date,
    Intl,
    RegExp,
    Error,
    Promise,
    URLSearchParams,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    encodeURIComponent,
    decodeURIComponent,
    isFinite,
    isNaN,
    parseFloat,
    parseInt,
    navigator: overrides.navigator || { onLine: true },
    localStorage: ls,
    sessionStorage: ss,
    location: { search: '', origin: 'http://localhost:3000', pathname: '/', href: '' },
    document: {
      documentElement: {},
      body: { innerHTML: '' },
      visibilityState: 'visible',
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getElementById() { return noopEl(); },
    },
    addEventListener() {},
    dispatchEvent() {},
    Event: function Event(name) { this.type = name; },
    fetch: overrides.fetch || (async () => ({ ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) })),
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  return ctx;
}

function loadScript(ctx, filename) {
  if (filename === 'bahasa-core.js') {
    for (const f of ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js']) {
      const c = fs.readFileSync(path.join(ROOT, f), 'utf8');
      vm.runInNewContext(c, ctx, { filename: f });
    }
    return;
  }
  const code = fs.readFileSync(path.join(ROOT, filename), 'utf8');
  vm.runInNewContext(code, ctx, { filename });
}

function setupApiCtx(overrides = {}) {
  const createdRows = [];
  const updatedRows = [];
  const deletedRows = [];
  const tablesData = overrides.tablesData || {};
  const colMap = {
    dapur: 'dapurs',
    menu: 'menus',
    meja: 'mejas',
    staf: 'stafs',
    order: 'orders',
    log: 'logs',
  };

  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body ? JSON.parse(opts.body) : {};
    const mk = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

    const m = u.match(/^\/api\/(dapur|menu|meja|staf|order|log)\/(list|get|create|update|delete)$/);
    if (m) {
      const col = colMap[m[1]];
      const act = m[2];
      if (!tablesData[col]) tablesData[col] = [];
      if (act === 'list') {
        let rows = tablesData[col].map((x) => ({ ...x }));
        if (m[1] === 'staf') rows = rows.map((s) => { const c = { ...s }; delete c.pin; c.has_pin = Boolean(s.pin); return c; });
        return mk(200, { ok: true, rows });
      }
      if (act === 'get') {
        const found = tablesData[col].find((r) => r.$id === body.id);
        if (!found) return mk(404, { ok: false, error: 'Order not found' });
        return mk(200, { ok: true, row: { ...found } });
      }
      if (act === 'create') {
        const rid = body.rowId || ('uid_' + Math.random().toString(36).slice(2, 10));
        if (tablesData[col].some((r) => r.$id === rid)) {
          return mk(200, { ok: true, duplicateIgnored: true, row: { $id: rid, ...body.data } });
        }
        const row = { $id: rid, $createdAt: new Date().toISOString(), ...body.data };
        createdRows.push({ col, rowId: rid, data: row });
        tablesData[col].push(row);
        return mk(200, { ok: true, row });
      }
      if (act === 'update') {
        const cur = tablesData[col].find((r) => r.$id === body.id);
        if (!cur) return mk(404, { ok: false, error: 'Not found' });
        if (col === 'orders' && cur.status === 'selesai' && body.data && body.data.status && body.data.status !== 'selesai') {
          return mk(409, { ok: false, error: 'Order selesai terkunci, tidak bisa diubah statusnya.' });
        }
        updatedRows.push({ col, rowId: body.id, data: { ...body.data } });
        Object.assign(cur, body.data);
        return mk(200, { ok: true, row: { ...cur } });
      }
      if (act === 'delete') {
        deletedRows.push({ col, rowId: body.id });
        tablesData[col] = tablesData[col].filter((r) => r.$id !== body.id);
        return mk(200, { ok: true });
      }
    }

    if (u === '/api/order/split') {
      if (!tablesData.orders) tablesData.orders = [];
      const cur = tablesData.orders.find((r) => r.$id === body.id);
      if (!cur) return mk(404, { ok: false, error: 'Order tidak ditemukan.' });
      const qtyBayar = Math.floor(Number(body.qtyBayar) || 0);
      const origQty = Math.floor(Number(cur.qty) || 0);
      if (qtyBayar <= 0 || qtyBayar >= origQty) return mk(400, { ok: false, error: 'qtyBayar tidak valid.' });
      const sisaQty = origQty - qtyBayar;
      updatedRows.push({ col: 'orders', rowId: body.id, data: { qty: sisaQty, total: body.sisaTotal } });
      cur.qty = sisaQty;
      if (body.sisaTotal !== undefined) cur.total = body.sisaTotal;
      const splitId = body.rowId || ('split_' + Math.random().toString(36).slice(2, 10));
      const splitRow = {
        $id: splitId,
        $createdAt: new Date().toISOString(),
        kedai: cur.kedai || body.kode_warung || '',
        meja: cur.meja,
        menu: cur.menu,
        menu_id: cur.menu_id || '',
        qty: qtyBayar,
        status: 'selesai',
        harga: cur.harga,
        total: body.total || String((Number(cur.harga) || 0) * qtyBayar),
        harga_asli: body.harga_asli ?? cur.harga_asli ?? 0,
        diskon: body.diskon ?? cur.diskon ?? 0,
        pelayan: cur.pelayan || '',
        kasir: body.kasir || '',
        bayar: body.bayar || '',
        items: body.items || cur.items || '',
      };
      createdRows.push({ col: 'orders', rowId: splitId, data: splitRow });
      tablesData.orders.push(splitRow);
      return mk(200, { ok: true, originalRow: { ...cur }, row: splitRow });
    }

    if (u === '/api/setting/get') {
      const key = `${body.keyPrefix}_${body.kode_warung}`;
      const hit = (tablesData.settings || []).find((s) => s.key === key);
      let parsed = null;
      if (hit && hit.value) { try { parsed = JSON.parse(hit.value); } catch (_) {} }
      return mk(200, { ok: true, data: parsed });
    }
    if (u === '/api/setting/set') {
      if (!tablesData.settings) tablesData.settings = [];
      const key = `${body.keyPrefix}_${body.kode_warung}`;
      const hit = tablesData.settings.find((s) => s.key === key);
      if (hit) hit.value = JSON.stringify(body.data);
      else tablesData.settings.push({ $id: 'set_' + key, key, value: JSON.stringify(body.data) });
      return mk(200, { ok: true });
    }
    if (u === '/api/license/check') {
      const kode = String(body.kode_warung || '').toUpperCase();
      const hit = (tablesData.licenses || []).find((l) => l.kode_warung === kode) || { kode_warung: kode, aktif: true, sampai_tanggal: '2027-12-31', has_pin_bos: true };
      const c = { ...hit }; delete c.pin_bos; c.has_pin_bos = true;
      return mk(200, { ok: true, lisensi: c });
    }
    return mk(404, { ok: false, error: 'Mock miss: ' + u });
  };

  const ctx = makeBrowserEnv({ ...overrides, fetch: overrides.fetch || mockFetch });
  ctx.alert = overrides.alert || (() => {});
  ctx.confirm = overrides.confirm || (() => true);
  return { ctx, createdRows, updatedRows, deletedRows, tablesData };
}

function seedShopTokens(ctx, kode) {
  for (const r of ['bos', 'kasir', 'pelayan', 'dapur']) {
    ctx.localStorage.setItem('km_token_' + r + '_' + kode, 'mock-shop-token-' + r);
  }
}

function loadBootedModule(ctx, filename) {
  if ((filename === 'bos.js' || filename.startsWith('bos-') || filename === 'bayar-lisensi.js') && !ctx.KMRiwayatLipat) {
    const lipatCode = fs.readFileSync(path.join(ROOT, 'riwayat-lipat.js'), 'utf8');
    vm.runInNewContext(lipatCode, ctx, { filename: 'riwayat-lipat.js' });
  }
  const code = fs.readFileSync(path.join(ROOT, filename), 'utf8')
    .replace("if(!KODE){ location.href = 'masuk.html'; }", 'if(false){}');
  vm.runInNewContext(code, ctx, { filename });
}

async function testPajakDanService() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  ctx.setKodeWarung('KM-TAX-1');
  ctx.pilihMataUangCepat('RM', '2');

  const ex = ctx.hitungPajakDanService(100, {
    mode: 'ms',
    pajakPersen: 6,
    servicePersen: 10,
    termasukPajak: false,
    serviceHanyaDineIn: true,
    labelCustom: '',
  }, 'dine');
  assert.strictEqual(ex.pajakLabel, 'SST');
  assert.strictEqual(ex.serviceNilai, 10);
  assert.strictEqual(ex.pajakNilai, 6.6);
  assert.strictEqual(ex.totalAkhir, 116.6);

  const tk = ctx.hitungPajakDanService(100, {
    mode: 'ms',
    pajakPersen: 6,
    servicePersen: 10,
    termasukPajak: false,
    serviceHanyaDineIn: true,
    labelCustom: '',
  }, 'takeaway');
  assert.strictEqual(tk.servicePersen, 0);
  assert.strictEqual(tk.serviceNilai, 0);
  assert.strictEqual(tk.pajakNilai, 6);
  assert.strictEqual(tk.totalAkhir, 106);

  const inc = ctx.hitungPajakDanService(106, {
    mode: 'ms',
    pajakPersen: 6,
    servicePersen: 0,
    termasukPajak: true,
    serviceHanyaDineIn: false,
    labelCustom: '',
  }, 'dine');
  assert.strictEqual(inc.totalAkhir, 106);
  assert.strictEqual(inc.pajakNilai, 6);
}

async function testHargaDiskonDanSplitProportion() {
  const { ctx } = setupApiCtx();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  loadBootedModule(ctx, 'kasir.js');

  const hd = ctx.hargaDiskon({ menu: 'Ayam Bakar', harga: 0, harga_asli: 15, diskon: 20, qty: 3 });
  assert.strictEqual(hd.hAsli, 15);
  assert.strictEqual(hd.disc, 20);
  assert.strictEqual(hd.hAkhir, 12);
  assert.strictEqual(hd.total, 36);

  ctx.setPajakConfig({ mode: 'ms', pajakPersen: 6, servicePersen: 10, termasukPajak: false, serviceHanyaDineIn: false }, 'KM-SPLIT-1');
  ctx.setKodeWarung('KM-SPLIT-1');
  const chosen = [
    { orig: { menu: 'Item A', harga: 10, harga_asli: 10, diskon: 0, qty: 1 }, qtyBayar: 1 },
    { orig: { menu: 'Item B', harga: 10, harga_asli: 10, diskon: 0, qty: 1 }, qtyBayar: 1 },
    { orig: { menu: 'Item C', harga: 10, harga_asli: 10, diskon: 0, qty: 1 }, qtyBayar: 1 },
  ];
  const virtualList = chosen.map((c) => ({ ...c.orig, qty: c.qtyBayar }));
  const h = ctx.hitungMeja(virtualList, 0);
  assert.strictEqual(h.totalAkhir, 34.98);

  let sisa = h.totalAkhir;
  const parts = [];
  for (let i = 0; i < chosen.length; i++) {
    const hdItem = ctx.hargaDiskon({ ...chosen[i].orig, qty: chosen[i].qtyBayar });
    let paidTotal = 0;
    if (i === chosen.length - 1) {
      paidTotal = Math.max(0, Math.round(sisa * 100) / 100);
    } else {
      const share = h.subDiskon > 0 ? (hdItem.total / h.subDiskon) : (1 / chosen.length);
      paidTotal = Math.max(0, Math.round(h.totalAkhir * share * 100) / 100);
      sisa = Math.max(0, sisa - paidTotal);
    }
    parts.push(paidTotal);
  }
  const sumParts = Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.strictEqual(sumParts, h.totalAkhir);
}

async function testUangFormatting() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  ctx.setKodeWarung('KM-CUR-1');

  ctx.pilihMataUangCepat('Rp', '0');
  assert.strictEqual(ctx.UANG(15000), 'Rp15.000');

  ctx.pilihMataUangCepat('RM', '2');
  assert.strictEqual(ctx.UANG(15.5), 'RM 15.50');
}

async function testApproveAddonDelta() {
  const { default: worker } = await getWorkerMod();
  const sampleProof = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
  const mkAddonMeta = (reqId, jenis, harga, nomor) => ({
    id: 'm_' + reqId,
    key: 'pay_meta_addon_' + reqId,
    value: JSON.stringify({
      reqId, type: 'addon', nomor_pesanan: nomor, kode_warung: 'KM-ADD-1',
      jenis_addon: jenis, harga_paket: harga, jumlah_dibayar: harga,
      bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
    }),
  });
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        {
          id: 'lic_test',
          kode_warung: 'KM-ADD-1',
          tier: 'RM 59',
          max_meja: 25,
          katalog: 0,
          aktif: 1,
          sampai_tanggal: '2026-12-31',
        },
      ],
      addon_requests: [
        { id: 'from_tambahan', kode_warung: 'KM-ADD-1', jenis_addon: 'meja', jumlah_lama: 0, jumlah_baru: 15, status: 'Menunggu Verifikasi' },
        { id: 'from_bos', kode_warung: 'KM-ADD-1', jenis_addon: 'meja', jumlah_lama: 15, jumlah_baru: 30, status: 'Menunggu Verifikasi' },
        { id: 'kat', kode_warung: 'KM-ADD-1', jenis_addon: 'katalog', jumlah_lama: 0, jumlah_baru: 1, status: 'Menunggu Verifikasi' },
        { id: 'bad_delta', kode_warung: 'KM-ADD-1', jenis_addon: 'meja', jumlah_lama: 30, jumlah_baru: 10, status: 'Menunggu Verifikasi' },
      ],
      settings: [
        mkAddonMeta('from_tambahan', 'meja', 10, 'KM-20261217-001'),
        mkAddonMeta('from_bos', 'meja', 10, 'KM-20261217-002'),
        mkAddonMeta('kat', 'katalog', 25, 'KM-20261217-003'),
        mkAddonMeta('bad_delta', 'meja', 10, 'KM-20261217-004'),
      ],
    },
  });

  const login = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'test-admin-password' });
  assert.strictEqual(login.status, 200);
  const tok = login.body.token;
  const authHdr = { Authorization: 'Bearer ' + tok };

  const r1 = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: 'from_tambahan' }, authHdr);
  assert.strictEqual(r1.status, 200);
  assert.strictEqual(r1.body.delta, 15);
  assert.strictEqual(env.DB._tables.licenses[0].max_meja, 40);

  const r2 = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: 'from_bos' }, authHdr);
  assert.strictEqual(r2.status, 200);
  assert.strictEqual(r2.body.delta, 15);
  assert.strictEqual(env.DB._tables.licenses[0].max_meja, 55);

  const r3 = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: 'kat' }, authHdr);
  assert.strictEqual(r3.status, 200);
  assert.strictEqual(env.DB._tables.licenses[0].katalog, 1);

  const r4 = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: 'bad_delta' }, authHdr);
  // Paket BAYAR-AMAN: jumlah_lama/jumlah_baru dari klien diabaikan; delta diturunkan mutlak dari ukuran paket resmi (meja = 15)
  assert.strictEqual(r4.status, 200);
  assert.strictEqual(r4.body.delta, 15);
  assert.strictEqual(env.DB._tables.licenses[0].max_meja, 70);
}

async function testOfflineIdempotency() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-IDEMP-1');

  ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 1', menu: 'Kopi', qty: 1 });
  const rawQ = JSON.parse(ctx.localStorage.getItem('km_offline_q'));
  assert.strictEqual(rawQ.length, 1);
  const firstRowId = rawQ[0].rowId;
  assert.ok(firstRowId && /^[a-zA-Z0-9._-]{6,36}$/.test(firstRowId));
  assert.strictEqual(rawQ[0].order._rowId, firstRowId);

  const seenIds = [];
  const sent1 = await ctx.syncOffline(async (payload) => {
    seenIds.push(payload._rowId);
    throw new Error('network timeout');
  });
  assert.strictEqual(sent1, 0);
  assert.strictEqual(ctx.jumlahOffline(), 1);

  const sent2 = await ctx.syncOffline(async (payload) => {
    seenIds.push(payload._rowId);
    const err = new Error('Document with the requested ID already exists');
    err.code = 409;
    throw err;
  });
  assert.strictEqual(sent2, 1);
  assert.strictEqual(ctx.jumlahOffline(), 0);
  assert.deepStrictEqual(seenIds, [firstRowId, firstRowId]);
}

async function testTimezoneBoundary() {
  const { formatYmdInTz, normalizeTimezone } = await getWorkerMod();
  const instant = new Date('2026-12-14T16:30:00Z');
  assert.strictEqual(formatYmdInTz(instant, 'Asia/Jakarta'), '2026-12-14');
  assert.strictEqual(formatYmdInTz(instant, 'Asia/Kuala_Lumpur'), '2026-12-15');
  assert.strictEqual(normalizeTimezone('Asia/Singapura'), 'Asia/Singapore');
  assert.strictEqual(formatYmdInTz(instant, 'Asia/Singapura'), '2026-12-15');
}

async function testNotaIndukDanSplitMetaG() {
  const { ctx, createdRows, tablesData } = setupApiCtx({
    tablesData: {
      dapurs: [{ $id: 'd1', nama: 'Dapur Utama' }],
      menus: [
        { $id: 'm1', nama: 'Nasi Goreng', harga: 15, modal: 7, dapur: 'Dapur Utama', stok: 50, diskon: 0 },
        { $id: 'm2', nama: 'Es Teh', harga: 5, modal: 1, dapur: 'Dapur Utama', stok: 50, diskon: 0 },
        { $id: 'm3', nama: 'Kerupuk', harga: 2, modal: 1, dapur: 'Dapur Utama', stok: 50, diskon: 0 },
      ],
      mejas: [{ $id: 'mj1', nama: 'Meja 1' }],
      stafs: [{ $id: 's1', nama: 'Budi', peran: 'Pelayan', pin: '1111' }, { $id: 's2', nama: 'Ani', peran: 'Kasir', pin: '2222' }],
      orders: [],
    },
  });
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-NOTA-1');
  seedShopTokens(ctx, 'KM-NOTA-1');

  const metaJson = ctx.buildOrderMeta({ c: 'pedas', v: 'Jumbo', tip: 'dine', src: 'pos', g: 'N-ABC-123' });
  const parsed = ctx.parseOrderMeta(metaJson);
  assert.strictEqual(parsed.g, 'N-ABC-123');
  assert.strictEqual(parsed.c, 'pedas');
  assert.strictEqual(parsed.v, 'Jumbo');
  const legacyParsed = ctx.parseOrderMeta('catatan lama tanpa json');
  assert.strictEqual(legacyParsed.g || '', '');
  assert.strictEqual(legacyParsed.c, 'catatan lama tanpa json');

  loadBootedModule(ctx, 'pelayan.js');
  await ctx.loadAll();
  vm.runInContext(`
    stafPelayanDipilih = 'Budi';
    mejaPilih = 'Meja 1';
    keranjang = [
      { nama: 'Nasi Goreng', harga: 15, hAsli: 15, diskon: 0, qty: 2, catatan: 'pedas', varian: '', _rowId: 'r_ng' },
      { nama: 'Es Teh', harga: 5, hAsli: 5, diskon: 0, qty: 1, catatan: '', varian: 'Manis', _rowId: 'r_et' },
      { nama: 'Kerupuk', harga: 2, hAsli: 2, diskon: 0, qty: 3, catatan: '', varian: '', _rowId: 'r_kr' },
    ];
  `, ctx);
  await ctx.kirimOrder();
  const orderCreates = createdRows.filter((r) => r.col === 'orders');
  assert.strictEqual(orderCreates.length, 3);
  const groupIds = orderCreates.map((r) => ctx.parseOrderMeta(r.data.items).g);
  assert.ok(groupIds[0] && groupIds[0].startsWith('N-'));
  assert.strictEqual(groupIds[1], groupIds[0]);
  assert.strictEqual(groupIds[2], groupIds[0]);

  tablesData.orders.push({
    $id: 'legacy_1',
    kedai: 'KM-NOTA-1',
    meja: 'Meja 2',
    menu: 'Es Teh',
    qty: 1,
    status: 'baru',
    harga: '5',
    total: '5',
    pelayan: 'Budi',
    items: '',
    $createdAt: new Date().toISOString(),
  });
  const kasirWrap = setupApiCtx({ tablesData });
  loadScript(kasirWrap.ctx, 'license.js');
  loadScript(kasirWrap.ctx, 'bahasa-core.js');
  loadScript(kasirWrap.ctx, 'offline.js');
  kasirWrap.ctx.setKodeWarung('KM-NOTA-1');
  seedShopTokens(kasirWrap.ctx, 'KM-NOTA-1');
  kasirWrap.ctx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, 'KM-NOTA-1');
  loadBootedModule(kasirWrap.ctx, 'kasir.js');
  await kasirWrap.ctx.loadAll();

  const legacyOrder = vm.runInContext(`db.orders.find(o => o.id === 'legacy_1')`, kasirWrap.ctx);
  assert.strictEqual(legacyOrder.grup, '');
  kasirWrap.ctx.renderKasir();

  kasirWrap.ctx.document.querySelectorAll = (sel) => {
    if (sel === '.split-chk') return [{ checked: true, getAttribute: () => 'r_ng' }];
    return [];
  };
  kasirWrap.ctx.document.querySelector = (sel) => {
    if (sel === '.split-qty[data-id="r_ng"]') return { value: '1' };
    return null;
  };
  kasirWrap.ctx.document.getElementById = (id) => {
    const base = {
      innerText: '', innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
      style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
    };
    if (id === 'splitBayarInp') base.value = '20';
    return base;
  };
  vm.runInContext(`_splitMeja = 'Meja 1'; bayarDipilih = 'Tunai'; stafKasirDipilih = 'Ani';`, kasirWrap.ctx);
  await kasirWrap.ctx.prosesSplitBill();

  const splitCreate = kasirWrap.createdRows.find((r) => r.col === 'orders');
  assert.ok(splitCreate, 'Split bill should create a new order row for partial qty');
  assert.strictEqual(splitCreate.data.status, 'selesai');
  assert.strictEqual(splitCreate.data.qty, 1);
  assert.strictEqual(kasirWrap.ctx.parseOrderMeta(splitCreate.data.items).g, groupIds[0]);
}

async function testAuditLogHematDanLockSelesaiDanArsip() {
  const oldDateIso = new Date(Date.now() - 50 * 86400000).toISOString();
  const oldYm = oldDateIso.slice(0, 7);
  const sharedTables = {
    dapurs: [{ $id: 'd1', nama: 'Dapur 1' }],
    menus: [{ $id: 'm1', nama: 'Bakso', harga: 20, modal: 10, dapur: 'Dapur 1', stok: 50, diskon: 0 }],
    mejas: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }],
    stafs: [{ $id: 's1', nama: 'Kasir 1', peran: 'Kasir', pin: '1234' }],
    orders: [
      { $id: 'ord_lunas', kedai: 'KM-AUD-1', meja: 'Meja 1', menu: 'Bakso', qty: 1, status: 'baru', harga: '20', total: '20', pelayan: 'Budi', $createdAt: new Date().toISOString() },
      { $id: 'ord_split', kedai: 'KM-AUD-1', meja: 'Meja 2', menu: 'Bakso', qty: 2, status: 'baru', harga: '20', total: '40', pelayan: 'Budi', $createdAt: new Date().toISOString() },
      { $id: 'ord_bos', kedai: 'KM-AUD-1', meja: 'Meja 3', menu: 'Bakso', qty: 1, status: 'baru', harga: '20', total: '20', pelayan: 'Budi', $createdAt: new Date().toISOString() },
      { $id: 'ord_locked', kedai: 'KM-AUD-1', meja: 'Meja 4', menu: 'Bakso', qty: 1, status: 'selesai', harga: '20', total: '20', pelayan: 'Budi', kasir: 'Kasir 1', bayar: 'Tunai', $createdAt: new Date().toISOString() },
      { $id: 'ord_old_1', kedai: 'KM-AUD-1', meja: 'Meja 5', menu: 'Bakso', qty: 2, status: 'selesai', harga: '20', total: '40', pelayan: 'Budi', kasir: 'Kasir 1', bayar: 'QRIS', $createdAt: oldDateIso },
    ],
  };

  const kasirWrap = setupApiCtx({ tablesData: sharedTables });
  loadScript(kasirWrap.ctx, 'license.js');
  loadScript(kasirWrap.ctx, 'bahasa-core.js');
  loadScript(kasirWrap.ctx, 'offline.js');
  kasirWrap.ctx.setKodeWarung('KM-AUD-1');
  seedShopTokens(kasirWrap.ctx, 'KM-AUD-1');
  kasirWrap.ctx.setHematWritesConfig(true, 'KM-AUD-1');
  kasirWrap.ctx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, 'KM-AUD-1');
  kasirWrap.ctx.simpanSettingServer = async () => true;
  loadBootedModule(kasirWrap.ctx, 'kasir.js');
  await kasirWrap.ctx.loadAll();

  vm.runInContext(`stafKasirDipilih = 'Kasir 1'; bayarDipilih = 'Tunai'; kasirState['Meja 1'] = { diskon: 0, bayar: 50 };`, kasirWrap.ctx);
  await kasirWrap.ctx.selesaiMeja('Meja 1', 0);

  kasirWrap.ctx.document.querySelectorAll = (sel) => (sel === '.split-chk' ? [{ checked: true, getAttribute: () => 'ord_split' }] : []);
  kasirWrap.ctx.document.querySelector = (sel) => (sel === '.split-qty[data-id="ord_split"]' ? { value: '1' } : null);
  kasirWrap.ctx.document.getElementById = () => ({
    innerText: '', innerHTML: '', textContent: '', value: '50', checked: false, disabled: false,
    style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
  });
  vm.runInContext(`_splitMeja = 'Meja 2';`, kasirWrap.ctx);
  await kasirWrap.ctx.prosesSplitBill();
  await kasirWrap.ctx.simpanShiftKasir();

  const kasirLogs = kasirWrap.createdRows.filter((r) => r.col === 'logs').map((r) => r.data.aksi);
  assert.ok(kasirLogs.includes('LUNAS_MEJA'), 'LUNAS_MEJA log must be written even when Mode Hemat ON');
  assert.ok(kasirLogs.includes('SPLIT_BILL'), 'SPLIT_BILL log must be written even when Mode Hemat ON');
  assert.ok(kasirLogs.includes('TUTUP_SHIFT'), 'TUTUP_SHIFT log must be written even when Mode Hemat ON');

  await assert.rejects(() => kasirWrap.ctx.updDoc('orders', 'ord_locked', { status: 'baru' }), /terkunci|dikunci/i);
  await assert.rejects(() => kasirWrap.ctx.updDocAman('orders', 'ord_locked', { status: 'batal' }), /terkunci|dikunci/i);
  assert.strictEqual(kasirWrap.updatedRows.some((u) => u.rowId === 'ord_locked'), false);

  for (const mod of ['pelayan.js', 'dapur.js']) {
    const w = setupApiCtx({ tablesData: { ...sharedTables } });
    loadScript(w.ctx, 'license.js');
    loadScript(w.ctx, 'bahasa-core.js');
    loadScript(w.ctx, 'offline.js');
    w.ctx.setKodeWarung('KM-AUD-1');
    seedShopTokens(w.ctx, 'KM-AUD-1');
    loadBootedModule(w.ctx, mod);
    await w.ctx.loadAll();
    await assert.rejects(() => w.ctx.updDoc('orders', 'ord_locked', { status: 'baru' }), /terkunci|dikunci/i);
    await assert.rejects(() => w.ctx.updDocAman('orders', 'ord_locked', { status: 'masak' }), /terkunci|dikunci/i);
    assert.strictEqual(w.updatedRows.length, 0);
  }

  const bosWrap = setupApiCtx({ tablesData: sharedTables });
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung('KM-AUD-1');
  seedShopTokens(bosWrap.ctx, 'KM-AUD-1');
  bosWrap.ctx.setHematWritesConfig(true, 'KM-AUD-1');
  let serverRekap = { '2025-01': { omset: 100, modal: 40, order: 4, porsi: 5, tunai: 100, qris: 0, transfer: 0 } };
  bosWrap.ctx.bacaSettingServer = async (key) => (key === 'rekap_bulanan' ? JSON.parse(JSON.stringify(serverRekap)) : null);
  bosWrap.ctx.simpanSettingServer = async (key, val) => {
    if (key === 'rekap_bulanan') serverRekap = JSON.parse(JSON.stringify(val));
    return true;
  };
  loadBootedModule(bosWrap.ctx, 'bos.js');
  await bosWrap.ctx.syncRekapBulanan();
  await bosWrap.ctx.loadAll();

  await bosWrap.ctx.selesaiBos('ord_bos');
  assert.ok(bosWrap.createdRows.some((r) => r.col === 'logs' && r.data.aksi === 'SELESAI_BOS'));

  await assert.rejects(() => bosWrap.ctx.updDoc('orders', 'ord_locked', { status: 'baru' }), /terkunci/i);
  const updLockedCount = bosWrap.updatedRows.filter((u) => u.rowId === 'ord_locked').length;
  assert.strictEqual(updLockedCount, 0);
  await bosWrap.ctx.batalBos('ord_locked');
  assert.strictEqual(bosWrap.updatedRows.filter((u) => u.rowId === 'ord_locked').length, 0);

  const totalBefore = Math.round(
    (vm.runInContext(`db.orders.filter(o => o.status === 'selesai').reduce((a, o) => a + (Number(o.total) || 0), 0)`, bosWrap.ctx)
      + serverRekap['2025-01'].omset) * 100
  ) / 100;
  vm.runInContext("LISENSI = { kode_warung: 'KM-AUD-1', tier: 'RM 99', aktif: true, status: 'aktif', sampai_tanggal: '2099-12-31', laporan_aktif: true };", bosWrap.ctx);
  await bosWrap.ctx.arsipRekap45Hari();
  const bosTz = (typeof bosWrap.ctx.getTzWarung === 'function' ? bosWrap.ctx.getTzWarung() : '') || 'Asia/Jakarta';
  const oldYmTz = new Intl.DateTimeFormat('en-CA', { timeZone: bosTz }).format(new Date(oldDateIso)).slice(0, 7);
  assert.ok(bosWrap.deletedRows.some((d) => d.rowId === 'ord_old_1'), 'Old >45d order must be deleted after saving rekap');
  assert.ok(serverRekap[oldYmTz] && serverRekap[oldYmTz].omset >= 40, 'Archived month omset must be stored in rekap_bulanan');
  assert.strictEqual(serverRekap['2025-01'].omset, 100, 'Existing archived months must be preserved');
  const totalAfter = Math.round(
    (vm.runInContext(`db.orders.filter(o => o.status === 'selesai').reduce((a, o) => a + (Number(o.total) || 0), 0)`, bosWrap.ctx)
      + Object.values(serverRekap).reduce((a, r) => a + (Number(r.omset) || 0), 0)) * 100
  ) / 100;
  assert.strictEqual(totalAfter, totalBefore, 'Total omset before and after archiving must match exactly');
  assert.ok(bosWrap.createdRows.some((r) => r.col === 'logs' && r.data.aksi === 'ARSIP_REKAP_45'));
}

async function testCsvExportKonsistensi() {
  const tablesData = {
    dapurs: [{ $id: 'd1', nama: 'Dapur' }],
    menus: [
      { $id: 'm1', nama: 'Nasi Lemak', harga: 12, modal: 5, dapur: 'Dapur', stok: 50, diskon: 0 },
      { $id: 'm2', nama: 'Kopi O', harga: 4, modal: 1, dapur: 'Dapur', stok: 50, diskon: 10 },
    ],
    mejas: [{ $id: 'mj1', nama: 'Meja 1' }],
    stafs: [{ $id: 's1', nama: 'Ani', peran: 'Kasir', pin: '1234' }],
    orders: [
      {
        $id: 'o1', kedai: 'KM-CSV-1', meja: 'Meja 1', menu: 'Nasi Lemak', qty: 2, status: 'selesai',
        harga: '12', total: '24', diskon: 0, bayar: 'Tunai', kasir: 'Ani', pelayan: 'Budi',
        items: JSON.stringify({ c: '=SUM(A1)', v: 'Pedas', tip: 'dine', g: 'N-1' }),
        $createdAt: '2026-12-14T16:30:00Z',
      },
      {
        $id: 'o2', kedai: 'KM-CSV-1', meja: 'Meja 2', menu: 'Kopi O', qty: 1, status: 'selesai',
        harga: '3.6', total: '3.6', diskon: 10, bayar: 'QRIS', kasir: 'Ani', pelayan: 'Budi',
        items: '',
        $createdAt: '2026-12-14T08:00:00Z',
      },
      {
        $id: 'o3', kedai: 'KM-CSV-1', meja: 'Meja 3', menu: 'Kopi O', qty: 1, status: 'batal',
        harga: '4', total: '4', diskon: 0, bayar: '', kasir: '', pelayan: 'Budi',
        items: '',
        $createdAt: '2026-12-14T09:00:00Z',
      },
    ],
  };

  const { ctx } = setupApiCtx({ tablesData });
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-CSV-1');
  seedShopTokens(ctx, 'KM-CSV-1');
  ctx.setTimezoneWarung('Asia/Jakarta', 'KM-CSV-1');
  loadBootedModule(ctx, 'bos.js');
  await ctx.loadAll();

  vm.runInContext(`tanggalDipilih = '2026-12-14'; rekapBulananMap = { '2026-12': { omset: 100, modal: 40, order: 5, porsi: 6, tunai: 60, qris: 40, transfer: 0 } };`, ctx);
  ctx.hitungOmset();
  const dashOmset = vm.runInContext(`laporanTerakhir.omset`, ctx);
  assert.strictEqual(dashOmset, 27.6);

  const harian = ctx.buildCsvLaporan({ mode: 'harian', tanggal: '2026-12-14' });
  assert.strictEqual(harian.filename, 'KM-CSV-1_2026-12-14.csv');
  assert.strictEqual(harian.totalOmset, dashOmset);
  assert.strictEqual(harian.rowCount, 2);
  const lines = harian.csv.split('\r\n');
  assert.strictEqual(lines[0], 'tanggal,meja,menu,qty,harga,total,diskon,bayar,kasir,pelayan,status,varian,catatan');
  assert.ok(lines.some((ln) => ln.includes("'=SUM(A1)")));
  const csvSumHarian = Math.round(lines.slice(1).reduce((a, ln) => a + Number(ln.split(',')[5]), 0) * 100) / 100;
  assert.strictEqual(csvSumHarian, dashOmset);

  ctx.setTimezoneWarung('Asia/Kuala_Lumpur', 'KM-CSV-1');
  const myt14 = ctx.buildCsvLaporan({ mode: 'harian', tanggal: '2026-12-14' });
  assert.strictEqual(myt14.rowCount, 1);
  assert.strictEqual(myt14.totalOmset, 3.6);
  const myt15 = ctx.buildCsvLaporan({ mode: 'harian', tanggal: '2026-12-15' });
  assert.strictEqual(myt15.rowCount, 1);
  assert.strictEqual(myt15.totalOmset, 24);

  const bulanan = ctx.buildCsvLaporan({ mode: 'bulanan', bulan: '2026-12' });
  assert.strictEqual(bulanan.filename, 'KM-CSV-1_2026-12.csv');
  assert.strictEqual(bulanan.totalOmset, 127.6);
  const rentang = ctx.buildCsvLaporan({ mode: 'rentang', dari: '2026-12-14', sampai: '2026-12-15' });
  assert.strictEqual(rentang.filename, 'KM-CSV-1_2026-12-14_sd_2026-12-15.csv');
  assert.strictEqual(rentang.totalOmset, 27.6);
}

async function testSyncKonflikBackoffDanMutex() {
  const t1 = '2026-12-14T10:00:00.000Z';
  const t2 = '2026-12-14T10:05:00.000Z';
  const sharedOrders = [
    { $id: 'ord_back', kedai: 'KM-SYNC-1', meja: 'Meja 1', menu: 'Kopi', qty: 1, status: 'siap', harga: '10', total: '10', pelayan: 'Budi', $createdAt: t1, $updatedAt: t2 },
    { $id: 'ord_fwd', kedai: 'KM-SYNC-1', meja: 'Meja 2', menu: 'Teh', qty: 1, status: 'baru', harga: '8', total: '8', pelayan: 'Budi', $createdAt: t1, $updatedAt: t2 },
    { $id: 'ord_edit', kedai: 'KM-SYNC-1', meja: 'Meja 3', menu: 'Roti', qty: 2, status: 'baru', harga: '5', total: '10', pelayan: 'Budi', $createdAt: t1, $updatedAt: t2 },
  ];

  let onlineFlag = false;
  const wrap = setupApiCtx({
    navigator: { get onLine() { return onlineFlag; } },
    tablesData: {
      dapurs: [{ $id: 'd1', nama: 'Dapur' }],
      menus: [{ $id: 'm1', nama: 'Kopi', harga: 10, modal: 4, dapur: 'Dapur', stok: 50, diskon: 0 }],
      mejas: [{ $id: 'mj1', nama: 'Meja 1' }, { $id: 'mj2', nama: 'Meja 2' }, { $id: 'mj3', nama: 'Meja 3' }],
      stafs: [{ $id: 's1', nama: 'Budi', peran: 'Pelayan', pin: '1111' }, { $id: 's2', nama: 'Ani', peran: 'Kasir', pin: '2222' }],
      orders: sharedOrders,
      logs: [],
    },
  });
  loadScript(wrap.ctx, 'license.js');
  loadScript(wrap.ctx, 'bahasa-core.js');
  loadScript(wrap.ctx, 'offline.js');
  wrap.ctx.setKodeWarung('KM-SYNC-1');
  seedShopTokens(wrap.ctx, 'KM-SYNC-1');
  loadBootedModule(wrap.ctx, 'kasir.js');

  vm.runInContext(`
    db.orders = [
      { id: 'ord_back', meja: 'Meja 1', menu: 'Kopi', qty: 1, status: 'baru', created: '${t1}', updatedAt: '${t1}', harga: 10, total: 10 },
      { id: 'ord_fwd', meja: 'Meja 2', menu: 'Teh', qty: 1, status: 'baru', created: '${t1}', updatedAt: '${t1}', harga: 8, total: 8 },
      { id: 'ord_edit', meja: 'Meja 3', menu: 'Roti', qty: 2, status: 'baru', created: '${t1}', updatedAt: '${t1}', harga: 5, total: 10 },
    ];
  `, wrap.ctx);

  await wrap.ctx.updDocAman('orders', 'ord_back', { status: 'masak' });
  await wrap.ctx.updDocAman('orders', 'ord_fwd', { status: 'masak' });
  await wrap.ctx.updDocAman('orders', 'ord_edit', { meja: 'Meja 9' });
  assert.strictEqual(wrap.ctx.jumlahOffline(), 3);

  wrap.ctx.simpanOrderOffline({ _type: 'unknown_op', foo: 'bar' });
  assert.strictEqual(wrap.ctx.jumlahOffline(), 4);

  onlineFlag = true;
  await wrap.ctx.syncOfflineKasir();

  assert.strictEqual(wrap.tablesData.orders.find((o) => o.$id === 'ord_back').status, 'siap');
  assert.strictEqual(wrap.tablesData.orders.find((o) => o.$id === 'ord_edit').meja, 'Meja 3');
  assert.strictEqual(wrap.tablesData.orders.find((o) => o.$id === 'ord_fwd').status, 'masak');

  const konflikLogs = wrap.createdRows.filter((r) => r.col === 'logs' && r.data.aksi === 'KONFLIK');
  assert.strictEqual(konflikLogs.length, 2);

  assert.strictEqual(wrap.ctx.jumlahOffline(), 1);
  const qAfter = JSON.parse(wrap.ctx.localStorage.getItem('km_offline_q'));
  assert.strictEqual(qAfter[0].order._type, 'unknown_op');

  const boCtx = makeBrowserEnv();
  loadScript(boCtx, 'license.js');
  loadScript(boCtx, 'offline.js');
  boCtx.setKodeWarung('KM-BO-1');
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map((n) => boCtx.getOfflineBackoffDelay(n)), [1000, 2000, 4000, 8000, 16000, null]);

  boCtx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 1', menu: 'Air', qty: 1 });
  let attempts = 0;
  const r1 = await boCtx.syncOffline(async () => { attempts++; throw new Error('offline'); });
  assert.strictEqual(r1, 0);
  assert.strictEqual(attempts, 1);
  assert.strictEqual(boCtx.jumlahOffline(), 1);
  const q1 = JSON.parse(boCtx.localStorage.getItem('km_offline_q'));
  assert.strictEqual(q1[0].retries, 1);
  assert.strictEqual(q1[0].backoffMs, 1000);

  const r2 = await boCtx.syncOffline(async () => { attempts++; return true; }, { respectBackoff: true });
  assert.strictEqual(r2, 0);
  assert.strictEqual(attempts, 1);
  assert.strictEqual(boCtx.jumlahOffline(), 1);

  let releaseFirst;
  const gate = new Promise((res) => { releaseFirst = res; });
  const p1 = boCtx.syncOffline(async () => { await gate; return true; });
  const p2 = await boCtx.syncOffline(async () => true);
  assert.strictEqual(p2, 0);
  boCtx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 2', menu: 'Sate', qty: 1 });
  releaseFirst();
  const resP1 = await p1;
  assert.strictEqual(resP1, 1);
  assert.strictEqual(boCtx.jumlahOffline(), 1);
}

async function testKeamananRateLimitDanBackupWorker() {
  const prevFetch = global.fetch;
  const { default: worker, runBackup } = await getWorkerMod();
  const env = makeMockWorkerEnv({
    ADMIN_PASSWORD: 'secure-admin-pass-3',
    CF_API_TOKEN: 'cf_tok_test_1',
    CF_ACCOUNT_ID: 'acc_test_1',
    BACKUP_ALERT_EMAIL: 'owner@kasirmudah.app',
    tables: {
      orders: [
        { id: 'o1', kedai: 'W1', meja: 'Meja 1', menu: 'Kopi', qty: 1, status: 'selesai' },
        { id: 'o2', kedai: 'W1', meja: 'Meja 2', menu: 'Teh', qty: 2, status: 'baru' },
      ],
      menus: [{ id: 'm1', kedai: 'W1', nama: 'Kopi', harga: 10 }],
      mejas: [{ id: 'mj1', kedai: 'W1', nama: 'Meja 1' }],
      stafs: [{ id: 's1', kedai: 'W1', nama: 'Budi', peran: 'Pelayan', pin: '1111' }],
      dapurs: [{ id: 'd1', kedai: 'W1', nama: 'Dapur' }],
      logs: [{ id: 'l1', kedai: 'W1', aksi: 'LUNAS_MEJA', detail: 'ok', oleh: 'KASIR' }],
      settings: [{ id: 'st1', key: 'rekap_bulanan_W1', value: '{"2026-12":{"omset":500}}' }],
      licenses: [{ id: 'lic1', kode_warung: 'W1', aktif: 1, sampai_tanggal: '2027-01-01' }],
      addon_requests: [{ id: 'ad1', kode_warung: 'W1', jenis_addon: 'meja', jumlah_lama: 15, jumlah_baru: 20, status: 'disetujui' }],
      perpanjang_requests: [{ id: 'pp1', kode_warung: 'W1', paket: '30 Hari', tambah_hari: 30, status: 'disetujui' }],
      pengaturan: [{ id: 'pg1', kedai: 'W1', nama_warung: 'Warung W1', status_buka: 'Buka' }],
      otp_codes: [{ id: 'otp1', email: 'test@w1.id', code: '123456', attempts: 0, expires_at: '2099-01-01T00:00:00Z' }],
    },
  });

  const sqlDump = 'CREATE TABLE orders (id TEXT);\nINSERT INTO orders VALUES (\'o1\');\nINSERT INTO orders VALUES (\'o2\');\n';
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/d1/database/') && u.endsWith('/export')) {
      return new Response(JSON.stringify({
        success: true,
        result: { status: 'complete', result: { signed_url: 'https://r2-export.mock.test/dump.sql', filename: 'dump.sql' } },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://r2-export.mock.test/dump.sql') {
      return new Response(sqlDump, { status: 200 });
    }
    throw new Error('Unexpected fetch in testKeamananRateLimitDanBackupWorker: ' + u);
  };

  try {
    const bak = await runBackup(env, { now: '2026-12-16T19:00:00.000Z', pollIntervalMs: 0 });
    assert.strictEqual(bak.ok, true);
    assert.strictEqual(bak.dailyKey, 'daily/2026-12-16.sql.gz');
    assert.strictEqual(bak.counts.orders, 2);
    assert.strictEqual(bak.counts.menus, 1);
    assert.strictEqual(bak.counts.licenses, 1);
    const storedBak = await env.BACKUP_BUCKET.get(bak.dailyKey);
    assert.ok(storedBak, 'Backup .sql.gz harus tersimpan di R2 BACKUP_BUCKET');
    const decompressedText = await new Response(storedBak.body.pipeThrough(new DecompressionStream('gzip'))).text();
    assert.strictEqual(decompressedText, sqlDump);
    const storedManifest = await env.BACKUP_BUCKET.get(bak.manifestKey);
    assert.ok(storedManifest, 'Manifest backup-meta/YYYY-MM-DD.json harus tersimpan');
    const parsedManifest = await storedManifest.json();
    assert.strictEqual(parsedManifest.sha256, bak.sha256);
    assert.strictEqual(parsedManifest.counts.orders, 2);
    assert.strictEqual(parsedManifest.counts.menus, 1);
    assert.strictEqual(parsedManifest.counts.licenses, 1);

    const health = await callWorker(worker, env, '/api/health', 'GET');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.backup.ok, true);
    assert.strictEqual(health.body.backup.lastBackupAt, bak.lastBackupAt);
    assert.strictEqual(health.body.version, 'cloudflare-worker-d1');

    // Sensitive files blocked
    const priv1 = await callWorker(worker, env, '/worker.mjs', 'GET');
    assert.strictEqual(priv1.status, 404);
    const priv2 = await callWorker(worker, env, '/private_backups/test.json', 'GET');
    assert.strictEqual(priv2.status, 404);
    const priv3 = await callWorker(worker, env, '/docs/BACKUP.md', 'GET');
    assert.strictEqual(priv3.status, 404);
    const priv4 = await callWorker(worker, env, '/scripts/restore.mjs', 'GET');
    assert.strictEqual(priv4.status, 404);
  } finally {
    global.fetch = prevFetch;
  }

  // Rate limit: 5 wrong attempts -> 401, 6th -> 429
  for (let i = 1; i <= 5; i++) {
    const bad = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'wrong-' + i });
    assert.strictEqual(bad.status, 401);
  }
  const sixth = await callWorker(worker, env, '/api/admin/login', 'POST', { password: 'wrong-6' });
  assert.strictEqual(sixth.status, 429);
  assert.strictEqual(sixth.body.throttled, true);
}

async function testDashboardMultiWarungReadOnly() {
  const { default: worker } = await getWorkerMod();
  const env = makeMockWorkerEnv({
    ADMIN_PASSWORD: 'admin-multi-pass',
    tables: {
      licenses: [
        { id: 'l1', kode_warung: 'WAR-A', nama_warung: 'Warung A', aktif: 1, sampai_tanggal: '2027-12-31' },
        { id: 'l2', kode_warung: 'WAR-B', nama_warung: 'Warung B', aktif: 1, sampai_tanggal: '2027-12-31' },
        { id: 'l3', kode_warung: 'WAR-NONE', nama_warung: 'Warung Baru', aktif: 0, sampai_tanggal: '2026-01-01' },
      ],
      settings: [
        { id: 's1', key: 'rekap_bulanan_WAR-A', value: JSON.stringify({ '2026-12': { omset: 1500.5, order: 20 }, '2026-11': { omset: 900, order: 12 } }) },
        { id: 's2', key: 'rekap_bulanan_WAR-B', value: JSON.stringify({ '2026-12': { omset: 2500.25, order: 35 }, '2026-11': { omset: 1100.75, order: 15 } }) },
        { id: 's3', key: 'tz_WAR-A', value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
      ],
    },
  });

  const unauth = await callWorker(worker, env, '/api/admin/multi-warung/omset?bulan=2026-12', 'GET');
  assert.strictEqual(unauth.status, 401);

  const login = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'admin-multi-pass' });
  assert.strictEqual(login.status, 200);
  const tok = login.body.token;

  const dash = await callWorker(worker, env, '/api/admin/multi-warung/omset?bulan=2026-12', 'GET', null, { Authorization: 'Bearer ' + tok });
  assert.strictEqual(dash.status, 200);
  assert.strictEqual(dash.body.readOnly, true);
  assert.strictEqual(dash.body.jumlahWarung, 3);
  assert.strictEqual(dash.body.totalGabunganBulanIni, 4000.75);
  assert.strictEqual(dash.body.totalGabunganBulanLalu, 2000.75);

  const warNone = dash.body.warungs.find((w) => w.kode_warung === 'WAR-NONE');
  assert.ok(warNone);
  assert.strictEqual(warNone.omsetBulanIni, 0);
  assert.strictEqual(warNone.omsetBulanLalu, 0);
  assert.strictEqual(warNone.hasRekap, false);
}

async function testWorkerProxyDanKeamanan() {
  const { default: worker, hashPin, verifyPinHash } = await getWorkerMod();
  const h9999 = await hashPin('9999');
  const h9999_2 = await hashPin('9999');
  assert.ok(h9999.startsWith('pbkdf2_sha256$100000$'));
  assert.notStrictEqual(h9999, h9999_2, 'hashPin must use unique random salt per call');
  assert.strictEqual(await verifyPinHash('9999', h9999), true);
  assert.strictEqual(await verifyPinHash('0000', h9999), false);
  assert.strictEqual(await verifyPinHash('9999', '9999'), false, 'Plaintext PIN in DB must be rejected');

  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_1', kode_warung: 'KM-PROXY-1', nama_warung: 'Warung Proxy', email_pembeli: 'owner@test.com', pin_bos: h9999, aktif: 1, sampai_tanggal: '2027-12-31', tier: 'RM 59', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, katalog: 1 },
        { id: 'lic_2', kode_warung: 'KM-OTHER-2', nama_warung: 'Warung Lain', email_pembeli: 'other@test.com', pin_bos: await hashPin('8888'), aktif: 1, sampai_tanggal: '2027-12-31', tier: 'RM 29', katalog: 0 },
        { id: 'lic_exp', kode_warung: 'KM-EXP-3', nama_warung: 'Warung Mati', email_pembeli: 'exp@test.com', pin_bos: await hashPin('7777'), aktif: 0, sampai_tanggal: '2024-01-01', tier: 'RM 29', katalog: 0 },
        { id: 'lic_plain', kode_warung: 'KM-PLAIN-4', nama_warung: 'Warung Plaintext', email_pembeli: 'plain@test.com', pin_bos: '1234', aktif: 1, sampai_tanggal: '2027-12-31', tier: 'RM 29', katalog: 0 },
      ],
      stafs: [
        { id: 'st_bos', kedai: 'KM-PROXY-1', nama: 'Bossku', peran: 'Bos', pin: await hashPin('9999'), dapur: '' },
        { id: 'st_kas', kedai: 'KM-PROXY-1', nama: 'Ani', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_pel', kedai: 'KM-PROXY-1', nama: 'Budi', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
      ],
      mejas: [
        { id: 'mj_1', kedai: 'KM-PROXY-1', nama: 'Meja 1' },
        { id: 'mj_other', kedai: 'KM-OTHER-2', nama: 'Meja X' },
      ],
      menus: [
        { id: 'mn_1', kedai: 'KM-PROXY-1', nama: 'Soto', harga: 12, modal: 5, dapur: 'Dapur', stok: 20, diskon: 0 },
      ],
      orders: [
        { id: 'ord_open', kedai: 'KM-PROXY-1', meja: 'Meja 1', menu: 'Soto', qty: 1, status: 'baru', harga: '12', total: '12', created_at: new Date(Date.now() - 3600000).toISOString() },
        { id: 'ord_done', kedai: 'KM-PROXY-1', meja: 'Meja 1', menu: 'Soto', qty: 1, status: 'selesai', harga: '12', total: '12', created_at: new Date(Date.now() - 7200000).toISOString() },
        { id: 'ord_other', kedai: 'KM-OTHER-2', meja: 'Meja X', menu: 'Kopi', qty: 1, status: 'baru', harga: '5', total: '5', created_at: new Date(Date.now() - 3600000).toISOString() },
      ],
      settings: [
        { id: 's_mu', key: 'mata_uang_KM-PROXY-1', value: JSON.stringify({ simbol: 'RM', sen: '2' }) },
        { id: 's_rek', key: 'rekap_bulanan_KM-PROXY-1', value: JSON.stringify({ '2026-12': { omset: 999 } }) },
      ],
    },
  });

  // 1. /api/license/check strips pin_bos
  const lc = await callWorker(worker, env, '/api/license/check', 'POST', { kode_warung: 'KM-PROXY-1' });
  assert.strictEqual(lc.status, 200);
  assert.strictEqual(lc.body.lisensi.pin_bos, undefined);
  assert.strictEqual(lc.body.lisensi.has_pin_bos, true);

  // 2. /api/auth/login-pin rate limit + expired shop + plaintext rejection + valid login
  const plainLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-PLAIN-4', pin: '1234', peran: 'bos' });
  assert.strictEqual(plainLogin.status, 401);
  const expLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-EXP-3', pin: '7777', peran: 'bos' });
  assert.strictEqual(expLogin.status, 403);

  for (let i = 1; i <= 5; i++) {
    const badPin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-PROXY-1', pin: '0000', peran: 'kasir' });
    assert.strictEqual(badPin.status, 401);
  }
  const rlPin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-PROXY-1', pin: '2222', peran: 'kasir' });
  assert.strictEqual(rlPin.status, 429);

  // Login from another IP for BOS, Kasir, Pelayan
  const bosLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-PROXY-1', pin: '9999', peran: 'bos' }, { 'cf-connecting-ip': '10.0.0.1' });
  assert.strictEqual(bosLogin.status, 200);
  assert.ok(bosLogin.body.token);
  assert.strictEqual(bosLogin.body.lisensi.pin_bos, undefined);

  const kasirLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-PROXY-1', pin: '2222', peran: 'kasir' }, { 'cf-connecting-ip': '10.0.0.2' });
  assert.strictEqual(kasirLogin.status, 200);
  const pelayanLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-PROXY-1', pin: '1111', peran: 'pelayan' }, { 'cf-connecting-ip': '10.0.0.3' });
  assert.strictEqual(pelayanLogin.status, 200);

  const bosHdr = { 'X-Shop-Token': bosLogin.body.token };
  const kasirHdr = { 'X-Shop-Token': kasirLogin.body.token };
  const pelHdr = { 'X-Shop-Token': pelayanLogin.body.token };

  // 3. /api/staf/list requires token & strips pin & returns $id/$createdAt/$updatedAt
  const stafUnauth = await callWorker(worker, env, '/api/staf/list', 'POST', { kode_warung: 'KM-PROXY-1' });
  assert.strictEqual(stafUnauth.status, 401);
  const stafList = await callWorker(worker, env, '/api/staf/list', 'POST', { kode_warung: 'KM-PROXY-1' }, kasirHdr);
  assert.strictEqual(stafList.status, 200);
  assert.strictEqual(stafList.body.rows.length, 3);
  for (const s of stafList.body.rows) {
    assert.strictEqual(s.pin, undefined);
    assert.strictEqual(s.has_pin, true);
    assert.ok(s.$id && s.$createdAt && s.$updatedAt);
  }

  // 4. /api/meja/* role + cross-warung checks + $id/$createdAt/$updatedAt
  const mejaKasirCreate = await callWorker(worker, env, '/api/meja/create', 'POST', { kode_warung: 'KM-PROXY-1', data: { nama: 'VIP' } }, kasirHdr);
  assert.strictEqual(mejaKasirCreate.status, 403);
  const mejaBosCreate = await callWorker(worker, env, '/api/meja/create', 'POST', { kode_warung: 'KM-PROXY-1', data: { nama: 'VIP' } }, bosHdr);
  assert.strictEqual(mejaBosCreate.status, 200);
  assert.ok(mejaBosCreate.body.row.$id && mejaBosCreate.body.row.$createdAt && mejaBosCreate.body.row.$updatedAt);
  const mejaCrossDel = await callWorker(worker, env, '/api/meja/delete', 'POST', { kode_warung: 'KM-PROXY-1', id: 'mj_other' }, bosHdr);
  assert.strictEqual(mejaCrossDel.status, 403);
  const mejaBosUpd = await callWorker(worker, env, '/api/meja/update', 'POST', { kode_warung: 'KM-PROXY-1', id: mejaBosCreate.body.row.$id, data: { nama: 'VIP-2' } }, bosHdr);
  assert.strictEqual(mejaBosUpd.status, 200);
  assert.strictEqual(mejaBosUpd.body.row.nama, 'VIP-2');
  const mejaBosDel = await callWorker(worker, env, '/api/meja/delete', 'POST', { kode_warung: 'KM-PROXY-1', id: mejaBosCreate.body.row.$id }, bosHdr);
  assert.strictEqual(mejaBosDel.status, 200);

  // 5. /api/menu/* checks (hanya bos boleh ubah stok; kasir ditolak)
  const menuKasirHarga = await callWorker(worker, env, '/api/menu/update', 'POST', { kode_warung: 'KM-PROXY-1', id: 'mn_1', data: { harga: 999 } }, kasirHdr);
  assert.strictEqual(menuKasirHarga.status, 400);
  const menuKasirStok = await callWorker(worker, env, '/api/menu/update', 'POST', { kode_warung: 'KM-PROXY-1', id: 'mn_1', data: { stok: 15, harga: 999 } }, kasirHdr);
  assert.strictEqual(menuKasirStok.status, 403);
  const mn1After = env.DB._tables.menus.find((m) => m.id === 'mn_1');
  assert.strictEqual(mn1After.stok, 20);
  assert.strictEqual(mn1After.harga, 12);

  // 6. /api/order/* checks (pelayan forbidden selesai, lock selesai 409, cross-warung 403)
  const ordPelSelesai = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: 'KM-PROXY-1', id: 'ord_open', data: { status: 'selesai' } }, pelHdr);
  assert.strictEqual(ordPelSelesai.status, 403);
  const ordUnlock = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: 'KM-PROXY-1', id: 'ord_done', data: { status: 'baru' } }, bosHdr);
  assert.strictEqual(ordUnlock.status, 409);
  const ordCross = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: 'KM-PROXY-1', id: 'ord_other', data: { status: 'selesai' } }, bosHdr);
  assert.strictEqual(ordCross.status, 403);

  // 7. Public katalog rules: menu/meja/active-order ok, status forced to 'tunggu', private setting blocked, disabled katalog shop blocked
  const katList = await callWorker(worker, env, '/api/order/list', 'POST', { kode_warung: 'KM-PROXY-1', source: 'katalog', meja: 'Meja 1' });
  assert.strictEqual(katList.status, 200);
  assert.strictEqual(katList.body.rows.length, 1); // ord_done excluded
  assert.strictEqual(katList.body.rows[0].$id, 'ord_open');

  const katCreate = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: 'KM-PROXY-1',
    source: 'katalog',
    data: { meja: 'Meja 1', menu: 'Soto', menu_id: 'mn_1', qty: 1, status: 'selesai', harga: '12', total: '12' },
  });
  assert.strictEqual(katCreate.status, 200);
  assert.strictEqual(katCreate.body.row.status, 'tunggu'); // forced from 'selesai' -> 'tunggu'
  assert.ok(katCreate.body.row.$id && katCreate.body.row.$createdAt && katCreate.body.row.$updatedAt);

  const katPrivSetting = await callWorker(worker, env, '/api/setting/get', 'POST', { kode_warung: 'KM-PROXY-1', source: 'katalog', keyPrefix: 'rekap_bulanan' });
  assert.strictEqual(katPrivSetting.status, 403);
  const katDisabled = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: 'KM-OTHER-2', source: 'katalog' });
  assert.strictEqual(katDisabled.status, 403);

  // 7b. Masalah 3: Nomor pesanan otomatis, bukti wajib, 4 status 1-arah, validasi jumlah & alasan admin, log permanen
  const sampleProof = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
  const adminSess = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'test-admin-password' });
  assert.strictEqual(adminSess.status, 200);
  const admHdr = { Authorization: 'Bearer ' + adminSess.body.token };

  const perpRes = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
    kode_warung: 'KM-PROXY-1', paket: 'RM 59 Bulanan', tier: 'RM 59', periode: 'bulanan', tambah_hari: 30, email_pembeli: 'owner@test.com',
  }, bosHdr);
  assert.strictEqual(perpRes.status, 200);
  assert.ok(perpRes.body.row.$id);
  assert.ok(/^KM-\d{8}-001$/.test(perpRes.body.nomor_pesanan), 'First order must be KM-YYYYMMDD-001');
  assert.strictEqual(perpRes.body.harga_paket, 59);
  assert.strictEqual(perpRes.body.row.status, 'Menunggu Bayaran');

  // Cannot approve before proof uploaded
  const approvePremature = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: perpRes.body.row.$id, kode: 'KM-PROXY-1', hari: 30,
  }, admHdr);
  assert.strictEqual(approvePremature.status, 409);

  // Unauthenticated payment/addon/perpanjang routes MUST return 401 (Audit Item 2)
  assert.strictEqual((await callWorker(worker, env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-PROXY-1', paket: 'RM 59 Bulanan', tambah_hari: 30 })).status, 401);
  assert.strictEqual((await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-PROXY-1' })).status, 401);
  assert.strictEqual((await callWorker(worker, env, '/api/addon/request', 'POST', { kode_warung: 'KM-PROXY-1', jenis_addon: 'meja', jumlah_lama: 10, jumlah_baru: 15 })).status, 401);
  assert.strictEqual((await callWorker(worker, env, '/api/payment/submit-proof', 'POST', { type: 'perpanjang', reqId: perpRes.body.row.$id, kode_warung: 'KM-PROXY-1', jumlah_dibayar: 59, bukti_bayar: '' })).status, 401);

  // Proof upload requires valid screenshot
  const badProof = await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: perpRes.body.row.$id, kode_warung: 'KM-PROXY-1', jumlah_dibayar: 59, bukti_bayar: '',
  }, bosHdr);
  assert.strictEqual(badProof.status, 400);

  // Submit proof with mismatched amount (RM 50 instead of RM 59) -> status moves to Menunggu Verifikasi, admin approve MUST reject
  const mismatchProof = await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: perpRes.body.row.$id, kode_warung: 'KM-PROXY-1', jumlah_dibayar: 50, tanggal_bayar: '2026-12-16', bukti_bayar: sampleProof,
  }, bosHdr);
  assert.strictEqual(mismatchProof.status, 200);
  assert.strictEqual(mismatchProof.body.status, 'Menunggu Verifikasi');

  // Under TANPA-TOLAK-OTOMATIS: boss may replace/re-upload proof while Menunggu Verifikasi
  const reuploadProof = await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: perpRes.body.row.$id, kode_warung: 'KM-PROXY-1', jumlah_dibayar: 50, tanggal_bayar: '2026-12-16', bukti_bayar: sampleProof,
  }, bosHdr);
  assert.strictEqual(reuploadProof.status, 200);
  assert.strictEqual(reuploadProof.body.status, 'Menunggu Verifikasi');

  // Admin cannot approve mismatched amount
  const approveMismatch = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: perpRes.body.row.$id, kode: 'KM-PROXY-1', hari: 30,
  }, admHdr);
  assert.strictEqual(approveMismatch.status, 400);

  // Admin reject without alasan fails 400; with alasan succeeds -> Ditolak
  const rejectNoReason = await callWorker(worker, env, '/api/admin/perpanjang/tolak', 'POST', {
    reqId: perpRes.body.row.$id, alasan: '   ',
  }, admHdr);
  assert.strictEqual(rejectNoReason.status, 400);
  const rejectOk = await callWorker(worker, env, '/api/admin/perpanjang/tolak', 'POST', {
    reqId: perpRes.body.row.$id, alasan: 'Jumlah tidak sama (transfer RM 50, paket RM 59)',
  }, admHdr);
  assert.strictEqual(rejectOk.status, 200);
  assert.strictEqual(rejectOk.body.status, 'Ditolak');

  // Cannot approve or re-reject already Ditolak order
  const approveAfterReject = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: perpRes.body.row.$id, kode: 'KM-PROXY-1', hari: 30,
  }, admHdr);
  assert.strictEqual(approveAfterReject.status, 409);

  // Second order (addon meja RM 10) -> KM-YYYYMMDD-002 -> submit valid proof -> approve -> Aktif
  const addonRes = await callWorker(worker, env, '/api/addon/request', 'POST', {
    kode_warung: 'KM-PROXY-1', jenis_addon: 'meja', paket: 'Tambah 5 Meja', jumlah_lama: 10, jumlah_baru: 15,
  }, bosHdr);
  assert.strictEqual(addonRes.status, 200);
  assert.strictEqual(addonRes.body.row.status, 'Menunggu Bayaran');
  assert.ok(/^KM-\d{8}-002$/.test(addonRes.body.nomor_pesanan), 'Second order must increment to 002');
  assert.strictEqual(addonRes.body.harga_paket, 10);
  assert.strictEqual(addonRes.body.row.email_pembeli, 'owner@test.com');

  const addonProof = await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'addon', reqId: addonRes.body.row.$id, kode_warung: 'KM-PROXY-1', jumlah_dibayar: 10, tanggal_bayar: '2026-12-16', bukti_bayar: sampleProof,
  }, bosHdr);
  assert.strictEqual(addonProof.status, 200);
  assert.strictEqual(addonProof.body.status, 'Menunggu Verifikasi');

  const addonApprove = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: addonRes.body.row.$id }, admHdr);
  assert.strictEqual(addonApprove.status, 200);
  assert.strictEqual(addonApprove.body.status, 'Aktif');

  // Cannot reject after Aktif
  const rejectAfterActive = await callWorker(worker, env, '/api/admin/addon/tolak', 'POST', { rowId: addonRes.body.row.$id, alasan: 'Tes' }, admHdr);
  assert.strictEqual(rejectAfterActive.status, 409);

  // User sees own statuses + rejection reason via /api/payment/status
  const userStatus = await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-PROXY-1' }, bosHdr);
  assert.strictEqual(userStatus.status, 200);
  const rejOrder = userStatus.body.orders.find((o) => o.nomor_pesanan === perpRes.body.nomor_pesanan);
  const actOrder = userStatus.body.orders.find((o) => o.nomor_pesanan === addonRes.body.nomor_pesanan);
  assert.strictEqual(rejOrder.status, 'Ditolak');
  assert.strictEqual(rejOrder.alasan_tolak, 'Jumlah tidak sama (transfer RM 50, paket RM 59)');
  assert.strictEqual(rejOrder.bukti_bayar, undefined, 'Status list should omit heavy base64 blob');
  assert.strictEqual(actOrder.status, 'Aktif');

  // Admin list sees full details + bukti_bayar + nama_warung, and payment logs are recorded permanently
  const adminList = await callWorker(worker, env, '/api/admin/requests/list?type=perpanjang&status=all', 'GET', null, admHdr);
  assert.strictEqual(adminList.status, 200);
  const admRow = adminList.body.rows.find((r) => r.nomor_pesanan === perpRes.body.nomor_pesanan);
  assert.strictEqual(admRow.nama_warung, 'Warung Proxy');
  assert.strictEqual(admRow.bukti_bayar, sampleProof);

  const payLogs = await callWorker(worker, env, '/api/admin/payment/logs', 'GET', null, admHdr);
  assert.strictEqual(payLogs.status, 200);
  assert.ok(payLogs.body.rows.some((l) => l.aksi === 'BAYAR_BUAT' && l.detail_obj.nomor_pesanan === perpRes.body.nomor_pesanan));
  assert.ok(payLogs.body.rows.some((l) => l.aksi === 'BAYAR_KIRIM_BUKTI' && l.detail_obj.nomor_pesanan === perpRes.body.nomor_pesanan));
  assert.ok(payLogs.body.rows.some((l) => l.aksi === 'BAYAR_TOLAK' && l.detail_obj.alasan.includes('Jumlah tidak sama')));
  assert.ok(payLogs.body.rows.some((l) => l.aksi === 'BAYAR_SETUJU' && l.detail_obj.nomor_pesanan === addonRes.body.nomor_pesanan));

  // 7c. /api/staf/create enforces quota (403 when full for RM 59: kasir=1, pelayan=3, dapur=3)
  const stafKasirFull = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Kasir 2', peran: 'Kasir', pin: '3332', dapur: '' },
  }, bosHdr);
  assert.strictEqual(stafKasirFull.status, 403);
  const stafPel2 = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Pelayan 2', peran: 'Pelayan', pin: '4442', dapur: '' },
  }, bosHdr);
  assert.strictEqual(stafPel2.status, 200);
  const stafPel3 = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Pelayan 3', peran: 'Pelayan', pin: '4443', dapur: '' },
  }, bosHdr);
  assert.strictEqual(stafPel3.status, 200);
  const stafPelFull = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Pelayan 4', peran: 'Pelayan', pin: '4444', dapur: '' },
  }, bosHdr);
  assert.strictEqual(stafPelFull.status, 403);
  const stafDap1 = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Koki 1', peran: 'Dapur', pin: '5551', dapur: 'Dapur' },
  }, bosHdr);
  assert.strictEqual(stafDap1.status, 200);
  const stafDap2 = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Koki 2', peran: 'Dapur', pin: '5552', dapur: 'Dapur' },
  }, bosHdr);
  assert.strictEqual(stafDap2.status, 200);
  const stafDap3 = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Koki 3', peran: 'Dapur', pin: '5553', dapur: 'Dapur' },
  }, bosHdr);
  assert.strictEqual(stafDap3.status, 200);
  const stafDapFull = await callWorker(worker, env, '/api/staf/create', 'POST', {
    kode_warung: 'KM-PROXY-1', data: { nama: 'Koki 4', peran: 'Dapur', pin: '5554', dapur: 'Dapur' },
  }, bosHdr);
  assert.strictEqual(stafDapFull.status, 403);

  // 7d. /api/pengaturan/* & /api/setting/*
  const pengSave = await callWorker(worker, env, '/api/pengaturan/save', 'POST', {
    kode_warung: 'KM-PROXY-1',
    kedai: 'KM-PROXY-1',
    nama_warung: 'Warung Proxy Baru',
    status_buka: 'Buka',
    no_wa: '08123456789',
    qr_bayar_url: 'https://img.test/qr.png',
    katalog_aktif: true,
  }, bosHdr);
  assert.strictEqual(pengSave.status, 200);
  assert.strictEqual(pengSave.body.row.nama_warung, 'Warung Proxy Baru');
  const pengGet = await callWorker(worker, env, '/api/pengaturan/get', 'POST', {
    kode_warung: 'KM-PROXY-1', source: 'katalog',
  });
  assert.strictEqual(pengGet.status, 200);
  assert.strictEqual(pengGet.body.row.no_wa, '08123456789');

  const setRes = await callWorker(worker, env, '/api/setting/set', 'POST', {
    kode_warung: 'KM-PROXY-1', keyPrefix: 'pajak', data: { pajakPersen: 10 },
  }, bosHdr);
  assert.strictEqual(setRes.status, 200);
  const savedSetRow = env.DB._tables.settings.find((s) => s.key === 'pajak_KM-PROXY-1');
  assert.strictEqual(savedSetRow.value, JSON.stringify({ pajakPersen: 10 }));
  const getRes = await callWorker(worker, env, '/api/setting/get', 'POST', {
    kode_warung: 'KM-PROXY-1', keyPrefix: 'pajak',
  }, kasirHdr);
  assert.strictEqual(getRes.status, 200);
  assert.deepStrictEqual(getRes.body.data, { pajakPersen: 10 });

  // 7e. /api/auth/login-pin deletes old shop_sess: with same kode_warung+peran+nama
  const bosLogin2 = await callWorker(worker, env, '/api/auth/login-pin', 'POST', {
    kode_warung: 'KM-PROXY-1', pin: '9999', peran: 'bos',
  }, { 'cf-connecting-ip': '10.0.0.9' });
  assert.strictEqual(bosLogin2.status, 200);
  assert.notStrictEqual(bosLogin2.body.token, bosLogin.body.token);
  const oldBosCheck = await callWorker(worker, env, '/api/staf/list', 'POST', { kode_warung: 'KM-PROXY-1' }, bosHdr);
  assert.strictEqual(oldBosCheck.status, 401);
  const newBosCheck = await callWorker(worker, env, '/api/staf/list', 'POST', { kode_warung: 'KM-PROXY-1' }, { 'X-Shop-Token': bosLogin2.body.token });
  assert.strictEqual(newBosCheck.status, 200);
  const kasirStillOk = await callWorker(worker, env, '/api/staf/list', 'POST', { kode_warung: 'KM-PROXY-1' }, kasirHdr);
  assert.strictEqual(kasirStillOk.status, 200);

  // 8. /api/license/create-by-otp verifies OTP session from ADMIN_KV, strips pin_bos, returns token
  await env.ADMIN_KV.put('otp_verified:tok_valid_newowner', JSON.stringify({ email: 'newowner@test.com', verifiedAt: Date.now(), expiresAt: Date.now() + 60000 }));
  const otpBad = await callWorker(worker, env, '/api/license/create-by-otp', 'POST', {
    email: 'newowner@test.com', namaWarung: 'Warung Baru', pinBos: '4321', otpSession: { otpToken: 'bad' },
  });
  assert.strictEqual(otpBad.status, 403);
  const otpOk = await callWorker(worker, env, '/api/license/create-by-otp', 'POST', {
    email: 'newowner@test.com', namaWarung: 'Warung Baru', pinBos: '4321', negara: 'MY', otpSession: { otpToken: 'tok_valid_newowner' },
  });
  assert.strictEqual(otpOk.status, 200);
  assert.ok(otpOk.body.token);
  assert.strictEqual(otpOk.body.warung.pin_bos, undefined);
  assert.strictEqual(otpOk.body.warung.has_pin_bos, true);
  const newOwnerRow = env.DB._tables.licenses.find((r) => r.email_pembeli === 'newowner@test.com');
  assert.ok(newOwnerRow && newOwnerRow.pin_bos.startsWith('pbkdf2_sha256$'), 'pin_bos in DB must be hashed');
  assert.notStrictEqual(newOwnerRow.pin_bos, '4321');
  const oldOwnerHash = newOwnerRow.pin_bos;
  const pel2Row = env.DB._tables.stafs.find((r) => r.nama === 'Pelayan 2');
  assert.ok(pel2Row && pel2Row.pin.startsWith('pbkdf2_sha256$'), 'stafs.pin in DB must be hashed');
  assert.notStrictEqual(pel2Row.pin, '4442');

  // 9. /api/pin/update validates currentPin against hash and saves hashed pinBaru
  const pinUpdBad = await callWorker(worker, env, '/api/pin/update', 'POST', {
    kode: newOwnerRow.kode_warung, currentPin: '0000', pinBaru: '6789',
  });
  assert.strictEqual(pinUpdBad.status, 401);
  const pinUpdOk = await callWorker(worker, env, '/api/pin/update', 'POST', {
    kode: newOwnerRow.kode_warung, currentPin: '4321', pinBaru: '6789',
  });
  assert.strictEqual(pinUpdOk.status, 200);
  const updatedOwnerRow = env.DB._tables.licenses.find((r) => r.id === newOwnerRow.id);
  assert.ok(updatedOwnerRow.pin_bos.startsWith('pbkdf2_sha256$'));
  assert.notStrictEqual(updatedOwnerRow.pin_bos, '6789');
  assert.notStrictEqual(updatedOwnerRow.pin_bos, oldOwnerHash);
  const newOwnerLoginOk = await callWorker(worker, env, '/api/auth/login-pin', 'POST', {
    kode_warung: newOwnerRow.kode_warung, pin: '6789', peran: 'bos',
  }, { 'cf-connecting-ip': '10.0.0.55' });
  assert.strictEqual(newOwnerLoginOk.status, 200);

  // 10. BOS-MASTER-1 & MASTER_PIN backdoor completely removed
  env.MASTER_PIN = '9999';
  const masterLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', {
    kode_warung: 'BOS-MASTER-1', pin: '9999', peran: 'bos',
  }, { 'cf-connecting-ip': '10.0.0.56' });
  assert.strictEqual(masterLogin.status, 404);
  const masterCheck = await callWorker(worker, env, '/api/license/check', 'POST', { kode_warung: 'BOS-MASTER-1' });
  assert.strictEqual(masterCheck.status, 200);
  assert.strictEqual(masterCheck.body.lisensi, null);
  const masterKat = await callWorker(worker, env, '/api/order/list', 'POST', { kode_warung: 'BOS-MASTER-1', source: 'katalog' });
  assert.strictEqual(masterKat.status, 403);
  const licCtx = makeBrowserEnv({
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, lisensi: null }) }),
  });
  loadScript(licCtx, 'license.js');
  assert.strictEqual(licCtx.LICENSE_CONFIG.KODE_BOS, undefined);
  assert.strictEqual(await licCtx.cekLisensi('BOS-MASTER-1'), null);
}

async function testOtpTokenIdDanResetPinLupa() {
  const fetchCalls = [];
  let failVerifyWith = null;
  const alerts = [];

  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body ? JSON.parse(opts.body) : {};
    fetchCalls.push({ url: u, body, headers: opts.headers || {} });
    const mk = (status, data) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => '' },
      json: async () => data,
    });

    if (u === '/api/otp/send') {
      return mk(200, { ok: true, email: body.email, expiresInSec: 300 });
    }
    if (u === '/api/otp/verify') {
      if (failVerifyWith) return mk(401, { ok: false, error: failVerifyWith });
      return mk(200, { ok: true, email: body.email, otpToken: 'otp_tok_xyz' });
    }
    if (u === '/api/license/check') {
      return mk(200, { ok: true, lisensi: { kode_warung: 'KM-OTP-1', aktif: true, email_pembeli: 'owner@warung.id', has_pin_bos: true } });
    }
    if (u === '/api/license/create-by-otp') {
      return mk(200, { ok: true, sudahAda: true, token: 'shop_tok_1', peran: 'bos', warung: { kode_warung: 'KM-OTP-1', aktif: true } });
    }
    if (u === '/api/pin/update') {
      return mk(200, { ok: true, kode: 'KM-OTP-1', token: 'shop_tok_2' });
    }
    if (u.startsWith('/api/')) {
      return mk(200, { ok: true, rows: [] });
    }
    return mk(404, { message: 'Mock miss: ' + u });
  };

  const ctx = makeBrowserEnv({ fetch: mockFetch });
  ctx.alert = (msg) => alerts.push(String(msg));
  ctx.confirm = () => true;
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  loadScript(ctx, 'offline.js');
  loadScript(ctx, 'otp.js');

  // 1. kirimOTP calls Worker /api/otp/send (no Appwrite) and stores km_otp_email
  await ctx.OTP.kirimOTP('owner@warung.id');
  assert.strictEqual(ctx.localStorage.getItem('km_otp_email'), 'owner@warung.id');
  const sendCall = fetchCalls.find((c) => c.url === '/api/otp/send');
  assert.ok(sendCall);
  assert.strictEqual(sendCall.headers['X-Appwrite-Project'], undefined);

  // 2. verifikasiOTP calls /api/otp/verify and surfaces Worker error
  failVerifyWith = 'Kode OTP salah! Sisa percobaan: 4';
  await assert.rejects(
    () => ctx.OTP.verifikasiOTP('123456', 'WarungKu', false, '', 'bos'),
    (err) => err && err.message === 'Kode OTP salah! Sisa percobaan: 4'
  );
  const verifyReqBad = fetchCalls.find((c) => c.url === '/api/otp/verify');
  assert.strictEqual(verifyReqBad.body.email, 'owner@warung.id');
  assert.strictEqual(verifyReqBad.body.otp, '123456');

  // 3. verifikasiOTP succeeds when token is valid
  failVerifyWith = null;
  const vRes = await ctx.OTP.verifikasiOTP('654321', 'WarungKu', false, '', 'bos');
  assert.strictEqual(vRes.token, 'shop_tok_1');

  // 4. bos.js resetPinLupa uses shared OTP helper (/api/otp/verify -> /api/pin/update)
  ctx.setKodeWarung('KM-OTP-1');
  ctx.document.getElementById = (id) => {
    const map = {
      otpLupaPin: { value: '112233' },
      pinBaruLupa: { value: '4321' },
      emailLupaPin: { value: 'owner@warung.id' },
      boxLupaPin: { classList: { add() {}, remove() {}, toggle() {} } },
      inputPin: { value: '' },
    };
    return map[id] || {
      innerText: '', innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
      style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
    };
  };
  loadBootedModule(ctx, 'bos.js');

  fetchCalls.length = 0;
  failVerifyWith = 'Kode OTP kedaluwarsa (lebih dari 5 menit). Silakan kirim ulang.';
  await ctx.resetPinLupa();
  assert.strictEqual(alerts.pop(), 'Kode OTP kedaluwarsa (lebih dari 5 menit). Silakan kirim ulang.');
  const bosVerifyCall = fetchCalls.find((c) => c.url === '/api/otp/verify');
  assert.strictEqual(bosVerifyCall.body.email, 'owner@warung.id');
  assert.strictEqual(bosVerifyCall.body.otp, '112233');

  failVerifyWith = null;
  const bosToasts = [];
  ctx.tampilFeedbackBos = (tipe, msg) => bosToasts.push({ tipe, msg: String(msg) });
  await ctx.resetPinLupa();
  assert.deepStrictEqual(bosToasts.pop(), { tipe: 'success', msg: ctx.T('bos_pin_reset_ok') });
}

async function testLicenseProxyTanpaDirectAppwrite() {
  const rootDir = path.resolve(__dirname, '..');

  const otpSrc = fs.readFileSync(path.join(rootDir, 'otp.js'), 'utf8');
  assert.ok(!/sgp\.cloud\.appwrite\.io/i.test(otpSrc), 'otp.js must not reference sgp.cloud.appwrite.io');
  assert.ok(!/\/account\/tokens\/email/i.test(otpSrc), 'otp.js must not call /account/tokens/email');
  assert.ok(!/\/account\/sessions\/token/i.test(otpSrc), 'otp.js must not call /account/sessions/token');
  assert.ok(!/X-Appwrite-Project/i.test(otpSrc), 'otp.js must not send X-Appwrite-Project');

  const workerSrc = fs.readFileSync(path.join(rootDir, 'worker.mjs'), 'utf8');
  assert.ok(!/sgp\.cloud\.appwrite\.io/i.test(workerSrc), 'worker.mjs must not reference sgp.cloud.appwrite.io');
  assert.ok(!/X-Appwrite-Project/i.test(workerSrc), 'worker.mjs must not send X-Appwrite-Project');

  const wranglerSrc = fs.readFileSync(path.join(rootDir, 'wrangler.toml'), 'utf8');
  assert.ok(/database_name\s*=\s*"warung-1"/.test(wranglerSrc), 'wrangler.toml must bind D1 database_name warung-1');
  assert.ok(!/kasirmudah-db/.test(wranglerSrc), 'wrangler.toml must NOT reference kasirmudah-db');
  assert.ok(/OTP_FROM_EMAIL/.test(wranglerSrc), 'wrangler.toml must contain OTP_FROM_EMAIL');

  const files = fs.readdirSync(rootDir).filter((f) => /\.(js|html)$/i.test(f));
  for (const f of files) {
    const src = fs.readFileSync(path.join(rootDir, f), 'utf8');
    assert.ok(!/sgp\.cloud\.appwrite\.io/i.test(src), f + ' must not reference sgp.cloud.appwrite.io');
    assert.ok(!/\/tablesdb\//i.test(src), f + ' must not fetch /tablesdb/ directly');
  }

  const fetchCalls = [];
  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    const body = opts.body ? JSON.parse(opts.body) : {};
    fetchCalls.push({ url: u, method: opts.method || 'GET', body });
    if (u === '/api/license/create-by-otp') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          sudahAda: false,
          token: 'tok_new_bos',
          peran: 'bos',
          warung: { kode_warung: body.kodeBaru || 'KM-NEW-1', nama_warung: body.namaWarung, aktif: true },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ message: 'Unexpected fetch: ' + u }) };
  };

  const ctx = makeBrowserEnv({ fetch: mockFetch });
  loadScript(ctx, 'license.js');

  const res = await ctx.buatLicense(
    'owner@baru.id',
    'Warung Baru',
    'KM-NEW-1',
    '4321',
    { email: 'owner@baru.id', otpToken: 'otp_tok_1' },
    { isDaftar: true, peranTujuan: 'bos' }
  );

  assert.strictEqual(fetchCalls.length, 1);
  assert.strictEqual(fetchCalls[0].url, '/api/license/create-by-otp');
  assert.strictEqual(fetchCalls[0].method, 'POST');
  assert.strictEqual(fetchCalls[0].body.otpSession.otpToken, 'otp_tok_1');
  assert.strictEqual(res.kode_warung, 'KM-NEW-1');
  assert.strictEqual(res._token, 'tok_new_bos');
  assert.strictEqual(ctx.kmGetShopToken('KM-NEW-1', 'bos'), 'tok_new_bos');
}

async function testBosDeviceQr() {
  const { ctx } = setupApiCtx({
    tablesData: {
      dapurs: [{ $id: 'd1', nama: 'Dapur 1' }],
      menus: [],
      mejas: [],
      stafs: [],
      orders: [],
    },
  });
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-DEV-1');
  seedShopTokens(ctx, 'KM-DEV-1');
  loadBootedModule(ctx, 'bos.js');

  const devId1 = ctx.getDeviceId();
  assert.ok(devId1 && devId1.length > 4);
  assert.strictEqual(ctx.localStorage.getItem('km_device_id'), devId1);
  assert.strictEqual(ctx.getDeviceId(), devId1);

  vm.runInContext(`db.dapurs = [{ id: 'd1', nama: 'Dapur 1' }];`, ctx);
  const items = ctx.qrItems();
  assert.strictEqual(items.length, 3);
  for (const it of items) {
    assert.ok(it.url.includes('&device=' + encodeURIComponent(devId1)), 'Missing &device= in ' + it.url);
  }
}

async function testAlurPenuhL6L7L8L9() {
  const prevFetch = global.fetch;
  const { default: worker, runBackup } = await getWorkerMod();
  const env = makeMockWorkerEnv({
    RESEND_API_KEY: 're_live_mock_test',
    CF_API_TOKEN: 'cf_tok_l7',
    CF_ACCOUNT_ID: 'acc_l7',
    BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
  });
  const sentEmails = [];

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u === 'https://api.resend.com/emails') {
      const payload = JSON.parse(opts.body);
      sentEmails.push(payload);
      return { ok: true, status: 200, json: async () => ({ id: 'email_' + sentEmails.length }) };
    }
    if (u.includes('/d1/database/') && u.endsWith('/export')) {
      return new Response(JSON.stringify({
        success: true,
        result: { status: 'complete', result: { signed_url: 'https://r2-export.mock.test/l7.sql', filename: 'l7.sql' } },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://r2-export.mock.test/l7.sql') {
      return new Response('-- L7 live export\nSELECT 1;\n', { status: 200 });
    }
    throw new Error('Unexpected outbound fetch: ' + url);
  };

  function makeWorkerFetch(ip = '10.1.1.1') {
    return async (url, opts = {}) => {
      const u = String(url);
      assert.ok(u.startsWith('/api/'), 'Frontend must use relative /api/... URL, got: ' + u);
      const req = new Request('https://warungku.test' + u, {
        method: (opts.method || 'GET').toUpperCase(),
        headers: { 'cf-connecting-ip': ip, ...(opts.headers || {}) },
        body: opts.body,
      });
      const res = await worker.fetch(req, env, { waitUntil() {} });
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        headers: res.headers,
        json: async () => (text ? JSON.parse(text) : {}),
      };
    };
  }

  try {
    // --- L8: OTP Send + 5x wrong attempt lock + expiry + valid OTP single-use + Daftar Baru ---
    const regCtx = makeBrowserEnv({ fetch: makeWorkerFetch('10.1.1.1') });
    regCtx.alert = () => {};
    regCtx.confirm = () => true;
    loadScript(regCtx, 'license.js');
    loadScript(regCtx, 'bahasa-core.js');
    loadScript(regCtx, 'offline.js');
    loadScript(regCtx, 'otp.js');

    await regCtx.OTP.kirimOTP('bos@warungku.app');
    assert.strictEqual(sentEmails.length, 1);
    assert.ok(sentEmails[0].from.includes('otp@kasirmudah.app'));
    const otpRow1 = env.DB._tables.otp_codes.find((r) => r.email === 'bos@warungku.app');
    assert.ok(otpRow1 && /^\d{6}$/.test(otpRow1.code));
    const ttlMs = Date.parse(otpRow1.expires_at) - Date.parse(otpRow1.created_at);
    assert.strictEqual(ttlMs, 5 * 60 * 1000);

    // 4 wrong attempts -> 401, 5th wrong attempt -> 429 and deleted
    const wrongOtp = otpRow1.code === '000000' ? '999999' : '000000';
    for (let i = 1; i <= 4; i++) {
      await assert.rejects(() => regCtx.OTP.buatSesiOTP(wrongOtp), (e) => e.status === 401);
    }
    await assert.rejects(() => regCtx.OTP.buatSesiOTP(wrongOtp), (e) => e.status === 429);
    assert.strictEqual(env.DB._tables.otp_codes.length, 0);

    // Expired OTP (>5 min) rejected & deleted
    await regCtx.OTP.kirimOTP('bos@warungku.app');
    env.DB._tables.otp_codes[0].expires_at = new Date(Date.now() - 1000).toISOString();
    await assert.rejects(() => regCtx.OTP.buatSesiOTP(env.DB._tables.otp_codes[0].code), (e) => e.status === 401);
    assert.strictEqual(env.DB._tables.otp_codes.length, 0);

    // Valid OTP Daftar Baru
    await regCtx.OTP.kirimOTP('bos@warungku.app');
    const validCode = env.DB._tables.otp_codes[0].code;
    const regRes = await regCtx.OTP.verifikasiOTP(validCode, 'Warung Enak', true, '1234', 'bos', 'MY');
    assert.ok(regRes.warung && regRes.warung.kode_warung);
    assert.ok(regRes.token);
    assert.strictEqual(env.DB._tables.otp_codes.length, 0, 'OTP row must be deleted after use');
    const KODE = regRes.warung.kode_warung;
    const bosToken = regRes.token;
    const regLicRow = env.DB._tables.licenses.find((l) => l.kode_warung === KODE);
    assert.ok(regLicRow && regLicRow.pin_bos.startsWith('pbkdf2_sha256$') && regLicRow.pin_bos !== '1234');

    // Seed Dapur, Menu, Meja, Staf via BOS API
    const bosHdr = { 'X-Shop-Token': bosToken };
    const crDap = await callWorker(worker, env, '/api/dapur/create', 'POST', { kode_warung: KODE, data: { nama: 'Dapur Utama' } }, bosHdr);
    assert.strictEqual(crDap.status, 200);
    assert.ok(crDap.body.row.$id && crDap.body.row.$createdAt && crDap.body.row.$updatedAt);

    const crMenu = await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: KODE, data: { nama: 'Nasi Goreng', harga: 15, modal: 7, dapur: 'Dapur Utama', stok: 50, diskon: 0, cara_stok: 'porsi' } }, bosHdr);
    assert.strictEqual(crMenu.status, 200);
    const crMeja = await callWorker(worker, env, '/api/meja/create', 'POST', { kode_warung: KODE, data: { nama: 'Meja 1' } }, bosHdr);
    assert.strictEqual(crMeja.status, 200);

    for (const st of [
      { nama: 'Budi', peran: 'Pelayan', pin: '1111', dapur: '' },
      { nama: 'Koki', peran: 'Dapur', pin: '3333', dapur: 'Dapur Utama' },
      { nama: 'Ani', peran: 'Kasir', pin: '2222', dapur: '' },
    ]) {
      const crSt = await callWorker(worker, env, '/api/staf/create', 'POST', { kode_warung: KODE, data: st }, bosHdr);
      assert.strictEqual(crSt.status, 200);
      const savedSt = env.DB._tables.stafs.find((r) => r.id === crSt.body.row.$id);
      assert.ok(savedSt && savedSt.pin.startsWith('pbkdf2_sha256$') && savedSt.pin !== st.pin);
    }

    // --- L9: Login PIN for each role ---
    const pelLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '1111', peran: 'pelayan' }, { 'cf-connecting-ip': '10.1.1.2' });
    assert.strictEqual(pelLogin.status, 200);
    const dapLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '3333', peran: 'dapur' }, { 'cf-connecting-ip': '10.1.1.3' });
    assert.strictEqual(dapLogin.status, 200);
    const kasLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '2222', peran: 'kasir' }, { 'cf-connecting-ip': '10.1.1.4' });
    assert.strictEqual(kasLogin.status, 200);

    // --- L6 + L9: Full POS Flow (pelayan -> dapur -> kasir -> bos) ---
    // 1) Pelayan creates order
    const pelCtx = makeBrowserEnv({ fetch: makeWorkerFetch('10.1.1.2') });
    pelCtx.alert = () => {};
    pelCtx.confirm = () => true;
    loadScript(pelCtx, 'license.js');
    loadScript(pelCtx, 'bahasa-core.js');
    loadScript(pelCtx, 'offline.js');
    pelCtx.setKodeWarung(KODE);
    pelCtx.kmSetShopToken(KODE, 'pelayan', pelLogin.body.token);
    loadBootedModule(pelCtx, 'pelayan.js');
    await pelCtx.loadAll();
    vm.runInContext(`
      stafPelayanDipilih = 'Budi';
      mejaPilih = 'Meja 1';
      keranjang = [{ nama: 'Nasi Goreng', harga: 15, hAsli: 15, diskon: 0, qty: 2, catatan: 'pedas', varian: '', _rowId: 'ord_full_1' }];
    `, pelCtx);
    await pelCtx.kirimOrder();
    assert.strictEqual(env.DB._tables.orders.length, 1);
    assert.strictEqual(env.DB._tables.orders[0].status, 'baru');

    // 2) Dapur loads order (verifies $id/$createdAt/$updatedAt) and marks baru -> masak -> siap
    const dapCtx = makeBrowserEnv({ fetch: makeWorkerFetch('10.1.1.3') });
    dapCtx.alert = () => {};
    dapCtx.confirm = () => true;
    loadScript(dapCtx, 'license.js');
    loadScript(dapCtx, 'bahasa-core.js');
    loadScript(dapCtx, 'offline.js');
    dapCtx.setKodeWarung(KODE);
    dapCtx.kmSetShopToken(KODE, 'dapur', dapLogin.body.token);
    loadBootedModule(dapCtx, 'dapur.js');
    await dapCtx.loadAll();
    const dapOrders = vm.runInContext(`db.orders`, dapCtx);
    assert.strictEqual(dapOrders.length, 1);
    assert.ok(dapOrders[0].id && dapOrders[0].created && dapOrders[0].updatedAt);
    await dapCtx.mulaiMasakDapur(dapOrders[0].id);
    assert.strictEqual(env.DB._tables.orders[0].status, 'masak');
    await dapCtx.selesaiDapur(dapOrders[0].id);
    assert.strictEqual(env.DB._tables.orders[0].status, 'siap');

    // 3) Kasir loads order and settles Meja 1 -> selesai
    const kasCtx = makeBrowserEnv({ fetch: makeWorkerFetch('10.1.1.4') });
    kasCtx.alert = () => {};
    kasCtx.confirm = () => true;
    loadScript(kasCtx, 'license.js');
    loadScript(kasCtx, 'bahasa-core.js');
    loadScript(kasCtx, 'offline.js');
    kasCtx.setKodeWarung(KODE);
    kasCtx.kmSetShopToken(KODE, 'kasir', kasLogin.body.token);
    kasCtx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, KODE);
    loadBootedModule(kasCtx, 'kasir.js');
    await kasCtx.loadAll();
    vm.runInContext(`stafKasirDipilih = 'Ani'; bayarDipilih = 'Tunai'; kasirState['Meja 1'] = { diskon: 0, bayar: 50 };`, kasCtx);
    await kasCtx.selesaiMeja('Meja 1', 0);
    assert.strictEqual(env.DB._tables.orders[0].status, 'selesai');
    assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'LUNAS_MEJA'));

    // 4) BOS loads orders & logs, verifies omset and Reset PIN via OTP
    const bosAlerts = [];
    const bosCtx = makeBrowserEnv({ fetch: makeWorkerFetch('10.1.1.1') });
    bosCtx.alert = (m) => bosAlerts.push(String(m));
    bosCtx.confirm = () => true;
    loadScript(bosCtx, 'license.js');
    loadScript(bosCtx, 'bahasa-core.js');
    loadScript(bosCtx, 'offline.js');
    loadScript(bosCtx, 'otp.js');
    bosCtx.setKodeWarung(KODE);
    bosCtx.kmSetShopToken(KODE, 'bos', bosToken);
    loadBootedModule(bosCtx, 'bos.js');
    await bosCtx.loadAll();
    vm.runInContext(`tanggalDipilih = tanggalJakartaHariIni();`, bosCtx);
    bosCtx.hitungOmset();
    const omsetBos = vm.runInContext(`laporanTerakhir.omset`, bosCtx);
    assert.strictEqual(omsetBos, 30);

    // --- L7: Backup D1 -> R2 (.sql.gz + manifest) with live flow data ---
    const bak = await runBackup(env, { now: '2026-12-16T19:00:00.000Z', pollIntervalMs: 0 });
    assert.strictEqual(bak.ok, true);
    assert.strictEqual(bak.counts.orders, 1);
    assert.strictEqual(bak.counts.licenses, 1);
    assert.strictEqual(bak.counts.menus, 1);

    // --- L9: Reset PIN via OTP ---
    await bosCtx.OTP.kirimOTP('bos@warungku.app');
    const resetCode = env.DB._tables.otp_codes[0].code;
    bosCtx.document.getElementById = (id) => {
      const m = {
        otpLupaPin: { value: resetCode },
        pinBaruLupa: { value: '5678' },
        emailLupaPin: { value: 'bos@warungku.app' },
        boxLupaPin: { classList: { add() {}, remove() {}, toggle() {} } },
        inputPin: { value: '' },
      };
      return m[id] || {
        innerText: '', innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
        style: {}, className: '', classList: { add() {}, remove() {}, toggle() {} },
      };
    };
    const bosToasts = [];
    bosCtx.tampilFeedbackBos = (tipe, msg) => bosToasts.push({ tipe, msg: String(msg) });
    await bosCtx.resetPinLupa();
    assert.deepStrictEqual(bosToasts.pop(), { tipe: 'success', msg: bosCtx.T('bos_pin_reset_ok') });
    assert.strictEqual(env.DB._tables.otp_codes.length, 0);
    const resetLicRow = env.DB._tables.licenses.find((l) => l.kode_warung === KODE);
    assert.ok(resetLicRow && resetLicRow.pin_bos.startsWith('pbkdf2_sha256$') && resetLicRow.pin_bos !== '5678');

    const oldPinLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '1234', peran: 'bos' }, { 'cf-connecting-ip': '10.1.1.9' });
    assert.strictEqual(oldPinLogin.status, 401);
    const newPinLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '5678', peran: 'bos' }, { 'cf-connecting-ip': '10.1.1.10' });
    assert.strictEqual(newPinLogin.status, 200);
  } finally {
    global.fetch = prevFetch;
  }
}

async function testAdminMaxMasalah4() {
  const FIXED_NOW_MS = Date.parse('2026-12-15T06:00:00.000Z');
  const RealDate = globalThis.Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [FIXED_NOW_MS]));
    }
    static now() { return FIXED_NOW_MS; }
    static parse(s) { return RealDate.parse(s); }
    static UTC(...args) { return RealDate.UTC(...args); }
  }
  globalThis.Date = FixedDate;
  try {
  const { default: worker, formatYmdInTz } = await getWorkerMod();
  const addDaysStr = (baseYmd, days) => {
    const [y, m, d] = baseYmd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  };
  const todayJkt = formatYmdInTz(new Date(), 'Asia/Jakarta');
  const bulanIni = todayJkt.slice(0, 7);
  const exp1 = addDaysStr(todayJkt, 1);
  const exp3 = addDaysStr(todayJkt, 3);
  const exp7 = addDaysStr(todayJkt, 7);
  const exp60 = addDaysStr(todayJkt, 60);
  const nowIso = todayJkt + 'T08:00:00.000Z';

  const sampleProof = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  const env = makeMockWorkerEnv({
    ADMIN_PASSWORD: 'admin-m4-password',
    tables: {
      licenses: [
        { id: 'l_60', kode_warung: 'KM-60H-1', nama_warung: 'Warung Santai', email_pembeli: 'santai@test.com', aktif: 1, sampai_tanggal: exp60, tier: 'RM 59', periode: 'bulanan', max_kasir: 2, max_pelayan: 3, max_dapur: 3, max_staf_dapur: 3, max_meja: 30, max_menu: 300, katalog: 1 },
        { id: 'l_7', kode_warung: 'KM-07H-1', nama_warung: 'Warung Tujuh', email_pembeli: 'tujuh@test.com', aktif: 1, sampai_tanggal: exp7, tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_3', kode_warung: 'KM-03H-1', nama_warung: 'Warung Tiga', email_pembeli: 'tiga@test.com', aktif: 1, sampai_tanggal: exp3, tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_1', kode_warung: 'KM-01H-1', nama_warung: 'Warung Satu', email_pembeli: 'satu@test.com', aktif: 1, sampai_tanggal: exp1, tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
      ],
      pengaturan: [
        { id: 'pg_1', kedai: 'KM-01H-1', nama_warung: 'Warung Satu', no_wa: '081234567890' },
        { id: 'pg_60', kedai: 'KM-60H-1', nama_warung: 'Warung Santai', no_wa: '089988776655' },
      ],
      perpanjang_requests: [
        { id: 'pr_paid', kode_warung: 'KM-60H-1', email_pembeli: 'santai@test.com', paket: 'RM 59 Bulanan', tambah_hari: 30, status: 'Aktif', tanggal_bayar: todayJkt, created_at: nowIso, updated_at: nowIso },
        { id: 'pr_wait', kode_warung: 'KM-01H-1', email_pembeli: 'satu@test.com', paket: 'RM 29 Bulanan', tambah_hari: 30, status: 'Menunggu Verifikasi', tanggal_bayar: todayJkt, created_at: nowIso, updated_at: nowIso },
      ],
      addon_requests: [
        { id: 'ad_paid', kode_warung: 'KM-60H-1', email_pembeli: 'santai@test.com', jenis_addon: 'laporan', paket: 'Laporan Lengkap', jumlah_lama: 0, jumlah_baru: 1, status: 'Aktif', tanggal_bayar: todayJkt, created_at: nowIso, updated_at: nowIso },
      ],
      settings: [
        {
          id: 'pm_1',
          key: 'pay_meta_perpanjang_pr_paid',
          value: JSON.stringify({
            reqId: 'pr_paid', type: 'perpanjang', nomor_pesanan: 'KM-20261217-101', kode_warung: 'KM-60H-1',
            nama_warung: 'Warung Santai', paket: 'RM 59 Bulanan', harga_paket: 59, jumlah_dibayar: 59,
            tanggal_bayar: todayJkt, status: 'Aktif', diproses_oleh: 'Admin', diproses_pada: nowIso,
          }),
        },
        {
          id: 'pm_2',
          key: 'pay_meta_perpanjang_pr_wait',
          value: JSON.stringify({
            reqId: 'pr_wait', type: 'perpanjang', nomor_pesanan: 'KM-20261217-102', kode_warung: 'KM-01H-1',
            nama_warung: 'Warung Satu', paket: 'RM 29 Bulanan', harga_paket: 29, jumlah_dibayar: 29,
            tanggal_bayar: todayJkt, bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
          }),
        },
        {
          id: 'pm_3',
          key: 'pay_meta_addon_ad_paid',
          value: JSON.stringify({
            reqId: 'ad_paid', type: 'addon', nomor_pesanan: 'KM-20261217-103', kode_warung: 'KM-60H-1',
            nama_warung: 'Warung Santai', paket: 'Laporan Lengkap', harga_paket: 10, jumlah_dibayar: 10,
            tanggal_bayar: todayJkt, status: 'Aktif', diproses_oleh: 'Admin', diproses_pada: nowIso,
          }),
        },
        {
          id: 'set_ad_60',
          key: 'addons_KM-60H-1',
          value: JSON.stringify({ laporan: true }),
        },
      ],
    },
  });

  const login = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'admin-m4-password' });
  assert.strictEqual(login.status, 200);
  const hdr = { Authorization: 'Bearer ' + login.body.token };

  // 1 & 7. Overview ringkasan + urutan pengingat otomatis (1 hari -> 3 hari -> 7 hari -> lainnya)
  const ov = await callWorker(worker, env, '/api/admin/overview?bulan=' + bulanIni, 'GET', null, hdr);
  assert.strictEqual(ov.status, 200);
  assert.strictEqual(ov.body.summary.totalTokoAktif, 4);
  assert.strictEqual(ov.body.summary.totalMenungguVerifikasi, 1);
  assert.strictEqual(ov.body.summary.totalMauHabis7Hari, 3);
  assert.strictEqual(ov.body.summary.pemasukanBulanIni, 69);
  assert.deepStrictEqual(
    ov.body.reminders.map((r) => [r.kode_warung, r.reminder_level]),
    [['KM-01H-1', '1 hari'], ['KM-03H-1', '3 hari'], ['KM-07H-1', '7 hari']]
  );
  assert.deepStrictEqual(
    ov.body.stores.map((s) => s.kode_warung),
    ['KM-01H-1', 'KM-03H-1', 'KM-07H-1', 'KM-60H-1']
  );

  // 2. Pencarian pakai no HP, nomor pesanan, nama toko + filter Mau Habis
  const searchHp = await callWorker(worker, env, '/api/admin/overview?q=081234567890', 'GET', null, hdr);
  assert.strictEqual(searchHp.status, 200);
  assert.strictEqual(searchHp.body.stores.length, 1);
  assert.strictEqual(searchHp.body.stores[0].kode_warung, 'KM-01H-1');

  const searchOrder = await callWorker(worker, env, '/api/admin/overview?q=KM-20261217-103', 'GET', null, hdr);
  assert.strictEqual(searchOrder.status, 200);
  assert.strictEqual(searchOrder.body.stores.length, 1);
  assert.strictEqual(searchOrder.body.stores[0].kode_warung, 'KM-60H-1');

  const filterExpiring = await callWorker(worker, env, '/api/admin/overview?status=' + encodeURIComponent('Mau Habis'), 'GET', null, hdr);
  assert.strictEqual(filterExpiring.status, 200);
  assert.strictEqual(filterExpiring.body.stores.length, 3);

  const reqSearchHp = await callWorker(worker, env, '/api/admin/requests/list?type=perpanjang&status=all&q=081234567890', 'GET', null, hdr);
  assert.strictEqual(reqSearchHp.status, 200);
  assert.strictEqual(reqSearchHp.body.rows.length, 1);
  assert.strictEqual(reqSearchHp.body.rows[0].nomor_pesanan, 'KM-20261217-102');

  // 3. Detail user 1 klik
  const det = await callWorker(worker, env, '/api/admin/store/detail?kode=KM-60H-1', 'GET', null, hdr);
  assert.strictEqual(det.status, 200);
  assert.strictEqual(det.body.license.sampai_tanggal, exp60);
  assert.strictEqual(det.body.addons.fitur.katalog, true);
  assert.strictEqual(det.body.addons.fitur.laporan, true);
  assert.strictEqual(det.body.riwayat_bayaran.length, 2);
  assert.strictEqual(det.body.riwayat_perpanjang.length, 1);

  // 4. Aksi lengkap di detail user — wajib alasan + masuk log
  const missingReason = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'tambah_durasi', hari: 10, alasan: '' }, hdr);
  assert.strictEqual(missingReason.status, 400);

  const addDur = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'tambah_durasi', hari: 10, alasan: 'Bonus gangguan server' }, hdr);
  assert.strictEqual(addDur.status, 200);
  assert.strictEqual(addDur.body.license.sampai_tanggal, addDaysStr(exp3, 10));

  const cutDur = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'potong_durasi', hari: 2, alasan: 'Koreksi salah input hari' }, hdr);
  assert.strictEqual(cutDur.status, 200);
  assert.strictEqual(cutDur.body.license.sampai_tanggal, addDaysStr(exp3, 8));

  const addQuota = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'tambah_addon', jenis_addon: 'kasir', jumlah: 2, alasan: 'Tambah kasir event' }, hdr);
  assert.strictEqual(addQuota.status, 200);
  assert.strictEqual(addQuota.body.license.max_kasir, 3);

  const rmQuota = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'hapus_addon', jenis_addon: 'kasir', jumlah: 1, alasan: 'Kurangi kasir event selesai' }, hdr);
  assert.strictEqual(rmQuota.status, 200);
  assert.strictEqual(rmQuota.body.license.max_kasir, 2);

  const addFeat = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'tambah_addon', jenis_addon: 'backup', alasan: 'Aktifkan backup trial' }, hdr);
  assert.strictEqual(addFeat.status, 200);
  const rmFeat = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'hapus_addon', jenis_addon: 'backup', alasan: 'Masa promo backup selesai' }, hdr);
  assert.strictEqual(rmFeat.status, 200);

  const blk = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'blokir', alasan: 'Indikasi penyalahgunaan' }, hdr);
  assert.strictEqual(blk.status, 200);
  assert.strictEqual(blk.body.license.aktif, false);

  const unblk = await callWorker(worker, env, '/api/admin/store/action', 'POST', { kode: 'KM-03H-1', aksi: 'buka_blokir', alasan: 'Sudah klarifikasi pemilik' }, hdr);
  assert.strictEqual(unblk.status, 200);
  assert.strictEqual(unblk.body.license.aktif, true);

  // 6. Log aktivitas permanen mencatat admin, aksi, jam, alasan
  const logsRes = await callWorker(worker, env, '/api/admin/payment/logs?kode=KM-03H-1', 'GET', null, hdr);
  assert.strictEqual(logsRes.status, 200);
  assert.strictEqual(logsRes.body.immutable, true);
  assert.strictEqual(logsRes.body.rows.length, 8);
  assert.ok(logsRes.body.rows.every((l) => l.admin === 'Admin' && Boolean(l.alasan) && Boolean(l.waktu)));

  // 8. Ekspor laporan bulanan
  const repRes = await callWorker(worker, env, '/api/admin/reports/monthly?bulan=' + bulanIni, 'GET', null, hdr);
  assert.strictEqual(repRes.status, 200);
  assert.strictEqual(repRes.body.count, 2);
  assert.strictEqual(repRes.body.total_pemasukan, 69);
  } finally {
    globalThis.Date = RealDate;
  }
}

async function testIdrMasalah6() { // PERBAIKAN IDR: suite pengujian wajib 8 skenario Masalah 6
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const { default: worker } = await getWorkerMod();
  const sampleProof = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const nowIso = new Date().toISOString();
  const bulanIni = nowIso.slice(0, 7);
  const tglHariIni = nowIso.slice(0, 10);

  const env = makeMockWorkerEnv({
    ADMIN_PASSWORD: 'admin-idr-password',
    tables: {
      licenses: [
        { id: 'l_jkt', kode_warung: 'KM-JKT-01', nama_warung: 'Warung Jakarta', email_pembeli: 'jkt@test.com', aktif: 1, sampai_tanggal: '2026-12-31', tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_kl', kode_warung: 'KM-KL-01', nama_warung: 'Warung KL', email_pembeli: 'kl@test.com', aktif: 1, sampai_tanggal: '2026-12-31', tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_mks', kode_warung: 'KM-MKS-01', nama_warung: 'Warung Makassar', email_pembeli: 'mks@test.com', aktif: 1, sampai_tanggal: '2026-12-31', tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_jyp', kode_warung: 'KM-JYP-01', nama_warung: 'Warung Jayapura', email_pembeli: 'jyp@test.com', aktif: 1, sampai_tanggal: '2026-12-31', tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_brn', kode_warung: 'KM-BRN-01', nama_warung: 'Warung Brunei', email_pembeli: 'brn@test.com', aktif: 1, sampai_tanggal: '2026-12-31', tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
        { id: 'l_old', kode_warung: 'KM-OLD-01', nama_warung: 'Warung Lama', email_pembeli: 'old@test.com', aktif: 1, sampai_tanggal: '2026-12-31', tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0 },
      ],
      settings: [
        { id: 'tz_1', key: 'tz_KM-JKT-01', value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
        { id: 'tz_2', key: 'tz_KM-KL-01', value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
        { id: 'tz_3', key: 'tz_KM-MKS-01', value: JSON.stringify({ tz: 'Asia/Makassar' }) },
        { id: 'tz_4', key: 'tz_KM-JYP-01', value: JSON.stringify({ tz: 'Asia/Jayapura' }) },
        { id: 'tz_5', key: 'tz_KM-BRN-01', value: JSON.stringify({ tz: 'Asia/Brunei' }) },
        // Test 8: transaksi lama tanpa field mata_uang harus tetap MYR
        {
          id: 'pm_old_1',
          key: 'pay_meta_perpanjang_pr_old_1',
          value: JSON.stringify({
            reqId: 'pr_old_1', type: 'perpanjang', nomor_pesanan: 'KM-OLD-100',
            kode_warung: 'KM-OLD-01', nama_warung: 'Warung Lama', paket: 'RM 29 Bulanan',
            harga_paket: 29, jumlah_dibayar: 29, tanggal_bayar: tglHariIni,
            status: 'Aktif', diproses_oleh: 'Admin', diproses_pada: nowIso,
          }),
        },
      ],
      perpanjang_requests: [
        { id: 'pr_old_1', kode_warung: 'KM-OLD-01', email_pembeli: 'old@test.com', paket: 'RM 29 Bulanan', tambah_hari: 30, status: 'Aktif', tanggal_bayar: tglHariIni, created_at: nowIso, updated_at: nowIso },
      ],
    },
  });

  const adminLogin = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'admin-idr-password' });
  assert.strictEqual(adminLogin.status, 200);
  const hdr = { Authorization: 'Bearer ' + adminLogin.body.token };

  const { createShopSession: cssIdr } = await getWorkerMod();
  const bosHdrOf = async (kode) => ({ 'X-Shop-Token': await cssIdr(env, { kode_warung: kode, peran: 'bos', nama: 'BOS' }) });
  const jktHdr = await bosHdrOf('KM-JKT-01');
  const klHdr = await bosHdrOf('KM-KL-01');
  const mksHdr = await bosHdrOf('KM-MKS-01');
  const jypHdr = await bosHdrOf('KM-JYP-01');
  const brnHdr = await bosHdrOf('KM-BRN-01');
  const oldHdr = await bosHdrOf('KM-OLD-01');

  // Test 1: Toko Asia/Jakarta -> IDR, Rp 87.000, bayar 87000 diterima & tersimpan IDR
  const reqJkt = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
    kode_warung: 'KM-JKT-01', email_pembeli: 'jkt@test.com', paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
  }, jktHdr);
  assert.strictEqual(reqJkt.status, 200);
  assert.strictEqual(reqJkt.body.mata_uang, 'IDR');
  assert.strictEqual(reqJkt.body.harga_paket, 29);
  assert.strictEqual(reqJkt.body.harga_paket_tampilan, 87000);
  const jktReqId = reqJkt.body.row.id;
  const metaJktRow = env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + jktReqId);
  assert.ok(metaJktRow);
  const metaJktParsed = JSON.parse(metaJktRow.value);
  assert.strictEqual(metaJktParsed.mata_uang, 'IDR');
  assert.strictEqual(metaJktParsed.harga_paket_tampilan, 87000);

  const proofJkt = await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: jktReqId, kode_warung: 'KM-JKT-01', jumlah_dibayar: 87000, tanggal_bayar: tglHariIni, bukti_bayar: sampleProof,
  }, jktHdr);
  assert.strictEqual(proofJkt.status, 200);

  // Test 3: Admin approve IDR benar (87000) berhasil; salah (50000) ditolak dengan pesan Rp
  const reqJktWrong = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
    kode_warung: 'KM-JKT-01', email_pembeli: 'jkt@test.com', paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
  }, jktHdr);
  assert.strictEqual(reqJktWrong.status, 200);
  const jktWrongId = reqJktWrong.body.row.id;
  await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: jktWrongId, kode_warung: 'KM-JKT-01', jumlah_dibayar: 50000, tanggal_bayar: tglHariIni, bukti_bayar: sampleProof,
  }, jktHdr);
  const appJktWrong = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: jktWrongId, kode: 'KM-JKT-01', hari: 30, tier: 'RM 29', periode: 'bulanan',
  }, hdr);
  assert.strictEqual(appJktWrong.status, 400);
  assert.ok(appJktWrong.body.error.includes('Rp ') && appJktWrong.body.error.includes('87.000'));

  const appJktOk = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: jktReqId, kode: 'KM-JKT-01', hari: 30, tier: 'RM 29', periode: 'bulanan',
  }, hdr);
  assert.strictEqual(appJktOk.status, 200);

  // Test 2 & 4: Toko Asia/Kuala_Lumpur -> MYR, RM 29, bayar 29 diterima, salah ditolak dengan RM
  const reqKl = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
    kode_warung: 'KM-KL-01', email_pembeli: 'kl@test.com', paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
  }, klHdr);
  assert.strictEqual(reqKl.status, 200);
  assert.strictEqual(reqKl.body.mata_uang, 'MYR');
  assert.strictEqual(reqKl.body.harga_paket_tampilan, 29);
  const klReqId = reqKl.body.row.id;
  await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: klReqId, kode_warung: 'KM-KL-01', jumlah_dibayar: 29, tanggal_bayar: tglHariIni, bukti_bayar: sampleProof,
  }, klHdr);
  const appKlOk = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: klReqId, kode: 'KM-KL-01', hari: 30, tier: 'RM 29', periode: 'bulanan',
  }, hdr);
  assert.strictEqual(appKlOk.status, 200);

  const reqKlWrong = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
    kode_warung: 'KM-KL-01', email_pembeli: 'kl@test.com', paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
  }, klHdr);
  const klWrongId = reqKlWrong.body.row.id;
  await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'perpanjang', reqId: klWrongId, kode_warung: 'KM-KL-01', jumlah_dibayar: 15, tanggal_bayar: tglHariIni, bukti_bayar: sampleProof,
  }, klHdr);
  const appKlWrong = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', {
    reqId: klWrongId, kode: 'KM-KL-01', hari: 30, tier: 'RM 29', periode: 'bulanan',
  }, hdr);
  assert.strictEqual(appKlWrong.status, 400);
  assert.ok(appKlWrong.body.error.includes('RM '));

  // Test 5: Add-on IDR (pelayan RM 10 -> Rp 30.000)
  const reqAddonJkt = await callWorker(worker, env, '/api/addon/request', 'POST', {
    kode_warung: 'KM-JKT-01', email_pembeli: 'jkt@test.com', jenis_addon: 'pelayan', paket: 'Tambah Pelayan (Rp 30.000 / bulan)', jumlah_lama: 0, jumlah_baru: 1,
  }, jktHdr);
  assert.strictEqual(reqAddonJkt.status, 200);
  assert.strictEqual(reqAddonJkt.body.mata_uang, 'IDR');
  assert.strictEqual(reqAddonJkt.body.harga_paket, 10);
  assert.strictEqual(reqAddonJkt.body.harga_paket_tampilan, 30000);
  const addonJktId = reqAddonJkt.body.row.id;
  await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'addon', reqId: addonJktId, kode_warung: 'KM-JKT-01', jumlah_dibayar: 30000, tanggal_bayar: tglHariIni, bukti_bayar: sampleProof,
  }, jktHdr);
  const appAddonOk = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: addonJktId }, hdr);
  assert.strictEqual(appAddonOk.status, 200);

  // Test 7: Makassar & Jayapura -> IDR, Brunei & tanpa negara -> '' (aturan P1 tanpa fallback MYR diam-diam)
  const stMks = await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-MKS-01' }, mksHdr);
  assert.strictEqual(stMks.body.mata_uang, 'IDR');
  const stJyp = await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-JYP-01' }, jypHdr);
  assert.strictEqual(stJyp.body.mata_uang, 'IDR');
  const stBrn = await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-BRN-01' }, brnHdr);
  assert.strictEqual(stBrn.body.mata_uang, '');
  const stOld = await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-OLD-01' }, oldHdr);
  assert.strictEqual(stOld.body.mata_uang, '');
  // Test 8: transaksi lama tanpa field mata_uang tidak diam-diam jatuh ke MYR (aturan P1)
  assert.strictEqual(stOld.body.orders[0].mata_uang, '');
  assert.strictEqual(stOld.body.orders[0].harga_paket, 29);

  // Test 6: Overview & Laporan bulanan memisahkan MYR dan IDR + item punya mata_uang
  const ovRes = await callWorker(worker, env, '/api/admin/overview?bulan=' + bulanIni, 'GET', null, hdr);
  assert.strictEqual(ovRes.status, 200);
  assert.strictEqual(ovRes.body.summary.pemasukanBulanIniMYR, 58); // 29 (KL) + 29 (OLD)
  assert.strictEqual(ovRes.body.summary.pemasukanBulanIniIDR, 117000); // 87000 (JKT perp) + 30000 (JKT addon)

  const repRes = await callWorker(worker, env, '/api/admin/reports/monthly?bulan=' + bulanIni, 'GET', null, hdr);
  assert.strictEqual(repRes.status, 200);
  assert.strictEqual(repRes.body.total_pemasukan_myr, 58);
  assert.strictEqual(repRes.body.total_pemasukan_idr, 117000);
  assert.ok(repRes.body.items.some((i) => i.kode_warung === 'KM-JKT-01' && i.mata_uang === 'IDR'));
  assert.ok(repRes.body.items.some((i) => i.kode_warung === 'KM-KL-01' && i.mata_uang === 'MYR'));
  assert.ok(repRes.body.items.some((i) => i.kode_warung === 'KM-OLD-01' && i.mata_uang === 'MYR'));

  // Verifikasi HTML + JS client di perpanjang.html, tambahan.html, admin_perpanjang.html
  const rootDir = path.join(__dirname, '..');
  const perpanjangHtml = fs.readFileSync(path.join(rootDir, 'perpanjang.html'), 'utf8');
  const tambahanHtml = fs.readFileSync(path.join(rootDir, 'tambahan.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(rootDir, 'admin_perpanjang.html'), 'utf8');

  [29, 59, 99, 290, 590, 990].forEach((rm) => {
    assert.ok(perpanjangHtml.includes('class="harga-display" data-rm="' + rm + '"'), 'perpanjang.html harus bungkus RM ' + rm);
  });
  assert.ok(perpanjangHtml.includes('id="labelMataUangJumlah"'));
  [10, 15, 5, 25].forEach((rm) => {
    assert.ok(tambahanHtml.includes('class="harga-display" data-rm="' + rm + '"'), 'tambahan.html harus bungkus RM ' + rm);
  });
  assert.ok(tambahanHtml.includes('id="labelMataUangJumlah"'));

  // Jalankan fungsi JS dari bayar-lisensi.js + perpanjang.html di VM untuk cek konversi & updateSemuaHargaTampilan
  const bayarLisensiJs = fs.readFileSync(path.join(rootDir, 'bayar-lisensi.js'), 'utf8');
  const perpScriptMatch = perpanjangHtml.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(perpScriptMatch);
  const perpNodes = [
    { getAttribute: () => '29', textContent: '' },
    { getAttribute: () => '59', textContent: '' },
    { getAttribute: () => '99', textContent: '' },
    { getAttribute: () => '290', textContent: '' },
  ];
  const lblEl = { textContent: '' };
  const perpCtx = {
    window: { getKodeWarung: () => 'KM-JKT-01', kmSaatBahasaSiap: (fn) => fn() },
    localStorage: { getItem: (k) => (k === 'km_tz_KM-JKT-01' ? 'Asia/Jakarta' : '') },
    document: {
      getElementById: (id) => (id === 'labelMataUangJumlah' ? lblEl : { textContent: '', value: '', style: {} }),
      querySelectorAll: () => perpNodes,
    },
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, mata_uang: 'IDR', orders: [] }) }),
    Number, String, Math, JSON, Date, Promise,
  };
  vm.runInNewContext(bayarLisensiJs + '\n' + perpScriptMatch[1], perpCtx);
  await perpCtx.deteksiMataUangToko();
  perpCtx.updateSemuaHargaTampilan();
  assert.strictEqual(perpCtx.CURRENCY, 'IDR');
  assert.strictEqual(perpNodes[0].textContent, 'Rp87.000');
  assert.strictEqual(perpNodes[1].textContent, 'Rp177.000');
  assert.strictEqual(perpNodes[2].textContent, 'Rp297.000');
  assert.strictEqual(perpNodes[3].textContent, 'Rp870.000');
  assert.ok(lblEl.textContent.includes('(Rp)'));

  // Jalankan fungsi JS dari admin_perpanjang.html untuk cek fmtHargaAdmin, warning, KPI, dan CSV
  const adminScriptMatch = adminHtml.match(/<script src="license\.js(?:\?v=[\d.]+)?"><\/script>\s*<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(adminScriptMatch);
  let capturedCsv = '';
  const listEl = { innerHTML: '', addEventListener: () => {} };
  const kpiPemEl = { innerHTML: '' };
  const pesanEl = { textContent: '', className: '' };
  const adminCtx = {
    window: {},
    Blob: class { constructor(parts) { capturedCsv = parts.join(''); } },
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    document: {
      getElementById: (id) => {
        if (id === 'list') return listEl;
        if (id === 'kpiPemasukan') return kpiPemEl;
        if (id === 'pesan') return pesanEl;
        if (id === 'laporanBulan') return { value: bulanIni };
        return { textContent: '', innerHTML: '', value: '', addEventListener: () => {} };
      },
      querySelectorAll: () => [],
      createElement: () => ({ click: () => {}, set href(_) {}, set download(_) {} }),
      body: { appendChild: () => {}, removeChild: () => {} },
    },
    fetch: async (url) => {
      if (url.includes('/api/admin/requests/list')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            rows: [
              { id: 'r1', nomor_pesanan: 'KM-1', kode_warung: 'KM-JKT-01', nama_warung: 'Toko JKT', paket: 'RM 29 Bulanan', harga_paket: 29, mata_uang: 'IDR', harga_paket_tampilan: 87000, jumlah_dibayar: 87000, bukti_bayar: sampleProof, status: 'Menunggu Verifikasi' },
              { id: 'r2', nomor_pesanan: 'KM-2', kode_warung: 'KM-JKT-01', nama_warung: 'Toko JKT', paket: 'RM 29 Bulanan', harga_paket: 29, mata_uang: 'IDR', harga_paket_tampilan: 87000, jumlah_dibayar: 50000, bukti_bayar: sampleProof, status: 'Menunggu Verifikasi' },
              { id: 'r3', nomor_pesanan: 'KM-3', kode_warung: 'KM-KL-01', nama_warung: 'Toko KL', paket: 'RM 29 Bulanan', harga_paket: 29, mata_uang: 'MYR', harga_paket_tampilan: 29, jumlah_dibayar: 29, bukti_bayar: sampleProof, status: 'Menunggu Verifikasi' },
            ],
          }),
        };
      }
      if (url.includes('/api/admin/reports/monthly')) {
        return { ok: true, status: 200, json: async () => repRes.body };
      }
      if (url.includes('/api/admin/overview')) {
        return { ok: true, status: 200, json: async () => ovRes.body };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
    Number, String, Math, JSON, Date, Array, encodeURIComponent, setTimeout: () => {},
  };
  vm.runInNewContext(adminScriptMatch[1], adminCtx);
  assert.strictEqual(adminCtx.fmtHargaAdmin(87000, 'IDR'), 'Rp87.000');
  assert.strictEqual(adminCtx.fmtHargaAdmin(29, 'MYR'), 'RM 29');
  await adminCtx.loadList();
  assert.ok(listEl.innerHTML.includes('data-id="r1"') && !listEl.innerHTML.includes('disabled data-req-act="approve" data-id="r1"'));
  assert.ok(listEl.innerHTML.includes('disabled data-req-act="approve" data-id="r2"'));
  assert.ok(listEl.innerHTML.includes('Rp50.000') && listEl.innerHTML.includes('Rp87.000'));
  assert.ok(listEl.innerHTML.includes('RM 29'));
  await adminCtx.loadOverview();
  assert.ok(kpiPemEl.innerHTML.includes('RM 58') && kpiPemEl.innerHTML.includes('Rp117.000'));
  adminCtx.adminToken = 'tok';
  await adminCtx.unduhLaporanBulanan();
  assert.ok(capturedCsv.includes('"Mata Uang"') && capturedCsv.includes('"IDR"') && capturedCsv.includes('"MYR"'));
}

async function testOfflineIdUnikPruneDanCacheResilience() {
  const ctx = makeBrowserEnv();
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung('KM-OFF-1');
  ctx.kmSetShopToken('KM-OFF-1', 'kasir', 'tok_kasir_123');

  // 1. Unique ID format OFFLINE-{timestamp}-{random12}
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const id = ctx.buatOfflineOrderId();
    assert.ok(/^OFFLINE-\d+-[A-Za-z0-9]{12}$/.test(id), 'ID harus berformat OFFLINE-{ts}-{rand12}: ' + id);
    assert.ok(id.length <= 36, 'Panjang ID harus <= 36 karakter: ' + id.length);
    seen.add(id);
  }
  assert.strictEqual(seen.size, 50, 'Semua ID offline harus unik');

  // 2. pruneCacheLama removes km_cache_dapur_* and >7-day expired caches, retains <7-day caches
  const eightDaysAgo = Date.now() - (8 * 86400000);
  const oneDayAgo = Date.now() - 86400000;
  ctx.localStorage.setItem('km_cache_dapur_KM-OFF-1', JSON.stringify({ orders: [{ id: 'o1' }], at: Date.now() }));
  ctx.localStorage.setItem('km_cache_menu_KM-OFF-OLD', JSON.stringify({ menus: [], at: eightDaysAgo }));
  ctx.localStorage.setItem('km_cache_lisensi_KM-OFF-OLD', JSON.stringify({ lis: { kode_warung: 'KM-OFF-OLD' }, cachedAt: eightDaysAgo }));
  ctx.localStorage.setItem('km_cache_menu_KM-OFF-FRESH', JSON.stringify({ menus: [{ n: 'Kopi' }], at: oneDayAgo }));
  ctx.pruneCacheLama('KM-OFF-1');
  assert.strictEqual(ctx.localStorage.getItem('km_cache_dapur_KM-OFF-1'), null, 'Cache dapur harus selalu dihapus');
  assert.strictEqual(ctx.localStorage.getItem('km_cache_menu_KM-OFF-OLD'), null, 'Cache menu >7 hari harus diprune');
  assert.strictEqual(ctx.localStorage.getItem('km_cache_lisensi_KM-OFF-OLD'), null, 'Cache lisensi >7 hari harus diprune');
  assert.ok(ctx.localStorage.getItem('km_cache_menu_KM-OFF-FRESH'), 'Cache menu <7 hari harus tetap ada');

  // 3. duplicateIgnored: true removes item and marks local status 'terkirim'
  ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 1', menu: 'Nasi Goreng', qty: 2, harga: 15000, total: 30000 });
  assert.strictEqual(ctx.jumlahOffline(), 1);
  const qItem = ctx.getOfflineQueue('KM-OFF-1')[0];
  assert.ok(/^OFFLINE-\d+-[A-Za-z0-9]{12}$/.test(qItem.rowId));
  assert.strictEqual(ctx.getStatusOrderMap('KM-OFF-1')[qItem.rowId].status, 'menunggu');

  const sentCount = await ctx.syncOffline(async () => ({ ok: true, duplicateIgnored: true }));
  assert.strictEqual(sentCount, 1);
  assert.strictEqual(ctx.jumlahOffline(), 0, 'Item duplicateIgnored:true harus dihapus dari antrian');
  assert.strictEqual(ctx.getStatusOrderMap('KM-OFF-1')[qItem.rowId].status, 'terkirim');

  // 4. bersihkanSemuaCache clears caches while keeping auth token and pending offline orders
  ctx.simpanCacheMenu([{ n: 'Kopi', h: 5000 }], [{ nama: 'Meja 1' }], { kode: 'KM-OFF-1', versi_menu: 3 });
  ctx.localStorage.setItem('km_cache_kasir_KM-OFF-1', JSON.stringify({ menus: [], at: Date.now() }));
  ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 2', menu: 'Teh', qty: 1, harga: 4000, total: 4000 });
  await ctx.bersihkanSemuaCache('KM-OFF-1');
  assert.strictEqual(ctx.localStorage.getItem('km_cache_menu_KM-OFF-1'), null);
  assert.strictEqual(ctx.localStorage.getItem('km_cache_kasir_KM-OFF-1'), null);
  assert.strictEqual(ctx.kmGetShopToken('KM-OFF-1', 'kasir'), 'tok_kasir_123', 'Token sesi tidak boleh ikut terhapus');
  assert.strictEqual(ctx.jumlahOffline(), 1, 'Antrian order offline pending tidak boleh terhapus saat bersihkan cache');

  // 5. localStorage error resilience (cache mati/quota penuh tidak boleh crash)
  const badCtx = makeBrowserEnv();
  loadScript(badCtx, 'license.js');
  loadScript(badCtx, 'offline.js');
  badCtx.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  badCtx.localStorage.getItem = () => { throw new Error('SecurityError'); };
  assert.doesNotThrow(() => {
    badCtx.simpanCacheMenu([{ n: 'Bakso', h: 12000 }], [], { kode: 'KM-ERR-1', versi_menu: 1 });
    badCtx.ambilCacheMenu('KM-ERR-1');
    badCtx.simpanOrderOffline({ _type: 'create', _col: 'orders', meja: 'Meja 1', menu: 'Bakso', qty: 1 });
  });
  await badCtx.ambilCacheMenuAsync('KM-ERR-1');
  await badCtx.bersihkanSemuaCache('KM-ERR-1');
}

async function testLicenseOfflineGuardDanDisplayOnly() {
  let onlineFlag = true;
  let serverFail = false;
  const KODE = 'KM-LIC-OFF';
  const ctx = makeBrowserEnv({
    fetch: async (url) => {
      if (url.includes('/api/license/check')) {
        if (serverFail) throw new Error('Network unreachable');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            lisensi: {
              kode_warung: KODE,
              nama_warung: 'Warung Uji',
              aktif: true,
              tier: 'RM 59',
              periode: 'bulanan',
              sampai_tanggal: '2099-01-01',
            },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  Object.defineProperty(ctx.navigator, 'onLine', { get: () => onlineFlag, configurable: true });
  loadScript(ctx, 'license.js');
  ctx.setKodeWarung(KODE);

  // Online valid saves display-only cache snapshot
  const liveLis = await ctx.cekLisensi(KODE);
  assert.ok(liveLis && ctx.isLisensiAktif(liveLis));
  assert.ok(ctx.localStorage.getItem('km_cache_lisensi_' + KODE));

  // Online error NEVER falls back to cache
  serverFail = true;
  const failOnline = await ctx.cekLisensi(KODE);
  assert.strictEqual(failOnline, null, 'Saat online gagal cek server, dilarang fallback ke cache lisensi');

  // Offline returns _offlineDisplayOnly: true which isLisensiAktif rejects
  onlineFlag = false;
  const offLis = await ctx.cekLisensi(KODE);
  assert.ok(offLis, 'Offline boleh baca snapshot untuk tampilan');
  assert.strictEqual(offLis._offlineDisplayOnly, true);
  assert.strictEqual(offLis._displayOnly, true);
  assert.strictEqual(ctx.isLisensiAktif(offLis), false, 'Cache lisensi offline dilarang mengizinkan jualan/akses');

  // Expired >7 days license cache returns null
  ctx.localStorage.setItem('km_cache_lisensi_' + KODE, JSON.stringify({
    lis: { kode_warung: KODE, aktif: true, tier: 'RM 59', sampai_tanggal: '2099-01-01' },
    cachedAt: Date.now() - (8 * 86400000),
  }));
  assert.strictEqual(ctx.bacaCacheLisensiDisplayOnly(KODE), null, 'Cache lisensi >7 hari harus kadaluarsa');

  // Role boot guards reject _offlineDisplayOnly
  ctx.simpanCacheLisensi(KODE, { kode_warung: KODE, nama_warung: 'Warung Uji', aktif: true, tier: 'RM 59', sampai_tanggal: '2099-01-01' });
  for (const [scriptFile, checkFnName] of [
    ['kasir.js', 'cekLisensiKasir'],
    ['pelayan.js', 'cekLisensiPelayan'],
    ['dapur.js', 'cekLisensiDapur'],
    ['bos.js', 'cekLisensiBos'],
  ]) {
    const rCtx = makeBrowserEnv({ fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) });
    Object.defineProperty(rCtx.navigator, 'onLine', { get: () => false, configurable: true });
    rCtx.localStorage.setItem('km_kode_warung', KODE);
    rCtx.localStorage.setItem('km_cache_lisensi_' + KODE, ctx.localStorage.getItem('km_cache_lisensi_' + KODE));
    loadScript(rCtx, 'license.js');
    loadScript(rCtx, 'bahasa-core.js');
    loadScript(rCtx, 'offline.js');
    loadBootedModule(rCtx, scriptFile);
    await assert.rejects(() => rCtx[checkFnName](), /offline|tampilan/i, scriptFile + ' harus menolak akses mode offline display-only');
    assert.ok(/Mode Offline \(Tampilan Saja\)|Mod Luar Talian \(Paparan Sahaja\)/i.test(String(rCtx.document.body.innerHTML)), scriptFile + ' harus tampilkan notice Mode Offline');
  }
}

async function testDapurNoCachePolling5sBatalDanDeletedMenu() {
  const KODE = 'KM-DAP-TEST';
  const capturedIntervals = [];
  const wrap = setupApiCtx({
    tablesData: {
      dapurs: [{ $id: 'd1', nama: 'Dapur Utama' }],
      menus: [{ $id: 'm1', nama: 'Ayam Bakar', harga: 25, modal: 10, dapur: 'Dapur Utama', stok: 10, diskon: 0 }],
      mejas: [{ $id: 'mj1', nama: 'Meja 1' }],
      stafs: [{ $id: 's1', nama: 'Chef', peran: 'Dapur', dapur: 'Dapur Utama' }],
      orders: [
        { $id: 'ord_act', meja: 'Meja 1', menu: 'Ayam Bakar', qty: 1, status: 'baru', pelayan: 'Budi', $createdAt: new Date().toISOString() },
        { $id: 'ord_bat', meja: 'Meja 2', menu: 'Menu Sudah Dihapus', qty: 2, status: 'batal', pelayan: 'Budi', $createdAt: new Date().toISOString(), $updatedAt: new Date().toISOString() },
      ],
    },
  });
  wrap.ctx.setInterval = (fn, ms) => {
    capturedIntervals.push(ms);
    return { _fn: fn, ms };
  };
  wrap.ctx.clearInterval = () => {};
  wrap.ctx.localStorage.setItem('km_cache_dapur_' + KODE, JSON.stringify({ orders: [{ id: 'stale' }] }));
  wrap.ctx.localStorage.setItem('km_menu_dapur_hist_' + KODE, JSON.stringify({ 'Menu Sudah Dihapus': 'Dapur Utama' }));

  const domEls = {
    judulDapur: { innerText: '' },
    listDapurBtn: { innerHTML: '' },
    orderDapur: { innerHTML: '' },
    lockInfo: { style: {}, innerText: '' },
    statusKonek: { innerHTML: '' },
    lastUpdate: { innerText: '' },
  };
  wrap.ctx.document.getElementById = (id) => domEls[id] || null;

  loadScript(wrap.ctx, 'license.js');
  loadScript(wrap.ctx, 'bahasa-core.js');
  loadScript(wrap.ctx, 'offline.js');
  loadScript(wrap.ctx, 'subscribe.js');
  wrap.ctx.setKodeWarung(KODE);
  seedShopTokens(wrap.ctx, KODE);
  loadBootedModule(wrap.ctx, 'dapur.js');

  await wrap.ctx.loadAll(wrap.ctx.renderDapur);
  assert.strictEqual(wrap.ctx.localStorage.getItem('km_cache_dapur_' + KODE), null, 'Dapur tidak boleh cache orders');
  assert.ok(domEls.orderDapur.innerHTML.includes('is-batal') && domEls.orderDapur.innerHTML.includes('BATAL'), 'Order batal harus tampil merah');
  assert.ok(domEls.orderDapur.innerHTML.includes('Menu Sudah Dihapus') && /(Menu dihapus|Menu dipadam)/i.test(domEls.orderDapur.innerHTML), 'Order aktif/batal untuk menu yang dihapus tetap tampil di dapur asalnya');

  wrap.ctx.tutupBatalDapur('ord_bat');
  assert.ok(!domEls.orderDapur.innerHTML.includes('Menu Sudah Dihapus'), 'Tombol tutup menghilangkan kartu batal dari tampilan');

  wrap.ctx.startPush(wrap.ctx.renderDapur);
  assert.ok(!capturedIntervals.includes(5000), 'Polling dapur 5 detik lama harus sudah diganti KMSubscribe');
  assert.ok(capturedIntervals.includes(60000), 'Fallback polling 60 detik aktif jika WebSocket belum OPEN');
}

async function testKasirPelayanVersiMenuStrukDanStatusBadge() {
  const KODE = 'KM-KP-V2';
  let onlineFlag = true;
  let serverVersi = 1;
  let serverMenus = [
    { $id: 'm1', nama: 'Mie Goreng', harga: 15000, modal: 7000, dapur: 'Dapur', stok: 20, diskon: 0 },
  ];
  let serverOrders = [
    { $id: 'ord_srv_1', meja: 'Meja 1', menu: 'Mie Goreng', qty: 1, status: 'baru', harga: '15000', total: '15000', pelayan: 'Budi', $createdAt: new Date().toISOString() },
  ];

  function makeRoleEnv(scriptFile) {
    const dom = {
      statusKonek: { innerHTML: '' },
      lastUpdate: { innerText: '' },
      kasirMsg: { textContent: '', className: '' },
      kasirOrderMsg: { textContent: '', className: '' },
      pelayanOrderMsg: { textContent: '', className: '' },
      strukPrint: { innerText: '' },
      strukInfo: { innerText: '' },
      modalStruk: { style: {}, classList: { add() {}, remove() {} } },
      pilihPelayanArea: { innerHTML: '' },
      listMejaBtn: { innerHTML: '' },
      mejaDipilih: { innerText: '' },
      listMenuPelayan: { innerHTML: '' },
      listOrderPelayan: { innerHTML: '' },
      isiKeranjang: { innerHTML: '' },
      totalKeranjang: { innerText: '' },
      hematKeranjang: { innerText: '' },
      btnKirimOrder: { disabled: false, textContent: 'Kirim ke Dapur' },
      btnKirimOrderKasir: { disabled: false, textContent: 'Kirim ke Dapur' },
      pilihKasirArea: { innerHTML: '' },
      pilihBayarArea: { innerHTML: '' },
      listKasir: { innerHTML: '' },
      listMejaKasirOrder: { innerHTML: '' },
      listMenuKasirOrder: { innerHTML: '' },
      isiKeranjangKasir: { innerHTML: '' },
      totalKeranjangKasir: { innerText: '' },
    };
    const ctx = makeBrowserEnv({
      fetch: async (url) => {
        if (!onlineFlag) throw new Error('Offline');
        if (url.includes('/api/menu/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: serverMenus, versi_menu: serverVersi }) };
        if (url.includes('/api/dapur/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: [{ $id: 'd1', nama: 'Dapur' }] }) };
        if (url.includes('/api/meja/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: [{ $id: 'mj1', nama: 'Meja 1' }] }) };
        if (url.includes('/api/staf/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: [{ $id: 's1', nama: 'Budi', peran: 'Pelayan' }, { $id: 's2', nama: 'Ani', peran: 'Kasir' }] }) };
        if (url.includes('/api/order/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: serverOrders }) };
        return { ok: true, status: 200, json: async () => ({ ok: true, row: { $id: 'ok1' } }) };
      },
    });
    Object.defineProperty(ctx.navigator, 'onLine', { get: () => onlineFlag, configurable: true });
    ctx.document.getElementById = (id) => dom[id] || null;
    loadScript(ctx, 'license.js');
    loadScript(ctx, 'bahasa-core.js');
    loadScript(ctx, 'offline.js');
    ctx.setKodeWarung(KODE);
    ctx.kmSetShopToken(KODE, scriptFile === 'kasir.js' ? 'kasir' : 'pelayan', 'tok_test');
    loadBootedModule(ctx, scriptFile);
    return { ctx, dom };
  }

  // Pelayan: initial load v1, add item to cart (15000), bump server to v2 & price 20000
  const pel = makeRoleEnv('pelayan.js');
  await pel.ctx.loadAll(pel.ctx.renderPelayan);
  assert.strictEqual(pel.ctx.localStorage.getItem('km_versi_menu_' + KODE), '1');
  pel.ctx.tambahKeranjang('m1');
  const cartBefore = vm.runInContext('keranjang', pel.ctx);
  assert.strictEqual(cartBefore[0].harga, 15000);

  // Server updates menu price -> versi_menu = 2
  serverVersi = 2;
  serverMenus = [{ $id: 'm1', nama: 'Mie Goreng', harga: 20000, modal: 7000, dapur: 'Dapur', stok: 20, diskon: 0 }];
  pel.ctx.localStorage.setItem('km_cache_pelayan_' + KODE, JSON.stringify({ stale: true }));
  await pel.ctx.loadAll(pel.ctx.renderPelayan, 'menus');
  assert.strictEqual(pel.ctx.localStorage.getItem('km_versi_menu_' + KODE), '2');
  assert.strictEqual(vm.runInContext('_menuReloadLock', pel.ctx), false);
  const cartAfter = vm.runInContext('keranjang', pel.ctx);
  assert.strictEqual(cartAfter[0].harga, 15000, 'Item di keranjang harus mempertahankan harga snapshot awal');

  // Add item baru (varian berbeda / reset) -> pakai harga baru 20000
  pel.ctx.tambahKeranjang('m1', { nama: 'Jumbo', tambah: 0 });
  assert.strictEqual(cartAfter[1].harga, 20000, 'Penambahan menu baru setelah refresh harus memakai harga baru');

  // Pelayan offline status badges: Terkirim (hijau), Menunggu koneksi (kuning), Gagal (merah)
  pel.ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-111-AAAABBBBCCCC', meja: 'Meja 1', menu: 'Mie Goreng', qty: 1 });
  const qRaw = JSON.parse(pel.ctx.localStorage.getItem('km_offline_q'));
  qRaw.push({
    _qid: 'q_fail',
    rowId: 'OFFLINE-222-DDDDEEEEFFFF',
    kedai: KODE,
    retries: 5,
    lastError: 'Timeout',
    order: { _type: 'create', _col: 'orders', _rowId: 'OFFLINE-222-DDDDEEEEFFFF', meja: 'Meja 1', menu: 'Es Teh', qty: 1 },
  });
  pel.ctx.localStorage.setItem('km_offline_q', JSON.stringify(qRaw));
  pel.ctx.renderPelayan();
  assert.ok(pel.dom.listOrderPelayan.innerHTML.includes('status-badge-ok') && pel.dom.listOrderPelayan.innerHTML.includes('Terkirim'));
  assert.ok(pel.dom.listOrderPelayan.innerHTML.includes('status-badge-wait') && pel.dom.listOrderPelayan.innerHTML.includes('Menunggu koneksi'));
  assert.ok(pel.dom.listOrderPelayan.innerHTML.includes('status-badge-err') && pel.dom.listOrderPelayan.innerHTML.includes('Gagal'));

  // Disable kirim button while sending
  let btnDisabledDuringSend = false;
  let resolveCreate;
  pel.ctx.fetch = async (url) => {
    if (url.includes('/api/order/create')) {
      btnDisabledDuringSend = pel.dom.btnKirimOrder.disabled;
      await new Promise((r) => { resolveCreate = r; });
      return { ok: true, status: 200, json: async () => ({ ok: true, row: { $id: 'o_new' } }) };
    }
    if (url.includes('/api/menu/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: serverMenus, versi_menu: serverVersi }) };
    if (url.includes('/api/order/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: serverOrders }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
  };
  vm.runInContext(`stafPelayanDipilih = 'Budi'; mejaPilih = 'Meja 1'; keranjang = [{ nama: 'Mie Goreng', harga: 20000, hAsli: 20000, diskon: 0, qty: 1, catatan: '', varian: '' }];`, pel.ctx);
  const sendP = pel.ctx.kirimOrder();
  await new Promise((r) => setTimeout(r, 10));
  assert.strictEqual(btnDisabledDuringSend, true, 'Tombol Kirim harus disabled selama proses kirim ke server');
  if (resolveCreate) resolveCreate();
  await sendP;
  assert.strictEqual(pel.dom.btnKirimOrder.disabled, false, 'Tombol Kirim aktif lagi setelah server menjawab');

  // Kasir offline receipt warning & versi_menu mismatch check
  serverVersi = 1;
  const kas = makeRoleEnv('kasir.js');
  await kas.ctx.loadAll(kas.ctx.renderKasir);
  assert.strictEqual(kas.ctx.localStorage.getItem('km_versi_menu_' + KODE), '1');
  serverVersi = 2;
  await kas.ctx.loadAll(kas.ctx.renderKasir, 'menus');
  assert.strictEqual(kas.ctx.localStorage.getItem('km_versi_menu_' + KODE), '2');

  onlineFlag = false;
  kas.ctx.lihatStruk('Meja 1');
  assert.ok(kas.dom.strukPrint.innerText.includes('! PERINGATAN OFFLINE:'), 'Struk offline wajib berisi peringatan');
  assert.ok(kas.dom.strukPrint.innerText.includes('Harga per '), 'Struk offline wajib menyertakan waktu snapshot');
  assert.ok(/Mode offline|Mod luar talian/i.test(kas.dom.strukInfo.innerText), 'Info modal struk wajib menampilkan peringatan offline');
}

async function testBosOfflineRejectDanRedButtonError() {
  const KODE = 'KM-BOS-ERR';
  let onlineFlag = false;
  const alerts = [];
  function makeBtn(label) {
    const classes = new Set(['btn-primary']);
    return {
      disabled: false,
      textContent: label,
      dataset: {},
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
    };
  }
  const inputs = {
    inDapur: { value: 'Dapur Baru', focus() {} },
    inMenuNama: { value: 'Sate Ayam', focus() {} },
    inMenuHarga: { value: '25000', focus() {} },
    inMenuModal: { value: '12000' },
    inMenuDapur: { value: 'Dapur 1' },
    inMenuStok: { value: '20' },
    inMenuDiskon: { value: '0' },
    inputTarget: { value: '500000' },
    pajakMode: { value: 'id' },
    pajakLabelCustom: { value: '' },
    pajakPersen: { value: '11' },
    servicePersen: { value: '0' },
    pajakTermasuk: { checked: false },
    pajakServiceDineOnly: { checked: false },
    inSelfOrder: { value: '1' },
    statusKonek: { innerHTML: '' },
    lastUpdate: { innerText: '' },
    bosContent: { classList: { contains: () => false } },
  };
  const ctx = makeBrowserEnv({
    fetch: async () => ({ ok: false, status: 503, json: async () => ({ ok: false, error: 'Offline' }) }),
  });
  Object.defineProperty(ctx.navigator, 'onLine', { get: () => onlineFlag, configurable: true });
  ctx.alert = (m) => alerts.push(String(m));
  ctx.confirm = () => true;
  ctx.document.getElementById = (id) => inputs[id] || null;
  ctx.document.querySelector = (sel) => (sel === 'input[name="inMenuCaraStok"]:checked' ? { value: 'porsi' } : null);
  loadScript(ctx, 'license.js');
  loadScript(ctx, 'bahasa-core.js');
  loadScript(ctx, 'offline.js');
  ctx.setKodeWarung(KODE);
  ctx.kmSetShopToken(KODE, 'bos', 'tok_bos');
  ctx.localStorage.setItem('km_tier_' + KODE, 'RM 99');
  loadBootedModule(ctx, 'bos.js');
  loadBootedModule(ctx, 'bos-katalog.js');
  await new Promise((r) => setTimeout(r, 10));

  vm.runInContext(`
    db.dapurs = [{ id: 'd1', nama: 'Dapur 1' }];
    db.menus = [{ id: 'm1', n: 'Nasi', h: 5000, modal: 2000, d: 'Dapur 1', stok: 10, diskon: 0 }];
    LISENSI = { kode_warung: '${KODE}', aktif: true, tier: 'RM 99', sampai_tanggal: '2099-01-01' };
    JATAH = { maxDapur: 5, maxPelayan: 10, maxKasir: 5, maxStafDapur: 5, maxMeja: 999999, maxMenu: 999999, katalog: 1 };
  `, ctx);

  // CRUD offline MUST reject and NEVER enqueue into km_offline_q
  await assert.rejects(() => ctx.addDoc('menus', { nama: 'Teh' }), /koneksi|online/i);
  await assert.rejects(() => ctx.delDoc('menus', 'm1'), /koneksi|online/i);
  await assert.rejects(() => ctx.updDoc('menus', 'm1', { harga: 6000 }), /koneksi|online/i);
  assert.strictEqual(ctx.jumlahOffline(), 0, 'CRUD Pemilik tidak boleh masuk antrian offline');

  // Button turns red (btn-save-err) when tambah('menus') fails offline
  const btnMenu = makeBtn('Tambah Menu');
  await ctx.tambah('menus', btnMenu);
  assert.strictEqual(btnMenu.classList.contains('btn-save-err'), true, 'Tombol tambah menu harus merah saat offline');
  assert.ok(btnMenu.textContent.includes(ctx.T('bos_belum_tersimpan')), 'Teks tombol harus info Belum tersimpan');
  assert.strictEqual(ctx.jumlahOffline(), 0);
  assert.ok(!alerts.some((a) => /berhasil/i.test(a)), 'Tidak boleh ada alert sukses saat offline');

  // Button turns red when simpanTarget / simpanPajakBos fails offline
  const btnTarget = makeBtn('Simpan');
  await ctx.simpanTarget(btnTarget);
  assert.strictEqual(btnTarget.classList.contains('btn-save-err'), true);
  const btnPajak = makeBtn('Simpan Pengaturan Pajak');
  await ctx.simpanPajakBos(btnPajak);
  assert.strictEqual(btnPajak.classList.contains('btn-save-err'), true);

  // bos-katalog.js offline throws, turns button red, and does not save km_self_order
  const btnKatalog = makeBtn('Simpan Pengaturan Menu Digital');
  await assert.rejects(() => ctx.simpanPengaturanKatalog(btnKatalog), /koneksi|online|sambungan|talian|connection/i);
  assert.strictEqual(btnKatalog.classList.contains('btn-save-err'), true);
  assert.strictEqual(ctx.localStorage.getItem('km_self_order_' + KODE), null);
}

async function testCacheLapis2DanLapis3DanVersiMenuPerToko() {
  const { default: worker, hashPin } = await getWorkerMod();

  // 1. Verify Lapis 2 static/CDN headers in _headers and server.js
  const headersConf = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8');
  const serverCode = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.ok(/\/api\/\*[\s\S]*?Cache-Control:\s*no-store/i.test(headersConf), '_headers wajib set no-store untuk /api/*');
  assert.ok(/\/sw\.js[\s\S]*?Cache-Control:\s*[^\n]*no-cache[^\n]*max-age=0[^\n]*must-revalidate/i.test(headersConf), '_headers wajib set no-cache, max-age=0, must-revalidate untuk /sw.js');
  assert.ok(/(?:^|\n)\/\r?\n\s*Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(headersConf), '_headers wajib set max-age=0, must-revalidate untuk /');
  assert.ok(/\/\*\.html[\s\S]*?Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(headersConf), '_headers wajib set max-age=0, must-revalidate untuk HTML');
  assert.ok(/\/\*\.js[\s\S]*?Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(headersConf), '_headers wajib set max-age=0, must-revalidate untuk JS');
  assert.ok(/\/\*\.css[\s\S]*?Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/i.test(headersConf), '_headers wajib set max-age=0, must-revalidate untuk CSS');
  assert.ok(!/\/\*\.js\r?\n\s*Cache-Control:[^\n]*max-age=86400/i.test(headersConf), '_headers tidak boleh lagi cache JS selama 86400 detik');
  assert.ok(!/\/\*\.css\r?\n\s*Cache-Control:[^\n]*max-age=86400/i.test(headersConf), '_headers tidak boleh lagi cache CSS selama 86400 detik');
  assert.ok(serverCode.includes("no-store, no-cache, must-revalidate") && serverCode.includes("max-age=86400") && serverCode.includes("max-age=300"));

  // 2. Two-shop versi_menu isolation + Lapis 3 memory cache + no-store on /api/
  let d1Count = 0;
  const baseEnv = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lA', kode_warung: 'KM-TOKO-A', nama_warung: 'Toko A', email_pembeli: 'a@test.com', aktif: 1, tier: 'RM 99', sampai_tanggal: '2099-01-01', pin_bos: await hashPin('1234') },
        { id: 'lB', kode_warung: 'KM-TOKO-B', nama_warung: 'Toko B', email_pembeli: 'b@test.com', aktif: 1, tier: 'RM 99', sampai_tanggal: '2099-01-01', pin_bos: await hashPin('5678') },
      ],
      settings: [
        { id: 'tzA', key: 'tz_KM-TOKO-A', value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
      ],
      pengaturan: [
        { id: 'pgA', kedai: 'KM-TOKO-A', nama_warung: 'Toko A', status_buka: 'Buka', katalog_aktif: 1 },
      ],
    },
  });
  const origPrepare = baseEnv.DB.prepare.bind(baseEnv.DB);
  let trackedQueries = [];
  baseEnv.DB.prepare = (sql) => {
    const stmt = origPrepare(sql);
    const wrapExec = (boundArgs) => ({
      async all() { d1Count++; trackedQueries.push(sql); return stmt.bind(...boundArgs).all(); },
      async first() { d1Count++; trackedQueries.push(sql); return stmt.bind(...boundArgs).first(); },
      async run() { d1Count++; trackedQueries.push(sql); return stmt.bind(...boundArgs).run(); },
    });
    return {
      bind: (...args) => wrapExec(args),
      all: () => wrapExec([]).all(),
      first: () => wrapExec([]).first(),
      run: () => wrapExec([]).run(),
    };
  };

  // Login both shops
  const loginA = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-TOKO-A', pin: '1234', peran: 'bos' });
  const loginB = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-TOKO-B', pin: '5678', peran: 'bos' });
  assert.strictEqual(loginA.status, 200);
  assert.strictEqual(loginB.status, 200);
  const hdrA = { 'X-Shop-Token': loginA.body.token };
  const hdrB = { 'X-Shop-Token': loginB.body.token };

  // Verify Cache-Control: no-store header on /api/* responses
  assert.ok(String(loginA.headers.get('cache-control') || '').includes('no-store'), 'Semua respons /api/* wajib Cache-Control: no-store');

  // Initial versi_menu on both shops = 1
  const listA1 = await callWorker(worker, baseEnv, '/api/menu/list', 'POST', { kode_warung: 'KM-TOKO-A' }, hdrA);
  const listB1 = await callWorker(worker, baseEnv, '/api/menu/list', 'POST', { kode_warung: 'KM-TOKO-B' }, hdrB);
  assert.strictEqual(listA1.body.versi_menu, 1);
  assert.strictEqual(listB1.body.versi_menu, 1);

  // Create menu on Toko A -> Toko A becomes v2, Toko B stays v1
  const createA = await callWorker(worker, baseEnv, '/api/menu/create', 'POST', {
    kode_warung: 'KM-TOKO-A',
    rowId: 'mn_A_1',
    data: { nama: 'Soto', harga: 12000, modal: 5000, dapur: 'Dapur', stok: 10, diskon: 0, cara_stok: 'porsi' },
  }, hdrA);
  assert.strictEqual(createA.body.versi_menu, 2);

  // Duplicate create on Toko A must NOT bump versi_menu
  const dupA = await callWorker(worker, baseEnv, '/api/menu/create', 'POST', {
    kode_warung: 'KM-TOKO-A',
    rowId: 'mn_A_1',
    data: { nama: 'Soto', harga: 12000, modal: 5000, dapur: 'Dapur', stok: 10, diskon: 0, cara_stok: 'porsi' },
  }, hdrA);
  assert.strictEqual(dupA.body.duplicateIgnored, true);
  assert.strictEqual(dupA.body.versi_menu, 2, 'Duplicate create tidak boleh menaikkan versi_menu');

  // Update menu on Toko A -> v3
  const updA = await callWorker(worker, baseEnv, '/api/menu/update', 'POST', {
    kode_warung: 'KM-TOKO-A',
    id: 'mn_A_1',
    data: { harga: 15000 },
  }, hdrA);
  assert.strictEqual(updA.body.versi_menu, 3);

  // Delete menu on Toko A -> v4
  const delA = await callWorker(worker, baseEnv, '/api/menu/delete', 'POST', {
    kode_warung: 'KM-TOKO-A',
    id: 'mn_A_1',
  }, hdrA);
  assert.strictEqual(delA.body.versi_menu, 4);

  // Verify Toko B remained untouched at versi_menu = 1
  const listB2 = await callWorker(worker, baseEnv, '/api/menu/list', 'POST', { kode_warung: 'KM-TOKO-B' }, hdrB);
  assert.strictEqual(listB2.body.versi_menu, 1, 'Toko B tidak boleh ikut naik versi_menu saat Toko A berubah');

  // Lapis 3 cache hit & invalidation checks:
  // 1) /api/license/check hits memory cache on second request
  d1Count = 0;
  await callWorker(worker, baseEnv, '/api/license/check', 'POST', { kode_warung: 'KM-TOKO-A' });
  const firstLicHits = d1Count;
  d1Count = 0;
  await callWorker(worker, baseEnv, '/api/license/check', 'POST', { kode_warung: 'KM-TOKO-A' });
  assert.ok(d1Count < firstLicHits, 'Lapis 3 license display cache harus mengurangi query D1 pada hit ke-2');

  // 2) /api/pengaturan/get caches pengaturan & invalidates immediately on /api/pengaturan/save
  d1Count = 0;
  const kat1 = await callWorker(worker, baseEnv, '/api/pengaturan/get', 'POST', { kode_warung: 'KM-TOKO-A', source: 'katalog' });
  assert.strictEqual(kat1.body.row.nama_warung, 'Toko A');
  const firstKatHits = d1Count;
  d1Count = 0;
  const kat2 = await callWorker(worker, baseEnv, '/api/pengaturan/get', 'POST', { kode_warung: 'KM-TOKO-A', source: 'katalog' });
  assert.ok(d1Count < firstKatHits && kat2.body.cacheHit === true, 'Lapis 3 katalog cache harus hit memory pada pemanggilan berulang');

  await callWorker(worker, baseEnv, '/api/pengaturan/save', 'POST', {
    kode_warung: 'KM-TOKO-A',
    id: 'pgA',
    data: { kedai: 'KM-TOKO-A', nama_warung: 'Toko A Baru', status_buka: 'Buka', katalog_aktif: true },
  }, hdrA);
  const katAfterSave = await callWorker(worker, baseEnv, '/api/pengaturan/get', 'POST', { kode_warung: 'KM-TOKO-A', source: 'katalog' });
  assert.strictEqual(katAfterSave.body.row.nama_warung, 'Toko A Baru', 'Mutasi pengaturan harus langsung menginvalidasi cache Lapis 3');

  // 3) Forbidden endpoints (login-pin & order/list) ALWAYS query D1 directly
  trackedQueries = [];
  const loginA2 = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-TOKO-A', pin: '1234', peran: 'bos' });
  assert.strictEqual(loginA2.status, 200);
  assert.ok(trackedQueries.some((q) => /FROM\s+licenses/i.test(q)), 'Login PIN wajib baca D1 langsung');
  trackedQueries = [];
  const ordListRes = await callWorker(worker, baseEnv, '/api/order/list', 'POST', { kode_warung: 'KM-TOKO-A' }, { 'X-Shop-Token': loginA2.body.token });
  assert.strictEqual(ordListRes.status, 200);
  assert.ok(trackedQueries.some((q) => /FROM\s+orders/i.test(q)), 'Order list wajib baca D1 langsung tanpa memory cache');
}

async function testServerSubscribeKedaiRoomLangkah2() {
  const { default: worker, KedaiRoom, hashPin } = await getWorkerMod();
  assert.strictEqual(typeof KedaiRoom, 'function', 'worker.mjs wajib export class KedaiRoom');

  // 1. Static checks: Hibernation API + wrangler.toml migration new_sqlite_classes
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker.mjs'), 'utf8');
  const realtimeSrc = fs.readFileSync(path.join(ROOT, 'worker/realtime.mjs'), 'utf8');
  const wranglerSrc = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  const wsCombinedSrc = workerSrc + realtimeSrc;
  assert.ok(wsCombinedSrc.includes('state.acceptWebSocket(') || wsCombinedSrc.includes('this.state.acceptWebSocket('), 'Wajib pakai acceptWebSocket Hibernation API');
  assert.ok(!/\b(?:ws|server)\.accept\s*\(/.test(workerSrc) && !/\b(?:ws|server)\.accept\s*\(/.test(realtimeSrc), 'Dilarang memakai ws.accept() / server.accept() biasa');
  assert.ok(wsCombinedSrc.includes('setWebSocketAutoResponse') && wsCombinedSrc.includes("WebSocketRequestResponsePair('ping', 'pong')"), 'Wajib setWebSocketAutoResponse ping -> pong');
  assert.ok(/\[\[durable_objects\.bindings\]\][\s\S]*name\s*=\s*"KEDAI_ROOM"[\s\S]*class_name\s*=\s*"KedaiRoom"/.test(wranglerSrc), 'wrangler.toml wajib bind KEDAI_ROOM -> KedaiRoom');
  assert.ok(/\[\[migrations\]\][\s\S]*tag\s*=\s*"v\d+"[\s\S]*new_sqlite_classes\s*=\s*\[\s*"KedaiRoom"\s*\]/.test(wranglerSrc), 'wrangler.toml wajib migration new_sqlite_classes = ["KedaiRoom"]');

  // 2. Patch WebSocket globals & Response(101) temporarily for Node runtime
  const OrigResponse = globalThis.Response;
  const OrigWebSocketPair = globalThis.WebSocketPair;
  const OrigPair = globalThis.WebSocketRequestResponsePair;

  class MockWsEndpoint {
    constructor(side) {
      this.side = side;
      this.sent = [];
      this.closed = null;
      this._att = null;
    }
    send(msg) { this.sent.push(String(msg)); }
    close(code, reason) { this.closed = { code, reason: String(reason || '') }; }
    serializeAttachment(v) { this._att = JSON.parse(JSON.stringify(v)); }
    deserializeAttachment() { return this._att ? JSON.parse(JSON.stringify(this._att)) : null; }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const client = new MockWsEndpoint('client');
      const server = new MockWsEndpoint('server');
      server._peer = client;
      client._peer = server;
      // server.send delivers to client side for inspection
      server.send = (msg) => { server.sent.push(String(msg)); client.sent.push(String(msg)); };
      return { 0: client, 1: server };
    }
  };
  globalThis.WebSocketRequestResponsePair = class {
    constructor(req, res) { this.request = req; this.response = res; }
  };
  globalThis.Response = class extends OrigResponse {
    constructor(body, init = {}) {
      if (init && init.status === 101) {
        return {
          status: 101,
          ok: false,
          headers: new Headers(init.headers || {}),
          webSocket: init.webSocket,
          async text() { return ''; },
          async json() { return {}; },
        };
      }
      return new OrigResponse(body, init);
    }
  };

  try {
    // Persistent storage per DO id (survives DO instance restart)
    const doStorages = new Map();
    const doSockets = new Map();
    const doInstances = new Map();

    function getDoState(roomKey) {
      if (!doStorages.has(roomKey)) doStorages.set(roomKey, new Map());
      if (!doSockets.has(roomKey)) doSockets.set(roomKey, []);
      const kvMap = doStorages.get(roomKey);
      const sockList = doSockets.get(roomKey);
      const tagsMap = new WeakMap();
      let autoResp = null;
      return {
        storage: {
          async get(k) { await Promise.resolve(); return kvMap.has(k) ? kvMap.get(k) : undefined; },
          async put(k, v) { await Promise.resolve(); kvMap.set(k, v); },
        },
        acceptWebSocket(ws, tags = []) {
          sockList.push(ws);
          tagsMap.set(ws, [...tags]);
        },
        getTags(ws) { return tagsMap.get(ws) || []; },
        getWebSockets() { return sockList.filter((s) => !s.closed); },
        setWebSocketAutoResponse(pair) { autoResp = pair; },
        getWebSocketAutoResponse() { return autoResp; },
        blockConcurrencyWhile(fn) { return Promise.resolve().then(fn); },
      };
    }

    const baseEnv = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_sec_test',
      tables: {
        licenses: [
          { id: 'licA', kode_warung: 'KM-WS-A', nama_warung: 'Kedai WS A', email_pembeli: 'a@test.com', aktif: 1, tier: 'RM 99', sampai_tanggal: '2099-01-01', pin_bos: await hashPin('1234'), katalog: 1 },
          { id: 'licB', kode_warung: 'KM-WS-B', nama_warung: 'Kedai WS B', email_pembeli: 'b@test.com', aktif: 1, tier: 'RM 99', sampai_tanggal: '2099-01-01', pin_bos: await hashPin('5678'), katalog: 1 },
        ],
        stafs: [
          { id: 'sA_kas', kedai: 'KM-WS-A', nama: 'Ani', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
          { id: 'sA_dap', kedai: 'KM-WS-A', nama: 'Chef A', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur 1' },
          { id: 'sA_pel', kedai: 'KM-WS-A', nama: 'Budi', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
          { id: 'sB_dap', kedai: 'KM-WS-B', nama: 'Chef B', peran: 'Dapur', pin: await hashPin('4444'), dapur: 'Dapur B' },
        ],
        menus: [
          { id: 'm_ws_ng', kedai: 'KM-WS-A', nama: 'Nasi Goreng', harga: 15000, modal: 7000, dapur: 'Dapur 1', stok: 50, diskon: 0 },
          { id: 'm_ws_ek', kedai: 'KM-WS-A', nama: 'Es Kopi', harga: 10000, modal: 4000, dapur: 'Dapur 1', stok: 50, diskon: 0 },
          { id: 'm_ws_bk', kedai: 'KM-WS-A', nama: 'Bakmi', harga: 12000, modal: 5000, dapur: 'Dapur 1', stok: 50, diskon: 0 },
        ],
        orders: [
          { id: 'ord_wh_1', kedai: 'KM-WS-A', meja: 'Meja 9', menu: 'Teh Tarik', menu_id: 'm_ws_ek', qty: 1, status: 'tunggu', harga: '5000', total: '5000', items: '{"pay":"BELUM"}' },
        ],
        settings: [
          { key: 'negara_KM-WS-A', value: '{"negara":"ID"}' },
        ],
      },
    });
    baseEnv.KEDAI_ROOM = {
      idFromName(name) { return 'room:' + String(name); },
      get(id) {
        const key = String(id);
        if (!doInstances.has(key)) {
          const st = getDoState(key);
          doInstances.set(key, { inst: new KedaiRoom(st, baseEnv), state: st });
        }
        return {
          fetch(reqOrUrl, init) {
            const req = reqOrUrl instanceof Request ? reqOrUrl : new Request(reqOrUrl, init);
            return doInstances.get(key).inst.fetch(req);
          },
        };
      },
    };

    const waitBg = [];
    const mockCtx = { waitUntil(p) { waitBg.push(Promise.resolve(p)); } };
    async function flushBg() {
      while (waitBg.length) {
        const batch = waitBg.splice(0, waitBg.length);
        await Promise.all(batch);
      }
    }

    // Login tokens
    const loginBosA = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-WS-A', pin: '1234', peran: 'bos' });
    const loginKasA = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-WS-A', pin: '2222', peran: 'kasir' });
    const loginDapA = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-WS-A', pin: '3333', peran: 'dapur' });
    const loginPelA = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-WS-A', pin: '1111', peran: 'pelayan' });
    const loginDapB = await callWorker(worker, baseEnv, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-WS-B', pin: '4444', peran: 'dapur' });

    const tokBosA = loginBosA.body.token;
    const tokKasA = loginKasA.body.token;
    const tokDapA = loginDapA.body.token;
    const tokPelA = loginPelA.body.token;
    const tokDapB = loginDapB.body.token;

    // 3. Auth & Upgrade validation on POST /api/subscribe-ticket & GET /api/subscribe
    const mintTicket = async (kode, token) => {
      const r = await callWorker(worker, baseEnv, '/api/subscribe-ticket', 'POST', { kode_warung: kode }, {
        Authorization: 'Bearer ' + token,
        'X-Shop-Token': token,
      });
      return r;
    };

    const noTokRes = await callWorker(worker, baseEnv, '/api/subscribe?kode=KM-WS-A', 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(noTokRes.status, 401, 'Tanpa ticket harus ditolak 401 sebelum upgrade');

    const badTokRes = await callWorker(worker, baseEnv, '/api/subscribe?kode=KM-WS-A&ticket=salah_ticket', 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(badTokRes.status, 401, 'Ticket salah harus ditolak 401 sebelum upgrade');

    const queryTokRejected = await callWorker(worker, baseEnv, '/api/subscribe?kode=KM-WS-A&token=' + encodeURIComponent(tokKasA), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(queryTokRejected.status, 401, 'Param token di URL wajib ditolak 401');

    const crossTicketReq = await mintTicket('KM-WS-B', tokKasA);
    assert.strictEqual(crossTicketReq.status, 403, 'Token kedai A minta tiket untuk kedai B harus ditolak 403');

    const tktCross = await mintTicket('KM-WS-A', tokKasA);
    assert.strictEqual(tktCross.status, 200);
    const crossShopRes = await callWorker(worker, baseEnv, '/api/subscribe?kode=KM-WS-B&ticket=' + encodeURIComponent(tktCross.body.ticket), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(crossShopRes.status, 403, 'Ticket kedai A subscribe room kedai B harus ditolak 403');

    const tktNonUpd = await mintTicket('KM-WS-A', tokKasA);
    const nonUpgradeRes = await callWorker(worker, baseEnv, '/api/subscribe?kode=KM-WS-A&ticket=' + encodeURIComponent(tktNonUpd.body.ticket), 'GET');
    assert.strictEqual(nonUpgradeRes.status, 426, 'Request bukan Upgrade websocket harus ditolak 426');

    const noBindingEnv = { ...baseEnv, KEDAI_ROOM: undefined };
    const tktNoBind = await mintTicket('KM-WS-A', tokKasA);
    const noBindingRes = await callWorker(worker, noBindingEnv, '/api/subscribe?kode=KM-WS-A&ticket=' + encodeURIComponent(tktNoBind.body.ticket), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(noBindingRes.status, 503, 'Binding KEDAI_ROOM belum ada harus 503');

    // 4. Public access to internal broadcast/revoke paths MUST be rejected
    const pubInt1 = await callWorker(worker, baseEnv, '/__internal/broadcast', 'POST', { kode: 'KM-WS-A', type: 'fake', data: {} }, { 'X-Kedai-Internal': '1' });
    assert.strictEqual(pubInt1.status, 403, 'Path internal tidak boleh dipanggil dari internet publik');
    const pubInt2 = await callWorker(worker, baseEnv, '/__internal/subscribe', 'GET', null, { 'X-Kedai-Internal': '1', Upgrade: 'websocket' });
    assert.strictEqual(pubInt2.status, 403, 'Path internal subscribe tidak boleh dipanggil dari internet publik');
    const pubInt3 = await callWorker(worker, baseEnv, '/__internal/revoke', 'POST', { kode: 'KM-WS-A', peran: 'kasir', nama: 'Ani' }, { 'X-Kedai-Internal': '1' });
    assert.strictEqual(pubInt3.status, 403, 'Path internal revoke tidak boleh dipanggil dari internet publik');
    // Direct DO fetch without internal header also blocked
    const directDoRes = await doInstances.size ? null : await baseEnv.KEDAI_ROOM.get(baseEnv.KEDAI_ROOM.idFromName('KM-WS-A')).fetch('https://kedai-room.internal/__internal/broadcast', { method: 'POST', body: '{}' });
    if (directDoRes) assert.strictEqual(directDoRes.status, 403, 'KedaiRoom.fetch tanpa header internal harus ditolak 403');

    // 5. Connect valid clients (Bos A, Kasir A, Dapur A, Pelayan A, Dapur B) -> 101 via subscribe-ticket
    async function subscribeWs(kode, token) {
      const tktRes = await mintTicket(kode, token);
      assert.strictEqual(tktRes.status, 200, 'Mint ticket subscribe harus 200');
      assert.ok(tktRes.body.ticket, 'Response ticket wajib ada');
      const req = new Request('https://warungku.test/api/subscribe?kode=' + encodeURIComponent(kode) + '&ticket=' + encodeURIComponent(tktRes.body.ticket), {
        method: 'GET',
        headers: { Upgrade: 'websocket' },
      });
      const res = await worker.fetch(req, baseEnv, mockCtx);
      assert.strictEqual(res.status, 101, 'Ticket valid harus upgrade 101');
      assert.ok(res.webSocket, 'Response 101 wajib menyertakan webSocket');
      return res.webSocket;
    }

    const wsBosA = await subscribeWs('KM-WS-A', tokBosA);
    const wsKasA = await subscribeWs('KM-WS-A', tokKasA);
    const wsDapA = await subscribeWs('KM-WS-A', tokDapA);
    const wsPelA = await subscribeWs('KM-WS-A', tokPelA);
    const wsDapB = await subscribeWs('KM-WS-B', tokDapB);

    // Verify autoResponse ping->pong configured on KedaiRoom state
    const roomAEntry = doInstances.get('room:KM-WS-A');
    assert.ok(roomAEntry.state.getWebSocketAutoResponse() && roomAEntry.state.getWebSocketAutoResponse().request === 'ping' && roomAEntry.state.getWebSocketAutoResponse().response === 'pong');

    // 6. Kasir creates order -> Dapur A & Bos/Pelayan receive order_created, Kedai B receives nothing!
    const callWithCtx = async (p, m, b, h = {}) => {
      const req = new Request('https://warungku.test' + p, {
        method: m,
        headers: { 'cf-connecting-ip': '127.0.0.1', ...(b ? { 'Content-Type': 'application/json' } : {}), ...h },
        body: b ? JSON.stringify(b) : undefined,
      });
      const r = await worker.fetch(req, baseEnv, mockCtx);
      await flushBg();
      return { status: r.status, body: JSON.parse(await r.text()) };
    };

    const ordCreateRes = await callWithCtx('/api/order/create', 'POST', {
      kode_warung: 'KM-WS-A',
      rowId: 'ord_ws_1',
      data: { meja: 'Meja 3', menu: 'Nasi Goreng', menu_id: 'm_ws_ng', qty: 2, harga: '15000', total: '30000' },
    }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(ordCreateRes.status, 200);
    assert.strictEqual(wsDapA.sent.length, 1);
    const ev1 = JSON.parse(wsDapA.sent[0]);
    assert.strictEqual(ev1.type, 'order_created');
    assert.strictEqual(ev1.seq, 1);
    assert.ok(typeof ev1.ts === 'number' && ev1.data && ev1.data.id === 'ord_ws_1');
    assert.strictEqual(wsDapB.sent.length, 0, 'Kedai B dilarang menerima broadcast Kedai A');

    // 7. Katalog order (source:'katalog', status 'tunggu') broadcasts order_created to Kedai A
    const katOrdRes = await callWithCtx('/api/order/create', 'POST', {
      kode_warung: 'KM-WS-A',
      source: 'katalog',
      rowId: 'ord_ws_kat_1',
      data: { meja: 'Meja 5', menu: 'Es Kopi', menu_id: 'm_ws_ek', qty: 1, harga: '10000', total: '10000' },
    });
    assert.strictEqual(katOrdRes.status, 200);
    assert.strictEqual(katOrdRes.body.row.status, 'tunggu');
    assert.strictEqual(JSON.parse(wsDapA.sent[1]).seq, 2);

    // 8. Update order status -> order_updated seq = 3
    const ordUpdRes = await callWithCtx('/api/order/update', 'POST', {
      kode_warung: 'KM-WS-A',
      id: 'ord_ws_1',
      data: { status: 'masak' },
    }, { 'X-Shop-Token': tokDapA });
    assert.strictEqual(ordUpdRes.status, 200);
    const ev3 = JSON.parse(wsKasA.sent[2]);
    assert.strictEqual(ev3.type, 'order_updated');
    assert.strictEqual(ev3.seq, 3);
    assert.strictEqual(ev3.data.status, 'masak');

    // 9. Role filtering: log_created ONLY goes to bos & kasir (NOT pelayan or dapur)
    const dapCountBeforeLog = wsDapA.sent.length;
    const pelCountBeforeLog = wsPelA.sent.length;
    const bosCountBeforeLog = wsBosA.sent.length;
    const kasCountBeforeLog = wsKasA.sent.length;
    const logRes = await callWithCtx('/api/log/create', 'POST', {
      kode_warung: 'KM-WS-A',
      rowId: 'log_ws_1',
      data: { aksi: 'TEST_LOG', detail: 'Audit cek role' },
    }, { 'X-Shop-Token': tokBosA });
    assert.strictEqual(logRes.status, 200);
    assert.strictEqual(wsBosA.sent.length, bosCountBeforeLog + 1);
    assert.strictEqual(wsKasA.sent.length, kasCountBeforeLog + 1);
    assert.strictEqual(wsDapA.sent.length, dapCountBeforeLog, 'Dapur tidak boleh menerima log_created');
    assert.strictEqual(wsPelA.sent.length, pelCountBeforeLog, 'Pelayan tidak boleh menerima log_created');
    const evLog = JSON.parse(wsBosA.sent[wsBosA.sent.length - 1]);
    assert.strictEqual(evLog.type, 'log_created');
    assert.strictEqual(evLog.seq, 4);

    // 10. Menu/Staf/Meja/Dapur/Setting/Pengaturan/Webhook broadcast payload checks
    const stafRes = await callWithCtx('/api/staf/create', 'POST', {
      kode_warung: 'KM-WS-A',
      rowId: 'stf_ws_new',
      data: { nama: 'Siti', peran: 'Pelayan', pin: '9876' },
    }, { 'X-Shop-Token': tokBosA });
    assert.strictEqual(stafRes.status, 200);
    const evStaf = JSON.parse(wsBosA.sent[wsBosA.sent.length - 1]);
    assert.strictEqual(evStaf.type, 'staf_created');
    assert.strictEqual(evStaf.data.pin, undefined, 'Broadcast staf dilarang membocorkan pin');

    await callWithCtx('/api/menu/create', 'POST', {
      kode_warung: 'KM-WS-A',
      rowId: 'mn_ws_1',
      data: { nama: 'Soto Ayam', harga: 18000, dapur: 'Dapur 1', cara_stok: 'porsi' },
    }, { 'X-Shop-Token': tokBosA });
    const evMenu = JSON.parse(wsKasA.sent[wsKasA.sent.length - 1]);
    assert.strictEqual(evMenu.type, 'menu_created');
    assert.ok(evMenu.data.versi_menu >= 2, 'Broadcast menu wajib sertakan versi_menu');

    await callWithCtx('/api/setting/set', 'POST', {
      kode_warung: 'KM-WS-A',
      keyPrefix: 'pajak',
      data: { pajakPersen: 10 },
    }, { 'X-Shop-Token': tokBosA });
    const evSet = JSON.parse(wsKasA.sent[wsKasA.sent.length - 1]);
    assert.strictEqual(evSet.type, 'setting_changed');
    assert.deepStrictEqual(evSet.data, { keyPrefix: 'pajak' });

    await callWithCtx('/api/webhook/payment', 'POST', {
      orderIds: ['ord_wh_1'],
      status_pembayaran: 'paid',
    }, { 'X-Webhook-Secret': 'wh_sec_test' });
    const dapEvsWh = wsDapA.sent.map((s) => JSON.parse(s));
    const evWh = dapEvsWh.find((e) => e.type === 'order_updated' && e.data && e.data.id === 'ord_wh_1');
    assert.ok(evWh, 'order_updated wajib diterima dapur saat webhook promosi tunggu -> baru');
    assert.strictEqual(evWh.type, 'order_updated');
    assert.deepStrictEqual(evWh.data, { id: 'ord_wh_1', status: 'baru', bayar: 'QRIS', no_antrian: 'D-02' });
    const evWhMenu = dapEvsWh.slice(-1)[0];
    if (evWhMenu && evWhMenu.type === 'menu_updated') {
      assert.strictEqual(Object.prototype.hasOwnProperty.call(evWhMenu.data, 'stok'), false);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(evWhMenu.data, 'cukup_porsi'), false);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(evWhMenu.data, 'modal'), false);
    }

    // 11. Concurrent broadcasts never duplicate seq & survive DO restart
    const allSeenSeqs = [...wsBosA.sent, ...wsKasA.sent, ...wsPelA.sent, ...wsDapA.sent]
      .map((s) => JSON.parse(s).seq)
      .filter((n) => typeof n === 'number');
    const seqBeforeBurst = Math.max(0, ...allSeenSeqs);
    const roomStubA = baseEnv.KEDAI_ROOM.get(baseEnv.KEDAI_ROOM.idFromName('KM-WS-A'));
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) => roomStubA.fetch('https://kedai-room.internal/__internal/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kedai-Internal': '1' },
        body: JSON.stringify({ kode: 'KM-WS-A', type: 'order_updated', data: { idx }, roles: ['bos'] }),
      }))
    );
    const burstSeqs = wsBosA.sent.slice(-10).map((s) => JSON.parse(s).seq);
    assert.strictEqual(new Set(burstSeqs).size, 10, 'seq tidak boleh dobel saat broadcast bersamaan');
    assert.deepStrictEqual(
      burstSeqs,
      Array.from({ length: 10 }, (_, i) => seqBeforeBurst + i + 1),
      'seq harus berurutan kontinu'
    );

    // Simulate DO eviction/restart: delete in-memory DO instance while keeping storage + sockets
    doInstances.delete('room:KM-WS-A');
    const restartedRoom = baseEnv.KEDAI_ROOM.get(baseEnv.KEDAI_ROOM.idFromName('KM-WS-A'));
    const afterRestartRes = await restartedRoom.fetch('https://kedai-room.internal/__internal/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Kedai-Internal': '1' },
      body: JSON.stringify({ kode: 'KM-WS-A', type: 'order_updated', data: { afterRestart: true }, roles: ['bos'] }),
    });
    const afterRestartJson = await afterRestartRes.json();
    assert.strictEqual(afterRestartJson.seq, seqBeforeBurst + 11, 'seq wajib persist di storage dan lanjut setelah DO restart');

    // 12. Broadcast failure (stub throws) NEVER breaks main D1 API response
    const brokenEnv = makeMockWorkerEnv({ DB: baseEnv.DB, ADMIN_KV: baseEnv.ADMIN_KV });
    brokenEnv.KEDAI_ROOM = {
      idFromName() { return 'broken'; },
      get() { return { async fetch() { throw new Error('DO network boom'); } }; },
    };
    const failBcReq = new Request('https://warungku.test/api/order/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shop-Token': tokKasA },
      body: JSON.stringify({
        kode_warung: 'KM-WS-A',
        rowId: 'ord_fail_bc_1',
        data: { meja: 'Meja 7', menu: 'Bakmi', menu_id: 'm_ws_bk', qty: 1, harga: '12000', total: '12000' },
      }),
    });
    const failBcResp = await worker.fetch(failBcReq, brokenEnv, mockCtx);
    await flushBg();
    assert.strictEqual(failBcResp.status, 200);
    const failBcBody = JSON.parse(await failBcResp.text());
    assert.strictEqual(failBcBody.ok, true, 'API utama wajib tetap ok:true walau broadcast gagal');
    assert.ok(baseEnv.DB._tables.orders.some((o) => o.id === 'ord_fail_bc_1'), 'Order tetap tersimpan di D1 saat broadcast gagal');

    // 13. Client message other than 'ping' closes with 1008 'listen-only'
    const serverWsBos = doSockets.get('room:KM-WS-A')[0];
    await doInstances.get('room:KM-WS-A').inst.webSocketMessage(serverWsBos, '{"cmd":"hack"}');
    assert.deepStrictEqual(serverWsBos.closed, { code: 1008, reason: 'listen-only' }, 'Pesan client selain ping wajib close 1008');

    // webSocketClose & webSocketError handlers run cleanly without throwing
    await doInstances.get('room:KM-WS-A').inst.webSocketClose(serverWsBos, 1008, 'listen-only', true);
    await doInstances.get('room:KM-WS-A').inst.webSocketError(serverWsBos, new Error('socket reset'));
  } finally {
    globalThis.Response = OrigResponse;
    globalThis.WebSocketPair = OrigWebSocketPair;
    globalThis.WebSocketRequestResponsePair = OrigPair;
  }
}

async function testClientSubscribeLangkah4() {
  // 1. Static checks: sw.js, 4 HTML files, and zero old polling timers in 4 role JS files
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("CACHE = 'kasirmudah-v81'"), 'sw.js wajib CACHE kasirmudah-v81');
  assert.ok(swSrc.includes("'update.js?v=1'"), 'sw.js wajib precache update.js?v=1');
  assert.ok(swSrc.includes("'offline.js?v=3'"), 'sw.js wajib precache offline.js?v=3');
  assert.ok(swSrc.includes("'subscribe.js?v=3'"), 'sw.js wajib precache subscribe.js?v=3');
  for (const jsAsset of ['kasir.js?v=13.8', 'pelayan.js?v=13.6', 'dapur.js?v=13.5', 'bos.js?v=14.3', 'bos-katalog.js?v=13.1']) {
    assert.ok(swSrc.includes(`'${jsAsset}'`), `sw.js CORE wajib memuat ${jsAsset}`);
  }
  assert.ok(swSrc.includes("url.pathname.startsWith('/api/')") && swSrc.includes('e.respondWith(fetch(e.request))'), 'sw.js /api/ harus tetap network-only');

  for (const [htmlFile, jsFile, bahasaFile] of [
    ['kasir.html', 'kasir.js?v=13.8', 'bahasa-core.js?v=13.9'],
    ['pelayan.html', 'pelayan.js?v=13.6', 'bahasa-core.js?v=13.9'],
    ['dapur.html', 'dapur.js?v=13.5', 'bahasa-core.js?v=13.9'],
    ['bos.html', 'bos.js?v=14.3', 'bahasa-core.js?v=13.9'],
  ]) {
    const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');
    assert.ok(html.includes('id="statusRealtime"'), `${htmlFile} wajib punya #statusRealtime`);
    const idxOff = html.indexOf('offline.js?v=3');
    const idxBahasa = html.indexOf(bahasaFile);
    const idxSub = html.indexOf('subscribe.js?v=3');
    const idxRole = html.indexOf(jsFile);
    assert.ok(idxOff !== -1 && idxBahasa > idxOff && idxSub > idxBahasa && idxRole > idxSub, `${htmlFile} wajib load offline.js?v=3 & subscribe.js?v=3 sebelum ${jsFile}`);
  }

  for (const f of ['kasir.js', 'pelayan.js', 'dapur.js', 'bos.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/_pollTimerKasir|_pollTimerPelayan|_pollTimerDapur|pollTimerBos/.test(src), `${f} tidak boleh masih memakai polling lama`);
  }

  // Controllable clock + MockWebSocket harness
  function makeTimerHarness(initialOnline = true, initialVis = 'visible') {
    let now = 1000000;
    let nextId = 1;
    const tasks = new Map();
    const sockets = [];
    const winListeners = {};
    const docListeners = {};
    let onlineVal = initialOnline;
    let visVal = initialVis;
    const statusEl = { innerHTML: '-' };
    const statusKonek = { innerHTML: 'Status: OK' };
    const lastUpdate = { innerText: 'Data per awal' };

    class MockWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 0; // CONNECTING
        this.sent = [];
        this.onopen = null;
        this.onmessage = null;
        this.onerror = null;
        this.onclose = null;
        sockets.push(this);
      }
      _open() {
        this.readyState = 1;
        if (typeof this.onopen === 'function') this.onopen({});
      }
      _recv(data) {
        if (typeof this.onmessage === 'function') {
          this.onmessage({ data: typeof data === 'string' ? data : JSON.stringify(data) });
        }
      }
      _drop(code = 1006, reason = 'drop') {
        if (this.readyState === 3) return;
        this.readyState = 3;
        if (typeof this.onclose === 'function') this.onclose({ code, reason });
      }
      send(msg) {
        this.sent.push(String(msg));
      }
      close(code = 1000, reason = 'closed') {
        if (this.readyState === 3) return;
        this.readyState = 3;
        if (typeof this.onclose === 'function') this.onclose({ code, reason });
      }
    }

    function setTimeoutFn(fn, delay = 0) {
      const id = nextId++;
      tasks.set(id, { id, at: now + Math.max(0, Number(delay) || 0), interval: null, fn });
      return id;
    }
    function clearTimeoutFn(id) { tasks.delete(id); }
    function setIntervalFn(fn, delay = 0) {
      const iv = Math.max(1, Number(delay) || 1);
      const id = nextId++;
      tasks.set(id, { id, at: now + iv, interval: iv, fn });
      return id;
    }
    function clearIntervalFn(id) { tasks.delete(id); }

    async function advance(ms) {
      const target = now + ms;
      while (true) {
        let soonest = null;
        for (const t of tasks.values()) {
          if (t.at <= target && (!soonest || t.at < soonest.at || (t.at === soonest.at && t.id < soonest.id))) {
            soonest = t;
          }
        }
        if (!soonest) break;
        now = soonest.at;
        if (soonest.interval) {
          soonest.at = now + soonest.interval;
        } else {
          tasks.delete(soonest.id);
        }
        await soonest.fn();
      }
      now = target;
    }

    function setupCtx(overrides = {}) {
      const domMap = {
        statusRealtime: statusEl,
        statusKonek,
        lastUpdate,
        listOrderDapur: { innerHTML: '' },
        orderDapur: { innerHTML: '' },
        listDapurBtn: { innerHTML: '' },
        judulDapur: { innerText: '' },
        lockInfo: { style: {}, innerText: '' },
        ...(overrides.dom || {}),
      };
      let ticketSeq = 1;
      const defaultFetch = async (url, opts = {}) => {
        if (String(url).includes('/api/subscribe-ticket')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, ticket: 'tkt_mock_' + (ticketSeq++) }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
      };
      const ctx = makeBrowserEnv({
        navigator: { get onLine() { return onlineVal; } },
        fetch: overrides.fetch || defaultFetch,
      });
      ctx.WebSocket = MockWebSocket;
      ctx.setTimeout = setTimeoutFn;
      ctx.clearTimeout = clearTimeoutFn;
      ctx.setInterval = setIntervalFn;
      ctx.clearInterval = clearIntervalFn;
      ctx.location = { protocol: 'https:', host: 'pos.kasirmudah.test', origin: 'https://pos.kasirmudah.test', pathname: '/', search: '', href: '' };
      ctx.addEventListener = (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); };
      ctx.removeEventListener = (ev, fn) => {
        if (!winListeners[ev]) return;
        winListeners[ev] = winListeners[ev].filter((f) => f !== fn);
      };
      ctx.document = {
        ...ctx.document,
        get visibilityState() { return visVal; },
        addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
        removeEventListener(ev, fn) {
          if (!docListeners[ev]) return;
          docListeners[ev] = docListeners[ev].filter((f) => f !== fn);
        },
        getElementById(id) {
          if (!domMap[id]) {
            domMap[id] = {
              innerText: '', innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
              style: {}, className: '', classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
            };
          }
          return domMap[id];
        },
      };
      ctx.alert = () => {};
      ctx.confirm = () => true;
      return { ctx, domMap };
    }

    return {
      sockets,
      tasks,
      winListeners,
      docListeners,
      statusEl,
      statusKonek,
      lastUpdate,
      MockWebSocket,
      setOnline(v) { onlineVal = v; },
      setVisibility(v) { visVal = v; },
      async triggerWindow(ev) { for (const fn of [...(winListeners[ev] || [])]) await fn({ type: ev }); },
      async triggerDoc(ev) { for (const fn of [...(docListeners[ev] || [])]) await fn({ type: ev }); },
      advance,
      setupCtx,
    };
  }

  // 2. Unit test KMSubscribe: no token, reconnect backoff, online/visibility sync 1x, in-flight lock,
  //    seq dedup & gap sync, 60s fallback polling, 30s ping/15s pong watchdog, duplicate start() & stop()
  {
    const h = makeTimerHarness(true, 'visible');
    const { ctx } = h.setupCtx();
    loadScript(ctx, 'subscribe.js');
    assert.ok(ctx.KMSubscribe && typeof ctx.KMSubscribe.start === 'function' && typeof ctx.KMSubscribe.stop === 'function');

    // Without token: must NOT open WS, sets status 'putus'
    let tok = '';
    let syncCalls = [];
    let appliedEvents = [];
    ctx.KMSubscribe.start({
      kode: 'KM-SUB-1',
      role: 'kasir',
      token: () => tok,
      sync: async (sc) => { syncCalls.push(sc); },
      applyEvent: (ev) => { appliedEvents.push(ev); },
      statusEl: 'statusRealtime',
    });
    assert.strictEqual(h.sockets.length, 0, 'Tanpa token tidak boleh buka WebSocket');
    assert.ok(h.statusEl.innerHTML.includes('putus'), 'Tanpa token status harus putus');
    // Offline check for fallback: set offline, advance 65s -> 0 fallback syncs
    h.setOnline(false);
    await h.advance(65000);
    assert.strictEqual(syncCalls.length, 0, 'Saat offline total fallback polling tidak boleh jalan');
    ctx.KMSubscribe.stop();

    // Start twice with valid token -> only 1 active WebSocket
    h.setOnline(true);
    tok = 'tok_sub_abc';
    ctx.KMSubscribe.start({
      kode: 'KM-SUB-1',
      role: 'kasir',
      token: () => tok,
      sync: async (sc) => { syncCalls.push(sc); },
      applyEvent: (ev) => { appliedEvents.push(ev); },
      statusEl: 'statusRealtime',
    });
    ctx.KMSubscribe.start({
      kode: 'KM-SUB-1',
      role: 'kasir',
      token: () => tok,
      sync: async (sc) => { syncCalls.push(sc); },
      applyEvent: (ev) => { appliedEvents.push(ev); },
      statusEl: 'statusRealtime',
    });
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(h.sockets.length, 1);
    const ws1 = h.sockets[0];
    assert.ok(ws1.url.startsWith('wss://pos.kasirmudah.test/api/subscribe?kode=KM-SUB-1&ticket='), 'URL WS wajib memakai ticket');
    assert.ok(!ws1.url.includes('token=') && !ws1.url.includes(tok), 'Token asli dilarang muncul di URL WS');

    ws1._open();
    assert.ok(h.statusEl.innerHTML.includes('dot on') && h.statusEl.innerHTML.includes('nyambung'));
    await h.advance(500);
    assert.strictEqual(syncCalls.length, 1, 'Open memicu sync 1x');
    syncCalls.length = 0;

    // While OPEN for 120s: fallback polling must NOT run; 30s pings MUST run, 'pong' keeps socket alive
    await h.advance(30000);
    assert.deepStrictEqual(ws1.sent, ['ping'], 'Ping wajib dikirim setiap 30 detik');
    ws1._recv('pong'); // clear 15s watchdog
    assert.strictEqual(appliedEvents.length, 0, 'Balasan pong wajib diabaikan dari parser event');
    await h.advance(20000);
    assert.strictEqual(ws1.readyState, 1, 'Socket tetap OPEN jika pong diterima');
    assert.strictEqual(syncCalls.length, 0, 'Fallback polling 60s dilarang jalan saat WS OPEN');

    // Seq dedup & gap: initial seq=5 initializes without gap; duplicate seq<=5 ignored; gap seq=8 triggers 1x sync
    ws1._recv({ type: 'order_created', seq: 5, data: { id: 'o5' } });
    ws1._recv({ type: 'order_created', seq: 5, data: { id: 'o5_dup' } });
    ws1._recv({ type: 'order_created', seq: 4, data: { id: 'o4_stale' } });
    await h.advance(200);
    assert.strictEqual(appliedEvents.length, 1);
    assert.strictEqual(appliedEvents[0].data.id, 'o5');
    assert.strictEqual(syncCalls.length, 0);

    // Gap: seq 5 -> seq 8 triggers 1x sync without firing partial applyEvent
    appliedEvents.length = 0;
    ws1._recv({ type: 'order_created', seq: 8, data: { id: 'o8' } });
    await h.advance(450);
    assert.strictEqual(syncCalls.length, 1, 'Seq lompat harus memicu sync 1x');
    assert.strictEqual(appliedEvents.length, 0, 'Seq lompat tidak boleh render dobel parsial sebelum sync');
    syncCalls.length = 0;

    // Watchdog: next 30s ping without pong -> closes after 15s & schedules reconnect
    await h.advance(10000); // now 30s since first ping
    assert.strictEqual(ws1.sent.length, 2);
    await h.advance(15001);
    assert.strictEqual(ws1.readyState, 3, 'Watchdog 15s tanpa pong wajib force close()');
    assert.ok(h.statusEl.innerHTML.includes('menyambung ulang'));

    // While disconnected & online & visible, 60s fallback polling fires; online & visibility also debounce to 1x
    await h.advance(2500); // backoff reconnect attempt 0 creates ws2
    await new Promise((r) => setImmediate(r));
    assert.ok(h.sockets.length >= 2);
    const ws2 = h.sockets[h.sockets.length - 1];
    ws2._drop(); // drop again -> remains disconnected
    syncCalls.length = 0;
    // Dispatch rapid online + visibilitychange -> coalesced to 1x sync + immediate reconnect
    await h.triggerWindow('online');
    await h.triggerDoc('visibilitychange');
    await new Promise((r) => setImmediate(r));
    const ws3 = h.sockets[h.sockets.length - 1];
    assert.ok(ws3 !== ws2, 'Event online harus reconnect segera');
    await h.advance(450);
    assert.strictEqual(syncCalls.length, 1, 'Burst online + visibility + connect hanya boleh 1x sync (debounce 400ms)');

    // Keep ws3 disconnected, verify 60s fallback runs when online & stops when offline
    ws3._drop();
    // Prevent reconnect from opening ws4
    tok = '';
    syncCalls.length = 0;
    await h.advance(61000);
    assert.strictEqual(syncCalls.length, 0, 'Fallback tidak boleh jalan jika token kosong');
    tok = 'tok_sub_abc';
    await h.advance(60000);
    assert.strictEqual(syncCalls.length, 1, 'Fallback polling 60s wajib jalan saat disconnected + online + visible + token');

    // statusKonek and lastUpdate untouched by KMSubscribe
    assert.strictEqual(h.statusKonek.innerHTML, 'Status: OK');
    assert.strictEqual(h.lastUpdate.innerText, 'Data per awal');

    // stop() clears all timers, listeners, and closes socket
    ctx.KMSubscribe.stop();
    assert.ok(h.statusEl.innerHTML.includes('putus'));
    assert.strictEqual(h.tasks.size, 0, 'stop() wajib membersihkan semua timer');
    assert.strictEqual((h.winListeners.online || []).length, 0, 'stop() wajib melepas listener online');
    assert.strictEqual((h.docListeners.visibilitychange || []).length, 0, 'stop() wajib melepas listener visibilitychange');
  }

  // 3. In-flight sync non-overlapping test
  {
    const h = makeTimerHarness(true, 'visible');
    const { ctx } = h.setupCtx();
    loadScript(ctx, 'subscribe.js');
    let activeCount = 0;
    let maxConcurrent = 0;
    let totalSyncs = 0;
    let releaseFirstSync;
    ctx.KMSubscribe.start({
      kode: 'KM-INFLIGHT',
      role: 'kasir',
      token: () => 'tok_inf',
      sync: async () => {
        activeCount++;
        totalSyncs++;
        if (activeCount > maxConcurrent) maxConcurrent = activeCount;
        if (totalSyncs === 1) await new Promise((r) => { releaseFirstSync = r; });
        activeCount--;
      },
      applyEvent: () => {},
      statusEl: 'statusRealtime',
    });
    await new Promise((r) => setImmediate(r));
    const ws = h.sockets[0];
    ws._open();
    await h.advance(450); // starts sync #1 (still awaiting releaseFirstSync)
    assert.strictEqual(totalSyncs, 1);
    await h.triggerWindow('online');
    await h.advance(450); // debounce fires while sync #1 in-flight -> queued, NOT overlapped
    assert.strictEqual(totalSyncs, 1, 'Sync kedua tidak boleh overlap dengan sync pertama');
    assert.strictEqual(maxConcurrent, 1);
    releaseFirstSync();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    assert.strictEqual(totalSyncs, 2, 'Sync yang antri dijalankan setelah sync pertama selesai');
    assert.strictEqual(maxConcurrent, 1);
    ctx.KMSubscribe.stop();
  }

  // 4. Role integration: Kasir creates order -> Dapur receives instant order_created without polling + Pelayan beeps + Bos logs & burst 150ms
  {
    const KODE = 'KM-RT-ROLE';
    const orderListHits = { dapur: 0, kasir: 0, pelayan: 0, bos: 0 };
    const tables = {
      dapurs: [{ $id: 'd1', nama: 'Dapur Utama' }],
      menus: [{ $id: 'm1', nama: 'Ayam Penyet', harga: 25000, modal: 10000, dapur: 'Dapur Utama', stok: 20, diskon: 0 }],
      mejas: [{ $id: 'mj1', nama: 'Meja 1' }],
      stafs: [
        { $id: 's1', nama: 'Budi', peran: 'Pelayan' },
        { $id: 's2', nama: 'Ani', peran: 'Kasir' },
      ],
      orders: [],
      logs: [{ $id: 'lg0', aksi: 'INIT', detail: 'awal', oleh: 'BOS', $createdAt: new Date().toISOString() }],
    };

    function bootRole(roleKey, scriptFile, domExtras = {}) {
      const h = makeTimerHarness(true, 'visible');
      const { ctx, domMap } = h.setupCtx({
        dom: domExtras,
        fetch: async (url) => {
          if (url.includes('/api/dapur/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: tables.dapurs }) };
          if (url.includes('/api/menu/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: tables.menus, versi_menu: 1 }) };
          if (url.includes('/api/meja/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: tables.mejas }) };
          if (url.includes('/api/staf/list')) return { ok: true, status: 200, json: async () => ({ ok: true, rows: tables.stafs }) };
          if (url.includes('/api/order/list')) {
            orderListHits[roleKey]++;
            return { ok: true, status: 200, json: async () => ({ ok: true, rows: tables.orders }) };
          }
          if (url.includes('/api/subscribe-ticket')) {
            return { ok: true, status: 200, json: async () => ({ ok: true, ticket: 'tkt_' + roleKey }) };
          }
          if (url.includes('/api/log/list')) {
            return { ok: true, status: 200, json: async () => ({ ok: true, rows: tables.logs }) };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
      });
      loadScript(ctx, 'license.js');
      loadScript(ctx, 'bahasa-core.js');
      loadScript(ctx, 'offline.js');
      loadScript(ctx, 'subscribe.js');
      ctx.setKodeWarung(KODE);
      ctx.kmSetShopToken(KODE, roleKey, 'tok_' + roleKey);
      const beeps = [];
      ctx.playNotifBeep = (hz) => beeps.push(hz);
      loadBootedModule(ctx, scriptFile);
      return { h, ctx, domMap, beeps };
    }

    // Boot Dapur, Kasir, Pelayan, Bos
    const dap = bootRole('dapur', 'dapur.js');
    await dap.ctx.loadAll(dap.ctx.renderDapur);
    dap.ctx.startPush(dap.ctx.renderDapur);
    await new Promise((r) => setImmediate(r));
    const dapWs = dap.h.sockets[0];
    dapWs._open();
    await dap.h.advance(500);
    const dapListBefore = orderListHits.dapur;

    // 1) Order created arrives at Dapur via WS -> instant render + beep 660, ZERO /api/order/list hit, and after 20s still zero polling hits
    dapWs._recv({
      type: 'order_created',
      seq: 1,
      ts: Date.now(),
      data: { $id: 'ord_live_1', id: 'ord_live_1', meja: 'Meja 1', menu: 'Ayam Penyet', qty: 2, status: 'baru', harga: '25000', total: '50000', pelayan: 'Budi', $createdAt: new Date().toISOString() },
    });
    await dap.h.advance(200);
    assert.strictEqual(vm.runInContext('db.orders.length', dap.ctx), 1);
    assert.ok(dap.domMap.orderDapur.innerHTML.includes('Ayam Penyet'));
    assert.deepStrictEqual(dap.beeps, [660], 'Dapur wajib bunyi beep 660 saat order baru masuk via WS');
    await dap.h.advance(20000);
    assert.strictEqual(orderListHits.dapur, dapListBefore, 'Dapur tidak boleh polling saat WS nyambung');

    // 2) Burst 4 events in 10ms on Kasir -> rendered only 1x after 150ms debounce + partial webhook update preserves fields
    let kasRenderCount = 0;
    const kas = bootRole('kasir', 'kasir.js');
    await kas.ctx.loadAll(() => { kasRenderCount++; });
    kasRenderCount = 0;
    kas.ctx.startPush(() => { kasRenderCount++; kas.ctx.renderKasir(); });
    await new Promise((r) => setImmediate(r));
    const kasWs = kas.h.sockets[0];
    kasWs._open();
    await kas.h.advance(500);
    kasRenderCount = 0;

    const nowIso = new Date().toISOString();
    kasWs._recv({ type: 'order_created', seq: 1, data: { $id: 'kb1', meja: 'Meja 1', menu: 'Ayam Penyet', qty: 1, status: 'tunggu', harga: '25000', total: '25000', $createdAt: nowIso } });
    kasWs._recv({ type: 'order_created', seq: 2, data: { $id: 'kb2', meja: 'Meja 1', menu: 'Teh', qty: 1, status: 'baru', harga: '5000', total: '5000', $createdAt: nowIso } });
    kasWs._recv({ type: 'order_updated', seq: 3, data: { id: 'kb1', status: 'baru', bayar: 'QRIS' } }); // partial webhook event
    kasWs._recv({ type: 'order_deleted', seq: 4, data: { id: 'kb2' } });
    await kas.h.advance(160);
    assert.strictEqual(kasRenderCount, 1, 'Burst 4 event wajib debounce menjadi 1x render');
    const kb1 = vm.runInContext("db.orders.find(o => o.id === 'kb1')", kas.ctx);
    assert.strictEqual(kb1.status, 'baru');
    assert.strictEqual(kb1.bayar, 'QRIS');
    assert.strictEqual(kb1.menu, 'Ayam Penyet', 'Partial order_updated dilarang menghapus field menu/meja yang sudah ada');
    assert.strictEqual(vm.runInContext("db.orders.some(o => o.id === 'kb2')", kas.ctx), false);

    // Menu event triggers sync('menus') only; invalid order payload falls back cleanly to sync('om')
    const kasListBefore = orderListHits.kasir;
    kasWs._recv({ type: 'menu_updated', seq: 5, data: { id: 'm1' } });
    await kas.h.advance(450);
    assert.strictEqual(orderListHits.kasir, kasListBefore, 'menu_updated hanya sync menus tanpa fetch order');
    kasWs._recv({ type: 'order_created', seq: 6, data: null });
    await kas.h.advance(450);
    assert.strictEqual(orderListHits.kasir, kasListBefore + 1, 'Event tanpa data/id harus fallback sync om');

    // 3) Pelayan beep parity via WS (tunggu = 960, siap = 740)
    const pel = bootRole('pelayan', 'pelayan.js');
    vm.runInContext('_pinOk = true;', pel.ctx);
    await pel.ctx.loadAll(pel.ctx.renderPelayan);
    pel.ctx.startPush(pel.ctx.renderPelayan);
    await new Promise((r) => setImmediate(r));
    const pelWs = pel.h.sockets[0];
    pelWs._open();
    await pel.h.advance(500);
    pelWs._recv({ type: 'order_created', seq: 1, data: { $id: 'p1', meja: 'Meja 1', menu: 'Ayam Penyet', qty: 1, status: 'tunggu', harga: '25000', total: '25000', $createdAt: nowIso } });
    await pel.h.advance(160);
    pelWs._recv({ type: 'order_updated', seq: 2, data: { id: 'p1', status: 'siap' } });
    await pel.h.advance(160);
    assert.deepStrictEqual(pel.beeps, [960, 740], 'Pelayan wajib bunyi 960 (tunggu) lalu 740 (siap) lewat WS');

    // 4) Bos log_created calls loadLogs() & order_created renders dashboard when visible
    let bosRenderCalls = 0;
    const bos = bootRole('bos', 'bos.js', {
      listLog: { innerHTML: '' },
      bosContent: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    });
    await bos.ctx.loadAll(() => { bosRenderCalls++; });
    bosRenderCalls = 0;
    bos.ctx.startPush(() => { bosRenderCalls++; });
    await new Promise((r) => setImmediate(r));
    const bosWs = bos.h.sockets[0];
    bosWs._open();
    await bos.h.advance(500);
    bosRenderCalls = 0;
    bosWs._recv({ type: 'order_created', seq: 1, data: { $id: 'bo1', meja: 'Meja 1', menu: 'Ayam Penyet', qty: 1, status: 'selesai', harga: '25000', total: '25000', $createdAt: nowIso } });
    bosWs._recv({ type: 'log_created', seq: 2, data: { $id: 'lg1', aksi: 'LUNAS_MEJA', detail: 'Meja 1' } });
    await bos.h.advance(160);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    assert.strictEqual(bosRenderCalls, 1, 'Bos wajib render 1x saat menerima order via WS');
    assert.ok(bos.domMap.listLog.innerHTML.includes('INIT'), 'Bos wajib memanggil loadLogs() saat log_created');

    // Cleanup via logout / tutupGateBos
    dap.ctx.logoutDapur();
    kas.ctx.logoutKasir();
    pel.ctx.logoutPelayan();
    bos.ctx.tutupGateBos();
    assert.strictEqual(dapWs.readyState, 3);
    assert.strictEqual(kasWs.readyState, 3);
    assert.strictEqual(pelWs.readyState, 3);
    assert.strictEqual(bosWs.readyState, 3);
  }
}

async function testOfflineAntiDobelLangkah5() {
  const { default: worker } = await getWorkerMod();

  // Helper: real worker + KedaiRoom DO harness for end-to-end server idempotency + multi-kedai isolation
  const KODE_A = 'KM-L5-A';
  const KODE_B = 'KM-L5-B';
  const OrigResponse = globalThis.Response;
  const OrigWebSocketPair = globalThis.WebSocketPair;
  const OrigPair = globalThis.WebSocketRequestResponsePair;
  const doInstances = new Map();
  const roomEvents = { [KODE_A]: [], [KODE_B]: [] };

  try {
    globalThis.Response = class extends OrigResponse {
      constructor(body, init) {
        if (init && init.status === 101 && init.webSocket) {
          super(null, { status: 200, headers: init.headers });
          this._wsStatus = 101;
          this.webSocket = init.webSocket;
        } else {
          super(body, init);
        }
      }
    };
    const mkMockWs = () => {
      const ws = {
        sent: [],
        closed: null,
        _att: null,
        serializeAttachment(v) { this._att = JSON.parse(JSON.stringify(v)); },
        deserializeAttachment() { return this._att; },
        send(msg) { this.sent.push(String(msg)); },
        close(code, reason) { this.closed = { code, reason }; },
      };
      return ws;
    };
    globalThis.WebSocketPair = class {
      constructor() {
        const client = mkMockWs();
        const server = mkMockWs();
        this[0] = client;
        this[1] = server;
      }
    };
    globalThis.WebSocketRequestResponsePair = class {
      constructor(req, res) { this.req = req; this.res = res; }
    };

    const makeRoomStub = (kode) => ({
      async fetch(req, init) {
        const u = new URL(typeof req === 'string' ? req : req.url);
        const method = String((init && init.method) || (req && req.method) || 'GET').toUpperCase();
        if (u.pathname === '/__internal/broadcast' && method === 'POST') {
          const rawBody = (init && init.body !== undefined) ? String(init.body) : await req.text();
          const ev = JSON.parse(rawBody);
          roomEvents[kode].push(ev);
          const inst = doInstances.get(kode);
          if (inst) {
            const payload = JSON.stringify({ ...ev, seq: roomEvents[kode].length });
            for (const s of inst.sockets) s.send(payload);
          }
          return new OrigResponse(JSON.stringify({ ok: true, seq: roomEvents[kode].length }), { status: 200 });
        }
        return new OrigResponse(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    const env = makeMockWorkerEnv({
      tables: {
        licenses: [
          { id: 'la', kode_warung: KODE_A, nama_warung: 'Warung L5 A', email_pembeli: 'a@l5.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 59', periode: 'bulanan', max_kasir: 3, max_pelayan: 3, max_dapur: 3, max_staf_dapur: 3, max_meja: 30, max_menu: 300, katalog: 1, negara: 'ID', mata_uang: 'IDR' },
          { id: 'lb', kode_warung: KODE_B, nama_warung: 'Warung L5 B', email_pembeli: 'b@l5.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 59', periode: 'bulanan', max_kasir: 3, max_pelayan: 3, max_dapur: 3, max_staf_dapur: 3, max_meja: 30, max_menu: 300, katalog: 1, negara: 'ID', mata_uang: 'IDR' },
        ],
        dapurs: [
          { id: 'da1', kedai: KODE_A, nama: 'Dapur A' },
          { id: 'db1', kedai: KODE_B, nama: 'Dapur B' },
        ],
        menus: [
          { id: 'ma1', kedai: KODE_A, nama: 'Nasi Goreng L5', harga: 20000, modal: 8000, dapur: 'Dapur A', stok: 50, diskon: 0 },
          { id: 'ma2', kedai: KODE_A, nama: 'Es Teh L5', harga: 5000, modal: 1000, dapur: 'Dapur A', stok: 50, diskon: 0 },
          { id: 'mb1', kedai: KODE_B, nama: 'Bakso B', harga: 15000, modal: 6000, dapur: 'Dapur B', stok: 50, diskon: 0 },
        ],
        mejas: [
          { id: 'mja1', kedai: KODE_A, nama: 'Meja 1' },
          { id: 'mja2', kedai: KODE_A, nama: 'Meja 2' },
          { id: 'mjb1', kedai: KODE_B, nama: 'Meja 1B' },
        ],
        stafs: [
          { id: 'sa_k', kedai: KODE_A, nama: 'Ani', peran: 'Kasir', pin: '' },
          { id: 'sa_p', kedai: KODE_A, nama: 'Budi', peran: 'Pelayan', pin: '' },
          { id: 'sb_k', kedai: KODE_B, nama: 'Siti', peran: 'Kasir', pin: '' },
        ],
        orders: [],
        logs: [],
        settings: [],
      },
    });
    env.KEDAI_ROOM = {
      idFromName(name) { return 'room:' + name; },
      get(id) {
        const kode = String(id).replace(/^room:/, '');
        if (!doInstances.has(kode)) doInstances.set(kode, { sockets: [] });
        return makeRoomStub(kode);
      },
    };
    const tokKasA = KODE_A + ':tok_l5_kas_a';
    const tokPelA = KODE_A + ':tok_l5_pel_a';
    const tokDapA = KODE_A + ':tok_l5_dap_a';
    const tokBosA = KODE_A + ':tok_l5_bos_a';
    const tokKasB = KODE_B + ':tok_l5_kas_b';
    await env.ADMIN_KV.put('shop_sess:' + tokKasA, JSON.stringify({ kode_warung: KODE_A, peran: 'kasir', nama: 'Ani', expiresAt: Date.now() + 86400000 }));
    await env.ADMIN_KV.put('shop_sess:' + tokPelA, JSON.stringify({ kode_warung: KODE_A, peran: 'pelayan', nama: 'Budi', expiresAt: Date.now() + 86400000 }));
    await env.ADMIN_KV.put('shop_sess:' + tokDapA, JSON.stringify({ kode_warung: KODE_A, peran: 'dapur', nama: 'Koki', expiresAt: Date.now() + 86400000 }));
    await env.ADMIN_KV.put('shop_sess:' + tokBosA, JSON.stringify({ kode_warung: KODE_A, peran: 'bos', nama: 'BOS', expiresAt: Date.now() + 86400000 }));
    await env.ADMIN_KV.put('shop_sess:' + tokKasB, JSON.stringify({ kode_warung: KODE_B, peran: 'kasir', nama: 'Siti', expiresAt: Date.now() + 86400000 }));

    // Build controllable timer + MockWebSocket harness connected to worker & roomEvents
    function makeL5Env(kode, roleKey, token, initialOnline = true) {
      let now = 2000000;
      let nextId = 1;
      const tasks = new Map();
      const sockets = [];
      const winListeners = {};
      const docListeners = {};
      let onlineVal = initialOnline;
      const sharedLs = makeLocalStorage();
      const domMap = {
        statusRealtime: { innerHTML: '-' },
        statusKonek: { innerHTML: '' },
        lastUpdate: { innerText: '' },
        listKasir: { innerHTML: '' },
        listOrderPelayan: { innerHTML: '' },
        orderDapur: { innerHTML: '' },
        listDapurBtn: { innerHTML: '' },
        judulDapur: { innerText: '' },
        pilihKasirArea: { innerHTML: '' },
        pilihBayarArea: { innerHTML: '' },
        badgeMejaBelumLunas: { textContent: '' },
        badgeKeranjangKasir: { textContent: '' },
        isiKeranjangKasir: { innerHTML: '' },
        listMenuKasirOrder: { innerHTML: '' },
        listMejaKasirOrder: { innerHTML: '' },
        listMenuPelayan: { innerHTML: '' },
        listMeja: { innerHTML: '' },
        boxShiftKasir: { classList: { contains: () => true, add() {}, remove() {}, toggle() {} } },
        bosContent: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } },
      };

      class MockWS {
        constructor(url) {
          this.url = url;
          this.readyState = 0;
          this.sent = [];
          this.onopen = null;
          this.onmessage = null;
          this.onerror = null;
          this.onclose = null;
          sockets.push(this);
        }
        _open() {
          this.readyState = 1;
          if (typeof this.onopen === 'function') this.onopen({});
        }
        _recv(d) {
          if (typeof this.onmessage === 'function') {
            this.onmessage({ data: typeof d === 'string' ? d : JSON.stringify(d) });
          }
        }
        _drop() {
          if (this.readyState === 3) return;
          this.readyState = 3;
          if (typeof this.onclose === 'function') this.onclose({ code: 1006, reason: 'drop' });
        }
        send(m) { this.sent.push(String(m)); }
        close(c = 1000, r = '') {
          if (this.readyState === 3) return;
          this.readyState = 3;
          if (typeof this.onclose === 'function') this.onclose({ code: c, reason: r });
        }
      }

      const fetchLog = [];
      let failOrderCreate = false;
      const customFetch = async (url, opts = {}) => {
        const u = String(url);
        const body = opts.body ? JSON.parse(opts.body) : null;
        fetchLog.push({ url: u, body });
        if (!onlineVal) throw new Error('Network offline');
        if (failOrderCreate && u === '/api/order/create') {
          return { ok: false, status: 500, json: async () => ({ ok: false, error: 'Server 500 forced' }) };
        }
        const headers = { ...(opts.headers || {}), 'cf-connecting-ip': '10.9.9.9' };
        const res = await callWorker(worker, env, u, opts.method || 'POST', body, headers);
        return { ok: res.status >= 200 && res.status < 300, status: res.status, json: async () => res.body };
      };

      const ctx = makeBrowserEnv({
        localStorage: sharedLs,
        navigator: { get onLine() { return onlineVal; } },
        fetch: customFetch,
      });
      ctx.WebSocket = MockWS;
      ctx.setTimeout = (fn, d = 0) => { const id = nextId++; tasks.set(id, { id, at: now + Math.max(0, Number(d) || 0), iv: null, fn }); return id; };
      ctx.clearTimeout = (id) => tasks.delete(id);
      ctx.setInterval = (fn, d = 0) => { const iv = Math.max(1, Number(d) || 1); const id = nextId++; tasks.set(id, { id, at: now + iv, iv, fn }); return id; };
      ctx.clearInterval = (id) => tasks.delete(id);
      ctx.addEventListener = (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); };
      ctx.removeEventListener = (ev, fn) => { if (winListeners[ev]) winListeners[ev] = winListeners[ev].filter((f) => f !== fn); };
      ctx.dispatchEvent = (ev) => {
        const name = ev && ev.type ? ev.type : String(ev);
        for (const fn of [...(winListeners[name] || [])]) fn(ev);
      };
      ctx.document = {
        ...ctx.document,
        visibilityState: 'visible',
        addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
        removeEventListener(ev, fn) { if (docListeners[ev]) docListeners[ev] = docListeners[ev].filter((f) => f !== fn); },
        getElementById(id) {
          if (!domMap[id]) {
            domMap[id] = {
              innerText: '', innerHTML: '', textContent: '', value: '', checked: false, disabled: false,
              style: {}, className: '', classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
            };
          }
          return domMap[id];
        },
      };
      ctx.alert = () => {};
      ctx.confirm = () => true;
      ctx.playNotifBeep = () => {};

      loadScript(ctx, 'license.js');
      loadScript(ctx, 'bahasa-core.js');
      loadScript(ctx, 'offline.js');
      loadScript(ctx, 'subscribe.js');
      ctx.setKodeWarung(kode);
      ctx.kmSetShopToken(kode, roleKey, token);

      async function advance(ms) {
        const target = now + ms;
        while (true) {
          let soon = null;
          for (const t of tasks.values()) {
            if (t.at <= target && (!soon || t.at < soon.at || (t.at === soon.at && t.id < soon.id))) soon = t;
          }
          if (!soon) break;
          now = soon.at;
          if (soon.iv) soon.at = now + soon.iv;
          else tasks.delete(soon.id);
          await soon.fn();
        }
        now = target;
      }

      return {
        ctx, domMap, sockets, fetchLog, sharedLs,
        setOnline(v) { onlineVal = v; },
        setFailOrderCreate(v) { failOrderCreate = v; },
        advance,
      };
    }

    // Checklist 1, 4, 5, 9, 10: Kasir offline create -> reload offline overlay visible -> online flush 1x -> WS order_created dedup + cache write + Dapur instant & Kedai B isolated
    const kas1 = makeL5Env(KODE_A, 'kasir', tokKasA, true);
    loadBootedModule(kas1.ctx, 'kasir.js');
    kas1.ctx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, KODE_A);
    await kas1.ctx.loadAll(kas1.ctx.renderKasir);
    kas1.ctx.startPush(kas1.ctx.renderKasir);
    await new Promise((r) => setImmediate(r));
    const kas1Ws = kas1.sockets[0];
    kas1Ws._open();
    await kas1.advance(500);
    assert.ok(kas1.domMap.statusRealtime.innerHTML.includes('nyambung'), 'Status realtime harus nyambung');

    const dap1 = makeL5Env(KODE_A, 'dapur', tokDapA, true);
    loadBootedModule(dap1.ctx, 'dapur.js');
    await dap1.ctx.loadAll(dap1.ctx.renderDapur);
    dap1.ctx.startPush(dap1.ctx.renderDapur);
    await new Promise((r) => setImmediate(r));
    const dap1Ws = dap1.sockets[0];
    dap1Ws._open();
    await dap1.advance(500);
    await new Promise((r) => setImmediate(r));
    const dapOrderListCountBefore = dap1.fetchLog.filter((f) => f.url === '/api/order/list').length;

    const pel1 = makeL5Env(KODE_A, 'pelayan', tokPelA, true);
    loadBootedModule(pel1.ctx, 'pelayan.js');
    vm.runInContext('_pinOk = true;', pel1.ctx);
    await pel1.ctx.loadAll(pel1.ctx.renderPelayan);
    pel1.ctx.startPush(pel1.ctx.renderPelayan);
    await new Promise((r) => setImmediate(r));
    const pel1Ws = pel1.sockets[0];
    pel1Ws._open();
    await pel1.advance(500);

    const bos1 = makeL5Env(KODE_A, 'bos', tokBosA, true);
    loadBootedModule(bos1.ctx, 'bos.js');
    await bos1.ctx.loadAll(() => { bos1.ctx.renderRakit(); bos1.ctx.hitungOmset(); });
    bos1.ctx.startPush(() => { bos1.ctx.renderRakit(); bos1.ctx.hitungOmset(); });
    await new Promise((r) => setImmediate(r));
    const bos1Ws = bos1.sockets[0];
    bos1Ws._open();
    await bos1.advance(500);

    // Go offline on kasir, create order
    kas1.setOnline(false);
    vm.runInContext(`
      stafKasirDipilih = 'Ani';
      mejaOrderKasir = 'Meja 1';
      keranjangKasir = [{ nama: 'Nasi Goreng L5', harga: 20000, hAsli: 20000, diskon: 0, qty: 1, catatan: '', varian: '', _rowId: 'OFFLINE-L5-SINGLE-1' }];
    `, kas1.ctx);
    await kas1.ctx.kirimOrderKasir();
    assert.strictEqual(kas1.ctx.jumlahOffline(), 1, 'Order offline harus masuk antrean');
    assert.strictEqual(env.DB._tables.orders.length, 0, 'Saat offline server belum menerima order');
    assert.strictEqual(vm.runInContext("db.orders.filter(o => o.id === 'OFFLINE-L5-SINGLE-1').length", kas1.ctx), 1);

    // Checklist 5a: Simulate page reload while STILL offline -> F1 overlay in renderKasir still shows queued order
    const kasReload = makeL5Env(KODE_A, 'kasir', tokKasA, false);
    // Copy localStorage from kas1 before reload (contains cache & km_offline_q)
    for (let i = 0; i < kas1.sharedLs.length; i++) {
      const k = kas1.sharedLs.key(i);
      kasReload.sharedLs.setItem(k, kas1.sharedLs.getItem(k));
    }
    loadBootedModule(kasReload.ctx, 'kasir.js');
    kasReload.ctx.setPajakConfig({ mode: 'off', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false }, KODE_A);
    await kasReload.ctx.loadAll(kasReload.ctx.renderKasir);
    assert.ok(kasReload.domMap.listKasir.innerHTML.includes('Nasi Goreng L5'), 'F1: Reload saat offline tetap menampilkan order antrean');
    assert.ok(kasReload.domMap.listKasir.innerHTML.includes('Menunggu koneksi'), 'F1: Badge Menunggu koneksi tampil saat offline reload');

    // Checklist 1 + 4: Back online on kas1 -> sync sends 1x -> WS order_created arrives at kasir/dapur/pelayan/bos -> kasir stays 1 row, dapur instant without polling, cache updated (F2)
    kas1.setOnline(true);
    await kas1.ctx.syncOfflineKasir();
    assert.strictEqual(env.DB._tables.orders.length, 1, 'Order offline terkirim 1x ke D1');
    assert.strictEqual(roomEvents[KODE_A].filter((e) => e.type === 'order_created').length, 1, 'Server broadcast 1x order_created');
    assert.strictEqual(roomEvents[KODE_B].length, 0, 'Checklist 10: Kedai B tidak menerima event Kedai A');

    const bcEv1 = { ...roomEvents[KODE_A][0], seq: 1 };
    kas1Ws._recv(bcEv1);
    dap1Ws._recv(bcEv1);
    pel1Ws._recv(bcEv1);
    bos1Ws._recv(bcEv1);
    await kas1.advance(200);
    await dap1.advance(200);
    await pel1.advance(200);
    await bos1.advance(200);

    // Checklist 4: Kasir id-match remains 1 row even after order_created WS arrives
    assert.strictEqual(vm.runInContext("db.orders.filter(o => o.id === 'OFFLINE-L5-SINGLE-1').length", kas1.ctx), 1, 'Checklist 4: Kasir tetap 1 baris setelah order_created');
    // Checklist 4: Pelayan serverIds dedup remains 1 row when order_created arrives while queue copy had same rowId
    vm.runInContext(`simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-L5-SINGLE-1', meja: 'Meja 1', menu: 'Nasi Goreng L5', qty: 1, status: 'baru', pelayan: 'Budi' });`, pel1.ctx);
    pel1.ctx.renderPelayan();
    const pelMatches = (pel1.domMap.listOrderPelayan.innerHTML.match(/Nasi Goreng L5/g) || []).length;
    assert.strictEqual(pelMatches, 1, 'Checklist 4: Pelayan serverIds dedup menjaga tetap 1 baris');
    pel1.ctx.localStorage.setItem('km_offline_q', '[]');

    // Checklist 9: Dapur renders instant and does not hit polling
    assert.ok(dap1.domMap.orderDapur.innerHTML.includes('Nasi Goreng L5'), 'Checklist 9: Dapur tampil instan via WS');
    await dap1.advance(15000);
    assert.strictEqual(dap1.fetchLog.filter((f) => f.url === '/api/order/list').length, dapOrderListCountBefore, 'Checklist 9: Polling lama tetap mati');

    // Checklist 5b (F2): WS event updated km_cache_kasir_, km_cache_pelayan_, km_cache_bos_, NOT km_cache_dapur_
    const kCache = JSON.parse(kas1.sharedLs.getItem('km_cache_kasir_' + KODE_A) || '{}');
    const pCache = JSON.parse(pel1.sharedLs.getItem('km_cache_pelayan_' + KODE_A) || '{}');
    const bCache = JSON.parse(bos1.sharedLs.getItem('km_cache_bos_' + KODE_A) || '{}');
    assert.ok(Array.isArray(kCache.orders) && kCache.orders.some((o) => o.id === 'OFFLINE-L5-SINGLE-1'), 'F2: km_cache_kasir_ terupdate saat WS event');
    assert.ok(Array.isArray(pCache.orders) && pCache.orders.some((o) => o.id === 'OFFLINE-L5-SINGLE-1'), 'F2: km_cache_pelayan_ terupdate saat WS event');
    assert.ok(Array.isArray(bCache.orders) && bCache.orders.some((o) => o.id === 'OFFLINE-L5-SINGLE-1'), 'F2: km_cache_bos_ terupdate saat WS event');
    assert.strictEqual(dap1.sharedLs.getItem('km_cache_dapur_' + KODE_A), null, 'Dapur dilarang punya km_cache_dapur_');

    // Checklist 10: Kedai B GET /api/order/list sees 0 orders from Kedai A
    const listBRes = await callWorker(worker, env, '/api/order/list', 'POST', { kode_warung: KODE_B }, { 'X-Shop-Token': tokKasB });
    assert.strictEqual(listBRes.status, 200);
    assert.strictEqual(listBRes.body.rows.length, 0, 'Checklist 10: Kedai B tidak menerima order Kedai A');

    // Checklist 2: Offline 3 orders -> online -> sent in exact FIFO order without duplicates
    const fifoSentIds = [];
    const fifoEnv = makeL5Env(KODE_A, 'kasir', tokKasA, false);
    fifoEnv.ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-FIFO-1', meja: 'Meja 1', menu: 'Nasi Goreng L5', menu_id: 'ma1', qty: 1, harga: '20000', total: '20000', status: 'baru', pelayan: 'Ani' });
    fifoEnv.ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-FIFO-2', meja: 'Meja 1', menu: 'Es Teh L5', menu_id: 'ma2', qty: 1, harga: '5000', total: '5000', status: 'baru', pelayan: 'Ani' });
    fifoEnv.ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-FIFO-3', meja: 'Meja 2', menu: 'Nasi Goreng L5', menu_id: 'ma1', qty: 2, harga: '20000', total: '40000', status: 'baru', pelayan: 'Ani' });
    fifoEnv.setOnline(true);
    await fifoEnv.ctx.syncOffline(async (item) => {
      fifoSentIds.push(item._rowId);
      const copy = { ...item };
      delete copy._type; delete copy._col; delete copy._rowId;
      const res = await callWorker(worker, env, '/api/order/create', 'POST', { kode_warung: KODE_A, rowId: item._rowId, data: copy }, { 'X-Shop-Token': tokKasA });
      assert.strictEqual(res.status, 200);
      return { ok: true, duplicateIgnored: !!(res.body && res.body.duplicateIgnored) };
    });
    assert.deepStrictEqual(fifoSentIds, ['OFFLINE-FIFO-1', 'OFFLINE-FIFO-2', 'OFFLINE-FIFO-3'], 'Checklist 2: 3 order offline wajib dikirim FIFO');
    assert.strictEqual(fifoEnv.ctx.jumlahOffline(), 0);

    // Checklist 3: Force resend same rowId 2x -> server stores 1 order & emits 1 event (duplicateIgnored: true, no 2nd broadcast)
    const bcCountBeforeDup = roomEvents[KODE_A].length;
    const dup1 = await callWorker(worker, env, '/api/order/create', 'POST', {
      kode_warung: KODE_A, rowId: 'OFFLINE-DUP-FORCE-1',
      data: { meja: 'Meja 2', menu: 'Es Teh L5', menu_id: 'ma2', qty: 1, status: 'baru', harga: '5000', total: '5000', pelayan: 'Ani' },
    }, { 'X-Shop-Token': tokKasA });
    const dup2 = await callWorker(worker, env, '/api/order/create', 'POST', {
      kode_warung: KODE_A, rowId: 'OFFLINE-DUP-FORCE-1',
      data: { meja: 'Meja 2', menu: 'Es Teh L5', menu_id: 'ma2', qty: 1, status: 'baru', harga: '5000', total: '5000', pelayan: 'Ani' },
    }, { 'X-Shop-Token': tokKasA });
    for (let i = 0; i < 6; i++) await Promise.resolve();
    assert.strictEqual(dup1.status, 200);
    assert.strictEqual(dup2.status, 200);
    assert.strictEqual(dup2.body.duplicateIgnored, true, 'Checklist 3: Kirim ulang rowId sama wajib duplicateIgnored:true');
    assert.strictEqual(env.DB._tables.orders.filter((o) => o.id === 'OFFLINE-DUP-FORCE-1').length, 1, 'Checklist 3: D1 hanya simpan 1 row');
    assert.strictEqual(roomEvents[KODE_A].length, bcCountBeforeDup + 1, 'Checklist 3: Server broadcast event hanya 1x');

    // Checklist 6 (F5): Offline update conflict -> server newer wins, KONFLIK logged, status 'konflik' & badge 'Dilewati (server lebih baru)'
    const rowServer = env.DB._tables.orders.find((o) => o.id === 'OFFLINE-FIFO-1');
    const baseOldIso = '2026-01-01T00:00:00.000Z';
    rowServer.status = 'masak';
    rowServer.updated_at = '2026-12-17T12:00:00.000Z';
    let conflictUpdatedEventFired = false;
    kas1.ctx.addEventListener('km-offline-updated', (ev) => {
      if (ev && ev.detail && ev.detail.action === 'conflict') conflictUpdatedEventFired = true;
    });
    const logsBeforeKonflik = env.DB._tables.logs.length;
    kas1.ctx.simpanOrderOffline({
      _type: 'upd',
      _col: 'orders',
      id: 'OFFLINE-FIFO-1',
      data: { status: 'batal', catatan: 'coba ubah' },
      baseUpdatedAt: baseOldIso,
    });
    await kas1.ctx.syncOfflineKasir();
    assert.strictEqual(conflictUpdatedEventFired, true, 'F5: Konflik wajib emit km-offline-updated');
    assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'OFFLINE-FIFO-1').status, 'masak', 'Checklist 6: Data server lebih baru menang');
    assert.ok(env.DB._tables.logs.slice(logsBeforeKonflik).some((l) => l.aksi === 'KONFLIK'), 'Checklist 6: Log KONFLIK dicatat');
    assert.strictEqual(kas1.ctx.getStatusOrderMap(KODE_A)['OFFLINE-FIFO-1'].status, 'konflik', 'F5: statusOrderMap menyimpan status konflik');
    await kas1.ctx.loadAll(kas1.ctx.renderKasir);
    assert.ok(kas1.domMap.listKasir.innerHTML.includes('Dilewati (server lebih baru)'), 'F5: Badge Dilewati tampil di Kasir');

    // Verify Pelayan also renders 'Dilewati (server lebih baru)' for status 'konflik'
    pel1.ctx.setStatusOrderLokal('OFFLINE-FIFO-1', 'konflik', { error: 'Server lebih baru' }, KODE_A);
    await pel1.ctx.loadAll(pel1.ctx.renderPelayan);
    assert.ok(pel1.domMap.listOrderPelayan.innerHTML.includes('Dilewati (server lebih baru)'), 'F5: Badge Dilewati tampil di Pelayan');

    // Also verify selesai_locked conflict sets 'konflik' status
    const resLock = await kas1.ctx.jalankanUpdOfflineDenganKonflik({
      col: 'orders',
      id: 'OFFLINE-LOCK-1',
      data: { status: 'baru' },
      baseUpdatedAt: baseOldIso,
      getRowFn: async () => ({ $id: 'OFFLINE-LOCK-1', status: 'selesai', $updatedAt: '2026-12-17T12:00:00.000Z' }),
      updateRowFn: async () => {},
    });
    assert.strictEqual(resLock.reason, 'selesai_locked');
    assert.strictEqual(kas1.ctx.getStatusOrderMap(KODE_A)['OFFLINE-LOCK-1'].status, 'konflik');

    // Checklist 7 (F1, F3, F4): Queue fails >= 5 retries -> entry kept + 'Gagal' in kasir/pelayan + dapur bar + bos toast 1x/rowId
    kas1.ctx.localStorage.setItem('km_offline_q', '[]');
    kas1.ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-FAIL-5X', meja: 'Meja 2', menu: 'Ayam Gagal', qty: 1, harga: '15000', total: '15000', status: 'baru', pelayan: 'Ani' });
    kas1.setFailOrderCreate(true);
    for (let r = 0; r < 5; r++) {
      await kas1.ctx.syncOfflineKasir({ detail: { respectBackoff: false } });
    }
    kas1.setFailOrderCreate(false);
    const qAfter5 = kas1.ctx.getOfflineQueue(KODE_A);
    assert.strictEqual(qAfter5.length, 1, 'Checklist 7: Item gagal >=5x tidak boleh dihapus dari antrean');
    assert.strictEqual(qAfter5[0].retries, 5);
    kas1.ctx.renderKasir();
    assert.ok(kas1.domMap.listKasir.innerHTML.includes('Gagal') && kas1.domMap.listKasir.innerHTML.includes('Ayam Gagal'), 'F1 Checklist 7: Badge Gagal tampil di Kasir');

    // Verify Pelayan shows 'Gagal' for retries >= 5
    pel1.sharedLs.setItem('km_offline_q', JSON.stringify(qAfter5));
    pel1.ctx.renderPelayan();
    assert.ok(pel1.domMap.listOrderPelayan.innerHTML.includes('Gagal') && pel1.domMap.listOrderPelayan.innerHTML.includes('Ayam Gagal'), 'Checklist 7: Badge Gagal tampil di Pelayan');

    // Verify F3 Dapur indicator shows "N perubahan offline menunggu koneksi (M gagal)"
    dap1.sharedLs.setItem('km_offline_q', JSON.stringify([
      { _qid: 'qd1', kedai: KODE_A, retries: 0, order: { _type: 'upd', _col: 'orders', id: 'OFFLINE-FIFO-1', data: { status: 'siap' } } },
      { _qid: 'qd2', kedai: KODE_A, retries: 5, order: { _type: 'upd', _col: 'orders', id: 'OFFLINE-FIFO-2', data: { status: 'batal' } } },
    ]));
    dap1.ctx.renderDapur();
    assert.ok(dap1.domMap.orderDapur.innerHTML.includes('2 perubahan offline menunggu koneksi (1 gagal)'), 'F3: Indikator dapur wajib tampil "2 perubahan offline menunggu koneksi (1 gagal)"');

    // Verify F4 Bos shows toast once per failed rowId even if km-offline-updated fires twice
    const bosToastCalls = [];
    bos1.ctx.tampilFeedbackBos = (tipe, msg) => { bosToastCalls.push({ tipe, msg }); };
    bos1.sharedLs.setItem('km_offline_q', JSON.stringify(qAfter5));
    bos1.ctx.dispatchEvent(new bos1.ctx.Event('km-offline-updated'));
    bos1.ctx.dispatchEvent(new bos1.ctx.Event('km-offline-updated'));
    assert.strictEqual(bosToastCalls.length, 1, 'F4: Notif gagal di Bos hanya tampil 1x per rowId');
    assert.strictEqual(bosToastCalls[0].tipe, 'error');
    assert.ok(bosToastCalls[0].msg.includes('Ayam Gagal'));

    // Checklist 8: Switch kedai on same device -> old kedai queue NOT sent to new kedai
    const switchEnv = makeL5Env(KODE_B, 'kasir', tokKasB, true);
    switchEnv.sharedLs.setItem('km_offline_q', JSON.stringify([
      { _qid: 'q_old_a', kedai: KODE_A, rowId: 'OFFLINE-ONLY-A', retries: 0, order: { _type: 'create', _col: 'orders', _rowId: 'OFFLINE-ONLY-A', meja: 'Meja 1', menu: 'Nasi Goreng L5', qty: 1 } },
    ]));
    let sentToB = 0;
    await switchEnv.ctx.syncOffline(async () => { sentToB++; return true; });
    assert.strictEqual(sentToB, 0, 'Checklist 8: Ganti kedai tidak boleh mengirim antrean kedai lama');
    assert.strictEqual(switchEnv.ctx.jumlahOffline(), 1, 'Checklist 8: Antrean kedai lama tetap tersimpan aman');

    // Checklist 11 (F6): WS reconnect dispatches km-sync and syncOffline _syncing prevents double flush
    const f6Env = makeL5Env(KODE_A, 'kasir', tokKasA, true);
    loadBootedModule(f6Env.ctx, 'kasir.js');
    await f6Env.ctx.loadAll(f6Env.ctx.renderKasir);
    f6Env.ctx.simpanOrderOffline({ _type: 'create', _col: 'orders', _rowId: 'OFFLINE-F6-RECONN-1', meja: 'Meja 1', menu: 'Nasi Goreng L5', menu_id: 'ma1', qty: 1, harga: '20000', total: '20000', status: 'baru', pelayan: 'Ani' });
    f6Env.ctx.startPush(f6Env.ctx.renderKasir);
    await new Promise((r) => setImmediate(r));
    const f6Ws = f6Env.sockets[0];
    let kmSyncCount = 0;
    f6Env.ctx.addEventListener('km-sync', () => { kmSyncCount++; });
    // Trigger WS onopen + simultaneous 'online' event -> only 1 create HTTP call reaches server (no double flush due to _syncing)
    f6Ws._open();
    f6Env.ctx.dispatchEvent(new f6Env.ctx.Event('online'));
    await f6Env.advance(50);
    await new Promise((r) => setImmediate(r));
    assert.ok(kmSyncCount >= 1, 'F6: WS onopen wajib memicu event km-sync');
    assert.strictEqual(env.DB._tables.orders.filter((o) => o.id === 'OFFLINE-F6-RECONN-1').length, 1, 'Checklist 11: Reconnect + online hanya kirim 1x tanpa double flush');
    assert.strictEqual(f6Env.ctx.jumlahOffline(), 0);
  } finally {
    globalThis.Response = OrigResponse;
    globalThis.WebSocketPair = OrigWebSocketPair;
    globalThis.WebSocketRequestResponsePair = OrigPair;
  }
}

async function testAuthScopedSession() {
  const { default: worker, KedaiRoom, hashPin } = await getWorkerMod();

  // A2 static check: NO list({ prefix: 'shop_sess:' }) without shop code anywhere in worker.mjs
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker.mjs'), 'utf8');
  const authSrc = fs.readFileSync(path.join(ROOT, 'worker/auth.mjs'), 'utf8');
  assert.strictEqual(/prefix:\s*['"]shop_sess:['"]/.test(workerSrc) || /prefix:\s*['"]shop_sess:['"]/.test(authSrc), false, 'worker.mjs dilarang melakukan KV list prefix shop_sess: tanpa kode kedai');

  const OrigResponse = globalThis.Response;
  const OrigWebSocketPair = globalThis.WebSocketPair;
  const OrigPair = globalThis.WebSocketRequestResponsePair;

  class MockWsEndpoint {
    constructor(side) {
      this.side = side;
      this.sent = [];
      this.closed = null;
      this._att = null;
    }
    send(msg) { this.sent.push(String(msg)); }
    close(code, reason) { this.closed = { code, reason: String(reason || '') }; }
    serializeAttachment(v) { this._att = JSON.parse(JSON.stringify(v)); }
    deserializeAttachment() { return this._att ? JSON.parse(JSON.stringify(this._att)) : null; }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const client = new MockWsEndpoint('client');
      const server = new MockWsEndpoint('server');
      server.send = (msg) => { server.sent.push(String(msg)); client.sent.push(String(msg)); };
      return { 0: client, 1: server };
    }
  };
  globalThis.WebSocketRequestResponsePair = class {
    constructor(req, res) { this.request = req; this.response = res; }
  };
  globalThis.Response = class extends OrigResponse {
    constructor(body, init = {}) {
      if (init && init.status === 101) {
        return {
          status: 101,
          ok: false,
          headers: new Headers(init.headers || {}),
          webSocket: init.webSocket,
          async text() { return ''; },
          async json() { return {}; },
        };
      }
      return new OrigResponse(body, init);
    }
  };

  try {
    const kvCalls = [];
    const kvPutMeta = new Map();
    const rawKv = makeMockKv();
    const trackedKv = {
      _map: rawKv._map,
      _putMeta: kvPutMeta,
      async get(k, type) {
        kvCalls.push({ op: 'get', key: k });
        return await rawKv.get(k, type);
      },
      async put(k, v, opts) {
        kvCalls.push({ op: 'put', key: k, opts });
        kvPutMeta.set(k, opts || {});
        return await rawKv.put(k, v, opts);
      },
      async delete(k) {
        kvCalls.push({ op: 'delete', key: k });
        kvPutMeta.delete(k);
        return await rawKv.delete(k);
      },
      async list(opts = {}) {
        kvCalls.push({ op: 'list', prefix: opts.prefix || '' });
        assert.ok(
          !String(opts.prefix || '').startsWith('shop_sess:') || /^shop_sess:[A-Z0-9-]+:$/.test(opts.prefix),
          'KV list shop_sess wajib scoped per kode kedai: ' + opts.prefix
        );
        return await rawKv.list(opts);
      },
    };

    const doStorages = new Map();
    const doSockets = new Map();
    const doInstances = new Map();
    function getDoState(roomKey) {
      if (!doStorages.has(roomKey)) doStorages.set(roomKey, new Map());
      if (!doSockets.has(roomKey)) doSockets.set(roomKey, []);
      const kvMap = doStorages.get(roomKey);
      const sockList = doSockets.get(roomKey);
      const tagsMap = new WeakMap();
      return {
        storage: {
          async get(k) { await Promise.resolve(); return kvMap.has(k) ? kvMap.get(k) : undefined; },
          async put(k, v) { await Promise.resolve(); kvMap.set(k, v); },
        },
        acceptWebSocket(ws, tags = []) {
          sockList.push(ws);
          tagsMap.set(ws, [...tags]);
        },
        getTags(ws) { return tagsMap.get(ws) || []; },
        getWebSockets() { return sockList.filter((s) => !s.closed); },
        setWebSocketAutoResponse() {},
        blockConcurrencyWhile(fn) { return Promise.resolve().then(fn); },
      };
    }

    const KODE_A = 'KM-AUTH-A';
    const KODE_B = 'KM-AUTH-B';
    const env = makeMockWorkerEnv({
      ADMIN_KV: trackedKv,
      tables: {
        licenses: [
          { id: 'la', kode_warung: KODE_A, nama_warung: 'Warung Auth A', email_pembeli: 'a@auth.test', aktif: 1, tier: 'RM 29', sampai_tanggal: '2099-01-01', pin_bos: await hashPin('1234'), max_kasir: 1, max_pelayan: 1, max_dapur: 2, katalog: 1, negara: 'ID', mata_uang: 'IDR' },
          { id: 'lb', kode_warung: KODE_B, nama_warung: 'Warung Auth B', email_pembeli: 'b@auth.test', aktif: 1, tier: 'RM 29', sampai_tanggal: '2099-01-01', pin_bos: await hashPin('5678'), max_kasir: 1, max_pelayan: 1, max_dapur: 2, katalog: 1, negara: 'ID', mata_uang: 'IDR' },
        ],
        stafs: [
          { id: 'sa_kas1', kedai: KODE_A, nama: 'Ani', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
          { id: 'sa_kas2', kedai: KODE_A, nama: 'Citra', peran: 'Kasir', pin: await hashPin('2223'), dapur: '' },
          { id: 'sa_pel1', kedai: KODE_A, nama: 'Budi', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
          { id: 'sa_dap1', kedai: KODE_A, nama: 'Koki A', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur 1' },
          { id: 'sb_kas1', kedai: KODE_B, nama: 'Siti', peran: 'Kasir', pin: await hashPin('4444'), dapur: '' },
        ],
        orders: [],
        menus: [
          { id: 'm_auth_1', kedai: KODE_A, nama: 'Kopi Auth', harga: 10000, modal: 4000, dapur: 'Dapur 1', stok: 50, diskon: 0 },
          { id: 'm_auth_2', kedai: KODE_A, nama: 'Teh Auth', harga: 5000, modal: 2000, dapur: 'Dapur 1', stok: 50, diskon: 0 },
        ],
        mejas: [],
        dapurs: [{ id: 'da1', kedai: KODE_A, nama: 'Dapur 1' }],
        logs: [],
        settings: [],
      },
    });
    env.KEDAI_ROOM = {
      idFromName(name) { return 'room:' + String(name); },
      get(id) {
        const key = String(id);
        if (!doInstances.has(key)) {
          doInstances.set(key, { inst: new KedaiRoom(getDoState(key), env) });
        }
        return {
          fetch(reqOrUrl, init) {
            const req = reqOrUrl instanceof Request ? reqOrUrl : new Request(reqOrUrl, init);
            return doInstances.get(key).inst.fetch(req);
          },
        };
      },
    };

    const waitBg = [];
    const mockCtx = { waitUntil(p) { waitBg.push(Promise.resolve(p)); } };
    async function flushBg() {
      while (waitBg.length) {
        const batch = waitBg.splice(0, waitBg.length);
        await Promise.all(batch);
      }
    }
    const callWithCtx = async (p, m = 'POST', b = null, h = {}) => {
      const req = new Request('https://warungku.test' + p, {
        method: m,
        headers: { 'cf-connecting-ip': '127.0.0.1', ...(b ? { 'Content-Type': 'application/json' } : {}), ...h },
        body: b ? JSON.stringify(b) : undefined,
      });
      const r = await worker.fetch(req, env, mockCtx);
      await flushBg();
      const raw = await r.text();
      let parsed = {};
      try { parsed = JSON.parse(raw); } catch (_) {}
      return { status: r.status, body: parsed, raw, res: r };
    };

    // Seed noise sessions in other shops to verify list prefix ONLY scans target shop
    await env.ADMIN_KV.put('shop_sess:KM-NOISE-1:noisehex1', JSON.stringify({ kode_warung: 'KM-NOISE-1', peran: 'kasir', nama: 'Noise', expiresAt: Date.now() + 86400000 }));
    await env.ADMIN_KV.put('shop_sess:KM-NOISE-2:noisehex2', JSON.stringify({ kode_warung: 'KM-NOISE-2', peran: 'bos', nama: 'Noise2', expiresAt: Date.now() + 86400000 }));

    // 1. Login 4 roles -> token format KODE:randomHex(64), stored under shop_sess:KODE:hex with 7d TTL
    kvCalls.length = 0;
    const lgBosA = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_A, pin: '1234', peran: 'bos' }, { 'cf-connecting-ip': '10.1.0.1' });
    const lgKasA = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_A, pin: '2222', peran: 'kasir' }, { 'cf-connecting-ip': '10.1.0.2' });
    const lgPelA = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_A, pin: '1111', peran: 'pelayan' }, { 'cf-connecting-ip': '10.1.0.3' });
    const lgDapA = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_A, pin: '3333', peran: 'dapur' }, { 'cf-connecting-ip': '10.1.0.4' });
    const lgKasB = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_B, pin: '4444', peran: 'kasir' }, { 'cf-connecting-ip': '10.1.0.5' });

    for (const [label, res, kode] of [
      ['bos A', lgBosA, KODE_A],
      ['kasir A', lgKasA, KODE_A],
      ['pelayan A', lgPelA, KODE_A],
      ['dapur A', lgDapA, KODE_A],
      ['kasir B', lgKasB, KODE_B],
    ]) {
      assert.strictEqual(res.status, 200, 'Login ' + label + ' wajib 200');
      assert.ok(new RegExp('^' + kode + ':[0-9a-f]{64}$').test(res.body.token), 'Token ' + label + ' wajib format KODE:hex64');
      assert.ok(trackedKv._map.has('shop_sess:' + res.body.token), 'Kunci KV wajib shop_sess:KODE:hex');
      assert.strictEqual(kvPutMeta.get('shop_sess:' + res.body.token).expirationTtl, 7 * 24 * 60 * 60);
    }
    const getsDuringLogin = kvCalls.filter((c) => c.op === 'get' && c.key.startsWith('shop_sess:KM-NOISE-'));
    assert.strictEqual(getsDuringLogin.length, 0, 'Login kedai A tidak boleh membaca session kedai lain');

    const tokBosA = lgBosA.body.token;
    let tokKasA = lgKasA.body.token;
    const tokPelA = lgPelA.body.token;
    const tokKasB = lgKasB.body.token;

    // 2. Quota & kick behavior
    // Different kasir (Citra) exceeds max_kasir=1 -> 403 quotaExceeded
    const quotaFail = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_A, pin: '2223', peran: 'kasir' }, { 'cf-connecting-ip': '10.1.0.6' });
    assert.strictEqual(quotaFail.status, 403);
    assert.strictEqual(quotaFail.body.quotaExceeded, true);

    // 3. Valid / fake / expired / cross-shop token verification (1 KV read on hot path)
    kvCalls.length = 0;
    const apiOk = await callWithCtx('/api/order/list', 'POST', { kode_warung: KODE_A }, { Authorization: 'Bearer ' + tokKasA });
    assert.strictEqual(apiOk.status, 200);
    assert.strictEqual(kvCalls.filter((c) => c.op === 'get').length, 1, 'verifyShopSession wajib tetap 1 KV read');

    const apiFake = await callWithCtx('/api/order/list', 'POST', { kode_warung: KODE_A }, { 'X-Shop-Token': KODE_A + ':0000fake' });
    assert.strictEqual(apiFake.status, 401);

    await trackedKv.put('shop_sess:' + KODE_A + ':expiredhex', JSON.stringify({ kode_warung: KODE_A, peran: 'kasir', nama: 'Old', expiresAt: Date.now() - 1000 }));
    const apiExpired = await callWithCtx('/api/order/list', 'POST', { kode_warung: KODE_A }, { 'X-Shop-Token': KODE_A + ':expiredhex' });
    assert.strictEqual(apiExpired.status, 401);

    const apiCross = await callWithCtx('/api/order/list', 'POST', { kode_warung: KODE_B }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(apiCross.status, 403);

    // 4. POST /api/subscribe-ticket validation
    const tktNoAuth = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: KODE_A });
    assert.strictEqual(tktNoAuth.status, 401);

    const tktCrossBody = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: KODE_B }, {
      Authorization: 'Bearer ' + tokKasA,
      'X-Shop-Token': tokKasA,
    });
    assert.strictEqual(tktCrossBody.status, 403, 'Body kode_warung kedai lain wajib ditolak 403');

    // Body empty kode_warung derives kode from session (KM-AUTH-A)
    const tktEmptyBody = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: '' }, {
      Authorization: 'Bearer ' + tokKasA,
    });
    assert.strictEqual(tktEmptyBody.status, 200);
    assert.ok(tktEmptyBody.body.ticket);
    const tktRec = await trackedKv.get('sub_ticket:' + tktEmptyBody.body.ticket, 'json');
    assert.strictEqual(tktRec.kode, KODE_A);
    assert.strictEqual(tktRec.sessionKey, 'shop_sess:' + tokKasA);
    assert.strictEqual(kvPutMeta.get('sub_ticket:' + tktEmptyBody.body.ticket).expirationTtl, 60);

    // Ticket Kedai A for kode B -> 403
    const tktWrongKodeSubscribe = await callWithCtx('/api/subscribe?kode=' + KODE_B + '&ticket=' + encodeURIComponent(tktEmptyBody.body.ticket), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(tktWrongKodeSubscribe.status, 403, 'Tiket kedai A untuk kode B wajib ditolak 403');

    // Valid ticket connects WS & receives order_created broadcast
    const subscribeReal = async (kode, token) => {
      const tr = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: kode }, {
        Authorization: 'Bearer ' + token,
        'X-Shop-Token': token,
      });
      assert.strictEqual(tr.status, 200);
      const req = new Request('https://warungku.test/api/subscribe?kode=' + encodeURIComponent(kode) + '&ticket=' + encodeURIComponent(tr.body.ticket), {
        method: 'GET',
        headers: { Upgrade: 'websocket' },
      });
      const res = await worker.fetch(req, env, mockCtx);
      assert.strictEqual(res.status, 101);
      return { ws: res.webSocket, ticket: tr.body.ticket };
    };

    const kasSub1 = await subscribeReal(KODE_A, tokKasA);
    const pelSub1 = await subscribeReal(KODE_A, tokPelA);
    const bosSub1 = await subscribeReal(KODE_A, tokBosA);
    const kasBSub = await subscribeReal(KODE_B, tokKasB);

    // 5. Reusing ticket 2nd time -> 401; expired ticket (>60s) -> 401; ?token= -> 401
    const reuseRes = await callWithCtx('/api/subscribe?kode=' + KODE_A + '&ticket=' + encodeURIComponent(kasSub1.ticket), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(reuseRes.status, 401, 'Tiket dipakai 2x wajib ditolak 401');

    const expTktRes = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: KODE_A }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(expTktRes.status, 200);
    const expKey = 'sub_ticket:' + expTktRes.body.ticket;
    const expObj = await trackedKv.get(expKey, 'json');
    expObj.expiresAt = Date.now() - 61000;
    await trackedKv.put(expKey, JSON.stringify(expObj));
    const useExpRes = await callWithCtx('/api/subscribe?kode=' + KODE_A + '&ticket=' + encodeURIComponent(expTktRes.body.ticket), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(useExpRes.status, 401, 'Tiket >60 detik wajib ditolak 401');

    const rawTokUrlRes = await callWithCtx('/api/subscribe?kode=' + KODE_A + '&token=' + encodeURIComponent(tokKasA), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(rawTokUrlRes.status, 401, 'Parameter token di URL WS wajib ditolak 401');

    // Verify broadcast event arrives on connected socket
    await callWithCtx('/api/order/create', 'POST', {
      kode_warung: KODE_A,
      rowId: 'ord_auth_1',
      data: { meja: 'Meja 1', menu: 'Kopi Auth', menu_id: 'm_auth_1', qty: 1, harga: '10000', total: '10000' },
    }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(kasSub1.ws.sent.length, 1);
    assert.strictEqual(JSON.parse(kasSub1.ws.sent[0]).type, 'order_created');
    assert.strictEqual(kasBSub.ws.sent.length, 0);

    // 6. Second login for SAME person (Ani) kicks old session AND revokes live socket with close 4001!
    const kas1ServerWs = doSockets.get('room:' + KODE_A)[0];
    const lgKasA2 = await callWithCtx('/api/auth/login-pin', 'POST', { kode_warung: KODE_A, pin: '2222', peran: 'kasir' }, { 'cf-connecting-ip': '10.1.0.9' });
    assert.strictEqual(lgKasA2.status, 200);
    assert.notStrictEqual(lgKasA2.body.token, tokKasA);
    assert.deepStrictEqual(kas1ServerWs.closed, { code: 4001, reason: 'session-revoked' }, 'Kick sesi lama wajib menutup socket lama dgn close 4001');
    const oldTokAfterKick = await callWithCtx('/api/order/list', 'POST', { kode_warung: KODE_A }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(oldTokAfterKick.status, 401);
    tokKasA = lgKasA2.body.token;

    // 7. Token-only logout deletes KV session + revokes live WS (4001) + blocks pre-issued ticket & reconnect, while other staff sockets stay open!
    const kasSub2 = await subscribeReal(KODE_A, tokKasA);
    const preLogoutTicketRes = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: KODE_A }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(preLogoutTicketRes.status, 200);
    const pelSentBeforeLogout = pelSub1.ws.sent.length;
    const bosSentBeforeLogout = bosSub1.ws.sent.length;
    const kas2ServerWs = doSockets.get('room:' + KODE_A).slice(-1)[0];

    // Token-only logout (no body)
    const logoutRes = await callWithCtx('/api/auth/logout', 'POST', null, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(logoutRes.status, 200);
    assert.deepStrictEqual(kas2ServerWs.closed, { code: 4001, reason: 'session-revoked' }, 'Logout wajib menutup WS aktif dgn close 4001');

    // Ticket minted before logout MUST fail 401 because sessionKey is gone
    const preTicketAfterLogout = await callWithCtx('/api/subscribe?kode=' + KODE_A + '&ticket=' + encodeURIComponent(preLogoutTicketRes.body.ticket), 'GET', null, { Upgrade: 'websocket' });
    assert.strictEqual(preTicketAfterLogout.status, 401, 'Reconnect dgn tiket sebelum logout wajib ditolak 401 (sesi mati)');
    const newTicketAfterLogout = await callWithCtx('/api/subscribe-ticket', 'POST', { kode_warung: KODE_A }, { 'X-Shop-Token': tokKasA });
    assert.strictEqual(newTicketAfterLogout.status, 401, 'Minta tiket setelah logout wajib ditolak 401');

    // Other roles (Pelayan, Bos) remain connected and continue receiving broadcasts
    const kas2SentBeforeBc = kasSub2.ws.sent.length;
    await callWithCtx('/api/order/create', 'POST', {
      kode_warung: KODE_A,
      rowId: 'ord_auth_2',
      data: { meja: 'Meja 2', menu: 'Teh Auth', menu_id: 'm_auth_2', qty: 1, harga: '5000', total: '5000' },
    }, { 'X-Shop-Token': tokPelA });
    assert.strictEqual(kasSub2.ws.sent.length, kas2SentBeforeBc, 'Socket yang sudah dicabut tidak boleh menerima event lagi');
    assert.strictEqual(pelSub1.ws.sent.length, pelSentBeforeLogout + 1, 'Socket Pelayan tetap hidup saat Kasir logout');
    assert.strictEqual(bosSub1.ws.sent.length, bosSentBeforeLogout + 1, 'Socket Bos tetap hidup saat Kasir logout');

    // 8. Public requests to internal DO paths rejected before DO; direct DO without X-Kedai-Internal rejected
    for (const p of ['/__internal/revoke', '//__internal/revoke', '/__internal/broadcast', '/__internal/subscribe']) {
      const r = await callWithCtx(p, 'POST', { kode: KODE_A, peran: 'bos', nama: 'BOS' }, { 'X-Kedai-Internal': '1' });
      assert.strictEqual(r.status, 403, 'Request publik ke ' + p + ' wajib ditolak 403');
    }
    const directRevokeNoHdr = await env.KEDAI_ROOM.get(env.KEDAI_ROOM.idFromName(KODE_A)).fetch('https://kedai-room.internal/__internal/revoke', {
      method: 'POST',
      body: JSON.stringify({ kode: KODE_A, peran: 'bos', nama: 'BOS' }),
    });
    assert.strictEqual(directRevokeNoHdr.status, 403, 'DO /__internal/revoke tanpa header X-Kedai-Internal wajib ditolak 403');

    // 9. Client subscribe.js: async ticket exchange, no token in WS URL, connecting guard prevents duplicate ticket fetch, fail -> scheduleReconnect
    {
      const sockets = [];
      let ticketFetchCalls = 0;
      let releaseTicketFetch = null;
      let forceFailTicket = false;
      const tasks = new Map();
      let now = 5000;
      let tid = 1;
      class ClientMockWs {
        constructor(u) { this.url = u; this.readyState = 0; this.sent = []; sockets.push(this); }
        send(m) { this.sent.push(m); }
        close() { this.readyState = 3; }
      }
      const statusEl = { innerHTML: '' };
      const ctx = makeBrowserEnv({
        fetch: async (u, opts = {}) => {
          if (String(u) === '/api/subscribe-ticket') {
            ticketFetchCalls++;
            assert.strictEqual(opts.headers.Authorization, 'Bearer ' + tokBosA);
            assert.strictEqual(opts.headers['X-Shop-Token'], tokBosA);
            assert.strictEqual(JSON.parse(opts.body).kode_warung, KODE_A);
            if (releaseTicketFetch) {
              await new Promise((r) => { releaseTicketFetch = r; });
            }
            if (forceFailTicket) {
              return { ok: false, status: 401, json: async () => ({ ok: false, error: 'Unauthorized' }) };
            }
            return { ok: true, status: 200, json: async () => ({ ok: true, ticket: 'tkt_client_123' }) };
          }
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
      });
      ctx.WebSocket = ClientMockWs;
      ctx.location = { protocol: 'https:', host: 'kasirmudah.test', origin: 'https://kasirmudah.test', pathname: '/', search: '', href: '' };
      const winEv = {};
      ctx.addEventListener = (e, fn) => { (winEv[e] = winEv[e] || []).push(fn); };
      ctx.removeEventListener = (e, fn) => { if (winEv[e]) winEv[e] = winEv[e].filter((f) => f !== fn); };
      ctx.setTimeout = (fn, d = 0) => { const id = tid++; tasks.set(id, { at: now + d, fn }); return id; };
      ctx.clearTimeout = (id) => tasks.delete(id);
      ctx.setInterval = () => 999;
      ctx.clearInterval = () => {};
      ctx.document = { ...ctx.document, getElementById: (id) => (id === 'statusRealtime' ? statusEl : { innerHTML: '', innerText: '', style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } }) };

      loadScript(ctx, 'subscribe.js');
      // Hold ticket fetch in-flight while firing online event -> connecting guard must prevent 2nd ticket fetch
      let gateRes;
      const origGate = new Promise((r) => { gateRes = r; });
      const heldFetch = ctx.fetch;
      let useGate = true;
      ctx.fetch = async (u, opts) => {
        if (useGate && String(u) === '/api/subscribe-ticket') {
          ticketFetchCalls++;
          await origGate;
          return { ok: true, status: 200, json: async () => ({ ok: true, ticket: 'tkt_guard_1' }) };
        }
        return heldFetch(u, opts);
      };

      ctx.KMSubscribe.start({ kode: KODE_A, role: 'bos', token: () => tokBosA, sync: async () => {}, applyEvent: () => {}, statusEl: 'statusRealtime' });
      for (const fn of (winEv.online || [])) fn({ type: 'online' });
      assert.strictEqual(ticketFetchCalls, 1, 'Guard connecting wajib cegah fetch /api/subscribe-ticket dobel');
      gateRes();
      await new Promise((r) => setImmediate(r));
      assert.strictEqual(sockets.length, 1);
      assert.strictEqual(sockets[0].url, 'wss://kasirmudah.test/api/subscribe?kode=' + KODE_A + '&ticket=tkt_guard_1');
      assert.ok(!sockets[0].url.includes(tokBosA) && !sockets[0].url.includes('token='), 'Token asli tidak boleh ada di URL WS');
      ctx.KMSubscribe.stop();

      // Ticket fetch failure -> scheduleReconnect sets status reconnecting
      useGate = false;
      forceFailTicket = true;
      tasks.clear();
      ctx.KMSubscribe.start({ kode: KODE_A, role: 'bos', token: () => tokBosA, sync: async () => {}, applyEvent: () => {}, statusEl: 'statusRealtime' });
      await new Promise((r) => setImmediate(r));
      assert.ok(statusEl.innerHTML.includes('menyambung ulang'), 'Gagal fetch tiket wajib masuk scheduleReconnect');
      assert.ok(tasks.size >= 1, 'Reconnect timer wajib dijadwalkan saat gagal fetch tiket');
      ctx.KMSubscribe.stop();
    }
  } finally {
    globalThis.Response = OrigResponse;
    globalThis.WebSocketPair = OrigWebSocketPair;
    globalThis.WebSocketRequestResponsePair = OrigPair;
  }
}

async function testBackupMaksimalD1R2() {
  const nodeCrypto = require('node:crypto');
  const os = require('node:os');
  const prevFetch = global.fetch;
  const { default: worker, runBackup, Sha256Streamer } = await getWorkerMod();
  const restoreMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'restore.mjs')).href);

  // 0. Sha256Streamer matches Node crypto across edge sizes & arbitrary chunk splits
  for (const sample of [
    Buffer.alloc(0),
    Buffer.from('a'),
    Buffer.alloc(55, 0x61),
    Buffer.alloc(56, 0x62),
    Buffer.alloc(64, 0x63),
    Buffer.alloc(65, 0x64),
    nodeCrypto.randomBytes(131079),
  ]) {
    const streamer = new Sha256Streamer();
    for (let pos = 0; pos < sample.length; pos += 17) {
      streamer.update(sample.subarray(pos, Math.min(pos + 17, sample.length)));
    }
    const expected = nodeCrypto.createHash('sha256').update(sample).digest('hex');
    assert.strictEqual(streamer.digestHex(), expected, 'Sha256Streamer wajib cocok 100% dengan SHA-256 standar');
  }

  const baseTables = {
    licenses: [
      { id: 'lic1', kode_warung: 'KEDAI1', aktif: 1, sampai_tanggal: '2027-01-01' },
      { id: 'lic2', kode_warung: 'KEDAI2', aktif: 1, sampai_tanggal: '2027-01-01' },
    ],
    orders: [
      { id: 'ord1', kedai: 'KEDAI1', meja: 'Meja 1', menu: 'Teh', qty: 1, status: 'selesai' },
      { id: 'ord2', kedai: 'KEDAI2', meja: 'Meja 2', menu: 'Kopi', qty: 2, status: 'baru' },
      { id: 'ord3', kedai: 'KEDAI2', meja: 'Meja 3', menu: 'Roti', qty: 1, status: 'baru' },
    ],
    menus: [
      { id: 'mn1', kedai: 'KEDAI1', nama: 'Teh', harga: 5 },
    ],
  };

  try {
    // 1. Sukses (polling 2x -> complete, gzip stream, SHA-256, manifest, COUNT, logs BACKUP_OK, admin auth + endpoints)
    {
      const env = makeMockWorkerEnv({
        ADMIN_PASSWORD: 'adm-backup-pass',
        RESEND_API_KEY: 're_live_bak',
        CF_API_TOKEN: 'cf_tok_ok',
        CF_ACCOUNT_ID: 'acc_ok_123',
        BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
        tables: baseTables,
      });

      const sqlPayload = '-- D1 SQL EXPORT TEST\n' + 'INSERT INTO orders VALUES ("ord1");\n'.repeat(120);
      let pollSeq = 0;
      let exportCalls = 0;
      let alertEmails = [];
      global.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u === 'https://api.cloudflare.com/client/v4/accounts/acc_ok_123/d1/database/2dc94108-66c4-4767-b0a1-23f86d14283c/export') {
          exportCalls++;
          assert.strictEqual(opts.headers.Authorization, 'Bearer cf_tok_ok');
          pollSeq++;
          if (pollSeq === 1) {
            return new Response(JSON.stringify({
              success: true,
              result: { status: 'polling', current_bookmark: 'bm_step_1' },
            }), { status: 200 });
          }
          const reqBody = JSON.parse(opts.body);
          assert.strictEqual(reqBody.current_bookmark, 'bm_step_1');
          return new Response(JSON.stringify({
            success: true,
            result: {
              status: 'complete',
              at_bookmark: 'bm_step_2',
              result: { filename: 'warung-1.sql', signed_url: 'https://r2-signed.mock.test/warung-1.sql' },
            },
          }), { status: 200 });
        }
        if (u === 'https://r2-signed.mock.test/warung-1.sql') {
          // Stream in multiple chunks
          const rawBytes = new TextEncoder().encode(sqlPayload);
          const stream = new ReadableStream({
            start(c) {
              const mid = Math.floor(rawBytes.byteLength / 2);
              c.enqueue(rawBytes.subarray(0, mid));
              c.enqueue(rawBytes.subarray(mid));
              c.close();
            },
          });
          return new Response(stream, { status: 200 });
        }
        if (u === 'https://api.resend.com/emails') {
          alertEmails.push(JSON.parse(opts.body));
          return new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
        }
        throw new Error('Unexpected fetch in test 1: ' + u);
      };

      // Non-admin blocked 401
      const noAuthStatus = await callWorker(worker, env, '/api/admin/backup/status', 'GET');
      assert.strictEqual(noAuthStatus.status, 401);
      const noAuthTrigger = await callWorker(worker, env, '/api/admin/backup/trigger', 'POST');
      assert.strictEqual(noAuthTrigger.status, 401);

      // Login admin -> trigger backup on non-Monday non-1st (Thursday 2026-12-17 MYT = 2026-12-16T19:00:00Z)
      const admLogin = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'adm-backup-pass' });
      assert.strictEqual(admLogin.status, 200);
      const admHdr = { 'X-Admin-Token': admLogin.body.token };

      const res = await runBackup(env, { now: '2026-12-16T19:00:00.000Z', pollIntervalMs: 0 });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.status, 'BACKUP_OK');
      assert.strictEqual(exportCalls, 2); // 1 init + 1 poll -> complete
      assert.strictEqual(res.dailyKey, 'daily/2026-12-16.sql.gz');
      assert.strictEqual(res.weeklyKey, null);
      assert.strictEqual(res.monthlyKey, null);
      assert.strictEqual(res.manifestKey, 'backup-meta/2026-12-16.json');
      assert.deepStrictEqual(res.counts, { licenses: 2, orders: 3, menus: 1 });
      assert.strictEqual(alertEmails.length, 0);

      // Verify gz bytes + sha256 match independently
      const gzObj = await env.BACKUP_BUCKET.get('daily/2026-12-16.sql.gz');
      const gzBuf = Buffer.from(await gzObj.arrayBuffer());
      const indepSha = nodeCrypto.createHash('sha256').update(gzBuf).digest('hex');
      const manifest = await (await env.BACKUP_BUCKET.get('backup-meta/2026-12-16.json')).json();
      assert.strictEqual(manifest.sha256, indepSha, 'Hash manifest wajib cocok persis dengan SHA-256 file .sql.gz');
      assert.strictEqual(manifest.gzBytes, gzBuf.byteLength);
      assert.deepStrictEqual(manifest.counts, { licenses: 2, orders: 3, menus: 1 });
      const decompressed = await new Response(gzObj.body.pipeThrough(new DecompressionStream('gzip'))).text();
      assert.strictEqual(decompressed, sqlPayload);

      // D1 logs has BACKUP_OK
      const okLog = env.DB._tables.logs.find((l) => l.aksi === 'BACKUP_OK');
      assert.ok(okLog, 'Baris log BACKUP_OK wajib tercatat di D1 logs');

      // GET /api/admin/backup/status returns durable status without leaking secrets
      const statusRes = await callWorker(worker, env, '/api/admin/backup/status', 'GET', null, admHdr);
      assert.strictEqual(statusRes.status, 200);
      assert.strictEqual(statusRes.body.lastBackup.status, 'BACKUP_OK');
      assert.strictEqual(statusRes.body.lastBackup.sizeBytes, gzBuf.byteLength);
      assert.strictEqual(statusRes.body.secretsConfigured.cfApiToken, true);
      assert.strictEqual(statusRes.body.secretsConfigured.cfAccountId, true);
      assert.strictEqual(statusRes.body.secretsConfigured.backupAlertEmail, true);
      const rawStatusText = JSON.stringify(statusRes.body);
      assert.ok(!rawStatusText.includes('cf_tok_ok') && !rawStatusText.includes('alert@kasirmudah.app'), 'Status endpoint dilarang membocorkan secret');

      // Test scripts/restore.mjs: matching hash succeeds, tampered hash aborts, count mismatch aborts, prod guard blocks
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'km-bak-test-'));
      const tmpGz = path.join(tmpDir, '2026-12-17.sql.gz');
      const tmpMeta = path.join(tmpDir, '2026-12-17.json');
      fs.writeFileSync(tmpGz, gzBuf);
      fs.writeFileSync(tmpMeta, JSON.stringify(manifest));

      let wranglerExecCalls = [];
      const restoreOk = await restoreMod.runRestoreHelper({
        gzPath: tmpGz,
        manifestPath: tmpMeta,
        dummyDb: 'warung-1-restore-test',
        workDir: tmpDir,
        execWrangler: (args) => {
          wranglerExecCalls.push(args);
          if (args.includes('--json')) {
            return JSON.stringify([{ results: [
              { tbl: 'licenses', cnt: 2 },
              { tbl: 'orders', cnt: 3 },
              { tbl: 'menus', cnt: 1 },
            ] }]);
          }
          return 'ok';
        },
      });
      assert.strictEqual(restoreOk.ok, true);
      assert.strictEqual(restoreOk.verifiedHash, indepSha);
      assert.strictEqual(wranglerExecCalls.length, 2);

      // Tamper 1 byte -> HASH_MISMATCH before any wrangler execute
      const tamperedGz = path.join(tmpDir, 'tampered.sql.gz');
      const badBuf = Buffer.from(gzBuf);
      badBuf[badBuf.length - 1] ^= 0xff;
      fs.writeFileSync(tamperedGz, badBuf);
      let tamperExecCount = 0;
      await assert.rejects(
        () => restoreMod.runRestoreHelper({
          gzPath: tamperedGz,
          manifestPath: tmpMeta,
          dummyDb: 'warung-1-restore-test',
          workDir: tmpDir,
          execWrangler: () => { tamperExecCount++; return 'ok'; },
        }),
        /HASH_MISMATCH/
      );
      assert.strictEqual(tamperExecCount, 0, 'Hash tidak cocok wajib berhenti sebelum restore');

      // Count mismatch -> COUNT_MISMATCH
      await assert.rejects(
        () => restoreMod.runRestoreHelper({
          gzPath: tmpGz,
          manifestPath: tmpMeta,
          dummyDb: 'warung-1-restore-test',
          workDir: tmpDir,
          execWrangler: (args) => args.includes('--json')
            ? JSON.stringify([{ results: [{ tbl: 'licenses', cnt: 2 }, { tbl: 'orders', cnt: 99 }, { tbl: 'menus', cnt: 1 }] }])
            : 'ok',
        }),
        /COUNT_MISMATCH/
      );

      // Production safety guard
      await assert.rejects(
        () => restoreMod.runRestoreHelper({ gzPath: tmpGz, manifestPath: tmpMeta, dummyDb: 'warung-1', workDir: tmpDir }),
        /warung-1/
      );
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // 2. Salinan weekly (Senin) & monthly (tanggal 1) TANPA export kedua (Koreksi 3)
    {
      const checkCopyRun = async (isoUtc, expDaily, expWeekly, expMonthly) => {
        const env = makeMockWorkerEnv({
          RESEND_API_KEY: 're_live_copy',
          CF_API_TOKEN: 'cf_tok_copy',
          CF_ACCOUNT_ID: 'acc_copy',
          BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
          tables: baseTables,
        });
        let exportApiCalls = 0;
        const sqlSample = 'INSERT INTO menus VALUES ("mn1");\n'.repeat(20);
        global.fetch = async (url) => {
          const u = String(url);
          if (u.endsWith('/export')) {
            exportApiCalls++;
            return new Response(JSON.stringify({
              success: true,
              result: { status: 'complete', result: { signed_url: 'https://r2-signed.mock.test/copy.sql' } },
            }), { status: 200 });
          }
          if (u === 'https://r2-signed.mock.test/copy.sql') {
            return new Response(sqlSample, { status: 200 });
          }
          throw new Error('Unexpected fetch: ' + u);
        };
        const res = await runBackup(env, { now: isoUtc, pollIntervalMs: 0 });
        assert.strictEqual(res.ok, true);
        assert.strictEqual(exportApiCalls, 1, 'DILARANG export lebih dari 1x per malam untuk ' + isoUtc);
        assert.strictEqual(res.dailyKey, expDaily);
        assert.strictEqual(res.weeklyKey, expWeekly);
        assert.strictEqual(res.monthlyKey, expMonthly);
        const dailyBuf = Buffer.from(await (await env.BACKUP_BUCKET.get(expDaily)).arrayBuffer());
        if (expWeekly) {
          const wBuf = Buffer.from(await (await env.BACKUP_BUCKET.get(expWeekly)).arrayBuffer());
          assert.ok(wBuf.equals(dailyBuf), 'Salinan weekly wajib identik byte-for-byte dengan daily');
        }
        if (expMonthly) {
          const mBuf = Buffer.from(await (await env.BACKUP_BUCKET.get(expMonthly)).arrayBuffer());
          assert.ok(mBuf.equals(dailyBuf), 'Salinan monthly wajib identik byte-for-byte dengan daily');
        }
      };

      // Senin 2026-12-21 UTC -> daily + weekly/2026-W52
      await checkCopyRun('2026-12-21T03:00:00.000Z', 'daily/2026-12-21.sql.gz', 'weekly/2026-W52.sql.gz', null);
      // Tanggal 1 (Jumat) 2027-01-01 UTC -> daily + monthly/2027-01
      await checkCopyRun('2027-01-01T03:00:00.000Z', 'daily/2027-01-01.sql.gz', null, 'monthly/2027-01.sql.gz');
      // Senin + Tanggal 1 (2026-06-01 UTC) -> daily + weekly + monthly, tetap 1x export
      await checkCopyRun('2026-06-01T03:00:00.000Z', 'daily/2026-06-01.sql.gz', 'weekly/2026-W23.sql.gz', 'monthly/2026-06.sql.gz');
    }

    // 3. Key hari ini sudah ada -> berhenti, tidak menimpa, tidak panggil export
    {
      const existingBytes = Buffer.from('existing-immutable-backup');
      const env = makeMockWorkerEnv({
        CF_API_TOKEN: 'cf_tok_skip',
        CF_ACCOUNT_ID: 'acc_skip',
        BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
        tables: baseTables,
        BACKUP_BUCKET: makeMockR2Bucket({ 'daily/2026-12-16.sql.gz': existingBytes }),
      });
      let fetchCalled = 0;
      global.fetch = async () => { fetchCalled++; throw new Error('Should not call fetch when key exists'); };
      const res = await runBackup(env, { now: '2026-12-16T19:00:00.000Z', pollIntervalMs: 0 });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.skipped, true);
      assert.strictEqual(res.status, 'BACKUP_SKIP');
      assert.strictEqual(fetchCalled, 0);
      const afterBuf = Buffer.from(await (await env.BACKUP_BUCKET.get('daily/2026-12-16.sql.gz')).arrayBuffer());
      assert.ok(afterBuf.equals(existingBytes), 'File harian yang sudah ada tidak boleh tertimpa');
      assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BACKUP_SKIP'));
    }

    // 4. Secret hilang -> BACKUP_FAIL + aplikasi utama tetap berjalan normal
    {
      const env = makeMockWorkerEnv({ tables: baseTables });
      const res = await runBackup(env, { now: '2026-12-16T19:00:00.000Z' });
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.status, 'BACKUP_FAIL');
      assert.ok(res.error.includes('CF_API_TOKEN') && res.error.includes('CF_ACCOUNT_ID') && res.error.includes('BACKUP_ALERT_EMAIL'));
      assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BACKUP_FAIL'));
      const health = await callWorker(worker, env, '/api/health', 'GET');
      assert.strictEqual(health.status, 200, 'Backup gagal karena secret hilang tidak boleh mengganggu aplikasi utama');
    }

    // 5. Export gagal -> BACKUP_FAIL + log D1 + alert Resend
    {
      const env = makeMockWorkerEnv({
        RESEND_API_KEY: 're_live_fail',
        CF_API_TOKEN: 'cf_tok_fail',
        CF_ACCOUNT_ID: 'acc_fail',
        BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
        ADMIN_PASSWORD: 'adm',
        tables: baseTables,
      });
      const sentAlerts = [];
      global.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.endsWith('/export')) {
          return new Response(JSON.stringify({ success: false, errors: [{ message: 'D1 busy' }] }), { status: 500 });
        }
        if (u === 'https://api.resend.com/emails') {
          sentAlerts.push(JSON.parse(opts.body));
          return new Response(JSON.stringify({ id: 'alert_1' }), { status: 200 });
        }
        throw new Error('Unexpected fetch: ' + u);
      };
      const admLogin = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'adm' });
      const trigRes = await callWorker(worker, env, '/api/admin/backup/trigger', 'POST', null, { 'X-Admin-Token': admLogin.body.token });
      assert.strictEqual(trigRes.status, 502);
      assert.strictEqual(trigRes.body.ok, false);
      assert.strictEqual(trigRes.body.status, 'BACKUP_FAIL');
      assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BACKUP_FAIL'));
      assert.strictEqual(sentAlerts.length, 1);
      assert.deepStrictEqual(sentAlerts[0].to, ['alert@kasirmudah.app']);
      assert.ok(sentAlerts[0].subject.includes('BACKUP_FAIL'));
    }

    // 6. Rem ukuran file (> maxFileBytes) & rem bucket (> 25 GB) -> abort + BACKUP_FAIL + Resend alert
    {
      // 6a. Rem file gz melebihi batas
      const bucket = makeMockR2Bucket();
      const env = makeMockWorkerEnv({
        RESEND_API_KEY: 're_live_sz',
        CF_API_TOKEN: 'cf_tok_sz',
        CF_ACCOUNT_ID: 'acc_sz',
        BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
        tables: baseTables,
        BACKUP_BUCKET: bucket,
      });
      const sentAlerts = [];
      const bigRandom = nodeCrypto.randomBytes(64 * 1024); // incompressible random bytes -> gz > 64KB
      global.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.endsWith('/export')) {
          return new Response(JSON.stringify({
            success: true,
            result: { status: 'complete', result: { signed_url: 'https://r2-signed.mock.test/big.sql' } },
          }), { status: 200 });
        }
        if (u === 'https://r2-signed.mock.test/big.sql') {
          return new Response(bigRandom, { status: 200 });
        }
        if (u === 'https://api.resend.com/emails') {
          sentAlerts.push(JSON.parse(opts.body));
          return new Response(JSON.stringify({ id: 'alert_sz' }), { status: 200 });
        }
        throw new Error('Unexpected fetch: ' + u);
      };
      const resFileBrake = await runBackup(env, {
        now: '2026-12-16T19:00:00.000Z',
        pollIntervalMs: 0,
        maxFileBytes: 16 * 1024, // 16 KB test limit -> trips on >64 KB incompressible gz
      });
      assert.strictEqual(resFileBrake.ok, false);
      assert.strictEqual(resFileBrake.status, 'BACKUP_FAIL');
      assert.ok(resFileBrake.error.includes('Rem ukuran file trip'));
      assert.strictEqual(bucket._stats.abortedCount, 1, 'Multipart upload wajib di-abort saat file melebihi batas');
      assert.strictEqual(await bucket.get('daily/2026-12-16.sql.gz'), null, 'File yang dibatalkan tidak boleh tersisa di R2');
      assert.strictEqual(sentAlerts.length, 1);

      // 6b. Rem total bucket > 25 GB sebelum export -> berhenti tanpa memanggil /export
      const fullBucket = makeMockR2Bucket({
        'daily/2026-12-10.sql.gz': { size: 25 * 1024 * 1024 * 1024 + 1024 },
      });
      const envFull = makeMockWorkerEnv({
        RESEND_API_KEY: 're_live_bkt',
        CF_API_TOKEN: 'cf_tok_bkt',
        CF_ACCOUNT_ID: 'acc_bkt',
        BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
        tables: baseTables,
        BACKUP_BUCKET: fullBucket,
      });
      let exportCalledOnFull = 0;
      const bktAlerts = [];
      global.fetch = async (url, opts = {}) => {
        if (String(url).endsWith('/export')) { exportCalledOnFull++; return new Response('{}', { status: 200 }); }
        if (String(url) === 'https://api.resend.com/emails') {
          bktAlerts.push(JSON.parse(opts.body));
          return new Response(JSON.stringify({ id: 'alert_bkt' }), { status: 200 });
        }
        throw new Error('Unexpected fetch: ' + url);
      };
      const resBktBrake = await runBackup(envFull, { now: '2026-12-16T19:00:00.000Z' });
      assert.strictEqual(resBktBrake.ok, false);
      assert.strictEqual(resBktBrake.status, 'BACKUP_FAIL');
      assert.ok(resBktBrake.error.includes('Rem ukuran bucket trip'));
      assert.strictEqual(exportCalledOnFull, 0, 'Bucket > 25 GB wajib berhenti sebelum memanggil /export');
      assert.strictEqual(bktAlerts.length, 1);
    }

    // 7. Rem durasi (> 12 menit) -> export dibatalkan -> BACKUP_FAIL + alert Resend
    {
      const env = makeMockWorkerEnv({
        RESEND_API_KEY: 're_live_dur',
        CF_API_TOKEN: 'cf_tok_dur',
        CF_ACCOUNT_ID: 'acc_dur',
        BACKUP_ALERT_EMAIL: 'alert@kasirmudah.app',
        tables: baseTables,
      });
      let simNow = 1765911600000;
      let pollCalls = 0;
      const durAlerts = [];
      global.fetch = async (url, opts = {}) => {
        const u = String(url);
        if (u.endsWith('/export')) {
          pollCalls++;
          simNow += 13 * 60 * 1000; // lompat +13 menit saat polling pertama
          return new Response(JSON.stringify({
            success: true,
            result: { status: 'polling', current_bookmark: 'bm_slow' },
          }), { status: 200 });
        }
        if (u === 'https://api.resend.com/emails') {
          durAlerts.push(JSON.parse(opts.body));
          return new Response(JSON.stringify({ id: 'alert_dur' }), { status: 200 });
        }
        throw new Error('Unexpected fetch: ' + u);
      };
      const resDur = await runBackup(env, {
        now: '2026-12-16T19:00:00.000Z',
        nowMs: () => simNow,
        pollIntervalMs: 0,
      });
      assert.strictEqual(resDur.ok, false);
      assert.strictEqual(resDur.status, 'BACKUP_FAIL');
      assert.ok(resDur.error.includes('Rem durasi trip'));
      assert.strictEqual(pollCalls, 1);
      assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BACKUP_FAIL'));
      assert.strictEqual(durAlerts.length, 1);
    }

    // 8. Cron scheduled() berjalan aman dan tidak melempar unhandled rejection meski gagal
    {
      const env = makeMockWorkerEnv({ tables: baseTables });
      const waitList = [];
      await worker.scheduled({ cron: '0 19 * * *' }, env, { waitUntil: (p) => waitList.push(p) });
      await Promise.all(waitList);
      assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BACKUP_FAIL' && l.oleh === 'cron'));
    }
  } finally {
    global.fetch = prevFetch;
  }
}

async function testFondasiStokPutaran1() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE = 'KM-STOK-1';
  const KODE_LAIN = 'KM-STOK-2';
  const env = makeMockWorkerEnv({
    PAYMENT_WEBHOOK_SECRET: 'wh_stok_test',
    tables: {
      licenses: [
        { id: 'ls1', kode_warung: KODE, nama_warung: 'Warung Stok 1', email_pembeli: 's1@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: await hashPin('1234'), katalog: 1, negara: 'MY', mata_uang: 'MYR' },
        { id: 'ls2', kode_warung: KODE_LAIN, nama_warung: 'Warung Stok 2', email_pembeli: 's2@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: await hashPin('5678'), katalog: 1, negara: 'MY', mata_uang: 'MYR' },
      ],
      stafs: [
        { id: 'st_kas', kedai: KODE, nama: 'Ani', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_pel', kedai: KODE, nama: 'Budi', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_dap', kedai: KODE, nama: 'Chef', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur 1' },
      ],
    },
  });
  const loginBos = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '1234', peran: 'bos' });
  const loginBosLain = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_LAIN, pin: '5678', peran: 'bos' });
  const loginKas = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '2222', peran: 'kasir' });
  const loginPel = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '1111', peran: 'pelayan' });
  const loginDap = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '3333', peran: 'dapur' });
  const hBos = { 'X-Shop-Token': loginBos.body.token };
  const hBosLain = { 'X-Shop-Token': loginBosLain.body.token };
  const hKas = { 'X-Shop-Token': loginKas.body.token };
  const hPel = { 'X-Shop-Token': loginPel.body.token };
  const hDap = { 'X-Shop-Token': loginDap.body.token };

  // 1. Menu create tanpa stok -> stok 0, 0 pergerakan_stok
  const m0 = await callWorker(worker, env, '/api/menu/create', 'POST', {
    kode_warung: KODE,
    rowId: 'mn_stok_0',
    data: { nama: 'Menu Nol', harga: 10000, dapur: 'Dapur 1', cara_stok: 'porsi' },
  }, hBos);
  assert.strictEqual(m0.status, 200);
  assert.strictEqual(m0.body.row.stok, 0);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, 0);

  // 2. Menu create dengan stok 10 -> stok 10 + 1 baris 'awal'
  const m1 = await callWorker(worker, env, '/api/menu/create', 'POST', {
    kode_warung: KODE,
    rowId: 'mn_stok_1',
    data: { nama: 'Nasi Lemak', harga: 15000, dapur: 'Dapur 1', stok: 10, cara_stok: 'porsi' },
  }, hBos);
  assert.strictEqual(m1.status, 200);
  assert.strictEqual(m1.body.row.stok, 10);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, 1);
  assert.strictEqual(env.DB._tables.pergerakan_stok[0].jenis, 'awal');
  assert.strictEqual(env.DB._tables.pergerakan_stok[0].qty, 10);
  assert.strictEqual(env.DB._tables.pergerakan_stok[0].stok_sebelum, 0);
  assert.strictEqual(env.DB._tables.pergerakan_stok[0].stok_sesudah, 10);

  // Menu kedai lain
  const mLain = await callWorker(worker, env, '/api/menu/create', 'POST', {
    kode_warung: KODE_LAIN,
    rowId: 'mn_lain_1',
    data: { nama: 'Nasi Lemak', harga: 15000, dapur: 'Dapur 1', stok: 10, cara_stok: 'porsi' },
  }, hBosLain);
  assert.strictEqual(mLain.status, 200);

  // 3. Menu update stok 10 -> 15 ('masuk') lalu 15 -> 12 ('penyesuaian')
  const uUp = await callWorker(worker, env, '/api/menu/update', 'POST', {
    kode_warung: KODE,
    id: 'mn_stok_1',
    data: { stok: 15, sebab: 'Restok pagi' },
  }, hBos);
  assert.strictEqual(uUp.status, 200);
  assert.strictEqual(uUp.body.row.stok, 15);
  const psMasuk = env.DB._tables.pergerakan_stok.slice(-1)[0];
  assert.strictEqual(psMasuk.jenis, 'masuk');
  assert.strictEqual(psMasuk.qty, 5);
  assert.strictEqual(psMasuk.stok_sebelum, 10);
  assert.strictEqual(psMasuk.stok_sesudah, 15);
  assert.strictEqual(psMasuk.sebab, 'Restok pagi');

  const uDown = await callWorker(worker, env, '/api/menu/update', 'POST', {
    kode_warung: KODE,
    id: 'mn_stok_1',
    data: { stok: 12, sebab: 'Rusak 3 porsi' },
  }, hBos);
  assert.strictEqual(uDown.status, 200);
  assert.strictEqual(uDown.body.row.stok, 12);
  const psAdj = env.DB._tables.pergerakan_stok.slice(-1)[0];
  assert.strictEqual(psAdj.jenis, 'penyesuaian');
  assert.strictEqual(psAdj.qty, -3);
  assert.strictEqual(psAdj.stok_sebelum, 15);
  assert.strictEqual(psAdj.stok_sesudah, 12);

  // 4. Reject order tanpa menu_id (400) dan menu_id kedai lain / tidak ada (404)
  const noMid = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', qty: 1, harga: '15000', total: '15000' },
  }, hPel);
  assert.strictEqual(noMid.status, 400);

  const crossMid = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_lain_1', qty: 1, harga: '15000', total: '15000' },
  }, hPel);
  assert.strictEqual(crossMid.status, 404);

  // 5. Order gagal saat stok tidak cukup
  const overOrd = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ord_over',
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_stok_1', qty: 13, harga: '15000', total: '195000' },
  }, hPel);
  assert.strictEqual(overOrd.status, 400);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 12);

  // 6. Order sukses memotong stok saat dibuat + ganti nama menu tetap retur ke menu_id yang benar saat batal dari 'baru'
  const okOrd = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ord_p1_1',
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_stok_1', qty: 3, harga: '15000', total: '45000', pelayan: 'Budi' },
  }, hPel);
  assert.strictEqual(okOrd.status, 200);
  assert.strictEqual(okOrd.body.row.menu_id, 'mn_stok_1');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 9);
  const psJual = env.DB._tables.pergerakan_stok.slice(-1)[0];
  assert.strictEqual(psJual.jenis, 'jual');
  assert.strictEqual(psJual.qty, -3);
  assert.strictEqual(psJual.stok_sebelum, 12);
  assert.strictEqual(psJual.stok_sesudah, 9);
  assert.strictEqual(psJual.ref_id, 'ord_p1_1');

  // Rename menu sebelum batal
  await callWorker(worker, env, '/api/menu/update', 'POST', {
    kode_warung: KODE,
    id: 'mn_stok_1',
    data: { nama: 'Nasi Lemak Spesial' },
  }, hBos);
  const psCountBeforeBatal = env.DB._tables.pergerakan_stok.length;
  const batalBaru = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ord_p1_1',
    data: { status: 'batal', sebab: 'Pelanggan batal' },
  }, hPel);
  assert.strictEqual(batalBaru.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 12);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psCountBeforeBatal + 1);
  const psRetur = env.DB._tables.pergerakan_stok.slice(-1)[0];
  assert.strictEqual(psRetur.jenis, 'retur');
  assert.strictEqual(psRetur.qty, 3);
  assert.strictEqual(psRetur.stok_sebelum, 9);
  assert.strictEqual(psRetur.stok_sesudah, 12);

  // 7. Batal dari 'masak' TIDAK mengembalikan stok & selesai tidak memotong lagi
  const ordMasak = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ord_p1_2',
    data: { meja: 'Meja 2', menu: 'Nasi Lemak Spesial', menu_id: 'mn_stok_1', qty: 4, harga: '15000', total: '60000' },
  }, hPel);
  assert.strictEqual(ordMasak.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 8);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_p1_2', data: { status: 'masak' } }, hDap);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 8);
  const psBeforeCancelMasak = env.DB._tables.pergerakan_stok.length;
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_p1_2', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hBos);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 8);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psBeforeCancelMasak + 1);
  const psBuangMasak = env.DB._tables.pergerakan_stok[env.DB._tables.pergerakan_stok.length - 1];
  assert.strictEqual(psBuangMasak.jenis, 'penyesuaian');
  assert.strictEqual(psBuangMasak.ref_jenis, 'batal_buang');
  assert.strictEqual(psBuangMasak.qty, 0);

  // 8. QR status 'tunggu' TIDAK memotong stok saat masuk; promosi webhook -> 'baru' memotong sekali; tolak 'tunggu' tidak meretur
  const qr1 = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    source: 'katalog',
    rowId: 'ord_qr_1',
    data: { meja: 'Meja 3', menu: 'Nasi Lemak Spesial', menu_id: 'mn_stok_1', qty: 2, harga: '15000', total: '30000' },
  });
  assert.strictEqual(qr1.status, 200);
  assert.strictEqual(qr1.body.row.status, 'tunggu');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 8);

  await callWorker(worker, env, '/api/webhook/payment', 'POST', {
    orderIds: ['ord_qr_1'],
    status_pembayaran: 'paid',
  }, { 'X-Webhook-Secret': 'wh_stok_test' });
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'ord_qr_1').status, 'baru');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 6);

  const qr2 = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    source: 'katalog',
    rowId: 'ord_qr_2',
    data: { meja: 'Meja 4', menu: 'Nasi Lemak Spesial', menu_id: 'mn_stok_1', qty: 1, harga: '15000', total: '15000' },
  });
  assert.strictEqual(qr2.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 6);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_qr_2', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hPel);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 6);

  // 9. Split bill lewat /api/order/split tidak menyentuh stok dan tidak mencatat pergerakan_stok
  const psBeforeSplit = env.DB._tables.pergerakan_stok.length;
  const splitRes = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ord_qr_1',
    qtyBayar: 1,
    rowId: 'ord_qr_1_split',
    kasir: 'Ani',
    bayar: 'Tunai',
    total: '15000',
    sisaTotal: '15000',
  }, hKas);
  assert.strictEqual(splitRes.status, 200);
  assert.strictEqual(splitRes.body.originalRow.qty, 1);
  assert.strictEqual(splitRes.body.row.qty, 1);
  assert.strictEqual(splitRes.body.row.status, 'selesai');
  assert.strictEqual(splitRes.body.row.menu_id, 'mn_stok_1');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 6);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psBeforeSplit);

  // 10. Status selesai tidak mengubah stok
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_qr_1', data: { status: 'selesai', bayar: 'Tunai', kasir: 'Ani' } }, hKas);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_stok_1').stok, 6);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psBeforeSplit);
}

async function testRuangStokPutaran2() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE_A = 'KM-STOK2-A';
  const KODE_B = 'KM-STOK2-B';
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_a', kode_warung: KODE_A, email_pembeli: 'bosA@test.com', nama_warung: 'Warung A', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 0, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'lic_b', kode_warung: KODE_B, email_pembeli: 'bosB@test.com', nama_warung: 'Warung B', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 0, pin_bos: await hashPin('9999'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      stafs: [
        { id: 'st_kas_a', kedai: KODE_A, nama: 'Ani', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_pel_a', kedai: KODE_A, nama: 'Budi', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_dap_a', kedai: KODE_A, nama: 'Chef A', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur Utama' },
      ],
    },
  });
  const bosALogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'bos', pin: '1234' });
  const bosBLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_B, peran: 'bos', pin: '9999' });
  const kasLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'kasir', pin: '2222' });
  const pelLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'pelayan', pin: '1111' });
  const dapLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'dapur', pin: '3333' });
  const hBosA = { 'X-Shop-Token': bosALogin.body.token };
  const hBosB = { 'X-Shop-Token': bosBLogin.body.token };
  const hKas = { 'X-Shop-Token': kasLogin.body.token };
  const hPel = { 'X-Shop-Token': pelLogin.body.token };
  const hDap = { 'X-Shop-Token': dapLogin.body.token };

  await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: KODE_A, rowId: 'mn_s2_aman', data: { nama: 'Es Teh Manis', harga: 5000, modal: 1000, dapur: 'Dapur Utama', stok: 20, cara_stok: 'porsi' } }, hBosA);
  await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: KODE_A, rowId: 'mn_s2_habis', data: { nama: 'Ayam Bakar', harga: 25000, modal: 12000, dapur: 'Dapur Utama', cara_stok: 'porsi' } }, hBosA);
  await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: KODE_A, rowId: 'mn_s2_tipis', data: { nama: 'Soto Ayam', harga: 18000, modal: 9000, dapur: 'Dapur Utama', stok: 3, cara_stok: 'porsi' } }, hBosA);
  await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: KODE_B, rowId: 'mn_s2_shopB', data: { nama: 'Menu B', harga: 10000, modal: 5000, dapur: 'Dapur B', stok: 8, cara_stok: 'porsi' } }, hBosB);

  // 1. /api/stok/list mengurutkan stok paling sedikit dulu (0/habis paling atas) & menyaring kedai dari auth
  const listRes = await callWorker(worker, env, '/api/stok/list', 'POST', {}, hBosA);
  assert.strictEqual(listRes.status, 200);
  assert.strictEqual(listRes.body.rows.length, 3);
  assert.deepStrictEqual(listRes.body.rows.map((r) => [r.id, r.stok]), [
    ['mn_s2_habis', 0],
    ['mn_s2_tipis', 3],
    ['mn_s2_aman', 20],
  ]);
  assert.strictEqual(listRes.body.rows[0].aktif, true);

  // 2. /api/stok/tambah menambah stok & mencatat pergerakan jenis masuk; menolak jumlah <= 0
  for (const badJumlah of [0, -5, 'abc', null, 1.5]) {
    const rBad = await callWorker(worker, env, '/api/stok/tambah', 'POST', { menu_id: 'mn_s2_habis', jumlah: badJumlah, sebab: 'Test' }, hBosA);
    assert.strictEqual(rBad.status, 400, 'jumlah invalid harus ditolak: ' + badJumlah);
  }
  const addRes = await callWorker(worker, env, '/api/stok/tambah', 'POST', { menu_id: 'mn_s2_habis', jumlah: 15, sebab: 'Beli / Buat pagi' }, hBosA);
  assert.strictEqual(addRes.status, 200);
  assert.strictEqual(addRes.body.stok_baru, 15);
  const lastAddMov = env.DB._tables.pergerakan_stok[env.DB._tables.pergerakan_stok.length - 1];
  assert.strictEqual(lastAddMov.menu_id, 'mn_s2_habis');
  assert.strictEqual(lastAddMov.jenis, 'masuk');
  assert.strictEqual(lastAddMov.qty, 15);
  assert.strictEqual(lastAddMov.stok_sebelum, 0);
  assert.strictEqual(lastAddMov.stok_sesudah, 15);
  assert.strictEqual(lastAddMov.sebab, 'Beli / Buat pagi');

  // 3. /api/stok/atur dengan stok_baru > stok_lama mencatat penyesuaian + ref_jenis selisih_fizikal + delta positif + log SELISIH_STOK
  const aturUp = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'mn_s2_tipis', stok_baru: 9, sebab: 'Koreksi hitung' }, hBosA);
  assert.strictEqual(aturUp.status, 200);
  assert.strictEqual(aturUp.body.stok_baru, 9);
  assert.strictEqual(aturUp.body.delta, 6);
  const movUp = env.DB._tables.pergerakan_stok[env.DB._tables.pergerakan_stok.length - 1];
  assert.strictEqual(movUp.jenis, 'penyesuaian');
  assert.strictEqual(movUp.ref_jenis, 'selisih_fizikal');
  assert.strictEqual(movUp.qty, 6);
  assert.strictEqual(movUp.stok_sebelum, 3);
  assert.strictEqual(movUp.stok_sesudah, 9);

  // 4. /api/stok/atur dengan stok_baru < stok_lama mencatat penyesuaian + ref_jenis selisih_fizikal + delta negatif
  const aturDown = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'mn_s2_aman', stok_baru: 12, sebab: 'Rusak / terbuang' }, hBosA);
  assert.strictEqual(aturDown.status, 200);
  assert.strictEqual(aturDown.body.stok_baru, 12);
  assert.strictEqual(aturDown.body.delta, -8);
  const movDown = env.DB._tables.pergerakan_stok[env.DB._tables.pergerakan_stok.length - 1];
  assert.strictEqual(movDown.jenis, 'penyesuaian');
  assert.strictEqual(movDown.ref_jenis, 'selisih_fizikal');
  assert.strictEqual(movDown.qty, -8);
  assert.strictEqual(movDown.stok_sebelum, 20);
  assert.strictEqual(movDown.stok_sesudah, 12);

  // 5. /api/stok/atur dengan stok_baru === stok_lama mencatat PENGESAHAN_STOK di logs tanpa baris pergerakan_stok
  const countBeforeNoop = env.DB._tables.pergerakan_stok.length;
  const aturSame = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'mn_s2_aman', stok_baru: 12, sebab: 'Koreksi hitung' }, hBosA);
  assert.strictEqual(aturSame.status, 200);
  assert.strictEqual(aturSame.body.delta, 0);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, countBeforeNoop);
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'PENGESAHAN_STOK'));

  // 6. /api/stok/atur dengan sebab kosong atau stok_baru negatif ditolak 400
  const aturNoSebab = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'mn_s2_aman', stok_baru: 5, sebab: '   ' }, hBosA);
  assert.strictEqual(aturNoSebab.status, 400);
  const aturNeg = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'mn_s2_aman', stok_baru: -1, sebab: 'Test' }, hBosA);
  assert.strictEqual(aturNeg.status, 400);

  // 7. /api/stok/riwayat urutan terbaru dulu, saring menu_id bila diisi, hormati batas (default 50, max 100)
  const rAll = await callWorker(worker, env, '/api/stok/riwayat', 'POST', { batas: 20 }, hBosA);
  assert.strictEqual(rAll.status, 200);
  assert.strictEqual(rAll.body.rows[0].menu_id, 'mn_s2_aman');
  assert.strictEqual(rAll.body.rows[0].nama_menu, 'Es Teh Manis');
  assert.strictEqual(rAll.body.rows[0].jenis, 'penyesuaian');
  assert.strictEqual(rAll.body.rows[0].qty, -8);
  assert.strictEqual(rAll.body.rows[0].sebab, 'Rusak / terbuang');
  const rLimit2 = await callWorker(worker, env, '/api/stok/riwayat', 'POST', { batas: 2 }, hBosA);
  assert.strictEqual(rLimit2.status, 200);
  assert.strictEqual(rLimit2.body.rows.length, 2);
  const rFiltered = await callWorker(worker, env, '/api/stok/riwayat', 'POST', { menu_id: 'mn_s2_tipis' }, hBosA);
  assert.strictEqual(rFiltered.status, 200);
  assert.ok(rFiltered.body.rows.length >= 2);
  assert.ok(rFiltered.body.rows.every((r) => r.menu_id === 'mn_s2_tipis'));

  // Cek batas maksimum 100 saat ada >105 baris
  for (let i = 0; i < 105; i++) {
    env.DB._tables.pergerakan_stok.push({
      id: 'ps_cap_' + i, kedai: KODE_A, menu_id: 'mn_s2_habis', bahan_id: null,
      jenis: 'masuk', qty: 1, stok_sebelum: i, stok_sesudah: i + 1, sebab: 'Bulk',
      ref_jenis: 'menu', ref_id: 'mn_s2_habis', oleh_role: 'bos', oleh_nama: 'BOS',
      created_at: new Date(Date.now() + 1000 + i).toISOString(),
    });
  }
  const rDefault50 = await callWorker(worker, env, '/api/stok/riwayat', 'POST', {}, hBosA);
  assert.strictEqual(rDefault50.body.rows.length, 50, 'Batas bawaan riwayat harus 50');
  const rMax100 = await callWorker(worker, env, '/api/stok/riwayat', 'POST', { batas: 500 }, hBosA);
  assert.strictEqual(rMax100.body.rows.length, 100, 'Batas maksimum riwayat harus 100');

  // 8. Role selain bos ditolak di semua endpoint /api/stok/* + isolasi antar warung
  const stokEndpoints = [
    ['/api/stok/list', {}],
    ['/api/stok/tambah', { menu_id: 'mn_s2_habis', jumlah: 5, sebab: 'Tes' }],
    ['/api/stok/atur', { menu_id: 'mn_s2_habis', stok_baru: 5, sebab: 'Tes' }],
    ['/api/stok/riwayat', {}],
  ];
  for (const [ep, payload] of stokEndpoints) {
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, hKas)).status, 403, 'Kasir harus ditolak pada ' + ep);
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, hPel)).status, 403, 'Pelayan harus ditolak pada ' + ep);
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, hDap)).status, 403, 'Dapur harus ditolak pada ' + ep);
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, {})).status, 401, 'Tanpa token harus ditolak pada ' + ep);
  }
  const crossShop = await callWorker(worker, env, '/api/stok/tambah', 'POST', { menu_id: 'mn_s2_shopB', jumlah: 5, sebab: 'Cross' }, hBosA);
  assert.strictEqual(crossShop.status, 403, 'Bos A tidak boleh mengubah menu Warung B');

  // 9. Cek UI bos.html, bahasa-core.js + lang-*.js (3 bahasa), & fungsi Stok di bos.js tanpa merusak +Stok lama
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  assert.ok(bosHtml.includes('id="sideStok"') && bosHtml.includes('id="barStok"') && bosHtml.includes('id="bosStok"') && bosHtml.includes('id="modalStokBos"'));
  assert.ok(bosJs.includes('function tambahStok(') && bosJs.includes("TT('tambah_stok','+Stok')"), 'Tombol +Stok lama di Kelola Menu wajib dipertahankan');

  const bosWrap = setupApiCtx({ tablesData: {} });
  bosWrap.ctx.localStorage.setItem('bahasa_hp', 'en');
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung(KODE_A);
  seedShopTokens(bosWrap.ctx, KODE_A);
  loadBootedModule(bosWrap.ctx, 'bos.js');
  loadScript(bosWrap.ctx, 'bos-stok.js');
  assert.strictEqual(bosWrap.ctx.window.T('ruang_stok'), 'Stock');
  assert.strictEqual(bosWrap.ctx.labelJenisPergerakanStok('penyesuaian'), 'Adjusted');
  assert.strictEqual(bosWrap.ctx.labelJenisPergerakanStok('jual'), 'Sold');
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(bosWrap.ctx.hitungRingkasanStok([{ stok: 0 }, { stok: 1 }, { stok: 5 }, { stok: 6 }, { stok: 20 }]))),
    { habis: 1, menipis: 2, aman: 2 }
  );
  const histHtml = bosWrap.ctx.renderBarisRiwayatStokHtml([
    { nama_menu: 'Ayam Bakar', jenis: 'masuk', qty: 10, stok_sesudah: 10, sebab: 'Beli / Buat pagi', oleh_nama: 'BOS', created_at: '2026-12-18T08:00:00Z' },
  ], true);
  assert.ok(histHtml.includes('Ayam Bakar') && histHtml.includes('+10') && histHtml.includes('Beli / Buat pagi') && histHtml.includes('BOS'));
  bosWrap.ctx.window.setBahasa('id');
  assert.strictEqual(bosWrap.ctx.window.T('jenis_stok_jual'), 'Terjual');
  assert.strictEqual(bosWrap.ctx.window.T('jenis_stok_retur'), 'Kembali');
}

async function testBahanDanRincianPutaran3() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE_A = 'KM-P3-A';
  const KODE_B = 'KM-P3-B';
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_p3_a', kode_warung: KODE_A, email_pembeli: 'bosA@p3.test', nama_warung: 'Warung P3 A', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'lic_p3_b', kode_warung: KODE_B, email_pembeli: 'bosB@p3.test', nama_warung: 'Warung P3 B', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 0, pin_bos: await hashPin('9999'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      stafs: [
        { id: 'st_p3_kas', kedai: KODE_A, nama: 'Ani', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_p3_pel', kedai: KODE_A, nama: 'Budi', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_p3_dap', kedai: KODE_A, nama: 'Chef', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur' },
      ],
      menus: [
        { id: 'mn_p3_manual', kedai: KODE_A, nama: 'Teh Tawar', harga: 4000, modal: 1000, dapur: 'Dapur', stok: 10, diskon: 0 },
        { id: 'mn_p3_nasi', kedai: KODE_A, nama: 'Nasi Ayam', harga: 22000, modal: 12000, dapur: 'Dapur', stok: 0, diskon: 0, cara_stok: 'resep' },
        { id: 'mn_p3_manual50', kedai: KODE_A, nama: 'Nasi Ayam Jumbo', harga: 28000, modal: 15000, dapur: 'Dapur', stok: 50, diskon: 0, cara_stok: 'resep' },
        { id: 'mn_p3_b', kedai: KODE_B, nama: 'Menu B', harga: 10000, modal: 5000, dapur: 'Dapur', stok: 5, diskon: 0 },
      ],
      bahan: [
        { id: 'bh_p3_b', kedai: KODE_B, nama: 'Gula B', satuan: 'gram', stok: 1000, harga_beli: 15000 },
      ],
    },
  });

  const bosALogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.1.0.1' });
  const bosBLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_B, peran: 'bos', pin: '9999' }, { 'cf-connecting-ip': '10.1.0.2' });
  const kasLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'kasir', pin: '2222' }, { 'cf-connecting-ip': '10.1.0.3' });
  const pelLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'pelayan', pin: '1111' }, { 'cf-connecting-ip': '10.1.0.4' });
  const dapLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_A, peran: 'dapur', pin: '3333' }, { 'cf-connecting-ip': '10.1.0.5' });
  const hBosA = { 'X-Shop-Token': bosALogin.body.token };
  const hBosB = { 'X-Shop-Token': bosBLogin.body.token };
  const hKas = { 'X-Shop-Token': kasLogin.body.token };
  const hPel = { 'X-Shop-Token': pelLogin.body.token };
  const hDap = { 'X-Shop-Token': dapLogin.body.token };

  // 1. Bagian A.1: kasir, pelayan, dapur ditolak mengubah field stok lewat /api/menu/update
  for (const [label, hdr] of [['kasir', hKas], ['pelayan', hPel], ['dapur', hDap]]) {
    const r = await callWorker(worker, env, '/api/menu/update', 'POST', { kode_warung: KODE_A, id: 'mn_p3_manual', data: { stok: 99 } }, hdr);
    assert.strictEqual(r.status, 403, label + ' harus ditolak mengubah stok menu');
  }
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 10);

  // 2. Bagian A.2: /api/order/delete (baru/tunggu -> retur, batal -> hapus tanpa sentuh stok, masak/siap/antar/selesai -> 409)
  const ordBaru = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_baru',
    data: { meja: 'M1', menu: 'Teh Tawar', menu_id: 'mn_p3_manual', qty: 3, harga: '4000', total: '12000' },
  }, hPel);
  assert.strictEqual(ordBaru.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 7);

  const delBaru = await callWorker(worker, env, '/api/order/delete', 'POST', { kode_warung: KODE_A, id: 'ord_p3_baru' }, hBosA);
  assert.strictEqual(delBaru.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 10);
  const retBaru = env.DB._tables.pergerakan_stok.find((p) => p.ref_id === 'ord_p3_baru' && p.jenis === 'retur' && !p.bahan_id);
  assert.ok(retBaru && retBaru.qty === 3 && retBaru.stok_sebelum === 7 && retBaru.stok_sesudah === 10);

  const ordTunggu = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, source: 'katalog', rowId: 'ord_p3_tunggu',
    data: { meja: 'M2', menu: 'Teh Tawar', menu_id: 'mn_p3_manual', qty: 2, harga: '4000', total: '8000' },
  });
  assert.strictEqual(ordTunggu.status, 200);
  assert.strictEqual(ordTunggu.body.row.status, 'tunggu');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 10);
  const delTunggu = await callWorker(worker, env, '/api/order/delete', 'POST', { kode_warung: KODE_A, id: 'ord_p3_tunggu' }, hKas);
  assert.strictEqual(delTunggu.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 10);

  // Hapus order batal tidak menyentuh stok
  const ordBatal = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_batal',
    data: { meja: 'M3', menu: 'Teh Tawar', menu_id: 'mn_p3_manual', qty: 1, harga: '4000', total: '4000' },
  }, hPel);
  assert.strictEqual(ordBatal.status, 200);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE_A, id: 'ord_p3_batal', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hPel);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 10);
  const psBeforeDelBatal = env.DB._tables.pergerakan_stok.length;
  const delBatal = await callWorker(worker, env, '/api/order/delete', 'POST', { kode_warung: KODE_A, id: 'ord_p3_batal' }, hBosA);
  assert.strictEqual(delBatal.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 10);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psBeforeDelBatal);

  // Hapus order masak, siap, antar, selesai ditolak 409
  for (const st of ['masak', 'siap', 'antar', 'selesai']) {
    const oid = 'ord_p3_' + st;
    env.DB._tables.orders.push({ id: oid, kedai: KODE_A, meja: 'M9', menu: 'Teh Tawar', menu_id: 'mn_p3_manual', qty: 1, status: st, harga: '4000', total: '4000', created_at: '2026-12-18T00:00:00Z' });
    const rDel = await callWorker(worker, env, '/api/order/delete', 'POST', { kode_warung: KODE_A, id: oid }, hBosA);
    assert.strictEqual(rDel.status, 409, 'Order berstatus ' + st + ' tidak boleh dihapus');
    assert.ok(env.DB._tables.orders.find((o) => o.id === oid));
  }

  // 3. Bagian A.3: /api/order/update menolak field qty
  const ordQty = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_qty',
    data: { meja: 'M4', menu: 'Teh Tawar', menu_id: 'mn_p3_manual', qty: 2, harga: '4000', total: '8000' },
  }, hPel);
  assert.strictEqual(ordQty.status, 200);
  const updQty = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE_A, id: 'ord_p3_qty', data: { qty: 5 },
  }, hBosA);
  assert.strictEqual(updQty.status, 400);
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'ord_p3_qty').qty, 2);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual').stok, 8);

  // 4. Buat bahan Ayam 3000g & Beras 5000g (validasi kosong/dobel/awal), lalu pasang rincian Nasi Ayam -> 20 porsi
  const emptyNama = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: '   ', satuan: 'gram' }, hBosA);
  assert.strictEqual(emptyNama.status, 400);

  const buatAyam = await callWorker(worker, env, '/api/bahan/buat', 'POST', {
    rowId: 'bh_ayam', nama: 'Ayam', satuan: 'gram', stok_awal: 3000, harga_beli: 38000,
  }, hBosA);
  assert.strictEqual(buatAyam.status, 200);
  assert.strictEqual(buatAyam.body.row.stok, 3000);
  assert.strictEqual(buatAyam.body.row.harga_beli, 38000);
  const psAwalAyam = env.DB._tables.pergerakan_stok.find((p) => p.bahan_id === 'bh_ayam' && p.jenis === 'awal');
  assert.ok(psAwalAyam && psAwalAyam.qty === 3000 && psAwalAyam.stok_sesudah === 3000);

  const dupAyam = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: 'ayam', satuan: 'gram', stok_awal: 0 }, hBosA);
  assert.strictEqual(dupAyam.status, 409);

  const buatBeras = await callWorker(worker, env, '/api/bahan/buat', 'POST', {
    rowId: 'bh_beras', nama: 'Beras', satuan: 'gram', stok_awal: 5000, harga_beli: 14000,
  }, hBosA);
  assert.strictEqual(buatBeras.status, 200);

  // Bahan stok_awal 0 tidak mencatat pergerakan awal
  const buatGaram = await callWorker(worker, env, '/api/bahan/buat', 'POST', {
    rowId: 'bh_garam', nama: 'Garam', satuan: 'gram', stok_awal: 0,
  }, hBosA);
  assert.strictEqual(buatGaram.status, 200);
  assert.strictEqual(env.DB._tables.pergerakan_stok.filter((p) => p.bahan_id === 'bh_garam').length, 0);

  const listBahan = await callWorker(worker, env, '/api/bahan/list', 'POST', {}, hBosA);
  assert.strictEqual(listBahan.status, 200);
  assert.deepStrictEqual(listBahan.body.rows.map((r) => r.nama), ['Ayam', 'Beras', 'Garam']);

  // Validasi rincian: bahan dobel, qty <= 0, bahan kedai lain
  const rincDobel = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'mn_p3_nasi', rincian: [{ bahan_id: 'bh_ayam', qty: 100 }, { bahan_id: 'bh_ayam', qty: 50 }],
  }, hBosA);
  assert.strictEqual(rincDobel.status, 400);
  const rincZero = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'mn_p3_nasi', rincian: [{ bahan_id: 'bh_ayam', qty: 0 }],
  }, hBosA);
  assert.strictEqual(rincZero.status, 400);
  const rincCross = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'mn_p3_nasi', rincian: [{ bahan_id: 'bh_p3_b', qty: 10 }],
  }, hBosA);
  assert.strictEqual(rincCross.status, 403);

  const aturNasi = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'mn_p3_nasi',
    rincian: [
      { bahan_id: 'bh_ayam', qty: 150 },
      { bahan_id: 'bh_beras', qty: 200 },
    ],
  }, hBosA);
  assert.strictEqual(aturNasi.status, 200);
  assert.strictEqual(aturNasi.body.stok_baru, 20);
  assert.strictEqual(aturNasi.body.dari_bahan, true);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);

  const stokList = await callWorker(worker, env, '/api/stok/list', 'POST', {}, hBosA);
  const nasiRow = stokList.body.rows.find((r) => r.id === 'mn_p3_nasi');
  const tehRow = stokList.body.rows.find((r) => r.id === 'mn_p3_manual');
  assert.strictEqual(nasiRow.dari_bahan, true);
  assert.strictEqual(nasiRow.jumlah_bahan, 2);
  assert.strictEqual(tehRow.dari_bahan, false);

  const rincList = await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'mn_p3_nasi' }, hBosA);
  assert.strictEqual(rincList.status, 200);
  assert.strictEqual(rincList.body.porsi_tersedia, 20);
  assert.strictEqual(rincList.body.rows.length, 2);
  assert.strictEqual(rincList.body.rows[0].nama_bahan, 'Ayam');
  assert.strictEqual(rincList.body.rows[0].stok_bahan, 3000);

  // 5. Pesan 3 Nasi Ayam: Ayam 2550, Beras 4400, porsi 17, 2 jual bahan + 1 jual menu
  const ordNasi3 = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_nasi3',
    data: { meja: 'M5', menu: 'Nasi Ayam', menu_id: 'mn_p3_nasi', qty: 3, harga: '22000', total: '66000' },
  }, hPel);
  assert.strictEqual(ordNasi3.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 2550);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_beras').stok, 4400);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  const listAfterNasi3 = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE_A }, hBosA);
  assert.strictEqual(listAfterNasi3.body.rows.find((m) => m.id === 'mn_p3_nasi').cukup_porsi, 17);
  const jualNasi3 = env.DB._tables.pergerakan_stok.filter((p) => p.ref_id === 'ord_p3_nasi3' && p.jenis === 'jual');
  assert.strictEqual(jualNasi3.length, 3);
  const jualAyam = jualNasi3.find((p) => p.bahan_id === 'bh_ayam');
  const jualBeras = jualNasi3.find((p) => p.bahan_id === 'bh_beras');
  const jualMenu = jualNasi3.find((p) => !p.bahan_id);
  assert.ok(jualAyam && jualAyam.menu_id === 'mn_p3_nasi' && jualAyam.qty === -450 && jualAyam.stok_sesudah === 2550);
  assert.ok(jualBeras && jualBeras.menu_id === 'mn_p3_nasi' && jualBeras.qty === -600 && jualBeras.stok_sesudah === 4400);
  assert.ok(jualMenu && jualMenu.menu_id === 'mn_p3_nasi' && jualMenu.qty === -3 && jualMenu.stok_sesudah === 17);

  // 6. Pesan 18 Nasi Ayam (kunci lunak kira resep) -> diterima walau bahan kurang, stok ayam tercatat minus (-150), batal mengembalikan persis
  const ordNasi18 = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_nasi18',
    data: { meja: 'M6', menu: 'Nasi Ayam', menu_id: 'mn_p3_nasi', qty: 18, harga: '22000', total: '396000' },
  }, hPel);
  assert.strictEqual(ordNasi18.status, 200);
  assert.strictEqual(ordNasi18.body.bahanKurangWarning, true);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, -150);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_beras').stok, 800);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  const batalNasi18 = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE_A, id: 'ord_p3_nasi18', data: { status: 'batal', sebab: 'Pelanggan batal' },
  }, hPel);
  assert.strictEqual(batalNasi18.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 2550);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_beras').stok, 4400);

  // 7. Batal order 3 sebelum masak -> bahan & porsi kembali + 2 retur bahan + 1 retur menu
  const batalNasi3 = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE_A, id: 'ord_p3_nasi3', data: { status: 'batal', sebab: 'Pelanggan batal' },
  }, hPel);
  assert.strictEqual(batalNasi3.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 3000);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_beras').stok, 5000);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  assert.strictEqual((await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'mn_p3_nasi' }, hBosA)).body.porsi_tersedia, 20);
  const retNasi3 = env.DB._tables.pergerakan_stok.filter((p) => p.ref_id === 'ord_p3_nasi3' && p.jenis === 'retur');
  assert.strictEqual(retNasi3.length, 3);

  // Delete order 'baru' pada menu berincian juga mengembalikan bahan
  await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_nasidel',
    data: { meja: 'M6', menu: 'Nasi Ayam', menu_id: 'mn_p3_nasi', qty: 2, harga: '22000', total: '44000' },
  }, hPel);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 2700);
  const delNasi = await callWorker(worker, env, '/api/order/delete', 'POST', { kode_warung: KODE_A, id: 'ord_p3_nasidel' }, hBosA);
  assert.strictEqual(delNasi.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 3000);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_beras').stok, 5000);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  assert.strictEqual((await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'mn_p3_nasi' }, hBosA)).body.porsi_tersedia, 20);

  // Batal sesudah masak tidak mengembalikan bahan; lalu QR tunggu & split bill tetap sesuai aturan
  await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, rowId: 'ord_p3_masaknasi',
    data: { meja: 'M7', menu: 'Nasi Ayam', menu_id: 'mn_p3_nasi', qty: 1, harga: '22000', total: '22000' },
  }, hPel);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE_A, id: 'ord_p3_masaknasi', data: { status: 'masak' } }, hDap);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE_A, id: 'ord_p3_masaknasi', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hBosA);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 2850);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_beras').stok, 4800);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  assert.strictEqual((await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'mn_p3_nasi' }, hBosA)).body.porsi_tersedia, 19);

  // Kembalikan ke 3000 / 5000 lewat /api/bahan/atur (sebab wajib dicek)
  const aturNoSebab = await callWorker(worker, env, '/api/bahan/atur', 'POST', { bahan_id: 'bh_ayam', stok_baru: 3000 }, hBosA);
  assert.strictEqual(aturNoSebab.status, 400);
  await callWorker(worker, env, '/api/bahan/atur', 'POST', { bahan_id: 'bh_ayam', stok_baru: 3000, sebab: 'Reset uji' }, hBosA);
  await callWorker(worker, env, '/api/bahan/atur', 'POST', { bahan_id: 'bh_beras', stok_baru: 5000, sebab: 'Reset uji' }, hBosA);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  assert.strictEqual((await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'mn_p3_nasi' }, hBosA)).body.porsi_tersedia, 20);

  // 8. Tambah Ayam 1500g (jadi 4500g) + harga_beli baru -> Beras 5000/200=25 menahan porsi di 25
  const tmbAyam = await callWorker(worker, env, '/api/bahan/tambah', 'POST', {
    bahan_id: 'bh_ayam', jumlah: 1500, sebab: 'Beli pagi', harga_beli: 40000,
  }, hBosA);
  assert.strictEqual(tmbAyam.status, 200);
  assert.strictEqual(tmbAyam.body.stok_baru, 4500);
  assert.strictEqual(tmbAyam.body.row.harga_beli, 40000);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_nasi').stok, 0);
  assert.ok(tmbAyam.body.menu_diperbarui.some((u) => u.menu_id === 'mn_p3_nasi' && u.stok_sesudah === 25));

  // 9. Hapus Ayam saat masih dipakai Nasi Ayam -> 409 & menyebut "Nasi Ayam"
  const hpsAyamDipakai = await callWorker(worker, env, '/api/bahan/hapus', 'POST', { bahan_id: 'bh_ayam' }, hBosA);
  assert.strictEqual(hpsAyamDipakai.status, 409);
  assert.ok(String(hpsAyamDipakai.body.error || '').includes('Nasi Ayam'));

  // 10. Pasang rincian ke menu manual stok 50 -> jadi 25, tercatat penyesuaian -25 sebab 'Pasang rincian'
  const pasangJumbo = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'mn_p3_manual50',
    rincian: [
      { bahan_id: 'bh_ayam', qty: 150 },
      { bahan_id: 'bh_beras', qty: 200 },
    ],
  }, hBosA);
  assert.strictEqual(pasangJumbo.status, 200);
  assert.strictEqual(pasangJumbo.body.stok_baru, 25);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual50').stok, 50);
  const psPasang = env.DB._tables.pergerakan_stok.find((p) => p.menu_id === 'mn_p3_manual50' && p.sebab === 'Pasang rincian');
  assert.ok(psPasang && psPasang.jenis === 'penyesuaian' && psPasang.qty === -25 && psPasang.stok_sebelum === 50 && psPasang.stok_sesudah === 25);

  // 12. Menu berincian ditolak ubah stok manual lewat /api/stok/tambah, /api/stok/atur, /api/menu/update (stok berubah)
  assert.strictEqual((await callWorker(worker, env, '/api/stok/tambah', 'POST', { menu_id: 'mn_p3_manual50', jumlah: 5, sebab: 'Tes' }, hBosA)).status, 400);
  assert.strictEqual((await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'mn_p3_manual50', stok_baru: 10, sebab: 'Tes' }, hBosA)).status, 400);
  assert.strictEqual((await callWorker(worker, env, '/api/menu/update', 'POST', { id: 'mn_p3_manual50', data: { stok: 10 } }, hBosA)).status, 400);
  const updNamaSameStok = await callWorker(worker, env, '/api/menu/update', 'POST', { id: 'mn_p3_manual50', data: { nama: 'Nasi Ayam Jumbo XL' } }, hBosA);
  assert.strictEqual(updNamaSameStok.status, 200);

  // 11. Lepas rincian (rincian: []) -> tercatat 'Lepas rincian', cara tetap 'resep' (stok manual ditolak sampai tukar cara ke porsi)
  const lepasJumbo = await callWorker(worker, env, '/api/rincian/atur', 'POST', { menu_id: 'mn_p3_manual50', rincian: [] }, hBosA);
  assert.strictEqual(lepasJumbo.status, 200);
  assert.strictEqual(lepasJumbo.body.dari_bahan, false);
  assert.strictEqual(lepasJumbo.body.stok_baru, 25);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'mn_p3_manual50').stok, 50);
  const psLepas = env.DB._tables.pergerakan_stok.find((p) => p.menu_id === 'mn_p3_manual50' && p.sebab === 'Lepas rincian');
  assert.ok(psLepas && psLepas.jenis === 'penyesuaian' && psLepas.stok_sesudah === 25);
  const tukarJumbo = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', { menu_id: 'mn_p3_manual50', cara_stok_baru: 'porsi', stok_awal: 25 }, hBosA);
  assert.strictEqual(tukarJumbo.status, 200);
  const tmbJumboManual = await callWorker(worker, env, '/api/stok/tambah', 'POST', { menu_id: 'mn_p3_manual50', jumlah: 5, sebab: 'Manual lagi' }, hBosA);
  assert.strictEqual(tmbJumboManual.status, 200);
  assert.strictEqual(tmbJumboManual.body.stok_baru, 30);

  // Hapus bahan tidak dipakai berhasil
  const hpsGaram = await callWorker(worker, env, '/api/bahan/hapus', 'POST', { bahan_id: 'bh_garam' }, hBosA);
  assert.strictEqual(hpsGaram.status, 200);

  // 13. Otorisasi 7 endpoint baru: kasir/pelayan/dapur (403), tanpa token (401), bos kedai lain (403)
  const newEndpoints = [
    ['/api/bahan/list', {}],
    ['/api/bahan/buat', { nama: 'Kecap', satuan: 'ml', stok_awal: 100 }],
    ['/api/bahan/tambah', { bahan_id: 'bh_ayam', jumlah: 10, sebab: 'Tes' }],
    ['/api/bahan/atur', { bahan_id: 'bh_ayam', stok_baru: 100, sebab: 'Tes' }],
    ['/api/bahan/hapus', { bahan_id: 'bh_ayam' }],
    ['/api/rincian/list', { menu_id: 'mn_p3_nasi' }],
    ['/api/rincian/atur', { menu_id: 'mn_p3_nasi', rincian: [] }],
  ];
  for (const [ep, payload] of newEndpoints) {
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, hKas)).status, 403, 'Kasir ditolak pada ' + ep);
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, hPel)).status, 403, 'Pelayan ditolak pada ' + ep);
    if (ep === '/api/bahan/list') {
      const dapList = await callWorker(worker, env, ep, 'POST', payload, hDap);
      assert.strictEqual(dapList.status, 200, 'Dapur menerima daftar bahan minimal pada /api/bahan/list');
      assert.ok((dapList.body.rows || []).every((r) => !('stok' in r) && !('harga_beli' in r)), 'Daftar bahan dapur tanpa stok & harga_beli');
    } else {
      assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, hDap)).status, 403, 'Dapur ditolak pada ' + ep);
    }
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', payload, {})).status, 401, 'Tanpa token ditolak pada ' + ep);
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', { ...payload, kode_warung: KODE_A }, hBosB)).status, 403, 'Bos B ditolak akses Warung A pada ' + ep);
  }
  assert.strictEqual((await callWorker(worker, env, '/api/bahan/tambah', 'POST', { bahan_id: 'bh_ayam', jumlah: 10, sebab: 'Cross' }, hBosB)).status, 403);
  assert.strictEqual((await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'mn_p3_nasi' }, hBosB)).status, 403);

  // 14. Riwayat bahan di /api/stok/riwayat + UI/helper bos.js & bos.html & bahasa-core.js + lang-*.js
  const riwBahan = await callWorker(worker, env, '/api/stok/riwayat', 'POST', { bahan_id: 'bh_ayam', batas: 10 }, hBosA);
  assert.strictEqual(riwBahan.status, 200);
  assert.ok(riwBahan.body.rows.length > 0 && riwBahan.body.rows.every((r) => r.bahan_id === 'bh_ayam' && r.nama_bahan === 'Ayam' && r.satuan_bahan === 'g'));

  // 15. QR tunggu TIDAK memotong bahan saat dibuat; baru terpotong saat diverifikasi; split bill tidak menyentuh bahan
  const qrNasi = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_A, source: 'katalog', rowId: 'ord_p3_qrnasi',
    data: { meja: 'M8', menu: 'Nasi Ayam', menu_id: 'mn_p3_nasi', qty: 2, harga: '22000', total: '44000' },
  });
  assert.strictEqual(qrNasi.status, 200);
  assert.strictEqual(qrNasi.body.row.status, 'tunggu');
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 4500);
  const verQrNasi = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE_A, id: 'ord_p3_qrnasi', data: { status: 'baru', pelayan: 'Budi' },
  }, hPel);
  assert.strictEqual(verQrNasi.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 4200);
  const splitNasi = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE_A, id: 'ord_p3_qrnasi', qtyBayar: 1, rowId: 'ord_p3_qrnasi_s1',
    kasir: 'Ani', bayar: 'Tunai', total: '22000', sisaTotal: '22000',
  }, hKas);
  assert.strictEqual(splitNasi.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'bh_ayam').stok, 4200);

  // Cek UI bos.html, bahasa-core.js + lang-*.js (ms/id/en), & fungsi baru bos.js
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  assert.ok(bosHtml.includes('id="listBahanStok"') && bosHtml.includes('id="modalBahanBaruBos"') && bosHtml.includes('id="modalRincianBos"') && bosHtml.includes('id="rincianPreviewPorsi"'));
  const bosWrap = setupApiCtx({ tablesData: {} });
  bosWrap.ctx.localStorage.setItem('bahasa_hp', 'id');
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung(KODE_A);
  seedShopTokens(bosWrap.ctx, KODE_A);
  loadBootedModule(bosWrap.ctx, 'bos.js');
  loadScript(bosWrap.ctx, 'bos-stok.js');
  assert.strictEqual(bosWrap.ctx.hitungPerkiraanPorsiLayar(
    [{ bahan_id: 'a', qty: 150 }, { bahan_id: 'b', qty: 200 }],
    [{ id: 'a', stok: 3000 }, { id: 'b', stok: 5000 }]
  ), 20);
  assert.strictEqual(bosWrap.ctx.hitungPerkiraanPorsiLayar([], [{ id: 'a', stok: 100 }]), null);
  const histBahanHtml = bosWrap.ctx.renderBarisRiwayatStokHtml([
    { bahan_id: 'bh_ayam', is_bahan: true, nama_bahan: 'Ayam', satuan_bahan: 'gram', nama_menu: 'Nasi Ayam', jenis: 'jual', qty: -450, stok_sesudah: 2550, sebab: 'Order M5', created_at: '2026-12-18T08:00:00Z' },
  ], true, false);
  assert.ok(histBahanHtml.includes('Ayam') && histBahanHtml.includes('-450 g') && histBahanHtml.includes('2550 g'));
  for (const lang of ['ms', 'id', 'en']) {
    bosWrap.ctx.window.setBahasa(lang);
    assert.ok(bosWrap.ctx.window.T('daftar_bahan') && bosWrap.ctx.window.T('label_dari_bahan') && bosWrap.ctx.window.T('panel_rincian_menu'));
  }
}

async function testMesinGrowPutaran4() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE_A = 'KM-GROW-A';
  const KODE_B = 'KM-GROW-B';

  const now = new Date();
  const localParts = (d, tz) => {
    const map = {};
    for (const p of new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(d)) {
      if (p.type !== 'literal') map[p.type] = parseInt(p.value, 10);
    }
    return { ...map, hour: map.hour === 24 ? 0 : map.hour };
  };
  const jktNow = localParts(now, 'Asia/Jakarta');
  const nearMidnight = (jktNow.hour === 0 && jktNow.minute < 3) || (jktNow.hour === 23 && jktNow.minute >= 57);
  const tzA = nearMidnight ? 'Asia/Jayapura' : 'Asia/Jakarta';
  const offHours = tzA === 'Asia/Jayapura' ? 9 : 7;
  const todayYmd = now.toLocaleDateString('en-CA', { timeZone: tzA });
  const shiftYmd = (ymd, delta) => {
    const d = new Date(ymd + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };
  const atLocalIso = (ymd, h, m = 0, s = 0) => {
    const [y, mo, da] = ymd.split('-').map((x) => parseInt(x, 10));
    return new Date(Date.UTC(y, mo - 1, da, h - offHours, m, s, 0)).toISOString();
  };

  const todayIso = new Date(now.getTime() - 60_000).toISOString();
  const yestBeforeIso = new Date(now.getTime() - 86_400_000 - 60_000).toISOString();
  const yestAfterIso = new Date(now.getTime() - 86_400_000 + 60_000).toISOString();
  const d3Ymd = shiftYmd(todayYmd, -3);
  const d10Iso = atLocalIso(shiftYmd(todayYmd, -10), 14, 0, 0);
  const d20Iso = atLocalIso(shiftYmd(todayYmd, -20), 15, 0, 0);

  const pinBosA = await hashPin('1234');
  const pinBosB = await hashPin('5678');
  const pinKas = await hashPin('2222');
  const pinPel = await hashPin('1111');
  const pinDap = await hashPin('3333');

  const menusSeed = [
    // stok = 10, sold 35 in 7d -> laju 5/hari, sisa 2 hari (masuk stok_menipis & top 5 #1)
    { id: 'm_laris1', kedai: KODE_A, nama: 'Ayam Geprek', harga: 20000, modal: 10000, dapur: 'Dapur 1', kategori: 'Makan', stok: 10, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // sold 20 in 7d (top 5 #2), stok 100 -> sisa 35 hari (aman)
    { id: 'm_laris2', kedai: KODE_A, nama: 'Nasi Goreng', harga: 18000, modal: 8000, dapur: 'Dapur 1', kategori: 'Makan', stok: 100, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok = 0, sold 12 in 7d -> masuk stok_habis (atas) & top 5 #3, TIDAK masuk stok_menipis
    { id: 'm_habis_laku', kedai: KODE_A, nama: 'Es Teh', harga: 5000, modal: 1000, dapur: 'Dapur 1', kategori: 'Minum', stok: 0, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // sold 9 in 7d (top 5 #4), stok 50
    { id: 'm_laris4', kedai: KODE_A, nama: 'Mie Ayam', harga: 15000, modal: 6000, dapur: 'Dapur 1', kategori: 'Makan', stok: 50, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // sold 7 in 7d (top 5 #5), stok 2 -> laju 1/hari, sisa 2 hari
    { id: 'm_laris5', kedai: KODE_A, nama: 'Kopi Susu', harga: 12000, modal: 4000, dapur: 'Dapur 1', kategori: 'Minum', stok: 2, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // sold 2 in 7d (rank #6 -> terpotong LIMIT 5), stok 20
    { id: 'm_laris6', kedai: KODE_A, nama: 'Soto Ayam', harga: 16000, modal: 7000, dapur: 'Dapur 1', kategori: 'Makan', stok: 20, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // sold 3 at d10 (dalam 14d, luar 7d) -> BUKAN menu_sepi, BUKAN stok_menipis
    { id: 'm_d10', kedai: KODE_A, nama: 'Bakso', harga: 17000, modal: 7000, dapur: 'Dapur 1', kategori: 'Makan', stok: 10, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok = 10, sold 0 in 14d -> TIDAK masuk stok_menipis, MASUK menu_sepi
    { id: 'm_sepi', kedai: KODE_A, nama: 'Jus Alpukat', harga: 14000, modal: 5000, dapur: 'Dapur 1', kategori: 'Minum', stok: 10, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok = 0, sold 0 in 14d -> masuk stok_habis (bawah) & menu_sepi
    { id: 'm_habis_nol', kedai: KODE_A, nama: 'Roti Bakar', harga: 11000, modal: 4000, dapur: 'Dapur 1', kategori: 'Snack', stok: 0, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // Warung B
    { id: 'mb_1', kedai: KODE_B, nama: 'Menu Rahasia B', harga: 999999, modal: 1, dapur: 'Dapur B', kategori: 'Makan', stok: 0, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
  ];

  const ordersSeed = [
    // HARI INI Warung A: 2 selesai (omzet 40000 + fallback 3*12000 = 36000 -> total 76000, 2 pesanan, 5 porsi)
    { id: 'oa_t1', kedai: KODE_A, meja: 'M1', menu: 'Ayam Geprek', menu_id: 'm_laris1', qty: 2, harga: '20000', total: '40000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: todayIso, updated_at: todayIso },
    { id: 'oa_t2', kedai: KODE_A, meja: 'M2', menu: 'Kopi Susu', menu_id: 'm_laris5', qty: 3, harga: '12000', total: '0', pelayan: 'Budi', status: 'selesai', bayar: 'QRIS', kasir: 'Ani', created_at: todayIso, updated_at: todayIso },
    // HARI INI batal & baru -> TIDAK masuk omzet/pesanan/porsi hari ini (batal masuk batal 7 hari)
    { id: 'oa_tbatal', kedai: KODE_A, meja: 'M3', menu: 'Ayam Geprek', menu_id: 'm_laris1', qty: 5, harga: '20000', total: '100000', pelayan: 'Budi', status: 'batal', bayar: '', kasir: '', created_at: todayIso, updated_at: todayIso },
    { id: 'oa_tbaru', kedai: KODE_A, meja: 'M4', menu: 'Jus Alpukat', menu_id: 'm_sepi', qty: 4, harga: '14000', total: '56000', pelayan: 'Budi', status: 'baru', bayar: '', kasir: '', created_at: todayIso, updated_at: todayIso },
    // KEMARIN SEBELUM jam sama -> MASUK kemarin_sama_jam (omzet 40000, 1 pesanan)
    { id: 'oa_yb1', kedai: KODE_A, meja: 'M1', menu: 'Ayam Geprek', menu_id: 'm_laris1', qty: 2, harga: '20000', total: '40000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: yestBeforeIso, updated_at: yestBeforeIso },
    // KEMARIN SESUDAH jam sama -> TIDAK masuk kemarin_sama_jam (tapi tetap masuk 7 hari)
    { id: 'oa_ya1', kedai: KODE_A, meja: 'M1', menu: 'Kopi Susu', menu_id: 'm_laris5', qty: 4, harga: '12000', total: '48000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: yestAfterIso, updated_at: yestAfterIso },
    // 10 hari lalu (dalam 14d, luar 7d) -> Bakso tidak sepi
    { id: 'oa_d10', kedai: KODE_A, meja: 'M5', menu: 'Bakso', menu_id: 'm_d10', qty: 3, harga: '17000', total: '51000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: d10Iso, updated_at: d10Iso },
    // 20 hari lalu (luar 14d) -> diabaikan sama sekali
    { id: 'oa_d20', kedai: KODE_A, meja: 'M5', menu: 'Jus Alpukat', menu_id: 'm_sepi', qty: 9, harga: '14000', total: '126000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: d20Iso, updated_at: d20Iso },
    // Warung B hari ini (TIDAK boleh bocor ke Warung A; kemarin Warung B = 0)
    { id: 'ob_t1', kedai: KODE_B, meja: 'B1', menu: 'Menu Rahasia B', menu_id: 'mb_1', qty: 1, harga: '999999', total: '999999', pelayan: 'X', status: 'selesai', bayar: 'Tunai', kasir: 'Y', created_at: todayIso, updated_at: todayIso },
  ];
  // 3 hari lalu jam 12:00..12:11 lokal: 10 pesanan selesai untuk jam puncak = 12 dan menggenapkan total 7 hari
  // Ayam Geprek: 2 (t1) + 2 (yb1) + 31 (d3) = 35 porsi
  // Nasi Goreng: 20 porsi, Es Teh: 12 porsi (2 pesanan), Mie Ayam: 9 porsi (2 pesanan), Soto Ayam: 2 porsi (1 pesanan)
  // Plus 1 pesanan batal di d3 -> total batal 7d = 2
  const d3Specs = [
    ['oa_d3_1', 'Ayam Geprek', 'm_laris1', 10, '20000', '200000', 'selesai', 12, 1],
    ['oa_d3_2', 'Ayam Geprek', 'm_laris1', 10, '20000', '200000', 'selesai', 12, 2],
    ['oa_d3_3', 'Ayam Geprek', 'm_laris1', 11, '20000', '220000', 'selesai', 12, 3],
    ['oa_d3_4', 'Nasi Goreng', 'm_laris2', 10, '18000', '180000', 'selesai', 12, 4],
    ['oa_d3_5', 'Nasi Goreng', 'm_laris2', 10, '18000', '180000', 'selesai', 12, 5],
    ['oa_d3_6', 'Es Teh', 'm_habis_laku', 6, '5000', '30000', 'selesai', 12, 6],
    ['oa_d3_7', 'Es Teh', 'm_habis_laku', 6, '5000', '30000', 'selesai', 12, 7],
    ['oa_d3_8', 'Mie Ayam', 'm_laris4', 5, '15000', '75000', 'selesai', 12, 8],
    ['oa_d3_9', 'Mie Ayam', 'm_laris4', 4, '15000', '60000', 'selesai', 12, 9],
    ['oa_d3_10', 'Soto Ayam', 'm_laris6', 2, '16000', '32000', 'selesai', 12, 10],
    ['oa_d3_batal', 'Soto Ayam', 'm_laris6', 1, '16000', '16000', 'batal', 12, 11],
  ];
  for (const [id, menu, menu_id, qty, harga, total, status, hh, mm] of d3Specs) {
    const iso = atLocalIso(d3Ymd, hh, mm, 0);
    ordersSeed.push({ id, kedai: KODE_A, meja: 'M9', menu, menu_id, qty, harga, total, pelayan: 'Budi', status, bayar: status === 'selesai' ? 'Tunai' : '', kasir: status === 'selesai' ? 'Ani' : '', created_at: iso, updated_at: iso });
  }
  // Total pesanan Warung A 7 hari: 6 (t1,t2,tbatal,tbaru,yb1,ya1) + 11 (d3Specs) = 17. Batal = 2 -> 11.8%.

  const bahanSeed = [
    // stok 700, pakai 3500 dalam 7d -> laju 500/hari -> sisa 1.4 hari (masuk)
    { id: 'bh_ayam', kedai: KODE_A, nama: 'Ayam Fillet', satuan: 'gram', stok: 700, harga_beli: 40, created_at: d20Iso, updated_at: d20Iso },
    // stok 10000, pakai 700 -> sisa 100 hari (aman)
    { id: 'bh_gula', kedai: KODE_A, nama: 'Gula Pasir', satuan: 'gram', stok: 10000, harga_beli: 15, created_at: d20Iso, updated_at: d20Iso },
    // stok 50, pakai 0 (hanya ada masuk & jual >7d) -> tidak masuk
    { id: 'bh_garam', kedai: KODE_A, nama: 'Garam', satuan: 'gram', stok: 50, harga_beli: 5, created_at: d20Iso, updated_at: d20Iso },
    // Warung B
    { id: 'bh_b', kedai: KODE_B, nama: 'Bahan Rahasia B', satuan: 'gram', stok: 1, harga_beli: 1, created_at: d20Iso, updated_at: d20Iso },
  ];
  const d3Iso = atLocalIso(d3Ymd, 12, 5, 0);
  const pergerakanSeed = [
    { id: 'ps_1', kedai: KODE_A, menu_id: 'm_laris1', bahan_id: 'bh_ayam', jenis: 'jual', qty: -2000, stok_sebelum: 4200, stok_sesudah: 2200, sebab: 'Order', ref_jenis: 'order', ref_id: 'oa_d3_1', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: d3Iso },
    { id: 'ps_2', kedai: KODE_A, menu_id: 'm_laris1', bahan_id: 'bh_ayam', jenis: 'jual', qty: -1500, stok_sebelum: 2200, stok_sesudah: 700, sebab: 'Order', ref_jenis: 'order', ref_id: 'oa_d3_2', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: todayIso },
    { id: 'ps_3', kedai: KODE_A, menu_id: 'm_laris1', bahan_id: 'bh_ayam', jenis: 'masuk', qty: 9999, stok_sebelum: 0, stok_sesudah: 9999, sebab: 'Beli', ref_jenis: '', ref_id: '', oleh_role: 'bos', oleh_nama: 'Bos', created_at: d3Iso },
    { id: 'ps_4', kedai: KODE_A, menu_id: 'm_laris5', bahan_id: 'bh_gula', jenis: 'jual', qty: -700, stok_sebelum: 10700, stok_sesudah: 10000, sebab: 'Order', ref_jenis: 'order', ref_id: 'oa_t2', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: todayIso },
    { id: 'ps_5', kedai: KODE_A, menu_id: null, bahan_id: 'bh_garam', jenis: 'masuk', qty: 50, stok_sebelum: 0, stok_sesudah: 50, sebab: 'Awal', ref_jenis: '', ref_id: '', oleh_role: 'bos', oleh_nama: 'Bos', created_at: d3Iso },
    { id: 'ps_6', kedai: KODE_A, menu_id: null, bahan_id: 'bh_garam', jenis: 'jual', qty: -500, stok_sebelum: 550, stok_sesudah: 50, sebab: 'Lama', ref_jenis: 'order', ref_id: 'oa_d10', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: d10Iso },
    // bahan_id kosong (seed server.js) harus diabaikan
    { id: 'ps_7', kedai: KODE_A, menu_id: 'm_laris2', bahan_id: '', jenis: 'jual', qty: -20, stok_sebelum: 120, stok_sesudah: 100, sebab: 'Order menu', ref_jenis: 'order', ref_id: 'oa_d3_4', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: d3Iso },
    // Warung B
    { id: 'ps_b', kedai: KODE_B, menu_id: 'mb_1', bahan_id: 'bh_b', jenis: 'jual', qty: -1000, stok_sebelum: 1001, stok_sesudah: 1, sebab: 'B', ref_jenis: 'order', ref_id: 'ob_t1', oleh_role: 'kasir', oleh_nama: 'Y', created_at: todayIso },
  ];
  const licensesSeed = [
    { id: 'lg_a', kode_warung: KODE_A, nama_warung: 'Warung Grow A', email_pembeli: 'ga@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 },
    { id: 'lg_b', kode_warung: KODE_B, nama_warung: 'Warung Grow B', email_pembeli: 'gb@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosB, katalog: 1 },
  ];
  const stafsSeed = [
    { id: 'sg_kas', kedai: KODE_A, nama: 'Ani', peran: 'Kasir', pin: pinKas, dapur: '' },
    { id: 'sg_pel', kedai: KODE_A, nama: 'Budi', peran: 'Pelayan', pin: pinPel, dapur: '' },
    { id: 'sg_dap', kedai: KODE_A, nama: 'Chef', peran: 'Dapur', pin: pinDap, dapur: 'Dapur 1' },
  ];
  const settingsSeed = [
    { id: 'set_tza', key: 'tz_' + KODE_A, value: JSON.stringify({ tz: tzA }) },
    { id: 'set_tzb', key: 'tz_' + KODE_B, value: JSON.stringify({ tz: tzA }) },
  ];

  const assertGrowContract = (resA, resB, label) => {
    assert.strictEqual(resA.status, 200, label + ' A 200');
    const a = resA.body;
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.zona_waktu, tzA);
    assert.strictEqual(a.tanggal, todayYmd);
    // 1. hari_ini: selesai saja, batal & baru tidak masuk, fallback total=0 dihitung dari harga*qty
    assert.deepStrictEqual(a.hari_ini, { omzet: 76000, pesanan: 2, porsi_terjual: 5 }, label + ' hari_ini');
    // 2. kemarin_sama_jam: hanya oa_yb1 (oa_ya1 sesudah jam sama dikecualikan)
    assert.deepStrictEqual(a.kemarin_sama_jam, { omzet: 40000, pesanan: 1 }, label + ' kemarin_sama_jam');
    // 3. perubahan_persen: (76000 - 40000) / 40000 * 100 = 90
    assert.strictEqual(a.perubahan_persen, 90, label + ' perubahan_persen');
    // 4. menu_terlaris: 5 teratas urut porsi DESC
    assert.strictEqual(a.menu_terlaris.length, 5, label + ' top 5 length');
    assert.deepStrictEqual(a.menu_terlaris.map((x) => [x.nama, x.porsi, x.omzet]), [
      ['Ayam Geprek', 35, 700000],
      ['Nasi Goreng', 20, 360000],
      ['Es Teh', 12, 60000],
      ['Mie Ayam', 9, 135000],
      ['Kopi Susu', 7, 84000],
    ], label + ' menu_terlaris');
    // 5. menu_sepi: hanya 0 terjual dalam 14 hari (Bakso d10 tidak masuk; Jus Alpukat & Roti Bakar masuk)
    assert.deepStrictEqual(a.menu_sepi, [
      { nama: 'Jus Alpukat', harga: 14000, stok: 10 },
      { nama: 'Roti Bakar', harga: 11000, stok: 0 },
    ], label + ' menu_sepi');
    // 6. stok_menipis: Ayam Geprek (10, 35/7=5, sisa 2) & Kopi Susu (2, 7/7=1, sisa 2); stok 0 & laju 0 tidak masuk
    assert.deepStrictEqual(a.stok_menipis, [
      { nama: 'Ayam Geprek', stok: 10, laju_per_hari: 5, sisa_hari: 2 },
      { nama: 'Kopi Susu', stok: 2, laju_per_hari: 1, sisa_hari: 2 },
    ], label + ' stok_menipis');
    // 7. stok_habis: Es Teh (12) di atas Roti Bakar (0)
    assert.deepStrictEqual(a.stok_habis, [
      { nama: 'Es Teh', terjual_7_hari: 12 },
      { nama: 'Roti Bakar', terjual_7_hari: 0 },
    ], label + ' stok_habis');
    // 8. bahan_menipis: hanya Ayam Fillet (700 / (3500/7) = 1.4)
    assert.deepStrictEqual(a.bahan_menipis, [
      { nama: 'Ayam Fillet', stok: 700, satuan: 'gram', sisa_hari: 1.4 },
    ], label + ' bahan_menipis');
    // 9. jam_ramai: jam 12 dengan >= 10 pesanan, per_jam 24 slot (0..23)
    assert.strictEqual(a.jam_ramai.jam, 12, label + ' jam puncak');
    assert.ok(a.jam_ramai.pesanan >= 10, label + ' jam puncak pesanan');
    assert.strictEqual(a.jam_ramai.per_jam.length, 24, label + ' per_jam 24');
    assert.strictEqual(a.jam_ramai.per_jam[0].jam, 0);
    assert.strictEqual(a.jam_ramai.per_jam[23].jam, 23);
    assert.strictEqual(a.jam_ramai.per_jam[12].pesanan, a.jam_ramai.pesanan);
    // 10. batal: 2 dari 17 pesanan 7 hari = 11.8%
    assert.deepStrictEqual(a.batal, { jumlah_7_hari: 2, persen_dari_pesanan: 11.8 }, label + ' batal');
    // Tidak ada kebocoran dari Warung B
    assert.ok(!JSON.stringify(a).includes('Rahasia B'), label + ' no cross-tenant leak');

    // Warung B: kemarin 0 -> perubahan_persen null (bukan error/NaN)
    assert.strictEqual(resB.status, 200, label + ' B 200');
    assert.strictEqual(resB.body.hari_ini.omzet, 999999, label + ' B omzet');
    assert.strictEqual(resB.body.kemarin_sama_jam.omzet, 0, label + ' B kemarin 0');
    assert.strictEqual(resB.body.perubahan_persen, null, label + ' B perubahan null');
    assert.strictEqual(resB.body.batal.persen_dari_pesanan, 0, label + ' B batal 0');
    assert.ok(!JSON.stringify(resB.body).includes('Ayam Geprek'), label + ' B isolated');
  };

  // Jalur 1: makeMockD1 (kompatibel Node 20 CI)
  const envMock = makeMockWorkerEnv({
    PAYMENT_WEBHOOK_SECRET: 'wh_grow_test',
    tables: {
      licenses: licensesSeed,
      stafs: stafsSeed,
      settings: settingsSeed,
      menus: [
        ...menusSeed,
        // Simulasi kolom aktif = 0 (bila ditambahkan di migrasi masa depan) -> tidak masuk menu_sepi / stok_habis
        { id: 'm_nonaktif', kedai: KODE_A, nama: 'Menu Nonaktif', harga: 9000, modal: 3000, dapur: 'Dapur 1', kategori: 'Makan', stok: 0, diskon: 0, foto_url: '', aktif: 0, created_at: d20Iso, updated_at: d20Iso },
      ],
      orders: ordersSeed,
      bahan: bahanSeed,
      pergerakan_stok: pergerakanSeed,
    },
  });
  const login = async (env, kode, pin, peran) => {
    const r = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: kode, pin, peran });
    assert.strictEqual(r.status, 200, 'login ' + peran);
    return { 'X-Shop-Token': r.body.token };
  };
  const hBosA = await login(envMock, KODE_A, '1234', 'bos');
  const hBosB = await login(envMock, KODE_B, '5678', 'bos');
  const hKas = await login(envMock, KODE_A, '2222', 'kasir');
  const hPel = await login(envMock, KODE_A, '1111', 'pelayan');
  const hDap = await login(envMock, KODE_A, '3333', 'dapur');

  const resMockA = await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, hBosA);
  const resMockB = await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_B }, hBosB);
  assertGrowContract(resMockA, resMockB, '[mockD1]');

  // Akses kontrol: kasir, pelayan, dapur, tanpa token, dan bos kedai lain ditolak
  assert.strictEqual((await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, hKas)).status, 403);
  assert.strictEqual((await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, hPel)).status, 403);
  assert.strictEqual((await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, hDap)).status, 403);
  assert.strictEqual((await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, {})).status, 401);
  assert.strictEqual((await callWorker(worker, envMock, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, hBosB)).status, 403);

  // Jalur 2: SQLite nyata (node:sqlite pada Node 22+) terhadap schema.sql asli
  let DatabaseSync = null;
  try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) {}
  if (DatabaseSync) {
    const db = new DatabaseSync(':memory:');
    db.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
    const insertRows = (table, rows) => {
      if (!rows.length) return;
      const cols = Object.keys(rows[0]);
      const stmt = db.prepare(`INSERT INTO ${table} (${cols.map((c) => '"' + c + '"').join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
      for (const r of rows) stmt.run(...cols.map((c) => (r[c] === undefined ? null : r[c])));
    };
    insertRows('licenses', licensesSeed);
    insertRows('stafs', stafsSeed);
    insertRows('settings', settingsSeed);
    insertRows('menus', menusSeed);
    insertRows('orders', ordersSeed);
    insertRows('bahan', bahanSeed);
    insertRows('pergerakan_stok', pergerakanSeed);
    const wrapStmt = (sql, args = []) => ({
      bind: (...next) => wrapStmt(sql, next),
      all: async () => ({ results: db.prepare(sql).all(...args), meta: { changes: 0 } }),
      first: async () => { const r = db.prepare(sql).get(...args); return r === undefined ? null : r; },
      run: async () => ({ results: [], meta: { changes: Number(db.prepare(sql).run(...args).changes || 0) } }),
    });
    const envReal = makeMockWorkerEnv({
      DB: { prepare: (sql) => wrapStmt(sql, []) },
      PAYMENT_WEBHOOK_SECRET: 'wh_grow_real',
    });
    const hrBosA = await login(envReal, KODE_A, '1234', 'bos');
    const hrBosB = await login(envReal, KODE_B, '5678', 'bos');
    const resRealA = await callWorker(worker, envReal, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_A }, hrBosA);
    const resRealB = await callWorker(worker, envReal, '/api/grow/ringkasan', 'POST', { kode_warung: KODE_B }, hrBosB);
    assertGrowContract(resRealA, resRealB, '[node:sqlite]');
    db.close();
  }

  // Cek UI bos.html, bos.js, & 30 kunci baru bahasa-core.js + lang-*.js (ms/id/en)
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  for (const id of ['sideGrow', 'barGrow', 'bosGrow', 'btnRefreshGrow', 'growJamChart', 'growListTerlaris', 'growListStokHabis', 'growListStokMenipis', 'growListBahanMenipis', 'growListMenuSepi']) {
    assert.ok(bosHtml.includes(`id="${id}"`), 'bos.html missing #' + id);
  }
  const bosWrap = setupApiCtx({ tablesData: {} });
  bosWrap.ctx.localStorage.setItem('bahasa_hp', 'id');
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung(KODE_A);
  seedShopTokens(bosWrap.ctx, KODE_A);
  loadBootedModule(bosWrap.ctx, 'bos.js');
  loadBootedModule(bosWrap.ctx, 'bos-grow.js');

  const chartHtml = bosWrap.ctx.window.renderGrowJamChartHtml(resMockA.body.jam_ramai);
  assert.strictEqual((chartHtml.match(/class="grow-hour-col"/g) || []).length, 24, '24 CSS bars');
  assert.ok(chartHtml.includes('is-peak'), 'peak bar highlighted');
  const emptyChartHtml = bosWrap.ctx.window.renderGrowJamChartHtml({ jam: null, pesanan: 0, per_jam: [] });
  assert.ok(emptyChartHtml.includes('Belum ada pesanan selesai'), 'polite empty chart text');
  assert.strictEqual(bosWrap.ctx.window.formatAngkaGrow1(5.0), '5');
  assert.strictEqual(bosWrap.ctx.window.formatAngkaGrow1(1.44), '1.4');

  // Pastikan gantiTabBos di bos.js mencakup stok & grow
  const makeEl = () => {
    const cls = new Set(['hidden']);
    return { classList: { toggle: (c, f) => (f ? cls.add(c) : cls.delete(c)), add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } };
  };
  const elMap = {};
  for (const id of ['bosDashboard', 'bosRakit', 'bosStok', 'bosGrow', 'bosPengaturan', 'bosLog', 'sideDashboard', 'sideRakit', 'sideStok', 'sideGrow', 'sidePengaturan', 'sideLog', 'barDashboard', 'barRakit', 'barStok', 'barGrow', 'barPengaturan', 'barLog']) {
    elMap[id] = makeEl();
  }
  const origGetById = bosWrap.ctx.document.getElementById;
  bosWrap.ctx.document.getElementById = (id) => elMap[id] || null;
  let growCalled = 0;
  let stokCalled = 0;
  bosWrap.ctx.window.muatRuangGrow = () => { growCalled++; };
  bosWrap.ctx.window.muatRuangStok = () => { stokCalled++; };
  bosWrap.ctx.gantiTabBos('grow');
  assert.strictEqual(elMap.bosGrow.classList.contains('hidden'), false, 'bosGrow visible');
  assert.strictEqual(elMap.bosStok.classList.contains('hidden'), true, 'bosStok hidden');
  assert.strictEqual(elMap.sideGrow.classList.contains('active'), true, 'sideGrow active');
  assert.strictEqual(elMap.barGrow.classList.contains('active'), true, 'barGrow active');
  assert.strictEqual(growCalled, 1, 'muatRuangGrow dipanggil');
  bosWrap.ctx.gantiTabBos('stok');
  assert.strictEqual(elMap.bosStok.classList.contains('hidden'), false, 'bosStok visible');
  assert.strictEqual(stokCalled, 1, 'muatRuangStok dipanggil');
  bosWrap.ctx.document.getElementById = origGetById;

  const growKeys = [
    'ruang_grow', 'grow_judul', 'grow_omzet_hari_ini', 'grow_lawan_kemarin', 'grow_kemarin_label',
    'grow_kemarin_kosong', 'grow_naik', 'grow_turun', 'grow_sama', 'grow_pesanan_hari_ini',
    'grow_porsi_terjual', 'grow_batal_7_hari', 'grow_menu_terlaris', 'grow_menu_sepi',
    'grow_stok_menipis', 'grow_stok_habis', 'grow_bahan_menipis', 'grow_jam_ramai',
    'grow_jam_puncak', 'grow_porsi_label', 'grow_pesanan_label', 'grow_terjual_7_hari',
    'grow_laju_hari', 'grow_sisa_hari', 'grow_kosong_terlaris', 'grow_kosong_sepi',
    'grow_kosong_stok_menipis', 'grow_kosong_stok_habis', 'grow_kosong_bahan_menipis',
    'grow_kosong_jam_ramai',
  ];
  assert.strictEqual(growKeys.length, 30);
  const kamus = bosWrap.ctx.window.KAMUS_KASIRMUDAH;
  for (const lang of ['ms', 'id', 'en']) {
    for (const k of growKeys) {
      assert.ok(typeof kamus[lang][k] === 'string' && kamus[lang][k].trim().length > 0, `Missing ${lang}.${k}`);
    }
  }
}

async function testMesinGrowSaranPutaran5() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE_A = 'KM-SRN-A';
  const KODE_B = 'KM-SRN-B';
  const nowMs = Date.now();
  const d2Iso = new Date(nowMs - 2 * 86_400_000).toISOString();
  const d3Iso = new Date(nowMs - 3 * 86_400_000).toISOString();
  const d10Iso = new Date(nowMs - 10 * 86_400_000).toISOString();
  const d20Iso = new Date(nowMs - 20 * 86_400_000).toISOString();

  const pinBosA = await hashPin('1234');
  const pinBosB = await hashPin('5678');
  const pinKas = await hashPin('2222');
  const pinPel = await hashPin('1111');
  const pinDap = await hashPin('3333');

  const menusSeed = [
    // stok 0, terjual 8 dalam 7 hari -> picu stok_habis
    { id: 'ms_habis_laku', kedai: KODE_A, nama: 'Es Teh', harga: 5000, modal: 1000, dapur: 'Dapur 1', kategori: 'Minum', stok: 0, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok 0, terjual 1 di hari ke-10 (0 di 7 hari, >0 di 14 hari) -> tidak picu stok_habis maupun menu_sepi
    { id: 'ms_habis_nol', kedai: KODE_A, nama: 'Air Mineral', harga: 3000, modal: 1000, dapur: 'Dapur 1', kategori: 'Minum', stok: 0, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok 7, terjual 35 dalam 7 hari -> laju 5/hari, sisa 1.4 <= 2 -> picu stok_menipis
    { id: 'ms_tipis_ok', kedai: KODE_A, nama: 'Ayam Bakar', harga: 25000, modal: 12000, dapur: 'Dapur 1', kategori: 'Makan', stok: 7, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok 14, terjual 35 dalam 7 hari -> laju 5/hari, sisa 2.8 (> 2) -> tidak picu stok_menipis
    { id: 'ms_tipis_batas', kedai: KODE_A, nama: 'Nasi Uduk', harga: 15000, modal: 6000, dapur: 'Dapur 1', kategori: 'Makan', stok: 14, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // stok 10, harga > 0, terjual 0 dalam 14 hari -> picu menu_sepi (diskon_menu 20)
    { id: 'ms_sepi', kedai: KODE_A, nama: 'Kue Lapis', harga: 12000, modal: 5000, dapur: 'Dapur 1', kategori: 'Snack', stok: 10, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // harga 0, terjual 0 dalam 14 hari -> tidak picu menu_sepi
    { id: 'ms_gratis', kedai: KODE_A, nama: 'Sambal Gratis', harga: 0, modal: 0, dapur: 'Dapur 1', kategori: 'Lain', stok: 50, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
    // Warung B
    { id: 'msb_1', kedai: KODE_B, nama: 'Mie Goreng B', harga: 16000, modal: 7000, dapur: 'Dapur B', kategori: 'Makan', stok: 50, diskon: 0, foto_url: '', created_at: d20Iso, updated_at: d20Iso },
  ];

  const ordersSeed = [
    { id: 'os_1', kedai: KODE_A, meja: 'M1', menu: 'Es Teh', menu_id: 'ms_habis_laku', qty: 8, harga: '5000', total: '40000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: d2Iso, updated_at: d2Iso },
    { id: 'os_2', kedai: KODE_A, meja: 'M2', menu: 'Ayam Bakar', menu_id: 'ms_tipis_ok', qty: 35, harga: '25000', total: '875000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: d2Iso, updated_at: d2Iso },
    { id: 'os_3', kedai: KODE_A, meja: 'M3', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 35, harga: '15000', total: '525000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: d2Iso, updated_at: d2Iso },
    { id: 'os_d10', kedai: KODE_A, meja: 'M4', menu: 'Air Mineral', menu_id: 'ms_habis_nol', qty: 1, harga: '3000', total: '3000', pelayan: 'Budi', status: 'selesai', bayar: 'Tunai', kasir: 'Ani', created_at: d10Iso, updated_at: d10Iso },
    // 5 batal + 2 baru + 3 selesai = 10 pesanan 7 hari -> 50% batal dan >= 5 -> picu batal_tinggi
    { id: 'os_b1', kedai: KODE_A, meja: 'M1', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'batal', bayar: '', kasir: '', created_at: d2Iso, updated_at: d2Iso },
    { id: 'os_b2', kedai: KODE_A, meja: 'M1', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'batal', bayar: '', kasir: '', created_at: d2Iso, updated_at: d2Iso },
    { id: 'os_b3', kedai: KODE_A, meja: 'M1', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'batal', bayar: '', kasir: '', created_at: d2Iso, updated_at: d2Iso },
    { id: 'os_b4', kedai: KODE_A, meja: 'M1', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'batal', bayar: '', kasir: '', created_at: d3Iso, updated_at: d3Iso },
    { id: 'os_b5', kedai: KODE_A, meja: 'M1', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'batal', bayar: '', kasir: '', created_at: d3Iso, updated_at: d3Iso },
    { id: 'os_n1', kedai: KODE_A, meja: 'M2', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'baru', bayar: '', kasir: '', created_at: d3Iso, updated_at: d3Iso },
    { id: 'os_n2', kedai: KODE_A, meja: 'M2', menu: 'Nasi Uduk', menu_id: 'ms_tipis_batas', qty: 1, harga: '15000', total: '15000', pelayan: 'Budi', status: 'baru', bayar: '', kasir: '', created_at: d3Iso, updated_at: d3Iso },
    // Warung B: 2 batal dari 3 pesanan (66.7%) tetapi < 5 -> TIDAK picu batal_tinggi
    { id: 'osb_1', kedai: KODE_B, meja: 'B1', menu: 'Mie Goreng B', menu_id: 'msb_1', qty: 1, harga: '16000', total: '16000', pelayan: 'X', status: 'selesai', bayar: 'Tunai', kasir: 'Y', created_at: d2Iso, updated_at: d2Iso },
    { id: 'osb_b1', kedai: KODE_B, meja: 'B1', menu: 'Mie Goreng B', menu_id: 'msb_1', qty: 1, harga: '16000', total: '16000', pelayan: 'X', status: 'batal', bayar: '', kasir: '', created_at: d2Iso, updated_at: d2Iso },
    { id: 'osb_b2', kedai: KODE_B, meja: 'B1', menu: 'Mie Goreng B', menu_id: 'msb_1', qty: 1, harga: '16000', total: '16000', pelayan: 'X', status: 'batal', bayar: '', kasir: '', created_at: d2Iso, updated_at: d2Iso },
  ];

  const bahanSeed = [
    // stok 500, pakai 2100/7 hari -> sisa 1.67 <= 2 -> picu bahan_menipis
    { id: 'bs_tipis', kedai: KODE_A, nama: 'Santan', satuan: 'ml', stok: 500, harga_beli: 10, created_at: d20Iso, updated_at: d20Iso },
    // stok 800, pakai 2100/7 hari -> sisa 2.67 (> 2) -> tidak picu bahan_menipis
    { id: 'bs_batas', kedai: KODE_A, nama: 'Kecap', satuan: 'ml', stok: 800, harga_beli: 12, created_at: d20Iso, updated_at: d20Iso },
  ];

  const pergerakanSeed = [
    { id: 'pss_1', kedai: KODE_A, menu_id: 'ms_tipis_ok', bahan_id: 'bs_tipis', jenis: 'jual', qty: -2100, stok_sebelum: 2600, stok_sesudah: 500, sebab: 'Order', ref_jenis: 'order', ref_id: 'os_2', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: d2Iso },
    { id: 'pss_2', kedai: KODE_A, menu_id: 'ms_tipis_ok', bahan_id: 'bs_batas', jenis: 'jual', qty: -2100, stok_sebelum: 2900, stok_sesudah: 800, sebab: 'Order', ref_jenis: 'order', ref_id: 'os_2', oleh_role: 'kasir', oleh_nama: 'Ani', created_at: d2Iso },
  ];

  const licensesSeed = [
    { id: 'ls_a', kode_warung: KODE_A, nama_warung: 'Warung Saran A', email_pembeli: 'sa@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 },
    { id: 'ls_b', kode_warung: KODE_B, nama_warung: 'Warung Saran B', email_pembeli: 'sb@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosB, katalog: 1 },
  ];
  const stafsSeed = [
    { id: 'ss_kas', kedai: KODE_A, nama: 'Ani', peran: 'Kasir', pin: pinKas, dapur: '' },
    { id: 'ss_pel', kedai: KODE_A, nama: 'Budi', peran: 'Pelayan', pin: pinPel, dapur: '' },
    { id: 'ss_dap', kedai: KODE_A, nama: 'Chef', peran: 'Dapur', pin: pinDap, dapur: 'Dapur 1' },
  ];
  const settingsSeed = [
    { id: 'sets_a', key: 'tz_' + KODE_A, value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
    { id: 'sets_b', key: 'tz_' + KODE_B, value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
  ];

  const login = async (env, kode, pin, peran) => {
    const r = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: kode, pin, peran });
    assert.strictEqual(r.status, 200, 'login ' + peran);
    return { 'X-Shop-Token': r.body.token };
  };

  // Jalur 1: makeMockD1 (kompatibel Node 20 CI)
  const envMock = makeMockWorkerEnv({
    PAYMENT_WEBHOOK_SECRET: 'wh_saran_test',
    tables: {
      licenses: licensesSeed,
      stafs: stafsSeed,
      settings: settingsSeed,
      menus: menusSeed,
      orders: ordersSeed,
      bahan: bahanSeed,
      pergerakan_stok: pergerakanSeed,
      grow_saran: [],
    },
  });

  const hBosA = await login(envMock, KODE_A, '1234', 'bos');
  const hBosB = await login(envMock, KODE_B, '5678', 'bos');
  const hKas = await login(envMock, KODE_A, '2222', 'kasir');
  const hPel = await login(envMock, KODE_A, '1111', 'pelayan');
  const hDap = await login(envMock, KODE_A, '3333', 'dapur');

  // 1. RBAC pada 4 endpoint
  for (const ep of ['/api/grow/saran/buat', '/api/grow/saran/list', '/api/grow/saran/terima', '/api/grow/saran/abaikan']) {
    const noTok = await callWorker(worker, envMock, ep, 'POST', { kode_warung: KODE_A });
    assert.strictEqual(noTok.status, 401, ep + ' tanpa token -> 401');
    for (const [lbl, hdr] of [['kasir', hKas], ['pelayan', hPel], ['dapur', hDap]]) {
      const rr = await callWorker(worker, envMock, ep, 'POST', { kode_warung: KODE_A }, hdr);
      assert.strictEqual(rr.status, 403, ep + ' ' + lbl + ' -> 403');
    }
    const cross = await callWorker(worker, envMock, ep, 'POST', { kode_warung: KODE_A }, hBosB);
    assert.strictEqual(cross.status, 403, ep + ' beda warung -> 403');
  }

  // 2. Buat saran pertama kali -> tepat 5 saran (stok_habis, stok_menipis, bahan_menipis, menu_sepi, batal_tinggi)
  const buat1 = await callWorker(worker, envMock, '/api/grow/saran/buat', 'POST', { kode_warung: KODE_A }, hBosA);
  assert.strictEqual(buat1.status, 200);
  assert.strictEqual(buat1.body.ok, true);
  assert.strictEqual(buat1.body.dibuat, 5, 'harus membuat tepat 5 saran');
  assert.strictEqual(buat1.body.dilewati, 0);
  const jenisSet = new Set(buat1.body.rows.map((r) => r.jenis));
  assert.deepStrictEqual(Array.from(jenisSet).sort(), ['bahan_menipis', 'batal_tinggi', 'menu_sepi', 'stok_habis', 'stok_menipis']);

  const rowHabis = buat1.body.rows.find((r) => r.jenis === 'stok_habis');
  assert.ok(rowHabis.judul.includes('Es Teh') && rowHabis.judul.includes('8'), 'judul stok_habis sebut menu dan jumlah terjual');
  assert.ok(/stok|bahan/i.test(rowHabis.isi), 'isi stok_habis suruh tambah stok atau bahan');
  assert.strictEqual(rowHabis.aksi_obj.tipe, 'pengingat');

  const rowSepi = buat1.body.rows.find((r) => r.jenis === 'menu_sepi');
  assert.strictEqual(rowSepi.target_id, 'ms_sepi');
  assert.ok(rowSepi.isi.includes('14 hari'), 'isi menu_sepi jelaskan 14 hari');
  assert.strictEqual(rowSepi.aksi, JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ms_sepi', diskon: 20 }));

  // Warung B (2 batal dari 3 = 66.7% tapi < 5) tidak dapat batal_tinggi
  const buatB = await callWorker(worker, envMock, '/api/grow/saran/buat', 'POST', { kode_warung: KODE_B }, hBosB);
  assert.strictEqual(buatB.status, 200);
  assert.strictEqual(buatB.body.dibuat, 0, 'Warung B tidak dapat batal_tinggi karena < 5');

  // 3. Panggil buat dua kali -> anti dobel (dibuat 0, dilewati 5)
  const buat2 = await callWorker(worker, envMock, '/api/grow/saran/buat', 'POST', { kode_warung: KODE_A }, hBosA);
  assert.strictEqual(buat2.status, 200);
  assert.strictEqual(buat2.body.dibuat, 0, 'anti dobel status baru');
  assert.strictEqual(buat2.body.dilewati, 5);

  // 4. Abaikan menu_sepi -> tidak muncul lagi saat buat dipanggil ulang
  const abaiRes = await callWorker(worker, envMock, '/api/grow/saran/abaikan', 'POST', {
    kode_warung: KODE_A,
    saran_id: rowSepi.id,
    alasan: 'Sudah mau ganti menu',
  }, hBosA);
  assert.strictEqual(abaiRes.status, 200);
  assert.strictEqual(abaiRes.body.row.status, 'diabaikan');
  assert.strictEqual(abaiRes.body.row.alasan_abaikan, 'Sudah mau ganti menu');
  assert.ok(abaiRes.body.row.diputuskan_pada, 'diputuskan_pada tercatat');
  assert.ok(abaiRes.body.row.oleh_nama, 'oleh_nama tercatat');
  assert.ok(envMock.DB._tables.logs.some((l) => l.aksi === 'GROW_SARAN_ABAIKAN' && l.kedai === KODE_A), 'log abaikan tercatat');

  const buat3 = await callWorker(worker, envMock, '/api/grow/saran/buat', 'POST', { kode_warung: KODE_A }, hBosA);
  assert.strictEqual(buat3.body.dibuat, 0, 'saran diabaikan < 7 hari tidak dibuat lagi');
  assert.strictEqual(buat3.body.dilewati, 5);

  // Abaikan/terima ulang saran yang sudah diputuskan -> 409
  const reAbai = await callWorker(worker, envMock, '/api/grow/saran/abaikan', 'POST', { kode_warung: KODE_A, saran_id: rowSepi.id }, hBosA);
  assert.strictEqual(reAbai.status, 409);
  const reTerima = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: rowSepi.id }, hBosA);
  assert.strictEqual(reTerima.status, 409);

  // 5. Mundurkan diputuskan_pada 8 hari -> boleh muncul lagi
  const abaiDbRow = envMock.DB._tables.grow_saran.find((r) => r.id === rowSepi.id);
  abaiDbRow.diputuskan_pada = new Date(Date.now() - 8 * 86_400_000).toISOString();
  const buat4 = await callWorker(worker, envMock, '/api/grow/saran/buat', 'POST', { kode_warung: KODE_A }, hBosA);
  assert.strictEqual(buat4.body.dibuat, 1, 'saran diabaikan > 7 hari boleh muncul lagi');
  assert.strictEqual(buat4.body.dilewati, 4);
  const rowSepiBaru = buat4.body.rows[0];
  assert.strictEqual(rowSepiBaru.jenis, 'menu_sepi');

  // 6. Terima saran diskon_menu -> diskon menu berubah, status diterima, log tercatat, versi_menu naik
  const terimaDiskon = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', {
    kode_warung: KODE_A,
    saran_id: rowSepiBaru.id,
  }, hBosA);
  assert.strictEqual(terimaDiskon.status, 200);
  assert.strictEqual(terimaDiskon.body.row.status, 'diterima');
  assert.ok(terimaDiskon.body.row.oleh_nama && terimaDiskon.body.row.diputuskan_pada);
  assert.strictEqual(envMock.DB._tables.menus.find((m) => m.id === 'ms_sepi').diskon, 20, 'diskon menu berubah jadi 20');
  const vMenu1 = Number(terimaDiskon.body.versi_menu || 0);
  assert.ok(vMenu1 >= 1, 'versi_menu naik');
  assert.ok(envMock.DB._tables.logs.some((l) => l.aksi === 'GROW_SARAN_TERIMA' && l.detail.includes('Kue Lapis')), 'log terima diskon tercatat');

  // 7. Terima saran harga_menu valid -> harga menu berubah
  const hargaId = 'srn_harga_ok';
  envMock.DB._tables.grow_saran.push({
    id: hargaId,
    kedai: KODE_A,
    jenis: 'uji_harga',
    target_id: 'ms_sepi',
    judul: 'Ubah harga Kue Lapis',
    isi: 'Naikkan harga ke 15000.',
    aksi: JSON.stringify({ tipe: 'harga_menu', menu_id: 'ms_sepi', harga: 15000 }),
    status: 'baru',
    alasan_abaikan: '',
    dibuat_pada: new Date().toISOString(),
    diputuskan_pada: null,
    oleh_nama: '',
  });
  const terimaHarga = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: hargaId }, hBosA);
  assert.strictEqual(terimaHarga.status, 200);
  assert.strictEqual(terimaHarga.body.row.status, 'diterima');
  assert.strictEqual(envMock.DB._tables.menus.find((m) => m.id === 'ms_sepi').harga, 15000);
  assert.ok(Number(terimaHarga.body.versi_menu) > vMenu1, 'versi_menu naik lagi');

  // 8. Terima saran pengingat -> status selesai, data operasional (menus/orders/bahan/pergerakan_stok) tidak berubah
  const snapBefore = JSON.stringify({
    menus: envMock.DB._tables.menus,
    orders: envMock.DB._tables.orders,
    bahan: envMock.DB._tables.bahan,
    pergerakan_stok: envMock.DB._tables.pergerakan_stok,
  });
  const terimaPengingat = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', {
    kode_warung: KODE_A,
    saran_id: rowHabis.id,
  }, hBosA);
  assert.strictEqual(terimaPengingat.status, 200);
  assert.strictEqual(terimaPengingat.body.row.status, 'selesai');
  const snapAfter = JSON.stringify({
    menus: envMock.DB._tables.menus,
    orders: envMock.DB._tables.orders,
    bahan: envMock.DB._tables.bahan,
    pergerakan_stok: envMock.DB._tables.pergerakan_stok,
  });
  assert.strictEqual(snapAfter, snapBefore, 'pengingat tidak mengubah data menu/order/bahan/stok');

  // 9. Sisipkan baris tampered di luar daftar putih -> ditolak 400, status tetap baru
  const badActions = [
    ['nonaktif', JSON.stringify({ tipe: 'nonaktif_menu', menu_id: 'ms_sepi' })],
    ['aktif', JSON.stringify({ tipe: 'aktif_menu', menu_id: 'ms_sepi' })],
    ['hapus', JSON.stringify({ tipe: 'hapus_menu', menu_id: 'ms_sepi' })],
    ['diskon_95', JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ms_sepi', diskon: 95 })],
    ['diskon_neg', JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ms_sepi', diskon: -1 })],
    ['diskon_str', JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ms_sepi', diskon: '20' })],
    ['diskon_float', JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ms_sepi', diskon: 10.5 })],
    ['harga_0', JSON.stringify({ tipe: 'harga_menu', menu_id: 'ms_sepi', harga: 0 })],
    ['extra_key', JSON.stringify({ tipe: 'pengingat', teks: 'halo', evil: 1 })],
    ['malformed', '{bukan_json'],
  ];
  for (const [tag, rawAksi] of badActions) {
    const tid = 'srn_bad_' + tag;
    envMock.DB._tables.grow_saran.push({
      id: tid,
      kedai: KODE_A,
      jenis: 'tamper',
      target_id: 'ms_sepi',
      judul: 'Tamper ' + tag,
      isi: 'Uji tolak.',
      aksi: rawAksi,
      status: 'baru',
      alasan_abaikan: '',
      dibuat_pada: new Date().toISOString(),
      diputuskan_pada: null,
      oleh_nama: '',
    });
    const rBad = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: tid }, hBosA);
    assert.strictEqual(rBad.status, 400, 'aksi tampered ' + tag + ' harus ditolak 400');
    assert.strictEqual(envMock.DB._tables.grow_saran.find((r) => r.id === tid).status, 'baru', 'status ' + tag + ' tetap baru');
  }

  // 10. Tampered menu_id milik Warung B -> 403, menu B aman, status tetap baru
  const crossMenuId = 'srn_cross_menu';
  envMock.DB._tables.grow_saran.push({
    id: crossMenuId,
    kedai: KODE_A,
    jenis: 'tamper',
    target_id: 'msb_1',
    judul: 'Diskon menu B',
    isi: 'Uji lintas warung.',
    aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'msb_1', diskon: 50 }),
    status: 'baru',
    alasan_abaikan: '',
    dibuat_pada: new Date().toISOString(),
    diputuskan_pada: null,
    oleh_nama: '',
  });
  const rCrossMenu = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: crossMenuId }, hBosA);
  assert.strictEqual(rCrossMenu.status, 403, 'menu target beda warung ditolak 403');
  assert.strictEqual(envMock.DB._tables.menus.find((m) => m.id === 'msb_1').diskon, 0, 'menu B tidak berubah');
  assert.strictEqual(envMock.DB._tables.grow_saran.find((r) => r.id === crossMenuId).status, 'baru');

  // 11. Menu target tidak ada -> 404, status tetap baru
  const missMenuId = 'srn_miss_menu';
  envMock.DB._tables.grow_saran.push({
    id: missMenuId,
    kedai: KODE_A,
    jenis: 'tamper',
    target_id: 'tidak_ada',
    judul: 'Menu hilang',
    isi: 'Uji 404.',
    aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'tidak_ada', diskon: 10 }),
    status: 'baru',
    alasan_abaikan: '',
    dibuat_pada: new Date().toISOString(),
    diputuskan_pada: null,
    oleh_nama: '',
  });
  const rMiss = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: missMenuId }, hBosA);
  assert.strictEqual(rMiss.status, 404);
  assert.strictEqual(envMock.DB._tables.grow_saran.find((r) => r.id === missMenuId).status, 'baru');

  // 12. Simulasi kegagalan DB batch saat terima -> 500, status tetap baru & diskon tidak berubah
  const failId = 'srn_fail_batch';
  envMock.DB._tables.grow_saran.push({
    id: failId,
    kedai: KODE_A,
    jenis: 'uji_fail',
    target_id: 'ms_sepi',
    judul: 'Uji gagal batch',
    isi: 'Simulasi error.',
    aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ms_sepi', diskon: 35 }),
    status: 'baru',
    alasan_abaikan: '',
    dibuat_pada: new Date().toISOString(),
    diputuskan_pada: null,
    oleh_nama: '',
  });
  const origBatch = envMock.DB.batch;
  envMock.DB.batch = async () => { throw new Error('simulated sqlite busy'); };
  try {
    const rFail = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: failId }, hBosA);
    assert.strictEqual(rFail.status, 500);
    assert.ok(!String(rFail.body.error || '').includes('sqlite'), 'error internal tidak bocor ke klien');
    assert.strictEqual(envMock.DB._tables.grow_saran.find((r) => r.id === failId).status, 'baru', 'status tetap baru saat batch gagal');
    assert.strictEqual(envMock.DB._tables.menus.find((m) => m.id === 'ms_sepi').diskon, 20, 'diskon tetap 20 saat batch gagal');
  } finally {
    envMock.DB.batch = origBatch;
  }

  // 13. Bos B mencoba terima/abaikan saran milik A dengan kode_warung B -> 403
  const rowTipis = buat1.body.rows.find((r) => r.jenis === 'stok_menipis');
  const bTerimaA = await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_B, saran_id: rowTipis.id }, hBosB);
  assert.strictEqual(bTerimaA.status, 403);
  const bAbaiA = await callWorker(worker, envMock, '/api/grow/saran/abaikan', 'POST', { kode_warung: KODE_B, saran_id: rowTipis.id }, hBosB);
  assert.strictEqual(bAbaiA.status, 403);
  assert.strictEqual(envMock.DB._tables.grow_saran.find((r) => r.id === rowTipis.id).status, 'baru');

  // 14. /api/grow/saran/list: riwayat dibatasi 10 keputusan terakhir, urut diputuskan_pada DESC
  for (let i = 0; i < 8; i++) {
    const ts = new Date(Date.now() - (20 + i) * 86_400_000).toISOString();
    envMock.DB._tables.grow_saran.push({
      id: 'srn_old_' + i,
      kedai: KODE_A,
      jenis: 'lama',
      target_id: 't_' + i,
      judul: 'Lama ' + i,
      isi: 'Riwayat lama.',
      aksi: JSON.stringify({ tipe: 'pengingat', teks: 'lama' }),
      status: 'diabaikan',
      alasan_abaikan: '',
      dibuat_pada: ts,
      diputuskan_pada: ts,
      oleh_nama: 'BOS',
    });
  }
  const listRes = await callWorker(worker, envMock, '/api/grow/saran/list', 'POST', { kode_warung: KODE_A }, hBosA);
  assert.strictEqual(listRes.status, 200);
  assert.strictEqual(listRes.body.riwayat.length, 10, 'riwayat dibatasi 10 keputusan terakhir');
  assert.ok(listRes.body.riwayat.every((r) => ['diterima', 'diabaikan', 'selesai'].includes(r.status)));
  assert.ok(listRes.body.baru.every((r) => r.status === 'baru'));
  for (let i = 1; i < listRes.body.riwayat.length; i++) {
    assert.ok(String(listRes.body.riwayat[i - 1].diputuskan_pada) >= String(listRes.body.riwayat[i].diputuskan_pada), 'riwayat urut terbaru dulu');
  }
  const listTarget = listRes.body.baru.find((r) => r.id === failId);
  assert.strictEqual(listTarget.target_nama, 'Kue Lapis', 'list mengisi target_nama dari menus');

  // Jalur 2: node:sqlite asli (Node 22+) — cek schema.sql penuh & ensureGrowSaranTable pada DB lama tanpa grow_saran
  let DatabaseSync = null;
  try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) {}
  if (DatabaseSync) {
    const schemaFull = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
    // 2a. schema.sql penuh membentuk grow_saran + 3 indeks
    const dbFull = new DatabaseSync(':memory:');
    dbFull.exec(schemaFull);
    const objs = dbFull.prepare("SELECT type, name FROM sqlite_master WHERE name LIKE '%grow_saran%'").all();
    assert.ok(objs.some((o) => o.type === 'table' && o.name === 'grow_saran'), 'schema.sql memuat tabel grow_saran');
    for (const idxName of ['idx_grow_saran_kedai_status_dibuat', 'idx_grow_saran_kedai_jenis_target', 'idx_grow_saran_kedai_diputuskan']) {
      assert.ok(objs.some((o) => o.type === 'index' && o.name === idxName), 'schema.sql memuat indeks ' + idxName);
    }
    dbFull.close();

    // 2b. DB lama TANPA bagian grow_saran -> ensureGrowSaranTable otomatis membuatnya
    const cutAt = schemaFull.indexOf('-- 16. grow_saran');
    assert.ok(cutAt > 0, 'komentar -- 16. grow_saran ditemukan di schema.sql');
    const dbOld = new DatabaseSync(':memory:');
    dbOld.exec(schemaFull.slice(0, cutAt));
    const beforeTbl = dbOld.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='grow_saran'").get();
    assert.strictEqual(beforeTbl, undefined, 'DB lama belum punya grow_saran');

    const insertRows = (tbl, list) => {
      for (const r of list) {
        const cols = Object.keys(r);
        dbOld.prepare(`INSERT INTO ${tbl} (${cols.map((c) => '"' + c + '"').join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => r[c] === undefined ? null : r[c]));
      }
    };
    insertRows('licenses', licensesSeed);
    insertRows('stafs', stafsSeed);
    insertRows('settings', settingsSeed);
    insertRows('menus', menusSeed);
    insertRows('orders', ordersSeed);
    insertRows('bahan', bahanSeed);
    insertRows('pergerakan_stok', pergerakanSeed);

    const wrapStmt = (sql, args = []) => {
      const norm = args.map((v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v)));
      return {
        _execSync() {
          const st = dbOld.prepare(sql);
          if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) return { results: st.all(...norm).map((x) => ({ ...x })), success: true, meta: { changes: 0 } };
          const info = st.run(...norm);
          return { results: [], success: true, meta: { changes: Number(info.changes || 0) } };
        },
        bind: (...next) => wrapStmt(sql, next),
        all: async () => ({ results: dbOld.prepare(sql).all(...norm).map((x) => ({ ...x })), success: true, meta: { changes: 0 } }),
        first: async () => { const r = dbOld.prepare(sql).get(...norm); return r === undefined ? null : { ...r }; },
        run: async () => ({ results: [], success: true, meta: { changes: Number(dbOld.prepare(sql).run(...norm).changes || 0) } }),
      };
    };
    const envReal = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_saran_real',
      DB: {
        prepare: (sql) => wrapStmt(sql, []),
        async batch(stmts) {
          dbOld.exec('BEGIN IMMEDIATE');
          try {
            const out = [];
            for (const s of stmts) out.push(s._execSync());
            dbOld.exec('COMMIT');
            return out;
          } catch (err) {
            try { dbOld.exec('ROLLBACK'); } catch (_) {}
            throw err;
          }
        },
      },
    });
    const hrBosA = await login(envReal, KODE_A, '1234', 'bos');
    const rListOld = await callWorker(worker, envReal, '/api/grow/saran/list', 'POST', { kode_warung: KODE_A }, hrBosA);
    assert.strictEqual(rListOld.status, 200, '[node:sqlite] list pada DB lama sukses');
    const afterTbl = dbOld.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='grow_saran'").get();
    assert.strictEqual(afterTbl && afterTbl.name, 'grow_saran', '[node:sqlite] ensureGrowSaranTable membuat grow_saran');

    const rBuatReal = await callWorker(worker, envReal, '/api/grow/saran/buat', 'POST', { kode_warung: KODE_A }, hrBosA);
    assert.strictEqual(rBuatReal.status, 200);
    assert.strictEqual(rBuatReal.body.dibuat, 5, '[node:sqlite] buat 5 saran');
    const rSepiReal = rBuatReal.body.rows.find((r) => r.jenis === 'menu_sepi');
    const rTerReal = await callWorker(worker, envReal, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: rSepiReal.id }, hrBosA);
    assert.strictEqual(rTerReal.status, 200);
    assert.strictEqual(dbOld.prepare('SELECT diskon FROM menus WHERE id = ?').get('ms_sepi').diskon, 20);
    assert.strictEqual(dbOld.prepare('SELECT status FROM grow_saran WHERE id = ?').get(rSepiReal.id).status, 'diterima');

    const rHabisReal = rBuatReal.body.rows.find((r) => r.jenis === 'stok_habis');
    const rPengReal = await callWorker(worker, envReal, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: rHabisReal.id }, hrBosA);
    assert.strictEqual(rPengReal.status, 200);
    assert.strictEqual(rPengReal.body.row.status, 'selesai');

    dbOld.prepare('INSERT INTO grow_saran (id, kedai, jenis, target_id, judul, isi, aksi, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      'real_bad', KODE_A, 'tamper', 'ms_sepi', 'Nonaktif', 'Uji', JSON.stringify({ tipe: 'nonaktif_menu', menu_id: 'ms_sepi' }), 'baru'
    );
    const rBadReal = await callWorker(worker, envReal, '/api/grow/saran/terima', 'POST', { kode_warung: KODE_A, saran_id: 'real_bad' }, hrBosA);
    assert.strictEqual(rBadReal.status, 400);
    assert.strictEqual(dbOld.prepare('SELECT status FROM grow_saran WHERE id = ?').get('real_bad').status, 'baru');
    dbOld.close();
  }

  // 15. Cek UI bos.html, bos.js, & 25 kunci baru bahasa-core.js + lang-*.js (ms/id/en)
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const idxSaran = bosHtml.indexOf('id="growSaranCard"');
  const idxSummary = bosHtml.indexOf('id="growSummary"');
  assert.ok(idxSaran > 0 && idxSummary > idxSaran, 'growSaranCard tampil di atas growSummary');
  for (const id of ['btnPeriksaSaran', 'growSaranInfo', 'growListSaranBaru', 'growListSaranRiwayat']) {
    assert.ok(bosHtml.includes(`id="${id}"`), 'bos.html missing #' + id);
  }

  const bosWrap = setupApiCtx({ tablesData: {} });
  bosWrap.ctx.localStorage.setItem('bahasa_hp', 'id');
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung(KODE_A);
  seedShopTokens(bosWrap.ctx, KODE_A);
  loadBootedModule(bosWrap.ctx, 'bos.js');
  loadBootedModule(bosWrap.ctx, 'bos-grow.js');

  assert.strictEqual(
    bosWrap.ctx.window.formatAkibatSaranGrow({ target_nama: 'Es Teh', aksi_obj: { tipe: 'diskon_menu', menu_id: 'm1', diskon: 20 } }),
    'Es Teh diskon 20 persen',
    'teks akibat diskon_menu jelas'
  );

  // muatRuangGrow hanya memanggil /api/grow/ringkasan & /api/grow/saran/list, TIDAK /api/grow/saran/buat
  const calledUrls = [];
  const origFetch = bosWrap.ctx.fetch;
  bosWrap.ctx.fetch = async (url, opts) => {
    const u = String(url || '');
    calledUrls.push(u);
    if (u.includes('/api/grow/briefing')) {
      const dummyBr = { ok: true, mode_awal: false, briefing: null, mingguan: null };
      return { ok: true, status: 200, text: async () => JSON.stringify(dummyBr), json: async () => dummyBr, headers: { get: () => 'application/json' } };
    }
    if (u.includes('/api/grow/select/beranda')) {
      const dummySel = { ok: true, pintu: [] };
      return { ok: true, status: 200, text: async () => JSON.stringify(dummySel), json: async () => dummySel, headers: { get: () => 'application/json' } };
    }
    if (u.includes('/api/grow/saran/list')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, baru: [], riwayat: [] }), json: async () => ({ ok: true, baru: [], riwayat: [] }), headers: { get: () => 'application/json' } };
    }
    if (u.includes('/api/grow/ringkasan')) {
      const dummy = {
        ok: true, zona_waktu: 'Asia/Jakarta', tanggal: '2026-01-01',
        hari_ini: { omzet: 0, pesanan: 0, porsi_terjual: 0 },
        kemarin_sama_jam: { omzet: 0, pesanan: 0 }, perubahan_persen: null,
        menu_terlaris: [], menu_sepi: [], stok_menipis: [], stok_habis: [], bahan_menipis: [],
        jam_ramai: { jam: null, pesanan: 0, per_jam: [] },
        batal: { jumlah_7_hari: 0, persen_dari_pesanan: 0 },
      };
      return { ok: true, status: 200, text: async () => JSON.stringify(dummy), json: async () => dummy, headers: { get: () => 'application/json' } };
    }
    return origFetch(url, opts);
  };
  await bosWrap.ctx.window.muatRuangGrow();
  assert.ok(calledUrls.some((u) => u.includes('/api/grow/ringkasan')), 'muatRuangGrow panggil ringkasan');
  assert.ok(calledUrls.some((u) => u.includes('/api/grow/saran/list')), 'muatRuangGrow panggil saran/list');
  assert.ok(!calledUrls.some((u) => u.includes('/api/grow/saran/buat')), 'muatRuangGrow TIDAK otomatis panggil saran/buat');

  const saranKeys = [
    'grow_saran_judul', 'grow_saran_periksa', 'grow_saran_terima', 'grow_saran_abaikan',
    'grow_saran_konfirmasi_abaikan', 'grow_saran_alasan_ph', 'grow_saran_akibat',
    'grow_saran_akibat_diskon', 'grow_saran_persen', 'grow_saran_akibat_harga',
    'grow_saran_akibat_pengingat', 'grow_saran_kosong', 'grow_saran_riwayat_judul',
    'grow_saran_riwayat_kosong', 'grow_saran_status_baru', 'grow_saran_status_diterima',
    'grow_saran_status_diabaikan', 'grow_saran_status_selesai', 'grow_saran_hasil_dibuat',
    'grow_saran_hasil_dilewati', 'grow_saran_alasan_label', 'grow_saran_berhasil_diterima',
    'grow_saran_berhasil_selesai', 'grow_saran_berhasil_diabaikan', 'grow_saran_aksi_tidak_dikenal',
  ];
  assert.strictEqual(saranKeys.length, 25);
  const kamus = bosWrap.ctx.window.KAMUS_KASIRMUDAH;
  for (const lang of ['ms', 'id', 'en']) {
    for (const k of saranKeys) {
      assert.ok(typeof kamus[lang][k] === 'string' && kamus[lang][k].trim().length > 0, `Missing ${lang}.${k}`);
    }
  }
}

async function testMesinGrowAiPutaran6() {
  const {
    default: worker,
    hashPin,
    runGrowNightly,
    getGrowModelMax,
    getGrowModelFlash,
    computeGrowAiCostRm,
    GROW_AI_DEFAULT_MODEL_MAX,
    GROW_AI_DEFAULT_MODEL_FLASH,
    GROW_AI_MONTHLY_CAP_RM,
    GROW_AI_USD_TO_RM,
    GROW_AI_MODEL_RATES_USD_PER_1M,
  } = await getWorkerMod();

  assert.strictEqual(GROW_AI_MONTHLY_CAP_RM, 5.0);
  assert.strictEqual(GROW_AI_USD_TO_RM, 4.2);
  assert.strictEqual(GROW_AI_DEFAULT_MODEL_MAX, 'qwen/qwen4-35b-a3b');
  assert.strictEqual(GROW_AI_DEFAULT_MODEL_FLASH, 'qwen/qwen3.8-flash');
  assert.deepStrictEqual(Object.keys(GROW_AI_MODEL_RATES_USD_PER_1M).sort(), ['qwen/qwen3.8-flash', 'qwen/qwen4-35b-a3b', 'qwen/qwen4-max']);
  assert.deepStrictEqual(GROW_AI_MODEL_RATES_USD_PER_1M['qwen/qwen4-35b-a3b'], { input: 0.06, output: 0.36 });
  assert.deepStrictEqual(GROW_AI_MODEL_RATES_USD_PER_1M['qwen/qwen4-max'], { input: 1.50, output: 4.50 });
  assert.deepStrictEqual(GROW_AI_MODEL_RATES_USD_PER_1M['qwen/qwen3.8-flash'], { input: 0.15, output: 0.47 });
  assert.strictEqual(getGrowModelMax({}), 'qwen/qwen4-35b-a3b');
  assert.strictEqual(getGrowModelFlash({}), 'qwen/qwen3.8-flash');
  assert.strictEqual(getGrowModelMax({ MODEL_MAX: 'custom/max-override' }), 'custom/max-override');
  assert.strictEqual(getGrowModelFlash({ MODEL_FLASH: 'custom/flash-override' }), 'custom/flash-override');
  // Cek hitung biaya persis dari usage (USD/1M * kurs 4.2)
  assert.strictEqual(computeGrowAiCostRm('qwen/qwen4-35b-a3b', { prompt_tokens: 1000, completion_tokens: 2000 }).rm, 0.003276);
  assert.strictEqual(computeGrowAiCostRm('qwen/qwen4-max', { prompt_tokens: 1000, completion_tokens: 2000 }).rm, 0.0441);
  assert.strictEqual(computeGrowAiCostRm('qwen/qwen3.8-flash', { prompt_tokens: 1000, completion_tokens: 2000 }).rm, 0.004578);
  // Model override yang tidak ada di peta tarif jatuh ke tarif default MODEL_MAX (qwen/qwen4-35b-a3b)
  assert.strictEqual(computeGrowAiCostRm('custom/other', { prompt_tokens: 1000, completion_tokens: 2000 }).rm, 0.003276);

  const K_A = 'KM-AI-A';
  const K_NOSALES = 'KM-AI-NOSALES';
  const K_NEW = 'KM-AI-NEW';
  const K_CAP = 'KM-AI-CAP';
  const K_B = 'KM-AI-B';
  // Selasa 2026-12-22 02:00 MYT (UTC+8) = 2026-12-21T18:00:00Z
  const runTue = new Date('2026-12-21T18:00:00.000Z');
  // Senin 2026-12-21 02:00 MYT (UTC+8) = 2026-12-20T18:00:00Z
  const runMon = new Date('2026-12-20T18:00:00.000Z');

  const pinBosA = await hashPin('1234');
  const pinBosB = await hashPin('5678');
  const pinKas = await hashPin('2222');
  const pinPel = await hashPin('1111');
  const pinDap = await hashPin('3333');

  const mkOrder = (id, kedai, menuId, menu, qty, harga, iso, status = 'selesai') => ({
    id, kedai, meja: 'M1', menu, menu_id: menuId, qty,
    harga: String(harga), total: String(qty * harga),
    pelayan: 'RahasiaPelayanBudi', kasir: 'RahasiaKasirAni',
    status, bayar: 'Tunai', created_at: iso, updated_at: iso,
  });

  const menusSeed = [
    { id: 'ma_sepi', kedai: K_A, nama: 'Kue Lapis', harga: 10000, modal: 4000, dapur: 'D1', kategori: 'Snack', stok: 15, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'ma_harga', kedai: K_A, nama: 'Nasi Lemak', harga: 10000, modal: 4000, dapur: 'D1', kategori: 'Makan', stok: 30, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'ma_habis', kedai: K_A, nama: 'Teh Tarik', harga: 5000, modal: 1500, dapur: 'D1', kategori: 'Minum', stok: 0, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'ma_extra', kedai: K_A, nama: 'Milo Ais', harga: 6000, modal: 2000, dapur: 'D1', kategori: 'Minum', stok: 20, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'm_cap_sepi', kedai: K_CAP, nama: 'Roti Canai', harga: 8000, modal: 3000, dapur: 'D1', kategori: 'Makan', stok: 10, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'm_cap_laku', kedai: K_CAP, nama: 'Kopi O', harga: 4000, modal: 1000, dapur: 'D1', kategori: 'Minum', stok: 20, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'm_new_1', kedai: K_NEW, nama: 'Menu Baru', harga: 10000, modal: 4000, dapur: 'D1', kategori: 'Makan', stok: 10, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'm_ns_1', kedai: K_NOSALES, nama: 'Menu NS', harga: 10000, modal: 4000, dapur: 'D1', kategori: 'Makan', stok: 10, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
    { id: 'm_b_1', kedai: K_B, nama: 'Menu B', harga: 12000, modal: 5000, dapur: 'D1', kategori: 'Makan', stok: 10, diskon: 0, foto_url: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
  ];
  const bahanSeed = [
    { id: 'ba_tipis', kedai: K_A, nama: 'Susu Pekat', satuan: 'ml', stok: 200, harga_beli: 8, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' },
  ];
  const ordersSeed = [
    // K_A: 3 hari berbeda (2026-12-10, 2026-12-14, 2026-12-21 MYT), ada jualan kemarin (2026-12-21)
    mkOrder('oa_10', K_A, 'ma_harga', 'Nasi Lemak', 1, 10000, '2026-12-10T05:00:00.000Z'),
    mkOrder('oa_14', K_A, 'ma_harga', 'Nasi Lemak', 1, 10000, '2026-12-14T05:00:00.000Z'), // data tipis (1 porsi)
    mkOrder('oa_21a', K_A, 'ma_harga', 'Nasi Lemak', 2, 10000, '2026-12-21T05:00:00.000Z'), // data tipis (2 porsi)
    mkOrder('oa_21b', K_A, 'ma_habis', 'Teh Tarik', 5, 5000, '2026-12-21T06:00:00.000Z'),
    // K_NOSALES: 3 hari berbeda, tapi TIDAK ada jualan kemarin (2026-12-21)
    mkOrder('ons_1', K_NOSALES, 'm_ns_1', 'Menu NS', 2, 10000, '2026-12-10T05:00:00.000Z'),
    mkOrder('ons_2', K_NOSALES, 'm_ns_1', 'Menu NS', 2, 10000, '2026-12-12T05:00:00.000Z'),
    mkOrder('ons_3', K_NOSALES, 'm_ns_1', 'Menu NS', 2, 10000, '2026-12-14T05:00:00.000Z'),
    // K_NEW: hanya 2 hari jualan (2026-12-20, 2026-12-21) -> mode awal
    mkOrder('onw_1', K_NEW, 'm_new_1', 'Menu Baru', 2, 10000, '2026-12-20T05:00:00.000Z'),
    mkOrder('onw_2', K_NEW, 'm_new_1', 'Menu Baru', 3, 10000, '2026-12-21T05:00:00.000Z'),
    // K_CAP: 3 hari berbeda + ada jualan kemarin, plafon sudah habis RM5
    mkOrder('oc_1', K_CAP, 'm_cap_laku', 'Kopi O', 2, 4000, '2026-12-10T05:00:00.000Z'),
    mkOrder('oc_2', K_CAP, 'm_cap_laku', 'Kopi O', 2, 4000, '2026-12-14T05:00:00.000Z'),
    mkOrder('oc_3', K_CAP, 'm_cap_laku', 'Kopi O', 4, 4000, '2026-12-21T05:00:00.000Z'),
    // K_B: 3 hari berbeda, tidak ada jualan kemarin (agar fokus tes isolasi baca)
    mkOrder('ob_1', K_B, 'm_b_1', 'Menu B', 1, 12000, '2026-12-10T05:00:00.000Z'),
    mkOrder('ob_2', K_B, 'm_b_1', 'Menu B', 1, 12000, '2026-12-11T05:00:00.000Z'),
    mkOrder('ob_3', K_B, 'm_b_1', 'Menu B', 1, 12000, '2026-12-12T05:00:00.000Z'),
  ];
  const licensesSeed = [
    { id: 'la_1', kode_warung: K_A, nama_warung: 'WarungRahasiaPemilikA', email_pembeli: 'rahasia_pemilik@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 },
    { id: 'la_ns', kode_warung: K_NOSALES, nama_warung: 'Warung NS', email_pembeli: 'ns@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 },
    { id: 'la_nw', kode_warung: K_NEW, nama_warung: 'Warung New', email_pembeli: 'nw@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 },
    { id: 'la_cp', kode_warung: K_CAP, nama_warung: 'Warung Cap', email_pembeli: 'cp@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 },
    { id: 'la_b', kode_warung: K_B, nama_warung: 'Warung B', email_pembeli: 'b@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosB, katalog: 1 },
  ];
  const stafsSeed = [
    { id: 'sa_k', kedai: K_A, nama: 'RahasiaKasirAni', peran: 'Kasir', pin: pinKas, dapur: '' },
    { id: 'sa_p', kedai: K_A, nama: 'RahasiaPelayanBudi', peran: 'Pelayan', pin: pinPel, dapur: '' },
    { id: 'sa_d', kedai: K_A, nama: 'ChefDapur', peran: 'Dapur', pin: pinDap, dapur: 'D1' },
  ];
  const settingsSeed = [
    { id: 'st_a', key: 'tz_' + K_A, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
    { id: 'st_ns', key: 'tz_' + K_NOSALES, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
    { id: 'st_nw', key: 'tz_' + K_NEW, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
    { id: 'st_cp', key: 'tz_' + K_CAP, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
    { id: 'st_b', key: 'tz_' + K_B, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
  ];
  // Saran diterima tepat 7 hari lalu (2026-12-15 MYT) pada K_A untuk uji evaluasi hasil saran
  const saran7dSeed = [
    {
      id: 'srn_acc_7d', kedai: K_A, jenis: 'menu_sepi', target_id: 'ma_harga',
      judul: 'Diskon Nasi Lemak 10%', isi: 'Uji hasil.',
      aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ma_harga', diskon: 10 }),
      sumber: 'aturan', status: 'diterima', alasan_abaikan: '',
      dibuat_pada: '2026-12-15T01:00:00.000Z', diputuskan_pada: '2026-12-15T06:00:00.000Z', oleh_nama: 'BOS',
    },
  ];
  const usageSeed = [
    { id: 'u_cap', kedai: K_CAP, bulan: '2026-12', model: GROW_AI_DEFAULT_MODEL_MAX, panggilan: 50, prompt_tokens: 100000, completion_tokens: 400000, reasoning_tokens: 200000, biaya_rm: 5.0, updated_at: '2026-12-20T00:00:00.000Z' },
  ];

  const login = async (env, kode, pin, peran) => {
    const r = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: kode, pin, peran });
    assert.strictEqual(r.status, 200, 'login ' + kode + ' ' + peran);
    return { 'X-Shop-Token': r.body.token };
  };

  const envMock = makeMockWorkerEnv({
    PAYMENT_WEBHOOK_SECRET: 'wh_ai_test',
    OPENROUTER_API_KEY: 'sk-or-test-secret-do-not-leak',
    tables: {
      licenses: licensesSeed,
      stafs: stafsSeed,
      settings: settingsSeed,
      menus: menusSeed,
      bahan: bahanSeed,
      orders: ordersSeed,
      pergerakan_stok: [],
      grow_saran: saran7dSeed,
      grow_briefing: [],
      grow_laporan_mingguan: [],
      grow_ai_usage: usageSeed,
    },
  });

  const hBosA = await login(envMock, K_A, '1234', 'bos');
  const hBosNew = await login(envMock, K_NEW, '1234', 'bos');
  const hBosB = await login(envMock, K_B, '5678', 'bos');
  const hKas = await login(envMock, K_A, '2222', 'kasir');
  const hPel = await login(envMock, K_A, '1111', 'pelayan');
  const hDap = await login(envMock, K_A, '3333', 'dapur');

  // 1. RBAC pada endpoint baru (/api/grow/briefing, /respon, /bahasa)
  for (const ep of ['/api/grow/briefing', '/api/grow/briefing/respon', '/api/grow/bahasa']) {
    assert.strictEqual((await callWorker(worker, envMock, ep, 'POST', { kode_warung: K_A })).status, 401, ep + ' no token 401');
    assert.strictEqual((await callWorker(worker, envMock, ep, 'POST', { kode_warung: K_A }, hKas)).status, 403, ep + ' kasir 403');
    assert.strictEqual((await callWorker(worker, envMock, ep, 'POST', { kode_warung: K_A }, hPel)).status, 403, ep + ' pelayan 403');
    assert.strictEqual((await callWorker(worker, envMock, ep, 'POST', { kode_warung: K_A }, hDap)).status, 403, ep + ' dapur 403');
    assert.strictEqual((await callWorker(worker, envMock, ep, 'POST', { kode_warung: K_A }, hBosB)).status, 403, ep + ' beda warung 403');
  }

  // 2. Simpan bahasa bos K_A -> 'id'
  const rBhs = await callWorker(worker, envMock, '/api/grow/bahasa', 'POST', { kode_warung: K_A, bahasa: 'id' }, hBosA);
  assert.strictEqual(rBhs.status, 200);
  assert.strictEqual(rBhs.body.bahasa, 'id');
  assert.strictEqual((await callWorker(worker, envMock, '/api/grow/bahasa', 'POST', { kode_warung: K_A, bahasa: 'jp' }, hBosA)).status, 400);

  // 3. Jalankan cron malam (0 18 * * *) dengan OpenRouter ditiru (mock)
  const aiCalls = [];
  const origGlobalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url || '');
    if (u === 'https://openrouter.ai/api/v1/chat/completions') {
      const parsedBody = JSON.parse(opts.body);
      aiCalls.push({ url: u, headers: opts.headers, body: parsedBody });
      const userJson = JSON.parse(parsedBody.messages[1].content);
      const isWeekly = !!userJson.minggu_key;
      const content = isWeekly
        ? { judul: 'Ringkasan Minggu W51', isi: 'Total jualan 7 hari stabil.', sorotan: ['Teh Tarik laris', 'Data minggu lalu tipis'] }
        : {
            briefing: {
              keadaan_kemarin: 'Kemarin 45000 dari 2 pesanan, naik dibanding minggu lalu 10000.',
              prioritas_hari_ini: 'Tambah stok Teh Tarik sebelum siang.',
              angka_dijaga: 'Pastikan Teh Tarik tidak kosong lagi.',
            },
            saran: [
              // 8 saran INVALID yang wajib dibuang:
              { jenis: 'ai_rekomendasi', judul: 'ID palsu menu', isi: 'x', aksi: { tipe: 'diskon_menu', menu_id: 'menu_karangan', diskon: 20 } },
              { jenis: 'ai_rekomendasi', target_id: 'bahan_karangan', judul: 'ID palsu bahan', isi: 'x', aksi: { tipe: 'pengingat', teks: 'beli' } },
              { jenis: 'ai_rekomendasi', judul: 'Aksi terlarang 1', isi: 'x', aksi: { tipe: 'nonaktif_menu', menu_id: 'ma_sepi' } },
              { jenis: 'ai_rekomendasi', judul: 'Aksi terlarang 2', isi: 'x', aksi: { tipe: 'hapus_menu', menu_id: 'ma_sepi' } },
              { jenis: 'ai_rekomendasi', judul: 'Diskon 4% (<5)', isi: 'x', aksi: { tipe: 'diskon_menu', menu_id: 'ma_sepi', diskon: 4 } },
              { jenis: 'ai_rekomendasi', judul: 'Diskon 51% (>50)', isi: 'x', aksi: { tipe: 'diskon_menu', menu_id: 'ma_sepi', diskon: 51 } },
              { jenis: 'ai_rekomendasi', judul: 'Harga <70%', isi: 'x', aksi: { tipe: 'harga_menu', menu_id: 'ma_harga', harga: 6999 } },
              { jenis: 'ai_rekomendasi', judul: 'Harga >130%', isi: 'x', aksi: { tipe: 'harga_menu', menu_id: 'ma_harga', harga: 13001 } },
              // 6 saran VALID -> hanya 5 pertama yang boleh disimpan:
              { jenis: 'menu_sepi', judul: 'Diskon Kue Lapis 20%', isi: '0 terjual 14 hari.', risiko: 'Margin turun sementara.', aksi: { tipe: 'diskon_menu', menu_id: 'ma_sepi', diskon: 20 } },
              { jenis: 'ai_rekomendasi', judul: 'Naikkan Nasi Lemak', isi: 'Harga naik 20% dalam batas.', aksi: { tipe: 'harga_menu', menu_id: 'ma_harga', harga: 12000 } },
              { jenis: 'stok_habis', target_id: 'ma_habis', judul: 'Restok Teh Tarik', isi: 'Terjual 5, stok 0.', aksi: { tipe: 'pengingat', teks: 'Tambah stok Teh Tarik' } },
              { jenis: 'bahan_menipis', target_id: 'ba_tipis', judul: 'Cek Susu Pekat', isi: 'Sisa 200 ml.', aksi: { tipe: 'pengingat', teks: 'Belanja Susu Pekat' } },
              { jenis: 'ai_rekomendasi', target_id: 'kedai', judul: 'Jaga jam siang', isi: 'Siapkan bahan utama.', aksi: { tipe: 'pengingat', teks: 'Siapkan sebelum 12:00' } },
              { jenis: 'ai_rekomendasi', target_id: 'ma_extra', judul: 'Saran ke-6 terpotong', isi: 'Tidak boleh masuk.', aksi: { tipe: 'pengingat', teks: 'Extra' } },
            ],
          };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          model: parsedBody.model,
          choices: [{ message: { content: JSON.stringify(content) } }],
          usage: { prompt_tokens: 800, completion_tokens: 1200, completion_tokens_details: { reasoning_tokens: 600 } },
        }),
      };
    }
    return origGlobalFetch(url, opts);
  };

  try {
    const waits1 = [];
    await worker.scheduled({ cron: '0 18 * * *', scheduledTime: runTue.getTime() }, envMock, { waitUntil: (p) => waits1.push(p) });
    await Promise.all(waits1);

    // Hanya K_A yang memanggil OpenRouter (K_NOSALES tidak ada jualan kemarin, K_NEW <3 hari, K_CAP plafon habis, K_B tidak ada jualan kemarin)
    assert.strictEqual(aiCalls.length, 1, 'hanya 1 kedai (K_A) yang memanggil OpenRouter');
    assert.strictEqual(aiCalls[0].body.model, GROW_AI_DEFAULT_MODEL_MAX);
    assert.ok(aiCalls[0].body.reasoning && aiCalls[0].body.reasoning.max_tokens > 0, 'ada batas token mikir');

    // Pastikan payload ke OpenRouter TIDAK membawa PII (nama staf, email, nama warung, ID pesanan) & membawa bahasa 'id'
    const sentStr = JSON.stringify(aiCalls[0].body.messages);
    assert.ok(!sentStr.includes('RahasiaKasirAni'), 'tidak kirim nama kasir');
    assert.ok(!sentStr.includes('RahasiaPelayanBudi'), 'tidak kirim nama pelayan');
    assert.ok(!sentStr.includes('rahasia_pemilik@test.com'), 'tidak kirim email');
    assert.ok(!sentStr.includes('WarungRahasiaPemilikA'), 'tidak kirim nama warung');
    assert.ok(!sentStr.includes('oa_21a'), 'tidak kirim ID pesanan');
    assert.ok(!sentStr.includes('sk-or-test-secret'), 'tidak kirim kunci di body');
    const sentUser = JSON.parse(aiCalls[0].body.messages[1].content);
    assert.strictEqual(sentUser.bahasa, 'id', 'payload AI memakai bahasa tersimpan bos');
    assert.strictEqual(sentUser.hasil_saran_7_hari_lalu.length, 1, 'hasil saran 7 hari lalu ikut dikirim');
    assert.strictEqual(sentUser.hasil_saran_7_hari_lalu[0].data_tipis, true, 'data tipis terdeteksi');
    assert.ok(/belum bisa dipastikan/i.test(sentUser.hasil_saran_7_hari_lalu[0].catatan), 'data tipis wajib bilang belum bisa dipastikan');

    // Cek saran K_A: tepat 5 saran AI (8 invalid dibuang, saran ke-6 dipotong)
    const aiSaranA = envMock.DB._tables.grow_saran.filter((r) => r.kedai === K_A && r.sumber === 'ai');
    assert.strictEqual(aiSaranA.length, 5, 'tepat 5 saran AI tersimpan');
    assert.ok(!aiSaranA.some((r) => r.judul.includes('karangan') || r.judul.includes('terlarang') || r.judul.includes('ke-6')));
    assert.ok(aiSaranA.some((r) => r.target_id === 'ma_sepi' && r.isi.includes('Risiko:')));

    // Cek pemakaian K_A tercatat di grow_ai_usage
    const usageA = envMock.DB._tables.grow_ai_usage.find((r) => r.kedai === K_A && r.bulan === '2026-12');
    assert.ok(usageA && usageA.panggilan === 1 && usageA.biaya_rm > 0, 'usage tercatat di grow_ai_usage');

    // Cek K_NOSALES & K_NEW tidak punya briefing & tidak ada saran baru
    assert.strictEqual(envMock.DB._tables.grow_briefing.filter((r) => r.kedai === K_NOSALES).length, 0, 'K_NOSALES dilewati');
    assert.strictEqual(envMock.DB._tables.grow_briefing.filter((r) => r.kedai === K_NEW).length, 0, 'K_NEW (<3 hari) dilewati');

    // Cek K_CAP jatuh diam-diam ke saran aturan (sumber = 'aturan')
    const briefCap = envMock.DB._tables.grow_briefing.find((r) => r.kedai === K_CAP && r.tanggal === '2026-12-22');
    assert.ok(briefCap && briefCap.sumber === 'aturan', 'K_CAP fallback briefing aturan');
    const saranCap = envMock.DB._tables.grow_saran.filter((r) => r.kedai === K_CAP && r.sumber === 'aturan');
    assert.ok(saranCap.length >= 1, 'K_CAP fallback saran aturan');

    // 4. Jalankan pekerjaan malam KEDUA kali di tanggal sama -> tidak menggandakan briefing & tidak panggil AI kedua
    const waits2 = [];
    await worker.scheduled({ cron: '0 18 * * *', scheduledTime: runTue.getTime() }, envMock, { waitUntil: (p) => waits2.push(p) });
    await Promise.all(waits2);
    assert.strictEqual(aiCalls.length, 1, 'cron kedua tidak memanggil AI lagi');
    assert.strictEqual(envMock.DB._tables.grow_briefing.filter((r) => r.kedai === K_A && r.tanggal === '2026-12-22').length, 1, 'tidak menggandakan briefing');

    // 5. Uji baca briefing & isolasi tenant & tidak bocorkan angka plafon/biaya
    const rBriefA = await callWorker(worker, envMock, '/api/grow/briefing', 'POST', { kode_warung: K_A }, hBosA);
    assert.strictEqual(rBriefA.status, 200);
    assert.strictEqual(rBriefA.body.mode_awal, false);
    assert.strictEqual(rBriefA.body.briefing.sumber, 'ai');
    assert.strictEqual(rBriefA.body.briefing.tanggal, '2026-12-22');
    assert.strictEqual(rBriefA.body.briefing.hasil_saran.length, 1);
    const briefStr = JSON.stringify(rBriefA.body);
    assert.ok(!briefStr.includes('biaya_rm') && !briefStr.includes('plafon') && !briefStr.includes('sk-or-test'), 'bos tidak melihat angka plafon atau kunci');

    // Kedai lain (K_B) tidak bisa membaca briefing K_A maupun merespons briefing_id K_A
    const rBriefB = await callWorker(worker, envMock, '/api/grow/briefing', 'POST', { kode_warung: K_B }, hBosB);
    assert.strictEqual(rBriefB.status, 200);
    assert.strictEqual(rBriefB.body.briefing, null, 'K_B tidak melihat briefing K_A');
    const rCrossResp = await callWorker(worker, envMock, '/api/grow/briefing/respon', 'POST', {
      kode_warung: K_B, briefing_id: rBriefA.body.briefing.id, respon: 'buat',
    }, hBosB);
    assert.strictEqual(rCrossResp.status, 403, 'K_B ditolak merespons briefing K_A');

    // 6. Respon bos K_A: Saya buat & Tidak cocok (tersimpan terstruktur di grow_keputusan_riwayat tanpa ganda)
    const rResp1 = await callWorker(worker, envMock, '/api/grow/briefing/respon', 'POST', {
      kode_warung: K_A, briefing_id: rBriefA.body.briefing.id, respon: 'buat',
    }, hBosA);
    assert.strictEqual(rResp1.status, 200);
    assert.strictEqual(rResp1.body.row.status_respon, 'buat');
    const rResp2 = await callWorker(worker, envMock, '/api/grow/briefing/respon', 'POST', {
      kode_warung: K_A, briefing_id: rBriefA.body.briefing.id, respon: 'tidak_cocok',
    }, hBosA);
    assert.strictEqual(rResp2.status, 200);
    assert.strictEqual(rResp2.body.row.status_respon, 'tidak_cocok');
    const kepBriefA = envMock.DB._tables.grow_keputusan_riwayat.filter((r) => r.kedai === K_A && r.sumber_jenis === 'briefing' && r.referensi_id === rBriefA.body.briefing.id);
    assert.strictEqual(kepBriefA.length, 1, 'respon briefing upsert 1 baris terstruktur');
    assert.strictEqual(kepBriefA[0].keputusan, 'tidak_cocok');
    const kepHasilA = envMock.DB._tables.grow_keputusan_riwayat.filter((r) => r.kedai === K_A && r.sumber_jenis === 'hasil_7_hari' && r.referensi_id === 'srn_acc_7d');
    assert.strictEqual(kepHasilA.length, 1, 'hasil saran 7 hari tersimpan terstruktur');
    assert.strictEqual(kepHasilA[0].keputusan, 'dievaluasi');
    assert.strictEqual(kepHasilA[0].data_tipis, 1);

    // 7. Mode awal K_NEW: tampil contoh demo bertanda jelas, tanpa panggil AI
    const rBriefNew = await callWorker(worker, envMock, '/api/grow/briefing', 'POST', { kode_warung: K_NEW, bahasa: 'id' }, hBosNew);
    assert.strictEqual(rBriefNew.status, 200);
    assert.strictEqual(rBriefNew.body.mode_awal, true);
    assert.strictEqual(rBriefNew.body.hari_jualan, 2);
    assert.strictEqual(rBriefNew.body.contoh_demo.label_demo, 'Contoh dari kedai demo');
    assert.ok(rBriefNew.body.contoh_demo.keterangan.includes('3 hari'));
    assert.strictEqual(aiCalls.length, 1, 'mode awal tidak memanggil AI');

    // 8. Tampered saran AI diskon 60% ditolak saat terima, sedangkan saran aturan 60% tetap mengikuti Putaran 5 (0..90)
    envMock.DB._tables.grow_saran.push({
      id: 'srn_ai_60', kedai: K_A, jenis: 'ai_rekomendasi', target_id: 'ma_sepi',
      judul: 'AI 60%', isi: 'Tamper AI.', aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ma_sepi', diskon: 60 }),
      sumber: 'ai', status: 'baru', alasan_abaikan: '', dibuat_pada: '2026-12-22T00:00:00Z', diputuskan_pada: null, oleh_nama: '',
    });
    assert.strictEqual((await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: K_A, saran_id: 'srn_ai_60' }, hBosA)).status, 400);
    envMock.DB._tables.grow_saran.push({
      id: 'srn_rule_60', kedai: K_A, jenis: 'menu_sepi', target_id: 'ma_sepi',
      judul: 'Aturan 60%', isi: 'Putaran 5.', aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'ma_sepi', diskon: 60 }),
      sumber: 'aturan', status: 'baru', alasan_abaikan: '', dibuat_pada: '2026-12-22T00:00:00Z', diputuskan_pada: null, oleh_nama: '',
    });
    assert.strictEqual((await callWorker(worker, envMock, '/api/grow/saran/terima', 'POST', { kode_warung: K_A, saran_id: 'srn_rule_60' }, hBosA)).status, 200);

    // 9. Kunci kosong OPENROUTER_API_KEY -> tidak panggil AI, jatuh ke aturan
    const envNoKey = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_nokey',
      OPENROUTER_API_KEY: '',
      tables: {
        licenses: [licensesSeed[0]],
        settings: [settingsSeed[0]],
        menus: menusSeed.filter((m) => m.kedai === K_A),
        bahan: bahanSeed,
        orders: ordersSeed.filter((o) => o.kedai === K_A),
        pergerakan_stok: [],
        grow_saran: [],
        grow_briefing: [],
        grow_laporan_mingguan: [],
        grow_ai_usage: [],
      },
    });
    const callsBeforeNoKey = aiCalls.length;
    const nkRes = await runGrowNightly(envNoKey, { now: runTue });
    assert.strictEqual(aiCalls.length, callsBeforeNoKey, 'kunci kosong tidak memanggil OpenRouter');
    assert.strictEqual(nkRes.results[0].sumber, 'aturan');
    assert.ok(envNoKey.DB._tables.grow_saran.some((r) => r.sumber === 'aturan'), 'kunci kosong membuat saran aturan');

    // 10. Laporan mingguan di hari Senin (runMon): 2 panggilan AI terpisah (harian + mingguan), anti-ganda
    const envMon = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_mon',
      OPENROUTER_API_KEY: 'sk-or-test-mon',
      tables: {
        licenses: [licensesSeed[0]],
        settings: [settingsSeed[0]],
        menus: menusSeed.filter((m) => m.kedai === K_A),
        bahan: bahanSeed,
        orders: [
          mkOrder('om_1', K_A, 'ma_harga', 'Nasi Lemak', 2, 10000, '2026-12-10T05:00:00.000Z'),
          mkOrder('om_2', K_A, 'ma_harga', 'Nasi Lemak', 2, 10000, '2026-12-14T05:00:00.000Z'),
          mkOrder('om_3', K_A, 'ma_harga', 'Nasi Lemak', 3, 10000, '2026-12-20T05:00:00.000Z'), // kemarin (Minggu)
        ],
        pergerakan_stok: [],
        grow_saran: [],
        grow_briefing: [],
        grow_laporan_mingguan: [],
        grow_ai_usage: [],
      },
    });
    const callsBeforeMon = aiCalls.length;
    const monRes = await runGrowNightly(envMon, { now: runMon });
    assert.strictEqual(aiCalls.length - callsBeforeMon, 2, 'Senin memanggil AI 2 kali (harian + mingguan)');
    assert.strictEqual(monRes.results[0].mingguan.status, 'created');
    assert.strictEqual(envMon.DB._tables.grow_laporan_mingguan.length, 1);
    const monRes2 = await runGrowNightly(envMon, { now: runMon });
    assert.strictEqual(monRes2.results[0].status, 'skipped_exists');
    assert.strictEqual(aiCalls.length - callsBeforeMon, 2, 'ulang Senin tidak menggandakan');
    const hBosMon = await login(envMon, K_A, '1234', 'bos');
    const rBriefMon = await callWorker(worker, envMon, '/api/grow/briefing', 'POST', { kode_warung: K_A }, hBosMon);
    assert.strictEqual(rBriefMon.body.mingguan.minggu_key, '2026-W51');
  } finally {
    globalThis.fetch = origGlobalFetch;
  }

  // 10b. Memori keputusan 30 hari (maks 10 baris) & larangan ulang saran ditolak tanpa alasan_ulang
  {
    const K_MEM = 'KM-AI-MEM';
    const memKepSeed = [
      // Lebih dari 30 hari lalu -> harus tersaring
      { id: 'kp_old', kedai: K_MEM, sumber_jenis: 'saran', referensi_id: 'old_1', tanggal: '2026-11-10', jenis: 'menu_sepi', target_id: 'mm_3', aksi_tipe: 'diskon_menu', judul: 'Saran Lama 42 Hari', keputusan: 'diabaikan', alasan: 'Sudah lama', hasil_json: '{}', data_tipis: 0, created_at: '2026-11-10T05:00:00.000Z' },
      // Milik kedai lain -> tidak boleh masuk
      { id: 'kp_other', kedai: K_B, sumber_jenis: 'saran', referensi_id: 'oth_1', tanggal: '2026-12-20', jenis: 'menu_sepi', target_id: 'm_b_1', aksi_tipe: 'diskon_menu', judul: 'Rahasia Kedai Lain', keputusan: 'diabaikan', alasan: 'Jangan bocor', hasil_json: '{}', data_tipis: 0, created_at: '2026-12-20T05:00:00.000Z' },
    ];
    // 10 baris lama dalam 30 hari (ditambah 2 penolakan baru = 12 baris -> hanya 10 terbaru yang dikirim)
    for (let i = 1; i <= 10; i++) {
      const day = String(1 + i).padStart(2, '0');
      memKepSeed.push({
        id: `kp_m_${i}`, kedai: K_MEM, sumber_jenis: i % 2 === 0 ? 'hasil_7_hari' : 'briefing',
        referensi_id: `ref_${i}`, tanggal: `2026-12-${day}`, jenis: i % 2 === 0 ? 'menu_sepi' : 'briefing',
        target_id: 'kedai', aksi_tipe: i % 2 === 0 ? 'diskon_menu' : 'briefing',
        judul: `Keputusan ${i}`, keputusan: i % 2 === 0 ? 'dievaluasi' : 'buat',
        alasan: '', hasil_json: i % 2 === 0 ? JSON.stringify({ delta_porsi_persen: 10 }) : '{}',
        data_tipis: 0, created_at: `2026-12-${day}T05:00:00.000Z`,
      });
    }
    const envMem = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_ai_mem',
      OPENROUTER_API_KEY: 'sk-or-test-mem',
      tables: {
        licenses: [{ id: 'lm_1', kode_warung: K_MEM, nama_warung: 'Warung Mem', email_pembeli: 'm@test.com', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 }],
        settings: [{ id: 'sm_1', key: 'tz_' + K_MEM, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) }],
        menus: [
          { id: 'mm_1', kedai: K_MEM, nama: 'Laksa', harga: 10000, modal: 4000, dapur: 'D1', kategori: 'Makan', stok: 20, diskon: 0, foto_url: '' },
          { id: 'mm_2', kedai: K_MEM, nama: 'Cendol', harga: 6000, modal: 2000, dapur: 'D1', kategori: 'Minum', stok: 40, diskon: 0, foto_url: '' },
          { id: 'mm_3', kedai: K_MEM, nama: 'Mee Goreng', harga: 9000, modal: 3500, dapur: 'D1', kategori: 'Makan', stok: 15, diskon: 0, foto_url: '' },
        ],
        bahan: [],
        orders: [
          mkOrder('omem_1', K_MEM, 'mm_3', 'Mee Goreng', 3, 9000, '2026-12-10T05:00:00.000Z'),
          mkOrder('omem_2', K_MEM, 'mm_3', 'Mee Goreng', 3, 9000, '2026-12-14T05:00:00.000Z'),
          mkOrder('omem_3', K_MEM, 'mm_3', 'Mee Goreng', 4, 9000, '2026-12-21T05:00:00.000Z'),
        ],
        grow_saran: [
          { id: 'sm_rej_1', kedai: K_MEM, jenis: 'menu_sepi', target_id: 'mm_1', judul: 'Diskon Laksa 15%', isi: 'x', aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'mm_1', diskon: 15 }), sumber: 'ai', status: 'baru', alasan_abaikan: '', dibuat_pada: '2026-12-20T01:00:00.000Z', diputuskan_pada: null, oleh_nama: '' },
          { id: 'sm_rej_2', kedai: K_MEM, jenis: 'menu_sepi', target_id: 'mm_2', judul: 'Diskon Cendol 15%', isi: 'x', aksi: JSON.stringify({ tipe: 'diskon_menu', menu_id: 'mm_2', diskon: 15 }), sumber: 'ai', status: 'baru', alasan_abaikan: '', dibuat_pada: '2026-12-20T01:00:00.000Z', diputuskan_pada: null, oleh_nama: '' },
        ],
        grow_briefing: [],
        grow_laporan_mingguan: [],
        grow_ai_usage: [],
        grow_keputusan_riwayat: memKepSeed,
      },
    });
    const hBosMem = await login(envMem, K_MEM, '1234', 'bos');
    assert.strictEqual((await callWorker(worker, envMem, '/api/grow/saran/abaikan', 'POST', { kode_warung: K_MEM, saran_id: 'sm_rej_1', alasan: 'Margin Laksa tipis' }, hBosMem)).status, 200);
    assert.strictEqual((await callWorker(worker, envMem, '/api/grow/saran/abaikan', 'POST', { kode_warung: K_MEM, saran_id: 'sm_rej_2', alasan: 'Belum perlu promo' }, hBosMem)).status, 200);
    // Pastikan timestamp dua penolakan baru berada sebelum runTue (2026-12-22) agar masuk window & jadi 2 terbaru
    for (const r of envMem.DB._tables.grow_keputusan_riwayat) {
      if (r.referensi_id === 'sm_rej_1') r.created_at = '2026-12-21T08:00:00.000Z';
      if (r.referensi_id === 'sm_rej_2') r.created_at = '2026-12-21T09:00:00.000Z';
    }

    let capturedMemReq = null;
    globalThis.fetch = async (url, opts) => {
      if (String(url).startsWith('https://openrouter.ai/api/v1/chat/completions')) {
        capturedMemReq = JSON.parse(opts.body);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            model: 'qwen/qwen4-max',
            choices: [{ message: { content: JSON.stringify({
              briefing: { keadaan_kemarin: 'K1', prioritas_hari_ini: 'P1', angka_dijaga: 'A1' },
              saran: [
                // Ulang saran mm_1 yg baru ditolak TANPA alasan_ulang -> WAJIB dibuang
                { jenis: 'menu_sepi', target_id: 'mm_1', judul: 'Ulang Diskon Laksa', isi: 'Coba diskon lagi.', aksi: { tipe: 'diskon_menu', menu_id: 'mm_1', diskon: 20 } },
                // Ulang saran mm_2 yg baru ditolak DENGAN alasan_ulang -> diterima & alasan ikut di isi
                { jenis: 'menu_sepi', target_id: 'mm_2', judul: 'Ulang Diskon Cendol', isi: 'Cendol masih 0 terjual.', alasan_ulang: 'Stok menumpuk 40 porsi, 0 terjual 14 hari', aksi: { tipe: 'diskon_menu', menu_id: 'mm_2', diskon: 20 } },
                // Aksi berbeda (pengingat) pada mm_1 -> tetap diterima
                { jenis: 'ai_rekomendasi', target_id: 'mm_1', judul: 'Cek resep Laksa', isi: 'Tinjau tampilan menu.', aksi: { tipe: 'pengingat', teks: 'Periksa foto Laksa' } },
              ],
            }) } }],
            usage: { prompt_tokens: 500, completion_tokens: 500 },
          }),
        };
      }
      return origGlobalFetch(url, opts);
    };
    try {
      const memRes = await runGrowNightly(envMem, { now: runTue });
      assert.strictEqual(memRes.ok, true);
      assert.strictEqual(memRes.results[0].sumber, 'ai');
      assert.strictEqual(memRes.results[0].saran_dibuang, 1, 'saran ulang tanpa alasan_ulang dibuang');
    } finally {
      globalThis.fetch = origGlobalFetch;
    }
    assert.ok(capturedMemReq, 'OpenRouter dipanggil untuk K_MEM');
    const sysPrompt = capturedMemReq.messages[0].content;
    assert.ok(sysPrompt.includes('riwayat_keputusan_30_hari') && sysPrompt.includes('alasan_ulang'), 'prompt memuat aturan anti-ulang');
    const sentMem = JSON.parse(capturedMemReq.messages[1].content);
    assert.strictEqual(sentMem.riwayat_keputusan_30_hari.length, 10, 'ringkasan keputusan dibatasi maks 10 baris');
    const sentMemStr = JSON.stringify(sentMem.riwayat_keputusan_30_hari);
    assert.ok(!sentMemStr.includes('Saran Lama 42 Hari'), 'keputusan >30 hari tidak dikirim');
    assert.ok(!sentMemStr.includes('Rahasia Kedai Lain'), 'keputusan kedai lain tidak dikirim');
    assert.ok(!sentMemStr.includes('oleh_nama') && !sentMemStr.includes('sm_rej_1'), 'tidak mengirim nama staf atau ID internal');
    assert.strictEqual(sentMem.riwayat_keputusan_30_hari[0].target_id, 'mm_2', 'urut terbaru dulu');
    assert.strictEqual(sentMem.riwayat_keputusan_30_hari[1].alasan, 'Margin Laksa tipis');
    const newAiMem = envMem.DB._tables.grow_saran.filter((r) => r.kedai === K_MEM && r.status === 'baru');
    assert.strictEqual(newAiMem.length, 2, 'hanya 2 saran lolos (1 dibuang)');
    assert.ok(!newAiMem.some((r) => r.judul === 'Ulang Diskon Laksa'), 'saran ulang Laksa tanpa alasan dibuang');
    const cendolSaran = newAiMem.find((r) => r.target_id === 'mm_2');
    assert.ok(cendolSaran && cendolSaran.isi.includes('Alasan ulang: Stok menumpuk 40 porsi'), 'alasan_ulang tercatat di isi');
  }

  // 10c. Giliran batch 5 kedai: 12 kedai layak + 2 tidak layak, 3 malam berturut -> semua 12 terproses tepat sekali, malam ke-4 kembali ke awal
  {
    const rotLicenses = [];
    const rotSettings = [];
    const rotMenus = [];
    const rotOrders = [];
    const eligibleKodes = [];
    const saleDays = ['2026-12-10', '2026-12-14', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
    // 2 kedai tidak layak (tidak boleh menghabiskan slot batch)
    rotLicenses.push({ id: 'lr_ns', kode_warung: 'KM-ROT-00-NS', nama_warung: 'NS', email_pembeli: 'ns@r.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 });
    rotSettings.push({ id: 'sr_ns', key: 'tz_KM-ROT-00-NS', value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) });
    rotMenus.push({ id: 'mr_ns', kedai: 'KM-ROT-00-NS', nama: 'M', harga: 5000, modal: 2000, dapur: 'D1', kategori: 'M', stok: 10, diskon: 0, foto_url: '' });
    rotOrders.push(mkOrder('or_ns1', 'KM-ROT-00-NS', 'mr_ns', 'M', 1, 5000, '2026-12-01T05:00:00.000Z'));
    rotOrders.push(mkOrder('or_ns2', 'KM-ROT-00-NS', 'mr_ns', 'M', 1, 5000, '2026-12-02T05:00:00.000Z'));
    rotOrders.push(mkOrder('or_ns3', 'KM-ROT-00-NS', 'mr_ns', 'M', 1, 5000, '2026-12-03T05:00:00.000Z'));
    rotLicenses.push({ id: 'lr_nw', kode_warung: 'KM-ROT-07-NEW', nama_warung: 'NW', email_pembeli: 'nw@r.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 });
    rotSettings.push({ id: 'sr_nw', key: 'tz_KM-ROT-07-NEW', value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) });
    rotMenus.push({ id: 'mr_nw', kedai: 'KM-ROT-07-NEW', nama: 'M', harga: 5000, modal: 2000, dapur: 'D1', kategori: 'M', stok: 10, diskon: 0, foto_url: '' });
    rotOrders.push(mkOrder('or_nw1', 'KM-ROT-07-NEW', 'mr_nw', 'M', 1, 5000, '2026-12-21T05:00:00.000Z'));
    // 12 kedai layak
    for (let i = 1; i <= 12; i++) {
      const k = `KM-ROT-${String(i).padStart(2, '0')}`;
      eligibleKodes.push(k);
      rotLicenses.push({ id: `lr_${i}`, kode_warung: k, nama_warung: `W ${i}`, email_pembeli: `w${i}@r.test`, aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosA, katalog: 1 });
      rotSettings.push({ id: `sr_${i}`, key: 'tz_' + k, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) });
      rotMenus.push({ id: `mr_${i}`, kedai: k, nama: `Menu ${i}`, harga: 5000, modal: 2000, dapur: 'D1', kategori: 'M', stok: 10, diskon: 0, foto_url: '' });
      for (const d of saleDays) {
        rotOrders.push(mkOrder(`or_${i}_${d}`, k, `mr_${i}`, `Menu ${i}`, 2, 5000, `${d}T05:00:00.000Z`));
      }
    }
    const envRot = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_rot',
      OPENROUTER_API_KEY: '',
      tables: {
        licenses: rotLicenses, settings: rotSettings, menus: rotMenus, orders: rotOrders,
        bahan: [], grow_saran: [], grow_briefing: [], grow_laporan_mingguan: [], grow_ai_usage: [], grow_keputusan_riwayat: [],
      },
    });
    const r1 = await runGrowNightly(envRot, { now: new Date('2026-12-21T18:00:00.000Z') }); // 22 Des
    const r2 = await runGrowNightly(envRot, { now: new Date('2026-12-22T18:00:00.000Z') }); // 23 Des
    const r3 = await runGrowNightly(envRot, { now: new Date('2026-12-23T18:00:00.000Z') }); // 24 Des
    const createdOf = (res) => res.results.filter((x) => x.status === 'created').map((x) => x.kode);
    assert.deepStrictEqual(createdOf(r1), ['KM-ROT-01', 'KM-ROT-02', 'KM-ROT-03', 'KM-ROT-04', 'KM-ROT-05']);
    assert.strictEqual(r1.cursor_sesudah, 'KM-ROT-05');
    assert.deepStrictEqual(createdOf(r2), ['KM-ROT-06', 'KM-ROT-07', 'KM-ROT-08', 'KM-ROT-09', 'KM-ROT-10']);
    assert.strictEqual(r2.cursor_sesudah, 'KM-ROT-10');
    assert.deepStrictEqual(createdOf(r3), ['KM-ROT-11', 'KM-ROT-12']);
    assert.strictEqual(r3.cursor_sesudah, '');
    const counts = {};
    for (const k of [...createdOf(r1), ...createdOf(r2), ...createdOf(r3)]) counts[k] = (counts[k] || 0) + 1;
    assert.strictEqual(Object.keys(counts).length, 12, 'semua 12 kedai layak terproses');
    for (const k of eligibleKodes) assert.strictEqual(counts[k], 1, `${k} terproses tepat sekali`);
    assert.strictEqual(counts['KM-ROT-00-NS'] || 0, 0, 'kedai tanpa jualan tidak terproses');
    assert.strictEqual(counts['KM-ROT-07-NEW'] || 0, 0, 'kedai baru tidak terproses');
    // Malam ke-4 kembali ke batch awal
    const r4 = await runGrowNightly(envRot, { now: new Date('2026-12-24T18:00:00.000Z') }); // 25 Des
    assert.deepStrictEqual(createdOf(r4), ['KM-ROT-01', 'KM-ROT-02', 'KM-ROT-03', 'KM-ROT-04', 'KM-ROT-05']);
    assert.strictEqual(r4.cursor_sesudah, 'KM-ROT-05');
  }

  // 11. Jalur node:sqlite asli (Node 22+) — migrasi DB Putaran 5 (tanpa kolom sumber & 3 tabel baru) + schema.sql penuh
  let DatabaseSync = null;
  try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) {}
  if (DatabaseSync) {
    const schemaFull = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
    const dbFull = new DatabaseSync(':memory:');
    dbFull.exec(schemaFull);
    for (const tbl of ['grow_saran', 'grow_briefing', 'grow_laporan_mingguan', 'grow_ai_usage', 'grow_keputusan_riwayat']) {
      assert.ok(dbFull.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tbl), 'schema.sql memuat ' + tbl);
    }
    dbFull.close();

    // DB Putaran 5 lama tanpa kolom sumber & tanpa grow_briefing/grow_laporan_mingguan/grow_ai_usage
    const cut17 = schemaFull.indexOf('-- 17. grow_briefing');
    const legacySchema = schemaFull.slice(0, cut17).replace("  sumber TEXT NOT NULL DEFAULT 'aturan' CHECK (sumber IN ('aturan', 'ai')),\n", '');
    const dbOld = new DatabaseSync(':memory:');
    dbOld.exec(legacySchema);
    const colsBefore = dbOld.prepare('PRAGMA table_info(grow_saran)').all().map((c) => c.name);
    assert.ok(!colsBefore.includes('sumber'), 'DB Putaran 5 belum punya kolom sumber');
    const ins = (tbl, r) => {
      const c = Object.keys(r);
      dbOld.prepare(`INSERT INTO ${tbl} (${c.map((x) => '"' + x + '"').join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((x) => r[x] === undefined ? null : r[x]));
    };
    ins('licenses', licensesSeed[0]);
    ins('settings', settingsSeed[0]);
    for (const m of menusSeed.filter((x) => x.kedai === K_A)) ins('menus', m);
    for (const o of ordersSeed.filter((x) => x.kedai === K_A)) ins('orders', o);
    const wrapStmt = (sql, args = []) => {
      const norm = args.map((v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v)));
      return {
        _execSync() {
          const st = dbOld.prepare(sql);
          if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) return { results: st.all(...norm).map((x) => ({ ...x })), success: true, meta: { changes: 0 } };
          return { results: [], success: true, meta: { changes: Number(st.run(...norm).changes || 0) } };
        },
        bind: (...next) => wrapStmt(sql, next),
        all: async () => ({ results: dbOld.prepare(sql).all(...norm).map((x) => ({ ...x })), success: true, meta: { changes: 0 } }),
        first: async () => { const r = dbOld.prepare(sql).get(...norm); return r === undefined ? null : { ...r }; },
        run: async () => ({ results: [], success: true, meta: { changes: Number(dbOld.prepare(sql).run(...norm).changes || 0) } }),
      };
    };
    const envReal = makeMockWorkerEnv({
      PAYMENT_WEBHOOK_SECRET: 'wh_ai_real',
      OPENROUTER_API_KEY: '',
      DB: {
        prepare: (s) => wrapStmt(s, []),
        async batch(stmts) {
          dbOld.exec('BEGIN IMMEDIATE');
          try { const o = stmts.map((s) => s._execSync()); dbOld.exec('COMMIT'); return o; }
          catch (e) { try { dbOld.exec('ROLLBACK'); } catch (_) {} throw e; }
        },
      },
    });
    const resReal = await runGrowNightly(envReal, { now: runTue });
    assert.strictEqual(resReal.ok, true);
    assert.strictEqual(resReal.results[0].status, 'created');
    const colsAfter = dbOld.prepare('PRAGMA table_info(grow_saran)').all().map((c) => c.name);
    assert.ok(colsAfter.includes('sumber'), 'ensureGrowSaranTable menambah kolom sumber');
    for (const tbl of ['grow_briefing', 'grow_laporan_mingguan', 'grow_ai_usage', 'grow_keputusan_riwayat']) {
      assert.ok(dbOld.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tbl), 'ensureGrowAiTables membuat ' + tbl);
    }
    dbOld.close();
  }

  // 12. Cek UI bos.html, sw.js cache bump, bos.js, & 18 kunci baru bahasa-core.js + lang-*.js (ms/id/en)
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const iBrief = bosHtml.indexOf('id="growBriefingCard"');
  const iSaran = bosHtml.indexOf('id="growSaranCard"');
  const iWeek = bosHtml.indexOf('id="growMingguanCard"');
  assert.ok(iBrief > 0 && iSaran > iBrief && iWeek > iSaran, 'urutan growBriefingCard -> growSaranCard -> growMingguanCard');
  assert.ok(bosHtml.includes('style.css?v=14.1') && bosHtml.includes('bahasa-core.js?v=13.23') && bosHtml.includes('bos.js?v=14.6'), 'bos.html ?v= dinaikkan');

  const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(swJs.includes("kasirmudah-v93") && swJs.includes("'style.css?v=14.1'") && swJs.includes("'bahasa-core.js?v=13.23'") && swJs.includes("'lang-ms.js?v=13.23'") && swJs.includes("'bos.js?v=14.6'"), 'sw.js CACHE & CORE diperbarui');

  const bosWrap = setupApiCtx({ tablesData: {} });
  bosWrap.ctx.localStorage.setItem('bahasa_hp', 'id');
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung(K_A);
  seedShopTokens(bosWrap.ctx, K_A);
  loadBootedModule(bosWrap.ctx, 'bos.js');
  loadBootedModule(bosWrap.ctx, 'bos-grow.js');

  const calledUrls = [];
  const origFetch = bosWrap.ctx.fetch;
  bosWrap.ctx.fetch = async (url, opts) => {
    const u = String(url || '');
    calledUrls.push(u);
    if (u.includes('/api/grow/briefing')) {
      const b = { ok: true, mode_awal: true, hari_jualan: 1, min_hari_jualan: 3, bahasa: 'id', briefing: null, mingguan: null, contoh_demo: { label_demo: 'Contoh dari kedai demo', keterangan: 'Saran kedai sendiri muncul sesudah 3 hari jualan.', keadaan_kemarin: 'x', prioritas_hari_ini: 'y', angka_dijaga: 'z' } };
      return { ok: true, status: 200, text: async () => JSON.stringify(b), json: async () => b, headers: { get: () => 'application/json' } };
    }
    if (u.includes('/api/grow/saran/list')) {
      const s = { ok: true, baru: [], riwayat: [] };
      return { ok: true, status: 200, text: async () => JSON.stringify(s), json: async () => s, headers: { get: () => 'application/json' } };
    }
    if (u.includes('/api/grow/ringkasan')) {
      const d = { ok: true, zona_waktu: 'Asia/Kuala_Lumpur', tanggal: '2026-12-22', hari_ini: { omzet: 0, pesanan: 0, porsi_terjual: 0 }, kemarin_sama_jam: { omzet: 0, pesanan: 0 }, perubahan_persen: null, menu_terlaris: [], menu_sepi: [], stok_menipis: [], stok_habis: [], bahan_menipis: [], jam_ramai: { jam: null, pesanan: 0, per_jam: [] }, batal: { jumlah_7_hari: 0, persen_dari_pesanan: 0 } };
      return { ok: true, status: 200, text: async () => JSON.stringify(d), json: async () => d, headers: { get: () => 'application/json' } };
    }
    return origFetch(url, opts);
  };
  await bosWrap.ctx.window.muatRuangGrow();
  assert.ok(calledUrls.some((u) => u.includes('/api/grow/briefing')), 'muatRuangGrow panggil briefing');
  assert.ok(!calledUrls.some((u) => u.includes('/api/grow/saran/buat')), 'muatRuangGrow tidak auto-panggil saran/buat');

  const p6Keys = [
    'grow_saran_badge_ai', 'grow_briefing_judul', 'grow_briefing_kosong', 'grow_briefing_kemarin',
    'grow_briefing_prioritas', 'grow_briefing_angka', 'grow_briefing_saya_buat', 'grow_briefing_tidak_cocok',
    'grow_briefing_respon_tersimpan', 'grow_briefing_respon_buat_ok', 'grow_briefing_respon_tidak_ok',
    'grow_briefing_hasil_judul', 'grow_briefing_demo_badge', 'grow_briefing_demo_info',
    'grow_briefing_hari_jualan', 'grow_mingguan_judul', 'grow_mingguan_kosong', 'grow_mingguan_sorotan',
  ];
  assert.strictEqual(p6Keys.length, 18);
  const kamus = bosWrap.ctx.window.KAMUS_KASIRMUDAH;
  for (const lang of ['ms', 'id', 'en']) {
    for (const k of p6Keys) {
      assert.ok(typeof kamus[lang][k] === 'string' && kamus[lang][k].trim().length > 0, `Missing ${lang}.${k}`);
    }
  }
}

async function testMesinGrowSelectPutaran7() {
  const workerMod = await getWorkerMod();
  const worker = workerMod.default;
  const {
    hashPin,
    getGrowAiBaseUrl,
    getGrowAiApiKey,
    GROW_AI_DEFAULT_BASE_URL,
    GROW_AI_DEFAULT_MODEL_MAX,
    GROW_AI_DEFAULT_MODEL_FLASH,
    GROW_SELECT_SESSION_TTL_MS,
  } = workerMod;

  assert.strictEqual(GROW_AI_DEFAULT_BASE_URL, 'https://openrouter.ai/api/v1');
  assert.strictEqual(GROW_SELECT_SESSION_TTL_MS, 30 * 60 * 1000);
  assert.strictEqual(getGrowAiBaseUrl({}), 'https://openrouter.ai/api/v1');
  assert.strictEqual(getGrowAiBaseUrl({ GROW_AI_BASE_URL: 'https://mock-ai.example/custom/v1/' }), 'https://mock-ai.example/custom/v1');
  assert.strictEqual(getGrowAiApiKey({ OPENROUTER_API_KEY: 'or-fallback' }), 'or-fallback');
  assert.strictEqual(getGrowAiApiKey({ GROW_AI_API_KEY: 'gen-primary', OPENROUTER_API_KEY: 'or-fallback' }), 'gen-primary');

  const pinBos = await hashPin('1234');
  const pinBosB = await hashPin('5678');
  const pinKas = await hashPin('2222');
  const pinPel = await hashPin('1111');
  const pinDap = await hashPin('3333');

  const nowIso = new Date().toISOString();
  const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
  const twoDaysAgoIso = new Date(Date.now() - 2 * 86400000).toISOString();
  const mkOrd = (id, kedai, menuId, menu, qty, harga, createdAt, status = 'selesai') => ({
    id, kedai, meja: 'M1', menu_id: menuId, menu, qty, harga,
    status, catatan: '', created_at: createdAt, updated_at: createdAt,
  });

  const K_STOK = 'KM-SEL-STOK';
  const K_UNT = 'KM-SEL-UNT';
  const K_SEPI = 'KM-SEL-SEPI';
  const K_GROW = 'KM-SEL-GROW';
  const K_CAP = 'KM-SEL-CAP';
  const K_B = 'KM-SEL-B';

  const makeEnv = (extra = {}) => makeMockWorkerEnv({
    PAYMENT_WEBHOOK_SECRET: 'wh_sel',
    ...extra,
    tables: {
      licenses: [
        { id: 'ls_1', kode_warung: K_STOK, nama_warung: 'WarungRahasiaStok', email_pembeli: 'rahasia_bos@sel.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBos, katalog: 1 },
        { id: 'ls_2', kode_warung: K_UNT, nama_warung: 'Warung Untung', email_pembeli: 'u@sel.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBos, katalog: 1 },
        { id: 'ls_3', kode_warung: K_SEPI, nama_warung: 'Warung Sepi', email_pembeli: 's@sel.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBos, katalog: 1 },
        { id: 'ls_4', kode_warung: K_GROW, nama_warung: 'Warung Grow', email_pembeli: 'g@sel.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBos, katalog: 1 },
        { id: 'ls_5', kode_warung: K_CAP, nama_warung: 'Warung Cap', email_pembeli: 'c@sel.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBos, katalog: 1 },
        { id: 'ls_6', kode_warung: K_B, nama_warung: 'Warung B', email_pembeli: 'b@sel.test', aktif: 1, sampai_tanggal: '2099-01-01', tier: 'RM 99', pin_bos: pinBosB, katalog: 1 },
      ],
      stafs: [
        { id: 'sf_k', kedai: K_STOK, nama: 'RahasiaKasirSiti', peran: 'Kasir', pin: pinKas, dapur: '' },
        { id: 'sf_p', kedai: K_STOK, nama: 'RahasiaPelayanRoni', peran: 'Pelayan', pin: pinPel, dapur: '' },
        { id: 'sf_d', kedai: K_STOK, nama: 'Chef Rahasia', peran: 'Dapur', pin: pinDap, dapur: 'D1' },
      ],
      settings: [
        { id: 'st_1', key: 'tz_' + K_STOK, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
        { id: 'st_2', key: 'tz_' + K_UNT, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
        { id: 'st_3', key: 'tz_' + K_SEPI, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
        { id: 'st_4', key: 'tz_' + K_GROW, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
        { id: 'st_5', key: 'tz_' + K_CAP, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
        { id: 'st_6', key: 'tz_' + K_B, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
      ],
      menus: [
        // K_STOK: menu terlaris stok 0 -> pintu stok
        { id: 'ms_1', kedai: K_STOK, nama: 'Nasi Goreng', harga: 12, modal: 5, dapur: 'D1', kategori: 'Makan', stok: 0, diskon: 0, foto_url: '' },
        { id: 'ms_2', kedai: K_STOK, nama: 'Es Teh', harga: 4, modal: 1, dapur: 'D1', kategori: 'Minum', stok: 20, diskon: 0, foto_url: '' },
        { id: 'ms_3', kedai: K_STOK, nama: 'Roti Bakar', harga: 8, modal: 3, dapur: 'D1', kategori: 'Snack', stok: 15, diskon: 0, foto_url: '' },
        // K_UNT: stok aman, penjualan jalan, margin tipis (<35%) -> pintu untung
        { id: 'mu_1', kedai: K_UNT, nama: 'Sate Ayam', harga: 10, modal: 8, dapur: 'D1', kategori: 'Makan', stok: 100, diskon: 0, foto_url: '' },
        // K_SEPI: stok aman, kemarin ada jualan tapi hari ini 0 -> pintu sepi
        { id: 'mq_1', kedai: K_SEPI, nama: 'Soto', harga: 12, modal: 4, dapur: 'D1', kategori: 'Makan', stok: 100, diskon: 0, foto_url: '' },
        // K_GROW: stok aman, margin sehat, hari ini > kemarin -> pintu berkembang
        { id: 'mg_1', kedai: K_GROW, nama: 'Bakso', harga: 15, modal: 5, dapur: 'D1', kategori: 'Makan', stok: 100, diskon: 0, foto_url: '' },
        // K_CAP: plafon habis -> fallback pohon aturan
        { id: 'mc_1', kedai: K_CAP, nama: 'Mie Ayam', harga: 12, modal: 4, dapur: 'D1', kategori: 'Makan', stok: 0, diskon: 0, foto_url: '' },
      ],
      bahan: [],
      orders: [
        mkOrd('ORD_SECRET_1', K_STOK, 'ms_1', 'Nasi Goreng', 8, 12, yesterdayIso),
        mkOrd('ORD_SECRET_2', K_STOK, 'ms_2', 'Es Teh', 5, 4, yesterdayIso),
        mkOrd('ou_1', K_UNT, 'mu_1', 'Sate Ayam', 4, 10, yesterdayIso),
        mkOrd('ou_2', K_UNT, 'mu_1', 'Sate Ayam', 4, 10, nowIso),
        mkOrd('oq_1', K_SEPI, 'mq_1', 'Soto', 5, 12, yesterdayIso),
        mkOrd('og_1', K_GROW, 'mg_1', 'Bakso', 3, 15, twoDaysAgoIso),
        mkOrd('og_2', K_GROW, 'mg_1', 'Bakso', 3, 15, yesterdayIso),
        mkOrd('og_3', K_GROW, 'mg_1', 'Bakso', 6, 15, nowIso),
        mkOrd('oc_1', K_CAP, 'mc_1', 'Mie Ayam', 6, 12, yesterdayIso),
      ],
      grow_saran: [],
      grow_briefing: [],
      grow_laporan_mingguan: [],
      grow_ai_usage: [
        { id: 'uc_1', kedai: K_CAP, bulan: new Date().toISOString().slice(0, 7), model: GROW_AI_DEFAULT_MODEL_MAX, panggilan: 99, prompt_tokens: 100000, completion_tokens: 500000, reasoning_tokens: 0, biaya_rm: 5.0, updated_at: nowIso },
      ],
      grow_keputusan_riwayat: [],
      grow_select_sesi: [],
    },
  });

  const login = async (env, kode, pin, peran) => {
    const r = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: kode, pin, peran });
    assert.strictEqual(r.status, 200, 'login ' + kode + ' ' + peran);
    return { 'X-Shop-Token': r.body.token };
  };

  // 1. RBAC di semua 5 endpoint baru + tanpa token 401 + kasir/pelayan/dapur/beda warung 403
  const envBase = makeEnv({ GROW_AI_API_KEY: '', OPENROUTER_API_KEY: '' });
  const hBosStok = await login(envBase, K_STOK, '1234', 'bos');
  const hBosUnt = await login(envBase, K_UNT, '1234', 'bos');
  const hBosSepi = await login(envBase, K_SEPI, '1234', 'bos');
  const hBosGrow = await login(envBase, K_GROW, '1234', 'bos');
  const hBosB = await login(envBase, K_B, '5678', 'bos');
  const hKas = await login(envBase, K_STOK, '2222', 'kasir');
  const hPel = await login(envBase, K_STOK, '1111', 'pelayan');
  const hDap = await login(envBase, K_STOK, '3333', 'dapur');

  const selectEndpoints = [
    '/api/grow/select/beranda',
    '/api/grow/select/mulai',
    '/api/grow/select/pilih',
    '/api/grow/select/kembali',
    '/api/grow/select/respon',
  ];
  for (const ep of selectEndpoints) {
    assert.strictEqual((await callWorker(worker, envBase, ep, 'POST', { kode_warung: K_STOK })).status, 401, ep + ' tanpa token -> 401');
    assert.strictEqual((await callWorker(worker, envBase, ep, 'POST', { kode_warung: K_STOK }, hKas)).status, 403, ep + ' kasir -> 403');
    assert.strictEqual((await callWorker(worker, envBase, ep, 'POST', { kode_warung: K_STOK }, hPel)).status, 403, ep + ' pelayan -> 403');
    assert.strictEqual((await callWorker(worker, envBase, ep, 'POST', { kode_warung: K_STOK }, hDap)).status, 403, ep + ' dapur -> 403');
    assert.strictEqual((await callWorker(worker, envBase, ep, 'POST', { kode_warung: K_STOK }, hBosB)).status, 403, ep + ' beda warung -> 403');
  }

  // 2. Empat pintu tampil & kartu "Paling penting hari ini" menunjuk pintu yang benar
  const bStok = await callWorker(worker, envBase, '/api/grow/select/beranda', 'POST', { kode_warung: K_STOK, bahasa: 'id' }, hBosStok);
  assert.strictEqual(bStok.status, 200, 'beranda stok error: ' + JSON.stringify(bStok.body));
  assert.strictEqual(bStok.body.pintu.length, 4);
  assert.deepStrictEqual(
    bStok.body.pintu.map((p) => p.label),
    ['Kedai lagi sepi', 'Untung tipis', 'Stok bermasalah', 'Mau berkembang']
  );
  assert.strictEqual(bStok.body.paling_penting.pintu, 'stok', 'stok habis -> pintu stok');

  const bUnt = await callWorker(worker, envBase, '/api/grow/select/beranda', 'POST', { kode_warung: K_UNT, bahasa: 'id' }, hBosUnt);
  assert.strictEqual(bUnt.body.paling_penting.pintu, 'untung', 'margin tipis -> pintu untung');

  const bSepi = await callWorker(worker, envBase, '/api/grow/select/beranda', 'POST', { kode_warung: K_SEPI, bahasa: 'id' }, hBosSepi);
  assert.strictEqual(bSepi.body.paling_penting.pintu, 'sepi', 'hari ini 0 vs kemarin ramai -> pintu sepi');

  const bGrow = await callWorker(worker, envBase, '/api/grow/select/beranda', 'POST', { kode_warung: K_GROW, bahasa: 'id' }, hBosGrow);
  assert.strictEqual(bGrow.body.paling_penting.pintu, 'berkembang', 'kedai sehat -> pintu berkembang');

  // 3. Alur ujung ke ujung (kunci kosong): mulai -> pilih -> pilih -> pilih -> kartu tindakan -> respon buat
  const s1 = await callWorker(worker, envBase, '/api/grow/select/mulai', 'POST', { kode_warung: K_STOK, pintu: 'stok', bahasa: 'id' }, hBosStok);
  assert.strictEqual(s1.status, 200);
  assert.strictEqual(s1.body.sumber, 'aturan');
  assert.strictEqual(s1.body.tingkat, 1);
  assert.strictEqual(s1.body.version, 1);
  assert.ok(s1.body.pilihan.length >= 3 && s1.body.pilihan.length <= 4, 'tingkat 1 ada 3-4 pilihan');

  const s2 = await callWorker(worker, envBase, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: s1.body.sesi_id, pilihan_id: s1.body.pilihan[0].id }, hBosStok);
  assert.strictEqual(s2.status, 200);
  assert.strictEqual(s2.body.sumber, 'aturan');
  assert.strictEqual(s2.body.tingkat, 2);
  assert.strictEqual(s2.body.version, 2);
  assert.ok(s2.body.pilihan.length >= 3 && s2.body.pilihan.length <= 4);

  const s3 = await callWorker(worker, envBase, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: s1.body.sesi_id, pilihan_id: s2.body.pilihan[0].id }, hBosStok);
  assert.strictEqual(s3.status, 200);
  assert.strictEqual(s3.body.tingkat, 3);
  assert.strictEqual(s3.body.tahap, 'pilihan');
  assert.strictEqual(s3.body.version, 3);

  const sEnd = await callWorker(worker, envBase, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: s1.body.sesi_id, pilihan_id: s3.body.pilihan[0].id }, hBosStok);
  assert.strictEqual(sEnd.status, 200);
  assert.strictEqual(sEnd.body.tahap, 'tindakan');
  assert.strictEqual(sEnd.body.sumber, 'aturan');
  assert.strictEqual(sEnd.body.version, 4);
  assert.ok(sEnd.body.tindakan && sEnd.body.tindakan.tindakan.length > 0);
  assert.ok(sEnd.body.tindakan.perkiraan_hasil_rm >= 0);
  assert.ok(['ringan', 'sedang'].includes(sEnd.body.tindakan.usaha));
  assert.ok(sEnd.body.tindakan.modal_rm >= 0);
  assert.ok(sEnd.body.tindakan.risiko.length > 0);

  // Simpan "Saya buat" ke ingatan keputusan dengan sumber_jenis = 'select'
  const sResp = await callWorker(worker, envBase, '/api/grow/select/respon', 'POST', { kode_warung: K_STOK, sesi_id: s1.body.sesi_id, respon: 'buat' }, hBosStok);
  assert.strictEqual(sResp.status, 200);
  assert.strictEqual(sResp.body.status_respon, 'buat');
  assert.strictEqual(sResp.body.version, 5);
  const kep1 = envBase.DB._tables.grow_keputusan_riwayat.find((r) => r.referensi_id === 'select:' + s1.body.sesi_id);
  assert.ok(kep1 && kep1.sumber_jenis === 'select' && kep1.keputusan === 'buat' && kep1.aksi_tipe === 'select', 'respon Saya buat tersimpan dengan sumber_jenis select');

  // 3b. Dua request pilih bersamaan pada versi sesi yang sama: tepat satu 200, satu 409 Conflict
  const sRace = await callWorker(worker, envBase, '/api/grow/select/mulai', 'POST', { kode_warung: K_STOK, pintu: 'stok', bahasa: 'id' }, hBosStok);
  assert.strictEqual(sRace.status, 200);
  assert.strictEqual(sRace.body.version, 1);
  const [raceA, raceB] = await Promise.all([
    callWorker(worker, envBase, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: sRace.body.sesi_id, pilihan_id: sRace.body.pilihan[0].id }, hBosStok),
    callWorker(worker, envBase, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: sRace.body.sesi_id, pilihan_id: sRace.body.pilihan[1].id }, hBosStok),
  ]);
  const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
  assert.deepStrictEqual(raceStatuses, [200, 409], 'dua request pilih bersamaan -> satu 200, satu 409');
  const raceWin = raceA.status === 200 ? raceA : raceB;
  const raceLose = raceA.status === 409 ? raceA : raceB;
  assert.strictEqual(raceWin.body.version, 2, 'versi sesi pemenang naik menjadi 2');
  assert.strictEqual(raceLose.body.conflict, true, 'response 409 menandai conflict');
  assert.ok(raceLose.body.sesi && raceLose.body.sesi.sesi_id === sRace.body.sesi_id && raceLose.body.sesi.version === 2, 'response 409 mengirim state sesi terbaru untuk reload');

  // 4. GROW_AI_BASE_URL diganti mock + GROW_AI_API_KEY prioritas:
  //    tingkat 1-3 pakai MODEL_FLASH, saran akhir pakai MODEL_MAX, Tidak cocok, Kembali, plafon mencatat, payload bebas PII, sesi kedaluwarsa 30 menit
  const origGlobalFetch = globalThis.fetch;
  const mockCalls = [];
  const envAi = makeEnv({
    GROW_AI_BASE_URL: 'https://mock-ai.example/custom/v1',
    GROW_AI_API_KEY: 'sk-generic-primary',
    OPENROUTER_API_KEY: 'sk-or-unused-fallback',
  });
  const hBosAi = await login(envAi, K_STOK, '1234', 'bos');
  const hBosCap = await login(envAi, K_CAP, '1234', 'bos');

  globalThis.fetch = async (url, opts) => {
    const u = String(url || '');
    if (u.startsWith('https://mock-ai.example/custom/v1/chat/completions')) {
      const parsed = JSON.parse(opts.body);
      mockCalls.push({ url: u, auth: opts.headers.Authorization, body: parsed });
      const userObj = JSON.parse(parsed.messages[1].content);
      const isAction = parsed.model === GROW_AI_DEFAULT_MODEL_MAX;
      const content = isAction
        ? {
            judul: 'Siapkan Nasi Goreng 8 porsi',
            tindakan: 'Masak ulang 8 porsi Nasi Goreng sebelum jam ramai hari ini.',
            perkiraan_hasil_rm: 96,
            dasar_perkiraan: '8 porsi × RM 12',
            usaha: 'sedang',
            modal_rm: 40,
            risiko: 'Jangan berlebih jika hujan membuat kedai sepi.',
            target_id: 'ms_1',
          }
        : {
            judul_langkah: `Langkah ${userObj.tingkat}`,
            pertanyaan: `Pertanyaan AI tingkat ${userObj.tingkat}?`,
            pilihan: [
              { id: `p${userObj.tingkat}_a${mockCalls.length}`, label: `Opsi A${mockCalls.length} Nasi Goreng`, ringkas: 'Fokus stok 0', target_id: 'ms_1' },
              { id: `p${userObj.tingkat}_b${mockCalls.length}`, label: `Opsi B${mockCalls.length} Es Teh`, ringkas: 'Cek stok 20', target_id: 'ms_2' },
              { id: `p${userObj.tingkat}_c${mockCalls.length}`, label: `Opsi C${mockCalls.length} Kedai`, ringkas: 'Cek keseluruhan', target_id: 'kedai' },
            ],
          };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          model: parsed.model,
          choices: [{ message: { content: JSON.stringify(content) } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500 },
        }),
      };
    }
    return origGlobalFetch(url, opts);
  };

  try {
    // Mulai tingkat 1 (MODEL_FLASH)
    const a1 = await callWorker(worker, envAi, '/api/grow/select/mulai', 'POST', { kode_warung: K_STOK, pintu: 'stok', bahasa: 'id' }, hBosAi);
    assert.strictEqual(a1.status, 200);
    assert.strictEqual(a1.body.sumber, 'ai');
    assert.strictEqual(mockCalls.length, 1);
    assert.strictEqual(mockCalls[0].url, 'https://mock-ai.example/custom/v1/chat/completions');
    assert.strictEqual(mockCalls[0].auth, 'Bearer sk-generic-primary', 'GROW_AI_API_KEY dipakai');
    assert.strictEqual(mockCalls[0].body.model, GROW_AI_DEFAULT_MODEL_FLASH, 'tingkat 1 pakai MODEL_FLASH');

    // Payload bebas data pribadi
    const sentStr = JSON.stringify(mockCalls[0].body.messages);
    for (const secret of ['RahasiaKasirSiti', 'RahasiaPelayanRoni', 'Chef Rahasia', 'rahasia_bos@sel.test', 'WarungRahasiaStok', K_STOK, 'ORD_SECRET_1', 'sk-generic-primary']) {
      assert.ok(!sentStr.includes(secret), 'payload AI tidak boleh memuat: ' + secret);
    }

    // Lanjut tingkat 2 (MODEL_FLASH)
    const a2 = await callWorker(worker, envAi, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, pilihan_id: a1.body.pilihan[0].id }, hBosAi);
    assert.strictEqual(a2.body.tingkat, 2);
    assert.strictEqual(mockCalls[1].body.model, GROW_AI_DEFAULT_MODEL_FLASH);

    // Tekan "Tidak cocok" di tingkat 2 -> tetap tingkat 2, opsi lama masuk pilihan_ditolak
    const a2Alt = await callWorker(worker, envAi, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, tidak_cocok: true }, hBosAi);
    assert.strictEqual(a2Alt.body.tingkat, 2);
    assert.strictEqual(a2Alt.body.sumber, 'ai');
    const rejPayload = JSON.parse(mockCalls[2].body.messages[1].content);
    assert.ok(rejPayload.pilihan_ditolak.includes(a2.body.pilihan[0].label), 'label ditolak dikirim agar tidak diulang');

    // Tekan "Kembali" -> balik ke tingkat 1 tanpa memanggil AI lagi
    const callsBeforeBack = mockCalls.length;
    const aBack = await callWorker(worker, envAi, '/api/grow/select/kembali', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id }, hBosAi);
    assert.strictEqual(aBack.status, 200);
    assert.strictEqual(aBack.body.tingkat, 1);
    assert.strictEqual(mockCalls.length, callsBeforeBack, 'kembali tidak memanggil AI ulang');

    // Maju lagi tingkat 1 -> 2 -> 3 -> tindakan akhir (MODEL_MAX)
    const f2 = await callWorker(worker, envAi, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, pilihan_id: aBack.body.pilihan[0].id }, hBosAi);
    const f3 = await callWorker(worker, envAi, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, pilihan_id: f2.body.pilihan[0].id }, hBosAi);
    assert.strictEqual(f3.body.tingkat, 3);
    assert.strictEqual(f3.body.tahap, 'pilihan');
    const fEnd = await callWorker(worker, envAi, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, pilihan_id: f3.body.pilihan[0].id }, hBosAi);
    assert.strictEqual(fEnd.body.tahap, 'tindakan');
    assert.strictEqual(fEnd.body.sumber, 'ai');
    assert.strictEqual(mockCalls[mockCalls.length - 1].body.model, GROW_AI_DEFAULT_MODEL_MAX, 'saran akhir pakai MODEL_MAX');
    assert.strictEqual(fEnd.body.tindakan.perkiraan_hasil_rm, 96);
    assert.strictEqual(fEnd.body.tindakan.usaha, 'sedang');
    assert.strictEqual(fEnd.body.tindakan.modal_rm, 40);

    // Respon "Tidak cocok" pada kartu tindakan akhir masuk ingatan keputusan (sumber_jenis = 'select')
    const rTidak = await callWorker(worker, envAi, '/api/grow/select/respon', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, respon: 'tidak_cocok', alasan: 'Bahan habis di pasar' }, hBosAi);
    assert.strictEqual(rTidak.status, 200);
    const kep2 = envAi.DB._tables.grow_keputusan_riwayat.find((r) => r.referensi_id === 'select:' + a1.body.sesi_id);
    assert.ok(kep2 && kep2.sumber_jenis === 'select' && kep2.keputusan === 'tidak_cocok' && kep2.alasan === 'Bahan habis di pasar');

    // Plafon mencatat semua panggilan AI
    const usageRow = envAi.DB._tables.grow_ai_usage.find((r) => r.kedai === K_STOK);
    assert.ok(usageRow && usageRow.panggilan === mockCalls.length && usageRow.biaya_rm > 0, 'plafon mencatat panggilan dan biaya RM');

    // Kedai yang plafonnya sudah habis -> jatuh ke pohon aturan tanpa memanggil AI
    const callsBeforeCap = mockCalls.length;
    const capStart = await callWorker(worker, envAi, '/api/grow/select/mulai', 'POST', { kode_warung: K_CAP, pintu: 'stok', bahasa: 'id' }, hBosCap);
    assert.strictEqual(capStart.status, 200);
    assert.strictEqual(capStart.body.sumber, 'aturan', 'plafon habis jatuh ke pohon aturan');
    assert.strictEqual(mockCalls.length, callsBeforeCap, 'plafon habis tidak memanggil AI');

    // Sesi kedaluwarsa 30 menit -> 410 expired:true
    const sesiRec = envAi.DB._tables.grow_select_sesi.find((r) => r.id === a1.body.sesi_id);
    sesiRec.expires_at = new Date(Date.now() - 1000).toISOString();
    const expRes = await callWorker(worker, envAi, '/api/grow/select/pilih', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id, tidak_cocok: true }, hBosAi);
    assert.strictEqual(expRes.status, 410);
    assert.strictEqual(expRes.body.expired, true);
    const expBack = await callWorker(worker, envAi, '/api/grow/select/kembali', 'POST', { kode_warung: K_STOK, sesi_id: a1.body.sesi_id }, hBosAi);
    assert.strictEqual(expBack.status, 410);
  } finally {
    globalThis.fetch = origGlobalFetch;
  }

  // 5. Cek schema.sql, bos.js (reload sesi pada 409), bos.html (growSelectCard di atas growBriefingCard), & kunci bahasa ms/id/en
  const schemaFull = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
  assert.ok(schemaFull.includes('CREATE TABLE IF NOT EXISTS grow_select_sesi'), 'schema.sql memuat grow_select_sesi');
  assert.ok(schemaFull.includes('version INTEGER NOT NULL DEFAULT 1'), 'schema.sql memuat kolom version di grow_select_sesi');
  assert.ok(schemaFull.includes("CHECK (sumber_jenis IN ('saran', 'briefing', 'hasil_7_hari', 'select'))"), 'schema.sql mengizinkan sumber_jenis select');
  const bosGrowSrc = fs.readFileSync(path.join(ROOT, 'bos-grow.js'), 'utf8');
  assert.ok(bosGrowSrc.includes('e.status === 409') && bosGrowSrc.includes('handleSelectConflict'), 'bos-grow.js menangani 409 dengan muat ulang sesi tanpa error');
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const iSel = bosHtml.indexOf('id="growSelectCard"');
  const iBr = bosHtml.indexOf('id="growBriefingCard"');
  assert.ok(iSel > 0 && iBr > iSel, 'growSelectCard berada di atas growBriefingCard');

  const bosWrap = setupApiCtx({ tablesData: {} });
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  const kamus = bosWrap.ctx.window.KAMUS_KASIRMUDAH;
  const p7Keys = [
    'grow_select_judul', 'grow_select_paling_penting', 'grow_select_masuk', 'grow_select_tingkat',
    'grow_select_tidak_cocok', 'grow_select_kembali', 'grow_select_mula_semula', 'grow_select_saya_buat',
    'grow_select_perkiraan', 'grow_select_usaha', 'grow_select_usaha_ringan', 'grow_select_usaha_sedang',
    'grow_select_modal', 'grow_select_risiko', 'grow_select_sesi_habis', 'grow_select_tersimpan',
  ];
  for (const lang of ['ms', 'id', 'en']) {
    for (const k of p7Keys) {
      assert.ok(typeof kamus[lang][k] === 'string' && kamus[lang][k].trim().length > 0, `Missing ${lang}.${k}`);
    }
  }
}

async function testKunciPaketModeAwalDanDemoGrow() {
  const { default: worker, hashPin, runGrowNightly, ADDON_PRICES_RM, getGrowAccessInfo, formatYmdInTz } = await getWorkerMod();

  // 1. Kunci & harga add-on Grow terdaftar di ADDON_PRICES_RM
  assert.strictEqual(ADDON_PRICES_RM.grow, 15, 'ADDON_PRICES_RM.grow harus 15');

  const todayJkt = formatYmdInTz(new Date(), 'Asia/Jakarta');
  const nowIso = new Date().toISOString();
  const sampleProof = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  const K_START = 'KM-GL-START';
  const K_START_AD = 'KM-GL-START-AD';
  const K_BIZ = 'KM-GL-BIZ';
  const K_BIZ_AD = 'KM-GL-BIZ-AD';
  const K_PRO = 'KM-GL-PRO';
  const K_TRIAL = 'KM-GL-TRIAL';
  const K_EMPTY = 'KM-GL-EMPTY';

  const pinBosHash = await hashPin('1234');
  const pinKasHash = await hashPin('2222');

  const mkLic = (id, kode, nama, tier) => ({
    id, kode_warung: kode, nama_warung: nama, email_pembeli: `${kode.toLowerCase()}@test.my`,
    pin_bos: pinBosHash,
    aktif: 1, sampai_tanggal: '2099-12-31', tier, periode: 'bulanan',
    max_kasir: 2, max_pelayan: 2, max_dapur: 2, max_staf_dapur: 2, max_meja: 20, max_menu: 200, katalog: 0,
    negara: 'MY', mata_uang: 'MYR',
  });

  const env = makeMockWorkerEnv({
    ADMIN_PASSWORD: 'admin-grow-lock-pw',
    GROW_AI_BASE_URL: 'https://mock-ai.locked-test/v1',
    GROW_AI_API_KEY: 'sk-should-never-be-called-for-locked',
    tables: {
      licenses: [
        mkLic('l_st', K_START, 'Kedai Starter Kunci', 'RM 29'),
        mkLic('l_stad', K_START_AD, 'Kedai Business Addon Req', 'RM 59'),
        mkLic('l_bz', K_BIZ, 'Kedai Biz Kunci', 'RM 59'),
        mkLic('l_bzad', K_BIZ_AD, 'Kedai Biz Addon', 'RM 59'),
        mkLic('l_pr', K_PRO, 'Kedai Pro', 'RM 99'),
        mkLic('l_tr', K_TRIAL, 'Kedai Trial', 'TRIAL'),
        mkLic('l_em', K_EMPTY, 'Kedai Kosong', 'RM 29'),
      ],
      stafs: [
        { id: 'st_gl_kas', kedai: K_START, nama: 'Kasir Starter', peran: 'Kasir', pin: pinKasHash, dapur: '' },
      ],
      settings: [
        { id: 'set_bz_ad', key: 'addons_' + K_BIZ_AD, value: JSON.stringify({ grow: true }) },
      ],
      menus: [
        { id: 'm_st_1', kedai: K_START, nama: 'Mee Goreng Mamak A', harga: 9, modal: 6, stok: 15, aktif: 1, kategori: 'Makanan', updated_at: nowIso },
        { id: 'm_bz_1', kedai: K_BIZ, nama: 'Roti Canai Rahasia B', harga: 4, modal: 2, stok: 20, aktif: 1, kategori: 'Sarapan', updated_at: nowIso },
        { id: 'm_pr_1', kedai: K_PRO, nama: 'Teh Tarik Pro', harga: 4, modal: 1, stok: 10, aktif: 1, kategori: 'Minuman', updated_at: nowIso },
        { id: 'm_pr_2', kedai: K_PRO, nama: 'Nasi Kerabu Pro', harga: 14, modal: 8, stok: 0, aktif: 1, kategori: 'Makanan', updated_at: nowIso },
      ],
      orders: [
        { id: 'o_st_1', kedai: K_START, status: 'selesai', menu: 'Mee Goreng Mamak A', qty: 3, harga: 9, total: 27, created_at: nowIso },
        { id: 'o_pr_1', kedai: K_PRO, status: 'selesai', menu: 'Teh Tarik Pro', qty: 2, harga: 4, total: 8, created_at: nowIso },
      ],
      bahan: [
        { id: 'b_st_1', kedai: K_START, nama: 'Mee Kuning', satuan: 'kilo', stok: 5, harga_satuan: 4, aktif: 1, updated_at: nowIso },
      ],
    },
  });

  const loginPin = async (kode, peran, pin, ip) => {
    const r = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: kode, peran, pin }, { 'cf-connecting-ip': ip });
    assert.strictEqual(r.status, 200, `Login ${kode} ${peran} gagal: ${JSON.stringify(r.body)}`);
    return r.body.token;
  };
  const tokStartBos = await loginPin(K_START, 'bos', '1234', '10.9.0.1');
  const tokStartKas = await loginPin(K_START, 'kasir', '2222', '10.9.0.2');
  const tokStartAdBos = await loginPin(K_START_AD, 'bos', '1234', '10.9.0.3');
  const tokBizBos = await loginPin(K_BIZ, 'bos', '1234', '10.9.0.4');
  const tokBizAdBos = await loginPin(K_BIZ_AD, 'bos', '1234', '10.9.0.5');
  const tokProBos = await loginPin(K_PRO, 'bos', '1234', '10.9.0.6');
  const tokTrialBos = await loginPin(K_TRIAL, 'bos', '1234', '10.9.0.7');
  const tokEmptyBos = await loginPin(K_EMPTY, 'bos', '1234', '10.9.0.8');

  // 2. Jalur pembelian add-on Grow yang sudah ada (/api/addon/request -> submit proof -> /api/admin/addon/approve)
  const adminLogin = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'admin-grow-lock-pw' });
  assert.strictEqual(adminLogin.status, 200);
  const adminHdr = { Authorization: 'Bearer ' + adminLogin.body.token };

  const reqAddonStarter = await callWorker(worker, env, '/api/addon/request', 'POST', {
    kode_warung: K_START,
    email_pembeli: `${K_START.toLowerCase()}@test.my`,
    jenis_addon: 'grow',
    paket: 'Add-on Grow',
    jumlah_lama: 0,
    jumlah_baru: 1,
  }, { 'X-Shop-Token': tokStartBos });
  assert.strictEqual(reqAddonStarter.status, 403, 'Starter RM 29 wajib ditolak beli add-on grow');

  const reqAddon = await callWorker(worker, env, '/api/addon/request', 'POST', {
    kode_warung: K_START_AD,
    email_pembeli: `${K_START_AD.toLowerCase()}@test.my`,
    jenis_addon: 'grow',
    paket: 'Add-on Grow',
    jumlah_lama: 0,
    jumlah_baru: 1,
  }, { 'X-Shop-Token': tokStartAdBos });
  assert.strictEqual(reqAddon.status, 200);
  assert.strictEqual(reqAddon.body.harga_paket, 15);
  const growReqId = reqAddon.body.row.id;

  const proofAddon = await callWorker(worker, env, '/api/payment/submit-proof', 'POST', {
    type: 'addon', reqId: growReqId, kode_warung: K_START_AD, jumlah_dibayar: 15, tanggal_bayar: todayJkt, bukti_bayar: sampleProof,
  }, { 'X-Shop-Token': tokStartAdBos });
  assert.strictEqual(proofAddon.status, 200);

  const approveAddon = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: growReqId }, adminHdr);
  assert.strictEqual(approveAddon.status, 200);
  const accStAd = await getGrowAccessInfo(env, K_START_AD);
  assert.strictEqual(accStAd.open, true, 'Starter dengan add-on grow aktif harus terbuka');
  assert.strictEqual(accStAd.addons.fitur.grow, true);

  // 3. Matriks kunci pada SEMUA 13 endpoint fitur /api/grow/*
  const gatedEndpoints = [
    ['/api/grow/ringkasan', {}],
    ['/api/grow/saran/buat', {}],
    ['/api/grow/saran/list', {}],
    ['/api/grow/saran/terima', { saran_id: 'nonexistent' }],
    ['/api/grow/saran/abaikan', { saran_id: 'nonexistent' }],
    ['/api/grow/bahasa', { bahasa: 'id' }],
    ['/api/grow/briefing', {}],
    ['/api/grow/briefing/respon', { briefing_id: 'nonexistent', respon: 'buat' }],
    ['/api/grow/select/beranda', {}],
    ['/api/grow/select/mulai', { pintu: 'sepi' }],
    ['/api/grow/select/pilih', { sesi_id: 'nonexistent', tidak_cocok: true }],
    ['/api/grow/select/kembali', { sesi_id: 'nonexistent' }],
    ['/api/grow/select/respon', { sesi_id: 'nonexistent', respon: 'buat' }],
  ];
  assert.strictEqual(gatedEndpoints.length, 13);

  const origGlobalFetch = globalThis.fetch;
  let aiFetchCount = 0;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('mock-ai.locked-test') || u.includes('openrouter.ai')) {
      aiFetchCount++;
      throw new Error('AI tidak boleh dipanggil untuk kedai terkunci atau demo! URL=' + u);
    }
    return origGlobalFetch(url, opts);
  };

  try {
    // 3a. Starter tanpa add-on & Business tanpa add-on: semua 13 endpoint -> 403 locked:true
    for (const [kode, tok] of [[K_START, tokStartBos], [K_BIZ, tokBizBos]]) {
      for (const [ep, extra] of gatedEndpoints) {
        const res = await callWorker(worker, env, ep, 'POST', { kode_warung: kode, ...extra }, { 'X-Shop-Token': tok });
        assert.strictEqual(res.status, 403, `${kode} ${ep} harus 403, dapat ${res.status}`);
        assert.strictEqual(res.body.locked, true, `${kode} ${ep} harus locked:true`);
        assert.strictEqual(res.body.kode_error, 'GROW_LOCKED', `${kode} ${ep} kode_error harus GROW_LOCKED`);
        assert.strictEqual(res.body.paket_pembuka, 'RM 99');
        assert.strictEqual(res.body.paket_pembuka_nama, 'Pro');
        assert.strictEqual(res.body.addon_key, 'grow');
        assert.strictEqual(res.body.addon_harga_rm, 15);
      }
    }

    // 3b. Starter+addon, Business+addon, Pro, TRIAL: TIDAK terkunci (bukan locked:true)
    for (const [kode, tok] of [
      [K_START_AD, tokStartAdBos],
      [K_BIZ_AD, tokBizAdBos],
      [K_PRO, tokProBos],
      [K_TRIAL, tokTrialBos],
    ]) {
      const rRing = await callWorker(worker, env, '/api/grow/ringkasan', 'POST', { kode_warung: kode }, { 'X-Shop-Token': tok });
      assert.strictEqual(rRing.status, 200, `${kode} /ringkasan harus 200`);
      const rBr = await callWorker(worker, env, '/api/grow/briefing', 'POST', { kode_warung: kode }, { 'X-Shop-Token': tok });
      assert.strictEqual(rBr.status, 200, `${kode} /briefing harus 200`);
      const rSel = await callWorker(worker, env, '/api/grow/select/beranda', 'POST', { kode_warung: kode }, { 'X-Shop-Token': tok });
      assert.strictEqual(rSel.status, 200, `${kode} /select/beranda harus 200`);
    }

    // 3c. Kasir 403 (bukan locked:true) & tanpa token 401
    for (const [ep, extra] of gatedEndpoints) {
      const rKas = await callWorker(worker, env, ep, 'POST', { kode_warung: K_START, ...extra }, { 'X-Shop-Token': tokStartKas });
      assert.strictEqual(rKas.status, 403, `kasir ${ep} harus 403`);
      assert.ok(!rKas.body.locked, `kasir ${ep} tidak boleh berlabel locked`);
      const rNo = await callWorker(worker, env, ep, 'POST', { kode_warung: K_START, ...extra });
      assert.strictEqual(rNo.status, 401, `no token ${ep} harus 401`);
    }

    // 4. Nightly job melewati kedai terkunci (nol biaya AI)
    const nightly = await runGrowNightly(env, { now: new Date().toISOString() });
    const skippedSt = (nightly.results || []).find((r) => r.kode === K_START);
    const skippedBz = (nightly.results || []).find((r) => r.kode === K_BIZ);
    assert.ok(skippedSt && skippedSt.status === 'skipped_locked', 'Starter terkunci harus di-skip nightly');
    assert.ok(skippedBz && skippedBz.status === 'skipped_locked', 'Business terkunci harus di-skip nightly');
    assert.strictEqual(aiFetchCount, 0, 'Kedai terkunci tidak boleh memicu panggilan AI');

    // 5. Mode awal kedai baru (terbuka tapi < 3 hari penjualan)
    const brPro = await callWorker(worker, env, '/api/grow/briefing', 'POST', { kode_warung: K_PRO, bahasa: 'id' }, { 'X-Shop-Token': tokProBos });
    assert.strictEqual(brPro.status, 200);
    assert.strictEqual(brPro.body.mode_awal, true);
    assert.strictEqual(brPro.body.hari_jualan, 1);
    assert.strictEqual(brPro.body.min_hari_jualan, 3);
    assert.strictEqual(brPro.body.menu_count, 2, 'menu_count harus sesuai menu kedai Pro');
    assert.strictEqual(brPro.body.stok_terisi_count, 1, 'stok_terisi_count hanya menghitung menu dengan stok > 0');

    // 6. Demo 3 langkah + TIGA pagar wajib
    // Snapshot semua tabel operasional & Grow sebelum demo
    const watchedTables = [
      'menus', 'orders', 'bahan',
      'grow_saran', 'grow_briefing', 'grow_laporan_mingguan',
      'grow_keputusan_riwayat', 'grow_select_sesi', 'grow_ai_usage',
    ];
    const snapBefore = {};
    for (const t of watchedTables) {
      snapBefore[t] = JSON.parse(JSON.stringify(env.DB._tables[t] || []));
    }

    // 6a. Demo dari layar terkunci (kedai A punya menu sendiri)
    const dLockedA = await callWorker(worker, env, '/api/grow/demo', 'POST', { kode_warung: K_START, bahasa: 'id' }, { 'X-Shop-Token': tokStartBos });
    assert.strictEqual(dLockedA.status, 200);
    assert.strictEqual(dLockedA.body.demo.is_demo, true);
    assert.strictEqual(dLockedA.body.demo.terkunci, true);
    assert.strictEqual(dLockedA.body.demo.paket_pembuka_nama, 'Pro');
    assert.strictEqual(dLockedA.body.demo.addon_harga_rm, 15);
    assert.strictEqual(dLockedA.body.demo.pakai_menu_asli, true);
    assert.strictEqual(dLockedA.body.demo.menu_nama, 'Mee Goreng Mamak A', 'Demo harus pakai menu kedai A');
    assert.ok(!JSON.stringify(dLockedA.body).includes('Roti Canai Rahasia B'), 'Demo A tidak boleh bocor menu kedai B');
    assert.strictEqual(dLockedA.body.demo.pilihan.opsi.length, 2);
    assert.ok(dLockedA.body.demo.hasil_map.naik_harga && dLockedA.body.demo.hasil_map.kurangi_porsi);
    assert.ok(/bukan janji hasil/i.test(dLockedA.body.demo.disclaimer));

    // 6b. Demo dari mode awal (kedai terbuka Pro)
    const dOpenPro = await callWorker(worker, env, '/api/grow/demo', 'POST', { kode_warung: K_PRO, bahasa: 'ms' }, { 'X-Shop-Token': tokProBos });
    assert.strictEqual(dOpenPro.status, 200);
    assert.strictEqual(dOpenPro.body.demo.terkunci, false);
    assert.ok(['Nasi Kerabu Pro', 'Teh Tarik Pro'].includes(dOpenPro.body.demo.menu_nama));
    assert.ok(/bukan janji hasil/i.test(dOpenPro.body.demo.disclaimer));

    // 6c. Demo untuk kedai tanpa menu -> pakai contoh Malaysia
    const dEmpty = await callWorker(worker, env, '/api/grow/demo', 'POST', { kode_warung: K_EMPTY, bahasa: 'id' }, { 'X-Shop-Token': tokEmptyBos });
    assert.strictEqual(dEmpty.status, 200);
    assert.strictEqual(dEmpty.body.demo.pakai_menu_asli, false);
    assert.strictEqual(dEmpty.body.demo.menu_nama, 'Nasi Lemak Ayam Goreng');

    // 6d. Catat event demo (buka, selesai, beli) -> masuk ke logs
    for (const ev of ['buka', 'selesai', 'beli']) {
      const rEv = await callWorker(worker, env, '/api/grow/demo/event', 'POST', { kode_warung: K_START, event: ev, target: ev === 'beli' ? 'addon' : '' }, { 'X-Shop-Token': tokStartBos });
      assert.strictEqual(rEv.status, 200);
      assert.strictEqual(rEv.body.event, ev);
    }
    const rEvBad = await callWorker(worker, env, '/api/grow/demo/event', 'POST', { kode_warung: K_START, event: 'hapus_semua' }, { 'X-Shop-Token': tokStartBos });
    assert.strictEqual(rEvBad.status, 400);

    const demoLogs = (env.DB._tables.logs || []).filter((l) => l.kedai === K_START && String(l.aksi || '').startsWith('GROW_DEMO_'));
    assert.deepStrictEqual(demoLogs.map((l) => l.aksi).sort(), ['GROW_DEMO_BELI', 'GROW_DEMO_BUKA', 'GROW_DEMO_SELESAI']);

    // Pagar 1: data kedai, laporan, ingatan keputusan, sesi SELECT, dan usage AI tidak berubah sama sekali
    for (const t of watchedTables) {
      assert.deepStrictEqual(env.DB._tables[t] || [], snapBefore[t], `Tabel ${t} tidak boleh berubah selama demo`);
    }

    // Pagar 2: nol panggilan AI selama demo (terkunci & terbuka)
    assert.strictEqual(aiFetchCount, 0, 'Demo tidak boleh memanggil AI sama sekali');

    // Pagar 3: isolasi dua kedai — login A memaksa baca kedai B via field apa pun -> 403
    for (const field of ['kode_warung', 'kode', 'kedai', 'menu_kedai', 'target_kedai', 'kedai_lain']) {
      const rCross = await callWorker(worker, env, '/api/grow/demo', 'POST', { [field]: K_BIZ }, { 'X-Shop-Token': tokStartBos });
      assert.strictEqual(rCross.status, 403, `Bypass field ${field} ke kedai B harus ditolak 403`);
    }
    const rKasDemo = await callWorker(worker, env, '/api/grow/demo', 'POST', { kode_warung: K_START }, { 'X-Shop-Token': tokStartKas });
    assert.strictEqual(rKasDemo.status, 403);
    const rNoDemo = await callWorker(worker, env, '/api/grow/demo', 'POST', { kode_warung: K_START });
    assert.strictEqual(rNoDemo.status, 401);
    const rKasEv = await callWorker(worker, env, '/api/grow/demo/event', 'POST', { kode_warung: K_START, event: 'buka' }, { 'X-Shop-Token': tokStartKas });
    assert.strictEqual(rKasEv.status, 403);
    const rNoEv = await callWorker(worker, env, '/api/grow/demo/event', 'POST', { kode_warung: K_START, event: 'buka' });
    assert.strictEqual(rNoEv.status, 401);
  } finally {
    globalThis.fetch = origGlobalFetch;
  }

  // 7. Cek statis UI & terjemahan ms/id/en
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  for (const id of ['growLockedBox', 'growOnboardingBox', 'growDemoBox', 'growActiveContent']) {
    assert.ok(bosHtml.includes(`id="${id}"`), `bos.html harus memuat #${id}`);
  }
  const bosGrow = fs.readFileSync(path.join(ROOT, 'bos-grow.js'), 'utf8');
  assert.ok(bosGrow.includes('e.data.locked === true') && bosGrow.includes('bukaDemoGrow') && bosGrow.includes('tutupDemoGrow'), 'bos-grow.js menangani layar terkunci dan demo');
  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  assert.ok(tambahanHtml.includes('id="btnAddonGrow"') && tambahanHtml.includes("data-rm=\"15\""), 'tambahan.html memuat tombol add-on Grow RM 15');
  const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
  assert.ok(adminHtml.includes('value="grow"'), 'admin_perpanjang.html memuat opsi add-on grow');

  const bosWrap = setupApiCtx({ tablesData: {} });
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  const kamus = bosWrap.ctx.window.KAMUS_KASIRMUDAH;
  const gateKeys = [
    'grow_lock_badge', 'grow_lock_judul', 'grow_lock_desc', 'grow_lock_addon_lbl', 'grow_lock_paket_lbl',
    'grow_lock_per_bln', 'grow_lock_beli_addon', 'grow_lock_naik_paket', 'grow_lock_lihat_contoh',
    'grow_onboard_badge', 'grow_onboard_judul', 'grow_onboard_desc',
    'grow_onboard_s1_judul', 'grow_onboard_s1_desc', 'grow_onboard_s1_btn',
    'grow_onboard_s2_judul', 'grow_onboard_s2_desc', 'grow_onboard_s2_btn',
    'grow_onboard_s3_judul', 'grow_onboard_s3_desc', 'grow_onboard_hari',
    'grow_demo_tutup', 'grow_demo_lanjut', 'grow_demo_kembali',
    'grow_demo_langkah_1', 'grow_demo_langkah_2', 'grow_demo_langkah_3',
    'grow_demo_menu_asli', 'grow_demo_menu_umum', 'grow_demo_tambahan_bln', 'grow_demo_kembali_awal',
  ];
  for (const lang of ['ms', 'id', 'en']) {
    for (const k of gateKeys) {
      assert.ok(typeof kamus[lang][k] === 'string' && kamus[lang][k].trim().length > 0, `Missing ${lang}.${k}`);
    }
  }
}

async function testPaket1PerbaikanListC() {
  const {
    default: worker,
    hashPin,
    GROW_NIGHTLY_CRON,
    ORDER_TOTAL_TOLERANCE,
    hitungPajakDanServiceServer,
    computeServerOrderPricing,
  } = await getWorkerMod();

  assert.strictEqual(ORDER_TOTAL_TOLERANCE, 0.01, 'Toleransi pembulatan harus 0.01 (1 sen)');
  assert.strictEqual(GROW_NIGHTLY_CRON, '0 18 * * *', 'GROW_NIGHTLY_CRON harus 0 18 * * *');

  const KODE = 'KM-P1-TEST';
  const nowIso = new Date().toISOString();
  const mockR2 = makeMockR2Bucket();

  const env = makeMockWorkerEnv({
    BACKUP_BUCKET: mockR2,
    tables: {
      licenses: [
        {
          id: 'ls_p1',
          kode_warung: KODE,
          nama_warung: 'Warung Paket 1',
          email_pembeli: 'p1@test.com',
          aktif: 1,
          sampai_tanggal: '2099-01-01',
          tier: 'RM 99',
          pin_bos: await hashPin('1234'),
          katalog: 1,
        },
      ],
      stafs: [
        { id: 'st_p1_kas', kedai: KODE, nama: 'Kasir P1', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
      ],
      menus: [
        { id: 'mn_p1_plain', kedai: KODE, nama: 'Nasi Goreng', harga: 12, diskon: 0, stok: 100, kat: 'Makan', aktif: 1 },
        { id: 'mn_p1_disc', kedai: KODE, nama: 'Ayam Penyet', harga: 15, diskon: 20, stok: 100, kat: 'Makan', aktif: 1 },
      ],
      settings: [
        { id: 'set_p1_tz', key: 'tz_' + KODE, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), created_at: nowIso, updated_at: nowIso },
        {
          id: 'set_p1_tax',
          key: 'pajak_' + KODE,
          value: JSON.stringify({ mode: 'ms', pajakPersen: 6, servicePersen: 10, termasukPajak: false, serviceHanyaDineIn: true }),
          created_at: nowIso,
          updated_at: nowIso,
        },
        {
          id: 'set_p1_opsi',
          key: 'menu_opsi_' + KODE,
          value: JSON.stringify({ mn_p1_disc: [{ id: 'v_jumbo', nama: 'Jumbo', tambah: 3 }, { id: 'v_biasa', nama: 'Biasa', tambah: 0 }] }),
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
    },
  });

  const loginKas = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '2222', peran: 'kasir' });
  assert.strictEqual(loginKas.status, 200);
  const tokKas = loginKas.body.token;
  assert.ok(tokKas);

  // 1. Total dikecilkan (klien kirim 5 untuk 2x RM 12 = RM 24) -> diterima pakai total server + dicatat SELISIH_TOTAL_ORDER
  const rTamper = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-P1-TAMPER-01',
    data: { meja: 'Meja 1', menu: 'Nasi Goreng', menu_id: 'mn_p1_plain', qty: 2, status: 'baru', harga: '2.5', total: '5', kasir: 'Kasir P1' },
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rTamper.status, 200);
  assert.strictEqual(rTamper.body.serverRecalculated, true);
  assert.strictEqual(rTamper.body.priceAdjusted, true);
  assert.strictEqual(rTamper.body.selisihTotal, 19);
  assert.strictEqual(Number(rTamper.body.row.total), 24);
  assert.strictEqual(Number(rTamper.body.row.harga), 12);
  assert.ok(/server/i.test(rTamper.body.priceNotice || ''));
  assert.ok((env.DB._tables.logs || []).some((l) => l.kedai === KODE && l.aksi === 'SELISIH_TOTAL_ORDER' && String(l.detail).includes('ORD-P1-TAMPER-01')));

  // 2. Total 0 -> diterima pakai total server + dicatat SELISIH_TOTAL_ORDER
  const rZero = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-P1-ZERO-02',
    data: { meja: 'Meja 2', menu: 'Nasi Goreng', menu_id: 'mn_p1_plain', qty: 2, status: 'baru', harga: '0', total: '0', kasir: 'Kasir P1' },
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rZero.status, 200);
  assert.strictEqual(rZero.body.priceAdjusted, true);
  assert.strictEqual(Number(rZero.body.row.total), 24);
  assert.ok((env.DB._tables.logs || []).some((l) => l.kedai === KODE && l.aksi === 'SELISIH_TOTAL_ORDER' && String(l.detail).includes('ORD-P1-ZERO-02')));

  // 3. Harga berubah saat offline (OFFLINE-*) -> TIDAK ditolak, pakai total server, log SELISIH_HARGA_OFFLINE
  const rOffline = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'OFFLINE-1700000000000-AbCdEf123456',
    data: { meja: 'Meja 3', menu: 'Nasi Goreng', menu_id: 'mn_p1_plain', qty: 1, status: 'baru', harga: '10', total: '10', kasir: 'Kasir P1' },
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rOffline.status, 200);
  assert.strictEqual(rOffline.body.priceAdjusted, true);
  assert.strictEqual(Number(rOffline.body.row.total), 12);
  assert.ok(/offline/i.test(rOffline.body.priceNotice || ''));
  assert.ok((env.DB._tables.logs || []).some((l) => l.kedai === KODE && l.aksi === 'SELISIH_HARGA_OFFLINE' && String(l.detail).includes('OFFLINE-1700000000000-AbCdEf123456')));

  // 4. Toleransi pembulatan 0.01 (selisih <= 0.01 -> priceAdjusted false, tidak masuk log selisih)
  const logsBeforeTol = (env.DB._tables.logs || []).length;
  const rTol = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-P1-TOL-04',
    data: { meja: 'Meja 4', menu: 'Nasi Goreng', menu_id: 'mn_p1_plain', qty: 2, status: 'baru', harga: '12', total: '24.01', kasir: 'Kasir P1' },
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rTol.status, 200);
  assert.strictEqual(rTol.body.priceAdjusted, false);
  assert.strictEqual(Number(rTol.body.row.total), 24);
  assert.strictEqual((env.DB._tables.logs || []).length, logsBeforeTol, 'Selisih 0.01 tidak boleh mencatat log selisih');

  // 5. Diskon % + varian extra + SST + service charge (dine-in: base 15 * 0.8 + 3 = 15, x2 = 30, svc 10% = 3, SST 6% dr 33 = 1.98, akhir = 34.98)
  const rDiscTax = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-P1-DISC-05',
    data: {
      meja: 'Meja 5',
      menu: 'Ayam Penyet',
      menu_id: 'mn_p1_disc',
      qty: 2,
      status: 'baru',
      harga: '15',
      total: '34.98',
      items: JSON.stringify({ v: 'Jumbo', tip: 'dine' }),
      kasir: 'Kasir P1',
    },
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rDiscTax.status, 200);
  assert.strictEqual(rDiscTax.body.priceAdjusted, false, 'Total klien dengan SST+service harus diterima tanpa dianggap curang');
  assert.strictEqual(Number(rDiscTax.body.row.total), 30, 'orders.total disimpan pra-pajak agar checkout tidak dobel pajak');
  assert.strictEqual(Number(rDiscTax.body.row.harga), 15);
  assert.strictEqual(Number(rDiscTax.body.row.diskon), 20);
  assert.strictEqual(rDiscTax.body.pricing.extraHarga, 3);
  assert.strictEqual(rDiscTax.body.pricing.pajakLabel, 'SST');
  assert.strictEqual(rDiscTax.body.pricing.serviceNilai, 3);
  assert.strictEqual(rDiscTax.body.pricing.pajakNilai, 1.98);
  assert.strictEqual(rDiscTax.body.pricing.totalDenganPajak, 34.98);

  // 5b. Takeaway dengan serviceHanyaDineIn=true & mode inklusif
  const taPricing = computeServerOrderPricing({
    menuRow: { id: 'mn_p1_disc', nama: 'Ayam Penyet', harga: 15, diskon: 20 },
    qty: 2,
    itemsStr: JSON.stringify({ v: 'Jumbo', tip: 'takeaway' }),
    meja: 'Take Away',
    pajakCfg: { mode: 'ms', pajakPersen: 6, servicePersen: 10, termasukPajak: false, serviceHanyaDineIn: true },
    menuOpsiMap: { mn_p1_disc: [{ id: 'v_jumbo', nama: 'Jumbo', tambah: 3 }] },
    currency: 'MYR',
  });
  assert.strictEqual(taPricing.serviceNilai, 0);
  assert.strictEqual(taPricing.pajakNilai, 1.8);
  assert.strictEqual(taPricing.totalDenganPajak, 31.8);

  const incTax = hitungPajakDanServiceServer(106, { mode: 'ms', pajakPersen: 6, servicePersen: 0, termasukPajak: true }, 'dine', 'MYR');
  assert.strictEqual(incTax.pajakNilai, 6);
  assert.strictEqual(incTax.totalAkhir, 106);

  // 6. Split bill & checkout (selesai) tetap berjalan normal
  const rSplit = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-P1-DISC-05',
    rowId: 'ORD-P1-SPLIT-05B',
    qtyBayar: 1,
    sisaTotal: '15',
    total: '17.49',
    bayar: 'Tunai',
    kasir: 'Kasir P1',
    items: JSON.stringify({ v: 'Jumbo', tip: 'dine' }),
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rSplit.status, 200);
  const rFinish = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-P1-TAMPER-01',
    data: { status: 'selesai', bayar: 'QR', kasir: 'Kasir P1' },
  }, { 'X-Shop-Token': tokKas });
  assert.strictEqual(rFinish.status, 200);

  // 7. Scheduled cron separation + wrangler.toml + .assetsignore
  const nowMs = Date.now();
  for (const daysAgo of [1, 2, 3]) {
    const ts = new Date(nowMs - daysAgo * 86400 * 1000).toISOString();
    env.DB._tables.orders.push({
      id: `ORD-P1-HIST-${daysAgo}`,
      kedai: KODE,
      meja: 'Meja 1',
      menu: 'Nasi Goreng',
      menu_id: 'mn_p1_plain',
      qty: 2,
      status: 'selesai',
      harga: '12',
      total: '24',
      harga_asli: 12,
      diskon: 0,
      pelayan: '',
      kasir: 'Kasir P1',
      bayar: 'Tunai',
      items: '',
      created_at: ts,
      updated_at: ts,
    });
  }
  const waitPromises = [];
  const mockCtx = { waitUntil(p) { waitPromises.push(p); } };
  await worker.scheduled({ cron: '0 18 * * *', scheduledTime: nowMs }, env, mockCtx);
  await Promise.all(waitPromises.splice(0));
  assert.strictEqual((env.DB._tables.logs || []).filter((l) => String(l.aksi || '').startsWith('BACKUP_')).length, 0, 'Cron Grow 0 18 * * * tidak boleh menjalankan backup');
  assert.ok((env.DB._tables.settings || []).some((s) => s.key === 'grow_nightly_cursor'), 'Cron 0 18 * * * harus menjalankan runGrowNightly');

  await worker.scheduled({ cron: '0 19 * * *', scheduledTime: nowMs }, env, mockCtx);
  await Promise.all(waitPromises.splice(0));
  assert.ok((env.DB._tables.logs || []).some((l) => String(l.aksi || '').startsWith('BACKUP_') && l.oleh === 'cron'), 'Cron backup 0 19 * * * harus menjalankan runBackup');

  const wranglerToml = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  assert.ok(wranglerToml.includes('"0 18 * * *"') && wranglerToml.includes('"0 19 * * *"'), 'wrangler.toml harus mendaftarkan kedua cron 0 18 dan 0 19');
  const assetsIgnore = fs.readFileSync(path.join(ROOT, '.assetsignore'), 'utf8');
  for (const ignored of ['server.js', 'package.json', 'bun.lock']) {
    assert.ok(assetsIgnore.includes(ignored), `.assetsignore harus mengabaikan ${ignored}`);
  }

  // 8. scripts/restore.mjs & RESTORE.md
  const restoreMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'restore.mjs')).href);
  const cmpOk = restoreMod.compareCounts({ licenses: 1, orders: 2, bahan: 3 }, { licenses: 1, orders: 2, bahan: 3 });
  assert.strictEqual(cmpOk.matched, true);
  const cmpFail = restoreMod.compareCounts({ licenses: 1, orders: 2, bahan: 3 }, { licenses: 1, orders: 2, bahan: 1 });
  assert.strictEqual(cmpFail.matched, false);
  await assert.rejects(
    () => restoreMod.runRestoreHelper({ dummyDb: 'WARUNG-1', date: '2026-12-01' }),
    /warung-1/i,
    'restore.mjs harus menolak WARUNG-1 (case-insensitive) tanpa allowProduction'
  );
  await assert.rejects(
    () => restoreMod.runRestoreHelper({ dummyDb: 'warung-1-restore-test', date: '2026-12-01', r2Key: '../secret.sql.gz' }),
    /tidak valid/i,
    'restore.mjs harus menolak path traversal r2Key'
  );

  const restoreMd = fs.readFileSync(path.join(ROOT, 'RESTORE.md'), 'utf8');
  for (const must of ['.sql.gz', 'SHA-256', 'scripts/restore.mjs', 'warung-1-restore-test', '--allow-production']) {
    assert.ok(restoreMd.includes(must), `RESTORE.md harus memuat ${must}`);
  }
  assert.ok(!/12 koleksi JSON/i.test(restoreMd), 'RESTORE.md tidak boleh lagi mengarahkan format lama JSON 12 koleksi');
}

async function testPromptA3RedaksiSecret() {
  const workerMod = await getWorkerMod();
  const worker = workerMod.default;
  const runBackup = workerMod.runBackup;

  // Nilai palsu sengaja tidak mengikuti pola regex (tanpa re_/sk_/bot/key=) untuk membuktikan redaksi dari daftar env terpusat
  const mockSecrets = {
    ADMIN_PASSWORD: 'mock_adm_pw_value_9911',
    CF_API_TOKEN: 'mock_cf_tok_value_9922',
    CF_ACCOUNT_ID: 'mock_cf_acc_value_9933',
    RESEND_API_KEY: 'mock_res_key_value_9944',
    TELEGRAM_BOT_TOKEN: 'mock_tg_bot_value_9955',
    TELEGRAM_CHAT_ID: 'mock_tg_chat_value_9966',
    PAYMENT_WEBHOOK_SECRET: 'mock_pay_wh_value_9977',
  };
  const secretEntries = Object.entries(mockSecrets);
  const assertNoSecrets = (text, label) => {
    const s = String(text || '');
    for (const [k, v] of secretEntries) {
      assert.ok(!s.includes(v), `${label} tidak boleh membocorkan ${k}`);
    }
  };
  const leakedErrorMsg = 'Boom detail ' + secretEntries.map(([k, v]) => `${k}_val=${v}`).join(' | ');

  // 1. Jalur HTTP 500 unhandled error -> response, log D1, email Resend, Telegram
  const origFetch = global.fetch;
  try {
    const sentEmails = [];
    const sentTelegrams = [];
    global.fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('api.resend.com/emails')) {
        sentEmails.push(JSON.parse(String((init && init.body) || '{}')));
        return new Response(JSON.stringify({ id: 'em_a3_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.includes('api.telegram.org/bot')) {
        sentTelegrams.push(JSON.parse(String((init && init.body) || '{}')));
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 404 });
    };

    const baseDb = makeMockD1({ licenses: [], logs: [] });
    const throwingDb = {
      _tables: baseDb._tables,
      prepare(sql) {
        const s = String(sql || '');
        if (/SELECT \* FROM licenses/i.test(s) || /FROM licenses WHERE/i.test(s)) {
          return {
            bind() { return this; },
            async first() { throw new Error(leakedErrorMsg); },
            async all() { throw new Error(leakedErrorMsg); },
            async run() { throw new Error(leakedErrorMsg); },
          };
        }
        return baseDb.prepare(sql);
      },
      batch: (stmts) => baseDb.batch(stmts),
    };
    const envHttp = {
      ...makeMockWorkerEnv({
        ...mockSecrets,
        BACKUP_ALERT_EMAIL: 'alert-test@example.invalid',
        DB: throwingDb,
        ADMIN_KV: makeMockKv(),
        BACKUP_BUCKET: makeMockR2Bucket(),
      }),
      TELEGRAM_BOT_TOKEN: mockSecrets.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: mockSecrets.TELEGRAM_CHAT_ID,
      OTP_FROM_EMAIL: 'otp-test@example.invalid',
    };

    const pendingWait = [];
    const httpRes = await worker.fetch(
      new Request('https://kasirmudah.app/api/license/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kode_warung: 'KM-A3-TEST' }),
      }),
      envHttp,
      { waitUntil(p) { pendingWait.push(Promise.resolve(p)); } }
    );
    await Promise.all(pendingWait);
    assert.strictEqual(httpRes.status, 500, 'HTTP handler harus mengembalikan 500 saat DB melempar error');
    const httpRaw = await httpRes.text();
    assertNoSecrets(httpRaw, 'HTTP 500 response');
    assert.ok(httpRaw.includes('[SECRET_REDACTED]'), 'HTTP 500 response harus memuat penanda [SECRET_REDACTED]');

    assert.ok(envHttp.DB._tables.logs.length >= 1, 'SERVER_ERROR harus tercatat di tabel logs');
    const errLogStr = JSON.stringify(envHttp.DB._tables.logs[envHttp.DB._tables.logs.length - 1]);
    assertNoSecrets(errLogStr, 'DB log SERVER_ERROR');
    assert.ok(errLogStr.includes('[SECRET_REDACTED]'), 'DB log SERVER_ERROR harus memuat [SECRET_REDACTED]');

    assert.strictEqual(sentEmails.length, 1, 'Alert email SERVER_ERROR harus terkirim sekali');
    assertNoSecrets(JSON.stringify(sentEmails[0]), 'Email alert SERVER_ERROR');
    assert.ok(String(sentEmails[0].text || '').includes('[SECRET_REDACTED]'), 'Email text SERVER_ERROR harus memuat [SECRET_REDACTED]');

    assert.strictEqual(sentTelegrams.length, 1, 'Alert Telegram SERVER_ERROR harus terkirim sekali');
    assertNoSecrets(String(sentTelegrams[0].text || ''), 'Telegram alert SERVER_ERROR text');
    assert.ok(String(sentTelegrams[0].text || '').includes('[SECRET_REDACTED]'), 'Telegram text SERVER_ERROR harus memuat [SECRET_REDACTED]');

    // 2. Jalur backup gagal -> return object, log BACKUP_FAIL, email Resend, Telegram
    sentEmails.length = 0;
    sentTelegrams.length = 0;
    const backupDb = makeMockD1({ licenses: [], logs: [] });
    const failingBucket = {
      async head() { return null; },
      async list() { throw new Error(leakedErrorMsg); },
      async get() { return null; },
      async put() {},
      async delete() {},
    };
    const envBackup = {
      ...makeMockWorkerEnv({
        ...mockSecrets,
        BACKUP_ALERT_EMAIL: 'alert-test@example.invalid',
        DB: backupDb,
        ADMIN_KV: makeMockKv(),
        BACKUP_BUCKET: failingBucket,
      }),
      TELEGRAM_BOT_TOKEN: mockSecrets.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: mockSecrets.TELEGRAM_CHAT_ID,
      OTP_FROM_EMAIL: 'otp-test@example.invalid',
    };
    const bkRes = await runBackup(envBackup, { source: 'admin', now: new Date('2026-12-19T03:00:00Z') });
    assert.strictEqual(bkRes.ok, false);
    assert.strictEqual(bkRes.status, 'BACKUP_FAIL');
    assertNoSecrets(JSON.stringify(bkRes), 'runBackup result error');
    assert.ok(String(bkRes.error || '').includes('[SECRET_REDACTED]'), 'runBackup error harus memuat [SECRET_REDACTED]');

    assert.ok(backupDb._tables.logs.length >= 1, 'BACKUP_FAIL harus tercatat di tabel logs');
    const bkLogStr = JSON.stringify(backupDb._tables.logs[backupDb._tables.logs.length - 1]);
    assertNoSecrets(bkLogStr, 'DB log BACKUP_FAIL');

    assert.strictEqual(sentEmails.length, 1, 'Alert email BACKUP_FAIL harus terkirim sekali');
    assertNoSecrets(JSON.stringify(sentEmails[0]), 'Email alert BACKUP_FAIL');
    assert.strictEqual(sentTelegrams.length, 1, 'Alert Telegram BACKUP_FAIL harus terkirim sekali');
    assertNoSecrets(String(sentTelegrams[0].text || ''), 'Telegram alert BACKUP_FAIL text');
    assert.ok(String(sentTelegrams[0].text || '').includes('[SECRET_REDACTED]'), 'Telegram text BACKUP_FAIL harus memuat [SECRET_REDACTED]');

    // 3. Jalur pembacaan status backup (log lama yang masih berisi teks mentah) harus ikut ter-redaksi di response API
    const envStatus = {
      ...makeMockWorkerEnv({
        ...mockSecrets,
        BACKUP_ALERT_EMAIL: 'alert-test@example.invalid',
        DB: makeMockD1({
          logs: [{
            id: 'log_raw_a3',
            kedai: 'SYSTEM',
            aksi: 'BACKUP_FAIL',
            detail: JSON.stringify({ error: leakedErrorMsg, dailyKey: 'daily/2026-12-19.sql.gz' }),
            oleh: 'cron',
            created_at: '2026-12-19T03:05:00.000Z',
            updated_at: '2026-12-19T03:05:00.000Z',
          }],
        }),
        ADMIN_KV: makeMockKv(),
        BACKUP_BUCKET: makeMockR2Bucket(),
      }),
      TELEGRAM_BOT_TOKEN: mockSecrets.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: mockSecrets.TELEGRAM_CHAT_ID,
      OTP_FROM_EMAIL: 'otp-test@example.invalid',
    };
    const loginAdmin = await callWorker(worker, envStatus, '/api/admin/login', 'POST', { password: mockSecrets.ADMIN_PASSWORD });
    assert.strictEqual(loginAdmin.status, 200);
    const statusRes = await callWorker(worker, envStatus, '/api/admin/backup/status', 'GET', null, {
      Authorization: 'Bearer ' + loginAdmin.body.token,
    });
    assert.strictEqual(statusRes.status, 200);
    assertNoSecrets(statusRes.body.lastBackup && statusRes.body.lastBackup.error, '/api/admin/backup/status lastBackup.error');
    assert.ok(String(statusRes.body.lastBackup.error || '').includes('[SECRET_REDACTED]'), 'lastBackup.error harus memuat [SECRET_REDACTED]');
  } finally {
    global.fetch = origFetch;
  }
}

async function testPromptCLaporanGabunganBos() {
  const workerMod = await getWorkerMod();
  const worker = workerMod.default;
  const hashPin = workerMod.hashPin;
  const pinHash = await hashPin('1234');

  // 2026-12-31T16:30:00Z -> Johor (UTC+8) = 2027-01-01 00:30, Jakarta (UTC+7) = 2026-12-31 23:30
  const fixedNowMs = Date.parse('2026-12-31T16:30:00.000Z');
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixedNowMs);
      else super(...args);
    }
    static now() { return fixedNowMs; }
  }

  const licenses = [
    { id: 'lic_c_jhr', kode_warung: 'KM-JHR-A', nama_warung: 'Kedai Johor <script>x</script>', email_pembeli: 'bosa@test.invalid', pin_bos: pinHash, aktif: 1, sampai_tanggal: '2027-12-31', tier: 'PRO', induk_kode: '' },
    { id: 'lic_c_jkt', kode_warung: 'KM-JKT-A', nama_warung: 'Warung Jakarta', email_pembeli: 'bosa@test.invalid', pin_bos: pinHash, aktif: 1, sampai_tanggal: '2027-12-31', tier: 'PRO', induk_kode: 'KM-JHR-A' },
    { id: 'lic_c_notz', kode_warung: 'KM-NOTZ-A', nama_warung: 'Cabang Tanpa TZ', email_pembeli: 'bosa@test.invalid', pin_bos: pinHash, aktif: 1, sampai_tanggal: '2027-12-31', tier: 'PRO', induk_kode: 'KM-JHR-A' },
    { id: 'lic_c_b', kode_warung: 'KM-SOLO-B', nama_warung: 'Toko Bos B', email_pembeli: 'bosb@test.invalid', pin_bos: pinHash, aktif: 1, sampai_tanggal: '2027-12-31', tier: 'PRO', induk_kode: '' },
  ];
  const stafs = [
    { id: 'st_c_kas', kedai: 'KM-JHR-A', nama: 'Kasir A', peran: 'Kasir', pin: pinHash, dapur: '' },
  ];
  const menus = [
    { id: 'm_jhr_1', kedai: 'KM-JHR-A', nama: 'Laksa Johor', harga: 15, modal: 6, dapur: 'Utama', kategori: 'Makanan' },
  ];
  const settings = [
    { id: 's_tz_jhr', key: 'tz_KM-JHR-A', value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
    { id: 's_mu_jhr', key: 'mata_uang_KM-JHR-A', value: JSON.stringify({ simbol: 'RM', sen: '2' }) },
    { id: 's_rek_jhr', key: 'rekap_bulanan_KM-JHR-A', value: JSON.stringify({ '2027-01': { omset: 50, order: 2 }, '2026-12': { omset: 999, order: 10 } }) },
    { id: 's_tz_jkt', key: 'tz_KM-JKT-A', value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
    { id: 's_mu_jkt', key: 'mata_uang_KM-JKT-A', value: JSON.stringify({ simbol: 'Rp', sen: '0' }) },
    { id: 's_rek_jkt', key: 'rekap_bulanan_KM-JKT-A', value: JSON.stringify({ '2026-12': { omset: 100000, order: 5 } }) },
    // KM-NOTZ-A sengaja tidak punya tz_ maupun mata_uang_ untuk uji fallback eksplisit
    { id: 's_tz_b', key: 'tz_KM-SOLO-B', value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
  ];
  const orders = [
    // Johor (2027-01-01 00:30 MYT)
    { id: 'o_jhr_1', kedai: 'KM-JHR-A', menu_id: 'm_jhr_1', menu: 'Laksa Johor', qty: 1, total: 120.5, status: 'selesai', created_at: '2026-12-31T16:10:00.000Z' },
    { id: 'o_jhr_2', kedai: 'KM-JHR-A', menu_id: 'm_jhr_1', menu: 'Laksa Johor', qty: 2, total: 0, status: 'selesai', created_at: '2026-12-31T16:20:00.000Z' }, // fallback harga menu 15*2=30
    { id: 'o_jhr_prev', kedai: 'KM-JHR-A', menu_id: 'm_jhr_1', menu: 'Laksa Johor', qty: 1, total: 99, status: 'selesai', created_at: '2026-12-31T15:50:00.000Z' }, // 2026-12-31 23:50 MYT (bulan lalu)
    { id: 'o_jhr_batal', kedai: 'KM-JHR-A', menu_id: 'm_jhr_1', menu: 'Laksa Johor', qty: 1, total: 500, status: 'batal', created_at: '2026-12-31T16:25:00.000Z' },
    { id: 'o_jhr_baru', kedai: 'KM-JHR-A', menu_id: 'm_jhr_1', menu: 'Laksa Johor', qty: 1, total: 500, status: 'baru', created_at: '2026-12-31T16:26:00.000Z' },
    // Jakarta (2026-12-31 23:30 WIB)
    { id: 'o_jkt_1', kedai: 'KM-JKT-A', menu_id: '', menu: 'Bakso', qty: 1, total: 45000, status: 'selesai', created_at: '2026-12-31T16:10:00.000Z' }, // 2026-12-31 23:10 WIB
    { id: 'o_jkt_2', kedai: 'KM-JKT-A', menu_id: '', menu: 'Soto', qty: 1, total: 30000, status: 'selesai', created_at: '2026-12-30T17:10:00.000Z' }, // 2026-12-31 00:10 WIB
    { id: 'o_jkt_yd', kedai: 'KM-JKT-A', menu_id: '', menu: 'Mie', qty: 1, total: 25000, status: 'selesai', created_at: '2026-12-30T16:50:00.000Z' }, // 2026-12-30 23:50 WIB (bulan ini, kemarin)
    { id: 'o_jkt_prev', kedai: 'KM-JKT-A', menu_id: '', menu: 'Es', qty: 1, total: 100000, status: 'selesai', created_at: '2026-11-30T16:50:00.000Z' }, // 2026-11-30 23:50 WIB (bulan lalu)
    // KM-NOTZ-A (fallback Asia/Kuala_Lumpur = 2027-01-01, fallback currency MYR)
    { id: 'o_notz_1', kedai: 'KM-NOTZ-A', menu_id: '', menu: 'Teh', qty: 1, total: 19.5, status: 'selesai', created_at: '2026-12-31T16:05:00.000Z' },
    // Bos B (tidak boleh pernah muncul ke Bos A)
    { id: 'o_b_1', kedai: 'KM-SOLO-B', menu_id: '', menu: 'Rahasia B', qty: 1, total: 777777, status: 'selesai', created_at: '2026-12-31T16:15:00.000Z' },
  ];

  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const nowIsoSeed = new Date(fixedNowMs).toISOString();
  for (const l of licenses) {
    sqlite.prepare('INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, induk_kode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(l.id, l.kode_warung, l.nama_warung, l.email_pembeli, l.pin_bos, l.aktif, l.sampai_tanggal, l.tier, l.induk_kode, nowIsoSeed, nowIsoSeed);
  }
  for (const st of stafs) {
    sqlite.prepare('INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(st.id, st.kedai, st.nama, st.peran, st.pin, st.dapur, nowIsoSeed, nowIsoSeed);
  }
  for (const mn of menus) {
    sqlite.prepare('INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(mn.id, mn.kedai, mn.nama, mn.harga, mn.modal, mn.dapur, mn.kategori, nowIsoSeed, nowIsoSeed);
  }
  for (const s of settings) {
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(s.id, s.key, s.value, nowIsoSeed, nowIsoSeed);
  }
  for (const o of orders) {
    sqlite.prepare('INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(o.id, o.kedai, 'Meja 1', o.menu, o.menu_id || '', o.qty, o.status, String(o.total), o.created_at, o.created_at);
  }
  const d1Db = {
    prepare(sql) {
      const makeBound = (args) => {
        const params = args.map((v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v)));
        return {
          async all() {
            const rows = sqlite.prepare(sql).all(...params).map((r) => ({ ...r }));
            return { results: rows, success: true, meta: { changes: 0 } };
          },
          async first() {
            const row = sqlite.prepare(sql).get(...params);
            return row ? { ...row } : null;
          },
          async run() {
            const info = sqlite.prepare(sql).run(...params);
            return { success: true, meta: { changes: Number(info && info.changes) || 0 } };
          },
        };
      };
      return {
        bind(...args) { return makeBound(args); },
        all() { return makeBound([]).all(); },
        first() { return makeBound([]).first(); },
        run() { return makeBound([]).run(); },
      };
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };

  const env = makeMockWorkerEnv({
    DB: d1Db,
    ADMIN_KV: makeMockKv(),
  });

  global.Date = FixedDate;
  try {
    const loginBosA = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-JHR-A', peran: 'bos', pin: '1234' });
    assert.strictEqual(loginBosA.status, 200);
    const hBosA = { Authorization: 'Bearer ' + loginBosA.body.token };

    const loginBosB = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-SOLO-B', peran: 'bos', pin: '1234' });
    assert.strictEqual(loginBosB.status, 200);
    const hBosB = { Authorization: 'Bearer ' + loginBosB.body.token };

    const loginKasA = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-JHR-A', peran: 'kasir', nama: 'Kasir A', pin: '1234' });
    assert.strictEqual(loginKasA.status, 200);
    const hKasA = { Authorization: 'Bearer ' + loginKasA.body.token };

    // 1. Multi-toko Bos A: zona waktu per toko + mata uang terpisah + fallback eksplisit
    const ringA = await callWorker(worker, env, '/api/cabang/ringkasan', 'POST', {
      kode_warung: 'KM-JHR-A',
      // Percobaan manipulasi parameter client: harus diabaikan sepenuhnya
      email_bos: 'bosb@test.invalid',
      kodes: ['KM-SOLO-B'],
    }, hBosA);
    assert.strictEqual(ringA.status, 200);
    assert.strictEqual(ringA.body.multi_toko, true);
    assert.strictEqual(ringA.body.jumlah_toko, 3);
    assert.strictEqual(ringA.body.tz_fallback_default, 'UTC');
    assert.strictEqual(ringA.body.ada_tz_fallback, true);
    assert.strictEqual(ringA.body.ada_currency_fallback, true);
    assert.ok(!ringA.body.toko.some((t) => t.kode_warung === 'KM-SOLO-B'), 'Toko Bos B tidak boleh pernah muncul pada hasil Bos A');

    const jhr = ringA.body.toko.find((t) => t.kode_warung === 'KM-JHR-A');
    const jkt = ringA.body.toko.find((t) => t.kode_warung === 'KM-JKT-A');
    const notz = ringA.body.toko.find((t) => t.kode_warung === 'KM-NOTZ-A');
    assert.ok(jhr && jkt && notz);

    assert.strictEqual(jhr.zona_waktu, 'Asia/Kuala_Lumpur');
    assert.strictEqual(jhr.tz_fallback, false);
    assert.strictEqual(jhr.tanggal_lokal, '2027-01-01');
    assert.strictEqual(jhr.bulan_lokal, '2027-01');
    assert.strictEqual(jhr.omzet_hari_ini, 150.5);
    assert.strictEqual(jhr.order_hari_ini, 2);
    assert.strictEqual(jhr.omzet_bulan_ini, 200.5);
    assert.strictEqual(jhr.order_bulan_ini, 4);

    assert.strictEqual(jkt.zona_waktu, 'Asia/Jakarta');
    assert.strictEqual(jkt.tz_fallback, false);
    assert.strictEqual(jkt.tanggal_lokal, '2026-12-31');
    assert.strictEqual(jkt.bulan_lokal, '2026-12');
    assert.strictEqual(jkt.omzet_hari_ini, 75000);
    assert.strictEqual(jkt.order_hari_ini, 2);
    assert.strictEqual(jkt.omzet_bulan_ini, 200000);
    assert.strictEqual(jkt.order_bulan_ini, 8);

    assert.strictEqual(notz.zona_waktu, 'UTC');
    assert.strictEqual(notz.tz_fallback, true);
    assert.strictEqual(notz.currency_fallback, true);
    assert.strictEqual(notz.omzet_hari_ini, 19.5);
    assert.strictEqual(notz.omzet_bulan_ini, 19.5);

    // Total dipisahkan per mata uang (IDR, MYR, dan tanpa mata uang tidak dicampur)
    assert.strictEqual(ringA.body.total_per_mata_uang.length, 3);
    const totIdr = ringA.body.total_per_mata_uang.find((g) => g.mata_uang === 'IDR');
    const totMyr = ringA.body.total_per_mata_uang.find((g) => g.mata_uang === 'MYR');
    const totUnk = ringA.body.total_per_mata_uang.find((g) => g.mata_uang === 'UNKNOWN');
    assert.deepStrictEqual(
      { jumlah: totIdr.jumlah_toko, hari: totIdr.omzet_hari_ini, bulan: totIdr.omzet_bulan_ini },
      { jumlah: 1, hari: 75000, bulan: 200000 }
    );
    assert.deepStrictEqual(
      { jumlah: totMyr.jumlah_toko, hari: totMyr.omzet_hari_ini, bulan: totMyr.omzet_bulan_ini },
      { jumlah: 1, hari: 150.5, bulan: 200.5 }
    );
    assert.deepStrictEqual(
      { jumlah: totUnk.jumlah_toko, hari: totUnk.omzet_hari_ini, bulan: totUnk.omzet_bulan_ini },
      { jumlah: 1, hari: 19.5, bulan: 19.5 }
    );

    // 2. Bos B (1 toko): multi_toko = false, array kosong
    const ringB = await callWorker(worker, env, '/api/cabang/ringkasan', 'POST', { kode_warung: 'KM-SOLO-B' }, hBosB);
    assert.strictEqual(ringB.status, 200);
    assert.strictEqual(ringB.body.multi_toko, false);
    assert.strictEqual(ringB.body.jumlah_toko, 1);
    assert.deepStrictEqual(ringB.body.toko, []);
    assert.deepStrictEqual(ringB.body.total_per_mata_uang, []);

    // 3. Keamanan: Bos A minta kode Bos B -> 403; Bos B minta kode Bos A -> 403; kasir -> 403; tanpa token -> 401
    assert.strictEqual((await callWorker(worker, env, '/api/cabang/ringkasan', 'POST', { kode_warung: 'KM-SOLO-B' }, hBosA)).status, 403);
    assert.strictEqual((await callWorker(worker, env, '/api/cabang/ringkasan', 'POST', { kode_warung: 'KM-JHR-A' }, hBosB)).status, 403);
    assert.strictEqual((await callWorker(worker, env, '/api/cabang/ringkasan', 'POST', { kode_warung: 'KM-JHR-A' }, hKasA)).status, 403);
    assert.strictEqual((await callWorker(worker, env, '/api/cabang/ringkasan', 'POST', { kode_warung: 'KM-JHR-A' }, {})).status, 401);

    // 4. Uji UI bos.js: bos 1 toko tidak menampilkan kotak gabungan & tidak memanggil /api/cabang/ringkasan; bos multi-toko tampil + escape HTML
    const makeEl = (hidden = false) => {
      const classes = new Set(hidden ? ['hidden'] : []);
      return {
        innerHTML: '',
        textContent: '',
        classList: {
          add(c) { classes.add(c); },
          remove(c) { classes.delete(c); },
          contains(c) { return classes.has(c); },
          toggle(c, force) { const on = force !== undefined ? Boolean(force) : !classes.has(c); if (on) classes.add(c); else classes.delete(c); },
        },
      };
    };
    const bosJsSrc = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
    const elList = makeEl(false);
    const elRing = makeEl(true);
    const calledPaths = [];
    const bosCtx = {
      console,
      Date: FixedDate,
      setTimeout,
      clearTimeout,
      localStorage: { getItem: () => '', setItem: () => {}, removeItem: () => {} },
      window: { getKodeWarung: () => 'KM-SOLO-B', kmGetShopToken: () => 'tok' },
      document: {
        getElementById(id) {
          if (id === 'listCabangBos') return elList;
          if (id === 'ringkasanGabunganCabang') return elRing;
          return null;
        },
        body: { appendChild: () => {} },
        createElement: () => makeEl(false),
      },
      fetch: async (p) => {
        calledPaths.push(String(p));
        if (String(p).includes('/api/cabang/list')) {
          return new Response(JSON.stringify({ ok: true, email_bos: 'bosb@test.invalid', rows: [licenses[3]] }), { status: 200 });
        }
        if (String(p).includes('/api/cabang/ringkasan')) {
          return new Response(JSON.stringify(ringA.body), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    };
    bosCtx.window.kmApiPost = async (p) => {
      calledPaths.push(String(p));
      if (p === '/api/cabang/list') return { ok: true, email_bos: 'bosb@test.invalid', rows: [licenses[3]] };
      if (p === '/api/cabang/ringkasan') return ringA.body;
      return { ok: true };
    };
    const startIdx = bosJsSrc.indexOf('let cabangRowsBos = [];');
    const endIdx = bosJsSrc.indexOf('async function bikinCabangBaru');
    assert.ok(startIdx > 0 && endIdx > startIdx, 'Blok fungsi cabang bos.js harus ditemukan');
    const snippet = 'const KODE = "KM-SOLO-B"; const LISENSI = null; const TT = (k, f) => f || k; const esc = (s) => String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); const apiPost = window.kmApiPost;\n' + bosJsSrc.slice(startIdx, endIdx);
    vm.createContext(bosCtx);
    vm.runInContext(snippet, bosCtx);

    await bosCtx.loadCabangBos();
    assert.strictEqual(elRing.classList.contains('hidden'), true, 'Bos 1 toko: #ringkasanGabunganCabang harus tetap hidden');
    assert.strictEqual(elRing.innerHTML, '', 'Bos 1 toko: #ringkasanGabunganCabang harus kosong');
    assert.ok(!calledPaths.includes('/api/cabang/ringkasan'), 'Bos 1 toko tidak boleh memanggil /api/cabang/ringkasan');

    bosCtx.renderRingkasanGabunganCabang(ringA.body);
    assert.strictEqual(elRing.classList.contains('hidden'), false, 'Bos multi-toko: #ringkasanGabunganCabang harus tampil');
    assert.ok(!elRing.innerHTML.includes('<script>'), 'Nama toko wajib di-escape');
    assert.ok(elRing.innerHTML.includes('&lt;script&gt;x&lt;/script&gt;'), 'Nama toko ter-escape harus tampil');
    assert.ok(elRing.innerHTML.includes('Total IDR') && elRing.innerHTML.includes('Total MYR'), 'Total IDR dan MYR harus tampil terpisah');
    assert.ok(elRing.innerHTML.includes('Rp75.000') && elRing.innerHTML.includes('RM 150.50'), 'Format uang IDR & MYR harus benar');
    assert.ok(elRing.innerHTML.includes('fallback UTC'), 'Catatan fallback zona waktu harus tampil');
  } finally {
    global.Date = RealDate;
  }
}

async function testBacaResiDanEndpointTes() {
  const fs = require('fs');
  const { default: workerMod, MODEL_BACA_RESI, bacaResi } = await getWorkerMod();

  // 1. Cek konfigurasi wrangler.toml
  const wranglerTxt = fs.readFileSync('wrangler.toml', 'utf8');
  assert.ok(/\[ai\]\s+binding\s*=\s*"AI"/.test(wranglerTxt), 'wrangler.toml harus memuat [ai] binding = "AI"');
  assert.strictEqual(MODEL_BACA_RESI, '@cf/qwen/qwen3.8-27b', 'MODEL_BACA_RESI harus @cf/qwen/qwen3.8-27b');

  const sampleImg = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg-bytes').toString('base64');

  // 2. env.AI tidak ada -> tidak throw, return { ok: false, alasan }
  const resNoAi = await bacaResi({}, sampleImg);
  assert.strictEqual(resNoAi.ok, false);
  assert.strictEqual(resNoAi.alasan, 'ai_tidak_tersedia');

  // 3. Gambar invalid & kebesaran ditolak tanpa memanggil env.AI
  let calledOnBad = false;
  const mockEnvBad = { AI: { run: async () => { calledOnBad = true; return {}; } } };
  const resBadFmt = await bacaResi(mockEnvBad, 'data:text/plain;base64,abc');
  assert.strictEqual(resBadFmt.ok, false);
  assert.strictEqual(calledOnBad, false);
  const resTooBig = await bacaResi(mockEnvBad, 'data:image/png;base64,' + 'A'.repeat(750010));
  assert.strictEqual(resTooBig.ok, false);
  assert.strictEqual(calledOnBad, false);

  // 4. env.AI.run throw error -> tidak throw, return { ok: false, alasan } ter-redaksi
  const resErr = await bacaResi(
    {
      ADMIN_PASSWORD: 'SUPER_SECRET_ADMIN_PW',
      AI: { run: async () => { throw new Error('boom SUPER_SECRET_ADMIN_PW ' + sampleImg); } },
    },
    sampleImg
  );
  assert.strictEqual(resErr.ok, false);
  assert.ok(!String(resErr.alasan || '').includes('SUPER_SECRET_ADMIN_PW'), 'Secret harus ter-redaksi');
  assert.ok(!String(resErr.alasan || '').includes('fake-jpeg-bytes'), 'Data gambar tidak boleh bocor di alasan error');

  // 5. Jawaban model berupa hasil.response dengan pagar ```json + cek payload & parameter
  let usedModel = '';
  let usedPayload = null;
  const resOk = await bacaResi(
    {
      AI: {
        run: async (model, payload) => {
          usedModel = model;
          usedPayload = payload;
          return {
            response: '```json\n{"nominal": 59, "mata_uang": "RM", "tanggal": "2026-12-19", "penerima": "KASIRMUDAH", "nomor_rujukan": "TNG123456", "pengirim": "ALI", "yakin": true}\n```',
          };
        },
      },
    },
    sampleImg
  );
  assert.strictEqual(usedModel, '@cf/qwen/qwen3.8-27b');
  assert.ok(usedPayload && Array.isArray(usedPayload.messages) && usedPayload.messages.length === 2, 'Payload harus punya 2 messages (system + user)');
  assert.strictEqual(usedPayload.messages[0].role, 'system', 'Message pertama harus role system');
  assert.ok(typeof usedPayload.messages[0].content === 'string' && usedPayload.messages[0].content.includes('JSON'), 'Prompt system harus string JSON');
  assert.strictEqual(usedPayload.messages[1].role, 'user', 'Message kedua harus role user');
  assert.ok(Array.isArray(usedPayload.messages[1].content) && usedPayload.messages[1].content.length === 2, 'User content harus berisi text + image_url');
  assert.strictEqual(usedPayload.messages[1].content[0].type, 'text', 'Item pertama user content harus type text');
  assert.strictEqual(usedPayload.messages[1].content[1].type, 'image_url', 'Item kedua user content harus type image_url');
  assert.strictEqual(usedPayload.messages[1].content[1].image_url.url, sampleImg, 'image_url.url harus sama dengan dataUrlGambar');
  assert.strictEqual(usedPayload.reasoning_effort, 'low', 'reasoning_effort harus low (off tidak didukung skema qwen3.8-27b)');
  assert.strictEqual(usedPayload.temperature, 0, 'temperature harus 0');
  assert.strictEqual(usedPayload.max_tokens, 1000, 'max_tokens harus 1000');
  assert.strictEqual(resOk.ok, true);
  assert.deepStrictEqual(resOk.hasil, {
    nominal: 59,
    mata_uang: 'RM',
    tanggal: '2026-12-19',
    penerima: 'KASIRMUDAH',
    nomor_rujukan: 'TNG123456',
    pengirim: 'ALI',
    status_transaksi: null,
    yakin: true,
  });

  // 5b. Jawaban model berupa choices[0].message.content (OpenAI-style)
  const resChoices = await bacaResi(
    {
      AI: {
        run: async () => ({
          choices: [
            {
              message: {
                content: '{"nominal": 290, "mata_uang": "RM", "tanggal": "2026-12-20", "penerima": "KEDAI", "nomor_rujukan": "REF-CH-1", "pengirim": "SITI", "yakin": true}',
              },
            },
          ],
        }),
      },
    },
    sampleImg
  );
  assert.strictEqual(resChoices.ok, true);
  assert.deepStrictEqual(resChoices.hasil, {
    nominal: 290,
    mata_uang: 'RM',
    tanggal: '2026-12-20',
    penerima: 'KEDAI',
    nomor_rujukan: 'REF-CH-1',
    pengirim: 'SITI',
    status_transaksi: null,
    yakin: true,
  });

  // 5c. Respons kosong (keduanya tidak ada / whitespace) -> { ok: false, alasan: "respons_kosong" } tanpa throw
  const resEmptyObj = await bacaResi({ AI: { run: async () => ({}) } }, sampleImg);
  assert.deepStrictEqual(resEmptyObj, { ok: false, alasan: 'respons_kosong' });
  const resEmptyStr = await bacaResi(
    { AI: { run: async () => ({ response: '   ', choices: [{ message: { content: '' } }] }) } },
    sampleImg
  );
  assert.deepStrictEqual(resEmptyStr, { ok: false, alasan: 'respons_kosong' });
  const resNull = await bacaResi({ AI: { run: async () => null } }, sampleImg);
  assert.deepStrictEqual(resNull, { ok: false, alasan: 'respons_kosong' });

  // 6. Jawaban model gagal parse -> { ok: false, alasan: "parse_gagal", mentah }
  const resParseFail = await bacaResi(
    { AI: { run: async () => ({ response: 'maaf gambar buram tidak bisa dibaca' }) } },
    sampleImg
  );
  assert.strictEqual(resParseFail.ok, false);
  assert.strictEqual(resParseFail.alasan, 'parse_gagal');
  assert.strictEqual(resParseFail.mentah, 'maaf gambar buram tidak bisa dibaca');

  // 7. Endpoint POST /api/admin/resi/tes: auth admin + validasi + read-only + tidak log gambar
  const kvStore = new Map([['sess:tok-admin-resi', { expiresAt: Date.now() + 60000 }]]);
  let dbMutated = false;
  const mockEnv = {
    ADMIN_PASSWORD: 'pw-admin-resi-test',
    ADMIN_KV: {
      get: async (k) => kvStore.get(k) || null,
      delete: async (k) => kvStore.delete(k),
    },
    DB: {
      prepare: () => ({
        bind: () => ({
          run: async () => { dbMutated = true; return { success: true }; },
          first: async () => null,
          all: async () => ({ results: [] }),
        }),
        run: async () => { dbMutated = true; return { success: true }; },
        first: async () => null,
        all: async () => ({ results: [] }),
      }),
    },
    AI: {
      run: async () => ({
        response: '{"nominal": 87000, "mata_uang": "Rp", "tanggal": "2026-12-19", "penerima": null, "nomor_rujukan": "REF99", "pengirim": "BUDI", "yakin": false}',
      }),
    },
  };

  // Tanpa auth -> 401
  const rUnauth = await workerMod.fetch(
    new Request('https://kasirmudah.app/api/admin/resi/tes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gambar: sampleImg }),
    }),
    mockEnv,
    { waitUntil: () => {} }
  );
  assert.strictEqual(rUnauth.status, 401, 'Tanpa sesi admin wajib 401');

  // Dengan auth admin tapi gambar invalid -> 400
  const rBad = await workerMod.fetch(
    new Request('https://kasirmudah.app/api/admin/resi/tes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin-resi' },
      body: JSON.stringify({ gambar: 'bukan-gambar' }),
    }),
    mockEnv,
    { waitUntil: () => {} }
  );
  assert.strictEqual(rBad.status, 400, 'Gambar invalid wajib 400');

  // Dengan auth admin & gambar valid -> 200, tidak ubah DB, tidak log isi resi/gambar
  const origLog = console.log;
  const origErr = console.error;
  const logged = [];
  console.log = (...a) => logged.push(a.join(' '));
  console.error = (...a) => logged.push(a.join(' '));
  try {
    const rOk = await workerMod.fetch(
      new Request('https://kasirmudah.app/api/admin/resi/tes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin-resi' },
        body: JSON.stringify({ gambar: sampleImg }),
      }),
      mockEnv,
      { waitUntil: () => {} }
    );
    assert.strictEqual(rOk.status, 200, 'Dengan sesi admin & gambar valid wajib 200');
    const bodyOk = await rOk.json();
    assert.strictEqual(bodyOk.ok, true);
    assert.strictEqual(bodyOk.hasil.nominal, 87000);
    assert.strictEqual(bodyOk.hasil.mata_uang, 'Rp');
    assert.strictEqual(bodyOk.hasil.penerima, null);
    assert.strictEqual(bodyOk.hasil.yakin, false);
    assert.strictEqual(dbMutated, false, 'Endpoint tes tidak boleh mengubah DB');
    const joinedLogs = logged.join('\n');
    assert.ok(!joinedLogs.includes('fake-jpeg-bytes') && !joinedLogs.includes('REF99'), 'Tidak boleh log gambar atau isi resi');
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

async function testAiResiOtomatisDanTelegramWebhook() {
  const fs = require('fs');
  const path = require('path');
  const workerMod = await getWorkerMod();
  const worker = workerMod.default;
  const sampleProof = 'data:image/jpeg;base64,' + Buffer.from('fake-resi-bytes-secret-check').toString('base64');
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const addDaysStr = (ymd, delta) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + delta));
    return dt.toISOString().slice(0, 10);
  };
  const tgToken = '123456789:AAFAKE_SECRET_TOKEN_1234567890abcdef';
  const tgChatId = '-100999888777';
  const tgWebhookSecret = 'whsec_telegram_test_9876543210';

  const makeTestEnv = ({ aiRunImpl, extraLicenses = [], extraPerp = [], extraAddon = [], extraSettings = [] } = {}) => {
    const env = makeMockWorkerEnv({
      ADMIN_PASSWORD: 'pw-admin-ai-flow',
      tables: {
        licenses: [
          {
            id: 'lic_auto', kode_warung: 'KM-AUTO-1', nama_warung: 'Warung Auto',
            email_pembeli: 'auto@test.com', aktif: 1, sampai_tanggal: '2026-12-31',
            tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1,
            max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0,
          },
          {
            id: 'lic_tg', kode_warung: 'KM-TG-1', nama_warung: 'Warung Telegram',
            email_pembeli: 'tg@test.com', aktif: 1, sampai_tanggal: '2026-12-31',
            tier: 'RM 29', periode: 'bulanan', max_kasir: 1, max_pelayan: 1,
            max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0,
          },
          ...extraLicenses,
        ],
        settings: [
          { id: 'tz_auto', key: 'tz_KM-AUTO-1', value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
          { id: 'tz_tg', key: 'tz_KM-TG-1', value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }) },
          ...extraSettings,
        ],
        perpanjang_requests: [...extraPerp],
        addon_requests: [...extraAddon],
      },
    });
    env.TELEGRAM_BOT_TOKEN = tgToken;
    env.TELEGRAM_CHAT_ID = tgChatId;
    env.TELEGRAM_WEBHOOK_SECRET = tgWebhookSecret;
    env.AI = { run: aiRunImpl };
    return env;
  };

  const origFetch = global.fetch;
  const origLog = console.log;
  const origErr = console.error;
  const tgCalls = [];
  const logs = [];
  global.fetch = async (url, opts) => {
    const u = String(url || '');
    if (u.startsWith('https://api.telegram.org/')) {
      const method = u.split('/').pop();
      let payload = {};
      try { payload = JSON.parse(opts && opts.body ? String(opts.body) : '{}'); } catch (_) {}
      tgCalls.push({ url: u, method, payload });
      return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error('Unexpected fetch URL in test: ' + u);
  };
  console.log = (...a) => logs.push(a.join(' '));
  console.error = (...a) => logs.push(a.join(' '));

  try {
    // 1. Lulus otomatis (semua aturan terpenuhi, penerima HAFIS MUHAMMAD) via submit-proof + ctx.waitUntil
    {
      tgCalls.length = 0;
      const env = makeTestEnv({
        aiRunImpl: async () => ({
          response: JSON.stringify({
            nominal: 29, mata_uang: 'RM', tanggal: today,
            penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-AUTO-001',
            pengirim: 'ALI', status_transaksi: 'berjaya', yakin: true,
          }),
        }),
      });
      const { createShopSession: cssAi } = await getWorkerMod();
      const autoTok = await cssAi(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': autoTok });
      assert.strictEqual(reqOrd.status, 200);
      const reqId = reqOrd.body.row.id;

      const waitPromises = [];
      const submitRes = await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': autoTok },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-AUTO-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      assert.strictEqual(submitRes.status, 200);
      const submitJson = await submitRes.json();
      assert.strictEqual(submitJson.ok, true);
      assert.strictEqual(submitJson.status, 'Menunggu Verifikasi');
      await Promise.all(waitPromises);

      const licAfter = env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-AUTO-1');
      assert.strictEqual(licAfter.sampai_tanggal, addDaysStr('2026-12-31', 30), 'Lisensi harus aktif/bertambah 30 hari');
      const metaRow = env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId);
      const meta = JSON.parse(metaRow.value);
      assert.strictEqual(meta.status, 'Aktif');
      assert.strictEqual(meta.ai_status, 'lulus_otomatis');
      assert.strictEqual(meta.ai_alasan, 'nominal cocok, mata uang cocok, penerima cocok, status berjaya, tanggal segar, AI yakin, rujukan baru');
      assert.strictEqual(meta.nomor_rujukan, 'REFAUTO001');
      assert.strictEqual(meta.ai_resi.status_transaksi, 'berjaya');
      assert.strictEqual(meta.ai_resi.yakin, true);
      assert.ok(meta.ai_resi.waktu_dibaca);
      assert.ok(meta.bukti_bayar, 'Gambar bukti bayar tetap disimpan');

      assert.strictEqual(tgCalls.length, 1);
      assert.strictEqual(tgCalls[0].method, 'sendMessage');
      assert.strictEqual(tgCalls[0].payload.chat_id, tgChatId);
      assert.ok(tgCalls[0].payload.text.includes('BELUM VERIFIKASI AKHIR ADMIN'));
      assert.ok(tgCalls[0].payload.text.includes('REFAUTO001'));
      assert.ok(!tgCalls[0].payload.text.includes('data:image'), 'Tidak boleh kirim gambar ke Telegram');
      assert.ok(tgCalls[0].payload.reply_markup, 'Lulus otomatis wajib punya tombol inline verifikasi akhir / matikan');
      const tgBtnsStr = JSON.stringify(tgCalls[0].payload.reply_markup);
      assert.ok(tgBtnsStr.includes('bayar:verif:') && tgBtnsStr.includes('bayar:balik:'));

      // Verifikasi filter admin requests/list?status=lulus_otomatis
      const login = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'pw-admin-ai-flow' });
      const listAuto = await callWorker(worker, env, '/api/admin/requests/list?type=perpanjang&status=lulus_otomatis', 'GET', null, { Authorization: 'Bearer ' + login.body.token });
      assert.strictEqual(listAuto.status, 200);
      assert.strictEqual(listAuto.body.rows.length, 1);
      assert.strictEqual(listAuto.body.rows[0].ai_status, 'lulus_otomatis');
    }

    // 2. Nominal tidak cocok -> perlu_keputusan_admin + tombol inline Telegram
    {
      tgCalls.length = 0;
      const env = makeTestEnv({
        aiRunImpl: async () => ({
          response: JSON.stringify({
            nominal: 15, mata_uang: 'RM', tanggal: today,
            penerima: 'KEDAI TEST', nomor_rujukan: 'REF-MISMATCH-002',
            pengirim: 'BUDI', yakin: true,
          }),
        }),
      });
      const { createShopSession: cssAi2 } = await getWorkerMod();
      const autoTok2 = await cssAi2(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': autoTok2 });
      const reqId = reqOrd.body.row.id;
      const waitPromises = [];
      await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': autoTok2 },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-AUTO-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      await Promise.all(waitPromises);

      const meta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId).value);
      assert.strictEqual(meta.status, 'Menunggu Verifikasi');
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.ok(meta.ai_alasan.includes('nominal tidak cocok') && meta.ai_alasan.includes('RM15') && meta.ai_alasan.includes('RM29'));
      const licAfter = env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-AUTO-1');
      assert.strictEqual(licAfter.sampai_tanggal, '2026-12-31', 'Lisensi tidak boleh aktif');

      assert.strictEqual(tgCalls.length, 1);
      const btns = tgCalls[0].payload.reply_markup && tgCalls[0].payload.reply_markup.inline_keyboard;
      assert.ok(Array.isArray(btns) && btns[0].length === 2);
      assert.strictEqual(btns[0][0].callback_data, 'bayar:lulus:perpanjang:' + reqId);
      assert.strictEqual(btns[0][1].callback_data, 'bayar:tolak:perpanjang:' + reqId);
    }

    // 3. AI tidak yakin (yakin: false) -> perlu_keputusan_admin
    {
      tgCalls.length = 0;
      const env = makeTestEnv({
        aiRunImpl: async () => ({
          response: JSON.stringify({
            nominal: 29, mata_uang: 'RM', tanggal: today,
            penerima: 'KEDAI TEST', nomor_rujukan: 'REF-UNSURE-003',
            pengirim: 'CITRA', yakin: false,
          }),
        }),
      });
      const { createShopSession: cssAi3 } = await getWorkerMod();
      const autoTok3 = await cssAi3(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': autoTok3 });
      const reqId = reqOrd.body.row.id;
      const waitPromises = [];
      await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': autoTok3 },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-AUTO-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      await Promise.all(waitPromises);
      const meta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId).value);
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.ok(meta.ai_alasan.includes('AI tidak yakin'));
    }

    // 4. Nomor rujukan duplikat beda spasi/tanda hubung -> terdeteksi duplikat, perlu_keputusan_admin
    {
      tgCalls.length = 0;
      const env = makeTestEnv({
        extraSettings: [
          {
            id: 'pm_old_dup',
            key: 'pay_meta_perpanjang_pr_existing_ok',
            value: JSON.stringify({
              reqId: 'pr_existing_ok', type: 'perpanjang', status: 'Aktif',
              ai_status: 'lulus_otomatis', nomor_rujukan: 'REF-DUP 777',
            }),
          },
        ],
        aiRunImpl: async () => ({
          response: JSON.stringify({
            nominal: 29, mata_uang: 'RM', tanggal: today,
            penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'refdup-777',
            pengirim: 'DEDI', status_transaksi: 'berjaya', yakin: true,
          }),
        }),
      });
      const { createShopSession: cssAi4 } = await getWorkerMod();
      const autoTok4 = await cssAi4(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': autoTok4 });
      const reqId = reqOrd.body.row.id;
      const waitPromises = [];
      await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': autoTok4 },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-AUTO-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      await Promise.all(waitPromises);
      const meta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId).value);
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.strictEqual(meta.nomor_rujukan, 'REFDUP777', 'Nomor rujukan tersimpan wajib ternormalisasi');
      assert.ok(meta.ai_alasan.includes('rujukan sudah pernah dipakai'));
    }

    // 5. AI gagal / throw -> upload bos tetap 200 ok, masuk perlu_keputusan_admin, Telegram peringatan
    {
      tgCalls.length = 0;
      const env = makeTestEnv({
        aiRunImpl: async () => { throw new Error('timeout_ai_simulasi'); },
      });
      const { createShopSession: cssAi5 } = await getWorkerMod();
      const autoTok5 = await cssAi5(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': autoTok5 });
      const reqId = reqOrd.body.row.id;
      const waitPromises = [];
      const submitRes = await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': autoTok5 },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-AUTO-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      assert.strictEqual(submitRes.status, 200, 'Upload bos tidak boleh gagal walau AI error');
      await Promise.all(waitPromises);

      const meta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId).value);
      assert.strictEqual(meta.status, 'Menunggu Verifikasi');
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.ok(meta.ai_alasan.includes('AI gagal/timeout'));
      assert.strictEqual(tgCalls.length, 1);
      assert.ok(tgCalls[0].payload.text.includes('AI gagal membaca resi'));
      assert.ok(tgCalls[0].payload.reply_markup.inline_keyboard[0][0].callback_data === 'bayar:lulus:perpanjang:' + reqId);
    }

    // 6-10. Webhook Telegram: secret salah (403), chat.id bukan admin (diabaikan), Lulus valid, klik dua kali (tidak proses ulang)
    {
      tgCalls.length = 0;
      const env = makeTestEnv({
        aiRunImpl: async () => ({
          response: JSON.stringify({
            nominal: 29, mata_uang: 'RM', tanggal: today,
            penerima: null, nomor_rujukan: 'REF-TG-001',
            pengirim: 'EKO', yakin: false,
          }),
        }),
      });
      const { createShopSession: cssAiTg } = await getWorkerMod();
      const tgTok = await cssAiTg(env, { kode_warung: 'KM-TG-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-TG-1', email_pembeli: 'tg@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': tgTok });
      const reqId = reqOrd.body.row.id;
      const waitPromises = [];
      await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': tgTok },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-TG-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      await Promise.all(waitPromises);
      tgCalls.length = 0;

      // Secret salah -> 403
      const whWrongSecret = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_1', data: 'bayar:lulus:perpanjang:' + reqId, message: { message_id: 11, chat: { id: tgChatId } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': 'salah-secret' });
      assert.strictEqual(whWrongSecret.status, 403, 'Webhook secret salah wajib 403');

      // Tanpa secret header -> 403
      const whNoSecret = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_1b', data: 'bayar:lulus:perpanjang:' + reqId, message: { message_id: 11, chat: { id: tgChatId } } },
      });
      assert.strictEqual(whNoSecret.status, 403, 'Webhook tanpa secret wajib 403');

      // chat.id bukan admin -> diabaikan, lisensi tidak aktif
      const whNonAdmin = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_2', data: 'bayar:lulus:perpanjang:' + reqId, message: { message_id: 12, chat: { id: '999999' } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': tgWebhookSecret });
      assert.strictEqual(whNonAdmin.status, 200);
      assert.strictEqual(whNonAdmin.body.ignored, true);
      assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-TG-1').sampai_tanggal, '2026-12-31');

      // Klik Lulus valid dari admin -> aktifkan lisensi + answerCallbackQuery + editMessageText tanpa tombol
      const whApprove = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_3', data: 'bayar:lulus:perpanjang:' + reqId, message: { message_id: 13, chat: { id: tgChatId } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': tgWebhookSecret });
      assert.strictEqual(whApprove.status, 200);
      assert.strictEqual(whApprove.body.ok, true);
      assert.strictEqual(whApprove.body.action, 'lulus');
      assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-TG-1').sampai_tanggal, addDaysStr('2026-12-31', 30));
      const approveMeta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId).value);
      assert.strictEqual(approveMeta.status, 'Aktif');
      assert.strictEqual(approveMeta.diputuskan_oleh, 'Admin (Telegram)');
      assert.ok(tgCalls.some((c) => c.method === 'answerCallbackQuery'));
      const editCall = tgCalls.find((c) => c.method === 'editMessageText');
      assert.ok(editCall);
      assert.strictEqual(editCall.payload.text, 'Sudah diluluskan oleh admin');
      assert.strictEqual(editCall.payload.reply_markup, undefined, 'Tombol inline harus dihapus setelah edit');

      // Klik dua kali -> tidak proses ulang, jawab "Pesanan sudah diputuskan"
      tgCalls.length = 0;
      const whDouble = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_4', data: 'bayar:lulus:perpanjang:' + reqId, message: { message_id: 13, chat: { id: tgChatId } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': tgWebhookSecret });
      assert.strictEqual(whDouble.status, 200);
      assert.strictEqual(whDouble.body.alreadyDecided, true);
      assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-TG-1').sampai_tanggal, addDaysStr('2026-12-31', 30), 'Tidak boleh menambah hari lagi saat klik dua kali');
      assert.ok(tgCalls.some((c) => c.method === 'answerCallbackQuery' && c.payload.text === 'Pesanan sudah diputuskan'));
      assert.ok(!tgCalls.some((c) => c.method === 'editMessageText'));

      // Klik Tolak valid pada pesanan lain -> Ditolak + editMessageText "Sudah ditolak oleh admin"
      const reqOrd2 = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-TG-1', email_pembeli: 'tg@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': tgTok });
      const reqId2 = reqOrd2.body.row.id;
      const wait2 = [];
      await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': tgTok },
          body: JSON.stringify({
            type: 'perpanjang', reqId: reqId2, kode_warung: 'KM-TG-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => wait2.push(p) }
      );
      await Promise.all(wait2);
      tgCalls.length = 0;
      const whReject = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_5', data: 'bayar:tolak:perpanjang:' + reqId2, message: { message_id: 14, chat: { id: tgChatId } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': tgWebhookSecret });
      assert.strictEqual(whReject.status, 200);
      assert.strictEqual(whReject.body.action, 'tolak');
      const rejMeta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId2).value);
      assert.strictEqual(rejMeta.status, 'Ditolak');
      assert.ok(tgCalls.some((c) => c.method === 'editMessageText' && c.payload.text === 'Sudah ditolak oleh admin'));
    }

    // 11. Tabrakan ID antara perpanjang & tambahan: klik Lulus tambahan wajib panggil approveAddonOrder (bukan approvePerpanjangOrder)
    {
      tgCalls.length = 0;
      const sharedId = 'shared-id-collision-01';
      const nowIso = today + 'T09:00:00.000Z';
      const env = makeTestEnv({
        extraPerp: [
          {
            id: sharedId, kode_warung: 'KM-TG-1', email_pembeli: 'tg@test.com',
            paket: 'RM 29 Bulanan', tambah_hari: 30, status: 'Menunggu Verifikasi',
            tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
        ],
        extraAddon: [
          {
            id: sharedId, kode_warung: 'KM-TG-1', email_pembeli: 'tg@test.com',
            jenis_addon: 'pelayan', paket: 'Tambah Pelayan (RM 10)', jumlah_lama: 1, jumlah_baru: 2,
            status: 'Menunggu Verifikasi', tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
        ],
        extraSettings: [
          {
            id: 'pm_col_perp',
            key: 'pay_meta_perpanjang_' + sharedId,
            value: JSON.stringify({
              reqId: sharedId, type: 'perpanjang', nomor_pesanan: 'KM-COL-PERP',
              kode_warung: 'KM-TG-1', nama_warung: 'Warung Telegram', paket: 'RM 29 Bulanan',
              harga_paket: 29, mata_uang: 'MYR', jumlah_dibayar: 29, tanggal_bayar: today,
              bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
            }),
          },
          {
            id: 'pm_col_addon',
            key: 'pay_meta_addon_' + sharedId,
            value: JSON.stringify({
              reqId: sharedId, type: 'addon', nomor_pesanan: 'KM-COL-ADDON',
              kode_warung: 'KM-TG-1', nama_warung: 'Warung Telegram', paket: 'Tambah Pelayan (RM 10)',
              harga_paket: 10, mata_uang: 'MYR', jumlah_dibayar: 10, tanggal_bayar: today,
              bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
            }),
          },
        ],
        aiRunImpl: async () => ({
          response: JSON.stringify({
            nominal: 10, mata_uang: 'RM', tanggal: today,
            penerima: null, nomor_rujukan: 'REF-ADDON-COL',
            pengirim: 'FIRA', yakin: false,
          }),
        }),
      });

      // Evaluasi AI untuk tambahan harus kirim callback_data dengan jenis "tambahan"
      await workerMod.evaluasiResiOtomatis(env, { type: 'addon', reqId: sharedId, dataUrlGambar: sampleProof });
      assert.strictEqual(tgCalls.length, 1);
      const btnsAddon = tgCalls[0].payload.reply_markup.inline_keyboard;
      assert.strictEqual(btnsAddon[0][0].callback_data, 'bayar:lulus:tambahan:' + sharedId);
      assert.strictEqual(btnsAddon[0][1].callback_data, 'bayar:tolak:tambahan:' + sharedId);

      // Format lama tanpa jenis harus diabaikan (tidak menebak tabel)
      tgCalls.length = 0;
      const whLegacy = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_leg', data: 'bayar:lulus:' + sharedId, message: { message_id: 20, chat: { id: tgChatId } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': tgWebhookSecret });
      assert.strictEqual(whLegacy.status, 200);
      assert.strictEqual(whLegacy.body.ignored, true);
      assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-TG-1').max_pelayan, 1);
      assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-TG-1').sampai_tanggal, '2026-12-31');

      // Klik Lulus untuk tambahan -> hanya approveAddonOrder yang berjalan, perpanjang tetap menunggu
      tgCalls.length = 0;
      const whAddonApprove = await callWorker(worker, env, '/api/telegram/webhook', 'POST', {
        callback_query: { id: 'cb_add_ok', data: 'bayar:lulus:tambahan:' + sharedId, message: { message_id: 21, chat: { id: tgChatId } } },
      }, { 'X-Telegram-Bot-Api-Secret-Token': tgWebhookSecret });
      assert.strictEqual(whAddonApprove.status, 200);
      assert.strictEqual(whAddonApprove.body.ok, true);
      assert.strictEqual(whAddonApprove.body.type, 'addon');
      const licCol = env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-TG-1');
      assert.strictEqual(licCol.max_pelayan, 2, 'approveAddonOrder wajib menaikkan kuota pelayan');
      assert.strictEqual(licCol.sampai_tanggal, '2026-12-31', 'approvePerpanjangOrder TIDAK boleh terpanggil');
      const addonMetaAfter = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_addon_' + sharedId).value);
      const perpMetaAfter = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + sharedId).value);
      assert.strictEqual(addonMetaAfter.status, 'Aktif');
      assert.strictEqual(perpMetaAfter.status, 'Menunggu Verifikasi');
      assert.ok(tgCalls.some((c) => c.method === 'editMessageText' && c.payload.text === 'Sudah diluluskan oleh admin'));
    }

    // 12. Kolom Lulus Otomatis & Perlu Keputusan Admin memuat pesanan TAMBAHAN (addon) dan bisa disetujui/ditolak dari panel
    {
      const vm = require('vm');
      const sharedId = 'shared-panel-01';
      const nowIso = today + 'T10:00:00.000Z';
      const env = makeTestEnv({
        extraPerp: [
          {
            id: 'perp_wait_1', kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
            paket: 'RM 29 Bulanan', tambah_hari: 30, status: 'Menunggu Verifikasi',
            tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
        ],
        extraAddon: [
          {
            id: sharedId, kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
            jenis_addon: 'kasir', paket: 'Tambah Kasir (RM 15)', jumlah_lama: 1, jumlah_baru: 2,
            status: 'Menunggu Verifikasi', tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
          {
            id: 'addon_auto_ok_1', kode_warung: 'KM-TG-1', email_pembeli: 'tg@test.com',
            jenis_addon: 'meja', paket: 'Tambah Meja (RM 10)', jumlah_lama: 15, jumlah_baru: 25,
            status: 'Aktif', tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
        ],
        extraSettings: [
          {
            id: 'pm_panel_p1',
            key: 'pay_meta_perpanjang_perp_wait_1',
            value: JSON.stringify({
              reqId: 'perp_wait_1', type: 'perpanjang', nomor_pesanan: 'KM-PNL-P1',
              kode_warung: 'KM-AUTO-1', nama_warung: 'Warung Auto', paket: 'RM 29 Bulanan',
              harga_paket: 29, mata_uang: 'MYR', jumlah_dibayar: 29, tanggal_bayar: today,
              bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
              ai_status: 'perlu_keputusan_admin', ai_alasan: 'AI tidak yakin',
            }),
          },
          {
            id: 'pm_panel_a1',
            key: 'pay_meta_addon_' + sharedId,
            value: JSON.stringify({
              reqId: sharedId, type: 'addon', nomor_pesanan: 'KM-PNL-A1',
              kode_warung: 'KM-AUTO-1', nama_warung: 'Warung Auto', paket: 'Tambah Kasir (RM 15)',
              harga_paket: 15, mata_uang: 'MYR', jumlah_dibayar: 15, tanggal_bayar: today,
              bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
              ai_status: 'perlu_keputusan_admin', ai_alasan: 'nominal tidak cocok: dibayar RM10, tagihan RM15',
            }),
          },
          {
            id: 'pm_panel_a_ok',
            key: 'pay_meta_addon_addon_auto_ok_1',
            value: JSON.stringify({
              reqId: 'addon_auto_ok_1', type: 'addon', nomor_pesanan: 'KM-PNL-AOK',
              kode_warung: 'KM-TG-1', nama_warung: 'Warung Telegram', paket: 'Tambah Meja (RM 10)',
              harga_paket: 10, mata_uang: 'MYR', jumlah_dibayar: 10, tanggal_bayar: today,
              bukti_bayar: sampleProof, status: 'Aktif',
              ai_status: 'lulus_otomatis', ai_alasan: 'nominal cocok, mata uang cocok, AI yakin, rujukan baru',
              nomor_rujukan: 'REF-ADDON-AUTO', diproses_pada: nowIso,
            }),
          },
        ],
        aiRunImpl: async () => ({ response: '' }),
      });

      const login = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'pw-admin-ai-flow' });
      const hdr = { Authorization: 'Bearer ' + login.body.token };

      const listPerluAddon = await callWorker(worker, env, '/api/admin/requests/list?type=addon&status=perlu_keputusan_admin', 'GET', null, hdr);
      assert.strictEqual(listPerluAddon.status, 200);
      assert.strictEqual(listPerluAddon.body.rows.length, 1);
      assert.strictEqual(listPerluAddon.body.rows[0].id, sharedId);
      assert.strictEqual(listPerluAddon.body.rows[0].type, 'addon');

      const listLulusAddon = await callWorker(worker, env, '/api/admin/requests/list?type=addon&status=lulus_otomatis', 'GET', null, hdr);
      assert.strictEqual(listLulusAddon.status, 200);
      assert.strictEqual(listLulusAddon.body.rows.length, 1);
      assert.strictEqual(listLulusAddon.body.rows[0].nomor_rujukan, 'REF-ADDON-AUTO');

      // Uji render & aksi di admin_perpanjang.html menggunakan VM
      const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'admin_perpanjang.html'), 'utf8');
      const scriptMatch = adminHtml.match(/<script src="license\.js(?:\?v=[\d.]+)?"><\/script>\s*<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
      assert.ok(scriptMatch);
      const listeners = {};
      const els = {
        listLulusOtomatis: { innerHTML: '', addEventListener: (ev, fn) => { listeners['lulus_' + ev] = fn; } },
        listPerluKeputusan: { innerHTML: '', addEventListener: (ev, fn) => { listeners['perlu_' + ev] = fn; } },
        pesan: { textContent: '', className: '' },
        ['alasanAi_addon_' + sharedId]: { value: 'Nominal kurang RM5', focus: () => {} },
      };
      const panelCalls = [];
      const adminCtx = {
        window: {},
        document: {
          getElementById: (id) => els[id] || { textContent: '', innerHTML: '', value: '', style: {}, addEventListener: () => {} },
          querySelectorAll: () => [],
        },
        fetch: async (url, opts) => {
          panelCalls.push({ url, method: (opts && opts.method) || 'GET', body: opts && opts.body ? JSON.parse(opts.body) : null });
          const r = await callWorker(worker, env, url, (opts && opts.method) || 'GET', opts && opts.body ? JSON.parse(opts.body) : null, hdr);
          return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
        },
        Number, String, Math, JSON, Date, Array, Promise, encodeURIComponent, setTimeout: () => {},
      };
      vm.runInNewContext(scriptMatch[1], adminCtx);
      adminCtx.adminToken = login.body.token;
      await adminCtx.loadAiReviewColumns();

      assert.ok(els.listLulusOtomatis.innerHTML.includes('REF-ADDON-AUTO'), 'Kolom Lulus Otomatis wajib menampilkan pesanan tambahan');
      assert.ok(els.listPerluKeputusan.innerHTML.includes('KM-PNL-P1'), 'Kolom Perlu Keputusan Admin wajib menampilkan perpanjang');
      assert.ok(els.listPerluKeputusan.innerHTML.includes('KM-PNL-A1'), 'Kolom Perlu Keputusan Admin wajib menampilkan tambahan');
      assert.ok(els.listPerluKeputusan.innerHTML.includes('data-type="addon" data-id="' + sharedId + '"'));
      assert.ok(els.listPerluKeputusan.innerHTML.includes('id="alasanAi_addon_' + sharedId + '"'));

      // Klik Setuju pada pesanan tambahan -> memanggil /api/admin/addon/approve (bukan /api/admin/perpanjang/approve)
      panelCalls.length = 0;
      await listeners.perlu_click({
        target: {
          closest: (sel) => sel === 'button[data-ai-act]'
            ? { disabled: false, getAttribute: (k) => ({ 'data-ai-act': 'approve', 'data-type': 'addon', 'data-id': sharedId, 'data-kode': 'KM-AUTO-1' })[k] || '' }
            : null,
        },
      });
      assert.ok(panelCalls.some((c) => c.url === '/api/admin/addon/approve' && c.body && c.body.rowId === sharedId));
      assert.ok(!panelCalls.some((c) => c.url === '/api/admin/perpanjang/approve'));
      assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-AUTO-1').max_kasir, 2);

      // Kembalikan status ke Menunggu Verifikasi lalu uji klik Tolak -> memanggil /api/admin/addon/tolak
      const addRowObj = env.DB._tables.addon_requests.find((a) => a.id === sharedId);
      addRowObj.status = 'Menunggu Verifikasi';
      const addMetaObj = env.DB._tables.settings.find((s) => s.key === 'pay_meta_addon_' + sharedId);
      addMetaObj.value = JSON.stringify({ ...JSON.parse(addMetaObj.value), status: 'Menunggu Verifikasi' });

      panelCalls.length = 0;
      await listeners.perlu_click({
        target: {
          closest: (sel) => sel === 'button[data-ai-act]'
            ? { disabled: false, getAttribute: (k) => ({ 'data-ai-act': 'tolak', 'data-type': 'addon', 'data-id': sharedId })[k] || '' }
            : null,
        },
      });
      assert.ok(panelCalls.some((c) => c.url === '/api/admin/addon/tolak' && c.body && c.body.rowId === sharedId));
      const rejAddonPanel = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_addon_' + sharedId).value);
      assert.strictEqual(rejAddonPanel.status, 'Ditolak');
      assert.strictEqual(rejAddonPanel.alasan_tolak, 'Nominal kurang RM5');
    }

    // 13. Syarat ketat evaluasiResiOtomatis (penerima, status_transaksi, tanggal, normalisasi)
    const runStrictCase = async (aiResult, label) => {
      tgCalls.length = 0;
      const env = makeTestEnv({
        aiRunImpl: async () => ({ response: JSON.stringify(aiResult) }),
      });
      const { createShopSession: cssStrict } = await getWorkerMod();
      const strictTok = await cssStrict(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const reqOrd = await callWorker(worker, env, '/api/perpanjang/request', 'POST', {
        kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
        paket: 'RM 29 Bulanan', tier: 'RM 29', periode: 'bulanan', tambah_hari: 30,
      }, { 'X-Shop-Token': strictTok });
      const reqId = reqOrd.body.row.id;
      const waitPromises = [];
      await worker.fetch(
        new Request('https://kasirmudah.app/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '127.0.0.1', 'X-Shop-Token': strictTok },
          body: JSON.stringify({
            type: 'perpanjang', reqId, kode_warung: 'KM-AUTO-1',
            jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: sampleProof,
          }),
        }),
        env,
        { waitUntil: (p) => waitPromises.push(p) }
      );
      await Promise.all(waitPromises);
      const meta = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + reqId).value);
      const lic = env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-AUTO-1');
      assert.ok(meta && meta.ai_status, label + ': meta ai_status wajib terisi');
      return { meta, lic };
    };

    // 13a. Penerima orang lain, nominal cocok -> perlu_keputusan_admin
    {
      const { meta, lic } = await runStrictCase({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'ALI BIN AHMAD', nomor_rujukan: 'REF-STR-1',
        pengirim: 'BUDI', status_transaksi: 'berjaya', yakin: true,
      }, 'penerima orang lain');
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.strictEqual(meta.status, 'Menunggu Verifikasi');
      assert.ok(meta.ai_alasan.includes('penerima tidak cocok: ALI BIN AHMAD'));
      assert.strictEqual(lic.sampai_tanggal, '2026-12-31');
    }

    // 13b. Penerima terpotong "HAFIS MUHA...", semua cocok -> tetap lulus otomatis
    {
      const { meta, lic } = await runStrictCase({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHA...', nomor_rujukan: 'REF-STR-2',
        pengirim: 'BUDI', status_transaksi: 'berjaya', yakin: true,
      }, 'penerima terpotong');
      assert.strictEqual(meta.ai_status, 'lulus_otomatis');
      assert.strictEqual(meta.status, 'Aktif');
      assert.strictEqual(lic.sampai_tanggal, addDaysStr('2026-12-31', 30));
    }

    // 13c. Resi RM tapi penerima RAJA GABUS -> perlu_keputusan_admin
    {
      const { meta, lic } = await runStrictCase({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'RAJA GABUS NUSANTARA', nomor_rujukan: 'REF-STR-3',
        pengirim: 'BUDI', status_transaksi: 'berjaya', yakin: true,
      }, 'resi RM penerima RAJA GABUS');
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.ok(meta.ai_alasan.includes('penerima tidak cocok: RAJA GABUS NUSANTARA'));
      assert.strictEqual(lic.sampai_tanggal, '2026-12-31');
    }

    // 13d. status_transaksi "pending" -> perlu_keputusan_admin
    {
      const { meta, lic } = await runStrictCase({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-STR-4',
        pengirim: 'BUDI', status_transaksi: 'pending', yakin: true,
      }, 'status transaksi pending');
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.ok(meta.ai_alasan.includes('status transaksi bukan berjaya: pending'));
      assert.strictEqual(lic.sampai_tanggal, '2026-12-31');
    }

    // 13e. Tanggal 10 hari lalu -> perlu_keputusan_admin
    {
      const tenDaysAgo = addDaysStr(today, -10);
      const { meta, lic } = await runStrictCase({
        nominal: 29, mata_uang: 'RM', tanggal: tenDaysAgo,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-STR-5',
        pengirim: 'BUDI', status_transaksi: 'berjaya', yakin: true,
      }, 'tanggal 10 hari lalu');
      assert.strictEqual(meta.ai_status, 'perlu_keputusan_admin');
      assert.ok(meta.ai_alasan.includes('tanggal resi tidak segar: ' + tenDaysAgo));
      assert.strictEqual(lic.sampai_tanggal, '2026-12-31');
    }

    // Tidak ada token, chat id, gambar, atau webhook secret bocor di console log
    const joined = logs.join('\n');
    assert.ok(!joined.includes(tgToken), 'Tidak boleh log TELEGRAM_BOT_TOKEN');
    assert.ok(!joined.includes(tgChatId), 'Tidak boleh log TELEGRAM_CHAT_ID');
    assert.ok(!joined.includes(tgWebhookSecret), 'Tidak boleh log TELEGRAM_WEBHOOK_SECRET');
    assert.ok(!joined.includes('fake-resi-bytes'), 'Tidak boleh log gambar resi');

    // 14. /api/payment/status tidak membocorkan tanda internal (ai_*, perlu_admin, wajib_manual*, bukti_hash, bukti_riwayat, nomor_rujukan, pengingat_manual_*)
    {
      const nowIso = today + 'T08:00:00.000Z';
      const env = makeTestEnv({
        extraPerp: [
          {
            id: 'perp_manual_1', kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
            paket: 'RM 29 Bulanan', tambah_hari: 30, status: 'Menunggu Verifikasi',
            tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
          {
            id: 'perp_auto_1', kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
            paket: 'RM 29 Bulanan', tambah_hari: 30, status: 'Aktif',
            tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
        ],
        extraAddon: [
          {
            id: 'addon_manual_1', kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
            jenis_addon: 'kasir', paket: 'Tambah Kasir (RM 15)', jumlah_lama: 1, jumlah_baru: 2,
            status: 'Menunggu Verifikasi', tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
          {
            id: 'addon_wait_ai_1', kode_warung: 'KM-AUTO-1', email_pembeli: 'auto@test.com',
            jenis_addon: 'meja', paket: 'Tambah Meja (RM 10)', jumlah_lama: 15, jumlah_baru: 30,
            status: 'Menunggu Verifikasi', tanggal_bayar: today, created_at: nowIso, updated_at: nowIso,
          },
        ],
        extraSettings: [
          {
            id: 'pm_st_1', key: 'pay_meta_perpanjang_perp_manual_1',
            value: JSON.stringify({
              reqId: 'perp_manual_1', type: 'perpanjang', nomor_pesanan: 'KM-ST-M1',
              status: 'Menunggu Verifikasi', harga_paket: 29, mata_uang: 'MYR',
              ai_status: 'perlu_keputusan_admin', ai_alasan: 'alasan rahasia internal',
              ai_resi: { nominal: 10, yakin: false }, ai_dibaca_pada: nowIso,
            }),
          },
          {
            id: 'pm_st_2', key: 'pay_meta_perpanjang_perp_auto_1',
            value: JSON.stringify({
              reqId: 'perp_auto_1', type: 'perpanjang', nomor_pesanan: 'KM-ST-A1',
              status: 'Aktif', harga_paket: 29, mata_uang: 'MYR',
              ai_status: 'lulus_otomatis', ai_alasan: 'nominal cocok',
              ai_resi: { nominal: 29, yakin: true }, ai_dibaca_pada: nowIso,
            }),
          },
          {
            id: 'pm_st_3', key: 'pay_meta_addon_addon_manual_1',
            value: JSON.stringify({
              reqId: 'addon_manual_1', type: 'addon', nomor_pesanan: 'KM-ST-AM1',
              status: 'Menunggu Verifikasi', harga_paket: 15, mata_uang: 'MYR',
              ai_status: 'perlu_keputusan_admin', ai_alasan: 'penerima tidak cocok',
              ai_resi: { nominal: 15, yakin: true }, ai_dibaca_pada: nowIso,
            }),
          },
          {
            id: 'pm_st_4', key: 'pay_meta_addon_addon_wait_ai_1',
            value: JSON.stringify({
              reqId: 'addon_wait_ai_1', type: 'addon', nomor_pesanan: 'KM-ST-AW1',
              status: 'Menunggu Verifikasi', harga_paket: 10, mata_uang: 'MYR',
            }),
          },
        ],
        aiRunImpl: async () => ({ response: '' }),
      });

      const { createShopSession: cssSt } = await getWorkerMod();
      const stTok = await cssSt(env, { kode_warung: 'KM-AUTO-1', peran: 'bos', nama: 'BOS' });
      const stRes = await callWorker(worker, env, '/api/payment/status', 'POST', { kode_warung: 'KM-AUTO-1' }, { 'X-Shop-Token': stTok });
      assert.strictEqual(stRes.status, 200);
      assert.strictEqual(stRes.body.orders.length, 4);
      for (const ord of stRes.body.orders) {
        for (const forbidden of [
          'ai_status', 'ai_alasan', 'ai_resi', 'ai_dibaca_pada',
          'perlu_admin', 'wajib_manual', 'wajib_manual_alasan', 'wajib_manual_sejak',
          'wajib_manual_duplikat_id', 'wajib_manual_duplikat_nomor', 'wajib_manual_duplikat_kode',
          'wajib_manual_diloloskan', 'wajib_manual_alasan_sebelumnya', 'wajib_manual_duplikat_sebelumnya',
          'bukti_bayar', 'bukti_hash', 'bukti_versi', 'bukti_riwayat',
          'nomor_rujukan', 'pengingat_manual_dikirim_pada', 'pengingat_manual_sent',
        ]) {
          assert.strictEqual(Object.prototype.hasOwnProperty.call(ord, forbidden), false, 'Respons status bos tidak boleh mengandung ' + forbidden);
        }
      }
      const byNo = Object.fromEntries(stRes.body.orders.map((o) => [o.nomor_pesanan, o]));
      assert.strictEqual(byNo['KM-ST-M1'].status, 'Menunggu Verifikasi');
      assert.strictEqual(byNo['KM-ST-A1'].status, 'Aktif');
      assert.strictEqual(byNo['KM-ST-AM1'].status, 'Menunggu Verifikasi');
      assert.strictEqual(byNo['KM-ST-AW1'].status, 'Menunggu Verifikasi');
    }

    // Cek UX polling hemat, kontak admin, langkah bernomor, penomoran, dan validitas sintaks JS di bayar-lisensi.js + perpanjang.html & tambahan.html
    const vmMod = require('vm');
    const bayarLisensiSrc = fs.readFileSync(path.join(__dirname, '..', 'bayar-lisensi.js'), 'utf8');
    new vmMod.Script(bayarLisensiSrc, { filename: 'bayar-lisensi.js' });
    for (const pageFile of ['perpanjang.html', 'tambahan.html']) {
      const pageHtml = fs.readFileSync(path.join(__dirname, '..', pageFile), 'utf8');
      assert.ok(pageHtml.includes('src="bayar-lisensi.js?v=4"'), pageFile + ' wajib memuat bayar-lisensi.js?v=4');
      const combinedSrc = pageHtml + '\n' + bayarLisensiSrc;
      assert.ok(combinedSrc.includes('HAFIS MUHAMMAD'), pageFile + ' wajib berisi HAFIS MUHAMMAD');
      assert.ok(combinedSrc.includes('RAJA GABUS NUSANTARA'), pageFile + ' wajib berisi RAJA GABUS NUSANTARA');
      assert.ok(!combinedSrc.includes('ISI_NAMA_TNG'), pageFile + ' tidak boleh masih berisi ISI_NAMA_TNG');
      assert.ok(!combinedSrc.includes('ISI_NAMA_DANA'), pageFile + ' tidak boleh masih berisi ISI_NAMA_DANA');
      assert.ok(combinedSrc.includes("var TELEGRAM_ADMIN = 'kasirmudah';"), pageFile + ' wajib punya konstanta TELEGRAM_ADMIN');
      assert.ok(combinedSrc.includes("var EMAIL_ADMIN = 'admin@kasirmudah.app';"), pageFile + ' wajib punya konstanta EMAIL_ADMIN');
      assert.ok(combinedSrc.includes('POLL_SCHEDULE_SEC = [5, 15, 35, 70, 120]'), pageFile + ' wajib punya jadwal polling 5/15/35/70/120');
      assert.ok(!combinedSrc.includes('setInterval('), pageFile + ' tidak boleh pakai setInterval');
      assert.ok(combinedSrc.includes('sessionStorage'), pageFile + ' wajib simpan anggaran polling di sessionStorage');
      assert.ok(combinedSrc.includes('visibilitychange'), pageFile + ' wajib handle visibilitychange');
      assert.ok(combinedSrc.includes('Terakhir dicek'), pageFile + ' wajib tampilkan Terakhir dicek');
      assert.ok(combinedSrc.includes('Koneksi bermasalah. Tekan Muat Ulang untuk cek lagi.'), pageFile + ' wajib punya teks gagal jaringan');
      assert.ok(combinedSrc.includes('Bukti sedang diperiksa. Biasanya aktif dalam 1 menit. Halaman ini memperbarui sendiri.'), pageFile + ' wajib punya teks menunggu otomatis');
      assert.ok(!combinedSrc.includes('Semakan manual admin sedang berjalan.'), pageFile + ' tidak boleh menampilkan teks semakan manual ke bos');
      assert.ok(combinedSrc.includes('Ganti / Upload Ulang Bukti'), pageFile + ' wajib punya tombol upload ulang bukti');
      assert.ok(combinedSrc.includes('Jika uang sudah terkirim, JANGAN transfer lagi. Hubungi admin lewat Telegram atau email di bawah dan sebut nomor pesanan ini.'), pageFile + ' wajib punya pesan ditolak baru');
      assert.ok(combinedSrc.includes('Hubungi Admin (Telegram)'), pageFile + ' wajib punya tombol Telegram');
      assert.ok(combinedSrc.includes('Email Admin'), pageFile + ' wajib punya tombol Email Admin');
      assert.ok(pageHtml.includes('id="proofMsg"'), pageFile + ' wajib punya area error upload dekat tombol kirim');
      assert.ok(pageHtml.includes('Kembali ke Dashboard'), pageFile + ' wajib punya pautan Kembali ke Dashboard');
      assert.ok(pageHtml.includes('Scan QR dan transfer jumlah persis di atas.'), pageFile + ' wajib punya langkah 1 sebelum QR');
      assert.ok(pageHtml.includes('Upload screenshot itu di bawah ini.'), pageFile + ' wajib punya langkah 4 sebelum QR');
      const inlineMatch = pageHtml.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
      assert.ok(inlineMatch, pageFile + ' wajib punya inline script');
      new vmMod.Script(inlineMatch[1], { filename: pageFile });
    }
    const tambahHtml = fs.readFileSync(path.join(__dirname, '..', 'tambahan.html'), 'utf8');
    assert.ok(/<h3(?:\s+[^>]*)?>1\. Pembayaran &amp; Upload Bukti Transfer<\/h3>/.test(tambahHtml), 'tambahan.html kotak bayar wajib bernomor 1.');
    assert.ok((tambahHtml + '\n' + bayarLisensiSrc).includes("grow: 'Tambah Grow + SELECT'"), 'tambahan.html wajib punya fallback grow');

    const bahasaSrc = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
    assert.ok(!bahasaSrc.includes("cabang_bayar_sec_tahunan:'2."), 'bahasa-core.js + lang-*.js tidak boleh masih memakai prefix 2. pada judul tahunan cabang');

    const bosHtml = fs.readFileSync(path.join(__dirname, '..', 'bos.html'), 'utf8');
    assert.ok(bosHtml.includes('Perpanjang / Riwayat Bayaran'), 'bos.html wajib punya pautan Perpanjang / Riwayat Bayaran');

    // Cek struktur dua kolom di admin_perpanjang.html
    const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'admin_perpanjang.html'), 'utf8');
    assert.ok(adminHtml.includes('id="listLulusOtomatis"'));
    assert.ok(adminHtml.includes('id="listPerluKeputusan"'));
    assert.ok(adminHtml.includes('Lulus Otomatis'));
    assert.ok(adminHtml.includes('Perlu Keputusan Admin'));
    assert.ok(adminHtml.includes('Batalkan / Blokir Lisensi'));
  } finally {
    global.fetch = origFetch;
    console.log = origLog;
    console.error = origErr;
  }
}

async function testTahap2SatuanDanKonversi() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE = 'KM-T2-A';
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_t2', kode_warung: KODE, email_pembeli: 'bos@t2.test', nama_warung: 'Warung T2', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      stafs: [
        { id: 'st_t2_kas', kedai: KODE, nama: 'Kasir T2', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_t2_pel', kedai: KODE, nama: 'Pelayan T2', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_t2_dap', kedai: KODE, nama: 'Dapur T2', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur' },
      ],
      menus: [
        { id: 'm_t2_1', kedai: KODE, nama: 'Ayam Bakar', harga: 25000, modal: 12000, dapur: 'Dapur', stok: 0, diskon: 0, cara_stok: 'resep' },
        { id: 'm_t2_2', kedai: KODE, nama: 'Ayam Goreng', harga: 24000, modal: 11000, dapur: 'Dapur', stok: 0, diskon: 0, cara_stok: 'resep' },
        { id: 'm_t2_3', kedai: KODE, nama: 'Soto Ayam', harga: 20000, modal: 10000, dapur: 'Dapur', stok: 0, diskon: 0, cara_stok: 'resep' },
        { id: 'm_t2_susu', kedai: KODE, nama: 'Susu Kocok', harga: 12000, modal: 5000, dapur: 'Bar', stok: 0, diskon: 0, cara_stok: 'resep' },
        { id: 'm_t2_porsi', kedai: KODE, nama: 'Es Teh Porsi', harga: 5000, modal: 1000, dapur: 'Bar', stok: 10, diskon: 0, cara_stok: 'porsi' },
        { id: 'm_t2_seri', kedai: KODE, nama: 'Menu Seri', harga: 18000, modal: 9000, dapur: 'Dapur', stok: 0, diskon: 0, cara_stok: 'resep' },
      ],
      bahan: [],
      rincian_menu: [],
    },
  });

  const bosLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.2.0.1' });
  const kasLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'kasir', pin: '2222' }, { 'cf-connecting-ip': '10.2.0.2' });
  const pelLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'pelayan', pin: '1111' }, { 'cf-connecting-ip': '10.2.0.3' });
  const dapLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'dapur', pin: '3333' }, { 'cf-connecting-ip': '10.2.0.4' });
  const hBos = { 'X-Shop-Token': bosLogin.body.token };
  const hKas = { 'X-Shop-Token': kasLogin.body.token };
  const hPel = { 'X-Shop-Token': pelLogin.body.token };
  const hDap = { 'X-Shop-Token': dapLogin.body.token };

  // (a) PAKET-B: Satuan kosong ditolak, sinonim dinormalisasi, satuan bebas disimpan apa adanya
  const rBadEmpty = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: 'Bad Empty', satuan: '', stok_awal: 1 }, hBos);
  assert.strictEqual(rBadEmpty.status, 400, 'Satuan kosong harus ditolak server');
  const rSynG = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: 'Syn G', satuan: 'g', stok_awal: 1 }, hBos);
  assert.strictEqual(rSynG.status, 200, 'Sinonim g harus diterima');
  assert.strictEqual(rSynG.body.row.satuan, 'g', 'Sinonim g harus dinormalisasi ke g');
  const rSynKg = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: 'Syn KG', satuan: 'kg', stok_awal: 1 }, hBos);
  assert.strictEqual(rSynKg.status, 200, 'Sinonim kg harus diterima');
  assert.strictEqual(rSynKg.body.row.satuan, 'kg', 'Sinonim kg harus dinormalisasi ke kg');
  const rFreeIkat = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: 'Daun Bawang Free', satuan: 'ikat', stok_awal: 1 }, hBos);
  assert.strictEqual(rFreeIkat.status, 200, 'Satuan bebas ikat harus diterima');
  assert.strictEqual(rFreeIkat.body.row.satuan, 'ikat', 'Satuan bebas ikat harus disimpan apa adanya (bukan pcs)');
  const rNeg = await callWorker(worker, env, '/api/bahan/buat', 'POST', { nama: 'Negatif', satuan: 'g', stok_awal: -1 }, hBos);
  assert.strictEqual(rNeg.status, 400, 'Stok awal negatif harus ditolak server');

  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  assert.ok(bosHtml.includes('<input id="inBahanBaruSatuan" type="text" list="resepSatuanSuggest"'), 'bos.html harus memakai input teks bebas #inBahanBaruSatuan dengan datalist saran');
  assert.ok(!bosHtml.includes('g, ml, biji, ikat'), 'bos.html tidak boleh punya placeholder lama g, ml, biji, ikat');
  for (const u of ['kg', 'g', 'mg', 'L', 'ml', 'pcs', 'butir', 'potong', 'slice']) {
    assert.ok(bosHtml.includes(`value="${u}"`), `Saran ${u} wajib ada di #resepSatuanSuggest`);
  }
  const bahasaSrc = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  assert.ok(!bahasaSrc.includes('g, ml, biji, ikat') && !bahasaSrc.includes('g, ml, pcs, bunch'), 'bahasa-core.js + lang-*.js harus bersih dari placeholder lama');

  // Uji UI bos.js menolak satuan kosong (bukan satuan bebas)
  const bosWrap = setupApiCtx({ tablesData: {} });
  bosWrap.ctx.localStorage.setItem('bahasa_hp', 'id');
  loadScript(bosWrap.ctx, 'license.js');
  loadScript(bosWrap.ctx, 'bahasa-core.js');
  loadScript(bosWrap.ctx, 'offline.js');
  bosWrap.ctx.setKodeWarung(KODE);
  seedShopTokens(bosWrap.ctx, KODE);
  loadBootedModule(bosWrap.ctx, 'bos.js');
  loadScript(bosWrap.ctx, 'bos-stok.js');
  const elMap = {
    inBahanBaruNama: { value: 'Daun Bawang', textContent: '' },
    inBahanBaruSatuan: { value: '   ', textContent: '' },
    inBahanBaruStokAwal: { value: '5', textContent: '' },
    inBahanBaruHargaBeli: { value: '', textContent: '' },
    bahanBaruErr: { value: '', textContent: '' },
    btnSimpanBahanBaru: { value: '', textContent: 'Simpan Bahan', disabled: false, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
  };
  const origGetById = bosWrap.ctx.document.getElementById;
  bosWrap.ctx.document.getElementById = (id) => elMap[id] || null;
  let calledApi = false;
  const origApiPost = bosWrap.ctx.apiPost;
  bosWrap.ctx.apiPost = async (...args) => { calledApi = true; return origApiPost(...args); };
  await bosWrap.ctx.simpanBahanBaru(elMap.btnSimpanBahanBaru);
  assert.strictEqual(calledApi, false, 'UI bos.js harus menolak satuan kosong sebelum panggil server');
  assert.ok(elMap.bahanBaruErr.textContent.length > 0, 'UI bos.js harus menampilkan pesan error satuan wajib');
  bosWrap.ctx.apiPost = origApiPost;
  bosWrap.ctx.document.getElementById = origGetById;

  // Buat bahan valid
  const rAyam = await callWorker(worker, env, '/api/bahan/buat', 'POST', { rowId: 'b_t2_ayam', nama: 'Ayam', satuan: 'kilo', stok_awal: 2 }, hBos);
  assert.strictEqual(rAyam.status, 200);
  const rSusu = await callWorker(worker, env, '/api/bahan/buat', 'POST', { rowId: 'b_t2_susu', nama: 'Susu', satuan: 'liter', stok_awal: 1 }, hBos);
  assert.strictEqual(rSusu.status, 200);
  const rRoti = await callWorker(worker, env, '/api/bahan/buat', 'POST', { rowId: 'b_t2_roti', nama: 'Roti', satuan: 'pcs', stok_awal: 10 }, hBos);
  assert.strictEqual(rRoti.status, 200);
  const rA = await callWorker(worker, env, '/api/bahan/buat', 'POST', { rowId: 'b_t2_a', nama: 'Cabai', satuan: 'gram', stok_awal: 100 }, hBos);
  assert.strictEqual(rA.status, 200);
  const rB = await callWorker(worker, env, '/api/bahan/buat', 'POST', { rowId: 'b_t2_b', nama: 'Bawang', satuan: 'gram', stok_awal: 100 }, hBos);
  assert.strictEqual(rB.status, 200);
  const rPres = await callWorker(worker, env, '/api/bahan/buat', 'POST', { rowId: 'b_t2_pres', nama: 'Tepung', satuan: 'kilo', stok_awal: 3 }, hBos);
  assert.strictEqual(rPres.status, 200);

  // (b) Ubah satuan bahan tersimpan ditolak server
  const chgTambah = await callWorker(worker, env, '/api/bahan/tambah', 'POST', { bahan_id: 'b_t2_ayam', jumlah: 1, sebab: 'Tes', satuan: 'gram' }, hBos);
  assert.strictEqual(chgTambah.status, 400, '/api/bahan/tambah harus menolak perubahan satuan');
  const chgAtur = await callWorker(worker, env, '/api/bahan/atur', 'POST', { bahan_id: 'b_t2_ayam', stok_baru: 2, sebab: 'Tes', satuan: 'gram' }, hBos);
  assert.strictEqual(chgAtur.status, 400, '/api/bahan/atur harus menolak perubahan satuan');
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t2_ayam').satuan, 'kg');

  // (f) Rincian tidak sekeluarga & qty <= 0 ditolak server
  const rMismatch = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_roti', qty: 10, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rMismatch.status, 400, 'Bahan pcs dengan rincian gram harus ditolak server');
  const rZeroQty = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_ayam', qty: 0, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rZeroQty.status, 400, 'Qty seporsi 0 harus ditolak server');
  const rNegQty = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_ayam', qty: -50, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rNegQty.status, 400, 'Qty seporsi negatif harus ditolak server');

  // (c) Ayam 2 kilo, seporsi 150 gram -> porsi 13, pembatas Ayam
  const setM1 = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_ayam', qty: 150, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(setM1.status, 200);
  assert.strictEqual(setM1.body.stok_baru, 13);
  assert.deepStrictEqual(setM1.body.pembatas, ['Ayam']);
  assert.strictEqual(setM1.body.rincian[0].satuan, 'g');
  assert.strictEqual(setM1.body.rincian[0].satuan_bahan, 'kg');

  // Preview bos.js sadar konversi & keluarga satuan
  assert.strictEqual(bosWrap.ctx.hitungPerkiraanPorsiLayar(
    [{ bahan_id: 'b_t2_ayam', qty: 150, satuan: 'gram' }],
    [{ id: 'b_t2_ayam', nama: 'Ayam', stok: 2, satuan: 'kilo' }]
  ), 13);
  const detailSeriLayar = bosWrap.ctx.hitungDetailPerkiraanPorsiLayar(
    [{ bahan_id: 'a', qty: 20, satuan: 'gram' }, { bahan_id: 'b', qty: 20, satuan: 'gram' }],
    [{ id: 'a', nama: 'Cabai', stok: 100, satuan: 'gram' }, { id: 'b', nama: 'Bawang', stok: 100, satuan: 'gram' }]
  );
  assert.strictEqual(detailSeriLayar.porsi, 5);
  assert.deepStrictEqual(Array.from(detailSeriLayar.pembatas), ['Bawang', 'Cabai']);
  assert.strictEqual(bosWrap.ctx.hitungPerkiraanPorsiLayar(
    [{ bahan_id: 'b_t2_roti', qty: 10, satuan: 'gram' }],
    [{ id: 'b_t2_roti', nama: 'Roti', stok: 10, satuan: 'pcs' }]
  ), null);
  assert.deepStrictEqual(Array.from(bosWrap.ctx.getSatuanSekeluargaLayar('kilo')), ['kg', 'g', 'mg']);
  assert.deepStrictEqual(Array.from(bosWrap.ctx.getSatuanSekeluargaLayar('liter')), ['l', 'ml']);
  assert.deepStrictEqual(Array.from(bosWrap.ctx.getSatuanSekeluargaLayar('pcs')), ['pcs']);

  // (e) Susu 1 liter, seporsi 200 ml -> porsi 5
  const setSusu = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_susu', rincian: [{ bahan_id: 'b_t2_susu', qty: 200, satuan: 'ml' }],
  }, hBos);
  assert.strictEqual(setSusu.status, 200);
  assert.strictEqual(setSusu.body.stok_baru, 5);
  assert.deepStrictEqual(setSusu.body.pembatas, ['Susu']);

  // Seri pembatas: Cabai 100g/20g = 5 dan Bawang 100g/20g = 5 -> tampilkan semua
  const setSeri = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_seri', rincian: [
      { bahan_id: 'b_t2_a', qty: 20, satuan: 'gram' },
      { bahan_id: 'b_t2_b', qty: 20, satuan: 'gram' },
    ],
  }, hBos);
  assert.strictEqual(setSeri.status, 200);
  assert.strictEqual(setSeri.body.stok_baru, 5);
  assert.deepStrictEqual(setSeri.body.pembatas, ['Bawang', 'Cabai']);

  // (g) Ayam dipakai 3 menu kira resep: ketiganya bertanda berbagi, satu laku porsi dua lain ikut turun
  const setM2 = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_2', rincian: [{ bahan_id: 'b_t2_ayam', qty: 150, satuan: 'gram' }],
  }, hBos);
  const setM3 = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_3', rincian: [{ bahan_id: 'b_t2_ayam', qty: 150, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(setM2.status, 200);
  assert.strictEqual(setM3.status, 200);
  assert.strictEqual(setM3.body.berbagi, true);

  // (d) Pesan 1 Ayam Bakar: ayam berkurang tepat 150 gram (2 -> 1.85 eksak), porsi semua 3 menu jadi 12
  const ord1 = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t2_1',
    data: { meja: 'M1', menu: 'Ayam Bakar', menu_id: 'm_t2_1', qty: 1, harga: '25000', total: '25000' },
  }, hKas);
  assert.strictEqual(ord1.status, 200);
  const ayamAfter = env.DB._tables.bahan.find((b) => b.id === 'b_t2_ayam');
  assert.strictEqual(ayamAfter.stok, 1.85, 'Ayam harus tepat 1.85 kilo tanpa 1.8499999999999999');
  assert.strictEqual(String(ayamAfter.stok), '1.85');
  const listAfterOrd1 = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hBos);
  assert.strictEqual(listAfterOrd1.body.rows.find((m) => m.id === 'm_t2_1').cukup_porsi, 12);
  assert.strictEqual(listAfterOrd1.body.rows.find((m) => m.id === 'm_t2_2').cukup_porsi, 12);
  assert.strictEqual(listAfterOrd1.body.rows.find((m) => m.id === 'm_t2_3').cukup_porsi, 12);

  // Retur sadar konversi: batal ord_t2_1 -> ayam kembali tepat 2 kilo, porsi kembali 13
  const btlOrd1 = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'ord_t2_1', data: { status: 'batal', sebab: 'Pelanggan batal' },
  }, hKas);
  assert.strictEqual(btlOrd1.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t2_ayam').stok, 2);
  const listAfterBtl1 = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hBos);
  assert.strictEqual(listAfterBtl1.body.rows.find((m) => m.id === 'm_t2_1').cukup_porsi, 13);
  assert.strictEqual(listAfterBtl1.body.rows.find((m) => m.id === 'm_t2_2').cukup_porsi, 13);
  assert.strictEqual(listAfterBtl1.body.rows.find((m) => m.id === 'm_t2_3').cukup_porsi, 13);

  // Presisi eksak: 3 kilo - 1.15 kilo = 1.85 (bukan 1.8499999999999999)
  await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_pres', qty: 1150, satuan: 'gram' }],
  }, hBos);
  const ordPres = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t2_pres',
    data: { meja: 'M1', menu: 'Ayam Bakar', menu_id: 'm_t2_1', qty: 1, harga: '25000', total: '25000' },
  }, hKas);
  assert.strictEqual(ordPres.status, 200);
  const tepAfter = env.DB._tables.bahan.find((b) => b.id === 'b_t2_pres');
  assert.strictEqual(tepAfter.stok, 1.85);
  assert.strictEqual(String(tepAfter.stok), '1.85');
  // Kembalikan resep m_t2_1 ke Ayam agar 3 menu berbagi Ayam lagi
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_t2_pres', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hKas);
  await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_ayam', qty: 150, satuan: 'gram' }],
  }, hBos);

  // (h) Menu kira porsi tidak berubah sama sekali & tidak dikirim pembatas/berbagi
  const listBos = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hBos);
  const listKas = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hKas);
  const listPel = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hPel);
  assert.strictEqual(listBos.status, 200);
  for (const lst of [listBos, listKas, listPel]) {
    const porsiM = lst.body.rows.find((m) => m.id === 'm_t2_porsi');
    assert.strictEqual(porsiM.stok, 10);
    assert.strictEqual('pembatas' in porsiM, false);
    assert.strictEqual('berbagi' in porsiM, false);
    for (const id of ['m_t2_1', 'm_t2_2', 'm_t2_3']) {
      const rm = lst.body.rows.find((m) => m.id === id);
      assert.strictEqual(rm.cukup_porsi, 13);
      assert.deepStrictEqual(rm.pembatas, ['Ayam']);
      assert.strictEqual(rm.berbagi, true);
    }
    const seriM = lst.body.rows.find((m) => m.id === 'm_t2_seri');
    assert.deepStrictEqual(seriM.pembatas, ['Bawang', 'Cabai']);
    assert.strictEqual(seriM.berbagi, false);
  }

  // (i) Katalog pelanggan dan sesi dapur tidak menerima angka bahan, nama pembatas, atau tanda berbagi (termasuk pesan error)
  const listDap = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hDap);
  assert.strictEqual(listDap.status, 200);
  for (const m of listDap.body.rows) {
    assert.strictEqual('pembatas' in m, false, 'dapur tidak boleh menerima pembatas');
    assert.strictEqual('berbagi' in m, false, 'dapur tidak boleh menerima berbagi');
    assert.strictEqual('cukup_porsi' in m, false, 'dapur tidak boleh menerima cukup_porsi');
    assert.strictEqual('berbagi_bahan' in m, false, 'dapur tidak boleh menerima berbagi_bahan');
  }
  const listKat = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE, source: 'katalog' });
  assert.strictEqual(listKat.status, 200);
  for (const m of listKat.body.rows) {
    assert.strictEqual('pembatas' in m, false, 'katalog tidak boleh menerima pembatas');
    assert.strictEqual('berbagi' in m, false, 'katalog tidak boleh menerima berbagi');
    assert.strictEqual('cukup_porsi' in m, false, 'katalog tidak boleh menerima cukup_porsi');
    assert.strictEqual('berbagi_bahan' in m, false, 'katalog tidak boleh menerima berbagi_bahan');
  }

  // Kunci lunak kira resep: pesanan katalog & pelayan diterima walau bahan kurang, tanpa bocor nama/angka bahan ke katalog/dapur
  const errKat = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'ord_t2_err_kat',
    data: { meja: 'M2', menu: 'Ayam Bakar', menu_id: 'm_t2_1', qty: 99, harga: '25000', total: '2475000' },
  });
  assert.strictEqual(errKat.status, 200);
  assert.strictEqual(errKat.body.ok, true);
  assert.strictEqual('bahanKurangWarning' in errKat.body, false, 'Respons katalog tidak boleh membocorkan status bahan');
  // Bersihkan order tunggu agar sisa pengujian tidak berubah
  env.DB._tables.orders = env.DB._tables.orders.filter((o) => o.id !== 'ord_t2_err_kat');

  // Sesi dapur tetap ditolak membuat order (403) tanpa bocor nama/angka bahan
  const errDap = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t2_err_dap',
    data: { meja: 'M2', menu: 'Ayam Bakar', menu_id: 'm_t2_1', qty: 99, harga: '25000', total: '2475000' },
  }, hDap);
  assert.ok(errDap.status === 403 || errDap.status === 400, 'Status dapur harus 403 atau 400, dapat: ' + errDap.status);
  const errDapMsg = String(errDap.body && errDap.body.error || '').toLowerCase();
  const errDapNoMenu = errDapMsg.replace('ayam bakar', '');
  assert.ok(
    !errDapNoMenu.includes('bahan') && !errDapNoMenu.includes('ayam') && !errDapNoMenu.includes('kilo') && !errDapNoMenu.includes('gram') && !errDapNoMenu.includes('sisa') && !errDapNoMenu.includes('butuh') && !/\d/.test(errDapNoMenu),
    'Error dapur tidak boleh bocor bahan: ' + errDapMsg
  );

  // Pelayan juga diterima oleh kunci lunak kira resep, memberi peringatan non-blocking & memotong stok bahan hingga minus
  const ayamBeforeT2 = env.DB._tables.bahan.find((b) => b.nama === 'Ayam').stok;
  const errPel = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t2_err_pel',
    data: { meja: 'M2', menu: 'Ayam Bakar', menu_id: 'm_t2_1', qty: 99, harga: '25000', total: '2475000' },
  }, hPel);
  assert.strictEqual(errPel.status, 200);
  assert.strictEqual(errPel.body.ok, true);
  assert.strictEqual(errPel.body.bahanKurangWarning, true);
  assert.ok(env.DB._tables.bahan.find((b) => b.nama === 'Ayam').stok < 0, 'Stok bahan harus tercatat minus apa adanya');
  // Kembalikan via batal agar fixture untuk assertion setelahnya tetap utuh
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_t2_err_pel', data: { status: 'batal', sebab: 'Salah pesan' } }, hBos);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.nama === 'Ayam').stok, ayamBeforeT2, 'Batal dari minus wajib mengembalikan stok persis');

  // Cek tampilan kasir.js, pelayan.js memiliki markup cukup/pembatas/berbagi hanya untuk resep; bos-stok.js (Paket D) menampilkan menu resep lewat bahannya tanpa angka stok
  const kasirSrc = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const pelayanSrc = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');
  const bosSrc = fs.readFileSync(path.join(ROOT, 'bos-stok.js'), 'utf8');
  assert.ok(kasirSrc.includes("TT('cukup_porsi'") && kasirSrc.includes("TT('menu_pembatas_label'") && kasirSrc.includes("TT('berbagi'"));
  assert.ok(pelayanSrc.includes("TT('cukup_porsi'") && pelayanSrc.includes("TT('menu_pembatas_label'") && pelayanSrc.includes("TT('berbagi'"));
  assert.ok(bosSrc.includes("TT('stok_dipakai_resep_lbl'") && bosSrc.includes("TT('stok_resep_terdampak_lbl'") && bosSrc.includes("TT('menu_pembatas_label'"));

  // (k) Pasang rincian ke menu kira porsi & menu tanpa cara_stok ditolak server, rincian tidak tersimpan, stok tidak berubah
  const rPorsiRinc = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_porsi', rincian: [{ bahan_id: 'b_t2_ayam', qty: 100, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rPorsiRinc.status, 400, 'Pasang rincian ke menu kira porsi wajib ditolak server');
  assert.strictEqual(env.DB._tables.rincian_menu.filter((r) => r.menu_id === 'm_t2_porsi').length, 0, 'Rincian tidak boleh tersimpan pada menu kira porsi');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t2_porsi').stok, 10, 'Stok menu kira porsi tidak boleh berubah');

  env.DB._tables.menus.push({ id: 'm_t2_tanpa_cara', kedai: KODE, nama: 'Menu Rusak', harga: 10000, modal: 5000, dapur: 'Dapur', stok: 7, diskon: 0 });
  const rNoCaraRinc = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_tanpa_cara', rincian: [{ bahan_id: 'b_t2_ayam', qty: 100, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rNoCaraRinc.status, 400, 'Pasang rincian ke menu tanpa cara_stok wajib ditolak server');
  assert.strictEqual(env.DB._tables.rincian_menu.filter((r) => r.menu_id === 'm_t2_tanpa_cara').length, 0, 'Rincian tidak boleh tersimpan pada menu tanpa cara_stok');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t2_tanpa_cara').stok, 7, 'Stok menu tanpa cara_stok tidak boleh berubah');

  // UI bos-stok.js hanya menyediakan tombol Rincian pada chip menu resep & memblokir bukaSheetRincianMenu untuk menu bukan resep
  assert.ok(bosSrc.includes('stok-resep-chip-btn" onclick="bukaSheetRincianMenu('), 'Tombol Rincian di bos-stok.js harus khusus chip menu resep');
  assert.ok(bosSrc.includes("if(m.cara_stok !== 'resep'){"), 'bukaSheetRincianMenu di bos-stok.js harus menolak menu bukan resep');

  // (l) Pasang rincian ke menu kira resep tetap bisa seperti biasa
  const rResepOk = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t2_1', rincian: [{ bahan_id: 'b_t2_ayam', qty: 150, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rResepOk.status, 200);
  assert.strictEqual(rResepOk.body.stok_baru, 13);
  assert.deepStrictEqual(rResepOk.body.pembatas, ['Ayam']);
}

async function testTahap3AturanStok() {
  const { default: worker, hashPin } = await getWorkerMod();
  const { ensureMenusAllowNegativeStok } = await import('../worker/d1.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  const KODE = 'KM-T3-A';
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_t3', kode_warung: KODE, email_pembeli: 'bos@t3.test', nama_warung: 'Warung T3', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      stafs: [
        { id: 'st_t3_kas', kedai: KODE, nama: 'Kasir T3', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_t3_pel', kedai: KODE, nama: 'Pelayan T3', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_t3_dap', kedai: KODE, nama: 'Chef T3', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur' },
      ],
      menus: [
        { id: 'm_t3_porsi', kedai: KODE, nama: 'Es Jeruk', harga: 6000, modal: 2000, dapur: 'Bar', stok: 2, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 0 },
        { id: 'm_t3_porsi_sisa', kedai: KODE, nama: 'Puding', harga: 8000, modal: 3000, dapur: 'Bar', stok: 3, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 1, ditandai_habis: 0 },
        { id: 'm_t3_resep1', kedai: KODE, nama: 'Sate Ayam', harga: 25000, modal: 12000, dapur: 'Dapur', stok: 2, diskon: 0, cara_stok: 'resep', tampil_sisa_katalog: 0, ditandai_habis: 0 },
        { id: 'm_t3_resep2', kedai: KODE, nama: 'Soto Ayam', harga: 22000, modal: 10000, dapur: 'Dapur', stok: 2, diskon: 0, cara_stok: 'resep', tampil_sisa_katalog: 0, ditandai_habis: 0 },
      ],
      bahan: [
        { id: 'b_t3_ayam', kedai: KODE, nama: 'Ayam Rahasia', satuan: 'kilo', stok: 0.5, harga_beli: 32000 },
      ],
      rincian_menu: [
        { id: 'rm_t3_1', kedai: KODE, menu_id: 'm_t3_resep1', bahan_id: 'b_t3_ayam', qty: 250, satuan: 'gram' },
        { id: 'rm_t3_2', kedai: KODE, menu_id: 'm_t3_resep2', bahan_id: 'b_t3_ayam', qty: 250, satuan: 'gram' },
      ],
      orders: [],
      pergerakan_stok: [],
      logs: [],
    },
  });

  const bosLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.3.0.1' });
  const kasLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'kasir', pin: '2222' }, { 'cf-connecting-ip': '10.3.0.2' });
  const pelLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'pelayan', pin: '1111' }, { 'cf-connecting-ip': '10.3.0.3' });
  const dapLogin = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, peran: 'dapur', pin: '3333' }, { 'cf-connecting-ip': '10.3.0.4' });
  const hBos = { 'X-Shop-Token': bosLogin.body.token };
  const hKas = { 'X-Shop-Token': kasLogin.body.token };
  const hPel = { 'X-Shop-Token': pelLogin.body.token };
  const hDap = { 'X-Shop-Token': dapLogin.body.token };

  // (a) Kasir pesan menu kira porsi melebihi stok -> diterima, stok porsi minus
  const oKasPorsi = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t3_p1',
    data: { meja: 'M1', menu: 'Es Jeruk', menu_id: 'm_t3_porsi', qty: 5, harga: '6000', total: '30000' },
  }, hKas);
  assert.strictEqual(oKasPorsi.status, 200, 'Kasir harus boleh pesan melebihi stok porsi');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t3_porsi').stok, -3);

  // (b) Kasir pesan menu kira resep melebihi bahan -> diterima, bahan minus eksak
  const oKasResep = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t3_r1',
    data: { meja: 'M1', menu: 'Sate Ayam', menu_id: 'm_t3_resep1', qty: 3, harga: '25000', total: '75000' },
  }, hKas);
  assert.strictEqual(oKasResep.status, 200, 'Kasir harus boleh pesan melebihi stok bahan');
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t3_ayam').stok, -0.25);

  // (d) Bos melihat angka minus; kasir, pelayan, dapur hanya lihat 0 (tidak pernah minus)
  const listBos = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hBos);
  const stokBos = await callWorker(worker, env, '/api/stok/list', 'POST', { kode_warung: KODE }, hBos);
  assert.strictEqual(listBos.body.rows.find((m) => m.id === 'm_t3_porsi').stok, -3);
  assert.strictEqual(stokBos.body.rows.find((m) => m.id === 'm_t3_porsi').stok, -3);
  for (const h of [hKas, hPel]) {
    const lst = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, h);
    const mPorsi = lst.body.rows.find((m) => m.id === 'm_t3_porsi');
    assert.strictEqual(mPorsi.stok, 0, 'Kasir/pelayan tidak boleh menerima stok minus');
    assert.strictEqual('tampil_sisa_katalog' in mPorsi, false);
    assert.strictEqual('modal' in mPorsi, false, 'Kasir/pelayan tidak boleh menerima modal');
  }
  const listDapT3 = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE }, hDap);
  const mPorsiDap = listDapT3.body.rows.find((m) => m.id === 'm_t3_porsi');
  for (const k of ['stok', 'cukup_porsi', 'modal', 'cara_stok', 'tampil_sisa_katalog', 'ditandai_habis_pada', 'ditandai_habis_oleh']) {
    assert.strictEqual(k in mPorsiDap, false, 'Dapur tidak boleh menerima ' + k);
  }

  // Kembalikan stok via /api/stok/atur & /api/bahan/atur (j) selisih_fizikal
  const aturMenu = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'm_t3_porsi', stok_baru: 2, sebab: 'Hitung fisik' }, hBos);
  assert.strictEqual(aturMenu.status, 200);
  const lastMvMenu = env.DB._tables.pergerakan_stok.filter((p) => p.ref_id === 'm_t3_porsi' || p.menu_id === 'm_t3_porsi').slice(-1)[0];
  assert.strictEqual(lastMvMenu.jenis, 'penyesuaian');
  assert.strictEqual(lastMvMenu.ref_jenis, 'selisih_fizikal');
  const logSelisih = env.DB._tables.logs.find((l) => l.aksi === 'SELISIH_STOK');
  assert.ok(logSelisih, 'SELISIH_STOK harus tercatat di logs');
  assert.ok(logSelisih.oleh, 'Nama pengubah wajib tercatat');

  const aturBahan = await callWorker(worker, env, '/api/bahan/atur', 'POST', { bahan_id: 'b_t3_ayam', stok_baru: 1, sebab: 'Hitung fisik' }, hBos);
  assert.strictEqual(aturBahan.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t3_ayam').stok, 1);

  // (r) Betulkan stok ke angka sama persis -> PENGESAHAN_STOK di logs, TANPA baris pergerakan_stok baru
  const mvCountBeforeSame = env.DB._tables.pergerakan_stok.length;
  const sahMenu = await callWorker(worker, env, '/api/stok/atur', 'POST', { menu_id: 'm_t3_porsi', stok_baru: 2, sebab: 'Cek rutin' }, hBos);
  assert.strictEqual(sahMenu.status, 200);
  assert.strictEqual(sahMenu.body.disahkan, true);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, mvCountBeforeSame, 'Betulkan ke angka sama tidak boleh menambah pergerakan_stok');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'PENGESAHAN_STOK' && String(l.detail).includes('Es Jeruk')));

  const sahBahan = await callWorker(worker, env, '/api/bahan/atur', 'POST', { bahan_id: 'b_t3_ayam', stok_baru: 1, sebab: 'Cek rutin' }, hBos);
  assert.strictEqual(sahBahan.status, 200);
  assert.strictEqual(sahBahan.body.disahkan, true);
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, mvCountBeforeSame, 'Betulkan bahan ke angka sama tidak boleh menambah pergerakan_stok');

  // (c) Pelayan pesan melebihi stok (porsi & resep) ditolak server
  const oPelPorsi = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t3_pel_p',
    data: { meja: 'M2', menu: 'Es Jeruk', menu_id: 'm_t3_porsi', qty: 3, harga: '6000', total: '18000' },
  }, hPel);
  assert.strictEqual(oPelPorsi.status, 400);
  assert.strictEqual(oPelPorsi.body.insufficientStock, true);
  assert.strictEqual(oPelPorsi.body.tersedia, 2);

  // Menu resep: kunci lunak — pelayan tetap diterima walau bahan kurang, stok bahan boleh minus & retur batal presisi
  const oPelResep = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t3_pel_r',
    data: { meja: 'M2', menu: 'Sate Ayam', menu_id: 'm_t3_resep1', qty: 5, harga: '25000', total: '125000' },
  }, hPel);
  assert.strictEqual(oPelResep.status, 200);
  assert.strictEqual(oPelResep.body.bahanKurangWarning, true);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t3_porsi').stok, 2);
  assert.ok(env.DB._tables.bahan.find((b) => b.id === 'b_t3_ayam').stok < 0, 'Stok bahan resep boleh minus');
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_t3_pel_r', data: { status: 'batal', sebab: 'Salah pesan' } }, hBos);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t3_ayam').stok, 1);

  // (e) Katalog pesan menu porsi melebihi stok tetap ditolak tanpa angka/nama bahan
  const oKatPorsi = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'ord_t3_kat_p',
    data: { meja: 'M3', menu: 'Es Jeruk', menu_id: 'm_t3_porsi', qty: 4, harga: '6000', total: '24000' },
  });
  assert.strictEqual(oKatPorsi.status, 400);
  assert.strictEqual(oKatPorsi.body.insufficientStock, true);
  assert.ok(!/\d/.test(oKatPorsi.body.error), 'Pesan error katalog tidak boleh memuat angka');

  // Katalog pesan menu resep diterima (kunci lunak) tanpa membocorkan info bahan
  const oKatResep = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'ord_t3_kat_r',
    data: { meja: 'M3', menu: 'Sate Ayam', menu_id: 'm_t3_resep1', qty: 5, harga: '25000', total: '125000' },
  });
  assert.strictEqual(oKatResep.status, 200);
  assert.strictEqual(oKatResep.body.ok, true);
  assert.strictEqual('bahanKurangWarning' in oKatResep.body, false, 'Respons katalog tidak boleh bocor info bahan');
  env.DB._tables.orders = env.DB._tables.orders.filter((o) => o.id !== 'ord_t3_kat_r');

  // (f) Katalog /api/menu/list: saklar tampil_sisa_katalog khusus menu kira porsi; cara_stok & modal disembunyikan
  const katResepToggle = await callWorker(worker, env, '/api/menu/update', 'POST', {
    id: 'm_t3_resep1', data: { tampil_sisa_katalog: 1 },
  }, hBos);
  assert.strictEqual(katResepToggle.status, 400, 'Mengaktifkan tampil_sisa_katalog pada menu kira resep harus ditolak');
  const listKat = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE, source: 'katalog' });
  assert.strictEqual(listKat.status, 200);
  for (const row of listKat.body.rows) {
    assert.strictEqual('cara_stok' in row, false, 'Katalog tidak boleh menerima cara_stok');
    assert.strictEqual('modal' in row, false, 'Katalog tidak boleh menerima modal');
  }
  assert.strictEqual('stok' in listKat.body.rows.find((m) => m.id === 'm_t3_porsi'), false, 'Menu porsi saklar mati tidak tampil stok');
  assert.strictEqual(listKat.body.rows.find((m) => m.id === 'm_t3_porsi_sisa').stok, 3, 'Menu porsi saklar nyala tampil stok positif');
  assert.strictEqual('stok' in listKat.body.rows.find((m) => m.id === 'm_t3_resep1'), false, 'Menu resep tidak pernah tampil angka ke katalog');

  // (s) Sesi dapur memanggil /api/bahan/list -> minimal tanpa stok dan tanpa harga_beli
  const bListDap = await callWorker(worker, env, '/api/bahan/list', 'POST', { kode_warung: KODE }, hDap);
  assert.strictEqual(bListDap.status, 200);
  assert.ok(bListDap.body.rows.length > 0);
  for (const b of bListDap.body.rows) {
    assert.strictEqual('stok' in b, false, 'Dapur tidak boleh menerima stok bahan');
    assert.strictEqual('harga_beli' in b, false, 'Dapur tidak boleh menerima harga_beli');
    assert.ok(b.id && b.nama && b.satuan);
  }

  // (g) Kurang bahan oleh bos (valid & bisa minus) + (h) dapur valid (tanpa angka) + (i) kasir/pelayan 403
  const kbKas = await callWorker(worker, env, '/api/bahan/kurang', 'POST', { bahan_id: 'b_t3_ayam', jumlah: 0.1, alasan: 'rusak' }, hKas);
  assert.strictEqual(kbKas.status, 403);
  const kbPel = await callWorker(worker, env, '/api/bahan/kurang', 'POST', { bahan_id: 'b_t3_ayam', jumlah: 0.1, alasan: 'rusak' }, hPel);
  assert.strictEqual(kbPel.status, 403);
  const kbBadReason = await callWorker(worker, env, '/api/bahan/kurang', 'POST', { bahan_id: 'b_t3_ayam', jumlah: 0.1, alasan: 'iseng' }, hBos);
  assert.strictEqual(kbBadReason.status, 400);
  const kbZero = await callWorker(worker, env, '/api/bahan/kurang', 'POST', { bahan_id: 'b_t3_ayam', jumlah: 0, alasan: 'rusak' }, hBos);
  assert.strictEqual(kbZero.status, 400);

  const kbBos = await callWorker(worker, env, '/api/bahan/kurang', 'POST', { bahan_id: 'b_t3_ayam', jumlah: 0.25, alasan: 'tumpah', catatan: 'Kena minyak' }, hBos);
  assert.strictEqual(kbBos.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t3_ayam').stok, 0.75);
  assert.strictEqual(kbBos.body.stok_baru, 0.75);
  const mvKurang = env.DB._tables.pergerakan_stok.slice(-1)[0];
  assert.strictEqual(mvKurang.jenis, 'penyesuaian');
  assert.strictEqual(mvKurang.ref_jenis, 'kurang_bahan');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'KURANG_BAHAN' && String(l.detail).includes('tumpah')));

  const kbDap = await callWorker(worker, env, '/api/bahan/kurang', 'POST', { bahan_id: 'b_t3_ayam', jumlah: 0.25, alasan: 'makan staf' }, hDap);
  assert.strictEqual(kbDap.status, 200);
  assert.strictEqual('stok_baru' in kbDap.body, false, 'Respons dapur untuk kurang bahan tidak boleh berisi stok_baru');
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t3_ayam').stok, 0.5);
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'KURANG_BAHAN' && String(l.oleh).includes('Chef T3')));

  // (q) Multi-menu cek-awal katalog: 2 menu satu melebihi stok -> 0 pesanan tersimpan, 1 tombol Sesuaikan, kirim ulang sukses
  const ordersBeforeCek = env.DB._tables.orders.length;
  const cekFail = await callWorker(worker, env, '/api/order/cek-stok', 'POST', {
    kode_warung: KODE, source: 'katalog',
    items: [
      { menu_id: 'm_t3_porsi_sisa', nama: 'Puding', qty: 1 },
      { menu_id: 'm_t3_porsi', nama: 'Es Jeruk', qty: 4 },
    ],
  });
  assert.strictEqual(cekFail.status, 400);
  assert.strictEqual(cekFail.body.insufficientStock, true);
  assert.ok(!/\d/.test(cekFail.body.error), 'Pesan error cek-stok tidak boleh berisi angka');
  assert.strictEqual(cekFail.body.kurang.length, 1);
  assert.strictEqual(cekFail.body.kurang[0].menu_id, 'm_t3_porsi');
  assert.strictEqual(cekFail.body.kurang[0].tersedia, 2);
  assert.strictEqual(env.DB._tables.orders.length, ordersBeforeCek, 'Tidak boleh ada pesanan tersimpan sebagian');

  // Kunci lunak kira resep: bahan berbagi di cek-awal katalog tidak ditolak dan tidak membocorkan peringatan bahan
  const cekShare = await callWorker(worker, env, '/api/order/cek-stok', 'POST', {
    kode_warung: KODE, source: 'katalog',
    items: [
      { menu_id: 'm_t3_resep1', nama: 'Sate Ayam', qty: 1 },
      { menu_id: 'm_t3_resep2', nama: 'Soto Ayam', qty: 2 },
    ],
  });
  assert.strictEqual(cekShare.status, 200);
  assert.strictEqual(cekShare.body.ok, true);
  assert.deepStrictEqual(cekShare.body.kurang, []);
  assert.strictEqual('peringatan_bahan' in cekShare.body, false, 'Katalog tidak boleh menerima peringatan bahan');

  const cekOk = await callWorker(worker, env, '/api/order/cek-stok', 'POST', {
    kode_warung: KODE, source: 'katalog',
    items: [
      { menu_id: 'm_t3_porsi_sisa', nama: 'Puding', qty: 1 },
      { menu_id: 'm_t3_porsi', nama: 'Es Jeruk', qty: 2 },
    ],
  });
  assert.strictEqual(cekOk.status, 200);
  assert.strictEqual(cekOk.body.ok, true);

  // (k) Batal dari tunggu/baru mengembalikan stok; (l) Batal dari masak/siap/antar TIDAK mengembalikan stok & catat buang; selesai 409
  const ordBaru = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t3_batal_baru',
    data: { meja: 'M4', menu: 'Puding', menu_id: 'm_t3_porsi_sisa', qty: 1, harga: '8000', total: '8000', status: 'baru' },
  }, hKas);
  assert.strictEqual(ordBaru.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t3_porsi_sisa').stok, 2);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_t3_batal_baru', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hKas);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t3_porsi_sisa').stok, 3, 'Batal dari baru wajib kembalikan stok');

  for (const st of ['masak', 'siap', 'antar']) {
    const oid = `ord_t3_batal_${st}`;
    const mkRes = await callWorker(worker, env, '/api/order/create', 'POST', {
      kode_warung: KODE, rowId: oid,
      data: { meja: 'M5', menu: 'Es Jeruk', menu_id: 'm_t3_porsi', qty: 1, harga: '6000', total: '6000', status: 'baru' },
    }, hKas);
    assert.strictEqual(mkRes.status, 200);
    const steps = st === 'masak' ? ['masak'] : (st === 'siap' ? ['masak', 'siap'] : ['masak', 'siap', 'antar']);
    for (const sNext of steps) {
      const adv = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: oid, data: { status: sNext } }, hBos);
      assert.strictEqual(adv.status, 200);
    }
    const stokBefore = env.DB._tables.menus.find((m) => m.id === 'm_t3_porsi').stok;
    const upd = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: oid, data: { status: 'batal', sebab: 'Pelanggan batal' } }, hBos);
    assert.strictEqual(upd.status, 200);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t3_porsi').stok, stokBefore, `Batal dari ${st} tidak boleh kembalikan stok`);
    const lastMv = env.DB._tables.pergerakan_stok.slice(-1)[0];
    assert.strictEqual(lastMv.jenis, 'penyesuaian');
    assert.strictEqual(lastMv.ref_jenis, 'batal_buang');
    assert.strictEqual(lastMv.qty, 0);
  }
  await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'ord_t3_selesai',
    data: { meja: 'M6', menu: 'Es Jeruk', menu_id: 'm_t3_porsi', qty: 1, harga: '6000', total: '6000', status: 'selesai' },
  }, hKas);
  const btlSelesai = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ord_t3_selesai', data: { status: 'batal' } }, hBos);
  assert.strictEqual(btlSelesai.status, 409, 'Pesanan selesai tetap tidak bisa dibatalkan');

  // (m) schema.sql tanpa CHECK (stok >= 0) di menus maupun bahan, ada tampil_sisa_katalog
  const schemaSrc = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
  assert.ok(!/CHECK\s*\(\s*stok\s*>=\s*0\s*\)/i.test(schemaSrc), 'schema.sql tidak boleh lagi punya CHECK (stok >= 0)');
  assert.ok(schemaSrc.includes('tampil_sisa_katalog INTEGER NOT NULL DEFAULT 0'), 'schema.sql harus punya tampil_sisa_katalog');

  // (p) DB lama SQLite dengan CHECK (stok >= 0) berisi data -> migrasi salin-tabel menjaga data utuh & stok minus bisa disimpan
  const sq = new DatabaseSync(':memory:');
  sq.exec(`
    CREATE TABLE menus (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      nama TEXT NOT NULL,
      kategori TEXT DEFAULT '',
      harga REAL NOT NULL DEFAULT 0,
      modal REAL NOT NULL DEFAULT 0,
      stok INTEGER NOT NULL DEFAULT 0 CHECK (stok >= 0),
      ditandai_habis INTEGER NOT NULL DEFAULT 0,
      cara_stok TEXT NOT NULL DEFAULT 'porsi',
      tampil INTEGER NOT NULL DEFAULT 1,
      urutan INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT '',
      updated_at TEXT DEFAULT ''
    );
    CREATE INDEX idx_menus_kedai ON menus(kedai);
    INSERT INTO menus (id, kedai, nama, harga, modal, stok, cara_stok) VALUES ('m_old_1', 'KM-OLD', 'Nasi Goreng Lama', 15000, 7000, 5, 'porsi');
  `);
  assert.throws(() => sq.exec("UPDATE menus SET stok = -2 WHERE id = 'm_old_1'"), 'Sebelum migrasi CHECK stok >= 0 harus menolak minus');
  const sqEnv = {
    DB: {
      prepare(sql) {
        const makeBound = (params = []) => ({
          async all() { return { results: sq.prepare(sql).all(...params) }; },
          async first() { return sq.prepare(sql).get(...params) || null; },
          async run() { return sq.prepare(sql).run(...params); },
        });
        return {
          bind(...args) { return makeBound(args); },
          all() { return makeBound([]).all(); },
          first() { return makeBound([]).first(); },
          run() { return makeBound([]).run(); },
        };
      },
      async batch(stmts) {
        for (const s of stmts) await s.run();
      },
    },
  };
  const migRes = await ensureMenusAllowNegativeStok(sqEnv);
  assert.strictEqual(Boolean(migRes && migRes.migrated), true);
  const oldRow = sq.prepare("SELECT id, nama, harga, stok, tampil_sisa_katalog FROM menus WHERE id = 'm_old_1'").get();
  assert.strictEqual(oldRow.nama, 'Nasi Goreng Lama');
  assert.strictEqual(oldRow.harga, 15000);
  assert.strictEqual(oldRow.stok, 5);
  assert.strictEqual(oldRow.tampil_sisa_katalog, 0);
  sq.exec("UPDATE menus SET stok = -4 WHERE id = 'm_old_1'");
  assert.strictEqual(sq.prepare("SELECT stok FROM menus WHERE id = 'm_old_1'").get().stok, -4, 'Sesudah migrasi stok minus wajib bisa disimpan');
  assert.ok(sq.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_menus_kedai'").get(), 'idx_menus_kedai harus dibuat ulang');
  sq.close();

  // (n) Pemeriksaan UI: bos, kasir, pelayan, dapur, menu.html
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const pelayanJs = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');
  const dapurHtml = fs.readFileSync(path.join(ROOT, 'dapur.html'), 'utf8');
  const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');
  const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');
  const bosStokJs = fs.readFileSync(path.join(ROOT, 'bos-stok.js'), 'utf8');
  assert.ok(bosHtml.includes('id="wrapTampilSisaKatalog"') && bosHtml.includes('id="modalKurangBahanBos"'));
  assert.ok(bosStokJs.includes('betulkan_stok') && bosStokJs.includes('bukaSheetKurangBahan') && bosJs.includes('toggleTampilSisaKatalog'));
  assert.ok(bosJs.includes("val === 'porsi'"), 'Saklar tampil_sisa_katalog di bos.js harus khusus menu kira porsi');
  assert.ok(kasirJs.includes('konfirmasiStokKurangKasirSekali') && kasirJs.includes('_konfirmasiStokKurangKasir'));
  assert.ok(pelayanJs.includes('sisa <= 0') && pelayanJs.includes('item.qty > sisa'));
  assert.ok(dapurHtml.includes('id="modalKurangBahanDapur"') && dapurJs.includes('/api/bahan/kurang'));
  assert.ok(menuHtml.includes('/api/order/cek-stok') && menuHtml.includes('sesuaikanKeranjangTersediaQr') && menuHtml.includes('tinggal_sisa'));

  // (o) 19 kunci baru bahasa-core.js + lang-*.js ada di ms, id, en
  const langWrap = setupApiCtx({ tablesData: {} });
  loadScript(langWrap.ctx, 'bahasa-core.js');
  const tahap3Keys = [
    'peringatan_stok_kurang_lanjut', 'tombol_kurang_bahan', 'panel_kurang_bahan', 'jumlah_kurang',
    'kurang_bahan_berhasil', 'kurang_bahan_wajib_pos', 'alasan_rusak', 'alasan_tumpah',
    'alasan_makan_staf', 'alasan_lain_lain', 'betulkan_stok', 'selisih', 'buang',
    'pengesahan_stok', 'pesan_jumlah_tersedia', 'sesuaikan_tersedia', 'menu_dikeluarkan_habis',
    'tampilkan_sisa_katalog', 'tinggal_sisa',
  ];
  for (const lg of ['ms', 'id', 'en']) {
    for (const k of tahap3Keys) {
      assert.ok(langWrap.ctx.KAMUS_KASIRMUDAH && langWrap.ctx.KAMUS_KASIRMUDAH[lg] && langWrap.ctx.KAMUS_KASIRMUDAH[lg][k], `Kunci bahasa ${lg}.${k} wajib ada`);
    }
  }
}

async function testTahap4TukarCaraDanSemakPagi() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE_JKT = 'KM-T4JKT';
  const KODE_NY = 'KM-T4NY';
  const KODE_CLEAN = 'KM-T4CLN';
  const KODE_OTHER = 'KM-T4OTH';

  const makeMockDate = (fixedIso) => {
    const RealDate = Date;
    const fixedMs = new RealDate(fixedIso).getTime();
    class FakeDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(fixedMs);
        else super(...args);
      }
      static now() { return fixedMs; }
    }
    return { RealDate, FakeDate };
  };

  const withFixedTime = async (iso, fn) => {
    const { RealDate, FakeDate } = makeMockDate(iso);
    global.Date = FakeDate;
    try {
      return await fn();
    } finally {
      global.Date = RealDate;
    }
  };

  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_t4_jkt', kode_warung: KODE_JKT, email_pembeli: 'jkt@t4.test', nama_warung: 'Warung T4 JKT', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'ID', mata_uang: 'IDR' },
        { id: 'lic_t4_ny', kode_warung: KODE_NY, email_pembeli: 'ny@t4.test', nama_warung: 'Warung T4 NY', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'lic_t4_cln', kode_warung: KODE_CLEAN, email_pembeli: 'cln@t4.test', nama_warung: 'Warung T4 Bersih', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'lic_t4_oth', kode_warung: KODE_OTHER, email_pembeli: 'oth@t4.test', nama_warung: 'Warung T4 Lain', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      settings: [
        { id: 'set_tz_jkt', key: 'tz_' + KODE_JKT, value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
        { id: 'set_tz_ny', key: 'tz_' + KODE_NY, value: JSON.stringify({ tz: 'America/New_York' }) },
        { id: 'set_tz_cln', key: 'tz_' + KODE_CLEAN, value: JSON.stringify({ tz: 'Asia/Jakarta' }) },
      ],
      stafs: [
        { id: 'st_t4_kas', kedai: KODE_JKT, nama: 'Kasir T4', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_t4_pel', kedai: KODE_JKT, nama: 'Pelayan T4', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_t4_dap', kedai: KODE_JKT, nama: 'Chef T4', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur' },
      ],
      menus: [
        // Untuk uji (a),(b),(c),(d),(o),(p)
        { id: 'm_t4_porsi6', kedai: KODE_JKT, nama: 'Bakso Spesial', harga: 20000, modal: 10000, dapur: 'Dapur', stok: 6, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 1, ditandai_habis: 0, ditandai_habis_pada: '' },
        { id: 'm_t4_resep', kedai: KODE_JKT, nama: 'Mie Ayam', harga: 18000, modal: 9000, dapur: 'Dapur', stok: 0, diskon: 0, cara_stok: 'resep', tampil_sisa_katalog: 0, ditandai_habis: 0, ditandai_habis_pada: '' },
        { id: 'm_t4_atom', kedai: KODE_JKT, nama: 'Soto Atom', harga: 15000, modal: 7000, dapur: 'Dapur', stok: 4, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 1, ditandai_habis: 0, ditandai_habis_pada: '' },
        // Untuk uji semak pagi (e),(f),(g),(h),(i),(j),(l)
        { id: 'm_t4_habis_kmrn', kedai: KODE_JKT, nama: 'Rendang', harga: 30000, modal: 15000, dapur: 'Dapur', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 1, ditandai_habis_pada: '2026-12-19T10:00:00.000Z' },
        { id: 'm_t4_habis_kosong', kedai: KODE_JKT, nama: 'Gulai', harga: 28000, modal: 14000, dapur: 'Dapur', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 1, ditandai_habis_pada: '' },
        { id: 'm_t4_habis_hrini', kedai: KODE_JKT, nama: 'Sate', harga: 25000, modal: 12000, dapur: 'Dapur', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 1, ditandai_habis_pada: '2026-12-19T20:00:00.000Z' },
        { id: 'm_t4_sisa8', kedai: KODE_JKT, nama: 'Lemper', harga: 5000, modal: 2000, dapur: 'Bar', stok: 8, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 0, ditandai_habis_pada: '' },
        { id: 'm_t4_sisa5_jual', kedai: KODE_JKT, nama: 'Kroket', harga: 5000, modal: 2000, dapur: 'Bar', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 0, ditandai_habis_pada: '' },
        { id: 'm_t4_sisa5_betul', kedai: KODE_JKT, nama: 'Risoles', harga: 5000, modal: 2000, dapur: 'Bar', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 0, ditandai_habis_pada: '' },
        { id: 'm_t4_minus', kedai: KODE_JKT, nama: 'Es Teh', harga: 4000, modal: 1000, dapur: 'Bar', stok: -3, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 0, ditandai_habis_pada: '' },
        // Kedai NY untuk uji (q) zona waktu berbeda (ditandai 2026-12-19T12:00Z = 2026-12-19 di JKT & NY; dicek 2026-12-20T01:00Z = 2026-12-20 di JKT & 2026-12-19 di NY)
        { id: 'm_t4_ny_habis', kedai: KODE_NY, nama: 'Bagel', harga: 15000, modal: 6000, dapur: 'Dapur', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 1, ditandai_habis_pada: '2026-12-19T12:00:00.000Z' },
        // Kedai bersih untuk uji (k)
        { id: 'm_t4_cln_ok', kedai: KODE_CLEAN, nama: 'Kopi Tubruk', harga: 8000, modal: 3000, dapur: 'Bar', stok: 0, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 0, ditandai_habis: 0, ditandai_habis_pada: '' },
      ],
      bahan: [
        { id: 'b_t4_daging', kedai: KODE_JKT, nama: 'Daging Sapi', satuan: 'kilo', stok: 2, harga_beli: 100000 },
        { id: 'b_t4_mie', kedai: KODE_JKT, nama: 'Mie Basah', satuan: 'gram', stok: 1000, harga_beli: 15000 },
        { id: 'b_t4_min_bh', kedai: KODE_JKT, nama: 'Saus', satuan: 'liter', stok: -2.5, harga_beli: 20000 },
        { id: 'b_t4_other', kedai: KODE_OTHER, nama: 'Bahan Lain', satuan: 'gram', stok: 500, harga_beli: 10000 },
      ],
      rincian_menu: [
        { id: 'rm_t4_mie', kedai: KODE_JKT, menu_id: 'm_t4_resep', bahan_id: 'b_t4_mie', qty: 100, satuan: 'gram' },
      ],
      orders: [],
      pergerakan_stok: [],
      logs: [],
    },
  });

  const bosJkt = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_JKT, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.4.0.1' });
  const kasJkt = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_JKT, peran: 'kasir', pin: '2222' }, { 'cf-connecting-ip': '10.4.0.2' });
  const pelJkt = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_JKT, peran: 'pelayan', pin: '1111' }, { 'cf-connecting-ip': '10.4.0.3' });
  const dapJkt = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_JKT, peran: 'dapur', pin: '3333' }, { 'cf-connecting-ip': '10.4.0.4' });
  const bosNy = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_NY, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.4.0.5' });
  const bosCln = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE_CLEAN, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.4.0.6' });
  const hBos = { 'X-Shop-Token': bosJkt.body.token };
  const hKas = { 'X-Shop-Token': kasJkt.body.token };
  const hPel = { 'X-Shop-Token': pelJkt.body.token };
  const hDap = { 'X-Shop-Token': dapJkt.body.token };
  const hBosNy = { 'X-Shop-Token': bosNy.body.token };
  const hBosCln = { 'X-Shop-Token': bosCln.body.token };

  // Pastikan aturan Tahap 2 (/api/rincian/atur menolak menu kira porsi) TIDAK dilonggarkan
  const rAturPorsi = await callWorker(worker, env, '/api/rincian/atur', 'POST', {
    menu_id: 'm_t4_porsi6', rincian: [{ bahan_id: 'b_t4_daging', qty: 100, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(rAturPorsi.status, 400);

  // (a) Tukar porsi -> resep tanpa rincian ditolak
  const tukarNoRinc = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', {
    menu_id: 'm_t4_porsi6', cara_stok_baru: 'resep', rincian: [],
  }, hBos);
  assert.strictEqual(tukarNoRinc.status, 400);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_porsi6').cara_stok, 'porsi');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_porsi6').tampil_sisa_katalog, 1);

  // (o) Tukar porsi -> resep dengan rincian tidak valid di tengah daftar -> ditolak atomik, tidak tersimpan sebagian
  const tukarMidInvalid = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', {
    menu_id: 'm_t4_atom',
    cara_stok_baru: 'resep',
    rincian: [
      { bahan_id: 'b_t4_daging', qty: 100, satuan: 'gram' },
      { bahan_id: 'b_t4_mie', qty: 50, satuan: 'liter' }, // satuan tidak sekeluarga dengan gram
      { bahan_id: 'b_t4_other', qty: 10, satuan: 'gram' },
    ],
  }, hBos);
  assert.strictEqual(tukarMidInvalid.status, 400);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_atom').cara_stok, 'porsi');
  assert.strictEqual(env.DB._tables.rincian_menu.filter((r) => r.menu_id === 'm_t4_atom').length, 0);
  const tukarMidCross = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', {
    menu_id: 'm_t4_atom',
    cara_stok_baru: 'resep',
    rincian: [
      { bahan_id: 'b_t4_daging', qty: 100, satuan: 'gram' },
      { bahan_id: 'b_t4_other', qty: 10, satuan: 'gram' },
    ],
  }, hBos);
  assert.strictEqual(tukarMidCross.status, 403);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_atom').cara_stok, 'porsi');
  assert.strictEqual(env.DB._tables.rincian_menu.filter((r) => r.menu_id === 'm_t4_atom').length, 0);

  // (b) Tukar porsi -> resep pada menu stok porsi 6 & saklar sisa menyala
  const tukarB = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', {
    menu_id: 'm_t4_porsi6',
    cara_stok_baru: 'resep',
    rincian: [{ bahan_id: 'b_t4_daging', qty: 200, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(tukarB.status, 200);
  assert.strictEqual(tukarB.body.cara_stok, 'resep');
  assert.strictEqual(tukarB.body.tampil_sisa_katalog, 0);
  assert.strictEqual(tukarB.body.stok_diabaikan, 6);
  assert.strictEqual(tukarB.body.cukup_porsi, 10);
  const mPorsi6After = env.DB._tables.menus.find((m) => m.id === 'm_t4_porsi6');
  assert.strictEqual(mPorsi6After.cara_stok, 'resep');
  assert.strictEqual(mPorsi6After.tampil_sisa_katalog, 0);
  assert.strictEqual(mPorsi6After.stok, 6, 'Kolom menus.stok lama harus dibiarkan tidak berubah');

  // Pesanan baru mengurangi bahan, tidak mengurangi menus.stok (tetap 6)
  const ordB = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_JKT, rowId: 'ord_t4_b',
    data: { meja: 'M1', menu: 'Bakso Spesial', menu_id: 'm_t4_porsi6', qty: 2, harga: '20000', total: '40000' },
  }, hKas);
  assert.strictEqual(ordB.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t4_daging').stok, 1.6);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_porsi6').stok, 6);
  const listBosB = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE_JKT }, hBos);
  const rowBosB = listBosB.body.rows.find((m) => m.id === 'm_t4_porsi6');
  assert.strictEqual(rowBosB.stok, null, 'Stok porsi lama tidak tampil untuk menu resep bos');
  assert.strictEqual(rowBosB.cukup_porsi, 8);
  const listDapB = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE_JKT }, hDap);
  const rowDapB = listDapB.body.rows.find((m) => m.id === 'm_t4_porsi6');
  for (const k of ['stok', 'cukup_porsi', 'modal', 'cara_stok', 'tampil_sisa_katalog', 'ditandai_habis_pada', 'ditandai_habis_oleh']) {
    assert.strictEqual(k in rowDapB, false, 'Dapur menu resep tidak boleh menerima ' + k);
  }
  const listKatB = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE_JKT, source: 'katalog' });
  const rowKatB = listKatB.body.rows.find((m) => m.id === 'm_t4_porsi6');
  assert.strictEqual('stok' in rowKatB, false, 'Katalog menu resep tidak boleh memuat stok');
  assert.strictEqual('cukup_porsi' in rowKatB, false);
  assert.strictEqual('modal' in rowKatB, false);
  assert.strictEqual('cara_stok' in rowKatB, false);
  const psJualMenuB = env.DB._tables.pergerakan_stok.find((p) => p.ref_id === 'ord_t4_b' && !p.bahan_id);
  assert.ok(psJualMenuB && psJualMenuB.stok_sebelum === 10 && psJualMenuB.stok_sesudah === 8, 'pergerakan_stok menu resep mencatat porsi resep bukan menus.stok 6');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'TUKAR_CARA_STOK' && l.dari === 'porsi' && l.ke === 'resep' && l.oleh && l.created_at));

  // (c) Tukar resep -> porsi: negatif/kosong/desimal ditolak; stok awal 20 diterima, pesanan kurangi porsi & bahan tidak berubah
  assert.strictEqual((await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', { menu_id: 'm_t4_resep', cara_stok_baru: 'porsi', stok_awal: -1 }, hBos)).status, 400);
  assert.strictEqual((await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', { menu_id: 'm_t4_resep', cara_stok_baru: 'porsi', stok_awal: '' }, hBos)).status, 400);
  assert.strictEqual((await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', { menu_id: 'm_t4_resep', cara_stok_baru: 'porsi', stok_awal: 2.5 }, hBos)).status, 400);

  const tukarC = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', {
    menu_id: 'm_t4_resep', cara_stok_baru: 'porsi', stok_awal: 20,
  }, hBos);
  assert.strictEqual(tukarC.status, 200);
  assert.strictEqual(tukarC.body.cara_stok, 'porsi');
  assert.strictEqual(tukarC.body.stok_baru, 20);
  // PAKET-C: rincian lama Mie Ayam dihapus setelah tukar resep -> porsi
  assert.strictEqual(env.DB._tables.rincian_menu.filter((r) => r.menu_id === 'm_t4_resep').length, 0);

  const ordC = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE_JKT, rowId: 'ord_t4_c',
    data: { meja: 'M2', menu: 'Mie Ayam', menu_id: 'm_t4_resep', qty: 2, harga: '18000', total: '36000' },
  }, hKas);
  assert.strictEqual(ordC.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_resep').stok, 18);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t4_mie').stok, 1000, 'Bahan tidak boleh berkurang sesudah tukar ke porsi');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'TUKAR_CARA_STOK' && l.dari === 'resep' && l.ke === 'porsi' && l.oleh && l.created_at));

  // (p) Tukar balik resep -> porsi -> resep: rincian lama sudah terhapus, tukar balik dengan rincian baru berhasil
  const rOldList = await callWorker(worker, env, '/api/rincian/list', 'POST', { menu_id: 'm_t4_resep' }, hBos);
  assert.strictEqual(rOldList.status, 200);
  assert.strictEqual(rOldList.body.rows.length, 0);
  const tukarBalik = await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', {
    menu_id: 'm_t4_resep', cara_stok_baru: 'resep',
    rincian: [{ bahan_id: 'b_t4_mie', qty: 100, satuan: 'gram' }],
  }, hBos);
  assert.strictEqual(tukarBalik.status, 200);
  assert.strictEqual(tukarBalik.body.cara_stok, 'resep');
  assert.strictEqual(tukarBalik.body.cukup_porsi, 10);

  // (d) Tukar cara oleh kasir/pelayan/dapur ditolak 403
  for (const h of [hKas, hPel, hDap]) {
    assert.strictEqual((await callWorker(worker, env, '/api/menu/tukar-cara', 'POST', { menu_id: 'm_t4_atom', cara_stok_baru: 'resep', rincian: [{ bahan_id: 'b_t4_daging', qty: 100, satuan: 'gram' }] }, h)).status, 403);
  }

  // (m) Semak pagi ditolak untuk kasir, pelayan, dapur, dan katalog (tanpa sesi)
  for (const ep of ['/api/semak-pagi/cek', '/api/semak-pagi/simpan']) {
    for (const h of [hKas, hPel, hDap]) {
      assert.strictEqual((await callWorker(worker, env, ep, 'POST', { kode_warung: KODE_JKT }, h)).status, 403, ep + ' harus tolak non-bos');
    }
    assert.strictEqual((await callWorker(worker, env, ep, 'POST', { kode_warung: KODE_JKT, source: 'katalog' })).status, 401);
  }

  // (l) Ganti hari tanpa bos membuka dashboard -> tanda habis, sisa, dan minus tetap persis
  await withFixedTime('2026-12-20T01:00:00.000Z', async () => {
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_habis_kmrn').ditandai_habis, 1);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_sisa8').stok, 8);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_minus').stok, -3);
    assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t4_min_bh').stok, -2.5);

    // (e),(f),(g),(h),(i) Cek kandidat semak pagi di 2026-12-20 08:00 WIB (UTC+7)
    const cekJkt = await callWorker(worker, env, '/api/semak-pagi/cek', 'POST', { kode_warung: KODE_JKT }, hBos);
    assert.strictEqual(cekJkt.status, 200);
    assert.strictEqual(cekJkt.body.perlu_semak, true);
    assert.strictEqual(cekJkt.body.tanggal, '2026-12-20');
    const habisIds = cekJkt.body.habis_lama.map((x) => x.menu_id);
    assert.ok(habisIds.includes('m_t4_habis_kmrn'), '(e) habis kemarin wajib tampil');
    assert.ok(habisIds.includes('m_t4_habis_kosong'), 'ditandai_habis_pada kosong diperlakukan sebelum hari ini');
    assert.strictEqual(habisIds.includes('m_t4_habis_hrini'), false, '(f) 2026-12-19T20:00Z adalah 2026-12-20 03:00 WIB -> hari ini, tidak ditanya');
    const sisaIds = cekJkt.body.sisa_porsi.map((x) => x.menu_id);
    assert.ok(sisaIds.includes('m_t4_sisa8') && sisaIds.includes('m_t4_sisa5_jual') && sisaIds.includes('m_t4_sisa5_betul'));
    assert.ok(cekJkt.body.menu_minus.some((x) => x.menu_id === 'm_t4_minus' && x.stok === -3), '(i) menu minus tampil');
    assert.ok(cekJkt.body.bahan_minus.some((x) => x.bahan_id === 'b_t4_min_bh' && x.stok === -2.5), '(i) bahan minus tampil');

    // (q) Pada UTC instant yang sama (2026-12-20T01:00Z), NY masih 2026-12-19 -> m_t4_ny_habis (2026-12-19T12:00Z) adalah HARI INI di NY -> tidak perlu semak
    const cekNy = await callWorker(worker, env, '/api/semak-pagi/cek', 'POST', { kode_warung: KODE_NY }, hBosNy);
    assert.strictEqual(cekNy.status, 200);
    assert.strictEqual(cekNy.body.tanggal, '2026-12-19');
    assert.strictEqual(cekNy.body.perlu_semak, false);
    assert.strictEqual(cekNy.body.habis_lama.length, 0);

    // (j) Lewati -> tidak ada perubahan, tidak muncul lagi di hari sama
    const lewati = await callWorker(worker, env, '/api/semak-pagi/simpan', 'POST', { kode_warung: KODE_JKT, aksi: 'lewati' }, hBos);
    assert.strictEqual(lewati.status, 200);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_habis_kmrn').ditandai_habis, 1);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_sisa8').stok, 8);
    const cekLagi = await callWorker(worker, env, '/api/semak-pagi/cek', 'POST', { kode_warung: KODE_JKT }, hBos);
    assert.strictEqual(cekLagi.body.perlu_semak, false);
    assert.strictEqual(cekLagi.body.sudah_disemak, true);

    // (k) Hari baru bersih -> tidak tampil, ditandai sudah disemak otomatis_kosong
    const cekClean = await callWorker(worker, env, '/api/semak-pagi/cek', 'POST', { kode_warung: KODE_CLEAN }, hBosCln);
    assert.strictEqual(cekClean.status, 200);
    assert.strictEqual(cekClean.body.perlu_semak, false);
    assert.strictEqual(cekClean.body.otomatis_kosong, true);
    const markerCln = env.DB._tables.settings.find((s) => s.key === 'semak_pagi_' + KODE_CLEAN);
    assert.ok(markerCln && JSON.parse(markerCln.value).status === 'otomatis_kosong');
  });

  // (j) besok -> muncul lagi! lalu (e),(g),(h),(i) jalankan keputusan selesai
  await withFixedTime('2026-12-21T01:00:00.000Z', async () => {
    const cekBesok = await callWorker(worker, env, '/api/semak-pagi/cek', 'POST', { kode_warung: KODE_JKT }, hBos);
    assert.strictEqual(cekBesok.status, 200);
    assert.strictEqual(cekBesok.body.perlu_semak, true, '(j) sesudah lewati, besok wajib muncul lagi');
    assert.ok(cekBesok.body.habis_lama.some((x) => x.menu_id === 'm_t4_habis_hrini'), 'Yang kemarin hari ini kini ikut ditanya besok');

    // (q) Pada 2026-12-21T01:00Z, NY sudah 2026-12-20 -> kini m_t4_ny_habis (2026-12-19) jadi habis_lama di NY
    const cekNyBesok = await callWorker(worker, env, '/api/semak-pagi/cek', 'POST', { kode_warung: KODE_NY }, hBosNy);
    assert.strictEqual(cekNyBesok.body.tanggal, '2026-12-20');
    assert.strictEqual(cekNyBesok.body.perlu_semak, true);
    assert.ok(cekNyBesok.body.habis_lama.some((x) => x.menu_id === 'm_t4_ny_habis'));

    const simpan = await callWorker(worker, env, '/api/semak-pagi/simpan', 'POST', {
      kode_warung: KODE_JKT,
      aksi: 'selesai',
      keputusan_habis: [
        { menu_id: 'm_t4_habis_kmrn', pilih: 'buka' },
        { menu_id: 'm_t4_habis_kosong', pilih: 'tetap' },
      ],
      keputusan_sisa: [
        { menu_id: 'm_t4_sisa8', pilih: 'buang' },
        { menu_id: 'm_t4_sisa5_jual', pilih: 'jual' },
        { menu_id: 'm_t4_sisa5_betul', pilih: 'betulkan', stok_baru: 3 },
      ],
    }, hBos);
    assert.strictEqual(simpan.status, 200);

    // (e) buka lagi -> bisa dipesan di katalog
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_habis_kmrn').ditandai_habis, 0);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_habis_kosong').ditandai_habis, 1);
    const katE = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE_JKT, source: 'katalog' });
    assert.strictEqual(katE.body.rows.find((m) => m.id === 'm_t4_habis_kmrn').habis, false);

    // (g) buang jadi 0 + log buang pagi; masih bisa jual tetap 5
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_sisa8').stok, 0);
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_sisa5_jual').stok, 5);
    const psBuang = env.DB._tables.pergerakan_stok.find((p) => p.menu_id === 'm_t4_sisa8' && p.ref_jenis === 'buang_pagi');
    assert.ok(psBuang && psBuang.qty === -8 && psBuang.stok_sesudah === 0);
    assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BUANG_PAGI' && String(l.detail).includes('8')));

    // (h) betulkan isi 3 -> jadi 3 + selisih -2
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_sisa5_betul').stok, 3);
    const psBetul = env.DB._tables.pergerakan_stok.find((p) => p.menu_id === 'm_t4_sisa5_betul' && p.ref_jenis === 'selisih_fizikal');
    assert.ok(psBetul && psBetul.qty === -2 && psBetul.stok_sebelum === 5 && psBetul.stok_sesudah === 3);

    // (i) stok minus yang dibiarkan tetap minus
    assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_t4_minus').stok, -3);
    assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_t4_min_bh').stok, -2.5);
  });

  // Cek UI bos.html, bos.js, tidak bocor ke kasir/pelayan/menu/dapur, dan semua kunci bahasa Tahap 4 di ms/id/en
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  const pelayanJs = fs.readFileSync(path.join(ROOT, 'pelayan.js'), 'utf8');
  const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');
  const dapurHtml = fs.readFileSync(path.join(ROOT, 'dapur.html'), 'utf8');
  const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');
  const bosStokJs = fs.readFileSync(path.join(ROOT, 'bos-stok.js'), 'utf8');
  assert.ok(bosHtml.includes('id="modalTukarCaraStok"') && bosHtml.includes('id="modalSemakPagi"'));
  assert.ok(bosStokJs.includes('bukaModalTukarCara') && bosStokJs.includes('simpanTukarCara') && bosStokJs.includes('cekSemakPagiBos'));
  assert.ok(bosStokJs.includes('/api/rincian/list'), 'bukaModalTukarCara harus memuat rincian lama untuk pre-fill form');
  for (const [fn, src] of [['kasir.js', kasirJs], ['pelayan.js', pelayanJs], ['menu.html', menuHtml], ['dapur.html', dapurHtml], ['dapur.js', dapurJs]]) {
    assert.strictEqual(src.includes('semak-pagi') || src.includes('modalSemakPagi'), false, fn + ' tidak boleh mengandung semak pagi');
  }

  const langWrap = setupApiCtx({ tablesData: {} });
  loadScript(langWrap.ctx, 'bahasa-core.js');
  const tahap4Keys = [
    'tukar_cara_stok', 'pengesahan_tukar_ke_resep', 'pengesahan_tukar_ke_porsi',
    'isi_rincian_dulu', 'stok_porsi_awal', 'semak_pagi', 'buka_lagi', 'tetap_habis',
    'masih_bisa_jual', 'buang_sisa', 'lewati', 'stok_minus_peringatan',
  ];
  for (const lg of ['ms', 'id', 'en']) {
    for (const k of tahap4Keys) {
      assert.ok(langWrap.ctx.KAMUS_KASIRMUDAH && langWrap.ctx.KAMUS_KASIRMUDAH[lg] && langWrap.ctx.KAMUS_KASIRMUDAH[lg][k], `Kunci bahasa ${lg}.${k} wajib ada`);
    }
  }
}

async function testMaskingMenuPerPeran() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE = 'KM-MSK';
  const captured = [];
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lic_msk', kode_warung: KODE, email_pembeli: 'm@t.test', nama_warung: 'Warung Masking', tier: 'RM 99', paket: 'Bulanan', aktif: 1, katalog: 1, pin_bos: await hashPin('1234'), sampai_tanggal: '2099-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      stafs: [
        { id: 'st_mk', kedai: KODE, nama: 'Kasir M', peran: 'Kasir', pin: await hashPin('2222'), dapur: '' },
        { id: 'st_mp', kedai: KODE, nama: 'Pelayan M', peran: 'Pelayan', pin: await hashPin('1111'), dapur: '' },
        { id: 'st_md', kedai: KODE, nama: 'Chef M', peran: 'Dapur', pin: await hashPin('3333'), dapur: 'Dapur' },
      ],
      menus: [
        { id: 'm_msk_porsi_ok', kedai: KODE, nama: 'Puding Sisa', harga: 8000, modal: 3000, dapur: 'Bar', stok: 5, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 1, ditandai_habis: 0, ditandai_habis_pada: '', ditandai_habis_oleh: '' },
        { id: 'm_msk_porsi_min', kedai: KODE, nama: 'Es Teh Min', harga: 4000, modal: 1000, dapur: 'Bar', stok: -3, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 1, ditandai_habis: 0, ditandai_habis_pada: '', ditandai_habis_oleh: '' },
        { id: 'm_msk_swap', kedai: KODE, nama: 'Bakso Swap', harga: 20000, modal: 10000, dapur: 'Dapur', stok: 6, diskon: 0, cara_stok: 'porsi', tampil_sisa_katalog: 1, ditandai_habis: 0, ditandai_habis_pada: '2026-12-19T00:00:00.000Z', ditandai_habis_oleh: 'BOS' },
      ],
      bahan: [
        { id: 'b_msk_dg', kedai: KODE, nama: 'Daging', satuan: 'kilo', stok: 2, harga_beli: 100000 },
      ],
      rincian_menu: [],
      orders: [],
      pergerakan_stok: [],
      logs: [],
      settings: [],
    },
  });
  let phase = '';
  env.KEDAI_ROOM = {
    idFromName: (n) => n,
    get: () => ({
      fetch: async (url, init) => {
        const body = JSON.parse(init.body);
        captured.push({ phase, roles: body.roles, type: body.type, data: body.data });
        return new Response(JSON.stringify({ ok: true, seq: captured.length, sent: 1 }), { status: 200 });
      },
    }),
  };
  const call = async (ep, payload, headers = {}) => {
    const req = new Request('https://test.local' + ep, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    });
    const waits = [];
    const res = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return { status: res.status, body: await res.json() };
  };

  const hBos = { 'X-Shop-Token': (await call('/api/auth/login-pin', { kode_warung: KODE, peran: 'bos', pin: '1234' }, { 'cf-connecting-ip': '10.8.0.1' })).body.token };
  const hKas = { 'X-Shop-Token': (await call('/api/auth/login-pin', { kode_warung: KODE, peran: 'kasir', pin: '2222' }, { 'cf-connecting-ip': '10.8.0.2' })).body.token };
  const hPel = { 'X-Shop-Token': (await call('/api/auth/login-pin', { kode_warung: KODE, peran: 'pelayan', pin: '1111' }, { 'cf-connecting-ip': '10.8.0.3' })).body.token };
  const hDap = { 'X-Shop-Token': (await call('/api/auth/login-pin', { kode_warung: KODE, peran: 'dapur', pin: '3333' }, { 'cf-connecting-ip': '10.8.0.4' })).body.token };

  const dapurForbidden = ['stok', 'cukup_porsi', 'modal', 'cara_stok', 'tampil_sisa_katalog', 'ditandai_habis_pada', 'ditandai_habis_oleh'];
  const assertDapurClean = (obj, label) => {
    assert.ok(obj && obj.id && obj.nama && 'ditandai_habis' in obj, label + ' dapur wajib memuat id, nama, ditandai_habis');
    for (const k of dapurForbidden) assert.strictEqual(k in obj, false, label + ' dapur bocor field: ' + k);
  };
  const assertNoSharedMenuBroadcast = () => {
    for (const b of captured.filter((x) => x.type === 'menu_updated' || x.type === 'menu_created')) {
      assert.ok(b.roles.length < 4, 'Broadcast menu dilarang mengirim satu payload untuk semua 4 peran: ' + b.phase);
    }
  };

  // 1. Broadcast tukar cara porsi -> resep (stok lama 6, bahan 2 kg / 200 g = 10 porsi)
  phase = 'tukar_cara';
  assert.strictEqual((await call('/api/menu/tukar-cara', { menu_id: 'm_msk_swap', cara_stok_baru: 'resep', rincian: [{ bahan_id: 'b_msk_dg', qty: 200, satuan: 'gram' }] }, hBos)).status, 200);
  const tcBos = captured.find((b) => b.phase === 'tukar_cara' && b.roles.includes('bos')).data;
  const tcKp = captured.find((b) => b.phase === 'tukar_cara' && b.roles.includes('kasir')).data;
  const tcDap = captured.find((b) => b.phase === 'tukar_cara' && b.roles.includes('dapur')).data;
  assert.strictEqual(tcBos.modal, 20000);
  assert.strictEqual(tcBos.cara_stok, 'resep');
  assert.strictEqual(tcBos.stok, null);
  assert.strictEqual(tcBos.cukup_porsi, 10);
  assert.strictEqual('modal' in tcKp, false);
  assert.strictEqual(tcKp.cukup_porsi, 10);
  assertDapurClean(tcDap, 'tukar_cara');

  // 2. Broadcast bahan berubah (via /api/bahan/tambah +0.4 kg -> 12 porsi; dan via /api/order/create -2 porsi -> 10 porsi)
  phase = 'bahan_tambah';
  assert.strictEqual((await call('/api/bahan/tambah', { bahan_id: 'b_msk_dg', jumlah: 0.4, sebab: 'Restok' }, hBos)).status, 200);
  const btBos = captured.find((b) => b.phase === 'bahan_tambah' && b.roles.includes('bos')).data;
  const btKp = captured.find((b) => b.phase === 'bahan_tambah' && b.roles.includes('kasir')).data;
  const btDap = captured.find((b) => b.phase === 'bahan_tambah' && b.roles.includes('dapur')).data;
  assert.strictEqual(btBos.modal, 20000);
  assert.strictEqual(btBos.cara_stok, 'resep');
  assert.strictEqual(btBos.stok, null);
  assert.strictEqual(btBos.cukup_porsi, 12);
  assert.strictEqual('modal' in btKp, false);
  assert.strictEqual(btKp.cukup_porsi, 12);
  assertDapurClean(btDap, 'bahan_tambah');

  // 3. Menu porsi minus broadcast via /api/menu/habis (dapur toggle)
  phase = 'habis_dapur_porsi_min';
  const rHab = await call('/api/menu/habis', { kode_warung: KODE, menu_id: 'm_msk_porsi_min', habis: true }, hDap);
  assert.strictEqual(rHab.status, 200);
  assertDapurClean(rHab.body.row, 'resp /api/menu/habis dapur');
  const hbBos = captured.find((b) => b.phase === 'habis_dapur_porsi_min' && b.roles.includes('bos')).data;
  const hbKp = captured.find((b) => b.phase === 'habis_dapur_porsi_min' && b.roles.includes('kasir')).data;
  const hbDap = captured.find((b) => b.phase === 'habis_dapur_porsi_min' && b.roles.includes('dapur')).data;
  assert.strictEqual(hbBos.stok, -3);
  assert.strictEqual(hbBos.modal, 1000);
  assert.strictEqual(hbKp.stok, 0);
  assert.strictEqual('modal' in hbKp, false);
  assertDapurClean(hbDap, 'habis_dapur_porsi_min');

  // 4. Menu list untuk semua 5 peran
  const lBos = (await call('/api/menu/list', { kode_warung: KODE }, hBos)).body.rows;
  const lKas = (await call('/api/menu/list', { kode_warung: KODE }, hKas)).body.rows;
  const lPel = (await call('/api/menu/list', { kode_warung: KODE }, hPel)).body.rows;
  const lDap = (await call('/api/menu/list', { kode_warung: KODE }, hDap)).body.rows;
  const lKat = (await call('/api/menu/list', { kode_warung: KODE, source: 'katalog' })).body.rows;
  assert.strictEqual(lBos.find((m) => m.id === 'm_msk_porsi_min').stok, -3);
  assert.strictEqual(lBos.find((m) => m.id === 'm_msk_swap').stok, null);
  assert.strictEqual(lBos.find((m) => m.id === 'm_msk_swap').cukup_porsi, 12);
  for (const lst of [lKas, lPel]) {
    assert.strictEqual(lst.find((m) => m.id === 'm_msk_porsi_min').stok, 0);
    assert.strictEqual('modal' in lst.find((m) => m.id === 'm_msk_porsi_min'), false);
    assert.strictEqual('modal' in lst.find((m) => m.id === 'm_msk_swap'), false);
    assert.strictEqual(lst.find((m) => m.id === 'm_msk_swap').cukup_porsi, 12);
  }
  for (const m of lDap) assertDapurClean(m, '/api/menu/list dapur');
  assert.strictEqual(lKat.find((m) => m.id === 'm_msk_porsi_ok').stok, 5);
  assert.strictEqual('stok' in lKat.find((m) => m.id === 'm_msk_porsi_min'), false);
  assert.strictEqual('stok' in lKat.find((m) => m.id === 'm_msk_swap'), false);
  assert.strictEqual('modal' in lKat.find((m) => m.id === 'm_msk_swap'), false);
  assert.strictEqual('cara_stok' in lKat.find((m) => m.id === 'm_msk_swap'), false);

  assertNoSharedMenuBroadcast();
}

(async () => {
  await testPajakDanService();
  await testHargaDiskonDanSplitProportion();
  await testUangFormatting();
  await testApproveAddonDelta();
  await testOfflineIdempotency();
  await testTimezoneBoundary();
  await testNotaIndukDanSplitMetaG();
  await testAuditLogHematDanLockSelesaiDanArsip();
  await testCsvExportKonsistensi();
  await testSyncKonflikBackoffDanMutex();
  await testKeamananRateLimitDanBackupWorker();
  await testDashboardMultiWarungReadOnly();
  await testWorkerProxyDanKeamanan();
  await testOtpTokenIdDanResetPinLupa();
  await testLicenseProxyTanpaDirectAppwrite();
  await testBosDeviceQr();
  await testAlurPenuhL6L7L8L9();
  await testAdminMaxMasalah4();
  await testIdrMasalah6();
  await testOfflineIdUnikPruneDanCacheResilience();
  await testLicenseOfflineGuardDanDisplayOnly();
  await testDapurNoCachePolling5sBatalDanDeletedMenu();
  await testKasirPelayanVersiMenuStrukDanStatusBadge();
  await testBosOfflineRejectDanRedButtonError();
  await testCacheLapis2DanLapis3DanVersiMenuPerToko();
  await testServerSubscribeKedaiRoomLangkah2();
  await testClientSubscribeLangkah4();
  await testOfflineAntiDobelLangkah5();
  await testAuthScopedSession();
  await testBackupMaksimalD1R2();
  await testFondasiStokPutaran1();
  await testRuangStokPutaran2();
  await testBahanDanRincianPutaran3();
  await testMesinGrowPutaran4();
  await testMesinGrowSaranPutaran5();
  await testMesinGrowAiPutaran6();
  await testMesinGrowSelectPutaran7();
  await testKunciPaketModeAwalDanDemoGrow();
  await testPaket1PerbaikanListC();
  await testPromptA3RedaksiSecret();
  await testPromptCLaporanGabunganBos();
  await testBacaResiDanEndpointTes();
  await testAiResiOtomatisDanTelegramWebhook();
  await testTahap2SatuanDanKonversi();
  await testTahap3AturanStok();
  await testTahap4TukarCaraDanSemakPagi();
  await testMaskingMenuPerPeran();
async function testVerifikasiKatalogDanStok() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE = 'KM-VK-01';
  const pinHash = await hashPin('1111');
  const kasHash = await hashPin('2222');
  const pelHash = await hashPin('3333');
  const dapHash = await hashPin('4444');
  const broadcasts = [];

  const env = makeMockWorkerEnv({
    tables: {
      licenses: [{
        id: 'lic_vk', kode_warung: KODE, email_pembeli: 'vk@t.test', nama_warung: 'Kedai Verif', aktif: 1,
        sampai_tanggal: '2099-12-31', tier: 'pro', paket: 'Bulanan', status: 'aktif', katalog: 1, pin_bos: pinHash,
        negara: 'ID', mata_uang: 'IDR',
      }],
      stafs: [
        { id: 'st_vk_kas', kedai: KODE, nama: 'Kasir Ani', peran: 'Kasir', pin: kasHash, dapur: '' },
        { id: 'st_vk_pel', kedai: KODE, nama: 'Pelayan Budi', peran: 'Pelayan', pin: pelHash, dapur: '' },
        { id: 'st_vk_dap', kedai: KODE, nama: 'Koki Cici', peran: 'Dapur', pin: dapHash, dapur: 'Dapur Utama' },
      ],
      dapurs: [{ id: 'dp_vk', kedai: KODE, nama: 'Dapur Utama' }],
      mejas: [{ id: 'mj_vk1', kedai: KODE, nama: 'M1' }, { id: 'mj_vk2', kedai: KODE, nama: 'M2' }],
      menus: [
        { id: 'm_vk_porsi', kedai: KODE, nama: 'Teh Tarik', harga: 5000, modal: 2000, dapur: 'Dapur Utama', stok: 5, diskon: 0, cara_stok: 'porsi', ditandai_habis: 0, tampil_sisa_katalog: 1 },
        { id: 'm_vk_porsi2', kedai: KODE, nama: 'Kopi O', harga: 4000, modal: 1500, dapur: 'Dapur Utama', stok: 1, diskon: 0, cara_stok: 'porsi', ditandai_habis: 0, tampil_sisa_katalog: 0 },
        { id: 'm_vk_habis', kedai: KODE, nama: 'Roti Bakar', harga: 8000, modal: 3000, dapur: 'Dapur Utama', stok: 10, diskon: 0, cara_stok: 'porsi', ditandai_habis: 1, tampil_sisa_katalog: 0 },
        { id: 'm_vk_resepA', kedai: KODE, nama: 'Nasi Ayam', harga: 15000, modal: 7000, dapur: 'Dapur Utama', stok: 99, diskon: 0, cara_stok: 'resep', ditandai_habis: 0, tampil_sisa_katalog: 0 },
        { id: 'm_vk_resepB', kedai: KODE, nama: 'Mie Ayam', harga: 14000, modal: 6500, dapur: 'Dapur Utama', stok: 99, diskon: 0, cara_stok: 'resep', ditandai_habis: 0, tampil_sisa_katalog: 0 },
      ],
      bahan: [
        { id: 'b_vk_ayam', kedai: KODE, nama: 'Ayam Suwir', satuan: 'gram', stok: 300, harga_beli: 100 },
      ],
      rincian_menu: [
        { id: 'rm_vk_a', kedai: KODE, menu_id: 'm_vk_resepA', bahan_id: 'b_vk_ayam', qty: 200, satuan: 'gram' },
        { id: 'rm_vk_b', kedai: KODE, menu_id: 'm_vk_resepB', bahan_id: 'b_vk_ayam', qty: 200, satuan: 'gram' },
      ],
      orders: [],
      pergerakan_stok: [],
      logs: [],
      settings: [],
    },
  });
  env.PAYMENT_WEBHOOK_SECRET = 'wh_vk_secret';
  env.KEDAI_ROOM = {
    idFromName: (name) => name,
    get: (name) => ({
      fetch: async (_url, init) => {
        const body = JSON.parse(init && init.body ? init.body : '{}');
        broadcasts.push({ room: name, ...body });
        return new Response(JSON.stringify({ ok: true, seq: broadcasts.length, sent: 1 }), { status: 200 });
      },
    }),
  };

  const call = async (ep, payload, headers = {}) => {
    const req = new Request('https://test.local' + ep, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    });
    const waits = [];
    const res = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return { status: res.status, body: await res.json() };
  };
  const callW = (w, e, ep, _m, payload, headers = {}) => call(ep, payload, headers);

  const login = async (peran, pin) => {
    const r = await call('/api/auth/login-pin', { kode_warung: KODE, peran, pin });
    assert.strictEqual(r.status, 200, `Login ${peran} gagal: ${JSON.stringify(r.body)}`);
    return { 'X-Shop-Token': r.body.token };
  };
  const hBos = await login('bos', '1111');
  const hKas = await login('kasir', '2222');
  const hPel = await login('pelayan', '3333');
  const hDap = await login('dapur', '4444');
  assert.ok(hDap['X-Shop-Token']);
  void callW;

  // (a) Katalog order porsi -> masuk tunggu, stok TIDAK bergerak, tidak ada pergerakan_stok
  const psStartA = env.DB._tables.pergerakan_stok.length;
  const oKatPorsi = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'vk_ord_porsi',
    data: { meja: 'M1', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 2, harga: '5000', total: '10000' },
  });
  assert.strictEqual(oKatPorsi.status, 200);
  assert.strictEqual(oKatPorsi.body.row.status, 'tunggu');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 5, '(a) Stok porsi tidak boleh berkurang saat tunggu');
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psStartA, '(a) Tidak boleh ada pergerakan_stok saat tunggu');

  // (b) Katalog order resep -> masuk tunggu, bahan TIDAK bergerak, tidak ada pergerakan_stok
  const oKatResep = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'vk_ord_resep',
    data: { meja: 'M1', menu: 'Nasi Ayam', menu_id: 'm_vk_resepA', qty: 1, harga: '15000', total: '15000' },
  });
  assert.strictEqual(oKatResep.status, 200);
  assert.strictEqual(oKatResep.body.row.status, 'tunggu');
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_vk_ayam').stok, 300, '(b) Bahan tidak boleh berkurang saat tunggu');
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psStartA, '(b) Tidak boleh ada pergerakan_stok resep saat tunggu');

  // (c) Cek-awal katalog & create katalog tetap menolak melebihi stok
  const cekOver = await callWorker(worker, env, '/api/order/cek-stok', 'POST', {
    kode_warung: KODE, source: 'katalog',
    items: [{ menu_id: 'm_vk_porsi', nama: 'Teh Tarik', qty: 6 }],
  });
  assert.strictEqual(cekOver.status, 400, '(c) cek-stok harus tolak qty > stok');
  assert.strictEqual(cekOver.body.insufficientStock, true);
  const createOver = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'vk_ord_over',
    data: { meja: 'M1', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 6 },
  });
  assert.strictEqual(createOver.status, 400, '(c) create katalog harus tolak qty > stok');

  // (d) & (l) Verifikasi tunggu -> baru (cukup stok): memotong stok, catat log & broadcast termasking
  broadcasts.length = 0;
  const verPorsi = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_porsi', data: { status: 'baru', pelayan: 'Pelayan Budi' },
  }, hPel);
  assert.strictEqual(verPorsi.status, 200);
  assert.strictEqual(verPorsi.body.row.status, 'baru');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 3, '(d) Verifikasi porsi memotong 5->3');
  const logVerP = env.DB._tables.logs.find((l) => l.aksi === 'VERIFIKASI_ORDER' && l.detail.includes('Teh Tarik'));
  assert.ok(logVerP && /Pelayan Budi|pelayan/i.test(logVerP.oleh), '(d) Log verifikasi wajib memuat pengubah');

  // Broadcast dapur tidak boleh memuat stok, cukup_porsi, modal, cara_stok
  const dapBc = broadcasts.filter((b) => b.type === 'menu_updated' && Array.isArray(b.roles) && b.roles.includes('dapur'));
  assert.ok(dapBc.length > 0, '(l) Broadcast menu_updated untuk dapur harus terkirim');
  for (const b of dapBc) {
    for (const forbidden of ['stok', 'cukup_porsi', 'modal', 'cara_stok', 'tampil_sisa_katalog']) {
      assert.strictEqual(Object.prototype.hasOwnProperty.call(b.data, forbidden), false, `(l) Dapur tidak boleh terima ${forbidden}`);
    }
  }
  // Broadcast bos/kasir/pelayan/dapur terkirim dengan masking per peran
  const bosBc = broadcasts.filter((b) => b.type === 'menu_updated' && Array.isArray(b.roles) && b.roles.includes('bos') && b.data.id === 'm_vk_porsi');
  const kpBc = broadcasts.filter((b) => b.type === 'menu_updated' && Array.isArray(b.roles) && b.roles.includes('kasir') && b.roles.includes('pelayan') && b.data.id === 'm_vk_porsi');
  assert.ok(bosBc.length > 0 && bosBc[0].data.stok === 3, '(l) Bos menerima stok 3 via broadcast');
  assert.ok(kpBc.length > 0 && kpBc[0].data.stok === 3 && !('modal' in kpBc[0].data), '(l) Kasir/pelayan menerima stok 3 tanpa modal');
  // Katalog menerima sisa positif lewat /api/menu/list (katalog tidak pakai WS)
  const katListL = await callWorker(worker, env, '/api/menu/list', 'POST', { kode_warung: KODE, source: 'katalog' });
  assert.strictEqual(katListL.status, 200);
  assert.strictEqual(katListL.body.rows.find((m) => m.id === 'm_vk_porsi').stok, 3, '(l) Katalog saklar menyala menerima sisa positif');
  assert.strictEqual('stok' in katListL.body.rows.find((m) => m.id === 'm_vk_resepA'), false, '(l) Katalog tidak pernah terima stok menu resep');

  const verResep = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_resep', data: { status: 'baru', pelayan: 'Pelayan Budi' },
  }, hPel);
  assert.strictEqual(verResep.status, 200);
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_vk_ayam').stok, 100, '(d) Verifikasi resep memotong 300->100');

  // (j) Verifikasi dua kali pesanan yang sama -> yang kedua tidak memotong stok lagi
  const verPorsiDup = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_porsi', data: { status: 'baru', pelayan: 'Pelayan Budi' },
  }, hPel);
  assert.strictEqual(verPorsiDup.status, 200);
  assert.strictEqual(verPorsiDup.body.alreadyVerified, true);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 3, '(j) Verifikasi kedua tidak boleh memotong stok lagi');

  // (e) Pelayan verifikasi saat stok kurang -> ditolak 400, tetap tunggu, stok tidak bergerak
  const oKurang = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'vk_ord_kurang',
    data: { meja: 'M1', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 3 },
  });
  assert.strictEqual(oKurang.status, 200);
  // Kurangi stok secara langsung lewat kasir (lahir 'baru') agar pesanan tunggu jadi kurang stok
  const oDirect = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'vk_ord_direct',
    data: { meja: 'M2', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 2, status: 'baru' },
  }, hKas);
  assert.strictEqual(oDirect.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 1, '(k) Order langsung kasir memotong stok 3->1');

  const pelFail = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_kurang', data: { status: 'baru', pelayan: 'Pelayan Budi' },
  }, hPel);
  assert.strictEqual(pelFail.status, 400, '(e) Pelayan wajib ditolak saat stok kurang');
  assert.ok(pelFail.body.error.includes('Teh Tarik'), '(e) Pesan error wajib menyebut menu');
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_ord_kurang').status, 'tunggu');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 1);

  // (f) Kasir verifikasi saat stok kurang: tanpa paksa -> 409 needConfirm; dengan paksa -> boleh minus & tercatat log paksa
  const kasWarn = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_kurang', data: { status: 'baru', kasir: 'Kasir Ani' },
  }, hKas);
  assert.strictEqual(kasWarn.status, 409, '(f) Kasir tanpa paksa wajib dapat peringatan 409');
  assert.strictEqual(kasWarn.body.needConfirm, true);
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_ord_kurang').status, 'tunggu');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 1);

  const kasPaksa = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_kurang', paksa: true, data: { status: 'baru', kasir: 'Kasir Ani' },
  }, hKas);
  assert.strictEqual(kasPaksa.status, 200, '(f) Kasir dengan paksa boleh lanjut');
  assert.strictEqual(kasPaksa.body.paksa, true);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, -2, '(f) Stok boleh minus 1-3=-2');
  const logPaksa = env.DB._tables.logs.find((l) => l.aksi === 'VERIFIKASI_PAKSA' && l.detail.includes('minus') && l.detail.includes('Teh Tarik'));
  assert.ok(logPaksa, '(f) Verifikasi paksa minus wajib tercatat di logs');

  // (g) Menu ditandai habis manual saat verifikasi: pelayan, kasir, maupun bos DITOLAK bahkan dengan paksa: true
  env.DB._tables.orders.push({
    id: 'vk_ord_habis', kedai: KODE, meja: 'M1', menu: 'Roti Bakar', menu_id: 'm_vk_habis',
    qty: 1, status: 'tunggu', harga: '8000', total: '8000', items: '{"g":"G-HABIS"}',
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  const pelHabis = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_habis', data: { status: 'baru', pelayan: 'Pelayan Budi' },
  }, hPel);
  assert.strictEqual(pelHabis.status, 400, '(g) Pelayan wajib ditolak untuk menu ditandai habis');
  assert.strictEqual(pelHabis.body.markedSoldOut, true);
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_ord_habis').status, 'tunggu');

  const kasPaksaHabis = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_habis', paksa: true, data: { status: 'baru', kasir: 'Kasir Ani' },
  }, hKas);
  assert.strictEqual(kasPaksaHabis.status, 400, '(g) Kasir tidak boleh memaksa menu ditandai habis manual');
  assert.strictEqual(kasPaksaHabis.body.markedSoldOut, true);
  assert.strictEqual(kasPaksaHabis.body.needConfirm, false);
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_ord_habis').status, 'tunggu');

  const bosWarnHabis = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_habis', data: { status: 'baru' },
  }, hBos);
  assert.strictEqual(bosWarnHabis.status, 400, '(g) Bos wajib ditolak untuk menu ditandai habis manual');
  assert.strictEqual(bosWarnHabis.body.markedSoldOut, true);
  assert.strictEqual(bosWarnHabis.body.needConfirm, false);
  const bosPaksaHabis = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_habis', paksa: true, data: { status: 'baru' },
  }, hBos);
  assert.strictEqual(bosPaksaHabis.status, 400, '(g) Bos dengan paksa: true tetap tidak boleh memaksa ditandai_habis');
  assert.strictEqual(bosPaksaHabis.body.markedSoldOut, true);
  assert.strictEqual(bosPaksaHabis.body.needConfirm, false);
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_ord_habis').status, 'tunggu');
  const logHabis = env.DB._tables.logs.find((l) => l.aksi === 'VERIFIKASI_PAKSA' && l.detail.includes('ditandai_habis') && l.detail.includes('Roti Bakar'));
  assert.strictEqual(logHabis, undefined, '(g) Tidak boleh ada VERIFIKASI_PAKSA untuk menu ditandai_habis manual');

  // (h) Tolak pesanan tunggu -> batal: tidak ada gerakan stok, tidak ada retur
  env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok = 5;
  const oTolak = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'vk_ord_tolak',
    data: { meja: 'M1', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 2 },
  });
  assert.strictEqual(oTolak.status, 200);
  const psBeforeTolak = env.DB._tables.pergerakan_stok.length;
  const tolakRes = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE, id: 'vk_ord_tolak', data: { status: 'batal', sebab: 'Pelanggan batal' },
  }, hPel);
  assert.strictEqual(tolakRes.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 5, '(h) Tolak tunggu tidak boleh mengubah stok');
  assert.strictEqual(env.DB._tables.pergerakan_stok.length, psBeforeTolak, '(h) Tolak tunggu tidak boleh menambah pergerakan_stok/retur');

  // (i) Batal dari baru -> stok kembali; batal dari masak -> tidak kembali & catat buang
  const oBaruBtl = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'vk_ord_barubtl',
    data: { meja: 'M1', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 1, status: 'baru' },
  }, hKas);
  assert.strictEqual(oBaruBtl.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 4);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'vk_ord_barubtl', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hKas);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 5, '(i) Batal dari baru mengembalikan stok');

  const oMasakBtl = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, rowId: 'vk_ord_masakbtl',
    data: { meja: 'M1', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 1, status: 'baru' },
  }, hKas);
  assert.strictEqual(oMasakBtl.status, 200);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'vk_ord_masakbtl', data: { status: 'masak' } }, hDap);
  await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'vk_ord_masakbtl', data: { status: 'batal', sebab: 'Pelanggan batal' } }, hBos);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 4, '(i) Batal dari masak tidak mengembalikan stok');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'BATAL_BUANG' && l.detail.includes('Teh Tarik')), '(i) Batal dari masak wajib catat BATAL_BUANG');

  // (n) Webhook pembayaran mempromosikan tunggu -> baru: stok terpotong sekali, retry tidak memotong lagi
  const oWh = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE, source: 'katalog', rowId: 'vk_ord_wh',
    data: { meja: 'M2', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 2 },
  });
  assert.strictEqual(oWh.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 4);
  const wh1 = await callWorker(worker, env, '/api/webhook/payment', 'POST', { orderIds: ['vk_ord_wh'], status_pembayaran: 'paid' }, { 'X-Webhook-Secret': 'wh_vk_secret' });
  assert.strictEqual(wh1.status, 200);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 2, '(n) Webhook memotong stok saat tunggu->baru');
  const wh2 = await callWorker(worker, env, '/api/webhook/payment', 'POST', { orderIds: ['vk_ord_wh'], status_pembayaran: 'paid' }, { 'X-Webhook-Secret': 'wh_vk_secret' });
  assert.strictEqual(wh2.status, 200);
  assert.strictEqual(wh2.body.promotedCount, 0);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 2, '(n) Retry webhook tidak memotong ulang');

  // (o) Grup 3 item, item ketiga stok kurang -> pelayan verifikasi grup DITOLAK atomik, kasir paksa -> ketiganya baru
  env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok = 5;
  env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi2').stok = 1;
  const gO = 'G-TEST-O';
  const nowIso = new Date().toISOString();
  env.DB._tables.orders.push(
    { id: 'vk_go_1', kedai: KODE, meja: 'M2', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 1, status: 'tunggu', harga: '5000', total: '5000', items: JSON.stringify({ g: gO }), created_at: nowIso, updated_at: nowIso },
    { id: 'vk_go_2', kedai: KODE, meja: 'M2', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 1, status: 'tunggu', harga: '5000', total: '5000', items: JSON.stringify({ g: gO }), created_at: nowIso, updated_at: nowIso },
    { id: 'vk_go_3', kedai: KODE, meja: 'M2', menu: 'Kopi O', menu_id: 'm_vk_porsi2', qty: 3, status: 'tunggu', harga: '4000', total: '12000', items: JSON.stringify({ g: gO }), created_at: nowIso, updated_at: nowIso }
  );
  const pelGrpO = await callWorker(worker, env, '/api/order/verifikasi-grup', 'POST', {
    kode_warung: KODE, meja: 'M2', grup: gO, pelayan: 'Pelayan Budi',
  }, hPel);
  assert.strictEqual(pelGrpO.status, 400, '(o) Pelayan verifikasi grup wajib ditolak');
  assert.ok(pelGrpO.body.error.includes('Kopi O'), '(o) Error harus menyebut Kopi O');
  assert.ok(['vk_go_1', 'vk_go_2', 'vk_go_3'].every((id) => env.DB._tables.orders.find((o) => o.id === id).status === 'tunggu'), '(o) Ketiga item wajib tetap tunggu');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 5, '(o) Stok Teh Tarik tidak boleh bergerak');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi2').stok, 1, '(o) Stok Kopi O tidak boleh bergerak');

  const kasGrpOWarn = await callWorker(worker, env, '/api/order/verifikasi-grup', 'POST', {
    kode_warung: KODE, meja: 'M2', grup: gO, kasir: 'Kasir Ani',
  }, hKas);
  assert.strictEqual(kasGrpOWarn.status, 409);
  assert.strictEqual(kasGrpOWarn.body.needConfirm, true);

  const kasGrpOPaksa = await callWorker(worker, env, '/api/order/verifikasi-grup', 'POST', {
    kode_warung: KODE, meja: 'M2', grup: gO, paksa: true, kasir: 'Kasir Ani',
  }, hKas);
  assert.strictEqual(kasGrpOPaksa.status, 200, '(o) Kasir paksa grup harus berhasil');
  assert.ok(['vk_go_1', 'vk_go_2', 'vk_go_3'].every((id) => env.DB._tables.orders.find((o) => o.id === id).status === 'baru'), '(o) Ketiganya harus baru');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 3, '(o) Teh Tarik terpotong 5-2=3');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi2').stok, -2, '(o) Kopi O terpotong 1-3=-2');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'VERIFIKASI_PAKSA' && l.detail.includes(gO)), '(o/q) Log paksa grup wajib tercatat');

  // Double verify group -> idempotent
  const kasGrpODup = await callWorker(worker, env, '/api/order/verifikasi-grup', 'POST', {
    kode_warung: KODE, order_ids: ['vk_go_1', 'vk_go_2', 'vk_go_3'], paksa: true, kasir: 'Kasir Ani',
  }, hKas);
  assert.strictEqual(kasGrpODup.status, 200);
  assert.strictEqual(kasGrpODup.body.alreadyVerified, true);
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi').stok, 3);

  // (p) Grup 2 menu berbagi bahan (kunci lunak kira resep): bahan 250g < butuh 400g -> verifikasi grup pelayan tetap diterima, stok tercatat -150
  env.DB._tables.bahan.find((b) => b.id === 'b_vk_ayam').stok = 250; // masing-masing butuh 200g -> total 400g > 250g
  const gP = 'G-TEST-P';
  env.DB._tables.orders.push(
    { id: 'vk_gp_1', kedai: KODE, meja: 'M1', menu: 'Nasi Ayam', menu_id: 'm_vk_resepA', qty: 1, status: 'tunggu', harga: '15000', total: '15000', items: JSON.stringify({ g: gP }), created_at: nowIso, updated_at: nowIso },
    { id: 'vk_gp_2', kedai: KODE, meja: 'M1', menu: 'Mie Ayam', menu_id: 'm_vk_resepB', qty: 1, status: 'tunggu', harga: '14000', total: '14000', items: JSON.stringify({ g: gP }), created_at: nowIso, updated_at: nowIso }
  );
  const pelGrpP = await callWorker(worker, env, '/api/order/verifikasi-grup', 'POST', {
    kode_warung: KODE, meja: 'M1', grup: gP, pelayan: 'Pelayan Budi',
  }, hPel);
  assert.strictEqual(pelGrpP.status, 200, '(p) Grup bahan berbagi kurang tetap diterima oleh kunci lunak kira resep');
  assert.ok(['vk_gp_1', 'vk_gp_2'].every((id) => env.DB._tables.orders.find((o) => o.id === id).status === 'baru'), '(p) Kedua menu naik ke baru');
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_vk_ayam').stok, -150, '(p) Bahan tercatat minus apa adanya (250-400=-150)');

  // Batal kedua pesanan baru dari minus -> mengembalikan tepat ke 250
  for (const oid of ['vk_gp_1', 'vk_gp_2']) {
    const btlP = await callWorker(worker, env, '/api/order/update', 'POST', {
      kode_warung: KODE, id: oid, data: { status: 'batal', sebab: 'Pelanggan batal' },
    }, hKas);
    assert.strictEqual(btlP.status, 200);
  }
  assert.ok(['vk_gp_1', 'vk_gp_2'].every((id) => env.DB._tables.orders.find((o) => o.id === id).status === 'batal'));
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_vk_ayam').stok, 250, '(p) Retur batal dari minus mengembalikan persis ke 250');

  // Tolak grup tunggu terpisah sekaligus
  const gPTolak = 'G-TEST-P-TOLAK';
  env.DB._tables.orders.push(
    { id: 'vk_gpt_1', kedai: KODE, meja: 'M1', menu: 'Nasi Ayam', menu_id: 'm_vk_resepA', qty: 1, status: 'tunggu', harga: '15000', total: '15000', items: JSON.stringify({ g: gPTolak }), created_at: nowIso, updated_at: nowIso },
    { id: 'vk_gpt_2', kedai: KODE, meja: 'M1', menu: 'Mie Ayam', menu_id: 'm_vk_resepB', qty: 1, status: 'tunggu', harga: '14000', total: '14000', items: JSON.stringify({ g: gPTolak }), created_at: nowIso, updated_at: nowIso }
  );
  const tolakGrpP = await callWorker(worker, env, '/api/order/tolak-grup', 'POST', {
    kode_warung: KODE, meja: 'M1', grup: gPTolak, kasir: 'Kasir Ani', sebab: 'Pelanggan batal',
  }, hKas);
  assert.strictEqual(tolakGrpP.status, 200);
  assert.strictEqual(tolakGrpP.body.rejectedIds.length, 2);
  assert.ok(['vk_gpt_1', 'vk_gpt_2'].every((id) => env.DB._tables.orders.find((o) => o.id === id).status === 'batal'));
  assert.strictEqual(env.DB._tables.bahan.find((b) => b.id === 'b_vk_ayam').stok, 250);

  // (m) bahasa-core.js + lang-*.js memuat istilah baru di ms, id, en sekaligus
  const bahSrc = ['bahasa-core.js', 'lang-ms.js', 'lang-id.js', 'lang-en.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  for (const key of ['verifikasi_stok_kurang', 'verifikasi_tetap_menunggu', 'verifikasi_paksa_konfirmasi', 'verifikasi_dibatalkan_paksa', 'terima_grup', 'tolak_grup', 'nota_grup_tunggu', 'verifikasi_ditandai_habis']) {
    const count = (bahSrc.match(new RegExp(`\\b${key}\\s*:`, 'g')) || []).length;
    assert.strictEqual(count, 3, `(m) Key ${key} wajib ada di ms, id, dan en`);
  }

  // (q) UI daftar tunggu di kasir.js + alur paksa confirm sekali + tolak
  const kasWrap = setupApiCtx({ tablesData: {} });
  const kasEls = {};
  kasWrap.ctx.localStorage.setItem('bahasa_hp', 'id');
  const kasPanel = {
    firstChild: null,
    children: [],
    insertBefore(el) { this.children.unshift(el); this.firstChild = el; kasEls[el.id] = el; },
    appendChild(el) { this.children.push(el); kasEls[el.id] = el; },
  };
  kasEls.panelKasirBayar = kasPanel;
  const origGetById = kasWrap.ctx.document.getElementById;
  kasWrap.ctx.document.getElementById = (id) => kasEls[id] || (origGetById ? origGetById(id) : null);
  kasWrap.ctx.document.createElement = (tag) => ({
    tagName: tag.toUpperCase(), id: '', className: '', style: {}, innerHTML: '', textContent: '',
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, f) { if (f === undefined) { this._set.has(c) ? this._set.delete(c) : this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
  });
  let confirmCalls = 0;
  kasWrap.ctx.confirm = () => { confirmCalls++; return true; };
  loadScript(kasWrap.ctx, 'license.js');
  loadScript(kasWrap.ctx, 'bahasa-core.js');
  loadScript(kasWrap.ctx, 'offline.js');
  kasWrap.ctx.setKodeWarung(KODE);
  seedShopTokens(kasWrap.ctx, KODE);
  loadBootedModule(kasWrap.ctx, 'kasir.js');
  // Hubungkan apiPost kasir ke worker langsung
  const apiCalls = [];
  kasWrap.ctx.apiPost = async (urlPath, body) => {
    apiCalls.push({ urlPath, body });
    const res = await call(urlPath, body, hKas);
    if (res.status < 200 || res.status >= 300 || (res.body && res.body.ok === false)) {
      const err = new Error(res.body && res.body.error || ('HTTP ' + res.status));
      err.status = res.status;
      err.data = res.body;
      throw err;
    }
    return res.body;
  };
  kasWrap.ctx.loadAll = async () => {};
  const listPendingEl = { innerHTML: '' };
  const badgePendingEl = { textContent: '' };
  kasEls.listPendingQrKasir = listPendingEl;
  kasEls.badgePendingQrKasir = badgePendingEl;
  env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi2').stok = 0;
  env.DB._tables.orders.push({
    id: 'vk_kas_ui_1', kedai: KODE, meja: 'M1', menu: 'Kopi O', menu_id: 'm_vk_porsi2',
    qty: 2, status: 'tunggu', harga: '4000', total: '8000', items: '{"g":"G-KAS-UI"}',
    created_at: nowIso, updated_at: nowIso,
  });
  vm.runInContext(`
    stafKasirDipilih = 'Kasir Ani';
    db.orders = [{ id: 'vk_kas_ui_1', meja: 'M1', menu: 'Kopi O', menu_id: 'm_vk_porsi2', qty: 2, status: 'tunggu', harga: 4000, total: 8000, grup: 'G-KAS-UI', tipe: 'dine', pelayan: 'QR' }];
    renderPendingQrKasir();
  `, kasWrap.ctx);
  assert.ok(listPendingEl.innerHTML.includes('G-KAS-UI') && listPendingEl.innerHTML.includes('Kopi O'), '(q) Daftar tunggu harus tampil di kasir');
  assert.strictEqual(badgePendingEl.textContent, '1');
  await vm.runInContext(`terimaQrGrupKasir('M1', 'G-KAS-UI')`, kasWrap.ctx);
  assert.strictEqual(confirmCalls, 1, '(q) Paksa dari kasir wajib tampilkan konfirmasi sekali');
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_kas_ui_1').status, 'baru');
  assert.strictEqual(env.DB._tables.menus.find((m) => m.id === 'm_vk_porsi2').stok, -2);
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'VERIFIKASI_PAKSA' && l.detail.includes('G-KAS-UI')), '(q) Paksa dari kasir tercatat di logs');

  // Tolak dari kasir
  env.DB._tables.orders.push({
    id: 'vk_kas_ui_2', kedai: KODE, meja: 'M2', menu: 'Teh Tarik', menu_id: 'm_vk_porsi',
    qty: 1, status: 'tunggu', harga: '5000', total: '5000', items: '{"g":"G-KAS-TLK"}',
    created_at: nowIso, updated_at: nowIso,
  });
  vm.runInContext(`
    db.orders.push({ id: 'vk_kas_ui_2', meja: 'M2', menu: 'Teh Tarik', menu_id: 'm_vk_porsi', qty: 1, status: 'tunggu', harga: 5000, total: 5000, grup: 'G-KAS-TLK', tipe: 'dine', pelayan: 'QR' });
  `, kasWrap.ctx);
  kasWrap.ctx.window.pilihAlasanBatal = async () => 'Pelanggan batal';
  await vm.runInContext(`tolakQrOrderKasir('vk_kas_ui_2')`, kasWrap.ctx);
  assert.strictEqual(env.DB._tables.orders.find((o) => o.id === 'vk_kas_ui_2').status, 'batal', '(q) Tolak dari kasir bekerja');
}

async function testAturanAddonPerTier() {
  const { default: worker } = await getWorkerMod();
  const fsMod = require('fs');
  const pathMod = require('path');
  const tambahanHtml = fsMod.readFileSync(pathMod.join(__dirname, '..', 'tambahan.html'), 'utf8');

  // 1) Kartu backup & offline tidak boleh ada di markup tambahan.html; laporan, myinvois, efaktur ada (Nomor 3)
  assert.ok(/id="btnAddonLaporan"/.test(tambahanHtml), 'Kartu laporan tersedia sebagai add-on Laporan Lanjutan (Nomor 3)');
  assert.ok(/id="btnAddonMyInvois"/.test(tambahanHtml), 'Kartu myinvois tersedia sebagai add-on MyInvois (Nomor 3)');
  assert.ok(/id="btnAddonEfaktur"/.test(tambahanHtml), 'Kartu efaktur tersedia sebagai add-on e-Faktur (Nomor 3)');
  assert.ok(!/addon_backup|'backup'/.test(tambahanHtml.split('<script>')[0]), 'Kartu backup harus dihapus dari tambahan.html');
  assert.ok(!/addon_offline|'offline'/.test(tambahanHtml.split('<script>')[0]), 'Kartu offline harus dihapus dari tambahan.html');
  assert.ok(/id="btnAddonKatalog"/.test(tambahanHtml), 'Kartu katalog tetap ada untuk RM 59');
  assert.ok(/id="btnAddonGrow"/.test(tambahanHtml), 'Kartu grow tetap ada untuk RM 29/59');

  // 2) Ekstrak dan jalankan logic inline tambahan.html dengan DOM mock
  const scripts = [...tambahanHtml.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  const inlineJs = scripts[scripts.length - 1][1];
  const makeEl = (id) => ({
    id, value: '', textContent: '', innerHTML: '', className: '', disabled: false,
    style: { display: '' },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
  });
  const els = {
    tierInfoBox: makeEl('tierInfoBox'),
    addonButtonsWrap: makeEl('addonButtonsWrap'),
    rm99Notice: makeEl('rm99Notice'),
    btnAddonPelayan: makeEl('btnAddonPelayan'),
    btnAddonKasir: makeEl('btnAddonKasir'),
    btnAddonDapur: makeEl('btnAddonDapur'),
    btnAddonMeja: makeEl('btnAddonMeja'),
    btnAddonMenu: makeEl('btnAddonMenu'),
    btnAddonKatalog: makeEl('btnAddonKatalog'),
    btnAddonGrow: makeEl('btnAddonGrow'),
    katalogNotice: makeEl('katalogNotice'),
    payMsg: makeEl('payMsg'),
    kode: makeEl('kode'),
    kodeInput: makeEl('kodeInput'),
    statusListBox: makeEl('statusListBox'),
    statusAdminContact: makeEl('statusAdminContact'),
    pollNetMsg: makeEl('pollNetMsg'),
    paymentProofBox: makeEl('paymentProofBox'),
  };
  let fetchCalls = [];
  const ctx = makeBrowserEnv();
  ctx.document.getElementById = (id) => els[id] || null;
  ctx.document.querySelectorAll = () => [];
  ctx.document.addEventListener = () => {};
  ctx.document.hidden = false;
  ctx.fetch = async (url, opts) => {
    fetchCalls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : {} });
    return { ok: true, status: 200, json: async () => ({ ok: true, orders: [], mata_uang: 'MYR' }) };
  };
  loadScript(ctx, 'license.js');
  ctx.setKodeWarung('KM-ADD-29');
  ctx.localStorage.setItem('km_email', 'bos@test.com');
  loadScript(ctx, 'bayar-lisensi.js');
  ctx.setMataUangAktif('MYR');
  // Jalankan hanya definisi fungsi (hindari IIFE async load awal)
  const cutIdx = inlineJs.indexOf('(async function(){');
  vm.runInContext(inlineJs.slice(0, cutIdx), ctx);

  const checkUi = (tier, lisOpt, expectWrap, expectNotice, expectKat, expectKatNotice, expectGrow, expectQuota = null) => {
    vm.runInContext(`terapkanAturanTierTambahan(${JSON.stringify(tier)}, 'bulanan', ${JSON.stringify(lisOpt)})`, ctx);
    assert.strictEqual(els.addonButtonsWrap.style.display, expectWrap, `${tier} wrap`);
    assert.strictEqual(els.rm99Notice.style.display, expectNotice, `${tier} notice`);
    assert.strictEqual(els.btnAddonKatalog.style.display, expectKat, `${tier} katalog btn`);
    assert.strictEqual(els.katalogNotice.style.display, expectKatNotice, `${tier} katalog notice`);
    assert.strictEqual(els.btnAddonGrow.style.display, expectGrow, `${tier} grow btn`);
    if (expectQuota) {
      assert.strictEqual(els.btnAddonPelayan.style.display, expectQuota.pelayan, `${tier} pelayan btn`);
      assert.strictEqual(els.btnAddonKasir.style.display, expectQuota.kasir, `${tier} kasir btn`);
      assert.strictEqual(els.btnAddonDapur.style.display, expectQuota.dapur, `${tier} dapur btn`);
      assert.strictEqual(els.btnAddonMeja.style.display, expectQuota.meja, `${tier} meja btn`);
      assert.strictEqual(els.btnAddonMenu.style.display, expectQuota.menu, `${tier} menu btn`);
    }
  };

  checkUi('TRIAL', { tier: 'TRIAL', katalog: 1, katalog_aktif: true, grow_aktif: true }, 'none', 'block', 'none', 'none', 'none', { pelayan: 'none', kasir: 'none', dapur: 'none', meja: 'none', menu: 'none' });
  assert.ok(els.rm99Notice.textContent.includes('TRIAL'), 'Notice TRIAL menyebut TRIAL');
  checkUi('RM 29', { tier: 'RM 29', katalog: 0, katalog_aktif: false, grow_aktif: false }, 'flex', 'none', 'none', 'block', 'none', { pelayan: 'flex', kasir: 'flex', dapur: 'flex', meja: 'flex', menu: 'flex' });
  checkUi('RM 29', { tier: 'RM 29', katalog: 0, katalog_aktif: false, grow_aktif: true }, 'flex', 'none', 'none', 'block', 'none', { pelayan: 'flex', kasir: 'flex', dapur: 'flex', meja: 'flex', menu: 'flex' });
  checkUi('RM 59', { tier: 'RM 59', katalog: 0, katalog_aktif: false, grow_aktif: false }, 'flex', 'none', 'flex', 'none', 'flex', { pelayan: 'flex', kasir: 'flex', dapur: 'flex', meja: 'flex', menu: 'flex' });
  checkUi('RM 59', { tier: 'RM 59', katalog: 1, katalog_aktif: true, grow_aktif: false }, 'flex', 'none', 'none', 'none', 'flex', { pelayan: 'flex', kasir: 'flex', dapur: 'flex', meja: 'flex', menu: 'flex' });
  checkUi('RM 59', { tier: 'RM 59', katalog: 0, katalog_aktif: false, grow_aktif: true }, 'flex', 'none', 'flex', 'none', 'none', { pelayan: 'flex', kasir: 'flex', dapur: 'flex', meja: 'flex', menu: 'flex' });
  checkUi('RM 99', { tier: 'RM 99', katalog: 1, katalog_aktif: true, grow_aktif: true }, 'flex', 'block', 'none', 'none', 'none', { pelayan: 'flex', kasir: 'flex', dapur: 'flex', meja: 'flex', menu: 'none' });
  assert.ok(els.rm99Notice.textContent.includes('RM 99'), 'Notice RM 99 menyebut RM 99');
  assert.ok(els.rm99Notice.textContent.includes('pelayan') && els.rm99Notice.textContent.includes('kasir') && els.rm99Notice.textContent.includes('dapur') && els.rm99Notice.textContent.includes('meja') && !els.rm99Notice.textContent.includes('dan menu'), 'Notice RM 99 menyebut kuota staf dan meja tanpa dan menu');

  // Guard client ajukan() menolak yang tidak berhak tanpa memanggil fetch
  fetchCalls = [];
  vm.runInContext(`terapkanAturanTierTambahan('TRIAL', 'bulanan', { tier: 'TRIAL', katalog_aktif: true, grow_aktif: true })`, ctx);
  for (const j of ['laporan', 'backup', 'offline', 'katalog', 'grow', 'meja', 'kasir', 'pelayan', 'dapur', 'menu']) {
    await vm.runInContext(`ajukan(null, ${JSON.stringify(j)}, 1, 'k', 'RM 10 / bulan', 10)`, ctx);
  }
  vm.runInContext(`terapkanAturanTierTambahan('RM 29', 'bulanan', { tier: 'RM 29', katalog_aktif: false, grow_aktif: false })`, ctx);
  for (const j of ['backup', 'offline', 'katalog', 'grow']) {
    await vm.runInContext(`ajukan(null, ${JSON.stringify(j)}, 1, 'k', 'RM 10 / bulan', 10)`, ctx);
  }
  vm.runInContext(`terapkanAturanTierTambahan('RM 99', 'bulanan', { tier: 'RM 99', katalog_aktif: true, grow_aktif: true })`, ctx);
  for (const j of ['laporan', 'backup', 'offline', 'katalog', 'grow', 'menu']) {
    await vm.runInContext(`ajukan(null, ${JSON.stringify(j)}, 1, 'k', 'RM 10 / bulan', 10)`, ctx);
  }
  assert.strictEqual(fetchCalls.length, 0, 'Guard client harus menolak semua pengajuan ilegal tanpa hit server');

  // Guard client ajukan() mengizinkan kuota RM 99 selain menu (meja/staf)
  await vm.runInContext(`ajukan(null, 'kasir', 1, 'tambah_kasir', 'RM 15 / bulan', 15)`, ctx);
  await vm.runInContext(`ajukan(null, 'meja', 15, 'tambah_meja', 'RM 10 / bulan', 10)`, ctx);
  const addonHits = fetchCalls.filter((c) => c.url === '/api/addon/request').map((c) => c.body.jenis_addon);
  assert.deepStrictEqual(addonHits, ['kasir', 'meja'], 'Guard client RM 99 tidak menolak kuota');

  // 3) Uji langsung API server /api/addon/request untuk 4 tier + flag lama tetap utuh
  const legacyFlags = { laporan: true, backup: true, offline: true };
  const sampleProof = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
  const mkMeta = (id, kode, jenis, harga) => ({
    id: 'm_' + id,
    key: 'pay_meta_addon_' + id,
    value: JSON.stringify({
      reqId: id, type: 'addon', nomor_pesanan: 'KM-20261220-' + id, kode_warung: kode,
      jenis_addon: jenis, harga_paket: harga, jumlah_dibayar: harga,
      bukti_bayar: sampleProof, status: 'Menunggu Verifikasi',
    }),
  });
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lt', kode_warung: 'KM-T-TRIAL', email_pembeli: 't@test.com', tier: 'TRIAL', katalog: 1, aktif: 1, sampai_tanggal: '2026-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'l29', kode_warung: 'KM-T-29', email_pembeli: '29@test.com', tier: 'RM 29', katalog: 0, aktif: 1, sampai_tanggal: '2026-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'l59', kode_warung: 'KM-T-59', email_pembeli: '59@test.com', tier: 'RM 59', katalog: 0, aktif: 1, sampai_tanggal: '2026-12-31', negara: 'MY', mata_uang: 'MYR' },
        { id: 'l99', kode_warung: 'KM-T-99', email_pembeli: '99@test.com', tier: 'RM 99', katalog: 1, max_kasir: 5, aktif: 1, sampai_tanggal: '2026-12-31', negara: 'MY', mata_uang: 'MYR' },
      ],
      settings: [
        { id: 's_legacy_29', key: 'addons_KM-T-29', value: JSON.stringify(legacyFlags) },
        { id: 's_legacy_59', key: 'addons_KM-T-59', value: JSON.stringify(legacyFlags) },
        mkMeta('old_lap', 'KM-T-29', 'laporan', 10),
        mkMeta('old_bak', 'KM-T-59', 'backup', 5),
        mkMeta('old_off', 'KM-T-59', 'offline', 10),
        mkMeta('rm99_kasir', 'KM-T-99', 'kasir', 15),
      ],
      addon_requests: [
        { id: 'old_lap', kode_warung: 'KM-T-29', jenis_addon: 'laporan', jumlah_lama: 0, jumlah_baru: 1, status: 'Menunggu Verifikasi' },
        { id: 'old_bak', kode_warung: 'KM-T-59', jenis_addon: 'backup', jumlah_lama: 0, jumlah_baru: 1, status: 'Menunggu Verifikasi' },
        { id: 'old_off', kode_warung: 'KM-T-59', jenis_addon: 'offline', jumlah_lama: 0, jumlah_baru: 1, status: 'Menunggu Verifikasi' },
        { id: 'rm99_kasir', kode_warung: 'KM-T-99', jenis_addon: 'kasir', jumlah_lama: 0, jumlah_baru: 1, status: 'Menunggu Verifikasi' },
      ],
    },
  });

  const { createShopSession: cssTier } = await getWorkerMod();
  const tierTokMap = {};
  for (const tk of ['KM-T-TRIAL', 'KM-T-29', 'KM-T-59', 'KM-T-99']) {
    tierTokMap[tk] = await cssTier(env, { kode_warung: tk, peran: 'bos', nama: 'BOS' });
  }
  const reqAddon = (kode, jenis) => callWorker(worker, env, '/api/addon/request', 'POST', {
    kode_warung: kode, jenis_addon: jenis, jumlah_lama: 0, jumlah_baru: 1,
  }, { 'X-Shop-Token': tierTokMap[kode] });

  // /api/license/check mengembalikan katalog_aktif & grow_aktif yang cocok
  const chk29 = await callWorker(worker, env, '/api/license/check', 'POST', { kode_warung: 'KM-T-29' });
  assert.strictEqual(chk29.body.lisensi.katalog_aktif, false);
  assert.strictEqual(chk29.body.lisensi.grow_aktif, false);
  const chk59 = await callWorker(worker, env, '/api/license/check', 'POST', { kode_warung: 'KM-T-59' });
  assert.strictEqual(chk59.body.lisensi.katalog_aktif, false);
  assert.strictEqual(chk59.body.lisensi.grow_aktif, false);
  const chkT = await callWorker(worker, env, '/api/license/check', 'POST', { kode_warung: 'KM-T-TRIAL' });
  assert.strictEqual(chkT.body.lisensi.katalog_aktif, true);
  assert.strictEqual(chkT.body.lisensi.grow_aktif, true);
  const chk99 = await callWorker(worker, env, '/api/license/check', 'POST', { kode_warung: 'KM-T-99' });
  assert.strictEqual(chk99.body.lisensi.katalog_aktif, true);
  assert.strictEqual(chk99.body.lisensi.grow_aktif, true);

  // backup, offline ditolak 403 di SEMUA tier; laporan sekarang add-on berbayar RM 29/RM 59 (Nomor 3)
  for (const kode of ['KM-T-TRIAL', 'KM-T-29', 'KM-T-59', 'KM-T-99']) {
    for (const jenis of ['backup', 'offline']) {
      const r = await reqAddon(kode, jenis);
      assert.strictEqual(r.status, 403, `${kode} ${jenis} wajib 403`);
    }
  }
  assert.strictEqual((await reqAddon('KM-T-TRIAL', 'laporan')).status, 403, 'KM-T-TRIAL laporan wajib 403');
  assert.strictEqual((await reqAddon('KM-T-99', 'laporan')).status, 403, 'KM-T-99 laporan wajib 403');
  // TRIAL ditolak 403 untuk semua add-on
  for (const jenis of ['katalog', 'grow', 'meja', 'kasir', 'pelayan', 'dapur', 'menu']) {
    const r = await reqAddon('KM-T-TRIAL', jenis);
    assert.strictEqual(r.status, 403, `KM-T-TRIAL ${jenis} wajib 403`);
  }
  // RM 99: add-on fitur (katalog, grow) dan menu (sudah Unlimited) ditolak 403; kuota lain (kasir, pelayan, dapur, meja) diterima 200
  for (const jenis of ['katalog', 'grow', 'menu']) {
    const r = await reqAddon('KM-T-99', jenis);
    assert.strictEqual(r.status, 403, `KM-T-99 ${jenis} wajib 403`);
  }
  for (const jenis of ['kasir', 'pelayan', 'dapur', 'meja']) {
    const r = await reqAddon('KM-T-99', jenis);
    assert.strictEqual(r.status, 200, `KM-T-99 ${jenis} boleh 200`);
  }
  // RM 29: katalog 403, grow 403, laporan 200, meja 200
  assert.strictEqual((await reqAddon('KM-T-29', 'katalog')).status, 403, 'RM 29 katalog wajib 403');
  assert.strictEqual((await reqAddon('KM-T-29', 'grow')).status, 403, 'RM 29 grow wajib 403');
  assert.strictEqual((await reqAddon('KM-T-29', 'meja')).status, 200, 'RM 29 meja boleh 200');
  // RM 59: katalog 200, grow 200, laporan 403 (sudah termasuk gratis), meja 200
  assert.strictEqual((await reqAddon('KM-T-59', 'katalog')).status, 200, 'RM 59 katalog boleh 200');
  assert.strictEqual((await reqAddon('KM-T-59', 'grow')).status, 200, 'RM 59 grow boleh 200');
  assert.strictEqual((await reqAddon('KM-T-59', 'laporan')).status, 403, 'RM 59 laporan wajib 403 karena gratis');
  assert.strictEqual((await reqAddon('KM-T-59', 'meja')).status, 200, 'RM 59 meja boleh 200');

  // Sudah aktif -> 409 di server
  env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-T-59').katalog = 1;
  env.DB._tables.settings.find((s) => s.key === 'addons_KM-T-59').value = JSON.stringify({ ...legacyFlags, grow: true });
  assert.strictEqual((await reqAddon('KM-T-59', 'katalog')).status, 409, 'RM 59 katalog aktif wajib 409');
  assert.strictEqual((await reqAddon('KM-T-59', 'grow')).status, 409, 'RM 59 grow aktif wajib 409');

  // Admin approve menolak backup dan offline (403); laporan sudah termasuk di RM 59 (403)
  const admLogin = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'test-admin-password' });
  const admHdr = { Authorization: 'Bearer ' + admLogin.body.token };
  for (const rowId of ['old_bak', 'old_off']) {
    const ar = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId }, admHdr);
    assert.strictEqual(ar.status, 403, `Approve ${rowId} wajib 403`);
  }
  const arLap = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: 'old_lap' }, admHdr);
  assert.ok(arLap.status === 403 || arLap.status === 409, 'Approve old_lap wajib ditolak (403 atau 409)');
  // Admin approve add-on kasir RM 99 diterima dan menaikkan max_kasir
  const prevKasir99 = Number(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-T-99').max_kasir);
  const ar99 = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: 'rm99_kasir' }, admHdr);
  assert.strictEqual(ar99.status, 200, 'Approve rm99_kasir wajib 200');
  assert.strictEqual(env.DB._tables.licenses.find((l) => l.kode_warung === 'KM-T-99').max_kasir, prevKasir99 + 1, 'max_kasir RM 99 bertambah +1');

  // Flag lama di settings TIDAK dihapus
  const flag29 = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'addons_KM-T-29').value);
  const flag59 = JSON.parse(env.DB._tables.settings.find((s) => s.key === 'addons_KM-T-59').value);
  assert.strictEqual(flag29.laporan, true);
  assert.strictEqual(flag29.backup, true);
  assert.strictEqual(flag29.offline, true);
  assert.strictEqual(flag59.laporan, true);
  assert.strictEqual(flag59.backup, true);
  assert.strictEqual(flag59.offline, true);

  // 4) Uji bos.js + bos-katalog.js selaras dengan aturan add-on 4 tier
  const mkBtnLock = (id, onclickAttr) => ({
    id,
    style: { display: '' },
    getAttribute(name) { return name === 'onclick' ? onclickAttr : ''; },
  });
  const bosBtnLocks = [
    mkBtnLock('btnDapurLock', "beliTambah('dapur')"),
    mkBtnLock('btnMejaLock', "beliTambah('meja')"),
    mkBtnLock('btnMenuLock', "beliTambah('menu')"),
    mkBtnLock('btnPelayanLock', "beliTambah('pelayan')"),
    mkBtnLock('btnKasirLock', "beliTambah('kasir')"),
    mkBtnLock('btnBeliKatalog', "beliTambah('katalog')"),
    mkBtnLock('btnTambahanPage', "window.location.href='tambahan.html'"),
  ];
  const bosEls = {
    countDapur: { innerText: '' },
    countMenu: { innerText: '' },
    countMeja: { innerText: '' },
    countStaf: { innerText: '' },
    infoJatahDapur: { innerHTML: '' },
    infoJatahStaf: { innerHTML: '' },
    infoJatahMeja: { innerHTML: '' },
    listDapur: { innerHTML: '' },
    listMenu: { innerHTML: '' },
    listMeja: { innerHTML: '' },
    listStaf: { innerHTML: '' },
    inDapur: { value: 'Dapur Extra', focus() {} },
    inMeja: { value: 'Meja Extra', focus() {} },
    inStaf: { value: 'Staf Extra', focus() {} },
    inStafPeran: { value: 'Kasir' },
    inStafPin: { value: '1234', focus() {} },
    inStafPinDapur: { value: '1234', focus() {} },
    inStafDapur: { value: 'D1' },
    inMenuNama: { value: 'Menu Extra', focus() {} },
    inMenuHarga: { value: '10', focus() {} },
    inMenuModal: { value: '5' },
    inMenuDapur: { value: 'D1' },
    rowDapurStaf: { style: { display: '' } },
    rowPinStaf: { style: { display: '' } },
    btnDapurLock: bosBtnLocks[0],
    btnMejaLock: bosBtnLocks[1],
    btnMenuLock: bosBtnLocks[2],
    btnPelayanLock: bosBtnLocks[3],
    btnKasirLock: bosBtnLocks[4],
    btnBeliKatalog: bosBtnLocks[5],
    katalogInfo: { textContent: '' },
    boxPengaturanKatalog: { style: { display: '' } },
    cek: { innerText: '' },
    cek2: { innerText: '' },
  };
  const bosAlerts = [];
  const bosConfirms = [];
  const bosApiHits = [];
  const bosCtx = makeBrowserEnv();
  const bosLoc = { href: 'bos.html', search: '', pathname: '/bos.html', origin: 'https://example.test' };
  bosCtx.location = bosLoc;
  bosCtx.window.location = bosLoc;
  bosCtx.alert = (m) => bosAlerts.push(String(m));
  bosCtx.confirm = (m) => { bosConfirms.push(String(m)); return true; };
  bosCtx.window.open = () => {};
  bosCtx.document.getElementById = (id) => bosEls[id] || null;
  bosCtx.document.querySelector = () => null;
  bosCtx.document.querySelectorAll = (sel) => (sel === '.btn-lock' ? bosBtnLocks : []);
  bosCtx.document.addEventListener = () => {};
  bosCtx.fetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    bosApiHits.push({ url, body });
    return { ok: true, status: 200, json: async () => ({ ok: true, row: null }) };
  };
  loadScript(bosCtx, 'license.js');
  loadScript(bosCtx, 'bahasa-core.js');
  loadScript(bosCtx, 'offline.js');
  const KODE_BOS = 'KM-BOS-ADD';
  bosCtx.setKodeWarung(KODE_BOS);
  bosCtx.kmSetShopToken(KODE_BOS, 'bos', 'tok_bos');
  bosCtx.localStorage.setItem('km_email', 'bos@test.com');
  loadBootedModule(bosCtx, 'bos.js');
  loadBootedModule(bosCtx, 'bos-katalog.js');
  await new Promise((r) => setTimeout(r, 10));

  // Override cekLisensiBos input via global LISENSI + JATAH per tier
  const setBosTier = (tier, katalog = 0) => {
    const qMap = {
      'TRIAL': { maxDapur: 5, maxPelayan: 10, maxKasir: 5, maxStafDapur: 5, maxMeja: 999999, maxMenu: 999999, katalog: 1 },
      'RM 29': { maxDapur: 2, maxPelayan: 1, maxKasir: 1, maxStafDapur: 2, maxMeja: 15, maxMenu: 100, katalog },
      'RM 59': { maxDapur: 3, maxPelayan: 3, maxKasir: 1, maxStafDapur: 3, maxMeja: 30, maxMenu: 300, katalog },
      'RM 99': { maxDapur: 4, maxPelayan: 7, maxKasir: 1, maxStafDapur: 4, maxMeja: 60, maxMenu: 999999, katalog: 1 },
    };
    const q = qMap[tier];
    bosCtx.localStorage.setItem('km_tier_' + KODE_BOS, tier);
    vm.runInContext(`
      LISENSI = { kode_warung: '${KODE_BOS}', aktif: true, tier: '${tier}', katalog: ${q.katalog}, sampai_tanggal: '2099-12-31' };
      JATAH = ${JSON.stringify(q)};
      pengaturan.katalog_aktif = ${q.katalog ? 'true' : 'false'};
      db.dapurs = []; db.mejas = []; db.menus = []; db.stafs = [];
      tampilPengaturanKatalog();
      renderRakit();
    `, bosCtx);
  };

  // isTierRm99() tidak lagi menyamakan TRIAL dengan RM 99
  setBosTier('TRIAL', 1);
  assert.strictEqual(vm.runInContext('isTierRm99()', bosCtx), false, 'TRIAL bukan RM 99');
  assert.strictEqual(vm.runInContext('isTierTrial()', bosCtx), true, 'TRIAL terdeteksi sebagai TRIAL');
  assert.strictEqual(bosBtnLocks.every((b) => b.style.display === 'none'), true, 'TRIAL menyembunyikan semua tombol .btn-lock');
  setBosTier('RM 99', 1);
  assert.strictEqual(vm.runInContext('isTierRm99()', bosCtx), true, 'RM 99 terdeteksi sebagai RM 99');
  assert.strictEqual(vm.runInContext('isTierTrial()', bosCtx), false, 'RM 99 bukan TRIAL');
  assert.strictEqual(bosEls.btnDapurLock.style.display, '', 'RM 99 menampilkan tombol kuota dapur');
  assert.strictEqual(bosEls.btnPelayanLock.style.display, '', 'RM 99 menampilkan tombol kuota pelayan');
  assert.strictEqual(bosEls.btnKasirLock.style.display, '', 'RM 99 menampilkan tombol kuota kasir');
  assert.strictEqual(bosBtnLocks[6].style.display, '', 'RM 99 menampilkan tombol ke tambahan.html');
  assert.strictEqual(bosEls.btnMejaLock.style.display, '', 'RM 99 menampilkan tombol kuota meja');
  assert.strictEqual(bosEls.btnMenuLock.style.display, 'none', 'RM 99 menyembunyikan tombol kuota menu');
  assert.strictEqual(bosEls.btnBeliKatalog.style.display, 'none', 'RM 99 menyembunyikan tombol beli katalog');

  // RM 29 & RM 59 tombol tetap tampil seperti semula
  setBosTier('RM 29', 0);
  for (const b of [bosEls.btnDapurLock, bosEls.btnMejaLock, bosEls.btnMenuLock, bosEls.btnPelayanLock, bosEls.btnKasirLock, bosBtnLocks[6]]) {
    assert.strictEqual(b.style.display, '', 'RM 29 menampilkan tombol ' + b.id);
  }
  assert.strictEqual(bosEls.btnBeliKatalog.style.display, 'none', 'RM 29 menyembunyikan beli katalog');
  setBosTier('RM 59', 0);
  for (const b of [bosEls.btnDapurLock, bosEls.btnMejaLock, bosEls.btnMenuLock, bosEls.btnPelayanLock, bosEls.btnKasirLock, bosBtnLocks[6]]) {
    assert.strictEqual(b.style.display, '', 'RM 59 menampilkan tombol ' + b.id);
  }
  assert.strictEqual(bosEls.btnBeliKatalog.style.display, 'block', 'RM 59 menampilkan beli katalog saat belum aktif');

  // Uji beliTambah() untuk 4 tier
  const checkBeli = (tier, jenis, expectNav) => {
    setBosTier(tier, tier === 'RM 99' || tier === 'TRIAL' ? 1 : 0);
    bosLoc.href = 'bos.html';
    bosAlerts.length = 0;
    vm.runInContext(`beliTambah(${JSON.stringify(jenis)})`, bosCtx);
    if (expectNav) {
      assert.strictEqual(bosLoc.href, 'tambahan.html', `${tier} beliTambah('${jenis}') harus menuju tambahan.html`);
    } else {
      assert.strictEqual(bosLoc.href, 'bos.html', `${tier} beliTambah('${jenis}') wajib diblokir`);
      assert.ok(bosAlerts.length > 0, `${tier} beliTambah('${jenis}') menampilkan alert`);
    }
  };
  for (const j of ['kasir', 'pelayan', 'dapur', 'meja']) checkBeli('RM 99', j, true);
  for (const j of ['menu', 'katalog', 'grow', 'laporan', 'backup', 'offline']) checkBeli('RM 99', j, false);
  for (const j of ['kasir', 'pelayan', 'dapur', 'meja', 'menu', 'katalog', 'grow', 'laporan', 'backup', 'offline']) checkBeli('TRIAL', j, false);
  for (const j of ['kasir', 'pelayan', 'dapur', 'meja', 'menu', 'laporan']) checkBeli('RM 29', j, true);
  for (const j of ['katalog', 'grow', 'backup', 'offline']) checkBeli('RM 29', j, false);
  for (const j of ['kasir', 'pelayan', 'dapur', 'meja', 'menu', 'katalog', 'grow']) checkBeli('RM 59', j, true);
  for (const j of ['laporan', 'backup', 'offline']) checkBeli('RM 59', j, false);

  // Uji infoJatah* & alur penuh kuota di tambah() untuk RM 99 vs TRIAL
  setBosTier('RM 99', 1);
  vm.runInContext(`
    db.dapurs = Array.from({ length: 4 }, (_, i) => ({ id: 'd' + i, nama: 'D' + i }));
    db.stafs = [
      ...Array.from({ length: 7 }, (_, i) => ({ id: 'p' + i, n: 'P' + i, p: 'Pelayan' })),
      ...Array.from({ length: 1 }, (_, i) => ({ id: 'k' + i, n: 'K' + i, p: 'Kasir' })),
    ];
    JATAH.maxMeja = 1; JATAH.maxMenu = 1;
    db.mejas = [{ id: 'm1', nama: 'M1' }];
    db.menus = [{ id: 'mn1', n: 'Nasi', h: 10, modal: 5, d: 'D0', stok: 5, diskon: 0 }];
    renderRakit();
  `, bosCtx);
  assert.ok(bosEls.infoJatahDapur.innerHTML.includes("beliTambah('dapur')"), 'RM 99 infoJatahDapur menawarkan tambah kuota');
  assert.ok(bosEls.infoJatahStaf.innerHTML.includes("beliTambah('pelayan')"), 'RM 99 infoJatahStaf menawarkan tambah pelayan');
  assert.ok(bosEls.infoJatahStaf.innerHTML.includes("beliTambah('kasir')"), 'RM 99 infoJatahStaf menawarkan tambah kasir');
  assert.ok(bosEls.infoJatahMeja.innerHTML.includes("beliTambah('meja')"), 'RM 99 infoJatahMeja menawarkan tambah meja');

  bosLoc.href = 'bos.html'; bosConfirms.length = 0; bosAlerts.length = 0;
  await vm.runInContext(`tambah('dapurs')`, bosCtx);
  assert.strictEqual(bosConfirms.length, 1, 'RM 99 tambah dapur penuh memunculkan confirm');
  assert.strictEqual(bosLoc.href, 'tambahan.html', 'RM 99 tambah dapur penuh lolos ke tambahan.html');

  bosLoc.href = 'bos.html'; bosConfirms.length = 0; bosEls.inStafPeran.value = 'Kasir';
  await vm.runInContext(`tambah('stafs')`, bosCtx);
  assert.strictEqual(bosConfirms.length, 1, 'RM 99 tambah kasir penuh memunculkan confirm');
  assert.strictEqual(bosLoc.href, 'tambahan.html', 'RM 99 tambah kasir penuh lolos ke tambahan.html');

  bosLoc.href = 'bos.html'; bosConfirms.length = 0; bosEls.inStafPeran.value = 'Pelayan';
  await vm.runInContext(`tambah('stafs')`, bosCtx);
  assert.strictEqual(bosConfirms.length, 1, 'RM 99 tambah pelayan penuh memunculkan confirm');
  assert.strictEqual(bosLoc.href, 'tambahan.html', 'RM 99 tambah pelayan penuh lolos ke tambahan.html');

  bosLoc.href = 'bos.html'; bosConfirms.length = 0; bosAlerts.length = 0;
  await vm.runInContext(`tambah('mejas')`, bosCtx);
  assert.strictEqual(bosConfirms.length, 1, 'RM 99 tambah meja penuh memunculkan confirm');
  assert.strictEqual(bosLoc.href, 'tambahan.html', 'RM 99 tambah meja penuh lolos ke tambahan.html');

  bosLoc.href = 'bos.html'; bosConfirms.length = 0; bosAlerts.length = 0;
  await vm.runInContext(`tambah('menus')`, bosCtx);
  assert.strictEqual(bosConfirms.length, 1, 'RM 99 tambah menu penuh memunculkan confirm');
  assert.strictEqual(bosLoc.href, 'bos.html', 'RM 99 tambah menu penuh ditolak dan tidak redirect ke tambahan.html');
  assert.ok(bosAlerts.length > 0, 'RM 99 tambah menu penuh menampilkan pesan penolakan');

  // TRIAL tidak menawarkan beli di infoJatah* maupun tambah()
  setBosTier('TRIAL', 1);
  vm.runInContext(`
    db.dapurs = Array.from({ length: 5 }, (_, i) => ({ id: 'd' + i, nama: 'D' + i }));
    db.stafs = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: 'p' + i, n: 'P' + i, p: 'Pelayan' })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: 'k' + i, n: 'K' + i, p: 'Kasir' })),
    ];
    renderRakit();
  `, bosCtx);
  assert.ok(!bosEls.infoJatahDapur.innerHTML.includes('beliTambah'), 'TRIAL infoJatahDapur tidak menawarkan beli');
  assert.ok(!bosEls.infoJatahStaf.innerHTML.includes('beliTambah'), 'TRIAL infoJatahStaf tidak menawarkan beli');
  bosLoc.href = 'bos.html'; bosConfirms.length = 0; bosEls.inStafPeran.value = 'Kasir';
  await vm.runInContext(`tambah('stafs')`, bosCtx);
  assert.strictEqual(bosConfirms.length, 0, 'TRIAL tambah kasir penuh tidak menawarkan beli');
  assert.strictEqual(bosLoc.href, 'bos.html', 'TRIAL tambah kasir penuh tidak redirect');
}

async function testKuotaServerCabangDanPro() {
  const { default: worker, hashPin } = await getWorkerMod();
  const fsMod = require('fs');
  const pathMod = require('path');
  const { pathToFileURL } = require('url');
  const lisMod = await import(pathToFileURL(pathMod.join(__dirname, '..', 'worker', 'lisensi.mjs')).href);

  // 1) Bug kecil: normalizeTier & normalizeTierWarung memetakan PRO -> RM 99
  for (const raw of ['PRO', 'pro', 'Pro', 'Paket Pro', 'RM 99', '99', 'VIP', 'UNLIMITED', 'ENTERPRISE']) {
    assert.strictEqual(lisMod.normalizeTier(raw), 'RM 99', `normalizeTier('${raw}') harus RM 99`);
  }
  for (const raw of ['RM 59', '59', 'STANDARD', 'Standar']) {
    assert.strictEqual(lisMod.normalizeTier(raw), 'RM 59', `normalizeTier('${raw}') harus RM 59`);
  }
  for (const raw of ['RM 29', '29', '', null, undefined]) {
    assert.strictEqual(lisMod.normalizeTier(raw), 'RM 29', `normalizeTier('${raw}') harus RM 29`);
  }
  assert.strictEqual(lisMod.normalizeTier('TRIAL'), 'TRIAL');
  assert.strictEqual(lisMod.inferTierFromPaket('Paket Pro'), 'RM 99');
  assert.strictEqual(lisMod.inferTierFromPaket('Cabang RM 59 (Bulanan)'), 'RM 59');

  const licCtx = makeBrowserEnv();
  loadScript(licCtx, 'license.js');
  assert.strictEqual(licCtx.window.normalizeTierWarung('PRO'), 'RM 99', 'client normalizeTierWarung PRO -> RM 99');
  assert.strictEqual(licCtx.window.normalizeTierWarung('Paket Pro'), 'RM 99', 'client normalizeTierWarung Paket Pro -> RM 99');
  assert.strictEqual(licCtx.window.normalizeTierWarung('RM 59'), 'RM 59');

  // 2) Unit test helper checkQuotaLimit membaca lisensi kedai (termasuk add-on)
  const lis29Addon = { kode_warung: 'KM-Q-29', tier: 'RM 29', max_meja: 30, max_menu: 200, max_dapur: 3, max_kasir: 2, max_pelayan: 2, max_staf_dapur: 3 };
  assert.strictEqual(lisMod.checkQuotaLimit(lis29Addon, 'meja', 15, 1).ok, true, 'add-on meja 30 mengizinkan meja ke-16');
  assert.strictEqual(lisMod.checkQuotaLimit(lis29Addon, 'meja', 30, 1).kode, 'kuota_penuh');
  assert.strictEqual(lisMod.checkQuotaLimit(lis29Addon, 'menu', 100, 1).ok, true, 'add-on menu 200 mengizinkan menu ke-101');
  assert.strictEqual(lisMod.checkQuotaLimit(lis29Addon, 'menu', 197, 6).kode, 'kuota_penuh', 'batch menu contoh ditolak bila sisa kurang');
  assert.strictEqual(lisMod.checkQuotaLimit(lis29Addon, 'dapur', 2, 1).ok, true);
  assert.strictEqual(lisMod.checkQuotaLimit(lis29Addon, 'dapur', 3, 1).kode, 'kuota_penuh');
  assert.strictEqual(lisMod.checkQuotaLimit({ tier: 'RM 99', max_meja: 999999, max_menu: 999999 }, 'meja', 1500, 1).ok, true);
  assert.strictEqual(lisMod.checkQuotaLimit({ tier: 'RM 99', max_meja: 999999, max_menu: 999999 }, 'menu', 2500, 1).ok, true);

  // 3) Integration test server: meja, menu, menu contoh atomik, stasiun dapur, staf, cabang
  const pinHash1234 = await hashPin('1234');
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [
        { id: 'lq29', kode_warung: 'KM-Q-29', nama_warung: 'Kedai 29', email_pembeli: 'q29@test.com', pin_bos: pinHash1234, tier: 'RM 29', periode: 'bulanan', status: 'aktif', aktif: 1, sampai_tanggal: '2099-12-31', max_kasir: 1, max_pelayan: 1, max_dapur: 2, max_staf_dapur: 2, max_meja: 15, max_menu: 100, katalog: 0, negara: 'MY', mata_uang: 'MYR' },
        { id: 'lq99', kode_warung: 'KM-Q-99', nama_warung: 'Kedai 99', email_pembeli: 'q99@test.com', pin_bos: pinHash1234, tier: 'RM 99', periode: 'bulanan', status: 'aktif', aktif: 1, sampai_tanggal: '2099-12-31', max_kasir: 1, max_pelayan: 7, max_dapur: 4, max_staf_dapur: 4, max_meja: 60, max_menu: 999999, katalog: 1, negara: 'MY', mata_uang: 'MYR' },
        { id: 'linc', kode_warung: 'KM-IND-59', nama_warung: 'Induk 59', email_pembeli: 'induk@test.com', pin_bos: pinHash1234, tier: 'RM 59', periode: 'bulanan', status: 'aktif', aktif: 1, sampai_tanggal: '2099-12-31', max_kasir: 1, max_pelayan: 3, max_dapur: 3, max_staf_dapur: 3, max_meja: 30, max_menu: 300, katalog: 0, negara: 'MY', mata_uang: 'MYR' },
      ],
      dapurs: [
        { id: 'dq1', kedai: 'KM-Q-29', nama: 'Dapur 1' },
        { id: 'dq2', kedai: 'KM-Q-29', nama: 'Dapur 2' },
        { id: 'di1', kedai: 'KM-IND-59', nama: 'Dapur Induk' },
        ...Array.from({ length: 4 }, (_, i) => ({ id: 'd99_' + i, kedai: 'KM-Q-99', nama: 'D99-' + i })),
      ],
      mejas: [
        ...Array.from({ length: 15 }, (_, i) => ({ id: 'mq_' + i, kedai: 'KM-Q-29', nama: 'Meja ' + (i + 1) })),
        ...Array.from({ length: 60 }, (_, i) => ({ id: 'm99_' + i, kedai: 'KM-Q-99', nama: 'Meja ' + (i + 1) })),
      ],
      menus: [
        ...Array.from({ length: 97 }, (_, i) => ({ id: 'mnq_' + i, kedai: 'KM-Q-29', nama: 'Menu ' + (i + 1), harga: 10, modal: 5, dapur: 'Dapur 1', kategori: 'Makanan', stok: 5, diskon: 0, cara_stok: 'porsi' })),
        ...Array.from({ length: 500 }, (_, i) => ({ id: 'mn99_' + i, kedai: 'KM-Q-99', nama: 'Menu ' + (i + 1), harga: 10, modal: 5, dapur: 'D99-0', kategori: 'Makanan', stok: 5, diskon: 0, cara_stok: 'porsi' })),
        { id: 'mni1', kedai: 'KM-IND-59', nama: 'Nasi Induk', harga: 12, modal: 6, dapur: 'Dapur Induk', kategori: 'Makanan', stok: 10, diskon: 0 },
      ],
      stafs: [
        { id: 'sq_k1', kedai: 'KM-Q-29', nama: 'Kasir 1', peran: 'Kasir', pin: '1234', dapur: '' },
      ],
    },
  });

  const login29 = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-Q-29', peran: 'bos', pin: '1234' });
  const login99 = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-Q-99', peran: 'bos', pin: '1234' });
  const loginInd = await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: 'KM-IND-59', peran: 'bos', pin: '1234' });
  assert.strictEqual(login29.status, 200, 'login29 OK');
  assert.strictEqual(login99.status, 200, 'login99 OK');
  assert.strictEqual(loginInd.status, 200, 'loginInd OK');
  const h29 = { Authorization: 'Bearer ' + login29.body.token };
  const h99 = { Authorization: 'Bearer ' + login99.body.token };
  const hInd = { Authorization: 'Bearer ' + loginInd.body.token };
  const admLogin = await callWorker(worker, env, '/api/admin/session', 'POST', { password: 'test-admin-password' });
  const admHdr = { Authorization: 'Bearer ' + admLogin.body.token };

  // RM 29: meja ke-16 ditolak 403 kuota_penuh
  const meja16Fail = await callWorker(worker, env, '/api/meja/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Meja 16' } }, h29);
  assert.strictEqual(meja16Fail.status, 403);
  assert.strictEqual(meja16Fail.body.kode, 'kuota_penuh');
  assert.strictEqual(meja16Fail.body.jenis, 'meja');
  assert.strictEqual(meja16Fail.body.batas, 15);
  assert.strictEqual(meja16Fail.body.terpakai, 15);

  // Approve add-on meja (+15) -> meja ke-16 lolos
  const sampleProof = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
  const addAddonAndApprove = async (id, jenis, hargaRm) => {
    env.DB._tables.addon_requests.push({ id, kode_warung: 'KM-Q-29', jenis_addon: jenis, jumlah_lama: 0, jumlah_baru: 1, status: 'Menunggu Verifikasi' });
    env.DB._tables.settings.push({
      id: 'pm_' + id,
      key: 'pay_meta_addon_' + id,
      value: JSON.stringify({ reqId: id, type: 'addon', nomor_pesanan: 'KM-20261220-' + id, kode_warung: 'KM-Q-29', jenis_addon: jenis, harga_paket: hargaRm, jumlah_dibayar: hargaRm, bukti_bayar: sampleProof, status: 'Menunggu Verifikasi' }),
    });
    const ar = await callWorker(worker, env, '/api/admin/addon/approve', 'POST', { rowId: id }, admHdr);
    assert.strictEqual(ar.status, 200, `Approve addon ${jenis} harus 200`);
  };
  await addAddonAndApprove('q_meja', 'meja', 10);
  const meja16Ok = await callWorker(worker, env, '/api/meja/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Meja 16' } }, h29);
  assert.strictEqual(meja16Ok.status, 200, 'Meja ke-16 lolos sesudah add-on meja disetujui');

  // RM 29: menu contoh (butuh 6) saat terpakai 97/100 ditolak atomik tanpa insert separuh
  const contohFail = await callWorker(worker, env, '/api/menu/contoh/pasang', 'POST', { kode_warung: 'KM-Q-29', bahasa: 'id' }, h29);
  assert.strictEqual(contohFail.status, 403);
  assert.strictEqual(contohFail.body.kode, 'kuota_penuh');
  assert.strictEqual(contohFail.body.jenis, 'menu');
  assert.strictEqual(env.DB._tables.menus.filter((m) => m.kedai === 'KM-Q-29').length, 97, 'Menu contoh tidak boleh terpasang separuh');

  // Isi sampai 100, lalu menu ke-101 ditolak 403; sesudah add-on menu disetujui menu ke-101 lolos
  for (let i = 98; i <= 100; i++) {
    const okM = await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Menu ' + i, harga: 10, dapur: 'Dapur 1', cara_stok: 'porsi', stok: 0 } }, h29);
    assert.strictEqual(okM.status, 200, `Menu ${i} harus lolos`);
  }
  const menu101Fail = await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Menu 101', harga: 10, dapur: 'Dapur 1', cara_stok: 'porsi', stok: 0 } }, h29);
  assert.strictEqual(menu101Fail.status, 403);
  assert.strictEqual(menu101Fail.body.kode, 'kuota_penuh');
  assert.strictEqual(menu101Fail.body.jenis, 'menu');
  assert.strictEqual(menu101Fail.body.batas, 100);
  assert.strictEqual(menu101Fail.body.terpakai, 100);
  await addAddonAndApprove('q_menu', 'menu', 5);
  const menu101Ok = await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Menu 101', harga: 10, dapur: 'Dapur 1', cara_stok: 'porsi', stok: 0 } }, h29);
  assert.strictEqual(menu101Ok.status, 200, 'Menu ke-101 lolos sesudah add-on menu disetujui');

  // RM 29: stasiun dapur ke-3 ditolak 403; sesudah add-on dapur disetujui dapur ke-3 lolos
  const dap3Fail = await callWorker(worker, env, '/api/dapur/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Dapur 3' } }, h29);
  assert.strictEqual(dap3Fail.status, 403);
  assert.strictEqual(dap3Fail.body.kode, 'kuota_penuh');
  assert.strictEqual(dap3Fail.body.jenis, 'dapur');
  assert.strictEqual(dap3Fail.body.batas, 2);
  assert.strictEqual(dap3Fail.body.terpakai, 2);
  await addAddonAndApprove('q_dapur', 'dapur', 15);
  const dap3Ok = await callWorker(worker, env, '/api/dapur/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Dapur 3' } }, h29);
  assert.strictEqual(dap3Ok.status, 200, 'Stasiun dapur ke-3 lolos sesudah add-on dapur disetujui');

  // Staf endpoint juga memakai format pusat kuota_penuh + quotaFull
  const kas2Fail = await callWorker(worker, env, '/api/staf/create', 'POST', { kode_warung: 'KM-Q-29', data: { nama: 'Kasir 2', peran: 'Kasir', pin: '2222' } }, h29);
  assert.strictEqual(kas2Fail.status, 403);
  assert.strictEqual(kas2Fail.body.quotaFull, true);
  assert.strictEqual(kas2Fail.body.kode, 'kuota_penuh');
  assert.strictEqual(kas2Fail.body.jenis, 'kasir');
  assert.strictEqual(kas2Fail.body.batas, 1);
  assert.strictEqual(kas2Fail.body.terpakai, 1);

  // RM 99: menu tidak pernah ditolak; meja ke-61 dan dapur ke-5 dibatasi
  const meja99Fail = await callWorker(worker, env, '/api/meja/create', 'POST', { kode_warung: 'KM-Q-99', data: { nama: 'Meja 61' } }, h99);
  assert.strictEqual(meja99Fail.status, 403, 'RM 99 meja ke-61 ditolak kuota_penuh');
  assert.strictEqual(meja99Fail.body.kode, 'kuota_penuh');
  assert.strictEqual(meja99Fail.body.jenis, 'meja');
  const menu99Ok = await callWorker(worker, env, '/api/menu/create', 'POST', { kode_warung: 'KM-Q-99', data: { nama: 'Menu 501', harga: 15, dapur: 'D99-0', cara_stok: 'porsi', stok: 0 } }, h99);
  assert.strictEqual(menu99Ok.status, 200, 'RM 99 menu ke-501 lolos');
  const dap99Fail = await callWorker(worker, env, '/api/dapur/create', 'POST', { kode_warung: 'KM-Q-99', data: { nama: 'D99-4' } }, h99);
  assert.strictEqual(dap99Fail.status, 403);
  assert.strictEqual(dap99Fail.body.kode, 'kuota_penuh');
  assert.strictEqual(dap99Fail.body.jenis, 'dapur');

  // 4) Cabang pilih paket sendiri: 99, 29, tolak TRIAL, dan aktivasi tidak mengubah kuota diam-diam
  const cbTrial = await callWorker(worker, env, '/api/cabang/buat', 'POST', { kode_warung: 'KM-IND-59', nama_cabang: 'Cabang Trial', email_bos: 'induk@test.com', tier: 'TRIAL' }, hInd);
  assert.strictEqual(cbTrial.status, 400, 'Cabang TRIAL harus ditolak');

  const cb99Res = await callWorker(worker, env, '/api/cabang/buat', 'POST', { kode_warung: 'KM-IND-59', nama_cabang: 'Cabang 99', email_bos: 'induk@test.com', tier: 'RM 99' }, hInd);
  assert.strictEqual(cb99Res.status, 200);
  const cb99 = cb99Res.body.cabang;
  assert.strictEqual(cb99.tier, 'RM 99');
  assert.strictEqual(cb99.max_kasir, 1);
  assert.strictEqual(cb99.max_pelayan, 7);
  assert.strictEqual(cb99.max_dapur, 4);
  assert.strictEqual(cb99.max_staf_dapur, 4);
  assert.strictEqual(cb99.max_meja, 60);
  assert.strictEqual(cb99.max_menu, 999999);
  assert.strictEqual(cb99.katalog, 1);
  assert.strictEqual(cb99Res.body.harga_bulanan, 99);
  assert.strictEqual(cb99Res.body.harga_tahunan, 990);

  const cb29Res = await callWorker(worker, env, '/api/cabang/buat', 'POST', { kode_warung: 'KM-IND-59', nama_cabang: 'Cabang 29', email_bos: 'induk@test.com', tier: 'RM 29' }, hInd);
  assert.strictEqual(cb29Res.status, 200);
  const cb29 = cb29Res.body.cabang;
  assert.strictEqual(cb29.tier, 'RM 29');
  assert.strictEqual(cb29.max_kasir, 1);
  assert.strictEqual(cb29.max_pelayan, 1);
  assert.strictEqual(cb29.max_dapur, 2);
  assert.strictEqual(cb29.max_staf_dapur, 2);
  assert.strictEqual(cb29.max_meja, 15);
  assert.strictEqual(cb29.max_menu, 100);
  assert.strictEqual(cb29.katalog, 0);
  assert.strictEqual(cb29Res.body.harga_bulanan, 29);
  assert.strictEqual(cb29Res.body.harga_tahunan, 290);

  // Tagihan & aktivasi cabang 99 (bahkan tanpa mengirim tier eksplisit) tetap pakai tier RM 99, harga RM 99, kuota RM 99
  const { createShopSession: cssCab } = await getWorkerMod();
  const hCb99 = { 'X-Shop-Token': await cssCab(env, { kode_warung: cb99.kode_warung, peran: 'bos', nama: 'BOS' }) };
  const hCb29 = { 'X-Shop-Token': await cssCab(env, { kode_warung: cb29.kode_warung, peran: 'bos', nama: 'BOS' }) };
  const pay99 = await callWorker(worker, env, '/api/perpanjang/request', 'POST', { kode_warung: cb99.kode_warung, paket: 'Aktivasi Cabang', tambah_hari: 30 }, hCb99);
  assert.strictEqual(pay99.status, 200);
  assert.strictEqual(pay99.body.tier, 'RM 99');
  assert.strictEqual(pay99.body.harga_paket, 99);
  const req99Id = pay99.body.row.id || pay99.body.row.$id;
  const meta99Row = env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + req99Id);
  const meta99 = JSON.parse(meta99Row.value);
  meta99.status = 'Menunggu Verifikasi';
  meta99.bukti_bayar = sampleProof;
  meta99.jumlah_dibayar = 99;
  meta99Row.value = JSON.stringify(meta99);
  const req99Row = env.DB._tables.perpanjang_requests.find((r) => r.id === req99Id);
  if (req99Row) req99Row.status = 'Menunggu Verifikasi';
  const appr99 = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', { reqId: req99Id, kode: cb99.kode_warung, hari: 30 }, admHdr);
  assert.strictEqual(appr99.status, 200);
  const cb99After = env.DB._tables.licenses.find((l) => l.kode_warung === cb99.kode_warung);
  assert.strictEqual(cb99After.tier, 'RM 99');
  assert.strictEqual(cb99After.max_kasir, 1);
  assert.strictEqual(cb99After.max_meja, 60);
  assert.strictEqual(cb99After.max_menu, 999999);
  assert.strictEqual(cb99After.katalog, 1);

  // Tagihan & aktivasi cabang 29 pakai harga RM 29 dan kuota RM 29
  const pay29 = await callWorker(worker, env, '/api/perpanjang/request', 'POST', { kode_warung: cb29.kode_warung, paket: 'Aktivasi Cabang', tambah_hari: 30 }, hCb29);
  assert.strictEqual(pay29.status, 200);
  assert.strictEqual(pay29.body.tier, 'RM 29');
  assert.strictEqual(pay29.body.harga_paket, 29);
  const req29Id = pay29.body.row.id || pay29.body.row.$id;
  const meta29Row = env.DB._tables.settings.find((s) => s.key === 'pay_meta_perpanjang_' + req29Id);
  const meta29 = JSON.parse(meta29Row.value);
  meta29.status = 'Menunggu Verifikasi';
  meta29.bukti_bayar = sampleProof;
  meta29.jumlah_dibayar = 29;
  meta29Row.value = JSON.stringify(meta29);
  const req29Row = env.DB._tables.perpanjang_requests.find((r) => r.id === req29Id);
  if (req29Row) req29Row.status = 'Menunggu Verifikasi';
  const appr29 = await callWorker(worker, env, '/api/admin/perpanjang/approve', 'POST', { reqId: req29Id, kode: cb29.kode_warung, hari: 30 }, admHdr);
  assert.strictEqual(appr29.status, 200);
  const cb29After = env.DB._tables.licenses.find((l) => l.kode_warung === cb29.kode_warung);
  assert.strictEqual(cb29After.tier, 'RM 29');
  assert.strictEqual(cb29After.max_kasir, 1);
  assert.strictEqual(cb29After.max_meja, 15);
  assert.strictEqual(cb29After.max_menu, 100);
  assert.strictEqual(cb29After.katalog, 0);

  // 5) UI bos.html punya pilihan paket cabang + bos.js tangani kuota_penuh & kirim tier
  const bosHtml = fsMod.readFileSync(pathMod.join(__dirname, '..', 'bos.html'), 'utf8');
  assert.ok(/id="inCabangTier"/.test(bosHtml), 'bos.html harus punya dropdown inCabangTier');
  assert.ok(/value="RM 29"/.test(bosHtml) && /value="RM 59"/.test(bosHtml) && /value="RM 99"/.test(bosHtml), 'Pilihan paket cabang harus lengkap 29/59/99');

  const uiAlerts = [];
  const uiConfirms = [];
  const uiHits = [];
  const uiEls = {
    inCabangNama: { value: 'Cabang UI', focus() {} },
    inCabangEmail: { value: 'induk@test.com', focus() {} },
    inCabangTier: { value: 'RM 99' },
    cabangInfo: { textContent: '' },
    listCabangBos: { innerHTML: '' },
    ringkasanGabunganCabang: { innerHTML: '', classList: { add() {}, remove() {} } },
  };
  const uiCtx = makeBrowserEnv();
  const uiLoc = { href: 'bos.html', search: '', pathname: '/bos.html', origin: 'https://example.test' };
  uiCtx.location = uiLoc;
  uiCtx.window.location = uiLoc;
  uiCtx.alert = (m) => uiAlerts.push(String(m));
  uiCtx.confirm = (m) => { uiConfirms.push(String(m)); return true; };
  uiCtx.document.getElementById = (id) => uiEls[id] || null;
  uiCtx.document.querySelector = () => null;
  uiCtx.document.querySelectorAll = () => [];
  uiCtx.document.addEventListener = () => {};
  uiCtx.fetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : {};
    uiHits.push({ url, body });
    if (url === '/api/cabang/buat') {
      return { ok: true, status: 200, json: async () => ({ ok: true, cabang: { kode_warung: 'KM-UI-99', nama_warung: 'Cabang UI', tier: 'RM 99' }, harga_bulanan: 99, disalin: { menus: 1, dapurs: 1, mejas: 5 } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
  };
  loadScript(uiCtx, 'license.js');
  loadScript(uiCtx, 'bahasa-core.js');
  loadScript(uiCtx, 'offline.js');
  uiCtx.setKodeWarung('KM-Q-29');
  uiCtx.kmSetShopToken('KM-Q-29', 'bos', 'tok');
  loadBootedModule(uiCtx, 'bos.js');
  await new Promise((r) => setTimeout(r, 10));

  vm.runInContext(`LISENSI = { kode_warung: 'KM-Q-29', aktif: true, tier: 'RM 29' };`, uiCtx);
  await vm.runInContext(`bikinCabangBaru(null)`, uiCtx);
  const cbCall = uiHits.find((h) => h.url === '/api/cabang/buat');
  assert.ok(cbCall && cbCall.body.tier === 'RM 99', 'bikinCabangBaru harus mengirim tier pilihan user');

  uiLoc.href = 'bos.html'; uiConfirms.length = 0; uiAlerts.length = 0;
  vm.runInContext(`tanganiErrorBos({ status: 403, message: 'Kuota Meja penuh (15/15).', data: { kode: 'kuota_penuh', quotaFull: true, jenis: 'meja', batas: 15, terpakai: 15, error: 'Kuota Meja penuh (15/15). Silakan tambah kuota.' } }, 'Gagal tambah meja', null)`, uiCtx);
  assert.strictEqual(uiConfirms.length, 1, 'tanganiErrorBos kuota_penuh menawarkan tambah kuota');
  assert.strictEqual(uiLoc.href, 'tambahan.html', 'Konfirmasi kuota_penuh RM 29 menuju tambahan.html');
}

async function testHargaTotalOtoritatifDanSplit() {
  const { default: worker, hashPin } = await getWorkerMod();
  const KODE = 'KM-OTOR-1';
  const nowIso = new Date().toISOString();
  const pinBosHash = await hashPin('1111');
  const pinKasHash = await hashPin('2222');
  const pinPelHash = await hashPin('3333');
  const pinDapHash = await hashPin('4444');
  const env = makeMockWorkerEnv({
    tables: {
      licenses: [{
        id: 'lic_otor_1',
        kode_warung: KODE,
        nama_warung: 'Warung Otoritatif',
        aktif: 1,
        tier: 'RM 99',
        sampai_tanggal: '2099-12-31',
        pin_bos: pinBosHash,
        katalog: 1,
        max_kasir: 5,
        max_pelayan: 10,
        max_dapur: 5,
        max_meja: 999999,
        max_menu: 999999,
      }],
      stafs: [
        { id: 'st_o_kas', kedai: KODE, nama: 'Kasir Ani', peran: 'Kasir', pin: pinKasHash, dapur: '' },
        { id: 'st_o_pel', kedai: KODE, nama: 'Pelayan Budi', peran: 'Pelayan', pin: pinPelHash, dapur: '' },
        { id: 'st_o_dap', kedai: KODE, nama: 'Koki Cici', peran: 'Dapur', pin: pinDapHash, dapur: 'Dapur 1' },
      ],
      menus: [
        { id: 'mn_o_nasi', kedai: KODE, nama: 'Nasi Lemak', harga: 12, modal: 6, dapur: 'Dapur 1', kategori: 'Makan', stok: 100, diskon: 0, cara_stok: 'porsi' },
        { id: 'mn_o_teh', kedai: KODE, nama: 'Teh Tarik', harga: 5, modal: 2, dapur: 'Dapur 1', kategori: 'Minum', stok: 100, diskon: 0, cara_stok: 'porsi' },
      ],
      mejas: [{ id: 'mj_o_1', kedai: KODE, nama: 'Meja 1' }],
      settings: [
        { id: 'set_o_tz', key: 'tz_' + KODE, value: JSON.stringify({ tz: 'Asia/Kuala_Lumpur' }), created_at: nowIso, updated_at: nowIso },
        { id: 'set_o_cur', key: 'mata_uang_' + KODE, value: JSON.stringify('MYR'), created_at: nowIso, updated_at: nowIso },
        { id: 'set_o_tax', key: 'pajak_' + KODE, value: JSON.stringify({ mode: 'ms', pajakPersen: 6, servicePersen: 10, termasukPajak: false, serviceHanyaDineIn: true }), created_at: nowIso, updated_at: nowIso },
      ],
      orders: [],
      logs: [],
      pergerakan_stok: [],
    },
  });

  const tokBos = (await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '1111', peran: 'bos' })).body.token;
  const tokKas = (await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '2222', peran: 'kasir' })).body.token;
  const tokPel = (await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '3333', peran: 'pelayan' })).body.token;
  const tokDap = (await callWorker(worker, env, '/api/auth/login-pin', 'POST', { kode_warung: KODE, pin: '4444', peran: 'dapur' })).body.token;
  const hBos = { 'X-Shop-Token': tokBos };
  const hKas = { 'X-Shop-Token': tokKas };
  const hPel = { 'X-Shop-Token': tokPel };
  const hDap = { 'X-Shop-Token': tokDap };

  // 1) Pelayan & Katalog kirim harga 0.01 lewat API langsung -> total tetap harga menu DB
  const pelCheap = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-O-PEL-CHEAP',
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_o_nasi', qty: 2, status: 'baru', harga: '0.01', total: '0.02', pelayan: 'Pelayan Budi' },
  }, hPel);
  assert.strictEqual(pelCheap.status, 200);
  assert.strictEqual(Number(pelCheap.body.row.harga), 12);
  assert.strictEqual(Number(pelCheap.body.row.total), 24);
  assert.strictEqual(pelCheap.body.priceAdjusted, true);
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'SELISIH_TOTAL_ORDER' && String(l.detail).includes('ORD-O-PEL-CHEAP')));

  const katCheap = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    source: 'katalog',
    rowId: 'ORD-O-KAT-CHEAP',
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_o_nasi', qty: 1, harga: '0.01', total: '0.01', pelayan: 'QR: Tamu' },
  });
  assert.strictEqual(katCheap.status, 200);
  assert.strictEqual(katCheap.body.row.status, 'tunggu');
  assert.strictEqual(Number(katCheap.body.row.harga), 12);
  assert.strictEqual(Number(katCheap.body.row.total), 12);
  assert.strictEqual(katCheap.body.priceAdjusted, true);
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'SELISIH_TOTAL_ORDER' && String(l.detail).includes('ORD-O-KAT-CHEAP')));

  // 2) Pelayan, Dapur, dan Katalog ditolak ubah harga/total/diskon/items di /api/order/update
  for (const [label, hdr] of [['pelayan', hPel], ['dapur', hDap]]) {
    const rHarga = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ORD-O-PEL-CHEAP', data: { harga: '0.01', total: '0.02' } }, hdr);
    assert.strictEqual(rHarga.status, 403, `${label} harus ditolak ubah harga/total`);
    const rDisc = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ORD-O-PEL-CHEAP', data: { diskon: 50 } }, hdr);
    assert.strictEqual(rDisc.status, 403, `${label} harus ditolak beri diskon`);
    const rDm = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ORD-O-PEL-CHEAP', data: { diskon_manual: 5 } }, hdr);
    assert.strictEqual(rDm.status, 403, `${label} harus ditolak beri diskon_manual`);
    const rItems = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, id: 'ORD-O-PEL-CHEAP', data: { items: JSON.stringify({ tip: 'takeaway' }) } }, hdr);
    assert.strictEqual(rItems.status, 403, `${label} harus ditolak ubah items/tipe`);
  }
  const katUpd = await callWorker(worker, env, '/api/order/update', 'POST', { kode_warung: KODE, source: 'katalog', id: 'ORD-O-KAT-CHEAP', data: { harga: '0.01', total: '0.01' } });
  assert.ok(katUpd.status === 401 || katUpd.status === 403, 'Katalog tanpa sesi staf harus ditolak di /api/order/update');
  const katSplit = await callWorker(worker, env, '/api/order/split', 'POST', { kode_warung: KODE, source: 'katalog', id: 'ORD-O-PEL-CHEAP', qtyBayar: 1, total: '1' });
  assert.ok(katSplit.status === 401 || katSplit.status === 403, 'Katalog harus ditolak di /api/order/split');

  // 3) Kasir tambah item -> total naik sesuai harga database
  const kasAdd = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-O-KAS-TEH',
    data: { meja: 'Meja 1', menu: 'Teh Tarik', menu_id: 'mn_o_teh', qty: 3, status: 'baru', harga: '1', total: '3', pelayan: 'Kasir Ani' },
  }, hKas);
  assert.strictEqual(kasAdd.status, 200);
  assert.strictEqual(Number(kasAdd.body.row.harga), 5);
  assert.strictEqual(Number(kasAdd.body.row.total), 15);
  assert.strictEqual(kasAdd.body.priceAdjusted, true);

  // 4) Harga menu diubah sesudah pesanan dibuat -> item lama tetap snapshot (12), item baru pakai harga baru (20)
  const menuRow = env.DB._tables.menus.find((m) => m.id === 'mn_o_nasi');
  menuRow.harga = 20;
  const kasNew = await callWorker(worker, env, '/api/order/create', 'POST', {
    kode_warung: KODE,
    rowId: 'ORD-O-NEW-20',
    data: { meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_o_nasi', qty: 1, status: 'baru', harga: '12', total: '12', pelayan: 'Kasir Ani' },
  }, hKas);
  assert.strictEqual(kasNew.status, 200);
  assert.strictEqual(Number(kasNew.body.row.harga), 20, 'Item baru harus pakai harga menu DB terbaru (20)');
  assert.strictEqual(Number(kasNew.body.row.total), 20);
  assert.strictEqual(kasNew.body.priceAdjusted, true);

  // Update item lama oleh kasir dengan percobaan harga 0.01 -> tetap snapshot 12 (2x12=24) dan log selisih
  const updOldSnap = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-PEL-CHEAP',
    data: { harga: '0.01', total: '0.02' },
  }, hKas);
  assert.strictEqual(updOldSnap.status, 200);
  assert.strictEqual(updOldSnap.body.priceAdjusted, true);
  assert.strictEqual(Number(updOldSnap.body.row.harga), 12, 'Item lama wajib mempertahankan harga snapshot 12');
  assert.strictEqual(Number(updOldSnap.body.row.total), 24, 'Item lama subtotal tetap 24 bukan 40 atau 0.02');
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'SELISIH_TOTAL_ORDER' && String(l.detail).includes('Update order ORD-O-PEL-CHEAP')));

  // 5) Diskon manual oleh pelayan ditolak (di atas), oleh kasir/bos diterima & tercatat siapa + berapa; > subtotal ditolak
  const dmTooBig = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-KAS-TEH',
    data: { diskon_manual: 99 },
  }, hKas);
  assert.strictEqual(dmTooBig.status, 400);
  assert.strictEqual(dmTooBig.body.code, 'DISKON_INVALID');

  const dmOk = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-KAS-TEH',
    data: { diskon_manual: 3 },
  }, hKas);
  assert.strictEqual(dmOk.status, 200);
  assert.strictEqual(Number(dmOk.body.row.total), 12, '3x5=15 dikurangi diskon manual 3 = 12');
  const dmLog = env.DB._tables.logs.find((l) => l.aksi === 'DISKON_MANUAL' && String(l.detail).includes('ORD-O-KAS-TEH'));
  assert.ok(dmLog, 'Diskon manual kasir wajib tercatat di logs');
  assert.ok(String(dmLog.oleh).includes('Kasir Ani') && String(dmLog.detail).includes('diskon_manual=3'), 'Log diskon harus mencatat siapa dan berapa');

  // Diskon persen oleh bos juga tercatat
  const dpBos = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-NEW-20',
    data: { diskon: 10 },
  }, hBos);
  assert.strictEqual(dpBos.status, 200);
  assert.strictEqual(Number(dpBos.body.row.diskon), 10);
  assert.strictEqual(Number(dpBos.body.row.harga), 18);
  assert.strictEqual(Number(dpBos.body.row.total), 18);
  assert.ok(env.DB._tables.logs.some((l) => l.aksi === 'DISKON_MANUAL' && String(l.detail).includes('ORD-O-NEW-20') && String(l.detail).includes('0% -> 10%')));

  // 6) Split: kurang/lebih ditolak, array splits tidak pas ditolak, pas lolos (tetap harga snapshot 12 + svc 10% + SST 6% = 13.99), dobel bayar ditolak
  const spLess = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-PEL-CHEAP',
    qtyBayar: 1,
    rowId: 'ORD-O-SP-LESS',
    total: '10.00',
    sisaTotal: '12',
  }, hKas);
  assert.strictEqual(spLess.status, 400);
  assert.strictEqual(spLess.body.code, 'SPLIT_TOTAL_MISMATCH');
  assert.strictEqual(spLess.body.serverTotal, 13.99);

  const spMore = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-PEL-CHEAP',
    qtyBayar: 1,
    rowId: 'ORD-O-SP-MORE',
    total: '14.50',
    sisaTotal: '12',
  }, hKas);
  assert.strictEqual(spMore.status, 400);
  assert.strictEqual(spMore.body.code, 'SPLIT_TOTAL_MISMATCH');

  const spBadArr = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-PEL-CHEAP',
    qtyBayar: 1,
    rowId: 'ORD-O-SP-ARR',
    splits: [10, 10], // harus 27.98
  }, hKas);
  assert.strictEqual(spBadArr.status, 400);
  assert.strictEqual(spBadArr.body.code, 'SPLIT_TOTAL_MISMATCH');

  const spExact = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-PEL-CHEAP',
    qtyBayar: 1,
    rowId: 'ORD-O-SP-OK',
    kasir: 'Kasir Ani',
    bayar: 'Tunai',
    total: '13.99',
    sisaTotal: '12',
    splits: [13.99, 13.99],
  }, hKas);
  assert.strictEqual(spExact.status, 200);
  assert.strictEqual(spExact.body.originalRow.qty, 1);
  assert.strictEqual(Number(spExact.body.originalRow.total), 12);
  assert.strictEqual(Number(spExact.body.row.harga), 12, 'Split harus memakai snapshot harga 12 bukan harga menu baru 20');
  assert.strictEqual(Number(spExact.body.row.total), 13.99);

  // Double pay: sisa qty sekarang tinggal 1 -> split qtyBayar=1 lagi harus ditolak (qtyBayar >= origQty)
  const spDouble = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-PEL-CHEAP',
    qtyBayar: 1,
    rowId: 'ORD-O-SP-DOUBLE',
    total: '13.99',
  }, hKas);
  assert.strictEqual(spDouble.status, 400);
  assert.strictEqual(spDouble.body.code, 'SPLIT_QTY_EXCEEDED');

  // 7) Ubah pesanan yang sudah dibayar (selesai) ditolak 409
  const updPaid = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-SP-OK',
    data: { total: '1.00', harga: '1.00' },
  }, hBos);
  assert.strictEqual(updPaid.status, 409);
  assert.strictEqual(updPaid.body.code, 'ORDER_LOCKED');

  const updPaidStatus = await callWorker(worker, env, '/api/order/update', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-SP-OK',
    data: { status: 'batal' },
  }, hBos);
  assert.strictEqual(updPaidStatus.status, 409);
  assert.strictEqual(updPaidStatus.body.code, 'ORDER_LOCKED');

  const splitPaid = await callWorker(worker, env, '/api/order/split', 'POST', {
    kode_warung: KODE,
    id: 'ORD-O-SP-OK',
    qtyBayar: 1,
  }, hBos);
  assert.strictEqual(splitPaid.status, 409);
  assert.strictEqual(splitPaid.body.code, 'ORDER_LOCKED');

  // 8) UI kasir.js: tampilkan pesan jelas & angka terbaru saat server menolak split / menyesuaikan harga
  const kasirAlerts = [];
  const kasirEls = {
    kasirMsg: { textContent: '', className: '' },
    kasirOrderMsg: { textContent: '', className: '' },
    strukPrint: { innerText: '' },
    strukInfo: { innerText: '' },
    modalStruk: { style: { display: '' }, classList: { add() {}, remove() {} } },
    modalSplit: { style: { display: '' }, classList: { add() {}, remove() {} } },
    splitTitle: { innerText: '' },
    splitDiskon: { value: '' },
    splitBayarInp: { value: '50' },
    splitItemsArea: { innerHTML: '' },
    splitTotalInfo: { innerText: '' },
    splitBayarArea: { style: { display: '' } },
    splitKembalianInfo: { innerText: '' },
    btnProsesSplit: { disabled: false, textContent: 'Bayar Split' },
    pilihKasirArea: { innerHTML: '' },
    pilihBayarArea: { innerHTML: '' },
    listKasir: { innerHTML: '' },
    statusKonek: { innerHTML: '' },
    lastUpdate: { innerText: '' },
  };
  let reloadedOrders = 0;
  const kCtx = makeBrowserEnv();
  kCtx.alert = (m) => kasirAlerts.push(String(m));
  kCtx.document.getElementById = (id) => kasirEls[id] || null;
  kCtx.document.querySelectorAll = (sel) => sel === '.split-chk'
    ? [{ checked: true, getAttribute: () => 'ORD-UI-1' }]
    : [];
  kCtx.document.querySelector = (sel) => sel.includes('ORD-UI-1') ? { value: '1' } : null;
  kCtx.document.addEventListener = () => {};
  kCtx.fetch = async (url) => {
    if (url === '/api/order/split') {
      return {
        ok: false,
        status: 400,
        json: async () => ({
          ok: false,
          code: 'SPLIT_TOTAL_MISMATCH',
          error: 'Total split (10) tidak sesuai total server (13.99).',
          serverTotal: 13.99,
          serverSisaTotal: 12,
        }),
      };
    }
    if (url === '/api/order/list') {
      reloadedOrders++;
      return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, rows: [] }) };
  };
  loadScript(kCtx, 'license.js');
  loadScript(kCtx, 'bahasa-core.js');
  loadScript(kCtx, 'offline.js');
  kCtx.setKodeWarung(KODE);
  kCtx.kmSetShopToken(KODE, 'kasir', 'tok-ui');
  loadBootedModule(kCtx, 'kasir.js');
  await new Promise((r) => setTimeout(r, 10));
  vm.runInContext(`
    db.stafs = [{ id: 's1', n: 'Kasir Ani', p: 'Kasir' }];
    stafKasirDipilih = 'Kasir Ani';
    bayarDipilih = 'Tunai';
    _splitMeja = 'Meja 1';
    db.orders = [{ id: 'ORD-UI-1', meja: 'Meja 1', menu: 'Nasi Lemak', menu_id: 'mn_o_nasi', qty: 2, status: 'baru', harga: 12, harga_asli: 12, total: 24, diskon: 0 }];
  `, kCtx);
  await vm.runInContext(`prosesSplitBill()`, kCtx);
  assert.ok(kasirEls.kasirMsg.textContent.includes('13.99'), 'Pesan kasir harus memuat angka terbaru dari server (13.99)');
  assert.ok(kasirEls.kasirMsg.className.includes('err'), 'Pesan penolakan harus ditandai error');
  assert.ok(kasirAlerts.some((a) => a.includes('13.99')), 'Alert kasir harus memuat angka terbaru dari server');
  assert.ok(reloadedOrders >= 1, 'Kasir harus memuat ulang daftar order setelah server menolak split');
}

  await testVerifikasiKatalogDanStok();
  await testAturanAddonPerTier();
  await testKuotaServerCabangDanPro();
  await testHargaTotalOtoritatifDanSplit();
  console.log('ALL_TESTS_PASSED (51/51 suites)');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
