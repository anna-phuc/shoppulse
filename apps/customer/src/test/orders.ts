import type {
  Customer,
  Order,
  OrderDetail,
  ServerEnvelope,
  ServerEventPayloads,
} from '@shoppulse/shared-types';
import { act } from '@testing-library/react';

import { onlyFakeClient } from './FakeRealtimeClient';
import { CUSTOMER } from './msw';

/** Khách của `CUSTOMER` (phiên khách trong test). */
export const CUSTOMER_PROFILE: Customer = {
  id: CUSTOMER.customerId,
  name: 'Nguyễn Văn Khách',
  email: CUSTOMER.email,
  phone: '0900000001',
};

/**
 * Đơn mẫu của khách test. `n` quyết định id (`o_<n>`), mã (`SP<n>`) và thời điểm tạo (n càng lớn càng
 * mới), để thứ tự `createdAt desc` của server dễ dựng trong test.
 */
export function makeOrder(n: number, overrides: Partial<Order> = {}): Order {
  const createdAt = new Date(Date.UTC(2026, 11, 1, 3, 0, 0) + n * 60_000).toISOString();
  return {
    id: `o_${n}`,
    code: `SP${n}`,
    customerId: CUSTOMER.customerId,
    items: [
      { productId: 'p_1', name: 'Áo thun', qty: 2, price: 150_000, cost: 90_000 },
      { productId: 'p_2', name: 'Mũ lưỡi trai', qty: 1, price: 120_000, cost: 70_000 },
    ],
    total: 420_000,
    status: 'pending',
    createdAt,
    updatedAt: createdAt,
    version: 1,
    ...overrides,
  };
}

/** `GET /orders/:id` của khách: đơn kèm thông tin khách. */
export function makeOrderDetail(n: number, overrides: Partial<Order> = {}): OrderDetail {
  return { ...makeOrder(n, overrides), customer: CUSTOMER_PROFILE };
}

/** Bản kế tiếp của đơn như server phát `order:updated`: version + 1, trạng thái mới. */
export function nextVersion(order: Order, status: Order['status'], updatedAt?: string): Order {
  return {
    ...order,
    status,
    version: order.version + 1,
    updatedAt: updatedAt ?? new Date(Date.parse(order.updatedAt) + 60_000).toISOString(),
  };
}

let seq = 1_000;

/** Envelope như server gửi; `seq` tăng dần trong một lần chạy test. */
export function envelope<P>(payload: P): ServerEnvelope<P> {
  seq += 1;
  return { seq, ts: new Date().toISOString(), payload };
}

/** Phát sự kiện server qua client giả duy nhất của test, trong `act`. */
export function emitServerEvent<E extends keyof ServerEventPayloads>(
  event: E,
  payload: ServerEventPayloads[E],
): void {
  act(() => {
    onlyFakeClient().emitEvent(event, envelope(payload));
  });
}

/** Phát `resyncRequired` (sync:since không lấp được khoảng trống), trong `act`. */
export function emitResync(): void {
  act(() => {
    onlyFakeClient().emitResync();
  });
}
