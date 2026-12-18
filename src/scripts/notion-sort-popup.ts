/**
 * Notion 風の並べ替えポップアップ。
 * ツールバーの⇅ボタンで開き、各行でキーと昇降順 (型ごとのラベル) を選ぶ。
 */
import {
  type SortDir,
  type SortKeyDef,
  type SortRule,
  directionLabel,
  encodeSortParam,
  parseSortToken,
  rulesFromSortParam,
  serializeSortRules,
  SORT_NONE,
} from '../lib/notion-sort';
import { registerOutsideClose } from './outside-close';
import { esc } from './list-ui';

export { encodeSortParam, parseSortToken, rulesFromSortParam, SORT_NONE };

export interface NotionSortPopupOptions {
  /** 開閉ボタン */
  button: HTMLButtonElement;
  /** ポップアップを置く枠 (relative)。未指定時は button の親 */
  anchor?: HTMLElement;
  keys: readonly SortKeyDef[];
  defaultRules: readonly SortRule[];
  /** 現在のルール (URL 復元後など) */
  initialRules?: readonly SortRule[];
  onChange: (rules: SortRule[], encoded: string) => void;
}

const chevron =
  '<svg class="ml-auto h-3 w-3 shrink-0 opacity-50" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M3 4.5 6 8l3-3.5"/></svg>';

const sortIcon =
  '<svg class="h-4 w-4" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M5 3v10M5 3 3.2 4.8M5 3l1.8 1.8M11 13V3M11 13l1.8-1.8M11 13l-1.8-1.8"/></svg>';

export function sortToolbarButtonHtml(id: string): string {
  return `<button id="${esc(id)}" type="button" class="btn-outline relative !px-2 !py-1.5 text-stone-600" aria-expanded="false" aria-haspopup="dialog" aria-label="並べ替え" title="並べ替え">${sortIcon}<span data-sort-badge class="absolute -right-1 -top-1 hidden min-w-[1rem] rounded-full bg-accent-600 px-1 text-[10px] font-medium leading-4 text-white" aria-hidden="true"></span></button>`;
}

export function createNotionSortPopup(o: NotionSortPopupOptions): {
  getRules: () => SortRule[];
  setRules: (rules: SortRule[]) => void;
  close: () => void;
} {
  const keys = o.keys;
  const keyById = new Map(keys.map((k) => [k.id, k]));
  let rules: SortRule[] = [...(o.initialRules ?? o.defaultRules)];
  const anchor = o.anchor ?? o.button.parentElement ?? o.button;

  const panel = document.createElement('div');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '並べ替え');
  panel.className =
    'absolute right-0 top-full z-30 mt-1 w-[min(100vw-1.5rem,26rem)] rounded-lg border border-stone-200 bg-white p-2 shadow-lg';
  if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';
  anchor.appendChild(panel);

  const badge = o.button.querySelector<HTMLElement>('[data-sort-badge]');

  const syncBadge = () => {
    const n = rules.length;
    if (badge) {
      badge.textContent = String(n);
      badge.classList.toggle('hidden', n === 0);
    }
    o.button.classList.toggle('!border-accent-500', n > 0);
    o.button.classList.toggle('!text-accent-800', n > 0);
  };

  const emit = () => {
    syncBadge();
    o.onChange(rules.map((r) => ({ ...r })), serializeSortRules(rules));
  };

  const place = () => {
    const margin = 8;
    const anchorRect = anchor.getBoundingClientRect();
    const width = Math.min(26 * 16, window.innerWidth - margin * 2);
    panel.style.width = `${width}px`;
    panel.style.right = 'auto';
    let left = anchorRect.right - width;
    left = Math.min(Math.max(margin, left), window.innerWidth - margin - width);
    panel.style.left = `${left - anchorRect.left}px`;
  };

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    o.button.setAttribute('aria-expanded', String(open));
    if (open) {
      render();
      place();
      panel.querySelector<HTMLElement>('select, button')?.focus({ preventScroll: true });
    }
  };

  const unusedKeys = (): SortKeyDef[] => keys.filter((k) => !rules.some((r) => r.key === k.id));

  const keyOptions = (current: string): string =>
    keys
      .filter((k) => k.id === current || !rules.some((r) => r.key === k.id))
      .map((k) => `<option value="${esc(k.id)}" ${k.id === current ? 'selected' : ''}>${esc(k.label)}</option>`)
      .join('');

  const dirOptions = (keyId: string, dir: SortDir): string => {
    const type = keyById.get(keyId)?.type ?? 'text';
    return (['asc', 'desc'] as const)
      .map((d) => `<option value="${d}" ${d === dir ? 'selected' : ''}>${esc(directionLabel(type, d))}</option>`)
      .join('');
  };

  function render(): void {
    const rows = rules
      .map(
        (r, i) => `<div class="flex items-center gap-1.5" data-sort-row="${i}">
  <label class="sr-only" for="nsort-key-${i}">並べ替えの基準</label>
  <select id="nsort-key-${i}" data-role="key" class="field !min-w-0 !flex-1 !py-1.5 !pr-7 text-xs">${keyOptions(r.key)}</select>
  <label class="sr-only" for="nsort-dir-${i}">並べ替えの方向</label>
  <select id="nsort-dir-${i}" data-role="dir" class="field !min-w-0 !flex-[1.2] !py-1.5 !pr-7 text-xs">${dirOptions(r.key, r.dir)}</select>
  <button type="button" data-role="remove" class="shrink-0 rounded p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="この並べ替えを削除">×</button>
</div>`,
      )
      .join('');

    const canAdd = unusedKeys().length > 0;
    panel.innerHTML = `<div class="space-y-1.5">${rows || '<p class="px-1 py-2 text-xs text-stone-500">並べ替えなし</p>'}
<div class="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-2">
  <button type="button" data-role="add" class="text-xs font-medium text-accent-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40" ${canAdd ? '' : 'disabled'}>並べ替えを追加</button>
  <button type="button" data-role="reset" class="ml-auto text-xs text-stone-500 hover:text-stone-800 hover:underline">既定に戻す</button>
</div></div>`;
  }

  panel.addEventListener('change', (ev) => {
    const sel = (ev.target as HTMLElement).closest('select');
    if (!sel) return;
    const row = sel.closest<HTMLElement>('[data-sort-row]');
    if (!row) return;
    const i = Number(row.dataset.sortRow);
    if (!Number.isFinite(i) || !rules[i]) return;
    if (sel.dataset.role === 'key') {
      const key = sel.value;
      if (!keyById.has(key) || rules.some((r, j) => j !== i && r.key === key)) return;
      rules[i] = { key, dir: rules[i].dir };
      render();
    } else if (sel.dataset.role === 'dir') {
      const dir = sel.value as SortDir;
      if (dir !== 'asc' && dir !== 'desc') return;
      rules[i] = { ...rules[i], dir };
    }
    emit();
  });

  panel.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-role]');
    if (!btn) return;
    const role = btn.dataset.role;
    if (role === 'remove') {
      const row = btn.closest<HTMLElement>('[data-sort-row]');
      if (!row) return;
      const i = Number(row.dataset.sortRow);
      if (!Number.isFinite(i)) return;
      rules.splice(i, 1);
      render();
      emit();
    } else if (role === 'add') {
      const next = unusedKeys()[0];
      if (!next) return;
      rules.push({ key: next.id, dir: 'asc' });
      render();
      emit();
    } else if (role === 'reset') {
      rules = o.defaultRules.map((r) => ({ ...r }));
      render();
      emit();
    }
  });

  o.button.addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpen(panel.hidden);
  });

  // role=dialog があると outside-close の Esc がスキップされるため、キャプチャ段階で閉じる
  document.addEventListener(
    'keydown',
    (ev) => {
      if (panel.hidden || ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing) return;
      ev.preventDefault();
      ev.stopPropagation();
      setOpen(false);
      o.button.focus({ preventScroll: true });
    },
    true,
  );

  registerOutsideClose({
    containers: [o.button, panel],
    isOpen: () => !panel.hidden,
    close: () => setOpen(false),
    focusOnClose: o.button,
  });

  syncBadge();

  return {
    getRules: () => rules.map((r) => ({ ...r })),
    setRules: (next) => {
      rules = next.map((r) => ({ ...r }));
      syncBadge();
      if (!panel.hidden) render();
    },
    close: () => setOpen(false),
  };
}

export { sortIcon, chevron };
