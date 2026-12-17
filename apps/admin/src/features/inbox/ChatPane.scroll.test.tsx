import type { Message } from '@shoppulse/shared-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deferred } from '@/test/msw';

import {
  chatMessage,
  makeConversation,
  makeMessage,
  makeMessages,
  pagedHistory,
} from './inbox.fixtures';
import { bubblesWithText, messageLog, mockChatGeometry, setupInbox } from './inbox.test-utils';

const CV = 'cv_1';
let geometry: ReturnType<typeof mockChatGeometry>;

beforeEach(() => {
  geometry = mockChatGeometry({ rowHeight: 40, clientHeight: 400 });
});

afterEach(() => {
  geometry.restore();
});

function open(history: Message[]) {
  return setupInbox({
    conversations: [makeConversation({ id: CV, customerId: 'c_1' })],
    histories: { [CV]: history },
    url: '/admin/inbox?customer=c_1',
  });
}

const rows = () => messageLog().querySelectorAll('li').length;
const maxScroll = () => rows() * geometry.rowHeight - geometry.clientHeight;

function scrollTo(top: number) {
  const log = messageLog();
  log.scrollTop = top;
  fireEvent.scroll(log);
}

describe('Inbox: tải tin cũ giữ nguyên vị trí (test bắt buộc 3)', () => {
  it('(M11) cuộn gần đầu → tải trang `before` = tin cũ nhất; scrollTop bù đúng chiều cao thêm vào', async () => {
    const history = makeMessages(CV, 45); // cùng một ngày: một nhãn ngày
    const { calls } = open(history);
    await screen.findByText(history[44]?.text ?? '');
    // Lần đầu: xuống đáy.
    expect(messageLog().scrollTop).toBe(maxScroll());

    // Đang nhìn tin ở hàng thứ 3 của vùng cuộn.
    scrollTo(80);
    await screen.findByText(history[0]?.text ?? '');

    expect(calls.messages.at(-1)?.searchParams.get('before')).toBe(history[15]?.id);
    // 15 tin cũ chèn lên đầu → tin đang nhìn vẫn cách mép trên 80 px.
    expect(messageLog().scrollTop).toBe(80 + 15 * geometry.rowHeight);
  });

  it('tin mới tới ở cuối TRONG LÚC đang tải trang cũ → phần bù vẫn đúng 15 hàng, không giật xuống', async () => {
    const history = makeMessages(CV, 45);
    const gate = deferred();
    const { receive } = setupInbox({
      conversations: [makeConversation({ id: CV, customerId: 'c_1' })],
      url: '/admin/inbox?customer=c_1',
      messages: async (_id, url) => {
        if (url.searchParams.has('before')) await gate.promise;
        return pagedHistory(history)(url);
      },
    });
    await screen.findByText(history[44]?.text ?? '');

    scrollTo(80);
    await screen.findByText('Đang tải tin cũ hơn…');
    const live = makeMessage({ conversationId: CV, text: 'Khách vừa nhắn' });
    receive(chatMessage(live));
    expect(messageLog().scrollTop).toBe(80);

    await act(async () => {
      gate.resolve();
      await Promise.resolve();
    });
    await screen.findByText(history[0]?.text ?? '');
    expect(messageLog().scrollTop).toBe(80 + 15 * geometry.rowHeight);
  });
});

describe('Inbox: bám đáy và nút "Có tin mới" (E8)', () => {
  it('đang ở đáy, tin khách tới → tự xuống đáy, không có nút', async () => {
    const history = makeMessages(CV, 20);
    const { receive } = open(history);
    await screen.findByText(history[19]?.text ?? '');

    receive(chatMessage(makeMessage({ conversationId: CV, text: 'Tin mới' })));
    await waitFor(() => {
      expect(bubblesWithText('Tin mới')).toHaveLength(1);
    });
    expect(messageLog().scrollTop).toBe(maxScroll());
    expect(screen.queryByRole('button', { name: /Có tin mới/ })).toBeNull();
  });

  it('đang đọc tin cũ → không giật xuống, hiện nút; bấm nút → xuống đáy, nút mất', async () => {
    const history = makeMessages(CV, 20);
    const { receive } = open(history);
    await screen.findByText(history[19]?.text ?? '');

    scrollTo(200);
    receive(chatMessage(makeMessage({ conversationId: CV, text: 'Tin mới khi đang đọc' })));
    await waitFor(() => {
      expect(bubblesWithText('Tin mới khi đang đọc')).toHaveLength(1);
    });
    expect(messageLog().scrollTop).toBe(200);

    await userEvent.setup().click(screen.getByRole('button', { name: /Có tin mới/ }));
    expect(messageLog().scrollTop).toBe(maxScroll());
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Có tin mới/ })).toBeNull();
    });
  });

  it('tin admin vừa gửi luôn kéo xuống đáy, kể cả khi đang đọc tin cũ', async () => {
    const history = makeMessages(CV, 20);
    open(history);
    await screen.findByText(history[19]?.text ?? '');
    scrollTo(200);

    const user = userEvent.setup();
    await user.type(
      screen.getByRole('textbox', { name: 'Nội dung tin nhắn' }),
      'Shop trả lời{Enter}',
    );
    expect(bubblesWithText('Shop trả lời')).toHaveLength(1);
    expect(messageLog().scrollTop).toBe(maxScroll());
  });
});
