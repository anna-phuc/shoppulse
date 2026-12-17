import { describe, expect, it } from 'vitest';

import { eventsReceived } from '@/socket/socketActions';

import {
  chatReducer,
  draftChanged,
  initialChatState,
  outboxAdded,
  outboxFailed,
  outboxRemoved,
  outboxRetrying,
  selectOutboxFor,
  typingChanged,
  typingReset,
  type ChatState,
} from './chatSlice';
import { chatMessage, makeMessage } from './inbox.fixtures';

const reduce = (state: ChatState, ...actions: Parameters<typeof chatReducer>[1][]) =>
  actions.reduce(chatReducer, state);

const added = (clientId: string, createdAt = '2026-12-17T03:00:00.000Z') =>
  outboxAdded({ clientId, conversationId: 'cv_1', text: 'Chào bạn', createdAt });

describe('chatSlice: outbox', () => {
  it('added → failed → retrying → removed', () => {
    let state = reduce(initialChatState, added('k-1'));
    expect(state.outbox['k-1']?.status).toBe('sending');
    state = reduce(
      state,
      outboxFailed({ clientId: 'k-1', code: 'RATE_LIMITED', message: 'Chậm lại' }),
    );
    expect(state.outbox['k-1']).toMatchObject({ status: 'failed', errorCode: 'RATE_LIMITED' });
    state = reduce(state, outboxRetrying('k-1'));
    expect(state.outbox['k-1']).toEqual({
      conversationId: 'cv_1',
      text: 'Chào bạn',
      createdAt: '2026-12-17T03:00:00.000Z',
      status: 'sending',
    });
    state = reduce(state, outboxRemoved('k-1'));
    expect(state.outbox).toEqual({});
  });

  it('M4: outboxFailed khi mục đã bị xoá (chat:message tới trước ack hết giờ) → không làm gì', () => {
    const state = reduce(
      initialChatState,
      outboxFailed({ clientId: 'k-9', code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' }),
    );
    expect(state.outbox).toEqual({});
  });

  it('chat:message mang clientId của mục outbox → xoá mục; tin khác không ảnh hưởng', () => {
    const state = reduce(
      initialChatState,
      added('k-1'),
      added('k-2'),
      eventsReceived([
        chatMessage(makeMessage({ conversationId: 'cv_1', sender: 'admin', clientId: 'k-1' })),
        chatMessage(makeMessage({ conversationId: 'cv_1' })),
      ]),
    );
    expect(Object.keys(state.outbox)).toEqual(['k-2']);
  });

  it('selectOutboxFor: chỉ hội thoại đó, theo thứ tự gửi', () => {
    const state = reduce(
      initialChatState,
      added('k-late', '2026-12-17T03:00:02.000Z'),
      added('k-early', '2026-12-17T03:00:01.000Z'),
      outboxAdded({
        clientId: 'k-x',
        conversationId: 'cv_2',
        text: 'x',
        createdAt: '2026-12-17T03:00:00.000Z',
      }),
    );
    expect(selectOutboxFor({ chat: state }, 'cv_1').map((item) => item.clientId)).toEqual([
      'k-early',
      'k-late',
    ]);
  });
});

describe('chatSlice: nháp và typing', () => {
  it('nháp theo hội thoại; chuỗi rỗng thì bỏ key', () => {
    let state = reduce(
      initialChatState,
      draftChanged({ conversationId: 'a', text: 'nháp A' }),
      draftChanged({ conversationId: 'b', text: 'nháp B' }),
    );
    expect(state.drafts).toEqual({ a: 'nháp A', b: 'nháp B' });
    state = reduce(state, draftChanged({ conversationId: 'a', text: '' }));
    expect(state.drafts).toEqual({ b: 'nháp B' });
  });

  it('typing bật/tắt theo hội thoại; reset xoá hết', () => {
    let state = reduce(
      initialChatState,
      typingChanged({ conversationId: 'a', isTyping: true }),
      typingChanged({ conversationId: 'b', isTyping: true }),
      typingChanged({ conversationId: 'a', isTyping: false }),
    );
    expect(state.typing).toEqual({ b: true });
    state = reduce(state, typingReset());
    expect(state.typing).toEqual({});
  });
});
