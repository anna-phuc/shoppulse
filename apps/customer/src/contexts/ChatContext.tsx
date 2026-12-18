'use client';

import { LIMITS, type Conversation, type MessagesPage } from '@shoppulse/shared-types';
import { useEffect, useLayoutEffect, useReducer, useState, type ReactNode } from 'react';

import { requestJson } from '@/hooks/requestJson';
import { useReconnected, useResyncRequired, useSocketEvent } from '@/hooks/useSocketEvent';

import { useAuth, useAuthSession } from './AuthContext';
import {
  ChatController,
  MESSAGES_PAGE_SIZE,
  type ChatDispatchValue,
} from './ChatContext.controller';
import { chatReducer, initialChatState, needsHistory, type ChatState } from './ChatContext.reducer';
import { useConnectionStatus, useSocket } from './SocketContext';
import { createStrictContext, useStrictContext } from './strictContext';

export type { ChatDispatchValue } from './ChatContext.controller';

const ChatStateContext = createStrictContext<ChatState>('ChatStateContext');
const ChatDispatchContext = createStrictContext<ChatDispatchValue>('ChatDispatchContext');

/**
 * Chat của khách (T19, D-107, D-117, D-121): `useReducer` + hai context tách đôi.
 * - `ChatStateContext`: state, đổi mỗi tin mới/mỗi phím gõ; chỉ phần hiển thị của widget dùng.
 * - `ChatDispatchContext`: `{ dispatch, openChat, closeChat, send, … }` tạo **một lần** (`ChatController`), nên
 *   AppBar, BottomNav, nút gửi… không render lại khi có tin mới.
 *
 * Provider làm mọi việc với server: `/me/conversation` khi đăng nhập (badge chưa đọc), trang tin mới nhất khi
 * cần (lười), nghe `chat:*`/`presence:admins` ngay từ lúc mount (presence tới ngay khi socket nối), gửi
 * `chat:read` khi có tin chưa đọc mà khách đang nhìn và socket đã nối.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { apiFetch } = useAuthSession();
  const socket = useSocket();
  // Chỉ cần biết "đã nối" để gửi `chat:read` (emit khi chưa nối bị bỏ, D-050). Provider render lại khi mạng chập
  // chờn nhưng hai value bên dưới không đổi, nên không consumer nào render theo.
  const connected = useConnectionStatus().status === 'connected';
  const [controller] = useState(() => new ChatController({ dispatch, socket, apiFetch }));

  useLayoutEffect(() => {
    controller.sync(state);
  });

  useEffect(() => {
    // Đổi người dùng (đăng xuất, đăng nhập tài khoản khác): bỏ state của phiên trước.
    dispatch({ type: 'reset' });
    controller.reset();
  }, [userId, controller]);

  useEffect(() => () => controller.reset(), [controller]);

  // Hội thoại: ngay khi đăng nhập (badge), lại khi "Thử lại" hoặc resync (`conversationKey`).
  const { conversationKey } = state;
  useEffect(() => {
    if (userId === null) return;
    const request = new AbortController();
    void requestJson<Conversation>(apiFetch, '/me/conversation', request.signal).then((result) => {
      if (result.kind === 'aborted' || request.signal.aborted) return;
      dispatch(
        result.kind === 'ok'
          ? { type: 'conversationLoaded', key: conversationKey, conversation: result.data }
          : { type: 'conversationFailed', key: conversationKey },
      );
    });
    return () => {
      request.abort();
    };
  }, [userId, conversationKey, apiFetch]);

  // Trang tin mới nhất (lười): mở widget lần đầu, tin đầu tiên, "Thử lại", resync.
  const wantHistory = needsHistory(state);
  const { conversationId, historyKey } = state;
  useEffect(() => {
    if (!wantHistory || conversationId === null) return;
    const request = new AbortController();
    const query = new URLSearchParams({ limit: String(MESSAGES_PAGE_SIZE) });
    void requestJson<MessagesPage>(
      apiFetch,
      `/conversations/${encodeURIComponent(conversationId)}/messages?${query.toString()}`,
      request.signal,
    ).then((result) => {
      if (result.kind === 'aborted' || request.signal.aborted) return;
      dispatch(
        result.kind === 'ok'
          ? { type: 'historyLoaded', key: historyKey, page: result.data }
          : { type: 'historyFailed', key: historyKey },
      );
    });
    return () => {
      request.abort();
    };
  }, [wantHistory, conversationId, historyKey, apiFetch]);

  useSocketEvent('chat:message', ({ payload }) => {
    dispatch({ type: 'messageReceived', message: payload });
  });
  useSocketEvent('chat:typing', ({ payload }) => {
    // Chỉ "shop đang gõ"; typing của chính khách (tab khác) không hiện.
    if (payload.sender !== 'admin') return;
    dispatch({ type: 'typingChanged', isTyping: payload.isTyping });
  });
  useSocketEvent('chat:read', ({ payload }) => {
    dispatch({ type: 'readReceived', reader: payload.reader, readAt: payload.readAt });
  });
  useSocketEvent('presence:admins', ({ payload }) => {
    dispatch({ type: 'presenceChanged', online: payload.online });
  });
  useResyncRequired(() => {
    dispatch({ type: 'resyncRequired' });
  });
  // D-123: hội thoại hoặc trang tin mới nhất lỗi lần đầu → socket nối lại thì tải lại đúng phần lỗi (`retryLoad`).
  // Trang tin cũ hơn lỗi (`olderStatus`) đã có tin, không đụng.
  const { conversationStatus, loading } = state;
  useReconnected(() => {
    if (conversationStatus === 'error' || loading === 'error') dispatch({ type: 'retryLoad' });
  });

  // "Shop đang gõ…" tự tắt nếu không nhận `false` (mỗi `true` khởi động lại hẹn giờ, như T15).
  const { typingFromShop, typingToken } = state;
  useEffect(() => {
    if (!typingFromShop) return;
    const timer = setTimeout(() => {
      dispatch({ type: 'typingExpired', token: typingToken });
    }, LIMITS.TYPING_TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [typingFromShop, typingToken]);

  // Đóng widget (bất kể đóng bằng cách nào) → thôi báo "đang gõ".
  const { open } = state;
  useEffect(() => {
    if (!open) controller.typing.stop();
  }, [open, controller]);

  useEffect(() => {
    const onVisibility = () => {
      dispatch({ type: 'visibilityChanged', visible: document.visibilityState === 'visible' });
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const { readPending, pageVisible } = state;
  useEffect(() => {
    if (!readPending || conversationId === null || !connected || !pageVisible) return;
    socket.emit('chat:read', { conversationId });
    dispatch({ type: 'readSent' });
  }, [readPending, conversationId, connected, pageVisible, socket]);

  return (
    <ChatDispatchContext value={controller.api}>
      <ChatStateContext value={state}>{children}</ChatStateContext>
    </ChatDispatchContext>
  );
}

export function useChatState(): ChatState {
  return useStrictContext(ChatStateContext, 'useChatState', 'ChatProvider');
}

export function useChatDispatch(): ChatDispatchValue {
  return useStrictContext(ChatDispatchContext, 'useChatDispatch', 'ChatProvider');
}
