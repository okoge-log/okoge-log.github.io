#!/usr/bin/env node
/** 手元の src/data を、作業環境の保存用スナップショットとして非公開 R2 へ置く。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapLimit } from './lib/notion-public.mjs';
import { resolveImageOutDir } from './lib/page-images.mjs';
import { WORK_DATA_FILES } from './lib/work-data.mjs';
import { WORK_PRIVATE_INDEX_FILES, WORK_PRIVATE_SALT_KEY, workPrivateIndexKey } from './lib/work-images.mjs';
import { putWorkKey, putWorkObject } from './lib/work-r2.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(path.join(root, file));
  } catch {
    // 無いファイルは飛ばす
  }
}

const dataDir = path.join(root, 'src/data');

const jobs = [];
for (const name of WORK_DATA_FILES) {
  const full = path.join(dataDir, name);
  let body;
  try {
    body = await fs.readFile(full);
  } catch {
    console.log(`skip ${name}`);
    continue;
  }
  jobs.push({ name, body });
}

await mapLimit(jobs, 4, async ({ name, body }) => {
  await putWorkObject(name, body);
  console.log(`put work-data/${name}`);
});

const privateDir = path.join(dataDir, 'private');
for (const name of WORK_PRIVATE_INDEX_FILES) {
  const full = path.join(privateDir, name);
  let body;
  try {
    body = await fs.readFile(full);
  } catch {
    console.log(`skip private/${name}`);
    continue;
  }
  await putWorkKey(workPrivateIndexKey(name), body, 'application/json; charset=utf-8', `private/${name}`);
  console.log(`put work-data/private/${name}`);
}

const saltFile = path.join(resolveImageOutDir().dir, '.private-salt');
try {
  const salt = await fs.readFile(saltFile);
  await putWorkKey(WORK_PRIVATE_SALT_KEY, salt, 'text/plain; charset=utf-8', 'private/.private-salt');
  console.log('put work-data/private/.private-salt');
} catch {
  console.log('skip private/.private-salt');
}
