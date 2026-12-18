import { loginResponseSchema, type RefreshRequest } from '@shoppulse/shared-types';

import { CUSTOMER_AUDIENCE } from './audience';
import { toCustomerSession, type CustomerSession } from './session';

/**
 * Kết quả refresh, tách theo việc có nên kết thúc phiên hay không (D-045):
 * - `customer`: có phiên khách mới.
 * - `rejected`: server trả lời rõ là phiên không dùng được (401: cookie không có, hết hạn, bị thu
 *   hồi, hoặc token không thuộc tài khoản khách, D-049) → kết thúc phiên.
 * - `unavailable`: không có câu trả lời dùng được (lỗi mạng, 5xx, status khác, body sai hợp đồng)
 *   → chưa biết phiên còn hay không, **không** đăng xuất.
 */
export type RefreshOutcome =
  { kind: 'customer'; session: CustomerSession } | { kind: 'rejected' } | { kind: 'unavailable' };

export type SessionRefresher = {
  /**
   * Gọi `POST /auth/refresh` **một lần** cho mọi người gọi đồng thời (D-104): ai gọi khi đang có
   * lần refresh chạy thì nhận chung promise đó. Refresh token xoay vòng (D-009), nên hai lần refresh
   * song song sẽ khiến lần sau dùng token đã bị thu hồi và bị đăng xuất nhầm.
   * Giữa các tab, request chạy lần lượt trong Web Lock `REFRESH_LOCK_NAME` (D-110).
   */
  refresh(): Promise<RefreshOutcome>;
};

/** Một request `POST /auth/refresh` và phân loại kết quả. */
export type RefreshCall = () => Promise<RefreshOutcome>;

/** Request refresh duy nhất của Customer: body `{ audience: 'customer' }`, gửi kèm cookie. */
export function refreshCall(apiUrl: string): RefreshCall {
  return async () => {
    try {
      // Body JSON → trình duyệt gửi preflight CORS trước; server chỉ đọc `sp_refresh`.
      const response = await fetch(`${apiUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience: CUSTOMER_AUDIENCE } satisfies RefreshRequest),
      });
      // Chỉ 401 nghĩa là refresh token không còn hiệu lực (server đã xoá cookie). 403 (origin),
      // 429, 5xx… không nói gì về phiên.
      if (response.status === 401) return { kind: 'rejected' };
      if (!response.ok) return { kind: 'unavailable' };
      const parsed = loginResponseSchema.safeParse(await response.json());
      // Body sai hợp đồng (proxy, server lỗi): cookie có thể đã xoay vòng và vẫn hợp lệ.
      if (!parsed.success) return { kind: 'unavailable' };
      // Server đã từ chối sai vai trò bằng 401 (D-049); đây là lớp phòng thủ nếu server vi phạm hợp
      // đồng: phiên không phải khách thì không dùng cho Customer.
      const session = toCustomerSession(parsed.data);
      return session ? { kind: 'customer', session } : { kind: 'rejected' };
    } catch {
      // Lỗi mạng, CORS, JSON hỏng.
      return { kind: 'unavailable' };
    }
  };
}

/**
 * Tên Web Lock cho refresh của Customer (D-110). Riêng cho mỗi app: Admin và Customer dùng cookie
 * refresh khác nhau (D-049) nên không cần chờ nhau.
 */
export const REFRESH_LOCK_NAME = 'shoppulse.refresh.customer';

/**
 * Chạy `call` trong Web Lock để các tab cùng origin refresh **lần lượt** (D-110). Lock chỉ nhả khi
 * `call` xong, tức response đã về và trình duyệt đã ghi cookie refresh mới; tab vào sau gửi cookie
 * mới thay vì token vừa bị thu hồi (server coi đó là dùng lại và thu hồi cả family).
 *
 * Không có `navigator.locks` (jsdom, trình duyệt cũ, trang không phải secure context) → chạy không
 * lock như trước D-110. `call` không bao giờ reject (tự phân loại lỗi), nên `request` chỉ reject khi
 * không lấy được lock; khi đó cũng chạy không lock thay vì kẹt ở `unavailable` mãi.
 */
function withRefreshLock(call: RefreshCall): Promise<RefreshOutcome> {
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

/**
 * Mutex quanh **một** hàm `call()` gửi request (D-104). Mỗi `AuthProvider` một refresher, không biến
 * module, nên SSR không chia sẻ trạng thái giữa các request và mỗi test có refresher riêng.
 * `call` chạy trong Web Lock giữa các tab (D-110); mutex nằm ngoài lock nên cả tab chỉ xếp hàng một
 * lần, một request.
 */
export function createSessionRefresher(call: RefreshCall): SessionRefresher {
  let inFlight: Promise<RefreshOutcome> | null = null;
  return {
    refresh() {
      inFlight ??= withRefreshLock(call).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}
