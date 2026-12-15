import {
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';

import { API_URL } from '@/config';
import { selectAccessToken, sessionEnded, tokenRefreshed } from '@/features/auth/authSlice';
import { isThunkExtra } from '@/features/auth/sessionRefresher';

type StateWithToken = Parameters<typeof selectAccessToken>[0];

function isStateWithToken(state: unknown): state is StateWithToken {
  return typeof state === 'object' && state !== null && 'auth' in state;
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_URL,
  credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const state = getState();
    const token = isStateWithToken(state) ? selectAccessToken(state) : null;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

/** 401 của chính các route auth là kết quả nghiệp vụ (sai mật khẩu…), không phải token hết hạn. */
const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];
const urlOf = (args: string | FetchArgs) => (typeof args === 'string' ? args : args.url);

/**
 * baseQuery có reauth (D-104):
 * 1. Gửi request với access token hiện tại.
 * 2. Gặp 401 (trừ route auth):
 *    - token vẫn là token lúc gửi → chờ refresh dùng chung (một promise cho mọi request đang chờ);
 *    - token đã đổi (request khác vừa refresh xong) → thử lại ngay, không refresh lần nữa;
 *    - phiên đã kết thúc trong lúc chờ (token null) → trả 401, không refresh lại.
 * 3. Refresh thành công → thử lại đúng một lần. Server từ chối (`rejected`) → kết thúc phiên
 *    (listener reset cache, AuthGate đưa về trang đăng nhập). Không làm mới được (`unavailable`:
 *    mạng, 5xx) → giữ phiên, trả 401 của request này; request sau refresh lại (D-045).
 */
export const baseQueryWithReauth: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const currentToken = () => {
    const state = api.getState();
    return isStateWithToken(state) ? selectAccessToken(state) : null;
  };
  const tokenAtSend = currentToken();
  const result = await rawBaseQuery(args, api, extraOptions);
  if (result.error?.status !== 401 || AUTH_PATHS.includes(urlOf(args))) return result;

  const tokenNow = currentToken();
  if (tokenNow === tokenAtSend) {
    if (!isThunkExtra(api.extra))
      throw new Error('Store Admin thiếu session refresher (makeStore)');
    const outcome = await api.extra.session.refresh();
    if (outcome.kind === 'rejected') {
      api.dispatch(sessionEnded());
      return result;
    }
    // Không làm mới được (mạng, 5xx): giữ phiên, request này trả lỗi; request sau sẽ refresh lại.
    if (outcome.kind === 'unavailable') return result;
    // Nhiều request cùng chờ sẽ cùng dispatch payload giống nhau: idempotent.
    api.dispatch(tokenRefreshed(outcome.session));
  } else if (tokenNow === null) {
    return result;
  }
  return rawBaseQuery(args, api, extraOptions);
};
