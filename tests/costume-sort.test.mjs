import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createCostumeComparator, sortCostumes } from '../src/lib/costume-sort.ts';

const options = {
  media: ['サイスタ', 'ポータル', 'ポプマス'],
  tags: ['ユニット衣装', '共通衣装', '個人衣装', '私服'],
  variant: ['通常', 'アナザー'],
  kinds: ['立ち絵', 'SDキャラ', '表情集'],
};
const characterNo = new Map([
  ['天ヶ瀬 冬馬', 1],
  ['御手洗 翔太', 2],
  ['若里 春名', 23],
]);
const config = { characterNo, options };

const base = {
  name: 'x',
  media: ['サイスタ'],
  character: '天ヶ瀬 冬馬',
  date: '2021-10-06',
  tags: ['個人衣装'],
  variant: '通常',
  kinds: ['立ち絵'],
  typeOrder: 0,
  sortOrder: null,
};
let seq = 0;
const make = (over) => ({ id: `id${String(++seq).padStart(3, '0')}`, ...base, ...over });
const sorted = (items) => sortCostumes(items, config).map((c) => c.id);

test('第1キー: メディアは選択肢の定義順 (文字順ではない)', () => {
  const popmas = make({ media: ['ポプマス'] });
  const portal = make({ media: ['ポータル'] });
  const cinderella = make({ media: ['サイスタ'] });
  assert.deepEqual(sorted([popmas, portal, cinderella]), [cinderella.id, portal.id, popmas.id]);
});

test('複数選択は先頭の値だけで比べ、同じなら次のキーに進む', () => {
  const both = make({ media: ['サイスタ', 'ポータル'], character: '御手洗 翔太' });
  const single = make({ media: ['サイスタ'], character: '天ヶ瀬 冬馬' });
  const portalOnly = make({ media: ['ポータル'], character: '天ヶ瀬 冬馬' });
  assert.deepEqual(sorted([portalOnly, both, single]), [single.id, both.id, portalOnly.id]);

  const tagsLong = make({ tags: ['私服', '個人衣装'], kinds: ['SDキャラ'] });
  const tagsShort = make({ tags: ['私服'], kinds: ['立ち絵'] });
  assert.deepEqual(sorted([tagsLong, tagsShort]), [tagsShort.id, tagsLong.id]);
});

test('キャラクターNoは数値の昇順 (文字列比較なら 23 が 3 より前になる)', () => {
  config.characterNo.set('桜庭 薫', 5);
  const a = make({ character: '若里 春名' });
  const b = make({ character: '桜庭 薫' });
  const c = make({ character: '御手洗 翔太' });
  assert.deepEqual(sorted([a, b, c]), [c.id, b.id, a.id]);
  config.characterNo.delete('桜庭 薫');
});

test('初出・キャラクターNo・タグ・通常/アナザー・表示種別・order は空の値が末尾', () => {
  const full = make({});
  const noDate = make({ date: '' });
  const noChar = make({ character: '' });
  const unknownChar = make({ character: '未登録' });
  assert.deepEqual(sorted([noChar, noDate, unknownChar, full]), [full.id, noDate.id, noChar.id, unknownChar.id]);

  const withTag = make({ tags: ['私服'] });
  const noTag = make({ tags: [] });
  assert.deepEqual(sorted([noTag, withTag]), [withTag.id, noTag.id]);

  const withVariant = make({ variant: 'アナザー' });
  const noVariant = make({ variant: '' });
  assert.deepEqual(sorted([noVariant, withVariant]), [withVariant.id, noVariant.id]);

  const withKind = make({ kinds: ['表情集'] });
  const noKind = make({ kinds: [] });
  assert.deepEqual(sorted([noKind, withKind]), [withKind.id, noKind.id]);

  const order5 = make({ sortOrder: 5 });
  const orderNone = make({ sortOrder: null });
  assert.deepEqual(sorted([orderNone, order5]), [order5.id, orderNone.id]);

  const typeOrder5 = make({ typeOrder: 5 });
  const typeOrderNone = make({ typeOrder: null });
  assert.deepEqual(sorted([typeOrderNone, typeOrder5]), [typeOrder5.id, typeOrderNone.id]);
});

test('0 は空ではなく値として扱う', () => {
  const zero = make({ sortOrder: 0 });
  const one = make({ sortOrder: 1 });
  const none = make({ sortOrder: null });
  assert.deepEqual(sorted([none, one, zero]), [zero.id, one.id, none.id]);
});

test('初出は日付の昇順', () => {
  const old = make({ date: '2021-10-06' });
  const mid = make({ date: '2022-03-13' });
  const recent = make({ date: '2025-09-11' });
  assert.deepEqual(sorted([recent, old, mid]), [old.id, mid.id, recent.id]);
});

test('衣装タグ・通常/アナザー・表示種別は選択肢の定義順 (文字順ではない)', () => {
  const unit = make({ tags: ['ユニット衣装'] });
  const personal = make({ tags: ['個人衣装'] });
  const casual = make({ tags: ['私服'] });
  assert.deepEqual(sorted([casual, personal, unit]), [unit.id, personal.id, casual.id]);

  const another = make({ variant: 'アナザー' });
  const normal = make({ variant: '通常' });
  assert.deepEqual(sorted([another, normal]), [normal.id, another.id]);

  const face = make({ kinds: ['表情集'] });
  const sd = make({ kinds: ['SDキャラ'] });
  const still = make({ kinds: ['立ち絵'] });
  assert.deepEqual(sorted([face, sd, still]), [still.id, sd.id, face.id]);
});

test('選択肢の定義に無い値は定義済みの後ろに、文字コード順で並ぶ', () => {
  const known = make({ variant: 'アナザー' });
  const unknownB = make({ variant: 'b' });
  const unknownA = make({ variant: 'a' });
  assert.deepEqual(sorted([unknownB, known, unknownA]), [known.id, unknownA.id, unknownB.id]);
});

test('order(衣装) → order → 名前の順に比べる', () => {
  const t0 = make({ typeOrder: 0, sortOrder: 9, name: 'z' });
  const t1 = make({ typeOrder: 1, sortOrder: 0, name: 'a' });
  assert.deepEqual(sorted([t1, t0]), [t0.id, t1.id]);

  const o1 = make({ sortOrder: 1, name: 'z' });
  const o2 = make({ sortOrder: 2, name: 'a' });
  assert.deepEqual(sorted([o2, o1]), [o1.id, o2.id]);
});

test('名前は文字コード順 (Notion のビューと同じ。ロケール順ではない)', () => {
  const upper = make({ name: 'B' });
  const lower = make({ name: 'a' });
  const hira = make({ name: 'あ' });
  const kata = make({ name: 'ア' });
  const kanji = make({ name: '衣' });
  assert.deepEqual(sorted([kanji, kata, hira, lower, upper]), [upper.id, lower.id, hira.id, kata.id, kanji.id]);
});

test('すべて同じなら id で安定させる / 入力を破壊しない', () => {
  const a = { ...make({}), id: 'a' };
  const b = { ...make({}), id: 'b' };
  const input = [b, a];
  assert.deepEqual(sorted(input), ['a', 'b']);
  assert.deepEqual(input.map((c) => c.id), ['b', 'a']);
  const cmp = createCostumeComparator(config);
  assert.equal(cmp(a, a), 0);
  assert.equal(Math.sign(cmp(a, b)), -Math.sign(cmp(b, a)));
});

test('Notion ビューの優先順位: 上位キーが下位キーに勝つ', () => {
  const items = [
    make({ media: ['ポータル'], character: '天ヶ瀬 冬馬', date: '2020-01-01' }),
    make({ media: ['サイスタ'], character: '若里 春名', date: '2030-01-01' }),
    make({ media: ['サイスタ'], character: '天ヶ瀬 冬馬', date: '2030-01-01', tags: ['私服'] }),
    make({ media: ['サイスタ'], character: '天ヶ瀬 冬馬', date: '2030-01-01', tags: ['ユニット衣装'], variant: 'アナザー' }),
    make({ media: ['サイスタ'], character: '天ヶ瀬 冬馬', date: '2021-01-01', tags: ['私服'] }),
  ];
  const [portal, haruna, casual, unit, early] = items;
  assert.deepEqual(sorted(items), [early.id, unit.id, casual.id, haruna.id, portal.id]);
});

test('src/data/costume-sort-options.json は Notion の選択肢を網羅している', () => {
  const read = (f) => JSON.parse(fs.readFileSync(new URL(`../src/data/${f}`, import.meta.url), 'utf8'));
  const opts = read('costume-sort-options.json');
  const costumes = read('costumes.json');
  const types = read('costume-types.json');
  const missing = (list, values) => [...new Set(values.filter((v) => !list.includes(v)))];
  assert.deepEqual(missing(opts.media, costumes.flatMap((c) => c.media ?? [])), []);
  assert.deepEqual(missing(opts.kinds, costumes.flatMap((c) => c.kinds ?? [])), []);
  assert.deepEqual(missing(opts.tags, types.flatMap((t) => t.tags ?? [])), []);
  assert.deepEqual(missing(opts.variant, costumes.map((c) => c.variant).filter(Boolean)), ['通常,表情集']);
});
