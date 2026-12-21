import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = path.join(ROOT, 'tests');

// File Playwright/E2E dan harness yang dikecualikan dari npm test
const EXCLUDED = new Map([
  ['alur-warung-pertama.test.js', 'Playwright/E2E browser test (butuh Chromium & server E2E)'],
  ['klik-semua.test.js', 'Playwright/E2E browser test (butuh Chromium & server E2E)'],
  ['audit_d1_harness.mjs', 'Helper/harness D1 (bukan file tes yang dijalankan langsung)'],
]);

function isNodeTestFile(filename) {
  return /\.test\.(js|mjs)$/.test(filename);
}

const allEntries = fs.readdirSync(TESTS_DIR).sort();
const testFiles = [];
const skippedFiles = [];

for (const name of allEntries) {
  const full = path.join(TESTS_DIR, name);
  if (!fs.statSync(full).isFile()) continue;
  if (EXCLUDED.has(name)) {
    skippedFiles.push({ name, reason: EXCLUDED.get(name) });
    continue;
  }
  if (!isNodeTestFile(name)) {
    skippedFiles.push({ name, reason: 'Bukan file *.test.js / *.test.mjs' });
    continue;
  }
  testFiles.push(name);
}

console.log(`Menjalankan ${testFiles.length} file tes Node (${skippedFiles.length} dikecualikan)...`);
for (const s of skippedFiles) {
  console.log(`  SKIP: tests/${s.name} — ${s.reason}`);
}

const failed = [];
const passed = [];
const totalTestCounts = [];

for (const name of testFiles) {
  const rel = path.join('tests', name);
  process.stdout.write(`\n=== RUN ${rel} ===\n`);
  const res = spawnSync(process.execPath, [rel], {
    cwd: ROOT,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 20 * 1024 * 1024,
  });
  const combined = (res.stdout || '') + (res.stderr || '');
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);

  if (res.status !== 0 || res.error) {
    failed.push({ name: rel, status: res.status, error: res.error ? res.error.message : '' });
  } else {
    passed.push(rel);
    // Try to extract reported count from stdout for summary visibility
    const countInfo = extractTestCount(combined);
    totalTestCounts.push({ name: rel, count: countInfo });
  }
}

function extractTestCount(text) {
  let m;
  if ((m = text.match(/ALL_TESTS_PASSED\s*\((\d+)\/\d+\s+suites?\)/i))) return `${m[1]} suite`;
  if ((m = text.match(/PAKET\d+_[A-Z_]*PASSED\s*\((\d+)\/\d+\s+tests?\)/i))) return `${m[1]} tes`;
  if ((m = text.match(/ALL\s+(\d+)\/\d+\s+[\w-]+\s+tests?\s+passed/i))) return `${m[1]} tes`;
  if ((m = text.match(/HASIL\s+[\w-]+:\s*(\d+)\/\d+\s+lulus/i))) return `${m[1]} tes`;
  if ((m = text.match(/HASIL\s+[\w-]+:\s*(\d+)\s+lulus/i))) return `${m[1]} tes`;
  if ((m = text.match(/Total:\s*\d+,\s*Passed:\s*(\d+),\s*Failed:\s*0/i))) return `${m[1]} tes`;
  if ((m = text.match(/^#\s*pass\s+(\d+)/m))) return `${m[1]} tes`;
  const passLines = (text.match(/^\s*PASS:/gm) || []).length;
  if (passLines > 0) return `${passLines} tes`;
  return '1 tes';
}

console.log('\n========================================');
console.log(`RINGKASAN: ${passed.length}/${testFiles.length} file lulus, ${failed.length} gagal, ${skippedFiles.length} dikecualikan`);
for (const tc of totalTestCounts) {
  console.log(`  OK   ${tc.name} (${tc.count})`);
}
for (const f of failed) {
  console.log(`  FAIL ${f.name} (exit=${f.status}${f.error ? ', ' + f.error : ''})`);
}

if (failed.length > 0) {
  process.exit(1);
}
