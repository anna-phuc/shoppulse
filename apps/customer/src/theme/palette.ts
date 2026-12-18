/**
 * Bảng màu Customer: xanh ngọc + cam đào, khác hẳn Admin (indigo `#4f46e5`) để hai app có cá tính
 * riêng (SPEC "Khung giao diện chung"). Màu chữ trên nền primary đạt tương phản AA.
 */
export const CUSTOMER_PALETTE = {
  light: {
    // MUI chọn chữ trắng khi tương phản ≥ 3 (mặc định): Chip "Đã xác nhận" (info) 3,85:1, "Đang giao"
    // (warning) 3,11:1. Ngưỡng 4,5 (WCAG AA cho chữ thường) để MUI chuyển sang chữ tối khi trắng không đủ.
    contrastThreshold: 4.5,
    primary: { main: '#0f766e', light: '#14b8a6', dark: '#115e59', contrastText: '#ffffff' },
    secondary: { main: '#c2410c', light: '#f08a5d', dark: '#9a3412', contrastText: '#ffffff' },
    background: { default: '#f5faf9', paper: '#ffffff' },
    text: { primary: '#10201e', secondary: '#4b5f5c' },
    divider: 'rgba(15, 118, 110, 0.14)',
  },
  dark: {
    contrastThreshold: 4.5,
    primary: { main: '#2dd4bf', light: '#5eead4', dark: '#14b8a6', contrastText: '#06201d' },
    secondary: { main: '#fdba74', light: '#fed7aa', dark: '#fb923c', contrastText: '#2a1405' },
    background: { default: '#0d1716', paper: '#14211f' },
    text: { primary: '#e6f2f0', secondary: '#a3b8b4' },
    divider: 'rgba(94, 234, 212, 0.16)',
  },
} as const;

/** Màu nền trang theo scheme (dùng cho `themeColor` của viewport). */
export const PAGE_BACKGROUND = {
  light: CUSTOMER_PALETTE.light.background.default,
  dark: CUSTOMER_PALETTE.dark.background.default,
} as const;
