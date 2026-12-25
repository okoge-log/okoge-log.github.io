import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DETAIL_CATEGORIES,
  MAJOR_CATEGORIES,
  detailColor,
  detailLabelOf,
  detailsOf,
  majorColor,
  majorOfDetail,
  majorsOf,
  shadeHex,
} from '../src/lib/story-categories.ts';
import {
  PAID_ORDER,
  cardSynopsis,
  hasArchive,
  hasStill,
  matchYesNo,
  relatedLabel,
  resolveOpenMode,
  searchText,
  seriesSearchWords,
  sortPaidTypes,
} from '../src/lib/story-search.ts';
import { normalizeText } from '../src/lib/kana.ts';

test('大カテゴリの並びと色', () => {
  assert.deepEqual(
    MAJOR_CATEGORIES.map((m) => m.name),
    ['ポータル', 'サイスタ', 'モバエム', 'エムステ', '1コマ', '雑誌', 'ストーリー', 'ガシャ＆キャンペーン', 'リアルイベント', 'MV', 'Other'],
  );
  for (const m of MAJOR_CATEGORIES) assert.match(m.color, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(MAJOR_CATEGORIES.map((m) => m.color)).size, MAJOR_CATEGORIES.length);
});

test('詳細カテゴリの並び', () => {
  assert.deepEqual(
    DETAIL_CATEGORIES.map((d) => d.label),
    [
      'CONNECT WITH STAGE !',
      'CONNECT WITH MUSIC !',
      'CONNECT WITH OTHERS !',
      'アイドルたちの1コマ',
      'モバエムイベント',
      'SideMemories',
      '315 DRAMA ON ST@GE',
      '雑誌',
      '日常での１コマ',
      'サイスタ・メインストーリー',
      'サイスタ・イベントストーリー',
      'サイスタ・アイドルエピソード',
      'サイスタ・エピソードゼロ',
      'サイスタ・エクストラストーリー',
      'エムステ・イベント',
      'ガシャ＆キャンペーン',
      'リアルイベント',
      'MV',
      'Other',
      'その他ストーリー',
    ],
  );
});

test('元データのカテゴリ名を詳細カテゴリの表示名に読み替える', () => {
  assert.equal(detailLabelOf('CONNECT WITH STAGE！'), 'CONNECT WITH STAGE !');
  assert.equal(detailLabelOf('イベントアルバム'), 'モバエムイベント');
  assert.equal(detailLabelOf('エムステ・イベントストーリー'), 'エムステ・イベント');
  assert.equal(detailLabelOf('モバエム・キャンペーン'), 'ガシャ＆キャンペーン');
  assert.equal(detailLabelOf('Other（その他ストーリー）'), 'その他ストーリー');
  assert.equal(detailLabelOf('SideMemories'), 'SideMemories');
  assert.equal(detailLabelOf('日常での1コマ'), '日常での１コマ');
  assert.equal(detailLabelOf('MV'), 'MV');
});

test('詳細カテゴリは親の大カテゴリに属し、重複なく大カテゴリを返す', () => {
  assert.equal(majorOfDetail('CONNECT WITH MUSIC !'), 'ポータル');
  assert.equal(majorOfDetail('日常での１コマ'), '1コマ');
  assert.deepEqual(majorsOf(['日常での1コマ']), ['1コマ']);
  assert.equal(majorOfDetail('サイスタ・エピソードゼロ'), 'サイスタ');
  assert.equal(majorOfDetail('その他ストーリー'), 'ストーリー');
  assert.equal(majorOfDetail('未知'), 'Other');
  assert.deepEqual(majorsOf(['サイスタ・メインストーリー', 'サイスタ・イベントストーリー', 'MV']), ['サイスタ', 'MV']);
  assert.deepEqual(detailsOf(['イベントアルバム', 'モバエム・キャンペーン']), ['モバエムイベント', 'ガシャ＆キャンペーン']);
  for (const d of DETAIL_CATEGORIES) assert.ok(MAJOR_CATEGORIES.some((m) => m.name === d.major), d.label);
});

test('詳細カテゴリの色は親の色に近く、明るさだけがずれる', () => {
  assert.equal(shadeHex('#000000', 0.5), '#808080');
  assert.equal(shadeHex('#ffffff', -0.5), '#808080');
  assert.equal(detailColor('MV'), majorColor('MV'));
  assert.equal(detailColor('CONNECT WITH STAGE！'), majorColor('ポータル'));
  assert.notEqual(detailColor('SideMemories'), majorColor('モバエム'));
  assert.match(detailColor('サイスタ・アイドルエピソード'), /^#[0-9a-f]{6}$/);
});

test('有償/無償の並び', () => {
  assert.deepEqual(PAID_ORDER, ['無償', '有償', 'Extra', 'アソビストアプレミアム会員']);
  assert.deepEqual(sortPaidTypes(['アソビストアプレミアム会員', 'Extra', '有償', '無償']), PAID_ORDER);
  assert.deepEqual(sortPaidTypes(['特別', '有償', '無償']), ['無償', '有償', '特別']);
});

test('あらすじは改行を保つ', () => {
  assert.equal(cardSynopsis('一行目  \r\n二行目\n\n\n\n三行目\n'), '一行目\n二行目\n\n三行目');
});

test('関連ページ名は多いとき省略する', () => {
  assert.equal(relatedLabel([]), '');
  assert.equal(relatedLabel(['A']), '（関連：A）');
  assert.equal(relatedLabel(['A', 'B']), '（関連：A、B）');
  assert.equal(relatedLabel(['A', 'B', 'C', 'D']), '（関連：A、B...）');
  assert.equal(relatedLabel(['A', '', 'A', 'B']), '（関連：A、B）');
});

test('キーワード検索の対象に関連シリーズ名と補足ワードを含め、半角カナを全角に揃える', () => {
  const series = new Map([['s1', { name: 'GROWING SIGN@L -FLASH LIGHT-', altNames: ['グローイングシグナル'] }]]);
  assert.deepEqual(seriesSearchWords(['s1', 'none'], series), ['GROWING SIGN@L -FLASH LIGHT-', 'グローイングシグナル']);
  const hay = searchText(['タイトル', ...seriesSearchWords(['s1'], series)]);
  for (const q of ['ｸﾞﾛｰｲﾝｸﾞｼｸﾞﾅﾙ', 'グローイングシグナル', 'ぐろーいんぐしぐなる', 'flash light']) {
    assert.ok(hay.includes(normalizeText(q)), q);
  }
  assert.equal(normalizeText('ｶﾞｼｬ'), normalizeText('ガシャ'));
});

test('ボイス・スチル・アーカイブ収録の すべて/あり/なし', () => {
  assert.equal(matchYesNo(true, ''), true);
  assert.equal(matchYesNo(false, ''), true);
  assert.equal(matchYesNo(true, 'yes'), true);
  assert.equal(matchYesNo(false, 'yes'), false);
  assert.equal(matchYesNo(false, 'no'), true);
  assert.equal(matchYesNo(true, 'no'), false);
  assert.equal(hasStill({ stillCount: 3 }), true);
  assert.equal(hasStill({ stillCount: 0 }), false);
  assert.equal(hasStill({ stillCount: null }), false);
  assert.equal(hasArchive({ sourceId: 'x', archiveMissing: false }), true);
  assert.equal(hasArchive({ sourceId: 'x', archiveMissing: true }), false);
  assert.equal(hasArchive({ sourceId: '', archiveMissing: false }), false);
});

test('詳細ページの開き方: PC はポップアップ、スマホは同じ画面が標準。保存した選択を優先', () => {
  assert.equal(resolveOpenMode(null, true), 'popup');
  assert.equal(resolveOpenMode(null, false), 'same');
  assert.equal(resolveOpenMode('window', false), 'window');
  assert.equal(resolveOpenMode('same', true), 'same');
  assert.equal(resolveOpenMode('bogus', true), 'popup');
});
