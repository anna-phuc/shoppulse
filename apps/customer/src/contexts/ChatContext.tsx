'use client';

import { useEffect, useMemo, useReducer, type Dispatch, type ReactNode } from 'react';

import { useAuth } from './AuthContext';
import {
  chatReducer,
  initialChatState,
  type ChatAction,
  type ChatState,
} from './ChatContext.reducer';
import { createStrictContext, useStrictContext } from './strictContext';

export type ChatDispatchValue = {
  dispatch: Dispatch<ChatAction>;
  /** Mở widget chat; `prefill` điền sẵn bản nháp (ví dụ "Đơn SP1024: ", T18). */
  openChat: (prefill?: string) => void;
  closeChat: () => void;
};

const ChatStateContext = createStrictContext<ChatState>('ChatStateContext');
const ChatDispatchContext = createStrictContext<ChatDispatchValue>('ChatDispatchContext');

/**
 * State chat bằng `useReducer`, tách hai context (D-107, D-117): nút "Chat", nút gửi… chỉ cần
 * `ChatDispatchContext` (value tạo một lần từ `dispatch` vốn ổn định), nên không re-render mỗi khi có
 * tin mới; chỉ phần hiển thị dùng `ChatStateContext`.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const { user } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    // Đổi người dùng (đăng xuất, đăng nhập tài khoản khác): bỏ state của phiên trước.
    dispatch({ type: 'reset' });
  }, [userId]);

  const actions = useMemo<ChatDispatchValue>(
    () => ({
      dispatch,
      openChat: (prefill) => {
        dispatch({ type: 'opened', prefill });
      },
      closeChat: () => {
        dispatch({ type: 'closed' });
      },
    }),
    [dispatch],
  );

  return (
    <ChatDispatchContext value={actions}>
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
