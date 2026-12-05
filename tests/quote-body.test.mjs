import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { archiveLinkCardHtml, enhanceQuoteBody, parseArchivePath } from '../src/lib/quote-body.ts';

describe('parseArchivePath', () => {
  it('語録・ストーリー・シリーズのパスを解釈する', () => {
    assert.deepEqual(parseArchivePath('/quotes/abc123/'), { kind: 'quote', id: 'abc123' });
    assert.deepEqual(parseArchivePath('/stories/s1/'), { kind: 'story', id: 's1' });
    assert.deepEqual(parseArchivePath('https://example.com/series/r1/'), { kind: 'series', id: 'r1' });
    assert.equal(parseArchivePath('/blog/hello/'), null);
  });
});

describe('enhanceQuoteBody', () => {
  it('参照行を統一カードにする', () => {
    const html = `<p>参照：<a href="/quotes/f84200f04c71/" rel="noopener noreferrer">へえ、プロデューサーはそういうのが好きなんだ</a> </p>`;
    const out = enhanceQuoteBody(html);
    assert.match(out, /nb-archive-card/);
    assert.match(out, /data-kind="quote"/);
    assert.match(out, /パッション語録/);
    assert.doesNotMatch(out, /<p>参照：/);
  });

  it('関連語録 callout を統一カードにする', () => {
    const html = `<div class="nb-callout nb-bg-gray"><div class="nb-callout-body"><p>関連語録：<a href="/quotes/e468239a5dca/" rel="noopener noreferrer">LINK</a> </p></div></div>`;
    const out = enhanceQuoteBody(html, {
      resolve: (kind, id, href) => ({ kind, id, href, title: 'LINK', meta: 'トークアプリ' }),
    });
    assert.match(out, /nb-archive-card-title">LINK</);
    assert.match(out, /トークアプリ/);
    assert.doesNotMatch(out, /nb-callout/);
  });

  it('文中のインライン語録リンクはそのまま', () => {
    const html = `<p>これは<a href="/quotes/abc/">語録</a>の話。</p>`;
    assert.equal(enhanceQuoteBody(html), html);
  });

  it('サイト内 nb-card を統一カードにし、外部は残す', () => {
    const internal = `<a class="nb-card" href="/stories/st1/" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">ある話</span><span class="nb-card-url">/stories/st1/</span></a>`;
    const external = `<a class="nb-card" href="https://example.com/x" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">外部</span><span class="nb-card-url">https://example.com/x</span></a>`;
    const out = enhanceQuoteBody(internal + external);
    assert.match(out, /data-kind="story"/);
    assert.match(out, /ストーリー/);
    assert.match(out, /class="nb-card"/);
    assert.match(out, /https:\/\/example\.com\/x/);
  });
});

describe('archiveLinkCardHtml', () => {
  it('種別ラベル付きカードを出す', () => {
    const html = archiveLinkCardHtml({ kind: 'series', id: 'r1', href: '/series/r1/', title: 'シリーズA', meta: 'ゲーム' });
    assert.match(html, /シリーズ</);
    assert.match(html, /シリーズA/);
    assert.match(html, /ゲーム/);
  });
});
