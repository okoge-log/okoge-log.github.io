import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { isValidBrandSlug, scanThumbsDir } from '../scripts/prepare-thumbs.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(rootDir, 'scripts', 'prepare-thumbs.mjs');

function makeThumbsDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-test-'));
  for (const [rel, bytes = 10] of Object.entries(files)) {
    const p = path.join(dir, rel);
    if (rel.endsWith('/')) {
      fs.mkdirSync(p, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.alloc(bytes));
  }
  return dir;
}

test('brand slug は英小文字・数字・ハイフンのみ (1 段)', () => {
  for (const ok of ['sidem', 'cinderella', 'million', 'shinycolors', 'brand-2', '765']) assert.equal(isValidBrandSlug(ok), true, ok);
  for (const ng of ['', 'SideM', 'a/b', '../x', '-x', 'a_b', 'a.b', ' sidem']) assert.equal(isValidBrandSlug(ng), false, ng);
});

test('scanThumbsDir は <brand>/<No>.webp を許可し README と画像無しを許容する', async () => {
  const dir = makeThumbsDir({ 'README.md': 5, 'sidem/1.webp': 100, 'sidem/54.webp': 100, 'cinderella/1.webp': 100 });
  const r = await scanThumbsDir(dir);
  assert.deepEqual(r.errors, []);
  assert.equal(r.imageCount, 3);
  assert.deepEqual([...r.brands.keys()].sort(), ['cinderella', 'sidem']);
  const empty = await scanThumbsDir(makeThumbsDir({ 'README.md': 5 }));
  assert.deepEqual(empty.errors, []);
  assert.equal(empty.imageCount, 0);
});

test('scanThumbsDir は thumbs 直下の webp・不正な slug・ネスト・命名違反・サイズ超過を不合格にする', async () => {
  const dir = makeThumbsDir({
    '1.webp': 10,
    'SideM/1.webp': 10,
    'sidem/01.webp': 10,
    'sidem/a.webp': 10,
    'sidem/sub/1.webp': 10,
    'million/1.webp': 3000,
  });
  const r = await scanThumbsDir(dir, { maxKb: 1 });
  const text = r.errors.join('\n');
  assert.match(text, /thumbs 直下.*thumbs\/1\.webp/);
  assert.match(text, /ブランドフォルダ名が不正.*SideM/);
  assert.match(text, /命名規則違反.*sidem\/01\.webp/);
  assert.match(text, /命名規則違反.*sidem\/a\.webp/);
  assert.match(text, /ネストは不可.*sidem\/sub/);
  assert.match(text, /サイズ上限.*million\/1\.webp/);
  assert.equal(r.errors.length, 6);
});

test('expect-max はブランド単位で数え、--brand 指定時はそのブランドだけ', async () => {
  const dir = makeThumbsDir({ 'sidem/1.webp': 10, 'sidem/3.webp': 10, 'cinderella/2.webp': 10 });
  const all = await scanThumbsDir(dir, { expectMax: 3 });
  assert.equal(all.warnings.length, 2);
  assert.match(all.warnings.find((w) => w.startsWith('sidem')), /sidem\/2\.webp/);
  assert.match(all.warnings.find((w) => w.startsWith('cinderella')), /cinderella\/1\.webp, cinderella\/3\.webp/);
  const one = await scanThumbsDir(dir, { expectMax: 3, brand: 'sidem' });
  assert.equal(one.warnings.length, 1);
  assert.match(one.warnings[0], /^sidem:/);
});

test('CLI: --src は --brand が無いとエラー、不正な slug もエラー', () => {
  const src = makeThumbsDir({ '1.webp': 10 });
  let r = spawnSync('node', [script, '--src', src], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--brand/);
  r = spawnSync('node', [script, '--src', src, '--brand', 'Side/M'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /不正/);
});

test('CLI: --src --brand --dry-run は thumbs/<slug>/<No>.webp へ出力予定を表示する', () => {
  const src = makeThumbsDir({ '01.webp': 10, '2.webp': 10, 'x.webp': 10 });
  const r = spawnSync('node', [script, '--src', src, '--brand', 'sidem', '--dry-run', '--copy-webp'], { encoding: 'utf8' });
  assert.match(r.stdout, /01\.webp -> thumb-host\/public\/thumbs\/sidem\/1\.webp/);
  assert.match(r.stdout, /2\.webp -> thumb-host\/public\/thumbs\/sidem\/2\.webp/);
  assert.doesNotMatch(r.stdout, /x\.webp ->/);
});

test('CLI: --check は画像が無くても設定ファイル検証に合格する', () => {
  const r = spawnSync('node', [script, '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK: thumb-host/);
});

const BASE = 'https://w.example.workers.dev/thumbs';

function loadGas(file) {
  const sandbox = {
    String,
    Number,
    RegExp,
    Math,
    JSON,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'THUMB_BASE_URL' ? `${BASE}/` : null) }) },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(rootDir, file), 'utf8'), sandbox, { filename: file });
  return sandbox;
}

const gasCases = [
  ['sidem/1.webp', 'sidem/1.webp'],
  ['/sidem/1.webp', 'sidem/1.webp'],
  ['  cinderella/12.webp ', 'cinderella/12.webp'],
  ['1.webp', '1.webp'],
  ['', ''],
  ['../secret.webp', ''],
  ['sidem/../../x.webp', ''],
  ['sidem//1.webp', ''],
  ['https://evil.example/x.webp', ''],
  ['//evil.example/x.webp', ''],
  ['javascript:alert(1)', ''],
  ['sidem\\1.webp', ''],
  ['sidem/1.webp?x=1', ''],
];

test('GAS (call-table-admin): ブランド 1 段のパスを通し、トラバーサル・絶対 URL は拒否する', () => {
  const gas = loadGas('gas/call-table-admin/src/Common.gs');
  for (const [input, expected] of gasCases) {
    assert.equal(gas.normalizeThumbPath_(input), expected, JSON.stringify(input));
    assert.equal(gas.buildThumbUrl_(input), expected ? `${BASE}/${expected}` : '', JSON.stringify(input));
  }
});

test('GAS (scripts/gas/call-table.gs): 同じ正規化規則', () => {
  const gas = loadGas('scripts/gas/call-table.gs');
  for (const [input, expected] of gasCases) {
    assert.equal(gas.ctNormalizeThumbPath_(input), expected, JSON.stringify(input));
  }
});
