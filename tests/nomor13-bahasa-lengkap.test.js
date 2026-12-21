import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();

function loadBahasaContext(initialStorage = {}) {
  const store = new Map(Object.entries(initialStorage));
  let reloadCount = 0;
  let autoTranslateCount = 0;
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
  };
  const doc = {
    documentElement: { lang: 'ms' },
    title: '',
    addEventListener() {},
    querySelectorAll() {
      autoTranslateCount++;
      return [];
    },
    getElementById() { return null; },
  };
  const sandbox = {
    window: null,
    document: doc,
    localStorage,
    location: { reload() { reloadCount++; } },
    console,
    fetch: async () => ({ ok: false, json: async () => ({}) }),
  };
  sandbox.window = sandbox;
  const src = fs.readFileSync(path.join(ROOT, 'bahasa.js'), 'utf8');
  vm.runInNewContext(src, sandbox, { filename: 'bahasa.js' });
  return { sandbox, store, getReloadCount: () => reloadCount, getAutoTranslateCount: () => autoTranslateCount };
}

test('KAMUS_KASIRMUDAH lengkap di ms, id, dan en tanpa kunci hilang atau kosong', () => {
  const { sandbox } = loadBahasaContext();
  const kamus = sandbox.KAMUS_KASIRMUDAH;
  assert.ok(kamus && kamus.ms && kamus.id && kamus.en, 'ms/id/en harus ada');

  const langs = ['ms', 'id', 'en'];
  const allKeys = new Set();
  for (const lang of langs) {
    for (const k of Object.keys(kamus[lang])) allKeys.add(k);
  }
  assert.ok(allKeys.size >= 750, `Jumlah kunci terlalu sedikit: ${allKeys.size}`);

  const problems = [];
  for (const k of allKeys) {
    for (const lang of langs) {
      const val = kamus[lang][k];
      if (typeof val !== 'string' || val.trim() === '') {
        problems.push(`${lang}.${k}`);
      }
    }
  }
  assert.deepEqual(problems, [], `Kunci hilang atau kosong: ${problems.slice(0, 20).join(', ')}`);
});

test('bahasa.js tidak punya kunci duplikat di dalam blok ms, id, atau en', () => {
  const lines = fs.readFileSync(path.join(ROOT, 'bahasa.js'), 'utf8').split('\n');
  const seen = { ms: {}, id: {}, en: {} };
  let cur = null;
  for (const line of lines) {
    if (/^\s*ms\s*:\s*\{/.test(line)) { cur = 'ms'; continue; }
    if (/^\s*id\s*:\s*\{/.test(line)) { cur = 'id'; continue; }
    if (/^\s*en\s*:\s*\{/.test(line)) { cur = 'en'; continue; }
    if (cur && /^\s*\}\s*,?\s*$/.test(line)) { cur = null; continue; }
    if (!cur) continue;
    const stripped = line
      .replace(/'(?:\\.|[^'\\])*'/g, "''")
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    for (const m of stripped.matchAll(/(?:^|[{,])\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)) {
      const k = m[1];
      seen[cur][k] = (seen[cur][k] || 0) + 1;
    }
  }
  for (const lang of ['ms', 'id', 'en']) {
    const dups = Object.entries(seen[lang]).filter(([, n]) => n > 1).map(([k, n]) => `${k}(${n}x)`);
    assert.deepEqual(dups, [], `Duplikat di ${lang}: ${dups.join(', ')}`);
  }
});

test('semua data-i18n di menu.html, kasir.html, pelayan.html, dapur.html tersedia di ms/id/en', () => {
  const { sandbox } = loadBahasaContext();
  const kamus = sandbox.KAMUS_KASIRMUDAH;
  const files = ['menu.html', 'kasir.html', 'pelayan.html', 'dapur.html'];
  const missing = [];
  for (const file of files) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of html.matchAll(/data-i18n(?:-ph|-title|-html)?="([^"]+)"/g)) {
      const key = m[1];
      for (const lang of ['ms', 'id', 'en']) {
        if (typeof kamus[lang][key] !== 'string' || !kamus[lang][key].trim()) {
          missing.push(`${file}:${lang}.${key}`);
        }
      }
    }
  }
  assert.deepEqual(missing, [], `Atribut data-i18n belum ada di kamus: ${missing.join(', ')}`);
});

test('bahasa awal perangkat baru ikut negara kedai, dan pilihan manual selalu menang', () => {
  // Perangkat baru di kedai Malaysia -> ms
  const ctxMY = loadBahasaContext();
  const rMY = ctxMY.sandbox.terapkanBahasaAwalDariNegara('MY');
  assert.equal(rMY.bahasa, 'ms');
  assert.equal(ctxMY.sandbox.getBahasa(), 'ms');

  // Perangkat baru di kedai Indonesia -> id
  const ctxID = loadBahasaContext();
  const rID = ctxID.sandbox.terapkanBahasaAwalDariNegara('ID');
  assert.equal(rID.bahasa, 'id');
  assert.equal(rID.changed, true);
  assert.equal(ctxID.sandbox.getBahasa(), 'id');

  // Pengguna memilih manual bahasa Inggris -> tidak tertimpa negara MY maupun ID
  ctxID.sandbox.setBahasa('en');
  assert.equal(ctxID.store.get('bahasa_manual'), '1');
  assert.equal(ctxID.sandbox.getBahasa(), 'en');

  const afterMY = ctxID.sandbox.terapkanBahasaAwalDariNegara('MY');
  assert.equal(afterMY.manual, true);
  assert.equal(afterMY.changed, false);
  assert.equal(ctxID.sandbox.getBahasa(), 'en');

  const afterID = ctxID.sandbox.terapkanBahasaAwalDariNegara('ID');
  assert.equal(afterID.manual, true);
  assert.equal(afterID.changed, false);
  assert.equal(ctxID.sandbox.getBahasa(), 'en');
});

test('syncBahasaDariNegara tidak menimpa saat bahasa_manual=1 dan ikut /api/negara/get saat belum manual', async () => {
  const ctxAuto = loadBahasaContext();
  ctxAuto.sandbox.KM_IS_KATALOG_PAGE = true;
  ctxAuto.sandbox.fetch = async (url) => {
    assert.equal(url, '/api/negara/get');
    return {
      ok: true,
      json: async () => ({ ok: true, negara: 'ID' }),
    };
  };
  const r1 = await ctxAuto.sandbox.syncBahasaDariNegara('TEST01');
  assert.equal(r1.bahasa, 'id');
  assert.equal(r1.changed, true);
  assert.equal(ctxAuto.sandbox.getBahasa(), 'id');

  const ctxManual = loadBahasaContext({ bahasa_hp: 'en', bahasa_manual: '1' });
  ctxManual.sandbox.KM_IS_KATALOG_PAGE = true;
  let fetchCalled = false;
  ctxManual.sandbox.fetch = async () => { fetchCalled = true; return { ok: true, json: async () => ({ ok: true, negara: 'ID' }) }; };
  const r2 = await ctxManual.sandbox.syncBahasaDariNegara('TEST01');
  assert.equal(fetchCalled, false);
  assert.equal(r2.manual, true);
  assert.equal(ctxManual.sandbox.getBahasa(), 'en');
});

test('tidak ada alert literal mentah di kasir.js, pelayan.js, dapur.js, dan menu.html', () => {
  const targets = ['kasir.js', 'pelayan.js', 'dapur.js', 'menu.html'];
  const bad = [];
  for (const file of targets) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (/\balert\(\s*['"`]/.test(line)) {
        bad.push(`${file}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(bad, [], `Masih ada alert literal mentah:\n${bad.join('\n')}`);
});
