import type { Server as HttpServer } from 'node:http';

import { LIMITS } from '@shoppulse/shared-types';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

import type { Env } from './config/env.js';
import type { PrismaClient } from './db/client.js';
import { createE2eRouter } from './e2e/e2e.routes.js';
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
import { createEventLog, type EventLog } from './realtime/event-log.js';
import {
  attachRealtimeServer,
  type RealtimeOptions,
  type RealtimeServer,
} from './realtime/index.js';
import { createSocketPublisher, type Publisher } from './realtime/publisher.js';
import { createServices, type Services } from './services.js';
import { realSimulatorClock, type SimulatorClock } from './simulator/clock.js';
import { createScenarios } from './simulator/scenarios.js';
import { createSimulatorRouter } from './simulator/simulator.routes.js';
import { Simulator } from './simulator/simulator.js';

export type RateLimitOptions = { limit: number; windowMs: number };

/** 5 lần đăng nhập mỗi phút mỗi IP. */
export const DEFAULT_LOGIN_RATE_LIMIT: RateLimitOptions = { limit: 5, windowMs: 60_000 };

export type AppDeps = {
  prisma: PrismaClient;
  env: Env;
  clock?: Clock;
  logger?: Logger;
  /**
   * Publisher phụ nhận cùng mọi sự kiện service phát, song song với publisher Socket.IO.
   * Test REST dùng để ghi lại sự kiện mà không cần socket.
   */
  publisher?: Publisher;
  /** Event log của `sync:since`: kích thước buffer và seq khởi đầu (mặc định `clock()` lúc tạo app). */
  realtime?: { bufferSize?: number; startSeq?: number };
  /** Mỗi app có store riêng, nên test này không làm test khác bị 429. */
  loginRateLimit?: RateLimitOptions;
  /** Đồng hồ + random của simulator (test dùng đồng hồ thủ công). */
  simulatorClock?: SimulatorClock;
};

export type CreatedApp = {
  app: Express;
  services: Services;
  eventLog: EventLog;
  /** Chưa chạy cho tới khi gọi `start()` (index.ts gọi sau khi server listen). */
  simulator: Simulator;
  /** Gắn Socket.IO vào HTTP server; REST và socket dùng chung services và publisher. */
  attachRealtime: (httpServer: HttpServer, options?: RealtimeOptions) => RealtimeServer;
};

export function createApp({
  prisma,
  env,
  clock = systemClock,
  logger = consoleLogger,
  loginRateLimit = DEFAULT_LOGIN_RATE_LIMIT,
  publisher,
  simulatorClock: simulatorClockOverride,
  realtime = {},
}: AppDeps): CreatedApp {
  const app = express();
  const isProduction = env.NODE_ENV === 'production';
  const allowedOrigins = env.ALLOWED_ORIGINS;

  app.disable('x-powered-by');
  // Production chạy sau proxy của nền tảng (D-114): tin đúng số hop cấu hình, để `req.ip` (key của
  // rate limit login) là IP do proxy cuối ghi vào, không phải IP của proxy hay giá trị client tự gửi.
  // Ngoài production không có proxy: không tin `X-Forwarded-For`.
  if (isProduction) {
    app.set('trust proxy', env.TRUST_PROXY_HOPS);
  }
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
  // Seq khởi đầu = thời điểm khởi động, để sau khi restart seq mới luôn lớn hơn seq cũ (D-103).
  const eventLog = createEventLog({
    capacity: realtime.bufferSize ?? LIMITS.SEQ_BUFFER_SIZE,
    startSeq: realtime.startSeq ?? clock().getTime(),
  });
  const socketPublisher = createSocketPublisher({ eventLog, clock });
  const servicesPublisher: Publisher = publisher
    ? {
        publish: (event, rooms, payload) => {
          socketPublisher.publish(event, rooms, payload);
          publisher.publish(event, rooms, payload);
        },
      }
    : socketPublisher;
  const services = createServices({ prisma, publisher: servicesPublisher, clock, logger });
  app.use('/orders', requireAuth, createOrdersRouter(services.orders));
  app.use('/products', requireAuth, createProductsRouter(services.products));
  app.use('/kpi', requireAuth, createKpiRouter(services.kpi));
  app.use('/conversations', requireAuth, createChatRouter(services.chat));
  app.use('/me', requireAuth, createMeRouter(services));

  // Simulator (T06) đi qua chính các service trên, nên sự kiện của nó giống hệt khi admin thao tác.
  const simulatorClock = simulatorClockOverride ?? realSimulatorClock;
  const simulator = new Simulator({
    scenarios: createScenarios({ prisma, services, random: simulatorClock.random, logger }),
    publisher: servicesPublisher,
    clock: simulatorClock,
    logger,
    initialMode: env.SIMULATOR_MODE,
  });
  app.use('/simulator', requireAuth, createSimulatorRouter(simulator));

  // Chỉ môi trường E2E (T20, D-122): tạo đơn cho khách chỉ định. Không bật thì route không tồn tại (404).
  if (env.E2E === true) {
    app.use('/__e2e', createE2eRouter({ prisma, orders: services.orders }));
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return {
    app,
    services,
    eventLog,
    simulator,
    attachRealtime: (httpServer, options) =>
      attachRealtimeServer(
        httpServer,
        {
          services,
          publisher: socketPublisher,
          eventLog,
          allowedOrigins,
          jwtSecret: env.JWT_SECRET,
          clock,
          logger,
        },
        options,
      ),
  };
}
