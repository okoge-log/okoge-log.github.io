import assert from 'node:assert/strict';
import test from 'node:test';
import { gallerySignature, renderLiveGallerySection } from '../src/lib/live-gallery.ts';

test('ギャラリー署名は枚数とURLが変わると変わる', () => {
  const a = gallerySignature([{ n: 1, visibility: 'private', url: '/a.png', reason: 'ok' }]);
  const b = gallerySignature([{ n: 1, visibility: 'private', url: '/b.png', reason: 'ok' }]);
  assert.notEqual(a, b);
  assert.equal(a, gallerySignature([{ n: 1, visibility: 'private', url: '/a.png', reason: 'ok' }]));
});

test('保存直後のギャラリーHTMLは画像URLを出す', () => {
  const section = {
    dataset: { galleryDb: 'series', galleryId: '4025f9917ad0', galleryReady: '1' },
    hidden: true,
    innerHTML: '',
  };
  renderLiveGallerySection(section, [{ n: 1, visibility: 'private', url: 'https://work.example/private-images/x/10001.png', reason: 'ok' }], {
    alt: 'MOIW 2023',
    heading: '画像',
    placeholder: '/images/placeholder.svg',
    frameClass: 'w-full max-w-3xl',
    imageClass: 'block h-auto max-w-full',
    columns: 1,
  });
  assert.equal(section.hidden, false);
  assert.match(section.innerHTML, /private-images\/x\/10001\.png/);
  assert.match(section.innerHTML, /個人用画像/);
  assert.equal(section.dataset.galleryReady, undefined);
});
