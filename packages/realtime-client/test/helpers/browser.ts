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

type AddListenerArgs = Parameters<EventTarget['addEventListener']>;
type RemoveListenerArgs = Parameters<EventTarget['removeEventListener']>;

/**
 * `EventTarget` đếm được listener đang gắn (Node không có API đếm). Đếm theo cặp (loại sự kiện,
 * listener) giống cách `EventTarget` bỏ trùng; bỏ qua cờ `capture` vì client không dùng.
 */
class CountingEventTarget extends EventTarget {
  private readonly attached = new Map<string, Set<unknown>>();

  override addEventListener(...args: AddListenerArgs): void {
    super.addEventListener(...args);
    const [type, listener] = args;
    const set = this.attached.get(type) ?? new Set<unknown>();
    set.add(listener);
    this.attached.set(type, set);
  }

  override removeEventListener(...args: RemoveListenerArgs): void {
    super.removeEventListener(...args);
    const [type, listener] = args;
    this.attached.get(type)?.delete(listener);
  }

  /** Số listener đang gắn, mọi loại sự kiện. */
  listenerCount(): number {
    let count = 0;
    for (const set of this.attached.values()) count += set.size;
    return count;
  }
}

class FakeDocument extends CountingEventTarget {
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
  /** Số listener client đang gắn trên `window` và trên `document` (M37). */
  listenerCount(): { window: number; document: number };
};

export function installFakeBrowser(): FakeBrowser {
  const win = new CountingEventTarget();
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
    listenerCount: () => ({ window: win.listenerCount(), document: doc.listenerCount() }),
  };
}
