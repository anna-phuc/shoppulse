import type { TypedStartListening } from '@reduxjs/toolkit';

import { eventsReceived } from '@/socket/socketActions';
import type { RootState } from '@/store';

import { chatCacheWrites } from './chatCacheWrites';
import { chatCacheEvents } from './messageCache';

/**
 * Listener **toàn cục** của Inbox (D-057): chỉ vá cache `getConversations` / `getMessages` theo
 * `chat:message` và `chat:read`. Toàn cục vì cache còn giữ 60 giây sau khi rời trang; không có
 * entry thì không làm gì. Gửi `chat:read` và typing **không** nằm ở đây: chúng chỉ có nghĩa khi
 * Inbox đang mở (`useInboxRealtime`, gắn theo vòng đời trang).
 */
export function registerInboxListeners(startListening: TypedStartListening<RootState>) {
  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      const events = chatCacheEvents(action.payload.events);
      if (events.length === 0) return;
      for (const write of chatCacheWrites(listenerApi.getState(), events)) {
        listenerApi.dispatch(write);
      }
    },
  });
}
