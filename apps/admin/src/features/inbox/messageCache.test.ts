import type { ConversationListItem, Message } from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import { makeConversation, makeMessage, makeMessages } from './inbox.fixtures';
import {
  clearUnread,
  flattenMessages,
  insertMessage,
  markRead,
  patchConversations,
  sortConversations,
  truncatePreview,
  type ChatCacheEvent,
  type MessagesData,
} from './messageCache';

const CV = 'cv_1';

/** Hai trang: `pages[0]` mới nhất, `pages[1]` cũ hơn (D-057). */
function twoPages(): { data: MessagesData; older: Message[]; newer: Message[] } {
  const older = makeMessages(CV, 3);
  const newer = makeMessages(CV, 3);
  return {
    data: {
      pages: [
        { items: newer, hasMore: true },
        { items: older, hasMore: false },
      ],
      pageParams: [null, newer[0]?.id ?? null],
    },
    older,
    newer,
  };
}

const ids = (data: MessagesData) => flattenMessages(data).map((item) => item.id);
const msg = (message: Message): ChatCacheEvent => ({ kind: 'message', message });

describe('insertMessage: không bao giờ tạo bản trùng', () => {
  it('tin mới → cuối trang mới nhất; phẳng hoá theo thứ tự cũ → mới', () => {
    const { data, older, newer } = twoPages();
    const incoming = makeMessage({ conversationId: CV });
    const next = insertMessage(data, incoming);
    expect(ids(next)).toEqual([...older, ...newer, incoming].map((item) => item.id));
    expect(next.pages[1]).toBe(data.pages[1]);
  });

  it('cùng id → thay tại chỗ; giống hệt → cùng tham chiếu', () => {
    const { data, newer } = twoPages();
    const target = newer[1] as Message;
    expect(insertMessage(data, { ...target })).toBe(data);
    const read = insertMessage(data, { ...target, readAt: '2026-12-18T00:00:00.000Z' });
    expect(ids(read)).toEqual(ids(data));
    expect(flattenMessages(read).find((item) => item.id === target.id)?.readAt).toBe(
      '2026-12-18T00:00:00.000Z',
    );
  });

  it('khác id nhưng cùng clientId → thay, không thêm (ack và chat:message của cùng tin)', () => {
    const { data } = twoPages();
    const first = makeMessage({ conversationId: CV, sender: 'admin', clientId: 'k-1' });
    const withFirst = insertMessage(data, first);
    const again = insertMessage(withFirst, { ...first, id: 'm_other' });
    expect(flattenMessages(again).filter((item) => item.clientId === 'k-1')).toHaveLength(1);
  });

  it('clientId null không khớp với nhau (tin của simulator)', () => {
    const { data } = twoPages();
    const a = makeMessage({ conversationId: CV });
    const b = makeMessage({ conversationId: CV });
    expect(flattenMessages(insertMessage(insertMessage(data, a), b))).toHaveLength(8);
  });

  it('tới trễ → chèn đúng chỗ theo (createdAt, id)', () => {
    const newer = makeMessages(CV, 3);
    const data: MessagesData = { pages: [{ items: newer, hasMore: false }], pageParams: [null] };
    const late = makeMessage({
      conversationId: CV,
      createdAt: new Date(Date.parse((newer[1] as Message).createdAt) + 1).toISOString(),
    });
    expect(ids(insertMessage(data, late))).toEqual([
      newer[0]?.id,
      newer[1]?.id,
      late.id,
      newer[2]?.id,
    ]);
  });
});

describe('markRead', () => {
  it('khách đọc → tin của admin gửi trước readAt có readAt; tin sau readAt và tin của khách giữ nguyên', () => {
    const before = makeMessage({ conversationId: CV, sender: 'admin' });
    const customer = makeMessage({ conversationId: CV });
    const after = makeMessage({ conversationId: CV, sender: 'admin' });
    const data: MessagesData = {
      pages: [{ items: [before, customer, after], hasMore: false }],
      pageParams: [null],
    };
    const next = markRead(data, {
      conversationId: CV,
      reader: 'customer',
      readAt: customer.createdAt,
    });
    const [a, c, b] = flattenMessages(next);
    expect(a?.readAt).toBe(customer.createdAt);
    expect(c?.readAt).toBeNull();
    expect(b?.readAt).toBeNull();
  });

  it('không có gì để đánh dấu → cùng tham chiếu', () => {
    const data: MessagesData = {
      pages: [{ items: [makeMessage({ conversationId: CV })], hasMore: false }],
      pageParams: [null],
    };
    expect(
      markRead(data, { conversationId: CV, reader: 'customer', readAt: new Date().toISOString() }),
    ).toBe(data);
  });
});

describe('patchConversations', () => {
  const list = (): ConversationListItem[] => [
    makeConversation({ id: 'a', lastMessageAt: '2026-12-17T02:00:00.000Z' }),
    makeConversation({ id: 'b', lastMessageAt: '2026-12-17T01:00:00.000Z', unreadByAdmin: 2 }),
  ];
  const closed = { activeConversationId: null, pageVisible: true };

  it('tin khách của hội thoại khác → tin cuối, lastMessageAt, unread +1', () => {
    const message = makeMessage({ conversationId: 'b', text: 'Còn hàng không?' });
    const { next, unknownConversation } = patchConversations(list(), [msg(message)], closed);
    const b = next.find((item) => item.id === 'b');
    expect(b?.unreadByAdmin).toBe(3);
    expect(b?.lastMessageAt).toBe(message.createdAt);
    expect(b?.lastMessage).toEqual({
      sender: 'customer',
      text: 'Còn hàng không?',
      createdAt: message.createdAt,
    });
    expect(unknownConversation).toBe(false);
    expect(sortConversations(next)[0]?.id).toBe('b');
  });

  it('M12: hội thoại đang mở và trang hiện → không tăng unread; trang ẩn → tăng', () => {
    const message = makeMessage({ conversationId: 'b' });
    const open = patchConversations(list(), [msg(message)], {
      activeConversationId: 'b',
      pageVisible: true,
    });
    expect(open.next.find((item) => item.id === 'b')?.unreadByAdmin).toBe(2);
    const hidden = patchConversations(list(), [msg(message)], {
      activeConversationId: 'b',
      pageVisible: false,
    });
    expect(hidden.next.find((item) => item.id === 'b')?.unreadByAdmin).toBe(3);
  });

  it('tin của admin không tăng unread; preview có tiền tố do UI thêm, ở đây giữ sender', () => {
    const message = makeMessage({ conversationId: 'a', sender: 'admin' });
    const { next } = patchConversations(list(), [msg(message)], closed);
    expect(next.find((item) => item.id === 'a')?.unreadByAdmin).toBe(0);
    expect(next.find((item) => item.id === 'a')?.lastMessage?.sender).toBe('admin');
  });

  it('tin cũ hơn lastMessageAt (tới muộn) không đè tin cuối', () => {
    const old = makeMessage({ conversationId: 'a', createdAt: '2026-12-16T00:00:00.000Z' });
    const { next } = patchConversations(list(), [msg(old)], closed);
    expect(next.find((item) => item.id === 'a')?.lastMessageAt).toBe('2026-12-17T02:00:00.000Z');
  });

  it('hội thoại chưa có trong danh sách → cờ tải lại', () => {
    const { next, unknownConversation } = patchConversations(
      list(),
      [msg(makeMessage({ conversationId: 'zz' }))],
      closed,
    );
    expect(unknownConversation).toBe(true);
    expect(next).toHaveLength(2);
  });

  it('chat:read của admin → unread về 0; lô không đổi gì → cùng tham chiếu', () => {
    const base = list();
    const { next } = patchConversations(
      base,
      [
        {
          kind: 'read',
          read: { conversationId: 'b', reader: 'admin', readAt: new Date().toISOString() },
        },
      ],
      closed,
    );
    expect(next.find((item) => item.id === 'b')?.unreadByAdmin).toBe(0);
    const same = patchConversations(
      base,
      [
        {
          kind: 'read',
          read: { conversationId: 'a', reader: 'admin', readAt: new Date().toISOString() },
        },
      ],
      closed,
    );
    expect(same.next).toBe(base);
  });

  it('clearUnread: đổi đúng hội thoại; đã 0 → cùng tham chiếu', () => {
    const base = list();
    expect(clearUnread(base, 'b').find((item) => item.id === 'b')?.unreadByAdmin).toBe(0);
    expect(clearUnread(base, 'a')).toBe(base);
  });
});

describe('truncatePreview, sortConversations', () => {
  it('cắt 80 code point kể cả "…", không cắt đôi emoji (như server)', () => {
    const text = '😀'.repeat(100);
    const out = truncatePreview(text);
    expect(Array.from(out)).toHaveLength(80);
    expect(out.endsWith('…')).toBe(true);
    expect(truncatePreview('ngắn')).toBe('ngắn');
  });

  it('mới nhất trước, chưa có tin xuống cuối, cùng thời điểm thì id giảm dần', () => {
    const sorted = sortConversations([
      makeConversation({ id: 'x', lastMessageAt: null }),
      makeConversation({ id: 'a', lastMessageAt: '2026-12-17T01:00:00.000Z' }),
      makeConversation({ id: 'c', lastMessageAt: '2026-12-17T02:00:00.000Z' }),
      makeConversation({ id: 'd', lastMessageAt: '2026-12-17T01:00:00.000Z' }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['c', 'd', 'a', 'x']);
  });
});
