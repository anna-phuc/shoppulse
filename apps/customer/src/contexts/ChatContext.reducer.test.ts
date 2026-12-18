import { describe, expect, it } from 'vitest';

import {
  at,
  CONVERSATION_ID,
  makeConversation,
  makeMessage,
  makeMessages,
  page,
} from '@/components/chat/chat.fixtures';

import {
  chatReducer,
  historyStatus,
  initialChatState,
  needsHistory,
  type ChatAction,
  type ChatState,
  type OutboxEntry,
} from './ChatContext.reducer';
import { buildThread, lastSeenOwnId } from './ChatContext.selectors';

describe('chatReducer (khung T17)', () => {
  it('opened mở widget, điền sẵn nháp nếu có; mở lại không prefill thì giữ nháp', () => {
    const opened = chatReducer(initialChatState, { type: 'opened', prefill: 'Đơn SP1: ' });
    expect(opened).toEqual({ ...initialChatState, open: true, draft: 'Đơn SP1: ' });
    expect(chatReducer(opened, { type: 'opened' })).toBe(opened);
  });

  it('closed giữ nháp; đóng khi đã đóng → cùng state', () => {
    const closed = chatReducer({ ...initialChatState, open: true, draft: 'a' }, { type: 'closed' });
    expect(closed).toEqual({ ...initialChatState, open: false, draft: 'a' });
    expect(chatReducer(closed, { type: 'closed' })).toBe(closed);
  });

  it('reset về state ban đầu', () => {
    expect(chatReducer({ ...initialChatState, open: true, draft: 'a' }, { type: 'reset' })).toBe(
      initialChatState,
    );
  });
});

// ---------------------------------------------------------------- T19

const CV = CONVERSATION_ID;
const conversationReady = (overrides: Partial<ChatState> = {}): ChatState => ({
  ...initialChatState,
  conversationId: CV,
  conversationStatus: 'ready',
  ...overrides,
});
const run = (state: ChatState, ...actions: ChatAction[]) => actions.reduce(chatReducer, state);
const outbox = (clientId: string, status: OutboxEntry['status'] = 'sending'): OutboxEntry => ({
  clientId,
  text: `nội dung ${clientId}`,
  createdAt: at(100),
  status,
});
const own = (n: number, clientId: string) =>
  makeMessage(n, { sender: 'customer', clientId, text: `nội dung ${clientId}` });

describe('chatReducer: opened và prefill (Q6)', () => {
  it('nháp trống → prefill', () => {
    expect(chatReducer(initialChatState, { type: 'opened', prefill: 'Đơn SP1: ' }).draft).toBe(
      'Đơn SP1: ',
    );
    const blank = { ...initialChatState, draft: '  ' };
    expect(chatReducer(blank, { type: 'opened', prefill: 'Đơn SP1: ' }).draft).toBe('Đơn SP1: ');
  });

  it('nháp đã bắt đầu bằng prefill → giữ nguyên (mở lại từ cùng đơn)', () => {
    const state = { ...initialChatState, open: true, draft: 'Đơn SP1: giao chậm' };
    expect(chatReducer(state, { type: 'opened', prefill: 'Đơn SP1: ' })).toBe(state);
  });

  it('(M19) nháp khác → prefill + nháp, không cắt khi vượt 1.000 ký tự', () => {
    const typed = 'x'.repeat(995);
    const next = chatReducer(
      { ...initialChatState, draft: typed },
      { type: 'opened', prefill: 'Đơn SP2: ' },
    );
    expect(next.draft).toBe(`Đơn SP2: ${typed}`);
    expect(next.draft.length).toBe(1004);
  });

  it('(M3) mở khi có tin chưa đọc → unread 0, cần gửi chat:read; không có gì chưa đọc → không gửi', () => {
    const opened = chatReducer(conversationReady({ unread: 3 }), { type: 'opened' });
    expect(opened).toMatchObject({ open: true, unread: 0, readPending: true });
    expect(chatReducer(conversationReady(), { type: 'opened' }).readPending).toBe(false);
  });

  it('mở khi tab ẩn → chưa coi là đã đọc; tab hiện lại → đọc', () => {
    const hidden = conversationReady({ unread: 2, pageVisible: false });
    const opened = chatReducer(hidden, { type: 'opened' });
    expect(opened).toMatchObject({ unread: 2, readPending: false });
    expect(chatReducer(opened, { type: 'visibilityChanged', visible: true })).toMatchObject({
      unread: 0,
      readPending: true,
      pageVisible: true,
    });
  });
});

describe('chatReducer: outbox, ack và thay theo clientId', () => {
  const sent = run(conversationReady({ draft: 'chào shop' }), {
    type: 'sendStarted',
    clientId: 'k1',
    text: 'chào shop',
    createdAt: at(100),
  });

  it('sendStarted thêm mục sending, xoá nháp', () => {
    expect(sent.outbox).toEqual([{ ...outbox('k1'), text: 'chào shop' }]);
    expect(sent.draft).toBe('');
  });

  it('(M1) chat:message cùng clientId tới trước ack → thay mục outbox; ack ok tới sau không thêm', () => {
    const real = own(100, 'k1');
    const afterEvent = chatReducer(sent, { type: 'messageReceived', message: real });
    expect(afterEvent.messages).toEqual([real]);
    expect(afterEvent.outbox).toEqual([]);
    expect(chatReducer(afterEvent, { type: 'sendSucceeded', clientId: 'k1', message: real })).toBe(
      afterEvent,
    );
  });

  it('ack ok tới trước → tin thật; chat:message cùng clientId tới sau → cùng state', () => {
    const real = own(100, 'k1');
    const acked = chatReducer(sent, { type: 'sendSucceeded', clientId: 'k1', message: real });
    expect(acked.messages).toEqual([real]);
    expect(acked.outbox).toEqual([]);
    expect(chatReducer(acked, { type: 'messageReceived', message: real })).toBe(acked);
  });

  it('(M4) ack hết giờ sau khi tin thật đã tới → giữ tin, không báo lỗi', () => {
    const afterEvent = chatReducer(sent, { type: 'messageReceived', message: own(100, 'k1') });
    expect(chatReducer(afterEvent, { type: 'sendFailed', clientId: 'k1' })).toBe(afterEvent);
  });

  it('sendFailed → failed; gửi lại cùng clientId → sending, giữ vị trí; "Xoá" chỉ xoá mục lỗi', () => {
    const two = run(sent, { type: 'sendStarted', clientId: 'k2', text: 'b', createdAt: at(101) });
    const failed = chatReducer(two, { type: 'sendFailed', clientId: 'k1' });
    expect(failed.outbox.map((entry) => [entry.clientId, entry.status])).toEqual([
      ['k1', 'failed'],
      ['k2', 'sending'],
    ]);
    const retried = chatReducer(failed, {
      type: 'sendStarted',
      clientId: 'k1',
      text: 'chào shop',
      createdAt: at(102),
    });
    expect(retried.outbox.map((entry) => [entry.clientId, entry.status])).toEqual([
      ['k1', 'sending'],
      ['k2', 'sending'],
    ]);
    expect(chatReducer(retried, { type: 'sendDiscarded', clientId: 'k1' })).toBe(retried);
    expect(chatReducer(failed, { type: 'sendDiscarded', clientId: 'k1' }).outbox).toEqual([
      { ...outbox('k2'), text: 'b', createdAt: at(101) },
    ]);
  });

  it('ack muộn của phiên trước (sau reset) bị bỏ', () => {
    const reset = chatReducer(sent, { type: 'reset' });
    expect(
      chatReducer(reset, { type: 'sendSucceeded', clientId: 'k1', message: own(100, 'k1') }),
    ).toBe(reset);
  });

  it('tin của hội thoại khác bị bỏ; tin trùng id → cùng state', () => {
    const state = conversationReady({ messages: [makeMessage(1)] });
    expect(
      chatReducer(state, {
        type: 'messageReceived',
        message: makeMessage(2, { conversationId: 'cv_khac' }),
      }),
    ).toBe(state);
    expect(chatReducer(state, { type: 'messageReceived', message: makeMessage(1) })).toBe(state);
  });

  it('chèn đúng thứ tự (createdAt, id) khi tin tới sai thứ tự', () => {
    const state = run(
      conversationReady(),
      { type: 'messageReceived', message: makeMessage(3) },
      { type: 'messageReceived', message: makeMessage(1) },
      { type: 'messageReceived', message: makeMessage(2) },
    );
    expect(state.messages.map((message) => message.id)).toEqual(['m_0001', 'm_0002', 'm_0003']);
  });
});

describe('chatReducer: unread', () => {
  it('(M2) tin shop khi đóng +1; khi đang mở (tab hiện) không tăng mà cần chat:read', () => {
    const closed = chatReducer(conversationReady(), {
      type: 'messageReceived',
      message: makeMessage(1),
    });
    expect(closed.unread).toBe(1);
    const open = chatReducer(conversationReady({ open: true }), {
      type: 'messageReceived',
      message: makeMessage(1),
    });
    expect(open).toMatchObject({ unread: 0, readPending: true });
  });

  it('(M18) đang mở nhưng tab ẩn → +1, không gửi chat:read', () => {
    const next = chatReducer(conversationReady({ open: true, pageVisible: false }), {
      type: 'messageReceived',
      message: makeMessage(1),
    });
    expect(next).toMatchObject({ unread: 1, readPending: false });
  });

  it('tin của khách (tab khác) và tin đã có không tăng unread', () => {
    const state = run(
      conversationReady(),
      { type: 'messageReceived', message: own(1, 'x') },
      { type: 'messageReceived', message: makeMessage(2) },
      { type: 'messageReceived', message: makeMessage(2) },
    );
    expect(state.unread).toBe(1);
  });

  it('(M16, M20) conversationLoaded: cộng tin shop tạo sau lastMessageAt, tin đúng mốc đã được tính', () => {
    const received = run(
      { ...initialChatState, conversationKey: 0 },
      { type: 'messageReceived', message: makeMessage(5) },
      { type: 'messageReceived', message: makeMessage(6) },
    );
    expect(received.unread).toBe(2);
    // Server đọc sau khi tin 5 đã lưu (lastMessageAt = createdAt của tin 5): tin 5 nằm trong 3, tin 6 thì chưa.
    const loaded = chatReducer(received, {
      type: 'conversationLoaded',
      key: 0,
      conversation: makeConversation({ unreadByCustomer: 3, lastMessageAt: at(5) }),
    });
    expect(loaded.unread).toBe(4);
    expect(loaded).toMatchObject({ conversationStatus: 'ready', unreadSince: at(5) });
    // Tin 6 tới lại (ví dụ qua sync) không đếm thêm; tin 7 sau ảnh chụp thì đếm.
    expect(chatReducer(loaded, { type: 'messageReceived', message: makeMessage(6) })).toBe(loaded);
    expect(chatReducer(loaded, { type: 'messageReceived', message: makeMessage(7) }).unread).toBe(
      5,
    );
  });

  it('conversationLoaded với lastMessageAt null → đếm mọi tin shop đã nhận chưa đọc', () => {
    const received = run(
      initialChatState,
      { type: 'messageReceived', message: makeMessage(1) },
      { type: 'messageReceived', message: makeMessage(2, { readAt: at(3) }) },
      { type: 'messageReceived', message: own(3, 'x') },
    );
    const loaded = chatReducer(received, {
      type: 'conversationLoaded',
      key: 0,
      conversation: makeConversation({ unreadByCustomer: 0, lastMessageAt: null }),
    });
    expect(loaded.unread).toBe(1);
  });

  it('conversationLoaded khi đang mở → unread 0, cần chat:read nếu có tin chưa đọc', () => {
    const loaded = chatReducer(
      { ...initialChatState, open: true },
      {
        type: 'conversationLoaded',
        key: 0,
        conversation: makeConversation({ unreadByCustomer: 2, lastMessageAt: at(1) }),
      },
    );
    expect(loaded).toMatchObject({ unread: 0, readPending: true, conversationId: CV });
  });

  it('conversationLoaded có khoá cũ bị bỏ; lỗi khi đã có ảnh chụp giữ ảnh chụp', () => {
    const state = { ...initialChatState, conversationKey: 2 };
    expect(
      chatReducer(state, { type: 'conversationLoaded', key: 1, conversation: makeConversation() }),
    ).toBe(state);
    const ready = conversationReady({ conversationKey: 3 });
    expect(chatReducer(ready, { type: 'conversationFailed', key: 3 })).toBe(ready);
    expect(chatReducer(state, { type: 'conversationFailed', key: 2 }).conversationStatus).toBe(
      'error',
    );
  });

  it('chat:read của chính khách (tab khác) → unread 0; readSent tắt readPending', () => {
    const state = conversationReady({ unread: 4, readPending: true });
    const read = chatReducer(state, { type: 'readReceived', reader: 'customer', readAt: at(9) });
    expect(read.unread).toBe(0);
    expect(chatReducer(read, { type: 'readSent' }).readPending).toBe(false);
  });
});

describe('chatReducer: lịch sử (lười, gộp không cần hold-and-replay)', () => {
  it('tin đầu tiên khi chưa tải → loading; mở lần đầu chỉ cần tải (needsHistory)', () => {
    const received = chatReducer(initialChatState, {
      type: 'messageReceived',
      message: makeMessage(1),
    });
    expect(received).toMatchObject({ loading: 'loading', conversationId: CV });
    expect(needsHistory(received)).toBe(true);

    expect(needsHistory(conversationReady())).toBe(false);
    const opened = chatReducer(conversationReady(), { type: 'opened' });
    expect(needsHistory(opened)).toBe(true);
    expect(historyStatus(opened)).toBe('loading');
    expect(needsHistory({ ...opened, conversationId: null })).toBe(false);
  });

  it('(M5) tin tới trong lúc tải được gộp với trang (không mất, không trùng)', () => {
    const live = makeMessage(31);
    const state = run(
      conversationReady({ open: true }),
      { type: 'messageReceived', message: live },
      { type: 'historyLoaded', key: 0, page: page(makeMessages(2, 31), true) },
    );
    expect(state.messages.map((message) => message.id)).toEqual(
      makeMessages(2, 31).map((message) => message.id),
    );
    expect(state).toMatchObject({ loading: 'ready', hasMore: true });
  });

  it('trang rỗng giữ tin đang có; resync bỏ tin cũ hơn trang mới nhất', () => {
    const live = makeMessage(1);
    const empty = run(
      conversationReady({ loading: 'loading' }),
      { type: 'messageReceived', message: live },
      { type: 'historyLoaded', key: 0, page: page([]) },
    );
    expect(empty.messages).toEqual([live]);

    const loaded = conversationReady({ loading: 'ready', messages: makeMessages(1, 5) });
    const resync = chatReducer(loaded, { type: 'resyncRequired' });
    expect(resync).toMatchObject({ loading: 'loading', historyKey: 1, conversationKey: 1 });
    const after = chatReducer(resync, {
      type: 'historyLoaded',
      key: 1,
      page: page(makeMessages(40, 45), true),
    });
    expect(after.messages.map((message) => message.id)).toEqual(
      makeMessages(40, 45).map((message) => message.id),
    );
    expect(after.hasMore).toBe(true);
  });

  it('historyLoaded khoá cũ bị bỏ; readAt của server không bị bản không readAt đè', () => {
    const state = conversationReady({ loading: 'loading', historyKey: 2 });
    expect(chatReducer(state, { type: 'historyLoaded', key: 1, page: page([]) })).toBe(state);

    const ownSeen = { ...own(1, 'k'), readAt: at(2) };
    const merged = run(conversationReady({ loading: 'loading', messages: [ownSeen] }), {
      type: 'historyLoaded',
      key: 0,
      page: page([own(1, 'k')]),
    });
    expect(merged.messages[0]?.readAt).toBe(at(2));
  });

  it('historyLoaded sau ảnh chụp: tin shop mới tạo sau mốc → +1 khi đóng', () => {
    const state = conversationReady({ loading: 'loading', unreadSince: at(5) });
    const loaded = chatReducer(state, {
      type: 'historyLoaded',
      key: 0,
      page: page([makeMessage(5), makeMessage(6)]),
    });
    expect(loaded.unread).toBe(1);
  });

  it('historyFailed → error; retryLoad tải lại hội thoại và lịch sử đang lỗi', () => {
    const failed = run(
      { ...initialChatState, conversationStatus: 'error', loading: 'loading' },
      { type: 'historyFailed', key: 0 },
    );
    expect(failed.loading).toBe('error');
    expect(chatReducer(failed, { type: 'retryLoad' })).toMatchObject({
      conversationStatus: 'loading',
      conversationKey: 1,
      loading: 'loading',
      historyKey: 1,
    });
  });

  it('(M6) olderLoaded chèn đầu; trang của danh sách cũ (sau resync) bị bỏ', () => {
    const state = conversationReady({
      loading: 'ready',
      messages: makeMessages(31, 60),
      hasMore: true,
      olderStatus: 'loading',
    });
    const older = chatReducer(state, {
      type: 'olderLoaded',
      before: 'm_0031',
      page: page(makeMessages(1, 30), false),
    });
    expect(older.messages).toHaveLength(60);
    expect(older.messages[0]?.id).toBe('m_0001');
    expect(older).toMatchObject({ hasMore: false, olderStatus: 'idle' });

    const stale = chatReducer(state, {
      type: 'olderLoaded',
      before: 'm_0001',
      page: page(makeMessages(1, 30)),
    });
    expect(stale.messages).toBe(state.messages);
    expect(stale.olderStatus).toBe('idle');
    expect(chatReducer(state, { type: 'olderFailed', before: 'm_0031' }).olderStatus).toBe('error');
  });

  it('resync khi chưa tải lịch sử chỉ tải lại hội thoại', () => {
    const next = chatReducer(conversationReady(), { type: 'resyncRequired' });
    expect(next).toMatchObject({
      loading: 'idle',
      conversationKey: 1,
      conversationStatus: 'ready',
    });
  });
});

describe('chatReducer: typing, presence, đã xem, nháp', () => {
  it('(M11) typing true tăng token; typingExpired chỉ tắt khi đúng token; tin shop tắt ngay', () => {
    const first = chatReducer(conversationReady(), { type: 'typingChanged', isTyping: true });
    const second = chatReducer(first, { type: 'typingChanged', isTyping: true });
    expect(second.typingToken).toBe(first.typingToken + 1);
    expect(chatReducer(second, { type: 'typingExpired', token: first.typingToken })).toBe(second);
    expect(
      chatReducer(second, { type: 'typingExpired', token: second.typingToken }).typingFromShop,
    ).toBe(false);
    expect(
      chatReducer(second, { type: 'messageReceived', message: makeMessage(1) }).typingFromShop,
    ).toBe(false);
    expect(chatReducer(second, { type: 'typingChanged', isTyping: false }).typingFromShop).toBe(
      false,
    );
  });

  it('presenceChanged; cùng giá trị → cùng state', () => {
    const online = chatReducer(initialChatState, { type: 'presenceChanged', online: true });
    expect(online.shopOnline).toBe(true);
    expect(chatReducer(online, { type: 'presenceChanged', online: true })).toBe(online);
    expect(chatReducer(online, { type: 'presenceChanged', online: false }).shopOnline).toBe(false);
  });

  it('readReceived của shop giữ mốc lớn nhất', () => {
    const read = chatReducer(conversationReady(), {
      type: 'readReceived',
      reader: 'admin',
      readAt: at(5),
    });
    expect(read.shopReadAt).toBe(at(5));
    expect(chatReducer(read, { type: 'readReceived', reader: 'admin', readAt: at(4) })).toBe(read);
  });

  it('draftChanged; reset giữ trạng thái hiện/ẩn của tab', () => {
    expect(chatReducer(initialChatState, { type: 'draftChanged', text: 'abc' }).draft).toBe('abc');
    expect(
      chatReducer({ ...initialChatState, draft: 'x', pageVisible: false }, { type: 'reset' }),
    ).toEqual({ ...initialChatState, pageVisible: false });
  });
});

describe('selectors', () => {
  it('buildThread ẩn mục outbox đã có tin thật; tin thật trước, outbox sau', () => {
    const thread = buildThread([makeMessage(1), own(2, 'k1')], [outbox('k1'), outbox('k2')]);
    expect(thread.map((item) => item.key)).toEqual(['m_0001', 'k1', 'k2']);
    expect(thread.map((item) => item.kind)).toEqual(['message', 'message', 'outbox']);
  });

  it('lastSeenOwnId: readAt của server hoặc mốc chat:read', () => {
    const messages = [own(1, 'a'), makeMessage(2), own(3, 'b'), own(4, 'c')];
    expect(lastSeenOwnId(messages, null)).toBeNull();
    expect(lastSeenOwnId(messages, at(3))).toBe('m_0003');
    expect(lastSeenOwnId([{ ...own(1, 'a'), readAt: at(2) }, own(2, 'b')], null)).toBe('m_0001');
  });
});

describe('chatReducer: liveNotice', () => {
  it('tin mới của shop và tin gửi lỗi được đọc; tin từ lịch sử và tin của khách thì không', () => {
    const fromHistory = chatReducer(conversationReady({ loading: 'loading' }), {
      type: 'historyLoaded',
      key: 0,
      page: page([makeMessage(1)]),
    });
    expect(fromHistory.liveNotice).toBeNull();
    const shop = chatReducer(fromHistory, { type: 'messageReceived', message: makeMessage(2) });
    expect(shop.liveNotice).toEqual({ seq: 1, kind: 'shopMessage', text: 'Tin 2' });
    expect(chatReducer(shop, { type: 'messageReceived', message: own(3, 'x') }).liveNotice).toBe(
      shop.liveNotice,
    );
    const failed = run(
      shop,
      { type: 'sendStarted', clientId: 'k', text: 'a', createdAt: at(4) },
      { type: 'sendFailed', clientId: 'k' },
    );
    expect(failed.liveNotice).toEqual({ seq: 2, kind: 'sendFailed' });
  });
});
