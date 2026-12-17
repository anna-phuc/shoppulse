/** Kết quả làm mới phiên đang dùng, theo góc nhìn của người gọi (đã áp token mới nếu `refreshed`). */
export type SessionRefreshResult = 'refreshed' | 'rejected' | 'unavailable';

/**
 * `fetch` tới REST API, gắn access token và tự làm mới phiên khi token hết hạn (D-104).
 *
 * Trả về `Response` như `fetch` (lỗi mạng vẫn ném `TypeError`, `signal` trong `init` vẫn huỷ được).
 * Khi request nhận 401 (trừ chính các route `/auth/*`):
 * - token hiện tại vẫn là token lúc gửi → chờ refresh **dùng chung** (một request `/auth/refresh`
 *   cho mọi request đang chờ), rồi:
 *   - `refreshed` → gửi lại **một** lần với token mới;
 *   - `rejected` (server từ chối phiên) → kết thúc phiên (về trang đăng nhập), trả 401 gốc;
 *   - `unavailable` (mạng, 5xx: chưa biết phiên còn không) → **giữ phiên**, trả lại 401 gốc. Người
 *     gọi (T18) nên hiện lỗi chung kiểu "Không tải được, thử lại", **không** coi 401 này là hết
 *     phiên; request sau sẽ refresh lại (D-045).
 * - token đã đổi (request khác vừa refresh xong) → gửi lại ngay, không refresh nữa;
 * - không có token (chưa đăng nhập, hoặc phiên vừa kết thúc) → trả 401, không refresh.
 *
 * `init.body` phải gửi lại được (chuỗi, `FormData`…), không dùng `ReadableStream`.
 */
export type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

export type ApiFetchDeps = {
  apiUrl: string;
  getToken: () => string | null;
  /** Làm mới phiên (mutex ở bên trong); `refreshed` nghĩa là `getToken()` đã trả token mới. */
  refreshSession: () => Promise<SessionRefreshResult>;
  /** Server từ chối phiên khi refresh: xoá phiên phía client. */
  onSessionEnded: () => void;
};

/** 401 của chính các route auth là kết quả nghiệp vụ (sai mật khẩu…), không phải token hết hạn. */
const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

export function createApiFetch({
  apiUrl,
  getToken,
  refreshSession,
  onSessionEnded,
}: ApiFetchDeps): ApiFetch {
  return async (path, init = {}) => {
    const send = (token: string | null): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (token) headers.set('Authorization', `Bearer ${token}`);
      return fetch(`${apiUrl}${path}`, { ...init, headers, credentials: 'include' });
    };

    const tokenAtSend = getToken();
    const response = await send(tokenAtSend);
    if (response.status !== 401 || tokenAtSend === null || AUTH_PATHS.includes(path)) {
      return response;
    }

    const tokenNow = getToken();
    if (tokenNow === null) return response;
    if (tokenNow === tokenAtSend) {
      const result = await refreshSession();
      if (result === 'rejected') {
        onSessionEnded();
        return response;
      }
      // Không làm mới được: giữ phiên, request này trả 401 của nó (xem JSDoc của ApiFetch).
      if (result === 'unavailable') return response;
    }
    return send(getToken());
  };
}
