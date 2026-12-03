/**
 * サイト全体の設定。サブドメイン分離 (db.example.com / blog.example.com など) へ
 * 横展開する際も、基本的にこのファイルと .env だけを書き換えれば済むようにしている。
 */
const env = import.meta.env;

const clean = (value: string | undefined): string => (value ?? '').trim();

export const siteConfig = {
  title: clean(env.PUBLIC_SITE_TITLE) || 'おこげログ',
  description:
    clean(env.PUBLIC_SITE_DESCRIPTION) ||
    '二次創作・個人アーカイブのためのクリーンなサイト。データベース、呼称表、作者目線の解説ブログをひとつの入り口から。',
  language: 'ja',

  /** ブランドカラー設定 (既定: #0fbe94。変更すると CSS 変数と theme-color に一元反映) */
  theme: {
    brandColor: clean(env.PUBLIC_BRAND_COLOR) || '#0fbe94',
  },

  /** 外部API・画像の設定 (すべて .env の PUBLIC_* で上書き) */
  dbApiUrl: clean(env.PUBLIC_GAS_DB_API_URL),
  callTableApiUrl: clean(env.PUBLIC_GAS_CALLTABLE_API_URL),
  quotesApiUrl: clean(env.PUBLIC_GAS_QUOTES_API_URL),
  charactersApiUrl: clean(env.PUBLIC_GAS_CHARACTERS_API_URL),
  unitsApiUrl: clean(env.PUBLIC_GAS_UNITS_API_URL),
  storiesApiUrl: clean(env.PUBLIC_GAS_STORIES_API_URL),
  seriesApiUrl: clean(env.PUBLIC_GAS_SERIES_API_URL),
  costumesApiUrl: clean(env.PUBLIC_GAS_COSTUMES_API_URL),
  costumeTypesApiUrl: clean(env.PUBLIC_GAS_COSTUME_TYPES_API_URL),
  /** 公開用画像のベースURL (公開用 R2 バケット) */
  r2BaseUrl: clean(env.PUBLIC_R2_BASE_URL),
  /**
   * 個人用画像のベースURL (Cloudflare Access で保護した個人用 R2)。
   * 公開サイト (GitHub Pages) のビルドでは必ず未設定にする。未設定なら個人用画像は一切表示しない。
   */
  r2PrivateBaseUrl: clean(env.PUBLIC_R2_PRIVATE_BASE_URL),

  /** 表示件数など */
  pageSize: 24,
  quotesPageSize: 20,
  charactersPageSize: 24,
  unitsPageSize: 12,
  storiesPageSize: 30,
  seriesPageSize: 24,
  costumesPageSize: 24,
  costumeTypesPageSize: 24,
  documentsApiUrl: clean(env.PUBLIC_GAS_DOCUMENTS_API_URL),
  documentsPageSize: 24,
  cardsApiUrl: clean(env.PUBLIC_GAS_CARDS_API_URL),
  cardsPageSize: 24,
  mangaApiUrl: clean(env.PUBLIC_GAS_MANGA_API_URL),
  mangaAuthorsApiUrl: clean(env.PUBLIC_GAS_MANGA_AUTHORS_API_URL),
  mangaPageSize: 30,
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
    latestItems: 4,
    latestPosts: 3,
  },

  /** ナビゲーション (href は base を含まない絶対パス) */
  nav: [
    { label: 'トップ', href: '/' },
    { label: 'データベース', href: '/database/' },
    { label: '呼称表', href: '/call-table/' },
    { label: 'キャラクター', href: '/characters/' },
    { label: 'ユニット', href: '/units/' },
    { label: 'ストーリー', href: '/stories/' },
    { label: 'シリーズ', href: '/series/' },
    { label: '衣装', href: '/costumes/' },
    { label: '資料', href: '/documents/' },
    { label: 'カード', href: '/cards/' },
    { label: '漫画', href: '/manga/' },
    { label: 'ライト', href: '/lights/' },
    { label: '楽曲', href: '/songs/' },
    { label: '語録まとめ', href: '/quotes/' },
    { label: 'ブログ', href: '/blog/' },
  ],
} as const;

export type SiteConfig = typeof siteConfig;
