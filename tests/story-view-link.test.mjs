import assert from 'node:assert/strict';
import test from 'node:test';
import { LINK_POLICY, classifyLink, hostnameOf, matchesDomain, pickViewLinks, renderViewLinks } from '../src/lib/story-view-link.ts';

const story = (o = {}) => ({
  categories: ['CONNECT WITH MUSIC！'],
  sourceId: '',
  archiveMissing: false,
  officialUrl: '',
  otherUrl: '',
  videoId: '',
  videoStart: null,
  episodeNo: null,
  magazineId: '',
  ...o,
});

test('ドメイン照合は完全一致かサブドメイン (部分文字列では当たらない)', () => {
  assert.equal(matchesDomain('asobistory.asobistore.jp', 'asobistore.jp'), true);
  assert.equal(matchesDomain('asobistore.jp', 'asobistore.jp'), true);
  assert.equal(matchesDomain('evil-asobistore.jp', 'asobistore.jp'), false);
  assert.equal(matchesDomain('asobistore.jp.evil.example', 'asobistore.jp'), false);
});

test('hostnameOf: www と末尾ドットを除き小文字にする。不正な URL は空', () => {
  assert.equal(hostnameOf('https://WWW.Example.com./a'), 'example.com');
  assert.equal(hostnameOf('not a url'), '');
});

test('公式判定: Notion のデータ (公式ページURL列 / wiki) が最優先', () => {
  assert.equal(classifyLink('official', 'https://www.lantis.jp/x'), 'official');
  assert.equal(classifyLink('wiki', 'https://idolmaster.jp/'), 'unofficial');
});

test('公式判定: ドメインで公式/非公式/判定不能に分ける', () => {
  assert.equal(classifyLink('play', 'https://asobistory.asobistore.jp/episode/entrance/abc/1'), 'official');
  assert.equal(classifyLink('detail', 'https://sidem-5thanv.idolmaster.jp/'), 'official');
  assert.equal(classifyLink('play', 'https://wikiwiki.jp/imas-sidem/page'), 'unofficial');
  assert.equal(classifyLink('other', 'https://dic.pixiv.net/a/x'), 'unofficial');
  assert.equal(classifyLink('play', 'https://www.youtube.com/watch?v=abc'), 'unknown');
  assert.equal(classifyLink('other', 'https://example.org/'), 'unknown');
  assert.equal(classifyLink('other', ''), 'unknown');
});

test('設定の公式ドメインと非公式ドメインが重複しない', () => {
  const dup = LINK_POLICY.officialDomains.filter((d) => LINK_POLICY.unofficialDomains.includes(d));
  assert.deepEqual(dup, []);
});

test('複数URL: 優先順 (詳細 > 再生 > 公式 > 雑誌 > その他) で最大 maxLinks 件、残りは hidden', () => {
  const links = [
    { kind: 'other', url: 'https://a.example/o' },
    { kind: 'detail', url: 'https://asobistory.asobistore.jp/d' },
    { kind: 'official', url: 'https://idolmaster-official.jp/o' },
    { kind: 'play', url: 'https://asobistory.asobistore.jp/p' },
    { kind: 'wiki', url: 'https://wikiwiki.jp/w' },
  ];
  const { shown, hidden } = pickViewLinks(links);
  assert.deepEqual(shown.map((l) => l.kind), ['detail', 'play']);
  assert.equal(hidden, 2);
  assert.equal(pickViewLinks(links, 10).shown.some((l) => l.kind === 'wiki'), false);
});

test('リンク名は詳細ページの外部リンクと同じ表記 (詳細ページが上、最初から再生が下)', () => {
  const { shown } = pickViewLinks([
    { kind: 'play', url: 'https://asobistory.asobistore.jp/p' },
    { kind: 'detail', url: 'https://asobistory.asobistore.jp/d' },
  ]);
  assert.deepEqual(shown.map((l) => l.label), ['詳細ページ', '最初から再生']);
});

test('URL が無いストーリーは何も出さない', () => {
  assert.equal(renderViewLinks(story(), '/stories/x/'), '');
  assert.equal(renderViewLinks(story({ archiveMissing: true, categories: ['リアルイベント'] }), '/stories/x/'), '');
});

test('カードのリンクはホスト名を出さず、マウスオーバー用の説明に載せる', () => {
  const html = renderViewLinks(story({ sourceId: 'abc123' }), '/stories/x/');
  assert.doesNotMatch(html, /sm:inline/);
  assert.match(html, /group-hover\/vlink:block/);
  assert.match(html, /flex-col/);
  assert.match(html, /最初から再生/);
  const detailAt = html.indexOf('/detail/');
  const playAt = html.indexOf('/episode/entrance/');
  assert.ok(detailAt >= 0 && playAt > detailAt);
  assert.match(html, /asobistory\.asobistore\.jp \(ASOBI STORY\)/);
  assert.match(html, /class="sr-only"> asobistory\.asobistore\.jp \(ASOBI STORY\)/);
});

test('アーカイブのストーリー: 公式バッジ + 別タブ + rel', () => {
  const html = renderViewLinks(story({ sourceId: 'abc123' }), '/stories/x/');
  assert.match(html, /data-origin="official"/);
  assert.match(html, />公式</);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /href="https:\/\/asobistory\.asobistore\.jp\/episode\/entrance\/abc123\/1"/);
});

test('公式リンクは emerald ではなくサイト chrome の stone 無彩色', () => {
  const html = renderViewLinks(story({ sourceId: 'abc123' }), '/stories/x/');
  assert.match(html, /data-origin="official"/);
  assert.match(html, /border-stone-300/);
  assert.match(html, /bg-stone-50/);
  assert.match(html, /text-stone-800/);
  assert.match(html, /bg-stone-600/);
  assert.doesNotMatch(html, /emerald/);
});

test('非公式 (wikiwiki) は「非公式」の文字で示し、警告色ではなく淡い stone', () => {
  const html = renderViewLinks(story({ otherUrl: 'https://wikiwiki.jp/imas-sidem/story' }), '/stories/x/');
  assert.match(html, /data-origin="unofficial"/);
  assert.match(html, /Wikiページ/);
  assert.match(html, />非公式</);
  assert.match(html, /border-stone-200/);
  assert.match(html, /text-stone-500/);
  assert.match(html, /bg-stone-400/);
  assert.doesNotMatch(html, /amber|orange|yellow|slate-/);
});

test('判定不能 (YouTube) は「公式か不明」', () => {
  const html = renderViewLinks(story({ videoId: 'abc', categories: ['Other'] }), '/stories/x/');
  assert.match(html, /data-origin="unknown"/);
  assert.match(html, />公式か不明</);
  assert.match(html, /youtube\.com\/watch\?v=abc/);
});

test('URL は HTML エスケープされる。http(s) 以外は出さない', () => {
  const html = renderViewLinks(story({ otherUrl: 'https://example.org/?a=1&b="x"<y>' }), '/stories/x/');
  assert.doesNotMatch(html, /<y>/);
  assert.match(html, /&amp;b=/);
  assert.equal(renderViewLinks(story({ otherUrl: 'javascript:alert(1)' }), '/stories/x/'), '');
});

test('件数が多いと「ほか N 件」を詳細ページへ', () => {
  const html = renderViewLinks(story({ sourceId: 'abc', officialUrl: 'https://idolmaster-official.jp/x', magazineId: 'm1' }), '/stories/x/');
  assert.match(html, /ほか 2 件/);
  assert.match(html, /href="\/stories\/x\/"/);
});
