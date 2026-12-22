import { theme } from 'antd';
import { describe, expect, it } from 'vitest';

import { ORDER_STATUS_COLOR } from '@/shared/orderStatus';
import { contrastRatio } from '@/test/contrast';
import { parseThemeMode } from './themeCookie';
import { PAGE_BACKGROUND, THEMES, THEME_MODES } from './tokens';

describe('theme tokens', () => {
  it.each(THEME_MODES)('PAGE_BACKGROUND[%s] khớp colorBgLayout của AntD', (mode) => {
    expect(PAGE_BACKGROUND[mode]).toBe(theme.getDesignToken(THEMES[mode]).colorBgLayout);
  });

  /**
   * Token mà theme sáng và tối cố ý đặt khác nhau (tương phản chữ, T21, D-124). Mọi token khác của `token` phải
   * giống nhau ở hai theme (thương hiệu, bo góc, font). Đây là màu chữ, trừ chỗ ghi chú.
   */
  const ALLOWED_THEME_DIFF = [
    'colorTextDescription',
    'colorTextTertiary',
    'colorTextPlaceholder',
    'colorLink',
    // Theme tối: hover/active là map token, đặt thẳng để không tối hơn link. Theme sáng đặt `colorLinkHover`
    // (#645ce8, D-134) vì màu dẫn xuất #aca1ff chỉ 2,26:1.
    'colorLinkHover',
    'colorLinkActive',
    // Chỉ theme tối đặt: chữ màu thương hiệu (logo); theme sáng dùng màu thương hiệu gốc.
    'colorPrimaryText',
    // Cả hai theme đặt, khác giá trị: sáng red-7 (chữ đỏ và nền nút danger chính chữ trắng); tối là seed red-4,
    // algorithm tối pha thành đỏ sáng cho chữ (D-127). Test bên dưới vì thế phủ cả `colorError` của theme tối.
    'colorError',
    // Chỉ theme sáng đặt: hover màu thương hiệu (nền nút primary, chữ nút default, viền ô nhập); theme tối tách
    // theo component trong Button và Pagination vì một màu không vừa làm nền chữ trắng vừa làm chữ (D-134).
    'colorPrimaryHover',
  ] as const;

  /** Bỏ các key trong `keys` khỏi object (hàm thuần cho test, không thêm thư viện). */
  function omit<T extends object>(value: T | undefined, keys: readonly string[]): Partial<T> {
    return Object.fromEntries(
      Object.entries(value ?? {}).filter(([key]) => !keys.includes(key)),
    ) as Partial<T>;
  }

  it('cùng token ngoài ALLOWED_THEME_DIFF, khác algorithm', () => {
    expect(omit(THEMES.light.token, ALLOWED_THEME_DIFF)).toEqual(
      omit(THEMES.dark.token, ALLOWED_THEME_DIFF),
    );
    // Danh sách không thừa: mỗi token trong đó thật sự khác nhau giữa hai theme.
    for (const key of ALLOWED_THEME_DIFF) {
      expect(THEMES.light.token?.[key], key).not.toEqual(THEMES.dark.token?.[key]);
    }
    expect(THEMES.dark.algorithm).toBe(theme.darkAlgorithm);
    expect(THEMES.light.algorithm).toBe(theme.defaultAlgorithm);
  });

  it.each(THEME_MODES)(
    '%s: mỗi token trong ALLOWED_THEME_DIFF theme này đặt ≥ 4,5:1 trên nền container và nền nổi',
    (mode) => {
      const t: Record<string, unknown> = { ...theme.getDesignToken(THEMES[mode]) };
      const own = Object.keys(THEMES[mode].token ?? {});
      const keys = ALLOWED_THEME_DIFF.filter((key) => own.includes(key));
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        const color = t[key];
        if (typeof color !== 'string') throw new Error(`thiếu token ${key}`);
        for (const bg of [t.colorBgContainer, t.colorBgElevated]) {
          if (typeof bg !== 'string') throw new Error('thiếu màu nền');
          expect(contrastRatio(color, bg), `${mode} ${key} trên ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );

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

    // Preset dùng trong app: trạng thái đơn (`ORDER_STATUS_COLOR`) và "Sắp hết" (orange).
    const PRESETS = [...new Set([...Object.values(ORDER_STATUS_COLOR), 'orange'])];

    it.each(THEME_MODES)('%s: chữ Tag preset và Tag trạng thái trên nền của chính Tag', (mode) => {
      const t: Record<string, unknown> = { ...theme.getDesignToken(THEMES[mode]) };
      const tag: Record<string, unknown> = { ...t, ...THEMES[mode].components?.Tag };
      const color = (source: Record<string, unknown>, key: string) => {
        const value = source[key];
        if (typeof value !== 'string') throw new Error(`thiếu token ${key}`);
        return value;
      };
      for (const preset of PRESETS) {
        expect(
          contrastRatio(color(tag, `${preset}7`), color(t, `${preset}1`)),
          preset,
        ).toBeGreaterThanOrEqual(AA);
      }
      // Badge kết nối: Live (success), Đang kết nối (warning). `error` thuộc colorError (test riêng).
      for (const status of ['Success', 'Warning']) {
        expect(
          contrastRatio(color(tag, `color${status}`), color(t, `color${status}Bg`)),
          status,
        ).toBeGreaterThanOrEqual(AA);
      }
    });

    it.each(THEME_MODES)('%s: đỏ (nút danger, Tag "Mất kết nối")', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      const button = THEMES[mode].components?.Button;
      const buttonRed = button?.colorError ?? t.colorError;
      for (const bg of [t.colorBgContainer, t.colorBgElevated]) {
        expect(contrastRatio(buttonRed, bg)).toBeGreaterThanOrEqual(AA);
      }
      const dangerText = button?.dangerColor ?? t.colorTextLightSolid;
      expect(contrastRatio(dangerText, buttonRed)).toBeGreaterThanOrEqual(AA);
      const tagRed = THEMES[mode].components?.Tag?.colorError ?? t.colorError;
      expect(contrastRatio(tagRed, t.colorErrorBg)).toBeGreaterThanOrEqual(AA);
    });

    // Chữ trên nền đỏ `colorError`: số đếm Badge (chuông, Inbox) và mục danger của Dropdown khi hover. Đọc ghi đè
    // của chính component nếu có, không thì token toàn cục (D-127).
    it.each(THEME_MODES)(
      '%s: chữ số đếm Badge và mục danger Dropdown khi hover trên nền đỏ',
      (mode) => {
        const t = theme.getDesignToken(THEMES[mode]);
        const components = THEMES[mode].components;
        for (const name of ['Badge', 'Dropdown'] as const) {
          const text = components?.[name]?.colorTextLightSolid ?? t.colorTextLightSolid;
          const bg = components?.[name]?.colorError ?? t.colorError;
          expect(contrastRatio(text, bg), `${mode} ${name}`).toBeGreaterThanOrEqual(AA);
        }
      },
    );

    // Chữ lỗi form (`.ant-form-item-explain-error`) và `Typography type="danger"` dùng thẳng token toàn cục
    // `colorError`/`colorErrorText`, không qua ghi đè của Button/Tag (D-127). Nền: Card đăng nhập và bảng
    // (container), Drawer/Popover (nổi), nền trang.
    it.each(THEME_MODES)(
      '%s: chữ đỏ (lỗi form, Typography danger) trên nền container, nền nổi và nền trang',
      (mode) => {
        const t = theme.getDesignToken(THEMES[mode]);
        for (const bg of [t.colorBgContainer, t.colorBgElevated, t.colorBgLayout]) {
          expect(
            contrastRatio(t.colorError, bg),
            `${mode} colorError trên ${bg}`,
          ).toBeGreaterThanOrEqual(AA);
          expect(
            contrastRatio(t.colorErrorText, bg),
            `${mode} colorErrorText trên ${bg}`,
          ).toBeGreaterThanOrEqual(AA);
        }
      },
    );

    it('dark: seed colorError là màu của bảng màu đỏ AntD (red-4)', () => {
      expect(THEMES.dark.token?.colorError).toBe(theme.getDesignToken().red4);
    });

    // Trạng thái hover/active (D-134). Component token của antd (`defaultHoverColor`, `itemActiveColorHover`…) mặc
    // định là biến CSS của token cùng nghĩa (`colorPrimaryHover`…), nên ghi đè token đó trong `components.Button`
    // lan xuống (đo bằng axe ở mutant P3). Fallback dưới đây theo đúng thứ tự: component token → ghi đè cùng tên
    // của component → token toàn cục.
    it.each(THEME_MODES)('%s: nút primary khi hover và active: chữ trên nền nút', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      const button = THEMES[mode].components?.Button;
      const text = button?.primaryColor ?? t.colorTextLightSolid;
      const states = [
        ['hover', button?.colorPrimaryHover ?? t.colorPrimaryHover],
        ['active', button?.colorPrimaryActive ?? t.colorPrimaryActive],
      ] as const;
      for (const [state, bg] of states) {
        expect(contrastRatio(text, bg), `${mode} ${state} ${bg}`).toBeGreaterThanOrEqual(AA);
      }
    });

    it.each(THEME_MODES)(
      '%s: nút default khi hover và active: chữ trên nền container và nền nổi',
      (mode) => {
        const t = theme.getDesignToken(THEMES[mode]);
        const button = THEMES[mode].components?.Button;
        const states = [
          ['hover', button?.defaultHoverColor ?? button?.colorPrimaryHover ?? t.colorPrimaryHover],
          [
            'active',
            button?.defaultActiveColor ?? button?.colorPrimaryActive ?? t.colorPrimaryActive,
          ],
        ] as const;
        for (const [state, color] of states) {
          for (const bg of [t.colorBgContainer, t.colorBgElevated]) {
            expect(
              contrastRatio(color, bg),
              `${mode} ${state} ${color} trên ${bg}`,
            ).toBeGreaterThanOrEqual(AA);
          }
        }
      },
    );

    it.each(THEME_MODES)('%s: số trang đang chọn của Pagination khi hover', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      const color =
        THEMES[mode].components?.Pagination?.itemActiveColorHover ?? t.colorPrimaryHover;
      expect(contrastRatio(color, t.colorBgContainer), `${mode} ${color}`).toBeGreaterThanOrEqual(
        AA,
      );
    });

    it.each(THEME_MODES)('%s: số trang đang chọn của Pagination (trạng thái thường)', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      const color = THEMES[mode].components?.Pagination?.itemActiveColor ?? t.colorPrimary;
      expect(contrastRatio(color, t.colorBgContainer), `${mode} ${color}`).toBeGreaterThanOrEqual(
        AA,
      );
    });

    it.each(THEME_MODES)('%s: link khi hover và active trên nền container và nền nổi', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      for (const color of [t.colorLinkHover, t.colorLinkActive]) {
        for (const bg of [t.colorBgContainer, t.colorBgElevated]) {
          expect(contrastRatio(color, bg), `${mode} ${color} trên ${bg}`).toBeGreaterThanOrEqual(
            AA,
          );
        }
      }
    });

    it.each(THEME_MODES)('%s: placeholder trên nền ô nhập', (mode) => {
      const t = theme.getDesignToken(THEMES[mode]);
      expect(contrastRatio(t.colorTextPlaceholder, t.colorBgContainer)).toBeGreaterThanOrEqual(AA);
    });
  });
});
