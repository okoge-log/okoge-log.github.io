import { createProductionMediaHandler, type ProductionMediaEnv } from '../../../tina/media/production-handler';

// Cloudflare Pages Functions: /api/s3/* (TinaCMS の R2 メディアストアが呼ぶ API)。
// 静的な Astro のビルド出力 (dist) と一緒にデプロイされる。環境変数は Pages の Settings > Variables and Secrets に設定する。
export const onRequest = ({ request, env }: { request: Request; env: ProductionMediaEnv }): Promise<Response> =>
  createProductionMediaHandler(env)(request);
