# 語録本文のリンクカード

語録詳細の本文・関連語録では、リンクをインラインのまま残す場合と、**ブロック級カード**にする場合がある。
カードはサイト内と外部で見た目を分け、埋め込み HTML の形を揃える。

実装: `src/lib/quote-body.ts`（`enhanceQuoteBody` / `archiveLinkCardHtml` / `externalLinkCardHtml`）  
スタイル: `src/styles/global.css`（`.nb-archive-card` / `.nb-ext-card`）  
取り込み: `scripts/import-notion-quotes.mjs`（bookmark / tweet → いったん `.nb-card`、ビルド時に変換）

## 早見表

| 種別 | クラス | 用途 | 画像枠 | トーン |
| --- | --- | --- | --- | --- |
| サイト内 | `.nb-archive-card` | 語録・ストーリー・シリーズ | **16:9** 上付き `object-cover` | ブランド accent（緑）・ゴシック |
| 外部 | `.nb-ext-card` | 外部記事・公式ニュース・Wiki など | **横長コンパクト**・右に小サムネ | Notion bookmark 風・明朝見出し・manga セピア |
| 外部 (X) | `.nb-ext-card.nb-ext-card-x` | X(旧Twitter) 投稿 | 任意（同上） | 同上（キッカー「X の投稿」） |

インラインの `<a href="…">`（文中リンク）はカード化しない。

## サイト内カード (`.nb-archive-card`)

```html
<a class="nb-archive-card" href="/quotes/<id>/" data-kind="quote">
  <span class="nb-archive-card-media">
    <img src="/images/quotes/….webp" alt="" width="1200" height="675" loading="lazy" decoding="async" />
  </span>
  <span class="nb-archive-card-body">
    <span class="nb-archive-card-kind">パッション語録</span>
    <span class="nb-archive-card-title">タイトル</span>
    <span class="nb-archive-card-meta">任意の1行補足</span>
  </span>
</a>
```

- `data-kind`: `quote` | `story` | `series`
- 画像は任意。語録は `cover`（無ければ本文先頭静止画）。詳細上部には cover を出さない（一覧・このカード・OGP 用）。
- 推奨ソース: 1200×675。仕様は `src/lib/quote-cover.ts`。

**自動変換元**

- `参照：` / `参考：` だけの段落 + アーカイブリンク
- 「関連語録：」だけの callout
- `.nb-card` で `href` が `/quotes|stories|series/…` のもの

## 外部カード (`.nb-ext-card`)

```html
<a class="nb-ext-card" href="https://example.com/article" target="_blank" rel="noopener noreferrer">
  <span class="nb-ext-card-body">
    <span class="nb-ext-card-kicker">外部リンク · example.com</span>
    <span class="nb-ext-card-title">記事タイトル</span>
    <span class="nb-ext-card-desc">任意の説明</span>
    <span class="nb-ext-card-url">表示用 URL / キャプション</span>
  </span>
  <span class="nb-ext-card-media">
    <img src="/images/quotes/….webp" alt="" width="224" height="224" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
  </span>
</a>
```

- Notion bookmark と同様の **横並び・低高さ**。本文（タイトル・URL）が左、プレビュー画像がある場合は **右の小サムネ**。
- 縦長の 3:2 雑誌レイアウトは使わない（サイト内の 16:9 上付きカードと並べても外部だけ異様に高くならない）。
- キッカーは `外部リンク · <host>`（X は `X の投稿 · <host>`）。
- タイトルはシステム明朝系（Hiragino Mincho / Noto Serif JP 等）。サイト内のゴシック＋緑カードと差別化する。

**自動変換元**

- Notion `bookmark` → `.nb-card`（任意で `.nb-card-media` 画像）。`bookmark_cover` があれば取り込み時に保存。
- Notion `tweet` → `.nb-card.nb-card-x`
- ビルド時 `enhanceQuoteBody` が外部 `.nb-card` を `.nb-ext-card` に変換（既存 HTML も再取り込みなしで反映）

## プレビュー

- カバー／OGP: `/quotes/cover-preview/`（一覧・サイト内リンク・OGP + 外部カード比較）
- 本番例: 外部 bookmark が多い語録（例: `/quotes/c107f19d903e/` 甘党会）

## 編集時の指針

1. サイト内の別語録・ストーリーへ誘導 → archive カード（または参照行を書いて自動変換に任せる）
2. 公式・ニュース・Wiki など外部 → bookmark（外部カード）。可能なら Notion 側で OG 画像が付くリンクを使う
3. 文中で軽く触れるだけ → インラインリンクのまま
