import type { AppThunk } from '@/store';

import { authApi } from './authApi';
import {
  sessionEnded,
  sessionRestoreStarted,
  sessionRestoreUnavailable,
  sessionStarted,
} from './authSlice';

/**
 * Khởi động app: khôi phục phiên từ cookie refresh. Đi qua refresher dùng chung, nên StrictMode
 * gọi effect hai lần hay có request khác đang refresh cũng chỉ một lần `/auth/refresh`.
 * - `rejected` (không có cookie, cookie hết hạn hoặc bị thu hồi) → chưa đăng nhập. Không gọi logout:
 *   server đã xoá cookie khi trả 401, và cookie của Customer Portal là cookie riêng (D-049).
 * - `unavailable` (mạng, 5xx) → giữ `unknown` và báo để người dùng thử lại; không đưa về trang
 *   đăng nhập vì phiên có thể vẫn còn (D-045). Cũng dùng cho nút "Thử lại".
 */
export const restoreSession = (): AppThunk<Promise<void>> => async (dispatch, getState, extra) => {
  dispatch(sessionRestoreStarted());
  const outcome = await extra.session.refresh();
  if (getState().auth.status !== 'unknown') return;
  if (outcome.kind === 'admin') dispatch(sessionStarted(outcome.session));
  else if (outcome.kind === 'rejected') dispatch(sessionEnded());
  else dispatch(sessionRestoreUnavailable());
};

/** Đăng xuất: thu hồi refresh token ở server (lỗi mạng vẫn xoá phiên phía client). */
export const logout = (): AppThunk<Promise<void>> => async (dispatch) => {
  try {
    await dispatch(authApi.endpoints.logout.initiate()).unwrap();
  } catch {
    // Không gọi được server: cookie sẽ hết hạn; phía client vẫn kết thúc phiên.
  }
  dispatch(sessionEnded());
};
