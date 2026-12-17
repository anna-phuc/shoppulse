import type { ChatSendPayload, Message, Order, ServerEnvelope } from '@shoppulse/shared-types';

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

let seq = 1_700_000_000_000;

export function envelope<P>(payload: P): ServerEnvelope<P> {
  seq += 1;
  return { seq, ts: TS, payload };
}
