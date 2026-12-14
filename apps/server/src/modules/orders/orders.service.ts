import {
  ORDER_GROUP_STATUSES,
  ORDER_STATUSES,
  ROOMS,
  canTransition,
  type BulkStatusResponse,
  type BulkStatusResult,
  type MeOrdersResponse,
  type Order,
  type OrderDetail,
  type OrderGroup,
  type OrderListItem,
  type OrderStatus,
  type OrdersQuery,
  type Paginated,
} from '@shoppulse/shared-types';

import type { PrismaClient } from '../../db/client.js';
import type { Actor } from '../../lib/actor.js';
import { systemClock, type Clock } from '../../lib/clock.js';
import { HttpError } from '../../lib/errors.js';
import { consoleLogger, type Logger } from '../../lib/logger.js';
import type { Publisher } from '../../realtime/publisher.js';
import { toOrder, toOrderDetail, toOrderListItem } from './orders.mapper.js';
import { createOrdersRepo } from './orders.repo.js';

/** Số đơn tối đa của `GET /me/orders` (D-025). */
export const ME_ORDERS_LIMIT = 100;

export type OrdersServiceDeps = {
  prisma: PrismaClient;
  publisher: Publisher;
  clock?: Clock;
  logger?: Logger;
};

export type UpdateStatusInput = {
  orderId: string;
  to: OrderStatus;
  version: number;
  actor: Actor;
};

const notFound = () => new HttpError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng');

/** Các trạng thái được phép chuyển sang `to`, suy từ luật của shared-types. */
export function statusesAllowedBefore(to: OrderStatus): OrderStatus[] {
  return ORDER_STATUSES.filter((from) => canTransition(from, to));
}

export function createOrdersService({
  prisma,
  publisher,
  clock = systemClock,
  logger = consoleLogger,
}: OrdersServiceDeps) {
  const repo = createOrdersRepo(prisma);

  /**
   * Hàm duy nhất đổi trạng thái đơn (REST, Socket.IO ở T05, simulator ở T06 đều gọi).
   * Ghi bằng một lệnh update có điều kiện `{ id, version, status ∈ trạng thái hợp lệ }`;
   * chỉ khi không ghi được mới đọc đơn để biết lý do (404 / 409 / 422).
   */
  async function updateStatus({ orderId, to, version, actor }: UpdateStatusInput): Promise<Order> {
    if (actor.kind === 'user' && actor.user.role !== 'admin') {
      throw new HttpError(403, 'FORBIDDEN', 'Chỉ admin được đổi trạng thái đơn');
    }

    const now = clock();
    const updated = await prisma.$transaction(async (tx) => {
      const count = await repo.updateStatusIfMatch(tx, {
        id: orderId,
        version,
        from: statusesAllowedBefore(to),
        to,
        now,
      });
      return count === 1 ? repo.findWithItems(orderId, tx) : null;
    });

    if (!updated) {
      const current = await repo.findWithItems(orderId);
      if (!current) throw notFound();
      const order = toOrder(current);
      if (order.version !== version) {
        throw new HttpError(409, 'CONFLICT', 'Đơn đã được cập nhật bởi người khác', {
          current: order,
        });
      }
      throw new HttpError(
        422,
        'INVALID_TRANSITION',
        `Không thể chuyển đơn từ "${order.status}" sang "${to}"`,
        { from: order.status, to },
      );
    }

    const order = toOrder(updated);
    publisher.publish('order:updated', [ROOMS.admins, ROOMS.customer(order.customerId)], order);
    return order;
  }

  return {
    updateStatus,

    async list(query: OrdersQuery): Promise<Paginated<OrderListItem>> {
      const { rows, total } = await repo.list(query);
      return {
        items: rows.map(toOrderListItem),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    },

    /** Khách chỉ xem được đơn của mình; đơn của người khác trả 404 như không tồn tại. */
    async getForActor(id: string, actor: Actor): Promise<OrderDetail> {
      const row = await repo.findDetail(id);
      if (!row) throw notFound();
      if (
        actor.kind === 'user' &&
        actor.user.role === 'customer' &&
        row.customerId !== actor.user.customerId
      ) {
        throw notFound();
      }
      return toOrderDetail(row);
    },

    /** Từng đơn chạy riêng qua `updateStatus`: đơn lỗi không làm hỏng đơn khác. */
    async bulkUpdateStatus(input: {
      items: ReadonlyArray<{ id: string; version: number }>;
      to: OrderStatus;
      actor: Actor;
    }): Promise<BulkStatusResponse> {
      const results: BulkStatusResult[] = [];
      for (const item of input.items) {
        try {
          const order = await updateStatus({
            orderId: item.id,
            version: item.version,
            to: input.to,
            actor: input.actor,
          });
          results.push({ id: item.id, ok: true, order });
        } catch (error) {
          if (error instanceof HttpError) {
            results.push({
              id: item.id,
              ok: false,
              error:
                error.details === undefined
                  ? { code: error.code, message: error.message }
                  : { code: error.code, message: error.message, details: error.details },
            });
          } else {
            logger.error(`bulk-status: lỗi không lường trước với đơn ${item.id}`, error);
            results.push({
              id: item.id,
              ok: false,
              error: { code: 'INTERNAL', message: 'Máy chủ gặp lỗi với đơn này' },
            });
          }
        }
      }
      return { results };
    },

    /** Đơn của khách, mới nhất trước, tối đa ME_ORDERS_LIMIT; `truncated` nếu còn đơn cũ hơn. */
    async listForCustomer(customerId: string, group?: OrderGroup): Promise<MeOrdersResponse> {
      const statuses = group ? ORDER_GROUP_STATUSES[group] : undefined;
      const rows = await repo.findForCustomer(customerId, statuses, ME_ORDERS_LIMIT + 1);
      return {
        items: rows.slice(0, ME_ORDERS_LIMIT).map(toOrder),
        truncated: rows.length > ME_ORDERS_LIMIT,
      };
    },
  };
}

export type OrdersService = ReturnType<typeof createOrdersService>;
