# おこげログ (okoge-log.github.io)

二次創作・個人アーカイブ向けの Astro サイトです(広告なし・収益化機能なし)。
トップページを入口に、**データベース** / **呼称表** / **ブログ** を行き来できます。

- Astro 7 + TypeScript / Tailwind CSS v4 / MDX
- GitHub Pages へ GitHub Actions で自動デプロイ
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
├─ public/
│  ├─ db/                         サンプル画像(データベース用ダミー SVG)
│  └─ images/
│     ├─ blog/                    ブログ用画像(Pages CMS の保存先)
│     └─ quotes/                  語録まとめの画像(圧縮済み webp / mp4。取り込みスクリプトが生成)
└─ src/
   ├─ config/site.ts              サイト名・説明・API URL・画像ベースURL・ナビを一元管理
   ├─ content/blog/               ブログ記事 (.md / .mdx) ※サンプル2件
   ├─ content.config.ts           ブログのフロントマター定義
   ├─ data/                       サンプルJSON(データベース6件 / 呼称表6件)と語録まとめ
   │                              (quotes.json / quotes.meta.json / quotes-body/*.html)
   ├─ lib/                        画像URL解決・データ正規化・URLヘルパー
   ├─ scripts/                    データベース / 呼称表のクライアントサイドJS
   ├─ components/ layouts/        共通UI
   └─ pages/
      ├─ index.astro              トップ
      ├─ database.astro           データベース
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
| `PUBLIC_GAS_DB_API_URL` | データベース用 GAS 公開 Web API の URL。未設定時は `src/data/database.sample.json` |
| `PUBLIC_GAS_CALLTABLE_API_URL` | 呼称表用 GAS 公開 Web API の URL。未設定時は `src/data/call-table.sample.json` |
| `PUBLIC_GAS_QUOTES_API_URL` | 語録まとめ用 GAS 公開 Web API の URL。未設定時は `src/data/quotes.json`(Notion から取り込んだ静的データ) |
| `PUBLIC_GAS_CHARACTERS_API_URL` / `PUBLIC_GAS_UNITS_API_URL` | キャラクターDB・ユニットDB用 GAS 公開 Web API の URL。未設定時は `src/data/characters.json` / `units.json`(Notion から取り込んだ静的データ) |
| `PUBLIC_GAS_STORIES_API_URL` / `PUBLIC_GAS_SERIES_API_URL` | ストーリーDB・シリーズDB用 GAS 公開 Web API の URL。未設定時は `src/data/stories.json` / `series.json`(Notion から取り込んだ静的データ) |
| `PUBLIC_SITE_TITLE` / `PUBLIC_SITE_DESCRIPTION` | サイト名・説明文(未設定時は `src/config/site.ts` の既定値) |
| `SITE_URL` / `BASE_PATH` | ビルド時の `site` / `base`。既定は `https://okoge-log.github.io` と `/` |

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

// 呼称表
{ "caller": "ユウ", "target": "ミオ", "callName": "ミオ", "firstPerson": "俺", "note": "幼なじみ" } // firstPerson, note は任意
```

## 各ページの機能

- **語録まとめ**(`/quotes/`): Notion の公開ページ「語録まとめ」を取り込んだ別ページ(ブログとは独立)。詳細は下の「語録まとめ」節。

- **データベース**: キーワード検索(タイトル・説明文)、カテゴリ・タグ絞り込み、並び替え、24件ごとのページネーション、画像の遅延読み込み、詳細モーダル(Esc・背景クリックで閉じる、フォーカストラップ付き)、関連ブログ記事へのリンク。検索条件は URL に反映されます。
- **ローカル画像の紐づけ**: 閲覧者自身のフォルダ(PC)または複数選択した画像(iPhone / Android)の**ファイル名(拡張子なし)がアイテムの `id` と一致**したとき、その画像を一時的に差し替えて表示します(例: `item_001.jpg` → `id: item_001`)。画像はサーバーへ送信されず、`URL.createObjectURL` によるブラウザのメモリ上だけで完結します。「紐づけ解除」で `revokeObjectURL` により破棄します。
- **呼称表**: 「呼ぶキャラ」「呼ばれるキャラ」フィルタ、キーワード検索、マトリクス(縦軸 = 呼ぶ側 / 横軸 = 呼ばれる側)とリストの切り替え。
- **ブログ**: `src/content/blog/` の Markdown / MDX。フロントマターは `title`, `pubDate`, `description`, `tags`, `thumbnail`(任意)。タグ別一覧、前後の記事ナビゲーションあり。
- **トップ**: データベース新着・ブログ最新記事のプレビュー。データベース新着は**ビルド時**に API(未設定ならサンプル)から取得するため、GitHub Actions は毎日再ビルドする設定にしています。

### キャラクター(`/characters/`)・ユニット(`/units/`)

Notion のキャラクターDB・ユニットDBを静的ファイルとして取り込み、一覧と詳細ページを分けて表示します。列の扱い(移植/無視)・データ構造・URL設計・検索設計は [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: 頭文字インデックス(五十音)/ 属性・ユニット・血液型(複数選択)/ 区分・誕生月 / キーワード検索 / 並び順(No・五十音・誕生日・年齢・身長)/ ページネーション / 条件のURL共有(`/characters/?attribute=フィジカル&unit=Jupiter&page=2`)/ 詳細ページ(`/characters/<No>/`、所属ユニット・関連する語録・呼称表への導線)/ ユニット詳細(`/units/<No>/`、メンバー一覧)。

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

Notion のストーリーDB(約3,300件)・シリーズDB(約850件)を静的ファイルとして取り込んだ別ページです。列の扱い・データ構造・URL設計・外部リンクの扱いは [`docs/databases.md`](docs/databases.md) を参照してください。

**機能**: キーワード検索 / 種別(個別エピソードの表示切替)・媒体・初出の年 / カテゴリ・有償無償・ユニット・キャラクター(複数選択。キャラは「全員が登場」)/ 並び順 / ページネーション / 条件のURL共有(`/stories/?character=天ヶ瀬 冬馬,御手洗 翔太&media=サイスタ`)/ ストーリー詳細(シリーズ・登場キャラ・外部リンク・同シリーズ・関連)/ シリーズ詳細(含まれるストーリー一覧)/ キャラクター詳細の「関連するストーリー」。

```bash
npm run import:stories     # 公開ビューから再取得 (ffmpeg 不要)
npm run check:links        # 外部リンクのドメイン別集計 (-- --check で到達確認)
npm run build
```

- 外部リンク(アソビストア アーカイブ・wikiwiki・YouTube など)は第三者サイトです。`rel="noopener noreferrer"` で別タブに開き、詳細ページに注記を出しています。リンク先の都合で閲覧できなくなる場合があります。
- `stories.json` / `series.json` はビルド時に `dist/data/` へ出力され、一覧ページを開いたときに実行時 fetch で読み込まれます(ページのJSには埋め込みません)。
- カテゴリごとの色は `src/data/category-colors.json`(`#rrggbb`)で設定できます。Pages CMS の「カテゴリの色」からも編集可能です。

**キャラクターのサムネイル**: `public/images/icons/` の公式アイコン(`01.webp`〜`54.webp`、`99.webp`)を `characters.json` の `thumbnail` として持ち、`src/lib/thumbnail.ts` 経由で各ページのキャラ表示に共通利用します。差し替えはファイルを置き換えて `npm run thumbnails`。

### 語録まとめ(`/quotes/`)

Notion の公開データベース(既定: `https://okoge-p.notion.site/181b0b837a5b80cf8226d12b8755bec2?v=339b0b837a5b80e09ab3000c03e94f41`)を、静的ファイルとして取り込んで表示します。実行時に Notion へは接続しません(署名付き画像URLの期限切れ対策として、画像もリポジトリ内に保存します)。

**機能**: 頭文字インデックス(五十音の行→行内の文字、英数)/ カテゴリ(複数選択)/ 関連キャラクター(複数選択)/ 初出年 / キーワード検索(ひらがな・カタカナ・全角半角・大文字小文字の差を吸収、スペース区切りAND、本文を含めるか切替)/ 並び順(新着・五十音・初出)/ 20件ごとのページネーション / 条件のURL共有(`?q=…&index=さ&category=…&character=…&year=…&sort=…&page=2`)/ 詳細ページ(`/quotes/<id>/`)。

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

**GAS / スプレッドシートに切り替える場合**: `PUBLIC_GAS_QUOTES_API_URL` を設定すると、一覧はそのAPI(`src/lib/quotes.ts` の `normalizeQuotes` が受け付ける形)から取得し、失敗時は同梱の `quotes.json` を表示します。詳細ページのURLもビルド時にAPIから生成します。本文HTML(`quotes-body`)は今のところ同梱ファイルのみなので、GAS側に本文を載せる対応(例: `bodyHtml` 列)は未実装です。

```jsonc
// 語録まとめ (配列列は JSON 配列 / カンマ区切り文字列どちらでも可)
{ "id": "e600fd9d3e5b", "title": "全部買うか", "reading": "ぜんぶかうか", "categories": ["パッション語録"],
  "characters": ["九十九 一希"], "summary": "…", "aliases": "", "source": "", "firstAppearance": "2016-06-30",
  "addedAt": "2026-04-24", "updatedAt": "2026-04-24", "related": [{ "id": "…", "title": "…" }],
  "links": [{ "title": "…", "url": "https://…", "date": "2023-10-28" }], "hasBody": false, "searchText": "" }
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

## GitHub Pages への公開手順

1. このリポジトリを `okoge-log/okoge-log.github.io` として GitHub に push します。
2. GitHub の **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にします。
3. (任意)**Settings → Secrets and variables → Actions → Variables** に `PUBLIC_R2_BASE_URL` / `PUBLIC_GAS_DB_API_URL` / `PUBLIC_GAS_CALLTABLE_API_URL` などを登録します(公開される値のため Secrets ではなく Variables を使います)。
4. `main` ブランチへ push すると `.github/workflows/deploy.yml` がビルドとデプロイを行い、`https://okoge-log.github.io/` で公開されます。
5. 独自ドメインやプロジェクトサイト(サブディレクトリ)で公開する場合は、Variables の `SITE_URL` / `BASE_PATH`(例: `/repo-name`)を設定してください。

> 注意: Markdown 内に直接書いた `/database/` のようなリンクは base を自動付与しません。サブディレクトリ公開時は base 付きで記述してください。
