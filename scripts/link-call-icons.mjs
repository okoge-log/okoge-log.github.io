#!/usr/bin/env node
/**
 * ブランド別アイコン画像 (icon_<No>_<下の名前ローマ字>.png) を呼称表キャラクターへ紐づける。
 * 画像は SideM の共通アイコンと同じ 256x256 WebP に変換して public/images/icons/<brand-slug>/ に置く。
 *
 *   npm run link:call-icons -- --src <フォルダ or zip>
 *   npm run link:call-icons -- --src <フォルダ or zip> --dry-run
 *
 * 元の配置: <src>/<ブランド名>/icon_<No>_<下の名前ローマ字>.<png|jpg|webp>
 * 照合: ブランドフォルダ → ブランド。ファイル名の下の名前ローマ字で同ブランドのキャラを探す。
 *       No は照合の確認に使う（ファイル名の No と、キャラの No + 1 がずれていれば警告）。
 * 出力: public/images/icons/<brand-slug>/<No を2桁>.webp と src/data/character-thumbnails.json
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, REPO_ROOT, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { ensureFfmpeg } from './lib/local-images.mjs';
import { THUMBNAIL_WEB_DIR, thumbnailFileName, toSquareIconWebp as toSquareWebp } from './lib/thumbnails.mjs';

const execFileAsync = promisify(execFile);
const ICON_RE = /^icon_(\d+)_([a-z0-9]+)\.(png|jpe?g|webp)$/i;
const DEFAULT_SRC = '/Volumes/WorkSSD/WorkSpace/_アイマスDB更新用/_アイコン画像.zip';

/** フォルダ名 → 呼称表ブランド id と配置 slug */
export const ICON_BRANDS = [
  { names: ['アイドルマスター', '765', '765pro', 'imas'], brandId: 'B01', slug: '765' },
  { names: ['シンデレラ', 'シンデレラガールズ', 'cinderella'], brandId: 'B02', slug: 'cinderella' },
  { names: ['ミリオン', 'ミリオンライブ', 'million'], brandId: 'B03', slug: 'million' },
  { names: ['sidem'], brandId: 'B04', slug: 'sidem' },
  { names: ['シャイニーカラーズ', 'シャニマス', 'shinycolors'], brandId: 'B05', slug: 'shinycolors' },
  { names: ['学園アイドルマスター', '学マス', 'gakuen'], brandId: 'B06', slug: 'gakuen' },
  { names: ['vα-liv', 'valiv'], brandId: 'B07', slug: 'valiv' },
];

/** ファイル名のローマ字表記ゆれ */
const ROMAJI_ALIASES = {
  liliya: ['lilja'],
  lilja: ['liliya'],
};

const normKey = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const brandKey = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s_!！!]/g, '');

export function brandOfFolder(folder) {
  const key = brandKey(folder);
  return ICON_BRANDS.find((b) => b.names.some((n) => brandKey(n) === key)) || null;
}

export function parseIconName(file) {
  const m = ICON_RE.exec(path.basename(file));
  if (!m) return null;
  return { no: Number(m[1]), romaji: m[2].toLowerCase() };
}

function romajiTokens(character) {
  return String(character.romaji ?? '')
    .split(/[\s\u3000]+/)
    .map(normKey)
    .filter(Boolean);
}

function romajiMatches(character, romaji) {
  const tokens = romajiTokens(character);
  const wanted = [romaji, ...(ROMAJI_ALIASES[romaji] || [])].map(normKey);
  return wanted.some((w) => tokens.includes(w));
}

/** アイコン 1 枚を呼称表キャラへ割り当てる */
export function matchIcon(icon, characters) {
  const inBrand = characters.filter((c) => (c.brandIds || []).includes(icon.brandId));
  const byRomaji = inBrand.filter((c) => romajiMatches(c, icon.romaji));
  if (byRomaji.length === 1) return { character: byRomaji[0], via: 'romaji' };
  if (byRomaji.length > 1) {
    const byNo = byRomaji.filter((c) => c.no === icon.no - 1 || c.no === icon.no);
    if (byNo.length === 1) return { character: byNo[0], via: 'romaji+no' };
    return { character: null, reason: `ローマ字が複数一致: ${byRomaji.map((c) => c.name).join('、')}` };
  }
  const byNo = inBrand.filter((c) => c.no === icon.no - 1);
  if (byNo.length === 1) return { character: byNo[0], via: 'no' };
  return { character: null, reason: '一致するキャラクターがありません' };
}

async function walkIcons(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walkIcons(full)));
      continue;
    }
    const parsed = parseIconName(entry.name);
    if (!parsed) continue;
    out.push({ file: full, folder: path.basename(dir), ...parsed });
  }
  return out;
}

async function openSource(src) {
  const st = await fs.stat(src);
  if (st.isDirectory()) return { dir: src, cleanup: async () => {} };
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'call-icons-'));
  await execFileAsync('ditto', ['-x', '-k', src, tmp]);
  return { dir: tmp, cleanup: () => fs.rm(tmp, { recursive: true, force: true }) };
}

async function main() {
  const { option, flag } = parseArgs(process.argv.slice(2));
  const src = path.resolve(option('--src', DEFAULT_SRC));
  const dryRun = flag('--dry-run');
  if (!dryRun && !(await ensureFfmpeg())) throw new Error('ffmpeg が見つかりません');

  const callFile = path.join(DATA_DIR, 'call-table.json');
  const mapFile = path.join(DATA_DIR, 'character-thumbnails.json');
  const dataset = await readJson(callFile, null);
  const thumbMap = await readJson(mapFile, {});
  const characters = dataset.characters || [];

  const source = await openSource(src);
  try {
    const icons = await walkIcons(source.dir);
    const summary = { linked: 0, unmatched: [], unknownBrand: [], noMismatch: [] };
    const seen = new Map();
    for (const icon of icons) {
      const brand = brandOfFolder(icon.folder);
      const label = `${icon.folder}/${path.basename(icon.file)}`;
      if (!brand) {
        summary.unknownBrand.push(label);
        continue;
      }
      const hit = matchIcon({ ...icon, brandId: brand.brandId }, characters);
      if (!hit.character) {
        summary.unmatched.push(`${label} (${hit.reason})`);
        continue;
      }
      const character = hit.character;
      if (character.no !== null && character.no !== undefined && character.no + 1 !== icon.no && character.no !== icon.no) {
        summary.noMismatch.push(`${label} → ${character.name} (No ${character.no})`);
      }
      const rel = `${brand.slug}/${thumbnailFileName(icon.no)}`;
      if (seen.has(rel)) throw new Error(`同じ配置先が重複しています: ${rel}`);
      seen.set(rel, character.id);
      const web = `${THUMBNAIL_WEB_DIR}/${rel}`;
      const dest = path.join(REPO_ROOT, 'public', web);
      if (!dryRun) {
        await toSquareWebp(icon.file, dest);
        const hostDest = path.join(REPO_ROOT, 'thumb-host', 'public', 'thumbs', brand.slug, `${icon.no}.webp`);
        await fs.mkdir(path.dirname(hostDest), { recursive: true });
        await fs.copyFile(dest, hostDest);
      }
      thumbMap[character.name] = web;
      character.thumb = `${brand.slug}/${icon.no}.webp`;
      summary.linked += 1;
      console.log(`${label} → ${character.id} ${character.name} → ${web}`);
    }
    if (!dryRun) {
      await writeJson(mapFile, thumbMap, { pretty: true });
      await writeJson(callFile, dataset, { pretty: true });
    }
    console.log(`${dryRun ? '[dry-run] ' : ''}紐づけ ${summary.linked} 件`);
    if (summary.unknownBrand.length) console.log(`ブランド不明: ${summary.unknownBrand.join('、')}`);
    if (summary.unmatched.length) console.log(`未一致: ${summary.unmatched.join('、')}`);
    if (summary.noMismatch.length) console.log(`No がずれているが名前で一致: ${summary.noMismatch.join('、')}`);
    if (summary.unknownBrand.length || summary.unmatched.length) process.exitCode = 1;
  } finally {
    await source.cleanup();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
