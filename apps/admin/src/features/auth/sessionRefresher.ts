import {
  loginResponseSchema,
  type LoginResponse,
  type RefreshRequest,
} from '@shoppulse/shared-types';

import { API_URL } from '@/config';

import { ADMIN_AUDIENCE } from './audience';

/**
 * Kết quả refresh, tách theo việc có nên kết thúc phiên hay không (D-045):
 * - `admin`: có phiên admin mới.
 * - `rejected`: server trả lời rõ là phiên không dùng được cho Admin (401: cookie hết hạn, bị thu
 *   hồi, không có, hoặc token không thuộc tài khoản admin, D-049) → kết thúc phiên.
 * - `unavailable`: không có câu trả lời dùng được (lỗi mạng, 5xx, status khác, body sai hợp đồng)
 *   → chưa biết phiên còn hay không, **không** đăng xuất; lần sau thử lại.
 */
export type RefreshOutcome =
  { kind: 'admin'; session: LoginResponse } | { kind: 'rejected' } | { kind: 'unavailable' };

export type SessionRefresher = {
  /**
   * Gọi `POST /auth/refresh` **một lần** cho mọi người gọi đồng thời (D-104): ai gọi khi đã có
   * lần refresh đang chạy thì nhận chung promise đó. Refresh token xoay vòng (D-009), nên hai lần
   * refresh song song sẽ khiến lần sau dùng token đã bị thu hồi và bị đăng xuất nhầm.
   */
  refresh(): Promise<RefreshOutcome>;
};

/** Mỗi store một refresher (truyền qua `extraArgument` của thunk), không dùng biến module. */
export function createSessionRefresher(): SessionRefresher {
  let inFlight: Promise<RefreshOutcome> | null = null;

  async function callRefresh(): Promise<RefreshOutcome> {
    try {
      // Body JSON → trình duyệt gửi preflight CORS trước; server chỉ đọc `sp_refresh_admin`.
      const response = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience: ADMIN_AUDIENCE } satisfies RefreshRequest),
      });
      // Chỉ 401 nghĩa là refresh token không còn hiệu lực (server đã xoá cookie). 403 (origin),
      // 429, 5xx… không nói gì về phiên.
      if (response.status === 401) return { kind: 'rejected' };
      if (!response.ok) return { kind: 'unavailable' };
      const parsed = loginResponseSchema.safeParse(await response.json());
      // Body sai hợp đồng (proxy, server lỗi): cookie có thể đã xoay vòng và vẫn hợp lệ.
      if (!parsed.success) return { kind: 'unavailable' };
      // Server đã từ chối sai vai trò bằng 401 (D-049); đây chỉ là lớp phòng thủ nếu server vi phạm
      // hợp đồng: phiên không phải admin thì không dùng cho Admin.
      return parsed.data.user.role === 'admin'
        ? { kind: 'admin', session: parsed.data }
        : { kind: 'rejected' };
    } catch {
      // Lỗi mạng, CORS, JSON hỏng.
      return { kind: 'unavailable' };
    }
  }

  return {
    refresh() {
      inFlight ??= callRefresh().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}

/** Thunk extra argument của store Admin. */
export type ThunkExtra = { session: SessionRefresher };

export function isThunkExtra(value: unknown): value is ThunkExtra {
  return (
    typeof value === 'object' &&
    value !== null &&
    'session' in value &&
    typeof value.session === 'object' &&
    value.session !== null &&
    'refresh' in value.session &&
    typeof value.session.refresh === 'function'
  );
}
