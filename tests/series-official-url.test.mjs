import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateSeriesOfficialUrls, moveSeriesOfficialUrl } from '../scripts/lib/series-official-url.mjs';

test('リアルイベントのアーカイブ URL は公式 URL へ移す', () => {
  const row = {
    id: 'fbf0f3a01536',
    categories: ['リアルイベント'],
    archiveUrl: 'https://idolmaster-official.jp/live_event/sidem11th/',
  };
  assert.equal(moveSeriesOfficialUrl(row), true);
  assert.equal(row.officialUrl, 'https://idolmaster-official.jp/live_event/sidem11th/');
  assert.equal(row.archiveUrl, undefined);
});

test('公式 URL があるリアルイベントはアーカイブ URL を残さない', () => {
  const row = {
    categories: ['リアルイベント'],
    officialUrl: 'https://idolmaster-official.jp/a',
    archiveUrl: 'https://example.org/old',
  };
  assert.equal(moveSeriesOfficialUrl(row), true);
  assert.equal(row.officialUrl, 'https://idolmaster-official.jp/a');
  assert.equal(row.archiveUrl, undefined);
});

test('リアルイベント以外はアーカイブ URL のままにする', () => {
  const row = {
    categories: ['ストーリー・イベント'],
    archiveUrl: 'https://www.youtube.com/watch?v=abc',
  };
  assert.equal(moveSeriesOfficialUrl(row), false);
  assert.equal(row.archiveUrl, 'https://www.youtube.com/watch?v=abc');
  assert.equal(row.officialUrl, undefined);
});

test('一覧をまとめて移す', () => {
  const rows = [
    { categories: ['リアルイベント'], archiveUrl: 'https://idolmaster-official.jp/x' },
    { categories: ['雑誌'], archiveUrl: 'https://example.org/y' },
  ];
  assert.equal(migrateSeriesOfficialUrls(rows), 1);
  assert.equal(rows[0].officialUrl, 'https://idolmaster-official.jp/x');
  assert.equal(rows[1].officialUrl, undefined);
});
