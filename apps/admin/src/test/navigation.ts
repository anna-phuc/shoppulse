import { vi } from 'vitest';

/** Thay `next/navigation` trong test: router ghi lại lời gọi, URL hiện tại đặt được. */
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
};

export function setLocation(pathname: string, search = ''): void {
  navigation.pathname = pathname;
  navigation.search = search;
}

export function resetNavigation(): void {
  setLocation('/admin');
  for (const fn of Object.values(navigation.router)) fn.mockReset();
}

export const nextNavigationMock = {
  useRouter: () => navigation.router,
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
};
