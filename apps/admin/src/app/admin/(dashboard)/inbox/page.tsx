import { Suspense } from 'react';

import { InboxPage } from '@/features/inbox/InboxPage';
import { FullScreenSpinner } from '@/shared/FullScreenSpinner';

export default function InboxRoute() {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <InboxPage />
    </Suspense>
  );
}
