import {
  meOrdersQuerySchema,
  type Conversation,
  type MeOrdersResponse,
} from '@shoppulse/shared-types';
import { Router } from 'express';

import { HttpError } from '../../lib/errors.js';
import { getAuthUser, requireRole } from '../auth/auth.middleware.js';
import type { ChatService } from '../chat/chat.service.js';
import type { OrdersService } from '../orders/orders.service.js';

/** `/me/*` của khách đang đăng nhập; customerId luôn lấy từ token, không từ input. */
export function createMeRouter({
  orders,
  chat,
}: {
  orders: OrdersService;
  chat: ChatService;
}): Router {
  const router = Router();
  router.use(requireRole('customer'));

  const customerIdOf = (user: ReturnType<typeof getAuthUser>): string => {
    if (user.role !== 'customer') throw new HttpError(403, 'FORBIDDEN', 'Chỉ dành cho khách hàng');
    return user.customerId;
  };

  router.get('/orders', async (req, res) => {
    const { group } = meOrdersQuerySchema.parse(req.query);
    const result: MeOrdersResponse = await orders.listForCustomer(
      customerIdOf(getAuthUser(req)),
      group,
    );
    res.json(result);
  });

  router.get('/conversation', async (req, res) => {
    const conversation: Conversation = await chat.getOrCreateForCustomer(
      customerIdOf(getAuthUser(req)),
    );
    res.json(conversation);
  });

  return router;
}
