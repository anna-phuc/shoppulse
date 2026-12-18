/** Gửi `isTyping: true` tối đa một lần mỗi khoảng này khi đang gõ (< `TYPING_TIMEOUT_MS` phía Admin). */
export const TYPING_THROTTLE_MS = 2_000;
/** Ngừng gõ quá khoảng này → gửi `isTyping: false`. */
export const TYPING_IDLE_MS = 3_000;

/**
 * `chat:typing` của khách, cùng quy tắc với Admin T15 (D-057):
 * - gõ (nháp khác rỗng) → `true`, throttle cạnh đầu 2 giây, không có cạnh sau;
 * - ngừng gõ 3 giây, xoá hết nội dung, gửi tin, đóng widget, đăng xuất/unmount → `false` (chỉ khi đang báo
 *   `true`).
 *
 * Class thường (không phải hook `useTyping` như SPEC gợi ý): `notifyTyping` nằm trong `ChatDispatchContext`, nên
 * provider tạo emitter **một lần** và giữ hẹn giờ ở đây; value của context không đổi (D-121).
 */
export class TypingEmitter {
  private active = false;
  private lastTrueAt = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly send: (isTyping: boolean) => void,
    // Đọc `Date.now` lúc gọi (không giữ tham chiếu hàm lúc tạo) để đồng hồ giả của test thay được.
    private readonly now: () => number = () => Date.now(),
  ) {}

  onTextChange(text: string): void {
    if (text.trim() === '') {
      this.stop();
      return;
    }
    const now = this.now();
    if (!this.active || now - this.lastTrueAt >= TYPING_THROTTLE_MS) {
      this.active = true;
      this.lastTrueAt = now;
      this.send(true);
    }
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.stop();
    }, TYPING_IDLE_MS);
  }

  /** Dừng báo "đang gõ": huỷ hẹn giờ, gửi `false` nếu đang báo `true`. Gọi nhiều lần vẫn an toàn. */
  stop(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.active) {
      this.active = false;
      this.send(false);
    }
  }
}
