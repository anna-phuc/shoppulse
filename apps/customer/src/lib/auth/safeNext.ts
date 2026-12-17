const DEFAULT_TARGET = '/orders';
const BASE = 'http://customer.local';

const isUnder = (pathname: string, root: string) =>
  pathname === root || pathname.startsWith(`${root}/`);

/**
 * Đích chuyển sau khi đăng nhập. Chỉ nhận đường dẫn nội bộ (chặn open redirect như `//evil.com`,
 * `https://…`, `javascript:`); trang login không phải đích hợp lệ. Kiểm tra trên đường dẫn **đã
 * chuẩn hoá** bởi `URL` (xử lý `..`, `%2e%2e`), vì trình duyệt cũng chuẩn hoá như vậy.
 */
export function safeNext(next: string | null | undefined): string {
  // `\` bị các bộ parse URL hiểu khác nhau (có nơi coi như `/`): từ chối luôn.
  if (!next || next.includes('\\') || !next.startsWith('/')) return DEFAULT_TARGET;
  try {
    const url = new URL(next, BASE);
    if (url.origin !== BASE || isUnder(url.pathname, '/login') || url.pathname === '/') {
      return DEFAULT_TARGET;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_TARGET;
  }
}

/** URL trang đăng nhập kèm đích quay lại. */
export function loginUrl(currentPath: string): string {
  return `/login?next=${encodeURIComponent(currentPath)}`;
}
