import {
  conversationSchema,
  messageSchema,
  type Conversation,
  type Message,
} from '@shoppulse/shared-types';

export type MessageRow = {
  id: string;
  conversationId: string;
  sender: string;
  text: string;
  clientId: string | null;
  createdAt: Date;
  readAt: Date | null;
};

export type ConversationRow = {
  id: string;
  customerId: string;
  unreadByAdmin: number;
  unreadByCustomer: number;
  lastMessageAt: Date | null;
};

/** DB → DTO qua schema Zod: `sender` được kiểm tra là Role hợp lệ (D-008). */
export function toMessage(row: MessageRow): Message {
  return messageSchema.parse({
    id: row.id,
    conversationId: row.conversationId,
    sender: row.sender,
    text: row.text,
    clientId: row.clientId,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  });
}

export function toConversation(row: ConversationRow): Conversation {
  return conversationSchema.parse({
    id: row.id,
    customerId: row.customerId,
    unreadByAdmin: row.unreadByAdmin,
    unreadByCustomer: row.unreadByCustomer,
    lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
  });
}
