import type { Message } from '@shoppulse/shared-types';

import type { OutboxItem } from './chatSlice';

/**
 * Một dòng của khung chat. `key` = `clientId ?? id`, nên tin chờ gửi và tin thật sau ack có cùng
 * key: React giữ nguyên bong bóng, logic cuộn không coi đó là tin mới.
 */
export type ThreadItem =
  | { kind: 'message'; key: string; message: Message }
  | { kind: 'pending'; key: string; entry: OutboxItem };

export const messageKey = (message: Message): string => message.clientId ?? message.id;

/**
 * Tin trong cache (cũ → mới) + mục outbox **chưa** có tin thật cùng `clientId` (D-057), đặt cuối
 * theo thứ tự gửi. Cache đã có tin thì mục outbox bị bỏ qua, nên không bao giờ hiện hai bản.
 */
export function buildThread(
  messages: readonly Message[],
  outbox: readonly OutboxItem[],
): ThreadItem[] {
  const delivered = new Set<string>();
  const items: ThreadItem[] = messages.map((message) => {
    if (message.clientId !== null) delivered.add(message.clientId);
    return { kind: 'message', key: messageKey(message), message };
  });
  for (const entry of outbox) {
    if (!delivered.has(entry.clientId)) items.push({ kind: 'pending', key: entry.clientId, entry });
  }
  return items;
}

export const createdAtOf = (item: ThreadItem): string =>
  item.kind === 'message' ? item.message.createdAt : item.entry.createdAt;

/** Tin cuối của admin đã có trên server; "Đã xem" hiện dưới tin này khi có `readAt`. */
export function lastAdminMessageId(items: readonly ThreadItem[]): string | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.kind === 'message' && item.message.sender === 'admin') return item.message.id;
  }
  return null;
}
