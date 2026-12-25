#!/usr/bin/env node
/** 作業環境で保存した JSON を、手元の src/data へ戻す。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveImageOutDir } from './lib/page-images.mjs';
import { WORK_DATA_FILES } from './lib/work-data.mjs';
import { WORK_PRIVATE_INDEX_FILES, WORK_PRIVATE_SALT_KEY, workPrivateIndexKey } from './lib/work-images.mjs';
import { getWorkKey, getWorkObject, listWorkDataRemoteNames } from './lib/work-r2.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(path.join(root, file));
  } catch {
    // 無いファイルは飛ばす
  }
}

const force = process.argv.includes('--force');
const dataDir = path.join(root, 'src/data');

const sameJson = (left, right) => {
  try {
    return JSON.stringify(JSON.parse(left.toString('utf8'))) === JSON.stringify(JSON.parse(right.toString('utf8')));
  } catch {
    return false;
  }
};

const listed = await listWorkDataRemoteNames();
const targets = listed ? WORK_DATA_FILES.filter((name) => listed.includes(name)) : WORK_DATA_FILES;
for (const name of targets) {
  const remote = await getWorkObject(name);
  if (!remote) {
    console.log(`skip ${name}`);
    continue;
  }
  const localPath = path.join(dataDir, name);
  let local = null;
  try {
    local = await fs.readFile(localPath);
  } catch {
    local = null;
  }
  if (local && !local.equals(remote) && !sameJson(local, remote) && !force) {
    console.error(`${name} は手元と作業環境で違います。上書きするなら --force を付けてください`);
    process.exit(1);
  }
  await fs.writeFile(localPath, remote);
  console.log(`pull ${name}`);
}

const privateDir = path.join(dataDir, 'private');
await fs.mkdir(privateDir, { recursive: true });
for (const name of WORK_PRIVATE_INDEX_FILES) {
  const remote = await getWorkKey(workPrivateIndexKey(name), `private/${name}`);
  if (!remote) {
    console.log(`skip private/${name}`);
    continue;
  }
  const localPath = path.join(privateDir, name);
  let local = null;
  try {
    local = await fs.readFile(localPath);
  } catch {
    local = null;
  }
  if (local && !local.equals(remote) && !sameJson(local, remote) && !force) {
    console.error(`private/${name} は手元と作業環境で違います。上書きするなら --force を付けてください`);
    process.exit(1);
  }
  await fs.writeFile(localPath, remote);
  console.log(`pull private/${name}`);
}

const remoteSalt = await getWorkKey(WORK_PRIVATE_SALT_KEY, 'private/.private-salt');
if (remoteSalt) {
  const saltPath = path.join(resolveImageOutDir().dir, '.private-salt');
  let localSalt = null;
  try {
    localSalt = await fs.readFile(saltPath);
  } catch {
    localSalt = null;
  }
  if (localSalt && localSalt.toString('utf8').trim() !== remoteSalt.toString('utf8').trim() && !force) {
    console.error('個人用画像の salt が手元と作業環境で違います。上書きするなら --force を付けてください');
    process.exit(1);
  }
  await fs.mkdir(path.dirname(saltPath), { recursive: true });
  await fs.writeFile(saltPath, remoteSalt, { mode: 0o600 });
  console.log('pull private/.private-salt');
}
