'use client';

import { Tooltip } from 'antd';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import relativeTime from 'dayjs/plugin/relativeTime';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import { useNow } from './clock';

dayjs.extend(relativeTime);
dayjs.extend(utc);
dayjs.extend(timezone);

/** Giờ hiển thị theo Việt Nam như thống kê ở server (D-102), không theo máy người xem. */
export const DISPLAY_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export function formatDateTime(iso: string): string {
  return dayjs(iso).tz(DISPLAY_TIME_ZONE).format('HH:mm:ss DD/MM/YYYY');
}

/** "5 phút trước" + tooltip giờ đầy đủ. Thời điểm trong tương lai (lệch đồng hồ) tính là "vừa xong". */
export function RelativeTime({ iso }: { iso: string }) {
  const now = useNow();
  const at = Math.min(dayjs(iso).valueOf(), now);
  return (
    <Tooltip title={formatDateTime(iso)}>
      <time dateTime={iso}>{dayjs(at).locale('vi').from(now)}</time>
    </Tooltip>
  );
}
