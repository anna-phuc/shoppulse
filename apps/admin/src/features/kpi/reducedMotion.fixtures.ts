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

/**
 * Như `mockReducedMotion`, nhưng đổi được giữa chừng: `set(true)` phát `change` cho các listener của query
 * `prefers-reduced-motion` (như người dùng bật "giảm chuyển động" khi trang đang mở).
 */
export function controlReducedMotion(initial: boolean): { set: (reduce: boolean) => void } {
  let reduce = initial;
  const listeners = new Set<EventListenerOrEventListenerObject>();
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => {
    const reducedQuery = query.includes('prefers-reduced-motion: reduce');
    const list: MediaQueryList = {
      get matches() {
        return reducedQuery && reduce;
      },
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (reducedQuery) listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.delete(listener);
      },
      dispatchEvent: () => false,
    };
    return list;
  });
  return {
    set(next) {
      reduce = next;
      const event = new Event('change');
      for (const listener of listeners) {
        if (typeof listener === 'function') listener(event);
        else listener.handleEvent(event);
      }
    },
  };
}
