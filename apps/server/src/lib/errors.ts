import type { ApiErrorBody, ErrorCode } from '@shoppulse/shared-types';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

import type { Logger } from './logger.js';

/** Lỗi có chủ đích, map thẳng sang HTTP status + `{ error: { code, message } }`. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type ValidationIssue = { path: string; message: string };

export function zodIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
}

/** Lỗi do body-parser (express.json) ném ra: có `type` và `status`. */
type BodyParserError = Error & { type: string; status: number };

function isBodyParserError(error: unknown): error is BodyParserError {
  return (
    error instanceof Error &&
    'type' in error &&
    typeof error.type === 'string' &&
    'status' in error &&
    typeof error.status === 'number'
  );
}

function body(code: ErrorCode, message: string, details?: unknown): ApiErrorBody {
  return details === undefined
    ? { error: { code, message } }
    : { error: { code, message, details } };
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn này'));
};

/**
 * Error handler cuối cùng. Lỗi không lường trước → 500 INTERNAL với thông báo chung;
 * chi tiết (stack, câu SQL, đường dẫn file) chỉ được ghi vào log server.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error instanceof HttpError) {
      res.status(error.status).json(body(error.code, error.message, error.details));
      return;
    }

    if (error instanceof ZodError) {
      res.status(400).json(body('VALIDATION', 'Dữ liệu không hợp lệ', zodIssues(error)));
      return;
    }

    if (isBodyParserError(error) && error.status >= 400 && error.status < 500) {
      const message =
        error.type === 'entity.too.large'
          ? 'Dữ liệu gửi lên quá lớn'
          : error.type === 'entity.parse.failed'
            ? 'JSON không hợp lệ'
            : 'Không đọc được dữ liệu gửi lên';
      res.status(error.status).json(body('VALIDATION', message));
      return;
    }

    logger.error(`Lỗi không lường trước ở ${req.method} ${req.originalUrl}`, error);
    res.status(500).json(body('INTERNAL', 'Máy chủ gặp lỗi, vui lòng thử lại sau'));
  };
}
