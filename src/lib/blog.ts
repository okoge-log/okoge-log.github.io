import { getCollection, type CollectionEntry } from 'astro:content';

export type BlogEntry = CollectionEntry<'blog'>;

export interface GetPostsOptions {
  /** true なら下書きも含める (専用プレビュー用) */
  includeDrafts?: boolean;
}

export async function getSortedPosts(opts: GetPostsOptions = {}): Promise<BlogEntry[]> {
  const posts = await getCollection('blog');
  const filtered = opts.includeDrafts ? posts : posts.filter((p) => !p.data.draft);
  return filtered.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export function getAllTags(posts: BlogEntry[]): { tag: string; count: number }[] {
  const map = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.data.tags) map.set(tag, (map.get(tag) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ja'));
}

export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date);
}

/** Astro content id → 公開 / プレビュー pathname */
export function blogPublicPath(id: string): string {
  return `/blog/${id}/`;
}

export function blogPreviewPath(id: string): string {
  return `/blog/preview/${id}/`;
}
