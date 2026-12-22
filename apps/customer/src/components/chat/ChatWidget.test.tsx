import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { OrderDetailScreen } from '@/components/orders/OrderDetailScreen';
import { api, recordFetchCredentials, server } from '@/test/msw';
import { currentUrl, setLocation } from '@/test/navigation';
import { emitResync, makeOrderDetail } from '@/test/orders';

import { at, makeConversation, makeMessage, makeMessages } from './chat.fixtures';
import {
  chatDialog,
  chatInput,
  controlChatAcks,
  emitChat,
  emitsOf,
  EMPTY_TEXT,
  fab,
  findFab,
  liveText,
  LOAD_ERROR,
  openByFab,
  queryChatDialog,
  renderChat,
  savedMessage,
  sendButton,
  setPageVisible,
  shopMessage,
} from './chat.test-utils';

const bubbles = (text: string) => within(chatDialog()).queryAllByText(text);

describe('ChatWidget: test bắt buộc T19', () => {
  it('(4) "Hỏi shop về đơn này" ở chi tiết đơn → widget mở, ô nhập có sẵn "Đơn SP1024: " và có focus', async () => {
    const order = makeOrderDetail(1024);
    setLocation(`/orders/${order.id}`);
    server.use(http.get(api(`/orders/${order.id}`), () => HttpResponse.json(order)));
    const { user } = await renderChat({ page: <OrderDetailScreen id={order.id} /> });

    await user.click(await screen.findByRole('button', { name: 'Hỏi shop về đơn này' }));

    expect(await screen.findByRole('dialog', { name: 'Chat với shop' })).toBeTruthy();
    expect((chatInput() as HTMLTextAreaElement).value).toBe('Đơn SP1024: ');
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
  });

  it('(5) presence:admins → "Shop đang online" / "Shop sẽ trả lời sớm"; chưa có presence → như offline', async () => {
    const { client, user } = await renderChat();
    await openByFab(user);
    const presence = () => within(chatDialog()).getByTestId('chat-presence').textContent;
    expect(presence()).toBe('Shop sẽ trả lời sớm');

    emitChat(client, { event: 'presence:admins', payload: { online: true } });
    expect(presence()).toBe('Shop đang online');

    emitChat(client, { event: 'presence:admins', payload: { online: false } });
    expect(presence()).toBe('Shop sẽ trả lời sớm');
  });

  it('(6) bàn phím trên mobile: Enter trên Fab mở, focus ô nhập; Esc đóng, focus về Fab', async () => {
    const { user } = await renderChat();
    fab().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(queryChatDialog()).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(fab());
    });
  });

  it('(6, M13) bàn phím trên desktop (panel không modal): Esc đóng, focus về Fab; Esc ngoài panel không đóng', async () => {
    const { user } = await renderChat({ desktop: true });
    fab().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(document.activeElement).toBe(chatInput());
    });
    expect(chatDialog().getAttribute('aria-modal')).toBe('false');

    // Focus ở ngoài panel (trang phía sau vẫn dùng được): Esc không đóng.
    screen.getByRole('tab', { name: 'Tài khoản' }).focus();
    await user.keyboard('{Escape}');
    expect(chatDialog()).toBeTruthy();

    chatInput().focus();
    await user.keyboard('{Escape}');
    expect(queryChatDialog()).toBeNull();
    expect(document.activeElement).toBe(fab());
  });
});

describe('ChatWidget: tải lười và gộp', () => {
  it('(M14) đăng nhập → chỉ /me/conversation; mở widget lần đầu mới tải tin; mở lại không tải lại', async () => {
    const fetches = recordFetchCredentials();
    const messagesFetches = () => fetches.filter((item) => item.path.endsWith('/messages')).length;
    const { conv, hist, user } = await renderChat({ history: makeMessages(1, 3) });
    await conv.counter.until(1);
    expect(messagesFetches()).toBe(0);

    await openByFab(user);
    await hist.counter.until(1);
    await within(chatDialog()).findByText('Tin 3');

    await user.keyboard('{Escape}');
    await user.click(await findFab());
    await within(chatDialog()).findByText('Tin 3');
    expect(messagesFetches()).toBe(1);
    expect(conv.counter.count).toBe(1);
  });

  it('chat:message đầu tiên khi chưa mở → tải trang mới nhất; badge tăng', async () => {
    const history = makeMessages(1, 2);
    const { client, conv, hist } = await renderChat({ history });
    await conv.counter.until(1);
    history.push(makeMessage(3));
    emitChat(client, { event: 'chat:message', payload: makeMessage(3) });
    await hist.counter.until(1);
    await findFab('Chat với shop, 1 tin chưa đọc');
  });

  it('(M5) tin tới trong lúc tải trang mới nhất được gộp: đủ tin, không trùng', async () => {
    const history = makeMessages(1, 30);
    const { client, hist, user } = await renderChat({ history });
    let release: () => void = () => undefined;
    hist.setGate(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await user.click(fab());
    await hist.counter.until(1);
    emitChat(client, { event: 'chat:message', payload: makeMessage(31) });
    // Server đã đọc DB trước tin 31: trang không có tin 31.
    release();
    await within(chatDialog()).findByText('Tin 1');
    expect(bubbles('Tin 31')).toHaveLength(1);
    expect(within(chatDialog()).getAllByRole('listitem')).toHaveLength(31);
  });

  it('badge lấy unreadByCustomer từ /me/conversation ngay khi đăng nhập', async () => {
    await renderChat({
      conversation: makeConversation({ unreadByCustomer: 3, lastMessageAt: at(3) }),
    });
    await findFab('Chat với shop, 3 tin chưa đọc');
  });
});

describe('ChatWidget: gửi tin', () => {
  async function openReady(history = makeMessages(1, 2)) {
    const setup = await renderChat({ history });
    await setup.conv.counter.until(1);
    await openByFab(setup.user);
    await within(chatDialog()).findByText('Tin 2');
    return setup;
  }

  it('(9, M1) Enter → tin hiện ngay "Đang gửi…"; ack ok → tin thật; chat:message cùng clientId không tạo bản thứ 2', async () => {
    const { client, user } = await openReady();
    const acks = controlChatAcks(client);
    await user.type(chatInput(), 'Xin chào shop{Enter}');
    await acks.until(1);
    const call = acks.calls[0];
    if (!call) throw new Error('chưa gửi');
    expect(call.payload).toMatchObject({ conversationId: 'cv_1', text: 'Xin chào shop' });
    expect(bubbles('Xin chào shop')).toHaveLength(1);
    expect(within(chatDialog()).getByText('Đang gửi…')).toBeTruthy();
    expect((chatInput() as HTMLTextAreaElement).value).toBe('');

    const saved = savedMessage(call, 10);
    await act(async () => {
      acks.ok(0, saved);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(within(chatDialog()).queryByText('Đang gửi…')).toBeNull();
    });
    emitChat(client, { event: 'chat:message', payload: saved });
    expect(bubbles('Xin chào shop')).toHaveLength(1);
  });

  it('(9, M7) ack hết giờ → "Gửi lỗi" + "Gửi lại"; bấm → gửi lại đúng nội dung, cùng clientId; "Xoá" bỏ tin lỗi', async () => {
    const { client, user } = await openReady();
    const acks = controlChatAcks(client);
    await user.type(chatInput(), 'Đơn của tôi đâu?{Enter}');
    await acks.until(1);
    await act(async () => {
      acks.fail(0, 'ACK_TIMEOUT');
      await Promise.resolve();
    });
    await within(chatDialog()).findByText('Gửi lỗi');
    expect(liveText()).toBe('Tin nhắn gửi lỗi. Bấm Gửi lại để thử lần nữa.');

    await user.click(within(chatDialog()).getByRole('button', { name: 'Gửi lại' }));
    await acks.until(2);
    expect(acks.calls[1]?.payload).toEqual(acks.calls[0]?.payload);
    expect(within(chatDialog()).getByText('Đang gửi…')).toBeTruthy();

    await act(async () => {
      acks.fail(1, 'NOT_CONNECTED');
      await Promise.resolve();
    });
    await user.click(await within(chatDialog()).findByRole('button', { name: 'Xoá' }));
    expect(bubbles('Đơn của tôi đâu?')).toHaveLength(0);
  });

  it('chưa kết nối (client giả trả NOT_CONNECTED) → lỗi ngay, nháp đã xoá', async () => {
    const { user } = await openReady();
    await user.type(chatInput(), 'alo{Enter}');
    await within(chatDialog()).findByText('Gửi lỗi');
    expect((chatInput() as HTMLTextAreaElement).value).toBe('');
  });

  it('(10) Shift+Enter xuống dòng; Enter khi đang ghép chữ (IME) không gửi; nút Gửi cũng gửi', async () => {
    const { client, user } = await openReady();
    const acks = controlChatAcks(client);
    await user.type(chatInput(), 'dòng 1{Shift>}{Enter}{/Shift}dòng 2');
    expect((chatInput() as HTMLTextAreaElement).value).toBe('dòng 1\ndòng 2');
    fireEvent.keyDown(chatInput(), { key: 'Enter', isComposing: true });
    expect(acks.calls).toHaveLength(0);

    await user.click(sendButton());
    await acks.until(1);
    expect(acks.calls[0]?.payload.text).toBe('dòng 1\ndòng 2');
  });

  it('(10) chỉ khoảng trắng hoặc quá 1.000 ký tự (sau trim) → không gửi được, có bộ đếm và lỗi', async () => {
    const { client, user } = await openReady();
    const acks = controlChatAcks(client);
    fireEvent.change(chatInput(), { target: { value: '    ' } });
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(chatInput(), { target: { value: `  ${'x'.repeat(1000)}  ` } });
    expect((sendButton() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText('1000/1000')).toBeTruthy();

    fireEvent.change(chatInput(), { target: { value: 'x'.repeat(1001) } });
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('1001/1000 · Vượt giới hạn 1000 ký tự, không gửi được')).toBeTruthy();
    await user.type(chatInput(), '{Enter}');
    expect(acks.calls).toHaveLength(0);
  });
});

describe('ChatWidget: typing', () => {
  it('(11, M10) gõ liên tục 5 giây → chat:typing true ≤ 3 lần; ngừng 3 giây → false; gửi tin → false ngay', async () => {
    const { client, user } = await renderChat();
    await openByFab(user);
    await within(chatDialog()).findByText(EMPTY_TEXT);
    // Đồng hồ giả: throttle 2 giây và 3 giây ngừng gõ là chính kịch bản cần kiểm.
    vi.useFakeTimers();
    let text = '';
    for (let ms = 0; ms < 5_000; ms += 250) {
      text += 'a';
      fireEvent.change(chatInput(), { target: { value: text } });
      act(() => {
        vi.advanceTimersByTime(250);
      });
    }
    const trues = emitsOf(client, 'chat:typing').filter(
      (payload) => (payload as { isTyping: boolean }).isTyping,
    );
    expect(trues.length).toBeGreaterThan(0);
    expect(trues.length).toBeLessThanOrEqual(3);
    expect(emitsOf(client, 'chat:typing')).not.toContainEqual({
      conversationId: 'cv_1',
      isTyping: false,
    });
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(emitsOf(client, 'chat:typing').at(-1)).toEqual({
      conversationId: 'cv_1',
      isTyping: false,
    });

    fireEvent.change(chatInput(), { target: { value: 'gửi luôn' } });
    expect(emitsOf(client, 'chat:typing').at(-1)).toEqual({
      conversationId: 'cv_1',
      isTyping: true,
    });
    fireEvent.keyDown(chatInput(), { key: 'Enter' });
    expect(emitsOf(client, 'chat:typing').at(-1)).toEqual({
      conversationId: 'cv_1',
      isTyping: false,
    });
  });

  it('đóng widget khi đang báo gõ → false', async () => {
    const { client, user } = await renderChat();
    await openByFab(user);
    await within(chatDialog()).findByText(EMPTY_TEXT);
    fireEvent.change(chatInput(), { target: { value: 'a' } });
    await user.keyboard('{Escape}');
    expect(emitsOf(client, 'chat:typing')).toEqual([
      { conversationId: 'cv_1', isTyping: true },
      { conversationId: 'cv_1', isTyping: false },
    ]);
  });

  it('(12, M11, M15) "Shop đang gõ…": tắt sau 3 giây nếu không có false, true mới khởi động lại; tin của shop tắt ngay; typing của khách bị bỏ', async () => {
    const { client, user } = await renderChat();
    await openByFab(user);
    const typing = () => within(chatDialog()).queryByText('Shop đang gõ…');

    emitChat(client, { event: 'chat:typing', payload: { sender: 'customer', isTyping: true } });
    expect(typing()).toBeNull();

    // Đồng hồ giả: tự tắt sau TYPING_TIMEOUT_MS là chính kịch bản.
    vi.useFakeTimers();
    emitChat(client, { event: 'chat:typing', payload: { sender: 'admin', isTyping: true } });
    expect(typing()).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    emitChat(client, { event: 'chat:typing', payload: { sender: 'admin', isTyping: true } });
    act(() => {
      vi.advanceTimersByTime(2_999);
    });
    expect(typing()).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(typing()).toBeNull();

    emitChat(client, { event: 'chat:typing', payload: { sender: 'admin', isTyping: true } });
    expect(typing()).toBeTruthy();
    emitChat(client, { event: 'chat:message', payload: shopMessage(1, 'Shop trả lời') });
    expect(typing()).toBeNull();
  });
});

describe('ChatWidget: đã đọc, đã xem, chưa đọc', () => {
  it('(M3) mở khi có tin chưa đọc → một chat:read (khi đã kết nối), badge về 0; mở lại khi không còn gì → không gửi', async () => {
    const { client, user } = await renderChat({
      conversation: makeConversation({ unreadByCustomer: 2, lastMessageAt: at(2) }),
      history: makeMessages(1, 2),
    });
    await findFab('Chat với shop, 2 tin chưa đọc');
    await openByFab(user);
    // Chưa kết nối: chờ (emit khi chưa nối bị bỏ, D-050).
    expect(emitsOf(client, 'chat:read')).toEqual([]);
    act(() => {
      client.emitStatus('connected');
    });
    expect(emitsOf(client, 'chat:read')).toEqual([{ conversationId: 'cv_1' }]);

    await user.keyboard('{Escape}');
    await user.click(await findFab('Chat với shop'));
    expect(emitsOf(client, 'chat:read')).toHaveLength(1);
  });

  it('badge về 0 → chữ trong Fab không còn số cũ (tên đọc được chứa chữ đang hiện, WCAG 2.5.3)', async () => {
    const { client, user } = await renderChat({
      conversation: makeConversation({ unreadByCustomer: 2, lastMessageAt: at(2) }),
      history: makeMessages(1, 2),
    });
    const before = await findFab('Chat với shop, 2 tin chưa đọc');
    expect(before.textContent).toContain('2');
    act(() => {
      client.emitStatus('connected');
    });
    await openByFab(user);
    await user.keyboard('{Escape}');
    const after = await findFab('Chat với shop');
    expect(after.textContent?.trim()).toBe('');
  });

  it('tin shop khi đóng → badge tăng; khi đang mở → chat:read, badge không tăng', async () => {
    const { client, conv, user } = await renderChat();
    await conv.counter.until(1);
    act(() => {
      client.emitStatus('connected');
    });
    emitChat(client, { event: 'chat:message', payload: shopMessage(1) });
    await findFab('Chat với shop, 1 tin chưa đọc');
    expect(liveText()).toBe('Shop: Tin 1');

    await openByFab(user);
    expect(emitsOf(client, 'chat:read')).toHaveLength(1);
    emitChat(client, { event: 'chat:message', payload: shopMessage(2) });
    expect(emitsOf(client, 'chat:read')).toHaveLength(2);
    await user.keyboard('{Escape}');
    await findFab('Chat với shop');
  });

  it('(M18) tab ẩn khi đang mở → tin shop tính là chưa đọc, không gửi chat:read; tab hiện lại → gửi', async () => {
    const { client, conv, user } = await renderChat();
    await conv.counter.until(1);
    act(() => {
      client.emitStatus('connected');
    });
    await openByFab(user);
    setPageVisible(false);
    try {
      emitChat(client, { event: 'chat:message', payload: shopMessage(1) });
      expect(emitsOf(client, 'chat:read')).toEqual([]);
      setPageVisible(true);
      expect(emitsOf(client, 'chat:read')).toEqual([{ conversationId: 'cv_1' }]);
    } finally {
      setPageVisible(true);
    }
  });

  it('chat:read của shop → "Đã xem" dưới tin cuối của khách đã được xem', async () => {
    const history = [
      makeMessage(1, { sender: 'customer', clientId: 'a', text: 'Hỏi 1' }),
      makeMessage(2, { sender: 'customer', clientId: 'b', text: 'Hỏi 2' }),
    ];
    const { client, user } = await renderChat({ history });
    await openByFab(user);
    await within(chatDialog()).findByText('Hỏi 2');
    expect(within(chatDialog()).queryByText('Đã xem')).toBeNull();
    emitChat(client, { event: 'chat:read', payload: { reader: 'admin', readAt: at(2) } });
    const seen = within(chatDialog()).getAllByText('Đã xem');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.closest('li')?.textContent).toContain('Hỏi 2');
  });

  it('(18) live region: tin tải từ lịch sử không được đọc, tin shop mới thì đọc', async () => {
    const { client, user } = await renderChat({ history: makeMessages(1, 3) });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 3');
    expect(liveText()).toBe('');
    emitChat(client, { event: 'chat:message', payload: shopMessage(4, 'Đơn đã gửi đi rồi ạ') });
    expect(liveText()).toBe('Shop: Đơn đã gửi đi rồi ạ');
  });
});

describe('ChatWidget: lỗi và resync', () => {
  it('(15) /me/conversation 500 lúc đăng nhập → mở widget thấy lỗi + "Thử lại", không rời trang; thử lại → có tin', async () => {
    setLocation('/orders');
    const { conv, user } = await renderChat({
      history: makeMessages(1, 2),
      prepare: ({ conv: endpoint }) => {
        endpoint.set(() => HttpResponse.json({}, { status: 500 }));
      },
    });
    await conv.counter.until(1);
    await openByFab(user);
    await within(chatDialog()).findByText(LOAD_ERROR);
    expect((sendButton() as HTMLButtonElement).disabled).toBe(true);
    expect(currentUrl()).toBe('/orders');

    conv.set(() => HttpResponse.json(makeConversation()));
    await user.click(within(chatDialog()).getByRole('button', { name: 'Thử lại' }));
    await within(chatDialog()).findByText('Tin 2');
    expect(conv.counter.count).toBe(2);
  });

  it('(15) lịch sử 401 khi refresh `unavailable` (resync) → giữ tin + cảnh báo + "Thử lại", không về /login', async () => {
    setLocation('/orders');
    const { hist, user } = await renderChat({ history: makeMessages(1, 2) });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 2');
    hist.setFailure(() =>
      HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 }),
    );
    server.use(http.post(api('/auth/refresh'), () => HttpResponse.json({}, { status: 503 })));

    emitResync();
    await within(chatDialog()).findByText(LOAD_ERROR);
    expect(within(chatDialog()).getByText('Tin 2')).toBeTruthy();
    expect(currentUrl()).toBe('/orders');

    hist.setFailure(null);
    await user.click(within(chatDialog()).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(within(chatDialog()).queryByText(LOAD_ERROR)).toBeNull();
    });
  });

  it('(15) lần tải tin đầu lỗi → lỗi thay danh sách; "Thử lại" tải lại', async () => {
    const { hist, user } = await renderChat({
      history: makeMessages(1, 2),
      prepare: ({ hist: endpoint }) => {
        endpoint.setFailure(() => HttpResponse.json({}, { status: 500 }));
      },
    });
    await openByFab(user);
    await within(chatDialog()).findByText(LOAD_ERROR);
    hist.setFailure(null);
    await user.click(within(chatDialog()).getByRole('button', { name: 'Thử lại' }));
    await within(chatDialog()).findByText('Tin 2');
    expect(hist.counter.count).toBe(2);
  });

  it('(14) resync → tải lại hội thoại và trang mới nhất; tin gửi lỗi còn nguyên', async () => {
    const history = makeMessages(1, 2);
    const { conv, hist, user } = await renderChat({ history });
    await openByFab(user);
    await within(chatDialog()).findByText('Tin 2');
    await user.type(chatInput(), 'chưa gửi được{Enter}');
    await within(chatDialog()).findByText('Gửi lỗi');

    history.push(makeMessage(3, { text: 'Tin lỡ khi mất mạng' }));
    emitResync();
    await within(chatDialog()).findByText('Tin lỡ khi mất mạng');
    expect(conv.counter.count).toBe(2);
    expect(hist.counter.count).toBe(2);
    expect(within(chatDialog()).getByText('chưa gửi được')).toBeTruthy();
    expect(within(chatDialog()).getByText('Gửi lỗi')).toBeTruthy();
  });
});
