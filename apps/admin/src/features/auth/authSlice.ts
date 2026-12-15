import type { AuthUser, LoginResponse } from '@shoppulse/shared-types';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

/** Access token chỉ nằm ở đây (bộ nhớ), không bao giờ vào localStorage hay cookie đọc được (D-009). */
export type AuthState = {
  user: AuthUser | null;
  accessToken: string | null;
  status: AuthStatus;
};

export const initialAuthState: AuthState = { user: null, accessToken: null, status: 'unknown' };

const authSlice = createSlice({
  name: 'auth',
  initialState: initialAuthState,
  reducers: {
    /** Đăng nhập hoặc khôi phục phiên thành công (chỉ tài khoản admin). */
    sessionStarted(state, action: PayloadAction<LoginResponse>) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.status = 'authenticated';
    },
    /** Refresh giữa phiên: token mới (refresh token xoay vòng nằm ở cookie). */
    tokenRefreshed(state, action: PayloadAction<LoginResponse>) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.status = 'authenticated';
    },
    /** Đăng xuất, refresh thất bại hoặc không có phiên admin. */
    sessionEnded() {
      return { ...initialAuthState, status: 'anonymous' as const };
    },
  },
});

export const { sessionStarted, tokenRefreshed, sessionEnded } = authSlice.actions;
export const authReducer = authSlice.reducer;

type WithAuth = { auth: AuthState };
export const selectAuth = (state: WithAuth) => state.auth;
export const selectAccessToken = (state: WithAuth) => state.auth.accessToken;
export const selectAuthStatus = (state: WithAuth) => state.auth.status;
