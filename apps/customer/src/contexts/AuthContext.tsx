'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { ApiFetch, SessionRefreshResult } from '@/lib/auth/apiFetch';
import type { LoginResult } from '@/lib/auth/loginRequest';
import { restoreSession } from '@/lib/auth/restoreSession';
import { sameUser, type CustomerUser } from '@/lib/auth/session';
import { SessionCore } from '@/lib/auth/sessionCore';
import { API_URL } from '@/lib/config';

import { createStrictContext, useStrictContext } from './strictContext';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

/**
 * Trạng thái khôi phục phiên lúc khởi động, chỉ có nghĩa khi `status === 'unknown'` (D-119):
 * `pending` đang thử; `waking` máy chủ chưa trả lời, đang chờ tự thử lại; `unavailable` hết lượt,
 * chờ người dùng bấm "Thử lại".
 */
export type RestoreState = 'pending' | 'waking' | 'unavailable';

export type AuthValue = {
  user: CustomerUser | null;
  status: AuthStatus;
  restore: RestoreState;
  /**
   * `true` khi `anonymous` vì người dùng đăng xuất (không phải phiên hết hạn): `AuthGate` chuyển về
   * `/login` không kèm `next`.
   */
  signedOut: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  /** Access token mới nhất, đọc lúc cần. Token **không** nằm trong value (D-117). */
  getAccessToken: () => string | null;
  /** Bắt đầu một chuỗi khôi phục mới sau khi hết lượt tự thử lại. */
  retryRestore: () => void;
};

/**
 * Hạ tầng phiên cho hook dữ liệu và SocketProvider. Value tạo một lần, **không bao giờ đổi** (D-117),
 * nên consumer không re-render vì đăng nhập, đăng xuất hay đổi token.
 */
export type AuthSessionValue = {
  apiFetch: ApiFetch;
  /** Làm mới phiên qua refresher có mutex; `refreshed` → `getAccessToken()` đã trả token mới. */
  refreshSession: () => Promise<SessionRefreshResult>;
  getAccessToken: () => string | null;
};

type AuthState = {
  user: CustomerUser | null;
  status: AuthStatus;
  restore: RestoreState;
  signedOut: boolean;
};

const INITIAL: AuthState = { user: null, status: 'unknown', restore: 'pending', signedOut: false };

const AuthContext = createStrictContext<AuthValue>('AuthContext');
const AuthSessionContext = createStrictContext<AuthSessionValue>('AuthSessionContext');

/**
 * Phiên khách (D-117):
 * - Access token **không** nằm trong state/value: `SessionCore` (tạo một lần) giữ nó như một ref;
 *   refresh 15 phút một lần chỉ ghi trường đó, không setState, nên không component nào render lại.
 *   `user` chỉ thay khi dữ liệu khác (refresh trả object mới cùng nội dung).
 * - Khôi phục từ cookie khi tải trang; trong lúc chưa biết (`unknown`) mọi trang hiện màn chờ, nên
 *   không nháy form đăng nhập. `unavailable` → tự thử lại có giới hạn (D-119).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(INITIAL);
  const [core] = useState(
    () =>
      new SessionCore(API_URL, {
        onSession: (user) => {
          setState((prev) => {
            // Refresh trả object mới cùng nội dung: giữ nguyên state để không ai render lại.
            if (prev.status === 'authenticated' && sameUser(prev.user, user)) return prev;
            return {
              user: sameUser(prev.user, user) ? prev.user : user,
              status: 'authenticated',
              restore: 'pending',
              signedOut: false,
            };
          });
        },
        onEnded: (reason) => {
          setState({
            user: null,
            status: 'anonymous',
            restore: 'pending',
            signedOut: reason === 'signedOut',
          });
        },
      }),
  );

  const retryRestore = useCallback(() => {
    setState((prev) => (prev.restore === 'unavailable' ? { ...prev, restore: 'pending' } : prev));
  }, []);

  // Khôi phục phiên. StrictMode: chuỗi của lần mount đầu bị abort trong cleanup, lần thử của nó dùng
  // chung request với chuỗi thứ hai qua mutex (D-104) → một request mỗi lần thử.
  const restoreBlocked = state.restore === 'unavailable';
  useEffect(() => {
    if (state.status !== 'unknown' || restoreBlocked) return;
    const controller = new AbortController();
    const onWaking = () => {
      setState((prev) => (prev.status === 'unknown' ? { ...prev, restore: 'waking' } : prev));
    };
    void restoreSession(core.refresh, controller.signal, onWaking).then((result) => {
      if (result.kind === 'aborted') return;
      if (result.kind === 'customer') core.start(result.session);
      // Không gọi logout: server đã xoá cookie khi trả 401.
      else if (result.kind === 'rejected') core.end();
      else setState((prev) => ({ ...prev, restore: 'unavailable' }));
    });
    return () => {
      controller.abort();
    };
  }, [state.status, restoreBlocked, core]);

  const value = useMemo<AuthValue>(
    () => ({
      user: state.user,
      status: state.status,
      restore: state.restore,
      signedOut: state.signedOut,
      login: core.login,
      logout: core.logout,
      getAccessToken: core.getAccessToken,
      retryRestore,
    }),
    [state, core, retryRestore],
  );
  const session = useMemo<AuthSessionValue>(
    () => ({
      apiFetch: core.apiFetch,
      refreshSession: core.refreshSession,
      getAccessToken: core.getAccessToken,
    }),
    [core],
  );

  return (
    <AuthSessionContext value={session}>
      <AuthContext value={value}>{children}</AuthContext>
    </AuthSessionContext>
  );
}

export function useAuth(): AuthValue {
  return useStrictContext(AuthContext, 'useAuth', 'AuthProvider');
}

export function useAuthSession(): AuthSessionValue {
  return useStrictContext(AuthSessionContext, 'useAuthSession', 'AuthProvider');
}

/** `fetch` tới REST API có access token và refresh có mutex (xem `ApiFetch`). */
export function useApiFetch(): ApiFetch {
  return useStrictContext(AuthSessionContext, 'useApiFetch', 'AuthProvider').apiFetch;
}
