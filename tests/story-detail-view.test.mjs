import assert from 'node:assert/strict';
import test from 'node:test';
import { storyIdFromPath } from '../src/lib/story-id.ts';

test('storyIdFromPath は詳細URLと live の id を読む', () => {
  assert.equal(storyIdFromPath('/stories/dd1b72ff33c5/'), 'dd1b72ff33c5');
  assert.equal(storyIdFromPath('/stories/live/', '?id=dd1b72ff33c5'), 'dd1b72ff33c5');
  assert.equal(storyIdFromPath('/stories/'), '');
});
