import assert from 'node:assert/strict';
import test from 'node:test';
import { planNotionCostumeImages } from '../scripts/lib/notion-costume-images.mjs';

const PAGE = '11111111-1111-1111-1111-aaaaaaaaaaaa';

test('画像ブロックをダウンロード順で衣装IDに並べる', () => {
  const ids = new Set(['aaaaaaaaaaaa']);
  const items = [
    { key: 'block:b', status: 'ok', role: 'block', pageId: PAGE, path: 'files/aa/b.png', sha256: 'b', downloadedAt: '2026-01-02T00:00:00.000Z', bytes: 20 },
    { key: 'block:a', status: 'ok', role: 'block', pageId: PAGE, path: 'files/aa/a.png', sha256: 'a', downloadedAt: '2026-01-01T00:00:00.000Z', bytes: 10 },
    { key: 'cover:x', status: 'ok', role: 'cover', pageId: PAGE, path: 'files/aa/c.png', sha256: 'c', downloadedAt: '2026-01-01T00:00:00.000Z' },
    { key: 'block:z', status: 'ok', role: 'block', pageId: '22222222-2222-2222-2222-bbbbbbbbbbbb', path: 'files/bb/z.png', sha256: 'z', downloadedAt: '2026-01-01T00:00:00.000Z' },
    { key: 'block:f', status: 'failed', role: 'block', pageId: PAGE, path: 'x', sha256: 'f' },
  ];
  const { planned, skipped, rows } = planNotionCostumeImages(items, ids);
  assert.equal(rows, 1);
  assert.deepEqual(
    planned.map((p) => [p.index, p.sha256, p.rowId]),
    [
      [1, 'a', 'aaaaaaaaaaaa'],
      [2, 'b', 'aaaaaaaaaaaa'],
    ],
  );
  assert.equal(skipped.notBlock, 1);
  assert.equal(skipped.unknownPage, 1);
  assert.equal(skipped.notOk, 1);
});

test('Notion のブロック順をダウンロード時刻より優先する', () => {
  const ids = new Set(['aaaaaaaaaaaa']);
  const items = [
    { key: 'block:a', status: 'ok', role: 'block', pageId: PAGE, blockId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', path: 'p', sha256: 'a', downloadedAt: '2026-01-01T00:00:00.000Z' },
    { key: 'block:b', status: 'ok', role: 'block', pageId: PAGE, blockId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', path: 'p', sha256: 'b', downloadedAt: '2026-01-02T00:00:00.000Z' },
  ];
  const order = new Map([
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2', 0],
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', 1],
  ]);
  const { planned } = planNotionCostumeImages(items, ids, order);
  assert.deepEqual(
    planned.map((p) => p.sha256),
    ['b', 'a'],
  );
});

test('順位の無い画像は順位のある画像の後ろに、ダウンロード時刻順で付ける', () => {
  const ids = new Set(['aaaaaaaaaaaa']);
  const items = [
    { key: 'block:c', status: 'ok', role: 'block', pageId: PAGE, blockId: 'ccc', path: 'p', sha256: 'c', downloadedAt: '2026-01-03T00:00:00.000Z' },
    { key: 'block:a', status: 'ok', role: 'block', pageId: PAGE, blockId: 'aaa', path: 'p', sha256: 'a', downloadedAt: '2026-01-01T00:00:00.000Z' },
    { key: 'block:b', status: 'ok', role: 'block', pageId: PAGE, blockId: 'bbb', path: 'p', sha256: 'b', downloadedAt: '2026-01-02T00:00:00.000Z' },
  ];
  const { planned } = planNotionCostumeImages(items, ids, new Map([['bbb', 0]]));
  assert.deepEqual(
    planned.map((p) => p.sha256),
    ['b', 'a', 'c'],
  );
});

test('同時刻は key の辞書順で連番を固定する', () => {
  const ids = new Set(['aaaaaaaaaaaa']);
  const items = [
    { key: 'block:b', status: 'ok', role: 'block', pageId: 'aaaaaaaaaaaa', path: 'p', sha256: '2', downloadedAt: '2026-01-01T00:00:00.000Z' },
    { key: 'block:a', status: 'ok', role: 'block', pageId: 'aaaaaaaaaaaa', path: 'p', sha256: '1', downloadedAt: '2026-01-01T00:00:00.000Z' },
  ];
  const { planned } = planNotionCostumeImages(items, ids);
  assert.deepEqual(
    planned.map((p) => p.key),
    ['block:a', 'block:b'],
  );
});
