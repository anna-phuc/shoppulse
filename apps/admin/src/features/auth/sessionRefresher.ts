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
   * Giữa các tab, request chạy lần lượt trong Web Lock `REFRESH_LOCK_NAME` (D-110).
   */
  refresh(): Promise<RefreshOutcome>;
};

/**
 * Tên Web Lock cho refresh của Admin (D-110). Riêng cho mỗi app: Admin và Customer dùng cookie refresh
 * khác nhau (D-049) nên không cần chờ nhau.
 */
export const REFRESH_LOCK_NAME = 'shoppulse.refresh.admin';

/**
 * Chạy `call` trong Web Lock để các tab cùng origin refresh **lần lượt** (D-110). Lock chỉ nhả khi
 * `call` xong, tức response đã về và trình duyệt đã ghi cookie refresh mới; tab vào sau gửi cookie
 * mới thay vì token vừa bị thu hồi (server coi đó là dùng lại và thu hồi cả family).
 *
 * Không có `navigator.locks` (jsdom, trình duyệt cũ, trang không phải secure context) → chạy không
 * lock như trước D-110. `call` không bao giờ reject (tự phân loại lỗi), nên `request` chỉ reject khi
 * không lấy được lock; khi đó cũng chạy không lock thay vì kẹt ở `unavailable` mãi.
 */
function withRefreshLock(call: () => Promise<RefreshOutcome>): Promise<RefreshOutcome> {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return call();
  let started = false;
  return navigator.locks
    .request(REFRESH_LOCK_NAME, () => {
      started = true;
      return call();
    })
    .catch((): Promise<RefreshOutcome> | RefreshOutcome =>
      // Đã gửi request mà vẫn lỗi thì không gửi lần hai (token có thể đã xoay vòng).
      started ? { kind: 'unavailable' } : call(),
    );
}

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
      // Mutex trong tab (D-104) nằm ngoài lock: cả tab chỉ xếp hàng một lần, một request.
      inFlight ??= withRefreshLock(callRefresh).finally(() => {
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
