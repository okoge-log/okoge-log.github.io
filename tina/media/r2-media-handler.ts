import { createMediaHandler } from 'next-tinacms-s3/dist/handlers.js';

/** Tina のメディアとして扱う R2 のプレフィックス (npm run img の保存先 blog/ と同じ) */
export const MEDIA_ROOT = 'blog';

export interface R2MediaEnv {
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET?: string;
  PUBLIC_R2_BASE_URL?: string;
  /** 任意。ローカルの S3 互換モック (moto / MinIO など) で動作確認するときだけ指定する */
  R2_ENDPOINT?: string;
}

export interface R2MediaOptions {
  env: R2MediaEnv;
  /** バケット内でこのプレフィックス配下だけを Tina のメディアとして扱う */
  mediaRoot?: string;
  /** 認可。dev ルートはローカル編集のみ許可、本番 (Pages Functions) は TinaCloud のトークン検証 */
  authorized: (request: Request) => boolean | Promise<boolean>;
}

type FakeRes = {
  status: (code: number) => FakeRes;
  json: (body: unknown) => FakeRes;
  end: (body?: unknown) => FakeRes;
};

/**
 * next-tinacms-s3 の createMediaHandler は Next.js の (req, res) 形式なので、
 * Web 標準の Request/Response (Astro のエンドポイント / Cloudflare Workers) から呼べるよう薄く包む。
 * 呼び出し先のルート: /api/s3/media, /api/s3/media/upload_url, /api/s3/media/<key> (DELETE)
 */
export function createR2MediaRequestHandler(options: R2MediaOptions) {
  const { env } = options;
  const missing = (['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'PUBLIC_R2_BASE_URL'] as const).filter(
    (name) => !env[name],
  );

  const handler =
    missing.length === 0
      ? createMediaHandler(
          {
            config: {
              region: 'auto',
              endpoint: env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
              forcePathStyle: Boolean(env.R2_ENDPOINT),
              credentials: {
                accessKeyId: env.R2_ACCESS_KEY_ID as string,
                secretAccessKey: env.R2_SECRET_ACCESS_KEY as string,
              },
            },
            bucket: env.R2_BUCKET as string,
            mediaRoot: options.mediaRoot,
            authorized: async () => true,
          },
          { cdnUrl: env.PUBLIC_R2_BASE_URL },
        )
      : undefined;

  return async (request: Request): Promise<Response> => {
    if (!(await options.authorized(request))) {
      return Response.json({ message: 'sorry this user is unauthorized' }, { status: 401 });
    }
    if (!handler) {
      return Response.json({ e: `R2 の環境変数が未設定です: ${missing.join(', ')}` }, { status: 500 });
    }

    const url = new URL(request.url);
    const media = url.pathname
      .replace(/^\/api\/s3\/?/, '')
      .split('/')
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
    const query: Record<string, string | string[]> = Object.fromEntries(url.searchParams);
    query.media = media;

    let status = 200;
    let body: unknown;
    const res: FakeRes = {
      status(code) {
        status = code;
        return res;
      },
      json(value) {
        body = value;
        return res;
      },
      end(value) {
        if (typeof value === 'number') status = value;
        return res;
      },
    };

    // handler は Next.js の型を要求するが、使うのは method / query だけ
    await (handler as unknown as (req: unknown, res: unknown) => Promise<void>)({ method: request.method, query }, res);
    return body === undefined ? new Response(null, { status }) : Response.json(body, { status });
  };
}
