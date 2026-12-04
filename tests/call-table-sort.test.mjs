import assert from 'node:assert/strict';
import test from 'node:test';
import { callSortKey, compareCallSortKey } from '../src/lib/call-table-sort.ts';
import { normalizeCallTableDataset } from '../src/lib/normalize.ts';

const chars = [
  { id: 'C1', name: 'アキ', no: 1 },
  { id: 'C2', name: 'ボブ', no: 2 },
  { id: 'C3', name: 'チカ', no: 3 },
  { id: 'C4', name: 'ダイ', no: 4 },
  { id: 'C100', name: '外部キャラ', no: 100 },
];
const byId = new Map(chars.map((c) => [c.id, c]));
const byName = new Map(chars.map((c) => [c.name, c]));
const resolve = (id, name) => (id && byId.get(id)) || (name && byName.get(name)) || undefined;

const entry = (callerId, targetId, extra = {}) => ({
  id: `${callerId}-${targetId}-${extra.callName ?? ''}`,
  callerId,
  caller: byId.get(callerId).name,
  targetId,
  target: byId.get(targetId).name,
  callName: extra.callName ?? 'x',
  ...extra,
});
const group = (callerId, memberIds, extra = {}) => ({
  id: `${callerId}-g`,
  callerId,
  caller: byId.get(callerId).name,
  target: '',
  targetGroup: extra.targetGroup ?? 'グループ',
  targetIds: memberIds,
  targetMembers: memberIds.map((i) => byId.get(i).name),
  callName: 'みんな',
  ...extra,
});

const sortEntries = (list) =>
  list
    .map((e, index) => ({ e, index, k: callSortKey(e, resolve) }))
    .sort((a, b) => compareCallSortKey(a.k, b.k) || a.index - b.index)
    .map((x) => x.e.id);

test('メインキャラクターNo → 対象キャラクターNo の昇順 (一人称行も対象Noの位置に並ぶ)', () => {
  const list = [entry('C2', 'C1'), entry('C1', 'C3'), entry('C2', 'C2'), entry('C1', 'C1'), entry('C1', 'C2')];
  assert.deepEqual(sortEntries(list), ['C1-C1-', 'C1-C2-', 'C1-C3-', 'C2-C1-', 'C2-C2-']);
});

test('対象：グループ単位 はチェックなし(個別) → あり(グループ) の順で、同じメイン内の末尾に回る', () => {
  const list = [group('C1', ['C2', 'C3']), entry('C1', 'C4'), entry('C1', 'C2'), group('C2', ['C1', 'C3']), entry('C2', 'C3')];
  assert.deepEqual(sortEntries(list), ['C1-C2-', 'C1-C4-', 'C1-g', 'C2-C3-', 'C2-g']);
});

test('グループ同士は先頭メンバーの No で比較する', () => {
  const a = group('C1', ['C3', 'C4'], { id: 'ga', targetGroup: 'A' });
  const b = group('C1', ['C2', 'C4'], { id: 'gb', targetGroup: 'B' });
  assert.deepEqual(sortEntries([a, b]), ['gb', 'ga']);
});

test('メイン：グループ単位 があるレコードは、個別のメインより後ろに回る (メイン No より優先)', () => {
  const list = [entry('C1', 'C2', { id: 'g', callerIsGroup: true }), entry('C4', 'C1', { id: 'solo' })];
  assert.deepEqual(sortEntries(list), ['solo', 'g']);
});

test('その他キャラカテゴリ → 関連キャラクターNo → サブキャラクターNo の順に比較し、空欄は末尾', () => {
  const base = { callName: 'y' };
  const list = [
    entry('C1', 'C100', { ...base, id: 'blank' }),
    entry('C1', 'C100', { ...base, id: 'cat2-sub1', otherCategoryNos: [2], subNos: [1] }),
    entry('C1', 'C100', { ...base, id: 'cat1-sub9', otherCategoryNos: [1], subNos: [9] }),
    entry('C1', 'C100', { ...base, id: 'cat1-sub2', otherCategoryNos: [1], subNos: [2] }),
    entry('C1', 'C100', { ...base, id: 'cat1-rel1-sub5', otherCategoryNos: [1], relatedNos: [1], subNos: [5] }),
    entry('C1', 'C100', { ...base, id: 'cat1-rel2', otherCategoryNos: [1], relatedNos: [2] }),
  ];
  assert.deepEqual(sortEntries(list), ['cat1-rel1-sub5', 'cat1-rel2', 'cat1-sub2', 'cat1-sub9', 'cat2-sub1', 'blank']);
});

test('No が不明なキャラは末尾。キー同値は元の並び(優先度順)を保つ', () => {
  const list = [
    { id: 'unknown', caller: '謎', callName: 'a', target: 'アキ', targetId: 'C1' },
    entry('C3', 'C1', { id: 'first', callName: 'a' }),
    entry('C3', 'C1', { id: 'second', callName: 'b' }),
  ];
  assert.deepEqual(sortEntries(list), ['first', 'second', 'unknown']);
});

test('フィルタ後の部分集合に同じ比較関数を使っても相対順は変わらない', () => {
  const list = [entry('C3', 'C1'), group('C1', ['C2', 'C3']), entry('C1', 'C4'), entry('C2', 'C4'), entry('C1', 'C2')];
  const all = sortEntries(list);
  const subset = list.filter((e) => e.callerId !== 'C2');
  const sub = sortEntries(subset);
  assert.deepEqual(sub, all.filter((id) => subset.some((e) => e.id === id)));
});

test('複数値は 5(カテゴリ)・7(サブNo) が先頭の値、6(関連No) が先頭から順の比較(先頭部分が同じなら短い方が先)', () => {
  const base = { callName: 'z' };
  const mk = (id, extra) => entry('C1', 'C100', { ...base, id, ...extra });
  // カテゴリは先頭タグだけで比べる: [0,6,14] と [0,6] は同順位 → 関連No で決まる
  assert.deepEqual(
    sortEntries([mk('plain', { otherCategoryNos: [0, 6] }), mk('related', { otherCategoryNos: [0, 6, 14], relatedNos: [41] })]),
    ['related', 'plain'],
  );
  // 関連No: [30] は [30,31] より先
  assert.deepEqual(sortEntries([mk('long', { relatedNos: [30, 31] }), mk('short', { relatedNos: [30] })]), ['short', 'long']);
  // サブNo: 先頭の値だけで比べ、同じなら元の並びを保つ
  assert.deepEqual(sortEntries([mk('a', { subNos: [90, 91, 92] }), mk('b', { subNos: [90] }), mk('c', { subNos: [5] })]), ['c', 'a', 'b']);
});

test('API の並び用フィールド(日本語見出し・英名・カンマ区切りのどれでも)を正規化して読み込む', () => {
  const ds = normalizeCallTableDataset({
    characters: [
      { id: 'C1', name: 'アキ', no: 1 },
      { id: 'C100', name: '外部', no: 100 },
    ],
    items: [
      { id: 'R1', callerId: 'C1', targetId: 'C100', callName: 'a', 'その他キャラカテゴリNo': '3', 関連キャラクターNo: 7, サブキャラクターNo: '2, 5', 'メイン：グループ単位': true },
      { id: 'R2', callerId: 'C1', targetId: 'C100', callName: 'b', otherCategoryNos: [1, 2], relatedNo: '', subNo: 'x', callerIsGroup: false },
    ],
  });
  const [r1, r2] = ds.entries;
  assert.deepEqual(r1.otherCategoryNos, [3]);
  assert.deepEqual(r1.relatedNos, [7]);
  assert.deepEqual(r1.subNos, [2, 5]);
  assert.equal(r1.callerIsGroup, true);
  assert.deepEqual(r2.otherCategoryNos, [1, 2]);
  assert.equal('relatedNos' in r2, false);
  assert.equal('subNos' in r2, false);
  assert.equal('callerIsGroup' in r2, false);
});
