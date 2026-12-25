import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCallCharacterSheet } from '../scripts/apply-call-character-sheet.mjs';

test('入力がある項目だけ上書きし、空欄とシンデレラの空CVは残す', () => {
  const dataset = {
    brands: [
      { id: 'B02', name: 'シンデレラ' },
      { id: 'B06', name: '学園アイドルマスター' },
    ],
    characters: [
      { id: 'C0001', name: '佐藤 心', brandIds: ['B02'], cv: '既存CV', hobby: '古い趣味', age: 16 },
      { id: 'C0002', name: '花海 咲季', brandIds: ['B06'], reading: '' },
    ],
  };
  const summary = applyCallCharacterSheet(dataset, [
    { 名前: '佐藤 心', ブランド: 'シンデレラ', CV: '', 趣味: '新しい趣味', 年齢: '', 体重: '' },
    { 名前: '花海 咲季', ブランド: '学園アイドルマスター', CV: '長月 あおい', よみがな: 'はなみ さき', 個人カラーコード: 'e20f25', No: '0' },
    { 名前: '', ブランド: '', CV: '' },
  ]);
  assert.equal(dataset.characters[0].cv, '既存CV');
  assert.equal(dataset.characters[0].hobby, '新しい趣味');
  assert.equal(dataset.characters[0].age, 16);
  assert.equal(dataset.characters[1].cv, '長月 あおい');
  assert.equal(dataset.characters[1].reading, 'はなみ さき');
  assert.equal(dataset.characters[1].color, '#e20f25');
  assert.equal(dataset.characters[1].no, 0);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.unmatched.length, 0);
});

test('ブランドが違う同名には上書きしない', () => {
  const dataset = {
    brands: [
      { id: 'B02', name: 'シンデレラ' },
      { id: 'B03', name: 'ミリオン' },
    ],
    characters: [{ id: 'C0455', name: '木下 ひなた', brandIds: ['B03'], hobby: 'ガーデニング' }],
  };
  const summary = applyCallCharacterSheet(dataset, [{ 名前: '木下 ひなた', ブランド: 'シンデレラ', 趣味: '別の趣味' }]);
  assert.equal(dataset.characters[0].hobby, 'ガーデニング');
  assert.deepEqual(summary.unmatched, ['木下 ひなた']);
});
