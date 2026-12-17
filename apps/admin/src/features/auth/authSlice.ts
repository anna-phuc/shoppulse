import type { AuthUser, LoginResponse } from '@shoppulse/shared-types';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

/** Access token chỉ nằm ở đây (bộ nhớ), không bao giờ vào localStorage hay cookie đọc được (D-009). */
export type AuthState = {
  user: AuthUser | null;
  accessToken: string | null;
  status: AuthStatus;
  /**
   * Lần khôi phục phiên lúc khởi động không có câu trả lời (mạng, 5xx): `status` vẫn `unknown`,
   * UI hiện nút "Thử lại" thay vì đưa về trang đăng nhập (D-045).
   */
  restoreUnavailable: boolean;
  /**
   * Lần khôi phục lúc khởi động vừa gặp `unavailable` và đang tự thử lại theo lịch (D-116): máy chủ
   * có thể đang thức dậy. UI hiện "Máy chủ đang khởi động, tự thử lại…" thay vì nút "Thử lại".
   */
  restoreWaking: boolean;
};

export const initialAuthState: AuthState = {
  user: null,
  accessToken: null,
  status: 'unknown',
  restoreUnavailable: false,
  restoreWaking: false,
};

const authSlice = createSlice({
  name: 'auth',
  initialState: initialAuthState,
  reducers: {
    /** Đăng nhập hoặc khôi phục phiên thành công (chỉ tài khoản admin). */
    sessionStarted(state, action: PayloadAction<LoginResponse>) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.status = 'authenticated';
      state.restoreUnavailable = false;
      state.restoreWaking = false;
    },
    /** Refresh giữa phiên: token mới (refresh token xoay vòng nằm ở cookie). */
    tokenRefreshed(state, action: PayloadAction<LoginResponse>) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.status = 'authenticated';
    },
    /**
     * Bắt đầu một chuỗi khôi phục phiên lúc khởi động. Nút "Thử lại" dispatch action này:
     * `SessionBootstrap` thấy `restoreUnavailable` tắt thì chạy chuỗi mới (D-116).
     */
    sessionRestoreStarted(state) {
      state.restoreUnavailable = false;
      state.restoreWaking = false;
    },
    /**
     * Lần thử vừa rồi `unavailable`, còn lượt: hẹn thử lại `retry` (1–5) sau `delayMs` (D-116).
     * Payload chỉ để quan sát (test, devtools); state chỉ giữ cờ.
     */
    sessionRestoreWaking(state, _action: PayloadAction<{ retry: number; delayMs: number }>) {
      state.restoreWaking = true;
    },
    /** Hết lượt tự thử lại mà vẫn không có câu trả lời: giữ `unknown`, chờ người dùng bấm "Thử lại". */
    sessionRestoreUnavailable(state) {
      state.restoreUnavailable = true;
      state.restoreWaking = false;
    },
    /** Đăng xuất, server từ chối refresh hoặc không có phiên admin. */
    sessionEnded() {
      return { ...initialAuthState, status: 'anonymous' as const };
    },
  },
});

export const {
  sessionStarted,
  tokenRefreshed,
  sessionEnded,
  sessionRestoreStarted,
  sessionRestoreUnavailable,
  sessionRestoreWaking,
} = authSlice.actions;
export const authReducer = authSlice.reducer;

type WithAuth = { auth: AuthState };
export const selectAuth = (state: WithAuth) => state.auth;
export const selectAccessToken = (state: WithAuth) => state.auth.accessToken;
export const selectAuthStatus = (state: WithAuth) => state.auth.status;
export const selectRestoreUnavailable = (state: WithAuth) => state.auth.restoreUnavailable;
export const selectRestoreWaking = (state: WithAuth) => state.auth.restoreWaking;
