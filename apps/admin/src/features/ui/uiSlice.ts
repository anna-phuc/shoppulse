import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { ThemeMode } from '@/theme/tokens';

import type { StoredUiPrefs } from './uiPersistence';

export type UiState = {
  theme: ThemeMode;
  siderCollapsed: boolean;
  /** Âm báo khi có đơn mới (T16). Mặc định tắt; giá trị đã lưu nạp sau khi mount (D-112). */
  soundEnabled: boolean;
};

export const initialUiState: UiState = {
  theme: 'light',
  siderCollapsed: false,
  soundEnabled: false,
};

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
    soundEnabledChanged(state, action: PayloadAction<boolean>) {
      state.soundEnabled = action.payload;
    },
    /** Khôi phục tuỳ chọn lưu trong localStorage sau khi mount (theme đến từ cookie, D-042). */
    uiPrefsRestored(state, action: PayloadAction<Partial<StoredUiPrefs>>) {
      const { siderCollapsed, soundEnabled } = action.payload;
      if (siderCollapsed !== undefined) state.siderCollapsed = siderCollapsed;
      if (soundEnabled !== undefined) state.soundEnabled = soundEnabled;
    },
  },
});

export const { themeChanged, siderCollapsedChanged, soundEnabledChanged, uiPrefsRestored } =
  uiSlice.actions;
export const uiReducer = uiSlice.reducer;
