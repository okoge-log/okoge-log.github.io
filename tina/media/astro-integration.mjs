/**
 * TinaCMS の外部メディアストア (R2) が呼ぶ /api/s3/* を、Astro の開発サーバーにだけ追加する。
 * 本番ビルドは静的出力のままにするため、command === 'dev' のときだけ登録する。
 * Cloudflare に載せる場合は、@astrojs/cloudflare を入れた上で同じ route を常時登録し、
 * authorized を TinaCloud のトークン検証 (@tinacms/auth の isAuthorized) などに置き換える。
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
