import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_EXPIRED,
  LAG_THRESHOLD_MS,
  actionTable,
  baselineTable,
  burstTables,
  isLagging,
  readLagMs,
  runTable,
  summarizeBaseline,
  summarizeBurst,
  type BurstRun,
} from './burstSummary.ts';

const run = (overrides: Partial<BurstRun>): BurstRun => ({
  page: 'orders',
  kind: 'burst',
  batch: 'on',
  warmup: false,
  orderEvents: 400,
  eventsByName: {},
  orderBacklog: 0,
  byId: { 'orders-table': { commits: 80, totalActualMs: 200, maxActualMs: 5, over16ms: 0 } },
  loafCount: 0,
  loafDurationMs: 0,
  loafBlockingMs: 0,
  rafFrames: 600,
  droppedCommits: 0,
  durationMs: 10_000,
  elapsedMs: 10_050,
  pausedLagMs: 40,
  actions: {},
  causes: {},
  nestedUpdates: {},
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

describe('độ trễ từng lượt', () => {
  it('trễ đọc số = elapsed − cửa sổ; rAF/giây chia cho cửa sổ, không cho elapsed', () => {
    const slow = run({ elapsedMs: 16_500 });
    expect(readLagMs(slow)).toBe(6_500);
    const [summary] = summarizeBurst([slow]);
    expect(summary?.rafFps.median).toBe(60);
    expect(summary?.readLagMs.median).toBe(6_500);
  });

  it(`đánh dấu lượt trễ > ${String(LAG_THRESHOLD_MS)} ms ở đọc số hoặc nhận paused, hoặc không ghi nhận paused`, () => {
    expect(isLagging(run({}))).toBe(false);
    expect(isLagging(run({ elapsedMs: 10_000 + LAG_THRESHOLD_MS }))).toBe(false);
    expect(isLagging(run({ elapsedMs: 10_000 + LAG_THRESHOLD_MS + 1 }))).toBe(true);
    expect(isLagging(run({ pausedLagMs: LAG_THRESHOLD_MS + 1 }))).toBe(true);
    expect(isLagging(run({ pausedLagMs: null }))).toBe(true);
  });

  it('bảng tóm tắt đếm lượt trễ; bảng từng lượt có dấu ⏱', () => {
    const runs = [
      run({}),
      run({ batch: 'off', elapsedMs: 16_400, pausedLagMs: 6_300, orderBacklog: 210 }),
    ];
    const summaries = summarizeBurst(runs);
    expect(summaries.map((s) => s.laggingRuns)).toEqual([0, 1]);
    const md = burstTables(summaries);
    expect(md).toContain(
      '| tắt (0 ms) | 1 | 6400 (6400–6400) | 6300 (6300–6300) | 210 (210–210) | 0 (0–0) | 0 (0–0) | 1 ⏱ |',
    );
    const perRun = runTable(runs);
    expect(perRun).toContain(
      '| 2 | orders | tắt (0 ms) |  | 400 | 80 | 200,0 | 0 | 6400 | 6300 | 210 | ⏱ |',
    );
    expect(perRun).toContain(
      '| 1 | orders | bật (250 ms) |  | 400 | 80 | 200,0 | 0 | 50 | 40 | 0 |  |',
    );
  });
});

describe('lượt nền và action Redux', () => {
  it('lượt nền không vào bảng burst; chỉ xét trễ đọc số (không có paused để chờ)', () => {
    const baseline = run({ kind: 'baseline', pausedLagMs: null, orderEvents: 0 });
    expect(summarizeBurst([baseline])).toEqual([]);
    expect(isLagging(baseline)).toBe(false);
    expect(isLagging(run({ kind: 'baseline', pausedLagMs: null, elapsedMs: 10_600 }))).toBe(true);
  });

  it('tóm tắt nền theo trang, vùng không commit tính 0, action sắp theo median', () => {
    const [orders] = summarizeBaseline([
      run({
        kind: 'baseline',
        byId: { 'orders-table': { commits: 2, totalActualMs: 1, maxActualMs: 1, over16ms: 0 } },
        actions: { [HIGHLIGHT_EXPIRED]: 1, 'api/x': 3 },
        causes: { 'orders-table': { [HIGHLIGHT_EXPIRED]: 1, 'api/x': 1 } },
      }),
      run({ kind: 'baseline', byId: {}, actions: { 'api/x': 5 } }),
      run({ kind: 'burst' }),
    ]);
    expect(orders?.runs).toBe(2);
    expect(orders?.commits['orders-table']).toMatchObject({ median: 1, min: 0, max: 2 });
    expect(orders?.actions[HIGHLIGHT_EXPIRED]).toMatchObject({ median: 0.5, min: 0, max: 1 });
    expect(orders?.causes[HIGHLIGHT_EXPIRED]).toMatchObject({ median: 0.5, min: 0, max: 1 });
    const md = baselineTable(
      summarizeBaseline([run({ kind: 'baseline', actions: { 'api/x': 3 } })]),
    );
    expect(md).toContain(
      '| orders-table | 1 | 80 (80–80) | 60,0 (60,0–60,0) | không có | api/x 3 (3–3) |',
    );
  });

  it('bảng action tách cột hết highlight khỏi action khác', () => {
    const md = actionTable(
      summarizeBurst([
        run({
          actions: { [HIGHLIGHT_EXPIRED]: 30, 'socket/eventsReceived': 40, 'api/patch': 40 },
          causes: { 'orders-table': { [HIGHLIGHT_EXPIRED]: 31, 'socket/eventsReceived': 60 } },
          nestedUpdates: { 'orders-table': 12 },
        }),
      ]),
    );
    expect(md).toContain(
      '| orders | bật (250 ms) | 30 (30–30) | 31 (31–31) | socket/eventsReceived 60 (60–60) | 12 (12–12) | api/patch 40 (40–40); socket/eventsReceived 40 (40–40) |',
    );
  });
});

describe('sự kiện không phải đơn', () => {
  it('bảng độ trễ in số kpi:tick và inventory:low trong cửa sổ', () => {
    const md = burstTables(
      summarizeBurst([
        run({ eventsByName: { 'kpi:tick': 10, 'inventory:low': 3, 'order:created': 300 } }),
        run({ eventsByName: { 'kpi:tick': 9, 'order:created': 310 } }),
      ]),
    );
    expect(md).toContain('| kpi:tick | inventory:low |');
    expect(md).toContain(
      '| bật (250 ms) | 2 | 50 (50–50) | 40 (40–40) | 0 (0–0) | 10 (9–10) | 2 (0–3) | 0 |',
    );
  });
});

describe('bảng từng lượt và ⚠ của độ trễ', () => {
  it('lượt nền ghi "nền (paused)", không ghi điều kiện batch', () => {
    expect(runTable([run({ kind: 'baseline', pausedLagMs: null })])).toContain(
      '| 1 | orders | nền (paused) |',
    );
  });

  it('độ trễ lệch vài ms không bị ⚠; lệch từ 100 ms thì có', () => {
    const lag = (elapsed: readonly number[]) =>
      summarizeBurst(elapsed.map((elapsedMs) => run({ elapsedMs })))[0]?.readLagMs.unstable;
    expect(lag([10_005, 10_006, 10_015])).toBe(false);
    expect(lag([16_400, 16_600, 17_900])).toBe(true);
  });
});
