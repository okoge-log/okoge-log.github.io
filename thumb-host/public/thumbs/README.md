# サムネイル画像配置ディレクトリ (`thumb-host/public/thumbs/`)

ここに **ブランド別フォルダ** を作り、キャラクターサムネイル画像を配置して Cloudflare Workers へデプロイします。

- **配置**: `thumb-host/public/thumbs/<brand-slug>/<No>.webp`（例: `sidem/1.webp`）。**`thumbs/` 直下への配置は不可**です（`npm run thumbs:check` が不合格にします）。
- **brand-slug**: 英小文字・数字・ハイフンのみ、1 段（ネスト不可）。対応例: SideM → `sidem`、シンデレラガールズ → `cinderella`、ミリオンライブ → `million`、シャイニーカラーズ → `shinycolors`。後から slug を追加できます（対応表は `thumb-host/README.md`）。
- **ファイル名**: キャラクターシートの `No` と同じ半角数字 + `.webp`（ゼロ埋めなし: `1.webp`, `2.webp`, …, `54.webp`）。
- **スプレッドシート**: `キャラクター` シートの `サムネイル（ファイル名）` 列にはフォルダ込みの相対パス（例: `sidem/1.webp`、先頭スラッシュなし）を書きます。
- **推奨サイズ**: 表示は 28px〜72px 程度のため、長辺 144〜200px 以下の WebP を推奨します。
- **Git 除外**: このディレクトリ内の画像ファイル・ブランドフォルダは `.gitignore` で除外されています。実画像をこの公開リポジトリへ強制追加 (`git add -f`) しないでください。
- 詳しい配置・検証・デプロイ手順は `thumb-host/README.md` を参照してください。
