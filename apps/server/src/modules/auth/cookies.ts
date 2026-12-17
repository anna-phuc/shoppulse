import { LIMITS, type Audience } from '@shoppulse/shared-types';
import type { CookieOptions, Response } from 'express';

/**
 * Mỗi app một cookie refresh (D-049): Admin và Customer cùng gọi một domain API, nên nếu dùng
 * chung tên thì đăng nhập bên này ghi đè phiên bên kia (D-043).
 */
export const REFRESH_COOKIES = {
  admin: 'sp_refresh_admin',
  customer: 'sp_refresh',
} as const satisfies Record<Audience, string>;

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

export function setRefreshCookie(
  res: Response,
  audience: Audience,
  token: string,
  isProduction: boolean,
): void {
  res.cookie(REFRESH_COOKIES[audience], token, {
    ...baseOptions(isProduction),
    maxAge: LIMITS.REFRESH_TOKEN_TTL_SEC * 1000,
  });
}

export function clearRefreshCookie(res: Response, audience: Audience, isProduction: boolean): void {
  res.clearCookie(REFRESH_COOKIES[audience], baseOptions(isProduction));
}

/** cookie-parser gán `req.cookies` kiểu `Record<string, any>`; chỉ nhận chuỗi không rỗng. */
export function readRefreshCookie(cookies: unknown, audience: Audience): string | undefined {
  if (typeof cookies !== 'object' || cookies === null) return undefined;
  const value: unknown = (cookies as Record<string, unknown>)[REFRESH_COOKIES[audience]];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
