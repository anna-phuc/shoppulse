/**
 * Schema đọc body response trong test REST (T04). Mỗi schema `satisfies z.ZodType<DTO>`:
 * DTO trong shared-types đổi mà test không đổi theo thì TypeScript báo lỗi.
 */
import {
  ERROR_CODES,
  conversationSchema,
  customerSchema,
  kpiSnapshotSchema,
  messageSchema,
  orderSchema,
  productSchema,
  roleSchema,
  type BulkStatusResponse,
  type Conversation,
  type ConversationsResponse,
  type KpiSeriesResponse,
  type KpiToday,
  type MeOrdersResponse,
  type MessagesPage,
  type Order,
  type OrderDetail,
  type OrderListItem,
  type Paginated,
  type Product,
  type ProductsResponse,
} from '@shoppulse/shared-types';
import type { Response } from 'supertest';
import { z } from 'zod';

const apiErrorSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  details: z.unknown().optional(),
});

export const orderBody = orderSchema satisfies z.ZodType<Order>;

export const orderListItemBody = orderSchema.extend({
  customerName: z.string().min(1),
}) satisfies z.ZodType<OrderListItem>;

export const ordersPageBody = z.strictObject({
  items: z.array(orderListItemBody),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
}) satisfies z.ZodType<Paginated<OrderListItem>>;

export const orderDetailBody = orderSchema.extend({
  customer: customerSchema,
}) satisfies z.ZodType<OrderDetail>;

export const bulkBody = z.strictObject({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.strictObject({ id: z.string(), ok: z.literal(true), order: orderSchema }),
      z.strictObject({ id: z.string(), ok: z.literal(false), error: apiErrorSchema }),
    ]),
  ),
}) satisfies z.ZodType<BulkStatusResponse>;

const deltaPct = z.number().nullable();
export const kpiTodayBody = kpiSnapshotSchema.extend({
  deltaPct: z.strictObject({
    revenue: deltaPct,
    orders: deltaPct,
    aov: deltaPct,
    estimatedProfit: deltaPct,
  }),
}) satisfies z.ZodType<KpiToday>;

export const kpiSeriesBody = z.strictObject({
  range: z.literal('24h'),
  points: z.array(
    z.strictObject({
      hour: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00\+07:00$/),
      revenue: z.number().int(),
      orders: z.number().int(),
    }),
  ),
}) satisfies z.ZodType<KpiSeriesResponse>;

export const productBody = productSchema.strict() satisfies z.ZodType<Product>;

export const productsBody = z.strictObject({
  items: z.array(productBody),
}) satisfies z.ZodType<ProductsResponse>;

export const conversationBody = conversationSchema.strict() satisfies z.ZodType<Conversation>;

export const conversationsBody = z.strictObject({
  items: z.array(
    conversationSchema.extend({
      customerName: z.string().min(1),
      lastMessage: z
        .strictObject({ sender: roleSchema, text: z.string(), createdAt: z.string() })
        .nullable(),
    }),
  ),
}) satisfies z.ZodType<ConversationsResponse>;

export const messagesPageBody = z.strictObject({
  items: z.array(messageSchema),
  hasMore: z.boolean(),
}) satisfies z.ZodType<MessagesPage>;

export const meOrdersBody = z.strictObject({
  items: z.array(orderSchema),
  truncated: z.boolean(),
}) satisfies z.ZodType<MeOrdersResponse>;

/** Parse body theo schema; sai shape thì test fail ngay với lỗi Zod rõ ràng. */
export function bodyAs<S extends z.ZodType>(res: Response, schema: S): z.output<S> {
  return schema.parse(res.body);
}
