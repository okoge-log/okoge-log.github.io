# データベース移植メモ (`docs/databases.md`)

Notion の各データベース(DB)をこのサイトのページへ移植するときの方針・列の扱い・設計をまとめます。
将来 DB を追加するときは、末尾の「移植対象DB一覧」に行を足し、同じ手順(列整理 → import スクリプト → 一覧/詳細ページ)で進めます。

## 共通方針

| 項目 | 方針 |
|---|---|
| 数式(formula)列 | **無視**。表示用に整形された文字列なので、素のプロパティから表示側 (`src/pages/**` / `src/lib/**`) で整形する |
| 他DBへのリレーション / ロールアップ | サイト側で連携表示できるよう正規化して持つ。結合キーは **名前**(キャラクター名・ユニット名)。詳細ページURL用のIDは Notion の `No` 列。ロールアップはリレーション先から再計算できるものだけ文字列で保持 |
| 取得元 | **日常運用は Google スプレッドシートの公開 CSV エクスポート URL を正本** とし、既存の Notion 取り込みスクリプト (`import:stories` / `import:costumes` 等) は初回移行・再同期用として残す |
| 画像 | 署名付きURLは保存せず、ダウンロードして `ffmpeg` で webp に圧縮する。キャラクター・ユニットは小容量のため `public/images/` (リポジトリ内)。**衣装など大容量のDBはリポジトリに入れず R2 (公開用/個人用) に置き、リポジトリにはメタデータと取得スクリプトだけを持つ** (「衣装＆立ち絵DB」参照) |
| リッチテキスト | リンクは `[ラベル](https://…)` 形式の文字列で保持し、`src/lib/rich-text.ts` の `richText()` が安全に描画する (http/https のみ・`rel="noopener noreferrer"`) |
| 一覧UI | 検索・頭文字(五十音)・属性などの絞り込み・並び替え・段階的読み込み・**URLクエリ共有** (`src/scripts/list-ui.ts` が共通部品) |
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

- **遅延取得**: `stories.json` / `series.json` は一覧ページの JS に埋め込まず、ビルド時に `dist/data/stories.json` / `series.json` として出力し、一覧ページが開かれたときに `fetch` します (`src/pages/data/*.json.ts`、`loadClientLazy`)。取得URLには `?v=<取得日時>` を付け、データ更新時にキャッシュが切り替わります。ストーリーの一覧は `stories.json` だけ(2.0MB、gzip 転送で約0.4MB)、`?series=` の条件があるときだけ `series.json` (1.2MB、gzip 約0.4MB) も取得します。GAS API を設定した場合はAPI優先、失敗時は静的JSONに戻ります。詳細ページ・キャラクター詳細などビルド時に使う側は `src/lib/stories-bundled.ts` で直接読み込みます(クライアントには含まれません)。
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

### シリーズの画像

- 公開用のコピー: <https://okoge-p.notion.site/c17929aae7df4fdaa53de91be3edeac3?v=c1010277e4ce4d4190c10deeacc695e6>
- 個人用のコピー: <https://okoge.notion.site/0f9de356550d47f8b72ab2568034812d?v=6e8b25346f0a485ab4438d48a83f6a36&pvs=74>
- スクリプト: `npm run images:series:index` (索引のみ) / `npm run images:series:sample` / `npm run images:series` (`scripts/import-notion-series-images.mjs`)
  - 画像はページ本文の画像ブロック。公開用は公開シリーズDBのページID (短いIDが `series.json` と一致) から取り、常に公開 (`forcePublic`)。パスは `series.json` の `publicImages` と `docs/manifests/series.public.json`
  - 個人用は別コピーでページIDが違う。名前 (NFKC・空白を揃える) と初出日で公開シリーズに対応づけ、同名同日だけ `order` で一意になる行を結ぶ。初出日が両方空でも、名前が1件だけなら結ぶ。決められない行は結ばない。画像は常に個人用で、連番は 10001 から (公開の 1.. と重ならない)。パスは `src/data/private/series.images.json` にだけ書き、枚数は公開メタデータに入れない
  - 個人用コピーには、公開コピーに置いていない画像だけを置く。両方に同じ絵があると一覧・詳細で2枚出る
  - 再取り込み (`import:stories` / `import:sheets:stories`) は、同じ `id` の `publicImages` を引き継ぐ
  - 一覧カードの先頭と詳細のギャラリーに出す。公開ビルドでは公開画像だけ。個人用ビルド (`PUBLIC_R2_PRIVATE_BASE_URL`) では公開画像のあとに個人用画像が続く

### データ構造と結合

- ID: Notion ページIDの末尾12桁 (`stories/<id>/` `series/<id>/`)。ストーリー↔シリーズ↔関連ストーリー/シリーズはすべてこの短いIDで正規化
- キャラクター・ユニットは **名前** で結合(キャラクターDB/ユニットDBと同じ)。表示用サムネイルは `src/lib/thumbnail.ts` 経由
- ストーリー↔シリーズは両側のリレーションの和集合を取り、双方に反映
- シリーズの `refs.{cards,costumes,manga}` に、フォト&カード・衣装&立ち絵・漫画DBへのリレーションを短いIDで保持(各DBの移植時に結合に使う)
- リンクは素の値(識別ID・動画ID・URL列・雑誌ID・カテゴリ)から `src/lib/story-links.ts` が組み立てる。元DBの数式「詳細URL」「エピソード再生URL」「関連雑誌・詳細URL」「非公式まとめURL」と同じ規則で、CSV と照合した結果 **3,307 行すべて一致**(照合できなかった 9 行は名前・日付が重複する行)。YouTube の再生URLだけは、元の数式が `watch?v=ID?&t=秒` と不正な形だったため `&t=秒` に修正
- 空値・false・空配列は JSON から省いてサイズを抑え、読み込み側 (`normalizeStories` / `normalizeSeries`) が既定値を補う (stories.json 約2.0MB / series.json 約1.2MB)
- **X 告知 (`xPostUrl`)**: Notion 列「関連ポスト（X）」（URL またはテキスト）。指定がある行だけ `https://x.com/<user>/status/<id>` に正規化して持つ。空の行は再取り込み時に同じ `id` の既存値を引き継ぐ。値があるストーリーの詳細ページで X 公式埋め込みを表示する。スプレッドシート側の列名は `関連ポスト（X）` / `xPostUrl` / `X投稿URL` / `X公式ポストURL`

### URL設計

| URL | 内容 |
|---|---|
| `/stories/` | ストーリーと漫画の一覧 (クエリ: `q` `type` `media` `year` `voice` `still` `archive` `author` `scene` `major` `category` `paid` `spoiler` `character` `unit` `tag` `mangaTag` `series` `sort`) |
| `/stories/<id>/` | 詳細 (シリーズ・登場キャラ・ユニット・タグ・外部リンク・同シリーズのストーリー・関連ストーリー) |
| `/series/` | 一覧 (クエリ: `q` `year` `withStories` `media` `category` `character` `unit` `sort` `page`) |
| `/series/<id>/` | 詳細 (含まれるストーリーの一覧・外部リンク・関連シリーズ) |
| `/characters/<No>/` | 「関連するストーリー」節を追加 (新しい順10件 + `/stories/?character=<名前>` へのリンク) |

`type` は種別 (`story` / `manga`。省略時はすべて)。`character` は複数指定(カンマ区切り)すると**全員が登場するもの**に絞り込みます。以前の `kind` は使っていません (付いていても無視)。

#### 漫画の統合 (種別)

- 一覧はストーリー (`stories.json`) と漫画 (`manga.json`) を両方読み込み、1件ずつ種別 (`story` / `manga`) を持たせて混ぜて表示します。元のデータ構造・取り込みスクリプト・GAS API は変えていません
- 共通の条件: キーワード・メディア (ストーリーの初出メディアと漫画の媒体を1つの選択肢にまとめる)・初出の年・アーカイブ収録 (ストーリーは識別IDあり、漫画は http(s) のアーカイブURLあり)・キャラクター・ユニット・シリーズ
- ストーリーのみ: カテゴリ (大/詳細)・有償/無償・ネタバレ解禁 (`spoiler`: ネタバレOK or 解禁済み / 未解禁。旧 `解禁済`・`ネタバレOK` は前者へ読み替え)・ボイス・スチル・ストーリータグ (`tag`)。指定すると漫画は当てはまりません (「ボイスなし」でも漫画は含めない)。ネタバレ解禁は Notion 数式の意図どおり、有償は初出から公開経過月数 ≥ 6 (JST) で解禁、無償は OK (`src/lib/story-spoiler.ts`)
- 漫画のみ: 漫画作者 (`author`=作者ID)・場面 (`scene`)・漫画タグ (`mangaTag`)。指定するとストーリーは当てはまりません
- 種別を「メイン」「漫画」(漫画以外=`story` の表示名は `src/lib/story-manga.ts` の `STORY_KIND_LABEL` 1 か所で管理)にすると、もう一方の種別専用の欄は無効 (淡色) になり、指定していた値は解除されます (URL から読み込んだときも同じ)
- 並び順: 初出の新しい順/古い順は日付が第1キー。同じ日付はストーリーが先、ストーリーどうしは従来の並び (`story-sort.ts`)、漫画どうしは元DBの order → タイトル。ほかにタイトル順・漫画作者順
- 判定は `src/lib/story-manga.ts` (テスト: `tests/story-manga.test.mjs`)

### 検索・絞り込み設計

- 共通実装 `src/scripts/list-page.ts` (検索・単一選択・チップ(複数選択)・並び順・段階的読み込み・URL同期・適用中条件バナー)。以降のDBページもこれを使います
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
| ネタバレ解禁状態 | formula | 表示側 | (派生) | 数式は取り込まない。`paidTypes` + `date` から `src/lib/story-spoiler.ts` で整形 (詳細のエピソード情報・一覧の `spoiler` 絞り込み) | 0/3317 |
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
  - 出力: `src/data/costumes.json`(1492行) / `costume-types.json`(406行) / `costumes.meta.json`(列の扱い・件数・取得日時・警告。**画像の枚数・統計は含めません**。「個人用画像の出力先と枚数の秘匿」参照)
  - CSV フォールバックは使っていません(公開ビューから全件取得できました)。
- 画像取得スクリプト: `npm run images:costumes`(全件) / `npm run images:costumes:sample`(12行だけ試す)。画像は**ページ本文のブロック**に入っているため、このスクリプトが Notion のページを走査して画像を取得し、WebP(長辺1400px・品質70)へ変換します
  - 出力先は **既定 `image-out/`(.gitignore 済み)で、`--out <dir>` または環境変数 `IMAGE_OUT_DIR` で変更できます**(例 `~/private-images`。リポジトリの外を推奨): `<出力先>/public/…`(公開用) / `<出力先>/private/…`(個人用) / `<出力先>/manifest.<db>.<public|private>.json`(アップロード用の一覧) / `<出力先>/report.<db>.json`(取り込みレポート。画像の枚数・容量など)
  - **画像本体はリポジトリにコミットしません**(推定で数百MB規模)。リポジトリに入るのは公開用画像のキー一覧 `docs/manifests/<db>.public.json` だけで、**個人用画像の枚数・有無は一切コミットしません**
  - 取得済みファイルは再利用されます(中断しても続きから再開できます)

### データ構造と結合

- 衣装 → 衣装種類: `typeId`(Notion ページIDの末尾12桁。短ID)。衣装種類 → シリーズ: `seriesIds`(短ID。シリーズDB `series.json` の `id`)
- キャラクター: **名前**で結合(`characters.json`)。キャラクターが無い立ち絵(20件)は `character` が空
- ユニット: キャラクターのユニットから算出(`units`)
- 初出日: 「初出(手動入力)」があればそれ、無ければ関連シリーズの最も早い初出日で補います(1106/1492 行・衣装種類は 287/406)
- フォト&カードDBへの関連 `cardIds`(1091行)は短IDのまま保持。フォト&カードDB移植時の結合用です
- シリーズ詳細ページ(`/series/<id>/`)に「関連する衣装＆立ち絵」を表示します(`series.refs.costumes` ではなく衣装種類の `seriesIds` から逆引き)

### 一覧の標準の並び順 (`src/lib/costume-sort.ts`)

`/costumes/` の既定の並びは、Notion の公開ビュー「ALL」のソート定義(すべて昇順)に合わせています。比較は `createCostumeComparator` の1か所に集約し、一覧の他の並び順の同順位もこの関数で決めます。

| 順 | Notion の列 | 型 | サイト側の値 | 比べ方 |
|---|---|---|---|---|
| 1 | メディア | 複数選択 | `media` | 選択肢の定義順 (先頭の値のみ) |
| 2 | キャラクターNo | ロールアップ(数値) | `character` → `characters.json` の `no` | 数値 |
| 3 | 初出 | 数式 (手動入力 → なければシリーズの初出日) | `date` | 日付文字列 (ISO) |
| 4 | 衣装タグ | ロールアップ(複数選択) | 衣装種類の `tags` | 選択肢の定義順 (先頭の値のみ) |
| 5 | 通常 / アナザー | 選択 | `variant` | 選択肢の定義順 |
| 6 | 表示種別 | 複数選択 | `kinds` | 選択肢の定義順 (先頭の値のみ) |
| 7 | order(衣装) | ロールアップ(数値) | 衣装種類の `order` | 数値 |
| 8 | order | 数値 | `order` | 数値 |
| 9 | 名前 | タイトル | `name` | 文字コード順 |

- 空の値は末尾 (Notion のビューでの実測。キャラクター無し・初出不明の行は後ろに来る)。`order` の 0 は値として扱う
- 選択肢の定義順は `src/data/costume-sort-options.json`。Notion の選択肢を並べ替えたら `node scripts/import-notion-costumes.mjs --sort-options-only` で更新する
- 複数選択は先頭の値だけを比べ、同じなら次のキーへ進む (実データで Notion のビューの並びと一致したのはこの方式だけ)
- すべて同じ行は `id` で順序を固定する (Notion 側は同順位の並びが不定)

### 画像の公開用 / 個人用の判定ルール

優先順位は上から。**どれにも当たらなければ個人用**です(安全側)。

1. DB 固有の強制設定: フォト&カード・漫画は常に個人用(`forcePrivate`。コードで固定。JSON では変更できません)
2. `src/data/image-visibility.json` の `privateImages`(`"<行ID>/<連番>"` の配列) → 個人用
3. 同 `publicImages`(`"<行ID>/<連番>"`) → 公開用
4. 同 `publicRows`(`"<行ID>"`。その行の全画像) → 公開用
5. 同 `publicDbs`(DB 名。衣装・衣装種類・雑録) → 公開用
6. 同 `default`(既定 `"private"`)

Notion 側に公開/個人を示す列があるか確認しましたが、衣装＆立ち絵DB・衣装種類DBにはありません(「画像提供」は提供者のクレジット欄で、公開可否ではありません)。衣装＆立ち絵・衣装種類・雑録は `image-visibility.json` の `publicDbs` に入っていて、画像は公開用です。個人用に残す画像だけ `privateImages` に `"<行ID>/<連番>"` を書いて再実行します。

```json
{ "default": "private", "publicDbs": ["costumes", "costume-types", "documents"], "publicRows": [], "publicImages": [], "privateImages": ["00391105c2ca/2"] }
```

- 公開用の画像: `PUBLIC_R2_BASE_URL` + `costumes/<行ID>/<連番>.webp`(`src/lib/image.ts` で解決)。パスは `costumes.json` の `publicImages` に入り、GAS/API 経由のデータにも入ります
- 個人用の画像: `PUBLIC_R2_PRIVATE_BASE_URL` + `<HMAC由来の24桁>/<連番>.webp`。**パスの索引は `src/data/private/<db>.images.json`(.gitignore 済み)にだけあり、公開用データ・GAS/API・公開ビルドの成果物(`dist`)には入りません**
  - 個人用のフォルダ名は、`<出力先>/.private-salt`(初回に自動生成・コミットしない)を鍵にした HMAC です。推測されにくくするための補助で、**本当の保護は Cloudflare Access です**。`.private-salt` を失うとパスが変わるため、バックアップしてください
  - `PUBLIC_R2_PRIVATE_BASE_URL` が未設定のビルドでは、索引自体が取り込まれません(コード上の定数分岐。`src/lib/image-visibility.ts`)
- 取得できない / 未配置の画像: `<img>` のエラー時に `public/images/placeholder.svg` へ差し替え(`src/scripts/image-fallback.ts`)。個人用画像を表示できない環境(公開ビルド)では、個人用画像の枚数・有無が分からないよう何も表示せず、個人用ビルドだけ「画像なし」等を出します

### R2 へのアップロード手順

```bash
# 1. 画像を WebP に変換 (Node 22 以上。変換は ffmpeg の libwebp / cwebp / sharp のいずれか)
#    保存済みの .notion-assets から紐づける (再ダウンロードしない)
npm run images:costumes:order      # 公開ページの画像ブロック順を .notion-assets/image-order.json に保存（連番の根拠）
npm run images:costumes:notion -- --dry-run
npm run images:costumes:notion     # image-order.json の順で 1.webp から振る。ファイルが無い画像はダウンロード時刻順
npm run images:costumes:upload     # image-out/public/costumes/ だけを公開 R2 の costumes/ へ送る (rclone 不要。認証は npm run img と同じ)
#    Notion API から取り直す場合
npm run images:costumes:sample   # 先に12行だけ試す (任意)
npm run images:costumes          # 全件。出力先 (既定 image-out/、IMAGE_OUT_DIR / --out で変更可) に出力 (中断しても再実行で続きから)

# 2. 公開用 (公開バケット) と個人用 (個人用バケット) を別々にアップロード
#    rclone (S3 互換) の例。remote 名 r2 は rclone config で作成
rclone copy "${IMAGE_OUT_DIR:-image-out}/public/"  r2:okoge-public/  --progress
rclone copy "${IMAGE_OUT_DIR:-image-out}/private/" r2:okoge-private/ --progress
#    wrangler の場合は 1 ファイルずつ: wrangler r2 object put okoge-private/<キー> --file <ファイル>

# 3. 公開サイト用: PUBLIC_R2_BASE_URL に公開バケットのURLを設定してビルド (PUBLIC_R2_PRIVATE_BASE_URL は設定しない)
# 4. 個人用の閲覧環境: README「個人用画像の置き場所とアクセス保護」を参照
```

- アップロード対象の一覧は `<出力先>/manifest.<db>.public.json` / `manifest.<db>.private.json`(`path` = バケット内のキー。`bytes` は変換後サイズ)。公開用のキー一覧は `docs/manifests/` にコミットされています
- 見積もり: サンプル12行・89枚で元 279MB → 変換後 4.5MB(1枚約51KB)。全件で数百MB規模と推定(未検証。全件取得で確定。枚数は秘匿のため記載しません)
- 取得できなかった画像: サンプルでは 0 枚。全件の失敗数は `<出力先>/manifest.*.json`・`report.<db>.json` と実行ログに出ます(未検証)

### 個人用画像の出力先と枚数の秘匿(全DB共通)

**個人用画像の出力先を変える(画像の総数を手元に留める)**

- 出力先は `--out <dir>` > 環境変数 `IMAGE_OUT_DIR` > 既定 `image-out/` の順で決まります。`~` は展開され、相対パスは実行ディレクトリ基準です。**衣装・資料・カード・漫画・ライト・アルバムのジャケットの全スクリプトで共通**です(`scripts/lib/page-images.mjs`)。
- 出力先の下は `public/`(公開用 R2 へ) と `private/`(個人用 R2 へ)に分かれ、`manifest.<db>.<public|private>.json`・`report.<db>.json`(画像の枚数・容量などの取り込みレポート)・`.private-salt` も同じフォルダに出ます。

```bash
# 例: リポジトリの外 (~/private-images) に退避して取得 → アップロード
export IMAGE_OUT_DIR=~/private-images
npm run images:costumes
npm run images:albums -- --src "<…/SideMアルバムDB>"
rclone copy "$IMAGE_OUT_DIR/private/" r2:okoge-private/ --progress
# または毎回指定: npm run images:cards -- --out ~/private-images
```

- **安全装置**: 出力先がリポジトリ内にあり `.gitignore` されていない場合、またはリポジトリの `public/` `src/` `docs/` `dist/` などの配下の場合は、スクリプトが**中断**します。リポジトリ内の `.gitignore` 済みの場所(既定の `image-out/`)は許可しますが、`npm run verify:private` が警告を出します(リポジトリの外を推奨)。
- 個人用ビルドが読む `src/data/private/<db>.images.json`(個人用パスの索引)は従来どおりリポジトリ内の `.gitignore` 済みの場所に作られます(公開物には入りません)。出力先とは別の場所です。
- `.private-salt` は出力先に作られます。出力先を変えると新しい鍵が作られて個人用パスが変わるため、既存の出力先を引き続き使うか、`.private-salt` ごと移してください。

**画像の枚数・有無は公開側から推測できない**

公開JSON・公開HTML・ビルド成果物(`dist`)・コミットされるメタ情報のどこからも、個人用画像の**枚数・有無**が分からないようにしています。

| 以前出ていたもの | 対応 |
|---|---|
| 行データの `imageCount`(衣装・衣装種類・資料・カード・漫画) | 削除。データには**公開用画像のパス**(`publicImages`)だけを持つ |
| `*.meta.json` の `images`(枚数・容量・取得数)と `counts.withImages` | 削除。統計は出力先の `report.<db>.json`(公開しない)にだけ書く |
| `cards.meta.json` の「画像設定済み」列の入力数 | 入力数を非掲載(「画像の有無」の代理指標になるため) |
| 詳細ページの「画像 (N枚)」・ギャラリー | **個人用ビルド**(`PUBLIC_R2_PRIVATE_BASE_URL` あり)で、かつ画像のある行だけ表示。公開ビルドでは公開用画像のある行にしか出ません |
| 一覧のプレースホルダーの「画像 N 枚(個人用)」「画像(個人用)」「画像なし」 | 公開ビルドは何も表示せず、個人用ビルドだけ「画像なし」を表示 |
| 一覧の「画像ありのみ」(`withImages=1`) | **この環境で実際に表示できる画像が1件でもあるときだけ**チェックボックスを表示(公開ビルドで個人用画像だけの場合は非表示) |
| 楽曲DBのメタ情報の「アートワーク」列の入力数 | 個人用の列は入力数を非掲載 |

- 画像の枚数は、画像のパス索引(`src/data/private/<db>.images.json`)を取り込む個人用ビルドの中だけで数えられます。公開ビルドでは索引の取り込み自体が定数分岐で除かれます。
- `npm run verify:private` が次を検査します: 公開JSON・コミット済みデータに `imageCount` / `withImages` / `hasImage` などのキーや `images` 集計が無いこと、`dist` に「画像 N 枚(個人用)」等の枚数表記が無いこと、ギャラリーが「公開用画像のある行」以外のページに出ていないこと(`docs/manifests/<db>.public.json` と照合)。
- 注意: **過去のコミット履歴には以前の `imageCount` や画像統計が残っています**。履歴まで秘匿が必要な場合は、履歴の書き換え(公開前のリポジトリ作り直し等)が別途必要です。`imageCredit`(「画像提供」列の提供者名)は画像の有無を示す文字列ではないため残していますが、気になる場合は列ごと非公開にできます。

### URL設計

- `/costumes/`(一覧) / `/costumes/<行ID>/`(詳細) / `/costume-types/`(衣装の種類一覧) / `/costume-types/<種類ID>/`(詳細)
- 一覧のクエリ: `q`(検索) / `kind`(表示種別) / `variant`(通常・アナザー) / `year` / `sort`(new・old・name・chara) / `storyOnly=1` / `withImages=1`(個人用ビルドか公開用画像があるときだけ表示) / `tag` / `media` / `character` / `unit`(複数指定はカンマ区切り) / `type=<種類ID>`・`series=<シリーズID>`(絞り込みバナー付き) / `page`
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
  - 画像は行ページ本文の画像ブロック。サンプル20行・33枚で取得失敗 0、元 86MB → 変換後 1.7MB(1枚約53KB)。全件でも数十MB規模と推定(未検証。枚数は秘匿のため記載しません)
  - 雑録の画像は公開用です。公開用のパスは `documents/<行ID>/<連番>.webp`。個人用に残す画像だけ `privateImages` に書きます

### データ構造と結合

- キャラクターは**名前**で結合(`characters`)。「キャラクター詳細」リレーション + 「タグ」列に混ざっているキャラ名を合算します
- ユニット: キャラクターのユニット + 「タグ」列に混ざっているユニット名
- 「シリーズ」列は**リレーションではなくテキスト**(称号 / LINK / ホワイトデー2022 / 新春！お正月キャンペーン2023 など)なので、`category`(区分)として保持します。シリーズDBに同名があれば `seriesIds` に結合する仕組みですが、現データでは一致が0件でした
- 「タグ」列: 背景・設定資料(385) / アイテム(291) / サイスタ(121) / 設定資料(7) / その他サブキャラ(2)。キャラ名・ユニット名のタグは `characters` / `units` へ振り分けます
- 初出(全行空)・URL(全行空)・衣装名(全行空)・関連キャラクター(全行空)は項目だけ用意してあり、値が入ればそのまま表示されます

### URL設計

- `/documents/`(一覧) / `/documents/<行ID>/`(詳細)
- 一覧のクエリ: `q` / `category` / `sort`(order・name・chara) / `withImages=1`(同上) / `withText=1` / `tag` / `media` / `character` / `unit`(複数指定はカンマ区切り) / `page`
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

## フォト&カードDB

### 入出力

- 公開ビュー: <https://okoge-p.notion.site/70df810a7cb34aae81a26299fa787c84?v=7c3921c1f1d84807acb62adbfbdd102b>
- スクリプト: `npm run import:cards`(`scripts/import-notion-cards.mjs`)。公開ビューから全件取得できたため CSV フォールバックは使っていません
  - 出力: `src/data/cards.json`(7,944件・約5.9MB。一覧用の配信は約4.7MB・gzip転送で約1.0MB) / `cards.meta.json`
  - 画像は行ページ本文を1枚ずつ読んで集めるため、約8,000リクエスト・十数分かかります。画像を触らず構造だけ更新したいときは `npm run import:cards -- --no-page-images`(画像の収集を省略します)
  - `npm run import:characters` / `import:stories`(シリーズ) / `import:costumes` を**先に**実行してください(キャラクター名・シリーズ名・日付・立ち絵の紐づけを再計算するため)
- 画像: `npm run images:cards`(全件) / `npm run images:cards:sample`
  - 実測: 画像のある行はごく少数。全件取得しても取得失敗 []、元 17MB → WebP 変換後 0.8MB でした(サンプル実行が実質全件。枚数は秘匿のため記載しません)
  - **カード画像は常に個人用**(`forcePrivate`)。`src/data/image-visibility.json` で公開にはできず、公開サイトのデータ・HTMLにパスも入りません。R2 の個人用バケットへのアップロード手順は「衣装＆立ち絵DB」と共通です

### データ構造と結合(7,944件)

- シリーズ(イベント・ガシャ)は**短ID**で結合(`seriesIds`、7139件に付与。複数シリーズに属するカードもあります)。表示用に `seriesNames` も持ちます。初出日 `date` はシリーズDBの最古の日付から再計算(「初出（手動入力）」があればそちらを優先)
- キャラクターは名前で結合(`characters`=登場、`mainCharacters`=メイン)。ユニットはキャラクターのユニットから算出
- **「衣装詳細」リレーションの先は衣装＆立ち絵DBではなく衣装種類DB**です(`costumeTypeIds`。全件に付与)。衣装＆立ち絵DB側の紐づけは、立ち絵側の「関連フォト&カード詳細」から逆引きして `costumeIds` に持ちます(560カード分)
- 関連カードは自己リレーション(`relatedIds`、短ID)

### ページとURL設計

- `/cards/`(一覧) / `/cards/<カードID>/`(詳細)。一覧は一覧ページを開いたときに `/data/cards.json` を遅延取得します(詳細は静的HTML)。`PUBLIC_GAS_CARDS_API_URL` を設定すればAPI優先・失敗時は静的JSONに戻ります(画像パスはデータに含みません)
- 一覧のクエリ: `q` / `sort`(new・old・series・rarity・chara・name) / `rarity` / `media` / `character` / `unit`(複数指定はカンマ区切り) / `withImages=1`(同上) / `withCostume=1` / `withRole=1` / `series=<シリーズID>` / `costume=<立ち絵ID>` / `costumeType=<衣装種類ID>` / `page`
- イベント・ガシャ単位の表示: シリーズ詳細ページ(`/series/<ID>/`)に「関連するフォト＆カード」を追加し、`/cards/?series=<ID>` で絞り込めます。カード詳細からは所属シリーズへ、衣装の種類ページからは `/cards/?costumeType=<ID>` へ辿れます

### 外部リンク・第三者著作物

- 「Wiki URL」は非公式Wikiへのリンクで、カード詳細に第三者サイト注記付きで表示します(`rel="noopener noreferrer"`・別タブ)。リンク切れの検査は `npm run check:links` と同様に今後対象へ追加できます(今回は全件の死活確認は未実施)
- カード名・テキスト(台詞)・画像は公式ゲームの内容で、権利は各権利者に帰属します。画像は公開サイトに出さない運用です

### フォト&カードDBの列 (全 46 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 劇中劇 役名 | text | 移植 | `role` | 劇中劇カードの役名 | 392/7944 |
| 画像設定済み | checkbox | 無視 |  | 運用用チェックボックス (Notion 内の作業管理)。画像の有無・件数は公開データに載せないため入力数も記載しない | - |
| 関連フォト&カードDB詳細 | relation | 移植 | `relatedIds` | 自己リレーション (関連カード。短ID) | 560/7944 |
| 衣装名（手入力） | text | 移植 | `costumeName` | 手入力の衣装名 (数式「衣装名」は無視) | 2057/7944 |
| メインキャラクターNo | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| 初出（手動入力） | date | 移植 | `date` | 手動入力の初出日。無ければシリーズDBの最古の日付から再計算 | 1513/7944 |
| 劇中劇場面 | checkbox | 移植 | `playScene` | checkbox (劇中劇の場面カードか) | 904/7944 |
| ツアマスカード種別 | select | 移植 | `tourType` | select (コスチューム / アクセサリー / サポート / SPアピール) | 29/7944 |
| キャラクター詳細 | relation | 移植 | `characters` | リレーション → キャラクターDB。キャラクター名で保持 | 7939/7944 |
| 衣装タグ | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| ツアマスカード識別番号2 | text | 移植 | `tourNo2` | ツアマスのカード識別番号の素の値 | 28/7944 |
| order（レアリティ） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| アイドル衣装 | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| キャラクターNo | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| 月 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| 初出（シリーズ） | rollup | 派生(再計算) | `date` | ロールアップ。シリーズDBの日付から再計算 | 0/7944 |
| ツアマスカード識別番号1 | text | 移植 | `tourNo1` | ツアマスのカード識別番号の素の値 | 28/7944 |
| ユニット | rollup | 派生(再計算) | `units` | ロールアップ。キャラクターDBのユニットから算出 | 0/7944 |
| 衣装名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| メインキャラクター | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| シリーズ詳細（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| 衣装名（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| テキスト | text | 移植 | `text` | カードのテキスト (台詞・説明) | 7924/7944 |
| フォト＆カード名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| レアリティ | select | 移植 | `rarity` | select (N / N+ / R / R+ / SR / SR+ / SSR / SSR+ / EX / CP) | 7944/7944 |
| データ更新済み | checkbox | 無視 |  | 運用用チェックボックス (Notion 内の作業管理) | 7943/7944 |
| 衣装詳細 | relation | 移植 | `costumeTypeIds` | リレーション → 衣装種類DB (短ID)。衣装＆立ち絵DBではなく衣装種類DBを指す | 7944/7944 |
| Wiki URL | url | 移植 | `wikiUrl` | 外部リンク (非公式Wiki)。第三者サイト | 7915/7944 |
| 初出 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| シリーズ名（検索用） | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| 関連キャラクター | multi_select | 移植 | `relatedCharacters` | multi_select | 519/7944 |
| メディア | select | 移植 | `media` | select (モバエム / エムステ / サイスタ / ツアマス) | 7944/7944 |
| ツアマスカード識別番号（並び替え用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| メインユニット | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| チェンジ済み | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| シリーズ詳細 | relation | 移植 | `seriesIds / seriesNames` | リレーション → シリーズDB (イベント・ガシャ単位)。短IDで保持し、表示用に名前も付与 | 7139/7944 |
| 登場キャラクター | rollup | 派生(再計算) |  | ロールアップ | 0/7944 |
| ツアマスカード識別番号 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| 衣装詳細（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| チェンジ状態 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| メインキャラクター詳細 | relation | 移植 | `mainCharacters` | リレーション → キャラクターDB。キャラクター名で保持 | 7933/7944 |
| 年代 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/7944 |
| キャラクター | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/7944 |
| シリーズ名 | formula | 派生(再計算) | `seriesNames` | 数式。シリーズDBから再計算 | 0/7944 |
| 名前 | title | 移植 | `name` | タイトル列 (例: 【企む狐の眼差し】蒼井 享介) | 7944/7944 |
| 備考 | text | 移植 | `note` |  | 145/7944 |

## 漫画DB・漫画作者DB

### 入出力

- 公開ビュー(漫画DB): <https://okoge-p.notion.site/4b0d995af9f24b8bb35ad5e2f72a82ad?v=b2b2cb88e47a4aed832b3e5a0f367d57>
- 公開ビュー(漫画作者DB): <https://okoge-p.notion.site/b879d0c721c94f4d80fd4847bd548027?v=87990f0423ad42fa97966571ebc16530>
- スクリプト: `npm run import:manga`(`scripts/import-notion-manga.mjs`)。両DBを一度に取り込みます。事前に `import:characters` / `import:stories`(シリーズ) を実行してください(キャラクター名・ユニット・シリーズ名と日付を再計算するため)
  - 出力: `src/data/manga.json`(2,456件・約1.3MB) / `manga.meta.json`、`src/data/manga-authors.json`(18名) / `manga-authors.meta.json`
- **CSV は補助です**: `npm run import:manga -- --csv <ファイル>` を付けたときだけ、公開ビューにない行・列を CSV から補います(付けなければ公開ビューだけで完結します)。現在コミットしているデータは CSV 補完込みです
  - 公開ビュー(Notion の公開キャッシュ)は CSV 書き出しより古く、**47行**(ポプマスまんが・第○話など)と **「場面」「関連キャラクター」列**がありません。CSV の「漫画DB」ファイルIDとビューURLのIDは別の値ですが、名前で突き合わせて補完します(同名は出現順で対応)
  - 公開ビューには本文のない空白行が144行あり、取り込まない
  - CSV だけにある行のIDは `x` + 名前のハッシュで作るため、公開ビューに反映された後は ID が変わります(その場合は CSV 補完なしで再取り込みしてください)
- 画像取得: 公開 Notion は `npm run images:manga`(全件) / `npm run images:manga:sample`。個人用アカウント (SideM 漫画DB) の本文画像は `npm run images:manga:notion`(`scripts/link-notion-manga-images.mjs`)。アップロードは `npm run images:private:upload`。公開 JSON にはパスを書かない
  - 画像が入った場合のために、個人用ビルドの詳細ページに画像ギャラリーを用意してあります(公開ビルドでは枚数・有無とも出しません)
  - **漫画の画像は常に個人用**(`forcePrivate`)。公開サイトのデータ・HTMLにパスは入りません

### データ構造と結合

- 漫画 ↔ 作者: 漫画の「担当作家詳細」リレーションを `authorIds`(短ID)で保持し、表示用に `authorNames` も持ちます。画面では「漫画作者」と表示します。作者ページは作者IDから漫画を逆引きします(`/stories/?type=manga&author=<作者ID>`)
- シリーズは短IDで結合(`seriesIds`)。初出日 `date` は「初出（手動入力）」があればそれ、なければシリーズDBの最古の日付
- キャラクターは名前で結合(`characters`=登場、`mainCharacters`=メイン)。ユニットはキャラクターのユニットから算出
- 作者の `characters` / `units` は「担当ユニットキャラクター詳細」リレーションから

### ページとURL設計

- 一覧はストーリーまとめに統合: `/stories/?type=manga`(漫画の一覧) / `/manga/<ID>/`(詳細) / `/manga-authors/`(作者一覧) / `/manga-authors/<ID>/`(作者詳細)
- `/manga/`(旧一覧)は転送ページです。`legacyMangaQuery`(`src/lib/story-manga.ts`)で旧クエリを読み替えて `/stories/?type=manga&...` へ移動します(JavaScript が無い環境は3秒後に `/stories/?type=manga` へ。`noindex`)
  - `q` `author` `scene` `character` `unit` `series` はそのまま、`tag`→`mangaTag`、`media`(旧は複数指定可)→先頭の1つ、`withLink=1`→`archive=yes`、`sort` は `old` `name` `author` を引き継ぎ(`order` と `withAuthor` は統合後に無いので捨てる)
- 一覧は `/data/manga.json` をストーリーまとめを開いたときに遅延取得します(詳細は静的HTML)。`PUBLIC_GAS_MANGA_API_URL` を設定すればAPI優先・失敗時は静的JSONに戻ります(作者は `PUBLIC_GAS_MANGA_AUTHORS_API_URL`。ビルド時に取得)
- 詳細ページの媒体・漫画タグ・場面・キャラクター・ユニットのリンク先は `/stories/?type=manga&<条件>`。一覧のポップアップ/別ウィンドウ/同じ画面の開き方は、ストーリーと同じく漫画の詳細にも効きます
- シリーズ詳細(`/series/<ID>/`)の「関連する漫画」から `/stories/?type=manga&series=<ID>` で絞り込めます(「含まれるストーリー」は `type=story`)
- ナビゲーションの「漫画」(漫画アイコン)は `/stories/?type=manga` へのリンクで、ストーリー・シリーズの並びに移しました。データまとめ入口ではストーリーのカードの下に、シリーズと並べてサブ項目として置いています。漫画の詳細・漫画作者のページでは「漫画」をアクティブ表示します
- 種別アイコン: 一覧カード・詳細ページのタイトル横に表示します(`src/lib/entry-icon.ts`)。漫画と大カテゴリ「雑誌」は `manga.svg`、大カテゴリ「リアルイベント」は `performance.svg`、その他のストーリーは `story.svg`。ナビ・一覧見出しの「ストーリーまとめ」は `dictionary.svg`。

### 外部リンク・第三者著作物

- 「アーカイブURL」は漫画の閲覧先(第三者サイト)で、詳細ページに「アーカイブ(外部サイト)」として別タブ(`rel="noopener noreferrer"`)で開くリンクを出します。ドメイン内訳: asobistory.asobistore.jp 2,192 / idolmaster-official.jp 150 / x.com 66。リンク切れの死活確認は未実施です(`check:links` の対象には未追加)


### 漫画 × X ポストの自動紐づけ (`xPostUrl`)

メディアが「ポプマス」「サイスタ」の漫画 (2026-12-05 時点で 244 件: ポプマス 94 / サイスタ 150) に、公式アカウントの漫画投稿 (X のポスト) へのリンクを設定します。画像・本文は転載せず、**ポストの URL だけ**を持ちます。

| メディア | 公式アカウント | 本文の目印 |
|---|---|---|
| ポプマス | [@imas_poplinks](https://x.com/imas_poplinks) | 「ポプマスまんが更新」 |
| サイスタ | [@SideM_GS](https://x.com/SideM_GS) | 「よんこまさいどえむ」 |

- 現状の把握: ポプマス 66 件は、アーカイブURLに既に `x.com/imas_poplinks/status/...` が入っています (これを X リンクとして扱い、上書きしません)。サイスタ 150 件のアーカイブURLは公式サイト `idolmaster-official.jp/sidem/comic` です。日付 (`date`) は `YYYY-MM-DD` が 219 件、空が 25 件 (第○話『…』だけの名前のポプマス漫画で、日付がないため紐づけ対象外)
- 保存先: **`src/data/manga-x-links.json`** (コミットされる対応表 `{ "links": { "<漫画ID>": { "url", "postedAt", "account", "method" } } }`)。漫画データ `manga.json` は `import:manga` が毎回作り直し、シート/Notion へ書き戻す権限も前提にしないため、別ファイルにしてビルド時に `xPostUrl` として合成します (`mergeMangaXLinks`。`/data/manga.json` の配信と `loadMangaAtBuild` の両方)。**漫画データ側に `xPostUrl` (手動入力) があればそちらが優先**で、対応表の行を消せば取り消せます
- 自動化: `npm run sync:manga-x` (`scripts/sync-manga-x-links.mjs`)。環境変数 **`X_BEARER_TOKEN`** (X API v2 のベアラートークン) があるときだけ動き、無ければ何もせず正常終了します。GitHub Actions は `.github/workflows/sync-manga-x-links.yml` (毎週月曜 04:00 JST と手動実行。シークレット `X_BEARER_TOKEN` を登録。差分があるときだけ PR を作成)
  - `--fixture <file>`: API の代わりに JSON のポストを使う (手元確認・テスト用。`tests/fixtures/manga-x-posts.json`) / `--dry-run`: ファイルを書かない / `--endpoint search`: 全期間検索
- 取得元 (`scripts/lib/x-posts-source.mjs`): 公式 API だけを使います (スクレイピング・認証回避はしません)。既定の `timeline` (`GET /2/users/:id/tweets`) は**直近 3,200 件までしか遡れない**ため、古い漫画は取れない場合があります。その場合は `--endpoint search` (`GET /2/tweets/search/all`。対応する契約プランが必要) を使います。取得範囲より前の漫画は「範囲外」として記録します
- 紐づけ規則 (`src/lib/manga-x-links.ts`・純粋関数・`tests/manga-x-links.test.mjs`)
  1. 対象は「ポプマス」「サイスタ」の漫画で、日付が `YYYY-MM-DD` のもの。既に X のリンクがある漫画は触らない
  2. 候補は、公式アカウントのポストで、本文に目印を含み、**投稿日 (JST 換算) が漫画の日付と同じ**もの。前後 1 日のポストは話数かタイトルが一致するときだけ
  3. 本文の「第N話」が漫画と食い違う候補は外す。タイトル (「」『』の中) 一致 2 点 + 話数一致 1 点で、唯一の最高点なら採用 (`method`: `episode+title` / `title` / `episode`)
  4. 一致の手がかりが無いときは、同じ日・同じ媒体の漫画も候補ポストも 1 件ずつのときだけ採用 (`date-unique`)
  5. それ以外 (同点の候補が複数・同じポストが複数の漫画に当たる など) は**設定せず**、`src/data/manga-x-links.review.json` に「要確認」として候補 URL つきで出力
- 表示: 一覧カード下部と詳細ページに「Xの投稿へ」(別タブ・`rel="noopener noreferrer"`)。アーカイブURLが X のポストそのものの漫画は、「Xの投稿へ」に一本化します (アーカイブの枠は出さない)
- 埋め込み: 詳細ページでは、同じ判定 (`mangaXLinkView`) で出る X のポストを X 公式の埋め込み (blockquote + `widgets.js`) で表示します。`widgets.js` は埋め込みがある詳細ページだけ、ページの読み込み後・埋め込みの近くまでスクロールされてから読み込みます。読み込み前・ブロック等で描画できないときは「Xの投稿へ」リンクがそのまま残ります。一覧カードは埋め込まずリンクのままです
- 制約: `PUBLIC_GAS_MANGA_API_URL` を使う場合、一覧 (クライアント側の取得) には対応表が合成されません (ビルド時に生成する詳細ページには合成されます)。API 側に `xPostUrl` 列を持たせるか、静的 JSON を使ってください
- **壊れたURLが1件**あります(`9029af580a67`: 元の値 `er/r2zmgkdzeo4w38y/520/1`。先頭が欠けた相対パス)。勝手に補正せず、リンクにせず元の値を表示しています
- 漫画のタイトル・あらすじ・画像は公式コンテンツで、権利は各権利者に帰属します。作品本体はこのサイトに掲載していません

### 漫画DBの列 (全 33 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| キャラクター詳細 | relation | 移植 | `characters` | リレーション → キャラクターDB (名前で保持) | 2410/2555 |
| キャラクター | rollup | 派生(再計算) |  | ロールアップ。キャラクター詳細から | 0/2555 |
| メインユニット | rollup | 派生(再計算) |  | ロールアップ | 0/2555 |
| 月 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| ユニット | rollup | 派生(再計算) | `units` | ロールアップ。キャラクターDBのユニットから算出 | 0/2555 |
| メインキャラクター | rollup | 派生(再計算) |  | ロールアップ | 0/2555 |
| 担当作家詳細（データ書き出し用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| アーカイブURL | url | 移植 | `archiveUrl` | 外部リンク (ほぼ asobistory.asobistore.jp 等の第三者サイト) | 2410/2555 |
| 担当作家 | rollup | 派生(再計算) |  | ロールアップ。担当作家詳細から | 0/2555 |
| シリーズ詳細（表示用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| メインキャラクター詳細（データ書き出し用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| メディア | multi_select | 移植 | `media` | multi_select (モバエム / サイスタ / ポプマス) | 2410/2555 |
| シリーズ名（検索用） | rollup | 派生(再計算) |  | ロールアップ | 0/2555 |
| 初出 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| メインキャラクター詳細 | relation | 移植 | `mainCharacters` | リレーション → キャラクターDB (名前で保持) | 2335/2555 |
| order（シリーズ） | rollup | 派生(再計算) |  | ロールアップ | 0/2555 |
| 担当作家詳細 | relation | 移植 | `authorIds / authorNames` | リレーション → 漫画作者DB (短ID) | 2260/2555 |
| シリーズ詳細 | relation | 移植 | `seriesIds / seriesNames` | リレーション → シリーズDB (短ID)。表示用に名前も付与 | 2362/2555 |
| 登場キャラクター | rollup | 派生(再計算) |  | ロールアップ (キャラクターのアイコン画像) | 0/2555 |
| タグ | multi_select | 移植 | `tags` | multi_select (漫画 / 雑誌P / 親族・関係者 など) | 858/2555 |
| 初出（シリーズ） | rollup | 派生(再計算) | `date` | ロールアップ。シリーズDBの日付から再計算 | 0/2555 |
| order（メディア） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| テキスト | text | 移植 | `text` | あらすじ | 14/2555 |
| 担当作家名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| 備考 | text | 移植 | `note` |  | 113/2555 |
| 初出（手動入力） | date | 移植 | `date` | 手動入力の初出日。無ければシリーズDBの最古の日付から再計算 | 212/2555 |
| シリーズ名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| メディアNo | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| order | number | 移植 | `order` | 元DBの並び | 2378/2555 |
| シリーズ詳細（データ書き出し用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| 年代 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| キャラクター詳細（データ書き出し用） | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/2555 |
| 名前 | title | 移植 | `name` | タイトル列 (例: 「握野 英雄　「こえー!じゃなくてかっけー!がイイ!」」) | 2411/2555 |

### 漫画作者DBの列 (全 7 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力率 |
|---|---|---|---|---|---|
| 担当ユニットキャラクター詳細 | relation | 移植 | `characters` | リレーション → キャラクターDB (名前で保持) | 17/18 |
| 備考 | text | 移植 | `note` | 担当ユニット・担当期間のメモ | 15/18 |
| タグ | multi_select | 移植 | `tags` | multi_select (作家名など) | 18/18 |
| 作家名 | formula | 無視 |  | 数式 (表示用に整形された値。素のプロパティから表示側で整形する方針) | 0/18 |
| メイン担当ユニット | rollup | 派生(再計算) | `units` | ロールアップ。キャラクターのユニットから算出 | 0/18 |
| よみがな | text | 移植 | `reading` |  | 18/18 |
| 名前 | title | 移植 | `name` | タイトル列 | 18/18 |

## コンサートライトDB(SideM公式ライト・必要電池リスト)

### 入出力

- 公開ビュー: <https://okoge-p.notion.site/190b0b837a5b80e6a748cac943fd5fa9?v=1b1b0b837a5b8025b8e8000ca0f1d6db>
- スクリプト: `npm run import:lights`(`scripts/import-notion-lights.mjs`)。出力は `src/data/lights.json`(37件) / `lights.meta.json`
- **CSV は使っていません**(公開ビューだけで完結します)。添付CSV(36件)より公開ビュー(37件)のほうが新しく、CSV にない「IWSF2026 公式マルチカラーライト」を含みます。「一覧表表示対象外」も CSV は10件、公開ビューは12件です
- 画像取得: `npm run images:lights`。ライトのイラストは**公開用**として扱い、一意の添付ファイル23枚(元386KB → WebP 約145KB)を `<出力先>/public/lights/<添付ID>.webp` に出力します(リポジトリにはコミットせず、コミットするのは `docs/manifests/lights.public.json` だけ)。R2 公開バケットへのアップロード手順は「衣装＆立ち絵DB」と共通です。`PUBLIC_R2_BASE_URL` 未設定、またはR2に未配置のときはプレースホルダー表示です。行ごとに同じ汎用イラストを共有しているものが多く、行数(37)より画像数(23)が少なくなります

### データ構造 (2DB構成: 大種別DB + 個別ライトDB)

- **親: ライト大種別DB (`src/data/lights.json`, 37件)** — イベント/シリーズ単位のライト種別と、共通の必要電池 (`batteries: [{ "type": "LR44", "count": 3 }]`)・ドライバー要否 (`needsDriver`)・ライト種別 (`kinds[]`)・カラータイプ (`colorType`)・タイプ (`type`)・イラスト (`image`) を保持します
- **子: 個別ライトDB (`src/data/light-items.json`, 正本は Google スプレッドシート + GAS)** — 親ライト種別の配下にぶら下がる個別ライト(ユニット別 / アイドル別 / 属性別 / その他単一)を保持します。電池・ドライバーは原則として親の値を継承し、親と異なる個別商品だけ上書き列で指定できます
- **未登録シリーズのフォールバック**: 個別ライトDBに1件も登録されていない親シリーズは、画面側で自動的に「親ライト1件 = 仮の1項目」として扱われるため、全37シリーズを一度に埋めなくても段階的に整備できます
- 「必要電池」「略称（表記用）」は数式列のため取り込まず(無視)、素の列(電池・必要数・ドライバー・略称)から表示側で同じ見え方を再現しています(CSV と照合して不一致0件)

### ページとURL設計

- `/lights/`(一覧) / `/lights/<ID>/`(詳細)。既存URLとの互換性を維持しています
- 一覧は `/data/lights.json` と `/data/light-items.json` を一覧ページを開いたときに遅延取得します。`PUBLIC_GAS_LIGHTS_API_URL` / `PUBLIC_GAS_LIGHT_ITEMS_API_URL` を設定すれば API 優先・失敗時は静的 JSON に戻ります
- 一覧のクエリ: `q` / `sort`(battery・kind・new・old・name) / `kind` / `battery` / `color` / `type` / `driver=1`(ドライバー必須のみ) / `listed=1`(一覧表の対象のみ) / `character=<キャラ名>` / `unit=<ユニット名>` / `attribute=<属性>` / `page`
- 選択・電池集計モード (`/lights/?mode=calc`, 任意で `&series=<親ID>`):
  - 振り分け種別・ユニット(複数)・アイドル(複数、ユニット連動)・属性・ライト種別・電池型番・キーワードで絞り込み、各ライトの本数 (`0〜99`) を選択して電池型番ごとの**純粋な必要個数**・内訳・ドライバー要否をリアルタイム集計します(ステートレス設計・`localStorage` 不使用)
  - 持ち物リスト出力モーダルから、**CSV ダウンロード**(UTF-8 BOM付き、将来のCSV復元用に `ライトID` 列を含む)・**印刷用 PNG 画像生成**(純 Canvas API、A4縦 `1240×1754px`・白背景・チェック枠付き表形式・複数枚自動分割)・**ブラウザ印刷 (`window.print()` + `@media print`)** に対応しています。ライト以外の追記は任意の自由メモ欄1つのみです
- 元Notionのビューとの対応: 「電池別」= 並び順「電池別」+「一覧表の対象だけ」、「ライト別」= 並び順「ライト別」+「一覧表の対象だけ」、「All（画像）」「All（詳細）」= 既定表示(全件・カード)。電池の型番・ライト種別ごとに見出しを挿入します
- 詳細ページ (`/lights/<ID>/`): 親ライトの仕様、紐づく個別ライト一覧(色ドット・振り分け種別・キャラクター/ユニット詳細へのリンク・個別電池上書き注記・参考商品URL)、電池の型番から `/lights/?battery=<型番>`、同じ関連イベントのライト一覧
- 相互リンク: キャラクター詳細 (`/characters/<ID>/`) から `/lights/?character=<名前>`、ユニット詳細 (`/units/<ID>/`) から `/lights/?unit=<名前>` へ遷移できます

### 個別ライトDB (Google スプレッドシート + GAS) の作り方と運用

正本は **Google スプレッドシート (+ GAS)** で管理し、ローカル CSV / `src/data/light-items.json` は叩き台・静的フォールバックとして使います。初期状態の `src/data/light-items.json` には動作確認用の代表5シリーズ(70件: 10thユニット16 / 10th個人49 / プロミ2019属性3 / MOIW2025単一1 / イワシバングル単一1)を同梱しています。

#### 1. 叩き台 CSV を生成して Google スプレッドシートへ取り込む

```bash
# 全37シリーズ分の叩き台 CSV (UTF-8 BOM付き) を生成 (既定: image-out/light-items-seed.csv)
npm run lights:seed-csv

# 特定シリーズだけ生成する場合
npm run lights:seed-csv -- --series c122c96b766a,db01ec70fc45 --out /tmp/seed.csv

# 動作確認用の代表5シリーズだけ生成する場合
npm run lights:seed-csv -- --sample
```

Google スプレッドシートで新規シート(シート名例: `light_items`)を作成し、「ファイル → インポート → アップロード」から生成した CSV を取り込んでください。不要な行の削除・出演ユニット/アイドルに合わせた絞り込み・属性別/色別の書き換えをスプレッドシート上で行います。

#### 2. Google スプレッドシートの列構成 (1行目ヘッダー)

1行目のヘッダーには**英字キー**をそのまま使うことを推奨します(GAS の汎用スクリプトでそのまま JSON 化できるため)。CSV 取り込みスクリプトおよびクライアント側の正規化処理は**日本語別名ヘッダー**にも対応しています。

| 列 | 1行目ヘッダー (GASキー) | 日本語別名 | 必須 | 型 / 許可値 | 入力例 | 説明 |
|---|---|---|---|---|---|---|
| A | `id` | `ライトID` | **必須** | 文字列 (一意) | `c122c96b766a-u05` | 安定した固定ID。将来の CSV インポート/エクスポート照合キーになるため、公開後は極力変更しない |
| B | `seriesId` | `親ID` | **必須** | 文字列 | `c122c96b766a` | 親ライト種別DB (`src/data/lights.json`) の `id` |
| C | `seriesName` | `親シリーズ名` | 参照用 | 文字列 | `10th ユニットコンサートライト` | スプレッドシート編集時の見やすさ用 (サイト側では無視し親DBから自動参照) |
| D | `variantType` | `振り分け種別` | **必須** | `ユニット` / `アイドル` / `属性` / `その他` | `ユニット` | 展開区分 (`個人` と書いても `アイドル` に自動変換) |
| E | `label` | `個別名` | 任意 | 文字列 | `W` | カード・選択UIで見出しになる短い名前 (空欄時は対象キャラ/ユニット/属性から自動補完) |
| F | `name` | `正式名` | 任意 | 文字列 | `10th 公式コンサートライト 【天道 輝】` | 正式な個別商品名 (空欄時は「親略称 (個別名)」を表示側で組み立て) |
| G | `units` | `対象ユニット` | 任意 | 文字列 (複数可・カンマ区切り) | `W` | `units.json` の `name` と一致させる。`variantType=アイドル` で空欄ならキャラクターDBから自動補完 |
| H | `characters` | `対象キャラクター` | 任意 | 文字列 (複数可・カンマ区切り) | `天道 輝` | `characters.json` の `name` と一致させる (スペースも合わせる) |
| I | `attribute` | `対象属性` | 任意 | `フィジカル` / `インテリ` / `メンタル` 等 | `フィジカル` | 属性別ライトやアイドル別ライトの属性。`variantType=アイドル` で空欄ならキャラクターDBから自動補完 |
| J | `color` | `カラー` | 任意 | `#rrggbb` | `#eab308` | 発光色の目安 (色ドット表示に使用。空欄可) |
| K | `batteryType` | `電池上書き` | 任意 | 文字列 | `CR2032` | **親ライトと異なる電池型番のときだけ入力** (通常は空欄 = 親DBの電池を継承) |
| L | `batteryCount` | `電池必要数上書き` | 任意 | 数値 | `2` | **親ライトと異なる必要個数のときだけ入力** (通常は空欄 = 親DBを継承) |
| M | `needsDriver` | `ドライバー上書き` | 任意 | `TRUE` / `FALSE` | `TRUE` | **親ライトと異なる場合だけ入力** (空欄 = 親DBを継承) |
| N | `order` | `並び順` | 任意 | 数値 | `5` | シリーズ内の並び順 (空欄時はアイドルNo / ユニットNo / `9999`) |
| O | `shopUrl` | `商品URL` | 任意 | URL (`http`/`https`) | `https://shop.asobistore.jp/products/detail/...` | アソビストア等の参考ページURL (任意) |
| P | `note` | `備考` | 任意 | 文字列 | `属性3本セットの1本` | セット販売・会場限定などの補足メモ |

#### 3. GAS Web API の設定例

スプレッドシートの「拡張機能 → Apps Script」に以下を貼り付け、「ウェブアプリとしてデプロイ (アクセスできるユーザー: 全員)」し、発行された URL を環境変数 `PUBLIC_GAS_LIGHT_ITEMS_API_URL` に設定します。

```javascript
function doGet() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('light_items');
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const items = values.slice(1)
    .filter((row) => row[0] && row[1]) // id と seriesId がある行のみ
    .map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
  return ContentService.createTextOutput(JSON.stringify({ items }))
    .setMimeType(ContentService.MimeType.JSON);
}
```

#### 4. ローカルの静的フォールバック (`src/data/light-items.json`) を更新する

GAS を使わずに静的反映したい場合や、フォールバック用 JSON を最新化したい場合は、スプレッドシートから CSV をダウンロード(または GAS URL を直接指定)して取り込みます。

```bash
# スプレッドシートから書き出した CSV を取り込む
npm run import:light-items -- --csv ~/Downloads/light_items.csv

# 公開中の GAS API から直接取り込んで静的JSONを更新する
npm run import:light-items -- --url "https://script.google.com/macros/s/.../exec"
```

取り込み時に親DB (`lights.json`)・キャラクターDB (`characters.json`)・ユニットDB (`units.json`) と照合し、存在しない `seriesId`・未登録の名前・重複 `id` を警告出力します。

### 外部リンク・第三者著作物

- 外部リンク列はありません
- ライトのイラスト(画像)はサイト運営者の自作のため、公開用として扱い、第三者著作物の注記は付けません(一覧・詳細に「自作イラスト」と表示)
- ライトの名称・イベント名・商品名は公式グッズ・イベントに由来するため、これらの権利は各権利者に帰属する旨の注記を残しています

### コンサートライトDBの列 (全 14 列)

| 列名 | 型 | 扱い | 保存先フィールド | 備考 | 入力数 |
|---|---|---|---|---|---|
| 関連初出 | date | 移植 | `date` | date。ライトの初出日 (イベント日) | 36/37 |
| 必要数 | number | 移植 | `batteries[].count` | 電池の必要個数。必要電池の素の値 | 37/37 |
| ドライバー | checkbox | 移植 | `needsDriver` | checkbox (電池交換にドライバーが必要か) | 8/37 |
| 一覧表表示対象外 | checkbox | 移植 | `hiddenInTable` | checkbox。元DBの「電池別」「ライト別」ビューが Yes の行を除外しているため、一覧の既定表示に反映 | 12/37 |
| カラータイプ | select | 移植 | `colorType` | select (単色 / マルチカラー) | 37/37 |
| 電池 | select | 移植 | `batteries[].type` | select (電池の型番: LR44 / CR2032 など)。必要電池の素の値 | 37/37 |
| 略称 | text | 移植 | `shortName` | 一覧用の短い名前 (改行を含むものがある) | 37/37 |
| ライト種別 | multi_select | 移植 | `kinds` | multi_select (コンサートライト / リングライト / バングルライト / マルチカラーライト) | 37/37 |
| タイプ | select | 移植 | `type` | select (ユニット / 個人 / その他) | 37/37 |
| 関連イベント | text | 移植 | `event` | テキスト (リレーションではない)。イベント名の素の値 | 36/37 |
| 必要電池 | formula | 無視 |  | 数式。「電池 x 必要数個」+「※要ドライバー」を組み立てた表示値。素の列 (電池・必要数・ドライバー) から表示側で再現 | 0/37 |
| 略称（表記用） | formula | 無視 |  | 数式。略称の表示用整形 (添付CSVでは略称と全行同一) | 0/37 |
| 画像 | file | 移植 | `image` | ファイル列。ライトのイラスト (公開用として R2 の相対パスを保持) | 37/37 |
| 名前 | title | 移植 | `name` | タイトル列 (公式名称) | 37/37 |

## 楽曲DB / アルバムDB / 楽曲クリエイターDB

### 入出力

- 取得元は **CSV のみ**です(Notion の公開ビューURLは未提供)。ただし楽曲DBの公開ビュー <https://okoge-p.notion.site/14b55d39f1ec49c6a207e271db76ab81> から行IDを補いました(866行)。アルバムDB・クリエイターDBは非公開のため、楽曲CSVのリレーション列「名前 (Notion URL)」の名前→ID対応からIDを復元しています。復元できなかった行は仮IDを振ります(アルバム6件)。
- スクリプト: `npm run import:music -- --songs-csv <楽曲DB.csv> --albums-csv <アルバムDB.csv> --creators-csv <クリエイターDB.csv>`(`scripts/import-notion-music.mjs`)。出力は `src/data/songs.json`(868曲) / `albums.json`(206枚) / `music-creators.json`(213名) と各 `*.meta.json`(列の扱い)。
- CSV に同名のクリエイター行が重複していたものは1件に統合します(警告に出ます)。
- リリース日: 楽曲CSVのロールアップはアルバムの日付と1日ずれる行が多い(タイムゾーン差)ため、**アルバムの日付(複数アルバムは最古)を採用**し、2日以上ずれる場合だけ警告します。
- 数式列は無視し、「作詞・作曲・編曲」などの表示用の文字列は、リレーション・テキスト列から表示側で組み立てます。

### データ構造と結合

- 楽曲 → アルバム(`albumIds`) / 作曲・作詞・編曲(クリエイターID: `composerIds` `lyricistIds` `arrangerIds`。表記の補いは `*Text`) / キャラクター名(`characters`)・ユニット名(`units`)・シリーズ名(`seriesNames`)。結合キーは既存のDBと同じく名前です。
- アルバム → 収録曲(`songIds`)。クリエイター → 担当した曲の件数(`counts`)。詳細ページから関連する楽曲・アルバム・クリエイターへ相互リンクします。
- キャラクター詳細・ユニット詳細に「楽曲一覧で絞り込む」リンクを追加しました(`/songs/?character=<名前>` `/songs/?unit=<名前>`)。
- **個人で持っている楽曲まとめDBとの紐づけ**: CSV にその列はありますが中身が空(リレーションが一件もない)で、構造が分からないため取り込んでいません。構造(または公開ビュー・CSV)をいただければ追加します。

### ページとURL設計

- `/songs/`(一覧) / `/songs/<id>/` / `/albums/` / `/albums/<id>/` / `/music-creators/` / `/music-creators/<id>/`。ヘッダーナビに「楽曲」を追加しました。
- 一覧は `/data/<名前>.json` を開いたときに遅延取得します。`PUBLIC_GAS_SONGS_API_URL` / `PUBLIC_GAS_ALBUMS_API_URL` / `PUBLIC_GAS_MUSIC_CREATORS_API_URL` を設定すればAPI優先・失敗時は同梱JSONにフォールバックします。
- 楽曲一覧のクエリ: `q` / `series` / `unit` / `character` / `solo=1` / `linked=1`(視聴・購入リンクのあるもの) / `sort`(old・new・track・chara・name) / `album=<アルバムID>` / `creator=<クリエイターID>[:composer|lyricist|arranger]` / `page`

### 歌詞とジャケットは個人用

| 項目 | 公開サイト | 個人用ビルド |
|---|---|---|
| 歌詞 | **一切含めない**(JSON・HTML・ビルド成果物とも) | `src/data/private/lyrics.json`(.gitignore)があれば楽曲詳細に表示 |
| アルバム・楽曲のジャケット | **出力しない**(CSVの「アートワーク」列は個人用として捨てる) | R2 個人用バケットから表示(衣装画像と同じ `forcePrivate` 方式) |

- 歌詞の取り込み: `npm run import:lyrics -- --file <json|csv|フォルダ> [--dry-run] [--replace]`(`scripts/import-lyrics.mjs`)。ID または正規化した曲名で突き合わせ、該当なし・同名で決められないものを報告します(歌詞の本文は表示しません)。出力は `src/data/private/lyrics.json` だけで、git にも公開サイトにも入りません。CSV に歌詞列は無いため、歌詞の元データはユーザー側で用意が必要です。
- ジャケットの取り込み(ローカル実行 → R2 個人用バケット):

```bash
# 1. Notion エクスポートのジャケットフォルダを指定して WebP 化 (Node 22 以上と ffmpeg が必要)
npm run images:albums -- --src "/Users/okoge/Downloads/…/SideMアルバムDB" --dry-run   # まず照合結果だけ確認
npm run images:albums -- --src "/Users/okoge/Downloads/…/SideMアルバムDB"             # 出力先は IMAGE_OUT_DIR / --out (既定 image-out/)
# 2. 個人用バケットへアップロード
rclone copy "${IMAGE_OUT_DIR:-image-out}/private/" r2:okoge-private/ --progress
# 3. 個人用ビルド (PUBLIC_R2_PRIVATE_BASE_URL あり) でジャケットが表示される
```

- 想定フォルダ: `<src>/<アルバム名のフォルダ>/<ファイル名>.jpg`。**フォルダ名を主キー**に、NFC/NFD・全角半角・記号・空白を正規化して照合します(優先順: 名前一致 → フォルダ名中のID → 一意な先頭一致 → ルート直置きのファイル名)。画像のファイル名は照合に使いません。複数枚あるフォルダは最大サイズの1枚を採用し(`--all-images` で全部)、突き合わせ不能なフォルダ・ジャケットのないアルバムは `report.albums.json` とコンソールに出ます。
- 楽曲固有の「アートワーク」(96曲)はアルバムのジャケットフォルダとは別物のため、現状は取り込んでいません。

### 視聴・購入リンクとサムネイル(公開側)

- 公開側はジャケットの代わりに、**視聴動画(YouTube 等)・通販のリンクをサムネイル代わり**にします。リンク元データは CSV に無いため、`src/data/music-links.json`(`{ "<楽曲ID or アルバムID>": { "video": "https://…", "shop": "https://…" } }`、http/https のみ)で与え、`npm run import:music` が `video` / `shop` として取り込みます。アルバムの公式URL(`url`)もリンクとして使います。
- 優先順位は 視聴動画 → 通販 → アルバムの公式URL。リンクが一つも無いときは既定の音符アイコンです。
- **YouTube のサムネイル**: 動画IDから `https://i.ytimg.com/vi/<id>/mqdefault.jpg` を `<img referrerpolicy="no-referrer">` で**参照するだけ**です(自サイトへコピー・再配布はしません。iframe 埋め込みもしないので閲覧時に第三者スクリプトは読み込みません)。この画像URLは YouTube の公式に文書化された API ではなく、利用規約上も「動画の紹介・リンク」の範囲で一般に広く使われていますが、将来変更・制限される可能性があります(リスクは低いと判断)。気になる場合は `PUBLIC_MUSIC_VIDEO_THUMBNAILS=false` で画像参照をやめ、再生アイコン付きのリンクカードに切り替えられます。
- 通販サイトの商品画像は取得・転載せず、リンクカード(ホスト名とアイコン)だけを出します。

### 外部リンク・第三者著作物

- 楽曲名・アルバム名・クレジット(作詞・作曲・編曲)・アーティスト名などは、楽曲・商品に由来する第三者の著作物・商標です(一覧・詳細に注記を表示: `MusicNotice.astro`)。歌詞とジャケットは公開しません。
- 外部リンクはすべて `target="_blank" rel="noopener noreferrer"` です。

### 公開側への漏えい検査(`npm run verify:private`)

- git 管理下に歌詞ファイル(`lyrics*.json` 等)・`src/data/private/` が無いこと
- 楽曲・アルバム・クリエイターの公開データ(`src/data/*.json` と `dist/data/*.json`)が**許可したキーだけ**で構成されていること(歌詞・ジャケット系のキー `lyrics` `jacket` `artwork` `cover*` などがあれば不合格)
- 手元に `src/data/private/lyrics.json` がある環境では、歌詞の断片(各曲の長い行)が `dist` のどこにも無いこと
- `dist` に Notion の画像ホスト(`prod-files-secure` `file.notion.so` 等)のURLやジャケット画像らしきファイルが無いこと
- 判定ルール: 「歌詞」「ジャケット」は常に個人用。公開データ(JSON/HTML/dist)に出てよいのは、曲名・クレジット・日付・リンクURL・関連IDだけです。

### 楽曲DBの列 (全 28 列)

| 列名 | 扱い | 保存先フィールド | 備考 | 入力数 |
|---|---|---|---|---|
| 名前 | 移植 | `name` | タイトル列 | 868/868 |
| ID抽出用 | 無視 |  | ID 取り出し用の補助リレーション (中身は固定のページ) | 58/868 |
| RandomID | 無視 |  | 数式 (ランダム表示用の乱数) | 868/868 |
| SideMアルバムDB | 移植 | `albumIds / albumNames` | リレーション → アルバムDB (短ID) | 857/868 |
| trackNo | 移植 | `trackNo` | 収録順 (入力のある曲のみ) | 304/868 |
| よみがな | 移植 | `reading` |  | 291/868 |
| アルバムアートワーク | 個人用(出力しない) |  | ロールアップ (アルバムのジャケット)。公開データに含めない。個人用画像は images:albums で別出力 | - (非公開) |
| アルバムシリーズタグ | 派生 | `seriesNames` | ロールアップ。アルバムの「シリーズ名」から | 821/868 |
| アルバムシリーズ名 | 派生 | `seriesNames` | ロールアップ。アルバムの「シリーズ名」から | 821/868 |
| アルバム名 | 派生 | `albumNames` | ロールアップ。リレーション先のアルバム名 | 857/868 |
| アートワーク | 個人用(出力しない) |  | 楽曲固有の画像 (ジャケット扱い)。公開データに含めない | - (非公開) |
| キャラクター | 派生 | `characters` | ロールアップ。キャラクター詳細から | 774/868 |
| キャラクター詳細 | 移植 | `characters` | リレーション → キャラクターDB (名前で保持) | 774/868 |
| キャラタグテスト | 無視 |  | 数式 (検証用) | 774/868 |
| ソロ楽曲 | 無視 | `solo` | 数式。キャラクターが1人の曲として再計算 (CSVと一致) | 868/868 |
| ユニット | 派生 | `units` | ロールアップ。キャラクターのユニットから再計算 | 774/868 |
| ユニット詳細 | 派生 | `units` | ロールアップ (ユニットのページURL) | 774/868 |
| ランダム表示 | 無視 |  | 数式 | 868/868 |
| リリース日 | 派生 | `date` | ロールアップ。アルバムのリリース日の最古から再計算 | 829/868 |
| 作曲 | 移植 | `composerText` | テキスト。クリエイターDBに紐づかない表記の補い | 316/868 |
| 作曲家詳細 | 移植 | `composerIds` | リレーション → 楽曲クリエイターDB (短ID) | 798/868 |
| 作詞 | 移植 | `lyricistText` | テキスト | 316/868 |
| 作詞・作曲・編曲 | 無視 |  | 数式 (クレジット文字列)。リレーション・テキスト列から表示側で組み立てる | 868/868 |
| 作詞家詳細 | 移植 | `lyricistIds` | リレーション → 楽曲クリエイターDB (短ID) | 798/868 |
| 歌手名表記 | 無視 |  | 数式 (キャラ名+CV表記の連結)。キャラクターDBから表示側で組み立てる | 749/868 |
| 歌手名：ユニット表記 | 移植 | `unitCredit` | checkbox (歌唱表記をユニット名で行う曲) | 868/868 |
| 編曲 | 移植 | `arrangerText` | テキスト | 316/868 |
| 編曲家詳細 | 移植 | `arrangerIds` | リレーション → 楽曲クリエイターDB (短ID) | 791/868 |

### アルバムDBの列 (全 19 列)

| 列名 | 扱い | 保存先フィールド | 備考 | 入力数 |
|---|---|---|---|---|
| 名前 | 移植 | `name` | タイトル列 | 206/206 |
| SideM楽曲整理用DB (1)とのリレーション（SideMアルバムDB） | 無視 |  | 個人の楽曲まとめDB (SideM楽曲整理用DB) へのリレーション。全行空のため紐づけ不能 (構成が分かれば対応) | 0/206 |
| URL | 移植 | `url` | 公式の商品・リリース情報ページ (外部サイト)。公開側ではジャケットの代わりにリンクカードで表示 | 200/206 |
| order | 移植 | `order` | シリーズ内の並び | 123/206 |
| よみがな | 移植 | `reading` | 入力のあるアルバムのみ | 19/206 |
| アルバム名 | 派生 | `name` | 名前と同じ (1件のみ末尾の空白が異なる) | 206/206 |
| アートワーク | 個人用(出力しない) |  | 添付ファイル (ジャケット)。公開データに含めない | - (非公開) |
| シリーズタグ | 移植 | `seriesNames` | 音楽シリーズ名 (ストーリーDBのシリーズとは別。カンマ区切り) | 199/206 |
| シリーズ名 | 派生 | `seriesNames` | シリーズタグと同じ値 | 199/206 |
| シリーズ！ | 移植 | `subSeries` | 商品ラインのシリーズ名 (6種のみ) | 41/206 |
| ジャケット | 個人用(出力しない) |  | ジャケット画像の保存パス。公開データに含めない (個人用は images:albums で出力) | - (非公開) |
| タグ | 無視 |  | 全行空 | 0/206 |
| テキスト | 移植 | `text` | 商品紹介文 (入力は6件) | 6/206 |
| リリース日 | 移植 | `date` | リリース日 | 200/206 |
| ロールアップ | 派生 |  | ロールアップ (収録曲数)。songIds の件数から再計算 | 206/206 |
| ロールアップ 1 | 派生 |  | ロールアップ (全行空) | 0/206 |
| 参加キャラクター詳細 | 移植 | `characters` | リレーション → キャラクターDB (名前で保持) | 197/206 |
| 参加キャラクター詳細 (1) | 派生 | `characters` | 参加キャラクター詳細と同じ値 | 197/206 |
| 収録楽曲 | 移植 | `songIds` | リレーション → 楽曲DB。楽曲側のアルバム参照と突き合わせて収録順に並べる | 200/206 |

### 楽曲クリエイターDBの列 (全 8 列)

| 列名 | 扱い | 保存先フィールド | 備考 | 入力数 |
|---|---|---|---|---|
| 名前 | 移植 | `name` | タイトル列 | 214/214 |
| よみがな | 移植 | `reading` | 入力のあるクリエイターのみ | 67/214 |
| クリエーター名 | 派生 | `name` | 名前と同じ値 | 214/214 |
| 別名義 | 移植 | `aliases` | 別名義 (テキスト) | 4/214 |
| 担当楽曲（作曲） | 派生 | `counts.composer` | リレーション (逆参照)。楽曲側の作曲家詳細から再計算 | 174/214 |
| 担当楽曲（作詞） | 派生 | `counts.lyricist` | リレーション (逆参照)。楽曲側の作詞家詳細から再計算 | 14/214 |
| 日付 | 無視 |  | 全行空 | 0/214 |
| 🎼 SideM楽曲DB | 派生 | `counts.songs` | リレーション (逆参照)。楽曲側のクリエイター参照から再計算 | 161/214 |

## 移植対象DB一覧

| DB | 状態 | ページ | データ / スクリプト | 備考 |
|---|---|---|---|---|
| キャラクターDB | 移植済み | `/characters/` `/characters/<No>/` | `characters.json` / `import:characters` | 画像はリポジトリ内 |
| ユニットDB | 移植済み | `/units/` `/units/<No>/` | `units.json` / `import:characters` | 画像はリポジトリ内 |
| 語録 | 移植済み (PR #5) | `/quotes/` `/quotes/<id>/` | `quotes.json` / `import:quotes` | 関連キャラは名前で結合 |
| ストーリーDB | 移植済み | `/stories/` `/stories/<id>/` | `stories.json` / `import:stories` `images:stories` | リンクは素の値から生成。外部リンクの確認は `check:links`。本文画像は個人用DBから名前+初出日で対応づけ、常に個人用 |
| シリーズDB | 移植済み | `/series/` `/series/<id>/` | `series.json` / `import:stories` `images:series` | `refs` にカード・衣装・漫画DBへの関連IDを保持。本文画像は公開コピーと個人用コピーで取得元が違う |
| 衣装＆立ち絵DB | 移植済み | `/costumes/` `/costumes/<id>/` | `costumes.json` / `import:costumes` `images:costumes` | 画像は R2 (公開用/個人用)。リポジトリには画像を入れない |
| 衣装種類DB | 移植済み | `/costume-types/` `/costume-types/<id>/` | `costume-types.json` / `import:costumes` | 立ち絵の親。タグ・説明文・着用キャラ |
| 資料関係DB | 移植済み | `/documents/` `/documents/<id>/` | `documents.json` / `import:documents` `images:documents` | 画像は公開用 R2 (`publicDbs`) |
| フォト&カードDB | 移植済み | `/cards/` `/cards/<id>/` | `cards.json` / `import:cards` `images:cards` | 画像は常に個人用(R2個人用バケット) |
| 漫画DB | 移植済み | `/stories/?type=manga` (一覧はストーリーに統合) `/manga/<id>/` | `manga.json` / `import:manga` `images:manga` | 漫画作者へのリンク・シリーズ詳細に関連漫画。漫画タグは別枠 (`mangaTag`)。画像は常に個人用 (枚数は非公開)。CSV補完は任意 |
| 漫画作者DB | 移植済み | `/manga-authors/` `/manga-authors/<id>/` | `manga-authors.json` / `import:manga` | 18名。担当した漫画を逆引き |
| コンサートライトDB | 移植済み | `/lights/` `/lights/<id>/` | `lights.json` / `import:lights` `images:lights` | 電池は型番・個数で構造化(将来の電池集計用)。画像は公開用 (自作イラスト・約145KB)。CSVは未使用 |
| 楽曲DB | 移植済み | `/songs/` `/songs/<id>/` | `songs.json` / `import:music` | 歌詞・ジャケットは個人用(公開データに含めない)。公開側はリンクのサムネイル。CSVのみ |
| アルバムDB | 移植済み | `/albums/` `/albums/<id>/` | `albums.json` / `import:music` `images:albums` | ジャケットは常に個人用 (R2 個人用バケット)。CSVのみ・一部は仮ID |
| 楽曲クリエイターDB | 移植済み | `/music-creators/` `/music-creators/<id>/` | `music-creators.json` / `import:music` | 作詞・作曲・編曲の担当曲を逆引き |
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

## Google スプレッドシート運用（正本化・ローカル差分画像同期）

日常のデータ更新は Google スプレッドシートを正本とし、公開 CSV エクスポート URL から静的 JSON を再生成する運用に対応しています。既存の `npm run import:stories` / `npm run import:costumes` 等の Notion 取り込みスクリプトは初回移行用としてそのまま残しています。

### 1. 初回移行用 CSV の生成

既存の `src/data/*.json` から、既存の 12 桁 `id` をそのまま引き継いだ UTF-8 BOM 付き CSV を出力できます（個人用画像・枚数・秘匿情報は一切含みません）。

```bash
npm run sheets:export-seed
# 出力先 (既定: image-out/sheets-seed/。.gitignore 済み):
#   series.csv / stories.csv / costume-types.csv / costumes.csv / call-table.csv
```

出力した CSV を Google スプレッドシートの各タブへインポートし、以降の追加行でも一意の `id`（英数字・ハイフン等、12 桁推奨）を採番して管理します。

### 2. スプレッドシート CSV からの取り込み

```bash
# シリーズ + ストーリー
SHEET_CSV_SERIES_URL="https://docs.google.com/spreadsheets/d/.../export?format=csv&gid=..." \
SHEET_CSV_STORIES_URL="https://docs.google.com/spreadsheets/d/.../export?format=csv&gid=..." \
npm run import:sheets:stories

# 衣装種類 + 衣装＆立ち絵 (メタデータのみ。公開画像は docs/manifests/*.public.json から自動保持)
SHEET_CSV_COSTUME_TYPES_URL="https://docs.google.com/spreadsheets/d/.../export?format=csv&gid=..." \
SHEET_CSV_COSTUMES_URL="https://docs.google.com/spreadsheets/d/.../export?format=csv&gid=..." \
npm run import:sheets:costumes
```

- 共通オプション: `--dry-run`（書き換えずに差分確認）、`--allow-shrink`（10% 超の件数急減時の自動停止を解除）、`--summary-md <path>`（PR / Job Summary 用 Markdown 出力）、`--*-csv <file>`（ローカル CSV 指定）。
- 安全機構:
  - 秘匿列（`imageCount` / `privatePath` / `lyrics` 等）がシートに含まれるとエラー停止します。
  - シートが非公開で HTML（ログイン画面等）が返った場合はエラー停止します。
  - 既存件数から 0 件化または 10% 超の急減を検知するとエラー停止します。
  - `public` 列に `FALSE` を設定した行は公開データから除外されます。
  - 実行後は `npm run check:data` で全 16 DB の整合性・秘匿情報非混入を検査できます。

### 3. ローカル元画像からの差分 WebP 変換・R2 同期

衣装などの画像更新はメタデータと分離し、手元の元画像フォルダから新規・差し替え分だけを差分変換します。

- 元画像の配置（既定: `image-out-src/<db>/`、`--src` または `IMAGE_SOURCE_DIR` で変更可。リポジトリ外推奨）:
  - サブフォルダ形式: `<src>/<db>/<rowId>/1.png`, `2.png` …
  - フラット形式: `<src>/<db>/<rowId>_1.png`, `<rowId>_2.png` …
- 公開範囲は `src/data/image-visibility.json` に従います（`publicDbs` の衣装・衣装種類・雑録は公開用、公式ライトは取り込み側で公開用に固定、それ以外の既定は `private`。`cards` / `manga` は常に `private` 強制）。

```bash
# 衣装＆立ち絵・衣装種類の新規・差し替え画像だけを差分 WebP 化
npm run images:sync:costumes

# 特定 ID だけ再処理する場合
node scripts/sync-local-images.mjs --db costumes --ids 005cb477fa13

# 変換後に rclone copy で R2 へ差分アップロードする場合
RCLONE_PUBLIC_REMOTE="r2:public-bucket" \
RCLONE_PRIVATE_REMOTE="r2:private-bucket" \
npm run images:sync:costumes -- --upload
```

- `<IMAGE_OUT_DIR>/state.<db>.json` に `mtime / size / sha256` を記録するため、変更のない画像は即座にスキップされます。
- 公開対象にした画像がある場合のみ `docs/manifests/<db>.public.json` と `src/data/<db>.json` の `publicImages` が更新されます。個人用画像・枚数は `src/data/private/` と `<IMAGE_OUT_DIR>/` にのみ保存され、git や公開物には入りません。

### 4. GitHub Actions による自動同期（PR 自動作成 → 手動マージ → 自動デプロイ）

`.github/workflows/sync-data.yml` を使うと、PC でコマンドを叩かずに Google スプレッドシートの変更を取り込めます。

#### 事前設定（初回のみ）

1. **Google スプレッドシートの CSV 公開 URL を取得する**
   - スプレッドシート右上の「共有」から「リンクを知っている全員 → 閲覧者」にする（または「ファイル → 共有 → ウェブに公開」で対象シートを CSV 形式で公開）。
   - 対象タブを開いたときのブラウザ URL `https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit#gid=<GID>` から `<SHEET_ID>` と `<GID>` を控える。
   - 公開 CSV エクスポート URL は次の形式:
     ```text
     https://docs.google.com/spreadsheets/d/<SHEET_ID>/export?format=csv&gid=<GID>
     ```
   - シークレットウィンドウでこの URL を開き、ログイン画面 (HTML) ではなく `.csv` がダウンロードされることを確認する。
   - **重要**: 個人用画像のパス・枚数・歌詞など公開してはいけない列はシートに含めないでください（禁止列は取り込み時にエラー停止します）。

2. **GitHub Repository Variables に CSV URL を登録する**
   - リポジトリの **Settings → Secrets and variables → Actions → Variables** タブを開く（公開 CSV URL は機密値ではないため Secrets ではなく **Variables** に登録）。
   - 同期したいシートの変数を追加（未登録の DB は自動スキップされます）:
     | Variable 名 | 対象シート |
     | --- | --- |
     | `SHEET_CSV_SERIES_URL` | シリーズDB シートの公開 CSV URL |
     | `SHEET_CSV_STORIES_URL` | ストーリーDB シートの公開 CSV URL |
     | `SHEET_CSV_COSTUME_TYPES_URL` | 衣装種類DB シートの公開 CSV URL |
     | `SHEET_CSV_COSTUMES_URL` | 衣装＆立ち絵DB シートの公開 CSV URL |
   - **注意**: `PUBLIC_R2_PRIVATE_BASE_URL` や個人用 R2 認証情報などの秘密値は GitHub Actions の公開ワークフローには絶対に登録しないでください。

3. **GitHub Actions の PR 作成権限を有効にする**
   - リポジトリの **Settings → Actions → General → Workflow permissions** で
     - **Read and write permissions** を選択
     - **Allow GitHub Actions to create and approve pull requests** にチェックを入れて保存。

4. **GitHub Pages の設定を確認する**
   - **Settings → Pages → Build and deployment → Source** が **GitHub Actions** になっていることを確認。

#### 日常の更新フロー

1. Google スプレッドシート（PC またはスマホのシートアプリ）を編集する。
2. 次のいずれかで同期が実行される:
   - **日次自動チェック**: 毎日 03:00 JST に自動実行。
   - **手動実行（すぐ反映したいとき）**: GitHub の **Actions → Sync Data from Google Sheets → Run workflow** から対象 (`all` / `stories` / `costumes`) を選んで実行（大規模整理で 10% 超の削除を行うときだけ `allow_shrink` をオン）。
3. **データに差分がある時だけ**、`npm run check:data`・`npm run build`・`npm run verify:private` を通過したうえで、差分サマリ付きの PR（`bot/sync-sheets-data` ブランチ）が自動作成・更新されます（差分がない日は PR を作成しません）。
4. PR の差分サマリを確認して **Merge pull request** すると、`.github/workflows/deploy.yml` が自動実行され、GitHub Pages へ反映されます。
5. **同期が失敗した場合**: ラベル `data-sync-failed` の GitHub Issue が自動起票（既存のオープン Issue がある場合はコメント追記）され、GitHub の標準通知で気付けます。

### 5. 呼称表（Google スプレッドシート 4 シート構成 + 読み取り専用 GAS JSON API）

呼称表（`/call-table/`）は Google スプレッドシートの 4 シート（`キャラクター` / `ブランド` / `ユニット` / `呼称`）を正本とし、読み取り専用 GAS (`scripts/gas/call-table.gs`) から `doGet` JSON API（`CacheService` チャンク分割キャッシュ付き）を配信する構成です。

#### 他 DB との ID 規約の違いと公開/個人用境界

- **ID 規約**: ストーリー・衣装等の他 DB（PR 1〜3）は既存 12 桁短 ID を継続しますが、呼称表スプレッドシートは現行呼称表アプリ仕様に合わせてプレフィックス付き連番（`C0001`〜 / `B01`〜 / `U01`〜 / `R00001`〜）を使用します。
- **管理用 GAS との分離**: 呼称レコード作成（書き込み）機能を持つ管理用呼称表 GAS アプリは `access: MYSELF`（自分のみ）のまま運用し、公開サイト `/call-table/` 用には書き込み機能を持たない読み取り専用 JSON API (`scripts/gas/call-table.gs`) を分離します。
- **秘匿・実データの非混入**: 移行用ワークブック・Notion CSV・実サムネイル画像等の実データは公開リポジトリに含めません（`npm run verify:private` で継続監視）。サムネイル URL はスクリプトプロパティ `THUMB_BASE_URL` から解決し、公開可能なホスト（Cloudflare Workers 静的アセット `https://<worker>.workers.dev/thumbs` 推奨、独自ドメイン導入後に差し替え）のみを指定してください。クライアント側でも `private/` や Notion ホスト由来の URL は破棄します。

#### シート構成と列定義（1 行目がヘッダー。見出し名で参照し列順非依存）

`（参考）` で始まる補助列や `変換メモ` 列は API から無視されます。

1. **`キャラクター` シート**
   - `ID` (`C0001`〜), `名前`, `No`（表示順・SideM 1〜54 等）, `年齢`, `年齢（特殊表記）`, `キャラクタータイプ`, `ブランドID`（カンマ区切り複数可）, `ユニットID`（カンマ区切り複数可）, `サムネイル（ファイル名）`（フォルダを含む相対パス。例: `sidem/1.webp`、先頭スラッシュなし → `THUMB_BASE_URL` と結合。`..` や絶対 URL は無視）
2. **`ブランド` シート**
   - `ブランドID` (`B01`〜), `名前`, `略称（タグ）`, `カラーコード` (`#rrggbb`), `No`
3. **`ユニット` シート**
   - `ユニットID` (`U01`〜), `名前`, `よみがな`, `ブランドID`, `カラーコード`, `No`（表示順は「ブランド `No` → ユニット `No`」）
4. **`呼称` シート**

| 列名 | 必須 | 説明 | サイト表示 |
| --- | --- | --- | --- |
| `ID` | 推奨 | 呼称レコード ID（`R00001`〜） | 非表示（識別用） |
| `名前` | 任意 | 参照用ラベル（例: `天ヶ瀬 冬馬 → 山村 賢`） | 非表示（管理用） |
| `メインキャラID` | 必須 | 呼ぶ側のキャラクター ID（`C0001` 等） | キャラ名に解決して表示 |
| `対象キャラID` | どちらか必須 | 呼ばれる側のキャラクター ID。グループ呼称では対象メンバー全員の ID をカンマ区切りで記載。一人称行は `メインキャラID` と同一 ID | キャラ名・対象メンバーに解決して表示 |
| `対象グループ名` | どちらか必須 | ユニット・複数人・特定グループへの呼称対象名 | **表示**（マトリクスのグループ列・リストのグループバッジ・対象メンバー表示・絞り込み・検索） |
| `呼び方` | 必須 | 呼称テキスト（**空欄の行は未入力枠として API・表示から自動除外**） | 表示 |
| `優先度` | 任意 | 数値。小さいほど先頭に並び、未設定は最後 | **非表示**（同一ペア内の並び順制御のみ） |
| `備考・ソース` | 任意 | 出典・補足メモ（同一ペア＋同一呼び方の重複行は備考を統合） | 表示 |
| `公開` / `public` | 任意 | `FALSE` / `0` / `非公開` の行を API から除外（列なし・空欄は公開） | 非表示（出力制御のみ） |

※ 単一シート互換（`caller` / `target` / `targetGroup` / `callName` / `firstPerson` / `priority` / `note` の簡易フォーマットや JSON 配列レスポンス）もクライアント側 `normalizeCallTableDataset` で引き続き読み込み可能です。

#### GAS デプロイ・反映手順

1. 公開用の Google Apps Script プロジェクト（スプレッドシート紐づけ、または読み取り専用スタンドアロン）を作成し、`scripts/gas/call-table.gs` の内容を貼り付けて保存する。
2. **プロジェクトの設定 → スクリプト プロパティ** に以下を登録する:
   - `SPREADSHEET_ID`: 4 シートが入ったスプレッドシートの ID（コンテナバインド型なら省略時は紐づけ先を使用）
   - `THUMB_BASE_URL`（任意）: 公開サムネイル配信のベース URL（例: `https://<worker>.workers.dev/thumbs`。末尾スラッシュなし推奨）
3. **デプロイ → 新しいデプロイ → ウェブアプリ** を選び、
   - 次のユーザーとして実行: **自分**
   - アクセスできるユーザー: **全員**
   でデプロイし、発行された Web アプリ URL をコピーする。
4. GitHub の **Settings → Secrets and variables → Actions → Variables** に `PUBLIC_GAS_CALLTABLE_API_URL` として登録し、次回デプロイ（または `deploy.yml` の手動実行）で反映する。
5. シート編集時は `onEdit` でキャッシュが自動クリアされます（即時再構築したい場合はシート上部メニューの **呼称表 API → キャッシュを更新する**、または API URL に `?refresh=1` を付けてアクセス）。`CacheService` の 1 キー 100KB 上限に対応するため 90KB ごとに自動チャンク分割キャッシュ（最大 6 時間）されます。

#### 個人管理用 GAS アプリ・サムネイル配信基盤（`gas/call-table-admin/`・`thumb-host/`）

- **個人管理用 GAS アプリ (`gas/call-table-admin/`)**: 呼称レコード作成 (`Seed.gs`)・管理用検索 UI (`searchui.html`) を持つ `clasp` プロジェクトです。シートへの書き込み権限を持つため、`appsscript.json` は必ず `access: "MYSELF"` を維持します。セットアップ・`clasp push`・スクリプトプロパティ設定の手順は [`gas/call-table-admin/README.md`](../gas/call-table-admin/README.md) を参照してください。
- **サムネイル配信基盤 (`thumb-host/`)**: Cloudflare Workers 静的アセット (`workers.dev/thumbs`) 用の `wrangler.jsonc`・`public/robots.txt`・`public/_headers` を同梱しています。実サムネイル画像は `.gitignore` で除外し、ブランド別フォルダ（`thumbs/<brand-slug>/<No>.webp`。例: `thumbs/sidem/1.webp`）に配置します。手元での変換・命名チェック・デプロイには `npm run thumbs:prepare -- --src <dir> --brand <slug>` / `npm run thumbs:check` / `npm run thumbs:deploy` (`scripts/prepare-thumbs.mjs`) を使用します（`--brand` 必須・`thumbs/` 直下は不可）。slug 対応表（SideM → `sidem`、シンデレラガールズ → `cinderella`、ミリオンライブ → `million`、シャイニーカラーズ → `shinycolors`。後から追加可）など詳細は [`thumb-host/README.md`](../thumb-host/README.md) を参照してください。`THUMB_BASE_URL`（末尾 `/thumbs`）は従来どおりです。
