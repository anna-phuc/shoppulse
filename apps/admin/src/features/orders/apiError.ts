import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import {
  apiErrorBodySchema,
  orderSchema,
  type ApiError,
  type ErrorCode,
  type Order,
} from '@shoppulse/shared-types';

export type ReadApiError = {
  status: number | string | undefined;
  code?: ErrorCode;
  message?: string;
  details?: unknown;
};

/**
 * Đọc lỗi RTK Query (`FetchBaseQueryError` hoặc lỗi lạ) thành status + code/message/details của
 * server. Lỗi ack của socket (`ackErrorToQueryError`) đọc ra cùng hình dạng, nên nơi dùng phân
 * nhánh theo `code` mà không cần biết lỗi đến từ REST hay socket.
 */
export function readApiError(error: unknown): ReadApiError {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return { status: undefined };
  }
  const status =
    typeof error.status === 'number' || typeof error.status === 'string' ? error.status : undefined;
  const body = apiErrorBodySchema.safeParse('data' in error ? error.data : undefined);
  if (!body.success) return { status };
  const { code, message, details } = body.data.error;
  return details === undefined ? { status, code, message } : { status, code, message, details };
}

/** Lỗi trong ack của socket → lỗi của RTK Query, với body giống body lỗi REST (`{ error }`). */
export function ackErrorToQueryError(error: ApiError): FetchBaseQueryError {
  return { status: 'CUSTOM_ERROR', error: error.code, data: { error } };
}

/** Hết giờ chờ ack hoặc mất kết nối giữa chừng: không biết server đã xử lý chưa (D-050). */
export function isAckTimeout(error: ReadApiError): boolean {
  return error.code === 'UNAVAILABLE' && error.message === 'ACK_TIMEOUT';
}

/** Đơn hiện tại trong `details` của lỗi `CONFLICT` (D-023); thiếu hoặc sai hình dạng → `null`. */
export function conflictCurrent(details: unknown): Order | null {
  if (typeof details !== 'object' || details === null || !('current' in details)) return null;
  const parsed = orderSchema.safeParse(details.current);
  return parsed.success ? parsed.data : null;
}
