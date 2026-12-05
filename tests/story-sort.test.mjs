import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHRONOLOGICAL_SORT,
  NOTION_SORT,
  STORY_DEFAULT_SORT,
  STORY_NOTION_SORT,
  STORY_SORT_KEYS,
  compareStories,
  compareStoriesByRules,
  mediaRank,
  seriesOrderOf,
  sortStoriesNewest,
  sortStoriesOldest,
} from '../src/lib/story-sort.ts';

const s = (id, o = {}) => ({ id, date: '2024-01-01', media: 'モバエム', seriesOrder: 0, orderValue: 0, episodeNo: 1, ...o });
const ids = (list) => list.map((x) => x.id);

test('ポップアップ選択肢は初出とタイトルのみ', () => {
  assert.deepEqual(
    STORY_SORT_KEYS.map((k) => k.id),
    ['date', 'name'],
  );
  assert.deepEqual(
    STORY_SORT_KEYS.map((k) => k.label),
    ['初出', 'タイトル'],
  );
  assert.deepEqual(
    STORY_NOTION_SORT.map((r) => `${r.key}.${r.dir}`),
    ['date.desc'],
  );
  assert.equal(STORY_DEFAULT_SORT, 'date.desc');
});

test('一覧既定ルール: 初出の新しい順', () => {
  const list = [s('a', { date: '2020-01-01' }), s('b', { date: '2024-05-01' }), s('c', { date: '2022-03-01' })];
  assert.deepEqual(
    ids([...list].sort((a, b) => compareStoriesByRules(a, b, STORY_NOTION_SORT))),
    ['b', 'c', 'a'],
  );
});

test('第1キー: 初出は新しい順 (古い順では逆)', () => {
  const list = [s('a', { date: '2020-01-01' }), s('b', { date: '2024-05-01' }), s('c', { date: '2022-03-01' })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['b', 'c', 'a']);
  assert.deepEqual(ids(sortStoriesOldest(list)), ['a', 'c', 'b']);
});

test('第1キーが優先され、後続キーでは覆らない', () => {
  const list = [s('old', { date: '2020-01-01', media: 'モバエム', orderValue: 99 }), s('new', { date: '2021-01-01', media: 'ポータル', orderValue: 0 })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['new', 'old']);
});

test('第2キー: 初出メディアは MEDIA_ORDER の昇順 (同じ初出の中)', () => {
  const list = [s('p', { media: 'ポータル' }), s('m', { media: 'モバエム' }), s('c', { media: 'サイスタ' }), s('e', { media: 'エムステ' })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['m', 'e', 'c', 'p']);
});

test('メディア: 未知の媒体は既知の後ろ(名前順)、空は最後', () => {
  const list = [s('none', { media: '' }), s('z', { media: 'Zeta' }), s('a', { media: 'Alpha' }), s('p', { media: 'ポータル' })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['p', 'a', 'z', 'none']);
  assert.equal(mediaRank('モバエム'), 0);
  assert.equal(mediaRank('ポータル'), 3);
  assert.equal(mediaRank('ツアマス'), 4);
  assert.equal(mediaRank('その他'), 5);
  assert.equal(mediaRank('Other'), 5);
  assert.equal(mediaRank('未知'), 6);
});

test('第3キー: order(シリーズ) は降順 (空は末尾)', () => {
  const list = [s('n', { seriesOrder: null }), s('lo', { seriesOrder: 1 }), s('hi', { seriesOrder: 5 })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['hi', 'lo', 'n']);
});

test('第4キー: order は高い方から (空は末尾、0 は空ではない)', () => {
  const list = [s('n', { orderValue: null }), s('zero', { orderValue: 0 }), s('hi', { orderValue: 7 })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['hi', 'zero', 'n']);
});

test('第5キー: エピソード番号は高い方から (空は末尾)', () => {
  const list = [s('n', { episodeNo: null }), s('e1', { episodeNo: 1 }), s('e3', { episodeNo: 3 }), s('e2', { episodeNo: 2 })];
  assert.deepEqual(ids(sortStoriesNewest(list)), ['e3', 'e2', 'e1', 'n']);
});

test('空の扱いは昇順でも末尾 (古い順)', () => {
  const list = [s('n', { episodeNo: null, orderValue: null }), s('e2', { episodeNo: 2 }), s('e1', { episodeNo: 1 })];
  assert.deepEqual(ids(sortStoriesOldest(list)), ['e1', 'e2', 'n']);
  const dates = [s('nodate', { date: '' }), s('d', { date: '2023-01-01' })];
  assert.deepEqual(ids(sortStoriesNewest(dates)), ['d', 'nodate']);
  assert.deepEqual(ids(sortStoriesOldest(dates)), ['d', 'nodate']);
});

test('古い順: 同じ初出の中は media 昇順 → series/order/episode 昇順', () => {
  const list = [
    s('b-ep2', { seriesOrder: 1, orderValue: 0, episodeNo: 2 }),
    s('b-ep1', { seriesOrder: 1, orderValue: 0, episodeNo: 1 }),
    s('a-ep1', { seriesOrder: 0, orderValue: 3, episodeNo: 1 }),
    s('portal', { media: 'ポータル', seriesOrder: 0, orderValue: 0, episodeNo: 1 }),
  ];
  assert.deepEqual(ids(sortStoriesOldest(list)), ['a-ep1', 'b-ep1', 'b-ep2', 'portal']);
});

test('すべて同じキーなら 0 で、安定ソートにより元の並びを保つ', () => {
  const a = s('a');
  const b = s('b');
  assert.equal(compareStories(a, b, NOTION_SORT), 0);
  assert.equal(compareStories(a, b, CHRONOLOGICAL_SORT), 0);
  assert.deepEqual(ids(sortStoriesNewest([b, a])), ['b', 'a']);
});

test('入力配列を破壊しない', () => {
  const list = [s('a', { date: '2020-01-01' }), s('b', { date: '2024-01-01' })];
  sortStoriesNewest(list);
  assert.deepEqual(ids(list), ['a', 'b']);
});

test('seriesOrderOf: 先頭シリーズの order。無い・未設定は null', () => {
  const map = new Map([['x', 3], ['y', null], ['z', 0]]);
  assert.equal(seriesOrderOf(['x', 'z'], map), 3);
  assert.equal(seriesOrderOf(['z'], map), 0);
  assert.equal(seriesOrderOf(['y'], map), null);
  assert.equal(seriesOrderOf(['unknown'], map), null);
  assert.equal(seriesOrderOf([], map), null);
});
