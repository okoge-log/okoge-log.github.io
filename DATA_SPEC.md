# Okoge-Log データ仕様

サイト名は **Okoge-Log**。作者の視点を含む語録・解説（パッション語録 / パッションデスク）と、事実データベース群「アイマス パッションアーカイブ」で構成する個人統合アーカイブ。名称の正本は `src/config/site.ts`。

このファイルはサイト側スキーマの要約である。列単位の Notion 対応表は `docs/databases.md` と `src/data/*.meta.json`。矛盾したときは `src/lib/types.ts`・`src/content.config.ts`・`tina/config.ts` を優先し、このファイルを更新する。

## 正本の方針

| 時点 | 正本 |
| --- | --- |
| 目標（完全脱 Notion） | リポジトリ。語録・note は MDX、DB は `src/data/*.json`。Notion での編集は終了する |
| 調査時点の実装 | 実行時の表示は同梱 JSON（未設定・失敗時のフォールバック）。一部 DB だけ Google スプレッドシート CSV 同期、呼称表だけ GAS、語録本文は JSON+HTML が本番で Tina MDX はサンプルのみ |

## 公開環境

作業中の内容を `https://passion.okoge-log.com` に載せない。

| 環境 | ブランチ | 配信 |
| --- | --- | --- |
| 作業 | `dev` | ローカルの `npm run dev`。外部からは `https://work.okoge-log.com`（Cloudflare Worker）。Basic 認証（パスワード未設定なら 403）。GitHub Pages には出ない |
| 本番 | `production` | `https://passion.okoge-log.com`。Cloudflare Worker が配信する。このブランチへの push と、毎日の再ビルド、および `/manage` のデータ反映だけが公開サイトを更新する |

データの手動編集は手元の `http://127.0.0.1:4321/edit/` と、作業環境の `https://work.okoge-log.com/edit/` が保存する。手元の保存先は `src/data/*.json` と `src/data/manual-additions.json`。作業環境の保存先は非公開 R2 の `work-data/` で、一覧の `/data/*.json` は再ビルド前でもその内容を返す。保存できた JSON は GitHub の `dev` にも書く。作業環境の画像は同じ非公開 R2 に置き、個人用の索引と salt は `work-data/private/` に残す。この索引は GitHub には書かない。アルバムのジャケット差し替えは今のキーを上書きするので、既に出している詳細ページの URL はそのまま新しい画像を返す。作業環境のアルバム一覧・楽曲一覧と、それらの詳細は `/api/private-index/albums.images.json` を読んで、保存直後のジャケットを出す。シリーズの関連画像は編集画面から上げられる。公開は `publicImages` の 1 から、個人用は `series.images.json` の 10001 から。作業環境のシリーズ一覧は `/api/private-index/series.images.json` を読む。詳細ページの画像ギャラリーとシリーズ詳細の関連ライトも、同じ索引と `/data/*.json` を読んで保存直後の内容を出す。`dev` の画面が、いま出している作業環境より古いあいだは、作業環境を `dev` から作り直さない。画面の組み立て自体を変えたときだけ `npm run pull:work-data` のあと `npm run deploy:work` で新しくする。本番は保存しない。確認と公開の順は、作業環境で編集して確認し、データの公開は `/manage` の「作業データを本番へ反映」、画面の変更は `dev` を `production` にマージ、の順にする。

`src/data/maintenance.json` の `enabled` が true のとき、`https://passion.okoge-log.com` は未認証にメンテナンス画面を出し、ユーザー名 `work` と同じパスワードで中身を見せる。本番ビルドは中身の HTML を残す。GitHub Pages は認証できないので、メンテナンス中の Pages 成果物はメンテナンス画面だけにする。管理は作業環境の `/manage` と Tina の `/admin`。`/manage` は Basic 認証のうしろでメンテナンス設定を `dev` に保存し、そのファイルだけを `production` に載せて公開サイトを作り直す。同じ画面の「作業データを本番へ反映」は、非公開 R2 の `work-data/`（無いファイルは `dev`）から `src/data` の JSON だけを `production` に載せ、画面のコードと `maintenance.json` は変えない。Actions の Variable `SITE_MAINTENANCE`（`on` / `off`）がファイルより優先される。手元の `npm run dev` は中身を表示する。GitHub Pages は Functions を実行しないので、`/manage` は公開 URL には出ない。

`draft: true` の下書きと `/quotes/preview/`・`/blog/preview/`・`/quotes/cover-preview/` は本番ビルドに含めない。スプレッドシート同期と漫画×X の PR は `production` 向けで、`dev` にある未公開のコミットは混ぜない。本番へ出すときは、出してよい状態の `dev` を `production` にマージする。

日常更新の入口が文書ごとに食い違っている。詳細は末尾「保守・CMS」。

## 1. コンテンツ・DB 一覧

件数は調査時点の `main`。空値は JSON から省かれることがあり、読み込み側の `normalize*` が既定値を補う。

| 種別 | 件数 | 格納 | 形式 | ページ |
| --- | ---: | --- | --- | --- |
| パッション語録（現行） | 50 | `src/data/quotes.json` + `src/data/quotes-body/<id>.html` + `quotes.meta.json` | JSON 配列 + HTML 断片 | `/quotes/` `/quotes/<id>/` |
| パッション語録（Tina） | 2（サンプル） | `src/content/quotes/*.mdx` | MDX（ファイル名 = id） | 同上。下書きは `/quotes/preview/<id>/` |
| ブログ（既存） | 2 | `src/content/blog/*.{md,mdx}`（`tina/` を除く） | Markdown / MDX | `/blog/` `/blog/<id>/` |
| ブログ（Tina） | `tina/` 配下 | `src/content/blog/tina/*.mdx` | MDX | `/blog/preview/tina/<file>/` |
| 新着 | — | `src/data/updates/index.json` | JSON `{ items: [] }` | トップと `/archive/` |
| キャラクター | 55 | `src/data/characters.json` + `characters.meta.json` | JSON 配列 | `/characters/` `/characters/<No>/` |
| ユニット | 17 | `src/data/units.json` | JSON 配列 | `/units/` `/units/<No>/` |
| ストーリー | 3320 | `src/data/stories.json` + `stories.meta.json` | JSON 配列 | `/stories/` `/stories/<id>/` |
| シリーズ | 849 | `src/data/series.json` | JSON 配列 | `/series/` `/series/<id>/` |
| ストーリーカテゴリ順 | — | `src/data/story-categories.json` | JSON | 絞り込みの並び |
| カテゴリ色 | — | `src/data/category-colors.json` | JSON `{ colors: [] }` | バッジ色 |
| 衣装＆立ち絵 | 1492 | `src/data/costumes.json` + `costumes.meta.json` | JSON 配列 | `/costumes/` `/costumes/<id>/` |
| 衣装種類 | 406 | `src/data/costume-types.json` | JSON 配列 | `/costume-types/` `/costume-types/<id>/` |
| 衣装の選択肢 | — | `src/data/costume-sort-options.json` | JSON | 媒体・タグ・バリアント |
| 資料（資料関係） | 676 | `src/data/documents.json` + `documents.meta.json` | JSON 配列 | `/documents/` `/documents/<id>/` |
| フォト＆カード | 7944 | `src/data/cards.json` + `cards.meta.json` | JSON 配列 | `/cards/` `/cards/<id>/` |
| 漫画 | 2456 | `src/data/manga.json` + `manga.meta.json` | JSON 配列 | 一覧は `/stories/?type=manga`。詳細 `/manga/<id>/` |
| 漫画作者 | 18 | `src/data/manga-authors.json` + `manga-authors.meta.json` | JSON 配列 | `/manga-authors/` `/manga-authors/<id>/` |
| 漫画×X | — | `src/data/manga-x-links.json` | `{ updatedAt, links: { [mangaId]: { url } } }` | 漫画の `xPostUrl` が空のときの補完 |
| 公式ライト（大種別） | 45 | `src/data/lights.json` + `lights.meta.json` | JSON 配列 | `/lights/` `/lights/<id>/` |
| 個別ライト | 553 | `src/data/light-items.json` + `light-items.meta.json` | JSON 配列 | ライト詳細の子 |
| 楽曲 | 868 | `src/data/songs.json` + `songs.meta.json` | JSON 配列 | `/songs/` `/songs/<id>/` |
| アルバム | 206 | `src/data/albums.json` + `albums.meta.json` | JSON 配列 | `/albums/` `/albums/<id>/` |
| 楽曲クリエイター | 213 | `src/data/music-creators.json` + `music-creators.meta.json` | JSON 配列 | `/music-creators/` `/music-creators/<id>/` |
| 楽曲リンク補助 | 空 | `src/data/music-links.json` | JSON オブジェクト | — |
| 呼称表 | サンプル | `src/data/call-table.json` | JSON（下記） | `/call-table/`。`sample: true` の間だけ GAS |
| キャラアイコン対応 | — | `src/data/character-thumbnails.json` | `{ "キャラ名": "/images/icons/NN.webp" }` | 名前引きサムネ |
| 画像の公開範囲 | — | `src/data/image-visibility.json` | JSON | ローカル画像同期の公開判定 |
| 公開画像マニフェスト | — | `docs/manifests/<db>.public.json` | JSON | 公開用 R2 キーの台帳 |

型定義の正本は `src/lib/types.ts`。コンテンツコレクションの検証は `src/content.config.ts`。

`*.meta.json` は取り込み元 URL・Notion プロパティ対応・件数の台帳であり、ページ描画のレコード本体ではない。

## 2. ID 規則

| 対象 | 規則 | URL |
| --- | --- | --- |
| キャラクター・ユニット | Notion の `No` を文字列化した `id`（例 `"1"`）。`no` は数値 | `/characters/<No>/` `/units/<No>/` |
| ストーリー、シリーズ、衣装、衣装種類、資料、カード、漫画、漫画作者、ライト大種別、楽曲、アルバム、クリエイター、既存語録 | Notion ページ ID 末尾 **12 桁 hex** | 各種 `/<id>/` |
| 個別ライト | `<親ライト12桁>-<連番2桁>`（例 `d4721475c7e7-01`） | 親 `/lights/<seriesId>/` の子 |
| 新規語録（Tina） | ファイル名が id。空の ASCII タイトル時は 12 桁 hex を 1 回だけ生成。ASCII タイトルはスラッグ化される | `/quotes/<filename>/` |
| 新規ブログ（Tina） | ASCII スラッグ。空なら `post-<yyyyMMddHHmmss>` | Astro id は `tina/<filename>` |
| 呼称表 | `C0001` キャラ / `B01` ブランド / `U01` ユニット / `R00001` 呼称 | `/call-table/`（id は URL に出さない） |

`id` は必須・一意。空、空白、`/ ? # \`、制御文字は `npm run check:data` が Fail。表示名はキャラ・ユニット・各 DB が `name`、語録が `title`、個別ライトが `label`（空なら Warn）。

## 3. フィールド定義

凡例: **必須**は識別・公開に欠かせないもの。それ以外は任意。日付は `YYYY-MM-DD`。真偽は boolean。未使用の空値はファイルから落ちていることがある。

### 3.1 語録 `QuoteEntry`（`quotes.json`）

| フィールド | 型 | 要否 | 内容 |
| --- | --- | --- | --- |
| id | string | 必須 | 12 桁 hex |
| title | string | 必須 | 名前 |
| reading | string | 任意 | 読み。五十音絞り込みはここから算出 |
| index | string | 任意 | Notion Index。絞り込みには使わない |
| categories | string[] | 任意 | 下記カテゴリ名 |
| characters | string[] | 任意 | キャラクター `name` |
| summary | string | 任意 | 概要 |
| aliases | string | 任意 | 別名（文字列。配列ではない） |
| source | string | 任意 | 出典 |
| firstAppearance | string | 任意 | 初出日 |
| firstAppearanceEnd | string | 任意 | 期間の終了日 |
| addedAt / updatedAt | string | 追加日は実質必須 | 日付 |
| related | `{id,title}[]` | 任意 | 関連語録。`id` は語録 id |
| relatedStories | `{id,title}[]` | 任意 | ストーリー id。現行 JSON には通常無い |
| links | `{title?,url,date?}[]` | 任意 | 外部 URL |
| hasBody | boolean | — | 本文 HTML の有無 |
| searchText | string | 任意 | 検索専用。非表示 |
| cover | string | 任意 | 一覧・リンクカード。詳細上部には出さない |
| ogImage | string | 任意 | OGP。無ければ cover、それも無ければ本文先頭画像 |
| notionUrl | string | 任意 | 移行元 |

本文（現行）: `src/data/quotes-body/<id>.html`。MDX 側は frontmatter の下が本文で、`hasBody` は常に true。

同一 id は **MDX が JSON を上書き**する（`src/lib/quotes-merge.ts`）。下書き MDX は公開一覧に出ない。

Tina / Zod の追加項目: `draft`（既定 false。JSON 側には無い）。Tina で必須なのは `title` と `addedAt`。

語録カテゴリ（Tina の選択肢）: パッション語録 / パッション称号 / パッションスポット / パッションアイテム / パッショングループ / キャスト発言 / パッション記念日 / コール&レスポンス / 非公式ミーム / マスコット・キャラクター / パッションソング / パッションパフォーマンス。

`quotes.meta.json`: `title`, `description`, `fetchedAt`, `categories[{name,color}]`, `characters[{name,icon}]`。

### 3.2 ブログ

`src/content.config.ts`（`.md` も `.mdx` も同じスキーマ）。

| フィールド | 型 | 要否 |
| --- | --- | --- |
| title | string | 必須 |
| pubDate | date | 必須。保存は `YYYY-MM-DD` |
| description | string | 必須 |
| tags | string[] | 任意。既定 `[]` |
| thumbnail | string | 任意。画像パスまたは URL |
| toc | boolean | 任意。既定 false。見出し h2〜h3 |
| draft | boolean | 任意。既定 false。確認は `/blog/preview/<id>/` |
| showInNews | boolean | 任意。既定 false |
| newsAt | date | 任意。無ければ pubDate |
| newsText | string | 任意。無ければ title |

Tina の MDX 本文ブロック（語録と共通）: `Figure`（src 必須）, `ImageRow`（画像 2〜3）, `Details`（summary 必須）, `Big`, `ExtLinkCard`（href・title 必須）, `ArchiveLinkCard`（kind=`quote|story|series`, id 必須。href 空なら種別+id で URL 生成）。

### 3.3 新着 `updates/index.json`

`items[]`: `showInNews` boolean、`newsAt` 必須、`kind` 必須（`database|quote|blog|manual`）、`title` 必須、`newsText`、`href`（サイト内パスまたは外部 URL）、`scope`（`auto|both|top|archive`）。Tina は作成・削除を禁じ、項目の編集のみ。

### 3.4 キャラクター `CharacterEntry`

| フィールド | 型 | 要否 | 内容 |
| --- | --- | --- | --- |
| id | string | 必須 | No |
| no | number \| null | 任意 | 数値の No |
| name | string | 必須 | 他 DB との結合キー |
| reading, romaji, copy, selfIntro | string | 任意 | 読み、ローマ字、コピー、自己紹介 |
| cv, cv2 | string | 任意 | 声優 |
| zodiac, bloodType, birthplace, bwh | string | 任意 | |
| hobby, skill, likes, likesFood, dislikes, dislikesFood, motto | string | 任意 | |
| education, licenses, languages, otherPersonal, otherAffiliation, otherAffiliationNote, note | string | 任意 | otherAffiliationNote は所属先のホバー用 |
| callPattern, honorificPattern | string | 任意 | 呼称・敬称の基本パターン |
| attribute, handedness | string | 任意 | 属性、利き手 |
| age, height, weight, shoeSize, birthMonth, birthDay | number \| null | 任意 | |
| isUnitLeader, hasIdolNo | boolean | 任意 | |
| units | string[] | 任意 | ユニット `name` |
| firstPerson, producerCallName | string | 任意 | 呼称表から再計算した文字列 |
| image, icon, thumbnail | string | 任意 | 画像パス。表示順は thumbnail → icon → image |
| notionUrl | string | 任意 | |

`characters.meta.json` の `unitAssociates` は、タグだけでユニットに紐づくマスコット等の補助。

### 3.5 ユニット `UnitEntry`

`id` 必須、`name` 必須、`no` number|null、`reading`、`catchCopy`、`color`（`#rrggbb` 相当）、`members` string[]（キャラ `name`、キャラ No 順）、`image`、`notionUrl`。

### 3.6 ストーリー `StoryEntry`

`id` `name` 必須。`date` 初出。`media` string。`categories` `characters` `pickupCharacters` `units` `paidTypes` `tags` `altNames` は string[]。`synopsis` `note` `episodeLabel` string。`episodeNo` `episodeCount` `stillCount` number|null。`hasVoice` `voiceMissing` `isEpisode` `isMulti` `timelineHidden` `timelineOnly` `archiveMissing` boolean。`order` number（同日順。欠測時は配列位置で補完）、`orderValue` `seriesOrder` number|null。`relatedIds` `seriesIds` は 12 桁 id。`sourceId` アーカイブ識別子、`videoId`、`videoStart` number|null、`officialUrl` `otherUrl` `xPostUrl` `magazineId`。

`xPostUrl` は Notion 列「関連ポスト（X）」（スプレッドシートも同名、または `xPostUrl`）。指定がある行だけ正規化して持つ。空の行は再取り込み時に同一 id の既存値を引き継ぐ。

### 3.7 シリーズ `SeriesEntry`

`id` `name`。`date`。`media` `categories` `characters` `units` `altNames` は string[]。`storyIds` `relatedIds` は 12 桁 id。`wikiUrl` `archiveUrl` `officialUrl` `otherUrl` `text` `note` `portalId`。カテゴリがリアルイベントのシリーズは閲覧 URL を `officialUrl` に持ち、一覧と詳細はそれを公式ページとして出す。それ以外は `archiveUrl`。`isSerial` boolean。`order` / `orderValue`。`refs.cards` `refs.costumes` `refs.manga` は各 DB の 12 桁 id。`publicImages` は `{ "連番": "R2相対パス" }`。個人用パスは持たない。

### 3.8 衣装＆立ち絵 `CostumeEntry` / 衣装種類 `CostumeTypeEntry`

衣装: `id` `name`、`typeId`（衣装種類 id）、`character`（単数のキャラ名）、`relatedCharacters` `units` `seriesNames` `media` `kinds` string[]、`seriesIds` `cardIds` string[]（id）、`variant` `role` `photoName` `note` `imageCredit` `wikiUrl` `date`、`storyOnly` boolean、`order` number、`sortOrder` number|null、`publicImages` は `{ "連番": "R2相対パス" }`。個人用パスは持たない。

衣装種類: `id` `name` `summary` `description` `note`、`media` `tags` `seriesNames` `characters` string[]、`seriesIds` `relatedTypeIds`、`gameLimited` boolean、`wikiUrl` `order` `sortOrder` `date` `publicImages`。

### 3.9 資料 `DocumentEntry`

`id` `name`、`category`（元「シリーズ」テキスト。称号 / LINK 等）、`seriesIds`、`tags` `media` `characters` `units` `relatedCharacters` string[]、`costumeName` `text` `note` `url` `imageCredit`、`order` `date`、`publicImages`。

### 3.10 フォト＆カード `CardEntry`

`id` `name` `rarity` `media` `costumeName` `role` `tourType` `tourNo1` `tourNo2` `text` `note` `wikiUrl` `date`。`playScene` boolean。`order` number。`seriesIds` `costumeTypeIds` `costumeIds` `relatedIds` は id。`seriesNames` `characters` `mainCharacters` `units` `relatedCharacters` は名前。画像パスは公開 JSON に含めない（常に個人用）。`costumeIds` は衣装側 `cardIds` からの逆引き。

### 3.11 漫画 `MangaEntry` / 作者 `MangaAuthorEntry`

漫画: `id` `name`、`media` `tags` `seriesNames` `characters` `mainCharacters` `units` `authorNames` `scene` `relatedCharacters` string[]、`seriesIds` `authorIds`、`text` `note` `archiveUrl` `xPostUrl` `date`、`order`。画像パスは含めない。

作者: `id` `name` `reading` `note`、`tags` `characters` `units` string[]。

### 3.12 ライト `LightEntry` / `LightItemEntry`

大種別: `id` `name` `shortName` `colorType` `type` `event` `date` `seriesIds` `image`（公開 R2 相対パス。拡張子は `.webp`）`imageName`。`kinds` string[]（コンサートライト / リングライト / バングルライト / マルチカラーライト）。`batteries` は `{type, count}[]`。`needsDriver` `hiddenInTable` boolean。`type` はユニット / 個人 / その他。`seriesIds` は関連イベントに結びつけたシリーズ DB の id。詳細はシリーズへリンクし、編集画面で付け外しできる。現行の取り込みはスプレッドシート「データ移行用」の CSV 3 点（`npm run import:lights:csv`）。`npm run import:lights` の Notion 公開ビューは古い。

個別: `id` 必須、`seriesId` は親 `LightEntry.id`、`name`、`label`、`variantType` は `ユニット|アイドル|属性|その他`、`units` `characters` string[]、`attribute` `color` `shopUrl` `note`、`order`（未指定は 9999）、`batteries?`、`needsDriver?`（未指定は親を継承）。

### 3.13 楽曲 `SongEntry` / `AlbumEntry` / `MusicCreatorEntry`

楽曲: `id` `name`、`trackNo?`、`albumIds` `composerIds` `lyricistIds` `arrangerIds`、`albumNames` `seriesNames` `characters` `units` string[]、`composerText` `lyricistText` `arrangerText`（行に紐づかない名義）、`date` `order`、`video?` `shop?` `reading?` `solo?` `unitCredit?`。歌詞・ジャケットは公開データに無い。

アルバム: `id` `name` `subSeries` `url` `date`、`order`、`seriesNames` `characters` `units` string[]、`songIds`、`video?` `shop?` `reading?` `text?`。ジャケットは個人用。

クリエイター: `id` `name` `reading`、`counts.{composer,lyricist,arranger,songs}` number、`aliases?` string[]。

### 3.14 呼称表 `CallTableDataset`

正本は `src/data/call-table.json`（`{ version, brands, units, characters, items, updatedAt? }`）。`sample: true` のあいだは同梱サンプルで、`PUBLIC_GAS_CALLTABLE_API_URL` があればそれを表示する。取り込みは `npm run import:call-table`。受け付ける形は `{ brands, units, characters, entries|items, updatedAt? }` または旧 `{ items, characters?, masters? }`。クライアントは `normalizeCallTableDataset` で前者に揃える。

- ブランド: `id` `name` `color` `no`、`shortName?`
- ユニット: `id` `name` `color` `no`、`brandIds` string[]（シート上は単一 `ブランドID` を配列化）
- キャラ: `id` `name` `no` `age`、`ageLabel?` `type?` `reading?` `romaji?` `cv?` `relatedIds?` `attribute?` `bloodType?` `handedness?` `birthMonth?` `birthDay?` `height?` `weight?` `weightLabel?` `bust?` `waist?` `hip?` `bustLabel?` `waistLabel?` `hipLabel?` `birthplace?` `hobby?` `skill?` `likes?` `affiliation?` `otherAffiliation?` `grade?` `color?` `note?` `officialUrl?` `zodiacLabel?` `thumb?` `callPattern?` `honorificPattern?`、`brandIds` `unitIds`。シート反映は `npm run apply:call-characters`（空欄は上書きしない）。No 専用シートは `npm run apply:call-character-nos`。重複整理は `npm run dedupe:call-characters`
- 呼称 `CallEntry`: `callName` 必須（空行は API から除外）。`caller` と `callerId`、`target` と `targetId`。グループは `targetGroup` と `targetIds` / `targetMembers`（キャラ id と名前）。`firstPerson?` `priority?`（同一ペア内の順。非表示）`note?` `callPattern?` `honorificPattern?` `firstPersonPattern?` `isSelf?` `callerIsGroup?` `relatedNos?` `subNos?`

シート列の詳細は `docs/databases.md` の「呼称表」節。`公開=FALSE` の行は API から落とす。

### 3.15 カテゴリ色

`colors[]`: `category` 必須（ストーリーのカテゴリ名と完全一致）、`color` は `#rrggbb` または空（無色）。

## 4. リレーション

結合は **2 系統**。キャラ・ユニットは **名前の完全一致**。ストーリー系・衣装・カード・漫画・楽曲の相互参照は **12 桁 id**。呼称表のシート ID（`C0001` 等）はキャラクター DB の `id`（No）とは別物で、画面上は **名前**でキャラ DB と突き合わせる。

| From | フィールド | To | キー |
| --- | --- | --- | --- |
| キャラ | units | ユニット | name |
| ユニット | members | キャラ | name |
| ストーリー | characters, pickupCharacters, units | キャラ / ユニット | name |
| ストーリー | seriesIds, relatedIds | シリーズ / ストーリー | id。シリーズとは両方向の和 |
| シリーズ | storyIds, relatedIds, characters, units | ストーリー / シリーズ / キャラ / ユニット | id または name |
| シリーズ | refs.cards / costumes / manga | カード / 衣装 / 漫画 | id |
| 衣装 | typeId, character, seriesIds, cardIds | 衣装種類 / キャラ / シリーズ / カード | id または name |
| カード | costumeTypeIds, costumeIds, seriesIds | 衣装種類 / 衣装 / シリーズ | id |
| 漫画 | authorIds, seriesIds, characters | 作者 / シリーズ / キャラ | id または name |
| 漫画×X | links のキー | 漫画 | id。漫画自身の xPostUrl / archiveUrl があると対応表は使わない |
| ライト大種別 | seriesIds | シリーズ | id |
| 個別ライト | seriesId, characters, units | ライト / キャラ / ユニット | id または name |
| 楽曲 | albumIds, *Ids, characters, units | アルバム / クリエイター / キャラ / ユニット | id または name |
| 語録 | characters, related, relatedStories | キャラ / 語録 / ストーリー | name または id |
| 本文カード | ArchiveLinkCard.kind+id | 語録 / ストーリー / シリーズ | id |

`npm run check:data` が見る主な欠落: ストーリー⇔シリーズの片方向、未知のキャラ名、衣装の未知 typeId、個別ライトの未知の親 id。カード・漫画・楽曲の名前参照は検査対象外の箇所がある。

## 5. 画像パス

解決は `src/lib/image.ts` の `resolveImageUrl`。

| データ上の値 | 表示 |
| --- | --- |
| `https://…` / `data:` / `blob:` | そのまま |
| `/` で始まる | サイトの `public/`（base 付き） |
| それ以外の相対パス | `PUBLIC_R2_BASE_URL` + パス。未設定なら `public/<相対パス>` |
| 空 | `/images/placeholder.svg` |

| 用途 | 置き場所 |
| --- | --- |
| キャラ立ち絵・アイコン | `public/images/characters/<No>.webp`（360px）、`public/images/characters/icons/<No>.webp`（128px） |
| 共通丸アイコン | `public/images/icons/<No を2桁>.webp`（`01`〜`54` と `99`）。`thumbnail` と `character-thumbnails.json`。他ブランドは `public/images/icons/<brand-slug>/<No を2桁>.webp`（`765` `shinycolors` `gakuen`）。`npm run link:call-icons` で 256x256 WebP に揃えて紐づける |
| ユニットロゴ | `public/images/units/<No>.webp`（480px） |
| 語録のリポジトリ内画像 | `public/images/quotes/`。cover は `/images/quotes/...` または絶対 URL |
| ブログのリポジトリ内サンプル | `public/images/blog/` |
| ブログの本番画像 | R2 キー `blog/<yyyy>/<mm>/<sha256先頭8桁>-<slug>.webp`。本文には `npm run img` が出す絶対 URL |
| 衣装・衣装種類・資料の公開画像 | `publicImages` の R2 相対パス。`private/` 始まりは読み込み時に破棄 |
| 衣装の Notion 保存済み画像 | `npm run images:costumes:notion` が `.notion-assets/manifest.json` の画像ブロックをページ ID 末尾 12 桁で衣装 `id` に結び、長辺 1400px・品質 70 の WebP にする。既定では個人用（`src/data/private/costumes.images.json` と `image-out/`）。公開 JSON には個人用パスを書かない |
| カード・漫画・アルバムジャケット・歌詞 | 公開 JSON にパスを持たない。個人用 R2。`PUBLIC_R2_PRIVATE_BASE_URL` は公開ビルドでは未設定 |
| ライトイラスト | `LightEntry.image` の公開 R2 相対パス |
| 呼称表サムネ | `thumb` は `THUMB_BASE_URL` + `sidem/1.webp` のような相対パス。`..` と絶対 URL は無視。実ファイルは `thumb-host/` に置かず別配信 |

公開範囲の既定は `image-visibility.json` の `default: "private"`。`publicDbs` は衣装・衣装種類・資料が公開用。公式ライトのイラストは取り込みスクリプトが公開用に固定する。`cards` と `manga` は同期スクリプト側で private 固定。個人用の枚数・パス・歌詞は `src/data` に置かない（`check:data` の禁止キー）。例外は `privateImages`（`"行ID/連番"`）で個人用に戻す。

## 6. 保守・CMS の現状と不統一

### 編集経路

| 対象 | いま使える入口 | 目標 |
| --- | --- | --- |
| 語録・Tina 用 note | Tina（`tina/config.ts`。ローカルは `npm run tina:dev`、本番は TinaCloud）。画像は R2（`functions/api/s3`） | 語録の本番 50 件も MDX へ移し、JSON+HTML をやめる |
| 既存 `.md` ブログ | Pages CMS（`.pages.yml`）と Tina `legacyPost` が同じディレクトリを指す | 新規は `src/content/blog/tina/` の MDX |
| カテゴリ色 | Pages CMS のみ | — |
| ストーリー・シリーズ・衣装・衣装種類 | Notion 取り込みスクリプトに加え、公開 CSV（`import:sheets:*` と `.github/workflows/sync-data.yml`） | リポジトリ JSON を直接更新 |
| キャラ、ユニット、資料、カード、漫画、楽曲一式 | `npm run import:*`（Notion 公開ビュー、楽曲は CSV） | 同上。シート同期ワークフローの対象外 |
| ライト大種別・個別ライト | `npm run import:lights:csv`（データ移行用 CSV）。`import:lights` の Notion 公開ビューは使わない | リポジトリ JSON を直接更新 |
| 呼称表 | `src/data/call-table.json`。取り込みは `npm run import:call-table`（GAS URL または 4 CSV）。キャラクター、呼称、好き＆嫌いの追加・編集は手元と作業環境の `/edit/`。`npm run call-table:character -- --serve` の画面も `/edit/` へ移る。好き＆嫌いは `src/data/preferences.json`。シート反映は `npm run apply:call-characters` / `npm run apply:call-character-nos` | シートと GAS は取り込み元 |
| 新着 | Tina の updates コレクション | 継続 |

環境変数 `PUBLIC_GAS_*_API_URL` があるとビルド／一覧は API を優先し、失敗時だけ同梱 JSON に戻る（`src/lib/data-source.ts`）。API レスポンスは配列、または `{items}` / `{data}`。

### 不統一（仕様確認で先に見ること）

1. **正本の記述が三つある。** このファイルの目標はリポジトリ。`docs/databases.md` は「日常はスプレッドシート CSV」。README の更新手順は Notion `import:*`。シート自動同期の対象はシリーズ・ストーリー・衣装種類・衣装だけ。
2. **語録が二重。** 本番は `quotes.json` + `quotes-body/*.html`（50）。MDX はサンプル 2 件。同一 id は MDX 優先。移行スクリプトは `import:quotes`（Notion→JSON）と `scaffold:quote`（MDX のひな形）。一括 MDX 化は未了。
3. **ブログ CMS が二重。** `.pages.yml` は `.md` のみ（mdx 除外、ファイル名 `{年月日時分秒}.md`）。Tina 新規は `src/content/blog/tina/*.mdx`。README 冒頭の構成図は DB 追加前のままで、実体は `src/pages/` 配下の各 DB。
4. **新規語録の id が 12 桁 hex と ASCII スラッグの両方になりうる。** 日本語タイトルは hex、英数字タイトルはスラッグ（`tina/config.ts` の `stableQuoteFilename`）。既存 id はすべて 12 桁 hex。
5. **呼称表の ID 体系が他 DB と違う**（`C0001` / `B01` / `U01` / `R00001`）。キャラ DB の `id` は No。連携は名前。
6. **`docs/databases.md` のキャラ項目 `callTable.firstPersonRecordId` / `producerRecordId` は、現行の `CharacterEntry` と `src/lib` に無い。** 残っているのは再計算済みの `firstPerson` と `producerCallName`。
7. **ストーリーの公式 URL。** 型と `check:data` は `officialUrl` / `otherUrl`。古いメモが `links[kind=official]` と書いていても、サイト側のフィールド名は URL 文字列。
8. **`src/lib/types.ts` 先頭の `DatabaseItem` は現行 DB の行型ではない**（初期サンプル用）。
9. **新着 `newsAt`。** Tina は日付のみに揃えるが、`updates/index.json` の既存値は ISO UTC（`2026-12-04T00:00:00.000Z`）のまま。
10. **呼称表ユニットの「よみがな」。** シートにはある。`CallTableUnit` 型には `reading` が無く、API 例の `yomi` も型に無い。
11. **ライトの「シリーズ」。** `LightItemEntry.seriesId` はシリーズ DB ではなく親ライト id。大種別の関連イベントは `LightEntry.seriesIds` でシリーズ DB に結ぶ。
12. **カテゴリ色の大半が空**（無色）。Pages CMS で編集可能だが Tina コレクションには無い。
13. **`music-links.json` は `{}`、`manga-x-links.json` の `links` は空。** 漫画の X URL は各行の `xPostUrl` が本体。
14. **件数の古い記述。** `docs/databases.md` はストーリー 3316 / シリーズ 848。調査時点の JSON は 3320 / 849。件数はファイルを数える。

### 確認用スクリプト（手作業で突き合わせない）

- `npm run check:data` — 16 DB の id・禁止キー・主要リレーション
- `npm run verify:private` — 個人用画像の混入
- `npm run check:links` — ストーリー外部リンクのドメイン集計
- `npm run import:*` / `import:sheets:*` / `import:lights:csv` / `images:*` — 再生成。チャット上で JSON を一件ずつ直す運用にはしない
