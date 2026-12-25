import { WORK_GATE_USER, readBasicAuth, safeEqual } from './work-gate.mjs';

export const MAINTENANCE_PATH = 'src/data/maintenance.json';
export const DEFAULT_REPO = 'okoge-log/okoge-log.github.io';
export const DEFAULT_BRANCH = 'dev';

/**
 * 管理サーバの画面は、公開ブランチでもパスワードが無いと開かない。
 * @param {{ authorization?: string, password?: string }} input
 * @returns {'allow' | 'unconfigured' | 'unauthorized'}
 */
export function decideAdminGate(input) {
  const password = String(input.password || '');
  if (!password) return 'unconfigured';
  const creds = readBasicAuth(input.authorization || '');
  if (creds && creds.user === WORK_GATE_USER && safeEqual(creds.password, password)) return 'allow';
  return 'unauthorized';
}

/** @param {FormData | { get(name: string): string | null }} form */
export function parseMaintenanceForm(form) {
  const title = String(form.get('title') || '').trim();
  const message = String(form.get('message') || '').trim();
  const enabled = form.get('enabled') === 'on';
  const errors = [];
  if (!title) errors.push('見出しを入力してください。');
  if (!message) errors.push('本文を入力してください。');
  if (title.length > 80) errors.push('見出しは 80 文字までです。');
  if (message.length > 400) errors.push('本文は 400 文字までです。');
  return { enabled, title, message, errors };
}

/** @param {string} text */
export function encodeGitContent(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** @param {string} b64 */
export function decodeGitContent(b64) {
  const binary = atob(String(b64 || '').replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * @param {{ enabled?: boolean, title?: string, message?: string }} current
 * @param {{ enabled: boolean, title: string, message: string }} next
 */
export function renderMaintenanceJson(current, next) {
  return `${JSON.stringify({ ...current, enabled: next.enabled, title: next.title, message: next.message }, null, 2)}\n`;
}

/** @param {string} value */
export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * @param {{
 *   enabled: boolean,
 *   title: string,
 *   message: string,
 *   saved?: boolean,
 *   published?: boolean,
 *   publishedNote?: string,
 *   errors?: string[],
 *   tokenReady?: boolean,
 * }} state
 */
export function renderManageHtml(state) {
  const errors = (state.errors || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  const notice = state.saved
    ? '<p class="ok">dev に保存しました。公開サイトは production のビルドが終わると切り替わります。</p>'
    : state.published
      ? `<p class="ok">${escapeHtml(state.publishedNote || '作業データを本番へ載せました。公開ビルドが終わると反映されます。')}</p>`
      : '';
  const tokenNote = state.tokenReady
    ? ''
    : '<p class="warn">Cloudflare の Secret <code>ADMIN_GITHUB_TOKEN</code> が未設定です。保存はまだできません。</p>';
  const disabled = state.tokenReady ? '' : ' disabled';
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>管理 | Okoge-Log</title>
  <style>
    body { margin: 0; background: #f8fafc; color: #1c1917; font-family: sans-serif; }
    main { max-width: 36rem; margin: 0 auto; padding: 1.5rem; }
    a { color: #0f766e; }
    label { display: block; margin-top: 1rem; font-weight: 700; }
    input[type="text"], textarea { width: 100%; box-sizing: border-box; margin-top: 0.35rem; padding: 0.6rem; }
    textarea { min-height: 7rem; }
    button { margin-top: 1rem; background: #0f766e; color: white; border: 0; border-radius: 0.4rem; padding: 0.7rem 1rem; }
    .ok { background: #ecfdf5; padding: 0.8rem; }
    .warn, .errors { background: #fff7ed; padding: 0.8rem; }
    .check { font-weight: 400; }
    section { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #e7e5e4; }
  </style>
</head>
<body>
  <main>
    <p>Okoge-Log 管理サーバ</p>
    <h1>メンテナンス</h1>
    <p><a href="/admin/index.html">語録・記事の編集 (Tina)</a></p>
    ${notice}
    ${tokenNote}
    ${errors ? `<ul class="errors">${errors}</ul>` : ''}
    <form method="post" action="/manage">
      <input type="hidden" name="action" value="save" />
      <label class="check"><input type="checkbox" name="enabled" value="on"${state.enabled ? ' checked' : ''}${disabled} /> 公開サイトをメンテナンスにする</label>
      <label>見出し<input type="text" name="title" value="${escapeHtml(state.title)}"${disabled} /></label>
      <label>本文<textarea name="message"${disabled}>${escapeHtml(state.message)}</textarea></label>
      <button type="submit"${disabled}>保存して公開サイトへ反映</button>
    </form>
    <section>
      <h2>作業データを本番へ</h2>
      <p>作業環境の JSON だけを <code>production</code> に載せます。画面のコードとメンテナンス設定は変えません。</p>
      <form method="post" action="/manage">
        <input type="hidden" name="action" value="publish-data" />
        <button type="submit"${disabled}>作業データを本番へ反映</button>
      </form>
    </section>
  </main>
</body>
</html>`;
}
