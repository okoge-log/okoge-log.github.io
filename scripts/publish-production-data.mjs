/** /manage から、作業データの JSON だけを本番へ載せる。メンテナンス設定と画面のコードは触らない。 */
import { PRODUCTION_DATA_FILES, productionDataPath } from './production-data.mjs';
import { commitProductionDataFiles, dispatchProductionDeploy, readRepoFile } from './lib/production-github.mjs';

/**
 * @param {{
 *   token: string,
 *   repo: string,
 *   readWorkFile?: (name: string) => Promise<string | null>,
 * }} input
 */
export async function collectProductionDataFiles(input) {
  const files = [];
  for (const name of PRODUCTION_DATA_FILES) {
    let text = input.readWorkFile ? await input.readWorkFile(name) : null;
    let source = 'work';
    if (text == null) {
      text = await readRepoFile(input.token, input.repo, 'dev', productionDataPath(name));
      source = 'dev';
    }
    if (text == null) throw new Error(`${name} が作業データにも dev にもありません`);
    try {
      JSON.parse(text);
    } catch {
      throw new Error(`${name} が JSON ではありません (${source})`);
    }
    files.push({ path: productionDataPath(name), text, source });
  }
  return files;
}

/**
 * @param {{
 *   token: string,
 *   repo: string,
 *   readWorkFile?: (name: string) => Promise<string | null>,
 * }} input
 */
export async function publishProductionData(input) {
  const token = String(input.token || '').trim();
  const repo = input.repo || 'okoge-log/okoge-log.github.io';
  if (!token) return { ok: false, skipped: true, reason: 'no_token' };

  const collected = await collectProductionDataFiles({ ...input, token, repo });
  const committed = await commitProductionDataFiles({
    token,
    repo,
    files: collected.map(({ path, text }) => ({ path, text })),
    message: '作業環境のデータを公開ブランチへ反映する。',
  });
  const dispatched = await dispatchProductionDeploy(token, repo);
  return {
    ok: true,
    files: collected.length,
    fromWork: collected.filter((file) => file.source === 'work').length,
    fromDev: collected.filter((file) => file.source === 'dev').length,
    skippedCommit: Boolean(committed.skipped),
    sha: committed.sha || '',
    deployed: Boolean(dispatched.ok),
    deployMessage: dispatched.ok ? '' : dispatched.message,
  };
}
