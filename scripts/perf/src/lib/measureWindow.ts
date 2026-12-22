/**
 * Cắt số đo về đúng cửa sổ `[resetAt, resetAt + durationMs]` theo đồng hồ của trang (`performance.now()`)
 * (T21, D-124). Khi main thread của trang bão hoà, lệnh đọc số tới trễ vài giây; mọi commit, frame và LoAF
 * sau mốc cuối cửa sổ phải bị loại, để hai điều kiện so trên cùng một khoảng thời gian. Thuần, để test.
 */
import type { CommitSummary } from './burstSummary.ts';

export type WindowSample = { id: string; commitTime: number; actualDuration: number };
export type WindowLoaf = { startTime: number; duration: number; blocking: number };

export type WindowInput = {
  resetAt: number;
  durationMs: number;
  samples: readonly WindowSample[];
  /** Mốc của từng callback `requestAnimationFrame`. */
  rafTimes: readonly number[];
  loaf: readonly WindowLoaf[];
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
};

const FRAME_MS = 16;

export function clipToWindow(input: WindowInput): WindowResult {
  const start = input.resetAt;
  const end = input.resetAt + input.durationMs;
  const inWindow = (t: number) => t >= start && t <= end;

  const byId: Record<string, CommitSummary> = {};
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
  };
}
