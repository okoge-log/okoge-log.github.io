# 語録本文のリンクカード

語録詳細の本文・関連語録では、リンクをインラインのまま残す場合と、**ブロック級カード**にする場合がある。
カードはサイト内と外部で見た目を分け、埋め込み HTML の形を揃える。

実装: `src/lib/quote-body.ts`（`enhanceQuoteBody` / `archiveLinkCardHtml` / `externalLinkCardHtml`）  
スタイル: `src/styles/global.css`（`.nb-archive-card` / `.nb-ext-card` / `.nb-ext-card-figure`）  
取り込み: `scripts/import-notion-quotes.mjs`（bookmark / tweet → いったん `.nb-card`、ビルド時に変換）

## 早見表

| 種別 | クラス | 用途 | 画像枠 | トーン |
| --- | --- | --- | --- | --- |
| サイト内 | `.nb-archive-card` | 語録・ストーリー・シリーズ | **左の小サムネ** `object-cover`（無ければテキストのみ） | ブランド accent（緑）・ゴシック |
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
- 表示は横長カードの左に収める小サムネ。推奨ソースは 1200×675。仕様は `src/lib/quote-cover.ts`。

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
    <span class="nb-ext-card-desc">任意の説明（OG description 相当）</span>
    <span class="nb-ext-card-url">example.com</span>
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
- **キャプションは URL・タイトル・画像とは別フィールド**（下記）。カード内の URL 行に混ぜない。

**自動変換元**

- Notion `bookmark` → `.nb-card`（任意で `.nb-card-media` 画像・`data-caption` / `.nb-card-caption`）。`bookmark_cover` があれば取り込み時に保存。
- Notion `tweet` → `.nb-card.nb-card-x`
- ビルド時 `enhanceQuoteBody` が外部 `.nb-card` を `.nb-ext-card` に変換（既存 HTML も再取り込みなしで反映）

## 外部カードのキャプション

Notion bookmark の **caption** 相当。カードの見た目（URL / タイトル / 画像 / 説明）はそのまま、補足だけカードの下に控えめ表示する。

### 完成形（推奨）

```html
<figure class="nb-ext-card-figure">
  <a class="nb-ext-card" href="https://example.com/article" data-caption="出典メモや補足" target="_blank" rel="noopener noreferrer">
    <span class="nb-ext-card-body">
      <span class="nb-ext-card-kicker">外部リンク · example.com</span>
      <span class="nb-ext-card-title">記事タイトル</span>
      <span class="nb-ext-card-url">example.com</span>
    </span>
  </a>
  <figcaption class="nb-ext-card-caption">出典メモや補足</figcaption>
</figure>
```

### 手書き・編集時の指定方法

次のいずれか（併用可。中身は同じキャプションにする）。

1. **`data-caption` 属性**（アンカーに付ける）

```html
<a class="nb-ext-card" href="https://example.com/a" data-caption="補足テキスト" …>…</a>
```

`enhanceQuoteBody` が未ラップなら `<figure class="nb-ext-card-figure">` + `<figcaption class="nb-ext-card-caption">` に包む。

2. **取り込み中間マークアップ**（Notion bookmark → `.nb-card`）

```html
<a class="nb-card" href="https://example.com/a" data-caption="補足テキスト" …>
  <span class="nb-card-title">タイトル</span>
  <span class="nb-card-url">example.com</span>
  <span class="nb-card-caption">補足テキスト</span>
</a>
```

ビルド時に外部カード＋キャプションへ変換。`nb-card-url` にはホストや URL だけを置き、キャプションは混ぜない。

3. **旧データ**  
過去取り込みで URL 行が `キャプション / https://…` になっているものも、`enhanceQuoteBody` が分離してキャプション化する（再取り込み不要）。

### 表示

- 位置: カードの**直下**（Notion と同様）。横並びコンパクトカードを崩さない。
- トーン: `text-stone-500`・約 11–12px・左寄せ。図版の `figcaption` より一段控えめ。

## プレビュー

- カバー／OGP: `/quotes/cover-preview/`（一覧・サイト内リンク・OGP + 外部カード比較・キャプション例）
- 本番例: 外部 bookmark が多い語録（例: `/quotes/c107f19d903e/` 甘党会）

## 編集時の指針

1. サイト内の別語録・ストーリーへ誘導 → archive カード（または参照行を書いて自動変換に任せる）
2. 公式・ニュース・Wiki など外部 → bookmark（外部カード）。可能なら Notion 側で OG 画像が付くリンクを使う
3. 出典メモ・補足 → bookmark の caption（または `data-caption`）。URL 行に手書きで混ぜない
4. 文中で軽く触れるだけ → インラインリンクのまま

## Tina CMS から入れる場合

語録・ブログ (note) の本文では **Embed** メニューから次を挿入する。

| ブロック | 用途 | 主なフィールド |
| --- | --- | --- |
| `ExtLinkCard` | 外部リンクカード | `href` / `title` / `description` / `caption` / `image` / `x`(X投稿) |
| `ArchiveLinkCard` | サイト内カード | `kind`(`quote`\|`story`\|`series`) / `id` / `title` / `meta` / `image` |

Astro 実装: `src/components/quotes/ExtLinkCard.astro` / `ArchiveLinkCard.astro`。  
Tina 定義: `tina/config.ts`。サンプル語録: `src/content/quotes/tina-sample-quote.mdx`。
