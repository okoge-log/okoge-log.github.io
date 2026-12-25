import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { DOCUMENT_DEFAULT_RULES, compareDocuments } from '../src/lib/document-sort.ts';

const characters = JSON.parse(fs.readFileSync(new URL('../src/data/characters.json', import.meta.url), 'utf8'));
const characterNo = new Map(characters.flatMap((c) => (c.no == null ? [] : [[c.name, c.no]])));

const doc = (over) => ({
  id: 'a',
  name: 'x',
  tags: ['背景・設定資料'],
  sortOrder: null,
  category: '',
  characters: [],
  date: '',
  ...over,
});

const ids = (items) =>
  [...items]
    .sort((a, b) => compareDocuments(a, b, DOCUMENT_DEFAULT_RULES, { characterNo }))
    .map((d) => d.id);

test('タグは選択肢にある値の最も前のもの。サイスタは無視する', () => {
  const back = doc({ id: 'back', tags: ['サイスタ', '背景・設定資料'] });
  const item = doc({ id: 'item', tags: ['アイテム'], sortOrder: 1 });
  assert.deepEqual(ids([item, back]), ['back', 'item']);
});

test('Order が空の行はシリーズ・アイドルNo・名前で並ぶ', () => {
  characterNo.set('天ヶ瀬 冬馬', 1);
  characterNo.set('天道 輝', 4);
  const unit = doc({ id: 'unit', category: 'LINK', characters: ['天ヶ瀬 冬馬', '天道 輝'], name: 'LINK画面・Jupiter' });
  const fuyuma = doc({ id: 'fuyuma', category: 'LINK', characters: ['天ヶ瀬 冬馬'], name: 'LINK画面・天ヶ瀬 冬馬' });
  const later = doc({ id: 'later', category: 'LINK', characters: ['天道 輝'], name: 'LINK画面・天道 輝' });
  const noSeries = doc({ id: 'home', characters: ['天ヶ瀬 冬馬'], name: '冬馬の自宅・キッチン' });
  assert.deepEqual(ids([noSeries, later, fuyuma, unit]), ['unit', 'fuyuma', 'later', 'home']);
});

test('同梱データの先頭は Notion ビューと同じ', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../src/data/documents.json', import.meta.url), 'utf8'));
  const docs = raw.map((d) => ({
    id: d.id,
    name: d.name,
    tags: d.tags ?? [],
    sortOrder: typeof d.order === 'number' ? d.order : null,
    category: d.category ?? '',
    characters: d.characters ?? [],
    date: d.date ?? '',
  }));
  docs.sort((a, b) => compareDocuments(a, b, DOCUMENT_DEFAULT_RULES, { characterNo }));
  assert.equal(docs[0].name, 'LINK画面・Jupiter');
  assert.equal(docs[1].name, 'LINK画面・天ヶ瀬 冬馬');
  assert.ok(docs.findIndex((d) => d.name === 'ゴーゴーゼリー') > docs.findIndex((d) => d.name === '高校の校舎前'));
});
