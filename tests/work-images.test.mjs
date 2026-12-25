import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { workDataKey } from '../scripts/lib/work-data.mjs';
import { workPrivateIndexKey } from '../scripts/lib/work-images.mjs';
import { handleWorkManualImage, serveWorkPrivateIndex } from '../scripts/work-manual-entry.mjs';
import admin from '../workers/admin.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'src/data');

function memoryBucket(initial = {}) {
  const map = new Map();
  const types = new Map();
  for (const [key, value] of Object.entries(initial)) {
    map.set(key, typeof value === 'string' ? value : value.body);
    if (value && typeof value === 'object' && value.type) types.set(key, value.type);
  }
  return {
    map,
    async get(key) {
      if (!map.has(key)) return null;
      const body = map.get(key);
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
      return {
        body,
        httpMetadata: { contentType: types.get(key) || (typeof body === 'string' ? 'application/json; charset=utf-8' : 'image/webp') },
        text: async () => text,
        arrayBuffer: async () => (typeof body === 'string' ? new TextEncoder().encode(body).buffer : body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)),
      };
    },
    async put(key, body, opts) {
      map.set(key, body);
      if (opts?.httpMetadata?.contentType) types.set(key, opts.httpMetadata.contentType);
    },
    async delete(key) {
      map.delete(key);
      types.delete(key);
    },
    async list({ prefix } = {}) {
      const objects = [...map.keys()].filter((key) => !prefix || key.startsWith(prefix)).map((key) => ({ key }));
      return { objects, truncated: false };
    },
  };
}

async function seedBucket(extra = {}) {
  const initial = {
    [workDataKey('manual-additions.json')]: await fs.readFile(path.join(dataDir, 'manual-additions.json'), 'utf8'),
    [workDataKey('albums.json')]: await fs.readFile(path.join(dataDir, 'albums.json'), 'utf8'),
    ...extra,
  };
  return memoryBucket(initial);
}

function imageRequest(fields, fileBytes, fileName = 'jacket.webp', type = 'image/webp') {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  body.set('file', new File([fileBytes], fileName, { type }));
  return new Request('https://work.example/api/manual-image', { method: 'POST', body });
}

test('作業環境の画像 API は JSON 保存だけ、とは返さない', async () => {
  const bucket = await seedBucket();
  const res = await handleWorkManualImage(
    new Request('https://work.example/api/manual-image?kind=album&id=bbbbbbbbbbbb'),
    { PRIVATE_IMAGES: bucket },
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.images, []);
});

test('アルバムのジャケット差し替えは作業環境でも1枚目を置き換える', async () => {
  const id = 'bbbbbbbbbbbb';
  const rel = '0123456789abcdef01234567/1.webp';
  const bucket = await seedBucket({
    [workPrivateIndexKey('albums.images.json')]: JSON.stringify({ [id]: { 1: rel } }),
    [rel]: { body: new TextEncoder().encode('old-jacket'), type: 'image/webp' },
  });
  const env = { PRIVATE_IMAGES: bucket };
  const saved = await handleWorkManualImage(imageRequest({ kind: 'album', id, visibility: 'private' }, 'new-jacket'), env);
  const result = await saved.json();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.image.n, 1);
  assert.equal(result.image.rel, rel);
  assert.equal(result.image.visibility, 'private');
  const index = JSON.parse(await (await bucket.get(workPrivateIndexKey('albums.images.json'))).text());
  assert.deepEqual(index[id], { 1: rel });
  const stored = await bucket.get(rel);
  assert.equal(await stored.text(), 'new-jacket');
  const listed = await (await handleWorkManualImage(new Request(`https://work.example/api/manual-image?kind=album&id=${id}`), env)).json();
  assert.equal(listed.images.length, 1);
  assert.equal(listed.images[0].rel, rel);
  const preview = await handleWorkManualImage(new Request(`https://work.example/api/manual-image?file=${encodeURIComponent(rel)}`), env);
  assert.equal(preview.status, 200);
  assert.equal(await preview.text(), 'new-jacket');
});

test('作業環境のシリーズ画像は公開が1から、個人用が10001から', async () => {
  const id = 'cccccccccccc';
  const bucket = await seedBucket({
    [workDataKey('series.json')]: JSON.stringify([{ id, name: '試験シリーズ' }]),
  });
  const env = { PRIVATE_IMAGES: bucket };
  const pub = await (await handleWorkManualImage(imageRequest({ kind: 'series', id, visibility: 'public' }, 'public-series'), env)).json();
  assert.equal(pub.ok, true, JSON.stringify(pub));
  assert.equal(pub.image.n, 1);
  const priv = await (await handleWorkManualImage(imageRequest({ kind: 'series', id, visibility: 'private' }, 'private-series'), env)).json();
  assert.equal(priv.ok, true, JSON.stringify(priv));
  assert.equal(priv.image.n, 10001);
  const rows = JSON.parse(await (await bucket.get(workDataKey('series.json'))).text());
  assert.equal(rows[0].publicImages['1'], pub.image.rel);
  const index = JSON.parse(await (await bucket.get(workPrivateIndexKey('series.images.json'))).text());
  assert.equal(index[id]['10001'], priv.image.rel);
  const pending = await (await handleWorkManualImage(imageRequest({ kind: 'series', id: 'dddddddddddd', visibility: 'public' }, 'new-series'), env)).json();
  assert.equal(pending.ok, true, JSON.stringify(pending));
  const pendingList = await (await handleWorkManualImage(new Request('https://work.example/api/manual-image?kind=series&id=dddddddddddd'), env)).json();
  assert.equal(pendingList.images.length, 1);
  assert.equal(pendingList.images[0].n, 1);
});

test('作業環境の既存シリーズ公開画像は R2 の相対パスでプレビューする', async () => {
  const id = '4f4c4c120820';
  const rel = 'series/4f4c4c120820/1.webp';
  const bucket = await seedBucket({
    [workDataKey('series.json')]: JSON.stringify([{ id, name: 'GROWING FES', publicImages: { 1: rel } }]),
  });
  const listed = await (await handleWorkManualImage(
    new Request(`https://work.example/api/manual-image?kind=series&id=${id}`),
    { PRIVATE_IMAGES: bucket },
  )).json();
  assert.equal(listed.images.length, 1);
  assert.equal(listed.images[0].visibility, 'public');
  assert.equal(listed.images[0].url, '');
  assert.equal(listed.images[0].remoteUrl, `https://pub-97c15b121d7d40999d7f03843074afd8.r2.dev/${rel}`);
});

test('作業環境の個人用索引は認証の内側の API から読める', async () => {
  const id = 'bbbbbbbbbbbb';
  const rel = '0123456789abcdef01234567/1.jpg';
  const bucket = memoryBucket({
    [workPrivateIndexKey('albums.images.json')]: JSON.stringify({ [id]: { 1: rel } }),
  });
  const served = await serveWorkPrivateIndex(new Request('https://work.example/api/private-index/albums.images.json'), bucket, 'albums.images.json');
  assert.ok(served);
  const index = await served.json();
  assert.equal(index[id]['1'], rel);
  const blocked = await serveWorkPrivateIndex(new Request('https://work.example/api/private-index/.private-salt'), bucket, '.private-salt');
  assert.equal(blocked, null);
});

test('作業環境の個人用索引は画像 URL から読めない', async () => {
  const bucket = memoryBucket({
    [workPrivateIndexKey('albums.images.json')]: '{}',
    '0123456789abcdef01234567/1.webp': { body: new TextEncoder().encode('jacket'), type: 'image/webp' },
  });
  const auth = `Basic ${Buffer.from('work:secret').toString('base64')}`;
  const blocked = await admin.fetch(
    new Request('https://work.example/private-images/work-data/private/albums.images.json', { headers: { authorization: auth } }),
    {
      WORK_SITE_PASSWORD: 'secret',
      PRIVATE_IMAGES: bucket,
      ASSETS: { fetch: async () => new Response('asset') },
    },
  );
  assert.equal(blocked.status, 400);
});
