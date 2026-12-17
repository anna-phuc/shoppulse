import type { InventoryLowPayload, Message, SyncedEvent } from '@shoppulse/shared-types';
import { isAnyOf, type TypedStartListening } from '@reduxjs/toolkit';

import {
  activeConversationChanged,
  pageVisibilityChanged,
  type ChatState,
} from '@/features/inbox/chatSlice';
import { soundEnabledChanged } from '@/features/ui/uiSlice';
import { eventsReceived } from '@/socket/socketActions';
import type { RootState } from '@/store';

import type { ChimePlayer } from './chime';
import {
  cachedConversation,
  cachedProductName,
  fetchConversation,
  fetchProductName,
  settleRunningQueries,
  type LookupDispatch,
} from './notificationSubjects';
import {
  hasUnreadForSubject,
  notificationsReadForSubject,
  notificationsReceived,
  type AppNotification,
} from './notificationsSlice';

/** Âm báo đơn mới tối đa một lần mỗi khoảng này (cạnh đầu: đơn đầu tiên kêu ngay). */
export const SOUND_MIN_INTERVAL_MS = 3_000;
/** Nội dung thông báo chat: cắt tin còn chừng này ký tự (như `lastMessage` của server). */
export const CHAT_BODY_MAX = 80;

export const INVENTORY_LOW_LINK = '/admin/inventory?view=low';
export const INBOX_LINK = '/admin/inbox';

export const inboxLinkFor = (customerId: string) =>
  `${INBOX_LINK}?customer=${encodeURIComponent(customerId)}`;

type Draft =
  | { kind: 'inventory_low'; id: string; createdAt: string; low: InventoryLowPayload }
  | { kind: 'chat'; id: string; createdAt: string; message: Message };

function truncate(text: string, max: number): string {
  const chars = Array.from(text.trim());
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

/**
 * Sự kiện nào của lô thành thông báo. Quyết định ngay lúc lô tới (trước mọi `await`), theo
 * `chat` state lúc đó:
 * - `inventory:low` → luôn có;
 * - `chat:message` của khách → có, trừ khi đang mở đúng hội thoại đó **và** trang đang hiện.
 *   `activeConversationId` khác `null` chỉ khi đang ở Inbox (D-057), nên điều kiện này gồm cả
 *   "không ở Inbox" và "ở Inbox nhưng mở hội thoại khác". Tab ẩn thì tin vẫn là chưa đọc (D-057)
 *   nên vẫn báo.
 */
export function notificationDrafts(events: readonly SyncedEvent[], chat: ChatState): Draft[] {
  const drafts: Draft[] = [];
  for (const item of events) {
    if (item.event === 'inventory:low') {
      drafts.push({
        kind: 'inventory_low',
        id: `inventory_low:${String(item.envelope.seq)}`,
        createdAt: item.envelope.ts,
        low: item.envelope.payload,
      });
    } else if (item.event === 'chat:message') {
      const message = item.envelope.payload;
      if (message.sender !== 'customer') continue;
      if (message.conversationId === chat.activeConversationId && chat.pageVisible) continue;
      drafts.push({
        kind: 'chat',
        id: `chat:${message.id}`,
        createdAt: message.createdAt,
        message,
      });
    }
  }
  return drafts;
}

type Session = { status: RootState['auth']['status']; userId: string | null };

const sessionOf = (state: RootState): Session => ({
  status: state.auth.status,
  userId: state.auth.user?.id ?? null,
});

/** Vẫn đúng phiên lúc bắt đầu: còn `authenticated` và cùng người dùng. */
const sameSession = (state: RootState, start: Session) => {
  const now = sessionOf(state);
  return now.status === 'authenticated' && now.userId === start.userId;
};

/**
 * Dựng thông báo từ bản nháp, tra tên khi cache thiếu. Trả `null` nếu phiên đổi giữa chừng
 * (kiểm sau **mỗi** `await`): thông báo của phiên cũ không được lọt vào phiên mới.
 */
async function buildNotifications(
  drafts: Draft[],
  dispatch: LookupDispatch,
  getState: () => RootState,
  session: Session,
): Promise<AppNotification[] | null> {
  const result: AppNotification[] = [];
  for (const draft of drafts) {
    if (draft.kind === 'inventory_low') {
      const { productId, stock, threshold } = draft.low;
      let name = cachedProductName(getState(), productId);
      if (name === null) {
        await settleRunningQueries(dispatch);
        if (!sameSession(getState(), session)) return null;
        name = cachedProductName(getState(), productId);
      }
      if (name === null) {
        name = await fetchProductName(dispatch, productId);
        if (!sameSession(getState(), session)) return null;
      }
      result.push({
        id: draft.id,
        kind: 'inventory_low',
        subject: productId,
        createdAt: draft.createdAt,
        title: name === null ? 'Sắp hết hàng' : `Sắp hết hàng: ${name}`,
        body:
          name === null
            ? `Một sản phẩm còn ${String(stock)} (ngưỡng ${String(threshold)}).`
            : `Còn ${String(stock)}, ngưỡng ${String(threshold)}.`,
        link: INVENTORY_LOW_LINK,
        read: false,
        count: 1,
      });
    } else {
      const { conversationId, text } = draft.message;
      let conversation = cachedConversation(getState(), conversationId);
      if (conversation === null) {
        await settleRunningQueries(dispatch);
        if (!sameSession(getState(), session)) return null;
        conversation = cachedConversation(getState(), conversationId);
      }
      if (conversation === null) {
        conversation = await fetchConversation(dispatch, conversationId);
        if (!sameSession(getState(), session)) return null;
      }
      result.push({
        id: draft.id,
        kind: 'chat',
        subject: conversationId,
        createdAt: draft.createdAt,
        title:
          conversation === null
            ? 'Tin nhắn mới từ khách'
            : `Tin nhắn mới từ ${conversation.customerName}`,
        body: truncate(text, CHAT_BODY_MAX),
        link: conversation === null ? INBOX_LINK : inboxLinkFor(conversation.customerId),
        read: false,
        count: 1,
      });
    }
  }
  return result;
}

export type NotificationListenerDeps = { chime: ChimePlayer };

/**
 * Listener toàn cục của chuông (T16, D-058), đăng ký ở `store/index.ts`:
 * 1. Nguồn thông báo: `inventory:low`, `chat:message` của khách (điều kiện ở `notificationDrafts`).
 *    Một `notificationsReceived` mỗi lô. Effect async (tra tên): ghi lại phiên lúc bắt đầu, sau
 *    mỗi `await` chỉ đi tiếp nếu vẫn cùng phiên.
 * 2. Âm báo đơn mới: lô có `order:created`, đã bật âm báo, cách lần kêu trước ≥ 3 giây (theo
 *    `receivedAt` của action). `lastPlayedAt` là của mỗi store (closure), không phải state UI.
 * 3. Bật âm báo (switch ở Settings) → `chime.preview()` ngay trong lần dispatch đó, tức vẫn trong
 *    thao tác của người dùng: trình duyệt cho mở khoá âm thanh. Khôi phục từ localStorage
 *    (`uiPrefsRestored`) không phát gì.
 * 4. Mở đúng hội thoại khi trang đang hiện → thông báo chat của hội thoại đó thành đã đọc.
 */
export function registerNotificationListeners(
  startListening: TypedStartListening<RootState>,
  { chime }: NotificationListenerDeps,
) {
  startListening({
    actionCreator: eventsReceived,
    effect: async (action, listenerApi) => {
      const getState = () => listenerApi.getState();
      const state = getState();
      if (state.auth.status !== 'authenticated') return;
      const drafts = notificationDrafts(action.payload.events, state.chat);
      if (drafts.length === 0) return;
      const session = sessionOf(state);
      const notifications = await buildNotifications(
        drafts,
        listenerApi.dispatch,
        getState,
        session,
      );
      if (notifications === null || !sameSession(getState(), session)) return;
      listenerApi.dispatch(notificationsReceived(notifications));
    },
  });

  let lastPlayedAt: number | null = null;
  startListening({
    actionCreator: eventsReceived,
    effect: (action, listenerApi) => {
      const { events, receivedAt } = action.payload;
      if (!listenerApi.getState().ui.soundEnabled) return;
      if (!events.some((item) => item.event === 'order:created')) return;
      if (lastPlayedAt !== null && receivedAt - lastPlayedAt < SOUND_MIN_INTERVAL_MS) return;
      lastPlayedAt = receivedAt;
      chime.play();
    },
  });

  startListening({
    actionCreator: soundEnabledChanged,
    effect: (action) => {
      if (action.payload) chime.preview();
    },
  });

  startListening({
    matcher: isAnyOf(activeConversationChanged, pageVisibilityChanged),
    effect: (_action, listenerApi) => {
      const state = listenerApi.getState();
      const { activeConversationId, pageVisible } = state.chat;
      if (activeConversationId === null || !pageVisible) return;
      const subject = { kind: 'chat', subject: activeConversationId } as const;
      if (hasUnreadForSubject(state, subject)) {
        listenerApi.dispatch(notificationsReadForSubject(subject));
      }
    },
  });
}
