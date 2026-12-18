'use client';

import { use } from 'react';

import { OrderDetailScreen } from '@/components/orders/OrderDetailScreen';

/** `/orders/[id]`: chi tiết đơn (T18). `params` là Promise ở Next 16, đọc bằng `use`. */
export default function OrderDetailPage({ params }: PageProps<'/orders/[id]'>) {
  const { id } = use(params);
  return <OrderDetailScreen id={id} />;
}
