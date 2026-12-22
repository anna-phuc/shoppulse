import { describe, expect, it } from 'vitest';

import { clipToWindow } from './measureWindow.ts';

const base = { resetAt: 1_000, durationMs: 10_000, rafTimes: [], loaf: [] };

describe('clipToWindow', () => {
  it('chỉ tính commit có commitTime trong [resetAt, resetAt + durationMs]', () => {
    const result = clipToWindow({
      ...base,
      samples: [
        { id: 'orders-table', commitTime: 999, actualDuration: 100 }, // trước khi đặt lại
        { id: 'orders-table', commitTime: 1_000, actualDuration: 2 }, // đúng mốc đầu
        { id: 'orders-table', commitTime: 6_000, actualDuration: 20 },
        { id: 'orders-table', commitTime: 11_000, actualDuration: 3 }, // đúng mốc cuối
        { id: 'orders-table', commitTime: 11_001, actualDuration: 500 }, // trễ: sau cửa sổ
        { id: 'overview', commitTime: 17_000, actualDuration: 9 },
      ],
    });
    expect(result.byId['orders-table']).toEqual({
      commits: 3,
      totalActualMs: 25,
      maxActualMs: 20,
      over16ms: 1,
    });
    expect(result.byId.overview).toBeUndefined();
    expect(result.droppedCommits).toBe(3);
  });

  it('rAF và LoAF theo cùng mốc; LoAF vắt qua mốc cuối bị cắt', () => {
    const result = clipToWindow({
      ...base,
      samples: [],
      rafTimes: [500, 1_016, 5_000, 11_000, 12_000],
      loaf: [
        { startTime: 900, duration: 200, blocking: 50 }, // bắt đầu trước cửa sổ: bỏ
        { startTime: 3_000, duration: 80, blocking: 30 },
        { startTime: 10_950, duration: 300, blocking: 200 }, // cắt còn 50 ms
        { startTime: 11_500, duration: 70, blocking: 20 }, // sau cửa sổ: bỏ
      ],
    });
    expect(result.rafFrames).toBe(3);
    expect(result.loafCount).toBe(2);
    expect(result.loafDurationMs).toBe(130);
    expect(result.loafBlockingMs).toBe(230);
  });
});
