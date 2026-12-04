import { createProgressiveState, loadMoreStatus, pickCount, type ProgressiveState } from './progressive-list.ts';

/**
 * 段階的読み込み (スクロールで続きを追加 + 「さらに表示」ボタン) の DOM 配線。
 * 一覧ごとの描画 (HTML の作り方) は append に任せ、末尾の監視・状態表示・ボタン・フォーカスの扱いをここで統一する。
 * ブラウザ API (IntersectionObserver など) は渡された要素と global のみを使うので、Node のテストからは偽物の要素で動かせる。
 */

export interface ProgressiveOptions {
  /** 最初に表示する件数 */
  initial: number;
  /** 1回の追加で増やす件数 */
  step: number;
  /** 状態表示とボタンを含む末尾の領域。全件表示済み (または 0 件) のときは隠す */
  footerEl: HTMLElement;
  statusEl: HTMLElement;
  moreEl: HTMLButtonElement;
  /** 状態表示の数え方 (既定は「件」。人・曲など、件数表示に合わせる) */
  unit?: string;
  /** 末尾の何 px 手前で次を読み込むか (既定 400) */
  prefetchPx?: number;
}

export interface ProgressiveView {
  readonly state: ProgressiveState;
  /** 条件が変わったとき: 総件数を差し替えて先頭に戻し、最初に描く件数を返す。呼び出し側が描いたあと update() を呼ぶ */
  reset(total: number): number;
  /** 末尾の状態表示・ボタン・監視を現在の表示件数に合わせる */
  update(): void;
  loadMore(): void;
}

/** 追加された要素のうち、最初にフォーカスできるもの (見出し行などは飛ばす) */
function firstFocusable(children: ArrayLike<Element>, from: number): HTMLElement | null {
  for (let i = from; i < children.length; i++) {
    const el = children[i].querySelector<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (el) return el;
  }
  return null;
}

/**
 * @param gridEl 一覧の要素。「さらに表示」ボタンで最後まで読み込み、ボタンごと消えるときに、追加された先頭の要素へフォーカスを移すのに使う
 * @param append from から to (総件数に対する位置) の項目を gridEl の末尾へ追加する
 */
export function createProgressiveView(o: ProgressiveOptions, gridEl: HTMLElement, append: (from: number, to: number) => void): ProgressiveView {
  const state = createProgressiveState(o);
  let observer: IntersectionObserver | undefined;

  function update(): void {
    const more = state.hasMore();
    o.statusEl.textContent = loadMoreStatus(state.shown, state.total, o.unit);
    o.footerEl.classList.toggle('hidden', !more);
    o.moreEl.disabled = !more;
    o.footerEl.setAttribute('aria-busy', 'false');
    // 追加後もまだ末尾が見えている場合に、監視を張り直して次の判定を起こす
    if (observer && more) {
      observer.unobserve(o.footerEl);
      observer.observe(o.footerEl);
    }
  }

  function loadMore(): void {
    if (!state.hasMore()) return;
    const from = state.shown;
    const childrenBefore = gridEl.children.length;
    const buttonHadFocus = typeof document !== 'undefined' && document.activeElement === o.moreEl;
    state.loadMore();
    append(from, state.shown);
    update();
    // 最後まで読み込んでボタンが消えると、キーボード操作のフォーカスが失われるので、追加された先頭の項目へ移す
    if (buttonHadFocus && !state.hasMore()) firstFocusable(gridEl.children, childrenBefore)?.focus({ preventScroll: false });
  }

  o.moreEl.addEventListener('click', loadMore);
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: `0px 0px ${o.prefetchPx ?? 400}px 0px` },
    );
  }

  return {
    state,
    reset(total) {
      state.reset(total);
      return state.shown;
    },
    update,
    loadMore,
  };
}

/** 画面幅に応じた 1 回あたりの件数。narrow を省くと wide の半分 (1 列表示が中心のスマホ向け) */
export function loadCountFor(isWide: boolean, wide: number, narrow?: number): number {
  return pickCount(isWide, wide, narrow ?? Math.max(1, Math.ceil(wide / 2)));
}
