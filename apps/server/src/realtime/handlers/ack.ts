import type { AckResult, ApiError } from '@shoppulse/shared-types';
import { ZodError, type z } from 'zod';

import { HttpError, zodIssues } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';

/** Đổi mọi lỗi thành `ApiError` cho ack; lỗi không lường trước → INTERNAL và ghi log. */
export function toApiError(error: unknown, logger: Logger, context: string): ApiError {
  if (error instanceof HttpError) {
    return error.details === undefined
      ? { code: error.code, message: error.message }
      : { code: error.code, message: error.message, details: error.details };
  }
  if (error instanceof ZodError) {
    return { code: 'VALIDATION', message: 'Dữ liệu không hợp lệ', details: zodIssues(error) };
  }
  logger.error(`${context}: lỗi không lường trước`, error);
  return { code: 'INTERNAL', message: 'Máy chủ gặp lỗi, vui lòng thử lại' };
}

/**
 * Bọc handler có ack: payload từ client là `unknown` cho tới khi qua schema. Handler không bao
 * giờ ném ra ngoài (socket không sập); client không gửi hàm ack → chỉ ghi log.
 */
export function withAck<S extends z.ZodType, T>(
  event: string,
  schema: S,
  logger: Logger,
  handle: (input: z.output<S>) => Promise<T>,
) {
  return (payload: unknown, ack: unknown): void => {
    if (typeof ack !== 'function') {
      logger.error(`${event}: thiếu ack, bỏ qua sự kiện`);
      return;
    }
    const reply = (result: AckResult<T>): void => {
      (ack as (res: AckResult<T>) => void)(result);
    };
    void (async () => {
      try {
        reply({ ok: true, data: await handle(schema.parse(payload)) });
      } catch (error) {
        reply({ ok: false, error: toApiError(error, logger, event) });
      }
    })();
  };
}

/** Bọc handler không có ack: payload sai hoặc lỗi → bỏ qua và ghi log. */
export function withoutAck<S extends z.ZodType>(
  event: string,
  schema: S,
  logger: Logger,
  handle: (input: z.output<S>) => Promise<void> | void,
) {
  return (payload: unknown): void => {
    void (async () => {
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        logger.error(`${event}: payload sai schema, bỏ qua`);
        return;
      }
      try {
        await handle(parsed.data);
      } catch (error) {
        logger.error(`${event}: ${toApiError(error, logger, event).code}`);
      }
    })();
  };
}
