import { Suspense } from 'react';

import { OrdersPage } from '@/features/orders/OrdersPage';
import { FullScreenSpinner } from '@/shared/FullScreenSpinner';

export default function OrdersRoute() {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <OrdersPage />
    </Suspense>
  );
}
