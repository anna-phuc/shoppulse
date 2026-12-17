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

import { isUniqueViolation, type PrismaClient } from '../../db/client.js';
import type { Actor } from '../../lib/actor.js';
import { systemClock, type Clock } from '../../lib/clock.js';
import { HttpError } from '../../lib/errors.js';
import { consoleLogger, type Logger } from '../../lib/logger.js';
import type { Publisher } from '../../realtime/publisher.js';
import { orderProfit } from './order-profit.js';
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

export type CreateOrderInput = {
  customerId: string;
  items: ReadonlyArray<{ productId: string; qty: number }>;
};

export type CreateOrderResult = {
  order: Order;
  /** Sản phẩm bị bỏ vì không đủ hàng (simulator dùng để chọn lại). */
  skippedProductIds: string[];
};

/** Số lần thử lại khi hai lần tạo đơn cùng lấy một `number` (unique). */
const CREATE_ORDER_ATTEMPTS = 3;

const notFound = () => new HttpError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng');

/** Gộp các dòng trùng sản phẩm (cộng qty), giữ thứ tự xuất hiện đầu tiên. */
function mergeLines(items: CreateOrderInput['items']): Array<{ productId: string; qty: number }> {
  const merged = new Map<string, number>();
  for (const { productId, qty } of items) {
    if (!Number.isInteger(qty) || qty < 1) {
      throw new HttpError(400, 'VALIDATION', `Số lượng của sản phẩm ${productId} không hợp lệ`);
    }
    merged.set(productId, (merged.get(productId) ?? 0) + qty);
  }
  return [...merged].map(([productId, qty]) => ({ productId, qty }));
}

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

  /**
   * Tạo đơn trong **một transaction** (simulator ở T06; seed về sau): trừ kho từng sản phẩm
   * (thiếu hàng thì bỏ sản phẩm đó), snapshot name/price/cost, `profit = orderProfit(items)`
   * (D-026), `code` kế tiếp, `pending`, `version 1`. Không còn sản phẩm nào → 409, rollback.
   * Chỉ sau khi commit mới phát `order:created` (admins + khách, D-035) và `inventory:low`
   * cho sản phẩm vừa rơi xuống dưới ngưỡng. Payload `order:created` là `OrderListItem`: tên khách
   * lấy từ bản ghi khách đã đọc trong chính transaction, không query thêm (D-108).
   */
  async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const lines = mergeLines(input.items);
    if (lines.length === 0)
      throw new HttpError(400, 'VALIDATION', 'Đơn phải có ít nhất 1 sản phẩm');

    for (let attempt = 1; ; attempt++) {
      try {
        const result = await createOrderOnce(input.customerId, lines);
        const order = toOrder(result.row);
        publisher.publish('order:created', [ROOMS.admins, ROOMS.customer(order.customerId)], {
          ...order,
          customerName: result.customer.name,
        });
        for (const low of result.crossedLow) {
          publisher.publish('inventory:low', [ROOMS.admins], low);
        }
        return { order, skippedProductIds: result.skippedProductIds };
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= CREATE_ORDER_ATTEMPTS) throw error;
      }
    }
  }

  function createOrderOnce(customerId: string, lines: Array<{ productId: string; qty: number }>) {
    const now = clock();
    return prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({
        where: { id: customerId },
        select: { id: true, name: true },
      });
      if (!customer) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy khách hàng');

      const items: Array<{
        productId: string;
        name: string;
        qty: number;
        price: number;
        cost: number;
      }> = [];
      const skippedProductIds: string[] = [];
      const crossedLow: Array<{ productId: string; stock: number; threshold: number }> = [];
      for (const { productId, qty } of lines) {
        const product = await repo.reserveStock(tx, productId, qty);
        if (!product) {
          skippedProductIds.push(productId);
          continue;
        }
        items.push({
          productId,
          name: product.name,
          qty,
          price: product.price,
          cost: product.cost,
        });
        const before = product.stock + qty;
        if (before >= product.lowStockThreshold && product.stock < product.lowStockThreshold) {
          crossedLow.push({
            productId,
            stock: product.stock,
            threshold: product.lowStockThreshold,
          });
        }
      }
      if (items.length === 0) {
        throw new HttpError(409, 'CONFLICT', 'Không sản phẩm nào còn đủ hàng');
      }

      const number = await repo.nextOrderNumber(tx);
      const row = await tx.order.create({
        data: {
          number,
          code: `SP${String(number)}`,
          customerId,
          total: items.reduce((sum, item) => sum + item.price * item.qty, 0),
          profit: orderProfit(items),
          status: 'pending',
          version: 1,
          createdAt: now,
          updatedAt: now,
          items: { create: items },
        },
        include: { items: { orderBy: { id: 'asc' } } },
      });
      return { row, customer, skippedProductIds, crossedLow };
    });
  }

  return {
    updateStatus,
    createOrder,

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
