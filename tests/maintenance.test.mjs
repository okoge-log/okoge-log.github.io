import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml, renderMaintenanceHtml, resolveMaintenance } from '../scripts/maintenance.mjs';

test('ファイルの enabled を使い、SITE_MAINTENANCE が上書きする', () => {
  assert.equal(resolveMaintenance({}).enabled, true);
  assert.equal(resolveMaintenance({ SITE_MAINTENANCE: 'off' }).enabled, false);
  assert.equal(resolveMaintenance({ SITE_MAINTENANCE: 'on' }).enabled, true);
});

test('メンテナンス画面は本文を出し、入力をエスケープする', () => {
  const html = renderMaintenanceHtml({ title: '<閉>', message: '準備中 & 待機' });
  assert.match(html, /&lt;閉&gt;/);
  assert.match(html, /準備中 &amp; 待機/);
  assert.match(html, /noindex, nofollow/);
  assert.doesNotMatch(html, /作業者はこちら/);
  assert.doesNotMatch(html, /\/__staff/);
  assert.equal(escapeHtml('"'), '&quot;');
});
