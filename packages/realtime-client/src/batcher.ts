/**
 * Batcher (T10): gom item theo cửa sổ cố định (throttle-window, KHÔNG phải debounce).
 *
 * CHỈ KHAI BÁO (phiên viết test): `declare` không sinh code, lúc chạy `createBatcher` chưa có nên
 * test batcher đỏ với "createBatcher is not a function". Phiên viết code thay bằng hàm thật, giữ
 * nguyên chữ ký; có thể thêm thành viên vào `Batcher<T>` (ví dụ bỏ buffer khi client dừng).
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
};

export declare function createBatcher<T>(opts: BatcherOptions<T>): Batcher<T>;
