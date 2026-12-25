import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCallCharacterNoSheet, splitNoGroups } from '../scripts/apply-call-character-no-sheet.mjs';

test('No がある行だけ上書きし、空欄は既存値を残す', () => {
  const dataset = {
    brands: [{ id: 'B01', name: 'アイドルマスター' }],
    characters: [
      { id: 'C0001', name: '天海 春香', brandIds: ['B01'], no: null },
      { id: 'C0002', name: '如月 千早', brandIds: ['B01'], no: 9 },
    ],
  };
  const summary = applyCallCharacterNoSheet(dataset, [
    { キャラクター名: '天海 春香', No: '0' },
    { キャラクター名: '如月 千早', No: '' },
    { キャラクター名: '', No: '3' },
  ]);
  assert.equal(dataset.characters[0].no, 0);
  assert.equal(dataset.characters[1].no, 9);
  assert.equal(summary.updated, 1);
  assert.equal(summary.skipped, 2);
  assert.equal(summary.unmatched.length, 0);
});

test('同名は No の区切りで推定したブランドへだけ反映する', () => {
  const dataset = {
    brands: [
      { id: 'B02', name: 'シンデレラ' },
      { id: 'B03', name: 'ミリオン' },
    ],
    characters: [
      { id: 'C0342', name: '高坂 海美', brandIds: ['B02'], no: null },
      { id: 'C0448', name: '松田 亜利沙', brandIds: ['B03'], no: null },
      { id: 'C0449', name: '高坂 海美', brandIds: ['B03'], no: null },
      { id: 'C0450', name: '中谷 育', brandIds: ['B03'], no: null },
    ],
  };
  const rows = [
    { キャラクター名: '松田 亜利沙', No: '14' },
    { キャラクター名: '高坂 海美', No: '15' },
    { キャラクター名: '中谷 育', No: '16' },
  ];
  assert.equal(splitNoGroups(rows).length, 1);
  const summary = applyCallCharacterNoSheet(dataset, rows);
  assert.equal(dataset.characters[0].no, null);
  assert.equal(dataset.characters[2].no, 15);
  assert.equal(summary.updated, 3);
  assert.equal(summary.ambiguous.length, 0);
});

test('ブランド列があれば同名をそのブランドへ絞る', () => {
  const dataset = {
    brands: [
      { id: 'B02', name: 'シンデレラ', shortName: 'シンデレラ' },
      { id: 'B03', name: 'ミリオン', shortName: 'ミリオン' },
    ],
    characters: [
      { id: 'C0341', name: '木下 ひなた', brandIds: ['B02'], no: null },
      { id: 'C0455', name: '木下 ひなた', brandIds: ['B03'], no: null },
    ],
  };
  const summary = applyCallCharacterNoSheet(dataset, [{ 名前: '木下 ひなた', ブランド: 'ミリオン', No: '21' }]);
  assert.equal(dataset.characters[0].no, null);
  assert.equal(dataset.characters[1].no, 21);
  assert.equal(summary.updated, 1);
});
