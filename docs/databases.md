# データベース移植メモ (`docs/databases.md`)

Notion の各データベース(DB)をこのサイトのページへ移植するときの方針・列の扱い・設計をまとめます。
将来 DB を追加するときは、末尾の「移植対象DB一覧」に行を足し、同じ手順(列整理 → import スクリプト → 一覧/詳細ページ)で進めます。

## 共通方針

| 項目 | 方針 |
|---|---|
| 数式(formula)列 | **無視**。表示用に整形された文字列なので、素のプロパティから表示側 (`src/pages/**` / `src/lib/**`) で整形する |
| 他DBへのリレーション / ロールアップ | サイト側で連携表示できるよう正規化して持つ。結合キーは **名前**(キャラクター名・ユニット名)。詳細ページURL用のIDは Notion の `No` 列。ロールアップはリレーション先から再計算できるものだけ文字列で保持 |
| 取得元 | 公開ビューから Notion の非公開API(`notion.site/api/v3`)経由で取得 (`scripts/lib/notion-public.mjs`)。取得できない場合のみ CSV から生成する |
| 画像 | 署名付きURLは保存せず、ダウンロードして `ffmpeg` で webp に圧縮する。キャラクター・ユニットは小容量のため `public/images/` (リポジトリ内)。**衣装など大容量のDBはリポジトリに入れず R2 (公開用/個人用) に置き、リポジトリにはメタデータと取得スクリプトだけを持つ** (「衣装＆立ち絵DB」参照) |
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

### 遅延取得とカテゴリの色

- **遅延取得**: `stories.json` / `series.json` は一覧ページの JS に埋め込まず、ビルド時に `dist/data/stories.json` / `series.json` として出力し、一覧ページが開かれたときに `fetch` します (`src/pages/data/*.json.ts`、`loadClientLazy`)。取得URLには `?v=<取得日時>` を付け、データ更新時にキャッシュが切り替わります。ストーリー一覧は `stories.json` だけ(2.0MB、gzip 転送で約0.4MB)、`?series=` の条件があるときだけ `series.json` (1.2MB、gzip 約0.4MB) も取得します。GAS API を設定した場合はAPI優先、失敗時は静的JSONに戻ります。詳細ページ・キャラクター詳細などビルド時に使う側は `src/lib/stories-bundled.ts` で直接読み込みます(クライアントには含まれません)。
- **カテゴリの色**: `src/data/category-colors.json` の `colors` に `{ "category": "カテゴリ名", "color": "#rrggbb" }` を並べます。空欄・不正な値は無色(グレー)。`import:stories` は既存の設定を保持し、新しいカテゴリだけ空欄で追加します。Pages CMS (`.pages.yml` の「カテゴリの色」) からも編集できます。バッジ・チップ・一覧の絞り込みに反映されます (`src/lib/category-color.ts`)。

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

## ストーリーDB / シリーズDB

### 入出力

- 公開ビュー(ストーリー): <https://okoge-p.notion.site/189b0b837a5b80b2aef2d1cf184513dc?v=192b0b837a5b803b925e000c5bd012fa>
- 公開ビュー(シリーズ): <https://okoge-p.notion.site/c17929aae7df4fdaa53de91be3edeac3?v=c1010277e4ce4d4190c10deeacc695e6>
- スクリプト: `npm run import:stories` (`scripts/import-notion-stories.mjs`)
  - 出力: `src/data/stories.json` / `series.json` / `stories.meta.json` (列の扱い・件数・リンク集計・カテゴリ順)
  - 公開ビューから取得(3,317行は `queryCollection` の件数上限に掛かるため、レコードマップに無いブロックは追加取得)。CSV へのフォールバックは使っていません
  - 件数: ストーリー 3316 件 (取得 3317 件、初出日が未入力の 1 件を除外) / うち個別エピソード 869 件 / シリーズ 848 件
- リンク確認: `npm run check:links` (ドメイン別の件数集計。`-- --check` で到達確認、`--host <ドメイン>` で全件)

### データ構造と結合

- ID: Notion ページIDの末尾12桁 (`stories/<id>/` `series/<id>/`)。ストーリー↔シリーズ↔関連ストーリー/シリーズはすべてこの短いIDで正規化
- キャラクター・ユニットは **名前** で結合(キャラクターDB/ユニットDBと同じ)。表示用サムネイルは `src/lib/thumbnail.ts` 経由
- ストーリー↔シリーズは両側のリレーションの和集合を取り、双方に反映
- シリーズの `refs.{cards,costumes,manga}` に、フォト&カード・衣装&立ち絵・漫画DBへのリレーションを短いIDで保持(各DBの移植時に結合に使う)
- リンクは素の値(識別ID・動画ID・URL列・雑誌ID・カテゴリ)から `src/lib/story-links.ts` が組み立てる。元DBの数式「詳細URL」「エピソード再生URL」「関連雑誌・詳細URL」「非公式まとめURL」と同じ規則で、CSV と照合した結果 **3,307 行すべて一致**(照合できなかった 9 行は名前・日付が重複する行)。YouTube の再生URLだけは、元の数式が `watch?v=ID?&t=秒` と不正な形だったため `&t=秒` に修正
- 空値・false・空配列は JSON から省いてサイズを抑え、読み込み側 (`normalizeStories` / `normalizeSeries`) が既定値を補う (stories.json 約2.0MB / series.json 約1.2MB)

### URL設計

| URL | 内容 |
|---|---|
| `/stories/` | 一覧 (クエリ: `q` `kind` `media` `year` `category` `paid` `character` `unit` `series` `sort` `page`) |
| `/stories/<id>/` | 詳細 (シリーズ・登場キャラ・ユニット・タグ・外部リンク・同シリーズのストーリー・関連ストーリー) |
| `/series/` | 一覧 (クエリ: `q` `year` `withStories` `media` `category` `character` `unit` `sort` `page`) |
| `/series/<id>/` | 詳細 (含まれるストーリー一覧・外部リンク・関連シリーズ) |
| `/characters/<No>/` | 「関連するストーリー」節を追加 (新しい順10件 + `/stories/?character=<名前>` へのリンク) |

`kind` の既定は `main` (個別エピソードを除く)。`episode` / `all` で切り替えられます。`character` は複数指定(カンマ区切り)すると**全員が登場するもの**に絞り込みます。

### 検索・絞り込み設計

- 共通実装 `src/scripts/list-page.ts` (検索・単一選択・チップ(複数選択)・並び順・ページネーション・URL同期・適用中条件バナー)。以降のDBページもこれを使います
- ストーリー/シリーズには「読み」列が無いため、五十音インデックスは設けず、ひらがな/カタカナを区別しないキーワード検索で代替

### 外部リンクの扱い

- ストーリー詳細・シリーズ詳細の外部リンクは `target="_blank" rel="noopener noreferrer"`、リンク元のドメインと種別(公式/非公式まとめ等)を併記し、第三者サイトであることを注記
- 集計(4,260 件・11 ドメイン): asobistory.asobistore.jp 3115, wikiwiki.jp 825, youtube.com 281, idolmaster-official.jp 23, その他 16
- 到達確認は `scripts/check-links.mjs` (取得日 2026-12-03): YouTube 281/281 件が oEmbed で到達可、wikiwiki.jp は先頭 90 件が 200・残りは 429 (レート制限のため未確認)、その他ドメインは各ドメインのサンプルで 1 件(pixiv大百科の 403 = bot 判定)を除き到達。asobistory は SPA のため存在しないページでも 200 を返す可能性があり、**リンク切れの完全な検出はできていません**

### ストーリーDBの列 (全 85 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 関連ストーリー＆イベント | relation | 移植 | `relatedIds` | 自己リレーション。短いIDの配列に正規化 | 1165/3317 |
| ボイスアーカイブ未収録 | checkbox | 移植 | `voiceMissing` |  | 281/3317 |
| あらすじ | text | 移植 | `synopsis` |  | 939/3317 |
| タイムラインのみ表示 | checkbox | 移植 | `timelineOnly` |  | 393/3317 |
| 複数エピソード | checkbox | 移植 | `isMulti` |  | 2154/3317 |
| 動画開始時間（秒） | number | 移植 | `videoStart` |  | 229/3317 |
| ピックアップ対象アイドル詳細 | relation | 移植 | `pickupCharacters` | キャラクターDBへのリレーション。名前の配列に正規化 | 354/3317 |
| 公式ページURL | url | 移植 | `links[kind=official]` |  | 52/3317 |
| ボイス | checkbox | 移植 | `hasVoice` |  | 1248/3317 |
| エピソード数表示オプション | select | 移植 | `episodeLabel` | 「◯日目」などの単位表示 | 824/3317 |
| シリーズ詳細 | relation | 移植 | `seriesIds` | シリーズDBへのリレーション。短いIDの配列に正規化 | 2479/3317 |
| 個別エピソード | checkbox | 移植 | `isEpisode` |  | 869/3317 |
| エピソード数 | number | 移植 | `episodeCount` |  | 2954/3317 |
| タグ | multi_select | 移植 | `tags` |  | 534/3317 |
| スチル枚数 | number | 移植 | `stillCount` |  | 659/3317 |
| 有償タイプ | multi_select | 移植 | `paidTypes` |  | 3241/3317 |
| エピソード番号 | number | 移植 | `episodeNo` | 再生URL生成にも使用 | 2039/3317 |
| 名前（ﾓﾊﾞｴﾑ） | text | 移植 | `altNames` | 検索用 | 384/3317 |
| order | number | 移植 | `order` | 同日内の並び順 | 2878/3317 |
| 初出 | date | 移植 | `date` | 日付。一覧の並び順に使用 | 3316/3317 |
| カテゴリ詳細 | relation | 移植 | `categories` | カテゴリDBへのリレーション。カテゴリ名の配列に正規化 | 3316/3317 |
| 検索用補足ワード | text | 移植 | `altNames` | 検索用 | 2/3317 |
| 名前（略称） | text | 移植 | `altNames` | 検索用 | 37/3317 |
| 関連雑誌ページ識別ID | text | 移植 | `magazineId` | 雑誌ページのリンク生成用 | 383/3317 |
| 動画ID | text | 移植 | `videoId` | YouTube の動画ID (リンク生成用) | 247/3317 |
| アーカイブ未収録 | checkbox | 移植 | `archiveMissing` | リンク生成に使用 (true なら詳細URLなし) | 545/3317 |
| キャラクター詳細 | relation | 移植 | `characters` | キャラクターDBへのリレーション。名前の配列に正規化 (結合キー=キャラクター名) | 3309/3317 |
| 識別ID | text | 移植 | `sourceId` | リンク生成の元 (asobistory のID) | 2459/3317 |
| タイムライン非表示 | checkbox | 移植 | `timelineHidden` |  | 744/3317 |
| その他ページURL | url | 移植 | `links[kind=other] / otherUrl` |  | 569/3317 |
| 解説＆備考 | text | 移植 | `note` |  | 104/3317 |
| 名前 | title | 移植 | `name` | タイトル列 | 3315/3317 |
| 編集作業中 | checkbox | 派生 |  | 行の除外条件にのみ使用 (チェック済みの行は取り込まない) | 560/3317 |
| 登場ユニット詳細 | rollup | 派生 | `units` | ロールアップ。キャラクターの所属ユニットから再計算 | 0/3317 |
| ユニット | rollup | 派生 | `units` | ロールアップ。キャラクターの所属ユニットから再計算 | 0/3317 |
| ピックアップ対象アイドル | rollup | 派生 | `pickupCharacters` | ロールアップ。リレーションから再計算 | 0/3317 |
| 初出メディア | rollup | 派生 | `media` | ロールアップ。カテゴリDBの初出メディアから再計算 | 2716/3317 |
| キャラクター | rollup | 派生 | `characters` | ロールアップ。キャラクター詳細リレーションから再計算 | 0/3317 |
| カテゴリ | rollup | 派生 | `categories` | ロールアップ。カテゴリ詳細リレーションから再計算 | 0/3317 |
| リンク情報 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| ネタバレ解禁状態 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| カテゴリ（出力用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 解説&備考の情報 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 公開済み | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 一覧表示リンク | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| シリーズ名（検索用） | rollup | 無視 |  | ロールアップ (シリーズ名 + 補足ワード)。シリーズDBを参照 | 0/3317 |
| シリーズ（出力用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 表示用シリーズ詳細 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 表示用カテゴリ | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| order（カテゴリ） | rollup | 無視 |  | ロールアップ (カテゴリDBの並び順。メディア/カテゴリの並びは meta に保持) | 0/3317 |
| ボイス視聴可 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 説明 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 登場キャラクター | rollup | 無視 |  | ロールアップ (キャラクター画像)。キャラクターDBのサムネイルを参照 | 1/3317 |
| 公開経過日数 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| カテゴリ（詳細） | rollup | 無視 |  | ロールアップ (カテゴリ名の重複) | 0/3317 |
| ピックアップアイドル | rollup | 無視 |  | ロールアップ (画像) | 0/3317 |
| ピックアップ | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 一覧表示用説明 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| order（タイムライン） | rollup | 無視 |  | ロールアップ (タイムライン用の並び順) | 0/3317 |
| リンクボタン | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 表示用タイトル（タイムライン） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| ピックアップオススメ表示 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 関連ストーリー（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 登場ユニット | rollup | 無視 |  | ロールアップ (ユニット画像) | 0/3317 |
| スチル | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 2/3317 |
| order（シリーズ） | rollup | 無視 |  | ロールアップ (シリーズの並び順) | 0/3317 |
| 詳細URL | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| ストーリーメモ | text | 無視 |  | 作業メモ (全行空) | 0/3317 |
| エピソード再生URL | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 2/3317 |
| 関連雑誌・詳細URL | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 関連ストーリー＆イベント（入力用） | text | 無視 |  | 入力用の補助列 (全行空) | 0/3317 |
| タイトル | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 画像設定済み | checkbox | 無視 |  | 作業用チェック | 4/3317 |
| 課金形態（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| エピソード基本情報 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 初出（シリーズ） | rollup | 無視 |  | ロールアップ (シリーズの初出)。シリーズDBを参照 | 0/3317 |
| 公式アーカイブ | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 名前（検索用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| アーカイブ収録 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| 話数（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| ピックアップ対象ユニット | rollup | 無視 |  | ロールアップ。ピックアップ対象アイドルから算出できる | 0/3317 |
| 非公式まとめURL | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| order（キャラクター）  | rollup | 無視 |  | ロールアップ (キャラクターの並び順) | 0/3317 |
| 公開経過月数 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/3317 |
| キャラクター（入力用） | multi_select | 無視 |  | 入力用の補助列。キャラクター詳細リレーションを正とする | 17/3317 |

### シリーズDBの列 (全 33 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| キャラクター詳細 | relation | 移植 | `characters` | キャラクターDBへのリレーション。名前の配列に正規化 | 846/848 |
| 関連ストーリー | relation | 移植 | `storyIds` | ストーリーDBへのリレーション。ストーリー側の「シリーズ詳細」と合わせて短いIDに正規化 | 791/848 |
| ストーリー | checkbox | 移植 | `hasStories` | チェックボックス (ストーリーを持つシリーズ) | 831/848 |
| アーカイブURL | url | 移植 | `archiveUrl` |  | 830/848 |
| 検索用補足ワード | text | 移植 | `altNames` | 検索用 | 154/848 |
| 関連フォト&カード | relation | 移植 | `refs.cards` | フォト&カードDBのレコード短ID。フォト&カードDB移植時の結合キー | 668/848 |
| order | number | 移植 | `order` |  | 836/848 |
| テキスト | text | 移植 | `text` |  | 683/848 |
| 関連衣装 ＆ 立ち絵 | relation | 移植 | `refs.costumes` | 衣装＆立ち絵DBのレコード短ID。移植時の結合キー | 97/848 |
| カテゴリ | multi_select | 移植 | `categories` |  | 840/848 |
| その他URL | url | 移植 | `otherUrl` |  | 2/848 |
| 関連シリーズ | relation | 移植 | `relatedIds` | 自己リレーション。短いIDに正規化 | 231/848 |
| Wiki URL | url | 移植 | `wikiUrl` | 非公式まとめ (第三者サイト) | 836/848 |
| 関連漫画 | relation | 移植 | `refs.manga` | 漫画DBのレコード短ID。移植時の結合キー | 459/848 |
| メディア | multi_select | 移植 | `media` |  | 848/848 |
| ｼﾘｰｽﾞ名（ﾓﾊﾞｴﾑ） | text | 移植 | `altNames` | 検索用 | 538/848 |
| 初出 | date | 移植 | `date` |  | 822/848 |
| シリーズ連作 | checkbox | 移植 | `isSerial` |  | 683/848 |
| ポータル識別ID | text | 移植 | `portalId` |  | 517/848 |
| 名前 | title | 移植 | `name` | タイトル列 | 848/848 |
| 備考 | text | 移植 | `note` |  | 66/848 |
| キャラクター | rollup | 派生 | `characters` | ロールアップ。リレーションから再計算 | 0/848 |
| ユニット | rollup | 派生 | `units` | ロールアップ。キャラクターの所属ユニットから再計算 | 0/848 |
| シリーズ名（検索用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/848 |
| シリーズ名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/848 |
| 関連漫画数 | rollup | 無視 |  | ロールアップ (件数)。refs.manga の件数 | 0/848 |
| 登場キャラクター | rollup | 無視 |  | ロールアップ (画像) | 0/848 |
| 登場ユニット | rollup | 無視 |  | ロールアップ (画像) | 0/848 |
| 画像設定済み | checkbox | 無視 |  | 作業用チェック | 54/848 |
| 年代 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/848 |
| 関連衣装数 | rollup | 無視 |  | ロールアップ (件数)。refs.costumes の件数 | 0/848 |
| 月 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/848 |
| 関連カード数 | rollup | 無視 |  | ロールアップ (件数)。refs.cards の件数 | 0/848 |

## 衣装＆立ち絵DB / 衣装種類DB

### 入出力

- 公開ビュー(衣装＆立ち絵): <https://okoge-p.notion.site/117b9ca6362c4629b38c5a74477c603a?v=ae676aa6b29f4c268754b04058dcfed0>
- 公開ビュー(衣装種類): <https://okoge-p.notion.site/1cbb0b837a5b808f9fd0df74ff49a3fb?v=1cbb0b837a5b81c08799000c166f8eec>
- スクリプト: `npm run import:costumes` (`scripts/import-notion-costumes.mjs`)。**メタデータだけ**を取り込みます(画像は取得しません)
  - 出力: `src/data/costumes.json`(1492行) / `costume-types.json`(406行) / `costumes.meta.json`(列の扱い・件数・取得日時・画像の統計・警告)
  - CSV フォールバックは使っていません(公開ビューから全件取得できました)。
- 画像取得スクリプト: `npm run images:costumes`(全件) / `npm run images:costumes:sample`(12行だけ試す)。画像は**ページ本文のブロック**に入っているため、このスクリプトが Notion のページを走査して画像を取得し、WebP(長辺1400px・品質70)へ変換します
  - 出力は **`image-out/`(.gitignore 済み)**: `image-out/public/…`(公開用) / `image-out/private/…`(個人用) / `image-out/manifest.<db>.<public|private>.json`(アップロード用の一覧)
  - **画像本体はリポジトリにコミットしません**(約11,150枚・推定570MB)。リポジトリに入るのはメタデータ(行ごとの画像枚数 `imageCount`)と、公開用画像のキー一覧 `docs/manifests/<db>.public.json` だけです
  - 取得済みファイルは再利用されます(中断しても続きから再開できます)

### データ構造と結合

- 衣装 → 衣装種類: `typeId`(Notion ページIDの末尾12桁。短ID)。衣装種類 → シリーズ: `seriesIds`(短ID。シリーズDB `series.json` の `id`)
- キャラクター: **名前**で結合(`characters.json`)。キャラクターが無い立ち絵(20件)は `character` が空
- ユニット: キャラクターのユニットから算出(`units`)
- 初出日: 「初出(手動入力)」があればそれ、無ければ関連シリーズの最も早い初出日で補います(1106/1492 行・衣装種類は 287/406)
- フォト&カードDBへの関連 `cardIds`(1091行)は短IDのまま保持。フォト&カードDB移植時の結合用です
- シリーズ詳細ページ(`/series/<id>/`)に「関連する衣装・立ち絵」を表示します(`series.refs.costumes` ではなく衣装種類の `seriesIds` から逆引き)

### 画像の公開用 / 個人用の判定ルール

優先順位は上から。**どれにも当たらなければ個人用**です(安全側)。

1. DB 固有の強制設定: フォト&カード・漫画は常に個人用(`forcePrivate`。コードで固定。JSON では変更できません)
2. `src/data/image-visibility.json` の `privateImages`(`"<行ID>/<連番>"` の配列) → 個人用
3. 同 `publicImages`(`"<行ID>/<連番>"`) → 公開用
4. 同 `publicRows`(`"<行ID>"`。その行の全画像) → 公開用
5. 同 `default`(既定 `"private"`)

Notion 側に公開/個人を示す列があるか確認しましたが、衣装＆立ち絵DB・衣装種類DBにはありません(「画像提供」は提供者のクレジット欄で、公開可否ではありません)。そのため **全画像が個人用**で出力されます(公開用 0枚)。公開してよい画像だけ `image-visibility.json` に ID を書いて `npm run images:costumes` を再実行してください。

```json
{ "default": "private", "publicRows": ["0004615a13c0"], "publicImages": ["00391105c2ca/2"], "privateImages": [] }
```

- 公開用の画像: `PUBLIC_R2_BASE_URL` + `costumes/<行ID>/<連番>.webp`(`src/lib/image.ts` で解決)。パスは `costumes.json` の `publicImages` に入り、GAS/API 経由のデータにも入ります
- 個人用の画像: `PUBLIC_R2_PRIVATE_BASE_URL` + `<HMAC由来の24桁>/<連番>.webp`。**パスの索引は `src/data/private/<db>.images.json`(.gitignore 済み)にだけあり、公開用データ・GAS/API・公開ビルドの成果物(`dist`)には入りません**
  - 個人用のフォルダ名は、`image-out/.private-salt`(初回に自動生成・コミットしない)を鍵にした HMAC です。推測されにくくするための補助で、**本当の保護は Cloudflare Access です**。`.private-salt` を失うとパスが変わるため、バックアップしてください
  - `PUBLIC_R2_PRIVATE_BASE_URL` が未設定のビルドでは、索引自体が取り込まれません(コード上の定数分岐。`src/lib/image-visibility.ts`)
- 取得できない / 未配置の画像: `<img>` のエラー時に `public/images/placeholder.svg` へ差し替え(`src/scripts/image-fallback.ts`)。個人用画像を表示できない環境では最初からプレースホルダーと「画像 N 枚(個人用)」を表示します
- 手元の画像を紐づけて表示: `LocalImagePanel` + `src/scripts/local-images.ts`。ブラウザ内だけで `URL.createObjectURL` を使い、**サーバーへ送信しません**。データベースページ・衣装一覧・衣装詳細で共通利用

### R2 へのアップロード手順

```bash
# 1. 画像を取得して WebP に変換 (Node 22 以上と ffmpeg が必要。数時間かかる場合があります)
npm run images:costumes:sample   # 先に12行だけ試す (任意)
npm run images:costumes          # 全件。image-out/ に出力 (中断しても再実行で続きから)

# 2. 公開用 (公開バケット) と個人用 (個人用バケット) を別々にアップロード
#    rclone (S3 互換) の例。remote 名 r2 は rclone config で作成
rclone copy image-out/public/  r2:okoge-public/  --progress
rclone copy image-out/private/ r2:okoge-private/ --progress
#    wrangler の場合は 1 ファイルずつ: wrangler r2 object put okoge-private/<キー> --file <ファイル>

# 3. 公開サイト用: PUBLIC_R2_BASE_URL に公開バケットのURLを設定してビルド (PUBLIC_R2_PRIVATE_BASE_URL は設定しない)
# 4. 個人用の閲覧環境: README「個人用画像の置き場所とアクセス保護」を参照
```

- アップロード対象の一覧は `image-out/manifest.<db>.public.json` / `manifest.<db>.private.json`(`path` = バケット内のキー。`bytes` は変換後サイズ)。公開用のキー一覧は `docs/manifests/` にコミットされています
- 見積もり: サンプル12行・89枚で元 279MB → 変換後 4.5MB(1枚約51KB)。全 11,150 枚で **約570MB** と推定(未検証。全件取得で確定)
- 取得できなかった画像: サンプルでは 0 枚。全件の失敗数は `image-out/manifest.*.json` と実行ログに出ます(未検証)

### URL設計

- `/costumes/`(一覧) / `/costumes/<行ID>/`(詳細) / `/costume-types/`(衣装の種類一覧) / `/costume-types/<種類ID>/`(詳細)
- 一覧のクエリ: `q`(検索) / `kind`(表示種別) / `variant`(通常・アナザー) / `year` / `sort`(new・old・name・chara) / `storyOnly=1` / `withImages=1` / `tag` / `media` / `character` / `unit`(複数指定はカンマ区切り) / `type=<種類ID>`・`series=<シリーズID>`(絞り込みバナー付き) / `page`
- 衣装種類の一覧のクエリ: `q` / `year` / `sort` / `limited=1` / `tag` / `media` / `character`

### 遅延取得

`costumes.json`(691KB)・`costume-types.json`(178KB)は `/data/*.json` として配信し、一覧ページを開いたときにだけ取得します(`?v=<取得日時>` でキャッシュ更新)。詳細ページは静的HTMLです。

### 外部リンクの扱い

「Wiki URL」は非公式まとめ等の第三者サイトです。`target="_blank" rel="noopener noreferrer"` で開き、リンク切れ・内容変更があり得る旨を表示しています。

### 第三者著作物

立ち絵・SD キャラ・表情集は公式ゲームのスクリーンショットで、権利は各権利者に帰属します。公開サイトには出さない(個人用)運用を既定にしています。衣装名・説明文も公式の文言です。

### 衣装＆立ち絵DBの列 (全 40 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 衣装タグ | rollup | 派生(再計算) | `tags` | ロールアップ。衣装種類の「タグ」から表示側で取得 | 0/1492 |
| メディア | multi_select | 移植 | `media` |  | 1492/1492 |
| ストーリー専用 | checkbox | 移植 | `storyOnly` | ストーリー専用の立ち絵 | 185/1492 |
| order（衣装） | rollup | 派生(再計算) |  | ロールアップ。衣装種類の order | 0/1492 |
| キャラクターNo | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/1492 |
| 画像提供 | text | 移植 | `imageCredit` | 画像の提供者 (クレジット) | 433/1492 |
| 衣装詳細 | relation | 移植 | `typeId` | 衣装種類DBへのリレーション (短ID) | 1492/1492 |
| ユニット | rollup | 派生(再計算) | `units` | ロールアップ。キャラクターDBのユニットから算出 | 0/1492 |
| キャラクター詳細 | relation | 移植 | `character` | キャラクター名で結合 | 1492/1492 |
| シリーズ名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| Wiki URL | url | 移植 | `wikiUrl` |  | 1001/1492 |
| 着用キャラクター | rollup | 派生(再計算) |  | ロールアップ (キャラクターアイコン)。サムネイル共通ヘルパーで代替 | 0/1492 |
| order | number | 移植 | `order` |  | 205/1492 |
| 衣装名（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 表示種別 | multi_select | 移植 | `kinds` | 立ち絵 / SDキャラ など | 1492/1492 |
| 関連フォト&カード詳細 | relation | 移植 | `cardIds` | フォト&カードDB移植時の結合用 (短ID) | 1091/1492 |
| 初出 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 初出（手動入力） | date | 移植 | `date` | 空ならシリーズの初出日で補う (派生) | 130/1492 |
| ユニット詳細 | rollup | 派生(再計算) |  | ロールアップ | 0/1492 |
| アイドル衣装 | rollup | 無視 |  | ロールアップ (衣装種類の判定) | 0/1492 |
| 関連フォト＆カード名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 劇中劇 役名 | text | 移植 | `role` |  | 16/1492 |
| シリーズ名（検索用） | rollup | 派生(再計算) |  | ロールアップ。シリーズ詳細から | 0/1492 |
| 関連キャラクターアイコン | rollup | 派生(再計算) |  | ロールアップ。サムネイル共通ヘルパーで代替 | 0/1492 |
| シリーズ詳細（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 年代 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 月 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 衣装説明 | rollup | 派生(再計算) |  | ロールアップ。衣装種類の「説明テキスト」 | 0/1492 |
| 編集作業済み | checkbox | 無視 |  | 入力作業の状態管理用 (全行 Yes) | 1098/1492 |
| シリーズ詳細 | relation | 移植 | `seriesIds` | シリーズDBへのリレーション (短ID) | 976/1492 |
| 衣装詳細（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/1492 |
| 衣装名 | rollup | 派生(再計算) |  | ロールアップ。衣装種類の名前 | 0/1492 |
| キャラクター | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/1492 |
| 関連キャラクター詳細 | relation | 移植 | `relatedCharacters` | 劇中劇などの関連キャラ | 18/1492 |
| 関連キャラクター | rollup | 派生(再計算) |  | ロールアップ。関連キャラクター詳細から | 79/1492 |
| 初出（シリーズ） | rollup | 派生(再計算) | `date` | ロールアップ。シリーズの初出日 (最も早いもの) | 0/1492 |
| 名前 | title | 移植 | `name` | タイトル列 (例: 「衣装名　立ち絵　キャラ名」) | 1492/1492 |
| 通常 / アナザー | select | 移植 | `variant` |  | 1492/1492 |
| フォト名（手動設定） | text | 移植 | `photoName` |  | 1000/1492 |
| 備考 | text | 移植 | `note` |  | 2/1492 |

### 衣装種類DBの列 (全 24 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 関連キャラクターアイコン | rollup | 派生(再計算) |  | ロールアップ。サムネイル共通ヘルパーで代替 | 0/406 |
| 説明テキスト | text | 移植 | `description` | 衣装の公式説明文 | 218/406 |
| メディア | multi_select | 移植 | `media` |  | 349/406 |
| 関連キャラクター | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/406 |
| シリーズ名（検索用） | rollup | 派生(再計算) |  | ロールアップ | 0/406 |
| アイドル衣装名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/406 |
| 関連シリーズ詳細 | relation | 移植 | `seriesIds` | 短ID | 282/406 |
| 関連衣装詳細 | relation | 移植 | `relatedTypeIds` | 関連する衣装種類 (短ID) | 18/406 |
| 概要 | text | 移植 | `summary` |  | 37/406 |
| 初出 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/406 |
| ゲーム限定衣装 | checkbox | 移植 | `gameLimited` |  | 390/406 |
| 初出（シリーズ） | rollup | 派生(再計算) | `date` | ロールアップ。関連シリーズの初出日 (最も早いもの) | 0/406 |
| タグ | multi_select | 移植 | `tags` |  | 405/406 |
| キャラクターNo | rollup | 派生(再計算) |  | ロールアップ | 0/406 |
| キャラクター詳細 | relation | 移植 | `characters` | キャラクター名で結合 | 373/406 |
| 衣装名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/406 |
| 関連シリーズ詳細（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/406 |
| アイドル衣装 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/406 |
| 補足 | text | 移植 | `note` |  | 2/406 |
| 名前 | title | 移植 | `name` | タイトル列 | 406/406 |
| order | number | 移植 | `order` |  | 393/406 |
| 初出（手動入力） | date | 移植 | `date` | 空ならシリーズの初出日で補う (派生) | 8/406 |
| Wiki URL | url | 移植 | `wikiUrl` |  | 0/406 |
| キャラクター（入力用） | multi_select | 無視 |  | 入力用の予備列 (全行空) | 0/406 |

## 資料関係DB

### 入出力

- 公開ビュー: <https://okoge-p.notion.site/914c1a026e1041d09f2254063b1d7b12?v=4dac528733974702bf4e33e620701a5a>
- スクリプト: `npm run import:documents`(`scripts/import-notion-documents.mjs`)。メタデータだけを取り込みます。CSV フォールバックは使っていません(公開ビューから全件取得できました)
  - 出力: `src/data/documents.json`(676件・145KB) / `documents.meta.json`(列の扱い・件数・画像統計・警告)
- 画像取得: `npm run images:documents`(全件) / `npm run images:documents:sample`(20行)。方針・出力先・R2 へのアップロード手順は「衣装＆立ち絵DB」と共通です(`scripts/lib/page-images.mjs`)
  - 画像は行ページ本文の画像ブロックで、全 1068 枚(676行すべてに1〜4枚)。サンプル20行・33枚で取得失敗 0、元 86MB → 変換後 1.7MB(1枚約53KB)。全件では **約55MB** と推定(未検証。全件取得で確定)
  - 公開用/個人用の判定は衣装DBと同じ(既定は個人用。`src/data/image-visibility.json` の `publicRows` などで個別に公開)。公開用のパスは `documents/<行ID>/<連番>.webp`

### データ構造と結合

- キャラクターは**名前**で結合(`characters`)。「キャラクター詳細」リレーション + 「タグ」列に混ざっているキャラ名を合算します
- ユニット: キャラクターのユニット + 「タグ」列に混ざっているユニット名
- 「シリーズ」列は**リレーションではなくテキスト**(称号 / LINK / ホワイトデー2022 / 新春！お正月キャンペーン2023 など)なので、`category`(区分)として保持します。シリーズDBに同名があれば `seriesIds` に結合する仕組みですが、現データでは一致が0件でした
- 「タグ」列: 背景・設定資料(385) / アイテム(291) / サイスタ(121) / 設定資料(7) / その他サブキャラ(2)。キャラ名・ユニット名のタグは `characters` / `units` へ振り分けます
- 初出(全行空)・URL(全行空)・衣装名(全行空)・関連キャラクター(全行空)は項目だけ用意してあり、値が入ればそのまま表示されます

### URL設計

- `/documents/`(一覧) / `/documents/<行ID>/`(詳細)
- 一覧のクエリ: `q` / `category` / `sort`(order・name・chara) / `withImages=1` / `withText=1` / `tag` / `media` / `character` / `unit`(複数指定はカンマ区切り) / `page`
- 遅延取得: `documents.json` は `/data/documents.json` として配信し、一覧を開いたときにだけ取得します。詳細は静的HTML

### 外部リンク・第三者著作物

- 「URL」列は全行空のためリンクはありません(値が入った場合は第三者サイト注記付きで `rel="noopener noreferrer"` の別タブ)
- 資料の画像・テキスト(称号の文言・キャラクターの台詞など)は公式ゲームの内容で、権利は各権利者に帰属します。画像は既定で公開サイトに出さない運用です

### 資料関係DBの列 (全 17 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 衣装名 | text | 移植 | `costumeName` | テキスト (全行空) | 0/676 |
| シリーズ | text | 移植 | `category` | 区分 (テキスト。例: 称号 / LINK / ホワイトデー2022)。シリーズDBに同名があれば seriesIds にも結合 | 332/676 |
| 関連キャラクター | multi_select | 移植 | `relatedCharacters` | multi_select (全行空) | 0/676 |
| 画像提供 | text | 移植 | `imageCredit` | 画像の提供者 (クレジット) | 98/676 |
| テキスト | text | 移植 | `text` | 資料内のテキスト (台詞・称号の文言など) | 50/676 |
| アイドルNo | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/676 |
| URL | url | 移植 | `url` | 外部リンク (全行空) | 1/676 |
| メディア | multi_select | 移植 | `media` |  | 658/676 |
| 登場キャラクター | rollup | 派生(再計算) |  | ロールアップ | 0/676 |
| ユニット | rollup | 派生(再計算) | `units` | ロールアップ。キャラクターDBのユニットから算出 | 0/676 |
| キャラクター詳細 | relation | 移植 | `characters` | キャラクター名で結合 | 454/676 |
| キャラクター | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/676 |
| 初出 | date | 移植 | `date` | (全行空) | 0/676 |
| タグ | multi_select | 移植 | `tags / characters / units` | キャラ名・ユニット名はそれぞれ characters / units に振り分け、残りを tags に保持 | 676/676 |
| 名前 | title | 移植 | `name` | タイトル列 | 676/676 |
| 備考 | text | 移植 | `note` |  | 101/676 |
| Order | number | 移植 | `order` |  | 193/676 |

## 移植対象DB一覧

| DB | 状態 | ページ | データ / スクリプト | 備考 |
|---|---|---|---|---|
| キャラクターDB | 移植済み | `/characters/` `/characters/<No>/` | `characters.json` / `import:characters` | 画像はリポジトリ内 |
| ユニットDB | 移植済み | `/units/` `/units/<No>/` | `units.json` / `import:characters` | 画像はリポジトリ内 |
| 語録 | 移植済み (PR #5) | `/quotes/` `/quotes/<id>/` | `quotes.json` / `import:quotes` | 関連キャラは名前で結合 |
| ストーリーDB | 移植済み | `/stories/` `/stories/<id>/` | `stories.json` / `import:stories` | リンクは素の値から生成。外部リンクの確認は `check:links` |
| シリーズDB | 移植済み | `/series/` `/series/<id>/` | `series.json` / `import:stories` | `refs` にカード・衣装・漫画DBへの関連IDを保持 |
| 衣装＆立ち絵DB | 移植済み | `/costumes/` `/costumes/<id>/` | `costumes.json` / `import:costumes` `images:costumes` | 画像は R2 (公開用/個人用)。リポジトリには画像を入れない |
| 衣装種類DB | 移植済み | `/costume-types/` `/costume-types/<id>/` | `costume-types.json` / `import:costumes` | 立ち絵の親。タグ・説明文・着用キャラ |
| 資料関係DB | 移植済み | `/documents/` `/documents/<id>/` | `documents.json` / `import:documents` `images:documents` | 画像は R2 (衣装DBと同方針・既定は個人用) |
| 呼称表 | 既存 (サンプル/GAS) | `/call-table/` | GAS API (`PUBLIC_GAS_CALLTABLE_API_URL`) | キャラ名で連携。Notion取り込みは未対応 |
| 今後追加するDB | - | - | - | 上記の手順で追加し、この表へ行を追加 |

## キャラクターのサムネイル(共通アイコン)

- 画像: `public/images/icons/<No を2桁0埋め>.webp` (`01.webp`〜`54.webp` と、プロデューサー(No.99)の `99.webp`。計55枚・約1.2MB)。ユーザー提供の `icon.zip` をそのまま配置(圧縮済み、256px)
- 対応づけ: ファイル名の番号 = キャラクターDBの `No`。目視で 01(天ヶ瀬 冬馬)・37(山下 次郎)・52(カエール)・53(にゃん喜威)・99(315プロロゴ) を確認し、Notion 由来の 128px アイコンと同じ絵柄であることを確認
- データ: `characters.json` の `thumbnail` フィールド、および名前→パスの `src/data/character-thumbnails.json` (他DBのキャラ表示用の小さな対応表)
- 解決: `src/lib/thumbnail.ts` の `characterThumbnail()` / `thumbnailByName()` / `thumbnailUrl()` に集約 (thumbnail → icon → image の順にフォールバック。パスは `resolveImageUrl()` を通るので R2 の相対パスにも切替可能)
- 差し替え: `public/images/icons/` のファイルを置き換え → `npm run thumbnails` (Notion には接続しない)。`import:characters` でも同じ処理が走る
- 使用箇所: キャラクター一覧カード・詳細・ユニットのメンバー表示・語録(一覧/詳細)・ストーリー/シリーズの一覧と詳細
- 第三者著作物: 公式キャラクターアイコンと思われる画像です。非公式の個人まとめでの利用であり、権利は各権利者に帰属します
