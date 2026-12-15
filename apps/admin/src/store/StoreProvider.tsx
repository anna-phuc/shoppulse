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
 */
export function StoreProvider({
  initialTheme,
  children,
}: {
  initialTheme: ThemeMode;
  children: ReactNode;
}) {
  const [store] = useState(() => makeStore({ ui: { theme: initialTheme } }));
  return <Provider store={store}>{children}</Provider>;
}
