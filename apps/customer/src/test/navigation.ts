import { useMemo, useSyncExternalStore } from 'react';

/**
 * Thay `next/navigation` trong test. `replace`/`push` đổi `window.location` của jsdom (như trình
 * duyệt) và báo `usePathname`/`useSearchParams` render lại; test kiểm **URL**, không kiểm lời gọi
 * router. Trong app thật đổi trang sẽ unmount trang cũ; ở đây component vẫn mount, nên test chỉ
 * render đúng màn hình cần kiểm.
 */
const listeners = new Set<() => void>();
const snapshot = { pathname: '/', search: '' };

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function sync(): void {
  snapshot.pathname = window.location.pathname;
  snapshot.search = window.location.search.replace(/^\?/, '');
  for (const listener of listeners) listener();
}

/** Đặt URL hiện tại (trước khi render). */
export function setLocation(href: string): void {
  window.history.replaceState(null, '', href);
  sync();
}

/** URL hiện tại: đường dẫn + query. */
export function currentUrl(): string {
  return `${window.location.pathname}${window.location.search}`;
}

const router = {
  replace: (href: string) => {
    window.history.replaceState(null, '', href);
    sync();
  },
  push: (href: string) => {
    window.history.pushState(null, '', href);
    sync();
  },
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  prefetch: () => undefined,
};

export const nextNavigationMock = {
  useRouter: () => router,
  usePathname: () => useSyncExternalStore(subscribe, () => snapshot.pathname),
  useSearchParams: () => {
    const search = useSyncExternalStore(subscribe, () => snapshot.search);
    return useMemo(() => new URLSearchParams(search), [search]);
  },
  redirect: (href: string) => {
    router.replace(href);
  },
};
