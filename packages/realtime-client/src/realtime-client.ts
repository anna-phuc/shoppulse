import {
  LIMITS,
  type AckResult,
  type ErrorCode,
  type ServerEnvelope,
  type ServerEventName,
  type ServerEventPayloads,
  type ServerToClientEvents,
  type SyncedEvent,
} from '@shoppulse/shared-types';
import { io, type Socket } from 'socket.io-client';

import { createBatcher, type Batcher } from './batcher';
import type {
  AckData,
  AckEvents,
  ConnectionStatus,
  EmitPayload,
  NoAckEvents,
  RealtimeClientOptions,
  RefreshResult,
  ServerEventHandler,
} from './types';

type StatusListener = (status: ConnectionStatus, attempt: number) => void;
type AckFailure = Extract<AckResult<never>, { ok: false }>;

/** Backoff mặc định: 1 s, nhân đôi mỗi lần, tối đa 30 s, jitter ±50 % (SPEC "Rớt mạng"). */
const DEFAULT_RECONNECTION = { delayMs: 1000, maxDelayMs: 30_000, randomization: 0.5 } as const;

/** Kết nối giữ được chừng này ms thì coi là ổn định, bộ đếm lỗi auth về 0 (D-051). */
const DEFAULT_STABLE_CONNECTION_MS = 5000;

/** Số lần cần refresh liên tiếp thì bỏ cuộc: lần thứ 2 nghĩa là refresh không giúp được (D-051). */
const MAX_CONSECUTIVE_AUTH_FAILURES = 2;

/**
 * Message của `connect_error` khi server từ chối token ở handshake (apps/server, D-030).
 * `satisfies ErrorCode`: đổi/xoá mã này trong shared-types thì chỗ này báo lỗi biên dịch.
 */
const UNAUTHORIZED = 'UNAUTHORIZED' satisfies ErrorCode;

/** Tab ẩn HƠN chừng này ms rồi hiện lại (và đang `connected`) → `sync:since` (D-052). */
const VISIBILITY_SYNC_AFTER_MS = 30_000;

/** Một lần đăng ký `on()`; object riêng để cùng `handler` đăng ký 2 lần là 2 phần tử (8b). */
type Registration<K extends ServerEventName> = { readonly handler: ServerToClientEvents[K] };
type HandlerRegistry = { readonly [K in ServerEventName]: Set<Registration<K>> };

/**
 * Registry rỗng, đủ mọi sự kiện server → client. Đây cũng là danh sách sự kiện client nghe trên
 * socket: kiểu `HandlerRegistry` bắt buộc đủ khoá và không thừa khoá, nên thêm sự kiện vào
 * shared-types mà quên ở đây (hoặc gõ sai tên) thì lỗi biên dịch.
 */
function createHandlerRegistry(): HandlerRegistry {
  return {
    'order:created': new Set(),
    'order:updated': new Set(),
    'kpi:tick': new Set(),
    'inventory:low': new Set(),
    'chat:message': new Set(),
    'chat:typing': new Set(),
    'chat:read': new Set(),
    'presence:admins': new Set(),
    'simulator:mode': new Set(),
    'product:updated': new Set(),
  };
}

/** Phần tối thiểu của `window`/`document` client dùng (tsconfig không có lib DOM). */
type BrowserTargets = { window: EventTarget; document: EventTarget };

/** `window`/`document` nếu đang chạy trong trình duyệt; đọc lúc chạy, không ở cấp module. */
function browserTargets(): BrowserTargets | null {
  // Qua biến kiểu `object` để `in` thu hẹp được (kiểu `typeof globalThis` thì không).
  const scope: object = globalThis;
  // Môi trường lạ có `window` nhưng không có `EventTarget`: `instanceof` bên dưới sẽ ném lỗi.
  if (typeof EventTarget === 'undefined') return null;
  if (!('window' in scope) || !('document' in scope)) return null;
  const win = scope.window;
  const doc = scope.document;
  if (!(win instanceof EventTarget) || !(doc instanceof EventTarget)) return null;
  return { window: win, document: doc };
}

function isHidden(doc: EventTarget): boolean {
  return 'visibilityState' in doc && doc.visibilityState === 'hidden';
}

/**
 * `simulateOffline()` bật theo môi trường khi `NODE_ENV !== 'production'`. Đọc lúc gọi, không ở
 * cấp module. Bundler thay `process.env.NODE_ENV` bằng chuỗi; không có `process` mà cũng không
 * được thay thì không biết môi trường → coi như production (tắt), bản demo dùng `enableDemoTools`.
 */
function demoToolsAllowedByEnv(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
}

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
  /**
   * Socket KHÔNG có kiểu sự kiện: `typeof io` trả `Socket<DefaultEventsMap>`. Dùng socket có kiểu
   * cũng không giúp được nhiều: on/off/emit/timeout().emit vẫn lỗi TS2345 khi `E` còn generic.
   * Vì vậy an toàn kiểu chỉ đến từ chữ ký công khai (kiểm bằng types.test-d.ts); dữ liệu server
   * gửi về KHÔNG được kiểm lúc chạy.
   */
  private readonly socket: Socket;
  private readonly ackTimeoutMs: number;
  private readonly stableConnectionMs: number;
  private readonly statusListeners = new Set<StatusListener>();
  private readonly onListenerError: (error: unknown) => void;
  /** Các lần đổi status chưa báo xong cho listener (xem setStatus). */
  private readonly pendingStatusChanges: Array<[ConnectionStatus, number]> = [];
  private notifyingStatus = false;
  private currentStatus: ConnectionStatus = 'idle';
  private currentAttempt = 0;
  /**
   * Bộ đếm lỗi auth liên tiếp (D-051 mục 2): đếm LƯỢT refresh, không đếm từng lời từ chối. +1 mỗi
   * lần BẮT ĐẦU một lượt refresh mới (do handshake `UNAUTHORIZED` hoặc `io server disconnect`);
   * lời từ chối dùng chung lượt đang chờ hoặc thuộc handshake token cũ thì không cộng (mục 5).
   * Chạm MAX_CONSECUTIVE_AUTH_FAILURES → onAuthFailed(), `offline`.
   * Về 0 trong đúng 3 trường hợp (D-051 mục 3):
   *   1. kết nối giữ ổn định ít nhất `stableConnectionMs` (hẹn giờ `stableTimer`);
   *   2. gặp `connect_error` không phải `UNAUTHORIZED` (lỗi mạng: lần trước không phải lỗi auth);
   *   3. người dùng gọi connect() khi đang `idle` hoặc `offline`.
   * KHÔNG về 0 chỉ vì `connect` thành công: server có thể nhận kết nối rồi ngắt ngay, đặt lại ở
   * đó sẽ thành vòng refresh vô hạn ("bão refresh", R1).
   */
  private consecutiveAuthFailures = 0;
  /** Hẹn giờ "kết nối ổn định"; huỷ khi mất kết nối và khi dừng hẳn (D-051 mục 4). */
  private stableTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Promise refresh đang chờ (D-051 mục 1). Mọi yêu cầu refresh trong lúc chờ dùng lại promise
   * này, nên `refreshToken()` không bao giờ chạy chồng nhau (R3a), không cần trông vào mutex của
   * app (D-104).
   */
  private refreshInFlight: Promise<RefreshResult> | null = null;
  /** Số lần refresh thành công (trả `true`) từ khi tạo client. */
  private refreshEpoch = 0;
  /** `refreshEpoch` lúc handshake gần nhất đọc token (trong hàm `auth`). */
  private handshakeEpoch = 0;
  /**
   * Tăng mỗi lần client dừng hẳn (stop(), gọi từ disconnect() hoặc failAuth()). Mỗi yêu cầu
   * refresh ghi lại giá trị lúc yêu cầu; refresh xong mà giá trị đã khác thì yêu cầu đó lỗi thời
   * → bỏ qua (10d).
   */
  private stopGeneration = 0;

  // ---------------------------------------------------------------------------------------------
  // T10: một đường nhận tin (D-052), sync:since, online/offline, simulateOffline
  // ---------------------------------------------------------------------------------------------

  /** Handler `on()` theo tên sự kiện; mỗi lần đăng ký là một phần tử riêng (8b). */
  private readonly handlers: HandlerRegistry = createHandlerRegistry();
  private readonly batchListeners = new Set<(events: SyncedEvent[]) => void>();
  private readonly resyncListeners = new Set<() => void>();
  private readonly batcher: Batcher<SyncedEvent>;
  /** Seq lớn nhất đã đưa vào batcher (D-052). Về 0 ở mọi đường dừng. */
  private lastSeqValue = 0;
  /** Phiên này đã từng `connected`: lần `connect` sau là kết nối lại → `sync:since`. */
  private hasConnected = false;
  /** `sync:since` đang chờ kết quả: tin mới bị giữ trong `held`, không vào batcher. */
  private syncPending = false;
  /** Tin tới trong lúc sync chờ; gộp với kết quả sync rồi mới vào batcher. */
  private held: SyncedEvent[] = [];
  /**
   * Định danh lần sync mới nhất; kết quả của lần cũ hơn (hoặc trước khi dừng) bị bỏ. LỚP PHÒNG THỦ:
   * với các luồng hiện có, một sync chỉ thành lỗi thời sau khi socket ngắt (stop() ngắt socket; sync
   * mới chỉ bắt đầu khi lần trước đã xong hoặc sau một lần nối lại), và khi ngắt Socket.IO trả lỗi cho
   * ack đang chờ, nên nhánh `connectionGeneration` bên dưới đã chặn trước. Giữ lại để một luồng mới
   * (ví dụ sync thêm khi vẫn nối) không âm thầm giao kết quả cũ.
   */
  private syncId = 0;
  /** Tăng mỗi lần socket ngắt: phân biệt "ack sync hết giờ" với "mất kết nối giữa chừng". */
  private connectionGeneration = 0;
  /** Hẹn giờ kết nối lại của `simulateOffline()`. */
  private simulateTimer: ReturnType<typeof setTimeout> | null = null;
  /** Trình duyệt đang báo `offline` (sự kiện cuối cùng nhận được là `offline`). */
  private browserOffline = false;
  /**
   * `offline` vì trình duyệt mất mạng hoặc refresh `'unavailable'`: sự kiện `online` kết nối lại.
   * Không đặt khi `offline` vì `onAuthFailed()` hay vì server từ chối handshake (O3, D-052).
   */
  private resumeOnOnline = false;
  /** `Date.now()` lúc tab bị ẩn; `null` khi đang hiện. */
  private hiddenAt: number | null = null;
  /** Đích đã gắn listener trình duyệt; `null` khi chưa gắn (ngoài trình duyệt hoặc đã dừng). */
  private browser: BrowserTargets | null = null;

  constructor(opts: RealtimeClientOptions, ioFactory: typeof io = io) {
    this.opts = opts;
    this.ackTimeoutMs = opts.ackTimeoutMs ?? LIMITS.ACK_TIMEOUT_MS;
    this.stableConnectionMs = opts.stableConnectionMs ?? DEFAULT_STABLE_CONNECTION_MS;
    this.onListenerError =
      opts.onListenerError ??
      ((error) => {
        console.error(error);
      });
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
        this.handshakeEpoch = this.refreshEpoch;
        cb({ token: this.opts.getToken() });
      },
    });
    this.batcher = createBatcher<SyncedEvent>({
      windowMs: opts.batchWindowMs ?? LIMITS.BATCH_WINDOW_MS,
      flush: (events) => {
        this.deliver(events);
      },
      // Chat cần hiện ngay; gom chỉ dành cho sự kiện dồn dập (SPEC "Sự kiện dồn dập").
      immediate: (item) => item.event.startsWith('chat:'),
    });
    this.listenToSocket();
  }

  /** Seq lớn nhất đã đưa vào batcher; 0 lúc tạo và sau mọi đường dừng (D-052). */
  get lastSeq(): number {
    return this.lastSeqValue;
  }

  get status(): ConnectionStatus {
    return this.currentStatus;
  }

  /** Số lần thử lại hiện tại, 0 khi `connected`. */
  get attempt(): number {
    return this.currentAttempt;
  }

  connect(): void {
    // Đang kết nối, đã kết nối, hoặc đang thử lại: không mở thêm handshake (E2, R12). Khi socket
    // đang mở hay Manager đang tự thử lại, Socket.IO tự chặn handshake thứ hai; nhưng lúc chờ
    // refresh (sau `UNAUTHORIZED` hoặc `io server disconnect`) socket đã bị huỷ, gọi
    // `socket.connect()` sẽ handshake ngay bằng token cũ. Kiểm tra này chặn đúng trường hợp đó.
    if (
      this.currentStatus === 'connecting' ||
      this.currentStatus === 'connected' ||
      this.currentStatus === 'reconnecting'
    ) {
      return;
    }
    // Tới đây chỉ khi đang `idle`/`offline`: người dùng chủ động thử lại → bộ đếm về 0 (D-051
    // mục 3, ý 3), ví dụ đăng nhập lại sau onAuthFailed (R13).
    this.consecutiveAuthFailures = 0;
    // Người dùng tự thử lại: `online` sau đó không cần (và không được) mở thêm handshake.
    this.resumeOnOnline = false;
    this.listenToBrowser();
    // Mở handshake TRƯỚC, báo `connecting` SAU (R15): listener gọi disconnect() khi thấy
    // `connecting` thì đóng đúng socket vừa mở, không còn bước nào chạy sau đó mở lại.
    this.socket.connect();
    this.setStatus('connecting');
  }

  disconnect(): void {
    // Ngắt socket và dừng client TRƯỚC, đổi status SAU. Báo `idle` là gọi code của app (listener);
    // làm việc đó sau cùng để dù listener ném lỗi (R6) hay gọi connect() ngay khi thấy `idle` (R7),
    // socket cũ đã thật sự đóng và connect() mở được kết nối mới.
    //
    // socket.disconnect() chạy trước stop(): `_clearAcks()` của Socket.IO bỏ qua ack của tin còn
    // trong `sendBuffer`, nên lời gọi emitWithAck có tin bị xoá vẫn resolve ACK_TIMEOUT khi hết
    // giờ như D-050 mô tả. Xoá buffer trước thì chúng resolve ngay lúc ngắt.
    this.socket.disconnect();
    this.stop();
    this.setStatus('idle');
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
   * Đăng ký vào registry của client, KHÔNG gắn vào socket: mọi tin đi một đường (D-052) nhận →
   * bỏ trùng theo `seq` → giữ lại nếu sync đang chờ → batcher → handler. Vì vậy handler bị trễ
   * tối đa một cửa sổ batch (`chat:*` xả ngay). Đăng ký trước connect() vẫn chạy và sống qua mọi
   * lần kết nối lại (8c). Lỗi của handler tới `onListenerError`, handler khác vẫn được gọi.
   */
  on<E extends ServerEventName>(event: E, handler: ServerEventHandler<E>): () => void {
    // Bọc trong object để mỗi lần đăng ký là một phần tử riêng: hàm huỷ chỉ gỡ đúng lần đăng ký
    // này, gọi nhiều lần cũng không gỡ nhầm lần đăng ký khác của cùng `handler` (8b).
    const registration: Registration<E> = { handler };
    const registrations = this.handlers[event];
    registrations.add(registration);
    return () => {
      registrations.delete(registration);
    };
  }

  /**
   * Nhận cả lô mỗi lần batcher xả, SAU khi handler `on()` của các tin trong lô đã chạy; cùng thứ
   * tự với `on()`. Admin dùng `onBatch` (một lần dispatch mỗi lô), Customer dùng `on`.
   */
  onBatch(cb: (events: SyncedEvent[]) => void): () => void {
    const listener = (events: SyncedEvent[]): void => {
      cb(events);
    };
    this.batchListeners.add(listener);
    return () => {
      this.batchListeners.delete(listener);
    };
  }

  /**
   * `sync:since` không bù được (`resync: true`, ack lỗi, hoặc hết giờ ack khi vẫn kết nối): app
   * tải lại dữ liệu qua REST. Gọi TRƯỚC khi xả các tin giữ lại trong lúc sync chờ (Y4).
   */
  onResyncRequired(cb: () => void): () => void {
    const listener = (): void => {
      cb();
    };
    this.resyncListeners.add(listener);
    return () => {
      this.resyncListeners.delete(listener);
    };
  }

  /** Đổi cửa sổ batch lúc đang chạy (switch "Batch sự kiện", T16/T21); xả buffer hiện có trước. */
  setBatchWindow(ms: number): void {
    this.batcher.setWindowMs(ms);
  }

  /**
   * Giả lập mất mạng `ms` ms (nút demo T16): đóng socket, `reconnecting`, hết `ms` thì kết nối lại
   * và sync như một lần kết nối lại thật. Không phải đường dừng: giữ `lastSeq`, handler, bộ đếm.
   * Trả `false` và không làm gì khi bị tắt (`NODE_ENV === 'production'` mà không có
   * `enableDemoTools`) hoặc chưa `connected`.
   */
  simulateOffline(ms: number): boolean {
    if (this.opts.enableDemoTools !== true && !demoToolsAllowedByEnv()) return false;
    if (this.currentStatus !== 'connected') return false;
    // Đóng cùng socket (không qua disconnect()/stop()); sự kiện `io client disconnect` sinh ra
    // được handleDisconnect bỏ qua, status do chính ta đặt bên dưới.
    this.socket.disconnect();
    this.simulateTimer = setTimeout(() => {
      this.simulateTimer = null;
      // Kết nối trực tiếp, không qua connect(): không đặt bộ đếm lỗi auth về 0. `connect` của
      // socket sẽ gửi `sync:since` vì phiên này đã từng `connected`.
      this.socket.connect();
    }, ms);
    this.setStatus('reconnecting');
    return true;
  }

  /**
   * Sự kiện không ack (`chat:typing`, `chat:read`). Không kết nối thì BỎ tin (D-050): nếu để
   * Socket.IO buffer, tin cũ sẽ được gửi bù sau khi nối lại, kể cả khi nối lại bằng token của
   * người dùng khác (đăng xuất rồi người khác đăng nhập, X5).
   */
  emit<E extends NoAckEvents>(event: E, payload: EmitPayload<E>): void {
    if (!this.socket.connected) return;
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
          // Ack của server (kể cả `ok: false`) được trả nguyên. Kiểu `res` ở đây là TIN theo hợp
          // đồng ClientToServerEvents, không được kiểm lúc chạy (socket không có kiểu).
          resolve(err ? unavailable('ACK_TIMEOUT') : res);
        });
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Sự kiện Socket.IO
  // ---------------------------------------------------------------------------------------------

  private listenToSocket(): void {
    this.socket.on('connect', () => {
      this.startStableTimer();
      // Chỗ DUY NHẤT gửi `sync:since`. Mọi đường nối lại (Manager tự reconnect, refresh rồi
      // `socket.connect()`, `online`, `simulateOffline`) đều qua đây, và `connect` chỉ bắn khi
      // server đã nhận handshake, nên sync luôn đi trên kết nối dùng token mới (Y1, Y1b). Gửi
      // ĐỒNG BỘ, trước khi báo `connected`: tin server đẩy ngay sau handshake đã bị giữ lại.
      const reconnected = this.hasConnected;
      this.hasConnected = true;
      if (reconnected) this.startSync();
      this.setStatus('connected');
    });
    this.socket.on('connect_error', (err) => {
      this.handleConnectError(err);
    });
    this.socket.on('disconnect', (reason) => {
      this.connectionGeneration += 1;
      this.handleDisconnect(reason);
    });
    // Một listener socket cho mỗi sự kiện server → client, gắn một lần: mọi tin vào `receive()`.
    for (const name of Object.keys(this.handlers) as ServerEventName[]) {
      this.socket.on(name, (envelope: ServerEnvelope<ServerEventPayloads[typeof name]>) => {
        // Socket không có kiểu (xem khai báo `socket`), dữ liệu không được kiểm lúc chạy; TS
        // không tự ghép cặp `name`/`envelope` thành union `SyncedEvent` nên phải khẳng định kiểu.
        this.receive({ event: name, envelope } as SyncedEvent);
      });
    }
    // `reconnect_attempt` là sự kiện của Manager (`socket.io`), không phải của Socket.
    this.socket.io.on('reconnect_attempt', (attempt) => {
      // Phòng thủ: sau disconnect() Manager đã đóng nên bình thường không tới đây khi `idle`.
      if (this.isStoppedByUser()) return;
      this.setStatus('reconnecting', attempt);
    });
  }

  /**
   * Phân loại lý do ngắt (Socket.DisconnectReason trong socket.io-client 4.8.4).
   * `socket.active` cho biết Socket.IO có tự kết nối lại hay không.
   */
  private handleDisconnect(reason: Socket.DisconnectReason): void {
    // Mất kết nối trước khi kịp ổn định: không được đặt bộ đếm về 0 (D-051 mục 4).
    this.clearStableTimer();

    // `io client disconnect` chỉ đến từ `socket.disconnect()` trong disconnect() của ta (socket
    // không lộ ra ngoài). Sự kiện bắn đồng bộ, lúc status chưa kịp sang `idle`, nên xét theo lý do.
    if (reason === 'io client disconnect') return;

    // `io server disconnect`: server chủ động ngắt, ở ShopPulse là lúc access token hết hạn
    // (D-030). Socket.IO KHÔNG tự kết nối lại với lý do này. Refresh TRƯỚC rồi mới kết nối lại,
    // để handshake kế tiếp mang token mới thay vì thử lại bằng token cũ (test 10).
    if (reason === 'io server disconnect') {
      // Test 10 cần `refreshToken()` chạy lúc status đã là `reconnecting`, nên không đổi được thứ
      // tự. Listener có thể gọi disconnect() khi thấy `reconnecting` (R16): ghi lại thế hệ trước
      // khi báo, đã khác thì client đã dừng, không refresh.
      const generation = this.stopGeneration;
      this.setStatus('reconnecting');
      if (generation !== this.stopGeneration) return;
      this.requestRefresh();
      return;
    }

    // `transport close` (server tắt, mạng đứt), `transport error`, `ping timeout`, `parse error`:
    // Socket.IO tự reconnect theo backoff. Báo `reconnecting` ngay; `attempt` sẽ tăng theo
    // `reconnect_attempt` của Manager.
    if (this.socket.active) {
      this.setStatus('reconnecting');
      return;
    }

    // Phòng thủ: với socket.io-client 4.8.4, mọi lý do còn lại đều có `socket.active === true`
    // nên bình thường không tới đây. Nếu bản sau đổi hành vi, dừng hẳn thay vì kẹt ở `connected`.
    this.setStatus('offline');
  }

  /**
   * Handshake thất bại. Lỗi do middleware server (`next(new Error(...))`) làm socket bị huỷ
   * (`socket.active === false`): Socket.IO KHÔNG tự thử lại, phải tự gọi `socket.connect()`.
   * Lỗi mạng thì `socket.active` vẫn `true` và Manager tự thử lại.
   */
  private handleConnectError(err: Error): void {
    // Phòng thủ: sau disconnect() socket đã bị huỷ nên bình thường không còn `connect_error`.
    if (this.isStoppedByUser()) return;

    if (err.message === UNAUTHORIZED) {
      // Handshake này gửi đi TRƯỚC khi một lần refresh thành công kết thúc, tức là nó mang token
      // cũ. Refresh mà nó cần đã xong rồi: chỉ kết nối lại bằng token mới, không refresh thêm và
      // không tính là lỗi auth mới. D-051 mục 5b; khác mục 5a ở chỗ
      // `connect_error` tới SAU khi lượt refresh đã resolve, không còn lượt nào để dùng chung (R3b).
      if (this.handshakeEpoch < this.refreshEpoch) {
        this.socket.connect();
        return;
      }
      this.requestRefresh();
      return;
    }

    // Không phải lỗi auth → lần lỗi auth trước (nếu có) không liên quan tới lần sau: bộ đếm về 0
    // (D-051 mục 3, ý 2). Nhờ vậy rớt mạng lâu rồi token mới cũng hết hạn vẫn được refresh, không
    // bị logout oan (R4).
    this.consecutiveAuthFailures = 0;

    // Lỗi mạng: Manager tự thử lại, `reconnect_attempt` sẽ cập nhật status/attempt.
    if (this.socket.active) return;

    // Server từ chối vì lý do khác (không phải auth, ví dụ quá tải): `offline`, không tự thử lại;
    // app gọi connect() để thử lại (D-050, R11).
    this.setStatus('offline');
  }

  /**
   * Cần refresh token (handshake `UNAUTHORIZED` hoặc `io server disconnect`). Refresh xong thì
   * kết nối lại; `auth` là hàm nên handshake mới tự đọc token mới.
   */
  private requestRefresh(): void {
    if (this.refreshInFlight === null) {
      // BẮT ĐẦU lượt mới: chỉ ở đây bộ đếm mới cộng (D-051 mục 2). Lượt thứ 2 liên tiếp nghĩa là
      // lượt trước không giúp được, refresh nữa cũng vô ích (4b, R1) → báo app đăng xuất.
      this.consecutiveAuthFailures += 1;
      if (this.consecutiveAuthFailures >= MAX_CONSECUTIVE_AUTH_FAILURES) {
        this.failAuth();
        return;
      }
    }
    // Ngược lại là DÙNG CHUNG lượt đang chờ (D-051 mục 5a): không cộng bộ đếm, không chạm giới
    // hạn; vẫn chờ kết quả của lượt đó để kết nối lại (`true`) hoặc báo lỗi auth (`false`) (R3a).

    const generation = this.stopGeneration;
    void this.sharedRefresh().then((refreshed) => {
      // Yêu cầu này đã lỗi thời: client đã dừng (disconnect()/failAuth()) sau khi yêu cầu.
      //  - 10d: disconnect() trong lúc chờ, không có connect() theo sau → giữ `idle`, dù refresh
      //    trả `true` cũng không kết nối lại, không báo lỗi auth.
      //  - R3a/R3b: disconnect() rồi connect() trong lúc chờ. Yêu cầu CŨ bị bỏ ở đây, nhưng lần
      //    connect() mới bị `UNAUTHORIZED` đã gửi yêu cầu MỚI (thế hệ mới) dùng chung promise
      //    này; yêu cầu mới không lỗi thời nên chính nó kết nối lại bằng token mới.
      if (generation !== this.stopGeneration) return;
      if (refreshed === 'unavailable') {
        // D-051 mục 6: không có câu trả lời dùng được (lỗi mạng, 5xx). Không phải lỗi auth: không
        // onAuthFailed(), không stop() (giữ lastSeq, handler). Socket đã bị huỷ (`io server
        // disconnect` hoặc handshake bị từ chối) nên không có gì tự thử lại; `online` hoặc
        // connect() thử lại (U-a, U-b, U-c).
        this.resumeOnOnline = true;
        this.setStatus('offline');
        return;
      }
      if (refreshed) {
        // Trình duyệt đang offline: handshake lúc này chắc chắn lỗi mạng. Chờ `online` (O2).
        if (this.browserOffline) {
          this.resumeOnOnline = true;
          this.setStatus('offline');
          return;
        }
        this.socket.connect();
      } else {
        this.failAuth();
      }
    });
  }

  /**
   * Promise refresh dùng chung (D-051 mục 1): đang có refresh chờ thì trả lại chính promise đó.
   * Không reject: `refreshToken()` ném lỗi được coi như trả `false`.
   */
  private sharedRefresh(): Promise<RefreshResult> {
    if (this.refreshInFlight === null) {
      this.refreshInFlight = this.callRefreshToken()
        .then((refreshed) => {
          if (refreshed === true) {
            this.refreshEpoch += 1;
          } else if (refreshed === 'unavailable') {
            // Lượt không có kết quả không tính vào bộ đếm lỗi auth (D-051 mục 6): hoàn lại phần đã
            // cộng lúc bắt đầu lượt. Chặn dưới 0: connect() có thể đã đặt bộ đếm về 0 trong lúc chờ.
            this.consecutiveAuthFailures = Math.max(0, this.consecutiveAuthFailures - 1);
          }
          return refreshed;
        })
        .finally(() => {
          // Chạy trước các `.then` gắn sau, nên lúc đó refresh kế tiếp đã có thể bắt đầu.
          this.refreshInFlight = null;
        });
    }
    return this.refreshInFlight;
  }

  /**
   * Gọi `refreshToken()` của app. Lỗi của app (promise reject, hoặc ném đồng bộ) tới
   * `onListenerError` rồi được coi như `false` (D-051: phiên hết). Ném đồng bộ mà không bắt thì lỗi
   * đi ngược vào handler `connect_error`/`disconnect` của socket và client kẹt giữa chừng (F2c).
   */
  private callRefreshToken(): Promise<RefreshResult> {
    const fail = (error: unknown): false => {
      this.onListenerError(error);
      return false;
    };
    try {
      return this.opts.refreshToken().catch(fail);
    } catch (error) {
      return Promise.resolve(fail(error));
    }
  }

  /** Refresh thất bại: dừng hẳn (`offline`) rồi để app đăng xuất. */
  private failAuth(): void {
    // Ngắt hẳn socket: handshake đã mở (nếu có) không được nhận SAU onAuthFailed() và làm client
    // sống lại dưới phiên đã hết (O2b-f2). Socket đã bị huỷ thì lời gọi này vô hại. Ngắt TRƯỚC
    // stop() như disconnect() (D-050 vòng 3).
    this.socket.disconnect();
    // Dừng TRƯỚC khi gọi code app: listener và onAuthFailed() có thể gọi connect() ngay (R17).
    this.stop();
    this.setStatus('offline');
    // Code app: lỗi tới onListenerError, không thành unhandled rejection trong chuỗi refresh (F2a).
    this.callListener(() => {
      this.opts.onAuthFailed();
    });
  }

  /**
   * Phần chung của mọi đường dừng hẳn (disconnect(), failAuth()); không đổi status, không gọi code
   * app. Gọi TRƯỚC khi báo status (xem "làm việc với socket trước, báo listener sau").
   */
  private stop(): void {
    // Vô hiệu hoá mọi refresh đang chờ: khi nó xong sẽ thấy thế hệ đã đổi và không kết nối lại.
    this.stopGeneration += 1;
    this.clearStableTimer();
    // Xoá tin đang chờ gửi (cách docs Socket.IO hướng dẫn: "client-offline-behavior"). emit() và
    // emitWithAck() đã bỏ tin khi `!socket.connected`, nhưng lúc ping quá hạn mà socket chưa kịp
    // báo ngắt (máy vừa thức dậy) thì `connected` vẫn `true` và Socket.IO đưa tin vào buffer. Không
    // xoá, lần connect() sau sẽ gửi bù các tin đó, kể cả khi kết nối bằng token của người dùng
    // khác (X5, R17, N20, D-050).
    this.socket.sendBuffer = [];
    // D-052: phiên sau (có thể của người dùng khác) bắt đầu lại từ đầu: không `sync:since`, không
    // nhận tin còn sót trong batch hay tin đang giữ của phiên này; kết quả sync tới muộn bị bỏ.
    this.lastSeqValue = 0;
    this.hasConnected = false;
    this.syncPending = false;
    this.held = [];
    this.syncId += 1;
    this.batcher.clear();
    this.clearSimulateTimer();
    this.resumeOnOnline = false;
    this.unlistenToBrowser();
  }

  // ---------------------------------------------------------------------------------------------
  // Đường nhận tin (D-052): nhận → bỏ trùng → giữ khi sync chờ → batcher → handler
  // ---------------------------------------------------------------------------------------------

  /** Tin realtime từ socket. */
  private receive(item: SyncedEvent): void {
    // Đã xử lý (trùng, hoặc cũ hơn tin đã giao): bỏ.
    if (item.envelope.seq <= this.lastSeqValue) return;
    // Sync đang chờ: giữ lại, KHÔNG tăng lastSeq. Sync bị ngắt giữa chừng thì lần sau vẫn xin từ
    // mốc cũ; có kết quả thì gộp theo seq để giữ thứ tự (7, Y2).
    if (this.syncPending) {
      this.held.push(item);
      return;
    }
    this.lastSeqValue = item.envelope.seq;
    this.batcher.push(item);
  }

  /**
   * Đưa một nhóm tin (kết quả sync + tin đang giữ) vào batcher theo thứ tự seq, bỏ trùng. Không
   * dựa vào "seq cuối của sync": tin tức thời (D-027) không có trong kết quả sync nhưng seq có thể
   * xen giữa (7c), nên phải sắp chung rồi mới so với lastSeq.
   */
  private ingestInOrder(items: SyncedEvent[]): void {
    // `sort` ổn định (ES2019): tin cùng seq giữ thứ tự, bản sau bị bỏ vì trùng.
    const sorted = [...items].sort((a, b) => a.envelope.seq - b.envelope.seq);
    const generation = this.stopGeneration;
    for (const item of sorted) {
      if (item.envelope.seq <= this.lastSeqValue) continue;
      this.lastSeqValue = item.envelope.seq;
      // `push` có thể xả ngay (cửa sổ 0, `chat:*`) tức là gọi code app; app dừng client ngay
      // trong đó thì phần còn lại thuộc phiên đã kết thúc.
      this.batcher.push(item);
      if (generation !== this.stopGeneration) return;
    }
  }

  /** Batcher xả: handler `on()` từng tin theo thứ tự, rồi `onBatch()` cả lô. */
  private deliver(events: SyncedEvent[]): void {
    // Handler có thể dừng client (disconnect()) ngay trong lúc được gọi: dừng giao phần còn lại,
    // phiên sau không nhận tin của phiên trước (D-052).
    const generation = this.stopGeneration;
    for (const item of events) {
      if (!this.dispatch(item.event, item.envelope, generation)) return;
    }
    for (const listener of [...this.batchListeners]) {
      this.callListener(() => {
        listener(events);
      });
      if (generation !== this.stopGeneration) return;
    }
  }

  /** Gọi mọi handler `on()` của `event`; `false` nếu client đã dừng giữa chừng. */
  private dispatch<K extends ServerEventName>(
    event: K,
    envelope: ServerEnvelope<ServerEventPayloads[K]>,
    generation: number,
  ): boolean {
    const registrations = this.handlers[event];
    // Duyệt trên bản sao: handler có thể tự huỷ đăng ký ngay trong lúc được gọi.
    for (const registration of [...registrations]) {
      this.callListener(() => {
        registration.handler(envelope);
      });
      if (generation !== this.stopGeneration) return false;
    }
    return true;
  }

  /** Lỗi của code app không làm hỏng đường nhận tin hay chặn listener khác (B7, R6). */
  private callListener(call: () => void): void {
    try {
      call();
    } catch (error) {
      this.onListenerError(error);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // sync:since
  // ---------------------------------------------------------------------------------------------

  /**
   * Gửi `sync:since { lastSeq }` và giữ tin mới tới khi có kết quả. Gọi khi đang `connected`:
   * từ handler `connect` (kết nối lại) hoặc khi tab hiện lại sau khi ẩn lâu.
   */
  private startSync(): void {
    this.syncPending = true;
    this.syncId += 1;
    const syncId = this.syncId;
    const connection = this.connectionGeneration;
    void this.emitWithAck('sync:since', { lastSeq: this.lastSeqValue }).then((result) => {
      // Đã có lần sync mới hơn, hoặc client đã dừng (stop() tăng syncId): kết quả này lỗi thời (D1).
      if (syncId !== this.syncId) return;
      // Mất kết nối giữa chừng: emitWithAck trả `ACK_TIMEOUT` ngay lúc ngắt (D-050). Không phải
      // lỗi của sync: giữ nguyên tin đang giữ và lastSeq, lần kết nối sau sync lại (Y2). Phân biệt
      // với hết giờ khi vẫn kết nối (Y4b) bằng thế hệ kết nối, không bằng status.
      if (
        !result.ok &&
        result.error.code === 'UNAVAILABLE' &&
        connection !== this.connectionGeneration
      ) {
        return;
      }
      // Cập nhật trạng thái TRƯỚC khi gọi code app (onResyncRequired, handler): app có thể gọi
      // disconnect() ngay trong đó.
      this.syncPending = false;
      const held = this.held;
      this.held = [];
      if (result.ok && 'events' in result.data) {
        this.ingestInOrder([...result.data.events, ...held]);
        return;
      }
      // `resync: true`, ack lỗi, hoặc hết giờ ack khi vẫn kết nối: không bù được → app tải lại qua
      // REST TRƯỚC, rồi mới xả tin đang giữ (Y4).
      const generation = this.stopGeneration;
      for (const listener of [...this.resyncListeners]) {
        this.callListener(listener);
        if (generation !== this.stopGeneration) return;
      }
      this.ingestInOrder(held);
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Trình duyệt: online/offline, visibilitychange
  // ---------------------------------------------------------------------------------------------

  /**
   * Gắn listener `window`/`document` khi đang chạy trong trình duyệt (gọi từ connect()). Không
   * chạm `window` ở cấp module (SSR). Gỡ ở stop(): mọi đường dừng.
   */
  private listenToBrowser(): void {
    if (this.browser !== null) return;
    const targets = browserTargets();
    if (targets === null) return;
    this.browser = targets;
    this.browserOffline = false;
    // Tab đang ẩn ngay lúc kết nối (mở ở nền): tính thời gian ẩn từ bây giờ.
    this.hiddenAt = isHidden(targets.document) ? Date.now() : null;
    targets.window.addEventListener('offline', this.handleBrowserOffline);
    targets.window.addEventListener('online', this.handleBrowserOnline);
    targets.document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private unlistenToBrowser(): void {
    const targets = this.browser;
    if (targets === null) return;
    this.browser = null;
    targets.window.removeEventListener('offline', this.handleBrowserOffline);
    targets.window.removeEventListener('online', this.handleBrowserOnline);
    targets.document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  /**
   * Trình duyệt báo mất mạng: chủ động đóng socket và báo `offline` ngay, không chờ ping timeout
   * (10). Không phải đường dừng: giữ lastSeq, handler, bộ đếm lỗi auth (O1).
   */
  private readonly handleBrowserOffline = (): void => {
    this.browserOffline = true;
    const status = this.currentStatus;
    // `idle`: listener đã gỡ ở stop(), phòng thủ. `offline` vì lý do khác (onAuthFailed đã gỡ
    // listener; server từ chối handshake) giữ nguyên ý nghĩa: `online` không kết nối lại (O3).
    if (status === 'idle' || status === 'offline') return;
    this.clearSimulateTimer();
    this.resumeOnOnline = true;
    // Socket trước, báo sau. Với socket đã bị huỷ (đang chờ refresh) lời gọi này vô hại; với
    // Manager đang chờ backoff, nó huỷ lần thử lại và đặt lại backoff (10b).
    this.socket.disconnect();
    this.setStatus('offline');
  };

  /** Có mạng lại: kết nối ngay (backoff đã đặt lại khi đóng), `connect` của socket sẽ sync. */
  private readonly handleBrowserOnline = (): void => {
    this.browserOffline = false;
    if (!this.resumeOnOnline) return;
    this.resumeOnOnline = false;
    // Refresh còn chờ (O2, O2b): token hiện có là token cũ, mở handshake lúc này chỉ để bị từ chối,
    // và lời từ chối tới SAU khi refresh xong sẽ bị tính là lượt mới → onAuthFailed oan. Để kết quả
    // refresh quyết định: `true` → kết nối bằng token mới (một handshake); `'unavailable'` →
    // `offline`, chờ `online`; `false` → failAuth(). Chỉ báo `connecting` cho UI.
    if (this.refreshInFlight !== null) {
      this.setStatus('connecting');
      return;
    }
    // Trực tiếp, không qua connect(): không đặt bộ đếm lỗi auth về 0. Sau refresh `'unavailable'`
    // handshake này đọc token hiện tại; server từ chối thì nhánh UNAUTHORIZED refresh lại (U-b).
    this.socket.connect();
    this.setStatus('connecting');
  };

  /** Tab hiện lại sau khi ẩn HƠN VISIBILITY_SYNC_AFTER_MS mà đang `connected` → sync (Y3). */
  private readonly handleVisibilityChange = (): void => {
    const targets = this.browser;
    if (targets === null) return;
    if (isHidden(targets.document)) {
      this.hiddenAt ??= Date.now();
      return;
    }
    const hiddenAt = this.hiddenAt;
    this.hiddenAt = null;
    if (hiddenAt === null || Date.now() - hiddenAt <= VISIBILITY_SYNC_AFTER_MS) return;
    // Không `connected`: lần kết nối lại sẽ sync. Sync đang chờ: kết quả của nó là đủ (Y3b).
    if (this.currentStatus !== 'connected' || this.syncPending) return;
    this.startSync();
  };

  private clearSimulateTimer(): void {
    if (this.simulateTimer === null) return;
    clearTimeout(this.simulateTimer);
    this.simulateTimer = null;
  }

  /** Bắt đầu đếm "kết nối ổn định"; hết giờ mà vẫn nối thì bộ đếm lỗi auth về 0 (D-051 mục 3, ý 1). */
  private startStableTimer(): void {
    this.clearStableTimer();
    this.stableTimer = setTimeout(() => {
      this.stableTimer = null;
      this.consecutiveAuthFailures = 0;
    }, this.stableConnectionMs);
  }

  private clearStableTimer(): void {
    if (this.stableTimer === null) return;
    clearTimeout(this.stableTimer);
    this.stableTimer = null;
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
    this.pendingStatusChanges.push([status, attempt]);
    // Listener đổi status ngay trong lúc được báo (ví dụ gọi connect() khi thấy `idle`, R7): lần
    // đổi mới vào hàng đợi, vòng báo bên ngoài báo tiếp sau. Mọi listener nhận các lần đổi đúng
    // thứ tự, không ai nhận `idle` sau `connecting`.
    if (this.notifyingStatus) return;
    this.notifyingStatus = true;
    try {
      for (
        let next = this.pendingStatusChanges.shift();
        next;
        next = this.pendingStatusChanges.shift()
      ) {
        // Duyệt trên bản sao: listener có thể tự huỷ đăng ký ngay trong lúc được gọi.
        for (const listener of [...this.statusListeners]) {
          // Lỗi của một listener không được làm hỏng lời gọi đang chạy (disconnect(), ...) hay
          // chặn listener khác: chuyển cho onListenerError, không ném lại (R6).
          try {
            listener(next[0], next[1]);
          } catch (error) {
            this.onListenerError(error);
          }
        }
      }
    } finally {
      this.notifyingStatus = false;
      // Chỉ còn phần tử khi chính onListenerError ném lỗi; bỏ đi để lần sau không báo status cũ.
      this.pendingStatusChanges.length = 0;
    }
  }
}
