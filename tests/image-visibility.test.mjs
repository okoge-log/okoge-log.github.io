import assert from 'node:assert/strict';
import test from 'node:test';
import { visibilityOf } from '../scripts/lib/page-images.mjs';

const vis = {
  default: 'private',
  publicDbs: new Set(['costumes']),
  publicRows: new Set(['row-public']),
  publicImages: new Set(['row-one/2']),
  privateImages: new Set(['row-public/2', 'aaaaaaaaaaaa/1']),
};

test('衣装DBは公開用、例外の連番だけ個人用', () => {
  assert.equal(visibilityOf(vis, { db: 'costumes', rowId: 'aaaaaaaaaaaa', index: 1 }), 'private');
  assert.equal(visibilityOf(vis, { db: 'costumes', rowId: 'aaaaaaaaaaaa', index: 2 }), 'public');
});

test('雑録DBは公開用、それ以外は個人用', () => {
  const v = { ...vis, publicDbs: new Set(['costumes', 'documents']) };
  assert.equal(visibilityOf(v, { db: 'documents', rowId: 'bbbbbbbbbbbb', index: 1 }), 'public');
  assert.equal(visibilityOf(v, { db: 'cards', rowId: 'bbbbbbbbbbbb', index: 1 }), 'private');
});

test('カードは公開DBより優先して個人用', () => {
  assert.equal(visibilityOf(vis, { db: 'costumes', rowId: 'aaaaaaaaaaaa', index: 2, forcePrivate: true }), 'private');
});

test('行指定と画像指定はDB既定より優先する', () => {
  assert.equal(visibilityOf(vis, { db: 'cards', rowId: 'row-public', index: 1 }), 'public');
  assert.equal(visibilityOf(vis, { db: 'cards', rowId: 'row-one', index: 2 }), 'public');
  assert.equal(visibilityOf(vis, { db: 'costumes', rowId: 'row-public', index: 2 }), 'private');
});
