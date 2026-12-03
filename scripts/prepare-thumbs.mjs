#!/usr/bin/env node
/**
 * 呼称表サムネイル (thumb-host/public/thumbs/<brand-slug>/<No>.webp) の配置・変換・安全性検証・デプロイスクリプト
 *
 * 使い方:
 *   # 1) 元画像フォルダから長辺 200px 以下の WebP へ変換して thumb-host/public/thumbs/<brand-slug>/ へ配置 (--brand 必須)
 *   node scripts/prepare-thumbs.mjs --src ~/downloads/thumbs --brand sidem [--max-dim 200] [--quality 82] [--copy-webp] [--dry-run]
 *
 *   # 2) 配置済みサムネイルと設定の公開安全性を検証
 *   node scripts/prepare-thumbs.mjs --check [--brand sidem] [--expect-max 54] [--max-kb 100]
 *
 *   # 3) 検証を通したうえで Cloudflare Workers へデプロイ
 *   node scripts/prepare-thumbs.mjs --deploy [--brand sidem] [--expect-max 54] [--dry-run]
 *
 * 注意:
 *   - 実サムネイル画像は公開リポジトリにコミットしません (.gitignore で除外)。
 *   - 配置は thumbs/<brand-slug>/<No>.webp (brand-slug は英小文字・数字・ハイフンのみの 1 段)。
 *     ファイル名本体は ^[1-9]\d*\.webp$ (例: sidem/1.webp〜sidem/54.webp)。thumbs 直下への配置は不合格です。
 *   - --expect-max はブランド単位で数えます (--brand 指定時はそのブランドだけ、未指定時は存在する各ブランドフォルダ)。
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { convertToWebp, ensureFfmpeg } from './lib/local-images.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THUMB_HOST_DIR = path.join(REPO_ROOT, 'thumb-host');
const THUMBS_DIR = path.join(THUMB_HOST_DIR, 'public', 'thumbs');
const SRC_EXTS = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif']);
export const VALID_NAME_RE = /^[1-9]\d*\.webp$/;
export const BRAND_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export const isValidBrandSlug = (slug) => typeof slug === 'string' && BRAND_SLUG_RE.test(slug);

/** サムネイル配置ディレクトリを走査し、<brand-slug>/<No>.webp 以外を違反として報告する (純粋なファイル走査・検証) */
export async function scanThumbsDir(thumbsDir, { maxKb = 100, expectMax = 0, brand = '' } = {}) {
  const errors = [];
  const warnings = [];
  const brands = new Map();
  let totalBytes = 0;
  let imageCount = 0;
  const rel = (...parts) => ['thumb-host/public/thumbs', ...parts].join('/');
  const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });

  const entries = await fs.readdir(thumbsDir, { withFileTypes: true }).catch(() => []);
  for (const e of entries.sort((a, b) => byName(a.name, b.name))) {
    if (e.name === 'README.md' || e.name.startsWith('.')) continue;
    if (!e.isDirectory()) {
      errors.push(`thumbs 直下へのファイル配置は不可です (thumbs/<brand-slug>/<No>.webp に置いてください): ${rel(e.name)}`);
      continue;
    }
    if (!isValidBrandSlug(e.name)) {
      errors.push(`ブランドフォルダ名が不正です (英小文字・数字・ハイフンのみ): ${rel(e.name)}/`);
      continue;
    }
    const nums = new Set();
    const children = await fs.readdir(path.join(thumbsDir, e.name), { withFileTypes: true });
    for (const c of children.sort((a, b) => byName(a.name, b.name))) {
      if (c.name.startsWith('.')) continue;
      if (c.isDirectory()) {
        errors.push(`ブランドフォルダ内のネストは不可です (1 段のみ): ${rel(e.name, c.name)}/`);
        continue;
      }
      if (!VALID_NAME_RE.test(c.name)) {
        errors.push(`命名規則違反 (<自然数>.webp 以外): ${rel(e.name, c.name)}`);
        continue;
      }
      const st = await fs.stat(path.join(thumbsDir, e.name, c.name));
      totalBytes += st.size;
      imageCount++;
      nums.add(Number(c.name.replace(/\.webp$/, '')));
      if (st.size > maxKb * 1024) {
        errors.push(`サイズ上限 (${maxKb}KB) 超過: ${e.name}/${c.name} (${Math.round(st.size / 1024)}KB)`);
      }
    }
    brands.set(e.name, nums);
  }

  if (expectMax > 0) {
    for (const [slug, nums] of brands) {
      if (nums.size === 0 || (brand && slug !== brand)) continue;
      const missing = [];
      for (let n = 1; n <= expectMax; n++) if (!nums.has(n)) missing.push(`${slug}/${n}.webp`);
      if (missing.length > 0) {
        warnings.push(`${slug}: 1〜${expectMax} のうち未配置 (${missing.length} 件): ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' …' : ''}`);
      }
    }
  }
  return { errors, warnings, brands, imageCount, totalBytes };
}

function parseArgs(argv) {
  const opts = {
    src: '',
    brand: '',
    check: false,
    deploy: false,
    dryRun: false,
    copyWebp: false,
    maxDim: 200,
    quality: 82,
    maxKb: 100,
    expectMax: 0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--src' && argv[i + 1]) opts.src = path.resolve(argv[++i]);
    else if (a === '--brand') {
      if (!argv[i + 1]) throw new Error('--brand にはブランド slug (例: sidem) を指定してください');
      opts.brand = argv[++i];
    } else if (a === '--check') opts.check = true;
    else if (a === '--deploy') opts.deploy = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--copy-webp') opts.copyWebp = true;
    else if (a === '--max-dim' && argv[i + 1]) opts.maxDim = Number(argv[++i]);
    else if (a === '--quality' && argv[i + 1]) opts.quality = Number(argv[++i]);
    else if (a === '--max-kb' && argv[i + 1]) opts.maxKb = Number(argv[++i]);
    else if (a === '--expect-max' && argv[i + 1]) opts.expectMax = Number(argv[++i]);
    else if (a === '-h' || a === '--help') {
      console.log(`使い方:
  node scripts/prepare-thumbs.mjs --src <元画像フォルダ> --brand <slug> [--max-dim 200] [--quality 82] [--copy-webp] [--dry-run]
  node scripts/prepare-thumbs.mjs --check [--brand <slug>] [--expect-max 54] [--max-kb 100]
  node scripts/prepare-thumbs.mjs --deploy [--brand <slug>] [--expect-max 54] [--max-kb 100] [--dry-run]

  --brand はブランド slug (英小文字・数字・ハイフンのみ・1 段。例: sidem / cinderella / million / shinycolors)。
  --src では必須です。配置先は thumb-host/public/thumbs/<slug>/<No>.webp です (thumbs 直下は不可)。
  --expect-max はブランド単位で数えます (--brand 指定時はそのブランドのみ)。`);
      process.exit(0);
    }
  }
  if (opts.brand && !isValidBrandSlug(opts.brand)) {
    throw new Error(`--brand が不正です: "${opts.brand}" (英小文字・数字・ハイフンのみ、1 段。例: sidem)`);
  }
  if (opts.src && !opts.brand) {
    throw new Error('--src には --brand <slug> が必須です (例: --brand sidem)。thumbs 直下への配置は許可されていません。');
  }
  return opts;
}

async function prepareFromSource(opts) {
  const entries = await fs.readdir(opts.src, { withFileTypes: true }).catch(() => null);
  if (!entries) throw new Error(`元画像フォルダが見つかりません: ${opts.src}`);

  const hasFfmpeg = await ensureFfmpeg();
  if (!hasFfmpeg && !opts.copyWebp) {
    throw new Error('ffmpeg が見つかりません。ffmpeg をインストールするか、WebP 済み画像なら --copy-webp を付けてください。');
  }

  const brandDir = path.join(THUMBS_DIR, opts.brand);
  const brandRel = `thumb-host/public/thumbs/${opts.brand}`;
  if (!opts.dryRun) await fs.mkdir(brandDir, { recursive: true });

  const files = entries
    .filter((e) => e.isFile() && SRC_EXTS.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

  let converted = 0;
  let copied = 0;
  const skipped = [];

  for (const name of files) {
    const ext = path.extname(name).toLowerCase();
    const stem = path.basename(name, ext);
    // 先頭ゼロ (01.webp 等) があれば自然数へ正規化 (1.webp)
    const m = /^0*([1-9]\d*)$/.exec(stem);
    if (!m) {
      skipped.push(name);
      continue;
    }
    const outName = `${m[1]}.webp`;
    const srcPath = path.join(opts.src, name);
    const destPath = path.join(brandDir, outName);

    if (opts.dryRun) {
      console.log(`[dry-run] ${name} -> ${brandRel}/${outName}`);
      converted++;
      continue;
    }

    if (ext === '.webp' && (opts.copyWebp || !hasFfmpeg)) {
      await fs.copyFile(srcPath, destPath);
      copied++;
    } else {
      await convertToWebp(srcPath, destPath, { maxDim: opts.maxDim, quality: opts.quality });
      converted++;
    }
  }

  console.log(`配置完了: 変換 ${converted} 件 / コピー ${copied} 件 / 命名不一致スキップ ${skipped.length} 件`);
  if (skipped.length) {
    console.warn(`命名不一致でスキップしたファイル: ${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? ' …' : ''}`);
  }
}

async function checkThumbHost(opts) {
  const errors = [];
  const warnings = [];

  // 1) 設定ファイル検査
  const wranglerPath = path.join(THUMB_HOST_DIR, 'wrangler.jsonc');
  const robotsPath = path.join(THUMB_HOST_DIR, 'public', 'robots.txt');
  const headersPath = path.join(THUMB_HOST_DIR, 'public', '_headers');

  const wranglerText = await fs.readFile(wranglerPath, 'utf8').catch(() => '');
  if (!wranglerText || !wranglerText.includes('./public')) {
    errors.push('thumb-host/wrangler.jsonc が不足または assets.directory "./public" が未設定です');
  }

  const robotsText = await fs.readFile(robotsPath, 'utf8').catch(() => '');
  if (!/Disallow:\s*\//i.test(robotsText)) {
    errors.push('thumb-host/public/robots.txt に "Disallow: /" がありません');
  }

  const headersText = await fs.readFile(headersPath, 'utf8').catch(() => '');
  if (!headersText) {
    warnings.push('thumb-host/public/_headers がありません（任意ですがキャッシュ制御のため推奨）');
  }

  // 2) git 追跡されていないことを確認 (公開リポジトリへの画像混入防止)
  try {
    const tracked = execFileSync('git', ['ls-files', '--', 'thumb-host/public/thumbs'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && s !== 'thumb-host/public/thumbs/README.md');
    if (tracked.length > 0) {
      errors.push(`thumb-host/public/thumbs/ 配下に git 追跡ファイルがあります: ${tracked.slice(0, 5).join(', ')}`);
    }
  } catch {
    warnings.push('git ls-files の確認をスキップしました');
  }

  // 3) 配置済みファイルの命名・サイズ検査 (thumbs/<brand-slug>/<No>.webp)
  const scan = await scanThumbsDir(THUMBS_DIR, { maxKb: opts.maxKb, expectMax: opts.expectMax, brand: opts.brand });
  errors.push(...scan.errors);
  warnings.push(...scan.warnings);
  const totalBytes = scan.totalBytes;
  const imageCount = scan.imageCount;

  if (opts.deploy && imageCount === 0 && scan.errors.length === 0) {
    errors.push('デプロイ対象の画像が thumb-host/public/thumbs/<brand-slug>/ に 1 枚も配置されていません');
  }

  console.log(`thumb-host 検査: ブランド ${scan.brands.size} 件 / 画像 ${imageCount} 枚 / 合計 ${(totalBytes / 1024).toFixed(1)} KB`);
  for (const w of warnings) console.warn(`WARN: ${w}`);
  for (const e of errors) console.error(`ERROR: ${e}`);

  if (errors.length > 0) {
    process.exitCode = 1;
    return false;
  }
  console.log('OK: thumb-host の設定・命名・公開安全性チェックに合格しました');
  return true;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.src && !opts.check && !opts.deploy) {
    opts.check = true;
  }

  if (opts.src) {
    await prepareFromSource(opts);
  }

  if (opts.check || opts.deploy || opts.src) {
    const ok = await checkThumbHost(opts);
    if (!ok) process.exit(1);
  }

  if (opts.deploy) {
    if (opts.dryRun) {
      console.log('[dry-run] cd thumb-host && npx wrangler deploy');
      return;
    }
    const res = spawnSync('npx', ['wrangler', 'deploy'], {
      cwd: THUMB_HOST_DIR,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (res.status !== 0) process.exit(res.status ?? 1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
