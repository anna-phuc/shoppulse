import { useCallback, useSyncExternalStore } from 'react';

/** Số giây còn lại (làm tròn lên) tới `deadlineMs`; 0 khi đã qua hoặc không có mốc. */
export function secondsLeft(deadlineMs: number | null, now: number): number {
  if (deadlineMs === null) return 0;
  return Math.max(0, Math.ceil((deadlineMs - now) / 1000));
}

/**
 * Đếm ngược theo giây tới một mốc theo **đồng hồ client** (`Date.now()`). Hẹn giờ tới ranh giới
 * giây kế tiếp (không trôi như `setInterval` 1 000), dừng khi về 0 hoặc mốc là `null`, dọn khi
 * unmount hay mốc đổi. Không dùng `Statistic.Timer` của antd: nó vẽ lại theo nhịp ngắn, ở đây chỉ
 * cần 1 lần/giây.
 */
export function useCountdown(deadlineMs: number | null): number {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (deadlineMs === null) return () => undefined;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const arm = () => {
        const left = deadlineMs - Date.now();
        if (left <= 0) return;
        timer = setTimeout(
          () => {
            timer = null;
            notify();
            arm();
          },
          left % 1000 || 1000,
        );
      };
      arm();
      return () => {
        if (timer !== null) clearTimeout(timer);
      };
    },
    [deadlineMs],
  );
  const getSnapshot = () => secondsLeft(deadlineMs, Date.now());
  return useSyncExternalStore(subscribe, getSnapshot, () => 0);
}
