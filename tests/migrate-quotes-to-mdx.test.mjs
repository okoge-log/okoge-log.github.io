import assert from 'node:assert/strict';
import test from 'node:test';
import { buildQuoteMdx, createStats, htmlToMdxBody } from '../scripts/migrate-quotes-to-mdx.mjs';

test('語録 HTML を Tina の MDX ブロックへ変換する', () => {
  const stats = createStats();
  const body = htmlToMdxBody(`
<p>本文の<strong>強調</strong>と<span class="nb-red">赤い文字</span>。</p>
<figure class="nb-figure"><img src="/images/quotes/a.webp" alt="代替" style="max-width:min(100%,480px)" /><figcaption>図の説明</figcaption></figure>
<div class="nb-cols nb-cols-2"><div class="nb-col"><figure class="nb-figure"><img src="/images/quotes/l.webp" alt="左" /></figure></div><div class="nb-col"><figure class="nb-figure"><img src="/images/quotes/r.webp" alt="右" /></figure></div></div>
<a class="nb-card nb-card-x" href="https://x.com/SideM_official/status/1" target="_blank"><span class="nb-card-title">投稿</span><span class="nb-card-url">補足です / https://x.com/SideM_official/status/1</span></a>
<div class="nb-callout nb-bg-gray"><div class="nb-callout-body"><p>引用です</p></div></div>
<figure class="nb-video"><div class="nb-video-frame"><iframe src="https://www.youtube-nocookie.com/embed/abc?rel=0&amp;start=3" title="動画タイトル"></iframe></div><figcaption>ここから</figcaption><p class="nb-video-link"><a href="https://www.youtube.com/watch?v=abc&amp;t=3s">YouTube で見る: 動画タイトル</a></p></figure>
`, stats);

  assert.match(body, /\*\*強調\*\*/);
  assert.match(body, /<span class="nb-red">赤い文字<\/span>/);
  assert.match(body, /<Figure[\s\S]*src=\{"\/images\/quotes\/a\.webp"\}[\s\S]*caption=\{"図の説明"\}/);
  assert.match(body, /<ImageRow[\s\S]*\/images\/quotes\/l\.webp[\s\S]*\/images\/quotes\/r\.webp/);
  assert.match(body, /<XPost url=\{"https:\/\/x\.com\/SideM_official\/status\/1"\} \/>/);
  assert.match(body, /補足です/);
  assert.match(body, /<Callout background=\{"gray"\} border=\{"gray"\}>[\s\S]*引用です/);
  assert.match(body, /<YouTube[\s\S]*href=\{"https:\/\/www\.youtube\.com\/watch\?v=abc&t=3s"\}[\s\S]*title=\{"動画タイトル"\}/);
  assert.equal(stats.colorSpans, 1);
  assert.equal(stats.figures, 1);
  assert.equal(stats.imageRows, 1);
  assert.equal(stats.imageWidthsDropped, 1);
  assert.equal(stats.callouts, 1);
  assert.equal(stats.youtubeEmbeds, 1);
  assert.equal(stats.xEmbeds, 1);
  assert.equal(stats.extCards, 0);
});

test('フロントマターは下書きで、公開用メタを残す', () => {
  const mdx = buildQuoteMdx({
    id: 'e600fd9d3e5b',
    title: 'H@NDMAN(ハンドマン)',
    reading: 'ハンドマン',
    index: 'H',
    categories: ['マスコット・キャラクター'],
    characters: [],
    summary: '公式マスコット。',
    aliases: '',
    source: '8th STAGE',
    firstAppearance: '2023-09-28',
    addedAt: '2026-08-10',
    updatedAt: '2026-08-10',
    related: [],
    links: [{ title: 'ライブ', url: 'https://example.com/a', date: '2023-10-28' }],
    searchText: '検索用',
    notionUrl: 'https://okoge-p.notion.site/example',
    cover: '/images/quotes/cover.webp',
  }, '<p>短い本文</p>');

  assert.match(mdx, /^---\n/);
  assert.match(mdx, /draft: true/);
  assert.match(mdx, /title: "H@NDMAN\(ハンドマン\)"/);
  assert.match(mdx, /cover: "\/images\/quotes\/cover\.webp"/);
  assert.match(mdx, /searchText: "検索用"/);
  assert.match(mdx, /notionUrl: "https:\/\/okoge-p\.notion\.site\/example"/);
  assert.match(mdx, /date: "2023-10-28"/);
  assert.match(mdx, /firstAppearance: "2023-09-28"/);
  assert.match(mdx, /addedAt: "2026-08-10"/);
  assert.match(mdx, /短い本文/);
  assert.doesNotMatch(mdx, /hasBody/);

  const published = buildQuoteMdx({
    id: 'e600fd9d3e5b',
    title: 'H@NDMAN(ハンドマン)',
    addedAt: '2026-08-10',
  }, '<p>短い本文</p>', createStats(), { draft: false });
  assert.match(published, /draft: false/);
});
