import { ROOMS, chatReadSchema, chatSendSchema, chatTypingSchema } from '@shoppulse/shared-types';

import { userActor } from '../../lib/actor.js';
import { HttpError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { ChatService } from '../../modules/chat/chat.service.js';
import type { TypedSocket } from '../io.js';
import type { RealtimePublisher } from '../publisher.js';
import type { RateLimiter } from '../rate-limit.js';
import { withAck, withoutAck } from './ack.js';
import { assertConversationAccess } from './conversation-access.js';

export type ChatHandlerDeps = {
  chat: ChatService;
  publisher: RealtimePublisher;
  chatLimiter: RateLimiter;
  logger: Logger;
};

export function registerChatHandlers(socket: TypedSocket, deps: ChatHandlerDeps) {
  const { chat, publisher, chatLimiter, logger } = deps;

  socket.on(
    'chat:send',
    withAck('chat:send', chatSendSchema, logger, async (input) => {
      // Đếm mọi lần gửi của socket, trước khi chạm DB.
      if (!chatLimiter.tryConsume(socket.id)) {
        throw new HttpError(429, 'RATE_LIMITED', 'Gửi tin quá nhanh, vui lòng chờ giây lát');
      }
      assertConversationAccess(socket, input.conversationId);
      // Trùng clientId → tin đã có, vẫn ok: true (D-020).
      const { message } = await chat.createMessage({
        conversationId: input.conversationId,
        text: input.text,
        clientId: input.clientId,
        actor: userActor(socket.data.user),
      });
      return message;
    }),
  );

  socket.on(
    'chat:typing',
    withoutAck('chat:typing', chatTypingSchema, logger, (input) => {
      assertConversationAccess(socket, input.conversationId);
      const sender = socket.data.user.role;
      // Khách gõ → admin cần thấy (admin không ở room hội thoại); admin gõ → chỉ khách (D-031).
      const rooms =
        sender === 'customer'
          ? [ROOMS.conversation(input.conversationId), ROOMS.admins]
          : [ROOMS.conversation(input.conversationId)];
      publisher.emitEphemeral(
        'chat:typing',
        { rooms, exceptSocketId: socket.id },
        { conversationId: input.conversationId, sender, isTyping: input.isTyping },
      );
    }),
  );

  socket.on(
    'chat:read',
    withoutAck('chat:read', chatReadSchema, logger, async (input) => {
      assertConversationAccess(socket, input.conversationId);
      await chat.markRead({
        conversationId: input.conversationId,
        actor: userActor(socket.data.user),
      });
    }),
  );
}
