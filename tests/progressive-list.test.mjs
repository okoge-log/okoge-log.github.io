import assert from 'node:assert/strict';
import test from 'node:test';
import { createProgressiveState, loadMoreStatus, pickCount } from '../src/lib/progressive-list.ts';

test('最初は initial 件だけ表示し、loadMore で step 件ずつ増える', () => {
  const s = createProgressiveState({ initial: 30, step: 20 });
  s.reset(100);
  assert.equal(s.shown, 30);
  assert.equal(s.total, 100);
  assert.equal(s.hasMore(), true);
  assert.deepEqual(s.range(), [0, 30]);
  assert.equal(s.loadMore(), 20);
  assert.equal(s.shown, 50);
});

test('最後の追加は残り件数だけ増え、全件表示済みなら 0 件追加で hasMore=false', () => {
  const s = createProgressiveState({ initial: 30, step: 30 });
  s.reset(70);
  assert.equal(s.loadMore(), 30);
  assert.equal(s.loadMore(), 10);
  assert.equal(s.shown, 70);
  assert.equal(s.hasMore(), false);
  assert.equal(s.loadMore(), 0);
  assert.equal(s.shown, 70);
});

test('総件数が initial 以下なら最初から全件表示', () => {
  const s = createProgressiveState({ initial: 30, step: 30 });
  s.reset(12);
  assert.equal(s.shown, 12);
  assert.equal(s.hasMore(), false);
  s.reset(0);
  assert.equal(s.shown, 0);
  assert.equal(s.hasMore(), false);
});

test('条件を変えると (reset) 表示件数は先頭に戻り、総件数は新しい値になる', () => {
  const s = createProgressiveState({ initial: 15, step: 15 });
  s.reset(3316);
  s.loadMore();
  s.loadMore();
  assert.equal(s.shown, 45);
  s.reset(40);
  assert.equal(s.shown, 15);
  assert.equal(s.total, 40);
  assert.equal(s.hasMore(), true);
});

test('不正な件数は既定値に丸める', () => {
  const s = createProgressiveState({ initial: 0, step: Number.NaN });
  s.reset(100);
  assert.equal(s.shown, 20);
  assert.equal(s.loadMore(), 20);
});

test('広い画面と狭い画面で件数を切り替える', () => {
  assert.equal(pickCount(true, 30, 15), 30);
  assert.equal(pickCount(false, 30, 15), 15);
});

test('末尾の状態表示は、続きがあるときだけ「表示中/総件数」を出す', () => {
  assert.match(loadMoreStatus(30, 3316), /下へスクロールすると続きを自動で表示します/);
  assert.equal(loadMoreStatus(3316, 3316), '');
  assert.equal(loadMoreStatus(0, 0), '');
});
