/**
 * Giờ Việt Nam cho KPI (D-102). Asia/Ho_Chi_Minh cố định UTC+7, không có giờ mùa hè, nên tính bằng
 * số học trên mốc ms thay vì `Intl` (nhanh, không phụ thuộc dữ liệu múi giờ của trình duyệt).
 */
export const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const VN_OFFSET_MS = 7 * HOUR_MS;

/** Mốc (ms, UTC) của đầu giờ VN chứa thời điểm `ms`. */
export function vnHourStartMs(ms: number): number {
  return Math.floor((ms + VN_OFFSET_MS) / HOUR_MS) * HOUR_MS - VN_OFFSET_MS;
}

/** Mốc (ms, UTC) của 00:00 giờ VN của ngày chứa `ms`. */
export function vnDayStartMs(ms: number): number {
  return Math.floor((ms + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Đầu giờ dạng server trả trong `KpiSeriesPoint.hour`: `2026-12-13T14:00:00+07:00`. */
export function formatVnHour(hourStartMs: number): string {
  const local = new Date(hourStartMs + VN_OFFSET_MS);
  return (
    `${String(local.getUTCFullYear())}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}` +
    `T${pad(local.getUTCHours())}:00:00+07:00`
  );
}

/** Giờ VN (0–23) của một mốc. */
export function vnHourOfDay(ms: number): number {
  return new Date(ms + VN_OFFSET_MS).getUTCHours();
}
