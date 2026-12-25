import assert from 'node:assert/strict';
import test from 'node:test';
import { callPairKey, groupCallEntries, hasNameWithPatterns, matchCallNames, withReverseOnlyPairs } from '../src/lib/call-table-group.ts';
import { normalizeCallTableDataset } from '../src/lib/normalize.ts';

const e = (callerId, targetId, callName, extra = {}) => ({ id: `${callerId}-${targetId}-${callName}`, callerId, caller: callerId, targetId, target: targetId, callName, ...extra });

test('同じ (呼ぶ側→呼ばれる側) の呼称は1組にまとまり、優先度の小さい順(未設定は末尾)に並ぶ', () => {
  const groups = groupCallEntries([
    e('A', 'B', 'ふつう'),
    e('A', 'C', 'シー'),
    e('A', 'B', 'あとで', { priority: 3 }),
    e('A', 'B', 'まず', { priority: 1 }),
    e('B', 'A', '逆方向'),
  ]);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0].map((m) => m.entry.callName), ['まず', 'あとで', 'ふつう']);
  assert.deepEqual(groups.map((g) => g[0].entry.caller + '>' + g[0].entry.target), ['A>B', 'A>C', 'B>A']);
});

test('呼び方が無く逆方向だけある組は、呼び方の空いた組を足す', () => {
  const groups = withReverseOnlyPairs(groupCallEntries([
    e('A', 'B', '呼び'),
    e('B', 'A', '呼ばれ'),
    e('C', 'A', 'あまとう'),
    e('A', 'A', '俺', { isSelf: true }),
    { ...e('A', '', 'みんな', { targetGroup: 'G1' }), targetId: undefined, target: '' },
  ]));
  const labels = groups.map((g) => `${g[0].entry.caller}>${g[0].entry.target || g[0].entry.targetGroup}:${g[0].entry.callName}`);
  assert.deepEqual(labels, ['A>B:呼び', 'B>A:呼ばれ', 'C>A:あまとう', 'A>A:俺', 'A>G1:みんな', 'A>C:']);
});

test('同じ優先度なら元の並びを保つ。グループ宛て・一人称はそれぞれ別の組', () => {
  const g1 = { ...e('A', '', 'みんな', { targetGroup: 'G1' }), targetId: undefined, target: '' };
  const g2 = { ...e('A', '', 'ぜんいん', { targetGroup: 'G2' }), targetId: undefined, target: '' };
  const self1 = e('A', 'A', '俺', { isSelf: true });
  const self2 = e('A', 'A', '僕', { isSelf: true });
  const groups = groupCallEntries([e('A', 'B', 'x1', { priority: 1 }), e('A', 'B', 'x2', { priority: 1 }), g1, g2, self1, self2]);
  assert.deepEqual(groups.map((g) => g.map((m) => m.entry.callName)), [['x1', 'x2'], ['みんな'], ['ぜんいん'], ['俺', '僕']]);
  assert.notEqual(callPairKey(g1), callPairKey(g2));
});

const names = [
  { id: 1, callPatterns: ['名前'], honorificPatterns: ['さん'], haystack: 'ショウタさん 俺 いつもの呼び方' },
  { id: 2, callPatterns: ['あだ名'], honorificPatterns: ['敬称なし'], haystack: 'しょーた 俺 ふざけたとき' },
  { id: 3, callPatterns: ['名前', 'あだ名'], honorificPatterns: ['敬称なし'], haystack: 'ショウ 俺 ' },
];
const ids = (set) => (set ? [...set].map((n) => n.id).sort() : null);

test('パターンで絞ると、条件に合う呼称を含むカードだけ残り、合った呼称が分かる', () => {
  assert.equal(hasNameWithPatterns(names, 'あだ名', ''), true);
  assert.equal(hasNameWithPatterns(names, '名字', ''), false);
  // 呼称パターンと敬称パターンは同じ呼称で両方を満たす必要がある
  assert.equal(hasNameWithPatterns(names, '名前', '敬称なし'), true); // 3
  assert.equal(hasNameWithPatterns(names.slice(0, 2), '名前', '敬称なし'), false);
  assert.deepEqual(ids(matchCallNames(names, { callPattern: 'あだ名', cardText: 'A B' })), [2, 3]);
  assert.deepEqual(ids(matchCallNames(names, { callPattern: '名前', honorificPattern: 'さん', cardText: 'A B' })), [1]);
});

test('全呼称が合う・条件が無いときは強調なし(null)', () => {
  assert.equal(matchCallNames(names, { cardText: 'A B' }), null);
  assert.equal(matchCallNames(names, { honorificPattern: '敬称なし', cardText: 'A B' }) !== null, true);
  assert.equal(matchCallNames([names[2]], { callPattern: '名前', cardText: 'A B' }), null);
});

test('キーワード: 名前だけに合う語では強調せず、呼称側の語はその呼称だけ強調する (かな・カナ表記ゆれ可)', () => {
  assert.equal(matchCallNames(names, { query: 'A', cardText: 'A B' }), null);
  assert.deepEqual(ids(matchCallNames(names, { query: 'ふざけた', cardText: 'A B' })), [2]);
  assert.deepEqual(ids(matchCallNames(names, { query: 'しょうた', cardText: 'A B' })), [1]);
  // パターンとキーワードを同時に満たす呼称が無ければ、パターンに合う呼称を示す
  assert.deepEqual(ids(matchCallNames(names, { callPattern: '名前', query: 'ふざけた', cardText: 'A B' })), [1, 3]);
});

test('正規化後のデータでも、同じ組の呼称が優先度順に1組へまとまる', () => {
  const ds = normalizeCallTableDataset({
    characters: [{ id: 'C1', name: 'アキ', no: 1 }, { id: 'C2', name: 'ボブ', no: 2 }],
    items: [
      { id: 'R1', callerId: 'C1', targetId: 'C2', callName: '二番', 優先度: 2 },
      { id: 'R2', callerId: 'C1', targetId: 'C2', callName: '一番', 優先度: 1 },
      { id: 'R3', callerId: 'C1', targetId: 'C2', callName: '圏外' },
    ],
  });
  const [g] = groupCallEntries(ds.entries);
  assert.deepEqual(g.map((m) => m.entry.callName), ['一番', '二番', '圏外']);
});
