import assert from 'node:assert/strict';
import test from 'node:test';
import { visibilityOf } from '../scripts/lib/page-images.mjs';
import { SERIES_PRIVATE_INDEX_OFFSET, seriesImageNumber } from '../scripts/lib/series-images.mjs';

test('シリーズの公開画像と個人用画像は連番が重ならない', () => {
  const pub = seriesImageNumber(0, 'public');
  const priv = seriesImageNumber(0, 'private');
  assert.equal(pub, 1);
  assert.equal(priv, SERIES_PRIVATE_INDEX_OFFSET + 1);
  assert.ok(priv > pub);
});

test('forcePublic は規定の個人用より優先し、forcePrivate はそれより優先する', () => {
  const vis = {
    default: 'private',
    publicDbs: new Set(),
    publicRows: new Set(),
    publicImages: new Set(),
    privateImages: new Set(['a/1']),
  };
  assert.equal(visibilityOf(vis, { rowId: 'a', index: 1, forcePublic: true }), 'public');
  assert.equal(visibilityOf(vis, { rowId: 'a', index: 1, forcePrivate: true, forcePublic: true }), 'private');
  assert.equal(visibilityOf(vis, { rowId: 'a', index: 1 }), 'private');
});
