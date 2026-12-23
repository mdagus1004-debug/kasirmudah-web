import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseCacheName(swSrc) {
  const m = String(swSrc || '').match(/const\s+CACHE\s*=\s*'([^']+)'/);
  return m ? m[1] : '';
}

function parseCoreVersionMap(swSrc) {
  const map = new Map();
  const coreMatch = String(swSrc || '').match(/const\s+CORE\s*=\s*\[([\s\S]*?)\];/);
  if (!coreMatch) return map;
  for (const m of coreMatch[1].matchAll(/'([^']+)'/g)) {
    const entry = m[1];
    const [file, q] = entry.split('?');
    if (!file || file === './') continue;
    const vm = q ? q.match(/(?:^|&)v=([^&]+)/) : null;
    map.set(file, vm ? vm[1] : '');
  }
  return map;
}

function parseLangVersion(coreSrc) {
  const m = String(coreSrc || '').match(/var\s+LANG_VERSION\s*=\s*'([^']+)'/);
  return m ? m[1] : '';
}

function parseHtmlAssetVersion(htmlSrc, assetFile) {
  const escaped = assetFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = String(htmlSrc || '').match(new RegExp(`(?:src|href)="${escaped}\\?v=([^"&]+)"`));
  return m ? m[1] : '';
}

export function isGuardedAsset(filePath, coreMap) {
  if (!filePath || filePath.includes('/')) return false;
  if (filePath === 'sw.js') return false;
  if (!/\.(js|css)$/i.test(filePath)) return false;
  if (/^lang-(?:ms|id|en)\.js$/i.test(filePath)) return true;
  if (/\.css$/i.test(filePath)) return true;
  if (coreMap && coreMap.has(filePath)) return true;
  if (filePath === 'bayar-lisensi.js') return true;
  return false;
}

export function cekPerubahanVersi({
  changedFiles = [],
  oldSwSrc = '',
  newSwSrc = '',
  oldCoreSrc = '',
  newCoreSrc = '',
  oldHtmlMap = {},
  newHtmlMap = {},
}) {
  const oldCache = parseCacheName(oldSwSrc);
  const newCache = parseCacheName(newSwSrc);
  const oldCoreMap = parseCoreVersionMap(oldSwSrc);
  const newCoreMap = parseCoreVersionMap(newSwSrc);

  const guardedChanged = changedFiles.filter((f) => isGuardedAsset(f, newCoreMap) || isGuardedAsset(f, oldCoreMap));
  if (guardedChanged.length === 0) {
    return { ok: true, skipped: true, reason: 'Tidak ada aset JS/CSS/kamus statis yang berubah.', violations: [] };
  }

  if (oldCache && newCache && oldCache !== newCache) {
    return { ok: true, bumpedCache: true, oldCache, newCache, guardedChanged, violations: [] };
  }

  const oldLangVer = parseLangVersion(oldCoreSrc);
  const newLangVer = parseLangVersion(newCoreSrc);
  const violations = [];

  for (const file of guardedChanged) {
    if (/^lang-(?:ms|id|en)\.js$/i.test(file)) {
      if (!oldLangVer || !newLangVer || oldLangVer === newLangVer) {
        violations.push({
          file,
          reason: `LANG_VERSION di bahasa-core.js tetap '${newLangVer || '(kosong)'}' dan CACHE sw.js tetap '${newCache}'`,
        });
      }
      continue;
    }

    if (newCoreMap.has(file) || oldCoreMap.has(file)) {
      const ov = oldCoreMap.get(file) || '';
      const nv = newCoreMap.get(file) || '';
      if (!ov || !nv || ov === nv) {
        violations.push({
          file,
          reason: `?v= di sw.js CORE tetap '${nv || '(tanpa ?v=)'}' dan CACHE sw.js tetap '${newCache}'`,
        });
      }
      continue;
    }

    // Aset di luar CORE (mis. bayar-lisensi.js): cek ?v= di HTML yang merujuknya
    let htmlBumped = false;
    for (const [page, newHtml] of Object.entries(newHtmlMap)) {
      const oldHtml = oldHtmlMap[page] || '';
      const ov = parseHtmlAssetVersion(oldHtml, file);
      const nv = parseHtmlAssetVersion(newHtml, file);
      if (ov && nv && ov !== nv) {
        htmlBumped = true;
        break;
      }
    }
    if (!htmlBumped) {
      violations.push({
        file,
        reason: `?v= tidak naik di HTML perujuk dan CACHE sw.js tetap '${newCache}'`,
      });
    }
  }

  return { ok: violations.length === 0, bumpedCache: false, oldCache, newCache, guardedChanged, violations };
}

function runGit(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function gitShowOrEmpty(ref, file) {
  try {
    return runGit(['show', `${ref}:${file}`]);
  } catch {
    return '';
  }
}

function main() {
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    console.log('SKIP cek-versi-cache: bukan repositori git (tidak ada .git).');
    process.exit(0);
  }

  const argBase = process.argv[2] || '';
  const envBefore = process.env.GITHUB_EVENT_BEFORE || '';
  const candidates = [];
  if (argBase) candidates.push(argBase);
  if (envBefore && !/^0+$/.test(envBefore)) candidates.push(envBefore);
  candidates.push('HEAD~1');

  let baseRef = '';
  for (const c of candidates) {
    try {
      runGit(['rev-parse', '--verify', `${c}^{commit}`]);
      baseRef = c;
      break;
    } catch {
      // coba kandidat berikutnya
    }
  }
  if (!baseRef) {
    console.log('SKIP cek-versi-cache: commit pembanding tidak tersedia (mis. commit pertama atau shallow clone).');
    process.exit(0);
  }

  const diffOut = runGit(['diff', '--name-only', baseRef, 'HEAD']);
  const changedFiles = diffOut ? diffOut.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];

  const htmlFiles = fs.readdirSync(ROOT).filter((f) => /\.html$/i.test(f));
  const oldHtmlMap = {};
  const newHtmlMap = {};
  for (const h of htmlFiles) {
    oldHtmlMap[h] = gitShowOrEmpty(baseRef, h);
    newHtmlMap[h] = fs.readFileSync(path.join(ROOT, h), 'utf8');
  }

  const result = cekPerubahanVersi({
    changedFiles,
    oldSwSrc: gitShowOrEmpty(baseRef, 'sw.js'),
    newSwSrc: fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'),
    oldCoreSrc: gitShowOrEmpty(baseRef, 'bahasa-core.js'),
    newCoreSrc: fs.readFileSync(path.join(ROOT, 'bahasa-core.js'), 'utf8'),
    oldHtmlMap,
    newHtmlMap,
  });

  if (result.ok) {
    if (result.skipped) {
      console.log(`OK cek-versi-cache: ${result.reason}`);
    } else if (result.bumpedCache) {
      console.log(`OK cek-versi-cache: CACHE sw.js naik ${result.oldCache} -> ${result.newCache} (${result.guardedChanged.length} aset berubah).`);
    } else {
      console.log(`OK cek-versi-cache: seluruh ${result.guardedChanged.length} aset berubah sudah menaikkan ?v=.`);
    }
    process.exit(0);
  }

  console.error('GAGAL cek-versi-cache: ada file JS/CSS/kamus berubah tanpa menaikkan ?v= atau CACHE sw.js:');
  for (const v of result.violations) {
    console.error(`  - ${v.file}: ${v.reason}`);
  }
  process.exit(1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
