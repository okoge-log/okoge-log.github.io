import { loadCountFor, type ProgressiveOptions } from '../lib/progressive-view';
import { INDEX_ROW_ORDER, KANA_ROWS, ROW_ALNUM, ROW_OTHER, type IndexRow } from '../lib/kana';

/** 一覧ページ (キャラクター / ユニットなど) で共通利用する UI 部品 */

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** 一覧カードから詳細を、ページの開き方 (ポップアップ / 別ウィンドウ / 同じ画面) に従って開く */
export const detailOpenAttr = (name: string): string => `data-detail-open data-detail-name="${esc(name)}"`;

export const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as T;
};

export const collator = new Intl.Collator('ja');

export const rowLabel = (row: IndexRow): string => (row === ROW_ALNUM ? '英数' : row === ROW_OTHER ? '他' : row);
export const rowAria = (row: IndexRow): string =>
  row === ROW_ALNUM ? '英数字' : row === ROW_OTHER ? 'その他(漢字・記号など読みを推定できないもの)' : `${row}行`;

export const chip = (attrs: string, label: string, pressed: boolean, extra = ''): string =>
  `<button type="button" class="chip ${extra}" ${attrs} aria-pressed="${pressed}">${label}</button>`;

export const toggleSet = (set: Set<string>, value: string): void => {
  if (set.has(value)) set.delete(value);
  else set.add(value);
};

/**
 * 段階的読み込みの設定を、ページ共通の末尾要素 (`${prefix}-more` / `-more-status` / `-more-btn`。ProgressiveFooter.astro) から作る。
 * 1回の件数は、広い画面が wide、狭い画面が narrow (省略時は wide の半分)。unit は件数表示の数え方 (既定は「件」)。
 */
export function progressiveOptions(prefix: string, wide: number, extra: { narrow?: number; unit?: string } = {}): ProgressiveOptions {
  const count = loadCountFor(window.matchMedia('(min-width: 640px)').matches, wide, extra.narrow);
  return {
    initial: count,
    step: count,
    unit: extra.unit,
    footerEl: $(`${prefix}-more`),
    statusEl: $(`${prefix}-more-status`),
    moreEl: $<HTMLButtonElement>(`${prefix}-more-btn`),
  };
}

let skipReturnToListTop = false;

/**
 * 結果を下までスクロールした後に条件を変えたら、結果の先頭へ戻す。先頭付近にいる間は動かさない。
 * 絞り込み欄が固定表示 (sticky) のときは、その直下に結果の先頭が来る位置へ。そうでなければ絞り込み欄の先頭へ
 */
export function returnToListTop(searchEl: HTMLElement, gridEl: HTMLElement): void {
  if (skipReturnToListTop) return;
  const section = searchEl.closest('section');
  if (!section) return;
  if (getComputedStyle(section).position !== 'sticky') {
    if (section.getBoundingClientRect().top < 0) section.scrollIntoView({ behavior: 'instant', block: 'start' });
    return;
  }
  const stuckTop = Number.parseFloat(getComputedStyle(section).top) || 0;
  const y = Math.max(0, gridEl.getBoundingClientRect().top + window.scrollY - stuckTop - section.getBoundingClientRect().height - 12);
  if (window.scrollY > y) window.scrollTo({ top: y, behavior: 'instant' });
}

/** リセットボタンから、そのページの検索エリア要素を探す */
export function searchAreaOf(from: HTMLElement): HTMLElement | null {
  return (
    from.closest<HTMLElement>('#ct-sticky-stack') ??
    from.closest<HTMLElement>('[data-filter-surface]') ??
    from.closest<HTMLElement>('section[aria-label="検索と絞り込み"]') ??
    from.closest('section')
  );
}

/** sticky で張り付いている見た目位置ではなく、文書上の本来の上端 */
const documentFlowTop = (el: HTMLElement): number => {
  const stuck = getComputedStyle(el).position === 'sticky';
  const prev = el.style.position;
  if (stuck) el.style.position = 'static';
  const top = el.getBoundingClientRect().top + window.scrollY;
  if (stuck) el.style.position = prev;
  return top;
};

function scrollWindowTo(y: number): void {
  const root = document.documentElement;
  const prev = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo({ top: y, left: 0, behavior: 'instant' });
  if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
  root.style.scrollBehavior = prev;
}

const measureSearchTarget = (from: HTMLElement): { body: HTMLElement | null; y: number } | null => {
  const area = searchAreaOf(from);
  if (!area) return null;
  const header = document.querySelector<HTMLElement>('body > header');
  const headerH = header?.getBoundingClientRect().height ?? 0;
  return {
    body: area.querySelector<HTMLElement>('[id$="-filter-body"]'),
    y: Math.max(0, documentFlowTop(area) - headerH),
  };
};

/** 検索エリアの上端が、固定ヘッダーの直下に来る位置へ戻す。絞り込み本体の内側スクロールも先頭へ */
export function scrollToSearchArea(from: HTMLElement): void {
  const measured = measureSearchTarget(from);
  if (!measured) return;
  if (measured.body) measured.body.scrollTop = 0;
  if (Math.abs(window.scrollY - measured.y) < 2) return;
  scrollWindowTo(measured.y);
}

let resetScrollToken = 0;
let resetAnimFrame = 0;
let resetScrollBehavior = '';

const stopResetAnimation = (): void => {
  if (resetAnimFrame) cancelAnimationFrame(resetAnimFrame);
  resetAnimFrame = 0;
  if (resetScrollBehavior !== '') {
    document.documentElement.style.scrollBehavior = resetScrollBehavior;
    resetScrollBehavior = '';
  }
};

/** 検索条件リセットのあと、結果先頭ではなく検索エリア上端へ戻す */
export function scrollSearchAreaAfterReset(from: HTMLElement): void {
  skipReturnToListTop = true;
  stopResetAnimation();
  const token = ++resetScrollToken;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (token !== resetScrollToken) return;
      const measured = measureSearchTarget(from);
      if (!measured) {
        skipReturnToListTop = false;
        return;
      }
      const bodyFrom = measured.body?.scrollTop ?? 0;
      const startY = window.scrollY;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const span = Math.max(Math.abs(measured.y - startY), bodyFrom);
      const finish = () => {
        if (token !== resetScrollToken) return;
        const again = measureSearchTarget(from);
        const y = again?.y ?? measured.y;
        if (measured.body) measured.body.scrollTop = 0;
        if (Math.abs(window.scrollY - y) > 2) scrollWindowTo(y);
        stopResetAnimation();
        skipReturnToListTop = false;
      };
      if (reduce || span < 2) {
        finish();
        return;
      }
      const root = document.documentElement;
      resetScrollBehavior = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      const duration = Math.min(560, Math.max(280, span * 0.28));
      const t0 = performance.now();
      const onUserScroll = () => {
        if (token !== resetScrollToken) return;
        stopResetAnimation();
        skipReturnToListTop = false;
      };
      window.addEventListener('wheel', onUserScroll, { passive: true, once: true });
      window.addEventListener('touchmove', onUserScroll, { passive: true, once: true });
      const step = (now: number) => {
        if (token !== resetScrollToken) return;
        const t = Math.min(1, (now - t0) / duration);
        const eased = 1 - (1 - t) ** 3;
        window.scrollTo(0, startY + (measured.y - startY) * eased);
        if (measured.body) measured.body.scrollTop = bodyFrom * (1 - eased);
        if (t < 1) {
          resetAnimFrame = requestAnimationFrame(step);
          return;
        }
        window.removeEventListener('wheel', onUserScroll);
        window.removeEventListener('touchmove', onUserScroll);
        finish();
      };
      resetAnimFrame = requestAnimationFrame(step);
    });
  });
}

export interface IndexItem {
  row: IndexRow;
  kana: string;
}

/**
 * 頭文字インデックス (五十音の行 → 行内の文字)。
 * matchesWithoutIndex: 頭文字以外の条件を満たすか / matchesWithoutKana: 行までを含め、行内文字以外の条件を満たすか
 */
export function renderKanaIndex<T extends IndexItem>(opts: {
  indexEl: HTMLElement;
  kanaEl: HTMLElement;
  items: T[];
  row: IndexRow | '';
  kana: string;
  matchesWithoutIndex: (item: T) => boolean;
  matchesWithoutKana: (item: T) => boolean;
}): void {
  const { indexEl, kanaEl, items, row, kana } = opts;
  const counts = new Map<IndexRow, number>();
  for (const r of INDEX_ROW_ORDER) {
    counts.set(r, items.filter((i) => i.row === r && opts.matchesWithoutIndex(i)).length);
  }
  indexEl.innerHTML =
    chip('data-row=""', 'すべて', row === '') +
    INDEX_ROW_ORDER.map((r) => {
      const n = counts.get(r) ?? 0;
      const disabled = n === 0 && row !== r;
      return `<button type="button" class="chip min-w-[2.75rem] justify-center ${disabled ? 'pointer-events-none opacity-35' : ''}" data-row="${esc(r)}" aria-pressed="${row === r}" aria-label="${esc(rowAria(r))}" ${disabled ? 'disabled' : ''}>${esc(rowLabel(r))}</button>`;
    }).join('');

  const rowDef = KANA_ROWS.find((r) => r.key === row);
  if (!rowDef) {
    kanaEl.classList.add('hidden');
    kanaEl.classList.remove('flex');
    kanaEl.innerHTML = '';
    return;
  }
  kanaEl.classList.remove('hidden');
  kanaEl.classList.add('flex');
  kanaEl.innerHTML =
    chip('data-kana=""', `${rowDef.key}行すべて`, kana === '') +
    rowDef.kana
      .map((k) => {
        const n = items.filter((i) => i.row === rowDef.key && i.kana === k && opts.matchesWithoutKana(i)).length;
        const disabled = n === 0 && kana !== k;
        return `<button type="button" class="chip min-w-[2.5rem] justify-center ${disabled ? 'pointer-events-none opacity-35' : ''}" data-kana="${k}" aria-pressed="${kana === k}" ${disabled ? 'disabled' : ''}>${k}</button>`;
      })
      .join('');
}

export function readRowKana(p: URLSearchParams): { row: IndexRow | ''; kana: string } {
  const row = p.get('index') ?? '';
  const valid = (INDEX_ROW_ORDER as string[]).includes(row);
  const kana = p.get('kana') ?? '';
  const okKana = valid && KANA_ROWS.some((r) => r.key === row && (r.kana as readonly string[]).includes(kana));
  return { row: valid ? (row as IndexRow) : '', kana: okKana ? kana : '' };
}

export async function copyCurrentUrl(button: HTMLButtonElement, url: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = 'コピーしました';
  } catch {
    window.prompt('このURLをコピーしてください', url);
  }
  setTimeout(() => {
    button.textContent = label;
  }, 2000);
}
