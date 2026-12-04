import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTimeline, isFirstOfDate, scopeMatch, timelinePath, timelineStories } from '../src/lib/story-timeline.ts';

const s = (id, o = {}) => ({
  id,
  date: '2020-01-01',
  media: 'モバエム',
  seriesOrder: 0,
  orderValue: 0,
  episodeNo: null,
  characters: [],
  pickupCharacters: [],
  timelineHidden: false,
  ...o,
});
const ids = (years) => years.flatMap((y) => y.rows.map((r) => r.story.id));

test('古い順に並べ、タイムライン非表示は除く', () => {
  const list = [s('c', { date: '2022-01-01' }), s('hidden', { date: '2019-01-01', timelineHidden: true }), s('a', { date: '2018-05-01' }), s('b', { date: '2020-02-01' })];
  assert.deepEqual(timelineStories(list).map((x) => x.id), ['a', 'b', 'c']);
});

test('同じ初出の中は、媒体→シリーズ→order→エピソード番号の昇順', () => {
  const list = [
    s('ep2', { episodeNo: 2, seriesOrder: 1 }),
    s('ep1', { episodeNo: 1, seriesOrder: 1 }),
    s('portal', { media: 'ポータル' }),
    s('first', { seriesOrder: 0, episodeNo: 1 }),
  ];
  assert.deepEqual(ids(buildTimeline(list)), ['first', 'ep1', 'ep2', 'portal']);
});

test('年ごとに区切り、通し番号と媒体別の件数を付ける', () => {
  const list = [
    s('a', { date: '2019-12-31', media: 'モバエム' }),
    s('b', { date: '2020-01-01', media: 'ポータル' }),
    s('c', { date: '2020-06-01', media: 'モバエム' }),
    s('d', { date: '2020-06-02', media: '' }),
  ];
  const years = buildTimeline(list);
  assert.deepEqual(years.map((y) => y.year), ['2019', '2020']);
  assert.deepEqual(years.flatMap((y) => y.rows.map((r) => r.seq)), [1, 2, 3, 4]);
  assert.deepEqual(years[1].mediaCounts, [
    { media: 'モバエム', count: 1 },
    { media: 'ポータル', count: 1 },
    { media: '', count: 1 },
  ]);
});

test('キャラ別: 登場するものだけ。ピックアップ対象は core', () => {
  const list = [s('x', { characters: ['A', 'B'], pickupCharacters: ['A'] }), s('y', { characters: ['B'] }), s('z', { characters: ['A'] })];
  const years = buildTimeline(list, { kind: 'character', name: 'A' });
  assert.deepEqual(ids(years), ['x', 'z']);
  assert.deepEqual(years[0].rows.map((r) => r.core), [true, false]);
  assert.deepEqual(years[0].rows.map((r) => r.seq), [1, 2]);
});

test('ユニット別: メンバーのいずれかが出ていれば対象 (全員揃わなくてよい)', () => {
  const scope = { kind: 'unit', members: ['A', 'B', 'C'] };
  assert.deepEqual(scopeMatch(scope, s('1', { characters: ['A', 'B', 'C', 'D'] })), { match: true, core: true });
  assert.deepEqual(scopeMatch(scope, s('2', { characters: ['A', 'B'] })), { match: true, core: true });
  assert.deepEqual(scopeMatch(scope, s('3', { characters: ['D'] })), { match: false, core: false });
  assert.deepEqual(scopeMatch({ kind: 'unit', members: [] }, s('4', { characters: ['A'] })), { match: false, core: false });
});

test('初出が空のストーリーは最後の「初出不明」の年に入る', () => {
  const years = buildTimeline([s('n', { date: '' }), s('a', { date: '2020-01-01' })]);
  assert.deepEqual(years.map((y) => y.year), ['2020', '']);
});

test('日付ラベルは同じ日の先頭行だけ', () => {
  const years = buildTimeline([s('a'), s('b'), s('c', { date: '2020-01-02' })]);
  const rows = years[0].rows;
  assert.deepEqual(rows.map((_, i) => isFirstOfDate(rows, i)), [true, false, true]);
});

test('共有URLのパス', () => {
  assert.equal(timelinePath({ kind: 'all' }), '/stories/timeline/');
  assert.equal(timelinePath({ kind: 'character', id: '12' }), '/stories/timeline/character/12/');
  assert.equal(timelinePath({ kind: 'unit', id: 'a b' }), '/stories/timeline/unit/a%20b/');
});
