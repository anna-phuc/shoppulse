import { Suspense } from 'react';

import { InventoryPage } from '@/features/inventory/InventoryPage';
import { FullScreenSpinner } from '@/shared/FullScreenSpinner';

export default function InventoryRoute() {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <InventoryPage />
    </Suspense>
  );
}
