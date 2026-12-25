import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {
  formatSeriesGalleryDate,
  seriesCardUrl,
  seriesCardUrlLabel,
  seriesMediaColor,
} = await import(pathToFileURL(path.join(rootDir, 'src/lib/series-view.ts')).href);

test('ギャラリー日付は YYYY/MM/DD。空は空文字', () => {
  assert.equal(formatSeriesGalleryDate('2021-10-10'), '2021/10/10');
  assert.equal(formatSeriesGalleryDate('2014-01-02'), '2014/01/02');
  assert.equal(formatSeriesGalleryDate(''), '');
  assert.equal(formatSeriesGalleryDate('  '), '');
});

test('媒体色は大カテゴリ色。未知は無色 (紫の Other に落とさない)', () => {
  assert.equal(seriesMediaColor('サイスタ'), '#16a34a');
  assert.equal(seriesMediaColor('モバエム'), '#2563eb');
  assert.equal(seriesMediaColor('エムステ'), '#ec4899');
  assert.equal(seriesMediaColor('ツアマス'), '');
  assert.notEqual(seriesMediaColor('エムステ'), '#a855f7');
});

test('カード URL は archive → other。wiki は出さない', () => {
  assert.equal(
    seriesCardUrl({
      archiveUrl: 'https://www.youtube.com/watch?v=shHBO5VBfa4&t=2s',
      otherUrl: 'https://x.com/example',
      wikiUrl: 'https://wikiwiki.jp/sidem',
    }),
    'https://www.youtube.com/watch?v=shHBO5VBfa4&t=2s',
  );
  assert.equal(seriesCardUrl({ otherUrl: 'https://x.com/a', wikiUrl: 'https://wikiwiki.jp/x' }), 'https://x.com/a');
  assert.equal(seriesCardUrl({ wikiUrl: 'https://wikiwiki.jp/x' }), '');
  assert.equal(seriesCardUrl({ archiveUrl: 'not-a-url' }), '');
  assert.equal(
    seriesCardUrl({
      officialUrl: 'https://idolmaster-official.jp/live_event/sidem11th/',
      archiveUrl: 'https://example.org/old',
      categories: ['リアルイベント'],
    }),
    'https://idolmaster-official.jp/live_event/sidem11th/',
  );
});

test('URL ラベルはホストと短縮パス', () => {
  const label = seriesCardUrlLabel('https://www.youtube.com/watch?v=shHBO5VBfa4&t=2s', 22);
  assert.equal(label.host, 'youtube.com');
  assert.ok(label.rest.includes('…'));
  assert.ok(label.rest.length <= 22 - 'youtube.com'.length);
  const short = seriesCardUrlLabel('https://asobistory.asobistore.jp/a', 80);
  assert.equal(short.host, 'asobistory.asobistore.jp');
  assert.equal(short.rest, '/a');
});
