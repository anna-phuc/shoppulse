import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RESTORE_RETRY_DELAYS_MS, restoreSession } from './restoreSession';
import type { RefreshOutcome } from './sessionRefresher';

const UNAVAILABLE: RefreshOutcome = { kind: 'unavailable' };
const SESSION: RefreshOutcome = {
  kind: 'customer',
  session: {
    accessToken: 'tok',
    user: { id: 'u1', email: 'khach@shoppulse.dev', role: 'customer', customerId: 'c1' },
  },
};

// Thời gian là một phần của kịch bản (lịch 3/6/10/15/20 giây của D-119/D-116), nên dùng đồng hồ giả
// và tua đúng từng mốc. `refresh` giả trả lời ngay (microtask), `advanceTimersByTimeAsync` xả hết
// microtask giữa các timer, nên số lần gọi đọc được ngay sau mỗi lần tua.
describe('restoreSession: tự thử lại khi máy chủ chưa trả lời (D-119)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lịch đúng 3/6/10/15/20 s; 1 lần đầu + 5 lần thử lại = 6 lần, rồi trả unavailable', async () => {
    const refresh = vi.fn(() => Promise.resolve(UNAVAILABLE));
    const onWaking = vi.fn();
    const result = restoreSession(refresh, new AbortController().signal, onWaking);

    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);
    let calls = 1;
    for (const delay of RESTORE_RETRY_DELAYS_MS) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(refresh).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      calls += 1;
      expect(refresh).toHaveBeenCalledTimes(calls);
    }
    expect(await result).toEqual(UNAVAILABLE);
    expect(onWaking).toHaveBeenCalledTimes(5);
    // Hết lượt thì dừng hẳn.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).toHaveBeenCalledTimes(6);
    expect(RESTORE_RETRY_DELAYS_MS).toEqual([3_000, 6_000, 10_000, 15_000, 20_000]);
  });

  it('lỗi 2 lần rồi có phiên → trả phiên, đúng 3 lần gọi', async () => {
    const refresh = vi
      .fn<() => Promise<RefreshOutcome>>()
      .mockResolvedValueOnce(UNAVAILABLE)
      .mockResolvedValueOnce(UNAVAILABLE)
      .mockResolvedValue(SESSION);
    const result = restoreSession(refresh, new AbortController().signal, () => undefined);
    await vi.advanceTimersByTimeAsync(3_000 + 6_000);
    expect(await result).toEqual(SESSION);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('server trả lời rõ (401) → không thử lại', async () => {
    const refresh = vi.fn(() => Promise.resolve<RefreshOutcome>({ kind: 'rejected' }));
    const onWaking = vi.fn();
    expect(await restoreSession(refresh, new AbortController().signal, onWaking)).toEqual({
      kind: 'rejected',
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onWaking).not.toHaveBeenCalled();
  });

  it('abort trong lúc chờ → huỷ hẹn giờ, trả aborted, không gọi thêm', async () => {
    const refresh = vi.fn(() => Promise.resolve(UNAVAILABLE));
    const controller = new AbortController();
    const result = restoreSession(refresh, controller.signal, () => undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    controller.abort();
    expect(await result).toEqual({ kind: 'aborted' });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('abort trong lúc request đang chờ → bỏ kết quả', async () => {
    const controller = new AbortController();
    const refresh = vi.fn(() => {
      controller.abort();
      return Promise.resolve(SESSION);
    });
    expect(await restoreSession(refresh, controller.signal, () => undefined)).toEqual({
      kind: 'aborted',
    });
  });
});
