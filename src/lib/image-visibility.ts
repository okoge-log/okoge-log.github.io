import { siteConfig } from '../config/site';
import { resolveImageUrl } from './image';

/**
 * 画像の公開範囲 (public / private) を考慮した画像URLの解決。
 *
 *  - public : PUBLIC_R2_BASE_URL (公開用 R2)。resolveImageUrl() と同じ解決
 *  - private: PUBLIC_R2_PRIVATE_BASE_URL (Cloudflare Access で保護した個人用 R2)。未設定なら URL を作らない (= 表示しない)
 *
 * 個人用画像のパス索引 (src/data/private/*.images.json) は .gitignore 対象で、本人のマシンにだけ存在する。
 * 公開サイトのビルド (CI) には存在しないため、公開側の dist にはパスも URL も入らない。
 */
export type ImageVisibility = 'public' | 'private';

export interface GalleryImage {
  /** 1 始まりの連番 */
  n: number;
  /** ローカル画像の紐づけに使うキー (`<行ID>/<連番>`) */
  key: string;
  visibility: ImageVisibility;
  /** 表示用URL。空文字ならプレースホルダー */
  url: string;
  /** placeholder の理由: private-hidden=個人用画像を表示できない環境 / not-placed=相対パス未登録 */
  reason: 'ok' | 'private-hidden' | 'not-placed';
}

type PrivateIndex = Record<string, Record<string, Record<string, string>>>;

/**
 * 個人用パスの索引は PUBLIC_R2_PRIVATE_BASE_URL を設定した「個人用ビルド」でのみ取り込みます。
 * 未設定 (公開ビルド) では条件が定数 false になり、索引は成果物 (dist) に一切含まれません。
 */
const privateIndex: Record<string, Record<string, Record<string, string>>> = import.meta.env.PUBLIC_R2_PRIVATE_BASE_URL
  ? (import.meta.glob('../data/private/*.images.json', { eager: true, import: 'default' }) as PrivateIndex)
  : {};
export const privateImagesEnabled = (): boolean => siteConfig.r2PrivateBaseUrl !== '';

function privatePath(db: string, id: string, n: number): string {
  const file = Object.entries(privateIndex).find(([k]) => k.endsWith(`/${db}.images.json`));
  return file?.[1]?.[id]?.[String(n)] ?? '';
}

export function resolvePrivateImageUrl(path: string): string {
  const base = siteConfig.r2PrivateBaseUrl.replace(/\/+$/, '');
  const rel = path.replace(/^\.?\/+/, '');
  return base && rel ? `${base}/${rel}` : '';
}

export interface GalleryInput {
  db: string;
  id: string;
  /** 画像の総枚数 (公開+個人用) */
  count: number;
  /** 公開用画像のパス ({ 連番: 相対パス })。データ(JSON/API)に含めてよいのはこちらだけ */
  publicImages?: Record<string, string>;
}

/** 行の画像を連番順に並べ、公開範囲ごとに表示用URLを解決する */
export function buildGallery({ db, id, count, publicImages = {} }: GalleryInput): GalleryImage[] {
  const out: GalleryImage[] = [];
  for (let n = 1; n <= count; n++) {
    const key = `${id}/${n}`;
    const pub = publicImages[String(n)];
    if (pub) {
      out.push({ n, key, visibility: 'public', url: resolveImageUrl(pub), reason: 'ok' });
      continue;
    }
    const priv = privateImagesEnabled() ? privatePath(db, id, n) : '';
    const url = priv ? resolvePrivateImageUrl(priv) : '';
    out.push({ n, key, visibility: 'private', url, reason: url ? 'ok' : privateImagesEnabled() ? 'not-placed' : 'private-hidden' });
  }
  return out;
}

/** 一覧のサムネイル用 (先頭の1枚) */
export const coverOf = (input: GalleryInput): GalleryImage | undefined => buildGallery({ ...input, count: Math.min(1, input.count) })[0];
