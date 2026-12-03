const SMALL_TO_LARGE: Record<string, string> = {
  ぁ: 'あ',
  ぃ: 'い',
  ぅ: 'う',
  ぇ: 'え',
  ぉ: 'お',
  っ: 'つ',
  ゃ: 'や',
  ゅ: 'ゆ',
  ょ: 'よ',
  ゎ: 'わ',
};

/** 全角/半角・カタカナ/ひらがな・大文字/小文字の差を吸収する (検索用。濁点は保持) */
export function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** 五十音の頭文字用: 濁点・半濁点・小書き文字も同じ行・同じ文字に畳み込む */
export function foldHeadKana(input: string): string {
  return normalizeText(input)
    .normalize('NFD')
    .replace(/[\u3099\u309a]/g, '')
    .normalize('NFC')
    .replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (c) => SMALL_TO_LARGE[c] ?? c);
}

export const KANA_ROWS = [
  { key: 'あ', kana: ['あ', 'い', 'う', 'え', 'お'] },
  { key: 'か', kana: ['か', 'き', 'く', 'け', 'こ'] },
  { key: 'さ', kana: ['さ', 'し', 'す', 'せ', 'そ'] },
  { key: 'た', kana: ['た', 'ち', 'つ', 'て', 'と'] },
  { key: 'な', kana: ['な', 'に', 'ぬ', 'ね', 'の'] },
  { key: 'は', kana: ['は', 'ひ', 'ふ', 'へ', 'ほ'] },
  { key: 'ま', kana: ['ま', 'み', 'む', 'め', 'も'] },
  { key: 'や', kana: ['や', 'ゆ', 'よ'] },
  { key: 'ら', kana: ['ら', 'り', 'る', 'れ', 'ろ'] },
  { key: 'わ', kana: ['わ', 'を', 'ん'] },
] as const;

export const ROW_ALNUM = '英数';
export const ROW_OTHER = '他';
export type IndexRow = (typeof KANA_ROWS)[number]['key'] | typeof ROW_ALNUM | typeof ROW_OTHER;
export const INDEX_ROW_ORDER: IndexRow[] = [...KANA_ROWS.map((r) => r.key), ROW_ALNUM, ROW_OTHER];

const ROW_OF_KANA = new Map<string, IndexRow>(KANA_ROWS.flatMap((r) => r.kana.map((k) => [k, r.key] as const)));

const HEAD_SKIP = /^[\s\p{P}\p{S}\p{Z}…・「」『』（）()［］\[\]【】〈〉《》“”"'’‘~〜ー]+/u;

/** 先頭の記号・空白を飛ばした最初の1文字 (畳み込み前の正規化済み文字列で返す) */
function firstSignificantChar(text: string): string {
  const stripped = normalizeText(text).replace(HEAD_SKIP, '');
  return Array.from(stripped)[0] ?? '';
}

export interface IndexInfo {
  /** 五十音の行 (あ〜わ) / 英数 / 他 */
  row: IndexRow;
  /** 行内の頭文字 (濁点畳み込み後。例: ば → は)。かな以外は空 */
  kana: string;
  /** タイトルの先頭が英数字か (英数字インデックスにも載せる) */
  titleAlnum: boolean;
}

/**
 * 読みがあれば読みから、無ければタイトルがかなで始まる場合のみタイトルから頭文字を推定する。
 * 漢字始まりで読みが無いものは「他」に入れる。
 */
export function indexOf(title: string, reading: string): IndexInfo {
  const titleAlnum = /^[a-z0-9]/.test(firstSignificantChar(title));
  const source = reading.trim() ? reading : title;
  const first = firstSignificantChar(source);
  if (!first) return { row: ROW_OTHER, kana: '', titleAlnum };
  if (/^[a-z0-9]/.test(first)) return { row: ROW_ALNUM, kana: '', titleAlnum };
  const folded = foldHeadKana(first);
  const kana = Array.from(folded)[0] ?? '';
  const row = ROW_OF_KANA.get(kana);
  if (row) return { row, kana, titleAlnum };
  return { row: ROW_OTHER, kana: '', titleAlnum };
}
