import { Suspense, type ReactNode } from 'react';

import { AuthGate } from '@/components/auth/AuthGate';
import { SessionPending } from '@/components/auth/SessionPending';
import { AppShell } from '@/components/layout/AppShell';

/** Các trang cần đăng nhập. `AuthGate` đọc `useSearchParams` nên cần Suspense. */
export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<SessionPending />}>
      <AuthGate>
        <AppShell>{children}</AppShell>
      </AuthGate>
    </Suspense>
  );
}
