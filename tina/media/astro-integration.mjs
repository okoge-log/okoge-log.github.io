/**
 * ローカル編集 (npm run tina:dev) のとき、TinaCMS の外部メディアストア (R2) が呼ぶ /api/s3/* を
 * Astro の開発サーバーにだけ追加する。本番ビルドは静的出力のままにするため、command === 'dev' のときだけ登録する。
 * 本番 (Cloudflare Pages) の /api/s3/* は、リポジトリ直下の functions/api/s3/[[media]].ts が受け持つ
 * (TinaCloud の認証つき。Astro のアダプタは使わない)。
 */
export default function tinaMediaRoute() {
  return {
    name: 'tina-media-route',
    hooks: {
      'astro:config:setup': ({ command, injectRoute }) => {
        if (command !== 'dev') return;
        injectRoute({ pattern: '/api/s3/[...media]', entrypoint: './tina/media/s3-route.ts' });
      },
    },
  };
}
