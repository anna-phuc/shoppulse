/**
 * Thống kê cho các lượt đo lặp lại (D-124): median + min–max, và cờ "không ổn định" khi khoảng
 * dao động quá lớn so với median (máy đang bận, cần đo lại).
 */

/** `(max − min) / median` vượt ngưỡng này thì coi là không ổn định… */
export const UNSTABLE_SPREAD = 0.2;
/**
 * …và `max − min` phải từ mức này trở lên (cùng đơn vị với số đo). Với số nhỏ (2 so với 3 LoAF), 20%
 * chỉ là một đơn vị, không phải máy bận. Tỉ lệ (commit/sự kiện) truyền mức sàn riêng.
 */
export const UNSTABLE_MIN_RANGE = 5;

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error('median: không có giá trị nào');
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export type Described = {
  n: number;
  median: number;
  min: number;
  max: number;
  /** `(max − min) / median`; 0 khi median là 0 và mọi giá trị bằng nhau. */
  spread: number;
  /** `spread > UNSTABLE_SPREAD` và `max − min ≥ minRange`. */
  unstable: boolean;
};

export function describe(values: readonly number[], minRange = UNSTABLE_MIN_RANGE): Described {
  const m = median(values);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const spread = m === 0 ? (range === 0 ? 0 : Number.POSITIVE_INFINITY) : range / Math.abs(m);
  return {
    n: values.length,
    median: m,
    min,
    max,
    spread,
    unstable: spread > UNSTABLE_SPREAD && range >= minRange,
  };
}

/** Số dạng Việt Nam: dấu phẩy thập phân, `digits` chữ số sau dấu phẩy. */
export function formatNumber(value: number, digits = 0): string {
  return value.toFixed(digits).replace('.', ',');
}

/** "median (min–max)" kèm dấu `⚠` nếu không ổn định. */
export function formatDescribed(d: Described, digits = 0): string {
  const core = `${formatNumber(d.median, digits)} (${formatNumber(d.min, digits)}–${formatNumber(d.max, digits)})`;
  return d.unstable ? `${core} ⚠` : core;
}
