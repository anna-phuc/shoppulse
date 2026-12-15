import { theme } from 'antd';
import { describe, expect, it } from 'vitest';

import { parseThemeMode } from './themeCookie';
import { PAGE_BACKGROUND, THEMES, THEME_MODES } from './tokens';

describe('theme tokens', () => {
  it.each(THEME_MODES)('PAGE_BACKGROUND[%s] khớp colorBgLayout của AntD', (mode) => {
    expect(PAGE_BACKGROUND[mode]).toBe(theme.getDesignToken(THEMES[mode]).colorBgLayout);
  });

  it('cùng màu thương hiệu, khác algorithm', () => {
    expect(THEMES.light.token).toEqual(THEMES.dark.token);
    expect(THEMES.dark.algorithm).toBe(theme.darkAlgorithm);
    expect(THEMES.light.algorithm).toBe(theme.defaultAlgorithm);
  });

  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
    [undefined, 'light'],
    ['DARK', 'light'],
    ['system', 'light'],
  ])('parseThemeMode(%s) → %s', (value, expected) => {
    expect(parseThemeMode(value)).toBe(expected);
  });
});
