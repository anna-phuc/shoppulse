import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakeClientFactory, type FakeRealtimeClient } from '@/socket/fakeRealtimeClient';
import { socketConnect } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

import { TYPING_IDLE_MS, useTypingEmitter } from './useTypingEmitter';

let client: FakeRealtimeClient;
let wrapper: (props: { children: ReactNode }) => ReactNode;

beforeEach(() => {
  vi.useFakeTimers();
  const factory = createFakeClientFactory();
  const store = makeStore({
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  store.dispatch(socketConnect());
  const created = factory.clients[0];
  if (!created) throw new Error('Không có client realtime');
  client = created;
  wrapper = ({ children }) => <Provider store={store}>{children}</Provider>;
});

afterEach(() => {
  vi.useRealTimers();
});

const typingSent = () =>
  client.sent
    .filter((item) => item.event === 'chat:typing')
    .map((item) => item.payload as { conversationId: string; isTyping: boolean });
const trues = () => typingSent().filter((item) => item.isTyping);
const falses = () => typingSent().filter((item) => !item.isTyping);

/** Gõ một ký tự mỗi `every` ms trong `total` ms. */
function typeFor(onTextChange: (text: string) => void, total: number, every = 100) {
  let text = '';
  for (let at = 0; at < total; at += every) {
    text += 'a';
    act(() => {
      onTextChange(text);
    });
    act(() => {
      vi.advanceTimersByTime(every);
    });
  }
}

describe('useTypingEmitter (test bắt buộc 4)', () => {
  it('(M6, M7) gõ liên tục 5 giây → isTyping:true ≤ 3 lần; ngừng 3 giây → đúng một false', () => {
    const { result } = renderHook(() => useTypingEmitter('cv_1'), { wrapper });

    typeFor(result.current.onTextChange, 5000);
    expect(trues().length).toBeLessThanOrEqual(3);
    expect(trues().length).toBeGreaterThan(0);
    expect(falses()).toHaveLength(0);

    // Phím cuối ở t = 4 900 ms; đã trôi 100 ms. Ngừng gõ đủ 3 giây kể từ phím cuối → false.
    act(() => {
      vi.advanceTimersByTime(TYPING_IDLE_MS - 100 - 1);
    });
    expect(falses()).toHaveLength(0);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(falses()).toEqual([{ conversationId: 'cv_1', isTyping: false }]);

    // Không còn gì sau đó.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(typingSent()).toHaveLength(trues().length + 1);
  });

  it('cách nhau đúng ở t = 0 / 2 000 / 4 000 ms (throttle cạnh đầu, không có cạnh sau)', () => {
    const { result } = renderHook(() => useTypingEmitter('cv_1'), { wrapper });
    typeFor(result.current.onTextChange, 5000);
    expect(trues()).toHaveLength(3);
  });

  it('gửi tin (onSent) → false ngay; xoá hết nội dung → false ngay; lần gõ sau báo true lại ngay', () => {
    const { result } = renderHook(() => useTypingEmitter('cv_1'), { wrapper });
    act(() => {
      result.current.onTextChange('chào');
    });
    act(() => {
      result.current.onSent();
    });
    expect(typingSent().map((item) => item.isTyping)).toEqual([true, false]);

    act(() => {
      result.current.onTextChange('a');
    });
    act(() => {
      result.current.onTextChange('');
    });
    expect(typingSent().map((item) => item.isTyping)).toEqual([true, false, true, false]);

    // Không có hẹn giờ thừa bắn thêm false.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(typingSent()).toHaveLength(4);
  });

  it('chưa gõ gì thì onSent không gửi gì; nội dung chỉ có khoảng trắng không báo đang gõ', () => {
    const { result } = renderHook(() => useTypingEmitter('cv_1'), { wrapper });
    act(() => {
      result.current.onSent();
      result.current.onTextChange('   ');
    });
    expect(typingSent()).toEqual([]);
  });

  it('đổi hội thoại hoặc unmount khi đang gõ → false cho hội thoại CŨ, không còn hẹn giờ', () => {
    const { result, rerender, unmount } = renderHook(({ id }) => useTypingEmitter(id), {
      wrapper,
      initialProps: { id: 'cv_1' },
    });
    act(() => {
      result.current.onTextChange('a');
    });
    rerender({ id: 'cv_2' });
    expect(typingSent()).toEqual([
      { conversationId: 'cv_1', isTyping: true },
      { conversationId: 'cv_1', isTyping: false },
    ]);

    act(() => {
      result.current.onTextChange('b');
    });
    unmount();
    expect(typingSent().at(-1)).toEqual({ conversationId: 'cv_2', isTyping: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
