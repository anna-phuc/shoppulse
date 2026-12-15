import { apiErrorBodySchema } from '@shoppulse/shared-types';

export const NOT_ADMIN_MESSAGE = 'Tài khoản này không có quyền truy cập trang quản trị.';
const NETWORK_MESSAGE = 'Không kết nối được máy chủ. Vui lòng thử lại.';
const FALLBACK: Record<number, string> = {
  401: 'Email hoặc mật khẩu không đúng.',
  429: 'Đăng nhập quá nhiều lần, vui lòng thử lại sau.',
};

/** Thông báo lỗi đăng nhập: ưu tiên message tiếng Việt của server, có câu dự phòng. */
export function loginErrorMessage(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return NETWORK_MESSAGE;
  }
  const { status } = error;
  if (typeof status !== 'number') return NETWORK_MESSAGE;
  const body = apiErrorBodySchema.safeParse('data' in error ? error.data : undefined);
  if (body.success) return body.data.error.message;
  return FALLBACK[status] ?? 'Đăng nhập không thành công. Vui lòng thử lại.';
}
