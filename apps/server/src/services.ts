import type { PrismaClient } from './db/client.js';
import type { Clock } from './lib/clock.js';
import type { Logger } from './lib/logger.js';
import { createChatService } from './modules/chat/chat.service.js';
import { createKpiService } from './modules/kpi/kpi.service.js';
import { createOrdersService } from './modules/orders/orders.service.js';
import { createProductsService } from './modules/products/products.service.js';
import type { Publisher } from './realtime/publisher.js';

export type ServiceDeps = {
  prisma: PrismaClient;
  publisher: Publisher;
  clock: Clock;
  logger: Logger;
};

/** Tạo mọi service nghiệp vụ một lần; REST (T04) và Socket.IO (T05) dùng chung (D-101). */
export function createServices(deps: ServiceDeps) {
  return {
    orders: createOrdersService(deps),
    products: createProductsService(deps),
    kpi: createKpiService(deps),
    chat: createChatService(deps),
  };
}

export type Services = ReturnType<typeof createServices>;
