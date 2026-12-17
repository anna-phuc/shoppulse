import { isAnyOf, type TypedStartListening } from '@reduxjs/toolkit';

import { sessionEnded } from '@/features/auth/authSlice';
import { writeUiPrefs } from '@/features/ui/uiPersistence';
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

  // Ghi đủ mọi tuỳ chọn từ state (sau reducer), để đổi một tuỳ chọn không xoá tuỳ chọn kia.
  startListening({
    matcher: isAnyOf(siderCollapsedChanged, soundEnabledChanged),
    effect: (_action, { getState }) => {
      const { siderCollapsed, soundEnabled } = getState().ui;
      writeUiPrefs(window.localStorage, { siderCollapsed, soundEnabled });
    },
  });
}
