import type { TypedStartListening, UnknownAction } from '@reduxjs/toolkit';
import { QueryStatus } from '@reduxjs/toolkit/query';

import { eventsReceived } from '@/socket/socketActions';
import type { RootState } from '@/store';

import { chatCacheWrites, replayOnMessages } from './chatCacheWrites';
import { messageAcked } from './chatSlice';
import { inboxApi } from './inboxApi';
import { chatCacheEvents, conversationOf, type ChatCacheEvent } from './messageCache';

/**
 * Listener **toàn cục** của Inbox (D-057): chỉ vá cache `getConversations` / `getMessages` theo
 * `chat:message`, `chat:read` và tin vừa được ack. Toàn cục vì cache còn giữ 60 giây sau khi rời
 * trang; không có entry thì không làm gì. Gửi `chat:read` và typing **không** nằm ở đây: chúng chỉ
 * có nghĩa khi Inbox đang mở (`useInboxRealtime`, gắn theo vòng đời trang).
 *
 * Sự kiện tới khi `getMessages` của hội thoại đang có request bay được giữ lại (mỗi store một bộ
 * đệm, trong closure này) và phát lại ngay khi request đó hạ cánh: `fetchNextPage`/refetch ghi đè
 * cả `data` bằng ảnh chụp lúc bắt đầu, nên không phát lại thì tin vừa chèn biến mất.
 */
export function registerInboxListeners(startListening: TypedStartListening<RootState>) {
  const heldForReplay = new Map<string, ChatCacheEvent[]>();

  const apply = (
    events: readonly ChatCacheEvent[],
    state: RootState,
    dispatch: (action: UnknownAction) => unknown,
  ) => {
    if (events.length === 0) return;
    const { actions, pendingConversations } = chatCacheWrites(state, events);
    for (const conversationId of pendingConversations) {
      const held = heldForReplay.get(conversationId) ?? [];
      held.push(...events.filter((event) => conversationOf(event) === conversationId));
      heldForReplay.set(conversationId, held);
    }
    for (const action of actions) dispatch(action);
  };

  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      apply(chatCacheEvents(action.payload.events), listenerApi.getState(), listenerApi.dispatch);
    },
  });

  startListening({
    actionCreator: messageAcked,
    effect: (action, listenerApi) => {
      apply(
        [{ kind: 'message', message: action.payload }],
        listenerApi.getState(),
        listenerApi.dispatch,
      );
    },
  });

  /** Request `getMessages` của một hội thoại vừa xong (thành công hoặc lỗi): phát lại sự kiện đã giữ. */
  const release = (
    conversationId: string,
    state: RootState,
    dispatch: (action: UnknownAction) => unknown,
  ) => {
    const held = heldForReplay.get(conversationId);
    if (!held) return;
    // Còn request khác của entry này đang bay: giữ tiếp tới request cuối.
    if (
      inboxApi.endpoints.getMessages.select(conversationId)(state).status === QueryStatus.pending
    ) {
      return;
    }
    heldForReplay.delete(conversationId);
    const write = replayOnMessages(state, conversationId, held);
    if (write) dispatch(write);
  };

  startListening({
    matcher: inboxApi.endpoints.getMessages.matchFulfilled,
    effect: (action, listenerApi) => {
      release(action.meta.arg.originalArgs, listenerApi.getState(), listenerApi.dispatch);
    },
  });

  startListening({
    matcher: inboxApi.endpoints.getMessages.matchRejected,
    effect: (action, listenerApi) => {
      release(action.meta.arg.originalArgs, listenerApi.getState(), listenerApi.dispatch);
    },
  });
}
