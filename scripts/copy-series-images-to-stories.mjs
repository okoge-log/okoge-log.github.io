/**
 * 画像のあるシリーズに紐づき、自分の画像が無いストーリーへ、シリーズの画像を個人用としてコピーする。
 * 公開画像はストーリー用の個人用フォルダへファイルを複製し、個人用画像は同じファイルを索引で指す。
 *
 *   node scripts/copy-series-images-to-stories.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, readJson, writeJson } from './lib/notion-import.mjs';
import { IMAGE_OUT_DIR, privateFolder } from './lib/page-images.mjs';

const PRIVATE_INDEX = path.join(DATA_DIR, 'private');

function shotsOf(record) {
  return Object.entries(record || {})
    .map(([n, rel]) => ({ n: Number(n), rel: String(rel) }))
    .filter((shot) => shot.n > 0 && shot.rel)
    .sort((a, b) => a.n - b.n);
}

async function main() {
  const stories = await readJson(path.join(DATA_DIR, 'stories.json'), []);
  const series = await readJson(path.join(DATA_DIR, 'series.json'), []);
  const storyImages = await readJson(path.join(PRIVATE_INDEX, 'stories.images.json'), {});
  const seriesPrivate = await readJson(path.join(PRIVATE_INDEX, 'series.images.json'), {});
  const storyIds = new Set(stories.map((story) => story.id));
  const pending = new Map();
  for (const row of series) {
    const shots = [
      ...shotsOf(row.publicImages).map((shot) => ({ ...shot, visibility: 'public' })),
      ...shotsOf(seriesPrivate[row.id]).map((shot) => ({ ...shot, visibility: 'private' })),
    ];
    if (!shots.length) continue;
    for (const storyId of row.storyIds || []) {
      if (!storyIds.has(storyId)) continue;
      const list = pending.get(storyId) ?? [];
      list.push(...shots);
      pending.set(storyId, list);
    }
  }

  let copiedStories = 0;
  let copiedFiles = 0;
  let missingFiles = 0;
  for (const [storyId, shots] of pending) {
    const folder = await privateFolder('stories', storyId);
    const existing = shotsOf(storyImages[storyId]);
    // ストーリー自身の画像、または前回複製した公開画像はフォルダ配下にある。それがある行は上書きしない。
    if (existing.some((shot) => shot.rel.startsWith(`${folder}/`))) continue;
    const next = {};
    const seen = new Set();
    let n = 1;
    for (const shot of existing) {
      next[n] = shot.rel;
      seen.add(shot.rel);
      n += 1;
    }
    for (const shot of shots) {
      if (seen.has(shot.rel)) continue;
      seen.add(shot.rel);
      if (shot.visibility === 'private') {
        next[n] = shot.rel;
        n += 1;
        continue;
      }
      const from = path.join(IMAGE_OUT_DIR, 'public', shot.rel);
      const rel = `${folder}/${n}${path.extname(shot.rel) || '.webp'}`;
      const to = path.join(IMAGE_OUT_DIR, 'private', rel);
      try {
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.copyFile(from, to);
        next[n] = rel;
        copiedFiles += 1;
        n += 1;
      } catch {
        missingFiles += 1;
      }
    }
    if (!Object.keys(next).length) continue;
    const before = Object.fromEntries(existing.map((shot, index) => [index + 1, shot.rel]));
    if (JSON.stringify(next) === JSON.stringify(before)) continue;
    storyImages[storyId] = next;
    copiedStories += 1;
  }

  await writeJson(path.join(PRIVATE_INDEX, 'stories.images.json'), storyImages);
  console.log(`シリーズ画像をコピーしたストーリー ${copiedStories} 件 / 複製した公開ファイル ${copiedFiles} 件 / 見つからない公開ファイル ${missingFiles} 件`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
