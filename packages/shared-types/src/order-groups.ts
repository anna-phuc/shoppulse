import { z } from 'zod';

import type { OrderStatus } from './order-status';

/**
 * Nhóm trạng thái cho trang "Đơn của tôi" (T04 `GET /me/orders?group=`, T17).
 * `processing` gồm mọi trạng thái chưa kết thúc.
 */
export const ORDER_GROUPS = ['processing', 'delivered', 'cancelled'] as const;

export type OrderGroup = (typeof ORDER_GROUPS)[number];

export const orderGroupSchema = z.enum(ORDER_GROUPS);

export const ORDER_GROUP_STATUSES: Readonly<Record<OrderGroup, readonly OrderStatus[]>> =
  Object.freeze({
    processing: Object.freeze(['pending', 'confirmed', 'packing', 'shipping'] as const),
    delivered: Object.freeze(['delivered'] as const),
    cancelled: Object.freeze(['cancelled'] as const),
  });

export function orderGroupOf(status: OrderStatus): OrderGroup {
  if (status === 'delivered' || status === 'cancelled') return status;
  return 'processing';
}
