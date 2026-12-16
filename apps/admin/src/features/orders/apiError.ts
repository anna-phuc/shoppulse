import { apiErrorBodySchema, type ErrorCode } from '@shoppulse/shared-types';

export type ReadApiError = {
  status: number | string | undefined;
  code?: ErrorCode;
  message?: string;
};

/** Đọc lỗi RTK Query (`FetchBaseQueryError` hoặc lỗi lạ) thành status + code/message của server. */
export function readApiError(error: unknown): ReadApiError {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return { status: undefined };
  }
  const status =
    typeof error.status === 'number' || typeof error.status === 'string' ? error.status : undefined;
  const body = apiErrorBodySchema.safeParse('data' in error ? error.data : undefined);
  return body.success
    ? { status, code: body.data.error.code, message: body.data.error.message }
    : { status };
}
