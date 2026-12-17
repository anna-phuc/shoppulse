import {
  apiErrorBodySchema,
  loginResponseSchema,
  type LoginRequest,
} from '@shoppulse/shared-types';

import { CUSTOMER_AUDIENCE } from './audience';
import { toCustomerSession, type CustomerSession } from './session';

/**
 * Lỗi đăng nhập. `server`: server trả body lỗi đúng hợp đồng → hiện nguyên message của server
 * (401 sai thông tin, 403 tài khoản admin, 429 quá nhiều lần…). Các loại còn lại dùng câu dự phòng.
 */
export type LoginError =
  | { kind: 'server'; status: number; message: string }
  | { kind: 'status'; status: number }
  | { kind: 'network' }
  | { kind: 'notCustomer' };

export type LoginResult = { ok: true; session: CustomerSession } | { ok: false; error: LoginError };

/**
 * `POST /auth/login` với `{ email, password, audience: 'customer' }`. Tài khoản admin bị server từ
 * chối bằng 403 **trước khi** đặt cookie (D-049), nên không có gì phải dọn: không gọi `/auth/logout`.
 */
export async function loginRequest(
  apiUrl: string,
  email: string,
  password: string,
): Promise<LoginResult> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        audience: CUSTOMER_AUDIENCE,
      } satisfies LoginRequest),
    });
  } catch {
    return { ok: false, error: { kind: 'network' } };
  }

  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsed = apiErrorBodySchema.safeParse(body);
    return {
      ok: false,
      error: parsed.success
        ? { kind: 'server', status: response.status, message: parsed.data.error.message }
        : { kind: 'status', status: response.status },
    };
  }
  const parsed = loginResponseSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: { kind: 'status', status: response.status } };
  // Phòng thủ nếu server vi phạm hợp đồng: không mở phiên. Cookie đó sẽ bị server thu hồi ở lần
  // refresh đầu tiên vì sai audience, nên cũng không gọi logout.
  const session = toCustomerSession(parsed.data);
  return session ? { ok: true, session } : { ok: false, error: { kind: 'notCustomer' } };
}
