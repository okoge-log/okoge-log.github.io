import updatesJson from '../data/updates/index.json';
import { getSortedPosts } from './blog';
import {
  collectUpdates,
  type OptInContentEntry,
  type RawManualUpdateItem,
  type UpdateItem,
  type UpdatePage,
} from './updates';

/**
 * ビルド時にトップ / アーカイブ用の新着一覧を取得する。
 * - ブログ記事: frontmatter で showInNews: true の記事のみ (newsAt 優先、無ければ pubDate)
 * - DB追加・語録・手動更新: src/data/updates/index.json で showInNews: true の項目のみ
 * 誤字修正や DB の日常更新では自動的に新着へ載らない。
 */
export async function loadPageUpdates(page: UpdatePage, limit = 6): Promise<UpdateItem[]> {
  const manualItems = ((updatesJson as { items?: RawManualUpdateItem[] }).items ?? []);
  const posts = page === 'top' ? await getSortedPosts() : [];
  const contentEntries: OptInContentEntry[] = posts.map((post) => ({
    id: post.id,
    kind: 'blog',
    href: `/blog/${post.id}/`,
    title: post.data.title,
    pubDate: post.data.pubDate,
    showInNews: post.data.showInNews,
    newsAt: post.data.newsAt,
    newsText: post.data.newsText,
  }));

  return collectUpdates({ manualItems, contentEntries, page, limit });
}
