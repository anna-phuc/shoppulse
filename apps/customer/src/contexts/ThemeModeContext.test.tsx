import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AppThemeProvider } from '@/theme/AppThemeProvider';

import { ThemeModeProvider, useThemeMode, type ThemeModeValue } from './ThemeModeContext';

function renderThemeMode() {
  const seen: ThemeModeValue[] = [];
  function Capture() {
    seen.push(useThemeMode());
    return null;
  }
  render(
    <AppThemeProvider>
      <ThemeModeProvider>
        <Capture />
      </ThemeModeProvider>
    </AppThemeProvider>,
  );
  const latest = () => {
    const value = seen.at(-1);
    if (!value) throw new Error('chưa render');
    return value;
  };
  return { seen, latest };
}

describe('ThemeModeContext (bọc color scheme của MUI)', () => {
  it('mặc định theo hệ điều hành (giả: sáng); setMode("dark") → class dark trên <html>, lưu lại', () => {
    const { latest } = renderThemeMode();
    expect(latest().mode).toBe('light');

    act(() => latest().setMode('dark'));
    expect(latest().mode).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('mui-mode')).toBe('dark');
  });

  it('mode đã lưu được dùng khi tải lại', () => {
    window.localStorage.setItem('mui-mode', 'dark');
    const { latest } = renderThemeMode();
    expect(latest().mode).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('setMode giữ identity giữa các render', () => {
    const { seen, latest } = renderThemeMode();
    act(() => latest().setMode('dark'));
    expect(new Set(seen.map((value) => value.setMode)).size).toBe(1);
  });
});
