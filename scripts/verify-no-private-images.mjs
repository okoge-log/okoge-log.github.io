#!/usr/bin/env node
/**
 * 個人用データが「リポジトリ・dist・公開JSON」に混入していないことを検査します。
 *   npm run build && npm run verify:private
 *   IMAGE_OUT_DIR=~/private-images npm run verify:private   (個人用の出力先を使っている場合。--out <dir> も可)
 * 検査内容:
 *   - 個人用画像の実体・パス・ベースURL / 個人用の出力先 (IMAGE_OUT_DIR) の位置
 *   - 画像の枚数・有無 (imageCount・ギャラリー・「画像あり」等) が公開データ/HTMLから推測できないこと
 *   - 歌詞・ジャケット (楽曲DB・アルバムDB) が公開側に出ていないこと
 * 失敗時は終了コード 1。CI の公開デプロイ前にも実行できます。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative } from 'node:path';
import { REPO_ROOT } from './lib/notion-import.mjs';
import { resolveImageOutDir } from './lib/page-images.mjs';

const DIST = process.env.DIST_DIR || 'dist';
const PRIVATE_INDEX_DIR = 'src/data/private';
const OUT = resolveImageOutDir();
const IMAGE_OUT = OUT.dir;
const outRel = relative(REPO_ROOT, IMAGE_OUT);
const outInsideRepo = outRel !== '' && !outRel.startsWith('..') && !isAbsolute(outRel);
const NOTION_IMAGE_HOSTS = /prod-files-secure|file\.notion\.so|s3\.us-west-2\.amazonaws\.com\/secure\.notion/;
const TEXT_EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.xml', '.txt', '.svg', '.map', '.webmanifest']);
const IMAGE_EXT = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.avif']);

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok, detail });
const warn = (name, detail = '') => results.push({ name, ok: true, warn: true, detail });

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

const tracked = execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean);

// 1) git 管理下に個人用データ・画像出力が無い
const outPrefix = outInsideRepo ? `${outRel}/` : 'image-out/';
const trackedPrivate = tracked.filter(
  (f) => f.startsWith(`${PRIVATE_INDEX_DIR}/`) || f.startsWith('image-out/') || f.startsWith(outPrefix) || /\.private\.json$/.test(f) || /(^|\/)(lyrics|歌詞)[^/]*\.(json|csv|txt|md)$/i.test(f),
);
check('git 管理下に src/data/private・個人用出力先・*.private.json・歌詞ファイルが無い', trackedPrivate.length === 0, trackedPrivate.slice(0, 5).join(', '));

// 1b) 個人用画像の出力先 (IMAGE_OUT_DIR / --out) の位置
if (OUT.problem) {
  check(`個人用画像の出力先 (${IMAGE_OUT}) が安全な場所にある`, false, OUT.problem);
} else if (outInsideRepo && OUT.explicit) {
  warn(`個人用画像の出力先 (${IMAGE_OUT}) がリポジトリ内です (.gitignore 済みで git には入りません)`, 'リポジトリの外 (例: ~/private-images) への退避を推奨します');
} else {
  check(`個人用画像の出力先 (${outInsideRepo ? 'リポジトリ内の既定 image-out/' : 'リポジトリ外'}) が安全な場所にある`, true);
}

// 2) git 管理下の画像は public/ 配下のみ (サイト用アイコン等) で、巨大なファイルが無い
const trackedImages = tracked.filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()));
const strayImages = trackedImages.filter((f) => !f.startsWith('public/'));
const bigImages = trackedImages.filter((f) => statSync(f).size > 300 * 1024);
check('git 管理下の画像が public/ 以外に無い', strayImages.length === 0, strayImages.slice(0, 5).join(', '));
check('git 管理下に 300KB を超える画像が無い', bigImages.length === 0, bigImages.slice(0, 5).join(', '));

// ---- 公開データ (git 管理下) の検査: 画像の枚数・有無 / 歌詞・ジャケット / Notion 画像URL ----
// ライトは自作イラスト (公開用画像) なので、枚数・有無の検査対象から外す。
const trackedData = tracked.filter((f) => /^src\/data\/[^/]+\.json$/.test(f) && !/^src\/data\/(lights\.|image-visibility)/.test(f) && f !== 'src/data/music-links.json');
const COUNT_KEYS = /"(imageCount|imagesCount|imageTotal|totalImages|galleryCount|photoCount|privateImageCount|privateCount|hasImages?|hasPrivateImages?|withImages?|withPrivateImages?|imageFlag|imageNum)"\s*:/;
const COUNT_STATS = /"images"\s*:\s*\{[^}]*"(private|public|fetched|origBytes|savedBytes|sampledImages)"\s*:/;
const MUSIC_BAD_KEYS = /"(lyrics?|lyricsText|jacket|jacketImage|jacketPath|artwork|albumArtwork|artworkPath|cover|coverImage|coverPath)"\s*:/;
const countLeaks = [];
const musicLeaks = [];
const notionImg = [];
for (const f of trackedData) {
  const body = readFileSync(f, 'utf8');
  if (COUNT_KEYS.test(body) || COUNT_STATS.test(body)) countLeaks.push(f);
  if (/(songs|albums|music-creators)(\.meta)?\.json$/.test(f) && MUSIC_BAD_KEYS.test(body)) musicLeaks.push(f);
  if (NOTION_IMAGE_HOSTS.test(body)) notionImg.push(f);
}
check('git 管理下のデータに画像枚数・画像あり系のキー (imageCount・withImages・images 集計 等) が無い', countLeaks.length === 0, countLeaks.join(', '));
check('git 管理下の楽曲・アルバム・クリエイターのデータに歌詞・ジャケット系のキーが無い', musicLeaks.length === 0, musicLeaks.join(', '));
check('git 管理下のデータに Notion 画像ホストの URL が無い', notionImg.length === 0, notionImg.join(', '));

// 楽曲・アルバム・クリエイターの公開データはキーを許可リスト方式で検査 (想定外のキー=歌詞・ジャケット等の混入を検出)
const MUSIC_KEYS = {
  songs: ['id', 'name', 'reading', 'trackNo', 'albumIds', 'albumNames', 'seriesNames', 'characters', 'units', 'composerIds', 'lyricistIds', 'arrangerIds', 'composerText', 'lyricistText', 'arrangerText', 'unitCredit', 'artistAlias', 'solo', 'instrumental', 'originalTypes', 'baseIds', 'groupId', 'trackType', 'isOriginal', 'allStars', 'date', 'order', 'video', 'shop'],
  albums: ['id', 'name', 'reading', 'seriesNames', 'subSeries', 'url', 'date', 'order', 'characters', 'units', 'songIds', 'text', 'video', 'shop', 'drama'],
  'music-creators': ['id', 'name', 'reading', 'counts', 'aliases', 'nameChangeDate'],
};
function unexpectedMusicKeys(file) {
  const name = file.replace(/^.*\//, '').replace(/\.json$/, '');
  const allowed = MUSIC_KEYS[name];
  if (!allowed) return [];
  const rows = JSON.parse(readFileSync(file, 'utf8'));
  const bad = new Set();
  for (const r of Array.isArray(rows) ? rows : []) for (const k of Object.keys(r)) if (!allowed.includes(k)) bad.add(k);
  return [...bad];
}
const badMusicShape = [];
for (const f of ['src/data/songs.json', 'src/data/albums.json', 'src/data/music-creators.json'].filter(existsSync)) {
  const bad = unexpectedMusicKeys(f);
  if (bad.length) badMusicShape.push(`${f}: ${bad.join(', ')}`);
}
check('楽曲・アルバム・クリエイターのデータが許可されたキーだけで構成されている', badMusicShape.length === 0, badMusicShape.join('\n'));

// 3) 個人用の相対パス索引から禁止文字列を集める
const privatePaths = new Set();
const privateFolders = new Set();
for (const f of walk(PRIVATE_INDEX_DIR).filter((p) => p.endsWith('.images.json'))) {
  const json = JSON.parse(readFileSync(f, 'utf8'));
  for (const byRow of Object.values(json))
    for (const path of Object.values(byRow)) {
      privatePaths.add(path);
      privateFolders.add(path.split('/')[0]);
    }
}
const hasIndex = privatePaths.size > 0;

// 4) 個人用ベースURL (環境変数 / .env 系) を集める
const baseUrls = new Set();
const addUrl = (v) => v && v.trim().length > 8 && baseUrls.add(v.trim().replace(/\/+$/, ''));
addUrl(process.env.PUBLIC_R2_PRIVATE_BASE_URL);
for (const f of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  if (!existsSync(f)) continue;
  const m = readFileSync(f, 'utf8').match(/^PUBLIC_R2_PRIVATE_BASE_URL\s*=\s*(.+)$/m);
  if (m) addUrl(m[1].replace(/^["']|["']$/g, ''));
}

if (!existsSync(DIST)) {
  check('dist が存在する (先に npm run build)', false);
} else {
  const files = walk(DIST);
  const textFiles = files.filter((p) => TEXT_EXT.has(extname(p).toLowerCase()));

  // 5) dist に個人用画像の実体 (同一ハッシュ) が無い
  const privateHashes = new Map();
  for (const f of walk(join(IMAGE_OUT, 'private')).filter((p) => IMAGE_EXT.has(extname(p).toLowerCase()))) privateHashes.set(sha(f), f);
  const distImages = files.filter((p) => IMAGE_EXT.has(extname(p).toLowerCase()));
  const leakedBodies = distImages.filter((p) => privateHashes.has(sha(p)));
  check(`dist に個人用画像の実体が無い (dist内の画像 ${distImages.length} 枚 / 照合対象の個人用画像 ${privateHashes.size} 枚)`, leakedBodies.length === 0, leakedBodies.slice(0, 5).join(', '));

  // 6) dist のテキストに個人用パス・ベースURLが無い
  const pathRe = /[0-9a-f]{24}\/\d+\.webp/g;
  const leakedPaths = [];
  const leakedUrls = [];
  const privatePrefixed = [];
  for (const f of textFiles) {
    const body = readFileSync(f, 'utf8');
    for (const m of body.matchAll(pathRe)) if (privateFolders.has(m[0].split('/')[0])) leakedPaths.push(`${f}: ${m[0]}`);
    for (const u of baseUrls) if (body.includes(u)) leakedUrls.push(`${f}: (個人用ベースURL)`);
    if (f.startsWith(`${DIST}/data/`) && /["']private\//.test(body)) privatePrefixed.push(f);
  }
  check(
    hasIndex ? `dist のテキストに個人用パスが無い (索引 ${privatePaths.size} 件と照合)` : 'dist のテキストに個人用パスが無い (個人用索引なし = 公開ビルド相当。索引のある環境でも再実行してください)',
    leakedPaths.length === 0,
    leakedPaths.slice(0, 5).join('\n'),
  );
  check(
    baseUrls.size > 0 ? 'dist に PUBLIC_R2_PRIVATE_BASE_URL の値が無い' : 'PUBLIC_R2_PRIVATE_BASE_URL は未設定 (公開ビルドとして正しい状態)',
    leakedUrls.length === 0,
    leakedUrls.slice(0, 5).join('\n'),
  );
  check('公開JSON (dist/data/*.json) に private/ から始まるパスが無い', privatePrefixed.length === 0, privatePrefixed.join(', '));

  // 7) 公開 JSON が API 想定の形で、個人用の画像パスを含まない (publicImages だけ)
  const badJson = [];
  for (const f of files.filter((p) => p.startsWith(`${DIST}/data/`) && p.endsWith('.json'))) {
    const body = readFileSync(f, 'utf8');
    if (/"privateImages"|"imagePaths"|"privatePath"/.test(body)) badJson.push(f);
  }
  check('公開JSONに個人用画像のキー (privateImages 等) が無い', badJson.length === 0, badJson.join(', '));

  // 8) 画像の枚数・有無が公開データ/HTML から推測できない
  const distData = files.filter((p) => p.startsWith(`${DIST}/data/`) && p.endsWith('.json') && !/\/lights\.json$/.test(p));
  const countKeyLeaks = distData.filter((f) => COUNT_KEYS.test(readFileSync(f, 'utf8')) || COUNT_STATS.test(readFileSync(f, 'utf8')));
  check('公開JSON (dist/data) に画像枚数・画像あり系のキー (imageCount 等) が無い', countKeyLeaks.length === 0, countKeyLeaks.join(', '));

  const countTextRe = /画像\s*\d+\s*枚|\d+\s*枚\s*[(（]?個人用|\d+\s*枚の個人用|個人用画像\s*[(（]?\d+/;
  const countTextLeaks = textFiles.filter((f) => !/\/lights\//.test(f) && countTextRe.test(readFileSync(f, 'utf8')));
  check('dist のテキストに個人用画像の枚数表記 (「画像 N 枚(個人用)」等) が無い', countTextLeaks.length === 0, countTextLeaks.slice(0, 5).join(', '));

  // 画像ギャラリー・手元画像パネルは「公開用画像のある行」の詳細ページにだけ出てよい (docs/manifests/<db>.public.json と照合)
  const publicRows = (db) => {
    const f = `docs/manifests/${db}.public.json`;
    return existsSync(f) ? new Set((JSON.parse(readFileSync(f, 'utf8')).files || []).map((x) => x.rowId)) : new Set();
  };
  const galleryLeaks = [];
  for (const db of ['costumes', 'documents', 'cards', 'manga', 'albums', 'stories', 'series']) {
    const allowed = publicRows(db);
    for (const f of files.filter((p) => p.startsWith(`${DIST}/${db}/`) && p.endsWith('/index.html'))) {
      const id = f.slice(`${DIST}/${db}/`.length, -'/index.html'.length);
      if (!id || id.includes('/')) continue;
      const body = readFileSync(f, 'utf8');
      if (/id="gallery"|data-local-key|ファイル名の例|id="local-/.test(body) && !allowed.has(id)) galleryLeaks.push(f);
    }
  }
  check('個人用画像のギャラリー・手元画像パネルが公開HTMLに出ていない (公開用画像のある行のみ可)', galleryLeaks.length === 0, galleryLeaks.slice(0, 5).join('\n'));

  // 9) 歌詞・ジャケットが公開側に出ていない
  const musicKeyLeaks = distData.filter((f) => MUSIC_BAD_KEYS.test(readFileSync(f, 'utf8')));
  check('公開JSON (dist/data) に歌詞・ジャケット系のキー (lyrics・jacket・artwork 等) が無い', musicKeyLeaks.length === 0, musicKeyLeaks.join(', '));
  const badDistMusic = [];
  for (const f of distData.filter((p) => /\/(songs|albums|music-creators)\.json$/.test(p))) {
    const bad = unexpectedMusicKeys(f);
    if (bad.length) badDistMusic.push(`${f}: ${bad.join(', ')}`);
  }
  check('公開JSON (dist/data) の楽曲・アルバム・クリエイターが許可されたキーだけで構成されている', badDistMusic.length === 0, badDistMusic.join('\n'));
  const dataNotion = textFiles.filter((f) => NOTION_IMAGE_HOSTS.test(readFileSync(f, 'utf8')));
  check('dist に Notion 画像ホストの URL が無い', dataNotion.length === 0, dataNotion.slice(0, 5).join(', '));
  const jacketFiles = files.filter((p) => IMAGE_EXT.has(extname(p).toLowerCase()) && /(jacket|artwork|album-?cover)/i.test(p));
  check('dist にジャケット画像らしきファイルが無い', jacketFiles.length === 0, jacketFiles.slice(0, 5).join(', '));

  // 手元に歌詞ファイル (src/data/private/lyrics.json) がある環境では、歌詞の断片が dist に無いことも照合する
  const lyricsFile = join(PRIVATE_INDEX_DIR, 'lyrics.json');
  if (existsSync(lyricsFile)) {
    const lyrics = JSON.parse(readFileSync(lyricsFile, 'utf8'));
    const fragments = new Set();
    for (const text of Object.values(lyrics)) {
      const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 10);
      for (const l of lines.sort((a, b) => b.length - a.length).slice(0, 3)) fragments.add(l);
    }
    const bodies = textFiles.map((f) => [f, readFileSync(f, 'utf8')]);
    const hit = [];
    for (const frag of fragments) {
      const esc = frag.replace(/&/g, '&amp;');
      for (const [f, body] of bodies) if (body.includes(frag) || body.includes(esc)) { hit.push(`${f}: (歌詞の一部)`); break; }
    }
    check(`dist のテキストに歌詞の断片が無い (歌詞 ${Object.keys(lyrics).length} 曲 / 照合断片 ${fragments.size} 件)`, hit.length === 0, hit.slice(0, 5).join('\n'));
  } else {
    check('歌詞ファイルが手元に無い (公開ビルド相当。歌詞のある環境でも再実行してください)', true);
  }
}

let failed = 0;
for (const r of results) {
  console.log(`${r.warn ? 'WARN' : r.ok ? 'OK  ' : 'NG  '} ${r.name}${(r.ok && !r.warn) || !r.detail ? '' : `\n     ${r.detail.split('\n').join('\n     ')}`}`);
  if (!r.ok) failed++;
}
console.log(failed === 0 ? '\n結果: すべて合格' : `\n結果: ${failed} 件が不合格`);
process.exit(failed === 0 ? 0 : 1);
