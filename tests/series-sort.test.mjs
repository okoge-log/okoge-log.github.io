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

test('ポップアップ選択肢は初出と名前のみ', () => {
  assert.deepEqual(
    SERIES_SORT_KEYS.map((k) => k.id),
    ['date', 'name'],
  );
  assert.deepEqual(
    SERIES_SORT_KEYS.map((k) => k.label),
    ['初出', '名前'],
  );
});

test('既定は初出の古い順', () => {
  assert.deepEqual(
    SERIES_NOTION_SORT.map((r) => `${r.key}.${r.dir}`),
    ['date.asc'],
  );
  assert.equal(SERIES_DEFAULT_SORT, 'date.asc');
});

test('既定: 初出の古い順、同日は id', () => {
  const list = [
    s('new', { date: '2022-01-01' }),
    s('old', { date: '2020-01-01' }),
    s('mid', { date: '2021-06-01' }),
  ];
  assert.deepEqual(ids(sortSeries(list)), ['old', 'mid', 'new']);
});

test('明示ルール: メディアは MEDIA_ORDER 昇順', () => {
  const rules = [{ key: 'media', dir: 'asc' }];
  const list = [s('p', { media: ['ポータル'] }), s('m', { media: ['モバエム'] }), s('c', { media: ['サイスタ'] })];
  assert.deepEqual(ids(sortSeries(list, rules)), ['m', 'c', 'p']);
});

test('明示ルール: 同じ初出なら order 昇順、空は末尾', () => {
  const rules = [
    { key: 'date', dir: 'asc' },
    { key: 'order', dir: 'asc' },
  ];
  const list = [s('n', { orderValue: null }), s('hi', { orderValue: 5 }), s('lo', { orderValue: 1 })];
  assert.deepEqual(ids(sortSeries(list, rules)), ['lo', 'hi', 'n']);
});

test('方向を反転できる (初出だけ新しい順)', () => {
  const rules = [{ key: 'date', dir: 'desc' }];
  const list = [s('a', { date: '2020-01-01' }), s('b', { date: '2022-01-01' })];
  assert.deepEqual(ids(sortSeries(list, rules)), ['b', 'a']);
});

test('名前順', () => {
  const rules = [{ key: 'name', dir: 'asc' }];
  const list = [s('い', { name: 'い' }), s('あ', { name: 'あ' }), s('う', { name: 'う' })];
  assert.deepEqual(ids(sortSeries(list, rules)), ['あ', 'い', 'う']);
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
  assert.equal(parseSortRules('media.asc,date.asc', SERIES_SORT_KEYS), null);
  assert.equal(parseSortRules('date.asc,bogus.asc', SERIES_SORT_KEYS), null);
  assert.deepEqual(parseSortToken(SORT_NONE, SERIES_SORT_KEYS), []);
  assert.equal(encodeSortParam(SERIES_NOTION_SORT, SERIES_NOTION_SORT), '');
  assert.equal(encodeSortParam([], SERIES_NOTION_SORT), SORT_NONE);
  assert.deepEqual(rulesFromSortParam(null, SERIES_SORT_KEYS, SERIES_NOTION_SORT), SERIES_NOTION_SORT);
  assert.equal(compareSeries(s('a'), s('a')), 0);
});
