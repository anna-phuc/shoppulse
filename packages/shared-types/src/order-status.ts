import { z } from 'zod';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'packing',
  'shipping',
  'delivered',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const orderStatusSchema = z.enum(ORDER_STATUSES);

/**
 * Luật chuyển trạng thái đơn (SPEC "Trạng thái đơn hàng").
 * Không có phép chuyển sang chính nó; `delivered` và `cancelled` là trạng thái cuối.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> =
  Object.freeze({
    pending: Object.freeze(['confirmed', 'cancelled'] as const),
    confirmed: Object.freeze(['packing', 'cancelled'] as const),
    packing: Object.freeze(['shipping'] as const),
    shipping: Object.freeze(['delivered'] as const),
    delivered: Object.freeze([] as const),
    cancelled: Object.freeze([] as const),
  });

export function nextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return ORDER_TRANSITIONS[from];
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function isTerminal(status: OrderStatus): boolean {
  return ORDER_TRANSITIONS[status].length === 0;
}
