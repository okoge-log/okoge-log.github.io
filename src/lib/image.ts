import { siteConfig } from '../config/site';
import { withBase } from './url';

const ABSOLUTE = /^(https?:)?\/\//i;

/**
 * 画像パスを表示用URLへ変換する共通ヘルパー。
 *  - http(s):// で始まる      -> そのまま
 *  - data: / blob:            -> そのまま
 *  - `/` で始まる             -> サイト自身 (public/) のパス。base を付与
 *  - それ以外の相対パス       -> PUBLIC_R2_BASE_URL と結合 (未設定時は public/ 配下を参照)
 *
 * ブログ画像 (`npm run img` でアップロード) のキー `blog/<yyyy>/<mm>/<hash>-<slug>.webp` もこの相対パスの規則で解決される
 * (フロントマターの thumbnail などに書ける)。記事本文の Markdown には `npm run img` が出力する完全な URL を貼る。
 *
 * 画像ホスティング先を変える場合は PUBLIC_R2_BASE_URL を1箇所変更するだけで全画像が切り替わる。
 */
export function resolveImageUrl(path: string | undefined | null): string {
  const value = (path ?? '').trim();
  if (!value) return withBase('/images/placeholder.svg');
  if (ABSOLUTE.test(value) || /^(data|blob):/i.test(value)) return value;
  if (value.startsWith('/')) return withBase(value);

  const r2 = siteConfig.r2BaseUrl.replace(/\/+$/, '');
  const relative = value.replace(/^\.?\/+/, '');
  if (r2) return `${r2}/${relative}`;
  return withBase(`/${relative}`);
}
