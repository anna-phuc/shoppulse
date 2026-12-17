'use client';

import { useState, type ReactNode } from 'react';
import { Provider } from 'react-redux';

import type { ThemeMode } from '@/theme/tokens';

import { makeStore } from './index';

/**
 * Tạo store **một lần** cho mỗi phiên trình duyệt (và mỗi request SSR); không có store toàn cục
 * dùng chung giữa các request trên server. Dùng hàm khởi tạo lười của `useState` thay vì
 * `useRef`: quy tắc `react-hooks/refs` (React 19) cấm đọc `ref.current` trong lúc render, còn
 * khởi tạo lười của `useState` cũng chỉ chạy đúng một lần cho mỗi lần mount.
 *
 * `serverState` (D-112): state ban đầu, lấy **cùng lúc** tạo store. react-redux dùng nó làm server
 * snapshot khi hydrate; thiếu nó thì dùng `store.getState`, nên boundary Suspense hydrate sau khi
 * `SessionBootstrap` đã đổi `auth` sẽ render khác HTML SSR (hydration mismatch ở /admin/login).
 * Hydrate xong, `useSyncExternalStore` thấy snapshot đã khác và render lại theo state thật.
 */
export function StoreProvider({
  initialTheme,
  children,
}: {
  initialTheme: ThemeMode;
  children: ReactNode;
}) {
  const [{ store, serverState }] = useState(() => {
    const created = makeStore({ ui: { theme: initialTheme } });
    return { store: created, serverState: created.getState() };
  });
  return (
    <Provider store={store} serverState={serverState}>
      {children}
    </Provider>
  );
}
