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

/**
 * Chỉnh token để chữ đạt tương phản WCAG AA 4,5:1 (axe, T21, D-124). Mặc định của AntD dùng độ mờ 0,45 cho
 * chữ mô tả (tiêu đề Statistic, `Typography type="secondary"`, nhãn Descriptions): 3,35:1 trên nền trắng,
 * 4,4:1 trên nền nổi của theme tối. Placeholder (0,25) cũng là chữ phải đọc được (1,8:1).
 */
const contrastToken: Record<ThemeMode, ThemeConfig['token']> = {
  light: {
    colorTextDescription: 'rgba(0, 0, 0, 0.58)',
    colorTextTertiary: 'rgba(0, 0, 0, 0.58)',
    colorTextPlaceholder: 'rgba(0, 0, 0, 0.55)',
  },
  dark: {
    colorTextDescription: 'rgba(255, 255, 255, 0.55)',
    colorTextTertiary: 'rgba(255, 255, 255, 0.55)',
    colorTextPlaceholder: 'rgba(255, 255, 255, 0.5)',
  },
};

export const THEMES: Record<ThemeMode, ThemeConfig> = {
  light: { algorithm: theme.defaultAlgorithm, token: { ...brandToken, ...contrastToken.light } },
  dark: { algorithm: theme.darkAlgorithm, token: { ...brandToken, ...contrastToken.dark } },
};

/**
 * Nền trang (`colorBgLayout`) của từng theme. Root layout (Server Component) đặt sẵn màu này cho
 * `<html>` để lần paint đầu đã đúng màu (D-042); có test so khớp với `theme.getDesignToken`.
 */
export const PAGE_BACKGROUND: Record<ThemeMode, string> = {
  light: '#f5f5f5',
  dark: '#000000',
};
