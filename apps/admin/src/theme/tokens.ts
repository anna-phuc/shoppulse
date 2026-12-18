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

/** Màu thương hiệu dùng làm chữ trên nền tối: ≥ 4,5:1 trên nền container, nền nổi và nền mục menu đang chọn. */
const DARK_BRAND_TEXT = '#9590ff';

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
    // Link mặc định của AntD là xanh #1677ff (4,1:1 trên nền trắng); dùng màu thương hiệu (6,3:1).
    colorLink: brandToken.colorPrimary,
    // Đỏ mặc định #ff4d4f: 3,3:1 trên nền trắng (nút "Huỷ đơn", Tag "Mất kết nối"). red-7 đạt 5,6:1, chữ trắng
    // trên nền đỏ (nút danger chính) cũng 5,6:1.
    colorError: '#cf1322',
  },
  dark: {
    colorTextDescription: 'rgba(255, 255, 255, 0.55)',
    colorTextTertiary: 'rgba(255, 255, 255, 0.55)',
    colorTextPlaceholder: 'rgba(255, 255, 255, 0.5)',
    // Algorithm tối giữ màu thương hiệu tối (#463fc6, 2,4:1 trên nền tối): đủ cho nền nút chữ trắng, không
    // đủ cho chữ. Chữ màu thương hiệu (link, logo, mục menu đang chọn) dùng bản sáng hơn.
    // `colorLink` là seed: algorithm tối làm tối đi (#b0acff → #9995dc, 6:1 trên nền nổi); hover/active là
    // map token, đặt thẳng để hover không tối hơn (mặc định #5a587e).
    colorLink: '#b0acff',
    colorLinkHover: '#c4c1ff',
    colorLinkActive: DARK_BRAND_TEXT,
    colorPrimaryText: DARK_BRAND_TEXT,
  },
};

/**
 * Màu chữ của `Tag` (trạng thái đơn, badge kết nối, "Sắp hết"). Tag preset vẽ chữ màu `<preset>7` trên nền
 * `<preset>1`, Tag trạng thái vẽ `colorSuccess`/`colorWarning` trên nền nhạt tương ứng: nhiều màu dưới 4,5:1
 * (xanh lá 2,2:1, vàng 2,8:1). Chỉ đổi trong `Tag`, các component khác giữ màu AntD.
 */
const tagToken: Record<ThemeMode, NonNullable<ThemeConfig['components']>['Tag']> = {
  light: {
    gold7: '#874d00',
    cyan7: '#006d75',
    green7: '#237804',
    orange7: '#ad4e00',
    colorSuccess: '#237804',
    colorWarning: '#874d00',
  },
  dark: {
    geekblue7: '#7f9ef3',
    // "Mất kết nối": đỏ của theme tối trên nền đỏ tối chỉ 4,0:1.
    colorError: '#f37370',
  },
};

export const THEMES: Record<ThemeMode, ThemeConfig> = {
  light: {
    algorithm: theme.defaultAlgorithm,
    token: { ...brandToken, ...contrastToken.light },
    components: { Tag: tagToken.light },
  },
  dark: {
    algorithm: theme.darkAlgorithm,
    token: { ...brandToken, ...contrastToken.dark },
    components: {
      Menu: { itemSelectedColor: DARK_BRAND_TEXT },
      Tag: tagToken.dark,
      // Nút danger ("Huỷ đơn" trong Drawer): đỏ của theme tối #dc4446 chỉ 3,9:1 trên nền nổi. Đỏ sáng hơn (bảng
      // màu tối của seed #ff7875) đạt 4,9:1; trên nền đỏ đó chữ trắng chỉ 3,4:1 nên nút danger chính dùng chữ
      // tối, như AntD tự chọn cho Tag solid trên nền sáng. Chỉ trong `Button`: màu đỏ của chỗ khác giữ nguyên.
      Button: {
        colorError: '#dc6966',
        colorErrorHover: '#e89590',
        colorErrorActive: '#ad5553',
        dangerColor: 'rgba(0, 0, 0, 0.88)',
      },
    },
  },
};

/**
 * Nền trang (`colorBgLayout`) của từng theme. Root layout (Server Component) đặt sẵn màu này cho
 * `<html>` để lần paint đầu đã đúng màu (D-042); có test so khớp với `theme.getDesignToken`.
 */
export const PAGE_BACKGROUND: Record<ThemeMode, string> = {
  light: '#f5f5f5',
  dark: '#000000',
};
