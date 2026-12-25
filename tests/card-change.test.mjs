import assert from 'node:assert/strict';
import test from 'node:test';
import { changePartners, foldChangePairs, isChangePlus } from '../src/lib/card-change.ts';

const card = (o) => ({
  name: '【壮大華麗】天ヶ瀬 冬馬',
  media: 'モバエム',
  mainCharacters: ['天ヶ瀬 冬馬'],
  seriesIds: ['s1'],
  ...o,
});

test('無印と+を相互に結ぶ', () => {
  const sr = card({ id: 'a', rarity: 'SR' });
  const plus = card({ id: 'b', rarity: 'SR+' });
  const map = changePartners([plus, sr]);
  assert.equal(map.get('a')?.id, 'b');
  assert.equal(map.get('b')?.id, 'a');
  assert.equal(isChangePlus('SR+'), true);
  assert.equal(isChangePlus('SR'), false);
});

test('同じ側が2枚、片側だけ、別シリーズ、EX は結ばない', () => {
  const cards = [
    card({ id: 'p1', rarity: 'SR+' }),
    card({ id: 'p2', rarity: 'SR+' }),
    card({ id: 'only', rarity: 'R' }),
    card({ id: 's', rarity: 'N', seriesIds: ['other'] }),
    card({ id: 's+', rarity: 'N+', seriesIds: ['s1'] }),
    card({ id: 'ex', rarity: 'EX' }),
  ];
  const map = changePartners(cards);
  assert.equal(map.size, 0);
});

test('一覧ではチェンジ前が同じ結果にあるチェンジ後を畳む', () => {
  const sr = card({ id: 'a', rarity: 'SR' });
  const plus = card({ id: 'b', rarity: 'SR+' });
  const other = card({ id: 'c', rarity: 'R', name: '別' });
  const map = changePartners([sr, plus, other]);
  assert.deepEqual(
    foldChangePairs([plus, other, sr], map).map((c) => c.id),
    ['c', 'a'],
  );
  assert.deepEqual(
    foldChangePairs([plus], map).map((c) => c.id),
    ['b'],
  );
});
