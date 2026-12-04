import assert from 'node:assert/strict';
import test from 'node:test';
import { OUTSIDE_IGNORE, TAP_SLOP_PX, isInsidePath, isTap } from '../src/scripts/outside-close.ts';

const node = (...selectors) => ({ matches: (sel) => selectors.some((s) => sel.split(',').map((x) => x.trim()).includes(s)) });

test('パネル (開閉ボタンを含む枠) の中の操作は枠内', () => {
  const panel = node();
  const chip = node();
  assert.equal(isInsidePath([chip, panel, node(), {}], [panel]), true);
});

test('枠の外の操作は枠外', () => {
  const panel = node();
  assert.equal(isInsidePath([node(), node(), {}], [panel]), false);
});

test('ダイアログ・ポップオーバーの中は、枠の外にあっても枠内扱い', () => {
  const panel = node();
  assert.equal(isInsidePath([node(), node('[role="dialog"]'), {}], [panel]), true);
  assert.equal(isInsidePath([node('dialog')], [panel]), true);
  assert.equal(isInsidePath([node('[popover]')], [panel]), true);
  assert.equal(isInsidePath([node('[data-outside-ignore]')], [panel]), true);
  assert.ok(OUTSIDE_IGNORE.includes('[role="dialog"]'));
});

test('押した要素が DOM から外れていても、押した時点の経路で判定できる', () => {
  const panel = node();
  const detachedChip = node();
  assert.equal(isInsidePath([detachedChip, panel], [panel]), true);
});

test('小さな動きはタップ、大きな動き (スクロール・ドラッグ) はタップではない', () => {
  assert.equal(isTap({ x: 10, y: 10 }, { x: 10 + TAP_SLOP_PX / 2, y: 10 }), true);
  assert.equal(isTap({ x: 10, y: 10 }, { x: 10, y: 10 + TAP_SLOP_PX + 1 }), false);
});
