import assert from 'node:assert/strict';
import test from 'node:test';
import { callNameDetailRows, callRelationLabel, characterProfileRows, profileIndex, profileKey } from '../src/lib/call-table-profile.ts';

const labels = (rows) => rows.map((r) => r.label);

test('呼称名の下の関係: 通常は呼ぶ側 → 呼ばれる側、一人称はキャラ名だけ', () => {
  assert.equal(callRelationLabel({ from: '天ヶ瀬 冬馬', to: '神谷 幸広' }), '天ヶ瀬 冬馬 → 神谷 幸広');
  assert.equal(callRelationLabel({ firstPerson: true, from: '天ヶ瀬 冬馬', to: '天ヶ瀬 冬馬' }), '天ヶ瀬 冬馬 （一人称）');
  assert.equal(callRelationLabel({ from: '', to: '神谷 幸広' }), '');
  assert.equal(callRelationLabel({ firstPerson: true, from: '  ', to: '' }), '');
});

test('呼称の詳細: 備考が無くても、パターンがあれば呼称パターンと敬称パターンを色付きの値で返す', () => {
  const rows = callNameDetailRows({ callPatterns: ['名前', '特殊'], honorificPatterns: ['さん'] });
  assert.deepEqual(rows, [
    {
      label: '呼称パターン',
      value: '名前 / 特殊',
      chips: [
        { text: '名前', color: 'brown' },
        { text: '特殊', color: 'green' },
      ],
    },
    { label: '敬称パターン', value: 'さん', chips: [{ text: 'さん', color: 'green' }] },
  ]);
});

test('呼称の詳細: 「〜さん」と「さん」が両方あるときは「さん」だけ出す', () => {
  const rows = callNameDetailRows({ callPatterns: ['名字'], honorificPatterns: ['〜さん', 'さん'] });
  const honor = rows.find((r) => r.label === '敬称パターン');
  assert.deepEqual(honor.chips.map((c) => c.text), ['さん']);
});

test('呼称の詳細: 備考はリンク化の対象で、優先度の行は出さない', () => {
  const rows = callNameDetailRows({ callPatterns: ['名字'], honorificPatterns: [], note: ' 出典 https://example.com/x ' });
  assert.deepEqual(labels(rows), ['呼称パターン', '備考']);
  assert.equal(rows[1].linked, true);
  assert.equal(rows[1].value, '出典 https://example.com/x');
  assert.equal(rows[1].chips, undefined);
  assert.equal(
    labels(callNameDetailRows({ callPatterns: ['a'], honorificPatterns: ['b'], note: 'n' })).includes('優先度'),
    false,
  );
});

test('呼称の詳細: 何も登録されていなければ空 (画面側で「登録されていません」と出す)', () => {
  assert.deepEqual(callNameDetailRows({ callPatterns: [], honorificPatterns: [], note: '  ' }), []);
  assert.deepEqual(callNameDetailRows({ callPatterns: [], honorificPatterns: [] }), []);
});

test('呼称の詳細: 一人称の呼称は一人称パターンだけ。呼称パターン・敬称パターン・備考は出さない', () => {
  const rows = callNameDetailRows({
    firstPerson: true,
    callPatterns: ['一人称'],
    honorificPatterns: ['さん'],
    firstPersonPatterns: ['オレ', '名前・名字'],
    note: '備考 https://example.com',
  });
  assert.deepEqual(rows, [
    {
      label: '一人称パターン',
      value: 'オレ / 名前・名字',
      chips: [
        { text: 'オレ', color: 'blue' },
        { text: '名前・名字', color: 'yellow' },
      ],
    },
  ]);
  assert.deepEqual(callNameDetailRows({ firstPerson: true, callPatterns: ['一人称'], honorificPatterns: ['さん'], note: 'n' }), []);
});

test('呼称の詳細: 一人称以外では、一人称パターンが登録されていても出さない', () => {
  const rows = callNameDetailRows({ callPatterns: ['名前'], honorificPatterns: [], firstPersonPatterns: ['ボク'] });
  assert.deepEqual(labels(rows), ['呼称パターン']);
});

const profile = {
  id: '1',
  name: '天ヶ瀬 冬馬',
  cv: '寺島 拓篤',
  cv2: '',
  age: 17,
  zodiac: '魚座',
  birthMonth: 3,
  birthDay: 3,
  height: 175,
  bloodType: 'B',
  birthplace: '神奈川',
  hobby: 'サッカー、料理',
  skill: 'カレー作り',
  units: ['Jupiter'],
};

test('プロフィール: 呼称表マスタの値だけを並べ、キャラクターDBでは補わない', () => {
  const rows = characterProfileRows({
    meta: {
      age: 17,
      romaji: 'Amagase Toma',
      attribute: 'フィジカル',
      bloodType: 'B',
      handedness: '右',
      birthMonth: 3,
      birthDay: 3,
      height: 175,
      weight: 57,
      birthplace: '神奈川県',
      hobby: 'サッカー、料理、フィギュア集め',
    },
    brandNames: ['SideM'],
    unitNames: ['Jupiter'],
  });
  assert.deepEqual(rows, [
    { label: 'ブランド', value: 'SideM', chips: [{ text: 'SideM', color: 'gray' }], plain: true },
    { label: 'ユニット', value: 'Jupiter' },
    { label: 'ローマ字表記', value: 'Amagase Toma' },
    { label: '年齢', value: '17歳' },
    { label: '属性', value: 'フィジカル' },
    { label: '誕生日', value: '3月3日' },
    { label: '身長', value: '175cm' },
    { label: '体重', value: '57kg' },
    { label: '血液型', value: 'B型' },
    { label: '利き手', value: '右' },
    { label: '出身地', value: '神奈川県' },
    { label: '趣味', value: 'サッカー、料理、フィギュア集め' },
  ]);
  assert.equal(profile.birthplace, '神奈川');
  assert.equal(rows.some((r) => r.label === 'CV' || r.label === '特技' || r.label === '好きなもの'), false);
});

test('プロフィール: 呼称表シートの値はそのまま出す', () => {
  const rows = characterProfileRows({
    meta: {
      age: null,
      romaji: 'Touma Amagase',
      attribute: 'フィジカル',
      bloodType: 'O型',
      handedness: '左',
      birthMonth: 1,
      birthDay: 2,
      height: 180,
      weight: 70,
      bust: 90,
      hip: 91,
      waist: 72,
      birthplace: '東京都',
      hobby: '読書',
    },
    brandNames: [],
    unitNames: [],
  });
  const value = (label) => rows.find((r) => r.label === label)?.value;
  assert.equal(value('ローマ字表記'), 'Touma Amagase');
  assert.equal(value('属性'), 'フィジカル');
  assert.equal(value('誕生日'), '1月2日');
  assert.equal(value('身長'), '180cm');
  assert.equal(value('体重'), '70kg');
  assert.equal(value('スリーサイズ'), 'B90 / H91 / W72');
  assert.equal(value('血液型'), 'O型');
  assert.equal(value('利き手'), '左');
  assert.equal(value('出身地'), '東京都');
  assert.equal(value('趣味'), '読書');
});

test('プロフィール: 特殊表記があるときは、数値の体重やスリーサイズより先に出す', () => {
  const rows = characterProfileRows({
    meta: {
      age: 17,
      ageLabel: '永遠の17歳',
      weight: 40,
      weightLabel: 'ダイエット中',
      bust: 84,
      waist: 57,
      hip: 84,
      bustLabel: 'ぼんっ',
      waistLabel: 'きゅっ',
      hipLabel: 'ぼんっ♪',
    },
    brandNames: [],
    unitNames: [],
  });
  const value = (label) => rows.find((r) => r.label === label)?.value;
  assert.equal(value('年齢'), '永遠の17歳');
  assert.equal(value('体重'), 'ダイエット中');
  assert.equal(value('スリーサイズ'), 'ぼんっ / ぼんっ♪ / きゅっ');
});

test('プロフィール: 公式紹介ページはURLを文字にせず、マウスオーバー用のURLを持つ', () => {
  const rows = characterProfileRows({
    meta: { age: null, officialUrl: 'https://idolmaster-official.jp/sidem/idol/toma' },
    brandNames: [],
    unitNames: [],
  });
  const official = rows.find((r) => r.label === '公式紹介ページ');
  assert.equal(official?.value, '公式ページ');
  assert.equal(official?.href, 'https://idolmaster-official.jp/sidem/idol/toma');
  assert.equal(official?.title, 'https://idolmaster-official.jp/sidem/idol/toma');
  assert.equal(official?.value.includes('http'), false);
});

test('プロフィール: ブランドとキャラクタータイプはラベル無しのチップで、ブランドが先', () => {
  const rows = characterProfileRows({
    meta: { age: 17, type: 'アイドル' },
    brandNames: ['SideM'],
    unitNames: [],
  });
  assert.deepEqual(rows[0], {
    label: 'ブランド',
    value: 'SideM',
    chips: [{ text: 'SideM', color: 'gray' }],
    plain: true,
  });
  assert.deepEqual(rows[1], {
    label: 'キャラクタータイプ',
    value: 'アイドル',
    chips: [{ text: 'アイドル', color: 'gray' }],
    plain: true,
  });
  const multi = characterProfileRows({
    meta: { age: null, type: '親族・関係者,その他・仕事関係' },
    brandNames: ['アイドルマスター', 'ミリオン'],
    unitNames: [],
  });
  assert.deepEqual(multi[0]?.chips?.map((chip) => chip.text), ['アイドルマスター', 'ミリオン']);
  assert.deepEqual(multi[1]?.chips?.map((chip) => chip.text), ['親族・関係者', 'その他・仕事関係']);
  assert.equal(multi[0]?.plain, true);
  assert.equal(multi[1]?.plain, true);
  assert.equal(
    characterProfileRows({ meta: { age: null, type: '  ' }, brandNames: [], unitNames: [] }).some((r) => r.label === 'キャラクタータイプ'),
    false,
  );
  assert.equal(
    characterProfileRows({ meta: { age: null, type: 'アイドル' }, brandNames: [], unitNames: [] }).some((r) => r.label === 'ブランド'),
    false,
  );
});

test('プロフィール: 備考があるときだけ、リンク化の対象として末尾に出す', () => {
  const rows = characterProfileRows({ meta: { age: null, note: ' 出典 https://example.com/a ' }, brandNames: [], unitNames: [] });
  const note = rows.find((r) => r.label === '備考');
  assert.equal(note?.value, '出典 https://example.com/a');
  assert.equal(note?.linked, true);
  assert.equal(rows.at(-1)?.label, '備考');
  assert.equal(
    characterProfileRows({ meta: { age: null, note: '  ' }, brandNames: [], unitNames: [] }).some((r) => r.label === '備考'),
    false,
  );
});

test('プロフィール: キャラクターDBに無いキャラは、マスタのブランド・ユニット・年齢だけ返す', () => {
  const rows = characterProfileRows({ meta: { age: 19, ageLabel: undefined }, brandNames: ['学園'], unitNames: ['放課後部', '朝焼けトリオ'] });
  assert.deepEqual(rows, [
    { label: 'ブランド', value: '学園', chips: [{ text: '学園', color: 'gray' }], plain: true },
    { label: 'ユニット', value: '放課後部、朝焼けトリオ' },
    { label: '年齢', value: '19歳' },
  ]);
});

test('プロフィール: 年齢が数値で無いときはマスタの年齢ラベルを出し、ユニット名が無ければユニット行は出さない', () => {
  const rows = characterProfileRows({ meta: { age: null, ageLabel: 'ひみつ' }, brandNames: [], unitNames: [] });
  assert.equal(rows.find((r) => r.label === '年齢')?.value, 'ひみつ');
  assert.equal(rows.some((r) => r.label === 'ユニット'), false);
  assert.equal(rows.some((r) => r.label === 'ブランド'), false);
});

test('プロフィール: 誕生日は日が無ければ月だけ、月が無ければ出さない。何も無ければ空', () => {
  const only = (meta) => characterProfileRows({ meta: { age: null, ...meta }, brandNames: [], unitNames: [] }).find((r) => r.label === '誕生日')?.value;
  assert.equal(only({ birthMonth: 5, birthDay: null }), '5月');
  assert.equal(only({ birthMonth: null, birthDay: 5 }), '5日');
  assert.deepEqual(characterProfileRows({ brandNames: [], unitNames: [] }), []);
});

test('プロフィールの照合キーは空白 (全角含む) を無視し、同名は先頭を使う', () => {
  assert.equal(profileKey('天ヶ瀬 冬馬'), profileKey('天ヶ瀬　冬馬'));
  assert.equal(profileKey('天ヶ瀬 冬馬'), '天ヶ瀬冬馬');
  const index = profileIndex([profile, { ...profile, id: '2' }]);
  assert.equal(index.get('天ヶ瀬冬馬').id, '1');
  assert.equal(index.size, 1);
});
