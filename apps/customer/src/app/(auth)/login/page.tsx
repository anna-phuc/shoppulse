import { Suspense } from 'react';

import { SessionPending } from '@/components/auth/SessionPending';
import { LoginScreen } from '@/components/auth/LoginScreen';

/** `useSearchParams` (đọc `next`) cần Suspense; fallback cũng là màn chờ, giống HTML SSR. */
export default function LoginPage() {
  return (
    <Suspense fallback={<SessionPending />}>
      <LoginScreen />
    </Suspense>
  );
}
