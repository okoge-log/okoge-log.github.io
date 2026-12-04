import { loadCountFor, type ProgressiveOptions } from '../lib/progressive-view';
import { INDEX_ROW_ORDER, KANA_ROWS, ROW_ALNUM, ROW_OTHER, type IndexRow } from '../lib/kana';

/** 一覧ページ (キャラクター / ユニットなど) で共通利用する UI 部品 */

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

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

/**
 * 結果を下までスクロールした後に条件を変えたら、結果の先頭へ戻す。先頭付近にいる間は動かさない。
 * 絞り込み欄が固定表示 (sticky) のときは、その直下に結果の先頭が来る位置へ。そうでなければ絞り込み欄の先頭へ
 */
export function returnToListTop(searchEl: HTMLElement, gridEl: HTMLElement): void {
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
  const total = items.filter((i) => opts.matchesWithoutIndex(i)).length;
  indexEl.innerHTML =
    chip('data-row=""', `すべて <span class="ml-1 opacity-60">${total}</span>`, row === '') +
    INDEX_ROW_ORDER.map((r) => {
      const n = counts.get(r) ?? 0;
      const disabled = n === 0 && row !== r;
      return `<button type="button" class="chip min-w-[2.75rem] justify-center ${disabled ? 'pointer-events-none opacity-35' : ''}" data-row="${esc(r)}" aria-pressed="${row === r}" aria-label="${esc(rowAria(r))} ${n}件" ${disabled ? 'disabled' : ''}>${esc(rowLabel(r))}<span class="ml-1 text-[10px] opacity-60">${n}</span></button>`;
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
        return `<button type="button" class="chip min-w-[2.5rem] justify-center ${disabled ? 'pointer-events-none opacity-35' : ''}" data-kana="${k}" aria-pressed="${kana === k}" ${disabled ? 'disabled' : ''}>${k}<span class="ml-1 text-[10px] opacity-60">${n}</span></button>`;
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
