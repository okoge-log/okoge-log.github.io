# Okoge-Log (okoge-log.github.io)

二次創作・個人アーカイブ向けの Astro サイトです(広告なし・収益化機能なし)。
トップページは、作者の所管が含まれる**明日に使えるSideMパッション語録**・**ブログ**と、各種データをまとめた**アイマス パッションアーカイブ**（データベース群）の 2 分類で構成しています。サイト名・各セクション名は `src/config/site.ts` で一元管理しています。

- Astro 7 + TypeScript / Tailwind CSS v4 / MDX
- 本番は `production` ブランチだけを GitHub Pages へ自動デプロイ（作業は `dev`）
- ブログ編集は [Pages CMS](https://pagescms.org) 対応(PC・スマホのブラウザから投稿可能)
- 外部依存なしのサンプルデータ入り(`npm run dev` だけで全ページを確認できます)

## 構成

```
.
├─ .github/workflows/deploy.yml   GitHub Pages 自動デプロイ
├─ .pages.yml                     Pages CMS 設定(ブログ記事・画像メディア)
├─ .env.example                   環境変数のひな形
├─ scripts/import-notion-quotes.mjs  Notion「語録まとめ」の取り込み (再実行可)
├─ astro.config.mjs               site / base を環境変数から設定
├─ gas/                           Google スプレッドシート連携用 GAS Web API ([手順書](gas/README.md))
├─ public/
│  ├─ db/                         サンプル画像(データベース用ダミー SVG)
│  └─ images/
│     ├─ blog/                    ブログ用画像(Pages CMS の保存先)
│     └─ quotes/                  語録まとめの画像(圧縮済み webp / mp4。取り込みスクリプトが生成)
└─ src/
   ├─ config/site.ts              サイト名・説明・API URL・画像ベースURL・ナビを一元管理
   ├─ content/blog/               ブログ記事 (.md / .mdx) ※サンプル2件
   ├─ content.config.ts           ブログのフロントマター定義
   ├─ data/                       サンプルJSON(呼称表6件)と語録まとめ
   │                              (quotes.json / quotes.meta.json / quotes-body/*.html)
   ├─ lib/                        画像URL解決・データ正規化・URLヘルパー
   ├─ scripts/                    呼称表などのクライアントサイドJS
   ├─ components/ layouts/        共通UI
   └─ pages/
      ├─ index.astro              トップ
      ├─ call-table.astro         呼称表
      ├─ quotes/                  語録まとめ(一覧・詳細)
      └─ blog/                    一覧・詳細・タグ別一覧
```

## ローカル開発

Node.js 22.23.4 以上が必要です。

```bash
npm install
cp .env.example .env   # 任意。未設定でもサンプルデータで動作します
npm run dev            # http://localhost:4321
npm run build          # dist/ に静的ファイルを出力
npm run preview        # ビルド結果を確認
```

## 環境変数(`.env`)

`PUBLIC_` で始まる値はブラウザへ公開されます。**秘密情報は入れないでください。**

| 変数 | 説明 |
| --- | --- |
| `PUBLIC_R2_BASE_URL` | Cloudflare R2 の公開URL(例: `https://pub-xxxx.r2.dev`)。データ内の画像パスが `http` で始まらない相対パス(例: `db/item01.jpg`)のとき、この値と結合して表示します。独自ドメインへ変更しても、この1箇所を変えるだけで全画像が切り替わります。未設定時は `public/` 配下を参照します |
| `PUBLIC_GAS_CALLTABLE_API_URL` | `src/data/call-table.json` がサンプルのあいだだけ使う呼称表 API。取り込みは `npm run import:call-table` |
| `PUBLIC_GAS_QUOTES_API_URL` | 語録まとめ用 GAS 公開 Web API の URL。未設定時は `src/data/quotes.json`(Notion から取り込んだ静的データ) |
| `PUBLIC_GAS_CHARACTERS_API_URL` / `PUBLIC_GAS_UNITS_API_URL` | キャラクターDB・ユニットDB用 GAS 公開 Web API の URL。未設定時は `src/data/characters.json` / `units.json`(Notion から取り込んだ静的データ) |
| `PUBLIC_GAS_STORIES_API_URL` / `PUBLIC_GAS_SERIES_API_URL` | ストーリーDB・シリーズDB用 GAS 公開 Web API の URL。未設定時は `src/data/stories.json` / `series.json`(Notion から取り込んだ静的データ) |
| `PUBLIC_GAS_COSTUMES_API_URL` / `PUBLIC_GAS_COSTUME_TYPES_API_URL` | 衣装＆立ち絵DB・衣装種類DB用 GAS 公開 Web API の URL。未設定時は `src/data/costumes.json` / `costume-types.json`。**GAS/API に個人用画像のURL・パスを含めないでください**(公開APIです。`private/` から始まるパスは読み込み時に破棄し、`publicImages` 以外の画像情報は使いません) |
| `PUBLIC_GAS_DOCUMENTS_API_URL` | 資料関係DB用 GAS 公開 Web API の URL。未設定時は `src/data/documents.json`。個人用画像のパスは含めないでください(`private/` 始まりは破棄) |
| `PUBLIC_GAS_MANGA_API_URL` / `PUBLIC_GAS_MANGA_AUTHORS_API_URL` | 漫画DB・漫画作者DB用 GAS 公開 Web API の URL。未設定時は `src/data/manga.json` / `manga-authors.json`。画像パスは含めないでください |
| `PUBLIC_GAS_CARDS_API_URL` | フォト&カードDB用 GAS 公開 Web API の URL。未設定時は `src/data/cards.json`。画像パスは含めないでください |
| `PUBLIC_GAS_LIGHTS_API_URL` / `PUBLIC_GAS_LIGHT_ITEMS_API_URL` | コンサートライト大種別DB / 個別ライトDB用 GAS 公開 Web API の URL。未設定時は `src/data/lights.json` / `src/data/light-items.json` |
| `PUBLIC_GAS_SONGS_API_URL` / `PUBLIC_GAS_ALBUMS_API_URL` / `PUBLIC_GAS_MUSIC_CREATORS_API_URL` | 楽曲DB・アルバムDB・楽曲クリエイターDB用 GAS 公開 Web API の URL。未設定時は `src/data/songs.json` / `albums.json` / `music-creators.json`。**歌詞・ジャケットのパスは含めないでください** |
| `PUBLIC_MUSIC_VIDEO_THUMBNAILS` | `false` で YouTube サムネイルの画像参照をやめ、リンクカードにする(既定は参照する) |
| `IMAGE_OUT_DIR` | (スクリプト用。`PUBLIC_` ではなくブラウザへは出ません)個人用画像の出力先。`--out <dir>` でも指定可。既定 `image-out/`。リポジトリ外 (例: `~/private-images`) を推奨 |
| `PUBLIC_R2_PRIVATE_BASE_URL` | 個人用画像のバケット(Cloudflare Access で保護)のURL。**公開サイトのビルドでは必ず未設定にしてください**(`PUBLIC_` の値は配信物に埋め込まれます)。未設定だと個人用画像は表示されず、プレースホルダーになります。設定は自分専用の閲覧環境のビルドだけ。詳細は「個人用画像の置き場所とアクセス保護」 |
| `PUBLIC_SITE_TITLE` / `PUBLIC_SITE_DESCRIPTION` | サイト名・説明文(未設定時は `src/config/site.ts` の既定値) |
| `PUBLIC_BRAND_COLOR` | サイト全体のブランドカラー(既定: `#0fbe94`)。`src/config/site.ts` の `theme.brandColor` からも変更でき、CSS変数と `theme-color` に一元反映されます |
| `SITE_URL` / `BASE_PATH` | ビルド時の `site` / `base`。既定は `https://passion.okoge-log.com` と `/` |
| `PUBLIC_SITE_CHANNEL` | `work` または `production`。`npm run dev` は作業用、未設定の `npm run build` と GitHub Pages は本番。作業用はサイト全体を noindex にし、下書きプレビューを生成する |
| `WORK_SITE_PASSWORD` | Cloudflare Pages の作業用配信を閉じるパスワード（ユーザー名 `work`）。`PUBLIC_` は付けない。GitHub Pages には渡さない |

サブドメイン分離(`db.example.com` / `blog.example.com` など)で横展開する場合も、`src/config/site.ts` と環境変数を書き換えるだけで済む設計です。

### 画像パスの解決ルール(`src/lib/image.ts`)

| データ内の値 | 表示URL |
| --- | --- |
| `https://…` | そのまま |
| `db/item01.jpg`(相対パス) | `PUBLIC_R2_BASE_URL/db/item01.jpg`(未設定時はサイトの `public/db/item01.jpg`) |
| `/images/blog/a.png`(`/` 始まり) | サイト自身の `public/` 配下(base 付き) |

### GAS API のレスポンス形式

JSON 配列、または `{ "items": [...] }` / `{ "data": [...] }` を受け付けます。`tags` は配列、またはカンマ区切り文字列どちらでも構いません。CORS の都合上、GAS は「全員(匿名ユーザーを含む)がアクセス可」で公開してください。取得に失敗した場合は画面上に注意を出し、サンプルデータを表示します。

```jsonc
// データベース
{ "id": "item_001", "title": "…", "category": "イラスト", "tags": ["春"], "publicImageUrl": "db/item_001.jpg",
  "summary": "…", "updatedAt": "2026-11-28", "relatedBlogSlug": "welcome" }   // relatedBlogSlug は任意

// 呼称表 (4シート構成 GAS: scripts/gas/call-table.gs が返すオブジェクト形式、または従来の配列形式の両方に対応)
// targetGroup は表示、priority は内部ソート専用で UI 非表示。詳細は docs/databases.md を参照。
{
  "brands": [{ "id": "B01", "name": "…", "shortName": "…", "color": "#0fbe94", "no": 1 }],
  "units": [{ "id": "U01", "name": "…", "yomi": "…", "brandId": "B01", "color": "#0fbe94", "no": 1 }],
  "characters": [{ "id": "C0001", "name": "ユウ", "no": 1, "brandIds": ["B01"], "unitIds": ["U01"], "thumb": "" }],
  "items": [
    { "id": "R00001", "callerId": "C0001", "caller": "ユウ", "targetId": "C0002", "target": "ミオ",
      "targetGroup": "", "targetIds": ["C0002"], "targetMembers": ["ミオ"],
      "callName": "ミオ", "firstPerson": "俺", "priority": 1, "note": "幼なじみ" }
  ]
}
```

Google スプレッドシートをデータソースとして GAS Web API を構築する手順・スクリプト一式は [`gas/README.md`](gas/README.md) を参照してください。

## 各ページの機能

- **明日に使えるSideMパッション語録**(`/quotes/`): Notion の公開ページを取り込んだ別ページ(ブログとは独立)。詳細は下の「語録まとめ」節。

- **呼称表**: 絞り込みは「呼ぶ側」「呼ばれる側」の2列で独立に指定（ブランド（初期値 SideM。別ブランド同士も可）・ユニット複数選択（選択中のブランド別に見出し付きで表示。ブランドを変えると属さない選択は解除）・キャラクター（ブランドで選択肢を絞り込み）・キーワード（`呼ぶ側キーワード` / `呼ばれる側キーワード`: キャラ名・読み・ユニット名・ブランド名・グループ名が対象）。URL は `callerBrand` / `targetBrand` / `callerUnits` / `targetUnits` / `caller` / `target` / `callerQ` / `targetQ`。絞り込みパネルは初期表示で開いています。絞り込みパネルは「クイック検索」と「詳細検索」のタブで切り替えます。クイック検索はキャラクター + 役割(`char` + `charRole`=`caller`(既定)/`target`)+ ブランド(`charBrand`)+ ユニット(`charUnits`)で、指定は詳細検索の該当する側(呼ぶ側/呼ばれる側)のブランド・ユニット・キャラの欄へそのまま写ります(クイックが有効なあいだは詳細側のそれらの値を URL に書かず、クイックの値から復元します。詳細側のそれらを編集するとクイックの指定は解除され、写った値が詳細の条件として残ります)。呼称パターン・敬称パターン(と上部の呼称キーワード)は側に依存しないため、両タブ共通の位置に置いています。カード上のキャラ名のポップアップからも「呼ぶ側で探す / 呼ばれる側で探す」をワンクリックで実行できます(`src/lib/call-table-quick.ts`、`src/lib/call-table-role.ts`)。旧URL の `brand`（両側に適用）・`unitRole`+`units` も読み込めます。呼ばれる側がグループ宛てのときはメンバー、一人称は呼ぶ側と同じキャラで判定。キャラクターシートの任意列 `読み` はキーワード検索の対象）、呼称側の絞り込みとして「呼称キーワード」（呼び方・一人称・備考。検索バーの入力欄）・呼称パターン・敬称パターン（任意列。データがあるときのみ表示）、キーワード検索（ストーリー検索と共通の開閉できる固定表示バー）、逆方向の「対象からの呼ばれ方」・一人称カード、年齢差表示、同じ（呼ぶ側→呼ばれる側）の組の呼称を1枚のカードへ優先度順にまとめる表示（呼称パターン・敬称パターン・キーワードは個々の呼称で判定し、合う呼称を強調）、同じ組の呼称はカード内で「、」区切りに横並び（折り返しあり）にして余白を詰め、呼称パターン・敬称パターン・備考は呼称ごとのポップアップ（すべての呼称に点線の下線。優先度は表示しない。ホバー(マウス)・フォーカス・タップで表示、クリックで固定、Esc で閉じる。カード上のキャラ名のポップアップには、呼称表マスタのブランド・ユニット・年齢と、キャラクターDB(詳細ページと同じデータ。`PUBLIC_GAS_CHARACTERS_API_URL` があればそれ、無ければ同梱JSON。初回に遅延読み込みし名前で照合)の CV・誕生日・身長・血液型・出身地・趣味・特技を表示。`src/lib/call-table-profile.ts`。備考内の http(s) URL はリンク化して別タブで開き、マウスをポップアップへ移しても消えない。`src/lib/linkify.ts`）にまとめる、キャラクターアイコン付きの縦リスト(他の一覧ページと共通の `createListPage` / 段階的読み込み / 条件URLコピー。アイコンは `thumbnailByName` を再利用)。4 シート構成のスプレッドシート + 読み取り専用 GAS (`scripts/gas/call-table.gs`) から `targetGroup`（対象グループ名・対象メンバー）を表示し、`priority`（優先度。小さいほど先、未設定は末尾）は同一組内の呼称の並び順制御にのみ使用します（画面非表示。`src/lib/call-table-group.ts`）。一覧の並び順は元の Notion ビュー「メイン閲覧用」と同じ（メイン：グループ単位 → メインキャラクターNo → 対象：グループ単位 → 対象キャラクターNo → 関連キャラクターNo → サブキャラクターNo。`src/lib/call-table-sort.ts`）で、検索・絞り込み後もこの順を保ちます。メイン/対象キャラクターNo はキャラクターシートの `No` を使い、グループ単位は対象グループ名の有無で判定します。残りの並び用列（`メイン：グループ単位` / `関連キャラクターNo` / `サブキャラクターNo`）は呼称シートの任意列です。個人管理用 GAS アプリは [`gas/call-table-admin/`](gas/call-table-admin/README.md)、サムネイル配信基盤は [`thumb-host/`](thumb-host/README.md) に同梱しています（実画像は公開リポジトリに含めず、`thumbs/<brand-slug>/<No>.webp` のブランド別フォルダに置き、スプレッドシートの `サムネイル（ファイル名）` 列には `sidem/1.webp` のような相対パスを書きます）。
- **ブログ画像**: `npm run img -- <画像...>` で最適化 (長辺 1600px の webp) して R2 にアップロードし、記事に貼る Markdown を出力します。設定手順と使い方は [`docs/blog-images.md`](docs/blog-images.md)。
- **ブログ**: `src/content/blog/` の Markdown / MDX。フロントマターは `title`, `pubDate`, `description`, `tags`, `thumbnail`(任意)。タグ別一覧、前後の記事ナビゲーションあり。
- **トップ (`/`)・アーカイブ入口 (`/archive/`)**: 「作者の所管・解説コンテンツ（明日に使えるSideMパッション語録・ブログ）」と「アイマス パッションアーカイブ（データベース群、専用入口 `/archive/`）」の 2 分類で構成。アイマス パッションアーカイブ配下の各ページでは専用のヘッダーナビゲーションに切り替わります。新着一覧は自動集計ではなくオプトイン方式で、記事 frontmatter (`showInNews` / `newsAt` / `newsText`) および Tina の「新着・更新履歴 (`src/data/updates/index.json`)」から明示的に掲載したもののみを 1 行形式で表示します。

### キャラクター(`/characters/`)・ユニット(`/units/`)

Notion のキャラクターDB・ユニットDBを静的ファイルとして取り込み、一覧と詳細ページを分けて表示します。列の扱い(移植/無視)・データ構造・URL設計・検索設計は [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: 頭文字インデックス(五十音)/ 属性・ユニット・血液型(複数選択)/ 区分・誕生月 / キーワード検索 / 並び順(No・五十音・誕生日・年齢・身長)/ 段階的読み込み / 条件のURL共有(`/characters/?attribute=フィジカル&unit=Jupiter&page=2`)/ 詳細ページ(`/characters/<No>/`、所属ユニット・関連する語録・呼称表への導線)/ ユニット詳細(`/units/<No>/`、メンバー一覧)。

**更新手順**(Notion を編集したあと):

```bash
npm run import:characters          # 要: Node 22 以上と ffmpeg / ffprobe
git diff --stat                    # src/data/characters*.json, units.json, public/images/{characters,units}/ の差分を確認
npm run build
```

- 公開ビューから取得します。`--no-images`(JSONのみ)/ `--force-images`(画像を再取得)/ `--characters-url <URL>` `--units-url <URL>`(ビューURLの差し替え)が使えます。
- 画像はキャラクター 360px・アイコン 128px・ユニット 480px の webp に圧縮してリポジトリ内に保存します(約0.6MB)。

**GAS に切り替える場合**: `PUBLIC_GAS_CHARACTERS_API_URL` / `PUBLIC_GAS_UNITS_API_URL` を設定すると、`src/lib/characters.ts` の `normalizeCharacters` / `normalizeUnits` が受け付ける配列(`characters.json` / `units.json` と同じ形。配列列はカンマ区切りでも可)から取得し、失敗時は同梱JSONを表示します。

### ストーリー(`/stories/`)・シリーズ(`/series/`)

Notion のストーリーDB(約3,300件)・シリーズDB(約850件)を静的ファイルとして取り込んだ別ページです。**漫画DB(2,456件)もこの一覧に統合**しており、ストーリーと漫画を一緒に検索・表示します(下の「漫画・漫画作者」も参照)。列の扱い・データ構造・URL設計・外部リンクの扱いは [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / 種別(すべて・ストーリー・漫画。`type=story|manga`)/ メディア・初出の年 / カテゴリ・有償無償・ネタバレ解禁・ボイス・スチル・ストーリータグ(ストーリーのみ)/ 漫画作者・場面・漫画タグ(漫画のみ)/ アーカイブ収録・ユニット・キャラクター(共通。キャラは「全員が登場」)/ 並び順(新しい順・古い順・タイトル順・漫画作者順)/ 段階的読み込み / 条件のURL共有(`/stories/?character=天ヶ瀬 冬馬,御手洗 翔太&media=サイスタ`)/ ストーリー詳細(シリーズ・登場キャラ・エピソード情報のネタバレ解禁状態・外部リンク・同シリーズ・関連)/ シリーズ詳細(含まれるストーリー・関連する漫画の一覧)/ キャラクター詳細の「関連するストーリー」。

「ストーリーのみ」の条件(有償/無償・ネタバレ解禁・ボイスなど)を指定すると漫画は除外され、「漫画のみ」の条件(漫画作者・漫画タグなど)を指定するとストーリーは除外されます。ネタバレ解禁は有償が公開後半年(JST・公開経過月数≥6)で解禁、無償は OK (`src/lib/story-spoiler.ts`、テスト: `tests/story-spoiler.test.mjs`)。種別で「ストーリー」「漫画」を選ぶと、もう一方の種別専用の欄は無効になり、指定していた値は解除されます。カードには種別のバッジ(ストーリー/漫画)が付きます。種別まわりの判定と旧 URL の読み替えは `src/lib/story-manga.ts`(テスト: `tests/story-manga.test.mjs`)。 **種別アイコン**: カードと詳細ページのタイトル横に、種別アイコン(`public/icons/`、`currentColor` のSVGをマスクで描画。装飾なので `aria-hidden`、種別名はバッジ・カテゴリ表示で読み上げ)を表示します。漫画 → `manga.svg`、大カテゴリが「雑誌」のストーリー → `manga.svg`、大カテゴリが「リアルイベント」→ `performance.svg`(公演アイコン)、それ以外のストーリー → `story.svg`。判定は `src/lib/entry-icon.ts`(`storyIconKey`)。ストーリーまとめ自体(ナビ・一覧の見出し)は `dictionary.svg`。色はカテゴリの色(漫画は紫)。

```bash
npm run import:stories     # 公開ビューから再取得 (ffmpeg 不要)
npm run images:stories     # 個人用ストーリー画像を取得して WebP 化 (要 ffmpeg・常に個人用)
npm run images:series:index # シリーズ本文画像の索引 (公開コピー=公開、個人用コピー=個人用)
npm run images:series      # シリーズ画像を取得して WebP 化 (要 ffmpeg)
npm run check:links        # 外部リンクのドメイン別集計 (-- --check で到達確認)
npm run build
```

- シリーズ本文の画像は、公開用 Notion と個人用 Notion でコピーが違います。公開サイトには公開コピーの画像だけが出ます。手順は [`docs/databases.md`](docs/databases.md) の「シリーズの画像」を参照してください。
- 外部リンク(アソビストア アーカイブ・wikiwiki・YouTube など)は第三者サイトです。`rel="noopener noreferrer"` で別タブに開き、詳細ページに注記を出しています。リンク先の都合で閲覧できなくなる場合があります。
- `stories.json` / `series.json` はビルド時に `dist/data/` へ出力され、一覧ページを開いたときに実行時 fetch で読み込まれます(ページのJSには埋め込みません)。
- カテゴリごとの色は `src/data/category-colors.json`(`#rrggbb`)で設定できます。Pages CMS の「カテゴリの色」からも編集可能です。

**キャラクターのサムネイル**: `public/images/icons/` の公式アイコン(`01.webp`〜`54.webp`、`99.webp`)を `characters.json` の `thumbnail` として持ち、`src/lib/thumbnail.ts` 経由で各ページのキャラ表示に共通利用します。差し替えはファイルを置き換えて `npm run thumbnails`。

### 衣装＆立ち絵(`/costumes/`)・衣装の種類(`/costume-types/`)

Notion の衣装＆立ち絵DB(1,492件)・衣装種類DB(406件)のメタデータを取り込んだ別ページです。列の扱い・公開用/個人用の判定ルール・R2 へのアップロード手順は [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / 表示種別(立ち絵・SDキャラ・表情集)・通常/アナザー・初出の年 / ストーリー専用 / 画像ありのみ(個人用ビルドか公開用画像があるときだけ表示) / 衣装タグ・媒体・キャラクター・ユニット(複数選択)/ 並び順 / 段階的読み込み / 条件のURL共有 / 衣装詳細(同じ衣装の立ち絵・シリーズ・キャラ)/ 衣装種類詳細(説明文・着用キャラ・立ち絵一覧)/ シリーズ詳細の「関連する衣装・立ち絵」。

```bash
npm run import:costumes          # メタデータだけ再取得 (画像は取得しない)
npm run images:costumes:sample   # 画像を12行だけ取得して試す
npm run images:costumes          # 画像を全件取得して WebP 化 → 出力先 (既定 image-out/、IMAGE_OUT_DIR / --out で変更可。要 ffmpeg)
npm run build && npm run verify:private   # ビルドと「個人用画像が混入していないか」の検査
```

### 雑録(`/documents/`)

Notion の資料関係DB(676件。背景・設定資料・アイテム・称号・LINK画面など)を取り込んだ別ページです。列の扱い・区分(シリーズ列)の扱い・画像の見積もりは [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / 区分 / タグ・媒体・キャラクター・ユニット(複数選択)/ テキストあり・画像ありのみ(個人用ビルドか公開用画像があるときだけ表示) / 並び順 / 段階的読み込み / 条件のURL共有 / 詳細ページ(画像・テキスト・キャラクターへのリンク)。画像は衣装と同じ公開用/個人用の仕組みです。

```bash
npm run import:documents          # メタデータの再取得
npm run images:documents:sample   # 画像を20行だけ取得して試す
npm run images:documents          # 画像を全件取得 → 出力先 (R2 へアップロード)
```

### フォト＆カード(`/cards/`)

Notion のフォト&カードDB(7,944件)を取り込んだページです。列の扱い・衣装との紐づけ・データサイズは [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / レアリティ・媒体・キャラクター・ユニット(複数選択)/ 立ち絵と紐づくものだけ・劇中劇の役名ありだけ / 並び順 / 段階的読み込み / 条件のURL共有 / シリーズ(イベント・ガシャ)・衣装種類からの絞り込み(`?series=` `?costumeType=`)/ 詳細ページ。カード画像は常に個人用です(公開サイトには出ません)。

```bash
npm run import:cards                       # メタデータの再取得(画像の収集込み・十数分)
npm run import:cards -- --no-page-images   # 画像の収集を省略してメタデータだけ更新
npm run images:cards                       # 画像を取得 → 出力先 (個人用 R2 へアップロード)
```

### 漫画・漫画作者(`/stories/?type=manga` `/manga/<ID>/` `/manga-authors/`)

Notion の漫画DB(2,456件)と漫画作者DB(18名)を取り込んだデータです。**漫画の一覧はストーリーまとめ(`/stories/`)に統合**し、種別「漫画」で絞り込んだ状態(`/stories/?type=manga`)が漫画の一覧です。漫画の詳細(`/manga/<ID>/`)・漫画作者の一覧と詳細(`/manga-authors/`)は従来どおりで、漫画作者↔漫画の相互リンク、シリーズ詳細の「関連する漫画」があります。画面上の「作者」は「漫画作者」と表示します。漫画本体は外部のアーカイブサイトへのリンクで、列の扱い・CSV補完・壊れたURLは [`docs/databases.md`](docs/databases.md) を参照してください。

- 漫画DBのタグは、ストーリーのタグとは別の「漫画タグ」(`mangaTag`)で絞り込みます
- 旧一覧 `/manga/?...` は転送ページで、条件を読み替えて `/stories/?type=manga&...` へ移動します(`tag`→`mangaTag`、`withLink=1`→`archive=yes`、`media` は先頭の1つ)
- ナビの「漫画」はストーリーまとめ(種別=漫画)へのリンクで、データまとめ入口ではストーリーのサブ項目(シリーズの下)に置いています

```bash
npm run import:manga                          # 公開ビューから再取得(約1分)
npm run import:manga -- --csv <漫画DB.csv>    # 公開ビューに無い行・列をCSVで補う(任意)
npm run images:manga                          # 公開 Notion の本文画像 (個人用アカウントの画像は含まない)
npm run images:manga:notion                   # 個人用 Notion の本文画像 → image-out/private (公開 JSON には書かない)
X_BEARER_TOKEN=... npm run sync:manga-x       # 漫画(ポプマス/サイスタ)と公式アカウントの X ポストを紐づけ (src/data/manga-x-links.json)
npm run sync:manga-x -- --fixture tests/fixtures/manga-x-posts.json --dry-run   # トークン無しで動作確認
```

### 公式コンサートライト(`/lights/`)

Notion の「SideM公式ライト・必要電池リスト」(大種別DB・37件)と、Google スプレッドシート(+GAS)で管理する個別ライトDB(ユニット別・アイドル別・属性別・その他)の2DB構成です。詳細ページでは親ライトに紐づく個別ライト一覧とキャラクター/ユニット詳細への相互リンクを表示します。スプレッドシートの列構成・GAS例・CSV取り込み手順は [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / ライト種別・電池の型番・カラータイプ・タイプ / ドライバー必須のみ / 一覧表の対象のみ / キャラクター・ユニット・属性による絞り込み / 並び順(電池別・ライト別・新旧・名前) / 段階的読み込み / 条件のURL共有 / **ライト選択・必要電池リアルタイム集計 (`?mode=calc`) / 持ち物リスト出力 (CSVダウンロード・A4縦白背景表形式PNG生成・印刷・任意自由メモ欄)**

```bash
npm run import:lights                            # 親ライト大種別DBを公開ビューから再取得
npm run images:lights                            # イラストを取得 → 出力先/public (公開用。R2 公開バケットへ)
npm run lights:seed-csv                          # Google スプレッドシート貼り付け用の個別ライト叩き台 CSV を生成
npm run import:light-items -- --csv <file.csv>   # 個別ライト CSV から静的フォールバック (src/data/light-items.json) を更新
```

### 画像の公開用 / 個人用と R2

立ち絵などの画像は容量が大きい(衣装だけで数百MB規模)うえ、公式ゲームのスクリーンショットなので、**リポジトリにはコミットしません**。画像は Cloudflare R2 に置き、リポジトリには公開用画像のキー一覧と、取得・WebP変換・アップロード用ファイルの出力スクリプトだけを入れます。

| 区分 | 置き場所 | サイトでの解決 | 表示される人 |
|---|---|---|---|
| 公開用 | 公開バケット(`PUBLIC_R2_BASE_URL`) | データの相対パス + `PUBLIC_R2_BASE_URL` | 誰でも |
| 個人用 | **個人用バケット**(`PUBLIC_R2_PRIVATE_BASE_URL`) | 自分専用ビルドだけが持つ索引 + `PUBLIC_R2_PRIVATE_BASE_URL` | Cloudflare Access でログインした自分だけ |
| 未配置・取得失敗・個人用で閲覧不可 | - | プレースホルダー(`public/images/placeholder.svg`) | - |

公開用は衣装＆立ち絵、衣装種類、雑録（`image-visibility.json` の `publicDbs`）と、公式ライトのイラストです。フォト＆カード・漫画・アルバムジャケットなどそれ以外は個人用です。判定ルールは [`docs/databases.md`](docs/databases.md#画像の公開用--個人用の判定ルール) を参照してください。

#### 個人用画像の置き場所とアクセス保護(Cloudflare R2 + Zero Trust Access)

1. **バケットを2つ作る**(例: `okoge-public` と `okoge-private`)。
2. 公開バケットだけ、公開URL(`r2.dev` またはカスタムドメイン)を有効にして `PUBLIC_R2_BASE_URL` に設定します。
3. **個人用バケットでは `r2.dev` の公開URLを有効にしないでください。** 有効にすると誰でもURLだけで画像を取得できてしまいます。
4. 個人用バケットに**カスタムドメイン**(例: `img.example.com`)を割り当て、Cloudflare Zero Trust の **Access アプリケーション**(Self-hosted)でそのドメインを保護します。ポリシーは **Allow → Emails → 自分のメールアドレスのみ**(ワンタイムPINまたはGoogleログイン)。それ以外は Block(既定)のままにします。
   - Access で保護された Worker(R2 バケットをバインドして配信)を使う方法でも構いません。その場合も Worker のドメインを同じ Access アプリで保護します。
5. 個人用画像を表示したい**自分専用の閲覧環境**だけで、`PUBLIC_R2_PRIVATE_BASE_URL=https://img.example.com` を設定してビルドします。この環境(サイト本体)も Access で保護してください(同じ親ドメイン配下に置くと、ログインのCookieが画像リクエストにも送られて確実です。別サイトのドメインから読み込む構成では、ブラウザのサードパーティCookie制限で表示されないことがあります)。
6. **公開サイト(GitHub Pages)のビルドには `PUBLIC_R2_PRIVATE_BASE_URL` を設定しません。** 未設定のビルドには、個人用画像のパス索引そのものが取り込まれません。

手元の確認だけなら `npm run dev:private` です。`image-out/private` を `127.0.0.1:8788` で配信し、その URL を付けて開発サーバーを起動します。`npm run deploy:work` と公開ビルドはこの URL を使いません。

> フォルダ名(個人用画像のパス)は `<出力先>/.private-salt` から作る HMAC で推測しにくくしていますが、**秘匿の本体は Access です**。パスを知られても Access をすり抜けられなければ画像は取得できません。`.private-salt` はコミットせず、バックアップしてください(失うとパスが変わります)。

**アップロードして確認する手順**

```bash
npm run images:costumes                         # 出力先の public/ と private/ に出力 (既定 image-out/)
rclone copy "${IMAGE_OUT_DIR:-image-out}/public/"  r2:okoge-public/  --progress
rclone copy "${IMAGE_OUT_DIR:-image-out}/private/" r2:okoge-private/ --progress
```

- 公開サイト用ビルド: `PUBLIC_R2_BASE_URL` だけ設定 → `npm run build && npm run verify:private` が全項目「OK」になること。
- 個人用の閲覧環境: `PUBLIC_R2_PRIVATE_BASE_URL` を設定してビルド → サイトを開き、`/costumes/<行ID>/` の画像が表示されることを確認。**Accessのログイン前にブラウザの別ウィンドウ(シークレット)で `https://img.example.com/<キー>` を開き、ログイン画面が出て画像が見えないこと**、ログイン後に見えることを確認します。
- 個人用の閲覧環境は `npm run verify:private` が(意図どおり)「不合格」になります。個人用ベースURLが成果物に入っているためで、**そのビルド成果物を公開サーバーへ置かないでください**。

#### 混入チェック(`npm run verify:private`)

`npm run build` のあとに実行すると、次を検査します(1件でも不合格なら終了コード1)。

- `src/data/private/`・個人用の出力先・`*.private.json`・歌詞ファイルが git に入っていない / git 管理下の画像が `public/` 以外に無く、300KB を超えるものも無い
- `dist` に個人用画像の実体(同一ハッシュ)が無い
- `dist` のテキスト(HTML/JS/JSON)に、個人用パスの索引(全件)や `PUBLIC_R2_PRIVATE_BASE_URL` の値が無い
- 公開JSON(`dist/data/*.json`)に `private/` 始まりのパスや個人用のキーが無い
- **画像の枚数・有無が推測できない**: 公開JSON・コミット済みデータに `imageCount` / `withImages` などのキーや画像の集計が無い / `dist` に「画像 N 枚(個人用)」等の表記が無い / ギャラリーが「公開用画像のある行」以外に出ていない
- **歌詞・ジャケット**: 楽曲・アルバム・クリエイターの公開データが許可したキーだけで構成されている / 手元の歌詞ファイル(`src/data/private/lyrics.json`)の断片が `dist` に無い / Notion の画像ホストのURLが無い
- 個人用の出力先(`IMAGE_OUT_DIR` / `--out`)がリポジトリ内なら警告(`.gitignore` されていない・`public/` `src/` 配下なら不合格)

#### 個人用画像の出力先を変える(`IMAGE_OUT_DIR` / `--out`)

画像の取得スクリプト(衣装＆立ち絵・雑録・フォト＆カード・漫画・公式コンサートライト・アルバムのジャケット)は共通で、出力先を `--out <dir>` または環境変数 `IMAGE_OUT_DIR` で変えられます(既定は `image-out/`)。**リポジトリの外**(例: `~/private-images`)に置くと、画像の総数や中身が git の作業ツリーに一切現れません。

```bash
export IMAGE_OUT_DIR=~/private-images          # public/ private/ manifest.*.json report.*.json .private-salt がここに出る
npm run images:costumes
npm run images:albums -- --src "<…/SideMアルバムDB>"
npm run images:cards -- --out ~/private-images # 環境変数の代わりに毎回指定してもよい
rclone copy "$IMAGE_OUT_DIR/private/" r2:okoge-private/ --progress
IMAGE_OUT_DIR=~/private-images npm run verify:private
```

- 出力先がリポジトリ内で `.gitignore` されていない場合や、`public/` `src/` `docs/` `dist/` 配下の場合はスクリプトが中断します。
- 画像の枚数・容量は出力先の `report.<db>.json` にだけ書かれ、リポジトリ・公開サイトには出ません。個人用ビルド(`PUBLIC_R2_PRIVATE_BASE_URL` あり)だけが、ギャラリーと枚数を表示します。詳細は [`docs/databases.md`](docs/databases.md#個人用画像の出力先と枚数の秘匿全db共通)。

### Notion 画像資料の一括ダウンロード(`npm run notion:assets`)

Notion に貼られた画像資料を、Notion 公式 API で一括ダウンロードして移行用に整理します(`scripts/download-notion-assets.mjs`)。指定した page / database を子ページ・子データベースまで再帰的に辿り、image ブロック(Notion にアップロードしたファイルも外部 URL も)とページの cover / icon を保存します。保存先(Cloudflare Workers / R2)へのアップロードは含みません。

**1. インテグレーションを作る**: <https://www.notion.so/profile/integrations> で「新しいインテグレーション」(種類は内部)を作成し、機能は「コンテンツを読み取る」だけにします。「インストールトークン」(`ntn_…` / `secret_…`)を控えます。

**2. 対象ページに接続する**: 対象のページ(またはデータベース)を開き、右上の「…」→「接続」→ 作ったインテグレーションを追加します。子ページ・データベースの行には引き継がれます。接続していないページは API から 404 になり、ログに出て次へ進みます。

**3. トークンを渡す**: 環境変数 `NOTION_TOKEN` だけで渡します(引数では受け付けません)。シェル履歴に残らないよう、次のように入力するのがおすすめです。

```bash
read -rs NOTION_TOKEN && export NOTION_TOKEN        # 貼り付けて Enter (画面には表示されません)
npm run notion:assets:dry -- --page <ページのURL または ID>           # まず件数・合計サイズ見込みだけ確認
npm run notion:assets -- --page <ページのURL または ID> --database <DBのURL または ID>
npm run notion:assets -- --page <ID> --limit 5                        # お試しで 5 件だけ
```

| オプション | 内容 |
| --- | --- |
| `--page <id\|url>` / `--database <id\|url>` | 対象(複数指定・カンマ区切り可) |
| `--out <dir>` | 出力先(既定 `.notion-assets/`、`.gitignore` 済み。リポジトリ内なら `.gitignore` 済みの場所のみ) |
| `--dry-run` | 件数と合計サイズ見込みだけ表示(Range 付き GET で先頭 1 バイトだけ取り、大きさを問い合わせます。保存しません) |
| `--webp` / `--copy-webp` | WebP も `webp/<sha256>.webp` に作る(`--max-dim` 既定 1600、`--quality` 既定 82)。変換手段は **ffmpeg(libwebp あり)→ `cwebp` コマンド → `sharp`** の順で、使えるものを自動で選びます。`--copy-webp` は元から webp のものを再エンコードせずコピー。どれも無いときは止まらず、原本のみ保存し(webp 済みはコピー)、導入手順を警告に出して理由を manifest の `webpNote` に残します |
| `--webp-only` | 保存済みの `manifest.json` だけを使い、WebP が未作成の画像を変換(Notion API・`NOTION_TOKEN`・`--page` 不要)。`--dry-run` で対象件数だけ確認できます |
| `--timeout <秒>` | API・画像ダウンロード 1 回ごとのタイムアウト(既定 30)。応答が止まったら中断して再試行します |
| `--concurrency` / `--api-concurrency` | 同時ダウンロード数(既定 4)/ Notion API の同時リクエスト数(既定 3) |
| `--limit <n>` | 先頭から n 件だけ処理 |

- **進捗表示**: 走査中は数秒ごとに 1 行、標準エラーへ出します(例: `[進捗 2:10] ・ 走査: ページ 120 / ブロック 3400 / DB行 800 / 画像 95 ・ ダウンロード 40/95 ・ API 実行中 3 件 (最長 GET /blocks/…/children 4 秒)`)。dry-run でも本取得でも同じです。タイムアウト・429 の待ち時間・再試行回数(例: `GET /blocks/… : 応答なし(30 秒でタイムアウト)。2 秒待って再試行します (2/6)`)も標準エラーに出ます。走査が終わると、件数と合計サイズの要約を必ず標準出力に出します(標準出力だけ保存したいときは `2>/dev/null` で進捗を捨てられます)。トークンと署名付き URL は伏せて出します。
- **速度の目安**: DB の行・子ブロックは同時リクエスト数(`--api-concurrency`、既定 3)の範囲で並列に辿ります(DB のクエリは `start_cursor` で最後まで、行は 1 ページ取れるたびに処理開始)。ただし Notion API は平均 3 リクエスト/秒前後が上限なので、行数が数千あると走査だけで数十分かかります。進捗が動いていれば止まっていません。
- **WebP が作れなかったとき**: Mac なら `brew install webp`(`cwebp`)を入れるのが簡単です(`npm install --no-save sharp` でも可)。そのあと `npm run notion:assets -- --webp-only`(または元のコマンドに `--webp` を付けて再実行)で、保存済みの画像を再ダウンロードせずに変換します。
- **出力**: `files/<sha256 先頭2桁>/<sha256>.<拡張子>`(原本。内容が同じ画像は 1 ファイルにまとまります)と、`manifest.json`(画像ごとの元ページID・ページタイトル・ブロックID・元ファイル名・保存パス・サイズ・sha256 など)。manifest に署名付き URL は残りません。
- **再実行・途中再開**: 同じ出典で保存済みの画像は再ダウンロードしません。止まった(Ctrl+C を含む)あとは、同じコマンドをもう一度実行すれば続きから処理します。
- **URL の失効**: Notion の file URL は約 1 時間で失効するため、ブロックを見つけたらすぐダウンロードします。失効(403 など)した場合は API から URL を取り直して 1 回だけ再試行します。レート制限(429 / `Retry-After`)は待って再試行します。
- トークンの権限は読み取りのみで足ります。**トークンをコミット・共有しないでください**(スクリプトはログ・エラー文・manifest にトークンや署名付き URL を出しません)。取得した画像は第三者の著作物を含み得るので、リポジトリには入れません。
- テスト(Notion API はモック): `npm run test:notion-assets`

### 衣装DBへの画像の紐づけ(`npm run images:costumes:notion`)

`.notion-assets` に保存済みの画像を、衣装＆立ち絵の行（ページ ID の末尾 12 桁）へまとめて紐づけます。原本は再ダウンロードせず、R2 に置くファイルは長辺 1400px・品質 70 の WebP に揃えます。公開範囲は `src/data/image-visibility.json` です。衣装は公開用として `image-out/public/costumes/` と `costumes.json` の `publicImages` に出ます。個人用に戻した画像だけ `src/data/private/costumes.images.json` と `image-out/private/` に出ます。

```bash
npm run images:costumes:notion -- --dry-run
npm run images:costumes:notion
# 変換済み WebP を R2 へ差分アップロードする場合
RCLONE_PRIVATE_REMOTE="r2:okoge-private" npm run images:costumes:notion -- --upload
```

途中で止めても `image-out/state.costumes.notion-assets.json` を見て続きから変換します。`--limit` は変換の試し打ち用で、索引は書き換えません。

### 楽曲(`/songs/`)・アルバム(`/albums/`)・楽曲クリエイター(`/music-creators/`)

Notion の楽曲DB(868曲)・アルバムDB(206枚)・楽曲クリエイターDB(213名)を CSV から取り込んだページです。キャラクター・ユニット・シリーズ名と結合し、作詞・作曲・編曲のクレジットから相互に辿れます。**歌詞とジャケットは著作権のため個人用**で、公開サイトには出しません(歌詞は公開JSON・HTML・ビルド成果物に含めず、ジャケットは R2 個人用バケット)。公開側は視聴動画・通販のリンクをサムネイル代わりに表示します。列の扱い・ID復元・判定ルール・YouTube サムネイルの扱いは [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / シリーズ・ユニット・キャラクターの絞り込み / ソロ曲のみ・リンクありのみ / 並び順 / 段階的読み込み / 条件のURL共有 / アルバム・クリエイター(担当別)からの絞り込み(`?album=` `?creator=`) / キャラクター・ユニット詳細からのリンク。

```bash
npm run import:music -- --songs-csv <楽曲DB.csv> --albums-csv <アルバムDB.csv> --creators-csv <クリエイターDB.csv>
npm run images:albums -- --src "<…/SideMアルバムDB>" --dry-run   # ジャケットの照合結果だけ確認 (外した --dry-run で WebP 化 → 出力先/private)
rclone copy "${IMAGE_OUT_DIR:-image-out}/private/" r2:okoge-private/ --progress   # 個人用バケットへ
npm run import:lyrics -- --file <歌詞のjson|csv|フォルダ> --dry-run   # 個人用の歌詞 (src/data/private/lyrics.json)
```

**ジャケット**: フォルダ名(アルバム名)を主キーに、NFC/NFD・全角半角・記号・空白を正規化して照合します(画像のファイル名は使いません)。複数枚あれば最大サイズを採用し、照合できないフォルダ・ジャケットのないアルバムはレポートに出ます。個人用ビルド(`PUBLIC_R2_PRIVATE_BASE_URL` あり)だけがジャケットと歌詞を表示します。

**視聴・購入リンク**: `src/data/music-links.json` に曲ID/アルバムID → `{ "video": "https://…", "shop": "https://…" }` を書いて `npm run import:music` を再実行すると、YouTube の場合は動画IDのサムネイルを参照表示(コピーはしません。`PUBLIC_MUSIC_VIDEO_THUMBNAILS=false` でリンクカードに切替)、その他はリンクカードになります。

### 語録まとめ(`/quotes/`)

Notion の公開データベース(既定: `https://okoge-p.notion.site/181b0b837a5b80cf8226d12b8755bec2?v=339b0b837a5b80e09ab3000c03e94f41`)を、静的ファイルとして取り込んで表示します。実行時に Notion へは接続しません(署名付き画像URLの期限切れ対策として、画像もリポジトリ内に保存します)。

**機能**: 頭文字インデックス(五十音の行→行内の文字、英数)/ カテゴリ(複数選択)/ 関連キャラクター(複数選択)/ 初出年 / キーワード検索(ひらがな・カタカナ・全角半角・大文字小文字の差を吸収、スペース区切りAND、本文を含めるか切替)/ 並び順(新着・五十音・初出)/ 20件ごとの段階的読み込み / 条件のURL共有(`?q=…&index=さ&category=…&character=…&year=…&sort=…&page=2`)/ 詳細ページ(`/quotes/<id>/`)。

**更新手順**(Notion を編集したあと):

```bash
# 要: Node 22 以上と ffmpeg / ffprobe (画像の webp 化・GIF の mp4 化に使用)
npm run import:quotes                    # または: node scripts/import-notion-quotes.mjs [URL]
git diff --stat                          # src/data/quotes*.json, quotes-body/*.html, public/images/quotes/ の差分を確認
npm run build                            # ビルドが通ることを確認
git add -A && git commit -m "語録まとめを更新" && git push
```

- 取り込み済みの画像は再利用されるため、2回目以降は差分だけが取得されます。画像を取り直す場合は `--force-images`、画像を扱わず文章だけ確認したい場合は `--no-images`、編集中(下書き)の行も含める場合は `--include-drafts`。
- Notion のビュー「新着順」と同じく、「編集中」にチェックのある行と「追加日」が空の行は取り込みません。
- 画像は長辺1280px・webp(q76)、GIF は mp4(長辺720px)に変換します。
- 出力: `src/data/quotes.json`(一覧用の配列。GAS 用の形と同じ)、`src/data/quotes.meta.json`(DB名・説明・カテゴリ色・キャラクターアイコン)、`src/data/quotes-body/<id>.html`(解説本文。詳細ページ生成時のみ使用)。
- **Tina 管理の語録**: `src/content/quotes/*.mdx`。同じ `id` があれば MDX が JSON+HTML より優先。新規追加は Tina から行う（手順は「TinaCMS の試作」節）。

**カバー／共有画像** (`cover` / `ogImage`):

| フィールド | 用途 | 推奨サイズ | パス |
| --- | --- | --- | --- |
| `cover` | 一覧サムネ・リンクカード | ソース 1200×675 (16:9)。タイトル下に 16:9 フルブリード（余白ゼロ）で `object-cover`。**記事詳細上部には表示しない** | `/images/quotes/….webp` または絶対 URL |
| `ogImage` | X / OGP 共有 (`summary_large_image`)。未指定時は `cover` を流用 | 1200×630 (≈1.91:1) | 同上 |

- Notion 列「カバー」「OGP画像」（または URL 列「カバーURL」「OGP画像URL」）があれば取り込み時に優先。無ければ本文の**最初の静止画**を `cover`（一覧・リンクカード・OGP）のデフォルトにする。明示指定があればそちら優先。
- 仕様コメント: `src/lib/quote-cover.ts`。**エリア別プレビュー**: `/quotes/cover-preview/`（ナビ非掲載。`npm run dev` 後に開く）。
- 本文リンクカード（サイト内 `.nb-archive-card` / 外部 Notion bookmark 風 `.nb-ext-card`）: `docs/quote-link-cards.md`。

**GAS / スプレッドシートに切り替える場合**: `PUBLIC_GAS_QUOTES_API_URL` を設定すると、一覧はそのAPI(`src/lib/quotes.ts` の `normalizeQuotes` が受け付ける形)から取得し、失敗時は同梱の `quotes.json` を表示します。詳細ページのURLもビルド時にAPIから生成します。本文HTML(`quotes-body`)は今のところ同梱ファイルのみなので、GAS側に本文を載せる対応(例: `bodyHtml` 列)は未実装です。`cover` / `ogImage` 列を API レスポンスに含めれば一覧・詳細・OGP に反映されます。

```jsonc
// 語録まとめ (配列列は JSON 配列 / カンマ区切り文字列どちらでも可)
{ "id": "e600fd9d3e5b", "title": "全部買うか", "reading": "ぜんぶかうか", "categories": ["パッション語録"],
  "characters": ["九十九 一希"], "summary": "…", "aliases": "", "source": "", "firstAppearance": "2016-06-30",
  "addedAt": "2026-04-24", "updatedAt": "2026-04-24", "related": [{ "id": "…", "title": "…" }],
  "links": [{ "title": "…", "url": "https://…", "date": "2023-10-28" }], "hasBody": false, "searchText": "",
  "cover": "/images/quotes/xxxx.webp", "ogImage": "/images/quotes/xxxx-og.webp" }
```

**第三者コンテンツ**: 本文にはゲーム・アニメ・公式サイトのスクリーンショット、公式キャラクターアイコン、X(旧Twitter)投稿・YouTube 動画へのリンク/埋め込み、キャスト発言の引用が含まれます。権利は各権利者に帰属します。公開範囲は運用者が判断してください。

### ブログ記事の装飾(`src/styles/global.css`)

| 見た目 | 書き方 |
| --- | --- |
| 画像キャプション(中央寄せ・控えめ) | 画像の直後の行を `*斜体*` にする。または `<figure><img><figcaption>` |
| 蛍光ペン風マーカー | `<mark>強調したい文</mark>` |
| 引用ボックス | `> 引用` |
| 作者の補足メモ枠 | `<div class="author-note">` と `</div>` の間を空行で挟んで本文を書く |
| ネタバレ防止の折りたたみ | `<details><summary>見出し</summary>` … `</details>` |

実例は `src/content/blog/markdown-style-guide.mdx` を参照してください。

## ブログの投稿(Pages CMS)

1. [Pages CMS](https://app.pagescms.org) に GitHub でログインし、このリポジトリを追加します。
2. 「ブログ記事」から作成・編集します(太字・見出し・リスト・引用・画像挿入に対応)。画像は `public/images/blog/` に保存され、記事中では `/images/blog/…` で参照されます。
3. 保存するとコミットが作られ、GitHub Actions で自動的に公開されます。

`.pages.yml` は `.md` 記事を対象にしています(`.mdx` は直接編集してください)。

## TinaCMS の試作(ローカル編集)

本番 (TinaCloud + Cloudflare Pages) の接続は、下の「[本番セットアップ](#本番セットアップ-tinacloud--cloudflare-pages)」を参照してください。ここはローカルで編集画面を試す手順です。

1. `.env` に `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` / `PUBLIC_R2_BASE_URL` を設定します(値はコミットしない)。画像アップロードを試さないだけなら、この手順はスキップして 2 へ進んで構いません。
2. `npm run tina:dev` を実行します。未起動ならサーバを起動し、起動済みならその管理画面を開きます。
3. 左メニューから編集対象を選びます。
   - **パッション語録** … `src/content/quotes/*.mdx`。カバー / OGP・カテゴリ・関連リンクと、本文のリンクカードを編集できます。サンプルは `tina-sample-quote`（`/quotes/tina-sample-quote/`）。
   - **ブログ記事 / note (Tina 用 / MDX)** … `src/content/blog/tina/*.mdx`。目次は `toc`。
   - **新着・更新履歴** … `src/data/updates/`（作成・削除は不可、項目の編集のみ。記事下書きとは別）。
4. 本文の独自ブロックはスラッシュメニューには出ません。ツールバー右端の **Embed** から挿入し、カードをクリック(または `…` → **Edit**)して入力します。
   - 共通: `Figure` / `ImageRow` / `Details` / `Big` / `ExtLinkCard`(外部リンクカード・キャプション可) / `ArchiveLinkCard`(サイト内カード)
   - 見出しは H1〜H4（`tina/config.ts` の `overrides.headingLevels`）。ブログの目次 (`toc`) は H2〜H3 のみ。
   - 画像の差し替え: ① プレビューをクリックして Media Manager から選び直す、② プレビューへファイルをドロップ、③ ゴミ箱で外して再選択。
5. 画像は `/api/s3/*`(`tina/media/s3-route.ts`)経由で R2 にアップロードされます。このルートは `npm run tina:dev` のときだけ有効で、静的ビルドには含まれません(本番は `functions/api/s3/[[media]].ts`)。

### 下書きと専用プレビュー（語録・ブログ / note 共通）

| 操作 | 語録 | ブログ / note |
| --- | --- | --- |
| 新規の既定 | 下書き ON | 下書き ON |
| 専用プレビュー | `/quotes/preview/<id>/` | `/blog/preview/<Astro id>/`（Tina MDX は `tina/<ファイル名>`） |
| 公開 URL | `/quotes/<id>/` | `/blog/<Astro id>/` |
| 下書き中 | 一覧・公開 URL・新着に出ない（`noindex`） | 同左 |
| サンプル下書き | `/quotes/preview/tina-draft-demo/` | `/blog/preview/tina/tina-draft-demo/` |

Tina のプレビュー導線（`ui.router`）も上の専用プレビュー URL を指します。確認できたら **下書きを OFF** にして Save。

### パッション語録を Tina で追加・編集する

1. `npm run tina:dev`（起動済みなら、その管理画面を開いて終わります）
2. 「パッション語録」→ **Create New**（または既存の `Tina語録サンプル` を開く）
3. ファイル名が URL の id になります（`/quotes/<ファイル名>/`）。英数字タイトルならそこから、そうでなければ 12 桁 hex が付きます。既存語録を移すときはファイル名を JSON の id に合わせてください。
4. カバー / OGP・本文を書き、**プレビュー**で確認 → 下書き OFF で公開。
5. ストーリーDBへ繋ぐときは **関連ストーリー**。本文中なら Embed → サイト内リンクカード。外部URLは関連リンク。

**既存の Notion 由来語録** (`src/data/quotes.json` + `quotes-body/*.html`) はそのまま動きます。同じファイル名 (= id) の MDX を公開（下書き OFF）すると MDX が優先されます。メタのひな形だけ作る場合:

```bash
node scripts/scaffold-quote-mdx.mjs <id>   # draft: true で src/content/quotes/<id>.mdx を生成
```

「既存ブログ記事 (.md)」は原則閲覧確認用です。Tina で保存すると `pubDate` の形式と箇条書き記号が書き換わるため、本文の安易な保存は避けてください（下書きトグルとプレビュー導線は語録・Tina MDX と同様に使えます）。

### R2 接続確認

実際の R2 に接続できるか、手元の `.env` を使って確認します。**クラウド環境には資格情報が無いため、手元で実行してください。**

```bash
npm run r2:check
# 確認する Origin を足す場合 (既定は http://localhost:4321 と SITE_URL、未設定なら https://passion.okoge-log.com)
npm run r2:check -- --origin https://blog.example.com
```

`.env` の `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` / `PUBLIC_R2_BASE_URL` を読み込み、次の順に確認して日本語で結果を表示します(資格情報の値は表示しません。すべて OK なら終了コード 0、失敗があれば 1)。

| 確認 | 内容 | 失敗時の主な原因 |
|---|---|---|
| a | 環境変数が揃っているか(名前だけ表示) | `.env` の未設定・`R2_ACCOUNT_ID` が 32 桁の 16 進数でない |
| b | バケット一覧取得(ListObjectsV2) | 資格情報・トークン権限・`R2_BUCKET` の誤り |
| c | テストオブジェクトを PUT → `PUBLIC_R2_BASE_URL` 経由で GET | 公開アクセス未有効・`PUBLIC_R2_BASE_URL` が別バケット |
| d | テストオブジェクト(`_r2-check/…`)の削除 | トークンに削除権限が無い |
| e | CORS: 署名付き PUT のプリフライト(OPTIONS) | バケットの CORS 未設定・Origin / PUT / Content-Type が許可されていない |

e は、ブラウザ(Tina の管理画面)が署名付き URL へ直接 PUT するときの条件を確認します。署名付き URL の宛先は R2 の S3 エンドポイント(`https://<アカウントID>.r2.cloudflarestorage.com/<バケット>/…`)なので、公開 URL(`r2.dev` など)ではなく**バケットの CORS ポリシー**が対象です。`Access-Control-Allow-Origin` が Origin と一致し、`Access-Control-Allow-Methods` に `PUT`、`Access-Control-Allow-Headers` に `Content-Type`(または `*`)が含まれれば OK です。

#### CORS の設定手順

1. Cloudflare ダッシュボード → **R2** → 対象バケット → **設定(Settings)** → **CORS ポリシー** → **追加**。
2. 次の JSON を貼り付けて保存します(`AllowedOrigins` は管理画面を開く Origin。開発は `http://localhost:4321`、本番はサイトのドメインに置き換える)。

```json
[
  {
    "AllowedOrigins": ["http://localhost:4321", "https://passion.okoge-log.com", "https://okoge-log.github.io"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

3. 反映まで数十秒かかることがあります。`npm run r2:check` を再実行して e が OK になることを確認します。

メモ: Tina の画像アップロード(`next-tinacms-s3`)がブラウザから送るのは `Content-Type` ヘッダだけなので、`AllowedHeaders` は `Content-Type` で足ります。ダッシュボードの入力形式(上の配列)や、S3 API / wrangler で設定する場合の形式(`{"CORSRules": [...]}`)は、実際の R2 では未確認です。ダッシュボードの案内に合わせてください。

## 本番セットアップ (TinaCloud + Cloudflare Pages)

編集者 1 人の想定で、TinaCloud の無料プランを使います。記事は GitHub 上の Markdown / MDX、画像は R2 に保存します。ブラウザや手元で行う手順は次のとおりです(値はコミットしない。ここには項目名だけを書きます)。

### 全体の構成

| 役割 | どこで動くか |
|---|---|
| 編集画面 `/admin` | `npm run build:cf` が `public/admin` に静的 SPA を生成し、サイトと一緒に配信 |
| 記事の読み書き | TinaCloud が、連携した GitHub リポジトリの `dev` を読み書き(保存すると `dev` にコミットされる) |
| 画像のアップロード | 編集画面 → 同じオリジンの `/api/s3/*` (Cloudflare Pages Functions: `functions/api/s3/[[media]].ts`) → R2 |
| 画像 API の認可 | TinaCloud のログイン済みユーザーのトークンだけ許可 (`tina/media/tinacloud-auth.ts`)。トークン無し・不正・Client ID 未設定は 401 |

編集画面と `/api/s3/*` は同じオリジンから配信する必要があります(管理画面は相対パスで呼びます)。そのため、**編集に使うのは Cloudflare Pages 側のドメイン**です。既存の GitHub Pages のデプロイ(`.github/workflows/deploy.yml`、`npm run build`)は変更しておらず、そちらには `/admin` の本番接続も `/api/s3/*` もありません。

### 1. TinaCloud(ブラウザ)

1. [app.tina.io](https://app.tina.io) にアカウントを作成してログインします(GitHub でのログインが簡単です)。
2. **Create project** で、GitHub の連携を許可し、このリポジトリと `dev` ブランチを選びます。
3. プロジェクトの **Overview** で **Client ID** を控えます。
4. **Tokens** タブで **Read Only Token** を作成して控えます(このトークンはビルド時だけ使います)。
5. **Configuration → Site URLs** に、編集画面を開くオリジンをすべて登録します(例: `http://localhost:4321` と Cloudflare Pages のドメイン。公式ドキュメントでワイルドカードの記載あり)。登録していないオリジンではログインできません。
6. `tina/tina-lock.json` は**コミットして `dev` に push 済みであること**が必要です(TinaCloud が GitHub 上のスキーマを参照するため)(スキーマを変えたときは `npm run tina:dev` か `npx tinacms build` が更新するので、再コミットしてください)。

### 2. Cloudflare Pages(ブラウザ)

Cloudflare ダッシュボード → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** でこのリポジトリを選び、次を設定します。

- **ビルドコマンド**: `npm run build:cf`(`scripts/tina-cf-build.mjs` → `astro build`。production は TinaCloud 照合、プレビュー枝は `--skip-cloud-checks`)
- **ビルド出力ディレクトリ**: `dist`
- **Node バージョン**: ビルドに Node 22 以上が必要なので、環境変数 `NODE_VERSION` で指定します。
- **Settings → Variables and Secrets** に次の項目を登録します(ビルドと Functions の両方で使うため、Production(必要ならプレビューも)に登録)。値を書くのは Cloudflare の画面だけです。

| 項目名 | 用途 | 秘匿 |
|---|---|---|
| `NEXT_PUBLIC_TINA_CLIENT_ID` | TinaCloud の Client ID。管理画面に埋め込まれ、画像 API の認可にも使う | 公開可 |
| `TINA_TOKEN` | TinaCloud の Read Only Token。ビルド時だけ使う | Secret |
| `NEXT_PUBLIC_TINA_BRANCH` | Tina が読み書きするブランチ。未設定なら `dev` | 公開可 |
| `WORK_SITE_PASSWORD` | `/admin` と `/manage` のパスワード。ユーザー名は `work` | Secret |
| `ADMIN_GITHUB_TOKEN` | `/manage` が `dev` のメンテナンス設定と、`production` へのデータ反映、公開ビルドの開始に使うトークン。Contents の読み書きと Actions の実行 | Secret |
| `R2_ACCOUNT_ID` / `R2_BUCKET` | 画像 API (Functions) が R2 に接続する | 公開可 |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | 同上 | Secret |
| `PUBLIC_R2_BASE_URL` | アップロードした画像の公開 URL の接頭辞(ビルドにも使用) | 公開可 |
| `SITE_URL` | サイトの URL。未設定だと `https://passion.okoge-log.com` になるため、Cloudflare のドメインで公開するときに設定(`BASE_PATH` は未設定のまま) | 公開可 |
| `NODE_VERSION` | Node 22 以上(例: `22`) | 公開可 |

- **Settings → Functions → Compatibility flags** に `nodejs_compat` を **Production と Preview の両方**で追加します。これが無いと画像 API が起動しません(AWS SDK が `node:` モジュールを使うため。`wrangler pages dev` で、無しだと起動失敗・有りだと動作を確認)。
- リポジトリには `wrangler.toml` / `wrangler.jsonc` を置いていません。置くとダッシュボードの設定よりファイルが優先されるためです。

### 3. R2 の CORS(ブラウザと手元)

管理画面は署名付き URL へブラウザから直接 PUT するので、バケットの CORS に**Cloudflare Pages のドメイン**も必要です。「R2 接続確認 → CORS の設定手順」の JSON の `AllowedOrigins` に、本番のオリジン(`https://<プロジェクト名>.pages.dev` や独自ドメイン)を追加し、手元で確認します。

```bash
npm run r2:check -- --origin https://<Cloudflare Pages のドメイン>
```

### 4. 初回のビルドと動作確認

1. `tina/tina-lock.json` を含めて `dev` に push します(TinaCloud の索引化を待ってから 2 へ)。
2. Cloudflare Pages でデプロイします。ビルド中の `tinacms build` が TinaCloud にスキーマを照合するため、TinaCloud 側のプロジェクト・索引が未完了だと失敗します(ログに表示されます)。
3. `https://<Cloudflare Pages のドメイン>/admin/index.html` を開き、TinaCloud でログインします。記事の編集と、画像のアップロード・一覧・削除ができることを確認します。
4. 画像 API は、ログイン無しの場合は 401 を返します: `curl -i https://<ドメイン>/api/s3/media`

### ローカルでのビルド確認

`.env` に `NEXT_PUBLIC_TINA_CLIENT_ID` / `TINA_TOKEN` を入れて `npm run build:cf` を実行すると、本番と同じ手順(TinaCloud との照合を含む)を試せます。TinaCloud と接続せずに管理画面だけ生成するときは `npx tinacms build --skip-cloud-checks` を使います。ローカルで編集する場合は、従来どおり `npm run tina:dev`(ローカルモード。TinaCloud 不要)です。

### 公式ドキュメントで確認できなかった点

実際の TinaCloud / Cloudflare のアカウントでは検証していません。次の点は、公開されている公式ドキュメントとローカルの検証(`wrangler pages dev` + S3 互換モック)の範囲です。

- Tina の公式ドキュメントは Astro の本番を Cloudflare **Workers** で説明しており、**Pages Functions でのメディアハンドラーの記載はありません**。ここでの構成は Cloudflare 側のドキュメントと実機に近いローカル検証に基づく推定です。
- Pages のダッシュボードの変数が `context.env` として Functions に渡ること、`nodejs_compat` のダッシュボード設定の画面名は、実環境では未確認です。
- 認可は `@tinacms/auth` の `isAuthorized`(公式のメディアハンドラー例と同じ仕組み)を使い、`verified` の確認に加えて `enabled: false` の拒否を独自に足しています。有効なトークンでの成功は実アカウントでは未確認です。
- 無料プランの制限(ユーザー数・プロジェクト数)は、料金ページで最新を確認してください。
- 作業ブランチは `dev` です。Cloudflare Pages は管理サーバなので、`functions/_middleware.ts` がどのブランチも Basic 認証（Secret `WORK_SITE_PASSWORD`、ユーザー名 `work`）で閉じ、未設定なら 403 にします。Tina が読み書きするブランチは `NEXT_PUBLIC_TINA_BRANCH` (未設定なら `dev`) です。

## 作業用と本番

公開サイトに作業中の内容を出さないための分け方です。

| | 作業 | 本番 |
| --- | --- | --- |
| ブランチ | `dev` | `production` |
| 見る場所 | 手元の `npm run dev`（画面上部に「作業用環境です」）。外部からは `https://work.okoge-log.com` | `https://passion.okoge-log.com`（Cloudflare Worker）。メンテナンス中は未認証にメンテナンス画面、ユーザー名 `work` で中身 |
| GitHub Pages | 更新しない | `production` の再ビルドで更新。メンテナンス中は認証できないので画面だけ |
| 下書きプレビュー | `/quotes/preview/`・`/blog/preview/`・`/quotes/cover-preview/` を生成 | これらのパスはビルドに含めない |
| データ同期の PR | 含まない | スプレッドシート同期と漫画×X は `production` へ PR する |

画面の変更を公開するときは、出してよい状態の `dev` を `production` にマージして push します。データだけを出すときは、作業環境の `/manage` から「作業データを本番へ反映」します。`dev` へ push しただけでは公開サイトは変わりません。

### メンテナンス

`src/data/maintenance.json` の `enabled` が `true` のとき、`https://passion.okoge-log.com` は未認証の閲覧者にメンテナンス画面を出します。作業者は同じユーザー名 `work` と `WORK_SITE_PASSWORD` で中身を見られます。入口は `/__staff` で、メンテナンス画面には出しません。手元の確認は従来どおり `npm run dev` です。GitHub Pages 側は認証を実行できないので、メンテナンス中は画面だけを置きます。

スマホからは、サーバーを起動せずに [Deploy to GitHub Pages](https://github.com/okoge-log/okoge-log.github.io/actions/workflows/deploy.yml) の **Run workflow** で「メンテナンスにする」または「公開する」を選びます。選んだ値は `src/data/maintenance.json` に残り、公開サイトを作り直します。OFF にしても出るのは `production` の内容で、`dev` の作業中ページは出ません。

手元の Tina で見出しや本文も変えるときは `npm run tina:dev` です。起動済みなら管理画面を開くだけで、拡張子 `.json` は URL に付けません。メンテナンスは `#/collections/edit/maintenance/maintenance` です。保存すると `dev` のファイルが `production` に載ります。`npm run dev` は、ON のときも中身を表示します。

| 方法 | 操作 | 毎日の再ビルド |
| --- | --- | --- |
| スマホ / GitHub | Actions の Deploy to GitHub Pages を手動実行し、「メンテナンスにする」または「公開する」 | 保存されたファイルに従う |
| 管理画面 | Tina の「メンテナンス」で保存する | 保存されたファイルに従う |
| Actions の Variable `SITE_MAINTENANCE` | `on` または `off`。未設定ならファイルに従う | Variable に従う |
| 管理サーバ | 作業環境の `/manage`（ユーザー名 `work`）。メンテナンス保存と、作業データの本番反映 | 保存されたファイルに従う |

### 管理サーバ

編集とメンテナンスの操作は作業環境にまとめます。公開 URL は `https://passion.okoge-log.com` で、メンテナンス中の認証と中身の配信は本番 Worker が行います。

- 作業のアドレスは `https://work.okoge-log.com`。
- `/admin/index.html` が Tina。語録と記事の編集。
- `/manage` がメンテナンス。保存すると `dev` の `src/data/maintenance.json` だけが `production` に載り、公開サイトを作り直す。
- `/manage` の「作業データを本番へ反映」は、作業環境の JSON だけを `production` に載せます。画面のコードとメンテナンス設定は変えません。
- どちらも Basic 認証。ユーザー名 `work`、パスワードは Secret `WORK_SITE_PASSWORD`。未設定なら 403。本番 Worker も同じパスワードを使います。
- Secret `ADMIN_GITHUB_TOKEN` は、このリポジトリの Contents の読み書きと Actions の実行ができる Fine-grained PAT。`/manage` だけが使い、画面には出さない。
- 公開ビルドの Actions に Secret `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` があると、同じ実行で本番 Worker も更新します。

Cloudflare の接続手順は下の「本番セットアップ」です。トークンとパスワードを入れるまでは、スマホからは [Deploy to GitHub Pages](https://github.com/okoge-log/okoge-log.github.io/actions/workflows/deploy.yml) の **Run workflow** を使います。

作業環境は Basic 認証のうしろに置き、ユーザー名は `work`、パスワードは Secret `WORK_SITE_PASSWORD` です。未設定のときは 403 で中身を返しません。本番 URL は、メンテナンスが OFF なら認証なしで `production` のビルドを配信し、ON なら未認証にメンテナンス画面を出します。

リポジトリ自体が public のときは、ブランチ上のファイルは GitHub 上から読めます。隠せるのは公開サイトの表示です。ソースも外に出したくない場合は、作業用リポジトリを private にする必要があります。

## GitHub Pages への公開手順

1. このリポジトリを `okoge-log/okoge-log.github.io` として GitHub に push します。
2. GitHub の **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にします。
3. (任意)**Settings → Secrets and variables → Actions → Variables** に `PUBLIC_R2_BASE_URL` / `PUBLIC_GAS_CALLTABLE_API_URL` などを登録します(公開される値のため Secrets ではなく Variables を使います)。
4. (任意・スプレッドシート自動同期を使う場合) 同じ **Variables** に `SHEET_CSV_SERIES_URL` / `SHEET_CSV_STORIES_URL` / `SHEET_CSV_COSTUME_TYPES_URL` / `SHEET_CSV_COSTUMES_URL` を登録し、**Settings → Actions → General → Workflow permissions** で **Allow GitHub Actions to create and approve pull requests** を有効化します。`.github/workflows/sync-data.yml` が毎日 03:00 JST および手動実行でスプレッドシートを取り込み、差分がある時だけ PR を自動作成します（失敗時は `data-sync-failed` ラベルの Issue を自動起票）。詳細は [`docs/databases.md`](docs/databases.md) を参照してください。
5. いま公開されているコミットを `production` ブランチとして push します。作業は `dev` で進めます。`.github/workflows/deploy.yml` は `production` だけを `check:data`・ビルド・`verify:private` します。GitHub Pages へは、メンテナンス中なら画面だけ、公開中なら中身を出します。本番 Worker の更新には Cloudflare の Secret が必要です。`dev` への push ではデプロイしません。自動作成された同期 PR のマージ先も `production` です。定期実行の定義は、GitHub のデフォルトブランチ（いまは `main`）にあるこのファイルが使われます。
6. 独自ドメインやプロジェクトサイト(サブディレクトリ)で公開する場合は、Variables の `SITE_URL` / `BASE_PATH`(例: `/repo-name`)を設定してください。

> 注意: Markdown 内に直接書いた `/quotes/` のようなリンクは base を自動付与しません。サブディレクトリ公開時は base 付きで記述してください。
