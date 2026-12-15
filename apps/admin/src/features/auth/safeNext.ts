const DEFAULT_TARGET = '/admin';

const BASE = 'http://admin.local';

const isUnder = (pathname: string, root: string) =>
  pathname === root || pathname.startsWith(`${root}/`);

/**
 * Đích chuyển sau khi đăng nhập. Chỉ nhận đường dẫn nội bộ dưới `/admin` (chặn open redirect như
 * `//evil.com`, `https://…`, `javascript:`); trang login không phải đích hợp lệ.
 * Kiểm tra chạy trên đường dẫn **đã chuẩn hoá** bởi `URL` (xử lý `..`, `%2e%2e`), vì trình duyệt
 * cũng chuẩn hoá như vậy trước khi điều hướng.
 */
export function safeNext(next: string | null | undefined): string {
  // `\` bị các bộ parse URL hiểu khác nhau (có nơi coi như `/`): từ chối luôn cho chắc.
  if (!next || next.includes('\\')) return DEFAULT_TARGET;
  try {
    const url = new URL(next, BASE);
    if (url.origin !== BASE) return DEFAULT_TARGET;
    if (!isUnder(url.pathname, '/admin') || isUnder(url.pathname, '/admin/login')) {
      return DEFAULT_TARGET;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_TARGET;
  }
}

/** URL trang đăng nhập kèm đích quay lại. */
export function loginUrl(currentPath: string): string {
  return `/admin/login?next=${encodeURIComponent(currentPath)}`;
}
