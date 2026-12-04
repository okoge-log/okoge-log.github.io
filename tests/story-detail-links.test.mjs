import assert from 'node:assert/strict';
import test from 'node:test';
import { partitionStoryLinks, storyDetailLinkLabel } from '../src/lib/story-view-link.ts';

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

test('storyDetailLinkLabel: 非公式の再生は関連リンク', () => {
  assert.equal(storyDetailLinkLabel('play', 'https://asobistory.asobistore.jp/episode/entrance/x/'), '最初から再生');
  assert.equal(storyDetailLinkLabel('play', 'https://wikiwiki.jp/x'), '関連リンク');
  assert.equal(storyDetailLinkLabel('wiki', 'https://wikiwiki.jp/x'), '非公式まとめ');
});