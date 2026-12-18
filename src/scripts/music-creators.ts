import { siteConfig } from '../config/site';
import { type PreparedMusicCreator, ROLE_LABELS, loadMusicCreatorsClient, prepareMusicCreators } from '../lib/music';
import { withBase } from '../lib/url';
import { createListPage } from './list-page';
import { applyDir, buildNotionSort } from './list-sort';
import { $, collator, detailOpenAttr, esc, progressiveOptions } from './list-ui';

export async function initMusicCreators(): Promise<void> {
  const cfg = $('c-config').dataset;
  const { creators: entries, error } = await loadMusicCreatorsClient(cfg.version ?? '');
  if (error) {
    const el = $('c-error');
    el.textContent = error;
    el.classList.remove('hidden');
  }
  const creators = prepareMusicCreators(entries);

  const itemHtml = (c: PreparedMusicCreator): string => {
    const roles = (Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[])
      .filter((r) => c.counts[r] > 0)
      .map((r) => `<span class="chip !py-0 !text-[10px]">${ROLE_LABELS[r]} ${c.counts[r]}</span>`)
      .join('');
    return `<li>
  <a href="${esc(withBase(`/music-creators/${encodeURIComponent(c.id)}/`))}" ${detailOpenAttr(c.name)} class="card block h-full p-3 no-underline transition hover:border-accent-300 hover:shadow">
    <span class="block text-sm font-bold leading-snug text-stone-900">${esc(c.name)}</span>
    ${c.reading ? `<span class="block text-[11px] text-stone-500">${esc(c.reading)}</span>` : ''}
    <span class="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-stone-600">${c.counts.songs} 曲 ${roles}</span>
  </a>
</li>`;
  };

  const sort = buildNotionSort<PreparedMusicCreator>({
    keys: [
      { id: 'songs', label: '担当曲数', type: 'number' },
      { id: 'name', label: '名前', type: 'text' },
    ],
    presets: [
      { token: 'songs', rules: [{ key: 'songs', dir: 'desc' }], compare: (a, b) => b.counts.songs - a.counts.songs || collator.compare(a.reading || a.name, b.reading || b.name) },
      { token: 'name', rules: [{ key: 'name', dir: 'asc' }], compare: (a, b) => collator.compare(a.reading || a.name, b.reading || b.name) },
    ],
    compareRules: (a, b, rules) => {
      for (const r of rules) {
        let c = 0;
        if (r.key === 'songs') c = a.counts.songs - b.counts.songs;
        else if (r.key === 'name') c = collator.compare(a.reading || a.name, b.reading || b.name);
        const directed = applyDir(r.dir, c);
        if (directed) return directed;
      }
      return collator.compare(a.reading || a.name, b.reading || b.name);
    },
  });

  const page = createListPage<PreparedMusicCreator>({
    items: creators,
    haystack: (c) => c.haystack,
    renderItem: itemHtml,
    searchEl: $<HTMLInputElement>('c-search'),
    sorts: sort.sorts,
    customSort: sort.customSort,
    selects: [
      {
        param: 'role',
        el: $<HTMLSelectElement>('c-role'),
        options: (Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[]).map((r) => ({ value: r, label: ROLE_LABELS[r] })),
        test: (c, v) => (c.counts[v as keyof typeof ROLE_LABELS] ?? 0) > 0,
      },
    ],
    toggles: [],
    hidden: [],
    summaryEl: $('c-summary'),
    countEl: $('c-count'),
    countLabel: (m, t) => (m === t ? `全 ${t.toLocaleString()} 名` : `${m.toLocaleString()} 名ヒット(全 ${t.toLocaleString()} 名)`),
    gridEl: $('c-grid'),
    emptyEl: $('c-empty'),
    progressive: progressiveOptions('c', Number(cfg.pageSize) || siteConfig.musicCreatorsPageSize, { unit: '名' }),
    copyEl: $<HTMLButtonElement>('c-copy'),
    resetEl: $('c-reset'),
  });
  sort.attach('c', page, $('c-reset'));
}
