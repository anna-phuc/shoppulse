import type { Server as HttpServer } from 'node:http';

import type {
  AuthUser,
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
} from '@shoppulse/shared-types';
import { Server, type Socket } from 'socket.io';

/**
 * `socket.data` phía server. `user` dựng từ claims của token (không truy vấn DB);
 * `conversationId` chỉ có với khách, gán ở middleware sau xác thực (D-028).
 * Khai báo ở server vì client không thấy `socket.data`.
 */
export type ServerSocketData = {
  user: AuthUser;
  conversationId: string | null;
  /** `exp` của access token; hẹn giờ ngắt đặt ở `connection`, không ở middleware (D-030). */
  tokenExpiresAt: Date;
};

export type TypedServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  ServerSocketData
>;

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  ServerSocketData
>;

/** Server phát hiện kết nối chết sau tối đa pingInterval + pingTimeout = 20 giây (D-029). */
export const PING_INTERVAL_MS = 10_000;
export const PING_TIMEOUT_MS = 10_000;

export type IoOptions = {
  allowedOrigins: readonly string[];
  pingInterval?: number;
  pingTimeout?: number;
};

export function createIo(httpServer: HttpServer, options: IoOptions): TypedServer {
  return new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    ServerSocketData
  >(httpServer, {
    cors: {
      // Cùng danh sách với CORS của REST; không có Origin (client Node trong test) thì cho qua.
      origin: (origin, callback) => {
        callback(null, origin === undefined || options.allowedOrigins.includes(origin));
      },
      credentials: true,
    },
    pingInterval: options.pingInterval ?? PING_INTERVAL_MS,
    pingTimeout: options.pingTimeout ?? PING_TIMEOUT_MS,
    // Không phục vụ file client qua HTTP: app tự bundle socket.io-client.
    serveClient: false,
  });
}
