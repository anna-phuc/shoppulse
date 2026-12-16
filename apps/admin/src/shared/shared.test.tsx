import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CLOCK_TICK_MS } from './clock';
import { formatVnd } from './formatVnd';
import { RelativeTime } from './RelativeTime';

describe('formatVnd', () => {
  it.each([
    [1_250_000, '1.250.000 ₫'],
    [0, '0 ₫'],
    [999, '999 ₫'],
    [-50_000, '-50.000 ₫'],
  ])('%d → %s', (amount, expected) => {
    expect(formatVnd(amount)).toBe(expected);
  });
});

describe('RelativeTime + đồng hồ chung', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('nhiều dòng dùng chung một interval; sau một phút chữ tự cập nhật; hết dòng thì dừng', () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T08:05:00.000Z') });
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const view = render(
      <>
        <RelativeTime iso="2026-12-15T08:00:00.000Z" />
        <RelativeTime iso="2026-12-15T07:00:00.000Z" />
        <RelativeTime iso="2026-12-15T06:00:00.000Z" />
      </>,
    );
    expect(setIntervalSpy.mock.calls.filter(([, ms]) => ms === CLOCK_TICK_MS)).toHaveLength(1);
    expect(screen.getByText('5 phút trước')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(CLOCK_TICK_MS);
    });
    expect(screen.getByText('6 phút trước')).toBeTruthy();

    view.unmount();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
  });

  it('thời điểm tương lai (lệch đồng hồ) hiện "vài giây trước", tooltip giờ VN', () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T08:00:00.000Z') });
    render(<RelativeTime iso="2026-12-15T08:00:30.000Z" />);
    const time = screen.getByText('vài giây trước');
    expect(time.getAttribute('dateTime')).toBe('2026-12-15T08:00:30.000Z');
  });
});
