import type { ConversationListItem } from '@shoppulse/shared-types';
import type { UnknownAction } from '@reduxjs/toolkit';
import { QueryStatus } from '@reduxjs/toolkit/query';

import type { RootState } from '@/store';

import { CONVERSATIONS_TAG, inboxApi } from './inboxApi';
import {
  applyToMessages,
  conversationOf,
  patchConversations,
  type ChatCacheEvent,
  type MessagesData,
} from './messageCache';

/** Ghi đè `data`, giữ nguyên trạng thái request và hẹn giờ dọn cache (như D-053). */
export const UPSERT_OPTIONS = { keepRequestState: true, keepUnusedDataTimer: true } as const;

type MessagesWrite = { endpointName: 'getMessages'; arg: string; value: MessagesData };

export type ChatCacheWrites = {
  /** Tối đa một `upsertQueryEntries` (D-056) và một `invalidateTags`. */
  actions: UnknownAction[];
  /**
   * Hội thoại có request `getMessages` đang bay (tải lần đầu, `fetchNextPage`, refetch). Request đó
   * ghi đè cả `data` bằng ảnh chụp lúc bắt đầu, nên sự kiện của các hội thoại này phải được áp lại
   * khi nó hạ cánh (listener giữ lại rồi phát lại, D-057).
   */
  pendingConversations: string[];
};

/**
 * Các action ghi cache cho sự kiện chat (một lô realtime hoặc tin vừa nhận qua ack).
 *
 * - `getConversations`: tin cuối, unread, `chat:read`. Hội thoại chưa có trong danh sách (thiếu
 *   `customerName`) hoặc danh sách đang tải lần đầu → invalidate `Conversation/LIST`. Không phát
 *   lại sự kiện lên danh sách: `unreadByAdmin += 1` không lặp lại an toàn được, server trả đúng số.
 * - `getMessages`: chèn tin (khớp id rồi `clientId`), đánh dấu đã xem. Lặp lại an toàn, nên entry
 *   đang có request bay được vá luôn (nếu có data) **và** báo lại để phát lại khi request hạ cánh.
 */
export function chatCacheWrites(
  state: RootState,
  events: readonly ChatCacheEvent[],
): ChatCacheWrites {
  const result: ChatCacheWrites = { actions: [], pendingConversations: [] };
  if (events.length === 0) return result;
  let reloadConversations = false;
  // `getConversations` không có tham số nên có tối đa một entry.
  let conversationWrite:
    { endpointName: 'getConversations'; arg: undefined; value: ConversationListItem[] } | undefined;
  const messageWrites: MessagesWrite[] = [];

  const hasMessage = events.some((event) => event.kind === 'message');
  for (const entry of inboxApi.util.selectEntriesForEndpoint(state, 'getConversations')) {
    if (!entry.data) {
      if (hasMessage && entry.status === QueryStatus.pending) reloadConversations = true;
      continue;
    }
    const { next, unknownConversation } = patchConversations(entry.data, events, {
      activeConversationId: state.chat.activeConversationId,
      pageVisible: state.chat.pageVisible,
    });
    if (unknownConversation) reloadConversations = true;
    if (next !== entry.data) {
      conversationWrite = { endpointName: 'getConversations', arg: undefined, value: next };
    }
  }

  for (const entry of inboxApi.util.selectEntriesForEndpoint(state, 'getMessages')) {
    const conversationId = entry.originalArgs;
    const own = events.filter((event) => conversationOf(event) === conversationId);
    if (own.length === 0) continue;
    if (entry.status === QueryStatus.pending) result.pendingConversations.push(conversationId);
    const data: MessagesData | undefined = entry.data;
    if (!data) continue;
    const next = applyToMessages(data, own);
    if (next !== data) {
      messageWrites.push({ endpointName: 'getMessages', arg: conversationId, value: next });
    }
  }

  // Một action cho cả hai endpoint. Kiểu của `upsertQueryEntries` không nhận mảng trộn entry thường
  // và entry infinite (điều kiện trên union cho `never`), nên khai báo tuple tường minh.
  if (conversationWrite) {
    result.actions.push(
      inboxApi.util.upsertQueryEntries<['getConversations', ...'getMessages'[]]>(
        [conversationWrite, ...messageWrites],
        UPSERT_OPTIONS,
      ),
    );
  } else if (messageWrites.length > 0) {
    result.actions.push(inboxApi.util.upsertQueryEntries(messageWrites, UPSERT_OPTIONS));
  }
  if (reloadConversations) result.actions.push(inboxApi.util.invalidateTags([CONVERSATIONS_TAG]));
  return result;
}

/** Phát lại sự kiện đã giữ lên lịch sử vừa tải xong của một hội thoại; không đổi gì → `null`. */
export function replayOnMessages(
  state: RootState,
  conversationId: string,
  events: readonly ChatCacheEvent[],
): UnknownAction | null {
  const data = inboxApi.endpoints.getMessages.select(conversationId)(state).data;
  if (!data) return null;
  const next = applyToMessages(data, events);
  if (next === data) return null;
  return inboxApi.util.upsertQueryEntries(
    [{ endpointName: 'getMessages', arg: conversationId, value: next }],
    UPSERT_OPTIONS,
  );
}
