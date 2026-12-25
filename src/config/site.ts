/**
 * サイト全体の設定。サブドメイン分離 (db.example.com / blog.example.com など) へ
 * 横展開する際も、基本的にこのファイルと .env だけを書き換えれば済むようにしている。
 */
const env = import.meta.env;

const clean = (value: string | undefined): string => (value ?? '').trim();

/** work = 作業用 (ローカル / Cloudflare の非本番)。production = GitHub Pages に出すビルド。 */
const channel: 'work' | 'production' = (() => {
  const raw = clean(env.PUBLIC_SITE_CHANNEL);
  if (raw === 'work' || raw === 'production') return raw;
  return import.meta.env.DEV ? 'work' : 'production';
})();

/** 公開サイトをメンテナンス画面だけにする。手元の dev では中身を表示したまま知らせる。 */
const maintenance = clean(env.PUBLIC_SITE_MAINTENANCE) === 'on';

export interface NavItem {
  readonly label: string;
  readonly shortLabel?: string;
  readonly href: string;
  readonly description?: string;
  /** 各ページの document title と h1 に使う正式名称 (label はタブ・フッター・入口カードなどの縮小名) */
  readonly officialTitle?: string;
  /** public/ 配下のアイコン SVG パス (base を含まない。装飾用で currentColor 塗り) */
  readonly icon?: string;
  /** このナビ項目をアクティブ表示する追加のパス接頭辞 */
  readonly matchPrefixes?: readonly string[];
  /** true ならヘッダー・フッターのナビには出さず、トップや /archive/ の入口カードにだけ載せる */
  readonly entryCardOnly?: boolean;
}

/**
 * サイト名・各セクション名の一元設定。
 * 後から名称を変更する場合は、ここ (または対応する PUBLIC_*_TITLE 環境変数) のみを書き換えれば全ページに反映される。
 */
const siteTitle = clean(env.PUBLIC_SITE_TITLE) || 'Okoge-Log';
const quotesTitle = clean(env.PUBLIC_QUOTES_TITLE) || '明日に使えるSideMパッション語録';
const blogTitle = clean(env.PUBLIC_BLOG_TITLE) || 'パッションデスク';
const archiveTitle = clean(env.PUBLIC_ARCHIVE_TITLE) || 'アイマス パッションアーカイブ';

const sections = {
  quotes: {
    title: quotesTitle,
    shortTitle: 'パッション語録',
    href: '/quotes/',
    lead: '語録・称号・アイテム・名場面などを、五十音・キャラクター・カテゴリ・キーワードで探せます。カードを開くと詳しい解説を読めます。',
    summary: 'SideMの古今東西のパッション語録・称号・名場面を五十音やキャラクターで探せます。',
  },
  blog: {
    title: blogTitle,
    href: '/blog/',
    lead: '作品の裏話や考察、制作メモなど、作者目線の解説記事です。',
    summary: '作者目線の解説や考察、制作メモなどを読めます。',
  },
  archive: {
    title: archiveTitle,
    badge: 'DATA ARCHIVE',
    href: '/archive/',
    lead: '作者の所管を含まない、キャラクター・ストーリー・衣装＆立ち絵・楽曲・資料などの事実データベース群です。',
  },
} as const;

/** 作者の所管・解説コンテンツのナビゲーション (メインエリア) */
const mainNav: readonly NavItem[] = [
  { label: 'トップ', href: '/' },
  { label: sections.quotes.title, shortLabel: sections.quotes.shortTitle, href: sections.quotes.href },
  { label: sections.blog.title, href: sections.blog.href },
];

/**
 * 漫画の一覧はストーリーまとめに統合した (`/stories/?type=manga`)。
 * トップ・/archive/ 入口カード・ヘッダー／フッターには出さず、ストーリーまとめ内の種別絞り込みと旧 URL 転送で案内する。
 * 漫画の詳細 /manga/<id>/ と漫画作者のページでは、ナビの「ストーリー」をアクティブ表示する。
 */
export const MANGA_LIST_HREF = '/stories/?type=manga';

/** データまとめ (別サイト風エリア) のナビゲーション */
const archiveNav: readonly NavItem[] = [
  {
    label: 'キャラクター',
    icon: '/icons/character.svg',
    href: '/characters/',
    officialTitle: 'SideM キャラクターデータベース',
    description: 'プロフィールを五十音・ユニット・属性・誕生月などで探せます。',
  },
  {
    label: 'ユニット',
    icon: '/icons/unit.svg',
    href: '/units/',
    officialTitle: 'SideM ユニットデータベース',
    description: 'ユニットとメンバーを一覧できます。',
  },
  {
    label: 'ストーリー',
    icon: '/icons/dictionary.svg',
    href: '/stories/',
    officialTitle: 'SideM ストーリーリンク集',
    description: 'ストーリー・イベントと漫画を、キャラクターやシリーズ、媒体で探せます。',
    matchPrefixes: ['/manga/', '/manga-authors/'],
  },
  {
    label: 'シリーズ',
    icon: '/icons/series.svg',
    href: '/series/',
    officialTitle: 'SideM シリーズアルバム',
    description: 'イベント・企画ごとのシリーズと収録ストーリーを一覧できます。',
  },
  {
    label: '呼称表',
    icon: '/icons/call-table.svg',
    href: '/call-table/',
    officialTitle: 'アイマス パッション呼称表',
    description: 'キャラクター同士の呼び方をマトリクスで一覧できます。',
  },
  {
    label: '衣装＆立ち絵',
    icon: '/icons/costume.svg',
    href: '/costumes/',
    officialTitle: 'SideM 衣装＆立ち絵データベース',
    description: '衣装と衣装種別をキャラクターや媒体別に探せます。',
    matchPrefixes: ['/costume-types/'],
  },
  {
    label: '資料',
    icon: '/icons/document.svg',
    href: '/documents/',
    officialTitle: 'SideM 雑多資料データベース',
    description: '背景・設定資料・アイテム・称号などの資料一覧です。',
  },
  {
    label: 'フォト＆カード',
    icon: '/icons/card.svg',
    href: '/cards/',
    officialTitle: 'SideM フォト＆カードデータベース',
    description: 'カード情報をレアリティ・媒体・キャラクター別に探せます。',
  },
  {
    label: '公式ライト',
    icon: '/icons/light.svg',
    href: '/lights/',
    officialTitle: 'SideM 公式コンサートライトデータベース',
    description: '公式コンサートライトの種類・電池と持ち物リストを確認できます。',
  },
  {
    label: '楽曲',
    icon: '/icons/song.svg',
    href: '/albums/',
    officialTitle: 'SideM 楽曲データベース',
    description: '楽曲・アルバム・クリエイター情報を横断して探せます。',
    matchPrefixes: ['/songs/', '/music-creators/'],
  },
];

export interface ArchiveEntryBlock {
  /** archiveNav の href。メインカードとして表示する */
  readonly main: string;
  /** メインカードの直下に小さく置くサブ項目 (archiveNav の href) */
  readonly subs?: readonly string[];
  /** 他より大きく目立たせる最優先カード */
  readonly hero?: boolean;
  /** 2 列グリッドで右列 (直前のカードの下) に置く */
  readonly rightColumn?: boolean;
  /** 2 列グリッドで右列の 1 行目に置く (DOM 順では後ろでも、先頭行の右に並べる) */
  readonly topRight?: boolean;
  /** 2 列グリッドで左右をまたいで全幅にする */
  readonly fullWidth?: boolean;
}

export interface ArchiveEntrySection {
  readonly blocks: readonly ArchiveEntryBlock[];
}

/**
 * アーカイブ入口 (/archive/) の DB カードの並びとグループ分け。
 * ヘッダー・フッターなどが使う archiveNav の並びとは独立している。
 * 先頭セクション: キャラクター｜ユニット。次セクション: ストーリーリンク｜シリーズアルバム (横並び)。
 */
const archiveEntrySections: readonly ArchiveEntrySection[] = [
  { blocks: [{ main: '/characters/' }, { main: '/units/' }] },
  { blocks: [{ main: '/stories/' }, { main: '/series/' }] },
  { blocks: [{ main: '/costumes/' }, { main: '/call-table/' }] },
  { blocks: [{ main: '/cards/' }, { main: '/documents/' }] },
  { blocks: [{ main: '/albums/' }] },
  { blocks: [{ main: '/lights/' }] },
];

/** データまとめエリアとして扱う URL パス接頭辞 (入口ページ・サブ一覧・詳細を含む) */
const archivePathPrefixes: readonly string[] = [
  sections.archive.href,
  ...archiveNav.flatMap((item) => [item.href, ...(item.matchPrefixes ?? [])]),
];

/** ヘッダー・フッターに並べるデータまとめのナビ (入口カード専用の項目を除く) */
const archiveNavLinks: readonly NavItem[] = archiveNav.filter((item) => !item.entryCardOnly);

/** archiveNav の href から、そのページの正式名称 (未設定なら label) を返す */
export const archiveOfficialTitle = (href: string): string => {
  const item = archiveNav.find((nav) => nav.href === href || nav.matchPrefixes?.includes(href));
  if (!item) throw new Error(`archiveNav に ${href} がありません`);
  return item.officialTitle ?? item.label;
};

export const siteConfig = {
  /** 作業用ビルドでは noindex とバナーを出し、下書きプレビュー以外は本番に載せない */
  channel,
  maintenance,
  title: siteTitle,
  description:
    clean(env.PUBLIC_SITE_DESCRIPTION) ||
    `${siteTitle} — ${sections.quotes.title}・解説${sections.blog.title}と、${sections.archive.title}をひとつの入り口から。`,
  language: 'ja',
  sections,

  /** ブランドカラー設定 (既定: #0fbe94。変更すると CSS 変数と theme-color に一元反映) */
  theme: {
    brandColor: clean(env.PUBLIC_BRAND_COLOR) || '#0fbe94',
  },

  /** 外部API・画像の設定 (すべて .env の PUBLIC_* で上書き) */
  callTableApiUrl: clean(env.PUBLIC_GAS_CALLTABLE_API_URL),
  /** 呼称表 JSON の thumb（sidem/1.webp）を結合する公開サムネイルの基準 URL */
  thumbBaseUrl: clean(env.PUBLIC_THUMB_BASE_URL).replace(/\/+$/, ''),
  quotesApiUrl: clean(env.PUBLIC_GAS_QUOTES_API_URL),
  charactersApiUrl: clean(env.PUBLIC_GAS_CHARACTERS_API_URL),
  unitsApiUrl: clean(env.PUBLIC_GAS_UNITS_API_URL),
  storiesApiUrl: clean(env.PUBLIC_GAS_STORIES_API_URL),
  seriesApiUrl: clean(env.PUBLIC_GAS_SERIES_API_URL),
  costumesApiUrl: clean(env.PUBLIC_GAS_COSTUMES_API_URL),
  costumeTypesApiUrl: clean(env.PUBLIC_GAS_COSTUME_TYPES_API_URL),
  /** 公開用画像のベースURL (公開用 R2 バケット) */
  r2BaseUrl: clean(env.PUBLIC_R2_BASE_URL) || 'https://pub-97c15b121d7d40999d7f03843074afd8.r2.dev',
  /**
   * 個人用画像のベースURL (Cloudflare Access で保護した個人用 R2)。
   * 公開サイト (GitHub Pages) のビルドでは必ず未設定にする。未設定なら個人用画像は一切表示しない。
   */
  r2PrivateBaseUrl: clean(env.PUBLIC_R2_PRIVATE_BASE_URL),

  /** 表示件数など */
  quotesPageSize: 20,
  charactersPageSize: 24,
  unitsPageSize: 12,
  /** ストーリー検索: 最初の表示件数と、1回の追加件数 (広い画面 / 狭い画面) */
  storiesPageSize: 30,
  storiesMobilePageSize: 15,
  seriesPageSize: 24,
  costumesPageSize: 24,
  costumeTypesPageSize: 24,
  documentsApiUrl: clean(env.PUBLIC_GAS_DOCUMENTS_API_URL),
  documentsPageSize: 24,
  cardsApiUrl: clean(env.PUBLIC_GAS_CARDS_API_URL),
  cardsPageSize: 24,
  mangaApiUrl: clean(env.PUBLIC_GAS_MANGA_API_URL),
  mangaAuthorsApiUrl: clean(env.PUBLIC_GAS_MANGA_AUTHORS_API_URL),
  /** 呼称表: 最初の表示件数(カード数)と、1回の追加件数 (広い画面 / 狭い画面) */
  callTablePageSize: 50,
  callTableMobilePageSize: 30,
  lightsApiUrl: clean(env.PUBLIC_GAS_LIGHTS_API_URL),
  lightItemsApiUrl: clean(env.PUBLIC_GAS_LIGHT_ITEMS_API_URL),
  lightsPageSize: 40,
  songsApiUrl: clean(env.PUBLIC_GAS_SONGS_API_URL),
  albumsApiUrl: clean(env.PUBLIC_GAS_ALBUMS_API_URL),
  musicCreatorsApiUrl: clean(env.PUBLIC_GAS_MUSIC_CREATORS_API_URL),
  songsPageSize: 30,
  albumsPageSize: 24,
  musicCreatorsPageSize: 40,
  /** 視聴動画リンクのサムネイルに YouTube の動画ID由来の画像URL(i.ytimg.com)を参照する。false でリンクカード(再生アイコン)表示 */
  musicVideoThumbnails: env.PUBLIC_MUSIC_VIDEO_THUMBNAILS !== 'false',
  home: {
    latestPosts: 3,
  },

  /** ナビゲーション (href は base を含まない絶対パス) */
  mainNav,
  archiveNav,
  archiveNavLinks,
  archiveEntrySections,
  archivePathPrefixes,
  nav: [...mainNav, ...archiveNavLinks],
} as const;

export type SiteConfig = typeof siteConfig;
