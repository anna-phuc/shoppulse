import { Suspense, type ReactNode } from 'react';

import { AuthGate } from '@/features/auth/AuthGate';
import { AdminShell } from '@/features/layout/AdminShell';
import { FullScreenSpinner } from '@/shared/FullScreenSpinner';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <AuthGate>
        <AdminShell>{children}</AdminShell>
      </AuthGate>
    </Suspense>
  );
}
