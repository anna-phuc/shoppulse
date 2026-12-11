import { z } from 'zod';

import { LIMITS } from '../constants';
import { orderStatusSchema } from '../order-status';

// ---------- Khối dựng chung ----------

export const ROLES = ['admin', 'customer'] as const;
export const roleSchema = z.enum(ROLES);

/** id do server sinh (cuid/uuid); chỉ kiểm tra chuỗi không rỗng, có giới hạn độ dài. */
export const idSchema = z.string().min(1).max(128);

/** Tiền: số nguyên đồng VND, không âm (D-004). */
export const moneySchema = z.number().int().nonnegative();

/** Thời gian đi qua mạng: chuỗi ISO 8601 có múi giờ (`Z` hoặc `+07:00`). */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/** Nội dung tin nhắn: 1 đến LIMITS.CHAT_MAX_LENGTH ký tự sau khi trim. */
export const messageTextSchema = z.string().trim().min(1).max(LIMITS.CHAT_MAX_LENGTH);

const countSchema = z.number().int().nonnegative();

// ---------- Entity ----------

export const customerSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  email: z.email(),
  phone: z.string().trim().min(1),
});

export const productSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  sku: z.string().trim().min(1),
  price: moneySchema,
  cost: moneySchema,
  stock: countSchema,
  lowStockThreshold: countSchema,
});

/** Dòng hàng lưu snapshot `name`, `price`, `cost` tại thời điểm đặt. */
export const orderItemSchema = z.object({
  productId: idSchema,
  name: z.string().trim().min(1),
  qty: z.number().int().positive(),
  price: moneySchema,
  cost: moneySchema,
});

export const orderSchema = z.object({
  id: idSchema,
  code: z.string().trim().min(1),
  customerId: idSchema,
  items: z.array(orderItemSchema).min(1),
  total: moneySchema,
  status: orderStatusSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  /** Tăng mỗi lần sửa; dùng để chống ghi đè dữ liệu cũ. */
  version: z.number().int().min(1),
});

export const conversationSchema = z.object({
  id: idSchema,
  customerId: idSchema,
  unreadByAdmin: countSchema,
  unreadByCustomer: countSchema,
  /** `null` khi hội thoại chưa có tin nhắn nào. */
  lastMessageAt: isoDateTimeSchema.nullable(),
});

export const messageSchema = z.object({
  id: idSchema,
  conversationId: idSchema,
  sender: roleSchema,
  text: messageTextSchema,
  /** Do client sinh để khớp tin optimistic; `null` với tin do server/simulator tạo. */
  clientId: idSchema.nullable(),
  createdAt: isoDateTimeSchema,
  readAt: isoDateTimeSchema.nullable(),
});

export const kpiSnapshotSchema = z.object({
  revenue: moneySchema,
  orders: countSchema,
  /** Giá trị trung bình đơn, làm tròn về số nguyên đồng. */
  aov: moneySchema,
  /** Có thể âm nếu bán lỗ. */
  estimatedProfit: z.number().int(),
  at: isoDateTimeSchema,
});

/**
 * Người dùng đã xác thực. Union phân biệt theo `role`:
 * admin luôn có `customerId: null`, customer luôn có `customerId` là chuỗi.
 */
export const authUserSchema = z.discriminatedUnion('role', [
  z.object({
    id: idSchema,
    email: z.email(),
    role: z.literal('admin'),
    customerId: z.null(),
  }),
  z.object({
    id: idSchema,
    email: z.email(),
    role: z.literal('customer'),
    customerId: idSchema,
  }),
]);
