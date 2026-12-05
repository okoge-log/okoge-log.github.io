/**
 * ストーリーまとめに漫画を統合した一覧の、種別まわりの純粋関数 (種別の絞り込み・種別専用の条件・混在時の並び順・旧 /manga/ の URL 読み替え)。
 * 依存は story-sort.ts のみで、Node のテストからも読み込める。
 */
import {
  type SortRule,
  type StorySortable,
  compareStories,
  compareStoriesByRules,
  CHRONOLOGICAL_SORT,
  NOTION_SORT,
  STORY_NOTION_SORT,
} from './story-sort.ts';

export type EntryKind = 'story' | 'manga';

/**
 * 「漫画以外のエントリ全体」(種別 story) の表示名。種別の切り替え・カードのバッジ・「◯◯のみ」の注記・説明文がこの 1 か所を参照する。
 * 名称を変えるときはここだけ直す (URL の type=story やデータ上のカテゴリ名「ストーリー」とは無関係)。
 */
export const STORY_KIND_LABEL = 'メイン';
export const MANGA_KIND_LABEL = '漫画';

/** 種別の絞り込み (URL の type)。空文字は「すべて」 */
export const ENTRY_TYPES: { value: EntryKind; label: string }[] = [
  { value: 'story', label: STORY_KIND_LABEL },
  { value: 'manga', label: MANGA_KIND_LABEL },
];
export const ENTRY_KIND_LABEL: Record<EntryKind, string> = { story: STORY_KIND_LABEL, manga: MANGA_KIND_LABEL };
/** 「◯◯検索のみ」の注記 (その種別にしか無い条件の見出しに付ける) */
export const onlyLabel = (kind: EntryKind): string => `${ENTRY_KIND_LABEL[kind]}検索のみ`;

export const isEntryKind = (v: unknown): v is EntryKind => v === 'story' || v === 'manga';

/** 種別の絞り込み値 (空・不正な値は「すべて」) に項目の種別が当てはまるか */
export const matchesType = (kind: EntryKind, type: string): boolean => !isEntryKind(type) || type === kind;

/** ストーリーにしか無い項目の条件 (URL の param)。指定すると漫画は当てはまらない */
export const STORY_ONLY_PARAMS = ['major', 'category', 'paid', 'spoiler', 'voice', 'still', 'tag'] as const;
/** 漫画にしか無い項目の条件 (URL の param)。指定するとストーリーは当てはまらない */
export const MANGA_ONLY_PARAMS = ['author', 'scene', 'mangaTag'] as const;

/** 種別を選んだとき、使えなくなる (解除する) もう一方の種別専用の条件 */
export function paramsDisabledFor(type: string): readonly string[] {
  if (type === 'manga') return STORY_ONLY_PARAMS;
  if (type === 'story') return MANGA_ONLY_PARAMS;
  return [];
}

/** 種別専用の条件の判定。項目がその種別でなければ当てはまらない (値が空なら呼ばれない前提) */
export const onlyFor =
  <T extends { kind: EntryKind }, V>(kind: EntryKind, test: (item: T, value: V) => boolean) =>
  (item: T, value: V): boolean =>
    item.kind === kind && test(item, value);

/** 漫画のアーカイブ収録: 元データのアーカイブURLが http(s) のもの */
export const mangaHasArchive = (archiveUrl: string): boolean => /^https?:\/\//i.test(archiveUrl.trim());

export interface MixedSortable {
  kind: EntryKind;
  /** YYYY-MM-DD または YYYY-MM (漫画)。空は日付不明 */
  date: string;
  name: string;
  /** kind=story のときの並びキー */
  story?: StorySortable;
  /** kind=manga のときの元DBの order */
  order?: number;
}

const cmpName = (a: string, b: string): number => a.localeCompare(b, 'ja');

/**
 * ストーリーと漫画が混ざった一覧の並び。第1キーは初出 (空は常に末尾)。
 * 同じ初出どうしは、ストーリーどうしならストーリーの並び (story-sort.ts)、漫画どうしなら元DBの order → タイトル、種別が違えばストーリーが先。
 * ストーリーだけを並べたときは compareStoriesNewest / compareStoriesOldest と同じ順になる。
 */
export function compareMixed(a: MixedSortable, b: MixedSortable, dir: 'desc' | 'asc' = 'desc'): number {
  const ea = !a.date;
  const eb = !b.date;
  if (ea !== eb) return ea ? 1 : -1;
  if (!ea && a.date !== b.date) return (a.date < b.date ? -1 : 1) * (dir === 'asc' ? 1 : -1);
  if (a.kind === 'story' && b.kind === 'story' && a.story && b.story) return compareStories(a.story, b.story, dir === 'asc' ? CHRONOLOGICAL_SORT : NOTION_SORT);
  if (a.kind === 'manga' && b.kind === 'manga') return (a.order ?? 0) - (b.order ?? 0) || cmpName(a.name, b.name);
  if (a.kind !== b.kind) return a.kind === 'story' ? -1 : 1;
  return 0;
}

/**
 * Notion 風の複数キー並べ替え。ストーリー同士はルールどおり。
 * 漫画は date / name / order を使い、story 専用キーでは空扱い (末尾)。種別が違えば同じキー値のときストーリーを先に。
 */
export function compareMixedByRules(a: MixedSortable, b: MixedSortable, rules: readonly SortRule[] = STORY_NOTION_SORT): number {
  const asStory = (m: MixedSortable): StorySortable =>
    m.kind === 'story' && m.story
      ? { ...m.story, name: m.name }
      : {
          date: m.date,
          media: '',
          seriesOrder: null,
          orderValue: m.order ?? null,
          episodeNo: null,
          name: m.name,
        };

  for (const r of rules) {
    const c = compareStoriesByRules(asStory(a), asStory(b), [r]);
    if (c !== 0) return c;
  }
  if (a.kind !== b.kind) return a.kind === 'story' ? -1 : 1;
  return 0;
}

/** 旧 /manga/ 一覧の並び順のうち、統合後も選べるもの */
const LEGACY_MANGA_SORTS = ['new', 'old', 'name', 'author'];

/**
 * 旧 /manga/?... の条件を、ストーリーまとめ (/stories/) で種別=漫画に絞り込んだ条件に読み替える (先頭の ? は付けない)。
 * tag → mangaTag (漫画タグ)、media は複数指定でも先頭の1つ (統合後は単一選択)、withLink=1 → archive=yes。
 * withAuthor と sort=order (元DBの並び) は統合後に無いので捨てる。
 */
export function legacyMangaQuery(search: string): string {
  const src = new URLSearchParams(search);
  const out = new URLSearchParams();
  out.set('type', 'manga');
  const q = src.get('q')?.trim();
  if (q) out.set('q', q);
  const media = (src.get('media') ?? '').split(',').map((v) => v.trim()).find(Boolean);
  if (media) out.set('media', media);
  for (const key of ['author', 'scene', 'character', 'unit', 'series']) {
    const v = src.get(key)?.trim();
    if (v) out.set(key, v);
  }
  const tag = src.get('tag')?.trim();
  if (tag) out.set('mangaTag', tag);
  if (src.get('withLink') === '1') out.set('archive', 'yes');
  const sort = src.get('sort') ?? '';
  if (sort && sort !== 'new' && LEGACY_MANGA_SORTS.includes(sort)) out.set('sort', sort);
  return out.toString();
}
