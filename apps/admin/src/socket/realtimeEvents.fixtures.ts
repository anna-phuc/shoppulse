import type { Order, OrderListItem, SyncedEvent } from '@shoppulse/shared-types';

let seq = 1_000;

/** Bỏ `customerName`: payload realtime là `Order`, không phải dòng của `GET /orders`. */
export function toOrder(item: OrderListItem): Order {
  const { customerName: _name, ...order } = item;
  return order;
}

export function orderCreated(order: Order): SyncedEvent {
  seq += 1;
  return { event: 'order:created', envelope: { seq, ts: order.createdAt, payload: order } };
}

export function orderUpdated(order: Order): SyncedEvent {
  seq += 1;
  return { event: 'order:updated', envelope: { seq, ts: order.updatedAt, payload: order } };
}
