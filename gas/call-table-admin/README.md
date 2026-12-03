# 個人管理用「呼称表」GAS アプリ (`gas/call-table-admin/`)

Google スプレッドシートの 4 シート構成（`キャラクター` / `ブランド` / `ユニット` / `呼称`）を読み書きする、**自分専用（`access: MYSELF`）**の呼称表管理 GAS ウェブアプリ（`clasp` プロジェクト）です。

> **公開/個人用の境界について**
> - このアプリは `Seed.gs` による「呼称」シートへの書き込み機能を持つため、必ず `src/appsscript.json` の `webapp.access` を `"MYSELF"`（自分のみ）のまま運用してください。
> - 公開サイト（`/call-table/`）へのデータ配信には、書き込み機能を持たない読み取り専用 JSON API (`scripts/gas/call-table.gs`) を別プロジェクトまたは別デプロイで使用します。
> - `.clasp.json`（実スクリプト ID）・移行用ワークブック・Notion CSV・実サムネイル画像はこのリポジトリにコミットしないでください（`.clasp.json` は `.gitignore` 済みです）。

## ファイル構成

```text
gas/call-table-admin/
├─ .clasp.json.example    # clasp 設定のひな形（コピーして .clasp.json を作成）
└─ src/
   ├─ appsscript.json     # V8 / Asia/Tokyo / spreadsheets スコープ / access: MYSELF
   ├─ Code.gs             # doGet(?page=index|search|seed)
   ├─ Common.gs           # スプレッドシート読み書き・列名定数・90KB 分割キャッシュ
   ├─ Characters.gs       # getCharacters(force)
   ├─ Masters.gs          # getMasters(force)
   ├─ Addressing.gs       # searchAddressing({ mainAll, mains, targetAll, targets })
   ├─ Seed.gs             # getSeedOptions() / previewSeed(cfg) / runSeed(cfg) (LockService + setValues 一括追記)
   ├─ index.html          # メニュー画面（ブランド別件数・キャッシュ更新）
   ├─ searchui.html       # 呼称表検索画面（年齢差・コピーボタン・備考ポップアップ・100行ページング・固定列/カード表示）
   └─ seedui.html         # 呼称レコード作成画面（一括/ピンポイント・プレビュー一致ガード）
```

## 初回セットアップ・デプロイ手順（ユーザー作業）

### 1. スプレッドシートを準備する
1. 手元の `migration_workbook.xlsx` を Google ドライブにアップロードし、Google スプレッドシートとして開く（または Google スプレッドシート形式に変換）。
2. シート名（`キャラクター` / `ブランド` / `ユニット` / `呼称`）と 1 行目の見出し名は変更しない。
3. ID 列（`ID` / `ブランドID` / `ユニットID` / `メインキャラID` / `対象キャラID`）と `カラーコード` 列の表示形式を「書式なしテキスト」にしておく。
4. スプレッドシート URL の `/d/<SPREADSHEET_ID>/edit` から `<SPREADSHEET_ID>` を控える。

### 2. `clasp` で GAS プロジェクトへ反映する
事前に [Google Apps Script の設定](https://script.google.com/home/usersettings) で「Google Apps Script API」をオンにしておきます。

```bash
npm i -g @google/clasp
cd gas/call-table-admin
clasp login

# ひな形をコピーし、scriptId をご自身の GAS プロジェクトのスクリプト ID に書き換える
cp .clasp.json.example .clasp.json

# （既存の GAS エディタに手編集がある場合は、先に別フォルダへ clasp pull して差分を確認）
clasp push
```

> 新規にスタンドアロン GAS プロジェクトを作る場合は、`clasp create --type standalone --title "呼称表 管理アプリ" --rootDir src` でも `.clasp.json` を作成できます。

### 3. スクリプトプロパティを設定する（GAS エディタで手入力）
`clasp` ではスクリプトプロパティを設定できないため、GAS エディタの **プロジェクトの設定 → スクリプト プロパティ** に次を登録します。

| プロパティ | 値 |
| --- | --- |
| `SPREADSHEET_ID` | 準備した Google スプレッドシートの ID |
| `THUMB_BASE_URL` | サムネイル画像の基準 URL（例: `https://idolmaster-thumbs.<subdomain>.workers.dev/thumbs`。末尾スラッシュなし） |

> スプレッドシート `キャラクター` シートの `サムネイル（ファイル名）` 列には、ブランド別フォルダを含む相対パス（例: `sidem/1.webp`、先頭スラッシュなし）を記載します。`THUMB_BASE_URL + "/" + 相対パス` で URL を組み立て、`..` を含むパス・絶対 URL は無視されます。配置規則と slug 対応表は [`thumb-host/README.md`](../../thumb-host/README.md) を参照してください。

※ 移行確認後、旧 Notion 版の `NOTION_TOKEN` や `DATABASE_ID_*` は削除して問題ありません。

### 4. 動作確認と本番デプロイ
1. GAS エディタの **デプロイ → テストデプロイ**（`/dev`）を開き、以下の 3 画面を確認する:
   - `?page=index`（キャラクター 534 / ブランド 8 / ユニット 33 件が表示されること）
   - `?page=search`（全員×全員 3,530 行、天ヶ瀬 冬馬×全員 64 行、天ヶ瀬 冬馬×山村 賢「山村さん」/「冬馬くん」・年齢差・コピーボタン・備考ポップアップ・サムネイル 1 枚表示）
   - `?page=seed`（プレビューのみ試して重複スキップが効くこと）
2. 問題なければ **デプロイ → デプロイを管理**（または `clasp deploy`）で **アクセスできるユーザー: 自分のみ** を確認したうえで新バージョンを `/exec` へ反映する。
