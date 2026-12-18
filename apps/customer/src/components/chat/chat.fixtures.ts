import type { Conversation, Message, MessagesPage } from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';

import { api, CUSTOMER } from '@/test/msw';

/** Hội thoại của khách test (trùng handler mặc định của `src/test/msw.ts`). */
export const CONVERSATION_ID = 'cv_1';

export function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: CONVERSATION_ID,
    customerId: CUSTOMER.customerId,
    unreadByAdmin: 0,
    unreadByCustomer: 0,
    lastMessageAt: null,
    ...overrides,
  };
}

/** Thời điểm của tin thứ `n`: n càng lớn càng mới (mỗi tin cách nhau 1 phút). */
export function at(n: number): string {
  return new Date(Date.UTC(2026, 11, 18, 2, 0, 0) + n * 60_000).toISOString();
}

/** Tin thứ `n` (`m_<n>`); mặc định của shop, chưa đọc. */
export function makeMessage(n: number, overrides: Partial<Message> = {}): Message {
  return {
    id: `m_${String(n).padStart(4, '0')}`,
    conversationId: CONVERSATION_ID,
    sender: 'admin',
    text: `Tin ${n}`,
    clientId: null,
    createdAt: at(n),
    readAt: null,
    ...overrides,
  };
}

/** Tin `from`..`to` (gồm cả hai đầu), xen kẽ shop/khách nếu `alternate`. */
export function makeMessages(from: number, to: number, alternate = false): Message[] {
  const list: Message[] = [];
  for (let n = from; n <= to; n += 1) {
    list.push(
      makeMessage(n, alternate && n % 2 === 0 ? { sender: 'customer', clientId: `c_${n}` } : {}),
    );
  }
  return list;
}

export const page = (items: Message[], hasMore = false): MessagesPage => ({ items, hasMore });

/** `GET /me/conversation`. */
export const serveConversation = (conversation: Conversation = makeConversation()) =>
  http.get(api('/me/conversation'), () => HttpResponse.json(conversation));

/**
 * `GET /conversations/:id/messages` phân trang ngược như server (`before` = id tin cũ nhất client có, `limit`
 * mặc định 30). `onRequest` nhận URL (kiểm `before`) và có thể trả Promise để giữ response.
 */
export function serveHistory(
  history: readonly Message[],
  onRequest?: (url: URL) => unknown,
) {
  return http.get(api('/conversations/:id/messages'), async ({ request }) => {
    const url = new URL(request.url);
    await onRequest?.(url);
    const limit = Number(url.searchParams.get('limit') ?? '30');
    const before = url.searchParams.get('before');
    const end = before === null ? history.length : history.findIndex((m) => m.id === before);
    const start = Math.max(0, end - limit);
    const body: MessagesPage = { items: history.slice(start, end), hasMore: start > 0 };
    return HttpResponse.json(body);
  });
}
