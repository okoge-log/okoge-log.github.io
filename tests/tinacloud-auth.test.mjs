import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const rootDir = path.resolve(import.meta.dirname, '..');
const { createTinaCloudAuthorizer } = await import(pathToFileURL(path.join(rootDir, 'tina/media/tinacloud-auth.ts')).href);

const CLIENT_ID = 'client-id-for-test';
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(responder) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers });
    return responder(url, init);
  };
  return calls;
}

const user = (overrides = {}) => ({ id: 'u1', email: 'a@example.com', verified: true, enabled: true, role: 'admin', ...overrides });
const request = (headers = {}) => new Request('https://example.com/api/s3/media', { headers });

test('有効な TinaCloud ユーザーのトークンは許可し、clientId 付きの identity API に問い合わせる', async () => {
  const calls = stubFetch(() => Response.json(user()));
  const ok = await createTinaCloudAuthorizer(CLIENT_ID)(request({ authorization: 'Bearer abc' }));
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, new RegExp(`/apps/${CLIENT_ID}/currentUser$`));
});

test('Authorization ヘッダが無ければ identity API を呼ばずに拒否する', async () => {
  const calls = stubFetch(() => Response.json(user()));
  assert.equal(await createTinaCloudAuthorizer(CLIENT_ID)(request()), false);
  assert.equal(calls.length, 0);
});

test('clientId が未設定なら拒否する (fail closed)', async () => {
  const calls = stubFetch(() => Response.json(user()));
  assert.equal(await createTinaCloudAuthorizer(undefined)(request({ authorization: 'Bearer abc' })), false);
  assert.equal(await createTinaCloudAuthorizer('  ')(request({ authorization: 'Bearer abc' })), false);
  assert.equal(calls.length, 0);
});

test('identity API が拒否 (403) した場合は拒否する', async () => {
  stubFetch(() => new Response('forbidden', { status: 403 }));
  assert.equal(await createTinaCloudAuthorizer(CLIENT_ID)(request({ authorization: 'Bearer bad' })), false);
});

test('未確認 (verified: false) や無効 (enabled: false) のユーザーは拒否する', async () => {
  stubFetch(() => Response.json(user({ verified: false })));
  assert.equal(await createTinaCloudAuthorizer(CLIENT_ID)(request({ authorization: 'Bearer abc' })), false);
  stubFetch(() => Response.json(user({ enabled: false })));
  assert.equal(await createTinaCloudAuthorizer(CLIENT_ID)(request({ authorization: 'Bearer abc' })), false);
});

test('通信エラーでも例外を投げず拒否する', async () => {
  stubFetch(() => {
    throw new Error('network down');
  });
  assert.equal(await createTinaCloudAuthorizer(CLIENT_ID)(request({ authorization: 'Bearer abc' })), false);
});
