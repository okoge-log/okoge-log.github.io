import assert from 'node:assert/strict';
import test from 'node:test';
import { createProgressiveView, loadCountFor } from '../src/lib/progressive-view.ts';

function fakeEl() {
  const listeners = {};
  const classes = new Set();
  const attrs = {};
  return {
    textContent: '',
    disabled: false,
    children: [],
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    setAttribute: (k, v) => (attrs[k] = v),
    attrs,
    addEventListener: (type, fn) => (listeners[type] = fn),
    click: () => listeners.click?.(),
    querySelector: () => null,
  };
}

function setup({ initial = 3, step = 3 } = {}) {
  const observers = [];
  globalThis.IntersectionObserver = class {
    constructor(cb, opts) {
      this.cb = cb;
      this.opts = opts;
      this.watched = new Set();
      this.calls = [];
      observers.push(this);
    }
    observe(el) {
      this.watched.add(el);
      this.calls.push('observe');
    }
    unobserve(el) {
      this.watched.delete(el);
      this.calls.push('unobserve');
    }
    fire(isIntersecting = true) {
      this.cb([{ isIntersecting }]);
    }
  };
  const footerEl = fakeEl();
  const statusEl = fakeEl();
  const moreEl = fakeEl();
  const gridEl = fakeEl();
  const appended = [];
  const view = createProgressiveView({ initial, step, footerEl, statusEl, moreEl }, gridEl, (from, to) => appended.push([from, to]));
  return { view, footerEl, statusEl, moreEl, appended, observer: observers[0] };
}

test('reset は最初の件数を返し、update で状態表示・フッター・ボタンが揃う', () => {
  const t = setup();
  assert.equal(t.view.reset(10), 3);
  t.view.update();
  assert.equal(t.statusEl.textContent, '3 / 10 件を表示中(下へスクロールすると続きを自動で表示します)');
  assert.equal(t.footerEl.classList.contains('hidden'), false);
  assert.equal(t.moreEl.disabled, false);
  assert.equal(t.footerEl.attrs['aria-busy'], 'false');
});

test('末尾が見えると続きを追加し、最後まで読み込むとフッターを隠す', () => {
  const t = setup();
  t.view.reset(7);
  t.view.update();
  t.observer.fire();
  t.observer.fire();
  assert.deepEqual(t.appended, [[3, 6], [6, 7]]);
  assert.equal(t.statusEl.textContent, '');
  assert.equal(t.footerEl.classList.contains('hidden'), true);
  assert.equal(t.moreEl.disabled, true);
  t.observer.fire();
  assert.equal(t.appended.length, 2);
});

test('見えていない通知では追加しない。ボタンでも追加できる (フォールバック)', () => {
  const t = setup();
  t.view.reset(10);
  t.view.update();
  t.observer.fire(false);
  assert.equal(t.appended.length, 0);
  t.moreEl.click();
  assert.deepEqual(t.appended, [[3, 6]]);
  assert.match(t.statusEl.textContent, /^6 \/ 10 件を表示中/);
});

test('追加のたびに監視を張り直す (追加後もまだ末尾が見えていれば続けて読み込める)。全件表示後は張り直さない', () => {
  const t = setup();
  t.view.reset(7);
  t.view.update();
  const before = t.observer.calls.length;
  t.observer.fire();
  assert.deepEqual(t.observer.calls.slice(before), ['unobserve', 'observe']);
  const mid = t.observer.calls.length;
  t.observer.fire();
  assert.equal(t.observer.calls.length, mid);
});

test('条件が変わったら先頭に戻る (reset)。0 件ならフッターは隠れたまま', () => {
  const t = setup();
  t.view.reset(10);
  t.view.update();
  t.moreEl.click();
  assert.equal(t.view.state.shown, 6);
  assert.equal(t.view.reset(2), 2);
  t.view.update();
  assert.equal(t.view.state.shown, 2);
  assert.equal(t.footerEl.classList.contains('hidden'), true);
  assert.equal(t.view.reset(0), 0);
  t.view.update();
  assert.equal(t.footerEl.classList.contains('hidden'), true);
  t.moreEl.click();
  assert.equal(t.appended.length, 1);
});

test('1回の件数は広い画面で wide、狭い画面で narrow (省略時は wide の半分、切り上げ)', () => {
  assert.equal(loadCountFor(true, 24), 24);
  assert.equal(loadCountFor(false, 24), 12);
  assert.equal(loadCountFor(false, 25), 13);
  assert.equal(loadCountFor(false, 50, 30), 30);
  assert.equal(loadCountFor(false, 1), 1);
});

test('状態表示の数え方 (unit) は件数表示に合わせて変えられる', () => {
  const statusEl = fakeEl();
  const footerEl = fakeEl();
  const moreEl = fakeEl();
  globalThis.IntersectionObserver = undefined;
  const view = createProgressiveView({ initial: 2, step: 2, unit: '人', footerEl, statusEl, moreEl }, fakeEl(), () => {});
  view.reset(5);
  view.update();
  assert.match(statusEl.textContent, /^2 \/ 5 人を表示中/);
});
