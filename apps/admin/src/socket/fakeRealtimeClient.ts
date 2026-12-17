import type {
  AckData,
  AckEvents,
  ConnectionStatus,
  EmitPayload,
  NoAckEvents,
  RealtimeClientOptions,
} from '@shoppulse/realtime-client';
import type { AckResult, SyncedEvent } from '@shoppulse/shared-types';

import type { CreateRealtimeClient, RealtimeClientLike } from './realtimeClient';

type StatusListener = (status: ConnectionStatus, attempt: number) => void;

/**
 * `RealtimeClient` giả cho test của Admin: không mở socket, chỉ ghi lại lời gọi; test tự phát
 * status/lô sự kiện/resync bằng `emit*`. Mỗi lần đăng ký là một phần tử riêng (như client thật),
 * nên đăng ký trùng một callback sẽ thấy được.
 */
export class FakeRealtimeClient implements RealtimeClientLike {
  readonly options: RealtimeClientOptions;
  connectCalls = 0;
  disconnectCalls = 0;
  private readonly statusListeners = new Set<{ cb: StatusListener }>();
  private readonly batchListeners = new Set<{ cb: (events: SyncedEvent[]) => void }>();
  private readonly resyncListeners = new Set<{ cb: () => void }>();

  constructor(options: RealtimeClientOptions) {
    this.options = options;
  }

  connect(): void {
    this.connectCalls += 1;
  }

  disconnect(): void {
    this.disconnectCalls += 1;
  }

  onStatusChange(cb: StatusListener): () => void {
    const entry = { cb };
    this.statusListeners.add(entry);
    return () => this.statusListeners.delete(entry);
  }

  onBatch(cb: (events: SyncedEvent[]) => void): () => void {
    const entry = { cb };
    this.batchListeners.add(entry);
    return () => this.batchListeners.delete(entry);
  }

  onResyncRequired(cb: () => void): () => void {
    const entry = { cb };
    this.resyncListeners.add(entry);
    return () => this.resyncListeners.delete(entry);
  }

  /** Ack trả về cho từng sự kiện; không đặt → `UNAVAILABLE`/`NOT_CONNECTED`. */
  readonly ackReplies: { [E in AckEvents]?: AckResult<AckData<E>> } = {};
  readonly emitted: { event: AckEvents; payload: unknown }[] = [];

  /**
   * Trả ack bằng hàm, theo từng sự kiện: ack trễ (deferred, hẹn giờ) hoặc khác nhau theo payload.
   * Có handler thì dùng handler, không thì `ackReplies`.
   */
  readonly ackHandlers: {
    [E in AckEvents]?: (payload: EmitPayload<E>) => Promise<AckResult<AckData<E>>>;
  } = {};

  emitWithAck<E extends AckEvents>(
    event: E,
    payload: EmitPayload<E>,
  ): Promise<AckResult<AckData<E>>> {
    this.emitted.push({ event, payload });
    const handler = this.ackHandlers[event];
    if (handler) return handler(payload);
    return Promise.resolve(
      this.ackReplies[event] ?? {
        ok: false,
        error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' },
      },
    );
  }

  /** Sự kiện không ack đã gửi (`chat:typing`, `chat:read`), theo thứ tự. */
  readonly sent: { event: NoAckEvents; payload: unknown }[] = [];

  emit<E extends NoAckEvents>(event: E, payload: EmitPayload<E>): void {
    this.sent.push({ event, payload });
  }

  /** Mỗi lần `setBatchWindow(ms)`, theo thứ tự. */
  readonly batchWindowCalls: number[] = [];

  setBatchWindow(ms: number): void {
    this.batchWindowCalls.push(ms);
  }

  /** Giá trị `simulateOffline` trả về; mặc định `false` như client chưa `connected`. */
  simulateOfflineResult = false;
  readonly simulateOfflineCalls: number[] = [];

  /** Chỉ ghi lời gọi; status do test tự phát bằng `emitStatus` (như client thật báo qua listener). */
  simulateOffline(ms: number): boolean {
    this.simulateOfflineCalls.push(ms);
    return this.simulateOfflineResult;
  }

  get statusListenerCount(): number {
    return this.statusListeners.size;
  }

  /** Số callback `onBatch`/`onResyncRequired` đang đăng ký (kiểm "rời trang không để lại listener"). */
  get batchListenerCount(): number {
    return this.batchListeners.size + this.resyncListeners.size;
  }

  emitStatus(status: ConnectionStatus, attempt = 0): void {
    for (const { cb } of [...this.statusListeners]) cb(status, attempt);
  }

  emitBatch(events: SyncedEvent[]): void {
    for (const { cb } of [...this.batchListeners]) cb(events);
  }

  emitResync(): void {
    for (const { cb } of [...this.resyncListeners]) cb();
  }
}

/** Factory giả: `clients` là mọi client đã tạo (kiểm "không bao giờ có 2 client"). */
export function createFakeClientFactory(): {
  createClient: CreateRealtimeClient;
  clients: FakeRealtimeClient[];
} {
  const clients: FakeRealtimeClient[] = [];
  return {
    clients,
    createClient: (options) => {
      const client = new FakeRealtimeClient(options);
      clients.push(client);
      return client;
    },
  };
}
