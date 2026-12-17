import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import { DISPLAY_TIME_ZONE } from '@/shared/RelativeTime';

dayjs.extend(utc);
dayjs.extend(timezone);

const inVietnam = (at: string | number) => dayjs(at).tz(DISPLAY_TIME_ZONE);

/** Ngày theo giờ Việt Nam (D-102), dùng làm khoá nhóm tin. */
export function dayKey(iso: string): string {
  return inVietnam(iso).format('YYYY-MM-DD');
}

/** Nhãn nhóm ngày: "Hôm nay", "Hôm qua", `DD/MM` (khác năm thì `DD/MM/YYYY`). */
export function dayLabel(iso: string, now: number): string {
  const day = inVietnam(iso).startOf('day');
  const today = inVietnam(now).startOf('day');
  const diff = today.diff(day, 'day');
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Hôm qua';
  return day.year() === today.year() ? day.format('DD/MM') : day.format('DD/MM/YYYY');
}

/** Giờ gửi `HH:mm` theo giờ Việt Nam. */
export function timeLabel(iso: string): string {
  return inVietnam(iso).format('HH:mm');
}

/** Thời gian trong danh sách hội thoại: cùng ngày → `HH:mm`, khác ngày → `DD/MM`. */
export function listTimeLabel(iso: string, now: number): string {
  return dayKey(iso) === inVietnam(now).format('YYYY-MM-DD')
    ? timeLabel(iso)
    : inVietnam(iso).format('DD/MM');
}

/** Chữ cái đầu của tên gọi (từ cuối của tên tiếng Việt: "Nguyễn Văn An" → "A"). */
export function initialOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const given = words[words.length - 1] ?? '';
  return Array.from(given)[0]?.toLocaleUpperCase('vi') ?? '?';
}
