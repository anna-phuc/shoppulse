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
  /** `baseline`: simulator paused suốt cửa sổ, đo commit không do sự kiện (hết highlight, đồng hồ…). */
  kind: 'burst' | 'baseline';
  batch: 'on' | 'off';
  warmup: boolean;
  /** Sự kiện đơn (`order:created` + `order:updated`) trang xử lý trong cửa sổ đo. */
  orderEvents: number;
  /** Mọi sự kiện Socket.IO trang xử lý trong cửa sổ đo (đồng hồ của trang), theo tên. */
  eventsByName: Record<string, number>;
  /** Sự kiện đơn trang xử lý sau mốc cuối cửa sổ: tồn đọng lúc hết cửa sổ. */
  orderBacklog: number;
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
  /** Action Redux tới reducer trong cửa sổ, theo `type` (đếm qua hook devtools, không sửa app). */
  actions: Record<string, number>;
  /** Commit theo vùng → nguyên nhân (action Redux ngay trước đó, `attributeCommit`) → số commit. */
  causes: Record<string, Record<string, number>>;
  /** Commit `nested-update` (setState trong layout effect) theo vùng. */
  nestedUpdates: Record<string, number>;
};

/** Action hết hạn highlight (`useHighlightedOrders`); mỗi lần là một commit riêng của vùng đang hiện. */
export const HIGHLIGHT_EXPIRED = 'newOrders/highlightsExpired';

/** Mức sàn của ⚠ cho tỉ lệ commit/sự kiện (`describe`): lệch dưới 0,05 commit mỗi sự kiện thì bỏ qua. */
export const COMMITS_PER_EVENT_MIN_RANGE = 0.05;

/** Lượt có độ trễ vượt ngưỡng này bị đánh dấu (README, mục `render-burst`). */
export const LAG_THRESHOLD_MS = 500;

/** Mức sàn của ⚠ cho độ trễ: dao động dưới 100 ms (vài frame) là nhiễu lịch của Node/CDP, không phải máy bận. */
export const LAG_MIN_RANGE_MS = 100;

/** Trễ đọc số: phần `elapsedMs` vượt cửa sổ đo. */
export function readLagMs(run: BurstRun): number {
  return run.elapsedMs - run.durationMs;
}

/** Lượt trễ: đọc số hoặc nhận `paused` chậm hơn ngưỡng, hoặc trang không ghi nhận `paused`. */
export function isLagging(run: BurstRun): boolean {
  // Lượt nền không gửi paused (simulator đã paused, server không phát lại), chỉ xét trễ đọc số.
  if (run.kind === 'baseline') return readLagMs(run) > LAG_THRESHOLD_MS;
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

/** Sự kiện không phải đơn mà vùng Overview đọc (KPI, tồn kho thấp): in riêng số lượng trong cửa sổ. */
export const SIDE_EVENTS = ['kpi:tick', 'inventory:low'] as const;

/** Vùng chính của mỗi trang (dòng "Commit" của log và bảng nguyên nhân). */
export const PRIMARY_ID: Record<BurstRun['page'], string> = {
  orders: 'orders-table',
  overview: 'overview',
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
  orderBacklog: Described;
  /** Mọi sự kiện Socket.IO trang xử lý trong cửa sổ, theo tên. */
  events: Record<string, Described>;
  /** `null` khi không lượt nào ghi nhận `paused`. */
  pausedLagMs: Described | null;
  laggingRuns: number;
  /** Số action theo `type` (median từng loại); loại vắng trong một lượt tính 0. */
  actions: Record<string, Described>;
  /** Commit của vùng chính theo nguyên nhân. */
  causes: Record<string, Described>;
  /** Commit `nested-update` của vùng chính. */
  nestedUpdates: Described;
};

function describeCounts(counts: ReadonlyArray<Record<string, number>>): Record<string, Described> {
  const keys = [...new Set(counts.flatMap((c) => Object.keys(c)))].sort();
  const out: Record<string, Described> = {};
  for (const key of keys) out[key] = describe(counts.map((c) => c[key] ?? 0));
  return out;
}

function describeActions(group: readonly BurstRun[]): Record<string, Described> {
  return describeCounts(group.map((run) => run.actions));
}

function describeOrNull(values: readonly number[], minRange?: number): Described | null {
  return values.length === 0 ? null : describe(values, minRange);
}

export function summarizeBurst(runs: readonly BurstRun[]): ConditionSummary[] {
  const measured = runs.filter((run) => !run.warmup && run.kind === 'burst');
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
            COMMITS_PER_EVENT_MIN_RANGE,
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
        readLagMs: describe(group.map(readLagMs), LAG_MIN_RANGE_MS),
        orderBacklog: describe(group.map((run) => run.orderBacklog)),
        events: describeCounts(group.map((run) => run.eventsByName)),
        pausedLagMs: describeOrNull(
          group.flatMap((run) => (run.pausedLagMs === null ? [] : [run.pausedLagMs])),
          LAG_MIN_RANGE_MS,
        ),
        laggingRuns: group.filter(isLagging).length,
        actions: describeActions(group),
        causes: describeCounts(group.map((run) => run.causes[PRIMARY_ID[page]] ?? {})),
        nestedUpdates: describe(group.map((run) => run.nestedUpdates[PRIMARY_ID[page]] ?? 0)),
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
      formatDescribed(s.orderBacklog),
      ...SIDE_EVENTS.map((name) => formatDescribed(s.events[name] ?? describe([0]))),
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
      )}\n\nĐộ trễ (ms, là kết quả đo, không phải lỗi) và sự kiện không phải đơn trong cửa sổ:\n\n${table(
        [
          'Batch',
          'Lượt',
          'Trễ đọc số (elapsed − cửa sổ)',
          'paused → trang nhận',
          'Sự kiện đơn tồn sau mốc',
          ...SIDE_EVENTS,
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
      run.kind === 'baseline' ? 'nền (paused)' : BATCH_LABEL[run.batch],
      run.warmup ? 'khởi động' : '',
      String(run.orderEvents),
      String(run.byId[primary]?.commits ?? 0),
      formatNumber(run.byId[primary]?.totalActualMs ?? 0, 1),
      String(run.droppedCommits),
      formatNumber(readLagMs(run)),
      run.pausedLagMs === null ? 'không ghi nhận' : formatNumber(run.pausedLagMs),
      String(run.orderBacklog),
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
      'Tồn sau mốc',
      'Trễ',
    ],
    rows,
  );
}

export type BaselineSummary = {
  page: BurstRun['page'];
  runs: number;
  commits: Record<string, Described>;
  actions: Record<string, Described>;
  /** Commit của vùng chính theo nguyên nhân. */
  causes: Record<string, Described>;
  rafFps: Described;
};

/** Lượt nền (simulator paused) theo trang. */
export function summarizeBaseline(runs: readonly BurstRun[]): BaselineSummary[] {
  const out: BaselineSummary[] = [];
  for (const page of ['orders', 'overview'] as const) {
    const group = runs.filter((run) => run.kind === 'baseline' && !run.warmup && run.page === page);
    if (group.length === 0) continue;
    const commits: Record<string, Described> = {};
    for (const id of PROFILER_IDS[page]) {
      commits[id] = describe(group.map((run) => run.byId[id]?.commits ?? 0));
    }
    out.push({
      page,
      runs: group.length,
      commits,
      actions: describeActions(group),
      causes: describeCounts(group.map((run) => run.causes[PRIMARY_ID[page]] ?? {})),
      rafFps: describe(group.map((run) => (run.rafFrames * 1000) / run.durationMs)),
    });
  }
  return out;
}

const formatActions = (actions: Record<string, Described>) =>
  Object.entries(actions)
    .filter(([, d]) => d.max > 0)
    .sort(([, a], [, b]) => b.median - a.median)
    .map(([type, d]) => `${type} ${formatDescribed(d)}`)
    .join('; ') || 'không có';

/** Bảng nền: commit từng vùng khi không có sự kiện, action Redux, và nguyên nhân commit vùng chính. */
export function baselineTable(summaries: readonly BaselineSummary[]): string {
  const rows = summaries.flatMap((s) =>
    PROFILER_IDS[s.page].map((id) => [
      id,
      String(s.runs),
      formatDescribed(s.commits[id] ?? describe([0])),
      formatDescribed(s.rafFps, 1),
      id === PRIMARY_ID[s.page] ? formatActions(s.causes) : '',
      id === PRIMARY_ID[s.page] ? formatActions(s.actions) : '',
    ]),
  );
  return table(
    [
      'Vùng Profiler',
      'Lượt',
      'Commit',
      'rAF/giây',
      'Commit vùng chính theo nguyên nhân',
      'Action Redux trong cửa sổ',
    ],
    rows,
  );
}

/**
 * Bảng action Redux theo điều kiện, để giải thích số commit: mỗi action làm đổi state mà vùng đang
 * hiện đọc là (ít nhất) một commit. Cột hết highlight tách riêng.
 */
export function actionTable(summaries: readonly ConditionSummary[]): string {
  const without = (counts: Record<string, Described>) =>
    Object.fromEntries(Object.entries(counts).filter(([type]) => type !== HIGHLIGHT_EXPIRED));
  const rows = summaries.map((s) => [
    s.page,
    BATCH_LABEL[s.batch],
    formatDescribed(s.actions[HIGHLIGHT_EXPIRED] ?? describe([0])),
    formatDescribed(s.causes[HIGHLIGHT_EXPIRED] ?? describe([0])),
    formatActions(without(s.causes)),
    formatDescribed(s.nestedUpdates),
    formatActions(without(s.actions)),
  ]);
  return table(
    [
      'Trang',
      'Batch',
      'Hết highlight (action)',
      'Commit vùng chính do hết highlight',
      'Commit vùng chính do nguyên nhân khác',
      'nested-update',
      'Action khác',
    ],
    rows,
  );
}
