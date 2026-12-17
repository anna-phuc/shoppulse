import type {
  ChatReadBroadcast,
  ConversationListItem,
  Message,
  MessagesPage,
  SyncedEvent,
} from '@shoppulse/shared-types';
import type { InfiniteData } from '@reduxjs/toolkit/query';
import { createNextState } from '@reduxjs/toolkit';

/** Dữ liệu cache của `getMessages`: `pages[0]` là trang mới nhất, mỗi trang cũ → mới (D-057). */
export type MessagesData = InfiniteData<MessagesPage, string | null>;

/** Độ dài tối đa của tin cuối trong danh sách; khớp `PREVIEW_LENGTH` của server. */
export const PREVIEW_LENGTH = 80;

/** Sự kiện chat mà cache quan tâm. */
export type ChatCacheEvent =
  { kind: 'message'; message: Message } | { kind: 'read'; read: ChatReadBroadcast };

/** Lọc các sự kiện `chat:message` / `chat:read` của một lô, giữ thứ tự seq. */
export function chatCacheEvents(events: readonly SyncedEvent[]): ChatCacheEvent[] {
  const result: ChatCacheEvent[] = [];
  for (const item of events) {
    if (item.event === 'chat:message')
      result.push({ kind: 'message', message: item.envelope.payload });
    else if (item.event === 'chat:read') result.push({ kind: 'read', read: item.envelope.payload });
  }
  return result;
}

export const conversationOf = (event: ChatCacheEvent): string =>
  event.kind === 'message' ? event.message.conversationId : event.read.conversationId;

const timeOf = (iso: string): number => Date.parse(iso);

/** Thứ tự của server: `(createdAt, id)` tăng dần. */
export function compareMessages(a: Message, b: Message): number {
  const byTime = timeOf(a.createdAt) - timeOf(b.createdAt);
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Cắt preview như `truncate` của server: theo code point, kể cả dấu "…". */
export function truncatePreview(text: string, max = PREVIEW_LENGTH): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max - 1).join('')}…`;
}

/**
 * Ghi một tin vào lịch sử, **không bao giờ tạo bản trùng** (D-057):
 * - đã có tin cùng `id` → thay bằng bản mới tại chỗ;
 * - chưa có, nhưng có tin cùng `clientId` (khác `null`) → thay tại chỗ;
 * - còn lại → chèn vào trang mới nhất (`pages[0]`) theo `(createdAt, id)`.
 * Không đổi gì → trả **cùng tham chiếu** để listener bỏ qua entry.
 */
export function insertMessage(data: MessagesData, message: Message): MessagesData {
  return createNextState(data, (draft) => {
    for (const page of draft.pages) {
      const index = page.items.findIndex((item) => item.id === message.id);
      if (index >= 0) {
        replaceIfChanged(page.items, index, message);
        return;
      }
    }
    if (message.clientId !== null) {
      for (const page of draft.pages) {
        const index = page.items.findIndex((item) => item.clientId === message.clientId);
        if (index >= 0) {
          replaceIfChanged(page.items, index, message);
          return;
        }
      }
    }
    const newest = draft.pages[0];
    if (!newest) return;
    let at = newest.items.length;
    while (at > 0) {
      const before = newest.items[at - 1];
      if (before && compareMessages(before, message) <= 0) break;
      at -= 1;
    }
    newest.items.splice(at, 0, message);
  });
}

function replaceIfChanged(items: Message[], index: number, message: Message): void {
  const current = items[index];
  if (
    current &&
    current.id === message.id &&
    current.text === message.text &&
    current.clientId === message.clientId &&
    current.createdAt === message.createdAt &&
    current.readAt === message.readAt &&
    current.sender === message.sender &&
    current.conversationId === message.conversationId
  ) {
    return;
  }
  items[index] = message;
}

/**
 * `chat:read`: đặt `readAt` cho tin của **phía bên kia** người đọc, còn chưa đọc và gửi không muộn
 * hơn `readAt`. Khách đọc → tin của admin có "Đã xem".
 */
export function markRead(data: MessagesData, read: ChatReadBroadcast): MessagesData {
  const sender = read.reader === 'customer' ? 'admin' : 'customer';
  const readAt = timeOf(read.readAt);
  return createNextState(data, (draft) => {
    for (const page of draft.pages) {
      for (const item of page.items) {
        if (item.sender === sender && item.readAt === null && timeOf(item.createdAt) <= readAt) {
          item.readAt = read.readAt;
        }
      }
    }
  });
}

/** Áp các sự kiện của một hội thoại lên lịch sử của nó, theo thứ tự. */
export function applyToMessages(
  data: MessagesData,
  events: readonly ChatCacheEvent[],
): MessagesData {
  let next = data;
  for (const event of events) {
    next =
      event.kind === 'message' ? insertMessage(next, event.message) : markRead(next, event.read);
  }
  return next;
}

/** Mọi tin đã tải, cũ → mới. */
export function flattenMessages(data: MessagesData): Message[] {
  const result: Message[] = [];
  for (let index = data.pages.length - 1; index >= 0; index -= 1) {
    const page = data.pages[index];
    if (page) result.push(...page.items);
  }
  return result;
}

export type UnreadPolicy = {
  /** Hội thoại đang mở trong Inbox (`null` khi không ở Inbox). */
  activeConversationId: string | null;
  /** Trang Inbox đang hiển thị (tab không ẩn). */
  pageVisible: boolean;
};

/**
 * Vá danh sách hội thoại theo một lô (D-057):
 * - `chat:message`: tin cuối + `lastMessageAt` (chỉ khi không cũ hơn bản đang có); tin của khách
 *   tăng `unreadByAdmin` khi hội thoại **không** đang mở, **hoặc** trang đang ẩn;
 * - `chat:read`: bộ đếm của người đọc về 0.
 * Hội thoại chưa có trong danh sách → `unknownConversation` (thiếu tên khách, phải tải lại).
 */
export function patchConversations(
  list: ConversationListItem[],
  events: readonly ChatCacheEvent[],
  policy: UnreadPolicy,
): { next: ConversationListItem[]; unknownConversation: boolean } {
  let unknownConversation = false;
  const next = createNextState(list, (draft) => {
    for (const event of events) {
      const conversation = draft.find((item) => item.id === conversationOf(event));
      if (!conversation) {
        if (event.kind === 'message') unknownConversation = true;
        continue;
      }
      if (event.kind === 'read') {
        if (event.read.reader === 'admin') conversation.unreadByAdmin = 0;
        else conversation.unreadByCustomer = 0;
        continue;
      }
      const { message } = event;
      if (
        conversation.lastMessageAt === null ||
        timeOf(message.createdAt) >= timeOf(conversation.lastMessageAt)
      ) {
        conversation.lastMessageAt = message.createdAt;
        const text = truncatePreview(message.text);
        const preview = conversation.lastMessage;
        if (
          !preview ||
          preview.text !== text ||
          preview.sender !== message.sender ||
          preview.createdAt !== message.createdAt
        ) {
          conversation.lastMessage = { sender: message.sender, text, createdAt: message.createdAt };
        }
      }
      const isOpen = conversation.id === policy.activeConversationId && policy.pageVisible;
      if (message.sender === 'customer' && !isOpen) conversation.unreadByAdmin += 1;
    }
  });
  return { next, unknownConversation };
}

/** Đặt `unreadByAdmin = 0` (admin vừa gửi `chat:read`); không đổi → cùng tham chiếu. */
export function clearUnread(
  list: ConversationListItem[],
  conversationId: string,
): ConversationListItem[] {
  return createNextState(list, (draft) => {
    const conversation = draft.find((item) => item.id === conversationId);
    if (conversation) conversation.unreadByAdmin = 0;
  });
}

/** Tin mới nhất trước (`lastMessageAt` giảm dần, chưa có tin xuống cuối, rồi `id` giảm dần) như server. */
export function sortConversations(list: readonly ConversationListItem[]): ConversationListItem[] {
  return [...list].sort((a, b) => {
    if (a.lastMessageAt !== b.lastMessageAt) {
      if (a.lastMessageAt === null) return 1;
      if (b.lastMessageAt === null) return -1;
      const byTime = timeOf(b.lastMessageAt) - timeOf(a.lastMessageAt);
      if (byTime !== 0) return byTime;
    }
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}
