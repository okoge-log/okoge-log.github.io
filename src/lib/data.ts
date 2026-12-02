import { siteConfig } from '../config/site';
import sampleDatabase from '../data/database.sample.json';
import { normalizeDatabase, sortByUpdatedDesc } from './normalize';
import type { DatabaseItem } from './types';

/**
 * ビルド時 (トップページのプレビュー用) にデータベース一覧を取得する。
 * API未設定・取得失敗時はサンプルJSONへフォールバックし、ビルドを止めない。
 */
export async function loadDatabaseItemsAtBuild(): Promise<DatabaseItem[]> {
  if (siteConfig.dbApiUrl) {
    try {
      const res = await fetch(siteConfig.dbApiUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return sortByUpdatedDesc(normalizeDatabase(await res.json()));
    } catch (error) {
      console.warn(`[okoge-log] データベースAPIの取得に失敗したためサンプルを使用します: ${error}`);
    }
  }
  return sortByUpdatedDesc(normalizeDatabase(sampleDatabase));
}
