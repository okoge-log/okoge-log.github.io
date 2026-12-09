import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** @param {string} value */
export function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * @param {{ title: string, message: string }} info
 * @param {string} [siteTitle]
 */
export function renderMaintenanceHtml(info, siteTitle = 'Okoge-Log') {
  const title = escapeHtml(info.title);
  const message = escapeHtml(info.message);
  const name = escapeHtml(siteTitle);
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${title} | ${name}</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f8fafc; color: #1c1917; font-family: sans-serif; }
    main { max-width: 28rem; padding: 2rem; text-align: center; }
    p { letter-spacing: 0.08em; color: #0f766e; font-size: 0.75rem; font-weight: 700; }
    h1 { font-size: 1.75rem; margin: 0.5rem 0; }
    .message { color: #44403c; line-height: 1.7; }
  </style>
</head>
<body>
  <main>
    <p>${name}</p>
    <h1>${title}</h1>
    <p class="message">${message}</p>
  </main>
</body>
</html>
`;
}

/**
 * 本番ビルドの成果物をメンテナンス画面だけにする。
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
