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

export function pageNumbers(current: number, total: number): (number | '…')[] {
  const set = new Set([1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push('…');
    out.push(n);
  });
  return out;
}

export function renderPager(el: HTMLElement, page: number, totalPages: number): void {
  if (totalPages <= 1) {
    el.innerHTML = '';
    return;
  }
  const btn = (label: string, target: number, opts: { current?: boolean; disabled?: boolean; aria?: string } = {}) =>
    `<button type="button" class="chip !px-3 !py-1.5 ${opts.disabled ? 'pointer-events-none opacity-40' : ''}" data-page="${target}" ${
      opts.current ? 'aria-current="page" aria-pressed="true"' : ''
    } ${opts.disabled ? 'disabled' : ''} aria-label="${opts.aria ?? `${target}ページ目`}">${label}</button>`;
  el.innerHTML =
    btn('‹ 前へ', page - 1, { disabled: page <= 1, aria: '前のページ' }) +
    pageNumbers(page, totalPages)
      .map((n) => (n === '…' ? '<span class="px-1 text-stone-400">…</span>' : btn(String(n), n, { current: n === page })))
      .join('') +
    btn('次へ ›', page + 1, { disabled: page >= totalPages, aria: '次のページ' });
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
