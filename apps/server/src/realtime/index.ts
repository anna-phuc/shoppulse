import type { Server as HttpServer } from 'node:http';

import { LIMITS, ROOMS } from '@shoppulse/shared-types';

import type { Clock } from '../lib/clock.js';
import type { Logger } from '../lib/logger.js';
import type { Services } from '../services.js';
import { createCustomerConversationLoader, createSocketAuth } from './auth.middleware.js';
import type { EventLog } from './event-log.js';
import { registerChatHandlers } from './handlers/chat.js';
import { registerOrderHandlers } from './handlers/orders.js';
import { registerSyncHandlers } from './handlers/sync.js';
import { createIo, type TypedServer } from './io.js';
import { createKpiTicker } from './kpi-ticker.js';
import { createPresence } from './presence.js';
import type { RealtimePublisher } from './publisher.js';
import { createRateLimiter, type RateLimitConfig } from './rate-limit.js';
import { disconnectWhenTokenExpires } from './token-expiry.js';

/** Tuỳ chọn khi gắn Socket.IO; test dùng giá trị nhỏ để không phải chờ lâu. */
export type RealtimeOptions = {
  pingInterval?: number;
  pingTimeout?: number;
  chatRateLimit?: RateLimitConfig;
  kpiThrottleMs?: number;
  kpiIntervalMs?: number;
  presenceOfflineDelayMs?: number;
};

export type RealtimeDeps = {
  services: Services;
  publisher: RealtimePublisher;
  eventLog: EventLog;
  allowedOrigins: readonly string[];
  jwtSecret: string;
  clock: Clock;
  logger: Logger;
};

export type RealtimeServer = {
  io: TypedServer;
  /** Đóng mọi kết nối, timer và HTTP server bên dưới. */
  close(): Promise<void>;
};

export function attachRealtimeServer(
  httpServer: HttpServer,
  deps: RealtimeDeps,
  options: RealtimeOptions = {},
): RealtimeServer {
  const { services, publisher, eventLog, clock, logger } = deps;
  const io = createIo(httpServer, {
    allowedOrigins: deps.allowedOrigins,
    ...(options.pingInterval === undefined ? {} : { pingInterval: options.pingInterval }),
    ...(options.pingTimeout === undefined ? {} : { pingTimeout: options.pingTimeout }),
  });
  publisher.bind(io);

  const chatLimiter = createRateLimiter(options.chatRateLimit ?? LIMITS.CHAT_RATE_LIMIT, clock);
  const adminCount = (): number => io.of('/').adapter.rooms.get(ROOMS.admins)?.size ?? 0;
  const presence = createPresence({
    adminCount,
    publisher,
    ...(options.presenceOfflineDelayMs === undefined
      ? {}
      : { offlineDelayMs: options.presenceOfflineDelayMs }),
  });
  const ticker = createKpiTicker({
    getSnapshot: () => services.kpi.getSnapshot(),
    emit: (snapshot) => {
      publisher.emitEphemeral('kpi:tick', { rooms: [ROOMS.admins] }, snapshot);
    },
    logger,
    hasAudience: () => adminCount() > 0,
    ...(options.kpiThrottleMs === undefined ? {} : { throttleMs: options.kpiThrottleMs }),
    ...(options.kpiIntervalMs === undefined ? {} : { intervalMs: options.kpiIntervalMs }),
  });
  const unsubscribe = publisher.onPublish((event) => {
    if (event === 'order:created' || event === 'order:updated') ticker.trigger();
  });
  ticker.start();

  // Middleware async: Socket.IO chỉ chờ `next`, nên bọc để promise không bị bỏ lơ.
  const authenticate = createSocketAuth({ secret: deps.jwtSecret, clock });
  const loadConversation = createCustomerConversationLoader(services.chat, logger);
  io.use((socket, next) => {
    void authenticate(socket, next);
  });
  io.use((socket, next) => {
    void loadConversation(socket, next);
  });

  io.on('connection', (socket) => {
    const { user, conversationId, tokenExpiresAt } = socket.data;
    // Đặt ở đây (không ở middleware): chỉ socket đã kết nối thật mới có timer, và timer luôn
    // được huỷ ở `disconnect`.
    disconnectWhenTokenExpires(socket, tokenExpiresAt, clock());
    if (user.role === 'admin') {
      void socket.join(ROOMS.admins);
    } else {
      void socket.join([ROOMS.customer(user.customerId), ROOMS.customers]);
      if (conversationId) void socket.join(ROOMS.conversation(conversationId));
    }

    registerOrderHandlers(socket, { orders: services.orders, logger });
    registerChatHandlers(socket, { chat: services.chat, publisher, chatLimiter, logger });
    registerSyncHandlers(socket, { eventLog, logger });

    presence.onConnect(socket);
    if (user.role === 'admin') {
      // Admin vừa kết nối nhận ngay KPI hiện tại, không phải chờ tick kế tiếp.
      services.kpi
        .getSnapshot()
        .then((snapshot) => {
          if (socket.connected)
            publisher.emitEphemeral('kpi:tick', { rooms: [socket.id] }, snapshot);
        })
        .catch((error: unknown) => {
          logger.error('socket: không tính được KPI cho admin mới kết nối', error);
        });
    }

    socket.on('disconnect', () => {
      chatLimiter.forget(socket.id);
      presence.onDisconnect(socket);
    });
  });

  return {
    io,
    close: () =>
      new Promise<void>((resolve, reject) => {
        unsubscribe();
        ticker.stop();
        presence.close();
        void io.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}
