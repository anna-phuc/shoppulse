import type { AppThunk } from '@/store';

import { authApi } from './authApi';
import { sessionEnded, sessionStarted } from './authSlice';

/**
 * Khởi động app: khôi phục phiên từ cookie refresh. Đi qua refresher dùng chung, nên StrictMode
 * gọi effect hai lần hay có request khác đang refresh cũng chỉ một lần `/auth/refresh`.
 * Phiên khách (cookie dùng chung, D-043) → coi như chưa đăng nhập, **không** logout để khỏi đá
 * phiên của Customer Portal.
 */
export const restoreSession = (): AppThunk<Promise<void>> => async (dispatch, getState, extra) => {
  const outcome = await extra.session.refresh();
  if (getState().auth.status !== 'unknown') return;
  if (outcome.kind === 'admin') dispatch(sessionStarted(outcome.session));
  else dispatch(sessionEnded());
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
