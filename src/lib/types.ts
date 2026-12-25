export interface DatabaseItem {
  id: string;
  title: string;
  category: string;
  tags: string[];
  publicImageUrl: string;
  summary: string;
  updatedAt: string;
  relatedBlogSlug?: string;
}

export interface CallTableBrand {
  id: string;
  name: string;
  shortName?: string;
  color: string;
  no: number | null;
}

export interface CallTableUnit {
  id: string;
  name: string;
  color: string;
  no: number | null;
  brandIds: string[];
}

export interface CallTableCharacter {
  id: string;
  name: string;
  no: number | null;
  age: number | null;
  ageLabel?: string;
  type?: string;
  /** 読み (任意。キーワード検索の対象。ひらがな・カタカナは区別しない) */
  reading?: string;
  /** 呼称表キャラクターシートの備考。人物ホバーに出す */
  note?: string;
  romaji?: string;
  cv?: string;
  relatedIds?: string[];
  attribute?: string;
  bloodType?: string;
  handedness?: string;
  birthMonth?: number;
  birthDay?: number;
  height?: number;
  weight?: number;
  weightLabel?: string;
  bust?: number;
  hip?: number;
  waist?: number;
  bustLabel?: string;
  waistLabel?: string;
  hipLabel?: string;
  birthplace?: string;
  hobby?: string;
  skill?: string;
  likes?: string;
  affiliation?: string;
  otherAffiliation?: string;
  grade?: number;
  color?: string;
  officialUrl?: string;
  zodiacLabel?: string;
  thumb?: string;
  /** キャラクター既定の呼称パターン / 敬称パターン (行側に値が無いときの絞り込み用。任意) */
  callPattern?: string;
  honorificPattern?: string;
  brandIds: string[];
  unitIds: string[];
}

export interface CallEntry {
  id?: string;
  callerId?: string;
  caller: string;
  targetId?: string;
  target: string;
  /** 対象グループ名 (ユニット・複数人・特定グループへの呼称。一覧・マトリクスに表示) */
  targetGroup?: string;
  /** グループ呼称の対象メンバーのキャラクターID一覧 */
  targetIds?: string[];
  /** グループ呼称の対象メンバー名一覧 (グループ表示・個別キャラ絞り込みに使用) */
  targetMembers?: string[];
  callName: string;
  firstPerson?: string;
  /** 同一ペア内の表示順制御用 (小さいほど先頭。UI には表示しない) */
  priority?: number;
  note?: string;
  /** 呼称パターン / 敬称パターン (絞り込み用の分類値。任意) */
  callPattern?: string;
  honorificPattern?: string;
  /** 一人称パターン (Notion の複数選択。一人称の呼称のホバー表示用。任意) */
  firstPersonPattern?: string;
  /** 一人称レコード (caller === target / callerId === targetId) */
  isSelf?: boolean;
  /**
   * 既定の並び順 (Notion ビュー「メイン閲覧用」の並べ替え) 用の任意フィールド。
   * メイン/対象キャラクターNo はキャラクターマスタの `no` から引くため、ここには持たない。
   * - callerIsGroup: 「メイン：グループ単位」(呼ぶ側が複数キャラのレコード)
   * - relatedNos: 「関連キャラクターNo」 / subNos: 「サブキャラクターNo」 (複数値になり得る)
   */
  callerIsGroup?: boolean;
  relatedNos?: number[];
  subNos?: number[];
}

export interface CallTableDataset {
  entries: CallEntry[];
  brands: CallTableBrand[];
  units: CallTableUnit[];
  characters: CallTableCharacter[];
  updatedAt?: string;
}

export interface QuoteLink {
  title: string;
  url: string;
  date?: string;
}

export interface QuoteRelated {
  id: string;
  title: string;
}

/** 語録まとめ 1件。`quotes.json` / GAS API はこの形(配列)で返す */
export interface QuoteEntry {
  id: string;
  title: string;
  reading: string;
  /** Notion の Index 列 (頭文字)。絞り込みには読みから算出した行を使い、これは参考情報 */
  index: string;
  categories: string[];
  characters: string[];
  summary: string;
  aliases: string;
  source: string;
  firstAppearance: string;
  firstAppearanceEnd?: string;
  addedAt: string;
  updatedAt: string;
  related: QuoteRelated[];
  /**
   * ストーリーDBへの関連 (Tina / MDX)。詳細ではアーカイブカードで表示。
   * 既存 Notion 由来 JSON には通常無い。
   */
  relatedStories?: QuoteRelated[];
  links: QuoteLink[];
  hasBody: boolean;
  /** 本文のプレーンテキスト冒頭 (検索専用・非表示) */
  searchText: string;
  /**
   * 一覧サムネ・リンクカード用画像 (`/images/quotes/...` または絶対 URL)。
   * 未設定時は本文の最初の静止画をデフォルトにする。記事詳細上部には表示しない。仕様は `src/lib/quote-cover.ts`。
   */
  cover?: string;
  /**
   * SNS 共有 (OGP / X) 専用画像。未設定時は `cover`、それも無ければ本文先頭画像。
   * 推奨 1200×630。仕様は `src/lib/quote-cover.ts`。
   */
  ogImage?: string;
  notionUrl?: string;
}

export interface QuoteCategoryMeta {
  name: string;
  color: string;
}

export interface QuoteCharacterMeta {
  name: string;
  icon: string;
}

export interface QuoteMeta {
  title: string;
  description: string;
  fetchedAt?: string;
  categories: QuoteCategoryMeta[];
  characters: QuoteCharacterMeta[];
}

export interface CharacterCvSpan {
  cv: string;
  /** この日付以前（含む） */
  until?: string;
  /** この日付以降（含む） */
  from?: string;
  /** 発売日が空の曲にもこの CV を使う */
  undated?: boolean;
}

/** キャラクターDB 1件。`characters.json` / GAS API はこの形(配列)で返す。数値列は数値または数字文字列、空は null / 空文字 */
export interface CharacterEntry {
  /** URL・キー用 (Notion の No)。詳細ページは /characters/<id>/ */
  id: string;
  no: number | null;
  /** 他DB (語録・呼称表) との結合キー */
  name: string;
  reading: string;
  romaji: string;
  copy: string;
  selfIntro: string;
  cv: string;
  cv2: string;
  /** 初出日で切り替える CV。画面が出している現在の cv / cv2 とは別 */
  cvHistory?: CharacterCvSpan[];
  zodiac: string;
  bloodType: string;
  birthplace: string;
  bwh: string;
  hobby: string;
  skill: string;
  likes: string;
  likesFood: string;
  dislikes: string;
  dislikesFood: string;
  motto: string;
  education: string;
  licenses: string;
  languages: string;
  otherPersonal: string;
  otherAffiliation: string;
  /** 315プロ以外の所属先の補足。詳細ページで所属先のホバーに出す */
  otherAffiliationNote?: string;
  note: string;
  callPattern: string;
  honorificPattern: string;
  attribute: string;
  handedness: string;
  age: number | null;
  height: number | null;
  weight: number | null;
  shoeSize: number | null;
  birthMonth: number | null;
  birthDay: number | null;
  isUnitLeader: boolean;
  hasIdolNo: boolean;
  /** 所属ユニット名 (ユニットDBの name が結合キー) */
  units: string[];
  firstPerson: string;
  producerCallName: string;
  image: string;
  icon: string;
  /** 共通サムネイル (公式アイコン)。パスの解決は lib/thumbnail.ts に集約 */
  thumbnail: string;
  notionUrl?: string;
}

/** ユニットDB 1件。`units.json` / GAS API はこの形(配列)で返す */
export interface UnitEntry {
  id: string;
  no: number | null;
  name: string;
  reading: string;
  catchCopy: string;
  color: string;
  /** 所属メンバー名 (キャラクターDBの name が結合キー) */
  members: string[];
  image: string;
  notionUrl?: string;
}

export interface CharacterMeta {
  title: string;
  description: string;
  fetchedAt?: string;
  attributes: { name: string; color: string }[];
}

/** ストーリーDB 1件。`stories.json` / GAS API はこの形(配列)で返す。関連は短いID(Notion ページIDの末尾12桁)で正規化済み */
export interface StoryEntry {
  id: string;
  name: string;
  /** 初出日 (YYYY-MM-DD) */
  date: string;
  media: string;
  categories: string[];
  seriesIds: string[];
  /** キャラクターDBの name が結合キー */
  characters: string[];
  pickupCharacters: string[];
  units: string[];
  paidTypes: string[];
  tags: string[];
  synopsis: string;
  note: string;
  altNames: string[];
  episodeNo: number | null;
  episodeCount: number | null;
  episodeLabel: string;
  stillCount: number | null;
  hasVoice: boolean;
  voiceMissing: boolean;
  isEpisode: boolean;
  isMulti: boolean;
  timelineHidden: boolean;
  timelineOnly: boolean;
  archiveMissing: boolean;
  /** 同日内の並び順。元データに無いときは配列位置で補った値 (並べ替えには orderValue を使う) */
  order: number;
  /** order 列の素の値 (未設定は null)。ソート (story-sort.ts) 専用 */
  orderValue: number | null;
  /** order(シリーズ): 先頭シリーズの order。シリーズなし・未設定は null */
  seriesOrder: number | null;
  relatedIds: string[];
  /** アーカイブサイト側の識別ID (リンク生成用の素の値) */
  sourceId: string;
  videoId: string;
  videoStart: number | null;
  officialUrl: string;
  otherUrl: string;
  /** X のステータス URL（公式告知の埋め込み用。Notion 未連携時は JSON で手動保持） */
  xPostUrl: string;
  magazineId: string;
}

/** シリーズDB 1件 */
export interface SeriesEntry {
  id: string;
  name: string;
  date: string;
  media: string[];
  categories: string[];
  characters: string[];
  units: string[];
  storyIds: string[];
  relatedIds: string[];
  wikiUrl: string;
  archiveUrl: string;
  /** カテゴリがリアルイベントのときの公式ページ。それ以外のシリーズは持たない */
  officialUrl: string;
  otherUrl: string;
  text: string;
  note: string;
  altNames: string[];
  portalId: string;
  isSerial: boolean;
  order: number;
  /** order 列の素の値 (未設定は null) */
  orderValue: number | null;
  /** 他DB(フォト＆カード・衣装＆立ち絵・漫画)への関連。短いIDで保持 (それぞれのPRで結合に使う) */
  refs: { cards: string[]; costumes: string[]; manga: string[] };
  /** 公開用画像のみ ({ 連番: R2相対パス })。個人用のパスはデータに含めない */
  publicImages: Record<string, string>;
}

export interface StoryMeta {
  fetchedAt?: string;
  categories: { name: string; media: string; order: number }[];
}

/** 衣装＆立ち絵DB (1行 = 1キャラ×1衣装×1表示種別)。画像は本文の画像ブロック (公開範囲ごとに別管理) */
export interface CostumeEntry {
  id: string;
  name: string;
  typeId: string;
  character: string;
  relatedCharacters: string[];
  units: string[];
  seriesIds: string[];
  /** 検索・表示用のシリーズ名 (シリーズDBから取り込み時に付与) */
  seriesNames: string[];
  cardIds: string[];
  media: string[];
  kinds: string[];
  variant: string;
  storyOnly: boolean;
  role: string;
  photoName: string;
  note: string;
  imageCredit: string;
  wikiUrl: string;
  order: number;
  /** Notion の order 列の値そのもの (空なら null)。標準の並び順 (costume-sort.ts) 用 */
  sortOrder: number | null;
  date: string;
  /** 公開用画像のみ ({ 連番: R2相対パス })。個人用のパスはデータに含めない */
  publicImages: Record<string, string>;
}

export interface CostumeTypeEntry {
  id: string;
  name: string;
  summary: string;
  description: string;
  note: string;
  media: string[];
  tags: string[];
  gameLimited: boolean;
  seriesIds: string[];
  seriesNames: string[];
  relatedTypeIds: string[];
  characters: string[];
  wikiUrl: string;
  order: number;
  /** Notion の order 列の値そのもの (空なら null) */
  sortOrder: number | null;
  date: string;
  publicImages: Record<string, string>;
}

/** 資料関係DB (背景・設定資料・アイテム・称号など)。画像は本文の画像ブロック (公開範囲ごとに別管理) */
export interface DocumentEntry {
  id: string;
  name: string;
  /** 区分 (元DBの「シリーズ」テキスト列。称号 / LINK / ホワイトデー2022 など) */
  category: string;
  seriesIds: string[];
  tags: string[];
  media: string[];
  characters: string[];
  units: string[];
  relatedCharacters: string[];
  costumeName: string;
  text: string;
  note: string;
  url: string;
  imageCredit: string;
  order: number;
  /** Order 列の素の値。未設定は null。一覧の既定順はこちらを使う */
  sortOrder: number | null;
  date: string;
  publicImages: Record<string, string>;
}

/** フォト＆カードDB。画像は常に個人用 (公開用のパスはデータに持たない) */
export interface CardEntry {
  id: string;
  name: string;
  rarity: string;
  media: string;
  seriesIds: string[];
  seriesNames: string[];
  characters: string[];
  mainCharacters: string[];
  units: string[];
  relatedCharacters: string[];
  /** 衣装種類DB (衣装の種類) への紐づけ */
  costumeTypeIds: string[];
  /** 衣装＆立ち絵DB (立ち絵・SDキャラ) への紐づけ。衣装＆立ち絵側の関連カードから逆引き */
  costumeIds: string[];
  relatedIds: string[];
  costumeName: string;
  /** 劇中劇の役名 */
  role: string;
  playScene: boolean;
  tourType: string;
  tourNo1: string;
  tourNo2: string;
  text: string;
  note: string;
  wikiUrl: string;
  date: string;
  order: number;
}

/** 漫画DB。画像は本文の画像ブロック。常に個人用 (公開用のパスはデータに持たない) */
export interface MangaEntry {
  id: string;
  name: string;
  media: string[];
  tags: string[];
  seriesIds: string[];
  seriesNames: string[];
  characters: string[];
  mainCharacters: string[];
  units: string[];
  authorIds: string[];
  authorNames: string[];
  /** 場面 (事務所 / 劇中劇 など。公開ビューには無く CSV 補完で入る) */
  scene: string[];
  relatedCharacters: string[];
  text: string;
  note: string;
  /** 外部サイト (第三者) のアーカイブへのリンク */
  archiveUrl: string;
  /** 公式アカウントの漫画投稿 (X のポスト) への URL。手動入力、または src/data/manga-x-links.json の自動紐づけ */
  xPostUrl: string;
  date: string;
  order: number;
}

/** 漫画作者DB */
export interface MangaAuthorEntry {
  id: string;
  name: string;
  reading: string;
  tags: string[];
  note: string;
  characters: string[];
  units: string[];
}

/** コンサートライトDB (公式ライト・必要電池リスト)。画像はライトのイラスト (公開用) */
export interface LightEntry {
  id: string;
  name: string;
  shortName: string;
  /** ライト種別 (コンサートライト / リングライト / バングルライト / マルチカラーライト) */
  kinds: string[];
  colorType: string;
  /** タイプ (ユニット / 個人 / その他) */
  type: string;
  /** 必要な電池。電池の型番と個数に分けて保持する (表示用の文字列は組み立てる) */
  batteries: { type: string; count: number }[];
  needsDriver: boolean;
  /** 元DBの「一覧表表示対象外」。元の「電池別」「ライト別」ビューでは除外されている */
  hiddenInTable: boolean;
  event: string;
  date: string;
  /** 関連イベントに結びつけたシリーズ DB の id。個別ライトの seriesId（親ライト）とは別 */
  seriesIds: string[];
  /** 公開用 R2 の相対パス (resolveImageUrl で解決)。空ならプレースホルダー */
  image: string;
  imageName: string;
}

export type LightVariantType = 'ユニット' | 'アイドル' | '属性' | 'その他';

/** 個別ライトDB (Googleスプレッドシート/GAS管理。親 LightEntry へのリレーション + 対象ユニット/キャラ/属性) */
export interface LightItemEntry {
  /** 安定した固定ID (将来のCSVインポート/エクスポート照合キー) */
  id: string;
  /** 親ライト種別 (LightEntry.id) */
  seriesId: string;
  /** 正式な個別商品名 (空なら親名 + 個別ラベルを表示側で組み立てる) */
  name: string;
  /** 短縮表示ラベル (例: "W" / "天道 輝" / "フィジカル") */
  label: string;
  /** 振り分け種別 (ユニット / アイドル / 属性 / その他) */
  variantType: LightVariantType;
  /** 対象ユニット名 (units.json の name。アイドル別はキャラクターDBから自動補完) */
  units: string[];
  /** 対象キャラクター名 (characters.json の name) */
  characters: string[];
  /** 対象属性 (フィジカル / インテリ / メンタル 等。アイドル別はキャラクターDBから自動補完) */
  attribute: string;
  /** 任意の発光色 (#rrggbb または色名) */
  color: string;
  /** 複数色。空なら color を使う */
  colors?: string[];
  /** 親と異なる電池仕様の上書き (未指定/空なら親 LightEntry.batteries を継承) */
  batteries?: { type: string; count: number }[];
  /** 親と異なるドライバー要否の上書き (undefined なら親 LightEntry.needsDriver を継承) */
  needsDriver?: boolean;
  /** シリーズ内の並び順 (未指定は 9999) */
  order: number;
  /** 参考商品URL (アソビストア等。http/https のみ) */
  shopUrl: string;
  /** 備考 (セット販売・会場限定 等) */
  note: string;
}

/** 楽曲DB。歌詞・ジャケットは持たない (公開データに含めない。個人用の仕組みは docs/databases.md の「楽曲・アルバム・クリエイター」参照) */
export interface SongEntry {
  id: string;
  name: string;
  /** 収録順 (アルバム内のトラック番号。複数アルバムに収録される場合は先頭のアルバムのもの) */
  trackNo?: number;
  albumIds: string[];
  albumNames: string[];
  seriesNames: string[];
  /** 歌唱キャラクター名 / ユニット名 (キャラクターDB・ユニットDBの名前と一致) */
  characters: string[];
  units: string[];
  composerIds: string[];
  lyricistIds: string[];
  arrangerIds: string[];
  /** 元DBのクレジット表記 (クリエイター行に紐づかない名義の保持用) */
  composerText: string;
  lyricistText: string;
  arrangerText: string;
  /** 初出のリリース日 (YYYY-MM-DD)。収録アルバムの最古日 */
  date: string;
  /** 一覧の既定の並び順 (古い順) */
  order: number;
  /** 視聴動画 (YouTube 等) / 通販のURL。サムネイル代わりのリンクに使う */
  video?: string;
  shop?: string;
  reading?: string;
  /** 歌唱キャラクターが1人 (ソロ曲) */
  solo?: boolean;
  /** 元DBの「ユニット名義」などの表記 (例: 「DRAMATIC STARS & S.E.M」) */
  unitCredit?: string;
  /** インスト (Off Vocal を含む) */
  instrumental?: boolean;
  originalTypes?: string[];
  baseIds?: string[];
  /** ベースVer でまとめた楽曲グループ */
  groupId?: string;
  trackType?: 'original' | 'solo_ver' | 'alt_ver' | 'instrumental' | 'cover';
  isOriginal?: boolean;
  /** その時代の 315 全員が揃っている */
  allStars?: boolean;
  artistAlias?: string;
}

export interface AlbumEntry {
  id: string;
  name: string;
  seriesNames: string[];
  subSeries: string;
  /** 公式の商品情報ページなど */
  url: string;
  date: string;
  order: number;
  characters: string[];
  units: string[];
  songIds: string[];
  video?: string;
  shop?: string;
  reading?: string;
  /** 元DBの紹介文 (収録内容の説明など) */
  text?: string;
  /** ドラマパート */
  drama?: boolean;
}

export interface MusicCreatorEntry {
  id: string;
  name: string;
  reading: string;
  counts: { composer: number; lyricist: number; arranger: number; songs: number };
  aliases?: string[];
  /** 表記を変えた日 (YYYY-MM-DD)。空なら未設定 */
  nameChangeDate?: string;
}

/** gas/ (旧 4 シート版 GAS) の ?type=bundle 形式。UI 側は normalizeCallTableDataset で CallTableDataset に変換して扱う */
export interface CallTableBundle {
  items: CallEntry[];
  characters?: CallTableCharacter[];
  masters?: {
    brands: CallTableBrand[];
    units: CallTableUnit[];
  };
}
