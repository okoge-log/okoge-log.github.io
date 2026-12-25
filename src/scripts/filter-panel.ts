import { $, scrollSearchAreaAfterReset } from './list-ui';
import { registerOutsideClose } from './outside-close';

/**
 * 固定表示 (sticky) の検索バーを、1 つのボタンで開閉する。キーワード入力と件数は閉じていても常に見える。
 * 共通ヘッダーの高さを CSS 変数に反映し、スクロール時に重ならないようにする。
 * 既定の開閉は呼び出し側の defaultOpen (未指定時は sm 以上で開く)。閉じても、開閉ボタン・適用中の条件の要約・件数は残る。
 * 検索バー全体 (開閉ボタン・キーワード・件数を含む) を枠とし、その外のクリック/タップや Esc でも閉じる (outside-close.ts)。
 * `data-filter-surface` の欄は、開閉ボタン以外でも、ボタン・入力・選択以外の場所を押すと開閉する。
 * closeOnScroll 時は、ページの有意なスクロールでパネルを閉じる (パネル内スクロールは対象外)。開閉は CSS でアニメーション。
 */

const SCROLL_CLOSE_PX = 28;

const openByPrefix = new Map<string, () => void>();

/** 条件リセットなどから、絞り込みパネルを開く */
export function openFilterPanel(idPrefix: string): void {
  openByPrefix.get(idPrefix)?.();
}

export function initFilterPanel(
  opts: {
    defaultOpen?: boolean;
    idPrefix?: string;
    /** ページスクロールで自動的に閉じる (ストーリー / シリーズ / 語録一覧向け) */
    closeOnScroll?: boolean;
  } = {},
): { open: () => void } {
  const prefix = opts.idPrefix ?? 's';
  const toggle = $<HTMLButtonElement>(`${prefix}-filter-toggle`);
  const body = $(`${prefix}-filter-body`);
  const label = $(`${prefix}-filter-toggle-label`);
  const mark = $(`${prefix}-filter-toggle-mark`);

  body.classList.add('filter-panel-body');
  let open = false;
  let lastScrollY = window.scrollY;
  let scrollLockedUntil = 0;
  let closeTimer = 0;

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const syncChrome = (next: boolean) => {
    toggle.setAttribute('aria-expanded', String(next));
    label.textContent = next ? '絞り込みを閉じる' : '絞り込みを開く';
    if (mark.classList.contains('filter-chevron')) {
      mark.textContent = '▼';
      mark.classList.toggle('is-closed', !next);
    } else {
      mark.innerHTML = next ? '&#9650;' : '&#9660;';
    }
    body.setAttribute('aria-hidden', String(!next));
    body.toggleAttribute('inert', !next);
  };

  const applyOpen = (next: boolean, opts?: { instant?: boolean }) => {
    if (open === next) return;
    open = next;
    window.clearTimeout(closeTimer);
    const instant = Boolean(opts?.instant || reducedMotion());
    body.classList.toggle('filter-panel-body--instant', instant);
    syncChrome(next);

    if (next) {
      body.hidden = false;
      // hidden 解除後に一度レイアウトしてから開くクラスを付け、閉じ→開きのアニメを有効にする
      body.classList.remove('is-open');
      void body.offsetHeight;
      body.classList.add('is-open');
      return;
    }

    body.classList.remove('is-open');
    const finish = () => {
      if (!open) body.hidden = true;
    };
    if (instant) {
      finish();
      return;
    }
    const onEnd = (ev: TransitionEvent) => {
      if (ev.target !== body || (ev.propertyName !== 'max-height' && ev.propertyName !== 'opacity')) return;
      body.removeEventListener('transitionend', onEnd);
      finish();
    };
    body.addEventListener('transitionend', onEnd);
    closeTimer = window.setTimeout(() => {
      body.removeEventListener('transitionend', onEnd);
      finish();
    }, 360);
  };

  const section = toggle.closest<HTMLElement>('section');
  const header = document.querySelector<HTMLElement>('body > header');
  if (section && header) {
    const sync = () => section.style.setProperty('--s-sticky-top', `${header.getBoundingClientRect().height}px`);
    sync();
    new ResizeObserver(sync).observe(header);
  }

  applyOpen(opts.defaultOpen ?? window.matchMedia('(min-width: 640px)').matches, { instant: true });

  const openPanel = () => applyOpen(true);
  openByPrefix.set(prefix, openPanel);
  document.getElementById(`${prefix}-reset`)?.addEventListener('click', () => {
    scrollLockedUntil = performance.now() + 1400;
    lastScrollY = window.scrollY;
    applyOpen(true, { instant: true });
    const resetEl = document.getElementById(`${prefix}-reset`);
    if (resetEl) scrollSearchAreaAfterReset(resetEl);
  });

  const toggleFromUi = () => {
    scrollLockedUntil = performance.now() + 400;
    lastScrollY = window.scrollY;
    applyOpen(!open);
  };

  toggle.addEventListener('click', toggleFromUi);

  const surface = section?.hasAttribute('data-filter-surface') ? section : null;
  if (surface) {
    surface.addEventListener('click', (ev) => {
      if (ev.button !== 0) return;
      const target = ev.target;
      if (!(target instanceof Element)) return;
      if (target.closest('button, a, input, select, textarea, label, summary, [role="button"], [role="dialog"]')) return;
      const bar = body.offsetWidth - body.clientWidth;
      if (bar > 0 && (target === body || body.contains(target))) {
        const right = body.getBoundingClientRect().right;
        if (ev.clientX >= right - bar - 1) return;
      }
      toggleFromUi();
    });
  }

  registerOutsideClose({
    containers: section ? [section] : [toggle, body],
    isOpen: () => open,
    close: () => applyOpen(false),
    focusOnClose: toggle,
  });

  if (!opts.closeOnScroll) return { open: openPanel };

  const onScroll = () => {
    if (!open || performance.now() < scrollLockedUntil) {
      lastScrollY = window.scrollY;
      return;
    }
    const y = window.scrollY;
    const delta = Math.abs(y - lastScrollY);
    lastScrollY = y;
    if (delta < SCROLL_CLOSE_PX) return;
    applyOpen(false);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  return { open: openPanel };
}
