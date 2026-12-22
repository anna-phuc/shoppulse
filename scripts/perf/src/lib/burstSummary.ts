/**
 * Tóm tắt các lượt `render-burst` theo trang × điều kiện batch (D-124). Thuần, để test được.
 */
import { table } from './markdown.ts';
import { describe, formatDescribed, formatNumber, type Described } from './stats.ts';

export type CommitSummary = {
  commits: number;
  totalActualMs: number;
  maxActualMs: number;
  over16ms: number;
};

export type BurstRun = {
  page: 'orders' | 'overview';
  batch: 'on' | 'off';
  warmup: boolean;
  /** Sự kiện đơn (`order:created` + `order:updated`) trang nhận trong cửa sổ đo. */
  orderEvents: number;
  /** Mọi sự kiện Socket.IO trang nhận trong cửa sổ đo, theo tên. */
  eventsByName: Record<string, number>;
  byId: Record<string, CommitSummary>;
  /** Long animation frame (≥ 50 ms) trong cửa sổ đo. */
  loafCount: number;
  /** Tổng `duration` của các LoAF: thời gian main thread không vẽ được frame nào. */
  loafDurationMs: number;
  /** Tổng `blockingDuration`: phần vượt 50 ms của các task dài trong LoAF (nhiều task ngắn → 0). */
  loafBlockingMs: number;
  /** Số lần `requestAnimationFrame` chạy trong cửa sổ đo (xấp xỉ, không phải FPS của DevTools). */
  rafFrames: number;
  /** Commit nằm ngoài cửa sổ đo (đọc số trễ), đã bị `clipToWindow` loại. */
  droppedCommits: number;
  /** Độ dài cửa sổ đo (`--duration-ms`). Mọi tổng ở trên thuộc đúng cửa sổ này. */
  durationMs: number;
  /** Từ lúc đặt lại bộ đếm tới lúc trang trả lời lệnh đọc số (đồng hồ của trang). */
  elapsedMs: number;
  /**
   * Từ mốc cuối cửa sổ (lúc script gửi `paused`) tới lúc main thread của trang xử lý frame
   * `simulator:mode` paused, đồng hồ của trang. `null`: trang không ghi nhận frame đó.
   */
  pausedLagMs: number | null;
};

/** Lượt có độ trễ vượt ngưỡng này bị đánh dấu (README, mục `render-burst`). */
export const LAG_THRESHOLD_MS = 500;

/** Trễ đọc số: phần `elapsedMs` vượt cửa sổ đo. */
export function readLagMs(run: BurstRun): number {
  return run.elapsedMs - run.durationMs;
}

/** Lượt trễ: đọc số hoặc nhận `paused` chậm hơn ngưỡng, hoặc trang không ghi nhận `paused`. */
export function isLagging(run: BurstRun): boolean {
  return (
    readLagMs(run) > LAG_THRESHOLD_MS ||
    run.pausedLagMs === null ||
    run.pausedLagMs > LAG_THRESHOLD_MS
  );
}

export const PROFILER_IDS: Record<BurstRun['page'], readonly string[]> = {
  orders: ['orders-table'],
  overview: ['overview', 'overview.kpi', 'overview.chart', 'overview.lowstock', 'overview.feed'],
};

export type ConditionSummary = {
  page: BurstRun['page'];
  batch: BurstRun['batch'];
  runs: number;
  orderEvents: Described;
  byId: Record<
    string,
    { commits: Described; totalActualMs: Described; commitsPerEvent: Described }
  >;
  loafCount: Described;
  loafDurationMs: Described;
  loafBlockingMs: Described;
  rafFps: Described;
  readLagMs: Described;
  /** `null` khi không lượt nào ghi nhận `paused`. */
  pausedLagMs: Described | null;
  laggingRuns: number;
};

function describeOrNull(values: readonly number[]): Described | null {
  return values.length === 0 ? null : describe(values);
}

export function summarizeBurst(runs: readonly BurstRun[]): ConditionSummary[] {
  const measured = runs.filter((run) => !run.warmup);
  const out: ConditionSummary[] = [];
  for (const page of ['orders', 'overview'] as const) {
    for (const batch of ['on', 'off'] as const) {
      const group = measured.filter((run) => run.page === page && run.batch === batch);
      if (group.length === 0) continue;
      const byId: ConditionSummary['byId'] = {};
      for (const id of PROFILER_IDS[page]) {
        const commits = group.map((run) => run.byId[id]?.commits ?? 0);
        byId[id] = {
          commits: describe(commits),
          totalActualMs: describe(group.map((run) => run.byId[id]?.totalActualMs ?? 0)),
          commitsPerEvent: describe(
            group.map((run, i) =>
              run.orderEvents === 0 ? 0 : (commits[i] ?? 0) / run.orderEvents,
            ),
          ),
        };
      }
      out.push({
        page,
        batch,
        runs: group.length,
        orderEvents: describe(group.map((run) => run.orderEvents)),
        byId,
        loafCount: describe(group.map((run) => run.loafCount)),
        loafDurationMs: describe(group.map((run) => run.loafDurationMs)),
        loafBlockingMs: describe(group.map((run) => run.loafBlockingMs)),
        rafFps: describe(group.map((run) => (run.rafFrames * 1000) / run.durationMs)),
        readLagMs: describe(group.map(readLagMs)),
        pausedLagMs: describeOrNull(
          group.flatMap((run) => (run.pausedLagMs === null ? [] : [run.pausedLagMs])),
        ),
        laggingRuns: group.filter(isLagging).length,
      });
    }
  }
  return out;
}

const BATCH_LABEL = { on: 'bật (250 ms)', off: 'tắt (0 ms)' } as const;

/** Bảng markdown: mỗi dòng một vùng Profiler × điều kiện batch. Số là median (min–max). */
export function burstTables(summaries: readonly ConditionSummary[]): string {
  const sections: string[] = [];
  for (const page of ['orders', 'overview'] as const) {
    const group = summaries.filter((s) => s.page === page);
    if (group.length === 0) continue;
    const rows = group.flatMap((s) =>
      PROFILER_IDS[page].map((id) => {
        const d = s.byId[id];
        if (!d) throw new Error(`thiếu ${id}`);
        return [
          id,
          BATCH_LABEL[s.batch],
          String(s.runs),
          formatDescribed(s.orderEvents),
          formatDescribed(d.commits),
          formatDescribed(d.totalActualMs, 1),
          formatDescribed(d.commitsPerEvent, 2),
          formatDescribed(s.loafCount),
          formatDescribed(s.loafDurationMs),
          formatDescribed(s.loafBlockingMs),
          formatDescribed(s.rafFps, 1),
        ];
      }),
    );
    const lagRows = group.map((s) => [
      BATCH_LABEL[s.batch],
      String(s.runs),
      formatDescribed(s.readLagMs),
      s.pausedLagMs ? formatDescribed(s.pausedLagMs) : 'không ghi nhận',
      s.laggingRuns > 0 ? `${String(s.laggingRuns)} ⏱` : '0',
    ]);
    sections.push(
      `### ${page === 'orders' ? 'Orders (bảng)' : 'Overview'}\n\n${table(
        [
          'Vùng Profiler',
          'Batch',
          'Lượt',
          'Sự kiện đơn',
          'Commit',
          'Tổng actualDuration (ms)',
          'Commit/sự kiện',
          'LoAF ≥ 50 ms',
          'LoAF tổng (ms)',
          'LoAF blocking (ms)',
          'rAF/giây',
        ],
        rows,
      )}\n\nĐộ trễ (ms, là kết quả đo, không phải lỗi):\n\n${table(
        [
          'Batch',
          'Lượt',
          'Trễ đọc số (elapsed − cửa sổ)',
          'paused → trang nhận',
          `Lượt trễ > ${String(LAG_THRESHOLD_MS)} ms`,
        ],
        lagRows,
      )}`,
    );
  }
  return sections.join('\n\n');
}

/** Bảng từng lượt (cả lượt khởi động), lượt trễ có dấu ⏱. */
export function runTable(runs: readonly BurstRun[]): string {
  const rows = runs.map((run, index) => {
    const primary = run.page === 'orders' ? 'orders-table' : 'overview';
    return [
      String(index + 1),
      run.page,
      BATCH_LABEL[run.batch],
      run.warmup ? 'khởi động' : '',
      String(run.orderEvents),
      String(run.byId[primary]?.commits ?? 0),
      formatNumber(run.byId[primary]?.totalActualMs ?? 0, 1),
      String(run.droppedCommits),
      formatNumber(readLagMs(run)),
      run.pausedLagMs === null ? 'không ghi nhận' : formatNumber(run.pausedLagMs),
      isLagging(run) ? '⏱' : '',
    ];
  });
  return table(
    [
      '#',
      'Trang',
      'Batch',
      '',
      'Sự kiện đơn',
      'Commit (vùng chính)',
      'actualDuration (ms)',
      'Commit bị loại',
      'Trễ đọc số (ms)',
      'paused → trang (ms)',
      'Trễ',
    ],
    rows,
  );
}
