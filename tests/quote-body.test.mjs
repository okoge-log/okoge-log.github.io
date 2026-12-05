import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  archiveLinkCardHtml,
  enhanceQuoteBody,
  externalHostLabel,
  externalLinkCardHtml,
  parseArchivePath,
  splitLegacyExtUrlLabel,
} from '../src/lib/quote-body.ts';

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

  it('サイト内 nb-card は archive、外部 nb-card は ext に変換する', () => {
    const internal = `<a class="nb-card" href="/stories/st1/" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">ある話</span><span class="nb-card-url">/stories/st1/</span></a>`;
    const external = `<a class="nb-card" href="https://example.com/x" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">外部</span><span class="nb-card-desc">説明文</span><span class="nb-card-url">https://example.com/x</span></a>`;
    const out = enhanceQuoteBody(internal + external);
    assert.match(out, /data-kind="story"/);
    assert.match(out, /ストーリー/);
    assert.match(out, /nb-ext-card/);
    assert.match(out, /外部リンク · example\.com/);
    assert.match(out, /説明文/);
    assert.doesNotMatch(out, /class="nb-card"/);
  });

  it('nb-card-x を外部 X カードにする', () => {
    const html = `<a class="nb-card nb-card-x" href="https://x.com/SideM_GS/status/1" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">X(旧Twitter)の投稿 @SideM_GS</span><span class="nb-card-url">https://x.com/SideM_GS/status/1</span></a>`;
    const out = enhanceQuoteBody(html);
    assert.match(out, /nb-ext-card-x/);
    assert.match(out, /X の投稿/);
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

describe('externalLinkCardHtml', () => {
  it('Notion bookmark 風の外部カードを出す（本文左・サムネ右）', () => {
    const html = externalLinkCardHtml({
      href: 'https://www.example.com/a',
      title: '見出し',
      description: 'リード',
      image: '/images/quotes/x.webp',
    });
    assert.match(html, /nb-ext-card-media/);
    assert.match(html, /nb-ext-card-title">見出し</);
    assert.match(html, /外部リンク · example\.com/);
    assert.match(html, /nb-ext-card-body[\s\S]*nb-ext-card-media/);
    assert.doesNotMatch(html, /nb-ext-card-figure/);
    assert.equal(externalHostLabel('https://www.example.com/a'), 'example.com');
  });

  it('キャプション付きは figure ラップと data-caption を出す', () => {
    const html = externalLinkCardHtml({
      href: 'https://example.com/a',
      title: '見出し',
      urlLabel: 'example.com',
      caption: '出典メモ',
    });
    assert.match(html, /nb-ext-card-figure/);
    assert.match(html, /data-caption="出典メモ"/);
    assert.match(html, /nb-ext-card-caption">出典メモ</);
    assert.match(html, /nb-ext-card-url">example\.com</);
  });
});

describe('splitLegacyExtUrlLabel', () => {
  it('旧「キャプション / URL」行を分離する', () => {
    const href = 'https://example.com/path';
    assert.deepEqual(splitLegacyExtUrlLabel('出典A / https://example.com/path', href), {
      urlLabel: 'example.com',
      caption: '出典A',
    });
  });
});

describe('enhanceQuoteBody captions', () => {
  it('nb-card の data-caption / nb-card-caption を保持する', () => {
    const html = `<a class="nb-card" href="https://example.com/x" data-caption="補足A" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">外部</span><span class="nb-card-url">example.com</span><span class="nb-card-caption">補足A</span></a>`;
    const out = enhanceQuoteBody(html);
    assert.match(out, /nb-ext-card-figure/);
    assert.match(out, /data-caption="補足A"/);
    assert.match(out, /nb-ext-card-caption">補足A</);
    assert.match(out, /nb-ext-card-url">example\.com</);
  });

  it('旧 URL 行混在キャプションを分離する', () => {
    const html = `<a class="nb-card" href="https://example.com/x" target="_blank" rel="noopener noreferrer"><span class="nb-card-title">外部</span><span class="nb-card-url">雑誌タイトル / https://example.com/x</span></a>`;
    const out = enhanceQuoteBody(html);
    assert.match(out, /nb-ext-card-caption">雑誌タイトル</);
    assert.match(out, /nb-ext-card-url">example\.com</);
  });

  it('bare nb-ext-card の data-caption を figure 化する', () => {
    const html = `<a class="nb-ext-card" href="https://example.com/y" data-caption="手書き補足" target="_blank" rel="noopener noreferrer"><span class="nb-ext-card-body"><span class="nb-ext-card-kicker">外部リンク · example.com</span><span class="nb-ext-card-title">Y</span><span class="nb-ext-card-url">example.com</span></span></a>`;
    const out = enhanceQuoteBody(html);
    assert.match(out, /nb-ext-card-figure/);
    assert.match(out, /nb-ext-card-caption">手書き補足</);
  });
});
