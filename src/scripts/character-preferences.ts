import { comparePreferences, type PreferenceEntry } from '../lib/preferences';

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const preferenceItemHtml = (name: string, note: string): string => {
  if (!note) return escapeHtml(name);
  return `<span data-note-trigger="1" data-note-title="${escapeHtml(name)}" data-note-body="${escapeHtml(note)}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="c-note-pop" class="cursor-help rounded-sm underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-500">${escapeHtml(name)}<span class="sr-only">（説明）</span></span>`;
};

const linesFor = (rows: PreferenceEntry[], categories: readonly string[]) => {
  const blocks: { category: string; html: string }[] = [];
  for (const category of categories) {
    const items = rows.filter((row) => row.category === category);
    if (!items.length) continue;
    const value = items
      .map((row, index) => `${index ? '<span class="text-stone-400">、</span>' : ''}${preferenceItemHtml(row.name, row.note)}`)
      .join('');
    blocks.push({ category, html: value });
  }
  return blocks;
};

const paintCard = (host: HTMLElement, blocks: { category: string; html: string }[]) => {
  host.replaceChildren();
  for (const block of blocks) {
    const row = document.createElement('div');
    row.className = 'grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 border-stone-200 py-1.5 [&:not(:last-child)]:border-b';
    const label = document.createElement('span');
    label.className = 'text-[10px] font-bold text-stone-600';
    label.textContent = block.category;
    const value = document.createElement('div');
    value.className = 'text-sm text-stone-900';
    value.innerHTML = block.html;
    row.append(label, value);
    host.append(row);
  }
};

const digest = (rows: PreferenceEntry[]) => rows.map((row) => `${row.id}\t${row.category}\t${row.name}\t${row.note}\t${row.order}`).join('\n');

export async function refreshCharacterPreferences(root: HTMLElement) {
  const character = root.dataset.characterName || '';
  if (!character) return;
  const url = root.dataset.preferencesUrl || '/data/preferences.json';
  let payload: PreferenceEntry[];
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return;
    payload = (await res.json()) as PreferenceEntry[];
  } catch {
    return;
  }
  const rows = payload
    .filter((row) => row.character === character && row.published !== false && row.status !== '保留')
    .sort(comparePreferences);
  const source = root.dataset.preferenceSource || 'none';
  const baked = root.dataset.preferenceDigest || '';
  const nextDigest = digest(rows);
  if (baked && baked === nextDigest) return;

  const likeHost = root.querySelector<HTMLElement>('[data-pref-like]');
  const dislikeHost = root.querySelector<HTMLElement>('[data-pref-dislike]');
  if (!likeHost || !dislikeHost) return;

  if (!rows.length) {
    if (source === 'legacy') return;
    paintCard(likeHost, []);
    paintCard(dislikeHost, []);
    root.classList.add('hidden');
    root.toggleAttribute('hidden', true);
    root.dataset.preferenceDigest = nextDigest;
    return;
  }

  root.dataset.preferenceDigest = nextDigest;
  const likeBlocks = linesFor(rows, ['好きな食べ物', '好きなもの・こと']);
  const dislikeBlocks = linesFor(rows, ['苦手な食べ物', '苦手なもの・こと']);
  paintCard(likeHost, likeBlocks);
  paintCard(dislikeHost, dislikeBlocks);
  const empty = !likeBlocks.length && !dislikeBlocks.length;
  root.classList.toggle('hidden', empty);
  root.toggleAttribute('hidden', empty);
  root.dataset.preferenceSource = 'list';
}

const init = () => {
  const root = document.getElementById('c-preference-sheet');
  if (!root) return;
  void refreshCharacterPreferences(root);
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();