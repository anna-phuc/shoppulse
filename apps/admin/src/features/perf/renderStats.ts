/**
 * Bộ đếm render cho T21 (D-124): lưu sample của `React.Profiler` ở **module**, không qua Redux hay
 * Context. Số đếm nằm trong Redux thì mỗi lần ghi số làm store báo subscriber, tức chính công cụ đo
 * đẻ thêm render. HUD đọc số theo nhịp riêng (`PerfHud`), không theo từng commit.
 *
 * - `record` luôn đánh dấu id đã có commit (để tự kiểm Profiler có chạy không), nhưng chỉ lưu sample
 *   khi đang bật đo.
 * - `subscribe` chỉ báo khi bật/tắt đo, đặt lại, hoặc trạng thái Profiler đổi; không báo theo sample.
 */

export type ProfilerPhase = 'mount' | 'update' | 'nested-update';

export type RenderSample = {
  id: string;
  phase: ProfilerPhase;
  actualDuration: number;
  baseDuration: number;
  startTime: number;
  commitTime: number;
};

/**
 * `active`: có commit được báo về (bản build có profiling: dev, test, hoặc `next build --profile`).
 * `inactive`: Profiler đã mount mà không có commit nào được báo, tức bản production thường của React
 * (Profiler không đo). `unknown`: chưa có Profiler nào mount.
 */
export type ProfilerStatus = 'unknown' | 'active' | 'inactive';

export type IdSummary = {
  commits: number;
  mounts: number;
  updates: number;
  nestedUpdates: number;
  totalActualMs: number;
  maxActualMs: number;
  /** Số commit có `actualDuration` > 16 ms (quá một frame 60 Hz). */
  over16ms: number;
};

export type RenderSnapshot = {
  enabled: boolean;
  profiler: ProfilerStatus;
  /** `performance.now()` lúc đặt lại gần nhất; `null` khi chưa đặt lại lần nào. */
  resetAt: number | null;
  byId: Record<string, IdSummary>;
  samples: RenderSample[];
};

const FRAME_MS = 16;

function emptySummary(): IdSummary {
  return {
    commits: 0,
    mounts: 0,
    updates: 0,
    nestedUpdates: 0,
    totalActualMs: 0,
    maxActualMs: 0,
    over16ms: 0,
  };
}

/** Tổng hợp sample theo id. Thuần, để test và script dùng chung cách tính. */
export function summarize(samples: readonly RenderSample[]): Record<string, IdSummary> {
  const byId: Record<string, IdSummary> = {};
  for (const sample of samples) {
    const summary = (byId[sample.id] ??= emptySummary());
    summary.commits += 1;
    if (sample.phase === 'mount') summary.mounts += 1;
    else if (sample.phase === 'update') summary.updates += 1;
    else summary.nestedUpdates += 1;
    summary.totalActualMs += sample.actualDuration;
    summary.maxActualMs = Math.max(summary.maxActualMs, sample.actualDuration);
    if (sample.actualDuration > FRAME_MS) summary.over16ms += 1;
  }
  return byId;
}

export function createRenderStats(now: () => number = () => performance.now()) {
  let enabled = false;
  let profiler: ProfilerStatus = 'unknown';
  let resetAt: number | null = null;
  let samples: RenderSample[] = [];
  const seen = new Set<string>();
  const listeners = new Set<() => void>();
  // Đổi mỗi khi có gì đáng báo cho UI; `getVersion` là snapshot cho `useSyncExternalStore`.
  let version = 0;

  const notify = () => {
    version += 1;
    for (const listener of listeners) listener();
  };

  return {
    record: (sample: RenderSample): void => {
      seen.add(sample.id);
      if (profiler !== 'active') {
        profiler = 'active';
        notify();
      }
      if (enabled) samples.push(sample);
    },
    /**
     * Gọi sau khi Profiler `id` đã mount (trong `useEffect` của cha): `onRender` của commit mount
     * chạy trong pha commit, trước passive effect, nên chưa thấy id này nghĩa là Profiler không đo.
     */
    checkMounted: (id: string): void => {
      if (profiler === 'active' || seen.has(id)) {
        if (profiler !== 'active') {
          profiler = 'active';
          notify();
        }
        return;
      }
      if (profiler !== 'inactive') {
        profiler = 'inactive';
        notify();
      }
    },
    isEnabled: () => enabled,
    setEnabled: (next: boolean): void => {
      if (next === enabled) return;
      enabled = next;
      notify();
    },
    reset: (): void => {
      samples = [];
      resetAt = now();
      notify();
    },
    snapshot: (): RenderSnapshot => {
      return {
        enabled,
        profiler,
        resetAt,
        byId: summarize(samples),
        samples: samples.slice(),
      };
    },
    /** Như `snapshot` nhưng không sao chép sample (HUD đọc mỗi giây). */
    summary: (): Omit<RenderSnapshot, 'samples'> => {
      return { enabled, profiler, resetAt, byId: summarize(samples) };
    },
    profilerStatus: () => profiler,
    sampleCount: () => samples.length,
    getVersion: () => version,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Chỉ cho test: về trạng thái như lúc tải trang. */
    resetAll: (): void => {
      enabled = false;
      profiler = 'unknown';
      resetAt = null;
      samples = [];
      seen.clear();
      notify();
    },
  };
}

export type RenderStats = ReturnType<typeof createRenderStats>;

/** Một bộ đếm cho cả trang. */
export const renderStats = createRenderStats();
