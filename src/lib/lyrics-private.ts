/**
 * 歌詞は著作権の関係で個人用 (自分専用) です。公開サイトのビルドには一切含めません。
 *
 * 歌詞は src/data/private/lyrics.json ({ 楽曲ID: 歌詞 }) にだけ置きます (.gitignore 対象。scripts/import-lyrics.mjs で作成)。
 * PUBLIC_R2_PRIVATE_BASE_URL を設定した「個人用ビルド」でのみ読み込み、未設定 (公開ビルド・CI) では
 * 条件が定数 false になって import.meta.glob ごと取り除かれるため、dist に歌詞は入りません。
 * 歌詞を使うのは楽曲の詳細ページ (ビルド時) だけで、公開 JSON / GAS API / クライアントのバンドルには載せません。
 * 検査は npm run verify:private (歌詞の行が dist に無いこと・公開JSONに lyrics キーが無いこと)。
 */
const privateLyrics: Record<string, Record<string, string>> = import.meta.env.PUBLIC_R2_PRIVATE_BASE_URL
  ? (import.meta.glob('../data/private/lyrics.json', { eager: true, import: 'default' }) as Record<string, Record<string, string>>)
  : {};

export const lyricsEnabled = (): boolean => Object.keys(privateLyrics).length > 0;

export function lyricsOf(songId: string): string {
  const file = Object.values(privateLyrics)[0];
  return file?.[songId]?.trim() ?? '';
}
