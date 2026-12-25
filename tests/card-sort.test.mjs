import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD_DEFAULT_RULES, CARD_DEFAULT_SORT, CARD_SORT_KEYS, compareCards, compareCardsDefault, tourSortNumber } from '../src/lib/card-sort.ts';

const nos = new Map([
  ['天道 輝', 1],
  ['桜庭 薫', 2],
  ['柏木 翼', 3],
]);
const ctx = { characterNo: nos };
const card = (o) => ({
  name: 'あ',
  media: 'モバエム',
  date: '2020-01-01',
  tourNo2: '',
  rarity: 'N',
  mainCharacters: ['天道 輝'],
  characters: ['天道 輝'],
  seriesNames: ['あ'],
  ...o,
});

test('表示名はデフォルトが先頭', () => {
  assert.equal(CARD_SORT_KEYS[0].label, 'デフォルト');
  assert.equal(CARD_DEFAULT_SORT, 'default.asc');
  assert.equal(CARD_DEFAULT_RULES[0].key, 'default');
});

test('メディアは選択肢順、同じなら初出の古い順', () => {
  const list = [
    card({ name: 'つ', media: 'ツアマス', date: '2020-01-01' }),
    card({ name: 'え新', media: 'エムステ', date: '2021-01-01' }),
    card({ name: 'も新', media: 'モバエム', date: '2021-01-01' }),
    card({ name: 'も古', media: 'モバエム', date: '2019-01-01' }),
    card({ name: 'さ', media: 'サイスタ', date: '2022-01-01' }),
  ];
  const sorted = [...list].sort((a, b) => compareCardsDefault(a, b, ctx));
  assert.deepEqual(
    sorted.map((c) => c.name),
    ['さ', 'も古', 'も新', 'え新', 'つ'],
  );
});

test('空の初出は末尾', () => {
  const list = [card({ name: '空', date: '' }), card({ name: '有', date: '2024-01-01' })];
  assert.deepEqual(
    [...list].sort((a, b) => compareCardsDefault(a, b, ctx)).map((c) => c.name),
    ['有', '空'],
  );
});

test('ツアマス識別番号は数値の低い順。空は末尾', () => {
  assert.equal(tourSortNumber('004'), 4);
  assert.equal(tourSortNumber(''), null);
  assert.equal(tourSortNumber('EX'), null);
  const list = [
    card({ name: '無', tourNo2: '' }),
    card({ name: '高', tourNo2: '013' }),
    card({ name: '低', tourNo2: '004' }),
  ];
  assert.deepEqual(
    [...list].sort((a, b) => compareCardsDefault(a, b, ctx)).map((c) => c.name),
    ['低', '高', '無'],
  );
});

test('キャラクターNoはメインのみ。登場キャラだけでは空', () => {
  const base = { media: 'サイスタ', date: '2022-05-01', tourNo2: '', rarity: 'N', seriesNames: ['あ'] };
  const list = [
    card({ ...base, name: '登場だけ', mainCharacters: [], characters: ['天道 輝'] }),
    card({ ...base, name: 'メイン', mainCharacters: ['桜庭 薫'], characters: ['天道 輝', '桜庭 薫'] }),
  ];
  assert.deepEqual(
    [...list].sort((a, b) => compareCardsDefault(a, b, ctx)).map((c) => c.name),
    ['メイン', '登場だけ'],
  );
});

test('キャラクターNo、レアリティ、シリーズ、名前の順', () => {
  const base = { media: 'サイスタ', date: '2022-05-01', tourNo2: '' };
  const list = [
    card({ ...base, name: 'う', rarity: 'SR', mainCharacters: ['桜庭 薫'], seriesNames: ['い'] }),
    card({ ...base, name: 'い', rarity: 'N', mainCharacters: ['柏木 翼'], seriesNames: ['あ'] }),
    card({ ...base, name: 'あ', rarity: 'R', mainCharacters: ['天道 輝'], seriesNames: ['う'] }),
    card({ ...base, name: 'え', rarity: 'N', mainCharacters: ['天道 輝'], seriesNames: ['あ'] }),
  ];
  assert.deepEqual(
    [...list].sort((a, b) => compareCardsDefault(a, b, ctx)).map((c) => c.name),
    ['え', 'あ', 'う', 'い'],
  );
});

test('初出の新しい順とタイトル順に切り替えられる', () => {
  const list = [card({ name: 'い', date: '2020-01-01' }), card({ name: 'あ', date: '2022-01-01' })];
  assert.deepEqual(
    [...list].sort((a, b) => compareCards(a, b, [{ key: 'date', dir: 'desc' }], ctx)).map((c) => c.name),
    ['あ', 'い'],
  );
  assert.deepEqual(
    [...list].sort((a, b) => compareCards(a, b, [{ key: 'name', dir: 'asc' }], ctx)).map((c) => c.name),
    ['あ', 'い'],
  );
});
