'use client';

import { LIMITS } from '@shoppulse/shared-types';
import { addListener } from '@reduxjs/toolkit';
import { useEffect } from 'react';

import { eventsReceived } from '@/socket/socketActions';
import type { AppDispatch, RootState } from '@/store';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import {
  activeConversationChanged,
  pageVisibilityChanged,
  typingChanged,
  typingReset,
} from './chatSlice';
import { markConversationRead } from './chatThunks';
import { inboxApi } from './inboxApi';

const addAppListener = addListener.withTypes<RootState, AppDispatch>();

const isPageVisible = () => document.visibilityState === 'visible';

/**
 * Phần realtime **gắn theo vòng đời trang Inbox** (D-057). Listener cache nằm ở store
 * (`inboxListeners`); hook này chỉ lo việc có nghĩa khi trang đang mở:
 * - `activeConversationId` và cờ trang hiển thị trong `chatSlice` (T16 đọc để biết có đang ở
 *   Inbox, đúng hội thoại hay không);
 * - mở hội thoại có unread, trang đang hiện → `chat:read`; tab ẩn thì chờ tới khi hiện lại;
 * - tin của khách tới hội thoại đang mở khi trang hiện → `chat:read`;
 * - "Khách đang gõ…": bật theo `chat:typing`, tự tắt sau `TYPING_TIMEOUT_MS` nếu không có `false`
 *   (mỗi `true` khởi động lại hẹn giờ), tắt ngay khi khách gửi tin.
 * Unmount: gỡ listener, huỷ mọi hẹn giờ, xoá typing, `activeConversationId = null`.
 */
export function useInboxRealtime(activeConversationId: string | null) {
  const dispatch = useAppDispatch();
  const pageVisible = useAppSelector((state) => state.chat.pageVisible);
  const activeUnread = useAppSelector((state) => {
    if (activeConversationId === null) return 0;
    const list = inboxApi.endpoints.getConversations.select()(state).data;
    return list?.find((item) => item.id === activeConversationId)?.unreadByAdmin ?? 0;
  });

  useEffect(() => {
    dispatch(activeConversationChanged(activeConversationId));
  }, [dispatch, activeConversationId]);

  // Mở hội thoại có unread, hoặc tab hiện lại khi hội thoại đang mở có tin chưa đọc.
  useEffect(() => {
    if (activeConversationId !== null && pageVisible && activeUnread > 0) {
      dispatch(markConversationRead(activeConversationId));
    }
  }, [dispatch, activeConversationId, pageVisible, activeUnread]);

  useEffect(() => {
    const sync = () => {
      dispatch(pageVisibilityChanged(isPageVisible()));
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
    };
  }, [dispatch]);

  useEffect(() => {
    const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const stopTyping = (conversationId: string) => {
      const timer = typingTimers.get(conversationId);
      if (timer === undefined) return;
      clearTimeout(timer);
      typingTimers.delete(conversationId);
      dispatch(typingChanged({ conversationId, isTyping: false }));
    };

    const unsubscribe = dispatch(
      addAppListener({
        actionCreator: eventsReceived,
        effect: (action, listenerApi) => {
          const { activeConversationId: active, pageVisible: visible } =
            listenerApi.getState().chat;
          let readActive = false;
          for (const item of action.payload.events) {
            if (item.event === 'chat:typing') {
              const { conversationId, sender, isTyping } = item.envelope.payload;
              if (sender !== 'customer') continue;
              if (!isTyping) {
                stopTyping(conversationId);
                continue;
              }
              const previous = typingTimers.get(conversationId);
              if (previous !== undefined) clearTimeout(previous);
              else dispatch(typingChanged({ conversationId, isTyping: true }));
              typingTimers.set(
                conversationId,
                setTimeout(() => {
                  stopTyping(conversationId);
                }, LIMITS.TYPING_TIMEOUT_MS),
              );
            } else if (item.event === 'chat:message') {
              const message = item.envelope.payload;
              if (message.sender !== 'customer') continue;
              stopTyping(message.conversationId);
              if (message.conversationId === active && visible) readActive = true;
            }
          }
          if (readActive && active !== null) dispatch(markConversationRead(active));
        },
      }),
    );

    return () => {
      unsubscribe();
      for (const timer of typingTimers.values()) clearTimeout(timer);
      typingTimers.clear();
      dispatch(typingReset());
      dispatch(activeConversationChanged(null));
      dispatch(pageVisibilityChanged(true));
    };
  }, [dispatch]);
}
