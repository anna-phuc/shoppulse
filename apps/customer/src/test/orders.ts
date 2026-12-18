import type {
  Customer,
  Order,
  OrderDetail,
  ServerEnvelope,
  ServerEventPayloads,
} from '@shoppulse/shared-types';
import { act, render } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, Fragment, type ReactElement } from 'react';

import { Providers } from '@/app/providers';
import { AuthGate } from '@/components/auth/AuthGate';

import { AuthProbe, createAuthLog } from './authProbe';
import { onlyFakeClient } from './FakeRealtimeClient';
import { api, CUSTOMER, refreshOk, server } from './msw';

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

/**
 * Render `ui` trong bộ provider của app khi phiên khách đã khôi phục xong (mặc định `/auth/refresh` →
 * `tok-1`).
 * `rerender` giữ nguyên cây provider (chỉ đổi `ui`), nên state của provider và client giả còn nguyên.
 */
export async function renderSignedIn(
  ui: ReactElement,
  { refreshHandler = true }: { refreshHandler?: boolean } = {},
) {
  // `refreshHandler: false`: test tự khai báo `/auth/refresh` (ví dụ lần sau trả lỗi).
  if (refreshHandler) server.use(refreshOk('tok-1'));
  const log = createAuthLog();
  // Không dùng JSX để file giữ đuôi `.ts` như các helper khác.
  // `ui` nằm trong AuthGate như layout `(main)`: chỉ mount khi đã có phiên (có access token).
  const tree = (child: ReactElement) =>
    createElement(
      Providers,
      null,
      createElement(
        Fragment,
        null,
        createElement(AuthProbe, { log }),
        createElement(AuthGate, null, child),
      ),
    );
  const result = render(tree(ui));
  await log.until('authenticated:pending');
  return {
    ...result,
    rerender: (next: ReactElement) => {
      result.rerender(tree(next));
    },
  };
}

/** `GET /me/orders?group=` trả danh sách theo nhóm (nhóm không có trong `byGroup` → rỗng). */
export function serveMyOrders(
  byGroup: Partial<Record<string, readonly Order[]>>,
  { truncated = false }: { truncated?: boolean } = {},
) {
  return http.get(api('/me/orders'), ({ request }) => {
    const group = new URL(request.url).searchParams.get('group') ?? '';
    return HttpResponse.json({ items: byGroup[group] ?? [], truncated });
  });
}
