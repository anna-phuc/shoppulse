import type { Clock } from '../lib/clock.js';
import type { Logger } from '../lib/logger.js';
import { verifyAccessTokenWithExpiry } from '../modules/auth/tokens.js';
import type { ChatService } from '../modules/chat/chat.service.js';
import type { TypedSocket } from './io.js';

type Next = (error?: Error) => void;

/**
 * Handshake: `auth.token` = access token, kiểm tra bằng hàm của T03. `socket.data.user`
 * dựng thẳng từ claims, không truy vấn DB. Sai/hết hạn → `UNAUTHORIZED`.
 */
export function createSocketAuth(options: { secret: string; clock: Clock }) {
  return async (socket: TypedSocket, next: Next): Promise<void> => {
    const auth: unknown = socket.handshake.auth;
    const token =
      typeof auth === 'object' && auth !== null && 'token' in auth ? auth.token : undefined;
    if (typeof token !== 'string' || token === '') {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    try {
      const { user, expiresAt } = await verifyAccessTokenWithExpiry(token, options);
      socket.data.user = user;
      socket.data.conversationId = null;
      // Chỉ ghi lại; hẹn giờ ngắt đặt khi `connection` chạy. Nếu middleware sau lỗi, socket
      // không bao giờ kết nối, `disconnect` không bắn, nên timer đặt ở đây sẽ treo (D-030).
      socket.data.tokenExpiresAt = expiresAt;
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  };
}

/**
 * Sau xác thực: khách cần biết hội thoại của mình để vào room `conversation:{id}`.
 * Chạy ở middleware để khi `connection` diễn ra, room và handler đã sẵn sàng (D-028).
 */
export function createCustomerConversationLoader(chat: ChatService, logger: Logger) {
  return async (socket: TypedSocket, next: Next): Promise<void> => {
    const { user } = socket.data;
    if (user.role !== 'customer') {
      next();
      return;
    }
    try {
      socket.data.conversationId = (await chat.getOrCreateForCustomer(user.customerId)).id;
      next();
    } catch (error) {
      logger.error(`socket: không tải được hội thoại của khách ${user.customerId}`, error);
      next(new Error('INTERNAL'));
    }
  };
}
