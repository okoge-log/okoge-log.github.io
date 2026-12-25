import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { deleteManualImage, isSafeImageRel, listManualImages, localImageFile, saveManualImage } from '../scripts/lib/manual-images.mjs';

async function temp() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-img-'));
  return {
    root,
    imageOutDir: path.join(root, 'image-out'),
    dataDir: path.join(root, 'data'),
    privateDataDir: path.join(root, 'data', 'private'),
    manifestDir: path.join(root, 'manifests'),
  };
}

test('個人用画像は索引と private 側にだけ残り、公開 JSON には書かない', async () => {
  const dirs = await temp();
  await fs.mkdir(dirs.dataDir, { recursive: true });
  await fs.writeFile(path.join(dirs.dataDir, 'cards.json'), '[]');
  const saved = await saveManualImage({
    kind: 'card',
    bytes: Buffer.from('not-a-real-image'),
    visibility: 'public',
    convert: false,
    ...dirs,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.image.visibility, 'private');
  assert.match(saved.id, /^[0-9a-f]{12}$/);
  const index = JSON.parse(await fs.readFile(path.join(dirs.privateDataDir, 'cards.images.json'), 'utf8'));
  assert.equal(index[saved.id]['1'], saved.image.rel);
  const file = await localImageFile(saved.image.rel, dirs.imageOutDir);
  assert.ok(file && file.includes(`${path.sep}private${path.sep}`));
  assert.equal(await fs.readFile(path.join(dirs.dataDir, 'cards.json'), 'utf8'), '[]');
  const listed = await listManualImages('card', saved.id, dirs);
  assert.equal(listed.images.length, 1);
  assert.equal(listed.images[0].visibility, 'private');
});

test('アルバムのジャケット差し替えは1枚目を置き換える', async () => {
  const dirs = await temp();
  await fs.mkdir(dirs.dataDir, { recursive: true });
  await fs.writeFile(path.join(dirs.dataDir, 'albums.json'), JSON.stringify([{ id: 'bbbbbbbbbbbb', name: '試験' }]));
  const first = await saveManualImage({
    kind: 'album',
    id: 'bbbbbbbbbbbb',
    bytes: Buffer.from('first-jacket'),
    convert: false,
    ...dirs,
  });
  assert.equal(first.ok, true);
  assert.equal(first.image.n, 1);
  const second = await saveManualImage({
    kind: 'album',
    id: 'bbbbbbbbbbbb',
    bytes: Buffer.from('second-jacket'),
    convert: false,
    ...dirs,
  });
  assert.equal(second.ok, true);
  assert.equal(second.image.n, 1);
  const index = JSON.parse(await fs.readFile(path.join(dirs.privateDataDir, 'albums.images.json'), 'utf8'));
  assert.deepEqual(Object.keys(index.bbbbbbbbbbbb), ['1']);
  assert.equal(index.bbbbbbbbbbbb['1'], second.image.rel);
  const file = await localImageFile(second.image.rel, dirs.imageOutDir);
  assert.equal(await fs.readFile(file, 'utf8'), 'second-jacket');
  const listed = await listManualImages('album', 'bbbbbbbbbbbb', dirs);
  assert.equal(listed.images.length, 1);
  assert.equal(listed.images[0].rel, second.image.rel);
});

test('公開画像は public 側とマニフェストに残す', async () => {
  const dirs = await temp();
  const saved = await saveManualImage({
    kind: 'document',
    id: 'aaaaaaaaaaaa',
    bytes: Buffer.from('webp-bytes'),
    visibility: 'public',
    convert: false,
    ...dirs,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.image.rel, 'documents/aaaaaaaaaaaa/1.webp');
  const manifest = JSON.parse(await fs.readFile(path.join(dirs.manifestDir, 'documents.public.json'), 'utf8'));
  assert.equal(manifest.files[0].path, saved.image.rel);
  const gone = await deleteManualImage({ kind: 'document', id: 'aaaaaaaaaaaa', n: 1, rel: saved.image.rel, ...dirs });
  assert.equal(gone.ok, true);
  assert.equal(await localImageFile(saved.image.rel, dirs.imageOutDir), null);
});

test('シリーズの公開画像は1から、個人用は10001から振る', async () => {
  const dirs = await temp();
  await fs.mkdir(dirs.dataDir, { recursive: true });
  await fs.writeFile(path.join(dirs.dataDir, 'series.json'), JSON.stringify([{ id: 'cccccccccccc', name: '試験シリーズ' }]));
  const pub = await saveManualImage({
    kind: 'series',
    id: 'cccccccccccc',
    bytes: Buffer.from('public-series'),
    visibility: 'public',
    convert: false,
    ...dirs,
  });
  assert.equal(pub.ok, true);
  assert.equal(pub.image.n, 1);
  assert.equal(pub.image.rel, 'series/cccccccccccc/1.webp');
  const priv = await saveManualImage({
    kind: 'series',
    id: 'cccccccccccc',
    bytes: Buffer.from('private-series'),
    visibility: 'private',
    convert: false,
    ...dirs,
  });
  assert.equal(priv.ok, true);
  assert.equal(priv.image.n, 10001);
  assert.equal(priv.image.visibility, 'private');
  const listed = await listManualImages('series', 'cccccccccccc', dirs);
  assert.deepEqual(
    listed.images.map((image) => [image.n, image.visibility]),
    [
      [1, 'public'],
      [10001, 'private'],
    ],
  );
  const nextPub = await saveManualImage({
    kind: 'series',
    id: 'cccccccccccc',
    bytes: Buffer.from('public-series-2'),
    visibility: 'public',
    convert: false,
    ...dirs,
  });
  assert.equal(nextPub.image.n, 2);
});

test('パスの抜けは拒否する', async () => {
  assert.equal(isSafeImageRel('../salt'), false);
  assert.equal(await localImageFile('../.private-salt', '/tmp'), null);
});
