import { siteConfig } from '../config/site';
import sampleDatabase from '../data/database.sample.json';
import { resolveImageUrl } from '../lib/image';
import { normalizeDatabase } from '../lib/normalize';
import type { DatabaseItem } from '../lib/types';
import { withBase } from '../lib/url';

type SortKey = 'new' | 'old' | 'title';

interface State {
  q: string;
  category: string;
  tags: Set<string>;
  sort: SortKey;
  page: number;
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i;

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as T;
};

async function loadItems(): Promise<{ items: DatabaseItem[]; error?: string }> {
  if (!siteConfig.dbApiUrl) return { items: normalizeDatabase(sampleDatabase) };
  try {
    const res = await fetch(siteConfig.dbApiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { items: normalizeDatabase(await res.json()) };
  } catch (e) {
    console.error(e);
    return {
      items: normalizeDatabase(sampleDatabase),
      error: 'データの取得に失敗したため、サンプルデータを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}

export async function initDatabase(): Promise<void> {
  const searchEl = $<HTMLInputElement>('db-search');
  const categoryEl = $<HTMLSelectElement>('db-category');
  const sortEl = $<HTMLSelectElement>('db-sort');
  const tagsEl = $('db-tags');
  const countEl = $('db-count');
  const resetEl = $('db-reset');
  const gridEl = $('db-grid');
  const emptyEl = $('db-empty');
  const pagerEl = $('db-pagination');
  const errorEl = $('db-error');

  const modalEl = $('db-modal');
  const modalPanel = $('db-modal-panel');
  const modalImg = $<HTMLImageElement>('db-modal-img');
  const modalMeta = $('db-modal-meta');
  const modalTitle = $('db-modal-title');
  const modalSummary = $('db-modal-summary');
  const modalTags = $('db-modal-tags');
  const modalLocal = $('db-modal-local');
  const modalActions = $('db-modal-actions');
  const modalClose = $('db-modal-close');

  const folderBtn = $('local-folder-btn');
  const filesBtn = $('local-files-btn');
  const clearBtn = $<HTMLButtonElement>('local-clear-btn');
  const folderInput = $<HTMLInputElement>('local-folder-input');
  const filesInput = $<HTMLInputElement>('local-files-input');
  const localStatus = $('local-status');

  const pageSize = siteConfig.pageSize;
  const { items, error } = await loadItems();
  if (error) {
    errorEl.textContent = error;
    errorEl.classList.remove('hidden');
  }

  const byId = new Map(items.map((i) => [i.id, i]));
  const localImages = new Map<string, string>();
  let unmatchedCount = 0;

  const imageOf = (item: DatabaseItem): string => localImages.get(item.id) ?? resolveImageUrl(item.publicImageUrl);

  const state: State = { q: '', category: '', tags: new Set(), sort: 'new', page: 1 };

  const categories = [...new Set(items.map((i) => i.category))].sort((a, b) => a.localeCompare(b, 'ja'));
  const allTags = [...new Set(items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'ja'));

  categoryEl.insertAdjacentHTML(
    'beforeend',
    categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join(''),
  );

  function readUrl(): void {
    const p = new URLSearchParams(location.search);
    state.q = p.get('q') ?? '';
    const cat = p.get('category') ?? '';
    state.category = categories.includes(cat) ? cat : '';
    state.tags = new Set((p.get('tags') ?? '').split(',').filter((t) => allTags.includes(t)));
    const sort = p.get('sort');
    state.sort = sort === 'old' || sort === 'title' ? sort : 'new';
    state.page = Math.max(1, Number.parseInt(p.get('page') ?? '1', 10) || 1);
    searchEl.value = state.q;
    categoryEl.value = state.category;
    sortEl.value = state.sort;
  }

  function writeUrl(): void {
    const p = new URLSearchParams(location.search);
    const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
    set('q', state.q);
    set('category', state.category);
    set('tags', [...state.tags].join(','));
    set('sort', state.sort === 'new' ? '' : state.sort);
    set('page', state.page > 1 ? String(state.page) : '');
    const qs = p.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }

  function filtered(): DatabaseItem[] {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = items.filter((item) => {
      if (state.category && item.category !== state.category) return false;
      for (const t of state.tags) if (!item.tags.includes(t)) return false;
      if (words.length) {
        const hay = `${item.title} ${item.summary}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    const time = (i: DatabaseItem) => Date.parse(i.updatedAt) || 0;
    if (state.sort === 'new') list.sort((a, b) => time(b) - time(a));
    else if (state.sort === 'old') list.sort((a, b) => time(a) - time(b));
    else list.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    return list;
  }

  function renderTags(): void {
    tagsEl.innerHTML = allTags
      .map((t) => `<button type="button" class="chip" data-tag="${esc(t)}" aria-pressed="${state.tags.has(t)}">#${esc(t)}</button>`)
      .join('');
    if (allTags.length === 0) tagsEl.innerHTML = '<span class="text-xs text-stone-400">タグはありません</span>';
  }

  function pageNumbers(current: number, total: number): (number | '…')[] {
    const set = new Set([1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total));
    const sorted = [...set].sort((a, b) => a - b);
    const out: (number | '…')[] = [];
    sorted.forEach((n, i) => {
      if (i > 0 && n - sorted[i - 1] > 1) out.push('…');
      out.push(n);
    });
    return out;
  }

  function renderPager(totalPages: number): void {
    if (totalPages <= 1) {
      pagerEl.innerHTML = '';
      return;
    }
    const btn = (label: string, page: number, opts: { current?: boolean; disabled?: boolean; aria?: string } = {}) =>
      `<button type="button" class="chip !px-3 !py-1.5 ${opts.disabled ? 'pointer-events-none opacity-40' : ''}" data-page="${page}" ${
        opts.current ? 'aria-current="page" aria-pressed="true"' : ''
      } ${opts.disabled ? 'disabled' : ''} ${opts.aria ? `aria-label="${opts.aria}"` : `aria-label="${page}ページ目"`}>${label}</button>`;
    pagerEl.innerHTML =
      btn('‹ 前へ', state.page - 1, { disabled: state.page <= 1, aria: '前のページ' }) +
      pageNumbers(state.page, totalPages)
        .map((n) => (n === '…' ? '<span class="px-1 text-stone-400">…</span>' : btn(String(n), n, { current: n === state.page })))
        .join('') +
      btn('次へ ›', state.page + 1, { disabled: state.page >= totalPages, aria: '次のページ' });
  }

  function render(scrollToTop = false): void {
    const list = filtered();
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * pageSize;
    const pageItems = list.slice(start, start + pageSize);

    countEl.textContent =
      list.length === items.length
        ? `全 ${items.length} 件` + (totalPages > 1 ? `(${state.page} / ${totalPages} ページ)` : '')
        : `${list.length} 件ヒット(全 ${items.length} 件)` + (totalPages > 1 ? `(${state.page} / ${totalPages} ページ)` : '');

    gridEl.innerHTML = pageItems
      .map(
        (item) => `<li>
  <button type="button" class="card group block h-full w-full overflow-hidden text-left transition hover:-translate-y-0.5 hover:border-accent-300 hover:shadow" data-id="${esc(item.id)}" aria-haspopup="dialog">
    <img src="${esc(imageOf(item))}" alt="" loading="lazy" decoding="async" class="aspect-[4/3] w-full bg-stone-100 object-cover" />
    <span class="block p-3">
      <span class="block text-xs text-stone-500">${esc(item.category)}${localImages.has(item.id) ? ' ・ <span class="text-accent-700">ローカル画像</span>' : ''}</span>
      <span class="mt-0.5 line-clamp-2 block text-sm font-medium text-stone-800">${esc(item.title)}</span>
    </span>
  </button>
</li>`,
      )
      .join('');
    emptyEl.classList.toggle('hidden', list.length > 0);
    renderTags();
    renderPager(totalPages);
    writeUrl();
    if (scrollToTop) $('db-search').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- 詳細モーダル ----
  let lastFocus: HTMLElement | null = null;
  let openId: string | null = null;

  function openModal(id: string): void {
    const item = byId.get(id);
    if (!item) return;
    openId = id;
    lastFocus = document.activeElement as HTMLElement | null;
    modalImg.src = imageOf(item);
    modalImg.alt = item.title;
    modalMeta.textContent = `${item.category}${item.updatedAt ? ` ・ 更新: ${item.updatedAt}` : ''}`;
    modalTitle.textContent = item.title;
    modalSummary.textContent = item.summary;
    modalTags.innerHTML = item.tags.map((t) => `<li><span class="chip">#${esc(t)}</span></li>`).join('');
    modalLocal.classList.toggle('hidden', !localImages.has(item.id));
    modalActions.innerHTML = item.relatedBlogSlug
      ? `<a class="btn" href="${esc(withBase(`/blog/${encodeURIComponent(item.relatedBlogSlug)}/`))}">関連ブログ記事を読む</a>`
      : '';
    modalEl.classList.remove('hidden');
    modalEl.classList.add('flex');
    document.body.classList.add('overflow-hidden');
    modalPanel.focus();
  }

  function closeModal(): void {
    if (modalEl.classList.contains('hidden')) return;
    modalEl.classList.add('hidden');
    modalEl.classList.remove('flex');
    document.body.classList.remove('overflow-hidden');
    openId = null;
    lastFocus?.focus();
  }

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) closeModal();
  });
  modalClose.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (modalEl.classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    } else if (e.key === 'Tab') {
      const focusable = [...modalEl.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
      if (focusable.length === 0) {
        e.preventDefault();
        modalPanel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === modalPanel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // ---- フィルタ操作 ----
  let searchTimer: number | undefined;
  searchEl.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.q = searchEl.value.trim();
      state.page = 1;
      render();
    }, 150);
  });
  categoryEl.addEventListener('change', () => {
    state.category = categoryEl.value;
    state.page = 1;
    render();
  });
  sortEl.addEventListener('change', () => {
    state.sort = sortEl.value as SortKey;
    state.page = 1;
    render();
  });
  tagsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tag]');
    if (!btn) return;
    const tag = btn.dataset.tag as string;
    if (state.tags.has(tag)) state.tags.delete(tag);
    else state.tags.add(tag);
    state.page = 1;
    render();
  });
  resetEl.addEventListener('click', () => {
    state.q = '';
    state.category = '';
    state.tags.clear();
    state.sort = 'new';
    state.page = 1;
    searchEl.value = '';
    categoryEl.value = '';
    sortEl.value = 'new';
    render();
  });
  pagerEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
    if (!btn || btn.disabled) return;
    state.page = Number(btn.dataset.page);
    render(true);
  });
  gridEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (btn?.dataset.id) openModal(btn.dataset.id);
  });

  // ---- ローカル画像の紐づけ (サーバー送信なし・ブラウザメモリ上のみ) ----
  function updateLocalStatus(selected?: number): void {
    const n = localImages.size;
    clearBtn.disabled = n === 0;
    if (n === 0 && selected === undefined) {
      localStatus.textContent = 'ローカル画像は紐づけられていません。';
      return;
    }
    let text = `${n}件のローカル画像を紐づけ中`;
    if (selected !== undefined) {
      text += `(選択 ${selected} 枚中、IDに一致しなかった画像 ${unmatchedCount} 枚)`;
    }
    localStatus.textContent = text;
  }

  function linkFiles(fileList: FileList | null): void {
    const files = [...(fileList ?? [])].filter((f) => f.type.startsWith('image/') || IMAGE_EXT.test(f.name));
    if (files.length === 0) {
      localStatus.textContent = '選択された中に画像ファイルが見つかりませんでした。';
      return;
    }
    const lowerIds = new Map(items.map((i) => [i.id.toLowerCase(), i.id]));
    unmatchedCount = 0;
    for (const file of files) {
      const stem = file.name.replace(/\.[^.]+$/, '');
      const id = byId.has(stem) ? stem : lowerIds.get(stem.toLowerCase());
      if (!id) {
        unmatchedCount++;
        continue;
      }
      const prev = localImages.get(id);
      if (prev) URL.revokeObjectURL(prev);
      localImages.set(id, URL.createObjectURL(file));
    }
    updateLocalStatus(files.length);
    render();
    if (openId) openModal(openId);
  }

  function clearLocal(): void {
    for (const url of localImages.values()) URL.revokeObjectURL(url);
    localImages.clear();
    unmatchedCount = 0;
    updateLocalStatus();
    render();
    if (openId) openModal(openId);
  }

  folderBtn.addEventListener('click', () => folderInput.click());
  filesBtn.addEventListener('click', () => filesInput.click());
  for (const input of [folderInput, filesInput]) {
    input.addEventListener('change', () => {
      linkFiles(input.files);
      input.value = '';
    });
  }
  clearBtn.addEventListener('click', clearLocal);
  window.addEventListener('pagehide', () => {
    for (const url of localImages.values()) URL.revokeObjectURL(url);
  });

  // ---- 初期表示 ----
  readUrl();
  render();
  const initialId = new URLSearchParams(location.search).get('id');
  if (initialId) {
    openModal(initialId);
    const p = new URLSearchParams(location.search);
    p.delete('id');
    const qs = p.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }
}
