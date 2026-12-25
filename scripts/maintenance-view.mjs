/** メンテナンス画面の HTML。Worker からも読むので、ファイルシステムは使わない。 */

/** @param {string} value */
export function escapeHtml(value) {
  return String(value)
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
