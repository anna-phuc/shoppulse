import {
  bulkUpdateOrderStatusSchema,
  ordersQuerySchema,
  updateOrderStatusBodySchema,
  type BulkStatusResponse,
  type Order,
  type OrderDetail,
  type OrderListItem,
  type Paginated,
} from '@shoppulse/shared-types';
import { Router } from 'express';

import { userActor } from '../../lib/actor.js';
import { idParamsSchema } from '../../lib/params.js';
import { getAuthUser, requireRole } from '../auth/auth.middleware.js';
import type { OrdersService } from './orders.service.js';

/**
 * Route chỉ: parse input bằng schema Zod → gọi service → trả DTO. Sai schema thì ZodError
 * đi tới error handler → 400 VALIDATION. Mount sau requireAuth.
 */
export function createOrdersRouter(orders: OrdersService): Router {
  const router = Router();
  const adminOnly = requireRole('admin');

  router.get('/', adminOnly, async (req, res) => {
    const page: Paginated<OrderListItem> = await orders.list(ordersQuerySchema.parse(req.query));
    res.json(page);
  });

  router.post('/bulk-status', adminOnly, async (req, res) => {
    const body = bulkUpdateOrderStatusSchema.parse(req.body);
    const result: BulkStatusResponse = await orders.bulkUpdateStatus({
      items: body.items,
      to: body.to,
      actor: userActor(getAuthUser(req)),
    });
    res.json(result);
  });

  router.get('/:id', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const order: OrderDetail = await orders.getForActor(id, userActor(getAuthUser(req)));
    res.json(order);
  });

  router.patch('/:id/status', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const body = updateOrderStatusBodySchema.parse(req.body);
    const order: Order = await orders.updateStatus({
      orderId: id,
      to: body.to,
      version: body.version,
      actor: userActor(getAuthUser(req)),
    });
    res.json(order);
  });

  return router;
}
