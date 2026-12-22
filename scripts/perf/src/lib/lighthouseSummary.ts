/**
 * Tóm tắt các lượt Lighthouse của một trang (D-124): loại lượt không đo đúng trang (bị đẩy về trang
 * đăng nhập vì mất phiên), chọn lượt median bằng `computeMedianRun` của Lighthouse (gần median FCP và
 * TTI nhất), và ghi khoảng min–max của điểm.
 */
import { computeMedianRun } from 'lighthouse/core/lib/median-run.js';

import { describe, type Described } from './stats.ts';

/** Phần của LHR mà công cụ đọc (LHR thật có nhiều trường hơn). */
export type LhrLike = {
  finalDisplayedUrl: string;
  runtimeError?: { code: string; message: string };
  categories: Record<string, { score: number | null }>;
  audits: Record<string, { numericValue?: number }>;
  /** `benchmarkIndex`: điểm CPU Lighthouse tự đo đầu mỗi lượt; lệch nhiều giữa các lượt = máy bận. */
  environment?: { benchmarkIndex?: number };
};

export const CATEGORIES = ['performance', 'accessibility', 'best-practices'] as const;
export type Category = (typeof CATEGORIES)[number];

export const METRICS = {
  fcp: 'first-contentful-paint',
  lcp: 'largest-contentful-paint',
  tbt: 'total-blocking-time',
  cls: 'cumulative-layout-shift',
  si: 'speed-index',
} as const;
export type Metric = keyof typeof METRICS;

/** Trang đăng nhập của hai app: lượt đo trang cần đăng nhập mà kết thúc ở đây là lượt hỏng. */
const LOGIN_PATHS = ['/admin/login', '/login'];

export type RunCheck = { ok: true } | { ok: false; reason: string };

/**
 * Lượt đo có hợp lệ không: không có lỗi runtime, có đủ điểm, và trang cuối đúng đường dẫn mong đợi.
 * Đo trang đăng nhập thì `expectedPath` chính là trang đăng nhập.
 */
export function checkRun(lhr: LhrLike, expectedPath: string): RunCheck {
  if (lhr.runtimeError) return { ok: false, reason: `lỗi Lighthouse ${lhr.runtimeError.code}` };
  const finalPath = new URL(lhr.finalDisplayedUrl).pathname;
  if (finalPath !== expectedPath) {
    const isLogin = LOGIN_PATHS.includes(finalPath) && !LOGIN_PATHS.includes(expectedPath);
    return {
      ok: false,
      reason: isLogin
        ? `bị đẩy về trang đăng nhập (${finalPath}): mất phiên`
        : `trang cuối ${finalPath}, mong đợi ${expectedPath}`,
    };
  }
  for (const category of CATEGORIES) {
    if (typeof lhr.categories[category]?.score !== 'number') {
      return { ok: false, reason: `thiếu điểm ${category}` };
    }
  }
  return { ok: true };
}

/** Điểm 0–100 (làm tròn như giao diện Lighthouse). */
export function scoreOf(lhr: LhrLike, category: Category): number {
  const score = lhr.categories[category]?.score;
  if (typeof score !== 'number') throw new Error(`thiếu điểm ${category}`);
  return Math.round(score * 100);
}

export function metricOf(lhr: LhrLike, metric: Metric): number {
  const value = lhr.audits[METRICS[metric]]?.numericValue;
  if (typeof value !== 'number') throw new Error(`thiếu ${METRICS[metric]}`);
  return value;
}

export type PageSummary = {
  valid: number;
  invalid: string[];
  /** Lượt median; `null` khi không có lượt hợp lệ nào. */
  median: {
    scores: Record<Category, number>;
    metrics: Record<Metric, number>;
  } | null;
  /** Dao động của điểm qua các lượt hợp lệ. */
  ranges: Record<Category, Described> | null;
  /** `benchmarkIndex` qua các lượt hợp lệ có ghi; `null` khi không lượt nào có. */
  benchmarkIndex: Described | null;
};

export function summarizePage(runs: readonly LhrLike[], expectedPath: string): PageSummary {
  const invalid: string[] = [];
  const valid: LhrLike[] = [];
  runs.forEach((lhr, index) => {
    const check = checkRun(lhr, expectedPath);
    if (check.ok) valid.push(lhr);
    else invalid.push(`lượt ${String(index + 1)}: ${check.reason}`);
  });
  if (valid.length === 0) {
    return { valid: 0, invalid, median: null, ranges: null, benchmarkIndex: null };
  }

  const medianRun = computeMedianRun(valid);
  const scores = Object.fromEntries(CATEGORIES.map((c) => [c, scoreOf(medianRun, c)])) as Record<
    Category,
    number
  >;
  const metrics = Object.fromEntries(
    (Object.keys(METRICS) as Metric[]).map((m) => [m, metricOf(medianRun, m)]),
  ) as Record<Metric, number>;
  const ranges = Object.fromEntries(
    CATEGORIES.map((c) => [c, describe(valid.map((lhr) => scoreOf(lhr, c)))]),
  ) as Record<Category, Described>;
  const benchmarks = valid.flatMap((lhr) => {
    const index = lhr.environment?.benchmarkIndex;
    return typeof index === 'number' ? [index] : [];
  });
  return {
    valid: valid.length,
    invalid,
    median: { scores, metrics },
    ranges,
    benchmarkIndex: benchmarks.length > 0 ? describe(benchmarks) : null,
  };
}
