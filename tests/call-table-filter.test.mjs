import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_BRANDS,
  brandIdsOf,
  effectiveUnitBrandIds,
  groupUnitsByBrand,
  matchBrand,
  matchCallerFilter,
  migrateCallTableQuery,
  pruneToGroups,
  sideSearchText,
  targetSideChars,
  unitIdsOf,
  visibleByBrand,
} from '../src/lib/call-table-filter.ts';
import { normalizeText } from '../src/lib/kana.ts';
import { normalizeCallTableDataset } from '../src/lib/normalize.ts';

const side = { id: 'S', brandIds: ['B01'], unitIds: ['U1'] };
const mlt = { id: 'M', brandIds: ['B02'], unitIds: ['U3'] };
const multi = { id: 'X', brandIds: ['B01', 'B02'], unitIds: ['U1', 'U3'] };

test('呼ばれる側を指定していない呼ぶ側の条件は、呼ばれる側だけ合う行も残す', () => {
  assert.equal(matchCallerFilter(['B01'], ['B02'], 'B02', false), true);
  assert.equal(matchCallerFilter(['B01'], ['B02'], 'B02', true), false);
  assert.equal(matchCallerFilter(['B02'], ['B01'], 'B02', true), true);
  assert.equal(matchCallerFilter(['B01'], ['B02'], ALL_BRANDS, true), true);
});

test('呼ぶ側と呼ばれる側のブランドは独立に判定できる', () => {
  const callerBrandIds = brandIdsOf([side]);
  const targetBrandIds = brandIdsOf([mlt]);
  assert.equal(matchBrand(callerBrandIds, 'B01') && matchBrand(targetBrandIds, 'B01'), false);
  assert.equal(matchBrand(callerBrandIds, 'B01') && matchBrand(targetBrandIds, 'B02'), true);
  assert.equal(matchBrand(callerBrandIds, ALL_BRANDS) && matchBrand(targetBrandIds, ALL_BRANDS), true);
  assert.equal(matchBrand([], 'B01'), false);
  assert.equal(matchBrand([], ALL_BRANDS), true);
});

test('複数ブランド・複数ユニットを持つキャラはどちらにも該当する (重複は除く)', () => {
  assert.deepEqual(brandIdsOf([multi, side]), ['B01', 'B02']);
  assert.deepEqual(unitIdsOf([multi, mlt]), ['U1', 'U3']);
  assert.deepEqual(brandIdsOf([]), []);
  assert.deepEqual(unitIdsOf([{ id: 'n' }]), []);
});

test('呼ばれる側が個別キャラなら、そのキャラ本人のブランド/ユニットで判定する', () => {
  const chars = targetSideChars({ isSelf: false, isGroup: false, callerChar: side, targetChar: mlt, memberChars: [] });
  assert.deepEqual(brandIdsOf(chars), ['B02']);
  assert.deepEqual(unitIdsOf(chars), ['U3']);
});

test('グループ宛ては、メンバーのブランド/ユニットで判定する (呼ぶ側は含めない)', () => {
  const chars = targetSideChars({ isSelf: false, isGroup: true, callerChar: side, targetChar: undefined, memberChars: [mlt, multi] });
  assert.deepEqual(brandIdsOf(chars), ['B02', 'B01']);
  assert.deepEqual(unitIdsOf(chars), ['U3', 'U1']);
  assert.equal(matchBrand(brandIdsOf(chars), 'B01'), true);
  const onlyMlt = targetSideChars({ isSelf: false, isGroup: true, callerChar: side, memberChars: [mlt] });
  assert.equal(matchBrand(brandIdsOf(onlyMlt), 'B01'), false);
});

test('一人称は、呼ばれる側も呼ぶ側と同じキャラとして判定する', () => {
  const chars = targetSideChars({ isSelf: true, isGroup: false, callerChar: side, targetChar: mlt, memberChars: [] });
  assert.deepEqual(brandIdsOf(chars), ['B01']);
  assert.deepEqual(unitIdsOf(chars), ['U1']);
  assert.deepEqual(targetSideChars({ isSelf: true, isGroup: false, memberChars: [] }), []);
});

test('キャラ情報が引けない呼ばれる側は、ブランドを指定すると該当しない (すべてなら該当)', () => {
  const chars = targetSideChars({ isSelf: false, isGroup: false, callerChar: side, memberChars: [] });
  assert.equal(matchBrand(brandIdsOf(chars), 'B01'), false);
  assert.equal(matchBrand(brandIdsOf(chars), ALL_BRANDS), true);
});

test('旧クエリ brand は呼ぶ側・呼ばれる側の両方に適用される', () => {
  const q = new URLSearchParams(migrateCallTableQuery('?brand=B02&q=abc'));
  assert.equal(q.get('callerBrand'), 'B02');
  assert.equal(q.get('targetBrand'), 'B02');
  assert.equal(q.has('brand'), false);
  assert.equal(q.get('q'), 'abc');
  assert.equal(new URLSearchParams(migrateCallTableQuery('?brand=all')).get('targetBrand'), 'all');
});

test('新しいブランドのクエリが既にあれば、旧 brand で上書きしない', () => {
  const q = new URLSearchParams(migrateCallTableQuery('?brand=B02&callerBrand=B01'));
  assert.equal(q.get('callerBrand'), 'B01');
  assert.equal(q.get('targetBrand'), 'B02');
});

test('旧クエリ unitRole=caller/target + units は新しい名前に移る', () => {
  const caller = new URLSearchParams(migrateCallTableQuery('?units=U1,U2&unitRole=caller'));
  assert.equal(caller.get('callerUnits'), 'U1,U2');
  assert.equal(caller.has('units') || caller.has('unitRole') || caller.has('targetUnits'), false);
  const target = new URLSearchParams(migrateCallTableQuery('?unitRole=target&units=U3'));
  assert.equal(target.get('targetUnits'), 'U3');
  assert.equal(target.has('units'), false);
});

test('旧クエリで role の無い units は「どちらか」の意味のまま残る', () => {
  assert.equal(migrateCallTableQuery('?units=U1'), null);
  const q = new URLSearchParams(migrateCallTableQuery('?units=U1&unitRole='));
  assert.equal(q.get('units'), 'U1');
  assert.equal(q.has('unitRole'), false);
});

test('新しいクエリだけなら変更しない', () => {
  assert.equal(migrateCallTableQuery(''), null);
  assert.equal(migrateCallTableQuery('?callerBrand=all&targetUnits=U3&caller=A'), null);
});

const brands = [
  { id: 'B01', name: 'SideM' },
  { id: 'B02', name: 'シャイニーカラーズ' },
];
const units = [
  { id: 'U1', brandIds: ['B01'] },
  { id: 'U2', brandIds: ['B01'] },
  { id: 'U3', brandIds: ['B02'] },
  { id: 'U4', brandIds: ['B01', 'B02'] },
  { id: 'U5', brandIds: [] },
];

test('ユニットは、ブランド「すべて」ならブランド別セクション (未設定は最後) で並ぶ', () => {
  const groups = groupUnitsByBrand(brands, units, ALL_BRANDS);
  assert.deepEqual(
    groups.map((g) => [g.heading, g.values]),
    [
      ['SideM', ['U1', 'U2', 'U4']],
      ['シャイニーカラーズ', ['U3', 'U4']],
      ['ブランド未設定', ['U5']],
    ],
  );
});

test('ユニットは、特定ブランドを選ぶとそのブランドのユニットだけになる', () => {
  assert.deepEqual(groupUnitsByBrand(brands, units, 'B02').map((g) => [g.heading, g.values]), [['シャイニーカラーズ', ['U3', 'U4']]]);
  assert.deepEqual(groupUnitsByBrand(brands, units, 'B01')[0].values, ['U1', 'U2', 'U4']);
  assert.deepEqual(groupUnitsByBrand(brands, [{ id: 'U1', brandIds: ['B01'] }], 'B02'), []);
});

test('ブランド情報が無いときは見出し無しの1グループ', () => {
  assert.deepEqual(groupUnitsByBrand([], [{ id: 'U1', brandIds: [] }], ALL_BRANDS), [{ values: ['U1'] }]);
  assert.deepEqual(groupUnitsByBrand(brands, [], ALL_BRANDS), []);
});

test('ブランドを変えたとき、選択中のユニットが属さなければ解除される', () => {
  const sb = groupUnitsByBrand(brands, units, 'B01');
  assert.deepEqual(pruneToGroups(['U1', 'U3', 'U4'], sb), ['U1', 'U4']);
  assert.deepEqual(pruneToGroups(['U1', 'U3'], groupUnitsByBrand(brands, units, 'B02')), ['U3']);
  assert.deepEqual(pruneToGroups(['U1', 'U3'], groupUnitsByBrand(brands, units, ALL_BRANDS)), ['U1', 'U3']);
});

test('ユニット自身にブランドが無いときは所属キャラのブランドで補う', () => {
  const chars = [
    { brandIds: ['B02'], unitIds: ['U5'] },
    { brandIds: ['B01'], unitIds: ['U1'] },
  ];
  assert.deepEqual(effectiveUnitBrandIds({ id: 'U5', brandIds: [] }, chars), ['B02']);
  assert.deepEqual(effectiveUnitBrandIds({ id: 'U1', brandIds: ['B01'] }, chars), ['B01']);
  assert.deepEqual(effectiveUnitBrandIds({ id: 'U8', brandIds: [] }, chars), []);
});

test('キャラクター選択はブランドで絞られる (すべては絞り込みなし)', () => {
  const brandOf = { 冬馬: ['B01'], 未来: ['B02'], 兼任: ['B01', 'B02'] };
  const all = Object.keys(brandOf);
  assert.equal(visibleByBrand(all, (n) => brandOf[n], ALL_BRANDS), null);
  assert.deepEqual([...visibleByBrand(all, (n) => brandOf[n], 'B01')], ['冬馬', '兼任']);
  assert.deepEqual([...visibleByBrand(all, (n) => brandOf[n], 'B02')], ['未来', '兼任']);
  assert.deepEqual([...visibleByBrand(['不明'], () => [], 'B01')], []);
});

test('呼ぶ側/呼ばれる側キーワードは、名前・読み・ユニット名・ブランド名・グループ名を対象にする (かな種別は区別しない)', () => {
  const text = sideSearchText({
    chars: [{ name: '天ヶ瀬 冬馬', reading: 'あまがせ とうま' }, { name: '春日 未来' }],
    unitNames: ['Jupiter'],
    brandNames: ['SideM'],
    extra: ['異色ユニット', undefined],
  });
  const hay = normalizeText(text);
  for (const w of ['冬馬', 'アマガセ', 'とうま', 'jupiter', 'sidem', '異色', '未来']) assert.ok(hay.includes(normalizeText(w)), w);
  assert.equal(hay.includes(normalizeText('ほしの')), false);
  assert.equal(sideSearchText({ chars: [{}], unitNames: [], brandNames: [] }), '');
});

test('呼ぶ側と呼ばれる側で別ブランド同士の組合せを判定できる', () => {
  const caller = brandIdsOf([side]);
  const target = brandIdsOf(targetSideChars({ isSelf: false, isGroup: true, callerChar: side, memberChars: [mlt, multi] }));
  assert.equal(matchBrand(caller, 'B01') && matchBrand(target, 'B02'), true);
  assert.equal(matchBrand(caller, 'B02') && matchBrand(target, 'B02'), false);
});

test('キャラクターマスタの読みは任意で取り込まれる', () => {
  const ds = normalizeCallTableDataset({
    brands: [],
    units: [],
    characters: [
      { id: 'C1', name: '天ヶ瀬 冬馬', reading: 'あまがせ とうま', brandIds: ['B01'], unitIds: [] },
      { id: 'C2', name: '春日 未来', 読み: 'かすが みく', brandIds: [], unitIds: [] },
      { id: 'C3', name: '読み無し', brandIds: [], unitIds: [] },
    ],
    items: [],
  });
  const reading = Object.fromEntries(ds.characters.map((c) => [c.id, c.reading]));
  assert.deepEqual(reading, { C1: 'あまがせ とうま', C2: 'かすが みく', C3: undefined });
});
