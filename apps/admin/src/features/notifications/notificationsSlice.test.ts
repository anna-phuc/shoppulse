import { describe, expect, it } from 'vitest';

import { sessionEnded } from '@/features/auth/authSlice';

import { chatNotification, lowNotification } from './notifications.fixtures';
import {
  allNotificationsRead,
  initialNotificationsState,
  notificationRead,
  notificationsReadForSubject,
  notificationsReceived,
  notificationsReducer,
  NOTIFICATIONS_LIMIT,
  selectNotifications,
  selectUnreadCount,
  type AppNotification,
  type NotificationsState,
} from './notificationsSlice';

const reduce = (state: NotificationsState, ...lists: AppNotification[][]) =>
  lists.reduce((acc, list) => notificationsReducer(acc, notificationsReceived(list)), state);

const view = (state: NotificationsState) => ({ notifications: state });

/** Xáo trộn tất định (không phụ thuộc Math.random). */
function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = (i * 7 + 3) % (i + 1);
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
}

describe('notificationsSlice: giới hạn 50', () => {
  it('(bắt buộc 5) 60 thông báo (thêm lộn xộn) → giữ 50 MỚI nhất, mới nhất trước', () => {
    const all = Array.from({ length: 60 }, (_, i) => lowNotification(i + 1));
    const state = reduce(
      initialNotificationsState,
      shuffled(all).slice(0, 25),
      shuffled(all).slice(25),
    );

    expect(NOTIFICATIONS_LIMIT).toBe(50);
    expect(state.ids).toHaveLength(50);
    // Mới nhất là n = 60, cũ nhất còn giữ là n = 11; n = 1..10 bị bỏ.
    expect(state.ids).toEqual(
      Array.from({ length: 50 }, (_, i) => `inventory_low:${String(60 - i)}`),
    );
    for (let n = 1; n <= 10; n += 1)
      expect(state.entities[`inventory_low:${String(n)}`]).toBeUndefined();
    expect(selectUnreadCount(view(state))).toBe(50);
  });

  it('đã đủ 50: thông báo cũ hơn tất cả không vào; mới hơn thì đẩy cái cũ nhất ra', () => {
    const full = reduce(
      initialNotificationsState,
      Array.from({ length: 50 }, (_, i) => lowNotification(i + 11)),
    );
    const older = reduce(full, [lowNotification(1)]);
    expect(older.ids).toHaveLength(50);
    expect(older.entities['inventory_low:1']).toBeUndefined();

    const newer = reduce(full, [lowNotification(100)]);
    expect(newer.ids[0]).toBe('inventory_low:100');
    expect(newer.ids).toHaveLength(50);
    expect(newer.entities['inventory_low:11']).toBeUndefined();
  });
});

describe('notificationsSlice: id duy nhất và gộp theo chủ thể', () => {
  it('(M7) phát lại cùng id (chat:<messageId>) → không thêm, không đổi count', () => {
    const first = reduce(initialNotificationsState, [chatNotification('m_1', 'conv_1', 0)]);
    const again = reduce(first, [chatNotification('m_1', 'conv_1', 0)]);
    expect(again.ids).toEqual(['chat:m_1']);
    expect(again.entities['chat:m_1']?.count).toBe(1);
    expect(again).toBe(first);
  });

  it('(M10) 10 inventory:low cùng sản phẩm khi chưa đọc → chỉ 1 thông báo (giá trị mới nhất)', () => {
    const lows = Array.from({ length: 10 }, (_, i) =>
      lowNotification(i + 1, { subject: 'p_ao', body: `Còn ${String(10 - i)}, ngưỡng 10.` }),
    );
    const state = reduce(initialNotificationsState, lows.slice(0, 4), lows.slice(4));
    expect(selectUnreadCount(view(state))).toBe(1);
    expect(selectNotifications(view(state))).toMatchObject([
      { id: 'inventory_low:10', subject: 'p_ao', body: 'Còn 1, ngưỡng 10.' },
    ]);
  });

  it('chat cùng hội thoại khi chưa đọc → thay bằng tin mới, count cộng dồn; hội thoại khác tách riêng', () => {
    const state = reduce(
      initialNotificationsState,
      [chatNotification('m_1', 'conv_1', 0, { body: 'Tin 1' })],
      [
        chatNotification('m_2', 'conv_1', 1000, { body: 'Tin 2' }),
        chatNotification('m_3', 'conv_2', 500),
      ],
      [chatNotification('m_4', 'conv_1', 2000, { body: 'Tin 4' })],
    );
    expect(
      selectNotifications(view(state)).map((item) => [item.id, item.count, item.body]),
    ).toEqual([
      ['chat:m_4', 3, 'Tin 4'],
      ['chat:m_3', 1, 'Xin chào'],
    ]);
  });

  it('cùng chủ thể nhưng CŨ hơn thông báo chưa đọc → bỏ', () => {
    const state = reduce(
      initialNotificationsState,
      [chatNotification('m_2', 'conv_1', 2000, { body: 'Mới' })],
      [chatNotification('m_1', 'conv_1', 1000, { body: 'Cũ' })],
    );
    expect(selectNotifications(view(state)).map((item) => [item.id, item.count])).toEqual([
      ['chat:m_2', 1],
    ]);
  });

  it('chủ thể đã ĐỌC → sự kiện mới tạo thông báo mới (không gộp vào cái đã đọc)', () => {
    let state = reduce(initialNotificationsState, [lowNotification(1, { subject: 'p_ao' })]);
    state = notificationsReducer(state, notificationRead('inventory_low:1'));
    state = reduce(state, [lowNotification(2, { subject: 'p_ao' })]);
    expect(state.ids).toEqual(['inventory_low:2', 'inventory_low:1']);
    expect(selectUnreadCount(view(state))).toBe(1);
  });
});

describe('notificationsSlice: đã đọc, đăng xuất', () => {
  it('notificationRead / allNotificationsRead / notificationsReadForSubject', () => {
    let state = reduce(initialNotificationsState, [
      lowNotification(1),
      lowNotification(2),
      chatNotification('m_1', 'conv_1', 3000),
      chatNotification('m_2', 'conv_2', 4000),
    ]);
    state = notificationsReducer(state, notificationRead('inventory_low:1'));
    expect(selectUnreadCount(view(state))).toBe(3);
    expect(state.entities['inventory_low:1']?.read).toBe(true);

    state = notificationsReducer(
      state,
      notificationsReadForSubject({ kind: 'chat', subject: 'conv_1' }),
    );
    expect(state.entities['chat:m_1']?.read).toBe(true);
    expect(state.entities['chat:m_2']?.read).toBe(false);
    // Cùng subject nhưng khác kind thì không đụng.
    state = notificationsReducer(
      state,
      notificationsReadForSubject({ kind: 'chat', subject: 'p_2' }),
    );
    expect(state.entities['inventory_low:2']?.read).toBe(false);

    state = notificationsReducer(state, allNotificationsRead());
    expect(selectUnreadCount(view(state))).toBe(0);
    expect(state.ids).toHaveLength(4);
  });

  it('(M8) sessionEnded xoá hết thông báo', () => {
    const state = reduce(initialNotificationsState, [
      lowNotification(1),
      chatNotification('m_1', 'conv_1', 0),
    ]);
    const after = notificationsReducer(state, sessionEnded());
    expect(after.ids).toEqual([]);
    expect(selectUnreadCount(view(after))).toBe(0);
  });
});
