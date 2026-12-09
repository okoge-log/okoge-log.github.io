import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAstroDev, resolveSiteChannel, WORK_BRANCH } from '../scripts/site-channel.mjs';
import { decideWorkGate } from '../scripts/work-gate.mjs';

test('明示指定がブランチ名より優先される', () => {
  assert.equal(resolveSiteChannel({ PUBLIC_SITE_CHANNEL: 'work', CF_PAGES_BRANCH: 'production' }), 'work');
  assert.equal(resolveSiteChannel({ SITE_CHANNEL: 'production', CF_PAGES_BRANCH: 'main' }), 'production');
});

test('Cloudflare のブランチで本番と作業を分ける', () => {
  assert.equal(WORK_BRANCH, 'dev');
  assert.equal(resolveSiteChannel({ CF_PAGES_BRANCH: 'production' }), 'production');
  assert.equal(resolveSiteChannel({ CF_PAGES_BRANCH: 'dev' }), 'work');
  assert.equal(resolveSiteChannel({ CF_PAGES_BRANCH: 'main' }), 'work');
  assert.equal(resolveSiteChannel({ CF_PAGES_BRANCH: 'feature/quotes' }), 'work');
});

test('ローカルの dev は作業用、素の build は本番', () => {
  assert.equal(resolveSiteChannel({}, { dev: true }), 'work');
  assert.equal(resolveSiteChannel({}), 'production');
  assert.equal(isAstroDev(['astro', 'dev'], undefined), true);
  assert.equal(isAstroDev(['astro', 'build'], 'build'), false);
  assert.equal(isAstroDev(['astro', 'build'], 'tina:dev'), true);
});

test('作業用の Cloudflare 配信はパスワードが無いと閉じる', () => {
  assert.equal(decideWorkGate({ branch: 'production', cfPages: '1', password: '' }), 'unconfigured');
  assert.equal(decideWorkGate({ branch: '', cfPages: '' }), 'allow');
  assert.equal(decideWorkGate({ branch: 'main', cfPages: '1', password: '' }), 'unconfigured');
  assert.equal(
    decideWorkGate({ branch: 'main', cfPages: '1', password: 'secret', authorization: '' }),
    'unauthorized',
  );
  const authorization = `Basic ${btoa('work:secret')}`;
  assert.equal(
    decideWorkGate({ branch: 'main', cfPages: '1', password: 'secret', authorization }),
    'allow',
  );
  assert.equal(
    decideWorkGate({ branch: 'main', cfPages: '1', password: 'secret', authorization: `Basic ${btoa('work:nope')}` }),
    'unauthorized',
  );
});
