import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { ThemeMode } from '@/theme/tokens';

export type UiState = {
  theme: ThemeMode;
  siderCollapsed: boolean;
};

export const initialUiState: UiState = { theme: 'light', siderCollapsed: false };

const uiSlice = createSlice({
  name: 'ui',
  initialState: initialUiState,
  reducers: {
    themeChanged(state, action: PayloadAction<ThemeMode>) {
      state.theme = action.payload;
    },
    siderCollapsedChanged(state, action: PayloadAction<boolean>) {
      state.siderCollapsed = action.payload;
    },
    /** Khôi phục tuỳ chọn lưu trong localStorage sau khi mount (theme đến từ cookie, D-042). */
    uiPrefsRestored(state, action: PayloadAction<{ siderCollapsed: boolean }>) {
      state.siderCollapsed = action.payload.siderCollapsed;
    },
  },
});

export const { themeChanged, siderCollapsedChanged, uiPrefsRestored } = uiSlice.actions;
export const uiReducer = uiSlice.reducer;
