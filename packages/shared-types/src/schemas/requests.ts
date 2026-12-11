import { z } from 'zod';

import { ORDER_STATUSES, orderStatusSchema } from '../order-status';
import { idSchema, messageTextSchema } from './entities';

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

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  /** Không áp chính sách độ mạnh khi đăng nhập; chỉ chặn rỗng và quá dài. */
  password: z.string().min(1).max(128),
});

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
