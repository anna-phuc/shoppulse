/** Giới hạn và thông số dùng chung giữa server và client. */
export const LIMITS = {
  /** Số ký tự tối đa của một tin nhắn (sau khi trim). */
  CHAT_MAX_LENGTH: 1000,
  /** Cửa sổ gom sự kiện realtime trước khi cập nhật UI. */
  BATCH_WINDOW_MS: 250,
  /** Sau khoảng này không nhận `chat:typing` thì coi như đã ngừng gõ. */
  TYPING_TIMEOUT_MS: 3000,
  /** Kích thước ring buffer sự kiện phía server, dùng cho `sync:since`. */
  SEQ_BUFFER_SIZE: 1000,
  /** Tối đa `max` lần `chat:send` trong `windowMs` cho mỗi socket. */
  CHAT_RATE_LIMIT: { max: 10, windowMs: 10_000 },
  /** Thời gian chờ ack của sự kiện client → server. */
  ACK_TIMEOUT_MS: 5000,
  /** Access token: 15 phút. */
  ACCESS_TOKEN_TTL_SEC: 900,
  /** Refresh token: 7 ngày. */
  REFRESH_TOKEN_TTL_SEC: 604_800,
} as const;

/** Tên room Socket.IO. Dùng hàm để không ai tự ghép chuỗi sai định dạng. */
export const ROOMS = {
  admins: 'admins',
  /** Mọi socket khách hàng; nhận `presence:admins` (T05). */
  customers: 'customers',
  customer: (customerId: string): string => `customer:${customerId}`,
  conversation: (conversationId: string): string => `conversation:${conversationId}`,
} as const;
