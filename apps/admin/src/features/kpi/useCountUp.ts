import { useEffect, useRef, useState } from 'react';

import { usePrefersReducedMotion } from './usePrefersReducedMotion';

/** Thời gian đếm khi số đổi (T13: ≤ 400 ms). */
export const COUNT_UP_MS = 400;

/**
 * Số hiển thị chạy từ giá trị đang thấy tới `target` trong `durationMs` (ease-out, theo
 * `requestAnimationFrame`, làm tròn về số nguyên). Lần render đầu hiện ngay `target`. Đang chạy mà
 * `target` đổi tiếp thì chạy tiếp từ số đang hiện, không nhảy về. Bật "giảm chuyển động" → luôn
 * hiện ngay `target`.
 */
export function useCountUp(target: number, durationMs = COUNT_UP_MS): number {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);

  useEffect(() => {
    if (reduced) {
      shownRef.current = target;
      return;
    }
    const from = shownRef.current;
    let start: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      start ??= now;
      const progress = from === target ? 1 : Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const value = progress >= 1 ? target : Math.round(from + (target - from) * eased);
      shownRef.current = value;
      setShown(value);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [target, reduced, durationMs]);

  return reduced ? target : shown;
}
