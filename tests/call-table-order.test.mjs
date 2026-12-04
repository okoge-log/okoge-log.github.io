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
  idx(at('ct-char-brand'), at('ct-char'));
  idx(at('ct-char'), at('ct-char-units'));
  idx(at('ct-caller-brand'), at('ct-caller'));
  idx(at('ct-caller'), at('ct-caller-units'));
  idx(at('ct-target-brand'), at('ct-target'));
  idx(at('ct-target'), at('ct-target-units'));
  // モバイル (1列) の表示順 (order-N) も同じ
  const orderOfField = (key) => {
    const i = html.indexOf(key);
    const found = [...html.slice(0, i).matchAll(/[ "]order-(\d+)[ "]/g)].pop();
    return found ? Number(found[1]) : -1;
  };
  const b = orderOfField('for="ct-caller-brand"'), c = orderOfField('for="ct-caller"'), u = orderOfField('id="ct-caller-units"');
  idx(b, c); idx(c, u);
  const tb = orderOfField('for="ct-target-brand"'), tc = orderOfField('for="ct-target"'), tu = orderOfField('id="ct-target-units"');
  idx(tb, tc); idx(tc, tu);
});
