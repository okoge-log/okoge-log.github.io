import assert from 'node:assert/strict';
import test from 'node:test';
import { createStoryMatcher, findCutOffStory, isCutOffTitle, keepCutOffTitles, normStoryName } from '../scripts/lib/story-image-match.mjs';

const stories = [
  { id: 'aaa', name: '星に 願いを', date: '2026-12-06', episodeNo: null, order: 1 },
  { id: 'bbb', name: '素敵なお返し', date: '2022-03-14', episodeNo: 0, order: 1 },
  { id: 'ccc', name: '素敵なお返し', date: '2022-03-14', episodeNo: 0, order: 2 },
  { id: 'ddd', name: '同じ話', date: '2020-01-01', episodeNo: 1, order: 1 },
  { id: 'eee', name: '同じ話', date: '2020-01-01', episodeNo: 1, order: 1 },
];

test('名前の空白と互換文字を揃える', () => {
  assert.equal(normStoryName('  星に　願いを '), '星に 願いを');
  assert.equal(normStoryName('ＦＥＳ'), 'FES');
});

test('名前と初出日が一致すれば公開ストーリーのIDを返す', () => {
  const match = createStoryMatcher(stories);
  assert.deepEqual(match({ name: '星に　願いを', date: '2026-12-06', episodeNo: null, order: null }), { status: 'ok', id: 'aaa' });
});

test('初出日が空でも、名前が1件だけなら結ぶ', () => {
  const match = createStoryMatcher(
    [
      { id: 'undated', name: 'よんこまさいどえむ', date: '', episodeNo: null, order: null },
      { id: 'dated', name: '別の話', date: '2020-01-01', episodeNo: null, order: null },
    ],
    { requireDate: false },
  );
  assert.deepEqual(match({ name: 'よんこまさいどえむ', date: '', episodeNo: null, order: null }), { status: 'ok', id: 'undated' });
  assert.equal(createStoryMatcher([{ id: 'undated', name: 'よんこまさいどえむ', date: '', episodeNo: null, order: null }])({ name: 'よんこまさいどえむ', date: '', episodeNo: null, order: null }).status, 'miss');
});

test('同名同日はエピソード番号と order で一意になる行だけ結ぶ', () => {
  const match = createStoryMatcher(stories);
  assert.deepEqual(match({ name: '素敵なお返し', date: '2022-03-14', episodeNo: 0, order: 2 }), { status: 'ok', id: 'ccc' });
  assert.equal(match({ name: '同じ話', date: '2020-01-01', episodeNo: 1, order: 1 }).status, 'ambiguous');
});

test('公開側の文字切れは、初出日と話数が一致する1件だけ個人用の名前に対応づける', () => {
  assert.equal(isCutOffTitle('新しい世', '新しい世界'), true);
  assert.equal(isCutOffTitle('エイプリルフール2018', 'エムステ エイプリルフール2018'), true);
  const april = findCutOffStory(
    [
      { id: 'af', name: 'エイプリルフール2018', date: '2018-04-01', episodeNo: null, order: null, sourceId: '' },
      { id: 'other', name: '燃やせパッション!', date: '2018-04-01', episodeNo: null, order: null, sourceId: '' },
    ],
    { name: 'エムステ エイプリルフール2018', date: '2018-04-01', episodeNo: null, order: null, sourceId: '' },
  );
  assert.equal(april?.id, 'af');
  const found = findCutOffStory(
    [
      { id: 'short', name: '新しい世', date: '2019-04-30', episodeNo: 7, order: 45, sourceId: 'abc' },
      { id: 'other', name: '別の話', date: '2019-04-30', episodeNo: 7, order: 45, sourceId: 'abc' },
    ],
    { name: '新しい世界', date: '2019-04-30', episodeNo: 7, order: 45, sourceId: 'abc' },
  );
  assert.equal(found?.id, 'short');
  const rows = [{ id: 'short', name: '新しい世' }];
  assert.equal(keepCutOffTitles([{ id: 'short', name: '新しい世界' }], rows), 1);
  assert.equal(rows[0].name, '新しい世界');
});

test('一致しない行と、同じ公開IDへの二重対応は結ばない', () => {
  const match = createStoryMatcher(stories);
  assert.deepEqual(match({ name: '無い話', date: '2026-01-01' }), { status: 'miss' });
  assert.equal(match({ name: '星に 願いを', date: '2026-12-06' }).status, 'ok');
  assert.equal(match({ name: '星に 願いを', date: '2026-12-06' }).status, 'duplicate');
});
