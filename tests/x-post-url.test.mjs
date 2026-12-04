import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeXPostUrl } from '../src/lib/x-post.ts';

test('normalizeXPostUrl: ステータス URL を x.com 形式に正規化', () => {
  assert.equal(
    normalizeXPostUrl('https://x.com/SideM_official/status/2124155880447115671'),
    'https://x.com/SideM_official/status/2124155880447115671',
  );
  assert.equal(
    normalizeXPostUrl('https://twitter.com/SideM_official/status/2124155880447115671?s=20'),
    'https://x.com/SideM_official/status/2124155880447115671',
  );
  assert.equal(normalizeXPostUrl('https://x.com/SideM_official'), '');
  assert.equal(normalizeXPostUrl('https://example.com/status/1'), '');
  assert.equal(normalizeXPostUrl(''), '');
});