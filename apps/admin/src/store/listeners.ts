import type { TypedStartListening } from '@reduxjs/toolkit';

import { sessionEnded } from '@/features/auth/authSlice';
import { writeSoundPref, writeUiPrefs } from '@/features/ui/uiPersistence';
import {
  siderCollapsedChanged,
  soundEnabledChanged,
  themeChanged,
  type UiState,
} from '@/features/ui/uiSlice';
import { api } from '@/services/api';
import { writeThemeCookie } from '@/theme/themeCookie';

type State = { ui: UiState };

/** Side effect của slice tách khỏi reducer: reducer thuần, lưu trữ nằm ở đây. */
export function registerListeners(startListening: TypedStartListening<State>) {
  // Phiên kết thúc: xoá mọi cache dữ liệu server của tài khoản cũ.
  startListening({
    actionCreator: sessionEnded,
    effect: (_action, { dispatch }) => {
      dispatch(api.util.resetApiState());
    },
  });

  startListening({
    actionCreator: themeChanged,
    effect: (action) => {
      writeThemeCookie(action.payload);
    },
  });

  startListening({
    actionCreator: siderCollapsedChanged,
    effect: (action) => {
      writeUiPrefs(window.localStorage, { siderCollapsed: action.payload });
    },
  });

  // Key riêng: đổi âm báo không đụng bản lưu của Sider (D-058).
  startListening({
    actionCreator: soundEnabledChanged,
    effect: (action) => {
      writeSoundPref(window.localStorage, action.payload);
    },
  });
}
