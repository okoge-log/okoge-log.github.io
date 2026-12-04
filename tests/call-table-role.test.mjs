import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_BRANDS } from '../src/lib/call-table-filter.ts';
import {
  CHAR_ROLES,
  DEFAULT_CHAR_ROLE,
  charChoices,
  isCallerChar,
  isCharRole,
  isTargetChar,
  matchCharRole,
} from '../src/lib/call-table-role.ts';

const single = { caller: 'ユウ', callerId: 'C1', target: 'ミオ', targetId: 'C2' };
const group = { caller: 'ソラ', callerId: 'C3', target: '', targetGroup: '朝焼けトリオ', targetMembers: ['ユウ', 'ミオ'], targetIds: ['C1', 'C2'] };
const self = { caller: 'ユウ', callerId: 'C1', target: 'ユウ', targetId: 'C1' };

test('役割の既定は「どちらでも」で、3 種類の値だけ受け付ける', () => {
  assert.equal(DEFAULT_CHAR_ROLE, 'either');
  assert.deepEqual(CHAR_ROLES, ['either', 'caller', 'target']);
  assert.equal(isCharRole('caller'), true);
  assert.equal(isCharRole('target'), true);
  assert.equal(isCharRole('either'), true);
  assert.equal(isCharRole(''), false);
  assert.equal(isCharRole('group'), false);
});

test('呼ぶ側として指定すると、そのキャラが呼ぶ組だけに一致する', () => {
  assert.equal(matchCharRole(single, 'caller', 'ユウ', 'C1'), true);
  assert.equal(matchCharRole(single, 'caller', 'ミオ', 'C2'), false);
  assert.equal(matchCharRole(group, 'caller', 'ユウ', 'C1'), false);
  assert.equal(matchCharRole(group, 'caller', 'ソラ', 'C3'), true);
});

test('呼ばれる側として指定すると、個別宛てとグループ宛て (メンバー) に一致する', () => {
  assert.equal(matchCharRole(single, 'target', 'ミオ', 'C2'), true);
  assert.equal(matchCharRole(single, 'target', 'ユウ', 'C1'), false);
  assert.equal(matchCharRole(group, 'target', 'ミオ', 'C2'), true);
  assert.equal(matchCharRole(group, 'target', 'ソラ', 'C3'), false);
  assert.equal(matchCharRole(group, 'target', '朝焼けトリオ'), false);
});

test('グループのメンバーは ID だけでも、名前だけでも照合できる', () => {
  assert.equal(isTargetChar({ ...group, targetMembers: [] }, 'ミオ', 'C2'), true);
  assert.equal(isTargetChar({ ...group, targetIds: [] }, 'ミオ'), true);
  assert.equal(isTargetChar({ ...group, targetMembers: undefined, targetIds: undefined }, 'ミオ', 'C2'), false);
});

test('どちらでも を選ぶと、呼ぶ側・呼ばれる側のどちらかで一致すればよい', () => {
  assert.equal(matchCharRole(single, 'either', 'ユウ', 'C1'), true);
  assert.equal(matchCharRole(single, 'either', 'ミオ', 'C2'), true);
  assert.equal(matchCharRole(single, 'either', 'ソラ', 'C3'), false);
  assert.equal(matchCharRole(group, 'either', 'ユウ', 'C1'), true);
});

test('名前が違っても ID が同じなら同じキャラとして扱う。ID が空のときは名前だけで判定する', () => {
  assert.equal(isCallerChar({ ...single, caller: '旧名' }, 'ユウ', 'C1'), true);
  assert.equal(isCallerChar({ ...single, callerId: undefined }, 'ユウ', undefined), true);
  assert.equal(isCallerChar({ ...single, callerId: undefined }, 'ソラ', undefined), false);
  assert.equal(isTargetChar({ ...single, target: '旧名' }, 'ミオ', 'C2'), true);
});

test('一人称は、呼ぶ側にも呼ばれる側にも一致する', () => {
  assert.equal(matchCharRole(self, 'caller', 'ユウ', 'C1'), true);
  assert.equal(matchCharRole(self, 'target', 'ユウ', 'C1'), true);
});

const brandsOf = (name) => ({ ユウ: ['B01'], ミオ: ['B01'], ソラ: ['B01'], ハル: ['B02'] })[name] ?? [];
const base = { callers: ['ユウ', 'ソラ'], targets: ['ミオ', 'ハル'], brandsOf };

test('キャラ指定の選択肢は、役割に応じて呼ぶ側 / 呼ばれる側に現れるキャラだけになる', () => {
  const o = { ...base, callerBrand: ALL_BRANDS, targetBrand: ALL_BRANDS };
  assert.deepEqual([...charChoices('caller', o)].sort(), ['ソラ', 'ユウ']);
  assert.deepEqual([...charChoices('target', o)].sort(), ['ハル', 'ミオ']);
  assert.deepEqual([...charChoices('either', o)].sort(), ['ソラ', 'ミオ', 'ユウ', 'ハル'].sort());
});

test('キャラ指定の選択肢は、その役割の側のブランド絞り込みに従う', () => {
  const o = { ...base, callerBrand: 'B02', targetBrand: 'B01' };
  assert.deepEqual([...charChoices('caller', o)], []);
  assert.deepEqual([...charChoices('target', o)], ['ミオ']);
  assert.deepEqual([...charChoices('either', o)], ['ミオ']);
});
