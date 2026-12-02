# データベース移植メモ (`docs/databases.md`)

Notion の各データベース(DB)をこのサイトのページへ移植するときの方針・列の扱い・設計をまとめます。
将来 DB を追加するときは、末尾の「移植対象DB一覧」に行を足し、同じ手順(列整理 → import スクリプト → 一覧/詳細ページ)で進めます。

## 共通方針

| 項目 | 方針 |
|---|---|
| 数式(formula)列 | **無視**。表示用に整形された文字列なので、素のプロパティから表示側 (`src/pages/**` / `src/lib/**`) で整形する |
| 他DBへのリレーション / ロールアップ | サイト側で連携表示できるよう正規化して持つ。結合キーは **名前**(キャラクター名・ユニット名)。詳細ページURL用のIDは Notion の `No` 列。ロールアップはリレーション先から再計算できるものだけ文字列で保持 |
| 取得元 | 公開ビューから Notion の非公開API(`notion.site/api/v3`)経由で取得 (`scripts/lib/notion-public.mjs`)。取得できない場合のみ CSV から生成する |
| 画像 | 署名付きURLは保存せず、ダウンロードして `ffmpeg` で webp に圧縮し `public/images/` に保存 (キャラクター・ユニットは小容量のためリポジトリ内) |
| リッチテキスト | リンクは `[ラベル](https://…)` 形式の文字列で保持し、`src/lib/rich-text.ts` の `richText()` が安全に描画する (http/https のみ・`rel="noopener noreferrer"`) |
| 一覧UI | 検索・頭文字(五十音)・属性などの絞り込み・並び替え・ページネーション・**URLクエリ共有** (`src/scripts/list-ui.ts` が共通部品) |
| データ切替 | `PUBLIC_GAS_*_API_URL` を設定すると GAS/スプレッドシート API から取得。未設定または失敗時は同梱 JSON (`src/data/*.json`) に自動フォールバック |
| 再実行 | `npm run import:<name>` で冪等に再生成できる (差分が出るのは Notion 側が更新されたときだけ) |

## キャラクターDB / ユニットDB

### 入出力

- 公開ビュー(キャラクター): <https://okoge-p.notion.site/d3036b62419e4e7fbca2381a0409eaa1?v=18cb0b837a5b802dae1d000cd1611cb1>
- 公開ビュー(ユニット): <https://okoge-p.notion.site/88449f59539443748a357556344db20d?v=38ef26bb457842a694c49fda8c6ee1d2>
- スクリプト: `npm run import:characters` (`scripts/import-notion-characters.mjs`)
  - 出力: `src/data/characters.json` / `src/data/units.json` / `src/data/characters.meta.json` (列の扱い・件数・取得日時・属性の色)
  - 画像: `public/images/characters/<No>.webp` (360px) / `public/images/characters/icons/<No>.webp` (128px) / `public/images/units/<No>.webp` (480px)
  - オプション: `--no-images` (JSONのみ更新) / `--force-images` (画像を再取得)
- 件数: キャラクター 55 (取得56件のうち、プレースホルダ行「100 Other」を除外)、ユニット 17

### データ構造と結合

- キャラクター: `id`(= No)、`name`、`reading`、プロフィール各項目、`units: string[]`(ユニット名)、`firstPerson` / `producerCallName`(呼称表ロールアップの再計算値)、`callTable.*RecordId`(呼称表DBのレコードID。呼称表DBを移植したときの結合キー)
- ユニット: `id`(= No)、`name`、`catchCopy`、`color`(タグの色)、`members: string[]`(キャラクター名)
- キャラクターの所属ユニット = 「ユニット詳細」リレーション ∪ 「ユニット」タグ。ユニットのメンバー = 「所属メンバー」リレーションのみ。
  マスコット等がタグだけでユニットに紐づく場合は「関連キャラクター」として詳細ページに表示し、`characters.meta.json` の `unitAssociates` に記録
- 区分: 属性あり=アイドル / 「315プロダクション」所属=関係者 / それ以外=マスコット・その他

### URL設計

| URL | 内容 |
|---|---|
| `/characters/` | 一覧 (`?q=&index=&kana=&attribute=&unit=&blood=&kind=&month=&sort=&page=`) |
| `/characters/<No>/` | 詳細 (プロフィール・所属ユニット・呼称・関連する語録・呼称表への導線) |
| `/units/` | 一覧 (`?q=&index=&kana=&sort=&page=`) |
| `/units/<No>/` | 詳細 (メンバー・関連キャラクター) |

連携: 語録詳細の関連キャラ → プロフィール / キャラ詳細 → 語録まとめ(`/quotes/?character=名前`)・呼称表(`/call-table/?caller=名前` / `?target=名前`)

### 検索・絞り込み設計

- キーワード: 名前・読み・ローマ字・コピー・自己紹介・CV・ユニット名・属性・趣味・好き嫌い・備考などを連結した文字列を正規化 (ひらがな/カタカナ・全角半角・大文字小文字を区別しない) して AND 検索
- 頭文字: 「読み」の先頭から五十音の行 → 行内の文字 (濁点・小書き文字は基本文字に統一)。件数付きで、該当なしのボタンは無効化
- 属性・ユニット・血液型: 複数選択 (OR)。ほかの条件を反映した件数を表示
- 区分・誕生月: セレクト。並び順: No / 五十音 / 誕生日 / 年齢 / 身長

### キャラクターDBの列

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 日本語・標準語以外の使用可能言語 | text | 移植 | `languages` |  | 26/56 |
| 敬語基本パターン | text | 移植 | `honorificPattern` |  | 3/56 |
| 趣味 | text | 移植 | `hobby` |  | 50/56 |
| 誕生日（月） | number | 移植 | `birthMonth` |  | 50/56 |
| 呼称表データ（一人称） | relation | 移植 | `callTable.firstPersonRecordId` | 呼称表DBへのリレーション。Notion レコードIDのみ保持 | 51/56 |
| 苦手な食べ物 | text | 移植 | `dislikesFood` |  | 15/56 |
| No | number | 移植 | `id / no` | キャラクターの通し番号。詳細ページURL (/characters/<No>/) と並び順に使用 | 56/56 |
| 苦手なこと・もの | text | 移植 | `dislikes` |  | 31/56 |
| サムネイル | file | 移植 | `image / icon` | ファイル。圧縮して public/images/characters/ に保存 (署名付きURLは保存しない) | 56/56 |
| 特技 | text | 移植 | `skill` |  | 50/56 |
| ユニットリーダー | checkbox | 移植 | `isUnitLeader` |  | 17/56 |
| 315プロ以外の所属先 | text | 移植 | `otherAffiliation` |  | 13/56 |
| その他パーソナル情報 | text | 移植 | `otherPersonal` |  | 14/56 |
| 血液型 | text | 移植 | `bloodType` |  | 50/56 |
| CV | text | 移植 | `cv` |  | 51/56 |
| 属性 | select | 移植 | `attribute` |  | 49/56 |
| 誕生日（日付） | number | 移植 | `birthDay` |  | 50/56 |
| 備考 | text | 移植 | `note` |  | 6/56 |
| 靴のサイズ(cm) | number | 移植 | `shoeSize` |  | 47/56 |
| 星座 | text | 移植 | `zodiac` |  | 50/56 |
| 好きなこと・もの | text | 移植 | `likes` |  | 33/56 |
| 体重(kg) | number | 移植 | `weight` |  | 50/56 |
| 学歴メモ | text | 移植 | `education` |  | 51/56 |
| 所持免許・資格等 | text | 移植 | `licenses` |  | 22/56 |
| BWH（スリーサイズ） | text | 移植 | `bwh` |  | 4/56 |
| ユニット詳細 | relation | 移植 | `units` | ユニットDBへのリレーション。ユニット名の配列に正規化 (結合キー=ユニット名) | 52/56 |
| 年齢 | number | 移植 | `age` |  | 48/56 |
| 好きな食べ物 | text | 移植 | `likesFood` |  | 31/56 |
| 身長(cm) | number | 移植 | `height` |  | 50/56 |
| 出身地 | text | 移植 | `birthplace` |  | 50/56 |
| コピー | text | 移植 | `copy` |  | 49/56 |
| アイドルNo付き | checkbox | 移植 | `hasIdolNo` |  | 49/56 |
| 自己紹介台詞 | text | 移植 | `selfIntro` |  | 49/56 |
| 呼称表データ（P） | relation | 移植 | `callTable.producerRecordId` | 呼称表DBへのリレーション。Notion レコードIDのみ保持 (呼称表DB取り込み時の結合キー) | 51/56 |
| CV2 | text | 移植 | `cv2` |  | 1/56 |
| ローマ字表記 | text | 移植 | `romaji` |  | 55/56 |
| 呼称基本パターン | text | 移植 | `callPattern` |  | 3/56 |
| よみがな | text | 移植 | `reading` |  | 55/56 |
| 利き手 | select | 移植 | `handedness` |  | 50/56 |
| 座右の銘 | text | 移植 | `motto` |  | 46/56 |
| 名前 | title | 移植 | `name` | タイトル列 | 56/56 |
| 一人称 | rollup | 算出して保持 | `firstPerson` | ロールアップ (呼称表の「呼び方」)。リレーション先から再計算して文字列で保持 | 51/56 |
| Pの呼び方 | rollup | 算出して保持 | `producerCallName` | ロールアップ (呼称表の「呼び方」)。リレーション先から再計算して文字列で保持 | 51/56 |
| ユニットNo | rollup | 算出して保持 | `(units から算出)` | ロールアップ。ユニットDBの No は units.json 側が持つため保持しない | 55/56 |
| キャラクター名 | formula | 無視 | - | 数式 (名前を整形) | null/56 |
| 基本プロフィール（表示用） | formula | 無視 | - | 数式 (表示用に整形したテキスト。素のプロパティから表示側で整形する方針) | null/56 |
| ユニットリーダー（表示用） | formula | 無視 | - | 数式 (ユニットリーダー チェックボックスから整形) | null/56 |
| ユニットロゴ | file | 無視 | - | ファイル。ユニットDBのサムネイルと同内容のため保持しない (units.json の image を参照) | 49/56 |
| 誕生月 | select | 無視 | - | セレクト。誕生日（月）から算出できるため保持しない | 50/56 |
| 誕生日 | formula | 無視 | - | 数式 (月・日付から整形)。誕生日（月）/（日付）から表示側で生成 | null/56 |
| 誕生日（ソート用） | text | 無視 | - | 月・日付から算出できるため保持しない (並び替えは month*100+day) | 50/56 |
| キャラクター | multi_select | 無視 | - | マルチセレクト。他DB (語録・呼称表) のキャラ選択肢用の補助列。名前と同一 | 56/56 |
| ユニット | multi_select | 無視 | - | マルチセレクト。ユニット名の重複 (ユニット詳細リレーションを正とし、不一致のみ警告) | 55/56 |

### ユニットDBの列

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| キャッチコピー | text | 移植 | `catchCopy` |  | 16/17 |
| よみがな | text | 移植 | `reading` |  | 17/17 |
| サムネイル | file | 移植 | `image` | ファイル (ユニットロゴ)。圧縮して public/images/units/ に保存 | 17/17 |
| 所属メンバー | relation | 移植 | `members` | キャラクターDBへのリレーション。キャラクター名の配列に正規化 (結合キー=キャラクター名)。キャラNo順 | 17/17 |
| 名前 | title | 移植 | `name` | タイトル列 | 17/17 |
| No | number | 移植 | `id / no` | ユニットの通し番号。詳細ページURL (/units/<No>/) と並び順に使用 | 17/17 |
| タグ | multi_select | 算出して保持 | `color` | マルチセレクト (ユニット名と同一)。選択肢の色のみユニットのバッジ色として使用 | 17/17 |

### 無視した本文・補足

- 各ページ本文(Notion上のトランスクルージョン・埋め込み画像)は移植していない
- 「ユニットロゴ」は ユニットDBの「サムネイル」と同一のため保持しない

## 移植対象DB一覧

| DB | 状態 | ページ | データ / スクリプト | 備考 |
|---|---|---|---|---|
| キャラクターDB | 移植済み | `/characters/` `/characters/<No>/` | `characters.json` / `import:characters` | 画像はリポジトリ内 |
| ユニットDB | 移植済み | `/units/` `/units/<No>/` | `units.json` / `import:characters` | 画像はリポジトリ内 |
| 語録 | 移植済み (PR #5) | `/quotes/` `/quotes/<id>/` | `quotes.json` / `import:quotes` | 関連キャラは名前で結合 |
| 呼称表 | 既存 (サンプル/GAS) | `/call-table/` | GAS API (`PUBLIC_GAS_CALLTABLE_API_URL`) | キャラ名で連携。Notion取り込みは未対応 |
| 今後追加するDB | - | - | - | 上記の手順で追加し、この表へ行を追加 |
