/**
 * Mốc thời gian theo giờ Việt Nam (D-102). DB lưu UTC; Việt Nam là UTC+7 quanh năm
 * (không có giờ mùa hè), nên chỉ cần cộng/trừ 7 giờ.
 */
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const VN_OFFSET_MS = 7 * HOUR_MS;

/** 00:00 giờ VN của ngày chứa `date`. */
export function startOfVnDay(date: Date): Date {
  const shifted = date.getTime() + VN_OFFSET_MS;
  return new Date(shifted - (shifted % DAY_MS) - VN_OFFSET_MS);
}

/** Đầu giờ chứa `date` (múi +7 lệch giờ chẵn nên trùng đầu giờ UTC). */
export function startOfHour(date: Date): Date {
  const ms = date.getTime();
  return new Date(ms - (ms % HOUR_MS));
}

/** `YYYY-MM-DD` (ngày VN) → thời điểm 00:00 giờ VN của ngày đó. */
export function vnDateStart(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new Error(`Ngày không hợp lệ: ${isoDate}`);
  }
  return new Date(Date.UTC(year, month - 1, day) - VN_OFFSET_MS);
}

/** Thời điểm → `YYYY-MM-DDTHH:mm:ss+07:00`. */
export function formatVnIso(date: Date): string {
  return `${new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 19)}+07:00`;
}
