import {
  messagesQuerySchema,
  type ConversationsResponse,
  type MessagesPage,
} from '@shoppulse/shared-types';
import { Router } from 'express';

import { userActor } from '../../lib/actor.js';
import { idParamsSchema } from '../../lib/params.js';
import { getAuthUser, requireRole } from '../auth/auth.middleware.js';
import type { ChatService } from './chat.service.js';

/** `/conversations`. Mount sau requireAuth. */
export function createChatRouter(chat: ChatService): Router {
  const router = Router();

  router.get('/', requireRole('admin'), async (_req, res) => {
    const result: ConversationsResponse = await chat.listConversations();
    res.json(result);
  });

  router.get('/:id/messages', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const query = messagesQuerySchema.parse(req.query);
    const page: MessagesPage = await chat.getMessages({
      conversationId: id,
      before: query.before,
      limit: query.limit,
      actor: userActor(getAuthUser(req)),
    });
    res.json(page);
  });

  return router;
}
