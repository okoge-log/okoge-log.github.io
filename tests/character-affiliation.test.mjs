import assert from 'node:assert/strict';
import test from 'node:test';
import { characterAffiliationNote } from '../src/lib/character-affiliation.ts';

test('所属先の備考は専用欄を優先する', () => {
  assert.equal(
    characterAffiliationNote({
      otherAffiliation: '剣羽（つるぎば）大学附属高等学校',
      otherAffiliationNote: '学校名の出典',
      note: '学校名正式名称の初出',
    }),
    '学校名の出典',
  );
});

test('専用欄が空なら学校名の備考を所属先ホバーに使う', () => {
  assert.equal(
    characterAffiliationNote({
      otherAffiliation: '剣羽（つるぎば）大学附属高等学校',
      otherAffiliationNote: '',
      note: '学校名正式名称の初出',
    }),
    '学校名正式名称の初出',
  );
});

test('備考を消したら所属先ホバーにも残さない', () => {
  assert.equal(
    characterAffiliationNote({
      otherAffiliation: '876プロダクション',
      otherAffiliationNote: '',
      note: '',
    }),
    '',
  );
});
