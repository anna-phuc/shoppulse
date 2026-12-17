import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import OrdersPage from '@/app/(main)/orders/page';
import { AuthGate } from '@/components/auth/AuthGate';
import { LoginScreen } from '@/components/auth/LoginScreen';
import { AppShell } from '@/components/layout/AppShell';

/**
 * Router tối thiểu như App Router: `/login` → trang đăng nhập, còn lại → layout `(main)` (AuthGate +
 * AppShell) với `children` (mặc định trang đơn hàng). Đổi URL (`router.replace`) thì trang cũ unmount
 * như app thật.
 */
export function TestRoutes({ children = <OrdersPage /> }: { children?: ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/login') return <LoginScreen />;
  return (
    <AuthGate>
      <AppShell>{children}</AppShell>
    </AuthGate>
  );
}
