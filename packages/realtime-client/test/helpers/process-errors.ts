/**
 * Bắt lỗi lọt ra ngoài client (F2): `unhandledRejection` (lỗi ném trong `.then` của một promise
 * bị `void`) và `uncaughtException` (lỗi ném trong handler sự kiện của socket).
 *
 * Trong lúc test chạy, listener của Vitest cho hai sự kiện này được gỡ tạm và thay bằng listener
 * ghi lại lỗi, để test tự kiểm "không có lỗi lọt ra" và báo đỏ đúng chỗ thay vì làm hỏng cả lượt
 * chạy. `onCleanup` trả lại listener cũ sau test (kể cả khi test đỏ hoặc hết giờ).
 */
import { onCleanup } from './client';

type ProcessErrorEvent = 'unhandledRejection' | 'uncaughtException';

export type ProcessError = { kind: ProcessErrorEvent; error: unknown };

export function captureProcessErrors(onError: (entry: ProcessError) => void = () => undefined): {
  errors: ProcessError[];
} {
  const errors: ProcessError[] = [];
  const record = (kind: ProcessErrorEvent, error: unknown): void => {
    const entry = { kind, error };
    errors.push(entry);
    onError(entry);
  };

  const previousRejection = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  const onRejection = (reason: unknown): void => {
    record('unhandledRejection', reason);
  };
  process.on('unhandledRejection', onRejection);

  const previousException = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  const onException = (error: Error): void => {
    record('uncaughtException', error);
  };
  process.on('uncaughtException', onException);

  onCleanup(() => {
    process.off('unhandledRejection', onRejection);
    for (const listener of previousRejection) process.on('unhandledRejection', listener);
    process.off('uncaughtException', onException);
    for (const listener of previousException) process.on('uncaughtException', listener);
  });
  return { errors };
}
