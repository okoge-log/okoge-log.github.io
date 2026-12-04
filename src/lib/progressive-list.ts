/**
 * 一覧を「最初に一定件数だけ表示し、末尾が近づいたら続きを追加する」形式にするための、状態と表示文字列の純粋関数。
 * DOM (IntersectionObserver・ボタン) の配線は scripts/list-page.ts が行う。依存を持たないので Node のテストからも読み込める。
 */

export interface ProgressiveConfig {
  /** 最初に表示する件数 */
  initial: number;
  /** 1回の追加で増やす件数 */
  step: number;
}

export interface ProgressiveState {
  readonly shown: number;
  readonly total: number;
  /** 条件が変わったとき: 総件数を差し替え、表示件数を先頭 (initial) に戻す */
  reset(total: number): void;
  /** 続きを追加する。実際に増えた件数 (全件表示済みなら 0) */
  loadMore(): number;
  hasMore(): boolean;
  /** 表示中の範囲 [0, shown) */
  range(): [number, number];
}

const positive = (n: number, fallback: number): number => (Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback);

export function createProgressiveState(config: ProgressiveConfig): ProgressiveState {
  const initial = positive(config.initial, 20);
  const step = positive(config.step, initial);
  let total = 0;
  let shown = 0;
  return {
    get shown() {
      return shown;
    },
    get total() {
      return total;
    },
    reset(next) {
      total = Math.max(0, next);
      shown = Math.min(initial, total);
    },
    loadMore() {
      const next = Math.min(shown + step, total);
      const added = next - shown;
      shown = next;
      return added;
    },
    hasMore: () => shown < total,
    range: () => [0, shown],
  };
}

/** 画面幅に応じた件数 (狭い画面は 1 列なので少なめ) */
export const pickCount = (isWide: boolean, wide: number, narrow: number): number => (isWide ? wide : narrow);

const FOOTER_NOTE = '下へスクロールすると続きを自動で表示します';

/** 一覧の末尾に出す状態表示 (「30 / 3316 件を表示中」)。unit は数え方 (人・曲など。既定は「件」)。全件表示済み・0件のときは空 */
export function loadMoreStatus(shown: number, total: number, unit = '件'): string {
  if (total <= 0 || shown >= total) return '';
  return `${shown} / ${total} ${unit}を表示中(${FOOTER_NOTE})`;
}
