import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TYPING_IDLE_MS, TYPING_THROTTLE_MS, TypingEmitter } from './ChatContext.typing';

// Đồng hồ giả: 2 giây (throttle) và 3 giây (ngừng gõ) là chính kịch bản cần kiểm, không phải chờ sự kiện.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const sent: boolean[] = [];
  const emitter = new TypingEmitter((isTyping) => sent.push(isTyping));
  return { sent, emitter };
}

describe('TypingEmitter (cùng quy tắc T15)', () => {
  it('(M10) gõ liên tục 5 giây → true ≤ 3 lần; ngừng 3 giây → một lần false', () => {
    const { sent, emitter } = setup();
    let text = '';
    for (let ms = 0; ms < 5_000; ms += 100) {
      text += 'a';
      emitter.onTextChange(text);
      vi.advanceTimersByTime(100);
    }
    expect(sent.filter(Boolean).length).toBeGreaterThan(0);
    expect(sent.filter(Boolean).length).toBeLessThanOrEqual(3);
    expect(sent).not.toContain(false);

    vi.advanceTimersByTime(TYPING_IDLE_MS - 100 - 1);
    expect(sent).not.toContain(false);
    vi.advanceTimersByTime(1);
    expect(sent.filter((value) => !value)).toEqual([false]);
  });

  it('throttle cạnh đầu: true ngay phím đầu, lần kế sau đúng 2 giây', () => {
    const { sent, emitter } = setup();
    emitter.onTextChange('a');
    expect(sent).toEqual([true]);
    vi.advanceTimersByTime(TYPING_THROTTLE_MS - 1);
    emitter.onTextChange('ab');
    expect(sent).toEqual([true]);
    vi.advanceTimersByTime(1);
    emitter.onTextChange('abc');
    expect(sent).toEqual([true, true]);
  });

  it('xoá hết nội dung hoặc stop() → false ngay; không đang báo thì không gửi gì', () => {
    const { sent, emitter } = setup();
    emitter.stop();
    emitter.onTextChange('   ');
    expect(sent).toEqual([]);
    emitter.onTextChange('a');
    emitter.onTextChange('');
    expect(sent).toEqual([true, false]);
    emitter.onTextChange('b');
    emitter.stop();
    emitter.stop();
    expect(sent).toEqual([true, false, true, false]);
    vi.advanceTimersByTime(TYPING_IDLE_MS * 2);
    expect(sent).toEqual([true, false, true, false]);
  });
});
