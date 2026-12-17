import type { OrderListItem } from './api';
import type { AckCallback } from './errors';
import type {
  AuthUser,
  ChatReadBroadcast,
  ChatReadPayload,
  ChatSendPayload,
  ChatTypingBroadcast,
  ChatTypingPayload,
  InventoryLowPayload,
  KpiSnapshot,
  Message,
  Order,
  PresencePayload,
  Product,
  SimulatorModeState,
  SyncSincePayload,
  UpdateOrderStatusPayload,
} from './types';

/**
 * Envelope cho mọi sự kiện server gửi. Tên sự kiện là tên kênh Socket.IO,
 * nên không lặp `type` ở đây (D-006).
 */
export type ServerEnvelope<P> = {
  /** Số thứ tự tăng dần toàn hệ thống. */
  seq: number;
  /** ISO 8601 */
  ts: string;
  payload: P;
};

/** Payload của từng sự kiện server → client (SPEC bảng "Sự kiện server → client"). */
export type ServerEventPayloads = {
  /**
   * Đơn mới kèm tên khách (D-108): đơn chưa có trong cache của client nên client không tự có
   * `customerName`. `order:updated` giữ `Order`; client gộp trường vào item cũ.
   */
  'order:created': OrderListItem;
  'order:updated': Order;
  'kpi:tick': KpiSnapshot;
  'inventory:low': InventoryLowPayload;
  'chat:message': Message;
  'chat:typing': ChatTypingBroadcast;
  'chat:read': ChatReadBroadcast;
  'presence:admins': PresencePayload;
  /** Đổi chế độ simulator (T06), tới `admins`. */
  'simulator:mode': SimulatorModeState;
  /** Sản phẩm vừa đổi tồn kho hoặc ngưỡng ngoài luồng đặt đơn (nạp kho, sửa ngưỡng), tới `admins`. */
  'product:updated': Product;
};

export type ServerEventName = keyof ServerEventPayloads;

export type ServerToClientEvents = {
  [K in ServerEventName]: (envelope: ServerEnvelope<ServerEventPayloads[K]>) => void;
};

/** Một sự kiện được phát lại qua `sync:since`; `event` cho biết gọi handler nào. */
export type SyncedEvent = {
  [K in ServerEventName]: { event: K; envelope: ServerEnvelope<ServerEventPayloads[K]> };
}[ServerEventName];

export type SyncSinceResult = { events: SyncedEvent[] } | { resync: true };

export type ClientToServerEvents = {
  'order:updateStatus': (payload: UpdateOrderStatusPayload, ack: AckCallback<Order>) => void;
  'chat:send': (payload: ChatSendPayload, ack: AckCallback<Message>) => void;
  'chat:typing': (payload: ChatTypingPayload) => void;
  'chat:read': (payload: ChatReadPayload) => void;
  'sync:since': (payload: SyncSincePayload, ack: AckCallback<SyncSinceResult>) => void;
};

/** Server chạy một instance nên chưa có sự kiện giữa các server. */
export type InterServerEvents = Record<never, never>;

/** Dữ liệu gắn vào `socket.data` sau khi xác thực ở handshake. */
export type SocketData = { user: AuthUser };
