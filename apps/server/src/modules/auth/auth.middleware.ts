import type { AuthUser, Role } from '@shoppulse/shared-types';
import type { Request, RequestHandler } from 'express';

import { HttpError } from '../../lib/errors.js';
import { type TokenOptions, verifyAccessToken } from './tokens.js';

const TOKEN_MESSAGE = 'Thiếu hoặc sai access token';

function readBearer(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token, ...rest] = header.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) return undefined;
  return token;
}

/** Thiếu/sai/hết hạn token → 401; hợp lệ → gắn `req.user`. */
export function createRequireAuth(options: TokenOptions): RequestHandler {
  return async (req, _res, next) => {
    const token = readBearer(req.get('authorization'));
    if (!token) {
      next(new HttpError(401, 'UNAUTHORIZED', TOKEN_MESSAGE));
      return;
    }
    try {
      req.user = await verifyAccessToken(token, options);
    } catch {
      next(new HttpError(401, 'UNAUTHORIZED', TOKEN_MESSAGE));
      return;
    }
    next();
  };
}

/** Dùng sau requireAuth. Sai vai trò → 403. */
export function requireRole(...roles: readonly Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new HttpError(401, 'UNAUTHORIZED', TOKEN_MESSAGE));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new HttpError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
      return;
    }
    next();
  };
}

/** Lấy user đã xác thực trong handler; tránh dùng `req.user!`. */
export function getAuthUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, 'UNAUTHORIZED', TOKEN_MESSAGE);
  return req.user;
}
