import { createTheme, type ThemeOptions } from '@mui/material/styles';

import { COLOR_SCHEME_ATTRIBUTE } from './colorMode';
import { CUSTOMER_PALETTE } from './palette';

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif';

/**
 * Theme Customer (D-118): CSS variables + hai color scheme. Mode chọn bằng class trên `<html>`
 * (`colorSchemeSelector: 'class'`), `InitColorSchemeScript` đặt class đó trước lần paint đầu, nên
 * bật dark mode rồi F5 không chớp nền sáng. Theme là hằng số: đổi mode chỉ đổi class, không tạo lại
 * theme; override dùng `theme.vars` để tự theo scheme.
 */
export const THEME_OPTIONS = {
  cssVariables: { colorSchemeSelector: COLOR_SCHEME_ATTRIBUTE },
  colorSchemes: {
    light: { palette: CUSTOMER_PALETTE.light },
    dark: { palette: CUSTOMER_PALETTE.dark },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: FONT_STACK,
    h1: { fontSize: '1.75rem', fontWeight: 700 },
    h2: { fontSize: '1.5rem', fontWeight: 700 },
    h3: { fontSize: '1.25rem', fontWeight: 700 },
    button: { fontWeight: 600 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { textTransform: 'none', borderRadius: 12, fontWeight: 600, minHeight: 44 },
      },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 16,
          borderColor: t.vars?.palette.divider,
        }),
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 600 },
      },
    },
  },
} satisfies ThemeOptions;

export const theme = createTheme(THEME_OPTIONS);
