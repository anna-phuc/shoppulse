import type {
  ChatSendPayload,
  KpiSnapshot,
  Message,
  Order,
  ServerEnvelope,
  ServerEventName,
  ServerEventPayloads,
  SyncedEvent,
} from '@shoppulse/shared-types';

const TS = '2026-12-17T08:00:00.000Z';

export function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord_1',
    code: 'SP-0001',
    customerId: 'cus_1',
    items: [{ productId: 'prd_1', name: 'Áo thun', qty: 2, price: 150_000, cost: 90_000 }],
    total: 300_000,
    status: 'pending',
    createdAt: TS,
    updatedAt: TS,
    version: 1,
    ...overrides,
  };
}

export function chatSendPayload(overrides: Partial<ChatSendPayload> = {}): ChatSendPayload {
  return { conversationId: 'conv_1', text: 'Xin chào', clientId: 'cli_1', ...overrides };
}

/** Tin nhắn server tạo ra từ một `chat:send`. */
export function messageFrom(payload: ChatSendPayload): Message {
  return {
    id: `msg_${payload.clientId}`,
    conversationId: payload.conversationId,
    sender: 'customer',
    text: payload.text,
    clientId: payload.clientId,
    createdAt: TS,
    readAt: null,
  };
}

export function makeKpi(overrides: Partial<KpiSnapshot> = {}): KpiSnapshot {
  return {
    revenue: 300_000,
    orders: 1,
    aov: 300_000,
    estimatedProfit: 120_000,
    at: TS,
    ...overrides,
  };
}

export function makeMessage(overrides: Partial<Message> = {}): Message {
  return { ...messageFrom(chatSendPayload()), ...overrides };
}

let seq = 1_700_000_000_000;

/** Envelope với seq tự tăng, hoặc đúng `explicitSeq` nếu truyền (để dựng thứ tự seq cụ thể). */
export function envelope<P>(payload: P, explicitSeq?: number): ServerEnvelope<P> {
  if (explicitSeq === undefined) {
    seq += 1;
    return { seq, ts: TS, payload };
  }
  return { seq: explicitSeq, ts: TS, payload };
}

/** Một phần tử `events` của kết quả `sync:since` (và của một lô `onBatch`). */
export function synced<E extends ServerEventName>(
  event: E,
  env: ServerEnvelope<ServerEventPayloads[E]>,
): SyncedEvent {
  // `SyncedEvent` là union theo tên sự kiện; với `E` còn generic TS không tự thu hẹp được.
  return { event, envelope: env } as SyncedEvent;
}
