import type { RefreshOutcome } from './sessionRefresher';

/**
 * Lịch tự thử lại khi khôi phục phiên lúc khởi động gặp `unavailable` (D-119, theo D-116 của Admin):
 * server demo ngủ khi rảnh và trả 502 ở request đầu lúc thức dậy. Phần tử thứ i là thời gian chờ
 * trước lần **thử lại** thứ i + 1, nên một chuỗi có tối đa 1 lần đầu + 5 lần thử lại = 6 request.
 */
export const RESTORE_RETRY_DELAYS_MS: readonly number[] = [3_000, 6_000, 10_000, 15_000, 20_000];

export type RestoreResult = RefreshOutcome | { kind: 'aborted' };

/** Chờ `ms`; `false` nếu bị huỷ (hẹn giờ được xoá ngay khi `signal` abort). */
function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Khôi phục phiên từ cookie lúc khởi động. Mỗi lần thử đi qua refresher dùng chung (D-104), nên
 * StrictMode chạy effect hai lần cũng chỉ một request mỗi lần thử.
 * - `customer` / `rejected` → trả về ngay (không thử lại khi server đã trả lời rõ).
 * - `unavailable` → còn lượt thì báo `onWaking` và chờ theo `RESTORE_RETRY_DELAYS_MS`; hết lượt
 *   thì trả `unavailable` để màn hình hiện "Thử lại".
 * - `signal` abort (unmount, effect chạy lại) → huỷ hẹn giờ, trả `aborted`, kết quả bị bỏ.
 */
export async function restoreSession(
  refresh: () => Promise<RefreshOutcome>,
  signal: AbortSignal,
  onWaking: () => void,
): Promise<RestoreResult> {
  for (let retry = 0; ; retry++) {
    const outcome = await refresh();
    if (signal.aborted) return { kind: 'aborted' };
    if (outcome.kind !== 'unavailable') return outcome;
    const delayMs = RESTORE_RETRY_DELAYS_MS[retry];
    if (delayMs === undefined) return outcome;
    onWaking();
    if (!(await wait(delayMs, signal))) return { kind: 'aborted' };
  }
}
