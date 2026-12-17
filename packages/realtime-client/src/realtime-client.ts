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
type AckFailure = Extract<AckResult<never>, { ok: false }>;

/** Backoff mặc định: 1 s, nhân đôi mỗi lần, tối đa 30 s, jitter ±50 % (SPEC "Rớt mạng"). */
const DEFAULT_RECONNECTION = { delayMs: 1000, maxDelayMs: 30_000, randomization: 0.5 } as const;

/** Lỗi đường truyền do chính client tạo ra; server không bao giờ trả mã này (D-050). */
function unavailable(message: 'NOT_CONNECTED' | 'ACK_TIMEOUT'): AckFailure {
  return { ok: false, error: { code: 'UNAVAILABLE', message } };
}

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
  private readonly ackTimeoutMs: number;
  private readonly statusListeners = new Set<StatusListener>();
  private currentStatus: ConnectionStatus = 'idle';
  private currentAttempt = 0;
  /**
   * Đã dùng lượt refresh kể từ lần kết nối thành công gần nhất chưa. Refresh xong mà handshake
   * vẫn `UNAUTHORIZED` ("lỗi lần 2 liên tiếp") thì bỏ cuộc thay vì refresh mãi (4b).
   */
  private refreshUsed = false;
  /**
   * Tăng mỗi lần disconnect() thủ công. Việc bất đồng bộ (refreshToken) ghi lại giá trị lúc bắt
   * đầu; xong mà giá trị đã khác nghĩa là người dùng đã ngắt trong lúc chờ → bỏ kết quả (10d).
   */
  private stopGeneration = 0;

  constructor(opts: RealtimeClientOptions, ioFactory: typeof io = io) {
    this.opts = opts;
    this.ackTimeoutMs = opts.ackTimeoutMs ?? LIMITS.ACK_TIMEOUT_MS;
    // `??` từng trường (không spread) để `{ delayMs: undefined }` vẫn dùng giá trị mặc định.
    const reconnection = opts.reconnection;
    this.socket = ioFactory(opts.url, {
      // Không tự kết nối khi tạo: app gọi connect() khi đã có token (StrictMode an toàn).
      autoConnect: false,
      transports: ['websocket'],
      // Mỗi client có Manager riêng, không dùng chung với client khác cùng URL.
      forceNew: true,
      reconnectionDelay: reconnection?.delayMs ?? DEFAULT_RECONNECTION.delayMs,
      reconnectionDelayMax: reconnection?.maxDelayMs ?? DEFAULT_RECONNECTION.maxDelayMs,
      // Jitter: nhiều client rớt cùng lúc sẽ không cùng dội lại server một lúc.
      randomizationFactor: reconnection?.randomization ?? DEFAULT_RECONNECTION.randomization,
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
    this.refreshUsed = false;
    this.setStatus('connecting');
    this.socket.connect();
  }

  disconnect(): void {
    // Vô hiệu hoá mọi refresh đang chờ: khi nó xong sẽ thấy thế hệ đã đổi và không kết nối lại.
    this.stopGeneration += 1;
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

  /**
   * Sự kiện không ack (`chat:typing`, `chat:read`). Giữ hành vi mặc định của Socket.IO: lúc mất
   * kết nối thì buffer rồi gửi bù khi nối lại. Task chỉ cấm xếp hàng với `emitWithAck` (D-050).
   */
  emit<E extends NoAckEvents>(event: E, payload: EmitPayload<E>): void {
    const name: string = event;
    this.socket.emit(name, payload);
  }

  /**
   * Gửi sự kiện có ack. LUÔN resolve, không bao giờ reject (D-050): caller xử lý mọi kết quả qua
   * một nhánh `ok`, lỗi đường truyền dùng mã `UNAVAILABLE` để UI biết là thử lại được.
   */
  emitWithAck<E extends AckEvents>(
    event: E,
    payload: EmitPayload<E>,
  ): Promise<AckResult<AckData<E>>> {
    // Không kết nối → trả lỗi ngay, KHÔNG để Socket.IO buffer rồi gửi bù khi nối lại (test 7):
    // caller đã nhận lỗi và có thể đã thử lại, gửi bù sẽ thành gửi 2 lần.
    if (!this.socket.connected) return Promise.resolve(unavailable('NOT_CONNECTED'));

    const name: string = event;
    return new Promise((resolve) => {
      // Ack timeout: `timeout(ms)` của Socket.IO gọi callback với `err` nếu hết giờ mà server
      // chưa ack. Socket mất kết nối khi đang chờ cũng ra `err` ("socket has been
      // disconnected"); khi đó cũng không biết server đã xử lý chưa, nên dùng chung ACK_TIMEOUT.
      this.socket
        .timeout(this.ackTimeoutMs)
        .emit(name, payload, (err: Error | null, res: AckResult<AckData<E>>) => {
          // Ack của server (kể cả `ok: false`) được trả nguyên.
          resolve(err ? unavailable('ACK_TIMEOUT') : res);
        });
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Sự kiện Socket.IO
  // ---------------------------------------------------------------------------------------------

  private listenToSocket(): void {
    this.socket.on('connect', () => {
      // Kết nối thành công: chuỗi lỗi auth liên tiếp kết thúc, lần lỗi sau lại được refresh.
      this.refreshUsed = false;
      this.setStatus('connected');
    });
    this.socket.on('connect_error', (err) => {
      this.handleConnectError(err);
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

    // `io server disconnect`: server chủ động ngắt, ở ShopPulse là lúc access token hết hạn
    // (D-030). Socket.IO KHÔNG tự kết nối lại với lý do này. Refresh TRƯỚC rồi mới kết nối lại,
    // để handshake kế tiếp mang token mới thay vì thử lại bằng token cũ (test 10).
    if (reason === 'io server disconnect') {
      this.setStatus('reconnecting');
      void this.refreshThenReconnect();
      return;
    }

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

  /**
   * Handshake thất bại. Lỗi do middleware server (`next(new Error(...))`) làm socket bị huỷ
   * (`socket.active === false`): Socket.IO KHÔNG tự thử lại, phải tự gọi `socket.connect()`.
   * Lỗi mạng thì `socket.active` vẫn `true` và Manager tự thử lại.
   */
  private handleConnectError(err: Error): void {
    if (this.isStoppedByUser()) return;

    if (err.message === 'UNAUTHORIZED') {
      // Token hết hạn/không hợp lệ. Chỉ refresh MỘT lần; đã refresh mà vẫn bị từ chối thì
      // refresh nữa cũng vô ích → báo app đăng xuất.
      if (this.refreshUsed) {
        this.failAuth();
        return;
      }
      void this.refreshThenReconnect();
      return;
    }

    // Lỗi mạng: Manager tự thử lại, `reconnect_attempt` sẽ cập nhật status/attempt.
    if (this.socket.active) return;

    // Server từ chối vì lý do khác (không phải auth): không có cách tự khôi phục.
    this.setStatus('offline');
  }

  /**
   * Refresh token rồi kết nối lại; `auth` là hàm nên handshake mới tự đọc token mới.
   * Không reject: refresh ném lỗi được coi như trả `false`.
   */
  private async refreshThenReconnect(): Promise<void> {
    this.refreshUsed = true;
    const generation = this.stopGeneration;
    let refreshed: boolean;
    try {
      refreshed = await this.opts.refreshToken();
    } catch {
      refreshed = false;
    }

    // Race (10d): disconnect() được gọi trong lúc refresh đang chờ. Người dùng đã muốn dừng, nên
    // dù refresh trả `true` cũng không được kết nối lại hay báo lỗi auth; giữ nguyên `idle`.
    if (generation !== this.stopGeneration) return;

    if (refreshed) {
      this.socket.connect();
    } else {
      this.failAuth();
    }
  }

  /** Refresh thất bại: dừng hẳn (`offline`) rồi để app đăng xuất. */
  private failAuth(): void {
    this.setStatus('offline');
    this.opts.onAuthFailed();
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
