import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_BRANDS } from '../src/lib/call-table-filter.ts';
import {
  DETAIL_PARAMS,
  QUICK_PARAMS,
  clearedQuick,
  detailDefaults,
  isQuickActive,
  matchQuick,
  quickToDetail,
  quickUnitIds,
} from '../src/lib/call-table-quick.ts';

const quick = (o = {}) => ({ char: '', role: 'caller', brand: ALL_BRANDS, units: [], ...o });

// ユウ(B01/U1) → ミオ(B02/U2)、ソラ(B01/U3) → 朝焼けトリオ(ユウ B01/U1・ミオ B02/U2)
const single = {
  entry: { caller: 'ユウ', callerId: 'C1', target: 'ミオ', targetId: 'C2' },
  callerBrandIds: ['B01'],
  targetBrandIds: ['B02'],
  callerUnitIds: ['U1'],
  targetUnitIds: ['U2'],
};
const group = {
  entry: { caller: 'ソラ', callerId: 'C3', target: '', targetGroup: '朝焼けトリオ', targetMembers: ['ユウ', 'ミオ'], targetIds: ['C1', 'C2'] },
  callerBrandIds: ['B01'],
  targetBrandIds: ['B01', 'B02'],
  callerUnitIds: ['U3'],
  targetUnitIds: ['U1', 'U2'],
};

test('キャラ・ブランド・ユニットのどれかがあればクイックは有効。役割だけでは有効にならない', () => {
  assert.equal(isQuickActive(quick()), false);
  assert.equal(isQuickActive(quick({ role: 'target' })), false);
  assert.equal(isQuickActive(quick({ char: 'ユウ' })), true);
  assert.equal(isQuickActive(quick({ brand: 'B01' })), true);
  assert.equal(isQuickActive(quick({ brand: 'B04' }), 'B04'), false);
  assert.equal(isQuickActive(quick({ brand: 'B01' }), 'B04'), true);
  assert.equal(isQuickActive(quick({ units: ['U1'] })), true);
});

test('呼ぶ側として指定すると、呼ぶ側の欄へそのまま入り、呼ばれる側は絞り込みなしになる', () => {
  const d = quickToDetail(quick({ char: 'ユウ', role: 'caller', brand: 'B01', units: ['U1', 'U3'] }));
  assert.deepEqual(d.selects, { callerBrand: 'B01', targetBrand: ALL_BRANDS });
  assert.deepEqual(d.facets, { caller: ['ユウ'], callerUnits: ['U1', 'U3'], target: [], targetUnits: [] });
});

test('全ては両側を絞らず、呼称の絞り込みは画面側で行う', () => {
  const d = quickToDetail(quick({ char: 'ユウ', role: 'all', brand: 'B01', units: ['U1'] }));
  assert.deepEqual(d.selects, { callerBrand: ALL_BRANDS, targetBrand: ALL_BRANDS });
  assert.deepEqual(d.facets, { caller: [], callerUnits: [], target: [], targetUnits: [] });
});

test('全ては、そのキャラが呼ぶ側か呼ばれる側なら一致する', () => {
  assert.equal(matchQuick(single, quick({ char: 'ユウ', role: 'all' }), 'C1'), true);
  assert.equal(matchQuick(single, quick({ char: 'ミオ', role: 'all' }), 'C2'), true);
  assert.equal(matchQuick(single, quick({ char: 'ソラ', role: 'all' }), 'C3'), false);
  assert.equal(matchQuick(group, quick({ char: 'ミオ', role: 'all' }), 'C2'), true);
});

test('役割が呼ぶ側なら呼ばれる側はすべて、呼ばれる側なら呼ぶ側はすべて', () => {
  const caller = quickToDetail(quick({ role: 'caller', brand: 'B04' }));
  assert.equal(caller.selects.callerBrand, 'B04');
  assert.equal(caller.selects.targetBrand, ALL_BRANDS);
  assert.deepEqual(caller.facets.target, []);
  const target = quickToDetail(quick({ role: 'target', brand: 'B04' }));
  assert.equal(target.selects.callerBrand, ALL_BRANDS);
  assert.deepEqual(target.facets.caller, []);
  assert.equal(target.selects.targetBrand, 'B04');
});

test('呼ばれる側として指定すると、呼ばれる側の欄へそのまま入り、呼ぶ側は絞り込みなしになる', () => {
  const d = quickToDetail(quick({ char: 'ミオ', role: 'target', brand: 'B02', units: ['U2'] }));
  assert.deepEqual(d.selects, { callerBrand: ALL_BRANDS, targetBrand: 'B02' });
  assert.deepEqual(d.facets, { caller: [], callerUnits: [], target: ['ミオ'], targetUnits: ['U2'] });
});

test('他ブランドのキャラを指定しても、ブランドの既定 (SideM) が掛からない (ブランドの既定はクイックでは「すべて」)', () => {
  const d = quickToDetail(quick({ char: 'ハル', role: 'caller' }));
  assert.equal(d.selects.callerBrand, ALL_BRANDS);
  assert.equal(d.selects.targetBrand, ALL_BRANDS);
});

test('写した値は元のクイックの配列を共有しない', () => {
  const units = ['U1'];
  const d = quickToDetail(quick({ units }));
  d.facets.callerUnits.push('U9');
  assert.deepEqual(units, ['U1']);
});

test('詳細の既定値は、呼ぶ側が既定ブランド、呼ばれる側がすべてで、キャラ・ユニットは指定なし', () => {
  const d = detailDefaults('B01');
  assert.deepEqual(d.selects, { callerBrand: 'B01', targetBrand: ALL_BRANDS });
  assert.deepEqual(d.facets, { caller: [], callerUnits: [], target: [], targetUnits: [] });
});

test('クイックの解除は、キャラ・ブランド・ユニットだけを戻す (役割には触れない)', () => {
  const c = clearedQuick();
  assert.deepEqual(c.selects, { char: '', charBrand: ALL_BRANDS });
  assert.deepEqual(c.facets, { charUnits: [] });
  assert.equal('charRole' in c.selects, false);
  assert.equal(isQuickActive({ ...quick(), char: c.selects.char, brand: c.selects.charBrand, units: c.facets.charUnits }), false);
});

test('クイックと詳細のパラメータ名は重ならない', () => {
  assert.equal(QUICK_PARAMS.some((p) => DETAIL_PARAMS.includes(p)), false);
});

test('クイックの結果は、詳細へ写したときの絞り込みと同じ側・同じ条件で判定する', () => {
  assert.equal(matchQuick(single, quick({ char: 'ユウ', role: 'caller' }), 'C1'), true);
  assert.equal(matchQuick(single, quick({ char: 'ユウ', role: 'target' }), 'C1'), false);
  assert.equal(matchQuick(single, quick({ char: 'ミオ', role: 'target' }), 'C2'), true);
  // グループ宛てはメンバーも呼ばれる側として一致する
  assert.equal(matchQuick(group, quick({ char: 'ミオ', role: 'target' }), 'C2'), true);
  assert.equal(matchQuick(group, quick({ char: 'ソラ', role: 'target' }), 'C3'), false);
});

test('ブランドは役割の側だけを見る。反対側のブランドでは一致しない', () => {
  assert.equal(matchQuick(single, quick({ brand: 'B01', role: 'caller' })), true);
  assert.equal(matchQuick(single, quick({ brand: 'B01', role: 'target' })), false);
  assert.equal(matchQuick(single, quick({ brand: 'B02', role: 'target' })), true);
});

test('ユニットは、ブランド・キャラの条件を満たす側のユニットだけで判定する', () => {
  assert.equal(matchQuick(single, quick({ units: ['U1'], role: 'caller' })), true);
  assert.equal(matchQuick(single, quick({ units: ['U2'], role: 'caller' })), false);
  assert.equal(matchQuick(single, quick({ units: ['U2'], role: 'target' })), true);
  assert.equal(matchQuick(group, quick({ units: ['U1', 'U9'], role: 'target' })), true);
  assert.equal(matchQuick(single, quick({ char: 'ソラ', units: ['U1'], role: 'caller' }), 'C3'), false);
});

test('ユニットのチップの件数用: 条件を満たさないカードは空、満たすカードは役割の側のユニットを返す', () => {
  assert.deepEqual(quickUnitIds(single, quick({ role: 'all' })), ['U1', 'U2']);
  assert.deepEqual(quickUnitIds(single, quick({ role: 'all', char: 'ユウ' }), 'C1'), ['U1']);
  assert.deepEqual(quickUnitIds(single, quick({ role: 'all', char: 'ミオ' }), 'C2'), ['U2']);
  assert.deepEqual(quickUnitIds(single, quick({ role: 'caller' })), ['U1']);
  assert.deepEqual(quickUnitIds(single, quick({ role: 'target' })), ['U2']);
  assert.deepEqual(quickUnitIds(group, quick({ role: 'target', char: 'ユウ' }), 'C1'), ['U1', 'U2']);
  assert.deepEqual(quickUnitIds(single, quick({ role: 'caller', brand: 'B02' })), []);
  assert.deepEqual(quickUnitIds(single, quick({ role: 'caller', char: 'ミオ' }), 'C2'), []);
});
