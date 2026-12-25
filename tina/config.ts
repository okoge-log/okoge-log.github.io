import { defineConfig } from 'tinacms';
import type { Collection, RichTextField, RichTextTemplate } from 'tinacms';

const imageFieldDescription = '画像をクリックで差し替え、ファイルをドロップで直接アップロード';

// 既定のスラッシュメニューは h1〜h3 のみ。h4 を足すとツールバーの見出しドロップダウン・
// スラッシュメニュー・Markdown 記法 (####) のすべてで h4 が選べる。目次 (h2〜h3) には影響しない。
const headingOverrides: RichTextField['overrides'] = {
  headingLevels: ['h1', 'h2', 'h3', 'h4'],
};

// 本文リッチテキストのカスタムブロック (MDX コンポーネント)。
// Astro 側の実装は src/components/blog/*.astro、対応表は src/components/blog/index.ts。
const figureTemplate: RichTextTemplate = {
  name: 'Figure',
  label: '画像 (キャプション付き)',
  fields: [
    { type: 'image', name: 'src', label: '画像', description: imageFieldDescription, required: true },
    { type: 'string', name: 'alt', label: '代替テキスト' },
    { type: 'string', name: 'caption', label: 'キャプション' },
    {
      type: 'string',
      name: 'width',
      label: '幅 (任意)',
      description: 'ピクセル。空欄は語録本文で最大 512px。例: 360',
    },
  ],
};

const imageRowTemplate: RichTextTemplate = {
  name: 'ImageRow',
  label: '画像の横並び (2〜3 枚)',
  ui: { defaultItem: { images: [{}, {}] } },
  fields: [
    {
      type: 'object',
      name: 'images',
      label: '画像 (2〜3 枚)',
      list: true,
      ui: {
        itemProps: (item) => ({ label: item?.caption || item?.alt || item?.src || '画像' }),
        max: 3,
        min: 2,
      },
      fields: [
        { type: 'image', name: 'src', label: '画像', description: imageFieldDescription, required: true },
        { type: 'string', name: 'alt', label: '代替テキスト' },
        { type: 'string', name: 'caption', label: 'キャプション (任意)' },
      ],
    },
  ],
};

const bigTemplate: RichTextTemplate = {
  name: 'Big',
  label: '大文字 (インライン)',
  inline: true,
  fields: [{ type: 'string', name: 'text', label: '文字', isTitle: true, required: true }],
};

const extLinkCardTemplate: RichTextTemplate = {
  name: 'ExtLinkCard',
  label: '外部リンクカード',
  ui: {
    defaultItem: { title: '', href: '', x: false },
    itemProps: (item) => ({ label: item?.title || item?.href || '外部リンクカード' }),
  },
  fields: [
    { type: 'string', name: 'href', label: 'URL', required: true },
    { type: 'string', name: 'title', label: 'タイトル', required: true },
    { type: 'string', name: 'description', label: '説明 (任意)', ui: { component: 'textarea' } },
    {
      type: 'string',
      name: 'caption',
      label: 'キャプション (任意)',
      description: 'カード直下に控えめ表示。URL 行には混ぜない',
    },
    { type: 'image', name: 'image', label: 'サムネイル (任意)', description: imageFieldDescription },
    {
      type: 'boolean',
      name: 'x',
      label: 'X(旧Twitter) 投稿',
      description: 'ON にするとキッカーが「X の投稿」になります',
    },
  ],
};

const archiveLinkCardTemplate: RichTextTemplate = {
  name: 'ArchiveLinkCard',
  label: 'サイト内リンクカード',
  ui: {
    defaultItem: { kind: 'quote', id: '', title: '' },
    itemProps: (item) => ({
      label: `${item?.kind || 'quote'}: ${item?.title || item?.id || 'サイト内カード'}`,
    }),
  },
  fields: [
    {
      type: 'string',
      name: 'kind',
      label: '種別',
      required: true,
      options: [
        { value: 'quote', label: 'パッション語録' },
        { value: 'story', label: 'ストーリー' },
        { value: 'series', label: 'シリーズ' },
      ],
    },
    {
      type: 'string',
      name: 'id',
      label: 'ID',
      required: true,
      description: '例: 語録なら /quotes/<id>/ の id',
    },
    { type: 'string', name: 'title', label: 'タイトル (任意)', description: '空欄時は ID を表示' },
    { type: 'string', name: 'meta', label: '補足1行 (任意)' },
    { type: 'image', name: 'image', label: 'サムネイル (任意)', description: `${imageFieldDescription}。語録は空欄でもカバー画像を表示` },
    {
      type: 'string',
      name: 'href',
      label: 'リンク上書き (任意)',
      description: '通常は空欄で種別+IDから自動生成',
    },
  ],
};

const youTubeTemplate: RichTextTemplate = {
  name: 'YouTube',
  label: 'YouTube 埋め込み',
  ui: {
    itemProps: (item) => ({ label: item?.title || item?.href || 'YouTube' }),
  },
  fields: [
    { type: 'string', name: 'href', label: '動画URL', required: true, description: 'youtube.com / youtu.be のURL' },
    { type: 'string', name: 'title', label: 'タイトル (任意)' },
    { type: 'string', name: 'caption', label: 'キャプション (任意)', ui: { component: 'textarea' } },
  ],
};

const xPostTemplate: RichTextTemplate = {
  name: 'XPost',
  label: 'X の投稿埋め込み',
  ui: {
    itemProps: (item) => ({ label: item?.url || 'X の投稿' }),
  },
  fields: [
    {
      type: 'string',
      name: 'url',
      label: '投稿URL',
      required: true,
      description: 'https://x.com/<user>/status/<id>',
    },
  ],
};

const calloutColorOptions = [
  { value: 'gray', label: 'グレー' },
  { value: 'brown', label: 'ブラウン' },
  { value: 'orange', label: 'オレンジ' },
  { value: 'yellow', label: 'イエロー' },
  { value: 'green', label: 'グリーン' },
  { value: 'blue', label: 'ブルー' },
  { value: 'purple', label: 'パープル' },
  { value: 'pink', label: 'ピンク' },
  { value: 'red', label: 'レッド' },
  { value: 'default', label: 'なし' },
];

const calloutColorFields = [
  { type: 'string' as const, name: 'background', label: '背景色', options: calloutColorOptions },
  { type: 'string' as const, name: 'border', label: '枠色', options: calloutColorOptions },
];

const inlineBlockTemplates: RichTextTemplate[] = [
  figureTemplate,
  imageRowTemplate,
  bigTemplate,
  extLinkCardTemplate,
  archiveLinkCardTemplate,
  youTubeTemplate,
  xPostTemplate,
];

const calloutTemplate: RichTextTemplate = {
  name: 'Callout',
  label: '色付き引用',
  fields: [
    ...calloutColorFields,
    {
      type: 'rich-text',
      name: 'children',
      label: '内容',
      overrides: headingOverrides,
      templates: inlineBlockTemplates,
    },
  ],
};

// 折りたたみ内で使えるカスタムブロック。Details 自身の入れ子 (循環参照) は含めない。
const detailsChildTemplates: RichTextTemplate[] = [...inlineBlockTemplates, calloutTemplate];

const detailsTemplate: RichTextTemplate = {
  name: 'Details',
  label: 'ネタバレ折りたたみ',
  fields: [
    { type: 'string', name: 'summary', label: '見出し (閉じているとき表示)', isTitle: true, required: true },
    ...calloutColorFields,
    {
      type: 'rich-text',
      name: 'children',
      label: '折りたたむ内容',
      overrides: headingOverrides,
      templates: detailsChildTemplates,
    },
  ],
};

const bodyTemplates: RichTextTemplate[] = [
  figureTemplate,
  imageRowTemplate,
  detailsTemplate,
  calloutTemplate,
  bigTemplate,
  extLinkCardTemplate,
  archiveLinkCardTemplate,
  youTubeTemplate,
  xPostTemplate,
];

const quoteCategoryOptions = [
  'パッション語録',
  'パッション称号',
  'パッションスポット',
  'パッションアイテム',
  'パッショングループ',
  'キャスト発言',
  'パッション記念日',
  'コール&レスポンス',
  '非公式ミーム',
  'マスコット・キャラクター',
  'パッションソング',
  'パッションパフォーマンス',
].map((value) => ({ value, label: value }));

/** 新規語録用の 12 桁 hex ID (既存 Notion 由来 id と同じ長さ) */
const newQuoteId = (): string => {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
};

// Tina は slugify をフォーム変更のたびに呼ぶ。毎回ランダム／時刻依存の値を返すと
// 「Maximum call stack size exceeded」になる (tinacms#4521)。
// defaultItem で一度だけ生成し、空タイトルのあいだは同じ値を返す。
let cachedEmptyTitleQuoteId: string | undefined;
let cachedEmptyTitlePostSlug: string | undefined;

const asciiSlug = (title: unknown): string =>
  String(title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const stableQuoteFilename = (title: unknown): string => {
  const fromTitle = asciiSlug(title);
  if (fromTitle) return fromTitle;
  if (!cachedEmptyTitleQuoteId) cachedEmptyTitleQuoteId = newQuoteId();
  return cachedEmptyTitleQuoteId;
};

const stablePostFilename = (title: unknown): string => {
  const slug = asciiSlug(title);
  if (slug) return slug;
  if (!cachedEmptyTitlePostSlug) {
    cachedEmptyTitlePostSlug = `post-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  }
  return cachedEmptyTitlePostSlug;
};

const bodyField = (templates?: RichTextTemplate[]): RichTextField => ({
  type: 'rich-text',
  name: 'body',
  label: '本文',
  isBody: true,
  overrides: headingOverrides,
  ...(templates ? { templates } : {}),
});

// 既存記事の pubDate (YYYY-MM-DD) と形式を揃える。ISO 文字列 (UTC) のまま保存すると、日本時間の朝に作った記事が前日付になる。
const toDateOnly = (value: unknown): string => {
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return String(value ?? '');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const metaFields: Collection['fields'] = [
  { type: 'string', name: 'title', label: 'タイトル', isTitle: true, required: true },
  { type: 'datetime', name: 'pubDate', label: '公開日', required: true, ui: { dateFormat: 'YYYY-MM-DD', parse: toDateOnly } },
  { type: 'string', name: 'description', label: '概要 (一覧・SEO用)', required: true, ui: { component: 'textarea' } },
  { type: 'string', name: 'tags', label: 'タグ', list: true },
  { type: 'image', name: 'thumbnail', label: 'サムネイル画像', description: imageFieldDescription },
];

// 新着一覧へのオプトイン項目。誤字修正などで自動掲載しないよう、既存記事の既定は OFF、新規作成時のみ ON にする。
const newsFields: Collection['fields'] = [
  {
    type: 'boolean',
    name: 'showInNews',
    label: '新着に載せる',
    description: 'ON にするとトップページの新着一覧に掲載します (誤字修正だけの更新では OFF のままにしてください)',
  },
  {
    type: 'datetime',
    name: 'newsAt',
    label: '新着掲載日',
    description: '新着の並び順に使う日付です。誤字修正では書き換えないでください (未入力時は公開日を使用)',
    ui: { dateFormat: 'YYYY-MM-DD', parse: toDateOnly },
  },
  {
    type: 'string',
    name: 'newsText',
    label: '新着用の短い文 (任意)',
    description: '空欄のときは記事タイトルをそのまま新着に表示します',
  },
];

const draftField: Collection['fields'][number] = {
  type: 'boolean',
  name: 'draft',
  label: '下書き',
  description:
    'ON=非公開（一覧・公開URL・新着に出ない）。見た目確認は専用プレビュー URL。OFF で公開',
};

const tinaFilename = (document: { _sys?: { filename?: string; relativePath?: string } }) =>
  document?._sys?.filename ||
  String(document?._sys?.relativePath || '')
    .replace(/^.*\//, '')
    .replace(/\.(mdx?|md)$/i, '');

// 本番は TinaCloud (tinacms build)。clientId / branch は管理画面 (ブラウザ) にも埋め込まれるため、
// TinaCMS が管理画面に渡す接頭辞 (NEXT_PUBLIC_ / TINA_PUBLIC_) の変数だけを使う。
// TINA_TOKEN (読み取り専用トークン) はビルド時だけ使われ、管理画面には出ない。
// ローカル編集 (npm run tina:dev) はローカルモードで動くため、これらは未設定でよい。
const branch = process.env.NEXT_PUBLIC_TINA_BRANCH || process.env.HEAD || 'dev';

export default defineConfig({
  branch,
  clientId: process.env.NEXT_PUBLIC_TINA_CLIENT_ID,
  token: process.env.TINA_TOKEN,
  build: { outputFolder: 'admin', publicFolder: 'public' },
  media: {
    // Cloudflare R2 (S3 互換)。サーバー側は、本番が functions/api/s3/[[media]].ts (Cloudflare Pages Functions、
    // TinaCloud 認証つき)、ローカル編集が tina/media/s3-route.ts (Astro 開発サーバー) の /api/s3/*。
    loadCustomStore: async () => {
      const pack = await import('next-tinacms-s3');
      return pack.TinaCloudS3MediaStore;
    },
  },
  schema: {
    collections: [
      {
        name: 'post',
        label: 'ブログ記事 / note (Tina 用 / MDX)',
        path: 'src/content/blog/tina',
        format: 'mdx',
        ui: {
          defaultItem: () => {
            const today = toDateOnly(new Date());
            // この作成フォーム用に空タイトル時のファイル名を一度だけ決める (tinacms#4521)
            cachedEmptyTitlePostSlug = `post-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
            // 新規は下書き。プレビューで確認してから OFF。公開時に新着へ載せたい場合は showInNews を残す
            return { pubDate: today, toc: false, draft: true, showInNews: true, newsAt: today };
          },
          // 日本語タイトルだけの場合は ASCII のスラッグが空になるため、日時で補う
          filename: {
            slugify: (values) => stablePostFilename(values?.title),
          },
          // Astro id は content/blog 基準で tina/<filename>
          router: ({ document }) => {
            const file = tinaFilename(document);
            if (!file) return undefined;
            return `/blog/preview/tina/${file}`;
          },
        },
        fields: [
          ...metaFields,
          draftField,
          {
            type: 'boolean',
            name: 'toc',
            label: '目次を表示する',
            description: '本文の見出し (h2〜h3) から自動生成します',
          },
          ...newsFields,
          bodyField(bodyTemplates),
        ],
      },
      {
        name: 'quote',
        label: 'パッション語録',
        path: 'src/content/quotes',
        format: 'mdx',
        ui: {
          defaultItem: () => {
            const today = toDateOnly(new Date());
            // この作成フォーム用に空タイトル時の id を一度だけ決める (tinacms#4521)
            cachedEmptyTitleQuoteId = newQuoteId();
            return {
              reading: '',
              index: '',
              categories: ['パッション語録'],
              characters: [],
              summary: '',
              aliases: '',
              source: '',
              firstAppearance: '',
              addedAt: today,
              updatedAt: today,
              // 新規は下書き開始。プレビュー URL で確認してから OFF で公開
              draft: true,
              related: [],
              relatedStories: [],
              links: [],
            };
          },
          filename: {
            // ファイル名 = /quotes/<id>/ の id。Tina の予約フィールド id とは別（ファイル名側で管理）
            // 空タイトルで毎回 newQuoteId() すると AddFile 直後にスタックオーバーフローする
            slugify: (values) => stableQuoteFilename(values?.title),
          },
          // 管理画面から本番相当プレビューへ (下書きでも /quotes/preview/<id>/ で見える)
          router: ({ document }) => {
            const file =
              document?._sys?.filename ||
              String(document?._sys?.relativePath || '')
                .replace(/^.*\//, '')
                .replace(/\.mdx$/i, '');
            if (!file) return undefined;
            return `/quotes/preview/${file}`;
          },
        },
        fields: [
          { type: 'string', name: 'title', label: '名前', isTitle: true, required: true },
          {
            type: 'boolean',
            name: 'draft',
            label: '下書き',
            description:
              'ON=非公開（一覧・/quotes/<id>/ に出ない）。見た目確認は /quotes/preview/<ファイル名>/ 。OFF で公開',
          },
          { type: 'string', name: 'reading', label: '読み' },
          {
            type: 'string',
            name: 'index',
            label: 'Index (頭文字)',
            description: '一覧の参考表示用。絞り込みは読みから算出します',
          },
          {
            type: 'string',
            name: 'categories',
            label: 'カテゴリ',
            list: true,
            options: quoteCategoryOptions,
          },
          {
            type: 'string',
            name: 'characters',
            label: '関連キャラクター',
            list: true,
            description: '表記は既存データと揃える (例: 天峰 秀)',
          },
          {
            type: 'string',
            name: 'summary',
            label: '概要',
            ui: { component: 'textarea' },
          },
          {
            type: 'string',
            name: 'aliases',
            label: '別名・表記ゆれ',
            ui: { component: 'textarea' },
          },
          {
            type: 'string',
            name: 'source',
            label: '関連リンク',
            description: '媒体名や補足。[表示名](https://...) または [表示名](/stories/<id>/) でリンクになります',
            ui: { component: 'textarea' },
          },
          {
            type: 'string',
            name: 'firstAppearance',
            label: '初出日',
            description: 'YYYY-MM-DD',
          },
          {
            type: 'string',
            name: 'firstAppearanceEnd',
            label: '初出終了日 (任意)',
            description: '期間のときだけ YYYY-MM-DD',
          },
          {
            type: 'datetime',
            name: 'addedAt',
            label: '追加日',
            required: true,
            ui: { dateFormat: 'YYYY-MM-DD', parse: toDateOnly },
          },
          {
            type: 'datetime',
            name: 'updatedAt',
            label: '最終更新日',
            ui: { dateFormat: 'YYYY-MM-DD', parse: toDateOnly },
          },
          {
            type: 'image',
            name: 'cover',
            label: 'カバー画像 (一覧・リンクカード)',
            description: `${imageFieldDescription}。詳細上部には出しません。推奨 1200×675 (16:9)`,
          },
          {
            type: 'image',
            name: 'ogImage',
            label: 'OGP画像 (任意)',
            description: 'SNS共有用。未指定時はカバーを流用。推奨 1200×630',
          },
          {
            type: 'object',
            name: 'related',
            label: '関連語録',
            list: true,
            ui: {
              itemProps: (item) => ({ label: item?.title || item?.id || '関連語録' }),
            },
            fields: [
              { type: 'string', name: 'id', label: '語録ID', required: true },
              { type: 'string', name: 'title', label: '表示名 (任意)' },
            ],
          },
          {
            type: 'object',
            name: 'relatedStories',
            label: '関連ストーリー (ストーリーDB)',
            list: true,
            ui: {
              itemProps: (item) => ({ label: item?.title || item?.id || 'ストーリー' }),
            },
            fields: [
              {
                type: 'string',
                name: 'id',
                label: 'ストーリーID',
                required: true,
                description: '/stories/<id>/ の id。詳細ページではサイト内カードで表示します',
              },
              { type: 'string', name: 'title', label: '表示名 (任意)', description: '空欄時は ID または DB 上の名前' },
            ],
          },
          {
            type: 'object',
            name: 'links',
            label: '関連リンク (外部URL等)',
            list: true,
            ui: {
              itemProps: (item) => ({ label: item?.title || item?.url || 'リンク' }),
            },
            fields: [
              { type: 'string', name: 'title', label: 'タイトル' },
              {
                type: 'string',
                name: 'url',
                label: 'URL',
                required: true,
                description: '公式サイトなど。ストーリーDBは上の「関連ストーリー」を推奨（本文中なら Embed → サイト内リンクカード）',
              },
              { type: 'string', name: 'date', label: '日付 (任意)', description: 'YYYY-MM-DD' },
            ],
          },
          {
            type: 'string',
            name: 'notionUrl',
            label: '元Notion URL (任意・移行用)',
          },
          bodyField(bodyTemplates),
        ],
      },
      {
        name: 'updates',
        label: '新着・更新履歴 (DB追加・お知らせ等)',
        path: 'src/data/updates',
        format: 'json',
        ui: {
          allowedActions: { create: false, delete: false },
        },
        fields: [
          {
            type: 'object',
            name: 'items',
            label: '新着項目一覧',
            list: true,
            ui: {
              defaultItem: () => ({
                showInNews: true,
                newsAt: toDateOnly(new Date()),
                kind: 'database',
                scope: 'auto',
              }),
              itemProps: (item) => ({
                label: `${item?.showInNews === false ? '[非表示] ' : ''}${item?.newsAt || '日付未設定'} | ${item?.newsText || item?.title || '(無題)'}`,
              }),
            },
            fields: [
              {
                type: 'boolean',
                name: 'showInNews',
                label: '新着に載せる',
                description: 'OFF にすると一覧から一時的に非表示にできます',
              },
              {
                type: 'datetime',
                name: 'newsAt',
                label: '新着掲載日',
                required: true,
                ui: { dateFormat: 'YYYY-MM-DD', parse: toDateOnly },
              },
              {
                type: 'string',
                name: 'kind',
                label: '種別',
                required: true,
                options: [
                  { value: 'database', label: 'DB追加' },
                  { value: 'quote', label: '語録追加' },
                  { value: 'blog', label: 'ブログ記事追加' },
                  { value: 'manual', label: '手動更新・お知らせ' },
                ],
              },
              { type: 'string', name: 'title', label: 'タイトル', required: true },
              {
                type: 'string',
                name: 'newsText',
                label: '新着用の短い文 (任意)',
                description: '空欄のときは上のタイトルをそのまま表示します',
              },
              {
                type: 'string',
                name: 'href',
                label: 'リンク先 (任意)',
                description: 'サイト内パス (例: /stories/ や /quotes/) または外部 URL',
              },
              {
                type: 'string',
                name: 'scope',
                label: '表示先',
                options: [
                  { value: 'auto', label: '自動 (語録・記事→トップ / DB・更新→両方)' },
                  { value: 'both', label: 'トップとアーカイブ両方' },
                  { value: 'top', label: 'トップのみ' },
                  { value: 'archive', label: 'アーカイブ (/archive/) のみ' },
                ],
              },
            ],
          },
        ],
      },
      {
        name: 'maintenance',
        label: 'メンテナンス',
        path: 'src/data',
        format: 'json',
        match: { include: 'maintenance' },
        ui: {
          global: true,
          allowedActions: { create: false, delete: false },
        },
        fields: [
          {
            type: 'boolean',
            name: 'enabled',
            label: '公開サイトをメンテナンスにする',
            description:
              'ON で https://passion.okoge-log.com は未認証にメンテナンス画面を出します。作業者は同じパスワードで中身を見られます。OFF でも公開されるのは production の内容で、dev の作業中ページは出ません。保存が dev に載ると本番を作り直します。Actions の Variable SITE_MAINTENANCE が on / off のときは、そちらが優先されます。',
          },
          { type: 'string', name: 'title', label: '見出し', required: true },
          {
            type: 'string',
            name: 'message',
            label: '本文',
            required: true,
            ui: { component: 'textarea' },
          },
        ],
      },
      {
        name: 'legacyPost',
        label: '既存ブログ記事 (.md)',
        path: 'src/content/blog',
        format: 'md',
        match: { include: '*' },
        ui: {
          router: ({ document }) => {
            const file = tinaFilename(document);
            if (!file) return undefined;
            return `/blog/preview/${file}`;
          },
        },
        fields: [
          ...metaFields,
          draftField,
          bodyField(),
        ],
      },
    ],
  },
});
