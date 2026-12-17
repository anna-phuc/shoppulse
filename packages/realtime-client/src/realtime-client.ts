import { LIMITS, type AckResult, type ServerToClientEvents } from '@shoppulse/shared-types';
import { io, type Socket } from 'socket.io-client';

import type {
  AckData,
  AckEvents,
  ConnectionStatus,
  EmitPayload,
  NoAckEvents,
  RealtimeClientOptions,
  ServerEventHandler,
} from './types';

type StatusListener = (status: ConnectionStatus, attempt: number) => void;

/** Backoff mặc định: 1 s, nhân đôi mỗi lần, tối đa 30 s, jitter ±50 % (SPEC "Rớt mạng"). */
const DEFAULT_RECONNECTION = { delayMs: 1000, maxDelayMs: 30_000, randomization: 0.5 } as const;

/**
 * Lõi kết nối realtime, thuần TypeScript (D-105). Admin bọc bằng Redux middleware, Customer bọc
 * bằng Context.
 *
 * Một `RealtimeClient` giữ đúng MỘT socket Socket.IO suốt đời, tạo ở constructor với
 * `autoConnect: false`. Dùng lại socket qua mọi lần (re)connect nên handler đăng ký bằng `on()`
 * chỉ gắn một lần và sống qua mọi lần kết nối lại.
 *
 * Không chạm `window` ở cấp module để import được khi render phía server (SSR).
 */
export class RealtimeClient {
  private readonly opts: RealtimeClientOptions;
  private readonly socket: Socket;
  private readonly statusListeners = new Set<StatusListener>();
  private currentStatus: ConnectionStatus = 'idle';
  private currentAttempt = 0;

  constructor(opts: RealtimeClientOptions, ioFactory: typeof io = io) {
    this.opts = opts;
    const reconnection = { ...DEFAULT_RECONNECTION, ...opts.reconnection };
    this.socket = ioFactory(opts.url, {
      // Không tự kết nối khi tạo: app gọi connect() khi đã có token (StrictMode an toàn).
      autoConnect: false,
      transports: ['websocket'],
      // Mỗi client có Manager riêng, không dùng chung với client khác cùng URL.
      forceNew: true,
      reconnectionDelay: reconnection.delayMs,
      reconnectionDelayMax: reconnection.maxDelayMs,
      // Jitter: nhiều client rớt cùng lúc sẽ không cùng dội lại server một lúc.
      randomizationFactor: reconnection.randomization,
      // `auth` là HÀM: Socket.IO gọi nó ở MỖI handshake, nên lần kết nối lại nào cũng gửi token
      // mới nhất. Nếu truyền object, token bị chụp cố định lúc tạo socket.
      auth: (cb) => {
        cb({ token: this.opts.getToken() });
      },
    });
    this.listenToSocket();
  }

  get status(): ConnectionStatus {
    return this.currentStatus;
  }

  /** Số lần thử lại hiện tại, 0 khi `connected`. */
  get attempt(): number {
    return this.currentAttempt;
  }

  connect(): void {
    // Đang kết nối, đã kết nối, hoặc đang thử lại: không mở thêm handshake (E2).
    if (
      this.currentStatus === 'connecting' ||
      this.currentStatus === 'connected' ||
      this.currentStatus === 'reconnecting'
    ) {
      return;
    }
    this.setStatus('connecting');
    this.socket.connect();
  }

  disconnect(): void {
    // Đặt `idle` TRƯỚC khi ngắt: sự kiện `disconnect` bắn đồng bộ trong `socket.disconnect()`,
    // handler thấy `idle` sẽ biết đây là ngắt thủ công và bỏ qua.
    this.setStatus('idle');
    this.socket.disconnect();
  }

  /** Chỉ gọi khi status hoặc attempt đổi, không gọi lúc đăng ký (D-050). */
  onStatusChange(cb: (status: ConnectionStatus, attempt: number) => void): () => void {
    // Bọc lại để mỗi lần đăng ký là một phần tử riêng trong Set, kể cả khi cùng một `cb`.
    const listener: StatusListener = (status, attempt) => {
      cb(status, attempt);
    };
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /**
   * Gắn thẳng vào socket duy nhất, nên đăng ký trước connect() vẫn chạy và không bị gắn lại
   * khi kết nối lại (8c).
   */
  on<E extends keyof ServerToClientEvents>(event: E, handler: ServerEventHandler<E>): () => void {
    // Bọc lại để mỗi lần đăng ký là một listener riêng: hàm huỷ chỉ gỡ đúng lần đăng ký này,
    // gọi nhiều lần cũng không gỡ nhầm lần đăng ký khác của cùng `handler` (8b).
    const listener = (envelope: Parameters<ServerEventHandler<E>>[0]): void => {
      handler(envelope);
    };
    // Socket nội bộ không có kiểu sự kiện (`ioFactory` trả `Socket` mặc định), và TypeScript không
    // giải được kiểu điều kiện của Socket.IO với `E` còn generic. Kiểu đã được chữ ký công khai
    // kiểm tra, nên ở đây chỉ cần tên sự kiện dạng `string`.
    const name: string = event;
    this.socket.on(name, listener);
    return () => {
      this.socket.off(name, listener);
    };
  }

  emit<E extends NoAckEvents>(_event: E, _payload: EmitPayload<E>): void {
    throw new Error('TODO(T09 bước 4)');
  }

  emitWithAck<E extends AckEvents>(
    _event: E,
    _payload: EmitPayload<E>,
  ): Promise<AckResult<AckData<E>>> {
    void LIMITS;
    throw new Error('TODO(T09 bước 4)');
  }

  // ---------------------------------------------------------------------------------------------
  // Sự kiện Socket.IO
  // ---------------------------------------------------------------------------------------------

  private listenToSocket(): void {
    this.socket.on('connect', () => {
      this.setStatus('connected');
    });
    this.socket.on('disconnect', (reason) => {
      this.handleDisconnect(reason);
    });
    // `reconnect_attempt` là sự kiện của Manager (`socket.io`), không phải của Socket.
    this.socket.io.on('reconnect_attempt', (attempt) => {
      if (this.isStoppedByUser()) return;
      this.setStatus('reconnecting', attempt);
    });
  }

  /**
   * Phân loại lý do ngắt (Socket.DisconnectReason trong socket.io-client 4.8.4).
   * `socket.active` cho biết Socket.IO có tự kết nối lại hay không.
   */
  private handleDisconnect(reason: Socket.DisconnectReason): void {
    // `io client disconnect` do chính disconnect() gây ra: đã `idle`, không làm gì thêm.
    if (this.isStoppedByUser()) return;

    // `transport close` (server tắt, mạng đứt), `transport error`, `ping timeout`, `parse error`:
    // Socket.IO tự reconnect theo backoff. Báo `reconnecting` ngay; `attempt` sẽ tăng theo
    // `reconnect_attempt` của Manager.
    if (this.socket.active) {
      this.setStatus('reconnecting');
      return;
    }

    // Socket.IO không tự thử lại và ta cũng không có cách khôi phục: dừng hẳn.
    this.setStatus('offline');
  }

  /** `idle` chỉ có trước connect() đầu tiên hoặc sau disconnect() thủ công. */
  private isStoppedByUser(): boolean {
    return this.currentStatus === 'idle';
  }

  /** Cập nhật trạng thái; chỉ báo cho listener khi status hoặc attempt thật sự đổi. */
  private setStatus(status: ConnectionStatus, attempt = 0): void {
    if (status === this.currentStatus && attempt === this.currentAttempt) return;
    this.currentStatus = status;
    this.currentAttempt = attempt;
    // Duyệt trên bản sao: listener có thể tự huỷ đăng ký ngay trong lúc được gọi.
    for (const listener of [...this.statusListeners]) listener(status, attempt);
  }
}
