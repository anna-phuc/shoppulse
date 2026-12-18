/**
 * Gọi thẳng server E2E từ Node: tạo đơn bằng endpoint chỉ có khi `E2E=true` (D-122), và đọc dữ liệu
 * qua REST bằng token admin khi test cần thông tin không có trên giao diện.
 */
import {
  authUserSchema,
  customerSchema,
  orderSchema,
  type Order,
  type OrderStatus,
} from '@shoppulse/shared-types';
import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

/** Tài khoản demo, giống `DEMO_ACCOUNTS` trong `apps/server/prisma/seed.ts`. */
export const DEMO = {
  admin: { email: 'admin@shoppulse.dev', password: 'Admin@12345' },
  customer: { email: 'khach@shoppulse.dev', password: 'Khach@12345' },
} as const;

const createdSchema = z.object({ orders: z.array(orderSchema) });

async function json(res: Awaited<ReturnType<APIRequestContext['get']>>): Promise<unknown> {
  if (!res.ok()) {
    throw new Error(`${res.url()} → ${String(res.status())}: ${await res.text()}`);
  }
  return res.json();
}

/** Tạo `count` đơn `pending` cho khách có email cho trước (tuần tự, có `order:created` như đơn thật). */
export async function createOrders(
  api: APIRequestContext,
  customerEmail: string = DEMO.customer.email,
  count = 1,
): Promise<Order[]> {
  const res = await api.post('/__e2e/orders', { data: { customerEmail, count } });
  return createdSchema.parse(await json(res)).orders;
}

export async function createOrder(
  api: APIRequestContext,
  customerEmail: string = DEMO.customer.email,
): Promise<Order> {
  const [order] = await createOrders(api, customerEmail, 1);
  if (!order) throw new Error('Endpoint không trả đơn nào');
  return order;
}

/**
 * Access token admin qua `/auth/login` (giới hạn đăng nhập đã nới ở chế độ E2E). Dùng cho dữ liệu
 * không có trên giao diện, ví dụ email của một khách khác khách demo.
 */
export async function adminToken(api: APIRequestContext): Promise<string> {
  const res = await api.post('/auth/login', {
    data: { ...DEMO.admin, audience: 'admin' },
  });
  return z.object({ accessToken: z.string(), user: authUserSchema }).parse(await json(res))
    .accessToken;
}

const ordersPageSchema = z.object({
  items: z.array(orderSchema.extend({ customerName: z.string() })),
});

/** Email của một khách có đơn nhưng **không** phải khách demo (đọc đơn seed qua REST admin). */
export async function otherCustomerEmail(api: APIRequestContext): Promise<string> {
  const token = await adminToken(api);
  const headers = { Authorization: `Bearer ${token}` };
  const page = ordersPageSchema.parse(
    await json(await api.get('/orders?pageSize=50', { headers })),
  );
  for (const order of page.items) {
    const detail = z
      .object({ customer: customerSchema })
      .parse(await json(await api.get(`/orders/${order.id}`, { headers })));
    if (detail.customer.email !== DEMO.customer.email) return detail.customer.email;
  }
  throw new Error('Không tìm thấy khách nào khác khách demo trong 50 đơn mới nhất');
}

/** Admin đổi trạng thái qua REST (`PATCH /orders/:id/status`), phát `order:updated` như qua socket. */
export async function setStatus(
  api: APIRequestContext,
  token: string,
  order: Pick<Order, 'id' | 'version'>,
  to: OrderStatus,
): Promise<Order> {
  const res = await api.patch(`/orders/${order.id}/status`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { to, version: order.version },
  });
  return orderSchema.parse(await json(res));
}
