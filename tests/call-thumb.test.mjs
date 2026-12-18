import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { callThumbRel, localCallThumb, saveCallThumb } from '../scripts/lib/call-thumb.mjs';

test('サムネイルのパスは slug/No.webp に揃える', () => {
  assert.equal(callThumbRel('sidem/1.webp'), 'sidem/1.webp');
  assert.equal(callThumbRel('https://idolmaster-thumbs.example.workers.dev/sidem/1.webp?v=2'), 'sidem/1.webp');
  assert.equal(callThumbRel('https://example.com/a.webp'), '');
  assert.equal(callThumbRel('../sidem/1.webp'), '');
});

test('ドロップした画像はブランドと No のパスに置く', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'call-thumb-'));
  const saved = await saveCallThumb({
    bytes: Buffer.from('webp'),
    no: '3',
    brandId: 'B04',
    thumbsDir: dir,
    convert: false,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.thumb, 'sidem/3.webp');
  assert.equal(await localCallThumb('sidem/3.webp', dir), path.join(dir, 'sidem', '3.webp'));
  const again = await saveCallThumb({
    bytes: Buffer.from('next'),
    currentThumb: 'https://example.workers.dev/sidem/3.webp',
    thumbsDir: dir,
    convert: false,
  });
  assert.equal(again.thumb, 'sidem/3.webp');
  assert.equal(await fs.readFile(path.join(dir, 'sidem', '3.webp'), 'utf8'), 'next');
});

test('ブランドも No も無いドロップは受け付けない', async () => {
  const saved = await saveCallThumb({ bytes: Buffer.from('webp'), thumbsDir: os.tmpdir(), convert: false });
  assert.equal(saved.ok, false);
  assert.match(saved.errors.join(' '), /ブランド/);
});
