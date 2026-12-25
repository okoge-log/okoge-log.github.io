import { siteConfig } from '../config/site';
import { loadCharactersClient, loadUnitsClient } from '../lib/characters';
import { loadSeriesClient, loadStoriesClient, normalizeSeries, normalizeStories } from '../lib/stories';
import { renderStoryDetailHtml, storyDetailDescription } from '../lib/story-detail-view';
import { storyIdFromPath } from '../lib/story-id';
import { withBase } from '../lib/url';
import { initCopyLinkButtons } from './copy-link';
import { initGalleryLightboxes } from './gallery-lightbox';
import { refreshLiveGalleries } from './live-gallery';

async function liveStories() {
  try {
    const res = await fetch(withBase('/data/stories.json'), { cache: 'no-store' });
    if (res.ok) return { stories: normalizeStories(await res.json()), error: undefined as string | undefined };
  } catch {
    /* 取得できなければ一覧用ローダーへ */
  }
  return loadStoriesClient();
}

async function liveSeries() {
  try {
    const res = await fetch(withBase('/data/series.json'), { cache: 'no-store' });
    if (res.ok) return { series: normalizeSeries(await res.json()), error: undefined as string | undefined };
  } catch {
    /* 取得できなければ一覧用ローダーへ */
  }
  return loadSeriesClient();
}

function applyTitle(name: string, description: string): void {
  const current = document.title;
  const parts = current.split(' | ');
  if (parts.length > 1) {
    parts[0] = name;
    document.title = parts.join(' | ');
  } else {
    document.title = name;
  }
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', description);
}

function loadXWidgets(): void {
  if (!document.querySelector('blockquote.twitter-tweet')) return;
  const w = window as Window & { twttr?: { widgets?: { load?: (el?: Element) => void } } };
  if (w.twttr?.widgets?.load) {
    w.twttr.widgets.load();
    return;
  }
  if (document.querySelector('script[src="https://platform.x.com/widgets.js"]')) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://platform.x.com/widgets.js';
  script.charset = 'utf-8';
  document.body.append(script);
}

/** 作業環境のストーリー詳細は、保存直後の JSON と個人用画像で描き直す */
export async function initLiveStory(): Promise<void> {
  if (typeof window === 'undefined' || siteConfig.channel !== 'work') return;
  const article = document.querySelector<HTMLElement>('[data-live-story]');
  if (!article) return;
  const id = article.dataset.storyId || storyIdFromPath(location.pathname, location.search);
  if (!id) {
    if (!article.dataset.storyId) article.innerHTML = '<p class="text-sm text-stone-600">ストーリーが見つかりません。</p>';
    return;
  }
  article.dataset.storyId = id;
  try {
    const [{ stories, error: storyError }, { series }, { characters }, { units }] = await Promise.all([
      liveStories(),
      liveSeries(),
      loadCharactersClient(),
      loadUnitsClient(),
    ]);
    if (storyError && !stories.length && article.dataset.storyId && article.querySelector('h1')) return;
    const entry = stories.find((story) => story.id === id);
    if (!entry) {
      if (!article.querySelector('h1')) article.innerHTML = '<p class="text-sm text-stone-600">ストーリーが見つかりません。</p>';
      return;
    }
    article.innerHTML = renderStoryDetailHtml(entry, { stories, series, characters, units });
    applyTitle(entry.name, storyDetailDescription(entry));
    initCopyLinkButtons();
    await refreshLiveGalleries(article);
    initGalleryLightboxes();
    loadXWidgets();
  } catch {
    /* 取得できなければビルド時の表示のまま */
  }
}
