import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { sortByParamOrder } from '../src/lib/param-order.ts';
import { CALL_TABLE_PARAM_ORDER } from '../src/lib/call-table-quick.ts';

const idx = (a, b) => assert.ok(a >= 0 && b >= 0 && a < b);
const pos = (order, p) => order.indexOf(p);

test('sortByParamOrder: 指定順に並べ、未指定は元の順のまま後ろへ', () => {
  const list = [{ param: 'x' }, { param: 'b' }, { param: 'y' }, { param: 'a' }];
  assert.deepEqual(sortByParamOrder(list, ['a', 'b']).map((e) => e.param), ['a', 'b', 'x', 'y']);
  assert.equal(sortByParamOrder(list), list);
});

test('並び順: クイック・呼ぶ側・呼ばれる側のどれもブランド → キャラクター → ユニット', () => {
  const o = CALL_TABLE_PARAM_ORDER;
  idx(pos(o, 'charBrand'), pos(o, 'char'));
  idx(pos(o, 'char'), pos(o, 'charRole'));
  idx(pos(o, 'charRole'), pos(o, 'charUnits'));
  idx(pos(o, 'callerBrand'), pos(o, 'caller'));
  idx(pos(o, 'caller'), pos(o, 'callerUnits'));
  idx(pos(o, 'targetBrand'), pos(o, 'target'));
  idx(pos(o, 'target'), pos(o, 'targetUnits'));
  idx(pos(o, 'callerUnits'), pos(o, 'targetBrand'));
});

test('並び順: URL クエリは入力欄と同じ順で組み立てられる', () => {
  const pairs = [
    { param: 'targetUnits' }, { param: 'caller' }, { param: 'callerBrand' }, { param: 'target' },
    { param: 'charUnits' }, { param: 'char' }, { param: 'charBrand' }, { param: 'callPattern' }, { param: 'callerUnits' },
  ];
  assert.deepEqual(
    sortByParamOrder(pairs, CALL_TABLE_PARAM_ORDER).map((e) => e.param),
    ['charBrand', 'char', 'charUnits', 'callerBrand', 'caller', 'callerUnits', 'target', 'targetUnits', 'callPattern'],
  );
});

test('並び順: ページの入力欄 (DOM の順) もブランド → キャラクター → ユニット', () => {
  const html = readFileSync(new URL('../src/pages/call-table.astro', import.meta.url), 'utf8');
  const at = (id) => html.indexOf(`id="${id}"`);
  idx(at('ct-caller-brand'), at('ct-caller-icons'));
  idx(at('ct-caller-icons'), at('ct-caller-units'));
  idx(at('ct-target-brand'), at('ct-target-icons'));
  idx(at('ct-target-icons'), at('ct-target-units'));
  idx(at('ct-target-toggle'), at('ct-caller-brand'));
  idx(at('ct-caller-brand'), at('ct-caller-icons'));
  idx(at('ct-caller-units'), at('ct-target-brand'));
  idx(at('ct-target-units'), at('ct-call-pattern'));
});
