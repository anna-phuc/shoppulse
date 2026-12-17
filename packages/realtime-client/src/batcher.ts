/**
 * Batcher (T10): gom item theo cửa sổ cố định (throttle-window, KHÔNG phải debounce).
 *
 * - Item đầu tiên vào buffer rỗng bắt đầu một cửa sổ `windowMs`; hết cửa sổ thì xả cả buffer.
 *   Item đến sau KHÔNG lùi hẹn giờ (debounce mới lùi), nên dòng sự kiện liên tục vẫn được xả đều
 *   mỗi `windowMs`, không dồn tới lúc dòng sự kiện ngừng.
 * - `immediate(item)` → xả ngay MỘT lần `[...buffer, item]` (giữ thứ tự) và huỷ cửa sổ đang chờ.
 * - `windowMs <= 0` → xả từng item ngay trong `push`.
 * - Không bao giờ xả lô rỗng.
 */

export type BatcherOptions<T> = {
  /** Cửa sổ gom; `0` = xả từng item ngay khi `push`. */
  windowMs: number;
  /** Nhận các item theo đúng thứ tự `push`. */
  flush: (items: T[]) => void;
  /** `true` → xả ngay một lần `[...buffer, item]` (dùng cho `chat:*`). */
  immediate?: (item: T) => boolean;
};

export type Batcher<T> = {
  push(item: T): void;
  /** Xả buffer hiện có rồi mới áp cửa sổ mới. */
  setWindowMs(ms: number): void;
  /** Bỏ buffer và huỷ cửa sổ đang chờ, KHÔNG xả (RealtimeClient gọi khi dừng hẳn, D-052). */
  clear(): void;
};

export function createBatcher<T>(opts: BatcherOptions<T>): Batcher<T> {
  let windowMs = opts.windowMs;
  let buffer: T[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancelWindow = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  const flushNow = (): void => {
    cancelWindow();
    if (buffer.length === 0) return;
    // Thay buffer TRƯỚC khi gọi `flush`: item được push ngay trong lúc xả sẽ vào lô sau.
    const items = buffer;
    buffer = [];
    opts.flush(items);
  };

  return {
    push(item) {
      buffer.push(item);
      if (windowMs <= 0 || opts.immediate?.(item) === true) {
        flushNow();
        return;
      }
      // Đã có cửa sổ đang chạy thì item chỉ nằm chờ, không lùi hẹn giờ (khác debounce).
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        flushNow();
      }, windowMs);
    },
    setWindowMs(ms) {
      flushNow();
      windowMs = ms;
    },
    clear() {
      cancelWindow();
      buffer = [];
    },
  };
}
