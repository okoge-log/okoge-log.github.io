import test from 'node:test';
import assert from 'node:assert/strict';
import { judgePreflight, parseArgs, runR2Check } from '../scripts/r2-check.mjs';

const ACCOUNT = 'a'.repeat(32);
const ENV = {
  R2_ACCOUNT_ID: ACCOUNT,
  R2_ACCESS_KEY_ID: 'AKIDMOCK1234',
  R2_SECRET_ACCESS_KEY: 'SECRETMOCK5678',
  R2_BUCKET: 'okoge-public',
  PUBLIC_R2_BASE_URL: 'https://pub-mock.r2.dev',
};
const S3 = `https://${ACCOUNT}.r2.cloudflarestorage.com/okoge-public`;

/** R2 の最小モック。cors: 許可する Origin の配列 (null なら CORS 未設定)、overrides: 失敗の差し込み */
function mockR2({ cors = ['http://localhost:4321', 'https://passion.okoge-log.com'], allowMethods = 'GET, PUT', overrides = {} } = {}) {
  const store = new Map();
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url, method, init });
    const override = overrides[method];
    if (override) return override(url, init);
    const u = new URL(url);
    if (url.startsWith(S3)) {
      const key = decodeURIComponent(u.pathname.slice('/okoge-public/'.length));
      if (method === 'OPTIONS') {
        const origin = init.headers.origin;
        if (!cors || !cors.includes(origin)) return new Response(null, { status: 403 });
        return new Response(null, { status: 200, headers: { 'access-control-allow-origin': origin, 'access-control-allow-methods': allowMethods, 'access-control-allow-headers': 'content-type' } });
      }
      if (method === 'GET' && u.searchParams.get('list-type') === '2') return new Response('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>blog/a.webp</Key></Contents></ListBucketResult>');
      if (method === 'PUT') return store.set(key, Buffer.from(init.body)), new Response(null, { status: 200 });
      if (method === 'DELETE') return store.delete(key), new Response(null, { status: 204 });
      if (method === 'HEAD') return new Response(null, { status: store.has(key) ? 200 : 404 });
    }
    if (url.startsWith('https://pub-mock.r2.dev/') && method === 'GET') {
      const key = decodeURIComponent(u.pathname.slice(1));
      return store.has(key) ? new Response(store.get(key)) : new Response('nf', { status: 404 });
    }
    return new Response('?', { status: 500 });
  };
  return { fetchImpl, store, calls };
}

const run = async (env, mock, opts = {}) => {
  const lines = [];
  const result = await runR2Check(opts, { env, fetchImpl: mock.fetchImpl, log: (l) => lines.push(l), retryDelayMs: 0 });
  return { ...result, out: lines.join('\n') };
};

test('r2-check: すべて成功し、テストオブジェクトは削除される。資格情報は出力に出ない', async () => {
  const mock = mockR2();
  const { ok, out } = await run(ENV, mock);
  assert.equal(ok, true);
  assert.match(out, /\[OK\] a\./);
  assert.match(out, /\[OK\] b\./);
  assert.match(out, /\[OK\] c\./);
  assert.match(out, /\[OK\] d\./);
  assert.match(out, /\[OK\] e\./);
  assert.equal(mock.store.size, 0);
  assert.doesNotMatch(out, /AKIDMOCK1234|SECRETMOCK5678/);
  assert.ok(mock.calls.filter((c) => c.method === 'OPTIONS').length === 2);
});

test('r2-check: 環境変数が足りなければ名前だけを表示して通信しない', async () => {
  const mock = mockR2();
  const { ok, out } = await run({ R2_SECRET_ACCESS_KEY: 'topsecret1234', R2_BUCKET: 'okoge-public' }, mock);
  assert.equal(ok, false);
  assert.match(out, /未設定: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, PUBLIC_R2_BASE_URL/);
  assert.doesNotMatch(out, /topsecret1234/);
  assert.equal(mock.calls.length, 0);
});

test('r2-check: 一覧取得が 403 なら b が NG で資格情報の原因を示す', async () => {
  const mock = mockR2({ overrides: { GET: (url) => (new URL(url).searchParams.get('list-type') ? new Response('<Error>AKIDMOCK1234 denied</Error>', { status: 403 }) : new Response('nf', { status: 404 })) } });
  const { ok, out } = await run(ENV, mock);
  assert.equal(ok, false);
  assert.match(out, /\[NG\] b\./);
  assert.match(out, /HTTP 403/);
  assert.match(out, /R2_ACCESS_KEY_ID/);
  assert.doesNotMatch(out, /AKIDMOCK1234|SECRETMOCK5678/);
});

test('r2-check: 公開 URL で GET できなければ c が NG、それでもテストオブジェクトは削除する', async () => {
  const mock = mockR2();
  const base = mock.fetchImpl;
  const fetchImpl = async (url, init) => (String(url).startsWith('https://pub-mock.r2.dev/') ? new Response('no', { status: 403 }) : base(url, init));
  const { ok, out } = await run(ENV, { ...mock, fetchImpl });
  assert.equal(ok, false);
  assert.match(out, /\[NG\] c\./);
  assert.match(out, /\[OK\] d\./);
  assert.equal(mock.store.size, 0);
});

test('r2-check: CORS 未設定なら e が NG で設定のヒントを出す', async () => {
  const { ok, out } = await run(ENV, mockR2({ cors: null }));
  assert.equal(ok, false);
  assert.match(out, /\[OK\] c\./);
  assert.match(out, /\[NG\] e\./);
  assert.match(out, /http:\/\/localhost:4321: HTTP 403/);
  assert.match(out, /CORS ポリシー/);
});

test('r2-check: PUT が許可されていない CORS ルールは NG。--origin の追加 Origin も確認する', async () => {
  const mock = mockR2({ cors: ['http://localhost:4321', 'https://passion.okoge-log.com', 'https://blog.example.com'], allowMethods: 'GET, HEAD' });
  const { ok, out } = await run(ENV, mock, { origins: ['https://blog.example.com'] });
  assert.equal(ok, false);
  assert.match(out, /Access-Control-Allow-Methods に PUT がありません/);
  assert.match(out, /https:\/\/blog\.example\.com:/);
});

test('judgePreflight / parseArgs', () => {
  const res = (status, headers) => ({ status, headers: new Headers(headers) });
  assert.equal(judgePreflight(res(200, { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' }), 'http://x').ok, true);
  assert.equal(judgePreflight(res(200, { 'access-control-allow-origin': 'http://y', 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'content-type' }), 'http://x').ok, false);
  assert.deepEqual(parseArgs(['--origin', 'https://a.example.com/path']).origins, ['https://a.example.com']);
  assert.throws(() => parseArgs(['--origin', 'ftp://x']));
  assert.throws(() => parseArgs(['--nope']));
});
