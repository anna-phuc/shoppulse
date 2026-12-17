import type {
  AckCallback,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@shoppulse/shared-types';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';

/**
 * Kết quả `refreshToken()`: `true` = có token mới; `false` = phiên hết (→ `onAuthFailed()`);
 * `'unavailable'` = không có câu trả lời dùng được (lỗi mạng, 5xx; D-045) → `offline`, không
 * `onAuthFailed()`, không cộng bộ đếm lỗi auth; `online` hoặc `connect()` thử lại (D-051 mục 6).
 */
export type RefreshResult = boolean | 'unavailable';

export interface RealtimeClientOptions {
  url: string;
  /** Lấy token MỚI NHẤT mỗi lần (re)connect. */
  getToken: () => string | null;
  /** App tự gọi `/auth/refresh`; xem `RefreshResult`. */
  refreshToken: () => Promise<RefreshResult>;
  /** Refresh thất bại → app đăng xuất. */
  onAuthFailed: () => void;
  /** Mặc định 1 000 ms → tối đa 30 000 ms, randomization 0.5. */
  reconnection?: { delayMs?: number; maxDelayMs?: number; randomization?: number };
  /** Mặc định `LIMITS.ACK_TIMEOUT_MS`. */
  ackTimeoutMs?: number;
  /**
   * Kết nối giữ được ít nhất chừng này ms mới được coi là ổn định: khi đó bộ đếm lỗi auth liên
   * tiếp về 0 (D-051). Mặc định 5 000 ms.
   */
  stableConnectionMs?: number;
  /** Nhận lỗi do listener của `onStatusChange` ném ra; lỗi không lan ra lời gọi của client. */
  onListenerError?: (error: unknown) => void;
  /** Cửa sổ gom sự kiện (T10). Mặc định `LIMITS.BATCH_WINDOW_MS`; `0` = xả từng sự kiện ngay. */
  batchWindowMs?: number;
  /** Bật `simulateOffline()` kể cả khi `NODE_ENV === 'production'` (bản demo, T10). */
  enableDemoTools?: boolean;
}

type ClientEvents = ClientToServerEvents;

/** Sự kiện client → server có ack (tham số thứ hai là callback). */
export type AckEvents = {
  [K in keyof ClientEvents]: Parameters<ClientEvents[K]>['length'] extends 2 ? K : never;
}[keyof ClientEvents];

/** Sự kiện client → server không có ack. */
export type NoAckEvents = Exclude<keyof ClientEvents, AckEvents>;

/** Payload client gửi kèm sự kiện `E`. */
export type EmitPayload<E extends keyof ClientEvents> = Parameters<ClientEvents[E]>[0];

/** Kiểu `data` trong `AckResult` của sự kiện có ack `E`. */
export type AckData<E extends AckEvents> =
  Parameters<ClientEvents[E]>[1] extends AckCallback<infer T> ? T : never;

/** Handler cho sự kiện server → client `E`, nhận `ServerEnvelope<payload>`. */
export type ServerEventHandler<E extends keyof ServerToClientEvents> = ServerToClientEvents[E];
