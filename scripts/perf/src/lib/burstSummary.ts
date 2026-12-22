/**
 * Tóm tắt các lượt `render-burst` theo trang × điều kiện batch (D-124). Thuần, để test được.
 */
import { table } from './markdown.ts';
import { describe, formatDescribed, type Described } from './stats.ts';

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
  elapsedMs: number;
};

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
};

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
        rafFps: describe(group.map((run) => (run.rafFrames * 1000) / run.elapsedMs)),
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
      )}`,
    );
  }
  return sections.join('\n\n');
}
