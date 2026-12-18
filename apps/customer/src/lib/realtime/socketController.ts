import type {
  AckData,
  AckEvents,
  ConnectionStatus,
  EmitPayload,
  NoAckEvents,
  ServerEventHandler,
} from '@shoppulse/realtime-client';
import type { AckResult, ServerEventName } from '@shoppulse/shared-types';

import type { RealtimeClientLike } from './createRealtimeClient';

/** Sự kiện có ack mà app được gửi (`sync:since` do client tự lo). */
export type AppAckEvent = Exclude<AckEvents, 'sync:since'>;

/** Value của `SocketContext`: các hàm uỷ quyền tới client, tạo một lần. */
export type SocketApi = {
  /** Gửi sự kiện không ack; chưa kết nối thì bỏ (D-050). */
  emit<E extends NoAckEvents>(event: E, payload: EmitPayload<E>): void;
  /** Luôn resolve; chưa có kết nối → `UNAVAILABLE` / `NOT_CONNECTED` (D-050). */
  emitWithAck<E extends AppAckEvent>(
    event: E,
    payload: EmitPayload<E>,
  ): Promise<AckResult<AckData<E>>>;
  /** Nghe sự kiện server → client; trả hàm huỷ. Sống qua mọi lần kết nối lại. */
  subscribe<E extends ServerEventName>(event: E, handler: ServerEventHandler<E>): () => void;
  /** `sync:since` không lấp được khoảng trống → tải lại dữ liệu từ REST; trả hàm huỷ. */
  subscribeResync(cb: () => void): () => void;
  /**
   * Socket vừa chuyển sang `connected` từ trạng thái khác (lần nối đầu, sau `offline`/`reconnecting`); trả hàm
   * huỷ. Cho hook tải lại phần lỗi lần đầu (D-123) mà không đọc `ConnectionStatusContext` (D-117).
   */
  subscribeReconnect(cb: () => void): () => void;
};

export type ConnectionState = { status: ConnectionStatus; attempt: number };

const NOT_CONNECTED = {
  ok: false,
  error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' },
} as const;

/**
 * Giữ **một** `RealtimeClient` cho cả đời `SocketProvider` (D-117), tạo lười lần đầu cần tới (trong
 * effect hoặc callback, không trong render).
 *
 * `start()`/`stop()` gắn với effect "đã đăng nhập". StrictMode chạy effect mount → cleanup → mount
 * đồng bộ trong cùng một commit; `stop()` chỉ **hẹn** `disconnect()` ở microtask, `start()` ngay sau
 * đó huỷ hẹn và không gọi `connect()` lần nữa. Kết quả: đúng một `connect()`, không mở rồi đóng một
 * handshake thừa. Đăng xuất và unmount không có `start()` theo sau nên microtask ngắt kết nối thật.
 */
export class SocketController {
  private client: RealtimeClientLike | null = null;
  private pendingStop: { cancelled: boolean } | null = null;
  readonly api: SocketApi;

  constructor(private readonly createClient: () => RealtimeClientLike) {
    this.api = {
      emit: (event, payload) => {
        this.client?.emit(event, payload);
      },
      emitWithAck: (event, payload) =>
        this.client ? this.client.emitWithAck(event, payload) : Promise.resolve(NOT_CONNECTED),
      subscribe: (event, handler) => this.getClient().on(event, handler),
      subscribeResync: (cb) => this.getClient().onResyncRequired(cb),
      subscribeReconnect: (cb) => {
        // `onStatusChange` báo cả khi chỉ `attempt` đổi và không báo lúc đăng ký: tự nhớ trạng thái trước.
        let previous: ConnectionStatus | null = null;
        return this.getClient().onStatusChange((status) => {
          const was = previous;
          previous = status;
          if (status === 'connected' && was !== 'connected') cb();
        });
      },
    };
  }

  getClient(): RealtimeClientLike {
    this.client ??= this.createClient();
    return this.client;
  }

  start(): void {
    if (this.pendingStop) {
      // Effect chạy lại ngay sau cleanup (StrictMode): kết nối vẫn còn, giữ nguyên.
      this.pendingStop.cancelled = true;
      this.pendingStop = null;
      return;
    }
    this.getClient().connect();
  }

  stop(): void {
    const pending = { cancelled: false };
    this.pendingStop = pending;
    queueMicrotask(() => {
      if (pending.cancelled) return;
      this.pendingStop = null;
      this.client?.disconnect();
    });
  }
}
