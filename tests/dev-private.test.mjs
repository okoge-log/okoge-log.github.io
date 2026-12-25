import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { privateFilePath } from '../scripts/dev-private.mjs';

const root = path.resolve('/tmp/image-out/private');

test('個人用ディレクトリの中のファイルだけを返す', () => {
  assert.equal(privateFilePath(root, '/ab/1.webp'), path.join(root, 'ab/1.webp'));
  assert.equal(privateFilePath(root, '/%2e%2e/secret'), null);
  assert.equal(privateFilePath(root, '/'), null);
});
