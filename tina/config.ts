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

// 折りたたみ内で使えるカスタムブロック。Details 自身の入れ子 (循環参照) は含めない。
const detailsChildTemplates: RichTextTemplate[] = [figureTemplate, imageRowTemplate, bigTemplate];

const detailsTemplate: RichTextTemplate = {
  name: 'Details',
  label: 'ネタバレ折りたたみ',
  fields: [
    { type: 'string', name: 'summary', label: '見出し (閉じているとき表示)', isTitle: true, required: true },
    {
      type: 'rich-text',
      name: 'children',
      label: '折りたたむ内容',
      overrides: headingOverrides,
      templates: detailsChildTemplates,
    },
  ],
};

const bodyTemplates: RichTextTemplate[] = [figureTemplate, imageRowTemplate, detailsTemplate, bigTemplate];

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

// 本番は TinaCloud (tinacms build)。clientId / branch は管理画面 (ブラウザ) にも埋め込まれるため、
// TinaCMS が管理画面に渡す接頭辞 (NEXT_PUBLIC_ / TINA_PUBLIC_) の変数だけを使う。
// TINA_TOKEN (読み取り専用トークン) はビルド時だけ使われ、管理画面には出ない。
// ローカル編集 (npm run tina:dev) はローカルモードで動くため、これらは未設定でよい。
const branch = process.env.NEXT_PUBLIC_TINA_BRANCH || process.env.HEAD || 'main';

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
        label: 'ブログ記事 (Tina 用 / MDX)',
        path: 'src/content/blog/tina',
        format: 'mdx',
        ui: {
          defaultItem: () => ({ pubDate: toDateOnly(new Date()), toc: false }),
          // 日本語タイトルだけの場合は ASCII のスラッグが空になるため、日時で補う
          filename: {
            slugify: (values) => {
              const slug = String(values?.title ?? '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '');
              return slug || `post-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
            },
          },
        },
        fields: [
          ...metaFields,
          {
            type: 'boolean',
            name: 'toc',
            label: '目次を表示する',
            description: '本文の見出し (h2〜h3) から自動生成します',
          },
          bodyField(bodyTemplates),
        ],
      },
      {
        name: 'legacyPost',
        label: '既存ブログ記事 (.md)',
        path: 'src/content/blog',
        format: 'md',
        match: { include: '*' },
        fields: [...metaFields, bodyField()],
      },
    ],
  },
});
