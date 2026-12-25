import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCharacter, applyCsvCallDetails, applyNotionCallPatterns, canonicalCallTable, canonicalFromSheets, notionPatternRows, prepareCharacterWrite, thumbPath } from '../scripts/lib/call-table-data.mjs';
import { normalizeCallTableDataset } from '../src/lib/normalize.ts';

const masters = {
  brands: [{ id: 'B01', name: 'SideM', no: 1, color: '#0fbe94' }],
  units: [{ id: 'U01', name: 'Jupiter', no: 1, color: '#0fbe94', brandIds: ['B01'] }],
  characters: [
    { id: 'C0001', name: '天ヶ瀬 冬馬', no: 1, age: 17, brandIds: ['B01'], unitIds: ['U01'] },
    { id: 'C0002', name: '山下 次郎', no: 2, age: 16, brandIds: ['B01'], unitIds: ['U01'] },
  ],
  items: [
    { id: 'R00001', callerId: 'C0001', caller: '天ヶ瀬 冬馬', targetId: 'C0002', target: '山下 次郎', callName: '次郎' },
  ],
};

test('サムネイルの絶対 URL は相対パスに戻す', () => {
  assert.equal(thumbPath('https://idolmaster-thumbs.example.workers.dev/thumbs/sidem/1.webp'), 'sidem/1.webp');
  assert.equal(thumbPath('https://example.com/other/1.webp'), '');
  assert.equal(thumbPath('../sidem/1.webp'), '');
});

test('GAS 応答を JSON 正本の形にする', () => {
  const data = canonicalCallTable({
    brands: masters.brands,
    units: masters.units,
    characters: [{ ...masters.characters[0], thumb: 'https://idolmaster-thumbs.example.workers.dev/thumbs/sidem/1.webp' }],
    items: masters.items,
  });
  assert.equal(data.characters[0].thumb, 'sidem/1.webp');
  assert.equal(data.items[0].callName, '次郎');
  assert.equal(data.sample, undefined);
});

test('シート行は対象が複数なら呼称を分ける', () => {
  const data = canonicalFromSheets({
    brands: [{ ブランドID: 'B01', 名前: 'SideM', No: '1', カラーコード: '#0fbe94' }],
    units: [{ ユニットID: 'U01', 名前: 'Jupiter', ブランドID: 'B01', No: '1', カラーコード: '#0fbe94' }],
    characters: [
      { ID: 'C0001', 名前: '天ヶ瀬 冬馬', No: '1', 年齢: '17', ブランドID: 'B01', ユニットID: 'U01', 'サムネイル（ファイル名）': 'sidem/1.webp' },
      { ID: 'C0002', 名前: '山下 次郎', No: '2', 年齢: '16', ブランドID: 'B01', ユニットID: 'U01' },
    ],
    items: [
      { ID: 'R00001', メインキャラID: 'C0001', 対象キャラID: 'C0001', 呼び方: '俺', 優先度: '1' },
      { ID: 'R00002', メインキャラID: 'C0001', 対象キャラID: 'C0001,C0002', 対象グループ名: 'Jupiter', 呼び方: 'みんな' },
    ],
  });
  assert.equal(data.characters[0].thumb, 'sidem/1.webp');
  const self = data.items.find((item) => item.isSelf);
  const group = data.items.find((item) => item.targetGroup === 'Jupiter');
  assert.equal(self.callName, '俺');
  assert.equal(group.targetMembers.join(','), '天ヶ瀬 冬馬,山下 次郎');
  assert.equal(group.firstPerson, '俺');
});

test('キャラクターの追加と名前変更', () => {
  const created = prepareCharacterWrite({ name: '新規', no: '3', age: '18', brandIds: ['B01'], unitIds: ['U01'], thumb: 'sidem/3.webp' }, masters);
  assert.equal(created.ok, true);
  assert.equal(created.id, 'C0003');
  assert.equal(prepareCharacterWrite({ id: 'C0002', name: '天ヶ瀬 冬馬' }, masters).ok, false);
  const renamed = prepareCharacterWrite({ id: 'C0001', name: '冬馬' }, masters);
  const next = applyCharacter(masters, renamed.character, 'update');
  assert.equal(next.items[0].caller, '冬馬');
  assert.equal(next.sample, undefined);
});

test('Notion の呼称パターンを呼び方の一致で写す', () => {
  const rows = notionPatternRows(
    {
      title: { name: '名前', type: 'title' },
      call: { name: '呼び方', type: 'text' },
      pat: { name: '呼称パターン', type: 'multi_select' },
      hon: { name: '敬称パターン', type: 'multi_select' },
    },
    [
      {
        properties: {
          title: [['天ヶ瀬 冬馬 → 御手洗 翔太']],
          call: [['翔太、\n翔太君']],
          pat: [['名前']],
          hon: [['敬称なし']],
        },
      },
    ],
  );
  const applied = applyNotionCallPatterns(
    {
      items: [
        { caller: '天ヶ瀬 冬馬', target: '御手洗 翔太', callName: '翔太' },
        { caller: '天ヶ瀬 冬馬', target: '伊集院 北斗', callName: '北斗' },
      ],
    },
    rows,
  );
  assert.equal(rows.length, 2);
  assert.equal(applied.linked, 1);
  assert.equal(applied.dataset.items[0].callPattern, '名前');
  assert.equal(applied.dataset.items[0].honorificPattern, '敬称なし');
  assert.equal(applied.dataset.items[1].callPattern, undefined);
});

test('CSV の呼称パターン・敬称パターン・備考は ID ごとに割り当て、空欄は消す', () => {
  const applied = applyCsvCallDetails(
    {
      items: [
        { id: 'R00005', callName: '天道さん', callPattern: '名字', honorificPattern: '〜さん,さん', note: '古い備考' },
        { id: 'R00050', callName: '鋭心さん', callPattern: '名字', honorificPattern: 'さん' },
        { id: 'R99999', callName: '残す', callPattern: '特殊' },
      ],
    },
    [
      { ID: 'R00005', 呼び方: '天道さん', 呼称パターン: '名字', 敬称パターン: 'さん', '備考・ソース': '' },
      { ID: 'R00050', 呼び方: '鋭心さん', 呼称パターン: '名前', 敬称パターン: 'さん', '備考・ソース': '出典' },
    ],
  );
  assert.equal(applied.linked, 2);
  assert.equal(applied.dataset.items[0].honorificPattern, 'さん');
  assert.equal(applied.dataset.items[0].note, undefined);
  assert.equal(applied.dataset.items[1].callPattern, '名前');
  assert.equal(applied.dataset.items[1].note, '出典');
  assert.equal(applied.dataset.items[2].callPattern, '特殊');
});

test('相対パスのサムネイルは表示データに残る', () => {
  const ds = normalizeCallTableDataset({
    brands: [],
    units: [],
    characters: [{ id: 'C0001', name: 'ユウ', no: 1, age: 17, thumb: 'sidem/1.webp', brandIds: [], unitIds: [] }],
    items: [{ callerId: 'C0001', caller: 'ユウ', targetId: 'C0001', target: 'ユウ', callName: '俺' }],
  });
  assert.equal(ds.characters[0].thumb, 'sidem/1.webp');
});
