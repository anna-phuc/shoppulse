import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from './usePrefersReducedMotion';

/** Thời gian đếm khi số đổi (T13: ≤ 400 ms). */
export const COUNT_UP_MS = 400;

/**
 * Hiệu ứng đếm số **không qua re-render** (D-137): React luôn render số cuối (`format(target)`) vào phần tử
 * `ref`; hook chỉ ghi `nodeValue` của text node duy nhất trong đó, mỗi khung hình một lần. Trước đây
 * (`useCountUp`) mỗi khung hình là một `setState`, tức một commit React (khoảng 25 commit cho mỗi lần số đổi).
 *
 * - Lần render đầu hiện ngay `target`.
 * - `target` đổi: trong `useLayoutEffect` (trước khi vẽ) ghi lại số đang hiện, nên không chớp số cuối; rồi chạy
 *   ease-out tới `target` trong `durationMs`, khung cuối ghi đúng `format(target)` (trùng chữ React đã render).
 * - Đang chạy mà `target` đổi tiếp: chạy tiếp từ số đang hiện. Re-render vì lý do khác (thẻ khác, dòng delta):
 *   effect không chạy lại, React không đụng text node vì chuỗi không đổi, nên số đang chạy giữ nguyên.
 * - "Giảm chuyển động": không chạy rAF; bật giữa chừng thì huỷ vòng đang chạy và ghi ngay số cuối.
 * - Chỉ ghi `nodeValue`, không ghi `textContent`: `textContent` thay text node bằng node mới, React mất node
 *   nó quản lý và các lần cập nhật sau rơi vào node đã gỡ.
 */
export function useCountUpText(
  ref: RefObject<HTMLElement | null>,
  target: number,
  format: (value: number) => string,
  durationMs = COUNT_UP_MS,
): void {
  const reduced = usePrefersReducedMotion();
  /** Số đang hiện trên DOM (khác `target` khi đang chạy). */
  const shown = useRef(target);

  useLayoutEffect(() => {
    const node = ref.current?.firstChild;
    // Markup không còn đúng một text node (ai đó thêm phần tử con): để React hiện số cuối, không ghi DOM.
    if (!(node instanceof Text) || node.nextSibling !== null) {
      shown.current = target;
      return;
    }
    const from = shown.current;
    if (reduced || from === target) {
      shown.current = target;
      node.nodeValue = format(target);
      return;
    }

    node.nodeValue = format(from);
    let start: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      start ??= now;
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const value = progress >= 1 ? target : Math.round(from + (target - from) * eased);
      shown.current = value;
      node.nodeValue = format(value);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [ref, target, format, reduced, durationMs]);
}
