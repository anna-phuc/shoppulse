import type { ApiFetch } from '@/lib/auth/apiFetch';

export type RequestResult<T> =
  | { kind: 'ok'; data: T }
  /** 404, hoặc 400 khi id sai dạng: với khách, cả hai đều là "không có đơn này" (D-025). */
  | { kind: 'notFound' }
  /** Mạng, 5xx, và cả 401: xem ghi chú ở `requestJson`. */
  | { kind: 'error' }
  /** Request bị huỷ (đổi tab/đơn, unmount): người gọi bỏ qua. */
  | { kind: 'aborted' };

/**
 * GET JSON qua `apiFetch` (tự gắn token và làm mới phiên, D-104) rồi phân loại kết quả cho hook dữ liệu.
 *
 * 401 là **lỗi chung**, không phải "phiên hết hạn": `apiFetch` chỉ trả 401 khi không làm mới được phiên
 * (`unavailable`: mạng/5xx, phiên vẫn giữ, request sau thử lại) hoặc khi phiên đã kết thúc (`rejected`), mà
 * khi đó AuthGate là nơi duy nhất chuyển về trang đăng nhập (D-117). Hook không tự điều hướng.
 *
 * Body ép theo kiểu của shared-types như payload socket và RTK Query bên Admin; không kiểm schema lúc chạy.
 */
export async function requestJson<T>(
  apiFetch: ApiFetch,
  path: string,
  signal: AbortSignal,
): Promise<RequestResult<T>> {
  try {
    const response = await apiFetch(path, { signal });
    if (response.ok) return { kind: 'ok', data: (await response.json()) as T };
    if (response.status === 404 || response.status === 400) return { kind: 'notFound' };
    return { kind: 'error' };
  } catch (error) {
    if (signal.aborted) return { kind: 'aborted' };
    if (error instanceof DOMException && error.name === 'AbortError') return { kind: 'aborted' };
    return { kind: 'error' };
  }
}
