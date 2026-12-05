import { $ } from './list-ui';
import { registerOutsideClose } from './outside-close';

/**
 * 固定表示 (sticky) の検索バーを、1 つのボタンで開閉する。キーワード入力と件数は閉じていても常に見える。
 * 共通ヘッダーの高さを CSS 変数に反映し、スクロール時に重ならないようにする。
 * 既定の開閉は呼び出し側の defaultOpen (未指定時は sm 以上で開く)。閉じても、開閉ボタン・適用中の条件の要約・件数は残る。
 * 検索バー全体 (開閉ボタン・キーワード・件数を含む) を枠とし、その外のクリック/タップや Esc でも閉じる (outside-close.ts)。
 */
export function initFilterPanel(opts: { defaultOpen?: boolean; idPrefix?: string } = {}): void {
  const prefix = opts.idPrefix ?? 's';
  const toggle = $<HTMLButtonElement>(`${prefix}-filter-toggle`);
  const body = $(`${prefix}-filter-body`);
  const label = $(`${prefix}-filter-toggle-label`);
  const mark = $(`${prefix}-filter-toggle-mark`);

  const set = (open: boolean) => {
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    label.textContent = open ? '絞り込みを閉じる' : '絞り込みを開く';
    mark.innerHTML = open ? '&#9650;' : '&#9660;';
  };

  const section = toggle.closest<HTMLElement>('section');
  const header = document.querySelector<HTMLElement>('body > header');
  if (section && header) {
    const sync = () => section.style.setProperty('--s-sticky-top', `${header.getBoundingClientRect().height}px`);
    sync();
    new ResizeObserver(sync).observe(header);
  }

  set(opts.defaultOpen ?? window.matchMedia('(min-width: 640px)').matches);
  toggle.addEventListener('click', () => set(body.hidden));
  registerOutsideClose({
    containers: section ? [section] : [toggle, body],
    isOpen: () => !body.hidden,
    close: () => set(false),
    focusOnClose: toggle,
  });
}
