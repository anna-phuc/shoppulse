import { describe, expect, it } from 'vitest';

import { chatReducer, initialChatState } from './ChatContext.reducer';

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
