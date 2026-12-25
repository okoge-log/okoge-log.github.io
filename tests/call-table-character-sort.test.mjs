import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CALL_TABLE_PRODUCER_NAME,
  brandIdsForCallTableCharacter,
  callTableCharacterSortMeta,
  callTableProducerBrandIds,
  compareCallTableCharacters,
  isCallTablePrimaryType,
  sortCallTableBrands,
} from '../src/lib/call-table-character-sort.ts';

const char = (partial) => ({ brandIds: [], unitIds: [], no: null, age: null, ...partial });

test('sortCallTableBrands: 指定順（シャニは vα-liv の次・その他の前）', () => {
  const brands = [
    { id: 'B01', name: 'アイドルマスター', no: 0 },
    { id: 'B04', name: 'SideM', no: 3 },
    { id: 'B05', name: 'シャイニーカラーズ', no: 4 },
    { id: 'B06', name: '学園アイドルマスター', no: 5 },
    { id: 'B07', name: 'vα-liv', no: 6 },
    { id: 'B08', name: 'その他', no: 7 },
  ];
  assert.deepEqual(sortCallTableBrands(brands).map((b) => b.id), ['B04', 'B01', 'B06', 'B07', 'B05', 'B08']);
});

test('compareCallTableCharacters: プロデューサーを最上段、ブランド順→No', () => {
  const rows = [
    char({ id: 'C1', name: '天海 春香', brandIds: ['B01'], no: 2 }),
    char({ id: 'C2', name: CALL_TABLE_PRODUCER_NAME, brandIds: ['B04'], type: 'プロデューサー' }),
    char({ id: 'C3', name: '天ヶ瀬 冬馬', brandIds: ['B04'], no: 1 }),
  ];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = [...rows].sort((a, b) => compareCallTableCharacters(a, b, byId)).map((r) => r.name);
  assert.deepEqual(ordered, [CALL_TABLE_PRODUCER_NAME, '天ヶ瀬 冬馬', '天海 春香']);
});

test('callTableCharacterSortMeta: その他ブランドは関連キャラのブランドと No を使う', () => {
  const idol = char({ id: 'C10', name: '木下 ひなた', brandIds: ['B02'], no: 15 });
  const other = char({ id: 'C99', name: 'ひなたの友人', brandIds: ['B08'], relatedIds: ['C10'] });
  const byId = new Map([
    ['C10', idol],
    ['C99', other],
  ]);
  assert.deepEqual(callTableCharacterSortMeta(other, byId), { brandRank: 2, no: 15 });
});

test('callTableProducerBrandIds: その他以外の全ブランド', () => {
  const brands = [
    { id: 'B01', name: 'アイドルマスター', no: 0 },
    { id: 'B04', name: 'SideM', no: 3 },
    { id: 'B05', name: 'シャイニーカラーズ', no: 4 },
    { id: 'B08', name: 'その他', no: 7 },
    { id: 'B09', name: '追加', no: 8 },
  ];
  assert.deepEqual(callTableProducerBrandIds(brands), ['B04', 'B01', 'B05', 'B09']);
  assert.deepEqual(
    brandIdsForCallTableCharacter({ name: CALL_TABLE_PRODUCER_NAME, brandIds: ['B04'] }, callTableProducerBrandIds(brands)),
    ['B04', 'B01', 'B05', 'B09'],
  );
  assert.deepEqual(brandIdsForCallTableCharacter({ name: '天ヶ瀬 冬馬', brandIds: ['B04'] }, ['B04', 'B01']), ['B04']);
});

test('isCallTablePrimaryType', () => {
  assert.equal(isCallTablePrimaryType('アイドル'), true);
  assert.equal(isCallTablePrimaryType('事務員'), true);
  assert.equal(isCallTablePrimaryType('社長'), true);
  assert.equal(isCallTablePrimaryType('マスコット'), true);
  assert.equal(isCallTablePrimaryType('教員・トレーナー'), true);
  assert.equal(isCallTablePrimaryType('その他・仕事関係'), false);
  assert.equal(isCallTablePrimaryType(undefined), false);
  assert.equal(isCallTablePrimaryType(''), false);
  assert.equal(isCallTablePrimaryType('親族・関係者'), false);
  assert.equal(isCallTablePrimaryType('プロデューサー'), false);
  assert.equal(isCallTablePrimaryType('アイドル、親族・関係者'), false);
});