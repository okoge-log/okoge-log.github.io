import assert from 'node:assert/strict';
import test from 'node:test';
import { brandOfFolder, matchIcon, parseIconName } from '../scripts/link-call-icons.mjs';
import { thumbPath, prepareCharacterWrite } from '../scripts/lib/call-table-data.mjs';
import { nextCallIcon, syncCallThumbnail } from '../scripts/lib/thumbnails.mjs';

test('アイコンのフォルダ名とファイル名からブランド・No・ローマ字を読む', () => {
  assert.equal(brandOfFolder('アイドルマスター'.normalize('NFD')).slug, '765');
  assert.equal(brandOfFolder('シャイニーカラーズ').brandId, 'B05');
  assert.equal(brandOfFolder('学園アイドルマスター').slug, 'gakuen');
  assert.equal(brandOfFolder('unknown'), null);
  assert.deepEqual(parseIconName('icon_01_haruka.png'), { no: 1, romaji: 'haruka' });
  assert.equal(parseIconName('IMG_6403.PNG'), null);
});

test('同じブランドの下の名前ローマ字でキャラを選ぶ', () => {
  const characters = [
    { id: 'C0479', name: '葛城 リーリヤ', romaji: 'Katsuragi Lilja', no: 4, brandIds: ['B06'] },
    { id: 'C0001', name: '別人', romaji: 'LILJA X', no: 5, brandIds: ['B02'] },
  ];
  assert.equal(matchIcon({ brandId: 'B06', no: 6, romaji: 'liliya' }, characters).character.id, 'C0479');
  assert.equal(matchIcon({ brandId: 'B05', no: 1, romaji: 'mano' }, characters).character, null);
});

test('キャラ編集のサムネイルは共通アイコンの場所へ対応し、関連キャラは名前でも指定できる', () => {
  assert.equal(thumbPath('/images/icons/01.webp'), 'sidem/1.webp');
  assert.equal(thumbPath('/images/icons/gakuen/06.webp'), 'gakuen/6.webp');
  assert.deepEqual(nextCallIcon('sidem', { current: 'sidem/1.webp', no: 1, used: [] }), { thumb: 'sidem/1.webp', web: '/images/icons/01.webp' });
  assert.deepEqual(nextCallIcon('gakuen', { current: '', no: 0, used: ['gakuen/1.webp'] }), { thumb: 'gakuen/2.webp', web: '/images/icons/gakuen/02.webp' });
  assert.deepEqual(syncCallThumbnail({ 旧: '/images/icons/01.webp' }, { previousName: '旧', name: '新', thumb: 'gakuen/2.webp' }), { 新: '/images/icons/gakuen/02.webp' });
  assert.deepEqual(syncCallThumbnail({ 新: '/images/icons/gakuen/02.webp' }, { previousName: '新', name: '新', thumb: '' }), {});
  const masters = {
    brands: [{ id: 'B01', name: 'アイドルマスター' }],
    units: [],
    characters: [
      { id: 'C0001', name: '天海 春香', brandIds: ['B01'], unitIds: [] },
      { id: 'C0002', name: '如月 千早', brandIds: ['B01'], unitIds: [] },
    ],
    items: [],
  };
  const saved = prepareCharacterWrite({ id: 'C0001', name: '天海 春香', brandIds: ['B01'], relatedIds: '如月 千早', thumb: '/images/icons/765/01.webp' }, masters);
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.character.relatedIds, ['C0002']);
  assert.equal(saved.character.thumb, '765/1.webp');
});
