import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSeriesLinks } from '../src/lib/story-links.ts';
import { pickViewLinks, renderArchiveLink, renderSeriesViewLinks } from '../src/lib/story-view-link.ts';

test('シリーズリンク: 公式URLは kind=official', () => {
  const links = buildSeriesLinks({
    officialUrl: 'https://idolmaster-official.jp/live_event/sidem11th/',
    archiveUrl: 'https://example.org/old',
    categories: ['リアルイベント'],
  });
  assert.equal(links[0].kind, 'official');
  assert.equal(links[0].url, 'https://idolmaster-official.jp/live_event/sidem11th/');
});

test('シリーズリンク: アーカイブURLは kind=official (公式扱い)', () => {
  const links = buildSeriesLinks({
    archiveUrl: 'https://www.youtube.com/watch?v=abc',
    otherUrl: 'https://example.org/x',
    wikiUrl: 'https://wikiwiki.jp/sidem',
  });
  assert.deepEqual(
    links.map((l) => l.kind),
    ['official', 'other', 'wiki'],
  );
  assert.equal(links[0].url, 'https://www.youtube.com/watch?v=abc');
});

test('シリーズカード: アーカイブURLは ORIGIN_VIEW 公式バッジ (別種のアーカイブバッジではない)', () => {
  const html = renderSeriesViewLinks(
    { archiveUrl: 'https://www.youtube.com/watch?v=abc', wikiUrl: 'https://wikiwiki.jp/sidem' },
    '/series/x/',
  );
  assert.match(html, /data-origin="official"/);
  assert.match(html, />公式</);
  assert.match(html, /公式ページ/);
  assert.doesNotMatch(html, /アーカイブで読む/);
  assert.match(html, /data-origin="unofficial"/);
});

test('pickViewLinks: シリーズ優先順は official → other → wiki', () => {
  const { shown, hidden } = pickViewLinks(
    buildSeriesLinks({
      archiveUrl: 'https://idolmaster.jp/a',
      otherUrl: 'https://example.org/b',
      wikiUrl: 'https://wikiwiki.jp/c',
    }),
    { max: 2, priority: ['official', 'other', 'wiki'], labels: { official: '公式ページ', other: 'その他ページ', wiki: '非公式まとめ' } },
  );
  assert.equal(shown.length, 2);
  assert.equal(shown[0].kind, 'official');
  assert.equal(shown[0].origin, 'official');
  assert.equal(shown[1].kind, 'other');
  assert.equal(hidden, 1);
});

test('アーカイブURL列はドメインに依らず公式 (YouTube も official)', () => {
  const html = renderArchiveLink('https://www.youtube.com/watch?v=abc');
  assert.match(html, /data-origin="official"/);
  assert.match(html, />公式</);
});
