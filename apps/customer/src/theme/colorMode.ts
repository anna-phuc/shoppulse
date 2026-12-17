/**
 * Mode mặc định khi chưa lưu lựa chọn: theo hệ điều hành. Dùng chung cho `ThemeProvider`
 * (`AppThemeProvider`) và `InitColorSchemeScript` (`app/layout.tsx`); docs MUI yêu cầu hai giá trị
 * trùng nhau, nếu không script và provider chọn khác nhau ở lần vào đầu. Module thường (không
 * `'use client'`) để layout ở server đọc được giá trị.
 */
export const DEFAULT_COLOR_MODE = 'system';

/** `colorSchemeSelector` của theme và `attribute` của `InitColorSchemeScript` phải trùng nhau. */
export const COLOR_SCHEME_ATTRIBUTE = 'class';
