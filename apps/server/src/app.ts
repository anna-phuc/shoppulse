import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

import type { Env } from './config/env.js';
import type { PrismaClient } from './db/client.js';
import { systemClock, type Clock } from './lib/clock.js';
import { HttpError, createErrorHandler, notFoundHandler } from './lib/errors.js';
import { consoleLogger, type Logger } from './lib/logger.js';
import { createRequireAuth } from './modules/auth/auth.middleware.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createChatRouter } from './modules/chat/chat.routes.js';
import { createKpiRouter } from './modules/kpi/kpi.routes.js';
import { createMeRouter } from './modules/me/me.routes.js';
import { createOrdersRouter } from './modules/orders/orders.routes.js';
import { createProductsRouter } from './modules/products/products.routes.js';
import { noopPublisher, type Publisher } from './realtime/publisher.js';
import { createServices } from './services.js';

export type RateLimitOptions = { limit: number; windowMs: number };

/** 5 lần đăng nhập mỗi phút mỗi IP. */
export const DEFAULT_LOGIN_RATE_LIMIT: RateLimitOptions = { limit: 5, windowMs: 60_000 };

export type AppDeps = {
  prisma: PrismaClient;
  env: Env;
  clock?: Clock;
  logger?: Logger;
  /** Mặc định noopPublisher (T04); T05 truyền publisher thật. */
  publisher?: Publisher;
  /** Mỗi app có store riêng, nên test này không làm test khác bị 429. */
  loginRateLimit?: RateLimitOptions;
};

export function createApp({
  prisma,
  env,
  clock = systemClock,
  logger = consoleLogger,
  loginRateLimit = DEFAULT_LOGIN_RATE_LIMIT,
  publisher = noopPublisher,
}: AppDeps): Express {
  const app = express();
  const isProduction = env.NODE_ENV === 'production';
  const allowedOrigins = env.ALLOWED_ORIGINS;

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      // Không có Origin (curl, health check) thì không cần header CORS.
      origin: (origin, callback) => {
        callback(null, origin === undefined || allowedOrigins.includes(origin));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  const tokenOptions = { secret: env.JWT_SECRET, clock };
  const requireAuth = createRequireAuth(tokenOptions);
  const loginRateLimiter = rateLimit({
    windowMs: loginRateLimit.windowMs,
    limit: loginRateLimit.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new HttpError(429, 'RATE_LIMITED', 'Đăng nhập quá nhiều lần, vui lòng thử lại sau'));
    },
  });

  app.use(
    '/auth',
    createAuthRouter({
      authService: createAuthService({ prisma, jwtSecret: env.JWT_SECRET, clock }),
      requireAuth,
      loginRateLimiter,
      allowedOrigins,
      isProduction,
    }),
  );

  // REST nghiệp vụ (T04): mọi route cần access token; phân quyền theo vai trò trong từng router.
  const services = createServices({ prisma, publisher, clock, logger });
  app.use('/orders', requireAuth, createOrdersRouter(services.orders));
  app.use('/products', requireAuth, createProductsRouter(services.products));
  app.use('/kpi', requireAuth, createKpiRouter(services.kpi));
  app.use('/conversations', requireAuth, createChatRouter(services.chat));
  app.use('/me', requireAuth, createMeRouter(services));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
