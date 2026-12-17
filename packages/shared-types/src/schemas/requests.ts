import { z } from 'zod';

import { ORDER_STATUSES, orderStatusSchema } from '../order-status';
import { orderGroupSchema } from '../order-groups';
import { idSchema, messageTextSchema, roleSchema } from './entities';

// ---------- Socket.IO: client → server ----------

export const updateOrderStatusSchema = z.object({
  orderId: idSchema,
  to: orderStatusSchema,
  /** `version` client đang thấy; lệch với server → CONFLICT. */
  version: z.number().int().min(1),
});

/** Body của `PATCH /orders/:id/status` (orderId nằm trên URL). */
export const updateOrderStatusBodySchema = updateOrderStatusSchema.omit({ orderId: true });

export const chatSendSchema = z.object({
  conversationId: idSchema,
  text: messageTextSchema,
  clientId: idSchema,
});

export const chatTypingSchema = z.object({
  conversationId: idSchema,
  isTyping: z.boolean(),
});

export const chatReadSchema = z.object({
  conversationId: idSchema,
});

export const syncSinceSchema = z.object({
  lastSeq: z.number().int().nonnegative(),
});

// ---------- REST ----------

/**
 * App gửi request auth, gọi theo vai trò mà app đó chấp nhận: Admin → `admin`, Customer →
 * `customer` (D-049). Server từ chối đăng nhập sai vai trò và chọn cookie refresh theo giá trị này.
 */
export const audienceSchema = roleSchema;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  /** Không áp chính sách độ mạnh khi đăng nhập; chỉ chặn rỗng và quá dài. */
  password: z.string().min(1).max(128),
  audience: audienceSchema,
});

/** Body của `POST /auth/refresh`: chỉ đọc và xoay vòng cookie refresh của audience này. */
export const refreshSchema = z.object({ audience: audienceSchema });

/** Body của `POST /auth/logout`: chỉ thu hồi và xoá cookie refresh của audience này. */
export const logoutSchema = z.object({ audience: audienceSchema });

export const ORDER_SORTS = ['createdAt:desc', 'createdAt:asc', 'total:desc', 'total:asc'] as const;

/**
 * Giá trị query string: Express trả `string`, `string[]` (key lặp lại) hoặc không có.
 * Chuỗi rỗng (`?page=`) được coi như không truyền. Xem D-014.
 */
const blankToUndefined = (value: string | undefined): string | undefined =>
  value === undefined || value.trim() === '' ? undefined : value;

const queryInt = (options: { min: number; max?: number; fallback: number }) => {
  const target = z
    .number()
    .int()
    .min(options.min)
    .max(options.max ?? Number.MAX_SAFE_INTEGER);
  return z
    .union([z.string(), z.number()])
    .optional()
    .transform((value) => {
      const raw = typeof value === 'number' ? value : blankToUndefined(value);
      return raw === undefined ? options.fallback : Number(raw);
    })
    .pipe(target);
};

const queryIsoDate = z
  .string()
  .optional()
  .transform(blankToUndefined)
  .pipe(z.iso.date().optional());

/** `status=pending,shipping` hoặc `status=pending&status=shipping`; bỏ trùng, giữ thứ tự. */
const queryStatusList = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => {
    if (value === undefined) return [];
    const parts = Array.isArray(value) ? value : [value];
    return parts
      .flatMap((part) => part.split(','))
      .map((part) => part.trim())
      .filter((part) => part !== '');
  })
  .pipe(z.array(orderStatusSchema).max(ORDER_STATUSES.length * 4))
  .transform((list) => {
    const unique = [...new Set(list)];
    return unique.length === 0 ? undefined : unique;
  });

export const ordersQuerySchema = z
  .object({
    page: queryInt({ min: 1, fallback: 1 }),
    pageSize: queryInt({ min: 10, max: 100, fallback: 20 }),
    status: queryStatusList,
    q: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    /** Chỉ đơn của một khách (D-111). Rỗng hoặc toàn khoảng trắng → không lọc. */
    customerId: z.string().optional().transform(blankToUndefined).pipe(idSchema.optional()),
    from: queryIsoDate,
    to: queryIsoDate,
    sort: z
      .string()
      .optional()
      .transform(blankToUndefined)
      .pipe(z.enum(ORDER_SORTS).default('createdAt:desc')),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: '`from` phải nhỏ hơn hoặc bằng `to`',
    path: ['to'],
  });

// ---------- REST (T04) ----------

/** Số đơn tối đa trong một lần `POST /orders/bulk-status`. */
export const BULK_STATUS_MAX_ITEMS = 50;

/** Body của `POST /orders/bulk-status`. Mỗi đơn kèm `version` client đang thấy. */
export const bulkUpdateOrderStatusSchema = z.object({
  items: z
    .array(z.object({ id: idSchema, version: z.number().int().min(1) }))
    .min(1)
    .max(BULK_STATUS_MAX_ITEMS)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, {
      message: 'Mỗi đơn chỉ xuất hiện một lần',
    }),
  to: orderStatusSchema,
});

/** `true` / `false` trên query string; rỗng hoặc không có → `undefined`. */
const queryBoolean = z
  .string()
  .optional()
  .transform(blankToUndefined)
  .pipe(z.enum(['true', 'false']).optional())
  .transform((value) => (value === undefined ? undefined : value === 'true'));

/** Query `GET /products`. */
export const productsQuerySchema = z.object({
  lowStock: queryBoolean,
});

/** Body `PATCH /products/:id`: chỉ cho sửa ngưỡng tồn kho; key lạ bị từ chối. */
export const updateProductSchema = z.strictObject({
  lowStockThreshold: z.number().int().min(0).max(1000),
});

export const KPI_RANGES = ['24h'] as const;

/** Query `GET /kpi/series`. */
export const kpiSeriesQuerySchema = z.object({
  range: z.string().optional().transform(blankToUndefined).pipe(z.enum(KPI_RANGES).default('24h')),
});

/** Số tin tối đa mỗi trang của `GET /conversations/:id/messages`. */
export const MESSAGES_PAGE_MAX = 50;

/** Query `GET /conversations/:id/messages`: phân trang ngược theo thời gian. */
export const messagesQuerySchema = z.object({
  /** id tin cũ nhất client đang có; trả các tin cũ hơn tin này. */
  before: z.string().optional().transform(blankToUndefined).pipe(idSchema.optional()),
  limit: queryInt({ min: 1, max: MESSAGES_PAGE_MAX, fallback: 30 }),
});

// ---------- Simulator (T06) ----------

/** Chế độ của order simulator; `normal` là mặc định. */
export const SIMULATOR_MODES = ['normal', 'burst', 'paused'] as const;

export const simulatorModeSchema = z.enum(SIMULATOR_MODES);

/** Body `POST /simulator/mode`; key lạ bị từ chối. */
export const setSimulatorModeSchema = z.strictObject({
  mode: simulatorModeSchema,
});

/** Query `GET /me/orders`. Không có `group` → mọi nhóm. */
export const meOrdersQuerySchema = z.object({
  group: z.string().optional().transform(blankToUndefined).pipe(orderGroupSchema.optional()),
});
