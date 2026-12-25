import assert from 'node:assert/strict';
import test from 'node:test';
import {
  galleryCaption,
  moveIndex,
  panBy,
  stepZoom,
  toggleZoom,
  wheelZoom,
  zoomAt,
} from '../src/lib/gallery-lightbox.ts';

test('キャプションはページ名と連番', () => {
  assert.equal(galleryCaption('Café Parade　立ち絵　水嶋 咲', 3, 24), 'Café Parade　立ち絵　水嶋 咲　3 / 24');
  assert.equal(galleryCaption('  ', 1, 2), '1 / 2');
});

test('前後移動は端で止まる', () => {
  assert.equal(moveIndex(0, -1, 5), 0);
  assert.equal(moveIndex(4, 1, 5), 4);
  assert.equal(moveIndex(2, 1, 5), 3);
  assert.equal(moveIndex(0, 1, 0), 0);
});

test('ボタンの拡大縮小は範囲内', () => {
  assert.equal(stepZoom(1, { x: 0, y: 0 }, -1).scale, 1);
  assert.equal(stepZoom(1, { x: 10, y: 4 }, 1).scale, 1.25);
  assert.equal(stepZoom(5, { x: 0, y: 0 }, 1).scale, 5);
  assert.deepEqual(stepZoom(1.25, { x: 8, y: 0 }, -1), { scale: 1, pan: { x: 0, y: 0 } });
});

test('ホイールは上で拡大、下で縮小', () => {
  assert.ok(wheelZoom(1, -100) > 1);
  assert.equal(wheelZoom(1, 100), 1);
  assert.ok(wheelZoom(2, 100) < 2);
});

test('カーソル位置を保って拡大し、等倍ではパンしない', () => {
  const zoomed = zoomAt(1, { x: 0, y: 0 }, 2, { x: 40, y: -20 });
  assert.equal(zoomed.scale, 2);
  assert.equal(zoomed.pan.x, -40);
  assert.equal(zoomed.pan.y, 20);
  assert.deepEqual(panBy({ x: 5, y: 5 }, 3, 4, 1), { x: 0, y: 0 });
  assert.deepEqual(panBy({ x: 5, y: 5 }, 3, 4, 2), { x: 8, y: 9 });
  assert.deepEqual(toggleZoom(2, { x: 8, y: 9 }, { x: 0, y: 0 }), { scale: 1, pan: { x: 0, y: 0 } });
});
