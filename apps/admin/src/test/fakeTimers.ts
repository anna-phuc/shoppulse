import { vi } from 'vitest';

/**
 * Fake timers cho test dùng React Testing Library + user-event.
 *
 * Sau mỗi thao tác user-event, `asyncWrapper` của RTL (`@testing-library/react`, `pure.js`) chờ
 * một `setTimeout(0)` để xả hàng đợi microtask, và chỉ tự tua đồng hồ giả khi thấy biến toàn cục
 * `jest` (gọi `jest.advanceTimersByTime(0)`). Vitest không có biến đó: khi `setTimeout` bị giả,
 * timer 0 ms ấy không bao giờ chạy và user-event treo (kể cả khi chỉ giả `setTimeout`/`clearTimeout`).
 * Helper trỏ `jest.advanceTimersByTime` sang đồng hồ của Vitest.
 *
 * Đồng hồ không tự chạy (không `shouldAdvanceTime`): thời gian chỉ trôi khi test gọi
 * `vi.advanceTimersByTime`, hoặc user-event gọi qua `userEvent.setup({ advanceTimers })`.
 * `afterEach` trong `setup.ts` luôn gọi `disableRtlFakeTimers`, kể cả khi test fail giữa chừng.
 */
export function enableRtlFakeTimers(): void {
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
}

/** Về đồng hồ thật và gỡ biến `jest`. Gọi được nhiều lần. */
export function disableRtlFakeTimers(): void {
  vi.useRealTimers();
  vi.unstubAllGlobals();
}
