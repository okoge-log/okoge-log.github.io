#!/usr/bin/env node
/**
 * 作業用 Worker をデプロイする。GitHub Pages の本番は更新しない。
 * メンテナンス中でもページは残し、公開用画像は PUBLIC_R2_BASE_URL 付きでビルドする。
 * 個人用のベース URL はビルドに渡さない。
 *
 *   npm run deploy:work
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveImageOutDir } from './lib/page-images.mjs';
import { WORK_DATA_FILES } from './lib/work-data.mjs';
import { WORK_PRIVATE_INDEX_FILES, WORK_PRIVATE_SALT_KEY, workPrivateIndexKey } from './lib/work-images.mjs';
import { getWorkKey, getWorkObject, hasWorkDataSnapshot, listWorkDataRemoteNames } from './lib/work-r2.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const file of ['.env.local', '.env']) {
  const abs = path.join(root, file);
  if (existsSync(abs)) process.loadEnvFile(abs);
}

if (!(process.env.PUBLIC_R2_BASE_URL || '').trim()) {
  console.error('PUBLIC_R2_BASE_URL が未設定です。.env に公開 R2 の URL を入れてください');
  process.exit(1);
}

const env = {
  ...process.env,
  PUBLIC_SITE_CHANNEL: 'work',
  PUBLIC_R2_PRIVATE_BASE_URL: 'https://work.okoge-log.com/private-images',
  NEXT_PUBLIC_TINA_CLIENT_ID: process.env.NEXT_PUBLIC_TINA_CLIENT_ID || '09630dbf-5d18-404d-a226-36eec93fad2e',
  NEXT_PUBLIC_TINA_BRANCH: process.env.NEXT_PUBLIC_TINA_BRANCH || 'dev',
  TINA_TOKEN: process.env.TINA_TOKEN || 'build-only',
  TINA_SKIP_CLOUD_CHECKS: process.env.TINA_SKIP_CLOUD_CHECKS || '1',
};

async function assertWorkDataNotNewer() {
  if (process.argv.includes('--force-work-data')) return;
  if (!(await hasWorkDataSnapshot())) {
    console.log('作業環境の保存スナップショットはまだ無いので、手元のデータで続けます');
    return;
  }
  const listed = await listWorkDataRemoteNames();
  const targets = listed ? WORK_DATA_FILES.filter((name) => listed.includes(name)) : WORK_DATA_FILES;
  const changed = [];
  await Promise.all(
    targets.map(async (name) => {
      const remote = await getWorkObject(name);
      if (!remote) return;
      let local;
      try {
        local = await fs.readFile(path.join(root, 'src/data', name));
      } catch {
        changed.push(name);
        return;
      }
      if (local.equals(remote)) return;
      try {
        if (JSON.stringify(JSON.parse(local.toString('utf8'))) === JSON.stringify(JSON.parse(remote.toString('utf8')))) return;
      } catch {
        // 本文比較に失敗したら差分として扱う
      }
      changed.push(name);
    }),
  );
  await Promise.all(
    WORK_PRIVATE_INDEX_FILES.map(async (name) => {
      const remote = await getWorkKey(workPrivateIndexKey(name), `private/${name}`);
      if (!remote) return;
      let local;
      try {
        local = await fs.readFile(path.join(root, 'src/data/private', name));
      } catch {
        changed.push(`private/${name}`);
        return;
      }
      if (local.equals(remote)) return;
      try {
        if (JSON.stringify(JSON.parse(local.toString('utf8'))) === JSON.stringify(JSON.parse(remote.toString('utf8')))) return;
      } catch {
        // 本文比較に失敗したら差分として扱う
      }
      changed.push(`private/${name}`);
    }),
  );
  const remoteSalt = await getWorkKey(WORK_PRIVATE_SALT_KEY, 'private/.private-salt');
  if (remoteSalt) {
    let localSalt = '';
    try {
      localSalt = (await fs.readFile(path.join(resolveImageOutDir().dir, '.private-salt'), 'utf8')).trim();
    } catch {
      localSalt = '';
    }
    if (localSalt !== remoteSalt.toString('utf8').trim()) changed.push('private/.private-salt');
  }
  if (!changed.length) return;
  console.error(`作業環境の保存内容が手元と違います: ${changed.join(', ')}`);
  console.error('npm run pull:work-data で取り込んでから、もう一度 deploy:work してください');
  process.exit(1);
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} が終了コード ${code} で失敗しました`));
    });
  });
}

await assertWorkDataNotNewer();
console.log('作業用ビルドを作ります (channel=work、公開 R2 の URL を画像に使います)');
await run('node', ['scripts/tina-cf-build.mjs']);
await run('npx', ['astro', 'build']);
await run('node', ['scripts/upload-work-data.mjs']);
await run('npx', ['wrangler', 'deploy']);
