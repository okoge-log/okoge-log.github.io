import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { commitManualRecord, deleteManualRecord, lightVariationState, listRecordOptions, overlayManual, planManualRecord, relinkMusic } from '../scripts/lib/manual-records.mjs';

const characters = [{ name: '天道 輝', units: ['315 STARS'] }, { name: '桜庭 薫', units: ['315 STARS'] }];
const units = [{ name: '315 STARS' }];

function ctx(extra = {}) {
  return {
    characters,
    units,
    charNames: new Set(characters.map((row) => row.name)),
    unitNames: new Set(units.map((row) => row.name)),
    unitsOf: new Map(characters.map((row) => [row.name, row.units])),
    series: [{ id: 'bbbbbbbbbbbb', name: '既存シリーズ' }],
    costumeTypes: [{ id: 'cccccccccccc', name: '私服' }],
    costumes: [],
    cards: [{ id: 'dddddddddddd', name: 'カード', costumeIds: [] }],
    documents: [],
    lights: [{ id: 'eeeeeeeeeeee', name: '親ライト' }],
    lightItems: [{ id: 'eeeeeeeeeeee-01', seriesId: 'eeeeeeeeeeee', label: '既存' }],
    songs: [],
    albums: [{ id: 'ffffffffffff', name: 'アルバム', songIds: [] }],
    creators: [{ id: '111111111111', name: '作曲家', counts: { composer: 0, lyricist: 0, arranger: 0, songs: 0 } }],
    ...extra,
  };
}

test('非公開は published false で残り、公開に戻すとキーを消す', () => {
  const hidden = planManualRecord('document', { name: '下書き資料', published: 'false' }, ctx());
  assert.equal(hidden.ok, true);
  assert.equal(hidden.record.published, false);
  const shown = planManualRecord(
    'document',
    { id: hidden.record.id, name: '下書き資料', published: 'true' },
    ctx({ documents: [hidden.record] }),
  );
  assert.equal(shown.ok, true);
  assert.equal(shown.updated, true);
  assert.equal(shown.record.published, undefined);
});

test('衣装はキャラクターのユニットを埋め、カードと両方向に結ぶ', () => {
  const data = ctx();
  const plan = planManualRecord('costume', {
    name: '新しい私服',
    character: '天道 輝',
    typeId: '私服',
    seriesIds: ['既存シリーズ'],
    cardIds: ['dddddddddddd'],
    publicImages: '1 costumes/a.webp',
  }, data);
  assert.equal(plan.ok, true);
  assert.match(plan.id, /^[0-9a-f]{12}$/);
  assert.deepEqual(plan.record.units, ['315 STARS']);
  assert.deepEqual(plan.record.seriesNames, ['既存シリーズ']);
  assert.equal(plan.record.publicImages['1'], 'costumes/a.webp');
  assert.deepEqual(data.cards[0].costumeIds, [plan.id]);
});

test('個人用画像パスと未知のキャラクターは保存しない', () => {
  const plan = planManualRecord('document', {
    name: '資料',
    characters: ['いない人'],
    publicImages: '1 private/secret.webp',
    date: '2026/1/1',
  }, ctx());
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((error) => error.includes('いない人')));
  assert.ok(plan.errors.some((error) => error.includes('個人用')));
  assert.ok(plan.errors.some((error) => error.includes('YYYY-MM-DD')));
});

test('ライトのバリエーションは親の連番になり、ドライバー不要を残す', () => {
  const plan = planManualRecord('lightItem', {
    seriesId: '親ライト',
    label: '天道 輝',
    characters: ['天道 輝'],
    variantType: 'アイドル',
    needsDriver: 'no',
    color: 'FE2334',
  }, ctx());
  assert.equal(plan.ok, true);
  assert.equal(plan.id, 'eeeeeeeeeeee-02');
  assert.equal(plan.record.needsDriver, false);
  assert.equal(plan.record.color, '#fe2334');
  assert.deepEqual(plan.record.units, ['315 STARS']);
});

test('同じ id の手動編集は取り込み結果を上書きし、無い id は追加する', () => {
  const rows = [{ id: 'aaaaaaaaaaaa', name: 'シート' }];
  const counts = overlayManual(rows, 'documents', {
    documents: [
      { id: 'aaaaaaaaaaaa', name: '手元' },
      { id: 'bbbbbbbbbbbb', name: '追加' },
    ],
  });
  assert.deepEqual(counts, { added: 1, replaced: 1, removed: 0 });
  assert.equal(rows[0].name, '手元');
  assert.equal(rows[1].name, '追加');
});

test('楽曲をアルバムと両方向に結び、担当数を数える', () => {
  const songs = [];
  const albums = [{ id: 'ffffffffffff', name: 'アルバム', songIds: [] }];
  const creators = [{ id: '111111111111', name: '作曲家', counts: { composer: 0, lyricist: 0, arranger: 0, songs: 0 } }];
  const plan = planManualRecord('song', {
    name: '新しい曲',
    albumIds: ['アルバム'],
    characters: ['天道 輝'],
    composerIds: ['作曲家'],
  }, ctx({ songs, albums, creators }));
  assert.equal(plan.ok, true);
  assert.equal(plan.record.solo, true);
  assert.deepEqual(albums[0].songIds, [plan.id]);
  songs.push(plan.record);
  relinkMusic(songs, albums, creators);
  assert.equal(creators[0].counts.composer, 1);
  assert.equal(creators[0].counts.songs, 1);
});

test('呼称の保存は call-table.json だけを書き、手動編集ファイルは作らない', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-call-'));
  const dataDir = path.join(root, 'data');
  await fs.mkdir(dataDir);
  await fs.writeFile(
    path.join(dataDir, 'call-table.json'),
    JSON.stringify({ brands: [], units: [], characters: [{ id: 'C0001', name: 'ユウ' }], items: [] }),
  );
  const result = await commitManualRecord(
    { kind: 'call', callName: '自分', callerId: 'C0001', targetId: 'C0001' },
    { dataDir, manualFile: path.join(root, 'manual-additions.json') },
  );
  assert.equal(result.ok, true);
  assert.equal(result.id, 'R00001');
  const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'call-table.json'), 'utf8'));
  assert.equal(saved.items[0].caller, 'ユウ');
  assert.equal(saved.items[0].isSelf, true);
  await assert.rejects(fs.readFile(path.join(root, 'manual-additions.json'), 'utf8'));
});

test('呼称は続きの R 番号を付け、呼ぶ人の名前を埋める', () => {
  const plan = planManualRecord(
    'call',
    { callName: 'ミオっち', callerId: 'C0001', targetId: 'ミオ', firstPerson: '俺' },
    {
      callTable: {
        brands: [],
        units: [],
        characters: [
          { id: 'C0001', name: 'ユウ' },
          { id: 'C0002', name: 'ミオ' },
        ],
        items: [{ id: 'R00001', callerId: 'C0001', caller: 'ユウ', targetId: 'C0002', target: 'ミオ', callName: 'ミオ' }],
      },
      charNames: new Set(),
      unitNames: new Set(),
      unitsOf: new Map(),
    },
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.id, 'R00002');
  assert.equal(plan.record.caller, 'ユウ');
  assert.equal(plan.record.target, 'ミオ');
  assert.equal(plan.record.firstPerson, '俺');
  assert.equal(plan.href, '/call-table/');
});

test('呼ばれる側が無い呼称は保存しない', () => {
  const plan = planManualRecord(
    'call',
    { callName: 'みんな', callerId: 'C0001' },
    {
      callTable: { brands: [], units: [], characters: [{ id: 'C0001', name: 'ユウ' }], items: [] },
      charNames: new Set(),
      unitNames: new Set(),
      unitsOf: new Map(),
    },
  );
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((error) => error.includes('グループ名')));
});

test('commit は既存行を更新し、手動編集ファイルに残す', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-record-'));
  await fs.writeFile(path.join(dir, 'documents.json'), '[{"id":"aaaaaaaaaaaa","name":"古い資料","category":"称号"}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), `${JSON.stringify(characters)}\n`);
  await fs.writeFile(path.join(dir, 'units.json'), `${JSON.stringify(units)}\n`);
  await fs.writeFile(path.join(dir, 'series.json'), '[{"id":"bbbbbbbbbbbb","name":"既存シリーズ"}]\n');
  const saved = await commitManualRecord({
    kind: 'document',
    id: 'aaaaaaaaaaaa',
    name: '新しい資料',
    category: 'LINK',
    characters: ['天道 輝'],
    seriesIds: ['bbbbbbbbbbbb'],
  }, { dataDir: dir });
  assert.equal(saved.ok, true);
  assert.equal(saved.updated, true);
  const documents = JSON.parse(await fs.readFile(path.join(dir, 'documents.json'), 'utf8'));
  const manual = JSON.parse(await fs.readFile(path.join(dir, 'manual-additions.json'), 'utf8'));
  assert.equal(documents.length, 1);
  assert.equal(documents[0].name, '新しい資料');
  assert.deepEqual(documents[0].units, ['315 STARS']);
  assert.equal(manual.documents[0].id, 'aaaaaaaaaaaa');
});

test('好き苦手はキャラクター・カテゴリ・備考を1行にする', () => {
  const base = ctx({
    characters: [
      { id: '1', name: '天道 輝', units: ['315 STARS'] },
      { id: '2', name: '桜庭 薫', units: ['315 STARS'] },
    ],
    preferences: [{ id: 'bbbbbbbbbbbb', character: '桜庭 薫', category: '好きな食べ物', name: 'カレー' }],
  });
  const plan = planManualRecord(
    'preference',
    { character: '天道 輝', category: '好きな食べ物', name: 'カレー', note: 'カード台詞', order: '4' },
    base,
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.record.characterId, '1');
  assert.equal(plan.record.character, '天道 輝');
  assert.equal(plan.record.category, '好きな食べ物');
  assert.equal(plan.record.note, 'カード台詞');
  assert.equal(plan.record.order, 4);
  assert.equal(plan.warnings.length, 0);
  assert.equal(plan.href, '/characters/1/');

  const held = planManualRecord(
    'preference',
    { character: '天道 輝', category: '苦手なもの・こと', name: '早起き', status: '保留' },
    base,
  );
  assert.equal(held.ok, true);
  assert.equal(held.record.status, '保留');

  const bad = planManualRecord('preference', { character: '天道 輝', category: 'その他', name: '不明' }, base);
  assert.equal(bad.ok, false);
});

test('削除印は取り込み結果から同じ id を外す', () => {
  const rows = [
    { id: 'aaaaaaaaaaaa', name: '残す' },
    { id: 'bbbbbbbbbbbb', name: '消す' },
  ];
  const counts = overlayManual(rows, 'lights', {
    lights: [{ id: 'bbbbbbbbbbbb', deleted: true }],
  });
  assert.equal(counts.removed, 1);
  assert.deepEqual(rows.map((row) => row.id), ['aaaaaaaaaaaa']);
});

test('コンサートライトの削除は個別ライトも外し、削除印を残す', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-light-delete-'));
  await fs.writeFile(path.join(dir, 'lights.json'), '[{"id":"aaaaaaaaaaaa","name":"親ライト"}]\n');
  await fs.writeFile(path.join(dir, 'light-items.json'), '[{"id":"aaaaaaaaaaaa-01","seriesId":"aaaaaaaaaaaa","label":"個人"},{"id":"bbbbbbbbbbbb-01","seriesId":"bbbbbbbbbbbb","label":"残す"}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'units.json'), '[]\n');
  const result = await deleteManualRecord('light', 'aaaaaaaaaaaa', { dataDir: dir });
  assert.equal(result.ok, true);
  const lights = JSON.parse(await fs.readFile(path.join(dir, 'lights.json'), 'utf8'));
  const items = JSON.parse(await fs.readFile(path.join(dir, 'light-items.json'), 'utf8'));
  const manual = JSON.parse(await fs.readFile(path.join(dir, 'manual-additions.json'), 'utf8'));
  assert.deepEqual(lights, []);
  assert.deepEqual(items.map((row) => row.id), ['bbbbbbbbbbbb-01']);
  assert.deepEqual(manual.lights, [{ id: 'aaaaaaaaaaaa', deleted: true }]);
  assert.deepEqual(manual.lightItems, [{ id: 'aaaaaaaaaaaa-01', deleted: true }]);
});

test('編集画面のキャラクターとユニットは No 順', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-people-order-'));
  await fs.writeFile(path.join(dir, 'units.json'), '[{"id":"2","no":2,"name":"DRAMATIC STARS","reading":"ドラマチックスターズ"},{"id":"1","no":1,"name":"Jupiter","reading":"ジュピター"}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[{"id":"4","no":4,"name":"天道 輝","reading":"てんどう あきら"},{"id":"1","no":1,"name":"天ヶ瀬 冬馬","reading":"あまがせ とうま"}]\n');
  await fs.writeFile(path.join(dir, 'albums.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'songs.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'music-creators.json'), '[]\n');
  const listed = await listRecordOptions('album', { dataDir: dir });
  const units = listed.fields.find((field) => field.key === 'units');
  const characters = listed.fields.find((field) => field.key === 'characters');
  assert.equal(units.picker, true);
  assert.equal(characters.picker, true);
  assert.deepEqual(units.options.map((row) => row.value), ['Jupiter', 'DRAMATIC STARS']);
  assert.deepEqual(characters.options.map((row) => row.value), ['天ヶ瀬 冬馬', '天道 輝']);
});

test('ライト個別のボタンはユニット番号、アイドル番号の順', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-light-order-'));
  await fs.writeFile(path.join(dir, 'units.json'), '[{"id":"2","no":2,"name":"DRAMATIC STARS"},{"id":"1","no":1,"name":"Jupiter"}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[{"id":"4","no":4,"name":"天道 輝"},{"id":"1","no":1,"name":"天ヶ瀬 冬馬"}]\n');
  await fs.writeFile(path.join(dir, 'lights.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'light-items.json'), '[]\n');
  const listed = await listRecordOptions('lightItem', { dataDir: dir });
  const units = listed.fields.find((field) => field.key === 'units');
  const characters = listed.fields.find((field) => field.key === 'characters');
  assert.deepEqual(units.options.map((row) => row.value || row), ['Jupiter', 'DRAMATIC STARS']);
  assert.deepEqual(characters.options.map((row) => row.value || row), ['天ヶ瀬 冬馬', '天道 輝']);
});

test('コンサートライトの保存は押したバリエーションだけ残す', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-light-variations-'));
  await fs.writeFile(path.join(dir, 'units.json'), '[{"id":"1","no":1,"name":"Jupiter"}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[{"id":"1","no":1,"name":"天ヶ瀬 冬馬"},{"id":"4","no":4,"name":"天道 輝"}]\n');
  await fs.writeFile(path.join(dir, 'colors.json'), '[{"name":"Jupiter","kind":"ユニット","hex":"#44db43","order":1},{"name":"天道 輝","kind":"個人","hex":"#fd2117","order":4},{"name":"フィジカル","kind":"属性","hex":"#e21b18","order":0},{"name":"Red","kind":"その他","hex":"#ff1e32","order":0},{"name":"Pink","kind":"その他","hex":"#ff4d9e","order":1}]\n');
  await fs.writeFile(path.join(dir, 'lights.json'), '[{"id":"aaaaaaaaaaaa","name":"親ライト"}]\n');
  await fs.writeFile(
    path.join(dir, 'light-items.json'),
    '[{"id":"aaaaaaaaaaaa-01","seriesId":"aaaaaaaaaaaa","label":"Jupiter","variantType":"ユニット","units":["Jupiter"],"characters":[],"attribute":"","color":"#111111","order":1},{"id":"aaaaaaaaaaaa-02","seriesId":"aaaaaaaaaaaa","label":"天ヶ瀬 冬馬","variantType":"アイドル","units":[],"characters":["天ヶ瀬 冬馬"],"attribute":"","color":"#fe2334","order":2},{"id":"aaaaaaaaaaaa-03","seriesId":"aaaaaaaaaaaa","label":"まとめ","variantType":"ユニット","units":["Jupiter","DRAMATIC STARS"],"characters":[],"attribute":"","colors":["#44db43","#ffa90b"],"order":3}]\n',
  );
  const result = await commitManualRecord(
    {
      kind: 'light',
      id: 'aaaaaaaaaaaa',
      name: '親ライト',
      variations: ['ユニット\tJupiter', 'アイドル\t天道 輝', 'keep:aaaaaaaaaaaa-03'],
    },
    { dataDir: dir },
  );
  assert.equal(result.ok, true);
  const items = JSON.parse(await fs.readFile(path.join(dir, 'light-items.json'), 'utf8'));
  const byLabel = Object.fromEntries(items.map((row) => [row.label, row]));
  assert.equal(byLabel.Jupiter.color, '#111111');
  assert.equal(byLabel['天道 輝'].color, '#fd2117');
  assert.equal(byLabel['天道 輝'].variantType, 'アイドル');
  assert.equal(byLabel['天ヶ瀬 冬馬'], undefined);
  assert.deepEqual(byLabel['まとめ'].colors, ['#44db43', '#ffa90b']);
  const manual = JSON.parse(await fs.readFile(path.join(dir, 'manual-additions.json'), 'utf8'));
  assert.equal(manual.lightItems.some((row) => row.id === 'aaaaaaaaaaaa-02' && row.deleted === true), true);
  const listed = await listRecordOptions('light', { dataDir: dir });
  assert.deepEqual(listed.variationCatalog.units.map((row) => row.name), ['Jupiter']);
  assert.equal(listed.variationCatalog.attributes[0].name, 'フィジカル');
  assert.deepEqual(listed.variationCatalog.named.map((row) => row.name), ['Red', 'Pink']);
});

test('ライトの関連シリーズを保存できる', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-light-series-'));
  await fs.writeFile(path.join(dir, 'characters.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'units.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'series.json'), '[{"id":"bbbbbbbbbbbb","name":"既存シリーズ"}]\n');
  await fs.writeFile(path.join(dir, 'lights.json'), '[{"id":"aaaaaaaaaaaa","name":"親ライト","event":"既存シリーズ"}]\n');
  await fs.writeFile(path.join(dir, 'light-items.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'colors.json'), '[]\n');
  const listed = await listRecordOptions('light', { dataDir: dir });
  assert.equal(listed.fields.some((field) => field.key === 'seriesIds' && field.label === '関連シリーズ'), true);
  const saved = await commitManualRecord(
    { kind: 'light', id: 'aaaaaaaaaaaa', name: '親ライト', event: '既存シリーズ', seriesIds: ['bbbbbbbbbbbb'] },
    { dataDir: dir },
  );
  assert.equal(saved.ok, true);
  const lights = JSON.parse(await fs.readFile(path.join(dir, 'lights.json'), 'utf8'));
  assert.deepEqual(lights[0].seriesIds, ['bbbbbbbbbbbb']);
});

test('カラー対応表を保存でき、その色をライトのバリエーションにできる', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-color-edit-'));
  await fs.writeFile(path.join(dir, 'units.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'colors.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'lights.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'light-items.json'), '[]\n');
  const saved = await commitManualRecord({ kind: 'color', name: 'Red', colorKind: 'その他', hex: 'FF1E32', order: 0 }, { dataDir: dir });
  assert.equal(saved.ok, true);
  const colors = JSON.parse(await fs.readFile(path.join(dir, 'colors.json'), 'utf8'));
  assert.equal(colors[0].kind, 'その他');
  assert.equal(colors[0].hex, '#ff1e32');
  assert.equal(colors[0].order, 0);
  const light = await commitManualRecord({ kind: 'light', name: '色ライト', variations: ['その他\tRed'] }, { dataDir: dir });
  assert.equal(light.ok, true);
  const items = JSON.parse(await fs.readFile(path.join(dir, 'light-items.json'), 'utf8'));
  assert.equal(items[0].label, 'Red');
  assert.equal(items[0].variantType, 'その他');
  assert.equal(items[0].color, '#ff1e32');
});

test('マルチカラーライトのバリエーションは1行にまとまる', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-multi-bundle-'));
  await fs.writeFile(path.join(dir, 'units.json'), '[{"id":"1","no":1,"name":"Jupiter"},{"id":"2","no":2,"name":"DRAMATIC STARS"}]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[]\n');
  const named = ['Red', 'Pink', 'Orange', 'Lemon', 'Lime', 'Light Green', 'Ice Blue', 'Blue', 'Violet', 'White'];
  const hexes = ['#ff1e32', '#ff4d9e', '#ff7a00', '#fff02a', '#9eff1a', '#1aff6e', '#2ee6ff', '#1a5cff', '#9b30ff', '#f2f7ff'];
  const colors = [
    { name: 'Jupiter', kind: 'ユニット', hex: '#44db43', order: 1 },
    { name: 'DRAMATIC STARS', kind: 'ユニット', hex: '#ffa90b', order: 2 },
    ...named.map((name, order) => ({ name, kind: 'その他', hex: hexes[order], order })),
  ];
  await fs.writeFile(path.join(dir, 'colors.json'), `${JSON.stringify(colors)}\n`);
  await fs.writeFile(path.join(dir, 'lights.json'), '[{"id":"aaaaaaaaaaaa","name":"マルチ","kinds":["マルチカラーライト"]}]\n');
  await fs.writeFile(path.join(dir, 'light-items.json'), '[]\n');
  const saved = await commitManualRecord(
    {
      kind: 'light',
      id: 'aaaaaaaaaaaa',
      name: 'マルチ',
      kinds: ['マルチカラーライト'],
      variations: named.map((name) => `その他\t${name}`),
    },
    { dataDir: dir },
  );
  assert.equal(saved.ok, true);
  assert.equal(saved.warnings.includes('バリエーションを1行にまとめます'), true);
  const items = JSON.parse(await fs.readFile(path.join(dir, 'light-items.json'), 'utf8'));
  assert.equal(items.length, 1);
  assert.equal(items[0].label, 'Red ほか9');
  assert.equal(items[0].variantType, 'その他');
  assert.deepEqual(items[0].colors, hexes);
  const state = lightVariationState('aaaaaaaaaaaa', {
    colors,
    units: [{ id: '1', no: 1, name: 'Jupiter' }, { id: '2', no: 2, name: 'DRAMATIC STARS' }],
    characters: [],
    lightItems: items,
  });
  assert.deepEqual(state.selected, named.map((name) => `その他\t${name}`));
  assert.deepEqual(state.extras, []);
  const units = await commitManualRecord(
    {
      kind: 'light',
      id: 'aaaaaaaaaaaa',
      name: 'マルチ',
      kinds: ['マルチカラーライト'],
      variations: ['ユニット\tJupiter', 'ユニット\tDRAMATIC STARS'],
    },
    { dataDir: dir },
  );
  assert.equal(units.ok, true);
  const bundled = JSON.parse(await fs.readFile(path.join(dir, 'light-items.json'), 'utf8'));
  assert.equal(bundled.length, 1);
  assert.equal(bundled[0].id, items[0].id);
  assert.equal(bundled[0].label, 'Jupiter、DRAMATIC STARS');
  assert.equal(bundled[0].variantType, 'ユニット');
  assert.deepEqual(bundled[0].units, ['Jupiter', 'DRAMATIC STARS']);
  assert.deepEqual(bundled[0].colors, ['#44db43', '#ffa90b']);
});

test('呼称キャラはタイプ候補を返し、好き＆嫌いは持たない', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-call-character-'));
  await fs.writeFile(path.join(dir, 'units.json'), '[]\n');
  await fs.writeFile(path.join(dir, 'characters.json'), '[{"id":"1","name":"天道 輝"}]\n');
  await fs.writeFile(
    path.join(dir, 'call-table.json'),
    JSON.stringify({
      brands: [],
      units: [],
      characters: [
        { id: 'C0001', name: '天道 輝', type: 'アイドル', likes: 'カレー' },
        { id: 'C0002', name: '関係者', type: '親族・関係者' },
      ],
      items: [],
    }),
  );
  await fs.writeFile(path.join(dir, 'preferences.json'), '[{"id":"bbbbbbbbbbbb","character":"天道 輝","category":"好きな食べ物","name":"カレー"}]\n');
  const listed = await listRecordOptions('callCharacter', { dataDir: dir });
  assert.equal(listed.fields.some((field) => field.key === 'preferences'), false);
  assert.equal(listed.fields.some((field) => field.key === 'type'), true);
  assert.deepEqual(listed.typeChoices.slice(0, 5), ['アイドル', 'プロデューサー', '社長', '事務員', 'マスコット']);
  assert.equal(listed.typeChoices.includes('親族・関係者'), true);
  const character = await listRecordOptions('character', { dataDir: dir });
  assert.equal(character.fields.some((field) => field.key === 'preferences'), true);
  const saved = await commitManualRecord(
    { kind: 'callCharacter', id: 'C0001', name: '天道 輝', type: 'アイドル' },
    { dataDir: dir },
  );
  assert.equal(saved.ok, true);
  const table = JSON.parse(await fs.readFile(path.join(dir, 'call-table.json'), 'utf8'));
  assert.equal(table.characters[0].likes, 'カレー');
  const preferences = JSON.parse(await fs.readFile(path.join(dir, 'preferences.json'), 'utf8'));
  assert.equal(preferences[0].name, 'カレー');
});
