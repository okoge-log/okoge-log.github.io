import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  QUOTE_NOTION_SORT,
  QUOTE_SORT_KEYS,
  compareQuotes,
  migrateLegacyQuoteSort,
  sortQuotes,
} from '../src/lib/quote-sort.ts';
import { rulesFromSortParam } from '../src/lib/notion-sort.ts';

const q = (partial) => ({
  id: partial.id,
  title: partial.title,
  reading: partial.reading ?? '',
  firstAppearance: partial.firstAppearance ?? '',
  order: partial.order ?? 0,
});

describe('quote-sort', () => {
  it('キーは初出とタイトルのみ', () => {
    assert.deepEqual(
      QUOTE_SORT_KEYS.map((k) => k.id),
      ['date', 'name'],
    );
  });

  it('既定は初出が新しい順', () => {
    assert.deepEqual(QUOTE_NOTION_SORT, [{ key: 'date', dir: 'desc' }]);
  });

  it('初出の新しい順・空は末尾', () => {
    const list = [
      q({ id: 'a', title: 'A', firstAppearance: '2020-01-01', order: 1 }),
      q({ id: 'b', title: 'B', firstAppearance: '2024-06-01', order: 2 }),
      q({ id: 'c', title: 'C', firstAppearance: '', order: 0 }),
    ];
    assert.deepEqual(
      sortQuotes(list).map((x) => x.id),
      ['b', 'a', 'c'],
    );
  });

  it('タイトル昇順は読みを優先', () => {
    const list = [
      q({ id: '1', title: '漢字', reading: 'かんじ', order: 1 }),
      q({ id: '2', title: 'あいう', reading: 'あいう', order: 2 }),
    ];
    const sorted = sortQuotes(list, [{ key: 'name', dir: 'asc' }]);
    assert.equal(sorted[0].id, '2');
  });

  it('旧 URL を新形式へ寄せる', () => {
    assert.equal(migrateLegacyQuoteSort('new'), 'date.desc');
    assert.equal(migrateLegacyQuoteSort('first-asc'), 'date.asc');
    assert.equal(migrateLegacyQuoteSort('kana'), 'name.asc');
    assert.equal(migrateLegacyQuoteSort('date.desc'), null);
  });

  it('旧トークン経由でも rulesFromSortParam が解釈できる', () => {
    const rules = rulesFromSortParam(migrateLegacyQuoteSort('kana'), QUOTE_SORT_KEYS, QUOTE_NOTION_SORT);
    assert.deepEqual(rules, [{ key: 'name', dir: 'asc' }]);
    assert.equal(compareQuotes(q({ id: 'a', title: 'B' }), q({ id: 'b', title: 'A' }), rules) > 0, true);
  });
});
