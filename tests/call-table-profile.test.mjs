import assert from 'node:assert/strict';
import test from 'node:test';
import { callNameDetailRows, characterProfileRows, profileIndex, profileKey } from '../src/lib/call-table-profile.ts';

const labels = (rows) => rows.map((r) => r.label);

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

test('プロフィール: 呼称表マスタとキャラクターDBの項目を合わせ、値のあるものだけ並べる', () => {
  const rows = characterProfileRows({ meta: { age: 16, ageLabel: undefined }, brandNames: ['SideM'], unitNames: ['Jupiter'], profile });
  assert.deepEqual(rows, [
    { label: 'ブランド', value: 'SideM' },
    { label: 'ユニット', value: 'Jupiter' },
    { label: 'CV', value: '寺島 拓篤' },
    { label: '年齢', value: '17歳' },
    { label: '誕生日', value: '3月3日 (魚座)' },
    { label: '身長', value: '175cm' },
    { label: '血液型', value: 'B型' },
    { label: '出身地', value: '神奈川' },
    { label: '趣味', value: 'サッカー、料理' },
    { label: '特技', value: 'カレー作り' },
  ]);
});

test('プロフィール: キャラクターDBに無いキャラは、マスタのブランド・ユニット・年齢だけ返す', () => {
  const rows = characterProfileRows({ meta: { age: 19, ageLabel: undefined }, brandNames: ['学園'], unitNames: ['放課後部', '朝焼けトリオ'] });
  assert.deepEqual(rows, [
    { label: 'ブランド', value: '学園' },
    { label: 'ユニット', value: '放課後部、朝焼けトリオ' },
    { label: '年齢', value: '19歳' },
  ]);
});

test('プロフィール: 年齢が数値で無いときはマスタの年齢ラベル、ユニット名が無ければキャラクターDBのユニット', () => {
  const rows = characterProfileRows({ meta: { age: null, ageLabel: 'ひみつ' }, brandNames: [], unitNames: [], profile: { ...profile, age: null } });
  assert.equal(rows.find((r) => r.label === '年齢')?.value, 'ひみつ');
  assert.equal(rows.find((r) => r.label === 'ユニット')?.value, 'Jupiter');
  assert.equal(rows.some((r) => r.label === 'ブランド'), false);
});

test('プロフィール: 誕生日は日が無ければ月だけ、月が無ければ出さない。何も無ければ空', () => {
  const only = (p) => characterProfileRows({ brandNames: [], unitNames: [], profile: { units: [], ...p } }).find((r) => r.label === '誕生日')?.value;
  assert.equal(only({ birthMonth: 5, birthDay: null, zodiac: '' }), '5月');
  assert.equal(only({ birthMonth: null, birthDay: 5 }), undefined);
  assert.deepEqual(characterProfileRows({ brandNames: [], unitNames: [] }), []);
});

test('プロフィールの照合キーは空白 (全角含む) を無視し、同名は先頭を使う', () => {
  assert.equal(profileKey('天ヶ瀬 冬馬'), profileKey('天ヶ瀬　冬馬'));
  assert.equal(profileKey('天ヶ瀬 冬馬'), '天ヶ瀬冬馬');
  const index = profileIndex([profile, { ...profile, id: '2' }]);
  assert.equal(index.get('天ヶ瀬冬馬').id, '1');
  assert.equal(index.size, 1);
});
