import type { Message } from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { chatMessage, makeConversation, makeMessage, pagedHistory } from './inbox.fixtures';
import { bubblesWithText, composer, holdSendAcks, sendsOf, setupInbox } from './inbox.test-utils';

const CV = 'cv_1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function openAndSend(text: string) {
  /** Lịch sử phía "server"; test thêm tin vào đây để REST trả về khi tải lại. */
  const history: Message[] = [makeMessage({ conversationId: CV, text: 'Shop ơi' })];
  const view = setupInbox({
    conversations: [makeConversation({ id: CV, customerId: 'c_1', customerName: 'Nguyễn Văn An' })],
    url: '/admin/inbox?customer=c_1',
    messages: (_id, url) => pagedHistory(history)(url),
  });
  const acks = holdSendAcks(view.client);
  const user = userEvent.setup();
  await screen.findByText('Shop ơi');
  await user.type(composer(), `${text}{Enter}`);
  const [sent] = sendsOf(view.client);
  if (!sent) throw new Error('Chưa gửi chat:send');
  /** Tin server lưu cho lần gửi này (cùng clientId). */
  const saved: Message = makeMessage({
    conversationId: CV,
    sender: 'admin',
    text,
    clientId: sent.clientId,
  });
  return { ...view, acks, user, sent, saved, history };
}

const statusOf = (item: HTMLElement) => item.dataset.status;

describe('Inbox: gửi optimistic (test bắt buộc 1)', () => {
  it('Enter → hiện ngay "Đang gửi"; chat:send mang clientId UUID; ô nhập trống', async () => {
    const { sent } = await openAndSend('Dạ shop chào bạn');

    const [bubble] = bubblesWithText('Dạ shop chào bạn');
    expect(bubble && statusOf(bubble)).toBe('sending');
    expect(within(bubble as HTMLElement).getByText(/Đang gửi/)).toBeTruthy();
    expect(sent).toMatchObject({ conversationId: CV, text: 'Dạ shop chào bạn' });
    expect(sent.clientId).toMatch(UUID);
    expect(composer()).toHaveProperty('value', '');
  });

  it.each([
    ['ack trước, chat:message sau', 'ack-first'],
    ['chat:message trước, ack sau', 'event-first'],
  ] as const)('(M3) %s → đúng MỘT tin thật, không trùng', async (_name, order) => {
    const { acks, receive, saved } = await openAndSend('Đơn của bạn đã gửi');

    if (order === 'ack-first') {
      await acks.reply({ ok: true, data: saved });
      await waitFor(() => {
        expect(bubblesWithText('Đơn của bạn đã gửi').map(statusOf)).toEqual(['sent']);
      });
      receive(chatMessage(saved));
    } else {
      receive(chatMessage(saved));
      expect(bubblesWithText('Đơn của bạn đã gửi').map(statusOf)).toEqual(['sent']);
      await acks.reply({ ok: true, data: saved });
    }

    await waitFor(() => {
      expect(bubblesWithText('Đơn của bạn đã gửi').map(statusOf)).toEqual(['sent']);
    });
  });

  it('(M4) chat:message tới trước, rồi ack hết giờ → tin đã gửi, KHÔNG hiện "Không gửi được"', async () => {
    const { acks, receive, saved } = await openAndSend('Chờ chút nhé');

    receive(chatMessage(saved));
    await acks.reply({ ok: false, error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' } });

    expect(bubblesWithText('Chờ chút nhé').map(statusOf)).toEqual(['sent']);
    expect(screen.queryByText('Không gửi được')).toBeNull();
  });
});

describe('Inbox: gửi lỗi và gửi lại (test bắt buộc 2)', () => {
  it.each([
    ['server từ chối (RATE_LIMITED)', { code: 'RATE_LIMITED', message: 'Gửi tin quá nhanh' }],
    ['hết giờ ack', { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' }],
    ['chưa kết nối', { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' }],
  ] as const)(
    '(M5) %s → failed + "Gửi lại"; gửi lại đúng nội dung, cùng clientId',
    async (_name, error) => {
      const { acks, client, user, sent, saved } = await openAndSend('Mai giao hàng');

      await acks.reply({ ok: false, error });
      const [failed] = bubblesWithText('Mai giao hàng');
      expect(failed && statusOf(failed)).toBe('failed');
      expect(within(failed as HTMLElement).getByText('Không gửi được')).toBeTruthy();

      await user.click(within(failed as HTMLElement).getByRole('button', { name: 'Gửi lại' }));
      const sends = sendsOf(client);
      expect(sends).toHaveLength(2);
      expect(sends[1]).toEqual(sent);
      expect(bubblesWithText('Mai giao hàng').map(statusOf)).toEqual(['sending']);

      await acks.reply({ ok: true, data: saved });
      await waitFor(() => {
        expect(bubblesWithText('Mai giao hàng').map(statusOf)).toEqual(['sent']);
      });
    },
  );

  it('"Xoá" bỏ tin lỗi khỏi khung chat', async () => {
    const { acks, user } = await openAndSend('Tin sẽ xoá');
    await acks.reply({ ok: false, error: { code: 'RATE_LIMITED', message: 'Gửi tin quá nhanh' } });
    const [failed] = bubblesWithText('Tin sẽ xoá');
    await user.click(within(failed as HTMLElement).getByRole('button', { name: 'Xoá' }));
    expect(bubblesWithText('Tin sẽ xoá')).toEqual([]);
  });

  it('(M3b) ack hết giờ nhưng server đã lưu; resync tải lại qua REST → đúng MỘT bong bóng, hết lỗi', async () => {
    const { acks, client, calls, history, saved } = await openAndSend('Đơn đã xác nhận');
    await acks.reply({ ok: false, error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' } });
    expect(screen.getByText('Không gửi được')).toBeTruthy();

    // Server thật đã lưu tin; không có chat:message (mất kết nối), chỉ có resync.
    history.push(saved);
    const before = calls.messages.length;
    act(() => {
      client.emitResync();
    });
    await waitFor(() => {
      expect(calls.messages.length).toBeGreaterThan(before);
    });

    await waitFor(() => {
      expect(bubblesWithText('Đơn đã xác nhận').map(statusOf)).toEqual(['sent']);
    });
    expect(screen.queryByText('Không gửi được')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gửi lại' })).toBeNull();
  });
});
