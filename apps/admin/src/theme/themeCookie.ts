import type { ThemeMode } from './tokens';

/** Cookie lưu theme (D-042): server đọc để SSR đúng theme ngay lần paint đầu. */
export const THEME_COOKIE = 'sp_admin_theme';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Giá trị lạ hoặc thiếu → sáng. */
export function parseThemeMode(value: string | undefined): ThemeMode {
  return value === 'dark' ? 'dark' : 'light';
}

/** Ghi cookie phía client; không httpOnly vì không nhạy cảm và client cần ghi. */
export function writeThemeCookie(mode: ThemeMode): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${THEME_COOKIE}=${mode}; Path=/; Max-Age=${String(ONE_YEAR_SECONDS)}; SameSite=Lax${secure}`;
}

/** Áp theme cho `<html>` (nền, color-scheme) khi đổi theme không reload trang. */
export function applyThemeToDocument(mode: ThemeMode, background: string): void {
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  root.style.background = background;
}
