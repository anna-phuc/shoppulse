import type { Message } from '@shoppulse/shared-types';

import type { OutboxEntry } from './ChatContext.reducer';

/** Thứ tự của server: (createdAt, id) tăng dần. ISO 8601 của server so được như chuỗi. */
export function compareMessages(a: Message, b: Message): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Hai bản của cùng một tin: lấy bản có `readAt` (tin không đổi gì khác). */
function pick(current: Message, incoming: Message): Message {
  return incoming.readAt === null && current.readAt !== null ? current : incoming;
}

/**
 * Gộp trang tin **mới nhất** vừa tải với tin đang có (không cần hold-and-replay, D-121):
 * - tin trong trang + tin đang có mới hơn tin cũ nhất của trang (tin realtime tới trong lúc request chạy luôn
 *   mới hơn, nên không mất);
 * - tin đang có cũ hơn trang bị bỏ: sau resync không biết khoảng giữa có liền không, `hasMore` của trang cho
 *   phép cuộn lên tải lại. Lần tải đầu không có tin cũ hơn nên không mất gì;
 * - trang rỗng (hội thoại chưa có tin ở thời điểm server đọc) → giữ mọi tin đang có.
 * Bỏ trùng theo id; không đổi gì thì trả lại đúng mảng cũ.
 */
export function mergeLatestPage(
  current: readonly Message[],
  page: readonly Message[],
): readonly Message[] {
  const oldest = page[0];
  if (oldest === undefined) return current;
  const byId = new Map<string, Message>();
  for (const message of page) byId.set(message.id, message);
  for (const message of current) {
    if (compareMessages(message, oldest) < 0) continue;
    const known = byId.get(message.id);
    byId.set(message.id, known ? pick(message, known) : message);
  }
  const merged = [...byId.values()].sort(compareMessages);
  if (merged.length === current.length && merged.every((message, i) => message === current[i])) {
    return current;
  }
  return merged;
}

/** Chèn trang tin cũ hơn lên đầu, bỏ trùng id. */
export function mergeOlderPage(
  current: readonly Message[],
  page: readonly Message[],
): readonly Message[] {
  const known = new Set(current.map((message) => message.id));
  const older = page.filter((message) => !known.has(message.id));
  if (older.length === 0) return current;
  return [...older, ...current].sort(compareMessages);
}

/** Một dòng của khung chat: tin thật hoặc tin đang gửi/lỗi. */
export type ThreadItem =
  | { kind: 'message'; key: string; message: Message }
  | { kind: 'outbox'; key: string; entry: OutboxEntry };

/**
 * Tin thật trước (thứ tự server), outbox sau (thứ tự gửi). Mục outbox có `clientId` đã nằm trong tin thật bị ẩn
 * (phòng thủ: reducer đã xoá mục đó khi tin thật tới). Key theo `clientId` khi có để bong bóng không remount lúc
 * tin optimistic thành tin thật.
 */
export function buildThread(
  messages: readonly Message[],
  outbox: readonly OutboxEntry[],
): ThreadItem[] {
  const sent = new Set<string>();
  const items: ThreadItem[] = messages.map((message) => {
    if (message.clientId !== null) sent.add(message.clientId);
    return { kind: 'message', key: message.clientId ?? message.id, message };
  });
  for (const entry of outbox) {
    if (!sent.has(entry.clientId)) items.push({ kind: 'outbox', key: entry.clientId, entry });
  }
  return items;
}

/** Tin của khách đã được shop xem: có `readAt` từ server, hoặc tạo trước mốc `chat:read` gần nhất của shop. */
export function isSeenByShop(message: Message, shopReadAt: string | null): boolean {
  if (message.sender !== 'customer') return false;
  return message.readAt !== null || (shopReadAt !== null && message.createdAt <= shopReadAt);
}

/** Id của tin cuối cùng của khách đã được shop xem (hiện "Đã xem" dưới tin đó), hoặc `null`. */
export function lastSeenOwnId(
  messages: readonly Message[],
  shopReadAt: string | null,
): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message && isSeenByShop(message, shopReadAt)) return message.id;
  }
  return null;
}
