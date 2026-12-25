/**
 * ストーリー詳細の HTML。作業環境の保存直後に、静的ページを作り直さず同じ見た目で描き直す。
 */
import { categoryStyle } from './category-color';
import { DETAIL_TITLE_H1_CLASS, DETAIL_TITLE_ICON_CLASS, storyIcon } from './entry-icon-view';
import { characterFaceHtml, unitMarkHtml } from './search-chip';
import { escapeHtml, richText, stripLinks } from './rich-text';
import { buildStoryLinks } from './story-links';
import { compareStoriesOldest } from './story-sort';
import { spoilerEpisodeLabel } from './story-spoiler';
import { partitionStoryLinks, storyDetailLinkHostLine, storyDetailLinkLabel } from './story-view-link';
import type { CharacterEntry, SeriesEntry, StoryEntry, UnitEntry } from './types';
import { withBase } from './url';
import { normalizeXPostUrl } from './x-post';

const STORIES_BACK_LABEL = 'SideM ストーリーリンク集';
const formatDate = (date: string): string => {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : date;
};
const mediaLabel = (media: string): string => media.trim();
const linksOf = (story: StoryEntry, seriesById: Map<string, SeriesEntry>) =>
  buildStoryLinks(story, seriesById.get(story.seriesIds[0] ?? '')?.wikiUrl ?? '');
const siblingsOf = (story: StoryEntry, series: SeriesEntry[], storyById: Map<string, StoryEntry>): StoryEntry[] => {
  const ids = new Set<string>();
  for (const row of series) if (story.seriesIds.includes(row.id)) for (const id of row.storyIds) ids.add(id);
  ids.delete(story.id);
  return [...ids].map((id) => storyById.get(id)).filter((row): row is StoryEntry => !!row);
};

const COPY_ICON = `<svg class="h-3.5 w-3.5" width="14" height="14" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="currentColor"><rect x="115.774" y="335.487" width="194.387" height="18.588"></rect><rect x="115.774" y="260.208" width="194.387" height="18.527"></rect><rect x="115.774" y="184.862" width="194.387" height="18.588"></rect><rect x="218.582" y="109.576" width="91.58" height="18.588"></rect><path d="M385.112,396.188V39.614c0-2.294-0.197-4.603-0.592-6.768C381.3,14.19,365.006,0,345.438,0H184.686c-11.561,0-22.598,4.603-30.741,12.747L53.637,112.986c-8.151,8.22-12.747,19.249-12.747,30.818v252.384c0,21.802,17.806,39.607,39.683,39.607h264.864C367.308,435.795,385.112,417.99,385.112,396.188z M170.634,27.529v89.074c0,9.662-3.745,13.399-13.339,13.399H68.222L170.634,27.529z M63.163,396.188V149.775h106.02c3.486,0,6.768-0.85,9.655-2.362c4.079-2.036,7.361-5.324,9.328-9.328c1.519-2.894,2.302-6.115,2.302-9.526V22.272h154.97c7.156,0,13.331,4.33,15.959,10.574c0.92,2.104,1.376,4.337,1.376,6.768v356.574c0,9.518-7.748,17.342-17.335,17.342H80.574C70.98,413.53,63.163,405.706,63.163,396.188z"></path><path d="M431.488,76.205h-26.732l1.375,22.272h25.356c9.594,0,17.349,7.748,17.349,17.342v356.573c0,9.519-7.755,17.342-17.349,17.342H166.562c-7.163,0-13.339-4.406-15.968-10.581c-0.85-2.097-1.374-4.33-1.374-6.761V456.89h-22.272v15.503c0,2.294,0.198,4.589,0.593,6.761c3.22,18.588,19.515,32.846,39.022,32.846h264.926c21.877,0,39.622-17.805,39.622-39.607V115.82C471.11,93.943,453.365,76.205,431.488,76.205z"></path></svg>`;
const COPY_HOVER_LABEL = 'リンクをコピーする';

export interface StoryDetailMaps {
  stories: StoryEntry[];
  series: SeriesEntry[];
  characters: CharacterEntry[];
  units: UnitEntry[];
}

export function storyDetailDescription(entry: StoryEntry): string {
  return stripLinks(entry.synopsis).replace(/\s+/g, ' ').slice(0, 120) || (entry.media ? `${entry.name} (${mediaLabel(entry.media)})` : entry.name);
}

function storyFilter(key: string, value: string): string {
  return withBase(`/stories/?type=story&${key}=${encodeURIComponent(value)}`);
}

const LINK_URL_TIP =
  'pointer-events-none absolute bottom-full left-0 z-30 mb-1 hidden w-max max-w-[min(36rem,calc(100vw-2rem))] break-all rounded bg-stone-900 px-2 py-1.5 text-[11px] font-normal leading-snug text-white shadow group-hover:block group-focus-visible:block';

/** エピソードリンク。ホバーとフォーカスで行き先の URL を出す。 */
export function storyEpisodeLinkHtml(url: string, label: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="group relative font-medium">${escapeHtml(label)}<span aria-hidden="true"> ↗</span><span class="${LINK_URL_TIP}" aria-hidden="true">${escapeHtml(url)}</span></a>`;
}

function copyButton(url: string, name: string): string {
  return `<span class="relative inline-flex items-center gap-1 align-middle">
  <button type="button" class="copy-link-btn peer inline-flex h-7 w-7 shrink-0 select-none items-center justify-center rounded border border-transparent text-stone-500 [-webkit-touch-callout:none] transition hover:border-stone-300 hover:bg-stone-100 hover:text-stone-700 focus-visible:border-stone-400 focus-visible:text-stone-800 data-[copied=1]:border-stone-300 data-[copied=1]:bg-stone-100 data-[copied=1]:text-stone-700 data-[copied=fail]:border-stone-300 data-[copied=fail]:bg-stone-100 data-[copied=fail]:text-stone-700 sm:h-6 sm:w-6" data-copy-link="${escapeHtml(url)}" data-copy-name="${escapeHtml(name)}" data-copied="0" aria-label="${escapeHtml(name)}のURLをコピー">
    <span data-copy-idle class="inline-flex">${COPY_ICON}</span>
  </button>
  <span class="pointer-events-none absolute bottom-full left-0 z-30 mb-1 hidden w-max rounded bg-stone-900 px-2 py-1.5 text-[11px] font-normal leading-snug text-white shadow peer-hover:block peer-focus-visible:block" aria-hidden="true">${COPY_HOVER_LABEL}</span>
  <span data-copy-feedback class="hidden text-[11px] font-medium leading-none text-stone-500" aria-live="polite"></span>
</span>`;
}

function linkList(title: string, links: { kind: Parameters<typeof storyDetailLinkLabel>[0]; url: string }[]): string {
  if (!links.length) return '';
  const items = links
    .map((link) => {
      const label = storyDetailLinkLabel(link.kind, link.url);
      return `<li class="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-sm">
        ${storyEpisodeLinkHtml(link.url, label)}
        <span class="text-xs text-stone-500">${escapeHtml(storyDetailLinkHostLine(link.kind, link.url))}</span>
        ${copyButton(link.url, label)}
      </li>`;
    })
    .join('');
  return `<div class="mb-4"><h3 class="mb-2 text-sm font-bold text-stone-800">${escapeHtml(title)}</h3><ul class="card divide-y divide-stone-200">${items}</ul></div>`;
}

function storyListHtml(stories: StoryEntry[], limit?: number): string {
  const shown = limit ? stories.slice(0, limit) : stories;
  const items = shown
    .map((story) => {
      const category = story.categories[0]
        ? `<span class="rounded-full border border-transparent px-1.5" style="${escapeHtml(categoryStyle(story.categories[0]))}">${escapeHtml(story.categories[0])}</span>`
        : '';
      const episode = story.isEpisode ? `<span class="rounded bg-accent-50 px-1.5 text-accent-800">個別エピソード</span>` : '';
      const episodeNo = story.isEpisode && story.episodeNo !== null ? `<span class="ml-1 text-xs font-normal text-stone-500">第${story.episodeNo}話</span>` : '';
      return `<li><a href="${withBase(`/stories/${encodeURIComponent(story.id)}/`)}" data-detail-open data-detail-name="${escapeHtml(story.name)}" class="block px-4 py-2.5 no-underline hover:bg-stone-50">
        <span class="flex flex-wrap items-center gap-x-2 text-[11px] text-stone-500">
          <span>${escapeHtml(story.date ? formatDate(story.date) : '日付不明')}</span>
          ${story.media ? `<span>${escapeHtml(mediaLabel(story.media))}</span>` : ''}
          ${category}${episode}
        </span>
        <span class="flex items-start gap-1.5 text-sm font-medium text-stone-900">
          ${storyIcon(story.categories, 'mt-[0.2rem] h-3.5 w-3.5')}
          <span class="min-w-0">${escapeHtml(story.name)}${episodeNo}</span>
        </span>
      </a></li>`;
    })
    .join('');
  return `<ul class="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">${items}</ul>`;
}

function gallerySection(entry: StoryEntry): string {
  const placeholder = withBase('/images/placeholder.svg');
  return `<section aria-labelledby="gallery-heading-stories-${escapeHtml(entry.id)}" class="mb-8" data-gallery data-live-gallery data-gallery-db="stories" data-gallery-id="${escapeHtml(entry.id)}" data-public-images="{}" data-gallery-heading="画像" data-gallery-placeholder="${escapeHtml(placeholder)}" data-gallery-frame="w-full max-w-lg" data-gallery-image="block h-auto max-w-full" data-gallery-columns="1" data-gallery-signature="" data-gallery-title="${escapeHtml(entry.name)}" hidden></section>`;
}

export function renderStoryDetailHtml(entry: StoryEntry, maps: StoryDetailMaps): string {
  const storyById = new Map(maps.stories.map((story) => [story.id, story]));
  const seriesById = new Map(maps.series.map((row) => [row.id, row]));
  const charId = new Map(maps.characters.map((row) => [row.name, row.id]));
  const unitId = new Map(maps.units.map((row) => [row.name, row.id]));
  const links = linksOf(entry, seriesById);
  const { official, unofficial } = partitionStoryLinks(links);
  const siblings = siblingsOf(entry, maps.series, storyById).sort(compareStoriesOldest);
  const related = entry.relatedIds.map((id) => storyById.get(id)).filter((story): story is StoryEntry => !!story);
  const entrySeries = entry.seriesIds.map((id) => seriesById.get(id)).filter((row): row is SeriesEntry => !!row);
  const voiceLabel = entry.hasVoice && !entry.voiceMissing ? 'あり' : 'なし';
  const spoilerLabel = spoilerEpisodeLabel(entry.paidTypes, entry.date);
  const showEpisodeInfo =
    entry.episodeCount !== null || entry.stillCount !== null || entry.paidTypes.length > 0 || entry.hasVoice || entry.voiceMissing || !!spoilerLabel;
  const episodeParts: string[] = [];
  if (entry.episodeCount !== null) episodeParts.push(`エピソード数 全${entry.episodeCount}話`);
  if (entry.stillCount) episodeParts.push(`スチル ${entry.stillCount} 枚`);
  if (entry.paidTypes.length > 0) episodeParts.push(entry.paidTypes.join('、'));
  episodeParts.push(`ボイス${voiceLabel}`);
  if (spoilerLabel) episodeParts.push(spoilerLabel);

  const media = entry.media ? `<a href="${escapeHtml(storyFilter('media', entry.media))}">${escapeHtml(mediaLabel(entry.media))}</a>` : '';
  const episodeBadge = entry.isEpisode
    ? `<span class="rounded bg-accent-50 px-1.5 py-0.5 text-accent-800">個別エピソード${entry.episodeNo !== null ? ` 第${entry.episodeNo}話` : ''}</span>`
    : '';
  const altNames = entry.altNames.length > 0 ? `<p class="mt-1 text-xs text-stone-500">別名: ${escapeHtml(entry.altNames.join(' / '))}</p>` : '';
  const categories =
    entry.categories.length > 0
      ? `<ul class="mt-3 flex flex-wrap gap-1.5">${entry.categories
          .map((name) => `<li><a href="${escapeHtml(storyFilter('category', name))}" class="chip no-underline" style="${escapeHtml(categoryStyle(name))}">${escapeHtml(name)}</a></li>`)
          .join('')}</ul>`
      : '';
  const synopsis = entry.synopsis
    ? `<div class="card mt-5 border-l-4 border-accent-500 bg-stone-50/80 p-4 sm:p-5"><p class="mb-1 text-xs font-bold tracking-wide text-stone-500">あらすじ</p><p class="whitespace-pre-line leading-relaxed text-stone-800">${richText(entry.synopsis)}</p></div>`
    : '';
  const note = entry.note
    ? `<section class="mt-5" aria-labelledby="note-heading"><h2 id="note-heading" class="mb-1 text-sm font-bold text-stone-700">備考 &amp; 解説</h2><p class="whitespace-pre-line text-sm leading-relaxed text-stone-600">${richText(entry.note)}</p></section>`
    : '';

  const characterHref = (name: string) => (charId.get(name) ? withBase(`/characters/${encodeURIComponent(charId.get(name)!)}/`) : storyFilter('character', name));
  const unitHref = (name: string) => (unitId.get(name) ? withBase(`/units/${encodeURIComponent(unitId.get(name)!)}/`) : storyFilter('unit', name));
  const characters =
    entry.characters.length > 0
      ? `<div class="sm:col-span-2"><dt class="mb-1 text-xs font-medium text-stone-500">登場キャラクター</dt><dd><ul class="flex flex-wrap gap-1.5">${entry.characters
          .map((name) => {
            const pickup = entry.pickupCharacters.includes(name) ? `<span class="text-[10px] text-accent-700">ピックアップ</span>` : '';
            return `<li class="inline-flex items-center gap-1"><a href="${escapeHtml(characterHref(name))}" class="chip gap-1.5 !pl-1.5 no-underline">${characterFaceHtml(name)}${escapeHtml(name)}${pickup}</a></li>`;
          })
          .join('')}</ul></dd></div>`
      : '';
  const units =
    entry.units.length > 0
      ? `<div class="sm:col-span-2"><dt class="mb-1 text-xs font-medium text-stone-500">登場ユニット</dt><dd class="flex flex-wrap gap-1.5">${entry.units
          .map((name) => `<a href="${escapeHtml(unitHref(name))}" class="chip gap-1.5 !pl-2 no-underline">${unitMarkHtml(name)}${escapeHtml(name)}</a>`)
          .join('')}</dd></div>`
      : '';
  const series =
    entrySeries.length > 0
      ? `<div class="sm:col-span-2"><dt class="mb-1 text-xs font-medium text-stone-500">シリーズ</dt><dd><ul class="flex flex-wrap gap-1.5">${entrySeries
          .map((row) => `<li><a href="${withBase(`/series/${encodeURIComponent(row.id)}/`)}" class="chip no-underline">${escapeHtml(row.name)}</a></li>`)
          .join('')}</ul></dd></div>`
      : '';
  const tags =
    entry.tags.length > 0
      ? `<div class="sm:col-span-2"><dt class="mb-1 text-xs font-medium text-stone-500">タグ</dt><dd class="flex flex-wrap gap-1.5">${entry.tags
          .map((tag) => `<a href="${escapeHtml(storyFilter('q', tag))}" class="chip no-underline">${escapeHtml(tag)}</a>`)
          .join('')}</dd></div>`
      : '';
  const episodeInfo = showEpisodeInfo
    ? `<div class="sm:col-span-2"><dt class="mb-1 text-xs font-medium text-stone-500">エピソード情報</dt><dd class="text-xs font-normal leading-relaxed text-stone-400">${escapeHtml(episodeParts.join(' / '))}</dd></div>`
    : '';
  const linksHtml =
    official.length > 0 || unofficial.length > 0
      ? `<section class="mb-8" aria-labelledby="links-heading"><h2 id="links-heading" class="mb-2 text-lg font-bold text-stone-900">エピソードリンク</h2>${linkList('公式リンク', official)}${unofficial.length ? linkList('非公式リンク', unofficial).replace('mb-4', '') : ''}<p class="mt-2 text-xs leading-relaxed text-stone-500">外部サイトへ移動します。</p></section>`
      : '';
  const relatedHtml =
    related.length > 0
      ? `<section class="mb-8" aria-labelledby="rel-heading"><h2 id="rel-heading" class="mb-2 text-lg font-bold text-stone-900">関連ストーリー</h2>${storyListHtml(related)}</section>`
      : '';
  const siblingsHtml =
    siblings.length > 0
      ? `<section class="mb-8" aria-labelledby="sib-heading"><h2 id="sib-heading" class="mb-2 text-lg font-bold text-stone-900">同じシリーズのストーリー <span class="text-sm font-normal text-stone-500">(${siblings.length}件)</span></h2>${storyListHtml(siblings, 30)}${
          siblings.length > 30 && entrySeries[0]
            ? `<p class="mt-2 text-sm"><a href="${withBase(`/stories/?type=story&series=${encodeURIComponent(entrySeries[0].id)}`)}">すべて見る(${siblings.length}件) &rarr;</a></p>`
            : ''
        }</section>`
      : '';
  const xPostUrl = normalizeXPostUrl(entry.xPostUrl);
  const xPost = xPostUrl
    ? `<section class="mb-8" aria-labelledby="x-embed-heading"><h2 id="x-embed-heading" class="mb-2 text-lg font-bold text-stone-900">関連ポスト（X）</h2><div class="x-post-embed max-w-[550px] overflow-hidden rounded-xl border border-stone-200 bg-white p-2 sm:p-3"><blockquote class="twitter-tweet" data-dnt="true" data-theme="light"><a href="${escapeHtml(xPostUrl)}"></a></blockquote></div><p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"><a href="${escapeHtml(xPostUrl)}" target="_blank" rel="noopener noreferrer" class="font-medium">この投稿を X で開く<span aria-hidden="true"> ↗</span></a>${copyButton(xPostUrl, 'Xの投稿')}</p></section>`
    : '';

  return `<p class="detail-back mb-4 text-sm"><a href="${withBase('/stories/')}" id="s-back">&larr; ${escapeHtml(STORIES_BACK_LABEL)}へ戻る</a></p>
    <header class="mb-8">
      <p class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
        <span>${escapeHtml(entry.date ? formatDate(entry.date) : '日付不明')}</span>
        ${media}${episodeBadge}
      </p>
      <h1 class="${DETAIL_TITLE_H1_CLASS}">${storyIcon(entry.categories, DETAIL_TITLE_ICON_CLASS)}<span class="min-w-0">${escapeHtml(entry.name)}</span></h1>
      ${altNames}${categories}${synopsis}${note}
    </header>
    <dl class="card mb-8 grid gap-x-6 gap-y-4 p-4 text-sm sm:grid-cols-2">${characters}${units}${series}${tags}${episodeInfo}</dl>
    ${linksHtml}
    ${gallerySection(entry)}
    ${relatedHtml}${siblingsHtml}${xPost}`;
}
