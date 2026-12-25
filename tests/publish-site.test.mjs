import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRepoSlug, plan } from '../scripts/publish-site.mjs';

test('status はデプロイしない', () => {
  assert.deepEqual(plan('status'), { dispatch: false, maintenance: null });
});

test('preview は公開サイトの中身を出す', () => {
  assert.deepEqual(plan('preview'), { dispatch: true, maintenance: '公開する' });
});

test('maintenance はメンテナンス画面に戻す', () => {
  assert.deepEqual(plan('maintenance'), { dispatch: true, maintenance: 'メンテナンスにする' });
});

test('ドットを含むリポジトリ名を GitHub の slug にする', () => {
  assert.equal(
    parseRepoSlug('https://github.com/okoge-log/okoge-log.github.io.git'),
    'okoge-log/okoge-log.github.io',
  );
  assert.equal(parseRepoSlug('git@github.com:okoge-log/okoge-log.github.io.git'), 'okoge-log/okoge-log.github.io');
});

test('不明な指定は拒否する', () => {
  assert.throws(() => plan('open'), /status \| preview \| maintenance/);
});
