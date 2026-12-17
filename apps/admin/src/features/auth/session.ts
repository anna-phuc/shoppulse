import type { AppThunk } from '@/store';

import { authApi } from './authApi';
import {
  sessionEnded,
  sessionRestoreStarted,
  sessionRestoreUnavailable,
  sessionRestoreWaking,
  sessionStarted,
} from './authSlice';

/**
 * Lịch tự thử lại khi khôi phục phiên lúc khởi động gặp `unavailable` (D-116): server demo (Railway
 * Free) ngủ khi rảnh và trả 502 ở request đầu lúc thức dậy. Phần tử thứ i là thời gian chờ trước
 * lần **thử lại** thứ i + 1, nên một chuỗi có tối đa 1 lần đầu + 5 lần thử lại = 6 request.
 */
export const RESTORE_RETRY_DELAYS_MS: readonly number[] = [3_000, 6_000, 10_000, 15_000, 20_000];

/** Chờ `ms`; `false` nếu bị huỷ (hẹn giờ được xoá ngay khi `signal` abort). */
function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Khởi động app: khôi phục phiên từ cookie refresh. Mỗi lần thử đi qua refresher dùng chung (D-104),
 * nên StrictMode gọi effect hai lần hay có request khác đang refresh cũng chỉ một lần `/auth/refresh`.
 * - `admin` → vào app.
 * - `rejected` (không có cookie, cookie hết hạn hoặc bị thu hồi) → chưa đăng nhập. Không gọi logout:
 *   server đã xoá cookie khi trả 401, và cookie của Customer Portal là cookie riêng (D-049).
 * - `unavailable` (mạng, 5xx) → giữ `unknown`, không đưa về trang đăng nhập vì phiên có thể vẫn còn
 *   (D-045). Còn lượt thì báo "đang khởi động" và tự thử lại theo `RESTORE_RETRY_DELAYS_MS`; hết
 *   lượt thì báo lỗi để người dùng bấm "Thử lại" (một chuỗi mới, D-116).
 *
 * `signal` do `SessionBootstrap` giữ: abort (unmount, effect chạy lại) thì huỷ hẹn giờ và bỏ kết quả
 * của lần thử đang chờ. Chỉ dùng lúc khởi động; giữa phiên vẫn theo D-045/D-051.
 */
export const restoreSession =
  (signal: AbortSignal): AppThunk<Promise<void>> =>
  async (dispatch, getState, extra) => {
    dispatch(sessionRestoreStarted());
    for (let retry = 0; ; retry++) {
      const outcome = await extra.session.refresh();
      if (signal.aborted || getState().auth.status !== 'unknown') return;
      if (outcome.kind === 'admin') {
        dispatch(sessionStarted(outcome.session));
        return;
      }
      if (outcome.kind === 'rejected') {
        dispatch(sessionEnded());
        return;
      }
      const delayMs = RESTORE_RETRY_DELAYS_MS[retry];
      if (delayMs === undefined) {
        dispatch(sessionRestoreUnavailable());
        return;
      }
      dispatch(sessionRestoreWaking({ retry: retry + 1, delayMs }));
      if (!(await wait(delayMs, signal))) return;
      // `sessionEnded` (đăng xuất ở tab này, refresh giữa phiên bị từ chối) trong lúc chờ.
      if (getState().auth.status !== 'unknown') return;
    }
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
