# ブログ画像を Cloudflare R2 に置く (`npm run img`)

ブログの画像はリポジトリに入れず、Cloudflare R2 の**公開バケット**へアップロードします。記事に URL を貼るだけで公開でき、画像のためにサイトを再デプロイする必要はありません。

## 使い方

```bash
# 1 枚以上のファイルを指定 (長辺 1600px 以内の webp に変換してアップロード)
npm run img -- ~/Pictures/photo.jpg ~/Pictures/shot.png --alt "説明文"

# フォルダ直下の画像をまとめて (サブフォルダは対象外)
npm run img -- --dir ~/Pictures/blog-2026-12

# まず確認だけ (検証・保存キーの表示のみ。通信も認証情報も不要)
npm run img -- --dry-run ~/Pictures/photo.jpg
```

実行すると、記事に貼る Markdown が標準出力に出ます (macOS で `pbcopy` があればクリップボードにもコピー。`--no-clipboard` で無効)。進捗・警告は標準エラー出力です。

```markdown
![説明文](https://img.example.com/blog/2026/12/3fa9c1d2-photo.webp)
```

| オプション | 内容 |
| --- | --- |
| `--alt <文字列>` | 代替テキスト (既定は元のファイル名) |
| `--max-dim <px>` | 長辺の上限 (既定 1600)。拡大はしません |
| `--quality <1-100>` | WebP の品質 (既定 82) |
| `--date <yyyy-mm>` | 保存キーの年月 (既定はファイルの更新日時) |
| `--max-input-mb <MB>` | 入力ファイルの上限 (既定 20) |
| `--force` | 同じキーが R2 にあっても上書き |
| `--dry-run` / `--no-clipboard` | 上記のとおり |

### 仕様

- **保存キー**: `blog/<yyyy>/<mm>/<元ファイル内容の SHA-256 先頭8桁>-<スラッグ>.webp`。スラッグはファイル名を英数字とハイフンにしたもの (日本語のみの名前は `image`)。同じファイルなら何度実行しても同じキーになり、R2 に既にあれば変換もアップロードもしません (冪等)。年月はファイルの更新日時なので、月をまたいで再実行しても変わりません。同じ内容でもファイル名を変えると別キーになります。
- **変換**: jpg / png / webp は長辺 1600px 以内の webp にします。変換ツールは **ffmpeg (libwebp) → cwebp → sharp** (導入済みの場合のみ) の順に自動選択。どれも無い場合はエラーになるので、`brew install ffmpeg` (または `brew install webp`) を入れてください。webp で長辺が上限内のものはそのままアップロードします。**gif / svg は変換しません** (svg はスクリプトを含むものを拒否)。
- **検証**: 拡張子 (jpg / jpeg / png / webp / gif / svg)、サイズ (既定 20MB)、中身と拡張子の一致、空ファイル、シンボリックリンクを確認します。`..` や制御文字を含むパスは拒否します。1 件でも不正なら**何もアップロードしません**。
- **配信ヘッダ**: キーが内容ハッシュなので `Cache-Control: public, max-age=31536000, immutable` を付けます。

## 記事への貼り方

- **本文**: 出力された `![alt](URL)` をそのまま Markdown に貼ります (`.md` / `.mdx` とも)。本文では完全な URL を使ってください (相対パスを書くと Astro がローカルファイルとして解決しようとしてビルドに失敗します)。
- **フロントマターの `thumbnail`**: URL のかわりに `blog/2026/12/3fa9c1d2-photo.webp` のような**キーだけ**でも指定できます。`resolveImageUrl` が `PUBLIC_R2_BASE_URL` と結合します (`src/lib/image.ts`)。公開 URL の基準を変えても記事側の修正は不要です。

## R2 の設定手順 (初回のみ)

1. **バケット作成**: Cloudflare ダッシュボード → R2 → 「バケットを作成」。既に画像用の公開バケット (例: `okoge-public`) があればそれを使えます (`blog/` 以下に保存されます)。**個人用バケットは使わないでください** (ブログは公開向けです)。
2. **公開方法** (どちらか):
   - **カスタムドメイン (推奨)**: バケットの「設定」→「カスタムドメイン」→ ドメインを接続 (例: `img.example.com`)。Cloudflare の CDN キャッシュが効き、本番向けです。
   - **r2.dev**: 「設定」→「パブリック開発 URL」を有効化。手軽ですがレート制限があり、Cloudflare は開発用途としています。
3. **公開 URL を環境変数へ**: `PUBLIC_R2_BASE_URL=https://img.example.com` (末尾スラッシュなし。GitHub Actions では Repository variables の `PUBLIC_R2_BASE_URL`)。サイトの全画像で共通の既存設定です。
4. **API トークン**: R2 の概要ページ → 「API」→「R2 API トークンを管理」→「API トークンを作成」。権限は **「オブジェクト読み取りと書き込み」**、対象は**このバケットだけ**に絞って作成します。表示される **Access Key ID** と **Secret Access Key** は**作成時の一度しか表示されません**。
5. **`.env` に書く**: `cp .env.example .env` のうえ、`R2_ACCOUNT_ID` (アカウント ID)、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET` (バケット名) を設定します。`.env` / `.env.local` は `.gitignore` 済みです。シェルの環境変数でも構いません。`PUBLIC_` を付けないでください (ブラウザ向けビルドに入ります)。
6. **CORS**: **`<img>` や Markdown の画像表示には不要**です。JavaScript から `fetch` や canvas で画像を読む場合だけ、バケットの CORS ポリシーでサイトのオリジン (`https://passion.okoge-log.com`) の `GET` を許可してください。アップロードは Node から行うため CORS は関係ありません。

## 認証情報の扱い

認証情報は環境変数 (または `.env`) からだけ読み、コード・ログ・エラーメッセージには出しません。`.env` をコミットしないでください。漏れたと思ったら Cloudflare でトークンを削除して作り直します。

## 実装メモ

- アップロードは R2 の S3 互換 API を直接呼びます (`scripts/lib/r2-client.mjs`。AWS SigV4 署名を `node:crypto` で実装し、依存パッケージは追加していません)。
- 変換は `scripts/lib/webp.mjs`、CLI 本体は `scripts/upload-images.mjs`、テストは `tests/images.test.mjs` (通信・変換ツール不要のモック中心) です。
