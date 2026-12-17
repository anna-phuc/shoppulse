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

// Nhóm trạng thái cho khách
export { ORDER_GROUPS, ORDER_GROUP_STATUSES, orderGroupOf, orderGroupSchema } from './order-groups';
export type { OrderGroup } from './order-groups';

// Schema request
export {
  BULK_STATUS_MAX_ITEMS,
  KPI_RANGES,
  MESSAGES_PAGE_MAX,
  ORDER_SORTS,
  SIMULATOR_MODES,
  bulkUpdateOrderStatusSchema,
  kpiSeriesQuerySchema,
  meOrdersQuerySchema,
  messagesQuerySchema,
  productsQuerySchema,
  updateProductSchema,
  chatReadSchema,
  chatSendSchema,
  chatTypingSchema,
  audienceSchema,
  loginSchema,
  logoutSchema,
  ordersQuerySchema,
  refreshSchema,
  setSimulatorModeSchema,
  simulatorModeSchema,
  syncSinceSchema,
  updateOrderStatusBodySchema,
  updateOrderStatusSchema,
} from './schemas/requests';

// Schema response (client kiểm tra lúc chạy)
export { apiErrorBodySchema, loginResponseSchema } from './schemas/responses';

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
  Audience,
  LoginRequest,
  LogoutRequest,
  Message,
  Order,
  OrderItem,
  PresencePayload,
  Product,
  RefreshRequest,
  Role,
  SetSimulatorModeBody,
  SimulatorMode,
  SimulatorModeState,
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
  BulkStatusResponse,
  BulkStatusResult,
  BulkUpdateOrderStatusBody,
  ConversationListItem,
  ConversationsResponse,
  KpiDeltaPct,
  KpiMetric,
  KpiRange,
  KpiSeriesPoint,
  KpiSeriesResponse,
  KpiToday,
  LoginResponse,
  MeOrdersQueryInput,
  MeOrdersResponse,
  MeResponse,
  MessagePreview,
  MessagesPage,
  MessagesQueryInput,
  OrderDetail,
  OrderListItem,
  OrderSort,
  OrdersQuery,
  OrdersQueryInput,
  Paginated,
  ProductsQueryInput,
  ProductsResponse,
  UpdateProductBody,
} from './api';
