import assert from 'node:assert/strict';
import test from 'node:test';
import { X_WIDGETS_SRC, xEmbedBlockquoteHtml } from '../src/lib/x-embed.ts';
import { mangaXLinkView } from '../src/lib/manga-x-links.ts';

const POST = 'https://x.com/SideM_GS/status/1234567890123456789';

test('埋め込み blockquote は x.com/<user>/status/<id> の URL を持つ', () => {
  const html = xEmbedBlockquoteHtml(POST);
  assert.match(html, /^<blockquote class="twitter-tweet" data-dnt="true" data-theme="light"/);
  assert.ok(html.includes(`<a href="${POST}"></a>`));
});

test('twitter.com・クエリ付きの URL も x.com 形式に正規化して埋め込む', () => {
  assert.ok(xEmbedBlockquoteHtml('https://twitter.com/SideM_GS/status/1234567890123456789?s=20').includes(`href="${POST}"`));
});

test('テーマは dark/light を指定できる (それ以外は light)', () => {
  assert.match(xEmbedBlockquoteHtml(POST, 'dark'), /data-theme="dark"/);
  assert.match(xEmbedBlockquoteHtml(POST, 'light'), /data-theme="light"/);
});

test('X のポストでない URL・空は埋め込まない (X 以外のリンクに影響しない)', () => {
  for (const u of ['', 'https://asobistory.asobistore.jp/comic/viewer/1', 'https://x.com/SideM_GS', 'javascript:alert(1)', 'https://x.com/a/status/1"><script>']) {
    assert.equal(xEmbedBlockquoteHtml(u), '', u);
  }
});

test('埋め込みの対象は「Xの投稿へ」と同じ判定 (手動 xPostUrl / アーカイブ URL が X のポスト)', () => {
  const embeds = (m) => xEmbedBlockquoteHtml(mangaXLinkView(m).xUrl) !== '';
  assert.equal(embeds({ xPostUrl: POST, archiveUrl: 'https://example.com/a' }), true);
  assert.equal(embeds({ archiveUrl: POST }), true);
  assert.equal(embeds({ xPostUrl: POST, archiveUrl: POST }), true);
  assert.equal(embeds({ archiveUrl: 'https://example.com/a' }), false);
  assert.equal(embeds({}), false);
});

test('widgets.js は X 公式のドメイン', () => {
  assert.equal(new URL(X_WIDGETS_SRC).hostname, 'platform.x.com');
});
