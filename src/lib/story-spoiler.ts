/**
 * ネタバレ解禁状態 (Notion の「ネタバレ解禁状態」数式の意図に合わせた表示用ロジック)。
 * 有償: 初出(date)から JST 暦で公開経過月数 ≥ 6 なら解禁。未解禁時は解禁までの残日数。
 * 無償: ネタバレOK。それ以外は対象外。
 */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const UNLOCK_MONTHS = 6;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export type SpoilerBucket = '解禁済' | '未解禁' | 'ネタバレOK';

/** 絞り込み上は解禁済とネタバレOKを1つにまとめる */
export const SPOILER_OPEN_FACET = 'ネタバレOK or 解禁済み';

export const SPOILER_FACET_OPTIONS: { value: string; label: string }[] = [
  { value: SPOILER_OPEN_FACET, label: SPOILER_OPEN_FACET },
  { value: '未解禁', label: '未解禁' },
];

/** 旧 URL (`spoiler=解禁済` / `ネタバレOK`) をまとめた選択肢へ読み替える */
export function normalizeSpoilerFacet(value: string): string {
  if (value === '解禁済' || value === 'ネタバレOK') return SPOILER_OPEN_FACET;
  return value;
}

export type SpoilerStatus =
  | { kind: 'unlocked'; bucket: '解禁済'; label: string }
  | { kind: 'locked'; bucket: '未解禁'; label: string; daysUntilUnlock: number; unlockDate: string }
  | { kind: 'ok'; bucket: 'ネタバレOK'; label: string }
  | { kind: 'none'; bucket: null; label: null };

/** JST の暦日 (YYYY-MM-DD)。`now` 未指定時は実行時点 */
export function todayJst(now: Date = new Date()): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 実在する暦日か (JS の Date は 02-30 を 03-01 に繰り上げるため、丸め戻しで検証する) */
export const isYmd = (v: string): boolean => {
  if (!YMD.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t)) return false;
  return new Date(t).toISOString().slice(0, 10) === v;
};

/** 暦日どうしの差 (to - from)。同じ日は 0 */
export function daysBetweenYmd(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * Notion の dateBetween(..., "months") に近い「完成した月数」。
 * 日が足りなければ 1 ヶ月分を繰り下げ (例: 1/31 → 2/28 は 0 ヶ月、3/31 は 2 ヶ月)。
 */
export function monthsBetweenYmd(from: string, to: string): number {
  if (!isYmd(from) || !isYmd(to) || to < from) return 0;
  const [, fy, fm, fd] = from.match(/^(\d{4})-(\d{2})-(\d{2})$/)!.map(Number);
  const [, ty, tm, td] = to.match(/^(\d{4})-(\d{2})-(\d{2})$/)!.map(Number);
  let months = (ty - fy) * 12 + (tm - fm);
  if (td < fd) months -= 1;
  return Math.max(0, months);
}

/** 暦月を加算。到達月に同日が無ければその月の末日にクランプ (1/31 + 1月 → 2/28|29) */
export function addMonthsYmd(ymd: string, months: number): string {
  if (!isYmd(ymd)) return '';
  const [, y, m, d] = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/)!.map(Number);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const dim = daysInMonth(ny, nm);
  const nd = Math.min(d, dim);
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 有償ストーリーの解禁日 (初出の 6 ヶ月後。同日解禁) */
export function spoilerUnlockDate(publishYmd: string): string {
  return addMonthsYmd(publishYmd, UNLOCK_MONTHS);
}

/**
 * paidTypes と初出日・基準日 (JST 暦) からネタバレ解禁状態を求める。
 * 有償を優先。日付不正・未設定の有償は未解禁扱い (残日数は出さない)。
 */
export function spoilerStatus(paidTypes: readonly string[], publishYmd: string, asOfYmd: string = todayJst()): SpoilerStatus {
  const types = paidTypes ?? [];
  if (types.includes('有償')) {
    if (!isYmd(publishYmd) || !isYmd(asOfYmd)) {
      return { kind: 'locked', bucket: '未解禁', label: 'ネタバレ未解禁', daysUntilUnlock: NaN, unlockDate: '' };
    }
    const unlockDate = spoilerUnlockDate(publishYmd);
    const months = monthsBetweenYmd(publishYmd, asOfYmd);
    if (months >= UNLOCK_MONTHS) {
      return { kind: 'unlocked', bucket: '解禁済', label: 'ネタバレ解禁済（公開後 半年経過）' };
    }
    const daysUntilUnlock = Math.max(0, daysBetweenYmd(asOfYmd, unlockDate));
    return {
      kind: 'locked',
      bucket: '未解禁',
      label: `ネタバレ未解禁（解禁まであと${daysUntilUnlock}日）`,
      daysUntilUnlock,
      unlockDate,
    };
  }
  if (types.includes('無償')) {
    return { kind: 'ok', bucket: 'ネタバレOK', label: 'ネタバレOK' };
  }
  return { kind: 'none', bucket: null, label: null };
}

/** エピソード情報向けの短い表示。対象外は null */
export const spoilerEpisodeLabel = (paidTypes: readonly string[], publishYmd: string, asOfYmd?: string): string | null =>
  spoilerStatus(paidTypes, publishYmd, asOfYmd).label;

/** 絞り込み用の値。解禁済とネタバレOKは同じ選択肢。対象外は空配列 */
export const spoilerBuckets = (paidTypes: readonly string[], publishYmd: string, asOfYmd?: string): string[] => {
  const b = spoilerStatus(paidTypes, publishYmd, asOfYmd).bucket;
  if (b === '解禁済' || b === 'ネタバレOK') return [SPOILER_OPEN_FACET];
  if (b === '未解禁') return ['未解禁'];
  return [];
};
