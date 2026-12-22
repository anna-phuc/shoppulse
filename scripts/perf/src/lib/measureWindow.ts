/**
 * Cắt số đo về đúng cửa sổ `[resetAt, resetAt + durationMs]` theo đồng hồ của trang (`performance.now()`)
 * (T21, D-124). Khi main thread của trang bão hoà, lệnh đọc số tới trễ vài giây; mọi commit, frame và LoAF
 * sau mốc cuối cửa sổ phải bị loại, để hai điều kiện so trên cùng một khoảng thời gian. Thuần, để test.
 */
import type { CommitSummary } from './burstSummary.ts';

export type WindowSample = {
  id: string;
  /** `nested-update`: commit dây chuyền do setState trong layout effect của commit trước. */
  phase: 'mount' | 'update' | 'nested-update';
  commitTime: number;
  actualDuration: number;
};
export type WindowLoaf = { startTime: number; duration: number; blocking: number };
/** Một sự kiện Socket.IO (`42["tên",…]`) và mốc main thread của trang xử lý frame đó. */
export type WindowEvent = { name: string; time: number };
/** Một action Redux tới reducer (`type`) và mốc `performance.now()` lúc dispatch. */
export type WindowAction = { type: string; time: number };

export type WindowInput = {
  resetAt: number;
  durationMs: number;
  samples: readonly WindowSample[];
  /** Mốc của từng callback `requestAnimationFrame`. */
  rafTimes: readonly number[];
  loaf: readonly WindowLoaf[];
  actions: readonly WindowAction[];
  events: readonly WindowEvent[];
};

export type WindowResult = {
  byId: Record<string, CommitSummary>;
  rafFrames: number;
  loafCount: number;
  /** Tổng `duration` của LoAF bắt đầu trong cửa sổ, cắt ở mốc cuối cửa sổ. */
  loafDurationMs: number;
  /** Tổng `blockingDuration` của LoAF bắt đầu trong cửa sổ (không cắt được theo mốc). */
  loafBlockingMs: number;
  /** Số commit bị loại vì nằm sau mốc cuối (hoặc trước mốc đầu) cửa sổ. */
  droppedCommits: number;
  /** Số action Redux theo `type`, chỉ trong cửa sổ. */
  actions: Record<string, number>;
  /** Commit trong cửa sổ theo vùng Profiler → nguyên nhân (`attributeCommit`) → số commit. */
  causes: Record<string, Record<string, number>>;
  /** Commit `nested-update` trong cửa sổ theo vùng Profiler. */
  nestedUpdates: Record<string, number>;
  /** Sự kiện trang xử lý trong cửa sổ, theo tên. */
  eventsByName: Record<string, number>;
  /** Sự kiện trang xử lý SAU mốc cuối (tồn đọng lúc hết cửa sổ), theo tên. */
  backlogByName: Record<string, number>;
};

/** Commit cách action gần nhất trước nó quá mốc này thì không gán cho action nào. */
export const CAUSE_WINDOW_MS = 100;
/** Nguyên nhân của commit không có action Redux nào trong `CAUSE_WINDOW_MS` trước nó. */
export const NO_ACTION = '(không có action trước ≤ 100 ms)';

/**
 * Gán một commit cho action Redux gần nhất xảy ra trước nó, nếu cách không quá `CAUSE_WINDOW_MS`.
 * Action đổi state thì React render đồng bộ ngay trong cùng task (useSyncExternalStore), nên commit
 * và các commit dây chuyền của nó (setState trong layout effect) rơi vào vài chục ms sau action. Commit
 * xa hơn là do state nội bộ của component (hẹn giờ, animation), không do Redux.
 */
export function attributeCommit(commitTime: number, actions: readonly WindowAction[]): string {
  let cause: WindowAction | undefined;
  for (const action of actions) {
    if (action.time > commitTime) continue;
    if (!cause || action.time >= cause.time) cause = action;
  }
  return cause && commitTime - cause.time <= CAUSE_WINDOW_MS ? cause.type : NO_ACTION;
}

const FRAME_MS = 16;

export function clipToWindow(input: WindowInput): WindowResult {
  const start = input.resetAt;
  const end = input.resetAt + input.durationMs;
  const inWindow = (t: number) => t >= start && t <= end;

  const byId: Record<string, CommitSummary> = {};
  const causes: Record<string, Record<string, number>> = {};
  const nestedUpdates: Record<string, number> = {};
  let droppedCommits = 0;
  for (const sample of input.samples) {
    if (!inWindow(sample.commitTime)) {
      droppedCommits += 1;
      continue;
    }
    const s = (byId[sample.id] ??= { commits: 0, totalActualMs: 0, maxActualMs: 0, over16ms: 0 });
    s.commits += 1;
    s.totalActualMs += sample.actualDuration;
    s.maxActualMs = Math.max(s.maxActualMs, sample.actualDuration);
    if (sample.actualDuration > FRAME_MS) s.over16ms += 1;
    if (sample.phase === 'nested-update') {
      nestedUpdates[sample.id] = (nestedUpdates[sample.id] ?? 0) + 1;
    }
    const cause = attributeCommit(sample.commitTime, input.actions);
    const byCause = (causes[sample.id] ??= {});
    byCause[cause] = (byCause[cause] ?? 0) + 1;
  }

  const loaf = input.loaf.filter((entry) => inWindow(entry.startTime));
  return {
    byId,
    rafFrames: input.rafTimes.filter(inWindow).length,
    loafCount: loaf.length,
    loafDurationMs: loaf.reduce(
      (sum, entry) => sum + Math.min(entry.duration, end - entry.startTime),
      0,
    ),
    loafBlockingMs: loaf.reduce((sum, entry) => sum + entry.blocking, 0),
    droppedCommits,
    actions: countBy(input.actions.filter((a) => inWindow(a.time)).map((a) => a.type)),
    causes,
    nestedUpdates,
    eventsByName: countBy(input.events.filter((e) => inWindow(e.time)).map((e) => e.name)),
    backlogByName: countBy(input.events.filter((e) => e.time > end).map((e) => e.name)),
  };
}

function countBy(keys: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of keys) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}
