/**
 * パッション語録のカバー／OGP 画像ヘルパー。
 *
 * ## データフィールド (`quotes.json` / QuoteEntry)
 *
 * | フィールド | 用途 | パス例 |
 * | --- | --- | --- |
 * | `cover` | 一覧カード・記事上部ヘッダー | `/images/quotes/xxxx.webp` |
 * | `ogImage` | SNS 共有 (OGP / X)。未指定時は `cover` を流用 | 同上、または絶対 HTTPS URL |
 *
 * どちらも任意。サイト相対パス (`/images/...`) か絶対 URL。
 * Notion 取り込み時は列「カバー」「OGP画像」があればそれを優先し、
 * 無ければ本文の横長画像を `cover` に自動設定する。
 *
 * ## 推奨画像仕様
 *
 * ### 一覧カード
 * - 表示比: 16:9 (CSS `object-cover`)。2:1 も可。
 * - 推奨ソース: 1200×675。既存 1920×1080 も可。
 * - 形式: WebP 推奨 (JPEG/PNG 可)。目安 <200–300KB。
 *
 * ### 記事詳細（概要の下・キャプションなし）
 * - 表示比: 11:4 (≈2.75:1)。同じ `cover` を `object-cover` で狭くクロップ。
 * - ソースは一覧と同じ 16:9 推奨でよい（別アセット不要）。
 *
 * ### 共有 / OGP / X (`summary_large_image`)
 * - 推奨: 1200×630 (≈1.91:1)。最小 300×157。
 * - 端付近に重要テキストを置かない。PNG/JPEG/WebP 可。
 * - meta は絶対 HTTPS。`twitter:card=summary_large_image`。
 *
 * 16:9 見出し画像を流用する場合、表示側でクロップする
 * (一覧 16:9 / 詳細 11:4 / 共有枠 1200×630)。可能なら `ogImage` に
 * 1200×630 を別指定。新規アセットの自動生成はしない。
 *
 * プレビュー: `/quotes/cover-preview/`
 */

const IMG_RE = /<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi;

/** 一覧カード表示枠 */
export const QUOTE_CARD_ASPECT = { w: 16, h: 9, label: '16:9' } as const;

/** 記事詳細・概要下のカバー帯 (一覧より狭い・キャプションなし) */
export const QUOTE_DETAIL_ASPECT = { w: 11, h: 4, label: '11:4 (≈2.75:1)' } as const;

/** OGP / X summary_large_image 推奨枠 */
export const QUOTE_OG_ASPECT = { w: 1200, h: 630, label: '1200×630 (≈1.91:1)' } as const;

function dimsFromTag(tag: string): { w: number; h: number } | null {
  const wm = tag.match(/\bwidth="(\d+)"/i);
  const hm = tag.match(/\bheight="(\d+)"/i);
  if (!wm || !hm) return null;
  const w = Number(wm[1]);
  const h = Number(hm[1]);
  if (!w || !h) return null;
  return { w, h };
}

/** 16:9 (±8%) または 1200×630 付近 (OGP ≈1.91:1 ±10%) */
export function isLandscapeCoverRatio(w: number, h: number): boolean {
  const r = w / h;
  return Math.abs(r - 16 / 9) <= 0.08 || Math.abs(r - 1200 / 630) <= 0.1;
}

export interface QuoteCoverCandidate {
  src: string;
  width?: number;
  height?: number;
}

/**
 * 本文 HTML からカバー候補を取り出す。
 * 横長(16:9 / OGP 比)を優先し、無ければ最初の静止画。
 */
export function extractQuoteCoverFromHtml(html: string): QuoteCoverCandidate | null {
  if (!html) return null;
  const candidates: QuoteCoverCandidate[] = [];
  let m: RegExpExecArray | null;
  IMG_RE.lastIndex = 0;
  while ((m = IMG_RE.exec(html)) !== null) {
    const src = m[1]?.trim();
    if (!src || /\.mp4(\?|$)/i.test(src)) continue;
    const dims = dimsFromTag(m[0]);
    candidates.push({
      src,
      ...(dims ? { width: dims.w, height: dims.h } : {}),
    });
  }
  if (!candidates.length) return null;
  const landscape = candidates.find(
    (c) => c.width && c.height && isLandscapeCoverRatio(c.width, c.height),
  );
  return landscape || candidates[0];
}

/** サイト相対パスに揃える (`/images/...`)。絶対URLはそのまま */
export function normalizeCoverSrc(src: string, base = ''): string {
  const s = src.trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('//')) return s;
  const path = s.startsWith('/') ? s : `/${s}`;
  const b = base.replace(/\/+$/, '');
  return b ? `${b}${path}` : path;
}

export interface QuoteImageFields {
  cover?: string;
  ogImage?: string;
}

/** カード用: `cover` 優先、無ければ本文から推定 */
export function resolveQuoteCover(
  fields: QuoteImageFields | string | undefined,
  bodyHtml = '',
  base = '',
): QuoteCoverCandidate | null {
  const cover = typeof fields === 'string' ? fields : fields?.cover;
  if (cover?.trim()) {
    return { src: normalizeCoverSrc(cover.trim(), base) };
  }
  const fromBody = extractQuoteCoverFromHtml(bodyHtml);
  if (!fromBody) return null;
  return { ...fromBody, src: normalizeCoverSrc(fromBody.src, base) };
}

/** 共有用: `ogImage` → `cover` → 本文推定 */
export function resolveQuoteOgImage(
  fields: QuoteImageFields,
  bodyHtml = '',
  base = '',
): QuoteCoverCandidate | null {
  if (fields.ogImage?.trim()) {
    return { src: normalizeCoverSrc(fields.ogImage.trim(), base) };
  }
  return resolveQuoteCover(fields, bodyHtml, base);
}
