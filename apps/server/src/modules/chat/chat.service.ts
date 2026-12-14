import {
  ROOMS,
  chatSendSchema,
  roleSchema,
  type Conversation,
  type ConversationsResponse,
  type Message,
  type MessagesPage,
  type Role,
} from '@shoppulse/shared-types';

import { isUniqueViolation, type PrismaClient } from '../../db/client.js';
import { actorCustomerId, actorRole, type Actor } from '../../lib/actor.js';
import { systemClock, type Clock } from '../../lib/clock.js';
import { HttpError } from '../../lib/errors.js';
import { truncate } from '../../lib/text.js';
import type { Publisher } from '../../realtime/publisher.js';
import { toConversation, toMessage } from './chat.mapper.js';

/** Độ dài tối đa của tin cuối trong danh sách hội thoại. */
export const PREVIEW_LENGTH = 80;

export type ChatServiceDeps = { prisma: PrismaClient; publisher: Publisher; clock?: Clock };

export type CreateMessageInput = {
  conversationId: string;
  text: string;
  /** Do client sinh để chống gửi trùng; `null` với tin do server tạo. */
  clientId: string | null;
  actor: Actor;
};

const notFound = () => new HttpError(404, 'NOT_FOUND', 'Không tìm thấy hội thoại');

const otherSide = (role: Role): Role => (role === 'admin' ? 'customer' : 'admin');

export function createChatService({ prisma, publisher, clock = systemClock }: ChatServiceDeps) {
  /**
   * Admin và system thao tác mọi hội thoại; khách chỉ hội thoại của mình.
   * Hội thoại của người khác trả 404 như không tồn tại.
   */
  async function findAccessible(conversationId: string, actor: Actor) {
    const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) throw notFound();
    const customerId = actorCustomerId(actor);
    if (customerId !== null && conversation.customerId !== customerId) throw notFound();
    return conversation;
  }

  return {
    /** Danh sách cho admin: kèm tên khách và tin cuối (cắt 80 ký tự), mới hoạt động trước. */
    async listConversations(): Promise<ConversationsResponse> {
      const rows = await prisma.conversation.findMany({
        // SQLite xếp NULL nhỏ nhất, nên khi giảm dần hội thoại chưa có tin nằm cuối.
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        include: {
          customer: { select: { name: true } },
          messages: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { sender: true, text: true, createdAt: true },
          },
        },
      });
      return {
        items: rows.map((row) => {
          const last = row.messages[0];
          return {
            ...toConversation(row),
            customerName: row.customer.name,
            lastMessage: last
              ? {
                  sender: roleSchema.parse(last.sender),
                  text: truncate(last.text, PREVIEW_LENGTH),
                  createdAt: last.createdAt.toISOString(),
                }
              : null,
          };
        }),
      };
    },

    /**
     * Phân trang ngược theo (createdAt, id): trang sau lấy các tin "trước" tin `before`.
     * Dùng cả id để phân định tin cùng thời điểm, nên không trùng, không sót.
     */
    async getMessages(input: {
      conversationId: string;
      before?: string | undefined;
      limit: number;
      actor: Actor;
    }): Promise<MessagesPage> {
      await findAccessible(input.conversationId, input.actor);

      let cursor: { id: string; createdAt: Date } | null = null;
      if (input.before !== undefined) {
        cursor = await prisma.message.findFirst({
          where: { id: input.before, conversationId: input.conversationId },
          select: { id: true, createdAt: true },
        });
        if (!cursor) {
          throw new HttpError(400, 'VALIDATION', 'Tin nhắn `before` không thuộc hội thoại này', [
            { path: 'before', message: 'Không tìm thấy tin nhắn trong hội thoại' },
          ]);
        }
      }

      const rows = await prisma.message.findMany({
        where: {
          conversationId: input.conversationId,
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
      });

      return {
        items: rows.slice(0, input.limit).reverse().map(toMessage),
        hasMore: rows.length > input.limit,
      };
    },

    /** Hội thoại của khách; chưa có thì tạo. Gọi nhiều lần (kể cả song song) vẫn chỉ một. */
    async getOrCreateForCustomer(customerId: string): Promise<Conversation> {
      try {
        const row = await prisma.conversation.upsert({
          where: { customerId },
          create: { customerId },
          update: {},
        });
        return toConversation(row);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Request khác vừa tạo xong: đọc lại bản đó.
        return toConversation(
          await prisma.conversation.findUniqueOrThrow({ where: { customerId } }),
        );
      }
    },

    /**
     * Hàm duy nhất tạo tin nhắn (REST/Socket.IO/simulator). Trùng (conversationId, clientId)
     * → trả lại tin đã có với `created: false`, không tăng unread lần nữa (D-020).
     * Tin mới: tăng unread phía bên kia, cập nhật lastMessageAt, phát `chat:message`.
     */
    async createMessage(
      input: CreateMessageInput,
    ): Promise<{ message: Message; created: boolean }> {
      const conversation = await findAccessible(input.conversationId, input.actor);
      const sender = actorRole(input.actor);
      const text = chatSendSchema.shape.text.parse(input.text);
      const now = clock();

      const findExisting = async () =>
        input.clientId === null
          ? null
          : prisma.message.findUnique({
              where: {
                conversationId_clientId: {
                  conversationId: conversation.id,
                  clientId: input.clientId,
                },
              },
            });

      const existing = await findExisting();
      if (existing) return { message: toMessage(existing), created: false };

      try {
        const row = await prisma.$transaction(async (tx) => {
          const created = await tx.message.create({
            data: {
              conversationId: conversation.id,
              sender,
              text,
              clientId: input.clientId,
              createdAt: now,
            },
          });
          await tx.conversation.update({
            where: { id: conversation.id },
            data: {
              lastMessageAt: now,
              ...(sender === 'customer'
                ? { unreadByAdmin: { increment: 1 } }
                : { unreadByCustomer: { increment: 1 } }),
            },
          });
          return created;
        });
        const message = toMessage(row);
        publisher.publish(
          'chat:message',
          [ROOMS.conversation(conversation.id), ROOMS.admins],
          message,
        );
        return { message, created: true };
      } catch (error) {
        // Hai lần gửi cùng clientId chạy song song: bên thua trả lại tin của bên thắng.
        if (!isUniqueViolation(error)) throw error;
        const winner = await findExisting();
        if (!winner) throw error;
        return { message: toMessage(winner), created: false };
      }
    },

    /**
     * Đánh dấu đã đọc mọi tin của phía bên kia; đưa unread phía người đọc về 0.
     * Client gửi `chat:read` mỗi lần mở hội thoại và mỗi tin mới khi đang mở (T15), nên phần
     * lớn lời gọi không đổi gì: khi đó không ghi conversation và **không phát** `chat:read`,
     * để sự kiện thừa không chiếm chỗ trong ring buffer của sync (D-026).
     */
    async markRead(input: {
      conversationId: string;
      actor: Actor;
    }): Promise<{ readAt: string; updated: number }> {
      const conversation = await findAccessible(input.conversationId, input.actor);
      const reader = actorRole(input.actor);
      const now = clock();

      const { updated, changed } = await prisma.$transaction(async (tx) => {
        const messages = await tx.message.updateMany({
          where: { conversationId: conversation.id, sender: otherSide(reader), readAt: null },
          data: { readAt: now },
        });
        // Chỉ ghi khi bộ đếm còn > 0: điều kiện nằm trong câu UPDATE, không cần đọc trước.
        const counter = await tx.conversation.updateMany({
          where:
            reader === 'admin'
              ? { id: conversation.id, unreadByAdmin: { gt: 0 } }
              : { id: conversation.id, unreadByCustomer: { gt: 0 } },
          data: reader === 'admin' ? { unreadByAdmin: 0 } : { unreadByCustomer: 0 },
        });
        return { updated: messages.count, changed: messages.count > 0 || counter.count > 0 };
      });

      const readAt = now.toISOString();
      if (changed) {
        // Cả room admins: admin không ở room hội thoại nhưng cần hiện "Đã xem" (D-031).
        publisher.publish('chat:read', [ROOMS.conversation(conversation.id), ROOMS.admins], {
          conversationId: conversation.id,
          reader,
          readAt,
        });
      }
      return { readAt, updated };
    },
  };
}

export type ChatService = ReturnType<typeof createChatService>;
