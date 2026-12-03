#!/usr/bin/env node
/**
 * Notion の画像資料 (image ブロック・ページの cover / icon) を Notion API で一括ダウンロードし、移行用に整えるスクリプト
 *
 * 使い方:
 *   export NOTION_TOKEN=...   # Notion インテグレーションのトークン (引数では受け取りません)
 *   node scripts/download-notion-assets.mjs --page <ページID or URL> [--page ...] [--database <DB ID or URL>] [--out .notion-assets]
 *   node scripts/download-notion-assets.mjs --page <ID> --dry-run          # 件数・合計サイズ見込みだけ表示 (保存しない)
 *   node scripts/download-notion-assets.mjs --page <ID> --webp [--max-dim 1600] [--quality 82]
 *   node scripts/download-notion-assets.mjs --page <ID> --copy-webp         # webp 済みの画像は再エンコードせずコピー
 *
 * 出力 (<out> 既定 .notion-assets/ ・ .gitignore 済み):
 *   files/<sha256 先頭2桁>/<sha256>.<拡張子>   原本 (内容ハッシュで重複排除)
 *   webp/<sha256>.webp                         --webp / --copy-webp 指定時の WebP
 *   manifest.json                              画像ごとの元ページID・タイトル・ブロックID・元ファイル名・保存パス・サイズ
 *
 * 注意:
 *   - 認証は環境変数 NOTION_TOKEN のみ。トークンも署名付き URL (約 1 時間で失効) もログ・manifest には出しません。
 *   - 再実行しても保存済みの画像は再ダウンロードしません (途中で止めても続きから再開できます)。
 *   - 保存先 (Cloudflare Workers / R2) へのアップロードはこのスクリプトの対象外です。
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createNotionApi, scrub } from './lib/notion-api.mjs';
import { DEFAULT_OUT_DIR, assetsOutDirProblem, detectWebpSupport, expandHome, formatBytes, runExport } from './lib/notion-assets.mjs';
import { normUuid } from './lib/notion-public.mjs';

const HELP = `使い方:
  NOTION_TOKEN=... node scripts/download-notion-assets.mjs --page <ページID|URL> [--page ...] [--database <DB ID|URL> ...] [オプション]

  --page <id|url>       対象ページ (複数指定・カンマ区切り可)。子ページ・子データベースも再帰的に辿ります
  --database <id|url>   対象データベース (複数指定可)。各行のページを再帰的に辿ります
  --out <dir>           出力先 (既定: .notion-assets)。リポジトリ内なら .gitignore 済みの場所のみ可
  --dry-run             取得対象の件数と合計サイズ見込みだけ表示 (ダウンロード・書き込みなし)
  --webp                WebP も生成 (ffmpeg + libwebp が無ければ、webp 済み画像のコピーのみ)
  --copy-webp           元から webp の画像は再エンコードせずコピー (ffmpeg が無くても動作)
  --max-dim <px>        --webp の長辺上限 (既定: 1600)
  --quality <1-100>     --webp の品質 (既定: 82)
  --concurrency <n>     同時ダウンロード数 (既定: 4、最大 16)
  --api-concurrency <n> Notion API の同時リクエスト数 (既定: 3、最大 8)
  --limit <n>           先頭から n 件だけ処理 (お試し用)
  -h, --help            このヘルプ`;

const intOption = (name, raw, { min, max }) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} は ${min}〜${max} の整数で指定してください: ${raw}`);
  return n;
};

export function parseCliArgs(argv) {
  const opts = {
    pages: [],
    databases: [],
    out: DEFAULT_OUT_DIR,
    dryRun: false,
    webp: false,
    copyWebp: false,
    maxDim: 1600,
    quality: 82,
    concurrency: 4,
    apiConcurrency: 3,
    limit: 0,
    help: false,
  };
  const value = (i, name) => {
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${name} には値を指定してください`);
    return argv[i + 1];
  };
  const ids = (raw, name) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const id = normUuid(s);
        if (!id) throw new Error(`${name} の ID / URL を解釈できません: ${s}`);
        return id;
      });

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--page') opts.pages.push(...ids(value(i++, a), a));
    else if (a === '--database') opts.databases.push(...ids(value(i++, a), a));
    else if (a === '--out') opts.out = path.resolve(expandHome(value(i++, a)));
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--webp') opts.webp = true;
    else if (a === '--copy-webp') opts.copyWebp = true;
    else if (a === '--max-dim') opts.maxDim = intOption(a, value(i++, a), { min: 16, max: 8192 });
    else if (a === '--quality') opts.quality = intOption(a, value(i++, a), { min: 1, max: 100 });
    else if (a === '--concurrency') opts.concurrency = intOption(a, value(i++, a), { min: 1, max: 16 });
    else if (a === '--api-concurrency') opts.apiConcurrency = intOption(a, value(i++, a), { min: 1, max: 8 });
    else if (a === '--limit') opts.limit = intOption(a, value(i++, a), { min: 1, max: 1_000_000 });
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--token' || a.startsWith('--token=')) throw new Error('トークンは引数では受け取りません。環境変数 NOTION_TOKEN を使ってください');
    else throw new Error(`不明なオプション: ${a}`);
  }
  opts.pages = [...new Set(opts.pages)];
  opts.databases = [...new Set(opts.databases)];
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }
  if (opts.pages.length === 0 && opts.databases.length === 0) throw new Error('--page または --database を 1 つ以上指定してください (--help で使い方)');
  const token = (process.env.NOTION_TOKEN || '').trim();
  if (!token) throw new Error('環境変数 NOTION_TOKEN が設定されていません (README の「Notion 画像資料の一括ダウンロード」を参照)');
  const problem = assetsOutDirProblem(opts.out);
  if (problem) throw new Error(`出力先 (${opts.out}) は使えません: ${problem}`);

  const log = (msg) => console.log(scrub(msg, [token]));
  const api = createNotionApi({ token, concurrency: opts.apiConcurrency, log });
  const webp =
    opts.webp || opts.copyWebp
      ? { copyWebp: opts.copyWebp, maxDim: opts.maxDim, quality: opts.quality, support: await detectWebpSupport() }
      : null;
  if (webp && !webp.support.libwebp) {
    console.warn(
      `WARN: ${webp.support.ffmpeg ? 'ffmpeg に libwebp エンコーダがありません' : 'ffmpeg が見つかりません'}。WebP 変換はせず、webp 済みの画像のコピーだけ行います (原本は保存します)`,
    );
  }

  const controller = new AbortController();
  process.once('SIGINT', () => {
    console.warn('\n中断します。保存済みの分は manifest.json に記録し、次回の実行で続きから再開できます…');
    controller.abort();
  });

  console.log(`${opts.dryRun ? '[dry-run] ' : ''}対象: ページ ${opts.pages.length} 件 / データベース ${opts.databases.length} 件 → ${opts.out}`);
  const result = await runExport({ api, outDir: opts.out, pages: opts.pages, databases: opts.databases, dryRun: opts.dryRun, limit: opts.limit, concurrency: opts.concurrency, webp, signal: controller.signal, log });
  const { stats } = result;

  console.log(`走査: ページ ${result.pages} 件 / データベース ${result.databases} 件`);
  console.log(`検出: 画像 ${result.found} 件 (ブロック ${result.byKind.image} / cover ${result.byKind.cover} / icon ${result.byKind.icon}、Notion 内 ${result.byKind.file} / 外部 ${result.byKind.external})`);
  if (opts.dryRun) {
    console.log(`保存済みでスキップ: ${stats.skipped} 件 / 取得対象: ${stats.toDownload} 件`);
    console.log(`合計サイズ見込み: ${formatBytes(stats.estimatedBytes)}${stats.unknownSize ? ` (サイズ不明 ${stats.unknownSize} 件を除く)` : ''}`);
    console.log('[dry-run] ダウンロード・書き込みは行っていません');
  } else {
    console.log(`保存: ${stats.downloaded} 件 (${formatBytes(stats.bytesDownloaded)}、うち内容重複 ${stats.duplicates} 件) / スキップ (保存済み): ${stats.skipped} 件 / 失敗: ${stats.failed} 件`);
    if (webp) console.log(`WebP: 作成・コピー ${stats.webpReady} 件 / スキップ ${stats.webpSkipped} 件 (理由は manifest の webpNote)`);
    console.log(`manifest: ${path.join(opts.out, 'manifest.json')}`);
  }
  for (const e of result.errors) console.error(`ERROR: ${e.target}: ${scrub(e.message, [token])}`);
  for (const f of result.failures.slice(0, 20)) console.error(`ERROR: ${f.key}: ${f.message}`);
  if (result.failures.length > 20) console.error(`ERROR: ほか ${result.failures.length - 20} 件の失敗 (再実行すると失敗分だけ再試行します)`);
  if (controller.signal.aborted) process.exitCode = 130;
  else if (result.errors.length > 0 || result.failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(scrub(err?.message || err, [process.env.NOTION_TOKEN]));
    process.exit(1);
  });
}
