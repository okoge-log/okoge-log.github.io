import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideProductionGate, hasStaffBasicAuth, readCookie, staffCookieValue } from '../scripts/production-gate.mjs';
import { PRODUCTION_DATA_FILES, isProductionDataPath } from '../scripts/production-data.mjs';
import { renderMaintenanceHtml } from '../scripts/maintenance.mjs';
import { renderManageHtml } from '../scripts/admin-maintenance.mjs';

test('メンテナンス中は未認証をメンテナンス画面にする', () => {
  assert.equal(decideProductionGate({ maintenanceEnabled: true, password: 'secret' }), 'maintenance');
  assert.equal(decideProductionGate({ maintenanceEnabled: false, password: 'secret' }), 'public');
});

test('作業者の Basic 認証と Cookie で中身を出す', async () => {
  const authorization = `Basic ${btoa('work:secret')}`;
  assert.equal(hasStaffBasicAuth({ authorization, password: 'secret' }), true);
  assert.equal(
    decideProductionGate({ maintenanceEnabled: true, authorization, password: 'secret' }),
    'preview',
  );
  const staffCookie = await staffCookieValue('secret');
  assert.equal(
    decideProductionGate({
      maintenanceEnabled: true,
      password: 'secret',
      cookie: staffCookie,
      staffCookie,
    }),
    'preview',
  );
  assert.equal(readCookie('a=1; okoge_staff=abc', 'okoge_staff'), 'abc');
});

test('本番へ載せるのは作業データの JSON だけでメンテナンス設定は含めない', () => {
  assert.equal(PRODUCTION_DATA_FILES.includes('maintenance.json'), false);
  assert.equal(isProductionDataPath('src/data/stories.json'), true);
  assert.equal(isProductionDataPath('src/data/maintenance.json'), false);
  assert.equal(isProductionDataPath('src/pages/index.astro'), false);
});

test('メンテナンス画面に作業者の入口を出さず、管理画面に本番反映がある', () => {
  const html = renderMaintenanceHtml({ title: 'メンテナンス中', message: '準備中' });
  assert.doesNotMatch(html, /作業者はこちら/);
  assert.doesNotMatch(html, /\/__staff/);
  assert.match(renderManageHtml({ enabled: true, title: 'メンテナンス中', message: '準備中', tokenReady: true }), /作業データを本番へ反映/);
});
