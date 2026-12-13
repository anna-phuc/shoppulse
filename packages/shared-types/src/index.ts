// @shoppulse/shared-types — hợp đồng dữ liệu dùng chung (T02).
// Export có chọn lọc: chỉ những gì app và server cần. Không dùng `export *`.

// Hằng số
export { LIMITS, ROOMS } from './constants';

// Trạng thái đơn
export {
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  canTransition,
  isTerminal,
  nextStatuses,
  orderStatusSchema,
} from './order-status';
export type { OrderStatus } from './order-status';

// Schema entity
export {
  ROLES,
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

// Schema request
export {
  ORDER_SORTS,
  chatReadSchema,
  chatSendSchema,
  chatTypingSchema,
  loginSchema,
  ordersQuerySchema,
  syncSinceSchema,
  updateOrderStatusBodySchema,
  updateOrderStatusSchema,
} from './schemas/requests';

// Type
export type {
  AuthUser,
  ChatReadBroadcast,
  ChatReadPayload,
  ChatSendPayload,
  ChatTypingBroadcast,
  ChatTypingPayload,
  Conversation,
  Customer,
  InventoryLowPayload,
  KpiSnapshot,
  LoginRequest,
  Message,
  Order,
  OrderItem,
  PresencePayload,
  Product,
  Role,
  SyncSincePayload,
  UpdateOrderStatusBody,
  UpdateOrderStatusPayload,
} from './types';

// Lỗi và ack
export { ERROR_CODES } from './errors';
export type { AckCallback, AckResult, ApiError, ApiErrorBody, ErrorCode } from './errors';

// Sự kiện Socket.IO
export type {
  ClientToServerEvents,
  InterServerEvents,
  ServerEnvelope,
  ServerEventName,
  ServerEventPayloads,
  ServerToClientEvents,
  SocketData,
  SyncSinceResult,
  SyncedEvent,
} from './events';

// DTO REST
export type {
  LoginResponse,
  MeResponse,
  OrderSort,
  OrdersQuery,
  OrdersQueryInput,
  Paginated,
} from './api';
