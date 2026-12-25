import assert from 'node:assert/strict';
import test from 'node:test';
import { partitionStoryLinks, storyDetailLinkHostLine, storyDetailLinkHostSuffix, storyDetailLinkLabel } from '../src/lib/story-view-link.ts';

test('partitionStoryLinks: 公式アーカイブと wiki を分ける', () => {
  const links = [
    { kind: 'play', url: 'https://asobistory.asobistore.jp/episode/entrance/x/' },
    { kind: 'wiki', url: 'https://wikiwiki.jp/imas-sidem/x' },
    { kind: 'other', url: 'https://note.com/example' },
  ];
  const { official, unofficial } = partitionStoryLinks(links);
  assert.equal(official.length, 1);
  assert.equal(official[0].kind, 'play');
  assert.equal(unofficial.length, 2);
});

test('storyDetailLinkLabel: Wiki系は専用ラベル、それ以外の非公式再生は関連リンク', () => {
  assert.equal(storyDetailLinkLabel('play', 'https://asobistory.asobistore.jp/episode/entrance/x/'), '最初から再生');
  assert.equal(storyDetailLinkLabel('play', 'https://wikiwiki.jp/x'), 'Wikiページ');
  assert.equal(storyDetailLinkLabel('wiki', 'https://wikiwiki.jp/x'), 'Wikiページ');
  assert.equal(storyDetailLinkLabel('other', 'https://ja.wikipedia.org/wiki/x'), 'Wikiページ');
  assert.equal(storyDetailLinkLabel('other', 'https://dic.pixiv.net/a'), 'Wikiページ');
  assert.equal(storyDetailLinkLabel('play', 'https://note.com/x'), '関連リンク');
  assert.equal(storyDetailLinkLabel('wiki', 'https://example.org/x'), '非公式まとめ');
});

test('storyDetailLinkHostSuffix: ホスト種別ごとの括弧表記', () => {
  assert.equal(storyDetailLinkHostSuffix('play', 'https://asobistory.asobistore.jp/episode/x'), '(ASOBI STORY)');
  assert.equal(storyDetailLinkHostSuffix('play', 'https://www.youtube.com/watch?v=abc'), '(YouTube)');
  assert.equal(storyDetailLinkHostSuffix('wiki', 'https://wikiwiki.jp/imas-sidem/x'), '(ユーザーWiki)');
  assert.equal(storyDetailLinkHostSuffix('official', 'https://idolmaster-official.jp/foo'), '(外部 公式サイト)');
  assert.equal(storyDetailLinkHostSuffix('other', 'https://note.com/example'), '(外部 非公式サイト)');
});

test('storyDetailLinkHostLine: ホストと括弧を並べる', () => {
  assert.equal(
    storyDetailLinkHostLine('play', 'https://asobistory.asobistore.jp/episode/entrance/x/'),
    'asobistory.asobistore.jp (ASOBI STORY)',
  );
});