import type { ErrorCode, Message } from '@shoppulse/shared-types';
import { createAction, createSelector, createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { eventsReceived } from '@/socket/socketActions';

/** Tin đang chờ ack của `chat:send`, hoặc đã lỗi (D-057: nằm ngoài cache RTK Query). */
export type OutboxEntry = {
  conversationId: string;
  /** Nội dung đã trim, gửi lại đúng chuỗi này. */
  text: string;
  /** Giờ client lúc bấm gửi (chỉ để sắp xếp và nhóm theo ngày). */
  createdAt: string;
  status: 'sending' | 'failed';
  errorCode?: ErrorCode;
  errorMessage?: string;
};

export type ChatState = {
  /** Hội thoại đang mở trong Inbox; `null` khi không ở Inbox (T16 dựa vào đây). */
  activeConversationId: string | null;
  /** Trang Inbox đang hiển thị (tab không ẩn). Ẩn → không coi tin mới là đã đọc (D-057). */
  pageVisible: boolean;
  /** "Khách đang gõ…" theo hội thoại; chỉ được ghi khi Inbox đang mở. */
  typing: Record<string, boolean>;
  /** Nháp theo hội thoại; chuỗi rỗng thì không giữ key. */
  drafts: Record<string, string>;
  outbox: Record<string, OutboxEntry>;
};

export const initialChatState: ChatState = {
  activeConversationId: null,
  pageVisible: true,
  typing: {},
  drafts: {},
  outbox: {},
};

/**
 * Ack `ok` của `chat:send`: tin thật server đã lưu. Listener Inbox ghi tin vào cache qua cùng đường
 * với `chat:message` (khớp id rồi `clientId`), nên thứ tự ack/sự kiện nào cũng không tạo bản trùng.
 */
export const messageAcked = createAction<Message>('chat/messageAcked');

const chatSlice = createSlice({
  name: 'chat',
  initialState: initialChatState,
  reducers: {
    activeConversationChanged(state, action: PayloadAction<string | null>) {
      state.activeConversationId = action.payload;
    },
    pageVisibilityChanged(state, action: PayloadAction<boolean>) {
      state.pageVisible = action.payload;
    },
    typingChanged(state, action: PayloadAction<{ conversationId: string; isTyping: boolean }>) {
      const { conversationId, isTyping } = action.payload;
      if (isTyping) state.typing[conversationId] = true;
      else delete state.typing[conversationId];
    },
    typingReset(state) {
      state.typing = {};
    },
    draftChanged(state, action: PayloadAction<{ conversationId: string; text: string }>) {
      const { conversationId, text } = action.payload;
      if (text === '') delete state.drafts[conversationId];
      else state.drafts[conversationId] = text;
    },
    outboxAdded(
      state,
      action: PayloadAction<{
        clientId: string;
        conversationId: string;
        text: string;
        createdAt: string;
      }>,
    ) {
      const { clientId, ...entry } = action.payload;
      state.outbox[clientId] = { ...entry, status: 'sending' };
    },
    /** "Gửi lại": về `sending`, giữ nguyên nội dung và `clientId`. */
    outboxRetrying(state, action: PayloadAction<string>) {
      const entry = state.outbox[action.payload];
      if (!entry) return;
      entry.status = 'sending';
      delete entry.errorCode;
      delete entry.errorMessage;
    },
    /**
     * Ack lỗi. Chỉ áp khi tin **còn** trong outbox: `chat:message` của chính tin này có thể đã tới
     * trước (ack hết giờ nhưng server đã lưu) và xoá mục, khi đó tin đã gửi, không được báo lỗi.
     */
    outboxFailed(
      state,
      action: PayloadAction<{ clientId: string; code: ErrorCode; message: string }>,
    ) {
      const entry = state.outbox[action.payload.clientId];
      if (!entry) return;
      entry.status = 'failed';
      entry.errorCode = action.payload.code;
      entry.errorMessage = action.payload.message;
    },
    /** Ack `ok`, hoặc người dùng bỏ tin lỗi ("Xoá"). */
    outboxRemoved(state, action: PayloadAction<string>) {
      delete state.outbox[action.payload];
    },
  },
  extraReducers: (builder) => {
    // Tin thật của chính mục outbox đã tới qua realtime: bỏ mục, tin hiện từ cache (khớp `clientId`).
    builder.addCase(eventsReceived, (state, action) => {
      for (const item of action.payload.events) {
        if (item.event !== 'chat:message') continue;
        const { clientId } = item.envelope.payload;
        if (clientId !== null && clientId in state.outbox) delete state.outbox[clientId];
      }
    });
  },
});

export const {
  activeConversationChanged,
  pageVisibilityChanged,
  typingChanged,
  typingReset,
  draftChanged,
  outboxAdded,
  outboxRetrying,
  outboxFailed,
  outboxRemoved,
} = chatSlice.actions;

export const chatReducer = chatSlice.reducer;

type WithChat = { chat: ChatState };

export const selectDraft = (state: WithChat, conversationId: string): string =>
  state.chat.drafts[conversationId] ?? '';

export const selectIsTyping = (state: WithChat, conversationId: string): boolean =>
  state.chat.typing[conversationId] === true;

export type OutboxItem = OutboxEntry & { clientId: string };

/** Mục outbox của một hội thoại, theo thứ tự gửi. */
export const selectOutboxFor = createSelector(
  [
    (state: WithChat) => state.chat.outbox,
    (_state: WithChat, conversationId: string) => conversationId,
  ],
  (outbox, conversationId): OutboxItem[] =>
    Object.entries(outbox)
      .filter(([, entry]) => entry.conversationId === conversationId)
      .map(([clientId, entry]) => ({ clientId, ...entry }))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
);
