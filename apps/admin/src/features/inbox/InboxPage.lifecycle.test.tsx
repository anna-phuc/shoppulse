import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { enableRtlFakeTimers } from '@/test/fakeTimers';

import { chatMessage, chatTyping, makeConversation, makeMessage } from './inbox.fixtures';
import { bubblesWithText, composer, sentOf, setupInbox } from './inbox.test-utils';

describe('InboxPage: rời trang (E12)', () => {
  it('(M10) unmount → typing false một lần, gỡ listener trang, xoá typing/activeConversationId, không còn emit', async () => {
    const view = setupInbox({
      conversations: [makeConversation({ id: 'cv_1', customerId: 'c_1', customerName: 'An' })],
      histories: { cv_1: [makeMessage({ conversationId: 'cv_1', text: 'Chào shop' })] },
      url: '/admin/inbox?customer=c_1',
    });
    const { client, store, receive, unmount } = view;
    await waitFor(() => {
      expect(bubblesWithText('Chào shop')).toHaveLength(1);
    });
    const listenersBefore = {
      status: client.statusListenerCount,
      batch: client.batchListenerCount,
    };

    await userEvent.setup().type(composer(), 'đang gõ dở');
    receive(chatTyping('cv_1', true));
    expect(store.getState().chat.typing).toEqual({ cv_1: true });
    expect(store.getState().chat.activeConversationId).toBe('cv_1');

    // Đồng hồ giả để thấy mọi hẹn giờ còn sót (typing 3 s của admin, 3 s của khách).
    enableRtlFakeTimers();
    unmount();
    const typingAfterUnmount = sentOf(client, 'chat:typing');
    expect(typingAfterUnmount.at(-1)).toEqual({ conversationId: 'cv_1', isTyping: false });
    expect(
      typingAfterUnmount.filter((item) => !(item as { isTyping: boolean }).isTyping),
    ).toHaveLength(1);
    expect(store.getState().chat).toMatchObject({
      activeConversationId: null,
      pageVisible: true,
      typing: {},
    });
    // Hẹn giờ còn lại lúc này là của RTK Query (dọn cache sau `keepUnusedDataFor`), không phải của
    // Inbox: kiểm bằng hành vi bên dưới (tua 10 giây, không có emit hay đổi typing nào).

    // Sau khi rời trang: tin của khách không làm gửi chat:read, typing không bật lại.
    const sentBefore = client.sent.length;
    receive(
      chatMessage(makeMessage({ conversationId: 'cv_1', text: 'Còn ở đó không?' })),
      chatTyping('cv_1', true),
    );
    // Ngay lúc nhận (trước khi tua): listener của trang đã gỡ nên không bật typing.
    expect(store.getState().chat.typing).toEqual({});
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(client.sent.length).toBe(sentBefore);
    expect(store.getState().chat.typing).toEqual({});
    expect(screen.queryByText(/Khách đang gõ/)).toBeNull();

    // Listener của client realtime (thuộc store) không đổi: trang không tự đăng ký với client.
    expect({ status: client.statusListenerCount, batch: client.batchListenerCount }).toEqual(
      listenersBefore,
    );
  });
});
