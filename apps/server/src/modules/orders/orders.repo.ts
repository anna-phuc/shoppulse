import type { OrderStatus, OrdersQuery } from '@shoppulse/shared-types';

import type { DbClient, Prisma } from '../../db/client.js';
import { hasLikeWildcard, normalizeSearch } from '../../lib/search.js';
import { DAY_MS, vnDateStart } from '../../lib/time.js';

/** Số của đơn đầu tiên khi DB chưa có đơn nào (`code` = SP1001). Seed dùng cùng giá trị. */
export const FIRST_ORDER_NUMBER = 1001;

/** Items theo thứ tự tạo, để response ổn định giữa các lần gọi. */
const itemsInclude = { orderBy: { id: 'asc' } } satisfies Prisma.Order$itemsArgs;

const SORTS: Record<OrdersQuery['sort'], Prisma.OrderOrderByWithRelationInput[]> = {
  'createdAt:desc': [{ createdAt: 'desc' }, { id: 'desc' }],
  'createdAt:asc': [{ createdAt: 'asc' }, { id: 'asc' }],
  'total:desc': [{ total: 'desc' }, { id: 'desc' }],
  'total:asc': [{ total: 'asc' }, { id: 'asc' }],
};

/**
 * Điều kiện lọc của `GET /orders`, các điều kiện nối bằng AND. Ngày `from`/`to` là ngày VN, gồm cả
 * ngày `to` (D-102). `customerId` chỉ lấy đơn của một khách (D-111).
 */
export function buildOrdersWhere(query: OrdersQuery): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [];
  if (query.customerId) and.push({ customerId: query.customerId });
  if (query.status) and.push({ status: { in: query.status } });
  if (query.from || query.to) {
    and.push({
      createdAt: {
        ...(query.from ? { gte: vnDateStart(query.from) } : {}),
        ...(query.to ? { lt: new Date(vnDateStart(query.to).getTime() + DAY_MS) } : {}),
      },
    });
  }
  if (query.q) {
    const term = normalizeSearch(query.q);
    if (hasLikeWildcard(term)) {
      // Không có mã đơn hay tên nào chứa % hoặc _: chắc chắn rỗng.
      and.push({ id: { in: [] } });
    } else {
      // Mã đơn: ASCII nên LIKE của SQLite đã không phân biệt hoa thường.
      and.push({
        OR: [{ code: { contains: term } }, { customer: { nameSearch: { contains: term } } }],
      });
    }
  }
  return and.length > 0 ? { AND: and } : {};
}

export function createOrdersRepo(db: DbClient) {
  return {
    async list(query: OrdersQuery) {
      const where = buildOrdersWhere(query);
      const [rows, total] = await Promise.all([
        db.order.findMany({
          where,
          orderBy: SORTS[query.sort],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: { items: itemsInclude, customer: { select: { name: true } } },
        }),
        db.order.count({ where }),
      ]);
      return { rows, total };
    },

    findDetail(id: string) {
      return db.order.findUnique({
        where: { id },
        include: {
          items: itemsInclude,
          customer: { select: { id: true, name: true, email: true, phone: true } },
        },
      });
    },

    findWithItems(id: string, client: DbClient = db) {
      return client.order.findUnique({ where: { id }, include: { items: itemsInclude } });
    },

    /**
     * Đổi trạng thái bằng **một** lệnh update có điều kiện: chỉ ghi khi version và trạng thái
     * hiện tại còn đúng như client thấy. Trả số dòng đã ghi (0 hoặc 1).
     */
    async updateStatusIfMatch(
      client: DbClient,
      args: {
        id: string;
        version: number;
        from: readonly OrderStatus[];
        to: OrderStatus;
        now: Date;
      },
    ): Promise<number> {
      const { count } = await client.order.updateMany({
        where: { id: args.id, version: args.version, status: { in: [...args.from] } },
        data: { status: args.to, version: { increment: 1 }, updatedAt: args.now },
      });
      return count;
    },

    /**
     * Trừ kho bằng **một** lệnh update có điều kiện `stock >= qty`: không bao giờ âm, kể cả khi
     * có lệnh ghi khác chen vào. Không đủ hàng → `null`; đủ → sản phẩm sau khi trừ.
     */
    async reserveStock(client: DbClient, productId: string, qty: number) {
      const { count } = await client.product.updateMany({
        where: { id: productId, stock: { gte: qty } },
        data: { stock: { decrement: qty } },
      });
      if (count === 0) return null;
      return client.product.findUniqueOrThrow({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          price: true,
          cost: true,
          stock: true,
          lowStockThreshold: true,
        },
      });
    },

    /** Số đơn kế tiếp (đơn đầu tiên là FIRST_ORDER_NUMBER). */
    async nextOrderNumber(client: DbClient): Promise<number> {
      const { _max } = await client.order.aggregate({ _max: { number: true } });
      return (_max.number ?? FIRST_ORDER_NUMBER - 1) + 1;
    },

    findForCustomer(
      customerId: string,
      statuses: readonly OrderStatus[] | undefined,
      take: number,
    ) {
      return db.order.findMany({
        where: { customerId, ...(statuses ? { status: { in: [...statuses] } } : {}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take,
        include: { items: itemsInclude },
      });
    },
  };
}

export type OrdersRepo = ReturnType<typeof createOrdersRepo>;
