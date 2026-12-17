import type { Order, OrderListItem, SyncedEvent } from '@shoppulse/shared-types';

let seq = 1_000;

/** Bỏ `customerName`: payload `order:updated` (và ack) là `Order`, không phải dòng của `GET /orders`. */
export function toOrder(item: OrderListItem): Order {
  const { customerName: _name, ...order } = item;
  return order;
}

/** `order:created` mang cả `customerName` như hợp đồng D-108 (`OrderListItem`). */
export function orderCreated(row: OrderListItem): SyncedEvent {
  seq += 1;
  return { event: 'order:created', envelope: { seq, ts: row.createdAt, payload: row } };
}

export function orderUpdated(order: Order): SyncedEvent {
  seq += 1;
  return { event: 'order:updated', envelope: { seq, ts: order.updatedAt, payload: order } };
}
