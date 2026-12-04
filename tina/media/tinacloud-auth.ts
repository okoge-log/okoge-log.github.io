import { isAuthorized } from '@tinacms/auth';

/**
 * TinaCloud のユーザー認証。管理画面は TinaCloud ログイン中、メディア API へのリクエストに
 * Authorization ヘッダ (TinaCloud のユーザートークン) を付ける (TinaCloudS3MediaStore は authProvider.fetchWithToken を使う)。
 * ここでは @tinacms/auth の isAuthorized で、そのトークンがこのプロジェクト (clientId) のユーザーのものか確認する。
 * clientId・トークンのどちらかが欠けていれば拒否する (fail closed)。
 */
export function createTinaCloudAuthorizer(clientId: string | undefined) {
  return async (request: Request): Promise<boolean> => {
    const id = clientId?.trim();
    const authorization = request.headers.get('authorization');
    if (!id || !authorization) return false;
    try {
      const user = await isAuthorized({ headers: { authorization } } as unknown as Parameters<typeof isAuthorized>[0], id);
      return Boolean(user && user.verified && user.enabled !== false);
    } catch {
      return false;
    }
  };
}
