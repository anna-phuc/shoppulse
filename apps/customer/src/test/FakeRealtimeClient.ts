import type {
  AckData,
  AckEvents,
  ConnectionStatus,
  EmitPayload,
  NoAckEvents,
  RealtimeClientOptions,
  ServerEventHandler,
} from '@shoppulse/realtime-client';
import type {
  AckResult,
  ServerEnvelope,
  ServerEventName,
  ServerEventPayloads,
} from '@shoppulse/shared-types';

import type { RealtimeClientLike } from '@/lib/realtime/createRealtimeClient';

type StatusListener = (status: ConnectionStatus, attempt: number) => void;

/**
 * `RealtimeClient` giả: không mở socket, ghi lại lời gọi; test tự phát status/sự kiện/resync. Mỗi lần
 * đăng ký là một phần tử riêng (như client thật).
 */
export class FakeRealtimeClient implements RealtimeClientLike {
  readonly options: RealtimeClientOptions;
  connectCalls = 0;
  disconnectCalls = 0;
  readonly emitted: { event: string; payload: unknown }[] = [];
  private readonly statusListeners = new Set<{ cb: StatusListener }>();
  private readonly handlers = new Map<string, Set<{ cb: (envelope: unknown) => void }>>();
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

  on<E extends ServerEventName>(event: E, handler: ServerEventHandler<E>): () => void {
    const entry = {
      cb: (envelope: unknown) => {
        (handler as (envelope: unknown) => void)(envelope);
      },
    };
    const set = this.handlers.get(event) ?? new Set();
    set.add(entry);
    this.handlers.set(event, set);
    return () => set.delete(entry);
  }

  onResyncRequired(cb: () => void): () => void {
    const entry = { cb };
    this.resyncListeners.add(entry);
    return () => this.resyncListeners.delete(entry);
  }

  emit<E extends NoAckEvents>(event: E, payload: EmitPayload<E>): void {
    this.emitted.push({ event, payload });
  }

  emitWithAck<E extends AckEvents>(
    event: E,
    payload: EmitPayload<E>,
  ): Promise<AckResult<AckData<E>>> {
    this.emitted.push({ event, payload });
    return Promise.resolve({ ok: false, error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' } });
  }

  // --- điều khiển từ test ---

  emitStatus(status: ConnectionStatus, attempt = 0): void {
    for (const { cb } of [...this.statusListeners]) cb(status, attempt);
  }

  /**
   * Phát một sự kiện server → client tới mọi handler đã đăng ký cho `event`, theo thứ tự đăng ký. Không
   * lọc version, không bỏ trùng `seq` (việc đó của app/realtime-client).
   */
  emitEvent<E extends ServerEventName>(
    event: E,
    envelope: ServerEnvelope<ServerEventPayloads[E]>,
  ): void {
    for (const { cb } of [...(this.handlers.get(event) ?? [])]) cb(envelope);
  }

  emitResync(): void {
    for (const { cb } of [...this.resyncListeners]) cb();
  }

  listenerCount(event: string): number {
    return this.handlers.get(event)?.size ?? 0;
  }
}

/** Client giả được tạo trong test hiện tại, theo thứ tự (xoá ở `afterEach`). */
export const fakeClients: FakeRealtimeClient[] = [];

export function createFakeClient(options: RealtimeClientOptions): FakeRealtimeClient {
  const client = new FakeRealtimeClient(options);
  fakeClients.push(client);
  return client;
}

/** Client giả duy nhất của test (lỗi nếu chưa tạo hoặc có nhiều hơn một). */
export function onlyFakeClient(): FakeRealtimeClient {
  if (fakeClients.length !== 1) {
    throw new Error(`Mong đợi đúng 1 RealtimeClient, có ${fakeClients.length}`);
  }
  const [client] = fakeClients;
  if (!client) throw new Error('unreachable');
  return client;
}
