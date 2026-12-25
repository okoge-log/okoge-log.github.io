import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readJson, useJsonStore, writeJson } from '../scripts/lib/notion-import.mjs';
import { commitWorkFiles } from '../scripts/lib/work-github.mjs';
import { publicDataBody, workDataKey } from '../scripts/lib/work-data.mjs';
import { buildWorkSaveNotice, handleWorkManualEntry, serveWorkData } from '../scripts/work-manual-entry.mjs';
import admin from '../workers/admin.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'src/data');

function memoryBucket(initial) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    async get(key) {
      if (!map.has(key)) return null;
      const text = map.get(key);
      return {
        body: text,
        httpMetadata: { contentType: 'application/json; charset=utf-8' },
        text: async () => text,
      };
    },
    async put(key, body) {
      map.set(key, String(body));
    },
  };
}

async function seedBucket() {
  const initial = {};
  for (const name of ['manual-additions.json', 'lights.json', 'light-items.json', 'characters.json', 'series.json', 'stories.json', 'units.json', 'call-table.json', 'preferences.json', 'colors.json', 'songs.json', 'albums.json', 'music-creators.json', 'cards.json', 'costumes.json', 'costume-types.json', 'documents.json', 'character-thumbnails.json', 'manga.json', 'manga-x-links.json']) {
    try {
      initial[workDataKey(name)] = await fs.readFile(path.join(dataDir, name), 'utf8');
    } catch {
      // 無いファイルは置かない
    }
  }
  return memoryBucket(initial);
}

test('一覧用 JSON はカードの詳細項目を除き、ストーリーにシリーズ順を足す', () => {
  const cards = publicDataBody('cards.json', {
    'cards.json': [{ id: 'a', name: 'カード', note: '秘密', tourNo1: '1' }],
  });
  assert.deepEqual(cards, [{ id: 'a', name: 'カード' }]);
  const stories = publicDataBody('stories.json', {
    'stories.json': [{ id: 's', seriesIds: ['b', 'a'] }],
    'series.json': [{ id: 'a', order: 2 }, { id: 'b', order: 9 }],
  });
  assert.equal(stories[0].seriesOrder, 9);
});

test('JSON の読み書きは差し替えた置き場を使う', async () => {
  const files = new Map();
  useJsonStore({
    async read(file, fallback) {
      return files.has(file) ? files.get(file) : fallback;
    },
    async write(file, data) {
      files.set(file, data);
    },
  });
  try {
    await writeJson('/tmp/work-save-test.json', { ok: true });
    assert.deepEqual(await readJson('/tmp/work-save-test.json', null), { ok: true });
  } finally {
    useJsonStore(null);
  }
  await assert.rejects(() => fs.access('/tmp/work-save-test.json'));
});

test('好き＆苦手の保存は preferences.json を作業データに載せる', async () => {
  const prefsPath = path.join(dataDir, 'preferences.json');
  const before = await fs.readFile(prefsPath, 'utf8');
  const prefs = JSON.parse(before);
  const sample = prefs.find((row) => row.character && row.characterId);
  assert.ok(sample);
  const bucket = await seedBucket();
  const env = { PRIVATE_IMAGES: bucket };
  const note = `作業保存テスト ${Date.now()}`;
  const body = {
    kind: 'character',
    id: sample.characterId,
    name: sample.character,
    preferences: prefs
      .filter((row) => row.character === sample.character)
      .map((row) => ({ ...row, note: row.id === sample.id ? note : row.note })),
  };
  const saved = await handleWorkManualEntry(
    new Request('https://work.example/api/manual-entry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env,
  );
  const result = await saved.json();
  assert.equal(result.ok, true, JSON.stringify(result));
  const overlay = await serveWorkData(new Request('https://work.example/data/preferences.json'), bucket, 'preferences.json');
  const listed = await overlay.json();
  assert.equal(listed.find((row) => row.id === sample.id)?.note, note);
  assert.equal(await fs.readFile(prefsPath, 'utf8'), before);
});

test('作業環境の保存は置き場の JSON を更新し、手元のファイルは変えない', async () => {
  const lightsPath = path.join(dataDir, 'lights.json');
  const before = await fs.readFile(lightsPath, 'utf8');
  const lights = JSON.parse(before);
  const target = lights.find((row) => row.id && row.name);
  assert.ok(target);
  const bucket = await seedBucket();
  const env = { PRIVATE_IMAGES: bucket };
  const loaded = await handleWorkManualEntry(new Request(`https://work.example/api/manual-entry?kind=light&id=${target.id}`), env);
  const record = await loaded.json();
  assert.equal(record.id, target.id);
  const shortName = `作業保存テスト ${Date.now()}`;
  const saved = await handleWorkManualEntry(
    new Request('https://work.example/api/manual-entry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...record.values, kind: 'light', id: target.id, shortName }),
    }),
    env,
  );
  const result = await saved.json();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.workSaved, true);
  assert.equal(result.github?.skipped, true);
  assert.equal(result.github?.reason, 'no_token');
  assert.doesNotMatch(result.notice || '', /ADMIN_GITHUB_TOKEN/);
  const overlay = await serveWorkData(new Request('https://work.example/data/lights.json'), bucket, 'lights.json');
  const listed = await overlay.json();
  assert.equal(listed.find((row) => row.id === target.id)?.shortName, shortName);
  assert.equal(await fs.readFile(lightsPath, 'utf8'), before);
});

test('GitHub への保存は dev 以外を拒み、トークンが無ければ飛ばす', async () => {
  const skipped = await commitWorkFiles({ token: '', branch: 'dev', files: [{ path: 'src/data/lights.json', text: '[]\n' }] });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.reason, 'no_token');
  await assert.rejects(() => commitWorkFiles({ token: 'token', branch: 'production', files: [{ path: 'src/data/lights.json', text: '[]\n' }] }));
});

test('保存後の案内は GitHub の結果ごとに変える', () => {
  const hint = '再読み込みで確認できます。';
  assert.match(buildWorkSaveNotice({ ok: true, sha: 'abc' }), /dev にも書きました/);
  assert.equal(buildWorkSaveNotice({ ok: false, skipped: true, reason: 'no_token' }), hint);
  assert.doesNotMatch(buildWorkSaveNotice({ ok: false, skipped: true, reason: 'no_token' }), /GitHub/);
  assert.match(buildWorkSaveNotice({ ok: false, error: 'HTTP 403' }), /GitHub への保存に失敗しました（HTTP 403）/);
});

test('保存直後のストーリー詳細は live ページを返す', async () => {
  const id = '6e79fb78ecb2';
  const bucket = memoryBucket({
    [workDataKey('stories.json')]: JSON.stringify([{ id, name: 'やり残したこと' }]),
    [workDataKey('series.json')]: '[]',
  });
  const auth = `Basic ${Buffer.from('work:secret').toString('base64')}`;
  const res = await admin.fetch(new Request(`https://work.example/stories/${id}/`, { headers: { authorization: auth } }), {
    WORK_SITE_PASSWORD: 'secret',
    PRIVATE_IMAGES: bucket,
    ASSETS: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        if (path === '/stories/live/' || path === '/stories/live') {
          return new Response('<article data-live-story></article>', { status: 200, headers: { 'content-type': 'text/html' } });
        }
        return new Response('missing', { status: 200, headers: { 'content-type': 'text/html' } });
      },
    },
  });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /data-live-story/);
});

test('個人用 PNG は拡張子の content-type で返す', async () => {
  const key = 'd72c8feb64c9cf78d287bb41/1.png';
  const bucket = memoryBucket({ [key]: 'png-bytes' });
  const auth = `Basic ${Buffer.from('work:secret').toString('base64')}`;
  const res = await admin.fetch(new Request(`https://work.example/private-images/${key}`, { headers: { authorization: auth } }), {
    WORK_SITE_PASSWORD: 'secret',
    PRIVATE_IMAGES: bucket,
    ASSETS: { fetch: async () => new Response('asset') },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
});

test('作業データの置き場は個人用画像の URL から読めない', async () => {
  const bucket = memoryBucket({
    'work-data/lights.json': '[]',
    'lights/example.webp': 'image',
  });
  const auth = `Basic ${Buffer.from('work:secret').toString('base64')}`;
  const blocked = await admin.fetch(new Request('https://work.example/private-images/work-data/lights.json', { headers: { authorization: auth } }), {
    WORK_SITE_PASSWORD: 'secret',
    PRIVATE_IMAGES: bucket,
    ASSETS: { fetch: async () => new Response('asset') },
  });
  assert.equal(blocked.status, 400);
});
