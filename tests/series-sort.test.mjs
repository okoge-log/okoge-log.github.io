import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SERIES_DEFAULT_SORT,
  SERIES_NOTION_SORT,
  SERIES_SORT_KEYS,
  compareSeries,
  sortSeries,
} from '../src/lib/series-sort.ts';
import {
  DIRECTION_LABELS,
  SORT_NONE,
  encodeSortParam,
  parseSortRules,
  parseSortToken,
  rulesFromSortParam,
  serializeSortRules,
} from '../src/lib/notion-sort.ts';

const s = (id, o = {}) => ({ id, name: id, date: '2020-01-01', media: ['モバエム'], orderValue: 0, ...o });
const ids = (list) => list.map((x) => x.id);

test('既定は media → 初出 → order → name (すべて昇順)', () => {
  assert.deepEqual(
    SERIES_NOTION_SORT.map((r) => `${r.key}.${r.dir}`),
    ['media.asc', 'date.asc', 'order.asc', 'name.asc'],
  );
  assert.equal(SERIES_DEFAULT_SORT, 'media.asc,date.asc,order.asc,name.asc');
});

test('第1キー: メディアは MEDIA_ORDER 昇順', () => {
  const list = [s('p', { media: ['ポータル'] }), s('m', { media: ['モバエム'] }), s('c', { media: ['サイスタ'] })];
  assert.deepEqual(ids(sortSeries(list)), ['m', 'c', 'p']);
});

test('同じメディア内は初出の古い順', () => {
  const list = [
    s('new', { date: '2022-01-01' }),
    s('old', { date: '2020-01-01' }),
    s('mid', { date: '2021-06-01' }),
  ];
  assert.deepEqual(ids(sortSeries(list)), ['old', 'mid', 'new']);
});

test('同じ初出なら order 昇順、空は末尾', () => {
  const list = [s('n', { orderValue: null }), s('hi', { orderValue: 5 }), s('lo', { orderValue: 1 })];
  assert.deepEqual(ids(sortSeries(list)), ['lo', 'hi', 'n']);
});

test('方向を反転できる (初出だけ新しい順)', () => {
  const rules = [{ key: 'date', dir: 'desc' }];
  const list = [s('a', { date: '2020-01-01' }), s('b', { date: '2022-01-01' })];
  assert.deepEqual(ids(sortSeries(list, rules)), ['b', 'a']);
});

test('型ごとの方向ラベル', () => {
  assert.equal(DIRECTION_LABELS.date.asc, '古い→新しい');
  assert.equal(DIRECTION_LABELS.date.desc, '新しい→古い');
  assert.equal(DIRECTION_LABELS.number.asc, '低い→高い');
  assert.equal(DIRECTION_LABELS.text.asc, 'A→Z');
  assert.equal(DIRECTION_LABELS.select.asc, '昇順で並べ替え');
});

test('シリアライズ / パース / none', () => {
  assert.equal(serializeSortRules(SERIES_NOTION_SORT), SERIES_DEFAULT_SORT);
  assert.deepEqual(parseSortRules(SERIES_DEFAULT_SORT, SERIES_SORT_KEYS), SERIES_NOTION_SORT);
  assert.equal(parseSortRules('media.asc,bogus.asc', SERIES_SORT_KEYS), null);
  assert.deepEqual(parseSortToken(SORT_NONE, SERIES_SORT_KEYS), []);
  assert.equal(encodeSortParam(SERIES_NOTION_SORT, SERIES_NOTION_SORT), '');
  assert.equal(encodeSortParam([], SERIES_NOTION_SORT), SORT_NONE);
  assert.deepEqual(rulesFromSortParam(null, SERIES_SORT_KEYS, SERIES_NOTION_SORT), SERIES_NOTION_SORT);
  assert.equal(compareSeries(s('a'), s('a')), 0);
});
