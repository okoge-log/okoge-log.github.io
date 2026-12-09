import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRunningAdmin, parseLsof, parsePs } from '../scripts/tina-dev.mjs';

const repo = '/Volumes/WorkSSD/Dev/OkogeLog/okoge-log.github.io';

test('起動中の Tina から管理画面のポートを取る', () => {
  const processes = parsePs(
    [
      `29672 1 node ${repo}/node_modules/.bin/tinacms dev -c astro dev`,
      `29678 29672 node ${repo}/node_modules/.bin/astro dev`,
    ].join('\n'),
  );
  const listeners = parseLsof('p29672\nn[::1]:9000\nn[::1]:4001\np29678\nn[::1]:4323\n');
  const found = findRunningAdmin(processes, listeners, repo);
  assert.equal(found.url, 'http://localhost:4323/admin/index.html');
});

test('Tina が無いときは起動しない', () => {
  const processes = parsePs(`1 0 node ${repo}/node_modules/.bin/astro dev`);
  const listeners = parseLsof('p1\nn127.0.0.1:4321\n');
  assert.equal(findRunningAdmin(processes, listeners, repo), null);
});
