'use client';

import { useColorScheme } from '@mui/material/styles';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';

import { createStrictContext, useStrictContext } from './strictContext';

export type ColorMode = 'light' | 'dark';

export type ThemeModeValue = {
  /** Mode đang hiển thị (`system` đã được giải); `null` khi chưa biết (server, render đầu). */
  mode: ColorMode | null;
  /** Lưu lựa chọn (localStorage của MUI); `system` để theo hệ điều hành. */
  setMode: (mode: ColorMode | 'system') => void;
};

const ThemeModeContext = createStrictContext<ThemeModeValue>('ThemeModeContext');

/**
 * Bọc API color scheme của MUI (`useColorScheme`), phải nằm trong `ThemeProvider` của MUI. Màu đổi
 * bằng CSS variables nên đổi mode không cần re-render cây; chỉ consumer của context này (Switch ở
 * `/account`) render lại vì value đổi.
 */
export function ThemeModeProvider({ children }: { children: ReactNode }) {
  const { mode, systemMode, setMode: setMuiMode } = useColorScheme();
  const resolved: ColorMode | null = (mode === 'system' ? systemMode : mode) ?? null;
  // `setMode` của MUI đổi identity mỗi lần mode đổi; giữ bản mới nhất trong ref để `setMode` của
  // context ổn định (consumer không phải render lại chỉ vì hàm mới).
  const muiSetModeRef = useRef(setMuiMode);
  useEffect(() => {
    muiSetModeRef.current = setMuiMode;
  }, [setMuiMode]);
  const setMode = useCallback((next: ColorMode | 'system') => {
    muiSetModeRef.current(next);
  }, []);
  const value = useMemo<ThemeModeValue>(() => ({ mode: resolved, setMode }), [resolved, setMode]);
  return <ThemeModeContext value={value}>{children}</ThemeModeContext>;
}

export function useThemeMode(): ThemeModeValue {
  return useStrictContext(ThemeModeContext, 'useThemeMode', 'ThemeModeProvider');
}
