import { apiErrorBodySchema } from '@shoppulse/shared-types';

export const NOT_ADMIN_MESSAGE = 'Tài khoản này không có quyền truy cập trang quản trị.';
const NETWORK_MESSAGE = 'Không kết nối được máy chủ. Vui lòng thử lại.';
const GENERIC_MESSAGE = 'Đăng nhập không thành công. Vui lòng thử lại.';
const FALLBACK: Record<number, string> = {
  401: 'Email hoặc mật khẩu không đúng.',
  // Tài khoản khách (D-049); server có message riêng, câu này chỉ dùng khi body không đọc được.
  403: NOT_ADMIN_MESSAGE,
  429: 'Đăng nhập quá nhiều lần, vui lòng thử lại sau.',
};

/** Thông báo lỗi đăng nhập: ưu tiên message tiếng Việt của server, có câu dự phòng. */
export function loginErrorMessage(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return NETWORK_MESSAGE;
  }
  const { status } = error;
  // Không tới được server (mất mạng, CORS, timeout).
  if (status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR') return NETWORK_MESSAGE;
  const body = apiErrorBodySchema.safeParse('data' in error ? error.data : undefined);
  if (body.success) return body.data.error.message;
  // Server có trả lời nhưng body không theo hợp đồng (ví dụ trang lỗi HTML của proxy: PARSING_ERROR).
  return (typeof status === 'number' ? FALLBACK[status] : undefined) ?? GENERIC_MESSAGE;
}
