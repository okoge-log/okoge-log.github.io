import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_BRANDS } from '../src/lib/call-table-filter.ts';
import {
  CHAR_ROLES,
  DEFAULT_CHAR_ROLE,
  allRoleOrder,
  charChoices,
  isCallerChar,
  isCharRole,
  isTargetChar,
  matchCharRole,
  orderAllMode,
} from '../src/lib/call-table-role.ts';

const single = { caller: 'ユウ', callerId: 'C1', target: 'ミオ', targetId: 'C2' };
const group = { caller: 'ソラ', callerId: 'C3', target: '', targetGroup: '朝焼けトリオ', targetMembers: ['ユウ', 'ミオ'], targetIds: ['C1', 'C2'] };
const self = { caller: 'ユウ', callerId: 'C1', target: 'ユウ', targetId: 'C1' };

test('表示する呼称の種類の既定は「全て」で、全て / 呼ぶ側 / 呼ばれる側 だけ受け付ける', () => {
  assert.equal(DEFAULT_CHAR_ROLE, 'all');
  assert.deepEqual(CHAR_ROLES, ['all', 'caller', 'target']);
  assert.equal(isCharRole('all'), true);
  assert.equal(isCharRole('caller'), true);
  assert.equal(isCharRole('target'), true);
  assert.equal(isCharRole('either'), false);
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

test('全ては、呼ぶ側か呼ばれる側のどちらかに一致する', () => {
  assert.equal(matchCharRole(single, 'all', 'ユウ', 'C1'), true);
  assert.equal(matchCharRole(single, 'all', 'ミオ', 'C2'), true);
  assert.equal(matchCharRole(single, 'all', 'ソラ', 'C3'), false);
  assert.equal(matchCharRole(group, 'all', 'ミオ', 'C2'), true);
  assert.equal(matchCharRole(group, 'all', 'ソラ', 'C3'), true);
});

test('全ての並びは、呼ぶ側の組を先、呼ばれる側だけの組を後にする', () => {
  assert.equal(allRoleOrder(single, 'ユウ', 'C1'), 0);
  assert.equal(allRoleOrder(single, 'ミオ', 'C2'), 1);
  assert.equal(allRoleOrder(self, 'ユウ', 'C1'), 0);
  assert.equal(allRoleOrder(group, 'ソラ', 'C3'), 0);
  assert.equal(allRoleOrder(group, 'ミオ', 'C2'), 1);
});

const brandsOf = (name) => ({ ユウ: ['B01'], ミオ: ['B01'], ソラ: ['B01'], ハル: ['B02'] })[name] ?? [];
const base = { callers: ['ユウ', 'ソラ'], targets: ['ミオ', 'ハル'], brandsOf };

test('クイック検索のキャラの選択肢は、役割に応じて呼ぶ側 / 呼ばれる側に現れるキャラだけになる', () => {
  const o = { ...base, brand: ALL_BRANDS };
  assert.deepEqual([...charChoices('all', o)].sort(), ['ソラ', 'ハル', 'ミオ', 'ユウ']);
  assert.deepEqual([...charChoices('caller', o)].sort(), ['ソラ', 'ユウ']);
  assert.deepEqual([...charChoices('target', o)].sort(), ['ハル', 'ミオ']);
});

test('全てでキャラ未指定のときは、渡した並びのまま各行を1回だけ出す', () => {
  const rows = [
    { id: 'b', caller: 'ミオ', target: 'ユウ' },
    { id: 'a', caller: 'ユウ', target: 'ミオ' },
  ];
  const ordered = orderAllMode(rows, (row) => row, '', undefined, ['ユウ', 'ミオ'], (a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(ordered.map((row) => row.id), ['a', 'b']);
});

test('全てでキャラを指定したときは、呼ぶ側の行を先、呼ばれる側だけの行を後にする', () => {
  const rows = [
    { id: 'in', caller: 'ミオ', target: 'ユウ' },
    { id: 'out', caller: 'ユウ', target: 'ミオ' },
  ];
  const ordered = orderAllMode(rows, (row) => row, 'ユウ', 'C1', ['ユウ', 'ミオ'], (a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(ordered.map((row) => row.id), ['out', 'in']);
});

test('クイック検索のキャラの選択肢は、選択中のブランドで絞られる', () => {
  assert.deepEqual([...charChoices('caller', { ...base, brand: 'B02' })], []);
  assert.deepEqual([...charChoices('target', { ...base, brand: 'B01' })], ['ミオ']);
  assert.deepEqual([...charChoices('target', { ...base, brand: 'B02' })], ['ハル']);
});
