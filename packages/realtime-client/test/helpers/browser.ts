/**
 * Trình duyệt giả cho test chạy trong `environment: 'node'`: `window`, `document`, `navigator`
 * dựng từ `EventTarget`/`Event` có sẵn của Node, không thêm thư viện (jsdom…).
 *
 * Gọi TRƯỚC khi tạo `RealtimeClient`, để client dù đăng ký listener ở constructor hay ở
 * `connect()` đều thấy `window`. `cleanup()` (helpers/client.ts) gỡ lại bằng `vi.unstubAllGlobals()`.
 *
 * Chỉ giả những gì T10 dùng: sự kiện `offline`/`online` trên `window`, `navigator.onLine`,
 * `visibilitychange` trên `document` kèm `document.visibilityState`/`document.hidden`.
 */
import { vi } from 'vitest';

type VisibilityState = 'visible' | 'hidden';

class FakeDocument extends EventTarget {
  visibilityState: VisibilityState = 'visible';

  get hidden(): boolean {
    return this.visibilityState === 'hidden';
  }
}

export type FakeBrowser = {
  readonly window: EventTarget;
  readonly document: FakeDocument;
  /** `navigator.onLine = false` rồi phát `offline` trên `window` (đồng bộ). */
  goOffline(): void;
  /** `navigator.onLine = true` rồi phát `online` trên `window` (đồng bộ). */
  goOnline(): void;
  /** `visibilityState = 'hidden'` rồi phát `visibilitychange` trên `document`. */
  hide(): void;
  /** `visibilityState = 'visible'` rồi phát `visibilitychange` trên `document`. */
  show(): void;
};

export function installFakeBrowser(): FakeBrowser {
  const win = new EventTarget();
  const doc = new FakeDocument();
  const nav = { onLine: true };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', nav);

  const setVisibility = (state: VisibilityState): void => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event('visibilitychange'));
  };

  return {
    window: win,
    document: doc,
    goOffline: () => {
      nav.onLine = false;
      win.dispatchEvent(new Event('offline'));
    },
    goOnline: () => {
      nav.onLine = true;
      win.dispatchEvent(new Event('online'));
    },
    hide: () => {
      setVisibility('hidden');
    },
    show: () => {
      setVisibility('visible');
    },
  };
}
