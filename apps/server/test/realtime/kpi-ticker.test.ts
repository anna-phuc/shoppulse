import type { KpiSnapshot } from '@shoppulse/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createKpiTicker } from '../../src/realtime/kpi-ticker.js';
import { silentLogger } from '../setup.js';

const snapshot: KpiSnapshot = {
  revenue: 1,
  orders: 1,
  aov: 1,
  estimatedProfit: 0,
  at: '2026-12-14T00:00:00.000Z',
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(
  options: { throttleMs?: number; intervalMs?: number; hasAudience?: () => boolean } = {},
) {
  const emitted: number[] = [];
  const getSnapshot = vi.fn(() => Promise.resolve(snapshot));
  const ticker = createKpiTicker({
    getSnapshot,
    emit: () => emitted.push(Date.now()),
    logger: silentLogger(),
    ...options,
  });
  return { ticker, emitted, getSnapshot };
}

describe('KPI ticker', () => {
  it('20 thay đổi liên tiếp → 1 tick ngay + 1 tick gộp ở cuối giây, không hơn', async () => {
    const { ticker, emitted } = setup();
    const start = Date.now();

    for (let i = 0; i < 20; i++) ticker.trigger();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(emitted.map((t) => t - start)).toEqual([0, 1000]);
    ticker.stop();
  });

  it('20 thay đổi rải trong 2 giây → mỗi giây tối đa một tick', async () => {
    const { ticker, emitted } = setup();

    for (let i = 0; i < 20; i++) {
      ticker.trigger();
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(2_000);

    expect(emitted.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < emitted.length; i++) {
      expect((emitted[i] ?? 0) - (emitted[i - 1] ?? 0)).toBeGreaterThanOrEqual(1000);
    }
    ticker.stop();
  });

  it('tick định kỳ mỗi 30 giây khi không có thay đổi', async () => {
    const { ticker, emitted } = setup();
    ticker.start();

    await vi.advanceTimersByTimeAsync(90_000);

    expect(emitted).toHaveLength(3);
    ticker.stop();
  });

  it('stop: huỷ mọi timer, không phát thêm', async () => {
    const { ticker, emitted } = setup();
    ticker.start();
    ticker.trigger();
    ticker.trigger(); // đang chờ tick gộp
    ticker.stop();

    await vi.advanceTimersByTimeAsync(60_000);

    expect(vi.getTimerCount()).toBe(0);
    expect(emitted).toHaveLength(0); // tick đầu bị chặn vì stop trước khi snapshot xong
  });

  it('không có admin → không tính KPI (getSnapshot không được gọi), kể cả tick định kỳ', async () => {
    const { ticker, emitted, getSnapshot } = setup({ hasAudience: () => false });
    ticker.start();

    for (let i = 0; i < 5; i++) ticker.trigger();
    await vi.advanceTimersByTimeAsync(90_000);

    expect(getSnapshot).not.toHaveBeenCalled();
    expect(emitted).toEqual([]);
    ticker.stop();
  });

  it('có admin → tick bình thường; admin rời trong lúc chờ tick gộp → bỏ tick gộp', async () => {
    let admins = 1;
    const { ticker, emitted, getSnapshot } = setup({ hasAudience: () => admins > 0 });
    const start = Date.now();

    ticker.trigger();
    ticker.trigger(); // gộp vào cuối giây
    await vi.advanceTimersByTimeAsync(10);
    expect(emitted.map((t) => t - start)).toEqual([0]);

    admins = 0;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(getSnapshot).toHaveBeenCalledOnce();

    admins = 1;
    ticker.trigger();
    await vi.advanceTimersByTimeAsync(10);
    expect(getSnapshot).toHaveBeenCalledTimes(2);
    expect(emitted).toHaveLength(2);
    ticker.stop();
  });

  it('lỗi khi tính KPI chỉ được log, ticker vẫn chạy tiếp', async () => {
    const logger = silentLogger();
    const getSnapshot = vi
      .fn<() => Promise<KpiSnapshot>>()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue(snapshot);
    const emitted: KpiSnapshot[] = [];
    const ticker = createKpiTicker({ getSnapshot, emit: (s) => emitted.push(s), logger });

    ticker.trigger();
    await vi.advanceTimersByTimeAsync(1_500);
    ticker.trigger();
    await vi.advanceTimersByTimeAsync(10);

    expect(logger.error).toHaveBeenCalledOnce();
    expect(emitted).toEqual([snapshot]);
    ticker.stop();
  });
});
