import type {
  ServerEnvelope,
  ServerEventName,
  ServerEventPayloads,
  SyncedEvent,
} from '@shoppulse/shared-types';

import { systemClock, type Clock } from '../lib/clock.js';
import type { EventLog } from './event-log.js';
import type { TypedServer } from './io.js';

/**
 * Nơi duy nhất service phát sự kiện realtime (D-101). T04 dùng `noopPublisher`;
 * T05 dùng `createSocketPublisher` (gán seq, ghi event log, emit Socket.IO).
 */
export type Publisher = {
  publish<K extends ServerEventName>(
    event: K,
    rooms: readonly string[],
    payload: ServerEventPayloads[K],
  ): void;
};

export const noopPublisher: Publisher = {
  publish: () => undefined,
};

/**
 * Sự kiện trạng thái tức thời: chỉ bản mới nhất có ý nghĩa, phát lại bản cũ qua `sync:since`
 * là vô nghĩa. Có seq (để client không bỏ nhầm là trùng) nhưng không vào event log (D-027).
 */
export type EphemeralEventName = 'kpi:tick' | 'presence:admins' | 'chat:typing';

export type EphemeralTarget = {
  /** Room nhận; id của một socket cũng là một room (gửi riêng cho socket đó). */
  rooms: readonly string[];
  /** Socket không nhận (thường là người gửi). */
  exceptSocketId?: string;
};

export type RealtimePublisher = Publisher & {
  emitEphemeral<K extends EphemeralEventName>(
    event: K,
    target: EphemeralTarget,
    payload: ServerEventPayloads[K],
  ): void;
  /** Gắn Socket.IO server; trước đó sự kiện vẫn được ghi log nhưng chưa gửi đi. */
  bind(io: TypedServer): void;
  /** Nghe mọi sự kiện đã `publish` (KPI ticker nghe `order:*`). Trả hàm huỷ. */
  onPublish(listener: (event: ServerEventName) => void): () => void;
};

/** Ghép `{ event, envelope }` với kiểu đúng cho từng tên sự kiện (D-006). */
function toSynced<K extends ServerEventName>(
  event: K,
  envelope: ServerEnvelope<ServerEventPayloads[K]>,
): SyncedEvent {
  // TypeScript không tự thu hẹp union phân phối theo K; dạng này đúng theo định nghĩa SyncedEvent.
  return { event, envelope } as SyncedEvent;
}

export function createSocketPublisher({
  eventLog,
  clock = systemClock,
}: {
  eventLog: EventLog;
  clock?: Clock;
}): RealtimePublisher {
  let io: TypedServer | null = null;
  const listeners = new Set<(event: ServerEventName) => void>();

  function envelopeOf<P>(payload: P): ServerEnvelope<P> {
    return { seq: eventLog.nextSeq(), ts: clock().toISOString(), payload };
  }

  function emit(rooms: readonly string[], exceptSocketId: string | undefined, synced: SyncedEvent) {
    if (!io || rooms.length === 0) return;
    const target = exceptSocketId ? io.to([...rooms]).except(exceptSocketId) : io.to([...rooms]);
    // emit nhận (tên, payload) khớp nhau nhờ SyncedEvent là union có phân biệt theo `event`.
    target.emit(synced.event, synced.envelope as never);
  }

  return {
    publish(event, rooms, payload) {
      const synced = toSynced(event, envelopeOf(payload));
      eventLog.append({ seq: synced.envelope.seq, rooms: [...rooms], synced });
      emit(rooms, undefined, synced);
      for (const listener of listeners) listener(event);
    },

    emitEphemeral(event, target, payload) {
      emit(target.rooms, target.exceptSocketId, toSynced(event, envelopeOf(payload)));
    },

    bind(server) {
      io = server;
    },

    onPublish(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
