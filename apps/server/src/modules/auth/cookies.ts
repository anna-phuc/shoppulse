import { LIMITS } from '@shoppulse/shared-types';
import type { CookieOptions, Response } from 'express';

export const REFRESH_COOKIE = 'sp_refresh';

/**
 * Production: frontend (Vercel) và server khác domain (D-009) → `Secure` + `SameSite=None`.
 * Dev: cùng localhost → `SameSite=Lax`, không cần HTTPS.
 */
function baseOptions(isProduction: boolean): CookieOptions {
  return {
    httpOnly: true,
    path: '/auth',
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
  };
}

export function setRefreshCookie(res: Response, token: string, isProduction: boolean): void {
  res.cookie(REFRESH_COOKIE, token, {
    ...baseOptions(isProduction),
    maxAge: LIMITS.REFRESH_TOKEN_TTL_SEC * 1000,
  });
}

export function clearRefreshCookie(res: Response, isProduction: boolean): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions(isProduction));
}

/** cookie-parser gán `req.cookies` kiểu `Record<string, any>`; chỉ nhận chuỗi không rỗng. */
export function readRefreshCookie(cookies: unknown): string | undefined {
  if (typeof cookies !== 'object' || cookies === null) return undefined;
  const value: unknown = (cookies as Record<string, unknown>)[REFRESH_COOKIE];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
