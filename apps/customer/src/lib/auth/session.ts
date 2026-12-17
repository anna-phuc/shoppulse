import type { AuthUser, LoginResponse } from '@shoppulse/shared-types';

/** Người dùng của Customer Portal: luôn là tài khoản khách. */
export type CustomerUser = Extract<AuthUser, { role: 'customer' }>;

/** Phiên khách: access token (chỉ giữ trong bộ nhớ) và người dùng. */
export type CustomerSession = { accessToken: string; user: CustomerUser };

/** Phiên từ body login/refresh nếu là tài khoản khách; tài khoản khác → `null`. */
export function toCustomerSession(body: LoginResponse): CustomerSession | null {
  const { user } = body;
  return user.role === 'customer' ? { accessToken: body.accessToken, user } : null;
}

/** Cùng một người dùng, cùng dữ liệu (để không thay object khi refresh trả bản sao, D-117). */
export function sameUser(a: CustomerUser | null, b: CustomerUser): boolean {
  return a !== null && a.id === b.id && a.email === b.email && a.customerId === b.customerId;
}
