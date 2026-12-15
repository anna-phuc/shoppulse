import { loginResponseSchema, type LoginResponse } from '@shoppulse/shared-types';

import { API_URL } from '@/config';

export type RefreshOutcome =
  { kind: 'admin'; session: LoginResponse } | { kind: 'not-admin' } | { kind: 'failed' };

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
      const response = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) return { kind: 'failed' };
      const parsed = loginResponseSchema.safeParse(await response.json());
      if (!parsed.success) return { kind: 'failed' };
      // Cookie dùng chung với Customer (D-043): phiên khách không phải phiên Admin.
      return parsed.data.user.role === 'admin'
        ? { kind: 'admin', session: parsed.data }
        : { kind: 'not-admin' };
    } catch {
      return { kind: 'failed' };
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
