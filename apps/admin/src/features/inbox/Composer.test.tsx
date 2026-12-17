import { LIMITS } from '@shoppulse/shared-types';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { makeConversation, makeMessage } from './inbox.fixtures';
import { composer, conversationButton, sendsOf, setupInbox } from './inbox.test-utils';

const A = makeConversation({ id: 'cv_a', customerId: 'c_a', customerName: 'Trần Thị Bình' });
const B = makeConversation({ id: 'cv_b', customerId: 'c_b', customerName: 'Lê Văn Cường' });

function open(url = '/admin/inbox?customer=c_a') {
  return setupInbox({
    conversations: [A, B],
    histories: {
      cv_a: [makeMessage({ conversationId: 'cv_a', text: 'Tin của A' })],
      cv_b: [makeMessage({ conversationId: 'cv_b', text: 'Tin của B' })],
    },
    url,
  });
}

const sendButton = () => screen.getByRole('button', { name: 'Gửi' });

describe('Inbox: nháp theo hội thoại (test bắt buộc 6)', () => {
  it('(M13) nháp giữ khi chuyển A → B → A (và B giữ nháp của B)', async () => {
    open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.type(composer(), 'Nháp gửi Bình');

    await user.click(conversationButton(/Lê Văn Cường/));
    await screen.findByText('Tin của B');
    expect(composer()).toHaveProperty('value', '');
    await user.type(composer(), 'Nháp gửi Cường');

    await user.click(conversationButton(/Trần Thị Bình/));
    await screen.findByText('Tin của A');
    expect(composer()).toHaveProperty('value', 'Nháp gửi Bình');

    await user.click(conversationButton(/Lê Văn Cường/));
    await screen.findByText('Tin của B');
    expect(composer()).toHaveProperty('value', 'Nháp gửi Cường');
  });

  it('gửi xong thì nháp của hội thoại đó được xoá', async () => {
    open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.type(composer(), 'Gửi luôn{Enter}');
    expect(composer()).toHaveProperty('value', '');
    await user.click(conversationButton(/Lê Văn Cường/));
    await user.click(conversationButton(/Trần Thị Bình/));
    expect(composer()).toHaveProperty('value', '');
  });
});

describe('Inbox: giới hạn độ dài (test bắt buộc 7)', () => {
  it('(M14) 1 001 ký tự → bộ đếm báo vượt, nút Gửi tắt, Enter không gửi', async () => {
    const { client } = open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.click(composer());
    await user.paste('x'.repeat(LIMITS.CHAT_MAX_LENGTH + 1));

    expect(screen.getByText(/1001\/1000/)).toBeTruthy();
    expect(composer().getAttribute('aria-invalid')).toBe('true');
    expect(sendButton()).toHaveProperty('disabled', true);
    await user.keyboard('{Enter}');
    expect(sendsOf(client)).toEqual([]);
  });

  it('đúng 1 000 ký tự (sau trim) → gửi được; khoảng trắng hai đầu không tính', async () => {
    const { client } = open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.click(composer());
    const text = 'y'.repeat(LIMITS.CHAT_MAX_LENGTH);
    await user.paste(`   ${text}   `);

    expect(screen.getByText(/1000\/1000/)).toBeTruthy();
    expect(sendButton()).toHaveProperty('disabled', false);
    await user.keyboard('{Enter}');
    expect(sendsOf(client).map((item) => item.text)).toEqual([text]);
  });

  it('bộ đếm chỉ hiện từ 900 ký tự; chỉ có khoảng trắng → không gửi được', async () => {
    const { client } = open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.click(composer());
    await user.paste('z'.repeat(899));
    expect(screen.queryByText(/\/1000/)).toBeNull();
    await user.paste('z');
    expect(screen.getByText(/900\/1000/)).toBeTruthy();

    await user.clear(composer());
    await user.type(composer(), '    ');
    expect(sendButton()).toHaveProperty('disabled', true);
    await user.keyboard('{Enter}');
    expect(sendsOf(client)).toEqual([]);
  });
});

describe('Inbox: phím Enter (E11)', () => {
  it('Shift+Enter xuống dòng, không gửi; Enter gửi cả nội dung nhiều dòng', async () => {
    const { client } = open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.type(composer(), 'Dòng 1{Shift>}{Enter}{/Shift}Dòng 2');
    expect(sendsOf(client)).toEqual([]);
    expect(composer()).toHaveProperty('value', 'Dòng 1\nDòng 2');
    await user.keyboard('{Enter}');
    expect(sendsOf(client).map((item) => item.text)).toEqual(['Dòng 1\nDòng 2']);
  });

  it('(M9) Enter khi bộ gõ đang ghép chữ (isComposing) → không gửi', async () => {
    const { client } = open();
    const user = userEvent.setup();
    await screen.findByText('Tin của A');
    await user.type(composer(), 'Xin chaof');
    fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter', isComposing: true });
    expect(sendsOf(client)).toEqual([]);
    fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter' });
    expect(sendsOf(client).map((item) => item.text)).toEqual(['Xin chaof']);
  });
});
