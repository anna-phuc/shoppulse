/** setTimeout chỉ nhận tối đa 2^31 − 1 ms (~24,8 ngày); access token sống 15 phút nên dư sức. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** Phần socket cần cho việc hẹn giờ (khai báo hẹp để unit test dùng socket giả). */
export type ExpirableSocket = {
  disconnect(close?: boolean): unknown;
  once(event: 'disconnect', listener: () => void): unknown;
};

/**
 * Ngắt socket đúng lúc access token hết hạn (D-030). Socket ngắt trước đó → huỷ hẹn giờ,
 * không để timer treo. Client nhận lý do `io server disconnect`, làm mới token rồi kết nối lại.
 */
export function disconnectWhenTokenExpires(
  socket: ExpirableSocket,
  expiresAt: Date,
  now: Date,
): void {
  const delay = Math.min(Math.max(expiresAt.getTime() - now.getTime(), 0), MAX_TIMEOUT_MS);
  const timer = setTimeout(() => {
    socket.disconnect(true);
  }, delay);
  timer.unref();
  socket.once('disconnect', () => {
    clearTimeout(timer);
  });
}
