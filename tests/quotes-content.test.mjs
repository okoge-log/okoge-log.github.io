import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeQuoteEntries, quoteEntryFromMdx, toQuoteDateOnly } from '../src/lib/quotes-merge.ts';

describe('toQuoteDateOnly', () => {
  it('文字列と Date を YYYY-MM-DD にする', () => {
    assert.equal(toQuoteDateOnly('2026-12-05'), '2026-12-05');
    assert.equal(toQuoteDateOnly('2026-12-05T15:00:00.000Z'), '2026-12-05');
    assert.equal(toQuoteDateOnly(new Date(Date.UTC(2026, 11, 5))), '2026-12-05');
  });
});

describe('mergeQuoteEntries', () => {
  it('同じ id は MDX が上書きし、新規 MDX は追加する', () => {
    const legacy = [
      {
        id: 'aaa',
        title: '旧A',
        reading: '',
        index: '',
        categories: [],
        characters: [],
        summary: 'old',
        aliases: '',
        source: '',
        firstAppearance: '',
        addedAt: '2026-01-01',
        updatedAt: '2026-01-01',
        related: [],
        links: [],
        hasBody: true,
        searchText: '',
      },
    ];
    const mdx = [
      {
        id: 'aaa',
        data: {
          title: '新A',
          summary: 'new',
          cover: '/images/quotes/x.webp',
          addedAt: '2026-12-05',
        },
      },
      {
        id: 'bbb',
        data: { title: '新規B', addedAt: '2026-12-05' },
      },
    ];
    const merged = mergeQuoteEntries(legacy, mdx);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].title, '新A');
    assert.equal(merged[0].cover, '/images/quotes/x.webp');
    assert.equal(merged[1].id, 'bbb');
  });
});

describe('draft merge behaviour', () => {
  it('下書き MDX を混ぜると同 id を上書きできる (プレビュー用)', () => {
    const legacy = [
      {
        id: 'demo',
        title: '公開側',
        reading: '',
        index: '',
        categories: [],
        characters: [],
        summary: 'live',
        aliases: '',
        source: '',
        firstAppearance: '',
        addedAt: '2026-01-01',
        updatedAt: '2026-01-01',
        related: [],
        links: [],
        hasBody: true,
        searchText: '',
      },
    ];
    const draftMdx = [
      {
        id: 'demo',
        data: { title: '下書き側', summary: 'draft', addedAt: '2026-12-05' },
      },
      {
        id: 'only-draft',
        data: { title: '新規下書き', addedAt: '2026-12-05' },
      },
    ];
    const merged = mergeQuoteEntries(legacy, draftMdx);
    assert.equal(merged.find((q) => q.id === 'demo')?.title, '下書き側');
    assert.ok(merged.some((q) => q.id === 'only-draft'));
  });
});

describe('quoteEntryFromMdx', () => {
  it('frontmatter を QuoteEntry に写す (id はファイル名)', () => {
    const q = quoteEntryFromMdx({
      id: 'real-id',
      data: {
        title: 'タイトル',
        reading: 'たいとる',
        categories: ['パッション語録'],
        addedAt: '2026-12-05',
        related: [{ id: 'other', title: '別' }],
        links: [{ title: '公式', url: 'https://example.com' }],
        cover: '/images/quotes/a.webp',
        ogImage: '/images/quotes/a-og.webp',
      },
    });
    assert.equal(q.id, 'real-id');
    assert.equal(q.hasBody, true);
    assert.equal(q.addedAt, '2026-12-05');
    assert.equal(q.related[0].id, 'other');
    assert.equal(q.ogImage, '/images/quotes/a-og.webp');
  });
});
