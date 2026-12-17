import {
  loginSchema,
  logoutSchema,
  refreshSchema,
  type LoginResponse,
  type MeResponse,
} from '@shoppulse/shared-types';
import { Router, type RequestHandler } from 'express';

import { HttpError } from '../../lib/errors.js';
import { requireAllowedOrigin } from '../../lib/origin.js';
import { validateBody } from '../../lib/validate.js';
import { getAuthUser } from './auth.middleware.js';
import type { AuthService, AuthSession } from './auth.service.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './cookies.js';

export type AuthRouterDeps = {
  authService: AuthService;
  requireAuth: RequestHandler;
  loginRateLimiter: RequestHandler;
  allowedOrigins: readonly string[];
  isProduction: boolean;
};

export function createAuthRouter({
  authService,
  requireAuth,
  loginRateLimiter,
  allowedOrigins,
  isProduction,
}: AuthRouterDeps): Router {
  const router = Router();
  const checkOrigin = requireAllowedOrigin(allowedOrigins);

  const toResponse = (session: AuthSession): LoginResponse => ({
    accessToken: session.accessToken,
    user: session.user,
  });

  // Rate limiter đứng đầu nên đếm mọi lần gọi, kể cả body sai và lần bị 403 vì sai vai trò.
  // Cookie chỉ được đặt khi service trả phiên: 401/403 ném ra trước, response không có Set-Cookie.
  router.post('/login', loginRateLimiter, validateBody(loginSchema), async (req, res) => {
    const { email, password, audience } = req.body;
    const session = await authService.login(email, password, audience);
    setRefreshCookie(res, audience, session.refreshToken, isProduction);
    res.status(200).json(toResponse(session));
  });

  // Kiểm tra Origin trước body (D-018): trang lạ bị chặn mà không biết gì thêm về hợp đồng.
  // Chỉ đụng tới cookie của `audience`; cookie của app kia giữ nguyên (D-049).
  router.post('/refresh', checkOrigin, validateBody(refreshSchema), async (req, res) => {
    const { audience } = req.body;
    try {
      const session = await authService.refresh(readRefreshCookie(req.cookies, audience), audience);
      setRefreshCookie(res, audience, session.refreshToken, isProduction);
      res.status(200).json(toResponse(session));
    } catch (error) {
      // Cookie không còn dùng được thì xoá luôn để client không gửi lại.
      if (error instanceof HttpError && error.status === 401) {
        clearRefreshCookie(res, audience, isProduction);
      }
      throw error;
    }
  });

  router.post('/logout', checkOrigin, validateBody(logoutSchema), async (req, res) => {
    const { audience } = req.body;
    await authService.logout(readRefreshCookie(req.cookies, audience));
    clearRefreshCookie(res, audience, isProduction);
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const user = await authService.getUser(getAuthUser(req).id);
    res.status(200).json({ user } satisfies MeResponse);
  });

  return router;
}
