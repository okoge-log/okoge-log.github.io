import assert from 'node:assert/strict';
import test from 'node:test';
import { groupCallEntries } from '../src/lib/call-table-group.ts';
import { createProgressiveState, loadMoreStatus, pickCount } from '../src/lib/progressive-list.ts';

const e = (caller, target, callName) => ({ id: `${caller}-${target}-${callName}`, callerId: caller, caller, targetId: target, target, callName });

// 呼称12個 → 同じ組をまとめると 5 枚のカード
const entries = [e('A', 'B', 'a1'), e('A', 'B', 'a2'), e('A', 'B', 'a3'), e('A', 'C', 'b1'), e('A', 'C', 'b2'), e('B', 'A', 'c1'), e('B', 'C', 'd1'), e('B', 'C', 'd2'), e('C', 'A', 'e1'), e('C', 'A', 'e2'), e('C', 'A', 'e3'), e('C', 'B', 'f1')];

test('段階的読み込みの件数は、呼称ではなくグループ化後のカード数で数える', () => {
  const cards = groupCallEntries(entries);
  assert.equal(cards.length, 6);
  const s = createProgressiveState({ initial: 4, step: 4 });
  s.reset(cards.length);
  assert.equal(s.total, 6);
  assert.equal(s.shown, 4);
  assert.equal(loadMoreStatus(s.shown, s.total).startsWith('4 / 6 件を表示中'), true);
  assert.equal(s.loadMore(), 2);
  assert.equal(s.hasMore(), false);
  assert.equal(loadMoreStatus(s.shown, s.total), '');
});

test('条件が変わったら (reset)、総カード数を差し替えて先頭の initial 枚に戻る', () => {
  const s = createProgressiveState({ initial: 3, step: 3 });
  s.reset(10);
  s.loadMore();
  assert.equal(s.shown, 6);
  s.reset(2);
  assert.equal(s.shown, 2);
  assert.equal(s.hasMore(), false);
  s.reset(10);
  assert.equal(s.shown, 3);
});

test('呼称表の設定: 広い画面は 50、狭い画面は 30 枚ずつ', () => {
  assert.equal(pickCount(true, 50, 30), 50);
  assert.equal(pickCount(false, 50, 30), 30);
});
