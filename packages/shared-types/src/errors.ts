export const ERROR_CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'INVALID_TRANSITION',
  'RATE_LIMITED',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Kiểu lỗi dùng chung cho REST và ack của Socket.IO. */
export type ApiError = { code: ErrorCode; message: string; details?: unknown };

/** Body lỗi của REST: `{ error: ApiError }`. */
export type ApiErrorBody = { error: ApiError };

/** Kết quả ack của sự kiện client → server. */
export type AckResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type AckCallback<T> = (res: AckResult<T>) => void;
