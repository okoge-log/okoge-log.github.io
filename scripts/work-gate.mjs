import { PRODUCTION_BRANCH } from './site-channel.mjs';

/** Cloudflare Pages の作業用デプロイで使う Basic 認証のユーザー名 */
export const WORK_GATE_USER = 'work';

/**
 * @param {string} authorization
 * @returns {{ user: string, password: string } | null}
 */
export function readBasicAuth(authorization) {
  const match = /^Basic\s+(\S+)$/i.exec(authorization || '');
  if (!match) return null;
  try {
    const decoded = atob(match[1]);
    const sep = decoded.indexOf(':');
    if (sep < 0) return null;
    return { user: decoded.slice(0, sep), password: decoded.slice(sep + 1) };
  } catch {
    return null;
  }
}

/**
 * 長さの差も含めて一定時間で比べる。
 * @param {string} a
 * @param {string} b
 */
export function safeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/**
 * Cloudflare Pages 上の非本番ブランチだけを閉じる。
 * GitHub Pages は Functions を実行しないので、ここには来ない。
 *
 * @param {{ branch?: string, cfPages?: string, authorization?: string, password?: string }} input
 * @returns {'allow' | 'unconfigured' | 'unauthorized'}
 */
export function decideWorkGate(input) {
  const branch = String(input.branch || '').trim();
  const onPages = input.cfPages === '1';
  if (branch === PRODUCTION_BRANCH) return 'allow';
  if (!onPages && !branch) return 'allow';

  const password = String(input.password || '');
  if (!password) return 'unconfigured';
  const creds = readBasicAuth(input.authorization || '');
  if (creds && creds.user === WORK_GATE_USER && safeEqual(creds.password, password)) return 'allow';
  return 'unauthorized';
}
