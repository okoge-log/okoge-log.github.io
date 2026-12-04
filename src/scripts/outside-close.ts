/**
 * 開閉式の絞り込みパネルを、枠外のクリック/タップと Esc キーで閉じる共通の仕組み。
 *
 * - 開閉ボタン付きのパネル: `registerOutsideClose` で登録する (filter-panel.ts)。ボタンは containers に含める。
 * - 一覧ページの絞り込み用 `<details data-outside-close>`: `installDetailsOutsideClose` を 1 回呼べば全ページ共通で動く。
 *
 * 枠内かどうかは、操作の瞬間に確定する `composedPath()` で判定する。
 * チップの再描画などで押した要素が DOM から外れても、枠外扱いにならない。
 * ダイアログ/ポップオーバー (OUTSIDE_IGNORE) の中の操作も枠外にしない。
 */

export const OUTSIDE_IGNORE = 'dialog, [role="dialog"], [role="listbox"], [popover], [data-outside-ignore]';

/** これ以上動いたら、タップではなくスクロール/ドラッグ (文字選択など) とみなして閉じない */
export const TAP_SLOP_PX = 10;

interface PathNode {
  matches?: (selector: string) => boolean;
}

export function isInsidePath(path: readonly unknown[], containers: readonly unknown[], ignore: string = OUTSIDE_IGNORE): boolean {
  return path.some((n) => containers.includes(n) || (typeof (n as PathNode).matches === 'function' && (n as PathNode).matches?.(ignore) === true));
}

export function isTap(start: { x: number; y: number }, end: { x: number; y: number }, slop: number = TAP_SLOP_PX): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) <= slop;
}

export interface OutsideCloseEntry {
  /** 枠内とみなす要素 (パネル本体と開閉ボタンなど) */
  containers: readonly HTMLElement[];
  isOpen: () => boolean;
  close: () => void;
  /** パネル内にフォーカスがあるまま閉じるときの、フォーカスの戻し先 */
  focusOnClose?: HTMLElement;
}

const entries = new Set<OutsideCloseEntry>();
let installed = false;

const isVisible = (el: Element): boolean => el.getClientRects().length > 0;

/** 別のダイアログ/ポップオーバーが見えている間は、Esc はそちらに任せる */
function overlayVisible(): boolean {
  return [...document.querySelectorAll('dialog[open], [role="dialog"]')].some(isVisible);
}

function closeEntry(entry: OutsideCloseEntry): void {
  const active = document.activeElement;
  const hadFocus = active instanceof HTMLElement && entry.containers.some((c) => c.contains(active));
  entry.close();
  if (hadFocus && entry.focusOnClose && !entry.isOpen()) entry.focusOnClose.focus({ preventScroll: true });
}

const openDetails = (): HTMLDetailsElement[] => [...document.querySelectorAll<HTMLDetailsElement>('details[data-outside-close][open]')];

/** 押した場所と離した場所の両方が枠外のときだけ閉じる (枠内で始めた文字選択のドラッグなどで閉じない) */
function closeOutside(downPath: readonly EventTarget[], upPath: readonly EventTarget[]): void {
  const outside = (containers: readonly unknown[]): boolean => !isInsidePath(downPath, containers) && !isInsidePath(upPath, containers);
  for (const entry of entries) {
    if (entry.isOpen() && outside(entry.containers)) closeEntry(entry);
  }
  for (const d of openDetails()) {
    if (outside([d])) d.open = false;
  }
}

function install(): void {
  if (installed) return;
  installed = true;

  // click は iOS Safari で非対話要素のタップに届かないことがあるため、pointerdown/up の組でタップを判定する
  const downs = new Map<number, { x: number; y: number; path: EventTarget[] }>();
  document.addEventListener(
    'pointerdown',
    (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      downs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, path: ev.composedPath() });
    },
    true,
  );
  document.addEventListener(
    'pointerup',
    (ev) => {
      const start = downs.get(ev.pointerId);
      downs.delete(ev.pointerId);
      if (!start) return;
      if (!isTap(start, { x: ev.clientX, y: ev.clientY })) return;
      closeOutside(start.path, ev.composedPath());
    },
    true,
  );
  document.addEventListener(
    'pointercancel',
    (ev) => {
      downs.delete(ev.pointerId);
    },
    true,
  );

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing || overlayVisible()) return;
    for (const entry of entries) {
      if (entry.isOpen()) closeEntry(entry);
    }
    for (const d of openDetails()) {
      const hadFocus = d.contains(document.activeElement);
      d.open = false;
      if (hadFocus) d.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
    }
  });
}

export function registerOutsideClose(entry: OutsideCloseEntry): void {
  entries.add(entry);
  install();
}

/** `<details data-outside-close>` を、枠外のクリック/タップと Esc で閉じるようにする */
export function installDetailsOutsideClose(): void {
  install();
}
