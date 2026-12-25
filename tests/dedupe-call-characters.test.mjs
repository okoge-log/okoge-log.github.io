import assert from 'node:assert/strict';
import test from 'node:test';
import { dedupeCallCharacters } from '../scripts/dedupe-call-characters.mjs';

test('指定した重複キャラを残す id へ寄せて消す', () => {
  const dataset = {
    characters: [
      { id: 'C0139', name: 'かのんの母', brandIds: ['B04'] },
      { id: 'C0614', name: 'かのんの母', reading: 'かのんのはは', brandIds: ['B04'] },
      { id: 'C0341', name: '木下 ひなた', brandIds: ['B02'] },
      { id: 'C0455', name: '木下 ひなた', brandIds: ['B03'] },
      { id: 'C0342', name: '高坂 海美', brandIds: ['B02'] },
      { id: 'C0449', name: '高坂 海美', brandIds: ['B03'] },
      { id: 'C0378', name: '浜川 愛結奈', brandIds: ['B02'] },
      { id: 'C0402', name: '浜川 愛結奈', brandIds: ['B02'] },
      { id: 'C0459', name: '馬場 このみ', brandIds: ['B03'], romaji: 'BABA KONOMI' },
      { id: 'C0512', name: '馬場 このみ', brandIds: ['B03'] },
      { id: 'C0452', name: 'エミリー', brandIds: ['B03'] },
      { id: 'C0018', name: '姫野 かのん', relatedIds: ['C0614'] },
    ],
    items: [
      { id: 'R1', callerId: 'C0018', caller: '姫野 かのん', targetId: 'C0614', target: 'かのんの母' },
      { id: 'R2', callerId: 'C0342', caller: '高坂 海美', targetId: 'C0010', target: '兜 大吾' },
      { id: 'R3', callerId: 'C0512', caller: '馬場このみ', targetId: 'C0013', target: '円城寺 道流' },
      { id: 'R4', callerId: 'C0027', caller: '紅井 朱雀', targetId: 'C0452', target: 'エミリー' },
    ],
  };
  const summary = dedupeCallCharacters(dataset);
  assert.deepEqual(
    dataset.characters.map((row) => row.id),
    ['C0139', 'C0455', 'C0449', 'C0378', 'C0459', 'C0452', 'C0018'],
  );
  assert.equal(dataset.characters[0].reading, 'かのんのはは');
  assert.equal(dataset.characters[4].romaji, 'BABA KONOMI');
  assert.equal(dataset.characters[5].name, 'エミリー スチュアート');
  assert.deepEqual(dataset.characters[6].relatedIds, ['C0139']);
  assert.equal(dataset.items[0].targetId, 'C0139');
  assert.equal(dataset.items[1].callerId, 'C0449');
  assert.equal(dataset.items[2].callerId, 'C0459');
  assert.equal(dataset.items[3].target, 'エミリー スチュアート');
  assert.deepEqual(summary.removed, ['C0614', 'C0341', 'C0342', 'C0402', 'C0512']);
});
