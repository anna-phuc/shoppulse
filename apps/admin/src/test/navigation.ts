import { useMemo, useSyncExternalStore } from 'react';
import { vi } from 'vitest';

/**
 * Thay `next/navigation` trong test.
 *
 * Mặc định router chỉ **ghi lại lời gọi**, URL hiện tại đặt bằng `setLocation` (test T07 dùng chế
 * độ này: trong app thật, `replace` sang trang khác sẽ unmount component, mock không làm được
 * việc đó nên không đổi URL để tránh vòng lặp redirect).
 *
 * `startHistory([...])` bật chế độ lịch sử: `push` / `replace` / `back` / `forward` thao tác trên
 * một ngăn xếp URL như trình duyệt, và component đang dùng `usePathname` / `useSearchParams`
 * render lại theo URL mới.
 *
 * `window.history.pushState` / `replaceState` (Native History API) được nối vào mock như Next làm:
 * `window.location` đổi ngay, ghi vào `navigation.history`, (chế độ lịch sử) cập nhật ngăn xếp, rồi
 * `usePathname` / `useSearchParams` đổi theo. Next cập nhật hai hook này trong một Transition (trễ
 * một nhịp); `pauseUrlSync()` giữ hook ở URL cũ để test khoảng trễ đó, `resumeUrlSync()` cho bắt kịp.
 */
export const navigation = {
  pathname: '/admin',
  search: '',
  router: {
    replace: vi.fn<(href: string) => void>(),
    push: vi.fn<(href: string) => void>(),
    back: vi.fn<() => void>(),
    forward: vi.fn<() => void>(),
    refresh: vi.fn<() => void>(),
    prefetch: vi.fn<(href: string) => void>(),
  },
  /** Lời gọi `window.history.pushState` / `replaceState`, ghi URL (pathname + query). */
  history: {
    pushState: vi.fn<(href: string) => void>(),
    replaceState: vi.fn<(href: string) => void>(),
  },
};

const listeners = new Set<() => void>();
const history = { entries: [] as string[], index: 0 };

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function splitUrl(href: string): { pathname: string; search: string } {
  const withoutHash = href.split('#')[0] ?? '';
  const [pathname = '', search = ''] = withoutHash.split('?');
  return { pathname: pathname || navigation.pathname, search };
}

const nativePushState = window.history.pushState.bind(window.history);
const nativeReplaceState = window.history.replaceState.bind(window.history);
let urlSyncPaused = false;

function notify(): void {
  for (const listener of listeners) listener();
}

/** Đặt URL mà hook thấy, và đồng bộ `window.location` của jsdom theo. */
export function setLocation(pathname: string, search = ''): void {
  navigation.pathname = pathname;
  navigation.search = search;
  const query = search.replace(/^\?/, '');
  nativeReplaceState(null, '', query ? `${pathname}?${query}` : pathname);
}

function go(index: number): void {
  history.index = index;
  const { pathname, search } = splitUrl(history.entries[index] ?? '');
  setLocation(pathname, search);
  notify();
}

/** Hook đọc lại URL từ `window.location` (Next đã xong Transition). */
function syncHooksWithBrowser(): void {
  navigation.pathname = window.location.pathname;
  navigation.search = window.location.search.replace(/^\?/, '');
  notify();
}

function onNativeHistory(kind: 'push' | 'replace', url: string | URL | null | undefined): void {
  const target = new URL(url ?? window.location.href, window.location.href);
  const href = `${target.pathname}${target.search}`;
  if (kind === 'push') {
    navigation.history.pushState(href);
    if (history.entries.length > 0) {
      history.entries = [...history.entries.slice(0, history.index + 1), href];
      history.index = history.entries.length - 1;
    }
  } else {
    navigation.history.replaceState(href);
    if (history.entries.length > 0) history.entries[history.index] = href;
  }
  if (!urlSyncPaused) syncHooksWithBrowser();
}

window.history.pushState = (data, unused, url) => {
  nativePushState(data, unused, url);
  onNativeHistory('push', url);
};
window.history.replaceState = (data, unused, url) => {
  nativeReplaceState(data, unused, url);
  onNativeHistory('replace', url);
};

/** Giữ `usePathname` / `useSearchParams` ở URL cũ dù `window.location` đã đổi (Next chưa xong Transition). */
export function pauseUrlSync(): void {
  urlSyncPaused = true;
}

/** Cho hook bắt kịp `window.location`. Gọi trong `act`. */
export function resumeUrlSync(): void {
  urlSyncPaused = false;
  syncHooksWithBrowser();
}

/** Bật chế độ lịch sử; phần tử cuối là trang hiện tại, các phần tử trước là trang đã qua. */
export function startHistory(entries: readonly string[]): void {
  history.entries = [...entries];
  navigation.router.push.mockImplementation((href) => {
    history.entries = [...history.entries.slice(0, history.index + 1), href];
    go(history.entries.length - 1);
  });
  navigation.router.replace.mockImplementation((href) => {
    history.entries[history.index] = href;
    go(history.index);
  });
  navigation.router.back.mockImplementation(() => {
    if (history.index > 0) go(history.index - 1);
  });
  navigation.router.forward.mockImplementation(() => {
    if (history.index < history.entries.length - 1) go(history.index + 1);
  });
  go(history.entries.length - 1);
}

/** Ngăn xếp lịch sử hiện tại (chế độ lịch sử). */
export function historyState(): { entries: readonly string[]; index: number; current: string } {
  return {
    entries: [...history.entries],
    index: history.index,
    current: history.entries[history.index] ?? '',
  };
}

export function resetNavigation(): void {
  urlSyncPaused = false;
  setLocation('/admin');
  history.entries = [];
  history.index = 0;
  for (const fn of Object.values(navigation.router)) fn.mockReset();
  for (const fn of Object.values(navigation.history)) fn.mockReset();
}

export const nextNavigationMock = {
  useRouter: () => navigation.router,
  usePathname: () => useSyncExternalStore(subscribe, () => navigation.pathname),
  useSearchParams: () => {
    const search = useSyncExternalStore(subscribe, () => navigation.search);
    return useMemo(() => new URLSearchParams(search), [search]);
  },
};
