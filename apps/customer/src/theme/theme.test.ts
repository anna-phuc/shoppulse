import { createTheme, getContrastRatio } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';

import type { ChipColor } from '@/components/orders/statusMeta';

import { CUSTOMER_PALETTE } from './palette';
import { THEME_OPTIONS, theme } from './theme';

const ADMIN_PRIMARY = '#4f46e5';

describe('theme Customer (D-118)', () => {
  it('CSS variables + hai color scheme, chọn bằng class', () => {
    expect(THEME_OPTIONS.cssVariables.colorSchemeSelector).toBe('class');
    expect(Object.keys(THEME_OPTIONS.colorSchemes).sort()).toEqual(['dark', 'light']);
    expect(theme.vars?.palette.primary.main).toContain('var(--mui-palette-primary-main');
    expect(theme.palette.primary.main).toBe(CUSTOMER_PALETTE.light.primary.main);
  });

  it('palette khác Admin', () => {
    expect(CUSTOMER_PALETTE.light.primary.main).not.toBe(ADMIN_PRIMARY);
    expect(CUSTOMER_PALETTE.dark.primary.main).not.toBe(ADMIN_PRIMARY);
  });

  it('bo góc, typography, override MuiButton / MuiCard / MuiChip', () => {
    expect(theme.shape.borderRadius).toBe(12);
    expect(theme.components?.MuiButton?.styleOverrides?.root).toBeDefined();
    expect(theme.components?.MuiCard?.styleOverrides?.root).toBeDefined();
    expect(theme.components?.MuiChip?.styleOverrides?.root).toBeDefined();
  });

  it.each(['light', 'dark'] as const)(
    '%s: chữ trên nền Chip trạng thái đạt 4,5:1 (WCAG AA, axe)',
    (scheme) => {
      const { palette } = createTheme({ palette: { mode: scheme, ...CUSTOMER_PALETTE[scheme] } });
      const colors: Exclude<ChipColor, 'default'>[] = [
        'info',
        'primary',
        'warning',
        'success',
        'error',
      ];
      for (const color of colors) {
        const { main, contrastText } = palette[color];
        expect(getContrastRatio(contrastText, main), color).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
