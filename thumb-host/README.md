# 呼称表サムネイル配信基盤 (`thumb-host/` — Cloudflare Workers 静的アセット)

呼称表（管理用 GAS アプリおよび公開サイト `/call-table/`）で参照するキャラクターサムネイルを **Cloudflare Workers の静的アセット**（`workers.dev`）から配信するための構成と手順です。

> **実画像と公開安全性について**
> - このリポジトリには設定ひな形と手順・スクリプトのみをコミットしています。**実サムネイル画像（`sidem/1.webp`〜`sidem/54.webp` 等）はこの公開リポジトリにコミットしません**（`thumb-host/public/thumbs/*` は `.gitignore` で除外済み、`npm run verify:private` でも公開リポジトリ・`dist/` への非混入を検査します）。
> - `workers.dev` の静的アセットはファイル一覧（ディレクトリリスティング）は出ませんが、**URL（パス）を知っていれば誰でもアクセス可能**です。権利関係上公開してよい画像のみを配置し、`public/robots.txt`（`Disallow: /`）で検索エンジンの収集を抑止します。将来的にアクセス制限（Cloudflare Access 等）を行う場合は独自ドメイン取得後に設定してください。

## ファイル構成

```text
thumb-host/
├─ wrangler.jsonc          # Workers 静的アセット設定 (assets.directory: "./public")
├─ README.md               # この手順書
└─ public/
   ├─ robots.txt           # 検索エンジンの収集を拒否 (User-agent: * / Disallow: /)
   ├─ _headers             # /thumbs/* の Cache-Control: public, max-age=86400
   └─ thumbs/
      ├─ README.md         # 実画像の配置先の説明 (これだけ git 管理)
      └─ <brand-slug>/     # ブランド別フォルダ (git 除外。例: sidem/1.webp〜54.webp)
```

## フォルダ規則・命名規則・仕様

実ファイルは **ブランド別フォルダ** に置きます: `thumb-host/public/thumbs/<brand-slug>/<No>.webp`（例: `thumbs/sidem/1.webp`）。配信ルート（`/thumbs/`）と `THUMB_BASE_URL` は従来どおりです。

| 項目 | ルール |
| --- | --- |
| 配置 | `thumb-host/public/thumbs/<brand-slug>/<No>.webp`（例: `thumbs/sidem/1.webp`）。**`thumbs/` 直下への配置は不可**（`thumbs:check` が不合格にします） |
| brand-slug | 英小文字・数字・ハイフンのみ（`^[a-z0-9][a-z0-9-]*$`）、**1 段のみ（ネスト不可）** |
| ファイル名 | `^[1-9]\d*\.webp$`（キャラクターシートの `No` と一致。ゼロ埋めなし。例: `1.webp` 〜 `54.webp`） |
| 形式・サイズ | WebP 形式、長辺 144〜200px 程度（1 ファイル 100KB 以下推奨） |
| スプレッドシート側 | `キャラクター` シートの `サムネイル（ファイル名）` 列には **フォルダを含む相対パス**（例: `sidem/1.webp`）を記載。先頭スラッシュは付けない |
| URL 組み立て | `THUMB_BASE_URL + "/" + 相対パス`（例: `https://idolmaster-thumbs.<subdomain>.workers.dev/thumbs/sidem/1.webp`）。`..` を含むパスや絶対 URL は GAS 側で無視されます |
| 画像差し替え時 | ブラウザ/CDN キャッシュ対策としてファイル名を変えるか、参照側 URL に `?v=2` 等のクエリを付与 |

### ブランド slug 対応表

| ブランド | brand-slug | 配置例 |
| --- | --- | --- |
| アイドルマスター SideM | `sidem` | `thumbs/sidem/1.webp` |
| アイドルマスター シンデレラガールズ | `cinderella` | `thumbs/cinderella/1.webp` |
| アイドルマスター ミリオンライブ！ | `million` | `thumbs/million/1.webp` |
| アイドルマスター シャイニーカラーズ | `shinycolors` | `thumbs/shinycolors/1.webp` |

- slug はスプレッドシートの「ブランド」シートの略称と一致している必要はありません（シートの `サムネイル（ファイル名）` 列にそのままパスを書くだけなので、対応表はこのドキュメントで管理します）。
- 利用者が **後から slug を追加できます**。上記の規則（英小文字・数字・ハイフン、1 段）を守る新しいフォルダ名（例: `xenoglossia`）で `--brand` を指定するだけで、コード変更は不要です。追加したら上の表にも追記してください。

## 手順（ユーザー作業）

### 1. サムネイル画像を配置・最適化して検証する
すでに `1.webp` 〜 `54.webp` を手元に用意している場合は、そのまま `thumb-host/public/thumbs/<brand-slug>/` へコピーするか、付属スクリプトでリサイズ・命名チェックまでまとめて実行できます。`--src` を使うときは **`--brand <slug>` が必須**です（未指定はエラー。`thumbs/` 直下への配置は許可されません）。

```bash
# 手元の画像フォルダ (例: ~/downloads/sidem-thumbs) から長辺 200px 以下の WebP へ変換し、
# thumb-host/public/thumbs/sidem/<No>.webp へ配置 (--brand 必須)
npm run thumbs:prepare -- --src ~/downloads/sidem-thumbs --brand sidem

# 既に WebP 化済みの画像をそのままコピーしたい場合
npm run thumbs:prepare -- --src ~/downloads/sidem-thumbs --brand sidem --copy-webp

# 命名規則 (<brand-slug>/<No>.webp)・サイズ・git 非追跡・設定ファイル (robots.txt / _headers / wrangler.jsonc) を検証
# --expect-max はブランド単位 (--brand 指定時はそのブランドのみ) で 1〜N の欠番を警告します
npm run thumbs:check -- --brand sidem --expect-max 54
```

別ブランドも同様に `--brand cinderella` のように slug を変えて配置します。`thumbs:check` は `thumbs/` 直下の WebP、不正なフォルダ名、フォルダ内のネスト、`<自然数>.webp` 以外のファイル名を不合格にします。画像が 1 枚も無い状態でも、設定ファイル（`robots.txt` / `wrangler.jsonc` など）と git 非追跡の検証は実行されます。

### 2. Cloudflare へログインしてデプロイする
初回のみ Cloudflare への認証 (`npx wrangler login`) が必要です。

```bash
cd thumb-host
npx wrangler login
cd ..

# 事前安全性チェックを通してから wrangler deploy を実行
npm run thumbs:deploy -- --brand sidem --expect-max 54
```

※ 直接デプロイする場合は `cd thumb-host && npx wrangler deploy` でも同じです。
※ Worker 名 `idolmaster-thumbs` がアカウント内で重複する場合は `thumb-host/wrangler.jsonc` の `name` を任意の英小文字＋ハイフン名に変更してください。

### 3. GAS のスクリプトプロパティへ URL を登録する
デプロイ完了時に表示される URL（例: `https://idolmaster-thumbs.<サブドメイン>.workers.dev`）に `/thumbs` を付け、以下へ登録します。

- **管理用 GAS (`gas/call-table-admin/`)**: GAS エディタ → プロジェクトの設定 → スクリプト プロパティ `THUMB_BASE_URL`
  - 例: `https://idolmaster-thumbs.<サブドメイン>.workers.dev/thumbs`（末尾スラッシュなし）
- **公開 API 用 GAS (`scripts/gas/call-table.gs`)**: 公開サイト `/call-table/` でも同じ公開サムネイルを表示したい場合のみ、同様に `THUMB_BASE_URL` を設定します（**公開不可な画像の場合は未設定のままにしてください**）。

### 4. 表示確認（最初の 1 枚チェック）
1. ブラウザで `https://idolmaster-thumbs.<サブドメイン>.workers.dev/thumbs/sidem/1.webp` が表示されること、および `/robots.txt` が `Disallow: /` を返すことを確認する。
2. 管理用 GAS の `/dev?page=search` を開き、iframe 内でサムネイル画像が 1 枚以上正しく表示されることを確認する（`<img>` 読み込みに CORS 設定は不要です）。

### 5. 将来、独自ドメインへ切り替える場合
1. Cloudflare ダッシュボードで対象 Worker にカスタムドメイン（例: `thumbs.example.com`）を紐づける。
2. GAS のスクリプトプロパティ `THUMB_BASE_URL` だけを `https://thumbs.example.com/thumbs` へ書き換える（スプレッドシートのデータ変更は不要）。
