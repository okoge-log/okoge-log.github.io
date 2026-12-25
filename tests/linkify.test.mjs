import assert from 'node:assert/strict';
import test from 'node:test';
import { splitLinks, splitRichText } from '../src/lib/linkify.ts';

test('http(s) の URL だけをリンクにし、前後の文章はテキストのまま', () => {
  const parts = splitLinks('出典は https://example.com/a?b=1 です。http://example.org/x も参照');
  assert.deepEqual(parts, [
    { type: 'text', text: '出典は ' },
    { type: 'link', text: 'https://example.com/a?b=1', href: 'https://example.com/a?b=1' },
    { type: 'text', text: ' です。' },
    { type: 'link', text: 'http://example.org/x', href: 'http://example.org/x' },
    { type: 'text', text: ' も参照' },
  ]);
});

test('末尾の句読点・閉じ括弧は URL に含めない (対応する括弧を持つ URL は維持)', () => {
  assert.equal(splitLinks('(https://example.com/a).')[1].href, 'https://example.com/a');
  assert.equal(splitLinks('https://example.com/a、次')[0].href, 'https://example.com/a');
  assert.equal(splitLinks('https://ja.wikipedia.org/wiki/A_(B)')[0].href, 'https://ja.wikipedia.org/wiki/A_(B)');
});

test('http(s) 以外のスキームはリンクにしない', () => {
  for (const s of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://example.com/a', 'file:///etc/passwd', 'vbscript:x', '//evil.example.com']) {
    assert.deepEqual(splitLinks(s), [{ type: 'text', text: s }]);
  }
});

test('HTML らしい文字列もそのままテキスト断片として返し、リンクの href は URL として正規化される', () => {
  const parts = splitLinks('<img src=x onerror=alert(1)> https://example.com/"onmouseover="x');
  assert.equal(parts.every((p) => p.type === 'text' || /^https?:\/\//.test(p.href)), true);
  assert.equal(parts[0].type, 'text');
  assert.equal(parts[0].text.startsWith('<img src=x onerror=alert(1)>'), true);
  for (const p of parts) if (p.type === 'link') assert.equal(p.href.includes('"'), false);
});

test('備考の [表示](URL) は表示文字をリンクにし、残りの URL もリンクにする', () => {
  assert.deepEqual(splitRichText('出典 [公式](https://961pro.jp/#archive) と https://example.com/a'), [
    { type: 'text', text: '出典 ' },
    { type: 'link', text: '公式', href: 'https://961pro.jp/#archive' },
    { type: 'text', text: ' と ' },
    { type: 'link', text: 'https://example.com/a', href: 'https://example.com/a' },
  ]);
  assert.deepEqual(splitRichText('[詳細](/characters/1/)'), [{ type: 'link', text: '詳細', href: '/characters/1/' }]);
  assert.deepEqual(splitRichText('[x](javascript:alert(1))'), [{ type: 'text', text: '[x](javascript:alert(1))' }]);
});

test('URL が無ければ1つのテキスト、空文字は空配列', () => {
  assert.deepEqual(splitLinks('ただの備考'), [{ type: 'text', text: 'ただの備考' }]);
  assert.deepEqual(splitLinks(''), []);
});
