import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../gas/call-table-admin/src/', import.meta.url);
const context = {};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(new URL('Common.gs', root), 'utf8') +
    '\n' +
    fs.readFileSync(new URL('Entry.gs', root), 'utf8'),
  context
);
const { C, U, A, planEntry_, nextSerialId_ } = vm.runInContext(
  '({ C: CT_ADMIN_CHAR_COLS, U: CT_ADMIN_UNIT_COLS, A: CT_ADMIN_ADDR_COLS, planEntry_, nextSerialId_ })',
  context
);

function baseCtx(extra) {
  return Object.assign(
    {
      characterHeaders: [C.ID, C.NAME, C.NO, C.AGE, C.AGE_LABEL, C.TYPE, C.READING, C.BRAND_IDS, C.UNIT_IDS, C.THUMB_FILE],
      unitHeaders: [U.ID, U.NAME, U.YOMI, U.BRAND_ID, U.COLOR, U.NO],
      callHeaders: [A.ID, A.NAME, A.MAIN_CHAR_ID, A.TARGET_CHAR_ID, A.TARGET_GROUP, A.CALL_NAME, A.PRIORITY, A.NOTE, A.PUBLIC, A.CALL_PATTERN, A.HONORIFIC_PATTERN, A.FIRST_PERSON_PATTERN],
      characters: [
        { id: 'C0001', name: '天ヶ瀬 冬馬', brandIds: ['B01'], unitIds: ['U01'], type: 'アイドル' },
        { id: 'C0009', name: '御手洗 翔太', brandIds: ['B01'], unitIds: ['U01'], type: 'アイドル' },
      ],
      brands: [{ id: 'B01', name: 'SideM' }],
      brandIds: ['B01'],
      units: [{ id: 'U01', name: 'Jupiter', brandIds: ['B01'] }],
      unitIds: ['U01'],
      callIds: ['R00001', 'R00041'],
      callKeys: { 'C0001\nP:C0001\n俺': 'R00001' },
      patterns: { call: [], honorific: [], firstPerson: [] },
      groupNames: [],
    },
    extra || {}
  );
}

assert.equal(nextSerialId_(['C0001', 'C0009'], 'C', 4), 'C0010');
assert.equal(nextSerialId_(['U01', 'U99'], 'U', 2), 'U100');
assert.equal(nextSerialId_([], 'R', 5), 'R00001');

const character = planEntry_(
  {
    kind: 'character',
    name: '新しい 人',
    reading: 'あたらしい ひと',
    no: '55',
    age: '18',
    type: 'アイドル',
    brandIds: ['B01'],
    unitIds: ['U01'],
    thumb: 'sidem/55.webp',
  },
  baseCtx()
);
assert.equal(character.rows[0][C.ID], 'C0010');
assert.equal(character.rows[0][C.NAME], '新しい 人');
assert.equal(character.rows[0][C.BRAND_IDS], 'B01');
assert.equal(character.rows[0][C.THUMB_FILE], 'sidem/55.webp');
assert.equal(character.view.count, 1);

assert.throws(() => planEntry_({ kind: 'character', name: '天ヶ瀬 冬馬' }, baseCtx()), /同じ名前/);
assert.throws(() => planEntry_({ kind: 'character', name: '誰か', brandIds: ['B99'] }, baseCtx()), /ブランドが見つかりません/);
assert.throws(() => planEntry_({ kind: 'character', name: '誰か', thumb: 'https://example.com/a.webp' }, baseCtx()), /サムネイル/);

const noReading = planEntry_(
  { kind: 'character', name: '読み無し', reading: 'よみ' },
  baseCtx({ characterHeaders: [C.ID, C.NAME] })
);
assert.equal(noReading.rows[0][C.READING], 'よみ');
assert.equal(noReading.ensureHeaders.join(','), [C.READING, C.RELATED, C.NOTE, C.ROMAJI, C.ATTRIBUTE, C.BLOOD_TYPE, C.HANDEDNESS, C.BIRTH_MONTH, C.BIRTH_DAY, C.HEIGHT, C.WEIGHT, C.BUST, C.HIP, C.WAIST, C.BIRTHPLACE, C.HOBBY].join(','));
assert.equal(noReading.rows[0][C.NOTE], '');

const linked = planEntry_(
  { kind: 'character', name: '新しい 人', relatedIds: ['C0009', 'C0001'] },
  baseCtx()
);
const noted = planEntry_({ kind: 'character', name: '備考付き', note: 'プロフィールメモ' }, baseCtx());
assert.equal(noted.rows[0][C.NOTE], 'プロフィールメモ');
assert.match(noted.view.lines.join('\n'), /備考 プロフィールメモ/);

const updated = planEntry_(
  {
    kind: 'characterUpdate',
    id: 'C0001',
    name: '天ヶ瀬 冬馬',
    reading: 'あまがせ とうま',
    age: '17',
    brandIds: ['B01'],
    unitIds: ['U01'],
    relatedIds: ['C0009'],
    note: '呼称表の備考',
    romaji: 'Touma Amagase',
    attribute: 'フィジカル',
    bloodType: 'B',
    handedness: '右',
    birthMonth: '3',
    birthDay: '3',
    height: '175',
    weight: '63',
    bust: '88',
    hip: '89',
    waist: '70',
    birthplace: '神奈川',
    hobby: 'サッカー',
  },
  baseCtx({ characters: [
    { id: 'C0001', name: '天ヶ瀬 冬馬', brandIds: ['B01'], unitIds: ['U01'], relatedIds: ['C0009', 'C0008'] },
    { id: 'C0009', name: '御手洗 翔太', brandIds: ['B01'], unitIds: ['U01'], relatedIds: ['C0001'] },
    { id: 'C0008', name: '伊集院 北斗', brandIds: ['B01'], unitIds: [], relatedIds: ['C0001'] },
  ] })
);
assert.equal(updated.rows.length, 0);
assert.equal(updated.notePatch.id, 'C0001');
assert.equal(updated.notePatch.fields[C.NAME], '天ヶ瀬 冬馬');
assert.equal(updated.notePatch.fields[C.NOTE], '呼称表の備考');
assert.equal(updated.notePatch.fields[C.ROMAJI], 'Touma Amagase');
assert.equal(updated.notePatch.fields[C.BLOOD_TYPE], 'B');
assert.equal(updated.notePatch.fields[C.BIRTH_MONTH], 3);
assert.equal(updated.notePatch.fields[C.BIRTH_DAY], 3);
assert.equal(updated.notePatch.fields[C.HEIGHT], 175);
assert.equal(updated.notePatch.fields[C.BUST], 88);
assert.equal(updated.notePatch.fields[C.HIP], 89);
assert.equal(updated.notePatch.fields[C.WAIST], 70);
assert.equal(updated.notePatch.fields[C.HOBBY], 'サッカー');
assert.throws(() => planEntry_({ kind: 'characterUpdate', id: 'C0001', name: '天ヶ瀬 冬馬', birthMonth: '13' }, baseCtx()), /誕生日（月）/);
assert.equal(updated.notePatch.fields[C.RELATED], 'C0009');
assert.equal(updated.characterPatches.map((patch) => patch.id + ':' + patch.relatedIds).join('|'), 'C0008:');
assert.throws(() => planEntry_({ kind: 'characterUpdate', id: 'C0001', name: '御手洗 翔太' }, baseCtx()), /同じ名前/);
assert.throws(() => planEntry_({ kind: 'characterUpdate', id: 'C9999', name: '誰か' }, baseCtx()), /見つかりません/);

const charNote = planEntry_({ kind: 'characterNote', id: 'C0001', note: '更新メモ' }, baseCtx());
assert.equal(charNote.rows.length, 0);
assert.equal(charNote.notePatch.id, 'C0001');
assert.equal(charNote.notePatch.fields[C.NOTE], '更新メモ');
assert.equal(charNote.ensureHeaders.join(','), C.NOTE);
assert.throws(() => planEntry_({ kind: 'characterNote', id: 'C9999', note: 'x' }, baseCtx()), /見つかりません/);

assert.equal(linked.rows[0][C.RELATED], 'C0009,C0001');
assert.equal(
  linked.characterPatches.map((patch) => patch.id + ':' + patch.relatedIds).join('|'),
  'C0009:C0010|C0001:C0010'
);

const unit = planEntry_(
  { kind: 'unit', name: '新ユニット', yomi: 'しんゆにっと', brandId: 'B01', color: '#4A7FE0', no: '3' },
  baseCtx()
);
assert.equal(unit.rows[0][U.ID], 'U02');
assert.equal(unit.rows[0][U.COLOR], '#4a7fe0');
assert.equal(unit.rows[0][U.BRAND_ID], 'B01');
assert.equal(unit.rows[0][U.YOMI], 'しんゆにっと');
assert.equal(unit.rows[0][U.NOTE], '');

const unitNote = planEntry_({ kind: 'unitNote', id: 'U01', note: '' }, baseCtx());
assert.equal(unitNote.notePatch.fields[U.NOTE], '');
assert.match(unitNote.view.lines.join('\n'), /Jupiter/);

const unitMembers = planEntry_(
  { kind: 'unit', name: '新ユニット2', brandId: 'B01', memberIds: ['C0009', 'C0001'] },
  baseCtx()
);
assert.equal(unitMembers.rows[0][U.MEMBERS], 'C0009,C0001');
assert.equal(
  unitMembers.characterPatches.map((patch) => patch.unitIds).join('|'),
  'U01,U02|U01,U02'
);
assert.match(unitMembers.view.lines.join('\n'), /御手洗 翔太 → 天ヶ瀬 冬馬/);
assert.throws(() => planEntry_({ kind: 'unit', name: 'Jupiter', brandId: 'B01' }, baseCtx()), /同じ名前のユニット/);
assert.throws(() => planEntry_({ kind: 'unit', name: '色', brandId: 'B01', color: 'red' }, baseCtx()), /カラーコード/);
assert.throws(() => planEntry_({ kind: 'unit', name: '無所属' }, baseCtx()), /所属ブランド/);

const selfCall = planEntry_(
  {
    kind: 'call',
    mode: 'self',
    mainId: 'C0009',
    lines: [
      { callName: '', priority: '' },
      { callName: '僕', priority: '1', firstPersonPattern: 'ボク', callPattern: '一人称', honorificPattern: '敬称なし' },
    ],
  },
  baseCtx()
);
assert.equal(selfCall.view.count, 1);
assert.equal(selfCall.rows[0][A.ID], 'R00042');
assert.equal(selfCall.rows[0][A.TARGET_CHAR_ID], 'C0009');
assert.equal(selfCall.rows[0][A.FIRST_PERSON_PATTERN], 'ボク');
assert.equal(selfCall.rows[0][A.PUBLIC], undefined);

assert.throws(
  () =>
    planEntry_(
      { kind: 'call', mode: 'self', mainId: 'C0001', lines: [{ callName: '俺' }] },
      baseCtx()
    ),
  /同じ呼び方/
);

const person = planEntry_(
  {
    kind: 'call',
    mode: 'person',
    mainId: 'C0001',
    targetId: 'C0009',
    includeReverse: true,
    reverseCallName: '冬馬くん',
    reverseHonorificPattern: 'くん',
    lines: [{ callName: '翔太', callPattern: '名前', honorificPattern: '敬称なし', note: '出典' }],
  },
  baseCtx()
);
assert.equal(person.view.count, 2);
assert.equal(person.rows[0][A.MAIN_CHAR_ID], 'C0001');
assert.equal(person.rows[0][A.CALL_NAME], '翔太');
assert.equal(person.rows[1][A.MAIN_CHAR_ID], 'C0009');
assert.equal(person.rows[1][A.CALL_NAME], '冬馬くん');
assert.equal(person.rows[1][A.HONORIFIC_PATTERN], 'くん');

assert.throws(
  () => planEntry_({ kind: 'call', mode: 'person', mainId: 'C0001', targetId: 'C0001', lines: [{ callName: '俺' }] }, baseCtx()),
  /一人称/
);

const group = planEntry_(
  {
    kind: 'call',
    mode: 'group',
    mainId: 'C0001',
    groupName: 'Jupiter',
    targetIds: ['C0009', 'C0001'],
    hidden: true,
    lines: [{ callName: 'ジュピター', priority: '2' }],
  },
  baseCtx()
);
assert.equal(group.rows[0][A.TARGET_GROUP], 'Jupiter');
assert.equal(group.rows[0][A.TARGET_CHAR_ID], 'C0009,C0001');
assert.equal(group.rows[0][A.PUBLIC], 'FALSE');
assert.equal(group.view.warnings.length, 0);

const groupWarn = planEntry_(
  { kind: 'call', mode: 'group', mainId: 'C0001', groupName: '仲間', lines: [{ callName: 'みんな' }] },
  baseCtx()
);
assert.match(groupWarn.view.warnings.join('\n'), /対象メンバーが空です/);

assert.throws(
  () =>
    planEntry_(
      {
        kind: 'call',
        mode: 'group',
        mainId: 'C0001',
        groupName: 'Jupiter',
        lines: [{ callName: '同じ' }, { callName: '同じ' }],
      },
      baseCtx()
    ),
  /同じ呼び方/
);

assert.throws(
  () =>
    planEntry_(
      { kind: 'call', mode: 'person', mainId: 'C0001', targetId: 'C0009', hidden: true, lines: [{ callName: '翔太' }] },
      baseCtx({ callHeaders: [A.ID, A.MAIN_CHAR_ID, A.TARGET_CHAR_ID, A.CALL_NAME] })
    ),
  /非公開/
);

const batch = planEntry_(
  {
    kind: 'call',
    entries: [
      {},
      { mode: 'self', mainId: 'C0009', callName: '僕', firstPersonPattern: 'ボク' },
      { mode: 'person', mainId: 'C0001', targetId: 'C0009', callName: '翔太', callPattern: '名前' },
      { mode: 'group', mainId: 'C0001', groupName: 'Jupiter', targetIds: ['C0001', 'C0009'], callName: 'ジュピター' },
    ],
  },
  baseCtx()
);
assert.equal(batch.view.count, 3);
assert.equal(batch.rows[0][A.ID], 'R00042');
assert.equal(batch.rows[0][A.TARGET_CHAR_ID], 'C0009');
assert.equal(batch.rows[0][A.PRIORITY], 0);
assert.equal(batch.rows[1][A.MAIN_CHAR_ID], 'C0001');
assert.equal(batch.rows[1][A.CALL_NAME], '翔太');
assert.equal(batch.rows[1][A.PRIORITY], 0);
assert.equal(batch.rows[2][A.PRIORITY], 0);

const samePair = planEntry_(
  {
    kind: 'call',
    entries: [
      { mode: 'person', mainId: 'C0001', targetId: 'C0009', callName: '翔太' },
      { mode: 'person', mainId: 'C0001', targetId: 'C0009', callName: '翔太くん' },
      { mode: 'person', mainId: 'C0009', targetId: 'C0001', callName: '冬馬' },
    ],
  },
  baseCtx()
);
assert.equal(samePair.rows.map((row) => row[A.CALL_NAME] + ':' + row[A.PRIORITY]).join(','), '翔太:0,翔太くん:1,冬馬:0');

const multiPattern = planEntry_(
  {
    kind: 'call',
    mode: 'person',
    mainId: 'C0001',
    targetId: 'C0009',
    lines: [{ callName: '翔太', callPattern: '名前、肩書', honorificPattern: 'さん,くん' }],
  },
  baseCtx()
);
assert.equal(multiPattern.rows[0][A.CALL_PATTERN], '名前,肩書');
assert.equal(multiPattern.rows[0][A.HONORIFIC_PATTERN], 'さん,くん');
assert.equal(batch.rows[2][A.TARGET_GROUP], 'Jupiter');
assert.equal(batch.rows[2][A.TARGET_CHAR_ID], 'C0001,C0009');

assert.throws(
  () =>
    planEntry_(
      {
        kind: 'call',
        entries: [
          { mode: 'person', mainId: 'C0001', targetId: 'C0009', callName: '翔太' },
          { mode: 'person', mainId: 'C0001', targetId: 'C0009', callName: '翔太' },
        ],
      },
      baseCtx()
    ),
  /同じ呼び方/
);
