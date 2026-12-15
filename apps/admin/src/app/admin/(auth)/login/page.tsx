import { Suspense } from 'react';

import { LoginScreen } from '@/features/auth/LoginScreen';
import { FullScreenSpinner } from '@/shared/FullScreenSpinner';

export default function LoginPage() {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <LoginScreen />
    </Suspense>
  );
}
