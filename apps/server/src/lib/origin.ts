import type { RequestHandler } from 'express';

import { HttpError } from './errors.js';

/**
 * Chặn request có header `Origin` không thuộc danh sách cho phép.
 * Ở production cookie refresh dùng SameSite=None nên trình duyệt gửi kèm cookie
 * cho cả request từ trang lạ; CORS chỉ chặn đọc response, không chặn request chạy.
 * Request không có `Origin` (curl, server-to-server) vẫn được qua.
 */
export function requireAllowedOrigin(allowedOrigins: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('origin');
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      next(new HttpError(403, 'FORBIDDEN', 'Origin không được phép'));
      return;
    }
    next();
  };
}
