#!/usr/bin/env node
/**
 * ブログ用画像を最適化して Cloudflare R2 (公開バケット) へアップロードし、記事に貼る Markdown を出力する。
 *
 *   npm run img -- <画像ファイル...> [--alt <代替テキスト>] [--dry-run]
 *   npm run img -- --dir <フォルダ> [--dry-run]
 *
 * オプション:
 *   --dir <フォルダ>     フォルダ直下の画像すべて (サブフォルダ・シンボリックリンクは対象外)
 *   --alt <文字列>       Markdown の代替テキスト (既定: 元のファイル名から拡張子を除いたもの)
 *   --max-dim <px>       長辺の上限 (既定 1600)。gif / svg は変換しない
 *   --quality <1-100>    WebP の品質 (既定 82)
 *   --date <yyyy-mm>     保存キーの年月 (既定: ファイルの更新日時。同じファイルなら再実行しても同じキーになる)
 *   --max-input-mb <MB>  入力ファイルの上限 (既定 20)
 *   --force              R2 に同じキーがあっても上書きする
 *   --no-clipboard       クリップボードへコピーしない (コピーは macOS の pbcopy があるときだけ)
 *   --dry-run            検証と保存キーの表示だけ。変換・通信・コピーは行わない (認証情報も不要)
 *
 * 環境変数 (.env / .env.local も読み込む。コード・ログ・コミットには出さない。.env.example を参照):
 *   R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET  (必須。R2_ENDPOINT は任意)
 *   PUBLIC_R2_BASE_URL   公開 URL の基準 (resolveImageUrl と共通)
 *
 * 保存キー: blog/<yyyy>/<mm>/<元ファイル内容の SHA-256 先頭8桁>-<スラッグ>.<webp|gif|svg>
 * 標準出力には Markdown だけを出し、進捗・警告は標準エラー出力に出す。
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createR2Client, r2ConfigFromEnv } from './lib/r2-client.mjs';
import { METHOD_LABELS, WEBP_INSTALL_HINT, canConvert, createWebpConverter, detectWebpSupport, parseImageSize } from './lib/webp.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg']);
const KEY_RE = /^blog\/\d{4}\/(0[1-9]|1[0-2])\/[0-9a-f]{8}-[a-z0-9]+(-[a-z0-9]+)*\.(webp|gif|svg)$/;
const CONTENT_TYPES = { '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
const CACHE_CONTROL = 'public, max-age=31536000, immutable';
const DEFAULTS = { maxDim: 1600, quality: 82, maxInputMb: 20 };

export class UsageError extends Error {}

/**
 * 利用できる最良の手段 (ffmpeg → cwebp → sharp) で webp へ変換する。support は最初の 1 回だけ検出する。
 * 戻り値: { backend, bytes }
 */
export function createOptimizer({ detect = detectWebpSupport, createConverter = createWebpConverter } = {}) {
  let support = null;
  return async (src, dest, { maxDim, quality }) => {
    support ??= await detect();
    const method = support.method;
    if (!method) {
      throw new Error(`WebP 変換に使える手段がありません (ffmpeg の libwebp / cwebp / sharp)。次のいずれかを導入してください:\n${WEBP_INSTALL_HINT.split('\n').slice(0, 3).join('\n')}`);
    }
    if (!canConvert(method, path.extname(src).toLowerCase())) {
      throw new Error(`${METHOD_LABELS[method]} では ${path.extname(src)} を再変換できません: ${path.basename(src)} (ffmpeg か sharp を使える環境で実行してください)`);
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await createConverter(method)(src, dest, { maxDim, quality });
    return { backend: METHOD_LABELS[method], bytes: (await fs.stat(dest)).size };
  };
}

export function parseArgs(argv) {
  const opts = { files: [], dir: '', alt: '', dryRun: false, force: false, clipboard: true, date: '', help: false, ...DEFAULTS };
  const value = (i, name) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new UsageError(`${name} には値を指定してください`);
    return argv[i + 1];
  };
  const number = (i, name, min, max) => {
    const n = Number(value(i, name));
    if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`${name} は ${min}〜${max} の整数で指定してください`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--no-clipboard') opts.clipboard = false;
    else if (a === '--dir') opts.dir = value(i++, a);
    else if (a === '--alt') opts.alt = value(i++, a);
    else if (a === '--date') {
      opts.date = value(i++, a);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(opts.date)) throw new UsageError('--date は yyyy-mm の形式で指定してください (例: 2026-12)');
    } else if (a === '--max-dim') opts.maxDim = number(i++, a, 64, 8000);
    else if (a === '--quality') opts.quality = number(i++, a, 1, 100);
    else if (a === '--max-input-mb') opts.maxInputMb = number(i++, a, 1, 200);
    else if (a.startsWith('-')) throw new UsageError(`不明なオプションです: ${a}`);
    else opts.files.push(a);
  }
  if (!opts.help && opts.files.length === 0 && !opts.dir) throw new UsageError('画像ファイル (または --dir <フォルダ>) を指定してください');
  return opts;
}

/** 危険なパス表記 (.. セグメント・NUL・制御文字) を拒否する。問題があれば理由の文字列を返す */
export function unsafePathReason(p) {
  if (/[\u0000-\u001f\u007f]/.test(p)) return '制御文字を含むパスは使えません';
  if (p.split(/[\\/]+/).includes('..')) return '".." を含むパスは使えません';
  return '';
}

/** 内容から画像の種類を判定する (拡張子の偽装チェック用)。判別不能は '' */
export function sniffType(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.toString('latin1', 0, 6))) return 'gif';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/<svg[\s>]/i.test(buf.subarray(0, 4096).toString('utf8'))) return 'svg';
  return '';
}

const EXT_TYPE = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp', '.gif': 'gif', '.svg': 'svg' };

/** ファイル名 (拡張子なし) を [a-z0-9-] のスラッグへ。英数字が無い名前 (日本語のみ等) は "image" */
export function slugify(name) {
  const s = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s || 'image';
}

export const contentHash8 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 8);

export function buildKey({ hash8, slug, ext, year, month }) {
  const key = `blog/${year}/${month}/${hash8}-${slug}.${ext}`;
  if (!KEY_RE.test(key)) throw new Error(`保存キーが規則に合いません: ${key}`);
  return key;
}

const two = (n) => String(n).padStart(2, '0');

/** 1 ファイルを検証して { ok, errors, plan } を返す (変換・通信はしない) */
export async function inspectFile(file, opts) {
  const errors = [];
  const label = path.basename(file) || file;
  const bad = unsafePathReason(file);
  if (bad) return { ok: false, errors: [`${label}: ${bad}`] };
  const abs = path.resolve(file);
  const name = path.basename(abs);
  if (name.length > 200) errors.push(`${label}: ファイル名が長すぎます (200 文字以内)`);
  const ext = path.extname(name).toLowerCase();
  if (!ALLOWED_EXTS.has(ext)) errors.push(`${label}: 対応していない拡張子です (${[...ALLOWED_EXTS].join(' ')} のみ)`);
  const st = await fs.lstat(abs).catch(() => null);
  if (!st) return { ok: false, errors: [...errors, `${label}: ファイルが見つかりません`] };
  if (st.isSymbolicLink()) return { ok: false, errors: [...errors, `${label}: シンボリックリンクは使えません`] };
  if (!st.isFile()) return { ok: false, errors: [...errors, `${label}: 通常のファイルではありません`] };
  if (st.size === 0) errors.push(`${label}: 空のファイルです`);
  if (st.size > opts.maxInputMb * 1024 * 1024) {
    errors.push(`${label}: サイズが上限 (${opts.maxInputMb}MB) を超えています (${(st.size / 1024 / 1024).toFixed(1)}MB)`);
  }
  if (errors.length) return { ok: false, errors };

  const buf = await fs.readFile(abs);
  const type = sniffType(buf);
  if (type !== EXT_TYPE[ext]) errors.push(`${label}: 拡張子 (${ext}) と中身の形式が一致しません`);
  if (ext === '.svg' && /<script|javascript:|\son\w+\s*=/i.test(buf.toString('utf8'))) {
    errors.push(`${label}: スクリプトを含む SVG はアップロードできません`);
  }
  if (errors.length) return { ok: false, errors };

  const convert = ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp';
  const size = convert ? parseImageSize(buf) : null;
  const needsResize = Boolean(size && Math.max(size.width, size.height) > opts.maxDim);
  const passthrough = ext === '.webp' && !needsResize;
  const outExt = convert ? 'webp' : ext.slice(1);
  const when = opts.date ? { year: opts.date.slice(0, 4), month: opts.date.slice(5, 7) } : { year: String(st.mtime.getFullYear()), month: two(st.mtime.getMonth() + 1) };
  const stem = path.basename(name, path.extname(name));
  const key = buildKey({ hash8: contentHash8(buf), slug: slugify(stem), ext: outExt, ...when });
  return {
    ok: true,
    errors: [],
    plan: {
      abs,
      name,
      alt: opts.alt || stem,
      key,
      outExt,
      convert: convert && !passthrough,
      sourceBytes: st.size,
      source: buf,
      contentType: CONTENT_TYPES[`.${outExt}`],
    },
  };
}

async function collectFiles(opts) {
  const files = [...opts.files];
  if (opts.dir) {
    const bad = unsafePathReason(opts.dir);
    if (bad) throw new UsageError(`--dir: ${bad}`);
    const entries = await fs.readdir(path.resolve(opts.dir), { withFileTypes: true }).catch(() => null);
    if (!entries) throw new UsageError(`--dir のフォルダが見つかりません: ${opts.dir}`);
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
      if (e.name.startsWith('.') || !e.isFile()) continue;
      if (ALLOWED_EXTS.has(path.extname(e.name).toLowerCase())) files.push(path.join(opts.dir, e.name));
    }
  }
  if (files.length === 0) throw new UsageError(`対象の画像がありません: ${opts.dir}`);
  return files;
}

/** Markdown の代替テキストで壊れる文字を無害化する */
export const escapeAlt = (alt) => alt.replace(/[\r\n]+/g, ' ').replace(/([\\[\]])/g, '\\$1');

export function publicUrl(base, key) {
  const b = (base ?? '').trim().replace(/\/+$/, '');
  return b ? `${b}/${key}` : `<PUBLIC_R2_BASE_URL>/${key}`;
}

/** macOS の pbcopy があるときだけコピーする。コピーしたら true */
export function copyToClipboard(text) {
  if (process.platform !== 'darwin') return false;
  const r = spawnSync('pbcopy', { input: text });
  return !r.error && r.status === 0;
}

function loadDotEnv(env) {
  if (env !== process.env) return;
  for (const f of ['.env.local', '.env']) {
    const p = path.join(REPO_ROOT, f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
}

/**
 * 本体。依存はすべて deps で差し替え可能 (テストでは通信なし・変換ツールなしで動かす)。
 *   deps.client   { exists(key), put(key, body, meta) }
 *   deps.optimize (src, dest, { maxDim, quality }) => Promise<{ backend, bytes }>
 *   deps.clipboard(text) => boolean
 * 戻り値: { markdown: string[], results: [...] }。検証エラーは UsageError / Error を投げる。
 */
export async function run(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const log = deps.log ?? ((m) => console.error(m));
  const opts = parseArgs(argv);
  if (opts.help) {
    const source = await fs.readFile(fileURLToPath(import.meta.url), 'utf8');
    log(/\/\*\*([\s\S]*?)\*\//.exec(source)[1].replace(/^ \* ?/gm, '').trim());
    return { markdown: [], results: [] };
  }

  const files = await collectFiles(opts);
  const plans = [];
  const errors = [];
  const seen = new Map();
  for (const f of files) {
    const r = await inspectFile(f, opts);
    if (!r.ok) errors.push(...r.errors);
    else if (seen.has(r.plan.key)) log(`スキップ (同じ内容・同じ名前): ${r.plan.name}`);
    else {
      seen.set(r.plan.key, true);
      plans.push(r.plan);
    }
  }
  if (errors.length) throw new UsageError(`入力の検証に失敗しました (1 件もアップロードしていません):\n${errors.map((e) => `  - ${e}`).join('\n')}`);

  const base = env.PUBLIC_R2_BASE_URL;
  if (!(base ?? '').trim()) log('警告: PUBLIC_R2_BASE_URL が未設定です。Markdown の URL はプレースホルダーになります');

  const markdown = [];
  const results = [];
  const mdOf = (p) => `![${escapeAlt(p.alt)}](${publicUrl(base, p.key)})`;

  if (opts.dryRun) {
    for (const p of plans) {
      const action = p.convert ? `長辺 ${opts.maxDim}px 以内の webp へ変換` : '変換せずそのまま';
      log(`[dry-run] ${p.name} (${(p.sourceBytes / 1024).toFixed(0)}KB) -> ${p.key} (${action})`);
      markdown.push(mdOf(p));
      results.push({ key: p.key, status: 'dry-run' });
    }
    log('[dry-run] 変換・アップロード・クリップボードへのコピーは行っていません');
    (deps.stdout ?? console.log)(markdown.join('\n'));
    return { markdown, results };
  }

  const client = deps.client ?? createR2Client(r2ConfigFromEnv(env));
  const optimize = deps.optimize ?? createOptimizer();
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'okoge-img-'));
  try {
    for (const p of plans) {
      let status = 'skipped';
      if (opts.force || !(await client.exists(p.key))) {
        let body = p.source;
        if (p.convert) {
          const dest = path.join(tmp, `${path.basename(p.key)}`);
          const out = await optimize(p.abs, dest, { maxDim: opts.maxDim, quality: opts.quality });
          body = await fs.readFile(dest);
          log(`最適化: ${p.name} ${(p.sourceBytes / 1024).toFixed(0)}KB -> ${(body.length / 1024).toFixed(0)}KB (${out.backend})`);
        }
        await client.put(p.key, body, { contentType: p.contentType, cacheControl: CACHE_CONTROL });
        status = 'uploaded';
        log(`アップロード: ${p.key} (${(body.length / 1024).toFixed(0)}KB)`);
      } else {
        log(`既に存在するためスキップ: ${p.key}`);
      }
      markdown.push(mdOf(p));
      results.push({ key: p.key, status });
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }

  const text = markdown.join('\n');
  (deps.stdout ?? console.log)(text);
  if (opts.clipboard && markdown.length) {
    const copied = (deps.clipboard ?? copyToClipboard)(text);
    if (copied) log('Markdown をクリップボードにコピーしました');
  }
  const uploaded = results.filter((r) => r.status === 'uploaded').length;
  log(`完了: アップロード ${uploaded} 件 / スキップ ${results.length - uploaded} 件`);
  log('フロントマターの thumbnail には URL のかわりに blog/… から始まるキーだけでも指定できます');
  return { markdown, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  loadDotEnv(process.env);
  run(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof UsageError ? err.message : `エラー: ${err.message || err}`);
    process.exit(1);
  });
}
