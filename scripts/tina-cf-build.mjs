#!/usr/bin/env node
/**
 * Cloudflare Pages 向け tinacms build ラッパー。
 *
 * - production (`CF_PAGES_BRANCH=main` など) は通常どおり TinaCloud 照合つきでビルド
 * - プレビュー枝はスキーマが TinaCloud 未索引のため `--skip-cloud-checks` を使う
 * - production で照合に失敗した場合も、管理画面生成のため 1 回だけ skip で再試行する
 *
 * 環境変数:
 * - CF_PAGES_BRANCH … Cloudflare Pages が自動設定
 * - TINA_SKIP_CLOUD_CHECKS=1 … 強制スキップ
 */
import { spawnSync } from 'node:child_process';

const branch = process.env.CF_PAGES_BRANCH || process.env.NEXT_PUBLIC_TINA_BRANCH || '';
const forceSkip = process.env.TINA_SKIP_CLOUD_CHECKS === '1';
const isPreview = Boolean(branch) && branch !== 'main';
const skip = forceSkip || isPreview;

function runTina(skipCloud) {
  const args = ['tinacms', 'build', ...(skipCloud ? ['--skip-cloud-checks'] : [])];
  console.log(`[tina-cf-build] npx ${args.join(' ')} (branch=${branch || '(unset)'})`);
  return spawnSync('npx', args, { stdio: 'inherit', env: process.env });
}

let result = runTina(skip);
if ((result.status ?? 1) !== 0 && !skip) {
  console.warn('[tina-cf-build] TinaCloud 照合つきビルドが失敗したため --skip-cloud-checks で再試行します');
  result = runTina(true);
}

process.exit(result.status ?? 1);
