import { vi } from 'vitest';

/**
 * Giả tuỳ chọn "giảm chuyển động" của hệ điều hành. Các media query khác (breakpoint của Grid AntD)
 * vẫn trả `false` như stub chung trong `test/setup.ts`. Gỡ bằng `vi.restoreAllMocks()`.
 */
export function mockReducedMotion(reduce: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
    matches: reduce && query.includes('prefers-reduced-motion: reduce'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}
