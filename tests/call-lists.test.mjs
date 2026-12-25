import assert from 'node:assert/strict';
import test from 'node:test';
import {
  callPairKey,
  callsOfPair,
  migratePreferences,
  ordersForPreferenceItems,
  replaceCallPair,
  replacePreferences,
} from '../scripts/lib/call-lists.mjs';
import { applyArchiveCharacter, prepareArchiveCharacter } from '../scripts/lib/archive-character.mjs';

test('呼称の一覧は同じ組だけを並び替え、末尾追加を残す', () => {
  const items = [
    { id: 'R00001', callerId: 'C0001', caller: '甲', targetId: 'C0002', target: '乙', callName: '乙', priority: 0 },
    { id: 'R00002', callerId: 'C0001', caller: '甲', targetId: 'C0003', target: '丙', callName: '丙' },
    { id: 'R00003', callerId: 'C0001', caller: '甲', targetId: 'C0002', target: '乙', callName: '乙さん', priority: 1 },
  ];
  const pair = { callerId: 'C0001', caller: '甲', targetId: 'C0002', target: '乙' };
  const current = callsOfPair(items, callPairKey(pair));
  const next = replaceCallPair(items, pair, [current[1], current[0], { callName: '乙くん' }]);
  const pairRows = callsOfPair(next, callPairKey(pair));
  assert.deepEqual(pairRows.map((row) => [row.callName, row.priority]), [
    ['乙さん', 0],
    ['乙', 1],
    ['乙くん', 2],
  ]);
  assert.equal(next.some((row) => row.callName === '丙'), true);
  assert.equal(pairRows[2].id, 'R00004');
});

test('好き＆嫌いは既存の文字列を一覧にし、並び替えと末尾追加を保つ', () => {
  const migrated = migratePreferences({
    characters: [{ id: '1', name: '甲', likes: '猫、犬', dislikes: '雨' }],
    callCharacters: [{ id: 'C0009', name: '乙', likes: '海' }],
  });
  assert.deepEqual(migrated.map((row) => row.name), ['猫', '犬', '雨', '海']);
  const own = migrated.filter((row) => row.character === '甲');
  const next = replacePreferences(migrated, '甲', [own[1], own[0], own[2], { category: '苦手なもの・こと', name: '雪' }], { characterId: '1' });
  assert.deepEqual(
    next.filter((row) => row.character === '甲').map((row) => row.name),
    ['犬', '猫', '雨', '雪'],
  );
  assert.equal(next.some((row) => row.character === '乙' && row.name === '海'), true);
});

test('好き＆嫌いの order はカテゴリごとに振る', () => {
  const items = [
    { category: '好きな食べ物', name: 'A' },
    { category: '好きな食べ物', name: 'B' },
    { category: '苦手な食べ物', name: 'C' },
    { category: '好きなもの・こと', name: 'D' },
  ];
  assert.deepEqual(ordersForPreferenceItems(items), [0, 1, 0, 0]);
  const next = replacePreferences([], '甲', items, { characterId: '1' });
  const own = next.filter((row) => row.character === '甲');
  assert.deepEqual(
    own.map((row) => [row.category, row.name, row.order]),
    [
      ['好きな食べ物', 'A', 0],
      ['好きな食べ物', 'B', 1],
      ['苦手な食べ物', 'C', 0],
      ['好きなもの・こと', 'D', 0],
    ],
  );
});

test('キャラクターDBの編集は、指定していない項目を残す', () => {
  const rows = [{ id: '1', name: '甲', cv: '声', notionId: 'abc', thumbnail: '/images/icons/01.webp', units: ['Jupiter'] }];
  const prepared = prepareArchiveCharacter({ id: '1', name: '甲', cv: '新' }, rows);
  assert.equal(prepared.ok, true);
  assert.equal(prepared.character.cv, '新');
  assert.equal(prepared.character.notionId, 'abc');
  assert.equal(prepared.character.thumbnail, '/images/icons/01.webp');
  const next = applyArchiveCharacter(rows, prepared.character);
  assert.equal(next[0].cv, '新');
});
