import './workers-xml-polyfill';
import { MEDIA_ROOT, createR2MediaRequestHandler, type R2MediaEnv } from './r2-media-handler';
import { createTinaCloudAuthorizer } from './tinacloud-auth';

export interface ProductionMediaEnv extends R2MediaEnv {
  /** TinaCloud の Client ID (tina/config.ts の clientId と同じ値) */
  NEXT_PUBLIC_TINA_CLIENT_ID?: string;
}

const ALLOWED_METHODS = new Set(['GET', 'DELETE']);

/**
 * 本番 (Cloudflare Pages Functions) の /api/s3/* ハンドラー。
 * R2 の操作は next-tinacms-s3 の createMediaHandler に任せ、その前段で TinaCloud の認可を必ず通す。
 * authorized は差し替え可能 (テスト用)。既定は TinaCloud のユーザー認証。
 */
export function createProductionMediaHandler(
  env: ProductionMediaEnv,
  authorized: (request: Request) => boolean | Promise<boolean> = createTinaCloudAuthorizer(env.NEXT_PUBLIC_TINA_CLIENT_ID),
) {
  const handle = createR2MediaRequestHandler({ env, mediaRoot: MEDIA_ROOT, authorized });
  return async (request: Request): Promise<Response> => {
    if (!ALLOWED_METHODS.has(request.method)) {
      return Response.json({ message: 'Method Not Allowed' }, { status: 405, headers: { allow: 'GET, DELETE' } });
    }
    return handle(request);
  };
}
