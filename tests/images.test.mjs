import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createR2Client, encodeKey, r2ConfigFromEnv, signV4 } from '../scripts/lib/r2-client.mjs';
import { createWebpConverter, parseImageSize } from '../scripts/lib/webp.mjs';
import { UsageError, buildKey, createOptimizer, escapeAlt, inspectFile, parseArgs, publicUrl, run, slugify, sniffType, unsafePathReason } from '../scripts/upload-images.mjs';

const script = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'scripts', 'upload-images.mjs');

const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const png = (w, h) => {
  const b = Buffer.from(PNG_1x1);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};

function tmpDir(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'img-test-'));
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);
  return dir;
}

function mockDeps({ existing = [], env = {} } = {}) {
  const calls = { exists: [], put: [], optimize: [], out: [], logs: [], clip: [] };
  return {
    calls,
    deps: {
      env: { PUBLIC_R2_BASE_URL: 'https://img.example.com/', ...env },
      log: (m) => calls.logs.push(m),
      stdout: (t) => calls.out.push(t),
      clipboard: (t) => (calls.clip.push(t), true),
      client: {
        exists: async (k) => (calls.exists.push(k), existing.includes(k)),
        put: async (k, body, meta) => void calls.put.push({ key: k, body, meta }),
      },
      optimize: async (src, dest, o) => {
        calls.optimize.push({ src, dest, ...o });
        fs.writeFileSync(dest, Buffer.from('RIFF....WEBPfake'));
        return { backend: 'mock', bytes: 16 };
      },
    },
  };
}

test('SigV4 署名が AWS ドキュメントの既知ベクターと一致する', () => {
  const auth = signV4({
    method: 'GET',
    path: '/test.txt',
    headers: {
      host: 'examplebucket.s3.amazonaws.com',
      range: 'bytes=0-9',
      'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      'x-amz-date': '20130524T000000Z',
    },
    payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region: 'us-east-1',
    service: 's3',
    amzDate: '20130524T000000Z',
  });
  assert.match(auth, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.match(auth, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date/);
});

test('R2 クライアント: HEAD / PUT のリクエスト形とエラー時の秘密情報の伏せ字', async () => {
  const cfg = r2ConfigFromEnv({ R2_ACCOUNT_ID: 'a'.repeat(32), R2_ACCESS_KEY_ID: 'AKID123', R2_SECRET_ACCESS_KEY: 'SECRET456', R2_BUCKET: 'okoge-public' });
  assert.equal(cfg.endpoint, `https://${'a'.repeat(32)}.r2.cloudflarestorage.com`);
  const seen = [];
  const responses = [{ status: 404 }, { status: 200 }, { status: 403, text: async () => '<Error>bad AKID123 SECRET456</Error>' }];
  const client = createR2Client(cfg, {
    now: () => new Date('2026-12-04T00:00:00Z'),
    fetchImpl: async (url, init) => (seen.push({ url, init }), responses.shift()),
  });
  assert.equal(await client.exists('blog/2026/12/x.webp'), false);
  await client.put('blog/2026/12/x.webp', Buffer.from('abc'), { contentType: 'image/webp', cacheControl: 'public, max-age=1' });
  assert.equal(seen[0].init.method, 'HEAD');
  assert.equal(seen[0].url, `${cfg.endpoint}/okoge-public/blog/2026/12/x.webp`);
  assert.equal(seen[1].init.method, 'PUT');
  assert.equal(seen[1].init.headers['content-type'], 'image/webp');
  assert.equal(seen[1].init.headers['x-amz-date'], '20261204T000000Z');
  assert.match(seen[1].init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKID123\/20261204\/auto\/s3\/aws4_request, SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
  assert.equal('host' in seen[1].init.headers, false);
  await assert.rejects(client.exists('k'), (e) => /HTTP 403/.test(e.message) && !/AKID123|SECRET456/.test(e.message));
});

test('R2 設定: 未設定は変数名だけを報告し、値は出さない', () => {
  assert.throws(() => r2ConfigFromEnv({ R2_SECRET_ACCESS_KEY: 'topsecret' }), (e) => /R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_BUCKET/.test(e.message) && !/topsecret/.test(e.message));
  assert.throws(() => r2ConfigFromEnv({ R2_ACCOUNT_ID: 'x', R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 'b', R2_BUCKET: 'bucket' }), /32 桁/);
  assert.equal(encodeKey('blog/2026/12/a b.webp'), 'blog/2026/12/a%20b.webp');
});

test('保存キー規則・スラッグ・危険なパス', () => {
  assert.equal(slugify('My Photo (1)'), 'my-photo-1');
  assert.equal(slugify('写真'), 'image');
  assert.equal(slugify('Ａｂｃ_１２３'), 'abc-123');
  assert.equal(buildKey({ hash8: 'deadbeef', slug: 'a', ext: 'webp', year: '2026', month: '12' }), 'blog/2026/12/deadbeef-a.webp');
  assert.throws(() => buildKey({ hash8: 'deadbeef', slug: '../x', ext: 'webp', year: '2026', month: '12' }));
  assert.ok(unsafePathReason('../a.png'));
  assert.ok(unsafePathReason('a/../b.png'));
  assert.ok(unsafePathReason('a\\..\\b.png'));
  assert.ok(unsafePathReason('a\u0000.png'));
  assert.equal(unsafePathReason('dir/a..b.png'), '');
  assert.equal(escapeAlt('a[b]\nc'), 'a\\[b\\] c');
  assert.equal(publicUrl('https://i.example.com//', 'blog/x.webp'), 'https://i.example.com/blog/x.webp');
  assert.throws(() => parseArgs([]), UsageError);
  assert.throws(() => parseArgs(['a.png', '--max-dim', 'x']), UsageError);
  assert.throws(() => parseArgs(['a.png', '--date', '2026-13']), UsageError);
  assert.equal(parseArgs(['a.png', '--dry-run']).dryRun, true);
});

test('画像ヘッダの読み取りと縮小サイズの計算', () => {
  assert.deepEqual(parseImageSize(png(3000, 2000)), { width: 3000, height: 2000 });
  assert.deepEqual(parseImageSize(Buffer.concat([Buffer.from('GIF89a'), Buffer.from([0x20, 0x03, 0x58, 0x02])])), { width: 800, height: 600 });
  const bits = Buffer.alloc(4);
  bits.writeUInt32LE(799 | (599 << 14));
  const vp8l = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8L'), Buffer.alloc(4), Buffer.from([0x2f]), bits, Buffer.alloc(8)]);
  assert.deepEqual(parseImageSize(vp8l), { width: 800, height: 600 });
  assert.equal(sniffType(png(1, 1)), 'png');
  assert.equal(sniffType(Buffer.from('MZ\u0090\u0000')), '');
});

test('検証: 拡張子・サイズ・偽装・SVG のスクリプト・シンボリックリンクを拒否する', async () => {
  const dir = tmpDir({
    'ok.png': png(10, 10),
    'fake.png': Buffer.from('not an image at all'),
    'a.bmp': png(10, 10),
    'empty.png': Buffer.alloc(0),
    'evil.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    'good.svg': '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
  });
  fs.symlinkSync(path.join(dir, 'ok.png'), path.join(dir, 'link.png'));
  const opts = parseArgs(['x.png']);
  const check = async (n, o = opts) => inspectFile(path.join(dir, n), o);
  assert.equal((await check('ok.png')).ok, true);
  assert.equal((await check('good.svg')).ok, true);
  for (const n of ['fake.png', 'a.bmp', 'empty.png', 'evil.svg', 'link.png', 'missing.png']) assert.equal((await check(n)).ok, false, n);
  assert.equal((await check('ok.png', { ...opts, maxInputMb: 0 })).ok, false);
});

test('run: 変換 → アップロード → Markdown 出力。gif/svg は変換せず、webp 済みで上限内もそのまま', async () => {
  const dir = tmpDir({
    'My Photo.png': png(3000, 2000),
    'small.webp': Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8L'), Buffer.alloc(30)]),
    'anim.gif': Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(20)]),
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  });
  const { calls, deps } = mockDeps();
  const files = ['My Photo.png', 'small.webp', 'anim.gif', 'logo.svg'].map((n) => path.join(dir, n));
  const { markdown, results } = await run([...files, '--date', '2026-12', '--alt', '説明'], deps);
  assert.equal(results.length, 4);
  assert.equal(calls.optimize.length, 1);
  assert.equal(calls.optimize[0].maxDim, 1600);
  const keys = calls.put.map((p) => p.key);
  assert.match(keys[0], /^blog\/2026\/12\/[0-9a-f]{8}-my-photo\.webp$/);
  assert.match(keys[1], /-small\.webp$/);
  assert.match(keys[2], /-anim\.gif$/);
  assert.match(keys[3], /-logo\.svg$/);
  assert.equal(calls.put[0].meta.contentType, 'image/webp');
  assert.equal(calls.put[3].meta.contentType, 'image/svg+xml');
  assert.match(calls.put[0].meta.cacheControl, /immutable/);
  assert.equal(markdown[0], `![説明](https://img.example.com/${keys[0]})`);
  assert.equal(calls.out[0], markdown.join('\n'));
  assert.deepEqual(calls.clip, [markdown.join('\n')]);
  assert.ok(calls.put.every((p) => Buffer.isBuffer(p.body)));
});

test('run: 冪等 — 既存キーは変換もアップロードもしない / 同一内容の重複入力は 1 回だけ / --force は上書き', async () => {
  const dir = tmpDir({ 'a.png': png(2000, 1000), 'copy.png': png(2000, 1000) });
  const a = path.join(dir, 'a.png');
  const first = mockDeps();
  const r1 = await run([a, '--date', '2026-12'], first.deps);
  const key = r1.results[0].key;
  const again = mockDeps({ existing: [key] });
  const r2 = await run([a, '--date', '2026-12'], again.deps);
  assert.equal(r2.results[0].key, key);
  assert.equal(r2.results[0].status, 'skipped');
  assert.equal(again.calls.put.length, 0);
  assert.equal(again.calls.optimize.length, 0);
  assert.equal(r2.markdown[0], r1.markdown[0]);
  const forced = mockDeps({ existing: [key] });
  await run([a, '--date', '2026-12', '--force'], forced.deps);
  assert.equal(forced.calls.put.length, 1);
  const dup = mockDeps();
  await run([a, a, '--date', '2026-12'], dup.deps);
  assert.equal(dup.calls.put.length, 1);
  assert.equal(await fs.promises.stat(a).then(() => true), true);
});

test('run: --dir は直下の画像だけ。--no-clipboard ではコピーしない', async () => {
  const dir = tmpDir({ 'b.png': png(10, 10), 'a.png': png(11, 11), 'notes.txt': 'x', '.hidden.png': png(1, 1) });
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'c.png'), png(12, 12));
  const { calls, deps } = mockDeps();
  const { results } = await run(['--dir', dir, '--no-clipboard', '--date', '2026-01'], deps);
  assert.deepEqual(results.map((r) => r.key.split('-').slice(1).join('-')), ['a.webp', 'b.webp']);
  assert.equal(calls.clip.length, 0);
});

test('run: 検証エラーが 1 件でもあれば何もアップロードしない', async () => {
  const dir = tmpDir({ 'ok.png': png(10, 10), 'bad.bmp': png(10, 10) });
  const { calls, deps } = mockDeps();
  await assert.rejects(run([path.join(dir, 'ok.png'), path.join(dir, 'bad.bmp'), '../etc/passwd.png'], deps), (e) => e instanceof UsageError && /bad\.bmp/.test(e.message) && /\.\./.test(e.message));
  assert.equal(calls.put.length + calls.exists.length, 0);
});

test('run: --dry-run は通信・変換・コピーをせず、認証情報も不要', async () => {
  const dir = tmpDir({ 'a.png': png(3000, 2000) });
  const { calls, deps } = mockDeps();
  delete deps.client;
  deps.env = {};
  const { markdown, results } = await run([path.join(dir, 'a.png'), '--dry-run', '--date', '2026-12'], deps);
  assert.equal(results[0].status, 'dry-run');
  assert.match(markdown[0], /^!\[a\]\(<PUBLIC_R2_BASE_URL>\/blog\/2026\/12\/[0-9a-f]{8}-a\.webp\)$/);
  assert.equal(calls.optimize.length + calls.clip.length, 0);
});

test('run: 認証情報が無いと変数名だけを示して失敗する (値は出さない)', async () => {
  const dir = tmpDir({ 'a.png': png(10, 10) });
  const { deps } = mockDeps({ env: { R2_SECRET_ACCESS_KEY: 'topsecret' } });
  delete deps.client;
  await assert.rejects(run([path.join(dir, 'a.png')], deps), (e) => /R2_ACCOUNT_ID/.test(e.message) && !/topsecret/.test(e.message));
});

test('CLI: --dry-run を実プロセスで実行すると Markdown だけが標準出力に出る', () => {
  const dir = tmpDir({ 'a.png': png(10, 10) });
  const r = spawnSync(process.execPath, [script, path.join(dir, 'a.png'), '--dry-run', '--date', '2026-12'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, PUBLIC_R2_BASE_URL: 'https://img.example.com' },
  });
  assert.equal(r.status, 0);
  assert.match(r.stdout.trim(), /^!\[a\]\(https:\/\/img\.example\.com\/blog\/2026\/12\/[0-9a-f]{8}-a\.webp\)$/);
  assert.match(r.stderr, /dry-run/);
  const bad = spawnSync(process.execPath, [script, '../x.png', '--dry-run'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
});

test('optimizer: 変換手段が無ければ導入手順つきで失敗し、使える手段で変換する', async () => {
  const none = createOptimizer({ detect: async () => ({ method: null }) });
  await assert.rejects(none('a.png', '/tmp/x.webp', { maxDim: 1600, quality: 82 }), /導入してください/);
  const dir = tmpDir({ 'a.png': png(10, 10), 'b.webp': 'x' });
  const used = [];
  const opt = createOptimizer({
    detect: async () => ({ method: 'cwebp' }),
    createConverter: (m) => async (src, dest) => (used.push(m), fs.writeFileSync(dest, 'webp')),
  });
  const out = await opt(path.join(dir, 'a.png'), path.join(dir, 'out', 'a.webp'), { maxDim: 1600, quality: 82 });
  assert.deepEqual(used, ['cwebp']);
  assert.equal(out.bytes, 4);
  await assert.rejects(opt(path.join(dir, 'b.webp'), path.join(dir, 'b2.webp'), { maxDim: 1600, quality: 82 }), /再変換できません/);
});

const ffmpeg = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
test('ffmpeg があれば実際に長辺 1600px 以内の webp にする', { skip: !/libwebp/.test(ffmpeg.stdout ?? '') }, async () => {
  const dir = tmpDir();
  const src = path.join(dir, 'big.png');
  spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=3000x2000', '-frames:v', '1', src]);
  const out = await createOptimizer()(src, path.join(dir, 'out.webp'), { maxDim: 1600, quality: 80 });
  assert.match(out.backend, /ffmpeg|cwebp|sharp/);
  const size = parseImageSize(fs.readFileSync(path.join(dir, 'out.webp')));
  assert.equal(Math.max(size.width, size.height), 1600);
  assert.equal(sniffType(fs.readFileSync(path.join(dir, 'out.webp'))), 'webp');
  assert.equal(typeof createWebpConverter('ffmpeg'), 'function');
});
