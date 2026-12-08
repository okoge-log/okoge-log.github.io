/** 本番サイト (GitHub Pages) が追うブランチ */
export const PRODUCTION_BRANCH = 'production';

/** 作業ブランチ。push しても GitHub Pages は更新しない */
export const WORK_BRANCH = 'dev';

/**
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} env
 * @param {{ dev?: boolean }} [opts]
 * @returns {'work' | 'production'}
 */
export function resolveSiteChannel(env, opts = {}) {
  const raw = String(env.PUBLIC_SITE_CHANNEL || env.SITE_CHANNEL || '').trim();
  if (raw === 'work' || raw === 'production') return raw;
  const branch = String(env.CF_PAGES_BRANCH || '').trim();
  if (branch) return branch === PRODUCTION_BRANCH ? 'production' : 'work';
  if (opts.dev) return 'work';
  return 'production';
}

/**
 * @param {string[]} argv
 * @param {string | undefined} lifecycleEvent
 */
export function isAstroDev(argv, lifecycleEvent) {
  if (lifecycleEvent === 'dev' || lifecycleEvent === 'start' || lifecycleEvent === 'tina:dev') return true;
  return argv.some((arg) => arg === 'dev');
}
