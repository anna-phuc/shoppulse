import {
  customerSchema,
  orderSchema,
  type Customer,
  type Order,
  type OrderDetail,
  type OrderListItem,
} from '@shoppulse/shared-types';

/** Dòng DB của Order kèm items (shape Prisma trả về với `include: { items: true }`). */
export type OrderRow = {
  id: string;
  code: string;
  customerId: string;
  total: number;
  status: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{ productId: string; name: string; qty: number; price: number; cost: number }>;
};

type CustomerRow = { id: string; name: string; email: string; phone: string };

/** DB → DTO qua orderSchema: ngày thành ISO, status được kiểm tra (D-008). */
export function toOrder(row: OrderRow): Order {
  return orderSchema.parse({
    id: row.id,
    code: row.code,
    customerId: row.customerId,
    items: row.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      qty: item.qty,
      price: item.price,
      cost: item.cost,
    })),
    total: row.total,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  });
}

export function toCustomer(row: CustomerRow): Customer {
  return customerSchema.parse({ id: row.id, name: row.name, email: row.email, phone: row.phone });
}

export function toOrderListItem(row: OrderRow & { customer: { name: string } }): OrderListItem {
  return { ...toOrder(row), customerName: row.customer.name };
}

export function toOrderDetail(row: OrderRow & { customer: CustomerRow }): OrderDetail {
  return { ...toOrder(row), customer: toCustomer(row.customer) };
}
