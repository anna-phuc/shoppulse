import {
  createEntityAdapter,
  createSelector,
  createSlice,
  type EntityState,
  type PayloadAction,
} from '@reduxjs/toolkit';

import { sessionEnded } from '@/features/auth/authSlice';

export type NotificationKind = 'inventory_low' | 'chat';

/**
 * Một thông báo của chuông (T16). Ngoài shape của task có thêm `subject` và `count` (D-058):
 * - `subject`: `productId` (inventory_low) hoặc `conversationId` (chat), để gộp và tự đánh dấu đã đọc;
 * - `count`: số sự kiện đã gộp vào thông báo chưa đọc này (chat: số tin mới).
 */
export type AppNotification = {
  /** `chat:<messageId>` hoặc `inventory_low:<seq>`: không trùng khi phát lại. */
  id: string;
  kind: NotificationKind;
  title: string;
  /** Text thuần (render bằng React, không bao giờ là HTML). */
  body: string;
  /** Đường dẫn nội bộ `/admin/...`. */
  link: string;
  /** ISO, giờ server của sự kiện. */
  createdAt: string;
  read: boolean;
  subject: string;
  count: number;
};

/** Chuông giữ tối đa chừng này thông báo; thừa thì bỏ **cũ nhất**. */
export const NOTIFICATIONS_LIMIT = 50;

const byNewest = (a: AppNotification, b: AppNotification) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

const adapter = createEntityAdapter<AppNotification>({ sortComparer: byNewest });

export type NotificationsState = EntityState<AppNotification, string>;

export const initialNotificationsState: NotificationsState = adapter.getInitialState();

type Subject = { kind: NotificationKind; subject: string };

function unreadOf(state: NotificationsState, { kind, subject }: Subject) {
  for (const id of state.ids) {
    const item = state.entities[id];
    if (item && !item.read && item.kind === kind && item.subject === subject) return item;
  }
  return undefined;
}

const notificationsSlice = createSlice({
  name: 'notifications',
  initialState: initialNotificationsState,
  reducers: {
    /**
     * Thông báo mới của một lô. Mỗi thông báo:
     * - id đã có → bỏ (phát lại, lô trùng);
     * - cùng chủ thể đang có thông báo **chưa đọc**: mới hơn thì thay (chat cộng dồn `count`), cũ
     *   hơn thì bỏ. Burst không làm chuông tăng theo từng sự kiện;
     * - thêm xong mà quá `NOTIFICATIONS_LIMIT` → bỏ cũ nhất.
     */
    notificationsReceived(state, action: PayloadAction<AppNotification[]>) {
      for (const incoming of action.payload) {
        if (state.entities[incoming.id]) continue;
        const existing = unreadOf(state, incoming);
        let next = incoming;
        if (existing) {
          if (byNewest(incoming, existing) > 0) continue;
          adapter.removeOne(state, existing.id);
          if (incoming.kind === 'chat')
            next = { ...incoming, count: existing.count + incoming.count };
        }
        adapter.addOne(state, next);
      }
      if (state.ids.length > NOTIFICATIONS_LIMIT) {
        adapter.removeMany(state, state.ids.slice(NOTIFICATIONS_LIMIT));
      }
    },
    notificationRead(state, action: PayloadAction<string>) {
      const item = state.entities[action.payload];
      if (item) item.read = true;
    },
    allNotificationsRead(state) {
      for (const id of state.ids) {
        const item = state.entities[id];
        if (item && !item.read) item.read = true;
      }
    },
    /** Đã xem chủ thể ở nơi khác (mở đúng hội thoại trong Inbox): thông báo của nó thành đã đọc. */
    notificationsReadForSubject(state, action: PayloadAction<Subject>) {
      const { kind, subject } = action.payload;
      for (const id of state.ids) {
        const item = state.entities[id];
        if (item && !item.read && item.kind === kind && item.subject === subject) item.read = true;
      }
    },
  },
  extraReducers: (builder) => {
    // Người đăng nhập sau không thấy thông báo của người trước.
    builder.addCase(sessionEnded, (state) => {
      adapter.removeAll(state);
    });
  },
});

export const {
  notificationsReceived,
  notificationRead,
  allNotificationsRead,
  notificationsReadForSubject,
} = notificationsSlice.actions;
export const notificationsReducer = notificationsSlice.reducer;

type WithNotifications = { notifications: NotificationsState };

const selectors = adapter.getSelectors((state: WithNotifications) => state.notifications);

/** Mới nhất trước. */
export const selectNotifications = selectors.selectAll;

export const selectUnreadCount = createSelector(
  [selectNotifications],
  (items) => items.filter((item) => !item.read).length,
);

export const hasUnreadForSubject = (state: WithNotifications, subject: Subject): boolean =>
  unreadOf(state.notifications, subject) !== undefined;
