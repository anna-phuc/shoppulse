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
};

export const initialAuthState: AuthState = {
  user: null,
  accessToken: null,
  status: 'unknown',
  restoreUnavailable: false,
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
    },
    /** Refresh giữa phiên: token mới (refresh token xoay vòng nằm ở cookie). */
    tokenRefreshed(state, action: PayloadAction<LoginResponse>) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.status = 'authenticated';
    },
    /** Bắt đầu (hoặc thử lại) khôi phục phiên lúc khởi động. */
    sessionRestoreStarted(state) {
      state.restoreUnavailable = false;
    },
    /** Khôi phục phiên không có câu trả lời: giữ `unknown`, chờ người dùng thử lại. */
    sessionRestoreUnavailable(state) {
      state.restoreUnavailable = true;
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
} = authSlice.actions;
export const authReducer = authSlice.reducer;

type WithAuth = { auth: AuthState };
export const selectAuth = (state: WithAuth) => state.auth;
export const selectAccessToken = (state: WithAuth) => state.auth.accessToken;
export const selectAuthStatus = (state: WithAuth) => state.auth.status;
export const selectRestoreUnavailable = (state: WithAuth) => state.auth.restoreUnavailable;
