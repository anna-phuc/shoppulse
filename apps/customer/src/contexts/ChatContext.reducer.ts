import type { Conversation, Message, MessagesPage, Role } from '@shoppulse/shared-types';

import { compareMessages, mergeLatestPage, mergeOlderPage } from './ChatContext.selectors';

/** Tin khách đang gửi hoặc gửi lỗi: state của client, nằm ngoài `messages` (như Admin D-057). */
export type OutboxEntry = {
  clientId: string;
  text: string;
  /** Giờ máy lúc bấm gửi (chỉ để hiển thị). */
  createdAt: string;
  status: 'sending' | 'failed';
};

/**
 * Thông báo cho live region (trình đọc màn hình): tin mới của shop, hoặc một tin gửi lỗi. `seq` tăng mỗi lần để
 * UI phân biệt hai thông báo giống chữ. Tin tải từ lịch sử không được đọc.
 */
export type ChatNotice =
  { seq: number; kind: 'shopMessage'; text: string } | { seq: number; kind: 'sendFailed' };

/** `idle` = chưa tải (lười); `loading`; `ready`; `error`. */
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/** State chat (T19, D-121). Tên field của T19.md giữ nguyên; các field thêm có ghi lý do. */
export type ChatState = {
  /** Widget chat đang mở. */
  open: boolean;
  /** Hội thoại của khách (mỗi khách một, D-020); biết sau `/me/conversation` hoặc tin đầu tiên. */
  conversationId: string | null;
  /** Trạng thái `GET /me/conversation`. */
  conversationStatus: LoadStatus;
  /** Khoá lần tải hội thoại: tăng khi thử lại/resync; kết quả mang khoá khác bị bỏ. */
  conversationKey: number;
  /** Tin thật (đã lưu ở server), sắp (createdAt, id) tăng dần, không trùng id. */
  messages: readonly Message[];
  /** Còn tin cũ hơn `messages[0]` ở server. */
  hasMore: boolean;
  /**
   * Trang tin mới nhất. `idle` = chưa cần (lười): provider tải khi widget mở (`idle` + `open` hiển thị như đang
   * tải) hoặc khi tin đầu tiên tới (`messageReceived` chuyển sang `loading`).
   */
  loading: LoadStatus;
  /** Khoá lần tải trang mới nhất (thử lại, resync). */
  historyKey: number;
  /** Tải trang cũ hơn (cuộn lên). */
  olderStatus: 'idle' | 'loading' | 'error';
  typingFromShop: boolean;
  /** Tăng mỗi `chat:typing { isTyping: true }` của shop: hẹn giờ tự tắt khởi động lại. */
  typingToken: number;
  /** `presence:admins`; `null` khi chưa nhận (hiển thị như offline). */
  shopOnline: boolean | null;
  /** Số tin của shop chưa đọc (badge của Fab). */
  unread: number;
  /** Bản nháp trong ô nhập (giữ khi chuyển trang). */
  draft: string;
  outbox: readonly OutboxEntry[];
  /**
   * `lastMessageAt` của ảnh chụp `/me/conversation` gần nhất: tin của shop tạo **sau** mốc này chưa nằm trong
   * `unreadByCustomer` của ảnh chụp (`null`: hội thoại chưa có tin nào, hoặc chưa tải).
   */
  unreadSince: string | null;
  /** Mốc "shop đã đọc tới" từ `chat:read` của admin (watermark, không vá từng tin). */
  shopReadAt: string | null;
  /** Tab trình duyệt đang hiện (`visibilitychange`). */
  pageVisible: boolean;
  /** Có tin của shop cần báo `chat:read`; provider gửi khi đã kết nối rồi dispatch `readSent`. */
  readPending: boolean;
  liveNotice: ChatNotice | null;
};

export type ChatAction =
  | { type: 'opened'; prefill?: string | undefined }
  | { type: 'closed' }
  /** Đăng xuất / đổi người dùng: không để lại dữ liệu của phiên trước. */
  | { type: 'reset' }
  | { type: 'conversationLoaded'; key: number; conversation: Conversation }
  | { type: 'conversationFailed'; key: number }
  | { type: 'historyLoaded'; key: number; page: MessagesPage }
  | { type: 'historyFailed'; key: number }
  | { type: 'olderStarted' }
  | { type: 'olderLoaded'; before: string; page: MessagesPage }
  | { type: 'olderFailed'; before: string }
  /** "Thử lại" sau lỗi tải hội thoại hoặc trang mới nhất. */
  | { type: 'retryLoad' }
  /** `sync:since` không lấp được khoảng trống: tải lại hội thoại (unread) và trang mới nhất. */
  | { type: 'resyncRequired' }
  | { type: 'messageReceived'; message: Message }
  /** Gửi mới, hoặc gửi lại (cùng `clientId` với mục đang lỗi). */
  | { type: 'sendStarted'; clientId: string; text: string; createdAt: string }
  | { type: 'sendSucceeded'; clientId: string; message: Message }
  | { type: 'sendFailed'; clientId: string }
  /** "Xoá" một tin gửi lỗi (chỉ ở client). */
  | { type: 'sendDiscarded'; clientId: string }
  | { type: 'typingChanged'; isTyping: boolean }
  | { type: 'typingExpired'; token: number }
  | { type: 'presenceChanged'; online: boolean }
  | { type: 'readReceived'; reader: Role; readAt: string }
  | { type: 'readSent' }
  | { type: 'visibilityChanged'; visible: boolean }
  | { type: 'draftChanged'; text: string };

export const initialChatState: ChatState = {
  open: false,
  conversationId: null,
  conversationStatus: 'idle',
  conversationKey: 0,
  messages: [],
  hasMore: false,
  loading: 'idle',
  historyKey: 0,
  olderStatus: 'idle',
  typingFromShop: false,
  typingToken: 0,
  shopOnline: null,
  unread: 0,
  draft: '',
  outbox: [],
  unreadSince: null,
  shopReadAt: null,
  pageVisible: true,
  readPending: false,
  liveNotice: null,
};

/** Khách đang nhìn hội thoại: widget mở và tab đang hiện. Tin của shop tới lúc này là đã đọc. */
export function isReading(state: Pick<ChatState, 'open' | 'pageVisible'>): boolean {
  return state.open && state.pageVisible;
}

/**
 * Nháp khi mở bằng `openChat(prefill)`: nháp trống → prefill; nháp đã bắt đầu bằng prefill → giữ; nháp khác →
 * `prefill + nháp` (không xoá chữ khách đang gõ dở). Không tự cắt khi vượt 1.000 ký tự: ô nhập báo lỗi.
 */
export function applyPrefill(draft: string, prefill: string | undefined): string {
  if (prefill === undefined || prefill === '') return draft;
  if (draft.trim() === '') return prefill;
  if (draft.startsWith(prefill)) return draft;
  return prefill + draft;
}

/**
 * Tin của shop chưa đọc mà ảnh chụp hội thoại chưa tính: tạo **sau** `lastMessageAt` của ảnh chụp (`null` →
 * mọi tin). Tin tạo đúng mốc đó là tin cuối lúc server đọc, đã nằm trong `unreadByCustomer`.
 */
function isUncountedShopMessage(message: Message, since: string | null): boolean {
  return (
    message.sender === 'admin' &&
    message.readAt === null &&
    (since === null || message.createdAt > since)
  );
}

/** Thêm `count` tin chưa đọc của shop: đang đọc → chỉ cần báo `chat:read`; ngược lại tăng badge. */
function addUnread(state: ChatState, count: number): ChatState {
  if (count === 0) return state;
  if (isReading(state)) return state.readPending ? state : { ...state, readPending: true };
  return { ...state, unread: state.unread + count };
}

/** Bắt đầu đọc (mở widget, hoặc tab hiện lại khi đang mở): badge về 0 và báo `chat:read` nếu có tin chưa đọc. */
function startReading(state: ChatState): ChatState {
  if (!isReading(state) || state.unread === 0) return state;
  return { ...state, unread: 0, readPending: true };
}

/** Tin của hội thoại khác (phiên trước, dữ liệu lạ) bị bỏ. */
function belongs(state: ChatState, message: Message): boolean {
  return state.conversationId === null || message.conversationId === state.conversationId;
}

/** Số tin mới (chưa có trong `before`) của shop mà ảnh chụp hội thoại chưa tính. */
function countNewUnread(
  before: readonly Message[],
  after: readonly Message[],
  since: string | null,
): number {
  if (after === before) return 0;
  const known = new Set(before.map((message) => message.id));
  return after.filter((message) => !known.has(message.id) && isUncountedShopMessage(message, since))
    .length;
}

/** Chèn một tin thật theo thứ tự; đã có id → trả lại mảng cũ. */
function insertMessage(messages: readonly Message[], message: Message): readonly Message[] {
  if (messages.some((item) => item.id === message.id)) return messages;
  const index = messages.findIndex((item) => compareMessages(message, item) < 0);
  if (index === -1) return [...messages, message];
  return [...messages.slice(0, index), message, ...messages.slice(index)];
}

/** Tin thật tới (sự kiện hoặc ack): chèn và bỏ mục outbox cùng `clientId` (thay thế, không thêm). */
function receiveMessage(state: ChatState, message: Message): ChatState {
  if (!belongs(state, message)) return state;
  const messages = insertMessage(state.messages, message);
  const outbox =
    message.clientId !== null && state.outbox.some((entry) => entry.clientId === message.clientId)
      ? state.outbox.filter((entry) => entry.clientId !== message.clientId)
      : state.outbox;
  if (messages === state.messages && outbox === state.outbox) return state;

  let next: ChatState = {
    ...state,
    messages,
    outbox,
    conversationId: state.conversationId ?? message.conversationId,
  };
  if (messages !== state.messages && message.sender === 'admin') {
    // Tin của shop tắt "đang gõ" ngay (như T15) và được đọc lên.
    next = {
      ...next,
      typingFromShop: false,
      liveNotice: {
        seq: (state.liveNotice?.seq ?? 0) + 1,
        kind: 'shopMessage',
        text: message.text,
      },
    };
    // Chưa có ảnh chụp hội thoại → đếm mọi tin; `conversationLoaded` sẽ tính lại từ đầu.
    const counted =
      message.readAt === null &&
      (state.conversationStatus !== 'ready' || isUncountedShopMessage(message, state.unreadSince));
    next = addUnread(next, counted ? 1 : 0);
  }
  // Lười: tin đầu tiên tới khi chưa tải lịch sử → tải trang mới nhất (gộp với tin vừa nhận).
  if (next.loading === 'idle') next = { ...next, loading: 'loading' };
  return next;
}

function setOutboxStatus(
  state: ChatState,
  index: number,
  status: OutboxEntry['status'],
): ChatState {
  return {
    ...state,
    outbox: state.outbox.map((entry, i) => (i === index ? { ...entry, status } : entry)),
  };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'opened': {
      const draft = applyPrefill(state.draft, action.prefill);
      if (state.open && draft === state.draft) return state;
      return startReading({ ...state, open: true, draft });
    }
    case 'closed':
      return state.open ? { ...state, open: false } : state;
    case 'reset':
      if (state === initialChatState) return state;
      // `pageVisible` là trạng thái của tab, không của phiên.
      return state.pageVisible === initialChatState.pageVisible
        ? initialChatState
        : { ...initialChatState, pageVisible: state.pageVisible };

    case 'conversationLoaded': {
      const { conversation } = action;
      if (action.key !== state.conversationKey) return state;
      if (state.conversationId !== null && state.conversationId !== conversation.id) return state;
      const since = conversation.lastMessageAt;
      const extra = state.messages.filter((message) =>
        isUncountedShopMessage(message, since),
      ).length;
      const total = conversation.unreadByCustomer + extra;
      const reading = isReading(state);
      return {
        ...state,
        conversationId: conversation.id,
        conversationStatus: 'ready',
        unreadSince: since,
        unread: reading ? 0 : total,
        readPending: state.readPending || (reading && total > 0),
      };
    }
    case 'conversationFailed':
      // Tải lại nền (resync) lỗi: giữ ảnh chụp cũ.
      if (action.key !== state.conversationKey || state.conversationStatus === 'ready') {
        return state;
      }
      return { ...state, conversationStatus: 'error' };

    case 'historyLoaded': {
      if (action.key !== state.historyKey || state.loading === 'ready') return state;
      if (action.page.items.some((message) => !belongs(state, message))) return state;
      const messages = mergeLatestPage(state.messages, action.page.items);
      const next: ChatState = {
        ...state,
        messages,
        hasMore: action.page.hasMore,
        loading: 'ready',
      };
      // Trước khi có ảnh chụp hội thoại thì `conversationLoaded` sẽ đếm lại từ `messages`.
      if (state.conversationStatus !== 'ready') return next;
      return addUnread(next, countNewUnread(state.messages, messages, state.unreadSince));
    }
    case 'historyFailed':
      if (action.key !== state.historyKey || state.loading === 'ready') return state;
      return { ...state, loading: 'error' };

    case 'olderStarted':
      return state.olderStatus === 'loading' ? state : { ...state, olderStatus: 'loading' };
    case 'olderLoaded':
      // Danh sách đã bị thay (resync) từ lúc gửi request: trang này không còn nối liền với tin đầu.
      if (
        state.messages[0]?.id !== action.before ||
        action.page.items.some((message) => !belongs(state, message))
      ) {
        return state.olderStatus === 'loading' ? { ...state, olderStatus: 'idle' } : state;
      }
      return {
        ...state,
        messages: mergeOlderPage(state.messages, action.page.items),
        hasMore: action.page.hasMore,
        olderStatus: 'idle',
      };
    case 'olderFailed':
      if (state.olderStatus !== 'loading') return state;
      return {
        ...state,
        olderStatus: state.messages[0]?.id === action.before ? 'error' : 'idle',
      };

    case 'retryLoad': {
      let next = state;
      if (state.conversationStatus === 'error') {
        next = {
          ...next,
          conversationStatus: 'loading',
          conversationKey: next.conversationKey + 1,
        };
      }
      if (state.loading === 'error') {
        next = { ...next, loading: 'loading', historyKey: next.historyKey + 1 };
      }
      return next;
    }
    case 'resyncRequired': {
      const next: ChatState = {
        ...state,
        conversationKey: state.conversationKey + 1,
        conversationStatus: state.conversationStatus === 'ready' ? 'ready' : 'loading',
      };
      // Chưa tải lịch sử (lười) thì không có gì để làm mới.
      if (state.loading === 'idle') return next;
      return { ...next, loading: 'loading', historyKey: state.historyKey + 1 };
    }

    case 'messageReceived':
      return receiveMessage(state, action.message);
    case 'sendStarted': {
      const index = state.outbox.findIndex((entry) => entry.clientId === action.clientId);
      if (index === -1) {
        const entry: OutboxEntry = {
          clientId: action.clientId,
          text: action.text,
          createdAt: action.createdAt,
          status: 'sending',
        };
        return { ...state, outbox: [...state.outbox, entry], draft: '' };
      }
      return state.outbox[index]?.status === 'sending'
        ? state
        : setOutboxStatus(state, index, 'sending');
    }
    case 'sendSucceeded':
      // Không còn mục outbox: sự kiện cùng `clientId` đã tới trước, hoặc phiên đã reset (ack muộn).
      if (!state.outbox.some((entry) => entry.clientId === action.clientId)) return state;
      return receiveMessage(state, action.message);
    case 'sendFailed': {
      // Không còn mục: tin thật đã tới (sự kiện trước, ack hết giờ sau) → giữ tin đã gửi, không báo lỗi.
      const index = state.outbox.findIndex((entry) => entry.clientId === action.clientId);
      if (index === -1 || state.outbox[index]?.status === 'failed') return state;
      return {
        ...setOutboxStatus(state, index, 'failed'),
        liveNotice: { seq: (state.liveNotice?.seq ?? 0) + 1, kind: 'sendFailed' },
      };
    }
    case 'sendDiscarded':
      if (
        !state.outbox.some(
          (entry) => entry.clientId === action.clientId && entry.status === 'failed',
        )
      ) {
        return state;
      }
      return {
        ...state,
        outbox: state.outbox.filter((entry) => entry.clientId !== action.clientId),
      };

    case 'typingChanged':
      if (action.isTyping) {
        return { ...state, typingFromShop: true, typingToken: state.typingToken + 1 };
      }
      return state.typingFromShop ? { ...state, typingFromShop: false } : state;
    case 'typingExpired':
      if (!state.typingFromShop || action.token !== state.typingToken) return state;
      return { ...state, typingFromShop: false };
    case 'presenceChanged':
      return state.shopOnline === action.online ? state : { ...state, shopOnline: action.online };
    case 'readReceived':
      if (action.reader === 'admin') {
        if (state.shopReadAt !== null && state.shopReadAt >= action.readAt) return state;
        return { ...state, shopReadAt: action.readAt };
      }
      // Chính khách đã đọc: sự kiện của mình quay về, hoặc tab khác của cùng khách.
      return state.unread === 0 ? state : { ...state, unread: 0 };
    case 'readSent':
      return state.readPending ? { ...state, readPending: false } : state;
    case 'visibilityChanged':
      if (state.pageVisible === action.visible) return state;
      return startReading({ ...state, pageVisible: action.visible });
    case 'draftChanged':
      return state.draft === action.text ? state : { ...state, draft: action.text };
  }
}

/** Trang mới nhất như UI thấy: widget mở mà chưa tải (lười) nghĩa là đang tải. */
export function historyStatus(state: ChatState): LoadStatus {
  return state.loading === 'idle' && state.open ? 'loading' : state.loading;
}

/** Provider cần tải trang mới nhất: đã biết hội thoại và (đang chờ tải, hoặc widget mở lần đầu). */
export function needsHistory(state: ChatState): boolean {
  return (
    state.conversationId !== null &&
    (state.loading === 'loading' || (state.loading === 'idle' && state.open))
  );
}
