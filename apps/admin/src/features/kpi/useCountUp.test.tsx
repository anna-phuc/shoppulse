import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mockReducedMotion } from './reducedMotion.fixtures';
import { COUNT_UP_MS, useCountUp } from './useCountUp';

/** Một khung hình của rAF giả trong Vitest (16 ms). */
const FRAME_MS = 16;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useCountUp', () => {
  it('lần đầu hiện ngay giá trị; số đổi → chạy dần và tới đích trong ≤ 400 ms', () => {
    // Thời gian ở đây là chính kịch bản (độ dài hiệu ứng), nên dùng đồng hồ + rAF giả.
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    mockReducedMotion(false);
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), {
      initialProps: { value: 1_000 },
    });
    expect(result.current).toBe(1_000);

    rerender({ value: 2_000 });
    act(() => {
      vi.advanceTimersByTime(COUNT_UP_MS / 2);
    });
    expect(result.current).toBeGreaterThan(1_000);
    expect(result.current).toBeLessThan(2_000);

    // Khung đầu chỉ đặt mốc bắt đầu, nên cho thêm đúng một khung.
    act(() => {
      vi.advanceTimersByTime(COUNT_UP_MS / 2 + FRAME_MS);
    });
    expect(result.current).toBe(2_000);
  });

  it('đổi tiếp khi đang chạy → chạy tiếp từ số đang hiện, không nhảy về giá trị cũ', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    mockReducedMotion(false);
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), {
      initialProps: { value: 0 },
    });
    rerender({ value: 1_000 });
    act(() => {
      vi.advanceTimersByTime(COUNT_UP_MS / 2);
    });
    const midway = result.current;

    rerender({ value: 3_000 });
    act(() => {
      vi.advanceTimersByTime(FRAME_MS);
    });
    expect(result.current).toBeGreaterThanOrEqual(midway);
    act(() => {
      vi.advanceTimersByTime(COUNT_UP_MS + FRAME_MS);
    });
    expect(result.current).toBe(3_000);
  });

  it('prefers-reduced-motion → hiện ngay giá trị mới, không có khung hình nào', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    mockReducedMotion(true);
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), {
      initialProps: { value: 1_000 },
    });

    rerender({ value: 2_000 });
    expect(result.current).toBe(2_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
