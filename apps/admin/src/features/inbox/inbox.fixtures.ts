import type {
  ChatReadBroadcast,
  ConversationListItem,
  Message,
  MessagesPage,
  Role,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';

import { api, server } from '@/test/msw';

/** Mốc thời gian của fixture: 10:00 giờ VN ngày 17/12/2026. */
export const BASE_TIME = Date.parse('2026-12-17T03:00:00.000Z');

let messageSeq = 0;
let eventSeq = 50_000;

export function makeConversation(
  overrides: Partial<ConversationListItem> & { id: string },
): ConversationListItem {
  return {
    customerId: `c_${overrides.id}`,
    customerName: `Khách ${overrides.id}`,
    unreadByAdmin: 0,
    unreadByCustomer: 0,
    lastMessageAt: null,
    lastMessage: null,
    ...overrides,
  };
}

/** Tin nhắn; mặc định của khách, thời điểm tăng dần theo thứ tự tạo (cách nhau 1 phút). */
export function makeMessage(overrides: Partial<Message> & { conversationId: string }): Message {
  messageSeq += 1;
  return {
    id: `m_${String(messageSeq).padStart(5, '0')}`,
    sender: 'customer',
    text: `Tin số ${String(messageSeq)}`,
    clientId: null,
    createdAt: new Date(BASE_TIME + messageSeq * 60_000).toISOString(),
    readAt: null,
    ...overrides,
  };
}

/** `count` tin liên tiếp của một hội thoại (cũ → mới). */
export function makeMessages(conversationId: string, count: number): Message[] {
  return Array.from({ length: count }, () => makeMessage({ conversationId }));
}

export function pageOf(items: Message[], hasMore = false): MessagesPage {
  return { items, hasMore };
}

/**
 * Lịch sử phân trang ngược như server: `before` = id tin cũ nhất client đang có, trả tối đa
 * `limit` tin cũ hơn (cũ → mới) kèm `hasMore`.
 */
export function pagedHistory(all: readonly Message[]) {
  return (url: URL): MessagesPage => {
    const limit = Number(url.searchParams.get('limit') ?? '30');
    const before = url.searchParams.get('before');
    const end = before === null ? all.length : all.findIndex((item) => item.id === before);
    const start = Math.max(0, end - limit);
    return { items: all.slice(start, end), hasMore: start > 0 };
  };
}

type Responder<T> = (url: URL) => T | Response | Promise<T | Response>;

/** Handler MSW cho `/conversations` và `/conversations/:id/messages`; ghi lại URL đã gọi. */
export function mockInboxApi(options: {
  conversations: Responder<ConversationListItem[]>;
  messages?: (
    conversationId: string,
    url: URL,
  ) => MessagesPage | Response | Promise<MessagesPage | Response>;
}) {
  const calls = { conversations: 0, messages: [] as URL[] };
  server.use(
    http.get(api('/conversations'), async ({ request }) => {
      calls.conversations += 1;
      const value = await options.conversations(new URL(request.url));
      return value instanceof Response ? value : HttpResponse.json({ items: value });
    }),
    http.get(api('/conversations/:id/messages'), async ({ request, params }) => {
      const url = new URL(request.url);
      calls.messages.push(url);
      const id = String(params.id);
      const value = options.messages ? await options.messages(id, url) : pageOf([]);
      return value instanceof Response ? value : HttpResponse.json(value);
    }),
  );
  return calls;
}

function envelope<P>(payload: P) {
  eventSeq += 1;
  return { seq: eventSeq, ts: new Date().toISOString(), payload };
}

export function chatMessage(message: Message): SyncedEvent {
  return { event: 'chat:message', envelope: envelope(message) };
}

export function chatTyping(
  conversationId: string,
  isTyping: boolean,
  sender: Role = 'customer',
): SyncedEvent {
  return { event: 'chat:typing', envelope: envelope({ conversationId, sender, isTyping }) };
}

export function chatRead(
  conversationId: string,
  reader: Role,
  readAt = new Date(BASE_TIME + 24 * 3_600_000).toISOString(),
): SyncedEvent {
  const payload: ChatReadBroadcast = { conversationId, reader, readAt };
  return { event: 'chat:read', envelope: envelope(payload) };
}
