import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PATTERN_COLORS,
  decodeCallNameInfo,
  encodeCallNameInfo,
  isFirstPersonName,
  patternChips,
  patternColor,
  patternChoiceList,
  sortPatterns,
  splitPatterns,
} from '../src/lib/call-table-patterns.ts';
import { NOTION_COLOR_CLASSES } from '../src/lib/notion-colors.ts';
import { normalizeCallTableDataset } from '../src/lib/normalize.ts';

test('選択肢の色は 3 つのプロパティの全選択肢に定義され、すべて既知の Notion 色', () => {
  assert.deepEqual(Object.keys(PATTERN_COLORS.call), ['名前', '名字', '肩書', '代名詞', 'フルネーム呼び', 'ゲヘナ', '特殊', '一人称']);
  assert.deepEqual(Object.keys(PATTERN_COLORS.honorific), ['敬称なし', 'くん', 'さん', 'ちゃん', 'っち', '先生', '先輩', '様', 'ミスター', 'アニさん・アネさん', 'その他']);
  assert.deepEqual(Object.keys(PATTERN_COLORS.firstPerson), ['オレ', 'ボク', 'ワタシ', 'アタシ', 'ワタクシ', 'ワシ', 'ワガハイ', '名前・名字', '自分', '我', '肩書', 'その他']);
  for (const map of Object.values(PATTERN_COLORS)) {
    for (const color of Object.values(map)) assert.ok(color in NOTION_COLOR_CLASSES, color);
  }
});

test('指定の色: 名前=茶・名字=ピンク・肩書=黄・特殊=緑・一人称=グレー。未知の値や prototype のキーはグレー', () => {
  assert.deepEqual(['名前', '名字', '肩書', '特殊', '一人称'].map((v) => patternColor('call', v)), ['brown', 'pink', 'yellow', 'green', 'gray']);
  assert.equal(patternColor('call', '新しい選択肢'), 'gray');
  assert.equal(patternColor('honorific', 'constructor'), 'gray');
  assert.equal(patternColor('firstPerson', ''), 'gray');
  assert.deepEqual(patternChips('honorific', ['ちゃん', '未知']), [
    { text: 'ちゃん', color: 'pink' },
    { text: '未知', color: 'gray' },
  ]);
});

test('編集候補は定義済みの選択肢に、データにある値を足す', () => {
  assert.deepEqual(patternChoiceList('call', ['ゲヘナ', '名前', '']), ['名前', '名字', '肩書', '代名詞', 'フルネーム呼び', 'ゲヘナ', '特殊', '一人称']);
  assert.equal(patternChoiceList('honorific').includes('さん'), true);
  assert.equal(patternChoiceList('firstPerson', ['ウチ']).at(-1), 'ウチ');
});

test('呼称・敬称の並びは選択肢の順。一覧に無い値は後ろ', () => {
  assert.deepEqual(sortPatterns('call', ['一人称', 'ゲヘナ', 'フルネーム', '名前', '代名詞', '肩書']), ['名前', '肩書', '代名詞', 'フルネーム', 'ゲヘナ', '一人称']);
  assert.deepEqual(sortPatterns('firstPerson', ['その他', 'ワタクシ', 'ワシ', 'アタシ', 'オレ']), ['オレ', 'アタシ', 'ワタクシ', 'ワシ', 'その他']);
  assert.deepEqual(
    sortPatterns('honorific', ['その他', 'さん', 'アニさん・アネさん', '敬称なし', 'くん']),
    ['敬称なし', 'くん', 'さん', 'アニさん・アネさん', 'その他'],
  );
});

test('複数選択の値はカンマ区切りで分け、空白・重複を除く', () => {
  assert.deepEqual(splitPatterns('名前, 名字、肩書,名前'), ['名前', '名字', '肩書']);
  assert.deepEqual(splitPatterns('アニさん・アネさん'), ['アニさん・アネさん']);
  assert.deepEqual(splitPatterns(undefined), []);
  assert.deepEqual(splitPatterns(' , '), []);
});

test('一人称の呼称: 自分自身への呼称、または呼称パターンに「一人称」を含むもの', () => {
  assert.equal(isFirstPersonName({ isSelf: true, callPatterns: [] }), true);
  assert.equal(isFirstPersonName({ callPatterns: ['名前', '一人称'] }), true);
  assert.equal(isFirstPersonName({ callPatterns: ['名前'] }), false);
  assert.equal(isFirstPersonName({ callPatterns: [] }), false);
});

test('ポップアップへ渡す情報は往復でき、壊れた値は空として扱う', () => {
  const info = { firstPerson: true, call: ['一人称'], honorific: [], firstPersonPatterns: ['オレ'] };
  assert.deepEqual(decodeCallNameInfo(encodeCallNameInfo(info)), info);
  const empty = { firstPerson: false, call: [], honorific: [], firstPersonPatterns: [] };
  assert.deepEqual(decodeCallNameInfo(undefined), empty);
  assert.deepEqual(decodeCallNameInfo('{broken'), empty);
  assert.deepEqual(decodeCallNameInfo('{"call":"名前","honorific":[1,"さん"]}'), { ...empty, honorific: ['さん'] });
});

test('正規化: 一人称パターンは英語キー・列名のどちらでも読み、無い列があっても落ちない', () => {
  const ds = normalizeCallTableDataset({
    items: [
      { id: 'a', callerId: 'C0', caller: 'A', targetId: 'C0', target: 'A', callName: '俺', callPattern: '一人称', firstPersonPattern: 'オレ, ボク' },
      { id: 'b', callerId: 'C0', caller: 'A', targetId: 'C1', target: 'B', callName: 'B', '一人称パターン': 'ワタシ' },
      { id: 'c', callerId: 'C0', caller: 'A', targetId: 'C1', target: 'B', callName: 'Bくん' },
    ],
  });
  const byId = Object.fromEntries(ds.entries.map((e) => [e.id, e]));
  assert.equal(byId.a.firstPersonPattern, 'オレ, ボク');
  assert.equal(byId.b.firstPersonPattern, 'ワタシ');
  assert.equal('firstPersonPattern' in byId.c, false);
});
