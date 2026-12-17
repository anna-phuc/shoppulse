import type {
  AckCallback,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@shoppulse/shared-types';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface RealtimeClientOptions {
  url: string;
  /** Lấy token MỚI NHẤT mỗi lần (re)connect. */
  getToken: () => string | null;
  /** App tự gọi `/auth/refresh`; `true` = đã có token mới. */
  refreshToken: () => Promise<boolean>;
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
