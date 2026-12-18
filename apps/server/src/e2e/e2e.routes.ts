import type { Order } from '@shoppulse/shared-types';
import { Router } from 'express';
import { z } from 'zod';

import type { PrismaClient } from '../db/client.js';
import { HttpError } from '../lib/errors.js';
import { validateBody } from '../lib/validate.js';
import type { OrdersService } from '../modules/orders/orders.service.js';

/** Số đơn tối đa mỗi lần gọi: đủ cho kịch bản E2E, không thành công cụ bơm dữ liệu. */
export const E2E_MAX_ORDERS_PER_CALL = 10;

/** Body của `POST /__e2e/orders`. Hợp đồng riêng của môi trường E2E, không thuộc API công khai. */
export const e2eCreateOrdersSchema = z.strictObject({
  customerEmail: z.email().trim().toLowerCase(),
  count: z.number().int().min(1).max(E2E_MAX_ORDERS_PER_CALL).default(1),
});

export type E2eCreateOrdersResponse = { orders: Order[] };

/**
 * Route chỉ dành cho E2E (T20, D-122). `createApp` chỉ gắn router này khi `env.E2E === true`, và
 * `parseEnv` từ chối `E2E=true` khi `NODE_ENV=production`.
 *
 * `POST /orders`: tạo `count` đơn `pending` cho khách có email cho trước, **tuần tự**, qua đúng
 * `OrdersService.createOrder` mà simulator dùng: đơn được trừ kho, có `seq` trong event log và phát
 * `order:created` tới `admins` + `customer:{id}` y như đơn thật. Mỗi đơn 1 sản phẩm, qty 1, chọn sản
 * phẩm tồn kho cao nhất (hoà thì theo SKU) để không đẩy sản phẩm nào xuống dưới ngưỡng.
 */
export function createE2eRouter({
  prisma,
  orders,
}: {
  prisma: PrismaClient;
  orders: OrdersService;
}): Router {
  const router = Router();

  router.post('/orders', validateBody(e2eCreateOrdersSchema), async (req, res) => {
    const { customerEmail, count } = req.body;
    const customer = await prisma.customer.findUnique({
      where: { email: customerEmail },
      select: { id: true },
    });
    if (!customer) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy khách hàng');

    const created: Order[] = [];
    for (let i = 0; i < count; i++) {
      const product = await prisma.product.findFirst({
        where: { stock: { gt: 0 } },
        orderBy: [{ stock: 'desc' }, { sku: 'asc' }],
        select: { id: true },
      });
      if (!product) throw new HttpError(409, 'CONFLICT', 'Không còn sản phẩm nào có hàng');
      const { order } = await orders.createOrder({
        customerId: customer.id,
        items: [{ productId: product.id, qty: 1 }],
      });
      created.push(order);
    }

    const body: E2eCreateOrdersResponse = { orders: created };
    res.status(201).json(body);
  });

  return router;
}
