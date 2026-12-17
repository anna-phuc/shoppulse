import type { ConversationListItem } from '@shoppulse/shared-types';
import type { UnknownAction } from '@reduxjs/toolkit';
import { QueryStatus } from '@reduxjs/toolkit/query';

import type { RootState } from '@/store';

import { CONVERSATIONS_TAG, inboxApi, messagesTag } from './inboxApi';
import {
  applyToMessages,
  conversationOf,
  patchConversations,
  type ChatCacheEvent,
  type MessagesData,
} from './messageCache';

/** Ghi đè `data`, giữ nguyên trạng thái request và hẹn giờ dọn cache (như D-053). */
const UPSERT_OPTIONS = { keepRequestState: true, keepUnusedDataTimer: true } as const;

/**
 * Các action ghi cache cho một lô sự kiện chat (hoặc tin vừa nhận qua ack): **tối đa một**
 * `upsertQueryEntries` cho mọi entry (D-056), cộng tối đa một `invalidateTags`.
 *
 * Invalidate khi:
 * - hội thoại chưa có trong danh sách (thiếu `customerName` để dựng dòng) → `Conversation/LIST`;
 * - entry đang có request bay (tải lần đầu, `fetchNextPage`, refetch). Request đó ghi đè cả `data`
 *   bằng ảnh chụp cũ, nên tin vừa chèn có thể mất; `invalidationBehavior: 'delayed'` tải lại sau
 *   khi nó hạ cánh (D-057).
 */
export function chatCacheWrites(
  state: RootState,
  events: readonly ChatCacheEvent[],
): UnknownAction[] {
  if (events.length === 0) return [];
  const tags: (typeof CONVERSATIONS_TAG | ReturnType<typeof messagesTag>)[] = [];
  // `getConversations` không có tham số nên có tối đa một entry.
  let conversationWrite:
    { endpointName: 'getConversations'; arg: undefined; value: ConversationListItem[] } | undefined;
  const messageWrites: { endpointName: 'getMessages'; arg: string; value: MessagesData }[] = [];

  const hasMessage = events.some((event) => event.kind === 'message');
  for (const entry of inboxApi.util.selectEntriesForEndpoint(state, 'getConversations')) {
    if (!entry.data) {
      if (hasMessage && entry.status === QueryStatus.pending) tags.push(CONVERSATIONS_TAG);
      continue;
    }
    const { next, unknownConversation } = patchConversations(entry.data, events, {
      activeConversationId: state.chat.activeConversationId,
      pageVisible: state.chat.pageVisible,
    });
    if (unknownConversation) tags.push(CONVERSATIONS_TAG);
    if (next !== entry.data) {
      conversationWrite = { endpointName: 'getConversations', arg: undefined, value: next };
    }
  }

  for (const entry of inboxApi.util.selectEntriesForEndpoint(state, 'getMessages')) {
    const conversationId = entry.originalArgs;
    const own = events.filter((event) => conversationOf(event) === conversationId);
    if (own.length === 0) continue;
    if (entry.status === QueryStatus.pending) tags.push(messagesTag(conversationId));
    const data: MessagesData | undefined = entry.data;
    if (!data) continue;
    const next = applyToMessages(data, own);
    if (next !== data) {
      messageWrites.push({ endpointName: 'getMessages', arg: conversationId, value: next });
    }
  }

  const actions: UnknownAction[] = [];
  // Một action cho cả hai endpoint. Kiểu của `upsertQueryEntries` không nhận mảng trộn entry thường
  // và entry infinite (điều kiện trên union cho `never`), nên khai báo tuple tường minh.
  if (conversationWrite) {
    actions.push(
      inboxApi.util.upsertQueryEntries<['getConversations', ...'getMessages'[]]>(
        [conversationWrite, ...messageWrites],
        UPSERT_OPTIONS,
      ),
    );
  } else if (messageWrites.length > 0) {
    actions.push(inboxApi.util.upsertQueryEntries(messageWrites, UPSERT_OPTIONS));
  }
  if (tags.length > 0) actions.push(inboxApi.util.invalidateTags(tags));
  return actions;
}
