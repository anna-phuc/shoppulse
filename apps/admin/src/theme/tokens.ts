import { theme, type ThemeConfig } from 'antd';

export const THEME_MODES = ['light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** Design token dùng chung cho cả hai theme: màu thương hiệu, bo góc, font hệ thống có dấu tiếng Việt. */
const brandToken: ThemeConfig['token'] = {
  colorPrimary: '#4f46e5',
  borderRadius: 8,
  fontFamily:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif",
};

export const THEMES: Record<ThemeMode, ThemeConfig> = {
  light: { algorithm: theme.defaultAlgorithm, token: brandToken },
  dark: { algorithm: theme.darkAlgorithm, token: brandToken },
};

/**
 * Nền trang (`colorBgLayout`) của từng theme. Root layout (Server Component) đặt sẵn màu này cho
 * `<html>` để lần paint đầu đã đúng màu (D-042); có test so khớp với `theme.getDesignToken`.
 */
export const PAGE_BACKGROUND: Record<ThemeMode, string> = {
  light: '#f5f5f5',
  dark: '#000000',
};
