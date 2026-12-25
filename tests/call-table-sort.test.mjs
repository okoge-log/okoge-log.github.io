import assert from 'node:assert/strict';
import test from 'node:test';
import { callSortKey, compareCallSortKey, selectedCallerBrandRank } from '../src/lib/call-table-sort.ts';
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

test('関連キャラクターNo → サブキャラクターNo の順に比較し、空欄は末尾', () => {
  const base = { callName: 'y' };
  const list = [
    entry('C1', 'C100', { ...base, id: 'blank' }),
    entry('C1', 'C100', { ...base, id: 'sub1', subNos: [1] }),
    entry('C1', 'C100', { ...base, id: 'sub9', subNos: [9] }),
    entry('C1', 'C100', { ...base, id: 'sub2', subNos: [2] }),
    entry('C1', 'C100', { ...base, id: 'rel1-sub5', relatedNos: [1], subNos: [5] }),
    entry('C1', 'C100', { ...base, id: 'rel2', relatedNos: [2] }),
    entry('C1', 'C100', { ...base, id: 'rel1-sub3', relatedNos: [1], subNos: [3] }),
  ];
  assert.deepEqual(sortEntries(list), ['rel1-sub3', 'rel1-sub5', 'rel2', 'sub1', 'sub2', 'sub9', 'blank']);
});

test('No が不明なキャラは末尾。キー同値は元の並び(優先度順)を保つ', () => {
  const list = [
    { id: 'unknown', caller: '謎', callName: 'a', target: 'アキ', targetId: 'C1' },
    entry('C3', 'C1', { id: 'first', callName: 'a' }),
    entry('C3', 'C1', { id: 'second', callName: 'b' }),
  ];
  assert.deepEqual(sortEntries(list), ['first', 'second', 'unknown']);
});

test('呼ぶ側のブランド順を、グループ単位や No より先に比べる', () => {
  const branded = (id, name, no, brandRank) => ({ id, name, no, brandRank });
  const rows = [
    branded('C1', 'アキ', 1, 1),
    branded('C2', 'ボブ', 2, 0),
    branded('C3', 'チカ', 0, 1),
  ];
  const map = new Map(rows.map((c) => [c.id, c]));
  const resolveBrand = (id) => map.get(id);
  const list = [
    { id: 'later-brand', callerId: 'C3', caller: 'チカ', targetId: 'C1', target: 'アキ', callName: 'x' },
    { id: 'group-early-brand', callerId: 'C2', caller: 'ボブ', targetId: 'C1', target: 'アキ', callName: 'x', callerIsGroup: true },
    { id: 'early-brand', callerId: 'C2', caller: 'ボブ', targetId: 'C1', target: 'アキ', callName: 'x' },
  ];
  const ordered = list
    .map((e, index) => ({ e, index, k: callSortKey(e, resolveBrand) }))
    .sort((a, b) => compareCallSortKey(a.k, b.k) || a.index - b.index)
    .map((x) => x.e.id);
  assert.deepEqual(ordered, ['early-brand', 'group-early-brand', 'later-brand']);
});

test('呼ぶ側のブランドを選んだときは、そのブランドのアイドルを呼ぶ側に優先する', () => {
  const base = { brand: 'B02', callerBrandIds: ['B04'], targetBrandIds: ['B02'], callerIdol: true, targetIdol: true };
  assert.equal(selectedCallerBrandRank({ ...base, brand: 'all' }), 0);
  assert.equal(selectedCallerBrandRank({ ...base, callerBrandIds: ['B02'], callerIdol: true }), 0);
  assert.equal(selectedCallerBrandRank({ ...base, callerBrandIds: ['B02'], callerIdol: false }), 1);
  assert.equal(selectedCallerBrandRank(base), 2);
  assert.equal(selectedCallerBrandRank({ ...base, targetIdol: false }), 3);
  assert.equal(selectedCallerBrandRank({ ...base, targetBrandIds: ['B01'], targetIdol: false }), 4);
});

test('呼ばれる側のブランド未指定では、呼ぶ側と同じブランドを対象Noより先に並べる', () => {
  const branded = (id, name, no, brandRank) => ({ id, name, no, brandRank });
  const rows = [
    branded('P', 'プロデューサー', -1, -1),
    branded('S1', 'シド', 1, 0),
    branded('A1', 'アキ', 1, 1),
    branded('A2', 'アオ', 2, 1),
  ];
  const map = new Map(rows.map((c) => [c.id, c]));
  const resolveBrand = (id) => map.get(id);
  const list = [
    { id: 'to-sidem', callerId: 'A1', caller: 'アキ', targetId: 'S1', target: 'シド', callName: 'x' },
    { id: 'to-self-brand', callerId: 'A1', caller: 'アキ', targetId: 'A2', target: 'アオ', callName: 'x' },
    { id: 'to-producer', callerId: 'A1', caller: 'アキ', targetId: 'P', target: 'プロデューサー', callName: 'x' },
  ];
  const keys = list.map((e, index) => ({ e, index, k: callSortKey(e, resolveBrand) }));
  const plain = [...keys].sort((a, b) => compareCallSortKey(a.k, b.k) || a.index - b.index).map((x) => x.e.id);
  const preferred = [...keys].sort((a, b) => compareCallSortKey(a.k, b.k, true) || a.index - b.index).map((x) => x.e.id);
  assert.deepEqual(plain, ['to-producer', 'to-sidem', 'to-self-brand']);
  assert.deepEqual(preferred, ['to-producer', 'to-self-brand', 'to-sidem']);
});

test('フィルタ後の部分集合に同じ比較関数を使っても相対順は変わらない', () => {
  const list = [entry('C3', 'C1'), group('C1', ['C2', 'C3']), entry('C1', 'C4'), entry('C2', 'C4'), entry('C1', 'C2')];
  const all = sortEntries(list);
  const subset = list.filter((e) => e.callerId !== 'C2');
  const sub = sortEntries(subset);
  assert.deepEqual(sub, all.filter((id) => subset.some((e) => e.id === id)));
});

test('複数値は サブNo が先頭の値、関連No が先頭から順の比較(先頭部分が同じなら短い方が先)', () => {
  const base = { callName: 'z' };
  const mk = (id, extra) => entry('C1', 'C100', { ...base, id, ...extra });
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
      { id: 'R1', callerId: 'C1', targetId: 'C100', callName: 'a', 関連キャラクターNo: 7, サブキャラクターNo: '2, 5', 'メイン：グループ単位': true },
      { id: 'R2', callerId: 'C1', targetId: 'C100', callName: 'b', relatedNo: '', subNo: 'x', callerIsGroup: false },
    ],
  });
  const [r1, r2] = ds.entries;
  assert.deepEqual(r1.relatedNos, [7]);
  assert.deepEqual(r1.subNos, [2, 5]);
  assert.equal(r1.callerIsGroup, true);
  assert.equal('relatedNos' in r2, false);
  assert.equal('subNos' in r2, false);
  assert.equal('callerIsGroup' in r2, false);
});
