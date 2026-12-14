import { updateOrderStatusSchema } from '@shoppulse/shared-types';

import { userActor } from '../../lib/actor.js';
import type { Logger } from '../../lib/logger.js';
import type { OrdersService } from '../../modules/orders/orders.service.js';
import type { TypedSocket } from '../io.js';
import { withAck } from './ack.js';

/** `order:updateStatus`: cùng `orders.service.updateStatus` với REST (quyền admin kiểm tra ở service). */
export function registerOrderHandlers(
  socket: TypedSocket,
  deps: { orders: OrdersService; logger: Logger },
) {
  socket.on(
    'order:updateStatus',
    withAck('order:updateStatus', updateOrderStatusSchema, deps.logger, (input) =>
      deps.orders.updateStatus({
        orderId: input.orderId,
        to: input.to,
        version: input.version,
        actor: userActor(socket.data.user),
      }),
    ),
  );
}
