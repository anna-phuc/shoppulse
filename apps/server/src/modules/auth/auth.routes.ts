import { loginSchema, type LoginResponse, type MeResponse } from '@shoppulse/shared-types';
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

  router.post('/login', loginRateLimiter, validateBody(loginSchema), async (req, res) => {
    const session = await authService.login(req.body.email, req.body.password);
    setRefreshCookie(res, session.refreshToken, isProduction);
    res.status(200).json(toResponse(session));
  });

  router.post('/refresh', checkOrigin, async (req, res) => {
    try {
      const session = await authService.refresh(readRefreshCookie(req.cookies));
      setRefreshCookie(res, session.refreshToken, isProduction);
      res.status(200).json(toResponse(session));
    } catch (error) {
      // Cookie không còn dùng được thì xoá luôn để client không gửi lại.
      if (error instanceof HttpError && error.status === 401) {
        clearRefreshCookie(res, isProduction);
      }
      throw error;
    }
  });

  router.post('/logout', checkOrigin, async (req, res) => {
    await authService.logout(readRefreshCookie(req.cookies));
    clearRefreshCookie(res, isProduction);
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const user = await authService.getUser(getAuthUser(req).id);
    res.status(200).json({ user } satisfies MeResponse);
  });

  return router;
}
