import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideAdminGate,
  decodeGitContent,
  encodeGitContent,
  parseMaintenanceForm,
  renderMaintenanceJson,
  renderManageHtml,
} from '../scripts/admin-maintenance.mjs';

test('管理画面は本番ブランチでもパスワードを要求する', () => {
  assert.equal(decideAdminGate({ password: '' }), 'unconfigured');
  assert.equal(decideAdminGate({ password: 'secret', authorization: '' }), 'unauthorized');
  assert.equal(
    decideAdminGate({ password: 'secret', authorization: `Basic ${btoa('work:secret')}` }),
    'allow',
  );
});

test('メンテナンス本文を GitHub 向けの JSON にする', () => {
  const text = renderMaintenanceJson(
    { enabled: true, title: '旧', message: '旧本文' },
    { enabled: false, title: '公開中', message: '見られます' },
  );
  const encoded = encodeGitContent(text);
  const back = JSON.parse(decodeGitContent(encoded));
  assert.equal(back.enabled, false);
  assert.equal(back.title, '公開中');
  assert.match(renderManageHtml({ ...back, tokenReady: true }), /公開中/);
});

test('空の見出しは受け取れない', () => {
  const parsed = parseMaintenanceForm({
    get(name) {
      if (name === 'enabled') return 'on';
      if (name === 'message') return '本文';
      return '';
    },
  });
  assert.equal(parsed.errors.length, 1);
});
