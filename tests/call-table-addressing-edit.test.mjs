import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../gas/call-table-admin/src/', import.meta.url);
const context = {};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(new URL('Common.gs', root), 'utf8') +
    '\n' +
    fs.readFileSync(new URL('Entry.gs', root), 'utf8') +
    '\n' +
    fs.readFileSync(new URL('Addressing.gs', root), 'utf8'),
  context
);
const { A, planAddressingUpdate_, mergeCallItems_ } = vm.runInContext(
  '({ A: CT_ADMIN_ADDR_COLS, planAddressingUpdate_, mergeCallItems_ })',
  context
);

const headers = [A.ID, A.MAIN_CHAR_ID, A.TARGET_CHAR_ID, A.TARGET_GROUP, A.CALL_NAME, A.PRIORITY, A.NOTE];
const rows = [
  {
    [A.ID]: 'R00001',
    [A.MAIN_CHAR_ID]: 'C0001',
    [A.TARGET_CHAR_ID]: 'C0009',
    [A.TARGET_GROUP]: '',
    [A.CALL_NAME]: '翔太',
    [A.PRIORITY]: 1,
    [A.NOTE]: '旧',
  },
  {
    [A.ID]: 'R00002',
    [A.MAIN_CHAR_ID]: 'C0001',
    [A.TARGET_CHAR_ID]: 'C0009',
    [A.TARGET_GROUP]: '',
    [A.CALL_NAME]: '翔太さん',
    [A.PRIORITY]: 2,
    [A.NOTE]: '',
  },
];

const updated = planAddressingUpdate_(
  {
    id: 'R00001',
    callName: '翔太くん',
    priority: '3',
    note: '新しい備考',
    callPattern: '名前',
    honorificPattern: 'くん',
    firstPersonPattern: '',
    hidden: true,
  },
  rows,
  headers
);
assert.equal(updated.fields[A.CALL_NAME], '翔太くん');
assert.equal(updated.fields[A.PRIORITY], 3);
assert.equal(updated.fields[A.NOTE], '新しい備考');
assert.equal(updated.fields[A.CALL_PATTERN], '名前');
assert.equal(updated.fields[A.HONORIFIC_PATTERN], 'くん');
assert.equal(updated.fields[A.FIRST_PERSON_PATTERN], '');
assert.equal(updated.fields[A.PUBLIC], 'FALSE');

const kept = planAddressingUpdate_({ id: 'R00001', callName: '翔太', priority: '', note: '' }, rows, headers);
assert.equal(kept.fields[A.CALL_NAME], '翔太');
assert.equal(kept.fields[A.PRIORITY], '');
assert.equal(kept.fields[A.PUBLIC], '');

assert.throws(
  () => planAddressingUpdate_({ id: 'R00001', callName: '翔太さん' }, rows, headers),
  /同じ呼び方が既にあります/
);
assert.throws(() => planAddressingUpdate_({ id: '', callName: '翔太' }, rows, headers), /呼称IDがありません/);
assert.throws(() => planAddressingUpdate_({ id: 'R99999', callName: '翔太' }, rows, headers), /見つかりません/);

const merged = mergeCallItems_([
  { id: 'R00001', callName: '翔太', note: '旧', priority: 1, order: 0, callPattern: '名前' },
  { id: 'R00003', callName: '翔太', note: '別', priority: 2, order: 1, hidden: true },
]);
assert.equal(merged.length, 1);
assert.equal(merged[0].note, '旧 / 別');
assert.equal(merged[0].sources.map((source) => source.id).join(','), 'R00001,R00003');
assert.equal(merged[0].sources[0].callPattern, '名前');
assert.equal(merged[0].sources[1].hidden, true);
