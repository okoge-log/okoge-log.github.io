import assert from 'node:assert/strict';
import test from 'node:test';
import { richText } from '../src/lib/rich-text.ts';

test('bare URL in note becomes a link', () => {
  const html = richText('公式ページ：https://idolmaster-official.jp/news/01_20512');
  assert.match(html, /href="https:\/\/idolmaster-official\.jp\/news\/01_20512"/);
  assert.match(html, />https:\/\/idolmaster-official\.jp\/news\/01_20512</);
});

test('markdown URL is linked once', () => {
  const html = richText('[https://example.com/a](https://example.com/a)');
  assert.equal(html, '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">https://example.com/a</a>');
});

test('trailing punctuation stays outside the bare URL', () => {
  const html = richText('詳細は https://example.com/path。');
  assert.match(html, /href="https:\/\/example\.com\/path"/);
  assert.match(html, /<\/a>。/);
});
