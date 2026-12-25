#!/usr/bin/env node
/**
 * GitHub Pages 用の成果物を作る。
 * メンテナンス中は Pages が認証できないので、中身を残した dist とは別に画面だけにする。
 */
import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishMaintenanceOnly } from './maintenance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const pagesDir = path.join(root, 'pages-dist');

const state = JSON.parse(await readFile(path.join(distDir, 'maintenance-state.json'), 'utf8'));
await rm(pagesDir, { recursive: true, force: true });
await mkdir(pagesDir, { recursive: true });
await cp(distDir, pagesDir, { recursive: true });
if (state.enabled) {
  await publishMaintenanceOnly(pagesDir, {
    title: String(state.title || 'メンテナンス中'),
    message: String(state.message || 'ただいま準備中です。公開までお待ちください。'),
  });
  console.log('[maintenance] GitHub Pages はメンテナンス画面だけにしました');
} else {
  console.log('[maintenance] GitHub Pages に本番ビルドを載せます');
}
