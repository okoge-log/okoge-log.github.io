import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractQuoteCoverFromHtml,
  isLandscapeCoverRatio,
  resolveQuoteCover,
  resolveQuoteOgImage,
} from '../src/lib/quote-cover.ts';
import { archiveLinkCardHtml } from '../src/lib/quote-body.ts';

describe('isLandscapeCoverRatio', () => {
  it('16:9 と 1200×630 を横長とみなす', () => {
    assert.equal(isLandscapeCoverRatio(1200, 675), true);
    assert.equal(isLandscapeCoverRatio(1920, 1080), true);
    assert.equal(isLandscapeCoverRatio(1200, 630), true);
    assert.equal(isLandscapeCoverRatio(800, 1200), false);
  });
});

describe('extractQuoteCoverFromHtml', () => {
  it('本文の最初の静止画を返す', () => {
    const html = `
      <figure><img src="/images/quotes/a.webp" width="800" height="1200" /></figure>
      <figure><img src="/images/quotes/b.webp" width="1200" height="675" /></figure>
    `;
    const c = extractQuoteCoverFromHtml(html);
    assert.equal(c?.src, '/images/quotes/a.webp');
  });

  it('mp4 は飛ばして次の静止画を使う', () => {
    const html = `
      <img src="/images/quotes/x.mp4" width="400" height="500" />
      <img src="/images/quotes/y.webp" width="400" height="500" />
    `;
    assert.equal(extractQuoteCoverFromHtml(html)?.src, '/images/quotes/y.webp');
  });
});

describe('resolveQuoteCover / resolveQuoteOgImage', () => {
  it('cover フィールドを優先する', () => {
    const c = resolveQuoteCover({ cover: '/images/quotes/manual.webp' }, '<img src="/images/quotes/auto.webp" width="1200" height="675" />');
    assert.equal(c?.src, '/images/quotes/manual.webp');
  });

  it('cover 未指定なら本文先頭画像を使う', () => {
    const c = resolveQuoteCover({}, '<img src="/images/quotes/first.webp" width="800" height="600" />');
    assert.equal(c?.src, '/images/quotes/first.webp');
  });

  it('ogImage が無ければ cover を共有に使う', () => {
    const og = resolveQuoteOgImage({ cover: '/images/quotes/c.webp' }, '');
    assert.equal(og?.src, '/images/quotes/c.webp');
  });

  it('ogImage があれば共有だけ差し替える', () => {
    const fields = { cover: '/images/quotes/c.webp', ogImage: '/images/quotes/og.webp' };
    assert.equal(resolveQuoteCover(fields, '')?.src, '/images/quotes/c.webp');
    assert.equal(resolveQuoteOgImage(fields, '')?.src, '/images/quotes/og.webp');
  });

  it('ogImage/cover 未指定なら本文先頭を OGP にも使う', () => {
    const og = resolveQuoteOgImage({}, '<img src="/images/quotes/body.webp" />');
    assert.equal(og?.src, '/images/quotes/body.webp');
  });
});

describe('archiveLinkCardHtml + image', () => {
  it('カバー付きカードを出す', () => {
    const html = archiveLinkCardHtml({
      kind: 'quote',
      id: 'x',
      href: '/quotes/x/',
      title: '語録',
      image: '/images/quotes/c.webp',
    });
    assert.match(html, /nb-archive-card-media/);
    assert.match(html, /\/images\/quotes\/c\.webp/);
    assert.match(html, /nb-archive-card-body/);
  });
});
