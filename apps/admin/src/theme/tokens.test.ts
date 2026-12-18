import { theme } from 'antd';
import { describe, expect, it } from 'vitest';

import { contrastRatio } from '@/test/contrast';
import { parseThemeMode } from './themeCookie';
import { PAGE_BACKGROUND, THEMES, THEME_MODES } from './tokens';

describe('theme tokens', () => {
  it.each(THEME_MODES)('PAGE_BACKGROUND[%s] khớp colorBgLayout của AntD', (mode) => {
    expect(PAGE_BACKGROUND[mode]).toBe(theme.getDesignToken(THEMES[mode]).colorBgLayout);
  });

  it('cùng màu thương hiệu, khác algorithm', () => {
    // Token màu chữ riêng theo theme (tương phản, T21); phần thương hiệu dùng chung.
    for (const key of ['colorPrimary', 'borderRadius', 'fontFamily'] as const) {
      expect(THEMES.light.token?.[key]).toBe(THEMES.dark.token?.[key]);
    }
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

  describe('tương phản chữ ≥ 4,5:1 (WCAG AA, axe)', () => {
    const AA = 4.5;
    it.each(THEME_MODES)('%s: chữ mô tả và chữ cấp 3 trên nền container và nền nổi', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      for (const bg of [t.colorBgContainer, t.colorBgElevated, t.colorBgLayout]) {
        expect(contrastRatio(t.colorTextDescription, bg)).toBeGreaterThanOrEqual(AA);
        expect(contrastRatio(t.colorTextTertiary, bg)).toBeGreaterThanOrEqual(AA);
      }
    });

    it.each(THEME_MODES)('%s: link và chữ màu thương hiệu', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      // Nền dòng đơn vừa tới (highlight) là colorWarningBg; mục menu đang chọn là colorPrimaryBg.
      for (const bg of [t.colorBgContainer, t.colorBgElevated, t.colorWarningBg]) {
        expect(contrastRatio(t.colorLink, bg)).toBeGreaterThanOrEqual(AA);
      }
      expect(contrastRatio(t.colorPrimaryText, t.colorBgContainer)).toBeGreaterThanOrEqual(AA);
      const selected = THEMES[mode].components?.Menu?.itemSelectedColor ?? t.colorPrimary;
      expect(contrastRatio(selected, t.colorPrimaryBg)).toBeGreaterThanOrEqual(AA);
    });

    it.each(THEME_MODES)('%s: placeholder trên nền ô nhập', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      expect(contrastRatio(t.colorTextPlaceholder, t.colorBgContainer)).toBeGreaterThanOrEqual(AA);
    });
  });
});
