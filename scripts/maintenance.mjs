import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMaintenanceHtml } from './maintenance-view.mjs';

export { escapeHtml, renderMaintenanceHtml } from './maintenance-view.mjs';

const filePath = join(dirname(fileURLToPath(import.meta.url)), '../src/data/maintenance.json');

/**
 * 公開サイトをメンテナンス画面だけにするかの判定。
 * SITE_MAINTENANCE=on|off がファイルより優先される。
 *
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} env
 */
export function resolveMaintenance(env = process.env) {
  const file = JSON.parse(readFileSync(filePath, 'utf8'));
  const raw = String(env.SITE_MAINTENANCE || '').trim().toLowerCase();
  let enabled = Boolean(file.enabled);
  if (raw === 'on' || raw === '1' || raw === 'true') enabled = true;
  if (raw === 'off' || raw === '0' || raw === 'false') enabled = false;
  return {
    enabled,
    title: String(file.title || 'メンテナンス中'),
    message: String(file.message || 'ただいま準備中です。公開までお待ちください。'),
  };
}

/**
 * 本番 Worker が読むメンテナンス画面と状態を、ビルド成果物に残す。
 * @param {string} distDir
 * @param {{ enabled: boolean, title: string, message: string }} info
 */
export async function writeMaintenanceAssets(distDir, info) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(join(distDir, 'maintenance.html'), renderMaintenanceHtml(info));
  await writeFile(
    join(distDir, 'maintenance-state.json'),
    `${JSON.stringify({ enabled: Boolean(info.enabled), title: info.title, message: info.message }, null, 2)}\n`,
  );
}

/**
 * GitHub Pages の成果物をメンテナンス画面だけにする。
 * 認証を実行できない Pages から中身が漏れないようにする。
 * @param {string} distDir
 * @param {{ title: string, message: string }} info
 */
export async function publishMaintenanceOnly(distDir, info) {
  const { cp, mkdir, rm, writeFile } = await import('node:fs/promises');
  const html = renderMaintenanceHtml(info);
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });
  await writeFile(join(distDir, 'index.html'), html);
  await writeFile(join(distDir, '404.html'), html);
  await writeFile(join(distDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  await cp(join(dirname(filePath), '../../public/favicon.svg'), join(distDir, 'favicon.svg'));
}
