/**
 * Địa chỉ REST API. Refresh token nằm trong cookie `sp_refresh` của domain này (D-009, D-049).
 * Viết nguyên văn `process.env.NEXT_PUBLIC_*` để Next thay giá trị lúc build.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Địa chỉ Socket.IO; đọc lúc gọi (test đổi được bằng `vi.stubEnv`). */
export function realtimeUrl(): string {
  return process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000';
}
