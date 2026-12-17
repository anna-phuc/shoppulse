import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { enableRtlFakeTimers } from '@/test/fakeTimers';
import { historyState } from '@/test/navigation';

import {
  BASE_TIME,
  chatMessage,
  chatRead,
  chatTyping,
  makeConversation,
  makeMessage,
} from './inbox.fixtures';
import {
  bubblesWithText,
  conversationButton,
  messageLog,
  sentOf,
  setupInbox,
} from './inbox.test-utils';

const at = (minutes: number) => new Date(BASE_TIME + minutes * 60_000).toISOString();

const AN = makeConversation({
  id: 'cv_an',
  customerId: 'c_an',
  customerName: 'Nguyễn Văn An',
  lastMessageAt: at(10),
  lastMessage: { text: 'Còn hàng không shop?', sender: 'customer', createdAt: at(10) },
});
const BINH = makeConversation({
  id: 'cv_binh',
  customerId: 'c_binh',
  customerName: 'Trần Thị Bình',
  lastMessageAt: at(5),
  unreadByAdmin: 2,
  lastMessage: { text: 'Shop ơi', sender: 'customer', createdAt: at(5) },
});

const histories = {
  cv_an: [
    makeMessage({ conversationId: 'cv_an', text: 'Còn hàng không shop?', createdAt: at(10) }),
  ],
  cv_binh: [
    makeMessage({ conversationId: 'cv_binh', text: 'Shop ơi', createdAt: at(4) }),
    makeMessage({ conversationId: 'cv_binh', text: 'Cho mình hỏi', createdAt: at(5) }),
  ],
};

function open(url = '/admin/inbox?customer=c_an', conversations = [AN, BINH]) {
  return setupInbox({ conversations, histories, url });
}

const rowNames = () =>
  within(screen.getByRole('list', { name: 'Danh sách hội thoại' }))
    .getAllByRole('button')
    .map(
      (button) => button.querySelector('strong, [data-name]')?.textContent ?? button.textContent,
    );

const unreadLabel = (name: RegExp) =>
  within(conversationButton(name)).queryByText(/tin chưa đọc/)?.textContent ?? null;

/** Chờ lịch sử của hội thoại đang mở hiện ra (bong bóng có nội dung `text`). */
async function threadShows(text: string) {
  await waitFor(() => {
    expect(bubblesWithText(text)).toHaveLength(1);
  });
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('Inbox: danh sách hội thoại', () => {
  it('sắp theo tin cuối mới nhất; badge unread có chữ cho trình đọc màn hình', async () => {
    open('/admin/inbox');
    await screen.findByText('Nguyễn Văn An');
    expect(rowNames()[0]).toContain('Nguyễn Văn An');
    expect(unreadLabel(/Trần Thị Bình/)).toBe('2 tin chưa đọc');
    expect(unreadLabel(/Nguyễn Văn An/)).toBeNull();
    expect(screen.getByText('Chọn một hội thoại để bắt đầu')).toBeTruthy();
  });

  it('(E4) tin của hội thoại KHÁC tới → dòng đó lên đầu, preview mới, badge +1; không chat:read', async () => {
    const { client, receive } = open();
    await threadShows('Còn hàng không shop?');

    receive(
      chatMessage(makeMessage({ conversationId: 'cv_binh', text: 'Alo shop', createdAt: at(20) })),
    );

    // upsertQueryEntries được RTK gộp thông báo (autoBatch): UI cập nhật ở frame sau.
    await waitFor(() => {
      expect(rowNames()[0]).toContain('Trần Thị Bình');
    });
    expect(within(conversationButton(/Trần Thị Bình/)).getByText('Alo shop')).toBeTruthy();
    expect(unreadLabel(/Trần Thị Bình/)).toBe('3 tin chưa đọc');
    expect(sentOf(client, 'chat:read')).toEqual([]);
  });

  it('(E4) tin của hội thoại ĐANG MỞ → thêm bong bóng, không tăng unread, gửi đúng một chat:read', async () => {
    const { client, receive } = open();
    await threadShows('Còn hàng không shop?');

    receive(
      chatMessage(makeMessage({ conversationId: 'cv_an', text: 'Size M nhé', createdAt: at(30) })),
    );

    expect(bubblesWithText('Size M nhé')).toHaveLength(1);
    expect(unreadLabel(/Nguyễn Văn An/)).toBeNull();
    expect(sentOf(client, 'chat:read')).toEqual([{ conversationId: 'cv_an' }]);
  });

  it('chat:message của khách mới (chưa có trong danh sách) → danh sách tải lại, có dòng mới', async () => {
    const conversations = [AN, BINH];
    const { calls, receive } = open('/admin/inbox', conversations);
    await screen.findByText('Nguyễn Văn An');
    conversations.push(
      makeConversation({ id: 'cv_new', customerId: 'c_new', customerName: 'Phạm Minh Châu' }),
    );
    receive(chatMessage(makeMessage({ conversationId: 'cv_new', text: 'Xin chào' })));
    await screen.findByText('Phạm Minh Châu');
    expect(calls.conversations).toBe(2);
  });
});

describe('Inbox: đánh dấu đã đọc', () => {
  it('(E5) mở hội thoại có unread → đúng MỘT chat:read, badge về 0', async () => {
    const { client } = open('/admin/inbox');
    const user = userEvent.setup();
    await screen.findByText('Trần Thị Bình');
    expect(sentOf(client, 'chat:read')).toEqual([]);

    await user.click(conversationButton(/Trần Thị Bình/));
    await threadShows('Cho mình hỏi');

    expect(sentOf(client, 'chat:read')).toEqual([{ conversationId: 'cv_binh' }]);
    expect(unreadLabel(/Trần Thị Bình/)).toBeNull();
  });

  it('(E6) khách đã xem → "Đã xem" dưới tin cuối của admin, không dưới tin trước đó', async () => {
    const withAdmin = {
      ...histories,
      cv_an: [
        makeMessage({
          conversationId: 'cv_an',
          sender: 'admin',
          text: 'Tin admin 1',
          createdAt: at(1),
        }),
        makeMessage({
          conversationId: 'cv_an',
          sender: 'admin',
          text: 'Tin admin 2',
          createdAt: at(2),
        }),
      ],
    };
    const { receive } = setupInbox({
      conversations: [AN],
      histories: withAdmin,
      url: '/admin/inbox?customer=c_an',
    });
    await threadShows('Tin admin 2');
    expect(within(messageLog()).queryByText(/Đã xem/)).toBeNull();

    receive(chatRead('cv_an', 'customer', at(3)));
    await waitFor(() => {
      expect(within(messageLog()).queryByText(/Đã xem/)).not.toBeNull();
    });

    const [first] = bubblesWithText('Tin admin 1');
    const [last] = bubblesWithText('Tin admin 2');
    expect(within(last as HTMLElement).getByText(/Đã xem/)).toBeTruthy();
    expect(within(first as HTMLElement).queryByText(/Đã xem/)).toBeNull();
  });

  it('trang ẩn: tin khách tới hội thoại đang mở → unread +1, KHÔNG chat:read', async () => {
    const { client, receive } = open();
    await threadShows('Còn hàng không shop?');
    setVisibility('hidden');

    receive(
      chatMessage(makeMessage({ conversationId: 'cv_an', text: 'Shop ơi?', createdAt: at(40) })),
    );

    await threadShows('Shop ơi?');
    expect(unreadLabel(/Nguyễn Văn An/)).toBe('1 tin chưa đọc');
    expect(sentOf(client, 'chat:read')).toEqual([]);
  });

  it('trang hiện lại → đúng MỘT chat:read, unread về 0', async () => {
    const { client, receive } = open();
    await threadShows('Còn hàng không shop?');
    setVisibility('hidden');
    receive(
      chatMessage(makeMessage({ conversationId: 'cv_an', text: 'Một', createdAt: at(41) })),
      chatMessage(makeMessage({ conversationId: 'cv_an', text: 'Hai', createdAt: at(42) })),
    );
    await waitFor(() => {
      expect(unreadLabel(/Nguyễn Văn An/)).toBe('2 tin chưa đọc');
    });

    setVisibility('visible');

    expect(sentOf(client, 'chat:read')).toEqual([{ conversationId: 'cv_an' }]);
    await waitFor(() => {
      expect(unreadLabel(/Nguyễn Văn An/)).toBeNull();
    });
    expect(sentOf(client, 'chat:read')).toHaveLength(1);
  });
});

describe('Inbox: "Khách đang gõ…" (test bắt buộc 5)', () => {
  it('(M8) bật theo chat:typing; tự tắt sau 3 giây; true thứ hai khởi động lại hẹn giờ', async () => {
    const { receive } = open();
    await threadShows('Còn hàng không shop?');
    // Đồng hồ giả bật SAU khi tải xong: 3 giây là một phần của kịch bản (LIMITS.TYPING_TIMEOUT_MS).
    enableRtlFakeTimers();

    receive(chatTyping('cv_an', true));
    expect(screen.getByRole('status', { name: '' }).textContent).toContain('Khách đang gõ');
    expect(within(conversationButton(/Nguyễn Văn An/)).getByText('Đang gõ…')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    receive(chatTyping('cv_an', true));
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(screen.queryByText(/Khách đang gõ/)).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText(/Khách đang gõ/)).toBeNull();
    expect(within(conversationButton(/Nguyễn Văn An/)).queryByText('Đang gõ…')).toBeNull();
  });

  it('isTyping:false hoặc khách gửi tin → tắt ngay; typing của admin khác bị bỏ qua', async () => {
    const { receive } = open();
    await threadShows('Còn hàng không shop?');

    receive(chatTyping('cv_an', true, 'admin'));
    expect(screen.queryByText(/Khách đang gõ/)).toBeNull();

    receive(chatTyping('cv_an', true));
    expect(screen.queryByText(/Khách đang gõ/)).not.toBeNull();
    receive(chatTyping('cv_an', false));
    expect(screen.queryByText(/Khách đang gõ/)).toBeNull();

    receive(chatTyping('cv_an', true));
    receive(chatMessage(makeMessage({ conversationId: 'cv_an', text: 'Đây', createdAt: at(50) })));
    expect(screen.queryByText(/Khách đang gõ/)).toBeNull();
  });
});

describe('Inbox: URL ?customer= (E7)', () => {
  it('vào thẳng link của Drawer đơn hàng → mở đúng hội thoại', async () => {
    open('/admin/inbox?customer=c_binh');
    expect(await screen.findByRole('heading', { name: 'Trần Thị Bình' })).toBeTruthy();
    expect(conversationButton(/Trần Thị Bình/).getAttribute('aria-current')).toBe('true');
  });

  it('khách chưa có hội thoại → báo trống, không lỗi', async () => {
    open('/admin/inbox?customer=c_unknown');
    expect(await screen.findByText('Khách này chưa có hội thoại nào')).toBeTruthy();
  });

  it('chọn từ danh sách → thêm một mục lịch sử; đổi hội thoại → thay mục đó; quay lại → về danh sách', async () => {
    open('/admin/inbox');
    const user = userEvent.setup();
    await screen.findByText('Nguyễn Văn An');

    await user.click(conversationButton(/Nguyễn Văn An/));
    expect(historyState().current).toBe('/admin/inbox?customer=c_an');
    expect(historyState().entries).toHaveLength(3);

    await user.click(conversationButton(/Trần Thị Bình/));
    expect(historyState().current).toBe('/admin/inbox?customer=c_binh');
    expect(historyState().entries).toHaveLength(3);
    await screen.findByRole('heading', { name: 'Trần Thị Bình' });

    await user.click(screen.getByRole('button', { name: 'Quay lại danh sách' }));
    await waitFor(() => {
      expect(historyState().current).toBe('/admin/inbox');
    });
    expect(historyState().index).toBe(1);
    expect(screen.getByText('Chọn một hội thoại để bắt đầu')).toBeTruthy();
  });

  it('vào thẳng bằng link rồi bấm quay lại → bỏ ?customer= tại chỗ, không rời Inbox', async () => {
    open('/admin/inbox?customer=c_an');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Nguyễn Văn An' });
    await user.click(screen.getByRole('button', { name: 'Quay lại danh sách' }));
    await waitFor(() => {
      expect(historyState().current).toBe('/admin/inbox');
    });
    expect(historyState().entries).toEqual(['/admin', '/admin/inbox']);
  });
});
