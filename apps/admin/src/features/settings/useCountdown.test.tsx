import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { secondsLeft, useCountdown } from './useCountdown';

function Probe({ deadline }: { deadline: number | null }) {
  return <span data-testid="left">{useCountdown(deadline)}</span>;
}

const T0 = 1_000_000;
const left = () => screen.getByTestId('left').textContent;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useCountdown', () => {
  it('secondsLeft làm tròn lên, chặn ở 0', () => {
    expect(secondsLeft(null, T0)).toBe(0);
    expect(secondsLeft(T0 + 10_000, T0)).toBe(10);
    expect(secondsLeft(T0 + 9_001, T0)).toBe(10);
    expect(secondsLeft(T0 + 9_000, T0)).toBe(9);
    expect(secondsLeft(T0 - 1, T0)).toBe(0);
  });

  it('đếm theo ranh giới giây, dừng ở 0 và không còn hẹn giờ', () => {
    render(<Probe deadline={T0 + 2_500} />);
    expect(left()).toBe('3');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(left()).toBe('2');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(left()).toBe('1');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(left()).toBe('0');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('mốc null → 0, không hẹn giờ; unmount dọn hẹn giờ', () => {
    const { rerender, unmount } = render(<Probe deadline={null} />);
    expect(left()).toBe('0');
    expect(vi.getTimerCount()).toBe(0);
    rerender(<Probe deadline={T0 + 10_000} />);
    expect(left()).toBe('10');
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
