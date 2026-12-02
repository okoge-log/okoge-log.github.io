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
├─ astro.config.mjs               site / base を環境変数から設定
├─ public/
│  ├─ db/                         サンプル画像(データベース用ダミー SVG)
│  └─ images/blog/                ブログ用画像(Pages CMS の保存先)
└─ src/
   ├─ config/site.ts              サイト名・説明・API URL・画像ベースURL・ナビを一元管理
   ├─ content/blog/               ブログ記事 (.md / .mdx) ※サンプル2件
   ├─ content.config.ts           ブログのフロントマター定義
   ├─ data/                       サンプルJSON(データベース6件 / 呼称表6件)
   ├─ lib/                        画像URL解決・データ正規化・URLヘルパー
   ├─ scripts/                    データベース / 呼称表のクライアントサイドJS
   ├─ components/ layouts/        共通UI
   └─ pages/
      ├─ index.astro              トップ
      ├─ database.astro           データベース
      ├─ call-table.astro         呼称表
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

- **データベース**: キーワード検索(タイトル・説明文)、カテゴリ・タグ絞り込み、並び替え、24件ごとのページネーション、画像の遅延読み込み、詳細モーダル(Esc・背景クリックで閉じる、フォーカストラップ付き)、関連ブログ記事へのリンク。検索条件は URL に反映されます。
- **ローカル画像の紐づけ**: 閲覧者自身のフォルダ(PC)または複数選択した画像(iPhone / Android)の**ファイル名(拡張子なし)がアイテムの `id` と一致**したとき、その画像を一時的に差し替えて表示します(例: `item_001.jpg` → `id: item_001`)。画像はサーバーへ送信されず、`URL.createObjectURL` によるブラウザのメモリ上だけで完結します。「紐づけ解除」で `revokeObjectURL` により破棄します。
- **呼称表**: 「呼ぶキャラ」「呼ばれるキャラ」フィルタ、キーワード検索、マトリクス(縦軸 = 呼ぶ側 / 横軸 = 呼ばれる側)とリストの切り替え。
- **ブログ**: `src/content/blog/` の Markdown / MDX。フロントマターは `title`, `pubDate`, `description`, `tags`, `thumbnail`(任意)。タグ別一覧、前後の記事ナビゲーションあり。
- **トップ**: データベース新着・ブログ最新記事のプレビュー。データベース新着は**ビルド時**に API(未設定ならサンプル)から取得するため、GitHub Actions は毎日再ビルドする設定にしています。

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

## Notion 公開ページからの記事移植

`scripts/import-notion.mjs` を使って、公開済み Notion ページを `src/content/blog/<slug>.md` に変換し、画像をローカル (`public/images/blog/<slug>/`) へ WebP 圧縮保存できます(長辺最大 2000px、有効期限付き Notion 署名 URL を残さない仕様)。

```bash
# プリセット記事 (4件) を一括再取得・更新
node scripts/import-notion.mjs --preset

# 任意の公開 Notion 記事を個別に追加移植
node scripts/import-notion.mjs https://okoge-p.notion.site/<ページID> \
  --slug my-new-post \
  --date 2026-01-15 \
  --tags まとめ,SideM
```

- 変換元ページは Notion 側で「Web に公開」されている必要があります。
- 画像最適化 (`webp` 変換・リサイズ) には `ffmpeg` (`libwebp`) を使用します。`ffmpeg` が無い環境では元形式で保存されます。
- 非対応ブロック(X/Twitter の JS 埋め込み、インラインデータベース等)はリンクカードや `/blog/` 一覧リンクへ安全に置換されます。

## GitHub Pages への公開手順

1. このリポジトリを `okoge-log/okoge-log.github.io` として GitHub に push します。
2. GitHub の **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にします。
3. (任意)**Settings → Secrets and variables → Actions → Variables** に `PUBLIC_R2_BASE_URL` / `PUBLIC_GAS_DB_API_URL` / `PUBLIC_GAS_CALLTABLE_API_URL` などを登録します(公開される値のため Secrets ではなく Variables を使います)。
4. `main` ブランチへ push すると `.github/workflows/deploy.yml` がビルドとデプロイを行い、`https://okoge-log.github.io/` で公開されます。
5. 独自ドメインやプロジェクトサイト(サブディレクトリ)で公開する場合は、Variables の `SITE_URL` / `BASE_PATH`(例: `/repo-name`)を設定してください。

> 注意: Markdown 内に直接書いた `/database/` のようなリンクは base を自動付与しません。サブディレクトリ公開時は base 付きで記述してください。
