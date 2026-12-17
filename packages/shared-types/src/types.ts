import type { z } from 'zod';

import type {
  authUserSchema,
  conversationSchema,
  customerSchema,
  kpiSnapshotSchema,
  messageSchema,
  orderItemSchema,
  orderSchema,
  productSchema,
  roleSchema,
} from './schemas/entities';
import type {
  chatReadSchema,
  chatSendSchema,
  chatTypingSchema,
  audienceSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  setSimulatorModeSchema,
  simulatorModeSchema,
  syncSinceSchema,
  updateOrderStatusBodySchema,
  updateOrderStatusSchema,
} from './schemas/requests';

// ---------- Entity: suy ra từ schema (D-005) ----------

export type Role = z.infer<typeof roleSchema>;
export type Customer = z.infer<typeof customerSchema>;
export type Product = z.infer<typeof productSchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type Order = z.infer<typeof orderSchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export type Message = z.infer<typeof messageSchema>;
export type KpiSnapshot = z.infer<typeof kpiSnapshotSchema>;
export type AuthUser = z.infer<typeof authUserSchema>;

// ---------- Payload client gửi lên: kiểu client tạo ra (z.input) ----------

export type UpdateOrderStatusPayload = z.input<typeof updateOrderStatusSchema>;
export type UpdateOrderStatusBody = z.input<typeof updateOrderStatusBodySchema>;
export type ChatSendPayload = z.input<typeof chatSendSchema>;
export type ChatTypingPayload = z.input<typeof chatTypingSchema>;
export type ChatReadPayload = z.input<typeof chatReadSchema>;
export type SyncSincePayload = z.input<typeof syncSinceSchema>;
export type Audience = z.infer<typeof audienceSchema>;
export type LoginRequest = z.input<typeof loginSchema>;
export type RefreshRequest = z.input<typeof refreshSchema>;
export type LogoutRequest = z.input<typeof logoutSchema>;

// ---------- Payload server gửi xuống, không cần schema ----------

export type InventoryLowPayload = {
  productId: Product['id'];
  stock: Product['stock'];
  threshold: Product['lowStockThreshold'];
};

export type ChatTypingBroadcast = {
  conversationId: Conversation['id'];
  sender: Role;
  isTyping: boolean;
};

export type ChatReadBroadcast = {
  conversationId: Conversation['id'];
  reader: Role;
  /** ISO 8601 */
  readAt: string;
};

export type PresencePayload = {
  online: boolean;
};

// ---------- Simulator (T06) ----------

export type SimulatorMode = z.infer<typeof simulatorModeSchema>;
export type SetSimulatorModeBody = z.input<typeof setSimulatorModeSchema>;

/** Response `GET/POST /simulator/mode` và payload sự kiện `simulator:mode`. */
export type SimulatorModeState = {
  mode: SimulatorMode;
  /** ISO 8601; chỉ có khi `mode` là `burst`. */
  burstEndsAt?: string;
};
