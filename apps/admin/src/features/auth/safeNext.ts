const DEFAULT_TARGET = '/admin';

/**
 * Đích chuyển sau khi đăng nhập. Chỉ nhận đường dẫn nội bộ dưới `/admin` (chặn open redirect như
 * `//evil.com`, `https://…`, `/admin\@evil.com`); trang login không phải đích hợp lệ.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/admin') || next.includes('\\')) return DEFAULT_TARGET;
  if (next !== '/admin' && !/^\/admin[/?#]/.test(next)) return DEFAULT_TARGET;
  try {
    const url = new URL(next, 'http://admin.local');
    if (url.origin !== 'http://admin.local') return DEFAULT_TARGET;
    if (url.pathname === '/admin/login' || url.pathname.startsWith('/admin/login/')) {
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
