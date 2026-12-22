import { describe, expect, it } from 'vitest';

import { burstTables, summarizeBurst, type BurstRun } from './burstSummary.ts';

const run = (overrides: Partial<BurstRun>): BurstRun => ({
  page: 'orders',
  batch: 'on',
  warmup: false,
  orderEvents: 400,
  eventsByName: {},
  byId: { 'orders-table': { commits: 80, totalActualMs: 200, maxActualMs: 5, over16ms: 0 } },
  loafCount: 0,
  loafDurationMs: 0,
  loafBlockingMs: 0,
  rafFrames: 600,
  droppedCommits: 0,
  elapsedMs: 10_000,
  ...overrides,
});

describe('summarizeBurst', () => {
  it('bỏ lượt khởi động, tách theo trang × batch, commit/sự kiện theo từng lượt', () => {
    const summaries = summarizeBurst([
      run({
        warmup: true,
        byId: { 'orders-table': { commits: 999, totalActualMs: 1, maxActualMs: 1, over16ms: 0 } },
      }),
      run({}),
      run({
        orderEvents: 500,
        byId: { 'orders-table': { commits: 100, totalActualMs: 300, maxActualMs: 6, over16ms: 1 } },
      }),
      run({
        batch: 'off',
        byId: { 'orders-table': { commits: 800, totalActualMs: 900, maxActualMs: 9, over16ms: 2 } },
      }),
    ]);
    expect(summaries.map((s) => [s.page, s.batch, s.runs])).toEqual([
      ['orders', 'on', 2],
      ['orders', 'off', 1],
    ]);
    const on = summaries[0];
    expect(on?.byId['orders-table']?.commits).toMatchObject({ median: 90, min: 80, max: 100 });
    // 80/400 = 0,2 và 100/500 = 0,2.
    expect(on?.byId['orders-table']?.commitsPerEvent).toMatchObject({
      median: 0.2,
      min: 0.2,
      max: 0.2,
    });
    expect(on?.rafFps.median).toBe(60);
  });

  it('vùng Profiler không có commit nào trong lượt → tính 0, không bỏ lượt', () => {
    const [overview] = summarizeBurst([
      run({
        page: 'overview',
        byId: { overview: { commits: 5, totalActualMs: 1, maxActualMs: 1, over16ms: 0 } },
      }),
    ]);
    expect(overview?.byId['overview.feed']?.commits.median).toBe(0);
    expect(overview?.byId.overview?.commits.median).toBe(5);
  });

  it('bảng markdown có đủ cột và nhãn batch', () => {
    const md = burstTables(summarizeBurst([run({}), run({ batch: 'off' })]));
    expect(md).toContain('### Orders (bảng)');
    expect(md).toContain('| orders-table | bật (250 ms) | 1 | 400 (400–400) | 80 (80–80) |');
    expect(md).toContain('tắt (0 ms)');
  });
});
